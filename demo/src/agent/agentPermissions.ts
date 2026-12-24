import { accountIdFromScope } from './localActions';

export type AgentPermissionMode = 'safe' | 'workspace' | 'full_auto';

const STORAGE_PREFIX = 'yansi-agent-permission-v1:';

export const PERMISSION_MODE_META: Record<
  AgentPermissionMode,
  { id: AgentPermissionMode; label: string; shortLabel: string; description: string }
> = {
  safe: {
    id: 'safe',
    label: '请求批准',
    shortLabel: '请求批准',
    description: '下载、处理或保存到本机前都先由你确认，适合需要逐步把关的任务',
  },
  workspace: {
    id: 'workspace',
    label: '帮我审批',
    shortLabel: '帮我审批',
    description: '沙箱内下载、整理和运行脚本自动完成；只在最终保存或高影响操作前确认一次',
  },
  full_auto: {
    id: 'full_auto',
    label: '完全访问',
    shortLabel: '完全访问',
    description: '在已授权范围内自动完成下载、处理和最终保存，不再逐项询问',
  },
};

export function resolvePermissionMode(raw: unknown): AgentPermissionMode {
  return raw === 'safe' || raw === 'full_auto' || raw === 'workspace' ? raw : 'workspace';
}

export function loadPermissionMode(scope: string): AgentPermissionMode {
  try {
    const key = STORAGE_PREFIX + (accountIdFromScope(scope) || scope || 'default');
    return resolvePermissionMode(localStorage.getItem(key));
  } catch {
    return 'workspace';
  }
}

export function savePermissionMode(scope: string, mode: AgentPermissionMode): AgentPermissionMode {
  const clean = resolvePermissionMode(mode);
  try {
    const key = STORAGE_PREFIX + (accountIdFromScope(scope) || scope || 'default');
    localStorage.setItem(key, clean);
  } catch {
    /* Ignore restricted storage */
  }
  return clean;
}
