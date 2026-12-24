import { invoke } from '@tauri-apps/api/core';
import * as runtime from '../runtime';
import { accountIdFromScope } from './localActions';

export interface McpToolDef {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  readOnly: boolean;
  enabled: boolean;
}

export interface McpServerConfig {
  id: string;
  name: string;
  url: string;
  authHeader: string;
  token: string;
  enabled: boolean;
  tools: McpToolDef[];
  updatedAt: number;
}

export interface McpDiscoverResult {
  ok: boolean;
  latencyMs?: number;
  serverInfo?: Record<string, unknown>;
  tools: McpToolDef[];
  message: string;
}

const STORAGE_PREFIX = 'yansi-mcp-servers-v1:';

export function validateMcpServerUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return '请填写 MCP 服务地址';
  if (trimmed.length > 800) return 'MCP 服务地址过长';
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    const isLoopback = host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host === '::1';
    if (parsed.protocol !== 'https:' && !(isLoopback && parsed.protocol === 'http:')) {
      return 'MCP 服务地址必须使用 HTTPS（本机 127.0.0.1 / localhost 调试除外）';
    }
    if (parsed.username || parsed.password || parsed.hash) {
      return 'MCP 地址不能包含账号密码或片段标识';
    }
    const bare = host.replace(/^\[/, '').replace(/\]$/, '');
    const ipv4 = bare.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
    if (ipv4 && !isLoopback) {
      const a = Number(ipv4[1]);
      const b = Number(ipv4[2]);
      if (
        a === 10 ||
        a === 0 ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) ||
        (a === 169 && b === 254) ||
        (a === 100 && b >= 64 && b <= 127)
      ) {
        return '出于安全考虑，MCP 服务禁止指向局域网私有 IP';
      }
    }
    return null;
  } catch {
    return '请输入有效的 MCP 服务地址，例如 https://mcp.example.com/mcp';
  }
}

export function loadMcpServers(scope: string): McpServerConfig[] {
  try {
    const key = STORAGE_PREFIX + (accountIdFromScope(scope) || scope || 'default');
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(item => item && typeof item === 'object')
      .map(item => ({
        id: String(item.id || ''),
        name: String(item.name || '自定义 MCP'),
        url: String(item.url || ''),
        authHeader: String(item.authHeader || 'Authorization'),
        token: String(item.token || ''),
        enabled: item.enabled !== false,
        tools: Array.isArray(item.tools)
          ? item.tools.map((t: Record<string, unknown>) => ({
              name: String(t.name || ''),
              description: String(t.description || ''),
              inputSchema:
                t.inputSchema && typeof t.inputSchema === 'object'
                  ? (t.inputSchema as Record<string, unknown>)
                  : { type: 'object', properties: {} },
              readOnly: Boolean(t.readOnly),
              enabled: t.enabled !== false,
            }))
          : [],
        updatedAt: typeof item.updatedAt === 'number' ? item.updatedAt : Date.now(),
      }))
      .filter(s => s.id && s.url);
  } catch {
    return [];
  }
}

export function saveMcpServers(scope: string, servers: McpServerConfig[]): McpServerConfig[] {
  const clean = servers.slice(0, 12).map(s => ({
    ...s,
    id: s.id.trim() || `mcp-${Math.random().toString(36).slice(2, 8)}`,
    name: s.name.trim().slice(0, 48) || '自定义 MCP',
    url: s.url.trim().slice(0, 800),
    authHeader: s.authHeader.trim().slice(0, 64) || 'Authorization',
    token: s.token.trim().slice(0, 1000),
    updatedAt: Date.now(),
  }));
  try {
    const key = STORAGE_PREFIX + (accountIdFromScope(scope) || scope || 'default');
    localStorage.setItem(key, JSON.stringify(clean));
  } catch {
    /* Ignore disabled storage */
  }
  return clean;
}

export function createDraftMcpServer(): McpServerConfig {
  return {
    id: `mcp-${Math.random().toString(36).slice(2, 8)}`,
    name: '',
    url: '',
    authHeader: 'Authorization',
    token: '',
    enabled: true,
    tools: [],
    updatedAt: Date.now(),
  };
}

export async function testMcpServer(server: McpServerConfig): Promise<McpDiscoverResult> {
  const err = validateMcpServerUrl(server.url);
  if (err) {
    return { ok: false, tools: [], message: err };
  }
  if (!runtime.NATIVE) {
    return {
      ok: false,
      tools: server.tools || [],
      message: '自定义 MCP 工具发现需在安卓客户端连接远端服务时运行',
    };
  }
  return await invoke<McpDiscoverResult>('mcp_test_server', { config: server });
}
