import {useEffect,useLayoutEffect,useRef,useState,type ReactNode,type CSSProperties,type PointerEvent} from 'react';
import {createPortal} from 'react-dom';
import {ArrowUpRight,Maximize2,Minimize2,X} from 'lucide-react';
import {Modal} from './Modal';
import {NATIVE} from './runtime';
import {registerBackHandler} from './backStack';
import './panelsNativeMotion.css';

let dockCloseTimer:ReturnType<typeof setTimeout>|undefined;
function clearDockCloseTimer(){if(dockCloseTimer){clearTimeout(dockCloseTimer);dockCloseTimer=undefined;}}
function scheduleDockRelease(html:HTMLElement){
  clearDockCloseTimer();
  html.classList.add('yansi-dock-closing');
  dockCloseTimer=setTimeout(()=>{
    dockCloseTimer=undefined;
    html.classList.remove('has-study-dock','yansi-dock-closing');
    html.style.removeProperty('--study-dock-width');
  },220);
}
export function clampChatSize(width:number,height:number,docked:boolean){
  const availableW=window.visualViewport?.width||innerWidth,availableH=window.visualViewport?.height||innerHeight;
  const maximum=docked?(!NATIVE&&availableW>=960?Math.min(availableW-460,availableW*.42):Math.min(availableW-320,availableW*.44)):availableW-16;
  return {width:Math.max(Math.min(300,maximum),Math.min(width,maximum)),height:Math.max(Math.min(220,availableH-16),Math.min(height,availableH-16))};
}
export function ChatWindow({scope,docked,title,onClose,onOpenInMain,children}:{scope:string;docked:boolean;title:string;onClose:()=>void;onOpenInMain?:()=>void;children:ReactNode}){
  const storageKey=`canvas-chat-window-v2:${scope}:${docked?'dock':'modal'}`;
  function restore(){const availableW=window.visualViewport?.width||innerWidth;const dockWidth=NATIVE?Math.max(300,Math.min(420,availableW*.36)):Math.max(330,Math.min(396,availableW*.31));try{const saved=JSON.parse(localStorage.getItem(storageKey)||'null');if(saved&&Number.isFinite(saved.width)&&Number.isFinite(saved.height))return clampChatSize(saved.width,innerHeight-24,docked)}catch{ /* ignore storage error */ }return clampChatSize(docked?dockWidth:Math.min(720,innerWidth-16),innerHeight-24,docked)}
  const [expanded,setExpanded]=useState(false),[size,setSize]=useState(restore);
  const preferred=useRef(size);
  useLayoutEffect(()=>{const next=restore();preferred.current=next;setSize(next)},[storageKey]);
  const latest=useRef(size);latest.current=size;
  const drag=useRef<{x:number;width:number;height:number}>(),frame=useRef(0),pending=useRef<typeof size>();
  useEffect(()=>()=>{cancelAnimationFrame(frame.current);document.documentElement.classList.remove('resizing-chat')},[]);
  useEffect(()=>{const resize=()=>setSize(clampChatSize(preferred.current.width,(window.visualViewport?.height||innerHeight)-24,docked));window.addEventListener('resize',resize);window.visualViewport?.addEventListener('resize',resize);return()=>{window.removeEventListener('resize',resize);window.visualViewport?.removeEventListener('resize',resize)}},[docked]);
  useLayoutEffect(()=>{
    if(!NATIVE){
      if(!docked||expanded)return;
      const html=document.documentElement;
      html.classList.add('has-study-dock');
      return()=>{html.classList.remove('has-study-dock');html.style.removeProperty('--study-dock-width')};
    }
    if(!docked){scheduleDockRelease(document.documentElement);return;}
    const html=document.documentElement;
    clearDockCloseTimer();
    html.classList.remove('yansi-dock-closing');
    html.classList.add('has-study-dock');
    return()=>{scheduleDockRelease(html)};
  },[docked,expanded]);
  useLayoutEffect(()=>{
    if(docked&&!expanded)document.documentElement.style.setProperty('--study-dock-width',`${size.width+16}px`);
  },[docked,expanded,size.width]);
  useEffect(()=>{
    if(!NATIVE||!expanded)return;
    const detail={id:'chat-dock-expanded',active:true};
    window.dispatchEvent(new CustomEvent('yansi-native-occlusion',{detail}));
    const removeBack=registerBackHandler(55,()=>{setExpanded(false);return true;});
    return()=>{removeBack();window.dispatchEvent(new CustomEvent('yansi-native-occlusion',{detail:{...detail,active:false}}));};
  },[expanded]);
  function commit(){if(!pending.current)return;const next=pending.current;pending.current=undefined;preferred.current=next;if(latest.current.width===next.width&&latest.current.height===next.height)return;latest.current=next;setSize(next)}
  function finish(){cancelAnimationFrame(frame.current);frame.current=0;commit();drag.current=undefined;document.documentElement.classList.remove('resizing-chat');try{localStorage.setItem(storageKey,JSON.stringify(latest.current))}catch{ /* ignore storage error */ }}
  const handle={onPointerDown:(e:PointerEvent<HTMLElement>)=>{if(e.button>0)return;e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);drag.current={x:e.clientX,...size};document.documentElement.classList.add('resizing-chat')},onPointerMove:(e:PointerEvent<HTMLElement>)=>{const d=drag.current;if(d){pending.current=clampChatSize(d.width+(e.clientX-d.x)*(docked?-1:1),d.height,docked);if(!frame.current)frame.current=requestAnimationFrame(()=>{frame.current=0;commit()})}},onPointerUp:finish,onPointerCancel:finish,onLostPointerCapture:()=>{if(drag.current)finish()}};
  const resize=<button className={`chat-window-resize ${docked?'dock-resize':''}`} aria-label="拖动调整对话窗大小" title="左右拖动调整宽度" {...handle} onKeyDown={e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();pending.current=clampChatSize(size.width+(e.key==='ArrowRight'?24:-24)*(docked?-1:1),size.height,docked);finish()}}}><span/></button>;
  const mainBtn=onOpenInMain?<button type="button" className="icon-button" aria-label="在砚思主窗口打开" title="在砚思主窗口打开（共享同一对话与记忆）" onClick={onOpenInMain}><ArrowUpRight size={17}/></button>:null;
  const toggle=<button type="button" className="icon-button" aria-label={expanded?'收起阅读':'展开阅读'} onClick={()=>setExpanded(v=>!v)}>{expanded?<Minimize2 size={18}/>:<Maximize2 size={18}/>}</button>;
  if(docked&&(NATIVE?(!import.meta.env.VITEST||!expanded):!expanded))return createPortal(<aside data-tour="yansi-side-dock" className={NATIVE&&expanded?'study-chat-dock is-expanded':'study-chat-dock'} style={NATIVE&&expanded?{bottom:'auto'}:{width:size.width,height:size.height,bottom:'auto'}} aria-label="随课问答" role={NATIVE&&expanded?'dialog':undefined} aria-modal={NATIVE&&expanded?true:undefined}><header><div><strong>砚思</strong><small>{title}</small></div>{mainBtn}{toggle}<button type="button" className="icon-button" aria-label="收起 AI" onClick={onClose}><X size={19}/></button></header>{children}{(!NATIVE||!expanded)&&resize}</aside>,document.body);
  const dimensions:CSSProperties={width:expanded?'calc(100vw - 16px)':size.width,height:expanded?'calc(100dvh - 16px)':size.height,maxHeight:'calc(100dvh - 16px)'};
  return <Modal title={title ? `砚思 · ${title}` : '砚思'} wide className="study-ai-overlay resizable-chat" style={dimensions} panelTourId="yansi-side-dock" onClose={onClose}><div className="chat-window-expand">{mainBtn}{toggle}</div><div className="yansi-dock-modal-inner">{children}</div>{!expanded&&resize}</Modal>;
}
