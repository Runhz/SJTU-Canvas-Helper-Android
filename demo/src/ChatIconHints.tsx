import { useEffect, useRef } from 'react';

// A single floating label stays outside scrolling and animated toolbar containers.
export function ChatIconHints() {
  const anchor = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const root = anchor.current?.parentElement;
    if (!root) return;
    const tip = document.createElement('div');
    tip.className = 'chat-icon-hint';
    tip.setAttribute('role','tooltip');
    let target: HTMLElement | undefined;
    let timer: number | undefined;
    function hide() {
      window.clearTimeout(timer);
      target = undefined;
      tip.remove();
    }
    function show(event: Event) {
      if ('pointerType' in event && event.pointerType === 'touch') return;
      const el = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-chat-hint]') : null;
      if (!el || target === el || (event.type === 'focusin' && !el.matches(':focus-visible'))) return;
      hide();
      target = el;
      timer = window.setTimeout(() => {
        if (!el.isConnected || !el.dataset.chatHint) return hide();
        tip.textContent = el.dataset.chatHint;
        document.body.append(tip);
        const box = el.getBoundingClientRect();
        const x = box.left + (box.width - tip.offsetWidth) / 2;
        const above = box.top - tip.offsetHeight - 7;
        tip.style.left = Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, x)) + 'px';
        tip.style.top = (above >= 8 ? above : box.bottom + 7) + 'px';
      }, 200);
    }
    function leave(event: PointerEvent | FocusEvent) {
      if (event.relatedTarget instanceof Node && target?.contains(event.relatedTarget)) return;
      hide();
    }
    function escape(event: KeyboardEvent) { if (event.key === 'Escape') hide(); }
    const controller = new AbortController();
    const {signal} = controller;
    root.addEventListener('pointerover',show,{signal});
    root.addEventListener('focusin',show,{signal});
    root.addEventListener('pointerout',leave,{signal});
    root.addEventListener('focusout',leave,{signal});
    root.addEventListener('pointerdown',hide,{signal});
    root.addEventListener('click',hide,{signal});
    window.addEventListener('scroll',hide,{capture:true,signal});
    window.addEventListener('resize',hide,{signal});
    window.addEventListener('keydown',escape,{signal});
    return () => { controller.abort(); hide(); };
  },[]);
  return <span ref={anchor} hidden />;
}
