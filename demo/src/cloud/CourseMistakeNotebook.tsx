import { useEffect, useMemo, useState, type ChangeEvent, type ClipboardEvent, type ReactNode } from 'react';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import {
  BookOpenCheck,
  CheckCircle2,
  Download,
  Eye,
  FileText,
  Flame,
  ImagePlus,
  Layers,
  LoaderCircle,
  Plus,
  Printer,
  RotateCcw,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { GENTLE_EASE, JELLY_TAP, SOFT_SPRING } from '../motionPresets';
import { hapticSoft, hapticTap } from '../haptics';
import { RichAnswer } from '../RichAnswer';
import { Modal } from '../Modal';
import { NATIVE } from '../runtime';
import '../studyNativeMotion.css';
import { cloudApi, type MistakeItem, type MistakeMastery } from './cloudApi';
import { isCloudOnline } from './cloudStore';
import { downloadMistakeMarkdown, type MistakeExportMode } from './mistakeMarkdownExport';
import {
  addCourseMistake,
  deleteCourseMistake,
  MISTAKE_TAG_PRESETS,
  refreshMistakes,
  reviewCourseMistake,
  useMistakeStore,
} from './mistakeStore';

function Problem({item}: {item: MistakeItem}) {
  const question = item.question.trim();
  const autoTitle = item.source === 'ai_chat' && question.replace(/\s+/g,' ').slice(0,32) === item.title.trim();
  return <>
    <div className="mistake-heading" role="heading" aria-level={3}>
      <RichAnswer text={autoTitle && question.length <= 100 ? question : autoTitle ? '对话原题' : item.title}/>
    </div>
    {question && question !== item.title.trim() && (!autoTitle || question.length > 100) &&
      <div className="yansi-mistake-q"><RichAnswer text={question}/></div>}
  </>;
}

function Pitfall({item}: {item: MistakeItem}) {
  const text = item.my_mistake.trim();
  if (!text || (item.source === 'ai_chat' && text === '对话自查与薄弱点定位')) return null;
  return <div className="mistake-pitfall"><small>错因</small><RichAnswer text={text}/></div>;
}

function Analysis({item, review=false}: {item: MistakeItem; review?: boolean}) {
  const [expanded,setExpanded] = useState(true);
  const long = !review && item.correct_analysis.length > 1600;
  return <div className="mistake-analysis">
    <div className="mistake-analysis-head">正解与避坑
      {long && <button type="button" className="text-button" aria-expanded={expanded}
        onClick={()=>setExpanded(!expanded)}>{expanded ? '收起解析' : '展开完整解析'}</button>}
    </div>
    {(!long || expanded) && (NATIVE ? <div className={`mistake-analysis-body ${expanded ? 'is-expanded' : 'is-collapsed'}`}><RichAnswer text={item.correct_analysis}/></div> : <RichAnswer text={item.correct_analysis}/>)}
    {item.source==='ai_chat' && item.correct_analysis.length===420 &&
      <small>这条旧收藏可能只保存了部分解析，可从原回答重新收藏补全。</small>}
  </div>;
}

const MASTERY_LABELS: Record<MistakeMastery, string> = {
  pending: '待复习',
  reviewing: '巩固中',
  mastered: '已掌握',
};

const MASTERY_TONE: Record<MistakeMastery, string> = {
  pending: 'amber',
  reviewing: 'blue',
  mastered: 'green',
};

function NativeOnlyPresence({ children, mode }: { children?: ReactNode; mode?: 'sync' | 'wait' }) {
  return NATIVE ? <PresenceCompat initial={false} mode={mode}>{children}</PresenceCompat> : <>{children}</>;
}

function PresenceCompat({
  children,
  initial,
  mode,
}: {
  children?: ReactNode;
  initial?: boolean;
  mode?: 'sync' | 'wait' | 'popLayout';
}) {
  return import.meta.env.VITEST ? (
    <>{children}</>
  ) : (
    <AnimatePresence initial={initial} mode={mode}>
      {children}
    </AnimatePresence>
  );
}

export function CourseMistakeNotebook({
  courseId,
  courseName,
  onAskYansi,
  onNotify,
}: {
  courseId: string;
  courseName: string;
  onAskYansi: (prompt: string) => void;
  onNotify?: (msg: string) => void;
}) {
  const store = useMistakeStore();
  const [masteryFilter, setMasteryFilter] = useState<'all' | MistakeMastery>('all');
  const [tagFilter, setTagFilter] = useState<string>('all');
  const [formOpen, setFormOpen] = useState(false);
  const [reviewingMode, setReviewingMode] = useState(false);
  const [reviewIds, setReviewIds] = useState<string[]>([]);
  const [reviewIndex, setReviewIndex] = useState(0);
  const [answerRevealed, setAnswerRevealed] = useState(false);
  const [sessionDoneCount, setSessionDoneCount] = useState(0);

  // Add form state
  const [title, setTitle] = useState('');
  const [question, setQuestion] = useState('');
  const [myMistake, setMyMistake] = useState('');
  const [correctAnalysis, setCorrectAnalysis] = useState('');
  const [selectedTags, setSelectedTags] = useState<string[]>(['概念混淆']);
  const [submitting, setSubmitting] = useState(false);

  // Screenshot / text AI extraction state
  const [extractText, setExtractText] = useState('');
  const [extractImage, setExtractImage] = useState('');
  const [extracting, setExtracting] = useState(false);

  // Exam review sheet export modal state
  const [exportOpen, setExportOpen] = useState(false);
  const [exportMode, setExportMode] = useState<MistakeExportMode>('exam');

  useEffect(() => {
    if (!store.loadedOnce) {
      void refreshMistakes();
    }
  }, [store.loadedOnce]);

  const courseItems = useMemo(
    () =>
      store.items
        .filter(item => item.course_id === courseId)
        .sort((a, b) => {
          const rank = (m: MistakeMastery) => (m === 'pending' ? 0 : m === 'reviewing' ? 1 : 2);
          const diff = rank(a.mastery) - rank(b.mastery);
          return diff !== 0 ? diff : b.created_at - a.created_at;
        }),
    [store.items, courseId],
  );

  const dueItems = useMemo(
    () => courseItems.filter(item => item.mastery !== 'mastered'),
    [courseItems],
  );

  const filteredItems = useMemo(
    () =>
      courseItems.filter(item => {
        if (masteryFilter !== 'all' && item.mastery !== masteryFilter) return false;
        if (tagFilter !== 'all' && !item.tags.includes(tagFilter)) return false;
        return true;
      }),
    [courseItems, masteryFilter, tagFilter],
  );

  const counts = useMemo(() => {
    let pending = 0;
    let reviewing = 0;
    let mastered = 0;
    for (const item of courseItems) {
      if (item.mastery === 'mastered') mastered += 1;
      else if (item.mastery === 'reviewing') reviewing += 1;
      else pending += 1;
    }
    return { total: courseItems.length, pending, reviewing, mastered };
  }, [courseItems]);

  const reviewQueue = dueItems.length > 0 ? dueItems : courseItems;
  const sessionDeck = useMemo(() => {
    if (!reviewIds.length) return reviewQueue;
    const byId = new Map(courseItems.map(item => [item.id, item]));
    return reviewIds.map(id => byId.get(id)).filter((item): item is MistakeItem => Boolean(item));
  }, [reviewIds, courseItems, reviewQueue]);
  const activeCard: MistakeItem | undefined =
    reviewingMode && sessionDeck.length > 0
      ? sessionDeck[Math.min(reviewIndex, sessionDeck.length - 1)]
      : undefined;

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim() || submitting) return;
    hapticTap();
    setSubmitting(true);
    try {
      await addCourseMistake({
        course_id: courseId,
        course_name: courseName,
        title: title.trim(),
        question: question.trim() || title.trim(),
        my_mistake: myMistake.trim() || '当时对该考点边界理解偏差',
        correct_analysis: correctAnalysis.trim() || '建议结合课程讲义复盘核心前提与边界条件。',
        tags: selectedTags.length ? selectedTags : ['概念混淆'],
        mastery: 'pending',
        source: 'manual',
      });
      setTitle('');
      setQuestion('');
      setMyMistake('');
      setCorrectAnalysis('');
      setSelectedTags(['概念混淆']);
      setExtractText('');
      setExtractImage('');
      setFormOpen(false);
      onNotify?.(`已收录到《${courseName}》错题本`);
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : '保存错题失败');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCardReview(item: MistakeItem, result: 'again' | 'hard' | 'good') {
    hapticTap();
    try {
      await reviewCourseMistake(item.id, result);
      const nextDone = sessionDoneCount + 1;
      setSessionDoneCount(nextDone);
      setAnswerRevealed(false);
      if (reviewIndex + 1 >= sessionDeck.length) {
        setReviewingMode(false);
        setReviewIds([]);
        setReviewIndex(0);
        onNotify?.(`本轮《${courseName}》错题复习完成，共巩固 ${nextDone} 题`);
      } else {
        setReviewIndex(i => i + 1);
      }
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : '更新复习状态失败');
    }
  }

  function startReviewSession() {
    if (!reviewQueue.length) return;
    hapticTap();
    setReviewIds(reviewQueue.map(item => item.id));
    setReviewIndex(0);
    setAnswerRevealed(false);
    setSessionDoneCount(0);
    setReviewingMode(true);
  }

  function handleExtractImageFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setExtractImage(reader.result);
      }
    };
    reader.readAsDataURL(file);
  }

  function handleExtractPaste(e: ClipboardEvent<HTMLElement>) {
    const items = e.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        const blob = item.getAsFile();
        if (!blob) continue;
        e.preventDefault();
        const reader = new FileReader();
        reader.onload = () => {
          if (typeof reader.result === 'string') {
            setExtractImage(reader.result);
            onNotify?.('已从剪贴板识别到错题截图');
          }
        };
        reader.readAsDataURL(blob);
        break;
      }
    }
  }

  async function handleAutoExtractMistake() {
    if ((!extractText.trim() && !extractImage) || extracting) return;
    hapticTap();
    setExtracting(true);
    try {
      if (isCloudOnline()) {
        const res = await cloudApi.extractMistake({
          course_id: courseId,
          course_name: courseName,
          text: extractText.trim() || undefined,
          image: extractImage || undefined,
        });
        if (res.title) setTitle(res.title);
        if (res.question) setQuestion(res.question);
        if (res.my_mistake) setMyMistake(res.my_mistake);
        if (res.correct_analysis) setCorrectAnalysis(res.correct_analysis);
        if (Array.isArray(res.tags) && res.tags.length > 0) {
          const valid = res.tags.filter(t => MISTAKE_TAG_PRESETS.includes(t as (typeof MISTAKE_TAG_PRESETS)[number]));
          if (valid.length > 0) setSelectedTags(valid);
        }
        onNotify?.(res.used_llm ? 'AI 已识别题目并自动填充错题字段' : '已按结构化规则提取题目要点并预填');
      } else {
        const lines = extractText.trim().split(/\r?\n/).map(s => s.trim()).filter(Boolean);
        const rawFirst = lines[0] || `《${courseName}》错题整理`;
        setTitle(rawFirst.slice(0, 38));
        setQuestion(extractText.trim() || `请复核截图中的《${courseName}》关键考点。`);
        if (!myMistake) setMyMistake('疑似边界条件或概念前提判断偏差（离线预填，可补充）');
        if (!correctAnalysis) setCorrectAnalysis('建议对照课程讲义核查前提假设、边界条件与公式推导步骤。');
        onNotify?.('离线快速预填完成，可按需微调后存入错题本');
      }
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : '自动识别失败，请尝试粘贴文字或手填');
    } finally {
      setExtracting(false);
    }
  }

  function toggleTag(tag: string) {
    hapticSoft();
    setSelectedTags(prev =>
      prev.includes(tag) ? (prev.length > 1 ? prev.filter(t => t !== tag) : prev) : [...prev, tag],
    );
  }

  return (
    <div className="yansi-mistake-notebook" data-tour="course-mistake-board">
      <div className="yansi-mistake-hero-bar">
        <div className="yansi-mistake-metrics">
          <div className="yansi-mistake-metric">
            <strong>{counts.pending}</strong>
            <span>待复习</span>
          </div>
          <div className="yansi-mistake-metric">
            <strong>{counts.reviewing}</strong>
            <span>巩固中</span>
          </div>
          <div className="yansi-mistake-metric is-done">
            <strong>{counts.mastered}</strong>
            <span>已掌握</span>
          </div>
        </div>

        <div className="yansi-mistake-top-actions">
          {courseItems.length > 0 && (
            <m.button
              type="button"
              className={`button ${reviewingMode ? 'secondary' : 'primary'} compact yansi-jelly-btn`}
              whileTap={JELLY_TAP}
              onClick={() => {
                if (reviewingMode) {
                  setReviewingMode(false);
                  setAnswerRevealed(false);
                } else {
                  startReviewSession();
                }
              }}
            >
              <Flame size={14} />
              <span>
                {reviewingMode
                  ? '退出卡片复习'
                  : dueItems.length > 0
                    ? `开始错题复习 (${dueItems.length})`
                    : '重温全部错题'}
              </span>
            </m.button>
          )}
          <m.button
            type="button"
            className="text-button yansi-jelly-btn"
            whileTap={JELLY_TAP}
            onClick={() => {
              hapticTap();
              onAskYansi(
                `请先调取我在《${courseName}》的错题本薄弱点（course_id=${courseId}），针对其中最容易混淆的概念对我发起 1 道渐进式抽查变式题；先让我思考，不要立刻剧透答案。`,
              );
            }}
          >
            <Sparkles size={14} />
            <span>让砚思抽查</span>
          </m.button>
          {courseItems.length > 0 && (
            <m.button
              type="button"
              className="text-button yansi-jelly-btn"
              whileTap={JELLY_TAP}
              onClick={() => {
                hapticSoft();
                setExportOpen(true);
              }}
            >
              <Download size={14} />
              <span>导出复习卷</span>
            </m.button>
          )}
          <m.button
            type="button"
            className="text-button yansi-jelly-btn"
            whileTap={JELLY_TAP}
            onClick={() => {
              hapticSoft();
              setFormOpen(v => !v);
            }}
          >
            {formOpen ? <X size={14} /> : <Plus size={14} />}
            <span>{formOpen ? '收起录入' : '记一道错题'}</span>
          </m.button>
        </div>
      </div>

      <PresenceCompat initial={false}>
        {formOpen && (
          <m.form
            key="mistake-add-form"
            className="yansi-mistake-form"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: GENTLE_EASE }}
            onSubmit={e => void handleCreate(e)}
          >
            <div className="yansi-mistake-form-inner" onPaste={handleExtractPaste}>
              <div className="yansi-mistake-extract-box">
                <div className="yansi-mistake-extract-head">
                  <strong><Sparkles size={13} /> 截图 / 粘贴题目 · AI 自动填表</strong>
                  <div className="yansi-mistake-extract-tools">
                    <label className="text-button tiny">
                      <input
                        type="file"
                        accept="image/*"
                        style={{ display: 'none' }}
                        onChange={handleExtractImageFile}
                      />
                      <ImagePlus size={13} /> 上传题目截图
                    </label>
                    {extractImage && (
                      <button
                        type="button"
                        className="text-button tiny"
                        onClick={() => setExtractImage('')}
                      >
                        清除截图
                      </button>
                    )}
                  </div>
                </div>
                <textarea
                  rows={2}
                  aria-label="粘贴题目原文或直接 Ctrl+V 粘贴错题截图"
                  placeholder="可在此粘贴题目文字，或直接 Ctrl+V 粘贴题干截图，然后点击右侧按钮一键提取…"
                  value={extractText}
                  onChange={e => setExtractText(e.target.value)}
                />
                {extractImage && (
                  <div className="yansi-mistake-extract-preview">
                    <img src={extractImage} alt="已附错题截图预览" />
                  </div>
                )}
                <div className="yansi-mistake-extract-foot">
                  <small>自动抽取标题、原题、易错点、正解与标签（填完仍可手动修改）</small>
                  <button
                    type="button"
                    className="button secondary compact"
                    disabled={(!extractText.trim() && !extractImage) || extracting}
                    onClick={() => void handleAutoExtractMistake()}
                  >
                    {extracting ? <LoaderCircle size={13} className="spin" /> : <Sparkles size={13} />}
                    {extracting ? 'AI 识别中…' : 'AI 自动识别并填表'}
                  </button>
                </div>
              </div>
              <div className="yansi-mistake-form-row">
                <label>
                  <span>错题标题 / 考点 *</span>
                  <input
                    required
                    placeholder="例如：最长前缀匹配与路由表优先级"
                    value={title}
                    onChange={e => setTitle(e.target.value)}
                  />
                </label>
              </div>
              <div className="yansi-mistake-form-row">
                <label>
                  <span>原题题干</span>
                  <textarea
                    rows={2}
                    placeholder="简要贴入题目描述或关键条件…"
                    value={question}
                    onChange={e => setQuestion(e.target.value)}
                  />
                </label>
              </div>
              <div className="yansi-mistake-form-grid">
                <label>
                  <span>我的错因 / 踩坑点</span>
                  <textarea
                    rows={2}
                    placeholder="我当时是怎么误判的？"
                    value={myMistake}
                    onChange={e => setMyMistake(e.target.value)}
                  />
                </label>
                <label>
                  <span>正解要点 / 避坑结论</span>
                  <textarea
                    rows={2}
                    placeholder="核心定理、公式边界或修正做法…"
                    value={correctAnalysis}
                    onChange={e => setCorrectAnalysis(e.target.value)}
                  />
                </label>
              </div>
              <div className="yansi-mistake-form-footer">
                <div className="yansi-mistake-tag-picker" role="group" aria-label="错因标签">
                  {MISTAKE_TAG_PRESETS.map(tag => (
                    <button
                      key={tag}
                      type="button"
                      className={`yansi-tag-chip ${selectedTags.includes(tag) ? 'is-active' : ''}`}
                      onClick={() => toggleTag(tag)}
                    >
                      {tag}
                    </button>
                  ))}
                </div>
                <div className="yansi-mistake-form-submit">
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => setFormOpen(false)}
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    className="button primary compact"
                    disabled={!title.trim() || submitting}
                  >
                    {submitting ? '保存中…' : '存入错题本'}
                  </button>
                </div>
              </div>
            </div>
          </m.form>
        )}
      </PresenceCompat>

      <PresenceCompat mode="wait">
        {reviewingMode && activeCard ? (
          <m.section
            key={`flashcard-${activeCard.id}`}
            className="yansi-mistake-flashcard"
            aria-label="主动回忆复习卡片"
            initial={{ opacity: 0, y: 10, scale: 0.985 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.985 }}
            transition={SOFT_SPRING}
          >
            <div className="yansi-flashcard-head">
              <span className="pill blue">
                <Layers size={12} /> 主动回忆 · 第 {Math.min(reviewIndex + 1, sessionDeck.length)} / {sessionDeck.length} 题
              </span>
              <div className="yansi-mistake-tags">
                {activeCard.tags.map(t => (
                  <span key={t} className="pill gray">
                    {t}
                  </span>
                ))}
                <span className={`pill ${MASTERY_TONE[activeCard.mastery]}`}>
                  {MASTERY_LABELS[activeCard.mastery]}
                </span>
              </div>
            </div>

            <Problem item={activeCard}/>
            <Pitfall item={activeCard}/>

            <NativeOnlyPresence mode="wait">
            {!answerRevealed ? (
              NATIVE ? (
                <m.div key="flashcard-reveal-btn" initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} transition={{duration:0.14}} className="yansi-flashcard-reveal-wrap">
                  <m.button
                  type="button"
                  className="button primary yansi-jelly-btn"
                  whileTap={JELLY_TAP}
                  onClick={() => {
                  hapticSoft();
                  setAnswerRevealed(true);
                  }}
                  >
                  <Eye size={15} />
                  <span>先自己想 5 秒，再翻开正解</span>
                  </m.button>
                  
                </m.div>
              ) : (
                <div className="yansi-flashcard-reveal-wrap">
                  <m.button
                  type="button"
                  className="button primary yansi-jelly-btn"
                  whileTap={JELLY_TAP}
                  onClick={() => {
                  hapticSoft();
                  setAnswerRevealed(true);
                  }}
                  >
                  <Eye size={15} />
                  <span>先自己想 5 秒，再翻开正解</span>
                  </m.button>
                  
                </div>
              )
            ) : (
<m.div
                key={NATIVE ? 'flashcard-answer' : undefined}
                className="yansi-flashcard-answer"
                initial={NATIVE ? { opacity: 0, y: 8 } : { opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={NATIVE ? { opacity: 0 } : undefined}
                transition={NATIVE ? { duration: 0.16, ease: GENTLE_EASE } : { duration: 0.2, ease: GENTLE_EASE }}
              >
                <Analysis item={activeCard} review/>
                <div className="yansi-flashcard-actions">
                  <div className="yansi-flashcard-grade-btns">
                    <m.button
                      type="button"
                      className="yansi-grade-btn is-again"
                      whileTap={JELLY_TAP}
                      onClick={() => void handleCardReview(activeCard, 'again')}
                    >
                      <RotateCcw size={13} />
                      <span>还容易错</span>
                    </m.button>
                    <m.button
                      type="button"
                      className="yansi-grade-btn is-hard"
                      whileTap={JELLY_TAP}
                      onClick={() => void handleCardReview(activeCard, 'hard')}
                    >
                      <span>再巩固一次</span>
                    </m.button>
                    <m.button
                      type="button"
                      className="yansi-grade-btn is-good"
                      whileTap={JELLY_TAP}
                      onClick={() => void handleCardReview(activeCard, 'good')}
                    >
                      <CheckCircle2 size={13} />
                      <span>已完全掌握</span>
                    </m.button>
                  </div>
                  <button
                    type="button"
                    className="text-button"
                    onClick={() =>
                      onAskYansi(
                        `围绕《${courseName}》这道错题给我出 1 道同考点的变式迁移题并陪我推演：\n标题：${activeCard.title}\n原题：${activeCard.question}\n我的错因：${activeCard.my_mistake}`,
                      )
                    }
                  >
                    <Sparkles size={13} />
                    <span>让砚思出同考点变式题</span>
                  </button>
                </div>
              </m.div>
            )}
            </NativeOnlyPresence>
          </m.section>
        ) : (
          <m.div
            key="mistake-list-panel"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.18, ease: GENTLE_EASE }}
          >
            {courseItems.length > 0 && (
              <div className="yansi-mistake-filters">
                <div className="local-filters">
                  {(['all', 'pending', 'reviewing', 'mastered'] as const).map(key => (
                    <button
                      key={key}
                      type="button"
                      className={masteryFilter === key ? 'selected' : ''}
                      onClick={() => setMasteryFilter(key)}
                    >
                      {key === 'all' ? `全部 ${counts.total}` : `${MASTERY_LABELS[key]} ${counts[key]}`}
                    </button>
                  ))}
                </div>
                <div className="yansi-mistake-tag-picker">
                  <button
                    type="button"
                    className={`yansi-tag-chip ${tagFilter === 'all' ? 'is-active' : ''}`}
                    onClick={() => setTagFilter('all')}
                  >
                    全部错因
                  </button>
                  {MISTAKE_TAG_PRESETS.map(tag => (
                    <button
                      key={tag}
                      type="button"
                      className={`yansi-tag-chip ${tagFilter === tag ? 'is-active' : ''}`}
                      onClick={() => setTagFilter(tagFilter === tag ? 'all' : tag)}
                    >
                      {tag}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {filteredItems.length === 0 ? (
              <div className="empty yansi-mistake-empty">
                <BookOpenCheck size={28} />
                <h3>{courseItems.length ? '当前筛选下没有错题' : `《${courseName}》错题本还是空的`}</h3>
                <p>
                  {courseItems.length
                    ? '切换上方掌握度或错因标签看看。'
                    : '做题遇到易错点，可以点击右上角「记一道错题」，或在砚思回答里一键「收入错题本」、在对话里直接让砚思帮你记录。'}
                </p>
              </div>
            ) : (
              <div className="yansi-mistake-list">
                <NativeOnlyPresence>
                {filteredItems.map(item => (
                  <m.article
                    key={item.id}
                    layout="position"
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={NATIVE ? { opacity: 0, scale: 0.96 } : undefined}
                    transition={SOFT_SPRING}
                    className={`yansi-mistake-card is-${item.mastery}`}
                  >
                    <div className="yansi-mistake-card-head">
                      <div className="yansi-mistake-card-titles">
                        <span className={`pill ${MASTERY_TONE[item.mastery]}`}>
                          {MASTERY_LABELS[item.mastery]}
                        </span>
                        {item.tags.map(t => (
                          <span key={t} className="pill gray">
                            {t}
                          </span>
                        ))}
                        {item.source === 'agent' && <span className="pill blue">砚思自动收录</span>}
                      </div>
                      <button
                        type="button"
                        className="icon-button tiny"
                        aria-label={`删除错题 ${item.title}`}
                        onClick={() => {
                          hapticSoft();
                          void deleteCourseMistake(item.id);
                        }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>

                    <Problem item={item}/>
                    <Pitfall item={item}/>
                    <Analysis item={item}/>

                    <div className="yansi-mistake-card-foot">
                      <span>已复习 {item.review_count || 0} 次</span>
                      <div className="yansi-mistake-card-actions">
                        {item.mastery !== 'mastered' ? (
                          <button
                            type="button"
                            className="text-button"
                            onClick={() => void reviewCourseMistake(item.id, 'good')}
                          >
                            <CheckCircle2 size={13} />
                            <span>标为已掌握</span>
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="text-button"
                            onClick={() => void reviewCourseMistake(item.id, 'again')}
                          >
                            <RotateCcw size={13} />
                            <span>重新巩固</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="text-button"
                          onClick={() =>
                            onAskYansi(
                              `围绕《${courseName}》这道错题给我出 1 道针对性变式练习并引导我排查错误：\n标题：${item.title}\n原题：${item.question}\n我的错因：${item.my_mistake}`,
                            )
                          }
                        >
                          <Sparkles size={13} />
                          <span>让砚思出变式题</span>
                        </button>
                      </div>
                    </div>
                  </m.article>
                ))}
                </NativeOnlyPresence>
              </div>
            )}
          </m.div>
        )}
      </PresenceCompat>

      {exportOpen && <Modal title={`导出《${courseName}》复习资料`} onClose={() => setExportOpen(false)}>
        <div className="yansi-export-modal-body">
          <p className="subtle">
            将当前课程已积累的 {courseItems.length} 道错题整理为可打印 A4 PDF 或离线 Markdown 讲义（支持 KaTeX 数学公式）。
          </p>
          <div className="yansi-export-options" role="radiogroup" aria-label="选择导出排版模式">
            <button
              type="button"
              role="radio"
              aria-checked={exportMode === 'exam'}
              className={`yansi-export-option ${exportMode === 'exam' ? 'is-selected' : ''}`}
              onClick={() => setExportMode('exam')}
            >
              <strong>考前自测卷（题答分离）</strong>
              <span>前半部分仅列原题与草稿留白，另起一页汇总曾踩错因与标准解析，适合自测刷题。</span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={exportMode === 'cheatsheet'}
              className={`yansi-export-option ${exportMode === 'cheatsheet' ? 'is-selected' : ''}`}
              onClick={() => setExportMode('cheatsheet')}
            >
              <strong>错因速查讲义（按错因聚类）</strong>
              <span>按「概念混淆 / 推导失误 / 代码边界」等标签归类排布，适合考前集中速览。</span>
            </button>
          </div>
          <div className="button-row" style={{ marginTop: 14 }}>
            <button
              type="button"
              className="button primary"
              onClick={async () => {
                const { exportMistakePrintPdf } = await import('./mistakeExport');
                const mode = exportMistakePrintPdf(courseName, courseItems, exportMode);
                setExportOpen(false);
                onNotify?.(
                  mode === 'print'
                    ? `已打开《${courseName}》A4 打印预览，可另存为 PDF`
                    : `已导出《${courseName}》排版讲义 HTML 文件（含公式样式）`,
                );
              }}
            >
              <Printer size={14} /> 打印 / 导出 A4 PDF
            </button>
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                downloadMistakeMarkdown(courseName, courseItems, exportMode);
                setExportOpen(false);
                onNotify?.(`已下载《${courseName}》Markdown 复习讲义`);
              }}
            >
              <FileText size={14} /> 下载 Markdown (.md)
            </button>
          </div>
        </div>
      </Modal>}
    </div>
  );
}
