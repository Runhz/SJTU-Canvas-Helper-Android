import {useContext as useMobileContext} from 'react';
import {MobileModelContext,MobileModelPicker} from './MobileModelPicker';
import { useChatHistoryWindow, useStreamPreview } from './chatRender';
import { ChatWindow } from './ChatWindow';
import { EffortControl } from './EffortControl';
import { ChatIconHints } from './ChatIconHints';
import { ChatContextIndicator } from './ChatContextIndicator';
import { customChatModelIds, getChatModelConfig } from './chatModelRouting';
import { ConversationNote } from './StudyNotes';
import { LearningSkillPicker } from './LearningSkillPicker';
import { learningSkills, skillId, skillLabel, skillStarter } from './learningSkills';
import './learningSkills.css';
import './aiChatNativeMotion.css';
import { copyText } from './cloud/clipboard';
import { chatImages } from './chatHistory';
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { AnimatePresence } from 'motion/react';
import * as motionM from 'motion/react-m';
import {
  AlignLeft,
  ArrowDown,
  ArrowUp,
  BookOpenCheck,
  Bookmark,
  BookmarkCheck,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Compass,
  Copy,
  Edit3,
  Ellipsis,
  Eye,
  FileSpreadsheet,
  FileText,
  FlaskConical,
  Folder,
  FolderOpen,
  GitFork,
  History,
  Image as ImageIcon,
  ImagePlus,
  Layers,
  Lightbulb,
  LoaderCircle,
  Maximize2,
  Menu,
  Minimize2,
  MoreHorizontal,
  Paperclip,
  Pin,
  Play,
  Plus,
  Quote,
  RefreshCw,
  RotateCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  SquarePen,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  GENTLE_EASE,
  JELLY_BUTTON_TAP,
  rollMenu,
  JELLY_SEND_SPRING,
  JELLY_TAP,
  SOFT_SPRING,
} from './motionPresets';

const ComposerPopoverPresence = import.meta.env.VITEST ? Fragment : AnimatePresence;
const NativePopoverPresence = import.meta.env.VITEST
  ? Fragment
  : function NativePopoverPresenceImpl({ children }: { children: ReactNode }) {
      return isNativeRuntime() ? <AnimatePresence initial={false}>{children}</AnimatePresence> : <>{children}</>;
    };
import { buildSmartTitle, isGenericTitle } from './chatNaming';
import * as runtime from './runtime';
function isNativeRuntime() { return runtime.NATIVE; }
import { RichAnswer } from './DeferredAnswer';
import { ChatAnalysis, ChatTimeline } from './ChatAnalysis';
import { ChoicePicker } from './ChoicePicker';
import { Modal } from './Modal';
import { ImageCropper } from './ImageCropper';
import { BrandIcon } from './BrandIcon';
import { registerBackHandler } from './backStack';
import { hapticTap } from './haptics';
import { loadCloudSandboxConfig, validateCloudSandboxUrl } from './agent/cloudSandboxConfig';
import {
  loadPermissionMode,
  PERMISSION_MODE_META,
  savePermissionMode,
  type AgentPermissionMode,
} from './agent/agentPermissions';
import type { Assignment, Course } from './domain';
import {
  deleteConversation,
  forkConversation,
  listConversations,
  newConversation,
  rememberAssistantConversation,
  reuseDocumentPayload,
  saveConversation,
  savedPayload,
  sourceKey,
  type AiPayload,
  type Conversation,
} from './chatHistory';
import {
  chatJob,
  flushChats,
  markChatRead,
  patchChat,
  replyAgentApproval,
  sourceJob,
  startChat,
  stopChat,
  subscribeChat, runningConversations,
  viewChat,
  forgetChat,
} from './chatSession';
import { loadPresets, savePresets, type StudyTurn } from './studyAssist';
import { subtitleTime } from './study';
import { useStudyAi } from './StudyAiHub';
import './chatHistory.css';
import './studyChat.css';
import { cloudApi, loadZhiyuanOverrides, type ChatModelSource, type CloudChannel } from './cloud/cloudApi';
import { addCourseMistake } from './cloud/mistakeStore';
import {
  activeCloudPack,
  cloudModelSummary,
  dispatchForgeTask,
  emitDotReact,
  getActiveCustomModel,
  getCloudState,
  refreshAccountModel,
  isUsingSjtuGateway,
  refreshDotStatus,
  saveDotMemory,
  selectForgePreset,
  setCloudPendingContext,
  useCloudStore,
  type StudioTab,
} from './cloud/cloudStore';
import { deletePlaybook, savePlaybook, usePlaybooks } from './cloud/playbooks';

const chatModelSources: Record<ChatModelSource, string> = { sjtu: '致远一号', custom: '自定义 API' };
const sjtuChatChannels: Record<CloudChannel, string> = {
  auto: '智能分流',
  chat: '极速对话',
  reasoning: '深度推理',
  vision: '千问识图',
};

interface StudentWorkflow {
  id: string;
  slash: string;
  title: string;
  subtitle: string;
  skillId: string;
  prompt: string;
}

const STUDENT_WORKFLOWS: StudentWorkflow[] = [
  {
    id: 'homework-review',
    slash: '/作业体检',
    title: '交前作业体检',
    subtitle: '对照要求与公式验算逐条自查（不代写）',
    skillId: 'hint',
    prompt:
      '请担任我的「交前作业体检官」，先查询本课待交作业要求与限制，再核查我的思路或草稿图片；若有计算步骤请调用算力沙箱验算并指出边界疏漏（绝不代写整份答案，也不自动提交）：\n',
  },
  {
    id: 'lecture-rescue',
    slash: '/录播抢救',
    title: '录播极速抢救',
    subtitle: '精定位字幕切片与老师口头补充重点',
    skillId: 'explain',
    prompt:
      '请帮我从本课程讲义与课堂录播字幕中快速定位这个知识点的时间片与讲义页码，标出板书未写全的口头补充，先用直觉讲清：\n',
  },
  {
    id: 'interactive-lab',
    slash: '/交互实验',
    title: '交互式原理实验',
    subtitle: '生成可调参 HTML/SVG 原理小实验',
    skillId: 'intelligence-ui',
    prompt:
      '请生成一段自包含交互式 HTML/SVG 原理实验图解（带可拖动滑杆或对照参数），帮我直观看清现象随参数变化的规律：\n',
  },
  {
    id: 'exam-coach',
    slash: '/备考规划',
    title: '长程自适应备考',
    subtitle: '按时间预算排布薄弱考点与变式题',
    skillId: 'coach',
    prompt:
      '请根据我的可用备考时间预算与薄弱考点，先制定分步复习清单，再出 1 道同考点变式自测题：\n',
  },
];

type TriggerMode =
  | { type: 'slash'; query: string; start: number }
  | { type: 'mention'; query: string; start: number }
  | null;

type SlashEntry =
  | { kind: 'workflow'; workflow: StudentWorkflow }
  | { kind: 'capability'; id: string; slash: string; title: string; subtitle: string; starter: string }
  | { kind: 'skill'; id: string; title: string; subtitle: string };

const CAPABILITY_SLASH_STARTERS: Array<{
  id: string;
  slash: string;
  title: string;
  subtitle: string;
  starter: string;
}> = [
  {
    id: 'cap-research',
    slash: '/查论文',
    title: '科研文献检索',
    subtitle: '自主检索 arXiv / OpenAlex / CrossRef 文献与 DOI',
    starter: '请帮我检索近期高引学术论文并整理核心结论与来源链接：\n',
  },
  {
    id: 'cap-code',
    slash: '/源码对照',
    title: '论文公式 ↔ GitHub 源码',
    subtitle: '按需拉取目标源码行号并做维度验证',
    starter: '请拉取 GitHub 仓库 owner/repo 的目标源码文件，与公式逐行对照并检验张量维度：\n',
  },
  {
    id: 'cap-plot',
    slash: '/实验出图',
    title: '300 DPI 出图与三线表',
    subtitle: '基于上传/示范 CSV 生成 IEEE 图表与 LaTeX 表格',
    starter: '请分析我的实验 CSV 数据，绘制 300 DPI IEEE 风格对比图并生成 LaTeX 三线表：\n',
  },
  {
    id: 'cap-review',
    slash: '/审稿',
    title: 'Reviewer #2 三视角审稿',
    subtitle: '方法严谨 · 毒舌二号 · 导师叙事并行审阅文稿',
    starter: '请启动 Reviewer #2 三视角审稿模式，帮我拷打并整理可勾选修订清单：\n',
  },
];

type MentionEntry =
  | { kind: 'general'; id: string; title: string; subtitle: string }
  | { kind: 'teaching'; id: string; title: string; subtitle: string }
  | { kind: 'course'; course: Course }
  | { kind: 'configure'; id: string; title: string; subtitle: string };

function detectComposerTrigger(value: string): TriggerMode {
  const slashMatch = value.match(/(?:^|\s)\/([^\s]*)$/);
  if (slashMatch) {
    const tokenLen = slashMatch[1].length + 1;
    return { type: 'slash', query: slashMatch[1].toLowerCase(), start: value.length - tokenLen };
  }
  const mentionMatch = value.match(/(?:^|\s)@([^\s@]*)$/);
  if (mentionMatch) {
    const tokenLen = mentionMatch[1].length + 1;
    return { type: 'mention', query: mentionMatch[1].toLowerCase(), start: value.length - tokenLen };
  }
  return null;
}

async function fileToJpegDataUrl(file: File): Promise<string> {
  const rawUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('无法读取所选图片'));
    reader.readAsDataURL(file);
  });

  if (typeof Image === 'undefined' || typeof document === 'undefined') {
    if (/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(rawUrl)) return rawUrl;
    throw new Error('当前环境暂不支持图片编码');
  }

  return await new Promise<string>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      try {
        const maxSide = 1400;
        const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          if (/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(rawUrl)) resolve(rawUrl);
          else reject(new Error('无法转换所选图片格式'));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.86));
      } catch (e) {
        reject(e);
      }
    };
    img.onerror = () => {
      if (/^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(rawUrl)) resolve(rawUrl);
      else reject(new Error('图片格式暂不支持，请选择 PNG 或 JPG 图片'));
    };
    img.src = rawUrl;
  });
}

export function AiChat({
  context,
  payload,
  modelName,
  courses = [],
  embedded = false,
  onToggleDrawer,
  drawerOpen = false,
  onNewChat,
  onSelectConversation,
  onTime,
  onConfigure,
  onOpenModePacks,
  onOpenStudio,
  onOpenForgeQueue,
  injectedRequest,
  storageScope,
  open = true,
  onClose,
  onOpenInMain,
  onPlayback,
  docked = false,
  topBanner,
  recordingWorkspace = false,
  getTurnContext,
  onSaveRecordingAnswer,
}: {
  context: string;
  payload: AiPayload;
  modelName?: string;
  courses?: readonly Course[];
  assignments?: readonly Assignment[];
  embedded?: boolean;
  onToggleDrawer?: () => void;
  drawerOpen?: boolean;
  onNewChat?: () => void;
  onSelectConversation?: (row: Conversation) => void;
  onTime: (href: string, payload?: AiPayload) => void;
  onConfigure: () => void;
  onOpenModePacks?: () => void;
  onOpenStudio?: (tab: StudioTab) => void;
  onOpenForgeQueue?: () => void;
  injectedRequest?: { id: number; prompt: string } | null;
  storageScope?: string;
  open?: boolean;
  onClose?: () => void;
  onOpenInMain?: (conversationId: string) => void;
  onPlayback?: (payload: AiPayload, positionMs: number, play: boolean) => void;
  docked?: boolean;
  topBanner?: ReactNode;
  recordingWorkspace?: boolean;
  getTurnContext?: () => Record<string, unknown>;
  onSaveRecordingAnswer?: (kind: 'note' | 'mistake', args: { answer: string; question: string; payload: AiPayload; id: string }) => Promise<void>;
}) {
  const cloud = useCloudStore();
  const playbooks = usePlaybooks();
  const isCloudWeb = !runtime.NATIVE && cloud.online;
  const [savedMemIndex, setSavedMemIndex] = useState<number | null>(null);
  const [watchedMsgIndex, setWatchedMsgIndex] = useState<number | null>(null);
  const [savedPlaybookMsgIndex, setSavedPlaybookMsgIndex] = useState<number | null>(null);
  const [savedMistakeIndex, setSavedMistakeIndex] = useState<number | null>(null);
  const [recalledOpenIndex, setRecalledOpenIndex] = useState<number | null>(null);
  const [composerFocused, setComposerFocused] = useState(false);
  const [placeholderIdx, setPlaceholderIdx] = useState(0);
  const [composerDragOver, setComposerDragOver] = useState(false);
  const [droppedResearch, setDroppedResearch] = useState<{
    name: string;
    docId: string;
    fileType: 'csv' | 'md';
    content: string;
    previewMeta: string;
  } | null>(null);
  const researchUploadRef = useRef<HTMLInputElement>(null);
  const study = useStudyAi();
  const scope = storageScope || 'preview';

  const thinkingPrefKey = `yansi-thinking-pref:${scope}`;

  useEffect(() => {
    if (isCloudWeb && !cloud.dotStatus) {
      void refreshDotStatus();
    }
  }, [isCloudWeb, cloud.dotStatus]);

  const [conversation, setConversation] = useState(() =>
    newConversation(scope, context, payload),
  );
  const [loading, setLoading] = useState(!!storageScope);
  const [showHistory, setShowHistory] = useState(payload.args.history === true);
  const [records, setRecords] = useState<Conversation[]>([]);
  const [historyQuery, setHistoryQuery] = useState('');
  const [confirmDelete, setConfirmDelete] = useState('');
  const [error, setError] = useState('');
  const unsentQuestion = useRef<{ id: string; question: string }>();
  const [storageError, setStorageError] = useState('');
  const [dismissedErrorKey, setDismissedErrorKey] = useState('');
  const [presets, setPresets] = useState(() => loadPresets(scope));
  const [note, setNote] = useState(false);
  const [settings, setSettings] = useState(false);
  const [crop, setCrop] = useState(false);
  const [quote, setQuote] = useState<{ text: string; turn?: StudyTurn }>();
  const [expandedInput, setExpandedInput] = useState(false);
  const [composerMultiline, setComposerMultiline] = useState(false);
  const [entryNotice, setEntryNotice] = useState('');
  const pendingNotice = useRef('');
  const [, renderRevision] = useState(0);
  const [showSkills, setShowSkills] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [inChatSearchOpen, setInChatSearchOpen] = useState(false);
  const [inChatQuery, setInChatQuery] = useState('');
  const [editingMsgIndex, setEditingMsgIndex] = useState<number | null>(null);
  const [editingMsgText, setEditingMsgText] = useState('');
  const [msgMoreIndex, setMsgMoreIndex] = useState<number | null>(null);
  const [pillMenu, setPillMenu] = useState<'model' | 'workspace' | 'permission' | 'studio' | 'tools' | null>(null);
  const [permissionMode, setPermissionMode] = useState<AgentPermissionMode>(() => loadPermissionMode(scope));
  const popoverMotion = runtime.NATIVE
    ? {
        initial: { opacity: 0, y: 8, scale: 0.98 },
        animate: { opacity: 1, y: 0, scale: 1 },
        exit: { opacity: 0, y: 5, scale: 0.99, transition: { duration: 0.14, ease: 'easeOut' as const } },
        transition: { duration: 0.18, ease: GENTLE_EASE },
      }
    : rollMenu(true);
  useEffect(() => {
    setPermissionMode(loadPermissionMode(scope));
  }, [scope]);
  const [dismissedDraft, setDismissedDraft] = useState<string | null>(null);
  const [activeTriggerIndex, setActiveTriggerIndex] = useState(0);
  const [awayFromBottom, setAwayFromBottom] = useState(false);
  const [thinkingExpanded, setThinkingExpanded] = useState<boolean>(() => {
    try {
      return localStorage.getItem(thinkingPrefKey) !== 'collapsed';
    } catch {
      return false;
    }
  });
  const [copiedIndex, setCopiedIndex] = useState<number | null>(null);
  const [sendPulseKey, setSendPulseKey] = useState(0);

  const hydrated = useRef(!storageScope);
  const current = useRef(conversation);
  const mounted = useRef(true);
  const generation = useRef(0);
  const lastIntent = useRef('');
  const menuRef = useRef<HTMLDivElement>(null);
  const modeMenuRef = useRef<HTMLDivElement>(null);
  const msgMoreRef = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const inputWrapRef = useRef<HTMLDivElement>(null);
  const imageUpload = useRef<HTMLInputElement>(null);
  const messages = useRef<HTMLDivElement | null>(null);
  const stick = useRef(true);
  const scrollPosition = useRef(0);
  const saveTimer = useRef<ReturnType<typeof setTimeout>>();
  const copyTimer = useRef<ReturnType<typeof setTimeout>>();
  const handledInjectId = useRef<number>(0);
  const pendingTourSeedRef = useRef(false);
  const pendingDockSeedRef = useRef<'file' | 'recording' | null>(null);
  current.current = conversation;

  useEffect(() => {
    if (!injectedRequest || injectedRequest.id === handledInjectId.current) return;
    if (loading) return;
    handledInjectId.current = injectedRequest.id;
    ask(injectedRequest.prompt);
  }, [injectedRequest, loading]);

  useLayoutEffect(() => {
    const value = conversation.draft || '';
    const el = composer.current || inputWrapRef.current?.querySelector('textarea');
    if (el) {
      el.style.height = 'auto';
      const maxHeight = expandedInput ? 200 : 112;
      if (value) {
        el.style.height = `${Math.min(el.scrollHeight, maxHeight)}px`;
      }
    }
    if (!value.trim()) {
      setComposerMultiline(false);
      setExpandedInput(prev => (prev ? false : prev));
      return;
    }
    if (value.includes('\n')) {
      setComposerMultiline(true);
      return;
    }
    if (!el) {
      setComposerMultiline(false);
      return;
    }
    const measure = () => {
      const cs = getComputedStyle(el);
      const fontSize = parseFloat(cs.fontSize) || 14;
      const lh = parseFloat(cs.lineHeight) || fontSize * 1.55;
      const padY = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
      setComposerMultiline(el.scrollHeight > lh * 1.55 + padY + 4);
    };
    measure();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(measure);
      ro.observe(el);
      return () => ro.disconnect();
    }
  }, [conversation.draft, expandedInput]);

  const messageNode = useCallback((element: HTMLDivElement | null) => {
    if (!element && messages.current) scrollPosition.current = messages.current.scrollTop;
    messages.current = element;
    if (element) {
      element.scrollTop = stick.current ? element.scrollHeight : scrollPosition.current;
    }
  }, []);

  const job = chatJob(conversation.id);
  const [importing,setImporting]=useState(false);
  const uploadLock=useRef(false);
  const busy = job?.busy === true || importing;
  const activeTasks=runningConversations(scope).length+
    [...cloud.forgeTasks,...cloud.dotHandoffs].filter(t=>t.status==='running'||t.status==='queued').length;
  const localDocs = Array.isArray(conversation.payload.args.localDocs) ? conversation.payload.args.localDocs as {id:string;name:string}[] : [];
  const count = conversation.messages.length;
  const tail = conversation.messages[count - 1];
  const formattedTail = useStreamPreview(`${conversation.id}:${count}`, tail?.content || '', busy && open && tail?.role === 'assistant');
  const historyWindow = useChatHistoryWindow(conversation.id, count,
    inChatSearchOpen && !!inChatQuery.trim(), messages, stick, open && !showHistory);

  useEffect(() => {
    if (!open || note || settings || crop || showHistory || expandedInput) return;
    const quoteSelection = (event:Event) => {
      const article = event.target;
      if (!(article instanceof Element) || !messages.current?.contains(article)) return;
      const text = (event as CustomEvent<string>).detail;
      if (typeof text !== 'string' || !text.trim()) return;
    const index = Number(article?.getAttribute('data-message-index'));
    const turn =
      current.current.turns?.find(t => t.messageIndex === index) ||
      [...(current.current.turns || [])].reverse().find(t => t.messageIndex < index);
      setQuote({text:text.trim().slice(0,1500),turn});
      queueMicrotask(()=>composer.current?.focus());
    };
    document.addEventListener('yansi-quote-selection',quoteSelection);
    return ()=>document.removeEventListener('yansi-quote-selection',quoteSelection);
  }, [open, note, settings, crop, showHistory, expandedInput, conversation.id]);

  function persist(now = false) {
    if (!storageScope || !hydrated.current) return;
    const save = () => {
      saveTimer.current = undefined;
      if (
        !hydrated.current ||
        (!current.current.messages.length &&
          !current.current.draft &&
          !current.current.payload.args.screenshot &&
          !(
            Array.isArray(current.current.payload.args.documents) &&
            current.current.payload.args.documents.length
          ))
      ) {
        return;
      }
      void saveConversation(current.current, { streaming: Boolean(chatJob(current.current.id)?.busy) })
        .then(() => {
          if (mounted.current) setStorageError('');
        })
        .catch(() => {
          if (mounted.current) setStorageError('对话暂未保存，请检查可用空间');
        });
    };
    if (now) {
      clearTimeout(saveTimer.current);
      save();
    } else if (!saveTimer.current) {
      saveTimer.current = setTimeout(save, 500);
    }
  }

  function update(change: (row: Conversation) => Conversation, now = false) {
    const next = { ...change(current.current), updatedAt: Date.now() };
    current.current = patchChat(next);
    setConversation(current.current);
    if (!chatJob(next.id)) persist(now);
  }

  function select(row: Conversation) {
    persist(true);
    const next = chatJob(row.id)?.row || row;
    current.current = next;
    hydrated.current = true;
    setConversation(next);
    setShowHistory(false);
    setQuote(undefined);
    setCrop(false);
    setNote(false);
    setShowSkills(false);
    setMenuOpen(false);
    setMsgMoreIndex(null);
    setEditingMsgIndex(null);
    setInChatSearchOpen(false);
    setInChatQuery('');
    setPillMenu(null);
    setDismissedDraft(null);
    setError('');
    setEntryNotice('');
    setConfirmDelete('');
    setAwayFromBottom(false);
    stick.current = true;
  }

  function materials() {
    const origin = current.current;
    const ticket = generation.current;
    study.materials(origin.title, origin.payload, value => {
      if (!mounted.current) return;
      if (!hydrated.current || generation.current !== ticket || current.current.id !== origin.id) {
        setEntryNotice('对话已切换，未更改当前资料');
        return;
      }
      update(
        row => ({
          ...row,
          payload: savedPayload({
            ...value,
            args: {
              ...value.args,
              learningSkill: value.args.learningSkill ?? row.payload.args.learningSkill,
            },
          }),
          source: sourceKey(value),
        }),
        true,
      );
    });
  }

  const restoringModel = useRef(false);
  async function ask(question = current.current.draft) {
    if(uploadLock.current)return;
    const steer = chatJob(current.current.id)?.busy === true;
    const imageQuestion = typeof current.current.payload.args.screenshot === 'string' ? '请识别并解释这张图片。' : '';
    const nextQuestion = question.trim() || (!steer && localDocs.length ? '请阅读所附文档，分文件总结要点并注明出处和未能读取的部分。' : '') || (steer ? '' : current.current.followUps?.[0]) || imageQuestion;
    if (!nextQuestion || loading || restoringModel.current) return;
    if (isCloudWeb && current.current.modelSelection?.source === 'custom') {
      const origin = current.current;
      const selection = current.current.modelSelection;
      let config = getChatModelConfig(selection);
      let reason;
      if (!config) {
        const ticket = generation.current;
        const auth = getCloudState().authStatus;
        restoringModel.current = true;
        try {
          reason = await refreshAccountModel(auth);
        } finally {
          restoringModel.current = false;
        }
        if (!mounted.current || ticket !== generation.current || current.current.id !== origin.id ||
            current.current.draft !== origin.draft || current.current.modelSelection !== selection ||
            auth?.account?.tenant_id !== getCloudState().authStatus?.account?.tenant_id ||
            steer !== (chatJob(origin.id)?.busy === true)) return;
        config = getChatModelConfig(selection);
      }
      if (!config || (!selection.model && customChatModelIds(config).length === 0)) {
        unsentQuestion.current = { id: origin.id, question: nextQuestion };
        setError(config ? '自定义 API 尚未选择模型，请获取列表或填写模型 ID。'
          : reason === 'missing' ? '当前账号没有保存自定义 API 连接。对话仅保留了模型名，请配置 API。'
          : reason === 'login' ? '自定义 API 连接不可用，请登录原账号恢复或重新配置。'
          : '暂时无法恢复自定义 API 连接，请稍后重试。');
        return;
      }
    }
    hapticTap();
    setSendPulseKey(k => k + 1);
    setError('');
    setDismissedErrorKey('');
    setPillMenu(null);
    setDismissedDraft(null);
    stick.current = true;
    setAwayFromBottom(false);
    let row = current.current;
    if (getTurnContext && !quote?.turn) {
      row = { ...row, payload: { ...row.payload, args: { ...row.payload.args, ...getTurnContext() } } };
    }
    if (quote?.turn) {
      row = { ...row, payload: reuseDocumentPayload(quote.turn.payload, row.payload) };
    }
    if (current.current.payload.args.learningSkill) {
      row = {
        ...row,
        payload: {
          ...row.payload,
          args: {
            ...row.payload.args,
            learningSkill: current.current.payload.args.learningSkill,
          },
        },
      };
    }
    const q = quote ? `${nextQuestion}\n\n我引用的是：「${quote.text}」` : nextQuestion;
    try {
      startChat(row, q, { steer });
      unsentQuestion.current = undefined;
      if (embedded && !recordingWorkspace) rememberAssistantConversation(scope, row.id);
      setQuote(undefined);
      window.getSelection()?.removeAllRanges();
      setDroppedResearch(null);
    } catch (e) {
      unsentQuestion.current = { id: row.id, question: nextQuestion };
      setError(String(e).replace(/^Error:\s*/, ''));
    }
  }

  async function history() {
    persist(true);
    setPillMenu(null);
    setShowHistory(true);
    try {
      setRecords(await listConversations(scope));
    } catch {
      setStorageError('历史对话暂时无法读取');
    }
  }

  function setThinkingPreference(nextOpen: boolean) {
    setThinkingExpanded(nextOpen);
    try {
      localStorage.setItem(thinkingPrefKey, nextOpen ? 'open' : 'collapsed');
    } catch {
      /* Ignore storage quota issues in preview contexts. */
    }
  }

  useEffect(
    () =>
      subscribeChat(() => {
        const j = chatJob(current.current.id);
        if (j) {
          current.current = j.row;
          setConversation(j.row);
        }
        renderRevision(n => n + 1);
      }),
    [],
  );

  useEffect(() => {
    const removed = (event: Event) => {
      const detail = (event as CustomEvent).detail;
      if (detail?.scope !== scope || typeof detail.id !== 'string') return;
      setRecords(rows => rows.filter(row => row.id !== detail.id));
      if (current.current.id !== detail.id) return;
      clearTimeout(saveTimer.current);
      const row = newConversation(scope, current.current.title, current.current.payload);
      current.current = row;
      hydrated.current = true;
      setConversation(row);
      setShowHistory(false);
      setQuote(undefined);
      setCrop(false);
      setNote(false);
      setShowSkills(false);
      setError('');
      setEntryNotice('这段对话已删除，已打开新对话');
    };
    window.addEventListener('canvas-conversation-deleted', removed);
    return () => window.removeEventListener('canvas-conversation-deleted', removed);
  }, [scope]);

  const applyTourDemoRow = (row: Conversation): Conversation => {
    const nowTs = Date.now();
    const demoTrace = {
      pack: 'campus-teaching' as const,
      role: 'tutor' as const,
      route: 'cloud_sandbox' as const,
      steps: [],
      recalledMemories: [
        {
          id: 'tour-mem-1',
          content: '论文与实验报告配图默认采用 300 DPI IEEE 双栏规范，表格采用三线表对比超调量与调节时间',
          source: '个人记忆',
        },
      ],
      citations: [
        {
          title: '《自动控制原理》PID 积分饱和与二阶系统阻尼比笔记',
          source: '内置课程知识库 · AU3301',
        },
        {
          title: 'pid_step_response.csv（阶跃响应基准数据集）',
          source: '实验工作区',
        },
      ],
      tools: [
        {
          id: 'tour-tool-sandbox',
          name: 'sandbox_analyze',
          label: '云端沙箱 · PID 响应对比分析',
          authority: 'L2' as const,
          route: 'cloud_sandbox' as const,
          status: 'done' as const,
          durationMs: 340,
          summary: '已完成纯 P / 未调 PI / 整定 PID 超调量与 ±2% 调节时间指标汇总',
        },
      ],
      done: true,
    };
    const demoContent = [
      '已读取实验数据并应用你的 **300 DPI IEEE 分析规范**。在给定比例增益 $K_p = 4.0$ 附近，欠阻尼二阶系统的超调量与调节时间公式为：',
      '',
      '$$\\sigma\\% = e^{-\\frac{\\pi \\zeta}{\\sqrt{1 - \\zeta^2}}} \\times 100\\%, \\quad t_s(\\pm 2\\%) \\approx \\frac{4}{\\zeta \\omega_n}$$',
      '',
      '| 控制方案 | 超调量 $\\sigma\\%$ | 调节时间 $t_s$ | 稳态误差 |',
      '| --- | --- | --- | --- |',
      '| 纯 P ($K_p=4.0$) | 8.6% | 2.8 s | 9.1% |',
      '| 未调优 PI | 22.4% | 4.2 s | 0.0% |',
      '| 整定 PID（推荐） | **3.2%** | **1.4 s** | **0.0%** |',
      '',
      '> 小提示：后续任意回答中**选中文字**，点击「引用」即可继续追问。',
    ].join('\n');
    return {
      ...row,
      title: '自动控制原理 · PID 阶跃响应分析',
      messages: [
        {
          role: 'user',
          content: '按我之前记住的科研规范，分析 pid_step_response.csv 在 Kp = 4.0 下的超调公式并给出方案对比表。',
        },
        {
          role: 'assistant',
          content: demoContent,
          trace: demoTrace,
        },
      ],
      turns: [
        {
          id: 'tour-turn-1',
          messageIndex: 0,
          payload: row.payload,
          status: 'open',
          createdAt: nowTs,
        },
      ],
      followUps: ['解释微分先行为什么能压低超调？', '去抽查《计算机网络》错题本'],
      updatedAt: nowTs,
    };
  };

  const applyTourDockDemoRow = (row: Conversation, kind: 'file' | 'recording'): Conversation => {
    const nowTs = Date.now();
    if (kind === 'recording') {
      return {
        ...row,
        title: '网络层与路由算法 · 12:34 画面解析',
        messages: [
          {
            role: 'user',
            content: '12:34 这一页讲的「转发（Forwarding）」和「路由（Routing）」在路由器里分别是怎么分工的？',
          },
          {
            role: 'assistant',
            content: [
              '已结合 **12:34 当前课堂画面 OCR**（`CS3310 · CHAPTER 05 · Network layer = Forwarding + Routing`）与附近字幕为你拆解：',
              '',
              '1. **数据平面 · 转发（Forwarding）**：每台路由器本地完成，决定单个分组如何从**输入链路接口**交换到对应**输出链路接口**（纳秒级硬件查找转发表）。',
              '2. **控制平面 · 路由（Routing）**：全网协同计算，决定端到端从源主机到目的主机到底走哪条路径，算法算出的结果会下发生成转发表。',
              '',
              '> 这里与主「砚思」完全共享对话、长期记忆与模型设置；听懂后可直接点 **5 秒前续看** 接回老师讲解。',
            ].join('\n'),
            trace: {
              pack: 'campus-teaching' as const,
              role: 'tutor' as const,
              route: 'cloud_sandbox' as const,
              steps: [],
              recalledMemories: [
                {
                  id: 'tour-rec-mem',
                  content: '偏好先用直觉类比再落到控制面/数据面分工，并保留课堂时间点对照',
                  source: '共享个人记忆',
                },
              ],
              citations: [
                {
                  title: '《计算机网络 第 5 讲》12:34 课件画面与字幕上下文',
                  source: '录播时间戳定位 · 12:34',
                },
              ],
              tools: [],
              done: true,
            },
          },
        ],
        turns: [
          {
            id: 'tour-dock-rec-1',
            messageIndex: 0,
            payload: row.payload,
            status: 'open',
            createdAt: nowTs,
          },
        ],
        followUps: ['从 12:29 续看 5 秒巩固这段', '用转发表例子再讲一遍'],
        updatedAt: nowTs,
      };
    }
    return {
      ...row,
      title: '第 5 讲 · 网络层.pdf · 随课问答',
      messages: [
        {
          role: 'user',
          content: '帮我提炼《第 5 讲 · 网络层.pdf》中「转发表与最长前缀匹配」的核心考点和常见坑。',
        },
        {
          role: 'assistant',
          content: [
            '已关联课件 **《第 5 讲 · 网络层.pdf》（第 12 页）** 关键定义与你的共享学习偏好：',
            '',
            '- **核心规则**：路由器匹配目的 IP 时不按表项出现顺序，而是比较所有前缀命中项，取 **子网掩码位数最多（最长前缀 LPM）** 的那一条。',
            '- **易错边界**：聚合路由（如 `/22`）与明细路由（如 `/24`）同时存在时，只有优先匹配 `/24` 才不会把子网流量导错口。',
            '',
            '> 右上角点 **↗** 可一键将这段会话带去「砚思」主窗口继续深聊。',
          ].join('\n'),
          trace: {
            pack: 'campus-teaching' as const,
            role: 'tutor' as const,
            route: 'cloud_sandbox' as const,
            steps: [],
            citations: [
              {
                title: '第 5 讲 · 网络层.pdf · 第 12 页（最长前缀匹配）',
                source: '当前课件直读',
              },
            ],
            tools: [],
            done: true,
          },
        },
      ],
      turns: [
        {
          id: 'tour-dock-file-1',
          messageIndex: 0,
          payload: row.payload,
          status: 'open',
          createdAt: nowTs,
        },
      ],
      followUps: ['出一道最长前缀匹配自测题', '把易混淆点收进错题本'],
      updatedAt: nowTs,
    };
  };

  useEffect(() => {
    if (!embedded) return;
    const onTourSeedChat = () => {
      if (!hydrated.current) {
        pendingTourSeedRef.current = true;
        return;
      }
      if (current.current.messages.length > 0 || chatJob(current.current.id)?.busy) return;
      (window as { __yansiTourWantSeedChat?: boolean }).__yansiTourWantSeedChat = false;
      pendingTourSeedRef.current = false;
      setShowHistory(false);
      update(applyTourDemoRow, false);
    };
    window.addEventListener('yansi-tour-seed-chat', onTourSeedChat);
    return () => window.removeEventListener('yansi-tour-seed-chat', onTourSeedChat);
  }, [embedded]);

  useEffect(() => {
    if (embedded || !open) return;
    const onTourSeedDock = (ev: Event) => {
      const kind = (ev as CustomEvent<{ kind?: 'file' | 'recording' }>).detail?.kind || 'file';
      if (!hydrated.current) {
        pendingDockSeedRef.current = kind;
        return;
      }
      if (current.current.messages.length > 0 || chatJob(current.current.id)?.busy) return;
      (window as { __yansiTourWantSeedDock?: 'file' | 'recording' | null }).__yansiTourWantSeedDock = null;
      pendingDockSeedRef.current = null;
      setShowHistory(false);
      update(row => applyTourDockDemoRow(row, kind), false);
    };
    window.addEventListener('yansi-tour-seed-dock', onTourSeedDock);
    return () => window.removeEventListener('yansi-tour-seed-dock', onTourSeedDock);
  }, [embedded, open]);

  useEffect(() => {
    persist(true);
    hydrated.current = false;
    setEntryNotice(pendingNotice.current || '');
    pendingNotice.current = '';
    setCrop(false);
    setNote(false);
    setShowSkills(false);
    setMenuOpen(false);
    setMsgMoreIndex(null);
    setEditingMsgIndex(null);
    setInChatSearchOpen(false);
    setInChatQuery('');
    setPillMenu(null);
    setDismissedDraft(null);
    let active = true;
    const ticket = ++generation.current;
    setLoading(!!storageScope);
    void (async () => {
      try {
        const rows = storageScope ? await listConversations(scope) : [];
        if (!active || ticket !== generation.current) return;
        const requested =
          typeof payload.args.conversationId === 'string' ? payload.args.conversationId : '';
        const fresh = payload.args.newChat === true;
        const running = fresh
          ? undefined
          : requested
            ? chatJob(requested)
            : sourceJob(scope, sourceKey(payload));
        const stored = fresh
          ? undefined
          : requested
            ? rows.find(r => r.id === requested)
            : rows.find(r => r.source === sourceKey(payload));
        const live = running?.row.scope === scope ? running.row : undefined;
        const existing =
          live && (!stored || live.id === stored.id || live.updatedAt >= stored.updatedAt)
            ? live
            : stored;
        let row = existing || newConversation(scope, context, payload);
        const missing = !!requested && !existing;
        if (missing) setEntryNotice('原对话已删除或不可用，已打开新对话');
        if (existing && isGenericTitle(row.title)) {
          const firstQuestion = row.messages.find(message => message.role === 'user')?.content?.trim() || '';
          const firstAnswer = row.messages.find(message => message.role === 'assistant')?.content?.trim() || '';
          if (firstQuestion) {
            row = {
              ...row,
              title: buildSmartTitle({
                question: firstQuestion,
                answer: firstAnswer,
                payload: row.payload,
                currentTitle: row.title,
              }),
            };
          }
        }
        if (payload.args.history !== true && !requested) {
          const moved = row.payload.args.positionMs !== payload.args.positionMs;
          const incoming = reuseDocumentPayload(payload, row.payload);
          if (payload.args.learningSkill === undefined && row.payload.args.learningSkill) {
            incoming.args.learningSkill = row.payload.args.learningSkill;
          }
          if (
            incoming.args.screenshot &&
            row.turns?.some(t =>
              incoming.args.attachmentId
                ? t.payload.args.attachmentId === incoming.args.attachmentId
                : t.payload.args.screenshot === incoming.args.screenshot &&
                  t.payload.args.positionMs === incoming.args.positionMs,
            )
          ) {
            delete incoming.args.screenshot;
            delete incoming.args.images;
          }
          row = {
            ...row,
            payload: incoming,
            title: !isGenericTitle(row.title) && isGenericTitle(context) ? row.title : context,
            ...(payload.args.readMode === 'full' ? { readMode: 'full' } : {}),
            ...(moved ? { followUps: [] } : {}),
          };
          row = patchChat(row);
        }
        if (typeof payload.args.turnId === 'string') {
          const t = row.turns?.find(item => item.id === payload.args.turnId);
          if (t) {
            const restored = reuseDocumentPayload(t.payload, row.payload);
            const args = { ...restored.args };
            delete args.screenshot;
            delete args.images;
            row = { ...row, payload: { ...restored, args } };
          }
        }
        const wantTourSeed =
          pendingTourSeedRef.current ||
          Boolean((window as { __yansiTourWantSeedChat?: boolean }).__yansiTourWantSeedChat);
        if (embedded && wantTourSeed && row.messages.length === 0 && !chatJob(row.id)?.busy) {
          row = patchChat(applyTourDemoRow(row));
          pendingTourSeedRef.current = false;
          (window as { __yansiTourWantSeedChat?: boolean }).__yansiTourWantSeedChat = false;
        }
        const wantDockKind =
          pendingDockSeedRef.current ||
          (typeof window !== 'undefined'
            ? (window as { __yansiTourWantSeedDock?: 'file' | 'recording' | null }).__yansiTourWantSeedDock ||
              null
            : null);
        if (!embedded && open && wantDockKind && row.messages.length === 0 && !chatJob(row.id)?.busy) {
          row = patchChat(applyTourDockDemoRow(row, wantDockKind));
          pendingDockSeedRef.current = null;
          (window as { __yansiTourWantSeedDock?: 'file' | 'recording' | null }).__yansiTourWantSeedDock = null;
        }
        current.current = row;
        hydrated.current = true;
        setConversation(row);
        setRecords(rows);
        setShowHistory(payload.args.history === true);
        setLoading(false);
        setQuote(undefined);
        const initial = payload.args.initialQuestion;
        const intent = String(payload.args.intentId || initial || '');
        if (!missing && typeof initial === 'string' && initial && intent !== lastIntent.current && !chatJob(row.id)?.busy) {
          lastIntent.current = intent;
          startChat(row, initial);
        }
      } catch {
        if (active && ticket === generation.current) {
          const row = newConversation(scope, context, payload);
          current.current = row;
          hydrated.current = true;
          setConversation(row);
          setLoading(false);
          setStorageError('历史读取失败，已打开新对话；旧记录未删除');
        }
      }
    })();
    return () => {
      active = false;
      generation.current++;
    };
  }, [payload, context, scope]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      flushChats();
      if (!chatJob(current.current.id)?.busy) persist(true);
      mounted.current = false;
      clearTimeout(saveTimer.current);
      clearTimeout(copyTimer.current);
    };
  }, []);

  useEffect(() => {
    if (!open) {
      flushChats();
      persist(true);
    }
  }, [open]);

  useEffect(() => {
    if (open && stick.current && messages.current) {
      messages.current.scrollTop = messages.current.scrollHeight;
    }
  }, [conversation.messages, open, showHistory]);

  useEffect(() => viewChat(conversation.id, open), [conversation.id, open]);
  useEffect(() => {
    if (embedded && !recordingWorkspace && open && !loading && conversation.scope === scope && (conversation.messages.length || conversation.draft)) {
      rememberAssistantConversation(scope, conversation.id);
    }
  }, [embedded, recordingWorkspace, open, loading, scope, conversation.id, conversation.scope, conversation.messages.length, conversation.draft]);
  useEffect(() => {
    if (open && !busy) markChatRead(conversation.id);
  }, [open, busy, conversation.id]);

  const classroom =
    typeof conversation.payload.args.resourceId === 'string' &&
    typeof conversation.payload.args.positionMs === 'number';

  const detectedTrigger = useMemo(() => {
    if (busy || loading) return null;
    if (dismissedDraft !== null && dismissedDraft === conversation.draft) return null;
    return detectComposerTrigger(conversation.draft);
  }, [busy, loading, conversation.draft, dismissedDraft]);

  const slashItems = useMemo<SlashEntry[]>(() => {
    if (detectedTrigger?.type !== 'slash') return [];
    const q = detectedTrigger.query;
    const capMatches: SlashEntry[] =
      isCloudWeb && !classroom
        ? CAPABILITY_SLASH_STARTERS.filter(
            c =>
              !q ||
              c.slash.toLowerCase().includes(q) ||
              c.title.toLowerCase().includes(q) ||
              c.subtitle.toLowerCase().includes(q),
          ).map(c => ({ kind: 'capability', ...c }))
        : [];
    const wfMatches: SlashEntry[] = STUDENT_WORKFLOWS.filter(
      wf =>
        !q ||
        wf.slash.toLowerCase().includes(q) ||
        wf.title.toLowerCase().includes(q) ||
        wf.subtitle.toLowerCase().includes(q),
    ).map(workflow => ({ kind: 'workflow', workflow }));

    const skillMatches: SlashEntry[] = learningSkills
      .filter(
        s =>
          !q ||
          s.id.toLowerCase().includes(q) ||
          s.title.toLowerCase().includes(q) ||
          s.description.toLowerCase().includes(q),
      )
      .slice(0, 6)
      .map(s => ({
        kind: 'skill',
        id: s.id,
        title: s.title,
        subtitle: s.description,
      }));
    return [...capMatches, ...wfMatches, ...skillMatches].slice(0, 8);
  }, [detectedTrigger, isCloudWeb, classroom]);

  const mentionItems = useMemo<MentionEntry[]>(() => {
    if (detectedTrigger?.type !== 'mention') return [];
    const q = detectedTrigger.query;
    const items: MentionEntry[] = [
      {
        kind: 'general',
        id: 'general',
        title: '不使用工作区（通用模式）',
        subtitle: '纯通用内核 · 不绑定单门课程资料',
      },
      {
        kind: 'teaching',
        id: 'campus-teaching',
        title: '交大教学工作区（全部课程）',
        subtitle: '挂载课程检索、讲义与录播工具',
      },
      ...courses.map(course => ({ kind: 'course' as const, course })),
      {
        kind: 'configure',
        id: 'configure',
        title: '切换 / 配置模型服务',
        subtitle: '打开模型地址与云端沙箱配置',
      },
    ];
    return items
      .filter(item => {
        if (!q) return true;
        if (item.kind === 'course') {
          return (
            item.course.name.toLowerCase().includes(q) ||
            item.course.code.toLowerCase().includes(q)
          );
        }
        return (
          item.title.toLowerCase().includes(q) ||
          item.subtitle.toLowerCase().includes(q)
        );
      })
      .slice(0, 8);
  }, [detectedTrigger, courses]);

  const triggerItemCount =
    detectedTrigger?.type === 'slash' ? slashItems.length : mentionItems.length;

  useEffect(() => {
    setActiveTriggerIndex(0);
  }, [detectedTrigger?.type, detectedTrigger?.query]);

  useEffect(() => {
    if (!menuOpen && !modeMenuOpen && msgMoreIndex === null) return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (menuOpen && !menuRef.current?.contains(target)) setMenuOpen(false);
      if (modeMenuOpen && !modeMenuRef.current?.contains(target)) setModeMenuOpen(false);
      if (msgMoreIndex !== null && !msgMoreRef.current?.contains(target)) setMsgMoreIndex(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
        setModeMenuOpen(false);
        setMsgMoreIndex(null);
      }
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen, modeMenuOpen, msgMoreIndex]);

  useEffect(() => {
    if (!open) return;
    return registerBackHandler(50, () => {
      if (document.querySelector('.modal-overlay:not([aria-hidden="true"])')) return false;
      if (msgMoreIndex !== null) {
        setMsgMoreIndex(null);
        return true;
      }
      if (modeMenuOpen) {
        setModeMenuOpen(false);
        return true;
      }
      if (menuOpen) {
        setMenuOpen(false);
        return true;
      }
      if (editingMsgIndex !== null) {
        setEditingMsgIndex(null);
        return true;
      }
      if (inChatSearchOpen) {
        setInChatSearchOpen(false);
        setInChatQuery('');
        return true;
      }
      if (quote) {
        window.getSelection()?.removeAllRanges();
        setQuote(undefined);
        return true;
      }
      if (pillMenu) {
        setPillMenu(null);
        return true;
      }
      if (detectedTrigger && triggerItemCount > 0) {
        setDismissedDraft(current.current.draft);
        return true;
      }
      if (showHistory) {
        setShowHistory(false);
        return true;
      }
      return false;
    });
  }, [open, msgMoreIndex, menuOpen, editingMsgIndex, inChatSearchOpen, quote, pillMenu, detectedTrigger, triggerItemCount, showHistory]);

  const CLOUD_PLACEHOLDERS = [
    '向砚思提问，如：对实验 CSV 画 300 DPI IEEE 对比图与三线表…',
    '试着说：帮我抽查《计算机网络》错题本里的薄弱点…',
    '试着说：用 Reviewer #2 三视角拷打并润色我的摘要…',
    '试着说：帮我检索近两年关于 LoRA 剪枝的代表论文…',
  ];
  const isEmptyCloudHome = Boolean(
    embedded && !runtime.NATIVE && !classroom && !conversation.messages.length && !loading,
  );
  const showCloudModeSelector = !runtime.NATIVE && !classroom;

  useEffect(() => {
    if (!open || !isEmptyCloudHome || composerFocused || conversation.draft || import.meta.env.VITEST) return;
    const timer = window.setInterval(() => {
      if (!document.hidden) setPlaceholderIdx(prev => (prev + 1) % CLOUD_PLACEHOLDERS.length);
    }, 4500);
    return () => window.clearInterval(timer);
  }, [open, isEmptyCloudHome, composerFocused, Boolean(conversation.draft)]);

  const turnsByMessage = useMemo(() => {
    const rows = conversation.turns || [];
    const byIndex = new Map<number, typeof rows[number]>();
    for (const turn of rows) {
      if (!byIndex.has(turn.messageIndex)) byIndex.set(turn.messageIndex, turn);
    }
    let latest: typeof rows[number] | undefined;
    return conversation.messages.map((message, index) => {
      const exact = byIndex.get(index);
      if (exact) latest = exact;
      return exact ?? (message.role === 'assistant' ? latest : undefined);
    });
  }, [conversation.turns, conversation.messages]);

  useEffect(()=>{
    if(!runtime.NATIVE){
      let previous=window.innerHeight;
      const onResize=()=>{
        const current=window.innerHeight;
        if(current-previous>125&&composer.current===document.activeElement)composer.current?.blur();
        previous=current;
      };
      window.addEventListener('resize',onResize);
      return()=>window.removeEventListener('resize',onResize);
    }
    const root=document.documentElement;
    const readHeight=()=>Math.round(window.visualViewport?.height??window.innerHeight);
    let previousHeight=readHeight();
    let previousWidth=window.innerWidth;
    let maxHeight=previousHeight;
    const syncKeyboardState=()=>{
      const current=readHeight();
      const width=window.innerWidth;
      if(Math.abs(width-previousWidth)>=40){
        maxHeight=current;
        previousWidth=width;
        previousHeight=current;
        root.classList.remove('yansi-soft-keyboard-open');
        return;
      }
      if(current>maxHeight)maxHeight=current;
      const focused=composer.current!==null&&composer.current===document.activeElement;
      if(focused&&(maxHeight-current)>120){
        root.classList.add('yansi-soft-keyboard-open');
      }else if(current>=maxHeight-90||(current-previousHeight)>120){
        root.classList.remove('yansi-soft-keyboard-open');
        if(focused&&document.visibilityState==='visible'&&(current-previousHeight)>120){
          composer.current?.blur();
          window.dispatchEvent(new CustomEvent('canvas-composer-resize-restore'));
        }
      }
      previousHeight=current;
      previousWidth=width;
    };
    const onFocusOut=()=>{
      window.setTimeout(()=>{
        if(composer.current!==document.activeElement)root.classList.remove('yansi-soft-keyboard-open');
      },80);
    };
    const onFocusIn=()=>{
      window.setTimeout(syncKeyboardState,80);
    };
    window.addEventListener('resize',syncKeyboardState);
    window.visualViewport?.addEventListener('resize',syncKeyboardState);
    document.addEventListener('focusout',onFocusOut,true);
    document.addEventListener('focusin',onFocusIn,true);
    return()=>{
      window.removeEventListener('resize',syncKeyboardState);
      window.visualViewport?.removeEventListener('resize',syncKeyboardState);
      document.removeEventListener('focusout',onFocusOut,true);
      document.removeEventListener('focusin',onFocusIn,true);
      root.classList.remove('yansi-soft-keyboard-open');
    };
  },[]);
  const [nativeRenderedOpen, setNativeRenderedOpen] = useState(open);
  const [nativeClosingWindow, setNativeClosingWindow] = useState(false);
  useEffect(() => {
    if (!runtime.NATIVE) return;
    if (open) {
      setNativeRenderedOpen(true);
      setNativeClosingWindow(false);
      return;
    }
    if (!nativeRenderedOpen) return;
    const node = messages.current;
    if (node) scrollPosition.current = node.scrollTop;
    stick.current = false;
    if (import.meta.env.VITEST) {
      setNativeRenderedOpen(false);
      return;
    }
    setNativeClosingWindow(true);
    const timer = window.setTimeout(() => {
      setNativeRenderedOpen(false);
      setNativeClosingWindow(false);
    }, 170);
    return () => window.clearTimeout(timer);
  }, [open, nativeRenderedOpen]);
  useEffect(() => {
    if (!nativeClosingWindow) return;
    document.body.classList.add('yansi-ai-window-closing');
    return () => document.body.classList.remove('yansi-ai-window-closing');
  }, [nativeClosingWindow]);
  const mobileService=useMobileContext(MobileModelContext)?.account;
  const strength=({low:'低',medium:'中',high:'高',xhigh:'极高'} as Record<string,string>)[mobileService?.reasoningEffort||''];
  if (runtime.NATIVE ? !nativeRenderedOpen : !open) return null;

  const turns = conversation.turns || [];
  const lastTurn = turns[turns.length - 1];
  const followUps = conversation.followUps || [];
  const suggestion = followUps[0];
  const hasDraftInput = Boolean(conversation.draft.trim() || conversation.payload.args.screenshot || (!busy && localDocs.length));
  const modelSelection = conversation.modelSelection;
  const modelSource = modelSelection?.source ?? (isUsingSjtuGateway() ? 'sjtu' : 'custom');
  const sjtuChannel = modelSelection?.source === 'sjtu' ? modelSelection.channel : cloud.channel;
  const customConfig = loadZhiyuanOverrides('custom');
  const customModel = modelSelection?.source === 'custom' ? modelSelection.model
    : modelSource === 'custom' && customConfig?.customModel ? getActiveCustomModel() || '' : '';
  const customIds = [...new Set([...customChatModelIds(customConfig), ...(customModel ? [customModel] : [])])];
  const customProfile = customModel ? customConfig?.modelProfiles?.[customModel] : undefined;
  const effortLevels = customConfig?.modelCatalog?.find(item=>item.id===customModel)?.reasoning_efforts;
  const effortAvailable = customProfile?.thinkingProtocol==='openai' ||
    (effortLevels?.length && (!customProfile || customProfile.thinkingProtocol==='provider'));
  const modelLabel = modelSelection?.source === 'sjtu'
    ? `致远 · ${sjtuChatChannels[sjtuChannel]}`
    : modelSource === 'custom' ? `自定义 · ${customModel || '智能选择'}${customConfig ? '' : '（待连接）'}` : cloudModelSummary();
  const favorites = presets.filter(p => p.favorite).slice(0, 3);
  const sourceManifest = Array.isArray(conversation.payload.args.sourceManifest)
    ? (conversation.payload.args.sourceManifest as {
        kind: string;
        id: string;
        title: string;
        coverage?: string;
        pages?: number[];
        fromMs?: number;
        toMs?: number;
        positionMs?: number;
      }[])
    : [];
  const activeSkill = skillId(conversation.payload.args.learningSkill);
  const agentPack =
    conversation.payload.args.agentPack === 'general' ? 'general' : 'campus-teaching';
  const boundCourseId =
    typeof conversation.payload.args.courseId === 'string'
      ? conversation.payload.args.courseId
      : '';
  const boundCourseName =
    (typeof conversation.payload.args.workspaceCourseName === 'string' &&
      conversation.payload.args.workspaceCourseName) ||
    courses.find(c => c.id === boundCourseId)?.name ||
    '';

  const workspaceLabel =
    agentPack === 'general'
      ? '不使用工作区'
      : boundCourseName
        ? boundCourseName
        : '交大教学工作区';

  const sandboxCfg = loadCloudSandboxConfig(scope);
  const cloudReady =
    sandboxCfg.enabled && Boolean(sandboxCfg.url.trim()) && !validateCloudSandboxUrl(sandboxCfg.url);

  const visibleRecords = records.filter(
    row =>
      (payload.args.history !== true ||
        payload.mode !== 'materials' ||
        row.source === sourceKey(payload)) &&
      `${row.title}\n${row.draft}\n${row.messages.map(m => m.content).join('\n')}`
        .toLocaleLowerCase()
        .includes(historyQuery.trim().toLocaleLowerCase()),
  );

  function mark(turn: StudyTurn, status: StudyTurn['status']) {
    hapticTap();
    update(
      row => ({
        ...row,
        turns: row.turns?.map(t =>
          t.id === turn.id ? { ...t, status: t.status === status ? 'open' : status } : t,
        ),
      }),
      true,
    );
  }

  async function copyAnswer(index: number, content: string) {
    hapticTap();
    const copied = await copyText(content);
    if (copied || typeof navigator !== 'undefined') {
      setCopiedIndex(index);
      clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => {
        if (mounted.current) setCopiedIndex(null);
      }, 1800);
    }
  }

  function regenerateFrom(messageIndex: number, turn?: StudyTurn) {
    if (busy || loading) return;
    const msgs = current.current.messages;
    let userIndex =
      turn && turn.messageIndex >= 0 && turn.messageIndex < messageIndex && msgs[turn.messageIndex]?.role === 'user'
        ? turn.messageIndex
        : -1;
    if (userIndex < 0) {
      for (let idx = messageIndex - 1; idx >= 0; idx--) {
        if (msgs[idx]?.role === 'user') {
          userIndex = idx;
          break;
        }
      }
    }
    if (userIndex < 0) return;
    const userQuestion = msgs[userIndex].content;
    const baseRow: Conversation = {
      ...current.current,
      messages: msgs.slice(0, userIndex),
      contextUsage: undefined,
      turns: (current.current.turns || []).filter(t => t.messageIndex < userIndex),
      payload: turn ? reuseDocumentPayload(turn.payload, current.current.payload) : current.current.payload,
    };
    hapticTap();
    setSendPulseKey(k => k + 1);
    setError('');
    setDismissedErrorKey('');
    stick.current = true;
    setAwayFromBottom(false);
    try {
      startChat(baseRow, userQuestion);
    } catch (e) {
      setError(String(e).replace(/^Error:\s*/, ''));
    }
  }

  function editAndResend(messageIndex: number, turn?: StudyTurn) {
    const text = editingMsgText.trim();
    if (busy || loading || !text) return;
    const msgs = current.current.messages;
    const baseRow: Conversation = {
      ...current.current,
      messages: msgs.slice(0, messageIndex),
      contextUsage: undefined,
      turns: (current.current.turns || []).filter(t => t.messageIndex < messageIndex),
      payload: turn ? reuseDocumentPayload(turn.payload, current.current.payload) : current.current.payload,
    };
    hapticTap();
    setSendPulseKey(k => k + 1);
    setEditingMsgIndex(null);
    setEditingMsgText('');
    setError('');
    setDismissedErrorKey('');
    stick.current = true;
    setAwayFromBottom(false);
    try {
      startChat(baseRow, text);
    } catch (e) {
      setError(String(e).replace(/^Error:\s*/, ''));
    }
  }

  async function forkFrom(messageIndex: number) {
    if (busy || loading) return;
    hapticTap();
    try {
      const forked = await forkConversation(current.current, messageIndex);
      window.dispatchEvent(new Event('canvas-chat-updated'));
      const notice = `已创建分支对话：${forked.title}`;
      pendingNotice.current = notice;
      if (onSelectConversation) {
        onSelectConversation(forked);
      } else {
        select(forked);
      }
      setEntryNotice(notice);
    } catch {
      setError('创建分支对话失败，请重试');
    }
  }

  function applyPermissionMode(nextMode: AgentPermissionMode) {
    hapticTap();
    setPermissionMode(savePermissionMode(scope, nextMode));
    setPillMenu(null);
  }

  function applyWorkspaceMode(mode: 'general' | 'campus-teaching', course?: Course) {
    hapticTap();
    setPillMenu(null);
    update(row => {
      const nextArgs: Record<string, unknown> = {
        ...row.payload.args,
        agentPack: mode,
        agentLoop: true,
      };
      if (mode === 'general') {
        delete nextArgs.workspaceCourseName;
        if (!nextArgs.file && !nextArgs.resourceId) {
          delete nextArgs.courseId;
          delete nextArgs.contextLabel;
        }
      } else if (course) {
        nextArgs.courseId = course.id;
        nextArgs.workspaceCourseName = course.name;
        nextArgs.contextLabel = `已绑定课程工作区：${course.name}`;
      } else {
        delete nextArgs.workspaceCourseName;
        if (!nextArgs.file && !nextArgs.resourceId) {
          delete nextArgs.courseId;
          delete nextArgs.contextLabel;
        }
      }
      return {
        ...row,
        payload: { ...row.payload, args: nextArgs },
      };
    }, true);
  }

  function activateWorkflow(wf: StudentWorkflow, replaceRangeStart?: number) {
    hapticTap();
    setDismissedDraft(null);
    update(row => {
      const baseText =
        replaceRangeStart !== undefined
          ? row.draft.slice(0, replaceRangeStart).trimEnd()
          : row.draft.trim();
      const nextDraft = baseText ? `${baseText}\n${wf.prompt}` : wf.prompt;
      return {
        ...row,
        draft: nextDraft,
        payload: {
          ...row.payload,
          args: {
            ...row.payload.args,
            agentPack: 'campus-teaching',
            agentLoop: true,
            learningSkill: wf.skillId,
          },
        },
      };
    }, true);
    queueMicrotask(() => composer.current?.focus());
  }

  function handleSelectSlash(item: SlashEntry) {
    const start = detectedTrigger?.start ?? conversation.draft.length;
    if (item.kind === 'workflow') {
      activateWorkflow(item.workflow, start);
      return;
    }
    if (item.kind === 'capability') {
      hapticTap();
      setDismissedDraft(null);
      update(row => {
        const prefix = row.draft.slice(0, start).trimEnd();
        const nextDraft = prefix ? `${prefix}\n${item.starter}` : item.starter;
        return { ...row, draft: nextDraft };
      }, true);
      queueMicrotask(() => composer.current?.focus());
      return;
    }
    hapticTap();
    setDismissedDraft(null);
    update(row => {
      const prefix = row.draft.slice(0, start).trimEnd();
      const starter = skillStarter(item.id);
      const nextDraft = prefix || starter || row.draft.slice(0, start);
      return {
        ...row,
        draft: nextDraft,
        payload: {
          ...row.payload,
          args: { ...row.payload.args, learningSkill: item.id },
        },
      };
    }, true);
    queueMicrotask(() => composer.current?.focus());
  }

  function handleSelectMention(item: MentionEntry) {
    const start = detectedTrigger?.start ?? conversation.draft.length;
    setDismissedDraft(null);
    update(
      row => ({
        ...row,
        draft: row.draft.slice(0, start).trimEnd(),
      }),
      true,
    );
    if (item.kind === 'general') {
      applyWorkspaceMode('general');
    } else if (item.kind === 'teaching') {
      applyWorkspaceMode('campus-teaching');
    } else if (item.kind === 'course') {
      applyWorkspaceMode('campus-teaching', item.course);
    } else {
      onConfigure();
      return;
    }
    queueMicrotask(() => composer.current?.focus());
  }

  async function onDraftImageChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) await attachDraftImage(file);
  }

  async function attachDraftImage(file: File) {
    const chatId = current.current.id;
    if (!/^image\/(?:png|jpeg|webp|gif|bmp|avif)$/i.test(file.type) || file.size > 12 * 1024 * 1024) {
      setError('请粘贴或选择 12 MB 以内的图片');
      return;
    }
    try {
      const jpegUrl = await fileToJpegDataUrl(file);
      if (current.current.id !== chatId) return;
      hapticTap();
      update(
        row => ({
          ...row,
          payload: {
            ...row.payload,
            args: {
              ...row.payload.args,
              screenshot: jpegUrl,
              excludePreviousImage: false,
            },
          },
        }),
        true,
      );
    } catch (err) {
      if (current.current.id === chatId) setError(err instanceof Error ? err.message : '无法附加图片，请重试');
    }
  }

  async function ingestResearchDrop(file: File) {
    if (busy || uploadLock.current) return;
    if (!file.size || file.size>20*1024*1024) {setError('请选择非空文件，每份不超过 20 MB');return;}
    const lower = file.name.toLowerCase();
    {
      if (!/\.(csv|md|txt|pdf|pptx?|docx?|xlsx?|tsv|odt|odp|rtf|ipynb|zip|json|srt|vtt|tex|py|m|cpp|c|js|log)$/.test(lower)) {
        setError('请选择 PDF、Office 文档、表格、笔记本或文本。图片请使用图片按钮');return;
      }
      if(!cloud.authStatus?.account?.tenant_id && import.meta.env.VITE_YANSI_VISITOR_SESSIONS==='1'){
        setError('学习空间尚未就绪，请刷新后重试');return;
      }
      if(cloud.experienceMode==='real' && !cloud.authStatus?.account?.is_persistent){
        setError('请先连接个人账号，避免文件保存在临时空间');return;
      }
      if(localDocs.length>=6){setError('一次最多附带 6 份文档，请先移除部分附件');return;}
      const chatId=current.current.id;
      uploadLock.current=true;
      setImporting(true);
      setError('');
      try {
        const result=await cloudApi.uploadCourseFile(boundCourseId||'personal',file,boundCourseName||'个人资料',false);
        if(current.current.id!==chatId)return;
        const id=String(result.file.docId||result.file.id);
        if (/\.(csv|md|txt)$/.test(lower) && file.size <= (lower.endsWith('.csv') ? 2_000_000 : 150_000)) {
          const content = await file.text();
          if (current.current.id !== chatId) return;
          setDroppedResearch({docId:id, name:file.name, content, fileType:lower.endsWith('.csv')?'csv':'md',
            previewMeta:content.length+' 字符'});
        }
        update(row=>({...row,payload:{...row.payload,args:{...row.payload.args,localDocs:[...localDocs,{id,name:file.name}]}}}),true);
        setEntryNotice(result.image_only_pages?.length ? `已附加，${result.image_only_pages.length} 页文字较少，请核对原图` :
          result.page_count ? `已附加，共 ${result.page_count} 页` : '已附加，将在提问时解析正文');
      } catch(err) {
        if(current.current.id===chatId)setError(err instanceof Error?err.message:'文件上传失败，请重试');
      } finally {uploadLock.current=false;setImporting(false);}
      return;
    }
  }

  function handleComposerDrop(e: DragEvent<HTMLFormElement>) {
    if (!isCloudWeb) return;
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    e.preventDefault();
    setComposerDragOver(false);
    if(e.dataTransfer.files.length>1){setError('请逐个拖入文件，避免漏传');return;}
    void ingestResearchDrop(file);
  }

  async function launchAsyncFromDrop() {
    if (!droppedResearch || !cloud.online) return;
    hapticTap();
    const isCsv = droppedResearch.fileType === 'csv';
    const taskPrompt =
      current.current.draft.trim() ||
      (isCsv
        ? `对 ${droppedResearch.name} 生成 300 DPI IEEE 科研图与 LaTeX 三线表`
        : `对 ${droppedResearch.name} 运行三视角 Reviewer #2 深度审稿`);
    try {
      const origin=current.current.id;
      const task=await dispatchForgeTask({
        prompt: taskPrompt,
        kind: isCsv ? 'experiment_plot' : 'reviewer_critique',
        dataset_name: isCsv ? droppedResearch.name : undefined,
        source: isCsv ? 'upload' : undefined,
        csv_content: isCsv ? droppedResearch.content : undefined,
        draft_text: isCsv ? undefined : droppedResearch.content,
        use_reasoner: true,
        notify_dot: true,
      });
      if(current.current.id!==origin)return;
      setDroppedResearch(null);
      update(row => ({ ...row, forgeTaskIds:[...(row.forgeTaskIds||[]),task.id], draft: '',payload:{...row.payload,args:{...row.payload.args,
        localDocs:localDocs.filter(doc=>doc.id!==droppedResearch.docId)}} }), true);
      emitDotReact('watch_added', '已派单砚思异步执行');
      onOpenForgeQueue?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : '后台异步派单失败');
    }
  }

  function startFreshConversation() {
    hapticTap();
    if (onNewChat) {
      onNewChat();
      return;
    }
    select(
      newConversation(scope, embedded ? '学习助手' : current.current.title, {
        ...(embedded
          ? { mode: 'agent', args: { newChat: true, agentLoop: true, agentPack: agentPack } }
          : { ...current.current.payload, args: { ...current.current.payload.args, newChat: true } }),
      }),
    );
  }

  const close = () => {
    persist(true);
    onClose?.();
  };

  const overflowMenu = (
    <div className={`chat-more ${menuOpen ? 'is-open' : ''}`} ref={menuRef}>
      <button
        type="button"
        className="icon-button chat-more-trigger"
        aria-label="对话工具"
        aria-expanded={menuOpen}
        aria-haspopup="menu"
        onClick={() => {
          hapticTap();
          setMenuOpen(v => !v);
        }}
      >
        <Ellipsis size={20} />
      </button>
      <ComposerPopoverPresence>
        {menuOpen && (
          <motionM.div
            key="chat-more-popover"
            className={runtime.NATIVE?"chat-more-popover ms-chat-more":"chat-more-popover"}
            role="menu"
            aria-label="对话工具菜单"
            initial={{ opacity: 0, y: -7, scale: .975 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: .99, transition: { duration: .12, ease: 'easeOut' } }}
            transition={{ duration: .2, ease: GENTLE_EASE }}
            style={{ transformOrigin: 'top right' }}
          >
          <div className="chat-more-section">
            <span className="chat-more-heading">对话操作</span>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                setInChatSearchOpen(v => !v);
              }}
            >
              <Search size={15} />
              <span>{inChatSearchOpen ? '关闭对话内搜索' : '搜索当前对话'}</span>
            </button>
            {embedded && (
              <>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    if (showHistory) setShowHistory(false);
                    else void history();
                  }}
                >
                  <History size={15} />
                  <span>{showHistory ? '返回对话' : '历史对话'}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={busy || !conversation.messages.some(m => m.role === 'assistant')}
                  onClick={() => {
                    setMenuOpen(false);
                    setNote(true);
                  }}
                >
                  <Bookmark size={15} />
                  <span>整理成笔记</span>
                </button>
              </>
            )}
            {!embedded && (
              <button
                type="button"
                role="menuitem"
                disabled={loading}
                onClick={() => {
                  setMenuOpen(false);
                  startFreshConversation();
                }}
              >
                <Plus size={15} />
                <span>新对话</span>
              </button>
            )}
          </div>

          <div className="chat-more-section">
            <span className="chat-more-heading">偏好与模型</span>
            <button
              type="button"
              role="menuitem"
              aria-label="AI 预设"
              onClick={() => {
                setMenuOpen(false);
                setSettings(true);
              }}
            >
              <SlidersHorizontal size={15} />
              <span>快捷提问预设</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                onConfigure();
              }}
            >
              <Brain size={15} />
              <span>{runtime.NATIVE?'模型与推理设置':'模型与云端沙箱配置'}</span>
            </button>
          </div>

          {isCloudWeb && (
            <div className="chat-more-section">
              <span className="chat-more-heading">扩展能力</span>
              <div className="chat-more-ext-tags" aria-label="已启用的扩展能力">
                {cloud.mcpServers.filter(s => s.enabled).map(s => (
                  <span key={s.id} className="chat-more-ext-tag">
                    <i className="yansi-cap-live-dot" aria-hidden="true" />
                    {s.name.replace('（预设）', '')}
                  </span>
                ))}
                {cloud.health?.rag?.config?.mode && cloud.health.rag.config.mode !== 'off' && (
                  <span className="chat-more-ext-tag">
                    <i className="yansi-cap-live-dot" aria-hidden="true" />
                    {cloud.health.rag.config.mode === 'siliconflow' ? '硅基流动知识库' : '个人知识库'}
                  </span>
                )}
                {cloud.mcpServers.every(s => !s.enabled) &&
                  (!cloud.health?.rag?.config?.mode || cloud.health.rag.config.mode === 'off') && (
                    <span className="chat-more-meta">当前使用基础模型能力</span>
                  )}
              </div>
              {onOpenStudio && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenStudio('capabilities');
                  }}
                >
                  <SlidersHorizontal size={15} />
                  <span>能力开关、MCP 与知识库</span>
                </button>
              )}
            </div>
          )}

          <div className="chat-more-section" style={{ display: conversation.payload.mode === 'file' ? undefined : 'none' }}>
            {conversation.payload.mode === 'file' && (
              <div className="chat-more-picker">
                <ChoicePicker
                  label="读取方式"
                  disabled={busy}
                  value={conversation.readMode}
                  onChange={readMode => {
                    update(row => ({ ...row, readMode }));
                    setMenuOpen(false);
                  }}
                  options={[
                    { value: 'relevant', label: '智能阅读' },
                    { value: 'full', label: '完整逐页阅读' },
                  ]}
                />
              </div>
            )}
          </div>

          {(sourceManifest.length > 0 ||
            (Array.isArray(conversation.payload.args.documents) &&
              conversation.payload.args.documents.length > 0) ||
            typeof conversation.payload.args.contextLabel === 'string' ||
            !!conversation.symbols?.length) && (
            <div className="chat-more-section">
              <span className="chat-more-heading">上下文与资料</span>
              <small className="chat-more-meta">{conversation.title}</small>
              {typeof conversation.payload.args.contextLabel === 'string' && (
                <small className="chat-more-meta">{conversation.payload.args.contextLabel}</small>
              )}
              {sourceManifest.length > 0 && (
                <details className="context-manifest">
                  <summary>已准备资料 · {sourceManifest.length}</summary>
                  <small>正文按请求预算选取；图片能否发送取决于模型能力。</small>
                  {sourceManifest.map((entry, index) => (
                    <p key={`${entry.kind}:${entry.id}:${index}`}>
                      <b>{entry.kind === 'document' ? '课件' : entry.kind === 'image' ? '截图' : '字幕'}</b>{' '}
                      {entry.title}
                      {entry.pages?.length ? ` · 第 ${entry.pages.join('、')} 页` : ''}
                      {entry.fromMs !== undefined
                        ? ` · ${subtitleTime(entry.fromMs)}—${subtitleTime(entry.toMs ?? entry.fromMs)}`
                        : ''}
                      {entry.positionMs !== undefined ? ` · ${subtitleTime(entry.positionMs)}` : ''}
                      {entry.coverage && <small>{entry.coverage}</small>}
                    </p>
                  ))}
                </details>
              )}
              {Array.isArray(conversation.payload.args.documents) &&
                conversation.payload.args.documents.map(
                  (d: { id: string; name: string; coverage: string }) => (
                    <small className="chat-more-meta" key={d.id}>
                      {d.name} · {d.coverage}
                    </small>
                  ),
                )}
              {!!conversation.symbols?.length && (
                <details className="classroom-symbols">
                  <summary>本堂符号与约定 · {conversation.symbols.length}</summary>
                  {conversation.symbols.map((s, i) => (
                    <p key={i}>
                      <b>{s.symbol}</b> {s.meaning}
                      <small>原文：{s.evidence}</small>
                    </p>
                  ))}
                </details>
              )}
            </div>
          )}

          {classroom && onPlayback && (
            <div className="chat-more-section">
              <span className="chat-more-heading">课堂定位</span>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onPlayback(
                    lastTurn?.payload || conversation.payload,
                    Math.max(
                      0,
                      Number((lastTurn?.payload || conversation.payload).args.positionMs || 0) - 5000,
                    ),
                    true,
                  );
                }}
              >
                <Play size={15} />
                <span>
                  从{' '}
                  {subtitleTime(
                    Math.max(
                      0,
                      Number((lastTurn?.payload || conversation.payload).args.positionMs || 0) - 5000,
                    ),
                  )}{' '}
                  继续看
                </span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onPlayback(conversation.payload, -1, true);
                }}
              >
                <Play size={15} />
                <span>继续当前位置</span>
              </button>
            </div>
          )}
        </motionM.div>
        )}
      </ComposerPopoverPresence>
    </div>
  );

  const body = (
    <div
      data-tour={embedded ? 'yansi-chat-stage' : undefined}
      className={`ai-chat study-chat ${embedded ? 'agent-embedded' : ''} ${
        isEmptyCloudHome ? 'is-empty-home' : ''
      }`}
    >
      <ChatIconHints />
      {embedded ? (
        <header className="agent-topbar" data-tour="yansi-topbar-controls">
          <motionM.button
            type="button"
            className="icon-button yansi-jelly-btn"
            aria-label="历史与侧边栏"
            aria-expanded={drawerOpen}
            title="历史对话与侧边栏"
            whileTap={JELLY_TAP}
            onClick={() => {
              hapticTap();
              onToggleDrawer?.();
            }}
          >
            <Menu size={20} />
          </motionM.button>
          {showCloudModeSelector ? (
            <div className="yansi-topbar-mode-wrap" ref={modeMenuRef}>
              <motionM.button
                type="button"
                className="yansi-topbar-mode-btn yansi-jelly-btn"
                aria-haspopup="menu"
                aria-expanded={modeMenuOpen}
                aria-label="切换学科与科研模式"
                whileTap={JELLY_TAP}
                onClick={() => {
                  hapticTap();
                  setModeMenuOpen(v => !v);
                }}
              >
                <span className="yansi-mode-dot" aria-hidden="true" />
                <span>{activeCloudPack()?.name || '标准通识模式'}</span>
                <ChevronDown size={14} className={modeMenuOpen ? 'is-rotated' : ''} />
              </motionM.button>
              {conversation.messages.length > 0 && (
                <span className="agent-topbar-title is-chat-subtitle" title={conversation.title}>
                  {conversation.title}
                </span>
              )}
              <ComposerPopoverPresence>
                {modeMenuOpen && (
                  <motionM.div
                    key="topbar-mode-menu"
                    className="yansi-topbar-mode-menu"
                    role="menu"
                    aria-label="模式选择菜单"
                    {...(runtime.NATIVE
                      ? {
                          initial: { opacity: 0, y: -6, scale: 0.98 },
                          animate: { opacity: 1, y: 0, scale: 1 },
                          exit: { opacity: 0, y: -4, scale: 0.99, transition: { duration: 0.14 } },
                          transition: { duration: 0.18, ease: GENTLE_EASE },
                        }
                      : rollMenu(false))}
                  >
                  <div className="yansi-topbar-mode-menu-head">切换砚思模式</div>
                  {(cloud.packs.length > 0
                    ? cloud.packs
                    : [
                        {
                          id: 'standard-general',
                          name: '标准通识模式',
                          discipline: '通用',
                          badge: '通识',
                          description: '通用学习问答与日常推导',
                          default_archetype: 'forge' as const,
                          default_channel: 'auto' as const,
                          system_prompt: '',
                          capabilities: {
                            rag_default: false,
                            research_mcp: true,
                            github_mcp: true,
                            sandbox_plot: true,
                            reviewer_arena: true,
                            citation_strict: true,
                          },
                          quick_prompts: [],
                        },
                      ]
                  ).map(pack => {
                    const isActive = (activeCloudPack()?.id || cloud.activePackId) === pack.id;
                    return (
                      <button
                        key={pack.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={isActive}
                        className={`yansi-topbar-mode-item ${isActive ? 'is-active' : ''}`}
                        onClick={() => {
                          hapticTap();
                          selectForgePreset(pack);
                          setModeMenuOpen(false);
                        }}
                      >
                        <span>
                          <strong>{pack.name}</strong>
                          <small>{pack.description}</small>
                        </span>
                        {isActive && <Check size={14} />}
                      </button>
                    );
                  })}
                  {onOpenModePacks && (
                    <>
                      <div className="yansi-topbar-mode-sep" />
                      <button
                        type="button"
                        role="menuitem"
                        className="yansi-topbar-mode-item is-manage"
                        onClick={() => {
                          hapticTap();
                          setModeMenuOpen(false);
                          onOpenModePacks();
                        }}
                      >
                        <span>
                          <strong>+ 定制与管理模式</strong>
                          <small>配置提示词风格或 AI 一键生成新模式</small>
                        </span>
                      </button>
                    </>
                  )}
                  </motionM.div>
                )}
              </ComposerPopoverPresence>
            </div>
          ) : (
            <span className={`agent-topbar-title${runtime.NATIVE ? ' native-topbar-title' : ''}`} title={conversation.title}>
              {runtime.NATIVE ? (
                <span key={conversation.messages.length ? conversation.title : 'default-chat'} className="native-topbar-title-text">
                  {classroom
                    ? String(
                        conversation.payload.args.positionLabel ||
                          subtitleTime(Number(conversation.payload.args.positionMs)),
                      )
                    : conversation.messages.length
                      ? conversation.title
                      : '对话'}
                </span>
              ) : classroom ? (
                String(
                  conversation.payload.args.positionLabel ||
                    subtitleTime(Number(conversation.payload.args.positionMs)),
                )
              ) : conversation.messages.length ? (
                conversation.title
              ) : (
                '对话'
              )}
            </span>
          )}
          <div className="agent-topbar-actions">
            {job?.busy && !job.row.handoff && onNewChat && onOpenForgeQueue && !runtime.NATIVE &&
              <button type="button" className="yansi-studio-topbar-btn" title="保留当前任务并开始新对话" onClick={startFreshConversation}>转入后台</button>}
            {onOpenForgeQueue && (
              runtime.NATIVE ? (
                <motionM.button
                  type="button"
                  className="icon-button yansi-jelly-btn native-tasks-icon-btn"
                  aria-label="任务中心"
                  title="查看对话和后台任务"
                  whileTap={JELLY_TAP}
                  onClick={() => {
                    hapticTap();
                    onOpenForgeQueue();
                  }}
                >
                  <Layers size={18} />
                  {activeTasks > 0 && (
                    <em className="topbar-icon-badge" aria-hidden="true">{activeTasks}</em>
                  )}
                </motionM.button>
              ) : (
                <motionM.button
                  type="button"
                  className="yansi-studio-topbar-btn yansi-jelly-btn"
                  aria-label="任务中心"
                  title="查看对话和后台任务"
                  whileHover={{ y: -1, scale: 1.03 }}
                  whileTap={JELLY_TAP}
                  onClick={() => {
                    hapticTap();
                    onOpenForgeQueue();
                  }}
                >
                  <Layers size={14} />
                  <span>任务中心{activeTasks>0?' ('+activeTasks+')':''}</span>
                </motionM.button>
              )
            )}
            {!runtime.NATIVE && onOpenStudio && (
              <motionM.button
                type="button"
                data-tour="yansi-capability-btn"
                className="yansi-studio-topbar-btn yansi-jelly-btn"
                aria-label="打开能力与扩展配置"
                title="开启/关闭自主工具、管理 MCP 扩展与知识库"
                whileHover={{ y: -1, scale: 1.03 }}
                whileTap={JELLY_TAP}
                onClick={() => {
                  hapticTap();
                  onOpenStudio('capabilities');
                }}
              >
                <SlidersHorizontal size={14} />
                <span>能力配置</span>
              </motionM.button>
            )}
            <motionM.button
              type="button"
              className={`icon-button yansi-jelly-btn ${inChatSearchOpen ? 'selected' : ''}`}
              aria-label="搜索当前对话"
              title="搜索当前对话"
              aria-expanded={inChatSearchOpen}
              whileTap={JELLY_TAP}
              onClick={() => {
                hapticTap();
                setInChatSearchOpen(v => {
                  if (v) setInChatQuery('');
                  return !v;
                });
              }}
            >
              <Search size={18} />
            </motionM.button>
            <motionM.button
              type="button"
              className="icon-button yansi-jelly-btn"
              aria-label="新建对话"
              title="新建对话"
              disabled={loading}
              whileTap={JELLY_TAP}
              onClick={startFreshConversation}
            >
              <SquarePen size={18} />
            </motionM.button>
            {overflowMenu}
          </div>
        </header>
      ) : (
        <div className="chat-toolbar">
          <span className={`chat-source ${classroom ? 'context' : 'generic'}`} title={conversation.title}>
            {classroom
              ? String(
                  conversation.payload.args.positionLabel ||
                    subtitleTime(Number(conversation.payload.args.positionMs)),
                )
              : '学习助手'}
          </span>
          <button
            type="button"
            className={`icon-button ${inChatSearchOpen ? 'selected' : ''}`}
            aria-label="搜索当前对话"
            title="搜索当前对话"
            aria-expanded={inChatSearchOpen}
            onClick={() => {
              hapticTap();
              setInChatSearchOpen(v => {
                if (v) setInChatQuery('');
                return !v;
              });
            }}
          >
            <Search size={17} />
          </button>
          <button
            className="icon-button"
            aria-label={showHistory ? '返回对话' : '历史对话'}
            title={showHistory ? '返回对话' : '历史对话'}
            onClick={() => (showHistory ? setShowHistory(false) : void history())}
          >
            <History size={18} />
          </button>
          <button
            className="icon-button"
            aria-label="整理成笔记"
            title="整理成笔记"
            disabled={busy || !conversation.messages.some(m => m.role === 'assistant')}
            onClick={() => setNote(true)}
          >
            <Bookmark size={18} />
          </button>
          {overflowMenu}
        </div>
      )}

      {!showHistory && topBanner}

      {!showHistory && inChatSearchOpen && (() => {
        const needle = inChatQuery.trim().toLocaleLowerCase();
        const matchCount = needle
          ? conversation.messages.filter(m => m.content.toLocaleLowerCase().includes(needle)).length
          : 0;
        return (
          <div className="inchat-search-bar" role="search" aria-label="对话内搜索">
            <Search size={14} />
            <input
              autoFocus
              aria-label="搜索当前对话内容"
              placeholder="查找本对话中的关键词"
              value={inChatQuery}
              onChange={e => setInChatQuery(e.target.value)}
            />
            {needle && (
              <small className="inchat-search-count">
                {matchCount ? `${matchCount} 条匹配` : '无匹配'}
              </small>
            )}
            <button
              type="button"
              className="icon-button tiny"
              aria-label="关闭对话内搜索"
              onClick={() => {
                setInChatSearchOpen(false);
                setInChatQuery('');
              }}
            >
              <X size={14} />
            </button>
          </div>
        );
      })()}

      {showHistory ? (
        <div className="chat-history-list" aria-label="历史对话">
          <label className="search-field">
            <Search size={16} />
            <input
              aria-label="搜索历史对话"
              placeholder="搜索课堂或问题"
              value={historyQuery}
              onChange={e => setHistoryQuery(e.target.value)}
            />
          </label>
          {visibleRecords.map(row => (
            <div className="chat-history-item" key={row.id}>
              <button className="chat-history-open" onClick={() => select(row)}>
                <strong>{row.title}</strong>
                <span>{row.messages.find(m => m.role === 'user')?.content || row.draft || '未发送草稿'}</span>
                <small>
                  {new Date(row.updatedAt).toLocaleString('zh-CN')} ·{' '}
                  {row.messages.filter(m => m.role === 'user').length} 个问题
                </small>
              </button>
              <button
                className="icon-button"
                aria-label={confirmDelete === row.id ? '确认删除对话' : `删除对话 ${row.title}`}
                onClick={async () => {
                  if (confirmDelete !== row.id) {
                    setConfirmDelete(row.id);
                    return;
                  }
                  try {
                    forgetChat(row.id);
                    await deleteConversation(scope, row.id);
                    if (row.id === current.current.id) {
                      select(newConversation(scope, row.title, row.payload));
                    }
                    setRecords(await listConversations(scope));
                    setConfirmDelete('');
                  } catch {
                    setStorageError('删除失败，请重试');
                  }
                }}
              >
                {confirmDelete === row.id ? '确认' : <Trash2 size={16} />}
              </button>
            </div>
          ))}
          {!visibleRecords.length && (
            <div className="empty">
              <History size={25} />
              <h3>{historyQuery ? '没有匹配的对话' : '暂无对话记录'}</h3>
              <p>问题和草稿自动保存在本机。</p>
            </div>
          )}
        </div>
      ) : (
        <>
          {loading && (
            <p role="status" className="ai-footnote">
              正在恢复对话…
            </p>
          )}
          {entryNotice && (
            <p role="status" className="ai-footnote">
              {entryNotice}
            </p>
          )}

          <div
            className={`ai-messages ${!conversation.messages.length && !loading ? 'is-empty' : ''}`}
            ref={messageNode}
            aria-label="对话记录"
            onScroll={() => {
              const el = messages.current;
              if (el) {
                scrollPosition.current = el.scrollTop;
                const dist = el.scrollHeight - el.scrollTop - el.clientHeight;
                stick.current = dist < 80;
                if (el.scrollTop < 160 && !stick.current && historyWindow.start) historyWindow.earlier();
                const far = dist > 140;
                if (far !== awayFromBottom) setAwayFromBottom(far);
              }
            }}
          >
            <NativePopoverPresence>
            {!conversation.messages.length && !loading && (
              classroom ? (
                <div className="ai-welcome">
                  <span>
                    <Sparkles size={24} />
                  </span>
                  <h3>这里有什么没弄懂？</h3>
                  <p>画面和附近讲解已准备好</p>
                </div>
              ) : isCloudWeb ? (
                <div className="agent-welcome-hero yansi-minimal-hero">
                  <BrandIcon className="agent-welcome-logo" />
                  <h2>你好，我是 砚思</h2>
                </div>
              ) : runtime.NATIVE ? (
                <motionM.div
                  key="native-welcome-hero"
                  className="agent-welcome-hero"
                  initial={{ opacity: 1 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0, scale: 0.98 }}
                  transition={{ duration: 0.16, ease: GENTLE_EASE }}
                >
                  <BrandIcon className="agent-welcome-logo" />
                  <h2>你好，我是 砚思</h2>
                  <p>有什么可以帮你的？</p>
                  <div className="agent-pillar-chips" aria-label="核心学习能力">
                    {STUDENT_WORKFLOWS.slice(0, 3).map(wf => (
                      <motionM.button
                        type="button"
                        key={wf.id}
                        className="agent-pillar-chip yansi-jelly-btn"
                        disabled={busy || loading}
                        whileHover={{ y: -2, scale: 1.02 }}
                        whileTap={JELLY_TAP}
                        onClick={() => activateWorkflow(wf)}
                      >
                        <strong>{wf.title}</strong>
                        <small>{wf.subtitle}</small>
                      </motionM.button>
                    ))}
                  </div>
                </motionM.div>
              ) : (
                <div className="agent-welcome-hero">
                  <BrandIcon className="agent-welcome-logo" />
                  <h2>你好，我是 砚思</h2>
                  <p>有什么可以帮你的？</p>
                  <div className="agent-pillar-chips" aria-label="核心学习能力">
                    {STUDENT_WORKFLOWS.slice(0, 3).map(wf => (
                      <motionM.button
                        type="button"
                        key={wf.id}
                        className="agent-pillar-chip yansi-jelly-btn"
                        disabled={busy || loading}
                        whileHover={{ y: -2, scale: 1.02 }}
                        whileTap={JELLY_TAP}
                        onClick={() => activateWorkflow(wf)}
                      >
                        <strong>{wf.title}</strong>
                        <small>{wf.subtitle}</small>
                      </motionM.button>
                    ))}
                  </div>
                </div>
              )
            )}
            </NativePopoverPresence>

            {historyWindow.start > 0 && <button type="button" className="text-button chat-earlier"
              onClick={() => { stick.current = false; historyWindow.earlier(); }}>
              查看更早消息（还有 {historyWindow.start} 条）
            </button>}
            {conversation.messages.slice(historyWindow.start).map((m, offset) => {
              const i = historyWindow.start + offset;
              if (m.role === 'assistant' && !m.content.trim() && !m.reasoning && !m.activity?.length &&
                  !m.trace?.tools?.length && !(busy && i === conversation.messages.length - 1)) return null;
              const turn = turnsByMessage[i];
              const anchored = turn?.payload || conversation.payload;
              const msgTrace =
                (busy && i === conversation.messages.length - 1 ? job?.trace : undefined) || m.trace;
              const searchNeedle = inChatSearchOpen ? inChatQuery.trim().toLocaleLowerCase() : '';
              const isSearchHit = Boolean(searchNeedle && m.content.toLocaleLowerCase().includes(searchNeedle));
              const isEditingUser = m.role === 'user' && editingMsgIndex === i;

              return (
                <motionM.article
                  className={`chat-message ${m.role} yansi-motion-msg ${searchNeedle ? (isSearchHit ? 'is-search-hit' : 'is-search-dim') : ''}`}
                  key={conversation.id + ':' + i}
                  data-message-index={i}
                  data-tour={
                    embedded && m.role === 'assistant' && i === conversation.messages.length - 1
                      ? 'yansi-chat-answer'
                      : undefined
                  }
                  initial={i < count - 2 && count > 40 ? false :
                    m.role === 'user'
                      ? { opacity: 0, y: 12, scaleX: 0.9, scaleY: 1.09 }
                      : { opacity: 0, y: 8, scale: 0.985 }
                  }
                  animate={
                    m.role === 'user'
                      ? { opacity: 1, y: 0, scaleX: 1, scaleY: 1 }
                      : { opacity: 1, y: 0, scale: 1 }
                  }
                  transition={m.role === 'user' ? JELLY_SEND_SPRING : SOFT_SPRING}
                  style={m.role === 'user' ? { transformOrigin: 'bottom right' } : undefined}
                >
                  {(m.role === 'user' || conversation.payload.args.cloudArchetype === 'companion') && <small className="chat-message-meta">
                    <span>{m.role === 'user' ? '我' : '涵鹿'}</span>
                    {m.role === 'user' &&
                      turn &&
                      Number.isFinite(turn.payload.args.positionMs) && (
                        <button
                          className="text-button"
                          onClick={() =>
                            onPlayback?.(turn.payload, Number(turn.payload.args.positionMs), false)
                          }
                        >
                          {String(
                            turn.payload.args.positionLabel ||
                              subtitleTime(Number(turn.payload.args.positionMs)),
                          )}
                        </button>
                      )}
                  </small>}

                  {m.role === 'user' && typeof turn?.payload.args.screenshot === 'string' && (
                    <details className="message-image">
                      <summary>
                        <ImageIcon size={13} />
                        提问截图
                      </summary>
                      {chatImages(turn.payload.args).map((src, index) => <img key={index}
                        loading="lazy" decoding="async" src={src}
                        alt={index ? `已发送的截图 ${index + 1}` : '已发送的截图'}/>)}
                    </details>
                  )}

                  {m.role === 'assistant' ? (
                    <>
                      {msgTrace?.recalledMemories && msgTrace.recalledMemories.length > 0 && (
                        <div className="yansi-memory-recall-wrap">
                          <button
                            type="button"
                            className="yansi-memory-recall-pill"
                            aria-expanded={recalledOpenIndex === i}
                            onClick={() => {
                              hapticTap();
                              setRecalledOpenIndex(cur => (cur === i ? null : i));
                            }}
                          >
                            <Sparkles size={11} />
                            <span>已结合 {msgTrace.recalledMemories.length} 条个人记忆</span>
                            <ChevronDown size={11} className={recalledOpenIndex === i ? 'is-rotated' : ''} />
                          </button>
                          <AnimatePresence initial={false}>
                            {recalledOpenIndex === i && (
                              <motionM.ul
                                key={`recall-list-${i}`}
                                className="yansi-memory-recall-list"
                                initial={{ height: 0, opacity: 0 }}
                                animate={{ height: 'auto', opacity: 1 }}
                                exit={{ height: 0, opacity: 0 }}
                                transition={{ duration: 0.16, ease: GENTLE_EASE }}
                              >
                                {msgTrace.recalledMemories.map((mem, memIdx) => (
                                  <li key={mem.id || memIdx}>
                                    {mem.content}
                                    {mem.source ? `（${mem.source}）` : ''}
                                  </li>
                                ))}
                              </motionM.ul>
                            )}
                          </AnimatePresence>
                        </div>
                      )}
                      <ChatTimeline
                        question={conversation.messages[i - 1]?.content}
                        body={i === count - 1 ? formattedTail : m.content}
                        renderBody={body => <div data-type="richtext" className="Bubble richtext study-answer-bubble">
                          <RichAnswer text={body} recordingTimes={recordingWorkspace} onTime={href => onTime(href, anchored)} />
                        </div>}
                        text={m.reasoning || ''}
                        activity={m.activity}
                        trace={msgTrace}
                        elapsedMs={m.reasoningMs}
                        active={busy && i === conversation.messages.length - 1}
                        defaultOpen={thinkingExpanded}
                        onApprove={(aid, ok) => replyAgentApproval(conversation.id, aid, ok)}
                      />
                    </>
                  ) : isEditingUser ? (
                    <div className="user-inline-edit">
                      <span className="user-inline-edit-label">修改问题并重新发送</span>
                      <textarea
                        autoFocus
                        aria-label="修改问题并重新发送"
                        placeholder="输入新的问题内容…"
                        value={editingMsgText}
                        rows={3}
                        onChange={e => setEditingMsgText(e.target.value)}
                        onKeyDown={e => {
                          if (e.key === 'Escape') {
                            e.preventDefault();
                            setEditingMsgIndex(null);
                          } else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && editingMsgText.trim()) {
                            e.preventDefault();
                            editAndResend(i, turn);
                          }
                        }}
                      />
                      <div className="user-inline-edit-actions">
                        <button
                          type="button"
                          className="user-inline-edit-cancel"
                          onClick={() => setEditingMsgIndex(null)}
                        >
                          取消
                        </button>
                        <button
                          type="button"
                          className="user-inline-edit-send"
                          disabled={!editingMsgText.trim()}
                          onClick={() => editAndResend(i, turn)}
                        >
                          重新发送
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div data-type="text" className="Bubble text study-question-bubble">
                      <p>{m.content}</p>
                    </div>
                  )}

                  {m.role === 'user' && !isEditingUser && (
                    <div className="user-message-actions">
                      <button
                        type="button"
                        className="user-edit-btn"
                        aria-label="编辑并重发此问题"
                        data-chat-hint="编辑并重发"
                        disabled={busy || loading}
                        onClick={() => {
                          hapticTap();
                          setEditingMsgIndex(i);
                          setEditingMsgText(m.content);
                        }}
                      >
                        <Edit3 size={15} />
                      </button>
                    </div>
                  )}

                  {m.role === 'assistant' && (runtime.NATIVE || (!busy || i < conversation.messages.length - 1)) && (
                    <div
                      className={`answer-footer answer-icon-bar${runtime.NATIVE && busy && i === conversation.messages.length - 1 ? ' is-streaming-pending' : ''}`}
                      style={runtime.NATIVE && busy && i === conversation.messages.length - 1 ? { visibility: 'hidden', opacity: 0, pointerEvents: 'none' } : undefined}
                    >
                      <div className="answer-actions icon-only" role="toolbar" aria-label="回答操作">
                        <div>
                          <button
                            type="button"
                            className={copiedIndex === i ? 'selected' : ''}
                            aria-label={copiedIndex === i ? '已复制' : '复制回答'}
                            data-chat-hint={copiedIndex === i ? '已复制' : '复制回答'}
                            onClick={() => void copyAnswer(i, m.content)}
                          >
                            {copiedIndex === i ? <Check size={15} /> : <Copy size={15} />}
                          </button>
                          {onSaveRecordingAnswer && (['note', 'mistake'] as const).map(kind => (
                            <button type="button" key={kind}
                              aria-label={kind === 'note' ? '存入本课笔记' : '收入错题'}
                              data-chat-hint={kind === 'note' ? '存入本课笔记' : '收入错题'}
                              onClick={() => void onSaveRecordingAnswer(kind, {
                                answer: m.content, question: turn ? conversation.messages[turn.messageIndex]?.content || '' : '',
                                payload: anchored, id: `${conversation.id}:${i}`,
                              })}>
                              {kind === 'note' ? <Bookmark size={15}/> : <BookOpenCheck size={15}/>}
                            </button>
                          ))}
                          <button
                            type="button"
                            aria-label="重新生成"
                            data-chat-hint="重新生成这条回答"
                            disabled={busy}
                            onClick={() => regenerateFrom(i, turn)}
                          >
                            <RotateCw size={15} />
                          </button>
                          <button
                            type="button"
                            aria-label="从此处分支对话"
                            data-chat-hint="从这里开启新对话，保留原对话"
                            disabled={busy || loading}
                            onClick={() => void forkFrom(i)}
                          >
                            <GitFork size={15} />
                          </button>
                          {!runtime.NATIVE && cloud.online && (
                            <>
                              <button
                                type="button"
                                className={watchedMsgIndex === i ? 'selected' : ''}
                                aria-label="让涵鹿盯进度"
                                data-chat-hint="让涵鹿定期跟进这个主题"
                                disabled={busy || loading}
                                onClick={() => {
                                  hapticTap();
                                  const rawTitle = (conversation.title || m.content.split('\n')[0] || '科研跟进')
                                    .replace(/[#*`]/g, '')
                                    .trim()
                                    .slice(0, 48);
                                  void saveDotMemory(rawTitle, 'watch_topic', '砚思进度跟进')
                                    .then(() => {
                                      setWatchedMsgIndex(i);
                                      emitDotReact('watch_added', `涵鹿已盯住：${rawTitle.slice(0, 10)}`);
                                      window.setTimeout(() => setWatchedMsgIndex(cur => (cur === i ? null : cur)), 2000);
                                    })
                                    .catch(() => {});
                                }}
                              >
                                {watchedMsgIndex === i ? <Check size={15} /> : <Eye size={15} />}
                              </button>
                              <button
                                type="button"
                                className={savedMemIndex === i ? 'selected' : ''}
                                aria-label="存入涵鹿记忆"
                                data-chat-hint="让涵鹿记住这条回答"
                                disabled={busy || loading}
                                onClick={() => {
                                  hapticTap();
                                  const digest = m.content.replace(/\s+/g, ' ').trim().slice(0, 200);
                                  void Promise.all([
                                    saveDotMemory(digest, 'memory', '砚思交付沉淀'),
                                    cloudApi
                                      .ingestRagDoc({
                                        title: `${conversation.title || '砚思沉淀'} · #${i + 1}`,
                                        content: m.content.slice(0, 3200),
                                        source: '砚思交付沉淀',
                                      })
                                      .catch(() => null),
                                  ])
                                    .then(() => {
                                      setSavedMemIndex(i);
                                      emitDotReact('memory_saved', '已存入涵鹿记忆');
                                      window.setTimeout(() => setSavedMemIndex(cur => (cur === i ? null : cur)), 2000);
                                    })
                                    .catch(() => {});
                                }}
                              >
                                {savedMemIndex === i ? <Check size={15} /> : <Bookmark size={15} />}
                              </button>
                              <button
                                type="button"
                                className={savedPlaybookMsgIndex === i ? 'selected' : ''}
                                aria-label="存为可复用工作流"
                                data-chat-hint="把本轮步骤存为工作流"
                                disabled={busy || loading}
                                onClick={() => {
                                  hapticTap();
                                  const userQ =
                                    conversation.messages
                                      .slice(0, i)
                                      .reverse()
                                      .find(item => item.role === 'user')?.content ||
                                    m.content.slice(0, 120);
                                  const pbTitle = (conversation.title || userQ).replace(/[#*`\n]/g, '').trim().slice(0, 16);
                                  savePlaybook({
                                    name: pbTitle || '科研工作流',
                                    kind: 'auto',
                                    prompt: userQ,
                                    useReasoner: true,
                                  });
                                  setSavedPlaybookMsgIndex(i);
                                  emitDotReact('watch_added', '已沉淀为可复用工作流');
                                  window.setTimeout(
                                    () => setSavedPlaybookMsgIndex(cur => (cur === i ? null : cur)),
                                    2000,
                                  );
                                }}
                              >
                                {savedPlaybookMsgIndex === i ? <Check size={15} /> : <BookmarkCheck size={15} />}
                              </button>
                            </>
                          )}
                          {(
                            <button
                              type="button"
                              className={savedMistakeIndex === i ? 'selected' : ''}
                              aria-label="收入课程错题本"
                              data-chat-hint="整理并收入课程错题本"
                              disabled={busy || loading || savedMistakeIndex === i}
                              onClick={() => {
                                hapticTap();
                                const userQ =
                                  conversation.messages
                                    .slice(0, i)
                                    .reverse()
                                    .find(item => item.role === 'user')?.content ||
                                  conversation.title ||
                                  '错题记录';
                                const matchedCourse =
                                  courses.find(
                                    c =>
                                      c.id === String(anchored.args.courseId || '') ||
                                      userQ.includes(c.name) ||
                                      m.content.includes(c.name),
                                  ) ||
                                  courses.find(c => c.id === 'net') ||
                                  courses[0] || { id: 'net', name: '计算机网络' };
                                void addCourseMistake({
                                  course_id: matchedCourse.id,
                                  course_name: matchedCourse.name,
                                  title: userQ.replace(/\s+/g, ' ').trim().slice(0, 32) || '对话沉淀错题',
                                  question: userQ.slice(0, 12_000),
                                  my_mistake: '对话自查与薄弱点定位',
                                  correct_analysis: m.content.trim().slice(0, 120_000),
                                  tags: ['概念混淆'],
                                  mastery: 'pending',
                                  source: 'ai_chat',
                                })
                                  .then(() => {
                                    setSavedMistakeIndex(i);
                                    emitDotReact('memory_saved', `已收入《${matchedCourse.name}》错题本`);
                                    window.dispatchEvent(
                                      new CustomEvent('yansi-global-toast', {
                                        detail: `已收入《${matchedCourse.name}》错题本`,
                                      }),
                                    );
                                    window.setTimeout(
                                      () => setSavedMistakeIndex(cur => (cur === i ? null : cur)),
                                      2000,
                                    );
                                  })
                                  .catch(() => window.dispatchEvent(new CustomEvent('yansi-global-toast', {detail:'错题保存失败，请稍后重试'})));
                              }}
                            >
                              {savedMistakeIndex === i ? <Check size={15} /> : <BookOpenCheck size={15} />}
                            </button>
                          )}
                          <div className="answer-more-wrap" ref={msgMoreIndex === i ? msgMoreRef : undefined}>
                            <button
                              type="button"
                              className={msgMoreIndex === i ? 'selected' : ''}
                              aria-label="更多回答操作"
                              data-chat-hint="更多回答操作"
                              aria-expanded={msgMoreIndex === i}
                              aria-haspopup="menu"
                              onClick={() => {
                                hapticTap();
                                setMsgMoreIndex(cur => (cur === i ? null : i));
                              }}
                            >
                              <MoreHorizontal size={15} />
                            </button>
                            <ComposerPopoverPresence>
                              {msgMoreIndex === i && (
                                <motionM.div
                                  key={`more-menu-${i}`}
                                  className="answer-more-popover"
                                  role="menu"
                                  aria-label="更多回答操作菜单"
                                  {...popoverMotion}
                                >
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setMsgMoreIndex(null);
                                    setQuote({ text: m.content.slice(0, 1500), turn });
                                  }}
                                >
                                  <Quote size={14} />
                                  <span>追问这段</span>
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  className={conversation.pinned === m.content ? 'selected' : ''}
                                  onClick={() => {
                                    hapticTap();
                                    setMsgMoreIndex(null);
                                    update(row => ({ ...row, pinned: m.content }), true);
                                  }}
                                >
                                  <Pin size={14} />
                                  <span>固定解释</span>
                                </button>
                                {[
                                  { label: '太难了', detail: '换更直观的解释', icon: <Lightbulb size={14} /> },
                                  { label: '太长了', detail: '精简核心结论', icon: <AlignLeft size={14} /> },
                                  { label: '答偏了', detail: '重新对照资料', icon: <Compass size={14} /> },
                                ].map(item => (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    key={item.label}
                                    disabled={busy}
                                    onClick={() => {
                                      hapticTap();
                                      setMsgMoreIndex(null);
                                      const q =
                                        item.label === '太难了'
                                          ? '请换成更基础、更直观的解释。'
                                          : item.label === '太长了'
                                            ? '请只保留回答我这个问题必需的内容。'
                                            : '请重新对照我的问题和课堂资料，检查刚才的解释哪里偏离了。';
                                      try {
                                        startChat(
                                          {
                                            ...current.current,
                                            payload: turn
                                              ? reuseDocumentPayload(turn.payload, current.current.payload)
                                              : current.current.payload,
                                          },
                                          q + '\n引用上一条解释：' + m.content.slice(0, 1500),
                                        );
                                        setQuote(undefined);
                                      } catch (e) {
                                        setError(String(e));
                                      }
                                    }}
                                  >
                                    {item.icon}
                                    <span>
                                      {item.label} · {item.detail}
                                    </span>
                                  </button>
                                ))}
                                {turn && (
                                  <>
                                    <button
                                      type="button"
                                      role="menuitem"
                                      className={turn.status === 'understood' ? 'selected' : ''}
                                      onClick={() => {
                                        setMsgMoreIndex(null);
                                        mark(turn, 'understood');
                                      }}
                                    >
                                      <Check size={14} />
                                      <span>已理解</span>
                                    </button>
                                    <button
                                      type="button"
                                      role="menuitem"
                                      className={turn.status === 'later' ? 'selected' : ''}
                                      onClick={() => {
                                        setMsgMoreIndex(null);
                                        mark(turn, 'later');
                                      }}
                                    >
                                      <Bookmark size={14} />
                                      <span>稍后再看</span>
                                    </button>
                                  </>
                                )}
                              </motionM.div>
                            )}
                            </ComposerPopoverPresence>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {m.role === 'user' && turn && conversation.messages[i + 1]?.role !== 'assistant' && !busy && (
                    <div className="question-state icon-only">
                      <button
                        type="button"
                        className={turn.status === 'understood' ? 'selected' : ''}
                        aria-label="已理解"
                        title="已理解"
                        onClick={() => mark(turn, 'understood')}
                      >
                        <Check size={15} />
                      </button>
                      <button
                        type="button"
                        className={turn.status === 'later' ? 'selected' : ''}
                        aria-label="稍后再看"
                        title="稍后再看"
                        onClick={() => mark(turn, 'later')}
                      >
                        <Bookmark size={15} />
                      </button>
                    </div>
                  )}
                </motionM.article>
              );
            })}

            {busy && job && conversation.messages[conversation.messages.length - 1]?.role !== 'assistant' && (
              runtime.NATIVE ? (
                <article key="chat-live-tail-slot" className="chat-message assistant chat-live-tail-slot" data-live-tail="true">
                  <ChatAnalysis
                    text={job.reasoning || ''}
                    activity={job.activity}
                    trace={job.trace}
                    elapsedMs={job.reasoningMs}
                    active
                    defaultOpen={thinkingExpanded}
                    onApprove={(aid, ok) => replyAgentApproval(conversation.id, aid, ok)}
                  />
                </article>
              ) : (
                <ChatAnalysis
                  text={job.reasoning || ''}
                  activity={job.activity}
                  trace={job.trace}
                  elapsedMs={job.reasoningMs}
                  active
                  defaultOpen={thinkingExpanded}
                  onApprove={(aid, ok) => replyAgentApproval(conversation.id, aid, ok)}
                />
              )
            )}
            {!busy && conversation.interrupted && !job?.error && (
              <p className="ai-footnote">
                已保留未完成的回答。
                <button
                  className="text-button"
                  onClick={() =>
                    ask(
                      '请从上一条回答中断的位置继续完成，不要重复已讲过的部分；如果中断在公式或句子中，请先补完整。',
                    )
                  }
                >
                  继续生成
                </button>
              </p>
            )}
          </div>

          {awayFromBottom && conversation.messages.length > 0 && (
            runtime.NATIVE ? (
            <div className="scroll-bottom-slot">
              <button
                type="button"
                className="scroll-bottom-pill"
                aria-label="回到底部"
                onClick={() => {
                  hapticTap();
                  stick.current = true;
                  setAwayFromBottom(false);
                  messages.current?.scrollTo({
                    top: messages.current.scrollHeight,
                    behavior: 'smooth',
                  });
                }}
              >
                <ArrowDown size={14} />
                回到底部
              </button>
            </div>
            ) : (
<button
                type="button"
                className="scroll-bottom-pill"
                aria-label="回到底部"
                onClick={() => {
                  hapticTap();
                  stick.current = true;
                  setAwayFromBottom(false);
                  messages.current?.scrollTo({
                    top: messages.current.scrollHeight,
                    behavior: 'smooth',
                  });
                }}
              >
                <ArrowDown size={14} />
                回到底部
              </button>
            )
          )}

          {quote && (
            <div className="study-quote" aria-label="已引用的回复内容">
              <Quote size={12} className="study-quote-icon" aria-hidden="true" />
              <span className="study-quote-text" title={quote.text}>{quote.text}</span>
              <button
                type="button"
                className="icon-button tiny"
                aria-label="取消引用"
                onClick={() => {
                  window.getSelection()?.removeAllRanges();
                  setQuote(undefined);
                }}
              >
                <X size={13} />
              </button>
            </div>
          )}

          {!runtime.NATIVE && !isCloudWeb && !conversation.messages.length && !conversation.draft.trim() && favorites.length > 0 && (
            <div className="ai-preset-strip" aria-label="快捷提问">
              {favorites.map(p => (
                <button key={p.id} disabled={busy || loading} onClick={() => ask(p.prompt)}>
                  {p.label}
                </button>
              ))}
            </div>
          )}

          {(() => {
            const activeErr = (error || job?.error || storageError || job?.storageError || '')
              .replace('[INCOMPLETE] ', '')
              .trim();
            const errKey = `${conversation.id}:${activeErr}`;
            if (!activeErr || dismissedErrorKey === errKey) return null;
            const isRunErr = Boolean(job?.error || unsentQuestion.current?.id === conversation.id);
            const pendingQuestion = unsentQuestion.current?.id === conversation.id ? unsentQuestion.current.question : undefined;
            const continueResponse = Boolean(!pendingQuestion && job?.raw?.trim());
            const missingConnection = /当前账号没有保存自定义 API|自定义 API 连接不可用|自定义 API 尚未选择模型|HTTP 40[13].*\n模型生成|鉴权失败/.test(activeErr);
            const needsModel = /模型.*(?:图片|图像)|(?:图片|图像).*模型/.test(activeErr);
            return (
              <div className="chat-error-bar" role="alert">
                <span className="bottom-error-dot" aria-hidden="true" />
                <span className="bottom-error-text" title={activeErr}>
                  {activeErr}
                </span>
                {activeErr.includes('诊断号') && <button type="button" className="text-button" onClick={async()=>{
                  setEntryNotice(await copyText(activeErr)?'已复制错误详情':'请长按选择错误信息复制');
                }}>复制详情</button>}
                {missingConnection ? (
                  <button type="button" className="text-button" onClick={onConfigure}>配置 API</button>
                ) : isRunErr ? (
                  <button
                    type="button"
                    className="text-button"
                    disabled={busy}
                    onClick={() =>
                      ask(
                        pendingQuestion || (job?.raw?.trim()
                          ? '请从上一条回答中断的位置继续完成，不要重复已讲过的部分；如果中断在公式或句子中，请先补完整。'
                          : job?.lastQuestion ||
                              conversation.messages.filter(m => m.role === 'user').slice(-1)[0]?.content ||
                              '请继续解释'),
                      )
                    }
                  >
                    <RefreshCw size={12} />
                    {continueResponse ? '继续生成' : '重试'}
                  </button>
                ) : error ? null : (
                  <button type="button" className="text-button" onClick={() => persist(true)}>
                    重试保存
                  </button>
                )}
                {isRunErr && needsModel && (
                  <button type="button" className="text-button" onClick={onConfigure}>
                    更换模型
                  </button>
                )}
                <button
                  type="button"
                  className="icon-button chat-error-close"
                  aria-label="关闭报错"
                  onClick={() => {
                    setDismissedErrorKey(errKey);
                    setError('');
                    setStorageError('');
                  }}
                >
                  <X size={13} />
                </button>
              </div>
            );
          })()}

          <div className="agent-composer-shell" data-tour={embedded ? 'yansi-composer' : undefined}>
            <ComposerPopoverPresence>
              {pillMenu === 'model' && (
                <motionM.div
                  key="popover-model"
                  className="agent-pill-popover compact-model-menu"
                  role="region"
                  aria-label="模型与思考模式菜单"
                  {...popoverMotion}
                >
                  <div className="agent-popover-head">
                    <strong>模型与思考</strong>
                    <button type="button" className="icon-button" aria-label="关闭菜单" onClick={() => setPillMenu(null)}>
                      <X size={15} />
                    </button>
                  </div>
                  {!runtime.NATIVE && (
                    <>
                      <div className="agent-popover-row agent-model-row">
                        <span>模型来源</span>
                        <div className="agent-model-options" role="group" aria-label="模型来源">
                          {(['sjtu', 'custom'] as const).map(source => (
                            <button
                              key={source}
                              type="button"
                              className="agent-model-option"
                              aria-pressed={modelSource === source}
                              onClick={() => {
                                if (modelSource === source) return;
                                update(row => ({ ...row, modelSelection: source === 'sjtu'
                                  ? { source: 'sjtu', channel: 'auto' }
                                  : { source: 'custom', model: '' } }), true);
                              }}
                            >
                              {chatModelSources[source]}
                            </button>
                          ))}
                        </div>
                      </div>
                      {modelSource === 'sjtu' ? (
                        <div className="agent-popover-row agent-model-row">
                          <span>致远一号模式</span>
                          <div className="agent-model-options" role="group" aria-label="致远一号模式">
                            {(['auto', 'chat', 'reasoning', 'vision'] as const).map(channel => (
                              <button
                                key={channel}
                                type="button"
                                className="agent-model-option"
                                aria-pressed={sjtuChannel === channel}
                                onClick={() => update(row => ({ ...row, modelSelection: { source: 'sjtu', channel } }), true)}
                              >
                                {sjtuChatChannels[channel]}
                              </button>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="agent-popover-row agent-model-row">
                            <span>对话模型</span>
                            <ChoicePicker
                              label="选择对话模型"
                              value={customModel}
                              options={[{ value: '', label: '智能选择' }, ...customIds.map(id => ({ value: id, label: id }))]}
                              disabled={!customIds.length}
                              onChange={model => update(row => ({ ...row, modelSelection: { source: 'custom', model } }), true)}
                            />
                          </div>
                          {!customIds.length && <small className="agent-popover-note">在模型服务设置中配置自定义 API 后可选。</small>}
                          {effortAvailable ? <EffortControl levels={effortLevels}
                            value={(modelSelection?.source==='custom'?modelSelection.effort:undefined) ?? customProfile?.effort ??
                              (customProfile?.thinkingProtocol==='openai' ? (customProfile.thinkingEnabled?'medium':'auto') : 'auto')}
                            onChange={effort=>update(row=>({...row,modelSelection:{source:'custom',model:customModel,effort}}),true)}/>
                          : null}
                        </>
                      )}
                    </>
                  )}
                  {runtime.NATIVE&&<MobileModelPicker configure={()=>{setPillMenu(null);onConfigure()}}/>}
                  <div className={`agent-popover-row${runtime.NATIVE?' ms-thinking-row':''}`}>
                    <span>{runtime.NATIVE&&<Brain size={14}/>}思考过程</span>
                    <div className="segmented">
                      <button
                        type="button"
                        className={thinkingExpanded ? 'selected' : ''}
                        onClick={() => setThinkingPreference(true)}
                      >
                        始终开启
                      </button>
                      <button
                        type="button"
                        className={!thinkingExpanded ? 'selected' : ''}
                        onClick={() => setThinkingPreference(false)}
                      >
                        精简折叠
                      </button>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="model-pref-link"
                    aria-label="配置模型服务与云端沙箱"
                    title={cloudReady ? '当前使用云端算力沙箱' : '当前使用本机数学沙箱'}
                    onClick={() => {
                      setPillMenu(null);
                      onConfigure();
                    }}
                  >
                    {runtime.NATIVE?<><SlidersHorizontal size={14}/><span>模型能力与推理设置</span><ChevronRight size={15}/></>: '模型与算力设置 ↗'}
                  </button>
                </motionM.div>
              )}

              {pillMenu === 'workspace' && (
                <motionM.div
                  key="popover-workspace"
                  className="agent-pill-popover"
                  role="region"
                  aria-label="工作区与课程上下文菜单"
                  {...popoverMotion}
                >
                  <div className="agent-popover-head">
                    <strong>工作区 / 课程上下文</strong>
                    <button type="button" className="icon-button" aria-label="关闭菜单" onClick={() => setPillMenu(null)}>
                      <X size={15} />
                    </button>
                  </div>
                  <div className="agent-popover-list">
                    <button
                      type="button"
                      className={agentPack === 'general' ? 'selected' : ''}
                      onClick={() => applyWorkspaceMode('general')}
                    >
                      <span>
                        <strong>不使用工作区（通用模式）</strong>
                        <small>通用规划、记忆与数学沙箱</small>
                      </span>
                      {agentPack === 'general' && <Check size={15} />}
                    </button>
                    <button
                      type="button"
                      className={agentPack === 'campus-teaching' && !boundCourseId ? 'selected' : ''}
                      onClick={() => applyWorkspaceMode('campus-teaching')}
                    >
                      <span>
                        <strong>交大教学工作区（全部课程）</strong>
                        <small>挂载课件检索、作业查询与录播定位</small>
                      </span>
                      {agentPack === 'campus-teaching' && !boundCourseId && <Check size={15} />}
                    </button>
                    {courses.map(course => (
                      <button
                        type="button"
                        key={course.id}
                        className={agentPack === 'campus-teaching' && boundCourseId === course.id ? 'selected' : ''}
                        onClick={() => applyWorkspaceMode('campus-teaching', course)}
                      >
                        <span>
                          <strong>{course.name}</strong>
                          <small>{course.code}</small>
                        </span>
                        {agentPack === 'campus-teaching' && boundCourseId === course.id && <Check size={15} />}
                      </button>
                    ))}
                  </div>
                </motionM.div>
              )}

              {pillMenu === 'permission' && (
                <motionM.div
                  key="popover-permission"
                  className={`agent-pill-popover${runtime.NATIVE?' compact-permission-menu':''}`}
                  role="region"
                  aria-label="智能体权限模式菜单"
                  {...popoverMotion}
                >
                  <div className="agent-popover-head">
                    <strong>{runtime.NATIVE?'权限模式':'智能体授权模式'}</strong>
                    <button type="button" className="icon-button" aria-label="关闭菜单" onClick={() => setPillMenu(null)}>
                      <X size={15} />
                    </button>
                  </div>
                  <div className="agent-popover-list">
                    {(['safe', 'workspace', 'full_auto'] as AgentPermissionMode[]).map(modeKey => {
                      const meta = PERMISSION_MODE_META[modeKey];
                      return (
                        <button
                          type="button"
                          key={modeKey}
                          data-permission={modeKey}
                          className={permissionMode === modeKey ? 'selected' : ''}
                          onClick={() => applyPermissionMode(modeKey)}
                        >
                          <span>
                            <strong>{meta.label}</strong>
                            <small>{meta.description}</small>
                          </span>
                          {permissionMode === modeKey && <Check size={15} />}
                        </button>
                      );
                    })}
                  </div>
                </motionM.div>
              )}

              {pillMenu === 'studio' && onOpenStudio && (
                <motionM.div
                  key="popover-studio"
                  className="agent-pill-popover"
                  role="region"
                  aria-label="科研工坊模块快捷入口"
                  {...popoverMotion}
                >
                  <div className="agent-popover-head">
                    <strong>砚思 · 能力开关与扩展配置</strong>
                    <button type="button" className="icon-button" aria-label="关闭菜单" onClick={() => setPillMenu(null)}>
                      <X size={15} />
                    </button>
                  </div>
                  <div className="agent-popover-list">
                    {(
                      [
                        ['capabilities', '内置自主能力开关', '科研检索 · 源码对照 · 出图沙箱 · 三视角审稿'],
                        ['mcp', 'MCP 外部扩展网关', `已启用 ${cloud.health?.mcp_enabled_count ?? cloud.mcpServers.filter(s => s.enabled).length} 个 MCP 服务`],
                        ['rag', '知识库、记忆与 CSV 数据', cloud.health?.rag?.config?.mode === 'off' ? 'RAG 未启动 (0 MB) · 支持硅基流动/演示包' : `已挂载 (${cloud.health?.rag?.config?.mode})`],
                      ] as Array<[StudioTab, string, string]>
                    ).map(([tabKey, title, desc]) => (
                      <button
                        type="button"
                        key={tabKey}
                        onClick={() => {
                          setPillMenu(null);
                          onOpenStudio(tabKey);
                        }}
                      >
                        <span>
                          <strong>{title}</strong>
                          <small>{desc}</small>
                        </span>
                      </button>
                    ))}
                  </div>
                </motionM.div>
              )}

              {detectedTrigger?.type === 'slash' && slashItems.length > 0 && (
                <motionM.div
                  key="popover-slash"
                  className="composer-slash-popover"
                  role="listbox"
                  aria-label="快捷能力与 Skill 列表"
                  {...popoverMotion}
                >
                  {slashItems.map((item, idx) => (
                    <button
                      type="button"
                      role="option"
                      aria-selected={idx === activeTriggerIndex}
                      key={item.kind === 'workflow' ? item.workflow.id : item.id}
                      className={idx === activeTriggerIndex ? 'active' : ''}
                      onMouseDown={e => {
                        e.preventDefault();
                        handleSelectSlash(item);
                      }}
                    >
                      <span className="slash-badge">
                        {item.kind === 'workflow'
                          ? item.workflow.slash
                          : item.kind === 'capability'
                            ? item.slash
                            : `/${item.title}`}
                      </span>
                      <span className="slash-copy">
                        <strong>{item.kind === 'workflow' ? item.workflow.title : item.title}</strong>
                        <small>{item.kind === 'workflow' ? item.workflow.subtitle : item.subtitle}</small>
                      </span>
                    </button>
                  ))}
                </motionM.div>
              )}

              {detectedTrigger?.type === 'mention' && mentionItems.length > 0 && (
                <motionM.div
                  key="popover-mention"
                  className="composer-slash-popover"
                  role="listbox"
                  aria-label="引用课程与模式"
                  {...popoverMotion}
                >
                  {mentionItems.map((item, idx) => (
                    <button
                      type="button"
                      role="option"
                      aria-selected={idx === activeTriggerIndex}
                      key={item.kind === 'course' ? item.course.id : item.id}
                      className={idx === activeTriggerIndex ? 'active' : ''}
                      onMouseDown={e => {
                        e.preventDefault();
                        handleSelectMention(item);
                      }}
                    >
                      <span className="slash-badge">
                        @{item.kind === 'course' ? item.course.name : item.title.split('（')[0]}
                      </span>
                      <span className="slash-copy">
                        <strong>{item.kind === 'course' ? item.course.name : item.title}</strong>
                        <small>{item.kind === 'course' ? item.course.code : item.subtitle}</small>
                      </span>
                    </button>
                  ))}
                </motionM.div>
              )}
            </ComposerPopoverPresence>

            {importing && <div role="status" className="yansi-pending-ctx">正在上传并检查文件…</div>}
            {localDocs.filter(doc=>doc.id!==droppedResearch?.docId).map(doc=><div key={doc.id} className="yansi-pending-ctx">
              <span style={{overflowWrap:'anywhere'}}>已附加 · {doc.name}</span>
              <button type="button" className="icon-button tiny" disabled={busy} aria-label={'取消附加 '+doc.name}
                onClick={()=>update(row=>({...row,payload:{...row.payload,args:{...row.payload.args,localDocs:localDocs.filter(d=>d.id!==doc.id)}}}),true)}><X size={12}/></button>
            </div>)}
            {!runtime.NATIVE && cloud.pendingContext && (
              <div className="yansi-pending-ctx">
                <span>已附带工坊素材：{cloud.pendingContext.title}</span>
                <button
                  type="button"
                  className="icon-button tiny"
                  aria-label="移除工坊素材"
                  onClick={() => setCloudPendingContext(null)}
                >
                  <X size={12} />
                </button>
              </div>
            )}

            {!isCloudWeb && !runtime.NATIVE && (
              <div className="agent-context-pills">
                <motionM.button
                  type="button"
                  className={`agent-pill yansi-jelly-btn ${pillMenu === 'model' ? 'active' : ''}`}
                  aria-label="切换模型与思考模式"
                  aria-expanded={pillMenu === 'model'}
                  disabled={busy || loading}
                  whileHover={{ y: -1, scale: 1.02 }}
                  whileTap={JELLY_TAP}
                  onClick={() => {
                    hapticTap();
                    setPillMenu(v => (v === 'model' ? null : 'model'));
                  }}
                >
                  <Brain size={13} />
                  <span className="agent-pill-name">
                    {modelName || (runtime.NATIVE ? '未配置模型' : '砚思演示')}
                  </span>
                  <em className="agent-pill-tag">{thinkingExpanded ? '始终开启' : '折叠思考'}</em>
                  <ChevronDown size={12} />
                </motionM.button>

                <motionM.button
                  type="button"
                  className={`agent-pill yansi-jelly-btn ${agentPack === 'general' ? 'muted' : 'bound'} ${pillMenu === 'workspace' ? 'active' : ''}`}
                  aria-label="切换工作区与课程"
                  aria-expanded={pillMenu === 'workspace'}
                  disabled={busy || loading}
                  whileHover={{ y: -1, scale: 1.02 }}
                  whileTap={JELLY_TAP}
                  onClick={() => {
                    hapticTap();
                    setPillMenu(v => (v === 'workspace' ? null : 'workspace'));
                  }}
                >
                  {agentPack === 'general' ? <Folder size={13} /> : <FolderOpen size={13} />}
                  <span className="agent-pill-name">{workspaceLabel}</span>
                  <ChevronDown size={12} />
                </motionM.button>

                <motionM.button
                  type="button"
                  className={`agent-pill yansi-jelly-btn ${pillMenu === 'permission' ? 'active' : ''}`}
                  data-permission={permissionMode}
                  aria-label="切换智能体权限模式"
                  aria-expanded={pillMenu === 'permission'}
                  disabled={busy || loading}
                  whileHover={{ y: -1, scale: 1.02 }}
                  whileTap={JELLY_TAP}
                  onClick={() => {
                    hapticTap();
                    setPillMenu(v => (v === 'permission' ? null : 'permission'));
                  }}
                >
                  {permissionMode === 'full_auto' ? <ShieldAlert size={13}/> : permissionMode === 'safe' ? <Shield size={13}/> : <ShieldCheck size={13}/>}
                  <span className="agent-pill-name">{PERMISSION_MODE_META[permissionMode].shortLabel}</span>
                  <ChevronDown size={12} />
                </motionM.button>

                <motionM.button
                  type="button"
                  className="agent-pill skill-trigger skill-pill yansi-jelly-btn"
                  aria-label="选择学习 skill"
                  data-chat-hint="选择学习技能"
                  disabled={busy || loading}
                  whileHover={{ y: -1, scale: 1.02 }}
                  whileTap={JELLY_TAP}
                  onClick={() => setShowSkills(true)}
                >
                  <Sparkles size={13} />
                  <span className="agent-pill-name">
                    {skillLabel(conversation.payload.args.learningSkill) === '自动选择'
                      ? 'Skill · 自动'
                      : skillLabel(conversation.payload.args.learningSkill)}
                  </span>
                </motionM.button>

                <motionM.button
                  type="button"
                  className="agent-pill tool-pill yansi-jelly-btn"
                  aria-label="提问资料"
                  data-chat-hint="附加课程文档或讲义"
                  disabled={busy}
                  whileHover={{ y: -1, scale: 1.02 }}
                  whileTap={JELLY_TAP}
                  onClick={materials}
                >
                  <Paperclip size={13} />
                  <span>资料</span>
                </motionM.button>

                <motionM.button
                  type="button"
                  className="agent-pill tool-pill yansi-jelly-btn"
                  aria-label="上传草稿图片"
                  data-chat-hint="上传草稿或错题照片"
                  disabled={busy}
                  whileHover={{ y: -1, scale: 1.02 }}
                  whileTap={JELLY_TAP}
                  onClick={() => imageUpload.current?.click()}
                >
                  <ImagePlus size={13} />
                  <span>图片</span>
                </motionM.button>
                <input
                  ref={imageUpload}
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={e => void onDraftImageChange(e)}
                />
              </div>
            )}

            {runtime.NATIVE&&<>
                <input
                  ref={imageUpload}
                  type="file"
                  accept="image/*"
                  style={{ display: 'none' }}
                  onChange={e => void onDraftImageChange(e)}
                />
              <NativePopoverPresence>
              {pillMenu==='tools'&&(runtime.NATIVE ? (
                <motionM.div
                  key="native-tools-popover"
                  initial={popoverMotion.initial}
                  animate={popoverMotion.animate}
                  exit={popoverMotion.exit}
                  transition={popoverMotion.transition}
                  role="region" aria-label="添加资料与工作区" className="agent-pill-popover ms-tools-pop">
                <motionM.button
                  type="button"
                  className={`agent-pill yansi-jelly-btn ${agentPack === 'general' ? 'muted' : 'bound'} `}
                  aria-label="切换工作区与课程"
                  aria-haspopup="true"
                  disabled={busy || loading}
                  whileHover={{ y: -1, scale: 1.02 }}
                  whileTap={JELLY_TAP}
                  onClick={() => {
                    hapticTap();
                    setPillMenu(v => (v === 'workspace' ? null : 'workspace'));
                  }}
                >
                  {agentPack === 'general' ? <Folder size={13} /> : <FolderOpen size={13} />}
                  <span className="agent-pill-name">{workspaceLabel}</span>
                  <ChevronDown size={12} />
                </motionM.button>

                <motionM.button
                  type="button"
                  className="agent-pill yansi-jelly-btn"
                  data-permission={permissionMode}
                  aria-label="切换智能体权限模式"
                  aria-haspopup="true"
                  disabled={busy || loading}
                  whileHover={{ y: -1, scale: 1.02 }}
                  whileTap={JELLY_TAP}
                  onClick={() => {
                    hapticTap();
                    setPillMenu(v => (v === 'permission' ? null : 'permission'));
                  }}
                >
                  {permissionMode === 'full_auto' ? <ShieldAlert size={13}/> : permissionMode === 'safe' ? <Shield size={13}/> : <ShieldCheck size={13}/>}
                  <span className="agent-pill-name">{PERMISSION_MODE_META[permissionMode].shortLabel}</span>
                  <ChevronDown size={12} />
                </motionM.button>

                <motionM.button
                  type="button"
                  className="agent-pill skill-trigger skill-pill yansi-jelly-btn"
                  aria-label="选择学习 skill"
                  data-chat-hint="选择学习技能"
                  disabled={busy || loading}
                  whileHover={{ y: -1, scale: 1.02 }}
                  whileTap={JELLY_TAP}
                  onClick={() => {setPillMenu(null);setShowSkills(true)}}
                >
                  <Sparkles size={13} />
                  <span className="agent-pill-name">
                    {skillLabel(conversation.payload.args.learningSkill) === '自动选择'
                      ? 'Skill · 自动'
                      : skillLabel(conversation.payload.args.learningSkill)}
                  </span>
                </motionM.button>

                <motionM.button
                  type="button"
                  className="agent-pill tool-pill yansi-jelly-btn"
                  aria-label="提问资料"
                  data-chat-hint="附加课程文档或讲义"
                  disabled={busy}
                  whileHover={{ y: -1, scale: 1.02 }}
                  whileTap={JELLY_TAP}
                  onClick={()=>{setPillMenu(null);materials()}}
                >
                  <Paperclip size={13} />
                  <span>资料</span>
                </motionM.button>

                <motionM.button
                  type="button"
                  className="agent-pill tool-pill yansi-jelly-btn"
                  aria-label="上传草稿图片"
                  data-chat-hint="上传草稿或错题照片"
                  disabled={busy}
                  whileHover={{ y: -1, scale: 1.02 }}
                  whileTap={JELLY_TAP}
                  onClick={() => {setPillMenu(null);imageUpload.current?.click()}}
                >
                  <ImagePlus size={13} />
                  <span>图片</span>
                </motionM.button>
                {favorites.length>0&&<><strong className="ms-pop-label">快捷提问</strong><div className="ms-quick-prompts">{favorites.map(p=><button key={p.id} type="button" disabled={busy||loading} onClick={()=>{setPillMenu(null);update(row=>({...row,draft:row.draft?row.draft+'\n'+p.prompt:p.prompt}))}}>{p.label}</button>)}</div></>}
                </motionM.div>
              ) : (
                <div role="region" aria-label="添加资料与工作区" className="agent-pill-popover ms-tools-pop">
                <motionM.button
                  type="button"
                  className={`agent-pill yansi-jelly-btn ${agentPack === 'general' ? 'muted' : 'bound'} `}
                  aria-label="切换工作区与课程"
                  aria-haspopup="true"
                  disabled={busy || loading}
                  whileHover={{ y: -1, scale: 1.02 }}
                  whileTap={JELLY_TAP}
                  onClick={() => {
                    hapticTap();
                    setPillMenu(v => (v === 'workspace' ? null : 'workspace'));
                  }}
                >
                  {agentPack === 'general' ? <Folder size={13} /> : <FolderOpen size={13} />}
                  <span className="agent-pill-name">{workspaceLabel}</span>
                  <ChevronDown size={12} />
                </motionM.button>

                <motionM.button
                  type="button"
                  className="agent-pill yansi-jelly-btn"
                  data-permission={permissionMode}
                  aria-label="切换智能体权限模式"
                  aria-haspopup="true"
                  disabled={busy || loading}
                  whileHover={{ y: -1, scale: 1.02 }}
                  whileTap={JELLY_TAP}
                  onClick={() => {
                    hapticTap();
                    setPillMenu(v => (v === 'permission' ? null : 'permission'));
                  }}
                >
                  {permissionMode === 'full_auto' ? <ShieldAlert size={13}/> : permissionMode === 'safe' ? <Shield size={13}/> : <ShieldCheck size={13}/>}
                  <span className="agent-pill-name">{PERMISSION_MODE_META[permissionMode].shortLabel}</span>
                  <ChevronDown size={12} />
                </motionM.button>

                <motionM.button
                  type="button"
                  className="agent-pill skill-trigger skill-pill yansi-jelly-btn"
                  aria-label="选择学习 skill"
                  data-chat-hint="选择学习技能"
                  disabled={busy || loading}
                  whileHover={{ y: -1, scale: 1.02 }}
                  whileTap={JELLY_TAP}
                  onClick={() => {setPillMenu(null);setShowSkills(true)}}
                >
                  <Sparkles size={13} />
                  <span className="agent-pill-name">
                    {skillLabel(conversation.payload.args.learningSkill) === '自动选择'
                      ? 'Skill · 自动'
                      : skillLabel(conversation.payload.args.learningSkill)}
                  </span>
                </motionM.button>

                <motionM.button
                  type="button"
                  className="agent-pill tool-pill yansi-jelly-btn"
                  aria-label="提问资料"
                  data-chat-hint="附加课程文档或讲义"
                  disabled={busy}
                  whileHover={{ y: -1, scale: 1.02 }}
                  whileTap={JELLY_TAP}
                  onClick={()=>{setPillMenu(null);materials()}}
                >
                  <Paperclip size={13} />
                  <span>资料</span>
                </motionM.button>

                <motionM.button
                  type="button"
                  className="agent-pill tool-pill yansi-jelly-btn"
                  aria-label="上传草稿图片"
                  data-chat-hint="上传草稿或错题照片"
                  disabled={busy}
                  whileHover={{ y: -1, scale: 1.02 }}
                  whileTap={JELLY_TAP}
                  onClick={() => {setPillMenu(null);imageUpload.current?.click()}}
                >
                  <ImagePlus size={13} />
                  <span>图片</span>
                </motionM.button>
                {favorites.length>0&&<><strong className="ms-pop-label">快捷提问</strong><div className="ms-quick-prompts">{favorites.map(p=><button key={p.id} type="button" disabled={busy||loading} onClick={()=>{setPillMenu(null);update(row=>({...row,draft:row.draft?row.draft+'\n'+p.prompt:p.prompt}))}}>{p.label}</button>)}</div></>}
                </div>
              ))}
              </NativePopoverPresence>
            </>}
            {isCloudWeb && playbooks.length > 0 && (
              <div className="yansi-playbook-strip" aria-label="我的可复用工作流">
                <span className="yansi-playbook-label">
                  <BookmarkCheck size={12} />
                  <span>工作流</span>
                </span>
                {playbooks.slice(0, 5).map(pb => (
                  <motionM.span key={pb.id} whileTap={JELLY_TAP} className="yansi-playbook-chip">
                    <button
                      type="button"
                      style={{ border: 0, background: 'transparent', color: 'inherit', font: 'inherit', cursor: 'pointer', padding: 0 }}
                      onClick={() => {
                        hapticTap();
                        update(row => ({ ...row, draft: pb.prompt }), true);
                        queueMicrotask(() => composer.current?.focus());
                      }}
                    >
                      {pb.name}
                    </button>
                    <button
                      type="button"
                      className="yansi-playbook-chip-del"
                      aria-label={`删除工作流 ${pb.name}`}
                      onClick={() => deletePlaybook(pb.id)}
                    >
                      <X size={11} />
                    </button>
                  </motionM.span>
                ))}
              </div>
            )}

            <form
              className={`ai-compose study-compose yansi-drop-host ${expandedInput ? 'composer-expanded' : ''} ${isCloudWeb ? 'yansi-unified-composer' : ''}`}
              onDragEnter={e => {
                if (!isCloudWeb) return;
                if (e.dataTransfer?.types?.includes('Files')) {
                  e.preventDefault();
                  setComposerDragOver(true);
                }
              }}
              onDragOver={e => {
                if (!isCloudWeb) return;
                if (e.dataTransfer?.types?.includes('Files')) {
                  e.preventDefault();
                  setComposerDragOver(true);
                }
              }}
              onDragLeave={e => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) {
                  setComposerDragOver(false);
                }
              }}
              onDrop={handleComposerDrop}
              onSubmit={e => {
                e.preventDefault();
                ask();
              }}
            >
              <AnimatePresence>
                {composerDragOver && isCloudWeb && (
                  <motionM.div
                    key="chat-drop-overlay"
                    className="yansi-drop-overlay"
                    initial={{ opacity: 0, scale: 0.97 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.97 }}
                    transition={SOFT_SPRING}
                  >
                    <Upload size={20} />
                    <strong>拖入 PDF、课件、表格或文稿</strong>
                    <small>每次一份，最多 20 MB</small>
                  </motionM.div>
                )}
              </AnimatePresence>

              {droppedResearch && localDocs.some(doc=>doc.id===droppedResearch.docId) && (
                <div className="yansi-dropped-chip">
                  <div className="yansi-dropped-chip-meta">
                    {droppedResearch.fileType === 'csv' ? (
                      <FileSpreadsheet size={14} />
                    ) : (
                      <FileText size={14} />
                    )}
                    <strong>{droppedResearch.name}</strong>
                    <span>({droppedResearch.previewMeta})</span>
                  </div>
                  <div className="yansi-dropped-chip-actions">
                    {cloud.online && (
                      <button
                        type="button"
                        className="yansi-dot-mini-btn accent"
                        onClick={() => void launchAsyncFromDrop()}
                      >
                        {droppedResearch.fileType === 'csv' ? '后台异步出图' : '后台异步审稿'}
                      </button>
                    )}
                    <button
                      type="button"
                      className="icon-button tiny"
                      aria-label="移除拖入文件"
                      onClick={() => {
                        setDroppedResearch(null);
                        update(row=>({...row,payload:{...row.payload,args:{...row.payload.args,
                          localDocs:localDocs.filter(doc=>doc.id!==droppedResearch.docId)}}}),true);
                      }}
                    >
                      <X size={12} />
                    </button>
                  </div>
                </div>
              )}

              <input
                ref={researchUploadRef}
                type="file"
                accept=".pdf,application/pdf,.ppt,.pptx,.doc,.docx,.xls,.xlsx,.tsv,.odt,.odp,.rtf,.ipynb,.zip,.json,.srt,.vtt,.tex,.py,.m,.cpp,.c,.js,.log,.csv,.md,.txt"
                style={{ display: 'none' }}
                onChange={e => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void ingestResearchDrop(f);
                }}
              />

              {activeSkill !== 'none' && activeSkill !== 'auto' && (
                <div className="compose-skill">
                  <Sparkles size={12} />
                  <span>已注入 · {skillLabel(activeSkill)}</span>
                  <button
                    type="button"
                    aria-label="清除学习 skill"
                    onClick={() =>
                      update(
                        row => ({
                          ...row,
                          payload: {
                            ...row.payload,
                            args: { ...row.payload.args, learningSkill: 'none' },
                          },
                        }),
                        true,
                      )
                    }
                  >
                    <X size={13} />
                  </button>
                </div>
              )}

              {typeof conversation.payload.args.screenshot === 'string' && (
                <div className="compose-attachment">
                  <button type="button" aria-label="编辑提问截图" onClick={() => setCrop(true)}>
                    <img src={conversation.payload.args.screenshot} alt="待发送截图" />
                    <span>标记 / 裁剪</span>
                  </button>
                  {chatImages(conversation.payload.args).slice(1).map((src, i) =>
                    <img key={i} src={src} alt={`待发送截图 ${i + 2}`}/>,
                  )}
                  <button
                    type="button"
                    className="icon-button"
                    aria-label="移除提问截图"
                    onClick={() =>
                      update(row => {
                        const args = { ...row.payload.args };
                        delete args.screenshot;
                        delete args.images;
                        args.excludePreviousImage = true;
                        if (Array.isArray(args.sourceManifest)) {
                          args.sourceManifest = args.sourceManifest.filter(
                            (entry: { kind?: unknown }) => entry?.kind !== 'image',
                          );
                        }
                        return { ...row, payload: { ...row.payload, args } };
                      })
                    }
                  >
                    <X size={15} />
                  </button>
                </div>
              )}

              <div className={isCloudWeb ? 'compose-main yansi-unified-main' : runtime.NATIVE?'compose-main ms-compose-main':'compose-main'}>
                <div className="study-compose-input" ref={inputWrapRef}>
                  <textarea
                    ref={composer}
                    className="study-chat-input"
                    rows={1}
                    aria-label="向学习助手提问"
                    onPaste={event=>{
                      const image = Array.from(event.clipboardData.items || []).find(item=>item.kind==='file'&&item.type.startsWith('image/'))?.getAsFile()
                        || Array.from(event.clipboardData.files || []).find(file=>file.type.startsWith('image/'));
                      if (!image) return;
                      if (!event.clipboardData.getData('text/plain')) event.preventDefault();
                      void attachDraftImage(image);
                    }}
                    aria-keyshortcuts="Enter Shift+Enter"
                    onKeyDown={e => {
                      if (detectedTrigger && triggerItemCount > 0) {
                        if (e.key === 'ArrowDown') {
                          e.preventDefault();
                          setActiveTriggerIndex(i => (i + 1) % triggerItemCount);
                          return;
                        }
                        if (e.key === 'ArrowUp') {
                          e.preventDefault();
                          setActiveTriggerIndex(i => (i - 1 + triggerItemCount) % triggerItemCount);
                          return;
                        }
                        if (
                          e.key === 'Enter' &&
                          !e.shiftKey &&
                          !e.nativeEvent.isComposing &&
                          e.keyCode !== 229
                        ) {
                          e.preventDefault();
                          if (detectedTrigger.type === 'slash' && slashItems[activeTriggerIndex]) {
                            handleSelectSlash(slashItems[activeTriggerIndex]);
                          } else if (
                            detectedTrigger.type === 'mention' &&
                            mentionItems[activeTriggerIndex]
                          ) {
                            handleSelectMention(mentionItems[activeTriggerIndex]);
                          }
                          return;
                        }
                        if (e.key === 'Escape') {
                          e.preventDefault();
                          setDismissedDraft(conversation.draft);
                          return;
                        }
                      }

                      if (
                        e.key === 'Enter' &&
                        !e.shiftKey &&
                        !e.nativeEvent.isComposing &&
                        e.keyCode !== 229
                      ) {
                        e.preventDefault();
                        ask();
                      }
                    }}
                    placeholder={
                      busy
                        ? '输入引导消息，发送后接着回答…'
                        : suggestion
                        ? suggestion
                        : !isCloudWeb
                          ? '输入消息…'
                          : isEmptyCloudHome
                            ? CLOUD_PLACEHOLDERS[placeholderIdx]
                            : '向砚思提问，或安排检索、推导与分析任务…'
                    }
                    disabled={loading}
                    value={conversation.draft}
                    onFocus={() => {
                      setComposerFocused(true);
                      if (suggestion && !current.current.draft && !busy) {
                        update(row => ({ ...row, draft: suggestion }));
                      }
                    }}
                    onBlur={() => setComposerFocused(false)}
                    onChange={e => {
                      setDismissedDraft(null);
                      update(row => ({ ...row, draft: e.target.value }));
                    }}
                  />
                </div>
                {isCloudWeb ? (
                  <div className="yansi-composer-bar">
                    <div className="yansi-composer-tools">
                      <motionM.button
                        type="button"
                        className={`yansi-bar-pill yansi-jelly-btn ${pillMenu === 'model' ? 'active' : ''}`}
                        aria-label="切换模型与思考模式"
                        aria-expanded={pillMenu === 'model'}
                        disabled={loading}
                        whileHover={{ y: -1, scale: 1.02 }}
                        whileTap={JELLY_TAP}
                        onClick={() => {
                          hapticTap();
                          setPillMenu(v => (v === 'model' ? null : 'model'));
                        }}
                      >
                        <Brain size={13} />
                        <span>
                          {modelLabel}
                        </span>
                        <ChevronDown size={11} />
                      </motionM.button>

                      <motionM.button
                        type="button"
                        className={`yansi-bar-pill yansi-jelly-btn ${pillMenu === 'workspace' ? 'active' : ''}`}
                        aria-label="切换工作区与课程"
                        aria-expanded={pillMenu === 'workspace'}
                        disabled={busy || loading}
                        whileHover={{ y: -1, scale: 1.02 }}
                        whileTap={JELLY_TAP}
                        onClick={() => {
                          hapticTap();
                          setPillMenu(v => (v === 'workspace' ? null : 'workspace'));
                        }}
                      >
                        {agentPack === 'general' ? <Folder size={13} /> : <FolderOpen size={13} />}
                        <span>{workspaceLabel}</span>
                      </motionM.button>

                      <motionM.button
                        type="button"
                        className="yansi-bar-icon yansi-jelly-btn"
                        aria-label="选择学习 skill"
                        data-chat-hint="选择学习技能"
                        disabled={busy || loading}
                        whileHover={{ y: -1, scale: 1.06 }}
                        whileTap={JELLY_TAP}
                        onClick={() => setShowSkills(true)}
                      >
                        <Sparkles size={14} />
                      </motionM.button>

                      <motionM.button
                        type="button"
                        className="yansi-bar-icon yansi-jelly-btn"
                        aria-label="提问资料"
                        data-chat-hint="附加课程资料"
                        disabled={busy}
                        whileHover={{ y: -1, scale: 1.06 }}
                        whileTap={JELLY_TAP}
                        onClick={materials}
                      >
                        <Paperclip size={14} />
                      </motionM.button>

                      <motionM.button
                        type="button"
                        className="yansi-bar-icon yansi-jelly-btn"
                        aria-label="上传草稿图片"
                        data-chat-hint="上传图片或截图"
                        disabled={busy}
                        whileHover={{ y: -1, scale: 1.06 }}
                        whileTap={JELLY_TAP}
                        onClick={() => imageUpload.current?.click()}
                      >
                        <ImagePlus size={14} />
                      </motionM.button>

                      <input
                        ref={imageUpload}
                        type="file"
                        accept="image/*"
                        style={{ display: 'none' }}
                        onChange={e => void onDraftImageChange(e)}
                      />
                      <span className="yansi-composer-upload-group">
                        <motionM.button
                          type="button"
                          className="yansi-bar-icon yansi-jelly-btn"
                          aria-label="上传 PDF、Office 文档、表格或文稿"
                          data-chat-hint="上传本地文件，每份最多 20 MB"
                          disabled={busy}
                          whileHover={{ y: -1, scale: 1.06 }}
                          whileTap={JELLY_TAP}
                          onClick={() => researchUploadRef.current?.click()}
                        >
                          <Upload size={14} />
                        </motionM.button>
                        <ChatContextIndicator conversation={conversation} hidden={loading} />
                      </span>
                    </div>

                    <div className="yansi-composer-submit">
                      {(composerMultiline || expandedInput) && (
                        <button
                          type="button"
                          className="compose-expand is-emerging"
                          title={expandedInput ? '收起输入框' : '扩大输入框'}
                          aria-label={expandedInput ? '收起输入框' : '扩大输入框'}
                          aria-expanded={expandedInput}
                          onClick={() => {
                            setExpandedInput(v => !v);
                            queueMicrotask(() => composer.current?.focus());
                          }}
                        >
                          {expandedInput ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                        </button>
                      )}
                      {busy && (
                        <motionM.button
                          type="button"
                          className="yansi-send-btn yansi-jelly-btn"
                          aria-label="停止生成"
                          whileHover={{ scale: 1.07 }}
                          whileTap={JELLY_BUTTON_TAP}
                          onClick={() => {
                            hapticTap();
                            stopChat(conversation.id);
                          }}
                        >
                          <Square size={15} />
                        </motionM.button>
                      )}
                      {(!busy || hasDraftInput) && (
                        <motionM.button
                          type="submit"
                          className="yansi-send-btn yansi-jelly-btn"
                          aria-label={busy ? '发送引导消息' : '发送问题'}
                          title={busy ? '停止当前回答并发送引导消息' : undefined}
                          disabled={loading || importing || (!hasDraftInput && !suggestion)}
                          whileHover={loading || (!conversation.draft.trim() && !suggestion) ? undefined : { scale: 1.08 }}
                          whileTap={loading || (!conversation.draft.trim() && !suggestion) ? undefined : JELLY_BUTTON_TAP}
                        >
                          <motionM.span
                            key={`ai-send-cloud-${sendPulseKey}`}
                            style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                            initial={sendPulseKey > 0 ? { scaleX: 0.78, scaleY: 1.22, y: 2 } : false}
                            animate={{ scaleX: 1, scaleY: 1, y: 0 }}
                            transition={JELLY_SEND_SPRING}
                          >
                            <ArrowUp size={17} />
                          </motionM.span>
                        </motionM.button>
                      )}
                    </div>
                  </div>
                ) : (
                  <>
                    <div className={runtime.NATIVE?"ms-bottom-bar":"ms-bar-pass"}>
                    {runtime.NATIVE&&<><button className="ms-add" type="button" aria-label="添加操作" aria-expanded={pillMenu==='tools'} onClick={()=>setPillMenu(v=>v==='tools'?null:'tools')}><Plus size={20}/></button>
                <motionM.button
                  type="button"
                  className={`agent-pill yansi-jelly-btn ${pillMenu === 'model' ? 'active' : ''}`}
                  aria-label="切换模型与思考模式"
                  aria-expanded={pillMenu === 'model'}
                  disabled={busy || loading}
                  whileHover={{ y: -1, scale: 1.02 }}
                  whileTap={JELLY_TAP}
                  onClick={() => {
                    hapticTap();
                    setPillMenu(v => (v === 'model' ? null : 'model'));
                  }}
                >
                  <Brain size={13} />
                  <span className="agent-pill-name">
                    {modelName || (runtime.NATIVE ? '未配置模型' : '砚思演示')}
                  </span>
                  {strength&&<small className="ms-strength">{strength}</small>}
                  <ChevronDown size={12} />
                </motionM.button>

                <motionM.button
                  type="button"
                  className={`agent-pill ms-permission yansi-jelly-btn ${pillMenu === 'permission' ? 'active' : ''}`}
                  data-permission={permissionMode}
                  aria-label={`智能体权限模式：${PERMISSION_MODE_META[permissionMode].label}，点击切换`}
                  aria-expanded={pillMenu === 'permission'}
                  disabled={busy || loading}
                  whileHover={{ y: -1, scale: 1.02 }}
                  whileTap={JELLY_TAP}
                  onClick={() => {
                    hapticTap();
                    setPillMenu(v => (v === 'permission' ? null : 'permission'));
                  }}
                >
                  {permissionMode === 'full_auto' ? <ShieldAlert size={15}/> : permissionMode === 'safe' ? <Shield size={15}/> : <ShieldCheck size={15}/>}
                  <span className="agent-pill-name ms-permission-label">{PERMISSION_MODE_META[permissionMode].shortLabel}</span>
                </motionM.button>

                    <span className="ms-bar-space"/></>}
                    <ChatContextIndicator conversation={conversation} hidden={loading} />
                    {(composerMultiline || expandedInput) && (
                      <button
                        type="button"
                        className="compose-expand is-emerging"
                        title={expandedInput ? '收起输入框' : '扩大输入框'}
                        aria-label={expandedInput ? '收起输入框' : '扩大输入框'}
                        aria-expanded={expandedInput}
                        onClick={() => {
                          setExpandedInput(v => !v);
                          queueMicrotask(() => composer.current?.focus());
                        }}
                      >
                        {expandedInput ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                      </button>
                    )}
                    {busy && (
                      <motionM.button
                        type="button"
                        className="yansi-jelly-btn"
                        aria-label="停止生成"
                        whileHover={{ scale: 1.07 }}
                        whileTap={JELLY_BUTTON_TAP}
                        onClick={() => {
                          hapticTap();
                          stopChat(conversation.id);
                        }}
                      >
                        <Square size={15} />
                      </motionM.button>
                    )}
                    {(!busy || hasDraftInput) && (
                      <motionM.button
                        type="submit"
                        className="yansi-jelly-btn"
                        aria-label={busy ? '发送引导消息' : '发送问题'}
                        title={busy ? '停止当前回答并发送引导消息' : undefined}
                        disabled={loading || (!hasDraftInput && !suggestion)}
                        whileHover={loading || (!conversation.draft.trim() && !suggestion) ? undefined : { scale: 1.08 }}
                        whileTap={loading || (!conversation.draft.trim() && !suggestion) ? undefined : JELLY_BUTTON_TAP}
                      >
                        <motionM.span
                          key={`ai-send-local-${sendPulseKey}`}
                          style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                          initial={sendPulseKey > 0 ? { scaleX: 0.78, scaleY: 1.22, y: 2 } : false}
                          animate={{ scaleX: 1, scaleY: 1, y: 0 }}
                          transition={JELLY_SEND_SPRING}
                        >
                          <ArrowUp size={18} />
                        </motionM.span>
                      </motionM.button>
                    )}
                    </div>
                  </>
                )}
              </div>
            </form>
          </div>
        </>
      )}

      {showSkills && (
        <LearningSkillPicker
          key={conversation.id}
          scope={scope}
          value={conversation.payload.args.learningSkill}
          onClose={() => setShowSkills(false)}
          onChange={learningSkill =>
            update(row => {
              const starter = !row.draft.trim() ? skillStarter(learningSkill) : '';
              return {
                ...row,
                draft: starter || row.draft,
                payload: {
                  ...row.payload,
                  args: { ...row.payload.args, learningSkill },
                },
              };
            }, true)
          }
        />
      )}
      {note && <ConversationNote key={conversation.id} row={conversation} onClose={() => setNote(false)} />}
      {crop && typeof conversation.payload.args.screenshot === 'string' && (
        <ImageCropper
          image={conversation.payload.args.screenshot}
          onClose={() => setCrop(false)}
          onDone={image => {
            update(row => ({
              ...row,
              payload: { ...row.payload, args: { ...row.payload.args, screenshot: image } },
            }));
            setCrop(false);
          }}
        />
      )}
      {settings && (
        <Modal title="快捷提问" onClose={() => setSettings(false)} wide>
          <p className="paragraph">收藏的前三项显示在输入框旁，点击即可提问。</p>
          <div className="preset-editor">
            {presets.map((p, i) => (
              <div key={p.id}>
                <label>
                  <input
                    type="checkbox"
                    aria-label={`收藏 ${p.label}`}
                    checked={p.favorite}
                    onChange={e =>
                      setPresets(rows =>
                        rows.map((r, n) => (n === i ? { ...r, favorite: e.target.checked } : r)),
                      )
                    }
                  />
                  <Star size={14} />
                  <input
                    aria-label={`预设名称 ${i + 1}`}
                    maxLength={40}
                    value={p.label}
                    onChange={e =>
                      setPresets(rows =>
                        rows.map((r, n) => (n === i ? { ...r, label: e.target.value } : r)),
                      )
                    }
                  />
                  <button
                    className="icon-button"
                    aria-label={`删除预设 ${p.label}`}
                    onClick={() => setPresets(rows => rows.filter((_, n) => n !== i))}
                  >
                    <Trash2 size={14} />
                  </button>
                </label>
                <textarea
                  aria-label={`预设提示词 ${i + 1}`}
                  maxLength={4000}
                  value={p.prompt}
                  onChange={e =>
                    setPresets(rows =>
                      rows.map((r, n) => (n === i ? { ...r, prompt: e.target.value } : r)),
                    )
                  }
                />
              </div>
            ))}
          </div>
          <div className="button-row">
            <button
              className="button secondary"
              disabled={presets.length >= 30}
              onClick={() =>
                setPresets(rows => [
                  ...rows,
                  { id: `preset-${Date.now()}`, label: '我的提问', prompt: '', favorite: false },
                ])
              }
            >
              <Plus size={15} />
              添加
            </button>
            <button
              className="button primary"
              onClick={() => {
                try {
                  const rows = presets.filter(p => p.label.trim() && p.prompt.trim());
                  savePresets(scope, rows);
                  setPresets(rows.length ? rows : loadPresets(scope));
                  setSettings(false);
                } catch {
                  setError('预设保存失败，请检查可用空间');
                }
              }}
            >
              保存
            </button>
          </div>
        </Modal>
      )}
    </div>
  );

  if (!onClose) return body;
  return (
    <ChatWindow
      scope={scope}
      title={conversation.title}
      docked={docked}
      onClose={close}
      onOpenInMain={
        onOpenInMain
          ? () => {
              const targetRow = patchChat({ ...current.current, updatedAt: Date.now() });
              current.current = targetRow;
              if (targetRow.messages.length > 0 && storageScope) {
                void saveConversation(targetRow, { streaming: Boolean(chatJob(targetRow.id)?.busy) })
                  .catch(() => {})
                  .finally(() => onOpenInMain(targetRow.id));
              } else {
                persist(true);
                onOpenInMain(targetRow.id);
              }
            }
          : undefined
      }
    >
      {body}
    </ChatWindow>
  );
}
