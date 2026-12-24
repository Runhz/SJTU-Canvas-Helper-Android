import {prepareSave} from './downloadFolder';
import {assignmentFile,requirementFiles} from './assignmentFiles';
import { Channel, invoke, isTauri } from '@tauri-apps/api/core';
import type { AgentTraceState, ClientToolRequest } from './agent/types';
import { courses as demoCourses, HOUR, type Assignment, type Course, type CourseFile, type ReminderSettings } from './domain';
import {normalizeSubtitleLines,subtitleTime,type SubtitleLine} from './study';
import {VideoSession} from './videoSession';

// The Windows Canvas 随行 build uses the same interaction model as Android,
// while keeping its preview data isolated until a desktop-native service bridge
// is wired. Android keeps the real native bridge by using the default mode.
export const NATIVE = isTauri();
export const NO_DEADLINE = 8_640_000_000_000_000;
export interface ExtraLoginStatus { jaccount:boolean;canvas:boolean;legacy:boolean;cloud:boolean;checkedAt:number }
export interface AccountConfig { contextWindowTokens?:number;reasoningEffort?:string; embeddingUrl?:string;embeddingKey?:string;embeddingModel?:string; accountId: string; token: string; cookie: string; modelKey: string; modelUrl: string; modelName: string; identityId?:string;displayName?:string;aiFileMaxMb?:number;aiContextChars?:number;services?:ExtraLoginStatus }
export interface SavedSettings { currentId: string; accounts: AccountConfig[] }
export interface ImportedFile { name: string; path: string; size: number; mime: string }
export interface NativeTask { preview?:boolean; id:string; name:string; courseId:string; resourceId:string; path:string; status:'running'|'queued'|'waiting'|'completed'|'failed'|'cancelled'; progress:number; reason:number }
export interface Recording { id:string; title:string; courseId:string; source:'canvas'|'videoSpace'|'legacy'; materialsId:number; raw:Record<string,unknown> }
let downloadSnapshot:NativeTask[]=[];
const downloadSubscribers=new Set<(tasks:NativeTask[])=>void>();
export const currentDownloads=()=>downloadSnapshot;
export function subscribeDownloads(listener:(tasks:NativeTask[])=>void){downloadSubscribers.add(listener);return()=>{downloadSubscribers.delete(listener);};}
export const native = async<T=unknown>(method:string,args:Record<string,unknown>={}):Promise<T> => {
  if(NATIVE&&['exportFile','enqueueDownload','sandboxWriteFile','sandboxExportFile'].includes(method))await prepareSave(method,args,op=>invoke('native_call',{method:op,args:{}}));
  const result=await invoke<T>('native_call',{method,args});
  if(method==='listDownloads'){downloadSnapshot=(result as {tasks:NativeTask[]}).tasks||[];downloadSubscribers.forEach(listener=>listener(downloadSnapshot));}
  if(method==='retryTransfer'||method==='enqueueDownload'||method==='cancelDownload'||method==='deleteDownload')window.dispatchEvent(new Event('canvas-download-changed'));
  return result;
};
let sessionReady:Promise<unknown>=Promise.resolve();
let currentCanvasUserId='';
const courseSections=new Map<string,Set<number>>();
const courseTermStarts=new Map<number,number>();
function bindSession<T>(task:Promise<T>,previous:Promise<unknown>,onSuccess?:(value:T)=>void){
  const tracked=task.then(value=>{onSuccess?.(value);return value;});
  sessionReady=tracked;
  return tracked.catch(error=>{if(sessionReady===tracked)sessionReady=previous.catch(()=>undefined);throw error;});
}
export function rememberCourseScopes(courses:readonly Course[]){
  for(const course of courses as Array<Course&{canvasSectionIds?:unknown}>){
    if(!Array.isArray(course.canvasSectionIds))continue;
    courseSections.set(String(course.id),new Set(course.canvasSectionIds.map(Number).filter(Number.isSafeInteger)));
  }
}
const videoSession=new VideoSession(()=>invoke('canvas_request',{action:'videoLogin',args:{}}));
const videoActions=new Set(['videos','videoInfo','videoSpaceCourses','videoSpaceVideos','subtitles','slides','videoDownloadPlan']);
export const api = async<T=unknown>(action:string,args:Record<string,unknown>={}):Promise<T> => {
  await sessionReady;
  const run=()=>invoke<T>('canvas_request',{action,args});
  return videoActions.has(action)?videoSession.request(run):run();
};
const text = (html:unknown) => { const doc=new DOMParser().parseFromString(typeof html==='string'?html:'','text/html');return doc.body.textContent||''; };
const asRecord=(v:unknown):Record<string,any> => v&&typeof v==='object'?v as Record<string,any>:{};
// Android 10 can ship Chromium 74, before Promise.allSettled; keep native runtime compatible.
export function settleAll<T>(promises:Promise<T>[]):Promise<PromiseSettledResult<T>[]>{
  return Promise.all(promises.map(p=>p.then(value=>({status:'fulfilled' as const,value}),reason=>({status:'rejected' as const,reason}))));
}
export const blankAccount=():AccountConfig=>({accountId:'我的账号',token:'',cookie:'',modelKey:'',modelUrl:'https://api.deepseek.com/v1',modelName:'deepseek-flash'});
export function normalizeCanvasToken(raw:string){
  const token=raw.trim().replace(/^Bearer\s+/i,'').replace(/[\s\u200b\ufeff]/g,'');
  if(!/^[A-Za-z0-9_~.\-]{1,4096}$/.test(token))throw new Error('Token 格式不正确，请只粘贴访问令牌，不要包含说明文字');
  return token;
}
export async function configure(config:AccountConfig){videoSession.reset();const previous=sessionReady,task=invoke<{id:number;name:string}>('configure_session',{config:{...config,token:normalizeCanvasToken(config.token)}});return bindSession(task,previous,me=>{currentCanvasUserId=String(me.id);});}
export async function restoreSession(config:AccountConfig){videoSession.reset();const previous=sessionReady,task=config.accountId==='@local'?invoke('restore_session',{config:{...config,token:'',cookie:'',webCookies:{}}}):native<{webCookies?:Record<string,string>}>('resumeWebSession',{accountId:config.accountId}).catch(()=>({webCookies:{}})).then(saved=>invoke('restore_session',{config:{...config,token:normalizeCanvasToken(config.token),webCookies:saved.webCookies||{}}}));return bindSession(task,previous,()=>{currentCanvasUserId=config.accountId==='@local'?'':String(config.identityId||'');});}
export async function savedSettings(){return native<SavedSettings>('loadSettings');}
export async function saveSettings(settings:SavedSettings){await native('saveSettings',{settings});}
export async function clearSession(){videoSession.reset();currentCanvasUserId='';courseSections.clear();courseTermStarts.clear();const task=invoke('clear_session');sessionReady=task;await task;}
export async function startQrLogin(){return invoke<{uuid:string;websocketUrl:string}>('start_qr_login');}
export async function finishQrLogin(uuid:string){return invoke<{cookie:string}>('finish_qr_login',{uuid});}
export async function invokeCancelQr(uuid?:string){await invoke('cancel_qr_login',{uuid:uuid||null});}
export async function loadDashboard(onCourses?:(courses:Course[])=>void,onProgress?:(done:number,total:number)=>void){
  if(!currentCanvasUserId){try{const me=await api<{id?:number|string}>('me');if(me?.id!==undefined&&me?.id!==null)currentCanvasUserId=String(me.id);}catch{/* Identity lookup must not block dashboard loading. */}}
  const rawCourses=(await api<Record<string,any>[]>('courses')).filter(c=>c?.term===undefined||Number(c?.term?.id)>0);
  const courses:Course[]=rawCourses.map(mapCourse);
  const assignments:Assignment[]=[];
  const failedCourseIds:string[]=[];onCourses?.(courses);onProgress?.(0,courses.length);
  // Isolate course failures; the hook preserves previous results for failed courses.
  for(let offset=0;offset<courses.length;offset+=3){
    const batch=courses.slice(offset,offset+3);
    const results=await settleAll(batch.map(async c=>{
      const raw=await api<Record<string,any>[]>('assignments',{courseId:Number(c.id)});
      return raw.map(a=>mapAssignment(c.id,a));
    }));results.forEach((r,i)=>r.status==='fulfilled'?assignments.push(...r.value):failedCourseIds.push(batch[i].id));
    onProgress?.(Math.min(offset+3,courses.length),courses.length);
  }
  return {courses,assignments,failedCourseIds};
}
export function mapCourse(c:Record<string,any>,i=0):Course{
  const term=c.term;
  const startMs=term?.start_at?parseCanvasTimestamp(term.start_at):NaN;
  if(Number.isFinite(startMs)&&Number(c.id)>0)courseTermStarts.set(Number(c.id),startMs);
  const sectionIds=Array.isArray(c.enrollments)?[...new Set<number>(c.enrollments.map((e:Record<string,any>)=>Number(e?.course_section_id??e?.courseSectionId)).filter(Number.isSafeInteger))]:undefined;
  const course={id:String(c.id),name:c.name||c.course_code||'未命名课程',code:c.course_code||'',teacher:c.teachers?.map((t:Record<string,string>)=>t.display_name).join('、')||'',color:demoCourses[i%4].color,glyph:demoCourses[i%4].glyph,files:[],term:Number(term?.id)>0?{id:String(term.id),name:term.name||'学期未标注',startAt:Number.isFinite(startMs)?startMs:undefined,endAt:term.end_at?Date.parse(term.end_at):undefined}:undefined,...(sectionIds?{canvasSectionIds:sectionIds}:{})} as Course&{canvasSectionIds?:number[]};
  if(sectionIds)courseSections.set(course.id,new Set(sectionIds));
  return course;
}
function parseCanvasTimestamp(value:unknown):number{
  if(value===null||value===undefined||value==='')return NaN;
  if(typeof value==='number'){
    if(!Number.isFinite(value))return NaN;
    return value>=1e8&&value<=1e11?value*1000:value;
  }
  const raw=String(value).trim();
  if(!raw||raw==='null')return NaN;
  if(/^\d+(\.\d+)?$/.test(raw))return parseCanvasTimestamp(Number(raw));
  const parsed=Date.parse(raw);
  return Number.isFinite(parsed)?parsed:NaN;
}
export function setLocalDueOverride(assignmentId:string|number,tsMs:number|null):void{
  try{
    const key=`yansi-local-due-v1:${String(assignmentId)}`;
    if(tsMs===null||!Number.isFinite(tsMs))localStorage.removeItem(key);
    else localStorage.setItem(key,String(tsMs));
  }catch{/* Private mode or disabled storage. */}
}
function localDueOverride(courseId:string,assignmentId:unknown):number|undefined{
  try{
    for(const key of [`yansi-local-due-v1:${courseId}:${assignmentId}`,`yansi-local-due-v1:${assignmentId}`]){
      const raw=localStorage.getItem(key);
      if(raw===null||raw==='')continue;
      const value=Number(raw);
      if(Number.isFinite(value)&&value>0)return value>=1e8&&value<=1e11?value*1000:value;
    }
    return undefined;
  }catch{return undefined;}
}
export function applyLocalDueOverride(item:Assignment):Assignment{
  const rawId=typeof item.id==='string'&&item.id.includes(':')?item.id.split(':').slice(1).join(':'):item.id;
  const courseId=typeof item.id==='string'&&item.id.includes(':')?item.id.split(':')[0]:item.courseId;
  const override=localDueOverride(String(courseId||''),rawId);
  if(override===undefined)return item;
  return {
    ...item,
    platformDueAt:item.platformDueAt??item.dueAt,
    dueAt:override,
    customDueAt:override,
    deadlineUncertain:false,
    deadlineNote:'已使用本机自定义提醒时间',
  };
}
function sameCanvasId(left:unknown,right:unknown){
  if(left===null||left===undefined||right===null||right===undefined)return false;
  return String(left)===String(right);
}
function hasDueKey(item:Record<string,any>|undefined):boolean{
  return !!item&&Object.prototype.hasOwnProperty.call(item,'due_at');
}
function dueMsOrNoDeadline(raw:unknown):number{
  const ms=parseCanvasTimestamp(raw);
  return Number.isFinite(ms)?ms:NO_DEADLINE;
}
function effectiveDueValue(courseId:string,a:Record<string,any>):{dueMs:number;uncertain:boolean}{
  const overrides=Array.isArray(a.overrides)?a.overrides as Record<string,any>[]:[];
  const allDates=Array.isArray(a.all_dates)?a.all_dates as Record<string,any>[]:[];
  const sections=courseSections.get(String(courseId));
  const sectionKnown=sections!==undefined;
  const baseDate=allDates.find(item=>item.base===true);
  const baseRaw=baseDate!==undefined&&hasDueKey(baseDate)?baseDate.due_at:(a.due_at??null);
  const baseMs=dueMsOrNoDeadline(baseRaw);
  const basePresent=baseRaw!==null&&baseRaw!==undefined&&Number.isFinite(parseCanvasTimestamp(baseRaw));
  const overrideDueRaw=(ov:Record<string,any>):{present:boolean;raw:unknown}=>{
    if(ov&&Object.prototype.hasOwnProperty.call(ov,'due_at'))return {present:true,raw:ov.due_at};
    const byId=ov.id!==undefined&&ov.id!==null?allDates.find(item=>sameCanvasId(item.id,ov.id)&&item.base!==true):undefined;
    if(byId!==undefined&&hasDueKey(byId))return {present:true,raw:byId.due_at};
    return {present:false,raw:undefined};
  };
  const student=currentCanvasUserId?overrides.find(item=>Array.isArray(item.student_ids)&&item.student_ids.some((id:unknown)=>sameCanvasId(id,currentCanvasUserId))):undefined;
  const section=!student&&sections?overrides.find(item=>{const id=Number(item.course_section_id??item.courseSectionId);return Number.isSafeInteger(id)&&sections.has(id);}):undefined;
  const matched=student||section;
  if(matched){
    const own=overrideDueRaw(matched);
    if(own.present)return {dueMs:dueMsOrNoDeadline(own.raw),uncertain:false};
    return {dueMs:baseMs,uncertain:false};
  }
  const differsFromBase=(raw:unknown)=>{
    if(raw===null||raw===undefined)return basePresent;
    const ms=parseCanvasTimestamp(raw);
    return !Number.isFinite(ms)||ms!==baseMs;
  };
  const canRuleOut=(ov:Record<string,any>):boolean=>{
    const students=Array.isArray(ov.student_ids)?ov.student_ids:[];
    const sectionId=Number(ov.course_section_id??ov.courseSectionId);
    const hasSection=Number.isSafeInteger(sectionId)&&sectionId>0;
    if(sectionKnown&&hasSection&&!sections!.has(sectionId))return true;
    if(currentCanvasUserId&&students.length>0&&!students.some((id:unknown)=>sameCanvasId(id,currentCanvasUserId))&&(!hasSection||sectionKnown))return true;
    return false;
  };
  const unknownOverride=overrides.some(ov=>{
    const due=overrideDueRaw(ov);
    if(!due.present||!differsFromBase(due.raw))return false;
    return !canRuleOut(ov);
  });
  if(unknownOverride)return {dueMs:baseMs,uncertain:true};
  if(sectionKnown||overrides.length===0)return {dueMs:baseMs,uncertain:false};
  const unknownAllDate=allDates.some(d=>d.base!==true&&hasDueKey(d)&&differsFromBase(d.due_at));
  if(overrides.length>0&&unknownAllDate&&sectionKnown===false)return {dueMs:baseMs,uncertain:true};
  return {dueMs:baseMs,uncertain:false};
}
export function mapAssignment(courseId:string,a:Record<string,any>):Assignment{
  const sub=asRecord(a.submission);
  const submitted=Boolean(sub.submitted_at)&&sub.workflow_state!=='unsubmitted';
  const resolved=effectiveDueValue(courseId,a),platformDueAt=resolved.dueMs;
  let dueAt=platformDueAt,deadlineUncertain=resolved.uncertain,deadlineNote:string|undefined=deadlineUncertain?'存在未确认归属的截止时间调整，暂未确认你是否适用，未计入逾期，请核对 Canvas 原页面':undefined;
  let customDueAt:number|undefined;
  const inlineTermStart=a.course?.term?.start_at??a.term?.start_at;
  const inlineStartMs=parseCanvasTimestamp(inlineTermStart);
  const termStartMs=Number.isFinite(inlineStartMs)?inlineStartMs:courseTermStarts.get(Number(courseId));
  const createdAtMs=parseCanvasTimestamp(a.created_at);
  if(!submitted&&dueAt>0&&dueAt<1e15){
    const beforeTerm=termStartMs!==undefined&&termStartMs>0&&dueAt<termStartMs;
    const beforeCreated=createdAtMs>0&&dueAt<createdAtMs-30*86400000;
    if(beforeTerm||beforeCreated){
      deadlineUncertain=true;
      const d=new Date(dueAt),dateLabel=`${d.getFullYear()}/${d.getMonth()+1}/${d.getDate()}`;
      deadlineNote=`平台截止时间为 ${dateLabel}，早于本学期开学时间或作业创建时间，疑似教师年份填写有误；未计入逾期，请核对 Canvas 原页面`;
    }
  }
  const localOverride=localDueOverride(courseId,a.id);
  if(localOverride!==undefined){dueAt=localOverride;customDueAt=localOverride;deadlineUncertain=false;deadlineNote='已使用本机自定义提醒时间';}
  return {requirementFiles:requirementFiles(a.description,a.attachments),submittedFiles:(Array.isArray(sub.attachments)?sub.attachments:[]).map((f:Record<string,any>)=>assignmentFile(f)).filter((f):f is NonNullable<typeof f>=>!!f),id:`${courseId}:${a.id}`,courseId,title:a.name||'未命名作业',description:text(a.description)||'这项作业没有文字说明，请在课程平台核对完整要求。',dueAt,submission:submitted?(sub.late?'late':'submitted'):a.submission?'unsubmitted':'unknown',submittedAt:sub.submitted_at?Date.parse(sub.submitted_at):undefined,attachments:sub.attachments?.map((f:Record<string,any>)=>f.display_name||f.filename),allowedExtensions:a.allowed_extensions||[],uploadAllowed:a.submission_types?.includes('online_upload')===true,locked:a.locked_for_user===true,htmlUrl:a.html_url,platformDueAt,deadlineUncertain,...(deadlineNote!==undefined?{deadlineNote}:{}),...(customDueAt!==undefined?{customDueAt}:{})} as Assignment;
}
export async function loadFiles(course:Course):Promise<CourseFile[]>{
  const files=await api<Record<string,any>[]>('files',{courseId:Number(course.id)});
  return files.map(f=>({id:String(f.id),name:f.display_name||f.filename,size:f.size>1048576?`${(f.size/1048576).toFixed(1)} MB`:`${Math.ceil((f.size||0)/1024)} KB`,kind:(f.display_name||f.filename||'').split('.').pop().toUpperCase(),updated:f.updated_at?new Date(f.updated_at).toLocaleDateString('zh-CN'):'',raw:{id:f.id,size:f.size,updatedAt:f.updated_at,mime:f['content-type']}}));
}
export async function enqueueFile(file:CourseFile,courseId:string,accountId:string){
  const plan=await api<Record<string,unknown>>('downloadPlan',{file:file.raw});
  const requiredAfter=Date.parse(String(plan.updatedAt||''));
  return native('enqueueDownload',{...plan,resourceId:String(plan.resourceId),accountId,courseId,...(typeof plan.size==='number'?{expectedSize:plan.size}:{}),...(Number.isFinite(requiredAfter)&&requiredAfter>0?{requiredAfter}:{})});
}
export async function refreshReminders(accountId:string,assignments:Assignment[],settings:ReminderSettings,scope:Record<string,unknown>={}){
  await native('syncReminders',{accountId,assignments,settings,...scope,syncedAt:Date.now()});
}
export async function pickAttachments(){return (await native<{files:ImportedFile[]}>('pickFiles')).files;}
export async function submitAssignment(item:Assignment,files:ImportedFile[]){
  if(!item.uploadAllowed||item.locked)throw new Error('该作业不支持附件提交或已锁定，请在课程平台核对');
  if(files.some(f=>f.size===0))throw new Error('请选择有内容的附件');
  if(item.allowedExtensions?.length&&files.some(f=>!item.allowedExtensions!.includes(f.name.split('.').pop()?.toLowerCase()||'')))throw new Error(`附件格式要求：${item.allowedExtensions.join('、')}`);
  const id=Number(item.id.split(':')[1]);
  return invoke<{status:'submitted'|'unknown';message?:string;receipt?:Record<string,any>}>('submit_work',{courseId:Number(item.courseId),assignmentId:id,paths:files.map(f=>f.path)});
}
export async function acceptExtraCookie(account:AccountConfig,cookie:string){
  const next={...account,cookie};
  try{
    const me=await configure(next);
    if(account.identityId&&String(me.id)!==account.identityId)throw Error('账号身份已变化，请重新连接 Canvas');
    const status=await api<ExtraLoginStatus>('extraLoginStatus');
    if(!(status.jaccount||status.canvas||status.legacy||status.cloud))throw Error('新登录未通过官方验证，请重新登录');
    next.services={...status,checkedAt:Date.now()};
    return {account:next,video:status.canvas||status.legacy,cloud:status.cloud};
  }catch(error){
    await restoreSession(account);
    throw error;
  }
}
export async function verifyServices(account:AccountConfig,url?:string){
  const result=await native<{cookie:string}>('openLogin',url?{url}:{});
  return acceptExtraCookie(account,result.cookie);
}
export async function loadRecordings(course:Course):Promise<Recording[]>{
  const values=await api<Record<string,any>[]>('videos',{courseId:Number(course.id)});
  return values.map(v=>({id:String(v.videoId||v.video_id||v.id),title:v.videoName||v.video_name||v.title||'课堂录播',courseId:course.id,source:v.source||'canvas',materialsId:v.materialCourseId||v.material_course_id||v.courseId||v.course_id||0,raw:{}}));
}
export async function recordingTracks(recording:Recording){
  const info=await api<Record<string,any>>('videoInfo',{source:recording.source,canvasCourseId:Number(recording.courseId),videoId:recording.id});
  const tracks=(info.videoPlayResponseVoList||info.video_play_response_vo_list||[]).map((t:Record<string,any>)=>({url:t.rtmpUrlHdv||t.rtmp_url_hdv,headers:{Referer:recording.source==='canvas'?'https://v.sjtu.edu.cn/':'https://courses.sjtu.edu.cn/'}}));
  if(!tracks.length)throw new Error('这段录播暂无可播放机位');return tracks;
}
export async function playRecording(recording:Recording,positionMs?:number){
  const tracks=await recordingTracks(recording);await native('openPlayer',{tracks,title:recording.title,resourceId:`${recording.source}:${recording.id}`,...(positionMs===undefined?{}:{positionMs})});
}
export async function enqueueRecording(recording:Recording,accountId:string,track=0){
  const plan=await api<Record<string,unknown>>('videoDownloadPlan',{source:recording.source,canvasCourseId:Number(recording.courseId),videoId:recording.id,track,name:`${recording.title} · 机位${track+1}.mp4`});
  const referer=recording.source==='legacy'?'https://courses.sjtu.edu.cn/':'https://v.sjtu.edu.cn/';
  return native('enqueueDownload',{...plan,headers:{...(asRecord(plan.headers)),Referer:referer},accountId,courseId:recording.courseId,resourceId:`${recording.source}:${recording.id}:${track}`});
}
export interface ModelSample {
  completedAt?:number;
  id:string; model:string; input:number; output:number; cached?:number;
  first:number|null; elapsed:number; decodeSeconds?:number; reasoningTokens?:number; estimated:boolean;
}
export interface ContextUsageUpdate {
  usedTokens:number; windowTokens:number; estimated?:boolean; compressed?:boolean; parts?:Record<string,number>;
}
export interface ChatMessage {samples?:ModelSample[];role:'user'|'assistant';content:string;reasoning?:string;reasoningMs?:number;trace?:AgentTraceState;activity?:import('./chatActivity').ChatActivity[];id?:string;createdAt?:number;handoffRef?:{id:string;kind:'proposal'|'receipt'}}
export async function ai(mode:string,args:Record<string,unknown>,question:string,onText:(text:string)=>void,history:ChatMessage[]=[],options:{requestId?:string;onPhase?:(s:string)=>void;onReasoning?:(s:string)=>void;onTrace?:(event:Record<string,unknown>)=>void;onClientTool?:(req:ClientToolRequest)=>void;onSample?:(s:ModelSample)=>void;onContextUsage?:(u:ContextUsageUpdate)=>void}={}){
  await sessionReady;
  const key=options.requestId||('task-'+Date.now()+'-'+Math.random());
  const progress=(action:string,phase:string)=>native('taskState',{key,action,phase}).catch(()=>{});
  await progress('start','正在连接模型');
  try {
  let begun=false;
  const channel=new Channel<string>();channel.onmessage=s=>{if(!begun){begun=true;void progress('update','正在生成回答')}onText(s)};
  const phases=new Channel<string>();phases.onmessage=s=>{options.onPhase?.(s);void progress('update',s.includes('工具')?'正在执行工具':'正在处理问题')};
  const reasoning=new Channel<string>();reasoning.onmessage=s=>options.onReasoning?.(s);
  const onTelemetry=new Channel<Record<string,unknown>>();
  onTelemetry.onmessage=event=>{
    if(event?.type==='model_sample'&&event.sample&&typeof event.sample==='object')options.onSample?.(event.sample as ModelSample);
    else if(event?.type==='context_usage'&&typeof event.usedTokens==='number')options.onContextUsage?.(event as unknown as ContextUsageUpdate);
  };
  const basePayload={mode,args,messages:[...history.map(m=>({role:m.role,content:m.content})),{role:'user',content:question}],onChunk:channel,onPhase:phases,onReasoning:reasoning,onTelemetry,requestId:key};
  if(options.onTrace||options.onClientTool){
    const onTrace=new Channel<Record<string,unknown>>();if(options.onTrace)onTrace.onmessage=options.onTrace;
    const onClientTool=new Channel<ClientToolRequest>();if(options.onClientTool)onClientTool.onmessage=options.onClientTool;
    return await invoke<string>('ai_agent_chat',{...basePayload,onTrace,onClientTool});
  }
  return await invoke<string>('ai_chat',basePayload);
  } finally {await progress('done','')}
}
export const agentToolResult=(callId:string,result:unknown)=>invoke('agent_tool_result',{callId,result});
export const agentApprovalReply=(approvalId:string,approved:boolean)=>invoke('agent_approval_reply',{approvalId,approved});
export const generateChatTitle=(question:string,answer:string)=>invoke<string>('ai_title',{question,answer});
export const compactChatHistory=(messages:{role:string;content:string}[],existingSummary?:string,keepLast=8)=>invoke<{summary:string;compactedCount:number}>('ai_compact',{messages,existingSummary:existingSummary??null,keepLast});
export const suggestFollowUps=(question:string,answer:string)=>invoke<string[]>('ai_followups',{question,answer});
export const cancelAi=(requestId:string)=>invoke('cancel_ai',{requestId});
export function readCourseFile(fileId:string,requestId:string,onPhase:(text:string)=>void){const phases=new Channel<string>();phases.onmessage=onPhase;return invoke<{name:string;text:string}>('read_course_file',{fileId:Number(fileId),requestId,onPhase:phases});}
export async function readPreparedFile(path:string,name:string,requestId:string,onPhase:(text:string)=>void){await sessionReady;const phases=new Channel<string>();phases.onmessage=onPhase;return invoke<{name:string;text:string}>('read_prepared_file',{path,name,requestId,onPhase:phases});}
export const modelList=(url:string,key:string)=>invoke<string[]>('list_models',{url,key});
export interface ModelCapabilities { contextTokens:number|null;maxOutputTokens?:number|null;vision:boolean|null;maxFileBytes:number|null;inputTypes:string[] }
export const modelCapabilities=(config:AccountConfig)=>invoke<ModelCapabilities>('model_capabilities',{url:config.modelUrl,key:config.modelKey,model:config.modelName});
export function testModel(config:AccountConfig,onText:(s:string)=>void,onPhase:(s:string)=>void){const onChunk=new Channel<string>();onChunk.onmessage=onText;const phases=new Channel<string>();phases.onmessage=onPhase;return invoke<string>('test_model',{config,requestId:`test-${Date.now()}`,onChunk,onPhase:phases});}
export async function materialText(recording:Recording){
  const info=await api<Record<string,any>>('videoInfo',{source:recording.source,canvasCourseId:Number(recording.courseId),videoId:recording.id});
  const materialsId=info.courId||info.cour_id||recording.materialsId;
  if(!materialsId)throw new Error('该录播未提供字幕与切片资料标识');
  const results=await settleAll<any>([api<Record<string,any>>('subtitles',{courseId:materialsId,canvasCourseId:Number(recording.courseId),source:recording.source}),api<Record<string,any>[]>('slides',{courseId:materialsId,canvasCourseId:Number(recording.courseId),source:recording.source})]);
  if(results.every(r=>r.status==='rejected'))throw new Error('字幕与课件切片均未读取成功，请检查登录状态或稍后重试');
  const [subtitleResult,slidesResult]=results;
  if(subtitleResult.status==='rejected')throw new Error(`字幕读取失败：${String(subtitleResult.reason)}`);
  if(slidesResult.status==='rejected')throw new Error(`课件切片读取失败：${String(slidesResult.reason)}`);
  const subtitle=asRecord(subtitleResult.value),slides=Array.isArray(slidesResult.value)?slidesResult.value:[];
  const parseLines=(value:unknown):SubtitleLine[]=>(Array.isArray(value)?value:[]).map((s:Record<string,any>)=>({bg:Number(s.bg),ed:Number(s.ed),res:String(s.res||'')}));
  const before=normalizeSubtitleLines(parseLines(subtitle.beforeAssemblyList??subtitle.before_assembly_list));
  const lines=before.length?before:normalizeSubtitleLines(parseLines(subtitle.afterAssemblyList??subtitle.after_assembly_list));
  const citation=(ms:number)=>`[${subtitleTime(ms)}](#video=${encodeURIComponent(recording.source+':'+recording.id)}&t=${Math.floor(ms/1000)})`;
  const text=`课堂：${recording.title}\n`+lines.map(s=>`[字幕] ${citation(s.bg)} ${s.res}`).join('\n');
  const hasText=lines.some(line=>line.res.trim());
  return {lines,slides,text:hasText?text:''};
}

export function cloudModeFromUrl(): 'cloud' | 'demo' | 'auto' {
  if (NATIVE || typeof window === 'undefined') return 'demo';
  try {
    const params = new URLSearchParams(window.location.search);
    const mode = params.get('mode');
    if (mode === 'demo' || params.get('demo') === '1') return 'demo';
    if (mode === 'cloud' || params.get('cloud') === '1' || params.has('pack')) return 'cloud';
  } catch {
    // ignore URL parsing errors
  }
  return 'auto';
}

export async function detectCloudBackend(timeoutMs = 1500): Promise<boolean> {
  if (NATIVE || typeof window === 'undefined' || typeof fetch !== 'function') return false;
  if (import.meta.env.VITEST && cloudModeFromUrl() !== 'cloud') return false;
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : undefined;
  try {
    const res = await fetch('./api/v1/healthz', { signal: controller?.signal });
    if (!res.ok) return false;
    const data = await res.json().catch(() => null);
    return data?.status === 'ok';
  } catch {
    return false;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

if(NATIVE)window.addEventListener('mobile-stop',e=>{void cancelAi((e as CustomEvent).detail).catch(()=>{})});
