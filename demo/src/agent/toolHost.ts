import * as runtime from '../runtime';
import { listConversations } from '../chatHistory';
import { retrieveCourse } from '../courseRetrieval';
import type { Assignment, Course } from '../domain';
import { wrongAnswerKind, homeworkChanged, type WrongAnswer } from '../homeworkReview';
import { assignmentCalendar, matchesDeadline } from '../productivity';
import { readScheduleEdits, saveScheduleEdits, type ScheduleEdit } from '../personalSchedule';
import { coursesForTerm, defaultStudy, studyPreferences, subtitleExport, updateStudy, type StudyPreferences } from '../study';
import { readStudyPreferences, saveStudyPreferenceEdits } from '../androidStudyPreferences';
import { EXAM_TASK_KIND, type ExamTaskState } from '../examTaskModel';
import { locatePdfPagesByQuestion } from '../studyFileReader';
import {
  courseIndex,
  getDocument,
  indexLecture,
  listDocuments,
  listNotes,
  saveNote,
  searchLibrary,
} from '../studyLibrary';
import { deleteWorkspaceRecord, listWorkspaceRecords, writeWorkspaceRecord } from '../workspaceStore';
import {
  accountIdFromScope,
  analyzeTextStats,
  buildPrintablePdfHtml,
  formatCitations,
  sanitizeFilename,
  type CitationItem,
} from './localActions';
import {
  deleteSandboxFile,
  exportSandboxFile,
  getPyodideStatus,
  listSandboxFiles,
  readSandboxFile,
  runLocalSandboxScript,
  writeSandboxFile,
} from './localSandbox';
import { runMathSandbox } from './mathSandbox';
import { loadPermissionMode, resolvePermissionMode } from './agentPermissions';
import type { ClientToolRequest } from './types';
import type { CitationStyle } from './types_local';

const MEMORY_KIND = 'agentMemory';
const MAX_MEMORY_ENTRIES = 40;
const DAY_MS = 86_400_000;

interface MemoryEntry {
  key: string;
  content: string;
  updatedAt: number;
}

function getAccountIdFallback(scope: string): Promise<string> {
  const direct = accountIdFromScope(scope);
  if (direct) return Promise.resolve(direct);
  return runtime.NATIVE
    ? runtime.savedSettings().then(s => s.currentId || '').catch(() => '')
    : Promise.resolve('');
}

async function exportBinaryOrTextLocally(
  name: string,
  mime: string,
  payload: { text?: string; base64?: string },
): Promise<{ mode: 'native' | 'web'; savedPath?: string }> {
  if (runtime.NATIVE) {
    const res = await runtime.native<{ savedPath?: string; name?: string }>('exportFile', {
      name,
      mime,
      direct: true,
      ...payload,
    });
    return { mode: 'native', savedPath: res?.savedPath || `下载文件夹/${res?.name || name}` };
  }
  if (typeof document !== 'undefined' && typeof payload.text === 'string') {
    const url = URL.createObjectURL(new Blob([payload.text], { type: `${mime};charset=utf-8` }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return { mode: 'web' };
}

async function readAgentStudyPreferences(scope: string): Promise<StudyPreferences> {
  const rows = await readStudyPreferences(scope).catch(() => []);
  const prefs: Record<string, unknown> = { ...defaultStudy() };
  for (const r of rows) {
    if (r.value && typeof r.value === 'object' && 'value' in (r.value as Record<string, unknown>)) {
      prefs[r.id] = (r.value as { value: unknown }).value;
    }
  }
  return studyPreferences(prefs as Partial<StudyPreferences>);
}

async function loadActiveDashboardForAgent(
  scope: string,
  includeArchived = false,
): Promise<{
  courses: Course[];
  assignments: Assignment[];
  scannedCourses: number;
  totalCourses: number;
  skippedArchived: number;
  ignoredIds: Set<string>;
}> {
  const now = Date.now();
  const prefs = await readAgentStudyPreferences(scope);
  const ignoredIds = new Set([...prefs.ignoredAssignments, ...prefs.hiddenAssignments]);
  const hiddenSet = new Set(prefs.hiddenCourses);
  const pinnedSet = new Set(prefs.pinnedCourses);
  const rawCourses = await Promise.resolve(runtime.api<Record<string, any>[]>('courses')).catch(() => undefined);
  if (!Array.isArray(rawCourses)) {
    const dash = await runtime.loadDashboard();
    const termSelection = prefs.term === 'all' ? 'current' : prefs.term;
    const activeSet = new Set(coursesForTerm(dash.courses, termSelection, now).map(c => c.id));
    const termsUnhydrated = dash.courses.length > 0 && dash.courses.every(c => !c.term);
    const selectedCourses = includeArchived
      ? dash.courses.filter(c => !hiddenSet.has(c.id))
      : dash.courses.filter(c => !hiddenSet.has(c.id) && (activeSet.has(c.id) || termsUnhydrated));
    const selectedIds = new Set(selectedCourses.map(c => c.id));
    return {
      courses: selectedCourses,
      assignments: dash.assignments.filter(a => selectedIds.has(a.courseId)),
      scannedCourses: selectedCourses.length,
      totalCourses: dash.courses.length,
      skippedArchived: 0,
      ignoredIds,
    };
  }

  const allCourses = rawCourses.map((c, idx) => runtime.mapCourse(c, idx));

  let selected: Course[];
  if (includeArchived) {
    selected = allCourses.filter(c => !hiddenSet.has(c.id));
  } else {
    const termSelection = prefs.term === 'all' ? 'current' : prefs.term;
    const activeMatched = coursesForTerm(allCourses, termSelection, now);
    const activeSet = new Set(activeMatched.map(c => c.id));
    selected = allCourses.filter(
      c => !hiddenSet.has(c.id) && activeSet.has(c.id),
    );
  }

  const targetCourses = selected
    .sort((a, b) => Number(pinnedSet.has(b.id)) - Number(pinnedSet.has(a.id)))
    .slice(0, 16);
  const assignments: Assignment[] = [];
  const startedAt = Date.now();
  let scannedCourses = 0;

  for (let offset = 0; offset < targetCourses.length; offset += 6) {
    if (Date.now() - startedAt > 18_000) break;
    const batch = targetCourses.slice(offset, offset + 6);
    const results = await runtime.settleAll(
      batch.map(async c => {
        const raw = await runtime.api<Record<string, any>[]>('assignments', { courseId: Number(c.id) });
        return Array.isArray(raw) ? raw.map(a => runtime.mapAssignment(c.id, a)) : [];
      }),
    );
    scannedCourses += batch.length;
    for (const res of results) {
      if (res.status === 'fulfilled') assignments.push(...res.value);
    }
  }

  return {
    courses: allCourses,
    assignments,
    scannedCourses,
    totalCourses: allCourses.length,
    skippedArchived: Math.max(0, allCourses.length - scannedCourses),
    ignoredIds,
  };
}

async function resolveRecording(
  courseId: string,
  videoId: string,
  source?: string,
  title?: string,
): Promise<runtime.Recording> {
  if (runtime.NATIVE && courseId) {
    try {
      const list = await runtime.loadRecordings({ id: courseId } as Course);
      const matched = list.find(
        r => r.id === videoId && (!source || r.source === source),
      ) || list.find(r => r.id === videoId);
      if (matched) return matched;
    } catch {
      /* Fall back to caller-supplied metadata if course video listing fails. */
    }
  }
  return {
    id: videoId,
    title: title || '课堂录播',
    courseId,
    source: source === 'videoSpace' || source === 'legacy' ? source : 'canvas',
    materialsId: 0,
    raw: {},
  };
}

async function handleWorkspaceMemory(
  scope: string,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const action = typeof args.action === 'string' ? args.action : 'list';
  const rows = await listWorkspaceRecords<MemoryEntry>(scope, MEMORY_KIND);
  const sorted = [...rows].sort((a, b) => b.updatedAt - a.updatedAt);

  if (action === 'list') {
    return {
      ok: true,
      authority: 'L1',
      count: sorted.length,
      entries: sorted.slice(0, 20).map(r => r.value),
      summary: `工作区记忆共 ${sorted.length} 条`,
    };
  }

  if (action === 'search') {
    const q = String(args.query || '').trim().toLowerCase();
    let matched = q
      ? sorted.filter(r =>
          `${r.value.key}\n${r.value.content}`.toLowerCase().includes(q),
        )
      : sorted;
    if(q && sorted.length){
      try{
        const rt=await import('../runtime');
        if(rt.NATIVE){
          const settings=await rt.savedSettings();
          const config=settings.accounts.find(a=>a.accountId===settings.currentId);
          if(config?.embeddingKey && config.embeddingUrl && config.embeddingModel){
            const recent=sorted.slice(0,64);
            const input=[q,...recent.map(r=>(r.value.key+' '+r.value.content).slice(0,1200))];
            const {scores}=await rt.native<{scores:number[]}>('semanticRank',{scope,input});
            matched=Array.from(new Set([...matched,...recent.map((row,i)=>({row,score:scores[i]})).filter(x=>x.score>.35).sort((a,b)=>b.score-a.score).slice(0,6).map(x=>x.row)]));
          }
        }
      }catch{/* local keyword matches remain available */}
    }
    return {
      ok: true,
      authority: 'L1',
      entries: matched.slice(0, 12).map(r => r.value),
      summary: `命中 ${matched.length} 条本机工作区记忆`,
    };
  }

  if (action === 'save') {
    const key = String(args.key || `note-${Date.now()}`).trim().slice(0, 80);
    const content = String(args.content || '').trim().slice(0, 1500);
    if (!content) {
      return { ok: false, error: '记忆内容不能为空' };
    }
    if (sorted.length >= MAX_MEMORY_ENTRIES) {
      const oldest = sorted[sorted.length - 1];
      if (oldest) await deleteWorkspaceRecord(scope, MEMORY_KIND, oldest.id);
    }
    const entry: MemoryEntry = { key, content, updatedAt: Date.now() };
    await writeWorkspaceRecord(scope, MEMORY_KIND, key, entry);
    return {
      ok: true,
      authority: 'L1',
      key,
      summary: `已写入工作区长期记忆「${key}」`,
    };
  }

  return { ok: false, error: `未知记忆操作：${action}` };
}

async function handleCourseSearchMaterials(
  scope: string,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const courseId = String(args.course_id || '').trim();
  const query = String(args.query || '').trim();
  if (!courseId || !query) {
    return { ok: false, error: '需要提供 course_id 和检索关键词 query' };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  try {
    const found = await retrieveCourse(scope, courseId, query, controller.signal, () => {});
    return {
      ok: true,
      authority: 'L1',
      text: found.text.slice(0, 10_000),
      sourceManifest: found.sourceManifest,
      summary: `在本机索引中检索到 ${found.sourceManifest.length} 份匹配资料`,
    };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  } finally {
    clearTimeout(timer);
  }
}

async function handleReadPdfPages(
  scope: string,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  if (!runtime.NATIVE) {
    return { ok: false, error: '当前为网页预览模式，暂无法直接渲染本机 PDF 页面图像' };
  }
  const fileId = String(args.file_id || '').trim();
  const explicitPages = (Array.isArray(args.pages) ? args.pages : [])
    .filter((p): p is number => typeof p === 'number' && Number.isInteger(p) && p > 0)
    .slice(0, 3);
  const query = typeof args.query === 'string' ? args.query.trim() : '';
  if (!fileId || (!explicitPages.length && !query)) {
    return { ok: false, error: '需要提供有效的 file_id 与正整数 pages（最多 3 页）或检索关键词 query' };
  }
  const directDoc = await getDocument(scope, fileId);
  const docs = directDoc ? [directDoc] : await listDocuments(scope, args.course_id ? String(args.course_id) : undefined);
  const doc = directDoc || docs.find(d => d.file?.id === fileId || d.id.includes(`"${fileId}"`));
  if (!doc?.pdf?.preparedId) {
    return { ok: false, error: '该 PDF 尚未在本机建立页面索引，请先在课程资料中打开或索引一次' };
  }
  let pages = explicitPages;
  let autoLocated = false;
  if (!pages.length && query) {
    const pageText = doc.units
      .filter(u => typeof u.page === 'number' && u.page > 0 && u.text)
      .map(u => `[PDF 第 ${u.page} 页]\n${u.text}`)
      .join('\n\n');
    pages = locatePdfPagesByQuestion(pageText, query, doc.pdf.pages, 3);
    autoLocated = pages.length > 0;
    if (!pages.length) {
      return { ok: false, error: `未在「${doc.title}」的文字层中定位到匹配“${query}”的页码，请指定具体 pages` };
    }
  }
  const images: { page: number; label: string; dataUrl: string }[] = [];
  for (const page of pages) {
    if (page > doc.pdf.pages) continue;
    try {
      const rendered = await runtime.native<{ image: string }>('documentPage', {
        scope,
        id: doc.pdf.preparedId,
        page: page - 1,
        width: 1000,
      });
      if (/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(rendered.image)) {
        images.push({
          page,
          label: `${doc.title} · 第 ${page} 页`,
          dataUrl: rendered.image,
        });
      }
    } catch {
      /* Continue collecting remaining pages. */
    }
  }
  if (!images.length) {
    return { ok: false, error: '未能渲染指定 PDF 页码的图像' };
  }
  return {
    ok: true,
    authority: 'L1',
    title: doc.title,
    autoLocated,
    pages: images.map(i => i.page),
    images,
    summary: `已${autoLocated ? `按「${query}」自动定位并` : ''}加载「${doc.title}」第 ${images.map(i => i.page).join('、')} 页图像`,
  };
}

async function handleLectureTimeline(
  scope: string,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const courseId = String(args.course_id || '').trim();
  const query = String(args.query || '').trim().toLowerCase();
  const docs = await listDocuments(scope, courseId || undefined);
  const lectures = docs.filter(d => d.kind === 'lecture');
  if (!lectures.length) {
    return { ok: false, error: '本机尚未索引课堂录播字幕，可用 lecture_fetch 工具主动拉取任意课程录播字幕' };
  }
  const fullDocs = courseId
    ? await courseIndex(scope, courseId).catch(() => lectures)
    : lectures;
  const snippets: { lecture: string; timeMs?: number; text: string }[] = [];
  for (const doc of fullDocs) {
    for (const unit of doc.units) {
      if (!query || unit.text.toLowerCase().includes(query)) {
        snippets.push({
          lecture: doc.title,
          timeMs: unit.timeMs,
          text: unit.text.slice(0, 220),
        });
        if (snippets.length >= 10) break;
      }
    }
    if (snippets.length >= 10) break;
  }
  return {
    ok: true,
    authority: 'L1',
    hits: snippets,
    summary: `检索到 ${snippets.length} 条课堂字幕时间线片段`,
  };
}

async function handleWorkspaceQuery(
  scope: string,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const action = String(args.action || 'deadlines_overview').trim();
  const now = Date.now();

  if (action === 'deadlines_overview') {
    if (!runtime.NATIVE) {
      return { ok: false, error: '当前为网页演示环境，未连接真实 Canvas 全局待办' };
    }
    const includeArchived = args.include_archived === true;
    const { courses, assignments, scannedCourses, totalCourses, skippedArchived, ignoredIds } =
      await loadActiveDashboardForAgent(scope, includeArchived);
    if (!courses.length) {
      return {
        ok: true,
        courses: 0,
        totalCourses,
        scannedCourses: 0,
        pendingCount: 0,
        overdueCount: 0,
        urgent24hCount: 0,
        items: [],
        summary: '未匹配到本学期课程（可在工具参数传 include_archived=true 查询全部学期）',
        hint: '若用户明确要求查看往期或全部学期，请重新调用并传 include_archived=true。',
      };
    }
    const courseNames = new Map(courses.map(c => [c.id, c.name]));
    const pending = assignments
      .filter(a => a.submission === 'unsubmitted' && !ignoredIds.has(a.id) && a.dueAt > 0 && a.dueAt < 1e15)
      .sort((a, b) => a.dueAt - b.dueAt);
    const isOverdue = (a: Assignment) =>
      a.submission === 'unsubmitted' && a.dueAt > 0 && a.dueAt < 1e15 && a.dueAt <= now && !(a as { deadlineUncertain?: boolean }).deadlineUncertain;
    const overdue = pending.filter(isOverdue);
    const urgent24h = pending.filter(a => !isOverdue(a) && !(a as { deadlineUncertain?: boolean }).deadlineUncertain && a.dueAt > 0 && a.dueAt < 1e15 && (matchesDeadline(a, 'today', now) || (a.dueAt > now && a.dueAt - now <= DAY_MS)));
    const timeFmt = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
    const formatDue = (dueAt: number, uncertain: boolean) => uncertain
      ? '截止待核对（疑似平台年份填写有误）'
      : dueAt > 0 && dueAt < 1e15 ? `${timeFmt.format(new Date(dueAt))}（北京时间）` : '未设截止日期';
    const undated = assignments.filter(a => a.submission === 'unsubmitted' && !ignoredIds.has(a.id) && !(a.dueAt > 0 && a.dueAt < 1e15));
    return {
      ok: true,
      authority: 'L1',
      totalCourses,
      scannedCourses,
      skippedArchived,
      pendingCount: pending.length,
      overdueCount: overdue.length,
      urgent24hCount: urgent24h.length,
      items: pending.slice(0, 30).map(a => ({
        id: a.id,
        courseId: a.courseId,
        course: courseNames.get(a.courseId) || a.courseId,
        title: a.title,
        dueAtText: formatDue(a.dueAt, Boolean((a as { deadlineUncertain?: boolean }).deadlineUncertain)),
        dueAtIso: a.dueAt > 0 && a.dueAt < 1e15 ? new Date(a.dueAt).toISOString() : null,
        hasDeadline: a.dueAt > 0 && a.dueAt < 1e15,
        dueAt: a.dueAt,
        overdue: isOverdue(a),
        deadlineUncertain: Boolean((a as { deadlineUncertain?: boolean }).deadlineUncertain),
        uploadAllowed: a.uploadAllowed,
      })),
      summary: `已扫描本学期 ${scannedCourses}/${totalCourses} 门活跃课程，当前待交（已设时间） ${pending.length} 项（已逾期 ${overdue.length} 项，24h 内截止 ${urgent24h.length} 项；另有未设截止日期未交 ${undated.length} 项）。以下逾期均按个人/班级生效截止时间计算，当前时间：${timeFmt.format(new Date(now))}（北京时间）`,
      undatedCount: undated.length,
    };
  }

  if (action === 'search_all') {
    const query = String(args.query || '').trim();
    if (!query) return { ok: false, error: '全局检索需要提供 query 关键词' };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12_000);
    try {
      const [hits, chats] = await Promise.all([
        searchLibrary(scope, query, controller.signal),
        listConversations(scope).catch(() => []),
      ]);
      const qLower = query.toLocaleLowerCase();
      const chatHits = chats
        .filter(c => `${c.title}\n${c.messages.map(m => m.content).join('\n')}`.toLocaleLowerCase().includes(qLower))
        .slice(0, 12)
        .map(c => ({
          id: c.id,
          title: c.title,
          kind: 'conversation',
          updatedAt: c.updatedAt,
          messageCount: c.messages.length,
        }));
      return {
        ok: true,
        authority: 'L1',
        libraryHits: hits.slice(0, 24),
        conversationHits: chatHits,
        summary: `全库跨课检索到 ${hits.length} 条资料/笔记/字幕命中、${chatHits.length} 条历史对话`,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  if (action === 'wrong_answers') {
    const courseFilter = String(args.course_id || '').trim();
    const rows = await listWorkspaceRecords<WrongAnswer>(scope, wrongAnswerKind);
    const items = rows
      .map(r => r.value)
      .filter(w => !courseFilter || w.assignmentId.startsWith(`${courseFilter}:`))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 25);
    return {
      ok: true,
      authority: 'L1',
      count: items.length,
      items,
      summary: `读取到 ${items.length} 条本机错题本记录`,
    };
  }

  if (action === 'exam_tasks') {
    const courseFilter = String(args.course_id || '').trim();
    const rows = await listWorkspaceRecords<ExamTaskState>(scope, EXAM_TASK_KIND);
    const items = rows
      .map(r => r.value)
      .filter(t => !courseFilter || t.courseId === courseFilter)
      .map(t => ({
        courseId: t.courseId,
        focus: t.attempt?.focus,
        historyCount: t.history.length,
        latestScore: t.history[0] ? `${t.history[0].score}/${t.history[0].max}` : null,
        updatedAt: t.updatedAt,
      }));
    return {
      ok: true,
      authority: 'L1',
      items,
      summary: `读取到 ${items.length} 门课程的备考训练进度`,
    };
  }

  if (action === 'downloads_status') {
    if (!runtime.NATIVE) return { ok: false, error: '当前为网页演示环境，无原生系统下载队列' };
    const { tasks } = await runtime.native<{ tasks: runtime.NativeTask[] }>('listDownloads');
    const running = tasks.filter(t => t.status === 'running' || t.status === 'queued' || t.status === 'waiting').length;
    const completed = tasks.filter(t => t.status === 'completed').length;
    return {
      ok: true,
      authority: 'L1',
      total: tasks.length,
      running,
      completed,
      tasks: tasks.slice(0, 20),
      summary: `下载队列共 ${tasks.length} 项（进行中 ${running}，已完成 ${completed}）`,
    };
  }

  if (action === 'schedule_list') {
    const edits = await readScheduleEdits(scope);
    const active = edits
      .filter((e): e is ScheduleEdit & { value: NonNullable<ScheduleEdit['value']> } => !e.deleted && !!e.value)
      .map(e => e.value)
      .sort((a, b) => a.startAt - b.startAt);
    return {
      ok: true,
      authority: 'L1',
      events: active.slice(0, 30),
      summary: `读取到 ${active.length} 条个人自建日程`,
    };
  }

  if (action === 'preferences') {
    const rows = await readStudyPreferences(scope);
    const prefs: Record<string, unknown> = { ...defaultStudy() };
    for (const r of rows) {
      if (r.value && typeof r.value === 'object' && 'value' in (r.value as Record<string, unknown>)) {
        prefs[r.id] = (r.value as { value: unknown }).value;
      }
    }
    return {
      ok: true,
      authority: 'L1',
      preferences: studyPreferences(prefs as Partial<StudyPreferences>),
      summary: '已读取课程置顶、忽略作业与学期偏好',
    };
  }

  return { ok: false, error: `未知全局查询类型：${action}` };
}

async function handleLectureFetch(
  scope: string,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  if (!runtime.NATIVE) {
    return { ok: false, error: '当前为网页预览模式，无法访问交大录播接口' };
  }
  const action = String(args.action || 'list').trim();
  const courseId = String(args.course_id || '').trim();
  if (!courseId) return { ok: false, error: '缺少 course_id' };

  if (action === 'list') {
    const recordings = await runtime.loadRecordings({ id: courseId } as Course);
    return {
      ok: true,
      authority: 'L1',
      courseId,
      count: recordings.length,
      recordings: recordings.slice(0, 40).map(r => ({
        id: r.id,
        title: r.title,
        source: r.source,
        materialsId: r.materialsId,
      })),
      summary: `获取到该课程 ${recordings.length} 节课堂录播`,
    };
  }

  const videoId = String(args.video_id || '').trim();
  if (!videoId) return { ok: false, error: '获取字幕或切片需要提供 video_id' };
  const recording = await resolveRecording(
    courseId,
    videoId,
    typeof args.source === 'string' ? args.source : undefined,
    typeof args.title === 'string' ? args.title : undefined,
  );
  const material = await runtime.materialText(recording);

  if (action === 'slides') {
    return {
      ok: true,
      authority: 'L1',
      title: recording.title,
      count: material.slides.length,
      slides: material.slides.slice(0, 40),
      summary: `读取到「${recording.title}」共 ${material.slides.length} 张课堂切片`,
    };
  }

  if (material.lines.length) {
    void indexLecture(scope, recording, material.lines, material.slides).catch(() => {});
  }

  const startMs = typeof args.start_sec === 'number' && Number.isFinite(args.start_sec) ? Math.max(0, args.start_sec * 1000) : 0;
  const endMs = typeof args.end_sec === 'number' && Number.isFinite(args.end_sec) ? Math.max(startMs, args.end_sec * 1000) : Number.POSITIVE_INFINITY;
  const q = String(args.query || '').trim().toLocaleLowerCase();

  const filtered = material.lines
    .filter(l => l.bg >= startMs && l.bg <= endMs)
    .filter(l => !q || l.res.toLocaleLowerCase().includes(q));

  return {
    ok: true,
    authority: 'L1',
    title: recording.title,
    videoId: recording.id,
    source: recording.source,
    totalLines: material.lines.length,
    matchedLines: filtered.length,
    lines: filtered.slice(0, 60).map(l => ({
      timeSec: Math.floor(l.bg / 1000),
      timeMs: l.bg,
      text: l.res.slice(0, 200),
    })),
    summary: material.lines.length
      ? `已拉取「${recording.title}」字幕（总 ${material.lines.length} 句，命中 ${filtered.length} 句）`
      : `「${recording.title}」平台暂未提供官方字幕`,
  };
}

async function handleLectureCaptureFrame(
  scope: string,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  if (!runtime.NATIVE) {
    return { ok: false, error: '当前为网页预览模式，无法截取真实录播视频画面' };
  }
  const courseId = String(args.course_id || '').trim();
  const videoId = String(args.video_id || '').trim();
  if (!courseId || !videoId) {
    return { ok: false, error: '截取录播画面需要提供 course_id 和 video_id' };
  }
  const rawTimestamps = Array.isArray(args.timestamps_sec)
    ? args.timestamps_sec
    : typeof args.seconds === 'number'
      ? [args.seconds]
      : [0];
  const timestampsSec = rawTimestamps
    .map(Number)
    .filter(n => Number.isFinite(n) && n >= 0)
    .slice(0, 3);
  if (!timestampsSec.length) {
    return { ok: false, error: '请提供至少一个有效的非负时间点（timestamps_sec 秒数）' };
  }

  const recording = await resolveRecording(
    courseId,
    videoId,
    typeof args.source === 'string' ? args.source : undefined,
    typeof args.title === 'string' ? args.title : undefined,
  );
  const trackIdx = typeof args.track === 'number' && Number.isInteger(args.track) && args.track >= 0 ? args.track : 0;
  const tracks = await runtime.recordingTracks(recording).catch(() => []);
  const track = tracks[trackIdx] || tracks[0];
  const saveToGallery = args.save_to_gallery === true;
  const saveToNotes = args.save_to_notes === true;

  const images: { page: number; positionMs: number; label: string; dataUrl: string; savedPath?: string }[] = [];
  let lastErr = '';

  for (let i = 0; i < timestampsSec.length; i++) {
    const sec = timestampsSec[i];
    const positionMs = Math.round(sec * 1000);
    const label = `${recording.title} · ${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
    let frameDataUrl = '';
    let savedPath: string | undefined;

    if (track?.url) {
      try {
        const captured = await runtime.native<{ image: string; savedPath?: string }>('captureVideoFrame', {
          url: track.url,
          headers: track.headers || {},
          positionMs,
          maxSide: 1280,
          saveToGallery,
          fileName: `${recording.title}-${Math.floor(sec)}s`,
        });
        if (/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(captured.image)) {
          frameDataUrl = captured.image;
          savedPath = captured.savedPath;
        }
      } catch (e) {
        lastErr = e instanceof Error ? e.message : String(e);
      }
    }

    if (!frameDataUrl) {
      try {
        const status = await runtime.native<{ opened: boolean; resourceId: string }>('playerStatus');
        const expectedRes = `${recording.source}:${recording.id}`;
        if (status.opened && status.resourceId === expectedRes) {
          await runtime.native('playerControl', { action: 'seek', resourceId: expectedRes, positionMs });
          await new Promise(r => setTimeout(r, 650));
          const frame = await runtime.native<{ image: string }>('capturePlayer');
          if (/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(frame.image)) {
            frameDataUrl = frame.image;
          }
        }
      } catch (e) {
        lastErr = e instanceof Error ? e.message : String(e);
      }
    }

    if (frameDataUrl) {
      images.push({ page: i + 1, positionMs, label, dataUrl: frameDataUrl, ...(savedPath ? { savedPath } : {}) });
    }
  }

  if (!images.length) {
    return {
      ok: false,
      error: lastErr || '未能截取到该时间点的录播画面（请确认已登录 jAccount 录播会话）',
    };
  }

  let savedNoteId: string | undefined;
  if (saveToNotes) {
    savedNoteId = `lecture-frame-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    await saveNote({
      id: savedNoteId,
      scope,
      courseId: recording.courseId,
      title: String(args.note_title || images[0].label).slice(0, 80),
      body: String(args.note_body || `自动截取课堂画面：${images.map(im => im.label).join('、')}`).slice(0, 4000),
      recording,
      positionMs: images[0].positionMs,
      image: images[0].dataUrl,
      updatedAt: Date.now(),
    });
  }

  return {
    ok: true,
    authority: 'L1',
    title: recording.title,
    frames: images.map(im => ({ positionMs: im.positionMs, label: im.label, savedPath: im.savedPath })),
    images: images.map(im => ({ page: im.page, label: im.label, dataUrl: im.dataUrl })),
    ...(savedNoteId ? { savedNoteId } : {}),
    summary: `已截取「${recording.title}」共 ${images.length} 个时间点画面${images.some(im => im.savedPath) ? '并保存至相册 Pictures/Canvas随行' : ''}${savedNoteId ? '且存入课堂笔记' : ''}`,
  };
}

async function handleExportLectureSubtitles(scope: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (!runtime.NATIVE) {
    return { ok: false, error: '当前为网页预览模式，无法导出官方录播字幕' };
  }
  const courseId = String(args.course_id || '').trim();
  const videoId = String(args.video_id || '').trim();
  if (!courseId || !videoId) return { ok: false, error: '需要提供 course_id 与 video_id' };

  const recording = await resolveRecording(
    courseId,
    videoId,
    typeof args.source === 'string' ? args.source : undefined,
    typeof args.title === 'string' ? args.title : undefined,
  );
  const material = await runtime.materialText(recording);
  if (!material.lines.length) {
    return { ok: false, error: `「${recording.title}」暂无可导出的官方字幕` };
  }

  const startMs = typeof args.start_sec === 'number' && Number.isFinite(args.start_sec) ? Math.max(0, args.start_sec * 1000) : 0;
  const endMs = typeof args.end_sec === 'number' && Number.isFinite(args.end_sec) ? Math.max(startMs, args.end_sec * 1000) : Number.POSITIVE_INFINITY;
  const lines = material.lines.filter(l => l.bg >= startMs && l.bg <= endMs);
  if (!lines.length) {
    return { ok: false, error: '指定时间区间内没有字幕记录' };
  }

  const format: 'srt' | 'txt' = args.format === 'txt' ? 'txt' : 'srt';
  const exportedText = subtitleExport(lines, format);
  const mime = format === 'srt' ? 'application/x-subrip' : 'text/plain';
  const filename = sanitizeFilename(`${recording.title} 字幕.${format}`, format);

  // Batch subtitle tasks keep every intermediate file inside the sandbox.
  // The model exports the finished archive once at the end.
  if (args.export_to_downloads !== true) {
    const requestedPath = typeof args.path === 'string' ? args.path.trim() : '';
    const targetPath = requestedPath || `/workspace/out/字幕/${filename}`;
    const saved = await writeSandboxFile(scope, targetPath, { text: exportedText, mime });
    return {
      ok: true,
      authority: 'L2',
      path: saved?.path || targetPath,
      filename: saved?.name || filename,
      format,
      lineCount: lines.length,
      sandboxOnly: true,
      summary: `已将字幕写入沙箱暂存区 ${saved?.path || targetPath}（共 ${lines.length} 句）。已写入沙箱暂存区（手机下载目录中还没有此文件）。${exportActionInstruction(resolvePermissionMode(args.permissionMode))}`,
    };
  }

  const exported = await exportBinaryOrTextLocally(filename, mime, { text: exportedText });

  return {
    ok: true,
    authority: 'L2',
    filename,
    ...(exported.savedPath ? { savedPath: exported.savedPath } : {}),
    format,
    lineCount: lines.length,
    summary: `已保存字幕「${filename}」至 ${exported.savedPath || '本机下载目录'}（共 ${lines.length} 句）`,
  };
}

async function handlePlayerControl(args: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (!runtime.NATIVE) return { ok: false, error: '当前为网页预览模式，无原生播放器' };
  const action = String(args.action || 'status').trim();
  const status = await runtime.native<{ opened: boolean; resourceId: string; positionMs?: number; playing?: boolean }>('playerStatus');
  if (action === 'status') {
    return {
      ok: true,
      authority: 'L2',
      ...status,
      summary: status.opened
        ? `当前已打开录播 ${status.resourceId}（进度 ${Math.floor((status.positionMs || 0) / 1000)} 秒）`
        : '当前未打开原生录播播放器',
    };
  }
  if (!status.opened || !status.resourceId) {
    return { ok: false, error: '当前尚未打开录播播放器，请先在录播页打开一堂课后再控制跳转' };
  }
  if (action === 'seek') {
    const seconds = Math.max(0, Number(args.seconds ?? 0));
    const positionMs = Math.round(seconds * 1000);
    await runtime.native('playerControl', { action: 'seek', resourceId: status.resourceId, positionMs });
    return { ok: true, authority: 'L2', positionMs, summary: `已将录播跳转至 ${Math.floor(seconds)} 秒` };
  }
  if (action === 'play' || action === 'pause') {
    await runtime.native('playerControl', { action, resourceId: status.resourceId });
    return { ok: true, authority: 'L2', action, summary: action === 'play' ? '已恢复播放录播' : '已暂停录播' };
  }
  return { ok: false, error: `未知播放器动作：${action}` };
}

async function handleStudyNotesManage(
  scope: string,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const action = String(args.action || 'list').trim();
  const courseFilter = String(args.course_id || '').trim();

  if (action === 'list') {
    const q = String(args.query || '').trim().toLocaleLowerCase();
    const notes = await listNotes(scope);
    const filtered = notes
      .filter(n => !courseFilter || n.courseId === courseFilter)
      .filter(n => !q || `${n.title}\n${n.body}`.toLocaleLowerCase().includes(q));
    return {
      ok: true,
      authority: 'L2',
      count: filtered.length,
      notes: filtered.slice(0, 20).map(n => ({
        id: n.id,
        courseId: n.courseId,
        title: n.title,
        bodyPreview: n.body.slice(0, 180),
        page: n.page,
        positionMs: n.positionMs,
        updatedAt: n.updatedAt,
      })),
      summary: `读取到 ${filtered.length} 条学习笔记`,
    };
  }

  if (action === 'save') {
    const body = String(args.body || '').trim().slice(0, 12_000);
    if (!body) return { ok: false, error: '笔记正文不能为空' };
    const title = String(args.title || '学习笔记').trim().slice(0, 80) || '学习笔记';
    const id = `agent-note-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const page = typeof args.page === 'number' && Number.isInteger(args.page) && args.page > 0 ? args.page : undefined;
    const positionMs =
      typeof args.position_ms === 'number' && Number.isFinite(args.position_ms) && args.position_ms >= 0
        ? Math.round(args.position_ms)
        : undefined;
    await saveNote({
      id,
      scope,
      courseId: courseFilter || 'general',
      title,
      body,
      ...(page ? { page } : {}),
      ...(positionMs !== undefined ? { positionMs } : {}),
      updatedAt: Date.now(),
    });
    return {
      ok: true,
      authority: 'L2',
      id,
      title,
      summary: `已将「${title}」写入本机学习笔记`,
    };
  }

  return { ok: false, error: `未知笔记操作：${action}` };
}

async function syncNativeScheduleEvents(scope: string, edits: ScheduleEdit[]) {
  if (!runtime.NATIVE) return;
  const accountId = await getAccountIdFallback(scope);
  if (!accountId) return;
  const events = edits
    .filter((e): e is ScheduleEdit & { value: NonNullable<ScheduleEdit['value']> } => !e.deleted && !!e.value)
    .map(e => e.value);
  await runtime.native('syncCalendar', { accountId, enabled: true, events }).catch(() => {});
}

async function handleStudyAssetsAndSchedule(
  scope: string,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const action = String(args.action || '').trim();

  if (action === 'save_wrong_answer') {
    const question = String(args.question || '').trim().slice(0, 800);
    const correctAnswer = String(args.correct_answer || '').trim().slice(0, 1500);
    const rationale = String(args.rationale || '').trim().slice(0, 2000);
    if (!question || !correctAnswer) {
      return { ok: false, error: '记录错题需要提供 question 和 correct_answer' };
    }
    const id = `wrong-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const assignmentId = String(args.assignment_id || `${String(args.course_id || '0')}:agent`).trim();
    const record: WrongAnswer = {
      id,
      reviewId: 'agent',
      assignmentId,
      title: String(args.title || question.slice(0, 24)).slice(0, 80),
      question,
      submittedAnswer: String(args.submitted_answer || '（自测或作业草稿待订正）').slice(0, 800),
      correctAnswer,
      rationale: rationale || '由砚思智能体归纳整理',
      evidence: [],
      submittedAt: new Date().toISOString(),
      updatedAt: Date.now(),
    };
    await writeWorkspaceRecord(scope, wrongAnswerKind, id, record);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent(homeworkChanged, { detail: scope }));
    }
    return {
      ok: true,
      authority: 'L2',
      id,
      title: record.title,
      summary: `已将错题「${record.title}」写入本机错题本`,
    };
  }

  if (action === 'add_schedule') {
    const title = String(args.title || '').trim().slice(0, 120);
    const startAt = Number(args.start_at_ms);
    const endAt = Number(args.end_at_ms ?? startAt + 3600_000);
    if (!title || !Number.isFinite(startAt) || !Number.isFinite(endAt) || endAt < startAt) {
      return { ok: false, error: '添加日程需要有效的 title 和 start_at_ms（毫秒时间戳）' };
    }
    const id = `agent-sched-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const event = {
      id,
      title,
      startAt,
      endAt,
      location: String(args.location || '自习安排').slice(0, 80),
      course: String(args.course || '学习规划').slice(0, 80),
      allDay: args.all_day === true,
    };
    const existing = await readScheduleEdits(scope);
    const next = [...existing.filter(e => e.id !== id), { id, value: event }];
    saveScheduleEdits(scope, next);
    await syncNativeScheduleEvents(scope, next);
    return {
      ok: true,
      authority: 'L2',
      id,
      event,
      summary: `已添加日程「${title}」并同步系统提前 15 分钟提醒闹钟`,
    };
  }

  if (action === 'delete_schedule') {
    const id = String(args.event_id || '').trim();
    if (!id) return { ok: false, error: '删除日程需要提供 event_id' };
    const existing = await readScheduleEdits(scope);
    const next = [...existing.filter(e => e.id !== id), { id, deleted: true }];
    saveScheduleEdits(scope, next);
    await syncNativeScheduleEvents(scope, next);
    return {
      ok: true,
      authority: 'L2',
      id,
      summary: `已删除日程 ${id}`,
    };
  }

  return { ok: false, error: `未知学习资产与日程操作：${action}` };
}

async function handleExportLocalFile(
  scope: string,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const kind = String(args.kind || 'markdown').trim().toLowerCase();
  const title = String(args.title || args.filename || '学习资料导出').trim();
  const content = typeof args.content === 'string' ? args.content : '';

  if (kind === 'pdf') {
    if (!content.trim()) return { ok: false, error: '导出 PDF 需要提供正文 content' };
    const imgs = Array.isArray(args.images)
      ? (args.images as { label?: string; dataUrl: string }[])
      : [];
    const { body, css } = buildPrintablePdfHtml(title, content, imgs);
    if (runtime.NATIVE) {
      await runtime.native('printHomeworkPdf', { scope, title: title.slice(0, 80), body, css });
    }
    return {
      ok: true,
      authority: 'L2',
      kind: 'pdf',
      title,
      summary: `已生成精美排版 A4 PDF「${title}」并唤起系统保存/打印面板`,
    };
  }

  if (kind === 'docx' || kind === 'xlsx') {
    const base64 = typeof args.base64 === 'string' ? args.base64 : '';
    if (!base64) return { ok: false, error: `${kind.toUpperCase()} 二进制内容生成失败` };
    const mime =
      kind === 'docx'
        ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    const filename = sanitizeFilename(String(args.filename || title), kind);
    const exported = await exportBinaryOrTextLocally(filename, mime, { base64 });
    return {
      ok: true,
      authority: 'L2',
      kind,
      filename,
      ...(exported.savedPath ? { savedPath: exported.savedPath } : {}),
      summary: `已保存标准 ${kind.toUpperCase()} 文件「${filename}」至 ${exported.savedPath || '本机下载目录'}`,
    };
  }

  if (kind === 'ics' && args.use_upcoming_assignments === true) {
    if (!runtime.NATIVE) return { ok: false, error: '演示模式不支持读取真实 Canvas 作业日历' };
    const { courses, assignments } = await loadActiveDashboardForAgent(scope, false);
    const cal = assignmentCalendar(assignments, courses, Date.now(), false);
    if (!cal.count) return { ok: false, error: '当前没有尚未提交且带截止时间的作业可导出' };
    const filename = sanitizeFilename(String(args.filename || 'Canvas作业截止日历.ics'), 'ics');
    const exported = await exportBinaryOrTextLocally(filename, 'text/calendar', { text: cal.text });
    return {
      ok: true,
      authority: 'L2',
      kind: 'ics',
      filename,
      ...(exported.savedPath ? { savedPath: exported.savedPath } : {}),
      count: cal.count,
      summary: `已导出 ${cal.count} 项未交作业的截止日历「${filename}」至 ${exported.savedPath || '本机下载目录'}`,
    };
  }

  const extMap: Record<string, { ext: string; mime: string }> = {
    markdown: { ext: 'md', mime: 'text/markdown' },
    html: { ext: 'html', mime: 'text/html' },
    text: { ext: 'txt', mime: 'text/plain' },
    csv: { ext: 'csv', mime: 'text/csv' },
    ics: { ext: 'ics', mime: 'text/calendar' },
    anki_tsv: { ext: 'txt', mime: 'text/tab-separated-values' },
  };
  const spec = extMap[kind] || { ext: 'txt', mime: 'text/plain' };
  if (!content.trim() || content.length > 2_000_000) {
    return { ok: false, error: '导出内容不能为空且不能超过 2MB' };
  }
  const filename = sanitizeFilename(String(args.filename || title), spec.ext);
  const exported = await exportBinaryOrTextLocally(filename, spec.mime, { text: content });
  return {
    ok: true,
    authority: 'L2',
    kind,
    filename,
    ...(exported.savedPath ? { savedPath: exported.savedPath } : {}),
    bytes: content.length,
    summary: `已保存「${filename}」至 ${exported.savedPath || '本机下载目录'}（${content.length} 字符）`,
  };
}

async function handleDownloadAndPrefsManage(
  scope: string,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const action = String(args.action || '').trim();
  const courseId = String(args.course_id || '').trim();

  if (action === 'enqueue_files') {
    if (!runtime.NATIVE) return { ok: false, error: '演示模式不支持系统后台下载' };
    if (!courseId) return { ok: false, error: '需要提供 course_id' };
    const accountId = await getAccountIdFallback(scope);
    if (!accountId) return { ok: false, error: '请先连接 Canvas 账号' };
    const rawIds = Array.isArray(args.file_ids) ? args.file_ids.map(String).slice(0, 10) : [];
    if (!rawIds.length) return { ok: false, error: '需要提供至少一个 file_ids（单次最多 10 个）' };

    const files = await runtime.loadFiles({ id: courseId } as Course);
    const idSet = new Set(rawIds);
    const targets = files.filter(f => idSet.has(f.id));
    if (!targets.length) return { ok: false, error: '未在该课程目录下找到匹配的文件 ID' };

    const queued: string[] = [];
    const failed: string[] = [];
    for (const file of targets) {
      try {
        await runtime.enqueueFile(file, courseId, accountId);
        queued.push(file.name);
      } catch {
        failed.push(file.name);
      }
    }
    return {
      ok: queued.length > 0,
      authority: 'L3',
      queued,
      failed,
      summary: `已将 ${queued.length} 份课件加入系统后台下载队列（保存至你选择的下载文件夹）`,
    };
  }

  if (action === 'enqueue_recording') {
    if (!runtime.NATIVE) return { ok: false, error: '演示模式不支持下载真实录播视频' };
    const videoId = String(args.video_id || '').trim();
    if (!courseId || !videoId) return { ok: false, error: '需要提供 course_id 与 video_id' };
    const accountId = await getAccountIdFallback(scope);
    if (!accountId) return { ok: false, error: '请先连接 Canvas 账号' };
    const recording = await resolveRecording(
      courseId,
      videoId,
      typeof args.source === 'string' ? args.source : undefined,
      typeof args.title === 'string' ? args.title : undefined,
    );
    const track = typeof args.track === 'number' && Number.isInteger(args.track) && args.track >= 0 ? args.track : 0;
    await runtime.enqueueRecording(recording, accountId, track);
    return {
      ok: true,
      authority: 'L3',
      title: recording.title,
      track,
      summary: `已将「${recording.title}」加入系统后台下载队列`,
    };
  }

  if (action === 'upload_to_jbox') {
    if (!runtime.NATIVE) return { ok: false, error: '演示模式不支持交大云盘转存' };
    const fileId = Number(args.file_id);
    if (!Number.isSafeInteger(fileId) || fileId <= 0) {
      return { ok: false, error: '转存至交大云盘需要正整数 file_id' };
    }
    const folder = String(args.folder || 'Canvas随行').replace(/\.\./g, '').trim() || 'Canvas随行';
    await runtime.api('cloudUpload', { file: { id: fileId }, folder });
    return {
      ok: true,
      authority: 'L3',
      fileId,
      folder,
      summary: `已将课程文件 (ID ${fileId}) 转存至交大云盘「${folder}」目录`,
    };
  }

  if (action === 'pin_course' || action === 'unpin_course') {
    if (!courseId) return { ok: false, error: '需要提供 course_id' };
    const rows = await readStudyPreferences(scope);
    const beforeObj: Record<string, unknown> = { ...defaultStudy() };
    for (const r of rows) {
      if (r.value && typeof r.value === 'object' && 'value' in (r.value as Record<string, unknown>)) {
        beforeObj[r.id] = (r.value as { value: unknown }).value;
      }
    }
    const before = studyPreferences(beforeObj as Partial<StudyPreferences>);
    const nextPinned =
      action === 'pin_course'
        ? Array.from(new Set([...before.pinnedCourses, courseId]))
        : before.pinnedCourses.filter(id => id !== courseId);
    const after = { ...before, pinnedCourses: nextPinned };
    await saveStudyPreferenceEdits(scope, before, after);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('canvas-study-preferences-changed', { detail: { scope, source: 'agent' } }));
    }
    return {
      ok: true,
      authority: 'L3',
      courseId,
      pinned: action === 'pin_course',
      summary: action === 'pin_course' ? `已置顶课程 ${courseId}` : `已取消置顶课程 ${courseId}`,
    };
  }

  if (action === 'ignore_assignment' || action === 'restore_assignment') {
    const assignmentId = String(args.assignment_id || '').trim();
    if (!/^[0-9]+:[0-9]+$/.test(assignmentId)) {
      return { ok: false, error: 'assignment_id 须为 "courseId:assignmentId" 格式' };
    }
    const rows = await readStudyPreferences(scope);
    const beforeObj: Record<string, unknown> = { ...defaultStudy() };
    for (const r of rows) {
      if (r.value && typeof r.value === 'object' && 'value' in (r.value as Record<string, unknown>)) {
        beforeObj[r.id] = (r.value as { value: unknown }).value;
      }
    }
    const before = studyPreferences(beforeObj as Partial<StudyPreferences>);
    const after = updateStudy(before, 'assignment', assignmentId, action === 'ignore_assignment' ? 'ignore' : 'restore');
    await saveStudyPreferenceEdits(scope, before, after);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('canvas-study-preferences-changed', { detail: { scope, source: 'agent' } }));
    }
    return {
      ok: true,
      authority: 'L3',
      assignmentId,
      summary: action === 'ignore_assignment' ? `已忽略作业 ${assignmentId}（停止截止提醒）` : `已恢复作业 ${assignmentId} 显示与提醒`,
    };
  }

  return { ok: false, error: `未知下载或偏好操作：${action}` };
}

function handleCitationFormat(args: Record<string, unknown>): Record<string, unknown> {
  const styleRaw = String(args.style || 'gbt7714').toLowerCase();
  const style: CitationStyle =
    styleRaw === 'apa' || styleRaw === 'ieee' || styleRaw === 'mla' ? styleRaw : 'gbt7714';
  const items = Array.isArray(args.items) ? (args.items as CitationItem[]).slice(0, 30) : [];
  const textToCount = typeof args.text === 'string' ? args.text : '';
  const formatted = items.length ? formatCitations(items, style) : [];
  const stats = textToCount ? analyzeTextStats(textToCount) : undefined;
  return {
    ok: true,
    authority: 'L2',
    style,
    formatted,
    ...(stats ? { stats } : {}),
    summary: [
      formatted.length ? `已按 ${style.toUpperCase()} 格式化 ${formatted.length} 条参考文献` : '',
      stats ? `文本统计约 ${stats.estimatedWordCount} 词/字` : '',
    ]
      .filter(Boolean)
      .join('；') || '已完成引文与文本核查',
  };
}

export async function handleSandboxFs(
  scope: string,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const action = String(args.action || 'list').trim().toLowerCase();
  if(action==='ls'||action==='du')return handleSandboxFs(scope,{...args,action:action==='ls'?'list':'status'});
  if(action==='cat'||action==='head')return handleSandboxFs(scope,{...args,action:'read',max_chars:action==='head'?2048:16000});
  if (action === 'status') {
    const [py, listed] = await Promise.all([
      getPyodideStatus(),
      listSandboxFiles(scope),
    ]);
    const readyPacks = (py.packs || []).filter(p => p.installed).map(p => p.id);
    return {
      ok: true,
      authority: 'L2',
      pythonInstalled: py.installed,
      pythonVersion: py.version,
      packs: py.packs || [],
      installedPacks: readyPacks,
      jsAvailable: true,
      filesCount: listed.stats.totalFiles,
      totalBytes: listed.stats.totalBytes,
      workspaceBytes: listed.stats.workspaceBytes ?? 0,
      maxWorkspaceBytes: listed.stats.maxWorkspaceBytes ?? 1_073_741_824,
      retentionDays: listed.stats.retentionDays ?? 7,
      linkedFolders: listed.stats.linkedFolders || [],
      summary: `沙箱状态：${py.installed ? `Python ${py.version}（已装扩展包：${readyPacks.length ? readyPacks.join('、') : '仅核心库'}）` : 'Python 按需可用（JS 零延迟已就绪）'}；工作区共 ${listed.stats.totalFiles} 个文件`,
    };
  }
  if (action === 'list') {
    const listed = await listSandboxFiles(scope, {
      dir: typeof args.dir === 'string' ? args.dir : undefined,
      pattern: typeof args.pattern === 'string' ? args.pattern : undefined,
    });
    const files = listed.files.slice(0, 120);
    return {
      ok: true,
      authority: 'L1',
      files,
      truncatedList: listed.files.length > 120,
      stats: listed.stats,
      summary: files.length
        ? `沙箱中发现 ${listed.files.length} 个文件（/workspace/downloads、/workspace/imported、/workspace/linked、/workspace、/workspace/out）`
        : '沙箱当前没有匹配文件（可先在录播/资料页导出，或在设置 -> 本机隔离沙箱导入或外挂本地文件夹）',
    };
  }
  if (action === 'read') {
    const path = String(args.path || '').trim();
    if (!path) return { ok: false, error: 'read 需要提供沙箱文件 path' };
    const offsetChars = Math.max(0, Math.round(Number(args.offset_chars ?? 0) || 0));
    const maxChars = Math.min(40_000, Math.max(200, Math.round(Number(args.max_chars ?? 12_000) || 12_000)));
    const read = await readSandboxFile(scope, path, { encoding: 'utf8', maxBytes: 400_000 });
    const content = read.content.slice(offsetChars, offsetChars + maxChars);
    const hasMore = read.truncated || offsetChars + maxChars < read.content.length;
    return {
      ok: true,
      authority: 'L1',
      path: read.path,
      name: read.name,
      size: read.size,
      offsetChars,
      returnedChars: content.length,
      hasMore,
      content,
      summary: `已读取 ${read.path}（第 ${offsetChars}~${offsetChars + content.length} 字符${hasMore ? '，后续还有内容' : ''}）`,
    };
  }
  if (action === 'write') {
    const path = String(args.path || '').trim();
    const content = typeof args.content === 'string' ? args.content : '';
    if (!path) return { ok: false, error: 'write 需要提供写入 path（仅限 /workspace/ 或 /workspace/out/）' };
    const saved = await writeSandboxFile(scope, path, {
      text: content,
      exportToDownloads: typeof args.export_to_downloads === 'boolean' ? args.export_to_downloads : undefined,
    });
    const mode = args.permissionMode !== undefined ? resolvePermissionMode(args.permissionMode) : loadPermissionMode(scope);
    const stagedNote = !saved.savedPath && saved.path.startsWith('/workspace/out/')
      ? `。已写入沙箱暂存区（手机下载目录中还没有此文件）。${exportActionInstruction(mode)}`
      : '';
    return {
      ok: true,
      authority: 'L2',
      ...saved,
      summary: saved.savedPath
        ? `已写入 ${saved.path}（${saved.bytes} 字节）并导出到 ${saved.savedPath}`
        : `已写入 ${saved.path}（${saved.bytes} 字节）${stagedNote}`,
    };
  }
  if (action === 'delete') {
    const path = String(args.path || '').trim();
    if (!path) return { ok: false, error: 'delete 需要提供文件 path（仅限 /workspace/ 或 /workspace/out/）' };
    const res = await deleteSandboxFile(scope, path, false);
    return {
      ...res,
      authority: 'L2',
      summary: res.deleted ? `已删除 ${res.path}` : `文件不存在：${res.path}`,
    };
  }
  if (action === 'export' || action === 'save') {
    const paths: string[] = [];
    if (typeof args.path === 'string' && args.path.trim()) paths.push(args.path.trim());
    if (Array.isArray(args.paths)) {
      for (const p of args.paths) {
        if (typeof p === 'string' && p.trim()) paths.push(p.trim());
      }
    }
    const uniquePaths = [...new Set(paths)];
    if (!uniquePaths.length) return { ok: false, error: 'export 需要提供成品 path 或 paths 数组' };
    const mime = typeof args.mime === 'string' ? args.mime : undefined;
    const artifacts: Array<Record<string, unknown>> = [];
    const results: Array<Record<string, unknown>> = [];
    for (const p of uniquePaths) {
      try {
        const exported = await exportSandboxFile(scope, p, mime);
        const art = {
          path: p,
          name: exported.name,
          bytes: exported.bytes,
          mime: exported.mime || mime || 'application/octet-stream',
          savedPath: exported.savedPath,
          ...(exported.savedUri ? { savedUri: exported.savedUri } : {}),
          exported: true,
        };
        artifacts.push(art);
        results.push({ ok: true, path: p, savedPath: exported.savedPath, ...(exported.savedUri ? { savedUri: exported.savedUri } : {}), name: exported.name, bytes: exported.bytes });
      } catch (error) {
        results.push({ ok: false, path: p, error: error instanceof Error ? error.message : String(error) });
      }
    }
    const exportedCount = artifacts.length;
    const failedCount = results.length - exportedCount;
    const savedNames = artifacts.map(a => String(a.name));
    const summary = exportedCount
      ? `已导出 ${exportedCount} 个文件到下载目录：${savedNames.join('、')}${failedCount ? `（另有 ${failedCount} 个导出失败）` : ''}`
      : `导出失败：${results.map(r => `${String(r.path)}（${String(r.error)}）`).join('；')}`;
    return {
      authority: 'L3',
      ok: exportedCount > 0,
      exportedCount,
      failedCount,
      results,
      ...(artifacts.length ? { artifacts } : {}),
      ...(artifacts.length === 1 ? { savedPath: artifacts[0].savedPath } : {}),
      summary,
    };
  }
  return { ok: false, error: `未知 sandbox_fs 操作：${action}` };
}

export async function handleSandboxRun(
  scope: string,
  args: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const languageRaw = String(args.language || 'python').trim().toLowerCase();
  const language: 'python' | 'javascript' = languageRaw === 'javascript' ? 'javascript' : 'python';
  const code = typeof args.code === 'string' ? args.code : '';
  const inputFiles = Array.isArray(args.input_files)
    ? args.input_files.map(x => String(x || '').trim()).filter(Boolean)
    : undefined;
  const timeoutMs =
    typeof args.timeout_ms === 'number' && Number.isFinite(args.timeout_ms)
      ? args.timeout_ms
      : undefined;

  const res = await runLocalSandboxScript({
    scope,
    language,
    code,
    inputFiles,
    timeoutMs,
  });

  const mode = args.permissionMode !== undefined ? resolvePermissionMode(args.permissionMode) : loadPermissionMode(scope);
  return {
    ...res,
    authority: 'L2',
    stdout: res.stdout.slice(0, 8000),
    stderr: res.stderr.slice(0, 8000),
    ...(res.ok && res.artifacts?.length
      ? {
          staged: true,
          hint: `已写入沙箱暂存区（手机下载目录中还没有此文件）。${exportActionInstruction(mode)}`,
          summary: `${res.summary}。已写入沙箱暂存区（手机下载目录中还没有此文件）。${exportActionInstruction(mode)}`,
        }
      : {}),
  };
}

function exportActionInstruction(mode: 'safe' | 'workspace' | 'full_auto'): string {
  if (mode === 'full_auto') return '当前为完全访问模式，无需询问用户；若任务要求交付文件，请立即调用 sandbox_fs action=export（可用 paths 数组批量导出）。';
  if (mode === 'workspace') return '若任务要求交付文件，请直接调用 sandbox_fs action=export 导出（系统会自动向用户发起一次合并确认），请勿在对话中先行询问用户确认。';
  return '若任务要求交付文件，请调用 sandbox_fs action=export 申请导出，系统会向用户展示一次批准请求。';
}

export async function guardOversizedToolResult(scope: string, result: Record<string, unknown>): Promise<Record<string, unknown>> {
  let serialized: string;
  try { serialized = JSON.stringify(result); } catch { return result; }
  if (serialized.length <= 16_000) return result;
  const path = `/workspace/work/context_cache/result_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.txt`;
  try {
    await writeSandboxFile(scope, path, { text: serialized, mime: 'application/json' });
    return {
      ok: (result.ok as boolean | undefined) ?? true,
      truncated: true,
      totalChars: serialized.length,
      fullResultPath: path,
      preview: serialized.slice(0, 6000),
      hint: '完整结果已保存到沙箱，可用 sandbox_run 写脚本处理该文件或用 sandbox_fs read 读取',
    };
  } catch {
    return {
      ok: (result.ok as boolean | undefined) ?? true,
      truncated: true,
      totalChars: serialized.length,
      preview: `${serialized.slice(0, 10000)}\n…（中间已省略）…\n${serialized.slice(-3000)}`,
      hint: '结果过长且暂存失败，已保留首尾预览',
    };
  }
}

async function handleSandboxDownload(args: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (!runtime.NATIVE) return { ok: false, error: '当前环境不支持原生沙箱下载' };
  const urls = Array.isArray(args.urls) ? args.urls.map(String).filter(Boolean) : args.url ? [String(args.url)] : undefined;
  const items = Array.isArray(args.items) ? args.items.filter(Boolean) : undefined;
  const targetDir = typeof args.target_dir === 'string' ? args.target_dir : typeof args.targetDir === 'string' ? args.targetDir : undefined;
  try {
    const res = await runtime.native<Record<string, unknown>>('sandboxDownload', {
      ...(urls ? { urls } : {}),
      ...(items ? { items } : {}),
      ...(targetDir ? { targetDir } : {}),
      timeoutMs: Number(args.timeout_ms || args.timeoutMs) > 0 ? Number(args.timeout_ms || args.timeoutMs) : 240000,
    });
    return {
      ...res,
      hint: '文件已下载到沙箱可写目录 /workspace/work/downloads/（不在 /workspace/out/）。需要交付给用户时，请先用 sandbox_run 复制或整理到 /workspace/out/，再用 sandbox_fs action=export 导出到手机下载目录。',
    };
  } catch (error) {
    return { ok: false, error: `沙箱下载失败：${error instanceof Error ? error.message : String(error)}` };
  }
}

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildZip(entries: Array<{ name: string; text: string }>): Uint8Array {
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  const pushU16 = (arr: number[], v: number) => arr.push(v & 0xff, (v >>> 8) & 0xff);
  const pushU32 = (arr: number[], v: number) => arr.push(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const data = encoder.encode(entry.text);
    const crc = crc32(data);
    const local: number[] = [];
    pushU32(local, 0x04034b50); pushU16(local, 20); pushU16(local, 0x0800); pushU16(local, 0);
    pushU16(local, 0); pushU16(local, 0); pushU32(local, crc);
    pushU32(local, data.length); pushU32(local, data.length);
    pushU16(local, nameBytes.length); pushU16(local, 0);
    const localHeader = new Uint8Array(local);
    parts.push(localHeader, nameBytes, data);
    const cen: number[] = [];
    pushU32(cen, 0x02014b50); pushU16(cen, 20); pushU16(cen, 20); pushU16(cen, 0x0800); pushU16(cen, 0);
    pushU16(cen, 0); pushU16(cen, 0); pushU32(cen, crc);
    pushU32(cen, data.length); pushU32(cen, data.length);
    pushU16(cen, nameBytes.length); pushU16(cen, 0); pushU16(cen, 0);
    pushU16(cen, 0); pushU16(cen, 0); pushU32(cen, 0); pushU32(cen, offset);
    central.push(new Uint8Array(cen), nameBytes);
    offset += localHeader.length + nameBytes.length + data.length;
  }
  const centralSize = central.reduce((n, c) => n + c.length, 0);
  const end: number[] = [];
  pushU32(end, 0x06054b50); pushU16(end, 0); pushU16(end, 0);
  pushU16(end, entries.length); pushU16(end, entries.length);
  pushU32(end, centralSize); pushU32(end, offset); pushU16(end, 0);
  const all = [...parts, ...central, new Uint8Array(end)];
  const out = new Uint8Array(all.reduce((n, a) => n + a.length, 0));
  let pos = 0;
  for (const chunk of all) { out.set(chunk, pos); pos += chunk.length; }
  return out;
}

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

async function handleZipExportLocalFile(scope: string, args: Record<string, unknown>): Promise<Record<string, unknown>> {
  const rawEntries = Array.isArray(args.files) ? args.files : [];
  const entries = rawEntries
    .map((item, idx) => {
      const rec = item as { name?: unknown; path?: unknown; content?: unknown } | null;
      const name = sanitizeFilename(String(rec?.name || rec?.path || `文件${idx + 1}.txt`), 'txt');
      const text = typeof rec?.content === 'string' ? rec.content : typeof args.content === 'string' && rawEntries.length === 1 ? args.content : '';
      return { name, text };
    })
    .filter(e => e.text.length > 0);
  const singleContent = typeof args.content === 'string' && args.content.trim() ? args.content : '';
  if (!entries.length && singleContent) entries.push({ name: sanitizeFilename(String(args.filename || args.title || '学习资料.txt'), 'txt'), text: singleContent });
  if (!entries.length) return { ok: false, error: '导出 ZIP 需要提供 files:[{name,content}] 或非空 content' };
  const zipName = sanitizeFilename(String(args.filename || `${args.title || '学习资料打包'}.zip`), 'zip');
  const zipPath = `/workspace/out/${zipName}`;
  const zip = buildZip(entries);
  await writeSandboxFile(scope, zipPath, { base64: bytesToBase64(zip), mime: 'application/zip' });
  const exported = await exportSandboxFile(scope, zipPath, 'application/zip');
  return {
    ok: true,
    authority: 'L2',
    kind: 'zip',
    filename: exported.name,
    bytes: exported.bytes,
    path: zipPath,
    savedPath: exported.savedPath,
    ...(exported.savedUri ? { savedUri: exported.savedUri } : {}),
    fileCount: entries.length,
    artifacts: [{ path: zipPath, name: exported.name, bytes: exported.bytes, mime: 'application/zip', savedPath: exported.savedPath, ...(exported.savedUri ? { savedUri: exported.savedUri } : {}), exported: true }],
    summary: `已将 ${entries.length} 个文件打包为「${exported.name}」并保存到 ${exported.savedPath}`,
  };
}

export async function executeClientTool(
  scope: string,
  request: ClientToolRequest,
): Promise<Record<string, unknown>> {
  try {
    const raw = await dispatchClientTool(scope, request);
    return await guardOversizedToolResult(scope, raw);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

async function dispatchClientTool(
  scope: string,
  request: ClientToolRequest,
): Promise<Record<string, unknown>> {
    switch (request.name) {
      case 'compute_verify':
        return runMathSandbox(request.arguments);
      case 'sandbox_fs':
        return await handleSandboxFs(scope, request.arguments);
      case 'sandbox_run':
        return await handleSandboxRun(scope, request.arguments);
      case 'sandbox_download':
        return await handleSandboxDownload(request.arguments);
      case 'workspace_memory':
        return await handleWorkspaceMemory(scope, request.arguments);
      case 'course_search_materials':
        return await handleCourseSearchMaterials(scope, request.arguments);
      case 'course_read_pdf_pages':
        return await handleReadPdfPages(scope, request.arguments);
      case 'lecture_get_slide_timeline':
        return await handleLectureTimeline(scope, request.arguments);
      case 'workspace_query':
        return await handleWorkspaceQuery(scope, request.arguments);
      case 'lecture_fetch':
        return await handleLectureFetch(scope, request.arguments);
      case 'lecture_capture_frame':
        return await handleLectureCaptureFrame(scope, request.arguments);
      case 'export_lecture_subtitles':
        return await handleExportLectureSubtitles(scope, request.arguments);
      case 'player_control':
        return await handlePlayerControl(request.arguments);
      case 'study_notes_manage':
        return await handleStudyNotesManage(scope, request.arguments);
      case 'study_assets_and_schedule':
        return await handleStudyAssetsAndSchedule(scope, request.arguments);
      case 'export_local_file':
        return String(request.arguments.kind || '').trim().toLowerCase() === 'zip'
          ? await handleZipExportLocalFile(scope, request.arguments)
          : await handleExportLocalFile(scope, request.arguments);
      case 'download_and_prefs_manage':
        return await handleDownloadAndPrefsManage(scope, request.arguments);
      case 'citation_format':
        return handleCitationFormat(request.arguments);
      default:
        return { ok: false, error: `未找到前端工具宿主实现：${request.name}` };
    }
}
