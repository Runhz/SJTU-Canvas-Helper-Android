import {useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode, type Ref, type RefCallback} from 'react';
import autoAnimate, {type AnimationController} from '@formkit/auto-animate';
import confetti from 'canvas-confetti';
import {m} from 'motion/react';
import {NATIVE} from './runtime';
import './nativeMotionLib.css';

export const NATIVE_PRESS_TRANSITION = {type: 'spring', stiffness: 520, damping: 26, mass: 0.7} as const;
export const NATIVE_PRESS = {
  whileTap: {scale: 0.965},
  whileHover: {y: -1},
  transition: NATIVE_PRESS_TRANSITION,
} as const;

export function mergeNativeRefs<T>(...refs: Array<Ref<T> | undefined | null>): RefCallback<T> {
  return node => {
    for (const ref of refs) {
      if (!ref) continue;
      if (typeof ref === 'function') ref(node);
      else (ref as {current: T | null}).current = node;
    }
  };
}

function canAutoAnimate(el: HTMLElement): boolean {
  return typeof window !== 'undefined'
    && 'ResizeObserver' in window
    && typeof window.matchMedia === 'function'
    && typeof MutationObserver !== 'undefined'
    && typeof el.animate === 'function';
}

export function useNativeListMotion<T extends HTMLElement = HTMLDivElement>(
  options: boolean | {disabled?: boolean; ref?: Ref<T>} = {},
): RefCallback<T> {
  const config = typeof options === 'boolean' ? {disabled: options} : options;
  const disabled = Boolean(config.disabled);
  const externalRef = config.ref;
  const externalRefHolder = useRef(externalRef);
  externalRefHolder.current = externalRef;
  const [node, setNode] = useState<T | null>(null);
  const controllerRef = useRef<AnimationController | null>(null);

  const ref = useCallback<RefCallback<T>>(instance => {
    if (externalRefHolder.current) mergeNativeRefs(externalRefHolder.current)(instance);
    setNode(instance);
  }, []);

  useEffect(() => {
    if (!NATIVE || !node || disabled || !canAutoAnimate(node)) return;
    let controller: AnimationController | null = null;
    try {
      controller = autoAnimate(node, {
        duration: 220,
        easing: 'cubic-bezier(.22, 1, .36, 1)',
      });
      controllerRef.current = controller;
    } catch {
      controllerRef.current = null;
    }
    return () => {
      controller?.destroy?.();
      if (controllerRef.current === controller) controllerRef.current = null;
    };
  }, [node, disabled]);

  return ref;
}

export function AutoList({className, children, disabled = false, style, role, 'aria-label': ariaLabel}: {
  className?: string;
  children?: ReactNode;
  disabled?: boolean;
  style?: CSSProperties;
  role?: string;
  'aria-label'?: string;
}) {
  const ref = useNativeListMotion<HTMLDivElement>(disabled);
  return <div ref={ref} className={className} style={style} role={role} aria-label={ariaLabel}>{children}</div>;
}

export function SpringPress({children, className = '', type = 'button', disabled, onClick, style, 'aria-label': ariaLabel}: {
  children?: ReactNode;
  className?: string;
  type?: 'button' | 'submit' | 'reset';
  disabled?: boolean;
  onClick?: () => void;
  style?: CSSProperties;
  'aria-label'?: string;
}) {
  if (!NATIVE || import.meta.env.VITEST) {
    return <button type={type} disabled={disabled} onClick={onClick} style={style} className={className || undefined} aria-label={ariaLabel}>{children}</button>;
  }
  return (
    <m.button
      type={type}
      disabled={disabled}
      onClick={onClick}
      style={style}
      className={className ? `${className} yansi-native-spring` : 'yansi-native-spring'}
      aria-label={ariaLabel}
      whileTap={NATIVE_PRESS.whileTap}
      whileHover={NATIVE_PRESS.whileHover}
      transition={NATIVE_PRESS_TRANSITION}
    >
      {children}
    </m.button>
  );
}

export function SmoothHeight({open = true, children, className, plainWrapper = false}: {
  open?: boolean;
  children?: ReactNode;
  className?: string;
  plainWrapper?: boolean;
}) {
  if (!NATIVE || import.meta.env.VITEST || plainWrapper) return <>{children}</>;
  return (
    <m.div
      initial={false}
      animate={open ? {height: 'auto', opacity: 1} : {height: 0, opacity: 0}}
      transition={{duration: 0.22, ease: [0.22, 1, 0.36, 1]}}
      style={{overflow: 'hidden', pointerEvents: open ? undefined : 'none'}}
      aria-hidden={open ? undefined : true}
      className={className}
    >
      {children}
    </m.div>
  );
}

function decimalsFor(value: number): number {
  if (!Number.isFinite(value) || Number.isInteger(value)) return 0;
  return (String(value).split('.')[1] || '').length;
}

export function CountUpNumber({value, duration = 380, prefix = '', suffix = '', format, className}: {
  value: number;
  duration?: number;
  prefix?: string;
  suffix?: string;
  format?: (value: number) => string;
  className?: string;
}) {
  const enabled = NATIVE && !import.meta.env.VITEST;
  const [display, setDisplay] = useState(value);
  const displayRef = useRef(value);
  const firstRef = useRef(true);
  const decimals = decimalsFor(value);

  useEffect(() => {
    if (!enabled) {
      displayRef.current = value;
      setDisplay(value);
      return;
    }
    if (firstRef.current) {
      firstRef.current = false;
      displayRef.current = value;
      setDisplay(value);
      return;
    }
    const from = displayRef.current;
    if (from === value || typeof requestAnimationFrame !== 'function') {
      displayRef.current = value;
      setDisplay(value);
      return;
    }
    const startedAt = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const progress = Math.min(1, Math.max(0, (now - startedAt) / duration));
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = progress >= 1 ? value : from + (value - from) * eased;
      displayRef.current = current;
      setDisplay(current);
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [value, duration, enabled]);

  const shown = enabled ? display : value;
  const rendered = format ? format(shown) : (decimals ? shown.toFixed(decimals) : String(Math.round(shown)));
  return <span className={className}>{prefix}{rendered}{suffix}</span>;
}

export function ThinkingDots({label, className = '', decorative = false}: {
  label?: string;
  className?: string;
  decorative?: boolean;
}) {
  const classes = `yansi-thinking-dots${className ? ` ${className}` : ''}`;
  if (decorative) {
    return (
      <span className={classes} aria-hidden="true">
        <span className="yansi-thinking-dots-stage" aria-hidden="true">
          <span className="yansi-thinking-dot" />
          <span className="yansi-thinking-dot" />
          <span className="yansi-thinking-dot" />
        </span>
      </span>
    );
  }
  return (
    <span className={classes} role="status" aria-label={label || '正在思考'}>
      <span className="yansi-thinking-dots-stage" aria-hidden="true">
        <span className="yansi-thinking-dot" />
        <span className="yansi-thinking-dot" />
        <span className="yansi-thinking-dot" />
      </span>
    </span>
  );
}

export const NATIVE_CONFETTI_COLORS = ['#d87a53', '#6284ed', '#46bdb7', '#dfaa51', '#e8dfd1'];

let sharedCanvas: HTMLCanvasElement | null = null;
let sharedBurst: ReturnType<typeof confetti.create> | null = null;

function ensureSharedConfetti(): ReturnType<typeof confetti.create> | null {
  if (typeof document === 'undefined') return null;
  if (!sharedCanvas || !sharedCanvas.isConnected) {
    sharedCanvas?.remove();
    const canvas = document.createElement('canvas');
    canvas.className = 'yansi-native-confetti-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.position = 'fixed';
    canvas.style.left = '0';
    canvas.style.top = '0';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.pointerEvents = 'none';
    canvas.style.zIndex = '200';
    document.body.appendChild(canvas);
    sharedCanvas = canvas;
    sharedBurst = confetti.create(canvas, {resize: true, useWorker: false, disableForReducedMotion: true});
  }
  return sharedBurst;
}

export function fireNativeCelebration(origin?: {x: number; y: number}): boolean {
  if (!NATIVE || import.meta.env.VITEST || typeof document === 'undefined') return false;
  if (document.visibilityState && document.visibilityState !== 'visible') return false;
  const burst = ensureSharedConfetti();
  if (!burst) return false;
  const target = origin || {x: 0.5, y: 0.64};
  void burst({
    particleCount: 45,
    spread: 72,
    startVelocity: 24,
    gravity: 0.65,
    decay: 0.92,
    scalar: 0.88,
    ticks: 105,
    origin: target,
    colors: NATIVE_CONFETTI_COLORS,
    disableForReducedMotion: true,
    zIndex: 200,
  });
  return true;
}

export function NativeCelebrationTrigger({active, origin}: {active: boolean; origin?: {x: number; y: number}}) {
  const firedRef = useRef(false);
  useEffect(() => {
    if (!active) {
      firedRef.current = false;
      return;
    }
    if (firedRef.current) return;
    firedRef.current = true;
    fireNativeCelebration(origin);
  }, [active, origin]);
  return null;
}
