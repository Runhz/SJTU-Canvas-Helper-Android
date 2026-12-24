import {
  listWorkspaceRecords,
  readWorkspaceRecord,
  updateWorkspaceRecord,
  writeWorkspaceRecord,
} from './workspaceStore';

export type DeckSectionStatus = 'not_started' | 'studying' | 'completed' | 'review';
export type DeckLectureStyle = 'intuition' | 'inventor' | 'exam' | 'rigorous';

export interface DeckSlide {
  page: number;
  title: string;
  text: string;
}

export interface DeckBranchRef {
  conversationId: string;
  title: string;
  page: number;
  sectionId?: string;
  hasCrop?: boolean;
  createdAt: number;
}

export interface DeckSection {
  id: string;
  order: number;
  title: string;
  summary: string;
  pageStart: number;
  pageEnd: number;
  keyTerms: string[];
  status: DeckSectionStatus;
  lectureMarkdown?: string;
  lectureStyle?: DeckLectureStyle;
  generatedAt?: number;
  branches: DeckBranchRef[];
}

export interface DeckStudyGuide {
  id: string;
  scope: string;
  courseId: string;
  courseName: string;
  fileId: string;
  fileName: string;
  fileVersion: string;
  ext: string;
  preparedId?: string;
  totalPages: number;
  slides: DeckSlide[];
  outlineGeneratedAt?: number;
  defaultStyle: DeckLectureStyle;
  sections: DeckSection[];
  activeSectionId?: string;
  lastPage: number;
  updatedAt: number;
}

export const DECK_STUDY_KIND = 'deck-study-guide';
export const DECK_SUPPORTED_EXTS = new Set(['pdf', 'pptx', 'docx', 'md', 'txt']);

export interface DeckStyleOption {
  id: DeckLectureStyle;
  label: string;
  desc: string;
  promptRule: string;
}

export const DECK_STYLE_OPTIONS: readonly DeckStyleOption[] = [
  {
    id: 'intuition',
    label: '通俗直觉',
    desc: '先建立画面感，再讲机制与细节',
    promptRule: '用清晰直觉和贴近生活的类比先建立整体图景，再自然过渡到术语、机制与核心结论，避免生硬照搬原文。',
  },
  {
    id: 'inventor',
    label: '发明家推导',
    desc: '从原始困境出发一步步构造解法',
    promptRule: '像学科发明家一样讲解：先抛出原方案解决不了的痛点，再展示设计动机、权衡取舍，逐步构造出本章核心定理或方法。',
  },
  {
    id: 'exam',
    label: '考前速通',
    desc: '紧扣考点、常考题型与高频陷阱',
    promptRule: '面向高效复习与应试：提炼必考定义、结论适用前提、典型解题套路，并用醒目方式标出最容易失分的陷阱与对比项。',
  },
  {
    id: 'rigorous',
    label: '严谨公式',
    desc: '逐项拆解符号、假设与关键推导',
    promptRule: '保持学术严谨性：明确定义每个符号、维度与成立前提，对关键公式给出逐行变换说明和边界条件检验，用规范 LaTeX 排版。',
  },
];

export const DECK_STATUS_META: Record<DeckSectionStatus, { label: string; short: string }> = {
  not_started: { label: '未开始', short: '未开始' },
  studying: { label: '学习中', short: '学习中' },
  completed: { label: '已完成', short: '已完成' },
  review: { label: '需复习', short: '需复习' },
};

export function deckFileExt(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  return dot >= 0 ? fileName.slice(dot + 1).toLowerCase() : '';
}

export function isDeckStudySupported(fileName: string): boolean {
  return DECK_SUPPORTED_EXTS.has(deckFileExt(fileName));
}

export function deckGuideId(fileId: string, version: string): string {
  return `${fileId}:${version || 'v0'}`;
}

export function getDeckStyleOption(style?: DeckLectureStyle): DeckStyleOption {
  return DECK_STYLE_OPTIONS.find(item => item.id === style) ?? DECK_STYLE_OPTIONS[0];
}

function cleanSlideLine(raw: string): string {
  return raw.replace(/\s+/g, ' ').replace(/^[\s•·▪◦\-*—–]+/, '').trim();
}

function inferSlideTitle(body: string, page: number): string {
  const lines = body
    .split(/\r?\n/)
    .map(cleanSlideLine)
    .filter(line => line.length >= 2 && !/^\d+\s*(?:\/\s*\d+)?$/.test(line));
  const heading = lines.find(line => line.startsWith('#'));
  const candidate = (heading ? heading.replace(/^#+\s*/, '') : lines[0]) || '';
  if (!candidate) return `第 ${page} 页`;
  return candidate.length > 42 ? `${candidate.slice(0, 41)}…` : candidate;
}

function splitUnmarkedText(text: string): DeckSlide[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];

  const headingMatches = [...normalized.matchAll(/^#{1,3}\s+.+$/gm)];
  if (headingMatches.length >= 2) {
    const slides: DeckSlide[] = [];
    if (headingMatches[0].index && headingMatches[0].index > 0) {
      const lead = normalized.slice(0, headingMatches[0].index).trim();
      if (lead) {
        slides.push({ page: slides.length + 1, title: inferSlideTitle(lead, slides.length + 1), text: lead });
      }
    }
    for (let i = 0; i < headingMatches.length; i++) {
      const start = headingMatches[i].index ?? 0;
      const end = headingMatches[i + 1]?.index ?? normalized.length;
      const chunk = normalized.slice(start, end).trim();
      if (!chunk) continue;
      if (chunk.length <= 1400) {
        slides.push({ page: slides.length + 1, title: inferSlideTitle(chunk, slides.length + 1), text: chunk });
      } else {
        const subChunks = chunkBySize(chunk, 950);
        for (const sub of subChunks) {
          slides.push({ page: slides.length + 1, title: inferSlideTitle(sub, slides.length + 1), text: sub });
        }
      }
    }
    if (slides.length) return slides;
  }

  return chunkBySize(normalized, 900).map((chunk, idx) => ({
    page: idx + 1,
    title: inferSlideTitle(chunk, idx + 1),
    text: chunk,
  }));
}

function chunkBySize(text: string, target: number): string[] {
  const paragraphs = text.split(/\n{2,}/).map(p => p.trim()).filter(Boolean);
  const chunks: string[] = [];
  let buf = '';
  for (const para of paragraphs) {
    if (para.length > target * 1.4) {
      if (buf) {
        chunks.push(buf);
        buf = '';
      }
      for (let i = 0; i < para.length; i += target) {
        chunks.push(para.slice(i, i + target).trim());
      }
      continue;
    }
    if (buf && buf.length + para.length + 2 > target) {
      chunks.push(buf);
      buf = para;
    } else {
      buf = buf ? `${buf}\n\n${para}` : para;
    }
  }
  if (buf) chunks.push(buf);
  return chunks.filter(Boolean);
}

export function parseSlidesFromText(text: string, knownTotalPages?: number): DeckSlide[] {
  const normalized = String(text || '').replace(/\r\n/g, '\n');
  const markerRe = /^\[(?:PDF 第 (\d+) 页|幻灯片 (\d+))\][ \t]*$/gm;
  const matches = [...normalized.matchAll(markerRe)];
  const map = new Map<number, DeckSlide>();

  if (matches.length > 0) {
    let maxSeen = 0;
    for (let i = 0; i < matches.length; i++) {
      const page = Number(matches[i][1] || matches[i][2]);
      if (!Number.isInteger(page) || page < 1) continue;
      if (page > maxSeen) maxSeen = page;
      const start = (matches[i].index ?? 0) + matches[i][0].length;
      const end = matches[i + 1]?.index ?? normalized.length;
      const body = normalized.slice(start, end).trim();
      map.set(page, {
        page,
        title: body ? inferSlideTitle(body, page) : `第 ${page} 页（图像页）`,
        text: body,
      });
    }
    const total = Math.max(maxSeen, knownTotalPages && knownTotalPages > 0 ? knownTotalPages : 0);
    const out: DeckSlide[] = [];
    for (let p = 1; p <= total; p++) {
      out.push(
        map.get(p) ?? {
          page: p,
          title: `第 ${p} 页（图像页）`,
          text: '',
        },
      );
    }
    return out;
  }

  const unmarked = splitUnmarkedText(normalized);
  if (unmarked.length > 0) {
    if (knownTotalPages && knownTotalPages > unmarked.length) {
      const out = [...unmarked];
      for (let p = unmarked.length + 1; p <= knownTotalPages; p++) {
        out.push({ page: p, title: `第 ${p} 页（图像页）`, text: '' });
      }
      return out;
    }
    return unmarked;
  }

  if (knownTotalPages && knownTotalPages > 0) {
    return Array.from({ length: knownTotalPages }, (_, i) => ({
      page: i + 1,
      title: `第 ${i + 1} 页（图像页）`,
      text: '',
    }));
  }

  return [];
}

export function buildCompactOutlineManifest(slides: DeckSlide[], maxChars = 14000): string {
  if (!slides.length) return '';
  const perSlideBudget = slides.length > 60 ? 70 : slides.length > 30 ? 110 : 140;
  const lines = slides.map(slide => {
    const bodySnippet = slide.text
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, perSlideBudget);
    const title = slide.title.replace(/\s+/g, ' ').trim();
    return `P${slide.page} | ${title}${bodySnippet && bodySnippet !== title ? ` | ${bodySnippet}` : ''}`;
  });
  let joined = lines.join('\n');
  if (joined.length <= maxChars) return joined;

  // Smoothly tighten snippet length while preserving every page line if possible.
  const lineBudget = Math.max(18, Math.floor((maxChars - slides.length) / slides.length));
  joined = lines.map(line => (line.length > lineBudget ? `${line.slice(0, lineBudget - 1)}…` : line)).join('\n');
  return joined.slice(0, maxChars);
}

function buildFallbackSections(slides: DeckSlide[]): DeckSection[] {
  const total = Math.max(1, slides.length);
  const chunkSize = total <= 6 ? Math.max(2, Math.ceil(total / 2)) : total <= 16 ? 4 : total <= 36 ? 6 : 8;
  const sections: DeckSection[] = [];
  for (let start = 1; start <= total; start += chunkSize) {
    const end = Math.min(total, start + chunkSize - 1);
    const slice = slides.slice(start - 1, end);
    const lead = slice.find(s => s.text.trim()) || slice[0];
    const order = sections.length + 1;
    const rawTitle = lead?.title && !/^第 \d+ 页/.test(lead.title) ? lead.title : `第 ${start}–${end} 页`;
    const keyTerms = slice
      .map(s => s.title)
      .filter(t => t && !/^第 \d+ 页/.test(t) && t !== rawTitle)
      .slice(0, 3)
      .map(t => (t.length > 14 ? `${t.slice(0, 13)}…` : t));
    sections.push({
      id: `sec-${order}-${start}-${end}`,
      order,
      title: rawTitle.slice(0, 36),
      summary: `覆盖第 ${start}–${end} 页内容，点击下方按钮生成本节精讲。`,
      pageStart: start,
      pageEnd: end,
      keyTerms,
      status: 'not_started',
      branches: [],
    });
  }
  return sections;
}

function extractJsonCandidate(raw: string): unknown {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [fenced?.[1]?.trim(), trimmed];
  for (const text of candidates) {
    if (!text) continue;
    try {
      return JSON.parse(text);
    } catch {
      const objStart = text.indexOf('{');
      const objEnd = text.lastIndexOf('}');
      if (objStart >= 0 && objEnd > objStart) {
        try {
          return JSON.parse(text.slice(objStart, objEnd + 1));
        } catch {
          // continue
        }
      }
      const arrStart = text.indexOf('[');
      const arrEnd = text.lastIndexOf(']');
      if (arrStart >= 0 && arrEnd > arrStart) {
        try {
          return JSON.parse(text.slice(arrStart, arrEnd + 1));
        } catch {
          // continue
        }
      }
    }
  }
  return null;
}

export function parseOutlineResponse(raw: string, slides: DeckSlide[]): DeckSection[] {
  const total = slides.length;
  if (total === 0) return [];

  const parsed = extractJsonCandidate(raw);
  const list = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { sections?: unknown[] }).sections)
      ? (parsed as { sections: unknown[] }).sections
      : [];

  const normalized: DeckSection[] = [];
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const rawStart = Number(rec.pageStart ?? rec.startPage ?? rec.start_page ?? rec.from ?? NaN);
    const rawEnd = Number(rec.pageEnd ?? rec.endPage ?? rec.end_page ?? rec.to ?? rawStart);
    if (!Number.isFinite(rawStart)) continue;
    const pageStart = Math.max(1, Math.min(total, Math.round(rawStart)));
    const pageEnd = Math.max(pageStart, Math.min(total, Math.round(Number.isFinite(rawEnd) && rawEnd > 0 ? rawEnd : pageStart)));
    const title = String(rec.title ?? '').replace(/\s+/g, ' ').trim();
    if (!title) continue;
    const summary = String(rec.summary ?? rec.overview ?? '').replace(/\s+/g, ' ').trim() || `涵盖第 ${pageStart}–${pageEnd} 页的核心内容。`;
    const keyTerms = Array.isArray(rec.keyTerms ?? rec.key_terms ?? rec.keywords)
      ? ((rec.keyTerms ?? rec.key_terms ?? rec.keywords) as unknown[])
          .map(t => String(t ?? '').replace(/\s+/g, ' ').trim())
          .filter(Boolean)
          .slice(0, 4)
      : [];
    normalized.push({
      id: `sec-${normalized.length + 1}-${pageStart}-${pageEnd}`,
      order: normalized.length + 1,
      title: title.slice(0, 48),
      summary: summary.slice(0, 140),
      pageStart,
      pageEnd,
      keyTerms,
      status: 'not_started',
      branches: [],
    });
  }

  if (!normalized.length) return buildFallbackSections(slides);

  normalized.sort((a, b) => a.pageStart - b.pageStart || a.pageEnd - b.pageEnd);
  return normalized.map((sec, idx) => ({
    ...sec,
    order: idx + 1,
    id: `sec-${idx + 1}-${sec.pageStart}-${sec.pageEnd}`,
  }));
}

export function buildSectionSlideContext(guide: DeckStudyGuide, section: DeckSection, maxChars = 22000): string {
  const prev = guide.sections.find(s => s.order === section.order - 1);
  const next = guide.sections.find(s => s.order === section.order + 1);
  const head = [
    `课件：《${guide.fileName}》（共 ${guide.totalPages} 页）`,
    `当前章节：第 ${section.order} 章「${section.title}」（P${section.pageStart}–P${section.pageEnd}）`,
    `本章概述：${section.summary}`,
    section.keyTerms.length ? `核心术语：${section.keyTerms.join('、')}` : '',
    prev ? `上一章：${prev.title}（P${prev.pageStart}–P${prev.pageEnd}）` : '',
    next ? `下一章：${next.title}（P${next.pageStart}–P${next.pageEnd}）` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const slice = guide.slides.filter(s => s.page >= section.pageStart && s.page <= section.pageEnd);
  const bodyBudget = Math.max(2000, maxChars - head.length - 120);
  const perPageBudget = Math.max(280, Math.floor(bodyBudget / Math.max(1, slice.length)));
  const slideBlocks = slice.map(slide => {
    const content = slide.text.trim();
    const body = content
      ? content.length > perPageBudget
        ? `${content.slice(0, perPageBudget)}…`
        : content
      : '（本页文字层为空，可能为纯图像、公式截图或图表页；请结合前后页脉络提示要点，勿编造未见细节）';
    return `[P${slide.page}] ${slide.title}\n${body}`;
  });

  return `${head}\n\n${slideBlocks.join('\n\n')}`.slice(0, maxChars);
}

export function buildScopedBranchContext(
  guide: DeckStudyGuide,
  section: DeckSection | undefined,
  page: number,
): string {
  const slide = guide.slides.find(s => s.page === page);
  const prev = guide.slides.find(s => s.page === page - 1);
  const next = guide.slides.find(s => s.page === page + 1);
  const parts: string[] = [
    `【课件伴学支线上下文】`,
    `课件：《${guide.fileName}》（共 ${guide.totalPages} 页）`,
    `当前定位：第 ${page} 页（[P${page}]）`,
  ];
  if (section) {
    parts.push(`所属章节：第 ${section.order} 章「${section.title}」（P${section.pageStart}–P${section.pageEnd}）`);
    parts.push(`章节概述：${section.summary}`);
    if (section.lectureMarkdown) {
      const excerpt = section.lectureMarkdown.trim().slice(0, 1200);
      parts.push(`本章已生成精讲摘录：\n${excerpt}${section.lectureMarkdown.length > 1200 ? '…' : ''}`);
    }
  }
  if (prev) parts.push(`上一页标题：[P${prev.page}] ${prev.title}`);
  if (next) parts.push(`下一页标题：[P${next.page}] ${next.title}`);
  if (slide) {
    parts.push(`当前页原文（[P${slide.page}]）：\n${slide.text.trim() || '（本页无文本层，请重点结合用户框选截图理解）'}`);
  }
  return parts.join('\n\n');
}

export function guideProgress(guide?: DeckStudyGuide | null): {
  total: number;
  generated: number;
  completed: number;
  studying: number;
  review: number;
} {
  if (!guide || !guide.sections.length) {
    return { total: 0, generated: 0, completed: 0, studying: 0, review: 0 };
  }
  let generated = 0;
  let completed = 0;
  let studying = 0;
  let review = 0;
  for (const s of guide.sections) {
    if (s.lectureMarkdown && s.lectureMarkdown.trim()) generated++;
    if (s.status === 'completed') completed++;
    else if (s.status === 'studying') studying++;
    else if (s.status === 'review') review++;
  }
  return { total: guide.sections.length, generated, completed, studying, review };
}

export async function readDeckGuide(
  scope: string,
  fileId: string,
  version: string,
): Promise<DeckStudyGuide | undefined> {
  if (!scope || !fileId) return undefined;
  return readWorkspaceRecord<DeckStudyGuide>(scope, DECK_STUDY_KIND, deckGuideId(fileId, version));
}

export async function saveDeckGuide(guide: DeckStudyGuide): Promise<DeckStudyGuide> {
  const next: DeckStudyGuide = { ...guide, updatedAt: Date.now() };
  await writeWorkspaceRecord(next.scope, DECK_STUDY_KIND, next.id, next);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('yansi-deck-updated', { detail: { scope: next.scope, guideId: next.id, fileId: next.fileId } }));
  }
  return next;
}

export async function patchDeckGuide(
  scope: string,
  guideId: string,
  updater: (current: DeckStudyGuide) => DeckStudyGuide,
): Promise<DeckStudyGuide | undefined> {
  const updated = await updateWorkspaceRecord<DeckStudyGuide>(scope, DECK_STUDY_KIND, guideId, current => {
    if (!current) return undefined;
    return { ...updater(current), updatedAt: Date.now() };
  });
  if (updated && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('yansi-deck-updated', { detail: { scope, guideId, fileId: updated.fileId } }));
  }
  return updated;
}

export async function updateDeckSection(
  scope: string,
  guideId: string,
  sectionId: string,
  patch: Partial<DeckSection>,
): Promise<DeckStudyGuide | undefined> {
  return patchDeckGuide(scope, guideId, current => ({
    ...current,
    sections: current.sections.map(sec => (sec.id === sectionId ? { ...sec, ...patch } : sec)),
  }));
}

export async function attachBranchToDeck(
  scope: string,
  guideId: string,
  sectionId: string | undefined,
  branch: DeckBranchRef,
): Promise<DeckStudyGuide | undefined> {
  return patchDeckGuide(scope, guideId, current => {
    const targetId = sectionId || current.sections.find(s => branch.page >= s.pageStart && branch.page <= s.pageEnd)?.id || current.sections[0]?.id;
    if (!targetId) return current;
    return {
      ...current,
      sections: current.sections.map(sec => {
        if (sec.id !== targetId) return sec;
        const existing = sec.branches.filter(b => b.conversationId !== branch.conversationId);
        return { ...sec, branches: [{ ...branch, sectionId: targetId }, ...existing] };
      }),
    };
  });
}

export async function listDeckGuides(scope: string): Promise<DeckStudyGuide[]> {
  if (!scope) return [];
  const rows = await listWorkspaceRecords<DeckStudyGuide>(scope, DECK_STUDY_KIND);
  return rows.map(r => r.value).sort((a, b) => b.updatedAt - a.updatedAt);
}
