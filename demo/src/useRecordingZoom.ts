import { useRef } from 'react';
import { flushSync } from 'react-dom';
import './recordingZoom.css';

type Origin = { key: string; scroll: HTMLElement; top: number };
function scroller(page: HTMLElement) {
  for (let el = page.parentElement; el; el = el.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(el).overflowY)) return el;
  }
  return document.scrollingElement as HTMLElement || document.documentElement;
}

// Match only the clicked card in this pane. The list and player never coexist.
export function useRecordingZoom() {
  const page = useRef<HTMLDivElement>(null);
  const history = useRef(new Map<number, Origin>());
  function move(level: number, card: HTMLElement | null, update: () => void) {
    const before = page.current;
    if (!before) return update();
    const scroll = scroller(before);
    if (card) history.current.set(level, { key: card.dataset.zoomKey!, scroll, top: scroll.scrollTop });
    const origin = history.current.get(level);
    if (!card) history.current.delete(level);
    const start = (card || before).querySelector<HTMLElement>('[data-zoom-title]')?.getBoundingClientRect();
    flushSync(update);
    const next = page.current;
    if (!next || next === before) return;
    if (card) scroller(next).scrollTop = 0;
    else if (origin?.scroll.isConnected) origin.scroll.scrollTop = origin.top;
    if (!next.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;

    // Move the live heading independently. Never stretch a snapshot over the player.
    const target = card ? next : Array.from(next.querySelectorAll<HTMLElement>('[data-zoom-key]'))
      .find(el => el.dataset.zoomKey === origin?.key);
    const title = target?.querySelector<HTMLElement>('[data-zoom-title]');
    const end = title?.getBoundingClientRect();
    const duration = card ? 430 : 340;
    const easing = 'cubic-bezier(.22,.72,.18,1)';
    if (title && start && end && start.width && end.width) {
      // Keep long moves inside the heading area instead of flying over the video.
      const distance = Math.hypot(start.left-end.left, start.top-end.top);
      const factor = Math.min(1, 80 / Math.max(1, distance));
      title.animate([
        { transform: 'translate(' + (start.left-end.left)*factor + 'px,' + (start.top-end.top)*factor + 'px)' },
        { transform: 'translate(0,0)' },
      ], { duration, easing });
    }
    if (card) {
      next.dataset.zoomArrival = 'true';
      const content = next.querySelector<HTMLElement>('.yansi-real-lecture-list, .recording-study-workspace, .empty');
      content?.animate([
        { opacity: .68, transform: 'translateY(14px) scale(.97)', transformOrigin: '50% 0' },
        { opacity: 1, transform: 'none', transformOrigin: '50% 0' },
      ], { duration, easing });
    } else {
      target?.animate([{ backgroundColor: 'var(--accent-soft)' }, { backgroundColor: getComputedStyle(target).backgroundColor }],
        { duration: 480, easing });
    }
  }
  return { page, move };
}
