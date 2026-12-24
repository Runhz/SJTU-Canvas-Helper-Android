import { useEffect, useRef } from 'react';

const COLUMN_SELECTOR = '.dashboard-summary, .dashboard-timeline';

export function useDualTouchScroll(enabled: boolean): React.RefObject<HTMLDivElement> {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const container = ref.current;
    if (!enabled || !container) return;

    const tracked = new Map<number, { col: HTMLElement; lastY: number }>();

    const recordTouches = (touches: TouchList) => {
      for (let i = 0; i < touches.length; i += 1) {
        const t = touches[i];
        if (!t || tracked.has(t.identifier)) continue;
        const target = t.target as Element | null;
        const col = target?.closest?.(COLUMN_SELECTOR) as HTMLElement | null;
        if (col && container.contains(col)) {
          tracked.set(t.identifier, { col, lastY: t.clientY });
        }
      }
    };

    const hasBothColumns = (touches: TouchList) => {
      let hasSummary = false;
      let hasTimeline = false;
      for (let i = 0; i < touches.length; i += 1) {
        const t = touches[i];
        const entry = t ? tracked.get(t.identifier) : undefined;
        if (!entry) continue;
        if (entry.col.classList.contains('dashboard-summary')) hasSummary = true;
        else if (entry.col.classList.contains('dashboard-timeline')) hasTimeline = true;
      }
      return hasSummary && hasTimeline;
    };

    const onTouchStart = (e: TouchEvent) => {
      recordTouches(e.touches);
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length <= 1) {
        for (let i = 0; i < e.touches.length; i += 1) {
          const t = e.touches[i];
          const entry = t ? tracked.get(t.identifier) : undefined;
          if (entry) entry.lastY = t.clientY;
        }
        return;
      }
      recordTouches(e.touches);
      if (!hasBothColumns(e.touches)) return;

      let scrolled = false;
      for (let i = 0; i < e.touches.length; i += 1) {
        const t = e.touches[i];
        const entry = t ? tracked.get(t.identifier) : undefined;
        if (!entry) continue;
        const dy = t.clientY - entry.lastY;
        entry.lastY = t.clientY;
        if (dy !== 0) {
          entry.col.scrollTop -= dy;
          scrolled = true;
        }
      }
      if (scrolled && e.cancelable) {
        e.preventDefault();
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      for (let i = 0; i < e.changedTouches.length; i += 1) {
        const t = e.changedTouches[i];
        if (t) tracked.delete(t.identifier);
      }
    };

    container.addEventListener('touchstart', onTouchStart, { passive: true });
    container.addEventListener('touchmove', onTouchMove, { passive: false });
    container.addEventListener('touchend', onTouchEnd, { passive: true });
    container.addEventListener('touchcancel', onTouchEnd, { passive: true });

    return () => {
      container.removeEventListener('touchstart', onTouchStart);
      container.removeEventListener('touchmove', onTouchMove);
      container.removeEventListener('touchend', onTouchEnd);
      container.removeEventListener('touchcancel', onTouchEnd);
      tracked.clear();
    };
  }, [enabled]);

  return ref;
}
