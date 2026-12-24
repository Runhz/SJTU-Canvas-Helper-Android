export const NOTE_OPEN_EVENT = 'yansi-open-note';
const PENDING_NOTE_KEY = 'yansi-pending-note';

/**
 * Ask the assistant workspace to open a specific note. The id is also kept in
 * sessionStorage so a lazily loaded AssistantHome can still consume it after
 * the navigation renders.
 */
export function requestNoteOpen(id: string) {
  if (!id) return;
  try {
    sessionStorage.setItem(PENDING_NOTE_KEY, id);
  } catch {
    // Storage can be unavailable in private modes; the live event still works.
  }
  window.dispatchEvent(new CustomEvent(NOTE_OPEN_EVENT, { detail: { id } }));
}

export function takePendingNote(): string {
  try {
    const id = sessionStorage.getItem(PENDING_NOTE_KEY) || '';
    if (id) sessionStorage.removeItem(PENDING_NOTE_KEY);
    return id;
  } catch {
    return '';
  }
}

export function clearPendingNote() {
  try {
    sessionStorage.removeItem(PENDING_NOTE_KEY);
  } catch {
    // Ignore unavailable storage.
  }
}
