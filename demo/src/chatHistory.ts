import type { ChatMessage } from './runtime';
import type { AgentTraceState } from './agent/types';
import type {StudyTurn,StudySymbol} from './studyAssist';
import {skillId} from './learningSkills';
import {deleteWorkspaceRecord,listWorkspaceRecords,readWorkspaceRecord,subscribeWorkspaceChanges,updateWorkspaceRecord,writeWorkspaceRecord} from './workspaceStore';
import {makeForkTitle} from './chatNaming';
import type {ChatModelSelection} from './chatModelRouting';
import { restoreChatActivity } from './chatActivity';
export interface AiPayload { mode: string; args: Record<string, unknown> }
export interface ConversationContextUsage {
  parts?:Record<string,number>;
  usedTokens: number;
  windowTokens: number;
  compressed: boolean;
  estimated?: boolean;
}
export interface ConversationContextSummary { text: string; upToMessageIndex: number; updatedAt: number }
export interface Conversation {
  id: string; scope: string; source: string; title: string; payload: AiPayload;
  messages: ChatMessage[]; draft: string; readMode: string; createdAt: number; updatedAt: number;
  interrupted: boolean;
  backgroundJobId?: string;
  handoff?: {id: string; status: 'queued'|'running'|'completed'|'failed'|'stopped'};
  ownerId?: string;
  forgeTaskIds?:string[];
  contextUsage?: ConversationContextUsage;
  contextSummary?: ConversationContextSummary;
  modelSelection?: ChatModelSelection;
  turns?:StudyTurn[];followUps?:string[];symbols?:StudySymbol[];pinned?:string;
}
type SourceManifestEntry={kind:'transcript'|'document'|'image';id:string;title:string;coverage?:string;pages?:number[];fromMs?:number;toMs?:number;positionMs?:number};
const prefix = 'canvas-chat-v1:';
const conversationOwners = new Map<string,string>();
export function setConversationOwner(scope:string,owner:string){
  if((conversationOwners.get(scope)||'')===owner)return;
  conversationOwners.set(scope,owner);
  window.dispatchEvent(new CustomEvent('canvas-conversation-owner-changed',{detail:{scope,owner}}));
  window.dispatchEvent(new Event('canvas-chat-updated'));
}
export function lastAssistantConversation(scope: string): string | null {
  try { return sessionStorage.getItem(`yansi-active-chat:${scope}`); } catch { return null; }
}
export function rememberAssistantConversation(scope: string, id?: string): void {
  try {
    if (id) sessionStorage.setItem(`yansi-active-chat:${scope}`, id);
    else sessionStorage.removeItem(`yansi-active-chat:${scope}`);
  } catch { /* Tab storage can be unavailable. */ }
}
let database: Promise<IDBDatabase> | undefined;
let writes: Promise<unknown> = Promise.resolve();
// Block stale views and delayed callbacks from recreating a deleted ID in this app session.
const deleted=new Set<string>();
const streaming=new Set<string>();
const deletionKey=(scope:string,id:string)=>JSON.stringify([scope,id]);
export const conversationDeleted=(scope:string,id:string)=>deleted.has(deletionKey(scope,id));
export const conversationStreaming=(scope:string,id:string)=>streaming.has(deletionKey(scope,id));
if(typeof window!=='undefined')subscribeWorkspaceChanges(change=>{
  if(change.kind==='conversation'||change.kind==='androidStudyConversationDeletion')window.dispatchEvent(new Event('canvas-chat-updated'));
});
function db() {
  if (!database) database = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('canvas-chat-history', 1);
    request.onupgradeneeded = () => { const store = request.result.createObjectStore('conversations', { keyPath: 'id' }); store.createIndex('scope', 'scope'); };
    request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('请关闭其他应用窗口后重试保存对话'));
  }).catch(error => { database = undefined; throw error; });
  return database;
}
export function sourceKey(payload: AiPayload) {
  const file = payload.args.file as { id?: number | string } | undefined;
  const fileKey = file?.id ?? (typeof payload.args.docId === 'string' ? payload.args.docId : typeof payload.args.fileId === 'string' || typeof payload.args.fileId === 'number' ? payload.args.fileId : typeof payload.args.fileName === 'string' ? payload.args.fileName : '');
  if (file?.id || payload.mode === 'file') {
    const entry = typeof payload.args.zipPath === 'string' ? `:${payload.args.zipPath}` : '';
    return `file:${fileKey}${entry}`;
  }
  return payload.mode === 'materials' ? `materials:${payload.args.resourceId || payload.args.title || ''}` : 'agent';
}

export function chatImages(args: Record<string, unknown>): string[] {
  const candidates = [args.screenshot, ...(Array.isArray(args.images) ? args.images.slice(0, 4) : [])];
  return Array.from(new Set(candidates.filter((image): image is string =>
    typeof image === 'string' && image.length <= 2_000_000 &&
    /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image),
  ))).slice(0, 4);
}
/** Store learning content and source IDs, never API keys, cookies or signed URLs. */
export function savedPayload(payload: AiPayload): AiPayload {
  const args: Record<string, unknown> = {};
  for (const name of ['text', 'title', 'resourceId', 'courseId', 'workspaceCourseName', 'positionLabel','docId','fileId','fileName','contextLabel','zipPath','slideText','lectureDocName','deckSectionId','deckGuideId']) if (typeof payload.args[name] === 'string') args[name] = payload.args[name];
  if(payload.args.deckBranch===true)args.deckBranch=true;
  if (Array.isArray(payload.args.visualPages)) args.visualPages = payload.args.visualPages.filter(p => Number.isInteger(p) && p > 0).slice(0, 4);
  if(payload.args.studyAssist===true)args.studyAssist=true;
  if(payload.args.agentPack==='general'||payload.args.agentPack==='campus-teaching')args.agentPack=payload.args.agentPack;
  if(payload.args.agentLoop===true)args.agentLoop=true;
  if(payload.args.cloudArchetype==='companion')args.cloudArchetype='companion';
  if(payload.mode==='materials'&&payload.args.courseLibrary===true&&args.courseId)args.courseLibrary=true;
  if(payload.args.learningSkill!==undefined)args.learningSkill=skillId(payload.args.learningSkill);
  if(['relevant','full'].includes(String(payload.args.readMode)))args.readMode=payload.args.readMode;
  if(['nearby','selected','none','full'].includes(String(payload.args.subtitleScope)))args.subtitleScope=payload.args.subtitleScope;
  const background=payload.args.lectureBackground as {resourceId?:unknown;title?:unknown;lines?:unknown[];truncated?:unknown}|undefined;
  if(background&&background.resourceId===args.resourceId&&Array.isArray(background.lines)&&args.subtitleScope!=='selected'&&args.subtitleScope!=='none'){
    const lines:{bg:number;ed?:number;res:string}[]=[];let size=0;
    for(const line of background.lines){const l=line as {bg?:unknown;ed?:unknown;res?:unknown}|null;if(!l||typeof l.bg!=='number'||!Number.isFinite(l.bg)||l.bg<0||typeof l.res!=='string')continue;if(lines.length>=15000||size+l.res.length>2_000_000)break;size+=l.res.length;lines.push({bg:l.bg,res:l.res,...(typeof l.ed==='number'&&Number.isFinite(l.ed)&&l.ed>=l.bg?{ed:l.ed}:{})});}
    args.lectureBackground={resourceId:args.resourceId,title:typeof background.title==='string'?background.title.slice(0,300):'',lines,truncated:background.truncated===true||lines.length<background.lines.length};
  }
  if(payload.args.excludePreviousImage===true)args.excludePreviousImage=true;
  const recording=payload.args.recording as Record<string,unknown>|undefined;if(recording&&typeof recording.id==='string'&&typeof recording.courseId==='string'&&['canvas','videoSpace','legacy'].includes(String(recording.source)))args.recording={id:recording.id,courseId:recording.courseId,source:recording.source,title:String(recording.title||''),materialsId:Number(recording.materialsId)||0,raw:{}};
  if(Number.isInteger(payload.args.page)&&Number(payload.args.page)>0)args.page=payload.args.page;
  if(Array.isArray(payload.args.subtitleLines))args.subtitleLines=payload.args.subtitleLines.filter(l=>l&&typeof l.res==='string'&&Number.isFinite(l.bg)).map(l=>({bg:l.bg,res:l.res,...(Number.isFinite(l.ed)&&l.ed>=l.bg?{ed:l.ed}:{})}));
  if (Number.isFinite(payload.args.positionMs)) args.positionMs = payload.args.positionMs;
  if (Array.isArray(payload.args.timePoints)) args.timePoints = payload.args.timePoints.filter(n => typeof n === 'number' && Number.isFinite(n) && n >= 0);
  if(Array.isArray(payload.args.documentPages))args.documentPages=payload.args.documentPages.filter(d=>d&&typeof d.id==='string'&&Array.isArray(d.pages)).slice(0,6).map(d=>({id:d.id,courseId:String(d.courseId||''),pages:d.pages.filter((p:unknown)=>Number.isInteger(p)&&Number(p)>0).slice(0,3)}));
  if(Array.isArray(payload.args.sourceManifest))args.sourceManifest=payload.args.sourceManifest.filter((entry:unknown):entry is SourceManifestEntry=>{const e=entry as Partial<SourceManifestEntry>|null;return !!e&&['transcript','document','image'].includes(String(e.kind))&&typeof e.id==='string'&&typeof e.title==='string'}).slice(0,12).map(e=>({kind:e.kind,id:e.id,title:e.title,...(typeof e.coverage==='string'?{coverage:e.coverage.slice(0,500)}:{}),...(Array.isArray(e.pages)?{pages:e.pages.filter(p=>Number.isInteger(p)&&p>0).slice(0,8)}:{}),...(Number.isFinite(e.fromMs)?{fromMs:e.fromMs}:{}),...(Number.isFinite(e.toMs)?{toMs:e.toMs}:{}),...(Number.isFinite(e.positionMs)?{positionMs:e.positionMs}: {})}));
  const images = chatImages(payload.args);
  if (images.length) args.screenshot = images[0];
  if (images.length > 1) args.images = images;
  if(typeof payload.args.attachmentId==='string')args.attachmentId=payload.args.attachmentId;
  else if(args.screenshot&&typeof payload.args.intentId==='string')args.attachmentId=payload.args.intentId;
  const file = payload.args.file as { id?: unknown;preparedId?:unknown;updatedAt?:unknown;size?:unknown } | undefined;
  const version=(file:{updatedAt?:unknown;size?:unknown})=>({...((typeof file.updatedAt==='string')?{updatedAt:file.updatedAt}:{}),...((typeof file.size==='number'&&Number.isFinite(file.size)&&file.size>=0)?{size:file.size}:{})});
  if (file && (typeof file.id === 'string' || typeof file.id === 'number')) args.file = { id: file.id,...(typeof file.preparedId==='string'?{preparedId:file.preparedId}:{}),...version(file) };
  if(Array.isArray(payload.args.localDocs))args.localDocs=payload.args.localDocs
    .filter(d=>typeof d?.id==='string'&&/^up_[a-f0-9]{10}$/.test(d.id)&&typeof d.name==='string')
    .slice(0,6).map(d=>({id:d.id,name:d.name.slice(0,300)}));
  if(Array.isArray(payload.args.files))args.files=payload.args.files.filter(file=>file&&typeof file==='object'&&(typeof file.id==='number'||typeof file.id==='string')).map(file=>({id:file.id,...(typeof file.name==='string'?{name:file.name}:{}),...(typeof file.courseId==='string'?{courseId:file.courseId}:{}),...(typeof file.preparedId==='string'?{preparedId:file.preparedId}:{}),...version(file)}));
  if(Array.isArray(payload.args.documents))args.documents=payload.args.documents.filter(d=>d&&typeof d.id==='string'&&typeof d.text==='string'&&typeof d.name==='string').slice(0,6).map(d=>({id:d.id,courseId:String(d.courseId||''),name:d.name.slice(0,300),...(typeof d.preparedId==='string'?{preparedId:d.preparedId}:{}),...(typeof d.version==='string'?{version:d.version}:{}),text:d.text.slice(0,2_000_000),coverage:String(d.coverage||'').slice(0,1000),...(Number.isInteger(d.pages)?{pages:d.pages}:{}),images:Array.isArray(d.images)?d.images.filter((i:{page:number;image:string})=>i&&Number.isInteger(i.page)&&i.page>0&&typeof i.image==='string'&&i.image.length<=2_000_000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(i.image)).slice(0,3).map((i:{page:number;image:string})=>({page:i.page,image:i.image})):[]}));
  return { mode: payload.mode, args };
}
/** Restore only the selected files, within the same account's conversation. Fresh entry metadata wins. */
export function reuseDocumentPayload(payload:AiPayload,...previous:AiPayload[]):AiPayload{
 const next=savedPayload(payload),args=next.args;
 const sameLecture=previous.map(savedPayload).find(p=>typeof args.resourceId==='string'&&p.args.resourceId===args.resourceId);
 if(sameLecture&&payload.args.retainLectureFiles===true&&!args.file&&!Array.isArray(args.files)&&Array.isArray(sameLecture.args.files))args.files=sameLecture.args.files;
 if(!args.lectureBackground&&sameLecture?.args.lectureBackground&&args.subtitleScope==='nearby')args.lectureBackground=sameLecture.args.lectureBackground;
 const refs=[...(args.file?[{...(args.file as Record<string,unknown>),courseId:args.courseId}]:[]),...(Array.isArray(args.files)?args.files:[])];
 const candidates=[next,...previous.map(savedPayload)].flatMap(p=>Array.isArray(p.args.documents)?p.args.documents:[]);
 const version=(ref:Record<string,unknown>)=>typeof ref.updatedAt==='string'&&ref.updatedAt?`file:${ref.id}:${ref.updatedAt}:${ref.size??''}`:undefined;
 const documents=refs.map(ref=>{
  const expected=version(ref);
  return candidates.find(d=>d.id===String(ref.id)&&d.courseId===String(ref.courseId||'')&&
   (expected?d.version===expected||d.preparedId===expected:typeof ref.preparedId!=='string'||ref.preparedId===d.preparedId));
 }).filter((d):d is NonNullable<typeof d>=>!!d);
 if(documents.length)args.documents=documents;else delete args.documents;
 // Keep opaque prepared-file references as well, so old turn anchors can reuse the downloaded source.
 const prepared=(file:Record<string,unknown>,courseId:unknown)=>{
  const doc=documents.find(d=>d.id===String(file.id)&&d.courseId===String(courseId||'')),next={...file},expected=version(file);
  if(!doc&&expected&&next.preparedId!==expected){delete next.preparedId;if(Array.isArray(args.documentPages))args.documentPages=args.documentPages.filter(p=>p.id!==String(file.id)||p.courseId!==String(courseId||''));}
  return{...next,...(doc?.preparedId?{preparedId:doc.preparedId}:{})};
 };
 if(args.file)args.file=prepared(args.file as Record<string,unknown>,args.courseId);
 if(Array.isArray(args.files))args.files=args.files.map(file=>prepared(file,file.courseId));
 return next;
}
/** Keep file bodies once per conversation, rather than copying megabytes into every turn. */
export function storedTurnPayload(payload:AiPayload):AiPayload{
 const next=savedPayload(payload),docs=Array.isArray(next.args.documents)?next.args.documents:[];
 if(docs.length)next.args.documentPages=docs.filter(d=>d.images?.length).map(d=>({id:d.id,courseId:d.courseId,pages:d.images.map((i:{page:number})=>i.page)}));
 if(next.args.file){const file=next.args.file as {id:unknown;preparedId?:string};const doc=docs.find(d=>d.id===String(file.id));if(doc?.preparedId)file.preparedId=doc.preparedId;}
 if(Array.isArray(next.args.files))next.args.files=next.args.files.map(file=>{const doc=docs.find(d=>d.id===String(file.id));return{...file,...(doc?.preparedId?{preparedId:doc.preparedId}:{})}});
 delete next.args.documents;delete next.args.lectureBackground;return next;
}
export function newConversation(scope: string, title: string, payload: AiPayload): Conversation {
  const now = Date.now();
  return { id: `conversation-${now}-${Math.random().toString(36).slice(2)}`, scope, source: sourceKey(payload), title, payload: savedPayload(payload), messages: [], draft: '', readMode: payload.args.readMode==='full'?'full':'relevant', createdAt: now, updatedAt: now, interrupted: false };
}

export async function forkConversation(row: Conversation, messageIndex: number): Promise<Conversation> {
  const messages = row.messages.slice(0, messageIndex + 1);
  if (!messages.length) throw Error('没有可用于分支的消息');
  const records = await listConversations(row.scope);
  const title = makeForkTitle(row.title, records.map(record => record.title));
  const forked: Conversation = {
    ...newConversation(row.scope, title, row.payload),
    source: row.source,
    modelSelection: row.modelSelection,
    messages,
    turns: row.turns?.filter(turn => turn.messageIndex <= messageIndex),
    readMode: row.readMode,
    ...(validContextSummary(row.contextSummary,messages.length)?{contextSummary:{...row.contextSummary}}:{}),
    ...(row.pinned && messages.some(message => message.content === row.pinned) ? { pinned: row.pinned } : {}),
  };
  await saveConversation(forked);
  return forked;
}
function valid(value: unknown, scope: string): value is Conversation {
  const row = value as Conversation | null;
  return !!row && row.scope === scope && typeof row.id === 'string' && typeof row.title === 'string' && typeof row.source === 'string' && typeof row.draft === 'string' && !!row.payload && ['agent','file','materials'].includes(row.payload.mode) && !!row.payload.args && typeof row.payload.args === 'object' && Array.isArray(row.messages) && row.messages.every(m => !!m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string') && Number.isFinite(row.updatedAt);
}
function validContextSummary(value:unknown,messageCount:number):value is ConversationContextSummary{
  const s=value as ConversationContextSummary|null;
  return !!s&&typeof s==='object'&&typeof s.text==='string'&&s.text.trim().length>0&&Number.isInteger(s.upToMessageIndex)&&s.upToMessageIndex>0&&s.upToMessageIndex<messageCount&&Number.isFinite(s.updatedAt);
}
function restoredConversation(row:Conversation):Conversation{
 const anchors=new Map<number,StudyTurn>();
 if(Array.isArray(row.turns))for(const turn of row.turns){
  if(!turn||typeof turn.id!=='string'||!Number.isInteger(turn.messageIndex)||turn.messageIndex<0||turn.messageIndex>row.messages.length||row.messages[turn.messageIndex]?.role==='assistant'||!turn.payload||!['agent','file','materials'].includes(turn.payload.mode)||!turn.payload.args||typeof turn.payload.args!=='object')continue;
  anchors.set(turn.messageIndex,{id:turn.id,messageIndex:turn.messageIndex,payload:storedTurnPayload(turn.payload),status:['open','understood','later'].includes(turn.status)?turn.status:'open',createdAt:Number.isFinite(turn.createdAt)?turn.createdAt:row.updatedAt});
 }
 return{...row,payload:savedPayload(row.payload),readMode:row.readMode==='full'?'full':'relevant',interrupted:row.interrupted===true,
  messages:row.messages.map(m=>({role:m.role,content:m.content,...chatMessageIdentity(m),...(Array.isArray(m.samples)?{samples:m.samples}:{}),...(typeof m.reasoning==='string'?{reasoning:m.reasoning.slice(0,64000)}:{}),...(typeof m.reasoningMs==='number'&&Number.isFinite(m.reasoningMs)&&m.reasoningMs>=0?{reasoningMs:m.reasoningMs}:{}),...(m.trace&&typeof m.trace==='object'?{trace:m.trace as AgentTraceState}:{}),...(Array.isArray(m.activity)?{activity:restoreChatActivity(m.activity,Math.min(m.reasoning?.length||0,64000))}:{})})),
  ...(row.turns!==undefined?{turns:[...anchors.values()].sort((a,b)=>a.messageIndex-b.messageIndex)}:{}),
  ...(row.followUps!==undefined?{followUps:Array.isArray(row.followUps)?row.followUps.filter(q=>typeof q==='string'):[]}:{}),
  ...(row.symbols!==undefined?{symbols:Array.isArray(row.symbols)?row.symbols.filter(s=>s&&typeof s.symbol==='string'&&typeof s.meaning==='string'&&typeof s.evidence==='string'):[]}:{}),pinned:typeof row.pinned==='string'?row.pinned:undefined,
  ...(validContextSummary(row.contextSummary,row.messages.length)?{contextSummary:row.contextSummary}:{contextSummary:undefined}),
 };
}

export function chatMessageIdentity(message: Record<string, unknown> | ChatMessage) {
  const ref = message.handoffRef as ChatMessage['handoffRef'] | undefined;
  return {
    ...(typeof message.id === 'string' ? { id: message.id.slice(0, 100) } : {}),
    ...(typeof message.createdAt === 'number' && Number.isFinite(message.createdAt) ? { createdAt: message.createdAt } : {}),
    ...(ref && /^handoff-[\w-]{1,80}$/.test(ref.id) && (ref.kind === 'proposal' || ref.kind === 'receipt') ? { handoffRef: ref } : {}),
  };
}
function enqueue(action: () => Promise<void>) { const result = writes.catch(() => {}).then(action); writes = result; return result; }
function shortHash(value:string){let hash=2166136261;for(let i=0;i<value.length;i++)hash=Math.imul(hash^value.charCodeAt(i),16777619);return (hash>>>0).toString(36)}
function conflictTitle(title:string){const clean=title.trim();return clean.endsWith('（冲突副本）')?clean:`${clean||'未命名对话'}（冲突副本）`}
function messageIdentity(message:ChatMessage){return JSON.stringify([message.role,message.content,message.id||'',message.createdAt||0])}
function isMessagePrefix(short:ChatMessage[],long:ChatMessage[]){
  if(short.length>long.length)return false;
  return short.every((message,index)=>messageIdentity(message)===messageIdentity(long[index]));
}
function assistantExtension(short:ChatMessage[],long:ChatMessage[]){
  if(short.length!==long.length||!short.length)return false;
  if(!isMessagePrefix(short.slice(0,-1),long.slice(0,-1)))return false;
  const a=short[short.length-1],b=long[long.length-1];
  return a.role==='assistant'&&b.role==='assistant'&&(a.content.startsWith(b.content)||b.content.startsWith(a.content));
}
function mergeConversationFields(primary:Conversation,secondary:Conversation){
  const a=primary.contextSummary,b=secondary.contextSummary;
  const contextSummary=a&&b?(a.updatedAt>=b.updatedAt?a:b):(a||b);
  return {...primary,
    title:primary.title.trim()?primary.title:(secondary.title.trim()||primary.title),
    draft:primary.draft.trim()?primary.draft:(secondary.draft||''),
    updatedAt:Math.max(primary.updatedAt,secondary.updatedAt),
    ...(primary.followUps===undefined&&secondary.followUps!==undefined?{followUps:secondary.followUps}:{}),
    ...(primary.pinned===undefined&&secondary.pinned!==undefined?{pinned:secondary.pinned}:{}),
    ...(primary.contextUsage===undefined&&secondary.contextUsage!==undefined?{contextUsage:secondary.contextUsage}:{}),
    ...(contextSummary?{contextSummary}:{}),
    ...(primary.modelSelection===undefined&&secondary.modelSelection!==undefined?{modelSelection:secondary.modelSelection}:{}),
  };
}
export function mergeConversationRecords(current:Conversation|undefined,incoming:Conversation):{primary:Conversation;conflict?:Conversation}{
  if(!current)return {primary:incoming};
  if(isMessagePrefix(current.messages,incoming.messages)&&isMessagePrefix(incoming.messages,current.messages)){
    const incomingNewer=incoming.updatedAt>=current.updatedAt;
    const primary=incomingNewer?incoming:current,secondary=incomingNewer?current:incoming;
    return {primary:mergeConversationFields(primary,secondary)};
  }
  if(isMessagePrefix(incoming.messages,current.messages)){
    const kept={...current,title:current.title.trim()||incoming.title,draft:current.draft.trim()?current.draft:incoming.draft,updatedAt:Math.max(current.updatedAt,incoming.updatedAt)};
    return {primary:mergeConversationFields(kept,incoming)};
  }
  if(isMessagePrefix(current.messages,incoming.messages)){
    const next={...incoming,title:incoming.title.trim()||current.title,draft:incoming.draft.trim()?incoming.draft:current.draft,updatedAt:Math.max(incoming.updatedAt,current.updatedAt)};
    return {primary:mergeConversationFields(next,current)};
  }
  if(assistantExtension(current.messages,incoming.messages)){
    const currentLonger=current.messages[current.messages.length-1].content.length>=incoming.messages[incoming.messages.length-1].content.length;
    const winner=currentLonger?current:incoming,loser=currentLonger?incoming:current;
    const next={...winner,draft:winner.draft.trim()?winner.draft:loser.draft,title:winner.title.trim()||loser.title,updatedAt:Math.max(current.updatedAt,incoming.updatedAt)};
    return {primary:mergeConversationFields(next,loser)};
  }
  const incomingWins=incoming.updatedAt>current.updatedAt;
  const primary=incomingWins?incoming:current,loser=incomingWins?current:incoming;
  const signature=shortHash(JSON.stringify([loser.title,loser.draft,loser.messages,loser.updatedAt]));
  const conflict:Conversation={...loser,id:`${loser.id}-conflict-${signature}`,title:conflictTitle(loser.title)};
  return {primary,conflict};
}
export function saveConversation(value: Conversation, opts?: { streaming?: boolean; fromCloud?: boolean }) {
  if(conversationDeleted(value.scope,value.id))return Promise.resolve();
  // Capture now, rather than retaining an object that a streaming callback may replace.
  const copy = JSON.parse(JSON.stringify({ ...value, payload: savedPayload(value.payload),turns:value.turns?.map(t=>({id:t.id,messageIndex:t.messageIndex,payload:storedTurnPayload(t.payload),status:t.status,createdAt:t.createdAt})) })) as Conversation;
  return enqueue(async () => {
    if(conversationDeleted(copy.scope,copy.id)||await readWorkspaceRecord(copy.scope,'androidStudyConversationDeletion',copy.id)===true)return;
    const key=deletionKey(copy.scope,copy.id);
    if(opts?.fromCloud&&streaming.has(key))return;
    let conflict:Conversation|undefined;
    await updateWorkspaceRecord<Conversation>(copy.scope,'conversation',copy.id,current=>{
      const merged=mergeConversationRecords(current,copy);
      conflict=merged.conflict;
      return merged.primary;
    });
    if(conflict)await updateWorkspaceRecord<Conversation>(copy.scope,'conversation',conflict.id,current=>current??conflict);
    if(opts?.streaming)streaming.add(key);else streaming.delete(key);
    if(typeof window!=='undefined'){
      window.dispatchEvent(new CustomEvent('canvas-conversation-saved',{detail:{scope:copy.scope,id:copy.id,streaming:Boolean(opts?.streaming),fromCloud:Boolean(opts?.fromCloud)}}));
      window.dispatchEvent(new Event('canvas-chat-updated'));
    }
  });
}
export async function listConversations(scope: string) {
  await writes.catch(() => {});
  const [unified,tombstones]=await Promise.all([listWorkspaceRecords<Conversation>(scope,'conversation'),listWorkspaceRecords(scope,'androidStudyConversationDeletion')]);
  const removed=new Set(tombstones.map(row=>row.id));
  let values: unknown[]=[];
  if(typeof indexedDB!=='undefined')try{const database=await db();values=await new Promise<unknown[]>((resolve,reject)=>{const request=database.transaction('conversations').objectStore('conversations').index('scope').getAll(scope);request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)})}catch{/* Continue with records from the unified store and local migration keys. */}
  try{for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);if(key?.startsWith(prefix+scope+':'))try{values.push(JSON.parse(localStorage.getItem(key)!))}catch{/* Skip malformed legacy rows. */}}}catch{/* Storage access can be disabled by the browser. */}
  const merged=new Map<string,Conversation>();
  for(const value of values)if(valid(value,scope)){
    if(removed.has(value.id)){try{localStorage.removeItem(prefix+scope+':'+value.id)}catch{/* A tombstone still blocks migration. */}continue;}
    merged.set((value as Conversation).id,value as Conversation);
  }
  for(const row of unified){if(!valid(row.value,scope)||removed.has(row.id))continue;const old=merged.get(row.id);if(!old||row.updatedAt>=old.updatedAt)merged.set(row.id,row.value);}
  for(const value of values){if(!valid(value,scope)||removed.has(value.id))continue;const row=value as Conversation;if(!unified.some(item=>item.id===row.id))void writeWorkspaceRecord(scope,'conversation',row.id,row);}
  return [...merged.values()].filter(row=>!row.ownerId||row.ownerId===conversationOwners.get(scope))
    .map(restoredConversation).sort((a, b) => b.updatedAt - a.updatedAt);
}
export function deleteConversation(scope: string, id: string, fromCloud = false) {
  const key=deletionKey(scope,id);deleted.add(key);
  return enqueue(async () => {
    try{
      deleted.add(key);
      // Remove the legacy key before writing the durable tombstone. A storage failure must
      // leave the conversation editable instead of creating a false deleted state.
      if(typeof localStorage!=='undefined')localStorage.removeItem(prefix+scope+':'+id);
      await writeWorkspaceRecord(scope,'androidStudyConversationDeletion',id,true);
      if(typeof indexedDB!=='undefined')try{
        const database = await db();
        await new Promise<void>((resolve, reject) => { const tx = database.transaction('conversations', 'readwrite'), store = tx.objectStore('conversations'), request = store.get(id); request.onsuccess = () => { if (request.result?.scope === scope) store.delete(id); }; tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error); });
      }catch{/* The unified tombstone and local key cleanup are already durable. */}
      await deleteWorkspaceRecord(scope,'conversation',id);
    }catch(error){deleted.delete(key);await deleteWorkspaceRecord(scope,'androidStudyConversationDeletion',id).catch(()=>{});throw error;}
  }).then(()=>{streaming.delete(key);window.dispatchEvent(new CustomEvent('canvas-conversation-deleted',{detail:{scope,id,fromCloud}}));window.dispatchEvent(new Event('canvas-chat-updated'));});
}

export async function clearLegacyConversations(scope:string){
  await writes.catch(()=>{});
  if(typeof indexedDB!=='undefined'){const database=await db();await new Promise<void>((resolve,reject)=>{const tx=database.transaction('conversations','readwrite'),store=tx.objectStore('conversations'),request=store.index('scope').openCursor(IDBKeyRange.only(scope));request.onsuccess=()=>{const cursor=request.result;if(cursor){store.delete(cursor.primaryKey);cursor.continue()}};tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error)})}
  for(let index=localStorage.length-1;index>=0;index--){const key=localStorage.key(index);if(key?.startsWith(prefix+scope+':'))localStorage.removeItem(key)}
}
