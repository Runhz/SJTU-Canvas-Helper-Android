import {useEffect,useRef,useState} from 'react';
import {ArrowUpRight,Bookmark,Check,MessageCircle,Pin,X} from 'lucide-react';
import {listConversations,saveConversation,conversationDeleted,type Conversation,type AiPayload} from './chatHistory';
import {sourceJob,chatJob,subscribeChat,patchChat} from './chatSession';
import {subtitleTime} from './study';
import {RichAnswer} from './DeferredAnswer';
import './studyNativeMotion.css';
export function LectureQuestions({scope,resourceId,positionMs,onAsk,onSeek}:{scope:string;resourceId:string;positionMs:number;onAsk:(payload:AiPayload)=>void;onSeek:(ms:number)=>void}){
  const [row,setRow]=useState<Conversation>(),revision=useRef('');
  useEffect(()=>{let active=true,ticket=0;const source=`materials:${resourceId}`;revision.current='';setRow(undefined);
    const refresh=()=>{const job=sourceJob(scope,source);if(job){const key=job.row.id+':'+job.busy+':'+job.row.pinned+':'+(job.row.turns||[]).map(t=>t.id+t.status).join('|');if(key!==revision.current){revision.current=key;if(active)setRow(job.row)}}};
    const load=()=>{const request=++ticket;void listConversations(scope).then(rows=>{if(!active||request!==ticket)return;const stored=rows.find(r=>r.source===source&&!conversationDeleted(scope,r.id)),live=sourceJob(scope,source)?.row;const next=live&&(!stored||live.id===stored.id||live.updatedAt>=stored.updatedAt)?live:stored;setRow(next)}).catch(()=>{})};
    const removed=(event:Event)=>{const detail=(event as CustomEvent).detail;if(detail?.scope!==scope)return;revision.current='';setRow(current=>current?.id===detail.id?undefined:current);load()};
    load();refresh();const unsubscribe=subscribeChat(refresh);window.addEventListener('canvas-conversation-deleted',removed);return()=>{active=false;unsubscribe();window.removeEventListener('canvas-conversation-deleted',removed)};
  },[scope,resourceId]);
  if(!row)return null;const turns=row.turns||[],last=turns[turns.length-1];
  const groups:{label:string;positionMs:number;count:number;status:'open'|'understood'|'later';title:string}[]=[],byLabel=new Map<string,number>();
  for(const t of turns){
    if(!Number.isFinite(t.payload.args.positionMs))continue;
    const ms=Number(t.payload.args.positionMs),label=String(t.payload.args.positionLabel||subtitleTime(ms)),q=row.messages[t.messageIndex]?.content||'';
    const existing=byLabel.get(label);
    if(existing===undefined){byLabel.set(label,groups.length);groups.push({label,positionMs:ms,count:1,status:t.status,title:q});continue;}
    const g=groups[existing];g.count++;if(t.status==='later'||(g.status!=='later'&&t.status==='open'))g.status=t.status;if(q)g.title=q;
  }
  const open=(turn=last)=>onAsk({mode:(turn?.payload||row.payload).mode,args:{...(turn?.payload||row.payload).args,conversationId:row.id,...(turn?{turnId:turn.id}:{})}});
  return <div className="lecture-questions-wrap">
    {last&&<div className="study-continuity"><MessageCircle size={19}/><div><strong>{sourceJob(scope,row.source)?.busy?'AI 正在回答':last.status==='later'?'还有一个问题待回看':'接着上次的问题'}</strong><p>{row.messages[last.messageIndex]?.content?.split('\n')[0]||'课堂提问'} · {String(last.payload.args.positionLabel||subtitleTime(Number(last.payload.args.positionMs)||0))}</p></div><button className="continue-question" onClick={()=>open()}>继续问<ArrowUpRight size={15}/></button></div>}
    {row.pinned&&<details className="study-pinned" open><summary><Pin size={12}/> 固定解释 <button className="text-button" aria-label="取消固定解释" onClick={e=>{e.preventDefault();const next={...(chatJob(row.id)?.row||row),pinned:''};patchChat(next);void saveConversation(next);setRow(next)}}><X size={13}/></button></summary><RichAnswer text={row.pinned}/></details>}
    {!!turns.length&&<><div className="lecture-question-dots" aria-label="提问时间轴">{groups.map(g=><button key={g.label} className={g.status} title={g.count>1?`${g.title}（共 ${g.count} 个问题）`:g.title} onClick={()=>onSeek(g.positionMs)}>{g.status==='understood'?<Check size={11}/>:g.status==='later'?<Bookmark size={11}/>:<MessageCircle size={11}/>} {g.label}{g.count>1&&<span className="dot-count">×{g.count}</span>}</button>)}</div><details className="lecture-question-tray"><summary>本堂问题 · {turns.length}{turns.some(t=>t.status==='later')?` · ${turns.filter(t=>t.status==='later').length} 个待回看`:''}</summary>{turns.map(t=><div key={t.id} className="question-trail-item"><button onClick={()=>open(t)}>{row.messages[t.messageIndex]?.content?.split('\n')[0]}<small>{String(t.payload.args.positionLabel||'课堂')} · {t.status==='understood'?'已理解':t.status==='later'?'稍后再看':'待理解'}</small></button><button className="text-button" onClick={()=>onSeek(Number.isFinite(t.payload.args.positionMs)?Number(t.payload.args.positionMs):positionMs)}>回看</button></div>)}</details></>}
  </div>;
}
