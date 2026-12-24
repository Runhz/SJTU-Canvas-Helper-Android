import type {Recording} from './runtime';
import {subtitleTime,type SubtitleLine} from './study';
import {lecturePayload} from './studyAssist';

export interface SlideQuestion {image:string;number:number;timeMs:number|null;positionMs:number}
export const isSlideImage=(image:unknown):image is string=>typeof image==='string'&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(image);

export function lectureSlidePayload(recording:Recording,lines:SubtitleLine[],slide:SlideQuestion){
  const resourceId=`${recording.source}:${recording.id}`,positionMs=slide.timeMs??slide.positionMs;
  const label=`课件切片 ${slide.number} · ${slide.timeMs===null?'切片时间未知；播放位置 ':''}${subtitleTime(positionMs)}`;
  const payload=lecturePayload(recording.title,resourceId,recording.courseId,positionMs,lines,slide.image);
  const sources=payload.args.sourceManifest as {kind:string}[];
  Object.assign(payload.args,{recording,slideNumber:slide.number,slideTimeMs:slide.timeMs,positionLabel:label,contextLabel:label,sourceManifest:[...sources.filter(s=>s.kind!=='image'),{kind:'image',id:`${resourceId}:slide:${slide.number}:${slide.timeMs??'untimed'}`,title:label,...(slide.timeMs!==null?{positionMs:slide.timeMs}:{})}]});
  return payload;
}
