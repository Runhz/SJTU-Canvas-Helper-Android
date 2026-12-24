import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../runtime', async original => {
  const mod = await original<typeof import('../runtime')>();
  return {
    ...mod,
    NATIVE: true,
    native: vi.fn(),
    api: vi.fn(),
    savedSettings: vi.fn(async () => ({ currentId: 'student1', accounts: [] })),
    loadDashboard: vi.fn(),
    loadFiles: vi.fn(),
    loadRecordings: vi.fn(),
    recordingTracks: vi.fn(),
    materialText: vi.fn(),
    enqueueFile: vi.fn(),
    enqueueRecording: vi.fn(),
  };
});

import * as runtime from '../runtime';
import { listNotes } from '../studyLibrary';
import { executeClientTool } from './toolHost';

const scope = JSON.stringify(['student1', '12345']);

describe('agent toolHost local actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('captures timestamped lecture frames via native captureVideoFrame and optionally saves to notes', async () => {
    vi.mocked(runtime.loadRecordings).mockResolvedValue([
      { id: 'rec-1', title: '电力电子第5周', courseId: '3325', source: 'canvas', materialsId: 99, raw: {} },
    ]);
    vi.mocked(runtime.recordingTracks).mockResolvedValue([
      { url: 'https://v.sjtu.edu.cn/stream.mp4', headers: { Referer: 'https://v.sjtu.edu.cn/' } },
    ]);
    vi.mocked(runtime.native).mockImplementation(async (method: string) => {
      if (method === 'captureVideoFrame') {
        return { image: 'data:image/jpeg;base64,AAAA', savedPath: 'Pictures/Canvas随行/f.jpg' };
      }
      return {};
    });

    const res = await executeClientTool(scope, {
      callId: 'c1',
      name: 'lecture_capture_frame',
      arguments: {
        course_id: '3325',
        video_id: 'rec-1',
        timestamps_sec: [754, 1200],
        save_to_gallery: true,
        save_to_notes: true,
      },
    });

    expect(res.ok).toBe(true);
    expect(Array.isArray(res.images)).toBe(true);
    expect((res.images as unknown[]).length).toBe(2);
    expect(runtime.native).toHaveBeenCalledWith(
      'captureVideoFrame',
      expect.objectContaining({ positionMs: 754000, saveToGallery: true }),
    );
    const notes = await listNotes(scope);
    expect(notes.some(n => n.id === res.savedNoteId && n.image === 'data:image/jpeg;base64,AAAA')).toBe(true);
  });

  it('fetches subtitles and exports SRT slices for any course recording', async () => {
    vi.mocked(runtime.loadRecordings).mockResolvedValue([
      { id: 'rec-2', title: '自动控制第3讲', courseId: '3302', source: 'canvas', materialsId: 88, raw: {} },
    ]);
    vi.mocked(runtime.materialText).mockResolvedValue({
      lines: [
        { bg: 10_000, ed: 14_000, res: '介绍闭环传函' },
        { bg: 60_000, ed: 65_000, res: '根轨迹渐近线规则' },
      ],
      slides: [{ title: '第1页' }],
      text: '课堂字幕',
    });
    vi.mocked(runtime.native).mockResolvedValue({});

    const fetched = await executeClientTool(scope, {
      callId: 'c2',
      name: 'lecture_fetch',
      arguments: { action: 'subtitles', course_id: '3302', video_id: 'rec-2', query: '根轨迹' },
    });
    expect(fetched.ok).toBe(true);
    expect(fetched.matchedLines).toBe(1);

    const exported = await executeClientTool(scope, {
      callId: 'c3',
      name: 'export_lecture_subtitles',
      arguments: { course_id: '3302', video_id: 'rec-2', format: 'srt', start_sec: 50, end_sec: 70 },
    });
    expect(exported.ok).toBe(true);
    expect(exported.lineCount).toBe(1);
    expect(exported.path).toBe('/workspace/out/字幕/自动控制第3讲 字幕.srt');
    expect(exported.sandboxOnly).toBe(true);
    expect(runtime.native).toHaveBeenCalledWith(
      'sandboxWriteFile',
      expect.objectContaining({
        path: '/workspace/out/字幕/自动控制第3讲 字幕.srt',
        exportToDownloads: false,
        text: expect.stringContaining('根轨迹渐近线规则'),
      }),
    );
    expect(runtime.native).not.toHaveBeenCalledWith('exportFile', expect.anything());

    const direct = await executeClientTool(scope, {
      callId: 'c4',
      name: 'export_lecture_subtitles',
      arguments: { course_id: '3302', video_id: 'rec-2', format: 'srt', start_sec: 50, end_sec: 70, export_to_downloads: true },
    });
    expect(direct.ok).toBe(true);
    expect(runtime.native).toHaveBeenCalledWith(
      'exportFile',
      expect.objectContaining({ mime: 'application/x-subrip', text: expect.stringContaining('根轨迹渐近线规则') }),
    );
  });

  it('supports deadlines overview, saving wrong answers, schedules with OS alarm sync, and citation formatting', async () => {
    const dueSoon = Date.now() + 3600_000 * 6;
    vi.mocked(runtime.loadDashboard).mockResolvedValue({
      courses: [{ id: '10', name: '数字信号处理', code: 'AU3303', teacher: '王老师', color: 'blue', glyph: 'sigma', files: [] }],
      assignments: [
        {
          id: '10:501',
          courseId: '10',
          title: '第三次实验',
          description: 'FFT',
          dueAt: dueSoon,
          submission: 'unsubmitted',
          uploadAllowed: true,
        },
      ],
      failedCourseIds: [],
    });
    vi.mocked(runtime.native).mockResolvedValue({});

    const overview = await executeClientTool(scope, {
      callId: 'c4',
      name: 'workspace_query',
      arguments: { action: 'deadlines_overview' },
    });
    expect(overview.ok).toBe(true);
    expect(overview.pendingCount).toBe(1);

    const wrong = await executeClientTool(scope, {
      callId: 'c5',
      name: 'study_assets_and_schedule',
      arguments: {
        action: 'save_wrong_answer',
        course_id: '10',
        title: 'FFT 频谱泄漏',
        question: '为什么加汉宁窗能减小泄漏？',
        correct_answer: '主瓣展宽但旁瓣大幅衰减',
        rationale: '截断相当于时域乘矩形窗，频域卷积产生旁瓣',
      },
    });
    expect(wrong.ok).toBe(true);

    const sched = await executeClientTool(scope, {
      callId: 'c6',
      name: 'study_assets_and_schedule',
      arguments: {
        action: 'add_schedule',
        title: '复习数字信号处理',
        start_at_ms: Date.now() + 7200_000,
        course: '数字信号处理',
      },
    });
    expect(sched.ok).toBe(true);
    expect(runtime.native).toHaveBeenCalledWith(
      'syncCalendar',
      expect.objectContaining({ accountId: 'student1', enabled: true }),
    );

    const cite = await executeClientTool(scope, {
      callId: 'c7',
      name: 'citation_format',
      arguments: {
        style: 'gbt7714',
        items: [{ authors: ['Zhang Wei'], title: 'Control Study', venue: 'Automatica', year: 2025, doi: '10.1000/abc' }],
        text: '测试中文字符 count words.',
      },
    });
    expect(cite.ok).toBe(true);
    expect((cite.formatted as string[])[0]).toContain('DOI:10.1000/abc');
    expect((cite.stats as { estimatedWordCount: number }).estimatedWordCount).toBeGreaterThan(5);
  });

  it('handles PDF/DOCX/XLSX/ICS exports, batch downloads, JBox cloud upload and preferences', async () => {
    vi.mocked(runtime.native).mockResolvedValue({});
    vi.mocked(runtime.api).mockResolvedValue({ uploaded: true });
    vi.mocked(runtime.loadFiles).mockResolvedValue([
      { id: '77', name: '第五章.pptx', kind: 'PPTX', size: '12 MB', updated: '今天', raw: { id: 77 } },
    ]);
    vi.mocked(runtime.enqueueFile).mockResolvedValue({});

    const pdf = await executeClientTool(scope, {
      callId: 'c8',
      name: 'export_local_file',
      arguments: { kind: 'pdf', title: '考前速查', content: '# 重点\n- Buck 变换器', filename: '../../bad/name.pdf' },
    });
    expect(pdf.ok).toBe(true);
    expect(runtime.native).toHaveBeenCalledWith('printHomeworkPdf', expect.objectContaining({ scope, title: '考前速查' }));

    const docx = await executeClientTool(scope, {
      callId: 'c9',
      name: 'export_local_file',
      arguments: { kind: 'docx', filename: '../论文提纲.docx', base64: 'UEsDBAo=' },
    });
    expect(docx.ok).toBe(true);
    expect(docx.filename).toBe('论文提纲.docx');
    expect(docx.savedPath).toBe('下载文件夹/论文提纲.docx');
    expect(runtime.native).toHaveBeenCalledWith(
      'exportFile',
      expect.objectContaining({ base64: 'UEsDBAo=', direct: true }),
    );

    const now = Date.now();
    vi.mocked(runtime.api).mockImplementation(async (action: string, args?: Record<string, unknown>) => {
      if (action === 'courses') {
        return [
          { id: 101, name: '模式识别导论', course_code: 'PR', term: { id: 9, name: '2026-2027-1', start_at: new Date(now - 86400_000).toISOString(), end_at: new Date(now + 86400_000 * 30).toISOString() } },
          { id: 102, name: '往期旧课', course_code: 'OLD', term: { id: 1, name: '2024-2025-1', start_at: '2024-09-01T00:00:00Z', end_at: '2025-01-15T00:00:00Z' } },
        ];
      }
      if (action === 'assignments') {
        expect(args?.courseId).toBe(101);
        return [
          { id: 501, name: '实验三', due_at: new Date(now + 3600_000 * 5).toISOString(), submission: { workflow_state: 'unsubmitted' }, submission_types: ['online_upload'] },
        ];
      }
      return {};
    });
    const scopedOverview = await executeClientTool(scope, {
      callId: 'c9b',
      name: 'workspace_query',
      arguments: { action: 'deadlines_overview' },
    });
    expect(scopedOverview.ok).toBe(true);
    expect(scopedOverview.totalCourses).toBe(2);
    expect(scopedOverview.scannedCourses).toBe(1);
    expect(scopedOverview.skippedArchived).toBe(1);
    expect(scopedOverview.pendingCount).toBe(1);
    vi.mocked(runtime.api).mockResolvedValue({ uploaded: true });

    const dl = await executeClientTool(scope, {
      callId: 'c10',
      name: 'download_and_prefs_manage',
      arguments: { action: 'enqueue_files', course_id: '10', file_ids: ['77'] },
    });
    expect(dl.ok).toBe(true);
    expect(runtime.enqueueFile).toHaveBeenCalled();

    const jbox = await executeClientTool(scope, {
      callId: 'c11',
      name: 'download_and_prefs_manage',
      arguments: { action: 'upload_to_jbox', file_id: 77, folder: '期末复习' },
    });
    expect(jbox.ok).toBe(true);
    expect(runtime.api).toHaveBeenCalledWith('cloudUpload', { file: { id: 77 }, folder: '期末复习' });
  });
});
