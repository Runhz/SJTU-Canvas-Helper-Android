import {mergeExamResumes,projectExamResume,restoreExamResume,type ExamResume} from './androidExamResume';
import type {ExamAttempt} from './examTaskModel';
import {projectStudyPreference,studyPreferenceKind} from './androidStudyPreferences';

// Only these record kinds and fields can cross the Android study-sync boundary.
export const studyKinds=['studyNote','conversation','examTask','homeworkReview','wrongAnswer',studyPreferenceKind] as const;
export type StudyKind=typeof studyKinds[number];
export const syncMeta='androidStudySyncMeta';
export const noteDeletion='androidStudyNoteDeletion';
export const conversationDeletion='androidStudyConversationDeletion';
export const strictKinds=[...studyKinds,syncMeta,noteDeletion,conversationDeletion];
export const deletionKind=(kind:StudyKind)=>kind==='studyNote'?noteDeletion:kind==='conversation'?conversationDeletion:undefined;
export const isStudyKind=(v:unknown):v is StudyKind=>studyKinds.some(kind=>kind===v);
export const object=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
const id=(v:unknown)=>typeof v==='string'&&v.length>0&&v.length<=1024&&!/[\x00-\x1f\x7f]/.test(v)?v:undefined;
export const recordId=id;
const canvasId=(v:unknown)=>typeof v==='string'&&/^\d{1,20}$/.test(v)?v:undefined;
const assignment=(v:unknown)=>typeof v==='string'&&/^\d{1,20}:\d{1,20}$/.test(v)?v:undefined;
const time=(v:unknown)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0?v:undefined;
export interface StudyProjection{value?:Record<string,unknown>;reason?:string}
const unsafeText=/data\s*:[^\s;,]+[;,]|\b(?:file|content):\/\/|\bBearer\s+[A-Za-z0-9_.~\-]+|\b(?:JAAuthCookie|Canvas[_ -]?Token|Authorization|API[_ -]?Key)\s*[:=]|\bsk-[A-Za-z0-9_-]{16,}/i;
function textResult(v:unknown,max:number,label:string):{value?:string;reason?:string}{
  if(typeof v!=='string'||!v.trim())return {reason:`${label}为空`};
  if(v.length>max)return {reason:`${label}超过 ${max} 字符`};
  // Data URLs, local file references, credential assignments and known key formats are never exported.
  if(unsafeText.test(v))return {reason:`${label}包含凭据、数据链接或本地文件引用`};
  return {value:v};
}
const text=(v:unknown,max:number)=>textResult(v,max,'内容').value;
const date=(v:unknown)=>typeof v==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(v)?v:undefined;
const clean=(v:Record<string,unknown>)=>Object.fromEntries(Object.entries(v).filter(([,value])=>value!==undefined));

function noteProjection(v:Record<string,unknown>):StudyProjection{
  const title=textResult(v.title,256,'笔记标题');if(!title.value)return {reason:title.reason};
  const body=textResult(v.body,12000,'笔记正文');if(!body.value)return {reason:body.reason};
  const r=object(v.recording), f=object(v.file), rid=canvasId(r.id), fid=canvasId(f.id);
  const recording=rid&&['canvas','videoSpace','legacy'].includes(String(r.source))?clean({id:rid,title:text(r.title,256)??title.value,courseId:canvasId(r.courseId)||'',source:r.source,materialsId:time(r.materialsId)||0}):undefined;
  const file=fid?clean({id:fid,name:text(f.name,256)??'课程文件',kind:text(f.kind,20)??'',size:text(f.size,40)??'',updated:text(f.updated,40)??''}):undefined;
  return {value:clean({title:title.value,body:body.value,courseId:canvasId(v.courseId)||'',recording,file,positionMs:time(v.positionMs),page:time(v.page)})};
}

const chatText=(v:unknown,max:number)=>{
  const result=text(v,max);
  return result&&!/(?:https?:\/\/|www\.|mailto:|\b[A-Za-z]:\\|\]\(\s*#(?:video|file)=|<img\b|\b[a-zA-Z0-9+/]{180,}={0,2})/i.test(result)?result:undefined;
};
function chatTextResult(v:unknown,max:number,label:string):{value?:string;reason?:string}{
  if(typeof v!=='string'||!v.trim())return {reason:`${label}为空`};
  if(v.length>max)return {reason:`${label}超过 ${max} 字符`};
  if(unsafeText.test(v))return {reason:`${label}包含凭据或本地文件引用`};
  if(/(?:https?:\/\/|www\.|mailto:|\b[A-Za-z]:\\|\]\(\s*#(?:video|file)=|<img\b|\b[a-zA-Z0-9+/]{180,}={0,2})/i.test(v))return {reason:`${label}包含链接、附件、图片或长编码内容`};
  return {value:v};
}
const safeChatMode=(p:unknown)=>{
  const payload=object(p);
  return payload.mode==='agent'&&Object.keys(object(payload.args)).every(k=>['title','studyAssist','learningSkill','readMode','subtitleScope','excludePreviousImage','contextLabel'].includes(k));
};
function conversationProjection(v:Record<string,unknown>):StudyProjection{
  const title=chatTextResult(v.title,256,'对话标题');if(!title.value)return {reason:title.reason};
  const createdAt=time(v.createdAt);if(createdAt===undefined)return {reason:'对话创建时间无效'};
  if(!Array.isArray(v.messages)||!v.messages.length)return {reason:'没有可同步的消息'};
  if(v.messages.length>40)return {reason:'对话超过 40 条消息'};
  const wire=v.payload===undefined&&!('source' in v);
  if(!wire&&v.source!=='agent')return {reason:'仅同步来源为智能体的纯文字对话'};
  if(!wire&&v.interrupted===true)return {reason:'回答尚未完成或已中断'};
  if(!wire&&!safeChatMode(v.payload))return {reason:'对话包含图片、附件或非纯文字输入' };
  if(!wire&&Array.isArray(v.turns)&&v.turns.some(t=>!safeChatMode(object(t).payload)))return {reason:'含附资料的对话轮次' };
  const messages=[];
  for(const raw of v.messages){const m=object(raw);if(m.role!=='user'&&m.role!=='assistant')return {reason:'消息角色无效' };const content=chatTextResult(m.content,6000,m.role==='user'?'用户消息':'助手消息');if(!content.value)return {reason:content.reason};messages.push({role:m.role,content:content.value});}
  if(messages.map(m=>m.content).join('').length>24000)return {reason:'对话总文字超过 24000 字符'};
  return {value:{title:title.value,createdAt,messages}};
}

const resumeText=(value:unknown,max:number)=>chatText(value,max);
function exam(v:Record<string,unknown>){
  const courseId=canvasId(v.courseId);if(!courseId||v.version!==1||!Array.isArray(v.history)||v.history.length>5)return undefined;
  const history=v.history.map(raw=>{const h=object(raw);return clean({id:text(h.id,120),at:time(h.at),score:time(h.score),max:time(h.max)});});
  if(history.some(h=>!h.id||h.at===undefined||typeof h.score!=='number'||h.score>6||h.max!==6))return undefined;
  const source=Array.isArray(v.resume)?v.resume:[v.attempt,...(Array.isArray(v.resumeBackups)?v.resumeBackups:[])];
  const resume=mergeExamResumes(source.flatMap(item=>{const row=projectExamResume(item,resumeText);return row?[row]:[];}));
  return history.length||resume.length?{version:1,courseId,history,...(resume.length?{resume}:{})}:undefined;
}

function review(v:Record<string,unknown>){
  const assignmentId=assignment(v.assignmentId),title=text(v.title,256),submittedAt=date(v.submittedAt);
  if(!assignmentId||!title||!submittedAt||v.status!=='complete'||!Array.isArray(v.items)||v.items.length>30)return undefined;
  const items=v.items.flatMap(raw=>{const item=object(raw),requirement=text(item.requirement,1800),detail=text(item.detail,1800);return requirement&&detail&&['pass','issue','verify'].includes(String(item.status))?[{requirement,status:item.status,detail,evidence:[]}]:[];});
  return clean({assignmentId,title,submittedAt,status:'complete',attempt:time(v.attempt),items});
}

function courseWrongProjection(v:Record<string,unknown>):StudyProjection|undefined{
  if(typeof v.course_id!=='string'||(!('my_mistake' in v)&&!('correct_analysis' in v)))return undefined;
  const courseId=v.course_id.trim();if(!courseId||courseId.length>128)return {reason:'课程标识无效'};
  const title=textResult(v.title,300,'错题标题');if(!title.value)return {reason:title.reason};
  const question=textResult(v.question,12000,'错题题目');if(!question.value)return {reason:question.reason};
  const mine=textResult(v.my_mistake,6000,'错因');if(!mine.value)return {reason:mine.reason};
  const analysis=textResult(v.correct_analysis,12000,'正确解析');if(!analysis.value)return {reason:analysis.reason};
  const tags=Array.isArray(v.tags)?v.tags.filter(tag=>typeof tag==='string'&&tag.trim()).slice(0,12).map(tag=>tag.trim().slice(0,40)):[];
  const mastery=['pending','reviewing','mastered'].includes(String(v.mastery))?String(v.mastery):'pending';
  const source=['manual','ai_chat','agent','seed'].includes(String(v.source))?String(v.source):'manual';
  const reviewCount=Number.isFinite(Number(v.review_count))?Math.max(0,Math.floor(Number(v.review_count))):0;
  const createdAt=time(v.created_at)??0;
  const reviewed=typeof v.last_reviewed_at==='number'&&Number.isFinite(v.last_reviewed_at)&&v.last_reviewed_at>=0?Math.floor(v.last_reviewed_at):null;
  const nextReview=time(v.next_review_at)??createdAt;
  const assignmentId=text(v.assignmentId,200)??`${courseId}:course-${recordId(v.id)||'sync'}`;
  return {value:clean({course_id:courseId,course_name:text(v.course_name,256)??courseId,title:title.value,question:question.value,my_mistake:mine.value,correct_analysis:analysis.value,tags,mastery,review_count:reviewCount,created_at:createdAt,last_reviewed_at:reviewed,next_review_at:nextReview,source,assignmentId,reviewId:text(v.reviewId,200)??`course:${recordId(v.id)||'sync'}`})};
}
function wrongProjection(v:Record<string,unknown>):StudyProjection{
  const course=courseWrongProjection(v);if(course)return course;
  const reviewId=id(v.reviewId), assignmentId=id(v.assignmentId),title=text(v.title,256),submittedAt=date(v.submittedAt),question=text(v.question,1800);
  if(!reviewId)return {reason:'作业错题缺少复查版本标识'};
  if(!assignmentId)return {reason:'作业错题缺少作业标识'};
  if(!title)return {reason:'作业错题缺少标题或包含敏感内容'};
  if(!submittedAt)return {reason:'作业错题提交时间无效'};
  if(!question)return {reason:'作业错题缺少题目或包含敏感内容'};
  return {value:{reviewId,assignmentId,title,submittedAt,question,submittedAnswer:text(v.submittedAnswer,1800)??'',correctAnswer:text(v.correctAnswer,1800)??'',rationale:text(v.rationale,1800)??'',evidence:[]}};
}

export function projectStudyValueDetailed(kind:StudyKind,raw:unknown,recordKey?:string):StudyProjection{
  const v=object(raw);
  switch(kind){
    case 'studyNote':return noteProjection(v);
    case 'conversation':return conversationProjection(v);
    case 'examTask':{const value=exam(v);return value?{value}:{reason:'备考记录缺少课程、成绩或有效进度'};}
    case 'homeworkReview':{const value=review(v);return value?{value}:{reason:'作业复查缺少可同步的检查项'};}
    case 'wrongAnswer':return wrongProjection(v);
    case studyPreferenceKind:{const value=projectStudyPreference(recordKey,v);return value?{value}:{reason:'偏好字段不在同步范围'};}
  }
}
export function projectStudyValue(kind:StudyKind,raw:unknown,recordKey?:string):Record<string,unknown>|undefined{
  return projectStudyValueDetailed(kind,raw,recordKey).value;
}

export function importedStudyValue(kind:StudyKind,value:Record<string,unknown>,scope:string,key:string,existing:unknown){
  const old=object(existing),updatedAt=Math.max(Date.now(),(time(old.updatedAt)||0)+1);
  if(kind==='studyNote'){
    const projected=object(value.recording), f=object(value.file);
    return {...value,id:key,scope,updatedAt,
      ...(typeof old.image==='string'?{image:old.image}:{}),...(typeof old.conversationId==='string'?{conversationId:old.conversationId}:{}),
      ...(value.recording?{recording:{...projected,raw:{}}}:{}),...(value.file?{file:{...f,raw:{id:Number(f.id)}}}:{})};
  }
  if(kind===studyPreferenceKind)return value;
  if(kind==='conversation')return {...value,id:key,scope,source:'agent',payload:{mode:'agent',args:{}},draft:typeof old.draft==='string'?old.draft:'',readMode:'relevant',interrupted:false,updatedAt};
  if(kind==='examTask'){
    const {resume,...record}=value;
    if(!Array.isArray(resume)||!resume.length)return {...record,updatedAt,...(old.attempt?{attempt:old.attempt}:{}),...(old.resumeBackups?{resumeBackups:old.resumeBackups}:{})};
    const local=[old.attempt,...(Array.isArray(old.resumeBackups)?old.resumeBackups:[])].filter(Boolean) as ExamAttempt[];
    const restored=(resume as ExamResume[]).map(row=>restoreExamResume(row,local.find(a=>a.id===row.id)));
    // The current local attempt stays open. A competing attempt can be opened explicitly.
    const currentId=object(old.attempt).id;
    const current=restored.find(row=>row.id===currentId)??old.attempt as ExamAttempt|undefined??restored[0];
    const remaining=[...local.filter(row=>!restored.some(remote=>remote.id===row.id)),...restored].filter(row=>row.id!==current.id);
    return {...record,updatedAt,attempt:current,...(remaining.length?{resumeBackups:remaining.slice(0,4)}:{})};
  }
  if(kind==='homeworkReview')return {...value,id:key,updatedAt,coverage:['此 Android 同步记录不包含原文引用；请在原设备查看证据。']};
  return {...value,id:key,updatedAt};
}
