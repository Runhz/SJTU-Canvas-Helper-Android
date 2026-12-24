import {useLayoutEffect,useState,useSyncExternalStore} from 'react';
import {invoke} from '@tauri-apps/api/core';
import {CloudUpload,KeyRound,LoaderCircle,RefreshCw,ShieldCheck} from 'lucide-react';
import {Modal} from './Modal';
import {captureCardOrigin} from './cardTransition';
import {native,NATIVE,type AccountConfig} from './runtime';
import {listConversations} from './chatHistory';
import {accountScope} from './pageMemory';
import {listNotes} from './studyLibrary';
import {commitStrictWorkspaceRows,readStrictWorkspaceRows,type StrictWorkspacePatch} from './workspaceStore';
import {strictKinds} from './androidStudySyncRecords';
import {notifyStudyPreferences,studyPreferenceKind,studyPreferencesChanged,type StudyPreferencesChange} from './androidStudyPreferences';
import {makeStudySyncCode} from './androidStudySyncCrypto';
import {resetStudySyncCloud,syncAndroidStudy,type AndroidStudySyncPort} from './androidStudySyncCore';

type SyncAccount=Pick<AccountConfig,'accountId'|'identityId'>;
export type SyncMode='unset'|'account'|'custom'|'disabled';
interface SavedSyncConfig{mode?:SyncMode;enabled?:boolean;code?:string}

let session:{accountId:string;identityId:string;scope:string;code:string;mode:SyncMode}|undefined;
let retainedCode='';
const empty={android:false,enabled:false,busy:false,error:false,message:'',mode:'unset' as SyncMode,skippedReasons:[] as {reason:string;count:number}[]};
let status=empty;
const listeners=new Set<()=>void>();
const subscribe=(listener:()=>void)=>{listeners.add(listener);return ()=>{listeners.delete(listener);};};
const snapshot=()=>status;
function update(change:Partial<typeof empty>){status={...status,...change};for(const listener of listeners)listener();}
function stop(nextMode:SyncMode='unset'){session=undefined;update({enabled:false,busy:false,error:false,message:'',mode:nextMode,skippedReasons:[]});}
function validCode(value:unknown):value is string{return typeof value==='string'&&/^AS1-[0-9a-f]{64}$/.test(value.trim());}

function notify(scope:string,patches:StrictWorkspacePatch[]){
  for(const p of patches)if(p.kind==='androidStudyConversationDeletion')window.dispatchEvent(new CustomEvent('canvas-conversation-deleted',{detail:{scope,id:p.id}}));
  if(patches.some(p=>p.kind==='studyNote'||p.kind==='androidStudyNoteDeletion'||p.kind==='conversation'||p.kind==='androidStudyConversationDeletion'))window.dispatchEvent(new Event('canvas-library-changed'));
  if(patches.some(p=>p.kind==='conversation'||p.kind==='androidStudyConversationDeletion'))window.dispatchEvent(new Event('canvas-chat-updated'));
  if(patches.some(p=>p.kind==='homeworkReview'||p.kind==='wrongAnswer'))window.dispatchEvent(new CustomEvent('canvas-homework-changed',{detail:scope}));
  if(patches.some(p=>p.kind==='wrongAnswer'))window.dispatchEvent(new Event('yansi-mistakes-updated'));
  for(const p of patches)if(p.kind==='examTask')window.dispatchEvent(new CustomEvent('canvas-exam-task-changed',{detail:{scope,courseId:p.id}}));
  if(patches.some(p=>p.kind===studyPreferenceKind))notifyStudyPreferences(scope,'sync');
}

function syncPort(account:SyncAccount,scope:string,active:()=>boolean):AndroidStudySyncPort{
  const args={accountId:account.accountId,identityId:account.identityId};
  return {
    active,
    pull:()=>invoke('android_study_sync',args),
    publish:(device,ciphertext)=>invoke('android_study_sync',{...args,device,ciphertext}),
    read:async()=>{await Promise.all([listNotes(scope),listConversations(scope)]);return readStrictWorkspaceRows(scope,strictKinds);},
    commit:(expected,patches)=>commitStrictWorkspaceRows(scope,strictKinds,expected,patches),
    imported:patches=>notify(scope,patches),
  };
}

async function syncNow(){
  const run=session;if(!run||status.busy)return;
  update({busy:true,error:false,message:'正在验证 Canvas 账号并同步…'});
  try{
    const result=await syncAndroidStudy(globalThis.crypto,run.scope,run.identityId,run.code,syncPort(run,run.scope,()=>session===run));
    const reasons=result.skippedReasons??[];
    const reasonText=reasons.slice(0,2).map(row=>`${row.reason}（${row.count}）`).join('；');
    if(session===run)update({busy:false,skippedReasons:reasons,message:`已同步${result.changed?`，本地更新 ${result.changed} 条`:''}${result.conflicts?`，保留 ${result.conflicts} 份冲突副本`:''}${result.skipped?`，${result.skipped} 条本地记录不在同步范围${reasonText?`（${reasonText}）`:''}`:''}。`});
  }catch(e){
    if(session===run)update({busy:false,error:true,message:e instanceof Error?e.message:typeof e==='string'?e:'暂时无法同步，请稍后重试'});
  }
}

/** Mount once at the App root. Restores saved sync preferences from Android Keystore or joins an active same-account sync. */
export function useAndroidStudySyncSession(account:SyncAccount|null){
  const accountId=account?.accountId,identityId=account?.identityId;
  useLayoutEffect(()=>{
    if(!NATIVE)return;
    let active=true;
    void native<{android?:number}>('deviceInfo').then(device=>{if(active)update({android:typeof device?.android==='number'&&device.android>0});}).catch(()=>{});
    return ()=>{active=false;};
  },[]);
  useLayoutEffect(()=>{
    if(!NATIVE||!accountId||!identityId)return;
    const scope=JSON.stringify([accountId,identityId]);
    retainedCode='';
    let active=true,timer:number|undefined;
    const startSession=(code:string,mode:SyncMode)=>{
      if(!active)return;
      retainedCode=code;
      session={accountId,identityId,scope,code,mode};
      update({enabled:true,mode,error:false});
      void syncNow();
    };
    const tick=()=>{if(document.visibilityState==='visible'&&session?.scope===scope)void syncNow();};
    const handleLocalChange=()=>{if(session?.scope!==scope)return;window.clearTimeout(timer);timer=window.setTimeout(()=>{if(session?.scope!==scope)return;if(status.busy)handleLocalChange();else tick();},4000);};
    const changed=()=>{if(!status.busy)handleLocalChange();};
    const preferenceChanged=(event:Event)=>{const detail=(event as CustomEvent<StudyPreferencesChange>).detail;if(detail?.scope===scope&&detail.source==='local')handleLocalChange();};
    const loggedOut=(event:Event)=>{if((event as CustomEvent<{scope:string}>).detail?.scope===scope&&session?.scope===scope)stop();};
    const interval=window.setInterval(tick,5*60*1000);
    const recordEvents=['canvas-library-changed','canvas-conversation-saved','canvas-chat-updated','canvas-homework-changed','canvas-exam-task-changed'];
    for(const event of recordEvents)window.addEventListener(event,changed);
    window.addEventListener(studyPreferencesChanged,preferenceChanged);
    window.addEventListener('canvas-account-logout',loggedOut);
    window.addEventListener('online',tick);
    document.addEventListener('visibilitychange',tick);

    void (async()=>{
      try{
        const saved=await native<SavedSyncConfig|null>('loadSyncConfig',{accountId,identityId});
        if(!active)return;
        if(saved&&validCode(saved.code))retainedCode=saved.code.trim();
        if(saved?.enabled&&validCode(saved.code)){
          startSession(saved.code.trim(),saved.mode==='custom'?'custom':'account');
          return;
        }
        if(saved?.mode==='disabled'){
          update({enabled:false,mode:'disabled'});
          return;
        }
        const cloudKey=await invoke<string|null>('android_study_sync_key',{accountId,identityId});
        if(!active)return;
        if(validCode(cloudKey)){
          const clean=cloudKey.trim();
          await native('saveSyncConfig',{accountId,identityId,mode:'account',enabled:true,code:clean}).catch(()=>{});
          startSession(clean,'account');
        }
      }catch{
        /* Offline startup or browser/desktop preview stays quiet; user can still inspect or retry sync in Settings. */
      }
    })();

    return ()=>{
      active=false;
      if(session?.scope===scope)stop();
      window.clearInterval(interval);window.clearTimeout(timer);
      for(const event of recordEvents)window.removeEventListener(event,changed);
      window.removeEventListener(studyPreferencesChanged,preferenceChanged);
      window.removeEventListener('canvas-account-logout',loggedOut);
      window.removeEventListener('online',tick);
      document.removeEventListener('visibilitychange',tick);
    };
  },[accountId,identityId]);
}

export default function AndroidStudySync({account}:{account:AccountConfig|null}){
  const current=useSyncExternalStore(subscribe,snapshot,snapshot);
  const [code,setCode]=useState(''),[show,setShow]=useState(false),[starting,setStarting]=useState(false),[generationError,setGenerationError]=useState('');
  const [panel,setPanel]=useState<'policy'|'custom'|null>(null);
  if(!current.android||!account?.identityId)return null;
  const scope=accountScope(account);
  const enabled=current.enabled&&session?.scope===scope;

  async function enableAccountSync(){
    if(!account?.identityId||starting)return;
    setStarting(true);setGenerationError('');
    try{
      const candidate=makeStudySyncCode(globalThis.crypto);
      const key=await invoke<string>('android_study_sync_key',{accountId:account.accountId,identityId:account.identityId,code:candidate});
      if(!validCode(key))throw Error('未能获取同账号同步密钥，请重试');
      const clean=key.trim();
      const previous=session?.code||retainedCode;
      if(previous&&previous!==clean)await resetStudySyncCloud(globalThis.crypto,scope,account.identityId,clean,syncPort(account,scope,()=>true));
      await native('saveSyncConfig',{accountId:account.accountId,identityId:account.identityId,mode:'account',enabled:true,code:clean});
      retainedCode=clean;
      session={accountId:account.accountId,identityId:account.identityId,scope,code:clean,mode:'account'};
      update({enabled:true,mode:'account',error:false});
      void syncNow();
    }catch(e){
      setGenerationError(e instanceof Error?e.message:typeof e==='string'?e:'开启同账号自动同步失败，请稍后重试');
    }finally{
      setStarting(false);
    }
  }

  async function disableSync(){
    if(!account?.identityId){stop('disabled');return;}
    setGenerationError('');
    const keep=session?.code||retainedCode;
    await native('saveSyncConfig',{accountId:account.accountId,identityId:account.identityId,mode:'disabled',enabled:false,code:validCode(keep)?keep:''}).catch(()=>{});
    retainedCode=validCode(keep)?keep:'';
    stop('disabled');
  }

  async function enableCustomCode(){
    if(!account?.identityId||!validCode(code)||starting)return;
    const clean=code.trim();
    setStarting(true);setGenerationError('');
    try{
      const previous=session?.code||retainedCode;
      if(previous&&previous!==clean)await resetStudySyncCloud(globalThis.crypto,scope,account.identityId,clean,syncPort(account,scope,()=>true));
      await native('saveSyncConfig',{accountId:account.accountId,identityId:account.identityId,mode:'custom',enabled:true,code:clean});
      retainedCode=clean;
      session={accountId:account.accountId,identityId:account.identityId,scope,code:clean,mode:'custom'};
      setCode('');setShow(false);setPanel(null);
      update({enabled:true,mode:'custom',error:false});
      void syncNow();
    }catch(e){
      setGenerationError(e instanceof Error?e.message:typeof e==='string'?e:'保存同步码失败，请稍后重试');
    }finally{
      setStarting(false);
    }
  }

  async function resetBaseline(){
    const activeCode=session?.scope===scope?session.code:retainedCode;
    if(!account?.identityId||!validCode(activeCode)||starting)return;
    setStarting(true);setGenerationError('');
    try{
      const result=await resetStudySyncCloud(globalThis.crypto,scope,account.identityId,activeCode,syncPort(account,scope,()=>true));
      if(session?.scope===scope)void syncNow();
      else update({error:false,skippedReasons:[],message:`已清除 ${result.cleared} 个旧同步槽并重置本机同步基线；本机学习记录仍保留。`});
    }catch(e){
      setGenerationError(e instanceof Error?e.message:typeof e==='string'?e:'重置同步基线失败，请稍后重试');
    }finally{
      setStarting(false);
    }
  }

  return <section className="settings-group android-sync-panel" aria-label="Android 学习同步">
    <div className="notice"><CloudUpload size={18} aria-hidden="true"/><div><strong>Android 多端学习同步</strong>
      <p>手机和平板登录同一交大 Canvas 账号，开启一次即可在启动及修改后自动加密同步笔记、对话、备考进度与偏好。</p>
    </div></div>
    <label className="toggle-row sync-primary-toggle">
      <span><strong>同账号自动同步</strong><small>{enabled?(current.mode==='custom'?'已启用 · 使用自定义端到端同步码（重启后保持）':'已启用 · 同一 Canvas 账号设备自动接入同步'):'未开启 · 仅需开启一次，重启后无需重新配置'}</small></span>
      <input type="checkbox" role="switch" aria-label="同账号自动同步" checked={enabled} disabled={starting} onChange={e=>{if(e.target.checked)void enableAccountSync();else void disableSync();}}/>
      <i className="toggle"/>
    </label>
    <div className="sync-status-actions" style={{minHeight:40,visibility:enabled||starting?'visible':'hidden',marginBottom:enabled||starting?undefined:0}}>
      <button type="button" className="button secondary" disabled={starting||current.busy} onClick={()=>void syncNow()}>
        {starting||current.busy?<LoaderCircle size={15} className="spin"/>:<RefreshCw size={15}/>}
        {starting?'正在接入…':current.busy?'正在同步…':'立即同步'}
      </button>
    </div>
    <div className="sync-compact-actions">
      <button type="button" className="sync-pill-btn" onClick={e=>{captureCardOrigin(e.currentTarget);setPanel('policy');}}>
        <ShieldCheck size={14} aria-hidden="true"/>
        <span>同步范围与安全说明</span>
      </button>
      <button type="button" className="sync-pill-btn" onClick={e=>{captureCardOrigin(e.currentTarget);setPanel('custom');}}>
        <KeyRound size={14} aria-hidden="true"/>
        <span>自定义端到端同步码</span>
      </button>
      {validCode(session?.code||retainedCode)&&<button type="button" className="sync-pill-btn" disabled={starting||current.busy} onClick={()=>void resetBaseline()}>
        <RefreshCw size={14} aria-hidden="true"/>
        <span>重置同步基线（保留本机记录）</span>
      </button>}
    </div>
    <div className="sync-message-slot" style={{minHeight:28,margin:'4px 0'}}>
      {(current.message||generationError)&&<p className="notice" role={current.error||generationError?'alert':'status'} style={{margin:0}}>{generationError||current.message}</p>}
    </div>
    {panel==='policy'&&<Modal title="同步范围与安全说明" onClose={()=>setPanel(null)}>
      <div className="sync-policy-modal">
        <p className="paragraph">同步内容包括文字笔记（含科目记忆）、普通文字对话、备考题目与批阅反馈、复习计划及进度、作业检查与错题，以及学期选择、课程置顶/隐藏、作业忽略/隐藏；不包括附资料的对话、课件、答题图片及识读内容、草稿、系统权限或账号凭据。</p>
        <p className="paragraph">本机凭据经 Android Keystore 硬件加密保存；云端密文采用 AES-GCM 加密存储于你自己的 Canvas 账号空间。关闭开关仅停止后续同步，不删除已有学习记录。</p>
      </div>
    </Modal>}
    {panel==='custom'&&<Modal title="自定义端到端同步码" onClose={()=>setPanel(null)}>
      <div className="android-sync-form">
        <p className="paragraph">如果你希望同步密钥完全不经过 Canvas 账号空间，可在各台安卓设备手动输入并保存同一个 `AS1-` 同步码（保存后重启同样有效）。</p>
        <p className="paragraph">更换同步码会先清空旧同步码对应的云端密文槽，并保留本机学习记录；随后用新同步码重新建立同步基线。</p>
        <label className="sync-code-field"><span>自定义同步码</span><input type={show?'text':'password'} autoComplete="off" spellCheck={false} autoCapitalize="none" value={code} maxLength={68} placeholder="AS1-..." onChange={e=>setCode(e.target.value)}/></label>
        <div className="button-row sync-code-actions"><button type="button" className="button secondary" aria-pressed={show} onClick={()=>setShow(!show)}>{show?'隐藏同步码':'显示同步码'}</button><button type="button" className="button secondary" onClick={()=>{try{setCode(makeStudySyncCode(globalThis.crypto));setShow(true);setGenerationError('');}catch{setGenerationError('无法生成同步码，请更新 Android 系统 WebView');}}}>生成新同步码</button></div>
        <button type="button" className="button primary full" disabled={starting||!validCode(code)} onClick={()=>void enableCustomCode()}>使用此同步码并记住</button>
      </div>
    </Modal>}
  </section>;
}
