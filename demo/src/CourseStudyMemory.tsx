import {useState} from 'react';
import {BookOpen,Plus} from 'lucide-react';
import {NoteEditor,StudyNotes} from './StudyNotes';
import type {StudyNote} from './studyLibrary';

/** Course notes are account-scoped and use the same sync and deletion rules as other notes. */
export function CourseStudyMemory({scope,courseId}:{scope:string;courseId:string}){
  const [open,setOpen]=useState(false),[draft,setDraft]=useState<StudyNote>();
  return <details className="exam-task-result" onToggle={event=>setOpen(event.currentTarget.open)}>
    <summary>科目记忆</summary>
    {open&&<><p className="exam-task-hint">记录这门课的重点、易错点和复习约定。笔记不会自动发给 AI；开启安卓学习同步后，合规的文字笔记可在同账号设备上阅读。</p>
      <button type="button" className="button secondary" onClick={()=>setDraft({id:`note-${Date.now()}-${Math.random().toString(36).slice(2)}`,scope,courseId,title:'',body:'',updatedAt:Date.now()})}><Plus size={16}/>添加本课笔记</button>
      <div className="section-heading"><h4><BookOpen size={15}/> 本课笔记</h4></div>
      <StudyNotes scope={scope} courseId={courseId}/>
    </>}
    {draft&&<NoteEditor note={draft} onClose={()=>setDraft(undefined)}/>}
  </details>;
}
