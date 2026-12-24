import { useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  Cloud,
  Cpu,
  Database,
  ExternalLink,
  FileText,
  LoaderCircle,
  Share2,
  ShieldAlert,
  Sparkles,
  Target,
  Wrench,
} from 'lucide-react';
import { hapticSuccess, hapticTap } from '../haptics';
import * as runtime from '../runtime';
import { exportSandboxFile } from './localSandbox';
import type { AgentArtifact, AgentPlanStep, AgentTraceState } from './types';

const ROLE_LABELS: Record<string, string> = {
  planner: '规划拆解',
  tutor: '课程导师',
  verifier: '结果核验',
  general_assistant: '通用智能体',
};

const ROUTE_LABELS: Record<string, string> = {
  local: '本机内核',
  local_sandbox: '本机隔离沙箱',
  cloud_sandbox: '云端算力沙箱',
  canvas_readonly: 'Canvas 只读',
  mcp: '自定义 MCP',
};

function formatArtifactBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function AgentArtifacts({ artifacts }: { artifacts: AgentArtifact[] }) {
  const [notice, setNotice] = useState('');
  const [busyPath, setBusyPath] = useState<string>();
  const [savedOverrides, setSavedOverrides] = useState<Record<string, string>>({});
  if (!artifacts.length) return null;

  async function saveToDownloads(art: AgentArtifact) {
    setNotice('');
    setBusyPath(art.path);
    try {
      const res = await exportSandboxFile('', art.path, art.mime);
      setSavedOverrides(prev => ({ ...prev, [art.path]: res.savedPath }));
      setNotice(`已保存到 ${res.savedPath}`);
      window.dispatchEvent(new Event('canvas-chat-updated'));
    } catch (error) {
      setNotice(String(error).replace(/^Error:\s*/, '') || '保存失败');
    } finally {
      setBusyPath(undefined);
    }
  }

  async function handleAction(art: AgentArtifact, mode: 'open' | 'share') {
    hapticTap();
    setNotice('');
    const savedUri = art.savedUri;
    const savedPath = savedOverrides[art.path] || art.savedPath;
    if (!runtime.NATIVE && !savedUri) {
      setNotice(`「${art.name}」已保存在沙箱 ${art.path}，安卓客户端可直接打开或分享`);
      return;
    }
    try {
      if (!savedUri && !savedPath && !art.exported) {
        const res = await exportSandboxFile('', art.path, art.mime);
        setSavedOverrides(prev => ({ ...prev, [art.path]: res.savedPath }));
      }
      await runtime.native(mode === 'open' ? 'openFile' : 'shareFile', {
        ...(savedUri ? { uri: savedUri } : { sandboxPath: art.path }),
        mime: art.mime || 'application/octet-stream',
        name: art.name,
      });
    } catch (error) {
      setNotice(String(error).replace(/^Error:\s*/, '') || '暂时无法打开这个文件');
    }
  }

  return (
    <div className="agent-artifact-list" aria-label="本轮成品文件">
      {artifacts.map(art => (
        <div className="agent-artifact-card" key={art.path}>
          {art.previewDataUrl && (
            <button
              type="button"
              className="agent-artifact-preview-btn"
              aria-label={`预览 ${art.name}`}
              onClick={() => void handleAction(art, 'open')}
            >
              <img src={art.previewDataUrl} alt={art.name} className="agent-artifact-preview" />
            </button>
          )}
          <div className="agent-artifact-row">
            <span className="agent-artifact-icon" aria-hidden="true"><FileText size={15} /></span>
            <div className="agent-artifact-meta">
              <strong>{art.name}</strong>
              <small>
                {formatArtifactBytes(art.bytes)}
                {savedOverrides[art.path] || art.savedPath ? ` · 已保存到 ${savedOverrides[art.path] || art.savedPath}` : ' · 沙箱成品 · 点击保存到下载目录'}
              </small>
            </div>
            <div className="agent-artifact-actions">
              {!(savedOverrides[art.path] || art.savedPath || art.savedUri) && (
                <button
                  type="button"
                  className="button secondary compact"
                  disabled={busyPath === art.path}
                  onClick={() => void saveToDownloads(art)}
                >
                  {busyPath === art.path ? '保存中' : '保存'}
                </button>
              )}
              <button
                type="button"
                className="button secondary compact"
                onClick={() => void handleAction(art, 'open')}
              >
                <ExternalLink size={12} />打开
              </button>
              <button
                type="button"
                className="button secondary compact"
                onClick={() => void handleAction(art, 'share')}
              >
                <Share2 size={12} />分享
              </button>
            </div>
          </div>
        </div>
      ))}
      {notice && <small className="agent-artifact-notice">{notice}</small>}
    </div>
  );
}

export function AgentPlanCard({
  goal,
  steps,
  active,
}: {
  goal?: string;
  steps: AgentPlanStep[];
  active?: boolean;
}) {
  const doneCount = steps.filter(s => s.status === 'done').length;
  const allDone = steps.length > 0 && doneCount === steps.length && !active;
  const [expanded, setExpanded] = useState(true);
  if (!goal && !steps.length) return null;
  const collapsible = allDone && steps.length > 4;
  const showSteps = steps.length > 0 && (!collapsible || expanded);
  return (
    <section className={`agent-plan-card ${allDone ? 'is-complete' : active ? 'is-running' : ''}`} aria-label="任务目标与计划">
      <div className="agent-plan-card-head">
        <span className="agent-plan-card-title">
          <Target size={14} aria-hidden="true" />
          <strong>目标：{goal || '任务执行计划'}</strong>
        </span>
        {steps.length > 0 && (
          collapsible ? (
            <button
              type="button"
              className="agent-plan-card-progress is-toggle"
              aria-expanded={expanded}
              onClick={() => { hapticTap(); setExpanded(v => !v); }}
            >
              <span>已完成 {doneCount}/{steps.length}</span>
              <ChevronDown size={13} className={expanded ? 'is-open' : ''} aria-hidden="true" />
            </button>
          ) : (
            <span className={`agent-plan-card-progress ${allDone ? 'is-done' : ''}`}>
              {allDone ? `已完成 ${doneCount}/${steps.length}` : `${doneCount}/${steps.length}`}
            </span>
          )
        )}
      </div>
      {showSteps && (
        <ul className="agent-plan-card-list">
          {steps.map(step => (
            <li key={step.id} className={`plan-${step.status}`}>
              <span className="plan-dot" aria-hidden="true">
                {step.status === 'done' && <Check size={10} />}
                {step.status === 'in_progress' && <LoaderCircle size={10} className="spin" />}
              </span>
              <span className="plan-title">{step.title}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function AgentTracePanel({
  trace,
  active,
  embedded = false,
  hideTools = false,
  hideArtifacts = false,
  hidePlan = false,
  showSources = false,
  onApprove,
}: {
  trace: AgentTraceState;
  active?: boolean;
  embedded?: boolean;
  hideTools?: boolean;
  hideArtifacts?: boolean;
  hidePlan?: boolean;
  showSources?: boolean;
  onApprove?: (approvalId: string, approved: boolean) => void;
}) {
  const [expanded, setExpanded] = useState(false);

  const hasCitations = showSources && !embedded && Boolean(trace.citations?.length);
  const hasMeaningfulDetails =
    hasCitations ||
    trace.tools.length > 0 ||
    (!hideArtifacts && Boolean(trace.artifacts?.length)) ||
    Boolean(trace.approval) ||
    Boolean(trace.fallbackNotice);

  if (
    !hasMeaningfulDetails &&
    (hidePlan || !active ? true : !trace.steps.length)
  ) {
    return null;
  }

  const runningTool = trace.tools.find(t => t.status === 'running');
  const activeStep = trace.steps.find(s => s.status === 'in_progress');
  const doneSteps = trace.steps.filter(s => s.status === 'done').length;

  const runningLabel = runningTool ? runningTool.label.trim() : '';
  const formattedRunningLabel = runningLabel
    ? `${runningLabel.startsWith('正在') ? runningLabel : `正在${runningLabel}`}${/[….]$/.test(runningLabel) ? '' : '…'}`
    : '';
  const doneSummaryParts: string[] = [];
  if (hasCitations) doneSummaryParts.push(`参考 ${trace.citations!.length} 项来源`);
  if (trace.tools.length > 0) doneSummaryParts.push(`已调用 ${trace.tools.length} 项工具`);
  const summaryText = active
    ? runningTool
      ? formattedRunningLabel
      : activeStep
        ? activeStep.title
        : '思考编排中…'
    : doneSummaryParts.length > 0
      ? doneSummaryParts.join(' · ')
      : trace.steps.length > 0
        ? `${trace.steps.length} 步计划已完成`
        : trace.fallbackNotice
          ? '已切换直答模式'
          : '已核验';

  const counterText = active
    ? trace.tools.length > 0
      ? `已调用 ${trace.tools.length} 项`
      : trace.steps.length > 0
        ? `${doneSteps}/${trace.steps.length} 步`
        : ''
    : '';

  const showTopPill = active || trace.steps.length > 0 || trace.tools.length > 0 || hasCitations || Boolean(trace.fallbackNotice);

  return (
    <div className={`agent-trace-wrap ${active ? 'is-running' : 'is-done is-quiet'}`}>
      {showTopPill && !embedded && (
      <button
        type="button"
        className={`agent-trace-pill ${!active ? 'is-quiet' : ''} ${expanded ? 'expanded' : ''}`}
        aria-expanded={expanded}
        onClick={() => {
          hapticTap();
          setExpanded(v => !v);
        }}
      >
        <span className="agent-trace-pill-icon" aria-hidden="true">
          {active ? <LoaderCircle size={13} className="spin" /> : hasCitations && !trace.tools.length ? <Database size={12} /> : <CheckCircle2 size={12} />}
        </span>
        <span className="agent-trace-pill-text">{summaryText}</span>
        {counterText && <span className="agent-trace-pill-tag">{counterText}</span>}
        <ChevronDown size={13} className="agent-trace-chevron" aria-hidden="true" />
      </button>
      )}

      <div
        className="agent-trace-collapse"
        data-open={embedded || expanded ? 'true' : 'false'}
        aria-hidden={!embedded && !expanded}
      >
        <div className="agent-trace-collapse-inner">
          <div className="agent-trace-body">
            {!hideTools && <div className="agent-trace-chips">
              <span className="agent-trace-badge">
                <Sparkles size={12} />
                {trace.pack === 'general' ? '通用模式' : '教学特例'}
              </span>
              <span className="agent-trace-meta">
                {ROLE_LABELS[trace.role] || trace.role} ·{' '}
                {trace.route === 'cloud_sandbox' ? <Cloud size={12} /> : <Cpu size={12} />}
                {ROUTE_LABELS[trace.route] || trace.route}
              </span>
            </div>}

            {trace.fallbackNotice && (
              <div className="agent-trace-note">{trace.fallbackNotice}</div>
            )}
            {trace.routeNote && (
              <div className="agent-trace-note">{trace.routeNote}</div>
            )}

            {!hidePlan && trace.steps.length > 0 && (
              <div className="agent-trace-plan">
                {trace.goal && <p className="agent-trace-goal">目标：{trace.goal}</p>}
                <ul>
                  {trace.steps.map(step => (
                    <li key={step.id} className={`plan-${step.status}`}>
                      <span className="plan-dot" aria-hidden="true">
                        {step.status === 'done' && <Check size={11} />}
                      </span>
                      <span>{step.title}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {hasCitations && (
              <div className="agent-trace-citations">
                <p className="agent-trace-goal">本轮检索参考来源{trace.ragMode ? `（${trace.ragMode}）` : ''}</p>
                <ul>
                  {trace.citations!.map((cit, idx) => (
                    <li key={`${cit.title}-${idx}`}>
                      <strong>[{idx + 1}] {cit.title}</strong>
                      <small>{cit.source}</small>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {!hideTools && trace.tools.length > 0 && (
              <div className="agent-trace-tools" aria-label="工具调用" role="group">
                {embedded && <p className="agent-trace-goal">工具调用</p>}
                {trace.tools.map(tool => (
                  <div className={`agent-tool-card status-${tool.status}`} key={tool.id}>
                    <div className="agent-tool-head">
                      <strong>
                        <Wrench size={12} />
                        {tool.label}
                      </strong>
                      <div className="agent-tool-pills">
                        <span className={`authority-pill level-${tool.authority.toLowerCase()}`}>
                          {tool.authority}
                        </span>
                        {tool.durationMs !== undefined && <small>{tool.durationMs} ms</small>}
                      </div>
                    </div>
                    {tool.summary && <p className="agent-tool-summary">{tool.summary}</p>}
                  </div>
                ))}
              </div>
            )}

            {!hideTools && <div className="agent-authority-legend">
              <Database size={12} />
              <span>证据等级：L1 原文实查 · L2 公式/沙箱验算 · L3 规划建议</span>
            </div>}
          </div>
        </div>
      </div>

      {trace.approval && (
        <div
          className={`agent-approval-card ${trace.approval.resolved ? 'resolved' : ''}`}
          role="region"
          aria-label="需要你确认的操作"
        >
          <div className="agent-approval-head">
            {trace.approval.resolved ? (
              <CheckCircle2 size={16} />
            ) : (
              <ShieldAlert size={16} />
            )}
            <div>
              <strong>{trace.approval.title}</strong>
              <small>{trace.approval.impact}</small>
            </div>
          </div>
          {trace.approval.summary && <p>{trace.approval.summary}</p>}
          {!trace.approval.resolved && onApprove ? (
            <div className="agent-approval-actions">
              <button
                type="button"
                className="button primary"
                onClick={() => {
                  hapticSuccess();
                  onApprove(trace.approval!.approvalId, true);
                }}
              >
                批准继续
              </button>
              <button
                type="button"
                className="button secondary"
                onClick={() => {
                  hapticTap();
                  onApprove(trace.approval!.approvalId, false);
                }}
              >
                拒绝操作
              </button>
            </div>
          ) : (
            <small className="agent-approval-state">
              {trace.approval.approved ? '已由你批准执行' : '已拒绝或超时跳过'}
            </small>
          )}
        </div>
      )}
    </div>
  );
}
