import { useRef } from 'react';
import { RotateCcw } from 'lucide-react';
import { EFFORTS, type Effort } from './cloud/cloudApi';
import './effort.css';

const classicLabels:Record<string,string> = {auto:'默认',none:'关闭',minimal:'极轻',low:'轻度',medium:'中等',high:'深度',xhigh:'极高'};
const mobileLabels:Record<string,string> = {auto:'默认',none:'关闭',minimal:'极轻',low:'低',medium:'中',high:'高',xhigh:'极高'};
const glyphs:Record<string,string> = {auto:'∞',none:'关',minimal:'轻',low:'低',medium:'中',high:'高',xhigh:'极'};
type Level = Effort | 'auto';

export function EffortControl({levels,value,onChange,label='思考强度',disabled=false,variant='classic'}:{
  label?:string;
  levels?:Effort[];value:Level;onChange:(level:Level)=>void;disabled?:boolean;variant?:'classic'|'mobile';
}) {
  const mobile=variant==='mobile';
  const labels=mobile?mobileLabels:classicLabels;
  const sliderRef=useRef<HTMLInputElement>(null);
  const options:Level[] = ['auto',...EFFORTS.filter(level=>level!=='none' && (!levels?.length || levels.includes(level)))];
  const index = Math.max(0,options.indexOf(value));
  const current = options[index];
  if(options.length<2)return null;
  return <div className={`effort-box${mobile?' mobile-effort':''}${disabled?' is-disabled':''}`} data-level={current}>
    <div className="effort-caption">
      <span>{label}</span>
      <strong key={current}>{labels[current]}</strong>
      {(!mobile||current!=='auto')&&<button type="button" aria-label="恢复服务商默认思考强度" title="恢复默认" disabled={disabled} onClick={()=>{onChange('auto');if(mobile)window.requestAnimationFrame(()=>sliderRef.current?.focus())}}><RotateCcw size={12}/></button>}
    </div>
    <div className="effort-track">
      <div className="effort-motion" aria-hidden="true">
        <div className="effort-progress" style={{width:(100*index/(options.length-1))+'%'}}>
          <span key={current} className="effort-knob">{mobile?null:glyphs[current]}</span>
        {mobile&&current==='xhigh'&&<div className="effort-xhigh-wave"/>}
        </div>
      </div>
      {options.map((level,i)=><i key={level} className={i<=index?'filled':''}/>)}
      <input ref={sliderRef} type="range" aria-label={label} aria-valuetext={labels[current]} disabled={disabled} min={0} max={options.length-1}
        step={1} value={index} onChange={e=>onChange(options[e.target.valueAsNumber])}/>
    </div>
    {mobile&&<div className="effort-scale" aria-hidden="true" style={{gridTemplateColumns:`repeat(${options.length},minmax(0,1fr))`}}>
      {options.map((level,i)=><span key={level} className={i===index?'active':''}>{labels[level]}</span>)}
    </div>}
  </div>;
}
