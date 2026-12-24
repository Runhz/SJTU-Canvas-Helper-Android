import { useState } from 'react';
import { Check, Edit3, LoaderCircle, Pause, Play, Plus, RefreshCw, Sparkles, Trash2, X } from 'lucide-react';
import {
  deleteDotMemory,
  emitDotReact,
  runDotPatrol,
  saveDotMemory,
  setCompanionMascot,
  setCompanionMotion,
  updateDotConfig,
  updateDotMemory,
  useCloudStore,
} from './cloudStore';
import { COMPANION_MASCOTS, CompanionArtwork } from './CompanionMascots';
import { hapticTap } from '../haptics';

const MEMORY_CATEGORY_LABELS: Record<string, string> = {
  preference: '偏好规范',
  profile: '专业背景',
  project: '在研课题',
  weakness: '薄弱考点',
  schedule: '时间节奏',
};

/** Editable Dot memory, watch topics, and background patrol settings panel. */
export function DotMemorySettingsModal() {
  const cloud = useCloudStore();
  const [patrolling, setPatrolling] = useState(false);
  const [topicInput, setTopicInput] = useState('');
  const [memoryInput, setMemoryInput] = useState('');
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [error, setError] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const dotStatus = cloud.dotStatus;
  const patrolEnabled = dotStatus?.config?.enabled !== false;
  const intervalMinutes = dotStatus?.config?.interval_minutes ?? 30;
  const morningEnabled = dotStatus?.config?.morning_briefing_enabled !== false;
  const morningTime = dotStatus?.config?.morning_briefing_time || '08:30';
  const precheckEnabled = dotStatus?.config?.ddl_precheck_enabled !== false;
  const precheckHours = dotStatus?.config?.ddl_precheck_hours ?? 2;
  const dndEnabled = Boolean(dotStatus?.config?.dnd_enabled);
  const dndStart = dotStatus?.config?.dnd_start || '23:00';
  const dndEnd = dotStatus?.config?.dnd_end || '07:30';
  const focusSilentActive = cloud.focusSilent || Boolean(dotStatus?.config?.focus_silent);
  const watchTopics = dotStatus?.config?.watch_topics ?? [];
  const memories = dotStatus?.memories ?? [];
  const patrolLogs = dotStatus?.patrol_logs ?? [];
  const ragMemoryCount = dotStatus?.rag_memory_count ?? memories.length;

  async function safeUpdateDotConfig(
    patch: Parameters<typeof updateDotConfig>[0],
    busyTag?: string,
  ) {
    if (!cloud.online) return;
    hapticTap();
    setError('');
    if (busyTag) setBusyKey(busyTag);
    try {
      await updateDotConfig(patch);
    } catch (err) {
      setError(err instanceof Error ? err.message : '更新涵鹿设置失败');
    } finally {
      if (busyTag) setBusyKey(null);
    }
  }

  async function handlePatrolNow() {
    if (patrolling || !cloud.online) return;
    hapticTap();
    setPatrolling(true);
    setError('');
    try {
      await runDotPatrol();
      emitDotReact('patrol_done', '涵鹿刚刚完成一次巡检');
    } catch (err) {
      setError(err instanceof Error ? err.message : '巡检执行失败');
    } finally {
      setPatrolling(false);
    }
  }

  async function handleAdd(kind: 'memory' | 'watch_topic') {
    const raw = (kind === 'watch_topic' ? topicInput : memoryInput).trim();
    if (!raw || !cloud.online) return;
    hapticTap();
    setError('');
    setBusyKey(`add:${kind}`);
    try {
      await saveDotMemory(raw, kind, '设置中心');
      if (kind === 'watch_topic') {
        setTopicInput('');
        emitDotReact('watch_added', '已新增关注主题');
      } else {
        setMemoryInput('');
        emitDotReact('memory_saved', '已写入涵鹿记忆');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '保存失败');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleSaveEdit(itemId: string) {
    const next = editingText.trim();
    if (!next || !cloud.online) return;
    hapticTap();
    setError('');
    setBusyKey(itemId);
    try {
      await updateDotMemory(itemId, next);
      setEditingKey(null);
      setEditingText('');
      emitDotReact('memory_saved', '已更新涵鹿记录');
    } catch (err) {
      setError(err instanceof Error ? err.message : '修改失败');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleDelete(itemId: string) {
    if (!cloud.online) return;
    hapticTap();
    setError('');
    setBusyKey(itemId);
    try {
      await deleteDotMemory(itemId);
      if (editingKey === itemId) {
        setEditingKey(null);
        setEditingText('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '删除失败');
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div className="yansi-dot-settings-panel">
      {!cloud.online && (
        <div className="notice">
          <p>当前未连接云端网关，连接后可实时编辑并持久化涵鹿长期记忆与巡检频率。</p>
        </div>
      )}
      {error && <div className="chat-error-bar">{error}</div>}

      <section className="yansi-dot-settings-card" aria-label="伴学形象与动画">
        <div className="yansi-dot-settings-head">
          <div>
            <strong><Sparkles size={13} /> 伴学形象预设</strong>
            <small> · {COMPANION_MASCOTS.find(m => m.id === cloud.mascotId)?.name || '涵鹿'}</small>
          </div>
          <button
            type="button"
            className="yansi-dot-mini-btn yansi-jelly-btn"
            onClick={() => {
              hapticTap();
              setCompanionMotion(!cloud.mascotMotion);
            }}
          >
            {cloud.mascotMotion ? <Pause size={12} /> : <Play size={12} />}
            <span>{cloud.mascotMotion ? '暂停微动效' : '开启微动效'}</span>
          </button>
        </div>
        <div className="yansi-mascot-settings-grid">
          {COMPANION_MASCOTS.map(item => {
            const active = item.id === cloud.mascotId;
            return (
              <button
                key={item.id}
                type="button"
                className={`yansi-mascot-setting-card ${active ? 'selected' : ''}`}
                onClick={() => {
                  hapticTap();
                  setCompanionMascot(item.id);
                  emitDotReact('memory_saved', `伴学形象已换为${item.name}`);
                }}
              >
                <CompanionArtwork mascotId={item.id} size={40} compact />
                <div>
                  <strong>{item.name}</strong>
                  <small>{item.vibe}</small>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <section className="yansi-dot-settings-card" aria-label="后台巡检节奏">
        <div className="yansi-dot-settings-head">
          <div>
            <strong>定时主动跟进节奏</strong>
            <small> · {patrolEnabled ? `每 ${intervalMinutes} 分钟自动跟进并推导汇报` : '已暂停'}</small>
          </div>
          <button
            type="button"
            className="yansi-dot-mini-btn accent yansi-jelly-btn"
            disabled={!cloud.online || patrolling}
            onClick={() => void handlePatrolNow()}
          >
            {patrolling ? <LoaderCircle size={13} className="spin" /> : <RefreshCw size={13} />}
            <span>{patrolling ? '巡检中…' : '立即巡检'}</span>
          </button>
        </div>
        <div className="yansi-dot-interval-row">
          {[15, 30, 60].map(mins => (
            <button
              key={mins}
              type="button"
              disabled={!cloud.online}
              className={`yansi-jelly-btn ${patrolEnabled && intervalMinutes === mins ? 'selected' : ''}`}
              onClick={() => void safeUpdateDotConfig({ enabled: true, interval_minutes: mins })}
            >
              每 {mins} 分钟
            </button>
          ))}
          <button
            type="button"
            disabled={!cloud.online}
            className={`yansi-jelly-btn ${!patrolEnabled ? 'selected' : ''}`}
            onClick={() => void safeUpdateDotConfig({ enabled: false })}
          >
            暂停巡检
          </button>
        </div>
      </section>

      <section className="yansi-dot-settings-card" aria-label="定时例程与免打扰">
        <div className="yansi-dot-settings-head">
          <div>
            <strong>定时例程与免打扰</strong>
            <small> · 晨间汇总 / DDL 预检 / 专注静默保护</small>
          </div>
          {focusSilentActive && <span className="yansi-async-pill">专注静默中</span>}
        </div>
        <div className="yansi-routine-grid">
          <div className="yansi-routine-row">
            <div className="yansi-routine-copy">
              <strong>每日晨间简报</strong>
              <small>每日定时汇总当日课表与优先截止任务</small>
            </div>
            <div className="yansi-routine-controls">
              <input
                type="time"
                aria-label="每日晨间简报时间"
                className="yansi-routine-time"
                disabled={!cloud.online || !morningEnabled}
                value={morningTime}
                onChange={e =>
                  void safeUpdateDotConfig({ morning_briefing_time: e.target.value })
                }
              />
              <button
                type="button"
                className={`yansi-dot-mini-btn yansi-jelly-btn ${morningEnabled ? 'accent' : ''}`}
                disabled={!cloud.online}
                aria-pressed={morningEnabled}
                onClick={() =>
                  void safeUpdateDotConfig({ morning_briefing_enabled: !morningEnabled })
                }
              >
                {morningEnabled ? '已开启' : '已关闭'}
              </button>
            </div>
          </div>

          <div className="yansi-routine-row">
            <div className="yansi-routine-copy">
              <strong>DDL 交前自动预检</strong>
              <small>临近截止前提前唤醒边界自查清单</small>
            </div>
            <div className="yansi-routine-controls">
              <div className="yansi-dot-interval-row" style={{ gap: 4 }}>
                {[1, 2, 6].map(h => (
                  <button
                    key={h}
                    type="button"
                    disabled={!cloud.online || !precheckEnabled}
                    className={`yansi-jelly-btn ${precheckEnabled && precheckHours === h ? 'selected' : ''}`}
                    onClick={() => void safeUpdateDotConfig({ ddl_precheck_hours: h })}
                  >
                    提前 {h}h
                  </button>
                ))}
              </div>
              <button
                type="button"
                className={`yansi-dot-mini-btn yansi-jelly-btn ${precheckEnabled ? 'accent' : ''}`}
                disabled={!cloud.online}
                aria-pressed={precheckEnabled}
                onClick={() =>
                  void safeUpdateDotConfig({ ddl_precheck_enabled: !precheckEnabled })
                }
              >
                {precheckEnabled ? '已开启' : '已关闭'}
              </button>
            </div>
          </div>

          <div className="yansi-routine-row">
            <div className="yansi-routine-copy">
              <strong>夜间 / 静默免打扰时段</strong>
              <small>与左侧「一炷香」专注钟联动，时段内暂停主动弹窗</small>
            </div>
            <div className="yansi-routine-controls">
              <input
                type="time"
                aria-label="免打扰开始时间"
                className="yansi-routine-time"
                disabled={!cloud.online || !dndEnabled}
                value={dndStart}
                onChange={e => void safeUpdateDotConfig({ dnd_start: e.target.value })}
              />
              <span>–</span>
              <input
                type="time"
                aria-label="免打扰结束时间"
                className="yansi-routine-time"
                disabled={!cloud.online || !dndEnabled}
                value={dndEnd}
                onChange={e => void safeUpdateDotConfig({ dnd_end: e.target.value })}
              />
              <button
                type="button"
                className={`yansi-dot-mini-btn yansi-jelly-btn ${dndEnabled ? 'accent' : ''}`}
                disabled={!cloud.online}
                aria-pressed={dndEnabled}
                onClick={() => void safeUpdateDotConfig({ dnd_enabled: !dndEnabled })}
              >
                {dndEnabled ? '已开启' : '已关闭'}
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="yansi-dot-settings-card" aria-label="定期关注主题管理">
        <div className="yansi-dot-settings-head">
          <div>
            <strong>定期关注主题</strong>
            <small> ({watchTopics.length})</small>
          </div>
        </div>
        <div className="yansi-dot-settings-list">
          {watchTopics.length === 0 ? (
            <small style={{ color: 'var(--muted)' }}>暂无关注主题，可在下方添加或对话交代。</small>
          ) : (
            watchTopics.map(topic => {
              const id = `topic:${topic}`;
              const isEditing = editingKey === id;
              return (
                <div key={id} className="yansi-dot-settings-item">
                  {isEditing ? (
                    <form
                      className="yansi-dot-edit-row"
                      onSubmit={e => {
                        e.preventDefault();
                        void handleSaveEdit(id);
                      }}
                    >
                      <input
                        aria-label={`修改关注主题 ${topic}`}
                        value={editingText}
                        onChange={e => setEditingText(e.target.value)}
                        autoFocus
                      />
                      <button
                        type="submit"
                        className="icon-button tiny"
                        aria-label="保存修改"
                        disabled={busyKey === id || !editingText.trim()}
                      >
                        <Check size={14} />
                      </button>
                      <button
                        type="button"
                        className="icon-button tiny"
                        aria-label="取消修改"
                        onClick={() => {
                          setEditingKey(null);
                          setEditingText('');
                        }}
                      >
                        <X size={14} />
                      </button>
                    </form>
                  ) : (
                    <>
                      <div className="yansi-dot-settings-item-copy">
                        <p>{topic}</p>
                      </div>
                      <div className="yansi-dot-settings-item-actions">
                        <button
                          type="button"
                          className="icon-button tiny"
                          aria-label={`编辑关注主题 ${topic}`}
                          disabled={!cloud.online}
                          onClick={() => {
                            setEditingKey(id);
                            setEditingText(topic);
                          }}
                        >
                          <Edit3 size={13} />
                        </button>
                        <button
                          type="button"
                          className="icon-button tiny"
                          aria-label={`删除关注主题 ${topic}`}
                          disabled={!cloud.online || busyKey === id}
                          onClick={() => void handleDelete(id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })
          )}
        </div>
        <form
          className="yansi-dot-add-row"
          onSubmit={e => {
            e.preventDefault();
            void handleAdd('watch_topic');
          }}
        >
          <input
            aria-label="新增定期关注主题"
            placeholder="输入要定时主动跟进的事件或主题（如：计算机网络实验2 / LoRA 进展）"
            disabled={!cloud.online}
            value={topicInput}
            onChange={e => setTopicInput(e.target.value)}
          />
          <button
            type="submit"
            className="yansi-dot-mini-btn accent"
            disabled={!cloud.online || !topicInput.trim() || busyKey === 'add:watch_topic'}
          >
            <Plus size={13} />
            <span>添加</span>
          </button>
        </form>
      </section>

      <section className="yansi-dot-settings-card" aria-label="涵鹿 RAG 统一记忆管理">
        <div className="yansi-dot-settings-head">
          <div>
            <strong>统一 RAG 记忆库</strong>
            <small> ({dotStatus?.memories_total ?? memories.length}/100 条 · {ragMemoryCount} 条已索引 · 涵鹿与砚思共用)</small>
          </div>
        </div>
        <div className="yansi-dot-settings-list">
          {memories.length === 0 ? (
            <small style={{ color: 'var(--muted)' }}>
              还没有记住的偏好或结论，可在对话里说「记住…」，或直接在这里新增与编辑。
            </small>
          ) : (
            memories.map(item => {
              const isEditing = editingKey === item.id;
              return (
                <div key={item.id} className="yansi-dot-settings-item">
                  {isEditing ? (
                    <form
                      className="yansi-dot-edit-row"
                      onSubmit={e => {
                        e.preventDefault();
                        void handleSaveEdit(item.id);
                      }}
                    >
                      <input
                        aria-label={`修改记忆 ${item.content}`}
                        value={editingText}
                        onChange={e => setEditingText(e.target.value)}
                        autoFocus
                      />
                      <button
                        type="submit"
                        className="icon-button tiny"
                        aria-label="保存修改"
                        disabled={busyKey === item.id || !editingText.trim()}
                      >
                        <Check size={14} />
                      </button>
                      <button
                        type="button"
                        className="icon-button tiny"
                        aria-label="取消修改"
                        onClick={() => {
                          setEditingKey(null);
                          setEditingText('');
                        }}
                      >
                        <X size={14} />
                      </button>
                    </form>
                  ) : (
                    <>
                      <div className="yansi-dot-settings-item-copy">
                        <p>{item.content}</p>
                        <div className="yansi-dot-mem-meta">
                          {item.category && (
                            <span className="yansi-dot-rag-pill">
                              {MEMORY_CATEGORY_LABELS[item.category] || '长期记忆'}
                            </span>
                          )}
                          <small>{item.source || '涵鹿记忆'}</small>
                          <span className={`yansi-dot-rag-pill ${item.vectorized ? 'is-vec' : ''}`}>
                            {item.vectorized ? 'RAG 语义向量' : item.rag_indexed !== false ? 'RAG 已索引' : '已保存'}
                          </span>
                        </div>
                      </div>
                      <div className="yansi-dot-settings-item-actions">
                        <button
                          type="button"
                          className="icon-button tiny"
                          aria-label={`编辑记忆 ${item.content}`}
                          disabled={!cloud.online}
                          onClick={() => {
                            setEditingKey(item.id);
                            setEditingText(item.content);
                          }}
                        >
                          <Edit3 size={13} />
                        </button>
                        <button
                          type="button"
                          className="icon-button tiny"
                          aria-label={`删除记忆 ${item.content}`}
                          disabled={!cloud.online || busyKey === item.id}
                          onClick={() => void handleDelete(item.id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })
          )}
        </div>
        <form
          className="yansi-dot-add-row"
          onSubmit={e => {
            e.preventDefault();
            void handleAdd('memory');
          }}
        >
          <input
            aria-label="新增涵鹿记忆"
            placeholder="补充一条个人偏好、常用规范或结论…"
            disabled={!cloud.online}
            value={memoryInput}
            onChange={e => setMemoryInput(e.target.value)}
          />
          <button
            type="submit"
            className="yansi-dot-mini-btn accent"
            disabled={!cloud.online || !memoryInput.trim() || busyKey === 'add:memory'}
          >
            <Plus size={13} />
            <span>记住</span>
          </button>
        </form>
      </section>

      {patrolLogs.length > 0 && (
        <section className="yansi-dot-settings-card" aria-label="巡检与后台任务日志">
          <div className="yansi-dot-settings-head">
            <div>
              <strong>最近巡检与后台活动</strong>
              <small> ({patrolLogs.length})</small>
            </div>
          </div>
          <div className="yansi-dot-patrol-logs">
            {patrolLogs.slice(0, 6).map(log => (
              <div key={log.id} className="yansi-dot-log-row">
                <time>
                  {new Date(log.created_at).toLocaleTimeString('zh-CN', {
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: false,
                  })}
                </time>
                <span>{log.summary}</span>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
