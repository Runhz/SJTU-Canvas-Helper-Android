import { useSyncExternalStore } from 'react';
import { cloudApi } from './cloud/cloudApi';
import { getCloudState } from './cloud/cloudStore';
import { prepareDownload } from './demoDownloads';

// Bound concurrent document buffers when a course is downloaded in bulk.
const waiting: Array<() => void> = [];
let slots = 3;
async function acquire() {
  if (slots > 0) { slots--; return; }
  await new Promise<void>(resolve => waiting.push(resolve));
}
function release() {
  const next = waiting.shift();
  if (next) next(); else slots++;
}

const listeners = new Set<() => void>();
const active = new Map<string, AbortController>();
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
let revision = 0;
function emit() { revision++; listeners.forEach(fn => fn()); }

type Transfer = { id: string; state: 'running' | 'failed' | 'completed'; progress: number };
const history = new Map<string, Transfer[]>();
function owner() {
  const state = getCloudState();
  return state.experienceMode === 'real' ? state.authStatus?.account?.tenant_id : undefined;
}
function records(key: string) {
  if (!history.has(key)) {
    let ids: string[] = [];
    try {
      const data = JSON.parse(sessionStorage.getItem('yansi-docs:' + key) || '[]');
      if (Array.isArray(data)) ids = data.filter(id => typeof id === 'string').slice(-100);
    } catch { /* private mode */ }
    history.set(key, ids.map(id => ({id, state: 'completed', progress: 100})));
  }
  return history.get(key)!;
}
function update(key: string, rows: Transfer[], persist = true) {
  history.set(key, rows);
  if (persist) {
    const ids = rows.filter(r => r.state === 'completed').map(r => r.id).slice(-100);
    try { sessionStorage.setItem('yansi-docs:' + key, JSON.stringify(ids)); } catch { /* memory only */ }
  }
  emit();
}
export function useTransfers(key?: string) {
  useSyncExternalStore(subscribe, () => revision);
  return key ? records(key) : [];
}
export function forgetTransfer(key: string, id?: string) {
  if (id) active.get(JSON.stringify([key,id,null]))?.abort();
  update(key,records(key).filter(r => id ? r.id !== id : r.state === 'running'));
}
export function saveBlob(blob: Blob, name: string) {
  const link = document.createElement('a');
  const url = URL.createObjectURL(blob);
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export async function downloadDocument(id: string, name: string, path?: string) {
  const key = owner();
  const mode = getCloudState().experienceMode;
  const track = key && !path ? key : undefined;
  const token = JSON.stringify([key,id,path || null]);
  if (active.has(token)) return;
  const job = new AbortController();
  active.set(token,job);
  function mark(state: Transfer['state'], progress: number) {
    if (!track || job.signal.aborted || owner() !== key) return;
    const rows = records(track);
    const row = {id,state,progress};
    update(track,rows.some(r => r.id === id) ? rows.map(r => r.id === id ? row : r) : [...rows,row],state !== 'running');
  }
  mark('running',0);
  await acquire();
  try {
    if (job.signal.aborted || owner() !== key || mode !== getCloudState().experienceMode) return;
    let last = 0;
    const blob = await prepareDownload(cloudApi.docDownloadUrl(id,path),job.signal,n => {
      if (n >= last+3) { last = n; mark('running', n); }
    },name);
    if (job.signal.aborted || owner() !== key || mode !== getCloudState().experienceMode) return;
    saveBlob(blob,name);
    mark('completed',100);
  } catch (error) {
    if (job.signal.aborted || owner() !== key) return;
    mark('failed',0);
    throw error;
  } finally {
    active.delete(token);
    release();
    if (track && (owner() !== key || getCloudState().experienceMode !== mode))
      update(track,records(track).filter(row=>row.id!==id || row.state!=='running'));
  }
}
