import {describe,it,expect,vi,afterEach} from 'vitest';
import {act,cleanup,renderHook,waitFor} from '@testing-library/react';
vi.mock('./runtime',()=>({NATIVE:true,savedSettings:vi.fn(),configure:vi.fn(),clearSession:vi.fn().mockResolvedValue(undefined),restoreSession:vi.fn().mockResolvedValue(undefined),settleAll:async(p:Promise<unknown>[])=>Promise.all(p.map(value=>value.then(value=>({status:"fulfilled",value}),reason=>({status:"rejected",reason})))),saveSettings:vi.fn().mockResolvedValue(undefined),api:vi.fn(),mapCourse:(v:Course)=>v,mapAssignment:(id:string,v:unknown)=>v,applyLocalDueOverride:(v:unknown)=>v,loadFiles:vi.fn(),refreshReminders:vi.fn().mockResolvedValue(undefined),native:vi.fn().mockResolvedValue({tasks:[]}),rememberCourseScopes:vi.fn()}));
import * as runtime from './runtime';
import {useLiveCanvas} from './useLiveCanvas';
import {mergeCourseFiles} from './courseCache';
import type {Course} from './domain';
import {ResourceCache,CACHE_TTL} from './ResourceCache';
import * as workspaceStore from './workspaceStore';
import {DEFAULT_REMINDERS} from './domain';
import {accountScope} from './pageMemory';
const course:Course={id:'1',name:'课程',code:'CS',teacher:'',color:'blue',glyph:'network',files:[]};
afterEach(()=>{cleanup();localStorage.clear();vi.clearAllMocks()});
describe('课程资料缓存',()=>{
  it('普通同步只检查本学期，不遍历历史课程的作业',async()=>{
    const now=Date.now(),currentCourse={...course,term:{id:'current',name:'本学期',startAt:now-86400_000,endAt:now+86400_000}},oldCourse={...course,id:'2',term:{id:'old',name:'历史学期',startAt:now-400*86400_000,endAt:now-200*86400_000}};
    const config={accountId:'scope-fixture',identityId:'1',token:'not-real',cookie:'',modelKey:'',modelUrl:'',modelName:''};
    vi.mocked(runtime.savedSettings).mockResolvedValue({currentId:config.accountId,accounts:[config]});
    vi.mocked(runtime.api).mockImplementation(async(action:string)=>action==='courses'?[currentCourse,oldCourse]:[]);
    const {result}=renderHook(()=>useLiveCanvas());await waitFor(()=>expect(result.current.state.syncedAt).toBeGreaterThan(0));
    const requests=vi.mocked(runtime.api).mock.calls.filter(([action])=>action==='assignments');expect(requests.map(([,args])=>args?.courseId)).toEqual([1]);
  });
  it('重开账号先恢复缓存，不重复验证 Token 或重新请求新鲜的目录',async()=>{
    const config={accountId:'cache-fixture',identityId:'12',displayName:'缓存同学',token:'not-real',cookie:'',modelKey:'',modelUrl:'',modelName:''};
    vi.mocked(runtime.savedSettings).mockResolvedValue({currentId:config.accountId,accounts:[config]});
    const cache=new ResourceCache('canvas-resources-v2:cache-fixture:12');await cache.get('courses',CACHE_TTL.courses,async()=>[course]);
    await cache.get('files:1',CACHE_TTL.files,async()=>[{id:'9',name:'缓存.pptx',size:'2 MB',kind:'PPTX',updated:'今天'}]);
    vi.mocked(runtime.api).mockResolvedValue([]);
    const {result}=renderHook(()=>useLiveCanvas());await waitFor(()=>expect(result.current.courses).toHaveLength(1));
    expect(result.current.name).toBe('缓存同学');expect(result.current.courses[0].files[0].name).toBe('缓存.pptx');
    expect(runtime.configure).not.toHaveBeenCalled();expect(runtime.restoreSession).toHaveBeenCalledWith(config);
    await act(async()=>{await result.current.files(course)});expect(runtime.loadFiles).not.toHaveBeenCalled();
    expect(vi.mocked(runtime.api).mock.calls.some(([action])=>action==='courses')).toBe(false);
  });
  it('更新课程元数据时保留资料；删除的课程不会残留',()=>{
    const previous=[{...course,files:[{id:'9',name:'中文.pptx',size:'30 MB',kind:'PPTX',updated:'今天'}],filesLoaded:true}];
    const merged=mergeCourseFiles(previous,[{...course,name:'新名称'}]);expect(merged[0].name).toBe('新名称');expect(merged[0].files).toHaveLength(1);expect(mergeCourseFiles(previous,[])).toEqual([]);
  });
  it('实际定时同步链路不会清空已加载的课程资料，失败重试也保留旧列表',async()=>{
    const config={accountId:'fixture-only',token:'not-real',cookie:'',modelKey:'',modelUrl:'',modelName:''};vi.mocked(runtime.savedSettings).mockResolvedValue({currentId:config.accountId,accounts:[config]});vi.mocked(runtime.configure).mockResolvedValue({id:1,name:'测试'});
    vi.mocked(runtime.api).mockImplementation(async(action:string)=>action==="courses"?[course]:[]);
    const files=[{id:'9',name:'课件.pptx',size:'30 MB',kind:'PPTX',updated:'今天'}];vi.mocked(runtime.loadFiles).mockResolvedValue(files);
    const {result}=renderHook(()=>useLiveCanvas());await waitFor(()=>expect(result.current.courses).toHaveLength(1));
    await act(async()=>{await result.current.files(course)});await act(async()=>{await result.current.refresh()});expect(result.current.courses[0].files).toEqual(files);
    vi.mocked(runtime.loadFiles).mockRejectedValueOnce(new Error('offline'));await act(async()=>{try{await result.current.files(course,true)}catch{/* The hook exposes the error while preserving the cached list. */}});expect(result.current.courses[0].files).toEqual(files);expect(result.current.courses[0].fileError).toContain('offline');
  });
  it('waits for saved state and keeps edits made during restoration',async()=>{
    const config={accountId:'delayed-fixture',identityId:'3',token:'not-real',cookie:'',modelKey:'',modelUrl:'',modelName:''};
    vi.mocked(runtime.savedSettings).mockResolvedValue({currentId:config.accountId,accounts:[config]});
    vi.mocked(runtime.api).mockResolvedValue([]);
    let finish!:(value:any)=>void;
    const restore=vi.spyOn(workspaceStore,'readWorkspaceSnapshot').mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve}));
    try{
      const {result}=renderHook(()=>useLiveCanvas());
      await waitFor(()=>expect(restore).toHaveBeenCalled());
      await act(async()=>{result.current.setState(current=>({...current,seen:['changed-while-loading']}))});
      expect(runtime.api).not.toHaveBeenCalled();
      await act(async()=>{finish({version:1,assignments:[],downloads:[],reminders:[],settings:{...DEFAULT_REMINDERS,enabled:false},seen:['old'],syncedAt:123})});
      await waitFor(()=>expect(result.current.state.settings.enabled).toBe(false));
      expect(result.current.state.seen).toEqual(['changed-while-loading']);
      await waitFor(()=>expect(runtime.api).toHaveBeenCalled());
    }finally{restore.mockRestore()}
  });
  it('removes account-scoped workspace records and legacy UI keys on logout',async()=>{
    const config={accountId:'logout-fixture',identityId:'7',token:'not-real',cookie:'',modelKey:'',modelUrl:'',modelName:''},scope=accountScope(config);
    vi.mocked(runtime.savedSettings).mockResolvedValue({currentId:config.accountId,accounts:[config]});vi.mocked(runtime.api).mockResolvedValue([]);
    localStorage.setItem(`canvas-page-v1:${scope}`,'{}');localStorage.setItem(`canvas-resources-v2:${config.accountId}:${config.identityId}`,'{}');localStorage.setItem(`canvas-ai-presets-v1:${scope}`,'[]');localStorage.setItem(`canvas-chat-v1:${scope}:old`,'{}');
    const paneStateScope=`canvas-lecture-v1:${scope}:right`;await workspaceStore.writeWorkspaceSnapshot(`canvas-ui-v2:${config.accountId}:${config.identityId}`,{version:1,assignments:[]});await workspaceStore.writeWorkspaceRecord(scope,'conversation','old',{id:'old'});await workspaceStore.writeWorkspaceRecord(scope,'studyNote','note',{id:'note'});await workspaceStore.writeWorkspaceRecord(paneStateScope,'uiState','value',{selected:'old-recording'});
    const {result}=renderHook(()=>useLiveCanvas());await waitFor(()=>expect(result.current.account?.accountId).toBe(config.accountId));await act(async()=>{await result.current.logout()});
    expect(result.current.account?.accountId).toBe('@local');expect(result.current.account?.token).toBe('');expect(localStorage.getItem(`canvas-page-v1:${scope}`)).toBeNull();expect(localStorage.getItem(`canvas-resources-v2:${config.accountId}:${config.identityId}`)).toBeNull();expect(localStorage.getItem(`canvas-ai-presets-v1:${scope}`)).toBeNull();expect(localStorage.getItem(`canvas-chat-v1:${scope}:old`)).toBeNull();
    expect(await workspaceStore.readWorkspaceSnapshot(`canvas-ui-v2:${config.accountId}:${config.identityId}`)).toBeUndefined();expect(await workspaceStore.readWorkspaceRecord(scope,'conversation','old')).toBeUndefined();expect(await workspaceStore.readWorkspaceRecord(scope,'studyNote','note')).toBeUndefined();expect(await workspaceStore.readWorkspaceRecord(paneStateScope,'uiState','value')).toBeUndefined();
  });
  it('作业请求瞬时失败会自动重试一次，成功后不提示暂未更新',async()=>{
    const now=Date.now(),currentCourse={...course,id:'11',term:{id:'current',name:'本学期',startAt:now-86400_000,endAt:now+86400_000}};
    const config={accountId:'retry-fixture',identityId:'21',token:'not-real',cookie:'',modelKey:'',modelUrl:'',modelName:''};
    vi.mocked(runtime.savedSettings).mockResolvedValue({currentId:config.accountId,accounts:[config]});
    vi.mocked(runtime.api).mockImplementation(async(action:string)=>action==='courses'?[currentCourse]:[]);
    const {result}=renderHook(()=>useLiveCanvas());await waitFor(()=>expect(result.current.state.syncedAt).toBeGreaterThan(0));
    let assignmentCalls=0;
    vi.mocked(runtime.api).mockImplementation(async(action:string)=>{
      if(action==='courses')return [currentCourse];
      if(action==='assignments'){assignmentCalls++;if(assignmentCalls===1)throw new Error('Canvas 响应超时，请检查网络后重试');return [{id:5,name:'作业一'}]}
      return [];
    });
    await act(async()=>{await result.current.refresh(true)});
    expect(assignmentCalls).toBe(2);
    expect(result.current.error).toBe('');
    expect(result.current.state.assignments).toHaveLength(1);
  });
  it('权限失败不重复请求，并在提示中保留具体原因',async()=>{
    const now=Date.now(),currentCourse={...course,id:'12',term:{id:'current',name:'本学期',startAt:now-86400_000,endAt:now+86400_000}};
    const config={accountId:'denied-fixture',identityId:'22',token:'not-real',cookie:'',modelKey:'',modelUrl:'',modelName:''};
    vi.mocked(runtime.savedSettings).mockResolvedValue({currentId:config.accountId,accounts:[config]});
    vi.mocked(runtime.api).mockImplementation(async(action:string)=>action==='courses'?[currentCourse]:[]);
    const {result}=renderHook(()=>useLiveCanvas());await waitFor(()=>expect(result.current.state.syncedAt).toBeGreaterThan(0));
    let assignmentCalls=0;
    vi.mocked(runtime.api).mockImplementation(async(action:string)=>{
      if(action==='courses')return [currentCourse];
      if(action==='assignments'){assignmentCalls++;throw new Error('平台拒绝访问（403），这项资料可能没有访问权限')}
      return [];
    });
    await act(async()=>{await result.current.refresh(true)});
    expect(assignmentCalls).toBe(1);
    expect(result.current.error).toContain('1 门课程暂未更新');
    expect(result.current.error).toContain('403');
  });
  it('请求过频不立即重复请求，避免加重限流',async()=>{
    const now=Date.now(),currentCourse={...course,id:'13',term:{id:'current',name:'本学期',startAt:now-86400_000,endAt:now+86400_000}};
    const config={accountId:'rate-limit-fixture',identityId:'23',token:'not-real',cookie:'',modelKey:'',modelUrl:'',modelName:''};
    vi.mocked(runtime.savedSettings).mockResolvedValue({currentId:config.accountId,accounts:[config]});
    vi.mocked(runtime.api).mockImplementation(async(action:string)=>action==='courses'?[currentCourse]:[]);
    const {result}=renderHook(()=>useLiveCanvas());await waitFor(()=>expect(result.current.state.syncedAt).toBeGreaterThan(0));
    let assignmentCalls=0;
    vi.mocked(runtime.api).mockImplementation(async(action:string)=>{
      if(action==='courses')return [currentCourse];
      if(action==='assignments'){assignmentCalls++;throw new Error('请求过于频繁（429）')}
      return [];
    });
    await act(async()=>{await result.current.refresh(true)});
    expect(assignmentCalls).toBe(1);
    expect(result.current.error).toContain('429');
  });
});
