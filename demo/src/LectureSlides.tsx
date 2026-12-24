import type {AiPayload} from './chatHistory';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import type {Course} from './domain';
import type {Recording} from './runtime';
import {native,NATIVE} from './runtime';
import {useRememberedState} from './pageMemory';
import {subtitleTime,type SubtitleLine} from './study';
import {isSlideImage,lectureSlidePayload} from './lectureSlideQuestion';
import {SlideDeck} from './SlideDeck';
import './studyReader.css';
import {normalizeSlides,slideAt} from './lectureSlideTimeline';
export {normalizeSlides,slideAt} from './lectureSlideTimeline';
export function LectureSlides({scope,recording,slides,positionMs,lines=[],onSeek,onAi,pane='left'}:{lines?:SubtitleLine[];onAi?:(title:string,payload?:AiPayload)=>void;pane?:'left'|'right';scope:string;accountId?:string;recording:Recording;slides:Record<string,any>[];positionMs:number;course?:Course;loadFiles?:(c:Course,force?:boolean)=>Promise<unknown>;onSeek:(ms:number)=>void}){
  const ordered=useMemo(()=>normalizeSlides(slides),[slides]),active=slideAt(ordered,positionMs),resourceId=`${recording.source}:${recording.id}`;
  const memoryKey=`canvas-slide-follow-v1:${scope}:${resourceId}${pane==='right'?':right':''}`;
  const [following,setFollowing]=useRememberedState(memoryKey,true,value=>value!==false),[manual,setManual]=useRememberedState(`${memoryKey}:page`,0,value=>typeof value==='number'&&Number.isSafeInteger(value)?value:0),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const capture=useRef(false),alive=useRef(true);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false}},[]);
  const index=Math.min(Math.max(0,following?active:manual),Math.max(0,ordered.length-1)),slide=ordered[index];
  const loadImage=useCallback(async(url:string)=>{
    const frame=await native<{image:string}>('captureSlideImage',{scope,url});
    if(!isSlideImage(frame?.image))throw Error('课件画面暂不可用');
    return frame.image;
  },[scope]);
  async function ask(displayedSrc:string){
    if(!slide?.image||!onAi||capture.current)return;capture.current=true;setBusy(true);setError('');
    try{
      let image=displayedSrc;
      if(!NATIVE){const element=new Image();element.crossOrigin='anonymous';element.referrerPolicy='no-referrer';await new Promise<void>((resolve,reject)=>{const timer=setTimeout(()=>{element.src='';reject(Error('课件图片读取超时，请重试'))},15000);element.onload=()=>{clearTimeout(timer);resolve()};element.onerror=()=>{clearTimeout(timer);reject(Error('课件图片暂时无法读取，请重试'))};element.src=displayedSrc});const scale=Math.min(1,1600/Math.max(element.naturalWidth,element.naturalHeight)),canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(element.naturalWidth*scale));canvas.height=Math.max(1,Math.round(element.naturalHeight*scale));const ctx=canvas.getContext('2d');if(!ctx)throw Error('暂时无法读取课件画面');ctx.drawImage(element,0,0,canvas.width,canvas.height);image=canvas.toDataURL('image/jpeg',.9)}
      if(!isSlideImage(image))throw Error('课件画面暂不可用');
      if(!alive.current)return;
      const payload=lectureSlidePayload(recording,lines,{image,number:index+1,timeMs:slide.timeMs,positionMs});
      void native('playerControl',{action:'pause',resourceId}).catch(()=>{});onAi(recording.title+' · 课件提问',payload);
    }catch(e){if(alive.current)setError(e instanceof Error?e.message:String(e))}finally{capture.current=false;if(alive.current)setBusy(false)}
  }
  return <section className="lecture-slides" aria-label="课件跟随"><div className="section-heading"><h2>课件切片</h2><button className="text-button" disabled={!slide} aria-pressed={following} onClick={()=>{setManual(index);setFollowing(!following)}}>{following?'跟随播放':'恢复跟随'}</button></div>
    {error&&<div className="notice amber" role="alert">{error}</div>}
    {slide&&<SlideDeck slides={ordered} index={index} onIndex={next=>{setError('');setFollowing(false);setManual(next)}} loadImage={NATIVE?loadImage:undefined} onAsk={onAi?src=>void ask(src):undefined} asking={busy}/>}
    {slide&&<div className="slide-position"><span className="subtle">第 {index+1} 页时间点</span>{slide.timeMs===null?<span>切片时间未知</span>:<button className="button secondary" onClick={()=>onSeek(slide.timeMs!)}>跳到 {subtitleTime(slide.timeMs)}</button>}</div>}
    {!slide&&<div className="notice">平台未返回可用课件切片</div>}
  </section>;
}
