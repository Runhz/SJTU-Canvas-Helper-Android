import { useState } from 'react';
import { ArrowUpRight, CheckCircle2, ChevronDown, Download, LoaderCircle } from 'lucide-react';
import { listConversations, saveConversation } from '../chatHistory';
import { chatJob, watchHandoff } from '../chatSession';
import { cloudApi, type DotHandoff } from './cloudApi';
import { getActiveCustomModel, getCloudState, replaceDotHandoff } from './cloudStore';

export async function importHandoffConversation(scope: string, id: string, provided?: DotHandoff) {
  const owner = getCloudState().authStatus?.account?.tenant_id;
  const row = provided?.conversation ? provided : await cloudApi.getDotHandoff(id);
  const conversation = row.conversation;
  if (!conversation) throw Error('砚思还没有可打开的对话');
  const existing = (await listConversations(scope)).find(item => item.id === conversation.id);
  if (owner !== getCloudState().authStatus?.account?.tenant_id) throw Error('账号已切换，请重新打开派单');
  const active = ['queued', 'running'].includes(row.status);
  const durable = { ...conversation, scope, ...(owner?{ownerId:owner}:{}) };
  if (!existing || (!chatJob(conversation.id)?.busy && existing.handoff?.status !== durable.handoff?.status)) {
    await saveConversation(durable, { fromCloud: true, streaming: active });
  }
  if (active) watchHandoff(durable);
  return conversation.id;
}

export function HandoffQueueItem({ row, scope, onOpen }: { row: DotHandoff; scope: string; onOpen:(id:string)=>void }) {
  return <DotHandoffCard row={row} scope={scope} onOpen={onOpen} queue/>;
}

export function DotHandoffCard({ row, scope, onOpen, queue = false }: {
  row: DotHandoff;
  scope: string;
  onOpen: (id: string) => void;
  queue?: boolean;
}) {
  const [compiledPrompt, setCompiledPrompt] = useState<string>();
  const [changing, setChanging] = useState(false);
  const [error, setError] = useState('');
  const prompt = compiledPrompt ?? row.compiled_prompt;
  const pending = row.status === 'pending_confirm';
  const running = row.status === 'queued' || row.status === 'running';
  const title = pending ? '确认派单' : running ? '砚思执行中' : row.status === 'completed' ? '砚思已交付'
    : row.status === 'cancelled' ? '暂不派发' : row.status === 'stopped' ? '砚思已停止' : '砚思执行失败';
  const statusLabel = pending ? '待确认' : running ? '执行中' : row.status === 'completed' ? '已交付'
    : row.status === 'cancelled' ? '已取消' : row.status === 'stopped' ? '已停止' : '执行失败';
  const description = running ? row.phase : row.result_summary || row.summary;
  const artifacts = (row.artifacts || []).filter(file => /^\.\/api\/v1\/artifacts\/[a-z0-9_.%-]+$/i.test(file.url));

  async function apply(action: 'confirm' | 'cancel' | 'open') {
    if (changing) return;
    setChanging(true);
    setError('');
    try {
      if (action === 'open') {
        const id = await importHandoffConversation(scope, row.id);
        onOpen(id);
        if (!row.read) void cloudApi.readDotHandoff(row.id).then(replaceDotHandoff).catch(() => {});
      } else {
        const updated = action === 'confirm'
          ? await cloudApi.confirmDotHandoff(row.id, prompt.trim(), getActiveCustomModel())
          : await cloudApi.cancelDotHandoff(row.id);
        replaceDotHandoff(updated);
        if (action === 'confirm' && updated.conversation_id) await importHandoffConversation(scope, row.id, updated);
        setCompiledPrompt(undefined);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '操作失败，请重试');
    } finally {
      setChanging(false);
    }
  }

  function markAsRead() {
    if (!row.read) void cloudApi.readDotHandoff(row.id).then(replaceDotHandoff).catch(() => {});
  }

  return (
    <article className={`yansi-dot-handoff is-${row.status}`} aria-label={`${queue ? '涵鹿派单 · ' : ''}${title} · ${row.title}`}>
      <details>
      <summary className="yansi-dot-handoff-row">
        <span className="yansi-dot-handoff-status" role="status">
          {running ? <LoaderCircle size={13} className="spin" aria-hidden="true" />
            : row.status === 'completed' ? <CheckCircle2 size={13} aria-hidden="true" /> : null}
          {statusLabel}
          {!row.read && <span className="yansi-dot-handoff-unread" aria-label="未读" />}
        </span>
        <strong title={row.title}>{row.title}</strong>
        <ChevronDown className="yansi-dot-handoff-chevron" size={14} aria-hidden="true" />
      </summary>
      <div className="yansi-dot-handoff-body">
      {description && <p>{description}</p>}
      {pending && <>
        <details className="yansi-dot-handoff-prompt">
          <summary>查看或编辑任务提示词</summary>
          {!!row.expected_tools.length && <div className="yansi-dot-handoff-tools" aria-label="预计使用的能力">
            {row.expected_tools.map((tool, index) => <span key={`${tool}-${index}`}>{tool}</span>)}
          </div>}
          <textarea aria-label="任务提示词" value={prompt} maxLength={20000} rows={5}
            disabled={changing} onChange={event => setCompiledPrompt(event.target.value)} />
        </details>
        <div className="yansi-dot-handoff-actions">
          <button className="yansi-dot-mini-btn accent" type="button" disabled={changing || !prompt.trim()}
            onClick={() => void apply('confirm')}>确认交给砚思（后台执行）</button>
          <button className="yansi-dot-mini-btn" type="button" disabled={changing}
            onClick={() => void apply('cancel')}>暂不派发</button>
        </div>
      </>}
      {!!artifacts.length && <div className="yansi-dot-handoff-files">
        {artifacts.map(file =>
          <a href={file.url} key={file.url} download onClick={markAsRead}>
            <Download size={13} aria-hidden="true" />{file.label}
          </a>)}
      </div>}
      {(!pending && (row.conversation_id || (!row.read && !running))) && <div className="yansi-dot-handoff-actions">
        {row.conversation_id && <button className="yansi-dot-mini-btn accent" type="button" disabled={changing}
          onClick={() => void apply('open')}>{queue ? '进入对话' : running ? '在砚思观看执行' : '在砚思主屏查看完整推演'} <ArrowUpRight size={13} aria-hidden="true" /></button>}
        {!row.read && !running && <button className="yansi-dot-mini-btn" type="button" onClick={markAsRead}>知道了</button>}
      </div>}
      {(error || row.error) && <p role="alert" className="yansi-dot-handoff-error">{error || row.error}</p>}
      </div>
      </details>
    </article>
  );
}
