import { NATIVE, native } from './runtime';

let modalCount = 0;
const extraSources = new Map<string, boolean>();
let lastSentObscured: boolean | null = null;
let listenerInstalled = false;

function computeObscured(): boolean {
  if (modalCount > 0) return true;
  for (const active of extraSources.values()) {
    if (active) return true;
  }
  return false;
}

export function syncNativeOcclusion(): void {
  if (!NATIVE) return;
  const obscured = computeObscured();
  if (obscured === lastSentObscured) return;
  lastSentObscured = obscured;
  void native('playerControl', { action: 'occlusion', obscured }).catch(() => {});
  void native('documentPreviewControl', { action: 'occlusion', obscured }).catch(() => {});
}

export function setModalOcclusionCount(count: number): void {
  modalCount = Math.max(0, count);
  syncNativeOcclusion();
}

export function setExtraOcclusionSource(id: string, active: boolean): void {
  if (!id) return;
  if (active) extraSources.set(id, true);
  else extraSources.delete(id);
  syncNativeOcclusion();
}

export function isNativeOccluded(): boolean {
  return computeObscured();
}

function ensureListeners(): void {
  if (listenerInstalled || typeof window === 'undefined') return;
  listenerInstalled = true;
  window.addEventListener('yansi-native-occlusion', (event: Event) => {
    const detail = (event as CustomEvent<{ id?: string; active?: boolean }>).detail;
    if (detail?.id) setExtraOcclusionSource(detail.id, Boolean(detail.active));
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && extraSources.size) {
      extraSources.clear();
      syncNativeOcclusion();
    }
  });
}

ensureListeners();
