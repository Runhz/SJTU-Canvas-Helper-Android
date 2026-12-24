import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  buildCompactOutlineManifest,
  parseOutlineResponse,
  parseSlidesFromText,
  readDeckGuide,
} from './deckStudyStore';
import { RichAnswer, linkSlidePages } from './RichAnswer';
import { listNotes } from './studyLibrary';
import { listConversations } from './chatHistory';

vi.mock('./runtime', async original => ({
  ...(await original<typeof import('./runtime')>()),
  NATIVE: true,
  native: vi.fn(),
  api: vi.fn(),
  ai: vi.fn(),
  cancelAi: vi.fn().mockResolvedValue(undefined),
  readPreparedFile: vi.fn(),
}));

vi.mock('./studyAttachments', async original => ({
  ...(await original<typeof import('./studyAttachments')>()),
  prepareSource: vi.fn(),
}));

vi.mock('./cloud/mistakeStore', () => ({
  addCourseMistake: vi.fn().mockResolvedValue({ id: 'mst-test-1' }),
}));

vi.mock('./AiChat', () => ({
  AiChat: ({ context, payload }: { context: string; payload: { args: Record<string, unknown> } }) => (
    <div data-testid="mock-deck-aichat">
      <span>{context}</span>
      <span>{payload.args.deckBranch ? 'branch-ok' : 'no-branch'}</span>
      <span>P{String(payload.args.page || '')}</span>
    </div>
  ),
}));

import * as runtime from './runtime';
import { prepareSource } from './studyAttachments';
import { addCourseMistake } from './cloud/mistakeStore';
import { DeckStudyStudio } from './DeckStudyStudio';

const sampleFile = {
  id: 'deck-file-101',
  name: 'TCP拥塞控制.pdf',
  kind: 'PDF',
  size: '3.2 MB',
  updated: '2026-12-24',
  raw: { id: 101, updatedAt: 'v10', size: 3200000 },
};

const sampleParsedText = [
  '[PDF 第 1 页]',
  'TCP 拥塞控制概览',
  '窗口机制与慢启动动机',
  '',
  '[PDF 第 2 页]',
  '慢启动与阈值 ssthresh',
  '指数增长阶段每 RTT 翻倍',
  '',
  '[PDF 第 3 页]',
  '快重传与快恢复',
  '连续三个重复 ACK 触发 TCP Reno',
].join('\n');

describe('deckStudyStore parsing utilities', () => {
  it('parses [PDF 第 N 页] markers and pads missing scanned pages', () => {
    const slides = parseSlidesFromText(sampleParsedText, 4);
    expect(slides).toHaveLength(4);
    expect(slides[0].page).toBe(1);
    expect(slides[0].title).toContain('TCP 拥塞控制概览');
    expect(slides[3].page).toBe(4);
    expect(slides[3].title).toContain('图像页');
    expect(slides[3].text).toBe('');
  });

  it('parses [幻灯片 N] markers for PPTX', () => {
    const ppt = '[幻灯片 1]\n神经网络导论\n感知机定义\n\n[幻灯片 2]\n反向传播\n链式法则梯度流';
    const slides = parseSlidesFromText(ppt);
    expect(slides).toHaveLength(2);
    expect(slides[1].title).toBe('反向传播');
  });

  it('splits unmarked markdown/docx text into virtual slides', () => {
    const md = '# 第一章\n这里介绍基础知识。\n\n# 第二章\n这里展开推导细节。';
    const slides = parseSlidesFromText(md);
    expect(slides.length).toBeGreaterThanOrEqual(2);
    expect(slides[0].title).toContain('第一章');
  });

  it('builds compact outline manifest within budget', () => {
    const slides = parseSlidesFromText(sampleParsedText);
    const manifest = buildCompactOutlineManifest(slides, 200);
    expect(manifest).toContain('P1 |');
    expect(manifest).toContain('P3 |');
    expect(manifest.length).toBeLessThanOrEqual(200);
  });

  it('parses fenced JSON outline and clamps out-of-range pages', () => {
    const slides = parseSlidesFromText(sampleParsedText);
    const raw = '```json\n{"sections":[{"title":"概览","summary":"背景","pageStart":0,"pageEnd":2,"keyTerms":["TCP","慢启动"]},{"title":"恢复","summary":"Reno","pageStart":3,"pageEnd":99,"keyTerms":["ACK"]}]}\n```';
    const sections = parseOutlineResponse(raw, slides);
    expect(sections).toHaveLength(2);
    expect(sections[0].pageStart).toBe(1);
    expect(sections[0].pageEnd).toBe(2);
    expect(sections[1].pageEnd).toBe(3);
  });

  it('falls back cleanly when outline JSON is malformed', () => {
    const slides = parseSlidesFromText(sampleParsedText);
    const sections = parseOutlineResponse('not json at all', slides);
    expect(sections.length).toBeGreaterThanOrEqual(1);
    expect(sections[0].pageStart).toBe(1);
    expect(sections.at(-1)?.pageEnd).toBe(3);
  });
});

describe('RichAnswer clickable slide page chips', () => {
  afterEach(() => cleanup());

  it('converts [P#] and [第 N 页] outside code/math into links', () => {
    const out = linkSlidePages('请看 [P2] 和 [第 3 页]，以及范围 [P1–P3]，忽略 `[P9]`。');
    expect(out).toContain('[P2](#slide-page=2)');
    expect(out).toContain('[第 3 页](#slide-page=3)');
    expect(out).toContain('[P1–P3](#slide-page=1)');
    expect(out).toContain('`[P9]`');
  });

  it('renders interactive chips when onPage is provided', () => {
    const onPage = vi.fn();
    render(<RichAnswer text="核心公式见 [P2] 与 [第 3 页]。" onPage={onPage} />);
    fireEvent.click(screen.getByRole('button', { name: 'P2' }));
    expect(onPage).toHaveBeenCalledWith(2);
    fireEvent.click(screen.getByRole('button', { name: '第 3 页' }));
    expect(onPage).toHaveBeenCalledWith(3);
  });

  it('leaves [P2] untouched when onPage is omitted', () => {
    render(<RichAnswer text="核心公式见 [P2]。" />);
    expect(screen.queryByRole('button', { name: 'P2' })).toBeNull();
  });
});

describe('DeckStudyStudio workflow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal('requestAnimationFrame', (fn: () => void) => setTimeout(fn, 0));
    vi.stubGlobal('cancelAnimationFrame', clearTimeout);
    vi.mocked(prepareSource).mockResolvedValue({ id: 'prep-101', name: sampleFile.name } as never);
    vi.mocked(runtime.native).mockImplementation(async method => {
      if (method === 'studyStageForAi') return { path: '/tmp/tcp.pdf' } as never;
      if (method === 'documentInfo') return { pages: 3 } as never;
      if (method === 'documentPage') return { image: 'data:image/jpeg;base64,YWJj' } as never;
      return {} as never;
    });
    vi.mocked(runtime.readPreparedFile).mockResolvedValue({ name: sampleFile.name, text: sampleParsedText });
    vi.mocked(runtime.ai).mockImplementation(async (_mode, _args, prompt, onText) => {
      if (prompt.includes('严格只输出一段合法 JSON')) {
        const out = JSON.stringify({
          sections: [
            {
              title: '拥塞窗口与慢启动',
              summary: '理解慢启动为何指数增长。',
              pageStart: 1,
              pageEnd: 2,
              keyTerms: ['慢启动', 'ssthresh'],
            },
            {
              title: '快重传与快恢复',
              summary: '掌握三个重复 ACK 触发机制。',
              pageStart: 3,
              pageEnd: 3,
              keyTerms: ['TCP Reno'],
            },
          ],
        });
        onText(out);
        return out;
      }
      const lecture = '先建立直觉：发送方不知道网络容量，因此从低速探测开始 [P2]。\n\n### 核心要点与易错提示\n- 慢启动按指数增长，不要误认为是线性增长 [P2]。';
      onText(lecture);
      return lecture;
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('keeps zero AI calls on open, supports manual outline, section lecture, page jump, note, mistake, and branch', async () => {
    const scope = `deck-test-${Date.now()}`;
    render(
      <DeckStudyStudio
        scope={scope}
        accountId="acc-1"
        courseId="net-1"
        courseName="计算机网络"
        file={sampleFile}
        onExit={() => {}}
      />,
    );

    // Local parse completes with ZERO AI calls
    expect(await screen.findByText(/已本地解析 3 页 · 0 Token 消耗/)).toBeTruthy();
    expect(runtime.ai).not.toHaveBeenCalled();

    // Manual click to generate outline
    fireEvent.click(screen.getByRole('button', { name: '生成章节大纲' }));
    expect((await screen.findAllByText('理解慢启动为何指数增长。')).length).toBeGreaterThanOrEqual(1);
    expect(runtime.ai).toHaveBeenCalledTimes(1);

    // Manual click to generate first chapter lecture
    fireEvent.click(screen.getAllByRole('button', { name: '精讲本章' })[0]);
    expect(await screen.findByText(/发送方不知道网络容量/)).toBeTruthy();
    expect(runtime.ai).toHaveBeenCalledTimes(2);

    // Clickable [P2] jumps slide to page 2
    const pageChip = screen.getAllByRole('button', { name: 'P2' }).find(btn => btn.classList.contains('slide-page-chip'));
    expect(pageChip).toBeTruthy();
    fireEvent.click(pageChip!);
    await waitFor(() => expect((screen.getByLabelText('当前页码') as HTMLInputElement).value).toBe('2'));

    // Save section as StudyNote
    fireEvent.click(screen.getByRole('button', { name: '存为本页笔记' }));
    expect(await screen.findByRole('button', { name: '已存笔记' })).toBeTruthy();
    const notes = await listNotes(scope);
    expect(notes.length).toBe(1);
    expect(notes[0].page).toBe(2);

    // Save pitfall to CourseMistakeNotebook
    fireEvent.click(screen.getByRole('button', { name: '记入错题/易错点' }));
    fireEvent.click(screen.getByRole('button', { name: '保存至错题本' }));
    await waitFor(() => expect(addCourseMistake).toHaveBeenCalledTimes(1));

    // Create scoped branch conversation and switch to real AiChat slot
    fireEvent.click(screen.getAllByRole('button', { name: '支线追问' })[0]);
    expect(await screen.findByTestId('mock-deck-aichat')).toBeTruthy();
    expect(screen.getByText('branch-ok')).toBeTruthy();

    const convs = await listConversations(scope);
    expect(convs.some(c => c.payload.args.deckBranch === true)).toBe(true);

    // Persisted guide keeps outline + lecture + branch ref
    const saved = await readDeckGuide(scope, sampleFile.id, 'v10:3200000');
    expect(saved?.sections[0].lectureMarkdown).toContain('慢启动');
    expect(saved?.sections[0].branches.length).toBe(1);
  });
});
