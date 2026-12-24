import { useLayoutEffect, useEffect, useId, useRef, useState } from 'react';
import { AnimatePresence, useReducedMotion } from 'motion/react';
import * as m from 'motion/react-m';
import { DotMiniChat } from './DotMiniChat';
import { CompanionArtwork, getMascotMeta } from './CompanionMascots';
import { refreshDotHandoffs, refreshDotStatus, useCloudStore } from './cloudStore';
import { importHandoffConversation } from './DotHandoffCard';
import { GENTLE_EASE } from '../motionPresets';
import { hapticTap } from '../haptics';
import './dotCompanion.css';
import { latestRunningChat, subscribeChat } from '../chatSession';
import './hanluMotion.css';
type Action = 'think' | 'search' | 'write' | 'cheer' | 'oops' | '';


export type DotPetState = 'idle' | 'patrolling' | 'unread' | 'chatting' | 'memory_saved';

/** Shared SJTU companion illustration (defaults to selected mascot or 涵鹿). */
export function HanluDeerArtwork({
  uid,
  size = 50,
  compact = false,
  className = 'yansi-traveller-svg',
}: {
  uid?: string;
  size?: number;
  compact?: boolean;
  className?: string;
}) {
  return <CompanionArtwork mascotId="hanlu" uid={uid} size={size} compact={compact} className={className} />;
}

/** Backwards-compatible alias kept for existing callers/tests. */
export const LanternTravellerArtwork = HanluDeerArtwork;

/** Global top-right companion pet & phone-sized floating popup. */
export function DotPetWidget({
  scope,
  activePageLabel,
  courseId,
  docId,
  offlineReminderCount = 0,
  onOpenConversation,
}: {
  scope: string;
  activePageLabel: string;
  courseId?: string;
  docId?: string;
  offlineReminderCount?: number;
  onOpenConversation?: (id: string) => void;
}) {
  const uid = useId().replace(/:/g, '');
  const cloud = useCloudStore();
  const activeMascot = getMascotMeta(cloud.mascotId);
  const [popupOpen, setPopupOpen] = useState(false);
  const [answering, setAnswering] = useState(false);
  const [mini, setMini] = useState<Action>('');
  const [main, setMain] = useState<Action>('');
  useEffect(() => {
    let previous: ReturnType<typeof latestRunningChat> | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function sync() {
      const job = latestRunningChat(scope);
      if (job) {
        clearTimeout(timer);
        const last = job.activity?.at(-1);
        setMain(job.trace?.tools.some(t => t.status === 'running') ? 'search'
          : job.raw.trim() && (!last || job.raw.length > (last.answerAt ?? 0)) ? 'write' : 'think');
      } else if (previous) {
        setMain(previous.stopped || previous.busy ? '' : previous.error || previous.row.interrupted ? 'oops' : previous.raw.trim() || previous.artifact ? 'cheer' : '');
        timer = setTimeout(() => setMain(''), 2450);
      }
      previous = job;
    }
    setMain('');
    sync();
    const unsubscribe = subscribeChat(sync);
    return () => { unsubscribe(); clearTimeout(timer); };
  }, [scope]);
  useEffect(() => {
    if (mini !== 'cheer' && mini !== 'oops') return;
    const timer = setTimeout(() => setMini(''), 2450);
    return () => clearTimeout(timer);
  }, [mini]);
  const [patrolling, setPatrolling] = useState(false);
  const [lanternBloom, setLanternBloom] = useState(false);
  const reduced = useReducedMotion();
  const animated = cloud.mascotMotion && !reduced;
  const [reactBubble, setReactBubble] = useState<string>('');
  const [injectedPrompt, setInjectedPrompt] = useState<{ id: number; prompt: string } | null>(null);
  const petBtnRef = useRef<HTMLButtonElement>(null);
  const portraitRef = useRef<HTMLSpanElement>(null);
  const flightRef = useRef<HTMLDivElement>(null);
  // Keep one artwork mounted. Measure both ends in viewport coordinates, including
  // the opening spring and any in-progress changes to the size of the header.
  useLayoutEffect(() => {
    const flight=flightRef.current;
    const home=flight?.parentElement;
    if (!flight || !home) return;
    const portrait=portraitRef.current;
    const from=flight.getBoundingClientRect();
    const start=performance.now();
    const duration=animated ? 360 : 0;
    let frame=0;
    function position(now:number) {
      const src=home!.getBoundingClientRect();
      if (!src.width) return;
      const dest=popupOpen ? portrait?.getBoundingClientRect() : src;
      if (!dest?.width) return;
      const t=duration ? Math.min(1,Math.max(0,(now-start)/duration)) : 1;
      const ease=1-(1-t)**3;
      const x=(from.left+from.width/2)*(1-ease)+(dest.left+dest.width/2)*ease-src.left-src.width/2;
      const y=(from.top+from.height/2)*(1-ease)+(dest.top+dest.height/2)*ease-src.top-src.height/2;
      const scale=(from.width*(1-ease)+dest.width*ease)/src.width;
      flight!.style.transform = !popupOpen && t===1 ? '' : `translate3d(${x}px,${y}px,0) scale(${scale})`;
    }
    const panel=portrait?.closest<HTMLElement>('.yansi-dot-popup');
    const moving=new Set<string>();
    function trackPanel(event:TransitionEvent) {
      if (event.target!==panel || !['top','right','height'].includes(event.propertyName)) return;
      if (event.type==='transitionrun') moving.add(event.propertyName);
      else moving.delete(event.propertyName);
      cancelAnimationFrame(frame);
      tick(performance.now());
    }
    function tick(now:number) {
      position(now);
      if (moving.size || now-start < (popupOpen ? duration+350 : duration)) frame=requestAnimationFrame(tick);
    }
    if (!popupOpen && !flight.style.transform) return;
    if (popupOpen && document.activeElement===petBtnRef.current) portrait?.closest('button')?.focus({preventScroll:true});
    tick(start);
    const resize=()=>position(performance.now());
    const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(resize);
    if (popupOpen && portrait) {
      observer?.observe(portrait);
      observer?.observe(home);
      window.addEventListener('resize',resize);
      if (panel) observer?.observe(panel);
      panel?.addEventListener('transitionrun',trackPanel);
      panel?.addEventListener('transitionend',trackPanel);
      panel?.addEventListener('transitioncancel',trackPanel);
    }
    return ()=>{
      cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('resize',resize);
      panel?.removeEventListener('transitionrun',trackPanel);
      panel?.removeEventListener('transitionend',trackPanel);
      panel?.removeEventListener('transitioncancel',trackPanel);
    };
  },[popupOpen,animated,scope]);
  const reactTimer = useRef<ReturnType<typeof setTimeout>>();
  const bloomTimer = useRef<ReturnType<typeof setTimeout>>();

  const handoffActive = cloud.dotHandoffs.some(row => row.status === 'queued' || row.status === 'running');
  const handoffOwner = cloud.authStatus?.account?.tenant_id;
  const importedHandoffs = useRef(new Set<string>());
  const unreadCount = (cloud.dotStatus?.unread_count ?? 0) + cloud.dotHandoffs.filter(row => !row.read).length
    + (cloud.online ? 0 : offlineReminderCount);

  useEffect(() => {
    if (!cloud.online || import.meta.env.VITEST) return;
    const refresh = () => { if (!document.hidden) void refreshDotStatus(); };
    const id = window.setInterval(refresh, 60_000);
    document.addEventListener('visibilitychange', refresh);
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', refresh); };
  }, [cloud.online]);

  useEffect(() => {
    if (!cloud.online || import.meta.env.VITEST) return;
    const refresh = () => { if (!document.hidden) void refreshDotHandoffs(); };
    refresh();
    const timer = window.setInterval(refresh, handoffActive ? 1800 : 15_000);
    document.addEventListener('visibilitychange', refresh);
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [cloud.online, handoffOwner, handoffActive, popupOpen]);

  useEffect(() => {
    if (import.meta.env.VITEST) return;
    for (const row of cloud.dotHandoffs) {
      const key = `${handoffOwner || ''}:${row.id}:${row.status}`;
      if (!row.conversation_id || importedHandoffs.current.has(key)) continue;
      importedHandoffs.current.add(key);
      void importHandoffConversation(scope, row.id).catch(() => importedHandoffs.current.delete(key));
    }
  }, [cloud.dotHandoffs, handoffOwner, scope]);

  useEffect(() => {
    const onReact = (ev: Event) => {
      const detail = (ev as CustomEvent<{ kind?: string; label?: string }>).detail;
      const msg = detail?.label || '已记住';
      setReactBubble(msg);
      clearTimeout(reactTimer.current);
      reactTimer.current = setTimeout(() => setReactBubble(''), 2100);
    };
    const onPatrol = (ev: Event) => {
      const detail = (ev as CustomEvent<{ running?: boolean }>).detail;
      setPatrolling(Boolean(detail?.running));
    };
    const onTheme = (ev: Event) => {
      const detail = (ev as CustomEvent<{ toDark?: boolean }>).detail;
      if (detail?.toDark) {
        setLanternBloom(true);
        clearTimeout(bloomTimer.current);
        bloomTimer.current = setTimeout(() => setLanternBloom(false), 820);
      }
    };
    const onOpen = (ev: Event) => {
      const detail = (ev as CustomEvent<{ prompt?: string }>).detail;
      if (detail?.prompt && detail.prompt.trim()) {
        setInjectedPrompt({
          id: Date.now() + Math.floor(Math.random() * 1000),
          prompt: detail.prompt.trim(),
        });
      }
      window.dispatchEvent(new CustomEvent('canvas-close-ai-dock'));
      setPopupOpen(true);
    };
    const onCloseEvt = () => setPopupOpen(false);

    window.addEventListener('yansi-dot-react', onReact);
    window.addEventListener('yansi-dot-patrol-state', onPatrol);
    window.addEventListener('yansi-theme-switched', onTheme);
    window.addEventListener('yansi-dot-open', onOpen);
    window.addEventListener('yansi-dot-open-records', onOpen);
    window.addEventListener('yansi-dot-close', onCloseEvt);
    return () => {
      window.removeEventListener('yansi-dot-react', onReact);
      window.removeEventListener('yansi-dot-patrol-state', onPatrol);
      window.removeEventListener('yansi-theme-switched', onTheme);
      window.removeEventListener('yansi-dot-open', onOpen);
      window.removeEventListener('yansi-dot-open-records', onOpen);
      window.removeEventListener('yansi-dot-close', onCloseEvt);
      clearTimeout(reactTimer.current);
      clearTimeout(bloomTimer.current);
    };
  }, []);

  const visualState: DotPetState = reactBubble
    ? 'memory_saved'
    : popupOpen
      ? 'chatting'
      : patrolling
        ? 'patrolling'
        : unreadCount > 0
          ? 'unread'
          : 'idle';

  const work = answering ? 'answering' : cloud.dotHandoffs.some(row => row.status === 'running')
    ? 'running' : handoffActive ? 'queued' : 'idle';
  const action = mini || main || (answering ? 'think' : patrolling || work === 'running' ? 'search' : work === 'queued' ? 'think' : '');
  const microText = reactBubble;

  return (
    <>
      <div className={`yansi-dot-anchor ${popupOpen ? 'is-chatting' : ''}`}>
        <AnimatePresence>
          {microText && !popupOpen && (
            <m.button
              key="dot-bubble"
              type="button"
              className="yansi-dot-micro-bubble"
              initial={{ opacity: 0, y: -6, scale: 0.92 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4, scale: 0.94, transition: { duration: 0.08 } }}
              transition={{ duration: reduced ? 0 : .2, ease: GENTLE_EASE }}
              whileTap={{ scale: 0.95 }}
              onClick={() => {
                hapticTap();
                window.dispatchEvent(new CustomEvent('canvas-close-ai-dock'));
                setPopupOpen(true);
              }}
            >
              {microText}
            </m.button>
          )}
        </AnimatePresence>
        <div className="companion-flight" ref={flightRef}>
        <m.button
          ref={petBtnRef}
          tabIndex={popupOpen ? -1 : 0}
          aria-hidden={popupOpen || undefined}
          type="button"
          data-tour="companion-pet-btn"
          className={`yansi-dot-pet-btn dot-pet-state-${visualState} ${animated ? 'is-animated' : 'is-paused'} ${lanternBloom ? 'is-lantern-bloom' : ''}`}
          whileHover={animated ? { scale: 1.035, y: -1 } : undefined}
          whileTap={animated ? { scale: .97 } : undefined}
          transition={{ duration: reduced ? 0 : .2, ease: GENTLE_EASE }}
          aria-label={popupOpen ? `收起${activeMascot.name}浮窗` : unreadCount > 0 ? `打开${activeMascot.name}（${unreadCount} 条未读动态）` : `打开${activeMascot.name}私人助理浮窗`}
          aria-expanded={popupOpen}
          data-mascot={activeMascot.id}
          data-work={work}
          data-action={animated && action || undefined}
          onClick={() => {
            hapticTap();
            setPopupOpen(v => {
              const next = !v;
              if (next) window.dispatchEvent(new CustomEvent('canvas-close-ai-dock'));
              return next;
            });
          }}
        >
          <CompanionArtwork mascotId={cloud.mascotId} uid={uid} size={56} />
          {!popupOpen && unreadCount > 0 && <i className="yansi-dot-red-badge" aria-label={`${activeMascot.name}有新动态`} />}
        </m.button>
        </div>
      </div>

      <DotMiniChat
        portraitRef={portraitRef}
        key={scope}
        open={popupOpen}
        scope={scope}
        activePageLabel={activePageLabel}
        courseId={courseId}
        docId={docId}
        offlineReminderCount={offlineReminderCount}
        injectedPrompt={injectedPrompt}
        onInjectedHandled={() => setInjectedPrompt(null)}
        onClose={() => setPopupOpen(false)}
        onBusyChange={setAnswering}
        action={action}
        onAction={setMini}
        onPatrolStateChange={setPatrolling}
        onOpenConversation={onOpenConversation}
      />
    </>
  );
}
