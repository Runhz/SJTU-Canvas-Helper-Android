import { memo, useCallback, useEffect, useRef, useState } from 'react';
import { Check, ListChecks, LocateFixed, MessageCircle, X } from 'lucide-react';
import { subtitleTime, type SubtitleLine } from './study';
import {ChoicePicker} from './ChoicePicker';
import './studyNativeMotion.css';
export function selectedLectureText(lines:SubtitleLine[],indices:number[],title:string,resourceId:string) {
  return `课堂：${title}\n`+[...new Set(indices)].filter(i=>Number.isInteger(i)&&!!lines[i]).sort((a,b)=>a-b).map(i=>{const line=lines[i];return `[字幕] [${subtitleTime(line.bg)}—${subtitleTime(line.ed)}](#video=${encodeURIComponent(resourceId)}&t=${Math.floor(line.bg/1000)}) ${line.res}`;}).join('\n');
}
const SubtitleRows=memo(function SubtitleRows({lines,query,current,jumpIndex,selecting,selected,onSeek,onSelected}:{lines:SubtitleLine[];query:string;current:number;jumpIndex?:number;selecting:boolean;selected:number[];onSeek:(ms:number)=>void;onSelected:(values:number[])=>void}){
  return <>{lines.map((line,i)=>line.res.toLocaleLowerCase().includes(query.toLocaleLowerCase())&&<div key={`${i}:${line.bg}`} data-sub-index={i} className={`subtitle-row ${i===current?'current':''} ${i===jumpIndex?'jump-target':''} ${selecting&&selected.includes(i)?'is-selected':''}`} data-active={i===current}>{selecting?<span className="subtitle-check-slot is-visible"><button className="subtitle-check" aria-label={`选择字幕 ${i+1}`} aria-pressed={selected.includes(i)} onClick={()=>onSelected(selected.includes(i)?selected.filter(n=>n!==i):[...selected,i].sort((a,b)=>a-b))}>{selected.includes(i)&&<Check size={15}/>}</button></span>:<span className="subtitle-check-slot is-placeholder" aria-hidden="true"/>}<button className="subtitle-line" aria-label={selecting?`选取第 ${i+1} 段字幕`:`跳到 ${subtitleTime(line.bg)} ${line.res}`} onClick={()=>selecting?onSelected(selected.includes(i)?selected.filter(n=>n!==i):[...selected,i].sort((a,b)=>a-b)):onSeek(line.bg)}><span className="subtitle-timing"><time>{subtitleTime(line.bg)}</time><small>— {subtitleTime(line.ed)}</small></span><p>{line.res}</p></button></div>)}</>;
});
export function LectureSubtitles({lines,query,positionMs,onSeek,selected,onSelected,scope,onScope,onAsk}:{lines:SubtitleLine[];query:string;positionMs:number;onSeek:(ms:number)=>void;selected:number[];onSelected:(values:number[])=>void;scope:'all'|'selected'|'none';onScope:(scope:'all'|'selected'|'none')=>void;onAsk?:()=>void}) {
  const [follow,setFollow]=useState(true),[selecting,setSelecting]=useState(false);
  const region=useRef<HTMLDivElement>(null);
  const touchStartY=useRef<number|null>(null),prevCurrent=useRef(currentIndex(lines,positionMs)),forceUntil=useRef(0);
  const [jumpIndex,setJumpIndex]=useState<number>(),[clearQueryForJump,setClearQueryForJump]=useState(false);
  function currentIndex(all:SubtitleLine[],pos:number){let idx=-1,start=-1;for(let i=0;i<all.length;i++){if(all[i].bg<=pos&&all[i].bg>=start){idx=i;start=all[i].bg;}}return idx;}
  const callbacks=useRef({onSeek,onSelected});callbacks.current={onSeek,onSelected};
  const seek=useCallback((ms:number)=>callbacks.current.onSeek(ms),[]),select=useCallback((values:number[])=>callbacks.current.onSelected(values),[]);
  let current=-1,currentStart=-1;for(let i=0;i<lines.length;i++){if(lines[i].bg<=positionMs&&lines[i].bg>=currentStart){current=i;currentStart=lines[i].bg;}}
  const scrollToIndex=useCallback((index:number,immediate:boolean)=>{
    const box=region.current;if(!box||index<0)return;
    const row=box.querySelector<HTMLElement>(`[data-sub-index="${index}"]`)||box.querySelector<HTMLElement>('[data-active="true"]');
    if(!row)return;
    const top=row.getBoundingClientRect().top-box.getBoundingClientRect().top+box.scrollTop;
    const reduce=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    box.scrollTo({top:Math.max(0,top-box.clientHeight*.35),behavior:immediate||reduce?'auto':'smooth'});
  },[]);
  useEffect(()=>{
    if(current<0)return;
    const jumped=Math.abs(current-prevCurrent.current)>2||Date.now()<forceUntil.current;
    prevCurrent.current=current;
    if(jumped&&Date.now()<forceUntil.current){scrollToIndex(current,true);return;}
    if(!follow||query||selecting)return;
    scrollToIndex(current,jumped);
  },[current,follow,query,selecting,scrollToIndex]);
  useEffect(()=>{
    const locate=(event:Event)=>{
      const timeMs=Number((event as CustomEvent).detail?.timeMs);if(!Number.isFinite(timeMs))return;
      let index=lines.findIndex(l=>l.bg<=timeMs&&l.ed>timeMs);
      if(index<0){let best=-Infinity;lines.forEach((l,i)=>{if(l.bg<=timeMs&&l.bg>=timeMs-2000&&l.bg>best){best=l.bg;index=i;}});}
      if(index<0)return;
      setClearQueryForJump(true);
      forceUntil.current=Date.now()+600;
      window.setTimeout(()=>{scrollToIndex(index,true);setJumpIndex(index);},30);
      window.setTimeout(()=>setJumpIndex(cur=>cur===index?undefined:cur),1600);
    };
    window.addEventListener('canvas-force-subtitle-locate',locate);
    return()=>window.removeEventListener('canvas-force-subtitle-locate',locate);
  },[lines,scrollToIndex]);
  return <section className="lecture-subtitles" aria-label="课堂字幕列表"><div className="subtitle-header-row"><ChoicePicker label="提问资料" value={scope} onChange={value=>onScope(value as typeof scope)} options={[{value:'all',label:'当前字幕＋整堂背景'},{value:'selected',label:'仅所选字幕'},{value:'none',label:'不附字幕'}]}/><div className="subtitle-tools"><button className="text-button" onClick={()=>setFollow(!follow)} aria-pressed={follow}><LocateFixed size={14}/>{follow?'跟随播放':'恢复跟随'}</button><button className="text-button" onClick={()=>{setSelecting(!selecting);if(!selecting)onScope('selected');}} aria-pressed={selecting}><ListChecks size={15}/>{selecting?'完成选择':'选择字幕'}</button></div></div>
    {(selecting||selected.length>0||scope==='selected')&&<div className="subtitle-selection-bar"><span>已选 <strong>{selected.length}</strong> 段</span><button className="text-button" disabled={!selected.length} aria-label="清除所选字幕" onClick={()=>onSelected([])}><X size={14}/></button>{onAsk&&<button className="button primary" disabled={!selected.length} onClick={onAsk}><MessageCircle size={15}/>用所选字幕提问</button>}</div>}
    <div className="subtitle-scroll" ref={region} onTouchStart={e=>{touchStartY.current=e.touches[0]?.clientY??null}} onTouchMove={e=>{const y=e.touches[0]?.clientY;if(touchStartY.current!==null&&y!==undefined&&Math.abs(y-touchStartY.current)>10)setFollow(false)}} onTouchEnd={()=>{touchStartY.current=null}} onWheel={()=>setFollow(false)}>
      <div className="subtitle-jump-scope"><SubtitleRows lines={lines} query={clearQueryForJump?'':query} current={current} jumpIndex={jumpIndex} selecting={selecting} selected={selected} onSeek={seek} onSelected={select}/></div>
    </div><small className="subtitle-context-note">{scope==='selected'?`提问仅使用所选 ${selected.length} 段字幕`:scope==='none'?'不附字幕，截图可单独发送':'优先当前位置字幕，整堂字幕作背景；截图提问同时附上画面'}</small>
  </section>;
}
