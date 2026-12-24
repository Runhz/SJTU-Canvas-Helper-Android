import {useLayoutEffect,useRef,useState,useId} from 'react';
import type {ModelSample} from './runtime';

const sampleSeconds = (s: ModelSample) => (s.decodeSeconds && s.decodeSeconds > 0 ? s.decodeSeconds : s.elapsed);

export function RequestTrend({samples}:{samples:ModelSample[]}) {
  const id=useId().replace(/:/g,'');
  const scroll=useRef<HTMLDivElement>(null);
  const [hover,setHover]=useState<number>();
  const dragging=useRef(false);
  const n=samples.length, index=Math.min(hover??n-1,n-1), item=samples[index];
  const width=Math.max(256,n*16);
  const x=(i:number)=>n===1?width/2:6+i*(width-12)/(n-1);
  const rates=samples.map(s=>sampleSeconds(s)>0?s.output/sampleSeconds(s):0);
  const peak=Math.max(1,...rates);
  const hit=samples.map(s=>s.cached!=null&&s.input>0?s.cached/s.input:null);
  const speedY=rates.map(v=>56-50*v/peak);
  const cacheY=hit.map(v=>v==null?null:56-50*v);
  function curve(ys:(number|null)[]){
    return ys.map((y,i)=>{
      if(y===null)return '';
      const prev=ys[i-1], mid=(x(i-1)+x(i))/2;
      return prev==null?'M'+x(i)+' '+y:'C'+mid+' '+prev+' '+mid+' '+y+' '+x(i)+' '+y;
    }).join(' ');
  }
  useLayoutEffect(()=>{if(scroll.current)scroll.current.scrollLeft=scroll.current.scrollWidth},[n]);
  if(!item)return null;
  const path=curve(speedY);
  const pct=hit[index];
  const pickAt=(clientX:number,svg:SVGSVGElement)=>{
    const box=scroll.current;
    const xInSvg=box?clientX-box.getBoundingClientRect().left+(box.scrollLeft||0):clientX-svg.getBoundingClientRect().left;
    setHover(Math.max(0,Math.min(n-1,Math.round((xInSvg-6)*(n-1)/(width-12)))));
  };
  return <section className="request-trend">
    <strong>近期吞吐与缓存</strong>
    <div className="metric-line"><b>#{index+1}</b><span className="trend-name">{item.model}</span>
      <small>{item.completedAt?new Date(item.completedAt).toLocaleTimeString('zh-CN',{hour12:false}):''}</small></div>
    <div ref={scroll} className="trend-svg-scroll" style={{overflowX:'auto',scrollbarWidth:'thin',touchAction:'pan-y'}}>
      <svg width={width} height="62" style={{width, maxWidth:'none',display:'block',cursor:'crosshair'}} viewBox={'0 0 '+width+' 62'}
        onPointerDown={e=>{dragging.current=true;pickAt(e.clientX,e.currentTarget);try{e.currentTarget.setPointerCapture(e.pointerId)}catch{/* ignore */}}}
        onPointerMove={e=>{if(e.pointerType==='mouse'||dragging.current)pickAt(e.clientX,e.currentTarget)}}
        onPointerUp={()=>{dragging.current=false}}
        onPointerCancel={()=>{dragging.current=false}}
        onMouseLeave={()=>{dragging.current=false}}
        onClick={e=>{const rect=e.currentTarget.getBoundingClientRect();setHover(Math.max(0,Math.min(n-1,Math.round((e.clientX-rect.left-6)*(n-1)/(width-12)))))}}>
        <defs><linearGradient id={id} x2="0" y2="1"><stop stopColor="#4285ed" stopOpacity=".26"/><stop offset="1" stopColor="#4285ed" stopOpacity=".01"/></linearGradient></defs>
        <path d={'M0 31H'+width} stroke="var(--line)" strokeDasharray="3 3"/>
        <path d={path+' L'+x(n-1)+' 58 L'+x(0)+' 58Z'} fill={'url(#'+id+')'}/>
        <path d={path} stroke="#4285ed" strokeWidth="1.8" fill="none"/>
        <path d={curve(cacheY)} stroke="#60aa43" strokeWidth="1.6" fill="none"/>
        <path d={'M'+x(index)+' 1v60'} stroke="var(--muted)" opacity=".6" strokeDasharray="2 2"/>
        {cacheY.map((y,i)=>y!==null&&(i===index||(cacheY[i-1]==null&&cacheY[i+1]==null))&&<circle key={i} cx={x(i)} cy={y} r="3" fill="var(--card)" stroke="#60aa43" strokeWidth="2"/>)}
        <circle cx={x(index)} cy={speedY[index]} r="3" fill="var(--card)" stroke="#4285ed" strokeWidth="2"/>
      </svg>
    </div>
    <div className="metric-line"><span>速度 <b style={{color:'#4285ed'}}>{rates[index].toFixed(1)} tok/s</b></span><span>缓存命中 <b style={{color:'#509d38'}}>{pct===null||pct===undefined?'未报告':(pct*100).toFixed(1)+'%'}</b></span></div>
    <small>输入 {item.input.toLocaleString()} · 输出 {item.output.toLocaleString()}</small>
    <div className="metric-line"><small>首段 {item.first==null?'未报告':item.first.toFixed(2)+' 秒'}</small><small>耗时 {item.elapsed.toFixed(2)} 秒</small></div>
  </section>;
}
