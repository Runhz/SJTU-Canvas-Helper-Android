import { useSyncExternalStore } from 'react';
import { cloudApi, type UsageSummary } from './cloudApi';

export interface UsageStoreState {
  date: string;
  requestsToday: number;
  promptTokensToday: number;
  completionTokensToday: number;
  totalTokensToday: number;
  dailyTokenQuota: number;
  lastModel: string;
  syncedFromCloud: boolean;
  demoFreeAccess: boolean;
  requireUserKey: boolean;
  contextWindow: number;
}

const STORAGE_KEY = 'yansi-usage-quota-v1';
const DEFAULT_QUOTA = 200_000;
const DEFAULT_CONTEXT_WINDOW = 524_288;

function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function defaultState(quota = DEFAULT_QUOTA): UsageStoreState {
  return {
    date: todayIso(),
    requestsToday: 0,
    promptTokensToday: 0,
    completionTokensToday: 0,
    totalTokensToday: 0,
    dailyTokenQuota: Math.max(10_000, quota),
    lastModel: 'deepseek-chat',
    syncedFromCloud: false,
    demoFreeAccess: false,
    requireUserKey: false,
    contextWindow: DEFAULT_CONTEXT_WINDOW,
  };
}

function readStoredUsage(): UsageStoreState {
  const today = todayIso();
  try {
    if (typeof localStorage === 'undefined') return defaultState();
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (raw && typeof raw === 'object') {
      const quota = Number(raw.dailyTokenQuota) || DEFAULT_QUOTA;
      if (raw.date === today) {
        return {
          date: today,
          requestsToday: Number(raw.requestsToday) || 0,
          promptTokensToday: Number(raw.promptTokensToday) || 0,
          completionTokensToday: Number(raw.completionTokensToday) || 0,
          totalTokensToday: Number(raw.totalTokensToday) || 0,
          dailyTokenQuota: Math.max(10_000, quota),
          lastModel: typeof raw.lastModel === 'string' && raw.lastModel ? raw.lastModel : 'deepseek-chat',
          syncedFromCloud: Boolean(raw.syncedFromCloud),
          demoFreeAccess: Boolean(raw.demoFreeAccess),
          requireUserKey: Boolean(raw.requireUserKey),
          contextWindow: Number(raw.contextWindow) || DEFAULT_CONTEXT_WINDOW,
        };
      }
      return defaultState(quota);
    }
  } catch {
    // ignore storage errors
  }
  return defaultState();
}

function persistUsage(next: UsageStoreState): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore storage errors
  }
}

let usageState: UsageStoreState = readStoredUsage();
let cachedDaySnapshot: UsageStoreState | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  cachedDaySnapshot = null;
  persistUsage(usageState);
  listeners.forEach(fn => fn());
}

function rolloverIfNeeded(): UsageStoreState {
  const today = todayIso();
  if (usageState.date !== today) {
    usageState = defaultState(usageState.dailyTokenQuota);
    cachedDaySnapshot = null;
    persistUsage(usageState);
  }
  return usageState;
}

export function resetUsageStoreForTest(): void {
  usageState = defaultState();
  emit();
}

export function getUsageState(): UsageStoreState {
  const today = todayIso();
  if (usageState.date !== today) {
    if (
      !cachedDaySnapshot ||
      cachedDaySnapshot.date !== today ||
      cachedDaySnapshot.dailyTokenQuota !== usageState.dailyTokenQuota
    ) {
      cachedDaySnapshot = defaultState(usageState.dailyTokenQuota);
    }
    return cachedDaySnapshot;
  }
  return usageState;
}

export function subscribeUsageStore(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useUsageStore(): UsageStoreState {
  return useSyncExternalStore(subscribeUsageStore, getUsageState, getUsageState);
}

export function applyServerUsage(summary: UsageSummary, modelHint?: string): void {
  if (!summary || typeof summary.total_tokens_today !== 'number') return;
  const byModelKeys = summary.by_model ? Object.keys(summary.by_model) : [];
  usageState = {
    ...usageState,
    date: summary.date || todayIso(),
    requestsToday: Number(summary.requests_today) || 0,
    promptTokensToday: Number(summary.prompt_tokens_today) || 0,
    completionTokensToday: Number(summary.completion_tokens_today) || 0,
    totalTokensToday: Number(summary.total_tokens_today) || 0,
    dailyTokenQuota: Math.max(10_000, Number(summary.daily_token_quota) || usageState.dailyTokenQuota),
    lastModel: modelHint || byModelKeys[byModelKeys.length - 1] || usageState.lastModel,
    syncedFromCloud: true,
    ...(typeof summary.demo_free_access === 'boolean' ? { demoFreeAccess: summary.demo_free_access } : {}),
    ...(typeof summary.require_user_key === 'boolean' ? { requireUserKey: summary.require_user_key } : {}),
    ...(typeof summary.context_window === 'number' && summary.context_window > 0
      ? { contextWindow: summary.context_window }
      : {}),
  };
  emit();
}

export function recordLocalUsage(promptChars: number, completionChars: number, model = 'deepseek-chat'): void {
  const cur = rolloverIfNeeded();
  const pt = Math.max(1, Math.round(promptChars / 2));
  const ct = Math.max(1, Math.round(completionChars / 2));
  usageState = {
    ...cur,
    requestsToday: cur.requestsToday + 1,
    promptTokensToday: cur.promptTokensToday + pt,
    completionTokensToday: cur.completionTokensToday + ct,
    totalTokensToday: cur.totalTokensToday + pt + ct,
    lastModel: model || cur.lastModel,
  };
  emit();
}

export async function syncCloudUsage(): Promise<void> {
  try {
    const summary = await cloudApi.getUsage();
    applyServerUsage(summary);
  } catch {
    // ignore transient offline errors
  }
}

export async function updateDailyQuota(dailyTokenQuota: number, syncCloud = false): Promise<void> {
  const cleanQuota = Math.max(10_000, Math.min(50_000_000, Math.round(dailyTokenQuota)));
  usageState = { ...rolloverIfNeeded(), dailyTokenQuota: cleanQuota };
  emit();
  if (syncCloud) {
    try {
      const updated = await cloudApi.setUsageQuota(cleanQuota);
      applyServerUsage(updated);
    } catch {
      // ignore if backend unreachable
    }
  }
}

export function formatTokenCount(tokens: number): string {
  const safe = Math.max(0, Math.round(tokens));
  if (safe >= 1_000_000) return `${(safe / 1_000_000).toFixed(2).replace(/\.00$/, '')}M`;
  if (safe >= 10_000) return `${(safe / 1_000).toFixed(1).replace(/\.0$/, '')}k`;
  if (safe >= 1_000) return `${(safe / 1_000).toFixed(2).replace(/\.00$/, '')}k`;
  return String(safe);
}

if (typeof window !== 'undefined') {
  window.addEventListener('yansi-cloud-usage', ev => {
    const detail = (
      ev as CustomEvent<{
        summary?: UsageSummary;
        fallback?: { promptChars: number; completionChars: number; model: string };
      }>
    ).detail;
    if (detail?.summary) {
      applyServerUsage(detail.summary);
    } else if (detail?.fallback) {
      recordLocalUsage(detail.fallback.promptChars, detail.fallback.completionChars, detail.fallback.model);
    }
  });
}
