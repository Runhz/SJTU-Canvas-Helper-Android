import { downloadDocument } from './webFiles';
import { useEffect, useRef, useState, type PointerEvent } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import remarkGfm from 'remark-gfm';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import { ArrowDownToLine, ChevronLeft, ChevronRight, FileText, Folder, LoaderCircle, RefreshCw, Sparkles } from 'lucide-react';
import { BackButton } from './BackButton';
import { StudyNotes } from './StudyNotes';
import type { AiPayload } from './chatHistory';
import type { Course, CourseFile } from './domain';
import { cloudApi, type DocPreviewMeta, type DocStructured } from './cloud/cloudApi';
import { copyText } from './cloud/clipboard';
import { captureImageUrl, captureJpeg, captureTextJpeg, type ImageRegion } from './visualCapture';
import { guideProgress, isDeckStudySupported, readDeckGuide } from './deckStudyStore';
import { DeckStudyStudio } from './DeckStudyStudio';
import './courseFilePreview.css';
import './deckStudy.css';
import { NATIVE } from './runtime';

export function normalizeMarkdownMath(text:string):string{
  const convert=(part:string)=>part
    .replace(/\\\[([\s\S]+?)\\\]/g,(_match,formula:string)=>`\n$$\n${formula.trim()}\n$$\n`)
    .replace(/\\\(([\s\S]+?)\\\)/g,(_match,formula:string)=>`$${formula.trim()}$`);
  return String(text||'').split(/(```[\s\S]*?```|~~~[\s\S]*?~~~)/g).map(chunk=>{
    if(/^(?:```|~~~)/.test(chunk))return chunk;
    return chunk.split(/(`+[^`]*`+)/g).map((part,index)=>index%2?part:convert(part)).join('');
  }).join('');
}

function SafeMarkdown({ text }: { text: string }) {
  return <div className="rich-answer"><ReactMarkdown skipHtml
    remarkPlugins={[remarkGfm, remarkMath]}
    rehypePlugins={[[rehypeKatex, { trust: false, maxExpand: 1000, maxSize: 12 }]]}
    components={{ img: ({ alt }) => <span>{alt || '文档中的图片引用'}</span> }}
  >{normalizeMarkdownMath(text)}</ReactMarkdown></div>;
}

type PreviewProps = {
  scope: string; courseId: string; courseName?: string; courses?: readonly Course[];
  accountId?: string; file: CourseFile; initialPage?: number;
  onPage?: (page: number) => void; onClose: () => void; onAi?: (payload?: AiPayload) => void;
  onOpenInMain?: (conversationId: string) => void;
  onTime?: (href: string, payload?: AiPayload) => void;
  onConfigureModel?: () => void;
  onNotify?: (message: string) => void;
  modelName?: string;
  compact?: boolean; maximized?: boolean; foreground?: boolean;
};
type Point = { x: number; y: number };

function bounds(from: Point, to: Point): ImageRegion {
  return { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), width: Math.abs(to.x - from.x), height: Math.abs(to.y - from.y) };
}

export function CourseFilePreview(props: PreviewProps) {
  const { scope, courseId, courseName, courses, accountId, file, initialPage, onPage, onClose, onAi, onOpenInMain, onTime, onConfigureModel, onNotify, modelName, compact, maximized, foreground = true } = props;
  const docId = file.docId || String(file.id);
  const [studyMode, setStudyMode] = useState(false);
  const [deckBadge, setDeckBadge] = useState<{ total: number; completed: number } | null>(null);
  const deckSupported = isDeckStudySupported(file.name);
  const [path, setPath] = useState<string>();
  const [version, setVersion] = useState(0);
  const [page, setPage] = useState(Math.max(1, initialPage ?? 1));
  const [meta, setMeta] = useState<DocPreviewMeta>();
  const [structured, setStructured] = useState<DocStructured>();
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [offset, setOffset] = useState(0);
  const [sheet, setSheet] = useState(0);
  const [query, setQuery] = useState('');
  const [q, setQ] = useState('');
  const [zoom, setZoom] = useState(100);
  const [side, setSide] = useState(!compact);
  const [marked, setMarked] = useState<number[]>([]);
  const [selecting, setSelecting] = useState(false);
  const [region, setRegion] = useState<ImageRegion>();
  const [imageReady, setImageReady] = useState(false);
  const [displayedSrc, setDisplayedSrc] = useState('');
  const [busy, setBusy] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const picture = useRef<HTMLImageElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const start = useRef<Point>();
  const generation = useRef(0);
  const moreMenuRef = useRef<HTMLDetailsElement>(null);
  const total = meta?.total_pages ?? 0;
  const current = total ? Math.max(1, Math.min(page, total)) : page;
  const mode = meta?.mode;
  const isVisual = mode === 'visual_pages';
  const isImage = isVisual || mode === 'image';
  const imgUrl = isImage ? cloudApi.docPreviewImageUrl(docId, path, isVisual ? current : undefined) : '';
  const pageSize = mode === 'notebook' ? 12 : 50;

  useEffect(() => {
    if (!path && initialPage && initialPage > 0) setPage(initialPage);
  }, [initialPage, path]);

  useEffect(() => {
    const controller = new AbortController();
    setMeta(undefined); setStructured(undefined); setStatus(''); setError('');
    setMarked([]); setRegion(undefined); setSelecting(false); setSheet(0); setOffset(0); setQ(''); setQuery('');
    generation.current++;
    void cloudApi.getDocPreview(docId, path, controller.signal).then(
      value => { if (!controller.signal.aborted) setMeta(value); },
      err => { if (!controller.signal.aborted) setError(String(err.message || err)); },
    );
    return () => { controller.abort(); generation.current++; };
  }, [docId, path, version, file.updatedAt]);

  useEffect(() => {
    if (!mode || !['spreadsheet', 'notebook', 'code', 'markdown'].includes(mode)) return;
    const controller = new AbortController();
    setStructured(undefined);
    setError('');
    void cloudApi.getDocStructured(docId, path, { sheet, offset, limit: pageSize, q }, controller.signal).then(
      value => { if (!controller.signal.aborted) setStructured(value); },
      err => { if (!controller.signal.aborted) setError(String(err.message || err)); },
    );
    return () => controller.abort();
  }, [docId, path, mode, version, sheet, offset, q, pageSize]);

  function turn(next: number) {
    if (!total || next < 1 || next > total || next === current) return;
    setPage(next);
    if (!path) onPage?.(next);
  }

  useEffect(() => {
    if (!foreground || !isVisual) return;
    const flip = (event: KeyboardEvent) => {
      if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented ||
          (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable=true]'))) return;
      const direction = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
      if (direction) { event.preventDefault(); turn(current + direction); }
    };
    window.addEventListener('keydown', flip);
    return () => window.removeEventListener('keydown', flip);
  }, [foreground, isVisual, current, total, path, onPage]);

  useEffect(() => {
    setImageReady(false); setSelecting(false); setRegion(undefined); setStatus('');
  }, [imgUrl]);

  useEffect(() => {
    if (imgUrl && !displayedSrc) setDisplayedSrc(imgUrl);
  }, [imgUrl, displayedSrc]);

  useEffect(() => {
    if (!NATIVE) return;
    const onOutside = (event: PointerEvent | MouseEvent) => {
      const details = moreMenuRef.current;
      if (details?.open && !details.contains(event.target as Node)) details.open = false;
    };
    document.addEventListener('pointerdown', onOutside, true);
    return () => document.removeEventListener('pointerdown', onOutside, true);
  }, []);

  useEffect(() => {
    if (!imageReady || !isVisual || current >= total) return;
    const nextThumb = new Image();
    const nextPage = new Image();
    nextThumb.src = cloudApi.docPreviewImageUrl(docId, path, current + 1, true);
    nextPage.src = cloudApi.docPreviewImageUrl(docId, path, current + 1);
  }, [imageReady, isVisual, docId, path, current, total]);

  function payload(extra: Record<string, unknown> = {}): AiPayload {
    const name = meta?.name || file.name;
    return { mode: 'file', args: {
      docId, fileId: file.id, fileName: name, courseId, title: name,
      ...(path ? { zipPath: path } : {}),
      contextLabel: isVisual ? `${name} · 第 ${current} 页` : name,
      ...(isVisual ? { page: current } : {}), ...extra,
    } };
  }

  async function sendImage(read: () => string | Promise<string[]> , pages?: number[]) {
    if (busy || !onAi) return;
    setBusy(true); setStatus('');
    const id = generation.current;
    try {
      const value = await read();
      if (id !== generation.current) return;
      const images = typeof value === 'string' ? [value] : value;
      const pageLabel = pages?.length ? ` · 第 ${pages.join('、')} 页` : '';
      onAi(payload({
        screenshot: images[0], ...(images.length > 1 ? { images } : {}),
        ...(pages?.length ? { page: pages[0], visualPages: pages } : {}),
        contextLabel: `${meta?.name || file.name}${isVisual && !pageLabel ? ` · 第 ${current} 页` : pageLabel}`,
      }));
    } catch (err) {
      if (id === generation.current) setStatus(err instanceof Error ? err.message : String(err));
    } finally { setBusy(false); }
  }

  function point(event: PointerEvent): Point {
    const box = picture.current!.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (event.clientX - box.left) / Math.max(1, box.width))),
      y: Math.min(1, Math.max(0, (event.clientY - box.top) / Math.max(1, box.height))),
    };
  }

  const sorted = [...marked].sort((a, b) => a - b);
  const contiguous = sorted.length >= 2 && sorted.at(-1)! - sorted[0] + 1 === sorted.length;
  const selection = () => {
    const selected = window.getSelection();
    return selected?.anchorNode && content.current?.contains(selected.anchorNode) &&
      selected.focusNode && content.current.contains(selected.focusNode) ? selected.toString().trim() : '';
  };
  useEffect(() => {
    if (!deckSupported) { setDeckBadge(null); return; }
    let active = true;
    const ver = `${file.raw?.updatedAt || file.updated}:${file.raw?.size ?? file.size}`;
    const refresh = () => {
      void readDeckGuide(scope, file.id, ver)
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
  }, [deckSupported, scope, file.id, file.updated, file.raw?.updatedAt, file.raw?.size, file.size]);

  const structuredText = () => structured?.rows?.map(row => row.cells.join('    ')).join('\n') ||
    structured?.text || structured?.cells?.map(cell => cell.source).join('\n\n') || '';

  if (studyMode) {
    return (
      <DeckStudyStudio
        scope={scope}
        accountId={accountId}
        courseId={courseId}
        courseName={courseName}
        file={file}
        courses={courses}
        initialPage={current}
        maximized={maximized}
        modelName={modelName}
        onConfigureModel={onConfigureModel}
        onOpenInMain={onOpenInMain}
        onTime={onTime}
        onNotify={onNotify}
        onPage={p => { setPage(p); if (!path) onPage?.(p); }}
        onExit={() => setStudyMode(false)}
      />
    );
  }

  return <section className={`document-reader course-file-preview ${compact ? 'compact-document' : ''} ${maximized ? 'maximized-document' : ''}`} aria-label={`阅读 ${file.name}`}>
    <header className="reader-heading">
      <BackButton onClick={path ? () => { setPath(undefined); setPage(1); } : onClose}>{path ? '返回压缩包' : '返回资料'}</BackButton>
      <div><h2>{meta?.name || file.name}</h2><small>{isVisual ? `原版预览 · 共 ${total} 页` : file.kind}</small></div>
      <button type="button" className="icon-button" aria-label="重新读取文件" onClick={() => setVersion(n => n + 1)}><RefreshCw size={17}/></button>
    </header>
    <div className="course-preview-toolbar">
      {deckSupported && !path && (
        <button type="button" className="reader-deck-entry" onClick={() => setStudyMode(true)}>
          <Sparkles size={14}/>
          <span>{deckBadge && deckBadge.total > 0 ? `继续精讲 · ${deckBadge.completed}/${deckBadge.total}` : '砚思精讲'}</span>
        </button>
      )}
      {isVisual && <>
        <button className="text-button" aria-expanded={side} onClick={() => setSide(value => !value)}>页面导航</button>
        <button className="icon-button tiny" aria-label="上一页" disabled={current <= 1} onClick={() => turn(current - 1)}><ChevronLeft size={16}/></button>
        <label className="course-page-picker"><input aria-label="页码" type="number" min={1} max={total} value={current} onChange={e => turn(Number(e.target.value))}/> / {total}</label>
        <button className="icon-button tiny" aria-label="下一页" disabled={current >= total} onClick={() => turn(current + 1)}><ChevronRight size={16}/></button>
      </>}
      {isImage && <label className="course-preview-zoom">缩放 <select aria-label="缩放" value={zoom} onChange={e => setZoom(Number(e.target.value))}>
        {[75, 100, 125, 150, 200].map(n => <option key={n} value={n}>{n}%</option>)}
      </select></label>}
      {onAi && isImage && <>
        <button className="button primary compact" disabled={!imageReady || busy} onClick={() => void sendImage(() => captureJpeg(picture.current!))}>
          <Sparkles size={14}/>{isVisual ? '就当前页问砚思（识图）' : '看图问砚思'}
        </button>
        <button className="text-button" aria-pressed={selecting} disabled={!imageReady || busy} onClick={() => setSelecting(v => !v)}>框选截图问砚思</button>
      </>}
      {onAi && structured && <>
        <button className="button primary compact" onClick={() => {
          const text = selection();
          if (text) onAi(payload({ text: text.slice(0, 12_000) }));
          else setStatus('请先选中代码、文字或表格单元格。');
        }}>问选中内容</button>
        <button className="text-button" disabled={busy || !structuredText()} onClick={() => void sendImage(() => captureTextJpeg(selection() || structuredText()))}>看图问砚思</button>
      </>}
      <details ref={moreMenuRef} className="course-preview-more"><summary>更多</summary>{NATIVE?<div className="course-preview-more-menu">
        {isVisual && <button className="text-button" onClick={() => void cloudApi.readDocPageText(docId, current, path).then(async value => {
          const text = value.text;
          setStatus(text && await copyText(text) ? '已复制本页文字' : '本页没有可复制文字');
        }).catch(() => setStatus('本页文字读取失败'))}>复制本页文字</button>}
        {onAi && <button className="text-button" onClick={() => onAi(payload({ history: true }))}>对话记录</button>}
        <button type="button" className="text-button" onClick={() => {
          setStatus('正在准备原文件…');
          void downloadDocument(docId,meta?.name || file.name,path).then(() => setStatus('已交给浏览器保存')).catch(err => setStatus(String(err)));
        }}><ArrowDownToLine size={14}/>下载原文件</button>
      </div>:<>
        {isVisual && <button className="text-button" onClick={() => void cloudApi.readDocPageText(docId, current, path).then(async value => {
          const text = value.text;
          setStatus(text && await copyText(text) ? '已复制本页文字' : '本页没有可复制文字');
        }).catch(() => setStatus('本页文字读取失败'))}>复制本页文字</button>}
        {onAi && <button className="text-button" onClick={() => onAi(payload({ history: true }))}>对话记录</button>}
        <button type="button" className="text-button" onClick={() => {
          setStatus('正在准备原文件…');
          void downloadDocument(docId,meta?.name || file.name,path).then(() => setStatus('已交给浏览器保存')).catch(err => setStatus(String(err)));
        }}><ArrowDownToLine size={14}/>下载原文件</button>
      </>}
      </details>
    </div>
    {meta?.warning && <p className="notice amber">{meta.warning}</p>}
    {status && <p className="notice" role="status">{status}</p>}
    {error && <p className="notice amber" role="alert">{error}</p>}
    {!meta && !error && <p className="notice" role="status"><LoaderCircle className="spin" size={16}/>正在打开课件预览…</p>}
    {isImage && <div className="course-preview-layout">
      {isVisual && side && <aside className="course-thumb-panel" aria-label="页面缩略图">
        {onAi && <button className="text-button" disabled={!contiguous || busy}
          onClick={() => void sendImage(() => Promise.all(sorted.map(n => captureImageUrl(cloudApi.docPreviewImageUrl(docId, path, n)))), sorted)}>
          联问 {sorted.length || '2–4'} 页
        </button>}
        {Array.from({ length: Math.min(total, current + 18) - Math.max(1, current - 12) + 1 },
          (_, index) => Math.max(1, current - 12) + index).map(n => <div className="course-thumb-row" key={n}>
          <button className="course-thumb" aria-label={`转到第 ${n} 页`} aria-current={n === current ? 'page' : undefined} onClick={() => turn(n)}>
            <img src={cloudApi.docPreviewImageUrl(docId, path, n, true)} alt="" loading="lazy" referrerPolicy="no-referrer"/><span>{n}</span>
          </button>
          {onAi && <input type="checkbox" aria-label={`联问第 ${n} 页`} checked={marked.includes(n)}
            disabled={marked.length >= 4 && !marked.includes(n)} onChange={e => setMarked(e.target.checked ? [...marked, n] : marked.filter(item => item !== n))}/>}
        </div>)}
        {sorted.length > 1 && !contiguous && <small>请选择连续页。</small>}
      </aside>}
      <div className="course-canvas-scroll" aria-label="原版高清画布">
        <div className={`course-canvas-sheet ${selecting ? 'is-selecting' : ''}`} style={{ width: `${zoom}%` }}
          onPointerDown={event => {
            if (!selecting || !imageReady) return;
            event.preventDefault();
            start.current = point(event);
            event.currentTarget.setPointerCapture?.(event.pointerId);
            setRegion(bounds(start.current, start.current));
          }}
          onPointerMove={event => { if (start.current) setRegion(bounds(start.current, point(event))); }}
          onPointerCancel={() => { start.current = undefined; setRegion(undefined); }}
          onPointerUp={event => {
            if (!start.current) return;
            const crop = bounds(start.current, point(event));
            start.current = undefined; setRegion(undefined); setSelecting(false);
            if (crop.width > .005 && crop.height > .005 && picture.current) void sendImage(() => captureJpeg(picture.current!, crop));
          }}>
          {NATIVE && imgUrl && displayedSrc !== imgUrl && (
            <img className="course-canvas-preload" src={imgUrl} alt="" aria-hidden="true" draggable={false} referrerPolicy="no-referrer"
              onLoad={() => { setDisplayedSrc(imgUrl); setImageReady(true); setStatus(''); }}
              onError={() => { setStatus('画面加载失败，可重新读取文件。'); }}/>
          )}
          {!NATIVE
            ? <img key={imgUrl} ref={picture} src={imgUrl} draggable={false} referrerPolicy="no-referrer" alt={isVisual ? `${meta?.name} 第 ${current} 页原版画面` : meta?.name} onLoad={() => setImageReady(true)} onError={() => { setImageReady(false); setStatus('画面加载失败，可重新读取文件。'); }}/>
            : <img ref={picture} src={displayedSrc || imgUrl} draggable={false} referrerPolicy="no-referrer"
                className={`course-page-image ${imageReady ? 'is-ready' : ''}`}
                alt={isVisual ? `${meta?.name} 第 ${current} 页原版画面` : meta?.name}
                onLoad={() => { setImageReady(true); if (imgUrl) setDisplayedSrc(imgUrl); }} onError={() => { setImageReady(false); setStatus('画面加载失败，可重新读取文件。'); }}/>}
          {region && <span className="course-crop-region" style={{ left: `${region.x * 100}%`, top: `${region.y * 100}%`, width: `${region.width * 100}%`, height: `${region.height * 100}%` }}/>}
        </div>
      </div>
    </div>}
    {mode === 'spreadsheet' && <form className="course-sheet-filters" onSubmit={e => { e.preventDefault(); setOffset(0); setQ(query.trim()); }}>
      <label>工作表 <select aria-label="工作表" value={sheet} onChange={e => { setSheet(Number(e.target.value)); setOffset(0); }}>
        {meta?.sheets?.map((name, i) => <option value={i} key={i}>{name}</option>)}
      </select></label>
      <input aria-label="搜索单元格" placeholder="搜索单元格" maxLength={160} value={query} onChange={e => setQuery(e.target.value)}/>
      <button className="text-button">搜索</button>
    </form>}
    <div ref={content} className="course-structured-content">
      {structured?.rows && <div className="course-sheet-scroll"><table aria-label="工作表内容"><tbody>{structured.rows.map(row =>
        <tr key={row.number}><th scope="row">{row.number}</th>{row.cells.map((cell, i) => <td key={i}>{cell}</td>)}</tr>,
      )}</tbody></table>{!structured.rows.length && <p>没有匹配的行。</p>}</div>}
      {mode === 'markdown' && structured && <><SafeMarkdown text={structured.text || ''}/>
        {/<table(?:\s|>)/i.test(structured.text || '') && <p className="notice amber">HTML 表格已按安全模式隐藏，请下载原文件查看完整表格。</p>}
      </>}
      {mode === 'code' && structured && <figure className="course-source"><figcaption>{[structured.language, structured.encoding].filter(Boolean).join(' · ')}</figcaption>
        <pre><code>{structured.text || '当前没有可提取的文字。'}</code></pre></figure>}
      {structured?.cells?.map((cell, i) => <article className="course-notebook-cell" key={i}>
        {cell.type === 'markdown' ? <SafeMarkdown text={cell.source}/> : <pre><code>{cell.source}</code></pre>}
        {cell.outputs.map((output, j) => <div key={j}>
          {output.text && <pre>{output.text}</pre>}
          {output.image && <><img src={output.image} alt={`单元格 ${offset + i + 1} 输出`}/>
            {onAi && <button className="text-button" disabled={busy} onClick={event => {
              const img = event.currentTarget.previousElementSibling as HTMLImageElement;
              void sendImage(() => captureJpeg(img));
            }}>看这张输出图问砚思</button>}
          </>}
        </div>)}
      </article>)}
      {mode === 'zip' && <div className="course-zip-list" aria-label="ZIP 目录">
        {meta?.entries?.map(entry => <div className="course-zip-row" key={entry.path} style={{ paddingInlineStart: `${Math.min(entry.path.split('/').length - 1, 8) * 14}px` }}>
          {entry.directory ? <><Folder size={15}/><span>{entry.path}</span></> :
            <button className="text-button" onClick={() => { setPage(1); setPath(entry.path); }}><FileText size={15}/>{entry.path}</button>}
        </div>)}
      </div>}
      {mode === 'binary' && <div className="empty"><FileText size={25}/><p>此文件可下载后在本地打开。</p></div>}
      {structured?.truncated && <small>预览达到长度上限，请下载原文件查看全部内容。</small>}
      {structured?.scan_limited && <small>已搜索前 100,000 行。</small>}
    </div>
    {structured && (offset > 0 || structured.has_more) && <div className="course-preview-toolbar">
      <button className="text-button" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - pageSize))}>上一批</button>
      <span>第 {Math.floor(offset / pageSize) + 1} 批</span>
      <button className="text-button" disabled={!structured.has_more} onClick={() => setOffset(offset + pageSize)}>下一批</button>
    </div>}
    <details className="file-notes" onToggle={e => setNotesOpen(e.currentTarget.open)}>
      <summary>文件笔记</summary>
      {notesOpen && <StudyNotes scope={scope} fileId={file.id} onContinue={conversationId => onAi?.(payload({ conversationId }))}/>}
    </details>
  </section>;
}
