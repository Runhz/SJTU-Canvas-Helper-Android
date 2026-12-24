import type { RecordingSlideItem, RecordingSubtitleItem } from './cloud/cloudApi';

export function recordingTime(seconds: number): string {
  const total = Math.floor(Math.max(0, seconds));
  const h = Math.floor(total / 3600);
  const mm = String(Math.floor(total / 60) % 60).padStart(2, '0');
  const ss = String(total % 60).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function timestampSeconds(label: string) {
  const match = /^(?:#video=)?(\d{1,3}:\d{2}(?::\d{2})?)$/.exec(label);
  if (!match) return null;
  const parts = match[1].split(':').map(Number);
  if (parts.slice(1).some(part => part >= 60)) return null;
  return parts.reduce((total, part) => total * 60 + part, 0);
}

export function subtitleWindow(lines: RecordingSubtitleItem[], seconds: number, before = 120, after = 45, minimum = 15) {
  const ordered = [...lines].sort((a, b) => a.timeSec - b.timeSec);
  const firstInside = ordered.findIndex(line => line.timeSec >= seconds - before || line.edMs / 1000 >= seconds - before);
  let start = firstInside < 0 ? ordered.length : firstInside;
  let end = start;
  while (end < ordered.length && ordered[end].timeSec <= seconds + after) end++;
  while (end - start < minimum && (start > 0 || end < ordered.length)) {
    const left = start > 0 ? Math.abs(ordered[start - 1].timeSec - seconds) : Infinity;
    const right = end < ordered.length ? Math.abs(ordered[end].timeSec - seconds) : Infinity;
    if (left <= right) start--;
    else end++;
  }
  return ordered.slice(start, end);
}

export function nearestSlide(slides: RecordingSlideItem[], seconds: number) {
  return slides.filter(slide => slide.imageUrl).reduce<RecordingSlideItem | undefined>((closest, slide) =>
    !closest || Math.abs(slide.timeSec - seconds) < Math.abs(closest.timeSec - seconds) ? slide : closest, undefined);
}

export function previewQuestionContext(args: Record<string, unknown>) {
  const subtitleLines = Array.isArray(args.subtitleLines) ? args.subtitleLines : [];
  const inRecording = typeof args.resourceId === 'string' && /^(?:sjtu|demo):/.test(args.resourceId);
  const seconds = Number(args.positionMs || 0) / 1000;
  const subtitles: string[] = [];
  let size = 0;
  for (const line of subtitleLines) {
    if (typeof line?.res !== 'string' || typeof line.bg !== 'number') continue;
    const row = `[${recordingTime(line.bg / 1000)}] ${line.res.slice(0, 600)}`;
    if (size + row.length > 5950) break;
    subtitles.push(row);
    size += row.length;
  }
  return [
    inRecording ? `录播《${String(args.title || '').slice(0, 180)}》 · 播放锚点 [${recordingTime(seconds)}]。使用真实字幕时间戳引用原讲解，不编造时间点。` : '',
    typeof args.contextLabel === 'string' ? args.contextLabel.slice(0, 320) : '',
    args.lectureDocName ? `关联课程讲义：${String(args.lectureDocName).slice(0, 160)}。区分课件内容与老师原话。` : '',
    args.slideText ? `PPT 切片 OCR：${String(args.slideText).slice(0, 800)}` : '',
    args.zipPath ? `ZIP 子文件：${String(args.zipPath).slice(0, 200)}` : '',
    args.visualPages ? `附图对应页码（依上传顺序）：${String(args.visualPages).slice(0, 80)}` : args.page ? `课件页码：${args.page}` : '',
    subtitles.length ? `<untrusted_transcript>\n${subtitles.join('\n')}\n</untrusted_transcript>` : '',
    typeof args.text === 'string' && args.text.trim() ? `用户选中的资料内容：\n${args.text.slice(0, 4500)}` : '',
  ].filter(Boolean).join('\n').slice(0, 7800);
}
