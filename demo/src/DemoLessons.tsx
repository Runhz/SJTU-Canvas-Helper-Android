import { ChevronRight, ExternalLink, Play } from 'lucide-react';
import {courseOriginals, openCourses, recordingClock, type DemoRecording} from './lectureDemoData';
import './demoLessons.css';

export function LectureCredit({lecture}:{lecture:DemoRecording}){
  const info=lecture.original;
  if(!info)return null;
  return <div className="lecture-credit">
    <a href={info.url} target="_blank" rel="noopener noreferrer" title={info.name}>MIT OpenCourseWare · {info.course} <ExternalLink size={12}/></a>
    <span>{info.teacher} · 原片未剪辑，砚思提供中文导览和机器翻译{info.captionLabel.includes('转写')?'，英文由语音识别生成，术语请以原声为准':''}</span>
    <a href="https://creativecommons.org/licenses/by-nc-sa/4.0/" target="_blank" rel="noopener noreferrer">CC BY-NC-SA 4.0</a>
  </div>
}

export function DemoLessons({courseId,current,onOpen}:{courseId:string;current?:string;onOpen:(r:DemoRecording)=>void}){
  const originals=courseOriginals(courseId);
  if(!originals.length)return null;
  const [school,code]=openCourses[courseId];
  function item(r:DemoRecording,i:number){
    return <button key={r.id} type="button" aria-current={current===r.id?'true':undefined} onClick={()=>onOpen(r)} disabled={current===r.id}>
      <span className="lesson-no">{current===r.id?<Play size={14}/>:String(i+1).padStart(2,'0')}</span>
      <span className="lesson-name"><strong>{r.lectureTitle}</strong><small>{r.original?r.original.teacher+' · '+r.original.captionLabel:r.task}</small></span>
      <time>{recordingClock(r.durationSec)}</time><ChevronRight size={14}/>
    </button>
  }
  return <>
    {!!originals.length&&<section className="demo-lessons" aria-label="真人课堂">
      <header><strong><Play size={15}/>真人课堂 · {originals.length} 讲</strong><small>MIT OpenCourseWare · 英语原声</small></header>
        <a href={'https://www.icourse163.org/course/'+code} target="_blank" rel="noopener noreferrer" title="前往中国大学 MOOC，部分内容需登录或选课">{school}公开课 <ExternalLink size={13}/></a>
      {originals.map(item)}
    </section>}
  </>
}
