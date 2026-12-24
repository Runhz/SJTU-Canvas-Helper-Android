import {useEffect, useState} from 'react';
import {recordingClock, type DemoRecording} from './lectureDemoData';
import type {RecordingSubtitleItem} from './cloud/cloudApi';

export function useLectureCaptions(lecture?: DemoRecording) {
  const file=lecture?.original?.captions;
  const [result,setResult]=useState<{file:string;lines?:RecordingSubtitleItem[]}>();
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    if(!file)return;
    const controller=new AbortController();
    const {signal}=controller;
    fetch('./media/ocw/'+file,{signal}).then(async res=>{
      if(!res.ok)throw new Error('字幕暂不可用');
      const data=await res.json();
      if(!Array.isArray(data.lines)||!data.lines.length)throw new Error('字幕为空');
      const lines=data.lines.map(([bgMs,edMs,english,chinese]:[number,number,string,string])=>({
        bgMs,edMs,english,chinese,text:chinese?chinese+'\n'+english:english,
        timeSec:bgMs/1000,timeLabel:recordingClock(bgMs/1000),
      }));
      if(!signal.aborted)setResult({file,lines});
    }).catch(()=>{if(!signal.aborted)setResult({file});});
    return ()=>controller.abort();
  },[file,attempt]);
  const current=file && file===result?.file ? result : undefined;
  return {lines:current?.lines??[],failed:!!current&&!current.lines,
    retry:()=>{setResult(undefined);setAttempt(n=>n+1);}};
}
