import lessons from './demoLessons.json';
import files from './demoFiles.json';
import originals from './ocwLectures.json';
export type Submission = 'unsubmitted' | 'submitted' | 'late' | 'unknown';
export interface Assignment {
  id: string; courseId: string; title: string; description: string; dueAt: number;
  requirementFiles?:CourseFile[]; submittedFiles?:CourseFile[]; submission: Submission; submittedAt?: number; attachments?: string[]; allowedExtensions?:string[]; uploadAllowed?:boolean; locked?:boolean; htmlUrl?:string;
  deadlineUncertain?: boolean; deadlineNote?: string; platformDueAt?: number; customDueAt?: number;
}
export interface CourseAnnouncement {
  id: string;
  courseId: string;
  title: string;
  summary: string;
  postedAt: string;
  author?: string;
}
export interface CourseSyllabus {
  intro: string;
  weeks: { label: string; topic: string }[];
}
export interface Course {
  id: string; name: string; code: string; teacher: string; color: 'blue' | 'sand' | 'green' | 'purple'; glyph: string; files: CourseFile[]; filesLoaded?:boolean;fileLoading?:boolean;fileError?:string;term?: {id:string;name:string;startAt?:number;endAt?:number};
  announcements?: CourseAnnouncement[];
  syllabus?: CourseSyllabus;
}
export interface CourseFile { id: string; docId?: string; name: string; size: string; kind: string; updated: string; updatedAt?: number; folderName?: string; source?: 'seed' | 'upload' | 'canvas'; deletable?: boolean; raw?:Record<string,unknown> }
export interface DownloadTask { id: string; courseId: string; name: string; progress: number; status: 'running' | 'completed' | 'cancelled' | 'queued' | 'waiting' | 'failed'; path?:string; resourceId?:string; reason?:number }
export interface Reminder { id: string; assignmentId: string; title: string; body: string; createdAt: number; read: boolean; demo?: boolean }
export interface ReminderSettings { enabled: boolean; offsets: number[]; overdue: boolean }
export const HOUR = 3600_000;
export const DEFAULT_REMINDERS: ReminderSettings = { enabled: true, offsets: [24 * HOUR, 2 * HOUR, HOUR / 2], overdue: true };
const baseCourses: Course[] = [
  {
    id: 'net',
    name: '计算机网络',
    code: 'CS3310',
    teacher: '王老师',
    color: 'blue',
    glyph: 'network',
    files: [
      { id: 'net1', docId: 'net1', name: '第 5 讲 · 网络层.pdf', size: '68 KB', kind: 'PDF', updated: '今天', source: 'seed' },
      { id: 'net2', docId: 'net2', name: '实验 2 · Socket 编程说明.pdf', size: '51 KB', kind: 'PDF', updated: '昨天', source: 'seed' },
    ],
    announcements: [
      { id: 'ann-net-1', courseId: 'net', title: '实验 2 Socket 粘包测试用例补充说明', summary: '评测脚本新增半包拆分与并发多连接压测用例，务必采用 4 字节大端长度前缀帧协议，并在退出时回收 fd。', postedAt: '今天 14:15', author: '王老师' },
      { id: 'ann-net-2', courseId: 'net', title: '第 5 讲最长前缀匹配与 CIDR 例题更新', summary: '下周随堂小测重点考察 LPM 查表、MTU 分片偏移计算与 BGP 商业选路优先级。', postedAt: '昨天 19:00', author: '助教' },
    ],
    syllabus: {
      intro: '自顶向下贯通物理层到应用层核心协议，结合 Socket 网络编程与 Wireshark 抓包实践掌握互联网工程原理。',
      weeks: [
        { label: '第 1–4 周 · 应用层 HTTP/DNS 与传输层 TCP 拥塞控制', topic: '第 1–4 周' },
        { label: '第 5–10 周 · 网络层 IPv4 分片、CIDR/LPM、OSPF 与 BGP', topic: '第 5–10 周' },
        { label: '第 11–16 周 · 数据链路 ARP/交换、无线网络与期末实验答辩', topic: '第 11–16 周' },
      ],
    },
  },
  {
    id: 'math',
    name: '概率论与数理统计',
    code: 'MA1208',
    teacher: '陈老师',
    color: 'sand',
    glyph: 'sigma',
    files: [
      { id: 'math1', docId: 'math1', name: '第四章 · 随机变量的数字特征.pdf', size: '43 KB', kind: 'PDF', updated: '今天', source: 'seed' },
    ],
    announcements: [
      { id: 'ann-math-1', courseId: 'math', title: '第四章习题课答疑时间调整至周五 18:30', summary: '本周重点梳理 Cov(X,Y)=0 与相互独立的常见反例、以及切比雪夫不等式的单双侧边界转换。', postedAt: '今天 09:40', author: '陈老师' },
    ],
    syllabus: {
      intro: '系统构建随机事件、随机变量分布、数字特征、极限定理及参数估计与假设检验的严格数学基础。',
      weeks: [
        { label: '第 1–5 周 · 概率空间、条件概率与独立随机变量分布', topic: '第 1–5 周' },
        { label: '第 6–10 周 · 数学期望、方差协方差矩阵与大数定律', topic: '第 6–10 周' },
        { label: '第 11–16 周 · 抽样分布、极大似然估计与区间假设检验', topic: '第 11–16 周' },
      ],
    },
  },
  {
    id: 'os',
    name: '操作系统',
    code: 'CS2303',
    teacher: '李老师',
    color: 'green',
    glyph: 'cpu',
    files: [
      { id: 'os1', docId: 'os1', name: '进程调度与同步.pptx', size: '42 KB', kind: 'PPTX', updated: '昨天', source: 'seed' },
    ],
    announcements: [
      { id: 'ann-os-1', courseId: 'os', title: 'Lab 1 Shell 管道与僵尸进程回收提示', summary: '父进程执行 cmd1 | cmd2 前请务必关闭不用的 pipe fd，并用 waitpid(-1, &st, WNOHANG) 回收后台子进程。', postedAt: '昨天 16:30', author: '李老师' },
    ],
    syllabus: {
      intro: '深入剖析进程线程抽象、虚拟内存页表、并发锁与信号量、以及持久化文件系统内核实现。',
      weeks: [
        { label: '第 1–5 周 · 进程状态、MLFQ 调度与信号量互斥同步', topic: '第 1–5 周' },
        { label: '第 6–10 周 · 银行家死锁避免、多级页表与页面置换', topic: '第 6–10 周' },
        { label: '第 11–16 周 · 虚拟文件系统 VFS、日志崩溃恢复与内核实验', topic: '第 11–16 周' },
      ],
    },
  },
  {
    id: 'ml',
    name: '机器学习',
    code: 'AI2611',
    teacher: '周老师',
    color: 'purple',
    glyph: 'spark',
    files: [
      { id: 'ml1', docId: 'ml1', name: '线性回归与梯度下降.pdf', size: '55 KB', kind: 'PDF', updated: '10月13日', source: 'seed' },
    ],
    announcements: [
      { id: 'ann-ml-1', courseId: 'ml', title: '作业 2 实验报告严禁交叉验证数据泄漏', summary: 'StandardScaler 必须在 K-1 训练折内部独立 fit 后再 transform 验证折，图表需附带多随机种子误差带。', postedAt: '昨天 11:10', author: '周老师' },
    ],
    syllabus: {
      intro: '贯通监督学习优化理论、正则化与泛化界、树模型与核方法，以及深度神经网络反向传播工程实践。',
      weeks: [
        { label: '第 1–5 周 · 正规方程、BGD/SGD 优化与 L1/L2 正则化', topic: '第 1–5 周' },
        { label: '第 6–10 周 · 决策树、SVM 对偶核技巧与偏差方差权衡', topic: '第 6–10 周' },
        { label: '第 11–16 周 · 优化器 AdamW、表征学习与课程综合项目', topic: '第 11–16 周' },
      ],
    },
  },
  {
    id:'ctrl', name:'自动控制原理', code:'AU3301', teacher:'赵老师', color:'blue', glyph:'network', files:[],
    announcements:[{id:'ann-ctrl-1', courseId:'ctrl', title:'控制实验数据与采样说明已发布', summary:'两组实验的时间列均以秒为单位，请结合数据字典记录采样周期与限幅范围。', postedAt:'昨天 14:00', author:'赵老师'}],
    syllabus:{intro:'从系统建模与动态响应出发，通过稳定性判定、反馈控制和仿真实验分析工程系统。',
      weeks:[{label:'第 1–5 周',topic:'传递函数、二阶系统、时域性能指标'},{label:'第 6–10 周',topic:'劳斯稳定判据、根轨迹与频率响应'},{label:'第 11–16 周',topic:'串联校正、PID 调参与执行器饱和'}]},
  },
];
// Rank only the sample catalog. Explicit pins are applied later by orderCourses.
const originalCounts = new Map<string,number>();
for (const {courseId} of originals) originalCounts.set(courseId,(originalCounts.get(courseId)??0)+1);
export const courses: Course[] = [...baseCourses]
  .sort((a,b)=>(originalCounts.get(b.id)??0)-(originalCounts.get(a.id)??0))
  .map(course => {
  const extra = files.filter(f=>f.courseId===course.id).map(f=>({...f,docId:f.id,updated:'本周',source:'seed' as const}));
  const topics = lessons.filter(l=>l.courseId===course.id);
  return {...course, files:[...course.files, ...extra],
    announcements:[...course.announcements||[], ...topics.map((l,i)=>({
      id:'guide-'+l.assignmentId, courseId:course.id, title:l.task+' · 课前准备',
      summary:l.description+' 可从作业详情打开《'+l.title+'》随堂讲义。',
      postedAt:['周一 08:30','上周四 14:15','上周一 09:00'][i], author:'课程助教',
    }))],
  };
});

const hours:Record<string,number> = {a1:5.7,a2:29,a3:76,a4:-14,a5:-36,a6:48,a7:100,a8:128,a9:-120,a10:162,a11:196,a12:240,a16:32,a17:88,a18:212};
const submissions:Record<string,[number,string]> = {
  a5:[-40,'习题3.pdf'], a6:[-3,'习题3_解答.pdf'], a9:[-126,'调度时间线.pdf'],
};
export function createAssignments(now: number): Assignment[] {
  return [...lessons].sort((a,b)=>Number(a.assignmentId.slice(1))-Number(b.assignmentId.slice(1))).map(lesson=>{
    const id=lesson.assignmentId;
    const receipt=submissions[id];
    return {id,courseId:lesson.courseId,title:lesson.task,description:lesson.description,
      dueAt:now+hours[id]*HOUR,submission:!receipt?'unsubmitted':receipt[0]>hours[id]?'late':'submitted',
      ...(receipt?{submittedAt:now+receipt[0]*HOUR,attachments:[receipt[1]]}:{})};
  });
}
export function sortAssignments(items: Assignment[]) { return [...items].sort((a, b) => a.dueAt - b.dueAt || a.id.localeCompare(b.id)); }
export function statusOf(item: Assignment, now: number) {
  if (item.submission === 'unknown') return {text:'状态待核对',tone:'gray'};
  if (item.submission === 'late') return { text: '已迟交', tone: 'amber' };
  if (item.submission === 'submitted') return { text: '已提交', tone: 'green' };
  if (item.deadlineUncertain) return { text: '截止待核对', tone: 'amber' };
  if (item.dueAt > 0 && item.dueAt < 1e15 && item.dueAt <= now) return { text: '已逾期', tone: 'red' };
  if (item.dueAt > 0 && item.dueAt < 1e15 && item.dueAt - now <= 24 * HOUR) return { text: '即将截止', tone: 'amber' };
  return { text: '待提交', tone: 'gray' };
}
export function countdown(dueAt: number, now: number) {
  if (!Number.isFinite(dueAt) || dueAt <= 0 || dueAt >= 1e15) return '未设截止日期';
  const overdue = dueAt <= now;
  const minutes = Math.ceil(Math.abs(dueAt - now) / 60_000);
  const days = Math.floor(minutes / 1440), hours = Math.floor(minutes % 1440 / 60), mins = minutes % 60;
  const value = days > 0 ? `${days} 天 ${hours} 小时` : hours > 0 ? `${hours} 小时 ${mins} 分钟` : `${Math.max(1, mins)} 分钟`;
  return overdue ? `已逾期 ${value}` : `还剩 ${value}`;
}
const shortDate = new Intl.DateTimeFormat('zh-CN', {timeZone:'Asia/Taipei', month:'2-digit', day:'2-digit'});
const crossYearShortDate = new Intl.DateTimeFormat('zh-CN', {timeZone:'Asia/Taipei', year:'numeric', month:'2-digit', day:'2-digit'});
const fullDate = new Intl.DateTimeFormat('zh-CN', {timeZone:'Asia/Taipei', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hour12:false});
export function formatDate(timestamp: number, withTime = true) {
  if (!Number.isFinite(timestamp) || timestamp >= 1e15) return '未设截止日期';
  const crossYear = new Date(timestamp).getFullYear() !== new Date().getFullYear();
  return (withTime ? fullDate : crossYear ? crossYearShortDate : shortDate).format(timestamp);
}
export function toLocalDateTimeInput(timestamp: number) {
  const date = Number.isFinite(timestamp) && timestamp > 0 && timestamp < 1e15 ? new Date(timestamp) : new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function assignmentDueAt(value: unknown): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim()
    ? (/^\d{9,16}$/.test(value.trim()) ? Number(value) : Date.parse(value)) : NaN;
  if (!Number.isFinite(n) || n <= 0 || n >= 1e15) return 8_640_000_000_000_000;
  return n >= 100_000_000 && n < 100_000_000_000 ? n * 1000 : n;
}

const assignmentDay = new Intl.DateTimeFormat('en-CA', { timeZone:'Asia/Taipei', year:'numeric', month:'2-digit', day:'2-digit' });
export function assignmentDayKey(timestamp: number): string {
  return Number.isFinite(timestamp) && timestamp < 1e15 ? assignmentDay.format(timestamp) : '';
}
export function submitDemo(items: Assignment[], id: string, attachments: string[], now: number) {
  if (!attachments.length) throw new Error('请至少选择一个附件');
  return items.map(item => item.id === id ? { ...item, attachments, submittedAt: now, submission: (now > item.dueAt ? 'late' : 'submitted') as Submission } : item);
}
export function reminderCandidates(items: Assignment[], settings: ReminderSettings, now: number, seen: ReadonlySet<string>): Reminder[] {
  if (!settings.enabled) return [];
  return items.flatMap(item => {
    if (item.submission !== 'unsubmitted') return [];
    if (item.dueAt <= 0 || item.dueAt >= 1e15 || item.deadlineUncertain) return [];
    const remaining = item.dueAt - now;
    const threshold = remaining <= 0 ? (settings.overdue ? 'overdue' : undefined) : [...settings.offsets].sort((a,b) => a-b).find(offset => remaining <= offset);
    if (threshold === undefined) return [];
    const id = `${item.id}:${item.dueAt}:${threshold}`;
    if (seen.has(id)) return [];
    return [{ id, assignmentId: item.id, title: remaining <= 0 ? '有一项作业逾期未提交' : '作业即将截止', body: `${item.title} · ${countdown(item.dueAt, now)}`, createdAt: now, read: false }];
  });
}
export function downloadProgress(tasks: DownloadTask[]) {
  return tasks.map(t => t.status === 'running' ? { ...t, progress: Math.min(100, t.progress + 7), status: t.progress + 7 >= 100 ? 'completed' as const : t.status } : t);
}
