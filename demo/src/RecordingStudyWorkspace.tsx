import { memo, useCallback, useLayoutEffect, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { BookOpen, Camera, Download, LoaderCircle, Play, Sparkles } from 'lucide-react';
import { listConversations, sourceKey, type AiPayload } from './chatHistory';
import { sourceJob, subscribeChat } from './chatSession';
import { cloudApi, type RecordingOutline, type RecordingSlideItem, type RecordingSubtitleItem, type RecordingVideoDetail } from './cloud/cloudApi';
import type { Course } from './domain';
import { nearestSlide, recordingTime, subtitleWindow, timestampSeconds } from './recordingContext';
import { addCourseMistake } from './cloud/mistakeStore';
import { saveNote } from './studyLibrary';
import { captureImageUrl, captureJpeg, captureTextJpeg } from './visualCapture';
import './recordingStudyWorkspace.css';

const TABS = [
  ['subtitles', '同步字幕'], ['slides', '课堂 PPT 切片'], ['outline', '本讲导览'],
] as const;
type Tab = (typeof TABS)[number][0];
type Stream = RecordingVideoDetail['streams'][number];
function subtitleAt(lines: RecordingSubtitleItem[], time: number) {
  let lo = 0, hi = lines.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (lines[mid].timeSec <= time) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

function TimelineScrubber({lines, duration, time, seek}: {
  lines: RecordingSubtitleItem[]; duration: number; time: number; seek: (seconds: number) => void;
}) {
  const [preview, setPreview] = useState<number>();
  const cue = preview === undefined ? undefined : lines[subtitleAt(lines, preview)];
  return <>
    <input type="range" aria-label="播放进度" min={0} max={duration} value={Math.min(duration, time)}
      aria-valuetext={recordingTime(time)}
      onPointerMove={event => {
        const rect = event.currentTarget.getBoundingClientRect();
        if (rect.width) setPreview(Math.floor(duration * Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))));
      }}
      onPointerLeave={() => setPreview(undefined)} onPointerCancel={() => setPreview(undefined)}
      onPointerUp={event => {if (event.pointerType !== 'mouse') setPreview(undefined);}}
      onChange={e => seek(Number(e.target.value))}/>
    {preview !== undefined && <div className="recording-preview" aria-hidden="true"
      style={{left: `clamp(min(50%, 150px), ${100 * preview / duration}%, max(50%, 100% - 150px))`}}>
      <strong>{recordingTime(preview)}</strong>
      {cue && preview * 1000 < cue.edMs && <span>{cue.text}</span>}
    </div>}
  </>;
}

const SubtitleRow = memo(function SubtitleRow({line, index, current, checked, toggle, seek}: {
  line: RecordingSubtitleItem; index: number; current: boolean; checked: boolean;
  toggle: (index: number, checked: boolean) => void; seek: (seconds: number) => void;
}) {
  return <div className="recording-subtitle-row" data-current={current}>
    <input type="checkbox" aria-label={`选择字幕 ${line.timeLabel}`} checked={checked}
      onChange={() => toggle(index, checked)}/>
    <button className="time-link" type="button" onClick={() => seek(line.timeSec)}>{line.timeLabel}</button>
    <p>{line.chinese?<><span lang="zh-Hans">{line.chinese}</span><span lang="en" className="caption-original">{line.english}</span></>:line.text}</p>
  </div>;
});

const SUBTITLE_PAGE = 120;

export type RecordingAssistantControls = {
  isMounted: () => boolean;
  resourceId: string;
  getTurnContext: () => Record<string, unknown>;
  onTime: (href: string) => boolean;
  onSaveRecordingAnswer: (kind: 'note' | 'mistake', entry: { answer: string; question: string; payload: AiPayload; id: string }) => Promise<void>;
};

export type OpenRecordingAssistant = (context: string, payload: AiPayload, controls: RecordingAssistantControls) => void;

function useHls(url: string, ref: RefObject<HTMLVideoElement>, onError?: (message: string) => void) {
  const hls = /\.m3u8(?:[?&#]|%3f|%26|$)/i.test(url);
  const nativeHls = hls && typeof document !== 'undefined' && Boolean(document.createElement('video').canPlayType('application/vnd.apple.mpegurl'));
  useEffect(() => {
    const video = ref.current;
    if (!hls || !video || nativeHls) return;
    let disposed = false;
    let stop: (() => void) | undefined;
    void import('hls.js').then(({ default: Hls }) => {
      if (disposed) return;
      if (!Hls.isSupported()) { onError?.('当前浏览器不支持此录播流格式'); return; }
      const player = new Hls({ maxBufferLength: 30, backBufferLength: 15 });
      player.on(Hls.Events.ERROR, (_, error) => { if (error.fatal) onError?.('播放流加载失败，可切换机位重试'); });
      player.loadSource(url);
      player.attachMedia(video);
      stop = () => player.destroy();
    }).catch(() => { if (!disposed) onError?.('录播播放器初始化失败'); });
    return () => { disposed = true; stop?.(); };
  }, [url, ref, hls, nativeHls, onError]);
  return hls && !nativeHls ? undefined : url;
}

type Props = {
  pane?: 'left' | 'right';
  scope: string;
  title: string;
  courseName: string;
  courseId: string;
  detail: RecordingVideoDetail;
  courses?: readonly Course[];
  demo?: boolean;
  sourceCredit?: string;
  subtitleTrack?: string;
  initialTime?: number;
  initialTab?: Tab;
  initialAngle?: string;
  initialSpeed?: string;
  initialSubtitleFilter?: string;
  durationHint?: number;
  initialOutline?: RecordingOutline;
  loadOutline?: () => Promise<RecordingOutline>;
  playerRef?: RefObject<HTMLVideoElement>;
  onProgress?: (seconds: number) => void;
  onPreference?: (key: 'speed' | 'angle' | 'videoSection' | 'subtitleQuery', value: string) => void;
  onAsk: OpenRecordingAssistant;
  onDownload?: () => void;
  notify: (message: string) => void;
};

export function RecordingStudyWorkspace({
  pane = 'left', scope, title, courseName, courseId, detail, courses = [], demo, sourceCredit, subtitleTrack, initialTime = 0, initialTab = 'subtitles',
  initialAngle, initialSpeed = '1.0', initialSubtitleFilter = '', durationHint = 0, initialOutline, loadOutline,
  playerRef, onProgress, onPreference, onAsk, onDownload, notify,
}: Props) {
  const internal = useRef<HTMLVideoElement>(null);
  const main = playerRef || internal;
  const pip = useRef<HTMLVideoElement>(null);
  const timeRef = useRef(initialTime);
  const playing = useRef(false);
  const alive = useRef(true);
  const saving = useRef(new Set<string>());
  const container = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<Tab>(initialTab);
  const [time, setTime] = useState(initialTime);
  const [duration, setDuration] = useState(durationHint);
  const [angle, setAngle] = useState(initialAngle === 'teacher' && detail.streams.length > 1 ? 1 : 0);
  const [dual, setDual] = useState(initialAngle !== 'slide' && initialAngle !== 'teacher' && detail.streams.length > 1);
  const [speed, setSpeed] = useState(initialSpeed);
  const [following, setFollowing] = useState(true);
  const [filter, setFilter] = useState(initialSubtitleFilter);
  const [subtitlePage, setSubtitlePage] = useState(0);
  const [selected, setSelected] = useState<number[]>([]);
  const [attached, setAttached] = useState('');
  const [choices, setChoices] = useState(false);
  const [busy, setBusy] = useState(false);
  const [trackFailed,setTrackFailed]=useState(false);
  const [chatBusy, setChatBusy] = useState(false);
  const [lectureChat,setLectureChat]=useState<string>();
  const [savedChat,setSavedChat]=useState<string>();
  const reopenRef = useRef<(id: string) => void>();
  const [warning, setWarning] = useState('');
  const [outline, setOutline] = useState(initialOutline);
  const [outlineLoading, setOutlineLoading] = useState(false);
  const [outlineError, setOutlineError] = useState('');
  const clip = detail.streams[angle];
  const secondary: Stream | undefined = dual ? detail.streams.find((_, index) => index !== angle) : undefined;
  const mainSrc = useHls(clip?.url || '', main, setWarning);
  const pipSrc = useHls(secondary?.url || '', pip);
  const isOriginal = demo && detail.videoId.startsWith('ocw-');
  const ordered = useMemo(() => [...detail.subtitles].sort((a, b) => a.timeSec - b.timeSec), [detail.subtitles]);
  const slides = detail.slides;
  const matched = courses.find(course => course.id === courseId) || courses.find(course => course.name === courseName);
  const docCandidates = (matched?.files || []).filter(file => /\.(pdf|ppt|pptx|pptm)$/i.test(file.name) || (demo && file.id === 'lesson_'+detail.videoId.replace(/^ocw-/, '')));
  const doc = docCandidates.find(file => (file.docId || file.id) === attached);
  const resourceId = `${demo ? 'demo' : 'sjtu'}:${detail.videoId}`;
  const basePayload = useMemo<AiPayload>(() => ({ mode: 'materials', args: {
    resourceId, title, courseId: matched?.id || courseId, contextLabel: '录播伴看',
  } }), [resourceId, title, matched?.id, courseId]);
  const currentLine = subtitleAt(ordered, time);
  const resumeId = lectureChat || savedChat;
  useLayoutEffect(() => {
    reopenRef.current = id => onAsk(`录播 · ${title}`,
      {...basePayload, args: {...basePayload.args, conversationId: id}}, controls());
  });
  useEffect(() => {
    let revision = 0;
    const restore = () => {
      setSavedChat(undefined);
      const ticket = ++revision;
      void listConversations(scope).then(rows => {
        if (ticket === revision) setSavedChat(rows.find(row => row.source === sourceKey(basePayload) && row.messages.length)?.id);
      }).catch(() => {});
    };
    restore();
    window.addEventListener('canvas-conversation-owner-changed', restore);
    window.addEventListener('canvas-conversation-deleted', restore);
    return () => {
      revision++;
      window.removeEventListener('canvas-conversation-owner-changed', restore);
      window.removeEventListener('canvas-conversation-deleted', restore);
    };
  }, [scope, basePayload]);
  useEffect(() => {
    const name = 'canvas-resume-lecture-' + pane;
    const reopen = (event: Event) => {
      if (event.defaultPrevented || !resumeId || (event as CustomEvent<string>).detail !== resumeId) return;
      event.preventDefault();
      reopenRef.current?.(resumeId);
    };
    window.addEventListener(name, reopen);
    return () => window.removeEventListener(name, reopen);
  }, [pane, resumeId]);
  const lastTime = Math.max(0, ordered.at(-1)?.timeSec || 0, slides.at(-1)?.timeSec || 0);
  const timelineDuration = Math.max(duration, lastTime, 1);
  const searchIndex = useMemo(() => ordered.map((line, index) => ({
    line, index, text: line.text.toLocaleLowerCase(),
  })), [ordered]);
  const query = filter.trim().toLocaleLowerCase();
  const filtered = useMemo(() => query ? searchIndex.filter(item => item.text.includes(query)) : searchIndex,
    [searchIndex, query]);
  const visibleSubtitles = useMemo(() => filtered.slice(subtitlePage * SUBTITLE_PAGE, (subtitlePage + 1) * SUBTITLE_PAGE),
    [filtered, subtitlePage]);
  const latestSeek = useRef(seekTo);
  useLayoutEffect(() => { latestSeek.current = seekTo; });
  const seekLine = useCallback((seconds: number) => latestSeek.current(seconds), []);
  const toggleLine = useCallback((index: number, checked: boolean) => {
    setSelected(previous => checked ? [] : [...previous.slice(0, 1), index]);
  }, []);
  const subtitleRows = useMemo(() => {
    const start = Math.min(...selected), end = Math.max(...selected);
    return visibleSubtitles.map(({line, index}) => <SubtitleRow key={`${line.bgMs}:${index}`}
      line={line} index={index} checked={index >= start && index <= end}
      current={index === currentLine} toggle={toggleLine} seek={seekLine}/>);
  }, [visibleSubtitles, selected, currentLine, toggleLine, seekLine]);

  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);

  useEffect(() => {
    const read = () => {
      const job=sourceJob(scope,sourceKey(basePayload));
      setChatBusy(Boolean(job?.busy));
      setLectureChat(job?.row.id);
    };
    read();
    return subscribeChat(read);
  }, [scope, basePayload]);

  useEffect(() => {
    if (!following || tab !== 'subtitles' || query) return;
    const nextPage = Math.floor(Math.max(0, currentLine) / SUBTITLE_PAGE);
    if (nextPage !== subtitlePage) setSubtitlePage(nextPage);
    else {
      const row = container.current?.querySelector<HTMLElement>('[data-current="true"]');
      const scrolling = container.current;
      if (row && scrolling) {
        const box = row.getBoundingClientRect();
        const area = scrolling.getBoundingClientRect();
        if (box.top < area.top || box.bottom > area.bottom) {
          const delta = box.top - area.top - 24;
          if (scrolling.scrollBy && Math.abs(delta) < area.height * 1.5 && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
            scrolling.scrollBy({top: delta, behavior: 'smooth'});
          } else scrolling.scrollTop += delta;
        }
      }
    }
  }, [currentLine, subtitlePage, following, tab, query]);

  function updateTime(seconds: number) {
    if (!Number.isFinite(seconds)) return;
    timeRef.current = seconds;
    setTime(seconds);
    onProgress?.(Math.floor(seconds));
  }

  function play(node: HTMLVideoElement | null) {
    try { void node?.play()?.catch(() => {}); } catch { /* Media control may be unavailable before metadata. */ }
  }

  function seekTo(seconds: number, resume = true) {
    const next = Math.max(0, Math.min(timelineDuration, seconds));
    updateTime(next);
    for (const video of [main.current, pip.current]) {
      if (!video) continue;
      try { video.currentTime = next; } catch { /* Applied after metadata loads. */ }
      if (resume) play(video);
    }
  }

  const slideAt=(seconds:number)=>demo?[...slides].reverse().find(slide=>slide.timeSec<=seconds):nearestSlide(slides,seconds);
  function contextAt(seconds: number, lines = subtitleWindow(ordered, seconds), slide = slideAt(seconds)) {
    return {
      positionMs: Math.round(seconds * 1000), positionLabel: recordingTime(seconds), subtitleScope: 'nearby',
      subtitleLines: lines.map(line => ({ bg: line.bgMs, ed: line.edMs, res: line.text })),
      slideText: slide?.ocrText || '',
      docId: doc?.docId || doc?.id, lectureDocName: doc?.name || '',
    };
  }

  async function getImage(slide?: RecordingSlideItem, preferFrame = true) {
    const video = main.current;
    if (preferFrame && video) {
      try { return captureJpeg(video); } catch { /* The proxied slide may still be available. */ }
    }
    if (slide?.imageUrl) return captureImageUrl(slide.imageUrl);
    if (demo && slide?.ocrText) return captureTextJpeg(slide.ocrText);
    return undefined;
  }

  async function ask(kind: 'help' | 'frame' | 'slide' | 'selection' | 'concept',
                     item?: RecordingSlideItem, lines?: RecordingSubtitleItem[], term?: { text: string; seconds: number }) {
    if (busy || chatBusy) return;
    setBusy(true); setWarning('');
    const mediaTime = main.current?.currentTime;
    const seconds = item?.timeSec ?? term?.seconds ?? lines?.[0]?.timeSec ??
      (mediaTime !== undefined && (mediaTime > 0 || timeRef.current === 0) ? mediaTime : timeRef.current);
    const slide = item ?? slideAt(seconds);
    const transcript = lines ?? (item ? subtitleWindow(ordered, seconds, 60, 60, 0) : subtitleWindow(ordered, seconds));
    let screenshot: string | undefined;
    if (kind === 'help' || kind === 'frame' || kind === 'slide') {
      try { screenshot = await getImage(slide, kind !== 'slide'); }
      catch { /* A question can still use real available subtitle or OCR context. */ }
    }
    if (!alive.current) return;
    setBusy(false);
    if (!screenshot && kind === 'frame') { setWarning('当前帧和邻近切片都暂不可读，请播放后重试。'); return; }
    const at = recordingTime(seconds);
    const initialQuestion = kind === 'help' ? `我在 [${at}] 这段没听懂。请结合字幕${screenshot ? '和画面' : ''}${doc ? '、关联讲义' : ''}分步骤解释，指出例子、公式的适用条件和我可以从哪里重听。` :
      kind === 'frame' ? `请识读 [${at}] 的画面，解释其中的公式、图或文字，并结合这段字幕说明。` :
      kind === 'slide' ? `请对照 [${at}] 的 PPT 切片${screenshot ? '画面' : ' OCR'}和前后各一分钟的字幕，区分 PPT 写了什么、老师口头补充了什么。` :
      kind === 'concept' ? `请结合 [${at}] 的课堂内容解释「${term?.text}」，给一个例子和一个常见误区。` :
      `请解释我选中的 [${at}] 附近字幕，并给出可对应回听的时间点。`;
    if (!screenshot && (kind === 'help' || kind === 'slide')) setWarning('这次没有可读取的画面，将结合可用的字幕与 OCR 解释。');
    const request = { ...basePayload, args: { ...basePayload.args, ...contextAt(seconds, transcript, slide),
      ...(kind === 'selection' ? { subtitleScope: 'selected' } : {}),
      ...(screenshot ? { screenshot } : {}), initialQuestion,
    } };
    onAsk(`录播 · ${title}`, request, controls());
  }

  function controls():RecordingAssistantControls {
    return {
      isMounted: () => alive.current,
      resourceId,
      getTurnContext: () => contextAt(timeRef.current),
      onTime: href => {
        const params = new URLSearchParams(href.slice(1));
        const seconds = params.get('video') === resourceId && params.has('t') ? Number(params.get('t')) : timestampSeconds(href);
        if (!alive.current || seconds === null || !Number.isFinite(seconds) || seconds < 0) return false;
        seekTo(seconds);
        return true;
      },
      onSaveRecordingAnswer: (kind, entry) => saveRecording(kind, entry.answer,
        typeof entry.payload.args.positionMs === 'number' ? entry.payload.args.positionMs / 1000 : timeRef.current,
        entry.id, entry.question),
    };
  }

  async function saveRecording(kind: 'note' | 'mistake', text: string, seconds: number, key: string, question = '') {
    const id = `${scope}:${resourceId}:${key}:${kind}`;
    if (saving.current.has(id)) return;
    saving.current.add(id);
    try {
      const heading = `${title} · ${recordingTime(seconds)}`;
      if (kind === 'note') {
        await saveNote({
          id, scope, courseId: matched?.id || courseId, title: heading, body: text,
          recording: { id: detail.videoId, title, courseId: matched?.id || courseId, source: demo ? 'canvas' : 'videoSpace', materialsId: 0, raw: {} },
          positionMs: Math.round(seconds * 1000), updatedAt: Date.now(),
        });
      } else {
        await (demo ? addCourseMistake : cloudApi.createMistake)({
          course_id: matched?.id || courseId, course_name: courseName, title: heading,
          question: question.slice(0, 4500) || '课堂录播伴看重点',
          my_mistake: '留作复习时自测', correct_analysis: text.slice(0, 12_000), source: 'ai_chat',
        });
      }
      notify(kind === 'note' ? '已存入本课笔记' : '已收入本课错题');
    } catch (error) {
      saving.current.delete(id);
      notify(error instanceof Error ? error.message : '保存失败，请重试');
    }
  }

  async function generateOutline() {
    if (!loadOutline || outlineLoading) return;
    setOutlineLoading(true); setOutlineError('');
    try { const next = await loadOutline(); if (alive.current) setOutline(next); }
    catch (error) { if (alive.current) setOutlineError(error instanceof Error ? error.message : '生成导览失败'); }
    finally { if (alive.current) setOutlineLoading(false); }
  }

  function exportSubtitles() {
    const src = new Blob([`${courseName} · ${title}\n${sourceCredit ? sourceCredit+'\n' : ''}\n${ordered.map(line => `[${line.timeLabel}] ${line.text}`).join('\n')}`],
      { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(src);
    const link = document.createElement('a');
    link.href = url; link.download = `${title.slice(0, 60)}_课堂字幕.txt`; link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function syncMedia(video: HTMLVideoElement, mainVideo = false) {
    video.playbackRate = Number(speed);
    if (mainVideo && Number.isFinite(video.duration)) setDuration(video.duration);
    try { if (timeRef.current) video.currentTime = timeRef.current; } catch { /* Invalid seek until the stream loads. */ }
    if (playing.current) play(video);
  }

  const picked = useMemo(() => selected.length ? ordered.slice(Math.min(...selected), Math.max(...selected) + 1) : [], [ordered, selected]);
  const questionDisabled = busy || chatBusy;
  function selectTab(next: Tab) {
    setTab(next);
    onPreference?.('videoSection', next === 'outline' ? 'chapters' : next);
  }
  return <div className="recording-study-workspace">
    <section className="recording-study-player" data-tour="recording-ai-stage" aria-label="课堂播放区">
      <div className="recording-study-video">
        {clip ? <video key={clip.id} ref={main} src={mainSrc} poster={isOriginal ? slides[0]?.imageUrl : undefined} playsInline controls preload="metadata" aria-label="主机位视频"
          onLoadedMetadata={event => syncMedia(event.currentTarget, true)}
          onPlay={() => { playing.current = true; play(pip.current); }}
          onPause={() => { playing.current = false; try { pip.current?.pause(); } catch { /* no player */ } }}
          onTimeUpdate={event => {
            const seconds = event.currentTarget.currentTime;
            updateTime(seconds);
            if (pip.current && Math.abs(pip.current.currentTime - seconds) > 1.1) {
              try { pip.current.currentTime = seconds; } catch { /* separate stream can buffer */ }
            }
          }}>
            {subtitleTrack&&<track kind="subtitles" label="中英双语" srcLang="zh" src={subtitleTrack} onError={()=>setTrackFailed(true)} default/>}
          </video> : <div className="empty">本讲暂无可用视频流，可浏览字幕或 PPT。</div>}
        {secondary && <video key={secondary.id} ref={pip} src={pipSrc} playsInline muted preload="metadata"
          className="recording-study-pip" aria-label={secondary.label} onLoadedMetadata={event => syncMedia(event.currentTarget)}/>}
      </div>
      {(!subtitleTrack || trackFailed) && currentLine >= 0 && (!isOriginal || time*1000 < (ordered[currentLine].edMs ?? Infinity)) && <div className="recording-live-caption" aria-live="off"><small>{ordered[currentLine].timeLabel}</small>{ordered[currentLine].text}</div>}
      <div className="recording-study-timeline">
        <div className="recording-time-track">
          <TimelineScrubber lines={ordered} duration={timelineDuration} time={time} seek={seconds => seekTo(seconds, false)}/>
          {outline?.chapters.map(chapter => <button type="button" key={`${chapter.time_sec}:${chapter.title}`}
            className="recording-outline-marker" style={{ left: `${Math.min(99.5, Math.max(.5, chapter.time_sec / timelineDuration * 100))}%` }}
            aria-label={`${chapter.title} ${recordingTime(chapter.time_sec)}`} title={chapter.title} onClick={() => seekTo(chapter.time_sec)}/>)}
        </div>
        <span>{recordingTime(time)} / {recordingTime(timelineDuration)}</span>
      </div>
      <div className="recording-study-controls">
        {detail.streams.map((stream, index) => <button key={stream.id} className="text-button"
          aria-pressed={angle === index && !dual} onClick={() => { setWarning(''); setDual(false); setAngle(index); onPreference?.('angle', index === 1 ? 'teacher' : 'slide'); }}>{stream.label}</button>)}
        {detail.streams.length > 1 && <button className="text-button" aria-pressed={dual} onClick={() => { setDual(true); onPreference?.('angle', 'dual'); }}>{demo?'双画面':'双机位'}</button>}
        <label>倍速 <select aria-label="播放倍速" value={speed} onChange={e => {
          setSpeed(e.target.value);
          onPreference?.('speed', e.target.value);
          for (const v of [main.current, pip.current]) if (v) v.playbackRate = Number(e.target.value);
        }}>{['0.75', '1.0', '1.25', '1.5', '2.0'].map(n => <option key={n} value={n}>{Number(n)}×</option>)}</select></label>
      </div>
      <div className="recording-study-actions">
        {resumeId&&<button className="text-button" onClick={()=>reopenRef.current?.(resumeId)}>打开随课问答</button>}
        <button className="button primary compact" data-tour="recording-ask-ai-btn" disabled={questionDisabled} onClick={() => void ask('help')}><Sparkles size={16}/>这段没听懂</button>
        <button className="text-button" disabled={questionDisabled} onClick={() => void ask('frame')}><Camera size={16}/>截当前画面问砚思</button>
        <button className="text-button" aria-expanded={choices} onClick={() => setChoices(!choices)}><BookOpen size={16}/>关联本课讲义对照</button>
        {onDownload && <button className="text-button" onClick={onDownload}><Download size={15}/>下载录播</button>}
      </div>
      {choices && (docCandidates.length ? <label className="recording-study-handout">本课讲义 <select aria-label="关联本课讲义" value={attached} onChange={e => setAttached(e.target.value)}>
        <option value="">暂不关联</option>{docCandidates.map(file => <option key={file.id} value={file.docId || file.id}>{file.name}</option>)}
      </select></label> : <p className="notice">这门录播课暂无可关联的 PDF 或 PPT。</p>)}
      {!choices && doc && <p className="subtle">已关联 {doc.name}</p>}
      {busy && <p role="status" className="subtle">正在整理字幕与画面…</p>}
      {warning && <p role="status" className="notice amber">{warning}</p>}
    </section>
    <section className="recording-study-side" data-tour="recording-materials-panel" aria-label="录播资料">
      <div className="underlined-tabs" role="tablist" aria-label="录播伴学视图">
        {TABS.map(([id, label]) => <button role="tab" className={tab === id ? 'selected' : ''} key={id}
          aria-selected={tab === id} onClick={() => selectTab(id)}>{isOriginal && id === 'slides' ? '课堂抓帧' : label}</button>)}
      </div>
      {tab === 'subtitles' && <div className="recording-study-content" role="tabpanel" aria-label="同步字幕">
        <div className="recording-subtitle-controls">
          <input aria-label="搜索字幕" placeholder="搜索字幕" value={filter} onChange={e => {
            setFilter(e.target.value); setSubtitlePage(0); onPreference?.('subtitleQuery', e.target.value);
          }}/>
          <label><input type="checkbox" checked={following} onChange={e => setFollowing(e.target.checked)}/>自动跟随滚动</label>
          {subtitleTrack&&<a className="text-button" href={subtitleTrack} download={title+'_中英双语.vtt'}>下载双语 VTT</a>}
          {!!ordered.length && <button className="text-button" onClick={exportSubtitles}><Download size={15}/>导出本讲字幕</button>}
        </div>
        {picked.length > 0 && <div className="recording-study-actions">
          <button className="text-button" disabled={questionDisabled} onClick={() => void ask('selection', undefined, picked)}>就这段问砚思</button>
          <button className="text-button" onClick={() => void saveRecording('note', picked.map(line => `[${line.timeLabel}] ${line.text}`).join('\n'), picked[0].timeSec,
            `subtitle-${picked[0].bgMs}-${picked.at(-1)?.bgMs}`)}>标为重点笔记</button>
          <button className="text-button" onClick={() => setSelected([])}>取消选择</button>
        </div>}
        <div className="recording-subtitle-list" ref={container}
          onWheel={event => { if (event.deltaY && !event.ctrlKey && event.currentTarget.scrollHeight > event.currentTarget.clientHeight) setFollowing(false); }}
          onTouchMove={() => setFollowing(false)}>
          {!visibleSubtitles.length && <p className="subtle">没有匹配的字幕。</p>}
          {subtitleRows}
        </div>
        {filtered.length > SUBTITLE_PAGE && <div className="recording-study-actions">
          <button className="text-button" disabled={!subtitlePage} onClick={() => { setFollowing(false); setSubtitlePage(p => p - 1); }}>上一批字幕</button>
          <button className="text-button" disabled={(subtitlePage + 1) * SUBTITLE_PAGE >= filtered.length}
            onClick={() => { setFollowing(false); setSubtitlePage(p => p + 1); }}>下一批字幕</button>
        </div>}
      </div>}
      {tab === 'slides' && <div className="recording-study-content slide-snippet-list" role="tabpanel" aria-label={isOriginal ? '课堂抓帧' : '课堂 PPT 切片'}>
        {!slides.length && <p className="subtle">本讲暂无 PPT 切片。</p>}
        {slides.map(slide => <article className="slide-snippet" key={slide.id}>
          <header><strong>第 {slide.index} 张</strong> <button type="button" className="time-link" onClick={() => seekTo(slide.timeSec)} aria-label={`跳转播放 ${slide.timeLabel}`}>{slide.timeLabel}</button></header>
          {slide.imageUrl && <img className="recording-study-slide-image" src={slide.imageUrl} alt={isOriginal ? slide.ocrText : `第 ${slide.index} 张 PPT 切片`} loading="lazy"/>}
          {slide.ocrText && <p>{slide.ocrText}</p>}
          <button className="text-button" disabled={questionDisabled} onClick={() => void ask('slide', slide)}><Sparkles size={14}/>看这张图问砚思</button>
        </article>)}
      </div>}
      {tab === 'outline' && <div className="recording-study-content" role="tabpanel" aria-label="本讲导览">
        {!outline && <button className="button primary compact" disabled={!loadOutline || outlineLoading} onClick={() => void generateOutline()}>
          {outlineLoading ? <LoaderCircle size={16} className="spin"/> : <Sparkles size={16}/>}
          {outlineLoading ? '正在根据字幕与切片生成…' : '生成本讲导览'}
        </button>}
        {outlineError && <p role="alert" className="notice amber">{outlineError}</p>}
        {outline && <>
          <h3>章节时间轴</h3>
          {outline.chapters.map(entry => <article className="recording-outline-item" key={`${entry.time_sec}:${entry.title}`}>
            <button className="time-link" onClick={() => seekTo(entry.time_sec)}><Play size={12}/>{recordingTime(entry.time_sec)} {entry.title}</button>
            {entry.summary && <p>{entry.summary}</p>}
          </article>)}
          {!isOriginal && <h3>口头重点</h3>}
          {!isOriginal && outline.spoken_highlights.length === 0 && <p className="subtle">暂无可用字幕和 PPT 核对出的口头补充。</p>}
          {outline.spoken_highlights.map(entry => <article className="recording-outline-item" key={`${entry.time_sec}:${entry.title}`}>
            <button className="time-link" onClick={() => seekTo(entry.time_sec)}>{recordingTime(entry.time_sec)} {entry.title}</button>
            <p>{entry.summary}</p><blockquote>{entry.evidence}</blockquote>
          </article>)}
          {outline.key_concepts.length>0 && <h3>核心词条</h3>}
          {outline.key_concepts.map(entry => <button className="text-button" key={`${entry.time_sec}:${entry.term}`} title={entry.description}
            disabled={questionDisabled} onClick={() => void ask('concept', undefined, undefined, { text: entry.term, seconds: entry.time_sec })}>{entry.term}</button>)}
        </>}
      </div>}
    </section>
  </div>;
}
