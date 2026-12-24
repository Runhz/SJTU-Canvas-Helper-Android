import {writeWorkspaceRecord} from './workspaceStore';
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import * as m from 'motion/react-m';
import { BookmarkPlus, Check, FlaskConical, Quote, Sparkles } from 'lucide-react';
import {
  emitDotReact,
  enqueueOfflineRagSnippet,
  getCloudState,
  requestOpenForge,
  saveDotMemory,
  setCloudPendingContext,
} from './cloud/cloudStore';
import { JELLY_SPRING } from './motionPresets';
import { hapticTap } from './haptics';

const READABLE_SELECTOR =
  '.document-reader, .subtitle-line, .detail-section, .syllabus, .slide-snippet, .yansi-forge-report, .rich-answer, .assignment-detail-heading, .learning-materials';
const EXCLUDED_SELECTOR =
  'input, textarea, [contenteditable="true"], .yansi-sel-bar, .ai-compose, .study-messages, .yansi-dot-popup';

interface SelectionBox {
  article?: Element;
  text: string;
  left: number;
  top: number;
}

/** Global study-content text selection popover bar (涵鹿快解 / 砚思深研 / 存入 RAG). */
export function TextSelectionBar({ scope, onNotify }: { scope?:string; onNotify?: (msg: string) => void }) {
  const [box, setBox] = useState<SelectionBox | null>(null);
  const [ragDone, setRagDone] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout>>();

  useEffect(() => {
    const inspect = () => {
      const sel = window.getSelection();
      if (!sel || !sel.rangeCount || sel.isCollapsed) {
        setBox(null);
        return;
      }
      const raw = sel.toString().trim();
      const anchor =
        sel.anchorNode?.nodeType === 1
          ? (sel.anchorNode as Element)
          : sel.anchorNode?.parentElement;
      const article = anchor?.closest('.chat-message[data-message-index]') || undefined;
      if (!anchor || (article ? (!article.contains(sel.focusNode) || raw.length < 2 || raw.length > 1500 ||
          anchor.closest('input,textarea,[contenteditable="true"],.yansi-dot-popup')) :
          (raw.length < 4 || raw.length > 600 || anchor.closest(EXCLUDED_SELECTOR) || !anchor.closest(READABLE_SELECTOR)))) {
        setBox(null);
        return;
      }
      const range = sel.getRangeAt(0);
      const rect = range.getBoundingClientRect();
      if (!rect || (rect.width === 0 && rect.height === 0)) {
        setBox(null);
        return;
      }
      const vw = Math.max(320, window.innerWidth || 1024);
      const inset = Math.min(vw/2,article ? 185 : 150);
      const left = Math.max(inset, Math.min(vw - inset, rect.left + rect.width / 2));
      const top = Math.max(52, rect.top - 10);
      setRagDone(false);
      setBox({ article, text: raw, left, top });
    };

    const scheduleInspect = () => {
      clearTimeout(timerRef.current);
      timerRef.current = setTimeout(inspect, 80);
    };

    const onDown = (e: PointerEvent) => {
      if ((e.target as Element | null)?.closest('.yansi-sel-bar')) return;
      setBox(null);
    };

    const onScroll = () => setBox(null);

    document.addEventListener('pointerup', scheduleInspect);
    document.addEventListener('mouseup', scheduleInspect);
    document.addEventListener('keyup', scheduleInspect);
    document.addEventListener('pointerdown', onDown, true);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      clearTimeout(timerRef.current);
      document.removeEventListener('pointerup', scheduleInspect);
      document.removeEventListener('mouseup', scheduleInspect);
      document.removeEventListener('keyup', scheduleInspect);
      document.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, []);

  async function handleSaveRag() {
    if (!box) return;
    hapticTap();
    const snippet = box.text.slice(0, 240);
    try {
      if(scope){
        const key=`划词摘录-${Date.now()}`;
        await writeWorkspaceRecord(scope,'agentMemory',key,{key,content:snippet,updatedAt:Date.now()});
        onNotify?.('已存入本机记忆');
      } else if (getCloudState().online) {
        await saveDotMemory(snippet, 'memory', '划词摘录');
        emitDotReact('memory_saved', '划词已写入统一 RAG');
        onNotify?.('已存入统一 RAG 记忆库');
      } else {
        enqueueOfflineRagSnippet(snippet, '划词摘录');
        emitDotReact('memory_saved', '划词已暂存本地队列');
        onNotify?.('已本地暂存划词内容（连网关后自动同步至 RAG）');
      }
      setRagDone(true);
      window.setTimeout(() => {
        window.getSelection()?.removeAllRanges();
        setBox(null);
      }, 650);
    } catch {
      onNotify?.(scope?'写入本机记忆失败':'写入 RAG 失败，请确认网关连接');
    }
  }

  return (
    <AnimatePresence>
      {box && (
        <div
          key="text-sel-anchor"
          className="yansi-sel-bar-anchor"
          style={{ left: `${box.left}px`, top: `${box.top}px` }}
        >
          <m.div
            key="text-sel-bar"
            role="toolbar"
            aria-label="划词快捷操作"
            className="yansi-sel-bar"
            initial={{ opacity: 0, y: 6, scale: 0.94 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 4, scale: 0.94 }}
            transition={JELLY_SPRING}
          >
          {box.article && <>
            <button type="button" className="yansi-sel-btn" onMouseDown={e=>e.preventDefault()}
              onClick={()=>{
                box.article?.dispatchEvent(new CustomEvent('yansi-quote-selection',{bubbles:true,detail:box.text}));
                window.getSelection()?.removeAllRanges();
                setBox(null);
              }}><Quote size={13}/>引用</button>
            <span className="yansi-sel-sep" aria-hidden="true" />
          </>}
          <button
            type="button"
            className="yansi-sel-btn"
            onMouseDown={e => e.preventDefault()}
            onClick={() => {
              hapticTap();
              const txt = box.text;
              window.getSelection()?.removeAllRanges();
              setBox(null);
              if(scope){window.dispatchEvent(new CustomEvent('mobile-selection-ask',{detail:{title:'砚思快解',question:`帮我通俗快解这段内容：\n${txt}`}}));return;}
              window.dispatchEvent(
                new CustomEvent('yansi-dot-open', {
                  detail: { prompt: `帮我通俗快解这段内容：\n${txt}` },
                }),
              );
            }}
          >
            <Sparkles size={12} />
            <span>{scope?'砚思快解':'涵鹿快解'}</span>
          </button>
          <span className="yansi-sel-sep" aria-hidden="true" />
          <button
            type="button"
            className="yansi-sel-btn"
            onMouseDown={e => e.preventDefault()}
            onClick={() => {
              hapticTap();
              const txt = box.text;
              window.getSelection()?.removeAllRanges();
              setBox(null);
              if(scope){window.dispatchEvent(new CustomEvent('mobile-selection-ask',{detail:{title:'砚思深研',question:`请基于以下摘录展开深度推导、对比与核验：\n${txt}`}}));return;}
              setCloudPendingContext({ title: '划词摘录', body: txt });
              requestOpenForge(`请基于以下摘录展开深度推导、对比与核验：\n${txt}`);
            }}
          >
            <FlaskConical size={12} />
            <span>砚思深研</span>
          </button>
          <span className="yansi-sel-sep" aria-hidden="true" />
          <button
            type="button"
            className={`yansi-sel-btn ${ragDone ? 'is-done' : ''}`}
            onMouseDown={e => e.preventDefault()}
            onClick={() => void handleSaveRag()}
          >
            {ragDone ? <Check size={12} /> : <BookmarkPlus size={12} />}
            <span>{ragDone ? '已存入' : scope?'存入记忆':'存入 RAG'}</span>
          </button>
          </m.div>
        </div>
      )}
    </AnimatePresence>
  );
}
