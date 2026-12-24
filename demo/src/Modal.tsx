import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode, type CSSProperties } from 'react';
import { ChevronLeft, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import * as m from 'motion/react-m';
import { usePresence } from 'motion/react';
import { GENTLE_EASE, SOFT_SPRING } from './motionPresets';
import { NATIVE } from './runtime';
import { WebModal } from './WebModal';
import { setModalOcclusionCount } from './nativeOcclusion';
import { registerBackHandler } from './backStack';

const dialogs: HTMLElement[] = [];
let restoreShell: (() => void) | null = null;

function updateStack() {
  const active = dialogs.filter(node => node.isConnected && node.dataset.exiting !== 'true');
  active.forEach((node, i) => {
    if (i === active.length - 1) {
      node.removeAttribute('inert');
      node.removeAttribute('aria-hidden');
    } else {
      node.setAttribute('inert', '');
      node.setAttribute('aria-hidden', 'true');
    }
  });
  setModalOcclusionCount(active.length);
  if (!active.length && restoreShell) {
    restoreShell?.();
    restoreShell = null;
  }
}

function prefersReducedMotionNow(): boolean {
  if (import.meta.env.VITEST || typeof window === 'undefined') return true;
  try {
    return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  } catch {
    return false;
  }
}

export interface ModalProps {
  title: string;
  subtitle?: string;
  children: ReactNode;
  onClose: () => void;
  wide?: boolean;
  fullscreen?: boolean;
  className?: string;
  style?: CSSProperties;
  panelTourId?: string;
  onBack?: () => void;
  backLabel?: string;
}

export function Modal(props: ModalProps) {
  if (!NATIVE) {
    const { onBack: _onBack, backLabel: _backLabel, ...webProps } = props;
    return <WebModal {...webProps}/>;
  }
  return <NativeModal {...props}/>;
}

function NativeModal({ title, subtitle, children, onClose, wide = false, fullscreen = false, className = '', style, panelTourId, onBack, backLabel }: ModalProps) {
  const ref = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(typeof document !== 'undefined' ? document.activeElement as HTMLElement | null : null);
  const titleId = useId();
  const dragY = useRef(0);
  const setDragY = (value: number) => {
    dragY.current = value;
    if (ref.current) {
      ref.current.style.transitionProperty = value ? 'none' : '';
      ref.current.style.translate = value ? `0 ${value}px` : '';
    }
  };
  const dragStart = useRef<{ y: number; t: number } | null>(null);
  const [selfClosing, setSelfClosing] = useState(false);
  const [nested, setNested] = useState(false);
  const closeTimer = useRef<number | null>(null);
  const removeTimer = useRef<number | null>(null);
  const removedFromStack = useRef(false);
  const latestClose = useRef(onClose);
  latestClose.current = onClose;
  const latestOnBack = useRef(onBack);
  latestOnBack.current = onBack;
  const presenceResult = usePresence();
  const isPresent = presenceResult[0];
  const safeToRemove = presenceResult[1];
  const exiting = selfClosing || !isPresent;
  const exitingRef = useRef(exiting);
  exitingRef.current = exiting;

  const clearCloseTimer = () => {
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  };

  const requestClose = () => {
    if (exitingRef.current || closeTimer.current !== null) return;
    if (prefersReducedMotionNow()) {
      latestClose.current();
      return;
    }
    exitingRef.current = true;
    setSelfClosing(true);
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = null;
      latestClose.current();
    }, 165);
  };
  const close = useRef(requestClose);
  close.current = requestClose;

  const handleBackOrDismiss = () => {
    if (latestOnBack.current) {
      latestOnBack.current();
      return;
    }
    close.current();
  };
  const handleBackRef = useRef(handleBackOrDismiss);
  handleBackRef.current = handleBackOrDismiss;

  useLayoutEffect(() => {
    const previous = opener.current;
    if (!restoreShell) {
      const shells = Array.from(document.querySelectorAll('.app-shell,.study-chat-dock,.floating-study,.yansi-web-rail,.yansi-dot-anchor,.yansi-dot-popup'));
      const previousShells = shells.map(shell => ({ shell, hidden: shell.getAttribute('aria-hidden'), inert: shell.hasAttribute('inert') }));
      const overflow = document.body.style.overflow;
      shells.forEach(shell => { shell.setAttribute('aria-hidden', 'true'); shell.setAttribute('inert', ''); });
      document.body.style.overflow = 'hidden';
      restoreShell = () => {
        document.body.style.overflow = overflow;
        previousShells.forEach(({ shell, hidden, inert }) => {
          if (!inert) shell.removeAttribute('inert');
          if (hidden === null) shell.removeAttribute('aria-hidden');
          else shell.setAttribute('aria-hidden', hidden);
        });
      };
    }
    const node = ref.current!;
    if (!dialogs.includes(node)) dialogs.push(node);
    removedFromStack.current = false;
    node.dataset.exiting = 'false';
    setNested(dialogs.filter(item => item.isConnected).length > 1);
    updateStack();
    const focusable = () => Array.from(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),textarea:not(:disabled),select:not(:disabled),a[href],[tabindex="0"]') || [])
      .filter(n => !n.closest('[hidden]') && n.getAttribute('type') !== 'hidden');
    const handle = (e: KeyboardEvent) => {
      const activeDialogs = dialogs.filter(item => item.isConnected && item.dataset.exiting !== 'true');
      if (activeDialogs[activeDialogs.length - 1] !== node) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        handleBackRef.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const nodes = focusable(), first = nodes[0], last = nodes[nodes.length - 1];
      if (!first) { e.preventDefault(); ref.current?.focus(); return; }
      if (!ref.current?.contains(document.activeElement) || document.activeElement === ref.current) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
      else if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', handle);
    const removeBack = registerBackHandler(40, () => {
      if (exitingRef.current) return false;
      const activeDialogs = dialogs.filter(item => item.isConnected && item.dataset.exiting !== 'true');
      if (activeDialogs[activeDialogs.length - 1] !== node) return false;
      handleBackRef.current();
      return true;
    });
    if (!ref.current?.contains(document.activeElement)) ref.current?.focus({ preventScroll: true });
    return () => {
      clearCloseTimer();
      if (removeTimer.current !== null) {
        window.clearTimeout(removeTimer.current);
        removeTimer.current = null;
      }
      removeBack();
      document.removeEventListener('keydown', handle);
      const index = dialogs.indexOf(node);
      if (index >= 0) dialogs.splice(index, 1);
      removedFromStack.current = true;
      updateStack();
      if (previous?.isConnected && !previous.closest('[data-exiting="true"]')) previous.focus({ preventScroll: true });
    };
  }, []);

  // Leaving the active dialog stack as soon as exit starts keeps background layers
  // interactive immediately and avoids double-handling back presses during fade-out.
  useEffect(() => {
    if (!exiting || removedFromStack.current || !ref.current) return;
    ref.current.dataset.exiting = 'true';
    ref.current.setAttribute('inert', '');
    ref.current.setAttribute('aria-hidden', 'true');
    const index = dialogs.indexOf(ref.current);
    if (index >= 0) dialogs.splice(index, 1);
    removedFromStack.current = true;
    updateStack();
    if (!isPresent && safeToRemove) {
      // When selfClosing already played the visual exit, remove immediately.
      // Otherwise allow the external-unmount exit transition to run first.
      const delay = selfClosing ? 0 : 220;
      removeTimer.current = window.setTimeout(() => {
        removeTimer.current = null;
        safeToRemove();
      }, delay);
    }
  }, [exiting, isPresent, safeToRemove, selfClosing]);

  useEffect(() => () => {
    if (closeTimer.current !== null) window.clearTimeout(closeTimer.current);
    if (removeTimer.current !== null) window.clearTimeout(removeTimer.current);
  }, []);

  const onHandleTouchStart = (e: React.TouchEvent) => {
    if (fullscreen || exitingRef.current || e.touches.length !== 1) return;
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
      setDragY(0);
      close.current();
    } else {
      setDragY(0);
    }
  };

  const sheet = className.includes('mobile-choice-overlay') && typeof window !== 'undefined' && window.innerWidth < 760;
  const enterScale = fullscreen ? 0.99 : sheet ? 1 : 0.955;
  const enterY = sheet ? 72 : fullscreen ? 14 : 18;
  const exitScale = fullscreen ? 0.985 : sheet ? 1 : 0.965;
  const exitY = sheet ? 56 : fullscreen ? 10 : 12;
  const instant = import.meta.env.VITEST;

  return createPortal(
    <m.div
      className={`modal-overlay yansi-motion-overlay ${fullscreen ? 'fullscreen-overlay' : ''} ${nested ? 'is-nested-overlay' : ''} ${className}`}
      data-exiting={exiting ? 'true' : undefined}
      aria-hidden={exiting ? 'true' : undefined}
      style={exiting ? { pointerEvents: 'none' } : undefined}
      initial={instant ? false : { opacity: 0 }}
      animate={{ opacity: exiting ? 0 : 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: instant ? 0 : exiting ? 0.15 : 0.18, ease: GENTLE_EASE }}
      onMouseDown={e => { if (e.target === e.currentTarget && !exitingRef.current) close.current(); }}
    >
      <m.div
        data-tour={panelTourId}
        className={`modal yansi-motion-modal ${wide ? 'wide' : ''} ${fullscreen ? 'fullscreen' : ''}`}
        initial={instant ? false : { opacity: 0, scale: enterScale, y: enterY }}
        animate={exiting ? { opacity: 0, scale: exitScale, y: exitY } : { opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: exitScale, y: exitY }}
        transition={exiting
          ? { duration: instant ? 0 : 0.16, ease: GENTLE_EASE }
          : { ...(fullscreen ? SOFT_SPRING : { type: 'spring' as const, stiffness: 380, damping: 30, mass: 0.9 }), opacity: { duration: instant ? 0 : 0.16 } }}
        onAnimationComplete={() => {
          if (!isPresent && safeToRemove) {
            if (removeTimer.current !== null) {
              window.clearTimeout(removeTimer.current);
              removeTimer.current = null;
            }
            safeToRemove();
          }
          if (selfClosing && closeTimer.current !== null) {
            clearCloseTimer();
            latestClose.current();
          }
        }}
        style={style}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        ref={ref}
        tabIndex={-1}
      >
        <div className="sheet-handle" onTouchStart={onHandleTouchStart} onTouchMove={onHandleTouchMove} onTouchEnd={onHandleTouchEnd} onTouchCancel={() => { dragStart.current = null; setDragY(0); }}/>
        <header className="modal-header" onTouchStart={onHandleTouchStart} onTouchMove={onHandleTouchMove} onTouchEnd={onHandleTouchEnd} onTouchCancel={() => { dragStart.current = null; setDragY(0); }}>
          {onBack && (
            <button type="button" className="icon-button modal-back-button" aria-label={backLabel || '返回'} title={backLabel || '返回'} onClick={() => handleBackRef.current()}>
              <ChevronLeft size={20}/>
            </button>
          )}
          <div className="modal-header-text"><h2 id={titleId}>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
          <button type="button" className="icon-button modal-close-button" aria-label="关闭弹窗" onClick={() => close.current()}><X size={20}/></button>
        </header>
        <div className="modal-body">{children}</div>
      </m.div>
    </m.div>,
    document.body,
  );
}
