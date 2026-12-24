import {act,cleanup,fireEvent,render,screen} from '@testing-library/react';
import {afterEach, expect, it, vi} from 'vitest';
import type {Assignment} from './domain';
import {byCourse, nextWorkspaceTick} from './workspaceTiming';
import {FocusIncenseWidget} from './SidebarWidgets';
import {cloudApi, type AuthStatusResponse, type DotHandoff} from './cloud/cloudApi';
import {getCloudState, requestForgeSection, takeForgeSection, refreshDotStatus, refreshDotHandoffs, refreshForgeTasks, refreshAuthStatus,
  subscribeCloudStore} from './cloud/cloudStore';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  sessionStorage.clear();
});

it('wakes at the next minute, reminder or deadline, including timestamps with seconds', () => {
  const due = {submission:'unsubmitted',dueAt:127_000} as Assignment;
  expect(nextWorkspaceTick(0,[],[])).toBe(60_000);
  expect(nextWorkspaceTick(59_000,[due],[])).toBe(1000);
  expect(nextWorkspaceTick(60_000,[due],[])).toBe(7000);
  expect(nextWorkspaceTick(60_000,[due],[65_000])).toBe(2000);
  expect(nextWorkspaceTick(126_500,[due],[])).toBe(500);
  expect(nextWorkspaceTick(60_000,[{...due,submission:'submitted'}],[])).toBe(60_000);
});

it('indexes files once without changing course order or merging duplicate names', () => {
  const sample = Array.from({length:5000}, (_,id) => ({id, name:'讲义',courseId:String(id%50)}));
  const grouped = byCourse(sample);
  expect(grouped.size).toBe(50);
  for (const [id,rows] of grouped) expect(rows).toEqual(sample.filter(row=>row.courseId===id));
});

it('resumes a real-time focus countdown after the browser suspended timers', () => {
  vi.useFakeTimers();
  render(<FocusIncenseWidget/>);
  fireEvent.click(screen.getByRole('button',{name:'开始专注钟'}));
  const end = JSON.parse(sessionStorage.getItem('yansi-focus-timer-v1')!).endAt;
  vi.setSystemTime(end-7000);
  act(()=>document.dispatchEvent(new Event('visibilitychange')));
  expect(screen.getByText('00:07')).toBeTruthy();
  vi.setSystemTime(end+2000);
  act(()=>document.dispatchEvent(new Event('visibilitychange')));
  expect(screen.getByRole('button',{name:'开始专注钟'})).toBeTruthy();
  expect(sessionStorage.getItem('yansi-focus-timer-v1')).toBeNull();
});

it('shares parallel polls and does not notify subscribers for unchanged handoffs',async()=>{
  const request = vi.spyOn(cloudApi,'listDotHandoffs').mockResolvedValue({handoffs:[],unread_count:0});
  const listener = vi.fn();
  const unsubscribe = subscribeCloudStore(listener);
  try {
    await Promise.all([refreshDotHandoffs(), refreshDotHandoffs(), refreshDotHandoffs()]);
    expect(request).toHaveBeenCalledOnce();
    expect(listener).not.toHaveBeenCalled();
  } finally {unsubscribe();}
});

it('coalesces concurrent task and reminder reads and retries after a failure',async()=>{
  const tasks = vi.spyOn(cloudApi,'getForgeTasks').mockResolvedValue({tasks:[]});
  const reminders = vi.spyOn(cloudApi,'getDotStatus').mockRejectedValue(new Error('offline'));
  await Promise.all(Array.from({length: 8}, () => Promise.all([refreshForgeTasks(),refreshDotStatus()])));
  expect(tasks).toHaveBeenCalledTimes(1);
  expect(reminders).toHaveBeenCalledTimes(1);
  await Promise.all([refreshForgeTasks(),refreshDotStatus()]);
  expect(tasks).toHaveBeenCalledTimes(2);
  expect(reminders).toHaveBeenCalledTimes(2);
});

it('keeps the latest task until the lazy workspace mounts, consuming it only once',()=>{
  requestForgeSection('earlier');
  requestForgeSection('target');
  expect(takeForgeSection()).toEqual({taskId:'target'});
  expect(takeForgeSection()).toBeUndefined();
});

it('discards delayed handoffs and tasks from a previous account',async()=>{
  let release!: () => void;
  const pending = new Promise<void>(resolve=>{release=resolve;});
  vi.spyOn(cloudApi,'listDotHandoffs').mockImplementation(async()=>{
    await pending;
    return {handoffs:[{id:'old'} as DotHandoff],unread_count:1};
  });
  vi.spyOn(cloudApi,'getForgeTasks').mockImplementationOnce(async()=>{
    await pending;
    return {tasks:[{id:'old'} as never]};
  }).mockResolvedValue({tasks:[]});
  vi.spyOn(cloudApi,'getAuthStatus').mockResolvedValue({account:{tenant_id:'second'}} as AuthStatusResponse);
  vi.spyOn(cloudApi,'getDotStatus').mockRejectedValue(new Error('offline'));
  vi.spyOn(cloudApi,'getDotBriefings').mockRejectedValue(new Error('offline'));
  vi.spyOn(cloudApi,'getCanvasStatus').mockRejectedValue(new Error('offline'));
  const before = Promise.all([refreshDotHandoffs(),refreshForgeTasks()]);
  requestForgeSection('old');
  await refreshAuthStatus();
  expect(takeForgeSection()).toBeUndefined();
  release();
  await before;
  expect(getCloudState().dotHandoffs).toEqual([]);
  expect(getCloudState().forgeTasks).toEqual([]);
});
