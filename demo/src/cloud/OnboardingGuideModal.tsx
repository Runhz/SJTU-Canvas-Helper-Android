import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import * as m from 'motion/react-m';
import { ArrowLeft, ArrowRight, CheckCircle2, MousePointerClick, Sparkles, X } from 'lucide-react';
import { hapticSoft, hapticTap } from '../haptics';
import { ONBOARDING_SEEN_KEY, hasSeenOnboarding, markOnboardingSeen } from './onboardingState';
import './onboardingGuide.css';

export { ONBOARDING_SEEN_KEY, hasSeenOnboarding, markOnboardingSeen };

interface CutoutRect {
  left: number;
  top: number;
  width: number;
  height: number;
  right: number;
  bottom: number;
}

type TooltipPlacement =
  | 'right'
  | 'left'
  | 'bottom'
  | 'top'
  | 'top-left'
  | 'top-right'
  | 'bottom-right'
  | 'inset-tr'
  | 'inset-br'
  | 'viewport-tr'
  | 'viewport-br';

type CaretSide = 'left' | 'right' | 'top' | 'bottom' | 'none';

interface HighlightPoint {
  label: string;
  detail: string;
}

interface CompareCardPoint {
  role: string;
  name: string;
  tagline: string;
  tone: 'primary' | 'companion';
}

interface SpotlightStep {
  id: string;
  chapterIndex: number;
  badge: string;
  selector: string;
  centerOnly?: boolean;
  title: string;
  summary: string;
  compareCards?: CompareCardPoint[];
  highlights: HighlightPoint[];
  actionHint?: string;
  clickTarget?: boolean;
  preferPlacement?: TooltipPlacement;
  padding?: number;
  radius?: number;
  footerNote?: string;
  nextLabel?: string;
  onEnter?: () => void;
  onAdvance?: (clickedDirectly: boolean) => void;
  onBack?: () => void;
}

const CHAPTERS = [
  '01 产品概览',
  '02 砚思主智能体',
  '03 涵鹿私人助理',
  '04 工作台与总览',
  '05 课程、错题与录播',
  '06 下载与真实接入',
] as const;

const OPEN_POPOVER_SELECTOR =
  '.yansi-topbar-mode-menu, .agent-pill-popover, .assistant-workspace.drawer-open .assistant-drawer, .chat-overflow-menu, [role="menu"], [role="listbox"]';

function clearTourFlags() {
  if (typeof window === 'undefined') return;
  const win = window as {
    __yansiTourWantSeedChat?: boolean;
    __yansiTourWantSeedDock?: 'file' | 'recording' | null;
  };
  win.__yansiTourWantSeedChat = false;
  win.__yansiTourWantSeedDock = null;
}

function dispatchSeedChat(delayMs = 45) {
  if (typeof window === 'undefined') return;
  (window as { __yansiTourWantSeedChat?: boolean }).__yansiTourWantSeedChat = true;
  window.setTimeout(() => {
    window.dispatchEvent(new CustomEvent('yansi-tour-seed-chat'));
  }, delayMs);
}

function dispatchSeedDock(kind: 'file' | 'recording') {
  if (typeof window === 'undefined') return;
  (window as { __yansiTourWantSeedDock?: 'file' | 'recording' | null }).__yansiTourWantSeedDock = kind;
  window.setTimeout(() => {
    window.dispatchEvent(new CustomEvent('yansi-tour-seed-dock', { detail: { kind } }));
  }, 45);
  window.setTimeout(() => {
    window.dispatchEvent(new CustomEvent('yansi-tour-seed-dock', { detail: { kind } }));
  }, 220);
}

function openCourseSection(courseId: string, section: 'files' | 'mistakes', delayMs = 30) {
  if (typeof window === 'undefined') return;
  window.setTimeout(() => {
    window.dispatchEvent(
      new CustomEvent('yansi-tour-open-course', { detail: { courseId, section } }),
    );
  }, delayMs);
}

const TOUR_STEPS: SpotlightStep[] = [
  {
    id: 'dual-agent-intro',
    chapterIndex: 0,
    badge: '1 / 14 · 双智能体协同',
    selector: '[data-tour="yansi-chat-stage"]',
    centerOnly: true,
    title: '欢迎使用「砚思」',
    summary: '面向交大同学的学习与科研空间，由两位记忆互通的智能体分工协作：',
    compareCards: [
      {
        role: '科研与学习主智能体',
        name: '砚思（YanSi）',
        tagline: '专注深度思考与完整交付。自主调用工具读课件、查文献、跑代码出图，并按课题长期归档。',
        tone: 'primary',
      },
      {
        role: '长期记忆私人助理',
        name: '涵鹿（HanLu）',
        tagline: '伴随你的日常学习与科研，记住你的偏好与节奏，主动提醒重要节点，需要深研时一键衔接砚思。',
        tone: 'companion',
      },
    ],
    highlights: [
      {
        label: '接下来你将看到',
        detail: '结合一份 PID 实验分析示例，依次体验双智能体协同、左侧工作台、课程资料、错题复习、课堂录播与真实 Canvas 接入。',
      },
    ],
    onEnter: () => {
      window.dispatchEvent(new CustomEvent('canvas-close-ai-dock'));
      window.dispatchEvent(new CustomEvent('yansi-dot-close'));
      window.dispatchEvent(new CustomEvent('yansi-tour-navigate', { detail: { tab: 'assistant' } }));
      dispatchSeedChat(45);
      dispatchSeedChat(220);
    },
    nextLabel: '下一步 · 了解砚思工具栏',
  },
  {
    id: 'yansi-topbar-modes',
    chapterIndex: 1,
    badge: '2 / 14 · 模式与课题历史',
    selector: '[data-tour="yansi-topbar-controls"]',
    title: '切换学科模式，按课题留存对话',
    summary: '以分析 pid_step_response.csv 撰写实验报告为例，顶部栏负责设定工作范式与管理课题记录：',
    highlights: [
      {
        label: '学科模式与自定义',
        detail: '点击「标准通识模式」可切换理工定量、学术写作、课程助教等模式，也支持自定义或通过口令分享模式包。',
      },
      {
        label: '历史抽屉与对话搜索',
        detail: '点击左上角菜单按课题回溯过往推导与产物；右侧支持当前对话搜索与新建课题。',
      },
    ],
    preferPlacement: 'viewport-br',
    padding: 6,
    radius: 14,
    footerNote: '现在可以直接点开上方模式菜单或历史抽屉体验。',
    onEnter: () => {
      window.dispatchEvent(new CustomEvent('canvas-close-ai-dock'));
      window.dispatchEvent(new CustomEvent('yansi-dot-close'));
      window.dispatchEvent(new CustomEvent('yansi-tour-navigate', { detail: { tab: 'assistant' } }));
      dispatchSeedChat(45);
    },
    nextLabel: '下一步 · 认识 Agent 工具能力',
  },
  {
    id: 'yansi-agent-capabilities',
    chapterIndex: 1,
    badge: '3 / 14 · Agent 工具能力',
    selector: '[data-tour="yansi-capability-btn"], [data-tour="yansi-topbar-controls"]',
    title: '自主规划并调用工具完成任务',
    summary: '「砚思」在对话中按需调用内置工具与外部扩展，点击高亮的「能力配置」可随时查看与开关：',
    highlights: [
      {
        label: '课件精读与真实文献检索',
        detail: '通读整份 PDF / PPTX / Markdown 并定位页码；检索 arXiv、OpenAlex、CrossRef 并校验 DOI 引文。',
      },
      {
        label: '隔离 Python 沙箱计算与出图',
        detail: '在 256MB 无网沙箱中分析数据、绘制 300 DPI 科研图表并生成规范三线表。',
      },
      {
        label: '多视角审稿与扩展接入',
        detail: '支持多角色审稿校对文稿，并可挂载个人资料库与自定义 MCP 外部工具。',
      },
    ],
    preferPlacement: 'viewport-br',
    padding: 6,
    radius: 12,
    footerNote: '可现在点开「能力配置」查看全部工具，弹窗上方会有指引条陪伴。',
    onEnter: () => {
      window.dispatchEvent(new CustomEvent('canvas-close-ai-dock'));
      window.dispatchEvent(new CustomEvent('yansi-dot-close'));
      window.dispatchEvent(new CustomEvent('yansi-tour-navigate', { detail: { tab: 'assistant' } }));
      dispatchSeedChat(45);
    },
    nextLabel: '下一步 · 查看答复实景',
  },
  {
    id: 'yansi-answer-demo',
    chapterIndex: 1,
    badge: '4 / 14 · 实景答复与核验',
    selector: '[data-tour="yansi-chat-answer"], [data-tour="yansi-chat-stage"]',
    title: '遵循偏好输出，过程可核对',
    summary: '上方展示了 PID 实验的完整答复示例：',
    highlights: [
      {
        label: '沿用规范与来源核查',
        detail: '按偏好生成公式和三线表，点顶部胶囊可查依据。',
      },
      {
        label: '划词引用追问',
        detail: '划选任意公式或段落，可就该句直接追问。',
      },
    ],
    preferPlacement: 'bottom',
    padding: 4,
    radius: 16,
    nextLabel: '下一步 · 了解输入控制栏',
  },
  {
    id: 'yansi-composer',
    chapterIndex: 1,
    badge: '5 / 14 · 输入区与多模态',
    selector: '[data-tour="yansi-composer"], [data-tour="yansi-chat-stage"]',
    title: '切换模型、挂载课程与上传资料',
    summary: '提问前可通过底部控制栏灵活指定模型与上下文范围：',
    highlights: [
      {
        label: '模型切换与自定义接口',
        detail: '按需切换推理或常规模型，设置中支持接入个人 OpenAI、DeepSeek 或致远一号接口。',
      },
      {
        label: '工作区与 @课程 上下文',
        detail: '绑定「交大教学工作区」或单门课程，回答时自动结合对应讲义、大纲与作业。',
      },
      {
        label: '识图、传文件与授权策略',
        detail: '支持粘贴截图或上传 CSV / PDF / PPTX，也可按需设置工具调用的确认方式。',
      },
    ],
    preferPlacement: 'viewport-tr',
    padding: 6,
    radius: 16,
    onEnter: () => {
      window.dispatchEvent(new CustomEvent('canvas-close-ai-dock'));
      window.dispatchEvent(new CustomEvent('yansi-dot-close'));
      window.dispatchEvent(new CustomEvent('yansi-tour-navigate', { detail: { tab: 'assistant' } }));
    },
    nextLabel: '下一步 · 认识私人助理「涵鹿」',
  },
  {
    id: 'hanlu-trigger',
    chapterIndex: 2,
    badge: '6 / 14 · 私人助理入口',
    selector: '[data-tour="companion-pet-btn"]',
    title: '认识你的主动跟进私人助理「涵鹿」',
    summary: '「涵鹿」常驻在页面右上角，是拥有长期记忆、会按你的需求定时主动跟进的私人助理：',
    highlights: [
      {
        label: '定时主动跟进，无需反复催促',
        detail: '只要交代一句关注事项（如实验进展或论文动态），涵鹿会在后台按周期静默查证进展并主动汇报；与右侧砚思伴读栏自动避让。',
      },
    ],
    actionHint: '请点击高亮的右上角「涵鹿」图标',
    clickTarget: true,
    preferPlacement: 'left',
    padding: 10,
    radius: 999,
    onEnter: () => {
      window.dispatchEvent(new CustomEvent('canvas-close-ai-dock'));
    },
    onAdvance: () => {
      window.setTimeout(() => {
        window.dispatchEvent(new CustomEvent('yansi-tour-seed-dot'));
      }, 120);
    },
  },
  {
    id: 'hanlu-role',
    chapterIndex: 2,
    badge: '7 / 14 · 定时主动跟进与长期记忆',
    selector: '[data-tour="companion-popup"]',
    title: '按需求定时跟进、长期记忆与一键深办',
    summary: '不用每次手动唤起，涵鹿会在后台持续替你盯着重要事件并越用越懂你：',
    highlights: [
      {
        label: '定时主动跟进与晨间简报',
        detail: '交代「每 30 分钟帮我定时跟进……」或设定每日晨报后，涵鹿自动核查 DDL、错题与研究动向，推导出建议后主动推送。',
      },
      {
        label: '长期记忆跨对话沉淀',
        detail: '自然记住你的专业方向、作图与写作偏好及薄弱环节，并自动同步给主智能体「砚思」复用。',
      },
      {
        label: '一键转交「砚思」深度办理',
        detail: '日常沟通与持续跟进交给涵鹿；涉及深度推导、代码核验或科研出图时，点「转交砚思」带着前情无缝接续。',
      },
    ],
    preferPlacement: 'left',
    padding: 8,
    radius: 22,
    onEnter: () => {
      window.dispatchEvent(new CustomEvent('canvas-close-ai-dock'));
      window.dispatchEvent(new CustomEvent('yansi-dot-open'));
      window.setTimeout(() => {
        window.dispatchEvent(new CustomEvent('yansi-tour-seed-dot'));
      }, 90);
    },
    onBack: () => {
      window.dispatchEvent(new CustomEvent('yansi-dot-close'));
    },
    onAdvance: () => {
      window.dispatchEvent(new CustomEvent('yansi-dot-close'));
      window.dispatchEvent(new CustomEvent('yansi-tour-navigate', { detail: { tab: 'dashboard' } }));
    },
    nextLabel: '下一步 · 查看左侧工作台',
  },
  {
    id: 'sidebar-workbench',
    chapterIndex: 3,
    badge: '8 / 14 · 左侧工作台',
    selector: '[data-tour="sidebar-workbench"], nav.bottom-nav',
    title: '导航栏与日常学习效率工具',
    summary: '左侧边栏整合了全站主导航与常用效率组件，方便随时调用：',
    highlights: [
      {
        label: '全局检索与临近截止',
        detail: '按 Ctrl+K 检索全站课程、作业、课件正文与字幕；实时显示最近一项作业的倒计时。',
      },
      {
        label: '一炷香专注钟与会话记录',
        detail: '开启 25 分钟专注计时并进入免打扰状态；下方可直达最近对话并查看当日 Token 用量。',
      },
      {
        label: '双栏分屏与主题切换',
        detail: '底部支持开启双栏分屏对照阅读，并可在日间宣纸与深墨护眼主题间自由切换。',
      },
    ],
    preferPlacement: 'right',
    padding: 6,
    radius: 16,
    onEnter: () => {
      window.dispatchEvent(new CustomEvent('canvas-close-ai-dock'));
      window.dispatchEvent(new CustomEvent('yansi-dot-close'));
      window.dispatchEvent(new CustomEvent('yansi-tour-navigate', { detail: { tab: 'dashboard' } }));
    },
    onBack: () => {
      window.dispatchEvent(new CustomEvent('yansi-tour-navigate', { detail: { tab: 'assistant' } }));
    },
    nextLabel: '下一步 · 查看学业总览',
  },
  {
    id: 'dashboard-overview',
    chapterIndex: 3,
    badge: '9 / 14 · 学业总览',
    selector: '[data-tour="dashboard-overview"]',
    title: '掌握全局进度，规划每日学习节奏',
    summary: '总览页汇集了各门课程的作业状态、时间安排与智能建议：',
    highlights: [
      {
        label: '进度全景与主动简报',
        detail: '顶部水墨进度卡直观呈现待办与完成情况；简报区可一键生成今日计划，或让砚思按要求执行交前检查。',
      },
      {
        label: '清单筛选、日历与日程导出',
        detail: '右侧作业流支持按状态筛选、切换月历视图、导出 .ics 日程文件，点击单条可查看详情与提交附件。',
      },
    ],
    preferPlacement: 'right',
    padding: 8,
    radius: 16,
    onEnter: () => {
      window.dispatchEvent(new CustomEvent('canvas-close-ai-dock'));
      window.dispatchEvent(new CustomEvent('yansi-dot-close'));
      window.dispatchEvent(new CustomEvent('yansi-tour-navigate', { detail: { tab: 'dashboard' } }));
    },
    onAdvance: () => {
      openCourseSection('net', 'files', 30);
    },
    nextLabel: '下一步 · 进入课程空间',
  },
  {
    id: 'course-ask-ai',
    chapterIndex: 4,
    badge: '10 / 14 · 课程空间与伴读',
    selector: '[data-tour="course-first-ask-ai"]',
    title: '课程资料一页整合，行尾直接「问 AI」',
    summary: '每门课程顶部折叠展示课程公告，下方按标签收纳课程资料（支持 PDF 逐页精读与上传本地课件）、作业、错题与教学大纲：',
    highlights: [
      {
        label: '带着整份讲义即时提问',
        detail: '点击高亮的《第 5 讲 · 网络层.pdf》右侧「问 AI」，右侧会展开与主界面互通的砚思伴读栏。',
      },
    ],
    actionHint: '请点击高亮的「问 AI」按钮',
    clickTarget: true,
    preferPlacement: 'left',
    padding: 8,
    radius: 12,
    onEnter: () => {
      window.dispatchEvent(new CustomEvent('canvas-close-ai-dock'));
      openCourseSection('net', 'files', 30);
    },
    onBack: () => {
      window.dispatchEvent(new CustomEvent('yansi-tour-navigate', { detail: { tab: 'dashboard' } }));
    },
    onAdvance: () => {
      dispatchSeedDock('file');
    },
  },
  {
    id: 'course-split-dock',
    chapterIndex: 4,
    badge: '11 / 14 · 推挤分栏伴读',
    selector: '[data-tour="yansi-side-dock"]',
    title: '左右分栏并行阅读，左侧内容完整可见',
    summary: '唤起伴读栏后，主内容区自动向左让位，左侧资料列表与操作保持完整，右侧直连主智能体「砚思」：',
    highlights: [
      {
        label: '通读全文并标注页码依据',
        detail: '直接读取整份讲义内容作答，给出清晰考点与页码引用，同时沿用你在涵鹿中留存的个人偏好。',
      },
      {
        label: '随时升入主窗口继续深入',
        detail: '点击顶栏「↗」可将当前伴读记录完整带入主「砚思」界面，继续深入推导或运行沙箱。',
      },
    ],
    preferPlacement: 'left',
    padding: 8,
    radius: 18,
    onEnter: () => {
      dispatchSeedDock('file');
    },
    onBack: () => {
      window.dispatchEvent(new CustomEvent('canvas-close-ai-dock'));
      openCourseSection('net', 'files', 30);
    },
    onAdvance: () => {
      window.dispatchEvent(new CustomEvent('canvas-close-ai-dock'));
      openCourseSection('net', 'mistakes', 35);
    },
    nextLabel: '下一步 · 查看错题复习',
  },
  {
    id: 'mistake-loop',
    chapterIndex: 4,
    badge: '12 / 14 · 错题本与复习闭环',
    selector: '[data-tour="course-mistake-board"]',
    title: '错题本：智能录入、主动回忆与考前导出',
    summary: '从收录、复习到考前自测，把薄弱知识点系统化巩固：',
    highlights: [
      {
        label: '截图或粘贴，AI 自动建档',
        detail: '点「记一道错题」贴图或粘题干，自动提取错因、正解与标签。',
      },
      {
        label: '主动回忆翻卡与适时提醒',
        detail: '进「开始错题复习」先回忆再看解析；临近遗忘点时涵鹿会提醒回顾。',
      },
      {
        label: '变式练习与 A4 复习卷导出',
        detail: '单题可让砚思出同考点变式，考前支持导出 A4 自测卷或速记单。',
      },
    ],
    preferPlacement: 'top-left',
    padding: 6,
    radius: 16,
    onEnter: () => {
      window.dispatchEvent(new CustomEvent('canvas-close-ai-dock'));
      openCourseSection('net', 'mistakes', 30);
    },
    nextLabel: '下一步 · 查看课堂录播',
  },
  {
    id: 'recording-loop',
    chapterIndex: 4,
    badge: '13 / 14 · 课堂录播伴学',
    selector: '[data-tour="recording-ai-stage"]',
    title: '真人课堂与截图提问',
    summary: '观看课堂录像时，可以按时间定位原文，也可以直接问当前画面：',
    highlights: [
      {
        label: '双语字幕与章节检索',
        detail: '真人课堂支持倍速播放、章节跳转和中英字幕搜索与导出。误关问答侧栏时，点击左侧回答卡片即可恢复。',
      },
      {
        label: '结合当前画面提问并回退续播',
        detail: '点击「截当前画面问砚思」会打开问答面板，发送画面与附近字幕。点击回答里的时间戳，可跳回播放器。',
      },
    ],
    preferPlacement: 'left',
    padding: 8,
    radius: 18,
    onEnter: () => {
      window.dispatchEvent(new CustomEvent('yansi-tour-open-recording-dock'));
    },
    onBack: () => {
      window.dispatchEvent(new CustomEvent('canvas-close-ai-dock'));
      openCourseSection('net', 'mistakes', 30);
    },
    onAdvance: () => {
      window.dispatchEvent(new CustomEvent('canvas-close-ai-dock'));
      window.dispatchEvent(new CustomEvent('yansi-dot-close'));
      window.dispatchEvent(new CustomEvent('yansi-tour-navigate', { detail: { tab: 'profile' } }));
    },
    nextLabel: '下一步 · 下载与真实接入',
  },
  {
    id: 'downloads-and-connect',
    chapterIndex: 5,
    badge: '14 / 14 · 下载中心与真实接入',
    selector: '[data-tour="settings-real-connect"]',
    title: '下载管理、模型配置与真实 Canvas 接入',
    summary: '当前空间内置完整示例数据供体验，也可以随时接入你的真实上海交大 Canvas 课程与个人模型服务：',
    highlights: [
      {
        label: '下载中心与个性化设置',
        detail: '左侧「下载」页统一管理课件与录播缓存任务；下方设置支持调整提醒提前量、水墨外观与重置演示数据。',
      },
      {
        label: '30 秒接入个人交大 Canvas',
        detail: '点击上方「模式与真实接入」，按步骤填入 Canvas 访问令牌即可同步你的真实课程、作业、课件与公告。',
      },
      {
        label: '独立沙箱与自主密钥配置',
        detail: '每位访客拥有 256MB 独立隔离工作区，并支持配置个人模型 API Key 或选用致远一号。',
      },
    ],
    preferPlacement: 'bottom',
    padding: 8,
    radius: 16,
    footerNote: '之后随时可在「设置 → 新手使用引导」再次查看本导览。',
    onEnter: () => {
      window.dispatchEvent(new CustomEvent('canvas-close-ai-dock'));
      window.dispatchEvent(new CustomEvent('yansi-dot-close'));
      window.dispatchEvent(new CustomEvent('yansi-tour-navigate', { detail: { tab: 'profile' } }));
    },
    onBack: () => {
      window.dispatchEvent(new CustomEvent('yansi-tour-open-recording-dock'));
      dispatchSeedDock('recording');
    },
    nextLabel: '完成导览 · 回到砚思',
  },
];

function isElementVisible(el: HTMLElement): boolean {
  if (import.meta.env.VITEST) return true;
  const style = window.getComputedStyle(el);
  if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
    return false;
  }
  const rect = el.getBoundingClientRect();
  return rect.width > 1 && rect.height > 1;
}

const phoneCopy: Record<string, [string, string]> = {
  'dual-agent-intro': ['欢迎使用砚思', '砚思帮你读资料、解题和分析数据。涵鹿负责提醒与持续跟进。接下来用示例课程练习一次。'],
  'yansi-topbar-modes': ['切换模式和查看历史', '点顶部模式名称切换学科。点左上角菜单查看历史对话，点铅笔开始新对话。'],
  'yansi-agent-capabilities': ['配置工具', '点滑杆图标打开能力配置，查看可用工具、MCP 扩展和知识库。砚思会按任务需要选择工具。'],
  'yansi-answer-demo': ['核对回答', '展开思考过程查看工具使用情况。宽表格可以左右滑动，点回答下方的按钮可复制或记笔记。'],
  'yansi-composer': ['选择模型，添加资料', '输入框下方可以切换模型和课程。点回形针添加文件，或用图片按钮附上题目截图。'],
  'hanlu-trigger': ['打开涵鹿', '点右上角高亮的小鹿，看看如何安排提醒和跟进任务。'],
  'hanlu-role': ['让涵鹿持续跟进', '告诉涵鹿要关注什么、多久提醒一次。需要深入分析时，可以将任务转交给砚思。'],
  'sidebar-workbench': ['用底部导航切换页面', '点总览查待办，点课程找资料，点录播看课堂。砚思、下载和设置也在底部。'],
  'dashboard-overview': ['查看学习进度', '总览汇总了作业、截止时间和提交进度。点开待办可以查看详情。'],
  'course-ask-ai': ['带着课件提问', '点高亮的「问 AI」，砚思会带上这份讲义打开伴读。'],
  'course-split-dock': ['在手机上伴读', '直接针对讲义提问，例如「总结这一讲，并标出对应页码」。关闭伴读即可回到课程资料。'],
  'mistake-loop': ['复习错题', '在课程的错题复习中查看待复习题目，先尝试作答，再核对解析。'],
  'recording-loop': ['结合录播提问', '查看同步字幕，点时间跳转到对应片段。遇到难点时，可以围绕当前画面提问。'],
  'downloads-and-connect': ['连接账号和管理下载', '在设置中打开「模式与真实接入」连接自己的课程。已保存的课件和录播可在底部「下载」中查找。'],
};
const PHONE_STEPS = TOUR_STEPS.map(step => {
  const copy = phoneCopy[step.id];
  if (!copy) return step;
  return { ...step, title: copy[0], summary: copy[1], badge: step.badge.split('·')[0].trim(),
    highlights: [], compareCards: undefined, actionHint: undefined, footerNote: undefined, nextLabel: undefined };
});

function findVisibleTarget(selector: string): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const parts = selector
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);
  for (const part of parts) {
    const nodes = Array.from(document.querySelectorAll<HTMLElement>(part));
    if (!nodes.length) continue;
    if (import.meta.env.VITEST) {
      return nodes[0];
    }
    for (const el of nodes) {
      if (isElementVisible(el)) return el;
    }
  }
  return null;
}

function detectOpenAppModal(): { title: string; overlay: HTMLElement } | null {
  if (typeof document === 'undefined') return null;
  const overlays = Array.from(
    document.querySelectorAll<HTMLElement>('.modal-overlay:not(.study-ai-overlay)'),
  );
  for (let i = overlays.length - 1; i >= 0; i -= 1) {
    const overlay = overlays[i];
    if (overlay.closest('.yansi-tour-root') || !isElementVisible(overlay)) continue;
    const title =
      overlay.querySelector('.modal-header h2, [role="dialog"] h2, [role="dialog"] h3')?.textContent?.trim() || '';
    return { title, overlay };
  }
  return null;
}

function getModalCompanionCopy(title: string, stepNumber: number, totalSteps: number): string {
  if (title.includes('能力与扩展')) {
    return `内置能力可开关 6 项工具，MCP 扩展接外部服务，知识库与数据管个人资料；关闭即回第 ${stepNumber} / ${totalSteps} 步。`;
  }
  if (title.includes('模式')) {
    return `可调整学科提示词、AI 生成新模式或通过口令分享；关闭弹窗即回第 ${stepNumber} 步。`;
  }
  if (title.includes('错题')) {
    return `正在体验错题操作窗口，关闭弹窗即可回到第 ${stepNumber} 步继续导览。`;
  }
  return `正在浏览「${title || '功能弹窗'}」，关闭弹窗即可回到第 ${stepNumber} 步。`;
}

function computeCutout(el: HTMLElement | null, padding: number, vw: number, vh: number): CutoutRect | null {
  if (!el || typeof window === 'undefined') return null;
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return null;
  const left = Math.max(4, r.left - padding);
  const top = Math.max(4, r.top - padding);
  const right = Math.min(vw - 4, r.right + padding);
  const bottom = Math.min(vh - 4, r.bottom + padding);
  const width = Math.max(24, right - left);
  const height = Math.max(24, bottom - top);
  return { left, top, right, bottom, width, height };
}

function collectOpenPopoverCutouts(vw: number, vh: number): CutoutRect[] {
  if (typeof document === 'undefined' || import.meta.env.VITEST) return [];
  const seen = new Set<HTMLElement>();
  const results: CutoutRect[] = [];
  const nodes = Array.from(document.querySelectorAll<HTMLElement>(OPEN_POPOVER_SELECTOR));
  for (const el of nodes) {
    if (seen.has(el) || el.closest('.yansi-tour-root') || !isElementVisible(el)) continue;
    seen.add(el);
    const cut = computeCutout(el, 6, vw, vh);
    if (cut) results.push(cut);
  }
  return results;
}

function cutoutsEqual(a: CutoutRect[], b: CutoutRect[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i];
    const y = b[i];
    if (
      Math.abs(x.left - y.left) >= 2.5 ||
      Math.abs(x.top - y.top) >= 2.5 ||
      Math.abs(x.width - y.width) >= 2.5 ||
      Math.abs(x.height - y.height) >= 2.5
    ) {
      return false;
    }
  }
  return true;
}

function collectObstacleRects(excludeSelector: string): CutoutRect[] {
  if (typeof document === 'undefined') return [];
  const results: CutoutRect[] = [];
  const pet = findVisibleTarget('[data-tour="companion-pet-btn"]');
  if (pet && !excludeSelector.includes('companion-pet-btn')) {
    const r = pet.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      results.push({
        left: r.left - 8,
        top: r.top - 8,
        right: r.right + 8,
        bottom: r.bottom + 8,
        width: r.width + 16,
        height: r.height + 16,
      });
    }
  }
  const stats = findVisibleTarget('.course-detail-stats');
  if (stats && !excludeSelector.includes('course-detail-stats')) {
    const r = stats.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) {
      results.push({
        left: r.left - 6,
        top: r.top - 6,
        right: r.right + 6,
        bottom: r.bottom + 6,
        width: r.width + 12,
        height: r.height + 12,
      });
    }
  }
  return results;
}

function rectsOverlap(
  a: { left: number; top: number; right: number; bottom: number },
  b: { left: number; top: number; right: number; bottom: number },
): boolean {
  return !(a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top);
}

function computeTooltipLayout(
  cut: CutoutRect | null,
  prefer: TooltipPlacement | undefined,
  vw: number,
  vh: number,
  cardWidth: number,
  cardHeight: number,
  obstacles: CutoutRect[],
): { left: number; top: number; arrowSide: CaretSide; arrowOffset: number } {
  const isMobile = vw < 760;
  const margin = isMobile ? 10 : 14;
  const gap = isMobile ? 12 : 12;

  if (!cut) {
    return {
      left: Math.max(margin, Math.round((vw - cardWidth) / 2)),
      top: Math.max(margin, Math.round((vh - cardHeight) / 2)),
      arrowSide: 'none',
      arrowOffset: 24,
    };
  }

  const clampX = (x: number) => Math.max(margin, Math.min(vw - cardWidth - margin, x));
  const clampY = (y: number) => Math.max(margin, Math.min(vh - cardHeight - margin, y));
  const targetCx = (cut.left + cut.right) / 2;
  const targetCy = (cut.top + cut.bottom) / 2;

  const makeBox = (left: number, top: number, arrowSide: CaretSide) => {
    const box = { left, top, right: left + cardWidth, bottom: top + cardHeight };
    const arrowOffset =
      arrowSide === 'left' || arrowSide === 'right'
        ? Math.max(22, Math.min(cardHeight - 28, Math.round(targetCy - top)))
        : arrowSide === 'top' || arrowSide === 'bottom'
          ? Math.max(22, Math.min(cardWidth - 28, Math.round(targetCx - left)))
          : 24;
    return { ...box, left, top, arrowSide, arrowOffset };
  };

  if (isMobile) {
    const centeredX = clampX(Math.round((vw - cardWidth) / 2));
    if (cut.height > vh * 0.62) {
      const top = clampY(vh - cardHeight - 14);
      return { left: centeredX, top, arrowSide: 'none', arrowOffset: 24 };
    }
    const spaceAbove = cut.top - margin;
    const spaceBelow = vh - cut.bottom - margin;
    const preferTopFirst = cut.top > vh * 0.44 || spaceAbove >= spaceBelow;
    if (preferTopFirst && spaceAbove >= cardHeight + 6) {
      const topGap = Math.min(gap, Math.max(6, spaceAbove - cardHeight));
      return makeBox(centeredX, cut.top - cardHeight - topGap, 'bottom');
    }
    if (spaceBelow >= cardHeight + 6) {
      const botGap = Math.min(gap, Math.max(6, spaceBelow - cardHeight));
      return makeBox(centeredX, cut.bottom + botGap, 'top');
    }
    if (spaceAbove >= spaceBelow) {
      return makeBox(centeredX, Math.max(margin, cut.top - cardHeight - 6), 'bottom');
    }
    return makeBox(centeredX, clampY(cut.bottom + 6), 'top');
  }

  const avoidTopObstaclesX = (proposedLeft: number, topY: number) => {
    let left = clampX(proposedLeft);
    for (const obs of obstacles) {
      const box = { left, top: topY, right: left + cardWidth, bottom: topY + cardHeight };
      if (rectsOverlap(box, obs) && obs.left - cardWidth - 12 >= margin) {
        left = obs.left - cardWidth - 12;
      }
    }
    return clampX(left);
  };

  const adjustSideTopForObstacles = (leftX: number, proposedTop: number) => {
    let topY = clampY(proposedTop);
    for (const obs of obstacles) {
      const box = { left: leftX, top: topY, right: leftX + cardWidth, bottom: topY + cardHeight };
      if (rectsOverlap(box, obs) && obs.bottom < vh * 0.45) {
        const shifted = clampY(obs.bottom + 14);
        if (shifted > topY) {
          topY = shifted;
        }
      }
    }
    return topY;
  };

  const tryPlace = (mode: TooltipPlacement) => {
    if (mode === 'viewport-br') {
      const rightEdgeX = clampX(vw - cardWidth - 20);
      const raisedTop = clampY(vh - cardHeight - 122);
      const raisedBox = makeBox(rightEdgeX, raisedTop, 'none');
      const raisedClear =
        raisedTop >= cut.bottom + 16 && !obstacles.some(o => rectsOverlap(raisedBox, o));
      if (raisedClear) {
        return raisedBox;
      }
      return makeBox(rightEdgeX, clampY(vh - cardHeight - 20), 'none');
    }
    if (mode === 'viewport-tr') {
      const rightEdgeX = clampX(vw - cardWidth - 20);
      const topLeftX = avoidTopObstaclesX(rightEdgeX, 10);
      const topBox = makeBox(topLeftX, 10, 'none');
      const sideBox = makeBox(rightEdgeX, adjustSideTopForObstacles(rightEdgeX, 74), 'none');
      const sideBlocked = obstacles.some(o => rectsOverlap(sideBox, o));
      const topBlocked = rectsOverlap(topBox, cut) || obstacles.some(o => rectsOverlap(topBox, o));
      if (sideBlocked && !topBlocked) {
        return topBox;
      }
      return sideBox;
    }
    if (mode === 'right' && vw - cut.right >= cardWidth + gap + margin) {
      const leftX = cut.right + gap;
      return makeBox(leftX, adjustSideTopForObstacles(leftX, cut.top), 'left');
    }
    if (mode === 'left' && cut.left >= cardWidth + gap + margin) {
      const leftX = cut.left - cardWidth - gap;
      const baseTop =
        cut.top < 80 && obstacles.some(o => o.bottom < 96) ? Math.max(cut.top, 78) : cut.top;
      return makeBox(leftX, adjustSideTopForObstacles(leftX, baseTop), 'right');
    }
    if (mode === 'top-left' && cut.top >= cardHeight + 10) {
      const topGap = Math.min(gap, Math.max(6, cut.top - cardHeight - 6));
      const topY = Math.max(6, cut.top - cardHeight - topGap);
      const safeLeft = avoidTopObstaclesX(cut.left, topY);
      return makeBox(safeLeft, topY, 'bottom');
    }
    if (mode === 'top-right' && cut.top >= cardHeight + 10) {
      const topGap = Math.min(gap, Math.max(6, cut.top - cardHeight - 6));
      const topY = Math.max(6, cut.top - cardHeight - topGap);
      const safeLeft = avoidTopObstaclesX(cut.right - cardWidth, topY);
      return makeBox(safeLeft, topY, 'bottom');
    }
    if (mode === 'bottom-right' && vh - cut.bottom >= cardHeight + 10) {
      const bottomGap = Math.min(gap, Math.max(6, vh - cut.bottom - cardHeight - 6));
      return makeBox(clampX(cut.right - cardWidth), cut.bottom + bottomGap, 'top');
    }
    if (mode === 'bottom' && vh - cut.bottom >= cardHeight + 8) {
      const bottomGap = Math.min(gap, Math.max(6, vh - cut.bottom - cardHeight - 4));
      const safeLeft = avoidTopObstaclesX(cut.left, cut.bottom + bottomGap);
      return makeBox(safeLeft, cut.bottom + bottomGap, 'top');
    }
    if (mode === 'top' && cut.top >= cardHeight + 10) {
      const topGap = Math.min(gap, Math.max(6, cut.top - cardHeight - 6));
      const topY = Math.max(6, cut.top - cardHeight - topGap);
      const safeLeft = avoidTopObstaclesX(cut.left, topY);
      return makeBox(safeLeft, topY, 'bottom');
    }
    if (mode === 'inset-tr') {
      return makeBox(clampX(cut.right - cardWidth - 20), clampY(cut.top + 64), 'none');
    }
    if (mode === 'inset-br') {
      return makeBox(clampX(vw - cardWidth - 18), clampY(vh - cardHeight - 20), 'none');
    }
    return null;
  };

  const candidates: TooltipPlacement[] = [
    ...(prefer ? [prefer] : []),
    'right',
    'left',
    'viewport-br',
    'viewport-tr',
    'top-left',
    'top-right',
    'bottom-right',
    'bottom',
    'top',
    'inset-br',
  ];

  // Pass 1: completely avoid primary cutout and all obstacles (including open dropdowns & drawers)
  for (const c of candidates) {
    const pos = tryPlace(c);
    if (!pos) continue;
    if (c === 'inset-tr' || c === 'inset-br') continue;
    if (!rectsOverlap(pos, cut) && !obstacles.some(o => rectsOverlap(pos, o))) {
      return { left: pos.left, top: pos.top, arrowSide: pos.arrowSide, arrowOffset: pos.arrowOffset };
    }
  }
  // Pass 2: allow explicit overlay anchor while avoiding all obstacles
  for (const c of candidates) {
    const pos = tryPlace(c);
    if (!pos) continue;
    if (!obstacles.some(o => rectsOverlap(pos, o))) {
      return { left: pos.left, top: pos.top, arrowSide: pos.arrowSide, arrowOffset: pos.arrowOffset };
    }
  }
  for (const c of candidates) {
    const pos = tryPlace(c);
    if (pos) return { left: pos.left, top: pos.top, arrowSide: pos.arrowSide, arrowOffset: pos.arrowOffset };
  }
  return {
    left: clampX((vw - cardWidth) / 2),
    top: clampY(vh - cardHeight - 24),
    arrowSide: 'none',
    arrowOffset: 24,
  };
}

export function OnboardingGuideModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const maskId = useId().replace(/:/g, '');
  const [stepIndex, setStepIndex] = useState(0);
  const [vw, setVw] = useState(() => (typeof window !== 'undefined' ? window.innerWidth : 1280));
  const [vh, setVh] = useState(() => (typeof window !== 'undefined' ? window.innerHeight : 800));
  const [cutout, setCutout] = useState<CutoutRect | null>(null);
  const [popoverCutouts, setPopoverCutouts] = useState<CutoutRect[]>([]);
  const [openModalTitle, setOpenModalTitle] = useState<string | null>(null);
  const tooltipRef = useRef<HTMLDivElement>(null);
  const [tipSize, setTipSize] = useState({ width: 416, height: 260 });
  const advancingRef = useRef(false);
  const scrolledStepRef = useRef<string | null>(null);

  const phone = typeof document !== 'undefined' && !!document.querySelector('.yansi-handset');
  const original = TOUR_STEPS[stepIndex] || TOUR_STEPS[0];
  const step = phone ? PHONE_STEPS[stepIndex] || original : original;

  const finishTour = useCallback(() => {
    hapticSoft();
    markOnboardingSeen();
    clearTourFlags();
    window.dispatchEvent(new CustomEvent('canvas-close-ai-dock'));
    window.dispatchEvent(new CustomEvent('yansi-dot-close'));
    window.dispatchEvent(new CustomEvent('yansi-tour-navigate', { detail: { tab: 'assistant' } }));
    onClose();
  }, [onClose]);

  const dismissTour = useCallback(() => {
    hapticSoft();
    markOnboardingSeen();
    clearTourFlags();
    window.dispatchEvent(new CustomEvent('canvas-close-ai-dock'));
    window.dispatchEvent(new CustomEvent('yansi-dot-close'));
    onClose();
  }, [onClose]);

  const closeOpenModal = useCallback(() => {
    const modalInfo = detectOpenAppModal();
    if (!modalInfo) return;
    hapticTap();
    const closeBtn = modalInfo.overlay.querySelector<HTMLElement>(
      '.modal-header button, button[aria-label*="关闭"], button[aria-label="取消"]',
    );
    if (closeBtn) {
      closeBtn.click();
    } else {
      modalInfo.overlay.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    }
  }, []);

  const goToNext = useCallback(
    (clickedDirectly = false) => {
      if (advancingRef.current) return;
      advancingRef.current = true;
      hapticTap();
      step.onAdvance?.(clickedDirectly);
      if (stepIndex >= TOUR_STEPS.length - 1) {
        advancingRef.current = false;
        finishTour();
        return;
      }
      window.setTimeout(() => {
        setStepIndex(prev => Math.min(TOUR_STEPS.length - 1, prev + 1));
        advancingRef.current = false;
      }, clickedDirectly ? 180 : 120);
    },
    [step, stepIndex, finishTour],
  );

  const goToPrev = useCallback(() => {
    if (stepIndex <= 0) return;
    hapticTap();
    step.onBack?.();
    setStepIndex(prev => Math.max(0, prev - 1));
  }, [step, stepIndex]);

  useEffect(() => {
    if (open) {
      setStepIndex(0);
      setOpenModalTitle(null);
      setPopoverCutouts([]);
      advancingRef.current = false;
      scrolledStepRef.current = null;
      TOUR_STEPS[0].onEnter?.();
    } else {
      clearTourFlags();
      setOpenModalTitle(null);
      setPopoverCutouts([]);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    scrolledStepRef.current = null;
    step.onEnter?.();
  }, [open, step]);

  // Measure primary target, open secondary menus/drawers, and detect app modals seamlessly
  useEffect(() => {
    if (!open || typeof window === 'undefined') return;
    let disposed = false;
    let rafId = 0;
    let scheduledRaf = 0;
    let ro: ResizeObserver | null = null;
    let observedTarget: HTMLElement | null = null;

    const isFixedOrSticky = (el: HTMLElement | null) => {
      let cur: HTMLElement | null = el;
      while (cur && cur !== document.body) {
        const pos = window.getComputedStyle(cur).position;
        if (pos === 'fixed' || pos === 'sticky') return true;
        cur = cur.parentElement;
      }
      return false;
    };

    const updateMeasure = () => {
      if (disposed) return;
      const modalInfo = detectOpenAppModal();
      const nextModalTitle = modalInfo ? modalInfo.title : null;
      setOpenModalTitle(prev => (prev === nextModalTitle ? prev : nextModalTitle));
      if (modalInfo) return;

      const curVw = window.innerWidth;
      const curVh = window.innerHeight;
      setVw(curVw);
      setVh(curVh);
      const target = step.centerOnly ? null : findVisibleTarget(step.selector);
      if (ro && target !== observedTarget) {
        ro.disconnect();
        observedTarget = target;
        if (target) ro.observe(target);
      }
      if (target && scrolledStepRef.current !== step.id && typeof target.scrollIntoView === 'function') {
        const r = target.getBoundingClientRect();
        if (
          r.width > 0 &&
          (!isFixedOrSticky(target) || (phone && step.id==='course-ask-ai')) &&
          r.height <= curVh * 0.65 &&
          (r.top < 12 || r.bottom > curVh - (phone ? 96 : 12))
        ) {
          scrolledStepRef.current = step.id;
          target.scrollIntoView({ block: 'center', behavior: 'auto' });
        } else if (r.width > 0) {
          scrolledStepRef.current = step.id;
        }
      }
      const nextCut = step.centerOnly ? null : computeCutout(target, step.padding ?? 8, curVw, curVh);
      setCutout(prev => {
        if (!prev && !nextCut) return prev;
        if (
          prev &&
          nextCut &&
          Math.abs(prev.left - nextCut.left) < 2.5 &&
          Math.abs(prev.top - nextCut.top) < 2.5 &&
          Math.abs(prev.width - nextCut.width) < 2.5 &&
          Math.abs(prev.height - nextCut.height) < 2.5
        ) {
          return prev;
        }
        return nextCut;
      });
      const nextPopovers = step.centerOnly ? [] : collectOpenPopoverCutouts(curVw, curVh);
      setPopoverCutouts(prev => (cutoutsEqual(prev, nextPopovers) ? prev : nextPopovers));
    };

    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => {
        if (!scheduledRaf) {
          scheduledRaf = window.requestAnimationFrame(() => {
            scheduledRaf = 0;
            updateMeasure();
          });
        }
      });
    }

    updateMeasure();
    let ticks = 0;
    const poll = () => {
      if (disposed) return;
      updateMeasure();
      ticks += 1;
      if (ticks < 20) {
        rafId = window.requestAnimationFrame(poll);
      }
    };
    rafId = window.requestAnimationFrame(poll);
    // Re-measure after dock / companion pet CSS transitions finish (~340ms)
    const settledTimer = window.setTimeout(updateMeasure, 360);

    const scheduleMeasure = () => {
      if (disposed || scheduledRaf) return;
      scheduledRaf = window.requestAnimationFrame(() => {
        scheduledRaf = 0;
        updateMeasure();
      });
    };
    window.addEventListener('resize', scheduleMeasure);
    window.addEventListener('scroll', scheduleMeasure, true);
    const mo = new MutationObserver(scheduleMeasure);
    mo.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['class', 'style', 'aria-expanded', 'hidden'],
    });

    return () => {
      disposed = true;
      window.clearTimeout(settledTimer);
      window.cancelAnimationFrame(rafId);
      if (scheduledRaf) window.cancelAnimationFrame(scheduledRaf);
      window.removeEventListener('resize', scheduleMeasure);
      window.removeEventListener('scroll', scheduleMeasure, true);
      mo.disconnect();
      ro?.disconnect();
    };
  }, [open, step]);

  // Listen for direct user clicks on highlighted interactive targets
  useEffect(() => {
    if (!open || openModalTitle !== null || !step.clickTarget || typeof document === 'undefined') return;
    let boundEl: HTMLElement | null = null;
    const onTargetClick = () => {
      window.setTimeout(() => goToNext(true), 25);
    };

    const bind = () => {
      const el = findVisibleTarget(step.selector);
      if (el !== boundEl) {
        boundEl?.removeEventListener('click', onTargetClick);
        boundEl = el;
        boundEl?.addEventListener('click', onTargetClick);
      }
    };
    bind();
    const timer = window.setInterval(bind, 90);
    return () => {
      window.clearInterval(timer);
      boundEl?.removeEventListener('click', onTargetClick);
    };
  }, [open, openModalTitle, step, goToNext]);

  // Keyboard shortcuts (paused while an app modal is open so Escape closes that modal cleanly)
  useEffect(() => {
    if (!open || openModalTitle !== null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        dismissTour();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goToPrev();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, openModalTitle, dismissTour, goToPrev]);

  useLayoutEffect(() => {
    if (!open || openModalTitle !== null || !tooltipRef.current) return;
    const rect = tooltipRef.current.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      setTipSize(prev =>
        Math.abs(prev.width - rect.width) > 1.5 || Math.abs(prev.height - rect.height) > 1.5
          ? { width: rect.width, height: rect.height }
          : prev,
      );
    }
  }, [open, openModalTitle, stepIndex, step, vw, vh]);

  if (!open) return null;

  if (openModalTitle !== null) {
    const modalContent = (
      <div
        className="yansi-tour-root is-modal-companion"
        role="region"
        aria-label="弹窗导览指引"
      >
        <div className="yansi-tour-modal-bar">
          <div className="yansi-tour-modal-bar-copy">
            <div className="yansi-tour-modal-bar-head">
              <span className="yansi-tour-badge">
                <Sparkles size={12} />
                {`第 ${stepIndex + 1} / ${TOUR_STEPS.length} 步 · 正在浏览「${openModalTitle || '功能面板'}」`}
              </span>
            </div>
            <p>{getModalCompanionCopy(openModalTitle, stepIndex + 1, TOUR_STEPS.length)}</p>
          </div>
          <div className="yansi-tour-modal-bar-actions">
            <button type="button" className="button primary compact" onClick={closeOpenModal}>
              返回导览
            </button>
            <button type="button" className="yansi-tour-skip" onClick={dismissTour}>
              退出导览
              <X size={13} />
            </button>
          </div>
        </div>
      </div>
    );
    if (typeof document === 'undefined' || import.meta.env.VITEST) {
      return modalContent;
    }
    return createPortal(modalContent, document.body);
  }

  const isFirst = stepIndex === 0;
  const isLast = stepIndex === TOUR_STEPS.length - 1;
  const isMobile = phone || vw < 760;
  const maxCardW = isMobile
    ? Math.min(364, vw - 20)
    : vw < 1024
      ? Math.min(416, vw - 28)
      : vw >= 1200
        ? Math.min(step.compareCards?.length ? 548 : 480, vw - 28)
        : Math.min(step.compareCards?.length ? 500 : 448, vw - 28);
  const obstacles =
    isMobile || step.centerOnly ? [] : [...collectObstacleRects(step.selector), ...popoverCutouts];
  const tipLayout = computeTooltipLayout(
    cutout,
    step.preferPlacement,
    vw,
    vh,
    maxCardW,
    tipSize.height,
    obstacles,
  );

  const showDirectNextBtn = !step.clickTarget || !cutout;
  // Block background clicks ONLY on forced click-target steps or full-screen intro modal
  const blockBackgroundClicks = Boolean(step.clickTarget || step.centerOnly);
  const tipBox = {
    left: tipLayout.left,
    top: tipLayout.top,
    right: tipLayout.left + maxCardW,
    bottom: tipLayout.top + tipSize.height,
  };
  const hideTooltipForPopover =
    !isMobile &&
    popoverCutouts.length > 0 &&
    popoverCutouts.some(pop => rectsOverlap(tipBox, pop));

  // Suppress outer ring whenever a secondary dropdown/popover is open to avoid crossing border lines
  const showSingleRing = Boolean(cutout && popoverCutouts.length === 0);

  const content = (
    <div
      className="yansi-tour-root"
      role="dialog"
      aria-modal="false"
      aria-label="砚思 × 涵鹿 交互式新手导览"
    >
      {/* Full-viewport dark scrim with multi-hole spotlight cutout (primary + open menus/drawers) */}
      <svg className="yansi-tour-scrim" viewBox={`0 0 ${vw} ${vh}`} preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <mask id={maskId}>
            <rect x="0" y="0" width={vw} height={vh} fill="white" />
            {cutout && (
              <rect
                x={cutout.left}
                y={cutout.top}
                width={cutout.width}
                height={cutout.height}
                rx={step.radius ?? 14}
                fill="black"
              />
            )}
            {popoverCutouts.map((pop, idx) => (
              <rect
                key={`${idx}-${Math.round(pop.left)}-${Math.round(pop.top)}`}
                x={pop.left}
                y={pop.top}
                width={pop.width}
                height={pop.height}
                rx={12}
                fill="black"
              />
            ))}
          </mask>
        </defs>
        <rect x="0" y="0" width={vw} height={vh} fill="rgba(12, 11, 10, 0.64)" mask={`url(#${maskId})`} />
      </svg>

      {/* Only block outer region on forced click-target or center-card steps; informational steps stay 100% interactive */}
      {blockBackgroundClicks &&
        (cutout ? (
          <>
            <div className="yansi-tour-blocker" style={{ left: 0, top: 0, right: 0, height: cutout.top }} />
            <div className="yansi-tour-blocker" style={{ left: 0, top: cutout.bottom, right: 0, bottom: 0 }} />
            <div
              className="yansi-tour-blocker"
              style={{ left: 0, top: cutout.top, width: cutout.left, height: cutout.height }}
            />
            <div
              className="yansi-tour-blocker"
              style={{ left: cutout.right, top: cutout.top, right: 0, height: cutout.height }}
            />
          </>
        ) : (
          <div className="yansi-tour-blocker" style={{ inset: 0 }} />
        ))}

      {/* Subtle warm focus ring when spotlighting a single clean element */}
      {showSingleRing && cutout && (
        <div
          className={`yansi-tour-ring ${step.clickTarget ? 'is-pulse' : ''}`}
          style={{
            left: cutout.left,
            top: cutout.top,
            width: cutout.width,
            height: cutout.height,
            borderRadius: step.radius ?? 14,
          }}
          aria-hidden="true"
        />
      )}

      {/* Floating Xuan-Paper Coachmark Bubble */}
      {!hideTooltipForPopover && (
        <m.div
          ref={tooltipRef}
          key={step.id}
          className={phone ? "yansi-tour-tooltip phone-tour" : "yansi-tour-tooltip"}
          style={{ left: tipLayout.left, top: tipLayout.top, width: maxCardW }}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.14 }}
        >
          {tipLayout.arrowSide !== 'none' && (
            <span
              className={`yansi-tour-caret side-${tipLayout.arrowSide}`}
              style={
                tipLayout.arrowSide === 'left' || tipLayout.arrowSide === 'right'
                  ? { top: tipLayout.arrowOffset }
                  : { left: tipLayout.arrowOffset }
              }
              aria-hidden="true"
            />
          )}

          <div
            className="yansi-tour-chapters"
            style={{ gridTemplateColumns: `repeat(${CHAPTERS.length}, minmax(0, 1fr))` }}
            aria-label="导览章节进度"
          >
            {CHAPTERS.map((name, idx) => (
              <span
                key={name}
                title={name}
                className={`yansi-tour-chapter-seg ${
                  idx < step.chapterIndex ? 'passed' : idx === step.chapterIndex ? 'active' : ''
                }`}
              />
            ))}
          </div>

          <div className="yansi-tour-head">
            <div className="yansi-tour-badge-wrap">
              <span className="yansi-tour-badge">
                <Sparkles size={12} />
                {step.badge}
              </span>
              {!phone && <span className="yansi-tour-chapter-tag">{CHAPTERS[step.chapterIndex]}</span>}
            </div>
            <button type="button" className="yansi-tour-skip" onClick={dismissTour}>
              跳过
              <X size={13} />
            </button>
          </div>

          <div className="yansi-tour-body">
            <h3>{step.title}</h3>
            <p className="yansi-tour-desc">{step.summary}</p>

            {step.compareCards && step.compareCards.length > 0 && (
              <div className="yansi-tour-compare" role="region" aria-label="双智能体定位对比">
                {step.compareCards.map(card => (
                  <div key={card.name} className={`yansi-tour-compare-card is-${card.tone}`}>
                    <span className="yansi-tour-compare-role">{card.role}</span>
                    <strong>{card.name}</strong>
                    <p>{card.tagline}</p>
                  </div>
                ))}
              </div>
            )}

            {!!step.highlights.length && <ul className="yansi-tour-list">
              {step.highlights.map(item => (
                <li key={item.label}>
                  <CheckCircle2 size={14} className="yansi-tour-list-icon" aria-hidden="true" />
                  <div>
                    <strong>{item.label}</strong>
                    <span>：{item.detail}</span>
                  </div>
                </li>
              ))}
            </ul>}

            {step.actionHint && (
              <div className="yansi-tour-hint">
                <MousePointerClick size={14} />
                <span>{step.actionHint}</span>
              </div>
            )}

            {step.footerNote && <p className="yansi-tour-note">{step.footerNote}</p>}
          </div>

          <footer className="yansi-tour-foot">
            <div className="yansi-tour-dots" aria-hidden="true">
              {TOUR_STEPS.map((s, idx) => (
                <span
                  key={s.id}
                  className={`yansi-tour-dot ${idx === stepIndex ? 'active' : idx < stepIndex ? 'passed' : ''}`}
                />
              ))}
            </div>

            <div className="yansi-tour-actions">
              {!isFirst && (
                <button type="button" className="button secondary compact" onClick={goToPrev}>
                  <ArrowLeft size={13} />
                  上一步
                </button>
              )}
              {showDirectNextBtn ? (
                <button
                  type="button"
                  className="button primary compact"
                  onClick={() => goToNext(false)}
                >
                  <span>{step.nextLabel || (isLast ? '完成导览' : '下一步')}</span>
                  <ArrowRight size={13} />
                </button>
              ) : (
                <span className="yansi-tour-wait-pill">请点击高亮目标</span>
              )}
            </div>
          </footer>
        </m.div>
      )}
    </div>
  );

  if (typeof document === 'undefined' || import.meta.env.VITEST) {
    return content;
  }
  return createPortal(content, document.body);
}
