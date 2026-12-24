import {decodePage,type Tab} from './pageMemory';
export type WorkspaceSide='left'|'right';
export interface WorkspaceState{enabled:boolean;left:Tab;right:Tab;active:WorkspaceSide}
export interface WorkspaceDevice{smallestWidthDp:number;landscape:boolean;platform?:string}
export interface WorkspaceViewport{width:number;height:number}
/** Keep the pane tree alive while the keyboard temporarily shortens a same-width window. */
export function stableWorkspaceViewport(previous:WorkspaceViewport,measured:WorkspaceViewport,editing:boolean):WorkspaceViewport{
  if(previous.width===measured.width&&(previous.height===measured.height||editing&&measured.height<previous.height))return previous;
  return measured;
}
// Size the layout to the current app window, including Android system split-screen.
// Keep the device orientation separate so an open keyboard cannot enable phone split.
export function workspaceDisplay(width:number,height:number,device?:WorkspaceDevice){
  const tablet=width>=600;
  const tabletDevice=(device?.smallestWidthDp??Math.min(width,height))>=600;
  const landscape=device?.landscape??width>height;
  // 76px rail + 33px gutters + two phone panes of at least 325px.
  return{tablet,canSplit:width>=(tabletDevice?800:840)&&height>=360&&(tabletDevice||landscape)};
}
export const workspacePages:[Tab,string][]=[['dashboard','总览'],['courses','课程'],['recordings','录播'],['assistant','砚思'],['downloads','下载'],['profile','设置']];
export const SPLIT_RATIO_MIN=0.3;
export const SPLIT_RATIO_MAX=0.7;
export const SPLIT_RATIO_DEFAULT=0.5;
export function clampSplitRatio(ratio:number):number{
  if(!Number.isFinite(ratio))return SPLIT_RATIO_DEFAULT;
  return Math.min(SPLIT_RATIO_MAX,Math.max(SPLIT_RATIO_MIN,Math.round(ratio*1000)/1000));
}
export function snapSplitRatio(ratio:number):number{
  const clamped=clampSplitRatio(ratio);
  for(const target of [1/3,0.5,2/3]){
    if(Math.abs(clamped-target)<=0.025)return Math.round(target*1000)/1000;
  }
  return clamped;
}
export function loadSplitRatio(scope:string):number{
  try{
    const raw=localStorage.getItem(`canvas-split-ratio-v1:${scope}`);
    return raw===null?SPLIT_RATIO_DEFAULT:clampSplitRatio(Number(raw));
  }catch{return SPLIT_RATIO_DEFAULT;}
}
export function saveSplitRatio(scope:string,ratio:number){
  try{localStorage.setItem(`canvas-split-ratio-v1:${scope}`,String(clampSplitRatio(ratio)));}catch{}
}
export function decodeWorkspace(value:unknown):WorkspaceState{const row=value as Partial<WorkspaceState>|null;return{enabled:row?.enabled===true,active:row?.active==='right'?'right':'left',left:workspacePages.some(([id])=>id===row?.left)?row!.left!:'dashboard',right:workspacePages.some(([id])=>id===row?.right)?row!.right!:'assistant'};}
export function shouldSplit(width:number,state:WorkspaceState,height=800,device?:WorkspaceDevice){return state.enabled&&workspaceDisplay(width,height,device).canSplit;}
export function toggleWorkspace(state:WorkspaceState):WorkspaceState{if(state.enabled)return{...state,enabled:false};const other=state.active==='left'?'right':'left';return{...state,enabled:true,...(state.left===state.right?{[other]:state[state.active]==='assistant'?'recordings':'assistant'}:{})};}
export function exitSplitKeep(state:WorkspaceState,keepSide:WorkspaceSide):WorkspaceState{return{...state,enabled:false,active:keepSide};}
export function swapWorkspace(state:WorkspaceState):WorkspaceState{return{...state,left:state.right,right:state.left,active:state.active==='left'?'right':'left'};}
export function navigateWorkspace(state:WorkspaceState,tab:Tab):WorkspaceState{return{...state,[state.active]:tab};}
export function initialWorkspace(scope:string):WorkspaceState{try{return{enabled:false,active:'left',left:decodePage(JSON.parse(localStorage.getItem(`canvas-page-v1:${scope}`)||'null')).tab,right:'assistant'};}catch{return{enabled:false,active:'left',left:'dashboard',right:'assistant'};}}
