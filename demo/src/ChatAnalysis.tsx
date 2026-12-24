import './waitingOrbit.css';
import { useState, type ReactNode } from 'react';
import { Check, ChevronRight, LoaderCircle, Wrench, XCircle } from 'lucide-react';
import type { ChatActivity } from './chatActivity';
import { AgentArtifacts, AgentPlanCard, AgentTracePanel } from './agent/AgentTracePanel';
import type { AgentArtifact, AgentToolTrace, AgentTraceState } from './agent/types';
import { ReasoningPreview } from './ReasoningPreview';
import { NATIVE } from './runtime';
import { exportSandboxFile } from './agent/localSandbox';
import './chatMetrics.css';

function StagedArtifactRow({ art }: { art: AgentArtifact }) {
  const [saved, setSaved] = useState<string | undefined>(art.savedPath);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  return (
    <div className="staged-artifact-row">
      <span>{art.name}{art.bytes > 0 ? `（${art.bytes < 1024 ? `${art.bytes} B` : `${(art.bytes / 1024).toFixed(1)} KB`}）` : ''}</span>
      {saved ? <small className="staged-saved">已保存到 {saved}</small> : (
        <button
          type="button"
          className="button secondary compact"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            setError('');
            void exportSandboxFile('', art.path, art.mime).then(res => {
              setSaved(res.savedPath);
              window.dispatchEvent(new Event('canvas-chat-updated'));
            }).catch(e => setError(String(e).replace(/^Error:\s*/, ''))).finally(() => setBusy(false));
          }}
        >{busy ? '保存中…' : '保存到下载目录'}</button>
      )}
      {error && <small className="staged-error">{error}</small>}
    </div>
  );
}

function ToolLine({ tool, active }: { tool: AgentToolTrace; active?: boolean }) {
  const interrupted = tool.status === 'running' && !active;
  const label = tool.label.replace(/^正在/, '').replace(/[…。]+$/, '');
  const status = interrupted ? '中断' : { running: '运行中', done: '完成', error: '失败' }[tool.status];
  const failed = tool.status === 'error';
  const running = !interrupted && tool.status === 'running';
  const staged = (tool.artifacts || []).filter(a => a.exported !== true && !a.savedPath);
  return (
    <details className="call-inspector" data-state={failed ? 'error' : tool.status}>
      <summary className="chat-activity-tool">
        <Wrench size={12} aria-hidden="true" />
        <span>{label}</span>
        {running ? <LoaderCircle size={12} className="spin" aria-hidden="true" /> : failed ? <XCircle size={12} className="tool-status-error" aria-hidden="true" /> : <Check size={12} className="tool-status-ok" aria-hidden="true" />}
        <span className="sr-only">{status}</span>
        <ChevronRight size={12} aria-hidden="true" />
      </summary>
      {tool.arguments === undefined || tool.arguments === null
        ? <p className="tool-args-missing">该历史记录产生于参数记录修复前</p>
        : <pre className="tool-args-json">{JSON.stringify(tool.arguments, null, 2)}</pre>}
      {staged.length > 0 && (
        <div className="staged-artifact-list">
          <small>沙箱暂存文件（尚未保存到手机下载目录）：</small>
          {staged.map(a => <StagedArtifactRow key={a.path} art={a} />)}
        </div>
      )}
    </details>
  );
}

export function ChatAnalysis({ text, activity, trace, active, elapsedMs, defaultOpen, onApprove, hasBody }: {
  hasBody?: boolean;
  text: string;
  activity?: ChatActivity[];
  trace?: AgentTraceState;
  active?: boolean;
  elapsedMs?: number;
  defaultOpen?: boolean;
  onApprove?: (id: string, approved: boolean) => void;
}) {
  const tools = new Map(trace?.tools.map(tool => [tool.id, tool]));
  const events: ReactNode[] = [];
  let end = 0;
  function appendReasoning(next: number) {
    const segment = text.slice(end, next);
    if (segment.trim()) events.push(<div className="reasoning-content" key={`reasoning-${end}`}>{segment}</div>);
    end = next;
  }
  for (const event of activity || []) {
    if (event.kind === 'reasoning') {
      appendReasoning(event.end);
    } else {
      const tool = tools.get(event.id);
      if (tool) {
        events.push(<ToolLine key={tool.id} tool={tool} active={active} />);
        tools.delete(event.id);
      }
    }
  }
  appendReasoning(text.length);
  for (const tool of tools.values()) events.push(<ToolLine key={tool.id} tool={tool} active={active} />);
  const artifacts = trace?.artifacts || [];
  const notes = trace?.notes || [];
  const hasPlan = Boolean(trace && (trace.goal || trace.steps.length > 0));
  const hasCollapsibleTrace = Boolean(
    trace && (trace.tools.length || trace.approval || trace.fallbackNotice || trace.routeNote || notes.length),
  );
  if (!events.length && !hasCollapsibleTrace && !hasPlan && !artifacts.length) {
    if (!active || hasBody) return null;
    return <div className="waiting-orbit" role="status" aria-label="正在等待回复">
      <i aria-hidden="true"/><i aria-hidden="true"/><i aria-hidden="true"/>
    </div>;
  }

  return (
    <>
      {(!!events.length || hasCollapsibleTrace) && (
        <ReasoningPreview
          text={text}
          showText={false}
          active={active && (!hasBody || trace?.tools.some(tool => tool.status === "running"))}
          defaultOpen={NATIVE ? (defaultOpen !== undefined ? defaultOpen : (hasBody ? false : undefined)) : defaultOpen}
          elapsedMs={elapsedMs}
          forceOpen={Boolean(active && trace?.approval && !trace.approval.resolved)}
          activity={trace?.tools.length ? `${trace.tools.length} 项工具` : undefined}
        >
        {notes.length > 0 && (
          <div className="trace-notes" aria-label="过程说明">
            {notes.map(note => <p className="trace-note" key={note.id}>{note.text}</p>)}
          </div>
        )}
          <div className="chat-activity-flow">
            {events}
            {hasCollapsibleTrace && trace && (
              <AgentTracePanel
                trace={trace}
                active={active}
                embedded
                hideTools
                hideArtifacts
                hidePlan
                onApprove={onApprove}
              />
            )}
          </div>
        </ReasoningPreview>
      )}
      {hasPlan && trace && (
        <AgentPlanCard goal={trace.goal} steps={trace.steps} active={active} />
      )}
    </>
  );
}


/** Interleave the original stream boundaries, keeping older messages compatible. */
export function ChatTimeline(props: Parameters<typeof ChatAnalysis>[0] & {
  question?: string; body: string; renderBody: (text: string) => ReactNode;
}) {
  const { body, activity, trace, text, question = '' } = props;
  const finalArtifacts = trace?.artifacts || [];
  const hasAgentFlow = Boolean((trace?.notes?.length || trace?.tools?.length));
  // Filter only at display time so follow-ups can still locate the original inputs.
  const hideInputs = /\/api\/v1\/artifacts\/[\w.-]+\.md\b/i.test(body)
    && !/(?:同时|保留|也要|另附|提供|给我|需要|和|以及|下载)\s*(?:原始)?(?:字幕)?\s*(?:zip|原包)|zip\s*(?:和|以及|也要|都要)/i.test(question);
  function renderBody(part: string) {
    const visible = hideInputs ? part.replace(/\[[^\]\n]*\]\((?:\.?\/)?api\/v1\/artifacts\/subtitles_[a-f0-9]{32}\.zip\)/gi, '') : part;
    return visible.trim() ? props.renderBody(visible) : null;
  }
  if (hasAgentFlow || !activity?.some(a => a.answerAt)) {
    return <>
      <ChatAnalysis {...props} activity={hasAgentFlow ? activity?.filter(a => a.answerAt === undefined || a.answerAt <= body.length) : activity} hasBody={Boolean(body.trim())} />
      {renderBody(body)}
      {finalArtifacts.length > 0 && <AgentArtifacts artifacts={finalArtifacts} />}
    </>;
  }
  const groups = new Map<number, ChatActivity[]>();
  let position = 0;
  for (const item of activity) {
    position = Math.min(body.length, Math.max(position, item.answerAt ?? 0));
    if (!groups.has(position)) groups.set(position, []);
    groups.get(position)!.push(item);
  }
  const children: ReactNode[] = [];
  let cursor = 0, start = 0;
  const remaining = new Map(trace?.tools.map(t => [t.id, t]));
  for (const [at, items] of groups) {
    const last = at === position;
    if (at > cursor) children.push(<div key={'body'+cursor}>{renderBody(body.slice(cursor,at))}</div>);
    const tools = [];
    let end = start;
    const local: ChatActivity[] = [];
    for (const item of items) {
      if (item.kind === 'tool') {
        const tool = remaining.get(item.id);
        if (tool) tools.push(tool);
        remaining.delete(item.id);
        local.push(item);
      } else {
        end = Math.max(end, item.end);
        local.push({kind:'reasoning',end:end-start});
      }
    }
    if (last) tools.push(...remaining.values());
    const segment = trace && (last ? {...trace,tools} : {...trace,tools,steps:[],citations:[],artifacts:[],
      approval:undefined, fallbackNotice:undefined,routeNote:undefined});
    children.push(<ChatAnalysis {...props} hasBody={Boolean(body.trim())} key={'activity'+at} trace={segment} activity={local}
      text={text.slice(start,last?undefined:end)} active={props.active && last && at===body.length}
      elapsedMs={last ? props.elapsedMs : undefined} />);
    cursor = at;
    start = end;
  }
  if (cursor < body.length) children.push(<div key={'body'+cursor}>{renderBody(body.slice(cursor))}</div>);
  return <>{children}{finalArtifacts.length > 0 && <AgentArtifacts artifacts={finalArtifacts} />}</>;
}
