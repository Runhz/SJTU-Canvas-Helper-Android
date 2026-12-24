import type {Assignment} from './domain';
import {CalendarDays,ChevronLeft,ChevronRight,Clock3,CheckCircle2} from 'lucide-react';
import {listConversations,type Conversation} from './chatHistory';
import * as m from 'motion/react-m';
import {useDragControls} from 'motion/react';
import {GripHorizontal} from 'lucide-react';
import {useEffect,useState,useRef} from 'react';
import {QRCodeSVG} from 'qrcode.react';
import {ArrowUpRight,Check,CheckCheck,Flame,FolderOpen,Pause,Play,Plus,RotateCcw,ScanLine,X} from 'lucide-react';
import {native,NATIVE} from './runtime';
import {readStrictWorkspaceRows,commitStrictWorkspaceRows,writeWorkspaceRecord,deleteWorkspaceRecord,listWorkspaceRecords,type StrictWorkspacePatch,type StrictWorkspaceRow} from './workspaceStore';
import {recordId} from './androidStudySyncRecords';
import {listSandboxFiles,readSandboxFile,writeSandboxFile} from './agent/localSandbox';
import {cancelFocusNotification,scheduleFocusNotification} from './focusNotifications';
import './mobileSpace.css';

type Todo={label:string;done:boolean}
let lastTimerNoticeTarget=0;
const pomodoroSyncEvent='canvas-pomodoro-sync';
function TouchCard({id,title,children}:{id:string;title:string;children:React.ReactNode}){
 const controls=useDragControls();
 return <m.Reorder.Item as="div" value={id} dragListener={false} dragControls={controls} dragMomentum={false}
   className="ms-touch-card" whileDrag={{scale:1.025,zIndex:2}} layout="position">
   <button type="button" className="mobile-sort-grip" aria-label={'拖动排序：'+title} onContextMenu={e=>e.preventDefault()}
     onPointerDown={e=>{if(e.isPrimary)controls.start(e)}}><GripHorizontal size={18}/></button>
   {children}
 </m.Reorder.Item>
}
export function Today({scope,todosOnly=false,assignments=[],open}:{scope:string;todosOnly?:boolean;assignments?:Assignment[];open?:(id:string)=>void}){
 const orderKey='mobile-widget-order:'+scope;
 const [edit,setEdit]=useState(false);
 const [hidden,hide]=useState<string[]>(()=>localStorage.getItem(orderKey+':hidden')?.split(',').filter(Boolean)||['next','done']);
 function toggle(id:string){const next=hidden.includes(id)?hidden.filter(x=>x!==id):[...hidden,id];hide(next);localStorage.setItem(orderKey+':hidden',next.join(','))}

 const [order,reorder]=useState(()=>localStorage.getItem(orderKey)==='clock'?['clock','todos']:['todos','clock']);
 const [stacked,stack]=useState(()=>window.innerWidth<=335);
 useEffect(()=>{const resize=()=>stack(window.innerWidth<=335);window.addEventListener('resize',resize);return()=>window.removeEventListener('resize',resize)},[]);
 const [todos,set]=useState<{id:string;value:Todo}[]>([]);
 const [text,input]=useState(''),[all,expand]=useState(todosOnly);
 const key='focus:'+scope;
 const initialEnd=()=>{const value=Number(localStorage.getItem(key)||0);return Number.isFinite(value)&&value>0?value:0};
 const initialSeconds=()=>{const value=Number(localStorage.getItem(key+'left')||1500);return Number.isFinite(value)&&value>0?Math.min(1500,Math.floor(value)):1500};
 const [end,schedule]=useState(initialEnd);
 const [seconds,time]=useState(initialSeconds);
 const refresh=()=>listWorkspaceRecords<Todo>(scope,'mobileTodo').then(set);
 useEffect(()=>{void refresh();const reload=()=>void refresh();window.addEventListener('todo-update',reload);return()=>window.removeEventListener('todo-update',reload)},[scope]);
 useEffect(()=>{
   if(todosOnly)return;
   if(!NATIVE){const stored=initialEnd();if(stored>Date.now())scheduleFocusNotification(scope,stored);}
   const tick=()=>{const target=Number(localStorage.getItem(key)||0);schedule(target);
     if(!target){time(initialSeconds());return}
     const left=Math.max(0,Math.ceil((target-Date.now())/1000));time(left);
     if(!left){localStorage.removeItem(key);localStorage.removeItem(key+'left');schedule(0);time(1500);
       if(!NATIVE){cancelFocusNotification(scope);navigator.vibrate?.(150);window.dispatchEvent(new CustomEvent('yansi-focus-complete',{detail:{scope,endedAt:target}}))}
       else if(lastTimerNoticeTarget!==target){lastTimerNoticeTarget=target;cancelFocusNotification(scope);navigator.vibrate?.(150);window.dispatchEvent(new CustomEvent('yansi-focus-complete',{detail:{scope,endedAt:target}}))}
       window.dispatchEvent(new CustomEvent(pomodoroSyncEvent,{detail:{scope}}));
     }
   };
   tick();const id=setInterval(tick,1000);
   const sync=(event:StorageEvent)=>{if(event.key!==key&&event.key!==key+'left')return;schedule(initialEnd());time(initialSeconds())};
   const localSync=(event:Event)=>{if(!NATIVE)return;const detail=(event as CustomEvent<{scope:string}>).detail;if(detail?.scope!==scope)return;tick()};
   window.addEventListener('storage',sync);window.addEventListener(pomodoroSyncEvent,localSync);
   return()=>{clearInterval(id);window.removeEventListener('storage',sync);window.removeEventListener(pomodoroSyncEvent,localSync)}
 },[key,todosOnly]);
 function timer(target:number,left:number){
   localStorage.setItem(key,String(target));localStorage.setItem(key+'left',String(left));
   if(target>Date.now())scheduleFocusNotification(scope,target);else{cancelFocusNotification(scope);if(NATIVE)localStorage.removeItem(key)}
   schedule(target);time(left);
   window.dispatchEvent(new CustomEvent(pomodoroSyncEvent,{detail:{scope}}));
 }
 function resetTimer(){cancelFocusNotification(scope);localStorage.removeItem(key);localStorage.removeItem(key+'left');schedule(0);time(1500);window.dispatchEvent(new CustomEvent(pomodoroSyncEvent,{detail:{scope}}))}
 async function save(id:string,value?:Todo){
   if(value)await writeWorkspaceRecord(scope,'mobileTodo',id,value);else await deleteWorkspaceRecord(scope,'mobileTodo',id);
   window.dispatchEvent(new Event('todo-update'))
 }
 const pending=todos.filter(t=>!t.value.done);
 const todoCard=<section className="ms-box ms-tasks"><header><CheckCheck size={17}/>我的待办<button onClick={()=>expand(!all)}>{all?'收起':pending.length+' 项'}<ArrowUpRight size={14}/></button></header>
 <form onSubmit={e=>{e.preventDefault();const label=text.trim();if(label){void save(Date.now().toString(36)+Math.random().toString(36).slice(2),{label,done:false}).then(()=>input(''))}}}>
 <input aria-label="待办内容" value={text} maxLength={180} placeholder="添加待办…" onChange={e=>input(e.target.value)}/><button disabled={!text.trim()} aria-label="添加待办"><Plus size={18}/></button></form>
 {(all?todos:pending.slice(0,2)).map(({id,value})=><div key={id} className="ms-row"><button aria-pressed={value.done} onClick={()=>void save(id,{...value,done:!value.done})}><i>{value.done&&<Check size={13}/>}</i>{value.label}</button>{all&&<button aria-label="移除待办" onClick={()=>void save(id)}><X size={15}/></button>}</div>)}
 </section>;
 if(todosOnly)return todoCard;
 const clockCard=<section className="ms-box focus-card"><header><Flame size={17}/>专注钟<button aria-label="重置专注钟" onClick={resetTimer}><RotateCcw size={15}/></button></header>
 <div className="focus-clock"><button className="focus-ring" aria-label={end?'暂停专注':(seconds>0&&seconds<1500?'继续专注':'开始专注')} onClick={()=>{if(end){const left=Math.max(0,Math.ceil((end-Date.now())/1000));timer(0,left||1500)}else{const duration=seconds>0?seconds:1500;timer(Date.now()+duration*1000,duration)}}}>
 <svg viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="23"/><circle cx="26" cy="26" r="23" pathLength="1" strokeDasharray="1" strokeDashoffset={1-seconds/1500}/></svg>
 {end?<Pause size={17}/>:<Play size={17}/>}</button><div><b>{Math.floor(seconds/60).toString().padStart(2,'0')}:{(seconds%60).toString().padStart(2,'0')}</b><small>{end?'专注中':seconds===1500?'开始专注':'继续专注'}</small></div></div></section>;
 const shown=order.filter(id=>!hidden.includes(id));
 const labels:Record<string,string>={todos:'我的待办',clock:'专注钟',calendar:'提交日历',next:'下个截止',done:'最近提交'};
 const due=assignments.filter(a=>a.submission==='unsubmitted'&&a.dueAt>=Date.now()&&a.dueAt<1e15).sort((a,b)=>a.dueAt-b.dueAt)[0];
 const done=assignments.filter(a=>a.submittedAt).sort((a,b)=>b.submittedAt!-a.submittedAt!)[0];
 return <section className="mobile-widgets" onContextMenu={e=>{if(!(e.target as Element).closest('input,button')){e.preventDefault();setEdit(true)}}}>
 <button type="button" aria-expanded={edit} className="text-button ms-edit-widgets" onClick={()=>setEdit(!edit)}>{edit?'完成':'编辑小组件'}</button>
 {edit&&<div className="ms-widget-options" style={NATIVE?{animation:'nativeSoftFade .18s ease-out'}:undefined}>
   <small style={{width:'100%',color:'var(--muted)'}}>下方「专注钟 / 我的待办」可用拖拽手柄排序；提交日历、截止与提交卡片为固定小组件，仅可开关显示。</small>
  {Object.entries(labels).map(([id,label])=><button type="button" key={id} aria-pressed={!hidden.includes(id)} onClick={()=>toggle(id)}>{hidden.includes(id)?<Plus size={14}/>:<Check size={14}/>}{label}{id!=='todos'&&id!=='clock'?<em aria-hidden="true" style={{fontStyle:'normal',fontSize:10,opacity:.65}}>（固定）</em>:null}</button>)}</div>}
 <m.Reorder.Group as="div" axis={stacked?'y':'x'} values={shown} onReorder={next=>{if(next.length===2){reorder(next);localStorage.setItem(orderKey,next[0])}}} className="ms-today">
 {shown.map(id=><TouchCard key={id} id={id} title={labels[id]}>{id==='clock'?clockCard:todoCard}</TouchCard>)}
 </m.Reorder.Group>
 {!hidden.includes('calendar')&&<SubmissionDays rows={assignments} open={open}/>}
 {(['next','done'] as const).filter(id=>!hidden.includes(id)).map(id=>{const item=id==='next'?due:done;return <button key={id} className="ms-box ms-link" disabled={!item} onClick={()=>item&&open?.(item.id)}>{id==='next'?<Clock3 size={16}/>:<CheckCircle2 size={16}/>}<strong>{labels[id]}</strong><span>{item?item.title:'暂无记录'}</span></button>})}
 </section>
}
function SubmissionDays({rows,open}:{rows:Assignment[];open?:(id:string)=>void}){
 const [offset,move]=useState(0),[day,select]=useState<number>();
 const today=new Date();const monday=new Date(today.getFullYear(),today.getMonth(),today.getDate()-(today.getDay()+6)%7+offset*7);
 const days=Array.from({length:7},(_,i)=>{const d=new Date(monday);d.setDate(d.getDate()+i);const same=(ms?:number)=>!!ms&&new Date(ms).toDateString()===d.toDateString();return {d,submitted:rows.filter(a=>same(a.submittedAt)),due:rows.filter(a=>a.submission==='unsubmitted'&&same(a.dueAt))}});
 const active=day===undefined?null:days[day];
 return <section className="ms-box week-card"><header><CalendarDays size={16}/>提交日历<small>{monday.getMonth()+1}月</small><button aria-label="上周" onClick={()=>{move(offset-1);select(undefined)}}><ChevronLeft size={16}/></button><button onClick={()=>{move(0);select((today.getDay()+6)%7)}}>今天</button><button aria-label="下周" onClick={()=>{move(offset+1);select(undefined)}}><ChevronRight size={16}/></button></header>
 <div className="week-strip">{days.map(({d,submitted,due},i)=><button key={i} aria-pressed={day===i} className={d.toDateString()===today.toDateString()?'is-today':''} onClick={()=>select(day===i?undefined:i)}><small>{'一二三四五六日'[i]}</small><b>{d.getDate()}</b><span>{submitted.length>0&&<i/>}{due.length>0&&<i className="due"/>}</span></button>)}</div>
 {active?<div>{[...active.due,...active.submitted].map(a=><button className="ms-row" key={a.id} onClick={()=>open?.(a.id)}>{a.submission==='unsubmitted'?'截止':'已交'} · {a.title}</button>)}{!active.due.length&&!active.submitted.length&&<small>当天没有截止或提交记录</small>}</div>:<small>青色 · 已提交　朱色 · 待交截止</small>}</section>
}
export function Storage({scope,open}:{scope:string;open:()=>void}){
 const [size,set]=useState(0);
 useEffect(()=>{listSandboxFiles(scope).then(r=>set(r.stats.workspaceBytes||0)).catch(()=>{})},[scope]);
 return <button className="ms-box ms-storage" onClick={open}><header><FolderOpen size={19}/>砚思工作区<ArrowUpRight size={18}/></header><progress value={size} max={1073741824}/><small>{(size/1048576).toFixed(1)} MB / 1 GB　 ·　仅限工作文件与 Python</small></button>
}
const groups=[['conversation','对话'],['studyNote','笔记'],['mobileTodo','待办'],['wrongAnswer','错题'],['examTask','备考'],['homeworkReview','作业复盘'],['agentMemory','记忆'],['files','工作区文件']];
type FileRow={name:string;data:string};
type Pack={rows:StrictWorkspacePatch[];files:FileRow[]}
const secretField=/^(?:token|access_?token|refresh_?token|cookie|webCookies|authorization|api[_-]?key|password|passwd|secret|headers|raw)$/i;
function sanitizeTransfer(value:unknown,depth=0,seen=new WeakSet<object>()):any{
 if(depth>12)return undefined;
 if(typeof value==='string'){
   if(/^(?:Bearer|Basic)\s+[A-Za-z0-9._~+\/=-]{8,}$/i.test(value.trim())||/^sk-[A-Za-z0-9_-]{16,}$/.test(value.trim()))return undefined;
   return value;
 }
 if(Array.isArray(value))return value.map(item=>sanitizeTransfer(item,depth+1,seen)).filter(item=>item!==undefined);
 if(!value||typeof value!=='object')return value;
 if(seen.has(value))return undefined;seen.add(value);
 const out:Record<string,unknown>={};
 for(const [key,item] of Object.entries(value as Record<string,unknown>)){
   if(secretField.test(key))continue;
   const next=sanitizeTransfer(item,depth+1,seen);
   if(next!==undefined)out[key]=next;
 }
 seen.delete(value);
 return out;
}
export function projectTransferValue(kind:string,id:string,value:any){
 if(!recordId(id)||!value||typeof value!=='object'||Array.isArray(value))return;
 const clean=sanitizeTransfer(value);
 if(!clean)return;
 if(kind==='studyNote')return typeof clean.title==='string'&&typeof clean.body==='string'?clean:undefined;
 if(kind==='conversation')return Array.isArray(clean.messages)&&clean.payload&&typeof clean.payload==='object'?clean:undefined;
 if(kind==='mobileTodo')return typeof clean.label==='string'?{label:clean.label.slice(0,180),done:!!clean.done}:undefined;
 if(kind==='agentMemory')return typeof clean.content==='string'?{...clean,key:id,content:clean.content.slice(0,8000)}:undefined;
 return clean;
}
function stableStringify(value:unknown):string{
 if(Array.isArray(value))return '['+value.map(stableStringify).join(',')+']';
 if(value&&typeof value==='object')return '{'+Object.keys(value as Record<string,unknown>).sort().map(key=>JSON.stringify(key)+':'+stableStringify((value as Record<string,unknown>)[key])).join(',')+'}';
 return JSON.stringify(value);
}
function comparableTransferValue(kind:string,value:unknown,id:string){
 if(!value||typeof value!=='object')return value;
 const copy={...(value as Record<string,unknown>)};
 if(kind!=='agentMemory'&&kind!=='mobileTodo'){delete copy.id;delete copy.scope;delete copy.updatedAt;}
 if(kind==='agentMemory'){copy.key=id;delete copy.updatedAt;}
 return copy;
}
function transferHash(text:string){let hash=2166136261;for(let i=0;i<text.length;i++)hash=Math.imul(hash^text.charCodeAt(i),16777619);return (hash>>>0).toString(36)}
function conflictCopyValue(kind:string,value:Record<string,unknown>,id:string){
 if((kind==='studyNote'||kind==='conversation'||kind==='wrongAnswer'||kind==='homeworkReview')&&typeof value.title==='string')return {...value,id,title:`${value.title.trim()||'未命名'}（冲突副本）`};
 if(kind==='mobileTodo'&&typeof value.label==='string')return {...value,label:`${value.label.slice(0,170)}（冲突副本）`};
 if(kind==='agentMemory'&&typeof value.key==='string')return {...value,key:`${value.key}（冲突副本）`};
 return {...value,id};
}
export function importedTransferValue(kind:string,value:unknown,scope:string,id:string){
 const clean=projectTransferValue(kind,id,value);if(!clean)return;
 if(kind==='mobileTodo'||kind==='agentMemory')return clean;
 const recording=clean.recording&&typeof clean.recording==='object'?{...clean.recording,raw:{}}:undefined;
 const file=clean.file&&typeof clean.file==='object'?{...clean.file,raw:{}}:undefined;
 return {...clean,id,scope,updatedAt:Date.now(),...(recording?{recording}:{}),...(file?{file}:{})};
}
export function planTransferRows(existing:StrictWorkspaceRow[],incoming:StrictWorkspacePatch[],scope:string){
 const existingById=new Map(existing.map(row=>[row.kind+':'+row.id,row.value]));
 const planned=new Map<string,StrictWorkspacePatch>();
 let added=0,conflicts=0;
 for(const row of incoming){
   if(!groups.some(group=>group[0]===row.kind&&row.kind!=='files'))continue;
   const value=projectTransferValue(row.kind,row.id,row.value);if(!value)continue;
   const key=row.kind+':'+row.id,currentKey=planned.get(key)?.value??existingById.get(key);
   if(currentKey===undefined){planned.set(key,{kind:row.kind,id:row.id,value:importedTransferValue(row.kind,value,scope,row.id)});added++;continue;}
   const incomingComparable=dynamicComparable(row.kind,value,row.id),currentComparable=dynamicComparable(row.kind,projectTransferValue(row.kind,row.id,currentKey)??currentKey,row.id);
   if(stableStringify(incomingComparable)===stableStringify(currentComparable))continue;
   const conflictId=`${row.id}-conflict-${transferHash(stableStringify(incomingComparable))}`;
   const conflictKey=row.kind+':'+conflictId;
   if(existingById.has(conflictKey)||planned.has(conflictKey))continue;
   const conflictValue=conflictCopyValue(row.kind,value,conflictId);
   planned.set(conflictKey,{kind:row.kind,id:conflictId,value:importedTransferValue(row.kind,conflictValue,scope,conflictId)});conflicts++;
 }
 return {patches:[...planned.values()],added,conflicts};
}
function dynamicComparable(kind:string,value:unknown,id:string){return comparableTransferValue(kind,value,id)}
function clean(kind:string,id:string,value:any){return projectTransferValue(kind,id,value)}
function uniqueTransferPath(name:string,paths:Set<string>){
 const base='/workspace/收到的文件/'+name;if(!paths.has(base))return base;
 const dot=name.lastIndexOf('.'),stem=dot>0?name.slice(0,dot):name,ext=dot>0?name.slice(dot):'';
 for(let index=1;index<10000;index++){const candidate=`${stem} (${index})${ext}`;const path='/workspace/收到的文件/'+candidate;if(!paths.has(path))return path;}
 throw Error('同名文件过多，无法保存');
}
export async function mergeTransferPack(scope:string,pack:Pack,active:()=>boolean=()=>true){
 const kinds=groups.map(group=>group[0]).filter(kind=>kind!=='files');
 const existing=await readStrictWorkspaceRows(scope,kinds);
 const plan=planTransferRows(existing,pack.rows,scope);
 if(!active())throw Error('传输已取消');
 await commitStrictWorkspaceRows(scope,kinds,existing,plan.patches);
 if(!active())throw Error('传输已取消');
 const existingFiles=await listSandboxFiles(scope);
 const paths=new Set(existingFiles.files.map(file=>file.path));
 const plannedData=new Map<string,string>();
 let filesAdded=0,renamed=0;
 for(const file of pack.files){
   if(!active())throw Error('传输已取消');
   if(!/^[^/\\:]+$/.test(file.name)||file.name.startsWith('.'))continue;
   let target='/workspace/收到的文件/'+file.name,wasRenamed=false;
   if(paths.has(target)){
     let same=false;
     if(plannedData.has(target))same=plannedData.get(target)===file.data;
     else try{const existingData=await readSandboxFile(scope,target,{encoding:'base64',maxBytes:14000000});same=existingData.content===file.data&&!existingData.truncated;}catch{/* Treat an unreadable same-name file as a collision. */}
     if(same)continue;
     target=uniqueTransferPath(file.name,paths);wasRenamed=true;
   }
   await writeSandboxFile(scope,target,{base64:file.data,exportToDownloads:false});
   paths.add(target);plannedData.set(target,file.data);filesAdded++;if(wasRenamed)renamed++;
 }
 if(typeof window!=='undefined'){
   const kindsIn=plan.patches.map(patch=>patch.kind);
   if(kindsIn.includes('mobileTodo'))window.dispatchEvent(new Event('todo-update'));
   if(kindsIn.some(kind=>kind==='studyNote'||kind==='conversation'))window.dispatchEvent(new Event('canvas-library-changed'));
   if(kindsIn.includes('conversation'))window.dispatchEvent(new Event('canvas-chat-updated'));
   if(kindsIn.some(kind=>kind==='homeworkReview'||kind==='wrongAnswer')){window.dispatchEvent(new CustomEvent('canvas-homework-changed',{detail:scope}));if(kindsIn.includes('wrongAnswer'))window.dispatchEvent(new Event('yansi-mistakes-updated'));}
   if(kindsIn.includes('examTask'))for(const patch of plan.patches.filter(row=>row.kind==='examTask'))window.dispatchEvent(new CustomEvent('canvas-exam-task-changed',{detail:{scope,courseId:patch.id}}));
 }
 return {added:plan.added,conflicts:plan.conflicts,files:filesAdded,renamed,patches:plan.patches};
}
export function Transfer({scope}:{scope:string}){
 const [selected,pick]=useState(['conversation','studyNote','mobileTodo']),[code,show]=useState(''),[manual,enter]=useState('');
 const [hint,tell]=useState(''),[pending,review]=useState<Pack>(),[busy,lock]=useState(false);
 const epoch=useRef(0);
 const cancel=()=>{epoch.current++;void native('peerClose').catch(()=>{});show('');review(undefined);tell('');lock(false)};
 useEffect(()=>()=>{epoch.current++;void native('peerClose').catch(()=>{})},[]);
 useEffect(()=>{if(code){const timer=setTimeout(cancel,120000);return()=>clearTimeout(timer)}},[code]);
 async function run(fn:(id:number)=>Promise<void>){
   const id=++epoch.current;lock(true);tell('正在处理…');
   try{await fn(id)}catch(e){if(epoch.current===id)tell(e instanceof Error?e.message:'连接失败，请确认在同一局域网并重新生成二维码。')}finally{if(epoch.current===id)lock(false)}
 }
 async function send(id:number){
   const rows=(await readStrictWorkspaceRows(scope,selected.filter(k=>k!=='files'))).map(r=>({kind:r.kind,id:r.id,value:clean(r.kind,r.id,r.value)})).filter(r=>r.value);
   const files:FileRow[]=[];
   let bytes=0;
   if(selected.includes('files'))for(const file of (await listSandboxFiles(scope)).files.filter(f=>!f.readonly)){
     if(id!==epoch.current)return;
     bytes+=file.size;if(bytes>13500000)throw Error('工作区文件较大，请先导出大文件，或取消文件选项。');
     const data=await readSandboxFile(scope,file.path,{encoding:'base64',maxBytes:14000000});
     if(data.truncated)throw Error('文件过大，无法完整读取');
     files.push({name:file.name,data:data.content})
   }
   if(!rows.length&&!files.length)throw Error('所选分类还没有可传输内容');
   if(id!==epoch.current)return;
   const result=await native<{code:string}>('peerShare',{payload:JSON.stringify({rows,files})});
   if(id===epoch.current){show(result.code);tell(rows.length+' 条记录 · '+files.length+' 个文件，二维码两分钟内有效')}
 }
 async function receive(id:number){
   const key=manual.trim()||(await native<{code:string}>('peerScan')).code;
   if(!key)throw Error('未扫码，可授权相机后重试');
   if(epoch.current!==id)return;
   const data:Pack=JSON.parse((await native<{payload:string}>('peerReceive',{code:key})).payload);
   if(epoch.current!==id)return;
   if(!Array.isArray(data.rows)||!Array.isArray(data.files))throw Error('数据格式错误');
   review(data);enter('');tell('收到 '+data.rows.length+' 条记录、'+data.files.length+' 个文件。同 ID 不同内容会保存冲突副本，同名文件会自动重命名。')
 }
 async function merge(id:number){
   if(!pending)return;
   const result=await mergeTransferPack(scope,pending,()=>epoch.current===id);
   review(undefined);tell(`已新增 ${result.added} 条记录${result.conflicts?`、保存 ${result.conflicts} 条冲突副本`:''}、${result.files} 个文件${result.renamed?`（${result.renamed} 个同名文件已重命名）`:''}。`);
 }
 return <section className="ms-box ms-peer">
 <p>两台设备连接同一 Wi-Fi 或热点。仅向自己的设备展示二维码，不传输账号凭证与密钥。</p>
 <div className="ms-peer-stage" style={{position:'relative',minHeight:300}}>
 <div style={{opacity:pending||code?0:1,pointerEvents:pending||code?'none':'auto',position:pending||code?'absolute':undefined,inset:pending||code?0:undefined,transition:'opacity .2s ease'}} aria-hidden={!!(pending||code)}>
 <header>选择发送内容<small>{selected.length} / {groups.length}</small></header><div>{groups.map(([k,name])=><button key={k} disabled={busy} aria-pressed={selected.includes(k)} onClick={()=>pick(selected.includes(k)?selected.filter(x=>x!==k):[...selected,k])}>{name}{selected.includes(k)&&<Check size={16} aria-hidden="true"/>}</button>)}</div>
 <button disabled={busy||!selected.length} onClick={()=>void run(send)}>生成发送码</button>
 <button className="ms-peer-receive" disabled={busy} onClick={()=>void run(receive)}><ScanLine size={17}/>{manual?'接收':'扫码接收'}</button>
 <details onToggle={e=>{if(!e.currentTarget.open)enter('')}}><summary>使用一次性传输码</summary><input autoComplete="off" placeholder="粘贴传输码" aria-label="一次性传输码" type="password" value={manual} onChange={e=>enter(e.target.value)}/></details></div>
 {code&&<div style={{display:'flex',flexDirection:'column',alignItems:'center',animation:'nativeSoftFade .2s ease-out'}}><QRCodeSVG value={code} size={204} marginSize={4}/><details><summary>显示一次性传输码</summary><code>{code}</code></details></div>}
 {pending&&<div style={{minHeight:220,display:'flex',flexDirection:'column',justifyContent:'center',gap:12,animation:'nativeSoftFade .2s ease-out'}}><p>已收到对方传输的数据，确认后合并到本机。相同内容会自动跳过，冲突内容会保留副本。</p>{!busy&&<button onClick={()=>void run(merge)}>确认导入</button>}</div>}
 {busy&&<div role="status" style={{position:'absolute',top:8,left:'50%',transform:'translateX(-50%)',padding:'5px 12px',borderRadius:999,background:'var(--card)',boxShadow:'0 2px 10px rgba(0,0,0,.12)',fontSize:12,pointerEvents:'none'}}>正在处理传输…</div>}
 </div>
 <p role="status">{hint}</p>
 <div style={{minHeight:40}}><button style={{visibility:(code||pending||busy)?'visible':'hidden'}} disabled={!!pending&&busy} onClick={cancel}>取消</button></div></section>
}

export function DownloadFolderCard(){
 const [name,setName]=useState('');const [busy,setBusy]=useState(false);const [error,setError]=useState('');
 useEffect(()=>{
  const refresh=()=>void native<{name?:string}>('downloadFolder').then(r=>setName(r.name||'')).catch(()=>setError('无法读取目录，请重新选择'));
  refresh();window.addEventListener('download-folder-changed',refresh);return()=>window.removeEventListener('download-folder-changed',refresh);
 },[]);
 async function choose(){
  setBusy(true);setError('');try{const folder=await native<{name?:string}>('pickDownloadFolder');if(folder.name)setName(folder.name)}catch{setError('请选择允许写入的文件夹')}finally{setBusy(false)}
 }
 return <button type="button" className="ms-box ms-storage" disabled={busy} onClick={choose}>
  <header><FolderOpen size={19}/>下载文件夹<ArrowUpRight size={18}/></header>
  <strong style={{display:'block',margin:'8px 0 3px',overflowWrap:'anywhere',fontSize:16,fontWeight:600}}>{busy?'正在选择…':name||'选择保存位置'}</strong>
  <small>{error||(name?'点按更换，原文件保留':'首次下载时也可选择')} · 不占工作区额度</small>
 </button>
}

export function MobileMemory({scope}:{scope:string}){
 const [rows,setRows]=useState<{id:string;value:{key:string;content:string}}[]>([]);
 const [chats,setChats]=useState<Conversation[]>([]);
 const [error,setError]=useState('');
 const [confirmId,setConfirmId]=useState('');
 const confirmTimer=useRef<number|undefined>(undefined);
 useEffect(()=>()=>window.clearTimeout(confirmTimer.current),[]);
 const askDelete=(id:string)=>{setConfirmId(id);window.clearTimeout(confirmTimer.current);confirmTimer.current=window.setTimeout(()=>setConfirmId(''),5000)};
 const remove=async(id:string)=>{window.clearTimeout(confirmTimer.current);try{await deleteWorkspaceRecord(scope,'agentMemory',id);setConfirmId('');setRows(list=>list.filter(r=>r.id!==id))}catch{setError('删除失败')}};
 useEffect(()=>{let active=true;Promise.all([listWorkspaceRecords<{key:string;content:string}>(scope,'agentMemory'),listConversations(scope)]).then(([memo,history])=>{if(active){setRows(memo);setChats(history)}}).catch(()=>setError('暂时无法读取本机记录'));return()=>{active=false}},[scope]);
 return <div className="mobile-memory">
 <h3>对话用量</h3><p>{chats.length} 个对话 · {chats.reduce((sum,c)=>sum+c.messages.length,0)} 条消息</p>
 {chats.filter(c=>c.contextUsage).map(c=><p key={c.id}>{c.title} · {c.contextUsage!.usedTokens} / {c.contextUsage!.windowTokens} Token</p>)}
 {!chats.some(c=>c.contextUsage)&&<small>暂无模型返回的上下文用量</small>}
 <h3>本机记忆 · {rows.length}</h3>{error&&<p role="alert">{error}</p>}
 {!rows.length&&<p>划词保存的摘录和砚思记住的内容会显示在这里。</p>}
 {rows.map(row=><section key={row.id} className="ms-box"><strong>{row.value.key}</strong><p>{row.value.content}</p>{confirmId===row.id?<span style={{display:'inline-flex',gap:8,animation:'nativeSoftFade .15s ease-out'}}><button className="button compact danger" style={{background:'#b42318',color:'#fff'}} onClick={()=>void remove(row.id)}>确认删除</button><button className="text-button" onClick={()=>setConfirmId('')}>取消</button></span>:<button className="text-button" onClick={()=>askDelete(row.id)}>删除</button>}</section>)}
 </div>
}
