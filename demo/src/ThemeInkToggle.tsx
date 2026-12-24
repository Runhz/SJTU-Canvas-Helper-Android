import { useRef } from 'react';
import * as m from 'motion/react-m';
import { applyThemeAttributes, runThemeChange, type ThemeMode } from './Theme';
import { flushSync } from 'react-dom';
import { NATIVE } from './runtime';

interface ViewTransitionLike { finished?: Promise<unknown>; }
type DocumentWithTransition = Document & { startViewTransition?: (update: () => void) => ViewTransitionLike };
function spawnFallbackInkWash(cx: number, cy: number, radius: number, toDark: boolean): void {
  if (typeof document === 'undefined' || !document.body) return;
  const overlay = document.createElement('div');
  overlay.className = `yansi-ink-fallback-overlay ${toDark ? 'to-dark' : 'to-light'}`;
  overlay.setAttribute('aria-hidden', 'true');
  overlay.style.left = `${cx}px`;
  overlay.style.top = `${cy}px`;
  overlay.style.width = `${radius * 2}px`;
  overlay.style.height = `${radius * 2}px`;
  document.body.appendChild(overlay);
  window.setTimeout(() => { overlay.remove(); }, 560);
}
import { JELLY_TAP } from './motionPresets';

/** Bottom-left or sidebar-embedded Day/Night button with radial ink-spread transition. */
export function ThemeInkToggle({
  resolved,
  onChange,
  embedded = false,
  sidebarExpanded = false,
}: {
  resolved: 'light' | 'dark';
  onChange: (next: ThemeMode) => void;
  embedded?: boolean;
  sidebarExpanded?: boolean;
}) {
  const btnRef = useRef<HTMLButtonElement>(null);
  const isDark = resolved === 'dark';

  function handleToggle() {
    const next: 'light' | 'dark' = isDark ? 'light' : 'dark';
    if (NATIVE) {
      runThemeChange(next, btnRef.current, () => onChange(next));
      return;
    }
    const nextIsDark = next === 'dark';
    const prefersReduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('yansi-theme-switched', { detail: { toDark: nextIsDark } }));
    if (prefersReduced || typeof document === 'undefined') { applyThemeAttributes(nextIsDark); onChange(next); return; }
    const rect = btnRef.current?.getBoundingClientRect();
    const cx = rect ? (embedded ? rect.left + 24 : rect.left + rect.width / 2) : 36;
    const cy = rect ? rect.top + rect.height / 2 : window.innerHeight - 36;
    const radius = Math.hypot(Math.max(cx, window.innerWidth - cx), Math.max(cy, window.innerHeight - cy));
    const root = document.documentElement;
    root.style.setProperty('--ink-x', `${Math.round(cx)}px`);
    root.style.setProperty('--ink-y', `${Math.round(cy)}px`);
    root.style.setProperty('--ink-r', `${Math.ceil(radius)}px`);
    const docWithVt = document as DocumentWithTransition;
    if (typeof docWithVt.startViewTransition === 'function') {
      root.classList.add('ink-theme-transitioning');
      try {
        const transition = docWithVt.startViewTransition(() => { flushSync(() => { applyThemeAttributes(nextIsDark); onChange(next); }); });
        Promise.resolve(transition?.finished).finally(() => { root.classList.remove('ink-theme-transitioning'); });
        return;
      } catch { root.classList.remove('ink-theme-transitioning'); }
    }
    spawnFallbackInkWash(cx, cy, radius, nextIsDark);
    applyThemeAttributes(nextIsDark);
    onChange(next);
  }

  const label = isDark ? '切换为日间宣纸模式' : '切换为夜间松烟模式';
  const modeTitle = isDark ? '夜间松烟' : '日间宣纸';

  const svgIcon = (
    <svg
      className="yansi-ink-toggle-svg"
      viewBox="0 0 24 24"
      width="19"
      height="19"
      fill="none"
      aria-hidden="true"
    >
      {/* Warm glow ring behind celestial body */}
      <circle className="yansi-celestial-core" cx="12" cy="12" r="5" />
      {/* Crescent cutout moon arc rotated smoothly when dark */}
      <path
        className="yansi-celestial-moon"
        d="M15.4 5.8A6.6 6.6 0 1 0 18.2 15.4A5.2 5.2 0 1 1 15.4 5.8Z"
      />
      {/* 8 fine sun rays visible in light mode */}
      <g className="yansi-celestial-rays" strokeLinecap="round" strokeWidth="1.65">
        <line x1="12" y1="2.4" x2="12" y2="4.3" />
        <line x1="12" y1="19.7" x2="12" y2="21.6" />
        <line x1="2.4" y1="12" x2="4.3" y2="12" />
        <line x1="19.7" y1="12" x2="21.6" y2="12" />
        <line x1="5.2" y1="5.2" x2="6.6" y2="6.6" />
        <line x1="17.4" y1="17.4" x2="18.8" y2="18.8" />
        <line x1="18.8" y1="5.2" x2="17.4" y2="6.6" />
        <line x1="6.6" y1="17.4" x2="5.2" y2="18.8" />
      </g>
    </svg>
  );

  if (embedded) {
    return (
      <m.button
        ref={btnRef}
        type="button"
        className={`yansi-rail-item yansi-rail-theme-btn ${isDark ? 'is-dark' : 'is-light'}`}
        whileTap={JELLY_TAP}
        aria-label={label}
        aria-pressed={isDark}
        title={label}
        onClick={handleToggle}
      >
        <span className="yansi-rail-icon" aria-hidden="true">
          {svgIcon}
        </span>
        <span className="yansi-rail-text">
          <strong>{modeTitle}</strong>
          <small>{isDark ? '点此切日间' : '点此切夜间'}</small>
        </span>
        {!sidebarExpanded && (
          <span className="yansi-rail-tooltip" role="tooltip">
            {modeTitle} · 切换外观
          </span>
        )}
      </m.button>
    );
  }

  return (
    <button
      ref={btnRef}
      type="button"
      className={`yansi-theme-ink-toggle ${isDark ? 'is-dark' : 'is-light'}`}
      aria-label={label}
      aria-pressed={isDark}
      title={label}
      onClick={handleToggle}
    >
      <span className="yansi-ink-toggle-halo" aria-hidden="true" />
      <span className="yansi-ink-toggle-tip" aria-hidden="true">
        {modeTitle}
      </span>
      {svgIcon}
    </button>
  );
}
