import type { CourseFile } from './domain';
import * as runtime from './runtime';
import { fileSource, prepareSource } from './studyAttachments';
import { fileVersion } from './studyLibrary';
import { cloudApi, streamCloudChat } from './cloud/cloudApi';
import { activeCloudPack, getCloudState } from './cloud/cloudStore';
import {
  deckFileExt,
  deckGuideId,
  getDeckStyleOption,
  buildCompactOutlineManifest,
  buildSectionSlideContext,
  parseOutlineResponse,
  parseSlidesFromText,
  readDeckGuide,
  saveDeckGuide,
  updateDeckSection,
  type DeckLectureStyle,
  type DeckStudyGuide,
} from './deckStudyStore';

export interface DeckSectionJobState {
  status: 'streaming' | 'error';
  streamText: string;
  phase: string;
  error?: string;
  requestId: string;
  style: DeckLectureStyle;
  startedAt: number;
}

export interface DeckJobState {
  scope: string;
  fileName: string;
  preparing: boolean;
  preparePhase: string;
  prepareError: string;
  outlining: boolean;
  outlinePhase: string;
  outlineStream: string;
  outlineError: string;
  outlineRequestId?: string;
  outlineStartedAt?: number;
  sections: Record<string, DeckSectionJobState>;
}

const EMPTY_JOB: DeckJobState = Object.freeze({
  scope: '',
  fileName: '',
  preparing: false,
  preparePhase: '',
  prepareError: '',
  outlining: false,
  outlinePhase: '',
  outlineStream: '',
  outlineError: '',
  sections: Object.freeze({}),
});

const jobStates = new Map<string, DeckJobState>();
const abortControllers = new Map<string, AbortController>();
const listeners = new Set<() => void>();

function notifyListeners() {
  for (const fn of [...listeners]) {
    try {
      fn();
    } catch {
      // Keep store broadcasts isolated.
    }
  }
}

function dispatchDeckNotice(message: string) {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('yansi-deck-notify', { detail: { message } }));
  }
}

function cleanErr(err: unknown): string {
  return String(err instanceof Error ? err.message : err).replace(/^(?:Error|TypeError):\s*/, '');
}

function updateJob(guideId: string, meta: { scope: string; fileName: string }, patch: (prev: DeckJobState) => DeckJobState) {
  const prev = jobStates.get(guideId) ?? { ...EMPTY_JOB, scope: meta.scope, fileName: meta.fileName, sections: {} };
  const next = patch({ ...prev, scope: meta.scope || prev.scope, fileName: meta.fileName || prev.fileName });
  jobStates.set(guideId, next);
  notifyListeners();
}

export function subscribeDeckJobs(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getDeckJobState(guideId: string): DeckJobState {
  return jobStates.get(guideId) ?? EMPTY_JOB;
}

export interface ActiveDeckJobSummary {
  key: string;
  guideId: string;
  sectionId?: string;
  fileName: string;
  label: string;
  phase: string;
  startedAt: number;
}

export function listActiveDeckJobs(scope: string): ActiveDeckJobSummary[] {
  const list: ActiveDeckJobSummary[] = [];
  for (const [guideId, state] of jobStates.entries()) {
    if (state.scope !== scope) continue;
    if (state.outlining) {
      list.push({
        key: `${guideId}:outline`,
        guideId,
        fileName: state.fileName,
        label: `生成章节大纲 · ${state.fileName}`,
        phase: state.outlinePhase || '正在分析目录',
        startedAt: state.outlineStartedAt || Date.now(),
      });
    }
    for (const [sectionId, sec] of Object.entries(state.sections)) {
      if (sec.status === 'streaming') {
        list.push({
          key: `${guideId}:${sectionId}`,
          guideId,
          sectionId,
          fileName: state.fileName,
          label: `精讲章节 · ${state.fileName}`,
          phase: sec.phase || '正在生成精讲',
          startedAt: sec.startedAt,
        });
      }
    }
  }
  return list.sort((a, b) => b.startedAt - a.startedAt);
}

async function runTextCompletion(
  params: {
    mode: string;
    title: string;
    text: string;
    courseId: string;
    prompt: string;
    requestId: string;
    signal: AbortSignal;
    onChunk: (delta: string) => void;
    onPhase: (phase: string) => void;
  },
): Promise<string> {
  if (runtime.NATIVE) {
    return runtime.ai(
      params.mode,
      { title: params.title, text: params.text, readMode: 'full', courseId: params.courseId },
      params.prompt,
      params.onChunk,
      [],
      { requestId: params.requestId, onPhase: params.onPhase },
    );
  }

  let acc = '';
  let streamError = '';
  const systemText = `${params.prompt}\n\n【参考课件内容】\n${params.text}`;
  const cloudState = getCloudState();
  await streamCloudChat(
    {
      messages: [{ role: 'user', content: systemText }],
      archetype: cloudState.archetype || 'companion',
      channel: cloudState.channel || 'general',
      pack_id: activeCloudPack()?.id || 'standard',
      course_id: params.courseId,
      read_mode: 'full',
      workbench_context: params.title,
    },
    {
      onDelta: delta => {
        acc += delta;
        params.onChunk(delta);
      },
      onToolStatus: evt => {
        if (evt.label) params.onPhase(evt.label);
      },
      onError: message => {
        streamError = message;
      },
    },
    params.signal,
  );
  if (streamError && !acc.trim()) throw new Error(streamError);
  return acc;
}

export async function prepareDeckLocal(input: {
  scope: string;
  accountId?: string;
  courseId: string;
  courseName: string;
  file: CourseFile;
  force?: boolean;
}): Promise<DeckStudyGuide> {
  const { scope, accountId, courseId, courseName, file, force } = input;
  const version = fileVersion(file);
  const id = deckGuideId(file.id, version);
  const meta = { scope, fileName: file.name };

  if (!force) {
    const cached = await readDeckGuide(scope, file.id, version);
    if (cached && cached.slides.length > 0) {
      return cached;
    }
  }

  const key = `${id}:prepare`;
  abortControllers.get(key)?.abort();
  const controller = new AbortController();
  abortControllers.set(key, controller);

  updateJob(id, meta, prev => ({ ...prev, preparing: true, preparePhase: '正在准备本地课件…', prepareError: '' }));

  const ext = deckFileExt(file.name);
  let text = '';
  let preparedId: string | undefined;
  let totalPages: number | undefined;

  try {
    if (runtime.NATIVE) {
      const source = fileSource(file, courseId);
      const item = await prepareSource(source, scope, accountId, controller.signal, phase => {
        updateJob(id, meta, prev => ({ ...prev, preparePhase: phase }));
      });
      preparedId = item.id;
      const name = item.name || file.name;
      const staged = await runtime.native<{ path: string }>('studyStageForAi', { scope, id: item.id });
      if (controller.signal.aborted) throw new Error('已取消本地解析');
      const requestId = `deck-parse-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const onAbort = () => {
        void runtime.cancelAi(requestId).catch(() => {});
      };
      controller.signal.addEventListener('abort', onAbort, { once: true });
      try {
        updateJob(id, meta, prev => ({ ...prev, preparePhase: '正在本地分页提取文字（0 Token）…' }));
        const parsed = await runtime.readPreparedFile(staged.path, name, requestId, phase => {
          updateJob(id, meta, prev => ({ ...prev, preparePhase: phase }));
        });
        text = parsed.text || '';
      } catch (err) {
        if (!(ext === 'pdf' && String(err).includes('[NO_TEXT]'))) throw err;
      } finally {
        controller.signal.removeEventListener('abort', onAbort);
      }

      if (ext === 'pdf') {
        try {
          const info = await runtime.native<{ pages: number }>('documentInfo', { scope, id: item.id });
          if (info && Number.isInteger(info.pages) && info.pages > 0) totalPages = info.pages;
        } catch {
          // Keep text-based page count when documentInfo fails.
        }
      }
    } else {
      updateJob(id, meta, prev => ({ ...prev, preparePhase: '正在读取课件分页信息…' }));
      const docId = file.docId || String(file.id);
      try {
        const previewMeta = await cloudApi.getDocPreview(docId, undefined, controller.signal);
        if (previewMeta?.total_pages && previewMeta.total_pages > 0) {
          totalPages = previewMeta.total_pages;
          const cap = Math.min(totalPages, 20);
          const chunks: string[] = [];
          for (let p = 1; p <= cap; p++) {
            if (controller.signal.aborted) throw new Error('已取消读取');
            try {
              const pageRes = await cloudApi.readDocPageText(docId, p);
              const marker = ext === 'pdf' ? `[PDF 第 ${p} 页]` : `[幻灯片 ${p}]`;
              chunks.push(`${marker}\n${pageRes.text || ''}`);
            } catch {
              // Skip unreadable individual page.
            }
          }
          text = chunks.join('\n\n');
        }
      } catch {
        // Offline/demo fallback below.
      }
      if (!text.trim() && !totalPages) {
        text = `[幻灯片 1]\n${file.name}\n\n当前为离线预览环境，暂无本地提取文本。你仍可手动在「砚思追问」中上传截图或直接提问。`;
      }
    }

    const slides = parseSlidesFromText(text, totalPages);
    if (!slides.length) {
      throw new Error('未能从该课件提取到页面内容');
    }

    const existing = await readDeckGuide(scope, file.id, version);
    const guide: DeckStudyGuide = {
      id,
      scope,
      courseId,
      courseName,
      fileId: file.id,
      fileName: file.name,
      fileVersion: version,
      ext,
      preparedId: preparedId ?? existing?.preparedId,
      totalPages: Math.max(slides.length, totalPages || 0),
      slides,
      outlineGeneratedAt: existing?.outlineGeneratedAt,
      defaultStyle: existing?.defaultStyle ?? 'intuition',
      sections: existing?.sections ?? [],
      activeSectionId: existing?.activeSectionId,
      lastPage: existing?.lastPage && existing.lastPage <= slides.length ? existing.lastPage : 1,
      updatedAt: Date.now(),
    };
    const saved = await saveDeckGuide(guide);
    updateJob(id, meta, prev => ({ ...prev, preparing: false, preparePhase: '', prepareError: '' }));
    return saved;
  } catch (err) {
    const msg = cleanErr(err);
    updateJob(id, meta, prev => ({ ...prev, preparing: false, preparePhase: '', prepareError: msg }));
    throw err;
  } finally {
    abortControllers.delete(key);
  }
}

export async function startOutlineJob(guide: DeckStudyGuide, style: DeckLectureStyle): Promise<DeckStudyGuide | undefined> {
  const key = `${guide.id}:outline`;
  if (jobStates.get(guide.id)?.outlining) return undefined;

  const meta = { scope: guide.scope, fileName: guide.fileName };
  const requestId = `deck-outline-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const controller = new AbortController();
  abortControllers.set(key, controller);

  updateJob(guide.id, meta, prev => ({
    ...prev,
    outlining: true,
    outlinePhase: '正在梳理章节结构…',
    outlineStream: '',
    outlineError: '',
    outlineRequestId: requestId,
    outlineStartedAt: Date.now(),
  }));

  const manifest = buildCompactOutlineManifest(guide.slides);
  const styleOpt = getDeckStyleOption(style);
  const prompt = [
    `请根据以下课件每页的页码、标题和摘要，为《${guide.fileName}》（共 ${guide.totalPages} 页）划分 3 到 10 个逻辑清晰的章节学习大纲。`,
    `讲解风格倾向：${styleOpt.label}（${styleOpt.desc}）。`,
    '要求：',
    '1. 严格只输出一段合法 JSON，不要输出任何额外解释、开场白或 Markdown 文字。',
    '2. JSON 格式：{"sections":[{"title":"章节标题","summary":"一句话说明本章要解决的核心问题","pageStart":1,"pageEnd":5,"keyTerms":["术语1","术语2"]}]}',
    `3. 章节页码须覆盖 1 到 ${guide.totalPages}，按顺序排列且尽量不重叠、不漏页。`,
    '4. title 控制在 24 字以内，summary 控制在 60 字以内，keyTerms 每章 2–4 个。',
  ].join('\n');

  let raw = '';
  let flushTimer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    flushTimer = undefined;
    updateJob(guide.id, meta, prev => ({ ...prev, outlineStream: raw }));
  };

  try {
    const result = await runTextCompletion({
      mode: 'materials',
      title: guide.fileName,
      text: manifest,
      courseId: guide.courseId,
      prompt,
      requestId,
      signal: controller.signal,
      onChunk: delta => {
        raw += delta;
        if (!flushTimer) flushTimer = setTimeout(flush, 80);
      },
      onPhase: phase => {
        updateJob(guide.id, meta, prev => ({ ...prev, outlinePhase: phase || '正在梳理章节结构…' }));
      },
    });
    clearTimeout(flushTimer);
    if (controller.signal.aborted) return undefined;

    const finalText = (result || raw).trim();
    const parsedSections = parseOutlineResponse(finalText, guide.slides);
    const latest = (await readDeckGuide(guide.scope, guide.fileId, guide.fileVersion)) ?? guide;

    // Preserve any already-generated lectures matching exact page range when regenerating outline.
    const mergedSections = parsedSections.map(sec => {
      const match = latest.sections.find(old => old.pageStart === sec.pageStart && old.pageEnd === sec.pageEnd && old.lectureMarkdown);
      if (!match) return sec;
      return {
        ...sec,
        status: match.status,
        lectureMarkdown: match.lectureMarkdown,
        lectureStyle: match.lectureStyle,
        generatedAt: match.generatedAt,
        branches: match.branches,
      };
    });

    const saved = await saveDeckGuide({
      ...latest,
      defaultStyle: style,
      outlineGeneratedAt: Date.now(),
      sections: mergedSections,
      activeSectionId: latest.activeSectionId && mergedSections.some(s => s.id === latest.activeSectionId)
        ? latest.activeSectionId
        : mergedSections[0]?.id,
    });

    updateJob(guide.id, meta, prev => ({
      ...prev,
      outlining: false,
      outlinePhase: '',
      outlineStream: '',
      outlineError: '',
      outlineRequestId: undefined,
      outlineStartedAt: undefined,
    }));
    dispatchDeckNotice(`《${guide.fileName}》章节大纲已生成（共 ${mergedSections.length} 章）`);
    return saved;
  } catch (err) {
    clearTimeout(flushTimer);
    if (controller.signal.aborted) {
      updateJob(guide.id, meta, prev => ({
        ...prev,
        outlining: false,
        outlinePhase: '',
        outlineStream: '',
        outlineError: '',
        outlineRequestId: undefined,
      }));
      return undefined;
    }
    const msg = cleanErr(err);
    updateJob(guide.id, meta, prev => ({
      ...prev,
      outlining: false,
      outlinePhase: '',
      outlineError: msg,
      outlineRequestId: undefined,
    }));
    throw err;
  } finally {
    abortControllers.delete(key);
  }
}

export async function startSectionLectureJob(
  guide: DeckStudyGuide,
  sectionId: string,
  styleOverride?: DeckLectureStyle,
): Promise<DeckStudyGuide | undefined> {
  const section = guide.sections.find(s => s.id === sectionId);
  if (!section) return undefined;

  const existingJob = jobStates.get(guide.id)?.sections[sectionId];
  if (existingJob?.status === 'streaming') return undefined;

  const style = styleOverride ?? section.lectureStyle ?? guide.defaultStyle ?? 'intuition';
  const styleOpt = getDeckStyleOption(style);
  const meta = { scope: guide.scope, fileName: guide.fileName };
  const key = `${guide.id}:${sectionId}`;
  const requestId = `deck-sec-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const controller = new AbortController();
  abortControllers.set(key, controller);

  updateJob(guide.id, meta, prev => ({
    ...prev,
    sections: {
      ...prev.sections,
      [sectionId]: {
        status: 'streaming',
        streamText: '',
        phase: `正在以「${styleOpt.label}」精讲本章…`,
        requestId,
        style,
        startedAt: Date.now(),
      },
    },
  }));

  const context = buildSectionSlideContext(guide, section);
  const prompt = [
    `你是「砚思」的课件伴学精讲导师，现在只讲解课件《${guide.fileName}》的第 ${section.order} 章「${section.title}」（P${section.pageStart}–P${section.pageEnd}）。`,
    `讲解风格：${styleOpt.label} —— ${styleOpt.promptRule}`,
    '排版与内容要求：',
    '1. 使用清晰易读的中文 Markdown 与规范 LaTeX 公式（行内 `$...$`，块级 `$$...$$`），不要输出寒暄开场白。',
    '2. 每当你解释到某一页的内容、概念、公式或图表时，务必在句中附上可点击页码引用，格式严格为 `[P3]`、`[P5]` 或 `[P4–P6]`。',
    '3. 先用 2–3 句话交代本章主线与它解决的问题，再按逻辑小节展开精讲（保留小标题层级）。',
    '4. 若某页文字层为空，请明确提示「该页可能为纯图表/公式页，可左侧框选截图发到砚思追问」，不要编造页面内容。',
    '5. 末尾固定附上一个 `### 核心要点与易错提示` 小节（3–5 条精炼清单）。',
  ].join('\n');

  let raw = '';
  let flushTimer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    flushTimer = undefined;
    updateJob(guide.id, meta, prev => {
      const cur = prev.sections[sectionId];
      if (!cur || cur.requestId !== requestId) return prev;
      return {
        ...prev,
        sections: {
          ...prev.sections,
          [sectionId]: { ...cur, streamText: raw },
        },
      };
    });
  };

  try {
    const result = await runTextCompletion({
      mode: 'materials',
      title: `${guide.fileName} · ${section.title}`,
      text: context,
      courseId: guide.courseId,
      prompt,
      requestId,
      signal: controller.signal,
      onChunk: delta => {
        raw += delta;
        if (!flushTimer) flushTimer = setTimeout(flush, 60);
      },
      onPhase: phase => {
        updateJob(guide.id, meta, prev => {
          const cur = prev.sections[sectionId];
          if (!cur || cur.requestId !== requestId) return prev;
          return {
            ...prev,
            sections: {
              ...prev.sections,
              [sectionId]: { ...cur, phase: phase || `正在以「${styleOpt.label}」精讲本章…` },
            },
          };
        });
      },
    });
    clearTimeout(flushTimer);
    if (controller.signal.aborted) return undefined;

    const finalMarkdown = (result || raw).trim();
    if (!finalMarkdown) throw new Error('模型返回内容为空，请重试');

    const saved = await updateDeckSection(guide.scope, guide.id, sectionId, {
      lectureMarkdown: finalMarkdown,
      lectureStyle: style,
      generatedAt: Date.now(),
      status: section.status === 'not_started' ? 'studying' : section.status,
    });

    updateJob(guide.id, meta, prev => {
      const nextSections = { ...prev.sections };
      delete nextSections[sectionId];
      return { ...prev, sections: nextSections };
    });
    dispatchDeckNotice(`已精讲完成：《${section.title}》`);
    return saved;
  } catch (err) {
    clearTimeout(flushTimer);
    if (controller.signal.aborted) {
      updateJob(guide.id, meta, prev => {
        const nextSections = { ...prev.sections };
        delete nextSections[sectionId];
        return { ...prev, sections: nextSections };
      });
      return undefined;
    }
    const msg = cleanErr(err);
    updateJob(guide.id, meta, prev => {
      const cur = prev.sections[sectionId];
      return {
        ...prev,
        sections: {
          ...prev.sections,
          [sectionId]: {
            status: 'error',
            streamText: raw,
            phase: '',
            error: msg,
            requestId,
            style,
            startedAt: cur?.startedAt ?? Date.now(),
          },
        },
      };
    });
    throw err;
  } finally {
    abortControllers.delete(key);
  }
}

export function cancelDeckJob(guideId: string, sectionId?: string) {
  const state = jobStates.get(guideId);
  if (!state) return;
  if (!sectionId) {
    const key = `${guideId}:outline`;
    abortControllers.get(key)?.abort();
    abortControllers.delete(key);
    if (state.outlineRequestId && runtime.NATIVE) {
      void runtime.cancelAi(state.outlineRequestId).catch(() => {});
    }
    updateJob(guideId, { scope: state.scope, fileName: state.fileName }, prev => ({
      ...prev,
      outlining: false,
      outlinePhase: '',
      outlineStream: '',
      outlineError: '',
      outlineRequestId: undefined,
    }));
    return;
  }
  const key = `${guideId}:${sectionId}`;
  abortControllers.get(key)?.abort();
  abortControllers.delete(key);
  const sec = state.sections[sectionId];
  if (sec?.requestId && runtime.NATIVE) {
    void runtime.cancelAi(sec.requestId).catch(() => {});
  }
  updateJob(guideId, { scope: state.scope, fileName: state.fileName }, prev => {
    const nextSections = { ...prev.sections };
    delete nextSections[sectionId];
    return { ...prev, sections: nextSections };
  });
}
