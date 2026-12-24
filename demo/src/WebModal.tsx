import { useLayoutEffect, useId, useRef, type ReactNode, type CSSProperties } from 'react';
import { X } from 'lucide-react';
import { createPortal, flushSync } from 'react-dom';
import * as m from 'motion/react-m';
import { GENTLE_EASE, SOFT_SPRING, JELLY_POPUP_SPRING } from './motionPresets';
import { registerBackHandler } from './backStack';

// Web keeps the original modal implementation unchanged. Native occlusion of
// Android video/document surfaces is handled exclusively in Modal.tsx.
const webDialogs: HTMLElement[] = [];
let restoreWebShell: (() => void) | null = null;
function updateWebStack() {
  webDialogs.forEach((node,i)=>{if(i===webDialogs.length-1){node.removeAttribute('inert');node.removeAttribute('aria-hidden');}else{node.setAttribute('inert','');node.setAttribute('aria-hidden','true');}});
  if(!webDialogs.length){restoreWebShell?.();restoreWebShell=null;}
}

export function WebModal({ title, subtitle, children, onClose, wide = false, fullscreen=false,className='',style,panelTourId }: {
  title: string; subtitle?: string; children: ReactNode; onClose: () => void; wide?: boolean;fullscreen?:boolean;className?:string;style?:CSSProperties;panelTourId?:string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const opener = useRef(document.activeElement as HTMLElement | null);
  const close = useRef(onClose);
  const titleId = useId();
  const dragY = useRef(0);
  const setDragY=(value:number)=>{
    dragY.current=value;
    if(ref.current){
      ref.current.style.transitionProperty=value?'none':'';
      ref.current.style.translate=value?`0 ${value}px`:'';
    }
  };
  const dragStart = useRef<{ y: number; t: number } | null>(null);
  const closing = useRef(false);
  const latestClose = useRef(onClose);
  latestClose.current = onClose;
  close.current = () => {
    const panel = ref.current;
    if (closing.current) return;
    if (!panel?.animate || import.meta.env.VITEST || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      latestClose.current();
      return;
    }
    closing.current = true;
    const options = { duration: 145, easing: 'cubic-bezier(.4,0,.9,.6)', fill: 'forwards' as const };
    const fade = panel.parentElement?.animate([{opacity: 1}, {opacity: 0}], options);
    const shrink = panel.animate([{transform: getComputedStyle(panel).transform},
      {transform: fullscreen ? 'translateY(16px)' : 'translateY(9px) scale(.955)'}], options);
    shrink.finished.then(() => {
      if (ref.current === panel) flushSync(() => latestClose.current());
    }, () => {}).finally(() => {
      closing.current = false;
      fade?.cancel();
      shrink.cancel();
    });
  };
  useLayoutEffect(() => {
    const previous = opener.current;
    const shells = Array.from(document.querySelectorAll('.app-shell,.study-chat-dock,.floating-study,.yansi-web-rail,.yansi-dot-anchor,.yansi-dot-popup'));
    if (!webDialogs.length) {
      const previousShells=shells.map(shell=>({shell,hidden:shell.getAttribute('aria-hidden'),inert:shell.hasAttribute('inert')})),overflow=document.body.style.overflow;
      shells.forEach(shell=>{shell.setAttribute('aria-hidden','true');shell.setAttribute('inert','');});document.body.style.overflow = 'hidden';
      restoreWebShell=()=>{document.body.style.overflow=overflow;previousShells.forEach(({shell,hidden,inert})=>{if(!inert)shell.removeAttribute('inert');if(hidden===null)shell.removeAttribute('aria-hidden');else shell.setAttribute('aria-hidden',hidden);});};
    }
    const node=ref.current!;webDialogs.push(node);updateWebStack();
    const focusable = () => Array.from(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),a[href],[tabindex="0"]') || []).filter(n => !n.closest('[hidden]') && n.getAttribute('type') !== 'hidden');
    const handle = (e: KeyboardEvent) => {
      if(webDialogs[webDialogs.length-1]!==node)return;
      if (e.key === 'Escape') { e.preventDefault(); close.current(); }
      if (e.key !== 'Tab') return;
      const nodes = focusable(), first = nodes[0], last = nodes[nodes.length - 1];
      if (!first) { e.preventDefault(); ref.current?.focus(); return; }
      if (!ref.current?.contains(document.activeElement) || document.activeElement === ref.current) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', handle);
    const removeBack = registerBackHandler(40, () => {
      if (webDialogs[webDialogs.length - 1] !== node) return false;
      close.current();
      return true;
    });
    if (!ref.current?.contains(document.activeElement)) ref.current?.focus({ preventScroll: true });
    return () => {
      removeBack();
      document.removeEventListener('keydown', handle);
      const index=webDialogs.indexOf(node);if(index>=0)webDialogs.splice(index,1);updateWebStack();
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  }, []);
  const onHandleTouchStart = (e: React.TouchEvent) => {
    if (fullscreen || e.touches.length !== 1) return;
    if ((e.target as HTMLElement | null)?.closest('button,input,select,textarea,a')) return;
    dragStart.current = { y: e.touches[0].clientY, t: Date.now() };
  };
  const onHandleTouchMove = (e: React.TouchEvent) => {
    if (!dragStart.current || e.touches.length !== 1) return;
    const dy = Math.max(0, e.touches[0].clientY - dragStart.current.y);
    setDragY(dy);
  };
  const onHandleTouchEnd = () => {
    const start = dragStart.current;
    dragStart.current = null;
    if (!start) return;
    const dt = Date.now() - start.t;
    if (dragY.current > 90 || (dragY.current > 36 && dt < 260)) {
      close.current();
    } else {
      setDragY(0);
    }
  };
  const modalStyle = style;
  const sheet=className.includes('mobile-choice-overlay') && window.innerWidth<760;
  return createPortal(<m.div className={`modal-overlay yansi-motion-overlay ${fullscreen?'fullscreen-overlay':''} ${className}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.18, ease: GENTLE_EASE }} onMouseDown={e => { if (e.target === e.currentTarget) close.current(); }}>
    <m.div data-tour={panelTourId} className={`modal yansi-motion-modal ${wide ? 'wide' : ''} ${fullscreen?'fullscreen':''}`} initial={{ opacity: 0, scale: sheet?1:fullscreen ? 0.99 : 0.945, y: sheet?100:fullscreen ? 14 : 25, rotateX: sheet||fullscreen ? 0 : -6 }} animate={{ opacity: 1, scale: 1, y: 0, rotateX: 0 }} transition={{ ...(fullscreen ? SOFT_SPRING : { ...JELLY_POPUP_SPRING, damping: 21 }), opacity: {duration: .16} }} style={modalStyle} role="dialog" aria-modal="true" aria-labelledby={titleId} ref={ref} tabIndex={-1}>
      <div className="sheet-handle" onTouchStart={onHandleTouchStart} onTouchMove={onHandleTouchMove} onTouchEnd={onHandleTouchEnd} onTouchCancel={()=>{dragStart.current=null;setDragY(0);}}/>
      <header className="modal-header" onTouchStart={onHandleTouchStart} onTouchMove={onHandleTouchMove} onTouchEnd={onHandleTouchEnd} onTouchCancel={()=>{dragStart.current=null;setDragY(0);}}><div><h2 id={titleId}>{title}</h2>{subtitle && <p>{subtitle}</p>}</div><button className="icon-button" aria-label="关闭弹窗" onClick={() => close.current()}><X size={20}/></button></header>
      <div className="modal-body">{children}</div>
    </m.div>
  </m.div>, document.body);
}
