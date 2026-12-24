import {useEffect,useMemo,useRef,useState} from 'react';
import {Maximize,Minimize,ChevronLeft,ChevronRight,MessageCircle,LoaderCircle,RefreshCw,Minus,Plus} from 'lucide-react';
import {Modal} from './Modal';
import {ZoomImage} from './ZoomImage';
import type {TimedSlide} from './lectureSlideTimeline';
import './studyReader.css';
import './studyNativeMotion.css';

/** Images stay fitted to the page; single-finger reading gesture is horizontal paging. */
export function SlideDeck({slides,index,onIndex,loadImage,onAsk,asking=false}:{slides:TimedSlide[];index:number;onIndex:(index:number)=>void;loadImage?:(url:string)=>Promise<string>;onAsk?:(src:string)=>void;asking?:boolean}){
  const [full,setFull]=useState(false),[retry,setRetry]=useState(0),[zoom,setZoom]=useState(1);
  const slide=slides[index],url=slide?.image;
  const request=useMemo(()=>({url,loadImage}),[slide?.key,url,loadImage,retry]);
  const display=useMemo(()=>({request,full}),[request,full]);
  const cacheRef=useRef(new Map<string,string>());
  const [loaded,setLoaded]=useState<{request:typeof request;src:string}>(),[painted,setPainted]=useState<typeof request>(),[failed,setFailed]=useState<typeof request>(),[slowPending,setSlowPending]=useState(false),[lastGoodSrc,setLastGoodSrc]=useState<string>();
  const src=loadImage?(loaded?.request===request?loaded.src:cacheRef.current.get(request.url??'')):url;
  const ready=!!src&&painted===request&&failed!==request,error=failed===request;
  useEffect(()=>{if(src)setLastGoodSrc(src);},[src]);
  useEffect(()=>{
    if(!request.url)return;
    let active=true;
    setSlowPending(false);
    const slowTimer=setTimeout(()=>{if(active)setSlowPending(true);},200);
    const cached=cacheRef.current.get(request.url);
    if(cached){setLoaded({request,src:cached});clearTimeout(slowTimer);}
    else if(request.loadImage)void request.loadImage(request.url).then(image=>{
      if(!active)return;
      const cache=cacheRef.current;cache.delete(request.url!);cache.set(request.url!,image);
      while(cache.size>12){const oldest=cache.keys().next().value;if(oldest!==undefined)cache.delete(oldest);else break;}
      setLoaded({request,src:image});
    },()=>{if(active)setFailed(request)});
    return()=>{active=false;clearTimeout(slowTimer)};
  },[request]);
  useEffect(()=>{
    if(!url||ready||error)return;
    const timer=setTimeout(()=>setFailed(request),18000);
    return()=>clearTimeout(timer);
  },[request,ready,error,url]);
  const content=<div className={`slide-deck ${full?'slide-deck-full':''}`}>
    <div
      className="slide-deck-pages"
      tabIndex={0}
      aria-label="课件切片，适合窗口时左右滑动翻页"
      onKeyDown={e=>{
        if(e.target!==e.currentTarget)return;
        if(e.key==='ArrowRight'||e.key==='ArrowLeft'||e.key==='ArrowDown'||e.key==='ArrowUp'){
          e.preventDefault();
          const delta=e.key==='ArrowRight'||e.key==='ArrowDown'?1:-1;
          const next=Math.min(slides.length-1,Math.max(0,index+delta));
          if(next!==index)onIndex(next);
        }
      }}
    >
      <div className="slide-deck-float-top">
        <span className="slide-deck-badge" aria-live="polite">{index+1} / {slides.length}</span>
        <div className="slide-deck-float-tools" role="toolbar" aria-label="课件缩放与全屏">
          <button type="button" aria-label="缩小课件切片" disabled={zoom<=.25} onClick={()=>setZoom(v=>Math.max(.25,v-.25))}><Minus size={14}/></button>
          <button type="button" aria-label="课件切片适合窗口" onClick={()=>setZoom(1)}>{Math.round(zoom*100)}%</button>
          <button type="button" aria-label="放大课件切片" disabled={zoom>=6} onClick={()=>setZoom(v=>Math.min(6,v+.25))}><Plus size={14}/></button>
          <button type="button" aria-label={full?'退出全屏预览':'全屏预览'} onClick={()=>setFull(v=>!v)}>{full?<Minimize size={15}/>:<Maximize size={15}/>}</button>
        </div>
      </div>
      <div className="slide-deck-page">
        {!!url&&!error&&!src&&lastGoodSrc&&<img src={lastGoodSrc} alt="" aria-hidden="true" className="slide-deck-carry" style={{position:'absolute',inset:0,width:'100%',height:'100%',objectFit:'contain',pointerEvents:'none'}}/>}
        {src&&!error&&<div className="slide-deck-image-layer" key={`${slide?.key??index}:${retry}`}><ZoomImage src={src} alt={`课堂切片 ${index+1}`} contained controls={false} initialZoom={zoom} onZoom={setZoom} onPageSwipe={delta=>{const at=index+delta;if(at>=0&&at<slides.length)onIndex(at)}} onImageLoad={()=>setPainted(request)} onImageError={()=>setFailed(request)}/></div>}
        {!url||error?<div className="slide-deck-empty"><span>课件画面暂不可用</span>{url&&<button className="button secondary" onClick={()=>setRetry(n=>n+1)}><RefreshCw size={15}/>重新加载</button>}</div>:!ready&&(!request.loadImage||!lastGoodSrc||slowPending)&&<div className="slide-deck-loading" role="status"><LoaderCircle size={15} className="spin"/>正在加载课件…</div>}
      </div>
    </div>
    <div className="slide-deck-footer" role="toolbar" aria-label="课件切片翻页与提问">
      <div className="slide-deck-pager">
        <button type="button" aria-label="上一张课件切片" disabled={index<=0} onClick={()=>onIndex(index-1)}><ChevronLeft size={17}/></button>
        <button type="button" aria-label="下一张课件切片" disabled={index>=slides.length-1} onClick={()=>onIndex(index+1)}><ChevronRight size={17}/></button>
      </div>
      <span className="slide-deck-gesture-hint">左右滑动翻页</span>
      {onAsk&&<button type="button" className="slide-deck-ask" aria-label="课件切片问 AI" disabled={asking||!ready} onClick={()=>{if(!src||!ready)return;if(full)setFull(false);onAsk(src)}}>{asking?<LoaderCircle size={15} className="spin"/>:<MessageCircle size={15}/>}<span>问 AI</span></button>}
    </div>
  </div>;
  if(!slides.length)return <div className="slide-deck slide-deck-empty" role="status">平台暂无可用课件切片</div>;
  return full?<Modal title="课件切片" fullscreen onClose={()=>setFull(false)}>{content}</Modal>:content;
}
