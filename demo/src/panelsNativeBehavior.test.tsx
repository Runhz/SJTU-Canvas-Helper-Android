import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';

const runtimeMocks = vi.hoisted(() => ({
  savedSettings: vi.fn(),
  saveSettings: vi.fn().mockResolvedValue(undefined),
  restoreSession: vi.fn().mockResolvedValue(undefined),
  clearSession: vi.fn().mockResolvedValue(undefined),
  configure: vi.fn(),
  native: vi.fn().mockResolvedValue({ tasks: [] }),
  api: vi.fn().mockResolvedValue([]),
  modelList: vi.fn().mockResolvedValue([]),
  modelCapabilities: vi.fn().mockResolvedValue({}),
  testModel: vi.fn().mockResolvedValue('ok'),
  loadFiles: vi.fn().mockResolvedValue([]),
  loadRecordings: vi.fn().mockResolvedValue([]),
}));

vi.mock('./runtime', () => ({
  NATIVE: true,
  native: runtimeMocks.native,
  api: runtimeMocks.api,
  savedSettings: runtimeMocks.savedSettings,
  saveSettings: runtimeMocks.saveSettings,
  restoreSession: runtimeMocks.restoreSession,
  clearSession: runtimeMocks.clearSession,
  configure: runtimeMocks.configure,
  modelList: runtimeMocks.modelList,
  modelCapabilities: runtimeMocks.modelCapabilities,
  testModel: runtimeMocks.testModel,
  loadFiles: runtimeMocks.loadFiles,
  loadRecordings: runtimeMocks.loadRecordings,
  settleAll: (items: Promise<unknown>[]) => Promise.all(items.map(p => p.then(value => ({ status: 'fulfilled', value }), reason => ({ status: 'rejected', reason })))),
  mapCourse: (v: Course) => v,
  mapAssignment: (id: string, v: unknown) => v,
  refreshReminders: vi.fn().mockResolvedValue(undefined),
  rememberCourseScopes: vi.fn(),
  normalizeCanvasToken: (v: string) => v,
}));
vi.mock('./DeferredAnswer', () => ({ RichAnswer: ({ text }: { text: string }) => <div>{text}</div> }));
vi.mock('./ModelCapabilityHint', () => ({ ModelCapabilityHint: () => null }));
vi.mock('./EffortControl', () => ({ EffortControl: () => null }));
vi.mock('./QrLogin', () => ({ QrLogin: () => <div>QR 视图</div> }));
vi.mock('./LectureQuestions', () => ({ LectureQuestions: () => null }));

import { useLiveCanvas } from './useLiveCanvas';
import { dispatchAppBack } from './backStack';
import { AccountPanel, NativeDownloadList } from './NativePanels';
import { UpcomingSchedule } from './UpcomingSchedule';
import { runThemeChange } from './Theme';
import type { Course } from './domain';

const canvasAccount = { accountId: 'remote-1', identityId: '11', token: 'tok', cookie: 'ck', modelKey: 'k', modelUrl: 'https://api.test/v1', modelName: 'm', displayName: '远程账号' };
const course: Course = { id: '1', name: '课程一', code: 'CS1', teacher: '', color: 'blue', glyph: 'network', files: [] };

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  document.documentElement.className = 'yansi-native';
  document.body.className = 'yansi-native-app';
  runtimeMocks.savedSettings.mockResolvedValue({ currentId: canvasAccount.accountId, accounts: [canvasAccount] });
  runtimeMocks.restoreSession.mockResolvedValue(undefined);
  runtimeMocks.clearSession.mockResolvedValue(undefined);
  runtimeMocks.saveSettings.mockResolvedValue(undefined);
  runtimeMocks.native.mockResolvedValue({ tasks: [] });
  runtimeMocks.api.mockResolvedValue([]);
});
afterEach(() => { cleanup(); });

describe('useLiveCanvas 原生账号切换与后台刷新', () => {
  it('logout 不触发 location.reload 并自动激活 @local', async () => {
    const { result } = renderHook(() => useLiveCanvas());
    await waitFor(() => expect(result.current.account?.accountId).toBe('remote-1'));
    await act(async () => { await result.current.logout(); });
    expect(result.current.account?.accountId).toBe('@local');
    expect(result.current.account?.displayName).toBe('本机个人空间');
    expect(result.current.saved.currentId).toBe('@local');
    expect(runtimeMocks.saveSettings).toHaveBeenLastCalledWith(expect.objectContaining({ currentId: '@local' }));
  });

  it('switchToLocal 复用已存在的本地账号并保存 currentId', async () => {
    const local = { accountId: '@local', identityId: 'local', token: '', cookie: '', modelKey: 'lm', modelUrl: 'https://local/v1', modelName: 'local-model', displayName: '本机' };
    runtimeMocks.savedSettings.mockResolvedValue({ currentId: 'remote-1', accounts: [canvasAccount, local] });
    const { result } = renderHook(() => useLiveCanvas());
    await waitFor(() => expect(result.current.account?.accountId).toBe('remote-1'));
    await act(async () => { await result.current.switchToLocal(); });
    expect(result.current.account?.modelName).toBe('local-model');
    expect(result.current.saved.currentId).toBe('@local');
  });

  it('videos 与 files 在有缓存时后台刷新不置全局 busy / fileLoading', async () => {
    const files = [{ id: 'f1', name: '讲义.pdf', size: '1MB', kind: 'PDF', updated: '' }];
    runtimeMocks.api.mockImplementation(async (action: string) => action === 'courses' ? [course] : []);
    runtimeMocks.loadFiles.mockResolvedValue(files);
    runtimeMocks.loadRecordings.mockResolvedValue([{ id: 'r1', courseId: '1', title: '录像', source: 'canvas' }]);
    const { result } = renderHook(() => useLiveCanvas());
    await waitFor(() => expect(result.current.courses.length).toBeGreaterThan(0));
    await act(async () => { await result.current.files(course, true); });
    let resolveFiles!: (value: typeof files) => void;
    runtimeMocks.loadFiles.mockReturnValueOnce(new Promise(res => { resolveFiles = res; }));
    let pendingFiles!: Promise<unknown>;
    act(() => { pendingFiles = result.current.files({ ...course, files }, true); });
    expect(result.current.courses[0].fileLoading).toBeFalsy();
    resolveFiles(files);
    await act(async () => { await pendingFiles; });

    await act(async () => { await result.current.videos(course, true); });
    let resolveVideos!: (value: unknown[]) => void;
    runtimeMocks.loadRecordings.mockReturnValueOnce(new Promise(res => { resolveVideos = res; }));
    let pendingVideos!: Promise<unknown>;
    act(() => { pendingVideos = result.current.videos(course, true); });
    expect(result.current.busy).toBe(false);
    expect(result.current.recordingsBusy).toBe(true);
    resolveVideos([]);
    await act(async () => { await pendingVideos; });
    expect(result.current.recordingsBusy).toBe(false);
  });
});

describe('NativePanels 原生交互细节', () => {
  it('AccountPanel 扫码子视图硬件返回只关闭扫码层，切回本机调用 switchToLocal', async () => {
    const switchToLocal = vi.fn().mockResolvedValue(undefined);
    const live = {
      account: canvasAccount, saved: { currentId: 'remote-1', accounts: [canvasAccount] },
      refreshExtraStatus: vi.fn().mockResolvedValue({ jaccount: true }), connect: vi.fn(), login: vi.fn(),
      acceptCookie: vi.fn(), switchToLocal, progress: null,
    } as never;
    render(<AccountPanel live={live} onDone={() => {}} notify={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: /切回本机个人空间/ }));
    await waitFor(() => expect(switchToLocal).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: '扫码认证' }));
    expect(screen.getByText('QR 视图')).toBeTruthy();
    let handled = false;
    act(() => { handled = dispatchAppBack(); });
    expect(handled).toBe(true);
    expect(screen.queryByText('QR 视图')).toBeNull();
    expect(screen.getByRole('button', { name: '扫码认证' })).toBeTruthy();
  });

  it('重试转存使用原地二次确认，不调用 window.confirm', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm');
    render(<NativeDownloadList notify={() => {}} tasks={[{ id: '7', courseId: '1', name: 'a.pdf', resourceId: '1', path: 'public:a.pdf', progress: 0, status: 'failed', reason: -700 }]} />);
    fireEvent.click(screen.getByRole('button', { name: '重试转存 a.pdf' }));
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(runtimeMocks.native).not.toHaveBeenCalledWith('retryTransfer', expect.anything());
    fireEvent.click(screen.getByRole('button', { name: '确认重试 a.pdf' }));
    expect(runtimeMocks.native).toHaveBeenCalledWith('retryTransfer', expect.objectContaining({ id: '7' }));
  });

  it('UpcomingSchedule 在通知权限明确拒绝时回滚开关并提示', async () => {
    runtimeMocks.native.mockImplementation(async (method: string) => {
      if (method === 'requestNotifications') return { granted: false };
      if (method === 'loadSettings') return {};
      return {};
    });
    render(<UpcomingSchedule account={canvasAccount as never} courses={[]} />);
    const toggle = screen.getByRole('button', { name: /开启日程提醒/ });
    fireEvent.click(toggle);
    await waitFor(() => expect(screen.getByText('通知权限未开启，请在系统设置中允许通知')).toBeTruthy());
    expect(screen.getByRole('button', { name: /开启日程提醒/ }).getAttribute('aria-pressed')).toBe('false');
  });

  it('runThemeChange 同步更新主题属性并在原生端调用 setAppearance', () => {
    runtimeMocks.native.mockClear();
    runThemeChange('dark', null);
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(runtimeMocks.native).toHaveBeenCalledWith('setAppearance', { dark: true });
  });
});
