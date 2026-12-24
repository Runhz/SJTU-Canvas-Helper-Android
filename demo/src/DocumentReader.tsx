import type { AiPayload } from './chatHistory';
import { StudyNotes } from './StudyNotes';
import { BackButton } from './BackButton';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  ArrowDownToLine,
  ExternalLink,
  LoaderCircle,
  Maximize,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import type { Course, CourseFile } from './domain';
import * as runtime from './runtime';
import { fileSource, prepareSource } from './studyAttachments';
import { fileVersion } from './studyLibrary';
import { CourseFilePreview } from './CourseFilePreview';
import { guideProgress, isDeckStudySupported, readDeckGuide } from './deckStudyStore';
import './deckStudy.css';
import './studyReader.css';
import './studyNativeMotion.css';

const DeckStudyStudio = lazy(() => import('./DeckStudyStudio').then(m => ({ default: m.DeckStudyStudio })));

export const localPreview = (_name: string) => false;
const message = (e: unknown) => (e instanceof Error ? e.message : String(e)).replace(/^(?:Error|TypeError):\s*/, '');

export default function DocumentReader(props: Parameters<typeof NativeDocumentReader>[0]) {
  if (!runtime.NATIVE || props.file.source) return <CourseFilePreview key={props.file.id} {...props}/>;
  return <NativeDocumentReader {...props}/>;
}

function NativeDocumentReader({
  scope,
  accountId,
  courseId,
  courseName,
  courses,
  file,
  initialPage,
  onPage,
  onClose,
  onAi,
  onOpenInMain,
  onTime,
  onConfigureModel,
  onNotify,
  modelName,
  pane = 'left',
  compact = false,
  foreground = true,
  maximized = false,
  lectureResourceId,
}: {
  scope: string;
  accountId?: string;
  courseId: string;
  courseName?: string;
  courses?: readonly Course[];
  file: CourseFile;
  initialPage?: number;
  onPage?: (page: number) => void;
  onClose: () => void;
  onAi?: (payload?: AiPayload) => void;
  onOpenInMain?: (conversationId: string) => void;
  onTime?: (href: string, payload?: AiPayload) => void;
  onConfigureModel?: () => void;
  onNotify?: (message: string) => void;
  modelName?: string;
  pane?: 'left' | 'right';
  compact?: boolean;
  foreground?: boolean;
  maximized?: boolean;
  lectureResourceId?: string;
}) {
  const alive = useRef(true),
    node = useRef<HTMLDivElement>(null),
    id = useRef(''),
    external = useRef<AbortController>(),
    captureId = useRef<string>();
  const [local,setLocal]=useState('');
  const [state, setState] = useState('loading'),
    [error, setError] = useState(''),
    [reload, setReload] = useState(0),
    [ready, setReady] = useState(false),
    [bridgeOpened, setBridgeOpened] = useState(false),
    [pageReady, setPageReady] = useState(false),
    [showOverlay, setShowOverlay] = useState(true),
    [overlayFading, setOverlayFading] = useState(false),
    [capturing, setCapturing] = useState(false),
    [notesOpen, setNotesOpen] = useState(false),
    [studyMode, setStudyMode] = useState(false),
    [deckBadge, setDeckBadge] = useState<{ total: number; completed: number } | null>(null);
  const deckSupported = isDeckStudySupported(file.name);
  useEffect(() => {
    if (!deckSupported) { setDeckBadge(null); return; }
    let active = true;
    const refresh = () => {
      void readDeckGuide(scope, file.id, fileVersion(file))
        .then(g => {
          if (!active) return;
          const p = guideProgress(g);
          setDeckBadge(g && (p.total > 0 || g.slides.length > 0) ? { total: p.total, completed: p.completed } : null);
        })
        .catch(() => {});
    };
    refresh();
    window.addEventListener('yansi-deck-updated', refresh);
    return () => { active = false; window.removeEventListener('yansi-deck-updated', refresh); };
  }, [deckSupported, scope, file.id, fileVersion(file)]);
  const sessionOpenedRef = useRef(false);
  useEffect(()=>{
    if(!error||ready||!accountId)return;
    let active=true;
    const request='preview-'+Date.now();
    setLocal('正在尝试本地解析…');
    runtime.readCourseFile(file.id,request,()=>{}).then(r=>{if(active)setLocal(r.text||'没有可读取的文本')})
      .catch(()=>{if(active)setLocal('暂时无法解析，可下载后使用本地阅读器打开。')});
    return()=>{active=false;void runtime.cancelAi(request).catch(()=>{})};
  },[error,ready,file.id,accountId]);


  const docId = file.docId || String(file.id);
  const drag=useRef<{y:number;height:number;max:number;pointer:number}>();
  const lastTap=useRef(0);
  const [manualHeight,setHeight]=useState<number>();
  const resetSize=()=>{drag.current=undefined;setHeight(undefined)};
  useEffect(()=>{
    window.addEventListener('resize',resetSize);
    const host=node.current?.closest('.mobile-reader-slot');
    const observer=host&&typeof ResizeObserver!=='undefined'?new ResizeObserver(resetSize):null;
    if(host)observer?.observe(host);
    return ()=>{window.removeEventListener('resize',resetSize);observer?.disconnect()};
  },[]);
  const geometry = () => {
    const b = node.current?.getBoundingClientRect(),
      area = node.current?.closest('.app-content')?.getBoundingClientRect();
    return b
      ? {
          left: b.left,
          top: b.top,
          width: b.width,
          height: b.height,
          viewportWidth: innerWidth,
          foreground,
          clipTop: Math.max(b.top, area?.top || 0),
          clipBottom: Math.min(b.bottom, area?.bottom || innerHeight),
        }
      : {};
  };

  useEffect(() => {
    if (studyMode) return;
    let active = true,
      opened = false,
      pending = false;
    let connectTimer: ReturnType<typeof setTimeout> | undefined;
    alive.current = true;
    setState('loading');
    setError('');
    setReady(false);
    setBridgeOpened(false);
    setPageReady(false);
    setShowOverlay(true);
    setOverlayFading(false);
    setCapturing(false);
    sessionOpenedRef.current = false;
    const current = (id.current = `document-${Date.now()}-${Math.random().toString(36).slice(2)}`);

    async function open() {
      const result = await Promise.race([
        runtime.api<{ url: string }>('filePreview', { file: { id: Number(file.id) } }),
        new Promise<never>((_, reject) => {
          connectTimer = setTimeout(() => reject(Error('平台预览连接超时，请重新加载')), 30000);
        }),
      ]).finally(() => clearTimeout(connectTimer));
      if (!active) return;
      if (!result?.url) throw Error('平台暂未提供预览，可下载后用外部应用打开');
      await runtime.native('embedDocument', {
        id: current,
        scope,
        url: result.url,
        title: file.name,
        pane,
        lectureResourceId,
        rect: geometry(),
        visible: !document.hidden,
      });
      if (!active) {
        void runtime.native('documentPreviewControl', { id: current, action: 'close' }).catch(() => {});
        return;
      }
      opened = true;
      sessionOpenedRef.current = true;
      setReady(true);
      setBridgeOpened(true);
    }

    void open().catch(e => {
      if (active) {
        setError(message(e));
        setState('error');
      }
    });

    let frame = 0;
    const layout = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (opened)
          void runtime.native('documentPreviewControl', { id: current, action: 'layout', rect: geometry(), visible: !document.hidden }).catch(() => {});
      });
    };
    const area = node.current?.closest('.app-content');
    area?.addEventListener('scroll', layout, { passive: true });
    window.addEventListener('scroll', layout, { passive: true, capture: true });
    window.addEventListener('resize', layout);
    window.addEventListener('canvas-floating-layout', layout);
    document.addEventListener('visibilitychange', layout);
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(layout) : undefined;
    if (node.current) observer?.observe(node.current);
    const settleTimer = setTimeout(layout, 340);
    let immediatePollTimer: ReturnType<typeof setTimeout> | undefined;
    const pollStatus = () => {
      if (!opened || !active || pending || document.hidden) return;
      pending = true;
      void runtime
        .native<{ state: string; progress?: number }>('documentPreviewControl', { id: current, action: 'status' })
        .then(value => {
          if (!active) return;
          setState(value.state);
          if (value.state === 'ready') setPageReady(true);
          else if (value.state === 'loading' || value.state === 'error') setPageReady(false);
        })
        .catch(() => {})
        .finally(() => {
          pending = false;
        });
    };
    const timer = setInterval(pollStatus, 900);
    immediatePollTimer = setTimeout(pollStatus, 250);
    return () => {
      active = false;
      alive.current = false;
      clearTimeout(connectTimer);
      clearTimeout(settleTimer);
      clearTimeout(immediatePollTimer);
      clearInterval(timer);
      cancelAnimationFrame(frame);
      observer?.disconnect();
      area?.removeEventListener('scroll', layout);
      window.removeEventListener('scroll', layout, { capture: true } as EventListenerOptions);
      window.removeEventListener('resize', layout);
      window.removeEventListener('canvas-floating-layout', layout);
      document.removeEventListener('visibilitychange', layout);
      external.current?.abort();
      if (runtime.NATIVE) {
        void runtime.native('documentPreviewControl', { id: current, action: 'close' }).catch(() => {});
      }
    };
  }, [scope, file.id, docId, fileVersion(file), reload, pane, studyMode]);

  useEffect(() => {
    const shouldShow = state === 'loading' && !error && !pageReady;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let fadeTimer: ReturnType<typeof setTimeout> | undefined;
    if (shouldShow) {
      if (bridgeOpened && !pageReady) {
        timer = setTimeout(() => { setOverlayFading(false); setShowOverlay(true); }, 350);
      } else {
        setOverlayFading(false);
        setShowOverlay(true);
      }
    } else if (pageReady || state === 'error' || error) {
      setOverlayFading(true);
      fadeTimer = setTimeout(() => setShowOverlay(false), 180);
    } else {
      setShowOverlay(false);
    }
    return () => { clearTimeout(timer); clearTimeout(fadeTimer); };
  }, [state, error, pageReady, bridgeOpened]);

  function handleReload() {
    if (sessionOpenedRef.current && runtime.NATIVE) {
      setError('');
      setPageReady(false);
      setState('loading');
      void runtime.native<{ state?: string }>('documentPreviewControl', { id: id.current, action: 'reload' })
        .then(value => {
          if (value?.state && value.state !== 'loading') {
            setState(value.state);
            if (value.state === 'ready') setPageReady(true);
          }
        })
        .catch(e => setError(message(e)));
      return;
    }
    setReload(n => n + 1);
  }

  const numericId = Number(file.id);
  const filePayload = (extra: Record<string, unknown> = {}): AiPayload => ({
    mode: 'file',
    args: {
      ...(Number.isFinite(numericId) ? { file: { id: numericId } } : {}),
      fileId: file.id,
      docId,
      fileName: file.name,
      title: file.name,
      courseId,
      readMode: 'relevant',
      ...extra,
    },
  });

  function askImage(image: string, anchor?: { videoResourceId?: string; videoPositionMs?: number }) {
    onAi?.({
      mode: 'materials',
      args: {
        ...filePayload().args,
        text: '',
        screenshot: image,
        ...(anchor?.videoResourceId && Number.isFinite(anchor.videoPositionMs)
          ? { videoResourceId: anchor.videoResourceId, videoPositionMs: anchor.videoPositionMs }
          : {}),
        contextLabel: '当前预览画面',
      },
    });
  }

  useEffect(() => {
    const question = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (detail?.id === id.current && typeof detail.image === 'string' && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(detail.image))
        askImage(detail.image, detail);
    };
    window.addEventListener('canvas-document-question', question);
    return () => window.removeEventListener('canvas-document-question', question);
  }, [onAi, file.id, courseId]);

  async function screenshot() {
    const current = id.current;
    if (!ready || captureId.current === current) return;
    captureId.current = current;
    setCapturing(true);
    setError('');
    const isCurrent = () => alive.current && id.current === current;
    try {
      const frame = await runtime.native<{ image: string; videoResourceId?: string; videoPositionMs?: number }>('captureDocument', { id: current });
      if (isCurrent()) askImage(frame.image, frame);
    } catch (e) {
      if (isCurrent()) setError(message(e));
    } finally {
      if (captureId.current === current) captureId.current = undefined;
      if (isCurrent()) setCapturing(false);
    }
  }

  useEffect(() => {
    const workspace = compact ? node.current?.closest('[data-lecture-document]') : null;
    if (!workspace) return;
    const capture = () => {
      if (!workspace.hasAttribute('hidden')) void screenshot();
    };
    workspace.addEventListener('canvas-capture-document', capture);
    return () => workspace.removeEventListener('canvas-capture-document', capture);
  }, [file.id, ready, compact, onAi]);

  async function outside() {
    external.current?.abort();
    const c = new AbortController();
    external.current = c;
    setError('');
    try {
      const item = await prepareSource(fileSource(file, courseId), scope, accountId, c.signal, () => {});
      if (!c.signal.aborted) await runtime.native('openPreparedDocument', { scope, id: item.id, mime: item.mime });
    } catch (e) {
      if (!c.signal.aborted) setError(message(e));
    }
  }

  if (studyMode) {
    return (
      <Suspense fallback={<div className="skeleton-block" role="status" aria-label="正在打开砚思精讲…" style={{ minHeight: 420 }} />}>
        <DeckStudyStudio
          scope={scope}
          accountId={accountId}
          courseId={courseId}
          courseName={courseName}
          file={file}
          courses={courses}
          initialPage={initialPage}
          maximized={maximized}
          modelName={modelName}
          onConfigureModel={onConfigureModel}
          onOpenInMain={onOpenInMain}
          onTime={onTime}
          onNotify={onNotify}
          onPage={onPage}
          onExit={() => setStudyMode(false)}
        />
      </Suspense>
    );
  }

  return (
    <section className={`document-reader ${compact ? 'compact-document' : ''} ${maximized ? 'maximized-document' : ''}`} aria-label={`阅读 ${file.name}`}>
      <header className="reader-heading">
        <BackButton onClick={onClose}>返回资料</BackButton>
        <div>
          <h2>{file.name}</h2>
          <small>
            {state === 'error'
              ? '加载未完成'
              : state === 'loading'
                ? '正在连接预览'
                : '本机阅读器'}
          </small>
        </div>
        {maximized&&<button type="button" className="icon-button" aria-label="全屏阅读" disabled={!ready}
          onClick={()=>void runtime.native('documentPreviewControl',{id:id.current,action:'fullscreen'}).catch(e=>setError(message(e)))}><Maximize size={18}/></button>}
        <button className="icon-button" aria-label="重新读取文件" onClick={handleReload}>
          <RefreshCw size={18} />
        </button>
      </header>

      {!maximized && runtime.NATIVE && (
        <div className="document-preview-caption">
          <span>课程资料</span>
          <button
            className="text-button"
            disabled={!ready}
            onClick={() => void runtime.native('documentPreviewControl', { id: id.current, action: 'fullscreen' }).catch(e => setError(message(e)))}
          >
            <Maximize size={16} />
            {compact ? '单页阅读' : '放大阅读'}
          </button>
        </div>
      )}

      <div className="document-preview-card platform-preview-card" style={manualHeight===undefined?undefined:{flex:`0 0 ${manualHeight}px`,height:manualHeight}}>
        <div ref={node} className="document-preview-canvas" aria-label="文件预览窗口">
          {showOverlay && !error && state !== 'error' && (
            <div className={`document-preview-loading ${overlayFading ? 'is-fading' : ''}`} role="status">
              <LoaderCircle size={20} className="spin" />
              <span>{bridgeOpened ? '正在渲染文档画面…' : '正在连接平台预览…'}</span>
            </div>
          )}

          {error && !ready && (
            <div className="document-preview-error" role="alert">
              <p>{error}</p>{local&&<article className="ms-local-text">{local}</article>}
              <button className="button secondary" onClick={handleReload}>
                重新加载
              </button>
            </div>
          )}
        </div>
      </div>

      {maximized&&<button type="button" className="reader-size-grip" aria-label="拖动调整阅读高度，双击复位"
        onDoubleClick={resetSize} onKeyDown={e=>{if(e.key==='Enter'||e.key==='Home')resetSize()}}
        onPointerDown={e=>{
          const card=e.currentTarget.previousElementSibling as HTMLElement;
          const host=e.currentTarget.parentElement!;
          const available=host.clientHeight-(card.getBoundingClientRect().top-host.getBoundingClientRect().top)-e.currentTarget.offsetHeight-(e.currentTarget.nextElementSibling?.clientHeight||0)-16;
          drag.current={pointer:e.pointerId,y:e.clientY,height:card.offsetHeight,max:Math.max(available,card.offsetHeight)};
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={e=>{const d=drag.current;if(!d||d.pointer!==e.pointerId)return;
          const delta=e.clientY-d.y;if(Math.abs(delta)>3)setHeight(Math.min(d.max,Math.max(120,d.height+delta)));
        }}
        onPointerUp={e=>{const d=drag.current;if(!d)return;drag.current=undefined;
          if(Math.abs(e.clientY-d.y)<5){const now=Date.now();if(now-lastTap.current<350)resetSize();lastTap.current=now}
        }} onPointerCancel={()=>{drag.current=undefined}}><span/></button>}
      <div className="reader-dock-bar">
        <footer className="reader-actions">
          {deckSupported && (
            <button type="button" className="reader-deck-entry" onClick={() => setStudyMode(true)}>
              <Sparkles size={14} />
              <span>{deckBadge && deckBadge.total > 0 ? `继续精讲 · ${deckBadge.completed}/${deckBadge.total}` : '砚思精讲'}</span>
            </button>
          )}
          {onAi && (
            <>
              <button className="button primary" onClick={() => onAi(filePayload())}>
                询问文件
              </button>
              {runtime.NATIVE && (
                <button className="button secondary" disabled={!ready || capturing} onClick={() => void screenshot()}>
                  {capturing ? <LoaderCircle size={16} className="spin" /> : <Maximize size={16} />}
                  截图提问
                </button>
              )}
              <button className="text-button" onClick={() => onAi(filePayload({ history: true }))}>
                对话记录
              </button>
            </>
          )}
          <button className="button secondary" disabled={!accountId} onClick={() => void runtime.enqueueFile(file, courseId, accountId!).catch(e => setError(message(e)))}>
            <ArrowDownToLine size={16} />
            下载
          </button>
          {runtime.NATIVE && (
            <button className="button secondary" disabled={!accountId} onClick={() => void outside()}>
              <ExternalLink size={16} />
              外部打开
            </button>
          )}
        </footer>
        <details className="file-notes" onToggle={e => setNotesOpen(e.currentTarget.open)}>
          <summary>文件笔记</summary>
          {notesOpen && (
            <StudyNotes
              scope={scope}
              fileId={file.id}
              onContinue={conversationId => onAi?.(filePayload({ conversationId }))}
            />
          )}
        </details>
      </div>
      {ready && error && (
        <p role="alert" className="notice amber">
          {error}
        </p>
      )}
    </section>
  );
}
