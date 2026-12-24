import {useEffect,useRef,useState} from 'react';
import {Maximize,Minimize,Minus,Plus,RotateCcw,MessageCircle,LoaderCircle} from 'lucide-react';
import {Modal} from './Modal';
export function clampImagePan(x:number,y:number,width:number,height:number,imageWidth:number,imageHeight:number){
  const dx=Math.max(width*.2,Math.abs(imageWidth-width)/2),dy=Math.max(height*.2,Math.abs(imageHeight-height)/2);
  return{x:Math.max(-dx,Math.min(dx,x)),y:Math.max(-dy,Math.min(dy,y))};
}
export function ZoomImage({src,alt,onZoom,initialZoom=1,contained=false,controls=true,onAsk,asking=false,onImageLoad,onImageError,onPageSwipe}:{src:string;alt:string;onZoom?:(zoom:number)=>void;initialZoom?:number;contained?:boolean;controls?:boolean;onAsk?:()=>void;asking?:boolean;onImageLoad?:()=>void;onImageError?:()=>void;onPageSwipe?:(delta:-1|1)=>void}){
  const viewport=useRef<HTMLDivElement>(null),points=useRef(new Map<number,{x:number;y:number}>());
  const [zoom,setZoom]=useState(initialZoom),[full,setFull]=useState(false),[size,setSize]=useState({w:1,h:1}),[natural,setNatural]=useState({w:16,h:10}),[pan,setPan]=useState({x:0,y:0});
  const actual=useRef(initialZoom),offset=useRef(pan),frame=useRef(0),pending=useRef(pan);
  const gesture=useRef<{distance:number;zoom:number;x:number;y:number;pan:{x:number;y:number}}>();
  const paging=useRef<number>();
  const base=Math.min(size.w,size.h*natural.w/natural.h),ratio=natural.h/natural.w;
  const center=()=>{cancelAnimationFrame(frame.current);const origin={x:0,y:0};offset.current=origin;pending.current=origin;setPan(origin)};
  const cancelGesture=()=>{points.current.clear();gesture.current=undefined;paging.current=undefined};
  const move=(x:number,y:number,value=actual.current)=>{const next=clampImagePan(x,y,size.w,size.h,base*value,base*value*ratio);offset.current=next;pending.current=next;cancelAnimationFrame(frame.current);frame.current=requestAnimationFrame(()=>setPan(pending.current));};
  const apply=(value:number,reset=false)=>{const next=Math.min(6,Math.max(.25,value));actual.current=next;setZoom(next);onZoom?.(next);move(reset?0:offset.current.x,reset?0:offset.current.y,next);};
  useEffect(()=>()=>cancelAnimationFrame(frame.current),[]);
  useEffect(()=>{center();cancelGesture()},[src,full]);
  useEffect(()=>{if(initialZoom!==actual.current){actual.current=initialZoom;setZoom(initialZoom);center();cancelGesture()}},[initialZoom]);
  useEffect(()=>{const el=viewport.current;if(!el)return;const measure=()=>{const w=Math.max(1,el.clientWidth),h=Math.max(1,el.clientHeight);setSize({w,h});center()};const observer=typeof ResizeObserver==='undefined'?null:new ResizeObserver(measure);observer?.observe(el);measure();return()=>observer?.disconnect()},[full,contained]);
  function toggleFull(){setFull(v=>!v)}
  function begin(){const list=[...points.current.values()];if(!list.length){gesture.current=undefined;return}const [a,b=a]=list;gesture.current={distance:Math.hypot(a.x-b.x,a.y-b.y),zoom:actual.current,x:(a.x+b.x)/2,y:(a.y+b.y)/2,pan:{...offset.current}}}
  const content=<div className={`zoom-reader ${full?'reader-expanded':''} ${contained?'reader-contained':''}`} style={contained?{width:'100%',height:'100%',border:0,borderRadius:0,background:'transparent'}:undefined}>
    {controls&&<div className="reader-tools" role="toolbar" aria-label="预览缩放"><button aria-label="缩小预览" disabled={zoom<=.25} onClick={()=>apply(zoom-.25)}><Minus size={17}/></button><button aria-label="适合窗口" onClick={()=>apply(1,true)}><RotateCcw size={16}/><span>{Math.round(zoom*100)}%</span></button><button aria-label="放大预览" disabled={zoom>=6} onClick={()=>apply(zoom+.25)}><Plus size={17}/></button>{onAsk&&<button className="reader-ask" aria-label="课件切片问 AI" disabled={asking} onClick={()=>{if(full)setFull(false);onAsk()}}>{asking?<LoaderCircle size={16} className="spin"/>:<MessageCircle size={16}/>}<span>问 AI</span></button>}<button className="reader-fullscreen" aria-label={full?'退出全屏预览':'全屏预览'} onClick={toggleFull}>{full?<Minimize size={17}/>:<Maximize size={17}/>}</button></div>}
    <div className="reader-viewport" ref={viewport} tabIndex={controls?0:-1} aria-label={alt+'，可双指缩放或拖动'} style={{touchAction:'none'}} onDoubleClick={()=>apply(zoom===1?2:1,true)} onPointerDown={e=>{
      if(e.pointerType==='mouse'&&e.button!==0)return;
      e.preventDefault();e.stopPropagation();
      if(points.current.size>=2)return;
      paging.current=points.current.size===0&&onPageSwipe&&actual.current===1?e.pointerId:undefined;
      e.currentTarget.setPointerCapture?.(e.pointerId);points.current.set(e.pointerId,{x:e.clientX,y:e.clientY});begin();
    }} onPointerMove={e=>{
      if(!points.current.has(e.pointerId)||!gesture.current)return;e.preventDefault();e.stopPropagation();points.current.set(e.pointerId,{x:e.clientX,y:e.clientY});const g=gesture.current;
      if(points.current.size===2){const [a,b]=[...points.current.values()],next=Math.min(6,Math.max(.25,g.zoom*Math.hypot(a.x-b.x,a.y-b.y)/Math.max(1,g.distance))),rect=e.currentTarget.getBoundingClientRect(),cx=(a.x+b.x)/2-rect.left-size.w/2,cy=(a.y+b.y)/2-rect.top-size.h/2,ox=g.x-rect.left-size.w/2,oy=g.y-rect.top-size.h/2;actual.current=next;setZoom(next);onZoom?.(next);move(cx-(ox-g.pan.x)*next/g.zoom,cy-(oy-g.pan.y)*next/g.zoom,next)}
      else if(paging.current===undefined)move(g.pan.x+e.clientX-g.x,g.pan.y+e.clientY-g.y);
    }} onPointerUp={e=>{
      if(!points.current.has(e.pointerId))return;e.stopPropagation();
      const g=gesture.current;if(paging.current===e.pointerId&&g){const dx=e.clientX-g.x,dy=e.clientY-g.y;if(Math.abs(dx)>40&&Math.abs(dx)>1.2*Math.abs(dy))onPageSwipe?.(dx<0?1:-1);paging.current=undefined}
      points.current.delete(e.pointerId);begin();
    }} onPointerCancel={e=>{if(paging.current===e.pointerId)paging.current=undefined;points.current.delete(e.pointerId);begin()}} onLostPointerCapture={e=>{if(paging.current===e.pointerId)paging.current=undefined;points.current.delete(e.pointerId);begin()}}>
      <img draggable={false} referrerPolicy="no-referrer" src={src} alt={alt} style={{position:'absolute',left:'50%',top:'50%',width:base*zoom,height:base*zoom*ratio,maxWidth:'none',transform:`translate(calc(-50% + ${pan.x}px),calc(-50% + ${pan.y}px))`}} onLoad={e=>{setNatural({w:e.currentTarget.naturalWidth||16,h:e.currentTarget.naturalHeight||10});onImageLoad?.()}} onError={onImageError}/>
    </div>
  </div>;
  return full?<Modal title={alt} fullscreen onClose={()=>setFull(false)}>{content}</Modal>:content;
}
