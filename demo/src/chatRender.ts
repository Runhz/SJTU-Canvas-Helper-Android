import {useLayoutEffect, useRef, useState, type RefObject} from 'react';

const PAGE = 40;

// Keep absolute message indices for edit, fork, quotes and tool references.
// Once revealed, history stays mounted while reading or editing this conversation.
export function useChatHistoryWindow(id: string, length: number, searching: boolean,
  viewport: RefObject<HTMLDivElement>, stick: RefObject<boolean>, visible = true) {
  const [range, setRange] = useState({id, start: length ? Math.max(0, length - PAGE) : -1});
  const anchor = useRef<{node: HTMLElement; top: number}>();
  const start = searching ? 0 : range.id === id && range.start >= 0 && range.start < length
    ? range.start : Math.max(0, length - PAGE);

  useLayoutEffect(() => {
    const next = length ? start : -1;
    if (range.id !== id || range.start !== next) setRange({id, start: next});
    const saved = anchor.current;
    anchor.current = undefined;
    if (saved && viewport.current?.contains(saved.node)) {
      viewport.current.scrollTop += saved.node.getBoundingClientRect().top - saved.top;
    }
  }, [id, start, length, range, viewport]);

  function earlier() {
    const node = viewport.current?.querySelector<HTMLElement>('[data-message-index]');
    if (!node || !start || anchor.current) return;
    anchor.current = {node, top: node.getBoundingClientRect().top};
    setRange({id, start: Math.max(0, start - PAGE)});
  }

  // Late Markdown, images and formulas can change the bottom after React commits.
  useLayoutEffect(() => {
    const el = viewport.current;
    const last = el?.querySelector<HTMLElement>(`[data-message-index="${length - 1}"]`);
    if (!visible || !el || !last || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (stick.current && el.clientHeight && el.scrollHeight - el.clientHeight - el.scrollTop > 1)
        el.scrollTop = el.scrollHeight;
    });
    observer.observe(last);
    return () => observer.disconnect();
  }, [id, length, viewport, stick, visible]);
  return {start, earlier};
}

// Batch only expensive visual formatting. The job, raw text and save path stay live.
export function useStreamPreview(key: string, text: string, active: boolean) {
  const slow = active && text.length >= 1200;
  const [preview, setPreview] = useState({key, text});
  const latest = useRef(text);
  const waiting = slow && preview.key === key && preview.text.length >= 1200 && text.startsWith(preview.text);
  const changed = text !== preview.text;
  useLayoutEffect(() => { latest.current = text; }, [text]);
  useLayoutEffect(() => {
    if (!slow || (!changed && waiting)) return;
    if (!waiting) {
      setPreview({key, text: latest.current});
      return;
    }
    const timer = window.setTimeout(() => setPreview({key, text: latest.current}), 100);
    return () => window.clearTimeout(timer);
  }, [key, slow, waiting, changed]);
  return waiting ? preview.text : text;
}
