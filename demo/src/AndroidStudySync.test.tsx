import {afterEach,beforeEach,describe,expect,it,vi} from 'vitest';
import {act,cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {invoke} from '@tauri-apps/api/core';

vi.mock('@tauri-apps/api/core',()=>({invoke:vi.fn()}));
vi.mock('./runtime',()=>({NATIVE:true,native:vi.fn()}));
vi.mock('./androidStudySyncCore',()=>({syncAndroidStudy:vi.fn(async()=>({changed:0,conflicts:0,skipped:0,published:false})),resetStudySyncCloud:vi.fn(async()=>({cleared:1}))}));

import * as runtime from './runtime';
import AndroidStudySync,{useAndroidStudySyncSession} from './AndroidStudySync';
import {resetStudySyncCloud,syncAndroidStudy} from './androidStudySyncCore';
import type {AccountConfig} from './runtime';

const account:AccountConfig={
  accountId:'student-1',
  identityId:'12345',
  token:'tok',
  cookie:'',
  modelKey:'',
  modelUrl:'',
  modelName:'',
};

function Harness(){
  useAndroidStudySyncSession(account);
  return <AndroidStudySync account={account}/>;
}

const VALID_CODE=`AS1-${'a'.repeat(64)}`;

describe('Android same-account study sync persistence and auto-join',()=>{
  beforeEach(()=>{
    vi.clearAllMocks();
    vi.mocked(runtime.native).mockImplementation(async method=>{
      if(method==='deviceInfo')return {android:36};
      if(method==='loadSyncConfig')return {mode:'unset',enabled:false,code:''};
      return {};
    });
    vi.mocked(invoke).mockResolvedValue(null);
  });
  afterEach(cleanup);

  it('auto-resumes enabled account sync from Android Keystore on startup without re-entering codes',async()=>{
    vi.mocked(runtime.native).mockImplementation(async method=>{
      if(method==='deviceInfo')return {android:36};
      if(method==='loadSyncConfig')return {mode:'account',enabled:true,code:VALID_CODE};
      return {};
    });
    render(<Harness/>);
    await waitFor(()=>{
      expect((screen.getByRole('switch',{name:'同账号自动同步'}) as HTMLInputElement).checked).toBe(true);
    });
    expect(invoke).not.toHaveBeenCalledWith('android_study_sync_key',expect.objectContaining({code:expect.any(String)}));
  });

  it('auto-joins same-account sync on a second device when Canvas already has a sync key',async()=>{
    vi.mocked(invoke).mockImplementation(async cmd=>cmd==='android_study_sync_key'?VALID_CODE:{});
    render(<Harness/>);
    await waitFor(()=>{
      expect(runtime.native).toHaveBeenCalledWith('saveSyncConfig',expect.objectContaining({mode:'account',enabled:true,code:VALID_CODE}));
      expect((screen.getByRole('switch',{name:'同账号自动同步'}) as HTMLInputElement).checked).toBe(true);
    });
  });

  it('stays disabled when user explicitly turned sync off and supports one-tap enable/disable',async()=>{
    vi.mocked(runtime.native).mockImplementation(async method=>{
      if(method==='deviceInfo')return {android:36};
      if(method==='loadSyncConfig')return {mode:'disabled',enabled:false,code:''};
      return {};
    });
    render(<Harness/>);
    const toggle=await screen.findByRole('switch',{name:'同账号自动同步'}) as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    expect(invoke).not.toHaveBeenCalledWith('android_study_sync_key',expect.anything());

    vi.mocked(invoke).mockImplementation(async cmd=>cmd==='android_study_sync_key'?VALID_CODE:{});
    fireEvent.click(toggle);
    await waitFor(()=>{
      expect(invoke).toHaveBeenCalledWith('android_study_sync_key',expect.objectContaining({accountId:'student-1',identityId:'12345',code:expect.stringMatching(/^AS1-[0-9a-f]{64}$/)}));
      expect(runtime.native).toHaveBeenCalledWith('saveSyncConfig',expect.objectContaining({mode:'account',enabled:true,code:VALID_CODE}));
      expect(toggle.checked).toBe(true);
    });

    fireEvent.click(toggle);
    await waitFor(()=>{
      expect(runtime.native).toHaveBeenCalledWith('saveSyncConfig',expect.objectContaining({mode:'disabled',enabled:false,code:VALID_CODE}));
      expect(toggle.checked).toBe(false);
    });
  });

  it('opens compact policy and custom-code modals from the sync action pills',async()=>{
    render(<Harness/>);
    const policyBtn=await screen.findByRole('button',{name:'同步范围与安全说明'});
    fireEvent.click(policyBtn);
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByText(/Android Keystore/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'关闭弹窗'}));

    fireEvent.click(screen.getByRole('button',{name:'自定义端到端同步码'}));
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByLabelText('自定义同步码')).toBeTruthy();
  });

  it('shows concrete skip reasons in the sync status instead of only a count',async()=>{
    vi.mocked(syncAndroidStudy).mockResolvedValueOnce({changed:0,conflicts:0,skipped:2,skippedReasons:[{reason:'对话超过 40 条消息',count:1},{reason:'包含链接或本地文件引用',count:1}],published:false});
    vi.mocked(runtime.native).mockImplementation(async method=>{
      if(method==='deviceInfo')return {android:36};
      if(method==='loadSyncConfig')return {mode:'account',enabled:true,code:VALID_CODE};
      return {};
    });
    render(<Harness/>);
    expect(await screen.findByText(/对话超过 40 条消息/)).toBeTruthy();
    expect(screen.getByText(/包含链接或本地文件引用/)).toBeTruthy();
  });

  it('automatically syncs after a conversation is saved or updated',async()=>{
    vi.mocked(runtime.native).mockImplementation(async method=>{
      if(method==='deviceInfo')return {android:36};
      if(method==='loadSyncConfig')return {mode:'account',enabled:true,code:VALID_CODE};
      return {};
    });
    render(<Harness/>);
    await waitFor(()=>expect((screen.getByRole('switch',{name:'同账号自动同步'}) as HTMLInputElement).checked).toBe(true));
    vi.mocked(syncAndroidStudy).mockClear();
    try{
      vi.useFakeTimers();
      fireEvent(window,new Event('canvas-conversation-saved'));
      await act(async()=>{vi.advanceTimersByTime(4100);await Promise.resolve();});
      expect(syncAndroidStudy).toHaveBeenCalledTimes(1);
    }finally{vi.useRealTimers();}
  });

  it('clears the old cloud baseline before switching to a different custom sync code',async()=>{
    vi.mocked(runtime.native).mockImplementation(async method=>{
      if(method==='deviceInfo')return {android:36};
      if(method==='loadSyncConfig')return {mode:'account',enabled:true,code:VALID_CODE};
      return {};
    });
    render(<Harness/>);
    await waitFor(()=>expect((screen.getByRole('switch',{name:'同账号自动同步'}) as HTMLInputElement).checked).toBe(true));
    const nextCode=`AS1-${'b'.repeat(64)}`;
    fireEvent.click(screen.getByRole('button',{name:'自定义端到端同步码'}));
    fireEvent.change(screen.getByLabelText('自定义同步码'),{target:{value:nextCode}});
    fireEvent.click(screen.getByRole('button',{name:'使用此同步码并记住'}));
    await waitFor(()=>{
      expect(resetStudySyncCloud).toHaveBeenCalledWith(globalThis.crypto,JSON.stringify(['student-1','12345']),'12345',nextCode,expect.anything());
      expect(runtime.native).toHaveBeenCalledWith('saveSyncConfig',expect.objectContaining({mode:'custom',enabled:true,code:nextCode}));
    });
  });

  it('offers an explicit baseline reset that keeps local records while sync is disabled',async()=>{
    vi.mocked(runtime.native).mockImplementation(async method=>{
      if(method==='deviceInfo')return {android:36};
      if(method==='loadSyncConfig')return {mode:'disabled',enabled:false,code:VALID_CODE};
      return {};
    });
    render(<Harness/>);
    const button=await screen.findByRole('button',{name:'重置同步基线（保留本机记录）'});
    fireEvent.click(button);
    await waitFor(()=>{
      expect(resetStudySyncCloud).toHaveBeenCalledWith(globalThis.crypto,JSON.stringify(['student-1','12345']),'12345',VALID_CODE,expect.anything());
      expect(screen.getByText(/本机学习记录仍保留/)).toBeTruthy();
    });
  });
});
