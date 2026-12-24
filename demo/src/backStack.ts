type BackHandler = () => boolean;

interface BackEntry {
  id: number;
  priority: number;
  handler: BackHandler;
}

const EXIT_WINDOW_MS = 1800;
let sequence = 0;
let entries: BackEntry[] = [];
let lastExitAttemptAt: number | null = null;

/**
 * Registers a layered back-gesture handler. Higher priority runs first;
 * handlers with the same priority run in LIFO (most recent first) order.
 */
export function registerBackHandler(priority: number, handler: BackHandler): () => void {
  const id = ++sequence;
  entries.push({ id, priority, handler });
  return () => {
    entries = entries.filter(entry => entry.id !== id);
  };
}

/**
 * Dispatches a hardware/system back gesture through registered UI layers.
 * Returns true if the app handled it, or false when the OS may exit/background.
 */
export function dispatchAppBack(): boolean {
  const ordered = [...entries].sort((a, b) => b.priority - a.priority || b.id - a.id);
  for (const entry of ordered) {
    try {
      if (entry.handler()) {
        lastExitAttemptAt = null;
        return true;
      }
    } catch {
      /* Ignore throwing layer handlers so deeper back targets still work. */
    }
  }

  const now = Date.now();
  if (lastExitAttemptAt !== null && now - lastExitAttemptAt < EXIT_WINDOW_MS) {
    lastExitAttemptAt = null;
    return false;
  }

  lastExitAttemptAt = now;
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('canvas-back-exit-hint'));
  }
  return true;
}

export function resetBackExitWindow(): void {
  lastExitAttemptAt = null;
}

/**
 * Returns true when a visible modal dialog is still on screen (excluding ones
 * that are already running their exit transition).
 */
export function hasOpenModalLayer(): boolean {
  if (typeof document === 'undefined') return false;
  return Boolean(document.querySelector('.modal-overlay:not([data-exiting="true"])'));
}

declare global {
  interface Window {
    __yansiHandleBack?: () => boolean;
  }
}

if (typeof window !== 'undefined') {
  window.__yansiHandleBack = dispatchAppBack;
}
