import { useEffect, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { Flame, Gauge, MessageSquareText, Pause, Play, RotateCcw, Sparkles } from 'lucide-react';
import { listConversations, type Conversation } from './chatHistory';
import { subscribeChat } from './chatSession';
import { emitDotReact, selectForgeTask, setCloudFocusSilent, updateDotConfig, useCloudStore } from './cloud/cloudStore';
import { formatTokenCount, useUsageStore } from './cloud/usageTracker';
import { JELLY_TAP, SOFT_SPRING } from './motionPresets';
import { hapticSoft, hapticTap } from './haptics';
import { defaultSidebarWidgets, type SidebarWidgetId } from './SidebarWidgetSettings';
import { HandoffQueueItem } from './cloud/DotHandoffCard';
import {cancelFocusNotification,scheduleFocusNotification} from './focusNotifications';

export interface SidebarDeadlineInfo {
  id: string;
  title: string;
  courseName: string;
  dueAt: number;
  overdue: boolean;
  urgent: boolean;
  label: string;
}

function formatClock(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/** Widget 2: Urgent upcoming DDL countdown micro-card. */
export function NextDeadlineWidget({
  nextDeadline,
  onOpenDeadline,
}: {
  nextDeadline: SidebarDeadlineInfo | null;
  onOpenDeadline: (id: string) => void;
}) {
  return (
    <AnimatePresence mode="wait" initial={false}>
      {nextDeadline ? (
        <m.button
          key={nextDeadline.id}
          type="button"
          className="yansi-side-widget yansi-side-widget-btn"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={SOFT_SPRING}
          whileHover={{ y: -1 }}
          whileTap={JELLY_TAP}
          aria-label={`临近 DDL ${nextDeadline.title}`}
          title={`${nextDeadline.courseName} · ${nextDeadline.title}`}
          onClick={() => {
            hapticTap();
            onOpenDeadline(nextDeadline.id);
          }}
        >
          <div className="yansi-side-widget-head">
            <span className="yansi-side-widget-head-left">
              <i
                className={`yansi-ddl-breath-dot ${
                  nextDeadline.urgent || nextDeadline.overdue ? 'is-urgent' : ''
                }`}
                aria-hidden="true"
              />
              <span>临近 DDL</span>
            </span>
            <span
              className={`yansi-ddl-badge ${
                nextDeadline.overdue ? 'is-overdue' : nextDeadline.urgent ? 'is-urgent' : ''
              }`}
            >
              {nextDeadline.label}
            </span>
          </div>
          <div className="yansi-side-widget-title">{nextDeadline.title}</div>
          <div className="yansi-side-widget-sub">{nextDeadline.courseName}</div>
        </m.button>
      ) : (
        <m.div
          key="ddl-calm"
          className="yansi-side-widget"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={SOFT_SPRING}
        >
          <div className="yansi-side-widget-head">
            <span className="yansi-side-widget-head-left">
              <i className="yansi-ddl-breath-dot is-calm" aria-hidden="true" />
              <span>临近 DDL</span>
            </span>
            <span className="yansi-async-pill">无逾期</span>
          </div>
          <div className="yansi-side-widget-title">本周无紧迫 DDL</div>
        </m.div>
      )}
    </AnimatePresence>
  );
}

const FOCUS_TIMER_STORAGE_KEY = 'yansi-focus-timer-v1';

interface StoredFocusTimer {
  presetMinutes: 25 | 45;
  endAt: number;
}

export function readStoredFocusTimer(): StoredFocusTimer | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = JSON.parse(sessionStorage.getItem(FOCUS_TIMER_STORAGE_KEY) || 'null');
    if (raw && (raw.presetMinutes === 25 || raw.presetMinutes === 45) && Number.isFinite(raw.endAt)) {
      if (raw.endAt > Date.now() + 1000) return raw as StoredFocusTimer;
    }
    sessionStorage.removeItem(FOCUS_TIMER_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
  return null;
}

/** Widget 3: Minimalist "一炷香" focus timer synced with Dot silent DND mode. */
export function FocusIncenseWidget({scope=''}:{scope?:string}) {
  const cloud = useCloudStore();
  const [initialStored] = useState(readStoredFocusTimer);
  const endAt = useRef(initialStored?.endAt ?? 0);
  const [presetMinutes, setPresetMinutes] = useState<25 | 45>(
    () => initialStored?.presetMinutes ?? 25,
  );
  const [remainingSec, setRemainingSec] = useState<number>(() =>
    initialStored
      ? Math.max(1, Math.ceil((initialStored.endAt - Date.now()) / 1000))
      : 25 * 60,
  );
  const [running, setRunning] = useState<boolean>(() => Boolean(initialStored));
  const mountedSyncedRef = useRef(false);

  const totalSec = presetMinutes * 60;
  const radius = 11;
  const circumference = 2 * Math.PI * radius;
  const progress = totalSec > 0 ? Math.max(0, Math.min(1, remainingSec / totalSec)) : 0;
  const strokeDashoffset = circumference * (1 - progress);

  useEffect(() => {
    if (!running) { endAt.current = 0; cancelFocusNotification(scope); return; }
    if (!endAt.current) endAt.current = Date.now() + remainingSec * 1000;
    scheduleFocusNotification(scope,endAt.current);
    const tick = () => setRemainingSec(Math.max(0, Math.ceil((endAt.current - Date.now()) / 1000)));
    const id = window.setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [running]);

  useEffect(() => {
    if (!running || remainingSec > 0) return;
    cancelFocusNotification(scope);
    setRunning(false);
    setRemainingSec(presetMinutes * 60);
    try {
      if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(FOCUS_TIMER_STORAGE_KEY);
    } catch {
      // ignore
    }
    emitDotReact('patrol_done', '一炷香专注完成，已恢复巡检');
  }, [running, remainingSec, presetMinutes]);

  useEffect(() => {
    try {
      if (typeof sessionStorage !== 'undefined') {
        if (running && remainingSec > 0) {
          sessionStorage.setItem(
            FOCUS_TIMER_STORAGE_KEY,
            JSON.stringify({ presetMinutes, endAt: endAt.current }),
          );
        } else if (!running) {
          sessionStorage.removeItem(FOCUS_TIMER_STORAGE_KEY);
        }
      }
    } catch {
      // ignore
    }
  }, [running, presetMinutes]);

  useEffect(() => {
    if (!running && cloud.online && cloud.dotStatus?.config?.focus_silent && !import.meta.env.VITEST) {
      void updateDotConfig({ focus_silent: false }).catch(() => {});
    }
  }, [running, cloud.online, cloud.dotStatus?.config?.focus_silent]);

  useEffect(() => {
    if (!mountedSyncedRef.current) {
      mountedSyncedRef.current = true;
      if (!initialStored) return;
    }
    setCloudFocusSilent(running);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('yansi-focus-mode', {
          detail: { active: running, remainingSec },
        }),
      );
    }
    if (cloud.online && !import.meta.env.VITEST) {
      void updateDotConfig({ focus_silent: running }).catch(() => {});
    }
  }, [running, cloud.online]);

  function toggleDuration() {
    if (running) return;
    hapticSoft();
    const next: 25 | 45 = presetMinutes === 25 ? 45 : 25;
    setPresetMinutes(next);
    setRemainingSec(next * 60);
  }

  function handleReset() {
    hapticSoft();
    cancelFocusNotification(scope);
    setRunning(false);
    setRemainingSec(presetMinutes * 60);
    try {
      if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(FOCUS_TIMER_STORAGE_KEY);
    } catch {
      // ignore
    }
  }

  return (
    <div className="yansi-side-widget" role="region" aria-label="研习专注钟">
      <div className="yansi-side-widget-head">
        <span className="yansi-side-widget-head-left">
          <Flame size={11} />
          <span>一炷香专注钟</span>
        </span>
        <m.button
          type="button"
          className="yansi-focus-mini-btn"
          whileTap={JELLY_TAP}
          disabled={running}
          aria-label={`切换专注时长，当前 ${presetMinutes} 分钟`}
          title={running ? '计时中不可更改预设时长' : '切换 25 / 45 分钟'}
          onClick={toggleDuration}
        >
          {presetMinutes}m
        </m.button>
      </div>

      <div className="yansi-focus-row">
        <div className="yansi-focus-dial-wrap">
          <svg className="yansi-focus-ring" viewBox="0 0 28 28" aria-hidden="true">
            <circle className="yansi-focus-ring-track" cx="14" cy="14" r={radius} />
            <circle
              className="yansi-focus-ring-fill"
              cx="14"
              cy="14"
              r={radius}
              strokeDasharray={circumference.toFixed(2)}
              strokeDashoffset={strokeDashoffset.toFixed(2)}
            />
          </svg>
          <div className="yansi-focus-clock">
            <strong>{formatClock(remainingSec)}</strong>
            <small>{running ? '静默伴学中' : '开启即免打扰'}</small>
          </div>
        </div>

        <div className="yansi-focus-actions">
          <m.button
            type="button"
            className={`yansi-focus-mini-btn ${running ? 'is-running' : ''}`}
            whileTap={JELLY_TAP}
            aria-label={running ? '暂停专注钟' : '开始专注钟'}
            onClick={() => {
              hapticTap();
              setRunning(v => !v);
            }}
          >
            {running ? <Pause size={11} /> : <Play size={11} />}
            <span>{running ? '暂停' : '开始'}</span>
          </m.button>
          <m.button
            type="button"
            className="yansi-focus-mini-btn"
            whileTap={JELLY_TAP}
            aria-label="重置专注钟"
            title="重置计时"
            onClick={handleReset}
          >
            <RotateCcw size={11} />
          </m.button>
        </div>
      </div>
    </div>
  );
}

/** Widget 4: Live async Forge task / latest conversation activity strip. */
export function AsyncActivityStrip({
  scope,
  onOpenAsyncTask,
  onOpenConversation,
  showRecentConversation = true,
}: {
  scope: string;
  onOpenAsyncTask: (taskId?: string) => void;
  onOpenConversation: (conversationId: string) => void;
  showRecentConversation?: boolean;
}) {
  const cloud = useCloudStore();
  const [recentConv, setRecentConv] = useState<Conversation | null>(null);

  useEffect(() => {
    if (!showRecentConversation) return;
    let active = true;
    const read = () => {
      void listConversations(scope)
        .then(rows => {
          if (!active) return;
          const nonEmpty = rows.find(r => r.messages.length > 0) || rows[0] || null;
          setRecentConv(nonEmpty);
        })
        .catch(() => {
          // ignore local IndexedDB read failure
        });
    };
    read();
    const off = subscribeChat(read);
    window.addEventListener('canvas-chat-updated', read);
    return () => {
      active = false;
      off();
      window.removeEventListener('canvas-chat-updated', read);
    };
  }, [scope, showRecentConversation]);

  const runningTask = cloud.forgeTasks.find(
    t => t.status === 'running' || t.status === 'queued',
  );
  const latestTask = cloud.forgeTasks[0] || null;
  const handoffs = cloud.dotHandoffs.filter(row=>row.conversation_id);
  const activeHandoff = handoffs.find(row=>row.status==='queued'||row.status==='running');
  const handoff = activeHandoff ?? (!runningTask && (!latestTask || (handoffs[0]?.updated_at ?? 0) >= latestTask.updated_at) ? handoffs[0] : undefined);
  if(handoff) {
    return <section className="yansi-side-widget" aria-label="异步任务动态">
      <HandoffQueueItem row={handoff} scope={scope} onOpen={onOpenConversation}/>
      {(handoffs.length>1||latestTask)&&<button className="yansi-dot-mini-btn" type="button" onClick={()=>onOpenAsyncTask()}>任务中心</button>}
    </section>;
  }

  if (runningTask) {
    return (
      <m.button
        type="button"
        className="yansi-side-widget yansi-side-widget-btn"
        whileHover={{ y: -1 }}
        whileTap={JELLY_TAP}
        aria-label={`查看运行中的异步任务 ${runningTask.title}`}
        onClick={() => {
          hapticTap();
          selectForgeTask(runningTask.id);
          onOpenAsyncTask(runningTask.id);
        }}
      >
        <div className="yansi-side-widget-head">
          <span className="yansi-side-widget-head-left">
            <Sparkles size={11} />
            <span>砚思异步运行中</span>
          </span>
          <span className="yansi-ddl-badge is-urgent">进行中</span>
        </div>
        <div className="yansi-side-widget-title">{runningTask.title}</div>
        <div className="yansi-async-shimmer" aria-hidden="true">
          <i />
        </div>
      </m.button>
    );
  }

  if (latestTask) {
    const done = latestTask.status === 'completed';
    return (
      <m.button
        type="button"
        className="yansi-side-widget yansi-side-widget-btn"
        whileHover={{ y: -1 }}
        whileTap={JELLY_TAP}
        aria-label={`查看异步任务 ${latestTask.title}`}
        onClick={() => {
          hapticTap();
          selectForgeTask(latestTask.id);
          onOpenAsyncTask(latestTask.id);
        }}
      >
        <div className="yansi-side-widget-head">
          <span className="yansi-side-widget-head-left">
            <Sparkles size={11} />
            <span>最近异步交付</span>
          </span>
          <span className={done ? 'yansi-async-pill' : 'yansi-ddl-badge'}>
            {done ? '查看产物' : '异常'}
          </span>
        </div>
        <div className="yansi-side-widget-title">{latestTask.title}</div>
      </m.button>
    );
  }

  if (showRecentConversation && recentConv) {
    return (
      <m.button
        type="button"
        className="yansi-side-widget yansi-side-widget-btn"
        whileHover={{ y: -1 }}
        whileTap={JELLY_TAP}
        aria-label={`继续最近对话 ${recentConv.title}`}
        onClick={() => {
          hapticTap();
          onOpenConversation(recentConv.id);
        }}
      >
        <div className="yansi-side-widget-head">
          <span className="yansi-side-widget-head-left">
            <MessageSquareText size={11} />
            <span>最近对话</span>
          </span>
          <span className="yansi-ddl-badge">直达</span>
        </div>
        <div className="yansi-side-widget-title">{recentConv.title}</div>
      </m.button>
    );
  }

  return (
    <m.button
      type="button"
      className="yansi-side-widget yansi-side-widget-btn"
      whileTap={JELLY_TAP}
      aria-label="打开砚思异步交付"
      onClick={() => {
        hapticTap();
        onOpenAsyncTask();
      }}
    >
      <div className="yansi-side-widget-head">
        <span className="yansi-side-widget-head-left">
          <Sparkles size={11} />
          <span>异步任务动态</span>
        </span>
        <span className="yansi-ddl-badge">待命</span>
      </div>
      <div className="yansi-side-widget-sub">派单出图 / 审稿后将在此实时显示进度</div>
    </m.button>
  );
}

/** Widget 5: Daily Token Quota & Request Usage Monitor micro-window. */
export function UsageQuotaWidget({
  onOpenApiConfig,
}: {
  onOpenApiConfig: () => void;
}) {
  const cloud = useCloudStore();
  const usage = useUsageStore();
  const freeDemo = Boolean(cloud.health?.demo_free_access ?? usage.demoFreeAccess);
  const pct = Math.min(100, Math.round((usage.totalTokensToday / usage.dailyTokenQuota) * 100));
  const toneClass = pct >= 85 ? 'is-danger' : pct >= 60 ? 'is-warn' : 'is-safe';
  const tokenTotal = formatTokenCount(usage.totalTokensToday);
  const ratioText = freeDemo
    ? `${tokenTotal} tokens`
    : `${tokenTotal} / ${formatTokenCount(usage.dailyTokenQuota)}`;
  const subText = `今日 ${usage.requestsToday} 次${freeDemo ? '' : ` · 已用 ${pct}%`}`;

  return (
    <m.button
      type="button"
      className="yansi-side-widget yansi-side-widget-btn yansi-usage-widget"
      whileHover={{ y: -1 }}
      whileTap={JELLY_TAP}
      aria-label="查看或配置 AI 用量额度"
      title={freeDemo ? '查看今日用量与模型设置' : '查看今日用量与每日额度设置'}
      onClick={() => {
        hapticTap();
        onOpenApiConfig();
      }}
    >
      <div className="yansi-side-widget-head">
        <span className="yansi-side-widget-head-left">
          <Gauge size={11} />
          <span>用量统计</span>
        </span>
        <span className="yansi-usage-ratio">{ratioText}</span>
      </div>
      {!freeDemo && <div className="yansi-usage-track" aria-hidden="true">
        <m.div
          className={`yansi-usage-fill ${toneClass}`}
          initial={{ scaleX: 0 }}
          animate={{ scaleX: Math.max(0.03, pct / 100) }}
          transition={SOFT_SPRING}
          style={{ originX: 0 }}
        />
      </div>}
      <div className="yansi-side-widget-sub">{subText}</div>
    </m.button>
  );
}

/** Combined expanded sidebar micro-widgets (#2 DDL, #3 Focus Timer, #4 Async Activity, #5 Usage Monitor; no #1). */
export function SidebarWidgets({
  scope,
  nextDeadline,
  onOpenDeadline,
  onOpenAsyncTask,
  onOpenConversation,
  onOpenApiConfig,
  widgets = defaultSidebarWidgets,
}: {
  scope: string;
  nextDeadline: SidebarDeadlineInfo | null;
  onOpenDeadline: (id: string) => void;
  onOpenAsyncTask: (taskId?: string) => void;
  onOpenConversation: (conversationId: string) => void;
  onOpenApiConfig?: () => void;
  widgets?: SidebarWidgetId[];
}) {
  return (
    <div className="yansi-sidebar-widgets">
      {widgets.includes('deadline') && <NextDeadlineWidget nextDeadline={nextDeadline} onOpenDeadline={onOpenDeadline} />}
      {(widgets.includes('focus') || readStoredFocusTimer()) && <div hidden={!widgets.includes('focus')}><FocusIncenseWidget scope={scope} /></div>}
      {widgets.includes('activity') && <AsyncActivityStrip
        scope={scope}
        onOpenAsyncTask={onOpenAsyncTask}
        onOpenConversation={onOpenConversation}
        showRecentConversation={!widgets.includes('replies')}
      />}
      {widgets.includes('usage') && <UsageQuotaWidget onOpenApiConfig={() => onOpenApiConfig?.()} />}
    </div>
  );
}
