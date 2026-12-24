import {useRef,useState} from 'react';
import {Crop,RotateCcw,Check,Circle,MoveUpRight,Undo2,PenLine} from 'lucide-react';
import {Modal} from './Modal';
import {NATIVE} from './runtime';
export interface CropRect{x:number;y:number;w:number;h:number}
export interface ImageMark{mode:'circle'|'arrow'|'pen';x:number;y:number;endX:number;endY:number;points?:{x:number;y:number}[]}
export function clampCrop(rect:CropRect):CropRect{const x=Math.max(0,Math.min(.98,rect.x)),y=Math.max(0,Math.min(.98,rect.y));return{x,y,w:Math.max(.02,Math.min(1-x,rect.w)),h:Math.max(.02,Math.min(1-y,rect.h))};}
export function drawMarks(ctx:CanvasRenderingContext2D,width:number,height:number,marks:ImageMark[],crop:CropRect){
  ctx.lineCap='round';ctx.lineJoin='round';const stroke=Math.max(2,Math.max(width,height)/300);
  const point=(x:number,y:number)=>({x:(x-crop.x)/crop.w*width,y:(y-crop.y)/crop.h*height});
  for(const mark of marks){const a=point(mark.x,mark.y),b=point(mark.endX,mark.endY);const draw=()=>{ctx.beginPath();if(mark.mode==='pen'){const points=mark.points||[{x:mark.x,y:mark.y}];const first=point(points[0].x,points[0].y);ctx.moveTo(first.x,first.y);for(const p of points.slice(1)){const q=point(p.x,p.y);ctx.lineTo(q.x,q.y)}}else if(mark.mode==='circle')ctx.ellipse((a.x+b.x)/2,(a.y+b.y)/2,Math.max(3,Math.abs(b.x-a.x)/2),Math.max(3,Math.abs(b.y-a.y)/2),0,0,Math.PI*2);else{ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);const angle=Math.atan2(b.y-a.y,b.x-a.x),length=stroke*5;ctx.moveTo(b.x-length*Math.cos(angle-.5),b.y-length*Math.sin(angle-.5));ctx.lineTo(b.x,b.y);ctx.lineTo(b.x-length*Math.cos(angle+.5),b.y-length*Math.sin(angle+.5))}ctx.stroke()};ctx.strokeStyle='#ffffff';ctx.lineWidth=stroke+2;draw();ctx.strokeStyle='#3e63dd';ctx.lineWidth=stroke;draw();}
}
export function ImageCropper({image,onDone,onClose}:{image:string;onDone:(image:string)=>void;onClose:()=>void}){
  const picture=useRef<HTMLImageElement>(null),stage=useRef<HTMLDivElement>(null),drag=useRef<{x:number;y:number;rect:CropRect;mode:string;index?:number}>();
  const [rect,setRect]=useState<CropRect>({x:0,y:0,w:1,h:1}),[marks,setMarks]=useState<ImageMark[]>([]),[mode,setMode]=useState<'crop'|'circle'|'arrow'|'pen'>('pen'),[error,setError]=useState(''),[loaded,setLoaded]=useState(false),[exporting,setExporting]=useState(false),[natural,setNatural]=useState<{w:number;h:number}>();
  const coordinate=(x:number,y:number)=>{const b=stage.current!.getBoundingClientRect();return{x:Math.max(0,Math.min(1,(x-b.left)/b.width)),y:Math.max(0,Math.min(1,(y-b.top)/b.height))}};
  async function canvasToDataUrl(canvas:HTMLCanvasElement):Promise<string>{
    const blob=await new Promise<Blob|null>(resolve=>{try{canvas.toBlob(b=>resolve(b),'image/jpeg',.88);}catch{resolve(null);}});
    if(!blob)return canvas.toDataURL('image/jpeg',.88);
    return await new Promise<string>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(new Error('encode failed'));reader.readAsDataURL(blob);});
  }
  function finishWeb(){try{const img=picture.current;if(!img?.naturalWidth)throw Error('图片尚未就绪');const canvas=document.createElement('canvas'),crop=clampCrop(rect),scale=Math.min(1,1280/Math.max(img.naturalWidth*crop.w,img.naturalHeight*crop.h));canvas.width=Math.max(1,Math.round(img.naturalWidth*crop.w*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*crop.h*scale));const ctx=canvas.getContext('2d');if(!ctx)throw Error('无法读取画面');ctx.drawImage(img,img.naturalWidth*crop.x,img.naturalHeight*crop.y,img.naturalWidth*crop.w,img.naturalHeight*crop.h,0,0,canvas.width,canvas.height);drawMarks(ctx,canvas.width,canvas.height,marks,crop);onDone(canvas.toDataURL('image/jpeg',.88));}catch{setError('图片处理未完成，请重试');}}
  async function finish(){
    if(exporting)return;
    setExporting(true);setError('');
    try{
      const img=picture.current;if(!img?.naturalWidth)throw Error('图片尚未就绪');
      const canvas=document.createElement('canvas'),crop=clampCrop(rect),scale=Math.min(1,1280/Math.max(img.naturalWidth*crop.w,img.naturalHeight*crop.h));
      canvas.width=Math.max(1,Math.round(img.naturalWidth*crop.w*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*crop.h*scale));
      const ctx=canvas.getContext('2d');if(!ctx)throw Error('无法读取画面');
      ctx.drawImage(img,img.naturalWidth*crop.x,img.naturalHeight*crop.y,img.naturalWidth*crop.w,img.naturalHeight*crop.h,0,0,canvas.width,canvas.height);
      drawMarks(ctx,canvas.width,canvas.height,marks,crop);
      const dataUrl=await canvasToDataUrl(canvas);
      await new Promise<void>(resolve=>{let done=false;const finishOne=()=>{if(done)return;done=true;resolve();};const pre=new Image();pre.onload=finishOne;pre.onerror=finishOne;pre.src=dataUrl;window.setTimeout(finishOne,250);});
      onDone(dataUrl);
    }catch{setError('图片处理未完成，请重试');setExporting(false);}
  }
  const viewW=1000,viewH=natural?Math.max(1,1000*natural.h/natural.w):1000;
  return <Modal title="标记提问截图" onClose={onClose} wide><div className="image-mark-tools" role="toolbar" aria-label="画面标记">{([{id:'pen',label:'自由画笔',Icon:PenLine},{id:'circle',label:'圈选',Icon:Circle},{id:'arrow',label:'箭头',Icon:MoveUpRight},{id:'crop',label:'裁剪',Icon:Crop}] as const).map(t=><button key={t.id} aria-pressed={mode===t.id} onClick={()=>setMode(t.id)}><t.Icon size={16}/>{t.label}</button>)}<button disabled={!marks.length} onClick={()=>setMarks(rows=>rows.slice(0,-1))}><Undo2 size={15}/>撤销</button></div><div className="crop-stage" ref={stage} onPointerDown={e=>{e.preventDefault();const p=coordinate(e.clientX,e.clientY);if(mode==='crop')drag.current={...p,rect,mode:(e.target as HTMLElement).dataset.corner||'move'};else{const index=marks.length;if(index>=30)return;setMarks(rows=>[...rows,{mode,x:p.x,y:p.y,endX:p.x,endY:p.y,...(mode==='pen'?{points:[p]}:{})}]);drag.current={...p,rect,mode,index}}e.currentTarget.setPointerCapture(e.pointerId)}} onPointerMove={e=>{const d=drag.current;if(!d)return;const p=coordinate(e.clientX,e.clientY),dx=p.x-d.x,dy=p.y-d.y,r=d.rect,m=d.mode;if(d.index!==undefined){setMarks(rows=>rows.map((v,i)=>i===d.index?{...v,endX:p.x,endY:p.y,...(v.mode==='pen'?{points:[...(v.points||[]),...((v.points?.length||0)<600&&Math.hypot(p.x-(v.points?.at(-1)?.x||0),p.y-(v.points?.at(-1)?.y||0))>.003?[p]:[])]}:{})}:v));return}setRect(clampCrop(m==='move'?{...r,x:Math.min(1-r.w,Math.max(0,r.x+dx)),y:Math.min(1-r.h,Math.max(0,r.y+dy))}:{x:m.includes('w')?r.x+dx:r.x,y:m.includes('n')?r.y+dy:r.y,w:r.w+(m.includes('w')?-dx:dx),h:r.h+(m.includes('n')?-dy:dy)}))}} onPointerUp={()=>{drag.current=undefined}} onPointerCancel={()=>{drag.current=undefined}}>
    {NATIVE
      ? <img ref={picture} src={image} alt="待标记的截图" draggable={false} style={{aspectRatio:natural?`${natural.w} / ${natural.h}`:'16 / 10',opacity:loaded?1:0,transition:'opacity .2s ease'}} onLoad={e=>{const el=e.currentTarget;if(el.naturalWidth&&el.naturalHeight)setNatural({w:el.naturalWidth,h:el.naturalHeight});setLoaded(true);}}/>
      : <img ref={picture} src={image} alt="待标记的截图" draggable={false}/>}
    <svg className="image-mark-overlay" viewBox={NATIVE?`0 0 ${viewW} ${viewH}`:'0 0 1000 1000'} preserveAspectRatio="none" aria-hidden="true"><defs><marker id="study-arrow-head" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="5" markerHeight="5" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10" fill="none" stroke="#3e63dd" strokeWidth="2"/></marker></defs>{marks.map((m,i)=>m.mode==='pen'?<polyline key={i} points={(m.points||[]).map(p=>NATIVE?`${p.x*viewW},${p.y*viewH}`:`${p.x*1000},${p.y*1000}`).join(' ')}/>:m.mode==='circle'?<ellipse key={i} cx={NATIVE?(m.x+m.endX)*viewW/2:(m.x+m.endX)*500} cy={NATIVE?(m.y+m.endY)*viewH/2:(m.y+m.endY)*500} rx={NATIVE?Math.max(3,Math.abs(m.endX-m.x)*viewW/2):Math.max(3,Math.abs(m.endX-m.x)*500)} ry={NATIVE?Math.max(3,Math.abs(m.endY-m.y)*viewH/2):Math.max(3,Math.abs(m.endY-m.y)*500)}/>:<line key={i} x1={NATIVE?m.x*viewW:m.x*1000} y1={NATIVE?m.y*viewH:m.y*1000} x2={NATIVE?m.endX*viewW:m.endX*1000} y2={NATIVE?m.endY*viewH:m.endY*1000} markerEnd="url(#study-arrow-head)"/>)}</svg>
    {mode==='crop'&&<div className="crop-selection" style={{left:rect.x*100+'%',top:rect.y*100+'%',width:rect.w*100+'%',height:rect.h*100+'%'}}>{['nw','ne','sw','se'].map(corner=><button key={corner} type="button" data-corner={corner} className={`crop-handle ${corner}`} aria-label={`调整裁剪 ${corner}`}/>)}</div>}
  </div>{error&&<p role="alert">{error}</p>}<div className="button-row"><button className="button secondary" onClick={()=>{setRect({x:0,y:0,w:1,h:1});setMarks([])}}><RotateCcw size={16}/>还原</button><button className="button primary" disabled={NATIVE&&(exporting||!loaded)} onClick={()=>{if(NATIVE)void finish();else finishWeb();}}><Check size={16}/>{NATIVE&&exporting?'导出中…':'用于提问'}</button></div></Modal>;
}
