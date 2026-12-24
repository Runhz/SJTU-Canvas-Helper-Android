import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { cloudApi, type RecordingVideoDetail } from './cloudApi';
import { RealWebRecordingsPanel } from './RealWebRecordingsPanel';
import { captureImageUrl, captureJpeg } from '../visualCapture';
import { subtitleWindow, recordingTime } from '../recordingContext';
import type { OpenRecordingAssistant } from '../RecordingStudyWorkspace';

const receive = vi.fn<OpenRecordingAssistant>();
vi.mock('./cloudStore', async original => ({
  ...await original<typeof import('./cloudStore')>(),
  useCloudStore: () => ({ authStatus: { services: { jaccount: true } } }),
}));
vi.mock('../visualCapture', () => ({ captureImageUrl: vi.fn(), captureJpeg: vi.fn(), captureTextJpeg: vi.fn() }));

const recording: RecordingVideoDetail = {
  source: 'video_space', videoId: 'vid-35',
  streams: [{ id: 'slides', label: '课件机位', url: '/media/lecture.mp4' }, { id: 'teacher', label: '教师机位', url: '/media/teacher.mp4' }],
  subtitles: Array.from({ length: 241 }, (_, index) => ({
    timeSec: index * 10, bgMs: index * 10_000, edMs: index * 10_000 + 4000,
    timeLabel: recordingTime(index * 10), text: index === 0 ? '片头哨兵' : `第 ${index * 10} 秒课堂原句`,
  })),
  slides: [
    { id: 'old', index: 1, timeSec: 12, timeLabel: '00:12', imageUrl: '/api/v1/recordings/proxy/asset?url=old', ocrText: '片头 PPT' },
    { id: 'cut35', index: 2, timeSec: 2101, timeLabel: '35:01', imageUrl: '/api/v1/recordings/proxy/asset?url=35', ocrText: '该页 RC 电路' },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  vi.spyOn(cloudApi, 'listRecordingCourses').mockResolvedValue({
    ok: true, courses: [{ teclId: 'tec-1', name: '自动控制', code: 'AC', teacher: '', term: '', canvasCourseId: 'course-3', source: 'video_space' }],
  });
  vi.spyOn(cloudApi, 'listRecordingVideos').mockResolvedValue({ ok: true, teclId: 'tec-1', lectures: [{
    id: 'vid-35', courseName: '自动控制', title: '一阶系统阶跃响应', week: '', date: '', classroom: '', teacher: '', available: true, source: 'video_space',
  }] });
  vi.spyOn(cloudApi, 'getRecordingDetail').mockResolvedValue(recording);
  vi.mocked(captureJpeg).mockImplementation(() => { throw new DOMException('cross-origin video', 'SecurityError'); });
  vi.mocked(captureImageUrl).mockResolvedValue('data:image/jpeg;base64,Y2hhcnQ=');
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

async function openLecture() {
  const view = render(<RealWebRecordingsPanel scope="student-35" onOpenLogin={vi.fn()} onAsk={receive} notify={vi.fn()} canvasCourses={[{
    id: 'course-3', name: '自动控制', code: 'AC', teacher: '', color: 'blue', glyph: '',
    files: [{ id: 'pdf-1', docId: 'canvas_pdf-1', name: '一阶系统讲义.pdf', kind: 'PDF', size: '100 KB', updated: '' }],
  }]}/>);
  fireEvent.click(await screen.findByRole('button', { name: /AC.*自动控制/ }));
  fireEvent.click(await screen.findByRole('button', { name: /一阶系统阶跃响应/ }));
  await screen.findByRole('tab', { name: '同步字幕' });
  return view.container.querySelector('video[aria-label="主机位视频"]') as HTMLVideoElement;
}

it('uses the real 35-minute playback position, captures the nearest proxied cut and includes the linked handout', async () => {
  const player = await openLecture();
  expect(player).toBeTruthy();
  expect(receive).not.toHaveBeenCalled();
  player.currentTime = 2100;
  fireEvent.timeUpdate(player);
  fireEvent.click(screen.getByRole('button', { name: '关联本课讲义对照' }));
  fireEvent.change(screen.getByLabelText('关联本课讲义'), { target: { value: 'canvas_pdf-1' } });
  fireEvent.click(screen.getByRole('button', { name: '这段没听懂' }));
  await waitFor(() => expect(receive).toHaveBeenCalledExactlyOnceWith('录播 · 一阶系统阶跃响应', expect.objectContaining({
    args: expect.objectContaining({ resourceId: 'sjtu:vid-35', positionMs: 2100000,
      screenshot: 'data:image/jpeg;base64,Y2hhcnQ=', docId: 'canvas_pdf-1', slideText: '该页 RC 电路',
    }),
  }), expect.objectContaining({ resourceId: 'sjtu:vid-35' })));
  const args = receive.mock.lastCall![1].args as { subtitleLines: { bg: number; res: string }[]; initialQuestion: string };
  expect(args.subtitleLines.map((line: { bg: number }) => line.bg)).toEqual(Array.from({ length: 17 }, (_, i) => (1980 + i * 10) * 1000));
  expect(args.subtitleLines.some((line: { res: string }) => line.res === '片头哨兵')).toBe(false);
  expect(captureImageUrl).toHaveBeenCalledWith('/api/v1/recordings/proxy/asset?url=35');
  expect(args.initialQuestion).toContain('[35:00]');
  expect(screen.getByRole('tab', { name: '同步字幕' }).getAttribute('aria-selected')).toBe('true');
  expect(screen.getByLabelText('主机位视频')).toBe(player);
  expect(captureImageUrl).toHaveBeenCalledTimes(1);
});

it('seeks and resumes the video when bracketed and bare times in the AI answer are clicked', async () => {
  const player = await openLecture();
  fireEvent.click(screen.getByRole('button', { name: '截当前画面问砚思' }));
  await waitFor(() => expect(receive).toHaveBeenCalledTimes(1));
  const [, payload, controls] = receive.mock.lastCall!;
  expect(payload.args).toMatchObject({
    screenshot: 'data:image/jpeg;base64,Y2hhcnQ=',
    initialQuestion: expect.stringContaining('请识读 [00:00]'),
  });
  expect(controls.onTime('#video=35:12')).toBe(true);
  expect(player.currentTime).toBe(2112);
  expect(controls.onTime('36:04')).toBe(true);
  expect(player.currentTime).toBe(2164);
  expect(vi.mocked(player.play).mock.contexts.filter(context => context === player)).toHaveLength(2);
});

it('expands sparse subtitles on both sides and renders outline markers from the service', async () => {
  const sparse = recording.subtitles.filter((_, i) => i % 10 === 0);
  const nearby = subtitleWindow(sparse, 1800);
  expect(nearby).toHaveLength(15);
  expect(nearby.some(line => line.timeSec > 1845)).toBe(true);
  expect(nearby.some(line => line.timeSec < 1680)).toBe(true);
  vi.spyOn(cloudApi, 'getRecordingOutline').mockResolvedValue({ video_id: 'vid-35',
    chapters: [{ time_sec: 2100, title: '时间常数', summary: '公式推导' }],
    spoken_highlights: [], key_concepts: [],
  });
  const player = await openLecture();
  fireEvent.click(screen.getByRole('tab', { name: '本讲导览' }));
  fireEvent.click(screen.getByRole('button', { name: '生成本讲导览' }));
  fireEvent.click(await screen.findByRole('button', { name: '时间常数 35:00' }));
  expect(player.currentTime).toBe(2100);
});

it('keeps the manual subtitle page until follow resumes, then seeks in the current page', async () => {
  const player = await openLecture();
  const list = document.querySelector('.recording-subtitle-list')!;
  Object.defineProperties(list, {scrollHeight: {value: 5000}, clientHeight: {value: 400}});
  fireEvent.wheel(list, {deltaY: 100});
  player.currentTime = 2100;
  fireEvent.timeUpdate(player);
  expect(screen.getByText('片头哨兵')).toBeTruthy();
  fireEvent.click(screen.getByLabelText('自动跟随滚动'));
  expect(screen.queryByText('片头哨兵')).toBeNull();
  fireEvent.click(screen.getByText('35:10'));
  expect(player.currentTime).toBe(2110);
  expect(list.querySelector('[data-current="true"]')?.textContent).toContain('2110');
});

it('previews a timed sentence without seeking and hides it in the silence after it',async()=>{
  const player = await openLecture();
  const slider = screen.getByRole('slider',{name:'播放进度'});
  const duration = Number(slider.getAttribute('max'));
  vi.spyOn(slider,'getBoundingClientRect').mockReturnValue({left:0,width:duration} as DOMRect);
  const move = (clientX:number) => fireEvent(slider,new MouseEvent('pointermove',{bubbles:true,clientX}));
  move(2101);
  expect(document.querySelector('.recording-preview')?.textContent).toContain('第 2100 秒课堂原句');
  move(2108);
  expect(document.querySelector('.recording-preview')?.textContent).not.toContain('课堂原句');
  expect(player.currentTime).toBe(0);
  fireEvent.pointerLeave(slider);
  expect(document.querySelector('.recording-preview')).toBeNull();
});

it('reattaches a saved lecture after refresh without sending a new question',async()=>{
  const {newConversation,saveConversation}=await import('../chatHistory');
  const row=newConversation('student-35','录播',{mode:'materials',args:{resourceId:'sjtu:vid-35'}});
  await saveConversation({...row,messages:[{role:'user',content:'之前的问题'}]});
  const player=await openLecture();
  await screen.findByRole('button',{name:'打开随课问答'});
  const event=new CustomEvent('canvas-resume-lecture-left',{detail:row.id,cancelable:true});
  window.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
  expect(receive).toHaveBeenCalledOnce();
  const payload=receive.mock.calls[0][1];
  expect(payload.args.conversationId).toBe(row.id);
  expect(payload.args.initialQuestion).toBeUndefined();
  expect(screen.getByLabelText('主机位视频')).toBe(player);
});
