import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../runtime', async original => {
  const mod = await original<typeof import('../runtime')>();
  return {
    ...mod,
    NATIVE: true,
    native: vi.fn(),
    api: vi.fn(),
    loadDashboard: vi.fn(),
    savedSettings: vi.fn(async () => ({ currentId: 'u1', accounts: [] })),
    mapCourse: vi.fn(),
    mapAssignment: vi.fn(),
  };
});

import * as runtime from '../runtime';
import { applyTraceEvent, createInitialTrace } from './types';
import { executeClientTool, guardOversizedToolResult } from './toolHost';
import { resetMemorySandboxForTest, seedMemorySandboxFile } from './localSandbox';
import { writeWorkspaceRecord } from '../workspaceStore';
import type { Assignment, Course } from '../domain';

const scope = '["u1","student"]';

beforeEach(() => {
  vi.clearAllMocks();
  resetMemorySandboxForTest();
  localStorage.clear();
});

afterEach(() => {
  resetMemorySandboxForTest();
});

describe('trace notes, final artifacts and tool arguments', () => {
  it('collects notes, partial flag and keeps only exported artifacts with tool_done arguments', () => {
    let trace = createInitialTrace('general');
    trace = applyTraceEvent(trace, { type: 'note', id: 'n1', text: '我先查一下课件原文' });
    trace = applyTraceEvent(trace, { type: 'note', id: 'n1', text: '我先查一下第 3 节课件' });
    trace = applyTraceEvent(trace, { type: 'tool_start', id: 't1', name: 'sandbox_run', label: '运行脚本', arguments: { code: '1+1' } });
    trace = applyTraceEvent(trace, {
      type: 'tool_done', id: 't1', ok: true,
      artifacts: [
        { path: '/workspace/out/draft.txt', name: 'draft.txt', bytes: 10, exported: false, staged: true },
        { path: '/workspace/out/final.zip', name: 'final.zip', bytes: 120, savedPath: '下载文件夹/final.zip', savedUri: 'content://media/1', exported: true },
      ],
    });
    trace = applyTraceEvent(trace, { type: 'done', partial: true });
    expect(trace.notes).toEqual([{ id: 'n1', text: '我先查一下第 3 节课件' }]);
    expect(trace.partial).toBe(true);
    expect(trace.done).toBe(true);
    expect(trace.artifacts?.map(a => a.path)).toEqual(['/workspace/out/final.zip']);
    expect(trace.artifacts?.[0].savedUri).toBe('content://media/1');
    expect(trace.tools[0].arguments).toEqual({ code: '1+1' });
    expect(trace.tools[0].artifacts?.[0].exported).toBe(false);
  });
});

describe('sandbox batch export, oversized result guard and download', () => {
  it('exports path and paths together, deduplicates and tolerates individual failures', async () => {
    seedMemorySandboxFile(scope, '/workspace/out/a.txt', 'hello');
    seedMemorySandboxFile(scope, '/workspace/out/b.txt', 'world');
    vi.mocked(runtime.native).mockImplementation(async (method, args) => {
      if (method === 'sandboxExportFile') {
        const p = String(args?.path);
        const name = p.split('/').pop()!;
        if (name.includes('missing')) throw new Error('文件不存在');
        return { savedPath: `下载文件夹/${name}`, savedUri: `content://doc/${name}`, name, bytes: 5 };
      }
      return {};
    });
    const res = await executeClientTool(scope, {
      callId: 'batch-1', name: 'sandbox_fs',
      arguments: { action: 'export', path: '/workspace/out/a.txt', paths: ['/workspace/out/a.txt', '/workspace/out/b.txt', '/workspace/out/missing.txt'] },
    });
    expect(res.ok).toBe(true);
    expect(res.exportedCount).toBe(2);
    expect(res.failedCount).toBe(1);
    const arts = res.artifacts as Array<{ exported: boolean; savedPath: string; savedUri: string }>;
    expect(arts).toHaveLength(2);
    expect(arts[0]).toMatchObject({ exported: true, savedPath: '下载文件夹/a.txt', savedUri: 'content://doc/a.txt' });
    expect(String(res.summary)).toContain('已导出 2 个文件到下载目录');
  });

  it('persists oversized tool results to non-hidden sandbox work path and returns preview', async () => {
    const writes: Array<{ path: string; text: string }> = [];
    vi.mocked(runtime.native).mockImplementation(async (method, args) => {
      if (method === 'sandboxWriteFile') {
        writes.push({ path: String(args?.path), text: String(args?.text) });
        return { path: args?.path, bytes: String(args?.text).length };
      }
      return {};
    });
    const guarded = await guardOversizedToolResult(scope, { ok: true, data: '甲'.repeat(20_000) });
    expect(writes).toHaveLength(1);
    expect(writes[0].path).toMatch(/^\/workspace\/work\/context_cache\/result_\d+_[a-z0-9]+\.txt$/);
    expect(guarded.truncated).toBe(true);
    expect((guarded.preview as string).length).toBe(6000);
    expect(guarded.fullResultPath).toBe(writes[0].path);
  });

  it('routes sandbox_download urls and target_dir to native sandboxDownload', async () => {
    vi.mocked(runtime.native).mockResolvedValue({ ok: true, files: [{ url: 'https://x.test/a.zip', path: '/workspace/work/downloads/a.zip', name: 'a.zip', bytes: 10 }] });
    const res = await executeClientTool(scope, {
      callId: 'dl-1', name: 'sandbox_download',
      arguments: { urls: ['https://x.test/a.zip'], target_dir: '/workspace/work/downloads' },
    });
    expect(res.ok).toBe(true);
    expect(runtime.native).toHaveBeenCalledWith('sandboxDownload', expect.objectContaining({
      urls: ['https://x.test/a.zip'], targetDir: '/workspace/work/downloads', timeoutMs: 240000,
    }));
    expect(String(res.hint)).toContain('/workspace/work/downloads/');
  });

  it('packs zip export through sandbox and exports the zip artifact', async () => {
    vi.mocked(runtime.native).mockImplementation(async (method, args) => {
      if (method === 'sandboxExportFile') return { name: String(args?.path).split('/').pop(), bytes: 300, savedPath: '下载文件夹/笔记包.zip', savedUri: 'content://zip/1' };
      return { path: args?.path, bytes: 300 };
    });
    const res = await executeClientTool(scope, {
      callId: 'zip-1', name: 'export_local_file',
      arguments: { kind: 'zip', filename: '笔记包.zip', files: [{ name: 'a.md', content: '# 标题' }, { name: 'b.txt', content: '正文' }] },
    });
    expect(res.ok).toBe(true);
    expect(res.savedPath).toBe('下载文件夹/笔记包.zip');
    expect(res.artifacts as unknown[]).toHaveLength(1);
  });
});

describe('deadlines_overview current-term and overdue rules', () => {
  it('excludes pinned non-current courses and non-unsubmitted or uncertain overdue items', async () => {
    const now = Date.now();
    const course = (id: string, name: string, start: number, end: number): Course => ({ id, name, code: '', teacher: '', color: 'blue', glyph: 'x', files: [], term: { id, name, startAt: start, endAt: end } });
    vi.mocked(runtime.api).mockImplementation(async action => {
      if (action === 'courses') return [
        { id: 1, name: '本学期课', term: { id: 'cur', name: '当前', start_at: new Date(now - 86400_000 * 10).toISOString(), end_at: new Date(now + 86400_000 * 10).toISOString() } },
        { id: 2, name: '往期课', term: { id: 'old', name: '旧学期', start_at: '2023-09-01T00:00:00Z', end_at: '2024-01-10T00:00:00Z' } },
      ];
      if (action === 'assignments') return [
        { id: 11, name: '未交逾期', due_at: new Date(now - 3600_000).toISOString(), submission: { workflow_state: 'unsubmitted' } },
        { id: 12, name: '已交迟交', due_at: new Date(now - 3600_000).toISOString(), submission: { workflow_state: 'submitted' } },
        { id: 13, name: '未设截止', due_at: null, submission: { workflow_state: 'unsubmitted' } },
      ];
      return [];
    });
    vi.mocked(runtime.mapCourse).mockImplementation((raw, idx) => idx === 0
      ? course('1', '本学期课', now - 86400_000 * 10, now + 86400_000 * 10)
      : course('2', '往期课', new Date('2023-09-01').getTime(), new Date('2024-01-10').getTime()));
    vi.mocked(runtime.mapAssignment).mockImplementation((courseId, raw) => {
      const a = raw as Record<string, unknown>;
      const sub = a.submission as { workflow_state?: string } | undefined;
      return { id: `${courseId}:${a.id}`, courseId, title: String(a.name), description: '', dueAt: a.due_at ? new Date(String(a.due_at)).getTime() : 0, submission: (sub?.workflow_state || 'unsubmitted') as Assignment['submission'], uploadAllowed: true };
    });
    await writeWorkspaceRecord(scope, 'studyPreferences', 'pinnedCourses', { version: 1, value: ['2'] });
    const res = await executeClientTool(scope, { callId: 'd1', name: 'workspace_query', arguments: { action: 'deadlines_overview' } });
    expect(res.ok).toBe(true);
    expect(res.scannedCourses).toBe(1);
    expect(res.pendingCount).toBe(1);
    expect(res.overdueCount).toBe(1);
    const items = res.items as Array<{ title: string; overdue: boolean; dueAtText: string; dueAtIso: string | null; hasDeadline: boolean }>;
    expect(items[0].overdue).toBe(true);
    expect(items[0].dueAtText).toContain('北京时间');
    expect(items[0].dueAtIso).not.toBeNull();
    expect(String(res.summary)).toContain('以下逾期均按个人/班级生效截止时间计算');
  });
});
