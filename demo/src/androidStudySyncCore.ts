import {maxDevices,maxSlot,maxTotal,openStudySyncCipher,randomId,validDevice} from './androidStudySyncCrypto';
import {deletionKind,importedStudyValue,isStudyKind,object,projectStudyValue,projectStudyValueDetailed,recordId,syncMeta,type StudyKind} from './androidStudySyncRecords';
import type {StrictWorkspacePatch,StrictWorkspaceRow} from './workspaceStore';
import {mergeExamResumes,type ExamResume} from './androidExamResume';
import {studyPreferenceKind} from './androidStudyPreferences';

type Payload=Record<string,unknown>;
interface Operation {kind:StudyKind;id:string;rev:string;parents:string[];value:Payload|null}
interface Visible {kind:StudyKind;id:string;root:string;parents:string[];value:Payload}
interface SyncState {version:1;device:string;own:Operation[];seen:string[];view:Visible[]}
export interface AndroidStudySyncPort {
  pull():Promise<unknown>;
  publish(device:string,ciphertext:string):Promise<void>;
  read():Promise<StrictWorkspaceRow[]>;
  commit(expected:StrictWorkspaceRow[],patches:StrictWorkspacePatch[]):Promise<void>;
  active():boolean;
  imported?(patches:StrictWorkspacePatch[]):void;
}
const maxOperations=300;
const key=(kind:string,id:string)=>JSON.stringify([kind,id]);
const equal=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
const validRev=(rev:unknown):rev is string=>typeof rev==='string'&&/^[0-9a-f]{32}\.[0-9a-f]{32}$/.test(rev);
const invalid=()=>Error('云同步记录的版本或格式不受支持，未改动本地数据');

function parseOperations(value:unknown,device:string):Operation[]{
  const data=object(value);
  if(data.version!==1||!Array.isArray(data.ops)||data.ops.length>maxOperations)throw invalid();
  return data.ops.map(raw=>{
    const {kind,id,rev,parents,value}=object(raw);
    if(!isStudyKind(kind)||!recordId(id)||!validRev(rev)||!rev.startsWith(device+'.')||!Array.isArray(parents)||parents.length>maxOperations||!parents.every(validRev)||new Set(parents).size!==parents.length)throw invalid();
    const clean=value===null?(kind===studyPreferenceKind?undefined:null):projectStudyValue(kind,value,id as string);
    if(clean===undefined||!equal(clean,value))throw invalid();
    return {kind,id:id as string,rev,parents,value:clean};
  });
}

function plan(crypto:Crypto,scope:string,rows:StrictWorkspaceRow[],remote:Map<string,Operation[]>){
  const rawState=rows.find(row=>row.kind===syncMeta&&row.id==='state')?.value;
  const state=rawState as SyncState|undefined;
  if(state&&(state.version!==1||!validDevice(state.device)||!Array.isArray(state.own)||!Array.isArray(state.seen)||!Array.isArray(state.view)))throw Error('本地同步记录不可读取，未发布');
  const device=state?.device??randomId(crypto);
  const cloudRevs=new Set([...remote.values()].flat().map(op=>op.rev));
  const referencedParents=new Set([...remote.values()].flat().flatMap(op=>op.parents));
  // Compaction replaces a device's old head with a descendant that names it as a parent.
  // Only unreferenced disappearances indicate a rollback or missing cloud slot.
  if(state?.seen.some(rev=>!rev.startsWith(device+'.')&&!cloudRevs.has(rev)&&!referencedParents.has(rev)))throw Error('Canvas 云端记录少于之前读取的版本，未覆盖本地或云端数据');
  const own=state?[...parseOperations({version:1,ops:state.own},device)]:[];
  const operations=new Map<string,Operation>();
  function insert(op:Operation){const previous=operations.get(op.rev);if(previous&&!equal(op,previous))throw invalid();operations.set(op.rev,op);}
  for(const list of remote.values())for(const op of list)insert(op);
  for(const op of own)insert(op);
  const ownRevs=new Set(own.map(op=>op.rev));
  for(const op of remote.get(device)??[])if(!ownRevs.has(op.rev))own.push(op);

  const actual=new Map(rows.filter(row=>isStudyKind(row.kind)).map(row=>[key(row.kind,row.id),row]));
  const before=new Map((state?.view??[]).map(row=>[key(row.kind,row.id),row]));
  const localRefs=new Map<string,unknown>();
  let skipped=0;
  const skippedReasons=new Map<string,number>();
  function edit(kind:StudyKind,id:string,parents:string[],value:Payload|null){
    const op={kind,id,rev:device+'.'+randomId(crypto),parents,value};
    own.push(op);insert(op);return op.rev;
  }
  for(const [k,row] of actual){
    const kind=row.kind as StudyKind;
    const projected=recordId(row.id)?projectStudyValueDetailed(kind,row.value,row.id):{reason:'记录标识无效'};
    const value=projected.value,old=before.get(k);
    if(!value){skipped++;const reason=projected.reason||'记录格式不受支持';skippedReasons.set(reason,(skippedReasons.get(reason)||0)+1);continue;}
    if(old&&equal(old.value,value)){for(const ref of old.parents)localRefs.set(ref,row.value);continue;}
    localRefs.set(edit(kind,old?.root??row.id,old?.parents??[],value),row.value);
  }
  for(const [k,old] of before)if(!actual.has(k)&&old.kind!==studyPreferenceKind)edit(old.kind,old.root,old.parents,null);

  const all=[...operations.values()];
  const superseded=new Set<string>();
  for(const op of all)for(const parent of op.parents){
    const previous=operations.get(parent);
    // History may be compacted on another device; a missing parent still provides a
    // valid causal marker, while any present parent must belong to the same record.
    if(!previous)continue;
    if(previous.kind!==op.kind||previous.id!==op.id||parent===op.rev)throw invalid();
    superseded.add(parent);
  }
  const compactOwn=own.filter(op=>!superseded.has(op.rev));
  if(compactOwn.length>maxOperations||operations.size>maxOperations*maxDevices)throw Error('学习同步修改记录已达安全上限，未发布；本地内容仍保留');
  const groups=new Map<string,Operation[]>();
  for(const op of all)if(op.value!==null&&!superseded.has(op.rev)){
    const k=key(op.kind,op.id),group=groups.get(k)??[];group.push(op);groups.set(k,group);
  }
  const view:Visible[]=[], patches:StrictWorkspacePatch[]=[];
  let conflicts=0;
  for(const group of groups.values()){
    group.sort((a,b)=>a.rev<b.rev?-1:1);
    const {kind,id:root}=group[0];
    if(kind===studyPreferenceKind){view.push({kind,root,id:root,parents:group.map(op=>op.rev),value:group[0].value!});continue;}
    if(kind==='examTask'){
      const history=new Map<string,unknown>();
      for(const op of group)for(const score of op.value!.history as Payload[])history.set(String(score.id),score);
      const resume=mergeExamResumes(group.flatMap(op=>Array.isArray(op.value?.resume)?op.value.resume as ExamResume[]:[]));
      if(resume.length>1)conflicts+=resume.length-1;
      view.push({kind,root,id:root,parents:group.map(op=>op.rev),value:{version:1,courseId:root,history:[...history.values()].sort((a,b)=>Number(object(b).at)-Number(object(a).at)||String(object(a).id).localeCompare(String(object(b).id))).slice(0,5),...(resume.length?{resume}:{})}});
      continue;
    }
    const versions=new Map<string,Operation[]>();
    for(const op of group){const k=JSON.stringify(op.value),copies=versions.get(k)??[];copies.push(op);versions.set(k,copies);}
    let i=0;
    for(const copies of versions.values()){
      const head=copies[0],id=i++===0?root:`sync-copy-${head.rev}`;
      if(i>1)conflicts++;
      view.push({kind,id,root,parents:copies.map(op=>op.rev),value:head.value!});
    }
  }
  const after=new Map<string,Visible>();
  for(const row of view){
    const k=key(row.kind,row.id),old=actual.get(k);
    if(after.has(k))throw invalid();
    after.set(k,row);
    const projected=projectStudyValue(row.kind,old?.value,row.id);
    if(!equal(projected,row.value)){
      if(old&&!projected&&deletionKind(row.kind))throw Error('本设备存在同名但不可同步的记录，未覆盖本地内容');
      const existing=row.parents.map(ref=>localRefs.get(ref)).find(value=>value!==undefined)??(row.kind==='examTask'?old?.value:undefined);
      patches.push({kind:row.kind,id:row.id,value:importedStudyValue(row.kind,row.value,scope,row.id,existing)});
    }
  }
  // A record removed from all live heads is a tombstone, not an instruction to delete an unrelated record.
  for(const [k,old] of before)if(!after.has(k)&&(!actual.has(k)||projectStudyValue(old.kind,actual.get(k)?.value,old.id))){
    if(actual.has(k))patches.push({kind:old.kind,id:old.id});
    const kind=deletionKind(old.kind);if(kind&&!rows.some(row=>row.kind===kind&&row.id===old.id))patches.push({kind,id:old.id,value:true});
  }
  // A freshly reinstalled or re-logged-in device can still have a legacy note mirror.
  for(const op of all){const kind=deletionKind(op.kind);if(kind&&op.value===null&&!after.has(key(op.kind,op.id))&&!actual.has(key(op.kind,op.id))&&!rows.some(row=>row.kind===kind&&row.id===op.id)&&!patches.some(row=>row.kind===kind&&row.id===op.id))patches.push({kind,id:op.id,value:true});}
  // Remember only cloud versions observed in a completed download, never an unacknowledged local publish.
  const saved:SyncState={version:1,device,own:compactOwn,seen:[...cloudRevs].filter(rev=>!rev.startsWith(device+'.')).sort(),view};
  const reasons=[...skippedReasons.entries()].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])).map(([reason,count])=>({reason,count}));
  return {saved,patches,conflicts,skipped,skippedReasons:reasons,upload:!equal(remote.get(device)??[],compactOwn)};
}

const inFlight=new Set<string>();
export async function syncAndroidStudy(crypto:Crypto,scope:string,identity:string,code:string,port:AndroidStudySyncPort){
  if(inFlight.has(scope))throw Error('该账号正在同步，请稍候');
  inFlight.add(scope);
  const active=()=>{if(!port.active())throw Error('账号已切换或同步已关闭，未继续发布');};
  try{
    active();
    const cipher=await openStudySyncCipher(crypto,identity,code);
    const slots=Object.entries(object(await port.pull()));
    if(slots.length>maxDevices)throw Error('Canvas 云同步设备数量超过安全上限');
    let total=0;
    const remote=new Map<string,Operation[]>();
    for(const [device,wrapped] of slots){
      if(!validDevice(device)||typeof wrapped!=='string'||wrapped.length>maxSlot)throw invalid();
      total+=wrapped.length+40;if(total>maxTotal-128)throw Error('Canvas 云同步数据超过安全大小限制');
      remote.set(device,parseOperations(await cipher.open(device,wrapped),device));
    }
    active();
    const rows=await port.read();
    const next=plan(crypto,scope,rows,remote);
    const {saved,patches,conflicts,skipped,skippedReasons,upload}=next;
    let ciphertext:string|undefined;
    if(upload){
      if(!remote.has(saved.device)&&remote.size>=maxDevices)throw Error('Canvas 云同步设备数已达上限，未发布');
      ciphertext=await cipher.seal(saved.device,{version:1,ops:saved.own});
      const old=slots.find(([device])=>device===saved.device)?.[1];
      if(total-(typeof old==='string'?old.length:0)+ciphertext.length+40>maxTotal-128)throw Error('Canvas 云同步数据超过安全大小限制');
    }
    active();
    await port.commit(rows,[...patches,{kind:syncMeta,id:'state',value:saved}]);
    active();
    port.imported?.(patches);
    if(ciphertext)try{await port.publish(saved.device,ciphertext);}catch(e){throw Error(`本地记录已保存，但未确认发布：${e instanceof Error?e.message:String(e)}`);}
    return {changed:patches.filter(patch=>isStudyKind(patch.kind)).length,conflicts,skipped,skippedReasons,published:!!ciphertext};
  }finally{inFlight.delete(scope);}
}

/** Rebuild the cloud baseline after changing codes or after an earlier failed sync. Local study records stay intact. */
export async function resetStudySyncCloud(crypto:Crypto,scope:string,identity:string,code:string,port:AndroidStudySyncPort){
  if(inFlight.has(scope))throw Error('该账号正在同步，请稍候');
  inFlight.add(scope);
  const active=()=>{if(!port.active())throw Error('账号已切换或同步已关闭，未继续重置');};
  try{
    active();
    const cipher=await openStudySyncCipher(crypto,identity,code);
    const slots=Object.entries(object(await port.pull()));
    if(slots.length>maxDevices)throw Error('Canvas 云同步设备数量超过安全上限');
    let total=0;
    for(const [device,wrapped] of slots){
      if(!validDevice(device)||typeof wrapped!=='string'||wrapped.length>maxSlot)throw invalid();
      total+=wrapped.length+40;if(total>maxTotal-128)throw Error('Canvas 云同步数据超过安全大小限制');
    }
    for(const [device] of slots){
      active();
      const empty=await cipher.seal(device,{version:1,ops:[]});
      await port.publish(device,empty);
    }
    active();
    const rows=await port.read();
    if(rows.some(row=>row.kind===syncMeta&&row.id==='state'))await port.commit(rows,[{kind:syncMeta,id:'state',value:undefined}]);
    port.imported?.([]);
    return {cleared:slots.length};
  }finally{inFlight.delete(scope);}
}
