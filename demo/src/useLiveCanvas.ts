import {assignmentFile} from './assignmentFiles';
import { useEffect, useRef, useState } from 'react';
import type { Assignment, Course, CourseFile, DownloadTask, Reminder, ReminderSettings } from './domain';
import { DEFAULT_REMINDERS } from './domain';
import * as runtime from './runtime';
import {defaultStudy,studyPreferences,reminderScope,coursesForTerm,type StudyPreferences} from './study';
import {mergeCourseFiles} from './courseCache';
import {ResourceCache,CACHE_TTL} from './ResourceCache';
import {deleteWorkspaceRecords,deleteWorkspaceRecordsForScopePrefixes,deleteWorkspaceSnapshot,readWorkspaceSnapshot,writeWorkspaceSnapshot} from './workspaceStore';
import {accountScope,clearRememberedAccountState,rememberedAccountPrefixes} from './pageMemory';
import {clearLegacyConversations} from './chatHistory';
import {clearLegacyStudyLibrary} from './studyLibrary';
import {overlayStudyPreferences,readStudyPreferences,saveStudyPreferenceEdits,studyPreferenceKind,studyPreferencesChanged,type StudyPreferencesChange} from './androidStudyPreferences';
const dedicatedStudyPreferences=runtime.NATIVE&&import.meta.env.MODE!=='desktop';
function localAccountConfig(saved:runtime.SavedSettings):runtime.AccountConfig{
  const existing=saved.accounts.find(a=>a.accountId==='@local');
  if(existing)return existing;
  return {accountId:'@local',identityId:'local',token:'',cookie:'',modelKey:'',modelUrl:'https://api.deepseek.com/v1',modelName:'deepseek-flash',displayName:'本机个人空间'};
}
const failureSummary=(reason:unknown)=>{
  const raw=String((reason as {message?:unknown})?.message??reason??'').replace(/^Error:\s*/,'').trim();
  return raw.length>30?`${raw.slice(0,30)}…`:raw;
};
const isAuthError=(reason:unknown)=>/401|403|Unauthorized|拒绝了 Token|登录未通过|Token.*(失效|过期|无效)|凭证.*(失效|过期|无效)/i.test(String((reason as {message?:unknown})?.message??reason??''));
function syncErrorText(reason:unknown,prefix:string){
  if(isAuthError(reason))return `${prefix}：Canvas 登录凭证已失效或无权限，请重新验证 Token`;
  const raw=String((reason as {message?:unknown})?.message??reason??'').replace(/^Error:\s*/,'').trim();
  if(/timeout|timed out|超时|network|网络|fetch|502|503|504|429|频繁/i.test(raw))return `${prefix}：网络或服务器暂时不可用，稍后重试`;
  return `${prefix}：${raw.slice(0,60)||'数据同步异常，已保留缓存'}`;
}
function hasValidTerm(course:Course):boolean{
  if(course?.term===undefined)return true;
  if(course.term===null)return false;
  const id=course.term.id;
  if(id===undefined||id===null||String(id).trim()==='')return false;
  return /^\d+$/.test(String(id))?Number(id)>0:true;
}
function hasValidRawTerm(course:Record<string,any>):boolean{
  if(course?.term===undefined)return true;
  if(course.term===null)return false;
  const id=course.term.id;
  if(id===undefined||id===null||String(id).trim()==='')return false;
  return /^\d+$/.test(String(id))?Number(id)>0:true;
}
function sanitizeCachedAssignments(value:unknown):Assignment[]{
  if(!Array.isArray(value))return [];
  const out:Assignment[]=[];
  for(const raw of value){
    if(!raw||typeof raw!=='object')continue;
    const item=raw as Assignment;
    if(typeof item.id!=='string'||!item.id)continue;
    let dueAt=item.dueAt;
    if(typeof dueAt!=='number'||!Number.isFinite(dueAt))continue;
    if(dueAt>=1e8&&dueAt<=1e11)dueAt*=1000;
    if(!(dueAt>=1e8&&dueAt<1e16))continue;
    const normalized=dueAt===item.dueAt?item:{...item,dueAt};
    out.push(runtime.applyLocalDueOverride?runtime.applyLocalDueOverride(normalized):normalized);
  }
  return out;
}
function sanitizeSnapshot(snapshot:UiState):UiState{
  return {...snapshot,assignments:sanitizeCachedAssignments(snapshot.assignments)};
}
export interface UiState { version:1;assignments:Assignment[];downloads:DownloadTask[];reminders:Reminder[];settings:ReminderSettings;seen:string[];syncedAt:number;study?:StudyPreferences }
const empty=():UiState=>({version:1,assignments:[],downloads:[],reminders:[],settings:DEFAULT_REMINDERS,seen:[],syncedAt:0,study:defaultStudy()});
export function useLiveCanvas(){
  const [state,setState]=useState<UiState>(empty),[courses,setCourses]=useState<Course[]>([]);
  const [readyScope,setReadyScope]=useState('');
  const [starting,setStarting]=useState(runtime.NATIVE);
  const [saved,setSaved]=useState<runtime.SavedSettings>({currentId:'',accounts:[]}),[account,setAccount]=useState<runtime.AccountConfig|null>(null);
  const [name,setName]=useState('尚未连接账号'),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [recordingsBusy,setRecordingsBusy]=useState(false);
  const [progress,setProgress]=useState<{done:number;total:number}|null>(null);
  const [recordings,setRecordings]=useState<runtime.Recording[]>([]),[materials,setMaterials]=useState<Awaited<ReturnType<typeof runtime.materialText>>|null>(null);
  const current=useRef<runtime.AccountConfig|null>(null),syncing=useRef<number|null>(null),initialized=useRef(false),epoch=useRef(0);
  const cache=useRef<ResourceCache|null>(null),previousReminders=useRef(''),reminderQueue=useRef(Promise.resolve());
  const hydrated=useRef(false);
  const statusTicket=useRef(0),authBusy=useRef(false);
  const confirmed=useRef(new Map<string,number>()),queuedForce=useRef(false),lastStatusCheck=useRef(0);
  const savedRef=useRef<runtime.SavedSettings>({currentId:'',accounts:[]}),accountRef=useRef<runtime.AccountConfig|null>(null);
  const remember=(value:runtime.SavedSettings)=>{savedRef.current=value;setSaved(value);};
  const prefsRef=useRef(defaultStudy()),studyRevision=useRef(0);
  const uiKey=(config:runtime.AccountConfig)=>`canvas-ui-v2:${config.accountId}:${config.identityId}`;
  function editStudy(scope:string,edit:(prefs:StudyPreferences)=>StudyPreferences,readAssignmentId?:string){
    const active=current.current;
    if(!active||!hydrated.current||accountScope(active)!==scope)return;
    const before=prefsRef.current,next=edit(studyPreferences(before));
    prefsRef.current=next;studyRevision.current++;
    if(dedicatedStudyPreferences&&active.identityId)void saveStudyPreferenceEdits(scope,before,next);
    setState(s=>({...s,study:next,reminders:readAssignmentId?s.reminders.map(r=>r.assignmentId===readAssignmentId?{...r,read:true}:r):s.reminders}));
  }
  async function reloadStudy(scope:string,activation:number){
    let revision:number,rows:Awaited<ReturnType<typeof readStudyPreferences>>;
    do{
      revision=studyRevision.current;
      rows=await readStudyPreferences(scope);
      if(activation!==epoch.current||!hydrated.current)return;
    }while(revision!==studyRevision.current);
    const next=overlayStudyPreferences(prefsRef.current,rows);
    prefsRef.current=next;setState(s=>({...s,study:next}));
  }
  useEffect(()=>{
    if(!dedicatedStudyPreferences)return;
    const changed=(event:Event)=>{
      const detail=(event as CustomEvent<StudyPreferencesChange>).detail,active=current.current;
      if((detail?.source!=='sync'&&detail?.source!=='agent')||!active?.identityId||detail.scope!==accountScope(active))return;
      studyRevision.current++;
      if(hydrated.current)void reloadStudy(detail.scope,epoch.current);
    };
    window.addEventListener(studyPreferencesChanged,changed);
    return ()=>window.removeEventListener(studyPreferencesChanged,changed);
  },[]);
  function activate(config:runtime.AccountConfig,migrateLegacy=false){
    hydrated.current=false;setReadyScope('');
    epoch.current++;statusTicket.current++;lastStatusCheck.current=0;confirmed.current.clear();queuedForce.current=false;cache.current?.close();cache.current=new ResourceCache(`canvas-resources-v2:${config.accountId}:${config.identityId}`);
    current.current=config;accountRef.current=config;setAccount(config);setName(config.displayName||config.accountId);setRecordings([]);setMaterials(null);setError('');
    const metadata=(cache.current.peek<Course[]>('courses')||[]).filter(hasValidTerm);runtime.rememberCourseScopes?.(metadata);setCourses(metadata.map(c=>({...c,files:cache.current!.peek(`files:${c.id}`)||[],filesLoaded:cache.current!.peek(`files:${c.id}`)!==undefined})));
    let snapshot=empty();try{const value=JSON.parse(localStorage.getItem(uiKey(config))||(migrateLegacy?localStorage.getItem(`canvas-cache:${config.accountId}`):null)||'null');if(value?.version===1&&Array.isArray(value.assignments)&&value.settings)snapshot=sanitizeSnapshot({...snapshot,...value,downloads:[]});}catch{/* Fall back to an empty account snapshot. */}
    prefsRef.current=studyPreferences(snapshot.study);setState(snapshot);
    const activation=epoch.current,scope=accountScope(config),revision=studyRevision.current;
    const useStudyRecords=dedicatedStudyPreferences&&!!config.identityId;
    return Promise.all([readWorkspaceSnapshot<UiState>(uiKey(config),uiKey(config)).catch(()=>undefined),useStudyRecords?readStudyPreferences(scope).catch(()=>[]):[]]).then(([value,rows])=>{
      if(activation!==epoch.current)return;
      const restored=sanitizeSnapshot(value?.version===1&&Array.isArray(value.assignments)&&value.settings?{...empty(),...value,downloads:[]}:snapshot);
      const study=overlayStudyPreferences(restored.study,rows);prefsRef.current=study;
      setState(currentState=>{
        if(activation!==epoch.current)return currentState;
        const merged={...restored};
        for(const key of Object.keys(snapshot) as (keyof UiState)[]){
          if(currentState[key]!==snapshot[key])Object.assign(merged,{[key]:currentState[key]});
        }
        return {...merged,study};
      });
    }).finally(()=>{
      if(activation!==epoch.current)return;
      hydrated.current=true;setReadyScope(uiKey(config));
      if(useStudyRecords&&revision!==studyRevision.current)void reloadStudy(scope,activation);
    });
  }
  async function refresh(force=false){
    const active=current.current,store=cache.current,generation=epoch.current;if(!active?.token||!store||!hydrated.current)return;if(syncing.current===generation){if(force)queuedForce.current=true;return;}
    const requestedAt=Date.now();
    const valid=()=>epoch.current===generation&&current.current?.accountId===active.accountId;
    syncing.current=generation;setProgress({done:0,total:0});setError('');
    try{
      const metadata=(await store.get('courses',CACHE_TTL.courses,async()=> (await runtime.api<Record<string,any>[]>('courses')).filter(hasValidRawTerm).map(runtime.mapCourse),force)).filter(hasValidTerm);
      if(!valid())return;setCourses(old=>mergeCourseFiles(old,metadata));
      const scope=coursesForTerm(metadata,prefsRef.current.term,Date.now()).filter(c=>!prefsRef.current.hiddenCourses.includes(c.id));
      const results:Assignment[]=[];const successful:string[]=[],failed:string[]=[];const reasons=new Map<string,string>();
      const loadAssignments=(course:Course)=>runtime.api<Record<string,any>[]>('assignments',{courseId:Number(course.id)}).then(raw=>raw.map(a=>runtime.mapAssignment(course.id,a)));
      const pull=async(batch:Course[],forceLoad:boolean)=>{
        const response=await runtime.settleAll(batch.map(c=>store.get(`assignments-v107:${c.id}`,CACHE_TTL.assignments,()=>loadAssignments(c),forceLoad)));
        response.forEach((result,i)=>{
          if(result.status==='fulfilled'){successful.push(batch[i].id);results.push(...result.value);reasons.delete(batch[i].id);}
          else{failed.push(batch[i].id);reasons.set(batch[i].id,failureSummary(result.reason));}
        });
      };
      for(let offset=0;offset<scope.length;offset+=3){
        if(!valid())return;
        const batch=scope.slice(offset,offset+3);
        await pull(batch,force);
        if(valid())setProgress({done:Math.min(offset+3,scope.length),total:scope.length});
      }
      if(!valid())return;
      // 瞬时失败（超时、网络抖动、分页异常）自动重试一次；鉴权、限流和接口不存在不重复请求。
      if(failed.length){
        const retry=scope.filter(c=>failed.includes(c.id)&&!/401|403|404|429|登录未通过|拒绝访问|请求过于频繁|接口不存在/.test(reasons.get(c.id)||''));
        failed.length=0;
        for(let offset=0;offset<retry.length;offset+=3){
          if(!valid())return;
          await pull(retry.slice(offset,offset+3),true);
        }
      }
      if(!valid())return;
      const pending=scope.filter(c=>!successful.includes(c.id));
      const overriddenResults=results.map(item=>runtime.applyLocalDueOverride?runtime.applyLocalDueOverride(item):item);
      setState(s=>{const assignments=[...s.assignments.filter(a=>!successful.includes(a.courseId)),...overriddenResults.map(item=>(confirmed.current.get(item.id)||0)>requestedAt?s.assignments.find(a=>a.id===item.id)||item:item)];return {...s,assignments:JSON.stringify(assignments)===JSON.stringify(s.assignments)?s.assignments:assignments,syncedAt:Date.now()};});
      if(pending.length){const reason=pending.map(c=>reasons.get(c.id)).find(Boolean);setError(`${pending.length} 门课程暂未更新，已保留缓存${reason?`（${reason}）`:''}`);}
    }catch(e){if(valid())setError(syncErrorText(e,'更新失败，已保留缓存'));}finally{if(syncing.current===generation){syncing.current=null;setProgress(null);if(queuedForce.current){queuedForce.current=false;void refresh(true);}}}
  }
  async function connect(config:runtime.AccountConfig){
    setBusy(true);setError('');
    try{
      config={...config,accountId:config.accountId.trim(),token:runtime.normalizeCanvasToken(config.token)};
      const previous=current.current,me=await runtime.configure(config);config={...config,identityId:String(me.id),displayName:me.name};
      if(previous&&previous.accountId!=='@local'&&previous.accountId!==config.accountId){await runtime.native('clearAccount',{accountId:previous.accountId});await runtime.invokeCancelQr();}
      const existing=savedRef.current;
      const next={currentId:config.accountId,accounts:[...existing.accounts.filter(a=>a.accountId!==config.accountId),config]};
      const migrateLegacy=existing.accounts.some(a=>a.accountId===config.accountId&&a.token===config.token);
      await runtime.saveSettings(next);remember(next);await activate(config,migrateLegacy);void refresh();
    }catch(e){setError(String(e));throw e;}finally{setBusy(false);}
  }
  useEffect(()=>{
    if(!runtime.NATIVE||initialized.current)return;initialized.current=true;
    runtime.savedSettings().then(async data=>{remember(data);let config=data.accounts.find(a=>a.accountId===data.currentId);if(!config){
        config=data.accounts.find(a=>a.accountId==='@local')||{...runtime.blankAccount(),accountId:'@local',identityId:'local',displayName:'个人空间'};
        data={...data,currentId:'@local',accounts:[...data.accounts.filter(a=>a.accountId!=='@local'),config]};
        await runtime.saveSettings(data);remember(data);
      }
      if(!config.identityId){try{const me=await runtime.configure(config);config={...config,identityId:String(me.id),displayName:me.name};const next={...data,accounts:data.accounts.map(a=>a.accountId===config!.accountId?config!:a)};await runtime.saveSettings(next);remember(next);await activate(config,true);}catch(e){setError(`账号已恢复，联网后将重新验证：${String(e)}`);await activate(config,true);return;}}
      else{await Promise.allSettled([activate(config),runtime.restoreSession(config)]);}
      void refresh();
      if(config.cookie.trim())void refreshExtraStatus(true);
    }).catch(e=>setError(String(e))).finally(()=>setStarting(false));
  },[]);
  useEffect(()=>{if(!runtime.NATIVE)return;const interval=setInterval(()=>{if(!document.hidden)void refresh();},60_000);const resume=()=>{if(!document.hidden){void refresh();if(accountRef.current?.cookie?.trim())void refreshExtraStatus(false);}};document.addEventListener('visibilitychange',resume);return()=>{clearInterval(interval);document.removeEventListener('visibilitychange',resume);};},[]);
  async function refreshExtraStatus(force=false){
    const active=accountRef.current;
    if(!runtime.NATIVE||!active?.cookie?.trim()||authBusy.current)return undefined;
    if(!force&&Date.now()-lastStatusCheck.current<5*60_000)return active.services;
    const ticket=++statusTicket.current;
    // Status is transient. A delayed probe must never persist an older login or model snapshot.
    const apply=(services?:runtime.ExtraLoginStatus)=>{
      if(ticket!==statusTicket.current||active!==accountRef.current)return;
      const updated={...active,services};
      current.current=updated;accountRef.current=updated;setAccount(updated);
    };
    try{
      const status=await runtime.api<runtime.ExtraLoginStatus>('extraLoginStatus');
      if(ticket!==statusTicket.current||active!==accountRef.current)return undefined;
      const services={...status,checkedAt:Date.now()};
      lastStatusCheck.current=services.checkedAt;apply(services);return services;
    }catch{apply();lastStatusCheck.current=0;return undefined;}
  }
  const term=studyPreferences(state.study).term;
  useEffect(()=>{if(runtime.NATIVE&&account&&readyScope===uiKey(account))void refresh();},[term,readyScope]);
  useEffect(()=>{
    if(!runtime.NATIVE||!account||readyScope!==uiKey(account)||state.syncedAt===0)return;
    void writeWorkspaceSnapshot(uiKey(account),{...state,downloads:[]});
    const prefs=studyPreferences(state.study),scope=reminderScope(state.assignments,courses,prefs,Date.now());
    const scopedCourses=coursesForTerm(courses,prefs.term,Date.now()).filter(c=>!prefs.hiddenCourses.includes(c.id));
    const courseIds=scopedCourses.map(c=>c.id);
    const courseSections=Object.fromEntries(scopedCourses.flatMap(c=>{const ids=(c as Course&{canvasSectionIds?:number[]}).canvasSectionIds;return Array.isArray(ids)?[[c.id,ids]]:[]}));
    const signature=JSON.stringify([account.accountId,account.identityId,scope.map(a=>[a.id,a.dueAt,a.submission,a.deadlineUncertain]),state.settings,prefs,courseIds]);
    if(signature!==previousReminders.current){previousReminders.current=signature;reminderQueue.current=reminderQueue.current.catch(()=>{}).then(()=>runtime.refreshReminders(account.accountId,scope,state.settings,{identityId:account.identityId,courseIds,courseSections,ignoredIds:[...prefs.ignoredAssignments,...prefs.hiddenAssignments],termSelection:prefs.term})).then(()=>{window.dispatchEvent(new Event('canvas-android-notifications'));}).catch(e=>{previousReminders.current='';setError(String(e));});}
  },[account,state,courses,readyScope]);
  useEffect(()=>{
    if(!runtime.NATIVE||!account)return;
    let stopped=false,running=false,again=false;let timer:ReturnType<typeof setTimeout>|undefined;
    const poll=async()=>{if(stopped||running||document.hidden)return;running=true;clearTimeout(timer);try{
      const {tasks}=await runtime.native<{tasks:runtime.NativeTask[]}>('listDownloads');
      if(stopped||current.current?.accountId!==account.accountId)return;
      const downloads=tasks.filter(task=>!task.preview);
      setState(s=>JSON.stringify(s.downloads)===JSON.stringify(downloads)?s:{...s,downloads});
      if(tasks.some(t=>['running','queued','waiting'].includes(t.status)))timer=setTimeout(poll,1500);
    }catch(e){if(!stopped)setError(String(e));}finally{running=false;if(again&&!stopped){again=false;clearTimeout(timer);timer=setTimeout(poll,0);}}};
    void poll();const resume=()=>{if(!document.hidden)void poll();else clearTimeout(timer);};
    const changed=()=>{if(running)again=true;else void poll();};
    window.addEventListener('canvas-download-changed',changed);document.addEventListener('visibilitychange',resume);
    return()=>{stopped=true;clearTimeout(timer);window.removeEventListener('canvas-download-changed',changed);document.removeEventListener('visibilitychange',resume);};
  },[account]);
  async function files(course:Course,force=false){
    const store=cache.current,generation=epoch.current;if(!store)return;
    const key=`files:${course.id}`,cached=store.peek<Course['files']>(key);
    if(cached)setCourses(cs=>cs.map(c=>c.id===course.id?{...c,files:cached,filesLoaded:true}:c));
    if(!force&&store.isFresh(key,CACHE_TTL.files))return cached;
    const hasList=!runtime.NATIVE||Array.isArray(cached)||course.files.length>0;
    if(!hasList)setCourses(cs=>cs.map(c=>c.id===course.id?{...c,fileLoading:true,fileError:undefined}:c));
    try{const result=await store.get(key,CACHE_TTL.files,()=>runtime.loadFiles(course),force);if(generation===epoch.current){setCourses(cs=>cs.map(c=>c.id===course.id?{...c,files:result,filesLoaded:true,fileLoading:false,fileError:undefined}:c));return result;}}
    catch(e){if(generation===epoch.current)setCourses(cs=>cs.map(c=>c.id===course.id?{...c,fileLoading:false,fileError:String(e)}:c));throw e;}
  }
  async function acceptCookie(cookie:string){
    const active=accountRef.current;
    if(!active?.token)throw Error('请先连接 Canvas Token');
    if(authBusy.current)throw Error('正在验证账号，请稍候');
    authBusy.current=true;statusTicket.current++;setBusy(true);
    try{
      const result=await runtime.acceptExtraCookie(active,cookie);
      if(accountRef.current!==active)throw Error('账号已切换，请重新认证');
      const stored=savedRef.current;
      const next={...stored,accounts:[...stored.accounts.filter(a=>a.accountId!==active.accountId),result.account]};
      try{await runtime.saveSettings(next)}catch{
        await runtime.restoreSession(active);throw Error('新登录未能保存，已恢复原账号，请重新验证');
      }
      accountRef.current=result.account;setAccount(result.account);current.current=result.account;
      lastStatusCheck.current=Date.now();remember(next);setError('');return result;
    }finally{authBusy.current=false;setBusy(false)}
  }
  async function login(url?:string){
    const active=accountRef.current;
    if(!active?.token)throw Error('请先连接 Canvas Token');
    const result=await runtime.native<{cookie:string}>('openLogin',url?{url}:{fresh:true});
    if(active.accountId!==accountRef.current?.accountId||active.identityId!==accountRef.current?.identityId)throw Error('账号已切换，请重新认证');
    return acceptCookie(result.cookie);
  }
  async function videos(course:Course,force=false){
    const store=cache.current,generation=epoch.current;if(!store)return[];const key=`videos:${course.id}`;
    const cached=store.peek<runtime.Recording[]>(key);setRecordings(cached||[]);
    if(!runtime.NATIVE)setBusy(true);setRecordingsBusy(true);try{const result=await store.get(key,CACHE_TTL.recordings,()=>runtime.loadRecordings(course),force);if(generation===epoch.current)setRecordings(result);return result;}finally{if(generation===epoch.current){setRecordingsBusy(false);if(!runtime.NATIVE)setBusy(false);}}
  }
  async function loadMaterials(recording:runtime.Recording,force=false){const store=cache.current,generation=epoch.current;if(!store)throw Error('请先连接账号');const key=`materials-v3:${recording.source}:${recording.id}`;setMaterials(store.peek(key)||null);const result=await store.get(key,CACHE_TTL.materials,()=>runtime.materialText(recording),force);if(generation===epoch.current)setMaterials(result);return result;}
  function peekMaterials(recording:runtime.Recording){return cache.current?.peek<Awaited<ReturnType<typeof runtime.materialText>>>(`materials-v3:${recording.source}:${recording.id}`)||null;}
  async function activateLocal(stored:runtime.SavedSettings,migrateLegacy=true){
    const localConfig=localAccountConfig(stored);
    const next={currentId:'@local',accounts:[...stored.accounts.filter(a=>a.accountId!=='@local'),localConfig]};
    await runtime.saveSettings(next);remember(next);
    await activate(localConfig,migrateLegacy);
    void runtime.restoreSession(localConfig).catch(()=>{});
  }
  async function switchToLocal(){
    setBusy(true);setError('');
    try{await activateLocal(savedRef.current);}
    catch(e){setError(`切换本机个人空间失败：${String(e)}`);await activate(localAccountConfig(savedRef.current),true).catch(()=>{});}
    finally{setBusy(false);}
  }
  async function logout(){
    if(!runtime.NATIVE){
      const old=accountRef.current;if(!old)return;const scope=accountScope(old),prefixes=rememberedAccountPrefixes(scope,old);window.dispatchEvent(new CustomEvent('canvas-account-logout',{detail:{scope}}));hydrated.current=false;setReadyScope('');epoch.current++;cache.current?.close();cache.current=null;await Promise.allSettled([runtime.native('clearAccount',{accountId:old.accountId}),runtime.clearSession(),deleteWorkspaceSnapshot(uiKey(old)),...['documentEvidence','conversation','schedule','studyDocument','studyNote','examTask','homeworkReview','wrongAnswer','androidStudySyncMeta','androidStudyNoteDeletion','androidStudyConversationDeletion',studyPreferenceKind].map(kind=>deleteWorkspaceRecords(scope,kind)),...['uiState','uiScroll'].map(kind=>deleteWorkspaceRecordsForScopePrefixes(prefixes,kind)),clearLegacyConversations(scope),clearLegacyStudyLibrary(scope)]);clearRememberedAccountState(scope,old);const stored=savedRef.current;const next={...stored,currentId:'',accounts:stored.accounts.filter(a=>a.accountId!==old.accountId)};await runtime.saveSettings(next);remember(next);accountRef.current=null;setAccount(null);current.current=null;setState(empty());setCourses([]);setRecordings([]);setMaterials(null);setName('尚未连接账号');location.reload();
      return;
    }
    setBusy(true);
    try{
      const old=accountRef.current;
      if(old){
        const scope=accountScope(old),prefixes=rememberedAccountPrefixes(scope,old);window.dispatchEvent(new CustomEvent('canvas-account-logout',{detail:{scope}}));hydrated.current=false;setReadyScope('');epoch.current++;cache.current?.close();cache.current=null;
        const settled=(task:()=>unknown)=>Promise.resolve().then(task).catch(()=>{});
        await Promise.allSettled([settled(()=>runtime.native('clearAccount',{accountId:old.accountId})),settled(()=>runtime.clearSession()),settled(()=>deleteWorkspaceSnapshot(uiKey(old))),...['documentEvidence','conversation','schedule','studyDocument','studyNote','examTask','homeworkReview','wrongAnswer','androidStudySyncMeta','androidStudyNoteDeletion','androidStudyConversationDeletion',studyPreferenceKind].map(kind=>settled(()=>deleteWorkspaceRecords(scope,kind))),...['uiState','uiScroll'].map(kind=>settled(()=>deleteWorkspaceRecordsForScopePrefixes(prefixes,kind))),settled(()=>clearLegacyConversations(scope)),settled(()=>clearLegacyStudyLibrary(scope))]);
        clearRememberedAccountState(scope,old);
      }
      const stored=savedRef.current,accounts=stored.accounts.filter(a=>a.accountId!==old?.accountId);
      setCourses([]);setRecordings([]);setMaterials(null);
      await activateLocal({...stored,accounts},true);
    }catch(e){setError(`退出账号后恢复本机空间失败：${String(e)}`);}
    finally{setBusy(false);}
  }
  async function model(config:runtime.AccountConfig){const active=accountRef.current;if(!active||authBusy.current||active.accountId!==config.accountId)throw Error('请等待账号验证完成');config={...config,token:active.token,cookie:active.cookie,services:active.services};statusTicket.current++;await runtime.restoreSession(config);const stored=savedRef.current;const next={...stored,accounts:[...stored.accounts.filter(a=>a.accountId!==config.accountId),config]};await runtime.saveSettings(next);remember(next);accountRef.current=config;setAccount(config);current.current=config;}
  function markSubmission(id:string,receipt:Record<string,any>){confirmed.current.set(id,Date.now());setState(s=>({...s,assignments:s.assignments.map(a=>a.id===id?{...a,submission:receipt.submitted_at?(receipt.late?'late':'submitted'):receipt.workflow_state==='unsubmitted'?'unsubmitted':'unknown',submittedAt:receipt.submitted_at?Date.parse(receipt.submitted_at):undefined,submittedFiles:(receipt.attachments||[]).map((f:Record<string,any>)=>assignmentFile(f)).filter((f:CourseFile|undefined):f is CourseFile=>!!f),attachments:(receipt.attachments||[]).map((f:Record<string,string>)=>f.display_name||f.filename)}:a)}));}
  return {state,setState,editStudy,courses,account,saved,name,starting,error,setError,busy:busy||progress!==null,recordingsBusy,progress,refresh,refreshExtraStatus,connect,files,login,acceptCookie,videos,recordings,materials,loadMaterials,peekMaterials,logout,switchToLocal,model,markSubmission};
}
