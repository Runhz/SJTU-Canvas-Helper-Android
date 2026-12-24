import { beforeEach, describe, expect, it } from 'vitest';
import {
  loadPermissionMode,
  resolvePermissionMode,
  savePermissionMode,
} from './agentPermissions';
import {
  createDraftMcpServer,
  loadMcpServers,
  saveMcpServers,
  validateMcpServerUrl,
} from './mcpConfig';

const SCOPE = '["mcp-test-user","student"]';

beforeEach(() => {
  localStorage.clear();
});

describe('validateMcpServerUrl', () => {
  it('allows HTTPS and loopback URLs while rejecting insecure HTTP and private LAN IPs', () => {
    expect(validateMcpServerUrl('https://mcp.example.edu.cn/sse')).toBeNull();
    expect(validateMcpServerUrl('http://127.0.0.1:8787/mcp')).toBeNull();
    expect(validateMcpServerUrl('http://localhost:3001/mcp')).toBeNull();

    expect(validateMcpServerUrl('')).toBeTruthy();
    expect(validateMcpServerUrl('http://remote.example.com/mcp')).toBeTruthy();
    expect(validateMcpServerUrl('https://192.168.1.10/mcp')).toBeTruthy();
    expect(validateMcpServerUrl('https://10.0.0.5/mcp')).toBeTruthy();
    expect(validateMcpServerUrl('https://172.16.0.4/mcp')).toBeTruthy();
    expect(validateMcpServerUrl('https://user:pass@mcp.example.com/mcp')).toBeTruthy();
  });
});

describe('MCP config and agent permission persistence', () => {
  it('persists scoped MCP server configs and tool enable toggles', () => {
    const draft = createDraftMcpServer();
    draft.name = '文献图谱';
    draft.url = 'https://mcp.example.com/mcp';
    draft.token = 'Bearer tok';
    draft.tools = [
      {
        name: 'search_papers',
        description: '检索论文',
        inputSchema: { type: 'object', properties: {} },
        readOnly: true,
        enabled: true,
      },
    ];

    const saved = saveMcpServers(SCOPE, [draft]);
    expect(saved).toHaveLength(1);
    const loaded = loadMcpServers(SCOPE);
    expect(loaded).toHaveLength(1);
    expect(loaded[0].name).toBe('文献图谱');
    expect(loaded[0].tools[0].readOnly).toBe(true);
    expect(loadMcpServers('["other-user","student"]')).toHaveLength(0);
  });

  it('defaults permission mode to workspace and persists changes per scope', () => {
    expect(loadPermissionMode(SCOPE)).toBe('workspace');
    expect(resolvePermissionMode('unknown')).toBe('workspace');
    savePermissionMode(SCOPE, 'safe');
    expect(loadPermissionMode(SCOPE)).toBe('safe');
    savePermissionMode(SCOPE, 'full_auto');
    expect(loadPermissionMode(SCOPE)).toBe('full_auto');
    expect(loadPermissionMode('["other-user","student"]')).toBe('workspace');
  });
});
