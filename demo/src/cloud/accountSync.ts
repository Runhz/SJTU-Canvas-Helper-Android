import {
  conversationDeleted,
  conversationStreaming,
  deleteConversation,
  listConversations,
  savedPayload,
  saveConversation,
  type Conversation,
} from '../chatHistory';
import { applyTraceEvent, createInitialTrace, type AgentTraceState } from '../agent/types';
import { restoreChatActivity } from '../chatActivity';
import { chatMessageIdentity } from '../chatHistory';
import { cloudApi } from './cloudApi';
import { compactChatText, artifactIndex } from './historyText';
import { deleteWorkspaceRecord, listWorkspaceRecords, writeWorkspaceRecord } from '../workspaceStore';

const MAX_CLOUD_BYTES = 2_500_000;
const encoder = new TextEncoder();
let pushTimer: ReturnType<typeof setTimeout> | null = null;
let listenersBound = false;

function compactPayload(payload: Conversation['payload']) {
  const { mode, args } = savedPayload(payload);
  const fields = ['agentPack', 'cloudArchetype', 'courseId', 'docId', 'fileId', 'fileName', 'positionLabel',
    'resourceId', 'workspaceCourseName', 'positionMs', 'title', 'readMode', 'contextLabel', 'agentLoop', 'learningSkill', 'subtitleScope', 'localDocs'];
  return { mode, args: Object.fromEntries(fields.filter(key => args[key] !== undefined).map(key => [key, args[key]])) };
}

function compactTrace(trace?: AgentTraceState) {
  if (!trace) return {};
  const toolEvents = (Array.isArray(trace.tools) ? trace.tools : []).filter(tool => tool.status !== 'running').slice(-48).map(tool => ({
    id: tool.id.slice(0, 120),
    name: tool.name.slice(0, 100),
    label: tool.label.slice(0, 80),
    authority: tool.authority,
    ok: tool.status === 'done',
    durationMs: tool.durationMs,
    summary: tool.summary?.slice(0, 200),
  }));
  const citations = (Array.isArray(trace.citations) ? trace.citations : []).slice(0, 8).map(({ title, source }) => ({
    title: title.slice(0, 180), source: source.slice(0, 180),
  }));
  return {
    ...(toolEvents.length ? { toolEvents } : {}),
    ...(citations?.length ? { citations } : {}),
  };
}

function restoreTrace(message: Record<string, unknown>, payload: Conversation['payload']) {
  const toolEvents = Array.isArray(message.toolEvents) ? message.toolEvents.slice(-48) : [];
  const citations = Array.isArray(message.citations) ? message.citations.slice(0, 8) : [];
  if (!toolEvents.length && !citations.length) return {};
  let trace = createInitialTrace(payload.args.agentPack === 'campus-teaching' ? 'campus-teaching' : 'general');
  for (const tool of toolEvents) {
    if (tool && typeof tool.id === 'string' && typeof tool.label === 'string') {
      trace = applyTraceEvent(trace, { ...tool, type: 'tool_done', route: 'mcp', artifacts: undefined });
    }
  }
  if (citations.length) trace = applyTraceEvent(trace, { type: 'citations', citations });
  return { trace: applyTraceEvent(trace, { type: 'done' }) };
}

function compactConversation(conv: Conversation, timeline?: {offset:number; rows:Conversation['messages']}): Record<string, unknown> {
  let start = Math.max(0, conv.messages.length - 120);
  if (timeline) start=timeline.offset;
  else if (conv.messages[start]?.role === 'assistant') start += 1;
  const messages = (timeline?.rows??conv.messages.slice(start)).map(m => ({
    role: m.role,
    content: compactChatText(String(m.content || ''), 24_000),
    ...chatMessageIdentity(m),
    ...(typeof m.reasoning === 'string' && m.reasoning ? { reasoning: m.reasoning.slice(0, 64_000) } : {}),
    ...(typeof m.reasoningMs === 'number' ? { reasoningMs: m.reasoningMs } : {}),
    ...(m.activity?.length ? { activity: restoreChatActivity(m.activity, Math.min(m.reasoning?.length || 0, 64_000)) } : {}),
    ...compactTrace(m.trace),
  }));
  let bytes = 0, keepFrom = messages.length;
  for (let i = timeline?-1:messages.length - 1; i >= 0; i--) {
    bytes += encoder.encode(JSON.stringify(messages[i])).length + 2;
    if (messages[i].role !== 'user') continue;
    if (bytes > 210_000 && keepFrom < messages.length) {
      messages.splice(0, keepFrom);
      start += keepFrom;
      break;
    }
    keepFrom = i;
  }
  // Keep whole turns and the initial request when older turns fall outside sync.
  let pinned = 0;
  if (!timeline && start > 0 && conv.messages[0]?.role === 'user') {
    while (messages.length > 118) {
      messages.shift();
      start++;
      while (messages[0]?.role === 'assistant') { messages.shift(); start++; }
    }
    const first = conv.messages[0];
    const refs = artifactIndex(conv.messages.slice(0, start).map(m => m.content).join('\n'));
    messages.unshift({role: first.role, content: compactChatText(first.content, 4000), ...chatMessageIdentity(first)});
    pinned = 1;
    if (refs && conv.messages[1]?.role === 'assistant' && start > 1) {
      messages.splice(1, 0, {role:'assistant', content:compactChatText(conv.messages[1].content, 3000)+'\n历史成果索引（部分对话已省略）\n'+refs, ...chatMessageIdentity(conv.messages[1])});
      pinned++;
    }
  }
  return {
    id: conv.id,
    scope: conv.scope,
    source: conv.source,
    title: conv.title.slice(0, 120),
    payload: compactPayload(conv.payload),
    createdAt: conv.createdAt,
    updatedAt: conv.updatedAt,
    draft: (conv.draft || '').slice(0, 2000),
    readMode: conv.readMode === 'full' ? 'full' : 'relevant',
    interrupted: Boolean(conv.interrupted),
    ...(conv.handoff ? { handoff: conv.handoff } : {}),
    ...(timeline ? { companionPage:{offset:timeline.offset,total:conv.messages.length} } : {}),
    messages,
    turns: conv.turns?.filter(turn => turn.messageIndex >= start || (pinned && turn.messageIndex === 0)).map(turn => ({
      ...turn, messageIndex: turn.messageIndex === 0 ? 0 : turn.messageIndex - start + pinned, payload: compactPayload(turn.payload),
    })),
    ...(Array.isArray(conv.followUps) ? { followUps: conv.followUps.slice(0, 6) } : {}),
    ...(typeof conv.pinned === 'string' ? { pinned: conv.pinned } : {}),
  };
}

export async function pushCompanionTimeline(conversation:Conversation,tenantId:string):Promise<void>{
  const messages=conversation.messages;
  let offset=0;
  while(offset<messages.length){
    let end=Math.min(offset+80,messages.length);
    let page=compactConversation(conversation,{offset,rows:messages.slice(offset,end)});
    while(end>offset+1&&encoder.encode(JSON.stringify(page)).length>230_000){
      end=offset+Math.ceil((end-offset)/2);
      page=compactConversation(conversation,{offset,rows:messages.slice(offset,end)});
    }
    await cloudApi.pushAccountConversations([page],[],tenantId);
    offset=end;
  }
}

export function compactConversationsForCloud(list: Conversation[]): Array<Record<string, unknown>> {
  const ordered = [...list].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).slice(0, 80);
  const packed: Array<Record<string, unknown>> = [];
  let runningBytes = 32;
  for (const conv of ordered) {
    const item = compactConversation(conv);
    const size = encoder.encode(JSON.stringify(item)).length + 2;
    if (runningBytes + size > MAX_CLOUD_BYTES) continue;
    packed.push(item);
    runningBytes += size;
  }
  return packed;
}

export async function pushConversationsToCloud(scope = 'demo', tenantId = ''): Promise<void> {
  const local = await listConversations(scope);
  const stableCompanion=(row:Conversation)=>row.source==='companion'&&row.id.startsWith('dot-main:');
  const compacted = compactConversationsForCloud(local.filter(row => !conversationStreaming(scope, row.id)&&!stableCompanion(row)));
  const deletions = tenantId ? (await listWorkspaceRecords(tenantId, 'cloudConversationDeletion')).slice(0, 500) : [];
  const batches: Array<typeof compacted> = [[]];
  let batchBytes = 0;
  for (const item of compacted) {
    const size = encoder.encode(JSON.stringify(item)).length + 2;
    if (batchBytes + size > 420_000) {
      batches.push([]);
      batchBytes = 0;
    }
    batches[batches.length - 1].push(item);
    batchBytes += size;
  }
  for (const [index, batch] of batches.entries()) {
    await cloudApi.pushAccountConversations(batch, index ? [] : deletions.map(row => row.id), tenantId);
  }
  const main=local.find(row=>stableCompanion(row)&&row.id===`dot-main:${tenantId||scope}`);
  if(main&&tenantId)await pushCompanionTimeline(main,tenantId);
  await Promise.all(deletions.map(row => deleteWorkspaceRecord(tenantId, 'cloudConversationDeletion', row.id)));
}

export async function pullAndMergeAccountSync(
  scope = 'demo',
  onPreferences?: (prefs: Record<string, unknown>) => void,
  tenantId = '',
): Promise<{ mergedFromCloud: number; pushedToCloud: number }> {
  const syncRes = await cloudApi.fetchAccountSync();
  if (tenantId && syncRes.account?.tenant_id !== tenantId) return { mergedFromCloud: 0, pushedToCloud: 0 };
  if (syncRes.preferences && onPreferences) {
    onPreferences(syncRes.preferences);
  }

  const localList = await listConversations(scope);
  const localById = new Map(localList.map(c => [c.id, c]));
  const remoteDeleted = new Set(Array.isArray(syncRes.deleted_ids) ? syncRes.deleted_ids : []);
  for (const id of remoteDeleted) {
    if (localById.has(id)) await deleteConversation(scope, id, true);
    localById.delete(id);
  }
  const remoteList = Array.isArray(syncRes.conversations) ? syncRes.conversations : [];
  let mergedFromCloud = 0;

  for (const raw of remoteList) {
    if (!raw || typeof raw !== 'object') continue;
    const obj = raw as Record<string, unknown>;
    const id = typeof obj.id === 'string' ? obj.id : '';
    const title = typeof obj.title === 'string' ? obj.title : '新对话';
    const messages = Array.isArray(obj.messages) ? obj.messages : null;
    if (!id || !messages || remoteDeleted.has(id) || conversationDeleted(scope, id) || conversationStreaming(scope, id)) continue;

    const remoteUpdated = Number(obj.updatedAt || 0);
    const existing = localById.get(id);
    if (existing && (existing.backgroundJobId || existing.updatedAt >= remoteUpdated)) continue;

    const candidate = obj.payload as Partial<Conversation['payload']> | undefined;
    const payloadObj: Conversation['payload'] =
      candidate && ['agent', 'file', 'materials'].includes(candidate.mode || '') && candidate.args && typeof candidate.args === 'object'
        ? { mode: candidate.mode!, args: candidate.args }
        : { mode: 'agent', args: {} };
    const normalized: Conversation = {
      id,
      scope,
      source: typeof obj.source === 'string' ? obj.source : 'cloud-sync',
      title,
      payload: payloadObj,
      draft: typeof obj.draft === 'string' ? obj.draft : '',
      readMode: obj.readMode === 'full' ? 'full' : 'relevant',
      interrupted: obj.interrupted === true,
      ...(tenantId && (obj.source==='handoff'||id.startsWith('dot-main:')) ? {ownerId:tenantId} : {}),
      ...(obj.handoff && typeof obj.handoff === 'object' ? { handoff:obj.handoff as Conversation['handoff'] } : {}),
      createdAt: Number(obj.createdAt || remoteUpdated || Date.now()),
      updatedAt: remoteUpdated || Date.now(),
      ...(existing?.modelSelection ? { modelSelection: existing.modelSelection } : {}),
      messages: messages
        .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object' && (m.role === 'user' || m.role === 'assistant')))
        .map(m => ({
          role: m.role === 'assistant' ? 'assistant' : 'user',
          content: String(m.content || ''),
          ...chatMessageIdentity(m),
          ...(typeof m.reasoning === 'string' ? { reasoning: m.reasoning } : {}),
          ...(typeof m.reasoningMs === 'number' ? { reasoningMs: m.reasoningMs } : {}),
          ...(Array.isArray(m.activity) ? { activity: restoreChatActivity(m.activity, typeof m.reasoning === 'string' ? m.reasoning.length : 0) } : {}),
          ...(m.trace&&typeof m.trace==='object'?{trace:m.trace as NonNullable<Conversation['messages'][number]['trace']>}:restoreTrace(m, payloadObj)),
        })),
      ...(Array.isArray(obj.followUps) ? { followUps: obj.followUps.filter((q): q is string => typeof q === 'string') } : {}),
      ...(typeof obj.pinned === 'string' ? { pinned: obj.pinned } : {}),
      ...(Array.isArray(obj.turns) ? { turns: obj.turns as Conversation['turns'] } : {}),
    };
    await saveConversation(normalized, { fromCloud: true });
    localById.set(id, normalized);
    mergedFromCloud += 1;
  }

  let pushedToCloud = 0;
  const remoteTimes = new Map(remoteList.filter(r => r && typeof r.id === 'string').map(r => [r.id, Number(r.updatedAt || 0)]));
  const newerLocal = localList.filter(row =>
    !remoteDeleted.has(row.id) && !row.backgroundJobId && !conversationStreaming(scope, row.id) &&
    row.updatedAt > (remoteTimes.get(row.id) ?? -1),
  );
  const pendingDeletes = tenantId ? await listWorkspaceRecords(tenantId, 'cloudConversationDeletion') : [];
  if ((newerLocal.length || pendingDeletes.length) && (syncRes.account?.is_persistent || syncRes.account?.tenant_id)) {
    try {
      await pushConversationsToCloud(scope, tenantId);
      pushedToCloud = newerLocal.length;
    } catch {
      // ignore transient network errors
    }
  }

  if (mergedFromCloud > 0 && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('yansi-account-synced', { detail: { mergedFromCloud } }));
  }
  return { mergedFromCloud, pushedToCloud };
}

export function scheduleAccountConversationPush(scope: string, accountId: () => string): void {
  const tenantId = accountId();
  if (!tenantId || import.meta.env.VITEST) return;
  if (pushTimer) clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    pushTimer = null;
    if (tenantId !== accountId()) return;
    void pushConversationsToCloud(scope, tenantId).catch(() => {});
  }, 2500);
}

export function initAccountSyncListeners(accountId: () => string): void {
  if (listenersBound || typeof window === 'undefined' || import.meta.env.VITEST) return;
  listenersBound = true;
  const onChange = (ev: Event) => {
    const detail = (ev as CustomEvent<{ scope?: string; id?: string; streaming?: boolean; fromCloud?: boolean }>).detail;
    if (detail?.streaming || detail?.fromCloud) return;
    const scope = detail?.scope || 'demo';
    if (scope === `web:real:${accountId()}`) {
      const tenantId = accountId();
      if (tenantId && ev.type === 'canvas-conversation-deleted' && detail?.id) {
        void writeWorkspaceRecord(tenantId, 'cloudConversationDeletion', detail.id, true)
          .then(() => { if (tenantId === accountId()) scheduleAccountConversationPush(scope, accountId); })
          .catch(() => {});
      } else {
        scheduleAccountConversationPush(scope, accountId);
      }
    }
  };
  window.addEventListener('canvas-conversation-saved', onChange);
  window.addEventListener('canvas-conversation-deleted', onChange);
}
