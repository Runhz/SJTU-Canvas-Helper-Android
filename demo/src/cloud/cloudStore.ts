import { useSyncExternalStore } from 'react';
import {
  cloudApi, setApiOwner,
  applyAccountModel,
  accountModelRevision,
  clearSessionModels,
  isSjtuModelEndpoint,
  decodePackFromShareParam,
  loadZhiyuanOverrides,
  type AuthStatusResponse,
  type CanvasStatusResponse,
  type CloudArchetype,
  type CloudChannel,
  type DotBriefingItem,
  type DotHandoff,
  type DotStatusResponse,
  type ForgeTaskItem,
  type ForgeTaskKind,
  type HealthStatus,
  type McpServerItem,
  type YanSiModePack,
  type ZhiyuanLocalOverrides,
} from './cloudApi';
import { initAccountSyncListeners, pullAndMergeAccountSync } from './accountSync';
import { setConversationOwner } from '../chatHistory';
import type { CompanionMascotId } from './CompanionMascots';
import { syncCloudUsage } from './usageTracker';
import { getMistakeStoreState, refreshMistakes } from './mistakeStore';

export type StudioTab = 'capabilities' | 'mcp' | 'rag' | 'modules';
export type ExperienceMode = 'demo' | 'real';

export const FORGE_CONTEXT_OPTIONS = [65_536, 131_072, 262_144, 524_288] as const;
export const COMPANION_CONTEXT_OPTIONS = [32_768, 131_072, 262_144, 524_288] as const;

export interface CloudPendingContext {
  title: string;
  body: string;
}

export interface ForgeHandoffRequest {
  id: number;
  prompt: string;
  packId?: string;
}

export interface CloudStoreState {
  online: boolean;
  checked: boolean;
  health: HealthStatus | null;
  packs: YanSiModePack[];
  activePackId: string;
  archetype: CloudArchetype;
  channel: CloudChannel;
  explicitModel: string;
  useRag: boolean;
  pendingContext: CloudPendingContext | null;
  dotPendingContext: CloudPendingContext | null;
  pendingForgeHandoff: ForgeHandoffRequest | null;
  sharedPackPrompt: YanSiModePack | null;
  mcpServers: McpServerItem[];
  dotStatus: DotStatusResponse | null;
  dotHandoffs: DotHandoff[];
  dotBriefings: DotBriefingItem[];
  dotRefreshedAt: number;
  focusSilent: boolean;
  forgeTasks: ForgeTaskItem[];
  activeForgeTaskId: string | null;
  mascotId: CompanionMascotId;
  mascotMotion: boolean;
  experienceMode: ExperienceMode;
  canvasStatus: CanvasStatusResponse | null;
  authStatus: AuthStatusResponse | null;
  forgeContextTokens: number;
  companionContextTokens: number;
}

const PACK_PREF_KEY = 'yansi-active-mode-pack-v1';
const OFFLINE_RAG_QUEUE_KEY = 'yansi-offline-rag-queue-v1';
const MASCOT_PREF_KEY = 'yansi-companion-mascot-v1';
const MASCOT_MOTION_KEY = 'yansi-companion-motion-v1';
const EXPERIENCE_MODE_KEY = 'yansi-experience-mode-v1';
const FORGE_CTX_KEY = 'yansi-forge-context-tokens-v1';
const COMPANION_CTX_KEY = 'yansi-companion-context-tokens-v1';

function loadSavedContextTokens(key: string, allowed: readonly number[], fallback: number): number {
  try {
    const raw = typeof localStorage !== 'undefined' ? Number(localStorage.getItem(key)) : NaN;
    if (Number.isFinite(raw) && allowed.includes(raw)) return raw;
  } catch {
    // ignore storage errors
  }
  return fallback;
}

function loadSavedMascotId(): CompanionMascotId {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(MASCOT_PREF_KEY) : '';
    if (raw === 'moli' || raw === 'wentun' || raw === 'yuane' || raw === 'zhihe' || raw === 'hanlu') {
      return raw;
    }
  } catch {
    // ignore storage errors
  }
  return 'hanlu';
}

function loadSavedMascotMotion(): boolean {
  try {
    return typeof localStorage === 'undefined' || localStorage.getItem(MASCOT_MOTION_KEY) !== 'off';
  } catch {
    return true;
  }
}

function loadSavedExperienceMode(): ExperienceMode {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(EXPERIENCE_MODE_KEY) === 'real'
      ? 'real'
      : 'demo';
  } catch {
    return 'demo';
  }
}

export function hasChosenExperienceMode(): boolean {
  try { return ['demo', 'real'].includes(localStorage.getItem(EXPERIENCE_MODE_KEY) || ''); }
  catch { return false; }
}

export async function refreshAccountModel(auth: AuthStatusResponse | null | undefined) {
  const owner = auth?.account?.tenant_id;
  if (!auth || !owner || state.authStatus?.account?.tenant_id !== owner) return 'unavailable';
  if (!auth.account?.can_save_connections) { applyAccountModel(null); return 'login'; }
  try {
    const revision = accountModelRevision();
    const epoch = accountEpoch;
    const result = await cloudApi.getAccountModel();
    if (revision !== accountModelRevision() || epoch !== accountEpoch) return;
    if (state.authStatus?.account?.tenant_id === owner) {
      applyAccountModel(result.profile);
      const active = loadZhiyuanOverrides();
      state = { ...state, explicitModel: active.customModel?.trim() || 'auto' };
      emit();
    }
    return result.profile ? 'restored' : 'missing';
  } catch { return 'unavailable'; }
}

interface OfflineRagSnippet {
  content: string;
  source: string;
  createdAt: number;
}

export function enqueueOfflineRagSnippet(content: string, source = '划词摘录'): number {
  const clean = content.trim();
  if (!clean) return 0;
  try {
    if (typeof localStorage === 'undefined') return 0;
    const queueKey = OFFLINE_RAG_QUEUE_KEY + ':' + workspaceScope(state);
    const raw = JSON.parse(localStorage.getItem(queueKey) || '[]');
    const list: OfflineRagSnippet[] = Array.isArray(raw) ? raw : [];
    const deduped = list.filter(item => item && item.content !== clean);
    deduped.unshift({ content: clean, source, createdAt: Date.now() });
    const next = deduped.slice(0, 50);
    localStorage.setItem(queueKey, JSON.stringify(next));
    return next.length;
  } catch {
    return 0;
  }
}

export async function flushOfflineRagQueue(): Promise<number> {
  if (!state.online) return 0;
  try {
    if (typeof localStorage === 'undefined') return 0;
    const queueKey = OFFLINE_RAG_QUEUE_KEY + ':' + workspaceScope(state);
    const raw = JSON.parse(localStorage.getItem(queueKey) || '[]');
    if (!Array.isArray(raw) || raw.length === 0) return 0;
    const remaining: OfflineRagSnippet[] = [];
    let synced = 0;
    for (const item of raw) {
      if (queueKey !== OFFLINE_RAG_QUEUE_KEY + ':' + workspaceScope(state)) return synced;
      if (!item || typeof item.content !== 'string' || !item.content.trim()) continue;
      try {
        await saveDotMemory(item.content, 'memory', String(item.source || '划词摘录'));
        synced += 1;
      } catch {
        remaining.push(item);
      }
    }
    if (remaining.length === 0) localStorage.removeItem(queueKey);
    else localStorage.setItem(queueKey, JSON.stringify(remaining));
    return synced;
  } catch {
    return 0;
  }
}

function loadSavedPackId(): string {
  try {
    return (typeof localStorage !== 'undefined' && localStorage.getItem(PACK_PREF_KEY)) || 'standard-general';
  } catch {
    return 'standard-general';
  }
}

let state: CloudStoreState = {
  online: false,
  checked: false,
  health: null,
  packs: [],
  activePackId: loadSavedPackId(),
  archetype: 'forge',
  channel: 'auto',
  explicitModel: 'auto',
  useRag: true,
  pendingContext: null,
  dotPendingContext: null,
  pendingForgeHandoff: null,
  sharedPackPrompt: null,
  mcpServers: [],
  dotStatus: null,
  dotHandoffs: [],
  dotBriefings: [],
  dotRefreshedAt: 0,
  focusSilent: false,
  forgeTasks: [],
  activeForgeTaskId: null,
  mascotId: loadSavedMascotId(),
  mascotMotion: loadSavedMascotMotion(),
  experienceMode: loadSavedExperienceMode(),
  canvasStatus: null,
  authStatus: null,
  forgeContextTokens: loadSavedContextTokens(FORGE_CTX_KEY, FORGE_CONTEXT_OPTIONS, 524_288),
  companionContextTokens: loadSavedContextTokens(COMPANION_CTX_KEY, COMPANION_CONTEXT_OPTIONS, 131_072),
};

export function workspaceScope(cloud: CloudStoreState): string {
  const owner = cloud.authStatus?.account?.tenant_id;
  return owner ? `web:${cloud.experienceMode}:${owner}` : cloud.experienceMode === 'real' ? 'web:pending' : 'demo';
}
function setSpaceCookie(mode: ExperienceMode) {
  if (typeof document !== 'undefined' && import.meta.env.VITE_YANSI_VISITOR_SESSIONS === '1')
    document.cookie = `yansi_space=${mode}; Path=/; Max-Age=2592000; SameSite=Lax`;
}
if (state.experienceMode === 'real') setSpaceCookie('real');
export function switchWorkspace(mode: ExperienceMode) {
  if (import.meta.env.VITEST || mode === state.experienceMode) return setExperienceMode(mode);
  setSpaceCookie(mode);
  localStorage.setItem(EXPERIENCE_MODE_KEY, mode);
  if (mode === 'real') sessionStorage.setItem('open-connect-on-entry','1');
  window.location.reload();
}
function isAccountSyncActive(): boolean {
  return Boolean(state.experienceMode === 'real' && state.online && (state.authStatus?.authenticated || state.authStatus?.account?.is_persistent));
}

function applySyncedPreferences(prefs: Record<string, unknown>): void {
  let changed = false;
  let next = state;
  if (typeof prefs.mascotId === 'string' && ['hanlu', 'moli', 'wentun', 'yuane', 'zhihe'].includes(prefs.mascotId)) {
    next = { ...next, mascotId: prefs.mascotId as CompanionMascotId };
    try { localStorage.setItem(MASCOT_PREF_KEY, prefs.mascotId); } catch { /* ignore */ }
    changed = true;
  }
  if (typeof prefs.mascotMotion === 'boolean') {
    next = { ...next, mascotMotion: prefs.mascotMotion };
    try { localStorage.setItem(MASCOT_MOTION_KEY, prefs.mascotMotion ? 'on' : 'off'); } catch { /* ignore */ }
    changed = true;
  }
  if (typeof prefs.forgeContextTokens === 'number' && FORGE_CONTEXT_OPTIONS.includes(prefs.forgeContextTokens as (typeof FORGE_CONTEXT_OPTIONS)[number])) {
    next = { ...next, forgeContextTokens: prefs.forgeContextTokens };
    try { localStorage.setItem(FORGE_CTX_KEY, String(prefs.forgeContextTokens)); } catch { /* ignore */ }
    changed = true;
  }
  if (typeof prefs.companionContextTokens === 'number' && COMPANION_CONTEXT_OPTIONS.includes(prefs.companionContextTokens as (typeof COMPANION_CONTEXT_OPTIONS)[number])) {
    next = { ...next, companionContextTokens: prefs.companionContextTokens };
    try { localStorage.setItem(COMPANION_CTX_KEY, String(prefs.companionContextTokens)); } catch { /* ignore */ }
    changed = true;
  }
  if (typeof prefs.activePackId === 'string' && prefs.activePackId) {
    next = { ...next, activePackId: prefs.activePackId };
    try { localStorage.setItem(PACK_PREF_KEY, prefs.activePackId); } catch { /* ignore */ }
    changed = true;
  }
  if (changed) {
    state = next;
    emit();
  }
}

function pushPrefQuiet(partial: Record<string, unknown>): void {
  if (!isAccountSyncActive() || import.meta.env.VITEST) return;
  const owner = state.authStatus?.account?.tenant_id;
  if (owner) void cloudApi.pushAccountPreferences(partial, owner).catch(() => {});
}
const listeners = new Set<() => void>();
let initStarted = false;

function emit() {
  setApiOwner(state.authStatus?.account?.tenant_id || '');
  if(typeof window!=='undefined')setConversationOwner(workspaceScope(state),state.authStatus?.account?.tenant_id||'');
  listeners.forEach(fn => fn());
}

export function getCloudState(): CloudStoreState {
  return state;
}

export function isCloudOnline(): boolean {
  return state.online;
}

export function subscribeCloudStore(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useCloudStore(): CloudStoreState {
  return useSyncExternalStore(subscribeCloudStore, getCloudState, getCloudState);
}

export async function refreshCloudHealth(): Promise<void> {
  try {
    const health = await cloudApi.healthz();
    const online = health.status === 'ok';
    state = { ...state, online, checked: true, health };
    emit();
    if (online && !import.meta.env.VITEST) {
      void flushOfflineRagQueue();
    }
  } catch {
    state = { ...state, online: false, checked: true };
    emit();
  }
}

export async function initCloudStore(): Promise<void> {
  if (initStarted) return;
  initStarted = true;

  try {
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      const rawPack = sp.get('pack');
      if (rawPack) {
        const decoded = decodePackFromShareParam(rawPack);
        if (decoded) {
          state = { ...state, sharedPackPrompt: decoded };
          emit();
        }
      }
    }
  } catch {
    // ignore malformed URL params
  }

  try {
    const health = await cloudApi.healthz();
    const online = health.status === 'ok';
    state = { ...state, online, checked: !online, health };
    emit();
    if (online) {
      initAccountSyncListeners(() => isAccountSyncActive() ? state.authStatus?.account?.tenant_id || '' : '');
      const overrides = loadZhiyuanOverrides();
      const [packsRes, mcpRes, dotStatusRes, dotRes, forgeRes, canvasRes, authRes] = await Promise.all([
        cloudApi.getPacks().catch(() => null),
        cloudApi.getMcpServers().catch(() => null),
        cloudApi.getDotStatus().catch(() => null),
        cloudApi.getDotBriefings().catch(() => null),
        cloudApi.getForgeTasks().catch(() => null),
        cloudApi.getCanvasStatus().catch(() => null),
        cloudApi.getAuthStatus().catch(() => null),
      ]);
      if (authRes?.account?.is_persistent && state.experienceMode !== 'real') {
        setSpaceCookie('real');
        state = {...state,experienceMode:'real'};
        try { localStorage.setItem(EXPERIENCE_MODE_KEY,'real'); } catch {}
      }
      void syncCloudUsage();
      state = {
        ...state,
        ...(overrides.customModel?.trim() ? { explicitModel: overrides.customModel.trim() } : {}),
        ...(packsRes?.packs ? { packs: packsRes.packs } : {}),
        ...(mcpRes?.servers ? { mcpServers: mcpRes.servers } : {}),
        ...(dotStatusRes ? { dotStatus: dotStatusRes } : {}),
        ...(dotRes?.briefings ? { dotBriefings: visibleDotBriefings(dotRes.briefings) } : {}),
        ...(forgeRes?.tasks ? { forgeTasks: forgeRes.tasks, activeForgeTaskId: forgeRes.tasks[0]?.id ?? null } : {}),
        ...(canvasRes ? { canvasStatus: canvasRes } : {}),
        checked:true, ...(authRes ? { authStatus: authRes } : {}),
      };
      emit();
      void refreshAccountModel(authRes);
      if (!import.meta.env.VITEST) {
        void flushOfflineRagQueue();
        if (authRes?.authenticated || authRes?.account?.is_persistent) {
          void pullAndMergeAccountSync(workspaceScope(state), applySyncedPreferences, authRes.account?.tenant_id).catch(() => {});
          if (authRes.services?.canvas_cookie && !canvasRes?.connected) {
            void cloudApi.syncCanvasWithCookies().then(cs => {
              state = { ...state, canvasStatus: cs };
              emit();
            }).catch(() => {});
          }
        }
        void (async () => {
          await refreshMistakes();
          const alreadySeeded = typeof localStorage !== 'undefined' && localStorage.getItem('yansi-v3-demo-seeded') === '1';
          const coveredCourses = new Set(getMistakeStoreState().items.map(i => i.course_id));
          const needsDemoSeed =
            state.experienceMode === 'demo' &&
            !!authRes && !authRes.authenticated && !canvasRes?.connected && !authRes.account?.is_persistent &&
            !alreadySeeded &&
            (!coveredCourses.has('net') || !coveredCourses.has('math') || !coveredCourses.has('os') || !coveredCourses.has('ml') || !coveredCourses.has('ctrl'));
          if (needsDemoSeed) {
            try {
              await cloudApi.seedDemoPack();
              if (typeof localStorage !== 'undefined') localStorage.setItem('yansi-v3-demo-seeded', '1');
              await Promise.all([refreshMistakes(), refreshDotBriefings(), refreshCloudHealth()]);
            } catch {
              // ignore if visitor quota/network prevents auto-seed
            }
          }
        })();
      }
    }
  } catch {
    state = { ...state, online: false, checked: true };
    emit();
  }
}

export function setCloudArchetype(archetype: CloudArchetype): void {
  const nextChannel: CloudChannel =
    state.explicitModel !== 'auto'
      ? state.channel
      : archetype === 'forge'
        ? 'reasoning'
        : 'chat';
  state = { ...state, archetype, channel: nextChannel };
  emit();
}

export function setCloudRouting(channel: CloudChannel, explicitModel: string): void {
  state = { ...state, channel, explicitModel };
  emit();
}

export function setCloudUseRag(useRag: boolean): void {
  state = { ...state, useRag };
  emit();
}

export function setCompanionMascot(mascotId: CompanionMascotId): void {
  state = { ...state, mascotId };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(MASCOT_PREF_KEY, mascotId);
    }
  } catch {
    // ignore storage errors
  }
  pushPrefQuiet({ mascotId });
  emit();
}

export function setCompanionMotion(enabled: boolean): void {
  state = { ...state, mascotMotion: enabled };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(MASCOT_MOTION_KEY, enabled ? 'on' : 'off');
    }
  } catch {
    // ignore storage errors
  }
  pushPrefQuiet({ mascotMotion: enabled });
  emit();
}

export function setExperienceMode(mode: ExperienceMode): void {
  setSpaceCookie(mode);
  state = { ...state, experienceMode: mode };
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(EXPERIENCE_MODE_KEY, mode);
    }
  } catch {
    // ignore storage errors
  }
  emit();
  if(state.online)void refreshMistakes();
}

export async function refreshCanvasStatus(): Promise<CanvasStatusResponse | null> {
  try {
    const epoch = accountEpoch;
    const res = await cloudApi.getCanvasStatus();
    if (epoch !== accountEpoch) return null;
    state = { ...state, canvasStatus: res };
    emit();
    return res;
  } catch {
    return null;
  }
}

export async function checkCanvasAssignment(courseId: string, id: string) {
  const account = state.authStatus?.account?.tenant_id;
  const item = await cloudApi.getCanvasAssignment(courseId, id);
  const snapshot = state.canvasStatus;
  if (snapshot?.connected && state.authStatus?.account?.tenant_id === account) {
    state = { ...state, canvasStatus: { ...snapshot, assignments: snapshot.assignments.map(row =>
      String(row.id) === id && String(row.courseId) === courseId ? { ...row, ...item } : row,
    ) } };
    emit();
  }
  return item;
}

export async function refreshCanvasCourseFiles(courseId: string) {
  const owner = state.authStatus?.account?.tenant_id;
  const snapshot = state.canvasStatus;
  const result = await cloudApi.refreshCanvasCourseFiles(courseId);
  if (state.canvasStatus?.connected && state.authStatus?.account?.tenant_id === owner &&
      state.canvasStatus.synced_at === snapshot?.synced_at) {
    const files = [...(state.canvasStatus.files || []).filter(row => String(row.courseId) !== courseId), ...result.files];
    state = { ...state, canvasStatus: { ...state.canvasStatus, files, file_count: files.length } };
    emit();
  }
  return result.files;
}

export async function connectRealCanvas(token: string, baseUrl = 'https://oc.sjtu.edu.cn'): Promise<CanvasStatusResponse> {
  const res = await cloudApi.connectCanvas(token, baseUrl);
  setApiOwner('');
  const authRes = await cloudApi.getAuthStatus();
  state = { ...state, ...clearAccountViews(), canvasStatus: res, authStatus:authRes };
  setExperienceMode('real');
  await Promise.all([refreshWorkspaceServices(),refreshAccountModel(authRes),refreshCloudHealth(),refreshDotStatus(),refreshDotBriefings(),refreshForgeTasks(),
    pullAndMergeAccountSync(workspaceScope(state), applySyncedPreferences, authRes.account?.tenant_id).catch(() => null)]);
  return res;
}

let accountEpoch = 0;
let pendingSection: {taskId?: string} | undefined;

export function requestForgeSection(taskId?: string) {
  pendingSection = {taskId};
  window.dispatchEvent(new CustomEvent('yansi-open-forge-section', {detail: pendingSection}));
}

export function takeForgeSection() {
  const section = pendingSection;
  pendingSection = undefined;
  return section;
}

async function refreshWorkspaceServices(){
  const epoch=accountEpoch;
  const [packs,mcp]=await Promise.all([cloudApi.getPacks().catch(()=>null),cloudApi.getMcpServers().catch(()=>null)]);
  if(epoch!==accountEpoch)return;
  state={...state,packs:packs?.packs||[],mcpServers:mcp?.servers||[]};
  emit();
}
function clearAccountViews(): Partial<CloudStoreState> {
  accountEpoch++;
  pendingSection = undefined;
  handoffListRequest++;
  clearSessionModels();
  return {
    explicitModel: 'auto', canvasStatus:null, health:null, packs:[], mcpServers:[],
    dotHandoffs: [], dotStatus: null, dotBriefings: [], dotRefreshedAt: 0,
    forgeTasks: [], activeForgeTaskId: null, pendingForgeHandoff: null,
    pendingContext: null, dotPendingContext: null,
  };
}

export async function refreshAuthStatus(): Promise<AuthStatusResponse | null> {
  const epoch = accountEpoch;
  try {
    const authRes = await cloudApi.getAuthStatus();
    if (epoch !== accountEpoch) return null;
    const changed = state.authStatus?.account?.tenant_id !== authRes.account?.tenant_id;
    state = { ...state, authStatus: authRes, ...(changed ? clearAccountViews() : {}) };
    emit();
    if (changed) {
      void refreshDotStatus();
      void refreshDotBriefings();
      void refreshForgeTasks();
      void refreshCanvasStatus();
    }
    await refreshAccountModel(authRes);
    return authRes;
  } catch {
    return null;
  }
}

export async function syncCanvasByCookies(): Promise<CanvasStatusResponse | null> {
  try {
    const epoch = accountEpoch;
    const cs = await cloudApi.syncCanvasWithCookies();
    if (epoch !== accountEpoch) return null;
    state = { ...state, canvasStatus: cs };
    emit();
    return cs;
  } catch {
    return null;
  }
}

export async function finishQrLoginAndSync(uuid: string): Promise<AuthStatusResponse> {
  const authRes = await cloudApi.finishQrLogin(uuid);
  state = { ...state, ...clearAccountViews(), authStatus: authRes, canvasStatus: null };
  setExperienceMode('real');
  emit();
  await Promise.all([
    refreshAccountModel(authRes),
    pullAndMergeAccountSync(workspaceScope(state), applySyncedPreferences, authRes.account?.tenant_id).catch(() => null),
    refreshDotStatus(), refreshDotBriefings(), refreshForgeTasks(),
    refreshMistakes().catch(() => null),
    refreshWorkspaceServices(), refreshCloudHealth(), syncCanvasByCookies(),
  ]);
  return authRes;
}

export async function logoutAccountSession(): Promise<void> {
  await cloudApi.logoutAuth({ clear_canvas: true, switch_to_visitor: true });
  setApiOwner('');
  const authRes = await cloudApi.getAuthStatus().catch(() => null);
  state = {
    ...state,
    ...clearAccountViews(),
    authStatus: authRes,
    canvasStatus: { connected: false, courses: [], assignments: [] },
  };
  emit();
  await Promise.all([
    refreshWorkspaceServices(),refreshCloudHealth(),refreshDotStatus(),
    refreshMistakes().catch(() => null),
  ]);
}

export async function syncRealCanvas(): Promise<CanvasStatusResponse> {
  const epoch = accountEpoch;
  const res = await cloudApi.syncCanvas();
  if (epoch !== accountEpoch) throw new Error('账号已切换，请重新同步');
  state = { ...state, canvasStatus: res };
  emit();
  return res;
}

export async function disconnectRealCanvas(): Promise<void> {
  await cloudApi.disconnectCanvas();
  state = {
    ...state,
    canvasStatus: { connected: false, courses: [], assignments: [] },
  };
  emit();
}

export function setCloudPacks(packs: YanSiModePack[]): void {
  state = { ...state, packs };
  emit();
}

export function selectCloudPack(pack: YanSiModePack): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(PACK_PREF_KEY, pack.id);
  } catch {
    // ignore
  }
  const ovModel = loadZhiyuanOverrides().customModel?.trim();
  state = {
    ...state,
    activePackId: pack.id,
    archetype: 'forge',
    channel: pack.default_channel,
    explicitModel: ovModel || 'auto',
  };
  emit();
}

export function setCloudPendingContext(ctx: CloudPendingContext | null): void {
  state = { ...state, pendingContext: ctx };
  emit();
}

export function consumeCloudPendingContext(): CloudPendingContext | null {
  const ctx = state.pendingContext;
  if (ctx) {
    state = { ...state, pendingContext: null };
    emit();
  }
  return ctx;
}

export function setDotPendingContext(ctx: CloudPendingContext | null): void {
  state = { ...state, dotPendingContext: ctx };
  emit();
}

export function consumeDotPendingContext(): CloudPendingContext | null {
  const ctx = state.dotPendingContext;
  if (ctx) {
    state = { ...state, dotPendingContext: null };
    emit();
  }
  return ctx;
}

export async function importSharedCloudPack(): Promise<void> {
  const shared = state.sharedPackPrompt;
  if (!shared) return;
  try {
    const res = await cloudApi.savePack(shared);
    state = { ...state, packs: res.packs, sharedPackPrompt: null };
    selectCloudPack(res.pack);
    if (typeof window !== 'undefined') {
      window.history.replaceState({}, '', window.location.pathname);
    }
  } catch {
    state = { ...state, sharedPackPrompt: null };
    emit();
  }
}

export function dismissSharedCloudPack(): void {
  state = { ...state, sharedPackPrompt: null };
  emit();
}

export function activeCloudPack(): YanSiModePack | undefined {
  return state.packs.find(p => p.id === state.activePackId) || state.packs[0];
}

export async function refreshMcpServers(): Promise<void> {
  try {
    const res = await cloudApi.getMcpServers();
    const enabledCount = res.servers.filter(s => s.enabled).length;
    state = {
      ...state,
      mcpServers: res.servers,
      health: state.health
        ? {
            ...state.health,
            module_summary: res.summary,
            mcp_enabled_count: enabledCount,
            mcp_total_count: res.servers.length,
          }
        : state.health,
    };
    emit();
  } catch {
    // ignore transient failure
  }
}

export async function refreshDotBriefings(): Promise<void> {
  const epoch = accountEpoch;
  try {
    const res = await cloudApi.getDotBriefings();
    if (epoch !== accountEpoch) return;
    state = { ...state, dotBriefings: visibleDotBriefings(res.briefings) };
    emit();
  } catch {
    // ignore transient failure
  }
}

// Share only reads of the same account and snapshot. A local change (e.g.
// dismissing a reminder) must allow a fresh request before the old one settles.
function shareSnapshotRead<S, T>(snapshot: () => S, load: () => Promise<T>) {
  let pending: {epoch: number; value: S; promise: Promise<T>} | undefined;
  return () => {
    const epoch = accountEpoch, value = snapshot();
    if (pending && pending.epoch === epoch && pending.value === value) return pending.promise;
    const promise = load().finally(() => {
      if (pending?.promise === promise) pending = undefined;
    });
    pending = {epoch, value, promise};
    return promise;
  };
}

export const refreshDotStatus = shareSnapshotRead(() => state.dotStatus, fetchDotStatus);

async function fetchDotStatus(): Promise<void> {
  const epoch = accountEpoch;
  const previous = state.dotStatus;
  try {
    const res = await cloudApi.getDotStatus();
    if (epoch !== accountEpoch || previous !== state.dotStatus || JSON.stringify(previous) === JSON.stringify(res)) return;
    state = { ...state, dotStatus: res };
    emit();
  } catch {
    // ignore transient failure
  }
}

let handoffListRequest = 0;

export function replaceDotHandoff(row: DotHandoff): void {
  handoffListRequest++;
  const current = state.dotHandoffs.find(item => item.id === row.id);
  if (current && current.updated_at > row.updated_at) return;
  const rows = [row, ...state.dotHandoffs.filter(item => item.id !== row.id)];
  state = { ...state, dotHandoffs: rows.sort((a, b) => b.updated_at - a.updated_at) };
  emit();
}

let pendingHandoffs: {id: number; owner?: string; promise: Promise<void>} | undefined;

export function refreshDotHandoffs(): Promise<void> {
  const owner = state.authStatus?.account?.tenant_id;
  if (pendingHandoffs && pendingHandoffs.id === handoffListRequest && pendingHandoffs.owner === owner) {
    return pendingHandoffs.promise;
  }
  const promise = fetchHandoffs(owner);
  const id = handoffListRequest;
  pendingHandoffs = {owner, id, promise};
  return promise.finally(() => {
    if (pendingHandoffs?.id === id) pendingHandoffs = undefined;
  });
}

async function fetchHandoffs(owner?: string): Promise<void> {
  const request = ++handoffListRequest;
  try {
    const result = await cloudApi.listDotHandoffs();
    if (request !== handoffListRequest || owner !== state.authStatus?.account?.tenant_id || !Array.isArray(result.handoffs)) return;
    if (JSON.stringify(result.handoffs) === JSON.stringify(state.dotHandoffs)) return;
    state = { ...state, dotHandoffs: result.handoffs };
    emit();
  } catch { /* Keep progress visible during a transient network error. */ }
}

export async function syncDotAssignments(assignments: Array<Record<string, unknown>>): Promise<void> {
  try {
    await cloudApi.syncDotContext(assignments);
  } catch {
    // ignore transient failure
  }
}

export async function markDotDigestRead(id: string): Promise<void> {
  try {
    const res = await cloudApi.markDotDigestRead(id);
    state = { ...state, dotStatus: res };
    emit();
  } catch {
    // ignore
  }
}

export async function saveDotMemory(
  content: string,
  kind: 'memory' | 'watch_topic' = 'memory',
  source = 'manual',
) {
  const res = await cloudApi.saveDotMemory({ content, kind, source });
  state = { ...state, dotStatus: res.status };
  emit();
  return res;
}

export async function updateDotMemory(itemId: string, content: string) {
  const res = await cloudApi.updateDotMemory(itemId, content);
  state = { ...state, dotStatus: res.status };
  emit();
  return res;
}

export async function deleteDotMemory(itemId: string): Promise<void> {
  const res = await cloudApi.deleteDotMemory(itemId);
  state = { ...state, dotStatus: res.status };
  emit();
}

export function setCloudFocusSilent(silent: boolean): void {
  state = { ...state, focusSilent: silent };
  emit();
}

export async function updateDotConfig(body: {
  enabled?: boolean;
  interval_minutes?: number;
  add_topic?: string;
  remove_topic?: string;
  morning_briefing_enabled?: boolean;
  morning_briefing_time?: string;
  ddl_precheck_enabled?: boolean;
  ddl_precheck_hours?: number;
  dnd_enabled?: boolean;
  dnd_start?: string;
  dnd_end?: string;
  focus_silent?: boolean;
}): Promise<void> {
  const res = await cloudApi.updateDotConfig(body);
  state = { ...state, dotStatus: res };
  emit();
}

export function emitDotPatrolState(running: boolean): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('yansi-dot-patrol-state', { detail: { running } }));
}

export async function runDotPatrol(): Promise<DotStatusResponse> {
  emitDotPatrolState(true);
  try {
    const res = await cloudApi.runDotPatrol();
    state = { ...state, dotStatus: res, dotRefreshedAt: Date.now() };
    emit();
    return res;
  } finally {
    emitDotPatrolState(false);
  }
}

export function emitDotReact(
  kind: 'memory_saved' | 'watch_added' | 'patrol_done',
  label: string,
): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent('yansi-dot-react', { detail: { kind, label } }));
}

export function requestOpenForge(prompt: string, packId?: string): void {
  const detail: ForgeHandoffRequest = {
    id: Date.now() + Math.floor(Math.random() * 1000),
    prompt,
    ...(packId ? { packId } : {}),
  };
  state = {
    ...state,
    archetype: 'forge',
    pendingForgeHandoff: detail,
  };
  emit();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('yansi-open-forge', { detail }));
  }
}

export function consumePendingForgeHandoff(): ForgeHandoffRequest | null {
  const next = state.pendingForgeHandoff;
  if (next) {
    state = { ...state, pendingForgeHandoff: null };
    emit();
  }
  return next;
}

export function selectForgePreset(pack: YanSiModePack): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(PACK_PREF_KEY, pack.id);
  } catch {
    // ignore
  }
  state = {
    ...state,
    activePackId: pack.id,
    archetype: 'forge',
    channel: state.explicitModel === 'auto' ? pack.default_channel : state.channel,
  };
  emit();
}

export async function pulseDotBriefings(assignments: Array<Record<string, unknown>> = [], focusTopic = ''): Promise<void> {
  const res = await cloudApi.runDotPulse({ assignments, focus_topic: focusTopic });
  state = { ...state, dotBriefings: visibleDotBriefings(res.briefings), dotRefreshedAt: res.refreshed_at };
  emit();
}

const dismissedBriefings = new Map<string, Set<string>>();
function visibleDotBriefings(rows:DotBriefingItem[]) {
  const dismissed=dismissedBriefings.get(state.authStatus?.account?.tenant_id||'');
  return rows.filter(row=>!dismissed?.has(row.id));
}
export async function dismissDotBriefing(id: string): Promise<void> {
  const owner=state.authStatus?.account?.tenant_id||'';
  const hidden=dismissedBriefings.get(owner)??new Set<string>();
  const previous = state.dotBriefings.find(row=>row.id===id);
  hidden.add(id);dismissedBriefings.set(owner,hidden);
  state = { ...state, dotBriefings: visibleDotBriefings(state.dotBriefings) };
  emit();
  try{
    const res = await cloudApi.dismissDotBriefing(id);
    if(owner===(state.authStatus?.account?.tenant_id||'')){
      state={...state,dotBriefings:visibleDotBriefings(res.briefings)};
      emit();
    }
  }catch(error){
    hidden.delete(id);
    if(previous&&owner===(state.authStatus?.account?.tenant_id||'')&&!state.dotBriefings.some(row=>row.id===id)){
      state={...state,dotBriefings:[previous,...state.dotBriefings]};emit();
    }
    throw error;
  }
}

export const refreshForgeTasks = shareSnapshotRead(() => state.forgeTasks, fetchForgeTasks);

async function fetchForgeTasks(): Promise<ForgeTaskItem[]> {
  const epoch = accountEpoch;
  const previous = state.forgeTasks;
  try {
    const res = await cloudApi.getForgeTasks();
    if (epoch !== accountEpoch || previous !== state.forgeTasks) return state.forgeTasks;
    const currentId = state.activeForgeTaskId && res.tasks.some(t => t.id === state.activeForgeTaskId)
      ? state.activeForgeTaskId
      : (res.tasks[0]?.id ?? null);
    if (currentId === state.activeForgeTaskId && JSON.stringify(previous) === JSON.stringify(res.tasks)) return previous;
    state = { ...state, forgeTasks: res.tasks, activeForgeTaskId: currentId };
    emit();
    return res.tasks;
  } catch {
    return state.forgeTasks;
  }
}

export function selectForgeTask(taskId: string | null): void {
  state = { ...state, activeForgeTaskId: taskId };
  emit();
}

export async function dispatchForgeTask(body: {
  prompt: string;
  kind?: ForgeTaskKind;
  dataset_name?: string;
  source?: 'seed' | 'upload';
  csv_content?: string;
  paper_id?: string;
  draft_text?: string;
  use_reasoner?: boolean;
  model?: string | null;
  notify_dot?: boolean;
}): Promise<ForgeTaskItem> {
  const modelToUse = body.model !== undefined ? body.model : getActiveCustomModel();
  const epoch = accountEpoch;
  const res = await cloudApi.createForgeTask({
    ...body,
    ...(modelToUse ? { model: modelToUse } : {}),
  });
  if (epoch !== accountEpoch) throw new Error('账号已切换，请在原账号查看任务');
  state = {
    ...state,
    archetype: 'forge',
    channel: state.explicitModel !== 'auto' ? state.channel : 'reasoning',
    forgeTasks: res.tasks,
    activeForgeTaskId: res.task.id,
  };
  emit();
  if (body.notify_dot && typeof window !== 'undefined' && !import.meta.env.VITEST) {
    let attempts = 0;
    const taskId = res.task.id;
    const timer = window.setInterval(() => {
      if (epoch !== accountEpoch) { window.clearInterval(timer); return; }
      if (document.hidden) return;
      attempts += 1;
      void cloudApi
        .getForgeTask(taskId)
        .then(polled => {
          if (epoch !== accountEpoch) return;
          const st = polled.task.status;
          if (st === 'completed' || st === 'failed' || attempts >= 35) {
            window.clearInterval(timer);
            void refreshForgeTasks();
            void refreshDotStatus();
            if (st === 'completed' || st === 'failed') {
              emitDotReact(
                'patrol_done',
                st === 'completed' ? '砚思已完成交付 · 点此验收' : '砚思任务已中止',
              );
            }
          }
        })
        .catch(() => {
          if (attempts >= 35) window.clearInterval(timer);
        });
    }, 2200);
  }
  return res.task;
}

export async function seedJudgeDemoPack() {
  const res = await cloudApi.seedDemoPack();
  state = {
    ...state,
    ...(res.dot_status ? { dotStatus: res.dot_status } : {}),
    ...(state.health && res.rag ? { health: { ...state.health, rag: res.rag } } : {}),
  };
  emit();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('yansi-mistakes-updated'));
  }
  return res;
}

export async function removeForgeTask(taskId: string): Promise<void> {
  const res = await cloudApi.deleteForgeTask(taskId);
  const nextActive = state.activeForgeTaskId === taskId ? (res.tasks[0]?.id ?? null) : state.activeForgeTaskId;
  state = { ...state, forgeTasks: res.tasks, activeForgeTaskId: nextActive };
  emit();
}

export function setForgeContextTokens(tokens: number): void {
  const next = FORGE_CONTEXT_OPTIONS.includes(tokens as (typeof FORGE_CONTEXT_OPTIONS)[number]) ? tokens : 524_288;
  try {
    localStorage.setItem(FORGE_CTX_KEY, String(next));
  } catch {
    // ignore
  }
  state = { ...state, forgeContextTokens: next };
  pushPrefQuiet({ forgeContextTokens: next });
  emit();
}

export function setCompanionContextTokens(tokens: number): void {
  const next = COMPANION_CONTEXT_OPTIONS.includes(tokens as (typeof COMPANION_CONTEXT_OPTIONS)[number]) ? tokens : 131_072;
  try {
    localStorage.setItem(COMPANION_CTX_KEY, String(next));
  } catch {
    // ignore
  }
  state = { ...state, companionContextTokens: next };
  pushPrefQuiet({ companionContextTokens: next });
  emit();
}

export function getActiveCustomModel(): string | null {
  const explicit = state.explicitModel?.trim();
  const overrides = loadZhiyuanOverrides();
  if (isSjtuModelEndpoint(overrides.baseUrl)) {
    return explicit && ['deepseek-chat','deepseek-reasoner','qwen'].includes(explicit) ? explicit : null;
  }
  if (explicit && explicit !== 'auto') return explicit;
  const ov = overrides.customModel?.trim();
  return ov || overrides.modelIds?.[0] || null;
}

export function isUsingSjtuGateway(): boolean {
  const ov = loadZhiyuanOverrides();
  return !ov.baseUrl || isSjtuModelEndpoint(ov.baseUrl);
}

export function cloudProviderLabel(): string {
  return modelProviderLabel(loadZhiyuanOverrides());
}

export function modelProviderLabel(ov: ZhiyuanLocalOverrides): string {
  if (!ov.baseUrl || isSjtuModelEndpoint(ov.baseUrl)) return '致远一号';
  const presetMap: Record<string, string> = {
    openai: 'OpenAI',
    deepseek: 'DeepSeek',
    siliconflow: '硅基流动',
    openrouter: 'OpenRouter',
  };
  if (ov.providerPreset && presetMap[ov.providerPreset]) return presetMap[ov.providerPreset];
  return 'AI 网关';
}

export function cloudModelSummary(): string {
  if (!state.online) return '未连接云主机';
  const ov = loadZhiyuanOverrides();
  const isCustom = !isSjtuModelEndpoint(ov.baseUrl);
  const tag = isCustom ? cloudProviderLabel() : '致远';
  if (ov.customModel && ov.customModel.trim()) return `${tag} · ${ov.customModel.trim()}`;
  if (state.explicitModel && state.explicitModel !== 'auto') return `${tag} · ${state.explicitModel}`;
  if (isCustom) return `${tag} · 自定义模型`;
  if (state.channel === 'vision') return `${tag} · 千问识图`;
  if (state.channel === 'chat' || state.channel === 'reasoning') return `${tag} · ${state.channel === 'chat' ? 'Chat' : 'Reasoner'}`;
  return state.archetype === 'forge' ? `${tag} · Reasoner` : `${tag} · Chat`;
}
