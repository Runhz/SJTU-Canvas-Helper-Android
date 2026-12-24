import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  BookOpen,
  BookmarkCheck,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Crop,
  GitFork,
  Layers,
  LoaderCircle,
  Maximize2,
  Minimize2,
  PenLine,
  Plus,
  RefreshCw,
  Sparkles,
  Square,
  TriangleAlert,
  ZoomIn,
} from 'lucide-react';
import type { Course, CourseFile } from './domain';
import type { AiPayload } from './chatHistory';
import { newConversation, saveConversation } from './chatHistory';
import { RichAnswer } from './DeferredAnswer';
import { ImageCropper } from './ImageCropper';
import { safeFile, saveNote } from './studyLibrary';
import { addCourseMistake } from './cloud/mistakeStore';
import * as runtime from './runtime';
import {
  attachBranchToDeck,
  buildScopedBranchContext,
  DECK_STATUS_META,
  DECK_STYLE_OPTIONS,
  getDeckStyleOption,
  guideProgress,
  patchDeckGuide,
  updateDeckSection,
  type DeckBranchRef,
  type DeckLectureStyle,
  type DeckSection,
  type DeckSectionStatus,
  type DeckStudyGuide,
} from './deckStudyStore';
import {
  cancelDeckJob,
  getDeckJobState,
  prepareDeckLocal,
  startOutlineJob,
  startSectionLectureJob,
  subscribeDeckJobs,
} from './deckStudyEngine';
import './deckStudy.css';

const AiChat = lazy(() => import('./AiChat').then(mod => ({ default: mod.AiChat })));

interface CropBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

const ZOOM_STEPS = [100, 135, 175] as const;

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}

function buildCropRect(a: { x: number; y: number }, b: { x: number; y: number }): CropBox {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    w: Math.abs(b.x - a.x),
    h: Math.abs(b.y - a.y),
  };
}

function cropImageToJpeg(img: HTMLImageElement, crop: CropBox): string {
  const natW = img.naturalWidth || 1000;
  const natH = img.naturalHeight || 750;
  const sx = Math.round(natW * crop.x);
  const sy = Math.round(natH * crop.y);
  const sw = Math.max(16, Math.round(natW * crop.w));
  const sh = Math.max(16, Math.round(natH * crop.h));
  const scale = Math.min(1, 1280 / Math.max(sw, sh));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(sw * scale));
  canvas.height = Math.max(1, Math.round(sh * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法裁剪当前画面');
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.88);
}

function extractMistakeDraft(section: DeckSection): { title: string; question: string; analysis: string } {
  const md = section.lectureMarkdown || '';
  const match = md.match(/###\s*核心要点与易错提示([\s\S]*)$/);
  const tail = (match?.[1] || section.summary || '').trim().slice(0, 600);
  return {
    title: `${section.title} · 易错点`,
    question: `复习课件第 ${section.pageStart}–${section.pageEnd} 页「${section.title}」时，有哪些关键前提或容易混淆的地方？`,
    analysis: tail || section.summary,
  };
}

export interface DeckStudyStudioProps {
  scope: string;
  accountId?: string;
  courseId: string;
  courseName?: string;
  file: CourseFile;
  courses?: readonly Course[];
  initialPage?: number;
  maximized?: boolean;
  modelName?: string;
  onConfigureModel?: () => void;
  onOpenInMain?: (conversationId: string) => void;
  onTime?: (href: string, payload?: AiPayload) => void;
  onNotify?: (message: string) => void;
  onPage?: (page: number) => void;
  onExit: () => void;
}

export function DeckStudyStudio({
  scope,
  accountId,
  courseId,
  courseName = '',
  file,
  courses = [],
  initialPage,
  maximized = false,
  modelName,
  onConfigureModel,
  onOpenInMain,
  onTime,
  onNotify,
  onPage,
  onExit,
}: DeckStudyStudioProps) {
  const [guide, setGuide] = useState<DeckStudyGuide | null>(null);
  const [initError, setInitError] = useState('');
  const [currentPage, setCurrentPage] = useState<number>(Math.max(1, initialPage || 1));
  const [pageInput, setPageInput] = useState(String(Math.max(1, initialPage || 1)));
  const [jumped, setJumped] = useState(false);
  const jumpTimer = useRef<ReturnType<typeof setTimeout>>();

  const [rightTab, setRightTab] = useState<'lecture' | 'chat'>('lecture');
  const [outlineOpen, setOutlineOpen] = useState(true);
  const [selectedStyle, setSelectedStyle] = useState<DeckLectureStyle>('intuition');
  const [slideCollapsed, setSlideCollapsed] = useState(false);
  const [zoomIdx, setZoomIdx] = useState(0);

  // Split drag via zero-re-render CSS custom property
  const bodyRef = useRef<HTMLDivElement>(null);
  const studioRef = useRef<HTMLElement>(null);
  const splitRef = useRef(0.47);
  const dragRef = useRef<{ x: number; width: number; ratio: number; raf?: number } | null>(null);
  const [draggingSplit, setDraggingSplit] = useState(false);

  // PDF page rendering cache (LRU max 8)
  const pageCacheRef = useRef<Map<number, string>>(new Map());
  const [pdfImage, setPdfImage] = useState('');
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pdfError, setPdfError] = useState('');
  const slideImgRef = useRef<HTMLImageElement>(null);

  // Crop & Annotate state
  const [cropMode, setCropMode] = useState(false);
  const [cropBox, setCropBox] = useState<CropBox | null>(null);
  const [cropPending, setCropPending] = useState(false);
  const cropStartRef = useRef<{ x: number; y: number } | null>(null);
  const [annotateImage, setAnnotateImage] = useState<string | null>(null);

  // Active branch conversation in Tab 2
  const [activeBranchId, setActiveBranchId] = useState<string>('');
  const [activeBranchPayload, setActiveBranchPayload] = useState<AiPayload | null>(null);
  const [activeBranchTitle, setActiveBranchTitle] = useState<string>('');
  const [showAllBranches, setShowAllBranches] = useState(false);

  // Note & Mistake actions
  const [noteSavedKey, setNoteSavedKey] = useState('');
  const [mistakeOpen, setMistakeOpen] = useState(false);
  const [mistakeDraft, setMistakeDraft] = useState({ title: '', question: '', myMistake: '', analysis: '' });
  const [mistakeSaving, setMistakeSaving] = useState(false);
  const [mistakeSavedKey, setMistakeSavedKey] = useState('');

  const notify = useCallback(
    (msg: string) => {
      if (onNotify) onNotify(msg);
      else if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('yansi-deck-notify', { detail: { message: msg } }));
      }
    },
    [onNotify],
  );

  // Load or locally parse the deck (ZERO AI calls!)
  const loadLocal = useCallback(
    (force = false) => {
      let alive = true;
      setInitError('');
      void prepareDeckLocal({
        scope,
        accountId,
        courseId,
        courseName,
        file,
        force,
      })
        .then(result => {
          if (!alive) return;
          setGuide(result);
          setSelectedStyle(result.defaultStyle || 'intuition');
          const nextPage = clamp(initialPage || result.lastPage || 1, 1, Math.max(1, result.totalPages));
          setCurrentPage(nextPage);
          setPageInput(String(nextPage));
          const hasGenerated = result.sections.some(s => s.lectureMarkdown);
          if (hasGenerated) setOutlineOpen(false);
        })
        .catch(err => {
          if (!alive) return;
          setInitError(String(err instanceof Error ? err.message : err).replace(/^Error:\s*/, ''));
        });
      return () => {
        alive = false;
      };
    },
    [scope, accountId, courseId, courseName, file.id, file.name, file.updated, file.raw?.updatedAt, initialPage],
  );

  useEffect(() => loadLocal(false), [loadLocal]);

  // Subscribe to background job updates for this guide
  const guideId = guide?.id || '';
  const job = useSyncExternalStore(
    subscribeDeckJobs,
    () => getDeckJobState(guideId),
    () => getDeckJobState(guideId),
  );

  // Listen for guide persistence updates (e.g., job finished while user navigated back in)
  useEffect(() => {
    if (!guideId) return;
    const onUpdated = (ev: Event) => {
      const detail = (ev as CustomEvent<{ guideId?: string }>).detail;
      if (detail?.guideId !== guideId) return;
      void import('./deckStudyStore').then(mod =>
        mod.readDeckGuide(scope, file.id, guide?.fileVersion || '').then(fresh => {
          if (fresh) setGuide(fresh);
        }),
      );
    };
    window.addEventListener('yansi-deck-updated', onUpdated);
    return () => window.removeEventListener('yansi-deck-updated', onUpdated);
  }, [guideId, scope, file.id, guide?.fileVersion]);

  const totalPages = guide?.totalPages || 0;
  const activeSlide = guide?.slides.find(s => s.page === currentPage) || guide?.slides[0];
  const progress = useMemo(() => guideProgress(guide), [guide]);

  const activeSection = useMemo(() => {
    if (!guide || !guide.sections.length) return undefined;
    return (
      guide.sections.find(s => s.id === guide.activeSectionId) ||
      guide.sections.find(s => currentPage >= s.pageStart && currentPage <= s.pageEnd) ||
      guide.sections[0]
    );
  }, [guide, currentPage]);

  const activeSectionJob = activeSection ? job.sections[activeSection.id] : undefined;

  const canRenderPdfPage = Boolean(runtime.NATIVE && guide?.ext === 'pdf' && guide.preparedId);

  // Render native PDF page image with LRU cache + next-page preload
  useEffect(() => {
    if (!canRenderPdfPage || !guide?.preparedId) {
      setPdfImage('');
      setPdfError('');
      return;
    }
    const targetPage = currentPage;
    const cached = pageCacheRef.current.get(targetPage);
    if (cached) {
      setPdfImage(cached);
      setPdfError('');
      setPdfLoading(false);
    } else {
      let alive = true;
      setPdfLoading(true);
      setPdfError('');
      void runtime
        .native<{ image: string }>('documentPage', {
          scope,
          id: guide.preparedId,
          page: targetPage - 1,
          width: 1200,
        })
        .then(res => {
          if (!alive) return;
          if (!res?.image) throw new Error('页面图像为空');
          const cache = pageCacheRef.current;
          cache.set(targetPage, res.image);
          while (cache.size > 8) {
            const firstKey = cache.keys().next().value;
            if (firstKey !== undefined) cache.delete(firstKey);
          }
          setPdfImage(res.image);
          setPdfLoading(false);

          // Preload next page quietly when idle
          if (targetPage < guide.totalPages && !cache.has(targetPage + 1)) {
            void runtime
              .native<{ image: string }>('documentPage', {
                scope,
                id: guide.preparedId,
                page: targetPage,
                width: 1200,
              })
              .then(next => {
                if (next?.image && !cache.has(targetPage + 1)) {
                  cache.set(targetPage + 1, next.image);
                  while (cache.size > 8) {
                    const fk = cache.keys().next().value;
                    if (fk !== undefined) cache.delete(fk);
                  }
                }
              })
              .catch(() => {});
          }
        })
        .catch(err => {
          if (!alive) return;
          setPdfError(String(err instanceof Error ? err.message : err).replace(/^Error:\s*/, ''));
          setPdfLoading(false);
        });
      return () => {
        alive = false;
      };
    }
  }, [canRenderPdfPage, guide?.preparedId, guide?.totalPages, currentPage, scope]);

  const jumpToPage = useCallback(
    (page: number, pulse = true) => {
      if (!totalPages) return;
      const clamped = clamp(Math.round(page), 1, totalPages);
      setCurrentPage(clamped);
      setPageInput(String(clamped));
      setCropBox(null);
      setCropPending(false);
      onPage?.(clamped);
      if (slideCollapsed) setSlideCollapsed(false);
      if (pulse) {
        setJumped(false);
        requestAnimationFrame(() => setJumped(true));
        clearTimeout(jumpTimer.current);
        jumpTimer.current = setTimeout(() => setJumped(false), 900);
      }
      if (guide) {
        void patchDeckGuide(scope, guide.id, cur => ({ ...cur, lastPage: clamped }));
      }
    },
    [totalPages, onPage, slideCollapsed, guide, scope],
  );

  useEffect(() => () => clearTimeout(jumpTimer.current), []);

  // Keep page input synced
  useEffect(() => {
    setPageInput(String(currentPage));
  }, [currentPage]);

  // Select section
  const selectSection = useCallback(
    (section: DeckSection, jump = true) => {
      if (!guide) return;
      setMistakeOpen(false);
      setGuide(prev => (prev ? { ...prev, activeSectionId: section.id } : prev));
      void patchDeckGuide(scope, guide.id, cur => ({ ...cur, activeSectionId: section.id }));
      if (jump && (currentPage < section.pageStart || currentPage > section.pageEnd)) {
        jumpToPage(section.pageStart, true);
      }
    },
    [guide, scope, currentPage, jumpToPage],
  );

  // Manual Outline Trigger
  const handleGenerateOutline = useCallback(() => {
    if (!guide) return;
    void startOutlineJob(guide, selectedStyle)
      .then(updated => {
        if (updated) {
          setGuide(updated);
          setOutlineOpen(true);
        }
      })
      .catch(err => {
        notify(`大纲生成未完成：${String(err instanceof Error ? err.message : err).replace(/^Error:\s*/, '')}`);
      });
  }, [guide, selectedStyle, notify]);

  // Manual Section Lecture Trigger
  const handleGenerateSection = useCallback(
    (sectionId: string, style?: DeckLectureStyle) => {
      if (!guide) return;
      setGuide(prev => (prev ? { ...prev, activeSectionId: sectionId } : prev));
      setOutlineOpen(false);
      setRightTab('lecture');
      void startSectionLectureJob(guide, sectionId, style ?? selectedStyle)
        .then(updated => {
          if (updated) setGuide(updated);
        })
        .catch(err => {
          notify(`本章精讲未完成：${String(err instanceof Error ? err.message : err).replace(/^Error:\s*/, '')}`);
        });
    },
    [guide, selectedStyle, notify],
  );

  const handleSetStatus = useCallback(
    (section: DeckSection, status: DeckSectionStatus) => {
      if (!guide) return;
      setGuide(prev =>
        prev
          ? {
              ...prev,
              sections: prev.sections.map(s => (s.id === section.id ? { ...s, status } : s)),
            }
          : prev,
      );
      void updateDeckSection(scope, guide.id, section.id, { status });
    },
    [guide, scope],
  );

  // Save current section lecture as a StudyNote
  const handleSaveNote = useCallback(async () => {
    if (!guide || !activeSection?.lectureMarkdown?.trim()) return;
    const key = `${guide.id}:${activeSection.id}`;
    try {
      await saveNote({
        id: `note-deck-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        scope,
        courseId,
        title: `${file.name} · ${activeSection.title}`,
        body: activeSection.lectureMarkdown,
        file: safeFile(file),
        page: clamp(currentPage, activeSection.pageStart, activeSection.pageEnd),
        updatedAt: Date.now(),
      });
      setNoteSavedKey(key);
      notify('已存入本页笔记');
      setTimeout(() => setNoteSavedKey(prev => (prev === key ? '' : prev)), 2600);
    } catch {
      notify('笔记保存失败，请重试');
    }
  }, [guide, activeSection, scope, courseId, file, currentPage, notify]);

  // Save pitfall to CourseMistakeNotebook
  const handleOpenMistake = useCallback(() => {
    if (!activeSection) return;
    if (!mistakeOpen) {
      const draft = extractMistakeDraft(activeSection);
      setMistakeDraft({ title: draft.title, question: draft.question, myMistake: '', analysis: draft.analysis });
    }
    setMistakeOpen(v => !v);
  }, [activeSection, mistakeOpen]);

  const handleSubmitMistake = useCallback(async () => {
    if (!guide || !activeSection || !mistakeDraft.title.trim()) return;
    setMistakeSaving(true);
    try {
      await addCourseMistake({
        course_id: courseId,
        course_name: courseName || '课程',
        title: mistakeDraft.title.trim(),
        question: mistakeDraft.question.trim() || `${file.name} · P${activeSection.pageStart}–P${activeSection.pageEnd}`,
        my_mistake: mistakeDraft.myMistake.trim() || '精讲重点易混淆概念，需二次巩固。',
        correct_analysis: mistakeDraft.analysis.trim() || activeSection.summary,
        tags: ['概念混淆'],
        mastery: 'pending',
        source: 'manual',
      });
      const key = `${guide.id}:${activeSection.id}`;
      setMistakeSavedKey(key);
      setMistakeOpen(false);
      notify('已记入课程错题本');
      setTimeout(() => setMistakeSavedKey(prev => (prev === key ? '' : prev)), 2600);
    } catch {
      notify('保存错题失败，请重试');
    } finally {
      setMistakeSaving(false);
    }
  }, [guide, activeSection, mistakeDraft, courseId, courseName, file.name, notify]);

  // Create scoped YanSi branch conversation
  const createDeckBranch = useCallback(
    async (opts: { page?: number; section?: DeckSection; cropImage?: string; titleHint?: string }) => {
      if (!guide) return;
      const targetPage = clamp(opts.page ?? currentPage, 1, Math.max(1, guide.totalPages));
      const targetSection =
        opts.section ||
        guide.sections.find(s => targetPage >= s.pageStart && targetPage <= s.pageEnd) ||
        activeSection;
      const title =
        opts.titleHint?.trim() ||
        `${file.name.replace(/\.[^.]+$/, '').slice(0, 14)} · P${targetPage}${targetSection ? ` ${targetSection.title.slice(0, 10)}` : ''}`;
      const contextText = buildScopedBranchContext(guide, targetSection, targetPage);
      const numericId = Number(file.id);
      const payload: AiPayload = {
        mode: 'materials',
        args: {
          ...(Number.isFinite(numericId) ? { file: { id: numericId } } : {}),
          fileId: file.id,
          docId: file.docId || String(file.id),
          fileName: file.name,
          title,
          courseId,
          page: targetPage,
          readMode: 'full',
          deckBranch: true,
          deckGuideId: guide.id,
          ...(targetSection ? { deckSectionId: targetSection.id } : {}),
          contextLabel: `${file.name} · P${targetPage}`,
          text: contextText,
          ...(opts.cropImage ? { screenshot: opts.cropImage } : {}),
        },
      };
      const conv = newConversation(scope, title, payload);
      await saveConversation(conv);
      const ref: DeckBranchRef = {
        conversationId: conv.id,
        title,
        page: targetPage,
        sectionId: targetSection?.id,
        hasCrop: Boolean(opts.cropImage),
        createdAt: conv.createdAt,
      };
      const updated = await attachBranchToDeck(scope, guide.id, targetSection?.id, ref);
      if (updated) setGuide(updated);
      setActiveBranchId(conv.id);
      setActiveBranchTitle(title);
      setActiveBranchPayload({ ...payload, args: { ...payload.args, conversationId: conv.id } });
      setRightTab('chat');
      setCropMode(false);
      setCropBox(null);
      setCropPending(false);
    },
    [guide, currentPage, activeSection, file, courseId, scope],
  );

  const openExistingBranch = useCallback(
    (ref: DeckBranchRef) => {
      const numericId = Number(file.id);
      const payload: AiPayload = {
        mode: 'materials',
        args: {
          conversationId: ref.conversationId,
          ...(Number.isFinite(numericId) ? { file: { id: numericId } } : {}),
          fileId: file.id,
          docId: file.docId || String(file.id),
          fileName: file.name,
          title: ref.title,
          courseId,
          page: ref.page,
          deckBranch: true,
          deckGuideId: guide?.id || '',
          ...(ref.sectionId ? { deckSectionId: ref.sectionId } : {}),
        },
      };
      setActiveBranchId(ref.conversationId);
      setActiveBranchTitle(ref.title);
      setActiveBranchPayload(payload);
      setRightTab('chat');
      if (ref.page !== currentPage) jumpToPage(ref.page, true);
    },
    [file, courseId, guide?.id, currentPage, jumpToPage],
  );

  // Branch list for Tab 2 strip
  const allBranches = useMemo<DeckBranchRef[]>(() => {
    if (!guide) return [];
    const seen = new Set<string>();
    const out: DeckBranchRef[] = [];
    for (const s of guide.sections) {
      for (const b of s.branches) {
        if (seen.has(b.conversationId)) continue;
        seen.add(b.conversationId);
        out.push(b);
      }
    }
    return out.sort((a, b) => b.createdAt - a.createdAt);
  }, [guide]);

  const visibleBranches = showAllBranches
    ? allBranches
    : activeSection?.branches.length
      ? activeSection.branches
      : allBranches;

  // Box-select pointer handlers on PDF image
  const imgPoint = (ev: ReactPointerEvent) => {
    const el = ev.currentTarget.getBoundingClientRect();
    return {
      x: clamp((ev.clientX - el.left) / Math.max(1, el.width), 0, 1),
      y: clamp((ev.clientY - el.top) / Math.max(1, el.height), 0, 1),
    };
  };

  const handleCropDown = (ev: ReactPointerEvent<HTMLDivElement>) => {
    if (!cropMode || !pdfImage) return;
    ev.preventDefault();
    const p = imgPoint(ev);
    cropStartRef.current = p;
    setCropPending(false);
    setCropBox({ x: p.x, y: p.y, w: 0, h: 0 });
    ev.currentTarget.setPointerCapture?.(ev.pointerId);
  };

  const handleCropMove = (ev: ReactPointerEvent<HTMLDivElement>) => {
    if (!cropStartRef.current) return;
    setCropBox(buildCropRect(cropStartRef.current, imgPoint(ev)));
  };

  const handleCropUp = (ev: ReactPointerEvent<HTMLDivElement>) => {
    if (!cropStartRef.current) return;
    const rect = buildCropRect(cropStartRef.current, imgPoint(ev));
    cropStartRef.current = null;
    if (rect.w > 0.03 && rect.h > 0.03) {
      setCropBox(rect);
      setCropPending(true);
    } else {
      setCropBox(null);
      setCropPending(false);
    }
  };

  const handleAskCrop = () => {
    if (!cropBox || !slideImgRef.current) return;
    try {
      const dataUrl = cropImageToJpeg(slideImgRef.current, cropBox);
      void createDeckBranch({ page: currentPage, section: activeSection, cropImage: dataUrl });
    } catch (err) {
      notify(String(err instanceof Error ? err.message : err));
    }
  };

  const handleAnnotateCrop = () => {
    if (!slideImgRef.current && !pdfImage) return;
    try {
      const src =
        cropBox && slideImgRef.current ? cropImageToJpeg(slideImgRef.current, cropBox) : pdfImage;
      setAnnotateImage(src);
      setCropMode(false);
      setCropBox(null);
      setCropPending(false);
    } catch {
      if (pdfImage) setAnnotateImage(pdfImage);
    }
  };

  // Zero-re-render RAF split drag
  const handleSplitDown = (ev: ReactPointerEvent<HTMLDivElement>) => {
    if (!bodyRef.current) return;
    ev.preventDefault();
    const box = bodyRef.current.getBoundingClientRect();
    dragRef.current = { x: ev.clientX, width: Math.max(1, box.width), ratio: splitRef.current };
    setDraggingSplit(true);
    ev.currentTarget.setPointerCapture?.(ev.pointerId);
  };

  const handleSplitMove = (ev: ReactPointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const next = clamp(d.ratio + (ev.clientX - d.x) / d.width, 0.32, 0.68);
    splitRef.current = next;
    if (!d.raf) {
      d.raf = requestAnimationFrame(() => {
        d.raf = undefined;
        bodyRef.current?.style.setProperty('--deck-split', String(splitRef.current));
      });
    }
  };

  const handleSplitUp = () => {
    const d = dragRef.current;
    if (!d) return;
    if (d.raf) cancelAnimationFrame(d.raf);
    dragRef.current = null;
    setDraggingSplit(false);
  };

  const zoom = ZOOM_STEPS[zoomIdx];
  const activeIndex = activeSection && guide ? guide.sections.findIndex(s => s.id === activeSection.id) : -1;
  const prevSec = activeIndex > 0 && guide ? guide.sections[activeIndex - 1] : undefined;
  const nextSec = activeIndex >= 0 && guide && activeIndex < guide.sections.length - 1 ? guide.sections[activeIndex + 1] : undefined;

  return (
    <section
      ref={studioRef}
      className={`deck-studio ${maximized ? 'is-maximized' : ''} ${draggingSplit ? 'is-dragging' : ''}`}
      aria-label={`砚思精讲 ${file.name}`}
    >
      {/* Top Studio Header */}
      <header className="deck-topbar">
        <button type="button" className="deck-topbar-back" onClick={onExit}>
          <ChevronLeft size={16} />
          <span>返回预览</span>
        </button>
        <div className="deck-topbar-title">
          <h2 title={file.name}>{file.name}</h2>
          {progress.total > 0 ? (
            <span className={`deck-topbar-badge ${progress.completed > 0 ? 'is-active' : ''}`}>
              已学 {progress.completed}/{progress.total} 章
            </span>
          ) : guide ? (
            <span className="deck-topbar-badge">{guide.totalPages} 页 · 0 Token</span>
          ) : null}
        </div>
        <div className="deck-topbar-actions">
          {guide && guide.sections.length > 0 && rightTab === 'lecture' && (
            <button
              type="button"
              className={`deck-ghost-pill ${outlineOpen ? 'is-on' : ''}`}
              onClick={() => setOutlineOpen(v => !v)}
            >
              <Layers size={13} />
              <span>目录</span>
            </button>
          )}
          <button
            type="button"
            className="deck-ghost-pill deck-mobile-collapse"
            aria-label={slideCollapsed ? '展开课件' : '折叠课件'}
            onClick={() => setSlideCollapsed(v => !v)}
          >
            {slideCollapsed ? <Maximize2 size={13} /> : <Minimize2 size={13} />}
          </button>
        </div>
      </header>

      {/* Main Split Workspace */}
      <div
        ref={bodyRef}
        className="deck-body"
        style={{ ['--deck-split' as string]: String(splitRef.current) }}
      >
        {/* Left Pane: Slide / PDF Stage */}
        <div className={`deck-slide-pane ${slideCollapsed ? 'is-collapsed' : ''}`}>
          {slideCollapsed ? (
            <button type="button" className="deck-collapsed-strip" onClick={() => setSlideCollapsed(false)}>
              <strong>
                P{currentPage} / {totalPages || '—'} · {activeSlide?.title || file.name}
              </strong>
              <span>
                展开课件 <ChevronDown size={15} />
              </span>
            </button>
          ) : (
            <>
              <div className={`deck-slide-scroll ${zoom > 100 ? 'is-zoomed' : ''}`}>
                {initError ? (
                  <div className="deck-setup-card" style={{ maxWidth: 420 }}>
                    <div className="deck-setup-head">
                      <div className="deck-setup-icon">
                        <TriangleAlert size={19} />
                      </div>
                      <div>
                        <h3>本地解析未完成</h3>
                        <p>{initError}</p>
                      </div>
                    </div>
                    <button type="button" className="deck-primary-btn" onClick={() => loadLocal(true)}>
                      <RefreshCw size={15} />
                      重试本地解析
                    </button>
                  </div>
                ) : !guide || job.preparing ? (
                  <div className="deck-slide-loading" role="status">
                    <LoaderCircle size={22} className="spin" />
                    <span>{job.preparePhase || '正在本地准备课件（0 Token）…'}</span>
                  </div>
                ) : canRenderPdfPage ? (
                  <div
                    className={`deck-slide-frame ${jumped ? 'is-jumped' : ''}`}
                    style={zoom > 100 ? { width: `${zoom}%`, maxWidth: 'none' } : undefined}
                  >
                    {pdfLoading && !pdfImage ? (
                      <div className="deck-slide-loading" role="status">
                        <LoaderCircle size={20} className="spin" />
                        <span>正在渲染第 {currentPage} 页…</span>
                      </div>
                    ) : pdfError && !pdfImage ? (
                      <div className="deck-text-slide-card">
                        <div className="deck-text-slide-kicker">
                          <span>PAGE {String(currentPage).padStart(2, '0')} / {totalPages}</span>
                          <span className="deck-ext-pill">文本视图</span>
                        </div>
                        <h3 className="deck-text-slide-title">{activeSlide?.title || `第 ${currentPage} 页`}</h3>
                        <div className="deck-text-slide-body">{activeSlide?.text || pdfError}</div>
                      </div>
                    ) : (
                      <div
                        className={`deck-slide-img-wrap ${cropMode ? 'is-cropping' : ''}`}
                        onPointerDown={handleCropDown}
                        onPointerMove={handleCropMove}
                        onPointerUp={handleCropUp}
                        onPointerCancel={() => {
                          cropStartRef.current = null;
                        }}
                      >
                        <img
                          ref={slideImgRef}
                          className="deck-slide-img"
                          src={pdfImage}
                          alt={`${file.name} 第 ${currentPage} 页`}
                          draggable={false}
                        />
                        {cropMode && !cropBox && (
                          <div className="deck-crop-hint">在公式或图表上拖动框选区域</div>
                        )}
                        {cropBox && (
                          <div
                            className="deck-crop-box"
                            style={{
                              left: `${cropBox.x * 100}%`,
                              top: `${cropBox.y * 100}%`,
                              width: `${cropBox.w * 100}%`,
                              height: `${cropBox.h * 100}%`,
                            }}
                          />
                        )}
                        {cropPending && cropBox && (
                          <div
                            className="deck-crop-actions"
                            style={{
                              left: `${clamp(cropBox.x * 100, 2, 54)}%`,
                              top: `${cropBox.y + cropBox.h > 0.8 ? clamp((cropBox.y - 0.1) * 100, 2, 86) : clamp((cropBox.y + cropBox.h + 0.02) * 100, 4, 88)}%`,
                            }}
                            onPointerDown={e => e.stopPropagation()}
                            onPointerUp={e => e.stopPropagation()}
                          >
                            <button type="button" className="deck-crop-ask" onClick={handleAskCrop}>
                              <Sparkles size={13} />
                              问砚思
                            </button>
                            <button type="button" className="deck-crop-mark" onClick={handleAnnotateCrop}>
                              <PenLine size={12} />
                              标注
                            </button>
                            <button
                              type="button"
                              className="deck-crop-cancel"
                              onClick={() => {
                                setCropBox(null);
                                setCropPending(false);
                              }}
                            >
                              取消
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className={`deck-slide-frame ${jumped ? 'is-jumped' : ''}`}>
                    <article className="deck-text-slide-card">
                      <div className="deck-text-slide-kicker">
                        <span>
                          SLIDE {String(currentPage).padStart(2, '0')} / {String(totalPages).padStart(2, '0')}
                        </span>
                        <span className="deck-ext-pill">{(guide.ext || 'DOC').toUpperCase()}</span>
                      </div>
                      <h3 className="deck-text-slide-title">{activeSlide?.title || `第 ${currentPage} 页`}</h3>
                      {activeSlide?.text.trim() ? (
                        <div className="deck-text-slide-body">{activeSlide.text}</div>
                      ) : (
                        <div className="deck-text-slide-empty">
                          <span>本页没有提取到文本，可能是图表、公式或插图页。</span>
                        </div>
                      )}
                      <div className="deck-text-slide-foot">
                        <button
                          type="button"
                          className="deck-inline-cta"
                          onClick={() => void createDeckBranch({ page: currentPage, section: activeSection })}
                        >
                          <Sparkles size={12} />
                          就本页支线追问
                        </button>
                        {runtime.NATIVE && (
                          <button type="button" className="deck-ghost-pill" onClick={onExit}>
                            原版画面截屏
                          </button>
                        )}
                      </div>
                    </article>
                  </div>
                )}
              </div>

              {/* Floating Slide Control Bar */}
              {guide && totalPages > 0 && (
                <div className="deck-slide-bar" role="toolbar" aria-label="课件翻页与框选">
                  <button
                    type="button"
                    className="deck-bar-btn"
                    aria-label="上一页"
                    disabled={currentPage <= 1}
                    onClick={() => jumpToPage(currentPage - 1, false)}
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <label className="deck-page-input-wrap">
                    <input
                      aria-label="当前页码"
                      type="number"
                      min={1}
                      max={totalPages}
                      value={pageInput}
                      onChange={e => setPageInput(e.target.value)}
                      onBlur={() => {
                        const n = Number(pageInput);
                        if (Number.isFinite(n) && n >= 1) jumpToPage(n, false);
                        else setPageInput(String(currentPage));
                      }}
                      onKeyDown={e => {
                        if (e.key === 'Enter') {
                          const n = Number(pageInput);
                          if (Number.isFinite(n) && n >= 1) jumpToPage(n, false);
                        }
                      }}
                    />
                    <span>/ {totalPages}</span>
                  </label>
                  <button
                    type="button"
                    className="deck-bar-btn"
                    aria-label="下一页"
                    disabled={currentPage >= totalPages}
                    onClick={() => jumpToPage(currentPage + 1, false)}
                  >
                    <ChevronRight size={16} />
                  </button>
                  {canRenderPdfPage && (
                    <>
                      <span className="deck-bar-sep" aria-hidden="true" />
                      <button
                        type="button"
                        className="deck-bar-btn"
                        aria-label={`缩放 ${zoom}%`}
                        onClick={() => setZoomIdx(i => (i + 1) % ZOOM_STEPS.length)}
                      >
                        <ZoomIn size={14} />
                        <span>{zoom}%</span>
                      </button>
                      <button
                        type="button"
                        className={`deck-bar-btn ${cropMode ? 'is-active' : ''}`}
                        aria-pressed={cropMode}
                        onClick={() => {
                          setCropMode(v => !v);
                          setCropBox(null);
                          setCropPending(false);
                        }}
                      >
                        <Crop size={14} />
                        <span>框选</span>
                      </button>
                      <button
                        type="button"
                        className="deck-bar-btn"
                        aria-label="标注本页"
                        disabled={!pdfImage}
                        onClick={handleAnnotateCrop}
                      >
                        <PenLine size={14} />
                      </button>
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Smooth Drag Splitter (wide viewports) */}
        <div
          className="deck-splitter"
          role="separator"
          aria-orientation="vertical"
          aria-label="拖动调整课件与精讲比例"
          onPointerDown={handleSplitDown}
          onPointerMove={handleSplitMove}
          onPointerUp={handleSplitUp}
          onPointerCancel={handleSplitUp}
        >
          <span className="deck-splitter-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        </div>

        {/* Right Pane: Dual-Tab YanSi Workbench */}
        <div className="deck-workbench">
          <div className="deck-workbench-tabs">
            <div className="deck-seg-track" role="tablist" aria-label="伴学模式">
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === 'lecture'}
                className={`deck-seg-btn ${rightTab === 'lecture' ? 'is-selected' : ''}`}
                onClick={() => setRightTab('lecture')}
              >
                <BookOpen size={14} />
                <span>同步精讲</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={rightTab === 'chat'}
                className={`deck-seg-btn ${rightTab === 'chat' ? 'is-selected' : ''}`}
                onClick={() => setRightTab('chat')}
              >
                <Sparkles size={14} />
                <span>砚思追问</span>
                {allBranches.length > 0 && <span className="deck-tab-count">{allBranches.length}</span>}
              </button>
            </div>
            {rightTab === 'lecture' && guide && guide.sections.length > 0 && (
              <button
                type="button"
                className="deck-ghost-pill"
                onClick={() => void createDeckBranch({ page: currentPage, section: activeSection })}
              >
                <GitFork size={12} />
                <span>支线追问</span>
              </button>
            )}
          </div>

          {rightTab === 'lecture' ? (
            <div className="deck-lecture-scroll">
              {!guide || job.preparing ? (
                <div className="deck-setup-card" role="status">
                  <div className="deck-setup-head">
                    <div className="deck-setup-icon">
                      <LoaderCircle size={20} className="spin" />
                    </div>
                    <div>
                      <h3>正在准备本地课件</h3>
                      <p>{job.preparePhase || '正在读取分页结构与文本，不会消耗任何 Token。'}</p>
                    </div>
                  </div>
                </div>
              ) : guide.sections.length === 0 ? (
                /* Setup Card before Outline Generation */
                <div className="deck-setup-card">
                  <div className="deck-setup-head">
                    <div className="deck-setup-icon">
                      <Sparkles size={20} />
                    </div>
                    <div>
                      <h3>开启砚思伴学精讲</h3>
                      <p>把这份课件拆成清晰的章节与逐页精讲，遇到难点可随时框选分叉追问。</p>
                    </div>
                  </div>
                  <span className="deck-zero-pill">
                    <Check size={13} />
                    已本地解析 {guide.totalPages} 页 · 0 Token 消耗
                  </span>
                  <div className="deck-style-grid" role="radiogroup" aria-label="默认讲解风格">
                    {DECK_STYLE_OPTIONS.map(opt => (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={selectedStyle === opt.id}
                        className={`deck-style-card ${selectedStyle === opt.id ? 'is-selected' : ''}`}
                        onClick={() => setSelectedStyle(opt.id)}
                      >
                        <strong>{opt.label}</strong>
                        <small>{opt.desc}</small>
                      </button>
                    ))}
                  </div>
                  {job.outlineError && (
                    <div className="notice amber" role="alert">
                      {job.outlineError}
                    </div>
                  )}
                  <div className="deck-setup-foot">
                    {job.outlining ? (
                      <div className="deck-stream-bar" role="status">
                        <span>
                          <LoaderCircle size={14} className="spin" />
                          {job.outlinePhase || '正在梳理章节大纲…'}
                        </span>
                        <button
                          type="button"
                          className="deck-ghost-pill"
                          onClick={() => cancelDeckJob(guide.id)}
                        >
                          <Square size={11} />
                          停止
                        </button>
                      </div>
                    ) : (
                      <button type="button" className="deck-primary-btn" onClick={handleGenerateOutline}>
                        <Sparkles size={15} />
                        生成章节大纲
                      </button>
                    )}
                    <p className="deck-setup-caption">
                      省 Token 按需流程：先生成轻量章节大纲，再由你手动挑选要学的章节在后台精讲；所有结果永久缓存在本机，下次秒开。
                    </p>
                  </div>
                </div>
              ) : (
                <>
                  {/* Chapter Selector Strip */}
                  {activeSection && (
                    <div className="deck-chapter-strip">
                      <button
                        type="button"
                        className="deck-bar-btn"
                        aria-label="上一章"
                        disabled={!prevSec}
                        onClick={() => prevSec && selectSection(prevSec)}
                      >
                        <ChevronLeft size={15} />
                      </button>
                      <button
                        type="button"
                        className="deck-chapter-toggle"
                        aria-expanded={outlineOpen}
                        onClick={() => setOutlineOpen(v => !v)}
                      >
                        <span className="deck-chapter-num">{String(activeSection.order).padStart(2, '0')}</span>
                        <span className="deck-chapter-toggle-meta">
                          <strong>{activeSection.title}</strong>
                          <small>
                            P{activeSection.pageStart}–P{activeSection.pageEnd} · 已学 {progress.completed}/{progress.total}
                          </small>
                        </span>
                        <span className={`deck-status-dot is-${activeSection.status}`} />
                        {outlineOpen ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                      </button>
                      <button
                        type="button"
                        className="deck-bar-btn"
                        aria-label="下一章"
                        disabled={!nextSec}
                        onClick={() => nextSec && selectSection(nextSec)}
                      >
                        <ChevronRight size={15} />
                      </button>
                    </div>
                  )}

                  {/* Collapsible Outline List */}
                  {outlineOpen && (
                    <div className="deck-outline-list" aria-label="章节大纲">
                      <div className="deck-outline-head">
                        <span>
                          共 {guide.sections.length} 章 · 已生成 {progress.generated} 章
                        </span>
                        <button
                          type="button"
                          className="text-button tiny"
                          disabled={job.outlining}
                          onClick={handleGenerateOutline}
                        >
                          <RefreshCw size={12} className={job.outlining ? 'spin' : undefined} />
                          重排大纲
                        </button>
                      </div>
                      {guide.sections.map(sec => {
                        const secJob = job.sections[sec.id];
                        const isCur = activeSection?.id === sec.id;
                        return (
                          <div
                            key={sec.id}
                            className={`deck-outline-card ${isCur ? 'is-current' : ''}`}
                            onClick={() => {
                              selectSection(sec);
                              if (sec.lectureMarkdown || secJob?.status === 'streaming') setOutlineOpen(false);
                            }}
                          >
                            <div className="deck-outline-card-top">
                              <span className="deck-chapter-num">{String(sec.order).padStart(2, '0')}</span>
                              <strong>{sec.title}</strong>
                              <span className="deck-range-chip">
                                P{sec.pageStart}–P{sec.pageEnd}
                              </span>
                            </div>
                            <p className="deck-outline-summary">{sec.summary}</p>
                            <div className="deck-outline-card-foot">
                              <div className="deck-term-row">
                                <span className={`deck-sec-pill is-${sec.status}`}>
                                  {DECK_STATUS_META[sec.status].short}
                                </span>
                                {sec.keyTerms.slice(0, 3).map(term => (
                                  <span className="deck-term-chip" key={term}>
                                    {term}
                                  </span>
                                ))}
                              </div>
                              {secJob?.status === 'streaming' ? (
                                <span className="deck-inline-cta">
                                  <LoaderCircle size={11} className="spin" />
                                  精讲中…
                                </span>
                              ) : sec.lectureMarkdown ? (
                                <button
                                  type="button"
                                  className="deck-ghost-pill"
                                  onClick={e => {
                                    e.stopPropagation();
                                    selectSection(sec);
                                    setOutlineOpen(false);
                                  }}
                                >
                                  查看精讲
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="deck-inline-cta"
                                  onClick={e => {
                                    e.stopPropagation();
                                    handleGenerateSection(sec.id);
                                  }}
                                >
                                  <Sparkles size={11} />
                                  精讲本章
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Active Section Lecture View */}
                  {activeSection && (
                    <>
                      <div className="deck-section-header">
                        <div className="deck-section-eyebrow">
                          <span className="deck-range-chip">第 {activeSection.order} 章</span>
                          <button
                            type="button"
                            className="slide-page-chip"
                            onClick={() => jumpToPage(activeSection.pageStart)}
                          >
                            P{activeSection.pageStart}
                          </button>
                          {activeSection.pageEnd > activeSection.pageStart && (
                            <button
                              type="button"
                              className="slide-page-chip"
                              onClick={() => jumpToPage(activeSection.pageEnd)}
                            >
                              P{activeSection.pageEnd}
                            </button>
                          )}
                          <div className="deck-style-mini-row">
                            <select
                              aria-label="本章精讲风格"
                              className="deck-style-mini-select"
                              value={activeSection.lectureStyle || selectedStyle}
                              onChange={e => {
                                const nextStyle = e.target.value as DeckLectureStyle;
                                setSelectedStyle(nextStyle);
                                if (activeSection.lectureMarkdown) {
                                  handleGenerateSection(activeSection.id, nextStyle);
                                }
                              }}
                            >
                              {DECK_STYLE_OPTIONS.map(opt => (
                                <option key={opt.id} value={opt.id}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                        <h3>{activeSection.title}</h3>
                        <div className="deck-section-status-row" role="group" aria-label="章节学习状态">
                          {(Object.keys(DECK_STATUS_META) as DeckSectionStatus[]).map(st => (
                            <button
                              key={st}
                              type="button"
                              className={`deck-status-btn is-${st} ${activeSection.status === st ? 'is-selected' : ''}`}
                              onClick={() => handleSetStatus(activeSection, st)}
                            >
                              {DECK_STATUS_META[st].label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {activeSectionJob?.status === 'streaming' ? (
                        <>
                          <div className="deck-stream-bar" role="status">
                            <span>
                              <LoaderCircle size={14} className="spin" />
                              {activeSectionJob.phase || '正在后台精讲本章，可切走继续看其他页…'}
                            </span>
                            <button
                              type="button"
                              className="deck-ghost-pill"
                              onClick={() => cancelDeckJob(guide.id, activeSection.id)}
                            >
                              <Square size={11} />
                              停止
                            </button>
                          </div>
                          {activeSectionJob.streamText && (
                            <article className="deck-lecture-article">
                              <RichAnswer text={activeSectionJob.streamText} onPage={p => jumpToPage(p, true)} />
                            </article>
                          )}
                        </>
                      ) : activeSection.lectureMarkdown ? (
                        <>
                          <article className="deck-lecture-article">
                            <RichAnswer text={activeSection.lectureMarkdown} onPage={p => jumpToPage(p, true)} />
                          </article>

                          <div className="deck-section-actions">
                            <button
                              type="button"
                              className="deck-secondary-btn"
                              onClick={() => void createDeckBranch({ page: currentPage, section: activeSection })}
                            >
                              <GitFork size={14} />
                              支线追问
                            </button>
                            <button
                              type="button"
                              className={`deck-secondary-btn ${noteSavedKey === `${guide.id}:${activeSection.id}` ? 'is-done' : ''}`}
                              onClick={() => void handleSaveNote()}
                            >
                              {noteSavedKey === `${guide.id}:${activeSection.id}` ? (
                                <>
                                  <BookmarkCheck size={14} />
                                  已存笔记
                                </>
                              ) : (
                                <>
                                  <BookmarkPlus size={14} />
                                  存为本页笔记
                                </>
                              )}
                            </button>
                            <button
                              type="button"
                              className={`deck-secondary-btn ${mistakeSavedKey === `${guide.id}:${activeSection.id}` ? 'is-done' : ''}`}
                              onClick={handleOpenMistake}
                            >
                              <TriangleAlert size={14} />
                              {mistakeSavedKey === `${guide.id}:${activeSection.id}` ? '已入错题本' : '记入错题/易错点'}
                            </button>
                            <button
                              type="button"
                              className="deck-ghost-pill"
                              style={{ marginLeft: 'auto' }}
                              onClick={() => handleGenerateSection(activeSection.id, selectedStyle)}
                            >
                              <RefreshCw size={12} />
                              重新精讲
                            </button>
                          </div>

                          {mistakeOpen && (
                            <div className="deck-mistake-form">
                              <label>
                                易错点标题
                                <input
                                  aria-label="易错点标题"
                                  value={mistakeDraft.title}
                                  onChange={e => setMistakeDraft(d => ({ ...d, title: e.target.value }))}
                                />
                              </label>
                              <label>
                                对应问题 / 考点
                                <input
                                  aria-label="对应问题"
                                  value={mistakeDraft.question}
                                  onChange={e => setMistakeDraft(d => ({ ...d, question: e.target.value }))}
                                />
                              </label>
                              <label>
                                我的误区（选填）
                                <input
                                  aria-label="我的误区"
                                  placeholder="记下容易弄混或遗漏的条件…"
                                  value={mistakeDraft.myMistake}
                                  onChange={e => setMistakeDraft(d => ({ ...d, myMistake: e.target.value }))}
                                />
                              </label>
                              <label>
                                正确解析
                                <textarea
                                  aria-label="正确解析"
                                  value={mistakeDraft.analysis}
                                  onChange={e => setMistakeDraft(d => ({ ...d, analysis: e.target.value }))}
                                />
                              </label>
                              <div className="button-row" style={{ margin: 0 }}>
                                <button
                                  type="button"
                                  className="deck-primary-btn"
                                  style={{ minHeight: 36, fontSize: 12.5 }}
                                  disabled={mistakeSaving || !mistakeDraft.title.trim()}
                                  onClick={() => void handleSubmitMistake()}
                                >
                                  <Check size={14} />
                                  {mistakeSaving ? '保存中…' : '保存至错题本'}
                                </button>
                                <button
                                  type="button"
                                  className="deck-ghost-pill"
                                  onClick={() => setMistakeOpen(false)}
                                >
                                  取消
                                </button>
                              </div>
                            </div>
                          )}
                        </>
                      ) : (
                        <div className="deck-section-empty">
                          <p>{activeSection.summary}</p>
                          {activeSection.keyTerms.length > 0 && (
                            <div className="deck-term-row">
                              {activeSection.keyTerms.map(term => (
                                <span className="deck-term-chip" key={term}>
                                  {term}
                                </span>
                              ))}
                            </div>
                          )}
                          {activeSectionJob?.status === 'error' && (
                            <div className="notice amber" role="alert">
                              {activeSectionJob.error}
                            </div>
                          )}
                          <div>
                            <button
                              type="button"
                              className="deck-primary-btn"
                              onClick={() => handleGenerateSection(activeSection.id, selectedStyle)}
                            >
                              <Sparkles size={15} />
                              以「{getDeckStyleOption(selectedStyle).label}」精讲本章（P{activeSection.pageStart}–P{activeSection.pageEnd}）
                            </button>
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </>
              )}
            </div>
          ) : (
            /* Tab 2: Scoped YanSi Branch Chat (Reusing Real AiChat) */
            <>
              <div className="deck-branch-strip" aria-label="支线追问列表">
                <button
                  type="button"
                  className="deck-branch-chip is-add"
                  disabled={!guide}
                  onClick={() => void createDeckBranch({ page: currentPage, section: activeSection })}
                >
                  <Plus size={13} />
                  <span>新支线</span>
                </button>
                {visibleBranches.map(b => (
                  <button
                    key={b.conversationId}
                    type="button"
                    className={`deck-branch-chip ${activeBranchId === b.conversationId ? 'is-selected' : ''}`}
                    onClick={() => openExistingBranch(b)}
                  >
                    <b>P{b.page}</b>
                    <span>{b.title}</span>
                  </button>
                ))}
                {allBranches.length > (activeSection?.branches.length || 0) && (
                  <button
                    type="button"
                    className="deck-ghost-pill"
                    style={{ flex: 'none', minHeight: 28, fontSize: 11 }}
                    onClick={() => setShowAllBranches(v => !v)}
                  >
                    {showAllBranches ? '仅本章' : `全部 ${allBranches.length}`}
                  </button>
                )}
              </div>
              <div className="deck-chat-host">
                {activeBranchPayload && activeBranchId ? (
                  <Suspense
                    fallback={
                      <div className="deck-chat-empty">
                        <LoaderCircle size={20} className="spin" />
                        <p>正在打开砚思支线…</p>
                      </div>
                    }
                  >
                    <AiChat
                      key={activeBranchId}
                      embedded
                      storageScope={scope}
                      context={activeBranchTitle}
                      payload={activeBranchPayload}
                      courses={courses}
                      modelName={modelName}
                      onConfigure={onConfigureModel || (() => {})}
                      onTime={onTime || (() => {})}
                      onOpenInMain={onOpenInMain}
                    />
                  </Suspense>
                ) : (
                  <div className="deck-chat-empty">
                    <Sparkles size={26} style={{ color: 'var(--accent)' }} />
                    <h4>不打断主线的分叉追问</h4>
                    <p>
                      {canRenderPdfPage
                        ? '在左侧点「框选」拖动公式或图表，或点击下方按钮，自动带上当前页与本章精讲上下文向砚思提问。'
                        : '点击下方按钮，自动带上当前页原文与本章精讲摘要，向砚思发起独立支线追问。'}
                    </p>
                    <button
                      type="button"
                      className="deck-primary-btn"
                      disabled={!guide}
                      onClick={() => void createDeckBranch({ page: currentPage, section: activeSection })}
                    >
                      <GitFork size={14} />
                      针对 P{currentPage} 开启支线追问
                    </button>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Optional Annotation Modal (reuses existing ImageCropper) */}
      {annotateImage && (
        <ImageCropper
          image={annotateImage}
          onClose={() => setAnnotateImage(null)}
          onDone={marked => {
            setAnnotateImage(null);
            void createDeckBranch({ page: currentPage, section: activeSection, cropImage: marked });
          }}
        />
      )}
    </section>
  );
}
