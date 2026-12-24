import {lazy, Suspense, useEffect, useState} from 'react';
import {ArrowDownToLine,CalendarDays,CheckCircle2,Eye,FileText,LoaderCircle,RefreshCw,UploadCloud,X} from 'lucide-react';
import type {Assignment,CourseFile} from './domain';
import {countdown,formatDate,statusOf,toLocalDateTimeInput} from './domain';
import type {useLiveCanvas} from './useLiveCanvas';
import * as runtime from './runtime';
import {BackButton} from './BackButton';
import {SubmissionCelebration} from './SubmissionCelebration';
import './studyNativeMotion.css';
const HomeworkReviewPanel = lazy(() => import('./HomeworkReviewPanel').then(module => ({default: module.HomeworkReviewPanel})));
import {accountScope} from './pageMemory';
export function NativeAssignmentPanel({assignment,live,notify,onDone,onBusy,onPreview}:{assignment:Assignment;live:ReturnType<typeof useLiveCanvas>;notify:(s:string)=>void;onDone:()=>void;onBusy:(v:boolean)=>void;onPreview?:(file:CourseFile)=>void}){
  const [fresh,setFresh]=useState<Assignment>(),[files,setFiles]=useState<runtime.ImportedFile[]>([]),[confirm,setConfirm]=useState(false),[busy,setBusy]=useState(false),[loading,setLoading]=useState(false),[result,setResult]=useState(''),[error,setError]=useState(''),[resubmit,setResubmit]=useState(false),[downloading,setDownloading]=useState(''),[celebration,setCelebration]=useState(false);
  const [localDueInput,setLocalDueInput]=useState(()=>toLocalDateTimeInput(assignment.customDueAt??assignment.dueAt)),[savingLocalDue,setSavingLocalDue]=useState(false);
  const item=fresh||assignment,completed=item.submission==='submitted'||item.submission==='late';
  useEffect(()=>{onBusy(busy);return()=>onBusy(false)},[busy]);
  useEffect(()=>{let active=true;setLoading(true);void runtime.api<Record<string,any>>('assignmentDetail',{courseId:Number(assignment.courseId),assignmentId:Number(assignment.id.split(':')[1])}).then(raw=>{if(active&&raw?.id){setFresh(runtime.mapAssignment(assignment.courseId,raw));if(raw.submission)live.markSubmission(assignment.id,raw.submission)}}).catch(()=>{if(active)setError('作业详情暂未更新，可继续查看已有内容或刷新')}).finally(()=>{if(active)setLoading(false)});return()=>{active=false}},[assignment.id]);
  function receipt(value:Record<string,any>){live.markSubmission(item.id,value);const mapped=runtime.mapAssignment(item.courseId,{id:item.id.split(':')[1],submission:value});setFresh(old=>({...item,...old,submission:mapped.submission,submittedAt:mapped.submittedAt,attachments:mapped.attachments,submittedFiles:mapped.submittedFiles}))}
  async function pick(){try{const selected=await runtime.pickAttachments();setFiles(old=>[...old,...selected].filter((f,i,a)=>a.findIndex(v=>v.path===f.path)===i));setConfirm(false);setResult('')}catch(e){setError(String(e))}}
  async function send(){setBusy(true);setError('');try{const response=await runtime.submitAssignment(item,files);if(response.status==='submitted'&&response.receipt){receipt(response.receipt);setFiles([]);setConfirm(false);setResubmit(false);setCelebration(true);setResult('服务器已确认提交');notify('作业已提交');await live.refresh(true)}else setResult(response.message||'结果待确认，请先回查')}catch(e){setError(String(e))}finally{setBusy(false)}}
  async function recheck(){setBusy(true);setError('');try{const value=await runtime.api<Record<string,any>>('submission',{courseId:Number(item.courseId),assignmentId:Number(item.id.split(':')[1])});receipt(value);setResult(value.submitted_at?'服务器已确认提交':'服务器尚未记录提交')}catch(e){setError(String(e))}finally{setBusy(false)}}
  async function download(file:CourseFile){if(!live.account)return;setDownloading(file.id);try{await runtime.enqueueFile(file,item.courseId,live.account.accountId);notify('已加入下载中心')}catch(e){setError(String(e))}finally{setDownloading('')}}
  const rows=(data:CourseFile[])=>data.map(file=><div
    className={`assignment-file ${onPreview&&!busy?'assignment-file-clickable':''}`}
    key={file.id}
    {...(onPreview?{
      role:'button',
      tabIndex:0,
      'aria-label':`预览 ${file.name}`,
      onClick:()=>{if(!busy)onPreview(file);},
      onKeyDown:(e:React.KeyboardEvent)=>{if((e.key==='Enter'||e.key===' ')&&!busy){e.preventDefault();onPreview(file);}},
    }:{})}
  ><FileText size={20}/><div><strong>{file.name}</strong><small>{file.size}</small></div>{onPreview&&<span className="assignment-file-hint" aria-hidden="true"><Eye size={16}/></span>}<button className="icon-button" aria-label={`下载 ${file.name}`} disabled={!!downloading} onClick={e=>{e.stopPropagation();void download(file);}}>{downloading===file.id?<LoaderCircle size={18} className="spin"/>:<ArrowDownToLine size={18}/>}</button></div>);
  useEffect(()=>{setLocalDueInput(toLocalDateTimeInput(item.customDueAt??item.dueAt))},[assignment.id,item.customDueAt,item.dueAt]);
  async function saveLocalDue(){
    const ms=new Date(localDueInput).getTime();
    if(!Number.isFinite(ms)){notify('请选择有效的日期和时间');return;}
    setSavingLocalDue(true);
    try{
      const setOverride=(runtime as unknown as {setLocalDueOverride?:(id:string,tsMs:number|null)=>void|Promise<void>}).setLocalDueOverride;
      if(!setOverride)throw new Error('本机提醒时间功能暂不可用');
      await Promise.resolve(setOverride(item.id,ms));
      const apply=(target:Assignment):Assignment=>({
        ...target,
        platformDueAt:target.platformDueAt??target.dueAt,
        dueAt:ms,
        customDueAt:ms,
        deadlineUncertain:false,
        deadlineNote:'已使用本机自定义提醒时间',
      });
      setFresh(old=>old?apply(old):apply(item));
      const current=live.state.assignments.find(a=>a.id===item.id);
      if(current)live.setState(s=>({...s,assignments:s.assignments.map(a=>a.id===item.id?apply(a):a)}));
      notify('已保存本机提醒时间');
    }catch(e){notify(String(e));}finally{setSavingLocalDue(false);}
  }
  async function resetLocalDue(){
    setSavingLocalDue(true);
    try{
      const setOverride=(runtime as unknown as {setLocalDueOverride?:(id:string,tsMs:number|null)=>void|Promise<void>}).setLocalDueOverride;
      if(!setOverride)throw new Error('本机提醒时间功能暂不可用');
      await Promise.resolve(setOverride(item.id,null));
      let restored:Assignment|undefined;
      try{
        const raw=await runtime.api<Record<string,any>>('assignmentDetail',{courseId:Number(item.courseId),assignmentId:Number(item.id.split(':')[1])});
        if(raw?.id)restored=runtime.mapAssignment(item.courseId,raw);
      }catch{/* Fall back to locally cached platform due date */}
      const fallbackDue=item.platformDueAt??item.dueAt;
      const apply=(target:Assignment):Assignment=>{
        if(restored)return restored;
        const copy:Assignment={...target,dueAt:fallbackDue,deadlineUncertain:true};
        delete copy.customDueAt;
        delete copy.deadlineNote;
        return copy;
      };
      const nextItem=apply(item);
      setFresh(nextItem);
      setLocalDueInput(toLocalDateTimeInput(nextItem.dueAt));
      const current=live.state.assignments.find(a=>a.id===item.id);
      if(current)live.setState(s=>({...s,assignments:s.assignments.map(a=>a.id===item.id?apply(a):a)}));
      notify('已恢复平台默认截止时间');
    }catch(e){notify(String(e));}finally{setSavingLocalDue(false);}
  }
  const hasPlatformDue=item.platformDueAt!==undefined&&item.platformDueAt>0&&item.platformDueAt<1e15;
  return <div className="assignment-workspace"><BackButton disabled={busy} onClick={onDone}>返回作业列表</BackButton>{celebration&&<SubmissionCelebration show onFinished={()=>setCelebration(false)}/>}<div className="assignment-detail-heading"><span className={`pill ${statusOf(item,Date.now()).tone}`}>{statusOf(item,Date.now()).text}</span><h2>{item.title}</h2><div><CalendarDays size={14}/>{item.deadlineUncertain?new Date(item.dueAt).toLocaleString('zh-CN',{year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'}):formatDate(item.dueAt)}{item.dueAt>0&&item.dueAt<1e15?' 截止':''}</div>{item.deadlineUncertain?(<><p className="warning">{item.deadlineNote||'截止日期待核对，以下为参考时间'}</p>{!completed&&item.dueAt>0&&item.dueAt<1e15&&<p className="warning">{countdown(item.dueAt,Date.now())}</p>}</>):!completed&&<p className="warning">{countdown(item.dueAt,Date.now())}</p>}</div>
    {(item.deadlineUncertain||item.customDueAt!==undefined)&&<section className="detail-section" aria-label="本机提醒时间"><label className="form-caption">本机提醒时间<input type="datetime-local" value={localDueInput} onChange={e=>setLocalDueInput(e.target.value)}/></label><div className="button-row"><button type="button" className="button secondary" disabled={savingLocalDue||!localDueInput} onClick={()=>void saveLocalDue()}>{savingLocalDue?'保存中…':'保存本机提醒时间'}</button>{item.customDueAt!==undefined&&<button type="button" className="button secondary" disabled={savingLocalDue} onClick={()=>void resetLocalDue()}>恢复平台默认</button>}</div><small className="form-caption">{hasPlatformDue&&item.customDueAt!==undefined?`平台原始日期：${new Date(item.platformDueAt!).toLocaleString('zh-CN',{year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})} · `:''}仅保存在本机，不修改 Canvas</small></section>}
    {loading&&<p role="status" className="subtle">正在核对最新要求与附件…</p>}
    <section className="detail-section"><div className="section-heading"><h3>作业要求</h3><button className="text-button" onClick={()=>void runtime.native('exportFile',{name:(item.title.replace(/[\\/:*?"<>|]/g,'_').slice(0,100)||'作业')+'-要求.txt',mime:'text/plain',text:`${item.title}\n截止：${formatDate(item.dueAt)}\n\n${item.description}\n\n附件：\n${(item.requirementFiles||[]).map(f=>f.name).join('\n')}`}).catch(e=>setError(String(e)))}><ArrowDownToLine size={14}/>保存要求</button></div><p className="assignment-description">{item.description}</p>{rows(item.requirementFiles||[])}</section>
    {completed&&<section className="detail-section"><h3>我的提交</h3>{item.submittedFiles?.length?rows(item.submittedFiles):item.attachments?.length?item.attachments.map((name,i)=><div className="attachment-row" key={i}><FileText size={17}/><span>{name}</span><CheckCircle2 size={17}/></div>):<p>服务器未返回附件。</p>}<p className="paragraph">提交时间：{item.submittedAt?formatDate(item.submittedAt):'服务器未提供'}</p>{!resubmit&&item.uploadAllowed&&!item.locked&&<button className="button secondary" onClick={()=>{setResubmit(true);setResult('')}}><UploadCloud size={16}/>重新提交</button>}</section>}
    {(!completed||resubmit)&&<section className={`detail-section ${resubmit?'resubmit-section':''}`}><h3>{resubmit?'重新提交附件':'提交作业'}</h3>{item.uploadAllowed&&!item.locked&&item.submission!=='unknown'?<><p className="paragraph">{item.allowedExtensions?.length?`允许格式：${item.allowedExtensions.join('、')}`:'选择要提交的文件'}</p><button className="upload-zone" disabled={busy} onClick={()=>void pick()}><UploadCloud size={26}/><strong>选择作业文件</strong><span>上传期间请保持应用在前台</span></button>{files.map((f,i)=><div className="attachment-row" key={f.path}><FileText size={17}/><span>{f.name}<small>{Math.ceil(f.size/1024)} KB</small></span><button aria-label={`移除 ${f.name}`} disabled={busy} onClick={()=>{setFiles(old=>old.filter((_,n)=>i!==n));setConfirm(false)}}><X size={16}/></button></div>)}<div className="submit-action-anchor">{confirm&&<div className="notice amber submit-confirm-pop" role="status"><span>确认提交 {files.length} 个文件到「{item.title}」{resubmit?'，生成新的提交记录':''}。</span><button type="button" className="button secondary" disabled={busy} onClick={()=>setConfirm(false)}>取消</button></div>}<button className="button primary full" disabled={busy||!files.length} onClick={()=>confirm?void send():setConfirm(true)}>{busy?<LoaderCircle size={16} className="spin"/>:<UploadCloud size={16}/>} {confirm?'确认提交到 Canvas':'检查并提交'}</button></div></>:<p className="notice amber">{item.submission==='unknown'?'提交状态待核对，请先刷新。':'此作业已锁定或不支持附件上传。'}</p>}</section>}
    {live.account && import.meta.env.MODE!=='desktop' && <Suspense fallback={null}><HomeworkReviewPanel key={`${accountScope(live.account)}:${item.id}`} scope={accountScope(live.account)} assignment={item} files={files} modelReady={Boolean(live.account.modelKey?.trim())} disabled={busy||loading}/></Suspense>}
    {error&&<div className="notice amber" role="alert">{error}</div>}{result&&<p className="notice" role="status">{result}</p>}<button className="button secondary full" disabled={busy} onClick={()=>void recheck()}><RefreshCw size={16}/>回查服务器状态</button>
  </div>;
}
