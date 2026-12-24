import {createContext,useContext,useEffect,useRef,useState} from 'react';
import {AnimatePresence} from 'motion/react';
import * as m from 'motion/react-m';
import {Check,ChevronDown,RefreshCw,Settings2} from 'lucide-react';
import * as runtime from './runtime';
import {EffortControl} from './EffortControl';
import type {Effort} from './cloud/cloudApi';
import type {useLiveCanvas} from './useLiveCanvas';
export const MobileModelContext=createContext<ReturnType<typeof useLiveCanvas>|null>(null);
const levels=['auto','low','medium','high','xhigh'] as const;
type Level=typeof levels[number];
const effortChoices:Effort[]=['low','medium','high','xhigh'];
export function MobileModelPicker({configure}:{configure:()=>void}){
 const live=useContext(MobileModelContext), account=live?.account;
 const [models,setModels]=useState<string[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const [query,setQuery]=useState('');
 const [modelsOpen,setModelsOpen]=useState(false);
 const triggerRef=useRef<HTMLButtonElement>(null);
 const [draft,setDraft]=useState<Level|null>(null);
 const saveTimer=useRef<number|undefined>(undefined);
 const pendingEffort=useRef<{level:Level;accountId:string}|null>(null);
 const latest=useRef({live,account});
 const alive=useRef(true);
 latest.current={live,account};
 useEffect(()=>{
  setModels([]);
  setModelsOpen(false);
  setQuery('');
  setError('');
 },[account?.modelUrl,account?.modelKey]);
 useEffect(()=>{
  if(models.length<=6&&query)setQuery('');
 },[models.length,query]);
 useEffect(()=>{
  alive.current=true;
  return()=>{
   alive.current=false;
   window.clearTimeout(saveTimer.current);
   const pending=pendingEffort.current;
   pendingEffort.current=null;
   const current=latest.current;
   if(!pending||!current.live||!current.account||current.account.accountId!==pending.accountId)return;
   void current.live.model({...current.account,reasoningEffort:pending.level==='auto'?undefined:pending.level})
    .then(()=>window.dispatchEvent(new Event('mobile-model-changed'))).catch(()=>{});
  };
 },[]);
 if(!account||!live||!account.modelKey)return <button type="button" className="ms-config-link" onClick={configure}><Settings2 size={16}/>配置自定义模型服务</button>;
 const active=account.modelName;
 const items=[...new Set([active,...models])].filter(x=>x&&x.toLowerCase().includes(query.trim().toLowerCase()));
 const stored=levels.find(level=>level===account.reasoningEffort)||'auto';
 const selected:Level=draft??stored;
 async function run(fn:()=>Promise<void>){setBusy(true);setError('');try{await fn()}catch{setError('操作未完成，请检查模型服务和网络。')}finally{setBusy(false)}}
 const save=(patch:Partial<runtime.AccountConfig>)=>run(async()=>{await live!.model({...account!,...patch});window.dispatchEvent(new Event('mobile-model-changed'))});
  const loadModels=()=>run(async()=>{setModels(await runtime.modelList(account.modelUrl,account.modelKey))});
  async function commitPendingEffort(){
   const pending=pendingEffort.current;
   pendingEffort.current=null;
   window.clearTimeout(saveTimer.current);
   if(!pending)return;
   const current=latest.current;
   if(!current.live||!current.account||current.account.accountId!==pending.accountId){if(alive.current)setDraft(null);return;}
   if(alive.current){setBusy(true);setError('');}
   try{
    await current.live.model({...current.account,reasoningEffort:pending.level==='auto'?undefined:pending.level});
    window.dispatchEvent(new Event('mobile-model-changed'));
   }catch{
    if(alive.current)setError('操作未完成，请检查模型服务和网络。');
   }finally{
    if(alive.current){setDraft(null);setBusy(false);}
   }
  }
  const choose=(level:Level|Effort)=>{
   const next:Level=levels.find(value=>value===level)||'auto';
   pendingEffort.current={level:next,accountId:account.accountId};
   setDraft(next);
   window.clearTimeout(saveTimer.current);
   saveTimer.current=window.setTimeout(()=>{void commitPendingEffort()},260);
  };
  const switchModel=async(id:string)=>{
   if(active===id){
    setModelsOpen(false);
    setQuery('');
    triggerRef.current?.focus();
    return;
   }
   window.clearTimeout(saveTimer.current);
   pendingEffort.current=null;
   setDraft(null);
   let nextWindow:number|undefined;
   try{
     const currentWindow=account.contextWindowTokens;
     const key=(url:string,name:string)=>`yansi-model-window-v1:${url}:${name}`;
     if(currentWindow&&currentWindow>=1024)localStorage.setItem(key(account.modelUrl,account.modelName),String(currentWindow));
     const saved=localStorage.getItem(key(account.modelUrl,id));
     const remembered=saved?Number(saved):NaN;
     nextWindow=Number.isFinite(remembered)&&remembered>=1024?remembered:undefined;
   }catch{/* Storage unavailable */}
   setModelsOpen(false);
   setQuery('');
   await save({modelName:id,contextWindowTokens:nextWindow,reasoningEffort:undefined});
   window.requestAnimationFrame(()=>triggerRef.current?.focus());
  };
 const renderDrawer=()=>(
    <>
    <div className="ms-model-drawer-head">
     <span>切换模型</span>
     <button type="button" disabled={busy} aria-label="获取模型列表" onClick={()=>void loadModels()}><RefreshCw className={busy?'spin':''} size={13}/><span>刷新</span></button>
    </div>
    {models.length>6&&<input className="ms-model-search" aria-label="筛选模型" placeholder="搜索模型" value={query} onChange={e=>setQuery(e.target.value)}/>}
    <div className="ms-model-list">{items.map(id=><button key={id} type="button" aria-label={id} disabled={busy} aria-pressed={active===id} onClick={()=>void switchModel(id)}>
     <span className="ms-model-name">{id}</span>
     {active===id&&<Check aria-hidden="true" size={15}/>}
    </button>)}</div>
    <p className="ms-model-help">切换模型后，思考强度恢复默认。</p>
    </>
 );
 return <div className="ms-model-picker">
  <section className="ms-model-section">
   <button ref={triggerRef} type="button" className="ms-model-trigger" aria-label={`选择对话模型，当前 ${active}`} aria-expanded={modelsOpen} disabled={busy} onClick={()=>{
    const next=!modelsOpen;
    setModelsOpen(next);
    if(!next)setQuery('');
    if(next&&models.length===0)void loadModels();
   }}>
    <span className="ms-row-label">模型</span>
    <span className="ms-model-current">{active}</span>
    <ChevronDown aria-hidden="true" size={15}/>
   </button>
   {(import.meta.env.VITEST||!runtime.NATIVE)?(modelsOpen&&<div className="ms-model-drawer">{renderDrawer()}</div>):(
    <AnimatePresence initial={false}>
     {modelsOpen&&<m.div key="model-drawer" className="ms-model-drawer" initial={{opacity:0,height:0}} animate={{opacity:1,height:'auto'}} exit={{opacity:0,height:0}} transition={{duration:0.2,ease:[0.22,1,0.36,1]}} style={{overflow:'hidden'}}>{renderDrawer()}</m.div>}
    </AnimatePresence>
   )}
  </section>
  <section className="ms-effort-section">
   <EffortControl label="思考强度" levels={effortChoices} value={selected} disabled={busy} onChange={choose} variant="mobile"/>
  </section>
  {error&&<p className="ms-model-error" role="alert">{error}</p>}
 </div>
}
