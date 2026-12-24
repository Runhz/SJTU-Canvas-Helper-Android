import { useEffect, useState } from 'react';
import { NATIVE } from '../runtime';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import {
  CheckCircle2,
  LoaderCircle,
  Pencil,
  Plug,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Wrench,
} from 'lucide-react';
import {
  createDraftMcpServer,
  loadMcpServers,
  saveMcpServers,
  testMcpServer,
  validateMcpServerUrl,
  type McpServerConfig,
} from './mcpConfig';

export function McpServersPanel({
  scope,
  notify,
}: {
  scope: string;
  notify: (msg: string) => void;
}) {
  const [servers, setServers] = useState<McpServerConfig[]>(() => loadMcpServers(scope));
  const [draft, setDraft] = useState<McpServerConfig | null>(null);
  const [testingId, setTestingId] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    setServers(loadMcpServers(scope));
    setDraft(null);
    setStatusMsg('');
    setErrorMsg('');
  }, [scope]);

  function commit(next: McpServerConfig[]) {
    const saved = saveMcpServers(scope, next);
    setServers(saved);
    return saved;
  }

  function startNewDraft() {
    setErrorMsg('');
    setStatusMsg('');
    setDraft(createDraftMcpServer());
  }

  function handleSaveDraft() {
    if (!draft) return;
    const urlErr = validateMcpServerUrl(draft.url);
    if (urlErr) {
      setErrorMsg(urlErr);
      return;
    }
    setErrorMsg('');
    const nextEntry: McpServerConfig = {
      ...draft,
      name: draft.name.trim() || '自定义 MCP',
      url: draft.url.trim(),
      authHeader: draft.authHeader.trim() || 'Authorization',
      token: draft.token.trim(),
      updatedAt: Date.now(),
    };
    const exists = servers.some(s => s.id === nextEntry.id);
    const next = exists
      ? servers.map(s => (s.id === nextEntry.id ? nextEntry : s))
      : [...servers, nextEntry];
    commit(next);
    setDraft(null);
    setStatusMsg(`已保存 MCP 服务「${nextEntry.name}」，点击「测试并拉取工具」即可挂载到对话`);
    notify(`已保存 MCP 服务「${nextEntry.name}」`);
  }

  function handleToggleServer(id: string) {
    const next = servers.map(s => (s.id === id ? { ...s, enabled: !s.enabled } : s));
    commit(next);
  }

  function handleDeleteServer(id: string) {
    const target = servers.find(s => s.id === id);
    const next = servers.filter(s => s.id !== id);
    commit(next);
    if (draft?.id === id) setDraft(null);
    if (target) notify(`已移除 MCP 服务「${target.name}」`);
  }

  function handleToggleTool(serverId: string, toolName: string) {
    const next = servers.map(s =>
      s.id !== serverId
        ? s
        : {
            ...s,
            tools: s.tools.map(t => (t.name === toolName ? { ...t, enabled: !t.enabled } : t)),
          },
    );
    commit(next);
  }

  async function handleTestServer(srv: McpServerConfig) {
    setTestingId(srv.id);
    setErrorMsg('');
    setStatusMsg('');
    try {
      const res = await testMcpServer(srv);
      if (!res.ok) {
        setErrorMsg(res.message || 'MCP 服务连接失败');
        notify(res.message || 'MCP 服务连接失败');
        return;
      }
      const prevEnabled = new Map(srv.tools.map(t => [t.name, t.enabled]));
      const mergedTools = res.tools.map(t => ({
        ...t,
        enabled: prevEnabled.has(t.name) ? Boolean(prevEnabled.get(t.name)) : true,
      }));
      const next = servers.map(s =>
        s.id === srv.id ? { ...s, tools: mergedTools, updatedAt: Date.now() } : s,
      );
      commit(next);
      setStatusMsg(res.message);
      notify(res.message);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setErrorMsg(msg);
      notify(`MCP 测试失败：${msg}`);
    } finally {
      setTestingId(null);
    }
  }

  function renderEditor() {
    if (!draft) return null;
    const draftUrlErr = draft.url.trim() ? validateMcpServerUrl(draft.url) : null;
    return (
        <div className="mcp-editor-card">
          <h4>{servers.some(s => s.id === draft.id) ? '编辑 MCP 服务' : '新建 MCP 服务'}</h4>
          <label className="field-group">
            <span>服务名称</span>
            <input
              type="text"
              placeholder="例如：课程知识图谱 / ArXiv 工具"
              value={draft.name}
              onChange={e => setDraft({ ...draft, name: e.target.value })}
            />
          </label>
          <label className="field-group">
            <span>端点地址（HTTPS 或本机回环 HTTP）</span>
            <input
              type="url"
              placeholder="https://mcp.example.com/mcp"
              value={draft.url}
              onChange={e => setDraft({ ...draft, url: e.target.value })}
            />
            {draftUrlErr && <small className="mcp-inline-err">{draftUrlErr}</small>}
          </label>
          <div className="mcp-auth-grid">
            <label className="field-group">
              <span>认证请求头（可选）</span>
              <input
                type="text"
                placeholder="Authorization"
                value={draft.authHeader}
                onChange={e => setDraft({ ...draft, authHeader: e.target.value })}
              />
            </label>
            <label className="field-group">
              <span>凭据 / Token（可选）</span>
              <input
                type="password"
                placeholder="Bearer ..."
                value={draft.token}
                onChange={e => setDraft({ ...draft, token: e.target.value })}
              />
            </label>
          </div>
          <div className="button-row" style={{ gap: 8 }}>
            <button type="button" className="button primary" onClick={handleSaveDraft}>
              保存配置
            </button>
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                setDraft(null);
                setErrorMsg('');
              }}
            >
              取消
            </button>
          </div>
        </div>
    );
  }

  return (
    <div className="native-form">
      <div className="notice">
        <Plug size={18} />
        <p>
          支持 Streamable HTTP / SSE 标准 MCP（Model Context Protocol）服务，强制校验 HTTPS（本机 127.0.0.1 / localhost 调试除外），禁止局域网内网穿透。
          <br />
          <small>非只读外部工具默认受智能体权限档位约束，在谨慎与工作区模式下均需确认后才可发起远程写操作。</small>
        </p>
      </div>

      <div className="section-heading">
        <h3 style={{ justifyContent: 'flex-start', gap: 6 }}>
          <Plug size={16} /> 已配置服务（{servers.length}）
        </h3>
        {NATIVE ? (draft ? (
          <button
            type="button"
            className="button secondary compact"
            onClick={() => {
              setDraft(null);
              setErrorMsg('');
            }}
          >
            取消编辑
          </button>
        ) : (
          <button type="button" className="button primary compact" onClick={startNewDraft}>
            <Plus size={14} /> 添加 MCP 服务
          </button>
        )) : (
          !draft && (
            <button type="button" className="button primary compact" onClick={startNewDraft}>
              <Plus size={14} /> 添加 MCP 服务
            </button>
          )
        )}
      </div>

      {(import.meta.env.VITEST || !NATIVE) ? (draft ? (
        <div className="mcp-editor-shell">
          {renderEditor()}
        </div>
      ) : null) : (
        <AnimatePresence initial={false}>
          {draft && <m.div
            key="mcp-editor"
            className="mcp-editor-shell"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.2, ease: [0.22, 1, 0.36, 1] }}
            style={{ overflow: 'hidden' }}
          >
            {renderEditor()}
          </m.div>}
        </AnimatePresence>
      )}

      {statusMsg && (
        <div role="status" className="notice">
          <CheckCircle2 size={16} />
          <p>{statusMsg}</p>
        </div>
      )}

      {errorMsg && (
        <div role="alert" className="notice amber">
          <ShieldAlert size={16} />
          <p>{errorMsg}</p>
        </div>
      )}

      {servers.length === 0 && !draft ? (
        <p className="paragraph subtle">
          尚未配置外部 MCP 工具服务。点击上方「添加 MCP 服务」即可扩展搜索、学术或定制云工具。
        </p>
      ) : (
        <div className="mcp-server-list">
          {servers.map(srv => {
            const testing = testingId === srv.id;
            const enabledCount = srv.tools.filter(t => t.enabled).length;
            return (
              <div className={`mcp-server-card ${srv.enabled ? '' : 'is-disabled'}`} key={srv.id}>
                <div className="mcp-server-head">
                  <div className="mcp-server-title">
                    <div className="mcp-server-name-row">
                      <strong>{srv.name}</strong>
                      <span className={`pill ${srv.enabled ? 'green' : 'gray'}`}>
                        {srv.enabled ? `已启用 · ${enabledCount}/${srv.tools.length} 工具` : '已停用'}
                      </span>
                    </div>
                    <small>{srv.url}</small>
                  </div>
                  <label className="mcp-switch" title="启用或停用此服务">
                    <input
                      type="checkbox"
                      checked={srv.enabled}
                      onChange={() => handleToggleServer(srv.id)}
                    />
                    <span>启用</span>
                  </label>
                </div>

                <div className="button-row" style={{ gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="button secondary compact"
                    disabled={testing}
                    onClick={() => void handleTestServer(srv)}
                  >
                    {testing ? <LoaderCircle size={13} className="spin" /> : <RefreshCw size={13} />}
                    {testing ? '连接测试中…' : '测试连接并拉取工具'}
                  </button>
                  <button
                    type="button"
                    className="button secondary compact"
                    onClick={() => {
                      setErrorMsg('');
                      setDraft({ ...srv });
                    }}
                  >
                    <Pencil size={13} /> 编辑
                  </button>
                  <button
                    type="button"
                    className="button secondary compact"
                    onClick={() => handleDeleteServer(srv.id)}
                  >
                    <Trash2 size={13} /> 删除
                  </button>
                </div>

                {srv.tools.length > 0 && (
                  <div className="mcp-tool-list">
                    {srv.tools.map(tool => (
                      <label className="mcp-tool-row" key={tool.name}>
                        <input
                          type="checkbox"
                          checked={tool.enabled}
                          onChange={() => handleToggleTool(srv.id, tool.name)}
                        />
                        <div className="mcp-tool-meta">
                          <div className="mcp-tool-head">
                            <Wrench size={12} />
                            <strong>{tool.name}</strong>
                            <span className={`pill ${tool.readOnly ? 'green' : 'amber'}`}>
                              {tool.readOnly ? '只读' : '写操作'}
                            </span>
                          </div>
                          {tool.description && <small>{tool.description}</small>}
                        </div>
                      </label>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
