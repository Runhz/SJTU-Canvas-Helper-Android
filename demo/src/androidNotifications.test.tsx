import {StrictMode} from 'react';
import {act,cleanup,renderHook,waitFor} from '@testing-library/react';
import {afterEach,beforeEach,expect,it,vi} from 'vitest';
import {native} from './runtime';
import {deadlineScheduleText,notificationPermissionText,requestAndroidNotifications,useAndroidNotificationStatus,useAndroidNotificationTarget,type AndroidNotificationStatus,type NotificationTarget} from './androidNotifications';

vi.mock('./runtime',()=>({NATIVE:true,native:vi.fn()}));
const bridge=vi.mocked(native);
const base:AndroidNotificationStatus={permissionGranted:true,appEnabled:true,deadlineChannel:'enabled',aiChannel:'not-created',deadline:{state:'inexact',registeredCount:2,failedCount:0,syncedAt:100}};
const signal=()=>window.dispatchEvent(new Event('canvas-android-notifications'));
beforeEach(()=>bridge.mockReset());
afterEach(cleanup);

it('distinguishes permission, app and channel blocks without calling an inexact schedule delivered',()=>{
  expect(notificationPermissionText({...base,permissionGranted:false},'deadline')).toContain('权限未授权');
  expect(notificationPermissionText({...base,appEnabled:false},'deadline')).toContain('关闭本应用通知');
  expect(notificationPermissionText({...base,aiChannel:'blocked'},'ai')).toContain('关闭此类通知');
  expect(notificationPermissionText(base,'ai')).toContain('尚未创建');
  expect(notificationPermissionText(null,'ai')).toContain('此平台不提供');
  expect(deadlineScheduleText(base)).toContain('本机登记 2 条非精确提醒');
  expect(deadlineScheduleText({...base,deadline:{state:'partial',registeredCount:1,failedCount:1,syncedAt:100}})).toContain('1 条排程失败');
  expect(deadlineScheduleText({...base,deadline:{state:'not-synced'}})).toContain('尚无可核实');
});

it('reads current native status only while shown and reports a failed query as unknown',async()=>{
  bridge.mockResolvedValueOnce(base).mockRejectedValueOnce(new Error('native failure'));
  const {result,rerender}=renderHook(({open})=>useAndroidNotificationStatus(open,'scope'),{initialProps:{open:false}});
  expect(bridge).not.toHaveBeenCalled();
  rerender({open:true});
  await waitFor(()=>expect(result.current).toEqual(base));
  act(signal);
  await waitFor(()=>expect(result.current).toBeUndefined());
  rerender({open:false});act(signal);
  expect(bridge).toHaveBeenCalledTimes(2);
});

it('uses the actual permission result, not a successful dispatch into Settings',async()=>{
  const denied={...base,permissionGranted:false};
  bridge.mockResolvedValueOnce(denied).mockResolvedValueOnce({action:'settings'});
  await expect(requestAndroidNotifications()).resolves.toEqual(denied);
  await expect(requestAndroidNotifications()).resolves.toBe('settings');
  expect(bridge).toHaveBeenCalledWith('requestNotificationAccess');
});

it('routes a cold tap exactly once under StrictMode and accepts a subsequent warm tap',async()=>{
  const handler=vi.fn();
  let cold!:(value:NotificationTarget)=>void;
  bridge.mockImplementationOnce(()=>new Promise(resolve=>{cold=resolve as typeof cold})).mockResolvedValue({});
  renderHook(()=>useAndroidNotificationTarget('["a","1"]',handler),{wrapper:StrictMode});
  expect(bridge).toHaveBeenCalledTimes(1);
  await act(async()=>cold({kind:'assignment',id:'1:2'}));
  expect(handler).toHaveBeenCalledExactlyOnceWith({kind:'assignment',id:'1:2'});
  bridge.mockResolvedValueOnce({kind:'ai',id:'ai-2'});
  await act(async()=>{signal()});
  expect(handler).toHaveBeenLastCalledWith({kind:'ai',id:'ai-2'});
  expect(handler).toHaveBeenCalledTimes(2);
});

it('drops an older identity result after an account switch',async()=>{
  const handler=vi.fn();
  let finish!:(value:NotificationTarget)=>void;
  bridge.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve as typeof finish})).mockResolvedValue({});
  const {rerender}=renderHook(({scope})=>useAndroidNotificationTarget(scope,handler),{initialProps:{scope:'["old","1"]'}});
  rerender({scope:'["new","2"]'});
  await act(async()=>finish({kind:'ai',id:'old-ai'}));
  expect(handler).not.toHaveBeenCalled();
  expect(bridge).toHaveBeenLastCalledWith('takeNotificationTarget',{scope:'["new","2"]'});
});
