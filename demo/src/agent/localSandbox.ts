import { Channel, invoke } from '@tauri-apps/api/core';
import * as runtime from '../runtime';
import { accountIdFromScope } from './localActions';

export interface PyodideFileStatus {
  name: string;
  present: boolean;
  bytes: number;
}

export type PyodidePackId = 'docs' | 'math' | 'plot';

export interface PyodidePackStatus {
  id: PyodidePackId;
  name: string;
  description: string;
  packages: string[];
  approxSize: string;
  installed: boolean;
  fileCount: number;
  presentCount: number;
  totalBytes: number;
}

export interface PyodideStatus {
  installed: boolean;
  version: string;
  totalBytes: number;
  totalWithPacksBytes?: number;
  baseUrl: string | null;
  files: PyodideFileStatus[];
  packs?: PyodidePackStatus[];
  installedLockPackages?: string[];
  installedPureWheels?: string[];
}

export interface PyodideInstallProgress {
  phase: 'checking' | 'cached' | 'downloading' | 'verified';
  file?: string;
  index?: number;
  totalFiles?: number;
  bytes?: number;
  totalBytes?: number;
  mirror?: string;
}

export interface SandboxLinkedFolder {
  id: string;
  label: string;
  uri?: string;
  addedAt?: number;
}

export interface SandboxConfig {
  retentionDays: number;
  maxWorkspaceBytes: number;
  workspaceBytes: number;
  pinnedPaths: string[];
  linkedFolders: SandboxLinkedFolder[];
  lastCleanupAt: number;
  lastRemovedFiles: number;
  lastFreedBytes: number;
}

export interface SandboxCleanupResult {
  ok: boolean;
  removedFiles: number;
  freedBytes: number;
  remainingBytes: number;
  ranAt: number;
}

export interface SandboxFileEntry {
  path: string;
  name: string;
  dir: string;
  size: number;
  modifiedAt: number;
  readonly: boolean;
  pinned?: boolean;
}

export interface SandboxListResult {
  files: SandboxFileEntry[];
  stats: {
    totalFiles: number;
    totalBytes: number;
    workspaceBytes?: number;
    maxWorkspaceBytes?: number;
    retentionDays?: number;
    linkedFolders?: SandboxLinkedFolder[];
  };
}

export interface SandboxReadResult {
  path: string;
  name: string;
  size: number;
  encoding: 'utf8' | 'base64';
  content: string;
  truncated: boolean;
}

export interface SandboxWriteResult {
  path: string;
  name: string;
  bytes: number;
  savedPath?: string;
}

export interface SandboxExportResult {
  ok: true;
  path: string;
  name: string;
  bytes: number;
  savedPath: string;
  savedUri?: string;
  mime?: string;
  exported?: boolean;
}

export interface SandboxArtifact {
  path: string;
  name: string;
  bytes: number;
  mime: string;
  savedPath?: string;
  savedUri?: string;
  exported?: boolean;
  staged?: boolean;
  previewDataUrl?: string;
}

export interface SandboxRunResult {
  ok: boolean;
  engine: 'python' | 'javascript';
  route: 'local_sandbox';
  durationMs: number;
  stdout: string;
  stderr: string;
  returnValue?: string | null;
  writtenFiles: SandboxWriteResult[];
  artifacts?: SandboxArtifact[];
  discardedOutputs?: string[];
  deletedPaths: string[];
  exportedFiles: string[];
  mountedCount: number;
  skippedLargeFiles?: string[];
  timedOut?: boolean;
  needsPythonInstall?: boolean;
  error?: string;
  summary: string;
}

export type SandboxZone =
  | '/workspace/downloads'
  | '/workspace/imported'
  | '/workspace/linked'
  | '/workspace/out'
  | '/workspace';

const CANONICAL_PREFIX_MAP: ReadonlyArray<{ prefix: string; zone: SandboxZone }> = [
  { prefix: '/workspace/downloads', zone: '/workspace/downloads' },
  { prefix: '/in/downloads', zone: '/workspace/downloads' },
  { prefix: '/workspace/imported', zone: '/workspace/imported' },
  { prefix: '/in/imported', zone: '/workspace/imported' },
  { prefix: '/workspace/linked', zone: '/workspace/linked' },
  { prefix: '/in/linked', zone: '/workspace/linked' },
  { prefix: '/workspace/out', zone: '/workspace/out' },
  { prefix: '/out', zone: '/workspace/out' },
  { prefix: '/workspace', zone: '/workspace' },
  { prefix: '/work', zone: '/workspace' },
];

export const MAX_WORKSPACE_BYTES = 1_073_741_824;
const MAX_SINGLE_FILE_BYTES = 104_857_600;
const MAX_MOUNT_TOTAL_BYTES = 24_000_000;
const MAX_MOUNT_FILE_BYTES = 12_000_000;

export function bytesToBase64(bytes: Uint8Array): string {
  if (!bytes.length) return '';
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToBytes(b64: string): Uint8Array {
  if (!b64) return new Uint8Array(0);
  const clean = b64.replace(/\s+/g, '');
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export function utf8ToBytes(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

export function bytesToUtf8(bytes: Uint8Array): string {
  return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
}

export function mimeForFilename(name: string): string {
  const ext = name.split('.').pop()?.toLowerCase() || '';
  const table: Record<string, string> = {
    srt: 'application/x-subrip',
    vtt: 'text/vtt',
    txt: 'text/plain',
    md: 'text/markdown',
    csv: 'text/csv',
    tsv: 'text/tab-separated-values',
    json: 'application/json',
    xml: 'application/xml',
    html: 'text/html',
    zip: 'application/zip',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    svg: 'image/svg+xml',
    pdf: 'application/pdf',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    py: 'text/x-python',
    js: 'application/javascript',
  };
  return table[ext] || 'application/octet-stream';
}

export function normalizeSandboxPath(raw: string): { path: string; zone: SandboxZone; rel: string } {
  const input = String(raw || '').trim().replace(/\\/g, '/');
  if (!input || input.length > 240 || /[\u0000-\u001f]/.test(input)) {
    throw new Error('沙箱文件路径无效');
  }
  const prefixed = input.startsWith('/') ? input : `/${input}`;
  const matched = CANONICAL_PREFIX_MAP.find(item => prefixed === item.prefix || prefixed.startsWith(`${item.prefix}/`));
  if (!matched) {
    throw new Error('仅允许访问 /workspace/（含 downloads/、imported/、linked/、out/）目录');
  }
  const relRaw = prefixed.slice(matched.prefix.length).replace(/^\/+/, '').replace(/\/+$/, '');
  if (!relRaw) {
    throw new Error('必须指定具体文件名');
  }
  const parts = relRaw.split('/').filter(Boolean);
  for (const seg of parts) {
    if (seg === '.' || seg === '..' || seg.startsWith('.') || /[\\:*?"<>|]/.test(seg)) {
      throw new Error(`非法文件名片段：${seg}`);
    }
  }
  if (matched.zone === '/workspace/downloads' && parts.length > 1) {
    throw new Error('/workspace/downloads/ 不支持子目录');
  }
  const rel = parts.join('/');
  return {
    path: `${matched.zone}/${rel}`,
    zone: matched.zone,
    rel,
  };
}

export function isSandboxWritableZone(zone: SandboxZone): boolean {
  return zone === '/workspace' || zone === '/workspace/out';
}

function wildcardToRegex(pattern: string): RegExp {
  const escaped = pattern
    .trim()
    .replace(/[.+^${}()|[\]\\]/g, '\\$&')
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.');
  return new RegExp(escaped, 'i');
}

/* ---------------- Web / Vitest fallback memory store ---------------- */

interface MemEntry {
  bytes: Uint8Array;
  modifiedAt: number;
  readonly: boolean;
}

const memScopes = new Map<string, Map<string, MemEntry>>();

function memBucket(scope: string): Map<string, MemEntry> {
  const key = accountIdFromScope(scope) || scope || 'default';
  let bucket = memScopes.get(key);
  if (!bucket) {
    bucket = new Map();
    memScopes.set(key, bucket);
  }
  return bucket;
}

export function seedMemorySandboxFile(
  scope: string,
  virtualPath: string,
  content: string | Uint8Array,
): SandboxFileEntry {
  const parsed = normalizeSandboxPath(virtualPath);
  const bytes = typeof content === 'string' ? utf8ToBytes(content) : new Uint8Array(content);
  const modifiedAt = Date.now();
  const readonly = !isSandboxWritableZone(parsed.zone);
  memBucket(scope).set(parsed.path, { bytes, modifiedAt, readonly });
  return {
    path: parsed.path,
    name: parsed.rel.split('/').pop() || parsed.rel,
    dir: parsed.zone,
    size: bytes.length,
    modifiedAt,
    readonly,
  };
}

export function resetMemorySandboxForTest(scope?: string): void {
  if (scope !== undefined) {
    const key = accountIdFromScope(scope) || scope || 'default';
    memScopes.delete(key);
    memConfigMap.delete(key);
  } else {
    memScopes.clear();
    memConfigMap.clear();
  }
}

/* ---------------- Pyodide runtime management (Tauri IPC) ---------------- */

let activeInstallPromise: Promise<PyodideStatus> | null = null;
const progressListeners = new Set<(p: PyodideInstallProgress) => void>();

export function subscribePyodideProgress(cb: (p: PyodideInstallProgress) => void): () => void {
  progressListeners.add(cb);
  return () => {
    progressListeners.delete(cb);
  };
}

export async function getPyodideStatus(): Promise<PyodideStatus> {
  if (!runtime.NATIVE) {
    return {
      installed: false,
      version: '0.26.4',
      totalBytes: 0,
      baseUrl: null,
      files: [],
    };
  }
  return await invoke<PyodideStatus>('sandbox_pyodide_status');
}

export async function installPyodideRuntime(): Promise<PyodideStatus> {
  if (!runtime.NATIVE) {
    throw new Error('离线 Pyodide 运行时仅在安卓真机端支持下载安装');
  }
  if (activeInstallPromise) {
    return await activeInstallPromise;
  }
  const onProgress = new Channel<PyodideInstallProgress>();
  onProgress.onmessage = p => {
    progressListeners.forEach(fn => fn(p));
  };
  activeInstallPromise = invoke<PyodideStatus>('sandbox_pyodide_install', { onProgress }).finally(() => {
    activeInstallPromise = null;
  });
  return await activeInstallPromise;
}

export async function clearPyodideRuntime(): Promise<PyodideStatus> {
  terminateSandboxWorkers();
  if (!runtime.NATIVE) {
    return await getPyodideStatus();
  }
  return await invoke<PyodideStatus>('sandbox_pyodide_clear');
}

export async function installPyodidePack(packId: PyodidePackId): Promise<PyodideStatus> {
  if (!runtime.NATIVE) {
    throw new Error('按需科学计算/文档扩展包仅在安卓真机端支持下载安装');
  }
  terminateSandboxWorkers();
  const onProgress = new Channel<PyodideInstallProgress>();
  onProgress.onmessage = p => {
    progressListeners.forEach(fn => fn(p));
  };
  const next = await invoke<PyodideStatus>('sandbox_pyodide_install_pack', { packId, onProgress });
  terminateSandboxWorkers();
  return next;
}

export async function removePyodidePack(packId: PyodidePackId): Promise<PyodideStatus> {
  terminateSandboxWorkers();
  if (!runtime.NATIVE) {
    return await getPyodideStatus();
  }
  const next = await invoke<PyodideStatus>('sandbox_pyodide_remove_pack', { packId });
  terminateSandboxWorkers();
  return next;
}

const memConfigMap = new Map<string, { retentionDays: number; pinnedPaths: string[] }>();

function getMemConfig(scope: string): { retentionDays: number; pinnedPaths: string[] } {
  const key = accountIdFromScope(scope) || scope || 'default';
  let cfg = memConfigMap.get(key);
  if (!cfg) {
    cfg = { retentionDays: 7, pinnedPaths: [] };
    memConfigMap.set(key, cfg);
  }
  return cfg;
}

/* ---------------- Workspace file operations ---------------- */

export async function listSandboxFiles(
  scope: string,
  options: { dir?: string; pattern?: string } = {},
): Promise<SandboxListResult> {
  let raw: SandboxListResult;
  if (runtime.NATIVE) {
    raw = await runtime.native<SandboxListResult>('sandboxListFiles');
  } else {
    const bucket = memBucket(scope);
    const files: SandboxFileEntry[] = [];
    let totalBytes = 0;
    bucket.forEach((entry, path) => {
      const parsed = normalizeSandboxPath(path);
      totalBytes += entry.bytes.length;
      files.push({
        path,
        name: parsed.rel.split('/').pop() || parsed.rel,
        dir: parsed.zone,
        size: entry.bytes.length,
        modifiedAt: entry.modifiedAt,
        readonly: entry.readonly,
      });
    });
    files.sort((a, b) => b.modifiedAt - a.modifiedAt || a.path.localeCompare(b.path));
    raw = {
      files,
      stats: {
        totalFiles: files.length,
        totalBytes,
        workspaceBytes: totalBytes,
        maxWorkspaceBytes: MAX_WORKSPACE_BYTES,
        retentionDays: getMemConfig(scope).retentionDays,
        linkedFolders: [],
      },
    };
  }

  let filtered = raw.files || [];
  if (options.dir && options.dir !== 'all') {
    const dirNorm = options.dir.trim().replace(/\/+$/, '');
    const rawPrefix = dirNorm.startsWith('/') ? dirNorm : `/${dirNorm}`;
    if (rawPrefix === '/work') {
      filtered = filtered.filter(f => f.dir === '/workspace');
    } else if (rawPrefix === '/in') {
      filtered = filtered.filter(
        f =>
          f.dir === '/workspace/downloads' ||
          f.dir === '/workspace/imported' ||
          f.dir === '/workspace/linked',
      );
    } else {
      const matchedDir = CANONICAL_PREFIX_MAP.find(
        item => rawPrefix === item.prefix || rawPrefix.startsWith(`${item.prefix}/`),
      );
      const canonical = matchedDir
        ? `${matchedDir.zone}${rawPrefix.slice(matchedDir.prefix.length)}`.replace(/\/+$/, '')
        : rawPrefix;
      filtered = filtered.filter(f => f.dir === canonical || f.path.startsWith(`${canonical}/`));
    }
  }
  if (options.pattern && options.pattern.trim()) {
    const re = wildcardToRegex(options.pattern);
    filtered = filtered.filter(f => re.test(f.name) || re.test(f.path));
  }
  return {
    files: filtered,
    stats: raw.stats || {
      totalFiles: filtered.length,
      totalBytes: filtered.reduce((acc, f) => acc + f.size, 0),
    },
  };
}

export async function readSandboxFile(
  scope: string,
  virtualPath: string,
  options: { encoding?: 'utf8' | 'base64'; maxBytes?: number } = {},
): Promise<SandboxReadResult> {
  const parsed = normalizeSandboxPath(virtualPath);
  const encoding = options.encoding === 'base64' ? 'base64' : 'utf8';
  const maxBytes = Math.min(16_000_000, Math.max(1, options.maxBytes ?? 8_000_000));

  if (runtime.NATIVE) {
    return await runtime.native<SandboxReadResult>('sandboxReadFile', {
      path: parsed.path,
      encoding,
      maxBytes,
    });
  }

  const hit = memBucket(scope).get(parsed.path);
  if (!hit) {
    throw new Error(`找不到沙箱文件：${parsed.path}`);
  }
  const truncated = hit.bytes.length > maxBytes;
  const sliced = truncated ? hit.bytes.subarray(0, maxBytes) : hit.bytes;
  return {
    path: parsed.path,
    name: parsed.rel.split('/').pop() || parsed.rel,
    size: hit.bytes.length,
    encoding,
    content: encoding === 'base64' ? bytesToBase64(sliced) : bytesToUtf8(sliced),
    truncated,
  };
}

export async function writeSandboxFile(
  scope: string,
  virtualPath: string,
  payload: { text?: string; base64?: string; exportToDownloads?: boolean; mime?: string },
): Promise<SandboxWriteResult> {
  const parsed = normalizeSandboxPath(virtualPath);
  if (!isSandboxWritableZone(parsed.zone)) {
    throw new Error('输入与外挂目录为只读，仅允许写入 /workspace/ 或 /workspace/out/');
  }

  const name = parsed.rel.split('/').pop() || 'output.bin';
  const mime = payload.mime || mimeForFilename(name);
  const exportToDownloads = payload.exportToDownloads === true;

  if (runtime.NATIVE) {
    return await runtime.native<SandboxWriteResult>('sandboxWriteFile', {
      path: parsed.path,
      mime,
      exportToDownloads,
      ...(payload.base64 !== undefined ? { base64: payload.base64 } : { text: payload.text ?? '' }),
    });
  }

  const bytes =
    payload.base64 !== undefined ? base64ToBytes(payload.base64) : utf8ToBytes(payload.text ?? '');
  if (bytes.length > MAX_SINGLE_FILE_BYTES) {
    throw new Error('单文件大小不能超过 100 MB');
  }
  memBucket(scope).set(parsed.path, {
    bytes,
    modifiedAt: Date.now(),
    readonly: false,
  });
  return {
    path: parsed.path,
    name,
    bytes: bytes.length,
    ...(exportToDownloads ? { savedPath: `Download/Canvas随行/${name}` } : {}),
  };
}

/** Explicit final-step export. Intermediate sandbox files never reach Downloads implicitly. */
export async function exportSandboxFile(
  scope: string,
  virtualPath: string,
  mime?: string,
): Promise<SandboxExportResult> {
  const parsed = normalizeSandboxPath(virtualPath);
  if (!isSandboxWritableZone(parsed.zone)) {
    throw new Error('只有沙箱可写目录中的文件才能导出到下载目录');
  }
  const name = parsed.rel.split('/').pop() || 'output.bin';
  const resolvedMime = mime || mimeForFilename(name);
  if (runtime.NATIVE) {
    const saved = await runtime.native<{ savedPath?: string; savedUri?: string; name?: string; bytes?: number }>('sandboxExportFile', {
      path: parsed.path,
      mime: resolvedMime,
    });
    return {
      ok: true,
      path: parsed.path,
      name: saved.name || name,
      bytes: Number(saved.bytes || 0),
      savedPath: saved.savedPath || `下载文件夹/${saved.name || name}`,
      ...(saved.savedUri ? { savedUri: saved.savedUri } : {}),
      mime: resolvedMime,
      exported: true,
    };
  }
  const hit = memBucket(scope).get(parsed.path);
  let resolved=hit;
  if(!resolved&&!scope){
    for(const bucket of memScopes.values()){
      const candidate=bucket.get(parsed.path);
      if(candidate){resolved=candidate;break;}
    }
  }
  if (!resolved) throw new Error(`找不到沙箱文件：${parsed.path}`);
  return {
    ok: true,
    path: parsed.path,
    name,
    bytes: resolved.bytes.length,
    savedPath: `Download/Canvas随行/${name}`,
    mime: resolvedMime,
    exported: true,
  };
}

export async function deleteSandboxFile(
  scope: string,
  virtualPath: string,
  allowImported = false,
): Promise<{ ok: boolean; deleted: boolean; path: string }> {
  const parsed = normalizeSandboxPath(virtualPath);
  if (!isSandboxWritableZone(parsed.zone) && !(parsed.zone === '/workspace/imported' && allowImported)) {
    throw new Error('系统下载与外部授权目录仅只读映射，仅可删除 /workspace/ 或 /workspace/out/ 文件');
  }
  if (runtime.NATIVE) {
    return await runtime.native<{ ok: boolean; deleted: boolean; path: string }>('sandboxDeleteFile', {
      path: parsed.path,
      allowImported,
    });
  }
  const deleted = memBucket(scope).delete(parsed.path);
  return { ok: true, deleted, path: parsed.path };
}

export async function importFilesToSandbox(): Promise<{
  files: Array<{ path: string; name: string; size: number; mime: string }>;
}> {
  if (!runtime.NATIVE) {
    throw new Error('文件选择器仅在安卓客户端可用');
  }
  return await runtime.native<{ files: Array<{ path: string; name: string; size: number; mime: string }> }>(
    'sandboxImportFiles',
  );
}

export async function linkSandboxFolder(): Promise<{
  cancelled?: boolean;
  ok?: boolean;
  id?: string;
  label?: string;
  linkedFolders?: SandboxLinkedFolder[];
}> {
  if (!runtime.NATIVE) {
    throw new Error('外挂本地目录（SAF）仅在安卓客户端可用');
  }
  return await runtime.native<{
    cancelled?: boolean;
    ok?: boolean;
    id?: string;
    label?: string;
    linkedFolders?: SandboxLinkedFolder[];
  }>('sandboxLinkFolder');
}

export async function unlinkSandboxFolder(id: string): Promise<{
  ok: boolean;
  linkedFolders: SandboxLinkedFolder[];
}> {
  if (!runtime.NATIVE) {
    return { ok: true, linkedFolders: [] };
  }
  return await runtime.native<{ ok: boolean; linkedFolders: SandboxLinkedFolder[] }>('sandboxUnlinkFolder', {
    id,
  });
}

export async function getSandboxConfig(scope: string): Promise<SandboxConfig> {
  if (runtime.NATIVE) {
    return await runtime.native<SandboxConfig>('sandboxGetConfig');
  }
  const cfg = getMemConfig(scope);
  let workspaceBytes = 0;
  memBucket(scope).forEach((v, k) => {
    if (!k.startsWith('/workspace/downloads/') && !k.startsWith('/workspace/linked/')) {
      workspaceBytes += v.bytes.length;
    }
  });
  return {
    retentionDays: cfg.retentionDays,
    maxWorkspaceBytes: MAX_WORKSPACE_BYTES,
    workspaceBytes,
    pinnedPaths: [...cfg.pinnedPaths],
    linkedFolders: [],
    lastCleanupAt: 0,
    lastRemovedFiles: 0,
    lastFreedBytes: 0,
  };
}

export async function saveSandboxConfig(
  scope: string,
  patch: { retentionDays?: number; pinnedPaths?: string[] },
): Promise<SandboxConfig> {
  if (runtime.NATIVE) {
    return await runtime.native<SandboxConfig>('sandboxSaveConfig', patch);
  }
  const cfg = getMemConfig(scope);
  if (typeof patch.retentionDays === 'number' && [3, 7, 14, 30].includes(patch.retentionDays)) {
    cfg.retentionDays = patch.retentionDays;
  }
  if (Array.isArray(patch.pinnedPaths)) {
    cfg.pinnedPaths = patch.pinnedPaths.filter(Boolean);
  }
  return await getSandboxConfig(scope);
}

export async function runSandboxCleanup(scope: string, forceAllTemp = false): Promise<SandboxCleanupResult> {
  if (runtime.NATIVE) {
    return await runtime.native<SandboxCleanupResult>('sandboxRunCleanup', { forceAllTemp });
  }
  const bucket = memBucket(scope);
  const cfg = getMemConfig(scope);
  const cutoff = Date.now() - cfg.retentionDays * 86_400_000;
  let removedFiles = 0;
  let freedBytes = 0;
  Array.from(bucket.entries()).forEach(([path, entry]) => {
    if (path.startsWith('/workspace/downloads/') || path.startsWith('/workspace/linked/')) return;
    if (cfg.pinnedPaths.includes(path)) return;
    const isTemp = !path.startsWith('/workspace/out/') && !path.startsWith('/workspace/imported/');
    if ((forceAllTemp && isTemp) || entry.modifiedAt < cutoff) {
      removedFiles += 1;
      freedBytes += entry.bytes.length;
      bucket.delete(path);
    }
  });
  const after = await getSandboxConfig(scope);
  return {
    ok: true,
    removedFiles,
    freedBytes,
    remainingBytes: after.workspaceBytes,
    ranAt: Date.now(),
  };
}

export async function clearSandboxWorkspace(
  scope: string,
  includeImported = true,
): Promise<{ ok: boolean; workspaceBytes: number }> {
  if (runtime.NATIVE) {
    return await runtime.native<{ ok: boolean; workspaceBytes: number }>('sandboxClearWorkspace', {
      includeImported,
    });
  }
  const bucket = memBucket(scope);
  Array.from(bucket.keys()).forEach(key => {
    const isRo = key.startsWith('/workspace/downloads/') || key.startsWith('/workspace/linked/');
    const isImp = key.startsWith('/workspace/imported/');
    if (!isRo && (!isImp || includeImported)) {
      bucket.delete(key);
    }
  });
  return { ok: true, workspaceBytes: 0 };
}

/* ---------------- Isolated Web Worker execution ---------------- */

interface WorkerRawResult {
  id: string;
  ok: boolean;
  engine: 'python' | 'javascript';
  stdout: string;
  stderr: string;
  returnValue: string | null;
  writtenFiles: Array<{ path: string; base64: string; bytes: number; previewDataUrl?: string }>;
  deletedPaths: string[];
  discardedOutputs?: string[];
}

const workers: { javascript: Worker | null; python: Worker | null } = {
  javascript: null,
  python: null,
};

let workerPackSig: string | null = null;

const engineLocks: { javascript: Promise<void>; python: Promise<void> } = {
  javascript: Promise.resolve(),
  python: Promise.resolve(),
};

export function terminateSandboxWorkers(): void {
  if (workers.javascript) {
    workers.javascript.terminate();
    workers.javascript = null;
  }
  if (workers.python) {
    workers.python.terminate();
    workers.python = null;
  }
  workerPackSig = null;
}

function withEngineLock<T>(engine: 'javascript' | 'python', task: () => Promise<T>): Promise<T> {
  const prev = engineLocks[engine];
  let release!: () => void;
  const gate = new Promise<void>(res => {
    release = res;
  });
  engineLocks[engine] = prev.then(() => gate, () => gate);
  return prev.then(task, task).finally(() => release());
}

function getOrCreateWorker(engine: 'javascript' | 'python'): Worker {
  const existing = workers[engine];
  if (existing) return existing;
  if (typeof Worker === 'undefined') {
    throw new Error('当前环境不支持 Web Worker 隔离沙箱');
  }
  const worker = new Worker('/sandbox-worker.js');
  workers[engine] = worker;
  return worker;
}

function runInWorker(
  engine: 'javascript' | 'python',
  payload: Record<string, unknown>,
  timeoutMs: number,
): Promise<WorkerRawResult> {
  return withEngineLock(engine, () => {
    return new Promise<WorkerRawResult>((resolve, reject) => {
      let worker: Worker;
      try {
        worker = getOrCreateWorker(engine);
      } catch (e) {
        reject(e);
        return;
      }

      const id = `sbx-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      let settled = false;

      const cleanup = () => {
        worker.removeEventListener('message', onMessage);
        worker.removeEventListener('error', onError);
        clearTimeout(timer);
      };

      const onMessage = (event: MessageEvent<WorkerRawResult>) => {
        const data = event.data;
        if (!data || data.id !== id || settled) return;
        settled = true;
        cleanup();
        resolve(data);
      };

      const onError = (err: ErrorEvent) => {
        if (settled) return;
        settled = true;
        cleanup();
        worker.terminate();
        workers[engine] = null;
        reject(new Error(err.message || '沙箱 Worker 异常退出'));
      };

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        cleanup();
        worker.terminate();
        workers[engine] = null;
        const timeoutErr = new Error(`沙箱执行超时（超过 ${Math.round(timeoutMs / 1000)} 秒已强行终止）`);
        timeoutErr.name = 'SandboxTimeoutError';
        reject(timeoutErr);
      }, timeoutMs);

      worker.addEventListener('message', onMessage);
      worker.addEventListener('error', onError);
      worker.postMessage({ ...payload, id });
    });
  });
}

export async function runLocalSandboxScript(options: {
  scope: string;
  language: 'python' | 'javascript';
  code: string;
  inputFiles?: string[];
  timeoutMs?: number;
  autoInstallPython?: boolean;
}): Promise<SandboxRunResult> {
  const started = performance.now();
  const engine = options.language === 'javascript' ? 'javascript' : 'python';
  const code = String(options.code || '');
  if(engine==='python'&&typeof navigator!=='undefined'&&Number(/Chrome\/(\d+)/.exec(navigator.userAgent)?.[1]||999)<91){
    const error='此设备的 Android System WebView 版本过旧，更新后再运行 Python。仍可使用 JavaScript 工具。';
    return {ok:false,engine,route:'local_sandbox',durationMs:0,stdout:'',stderr:error,writtenFiles:[],deletedPaths:[],exportedFiles:[],mountedCount:0,error,summary:error};
  }
  if (!code.trim()) {
    return {
      ok: false,
      engine,
      route: 'local_sandbox',
      durationMs: 0,
      stdout: '',
      stderr: '',
      writtenFiles: [],
      deletedPaths: [],
      exportedFiles: [],
      mountedCount: 0,
      error: '请提供需要在沙箱中执行的脚本代码',
      summary: '未执行：缺少脚本代码',
    };
  }

  const timeoutMs = Math.min(30_000, Math.max(1_000, Math.round(options.timeoutMs ?? 15_000)));

  let pyodideBaseUrl = '';
  let lockPackages: string[] = [];
  let pureWheels: string[] = [];
  if (engine === 'python') {
    let status = await getPyodideStatus();
    if (!status.installed && runtime.NATIVE && options.autoInstallPython !== false) {
      try {
        status = await installPyodideRuntime();
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        return {
          ok: false,
          engine: 'python',
          route: 'local_sandbox',
          durationMs: Math.round(performance.now() - started),
          stdout: '',
          stderr: msg,
          writtenFiles: [],
          deletedPaths: [],
          exportedFiles: [],
          mountedCount: 0,
          needsPythonInstall: true,
          error: `本机 Python 运行时（Pyodide）自动下载失败：${msg}。可改用 language="javascript" 零延迟完成处理。`,
          summary: `Python 运行时未安装：${msg}`,
        };
      }
    }
    if (!status.installed || !status.baseUrl) {
      return {
        ok: false,
        engine: 'python',
        route: 'local_sandbox',
        durationMs: Math.round(performance.now() - started),
        stdout: '',
        stderr: '本机 Python 运行时尚未下载就绪',
        writtenFiles: [],
        deletedPaths: [],
        exportedFiles: [],
        mountedCount: 0,
        needsPythonInstall: true,
        error: '本机 Python 运行时（Pyodide）尚未就绪；请在设置 -> 本机隔离沙箱中下载，或改用 language="javascript"。',
        summary: '本机 Python 尚未安装',
      };
    }
    pyodideBaseUrl = status.baseUrl;
    lockPackages = [...(status.installedLockPackages || [])].sort();
    pureWheels = [...(status.installedPureWheels || [])].sort();
    const nextPackSig = `${pyodideBaseUrl}|${JSON.stringify(lockPackages)}|${JSON.stringify(pureWheels)}`;
    if (workers.python && workerPackSig !== nextPackSig) {
      workers.python.terminate();
      workers.python = null;
    }
    workerPackSig = nextPackSig;
  }

  const listing = await listSandboxFiles(options.scope);
  const existingMap = new Map(listing.files.map(f => [f.path, f]));
  const pathsToMount: string[] = [];
  const skippedLargeFiles: string[] = [];

  if (Array.isArray(options.inputFiles)) {
    let total = 0;
    for (const raw of options.inputFiles) {
      const norm = normalizeSandboxPath(raw).path;
      const meta = existingMap.get(norm);
      if (!meta) {
        return {
          ok: false,
          engine,
          route: 'local_sandbox',
          durationMs: Math.round(performance.now() - started),
          stdout: '',
          stderr: '',
          writtenFiles: [],
          deletedPaths: [],
          exportedFiles: [],
          mountedCount: 0,
          error: `指定的输入文件不存在：${norm}`,
          summary: `输入文件缺失：${norm}`,
        };
      }
      if (meta.size > MAX_MOUNT_FILE_BYTES || total + meta.size > MAX_MOUNT_TOTAL_BYTES) {
        return {
          ok: false,
          engine,
          route: 'local_sandbox',
          durationMs: Math.round(performance.now() - started),
          stdout: '',
          stderr: '',
          writtenFiles: [],
          deletedPaths: [],
          exportedFiles: [],
          mountedCount: 0,
          error: `挂载文件过大（单文件限 8 MB，单次总计限 12 MB）：${norm}`,
          summary: '挂载文件大小超出沙箱内存限额',
        };
      }
      total += meta.size;
      pathsToMount.push(norm);
    }
  } else {
    let total = 0;
    for (const entry of listing.files) {
      if (entry.size > MAX_MOUNT_FILE_BYTES || total + entry.size > MAX_MOUNT_TOTAL_BYTES) {
        skippedLargeFiles.push(entry.path);
        continue;
      }
      total += entry.size;
      pathsToMount.push(entry.path);
    }
  }

  const mountedFiles: Array<{ path: string; base64: string }> = [];
  for (const path of pathsToMount) {
    const read = await readSandboxFile(options.scope, path, {
      encoding: 'base64',
      maxBytes: MAX_MOUNT_FILE_BYTES,
    });
    mountedFiles.push({ path: read.path, base64: read.content });
  }

  let workerRes: WorkerRawResult;
  try {
    workerRes = await runInWorker(
      engine,
      engine === 'python'
        ? { type: 'run_python', baseUrl: pyodideBaseUrl, code, mountedFiles, lockPackages, pureWheels }
        : { type: 'run_js', code, mountedFiles },
      timeoutMs,
    );
  } catch (e) {
    const isTimeout = e instanceof Error && e.name === 'SandboxTimeoutError';
    const message = e instanceof Error ? e.message : String(e);
    return {
      ok: false,
      engine,
      route: 'local_sandbox',
      durationMs: Math.round(performance.now() - started),
      stdout: '',
      stderr: message,
      writtenFiles: [],
      deletedPaths: [],
      exportedFiles: [],
      mountedCount: mountedFiles.length,
      ...(skippedLargeFiles.length ? { skippedLargeFiles } : {}),
      ...(isTimeout ? { timedOut: true } : {}),
      error: message,
      summary: message,
    };
  }

  const writtenFiles: SandboxWriteResult[] = [];
  const artifacts: SandboxArtifact[] = [];
  const exportedFiles: string[] = [];
  const deletedPaths: string[] = [];
  // A failed script is treated as an atomic trial: do not persist partial outputs
  // or turn intermediate files into user-visible downloads.
  if (workerRes.ok) {
    for (const wf of workerRes.writtenFiles || []) {
      const isOut = wf.path.startsWith('/workspace/out/') || wf.path.startsWith('/out/');
      const saved = await writeSandboxFile(options.scope, wf.path, {
        base64: wf.base64,
        exportToDownloads: false,
      });
      writtenFiles.push(saved);
      if (isOut) {
        artifacts.push({
          path: saved.path,
          name: saved.name,
          bytes: saved.bytes,
          mime: mimeForFilename(saved.name),
          exported: false,
          staged: true,
          ...(wf.previewDataUrl ? { previewDataUrl: wf.previewDataUrl } : {}),
        });
      }
    }

    for (const dp of workerRes.deletedPaths || []) {
      const res = await deleteSandboxFile(options.scope, dp, false).catch(() => ({ deleted: false, path: dp }));
      if (res.deleted) deletedPaths.push(res.path);
    }
  }

  const durationMs = Math.max(1, Math.round(performance.now() - started));
  const summaryParts = [
    workerRes.ok
      ? `${engine === 'python' ? 'Python 3.12' : 'JS 隔离沙箱'}执行成功（${durationMs} ms）`
      : `${engine === 'python' ? 'Python 3.12' : 'JS 隔离沙箱'}执行失败`,
  ];
  if (writtenFiles.length) {
    summaryParts.push(`已保存 ${writtenFiles.length} 个中间或成品文件到沙箱`);
  }
  if (artifacts.length) {
    summaryParts.push('已写入沙箱暂存区（手机下载目录中还没有此文件）');
  }
  if (workerRes.discardedOutputs?.length) {
    summaryParts.push(`已拒绝 ${workerRes.discardedOutputs.length} 个失败脚本生成的成品，未写入个人区`);
  }
  if (exportedFiles.length) {
    summaryParts.push(`已导出至 ${exportedFiles.join('、')}`);
  }

  return {
    ok: workerRes.ok,
    engine,
    route: 'local_sandbox',
    durationMs,
    stdout: workerRes.stdout || '',
    stderr: workerRes.stderr || '',
    returnValue: workerRes.returnValue,
    writtenFiles,
    ...(artifacts.length ? { artifacts } : {}),
    ...(workerRes.discardedOutputs?.length ? { discardedOutputs: workerRes.discardedOutputs } : {}),
    deletedPaths,
    exportedFiles,
    mountedCount: mountedFiles.length,
    ...(skippedLargeFiles.length ? { skippedLargeFiles } : {}),
    ...(!workerRes.ok ? { error: workerRes.stderr || '脚本执行报错' } : {}),
    summary: summaryParts.join('；'),
  };
}

export async function selfTestLocalPython(scope: string): Promise<{
  ok: boolean;
  version: string;
  networkBlocked: boolean;
  readonlyProtected: boolean;
  durationMs: number;
  stdout: string;
  error?: string;
}> {
  let readonlyProtected = false;
  try {
    await writeSandboxFile(scope, '/workspace/downloads/__forbidden.txt', { text: 'no' });
  } catch {
    readonlyProtected = true;
  }

  const code = `
import sys, json, re, zipfile

net_blocked = False
try:
    from js import fetch
    fetch('https://example.com')
except Exception:
    net_blocked = True

with open('/workspace/_py_selftest.txt', 'w', encoding='utf-8') as f:
    f.write('ok')

print(json.dumps({
    'version': sys.version.split()[0],
    're': bool(re.match(r'\\d+', '42')),
    'zip': hasattr(zipfile, 'ZipFile'),
    'net_blocked': net_blocked,
}))
`;
  const res = await runLocalSandboxScript({
    scope,
    language: 'python',
    code,
    inputFiles: [],
    timeoutMs: 25_000,
    autoInstallPython: false,
  });
  await deleteSandboxFile(scope, '/workspace/_py_selftest.txt').catch(() => {});

  if (!res.ok) {
    return {
      ok: false,
      version: '',
      networkBlocked: false,
      readonlyProtected,
      durationMs: res.durationMs,
      stdout: res.stdout,
      error: res.error || res.stderr,
    };
  }
  try {
    const info = JSON.parse(res.stdout.trim().split('\n').pop() || '{}') as Record<string, unknown>;
    return {
      ok: Boolean(info.net_blocked && readonlyProtected && info.re && info.zip),
      version: String(info.version || '3.12'),
      networkBlocked: Boolean(info.net_blocked),
      readonlyProtected,
      durationMs: res.durationMs,
      stdout: res.stdout,
    };
  } catch (e) {
    return {
      ok: false,
      version: '',
      networkBlocked: false,
      readonlyProtected,
      durationMs: res.durationMs,
      stdout: res.stdout,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

export async function selfTestLocalJs(scope: string): Promise<{
  ok: boolean;
  networkBlocked: boolean;
  readonlyProtected: boolean;
  durationMs: number;
  error?: string;
}> {
  const code = `
let netBlocked = false;
try { fetch('https://example.com'); } catch (_) { netBlocked = true; }
let roBlocked = false;
try { fs.writeText('/workspace/downloads/forbidden.txt', 'no'); } catch (_) { roBlocked = true; }
fs.writeText('/workspace/_js_selftest.txt', 'hello-js-sandbox');
const txt = fs.readText('/workspace/_js_selftest.txt');
console.log(JSON.stringify({ netBlocked, roBlocked, txt }));
`;
  const res = await runLocalSandboxScript({
    scope,
    language: 'javascript',
    code,
    inputFiles: [],
    timeoutMs: 10_000,
  });
  await deleteSandboxFile(scope, '/workspace/_js_selftest.txt').catch(() => {});
  if (!res.ok) {
    return {
      ok: false,
      networkBlocked: false,
      readonlyProtected: false,
      durationMs: res.durationMs,
      error: res.error || res.stderr,
    };
  }
  const info = JSON.parse(res.stdout.trim().split('\n').pop() || '{}') as Record<string, unknown>;
  return {
    ok: Boolean(info.netBlocked && info.roBlocked && info.txt === 'hello-js-sandbox'),
    networkBlocked: Boolean(info.netBlocked),
    readonlyProtected: Boolean(info.roBlocked),
    durationMs: res.durationMs,
  };
}
