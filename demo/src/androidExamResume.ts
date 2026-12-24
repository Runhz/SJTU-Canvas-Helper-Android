import type {ExamAttempt,ExamGrade,ExamPlan,ExamQuestion} from './examTaskModel';

const observedOnlyOnDevice='原图片及识读文本未同步，请在作答设备核对。';
const object=(value:unknown):Record<string,unknown>=>value&&typeof value==='object'&&!Array.isArray(value)?value as Record<string,unknown>:{};
const timestamp=(value:unknown):value is number=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0;
const lexical=(a:string,b:string)=>a<b?-1:a>b?1:0;
const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
export const EXAM_RESUME_LIMIT=4;
type SafeText=(value:unknown,max:number)=>string|undefined;
export interface ExamResume {
  id:string;startedAt:number;progressAt:number;retest:boolean;focus:string;sources:string[];
  questions:ExamQuestion[];grades:(ExamGrade|null)[];plan?:ExamPlan;checkedSteps?:number[];
}

/** Only the task and progress cross devices; no original answer text, draft, photo, or OCR text. */
export function projectExamResume(raw:unknown,safe:SafeText):ExamResume|undefined{
  const a=object(raw),id=safe(a.id,120),focus=safe(a.focus,300);
  if(!id||focus===undefined||!timestamp(a.startedAt)||a.progressAt!==undefined&&!timestamp(a.progressAt)||!Array.isArray(a.sources)||a.sources.length>8||!Array.isArray(a.questions)||a.questions.length!==3||!Array.isArray(a.grades)||a.grades.length!==3)return undefined;
  const sources=a.sources.map(value=>safe(value,190));if(sources.some(value=>!value))return undefined;
  const questions:ExamQuestion[]=[];
  for(const rawQuestion of a.questions){const q=object(rawQuestion),topic=safe(q.topic,70),prompt=safe(q.prompt,360);if(!topic?.trim()||!prompt?.trim())return undefined;questions.push({topic,prompt});}
  const grades:(ExamGrade|null)[]=[];
  for(const item of a.grades){
    if(item===null){grades.push(null);continue;}
    const g=object(item),score=g.score,feedback=safe(g.feedback,550),reference=safe(g.reference,650),input=g.input;
    if(!timestamp(score)||score>2||!feedback?.trim()||!reference?.trim()||(input!=='text'&&input!=='photo'&&input!=='both'))return undefined;
    grades.push({score,feedback,reference,input,...(input==='text'?{}:{observedAnswer:observedOnlyOnDevice})});
  }
  let plan:ExamPlan|undefined,checkedSteps:number[]|undefined;
  if(a.plan!==undefined){
    const p=object(a.plan),summary=safe(p.summary,380),steps:ExamPlan['steps']=[];
    if(grades.includes(null)||!summary?.trim()||!Array.isArray(p.steps)||p.steps.length<2||p.steps.length>5)return undefined;
    for(const rawStep of p.steps){const s=object(rawStep),topic=safe(s.topic,70),activity=safe(s.activity,300),check=safe(s.check,220);if(!topic?.trim()||!activity?.trim()||!check?.trim())return undefined;steps.push({topic,activity,check});}
    plan={summary,steps};
    const checked=a.checkedSteps??[];
    if(!Array.isArray(checked)||checked.length>steps.length||checked.some(index=>!timestamp(index)||index>=steps.length)||new Set(checked).size!==checked.length)return undefined;
    checkedSteps=[...checked].sort((left,right)=>left-right);
  }
  return {id,startedAt:a.startedAt,progressAt:timestamp(a.progressAt)?a.progressAt:a.startedAt,retest:a.retest===true,focus,sources:sources as string[],questions,grades,...(plan?{plan,checkedSteps}:{})};
}

export function mergeExamResumes(rows:ExamResume[]):ExamResume[]{
  const byId=new Map<string,ExamResume[]>();
  for(const a of rows){const set=byId.get(a.id)??[];set.push(a);byId.set(a.id,set);}
  const newest=(a:ExamResume,b:ExamResume)=>b.progressAt-a.progressAt||lexical(JSON.stringify(a),JSON.stringify(b));
  return [...byId.values()].map(set=>{
    set.sort(newest);const [first]=set;
    const related=set.filter(row=>same(first.questions,row.questions)&&row.startedAt===first.startedAt);
    const grades=first.grades.map((grade,index)=>grade??related.find(row=>row.grades[index]!==null)?.grades[index]??null);
    const planned=related.find(row=>row.plan);
    return {...first,grades,...(planned?{plan:planned.plan,checkedSteps:planned.checkedSteps}:{})};
  }).sort((a,b)=>b.startedAt-a.startedAt||lexical(a.id,b.id)).slice(0,EXAM_RESUME_LIMIT);
}

export function restoreExamResume(remote:ExamResume,local?:ExamAttempt):ExamAttempt{
  const matched=local?.id===remote.id&&same(local.questions,remote.questions)?local:undefined;
  return {...remote,drafts:matched?.drafts??remote.questions.map(()=>''),grades:remote.grades.map((grade,index)=>{
    const old=matched?.grades[index];
    return grade&&old&&old.input!=='text'&&grade.input===old.input&&grade.score===old.score&&grade.feedback===old.feedback&&grade.reference===old.reference?old:grade;
  })};
}
