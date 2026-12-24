import { useEffect, useState, useSyncExternalStore } from 'react';
import type { Conversation } from '../chatHistory';
import { chatJob, runningConversations, subscribeChat } from '../chatSession';
import * as m from 'motion/react-m';
import {
  ArrowLeft,
  ArrowRight,
  BookmarkCheck,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FlaskConical,
  Hammer,
  LoaderCircle,
  Menu,
  Plug,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { RichAnswer } from '../RichAnswer';
import { CARD_TAP, SOFT_SPRING } from '../motionPresets';
import { copyText } from './clipboard';
import { HandoffQueueItem } from './DotHandoffCard';
import { savePlaybook } from './playbooks';
import { cloudApi, type ForgeTaskItem, type ForgeTaskKind } from './cloudApi';
import {
  refreshCloudHealth,
  refreshForgeTasks,
  removeForgeTask,
  selectForgeTask,
  setDotPendingContext,
  useCloudStore,
  type StudioTab,
} from './cloudStore';

const KIND_LABELS: Array<{ kind: ForgeTaskKind; label: string }> = [
  { kind: 'auto', label: '自动编排' },
  { kind: 'experiment_plot', label: '沙箱出图' },
  { kind: 'paper_code_verify', label: '论文↔源码' },
  { kind: 'research_brief', label: '深度调研' },
  { kind: 'reviewer_critique', label: '审稿拷打' },
];

function kindBadgeLabel(kind: string): string {
  return (
    KIND_LABELS.find(item => item.kind === kind)?.label ||
    (kind === 'experiment_plot'
      ? '沙箱出图'
      : kind === 'paper_code_verify'
        ? '论文↔源码'
        : kind === 'reviewer_critique'
          ? '审稿拷打'
          : '深度调研')
  );
}

function statusMeta(status: string): { label: string; tone: string } {
  if (status === 'completed') return { label: '已交付', tone: 'green' };
  if (status === 'running' || status === 'queued') return { label: '运行中', tone: 'blue' };
  if (status === 'failed') return { label: '异常', tone: 'red' };
  return { label: status, tone: 'gray' };
}

export function ForgeWorkspace({
  conversations=[],onToggleDrawer,
  onOpenStudio,
  onSendToDot,
  onBackToChat,
  scope = 'demo',
  onOpenConversation,
}: {
  conversations?:Conversation[];
  onToggleDrawer: () => void;
  onOpenStudio: (tab: StudioTab) => void;
  onSendToDot: (prompt: string) => void;
  onBackToChat?: () => void;
  scope?:string;
  onOpenConversation?: (id:string) => void;
}) {
  const cloud = useCloudStore();
  const [filter,setFilter]=useState('全部');
  useSyncExternalStore(subscribeChat,()=>runningConversations(scope).map(row=>row.id).join(','));
  const [notice, setNotice] = useState<string | null>(null);
  const [copiedLatex, setCopiedLatex] = useState(false);
  const [savedPlaybookTaskId, setSavedPlaybookTaskId] = useState<string | null>(null);
  const tasks = cloud.forgeTasks;
  const handoffs=cloud.dotHandoffs.filter(row=>row.conversation_id);
  const running=runningConversations(scope);
  const chats=[...running,...conversations.filter(row=>row.messages.length && !row.handoff &&
    !row.id.startsWith('dot-main:') && !running.some(j=>j.id===row.id) && !handoffs.some(h=>h.conversation_id===row.id))];
  const active=(t:{status:string})=>t.status==='queued'||t.status==='running';
  const count=running.length+tasks.filter(active).length+handoffs.filter(active).length;
  const show=(group:string,busy:boolean)=>filter==='全部'||filter===group||(filter==='进行中'&&busy);
  const chatRows=chats.filter(row=>show('对话',!!chatJob(row.id)?.busy));
  const handoffRows=handoffs.filter(t=>show('涵鹿派单',active(t)));
  const taskRows=tasks.filter(t=>show('后台任务',active(t)));
  const activeTask=taskRows.find(t=>t.id===cloud.activeForgeTaskId)||taskRows[0];
  const origin=activeTask && conversations.find(row=>row.forgeTaskIds?.includes(activeTask.id));
  const hasPending = tasks.some(t => t.status === 'queued' || t.status === 'running');

  useEffect(() => {
    void refreshForgeTasks();
  }, []);

  useEffect(() => {
    if (!hasPending) return;
    const refresh = () => { if (!document.hidden) void refreshForgeTasks(); };
    const timer = window.setInterval(refresh, 1500);
    document.addEventListener('visibilitychange', refresh);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [hasPending]);

  async function handleSaveToRag(task: ForgeTaskItem) {
    setNotice(null);
    const body = task.artifacts?.markdown_report || task.summary || task.prompt;
    try {
      const res = await cloudApi.ingestRagDoc({
        title: `砚思 · ${task.title}`,
        content: body,
        source: '砚思交付产物',
      });
      await refreshCloudHealth();
      setNotice(
        res.ok
          ? `已存入个人知识库${res.vectorized ? '（bge-m3 已向量化）' : ''}`
          : res.reason || '存入记忆失败',
      );
    } catch (err) {
      setNotice(err instanceof Error ? err.message : '存入硅基流动记忆失败');
    }
  }

  function handleBackToDot(task: ForgeTaskItem) {
    const report = task.artifacts?.markdown_report || task.summary;
    setDotPendingContext({
      title: `砚思交付：${task.title}`,
      body: report.slice(0, 1800),
    });
    onSendToDot(
      `请用清晰易懂的语言帮我总结刚才砚思完成的工作《${task.title}》，并指出我下一步最该先做什么。`,
    );
  }

  return (
    <div className="yansi-forge-shell">
      <header className="agent-topbar">
        <button
          type="button"
          className="icon-button"
          aria-label="历史与侧边栏"
          title="历史对话与侧边栏"
          onClick={onToggleDrawer}
        >
          <Menu size={20} />
        </button>
        <span className="agent-topbar-title">任务中心{count>0?' · '+count+' 项进行中':''}</span>
        <div className="agent-topbar-actions">
          {onBackToChat && (
            <button
              type="button"
              className="yansi-back-chat-btn yansi-jelly-btn"
              onClick={onBackToChat}
            >
              返回对话
            </button>
          )}
          <button
            type="button"
            className="yansi-studio-topbar-btn yansi-jelly-btn"
            aria-label="打开 MCP 扩展"
            onClick={() => onOpenStudio('mcp')}
          >
            <Plug size={14} />
            <span>MCP</span>
          </button>
          <button
            type="button"
            className="yansi-studio-topbar-btn yansi-jelly-btn"
            aria-label="打开能力与扩展配置"
            onClick={() => onOpenStudio('capabilities')}
          >
            <FlaskConical size={14} />
            <span>能力配置</span>
          </button>
        </div>
      </header>

      <div className="yansi-forge-scroll">
        <div className="task-center-filters">
          {['全部','进行中','对话','涵鹿派单','后台任务'].map(name=>
            <button key={name} aria-pressed={filter===name} onClick={()=>setFilter(name)}>{name}</button>)}
        </div>
        {notice && <div className="notice">{notice}</div>}

        <div className="yansi-forge-body" style={!activeTask?{gridTemplateColumns:'1fr'}:undefined}>
          <div className="yansi-card yansi-forge-queue">
            <div className="yansi-card-head">
              <div>
                <h3>{filter==='全部'?'任务与对话':filter}</h3>
                <small>选择对话继续交流，选择后台任务查看产物</small>
              </div>
            </div>

            {taskRows.length + handoffRows.length + chatRows.length === 0 ? (
              <div className="yansi-forge-empty">
                <Hammer size={22} />
                <p>这里暂时没有任务</p>
              </div>
            ) : (
              <div className="yansi-forge-list">
                {chatRows.map(row=>{
                  const job=chatJob(row.id);
                  return <button key={row.id} className="task-chat-item" style={{order:job?.busy?-2:1}} onClick={()=>onOpenConversation?.(row.id)}>
                    <span>{row.title}</span>
                    <small>{job?.busy?'进行中':job?.error||row.interrupted?'已中断':'继续对话'} ↗</small>
                  </button>;
                })}
                {handoffRows.map(row=><HandoffQueueItem key={row.id} row={row} scope={scope} onOpen={id=>onOpenConversation?.(id)}/>)}
                {taskRows.map(task => {
                  const st = statusMeta(task.status);
                  const isActive = activeTask?.id === task.id;
                  return (
                    <m.div
                      key={task.id}
                      layout="position"
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={SOFT_SPRING}
                      whileTap={CARD_TAP}
                      className={`yansi-forge-task-item ${isActive ? 'is-selected' : ''}`}
                      onClick={() => selectForgeTask(task.id)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={e => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          selectForgeTask(task.id);
                        }
                      }}
                    >
                      <div className="yansi-forge-task-top">
                        <span className={`pill ${st.tone}`}>
                          {(task.status === 'running' || task.status === 'queued') && (
                            <LoaderCircle size={11} className="spin" />
                          )}
                          {st.label}
                        </span>
                        <span className="pill gray">{kindBadgeLabel(task.kind)}</span>
                        <button
                          type="button"
                          className="yansi-forge-del"
                          aria-label={`删除任务 ${task.title}`}
                          onClick={e => {
                            e.stopPropagation();
                            void removeForgeTask(task.id);
                          }}
                        >
                          <Trash2 size={12} />
                        </button>
                      </div>
                      <strong>{task.title}</strong>
                      <small>{task.summary}</small>
                    </m.div>
                  );
                })}
              </div>
            )}
          </div>

          {activeTask && <div className="yansi-card yansi-forge-detail">
              <div className="yansi-forge-detail-inner">
                <div className="yansi-card-head">
                  <div>
                    <div className="yansi-module-title">
                      <h3>{activeTask.title}</h3>
                      <span className={`pill ${statusMeta(activeTask.status).tone}`}>
                        {statusMeta(activeTask.status).label}
                      </span>
                    </div>
                    <small>{activeTask.prompt}</small>
                    {origin && <button type="button" className="text-button" onClick={()=>onOpenConversation?.(origin.id)}>返回原对话 ↗</button>}
                  </div>
                </div>

                {activeTask.error && (
                  <div className="notice amber">
                    <XCircle size={14} /> {activeTask.error}
                  </div>
                )}

                {activeTask.steps.length > 0 && (
                  <div className="yansi-forge-steps">
                    {activeTask.steps.map(step => (
                      <div key={step.id} className={`yansi-forge-step is-${step.status}`}>
                        <span className="yansi-forge-step-icon">
                          {step.status === 'done' ? (
                            <CheckCircle2 size={14} />
                          ) : step.status === 'error' ? (
                            <XCircle size={14} />
                          ) : (
                            <LoaderCircle size={14} className="spin" />
                          )}
                        </span>
                        <div className="yansi-forge-step-copy">
                          <div className="yansi-forge-step-title">
                            <strong>{step.title}</strong>
                            <code>{step.tool}</code>
                            {typeof step.duration_ms === 'number' && step.duration_ms > 0 && (
                              <small>{step.duration_ms} ms</small>
                            )}
                          </div>
                          {step.summary && <small>{step.summary}</small>}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {activeTask.artifacts?.plot_url && (
                  <div className="yansi-forge-artifact-box">
                    <div className="yansi-card-head">
                      <strong>300 DPI 科研图表产物</strong>
                      <div className="yansi-inline-actions">
                        <a href={activeTask.artifacts.plot_url} target="_blank" rel="noreferrer" className="text-button">
                          原图 PNG <ExternalLink size={12} />
                        </a>
                        {activeTask.artifacts.typst_url && (
                          <a href={activeTask.artifacts.typst_url} target="_blank" rel="noreferrer" className="text-button">
                            Typst 源码 <ExternalLink size={12} />
                          </a>
                        )}
                        {activeTask.artifacts.pdf_url && (
                          <a href={activeTask.artifacts.pdf_url} target="_blank" rel="noreferrer" className="text-button">
                            PDF 成稿 <ExternalLink size={12} />
                          </a>
                        )}
                      </div>
                    </div>
                    <img
                      src={activeTask.artifacts.plot_url}
                      alt={activeTask.title}
                      className="yansi-plot-preview"
                    />
                  </div>
                )}

                {activeTask.artifacts?.latex_table && (
                  <div className="yansi-forge-artifact-box">
                    <div className="yansi-card-head">
                      <strong>LaTeX Booktabs 三线表</strong>
                      <button
                        type="button"
                        className="yansi-chip-btn"
                        onClick={() => {
                          void copyText(activeTask.artifacts.latex_table || '');
                          setCopiedLatex(true);
                          window.setTimeout(() => setCopiedLatex(false), 1800);
                        }}
                      >
                        {copiedLatex ? <Check size={12} /> : <Copy size={12} />}
                        {copiedLatex ? '已复制' : '复制 LaTeX'}
                      </button>
                    </div>
                    <pre className="yansi-code-pre">{activeTask.artifacts.latex_table}</pre>
                  </div>
                )}

                {activeTask.artifacts?.code_slice && (
                  <div className="yansi-forge-artifact-box">
                    <div className="yansi-card-head">
                      <strong>GitHub 实测源码切片</strong>
                      {activeTask.artifacts.html_url && (
                        <a href={activeTask.artifacts.html_url} target="_blank" rel="noreferrer" className="text-button">
                          GitHub 原文件 <ExternalLink size={12} />
                        </a>
                      )}
                    </div>
                    <pre className="yansi-code-pre">{activeTask.artifacts.code_slice}</pre>
                    {activeTask.artifacts.verify_output && (
                      <pre className="yansi-verify-pre">{activeTask.artifacts.verify_output}</pre>
                    )}
                  </div>
                )}

                {activeTask.artifacts?.checklist && activeTask.artifacts.checklist.length > 0 && (
                  <div className="yansi-forge-artifact-box">
                    <strong>Reviewer #2 修订 Checklist ({activeTask.artifacts.checklist.length})</strong>
                    <div className="yansi-checklist">
                      {activeTask.artifacts.checklist.map(item => (
                        <div key={item.id} className="yansi-checklist-row">
                          <span className="pill gray">{item.reviewer}</span>
                          <div>
                            <strong>{item.title}</strong>
                            <small>{item.detail}</small>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {activeTask.artifacts?.references && activeTask.artifacts.references.length > 0 && (
                  <div className="yansi-forge-artifact-box">
                    <strong>核验文献索引 ({activeTask.artifacts.references.length})</strong>
                    <div className="yansi-forge-refs">
                      {activeTask.artifacts.references.map((refItem, idx) => (
                        <div key={`${refItem.url || refItem.title || idx}`} className="yansi-forge-ref-row">
                          <span>
                            <strong>{refItem.title}</strong>
                            <small>
                              {refItem.source || 'Scholar'} · {refItem.year || 'N/A'}
                              {typeof refItem.citations === 'number' ? ` · 引用 ${refItem.citations}` : ''}
                            </small>
                          </span>
                          {refItem.url && (
                            <a href={refItem.url} target="_blank" rel="noreferrer" className="text-button">
                              链接 <ExternalLink size={12} />
                            </a>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {activeTask.artifacts?.markdown_report && (
                  <div className="yansi-forge-report">
                    <RichAnswer text={activeTask.artifacts.markdown_report} />
                  </div>
                )}

                {activeTask.status === 'completed' && (
                  <div className="yansi-forge-deliver-bar">
                    <button
                      type="button"
                      className="button secondary yansi-jelly-btn"
                      onClick={() => {
                        savePlaybook({
                          name: activeTask.title.slice(0, 18),
                          kind: (activeTask.kind as ForgeTaskKind) || 'auto',
                          prompt: activeTask.prompt,
                          useReasoner: true,
                        });
                        setSavedPlaybookTaskId(activeTask.id);
                        setNotice(`已沉淀工作流「${activeTask.title.slice(0, 18)}」，可在派单区一键复跑`);
                        window.setTimeout(() => setSavedPlaybookTaskId(null), 2000);
                      }}
                    >
                      {savedPlaybookTaskId === activeTask.id ? <Check size={14} /> : <BookmarkCheck size={14} />}
                      {savedPlaybookTaskId === activeTask.id ? '已存为工作流' : '存为工作流'}
                    </button>
                    <button
                      type="button"
                      className="button secondary yansi-jelly-btn"
                      onClick={() => void handleSaveToRag(activeTask)}
                    >
                      <Upload size={14} /> 存入个人知识库
                    </button>
                    <button
                      type="button"
                      className="button primary yansi-jelly-btn"
                      onClick={() => handleBackToDot(activeTask)}
                    >
                      <ArrowLeft size={14} /> 回到涵鹿继续聊 <ArrowRight size={13} />
                    </button>
                  </div>
                )}
              </div>
          </div>}
        </div>
      </div>
    </div>
  );
}
