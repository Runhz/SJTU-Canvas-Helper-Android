import lessons from './demoLessons.json';
import originals from './ocwLectures.json';

export const openCourses:Record<string,[string,string]> = {
  net:['中国科学技术大学','USTC-1463123169'], math:['浙江大学','ZJU-232005'],
  os:['南京大学','NJU-1001571004'], ml:['浙江大学','ZJU-1206689820'],
  ctrl:['上海交通大学','SJTU-1461107170'],
};
export function recordingClock(seconds:number) {
  return [Math.floor(seconds/60),Math.floor(seconds%60)].map(n=>String(n).padStart(2,'0')).join(':');
}

export const lessonFiles:Record<string,string[]> = {
  a1:['net2','net3'],a2:['math1','math2'],a3:['os2'],a4:['ml1','ml2','regression_lab'],a6:['math2'],
  a7:['net1'],a8:['sampling_lab'],a9:['os1'],a11:['regression_lab'],
  a16:['control_lab','damping_lab'],a18:['control_lab','pid_lab'],
};
const media='./media/ocw/';
export const originalRecordings=originals.map(original=>{
  const {assignmentId,courseId,lectureTitle,teacher,durationSec,file,chapters}=original;
  const id='ocw-'+assignmentId;
  const task=lessons.find(r=>r.assignmentId===assignmentId && r.courseId===courseId)!.task;
  return {
    id,assignmentId,courseId,lectureTitle,original,task,durationSec,
    metaLabel:[teacher,'英语原声',original.captionLabel,recordingClock(durationSec)].join(' · '),
    slideVideoUrl:media+file,downloadName:teacher+' - '+lectureTitle+'.mp4',
    slides:chapters.map(({title,at,frame},i)=>({
      id:String(i),index:i+1,timeSec:at,timeLabel:recordingClock(at),ocrText:title,imageUrl:media+frame,
    })),
    outline:{video_id:id,chapters:chapters.map(({title,at})=>({title,time_sec:at,summary:''})),
      spoken_highlights:[],key_concepts:chapters.map(({title,at})=>({term:title,time_sec:at,description:lectureTitle}))},
  };
});
export type DemoRecording = (typeof originalRecordings)[number];
export const courseOriginals=(courseId:string)=>originalRecordings.filter(r=>r.courseId===courseId);
export const relatedOriginal=(id:string)=>originalRecordings.find(r=>r.assignmentId===id);
export function matchingLessons(query:string, courseIds:Set<string>) {
  const key=query.trim().toLowerCase();
  if(!key)return [];
  return originalRecordings.flatMap(r=>{
    if(!courseIds.has(r.courseId))return [];
    const slide = r.slides.find(l=>l.ocrText.toLowerCase().includes(key));
    if(!slide&&!r.original?.teacher.toLowerCase().includes(key)&&!r.original?.name.toLowerCase().includes(key)&&!r.lectureTitle.toLowerCase().includes(key))return [];
    return [{recording:r,at:slide?.timeSec??0,excerpt:slide?.ocrText??r.task}];
  });
}

// Old demo bookmarks can contain the course ID or the retired short-video ID.
export const getLectureRecording=(id:string)=>originalRecordings.find(r=>r.id===id||r.assignmentId===id||r.courseId===id);
