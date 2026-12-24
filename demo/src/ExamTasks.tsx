import {useEffect, useId, useRef, useState, type ChangeEvent} from 'react';
import {BookOpenCheck, ImagePlus, LoaderCircle, RotateCcw, X} from 'lucide-react';
import type {Assignment, Course} from './domain';
import * as runtime from './runtime';
import {RichAnswer} from './RichAnswer';
import {CourseStudyMemory} from './CourseStudyMemory';
import {EXAM_PHOTO_ACCEPT, prepareExamPhoto} from './examTaskPhoto';
import {
  beginExam, computeTopicMastery, examSources, EXAM_ANSWER_MAX, EXAM_FOCUS_MAX, EXAM_TASK_CHANGED,
  generateAdaptiveExamPlan, generateExamAttempt, generateExamPlan, gradeExamQuestion, loadExamTask, scoreExam, updateExamTask,
  type ExamAttempt, type ExamGrade, type ExamPhoto, type ExamRequest, type ExamTaskState,
} from './examTaskModel';
import './examTasks.css';
import './studyNativeMotion.css';

export interface ExamTasksProps {
  scope: string;
  course: Course;
  account: runtime.AccountConfig | null;
  assignments?: readonly Assignment[];
}
const noAssignments: readonly Assignment[] = [];
const errorText = (error: unknown) => (error instanceof Error ? error.message : typeof error === 'string' ? error : '操作未完成，请重试。');

export function ExamTasks(props: ExamTasksProps) {
  if (!runtime.NATIVE) return <p className="exam-task-hint">考试学习需在 Android 应用中连接真实账号和 AI 服务后使用。</p>;
  if (!props.account || !props.scope || props.scope === 'anonymous') return <p className="exam-task-hint">请先连接 Canvas 账号，再开始考试学习。</p>;
  return <CourseExamTasks key={JSON.stringify([props.scope, props.course.id])} {...props} account={props.account}/>;
}

function CourseExamTasks({scope, course, account, assignments = noAssignments}: ExamTasksProps & {account: runtime.AccountConfig}) {
  const [state, setState] = useState<ExamTaskState>();
  const [hydrated, setHydrated] = useState(false);
  const [focus, setFocus] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [active, setActive] = useState(true);
  const [caps, setCaps] = useState<runtime.ModelCapabilities>();
  const [confirmRetest, setConfirmRetest] = useState(false);
  const [dailyMinutes, setDailyMinutes] = useState<number>(() => {
    try {
      const saved = Number(localStorage.getItem(`yansi-exam-budget:${scope}`));
      return [30, 60, 90].includes(saved) ? saved : 60;
    } catch {
      return 60;
    }
  });
  const focusLabel = useId();
  const req = useRef('');
  const mounted = useRef(false);
  const rootRef = useRef<HTMLElement>(null);
  const scrollAnchor = useRef<{top:number}|null>(null);
  const accepting = useRef(true);
  const modelKey = account.modelKey.trim();
  const modelUrl = account.modelUrl, modelName = account.modelName;
  const attempt = state?.attempt;
  const masteryRows = computeTopicMastery(attempt);
  const pendingIndex = attempt?.grades.findIndex(item => item === null) ?? -1;
  const completed = attempt?.grades.filter(item => item !== null).length ?? 0;
  const pastScores = state?.history.filter(result => result.id !== attempt?.id) ?? [];
  const configured = !!(modelKey && modelUrl.trim() && modelName.trim());

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; stopRequest(); };
  }, []);

  useEffect(() => {
    let alive = true, loadRevision = 0;
    const refresh = () => {
      const revision = ++loadRevision;
      void loadExamTask(scope, course.id).then(row => {
        if (alive && accepting.current && revision === loadRevision) {setState(row); setHydrated(true);}
      }).catch(() => { if (alive && accepting.current) setError('无法读取学习进度，请重新打开考试学习。'); });
    };
    const changed = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (detail?.scope === scope && detail.courseId === course.id) refresh();
    };
    const logout = (event: Event) => {
      if ((event as CustomEvent).detail?.scope !== scope) return;
      accepting.current = false;
      stopRequest();
      setState(undefined);
      setActive(false);
    };
    refresh();
    window.addEventListener(EXAM_TASK_CHANGED, changed);
    window.addEventListener('canvas-account-logout', logout);
    return () => {
      alive = false;
      window.removeEventListener(EXAM_TASK_CHANGED, changed);
      window.removeEventListener('canvas-account-logout', logout);
    };
  }, [scope, course.id]);

  useEffect(() => {
    let alive = true;
    setCaps(undefined);
    if (configured) void runtime.modelCapabilities(account).then(value => {if (alive) setCaps(value);}).catch(() => {/* Metadata unavailable does not prove no vision. */});
    return () => { alive = false; };
  }, [modelKey, modelUrl, modelName, configured]);

  function stopRequest() {
    const requestId = req.current;
    req.current = '';
    if (requestId) void runtime.cancelAi(requestId).catch(() => {});
  }

  async function run<T>(phase: string, task: (request: ExamRequest, current: () => boolean) => Promise<T>, commit: (value: T, current: () => boolean) => Promise<void>) {
    if (req.current || !configured || !accepting.current) return;
    const requestId = `exam-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    req.current = requestId;
    const current = () => mounted.current && accepting.current && req.current === requestId;
    setError('');
    setBusy(phase);
    try {
      const value = await task({requestId, onPhase: text => {
        if (current() && (text.startsWith('正在连接') || text.startsWith('正在回答') || text.startsWith('模型正在思考'))) setBusy(text);
      }}, current);
      if (current()) await commit(value, current);
    } catch (cause) {
      if (current()) setError(errorText(cause));
    } finally {
      if (current()) { req.current = ''; setBusy(''); }
    }
  }

  function writeAttempt(id: string, edit: (value: ExamAttempt) => ExamAttempt, current = () => accepting.current) {
    return updateExamTask(scope, course.id, row => {
      if (!current() || row?.attempt?.id !== id) return row;
      const changed = edit(row.attempt);
      return changed === row.attempt ? row : {...row, attempt: changed};
    });
  }

  function start(previous?: ExamAttempt) {
    const range = previous?.focus || focus;
    void run(previous ? '正在生成复测题…' : '正在生成诊断题…', async (request, current) => {
      let sources: Awaited<ReturnType<typeof examSources>>;
      try { sources = await examSources(scope, course, assignments); }
      catch { throw Error('无法读取课程资料，请稍后重试。'); }
      if (!current()) throw Error('已停止');
      return generateExamAttempt(course, range, sources, request, previous);
    }, async (value, current) => {
      const result = await updateExamTask(scope, course.id, row => current() && row?.attempt?.id === previous?.id ? beginExam(course.id, value, row) : row);
      if (current() && result?.attempt?.id === value.id) setConfirmRetest(false);
    });
  }

  function draft(index: number, id: string, value: string) {
    void writeAttempt(id, old => old.grades[index] || old.drafts[index] === value ? old :
      {...old, drafts: old.drafts.map((item, i) => i === index ? value : item)}).catch(() => {
      if (mounted.current && accepting.current) setError('文字草稿未保存，请保留文字并重试。');
    });
  }

  function submitAnswer(currentAttempt: ExamAttempt, index: number, text: string, photo?: ExamPhoto) {
    const scroller = rootRef.current?.closest('.app-content');
    if (scroller) scrollAnchor.current = {top: scroller.scrollTop};
    void run('正在批阅答案…', (request) => gradeExamQuestion(course, currentAttempt.questions[index], text, photo, request),
      async (value, current) => {
        await writeAttempt(currentAttempt.id, old => old.grades[index] ? old : {...old,
          grades: old.grades.map((item, i) => i === index ? value : item),
          drafts: old.drafts.map((item, i) => i === index ? text : item),
        }, current);
      });
  }

  useEffect(() => {
    const anchor = scrollAnchor.current;
    if (!anchor || !rootRef.current) return;
    const scroller = rootRef.current.closest('.app-content');
    if (!scroller) { scrollAnchor.current = null; return; }
    const previousHeight = scroller.scrollHeight;
    const frame = requestAnimationFrame(() => {
      const delta = scroller.scrollHeight - previousHeight;
      if (delta !== 0 && Math.abs(delta) < 2400) scroller.scrollTop = Math.max(0, anchor.top + delta * 0.85);
      scrollAnchor.current = null;
    });
    return () => cancelAnimationFrame(frame);
  }, [pendingIndex, attempt?.id]);

  function buildPlan(currentAttempt: ExamAttempt) {
    void run('正在生成复习计划…', request => generateExamPlan(course, currentAttempt, request), async (value, current) => {
      await writeAttempt(currentAttempt.id, old => old.plan ? old : {...old, plan: value, checkedSteps: []}, current);
    });
  }

  function replanAdaptive(currentAttempt: ExamAttempt) {
    void run(`按每日 ${dailyMinutes} 分钟重排计划…`, request => generateAdaptiveExamPlan(course, currentAttempt, dailyMinutes, request), async (value, current) => {
      await writeAttempt(currentAttempt.id, old => ({...old, plan: value, checkedSteps: []}), current);
    });
  }

  function markStep(id: string, index: number, checked: boolean) {
    void writeAttempt(id, old => {
      if (!old.plan?.steps[index]) return old;
      const next = new Set(old.checkedSteps || []);
      if (checked) next.add(index);
      else next.delete(index);
      return {...old, checkedSteps: [...next].sort((a, b) => a - b)};
    }).catch(() => { if (mounted.current && accepting.current) setError('复习进度未保存，请重试。'); });
  }

  if (!active) return <p className="exam-task-hint">账号已退出。</p>;
  return <section ref={rootRef} className="exam-tasks" aria-label="考试学习">
    <header><BookOpenCheck size={21} aria-hidden="true"/><div><h2>考试学习</h2><p>课程诊断、复习计划和复测。仅供自查，不是正式考试或成绩。</p></div></header>
    {!hydrated && !error && <div className="exam-task-block exam-task-hydrating" role="status"><span className="exam-task-hint">正在读取学习进度…</span><div className="exam-task-skeleton-line"/><div className="exam-task-skeleton-line short"/></div>}
    {!configured && <p className="notice amber">请在「我的 → AI 服务配置」填写模型服务、Key 及模型名称。本地已有进度仍可查看。</p>}
    {error && <p className="notice amber" role="alert">{error}</p>}
    {busy && <div className="exam-task-actions"><span className="exam-task-status" role="status"><LoaderCircle size={15} className="spin" aria-hidden="true"/>{busy}</span>
      <button type="button" className="button secondary" onClick={() => {stopRequest(); setBusy('');}}>停止</button></div>}
    {hydrated && !attempt && <div className="exam-task-block">
      <label htmlFor={focusLabel}>复习范围（可选）</label>
      <textarea id={focusLabel} value={focus} maxLength={EXAM_FOCUS_MAX} rows={2} disabled={!!busy} onChange={event => setFocus(event.target.value)} placeholder="例如：第二章条件概率与贝叶斯公式"/>
      <p className="exam-task-hint">参考本课已索引资料和作业说明的节选；如果没有可读材料，填写范围后按该范围练习。</p>
      <div className="exam-task-actions"><button type="button" className="button primary" disabled={!configured || !!busy} onClick={() => start()}>生成诊断题</button></div>
    </div>}
    {attempt && <div className="exam-task-block">
      <h3>{attempt.retest ? '复测诊断' : '课程诊断'} <small>{completed} / {attempt.questions.length} 题已批阅</small></h3>
      <p className="exam-task-hint">{attempt.focus ? `练习范围：${attempt.focus}。` : ''}{attempt.sources.length ? '出题参考以下资料节选，不覆盖全部课程。' : '仅按填写的范围出题，未使用课程原文。'}</p>
      {!!attempt.sources.length && <details className="exam-task-result"><summary>查看出题参考范围</summary><ul>{attempt.sources.map((name, i) => <li key={i}>{name}</li>)}</ul></details>}
      {pendingIndex >= 0 && <div className="exam-task-question-stage" key={`${attempt.id}:${pendingIndex}`}><QuestionAnswer item={attempt.questions[pendingIndex]}
        index={pendingIndex} initialDraft={attempt.drafts[pendingIndex]} disabled={!configured || !!busy}
        vision={caps?.vision} maxFileBytes={caps?.maxFileBytes} onDraft={value => draft(pendingIndex, attempt.id, value)}
        onSubmit={(value, photo) => submitAnswer(attempt, pendingIndex, value, photo)}/></div>}
      {attempt.grades.map((result, i) => result && <QuestionResult key={i} index={i} item={attempt.questions[i]} grade={result} draft={attempt.drafts[i]}/>)}
      {masteryRows.length > 0 && <div className="exam-mastery-board" aria-label="知识掌握度看板">
        <div className="exam-mastery-head"><strong>知识掌握度看板</strong><small>按薄弱优先排序</small></div>
        <div className="exam-mastery-list">{masteryRows.map(row => <div className="exam-mastery-row" key={row.topic}>
          <div className="exam-mastery-label"><span>{row.topic}</span><span className={`pill ${row.level === 'mastered' ? 'gray' : row.level === 'review' ? 'amber' : 'red'}`}>{row.level === 'mastered' ? '已掌握' : row.level === 'review' ? '待巩固' : '薄弱点'} · {row.score}/{row.max}</span></div>
          <div className="ta-bar-track" aria-hidden="true"><i style={{width: `${Math.round(row.ratio * 100)}%`}}/></div>
        </div>)}</div>
      </div>}
      {pendingIndex < 0 && <div className="exam-task-actions">
        <strong>本轮 {scoreExam(attempt).score} / {scoreExam(attempt).max} 分</strong>
        {!attempt.plan && <button type="button" className="button primary" disabled={!configured || !!busy} onClick={() => buildPlan(attempt)}>生成复习计划</button>}
      </div>}
    </div>}
    {attempt?.plan && <div className="exam-task-block">
      <h3>复习计划 <small>{attempt.checkedSteps?.length || 0} / {attempt.plan.steps.length} 项完成</small></h3>
      <div className="exam-budget-bar"><span>每日可用时长</span><div className="segmented" aria-label="每日复习时长预算">{[30, 60, 90].map(mins => <button key={mins} type="button" className={dailyMinutes === mins ? 'selected' : ''} onClick={() => {setDailyMinutes(mins); try { localStorage.setItem(`yansi-exam-budget:${scope}`, String(mins)); } catch {} }}>{mins} 分钟</button>)}</div><button type="button" className="button secondary" disabled={!configured || !!busy} onClick={() => replanAdaptive(attempt)}>按薄弱点重排</button></div>
      <RichAnswer text={attempt.plan.summary}/>
      <ol className="exam-task-plan">{attempt.plan.steps.map((step, i) => <li key={i}>
        <label><input type="checkbox" checked={attempt.checkedSteps?.includes(i) || false} onChange={event => markStep(attempt.id, i, event.target.checked)}/><strong>标记完成：{step.topic}</strong></label>
        <RichAnswer text={step.activity}/><RichAnswer text={`自查：${step.check}`}/>
      </li>)}</ol>
      {confirmRetest ? <div className="notice exam-retest-confirm">
        <p className="exam-task-hint">复测成功后会用新题替换本轮题目和计划，保留本轮得分。生成失败不会丢失进度。</p>
        <div className="exam-task-actions"><button type="button" className="button secondary" disabled={!!busy} onClick={() => setConfirmRetest(false)}>返回计划</button>
          <button type="button" className="button primary" disabled={!configured || !!busy} onClick={() => start(attempt)}>生成复测题</button></div>
      </div> : <div className="exam-task-actions"><button type="button" className="button secondary" disabled={!configured || !!busy} onClick={() => setConfirmRetest(true)}><RotateCcw size={16} aria-hidden="true"/>开始复测</button></div>}
    </div>}
    {!!state?.resumeBackups?.length && <details className="exam-task-result"><summary>其他可继续的备考（{state.resumeBackups.length}）</summary>
      {state.resumeBackups.map(item=><div key={item.id} className="exam-task-actions"><span>{item.focus||'课程诊断'} · {item.grades.filter(Boolean).length} / {item.questions.length} 题</span><button type="button" className="button secondary" disabled={!!busy} onClick={()=>{
        setConfirmRetest(false);
        void updateExamTask(scope,course.id,old=>{const selected=old?.resumeBackups?.find(row=>row.id===item.id);if(!old||!selected)return old;return {...old,attempt:selected,resumeBackups:[...(old.attempt?[old.attempt]:[]),...old.resumeBackups!.filter(row=>row.id!==selected.id)]};}).catch(()=>setError('暂时无法打开该备考进度。'));
      }}>继续这轮</button></div>)}
    </details>}
    {!!pastScores.length && <details className="exam-task-result"><summary>往轮结果（{pastScores.length}）</summary><ol>
      {pastScores.map(result => <li key={result.id}>{new Date(result.at).toLocaleDateString('zh-CN')} · {result.score} / {result.max} 分</li>)}
    </ol></details>}
    <CourseStudyMemory scope={scope} courseId={course.id}/>
  </section>;
}

function QuestionResult({item, index, grade, draft}: {item: ExamAttempt['questions'][number]; index: number; grade: ExamGrade; draft: string}) {
  return <details className="exam-task-result"><summary>第 {index + 1} 题 · {item.topic} · {grade.score} / 2 分</summary>
    <RichAnswer text={item.prompt}/>
    {draft.trim() && <div><strong>文字作答</strong><p className="exam-task-answer-copy">{draft}</p></div>}
    {grade.observedAnswer && <div><strong>模型识读（请自行核对）</strong><RichAnswer text={grade.observedAnswer}/></div>}
    <div><strong>诊断反馈</strong><RichAnswer text={grade.feedback}/></div>
    <div><strong>参考解法</strong><RichAnswer text={grade.reference}/></div>
  </details>;
}

interface QuestionAnswerProps {
  item: ExamAttempt['questions'][number]; index: number; initialDraft: string; disabled: boolean;
  vision: boolean | null | undefined; maxFileBytes?: number | null;
  onDraft: (value: string) => void; onSubmit: (value: string, photo?: ExamPhoto) => void;
}
function QuestionAnswer({item, index, initialDraft, disabled, vision, maxFileBytes, onDraft, onSubmit}: QuestionAnswerProps) {
  const [answer, setAnswer] = useState(initialDraft), [photo, setPhoto] = useState<ExamPhoto>();
  const [error, setError] = useState(''), [reading, setReading] = useState(false);
  const input = useRef<HTMLInputElement>(null), ticket = useRef(0);
  const answerLabel = useId();
  const blocked = vision === false;
  useEffect(() => () => { ticket.current++; }, []);
  useEffect(() => { if (blocked) { ticket.current++; setPhoto(undefined); setReading(false); } }, [blocked]);

  async function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || blocked) return;
    const next = ++ticket.current;
    setError('');
    setPhoto(undefined);
    setReading(true);
    try {
      const value = await prepareExamPhoto(file, maxFileBytes);
      if (ticket.current === next) setPhoto(value);
    } catch (cause) {
      if (ticket.current === next) setError(errorText(cause));
    } finally {
      if (ticket.current === next) setReading(false);
    }
  }

  return <div className="exam-task-question">
    <h4>第 {index + 1} 题 · {item.topic}</h4><RichAnswer text={item.prompt}/>
    <label htmlFor={answerLabel}>文字答案</label>
    <textarea id={answerLabel} value={answer} maxLength={EXAM_ANSWER_MAX} rows={4} placeholder="写下你的结论和关键步骤" disabled={disabled}
      onChange={event => {const value = event.target.value; setAnswer(value); onDraft(value);}}/>
    <div className="exam-task-actions">
      <input ref={input} type="file" aria-label="答题图片" accept={EXAM_PHOTO_ACCEPT} onChange={event => void choose(event)} disabled={disabled || blocked || reading} hidden/>
      <button type="button" className="button secondary" disabled={disabled || blocked || reading} onClick={() => input.current?.click()}><ImagePlus size={16} aria-hidden="true"/>{photo ? '更换答题图片' : '选择答题图片'}</button>
      {photo && <button type="button" className="button secondary" disabled={disabled} onClick={() => {setPhoto(undefined); setError('');}}><X size={16} aria-hidden="true"/>移除图片</button>}
    </div>
    <p className="exam-task-hint">{blocked ? '当前模型不支持图片，可用文字作答或去 AI 服务配置切换模型。'
      : `${vision === true ? '模型声明支持图片。' : '模型的图片能力未确认，可尝试发送。'}图片仅在批阅时发给所配置的模型服务，原图不会保存；退出后需重新选择。`}</p>
    {reading && <p role="status" className="exam-task-hint">正在准备图片…</p>}
    {error && <p role="alert" className="notice amber">{error}</p>}
    {photo && <figure className="exam-task-photo"><img src={photo.image} alt="待批阅的答题图片"/><figcaption>{photo.name}</figcaption></figure>}
    <div className="exam-task-actions"><button type="button" className="button primary" disabled={disabled || reading || (!answer.trim() && !photo)}
      onClick={() => onSubmit(answer, blocked ? undefined : photo)}>提交批阅</button></div>
  </div>;
}
