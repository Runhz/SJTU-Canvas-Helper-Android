import { useEffect, useRef, useState } from 'react';
import { sceneArt, getProgressSceneMeta, type ProgressSceneId } from './ProgressScene';
import './craneSteps.css';

const ENABLE_STAGE_CACHE = import.meta.env.MODE !== 'test';

interface ProgressStageHandle {
  setProgress: (completed: number, total: number) => void;
  setPaused: (paused: boolean) => void;
  setDark?: (dark: boolean) => void;
  resize: () => void;
  dispose: () => void;
}

interface CachedStageEntry {
  kind: ProgressSceneId;
  container: HTMLDivElement;
  handle: ProgressStageHandle;
}

let cachedStage: CachedStageEntry | null = null;

function readDomDark(): boolean {
  if (typeof document === 'undefined') return false;
  return document.documentElement.dataset.theme === 'dark';
}

export function CraneStepsStage({
  completed,
  total,
  active = true,
  sceneKind = 'shanshui',
  dark,
  onOpenCipher,
}: {
  completed: number;
  total: number;
  active?: boolean;
  sceneKind?: ProgressSceneId;
  dark?: boolean;
  onOpenCipher?: () => void;
}) {
  const rawTotal = Math.max(0, Math.round(total) || 0);
  const hasTasks = rawTotal > 0;
  const displayTotal = hasTasks ? rawTotal : 0;
  const displayCompleted = hasTasks ? Math.max(0, Math.min(rawTotal, Math.round(completed) || 0)) : 0;
  const atSummit = hasTasks && displayCompleted >= rawTotal;
  const meta = getProgressSceneMeta(sceneKind);

  const [domDark, setDomDark] = useState<boolean>(readDomDark);
  useEffect(() => {
    if (dark !== undefined || typeof MutationObserver === 'undefined') return;
    const sync = () => setDomDark(readDomDark());
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => obs.disconnect();
  }, [dark]);
  const resolvedDark = dark ?? domDark;

  const host = useRef<HTMLDivElement>(null);
  const scene = useRef<ProgressStageHandle | null>(null);
  const [inView, setInView] = useState(true);
  const [pageVisible, setPageVisible] = useState(() => !document.hidden);
  const running = active && inView && pageVisible;
  const activeRef = useRef(running);
  activeRef.current = running;
  useEffect(() => {
    const updateVisibility = () => setPageVisible(!document.hidden);
    document.addEventListener('visibilitychange', updateVisibility);
    const observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver(
      entries => {
        const latest = entries[entries.length - 1];
        if (latest) setInView(latest.isIntersecting);
      },
      {rootMargin: '96px'},
    );
    if (host.current) observer?.observe(host.current);
    return () => {
      observer?.disconnect();
      document.removeEventListener('visibilitychange', updateVisibility);
    };
  }, []);
  const completedRef = useRef(displayCompleted);
  completedRef.current = displayCompleted;
  const totalRef = useRef(displayTotal);
  totalRef.current = displayTotal;
  const darkRef = useRef(resolvedDark);
  darkRef.current = resolvedDark;
  const resumeReadiness = useRef<(() => void) | null>(null);
  const clearStageTimerRef = useRef<(() => void) | null>(null);
  const reattachRef = useRef<((targetBox: HTMLDivElement) => void) | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>(() => {
    if (ENABLE_STAGE_CACHE && cachedStage && cachedStage.kind === sceneKind) {
      const curCanvas = cachedStage.container.querySelector('canvas');
      if (Number(curCanvas?.dataset.craneFrames || curCanvas?.dataset.inkFrames || 0) > 0) return 'ready';
    }
    return 'loading';
  });
  const [contextLost, setContextLost] = useState(false);

  useEffect(() => {
    let mounted = true;
    resumeReadiness.current = null;
    let raf = 0;
    let stageBox: HTMLDivElement | null = null;
    let slowTimer = 0;
    let restoreRaf = 0;
    let detachContextEvents: (() => void) | null = null;
    const clearSlowTimer = () => {
      if (slowTimer) window.clearTimeout(slowTimer);
      slowTimer = 0;
    };
    clearStageTimerRef.current = clearSlowTimer;

    const bindCanvasContext = (targetBox: HTMLDivElement) => {
      detachContextEvents?.();
      const canvas = targetBox.querySelector('canvas');
      if (!canvas) return;
      const onLost = (event: Event) => {
        event.preventDefault();
        cancelAnimationFrame(restoreRaf);
        restoreRaf = 0;
        setContextLost(true);
        scene.current?.setPaused(true);
      };
      const onRestored = () => {
        if (!mounted) return;
        cancelAnimationFrame(restoreRaf);
        restoreRaf = 0;
        setContextLost(false);
        const handle = scene.current;
        if (!handle) return;
        handle.setPaused(true);
        handle.resize();
        handle.setDark?.(darkRef.current);
        handle.setProgress(completedRef.current, totalRef.current);
        if (activeRef.current) {
          restoreRaf = requestAnimationFrame(() => {
            restoreRaf = 0;
            if (mounted && scene.current === handle) handle.setPaused(false);
          });
        }
      };
      canvas.addEventListener('webglcontextlost', onLost);
      canvas.addEventListener('webglcontextrestored', onRestored);
      detachContextEvents = () => {
        canvas.removeEventListener('webglcontextlost', onLost);
        canvas.removeEventListener('webglcontextrestored', onRestored);
        detachContextEvents = null;
      };
    };

    const failed = () => {
      if (!mounted) return;
      if (cachedStage && cachedStage.handle === scene.current) {
        cachedStage = null;
      }
      scene.current?.dispose();
      scene.current = null;
      stageBox?.remove();
      stageBox = null;
      clearSlowTimer();
      setStatus('failed');
    };

    const container = host.current;
    if (!container) {
      return undefined;
    }

    const waitUntilFirstFrame = (targetBox: HTMLDivElement) => {
      const armSlowTimer = () => {
        if (slowTimer || !mounted || !activeRef.current) return;
        slowTimer = window.setTimeout(() => {
          slowTimer = 0;
          if (!mounted || !activeRef.current) return;
          const curCanvas = targetBox.querySelector('canvas');
          const frames = Number(curCanvas?.dataset.craneFrames || curCanvas?.dataset.inkFrames || 0);
          if (frames > 0) {
            resumeReadiness.current = null;
            setStatus('ready');
          } else {
            failed();
          }
        }, 3500);
      };
      const checkReady = () => {
        if (!mounted || !scene.current) return;
        const curCanvas = targetBox.querySelector('canvas');
        const frames = Number(curCanvas?.dataset.craneFrames || curCanvas?.dataset.inkFrames || 0);
        if (frames > 0) {
          clearSlowTimer();
          resumeReadiness.current = null;
          setStatus('ready');
          return;
        }
        if (!activeRef.current) {
          clearSlowTimer();
          resumeReadiness.current = () => {
            if (!mounted || !scene.current) return;
            checkReady();
            armSlowTimer();
          };
          return;
        }
        armSlowTimer();
        raf = requestAnimationFrame(checkReady);
      };
      raf = requestAnimationFrame(checkReady);
    };

    if (ENABLE_STAGE_CACHE && cachedStage && cachedStage.kind === sceneKind) {
      const entry = cachedStage;
      stageBox = entry.container;
      container.appendChild(entry.container);
      scene.current = entry.handle;
      entry.handle.setDark?.(darkRef.current);
      entry.handle.setProgress(completedRef.current, totalRef.current);
      // Resuming a cached WebGL stage is deferred to the next animation frame
      // below so tab transitions paint before any GPU work starts.
      entry.handle.setPaused(true);

      const curCanvas = entry.container.querySelector('canvas');
      bindCanvasContext(entry.container);
      reattachRef.current = (targetBox: HTMLDivElement) => {
        if (!mounted || !container) return;
        if (targetBox.parentNode !== container) container.appendChild(targetBox);
        scene.current = entry.handle;
        bindCanvasContext(targetBox);
        entry.handle.setDark?.(darkRef.current);
        entry.handle.setProgress(completedRef.current, totalRef.current);
        const c = targetBox.querySelector('canvas');
        const f = Number(c?.dataset.craneFrames || c?.dataset.inkFrames || 0);
        if (f > 0) setStatus('ready');
        else { setStatus('loading'); waitUntilFirstFrame(targetBox); }
      };
      const frames = Number(curCanvas?.dataset.craneFrames || curCanvas?.dataset.inkFrames || 0);
      if (frames > 0) {
        setStatus('ready');
      } else {
        setStatus('loading');
        waitUntilFirstFrame(entry.container);
      }

      return () => {
        mounted = false;
        cancelAnimationFrame(raf);
        cancelAnimationFrame(restoreRaf);
        detachContextEvents?.();
        clearSlowTimer();
        clearStageTimerRef.current = null;
        reattachRef.current = null;
        if (cachedStage && cachedStage.handle === scene.current) {
          if (cachedStage.container.parentNode === container) {
            cachedStage.handle.setPaused(true);
            cachedStage.container.remove();
          }
        }
        scene.current = null;
      };
    }

    if (ENABLE_STAGE_CACHE && cachedStage) {
      cachedStage.handle.dispose();
      cachedStage.container.remove();
      cachedStage = null;
    }

    setStatus('loading');

    const localBox = document.createElement('div');
    localBox.className = 'crane-canvas-wrap';
    stageBox = localBox;
    container.appendChild(localBox);

    const mountScene = async () => {
      let handle: ProgressStageHandle;
      if (sceneKind === 'plum') {
        const { createInkPlumScene } = await import('./inkGallery/sceneInkPlum');
        if (!mounted || !host.current) return;
        handle = createInkPlumScene(localBox, completedRef.current, totalRef.current, darkRef.current);
      } else if (sceneKind === 'moon') {
        const { createInkMoonScene } = await import('./inkGallery/sceneInkMoon');
        if (!mounted || !host.current) return;
        handle = createInkMoonScene(localBox, completedRef.current, totalRef.current, darkRef.current);
      } else {
        const { createCraneStepsScene } = await import('./CraneStepsScene');
        if (!mounted || !host.current) return;
        handle = createCraneStepsScene(localBox, completedRef.current, totalRef.current, failed);
        if (!stageBox) { handle.dispose(); return; }
      }

      if (!mounted || !host.current) {
        handle.dispose();
        localBox.remove();
        return;
      }

      scene.current = handle;
      if (ENABLE_STAGE_CACHE) {
        cachedStage = { kind: sceneKind, container: localBox, handle };
      }
      if (!activeRef.current) {
        handle.setPaused(true);
      }

      const canvas = localBox.querySelector('canvas');
      if (!canvas) {
        failed();
        return;
      }

      bindCanvasContext(localBox);
      reattachRef.current = (targetBox: HTMLDivElement) => {
        if (!mounted || !container) return;
        if (targetBox.parentNode !== container) container.appendChild(targetBox);
        scene.current = handle;
        bindCanvasContext(targetBox);
        handle.setDark?.(darkRef.current);
        handle.setProgress(completedRef.current, totalRef.current);
        const c = targetBox.querySelector('canvas');
        const f = Number(c?.dataset.craneFrames || c?.dataset.inkFrames || 0);
        if (f > 0) setStatus('ready');
        else { setStatus('loading'); waitUntilFirstFrame(targetBox); }
      };
      waitUntilFirstFrame(localBox);
    };

    void mountScene().catch(failed);

    return () => {
      mounted = false;
      cancelAnimationFrame(raf);
      cancelAnimationFrame(restoreRaf);
      detachContextEvents?.();
      clearSlowTimer();
      clearStageTimerRef.current = null;
      reattachRef.current = null;
      if (ENABLE_STAGE_CACHE && cachedStage && cachedStage.handle === scene.current) {
        if (cachedStage.container.parentNode === container) {
          cachedStage.handle.setPaused(true);
          cachedStage.container.remove();
        }
        scene.current = null;
        return;
      }
      scene.current?.dispose();
      scene.current = null;
      localBox.remove();
    };
  }, [sceneKind]);

  useEffect(() => {
    if (!active) return;
    const container = host.current;
    if (container && container.offsetWidth > 0) {
      setInView(true);
    }
    if (ENABLE_STAGE_CACHE && cachedStage && cachedStage.kind === sceneKind && container) {
      if (cachedStage.container.parentNode !== container) {
        if (reattachRef.current) {
          reattachRef.current(cachedStage.container);
        } else {
          container.appendChild(cachedStage.container);
          scene.current = cachedStage.handle;
          cachedStage.handle.setDark?.(darkRef.current);
          cachedStage.handle.setProgress(completedRef.current, totalRef.current);
          const c = cachedStage.container.querySelector('canvas');
          const f = Number(c?.dataset.craneFrames || c?.dataset.inkFrames || 0);
          if (f > 0) setStatus('ready');
        }
      }
    }
  }, [active, sceneKind]);

  useEffect(() => {
    if (status === 'ready') scene.current?.setProgress(displayCompleted, displayTotal);
    else if (status === 'loading') {
      scene.current?.setProgress(displayCompleted, displayTotal);
    }
  }, [displayCompleted, displayTotal, status]);

  useEffect(() => {
    scene.current?.setDark?.(resolvedDark);
  }, [resolvedDark]);

  useEffect(() => {
    const handle = scene.current;
    if (!handle) return;
    if (!running) {
      handle.setPaused(true);
      clearStageTimerRef.current?.();
      return;
    }
    let raf = 0;
    let lateResize = 0;
    raf = requestAnimationFrame(() => {
      if (scene.current !== handle) return;
      handle.resize();
      handle.setPaused(false);
      if (resumeReadiness.current) {
        const checkReady = resumeReadiness.current;
        resumeReadiness.current = null;
        checkReady();
      }
    });
    lateResize = window.setTimeout(() => {
      if (scene.current === handle) handle.resize();
    }, 120);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(lateResize);
    };
  }, [running]);

  return (
    <div
      className={`crane-steps-widget ${atSummit ? 'is-summit' : ''}`}
      data-scene-kind={sceneKind}
      role="img"
      aria-label={`${meta.ariaTitle}：作业已提交 ${displayCompleted} 项，共 ${displayTotal} 项`}
    >
      <div className={`crane-steps-stage crane-${status}${contextLost ? ' is-context-lost' : ''}`} ref={host}>
        {(status !== 'ready' || contextLost) && (
          <img
            className={status === 'failed' ? 'crane-still crane-fallback-svg' : 'crane-still'}
            key={sceneKind}
            src={sceneArt[sceneKind]}
            alt=""
            draggable={false}
          />
        )}
      </div>

      <div className="crane-steps-count">
        <strong>
          {displayCompleted}
          <span> / {displayTotal}</span>
        </strong>
        <small>{atSummit ? meta.completeBadge : '已提交'}</small>
      </div>

      {atSummit && onOpenCipher && (
        <div className="crane-preview-controls">
          <button
            type="button"
            className="crane-seal-btn"
            onClick={() => onOpenCipher()}
          >
            启卷
          </button>
        </div>
      )}
    </div>
  );
}
