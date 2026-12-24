import type {AiPayload} from './chatHistory';
import {subtitleTime,type SubtitleLine} from './study';
export interface StudyTurn{id:string;messageIndex:number;payload:AiPayload;status:'open'|'understood'|'later';createdAt:number}
export interface StudySymbol{symbol:string;meaning:string;evidence:string;positionMs:number}
export interface AiPreset{id:string;label:string;prompt:string;favorite:boolean}
export const defaultPresets:AiPreset[]=[
  {id:'explain',label:'解释这一步',prompt:'请先用简短的话解释当前位置的关键一步，再说明必要的条件。',favorite:true},
  {id:'derive',label:'展开推导',prompt:'请逐步展开当前内容中省略的推导，说明每一步依据。',favorite:true},
  {id:'example',label:'举个例子',prompt:'请针对当前知识点举一个具体例子，并指出适用条件。',favorite:true},
  {id:'hint',label:'给我提示',prompt:'先给一个能让我继续思考的提示，不要一次讲完；等我回答后再继续。',favorite:false},
  {id:'check',label:'检查我的理解',prompt:'请根据我们刚才讨论的内容，给我一个很短的问题检查理解，等我回答后再解释。',favorite:false},
  {id:'prerequisite',label:'补前置知识',prompt:'请补充理解当前这一步必需的前置知识，再联系回本堂课。',favorite:false},
];
export function loadPresets(scope:string):AiPreset[]{try{const rows=JSON.parse(localStorage.getItem(`canvas-ai-presets-v1:${scope}`)||'null');if(Array.isArray(rows)){const valid=rows.filter(r=>typeof r.id==='string'&&typeof r.label==='string'&&r.label.trim()&&r.label.length<=40&&typeof r.prompt==='string'&&r.prompt.trim()&&r.prompt.length<=4000).map(r=>({id:r.id,label:r.label,prompt:r.prompt,favorite:r.favorite===true}));if(valid.length)return valid.slice(0,30)}}catch{}return defaultPresets.map(r=>({...r}))}
export function savePresets(scope:string,rows:AiPreset[]){localStorage.setItem(`canvas-ai-presets-v1:${scope}`,JSON.stringify(rows.slice(0,30)))}
export function nearbyLecture(lines:SubtitleLine[],positionMs:number){
  // Include complete preceding utterances, with a small backwards boundary allowance.
  const end=Math.max(0,positionMs),start=Math.max(0,end-150000);
  const selected=lines.filter(l=>l.bg<=end&&l.bg>=start);if(!selected.length){const last=lines.filter(l=>l.bg<=end).slice(-1);selected.push(...last)}
  return selected;
}
export function lecturePayload(title:string,resourceId:string,courseId:string,positionMs:number,lines:SubtitleLine[],screenshot?:string):AiPayload{
  const selected=nearbyLecture(lines,positionMs),points=[...new Set([...selected.map(l=>Math.floor(l.bg/1000)),Math.floor(Math.max(0,positionMs)/1000)])];
  const fromMs=selected[0]?.bg??Math.max(0,positionMs),toMs=selected[selected.length-1]?.ed??Math.max(fromMs,positionMs);
  return{mode:'materials',args:{title,resourceId,courseId,positionMs,positionLabel:subtitleTime(positionMs),studyAssist:true,subtitleScope:'nearby',retainLectureFiles:true,lectureBackground:{title,resourceId,lines},sourceManifest:[{kind:'transcript',id:resourceId,title,fromMs,toMs},...(screenshot?[{kind:'image',id:`${resourceId}:${positionMs}`,title:`${title} · ${subtitleTime(positionMs)}`,positionMs}]:[])],contextLabel:selected.length?`${subtitleTime(selected[0].bg)}—${subtitleTime(positionMs)}`:'当前画面',text:selected.map(l=>`[${subtitleTime(l.bg)}](#video=${encodeURIComponent(resourceId)}&t=${Math.floor(l.bg/1000)}) ${l.res}`).join('\n'),timePoints:points,subtitleLines:selected,...(screenshot?{screenshot}:{})}};
}
const marker='<study_meta>';
const ASSISTANT_OFFER_PREFIX=/^(?:请问)?(?:你|您)(?:想不想|要不要|需不需要|是否需要|希望|想要?)(?:进一步|再)?(?:知道|了解一下|看看)|^(?:(?:请问)?(?:你|您)(?:想不想|要不要|需不需要|是否需要|希望|想要?)?(?:让我|我)?|(?:请问)?(?:需要|要不要|想不想|是否需要|可否)(?:我|让我)|(?:我可以|我能|让我|由我))(?:再|先|继续|进一步)?(?:为你|为您|帮你|帮您|给你|给您)?/;
const ASSISTANT_WH_START=/^(?:什么|为什么|为何|怎么|怎样|如何|哪|几|多少|是否)/;
export function sanitizeFollowUpQuestion(raw:string):string{
  let q=raw.trim().replace(/^[\s\-•*\d.、)）]+/,'').replace(/^(?:Q|问)\s*[:：]\s*/i,'').trim();
  if(!q||q.length>180)return '';
  const hadPrefix=ASSISTANT_OFFER_PREFIX.test(q);
  if(hadPrefix){
    q=q.replace(ASSISTANT_OFFER_PREFIX,'').trim();
    q=q.replace(/^(?:来)?(?:吗|呢)\s*/,'').trim();
    q=q.replace(/(?:，?\s*(?:好吗|行吗|可以吗|需要吗|要吗|对吗))*\s*(?:吗|呢)?[？?]*$/,'').trim();
    q=q.replace(/[，,。；;：:\s]+$/,'').trim();
    if(!q)return '';
    if(ASSISTANT_WH_START.test(q)||/[什么为什么怎么如何谁哪]$/.test(q))q+='？';
  }
  return q.slice(0,180);
}
export function visibleAnswer(raw:string){
  let out=raw.replace(/<study_meta>[\s\S]*?<\/study_meta>/gi,'');
  const openRe=/<study_meta\b[^>]*>/gi;
  let lastOpen=-1,match:RegExpExecArray|null;
  while((match=openRe.exec(out)))lastOpen=match.index;
  if(lastOpen>=0){
    const tail=out.slice(lastOpen),openEnd=tail.indexOf('>');
    const afterOpen=openEnd>=0?tail.slice(openEnd+1):'';
    const jsonLike=/^(?:[{\[\],:\s]|"(?:[^"\\]|\\.)*(?:"|$))*$/.test(afterOpen);
    if(tail.length<4000&&jsonLike&&!/\n\s*\n/.test(afterOpen))out=out.slice(0,lastOpen).trimEnd();
  }
  for(let n=marker.length-1;n>0;n--)if(out.endsWith(marker.slice(0,n)))return out.slice(0,-n).trimEnd();
  return out.replace(/\n{3,}/g,'\n\n').trimEnd();
}
export function parseStudyAnswer(raw:string,payload:AiPayload){
  const answer=visibleAnswer(raw);let questions:string[]=[],symbols:StudySymbol[]=[];
  const blocks=[...raw.matchAll(/<study_meta>([\s\S]*?)<\/study_meta>/gi)].map(m=>m[1]);
  for(const block of blocks)try{const meta=JSON.parse(block);
    if(Array.isArray(meta.questions))questions=Array.from(new Set<string>([...questions,...meta.questions.filter((q:unknown):q is string=>typeof q==='string').map(sanitizeFollowUpQuestion).filter(Boolean)])).slice(0,3);
    const background=payload.args.lectureBackground as {resourceId?:string;lines?:SubtitleLine[]}|undefined;
    const sources=[String(payload.args.text||''),...(background?.resourceId===payload.args.resourceId&&Array.isArray(background?.lines)?background.lines.map(l=>l.res):[]),...(Array.isArray(payload.args.documents)?payload.args.documents.filter(d=>d&&typeof d.text==='string').map(d=>d.text as string):[])];
    if(Array.isArray(meta.symbols))symbols=meta.symbols.filter((s:StudySymbol)=>s&&typeof s.symbol==='string'&&s.symbol.length>0&&s.symbol.length<=60&&typeof s.meaning==='string'&&s.meaning.length<=400&&typeof s.evidence==='string'&&s.evidence.length>=4&&s.evidence.length<=300&&sources.some(source=>source.includes(s.evidence))).slice(0,12).map((s:StudySymbol)=>({...s,positionMs:Number(payload.args.positionMs)||0}));
  }catch{}
  return{answer,questions,symbols};
}
