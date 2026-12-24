import type { CloudSandboxConfig } from './types';

const STORAGE_PREFIX = 'yansi-cloud-sandbox-v1:';

export function defaultCloudSandboxConfig(): CloudSandboxConfig {
  return { enabled: false, url: '', token: '', updatedAt: 0 };
}

export function validateCloudSandboxUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
    if (parsed.protocol !== 'https:' && !(local && parsed.protocol === 'http:')) {
      return '云端沙箱地址必须使用 HTTPS（本机 localhost/127.0.0.1 调试除外）';
    }
    if (parsed.username || parsed.password || parsed.search || parsed.hash) {
      return '沙箱地址不能包含账号密码、查询参数或锚点';
    }
    return null;
  } catch {
    return '请输入有效的沙箱服务地址，例如 https://sandbox.example.edu.cn';
  }
}

export function loadCloudSandboxConfig(scope: string): CloudSandboxConfig {
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + (scope || 'anonymous'));
    if (!raw) return defaultCloudSandboxConfig();
    const parsed = JSON.parse(raw) as Partial<CloudSandboxConfig>;
    return {
      enabled: Boolean(parsed.enabled),
      url: typeof parsed.url === 'string' ? parsed.url.slice(0, 400) : '',
      token: typeof parsed.token === 'string' ? parsed.token.slice(0, 400) : '',
      updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0,
    };
  } catch {
    return defaultCloudSandboxConfig();
  }
}

export function saveCloudSandboxConfig(scope: string, cfg: CloudSandboxConfig): CloudSandboxConfig {
  const clean: CloudSandboxConfig = {
    enabled: Boolean(cfg.enabled),
    url: cfg.url.trim().slice(0, 400),
    token: cfg.token.trim().slice(0, 400),
    updatedAt: Date.now(),
  };
  try {
    localStorage.setItem(STORAGE_PREFIX + (scope || 'anonymous'), JSON.stringify(clean));
  } catch {
    /* Ignore quota/disabled storage errors cleanly. */
  }
  return clean;
}

export async function testCloudSandbox(cfg: CloudSandboxConfig): Promise<{ ok: boolean; latencyMs?: number; message: string }> {
  const err = validateCloudSandboxUrl(cfg.url);
  if (!cfg.url.trim()) return { ok: false, message: '请先填写云端沙箱地址' };
  if (err) return { ok: false, message: err };
  const base = cfg.url.trim().replace(/\/+$/, '').replace(/\/v1\/execute$/, '');
  const started = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${base}/health`, {
      method: 'GET',
      headers: cfg.token.trim() ? { Authorization: `Bearer ${cfg.token.trim()}` } : undefined,
      signal: controller.signal,
    });
    const latencyMs = Math.max(1, Math.round(performance.now() - started));
    if (!res.ok) {
      return { ok: false, latencyMs, message: `沙箱服务返回 HTTP ${res.status}` };
    }
    return { ok: true, latencyMs, message: `云端沙箱已连通（${latencyMs} ms），计算与代码将优先走云端路线` };
  } catch {
    return { ok: false, message: '暂未连接到云端沙箱（服务器就绪前将自动保持本机算力路线）' };
  } finally {
    clearTimeout(timer);
  }
}
