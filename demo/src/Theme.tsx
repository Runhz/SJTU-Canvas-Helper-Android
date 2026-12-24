import * as m from 'motion/react-m';
import {JELLY_SPRING,JELLY_TAP} from './motionPresets';
import {useEffect,useState,useId} from 'react';
import {Moon,Sun,Monitor} from 'lucide-react';
import {flushSync} from 'react-dom';
import {NATIVE,native} from './runtime';
export type ThemeMode='light'|'dark'|'system';
function resolveThemeDark(mode:ThemeMode):boolean{
  const media=typeof window!=='undefined'?window.matchMedia?.('(prefers-color-scheme: dark)'):undefined;
  return mode==='dark'||(mode==='system'&&media?.matches===true);
}
interface ViewTransitionLike { finished?: Promise<unknown> }
type DocumentWithTransition = Document & { startViewTransition?: (update: () => void) => ViewTransitionLike };
function spawnFallbackInkWash(cx: number, cy: number, radius: number, toDark: boolean): void {
  if (typeof document === 'undefined' || !document.body) return;
  const overlay = document.createElement('div');
  overlay.className = `yansi-ink-fallback-overlay ${toDark ? 'to-dark' : 'to-light'}`;
  overlay.setAttribute('aria-hidden', 'true');
  overlay.style.left = `${cx}px`;
  overlay.style.top = `${cy}px`;
  overlay.style.width = `${radius * 2}px`;
  overlay.style.height = `${radius * 2}px`;
  document.body.appendChild(overlay);
  window.setTimeout(() => overlay.remove(), 560);
}
export function runThemeChange(nextMode:ThemeMode,originEl?:HTMLElement|null,commit?:()=>void):void{
  const nextIsDark=resolveThemeDark(nextMode);
  if(NATIVE)void native('setAppearance',{dark:nextIsDark}).catch(()=>{});
  const apply=()=>{applyThemeAttributes(nextIsDark);commit?.();};
  const prefersReduced=typeof window!=='undefined'&&window.matchMedia?.('(prefers-reduced-motion: reduce)').matches===true;
  if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('yansi-theme-switched',{detail:{toDark:nextIsDark}}));
  if(import.meta.env.VITEST||prefersReduced||typeof document==='undefined'){apply();return;}
  const rect=originEl?.getBoundingClientRect();
  const cx=rect?rect.left+rect.width/2:36,cy=rect?rect.top+rect.height/2:(window.innerHeight||800)-36;
  const width=window.innerWidth||window.visualViewport?.width||1024,height=window.innerHeight||window.visualViewport?.height||768;
  const radius=Math.hypot(Math.max(cx,width-cx),Math.max(cy,height-cy));
  const root=document.documentElement;
  root.style.setProperty('--ink-x',`${Math.round(cx)}px`);
  root.style.setProperty('--ink-y',`${Math.round(cy)}px`);
  root.style.setProperty('--ink-r',`${Math.ceil(radius)}px`);
  const docWithVt=document as DocumentWithTransition;
  if(typeof docWithVt.startViewTransition==='function'){
    root.classList.add('ink-theme-transitioning');
    try{
      const transition=docWithVt.startViewTransition(()=>{flushSync(apply);});
      Promise.resolve(transition?.finished).catch(()=>{}).finally(()=>{root.classList.remove('ink-theme-transitioning');});
      return;
    }catch{root.classList.remove('ink-theme-transitioning');}
  }
  spawnFallbackInkWash(cx,cy,radius,nextIsDark);
  apply();
}
export function applyThemeAttributes(dark:boolean):void{
  document.documentElement.dataset.theme=dark?'dark':'light';
  document.documentElement.style.colorScheme=dark?'dark':'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content',dark?'#1c1a18':'#f7f5f1');
}
export function useTheme(){
  const [mode,setMode]=useState<ThemeMode>(()=>{try{const s=localStorage.getItem('canvas-appearance');return s==='dark'||s==='light'?s:'system';}catch{return 'system'}});
  const [resolved,setResolved]=useState<'light'|'dark'>(()=>resolveThemeDark(mode)?'dark':'light');
  useEffect(()=>{const media=window.matchMedia?.('(prefers-color-scheme: dark)');
    const apply=()=>{const dark=resolveThemeDark(mode);setResolved(dark?'dark':'light');applyThemeAttributes(dark);if(NATIVE)void native('setAppearance',{dark}).catch(()=>{});};
    apply();try{localStorage.setItem('canvas-appearance',mode);}catch{}
    if(media?.addEventListener)media.addEventListener('change',apply);else media?.addListener?.(apply);
    return()=>{if(media?.removeEventListener)media.removeEventListener('change',apply);else media?.removeListener?.(apply);};
  },[mode]);return {mode,resolved,setMode};
}
export function ThemePicker({mode,onChange}:{mode:ThemeMode;onChange:(m:ThemeMode)=>void}){
  const idBase = useId();
  return <div className="appearance-picker" aria-label="外观模式">
    {([{id:'light',label:'日间',Icon:Sun},{id:'dark',label:'夜间',Icon:Moon},{id:'system',label:'跟随系统',Icon:Monitor}] as const).map(({id,label,Icon})=>
      <m.button key={id} type="button" className={mode===id?'selected':''} aria-pressed={mode===id} onClick={e=>{if(NATIVE)runThemeChange(id,e.currentTarget,()=>onChange(id));else onChange(id);}}
        transition={JELLY_SPRING} whileTap={JELLY_TAP}>
        {mode===id && <m.span className="appearance-thumb" aria-hidden="true" layoutId={idBase} transition={JELLY_SPRING}/>}
        <m.span className="appearance-symbol" initial={false} animate={{rotate:mode===id?0:-18,scale:mode===id?1.13:1}} transition={JELLY_SPRING}><Icon size={16}/></m.span>
        {label}
      </m.button>)}
  </div>;
}
