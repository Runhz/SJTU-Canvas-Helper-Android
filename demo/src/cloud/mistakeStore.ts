import { useSyncExternalStore } from 'react';
import {
  cloudApi,
  type MistakeItem,
  type MistakeMastery,
  type MistakeSource,
  type MistakeSummary,
} from './cloudApi';
import { getCloudState, isCloudOnline, workspaceScope } from './cloudStore';
import { accountScope } from '../pageMemory';
import * as runtime from '../runtime';
import { listWorkspaceRecords, subscribeWorkspaceChanges, writeWorkspaceRecord, deleteWorkspaceRecord } from '../workspaceStore';

type MistakeRecord = MistakeItem & {
  homeworkRecord?: boolean;
  assignmentId?: string;
  reviewId?: string;
  submittedAt?: string;
  submittedAnswer?: string;
  correctAnswer?: string;
  rationale?: string;
  evidence?: unknown[];
  updatedAt?: number;
};

function localDemoKey() {
  const state=getCloudState();
  if(state.experienceMode==='demo'&&(state.authStatus?.account?.is_persistent||state.authStatus?.authenticated||state.canvasStatus?.connected)){
    return 'yansi-sample-review-v1:'+(state.authStatus?.account?.tenant_id||'linked');
  }
  return '';
}
function useRemoteMistakes(){return isCloudOnline()&&!localDemoKey();}


export const MISTAKE_TAG_PRESETS = ['概念混淆', '推导失误', '计算粗心', '代码边界'] as const;

export const JUDGE_SAMPLE_MISTAKES: Omit<MistakeItem, 'id' | 'review_count' | 'created_at' | 'last_reviewed_at' | 'next_review_at'>[] = [
  {
    course_id: 'net',
    course_name: '计算机网络',
    title: '最长前缀匹配与子网聚合判别失误',
    question: '路由器转发表包含 192.168.0.0/22 与 192.168.2.0/24 两条表项，目的地址 192.168.2.15 应如何转发？',
    my_mistake: '按表项出现顺序误选了前面的 /22 聚合前缀。',
    correct_analysis: 'IP 转发遵循最长前缀匹配（LPM）原则：192.168.2.15 同时命中 /22 与 /24，由于 /24 掩码长度更长，因此走 /24 出接口。',
    tags: ['概念混淆'],
    mastery: 'pending',
    source: 'seed',
  },
  {
    course_id: 'net',
    course_name: '计算机网络',
    title: 'TCP 慢启动阈值与拥塞避免阶段切换混淆',
    question: '当 TCP 检测到连续三个重复 ACK 触发快重传与快恢复（TCP Reno）时，ssthresh 与 cwnd 应如何更新？',
    my_mistake: '误将 cwnd 直接重置为 1 MSS（与超时重传相同）。',
    correct_analysis: '发生 3 个重复 ACK 时：ssthresh = cwnd / 2，cwnd 设为新的 ssthresh（或加 3 MSS），随后进入拥塞避免线性增长，而不像超时那样退回慢启动 1 MSS。',
    tags: ['推导失误'],
    mastery: 'mastered',
    source: 'seed',
  },
  {
    course_id: 'math',
    course_name: '概率论与数理统计',
    title: '独立性与不相关在非正态分布下的误用',
    question: '若随机变量 X 与 Y 的协方差 Cov(X, Y) = 0，能否直接推出 X 与 Y 相互独立？',
    my_mistake: '把二维正态分布的等价结论推广到了一般随机变量。',
    correct_analysis: '一般分布下 Cov(X, Y) = 0 仅说明“线性不相关”；仅当 (X, Y) 服从联合二维正态分布时，不相关才等价于独立。例如 X ~ U(-1, 1), Y = X^2 即不相关但强相关。',
    tags: ['推导失误'],
    mastery: 'pending',
    source: 'seed',
  },
  {
    course_id: 'math',
    course_name: '概率论与数理统计',
    title: '切比雪夫不等式单双侧边界转化系数漏乘',
    question: '已知随机变量 X 的期望 μ=10、方差 σ^2=4，利用切比雪夫不等式估计 P(X >= 16) 的上界时错在哪里？',
    my_mistake: '直接套用双侧形式 P(|X-μ| >= ε) <= σ^2/ε^2，但对称分布才适合除以 2。',
    correct_analysis: '若分布不保证对称，则只能放缩 P(X - μ >= 6) <= P(|X - μ| >= 6) <= 4/36 = 1/9；若已知关于均值对称才可取半为 1/18。',
    tags: ['计算粗心'],
    mastery: 'reviewing',
    source: 'seed',
  },
  {
    course_id: 'os',
    course_name: '操作系统',
    title: '多线程加锁顺序反转导致的互斥死锁与条件变量虚假唤醒',
    question: '两个线程分别按先 A 后 B 与先 B 后 A 获取互斥锁，且等待条件变量时使用 if(!ready) wait() 而非 while(!ready) wait()，存在什么隐患？',
    my_mistake: '只关注加锁是否配对解锁，忽略了锁序环路与条件变量唤醒后条件已改变的场景。',
    correct_analysis: '需规定全局统一加锁偏序（均先 A 后 B）消除循环等待；同时使用 while(!ready) 检查谓词，防止虚假唤醒或被其他线程抢占消费。',
    tags: ['代码边界'],
    mastery: 'pending',
    source: 'seed',
  },
  {
    course_id: 'os',
    course_name: '操作系统',
    title: '多级反馈队列（MLFQ）时间片用尽后的降级优先级误判',
    question: '交互式短任务在耗尽前及时主动让出 CPU 进行 I/O，为什么能维持较高队列优先级而不触发防饥饿 Boost？',
    my_mistake: '误以为只要运行过固定总次数就会被强制降入低优先级队列。',
    correct_analysis: 'MLFQ 规则规定：仅当进程完整用尽当前层分配的时间片 allotment 才降一级；I/O 密集型任务在时间片耗尽前阻塞放弃 CPU，会留在原高优先级队列。',
    tags: ['概念混淆'],
    mastery: 'reviewing',
    source: 'seed',
  },
  {
    course_id: 'ml',
    course_name: '机器学习',
    title: 'L2 正则化与学习率衰减在 AdamW 中的耦合误区',
    question: '为何在带适应性一二阶矩估计的优化器中，直接加 L2 损失项不等价于解耦权重衰减（Decoupled Weight Decay）？',
    my_mistake: '误以为 L2 惩罚梯度进 loss 与单独对参数做 θ ← (1 - λ)θ 效果相同。',
    correct_analysis: '传统 L2 会进入梯度并被二阶矩 sqrt(v_t) 缩放，梯度幅值大的参数反而受正则化更弱；AdamW 将权重衰减直接作用于参数更新步，保持各维度正则强度一致。',
    tags: ['代码边界'],
    mastery: 'reviewing',
    source: 'seed',
  },
  {
    course_id: 'ml',
    course_name: '机器学习',
    title: '交叉验证前全局标准化导致的数据泄漏（Data Leakage）',
    question: '在做 K 折交叉验证前先对整个数据集计算均值方差做 StandardScaler，为何会让验证集评估结果虚高？',
    my_mistake: '以为特征缩放只是线性变换，不涉及标签 y，因此不会造成泄漏。',
    correct_analysis: '全局均值和方差利用了验证折的样本分布信息。正确做法是将缩放器放入 Pipeline，在每个训练折内单独 fit，再 transform 对应的验证折。',
    tags: ['代码边界'],
    mastery: 'pending',
    source: 'seed',
  },
  {"course_id": "ctrl", "course_name": "自动控制原理", "title": "调节时间误判", "question": "第一次进入误差带就是调节时间吗？", "my_mistake": "曲线一进带就停止计时。", "correct_analysis": "检查后续是否一直留在误差带内。若记录结束时仍有越界，不能从这段数据确定调节时间。", "tags": ["概念混淆"], "mastery": "pending", "source": "seed"},
  {"course_id": "ctrl", "course_name": "自动控制原理", "title": "劳斯表的临界增益", "question": "s³+3s²+2s+K 在 K=6 时严格稳定吗？", "my_mistake": "把稳定区间端点也纳入取值。", "correct_analysis": "分解为 (s+3)(s²+2)，存在一对纯虚根，不满足严格稳定。", "tags": ["概念混淆"], "mastery": "pending", "source": "seed"},
];

interface MistakeStoreState {
  items: MistakeItem[];
  summary: MistakeSummary;
  loading: boolean;
  loadedOnce: boolean;
  error: string;
}

function computeSummary(items: MistakeItem[]): MistakeSummary {
  const byCourse: Record<string, { total: number; due: number }> = {};
  let pending = 0;
  let reviewing = 0;
  let mastered = 0;

  for (const item of items) {
    if (item.mastery === 'mastered') mastered += 1;
    else if (item.mastery === 'reviewing') reviewing += 1;
    else pending += 1;

    const bucket = byCourse[item.course_id] || { total: 0, due: 0 };
    bucket.total += 1;
    if (item.mastery !== 'mastered') bucket.due += 1;
    byCourse[item.course_id] = bucket;
  }

  return {
    total: items.length,
    pending,
    reviewing,
    mastered,
    by_course: byCourse,
  };
}

function mistakeKey(item: Pick<MistakeItem,'source'|'course_id'|'title'|'question'|'my_mistake'|'correct_analysis'|'tags'>) {
  if (!['ai_chat','agent'].includes(item.source) || !item.question.trim()) return null;
  return JSON.stringify([item.source,item.course_id,item.title.trim(),item.question.trim(),
    item.my_mistake.trim(),item.correct_analysis.trim(),[...(item.tags || [])].sort()]);
}

let cachedScope='';
let localWrites:Promise<void>=Promise.resolve();
function queueLocalWrite(action:()=>Promise<void>):Promise<void>{const task=localWrites.catch(()=>{}).then(action);localWrites=task;return task;}
function synchronousScope(){return runtime.NATIVE?(cachedScope||'native'):workspaceScope(getCloudState());}
async function resolveScope(){
  if(runtime.NATIVE){
    try{
      const saved=await runtime.savedSettings();
      const account=saved.accounts.find(row=>row.accountId===saved.currentId);
      if(account){cachedScope=accountScope(account);return cachedScope;}
    }catch{/* Fall back to the current web identity while the native bridge is unavailable. */}
  }
  cachedScope=workspaceScope(getCloudState());
  return cachedScope;
}
function legacyStorageKeys(){
  const keys=new Set<string>(['yansi-course-mistakes-v1']);
  const demo=localDemoKey();
  if(demo)keys.add(demo);
  try{if(typeof localStorage!=='undefined')for(let i=0;i<localStorage.length;i++){const key=localStorage.key(i);if(key?.startsWith('yansi-sample-review-v1:'))keys.add(key);}}catch{/* Storage may be unavailable. */}
  return [...keys];
}
function isCourseMistakeRecord(value:unknown){
  const v=value as Record<string,unknown>|null;
  return !!v&&typeof v.course_id==='string'&&(typeof v.my_mistake==='string'||typeof v.correct_analysis==='string');
}
function normalizeMistakeRecord(id:string,raw:unknown):MistakeRecord|undefined{
  if(!raw||typeof raw!=='object')return;
  const value=raw as Record<string,unknown>;
  const now=Math.floor(Date.now()/1000);
  if(isCourseMistakeRecord(value)){
    const courseId=String(value.course_id||'').trim();
    const title=String(value.title||'').trim();
    if(!courseId||!title)return;
    const mastery: MistakeMastery=value.mastery==='mastered'||value.mastery==='reviewing'?value.mastery:'pending';
    return {
      id,
      course_id:courseId,
      course_name:String(value.course_name||courseId),
      title:title.slice(0,300),
      question:String(value.question||title).slice(0,12000),
      my_mistake:String(value.my_mistake||'待补充错因').slice(0,6000),
      correct_analysis:String(value.correct_analysis||'待补充解析').slice(0,12000),
      tags:Array.isArray(value.tags)?value.tags.filter(tag=>typeof tag==='string').slice(0,12):['概念混淆'],
      mastery,
      review_count:Number.isFinite(Number(value.review_count))?Math.max(0,Number(value.review_count)):0,
      created_at:Number.isFinite(Number(value.created_at))?Number(value.created_at):now,
      last_reviewed_at:Number.isFinite(Number(value.last_reviewed_at))?Number(value.last_reviewed_at):null,
      next_review_at:Number.isFinite(Number(value.next_review_at))?Number(value.next_review_at):Number(value.created_at)||now,
      source:['manual','ai_chat','agent','seed'].includes(String(value.source))?value.source as MistakeSource:'manual',
      ...(Number.isFinite(Number(value.updatedAt))?{updatedAt:Number(value.updatedAt)}:{}),
    };
  }
  const assignmentId=typeof value.assignmentId==='string'?value.assignmentId:'';
  const question=typeof value.question==='string'?value.question.trim():'';
  if(!question&&!assignmentId&&!value.reviewId)return;
  const courseId=assignmentId.split(':')[0]||String(value.course_id||'general');
  const answer=typeof value.correctAnswer==='string'?value.correctAnswer.trim():'';
  const rationale=typeof value.rationale==='string'?value.rationale.trim():'';
  const updatedAt=Number.isFinite(Number(value.updatedAt))?Number(value.updatedAt):Date.now();
  const created=Math.floor(updatedAt/1000)||now;
  const mastery: MistakeMastery=value.mastery==='mastered'||value.mastery==='reviewing'?value.mastery:'pending';
  return {
    id,
    course_id:String(value.course_id||courseId),
    course_name:String(value.course_name||value.course_id||courseId),
    title:(typeof value.title==='string'&&value.title.trim()?value.title:question.slice(0,32)||'作业错题').slice(0,300),
    question:question||'待补充题目',
    my_mistake:String(value.submittedAnswer||'作业复查发现的错题').slice(0,6000),
    correct_analysis:[answer,rationale].filter(Boolean).join('\n\n').slice(0,12000)||'待补充解析',
    tags:Array.isArray(value.tags)?value.tags.filter(tag=>typeof tag==='string').slice(0,12):['作业错题'],
    mastery,
    review_count:Number.isFinite(Number(value.review_count))?Math.max(0,Number(value.review_count)):0,
    created_at:created,
    last_reviewed_at:Number.isFinite(Number(value.last_reviewed_at))?Number(value.last_reviewed_at):null,
    next_review_at:Number.isFinite(Number(value.next_review_at))?Number(value.next_review_at):created,
    source:'agent',
    homeworkRecord:true,
    updatedAt,
  };
}
function dedupeMistakes(items:MistakeRecord[]){
  const seen=new Map<string,MistakeRecord>(),out:MistakeRecord[]=[];
  for(const item of items){
    if(!item||(item.source==='seed'&&item.course_id==='theory'))continue;
    const key=mistakeKey(item),prev=key&&seen.get(key);
    if(prev){
      if((item.last_reviewed_at||0)>(prev.last_reviewed_at||0)||(!prev.last_reviewed_at&&prev.mastery==='pending'&&item.mastery!=='pending')){
        prev.mastery=item.mastery;prev.last_reviewed_at=item.last_reviewed_at;prev.next_review_at=item.next_review_at;
      }
      prev.review_count+=item.review_count||0;
      continue;
    }
    if(key)seen.set(key,item);
    out.push(item);
  }
  return out;
}
function legacyItemsSync():MistakeRecord[]{
  const values:MistakeRecord[]=[];
  for(const key of legacyStorageKeys()){
    try{
      const raw=JSON.parse(localStorage.getItem(key)||'[]');
      if(!Array.isArray(raw))continue;
      raw.forEach((item,index)=>{const normalized=normalizeMistakeRecord(String(item?.id||`legacy-${key}-${index}`),item);if(normalized)values.push(normalized);});
    }catch{/* Skip an unreadable legacy key without hiding the others. */}
  }
  return dedupeMistakes(values);
}
function recordForItem(item:MistakeRecord,existing?:Record<string,unknown>):Record<string,unknown>{
  const nowSec=Math.floor(Date.now()/1000),updatedAt=Number.isFinite(Number(item.updatedAt))?Number(item.updatedAt):Number(existing?.updatedAt)||Date.now();
  if(item.homeworkRecord&&existing){
    const next:Record<string,unknown>={...existing,mastery:item.mastery,review_count:item.review_count,last_reviewed_at:item.last_reviewed_at,next_review_at:item.next_review_at,updatedAt};
    return next;
  }
  const assignmentId=item.homeworkRecord?String(existing?.assignmentId||`${item.course_id}:course`):`${item.course_id}:course-${item.id}`;
  return {
    id:item.id,course_id:item.course_id,course_name:item.course_name,title:item.title,question:item.question,
    my_mistake:item.my_mistake,correct_analysis:item.correct_analysis,tags:item.tags,mastery:item.mastery,
    review_count:item.review_count,created_at:item.created_at,last_reviewed_at:item.last_reviewed_at,next_review_at:item.next_review_at,source:item.source,
    assignmentId,reviewId:String(existing?.reviewId||`course:${item.id}`),
    submittedAt:String(existing?.submittedAt||new Date((item.created_at||nowSec)*1000).toISOString()),
    submittedAnswer:item.my_mistake,correctAnswer:item.correct_analysis,rationale:item.correct_analysis,
    evidence:Array.isArray(existing?.evidence)?existing.evidence:[],updatedAt,
  };
}
type WorkspaceMistakes={scope:string;items:MistakeRecord[];rawById:Map<string,Record<string,unknown>>;rows:{id:string;value:unknown}[]};
async function writeMistakeRows(scope:string,items:MistakeRecord[],existingRows?:{id:string;value:unknown}[]){
  const rows=existingRows??await listWorkspaceRecords<unknown>(scope,'wrongAnswer');
  const existing=new Map(rows.map(row=>[row.id,row.value&&typeof row.value==='object'?row.value as Record<string,unknown>:undefined]));
  const desired=new Set(items.map(item=>item.id));
  for(const row of rows)if(!desired.has(row.id)&&isCourseMistakeRecord(row.value))await deleteWorkspaceRecord(scope,'wrongAnswer',row.id);
  for(const item of items){
    const old=existing.get(item.id),next=recordForItem(item,old);
    if(!old||JSON.stringify(old)!==JSON.stringify(next))await writeWorkspaceRecord(scope,'wrongAnswer',item.id,next);
  }
}
async function loadWorkspaceMistakes(scope:string,migrate=true,waitForWrites=true):Promise<WorkspaceMistakes>{
  if(waitForWrites)await localWrites.catch(()=>{});
  const rows=await listWorkspaceRecords<unknown>(scope,'wrongAnswer');
  const items:MistakeRecord[]=[],rawById=new Map<string,Record<string,unknown>>();
  for(const row of rows){
    if(row.value&&typeof row.value==='object')rawById.set(row.id,row.value as Record<string,unknown>);
    const item=normalizeMistakeRecord(row.id,row.value);if(item)items.push(item);
  }
  if(migrate){
    const marker=`yansi-mistake-wrong-answer-v1:${scope}`;
    let migrated=false;
    try{migrated=!!localStorage.getItem(marker)}catch{/* Storage may be blocked. */}
    if(!migrated){
      const legacy=legacyItemsSync();
      if(legacy.length){
        const byId=new Map(items.map(item=>[item.id,item]));
        for(const item of legacy)if(!byId.has(item.id))byId.set(item.id,item);
        const merged=dedupeMistakes([...byId.values()]);
        await writeMistakeRows(scope,merged,rows);
        items.splice(0,items.length,...merged);
      }
      try{
        localStorage.setItem(marker,'1');
        for(const key of legacyStorageKeys())localStorage.removeItem(key);
      }catch{/* The workspace copy is already durable. */}
    }
  }
  return {scope,items:dedupeMistakes(items),rawById,rows};
}
let stateScope='';
function publishMistakeState(items:MistakeItem[],error='',scope=stateScope){
  stateScope=scope;
  storeState={items,summary:computeSummary(items),loading:false,loadedOnce:true,error};emit();
}
function notifyMistakeChange(scope:string){
  if(typeof window!=='undefined')window.dispatchEvent(new CustomEvent('canvas-homework-changed',{detail:scope}));
}

let storeState: MistakeStoreState = {
  items: [],
  summary: computeSummary([]),
  loading: false,
  loadedOnce: false,
  error: '',
};

const listeners = new Set<() => void>();

function emit() {
  listeners.forEach(fn => fn());
}

export function getMistakeStoreState(): MistakeStoreState {
  return storeState;
}

export function subscribeMistakes(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useMistakeStore(): MistakeStoreState {
  return useSyncExternalStore(subscribeMistakes, getMistakeStoreState, getMistakeStoreState);
}

let pendingRefresh: Promise<void> | null = null;
const pendingCourseSeeds = new Map<string, Promise<number>>();

export async function refreshMistakes(): Promise<void> {
  const scope=await resolveScope();
  const localKey=localDemoKey();
  if(localKey){
    let seeded=false;
    try{seeded=!!localStorage.getItem(`yansi-mistake-sample-seed-v1:${scope}`);}catch{/* Storage may be blocked. */}
    if(!seeded&&legacyItemsSync().length===0)seedLocalSampleMistakes();
    const loaded=await loadWorkspaceMistakes(scope);
    publishMistakeState(loaded.items,'',scope);
    return;
  }
  if (pendingRefresh) return pendingRefresh;
  pendingRefresh = (async () => {
    if (!useRemoteMistakes()) {
      const loaded=await loadWorkspaceMistakes(scope);
      publishMistakeState(loaded.items,'',scope);
      return;
    }

    storeState = { ...storeState, loading: true, error: '' };
    emit();
    try {
      const res = await cloudApi.listMistakes();
      if(localDemoKey())return;
      const normalized=res.items.map(item=>normalizeMistakeRecord(item.id,item)).filter((item):item is MistakeRecord=>!!item);
      await queueLocalWrite(async()=>{
        const loaded=await loadWorkspaceMistakes(scope,false,false);
        await writeMistakeRows(scope,normalized,loaded.rows);
      }).catch(()=>{});
      publishMistakeState(res.items,'',scope);
    } catch (err) {
      const loaded=await loadWorkspaceMistakes(scope).catch(()=>({scope,items:[],rawById:new Map(),rows:[]}));
      publishMistakeState(loaded.items,err instanceof Error?err.message:'加载错题本失败',scope);
    }
  })().finally(() => {
    pendingRefresh = null;
  });
  return pendingRefresh;
}

export async function addCourseMistake(input: {
  course_id: string;
  course_name: string;
  title: string;
  question: string;
  my_mistake: string;
  correct_analysis: string;
  tags?: string[];
  mastery?: MistakeMastery;
  source?: MistakeSource;
}): Promise<MistakeItem> {
  if (useRemoteMistakes()) {
    const res = await cloudApi.createMistake(input);
    const items = [res.item, ...storeState.items.filter(x => x.id !== res.item.id)];
    const scope=await resolveScope();
    const normalizedItems=items.map(item=>normalizeMistakeRecord(item.id,item)).filter((item):item is MistakeRecord=>!!item);
    await queueLocalWrite(async()=>{const loaded=await loadWorkspaceMistakes(scope,false,false);await writeMistakeRows(scope,normalizedItems,loaded.rows);}).catch(()=>{});
    publishMistakeState(items,'',scope);
    notifyMistakeChange(scope);
    return res.item;
  }

  const scope=await resolveScope();
  const loaded=await loadWorkspaceMistakes(scope);
  const now = Math.floor(Date.now() / 1000);
  const item: MistakeRecord = {
    id: `mst_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    course_id: input.course_id,
    course_name: input.course_name,
    title: input.title.trim(),
    question: input.question.trim(),
    my_mistake: input.my_mistake.trim(),
    correct_analysis: input.correct_analysis.trim(),
    tags: input.tags?.length ? input.tags : ['概念混淆'],
    mastery: input.mastery || 'pending',
    review_count: 0,
    created_at: now,
    last_reviewed_at: null,
    next_review_at: now,
    source: input.source || 'manual',
    updatedAt:Date.now(),
  };
  const existing = loaded.items;
  const key = mistakeKey(item);
  const saved = key && existing.find(row => mistakeKey(row) === key);
  if (saved) return saved;
  const legacyKey = item.source === 'ai_chat' && item.my_mistake === '对话自查与薄弱点定位'
    ? mistakeKey({...item,question:item.question.slice(0,260),correct_analysis:item.correct_analysis.replace(/[#*`]/g,'').trim().slice(0,420)})
    : null;
  const legacy = legacyKey && existing.find(row=>mistakeKey(row)===legacyKey);
  if (legacy) Object.assign(item, legacy, {question:item.question,correct_analysis:item.correct_analysis});
  const next = [item, ...existing.filter(row=>row.id!==item.id)];
  await queueLocalWrite(async()=>{const latest=await loadWorkspaceMistakes(scope,true,false);const merged=dedupeMistakes([item,...latest.items.filter(row=>row.id!==item.id)]);await writeMistakeRows(scope,merged,latest.rows);});
  publishMistakeState(dedupeMistakes(next),'',scope);
  notifyMistakeChange(scope);
  return item;
}

export async function reviewCourseMistake(
  mistakeId: string,
  result: 'again' | 'hard' | 'good',
): Promise<MistakeItem | null> {
  if (useRemoteMistakes()) {
    const res = await cloudApi.updateMistake(mistakeId, { review_result: result });
    const items = storeState.items.map(item => (item.id === mistakeId ? res.item : item));
    const scope=await resolveScope();
    const normalized=items.map(item=>normalizeMistakeRecord(item.id,item)).filter((item):item is MistakeRecord=>!!item);
    await queueLocalWrite(async()=>{const loaded=await loadWorkspaceMistakes(scope,false,false);await writeMistakeRows(scope,normalized,loaded.rows);}).catch(()=>{});
    publishMistakeState(items,'',scope);
    notifyMistakeChange(scope);
    return res.item;
  }

  const scope=await resolveScope();
  const now = Math.floor(Date.now() / 1000);
  const mastery: MistakeMastery =
    result === 'good' ? 'mastered' : result === 'hard' ? 'reviewing' : 'pending';
  const delaySec = result === 'good' ? 72 * 3600 : result === 'hard' ? 12 * 3600 : 0;
  const loaded=await loadWorkspaceMistakes(scope);
  let updated: MistakeRecord | null = null;
  const next = loaded.items.map(item => {
    if (item.id !== mistakeId) return item;
    updated = {
      ...item,
      mastery,
      review_count: (item.review_count || 0) + 1,
      last_reviewed_at: now,
      next_review_at: now + delaySec,
      updatedAt:Date.now(),
    };
    return updated;
  });
  if(updated)await queueLocalWrite(async()=>{const latest=await loadWorkspaceMistakes(scope,true,false);const merged=latest.items.map(item=>item.id===mistakeId?{...item,mastery,review_count:(item.review_count||0)+1,last_reviewed_at:now,next_review_at:now+delaySec,updatedAt:Date.now()}:item);await writeMistakeRows(scope,merged,latest.rows);});
  publishMistakeState(dedupeMistakes(next),'',scope);
  notifyMistakeChange(scope);
  return updated;
}

export async function deleteCourseMistake(mistakeId: string): Promise<void> {
  if (useRemoteMistakes()) {
    const res = await cloudApi.deleteMistake(mistakeId);
    const items = storeState.items.filter(item => item.id !== mistakeId);
    const scope=await resolveScope();
    await queueLocalWrite(async()=>{
      const loaded=await loadWorkspaceMistakes(scope,false,false);
      await deleteWorkspaceRecord(scope,'wrongAnswer',mistakeId);
      await writeMistakeRows(scope,loaded.items.filter(item=>item.id!==mistakeId),loaded.rows.filter(row=>row.id!==mistakeId));
    }).catch(()=>{});
    publishMistakeState(items,'',scope);
    notifyMistakeChange(scope);
    return;
  }

  const scope=await resolveScope();
  const loaded=await loadWorkspaceMistakes(scope);
  await queueLocalWrite(async()=>{
    const latest=await loadWorkspaceMistakes(scope,true,false);
    await deleteWorkspaceRecord(scope,'wrongAnswer',mistakeId);
    await writeMistakeRows(scope,latest.items.filter(item=>item.id!==mistakeId),latest.rows.filter(row=>row.id!==mistakeId));
  });
  publishMistakeState(loaded.items.filter(item=>item.id!==mistakeId),'',scope);
  notifyMistakeChange(scope);
}

function sampleAdditions(current:MistakeItem[]):MistakeRecord[]{
  const existingTitles = new Set(current.map(i => i.title));
  const now = Math.floor(Date.now() / 1000);
  return JUDGE_SAMPLE_MISTAKES.filter(s => !existingTitles.has(s.title)).map((sample, idx) => ({
    ...sample,
    id: `mst_seed_${now}_${idx}`,
    review_count: 0,
    created_at: now - idx * 60,
    last_reviewed_at: null,
    next_review_at: now,
    updatedAt:Date.now()+idx,
  }));
}

export function seedLocalSampleMistakes(): number {
  const scope=synchronousScope();
  const current = legacyItemsSync();
  const additions = sampleAdditions(current);
  if (additions.length === 0) {
    if (storeState.items.length === 0 && current.length > 0) {
      publishMistakeState(current,'',scope);
    }
    return 0;
  }
  const merged = dedupeMistakes([...additions, ...current]);
  publishMistakeState(merged,'',scope);
  try{localStorage.setItem(`yansi-mistake-sample-seed-v1:${scope}`,'1');}catch{/* Storage may be blocked. */}
  void queueLocalWrite(async()=>{
    const loaded=await loadWorkspaceMistakes(scope,true,false);
    const titles=new Set(loaded.items.map(item=>item.title));
    const fresh=additions.filter(item=>!titles.has(item.title));
    if(!fresh.length)return;
    const next=dedupeMistakes([...fresh,...loaded.items]);
    await writeMistakeRows(scope,next,loaded.rows);
    if(synchronousScope()===scope)publishMistakeState(next,'',scope);
  }).catch(()=>{});
  return additions.length;
}

export async function ensureSampleMistakesForCourse(courseId: string): Promise<number> {
  if (!useRemoteMistakes()) {
    const scope=await resolveScope();
    const loaded=await loadWorkspaceMistakes(scope);
    const additions=sampleAdditions(loaded.items);
    if(additions.length){await queueLocalWrite(async()=>{const latest=await loadWorkspaceMistakes(scope,true,false);const titles=new Set(latest.items.map(item=>item.title));const fresh=additions.filter(item=>!titles.has(item.title));if(fresh.length){const next=dedupeMistakes([...fresh,...latest.items]);await writeMistakeRows(scope,next,latest.rows);publishMistakeState(next,'',scope);}});}
    try{localStorage.setItem(`yansi-mistake-sample-seed-v1:${scope}`,'1');}catch{/* Storage may be blocked. */}
    return additions.length;
  }
  const existing = pendingCourseSeeds.get(courseId);
  if (existing) return existing;

  const task = (async () => {
    try {
      if (!storeState.loadedOnce) {
        await refreshMistakes();
      }
      if (storeState.items.some(item => item.course_id === courseId)) {
        return 0;
      }
      const candidates = JUDGE_SAMPLE_MISTAKES.filter(s => s.course_id === courseId);
      const samples = candidates;
      let added = 0;
      for (const sample of samples) {
        await addCourseMistake(sample);
        added += 1;
      }
      return added;
    } catch {
      return seedLocalSampleMistakes();
    }
  })().finally(() => {
    pendingCourseSeeds.delete(courseId);
  });

  pendingCourseSeeds.set(courseId, task);
  return task;
}

if (typeof window !== 'undefined' && !import.meta.env.VITEST) {
  window.addEventListener('yansi-mistakes-updated', () => {
    void refreshMistakes();
  });
}
if(typeof window!=='undefined')subscribeWorkspaceChanges(change=>{
  if(change.kind!=='wrongAnswer'||change.source!=='remote')return;
  const scope=synchronousScope();
  if(change.scope!==scope)return;
  void loadWorkspaceMistakes(scope,false).then(loaded=>{if(synchronousScope()===scope)publishMistakeState(loaded.items,'',scope);}).catch(()=>{});
},{kind:'wrongAnswer'});
