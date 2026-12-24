import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { AccountConfig, Recording } from './runtime';
import {readWorkspaceRecord,subscribeWorkspaceChanges,writeWorkspaceRecord} from './workspaceStore';

export type Tab = 'dashboard' | 'courses' | 'recordings' | 'downloads' | 'profile' | 'assistant';
export function accountScope(account: AccountConfig | null) {
  return account ? JSON.stringify([account.accountId, account.identityId || '']) : 'anonymous';
}
export function rememberedAccountPrefixes(scope:string,account?:Pick<AccountConfig,'accountId'|'identityId'>){
  const prefixes=[`canvas-page-v1:${scope}`,`canvas-scroll-v1:${scope}`,`canvas-workspace-v1:${scope}`,`canvas-layout-preview-v2:${scope}`,`canvas-lecture-v1:${scope}`,`canvas-video-position-v1:${scope}:`,`canvas-personal-schedule-v1:${scope}`,`canvas-chat-v1:${scope}:`,`canvas-slide-follow-v1:${scope}:`,`canvas-slide-links-v1:${scope}:`,`canvas-avatar-v1:${scope}`,`canvas-ai-presets-v1:${scope}`,`canvas-note-draft-v1:${scope}:`,`canvas-open-file-v1:${scope}`,`canvas-lecture-desk-v1:${scope}:`,`canvas-chat-window-v2:${scope}:`,`canvas-study-recent:${scope}`,`canvas-study-basket:${scope}`];
  if(account)prefixes.push(`canvas-calendar-reminder:${account.accountId}:${account.identityId||''}`,`canvas-resources-v2:${account.accountId}:${account.identityId||''}`,`canvas-cache:${account.accountId}`,`canvas-ui-v2:${account.accountId}:${account.identityId||''}`);
  return prefixes;
}
/** Keep the existing left-pane key for backwards compatibility; split right panes get their own memory. */
export function lectureMemoryKey(scope:string,pane:'left'|'right'='left'){return `canvas-lecture-v1:${scope}${pane==='right'?':right':''}`;}
export function clearRememberedAccountState(scope:string,account?:Pick<AccountConfig,'accountId'|'identityId'>){
  const prefixes=rememberedAccountPrefixes(scope,account);
  try{for(let index=localStorage.length-1;index>=0;index--){const key=localStorage.key(index);if(key&&prefixes.some(prefix=>key===prefix||key.startsWith(prefix)))localStorage.removeItem(key)}}catch{/* Local storage may be unavailable. */}
}
function readRemembered<T>(key:string,initial:T,decode:(raw:unknown)=>T){
  try{const raw=localStorage.getItem(key);if(raw!==null)return{value:decode(JSON.parse(raw)),present:true};}catch{/* Fall back to the default or the durable copy. */}
  return {value:initial,present:false};
}
export function useRememberedState<T>(key: string, initial: T, decode: (raw: unknown) => T) {
  const decodeRef=useRef(decode);decodeRef.current=decode;const initialRef=useRef(initial);initialRef.current=initial;
  const [stored,setStored]=useState(()=>({key,...readRemembered(key,initial,decode)}));
  const current=stored.key===key?stored:{key,...readRemembered(key,initial,decode)};
  const latest=useRef(current);latest.current=current;
  const revisions=useRef(new Map<string,number>());
  useLayoutEffect(()=>{if(stored.key!==key)setStored(current)},[key,stored.key]);
  useEffect(()=>{
    // localStorage is written synchronously on every UI change. A slower IndexedDB
    // mirror must not repaint a stale tab/layout over an already rendered state.
    if(latest.current.key===key&&latest.current.present)return;
    let active=true;const revision=revisions.current.get(key)||0;
    void readWorkspaceRecord<T>(key,'uiState','value').then(persisted=>{
      if(!active||persisted===undefined||latest.current.key!==key||(revisions.current.get(key)||0)!==revision)return;
      const restored=decodeRef.current(persisted),entry={key,value:restored,present:true};
      try{localStorage.setItem(key,JSON.stringify(restored))}catch{/* Keep the current entry in memory. */}
      latest.current=entry;setStored(entry);
    }).catch(()=>{});
    return()=>{active=false};
  },[key]);
  useEffect(()=>{
    let active=true;
    const adopt=(value:T)=>{
      if(!active||latest.current.key!==key||Object.is(latest.current.value,value))return;
      const entry={key,value,present:true};latest.current=entry;setStored(entry);
      try{localStorage.setItem(key,JSON.stringify(value))}catch{/* Keep the synchronized value in memory. */}
    };
    const onStorage=(event:StorageEvent)=>{
      if(event.key!==key||!event.newValue)return;
      try{adopt(decodeRef.current(JSON.parse(event.newValue)))}catch{/* Ignore malformed state from another tab. */}
    };
    const unsubscribe=subscribeWorkspaceChanges(()=>{
      const revision=revisions.current.get(key)||0;
      void readWorkspaceRecord<T>(key,'uiState','value').then(persisted=>{
        if(!active||persisted===undefined||(revisions.current.get(key)||0)!==revision)return;
        adopt(decodeRef.current(persisted));
      }).catch(()=>{});
    },{scope:key,kind:'uiState'});
    window.addEventListener('storage',onStorage);
    return()=>{active=false;unsubscribe();window.removeEventListener('storage',onStorage);};
  },[key]);
  const setValue:Dispatch<SetStateAction<T>>=next=>{
    const before=latest.current.key===key?latest.current:readRemembered(key,initialRef.current,decodeRef.current);
    const value=typeof next==='function'?(next as (value:T)=>T)(before.value):next;
    if(Object.is(value,before.value))return;
    const entry={key,value,present:true};revisions.current.set(key,(revisions.current.get(key)||0)+1);
    latest.current=entry;setStored(entry);
    try{localStorage.setItem(key,JSON.stringify(value))}catch{/* The durable mirror remains available. */}
    void writeWorkspaceRecord(key,'uiState','value',value);
  };
  return [current.value,setValue] as const;
}
export const defaultPage = {
  tab: 'dashboard' as Tab, courseId: null as string | null, courseSection: 'files', filter: 'pending',
  showHiddenCourses: false, courseFilter: 'all', courseQuery: '', assignmentQuery: '', deadlineWindow: 'all' as 'all' | 'today' | 'week' | 'overdue' | 'undated', fileQuery: '',
  video: null as string | null, videoTime: 0, speed: '1.0', angle: 'slide', videoSection: 'chat', subtitleQuery: '',
  showCalendar: false, selectedDay: null as string | null,
};
export type PageState = typeof defaultPage;
export function decodePage(raw: unknown): PageState {
  const value = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const next = { ...defaultPage };
  for (const key of Object.keys(next) as (keyof PageState)[]) {
    const item = value[key], sample = next[key];
    if (typeof item === typeof sample && (typeof item === 'boolean' || typeof item === 'number' && Number.isFinite(item) && item >= 0 || typeof item === 'string' && item.length < 1000) || sample === null && (item === null || typeof item === 'string' && item.length < 1000)) (next as Record<string, unknown>)[key] = item;
  }
  if (!['dashboard','courses','recordings','downloads','profile','assistant'].includes(next.tab)) next.tab = 'dashboard';
  if (!['files','assignments','syllabus','exam'].includes(next.courseSection)) next.courseSection='files';
  if (!['pending','submitted','all','ignored','hidden'].includes(next.filter)) next.filter='pending';
  if (!['all','today','week','overdue','undated'].includes(next.deadlineWindow)) next.deadlineWindow='all';
  if (!['slide','teacher','dual'].includes(next.angle)) next.angle='slide';
  if (!['chat','chapters','subtitles','slides'].includes(next.videoSection)) next.videoSection='chat';
  if (!['0.75','1.0','1.25','1.5','2.0'].includes(next.speed)) next.speed='1.0';
  return next;
}
export function pageField<K extends keyof PageState>(page: PageState, setPage: Dispatch<SetStateAction<PageState>>, key: K): [PageState[K], Dispatch<SetStateAction<PageState[K]>>] {
  return [page[key], next => setPage(old => ({ ...old, [key]: typeof next === 'function' ? (next as (old: PageState[K]) => PageState[K])(old[key]) : next }))];
}

export function usePageScroll(scope: string, route: string, paneOnly=false) {
  const main = useRef<HTMLElement>(null);
  const key = `canvas-scroll-v1:${scope}`;
  const positions = useRef(new Map<string,Record<string,{main:number;window:number}>>());
  useLayoutEffect(() => {
    let scoped=positions.current.get(key);
    const valid=(p:{main:number;window:number}|undefined):p is {main:number;window:number}=>!!p&&Number.isFinite(p.main)&&Number.isFinite(p.window)&&p.main>=0&&p.window>=0;
    if(!scoped){scoped=Object.create(null) as Record<string,{main:number;window:number}>;try{const value=JSON.parse(localStorage.getItem(key)||'{}');if(value&&typeof value==='object'&&!Array.isArray(value))for(const [name,position] of Object.entries(value)){const p=position as {main:number;window:number};if(valid(p))scoped[name]=p;}}catch{/* Start with an empty position map. */}positions.current.set(key,scoped)}
    const map=scoped, element=main.current;
    let interacted=false,active=true,dirty=false,timer:ReturnType<typeof setTimeout>|undefined;
    const apply=(saved?:{main:number;window:number})=>{
      const top=saved?.main??0;
      if(element&&element.scrollTop!==top)element.scrollTop=top;
      if(!paneOnly&&window.scrollY!==(saved?.window??0))window.scrollTo({top:saved?.window??0,behavior:'auto'});
    };
    const previous=map[route];apply(previous);
    const flush=()=>{
      clearTimeout(timer);
      if(!dirty)return;
      dirty=false;
      try{localStorage.setItem(key,JSON.stringify(map));}catch{/* Keep this visit's position in memory. */}
      void writeWorkspaceRecord(key,'uiScroll',route,map[route]);
    };
    const capture=()=>{
      interacted=true;
      const position={main:element?.scrollTop||0,window:paneOnly?(map[route]?.window??0):window.scrollY||0};
      const saved=map[route];if(saved?.main===position.main&&saved?.window===position.window)return;
      map[route]=position;dirty=true;clearTimeout(timer);timer=setTimeout(flush,120);
    };
    const save=()=>{capture();flush()};
    // Only migrate a durable-only position. Never reapply the same route's older
    // position just because the IndexedDB read arrived a frame later.
    if(!previous)void readWorkspaceRecord<{main:number;window:number}>(key,'uiScroll',route).then(saved=>{if(!active||interacted||!valid(saved))return;map[route]=saved;apply(saved);}).catch(()=>{});
    element?.addEventListener('scroll',capture,{passive:true});
    element?.addEventListener('click',save,true);
    if(!paneOnly)window.addEventListener('scroll',capture,{passive:true});
    window.addEventListener('pagehide',save);document.addEventListener('visibilitychange',save);
    return()=>{active=false;save();element?.removeEventListener('scroll',capture);element?.removeEventListener('click',save,true);if(!paneOnly)window.removeEventListener('scroll',capture);window.removeEventListener('pagehide',save);document.removeEventListener('visibilitychange',save);};
  },[key,route,paneOnly]);
  return main;
}
export interface LectureMemory { courseId: string; selected: Recording | null; subQuery: string; section: string; positionMs: number; selectedLines: number[]; subtitleScope: 'all' | 'selected' | 'none'; hasPlayed: boolean }
export const defaultLecture: LectureMemory = { courseId: '', selected: null, subQuery: '', section: 'subtitles', positionMs: 0, selectedLines: [], subtitleScope: 'all', hasPlayed: false };
export function decodeLecture(raw: unknown): LectureMemory {
  const value = raw as Partial<LectureMemory> | null;
  if (!value || typeof value.courseId !== 'string') return { ...defaultLecture };
  const selected = value.selected;
  const valid = selected && typeof selected.id === 'string' && typeof selected.title === 'string' && selected.courseId === value.courseId && ['canvas','videoSpace','legacy'].includes(selected.source) && Number.isFinite(selected.materialsId);
  return { courseId: value.courseId, selected: valid ? { id: selected.id, title: selected.title, courseId: selected.courseId, source: selected.source, materialsId: selected.materialsId, raw: {} } : null,
    subQuery: typeof value.subQuery === 'string' ? value.subQuery : '', section: value.section === 'slides' || value.section==='notes' ? value.section : 'subtitles',
    positionMs: Number.isFinite(value.positionMs) ? Math.max(0, value.positionMs!) : 0,
    selectedLines: Array.isArray(value.selectedLines) ? value.selectedLines.filter(i => Number.isInteger(i) && i >= 0) : [],
    subtitleScope: value.subtitleScope === 'selected' || value.subtitleScope === 'none' ? value.subtitleScope : 'all', hasPlayed: value.hasPlayed === true };
}
