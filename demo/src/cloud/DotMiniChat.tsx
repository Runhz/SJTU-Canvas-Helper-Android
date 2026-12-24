import { CompanionCarousel } from './CompanionCarousel';
import { useLayoutEffect, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import {
  ArrowUp,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  Copy,
  GitFork,
  History,
  Pencil,
  RotateCw,
  Pause,
  Pin,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import {
  GENTLE_EASE,
  JELLY_BUTTON_TAP,
  JELLY_SEND_SPRING,
  JELLY_TAP,
  SOFT_SPRING,
} from '../motionPresets';
import { getChatModelConfig } from '../chatModelRouting';
import { loadZhiyuanOverrides, cloudApi, cloudChatHistory, streamCloudChat, type DotMemoryItem } from './cloudApi';
import {
  COMPANION_CONTEXT_OPTIONS,
  consumeDotPendingContext,
  dismissDotBriefing,
  emitDotPatrolState,
  emitDotReact,
  getActiveCustomModel,
  markDotDigestRead,
  refreshDotStatus,
  replaceDotHandoff,
  requestOpenForge, requestForgeSection,
  setCompanionContextTokens,
  setCompanionMascot,
  setCompanionMotion,
  useCloudStore,
} from './cloudStore';
import { COMPANION_MASCOTS, CompanionArtwork, getMascotMeta } from './CompanionMascots';
import { RichAnswer } from '../DeferredAnswer';
import { hapticSoft, hapticTap } from '../haptics';
import { forkConversation, listConversations, newConversation, saveConversation } from '../chatHistory';
import { pushCompanionTimeline } from './accountSync';
import { compactTitle } from '../chatSession';
import { copyText } from './clipboard';
import { createInitialTrace, type AgentToolTrace } from '../agent/types';
import { ChatAnalysis } from '../ChatAnalysis';
import type { ChatActivity } from '../chatActivity';
import { DotHandoffCard, HandoffQueueItem, importHandoffConversation } from './DotHandoffCard';
import type { DotHandoff } from './cloudApi';

interface DotChatMsg {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  tools?: string[];
  failedTools?: number[];
  toolOffsets?: number[];
  toolArguments?: (Record<string, unknown> | null)[];
  reasoning?: string;
  error?: string;
  createdAt: number;
  handoffRef?: {id:string;kind:'proposal'|'receipt'};
}

function HandoffMessage({ id, receipt, rows, scope, onOpen }: {
  id:string;receipt:boolean;rows:DotHandoff[];scope:string;onOpen:(id:string)=>void;
}) {
  const current=rows.find(row=>row.id===id);
  const [loaded,setLoaded]=useState<DotHandoff>();
  useEffect(()=>{
    if(current)return;
    let active=true;
    void cloudApi.getDotHandoff(id).then(row=>{if(active)setLoaded(row)}).catch(()=>{});
    return()=>{active=false};
  },[id,current]);
  const row=current??loaded;
  if(!row)return null;
  if(!receipt&&row.status!=='pending_confirm')return <small className="yansi-dot-inline-note">{row.title} · {row.status==='cancelled'?'暂不派发':'已确认派单'}</small>;
  return <DotHandoffCard row={row} scope={scope} onOpen={onOpen}/>;
}

function dotTrace(message: DotChatMsg, running?: string | null, args?: Record<string, unknown>) {
  const tools = (message.tools || []).map((summary, index): AgentToolTrace => ({
    id: `${message.id}-tool-${index}`, name: 'companion_tool', label: message.toolArguments ? summary : '工具调用',
    arguments: message.toolArguments?.[index] ?? undefined,
    authority: 'L1', route: 'mcp', status: message.failedTools?.includes(index) ? 'error' : 'done',
  }));
  const activity: ChatActivity[] = [];
  let end = 0;
  if (message.toolOffsets?.length) {
    for (const [index, tool] of tools.entries()) {
      const next = Math.min(message.reasoning?.length || 0, message.toolOffsets[index] ?? end);
      if (next > end) activity.push({ kind: 'reasoning', end: next });
      activity.push({ kind: 'tool', id: tool.id });
      end = next;
    }
  }
  if (running) tools.push({ id: `${message.id}-running`, name: 'companion_tool', label: running, arguments: args, authority: 'L1', status: 'running' });
  return { activity, trace: tools.length ? { ...createInitialTrace('general'), route: 'mcp' as const, done: !running && !message.error, tools } : undefined };
}

const DOT_STORAGE_PREFIX = 'yansi-dot-chat-v1:';

function loadDotHistory(scope: string): { id: string; messages: DotChatMsg[] } {
  try {
    const stored = JSON.parse(localStorage.getItem(`${DOT_STORAGE_PREFIX}${scope}`) || 'null');
    const raw = Array.isArray(stored) ? stored : stored?.messages;
    if (Array.isArray(raw)) {
      const messages = raw
        .filter((m): m is DotChatMsg => m && typeof m.id === 'string' && typeof m.content === 'string' && (m.role === 'user' || m.role === 'assistant'));
      const first = messages.find(message => message.role === 'user');
      const id = typeof stored?.id === 'string' ? stored.id : first ? `dot-chat-${first.id}` : '';
      return { id, messages };
    }
  } catch {
    // ignore storage errors
  }
  return { id: '', messages: [] };
}

/** 380x620 minimalist phone-sized Dot popup anchored under the top-right Lantern Traveller. */
export function DotMiniChat({
  open,
  portraitRef,
  scope,
  activePageLabel,
  courseId,
  docId,
  offlineReminderCount,
  injectedPrompt,
  onInjectedHandled,
  onClose,
  onPatrolStateChange, onBusyChange, onAction, action = '',
  onOpenConversation,
}: {
  open: boolean;
  portraitRef?: React.RefObject<HTMLSpanElement>;
  scope: string;
  activePageLabel: string;
  courseId?: string;
  docId?: string;
  offlineReminderCount: number;
  injectedPrompt?: { id: number; prompt: string } | null;
  onInjectedHandled?: () => void;
  onClose: () => void;
  onPatrolStateChange?: (running: boolean) => void;
  onBusyChange?: (busy: boolean) => void;
  action?: 'think' | 'search' | 'write' | 'cheer' | 'oops' | '';
  onAction?: (action: 'think' | 'search' | 'write' | 'cheer' | 'oops' | '') => void;
  onOpenConversation?: (id: string) => void;
}) {
  const cloud = useCloudStore();
  const owner = cloud.authStatus?.account?.tenant_id;
  const mainId = `dot-main:${owner || scope}`;
  const [initialHistory] = useState(() => loadDotHistory(scope));
  const [messages, setMessages] = useState(initialHistory.messages);
  const promptIndices = useMemo(() => {
    let latest = -1;
    return messages.map((message, index) => {
      if (message.role === 'user') latest = index;
      return latest;
    });
  }, [messages]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    onBusyChange?.(busy);
    return () => { if (busy) onBusyChange?.(false); };
  }, [busy, onBusyChange]);
  const [activeArgs,setActiveArgs] = useState<Record<string,unknown>>();
  const [activeToolLabel, setActiveToolLabel] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [actionError, setActionError] = useState('');
  const [approving, setApproving] = useState(false);
  const [cardsOpen,setCardsOpen]=useState<boolean>();
  const [recordsOpen,setRecordsOpen]=useState(false);
  const [recordTab,setRecordTab]=useState<'topics'|'tasks'>('topics');
  const [recordQuery,setRecordQuery]=useState('');
  const [taskFilter,setTaskFilter]=useState<'all'|'running'|'completed'>('all');
  const [olderTasks,setOlderTasks]=useState<DotHandoff[]>([]);
  const [taskOffset,setTaskOffset]=useState(35);
  const [allTasksLoaded,setAllTasksLoaded]=useState(false);
  const [visibleCount,setVisibleCount]=useState(60);
  const [hiddenActive,setHiddenActive]=useState<string[]>([]);
  const jumpTarget=useRef<string>();
  const followsLatest=useRef(true);
  const lastScrollTop=useRef(0);
  const [away,setAway]=useState(false);
  useEffect(() => {
    if (!open) {
      setCardsOpen(undefined);
      followsLatest.current=true;
      setAway(false);
    }
  },[open]);
  const reduced = useReducedMotion();
  const [mascotPickerOpen, setMascotPickerOpen] = useState(false);
  const [soulOpen, setSoulOpen] = useState(false);
  const [soulAddress, setSoulAddress] = useState('');
  const [soulVoice, setSoulVoice] = useState('');
  const [soulProactive, setSoulProactive] = useState('');
  const [soulSaving, setSoulSaving] = useState(false);
  const [soulStatusMsg, setSoulStatusMsg] = useState<string | null>(null);
  const [sendPulseKey, setSendPulseKey] = useState(0);
  const activeMascot = getMascotMeta(cloud.mascotId);
  const scrollRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const archivedMessages = useRef<DotChatMsg[]>([]);
  const historyRevision = useRef(0);
  const [hydrated,setHydrated]=useState('');
  const hydration = useRef('');
  const busyRef=useRef(false);
  busyRef.current=busy;

  useEffect(()=>{
    let active=true;
    const load=async ()=>{
      const prevId=hydration.current;
      const switched=Boolean(prevId&&prevId!==mainId);
      if(switched)abortRef.current?.abort();
      const local=await listConversations(scope);
      if(!active||busyRef.current&&!switched)return;
      const row=local.find(item=>item.id===mainId);
      if(row&&(prevId!==mainId||row.updatedAt>historyRevision.current)){
        const restored = row.messages.map((message,index)=>({
          id:message.id||`${row.id}-${index}`,role:message.role,content:message.content,createdAt:message.createdAt||row.createdAt+index,
          reasoning:message.reasoning,handoffRef:message.handoffRef,
          tools:message.trace?.tools.map(tool=>tool.name==='companion_tool' && tool.summary===tool.label ? '工具调用' : tool.label),
          toolArguments:message.trace?.tools.map(tool=>tool.arguments ?? null),
          failedTools:message.trace?.tools.flatMap((tool,i)=>tool.status==='error'?[i]:[]),
          toolOffsets: message.trace?.tools.map(tool => {
            const end=message.activity?.findIndex(step=>step.kind==='tool'&&step.id===tool.id)??-1;
            const reasoning=message.activity?.slice(0,Math.max(0,end)).reverse().find(step=>step.kind==='reasoning');
            return reasoning?.kind==='reasoning'?reasoning.end:0;
          }),
        }));
        historyRevision.current=row.updatedAt;
        archivedMessages.current=restored;
        setMessages(restored);
      }else if(!row&&switched){
        const fromLegacy=prevId===`dot-main:${scope}`&&initialHistory.messages.length&&!initialHistory.id.startsWith('dot-main:');
        archivedMessages.current=[];
        historyRevision.current=0;
        setMessages(fromLegacy?initialHistory.messages:[]);
      }
      hydration.current=mainId;
      setHydrated(mainId);
    };
    const changed=(event:Event)=>{
      const detail=(event as CustomEvent).detail;
      if(detail?.id===mainId&&detail?.fromCloud)void load().catch(()=>{});
    };
    void load().catch(()=>{if(active)setHydrated(mainId)});
    window.addEventListener('canvas-conversation-saved',changed);
    return()=>{active=false;window.removeEventListener('canvas-conversation-saved',changed)};
  },[mainId,scope,initialHistory]);

  useEffect(() => {
    if (hydrated===mainId&&messages.length && !messages[0].id.startsWith('tour-') && messages !== archivedMessages.current) {
      if (!busy) {
        const row = asConversation(messages);
        historyRevision.current=row.updatedAt;
        archivedMessages.current = messages;
        void saveConversation(row).then(()=>{
          if(owner&&cloud.online&&!cloud.authStatus?.account?.is_persistent)void pushCompanionTimeline(row,owner).catch(()=>{});
          try {localStorage.removeItem(`${DOT_STORAGE_PREFIX}${scope}`)} catch { /* Optional legacy cache. */ }
        }).catch(() => setActionError('涵鹿对话保存失败'));
      }
    }
  }, [scope, messages, busy, hydrated, mainId]);

  useLayoutEffect(() => {
    const node=scrollRef.current;
    if (!open || !node || recordsOpen) return;
    const pin = () => {
      if (!jumpTarget.current && followsLatest.current && messages.length) node.scrollTop=node.scrollHeight;
    };
    pin();
    if (typeof ResizeObserver === 'undefined') return;
    const observer=new ResizeObserver(pin);
    observer.observe(node);
    return () => observer.disconnect();
  },[open, recordsOpen, Boolean(messages.length)]);
  useLayoutEffect(() => {
    const node=scrollRef.current;
    if (!open || recordsOpen || !node || jumpTarget.current) return;
    if (!messages.length) node.scrollTop=0;
    else if (followsLatest.current) node.scrollTop=node.scrollHeight;
  },[open,recordsOpen,messages,activeToolLabel,busy]);

  useEffect(()=>{
    if(!open||!jumpTarget.current)return;
    const target=jumpTarget.current;
    const frame=requestAnimationFrame(()=>{
      [...(scrollRef.current?.querySelectorAll<HTMLElement>('[data-dot-message]')??[])].find(element=>element.dataset.dotMessage===target)?.scrollIntoView?.({block:'center'});
      jumpTarget.current=undefined;
    });
    return()=>cancelAnimationFrame(frame);
  },[open,visibleCount,recordsOpen,messages]);

  useEffect(()=>{
    if(hydrated!==mainId||!cloud.dotHandoffs.length)return;
    setMessages(previous=>{
      const refs=new Set(previous.map(message=>message.handoffRef?`${message.handoffRef.kind}:${message.handoffRef.id}`:''));
      const entries:DotChatMsg[]=[];
      for(const row of cloud.dotHandoffs){
        const kind=row.status==='pending_confirm'?'proposal':['completed','failed','stopped'].includes(row.status)?'receipt':null;
        if(!kind||refs.has(`${kind}:${row.id}`)||(kind==='proposal'&&busyRef.current))continue;
        entries.push({id:`${kind}-${row.id}`,role:'assistant',content:'',createdAt:kind==='receipt'?row.updated_at:row.created_at,
          handoffRef:{id:row.id,kind}});
      }
      return entries.length?[...previous,...entries].sort((a,b)=>a.createdAt-b.createdAt):previous;
    });
  },[cloud.dotHandoffs,hydrated,mainId,busy]);

  useEffect(()=>{
    const show=()=>{setMascotPickerOpen(false);setSoulOpen(false);setRecordsOpen(true)};
    window.addEventListener('yansi-dot-open-records',show);
    return()=>window.removeEventListener('yansi-dot-open-records',show);
  },[]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (document.querySelector('.modal-backdrop')) return;
      e.preventDefault();
      hapticSoft();
      if (mascotPickerOpen) { setMascotPickerOpen(false); return; }
      onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, mascotPickerOpen]);

  const dotStatus = cloud.dotStatus;
  const patrolEnabled = dotStatus?.config?.enabled !== false;
  const intervalMinutes = dotStatus?.config?.interval_minutes ?? 30;
  const unreadDigest = dotStatus?.latest_unread;
  const soulProfile = dotStatus?.soul;
  const coreMemories: DotMemoryItem[] = dotStatus?.core_memories ?? [];

  useEffect(() => {
    if (!soulProfile) return;
    setSoulAddress(soulProfile.user_address || '');
    setSoulVoice(soulProfile.voice_style || '');
    setSoulProactive(soulProfile.proactive_rules || '');
  }, [
    soulProfile?.user_address,
    soulProfile?.voice_style,
    soulProfile?.proactive_rules,
    soulProfile?.updated_at,
  ]);
  const briefingRank: Record<string, number> = { mistake: 0, announcement: 1, urgent: 2, memory: 3, discovery: 4 };
  const activeBriefings = (cloud.dotBriefings || [])
    .filter(b => !b.dismissed)
    .slice()
    .sort((a, b) => (briefingRank[a.kind] ?? 5) - (briefingRank[b.kind] ?? 5));

  useEffect(() => {
    if (!open || !injectedPrompt?.prompt) return;
    const text = injectedPrompt.prompt;
    onInjectedHandled?.();
    void sendMessage(text);
  }, [open, injectedPrompt?.id]);

  useEffect(() => {
    const onSeedDot = () => {
      setMessages(prev => {
        if (prev.length > 0) return prev;
        const now = Date.now();
        return [
          {
            id: `tour-dot-u-${now}`,
            role: 'user',
            content: '记住：我画实验图默认用 IEEE 双栏 300 DPI 配色；另外帮我盯着点近期实验 DDL。',
            createdAt: now,
          },
          {
            id: `tour-dot-a-${now + 1}`,
            role: 'assistant',
            content:
              '已为你记录出图偏好，并同步至主智能体「砚思」长期记忆。\n\n巡检发现《计算机网络》实验 2（Socket 编程）即将截止，点右上角 **「转交砚思」** 可直接带着上下文进行交前检查。',
            tools: ['memory_store · 写入长期偏好'],
            createdAt: now + 1,
          },
        ];
      });
    };
    window.addEventListener('yansi-tour-seed-dot', onSeedDot);
    return () => window.removeEventListener('yansi-tour-seed-dot', onSeedDot);
  }, []);

  if (import.meta.env.VITEST && !open) return null;

  function asConversation(rows: DotChatMsg[]) {
    const first = rows.find(message => message.role === 'user');
    const title = compactTitle(first?.content || '');
    return {
      ...newConversation(scope, title, { mode: 'agent', args: { cloudArchetype: 'companion' } }),
      id: mainId,
      title: '涵鹿主对话',
      source: 'companion',
      ...(owner?{ownerId:owner}:{}),
      createdAt: first?.createdAt || Date.now(),
      updatedAt: Math.max(Date.now(),historyRevision.current+1),
      messages: rows.map(message => ({
        role: message.role,
        content: message.content,
        id:message.id,createdAt:message.createdAt,
        ...(message.handoffRef?{handoffRef:message.handoffRef}:{}),
        ...(message.reasoning ? { reasoning: message.reasoning } : {}),
        ...dotTrace(message),
      })),
      interrupted: Boolean(rows[rows.length - 1]?.error),
    };
  }

  async function forkMessage(index: number) {
    try {
      const fork = await forkConversation(asConversation(messages), index);
      onOpenConversation?.(fork.id);
      onClose();
    } catch {
      setActionError('创建分支对话失败，请重试');
    }
  }

  async function sendMessage(textRaw: string, history = messages, draftHandoff = false) {
    const prompt = textRaw.trim();
    if (!prompt || busy || abortRef.current) return;
    hapticTap();
    setSendPulseKey(k => k + 1);
    setDraft('');
    setEditingId(null);
    setActionError('');

    const userMsg: DotChatMsg = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: prompt,
      createdAt: Date.now(),
    };
    const asstId = `a-${Date.now() + 1}`;
    const placeholder: DotChatMsg = {
      id: asstId,
      role: 'assistant',
      content: '',
      tools: [],
      createdAt: Date.now(),
    };
    const available = [...history.filter(m => m.role === 'user' || m.content.trim()), userMsg];
    const historyForApi = cloudChatHistory(available, false);
    const anchor = available.length > historyForApi.length ? available[available.length - historyForApi.length] : undefined;
    followsLatest.current=true;
    setAway(false);
    setRecordsOpen(false);
    setCardsOpen(false);
    setMessages([...history, userMsg, placeholder]);
    setBusy(true);
    onAction?.('think');

    if (!cloud.online && import.meta.env.VITE_YANSI_VISITOR_SESSIONS !== '1') {
      const localReply =
        offlineReminderCount > 0
          ? `当前处于本地演示模式，我正帮你留意 ${offlineReminderCount} 条未读待办。如需深入推演、查源码或出图，可直接点右上角「转交砚思」。`
          : `我在旁陪你看「${activePageLabel}」。连接云端后即可随时交代要记住或定期关注的事项，复杂任务可点右上角「转交砚思」。`;
      setMessages(prev =>
        prev.map(m => (m.id === asstId ? { ...m, content: localReply } : m)),
      );
      setBusy(false);
      onAction?.('cheer');
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    const toolArguments: (Record<string, unknown> | null)[] = [];
    const toolsCollected: string[] = [];
    const failedTools: number[] = [];
    const toolOffsets: number[] = [];
    let memoryUpdated = false;
    let full = '';
    let reasoning = '';
    let errText = '';
    let pendingPaint: ReturnType<typeof setTimeout> | undefined;
    const paint = () => {
      pendingPaint = undefined;
      const snapshot = {content: full, reasoning};
      setMessages(prev => prev.map(m => m.id === asstId ? {...m, ...snapshot} : m));
    };
    const queuePaint = () => {
      if (pendingPaint === undefined) pendingPaint = setTimeout(paint, 40);
    };
    let isPatrolTurn = false;

    const pendingDot = consumeDotPendingContext();
    const wbContext = pendingDot
      ? `${pendingDot.title}\n${pendingDot.body}\n\n用户当前浏览页面：${activePageLabel}`
      : `用户当前浏览页面：${activePageLabel}`;

    try {
      const customConfig = loadZhiyuanOverrides('custom');
      const selectedModel = customConfig?.companionModel;
      const selectedConfig = selectedModel ? getChatModelConfig({source:'custom',model:selectedModel}) : undefined;
      if (selectedModel && (!selectedConfig || selectedConfig.baseUrl !== customConfig?.baseUrl)) throw Error('自定义模型配置已变更，请重新选择');
      await streamCloudChat(
        {
          messages: historyForApi,
          archetype: 'companion',
          channel: cloud.channel,
          model: selectedModel || getActiveCustomModel(),
          context_limit_tokens: cloud.companionContextTokens,
          pack_id: 'standard-general',
          workbench_context: wbContext,
          ...(courseId ? { course_id: courseId } : {}),
          ...(docId ? { doc_id: docId } : {}),
          use_rag: cloud.useRag,
          auto_mcp: true,
          ...(draftHandoff ? { companion_handoff: true } : {}),
          ...(owner ? { companion_conversation_id: mainId, companion_anchor_id: anchor?.id } : {}),
        },
        {
          onToolStatus: evt => {
            onAction?.(evt.status === 'running' ? 'search' : 'think');
            if (evt.tool === 'companion_patrol' && evt.status === 'running' && !isPatrolTurn) {
              isPatrolTurn = true;
              onPatrolStateChange?.(true);
              emitDotPatrolState(true);
            }
            if (evt.status === 'running' && evt.label) {
              setActiveArgs(evt.arguments);
              setActiveToolLabel(String(evt.label));
            } else if (evt.status === 'done') {
              setActiveToolLabel(prev => (prev === evt.label ? null : prev));
            }
          },
          onHandoffProposal: proposal => {
            replaceDotHandoff(proposal);
            setMessages(previous=>previous.map(message=>message.id===asstId
              ?{...message,handoffRef:{id:proposal.id,kind:'proposal'}}:message));
          },
          onTool: evt => {
            if (evt.ok !== false && (evt.tool_name === 'memory_manage' || evt.server_id === 'dot')) memoryUpdated = true;
            if (evt.tool_name || evt.tool || evt.summary) {
              if (evt.ok === false) failedTools.push(toolsCollected.length);
              toolsCollected.push(evt.tool_name || evt.tool || '工具调用');
              toolArguments.push(evt.arguments ?? null);
              setActiveToolLabel(null);
              toolOffsets.push(reasoning.length);
              setMessages(prev =>
                prev.map(m => (m.id === asstId ? { ...m, tools: [...toolsCollected], toolArguments:[...toolArguments], failedTools: [...failedTools], toolOffsets: [...toolOffsets] } : m)),
              );
            }
          },
          onReasoning: text => {
            onAction?.('think');
            reasoning = (reasoning + text).slice(0, 16_000);
            queuePaint();
          },
          onDelta: chunk => { onAction?.('write'); full += chunk; queuePaint(); },
          onArtifact: md => { full += md; queuePaint(); },
          onError: msg => {
            errText = msg;
          },
        },
        controller.signal,
        selectedConfig,
      );
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        errText = err instanceof Error ? err.message : '连接涵鹿服务失败';
      }
    } finally {
      if (pendingPaint !== undefined) {
        clearTimeout(pendingPaint);
        paint();
      }
      if (controller.signal.aborted) errText = '已停止回复';
      else if (!full.trim() && !errText) errText = '模型没有返回最终回答';
      if (errText) {
        setMessages(prev => prev.map(m => m.id === asstId ? { ...m, error: errText } : m));
      }
      abortRef.current = null;
      onAction?.(controller.signal.aborted ? '' : errText ? 'oops' : 'cheer');
      setBusy(false);
      setActiveToolLabel(null);
      if (isPatrolTurn) {
        onPatrolStateChange?.(false);
        emitDotPatrolState(false);
      }
    }

    if (cloud.online) {
      void refreshDotStatus();
      if (memoryUpdated && !controller.signal.aborted) emitDotReact('memory_saved', '涵鹿已更新记录');
    }
  }

  async function handleApproveAsyncTask(report: NonNullable<typeof unreadDigest>) {
    if (approving || !cloud.online) return;
    hapticTap();
    setApproving(true);
    const taskPrompt =
      report.approval_action?.prompt || report.forge_handoff_prompt;
    try {
      if (taskPrompt) await sendMessage(taskPrompt, messages, true);
    } finally {
      setApproving(false);
    }
  }

  async function handleSaveSoul(e: React.FormEvent) {
    e.preventDefault();
    if (!cloud.online || soulSaving) return;
    hapticTap();
    setSoulSaving(true);
    setSoulStatusMsg(null);
    try {
      await cloudApi.updateDotSoul({
        user_address: soulAddress.trim(),
        voice_style: soulVoice.trim(),
        proactive_rules: soulProactive.trim(),
      });
      await refreshDotStatus();
      setSoulStatusMsg('Soul 设定已生效');
      emitDotReact('memory_saved', 'Soul 设定已更新');
    } catch (err) {
      setSoulStatusMsg(err instanceof Error ? err.message : '保存失败');
    } finally {
      setSoulSaving(false);
    }
  }

  async function handleTogglePinMemory(item: DotMemoryItem) {
    if (!cloud.online) return;
    hapticTap();
    try {
      await cloudApi.pinDotMemory(item.id, !item.pinned);
      await refreshDotStatus();
      emitDotReact('memory_saved', item.pinned ? '已取消置顶' : '已置顶为核心记忆');
    } catch {
      /* ignore transient error */
    }
  }

  function handleHandoffToYansi(customPrompt?: string) {
    hapticTap();
    const lastUser = [...messages].reverse().find(m => m.role === 'user')?.content;
    const goal = customPrompt?.trim() || draft.trim() || lastUser;
    if (goal) void sendMessage(goal, messages, true);
    else setActionError('先写下要交给砚思的任务，再点击转交。');
  }

  const activeHandoff=cloud.dotHandoffs.find(row=>!hiddenActive.includes(row.id)&&
    (['pending_confirm','queued','running'].includes(row.status)||!row.read));
  const firstVisible=Math.max(0,messages.length-visibleCount);
  const recordTasks=[...new Map([...olderTasks,...cloud.dotHandoffs].map(row=>[row.id,row])).values()]
    .sort((a,b)=>b.created_at-a.created_at)
    .filter(row=>taskFilter==='all'||(taskFilter==='completed'?row.status==='completed':['queued','running'].includes(row.status)));
  const openHandoff=(id:string)=>{onOpenConversation?.(id);onClose()};
  function goToMessage(id:string){
    const index=messages.findIndex(row=>row.id===id);
    if(index<0)return;
    jumpTarget.current=id;
    followsLatest.current=false;
    setCardsOpen(false);
    setAway(true);
    setVisibleCount(count=>Math.max(count,messages.length-index));
    setRecordsOpen(false);
    requestAnimationFrame(()=>{
      const node=[...(scrollRef.current?.querySelectorAll<HTMLElement>('[data-dot-message]')??[])].find(element=>element.dataset.dotMessage===id);
      node?.scrollIntoView?.({block:'center'});
    });
  }
  async function moreTasks(){
    try{
      const page=await cloudApi.listDotHandoffs(taskOffset);
      setOlderTasks(old=>[...old,...page.handoffs]);setTaskOffset(taskOffset+page.handoffs.length);
      setAllTasksLoaded(page.handoffs.length<35);
    }catch{setActionError('派单历史暂时无法读取')}
  }

  const status = action === 'search' ? activeToolLabel || '正在查找资料'
    : action === 'think' ? '正在思考…' : action === 'write' ? '正在整理回答…'
    : action === 'cheer' ? '回答完成' : action === 'oops' ? '回复未完成'
    : busy ? '正在准备…'
    : cloud.online ? patrolEnabled ? `${intervalMinutes}分巡检` : '巡检暂停' : '学研助理';
  const reports=(dotStatus?.digests ?? []).filter(item=>item.id!==unreadDigest?.id);
  const reportCount=reports.length+Number(Boolean(unreadDigest));
  const singleReport=reportCount===1 && !activeBriefings.length;
  const showCards=cardsOpen ?? messages.length===0;
  const popupContent = (
    <>
      <header className="yansi-dot-popup-head companion-heading">
        <button type="button" className="companion-profile"
          aria-label={`切换伴学形象，当前为${activeMascot.name}`} title="伴学形象与动画"
          aria-expanded={mascotPickerOpen}
          onClick={()=>{
            hapticTap();
            setRecordsOpen(false); setSoulOpen(false); setMascotPickerOpen(v=>!v);
          }}>
          <span className="companion-portrait" aria-hidden="true" ref={portraitRef} />
          <span className="companion-title">{activeMascot.name}<ChevronDown size={12}/></span>
          <span role="status" className="companion-state" title={status}>
            <i className={`yansi-dot-live-dot ${cloud.online && patrolEnabled ? '' : 'paused'}`} aria-hidden="true" />
            <span>{status}</span>
          </span>
        </button>
        <div className="yansi-dot-head-right">
          <m.button
            type="button"
            className="icon-button" aria-expanded={soulOpen}
            aria-label="涵鹿 Soul 与记忆设置"
            title="编辑涵鹿 Soul 人设、称呼、上下文与置顶记忆"
            whileTap={JELLY_TAP}
            onClick={() => {
              hapticTap();
              setMascotPickerOpen(false);
              setRecordsOpen(false);
              setSoulStatusMsg(null);
              setSoulOpen(v => !v);
            }}
          >
            <SlidersHorizontal size={15} />
          </m.button>
          <m.button
            type="button"
            className="yansi-dot-topbar-handoff yansi-jelly-btn"
            aria-label="转交砚思处理"
            title="根据当前讨论起草砚思派单提案"
            disabled={busy}
            whileHover={{ y: -1, scale: 1.03 }}
            whileTap={JELLY_TAP}
            onClick={() => handleHandoffToYansi()}
          >
            <span>转交砚思</span>
            <ArrowUpRight size={13} className="yansi-handoff-arrow" />
          </m.button>
            <m.button
              type="button"
              className="icon-button yansi-jelly-btn"
              aria-label="涵鹿记录"
              title="搜索历史话题与派单"
              aria-expanded={recordsOpen}
              whileTap={JELLY_TAP}
              onClick={() => {
                hapticTap();
                setMascotPickerOpen(false);
                setSoulOpen(false);
                setRecordsOpen(value=>!value);
              }}
            >
              <History size={14} />
            </m.button>
          <m.button
            type="button"
            className="icon-button yansi-jelly-btn"
            aria-label={`收起${activeMascot.name}浮窗`}
            title="收起"
            whileTap={JELLY_TAP}
            onClick={() => {
              hapticSoft();
              onClose();
            }}
          >
            <X size={16} />
          </m.button>
        </div>
      </header>

      <AnimatePresence initial={false}>
        {mascotPickerOpen && (
          <m.div
            key="mascot-picker-drawer"
            className="yansi-mascot-drawer"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18, ease: GENTLE_EASE }}
          >
            <div className="yansi-mascot-drawer-head">
              <span>
                <Sparkles size={12} /> 伴学形象
              </span>
              <button
                type="button"
                className="yansi-dot-mini-btn"
                onClick={() => {
                  hapticTap();
                  setCompanionMotion(!cloud.mascotMotion);
                }}
              >
                {cloud.mascotMotion ? <Pause size={11} /> : <Play size={11} />}
                <span>{cloud.mascotMotion ? '暂停动画' : '开启动画'}</span>
              </button>
            </div>
            <div className="yansi-mascot-strip">
              {COMPANION_MASCOTS.map(item => {
                const selected = item.id === cloud.mascotId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    className={`yansi-mascot-option ${selected ? 'selected' : ''}`}
                    title={item.tagline}
                    onClick={() => {
                      hapticTap();
                      setCompanionMascot(item.id);
                      setMascotPickerOpen(false);
                      emitDotReact('memory_saved', `已切换为${item.name}`);
                    }}
                  >
                    <CompanionArtwork mascotId={item.id} size={34} compact />
                    <strong>{item.name}</strong>
                    <small>{item.vibe}</small>
                  </button>
                );
              })}
            </div>
          </m.div>
        )}
      </AnimatePresence>

      <AnimatePresence initial={false}>
        {soulOpen && (
          <m.div
            key="soul-editor-drawer"
            className="yansi-soul-drawer"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.18, ease: GENTLE_EASE }}
          >
            <div className="yansi-mascot-drawer-head">
              <span>
                <SlidersHorizontal size={12} /> 涵鹿 Soul 与核心记忆
              </span>
              {soulStatusMsg && <small className="yansi-soul-status">{soulStatusMsg}</small>}
            </div>

            <form className="yansi-soul-form" onSubmit={handleSaveSoul}>
              <label className="yansi-soul-row">
                <span>称呼</span>
                <input
                  type="text"
                  value={soulAddress}
                  maxLength={40}
                  placeholder="例：同学 / 老师 / 你的昵称"
                  onChange={e => setSoulAddress(e.target.value)}
                />
              </label>
              <label className="yansi-soul-row is-multiline">
                <span>风格</span>
                <textarea
                  rows={2}
                  value={soulVoice}
                  maxLength={160}
                  placeholder="例：简洁自然、先说重点再展开、低打扰"
                  onChange={e => setSoulVoice(e.target.value)}
                />
              </label>
              <label className="yansi-soul-row is-multiline">
                <span>边界</span>
                <textarea
                  rows={2}
                  value={soulProactive}
                  maxLength={240}
                  placeholder="例：仅主动提醒重要 DDL、课程动态与到期错题；免打扰时段保持静默"
                  onChange={e => setSoulProactive(e.target.value)}
                />
              </label>
              <div className="yansi-soul-actions">
                <span className="yansi-soul-hint">在对话中也可直接调整称呼、风格或遗忘记忆</span>
                <button
                  type="submit"
                  className="yansi-dot-mini-btn accent"
                  disabled={!cloud.online || soulSaving}
                >
                  {soulSaving ? '保存中…' : '保存 Soul'}
                </button>
              </div>
            </form>

            <div className="yansi-soul-ctx-block">
              <span className="yansi-soul-ctx-label">上下文</span>
              <div className="yansi-soul-ctx-pills" role="group" aria-label="涵鹿上下文窗口档位">
                {COMPANION_CONTEXT_OPTIONS.map(opt => {
                  const active = cloud.companionContextTokens === opt;
                  const kLabel = `${Math.round(opt / 1024)}k`;
                  return (
                    <button
                      key={opt}
                      type="button"
                      className={`yansi-soul-ctx-pill ${active ? 'is-active' : ''}`}
                      onClick={() => {
                        hapticTap();
                        setCompanionContextTokens(opt);
                        setSoulStatusMsg(`涵鹿上下文已设为 ${kLabel}`);
                      }}
                    >
                      {kLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            {coreMemories.length > 0 && (
              <div className="yansi-soul-core-block">
                <div className="yansi-soul-core-head">
                  <span>跨体共享核心记忆 ({coreMemories.length})</span>
                </div>
                <div className="yansi-soul-core-list">
                  {coreMemories.slice(0, 6).map(item => (
                    <div
                      key={item.id}
                      className={`yansi-soul-pin-chip ${item.pinned ? 'is-pinned' : ''}`}
                      title={item.content}
                    >
                      <span className="yansi-soul-pin-text">{item.content}</span>
                      <button
                        type="button"
                        className="yansi-soul-pin-toggle"
                        aria-label={item.pinned ? '取消置顶记忆' : '置顶核心记忆'}
                        onClick={() => handleTogglePinMemory(item)}
                      >
                        <Pin size={11} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </m.div>
        )}
      </AnimatePresence>

      {activeHandoff && <div className="yansi-dot-active-handoff" aria-label="活跃派单">
        <span>{activeHandoff.phase} · {activeHandoff.title}</span>
        <button type="button" onClick={()=>{
          if(activeHandoff.conversation_id)void importHandoffConversation(scope,activeHandoff.id,activeHandoff).then(id=>{
            if(!activeHandoff.read)void cloudApi.readDotHandoff(activeHandoff.id).then(replaceDotHandoff).catch(()=>{});
            openHandoff(id);
          }).catch(e=>setActionError(String(e)));
          else {
            const msg=messages.find(item=>item.handoffRef?.id===activeHandoff.id);
            if(msg)goToMessage(msg.id);
          }
        }}>查看 ↗</button>
        <button type="button" onClick={()=>{
          if(activeHandoff.read)setHiddenActive(old=>[...old,activeHandoff.id]);
          else void cloudApi.readDotHandoff(activeHandoff.id).then(replaceDotHandoff).catch(e=>setActionError(String(e)));
        }}>{activeHandoff.read?'收起':'已知晓'}</button>
      </div>}
      {!recordsOpen && !soulOpen && !mascotPickerOpen && (reportCount>0 || activeBriefings.length>0) &&
        <section className="companion-inbox" aria-label="涵鹿动态">
          <button className="companion-inbox-toggle" type="button" aria-expanded={showCards}
            onClick={()=>setCardsOpen(!showCards)}>
            <Sparkles size={14} />
            <strong>{singleReport ? "巡检报告" : "动态"}</strong>
            {!singleReport && reportCount>0 && <span>巡检报告 {reportCount}</span>}
            {activeBriefings.length>0 && <span>提醒 {activeBriefings.length}</span>}
            {unreadDigest && <i aria-label="有未读报告" />}
            <ChevronDown size={14}/>
          </button>
          <div className="companion-card-grid" data-visible={showCards} aria-hidden={!showCards}>
          <CompanionCarousel>
            {(unreadDigest ? [unreadDigest,...reports] : reports).map(item=>(
              <article key={item.id} className="companion-report" aria-label={item.title}>
                <header>
                  <strong>{item.title}</strong>
                  <time dateTime={new Date(item.created_at).toISOString()}>
                    {new Date(item.created_at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false})}
                  </time>
                </header>
                {item.summary.split(/\n+|(?<=。)\s*(?=[^。？！：]{2,16}：)/u).filter(Boolean).map((part,i)=>{
                  const label=part.match(/^([^：。]{2,16})：(.+)$/u);
                  return <p key={i}>{label ? <><b>{label[1]}</b>{label[2]}</> : part}</p>;
                })}
                {item.artifacts_summary && <small>{item.artifacts_summary}</small>}
                {(!item.read || item.task_id) && (
              <div className="yansi-dot-digest-btns">
                {item.trigger === 'yansi_task_done' ? (
                  <button
                    type="button"
                    className="yansi-dot-mini-btn accent"
                    onClick={() => {
                      if(!item.read) void markDotDigestRead(item.id);
                      requestOpenForge('');
                      if (item.task_id) {
                        const taskId = item.task_id;
                        requestForgeSection(taskId);
                      }
                      onClose();
                    }}
                  >
                    去砚思验收 ↗
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      className="yansi-dot-mini-btn accent"
                      disabled={approving}
                      onClick={() => void handleApproveAsyncTask(item)}
                    >
                      {approving ? '起草中…' : '起草砚思派单'}
                    </button>
                    <button
                      type="button"
                      className="yansi-dot-mini-btn"
                      disabled={busy}
                      onClick={() => {
                        if(!item.read) void markDotDigestRead(item.id);
                        void sendMessage(`请展开说说这条巡检发现：\n${item.highlights?.join('\n')}`);
                      }}
                    >
                      聊一聊
                    </button>
                  </>
                )}
                {!item.read && <button
                  type="button"
                  className="yansi-dot-mini-btn ghost"
                  onClick={() => void markDotDigestRead(item.id)}
                >
                  知道了
                </button>}
              </div>
                )}
              </article>
            ))}
          {activeBriefings.map(item => (
                <div key={item.id} className={`yansi-dot-briefing-card is-${item.kind}`}>
                  <div className="yansi-dot-briefing-top">
                    <span className={`yansi-dot-briefing-tag ${item.kind === 'mistake' || item.kind === 'urgent' ? 'is-amber' : 'is-calm'}`}>
                      {item.badge || (item.kind === 'mistake' ? '错题到期' : '教学动态')}
                    </span>
                    <strong>{item.title}</strong>
                  </div>
                  <p>{item.summary}</p>
                  <div className="yansi-dot-briefing-actions">
                    {item.kind === 'mistake' ? (
                      <button
                        type="button"
                        className="yansi-dot-briefing-cta"
                        onClick={() => {
                          hapticTap();
                          window.dispatchEvent(new CustomEvent('yansi-open-course-mistakes', { detail: { courseId: 'net' } }));
                          onClose();
                        }}
                      >
                        去复习错题
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="yansi-dot-briefing-cta"
                        onClick={() => {
                          hapticTap();
                          handleHandoffToYansi(item.forge_handoff_prompt || item.suggested_prompt);
                        }}
                      >
                        问砚思解读 ↗
                      </button>
                    )}
                    <button
                      type="button"
                      className="yansi-dot-briefing-dismiss"
                      onClick={() => void dismissDotBriefing(item.id).catch(()=>setActionError('忽略提醒失败，请重试'))}
                    >
                      忽略
                    </button>
                  </div>
                </div>
              ))}
          </CompanionCarousel>
          </div>
        </section>}
      <div className="yansi-dot-popup-body" ref={scrollRef} onScroll={event=>{
        if(recordsOpen||jumpTarget.current)return;
        const node=event.currentTarget;
        // A shrinking viewport may report a scroll before ResizeObserver pins it.
        const nearEnd=node.scrollHeight-node.clientHeight-node.scrollTop<24;
        if (nearEnd || node.scrollTop < lastScrollTop.current) followsLatest.current=nearEnd;
        lastScrollTop.current=node.scrollTop;
        setAway(!followsLatest.current);
      }}>
        {recordsOpen ? <section className="yansi-dot-records" aria-label="涵鹿记录面板">
          <div className="assistant-history-groups">
            <button className="yansi-dot-mini-btn" type="button" aria-pressed={recordTab==='topics'} onClick={()=>setRecordTab('topics')}>话题时间线</button>
            <button className="yansi-dot-mini-btn" type="button" aria-pressed={recordTab==='tasks'} onClick={()=>setRecordTab('tasks')}>全部派单历史</button>
          </div>
          {recordTab==='topics' ? <>
            <label className="search-field"><input aria-label="搜索涵鹿历史" placeholder="搜索历史话题" value={recordQuery} onChange={e=>setRecordQuery(e.target.value)}/></label>
            {messages.slice().reverse().filter(row=>row.role==='user'&&row.content.toLocaleLowerCase().includes(recordQuery.toLocaleLowerCase())).map(row=>
              <button className="yansi-dot-record-row" type="button" key={row.id} onClick={()=>goToMessage(row.id)}>
                <strong>{compactTitle(row.content)}</strong><small>{new Date(row.createdAt).toLocaleDateString()}</small>
              </button>)}
          </>:<>
            <div className="assistant-history-groups">
              {([['all','全部'],['running','运行中'],['completed','已交付']] as const).map(([id,title])=>
                <button className="yansi-dot-mini-btn" key={id} type="button" aria-pressed={taskFilter===id} onClick={()=>setTaskFilter(id)}>{title}</button>)}
            </div>
            {recordTasks.map(row=><HandoffQueueItem row={row} key={row.id} scope={scope} onOpen={openHandoff}/>)}
            {!allTasksLoaded&&cloud.dotHandoffs.length>=35&&<button className="yansi-dot-mini-btn" type="button" onClick={()=>void moreTasks()}>加载更早派单</button>}
          </>}
        </section> : <>
        {firstVisible>0&&<button type="button" className="yansi-dot-mini-btn" onClick={()=>setVisibleCount(count=>count+60)}>加载更早消息</button>}
        {messages.length === 0 ? (
          <div className="yansi-dot-empty">
            <div className="yansi-dot-starters">
              <m.button
                type="button"
                className="yansi-jelly-btn"
                whileHover={{ y: -1.5, scale: 1.025 }}
                whileTap={JELLY_TAP}
                onClick={() => void sendMessage('帮我汇总一下近期待办优先级和后台新动态')}
              >
                汇总近期待办与新动态
              </m.button>
              <m.button
                type="button"
                className="yansi-jelly-btn"
                whileHover={{ y: -1.5, scale: 1.025 }}
                whileTap={JELLY_TAP}
                onClick={() => void sendMessage('以后每隔 30 分钟定期关注 LoRA 实验进度')}
              >
                每隔 30 分钟关注 LoRA 动态
              </m.button>
              <m.button
                type="button"
                className="yansi-jelly-btn"
                whileHover={{ y: -1.5, scale: 1.025 }}
                whileTap={JELLY_TAP}
                onClick={() => void sendMessage('记住：我的论文图表默认采用高对比灰度风')}
              >
                记住我的出图偏好
              </m.button>
            </div>
          </div>
        ) : (
          messages.slice(firstVisible).map((msg, relativeIndex) => {
            const index=firstVisible+relativeIndex;
            const isUser = msg.role === 'user';
            const editing = editingId === msg.id;
            const runningTool = !isUser && busy && msg.id === messages.at(-1)?.id ? activeToolLabel : null;
            const promptIndex = promptIndices[index];
            return (
              <m.div
                key={msg.id}
                data-dot-message={msg.id}
                initial={
                  isUser
                    ? { opacity: 0, y: 12, scaleX: 0.86, scaleY: 1.12 }
                    : { opacity: 0, y: 8, scale: 0.97 }
                }
                animate={isUser ? { opacity: 1, y: 0, scaleX: 1, scaleY: 1 } : { opacity: 1, y: 0, scale: 1 }}
                transition={isUser ? JELLY_SEND_SPRING : SOFT_SPRING}
                style={isUser ? { transformOrigin: 'bottom right' } : undefined}
                className={`yansi-dot-msg ${msg.role} yansi-motion-dot-msg`}
              >
                {!isUser && <ChatAnalysis text={msg.reasoning || ''} active={busy && index === messages.length - 1 && !msg.handoffRef && !msg.error} hasBody={Boolean(msg.content.trim())} {...dotTrace(msg, runningTool, activeArgs)} />}
                {(isUser || msg.content) && <div className={`yansi-dot-msg-bubble ${msg.role === 'assistant' ? 'yansi-dot-rich' : ''}`}>
                  {editing ? (
                    <div className="yansi-dot-message-edit">
                      <textarea aria-label="编辑涵鹿消息" value={editingText} onChange={e => setEditingText(e.target.value)} autoFocus />
                      <button type="button" onClick={() => setEditingId(null)}>取消</button>
                      <button type="button" disabled={!editingText.trim()} onClick={() => void sendMessage(editingText, messages.slice(0, index))}>重新发送</button>
                    </div>
                  ) : msg.role === 'assistant' ? (
                    <RichAnswer text={msg.content} />
                  ) : (
                    msg.content
                  )}
                </div>}
                {msg.handoffRef&&<HandoffMessage id={msg.handoffRef.id} receipt={msg.handoffRef.kind==='receipt'}
                  rows={cloud.dotHandoffs} scope={scope} onOpen={openHandoff}/>}
                {isUser && !editing && (
                  <div className="yansi-dot-message-actions">
                    <button
                      type="button"
                      aria-label="编辑并重发涵鹿消息"
                      title="编辑并重发"
                      disabled={busy}
                      onClick={() => {
                        setEditingId(msg.id);
                        setEditingText(msg.content);
                      }}
                    >
                      <Pencil size={13} />
                    </button>
                  </div>
                )}
                {msg.error && <div className="yansi-dot-message-error" role="status">{msg.error}</div>}
                {!msg.handoffRef && !isUser && (!busy || index < messages.length - 1) && (
                  <div className="yansi-dot-message-actions" role="toolbar" aria-label="涵鹿回答操作">
                    <button type="button" aria-label="复制涵鹿回答" title="复制回答" disabled={!msg.content} onClick={() => void copyText(msg.content)}><Copy size={13} /></button>
                    <button type="button" aria-label={msg.error ? '重试涵鹿回答' : '重新生成涵鹿回答'} title={msg.error ? '重试' : '重新生成'} disabled={busy || promptIndex < 0} onClick={() => void sendMessage(messages[promptIndex].content, messages.slice(0, promptIndex))}><RotateCw size={13} /></button>
                    <button type="button" aria-label="从此处分支涵鹿对话" title="从此处分支，在助手中打开" disabled={busy} onClick={() => void forkMessage(index)}><GitFork size={13} /></button>
                  </div>
                )}
              </m.div>
            );
          })
        )}
        </>}
      </div>

      <footer className="yansi-dot-popup-foot">
        {away && !recordsOpen && messages.length>0 && <button type="button" className="companion-latest"
          onClick={()=>{
            jumpTarget.current=undefined;
            followsLatest.current=true;
            setAway(false);
            const node=scrollRef.current;
            if(node) node.scrollTop=node.scrollHeight;
          }}><ChevronDown size={14}/>回到最新消息</button>}
        {actionError && <div className="yansi-dot-message-error" role="alert">{actionError}</div>}
        <form
          className="yansi-dot-compose-row"
          onSubmit={e => {
            e.preventDefault();
            void sendMessage(draft);
          }}
        >
          <textarea
            rows={1}
            aria-label={`向${activeMascot.name}发消息`}
            placeholder="随口问问，或交代记住什么…"
            value={draft}
            onChange={e => setDraft(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                void sendMessage(draft);
              }
            }}
          />
          {busy ? (
            <m.button
              type="button"
              className="yansi-dot-send-btn yansi-jelly-btn"
              aria-label="停止回复"
              whileHover={{ scale: 1.07 }}
              whileTap={JELLY_BUTTON_TAP}
              onClick={() => {
                abortRef.current?.abort();
              }}
            >
              <Square size={12} />
            </m.button>
          ) : (
            <m.button
              type="submit"
              className="yansi-dot-send-btn yansi-jelly-btn"
              aria-label={`发送给${activeMascot.name}`}
              disabled={!draft.trim()}
              whileHover={draft.trim() ? { scale: 1.08 } : undefined}
              whileTap={draft.trim() ? JELLY_BUTTON_TAP : undefined}
            >
              <m.span
                key={`dot-send-${sendPulseKey}`}
                style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                initial={sendPulseKey > 0 ? { scaleX: 0.78, scaleY: 1.22, y: 2 } : false}
                animate={{ scaleX: 1, scaleY: 1, y: 0 }}
                transition={JELLY_SEND_SPRING}
              >
                <ArrowUp size={15} />
              </m.span>
            </m.button>
          )}
        </form>
      </footer>
    </>
  );

  if (import.meta.env.VITEST) {
    return (
      <section
        data-tour="companion-popup"
        className="yansi-dot-popup yansi-motion-dot-popup"
        role="dialog"
        aria-label={`砚思 · ${activeMascot.name}私人助理浮窗`}
      >
        {popupContent}
      </section>
    );
  }

  return (
    <AnimatePresence>
      {open && (
        <m.section
          key="yansi-dot-popup"
          data-tour="companion-popup"
          className="yansi-dot-popup yansi-motion-dot-popup"
          role="dialog"
          aria-label={`砚思 · ${activeMascot.name}私人助理浮窗`}
          initial={reduced ? false : { opacity: 0, y: -12, scale: .92 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: reduced ? 0 : -7, scale: reduced ? 1 : .975,
            transition: { duration: reduced ? 0 : .15, ease: 'easeIn' } }}
          transition={reduced ? { duration: 0 } : {
            opacity: { duration: .14 },
            y: { duration: .29, ease: GENTLE_EASE },
            scale: { type: 'spring', stiffness: 440, damping: 23, mass: .82, restDelta: .0006 },
          }}
        >
          {popupContent}
        </m.section>
      )}
    </AnimatePresence>
  );
}
