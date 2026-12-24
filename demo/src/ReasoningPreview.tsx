import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, Sparkles } from 'lucide-react';
import { NATIVE } from './runtime';
import { ThinkingDots } from './nativeMotionLib';

export function ReasoningPreview({
  text,
  active = false,
  elapsedMs,
  defaultOpen = false,
  forceOpen = false,
  activity,
  children,
  showText = true,
  notes,
}: {
  text: string;
  active?: boolean;
  elapsedMs?: number;
  defaultOpen?: boolean;
  forceOpen?: boolean;
  activity?: string;
  children?: ReactNode;
  showText?: boolean;
  notes?: { id: string; text: string }[];
}) {
  const [open, setOpen] = useState(Boolean(defaultOpen));
  const userToggled = useRef(false);

  useEffect(() => {
    if (!NATIVE) { setOpen(Boolean(defaultOpen)); return; }
    if (!userToggled.current) setOpen(Boolean(defaultOpen));
  }, [defaultOpen]);

  if (!text.trim() && !children && !active && !notes?.length) return null;

  const preview = text
    .trim()
    .split('\n')
    .filter(line => line.trim())
    .slice(-1)[0]
    ?.replace(/\s+/g, ' ')
    .slice(-140);

  return (
    <details
      className={`reasoning-card ${active ? 'is-thinking' : ''}`}
      open={open || forceOpen}
      onToggle={e => setOpen(e.currentTarget.open)}
      aria-label="模型思考"
    >
      <summary onClick={() => { userToggled.current = true; }}>
        <span className="reasoning-heading">
          <Sparkles size={13} />
          <strong>{active ? '正在思考' : '思考过程'}</strong>
          {NATIVE && active && <ThinkingDots decorative className="reasoning-summary-dots" />}
          {NATIVE && !active && (text.trim() || children) && <small>已完成</small>}
          {elapsedMs !== undefined && <small>{Math.max(1, Math.round(elapsedMs / 1000))} 秒</small>}
          {activity && <small>{activity}</small>}
          <ChevronDown size={13} />
        </span>
        {preview && <span className="reasoning-glimpse sr-only">{preview}</span>}
      </summary>
      {active && !text.trim() && !children && (
        <div className="reasoning-live" role="status" aria-label="正在思考">
          <i aria-hidden="true" /><i aria-hidden="true" /><i aria-hidden="true" />
          {NATIVE && <ThinkingDots decorative />}
          <span>正在思考</span>
        </div>
      )}
      {showText && text.trim() && <div className="reasoning-content">{text}</div>}
      {children && <div className="reasoning-tools">{children}</div>}
    </details>
  );
}
