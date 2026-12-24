import {Modal} from './Modal';
import {BackButton} from './BackButton';
import {EffortControl} from './EffortControl';
import {lecturePayload} from './studyAssist';
import {lectureSlidePayload,type SlideQuestion} from './lectureSlideQuestion';
import {LectureQuestions} from './LectureQuestions';
import { lazy,Suspense,useEffect, useRef, useState } from 'react';
import {indexLecture} from './studyLibrary';
const LectureSlides=lazy(()=>import('./LectureSlides').then(module=>({default:module.LectureSlides})));
const LectureNotebook=lazy(()=>import('./LectureNotebook').then(module=>({default:module.LectureNotebook})));
export interface LectureTarget {id:string;recording:runtime.Recording;positionMs:number;notes?:boolean}
import {InlinePlayer} from './InlinePlayer';
import {LectureSubtitles,selectedLectureText} from './LectureSubtitles';
import {RichAnswer} from './DeferredAnswer';
import {TermFilter} from './StudyControls';
import {ChoicePicker} from './ChoicePicker';
import {coursesForTerm,subtitleExport,subtitleTime} from './study';
import {SubtitleExportDialog} from './SubtitleExportDialog';
import { RefreshCw, History, MessageCircle, ArrowDownToLine, CalendarDays, CheckCircle2, ChevronDown, ChevronRight, ExternalLink, LoaderCircle, LogIn, Play, Plus, Search, Share2, ShieldCheck, Sparkles, Trash2, UploadCloud, Video, X } from 'lucide-react';
import { formatCourseCode } from './study';
import { captureCardOrigin } from './cardTransition';
import { FileTypeBadge } from './fileTypeBadge';
import * as runtime from './runtime';
import { registerBackHandler } from './backStack';
import { formatDate, countdown, statusOf, type Assignment, type DownloadTask, type Course } from './domain';
import type { useLiveCanvas } from './useLiveCanvas';
import {QrLogin} from './QrLogin';
import {ModelCapabilityHint} from './ModelCapabilityHint';
import {loadCloudSandboxConfig,saveCloudSandboxConfig,testCloudSandbox,validateCloudSandboxUrl} from './agent/cloudSandboxConfig';
import {accountScope,defaultLecture,decodeLecture,lectureMemoryKey,useRememberedState,type LectureMemory} from './pageMemory';
import './panelsNativeMotion.css';
type Live=ReturnType<typeof useLiveCanvas>;
export function NativeSyllabus({course}:{course:Course}){
  const [state,setState]=useState<{status:'loading'|'ready'|'error';body:string}>({status:'loading',body:''}),[attempt,setAttempt]=useState(0);
  useEffect(()=>{let active=true;setState({status:'loading',body:''});runtime.api<{syllabus_body:string}>('syllabus',{courseId:Number(course.id)}).then(c=>{if(active){const doc=new DOMParser().parseFromString(c.syllabus_body||'','text/html');setState({status:'ready',body:doc.body.textContent?.trim()||'本课程未提供文字大纲。'});}}).catch(()=>{if(active)setState({status:'error',body:'课程大纲加载失败，请检查网络后重试。'});});return()=>{active=false};},[course.id,attempt]);
  return <article className="syllabus"><h2>课程大纲</h2>{state.status==='loading'?<p className="subtle syllabus-status" role="status"><LoaderCircle size={15} className="spin"/>正在读取课程大纲…</p>:state.status==='error'?<div className="notice amber" role="alert"><p>{state.body}</p><button type="button" className="text-button" onClick={()=>setAttempt(n=>n+1)}><RefreshCw size={14}/>重新加载</button></div>:<p style={{whiteSpace:'pre-wrap'}}>{state.body}</p>}</article>;
}
export function AccountPanel({live,onDone,notify}:{live:Live;onDone:()=>void;notify:(s:string)=>void}){
  const [form,setForm]=useState(live.account?.token?live.account:runtime.blankAccount());
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const [qr,setQr]=useState(false);
  const [switchNote,setSwitchNote]=useState('');
  const [diagnosis,setDiagnosis]=useState('');
  const [checkingStatus,setCheckingStatus]=useState(false);
  const alive=useRef(true);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false};},[]);
  useEffect(()=>{
    if(!qr)return;
    return registerBackHandler(45,()=>{setQr(false);return true;});
  },[qr]);
  useEffect(()=>{
    const onVisibility=()=>{if(!document.hidden)void live.refreshExtraStatus?.(false);};
    document.addEventListener('visibilitychange',onVisibility);
    return()=>document.removeEventListener('visibilitychange',onVisibility);
  },[live.refreshExtraStatus]);
  const connected=Boolean(live.account&&live.account.accountId===form.accountId.trim());
  const baseline=live.account&&live.account.accountId===form.accountId?live.account:undefined;
  const dirty=Boolean(baseline&&(baseline.token!==form.token||baseline.accountId!==form.accountId.trim()));
  const services=connected?live.account?.services:undefined;
  useEffect(()=>{
    if(!connected||!live.account?.cookie?.trim())return;
    setCheckingStatus(true);
    void live.refreshExtraStatus(true).finally(()=>{if(alive.current)setCheckingStatus(false);});
  },[connected,live.account?.accountId,live.account?.cookie]);
  async function recheckStatus(){
    if(!connected||checkingStatus)return;
    setCheckingStatus(true);
    try{
      const next=await live.refreshExtraStatus(true);
      notify(!next?'未能确认登录状态，请检查网络或重新登录':next.jaccount?'服务状态已更新':'jAccount 已失效，请重新登录');
    }finally{if(alive.current)setCheckingStatus(false);}
  }
  async function save(){setBusy(true);setError('');try{const normalized={...form,token:runtime.normalizeCanvasToken(form.token)};await live.connect(normalized);setForm(normalized);notify('Token 已验证，正在同步课程');}catch(e){setError(String(e));}finally{setBusy(false);}}
  async function login(){setBusy(true);setError('');try{const result=await live.login();setForm(result.account);notify(result.account.services?.canvas?'jAccount 和 Canvas 网页会话已验证':'jAccount 已验证，Canvas 网页会话未通过');}catch(e){setError(String(e));}finally{setBusy(false);}}
  async function deepCheck(){
    setBusy(true);setDiagnosis('正在使用当前 Token 检查账号接口…');
    const brief=(reason:unknown)=>{const raw=String((reason as {message?:unknown})?.message??reason??'').replace(/^Error:\s*/,'').trim();return raw.length>46?`${raw.slice(0,46)}…`:raw||'未返回原因';};
    const lines:string[]=[];
    try{const me=await runtime.api<{name?:string}>('me');lines.push(`用户：${me.name||'已验证'} ✓`);}catch(e){lines.push(`用户：${brief(e)}`);}
    try{
      const all=await runtime.api<Record<string,any>[]>('courses');lines.push(`课程：${all.length} 门 ✓`);
      const now=Date.now();
      const current=coursesForTerm(all.map((course,index)=>runtime.mapCourse(course,index)),'current',now)[0];
      if(current){
        try{const items=await runtime.api<Record<string,any>[]>('assignments',{courseId:Number(current.id)});lines.push(`作业（${current.name||current.id}）：${items.length} 项 ✓`);}
        catch(e){lines.push(`作业（${current.name||current.id}）：${brief(e)}`);}
      }
    }catch(e){lines.push(`课程：${brief(e)}`);}
    if(alive.current){setDiagnosis(lines.join('\n'));setBusy(false);}
  }
  if(qr&&connected)return <><BackButton onClick={()=>setQr(false)}>返回认证设置</BackButton><QrLogin acceptCookie={cookie=>live.acceptCookie(cookie)} openOfficial={url=>live.login(url)} notify={notify} onDone={()=>setQr(false)}/></>;
  return <div className="native-form">
    <div className="notice"><ShieldCheck size={18}/><p>仅连接交大本部 oc.sjtu.edu.cn。Token 和登录凭据使用 Android Keystore 加密保存。</p></div>
     {live.account?.token&&<button className="button secondary" disabled={busy} onClick={async()=>{setBusy(true);setError('');try{if(live.switchToLocal){await live.switchToLocal();}else{const existing=live.saved.accounts.find(a=>a.accountId==='@local')||{...runtime.blankAccount(),accountId:'@local',identityId:'local',token:'',cookie:'',displayName:'本机个人空间'};await runtime.saveSettings({currentId:'@local',accounts:[...live.saved.accounts.filter(a=>a.accountId!=='@local'),existing]});}notify('已切回本机个人空间');onDone();}catch(e){setError(String(e));}finally{if(alive.current)setBusy(false);}}}>切回本机个人空间</button>}
    <div className="auth-step"><span>1</span><div><strong>Canvas Token 认证</strong><small>{connected?'已连接 · 课程、作业与资料接口':'用于读取课程、作业与资料'}</small></div>{connected&&<CheckCircle2 size={19}/>}</div>
    {live.saved.accounts.some(a=>a.token)&&<label>已有账号<ChoicePicker label="切换已有账号" value={form.accountId} onChange={id=>{const found=live.saved.accounts.find(a=>a.accountId===id);if(found){setForm(found);setSwitchNote(dirty?'未保存的修改未应用，已载入所选账号配置':'');}}} options={[...live.saved.accounts.filter(a=>a.token).map(a=>({value:a.accountId,label:a.accountId})),...(!live.saved.accounts.some(a=>a.accountId===form.accountId)?[{value:form.accountId,label:form.accountId}]:[])]}/>{dirty&&<small className="form-caption account-dirty-hint">当前表单有未保存修改，切换账号将载入所选账号配置</small>}{switchNote&&<small className="form-caption" role="status">{switchNote}</small>}</label>}
    <label>账号名称<input aria-label="账号名称" value={form.accountId} onChange={e=>setForm({...form,accountId:e.target.value})} autoComplete="off"/></label>
    <label>Canvas Token<input aria-label="Canvas Token" type="password" value={form.token} onChange={e=>setForm({...form,token:e.target.value})} autoComplete="off" placeholder="在本部 Canvas 设置中创建访问令牌"/></label>
    {error&&<div role="alert" className="notice amber">{error}</div>}
    <button className="button primary full" disabled={busy||!form.accountId.trim()||!form.token.trim()} onClick={save}>{busy?<LoaderCircle size={16} className="spin"/>:<CheckCircle2 size={16}/>}验证并连接本部账号</button>
    <button className="text-button" disabled={busy} onClick={async()=>{setBusy(true);setDiagnosis('正在检查本机 HTTPS 连接…');try{const result=await runtime.native<{message:string}>('diagnoseCanvas');setDiagnosis(result.message);}catch{setDiagnosis('网络自检未完成，请重试');}finally{setBusy(false);}}}>网络自检（不发送 Token）</button>
    <button className="text-button" disabled={busy||!connected} onClick={()=>void deepCheck()}>账号接口自检（使用当前 Token）</button>
    {diagnosis&&<div className="notice" role="status" style={{whiteSpace:'pre-line'}}>{diagnosis}</div>}
    {live.progress&&<p className="form-caption" role="status">Token 认证与课程同步分别进行：已检查 {live.progress.done} / {live.progress.total||'…'} 门课程。可继续完成第二步。</p>}
    <div className="auth-step"><span>2</span><div><strong>jAccount 额外认证</strong><small>{checkingStatus?'正在自动核对会话状态…':'Windows 同款扫码认证，或本机官方网页登录'}</small></div>{services?.jaccount&&<CheckCircle2 size={19}/>}</div>
    <div className="auth-service-list">{[{name:'jAccount',ok:services?.jaccount},{name:'Canvas 网页会话',ok:services?.canvas},{name:'旧录播平台会话',ok:services?.legacy},{name:'交大云盘',ok:services?.cloud}].map(s=><div key={s.name}><span>{s.name}</span><strong className={s.ok?'success':'subtle'}>{checkingStatus?'检测中…':s.ok?'已验证':s.ok===false?'未通过':'待验证'}</strong></div>)}</div>
    {connected&&<div className="auth-recheck-row"><button type="button" className="text-button" disabled={checkingStatus||busy} onClick={()=>void recheckStatus()}>{checkingStatus?<LoaderCircle size={14} className="spin"/>:<RefreshCw size={14}/>}重新检测服务状态</button></div>}
    <div className="button-row"><button className="button primary" onClick={()=>setQr(true)} disabled={busy||!connected}>扫码认证</button><button className="button secondary" onClick={login} disabled={busy||!connected}><LogIn size={15}/>{live.account?.cookie?'重新登录 jAccount':'官方网页登录'}</button></div>
    <p className="form-caption">两项认证独立保存。重新登录会打开新的学校登录页，不会清除 Canvas Token、模型配置和本机资料。扫码支持在同一手机保存图片后，用微信从相册识别。</p>
    <div className="button-row"><button className="button secondary" onClick={()=>setForm({...runtime.blankAccount(),accountId:''})} disabled={busy}><Plus size={15}/>新增账号</button><button className="button secondary" onClick={onDone} disabled={busy}>返回学习总览</button></div>
  </div>;
}
export function ModelPanel({live,notify,onDone}:{live:Live;notify:(s:string)=>void;onDone:()=>void}){
  const [form,setForm]=useState(live.account||runtime.blankAccount()),[busy,setBusy]=useState(false),[error,setError]=useState(''),[models,setModels]=useState<string[]>([]),[testText,setTestText]=useState(''),[status,setStatus]=useState('');
  const [loadingModels,setLoadingModels]=useState(false);
  const scope=accountScope(live.account);
  const [sandbox,setSandbox]=useState(()=>loadCloudSandboxConfig(scope));
  const [sandboxStatus,setSandboxStatus]=useState('');
  const [testingSandbox,setTestingSandbox]=useState(false);
  const alive=useRef(true),listVersion=useRef(0);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;listVersion.current++;}},[]);
  if(!live.account)return <div className="notice">请先连接 Canvas 账号，再配置该账号使用的模型服务。</div>;
  async function loadModels(){const version=++listVersion.current;setLoadingModels(true);setError('');try{const ids=await runtime.modelList(form.modelUrl,form.modelKey);if(alive.current&&version===listVersion.current){setModels(ids);setStatus('已获取 '+ids.length+' 个模型');}}catch(e){if(alive.current&&version===listVersion.current)setError(String(e));}finally{if(alive.current&&version===listVersion.current)setLoadingModels(false);}}
  const testResultRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{const el=testResultRef.current;if(el)el.scrollTop=el.scrollHeight;},[testText]);
  async function test(){setBusy(true);setError('');setTestText('');try{const answer=await runtime.testModel(form,s=>{if(alive.current)setTestText(t=>t+s);},s=>{if(alive.current)setStatus(s);});if(alive.current){setTestText(answer);setStatus('流式连接已验证');}}catch(e){if(alive.current)setError(String(e));}finally{if(alive.current)setBusy(false);}}
  const vectorFields=[form.embeddingUrl,form.embeddingModel,form.embeddingKey].map(v=>v?.trim()||'');
  const invalidVector=vectorFields.some(Boolean)&&(!vectorFields.every(Boolean)||!vectorFields[0].startsWith('https://'));
  const invalidLimit=form.contextWindowTokens!==undefined&&(!Number.isInteger(form.contextWindowTokens)||form.contextWindowTokens<1024||form.contextWindowTokens>2000000);
  return <div className="native-form service-form"><section className="service-section"><h3>对话模型</h3><p>使用自己的 Chat Completions 兼容服务。密钥仅保存在本机。</p>
    <label>服务地址<input aria-label="模型服务地址" disabled={busy} value={form.modelUrl} onChange={e=>{listVersion.current++;setLoadingModels(false);setModels([]);setForm({...form,modelUrl:e.target.value,modelKey:''});}} placeholder="https://…/v1" inputMode="url"/></label>
    <label>API Key<input aria-label="模型 API Key" disabled={busy} type="password" autoComplete="off" value={form.modelKey} onChange={e=>{listVersion.current++;setLoadingModels(false);setModels([]);setForm({...form,modelKey:e.target.value});}}/></label>
    <div className="model-discovery"><button className="button secondary" disabled={loadingModels||busy||!form.modelKey.trim()||!form.modelUrl.startsWith('https://')} onClick={()=>void loadModels()}>{loadingModels?<LoaderCircle size={15} className="spin"/>:<RefreshCw size={15}/>}获取模型列表</button><button className="button secondary" disabled={busy||!form.modelKey.trim()||!form.modelName.trim()} onClick={()=>void test()}>{busy?<LoaderCircle size={15} className="spin"/>:<Sparkles size={15}/>}测试流式连接</button></div>
    <div className={`model-picker-slot${models.length?' has-models':''}`}>{!!models.length&&<ChoicePicker label="选择模型" value={form.modelName} onChange={modelName=>setForm({...form,modelName})} options={models.map(value=>({value,label:value}))}/>}</div>
    <label>模型名称<input aria-label="模型名称" disabled={busy} value={form.modelName} onChange={e=>setForm({...form,modelName:e.target.value})}/></label>
    <ModelCapabilityHint config={form}/></section>
    <section className="service-section"><h3>上下文与推理</h3>
      <label>上下文窗口 · Token<input type="number" min="1024" max="2000000" inputMode="numeric" placeholder="自动识别" value={form.contextWindowTokens??''} onChange={e=>setForm({...form,contextWindowTokens:e.target.value?Number(e.target.value):undefined})}/></label>
      {invalidLimit&&<p role="alert">请输入 1,024 至 2,000,000 的整数，或留空使用自动模式。</p>}
      <p>手动值不超过服务声明的上限。未报告容量时，自动模式按 32,000 处理。</p>
      <EffortControl label="思考强度" levels={['low','medium','high','xhigh']} value={(form.reasoningEffort as 'auto'|'low'|'medium'|'high'|'xhigh'|undefined)||'auto'} disabled={busy} onChange={value=>setForm({...form,reasoningEffort:value==='auto'?undefined:value})} variant="mobile"/>
      <p>仅支持 reasoning_effort 的模型可手动调整；服务拒绝时请切回跟随模型。</p>
    </section>
    <details className="service-section embedding-section"><summary>语义记忆 · Embedding API</summary>
      <p>填写后，检索记忆时会将查询和最多 64 条记忆片段发送给此服务。留空仅在本机匹配关键词。</p>
      <label>接口地址<input value={form.embeddingUrl||''} placeholder="https://…/v1" onChange={e=>setForm({...form,embeddingUrl:e.target.value.trim(),embeddingKey:''})}/></label>
      <label>向量模型<input value={form.embeddingModel||''} onChange={e=>setForm({...form,embeddingModel:e.target.value})}/></label>
      <label>独立 API Key<input type="password" autoComplete="off" value={form.embeddingKey||''} onChange={e=>setForm({...form,embeddingKey:e.target.value})}/></label>
    </details>
    {invalidVector&&<p className="notice amber" role="alert">向量配置需要 HTTPS 地址、模型名和独立密钥；也可全部留空使用本机检索。</p>}
    <div className="model-test-dock">{status&&<p role="status" className="model-hint">{status}</p>}{testText&&<div ref={testResultRef} className="model-test-result" role="region" aria-label="模型测试结果"><RichAnswer text={testText}/></div>}</div>
    {error&&<div role="alert" className="notice amber">{error}</div>}
    <button className="button primary full" disabled={busy||invalidLimit||invalidVector||!form.modelKey.trim()||!form.modelName.trim()||!form.modelUrl.startsWith('https://')} onClick={async()=>{setBusy(true);setError('');try{await live.model(form);window.dispatchEvent(new Event('mobile-model-changed'));notify('模型配置已加密保存');onDone();}catch(e){if(alive.current)setError(String(e));}finally{if(alive.current)setBusy(false);}}}>{busy?<LoaderCircle size={16} className="spin"/>:<ShieldCheck size={16}/>}保存模型配置</button>
  </div>;
}

export function NativeDownloadList({tasks,notify}:{tasks:DownloadTask[];notify:(s:string)=>void;scope?:string}){
  const [opening,setOpening]=useState(''),[deleting,setDeleting]=useState<DownloadTask>(),[removing,setRemoving]=useState(false),alive=useRef(true);
  const [confirmRetry,setConfirmRetry]=useState('');
  const timers=useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  const retryTimers=useRef<Map<string,ReturnType<typeof setTimeout>>>(new Map());
  useEffect(()=>{alive.current=true;const timerSet=timers.current,retryMap=retryTimers.current;return()=>{alive.current=false;timerSet.forEach(clearTimeout);timerSet.clear();retryMap.forEach(clearTimeout);retryMap.clear();}},[]);
  const labels={running:'下载中',queued:'等待开始',waiting:'等待网络',completed:'已保存到本地',failed:'失败',cancelled:'已取消'};
  const action=(method:string,task:DownloadTask)=>runtime.native(method,{id:task.id,path:task.path,name:task.name,mime:mime(task.name)}).catch(e=>notify(String(e)));
  function later(fn:()=>void,ms:number){const timer=setTimeout(()=>{timers.current.delete(timer);fn();},ms);timers.current.add(timer);}
  function retryTask(task:DownloadTask){
    const previous=retryTimers.current.get(task.id);if(previous)clearTimeout(previous);
    if(confirmRetry!==task.id){
      setConfirmRetry(task.id);
      const timer=setTimeout(()=>{retryTimers.current.delete(task.id);setConfirmRetry(current=>current===task.id?'':current);},3000);
      retryTimers.current.set(task.id,timer);return;
    }
    retryTimers.current.delete(task.id);setConfirmRetry('');void action('retryTransfer',task);
  }
  async function open(task:DownloadTask){
    if(opening)return;setOpening(task.id);
    try{await action('openFile',task);}finally{if(alive.current)later(()=>{if(alive.current)setOpening('')},700)}
  }
  const subtitle=(task:DownloadTask)=>{
    if(task.status==='completed'){const ext=task.name.includes('.')?task.name.split('.').pop()?.toUpperCase():'';return ext?`${ext} · 本地文件`:'本地文件';}
    return labels[task.status];
  };
  return <>{tasks.map(task=>{
    const done=task.status==='completed';
    return <div
      className={`download-card ${done?'download-card-clickable':''}`}
      key={task.id}
      {...(done?{
        role:'button',
        tabIndex:0,
        'aria-label':`打开 ${task.name}`,
        onClick:()=>{if(!opening)void open(task);},
        onKeyDown:(e:React.KeyboardEvent)=>{if((e.key==='Enter'||e.key===' ')&&!opening){e.preventDefault();void open(task);}},
      }:{})}
    >
      <div className="download-card-main"><FileTypeBadge name={task.name} size="md" /><div><strong>{task.name}</strong><span>{subtitle(task)}</span></div>{done?(opening===task.id?<LoaderCircle size={16} className="spin"/>:<span className="download-open-hint"><ExternalLink size={13}/> 点击打开</span>):<span className="pill gray">{task.status==='running'?`${task.progress}%`:labels[task.status]}</span>}</div>
      {['running','waiting','queued'].includes(task.status)&&<div className="download-progress"><i style={{width:`${task.progress}%`}}/></div>}
      <div className="download-footer"><span>{done?(task.path?.startsWith('public:folder/')?`已保存至 ${task.path.slice(14)}`:task.path?.startsWith('public:')?'已保存至本地 Download/Canvas随行':'已保存至本机（可另存为到公共下载）'):task.reason===-700?'转存失败，请检查目录权限和可用空间':task.status==='failed'?`系统下载未完成（${task.reason||'未知原因'}），请返回资料页刷新后重试`:'系统负责后台传输'}</span>
      {done?<div className="native-download-actions" onClick={e=>e.stopPropagation()}><button type="button" onClick={()=>void action('shareFile',task)} aria-label={`分享 ${task.name}`}><Share2 size={14}/></button><button type="button" onClick={()=>void action('exportFile',task)} aria-label={`另存为 ${task.name}`}><ArrowDownToLine size={14}/></button><button type="button" onClick={()=>setDeleting(task)} aria-label={`删除下载 ${task.name}`}><Trash2 size={14}/>删除</button></div>:<div className="native-download-actions">{task.reason===-700&&<button type="button" className={`download-retry-btn${confirmRetry===task.id?' is-confirming':''}`} aria-label={confirmRetry===task.id?`确认重试 ${task.name}`:`重试转存 ${task.name}`} onClick={()=>retryTask(task)}><span>{confirmRetry===task.id?'确认重试？':'重试转存'}</span></button>}{!['failed','cancelled'].includes(task.status)&&<button type="button" onClick={()=>void action('cancelDownload',task)}>取消</button>}<button type="button" onClick={()=>setDeleting(task)} aria-label={`删除下载 ${task.name}`}><Trash2 size={14}/>删除</button></div>}</div>
    </div>;
  })}{deleting&&<Modal title="删除下载" subtitle={deleting.name} onClose={()=>{if(!removing)setDeleting(undefined)}}><p className="paragraph">{deleting.path?.startsWith('public:folder/')?'只移除记录，下载文件夹中的成品会保留。':['running','queued','waiting'].includes(deleting.status)?'将停止下载并移除本机文件。':'将移除这份本机下载文件。'}课程中的原文件会保留。</p><div className="button-row"><button className="button secondary" disabled={removing} onClick={()=>setDeleting(undefined)}>保留文件</button><button className="button primary" disabled={removing} onClick={async()=>{setRemoving(true);try{await runtime.native('deleteDownload',{id:deleting.id,path:deleting.path,mime:mime(deleting.name)});if(alive.current)setDeleting(undefined)}catch(e){notify(String(e))}finally{if(alive.current)setRemoving(false)}}}>{removing?<LoaderCircle size={15} className="spin"/>:<Trash2 size={15}/>}确认删除</button></div></Modal>}</>;
}
function mime(name:string){const ext=name.split('.').pop()?.toLowerCase();return ({pdf:'application/pdf',docx:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',pptx:'application/vnd.openxmlformats-officedocument.presentationml.presentation',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',zip:'application/zip',mp4:'video/mp4',png:'image/png',jpg:'image/jpeg',txt:'text/plain',srt:'application/x-subrip'} as Record<string,string>)[ext||'']||'application/octet-stream';}

export {NativeAssignmentPanel} from './AssignmentPanel';

export function NativeRecordings({pane='left',fixedCourseId,live,courses,allCourses,term,setTerm,notify,onAi,obscured,target,onTargetHandled}:{fixedCourseId?:string;pane?:'left'|'right';live:Live;courses:Course[];allCourses:Course[];term:string;setTerm:(s:string)=>void;notify:(s:string)=>void;onAi:(context:string,payload?:{mode:string;args:Record<string,unknown>})=>void;obscured:boolean;target?:LectureTarget;onTargetHandled?:()=>void}){
  const [exportRange,setExportRange]=useState(false);
  const [moreExport,setMoreExport]=useState(false);
  const moreExportRef=useRef<HTMLDivElement>(null);
  const [hasVisitedSubtitles,setHasVisitedSubtitles]=useState(false);
  const [memory,setMemory]=useRememberedState(lectureMemoryKey(accountScope(live.account),pane),defaultLecture,decodeLecture);
  function field<K extends keyof LectureMemory>(key:K):[LectureMemory[K],React.Dispatch<React.SetStateAction<LectureMemory[K]>>]{return [memory[key],next=>setMemory(old=>{const value=typeof next==='function'?(next as (value:LectureMemory[K])=>LectureMemory[K])(old[key]):next;return value===old[key]?old:{...old,[key]:value};})];}
  const [courseId,setCourseId]=field('courseId'),[selected,setSelected]=field('selected'),[subQuery,setSubQuery]=field('subQuery'),[section,setSection]=field('section');
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const [loadedCourseId,setLoadedCourseId]=useState('');
  const [materials,setMaterials]=useState<Awaited<ReturnType<typeof runtime.materialText>>|null>(null);
  const [positionMs,setPositionMs]=field('positionMs'),[selectedLines,setSelectedLines]=field('selectedLines'),[subtitleScope,setSubtitleScope]=field('subtitleScope');
  const request=useRef(0),restore=useRef(true),stageRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{if(section==='subtitles')setHasVisitedSubtitles(true);},[section]);
  useEffect(()=>{setHasVisitedSubtitles(false);setMoreExport(false);},[selected?.id]);
  useEffect(()=>{
    if(!moreExport)return;
    const removeBack=registerBackHandler(55,()=>{setMoreExport(false);return true;});
    const onPointerDown=(event:PointerEvent)=>{if(!moreExportRef.current?.contains(event.target as Node))setMoreExport(false);};
    document.addEventListener('pointerdown',onPointerDown);
    return()=>{removeBack();document.removeEventListener('pointerdown',onPointerDown);};
  },[moreExport]);
  const [playerSeek,setPlayerSeek]=useState<{id:string;positionMs:number}>();
  function resetScrollTop(){
    const scroller=stageRef.current?.closest('.app-content') as HTMLElement|null;
    if(scroller){scroller.scrollTop=0;requestAnimationFrame(()=>{scroller.scrollTop=0;});}
  }
  useEffect(()=>{if(!target)return;setCourseId(target.recording.courseId);void choose(target.recording,false,target);onTargetHandled?.();},[target?.id]);
  useEffect(()=>{if(!selected||!materials?.text.trim()||obscured)return;const timer=setTimeout(()=>void indexLecture(accountScope(live.account),selected,materials.lines,materials.slides).catch(()=>{}),500);return()=>clearTimeout(timer)},[selected?.id,materials,obscured]);
  useEffect(()=>{if(target||!allCourses.length)return;if(fixedCourseId&&fixedCourseId!==courseId){if(courses.some(c=>c.id===fixedCourseId))void load(fixedCourseId,false,true);return;}if(courseId&&!courses.some(c=>c.id===courseId)){request.current++;setCourseId('');setSelected(null);setMaterials(null);setBusy(false);return;}if(restore.current&&courseId){restore.current=false;if(selected){const ticket=++request.current;setMaterials(live.peekMaterials(selected));setBusy(true);void live.loadMaterials(selected).then(value=>{if(request.current===ticket)setMaterials(value);}).catch(e=>{if(request.current===ticket)setError(String(e));}).finally(()=>{if(request.current===ticket)setBusy(false);});}else{void load(courseId);}}},[fixedCourseId,term,courses.map(c=>c.id).join(',')]);
  useEffect(()=>()=>{request.current++;},[]);
  useEffect(()=>{
    if(obscured)return;
    return registerBackHandler(26,()=>{
      if(selected){request.current++;setBusy(false);setSelected(null);setMaterials(null);resetScrollTop();return true;}
      if(courseId&&!fixedCourseId){request.current++;setCourseId('');setBusy(false);resetScrollTop();return true;}
      return false;
    });
  },[obscured,selected,courseId,fixedCourseId]);
  async function load(id:string,force=false,fromUser=false){restore.current=false;setMoreExport(false);const ticket=++request.current;setCourseId(id);setSelected(null);setMaterials(null);if(fromUser&&!force)resetScrollTop();const course=courses.find(c=>c.id===id);if(!course)return;setBusy(true);setError('');try{await live.videos(course,force);}catch(e){if(request.current===ticket)setError(String(e));}finally{if(request.current===ticket){setBusy(false);setLoadedCourseId(id);}}}
  async function choose(recording:runtime.Recording,force=false,jump?:LectureTarget){
    restore.current=false;setMoreExport(false);
    const ticket=++request.current,cached=live.peekMaterials(recording);setSelected(decodeLecture({courseId:recording.courseId,selected:recording}).selected);setMaterials(cached);
    if(!force){resetScrollTop();setSelectedLines([]);setSubtitleScope('all');setPositionMs(jump?.positionMs||0);setSubQuery('');setPlayerSeek(jump?{id:jump.id,positionMs:jump.positionMs}:undefined);setMemory(old=>({...old,hasPlayed:!!jump,...(jump?.notes?{section:'notes'}:{})}));}
    setError('');setBusy(true);
    try{const result=await live.loadMaterials(recording,force);if(request.current===ticket){
      if(cached)setSelectedLines(indices=>indices.map(i=>result.lines.findIndex(line=>line.bg===cached.lines[i]?.bg&&line.res===cached.lines[i]?.res)).filter(i=>i>=0));
      setMaterials(result);
    }}catch(e){if(request.current===ticket)setError(String(e));}finally{if(request.current===ticket)setBusy(false);}
  }
  const perform=(action:()=>Promise<unknown>)=>{action().catch(e=>notify(String(e)));};
  const seek=(positionMs:number)=>{setPlayerSeek({id:`seek-${Date.now()}-${Math.random().toString(36).slice(2)}`,positionMs});setPositionMs(positionMs);setMemory(old=>({...old,hasPlayed:true}));};
  function classroomAi(screenshot?:string,at=memory.positionMs,selectedOnly=false,slide?:SlideQuestion){
    if(!selected)return;
    const lines=materials?.lines||[],resourceId=`${selected.source}:${selected.id}`;
    const payload=slide?lectureSlidePayload(selected,lines,slide):lecturePayload(selected.title,resourceId,selected.courseId,at,lines,screenshot);payload.args.recording=selected;
    if(selectedOnly||subtitleScope==='selected'){delete payload.args.lectureBackground;payload.args.subtitleScope='selected';
      const valid=selectedLines.filter(i=>!!lines[i]);
      if(!valid.length&&!screenshot){notify('请先选择要提问的字幕');return}
      payload.args.text=valid.length?selectedLectureText(lines,valid,selected.title,resourceId):'';payload.args.timePoints=valid.map(i=>Math.floor(lines[i].bg/1000));payload.args.subtitleLines=valid.map(i=>lines[i]);payload.args.contextLabel=valid.length?'所选字幕':'仅当前画面'
    }
    else if(subtitleScope==='none'){delete payload.args.lectureBackground;payload.args.subtitleScope='none';payload.args.text='';payload.args.timePoints=[];payload.args.subtitleLines=[];payload.args.contextLabel=screenshot?'仅当前画面':'自由提问'}
    if(!String(payload.args.text||'').trim()&&!screenshot&&!(payload.args.lectureBackground as {lines?:unknown[]}|undefined)?.lines?.length&&subtitleScope!=='none'){notify('请先播放视频，或等待字幕加载');return;}
    void runtime.native('playerControl',{action:'pause',resourceId}).catch(()=>{});
    if(slide)payload.args.contextLabel=payload.args.positionLabel;
    onAi(selected.title+(slide?' · 课件提问':' · 课堂问答'),payload);
  }
  async function askHere(){if(!selected)return;try{const frame=await runtime.native<{image:string;positionMs:number;resourceId:string}>('capturePlayer');if(frame.resourceId===`${selected.source}:${selected.id}`){classroomAi(frame.image,frame.positionMs);return}}catch{}classroomAi();}
  function downloadSubtitle(format:'srt'|'txt'){if(!selected||!materials?.lines.length)return;perform(()=>runtime.native('exportFile',{name:selected.title+'.'+format,mime:format==='srt'?'application/x-subrip':'text/plain',text:subtitleExport(materials.lines,format)}));}
  const courseMismatch=Boolean(fixedCourseId&&fixedCourseId!==courseId);
  const displayCourseId=courseId||fixedCourseId||'';
  const switchingFixed=courseMismatch||Boolean(fixedCourseId&&displayCourseId!==loadedCourseId);
  return <div ref={stageRef} className={selected?"recordings-inner playing-lesson":"recordings-inner"}>
    <h1 className="sr-only">课堂录播</h1>
    {!fixedCourseId&&!courseId&&!selected&&<TermFilter courses={allCourses} value={term} onChange={setTerm}/>}
    {!fixedCourseId&&!courseId&&<div className="recording-course-grid">{courses.map(c=><button className={`recording-course-card ${c.color}`} key={c.id} onClick={e=>{captureCardOrigin(e.currentTarget);void load(c.id,false,true);}}><span className="recording-card-code">{c.code?formatCourseCode(c.code):'课堂录播'}</span><strong>{c.name}</strong><span>查看录播<ChevronRight size={13}/></span></button>)}</div>}
    {courseMismatch&&<div className="recording-inline-status" role="status"><LoaderCircle size={14} className="spin"/>{courses.some(c=>c.id===fixedCourseId)?'正在载入新课程录播…':'当前课程暂不可用，请返回课程重新选择。'}</div>}
    {displayCourseId&&!selected&&(()=>{const listForCurrent=live.recordings.filter(r=>r.courseId===courseId);const courseRecordings=listForCurrent.length?listForCurrent:courseMismatch?live.recordings.slice():[];const activeCourse=courses.find(c=>c.id===displayCourseId);return <div className={`recordings-drill drill-view${switchingFixed||courseMismatch?' is-stale':''}`}>
      <div className="recordings-drill-hero">
        <div className="section-heading">{fixedCourseId?<h2>录播与字幕</h2>:<BackButton onClick={()=>{request.current++;setCourseId('');setBusy(false);resetScrollTop();}}>返回全部课程</BackButton>}<button className="text-button" onClick={()=>void load(courseId,true)}><RefreshCw size={14}/>刷新</button></div>
        <div className="recordings-course-summary">
          <div>
            <strong>{activeCourse?.name||'课程录播'}</strong>
            <small>{activeCourse?.code?formatCourseCode(activeCourse.code):'课堂录像回放'}</small>
          </div>
          <span className="pill gray">{courseRecordings.filter(r=>r.courseId===displayCourseId).length||courseRecordings.length} 讲</span>
        </div>
      </div>
      <div className="recording-status-slot" aria-live="polite">{(busy||switchingFixed)&&<span className="recording-inline-status"><LoaderCircle size={14} className="spin"/>正在更新录播列表…</span>}</div>
      {!live.account&&<div className="notice">先在“我的”中连接 Canvas，再完成本机录播登录。</div>}
      {error&&<div className="notice amber" role="alert">{error}<button className="text-button" onClick={()=>perform(async()=>{setError('');if(/401|登录.*过期|请.*jAccount.*登录/i.test(error))await live.login();await load(courseId,true);})}>{/401|登录.*过期|请.*jAccount.*登录/i.test(error)?'重新验证录播登录':'重新加载'}</button></div>}
      <div className={`recording-episode-list${courseMismatch?' is-stale':''}`} {...(courseMismatch?{inert:'' as unknown as boolean,'aria-hidden':true}:{})}>
        {courseRecordings.map((r,idx)=>{
          const isLastPlayed=memory.selected?.id===r.id&&memory.hasPlayed;
          return <button className={`recording-episode-card ${isLastPlayed?'is-active':''}`} key={r.id} onClick={e=>{captureCardOrigin(e.currentTarget);void choose(r);}}>
            <span className="recording-ep-num">{String(idx+1).padStart(2,'0')}</span>
            <div className="recording-ep-body">
              <strong>{r.title}</strong>
              <div className="recording-ep-tags">
                <span className={`pill ${r.materialsId?'blue':'gray'}`}>{r.materialsId?'含字幕与课件':'纯视频回放'}</span>
                {isLastPlayed&&<span className="pill green">上次观看</span>}
              </div>
            </div>
            <span className="recording-ep-play" aria-hidden="true"><Play size={15}/></span>
          </button>;
        })}
      </div>
      {!busy&&!switchingFixed&&!error&&courseRecordings.length===0&&<div className="empty"><Video size={28}/><h3>暂未找到可访问的录播</h3><p>可刷新课程或重新验证登录状态。</p></div>}
    </div>;})()}
    {selected&&<div className="recordings-player-stage drill-view" key={`rec-play:${selected.source}:${selected.id}`}>
      {error&&<div className="notice amber" role="alert">{error}<button className="text-button" onClick={()=>perform(async()=>{setError('');if(/401|登录.*过期|请.*jAccount.*登录/i.test(error))await live.login();await choose(selected,true);})}>{/401|登录.*过期|请.*jAccount.*登录/i.test(error)?'重新验证录播登录':'重新加载'}</button></div>}
      <div className="recording-status-slot" aria-live="polite">{busy&&<span className="recording-inline-status"><LoaderCircle size={14} className="spin"/>正在读取课程资料…</span>}</div>
      <div className="section-heading recordings-player-head"><BackButton onClick={()=>{request.current++;setBusy(false);setSelected(null);setMaterials(null);setMoreExport(false);resetScrollTop();}}>返回录播列表</BackButton><h2>{selected.title}</h2></div>
      <div className="learning-layout"><section className="learning-player" aria-label="课堂播放区">
      <InlinePlayer onReauthenticate={async()=>{await live.login();await choose(selected,true)}} subtitles={materials?.lines} slides={materials?.slides} key={`${selected.source}:${selected.id}`} recording={selected} obscured={obscured} resume={memory.hasPlayed} resumePositionMs={memory.positionMs} seekTo={playerSeek} notify={notify} onStatus={status=>{setPositionMs(status.positionMs);if(status.opened)setMemory(old=>old.hasPlayed?old:{...old,hasPlayed:true});}} onScreenshot={(image,ms)=>classroomAi(image,ms)} onSlideQuestion={slide=>classroomAi(slide.image,slide.positionMs,false,slide)}/>
      <LectureQuestions scope={accountScope(live.account)} resourceId={`${selected.source}:${selected.id}`} positionMs={positionMs} onSeek={seek} onAsk={payload=>onAi(selected.title+' · 课堂问答',payload)}/>
      <div className="video-actions lesson-study-actions"><button className="button primary" onClick={()=>classroomAi()}><Sparkles size={17}/>AI 学习</button><button className="video-action-history" aria-label="本堂课的对话记录" title="本堂课的对话记录" onClick={()=>onAi(selected.title+' · 课堂问答',{mode:'materials',args:{resourceId:`${selected.source}:${selected.id}`,title:selected.title,history:true}})}><History size={17}/></button></div>

      </section><section className="learning-materials" aria-label="课堂学习资料">
      <div className="underlined-tabs has-refresh"><button className={section==='subtitles'?'selected':''} onClick={()=>setSection('subtitles')}>字幕</button><button className={section==='slides'?'selected':''} onClick={()=>setSection('slides')}>课件</button><button className={section==='notes'?'selected':''} onClick={()=>setSection('notes')}>笔记</button><button disabled={busy} aria-label="刷新课堂资料" onClick={()=>void choose(selected,true)}><RefreshCw size={15}/></button></div>
      {(section==='subtitles'||hasVisitedSubtitles)&&<div className="subtitle-panel-keepalive" hidden={section!=='subtitles'}>
        {section==='subtitles'&&!!materials?.lines.length&&<div className="subtitle-downloads subtitle-export-bar"><button type="button" className="button secondary compact" onClick={()=>downloadSubtitle('srt')}><ArrowDownToLine size={15}/>下载 SRT 字幕</button><div className="subtitle-export-more" ref={moreExportRef}><button type="button" className="button secondary compact" aria-expanded={moreExport} onClick={()=>setMoreExport(v=>!v)}>更多导出 <ChevronDown size={14}/></button>{moreExport&&<div className="subtitle-export-menu" role="menu"><button type="button" role="menuitem" onClick={()=>{setMoreExport(false);downloadSubtitle('txt');}}>下载文字稿</button><button type="button" role="menuitem" onClick={()=>{setMoreExport(false);setExportRange(true);}}>按时间导出</button></div>}</div></div>}
        <label className="search-field"><Search size={15}/><input aria-label="搜索字幕" placeholder="搜索字幕" value={subQuery} onChange={e=>setSubQuery(e.target.value)}/></label>
        <LectureSubtitles lines={materials?.lines||[]} query={subQuery} positionMs={positionMs} onSeek={seek} selected={selectedLines} onSelected={setSelectedLines} scope={subtitleScope} onScope={setSubtitleScope} onAsk={()=>classroomAi(undefined,materials?.lines[selectedLines[0]]?.bg??positionMs,true)}/>
        {!busy&&!materials?.lines.length&&section==='subtitles'&&<div className="notice">平台未返回可用字幕</div>}
      </div>}
      <Suspense fallback={<div className="material-skeleton" role="status" aria-label="正在打开学习资料"><LoaderCircle size={18} className="spin"/></div>}>{section==='slides'&&<LectureSlides lines={materials?.lines||[]} onAi={onAi} pane={pane} key={`${selected.source}:${selected.id}`} scope={accountScope(live.account)} accountId={live.account?.accountId} recording={selected} slides={materials?.slides||[]} positionMs={positionMs} course={allCourses.find(c=>c.id===selected.courseId)} loadFiles={live.files} onSeek={seek}/>} {section==='notes'&&<LectureNotebook key={`${selected.source}:${selected.id}`} scope={accountScope(live.account)} recording={selected} positionMs={positionMs} onSeek={seek}/>}</Suspense>
      </section></div>
    </div>}
    {exportRange&&selected&&<SubtitleExportDialog title={selected.title} lines={materials?.lines||[]} positionMs={positionMs} onClose={()=>setExportRange(false)}/>}
  </div>;
}
