export interface WorkspaceEnvelope<T=unknown>{version:1;scope:string;updatedAt:number;payload:T}

const DB_NAME='canvas-workspace-store';
const DB_VERSION=2;
const STORE='snapshots';
const RECORDS='records';
let database:Promise<IDBDatabase>|undefined;
let writes:Promise<void>=Promise.resolve();

export interface WorkspaceChange{scope:string;kind:string;id:string;source?:'local'|'remote'}
type ChangeListener=(change:WorkspaceChange)=>void;
const changeListeners=new Set<ChangeListener>();
const changeChannelName='canvas-workspace-changes-v1';
const changePingPrefix='canvas-workspace-change-v1:';
const tabId=`${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
let changeSequence=0;
let changeChannel:BroadcastChannel|undefined;
function dispatchChange(change:WorkspaceChange){
  for(const listener of [...changeListeners]){try{listener(change)}catch{/* A closed view must not block persistence. */}}
  if(typeof window!=='undefined')try{window.dispatchEvent(new CustomEvent('workspace-record-changed',{detail:change}));}catch{/* CustomEvent can be unavailable in older runtimes. */}
}
function publishChange(change:WorkspaceChange){
  dispatchChange({...change,source:'local'});
  if(changeChannel){try{changeChannel.postMessage(change)}catch{/* Fall back to the storage ping below. */}}
  const key=`${changePingPrefix}${tabId}:${++changeSequence}`;
  localWrite(key,JSON.stringify(change));
  if(typeof setTimeout==='function')setTimeout(()=>localRemove(key),5000);
}
if(typeof window!=='undefined'){
  window.addEventListener('storage',event=>{
    if(!event.key?.startsWith(changePingPrefix)||!event.newValue)return;
    const change=parse<WorkspaceChange>(event.newValue);
    if(change&&typeof change.scope==='string'&&typeof change.kind==='string'&&typeof change.id==='string')dispatchChange({...change,source:'remote'});
  });
}
if(typeof window!=='undefined'&&typeof BroadcastChannel!=='undefined')try{
  changeChannel=new BroadcastChannel(changeChannelName);
  changeChannel.onmessage=event=>{
    const change=event.data as Partial<WorkspaceChange>|null;
    if(change&&typeof change.scope==='string'&&typeof change.kind==='string'&&typeof change.id==='string')dispatchChange({scope:change.scope,kind:change.kind,id:change.id,source:'remote'});
  };
}catch{changeChannel=undefined;}
export function subscribeWorkspaceChanges(listener:ChangeListener,filter?:{scope?:string;kind?:string}){
  const wrapped=(change:WorkspaceChange)=>{
    if(filter?.scope!==undefined&&change.scope!==filter.scope)return;
    if(filter?.kind!==undefined&&change.kind!==filter.kind)return;
    listener(change);
  };
  changeListeners.add(wrapped);
  return()=>{changeListeners.delete(wrapped);};
}

function fallbackKey(scope:string){return `canvas-workspace-v1:${scope}`}
function recordFallbackKey(scope:string,kind:string,id:string){return `canvas-workspace-record-v1:${recordKey(scope,kind,id)}`}
function hasIndexedDb(){return typeof indexedDB!=='undefined'}
function localRead(key:string){try{return typeof localStorage==='undefined'?null:localStorage.getItem(key)}catch{return null}}
function localWrite(key:string,value:string){try{if(typeof localStorage!=='undefined')localStorage.setItem(key,value)}catch{/* Storage quota or access failure. */}}
function localRemove(key:string){try{if(typeof localStorage!=='undefined')localStorage.removeItem(key)}catch{/* Storage may be unavailable. */}}
function open(){
  if(!hasIndexedDb())return Promise.reject<IDBDatabase>(Error('IndexedDB unavailable'));
  if(!database)database=new Promise<IDBDatabase>((resolve,reject)=>{
    const request=indexedDB.open(DB_NAME,DB_VERSION);
    request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains(STORE))request.result.createObjectStore(STORE,{keyPath:'scope'});if(!request.result.objectStoreNames.contains(RECORDS)){const store=request.result.createObjectStore(RECORDS,{keyPath:'key'});store.createIndex('scopeKind',['scope','kind']);}};
    request.onsuccess=()=>{request.result.onversionchange=()=>{request.result.close();database=undefined};resolve(request.result)};
    request.onerror=()=>reject(request.error);
    request.onblocked=()=>reject(Error('工作区数据正在被其他窗口使用，请关闭其他窗口后重试'));
  }).catch(error=>{database=undefined;throw error});
  return database;
}
function parse<T>(value:string|null):T|undefined{if(!value)return undefined;try{return JSON.parse(value) as T}catch{return undefined}}
function equalValue(left:unknown,right:unknown){return JSON.stringify(left)===JSON.stringify(right)}

export async function readWorkspaceSnapshot<T>(scope:string,legacyKey?:string):Promise<T|undefined>{
  // A screen may reopen before its last queued write has reached IndexedDB.
  await writes.catch(()=>{});
  let stored:WorkspaceEnvelope<T>|undefined;
  if(hasIndexedDb()){
    try{
      const db=await open();
      stored=await new Promise<WorkspaceEnvelope<T>|undefined>((resolve,reject)=>{const request=db.transaction(STORE).objectStore(STORE).get(scope);request.onsuccess=()=>resolve(request.result as WorkspaceEnvelope<T>|undefined);request.onerror=()=>reject(request.error)});
    }catch{/* Fall through to the local fallback. */}
  }
  const fallback=parse<WorkspaceEnvelope<T>>(localRead(fallbackKey(scope)));
  const valid=(row:WorkspaceEnvelope<T>|undefined)=>row?.version===1&&row.scope===scope&&Number.isFinite(row.updatedAt);
  if(valid(fallback)&&(!valid(stored)||fallback!.updatedAt>stored!.updatedAt))return fallback!.payload;
  if(valid(stored))return stored!.payload;
  if(valid(fallback))return fallback!.payload;
  // The caller writes after hydration; migrating here could overwrite a concurrent update.
  return parse<T>(legacyKey?localRead(legacyKey):null);
}

export function writeWorkspaceSnapshot<T>(scope:string,payload:T):Promise<void>{
  const row:WorkspaceEnvelope<T>={version:1,scope,updatedAt:Date.now(),payload};
  writes=writes.catch(()=>{}).then(async()=>{
    if(hasIndexedDb()){
      try{const db=await open();await new Promise<void>((resolve,reject)=>{const tx=db.transaction(STORE,'readwrite');tx.objectStore(STORE).put(row);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)});localRemove(fallbackKey(scope));return}catch{/* Use the local fallback below. */}
    }
    localWrite(fallbackKey(scope),JSON.stringify(row));
  });
  return writes;
}

export function deleteWorkspaceSnapshot(scope:string):Promise<void>{
  writes=writes.catch(()=>{}).then(async()=>{
    if(hasIndexedDb())try{const db=await open();await new Promise<void>((resolve,reject)=>{const tx=db.transaction(STORE,'readwrite');tx.objectStore(STORE).delete(scope);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)})}catch{/* Continue with local cleanup. */}
    localRemove(fallbackKey(scope));
  });
  return writes;
}

interface WorkspaceRecord<T=unknown>{key:string;scope:string;kind:string;id:string;updatedAt:number;value:T}
function recordKey(scope:string,kind:string,id:string){return JSON.stringify([scope,kind,id])}
export interface WorkspaceRecordValue<T=unknown>{id:string;updatedAt:number;value:T}
export async function readWorkspaceRecord<T>(scope:string,kind:string,id:string):Promise<T|undefined>{
  await writes.catch(()=>{});
  let stored:WorkspaceRecord<T>|undefined;
  if(hasIndexedDb())try{const db=await open();stored=await new Promise<WorkspaceRecord<T>|undefined>((resolve,reject)=>{const request=db.transaction(RECORDS).objectStore(RECORDS).get(recordKey(scope,kind,id));request.onsuccess=()=>resolve(request.result as WorkspaceRecord<T>|undefined);request.onerror=()=>reject(request.error)})}catch{/* Use the local fallback. */}
  const fallback=parse<WorkspaceRecord<T>>(localRead(recordFallbackKey(scope,kind,id)));
  const valid=(row:WorkspaceRecord<T>|undefined)=>row?.scope===scope&&row.kind===kind&&row.id===id&&Number.isFinite(row.updatedAt);
  if(valid(fallback)&&(!valid(stored)||fallback!.updatedAt>stored!.updatedAt))return fallback!.value;
  if(valid(stored))return stored!.value;
  if(valid(fallback))return fallback!.value;
  return undefined;
}
const recordTimes=new Map<string,number>();
export function writeWorkspaceRecord<T>(scope:string,kind:string,id:string,value:T):Promise<void>{
  const key=recordKey(scope,kind,id),updatedAt=Math.max(Date.now(),(recordTimes.get(key)||0)+1);recordTimes.set(key,updatedAt);
  const row:WorkspaceRecord<T>={key,scope,kind,id,updatedAt,value};
  const task=writes.catch(()=>{}).then(async()=>{
    if(hasIndexedDb())try{const db=await open();await new Promise<void>((resolve,reject)=>{const tx=db.transaction(RECORDS,'readwrite');tx.objectStore(RECORDS).put(row);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)});localRemove(recordFallbackKey(scope,kind,id));return}catch{/* Use the local fallback. */}
    localWrite(recordFallbackKey(scope,kind,id),JSON.stringify(row));
  }).then(()=>publishChange({scope,kind,id}));
  writes=task;return task;
}

export function updateWorkspaceRecord<T>(scope:string,kind:string,id:string,update:(current:T|undefined)=>T|undefined):Promise<T|undefined>{
  const key=recordKey(scope,kind,id),fallbackKey=recordFallbackKey(scope,kind,id);
  let result:T|undefined,changed=false;
  const task=writes.catch(()=>{}).then(async()=>{
    let updaterError:unknown,updaterFailed=false;
    const apply=(current:T|undefined)=>{try{const next=update(current);result=next;return {next,ok:true as const};}catch(error){updaterError=error;updaterFailed=true;return {next:undefined,ok:false as const};}};
    if(hasIndexedDb()){
      const fallback=parse<WorkspaceRecord<T>>(localRead(fallbackKey));
      try{
        const db=await open();
        await new Promise<void>((resolve,reject)=>{
          const tx=db.transaction(RECORDS,'readwrite'),store=tx.objectStore(RECORDS),request=store.get(key);
          let abortWith:unknown;
          request.onsuccess=()=>{
            const stored=request.result as WorkspaceRecord<T>|undefined;
            const validFallback=fallback?.scope===scope&&fallback.kind===kind&&fallback.id===id&&Number.isFinite(fallback.updatedAt)?fallback:undefined;
            const currentRow=validFallback&&(!stored||validFallback.updatedAt>stored.updatedAt)?validFallback:stored;
            const applied=apply(currentRow?.value);
            if(!applied.ok){abortWith=updaterError;tx.abort();return;}
            if(applied.next===undefined){if(stored||validFallback){store.delete(key);changed=true;}}
            else if(!currentRow||!equalValue(currentRow.value,applied.next)){
              const updatedAt=Math.max(Date.now(),(currentRow?.updatedAt||0)+1,(recordTimes.get(key)||0)+1);
              recordTimes.set(key,updatedAt);
              store.put({key,scope,kind,id,updatedAt,value:applied.next});changed=true;
            }
          };
          tx.oncomplete=()=>resolve();
          tx.onerror=()=>reject(abortWith||tx.error);
          tx.onabort=()=>reject(abortWith||tx.error||Error('工作区记录更新未完成'));
        });
        localRemove(fallbackKey);
        return;
      }catch(error){
        if(updaterFailed)throw updaterError;
        /* IndexedDB is unavailable; keep the serialized local fallback below. */
      }
    }
    const fallback=parse<WorkspaceRecord<T>>(localRead(fallbackKey));
    const validFallback=fallback?.scope===scope&&fallback.kind===kind&&fallback.id===id&&Number.isFinite(fallback.updatedAt)?fallback:undefined;
    const applied=apply(validFallback?.value);
    if(!applied.ok)throw updaterError;
    if(applied.next===undefined){if(validFallback){localRemove(fallbackKey);changed=true;}}
    else if(!validFallback||!equalValue(validFallback.value,applied.next)){
      const updatedAt=Math.max(Date.now(),(validFallback?.updatedAt||0)+1,(recordTimes.get(key)||0)+1);
      recordTimes.set(key,updatedAt);
      localWrite(fallbackKey,JSON.stringify({key,scope,kind,id,updatedAt,value:applied.next}));changed=true;
    }
  });
  writes=task.then(()=>{if(changed)publishChange({scope,kind,id});});
  return writes.then(()=>result);
}

export async function listWorkspaceRecords<T>(scope:string,kind:string):Promise<WorkspaceRecordValue<T>[]> {
  await writes.catch(()=>{});
  const rows=new Map<string,WorkspaceRecord<T>>();
  if(hasIndexedDb())try{const db=await open();const stored=await new Promise<WorkspaceRecord<T>[]>((resolve,reject)=>{const request=db.transaction(RECORDS).objectStore(RECORDS).index('scopeKind').getAll(IDBKeyRange.only([scope,kind]));request.onsuccess=()=>resolve(request.result as WorkspaceRecord<T>[]);request.onerror=()=>reject(request.error)});for(const row of stored)rows.set(row.id,row);}catch{/* Merge local fallback records below. */}
  const prefix='canvas-workspace-record-v1:';
  if(typeof localStorage!=='undefined')for(let index=0;index<localStorage.length;index++){const key=localStorage.key(index);if(!key?.startsWith(prefix))continue;const row=parse<WorkspaceRecord<T>>(localRead(key));if(row?.scope!==scope||row.kind!==kind)continue;const old=rows.get(row.id);if(!old||row.updatedAt>old.updatedAt)rows.set(row.id,row)}
  return [...rows.values()].sort((a,b)=>b.updatedAt-a.updatedAt).map(row=>({id:row.id,updatedAt:row.updatedAt,value:row.value}));
}

export function deleteWorkspaceRecord(scope:string,kind:string,id:string):Promise<void>{
  const task=writes.catch(()=>{}).then(async()=>{
    if(hasIndexedDb())try{const db=await open();await new Promise<void>((resolve,reject)=>{const tx=db.transaction(RECORDS,'readwrite');tx.objectStore(RECORDS).delete(recordKey(scope,kind,id));tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)})}catch{/* Continue with local cleanup. */}
    localRemove(recordFallbackKey(scope,kind,id));
  }).then(()=>publishChange({scope,kind,id}));
  writes=task;return task;
}

export function deleteWorkspaceRecords(scope:string,kind:string):Promise<void>{
  const task=writes.catch(()=>{}).then(async()=>{
    if(hasIndexedDb())try{
      const db=await open();
      await new Promise<void>((resolve,reject)=>{
        const tx=db.transaction(RECORDS,'readwrite'),store=tx.objectStore(RECORDS);
        const request=store.index('scopeKind').openKeyCursor(IDBKeyRange.only([scope,kind]));
        request.onsuccess=()=>{const cursor=request.result;if(cursor){store.delete(cursor.primaryKey);cursor.continue()}};
        tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
      });
    }catch{/* Still remove local fallback copies. */}
    const prefix='canvas-workspace-record-v1:';
    if(typeof localStorage!=='undefined')for(let index=localStorage.length-1;index>=0;index--){
      const key=localStorage.key(index);if(!key?.startsWith(prefix))continue;
      const row=parse<WorkspaceRecord>(localRead(key));if(row?.scope===scope&&row.kind===kind)localRemove(key);
    }
  }).then(()=>publishChange({scope,kind,id:'*'}));
  writes=task;return task;
}

export interface StrictWorkspaceRow extends WorkspaceRecordValue {kind:string}
export interface StrictWorkspacePatch {kind:string;id:string;value?:unknown}

// Sync must not interpret a failed read as a deletion or publish before transaction completion.
function strictRows(db:IDBDatabase,mode:IDBTransactionMode,scope:string,kinds:readonly string[],edit?:(rows:StrictWorkspaceRow[],store:IDBObjectStore)=>void):Promise<StrictWorkspaceRow[]>{
  return new Promise((resolve,reject)=>{
    const tx=db.transaction(RECORDS,mode),store=tx.objectStore(RECORDS),index=store.index('scopeKind');
    const rows:StrictWorkspaceRow[]=[];
    let error:unknown,remaining=kinds.length;
    tx.oncomplete=()=>resolve(rows);
    tx.onabort=()=>reject(error||tx.error||Error('本地同步事务未完成'));
    for(const kind of kinds){
      const request=index.getAll(IDBKeyRange.only([scope,kind]));
      request.onsuccess=()=>{
        for(const row of request.result as WorkspaceRecord[])rows.push({kind,id:row.id,value:row.value,updatedAt:row.updatedAt});
        if(--remaining===0&&edit)try{edit(rows,store)}catch(e){error=e;tx.abort();}
      };
    }
  });
}
function rejectStrictFallback(scope:string,kinds:readonly string[]){
  const prefix='canvas-workspace-record-v1:';
  for(let i=0;i<localStorage.length;i++){
    const key=localStorage.key(i);
    if(!key?.startsWith(prefix))continue;
    const parts=parse<unknown[]>(key.slice(prefix.length));
    if(Array.isArray(parts)&&parts[0]===scope&&kinds.includes(String(parts[1])))throw Error('部分学习记录使用临时本地存储；云同步未继续，请先重新保存这些记录');
  }
}
export async function readStrictWorkspaceRows(scope:string,kinds:readonly string[]):Promise<StrictWorkspaceRow[]>{
  await writes.catch(()=>{});
  rejectStrictFallback(scope,kinds);
  return strictRows(await open(),'readonly',scope,kinds);
}
export function commitStrictWorkspaceRows(scope:string,kinds:readonly string[],expected:StrictWorkspaceRow[],patches:StrictWorkspacePatch[]):Promise<void>{
  const task=writes.catch(()=>{}).then(async()=>{
    rejectStrictFallback(scope,kinds);
    await strictRows(await open(),'readwrite',scope,kinds,(actual,store)=>{
      const key=(row:Pick<StrictWorkspaceRow,'id'|'kind'>)=>recordKey(scope,row.kind,row.id);
      const before=new Map(expected.map(row=>[key(row),row]));
      if(actual.length!==expected.length||actual.some(row=>{const old=before.get(key(row));return old?.updatedAt!==row.updatedAt||JSON.stringify(old.value)!==JSON.stringify(row.value)}))throw Error('本地学习记录有新改动，请重新同步');
      for(const patch of patches){
        const at=key(patch);
        if(patch.value===undefined){store.delete(at);continue;}
        const updatedAt=Math.max(Date.now(),(before.get(at)?.updatedAt||0)+1,(recordTimes.get(at)||0)+1);
        recordTimes.set(at,updatedAt);
        store.put({key:at,scope,kind:patch.kind,id:patch.id,updatedAt,value:patch.value});
      }
    });
  }).then(()=>{for(const patch of patches)publishChange({scope,kind:patch.kind,id:patch.id});});
  writes=task;
  return task;
}

export function deleteWorkspaceRecordsForScopePrefixes(prefixes:string[],kind:string):Promise<void>{
  if(!prefixes.length)return Promise.resolve();
  writes=writes.catch(()=>{}).then(async()=>{
    const matches=(scope:string)=>prefixes.some(prefix=>scope===prefix||scope.startsWith(prefix.endsWith(':')?prefix:prefix+':'));
    if(hasIndexedDb())try{
      const db=await open();
      await new Promise<void>((resolve,reject)=>{
        const tx=db.transaction(RECORDS,'readwrite'),store=tx.objectStore(RECORDS),request=store.openCursor();
        request.onsuccess=()=>{const cursor=request.result;if(!cursor)return;const row=cursor.value as WorkspaceRecord;if(row.kind===kind&&matches(row.scope))store.delete(cursor.primaryKey);cursor.continue()};
        tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
      });
    }catch{/* Local fallback cleanup still applies. */}
    const prefix='canvas-workspace-record-v1:';
    if(typeof localStorage!=='undefined')for(let index=localStorage.length-1;index>=0;index--){const key=localStorage.key(index);if(!key?.startsWith(prefix))continue;const row=parse<WorkspaceRecord>(localRead(key));if(row?.kind===kind&&matches(row.scope))localRemove(key)}
  });return writes;
}
