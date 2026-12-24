import { lazy, Suspense, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import * as m from 'motion/react-m';
import './workspaceNativeMotion.css';
import {
  BookOpen,
  Check,
  CircleHelp,
  Edit3,
  History,
  Menu,
  MessageCircle,
  NotebookPen,
  Pin,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { CARD_TAP, GENTLE_EASE, JELLY_TAP } from './motionPresets';
import { Modal } from './Modal';
import { importHandoffConversation } from './cloud/DotHandoffCard';
const CloudResearchStudio = lazy(() =>
  import('./cloud/CloudResearchStudio').then(module => ({ default: module.CloudResearchStudio })),
);
const ForgeWorkspace = lazy(() =>
  import('./cloud/ForgeWorkspace').then(module => ({ default: module.ForgeWorkspace })),
);
import {
  consumePendingForgeHandoff, takeForgeSection,
  refreshDotStatus,
  selectForgePreset,
  selectForgeTask,
  setCloudArchetype,
  syncDotAssignments,
  useCloudStore,
  type StudioTab,
} from './cloud/cloudStore';
import { deleteConversation, lastAssistantConversation, listConversations, rememberAssistantConversation, saveConversation, type AiPayload, type Conversation } from './chatHistory';
import { cancelDeckJob, listActiveDeckJobs, subscribeDeckJobs } from './deckStudyEngine';
import { StudyNotes } from './StudyNotes';
import { runningConversations, stopChat, chatJob, forgetChat, latestRunningChat, patchChat, subscribeChat } from './chatSession';
import { buildSmartTitle, isGenericTitle } from './chatNaming';
import { AiChat } from './AiChat';
import { BrandIcon } from './BrandIcon';
import { registerBackHandler } from './backStack';
import { hapticSoft, hapticTap } from './haptics';
import { NOTE_OPEN_EVENT, clearPendingNote, takePendingNote } from './noteNavigation';
import * as runtime from './runtime';
import type { Assignment, Course } from './domain';

function formatShortHistoryDate(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  if (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  ) {
    return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  }
  if (date.getFullYear() === now.getFullYear()) {
    return `${date.getMonth() + 1}/${date.getDate()}`;
  }
  return `${date.getFullYear()}/${date.getMonth() + 1}/${date.getDate()}`;
}

function makeFreshPayload(): AiPayload {
  return {
    mode: 'agent',
    args: {
      newChat: true,
      agentLoop: true,
      agentPack: 'campus-teaching',
      intentId: `assistant-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    },
  };
}

function loadPinnedIds(scope: string): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(`yansi-pinned-chats-v1:${scope}`) || '[]');
    return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

function savePinnedIds(scope: string, ids: string[]) {
  try {
    localStorage.setItem(`yansi-pinned-chats-v1:${scope}`, JSON.stringify(ids));
  } catch {
    // ignore storage errors
  }
}

import { requestOpenConversation, pendingConversationId, clearPendingConversation } from './openConversation';
export { requestOpenConversation } from './openConversation';

export function AssistantHome({
  scope,
  onOpen,
  notebook,
  courses = [],
  assignments = [],
  modelName,
  onConfigureModel,
  onOpenModePacks,
  onTime,
  onPlayback,
}: {
  scope: string;
  onOpen: (title: string, payload?: AiPayload) => void;
  notebook?: ReactNode;
  courses?: readonly Course[];
  assignments?: readonly Assignment[];
  modelName?: string;
  onConfigureModel?: () => void;
  onOpenModePacks?: () => void;
  onTime?: (href: string, payload?: AiPayload) => void;
  onPlayback?: (payload: AiPayload, positionMs: number, play: boolean) => void;
}) {
  const cloud = useCloudStore();
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<Conversation[]>([]);
  const [tasksOpen,setTasksOpen]=useState(false);
  const [section, setSection] = useState<'chats' | 'notes' | 'notebook' | 'forge'>('chats');
  const [focusedNoteId, setFocusedNoteId] = useState<string>();
  const [studioOpen, setStudioOpen] = useState(false);
  const [studioTab, setStudioTab] = useState<StudioTab>('capabilities');
  const [injectedRequest, setInjectedRequest] = useState<{ id: number; prompt: string } | null>(null);
  const [query, setQuery] = useState('');
  const [historyGroup,setHistoryGroup]=useState<'all'|'forge'|'handoff'|'companion'>('all');
  const [error, setError] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerSettleMode, setDrawerSettleMode] = useState<'open' | 'close' | null>(null);
  const drawerSettleTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(drawerSettleTimer.current), []);
  const [pinnedIds, setPinnedIds] = useState<string[]>(() => loadPinnedIds(scope));
  const [editingId, setEditingId] = useState('');
  const [editingTitle, setEditingTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState('');
  const [activeChat, setActiveChat] = useState<{ title: string; payload: AiPayload }>(() => {
    const running = latestRunningChat(scope)?.row;
    if (running) return {title:running.title,payload:{...running.payload,args:{...running.payload.args,conversationId:running.id}}};
    const remembered = lastAssistantConversation(scope);
    if (remembered) return { title: '学习助手', payload: { mode: 'agent', args: { conversationId: remembered } } };
    return {title:'学习助手',payload:makeFreshPayload()};
  });
  const [drawerDragOffset, setDrawerDragOffset] = useState<number | null>(null);
  const startupHandoff = useRef(lastAssistantConversation(scope));
  const cloudOwner = cloud.authStatus?.account?.tenant_id;

  useEffect(() => {
    const id = startupHandoff.current;
    if (!cloud.online || !cloudOwner || !id?.startsWith('yansi-handoff-')) return;
    let active = true;
    void importHandoffConversation(scope,id.slice('yansi-'.length)).then(conversationId => {
      if (!active || lastAssistantConversation(scope) !== id) return;
      startupHandoff.current = null;
      requestOpenConversation(conversationId);
    }).catch(()=>{});
    return ()=>{active=false};
  },[cloud.online,cloudOwner,scope]);

  const lastSyncedCtxKeyRef = useRef<string>('');
  const assignmentsSyncKey = useMemo(
    () => assignments.map(a => `${a.id}:${a.submission}:${a.dueAt}`).join('|'),
    [assignments],
  );

  useEffect(() => {
    if (runtime.NATIVE || !cloud.online || !assignments.length) return;
    if (lastSyncedCtxKeyRef.current === assignmentsSyncKey) return;
    lastSyncedCtxKeyRef.current = assignmentsSyncKey;
    const courseMap = new Map(courses.map(c => [c.id, c.name]));
    void syncDotAssignments(
      assignments.map(a => ({
        id: a.id,
        title: a.title,
        dueAt: a.dueAt,
        submission: a.submission,
        course: courseMap.get(a.courseId) || '课程作业',
      })),
    );
  }, [cloud.online, assignmentsSyncKey, assignments, courses]);

  useEffect(() => {
    const applyHandoff = (detail: { id: number; prompt: string; packId?: string }) => {
      if (detail.packId) {
        const matched = cloud.packs.find(p => p.id === detail.packId);
        if (matched) selectForgePreset(matched);
      }
      setCloudArchetype('forge');
      setSection('chats');
      setDrawerOpen(false);
      setInjectedRequest({ id: detail.id, prompt: detail.prompt });
    };
    const pending = consumePendingForgeHandoff();
    if (pending?.prompt) applyHandoff(pending);
    const onOpen = (ev: Event) => {
      const detail = (ev as CustomEvent<{ id: number; prompt: string; packId?: string }>).detail;
      if (!detail?.prompt) return;
      consumePendingForgeHandoff();
      applyHandoff(detail);
    };
    window.addEventListener('yansi-open-forge', onOpen);
    const onOpenSection = (ev?: Event) => {
      const detail = takeForgeSection() ?? (ev as CustomEvent<{ taskId?: string }> | undefined)?.detail;
      if (!detail) return;
      if (detail?.taskId) selectForgeTask(detail.taskId);
      setCloudArchetype('forge');
      setSection('forge');
      setDrawerOpen(false);
    };
    window.addEventListener('yansi-open-forge-section', onOpenSection);
    onOpenSection();
    return () => {
      window.removeEventListener('yansi-open-forge', onOpen);
      window.removeEventListener('yansi-open-forge-section', onOpenSection);
    };
  }, [cloud.packs]);

  useEffect(() => {
    const showNote = (id: string) => {
      clearPendingNote();
      setFocusedNoteId(id);
      setSection('notes');
      setDrawerOpen(false);
    };
    const pending = takePendingNote();
    if (pending) showNote(pending);
    const openNote = (event: Event) => {
      const id = (event as CustomEvent<{ id?: string }>).detail?.id;
      if (id) showNote(id);
    };
    window.addEventListener(NOTE_OPEN_EVENT, openNote);
    return () => window.removeEventListener(NOTE_OPEN_EVENT, openNote);
  }, []);

  useEffect(() => {
    let alive = true;
    const openConvById = (conversationId: string) => {
      if (!conversationId) return;
      clearPendingConversation();
      void listConversations(scope)
        .then(list => {
          if (!alive) return;
          const job = chatJob(conversationId);
          const matched = job?.row.scope === scope ? job.row : list.find(r => r.id === conversationId);
          if (matched) {
            setActiveChat({
              title: displayTitle(matched),
              payload: {
                ...matched.payload,
                args: { ...matched.payload.args, conversationId: matched.id },
              },
            });
          }
          setConfirmDeleteId('');
          setEditingId('');
          setSection('chats');
          setDrawerOpen(false);
        })
        .catch(() => {
          if (!alive) return;
          setSection('chats');
          setDrawerOpen(false);
        });
    };
    if (pendingConversationId) {
      openConvById(pendingConversationId);
    }
    const onOpenConv = (ev: Event) => {
      const cid = (ev as CustomEvent<{ conversationId?: string }>).detail?.conversationId;
      if (cid) openConvById(cid);
    };
    window.addEventListener('yansi-open-conversation', onOpenConv);
    return () => {
      alive = false;
      window.removeEventListener('yansi-open-conversation', onOpenConv);
    };
  }, [scope]);
  const swipeStart = useRef<{
    x: number;
    y: number;
    wasOpen: boolean;
    axis: 'h' | 'v' | null;
    lastDx: number;
  } | null>(null);

  const embeddedWorkspace = Boolean(onTime || onConfigureModel);

  useEffect(() => {
    setPinnedIds(loadPinnedIds(scope));
    setEditingId('');
    setConfirmDeleteId('');
  }, [scope]);

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = (immediate = false) => {
      clearTimeout(timer);
      timer = setTimeout(
        () =>
          void listConversations(scope)
            .then(data => {
              if (active) {
                setRows(data);
                setLoading(false);
              }
            })
            .catch(() => {
              if (active) {
                setError('历史暂时无法读取');
                setLoading(false);
              }
            }),
        immediate ? 0 : 320,
      );
    };
    read(true);
    const onSub = () => read(false);
    const off = subscribeChat(onSub);
    window.addEventListener('canvas-library-changed', onSub);
    window.addEventListener('canvas-chat-updated', onSub);
    return () => {
      active = false;
      clearTimeout(timer);
      off();
      window.removeEventListener('canvas-library-changed', onSub);
      window.removeEventListener('canvas-chat-updated', onSub);
    };
  }, [scope]);

  useEffect(() => {
    return registerBackHandler(35, () => {
      if (drawerOpen) {
        setDrawerOpen(false);
        return true;
      }
      if (section !== 'chats') {
        setSection('chats');
        return true;
      }
      return false;
    });
  }, [drawerOpen, section]);

  function displayTitle(row: Conversation) {
    if (isGenericTitle(row.title)) {
      const firstQuestion = row.messages.find(m => m.role === 'user')?.content || '';
      const firstAnswer = row.messages.find(m => m.role === 'assistant')?.content || '';
      if (firstQuestion) {
        return buildSmartTitle({
          question: firstQuestion,
          answer: firstAnswer,
          payload: row.payload,
          currentTitle: row.title,
        });
      }
    }
    return row.title;
  }

  function startNewChat() {
    hapticTap();
    rememberAssistantConversation(scope);
    setSection('chats');
    setDrawerOpen(false);
    setConfirmDeleteId('');
    setEditingId('');
    setActiveChat({
      title: '学习助手',
      payload: makeFreshPayload(),
    });
  }

  function resume(row: Conversation) {
    hapticTap();
    if(row.source==='companion'&&row.id.startsWith('dot-main:')){
      setDrawerOpen(false);
      window.dispatchEvent(new Event('yansi-dot-open-records'));
      return;
    }
    const nextTitle = displayTitle(row);
    const nextPayload: AiPayload = {
      ...row.payload,
      args: { ...row.payload.args, conversationId: row.id },
    };
    setConfirmDeleteId('');
    setEditingId('');
    if (embeddedWorkspace) {
      setActiveChat({ title: nextTitle, payload: nextPayload });
      setSection('chats');
      setDrawerOpen(false);
    } else {
      onOpen(nextTitle, nextPayload);
    }
  }

  function togglePinChat(id: string) {
    hapticTap();
    const next = pinnedIds.includes(id)
      ? pinnedIds.filter(v => v !== id)
      : [id, ...pinnedIds];
    setPinnedIds(next);
    savePinnedIds(scope, next);
  }

  async function commitRename(row: Conversation) {
    const trimmed = editingTitle.trim().slice(0, 60);
    setEditingId('');
    if (!trimmed || trimmed === row.title) return;
    try {
      const current = chatJob(row.id);
      const next = { ...(current?.row.scope === scope ? current.row : row), title: trimmed };
      patchChat(next);
      await saveConversation(next, {streaming:Boolean(current?.busy)});
      setRows(old => old.map(item => (item.id === row.id ? next : item)));
      if (activeChat.payload.args.conversationId === row.id) {
        setActiveChat(old => ({ ...old, title: trimmed }));
      }
    } catch {
      setError('重命名失败，请重试');
    }
  }

  async function removeConversation(row: Conversation) {
    if (confirmDeleteId !== row.id) {
      hapticTap();
      setConfirmDeleteId(row.id);
      return;
    }
    hapticTap();
    try {
      forgetChat(row.id);
      await deleteConversation(scope, row.id);
      setRows(old => old.filter(item => item.id !== row.id));
      setConfirmDeleteId('');
      if (activeChat.payload.args.conversationId === row.id) {
        startNewChat();
      }
    } catch {
      setError('删除失败，请重试');
    }
  }

  const visible = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    const filtered = rows.filter(row => !['handoff','companion'].includes(row.source) && (historyGroup==='all'||(historyGroup==='forge'
      ? !['handoff','companion'].includes(row.source) : row.source===historyGroup)) &&
      `${row.title}\n${row.messages.map(m => m.content).join('\n')}`
        .toLocaleLowerCase()
        .includes(q),
    );
    const pinnedSet = new Set(pinnedIds);
    return [...filtered].sort((a, b) => {
      const ap = pinnedSet.has(a.id) ? 1 : 0;
      const bp = pinnedSet.has(b.id) ? 1 : 0;
      if (ap !== bp) return bp - ap;
      return b.updatedAt - a.updatedAt;
    });
  }, [rows, query, pinnedIds, historyGroup]);

  const activeConversationId =
    typeof activeChat.payload.args.conversationId === 'string'
      ? activeChat.payload.args.conversationId
      : '';

  return (
    <section
      className={runtime.NATIVE ? `assistant-workspace ${drawerOpen ? 'drawer-open' : ''} ${drawerDragOffset !== null && drawerSettleMode === null ? (drawerDragOffset > 0 ? 'is-dragging-drawer is-dragging-open' : 'is-dragging-drawer is-dragging-close') : drawerSettleMode !== null ? `drawer-settling drawer-settling-${drawerSettleMode}` : ''}` : `assistant-workspace ${drawerOpen ? 'drawer-open' : ''} ${drawerDragOffset !== null ? (drawerDragOffset > 0 ? 'is-dragging-drawer is-dragging-open' : 'is-dragging-drawer is-dragging-close') : ''}`}
      style={drawerDragOffset !== null ? (runtime.NATIVE ? ({ '--drawer-drag-x': `${drawerDragOffset}px`, '--drawer-settle-from': `${(drawerOpen || drawerSettleMode === 'open' ? -0.04 : -1.06) * 300 + drawerDragOffset}px` } as CSSProperties) : ({ '--drawer-drag-x': `${drawerDragOffset}px` } as CSSProperties)) : undefined}
      onTouchStart={e => {
        if (runtime.NATIVE) {
          window.clearTimeout(drawerSettleTimer.current);
          setDrawerSettleMode(null);
        }
        if (e.touches.length !== 1) return;
        const touch = e.touches[0];
        const target = e.target as HTMLElement | null;
        if (
          !drawerOpen &&
          target?.closest(
            'input,textarea,pre,code,.rich-table-wrap,.interactive-artifact,.agent-context-pills,.ai-preset-strip,.followup-chips-list,.workspace-split-handle,[data-no-drawer-swipe]',
          )
        ) {
          return;
        }
        swipeStart.current = {
          x: touch.clientX,
          y: touch.clientY,
          wasOpen: drawerOpen,
          axis: null,
          lastDx: 0,
        };
      }}
      onTouchMove={e => {
        const start = swipeStart.current;
        if (!start || e.touches.length !== 1) return;
        const touch = e.touches[0];
        const dx = touch.clientX - start.x;
        const dy = touch.clientY - start.y;
        start.lastDx = dx;
        if (!start.axis) {
          if (Math.hypot(dx, dy) < 10) return;
          start.axis = Math.abs(dy) >= Math.abs(dx) * 0.85 ? 'v' : 'h';
        }
        if (start.axis !== 'h') return;
        if (!start.wasOpen && dx > 8) {
          setDrawerDragOffset(Math.min(320, dx));
        } else if (start.wasOpen && dx < -8) {
          setDrawerDragOffset(Math.max(-320, dx));
        } else {
          setDrawerDragOffset(null);
        }
      }}
      onTouchEnd={e => {
        const start = swipeStart.current;
        swipeStart.current = null;
        if (!runtime.NATIVE) {
          setDrawerDragOffset(null);
          if (!start) return;
          const touch = e.changedTouches[0];
          const dx = touch ? touch.clientX - start.x : start.lastDx;
          const dy = touch ? touch.clientY - start.y : 0;
          if (start.axis === 'v') return;
          if (start.axis === null && Math.abs(dx) <= Math.abs(dy) * 1.2) return;
          if (!start.wasOpen && dx > 52) { hapticSoft(); setDrawerOpen(true); }
          else if (start.wasOpen && dx < -52) { hapticSoft(); setDrawerOpen(false); }
          return;
        }
        if (!start) {
          setDrawerDragOffset(null);
          return;
        }
        const touch = e.changedTouches[0];
        const dx = touch ? touch.clientX - start.x : start.lastDx;
        const dy = touch ? touch.clientY - start.y : 0;
        let nextOpen = start.wasOpen;
        if (start.axis !== 'v' && (start.axis !== null || Math.abs(dx) > Math.abs(dy) * 1.2)) {
          if (!start.wasOpen && dx > 52) {
            hapticSoft();
            nextOpen = true;
          } else if (start.wasOpen && dx < -52) {
            hapticSoft();
            nextOpen = false;
          }
        }
        setDrawerOpen(nextOpen);
        if (drawerDragOffset !== null || start.axis === 'h') {
          setDrawerSettleMode(nextOpen ? 'open' : 'close');
          window.clearTimeout(drawerSettleTimer.current);
          drawerSettleTimer.current = window.setTimeout(() => {
            setDrawerDragOffset(null);
            setDrawerSettleMode(null);
          }, 290);
        } else {
          setDrawerDragOffset(null);
        }
      }}
      onTouchCancel={() => {
        swipeStart.current = null;
        if (!runtime.NATIVE) {
          setDrawerDragOffset(null);
          return;
        }
        setDrawerSettleMode(drawerOpen ? 'open' : 'close');
        window.clearTimeout(drawerSettleTimer.current);
        drawerSettleTimer.current = window.setTimeout(() => {
          setDrawerDragOffset(null);
          setDrawerSettleMode(null);
        }, 290);
      }}
    >
      {runtime.NATIVE ? (
        <div
          className="assistant-drawer-backdrop"
          aria-hidden="true"
          style={{
            opacity: drawerOpen
              ? 1
              : drawerDragOffset !== null
                ? Math.min(1, Math.max(0, drawerDragOffset) / 260)
                : 0,
            pointerEvents: drawerOpen || (drawerDragOffset !== null && drawerDragOffset > 12) ? 'auto' : 'none',
          }}
          onClick={() => setDrawerOpen(false)}
        />
      ) : (
        drawerOpen && (
          <div
            className="assistant-drawer-backdrop"
            aria-hidden="true"
            onClick={() => setDrawerOpen(false)}
          />
        )
      )}

      <aside className="assistant-drawer" aria-label="对话记录与学习空间">
        <div className="assistant-drawer-head">
          <div className="assistant-drawer-brand">
            <BrandIcon className="assistant-drawer-logo" />
            <div>
              <strong>砚思</strong>
              <small>学生学习工作区</small>
            </div>
          </div>
          <m.button
            type="button"
            className="icon-button assistant-drawer-close yansi-jelly-btn"
            aria-label="收起侧边栏"
            whileTap={JELLY_TAP}
            onClick={() => setDrawerOpen(false)}
          >
            <X size={18} />
          </m.button>
        </div>

        <m.button
          type="button"
          className="button primary full assistant-new-btn yansi-jelly-btn"
          whileHover={{ y: -1, scale: 1.015 }}
          whileTap={JELLY_TAP}
          onClick={startNewChat}
        >
          <Plus size={16} />
          新对话
        </m.button>

        <div className="assistant-drawer-tabs" role="navigation" aria-label="砚思工作区切换">
          <m.button
            type="button"
            className={`${section === 'chats' ? 'selected' : ''} yansi-jelly-btn`}
            whileTap={JELLY_TAP}
            onClick={() => {
              hapticTap();
              if (section !== 'chats') {
                setSection('chats');
                setDrawerOpen(false);
              }
            }}
          >
            <History size={15} />
            对话
          </m.button>
          <m.button
            type="button"
            className={`${section === 'notes' ? 'selected' : ''} yansi-jelly-btn`}
            whileTap={JELLY_TAP}
            onClick={() => {
              hapticTap();
              setFocusedNoteId(undefined);
              setSection('notes');
              setDrawerOpen(false);
            }}
          >
            <BookOpen size={15} />
            笔记
          </m.button>
          {cloud.online && (
            <m.button
              type="button"
              className={`${studioOpen ? 'selected' : ''} yansi-jelly-btn`}
              whileTap={JELLY_TAP}
              onClick={() => {
                hapticTap();
                setStudioTab('capabilities');
                setStudioOpen(true);
                setDrawerOpen(false);
              }}
            >
              <SlidersHorizontal size={15} />
              能力配置
            </m.button>
          )}
          {notebook && (
            <m.button
              type="button"
              className={`${section === 'notebook' ? 'selected' : ''} yansi-jelly-btn`}
              whileTap={JELLY_TAP}
              onClick={() => {
                hapticTap();
                setSection('notebook');
                setDrawerOpen(false);
              }}
            >
              <NotebookPen size={15} />
              错题本
            </m.button>
          )}
          {!runtime.NATIVE && (
            <m.button
              type="button"
              className="yansi-jelly-btn"
              whileTap={JELLY_TAP}
              onClick={() => {
                hapticTap();
                setDrawerOpen(false);
                window.dispatchEvent(new CustomEvent('yansi-open-onboarding'));
              }}
            >
              <CircleHelp size={15} />
              新手指南
            </m.button>
          )}
        </div>

        {error && <p role="alert">{error}</p>}

        <div className="assistant-drawer-body">
          <label className="search-field">
            <Search size={15} />
            <input
              aria-label="搜索学习对话"
              placeholder="搜索课堂、文件或问题"
              value={query}
              onChange={e => setQuery(e.target.value)}
            />
            {query && (
              <button type="button" aria-label="清空搜索" onClick={() => setQuery('')}>
                <X size={14} />
              </button>
            )}
          </label>

          <div className="assistant-conversations">
            {visible.map(row => {
              const pinned = pinnedIds.includes(row.id);
              const isCurrent = activeConversationId === row.id;
              const editing = editingId === row.id;
              const tagLabel = row.source==='handoff' ? `涵鹿派单 · ${row.handoff?.status==='completed'?'已交付'
                : row.handoff?.status==='failed'?'执行失败':row.handoff?.status==='stopped'?'已停止':'执行中'}`
                : row.source==='companion'?'涵鹿记录':row.payload.args.deckBranch===true?'课件支线':row.payload.args.file ? '文件' : row.payload.args.resourceId ? '课堂' : '助手';
              const resolvedTitle = displayTitle(row);
              const previewText =
                row.draft ||
                [...row.messages].reverse().find(m => m.role === 'user')?.content ||
                '未发送草稿';
              return (
                <div
                  className={`assistant-conversation-item ${isCurrent ? 'is-current' : ''} ${pinned ? 'is-pinned' : ''}`}
                  key={row.id}
                >
                  {editing ? (
                    <form
                      className="assistant-rename-form"
                      onSubmit={e => {
                        e.preventDefault();
                        void commitRename(row);
                      }}
                    >
                      <input
                        autoFocus
                        aria-label="重命名对话标题"
                        value={editingTitle}
                        maxLength={60}
                        onChange={e => setEditingTitle(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Escape') setEditingId('');
                        }}
                      />
                      <button type="submit" className="icon-button" aria-label="保存对话标题">
                        <Check size={14} />
                      </button>
                      <button type="button" className="icon-button" aria-label="取消重命名" onClick={() => setEditingId('')}>
                        <X size={14} />
                      </button>
                    </form>
                  ) : (
                    <>
                      <div className="assistant-conv-head" onClick={() => resume(row)}>
                        <span className="assistant-conv-meta">
                          {pinned ? <Pin size={12} className="assistant-conv-pin-icon" /> : <MessageCircle size={12} />}
                          <span>{tagLabel} · {formatShortHistoryDate(row.updatedAt)}</span>
                        </span>
                        <div className="assistant-conversation-actions" onClick={e => e.stopPropagation()}>
                          <m.button
                            type="button"
                            className={`icon-button yansi-jelly-btn ${pinned ? 'selected' : ''}`}
                            whileTap={JELLY_TAP}
                            aria-label={pinned ? `取消置顶 ${row.title}` : `置顶 ${row.title}`}
                            onClick={() => togglePinChat(row.id)}
                          >
                            <Pin size={13} />
                          </m.button>
                          <m.button
                            type="button"
                            className="icon-button yansi-jelly-btn"
                            whileTap={JELLY_TAP}
                            aria-label={`重命名 ${row.title}`}
                            onClick={() => {
                              setEditingId(row.id);
                              setEditingTitle(resolvedTitle);
                              setConfirmDeleteId('');
                            }}
                          >
                            <Edit3 size={13} />
                          </m.button>
                          <m.button
                            type="button"
                            className={`icon-button yansi-jelly-btn ${confirmDeleteId === row.id ? 'confirm-danger' : ''}`}
                            whileTap={JELLY_TAP}
                            aria-label={confirmDeleteId === row.id ? '确认删除对话' : `删除对话 ${row.title}`}
                            onClick={() => void removeConversation(row)}
                          >
                            {confirmDeleteId === row.id ? '确认' : <Trash2 size={13} />}
                          </m.button>
                        </div>
                      </div>
                      <m.button
                        type="button"
                        className="assistant-conversation yansi-jelly-btn"
                        whileTap={CARD_TAP}
                        aria-label={`${tagLabel} ${resolvedTitle}`}
                        onClick={() => resume(row)}
                      >
                        <strong className="assistant-conv-title">{resolvedTitle}</strong>
                        <p className="assistant-conv-preview">{previewText}</p>
                      </m.button>
                    </>
                  )}
                </div>
              );
            })}
          </div>

          {loading && (runtime.NATIVE ? (
            <div role="status" className="assistant-history-skeleton" aria-label="正在读取对话">
              <span>正在读取对话…</span>
              <i /><i /><i />
            </div>
          ) : (
            <p role="status" className="paragraph">
              正在读取对话…
            </p>
          ))}
          {!loading && !visible.length && (
            <div className={runtime.NATIVE ? 'empty assistant-history-empty' : 'empty'}>
              <MessageCircle size={25} />
              <h3>{query ? '没有匹配的对话' : '暂无对话'}</h3>
              <p>
                {!runtime.NATIVE
                  ? '从右侧直接提问，或打开课程与录播发起上下文对话。'
                  : '从右侧直接提问，或打开课程与录播发起上下文对话；也可从左边缘右滑打开此栏。'}
              </p>
            </div>
          )}
        </div>
      </aside>

      <div className="assistant-stage">
        {section === 'forge' ? (
          <Suspense fallback={<p className="paragraph">正在加载工作坊…</p>}>
            <ForgeWorkspace
              conversations={rows}
              scope={scope}
              onOpenConversation={requestOpenConversation}
              onToggleDrawer={() => setDrawerOpen(v => !v)}
              onBackToChat={() => setSection('chats')}
              onOpenStudio={tabKey => {
                setStudioTab(tabKey);
                setStudioOpen(true);
                setDrawerOpen(false);
              }}
              onSendToDot={prompt => {
                window.dispatchEvent(
                  new CustomEvent('yansi-dot-open', { detail: { prompt } }),
                );
              }}
            />
          </Suspense>
        ) : section === 'notebook' && notebook ? (
          <div className="assistant-subview">
            <header className="agent-topbar">
              <m.button
                type="button"
                className="icon-button yansi-jelly-btn"
                whileTap={JELLY_TAP}
                aria-label="历史与侧边栏"
                onClick={() => setDrawerOpen(v => !v)}
              >
                <Menu size={20} />
              </m.button>
              <span className="agent-topbar-title">作业错题本</span>
              <m.button
                type="button"
                className="text-button yansi-jelly-btn"
                whileTap={JELLY_TAP}
                onClick={() => setSection('chats')}
              >
                返回对话
              </m.button>
            </header>
            <div className="assistant-notebook-pane">{notebook}</div>
          </div>
        ) : section === 'notes' ? (
          <div className="assistant-subview">
            <header className="agent-topbar">
              <m.button
                type="button"
                className="icon-button yansi-jelly-btn"
                whileTap={JELLY_TAP}
                aria-label="历史与侧边栏"
                onClick={() => setDrawerOpen(v => !v)}
              >
                <Menu size={20} />
              </m.button>
              <span className="agent-topbar-title">学习笔记</span>
              <m.button
                type="button"
                className="text-button yansi-jelly-btn"
                whileTap={JELLY_TAP}
                onClick={() => setSection('chats')}
              >
                返回对话
              </m.button>
            </header>
            <div className="assistant-notes-pane">
              <StudyNotes
                scope={scope}
                focusNoteId={focusedNoteId}
                onContinue={id => {
                  const row = rows.find(r => r.id === id);
                  if (row) resume(row);
                  else setError('原对话已移除，笔记仍可阅读');
                }}
              />
            </div>
          </div>
        ) : (
          <AiChat
            embedded
            context={activeChat.title}
            payload={activeChat.payload}
            storageScope={scope}
            courses={courses}
            assignments={assignments}
            modelName={modelName}
            drawerOpen={drawerOpen}
            onToggleDrawer={() => setDrawerOpen(v => !v)}
            onNewChat={startNewChat}
            onSelectConversation={resume}
            onConfigure={onConfigureModel || (() => {})}
            onOpenModePacks={onOpenModePacks}
            onOpenStudio={tabKey => {
              setStudioTab(tabKey);
              setStudioOpen(true);
              setDrawerOpen(false);
            }}
            onOpenForgeQueue={() => {
              if(runtime.NATIVE){setTasksOpen(true);return;}
              setSection('forge');
              setDrawerOpen(false);
            }}
            injectedRequest={injectedRequest}
            onTime={onTime || (() => {})}
            onPlayback={onPlayback}
          />
        )}
      </div>

      {tasksOpen&&<LocalTasks scope={scope} rows={rows} close={()=>setTasksOpen(false)}/>}
      {studioOpen && !runtime.NATIVE && (
        <Modal
          wide
          title="能力与扩展"
          subtitle="开启后由砚思在对话中按需自主判断调用，无需手动切页填表"
          onClose={() => setStudioOpen(false)}
        >
          <Suspense fallback={<p className="paragraph">正在加载工作坊…</p>}>
            <CloudResearchStudio
              inModal
              initialTab={studioTab}
              onToggleDrawer={() => {}}
              onBackToChat={() => setStudioOpen(false)}
              onSendToChat={prompt => {
                setStudioOpen(false);
                if (cloud.online) {
                  setCloudArchetype('forge');
                }
                setSection('chats');
                setInjectedRequest({ id: Date.now(), prompt });
              }}
            />
          </Suspense>
        </Modal>
      )}
    </section>
  );
}

function LocalTasks({scope,rows,close}:{scope:string;rows:Conversation[];close:()=>void}){
 const [running,update]=useState(()=>runningConversations(scope));
 const [deckJobs,updateDeck]=useState(()=>listActiveDeckJobs(scope));
 useEffect(()=>subscribeChat(()=>update(runningConversations(scope))),[scope]);
 useEffect(()=>subscribeDeckJobs(()=>updateDeck(listActiveDeckJobs(scope))),[scope]);
 const totalActive=running.length+deckJobs.length;
 const recent=rows.filter(r=>!r.handoff&&!running.some(job=>job.id===r.id)&&r.messages.length>0).slice(0,8);
   if(!runtime.NATIVE){
    return <Modal title="任务中心" subtitle={`进行中 ${totalActive} 项`} onClose={close}>
      {!totalActive&&<p className="paragraph">暂无正在执行的对话或精讲任务。</p>}
      {running.map(r=><div key={r.id} className="ms-row"><button className="text-button" onClick={()=>{close();requestOpenConversation(r.id)}}>{r.title||'正在回答'}</button><button className="text-button" onClick={()=>stopChat(r.id)}>停止</button></div>)}
      {deckJobs.map(j=><div key={j.key} className="ms-row"><span>{j.label} · {j.phase}</span><button className="text-button" onClick={()=>cancelDeckJob(j.guideId,j.sectionId)}>停止</button></div>)}
      {!!recent.length&&<h3>最近对话</h3>}
      {recent.map(r=><button key={r.id} className="ms-box ms-link" onClick={()=>{close();requestOpenConversation(r.id)}}>{r.title||'未命名对话'}</button>)}
    </Modal>;
  }
  return <Modal title="任务中心" subtitle={`进行中 ${totalActive} 项`} onClose={close}>
  <div className="local-tasks-running-slot">{!totalActive&&<p className="paragraph">暂无正在执行的对话或精讲任务。</p>}
  {running.map(r=><m.div layout={!import.meta.env.VITEST} key={r.id} className="ms-row local-task-item"><button className="text-button" onClick={()=>{close();requestOpenConversation(r.id)}}>{r.title||'正在回答'}</button><button className="text-button" onClick={()=>stopChat(r.id)}>停止</button></m.div>)}
  {deckJobs.map(j=><m.div layout={!import.meta.env.VITEST} key={j.key} className="ms-row local-task-item"><span>{j.label}</span><button className="text-button" onClick={()=>cancelDeckJob(j.guideId,j.sectionId)}>停止</button></m.div>)}</div>
  <h3 className={`local-tasks-recent-heading ${recent.length?'':'is-empty'}`}>最近对话</h3>
  {recent.map(r=><button key={r.id} className="ms-box ms-link local-task-recent" onClick={()=>{close();requestOpenConversation(r.id)}}>{r.title||'未命名对话'}</button>)}
  </Modal>
}
