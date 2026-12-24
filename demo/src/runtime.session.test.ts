import {beforeEach,describe,it,expect,vi} from 'vitest';
vi.mock('@tauri-apps/api/core',()=>({invoke:vi.fn(),isTauri:()=>true,Channel:class{}}));
import {invoke} from '@tauri-apps/api/core';
import {api,restoreSession} from './runtime';
const config={accountId:'student',token:'token',cookie:'JAAuthCookie=stored',modelUrl:'',modelKey:'',modelName:''};
beforeEach(()=>vi.clearAllMocks());
describe('official web session restoration',()=>{
  it('restores account-bound official cookies before any course request',async()=>{
    let release!:(v:unknown)=>void;
    vi.mocked(invoke).mockImplementation(async(command,args:any)=>command==='native_call'?new Promise(r=>release=r):command==='canvas_request'?['courses']:{});
    const restored=restoreSession(config),read=api('courses');expect(invoke).not.toHaveBeenCalledWith('canvas_request',expect.anything());
    release({webCookies:{'https://oc.sjtu.edu.cn/':'session=renewed'}});await restored;expect(await read).toEqual(['courses']);
    expect(invoke).toHaveBeenCalledWith('restore_session',{config:{...config,webCookies:{'https://oc.sjtu.edu.cn/':'session=renewed'}}});
  });
  it('keeps token access usable if no matching official web session exists',async()=>{
    vi.mocked(invoke).mockImplementation(async command=>{if(command==='native_call')throw Error('No matching session');return {}});
    await restoreSession(config);expect(invoke).toHaveBeenCalledWith('restore_session',{config:{...config,webCookies:{}}});
  });
});

it('从缓存恢复播放器也传入所属课程，401 后只重试一次并更新授权',async()=>{
 const {recordingTracks}=await import('./runtime');
 const calls:any[]=[];
 vi.mocked(invoke).mockImplementation(async(cmd,request:any)=>{
   if(cmd!=='canvas_request')return {};
   calls.push(request);
   if(request.action==='videoInfo'){
     if(calls.filter(x=>x.action==='videoInfo').length===1)throw Error('401');
     return {videoPlayResponseVoList:[{rtmpUrlHdv:'https://example.test/lecture'}]};
   }
   return {};
 });
 await restoreSession(config);
 await recordingTracks({id:'10',courseId:'42',source:'canvas',title:'课',materialsId:97,raw:{}});
 expect(calls.map(x=>x.action)).toEqual(['videoLogin','videoInfo','videoLogin','videoInfo']);
 expect(calls[1].args.canvasCourseId).toBe(42);
 expect(calls[3].args.canvasCourseId).toBe(42);
});
it('额外认证未通过时恢复已验证的账号，不保存候选凭据',async()=>{
 const {acceptExtraCookie}=await import('./runtime');
 vi.mocked(invoke).mockImplementation(async cmd=>cmd==='canvas_request'?{jaccount:false,canvas:false,legacy:false,cloud:false}:{});
 await expect(acceptExtraCookie(config,'invalid-test')).rejects.toThrow(/验证/);
 expect(invoke).toHaveBeenCalledWith('restore_session',expect.objectContaining({config:expect.objectContaining({cookie:config.cookie})}));
 expect(invoke).not.toHaveBeenCalledWith('native_call',expect.objectContaining({method:'saveSettings'}));
});
it('账号探测未通过但官方服务已验证时接受新登录',async()=>{
 const {acceptExtraCookie}=await import('./runtime');
 vi.mocked(invoke).mockImplementation(async cmd=>cmd==='canvas_request'?{jaccount:false,canvas:true,legacy:false,cloud:false}:{id:1,name:'同学'});
 const result=await acceptExtraCookie(config,'JAAuthCookie=renewed');
 expect(result.account.cookie).toBe('JAAuthCookie=renewed');
 expect(result.account.services).toMatchObject({jaccount:false,canvas:true});
 expect(invoke).not.toHaveBeenCalledWith('restore_session',expect.anything());
});
