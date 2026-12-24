import { compactChatText } from './historyText';
import type { Conversation } from '../chatHistory';

export type CloudArchetype = 'companion' | 'forge';
export type CloudChannel = 'auto' | 'chat' | 'reasoning' | 'vision';

export interface ZhiyuanModelInfo {
  id: string;
  label: string;
  channel: string;
  context_window?: number;
  supports_vision: boolean;
  supports_reasoning: boolean;
  reasoning_efforts?: Effort[];
  description: string;
}

export interface ModuleStateItem {
  name: string;
  title: string;
  description: string;
  status: 'UNLOADED' | 'READY';
  enabled: boolean;
  memory_mb: number;
  driver: string;
  details: string;
  category?: string;
  example?: string;
}

export interface RagConfigState {
  mode: 'off' | 'demo_seed' | 'siliconflow' | 'external_api';
  provider: 'siliconflow' | 'generic' | 'dify' | 'ragflow';
  endpoint_url: string;
  has_api_key: boolean;
  server_has_rag_key?: boolean;
  embed_model?: string;
  rerank_model?: string;
  dataset_id: string;
  upsert_url: string;
  top_k: number;
}

export interface RagDocItem {
  id: string;
  title: string;
  source: string;
  kind: string;
  pitfall?: string;
  has_embedding?: boolean;
  vectorized?: boolean;
  preview: string;
  char_count?: number;
  created_at?: number;
  deletable?: boolean;
}

export interface CanvasCourseItem {
  id: string;
  name: string;
  code: string;
  term?: string;
  teacher?: string;
  color?: string;
}

export interface CanvasAssignmentItem {
  id: string;
  courseId: string;
  title: string;
  dueAt: number;
  status?: string;
  submission: 'submitted' | 'late' | 'unsubmitted' | 'unknown';
  submittedAt?: number | null;
  points?: number | null;
  description?: string;
}

export interface CanvasFileItem {
  id: string;
  docId?: string;
  courseId: string;
  courseName?: string;
  name: string;
  kind: string;
  size: string;
  sizeBytes?: number;
  updated: string;
  updatedAt?: number;
  folderName?: string;
  source?: 'seed' | 'upload' | 'canvas';
  deletable?: boolean;
}

export interface CanvasAnnouncementItem {
  id: string;
  courseId: string;
  courseName?: string;
  title: string;
  summary: string;
  postedAt: string;
  author?: string;
}

export interface DocPageItem {
  page: number;
  title: string;
  text: string;
  char_count: number;
  image_only: boolean;
}

export interface DocPagesResponse {
  ok: boolean;
  doc_id: string;
  name: string;
  course_id: string;
  kind: string;
  source: string;
  total_pages: number;
  total_chars: number;
  image_only_pages: number[];
  pages: DocPageItem[];
}

export interface CanvasStatusResponse {
  connected: boolean;
  auth_method?: string;
  user_name?: string;
  base_url?: string;
  synced_at?: number;
  course_count?: number;
  assignment_count?: number;
  file_count?: number;
  announcement_count?: number;
  courses: CanvasCourseItem[];
  assignments: CanvasAssignmentItem[];
  files?: CanvasFileItem[];
  announcements?: CanvasAnnouncementItem[];
}

export interface AuthServiceStatus {
  jaccount: boolean;
  canvas_cookie: boolean;
  canvas_token: boolean;
  video_space: boolean;
  legacy_video: boolean;
}

export interface AuthAccountSummary {
  can_save_connections?: boolean;
  tenant_id: string;
  is_persistent: boolean;
  conversations_count: number;
  preferences_count?: number;
  updated_at: number;
}

export interface AuthStatusResponse {
  ok: boolean;
  authenticated: boolean;
  user: {
    account?: string;
    name?: string;
    code?: string;
    avatar_url?: string;
  };
  services: AuthServiceStatus;
  account: AuthAccountSummary;
  last_login_at?: number;
  last_error?: string;
}

export interface QrStartResponse {
  ok: boolean;
  uuid: string;
  ws_url: string;
  expires_in: number;
}

export interface RecordingCourseItem {
  teclId: string;
  name: string;
  code: string;
  teacher: string;
  term: string;
  canvasCourseId?: string;
  source: 'video_space' | 'canvas_lti' | 'legacy' | string;
}

export interface RecordingLectureItem {
  id: string;
  teclId?: string;
  courseName: string;
  title: string;
  week: string;
  date: string;
  classroom: string;
  teacher: string;
  available: boolean;
  source: string;
}

export interface RecordingSubtitleItem {
  english?: string;
  chinese?: string;
  bgMs: number;
  edMs: number;
  timeSec: number;
  timeLabel: string;
  text: string;
}

export interface RecordingSlideItem {
  id: string;
  index: number;
  timeSec: number;
  timeLabel: string;
  ocrText: string;
  imageUrl: string;
}

export interface RecordingVideoDetail {
  ok?: boolean;
  videoId: string;
  streams: Array<{ id: string; label: string; url: string }>;
  subtitles: RecordingSubtitleItem[];
  slides: RecordingSlideItem[];
  source: string;
}

export interface RecordingOutline {
  video_id: string;
  cached?: boolean;
  chapters: Array<{ time_sec: number; title: string; summary: string }>;
  spoken_highlights: Array<{ time_sec: number; title: string; summary: string; evidence: string }>;
  key_concepts: Array<{ time_sec: number; term: string; description: string }>;
}

export type PreviewMode = 'visual_pages' | 'spreadsheet' | 'notebook' | 'code' | 'markdown' | 'image' | 'zip' | 'binary';
export interface ZipPreviewEntry { path: string; directory: boolean; size: number; mode?: PreviewMode }
export interface DocPreviewMeta {
  name: string;
  mode: PreviewMode;
  size: number;
  total_pages?: number;
  sheets?: string[];
  entries?: ZipPreviewEntry[];
  warning?: string;
  fallback?: boolean;
}
export interface DocStructured {
  text?: string;
  language?: string;
  encoding?: string;
  truncated?: boolean;
  scan_limited?: boolean;
  has_more?: boolean;
  rows?: Array<{ number: number; cells: string[] }>;
  cells?: Array<{ type: string; source: string; outputs: Array<{ text: string; image?: string }> }>;
}
type PreviewQuery = { sheet?: number; offset?: number; limit?: number; q?: string };

export interface AccountSyncResponse {
  ok: boolean;
  account: AuthAccountSummary;
  user: AuthStatusResponse['user'];
  conversations: Array<Record<string, unknown>>;
  deleted_ids?: string[];
  preferences: Record<string, unknown>;
  updated_at: number;
}

export interface SandboxWorkspaceFile {
  name: string;
  dir: 'uploads' | 'artifacts' | string;
  size_bytes: number;
  updated_at?: number;
}

export interface SandboxWorkspaceResponse {
  used_bytes: number;
  limit_bytes: number;
  isolation_mode?: string;
  files: SandboxWorkspaceFile[];
}

export interface RagTestResult {
  ok: boolean;
  latency_ms: number;
  embed_model: string;
  rerank_model: string;
  embed_dim: number;
  top_score: number;
  error: string | null;
}

export interface RagIngestResult {
  ok: boolean;
  doc_id?: string;
  title?: string;
  vectorized?: boolean;
  stripped?: string[];
  reason?: string;
  warning?: string | null;
  vector_docs_count?: number;
}

export interface McpToolSpec {
  name: string;
  description: string;
  read_only?: boolean;
  enabled: boolean;
  input_schema?: Record<string, unknown>;
}

export interface McpServerItem {
  id: string;
  name: string;
  description: string;
  endpoint_url: string;
  auth_header: string;
  has_token: boolean;
  enabled: boolean;
  builtin: boolean;
  preset_kind?: string | null;
  last_status: string;
  last_error?: string | null;
  tools: McpToolSpec[];
}

export interface DotBriefingItem {
  id: string;
  kind: 'urgent' | 'memory' | 'discovery' | string;
  badge: string;
  title: string;
  summary: string;
  suggested_prompt: string;
  forge_handoff_prompt: string;
  sources: string[];
  created_at: number;
  dismissed?: boolean;
}

export interface DotConfigState {
  enabled: boolean;
  interval_minutes: number;
  watch_topics: string[];
  last_run_at: number;
  next_run_at: number;
  morning_briefing_enabled?: boolean;
  morning_briefing_time?: string;
  ddl_precheck_enabled?: boolean;
  ddl_precheck_hours?: number;
  dnd_enabled?: boolean;
  dnd_start?: string;
  dnd_end?: string;
  focus_silent?: boolean;
}

export interface DotDigestItem {
  id: string;
  created_at: number;
  trigger: 'auto_schedule' | 'chat_request' | 'yansi_task_done' | string;
  task_id?: string | null;
  task_status?: string;
  artifacts_summary?: string;
  title: string;
  summary: string;
  highlights: string[];
  sources: string[];
  read: boolean;
  forge_handoff_prompt: string;
  approval_action?: { kind: string; label: string; prompt: string };
}

export interface DotMemoryItem {
  id: string;
  kind: 'memory' | 'watch_topic' | string;
  category?: 'preference' | 'profile' | 'project' | 'weakness' | 'schedule' | string;
  slot_key?: string;
  content: string;
  source?: string;
  pinned?: boolean;
  created_at: number;
  updated_at?: number;
  rag_doc_id?: string;
  rag_indexed?: boolean;
  vectorized?: boolean;
}

export interface HanluSoul {
  name?: string;
  identity?: string;
  voice_style: string;
  user_address: string;
  proactive_rules: string;
  handoff_rules: string;
  updated_at?: number;
}

export interface ContextBudgetInfo {
  parts?: Record<string,number>;
  window_tokens: number;
  selected_context_limit?: number;
  used_tokens: number;
  original_tokens: number;
  saved_tokens: number;
  usage_ratio: number;
  soft_limit?: number;
  hard_limit?: number;
  tier: 'full' | 'rolling' | 'compact' | string;
  compressed: boolean;
  dropped_turns: number;
}

export interface DotPatrolLogItem {
  id: string;
  created_at: number;
  trigger: string;
  summary: string;
  sources?: string[];
}

export interface DotStatusResponse {
  edition: string;
  config: DotConfigState;
  soul?: HanluSoul;
  cached_assignments_count: number;
  unread_count: number;
  latest_unread: DotDigestItem | null;
  digests: DotDigestItem[];
  memories?: DotMemoryItem[];
  core_memories?: DotMemoryItem[];
  memories_total?: number;
  episodic_summary?: string;
  patrol_logs?: DotPatrolLogItem[];
  rag_memory_count?: number;
}

export interface DotHandoff {
  id: string;
  task_id: string;
  title: string;
  summary: string;
  compiled_prompt: string;
  expected_tools: string[];
  status: 'pending_confirm' | 'queued' | 'running' | 'completed' | 'failed' | 'cancelled' | 'stopped';
  phase: string;
  read: boolean;
  created_at: number;
  updated_at: number;
  result_summary?: string;
  error?: string;
  artifacts?: { label: string; url: string }[];
  conversation_id?: string | null;
  conversation?: Omit<Conversation, 'scope'> | null;
}

export interface DynamicPythonSandboxResponse {
  ok: boolean;
  returncode: number;
  stdout: string;
  stderr: string;
  plot_artifact: string | null;
  plot_url: string | null;
  runtime_driver: string;
  available_datasets: string[];
}

export type ForgeTaskKind = 'auto' | 'research_brief' | 'paper_code_verify' | 'experiment_plot' | 'reviewer_critique';

export interface ForgeTaskStep {
  id: string;
  title: string;
  tool: string;
  status: 'queued' | 'running' | 'done' | 'error' | string;
  summary?: string;
  duration_ms?: number;
}

export interface ForgeTaskArtifacts {
  plot_url?: string;
  typst_url?: string | null;
  pdf_url?: string | null;
  latex_table?: string;
  metrics?: Array<Record<string, string | number>>;
  markdown_report?: string;
  code_slice?: string;
  html_url?: string;
  verify_output?: string;
  checklist?: Array<{ id: string; reviewer: string; title: string; detail: string; done: boolean }>;
  references?: Array<{ title?: string; year?: number; citations?: number | null; url?: string; source?: string }>;
}

export interface ForgeTaskItem {
  id: string;
  title: string;
  prompt: string;
  kind: string;
  status: 'queued' | 'running' | 'completed' | 'failed' | string;
  created_at: number;
  updated_at: number;
  steps: ForgeTaskStep[];
  summary: string;
  artifacts: ForgeTaskArtifacts;
  error?: string | null;
}

export interface RagChunk {
  id: string;
  title: string;
  source: string;
  content: string;
  pitfall?: string;
  score?: number;
}

export interface PackCapabilities {
  rag_default: boolean;
  research_mcp: boolean;
  github_mcp: boolean;
  sandbox_plot: boolean;
  reviewer_arena: boolean;
  citation_strict: boolean;
}

export interface YanSiModePack {
  id: string;
  name: string;
  discipline: string;
  badge: string;
  description: string;
  default_archetype: CloudArchetype;
  default_channel: CloudChannel;
  system_prompt: string;
  capabilities: PackCapabilities;
  quick_prompts: string[];
  builtin?: boolean;
}

export interface SeedPaperPreset {
  id: string;
  arxiv_id: string;
  title: string;
  authors: string;
  year: number;
  github_owner: string;
  github_repo: string;
  github_ref: string;
  target_path: string;
  line_start: number;
  line_end: number;
  equation_latex: string;
  summary: string;
  symbol_alignment: Array<{ symbol: string; meaning: string; code_hint: string }>;
  verification_code: string;
}

export interface HealthStatus {
  status: string;
  service: string;
  edition: string;
  server_has_zhiyuan_key: boolean;
  demo_free_access?: boolean;
  require_user_key?: boolean;
  context_window?: number;
  sandbox_mode: string;
  requires_pin: boolean;
  modules: ModuleStateItem[];
  module_summary: {
    loaded_count: number;
    total_count: number;
    estimated_plugin_memory_mb: number;
  };
  rag: {
    config: RagConfigState;
    module: ModuleStateItem;
    seed_chunks_in_memory: number;
    vector_docs_count?: number;
  };
  mcp_enabled_count?: number;
  mcp_total_count?: number;
}

export type ProviderPreset = 'custom' | 'openai' | 'deepseek' | 'siliconflow' | 'openrouter' | 'sjtu';
export type ChatModelSource = 'sjtu' | 'custom';
export type ThinkingProtocol = 'provider' | 'deepseek' | 'qwen' | 'openai';
export const MIN_CUSTOM_CONTEXT_TOKENS = 8192;
export const MAX_CUSTOM_CONTEXT_TOKENS = 2_000_000;
export const EFFORTS = ['none','minimal','low','medium','high','xhigh'] as const;
export type Effort = typeof EFFORTS[number];
export interface CustomModelProfile { effort?: Effort|'auto'; vision: boolean; thinkingProtocol: ThinkingProtocol; thinkingEnabled: boolean }

export interface ZhiyuanLocalOverrides {
  baseUrl: string;
  apiKey: string;
  accessPin: string;
  accountManaged?: boolean;
  providerPreset?: ProviderPreset;
  companionProtocol?: ThinkingProtocol;
  companionEffort?: Effort|'auto';
  companionModel?: string;
  customModel?: string;
  modelIds?: string[];
  visionModel?: string;
  modelProfiles?: Record<string, CustomModelProfile>;
  modelCatalog?: Array<Pick<ZhiyuanModelInfo, 'id' | 'supports_vision' | 'supports_reasoning' | 'reasoning_efforts'>>;
  contextWindowTokens?: number;
}

export interface AccountModelProfile {
  base_url: string;
  model: string;
  companion_protocol?: ThinkingProtocol;
  companion_effort?: Effort|'auto';
  companion_model?: string;
  model_ids: string[];
  vision_model: string;
  context_tokens?: number | null;
  model_profiles: Record<string, CustomModelProfile>;
  model_catalog?: ZhiyuanLocalOverrides['modelCatalog'];
}

let accountModel: ZhiyuanLocalOverrides | undefined;
let modelRevision = 0;
export function accountModelRevision() { return modelRevision; }

export function clearSessionModels() {
  applyAccountModel(null);
  try {
    for (const suffix of ['', ':custom', ':sjtu']) sessionStorage.removeItem(SESSION_CREDS_KEY + suffix);
  } catch { /* Session storage may be unavailable. */ }
}

export function applyAccountModel(profile: AccountModelProfile | null) {
  modelRevision++;
  accountModel = profile ? {
    baseUrl: profile.base_url, apiKey: '', accessPin: '', accountManaged: true, providerPreset: 'custom',
    companionProtocol:profile.companion_protocol, companionEffort:profile.companion_effort,
    companionModel: profile.companion_model, customModel: profile.model, modelIds: profile.model_ids, visionModel: profile.vision_model,
    modelCatalog: profile.model_catalog || [],
    contextWindowTokens: profile.context_tokens ?? undefined, modelProfiles: profile.model_profiles,
  } : undefined;
}

export function isSjtuModelEndpoint(baseUrl: string): boolean {
  try { return new URL(baseUrl).hostname === 'models.sjtu.edu.cn'; } catch { return false; }
}

export interface UsageSummary {
  date: string;
  requests_today: number;
  prompt_tokens_today: number;
  completion_tokens_today: number;
  total_tokens_today: number;
  daily_token_quota: number;
  demo_free_access?: boolean;
  require_user_key?: boolean;
  context_window?: number;
  by_model?: Record<string, { requests: number; tokens: number }>;
}

const SESSION_CREDS_KEY = 'yansi-cloud-session-creds-v1';
export const SJTU_MODEL_URL = 'https://models.sjtu.edu.cn/api/v1';

export function loadZhiyuanOverrides(): ZhiyuanLocalOverrides;
export function loadZhiyuanOverrides(source: ChatModelSource): ZhiyuanLocalOverrides | undefined;
export function loadZhiyuanOverrides(source?: ChatModelSource): ZhiyuanLocalOverrides | undefined {
  try {
    const active = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem(SESSION_CREDS_KEY) : null;
    const activeSource = isSjtuModelEndpoint(JSON.parse(active || '{}').baseUrl || SJTU_MODEL_URL) ? 'sjtu' : 'custom';
    const raw = source && activeSource !== source
      ? sessionStorage.getItem(`${SESSION_CREDS_KEY}:${source}`) : active;
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed.accountManaged === true) {
        if (accountModel && accountModel.baseUrl === parsed.baseUrl) return { ...accountModel, accessPin: parsed.accessPin || '' };
        if (source === 'custom') return accountModel;
      } else {
      return {
        baseUrl: typeof parsed.baseUrl === 'string' && parsed.baseUrl ? parsed.baseUrl : SJTU_MODEL_URL,
        apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
        accessPin: typeof parsed.accessPin === 'string' ? parsed.accessPin : '',
        providerPreset: parsed.providerPreset,
        companionProtocol:parsed.companionProtocol, companionEffort:parsed.companionEffort,
        companionModel: typeof parsed.companionModel === 'string' ? parsed.companionModel : '',
        customModel: typeof parsed.customModel === 'string' ? parsed.customModel : '',
        modelIds: Array.isArray(parsed.modelIds) ? parsed.modelIds.filter((id:unknown)=>typeof id==='string').slice(0,1000) : [],
        visionModel: typeof parsed.visionModel === 'string' ? parsed.visionModel : '',
        modelProfiles: parsed.modelProfiles && typeof parsed.modelProfiles === 'object' && !Array.isArray(parsed.modelProfiles) ? parsed.modelProfiles : {},
        modelCatalog: Array.isArray(parsed.modelCatalog) ? parsed.modelCatalog.slice(0,1000) : [],
        contextWindowTokens: Number.isInteger(parsed.contextWindowTokens) &&
          parsed.contextWindowTokens >= MIN_CUSTOM_CONTEXT_TOKENS && parsed.contextWindowTokens <= MAX_CUSTOM_CONTEXT_TOKENS
          ? parsed.contextWindowTokens : undefined,
      };
      }
    }
  } catch {
    // ignore storage failures
  }
  if (source === 'custom' || (!source && accountModel)) return accountModel;
  return {
    baseUrl: SJTU_MODEL_URL,
    apiKey: '',
    accessPin: '',
    providerPreset: 'sjtu',
    customModel: '',
  };
}

export function saveZhiyuanOverrides(next: ZhiyuanLocalOverrides): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      if (next.accountManaged) {
        next = { ...next, apiKey: '' };
        sessionStorage.removeItem(SESSION_CREDS_KEY + ':custom');
      }
      const previous = loadZhiyuanOverrides();
      const previousSource = isSjtuModelEndpoint(previous.baseUrl) ? 'sjtu' : 'custom';
      sessionStorage.setItem(`${SESSION_CREDS_KEY}:${previousSource}`, JSON.stringify(
        next.accountManaged && previousSource === 'custom' ? next : previous,
      ));
      sessionStorage.setItem(SESSION_CREDS_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore
  }
}

export function extractZhiyuanKeyFromNotice(raw: string): string | null {
  const match = raw.match(/\bsk-[A-Za-z0-9_-]{12,}\b/);
  return match ? match[0] : null;
}

export function encodePackToShareParam(pack: YanSiModePack): string {
  const minimal: YanSiModePack = { ...pack, builtin: false };
  const json = JSON.stringify(minimal);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (let i = 0; i < bytes.length; i++) {
    bin += String.fromCharCode(bytes[i]);
  }
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodePackFromShareParam(encoded: string): YanSiModePack | null {
  try {
    const clean = encoded.trim().replace(/-/g, '+').replace(/_/g, '/');
    const pad = clean.length % 4 === 0 ? clean : clean + '='.repeat(4 - (clean.length % 4));
    const bin = atob(pad);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    const obj = JSON.parse(new TextDecoder().decode(bytes));
    if (obj && typeof obj.name === 'string' && typeof obj.system_prompt === 'string') {
      return {
        id: typeof obj.id === 'string' && obj.id ? obj.id : `shared-${Date.now().toString(36)}`,
        name: obj.name,
        discipline: String(obj.discipline || '同学分享模式'),
        badge: String(obj.badge || '口令导入'),
        description: String(obj.description || '来自同学校内分享的模式积木包'),
        default_archetype: obj.default_archetype === 'forge' ? 'forge' : 'companion',
        default_channel: ['auto', 'chat', 'reasoning', 'vision'].includes(obj.default_channel) ? obj.default_channel : 'auto',
        system_prompt: obj.system_prompt,
        capabilities: {
          rag_default: Boolean(obj.capabilities?.rag_default),
          research_mcp: Boolean(obj.capabilities?.research_mcp),
          github_mcp: Boolean(obj.capabilities?.github_mcp),
          sandbox_plot: Boolean(obj.capabilities?.sandbox_plot),
          reviewer_arena: Boolean(obj.capabilities?.reviewer_arena),
          citation_strict: Boolean(obj.capabilities?.citation_strict),
        },
        quick_prompts: Array.isArray(obj.quick_prompts) ? obj.quick_prompts.map(String).slice(0, 5) : [],
        builtin: false,
      };
    }
  } catch {
    return null;
  }
  return null;
}

let apiOwner = '';
export function setApiOwner(id: string) { apiOwner = id; }
function ownerHeaders(): Record<string,string> {
  return apiOwner ? { 'X-Yansi-Owner': apiOwner } : {};
}
function authHeaders(creds = loadZhiyuanOverrides()): Record<string, string> {
  const h = ownerHeaders();
  if (creds.accountManaged) h['X-Yansi-Account-Model'] = '1';
  else {
    if (creds.apiKey.trim()) h['X-Zhiyuan-Key'] = creds.apiKey.trim();
    if (creds.baseUrl.trim()) h['X-Zhiyuan-Base-Url'] = creds.baseUrl.trim();
  }
  if (creds.accessPin.trim()) h['X-Access-Pin'] = creds.accessPin.trim();
  return h;
}

let visitorSession: Promise<void> | undefined;

function accessHeaders(creds = loadZhiyuanOverrides()): Record<string, string> {
  const pin = creds.accessPin.trim();
  return pin ? { ...ownerHeaders(), 'X-Access-Pin': pin } : ownerHeaders();
}

// Only endpoints that actually consume model credentials may receive them.
function needsModel(path: string, method = 'GET') {
  if (method === 'GET') return path === '/models';
  return method === 'POST' && (
    ['/chat/title', '/zhiyuan/test', '/packs/generate', '/mistakes/extract', '/tools/reviewer/run', '/forge/tasks'].includes(path)
    || /^\/dot\/handoffs\/[^/]+\/confirm$/.test(path)
    || /^\/recordings\/[^/]+\/ai-outline$/.test(path)
  );
}

function ensureVisitorSession(creds?: ZhiyuanLocalOverrides): Promise<void> | undefined {
  if (import.meta.env.VITE_YANSI_VISITOR_SESSIONS !== '1') return;
  if (!visitorSession) {
    const headers = accessHeaders(creds);
    visitorSession = fetch('./api/v1/session', {
      method: 'POST',
      ...(headers['X-Access-Pin'] ? {headers} : {}),
      credentials: 'same-origin',
    }).then(response => {
      if (!response.ok) throw new Error(`无法初始化访客会话（HTTP ${response.status}）`);
    }).catch(error => {
      visitorSession = undefined;
      throw error;
    });
  }
  return visitorSession;
}

async function requestJson<T>(path: string, init: RequestInit = {}, creds?: ZhiyuanLocalOverrides): Promise<T> {
  const session = ensureVisitorSession(creds);
  if (session) await session;
  const res = await fetch(`./api/v1${path}`, {
    ...init,
    headers: {
      ...(init.body && !(init.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}),
      ...(needsModel(path, init.method) ? authHeaders(creds) : accessHeaders(creds)),
      ...(init.headers as Record<string, string> | undefined),
    },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    let msg = res.status===413?'文件超过网关大小限制，请拆分后上传（HTTP 413）':
      text.trim().startsWith('<')?`服务请求失败（HTTP ${res.status}），请重试`:text || `HTTP ${res.status}`;
    try {
      const parsed = JSON.parse(text);
      if (parsed?.detail) msg = String(parsed.detail);
    } catch {
      // keep raw
    }
    throw new Error(msg);
  }
  return res.json() as Promise<T>;
}

function previewPath(docId: string, path: string | undefined, view: string, params: Record<string, string> = {}) {
  const base = `/docs/${encodeURIComponent(docId)}`;
  const query = new URLSearchParams(params);
  if (path) {
    query.set('path', path);
    query.set('view', view);
    return `${base}/zip-entry?${query}`;
  }
  const subpath = view === 'meta' ? '/preview-meta' : view === 'structured' ? '/structured' : '/content';
  const paramsText = query.toString();
  return `${base}${subpath}${paramsText ? `?${paramsText}` : ''}`;
}

function previewAssetUrl(path: string) {
  const pin = loadZhiyuanOverrides().accessPin.trim();
  return `./api/v1${path}${pin ? `${path.includes('?') ? '&' : '?'}pin=${encodeURIComponent(pin)}` : ''}`;
}

export interface StudyTodo {
  id: string;
  title: string;
  due_at: string;
  course: string;
  done: boolean;
}

export const cloudApi = {
  listTodos: () => requestJson<{ items: StudyTodo[] }>('/todos'),
  addTodo: (input: Pick<StudyTodo, 'title' | 'due_at'>) =>
    requestJson<{ item: StudyTodo }>('/todos', { method: 'POST', body: JSON.stringify(input) }),
  updateTodo: (id: string, input: Partial<Pick<StudyTodo, 'title' | 'due_at' | 'done'>>) =>
    requestJson<{ item: StudyTodo }>(`/todos/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(input) }),
  deleteTodo: (id: string) =>
    requestJson<{ ok: boolean }>(`/todos/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  healthz: () => requestJson<HealthStatus>('/healthz'),
  models: (draft?: Pick<ZhiyuanLocalOverrides, 'baseUrl' | 'apiKey' | 'accessPin' | 'accountManaged'>) =>
    requestJson<{ ok: boolean; source: string; base_url: string; latency_ms: number; models: ZhiyuanModelInfo[]; error: string | null }>(
      '/models', {}, draft,
    ),
  nameChat: (input: {question:string;answer:string;model?:string|null}, creds?: ZhiyuanLocalOverrides) =>
    requestJson<{title:string}>('/chat/title',{method:'POST',body:JSON.stringify(input)},creds),
  testZhiyuan: (probeChat = true, probeModel?: string) =>
    requestJson<{ ok: boolean; source: string; base_url: string; latency_ms: number; models: ZhiyuanModelInfo[]; probe_model?: string; probe_ok?: boolean; probe_reply?: string; probe_latency_ms?: number; error: string | null }>(
      '/zhiyuan/test',
      { method: 'POST', body: JSON.stringify({ probe_chat: probeChat, ...(probeModel ? { probe_model: probeModel } : {}) }) },
    ),
  getUsage: () => requestJson<UsageSummary>('/usage'),
  setUsageQuota: (daily_token_quota: number) =>
    requestJson<UsageSummary>('/usage/quota', {
      method: 'POST',
      body: JSON.stringify({ daily_token_quota }),
    }),
  modules: () => requestJson<{ modules: ModuleStateItem[]; summary: HealthStatus['module_summary'] }>('/modules'),
  toggleModule: (name: string, enabled: boolean) =>
    requestJson<{ modules: ModuleStateItem[]; summary: HealthStatus['module_summary']; rag: HealthStatus['rag'] }>(
      `/modules/${encodeURIComponent(name)}/toggle`,
      { method: 'POST', body: JSON.stringify({ enabled }) },
    ),
  getRagConfig: () => requestJson<HealthStatus['rag']>('/rag/config'),
  setRagConfig: (cfg: {
    mode: RagConfigState['mode'];
    provider?: RagConfigState['provider'];
    endpoint_url?: string;
    api_key?: string;
    embed_model?: string;
    rerank_model?: string;
    dataset_id?: string;
    upsert_url?: string;
    top_k?: number;
  }) => requestJson<HealthStatus['rag']>('/rag/config', { method: 'POST', body: JSON.stringify(cfg) }),
  testRag: (cfg: { base_url?: string; api_key?: string; embed_model?: string; rerank_model?: string } = {}) =>
    requestJson<RagTestResult>('/rag/test', { method: 'POST', body: JSON.stringify(cfg) }),
  listRagDocs: () => requestJson<{ docs: RagDocItem[]; rag: HealthStatus['rag'] }>('/rag/docs'),
  ingestRagDoc: (body: { title: string; content: string; source?: string }) =>
    requestJson<RagIngestResult>('/rag/ingest', { method: 'POST', body: JSON.stringify(body) }),
  uploadRagFile: async (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return requestJson<{
      ok: boolean;
      filename: string;
      chunks_added: number;
      doc_ids: string[];
      docs: RagDocItem[];
      rag: HealthStatus['rag'];
    }>('/rag/upload', { method: 'POST', body: fd });
  },
  deleteRagDoc: (docId: string) =>
    requestJson<{ ok: boolean; docs: RagDocItem[]; rag?: HealthStatus['rag'] }>(`/rag/docs/${encodeURIComponent(docId)}`, { method: 'DELETE' }),
  queryRag: (query: string, topK = 4) =>
    requestJson<{ mode: string; chunks: RagChunk[]; warning?: string | null }>('/rag/query', {
      method: 'POST',
      body: JSON.stringify({ query, top_k: topK }),
    }),
  getMcpServers: () => requestJson<{ servers: McpServerItem[]; summary: HealthStatus['module_summary'] }>('/mcp/servers'),
  saveMcpServer: (body: {
    id?: string;
    name: string;
    endpoint_url: string;
    description?: string;
    auth_header?: string;
    token?: string;
    enabled?: boolean;
    tools?: McpToolSpec[];
  }) => requestJson<{ server: McpServerItem; servers: McpServerItem[] }>('/mcp/servers', { method: 'POST', body: JSON.stringify(body) }),
  toggleMcpServer: (serverId: string, enabled: boolean) =>
    requestJson<{ server: McpServerItem; servers: McpServerItem[]; modules: ModuleStateItem[] }>(
      `/mcp/servers/${encodeURIComponent(serverId)}/toggle`,
      { method: 'POST', body: JSON.stringify({ enabled }) },
    ),
  toggleMcpTool: (serverId: string, toolName: string, enabled: boolean) =>
    requestJson<{ server: McpServerItem; servers: McpServerItem[] }>(
      `/mcp/servers/${encodeURIComponent(serverId)}/tools`,
      { method: 'POST', body: JSON.stringify({ tool_name: toolName, enabled }) },
    ),
  testMcpServer: (serverId: string) =>
    requestJson<{ ok: boolean; latency_ms: number; server: McpServerItem; message: string }>(
      `/mcp/servers/${encodeURIComponent(serverId)}/test`,
      { method: 'POST' },
    ),
  deleteMcpServer: (serverId: string) =>
    requestJson<{ ok: boolean; servers: McpServerItem[] }>(`/mcp/servers/${encodeURIComponent(serverId)}`, { method: 'DELETE' }),
  callMcpTool: (server_id: string, tool_name: string, args: Record<string, unknown> = {}) =>
    requestJson<{ ok: boolean; duration_ms: number; result: Record<string, unknown> }>('/mcp/call', {
      method: 'POST',
      body: JSON.stringify({ server_id, tool_name, arguments: args }),
    }),
  getDotStatus: () => requestJson<DotStatusResponse>('/dot/status'),
  listDotHandoffs: (offset = 0) => requestJson<{ handoffs: DotHandoff[]; unread_count: number; total?: number }>(
    offset ? `/dot/handoffs?offset=${offset}` : '/dot/handoffs'),
  getDotHandoff: (id: string) => requestJson<DotHandoff>(`/dot/handoffs/${encodeURIComponent(id)}`),
  confirmDotHandoff: (id: string, prompt: string, model?: string | null) => {
    const config = loadZhiyuanOverrides();
    return requestJson<DotHandoff>(`/dot/handoffs/${encodeURIComponent(id)}/confirm`, {
      method: 'POST',
      body: JSON.stringify({
        compiled_prompt: prompt, model,
        ...(config.contextWindowTokens ? { custom_context_window_tokens: config.contextWindowTokens } : {}),
      }),
    }, config);
  },
  cancelDotHandoff: (id: string) =>
    requestJson<DotHandoff>(`/dot/handoffs/${encodeURIComponent(id)}/cancel`, { method: 'POST' }),
  stopDotHandoff: (id: string) =>
    requestJson<DotHandoff>(`/dot/handoffs/${encodeURIComponent(id)}/stop`, { method: 'POST' }),
  readDotHandoff: (id: string) =>
    requestJson<DotHandoff>(`/dot/handoffs/${encodeURIComponent(id)}/read`, { method: 'POST' }),
  updateDotConfig: (body: {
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
  }) =>
    requestJson<DotStatusResponse>('/dot/config', { method: 'POST', body: JSON.stringify(body) }),
  syncDotContext: (assignments: Array<Record<string, unknown>>) =>
    requestJson<{ ok: boolean; cached_assignments_count: number }>('/dot/sync-context', {
      method: 'POST',
      body: JSON.stringify({ assignments }),
    }),
  markDotDigestRead: (digestId: string) =>
    requestJson<DotStatusResponse>(`/dot/digests/${encodeURIComponent(digestId)}/read`, { method: 'POST' }),
  saveDotMemory: (body: { content: string; kind?: 'memory' | 'watch_topic'; source?: string }) =>
    requestJson<{ ok: boolean; item: DotMemoryItem; status: DotStatusResponse }>('/dot/memory', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateDotMemory: (itemId: string, content: string) =>
    requestJson<{ ok: boolean; item: DotMemoryItem; status: DotStatusResponse }>(
      `/dot/memory/${encodeURIComponent(itemId)}`,
      { method: 'PATCH', body: JSON.stringify({ content }) },
    ),
  deleteDotMemory: (itemId: string) =>
    requestJson<{ ok: boolean; removed_id: string; status: DotStatusResponse }>(
      `/dot/memory/${encodeURIComponent(itemId)}`,
      { method: 'DELETE' },
    ),
  pinDotMemory: (itemId: string, pinned: boolean) =>
    requestJson<{ ok: boolean; item: DotMemoryItem; status: DotStatusResponse }>(
      `/dot/memory/${encodeURIComponent(itemId)}/pin`,
      { method: 'POST', body: JSON.stringify({ pinned }) },
    ),
  getDotSoul: () => requestJson<{ ok: boolean; soul: HanluSoul }>('/dot/soul'),
  updateDotSoul: (patch: Partial<Pick<HanluSoul, 'user_address' | 'voice_style' | 'proactive_rules' | 'handoff_rules'>>) =>
    requestJson<{ ok: boolean; soul: HanluSoul; status: DotStatusResponse }>('/dot/soul', {
      method: 'POST',
      body: JSON.stringify(patch),
    }),
  runDotPatrol: () => requestJson<DotStatusResponse>('/dot/patrol', { method: 'POST' }),
  getDotBriefings: () => requestJson<{ edition: string; briefings: DotBriefingItem[] }>('/dot/briefings'),
  runDotPulse: (body: { assignments?: Array<Record<string, unknown>>; focus_topic?: string } = {}) =>
    requestJson<{ ok: boolean; refreshed_at: number; briefings: DotBriefingItem[] }>('/dot/pulse', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  dismissDotBriefing: (briefingId: string) =>
    requestJson<{ briefings: DotBriefingItem[] }>(`/dot/briefings/${encodeURIComponent(briefingId)}/dismiss`, {
      method: 'POST',
    }),
  getForgeTasks: () => requestJson<{ tasks: ForgeTaskItem[] }>('/forge/tasks'),
  createForgeTask: (body: {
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
  }) => requestJson<{ task: ForgeTaskItem; tasks: ForgeTaskItem[] }>('/forge/tasks', {
    method: 'POST',
    body: JSON.stringify({...body,...configuredModelOptions(loadZhiyuanOverrides(),body.model)}),
  }),
  getForgeTask: (taskId: string) => requestJson<{ task: ForgeTaskItem }>(`/forge/tasks/${encodeURIComponent(taskId)}`),
  deleteForgeTask: (taskId: string) =>
    requestJson<{ ok: boolean; tasks: ForgeTaskItem[] }>(`/forge/tasks/${encodeURIComponent(taskId)}`, { method: 'DELETE' }),
  getPacks: () => requestJson<{ packs: YanSiModePack[] }>('/packs'),
  savePack: (pack: YanSiModePack) =>
    requestJson<{ pack: YanSiModePack; packs: YanSiModePack[] }>('/packs', {
      method: 'POST',
      body: JSON.stringify(pack),
    }),
  deletePack: (packId: string) =>
    requestJson<{ ok: boolean; packs: YanSiModePack[] }>(`/packs/${encodeURIComponent(packId)}`, {
      method: 'DELETE',
    }),
  generatePack: (prompt: string, model?: string | null) =>
    requestJson<{ pack: YanSiModePack }>('/packs/generate', {
      method: 'POST',
      body: JSON.stringify({ prompt, ...(model ? { model } : {}) }),
    }),
  seedStatus: () =>
    requestJson<{ rag: HealthStatus['rag']; datasets: string[]; drafts: string[]; papers: SeedPaperPreset[] }>('/seed/status'),
  seedLoad: () => requestJson<{ ok: boolean; rag: HealthStatus['rag']; modules: ModuleStateItem[]; summary: HealthStatus['module_summary'] }>('/seed/load', { method: 'POST' }),
  seedReset: () => requestJson<{ ok: boolean; rag: HealthStatus['rag']; modules: ModuleStateItem[]; summary: HealthStatus['module_summary'] }>('/seed/reset', { method: 'POST' }),
  getSeedDraft: (filename: string) => requestJson<{ filename: string; content: string }>(`/seed/draft/${encodeURIComponent(filename)}`),
  researchSearch: (query: string, sources: string[] = ['openalex', 'arxiv', 'crossref'], limit = 4) =>
    requestJson<{ query: string; count: number; items: Array<{ source: string; title: string; authors: string[]; year?: number; venue?: string; citations?: number | null; doi?: string | null; url: string; abstract?: string }>; warnings: string[] }>(
      '/tools/research',
      { method: 'POST', body: JSON.stringify({ query, sources, limit }) },
    ),
  githubTree: (owner: string, repo: string, ref = 'main', path = '') =>
    requestJson<{ owner: string; repo: string; ref: string; path: string; entries: Array<{ name: string; path: string; type: string; size: number }> }>(
      '/tools/github/tree',
      { method: 'POST', body: JSON.stringify({ owner, repo, ref, path }) },
    ),
  githubFile: (owner: string, repo: string, path: string, start_line = 1, end_line = 120, ref = 'main') =>
    requestJson<{ owner: string; repo: string; ref: string; path: string; total_lines: number; start_line: number; end_line: number; html_url: string; lines: Array<{ line: number; text: string }> }>(
      '/tools/github/file',
      { method: 'POST', body: JSON.stringify({ owner, repo, path, start_line, end_line, ref }) },
    ),
  sandboxAnalyze: (dataset_name: string, source: 'seed' | 'upload' = 'seed', chart_title = '') =>
    requestJson<{
      job_id: string;
      dataset: string;
      runtime_driver: string;
      chart_kind: string;
      rows: number;
      columns: string[];
      metrics: Array<Record<string, string | number>>;
      plot_artifact: string;
      plot_url: string;
      typst_artifact: string;
      typst_url: string;
      typst_source: string;
      typst_compiled: boolean;
      pdf_url: string | null;
      latex_table: string;
    }>('/tools/sandbox/analyze', {
      method: 'POST',
      body: JSON.stringify({ dataset_name, source, chart_title }),
    }),
  sandboxRun: (code: string) =>
    requestJson<{ ok: boolean; returncode: number; stdout: string; stderr: string }>('/tools/sandbox/run', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),
  runDynamicPythonSandbox: (code: string, chartTitle = '') =>
    requestJson<DynamicPythonSandboxResponse>('/tools/sandbox/python', {
      method: 'POST',
      body: JSON.stringify({ code, chart_title: chartTitle }),
    }),
  reviewerRun: (
    draft_text: string,
    topic_query = 'LLM context gating memory routing',
    use_reasoner = true,
    model?: string | null,
  ) =>
    requestJson<{
      model_used: string;
      references_checked: Array<{ title: string; year?: number; citations?: number; url: string }>;
      reviews: Array<{ role_id: string; role_title: string; verdict: string; severity: string; critique: string; reasoning?: string; issues: Array<{ id?: string; title: string; detail: string }>; error?: string | null }>;
      checklist: Array<{ id: string; reviewer: string; title: string; detail: string; done: boolean }>;
    }>('/tools/reviewer/run', {
      method: 'POST',
      body: JSON.stringify({ draft_text, topic_query, use_reasoner, ...(model ? { model } : {}) }),
    }),
  uploadCsv: async (file: File) => {
    const fd = new FormData();
    fd.append('file', file);
    return requestJson<{ ok: boolean; filename: string; bytes: number; source: 'upload' }>('/files/upload', {
      method: 'POST',
      body: fd,
    });
  },
  getCanvasStatus: () => requestJson<CanvasStatusResponse>('/canvas/status'),
  getCanvasAssignment: (courseId: string, id: string) => requestJson<CanvasAssignmentItem>(
    `/canvas/courses/${encodeURIComponent(courseId)}/assignments/${encodeURIComponent(id)}`,
  ),
  connectCanvas: (token: string, baseUrl = 'https://oc.sjtu.edu.cn') =>
    requestJson<CanvasStatusResponse>('/canvas/connect', {
      method: 'POST',
      body: JSON.stringify({ token, base_url: baseUrl }),
    }),
  syncCanvas: () => requestJson<CanvasStatusResponse>('/canvas/sync', { method: 'POST' }),
  syncCanvasWithCookies: () => requestJson<CanvasStatusResponse>('/canvas/sync-cookies', { method: 'POST' }),
  disconnectCanvas: () =>
    requestJson<{ ok: boolean; connected: boolean }>('/canvas/disconnect', { method: 'DELETE' }),
  startQrLogin: () => requestJson<QrStartResponse>('/auth/qr/start', { method: 'POST' }),
  finishQrLogin: (uuid: string) =>
    requestJson<AuthStatusResponse>('/auth/qr/finish', {
      method: 'POST',
      body: JSON.stringify({ uuid }),
    }),
  getAuthStatus: () => requestJson<AuthStatusResponse>('/auth/status'),
  logoutAuth: (opts?: { clear_canvas?: boolean; switch_to_visitor?: boolean }) =>
    requestJson<AuthStatusResponse>('/auth/logout', {
      method: 'POST',
      body: JSON.stringify(opts ?? { clear_canvas: true, switch_to_visitor: true }),
    }),
  fetchAccountSync: () => requestJson<AccountSyncResponse>('/account/sync'),
  getAccountModel: () => requestJson<{ profile: AccountModelProfile | null }>('/account/connections/model'),
  saveAccountModel: (body: AccountModelProfile & { api_key?: string }) =>
    requestJson<{ profile: AccountModelProfile }>('/account/connections/model', { method: 'PUT', body: JSON.stringify(body) }),
  deleteAccountModel: () => requestJson<{ ok: boolean }>('/account/connections/model', { method: 'DELETE' }),
  pushAccountConversations: (conversations: Array<Record<string, unknown>>, deletedIds: string[] = [], tenantId = '') =>
    requestJson<{ ok: boolean; count: number; updated_at: number; account: AuthAccountSummary }>(
      '/account/conversations',
      {
        method: 'PUT',
        body: JSON.stringify({ conversations, deleted_ids: deletedIds, tenant_id: tenantId }),
      },
    ),
  pushAccountPreferences: (preferences: Record<string, unknown>, tenantId = '') =>
    requestJson<{ ok: boolean; preferences: Record<string, unknown>; updated_at: number }>(
      '/account/preferences',
      {
        method: 'PUT',
        body: JSON.stringify({ preferences, tenant_id: tenantId }),
      },
    ),
  listRecordingCourses: () =>
    requestJson<{ ok: boolean; courses: RecordingCourseItem[] }>('/recordings/courses'),
  listRecordingVideos: (teclId: string, canvasCourseId = '') => {
    const qs = canvasCourseId ? `?canvas_course_id=${encodeURIComponent(canvasCourseId)}` : '';
    return requestJson<{ ok: boolean; teclId: string; lectures: RecordingLectureItem[] }>(
      `/recordings/courses/${encodeURIComponent(teclId)}/videos${qs}`,
    );
  },
  getRecordingDetail: (videoId: string) =>
    requestJson<RecordingVideoDetail>(`/recordings/videos/${encodeURIComponent(videoId)}`),
  getRecordingOutline: (videoId: string, input: { model?: string } = {}, creds?: ZhiyuanLocalOverrides) =>
    requestJson<RecordingOutline>(`/recordings/${encodeURIComponent(videoId)}/ai-outline`, {
      method: 'POST', body: JSON.stringify(input),
    }, creds),
  searchRecordingSubtitles: (body: { course_query?: string; keyword?: string; max_lectures?: number }) =>
    requestJson<{
      ok: boolean;
      coursesMatched: string[];
      lecturesScanned: number;
      matches: Array<{
        courseName: string;
        videoId: string;
        lectureTitle: string;
        date: string;
        timeLabel: string;
        timeSec: number;
        text: string;
      }>;
    }>('/recordings/search-subtitles', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  listCourseFiles: (courseId: string) =>
    requestJson<{ files: CanvasFileItem[] }>(`/courses/${encodeURIComponent(courseId)}/files`),
  refreshCanvasCourseFiles: (courseId: string) =>
    requestJson<{ files: CanvasFileItem[] }>(`/canvas/courses/${encodeURIComponent(courseId)}/files?refresh=1`),
  uploadCourseFile: async (courseId: string, file: File, courseName = '', ingestRag = true) => {
    const fd = new FormData();
    fd.append('file', file);
    if (courseName) fd.append('course_name', courseName);
    fd.append('ingest_rag', ingestRag ? 'true' : 'false');
    return requestJson<{
      ok: boolean;
      file: CanvasFileItem;
      page_count: number;
      image_only_pages: number[];
      files: CanvasFileItem[];
    }>(`/courses/${encodeURIComponent(courseId)}/files/upload`, {
      method: 'POST',
      body: fd,
    });
  },
  deleteCourseFile: (courseId: string, docId: string) =>
    requestJson<{ ok: boolean; files: CanvasFileItem[] }>(
      `/courses/${encodeURIComponent(courseId)}/files/${encodeURIComponent(docId)}`,
      { method: 'DELETE' },
    ),
  getDocPages: (docId: string) =>
    requestJson<DocPagesResponse>(`/docs/${encodeURIComponent(docId)}/pages`),
  docContentUrl: (docId: string) => `./api/v1/docs/${encodeURIComponent(docId)}/content`,
  getDocPreview: (docId: string, path?: string, signal?: AbortSignal) =>
    requestJson<DocPreviewMeta>(previewPath(docId, path, 'meta'), { signal }),
  getDocStructured: (docId: string, path: string | undefined, options: PreviewQuery, signal?: AbortSignal) =>
    requestJson<DocStructured>(previewPath(docId, path, 'structured',
      Object.fromEntries(Object.entries(options).map(([key, value]) => [key, String(value)]))), { signal }),
  docPreviewImageUrl: (docId: string, path?: string, page?: number, thumb = false) => {
    if (path) return previewAssetUrl(previewPath(docId, path, 'image', page ? { page: String(page), thumb: thumb ? '1' : '0' } : {}));
    if (page) return previewAssetUrl(`/docs/${encodeURIComponent(docId)}/pages/${page}/image?thumb=${thumb ? '1' : '0'}`);
    return previewAssetUrl(previewPath(docId, undefined, 'image'));
  },
  docDownloadUrl: (docId: string, path?: string) =>
    previewAssetUrl(previewPath(docId, path, 'download', path ? {} : { download: '1' })),
  readDocPageText: (docId: string, page: number, path?: string) =>
    requestJson<{ text: string }>(path ? previewPath(docId, path, 'text', { page: String(page) }) :
      `/docs/${encodeURIComponent(docId)}/pages/${page}/text`),
  callDocReader: (body: {
    action: 'list_docs' | 'get_outline' | 'search_pages' | 'read_pages' | 'read_full';
    course_id?: string;
    doc_id?: string;
    query?: string;
    start_page?: number;
    end_page?: number;
    cursor_page?: number;
  }) =>
    requestJson<Record<string, unknown>>('/tools/doc-reader', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  extractMistake: (body: {
    course_id: string;
    course_name: string;
    text?: string;
    image?: string;
  }) =>
    requestJson<{
      ok: boolean;
      title: string;
      question: string;
      my_mistake: string;
      correct_analysis: string;
      tags: string[];
      used_llm: boolean;
    }>('/mistakes/extract', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  getSandboxWorkspace: () => requestJson<SandboxWorkspaceResponse>('/sandbox/workspace'),
  clearSandboxWorkspace: () =>
    requestJson<SandboxWorkspaceResponse>('/sandbox/workspace', { method: 'DELETE' }),
  listMistakes: (filters?: { course_id?: string; mastery?: string; tag?: string }) => {
    const params = new URLSearchParams();
    if (filters?.course_id) params.set('course_id', filters.course_id);
    if (filters?.mastery) params.set('mastery', filters.mastery);
    if (filters?.tag) params.set('tag', filters.tag);
    const qs = params.toString();
    return requestJson<{ items: MistakeItem[]; summary: MistakeSummary }>(`/mistakes${qs ? `?${qs}` : ''}`);
  },
  createMistake: (body: {
    course_id: string;
    course_name: string;
    title: string;
    question: string;
    my_mistake: string;
    correct_analysis: string;
    tags?: string[];
    mastery?: MistakeMastery;
    source?: MistakeSource;
  }) =>
    requestJson<{ ok: boolean; item: MistakeItem; summary: MistakeSummary }>('/mistakes', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateMistake: (
    mistakeId: string,
    body: {
      title?: string;
      question?: string;
      my_mistake?: string;
      correct_analysis?: string;
      tags?: string[];
      mastery?: MistakeMastery;
      review_result?: 'again' | 'hard' | 'good';
    },
  ) =>
    requestJson<{ ok: boolean; item: MistakeItem; summary: MistakeSummary }>(
      `/mistakes/${encodeURIComponent(mistakeId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(body),
      },
    ),
  deleteMistake: (mistakeId: string) =>
    requestJson<{ ok: boolean; summary: MistakeSummary }>(`/mistakes/${encodeURIComponent(mistakeId)}`, {
      method: 'DELETE',
    }),
  seedDemoPack: () =>
    requestJson<DemoSeedPackResponse>('/demo/seed-pack', {
      method: 'POST',
    }),
};

export type MistakeMastery = 'pending' | 'reviewing' | 'mastered';
export type MistakeSource = 'manual' | 'ai_chat' | 'agent' | 'seed';

export interface MistakeItem {
  id: string;
  course_id: string;
  course_name: string;
  title: string;
  question: string;
  my_mistake: string;
  correct_analysis: string;
  tags: string[];
  mastery: MistakeMastery;
  review_count: number;
  created_at: number;
  last_reviewed_at: number | null;
  next_review_at: number;
  source: MistakeSource;
}

export interface MistakeSummary {
  total: number;
  pending: number;
  reviewing: number;
  mastered: number;
  by_course: Record<string, { total: number; due: number }>;
}

export interface RecalledMemoryItem {
  id: string;
  content: string;
  source?: string;
}

export interface ChatToolStatusEvent {
  arguments?: Record<string, unknown>;
  stage?: string;
  tool?: string;
  label?: string;
  status?: 'running' | 'done' | string;
}

export interface DemoSeedPackResponse {
  ok: boolean;
  seeded: {
    memories: number;
    mistakes: number;
    dataset: string;
    draft_title: string;
  };
  dot_status?: DotStatusResponse;
  mistakes_summary?: MistakeSummary;
  rag?: HealthStatus['rag'];
}

export interface ChatToolEvent {
  arguments?: Record<string, unknown>;
  consumed_files?: string[];
  stage?: string;
  call_id?: string;
  tool_name?: string;
  server_id?: string;
  server_name?: string;
  tool?: string;
  ok?: boolean;
  duration_ms?: number;
  summary?: string;
  items?: unknown[];
}

export function cloudChatHistory(messages: Array<{ role: 'user' | 'assistant'; content: string }>, pinFirst = true) {
  const history: typeof messages = [];
  let remaining = 850_000;
  for (const message of [...messages].reverse()) {
    if (message.role === 'assistant' && !message.content.trim()) continue;
    const content = compactChatText(message.content, 64_000);
    if (history.length >= 159 || content.length > remaining) break;
    history.push({ role: message.role, content });
    remaining -= content.length;
  }
  while (history[history.length - 1]?.role === 'assistant') history.pop();
  const first = messages[0];
  if (pinFirst && first?.role === 'user' && history.length < messages.length && history[history.length - 1]?.content !== first.content) {
    history.push({ ...first, content: compactChatText(first.content, 4000) });
  }
  return history.reverse();
}

export interface ChatStreamHandlers {
  onContextParts?: (budget:ContextBudgetInfo)=>void;
  onSample?: (sample:import('../runtime').ModelSample)=>void;
  onMeta?: (meta: {
    model: string;
    channel: string;
    archetype: CloudArchetype;
    pack_id: string;
    pack_name: string;
    rag_mode: string;
    citations: RagChunk[];
    rag_warning?: string | null;
    recalled_memories?: RecalledMemoryItem[];
    context_budget?: ContextBudgetInfo;
  }) => void;
  onToolStatus?: (evt: ChatToolStatusEvent) => void;
  onTool?: (evt: ChatToolEvent) => void;
  onHandoffProposal?: (proposal: DotHandoff) => void;
  onArtifact?: (markdown: string) => void;
  onReasoning?: (text: string) => void;
  onDelta?: (text: string) => void;
  onUsage?: (usage: UsageSummary) => void;
  onDone?: () => void;
  onError?: (message: string) => void;
}

type ChatStreamPayload = {
    messages: Array<{ role: 'user' | 'assistant'; content: string }>;
    archetype: CloudArchetype;
    channel: CloudChannel;
    model?: string | null;
    context_limit_tokens?: number;
    pack_id: string;
    workbench_context?: string;
    doc_id?: string;
    course_id?: string;
    read_mode?: 'auto' | 'relevant' | 'full';
    images?: string[];
    use_rag?: boolean;
    auto_mcp?: boolean;
    companion_handoff?: boolean;
    companion_conversation_id?: string;
    companion_anchor_id?: string;
};

type BackgroundChat = {
  id: string;
  resume: boolean;
  handoff?: boolean;
  onStatus: (running: boolean) => void;
};

export const backgroundChatEnabled = import.meta.env.VITE_YANSI_BACKGROUND_CHAT === '1';

export async function cancelBackgroundChat(id: string) {
  await fetch(`./api/v1/chat/jobs/${encodeURIComponent(id)}`, { method: 'DELETE', keepalive: true, headers: accessHeaders() });
}

function waitToReconnect(ms: number, signal?: AbortSignal) {
  return new Promise<void>(resolve => {
    if (signal?.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done, { once: true });
  });
}

export async function streamCloudChat(
  payload: ChatStreamPayload,
  handlers: ChatStreamHandlers,
  signal?: AbortSignal,
  creds = loadZhiyuanOverrides(),
  background?: BackgroundChat,
): Promise<void> {
  const session = ensureVisitorSession(creds);
  if (session) {
    try {
      await session;
    } catch (error) {
      handlers.onError?.(error instanceof Error ? error.message : String(error));
      return;
    }
  }
  const jobPath = background && `./api/v1/${background.handoff ? 'dot/handoffs' : 'chat/jobs'}/${encodeURIComponent(background.id)}`;
  const start = () => fetch(jobPath || './api/v1/chat/stream', {
    method: 'POST',
    // Let registration finish if Stop is clicked while the POST is in flight.
    signal: background ? undefined : signal,
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(creds),
    },
    body: JSON.stringify({...payload, ...configuredModelOptions(creds, payload.model, payload.archetype==='companion')}),
  });

  const reportHttpError = async (res: Response) => {
    const text = await res.text().catch(() => '');
    let detail = '';
    try {
      const parsed = JSON.parse(text);
      if (typeof parsed.detail === 'string') detail = parsed.detail.slice(0,240);
    } catch { /* Never display a proxy HTML page. */ }
    const advice:Record<number,string>={
      401:'登录会话失效，请重新登录',403:'请求被拒绝，请检查预览访问权限和会话',
      404:background?'后台任务不存在或已过期，请从会话重试':'未找到聊天接口，请刷新页面',
      409:'会话状态已改变，请刷新页面',413:'请求过大，请减少附件或缩短对话',
      422:'请求格式不符，请检查附件和参数',429:'当前请求过多，请稍后重试',
      502:'服务暂时无法连接，请稍后重试',503:'服务繁忙，请稍后重试',504:'网关等待超时，请稍后重试',
    };
    handlers.onError?.(`${detail || advice[res.status] || '请求未成功，请稍后重试'}\n${background?'后台任务':'对话接口'} · HTTP ${res.status}`);
  };

  if (signal?.aborted) return;
  let directResponse: Response | undefined;
  if (!background?.resume) {
    let res:Response;
    try {res = await start();} catch {
      if(!signal?.aborted)handlers.onError?.('未收到砚思服务的响应，请先检查网络和校园网连接，再确认任务是否已启动。\n发送请求 · client_network');
      return;
    }
    if (background && signal?.aborted) {
      if (res.ok) await cancelBackgroundChat(background.id);
      return;
    }
    if (!res.ok) return reportHttpError(res);
    if (background) {
      const result = await res.json();
      background.onStatus(result.status === 'running');
    } else {
      directResponse = res;
    }
  }

  let resolvedModel = payload.model || '';
  let streamedChars = 0;
  let serverUsageSeen = false;
  let terminal = false;
  let cursor = 0;
  let eventId = 0;

  const processLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (line.startsWith('id:')) {
      eventId = Number(line.slice(3).trim());
      return;
    }
    if (!line.startsWith('data:') || (background && eventId <= cursor && !background.handoff)) return;
    const jsonStr = line.slice(5).trim();
    if (!jsonStr) return;
    try {
      const evt = JSON.parse(jsonStr);
      if (background) {
        if (eventId <= cursor && (!background.handoff || !['done', 'error'].includes(evt.type))) return;
        cursor = Math.max(cursor, eventId);
      }
      if (evt.type === 'meta') {
        if (evt.model) resolvedModel = String(evt.model);
        handlers.onMeta?.(evt);
      } else if (evt.type === 'context_parts') {
        handlers.onContextParts?.(evt.context_budget);
      } else if (evt.type === 'model_sample') {
        handlers.onSample?.(evt.sample);
      } else if (evt.type === 'tool_status') {
        handlers.onToolStatus?.(evt);
      } else if (evt.type === 'tool') handlers.onTool?.(evt);
      else if (evt.type === 'handoff_proposal' && evt.proposal?.id) handlers.onHandoffProposal?.(evt.proposal);
      else if (evt.type === 'artifact') {
        const md = String(evt.markdown || '');
        streamedChars += md.length;
        handlers.onArtifact?.(md);
      } else if (evt.type === 'reasoning') {
        const rt = String(evt.text || '');
        streamedChars += rt.length;
        handlers.onReasoning?.(rt);
      } else if (evt.type === 'delta') {
        const dt = String(evt.text || '');
        streamedChars += dt.length;
        handlers.onDelta?.(dt);
      } else if (evt.type === 'usage' && evt.usage) {
        serverUsageSeen = true;
        handlers.onUsage?.(evt.usage as UsageSummary);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('yansi-cloud-usage', { detail: { summary: evt.usage } }));
        }
      } else if (evt.type === 'error') {
        terminal = true;
        handlers.onError?.(String(evt.message || '未知流式错误'));
      } else if (evt.type === 'done' && !terminal) {
        terminal = true;
        handlers.onDone?.();
      }
    } catch {
      // ignore partial line
    }
  };

  const consume = async (response: Response) => {
    if (!response.body) return;
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    try {
      while (!background || !terminal) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';
        lines.forEach(processLine);
      }
      buffer += decoder.decode();
      // A truncated relay packet is replayed on reattach.
      if (!background && buffer.trim()) processLine(buffer);
    } finally {
      await reader.cancel().catch(() => {});
    }
  };

  if (directResponse) {
    try {await consume(directResponse);} catch {
      if(!terminal&&!signal?.aborted)handlers.onError?.(`浏览器接收回答时连接断开，已接收 ${streamedChars} 字符。请检查网络后继续。\n接收回答 · client_stream`);
      return;
    }
  }
  if (background) {
    let delay = 400;
    while (!terminal && !signal?.aborted) {
      const previous = cursor;
      eventId = cursor;
      // Detach only the reader. The server retains the job and its event log.
      const readerController = new AbortController();
      const detach = () => readerController.abort();
      const foreground = () => { if (!document.hidden) detach(); };
      const restored = (event: PageTransitionEvent) => { if (event.persisted) detach(); };
      signal?.addEventListener('abort', detach, { once: true });
      document.addEventListener('visibilitychange', foreground);
      window.addEventListener('pageshow', restored);
      window.addEventListener('online', detach);
      try {
        const res = await fetch(`${jobPath}/events?after=${cursor}`, { signal: readerController.signal, cache: 'no-store', headers: accessHeaders(creds) });
        if (res.ok) {
          background.onStatus(res.headers.get('X-Yansi-Chat-Status') === 'running');
          await consume(res);
        } else if (res.status < 500 && res.status !== 429) {
          return reportHttpError(res);
        }
      } catch {
        if (signal?.aborted) return;
      } finally {
        signal?.removeEventListener('abort', detach);
        document.removeEventListener('visibilitychange', foreground);
        window.removeEventListener('pageshow', restored);
        window.removeEventListener('online', detach);
      }
      if (!terminal && readerController.signal.aborted) {
        delay = 400;
        continue;
      }
      if (!terminal) {
        if (cursor > previous) delay = 400;
        await waitToReconnect(delay, signal);
        delay = Math.min(delay * 2, 8000);
      }
    }
  }
  if (!terminal && !signal?.aborted) handlers.onError?.('回答连接提前结束，可保留已有内容并重试');

  if (!serverUsageSeen && !background?.resume && streamedChars > 0 && typeof window !== 'undefined') {
    const promptChars = payload.messages.reduce((sum, m) => sum + String(m.content || '').length, 0);
    window.dispatchEvent(
      new CustomEvent('yansi-cloud-usage', {
        detail: {
          fallback: {
            promptChars,
            completionChars: streamedChars,
            model: resolvedModel || payload.channel || 'chat',
          },
        },
      }),
    );
  }
}

function configuredModelOptions(overrides: ZhiyuanLocalOverrides, model: string | null | undefined, companion=false) {
  if (isSjtuModelEndpoint(overrides.baseUrl)) return {};
  const profile = model ? overrides.modelProfiles?.[model] : undefined;
  const levels = overrides.modelCatalog?.find(item=>item.id===model)?.reasoning_efforts;
  const protocol = companion && overrides.companionProtocol ? overrides.companionProtocol : profile?.thinkingProtocol;
  const effort = companion && overrides.companionProtocol ? overrides.companionEffort : profile?.effort;
  const sendEffort = effort && effort!=='auto' && effort!=='none' && EFFORTS.includes(effort) && (!levels?.length || levels.includes(effort));
  return {
    ...(overrides.contextWindowTokens ? { custom_context_window_tokens: overrides.contextWindowTokens } : {}),
    ...(profile && typeof profile.vision === 'boolean' ? { model_vision: profile.vision } : {}),
    ...(overrides.visionModel ? { vision_model: overrides.visionModel } : {}),
    ...(protocol==='openai' && effort
      ? sendEffort ? {thinking_protocol:'openai',thinking_enabled:true,reasoning_effort:effort} : {}
      : protocol && ['deepseek','qwen','openai'].includes(protocol)
      ? { thinking_protocol: protocol, thinking_enabled: true } : {}),
  };
}
