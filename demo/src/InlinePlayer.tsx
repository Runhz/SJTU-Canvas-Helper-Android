import {useEffect,useRef,useState} from 'react';
import {LoaderCircle,Play,Pause,Maximize,Video,Camera,Columns2,SwitchCamera,RotateCcw,RotateCw} from 'lucide-react';
import {normalizeSlides} from './lectureSlideTimeline';
import {isSlideImage,type SlideQuestion} from './lectureSlideQuestion';
import {subtitleTime} from './study';
import * as runtime from './runtime';
import {layoutChannel} from './layoutChannel';
import './studyNativeMotion.css';
export interface PlayerStatus {opened:boolean;positionMs:number;durationMs:number;playing:boolean;playWhenReady?:boolean;fullscreen:boolean;dual:boolean;resourceId:string;ownerId:string;speed:number;camera:number}
function slideBackdropUrl(slides:Record<string,unknown>[]):string{
  const first=slides[0];
  if(!first||typeof first!=='object')return '';
  for(const k of ['url','imageUrl','imgUrl','thumb','cover','picUrl']){
    const val=first[k];
    if(typeof val==='string'&&(val.startsWith('https://')||val.startsWith('http://')||val.startsWith('data:image/')))return val;
  }
  return '';
}
export function InlinePlayer({onReauthenticate,recording,obscured,resume=false,resumePositionMs=0,seekTo,notify,onStatus,onScreenshot,onSlideQuestion,slides=[],subtitles=[]}:{onReauthenticate?:()=>Promise<void>;subtitles?:{bg:number;ed:number;res:string}[];slides?:Record<string,unknown>[];recording:runtime.Recording;obscured:boolean;resume?:boolean;resumePositionMs?:number;seekTo?:{id:string;positionMs:number};notify:(s:string)=>void;onStatus?:(s:PlayerStatus)=>void;onScreenshot?:(image:string,ms:number)=>void;onSlideQuestion?:(slide:SlideQuestion)=>void}){
  const ref=useRef<HTMLDivElement>(null),opened=useRef(false),generation=useRef(0);
  const [expired,setExpired]=useState(false);
  const [ready,setReady]=useState(false),[busy,setBusy]=useState(false);
  const [status,setStatus]=useState<PlayerStatus|null>(null),[trackCount,setTrackCount]=useState(1),[capturing,setCapturing]=useState(false);
  const callback=useRef(onStatus);callback.current=onStatus;
  const resourceId=`${recording.source}:${recording.id}`,[ownerId]=useState(()=>`player-${Math.random().toString(36).slice(2)}`);
  const [hidden,hide]=useState(false);
  const [scrub,setScrub]=useState<number>();
  const [cameraSwitching,setCameraSwitching]=useState(false);
  const targetSpeed=useRef<{value:number;at:number}|null>(null);
  const pendingSeekPos=useRef<{pos:number;at:number}|null>(null);
  const cameraTimer=useRef<number|undefined>(undefined);
  const cameraTarget=useRef<number|null>(null);
  useEffect(()=>()=>{if(cameraTimer.current)window.clearTimeout(cameraTimer.current)},[]);
  useEffect(()=>{
    const tap=(ev:Event)=>{if((ev as CustomEvent).detail===ownerId)hide(v=>!v)};
    window.addEventListener('yansi-playback-tap',tap);
    return()=>window.removeEventListener('yansi-playback-tap',tap);
  },[ownerId]);
  useEffect(()=>{
    if(!ready)return;
    const settle=()=>window.dispatchEvent(new Event('canvas-floating-layout'));
    const timers=[60,180,360,620].map(ms=>window.setTimeout(settle,ms));
    return()=>timers.forEach(clearTimeout);
  },[ready,obscured]);
  const covered=useRef(obscured);covered.current=obscured;
  const pendingSeek=useRef(seekTo);pendingSeek.current=seekTo;
  const control=(action:string,args:Record<string,unknown>={},optimistic?:Partial<PlayerStatus>)=>{
    if(optimistic)setStatus(s=>s?{...s,...optimistic}:s);
    return runtime.native<PlayerStatus>('playerControl',{action,resourceId,ownerId,...args}).then(snapshot=>{
      if(snapshot&&typeof snapshot==='object'&&snapshot.opened!==undefined&&(snapshot.resourceId===resourceId||!snapshot.resourceId)){
        if(action==='speed'&&targetSpeed.current&&Math.abs((snapshot.speed??0)-targetSpeed.current.value)<0.001)targetSpeed.current=null;
        if(action==='camera'){cameraTarget.current=null;if(cameraTimer.current)window.clearTimeout(cameraTimer.current);setCameraSwitching(false);}
        setStatus(snapshot);
        callback.current?.(snapshot);
      }
    }).catch(e=>notify(String(e)));
  };
  const seekToPosition=(pos:number)=>{
    const limit=status?.durationMs?Math.min(status.durationMs,pos):pos,target=Math.max(0,limit);
    pendingSeekPos.current={pos:target,at:Date.now()};
    setScrub(target);
    void control('seek',{positionMs:target});
  };
  const geometry=()=>{
    const box=ref.current?.getBoundingClientRect(),scroll=ref.current?.closest('.app-content')?.getBoundingClientRect();
    return box?{left:box.left,top:box.top,width:box.width,height:box.height,viewportWidth:window.innerWidth,clipTop:Math.max(box.top,scroll?.top||0),clipBottom:Math.min(box.bottom,scroll?.bottom||window.innerHeight)}:{};
  };
  async function start(autoplay=true){
    const active=++generation.current;setBusy(true);
    try{const tracks=await runtime.recordingTracks(recording);if(active!==generation.current)return;setTrackCount(tracks.length);const initialPosition=pendingSeek.current?.positionMs??(resume?Math.max(0,resumePositionMs):0);await runtime.native('embedPlayer',{tracks,title:recording.title,resourceId,ownerId,rect:geometry(),slides:normalizeSlides(slides),subtitles,...(initialPosition>0?{positionMs:initialPosition}:{}),autoplay:autoplay&&!covered.current&&!document.hidden,visible:!covered.current&&!document.hidden});if(active!==generation.current){await runtime.native('playerControl',{action:'close',resourceId,ownerId});return;}opened.current=true;setExpired(false);setReady(true);}
    catch(e){if(active===generation.current){setExpired(/401|登录|认证失效|未授权/i.test(String(e)));notify(String(e));}}finally{if(active===generation.current)setBusy(false);}
  }
  useEffect(()=>{const question=(event:Event)=>{
    const value=(event as CustomEvent).detail;
    if(!opened.current||value?.resourceId!==resourceId||value.ownerId!==ownerId||!isSlideImage(value.image)||!Number.isSafeInteger(value.positionMs)||value.positionMs<0)return;
    if('slideNumber' in value){
      if(!Number.isSafeInteger(value.slideNumber)||value.slideNumber<1||(value.slideTimeMs!==null&&value.slideTimeMs!==value.positionMs))return;
      onSlideQuestion?.({image:value.image,number:value.slideNumber,timeMs:value.slideTimeMs,positionMs:value.positionMs});
    }else onScreenshot?.(value.image,value.positionMs);
  };window.addEventListener('canvas-player-question',question);return()=>window.removeEventListener('canvas-player-question',question)},[resourceId,ownerId,onScreenshot,onSlideQuestion]);
  useEffect(()=>{if(ready)control('slides',{slides:normalizeSlides(slides)})},[slides,ready]);
  useEffect(()=>{if(ready)control('subtitles',{subtitles})},[subtitles,ready]);
  const triedResume=useRef(false);
  useEffect(()=>{if(seekTo&&opened.current){pendingSeekPos.current={pos:seekTo.positionMs,at:Date.now()};void control('seek',{positionMs:seekTo.positionMs});}},[seekTo?.id]);
  useEffect(()=>{if(resume&&!obscured&&!opened.current&&!triedResume.current){triedResume.current=true;void start(false);}},[resume,obscured]);
  useEffect(()=>{
    let frame=0;
    const channel=layoutChannel<Record<string,unknown>>(value=>runtime.native('playerControl',value));
    let lastRect='';
    const pushNow=()=>{if(!opened.current)return;const rect=geometry(),visible=!covered.current&&!document.hidden,key=JSON.stringify([Math.round((rect.left??0)*10),Math.round((rect.top??0)*10),Math.round((rect.width??0)*10),Math.round((rect.height??0)*10),Math.round((rect.clipTop??0)*10),Math.round((rect.clipBottom??0)*10),visible]);if(key===lastRect)return;lastRect=key;channel.push({action:'layout',resourceId,ownerId,rect,visible});};
    const update=()=>{if(frame)return;frame=requestAnimationFrame(()=>{frame=0;pushNow();});};
    const onTransitionEnd=(e:Event)=>{const prop=(e as TransitionEvent).propertyName;if(!prop||/^(width|height|top|left|bottom|right|margin|padding|transform|max-height|max-width)/.test(prop))update();};
    (window as unknown as {__yansiPlayerLayoutSync?:()=>void}).__yansiPlayerLayoutSync=pushNow;
    const area=ref.current?.closest('.app-content');area?.addEventListener('scroll',update,{passive:true});area?.addEventListener('animationend',update);area?.addEventListener('transitionend',update);
    window.addEventListener('scroll',update,{capture:true,passive:true});document.addEventListener('transitionend',onTransitionEnd);window.addEventListener('resize',update);window.addEventListener('canvas-floating-layout',update);document.addEventListener('visibilitychange',update);window.visualViewport?.addEventListener('resize',update);window.visualViewport?.addEventListener('scroll',update);
    const observer=typeof ResizeObserver!=='undefined'?new ResizeObserver(update):null;if(ref.current)observer?.observe(ref.current);update();
    return()=>{channel.dispose();cancelAnimationFrame(frame);observer?.disconnect();area?.removeEventListener('scroll',update);area?.removeEventListener('animationend',update);area?.removeEventListener('transitionend',update);window.removeEventListener('scroll',update,{capture:true} as EventListenerOptions);document.removeEventListener('transitionend',onTransitionEnd);window.removeEventListener('resize',update);window.removeEventListener('canvas-floating-layout',update);document.removeEventListener('visibilitychange',update);window.visualViewport?.removeEventListener('resize',update);window.visualViewport?.removeEventListener('scroll',update);delete (window as unknown as {__yansiPlayerLayoutSync?:()=>void}).__yansiPlayerLayoutSync;};
  },[obscured,ready]);
  useEffect(()=>{if(!ready||obscured)return;let active=true,pending=false;const poll=()=>{
    (window as unknown as {__yansiPlayerLayoutSync?:()=>void}).__yansiPlayerLayoutSync?.();
    if(pending||document.hidden)return;pending=true;runtime.native<PlayerStatus>('playerStatus').then(value=>{
      if(!active||value.resourceId!==resourceId||(value.ownerId&&value.ownerId!==ownerId))return;
      if(targetSpeed.current&&(Math.abs((value.speed??1)-targetSpeed.current.value)<0.001||Date.now()-targetSpeed.current.at>1500))targetSpeed.current=null;
      if(targetSpeed.current)value={...value,speed:targetSpeed.current.value};
      if(pendingSeekPos.current){const seek=pendingSeekPos.current;if(Math.abs((value.positionMs??0)-seek.pos)<1500||Date.now()-seek.at>2000){pendingSeekPos.current=null;setScrub(current=>current===seek.pos?undefined:current);}}
      if(cameraTarget.current!==null){if(value.camera===cameraTarget.current||!value.dual){cameraTarget.current=null;if(cameraTimer.current)window.clearTimeout(cameraTimer.current);setCameraSwitching(false);}}
      setStatus(value);callback.current?.(value);
    }).catch(()=>{}).finally(()=>{pending=false;});};void poll();const timer=setInterval(poll,400);return()=>{active=false;clearInterval(timer);};},[ready,resourceId,obscured]);
  useEffect(()=>()=>{generation.current++;opened.current=false;void runtime.native('playerControl',{action:'close',resourceId,ownerId}).catch(()=>{});},[recording.id]);
  const backdrop=slideBackdropUrl(slides);
  const currentTimeText=subtitleTime(scrub??status?.positionMs??0);
  const isPlaying=!!(status?.playing||status?.playWhenReady);
  const totalTimeText=status?.durationMs?subtitleTime(status.durationMs):'';
  return <div className="player-card"><div ref={ref} className="inline-player inline-player-stage" aria-label="内嵌课堂播放器">{cameraSwitching&&<div className="camera-switch-badge" role="status"><LoaderCircle size={12} className="spin"/>切换机位…</div>}{!ready&&<>{backdrop&&<img src={backdrop} alt="" className="inline-player-backdrop" aria-hidden="true"/>}<div className="inline-player-vignette" aria-hidden="true"/><div className="inline-player-poster"><span className="inline-player-eyebrow"><Video size={14}/><span>课堂录像</span>{resume&&resumePositionMs>0&&<em>上次 {subtitleTime(resumePositionMs)}</em>}</span><h2>{recording.title}</h2><button disabled={busy} className="button primary inline-player-play" onClick={()=>void start()}>{busy?<LoaderCircle size={17} className="spin"/>:<Play size={17}/>}播放本堂课</button>{expired&&onReauthenticate&&<button type="button" className="button secondary" disabled={busy} onClick={async()=>{setBusy(true);try{await onReauthenticate();await start(false)}catch(e){notify(String(e))}finally{setBusy(false)}}}>重新登录并重试</button>}</div></>}</div>{ready&&<div className="player-toolbar inline-player-bar unified-playback" aria-hidden={hidden}><button aria-label="快退 15 秒" title="快退 15 秒" className="player-seek-btn" onClick={()=>seekToPosition(Math.max(0,(scrub??status?.positionMs??0)-15000))}><RotateCcw size={15}/><span>15</span></button><button aria-label={isPlaying?'暂停':'播放'} onClick={()=>{void control('playPause',{},isPlaying?{playing:false,playWhenReady:false}:{playing:true,playWhenReady:true});}}>{isPlaying?<Pause size={18}/>:<Play size={18}/>}</button><button aria-label="快进 15 秒" title="快进 15 秒" className="player-seek-btn" onClick={()=>seekToPosition((scrub??status?.positionMs??0)+15000)}><RotateCw size={15}/><span>15</span></button><input type="range" className="lesson-scrub" aria-label="播放进度" min={0} max={status?.durationMs||1} value={scrub??status?.positionMs??0} disabled={!status?.durationMs} onChange={e=>setScrub(+e.currentTarget.value)} onPointerUp={e=>{const pos=+e.currentTarget.value;pendingSeekPos.current={pos,at:Date.now()};setScrub(pos);void control('seek',{positionMs:pos});}} onPointerCancel={e=>{const pos=+e.currentTarget.value;pendingSeekPos.current={pos,at:Date.now()};setScrub(pos);void control('seek',{positionMs:pos});}} onKeyUp={e=>{const pos=+e.currentTarget.value;seekToPosition(pos);}}/><span className="player-timecode">{currentTimeText}{totalTimeText?` / ${totalTimeText}`:''}</span><button aria-label="播放速度" className="player-speed-btn" onClick={()=>{const speeds=[.75,1,1.25,1.5,2];const base=targetSpeed.current&&Date.now()-targetSpeed.current.at<1500?targetSpeed.current.value:(status?.speed||1);const next=speeds[(speeds.indexOf(base)+1)%speeds.length];targetSpeed.current={value:next,at:Date.now()};void control('speed',{speed:next},{speed:next});}}>{status?.speed||1}×</button>{trackCount>1&&<><button aria-label="切换机位" disabled={cameraSwitching} onClick={()=>{const nextCam=((status?.camera??0)+1)%Math.max(1,trackCount);cameraTarget.current=nextCam;setCameraSwitching(true);if(cameraTimer.current)window.clearTimeout(cameraTimer.current);cameraTimer.current=window.setTimeout(()=>{cameraTarget.current=null;setCameraSwitching(false);},1200);void control('camera',{},status?{camera:nextCam}:undefined);}}><SwitchCamera size={18}/></button><button aria-label="双机位" aria-pressed={status?.dual||false} onClick={()=>{void control('dual',{},status?{dual:!status.dual}:undefined);}}><Columns2 size={18}/></button></>}<button aria-label="截图提问" disabled={capturing} onClick={async()=>{setCapturing(true);try{const result=await runtime.native<{image:string;positionMs:number;resourceId:string;ownerId:string}>('capturePlayer');if(result.resourceId===resourceId&&result.ownerId===ownerId)onScreenshot?.(result.image,result.positionMs);}catch(e){notify(String(e));}finally{setCapturing(false);}}}>{capturing?<LoaderCircle size={18} className="spin"/>:<Camera size={18}/>}</button><button aria-label="放大全屏" onClick={()=>control('fullscreen')}><Maximize size={18}/></button></div>}</div>;
}
