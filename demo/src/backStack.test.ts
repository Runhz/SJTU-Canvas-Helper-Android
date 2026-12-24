import { afterEach, describe, expect, it, vi } from 'vitest';
import { dispatchAppBack, registerBackHandler, resetBackExitWindow } from './backStack';

describe('layered backStack dispatch', () => {
  const cleanups: (() => void)[] = [];

  afterEach(() => {
    while (cleanups.length) cleanups.pop()?.();
    resetBackExitWindow();
    vi.useRealTimers();
  });

  it('runs higher priority handlers before lower priorities and falls through on false', () => {
    const log: string[] = [];
    cleanups.push(
      registerBackHandler(10, () => {
        log.push('tab');
        return true;
      }),
      registerBackHandler(40, () => {
        log.push('modal-miss');
        return false;
      }),
      registerBackHandler(30, () => {
        log.push('chat');
        return true;
      }),
    );

    expect(dispatchAppBack()).toBe(true);
    expect(log).toEqual(['modal-miss', 'chat']);
  });

  it('runs same-priority handlers in LIFO order', () => {
    const order: string[] = [];
    cleanups.push(
      registerBackHandler(50, () => {
        order.push('older');
        return false;
      }),
      registerBackHandler(50, () => {
        order.push('newer');
        return true;
      }),
    );

    expect(dispatchAppBack()).toBe(true);
    expect(order).toEqual(['newer']);
  });

  it('requires double back within 1.8s at root before returning false to Android', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-24T12:00:00Z'));

    const hinted = vi.fn();
    window.addEventListener('canvas-back-exit-hint', hinted);
    try {
      expect(window.__yansiHandleBack?.()).toBe(true);
      expect(hinted).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(900);
      expect(dispatchAppBack()).toBe(false);

      // Expired exit window restarts confirmation instead of exiting silently.
      expect(dispatchAppBack()).toBe(true);
      expect(hinted).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(1900);
      expect(dispatchAppBack()).toBe(true);
      expect(hinted).toHaveBeenCalledTimes(3);
    } finally {
      window.removeEventListener('canvas-back-exit-hint', hinted);
    }
  });
});
