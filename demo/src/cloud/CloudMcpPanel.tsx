import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  LoaderCircle,
  Play,
  Plug,
  Plus,
  Power,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Wrench,
  XCircle,
} from 'lucide-react';
import { cloudApi, type McpServerItem } from './cloudApi';
import { refreshCloudHealth, refreshMcpServers, useCloudStore } from './cloudStore';

export function CloudMcpPanel({
  compact = false,
  onNotify,
}: {
  compact?: boolean;
  onNotify?: (msg: string) => void;
}) {
  const cloud = useCloudStore();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  // New / edited custom MCP server form
  const [name, setName] = useState('');
  const [endpointUrl, setEndpointUrl] = useState('');
  const [description, setDescription] = useState('');
  const [authHeader, setAuthHeader] = useState('Authorization');
  const [token, setToken] = useState('');

  // Quick call output per server
  const [probePreview, setProbePreview] = useState<Record<string, string>>({});

  useEffect(() => {
    if (cloud.online && !cloud.mcpServers.length) {
      void refreshMcpServers();
    }
  }, [cloud.online, cloud.mcpServers.length]);

  function toast(msg: string) {
    setNotice(msg);
    onNotify?.(msg);
  }

  async function handleToggleServer(srv: McpServerItem) {
    setBusyId(srv.id);
    setNotice(null);
    try {
      await cloudApi.toggleMcpServer(srv.id, !srv.enabled);
      await Promise.all([refreshMcpServers(), refreshCloudHealth()]);
    } catch (err) {
      toast(err instanceof Error ? err.message : '切换 MCP 状态失败');
    } finally {
      setBusyId(null);
    }
  }

  async function handleToggleTool(srv: McpServerItem, toolName: string, nextEnabled: boolean) {
    setBusyId(`${srv.id}:${toolName}`);
    try {
      await cloudApi.toggleMcpTool(srv.id, toolName, nextEnabled);
      await refreshMcpServers();
    } catch (err) {
      toast(err instanceof Error ? err.message : '切换工具开关失败');
    } finally {
      setBusyId(null);
    }
  }

  async function handleTestServer(srv: McpServerItem) {
    setBusyId(srv.id);
    setNotice(null);
    try {
      const res = await cloudApi.testMcpServer(srv.id);
      setProbePreview(prev => ({
        ...prev,
        [srv.id]: `${res.message}${res.latency_ms ? ` (${res.latency_ms} ms)` : ''}`,
      }));
      await refreshMcpServers();
      if (!res.ok) toast(res.message);
    } catch (err) {
      const msg = err instanceof Error ? err.message : '测试连通失败';
      setProbePreview(prev => ({ ...prev, [srv.id]: msg }));
      toast(msg);
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteServer(srv: McpServerItem) {
    setBusyId(srv.id);
    setNotice(null);
    try {
      await cloudApi.deleteMcpServer(srv.id);
      await Promise.all([refreshMcpServers(), refreshCloudHealth()]);
      toast(`已移除自定义 MCP：${srv.name}`);
    } catch (err) {
      toast(err instanceof Error ? err.message : '删除失败');
    } finally {
      setBusyId(null);
    }
  }

  function resetForm() {
    setEditingId(null);
    setName('');
    setEndpointUrl('');
    setDescription('');
    setAuthHeader('Authorization');
    setToken('');
    setAdding(false);
  }

  function startEditServer(srv: McpServerItem) {
    setEditingId(srv.id);
    setName(srv.name);
    setEndpointUrl(srv.endpoint_url);
    setDescription(srv.description || '');
    setAuthHeader(srv.auth_header || 'Authorization');
    setToken('');
    setAdding(true);
    setNotice(null);
  }

  async function handleAddCustomServer(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !endpointUrl.trim()) {
      toast('请填写 MCP 名称与服务端点地址');
      return;
    }
    setBusyId('__add__');
    setNotice(null);
    try {
      const res = await cloudApi.saveMcpServer({
        ...(editingId ? { id: editingId } : {}),
        name: name.trim(),
        endpoint_url: endpointUrl.trim(),
        description: description.trim() || '自定义 Streamable HTTP / SSE 外部 MCP 服务',
        auth_header: authHeader.trim() || 'Authorization',
        token: token.trim() || undefined,
        enabled: true,
      });
      await Promise.all([refreshMcpServers(), refreshCloudHealth()]);
      const wasEdit = Boolean(editingId);
      resetForm();
      toast(
        wasEdit
          ? `已更新自定义 MCP「${res.server.name}」`
          : `已添加并启用「${res.server.name}」，可点击实测拉取工具列表`,
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : '保存自定义 MCP 失败');
    } finally {
      setBusyId(null);
    }
  }

  async function handlePresetSampleCall(srv: McpServerItem) {
    if (!srv.tools.length) return;
    const tool = srv.tools[0];
    const schema = (tool as { input_schema?: { required?: unknown } }).input_schema;
    const requiredFields = Array.isArray(schema?.required)
      ? schema.required.filter((x): x is string => typeof x === 'string')
      : [];
    if (!srv.preset_kind && requiredFields.length > 0) {
      setProbePreview(prev => ({
        ...prev,
        [srv.id]: `工具 ${tool.name} 需要必填参数（${requiredFields.join(', ')}），请在对话或工坊中直接传参触发`,
      }));
      return;
    }
    setBusyId(srv.id);
    try {
      const args =
        srv.preset_kind === 'research'
          ? { query: 'LoRA low-rank adaptation', sources: ['openalex'], limit: 2 }
          : srv.preset_kind === 'github'
            ? { owner: 'microsoft', repo: 'LoRA', ref: 'main', path: '' }
            : {};
      const res = await cloudApi.callMcpTool(srv.id, tool.name, args);
      const itemCount = Array.isArray((res.result as { items?: unknown[] }).items)
        ? (res.result as { items: unknown[] }).items.length
        : Array.isArray((res.result as { entries?: unknown[] }).entries)
          ? (res.result as { entries: unknown[] }).entries.length
          : 1;
      setProbePreview(prev => ({
        ...prev,
        [srv.id]: `试调 ${tool.name} 成功 (${res.duration_ms} ms · 返回 ${itemCount} 项)`,
      }));
    } catch (err) {
      setProbePreview(prev => ({
        ...prev,
        [srv.id]: err instanceof Error ? err.message : '调用失败',
      }));
    } finally {
      setBusyId(null);
    }
  }

  const servers = cloud.mcpServers;
  const presets = servers.filter(s => s.builtin);
  const custom = servers.filter(s => !s.builtin);

  return (
    <div className={compact ? 'yansi-mcp-stack compact' : 'yansi-mcp-stack'}>
      <div className="yansi-card yansi-mcp-banner">
        <div className="yansi-card-head">
          <div>
            <h3>MCP 扩展网关（独立模块 · 后端代理）</h3>
            <small>
              内置 2 个常用科研/源码预设；支持连接你自己的 Streamable HTTP / SSE MCP 服务，经云主机后端转发以规避浏览器 CORS 并隔离凭据。
            </small>
          </div>
          <div className="yansi-inline-actions">
            <button
              type="button"
              className="yansi-chip-btn"
              onClick={() => void refreshMcpServers()}
            >
              <RefreshCw size={12} /> 刷新状态
            </button>
            <button
              type="button"
              className="button primary yansi-jelly-btn"
              onClick={() => {
                if (adding) resetForm();
                else {
                  setEditingId(null);
                  setAdding(true);
                }
              }}
            >
              <Plus size={14} /> {adding ? '收起表单' : '接入自定义 MCP'}
            </button>
          </div>
        </div>
        <div className="yansi-mcp-meta-row">
          <span>
            <ShieldCheck size={13} /> 已做 SSRF 内网地址校验，凭据仅存服务端，前端不暴露明文 Token
          </span>
          <span className="pill green">
            已启用 {servers.filter(s => s.enabled).length} / {servers.length}
          </span>
        </div>
      </div>

      {notice && <div className="notice">{notice}</div>}

      {adding && (
        <form className="yansi-card yansi-mcp-form" onSubmit={handleAddCustomServer}>
          <div className="yansi-card-head">
            <div>
              <h3>{editingId ? '编辑自定义外部 MCP 服务' : '添加自定义外部 MCP 服务'}</h3>
              <small>支持公网 `https://...` MCP 端点或本机调试端点 `http://127.0.0.1:...`（Streamable HTTP JSON-RPC 2.0）</small>
            </div>
          </div>
          <div className="yansi-two-col">
            <label className="yansi-field">
              <span>服务名称</span>
              <input
                value={name}
                onChange={e => setName(e.target.value)}
                placeholder="例如：实验室知识 MCP / arXiv Pro"
                required
              />
            </label>
            <label className="yansi-field">
              <span>Endpoint URL</span>
              <input
                value={endpointUrl}
                onChange={e => setEndpointUrl(e.target.value)}
                placeholder="https://example.com/mcp"
                required
              />
            </label>
            <label className="yansi-field">
              <span>鉴权请求头</span>
              <input
                value={authHeader}
                onChange={e => setAuthHeader(e.target.value)}
                placeholder="Authorization"
              />
            </label>
            <label className="yansi-field">
              <span>{editingId ? '更新 Token（留空则保留原凭据）' : '访问 Token（可选，仅存服务端）'}</span>
              <input
                type="password"
                value={token}
                onChange={e => setToken(e.target.value)}
                placeholder={editingId ? '不修改请留空' : 'Bearer token 或 API Key'}
              />
            </label>
          </div>
          <label className="yansi-field">
            <span>用途描述（可选）</span>
            <input
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder="告诉 涵鹿/砚思 这个 MCP 擅长处理什么查询"
            />
          </label>
          <div className="yansi-inline-actions">
            <button type="submit" className="button primary yansi-jelly-btn" disabled={busyId === '__add__'}>
              {busyId === '__add__' ? <LoaderCircle size={14} className="spin" /> : <Plug size={14} />}
              {editingId ? '保存修改' : '保存并注册 MCP'}
            </button>
            <button type="button" className="button secondary yansi-jelly-btn" onClick={resetForm}>
              取消
            </button>
          </div>
        </form>
      )}

      <div className="yansi-mcp-group">
        <div className="yansi-mcp-group-label">官方预设 MCP（开箱即用 · 零配置）</div>
        <div className="yansi-mcp-list">
          {presets.map(srv => (
            <McpServerCard
              key={srv.id}
              srv={srv}
              busyId={busyId}
              preview={probePreview[srv.id]}
              onToggle={() => void handleToggleServer(srv)}
              onTest={() => void handleTestServer(srv)}
              onSampleCall={() => void handlePresetSampleCall(srv)}
              onToggleTool={(t, next) => void handleToggleTool(srv, t, next)}
            />
          ))}
        </div>
      </div>

      <div className="yansi-mcp-group">
        <div className="yansi-mcp-group-label">自定义外部 MCP（{custom.length}）</div>
        {custom.length === 0 ? (
          <div className="yansi-card yansi-mcp-empty">
            <Plug size={20} />
            <div>
              <strong>尚未接入自定义 MCP</strong>
              <small>点击上方“接入自定义 MCP”即可挂载团队或第三方 Streamable HTTP MCP 工具并在聊天中自动触发。</small>
            </div>
          </div>
        ) : (
          <div className="yansi-mcp-list">
            {custom.map(srv => (
              <McpServerCard
                key={srv.id}
                srv={srv}
                busyId={busyId}
                preview={probePreview[srv.id]}
                onToggle={() => void handleToggleServer(srv)}
                onTest={() => void handleTestServer(srv)}
                onSampleCall={() => void handlePresetSampleCall(srv)}
                onEdit={() => startEditServer(srv)}
                onDelete={() => void handleDeleteServer(srv)}
                onToggleTool={(t, next) => void handleToggleTool(srv, t, next)}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function McpServerCard({
  srv,
  busyId,
  preview,
  onToggle,
  onTest,
  onSampleCall,
  onEdit,
  onDelete,
  onToggleTool,
}: {
  srv: McpServerItem;
  busyId: string | null;
  preview?: string;
  onToggle: () => void;
  onTest: () => void;
  onSampleCall?: () => void;
  onEdit?: () => void;
  onDelete?: () => void;
  onToggleTool: (toolName: string, next: boolean) => void;
}) {
  const isBusy = busyId === srv.id;
  return (
    <div className={`yansi-card yansi-mcp-card ${srv.enabled ? 'is-enabled' : ''}`}>
      <div className="yansi-mcp-card-head">
        <div className="yansi-mcp-card-title">
          <div className="yansi-module-title">
            <strong>{srv.name}</strong>
            <span className={`pill ${srv.builtin ? 'blue' : 'gray'}`}>
              {srv.builtin ? '内置预设' : '自定义 MCP'}
            </span>
            <span className={`pill ${srv.last_status === 'ok' ? 'green' : srv.last_status === 'error' ? 'red' : 'gray'}`}>
              {srv.last_status === 'ok' ? '已验证连通' : srv.last_status === 'error' ? '连接异常' : '待测试'}
            </span>
          </div>
          <small>{srv.description}</small>
          <code className="yansi-mcp-endpoint">{srv.endpoint_url}</code>
        </div>
        <div className="yansi-inline-actions">
          <button type="button" className="yansi-chip-btn" onClick={onTest} disabled={isBusy}>
            {isBusy ? <LoaderCircle size={12} className="spin" /> : <Play size={12} />} 实测连通
          </button>
          {onSampleCall && srv.enabled && srv.tools.length > 0 && (
            <button type="button" className="yansi-chip-btn" onClick={onSampleCall} disabled={isBusy}>
              <Wrench size={12} /> 试调工具
            </button>
          )}
          <button
            type="button"
            className={`yansi-toggle-btn ${srv.enabled ? 'is-on' : ''}`}
            onClick={onToggle}
            disabled={isBusy}
          >
            <Power size={12} />
            <span>{srv.enabled ? '已启用' : '已停用'}</span>
          </button>
          {onEdit && (
            <button type="button" className="yansi-chip-btn yansi-jelly-btn" onClick={onEdit} disabled={isBusy} aria-label={`编辑 ${srv.name}`}>
              <Edit3 size={12} /> 编辑
            </button>
          )}
          {onDelete && (
            <button type="button" className="yansi-chip-btn danger yansi-jelly-btn" onClick={onDelete} disabled={isBusy} aria-label={`移除 ${srv.name}`}>
              <Trash2 size={12} />
            </button>
          )}
        </div>
      </div>

      {(preview || srv.last_error) && (
        <div className={`yansi-mcp-probe ${srv.last_error && !preview ? 'is-error' : ''}`}>
          {srv.last_error && !preview ? <XCircle size={13} /> : <CheckCircle2 size={13} />}
          <span>{preview || srv.last_error}</span>
        </div>
      )}

      {srv.tools.length > 0 && (
        <div className="yansi-mcp-tools">
          {srv.tools.map(tool => {
            const tBusy = busyId === `${srv.id}:${tool.name}`;
            return (
              <button
                key={tool.name}
                type="button"
                className={`yansi-mcp-tool-pill ${tool.enabled ? 'is-on' : ''}`}
                disabled={tBusy || !srv.enabled}
                onClick={() => onToggleTool(tool.name, !tool.enabled)}
                title={tool.description || tool.name}
              >
                <code>{tool.name}</code>
                <span>{tool.enabled ? '开' : '关'}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
