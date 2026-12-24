import { useSyncExternalStore } from 'react';
import type { ForgeTaskKind } from './cloudApi';

export interface ScientificPlaybook {
  id: string;
  name: string;
  kind: ForgeTaskKind;
  prompt: string;
  useReasoner: boolean;
  createdAt: number;
}

const STORAGE_KEY = 'yansi-scientific-playbooks-v1';
const listeners = new Set<() => void>();

let cachedRaw: string | null = null;
let cachedList: ScientificPlaybook[] = [];

function emit(): void {
  cachedRaw = null;
  listeners.forEach(fn => fn());
}

export function loadPlaybooks(): ScientificPlaybook[] {
  try {
    if (typeof localStorage === 'undefined') return cachedList;
    const raw = localStorage.getItem(STORAGE_KEY) || '[]';
    if (raw === cachedRaw) return cachedList;
    const parsed = JSON.parse(raw);
    const clean = Array.isArray(parsed)
      ? parsed.filter(
          (item): item is ScientificPlaybook =>
            Boolean(item) &&
            typeof item.id === 'string' &&
            typeof item.name === 'string' &&
            typeof item.prompt === 'string',
        )
      : [];
    cachedRaw = raw;
    cachedList = clean.slice(0, 12);
    return cachedList;
  } catch {
    return [];
  }
}

export function savePlaybook(input: {
  name: string;
  kind: ForgeTaskKind;
  prompt: string;
  useReasoner?: boolean;
}): ScientificPlaybook {
  const existing = loadPlaybooks();
  const cleanName = input.name.trim().slice(0, 28) || '自定义科研工作流';
  const entry: ScientificPlaybook = {
    id: `pb-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: cleanName,
    kind: input.kind,
    prompt: input.prompt.trim(),
    useReasoner: input.useReasoner !== false,
    createdAt: Date.now(),
  };
  const deduped = existing.filter(p => !(p.name === cleanName && p.kind === input.kind));
  const next = [entry, ...deduped].slice(0, 12);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore quota failure
  }
  emit();
  return entry;
}

export function deletePlaybook(id: string): void {
  const next = loadPlaybooks().filter(p => p.id !== id);
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore
  }
  emit();
}

export function subscribePlaybooks(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function usePlaybooks(): ScientificPlaybook[] {
  return useSyncExternalStore(subscribePlaybooks, loadPlaybooks, loadPlaybooks);
}
