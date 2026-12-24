import {MobileModelContext} from './MobileModelPicker';
import {Monitor} from 'lucide-react';
import {useCallback} from 'react';
import { WebDownloads } from './WebDownloads';
import { useTransfers, downloadDocument, forgetTransfer, saveBlob } from './webFiles';
import {clearDocumentEvidence} from './documentEvidence';
import {Today,Storage,Transfer,DownloadFolderCard,MobileMemory} from './MobileSpace';
import {sourceKey,listConversations, type AiPayload} from './chatHistory';
import {ReplyNotice,ReplyReminderSetting} from './ReplyNotice';
import {registerBackHandler, hasOpenModalLayer} from './backStack';
import {setExtraOcclusionSource} from './nativeOcclusion';
import {createPortal} from 'react-dom';
import {hapticSoft} from './haptics';
import {requestNoteOpen} from './noteNavigation';
import {deadlineScheduleText,notificationPermissionText,requestAndroidNotifications,useAndroidNotificationStatus,useAndroidNotificationTarget} from './androidNotifications';
import {BackButton} from './BackButton';
import {requestOpenConversation} from './openConversation';
import { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ChangeEvent, type CSSProperties, type ReactNode } from 'react';
import {byCourse, nextWorkspaceTick} from './workspaceTiming';
import { AnimatePresence, domMax, LazyMotion, LayoutGroup, MotionConfig } from 'motion/react';
import * as m from 'motion/react-m';
import { drillMotion, CARD_HOVER, CARD_TAP, GENTLE_EASE, JELLY_SPRING, JELLY_TAP, MORPH_SPRING, NAV_JELLY_SPRING, SOFT_SPRING } from './motionPresets';
import {safeFile,type StudyHit} from './studyLibrary';
import type {LectureTarget} from './NativePanels';
const DocumentReader = lazy(() => import('./DocumentReader'));
const StudySearch=lazy(()=>import('./StudySearch').then(module=>({default:module.StudySearch})));
const ExamTasks=lazy(()=>import('./ExamTasks').then(module=>({default:module.ExamTasks})));
const HomeworkNotebook=lazy(()=>import('./HomeworkReviewPanel').then(module=>({default:module.HomeworkNotebook})));
import {version as APP_VERSION} from '../package.json';
import { ArrowDown, ArrowDownToLine, ArrowLeftRight, ArrowRight, Bell, BellRing, BookOpen, CalendarDays, Check, CheckCheck, CheckCircle2, ChevronDown, ChevronRight, ChevronUp, CircleHelp, Clock3, CloudUpload, Cpu, Download, ExternalLink, FileText, FolderOpen, GraduationCap, createLucideIcon, ListFilter, LoaderCircle, Network, Pause, Play, RefreshCw, Search, Settings2, ShieldCheck, Sigma, Sparkles, Trash2, UploadCloud, UserRound, Video, Volume2, VolumeX, X } from 'lucide-react';
import { getLectureRecording, courseOriginals, relatedOriginal, lessonFiles, matchingLessons, recordingClock, type DemoRecording } from './lectureDemoData';
import { demoResource,prepareDownload } from './demoDownloads';
import { useLectureCaptions } from './useLectureCaptions';
import { DemoLessons, LectureCredit } from './DemoLessons';
import { captureCardOrigin } from './cardTransition';
import { useRecordingZoom } from './useRecordingZoom';
import { useDualTouchScroll } from './useDualTouchScroll';
import { FileTypeBadge } from './fileTypeBadge';
import { courses as demoCourses, createAssignments, sortAssignments, statusOf, countdown, formatDate, assignmentDueAt, assignmentDayKey, submitDemo, reminderCandidates, toLocalDateTimeInput, DEFAULT_REMINDERS, HOUR } from './domain';
import type { Assignment, Course, CourseFile, DownloadTask, Reminder, ReminderSettings } from './domain';
import * as runtime from './runtime';
import { useLiveCanvas } from './useLiveCanvas';
import { AccountPanel, ModelPanel, NativeDownloadList, NativeAssignmentPanel, NativeRecordings, NativeSyllabus } from './NativePanels';
import {academicTerm,coursesForTerm,defaultStudy,formatCourseCode,studyPreferences,updateStudy,reminderScope,type StudyPreferences} from './study';
import {TermFilter,ItemShell} from './StudyControls';
import {ChoicePicker} from './ChoicePicker';
const AssistantHome = lazy(() => import('./AssistantHome').then(module => ({default: module.AssistantHome})));
const AiChat = lazy(() => import('./AiChat').then(module => ({default: module.AiChat})));
import {useTheme,ThemePicker} from './Theme';
const CraneStepsStage = lazy(() => import('./CraneStepsStage').then(module => ({ default: module.CraneStepsStage })));
import {ProgressScenePicker,useProgressScene} from './ProgressScene';
import {sceneArt} from './ProgressScene';
import {CountUpNumber,useNativeListMotion} from './nativeMotionLib';
import {ProfileAvatar} from './ProfileAvatar';
import {CompletionSummary} from './CompletionSummary';
const LocalSandboxPanel = lazy(() => import('./agent/LocalSandboxPanel').then(module => ({default: module.LocalSandboxPanel})));
import './water.css';
import {UpcomingSchedule} from './UpcomingSchedule';
import {ProactiveBriefing} from './agent/ProactiveBriefing';
import {Columns2,PanelLeft} from 'lucide-react';
import {StudyAiHub,useStudyAi} from './StudyAiHub';
import {clampSplitRatio,decodeWorkspace,initialWorkspace,loadSplitRatio,saveSplitRatio,shouldSplit,snapSplitRatio,workspacePages,toggleWorkspace,swapWorkspace,navigateWorkspace,workspaceDisplay,stableWorkspaceViewport,type WorkspaceDevice,type WorkspaceSide} from './workspace';
import {loadMcpServers} from './agent/mcpConfig';
import './workspace.css';
import './workspaceNativeMotion.css';
import './nativeMotionPolish.css';
import {chatJob,activateChatScope,subscribeChat,chatSummary,latestChat,replyCardState} from './chatSession';
import {BrandIcon} from './BrandIcon';
import {SubmissionCelebration} from './SubmissionCelebration';
import {Modal} from './Modal';
import {ConnectionBanner, DeadlineTools} from './Experience';
import {assignmentCalendar, hasDeadline, matchesAssignment, matchesDeadline, orderCourses, type DeadlineWindow} from './productivity';
import {Pin, Undo2} from 'lucide-react';
import {accountScope,defaultPage,decodePage,pageField,useRememberedState,usePageScroll,type Tab} from './pageMemory';

// Explicit paths avoid missing SVG rect strokes in the Android 10 tablet WebView.
const OverviewIcon = createLucideIcon('Overview', [['path', {d:'M4 3H9Q10 3 10 4V11Q10 12 9 12H4Q3 12 3 11V4Q3 3 4 3Z M15 3H20Q21 3 21 4V7Q21 8 20 8H15Q14 8 14 7V4Q14 3 15 3Z M15 12H20Q21 12 21 13V20Q21 21 20 21H15Q14 21 14 20V13Q14 12 15 12Z M4 16H9Q10 16 10 17V20Q10 21 9 21H4Q3 21 3 20V17Q3 16 4 16Z',key:'overview'}]]);
const NATIVE = runtime.NATIVE;
const ANDROID_FEATURES=NATIVE&&import.meta.env.MODE!=='desktop';

import { Blocks, Plug } from 'lucide-react';
const CourseMistakeNotebook = lazy(() => import('./cloud/CourseMistakeNotebook').then(module => ({ default: module.CourseMistakeNotebook })));
import { ensureSampleMistakesForCourse, useMistakeStore } from './cloud/mistakeStore';
const McpServersPanel = lazy(() => import('./agent/McpServersPanel').then(module => ({default: module.McpServersPanel})));
const CloudMcpPanel = lazy(() => import('./cloud/CloudMcpPanel').then(module => ({default: module.CloudMcpPanel})));
const CloudSandboxPanel = lazy(() => import('./cloud/CloudSandboxPanel').then(module => ({default: module.CloudSandboxPanel})));
import { hasSeenOnboarding } from './cloud/onboardingState';
const OnboardingGuideModal = lazy(() => import('./cloud/OnboardingGuideModal').then(module => ({ default: module.OnboardingGuideModal })));
import { RealDataConnectModal } from './cloud/RealDataConnectModal';
import { RealWebRecordingsPanel } from './cloud/RealWebRecordingsPanel';
import { WorkspaceEntry } from './cloud/WorkspaceEntry';
import { RecordingStudyWorkspace, type RecordingAssistantControls } from './RecordingStudyWorkspace';
import { courseUploadAccept } from './fileSupport';
import { ZhiyuanConfigModal } from './cloud/ZhiyuanConfigModal';
import { ModeStudioModal } from './cloud/ModeStudioModal';
import { DotPetWidget } from './cloud/DotPetWidget';
const DotMemorySettingsModal = lazy(() => import('./cloud/DotMemorySettingsModal').then(module => ({default: module.DotMemorySettingsModal})));
import { ThemeInkToggle } from './ThemeInkToggle';
import { TextSelectionBar } from './TextSelectionBar';
import { WebCollapsibleSidebar, type WebNavItem } from './WebCollapsibleSidebar';
import { decodeSidebarWidgets, defaultSidebarWidgets, moveSidebarCard, SidebarWidgetSettings } from './SidebarWidgetSettings';
import { SidebarTodos } from './SidebarTodos';
import type { SidebarDeadlineInfo } from './SidebarWidgets';
import { cloudApi, type CanvasFileItem } from './cloud/cloudApi';
import { activeCloudPack, checkCanvasAssignment, cloudModelSummary, dismissSharedCloudPack, getCloudState, hasChosenExperienceMode, importSharedCloudPack, initCloudStore, isCloudOnline, refreshCanvasCourseFiles, requestForgeSection, requestOpenForge, setExperienceMode, workspaceScope, switchWorkspace, useCloudStore } from './cloud/cloudStore';
function PresenceCompat({
  children,
  initial,
  mode,
  custom,
}: {
  custom?: number;
  children?: ReactNode;
  initial?: boolean;
  mode?: 'sync' | 'wait' | 'popLayout';
}) {
  return import.meta.env.VITEST ? (
    <>{children}</>
  ) : (
    <AnimatePresence initial={initial} mode={mode} custom={custom}>
      {children}
    </AnimatePresence>
  );
}
function ModalPresence({children}:{children?:ReactNode}) {
  return import.meta.env.VITEST || !NATIVE ? <>{children}</> : <AnimatePresence initial={false}>{children}</AnimatePresence>;
}
type Dialog = 'reminders' | 'notifications' | 'search' | 'about' | 'models' | 'modePacks' | 'sandbox' | 'mcp' | 'dotMemory' | 'mobileMemory' | 'mobileStorage' | 'transfer' | 'login' | null;
interface DemoState { version: 1; assignments: Assignment[]; downloads: DownloadTask[]; reminders: Reminder[]; settings: ReminderSettings; seen: string[]; syncedAt: number;study?:StudyPreferences }
const KEY = 'sjtu-canvas-demo-v1';
function initialState(): DemoState {
  const now = Date.now();
  return { version: 1, assignments: createAssignments(now), downloads: [{ id: 'net:lesson_a5', courseId: 'net', name: '以太网与差错检测 · 随堂讲义.md', progress: 100, status: 'completed' }], reminders: [], settings: DEFAULT_REMINDERS, seen: [], syncedAt: now };
}
function loadState(): DemoState {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s?.version === 1 && Array.isArray(s.assignments) && s.assignments.every((a: Assignment) => typeof a.id === 'string' && Number.isFinite(a.dueAt) && ['unsubmitted','submitted','late'].includes(a.submission)) && Array.isArray(s.downloads) && Array.isArray(s.reminders) && Array.isArray(s.seen) && Array.isArray(s.settings?.offsets)) {
      const fresh=initialState();
      const existing=new Map<string, Assignment>(s.assignments.map((a:Assignment)=>[a.id,a]));
      const assignments=fresh.assignments.map(a=>{
        const old=existing.get(a.id);
        return old?.courseId===a.courseId?{...a,dueAt:old.dueAt,submission:old.submission,submittedAt:old.submittedAt,attachments:old.attachments}:a;
      });
      const retired=new Set(s.assignments.filter((a:Assignment)=>a.courseId==='theory').map((a:Assignment)=>a.id));
      return {...s,assignments,
        reminders:s.reminders.filter((r:Reminder)=>!retired.has(r.assignmentId)),
        downloads:s.downloads.filter((d:DownloadTask)=>d.courseId!=='theory'&&!/:video-a\d+$/.test(d.id)).map((d:DownloadTask)=>d.id==='sample-download'?fresh.downloads[0]:d)};
    }
  } catch { /* Browser storage is optional; the demo remains usable without it. */ }
  return initialState();
}
function Glyph({course, size = 24}: {course: Course; size?: number}) {
  const Icon = { network: Network, sigma: Sigma, cpu: Cpu, spark: Sparkles }[course.glyph] || BookOpen;
  return <span className={`course-glyph ${course.color}`}><Icon size={size} strokeWidth={1.6}/></span>;
}
function IconButton({label, children, onClick, badge}: {label: string; children: ReactNode; onClick: () => void; badge?: boolean}) {
  return <button className="icon-button" aria-label={label} title={label} onClick={onClick}>{children}{badge && <i className="notification-dot"/>}</button>;
}
function Empty({icon = <CheckCheck size={28}/>, title, text}: {icon?: ReactNode; title: string; text: string}) {
  return <div className="empty">{icon}<h3>{title}</h3><p>{text}</p></div>;
}
export default function App({layoutPreview=false,forceWebRail=false}:{layoutPreview?:boolean;forceWebRail?:boolean}) {
  useEffect(()=>{
    if(!NATIVE)return;
    const root=document.documentElement,body=document.body;
    root.classList.add('yansi-native');
    body.classList.add('yansi-native-app');
    // Smoothly expand <details> content height on open without altering native toggle semantics.
    const onToggle=(event:Event)=>{
      const details=event.target as HTMLDetailsElement|null;
      if(!details||details.tagName!=='DETAILS'||!details.open)return;
      if(details.closest('[data-no-details-anim]'))return;
      const panel=Array.from(details.children).find(child=>child.tagName!=='SUMMARY') as HTMLElement|undefined;
      if(!panel||typeof panel.animate!=='function')return;
      const targetHeight=panel.scrollHeight;
      if(targetHeight<=0||targetHeight>1600)return;
      panel.style.overflow='hidden';
      const anim=panel.animate([{height:'0px',opacity:0.2},{height:`${targetHeight}px`,opacity:1}],{duration:210,easing:'cubic-bezier(.22,1,.36,1)'});
      anim.finished.catch(()=>{}).finally(()=>{panel.style.overflow='';});
    };
    document.addEventListener('toggle',onToggle,true);
    return()=>{root.classList.remove('yansi-native');body.classList.remove('yansi-native-app');document.removeEventListener('toggle',onToggle,true);};
  },[]);
  const webTabletMode = forceWebRail || (!NATIVE && !layoutPreview && !import.meta.env.VITEST && runtime.cloudModeFromUrl() !== 'demo');
  const cloud = useCloudStore();
  const [chooseWorkspace, setChooseWorkspace] = useState(() => webTabletMode && !import.meta.env.VITEST && !hasChosenExperienceMode());
  const [connectAfterEntry, setConnectAfterEntry] = useState(() => webTabletMode && sessionStorage.getItem('open-connect-on-entry') === '1');
  useEffect(() => {
    if (webTabletMode) void initCloudStore();
  }, [webTabletMode]);
  useEffect(() => {
    if (chooseWorkspace && (cloud.authStatus?.authenticated || cloud.canvasStatus?.connected)) {
      setExperienceMode('real');
      setChooseWorkspace(false);
    }
  }, [chooseWorkspace, cloud.authStatus?.authenticated, cloud.canvasStatus?.connected]);
  useEffect(() => {
    if (!connectAfterEntry || chooseWorkspace || !cloud.authStatus) return;
    sessionStorage.removeItem('open-connect-on-entry');
    if (cloud.authStatus.account?.is_persistent) {setConnectAfterEntry(false); return;}
    const timer = window.setTimeout(() => {
      window.dispatchEvent(new CustomEvent('yansi-open-real-connect'));
      setConnectAfterEntry(false);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [connectAfterEntry, chooseWorkspace,cloud.authStatus]);

  const live = useLiveCanvas();

  const scope = NATIVE ? accountScope(live.account) : webTabletMode ? workspaceScope(cloud) : 'demo';
  return (
    <MotionConfig reducedMotion={import.meta.env.VITEST ? 'always' : NATIVE ? 'never' : 'user'}>
      <LazyMotion features={domMax}>
        {chooseWorkspace ? <WorkspaceEntry onChoose={mode => {
          switchWorkspace(mode);
          setConnectAfterEntry(mode === 'real' && !cloud.authStatus?.authenticated && !cloud.canvasStatus?.connected);
          setChooseWorkspace(false);
        }}/> : (NATIVE && live.starting) || (webTabletMode && !import.meta.env.VITEST && !cloud.checked) ? (
          <div className="workspace-starting" role="status"><BrandIcon/><span>正在恢复学习空间…</span></div>
        ) : (
          <MobileModelContext.Provider value={live}><CanvasWorkspace key={NATIVE?'native-workspace':scope} live={live} scope={scope} layoutPreview={layoutPreview} webTabletMode={webTabletMode}/></MobileModelContext.Provider>
        )}
      </LazyMotion>
    </MotionConfig>
  );
}
  const toCourseFile = (f: CanvasFileItem): CourseFile => ({
    id: String(f.docId || f.id),
    docId: f.docId || String(f.id),
    name: f.name,
    size: f.size || '已上传',
    kind: (f.kind || 'DOC').toUpperCase(),
    updated: f.updated || (f.source === 'upload' ? '刚刚上传' : '今天'),
    updatedAt: f.updatedAt,
    folderName: f.folderName,
    source: f.source,
    deletable: Boolean(f.deletable),
  });
  const mergeCourseFiles = (base: CourseFile[], remote?: CourseFile[]): CourseFile[] => {
    if (!remote?.length) return base;
    const byKey = new Map(remote.map(item => [item.docId || item.id, item]));
    const matched = new Set<string>();
    const merged = base.map(b => {
      const k = b.docId || b.id;
      const hit = byKey.get(k);
      if (!hit) return b;
      matched.add(k);
      return { ...b, ...hit, docId: hit.docId || b.docId };
    });
    for (const r of remote) {
      const k = r.docId || r.id;
      if (!matched.has(k)) merged.push(r);
    }
    return merged;
  };
function useCanvasCourses(cloud:ReturnType<typeof useCloudStore>){
  return useMemo<Course[]>(() => {
  const canvasColors: Array<Course['color']> = ['blue', 'sand', 'green', 'purple'];
  const canvasGlyphs = ['network', 'sigma', 'cpu', 'spark'];
  const files = byCourse(cloud.canvasStatus?.files || []);
  const announcements = byCourse(cloud.canvasStatus?.announcements || []);
  return (cloud.canvasStatus?.courses || []).map((c, idx) => ({
    id: String(c.id),
    name: c.name,
    code: c.code || `SJTU-${c.id}`,
    teacher: c.teacher || '交大授课教师',
    color: (c.color as Course['color']) || canvasColors[idx % canvasColors.length],
    glyph: canvasGlyphs[idx % canvasGlyphs.length],
    files: (files.get(String(c.id)) || [])
      .map(f => ({
        id: String(f.id),
        docId: f.docId || String(f.id),
        name: f.name,
        size: f.size || 'Canvas',
        kind: (f.kind || 'DOC').toUpperCase(),
        updated: f.updated || '已同步',
        updatedAt: f.updatedAt,
        folderName: f.folderName,
        source: f.source || 'canvas',
        deletable: Boolean(f.deletable),
      })),
    announcements: (announcements.get(String(c.id)) || [])
      .map(a => ({
        id: String(a.id),
        courseId: String(a.courseId),
        title: a.title,
        summary: a.summary,
        postedAt: a.postedAt,
        author: a.author,
      })),
    term: c.term ? { id: `canvas-${c.term}`, name: c.term } : undefined,
  }));
  }, [cloud.canvasStatus?.courses, cloud.canvasStatus?.files, cloud.canvasStatus?.announcements]);
}
const mobilePages:[Tab,string][]=[['dashboard','总览'],['courses','课程'],['assistant','砚思'],['downloads','工作区'],['profile','我的']];
const mainTab=(tab:Tab)=>NATIVE&&tab==='recordings'?'courses':tab;
function CanvasWorkspace({live,scope,layoutPreview,webTabletMode=false}:{live:ReturnType<typeof useLiveCanvas>;scope:string;layoutPreview:boolean;webTabletMode?:boolean}){
  const appearance=useTheme();
  const workspaceCloud=useCloudStore(), real=workspaceCloud.experienceMode==='real', mapped=useCanvasCourses(workspaceCloud);
  const [materialFiles,setMaterialFiles]=useState<Record<string,CourseFile[]>>({});
  const materialCourses=useMemo(()=>(real?mapped:demoCourses).map(c=>({...c,files:mergeCourseFiles(c.files,materialFiles[c.id])})),[real,mapped,materialFiles]);
  const loadMaterialFiles=useCallback(async (course:Course,force=false)=>{
    if(!isCloudOnline())return;
    if(force&&real) await refreshCanvasCourseFiles(course.id);
    const {files}=await cloudApi.listCourseFiles(course.id);
    const rows=files.filter(f=>real?f.source!=='seed':f.source!=='canvas').map(toCourseFile);
    setMaterialFiles(prev=>({...prev,[course.id]:rows}));
  },[real]);
  useEffect(()=>activateChatScope(scope),[scope]);
  const startingLayout = () => {
    const initial = initialWorkspace(scope);
    if (layoutPreview) return { ...initial, enabled: true, left: 'recordings' as const };
    if (webTabletMode && import.meta.env.VITE_YANSI_VISITOR_SESSIONS === '1') {
      return { ...initial, left: 'assistant' as const, right: 'dashboard' as const };
    }
    return initial;
  };
  const [layout,setLayout]=useRememberedState(`${layoutPreview?'canvas-layout-preview-v2':'canvas-workspace-v1'}:${scope}`,startingLayout(),value=>value?decodeWorkspace(value):startingLayout());
  const [splitRatio,setSplitRatio]=useState(()=>loadSplitRatio(scope));
  const [handleMenuOpen,setHandleMenuOpen]=useState(false);
  const [handleMenuLeaving,setHandleMenuLeaving]=useState(false);
  const handleMenuTimer=useRef<ReturnType<typeof setTimeout>>();
  const [draggingSplit,setDraggingSplit]=useState(false);
  const [dockCollapsed,setDockCollapsed]=useState(false);
  const [sidebarWidgets,setSidebarWidgets]=useRememberedState('yansi-web-sidebar-widgets-v1',defaultSidebarWidgets,decodeSidebarWidgets);
  const [sidebarDialog,setSidebarDialog]=useState<'widgets'|'todos'|null>(null);
  const runningChatId=useSyncExternalStore(subscribeChat,()=>{
    const reply=replyCardState(scope);
    return reply.status==='running'?reply.id:undefined;
  });
  const pagesRef=useRef<HTMLDivElement>(null);
  const splitHandleRef=useRef<HTMLDivElement>(null);
  const ratioPillRef=useRef<HTMLSpanElement>(null);
  const splitRaf=useRef(0);
  const splitDrag=useRef<{pointerId:number;startX:number;startRatio:number;moved:boolean}|null>(null);
  const ignoreCapsuleGhostClick=useRef(false);
  const ghostClickTimer=useRef<ReturnType<typeof setTimeout>>();
  useEffect(()=>()=>{clearTimeout(ghostClickTimer.current);clearTimeout(handleMenuTimer.current);cancelAnimationFrame(splitRaf.current);},[]);
  const paintSplitRatio=useCallback((value:number)=>{
    pagesRef.current?.style.setProperty('--split-ratio',String(value));
    if(ratioPillRef.current){
      const pct=Math.round(value*100);
      ratioPillRef.current.textContent=`${pct}% : ${100-pct}%`;
    }
  },[]);
  const changeHandleMenu=useCallback((open:boolean)=>{
    clearTimeout(handleMenuTimer.current);
    if(open){setHandleMenuLeaving(false);setHandleMenuOpen(true);return;}
    if(import.meta.env.VITEST||!NATIVE){setHandleMenuOpen(false);setHandleMenuLeaving(false);return;}
    setHandleMenuLeaving(true);
    handleMenuTimer.current=setTimeout(()=>{setHandleMenuOpen(false);setHandleMenuLeaving(false);},160);
  },[]);
  const splitRatioRef=useRef(splitRatio);
  useEffect(()=>{if(!splitDrag.current?.moved)splitRatioRef.current=splitRatio;},[splitRatio]);
  useEffect(()=>{const next=loadSplitRatio(scope);splitRatioRef.current=next;setSplitRatio(next);setHandleMenuOpen(false);},[scope]);
  const [viewport,setViewport]=useState({width:innerWidth,height:innerHeight}),[device,setDevice]=useState<WorkspaceDevice>();
  useEffect(()=>{let active=true,ticket=0;let timer:ReturnType<typeof setTimeout>|undefined;
    const readDevice=()=>{if(!NATIVE)return;const current=++ticket;void runtime.native<WorkspaceDevice>('deviceInfo').then(value=>{if(active&&ticket===current&&value&&Number.isFinite(value.smallestWidthDp)&&typeof value.landscape==='boolean')setDevice(previous=>previous&&previous.smallestWidthDp===value.smallestWidthDp&&previous.landscape===value.landscape?previous:value);}).catch(()=>{});};
    let frame=0;const resize=()=>{cancelAnimationFrame(frame);frame=requestAnimationFrame(()=>{const focused=document.activeElement;const editing=focused instanceof HTMLElement&&focused.matches('textarea,input:not([type=checkbox]):not([type=button]):not([type=range]),[contenteditable=true]');setViewport(previous=>stableWorkspaceViewport(previous,{width:innerWidth,height:innerHeight},editing));});clearTimeout(timer);timer=setTimeout(readDevice,100);};
    readDevice();window.addEventListener('resize',resize);window.visualViewport?.addEventListener?.('resize',resize);document.addEventListener('focusout',resize);screen.orientation?.addEventListener?.('change',resize);return()=>{active=false;ticket++;cancelAnimationFrame(frame);clearTimeout(timer);window.removeEventListener('resize',resize);window.visualViewport?.removeEventListener?.('resize',resize);document.removeEventListener('focusout',resize);screen.orientation?.removeEventListener?.('change',resize);};
  },[]);
  const screenLandscape=screen.orientation?.type?screen.orientation.type.startsWith('landscape'):device?.landscape;
  const currentDevice=device?{...device,landscape:screenLandscape??device.landscape}:device;
  useEffect(()=>{const nativeFocus=(e:Event)=>{const side=(e as CustomEvent).detail;if(side==='left'||side==='right')setLayout(old=>old.active===side||!old.enabled?old:{...old,active:side});};window.addEventListener('canvas-native-focus',nativeFocus);return()=>window.removeEventListener('canvas-native-focus',nativeFocus)},[]);
  const [viewOverride,setViewOverride]=useState<'auto'|'phone'|'web'>(()=>{
    if(!webTabletMode)return 'auto';
    try {const v=sessionStorage.getItem('yansi-layout-mode');return v==='phone'||v==='web'?v:'auto';}
    catch{return 'auto';}
  });
  const landscapePhone=viewport.width<=960&&viewport.height<=500&&window.matchMedia?.('(pointer: coarse)').matches;
  const useWebRail=webTabletMode&&(viewOverride==='web'||(viewOverride==='auto'&&viewport.width>=760&&!landscapePhone));
  const handset=webTabletMode&&!useWebRail;
  const display=workspaceDisplay(viewport.width,viewport.height,currentDevice),pad=!handset&&display.tablet,
    split=!handset&&shouldSplit(viewport.width,layout,viewport.height,currentDevice);
  function changeView(next:'phone'|'web'){
    const mode=next;
    setViewOverride(mode);
    try {sessionStorage.setItem('yansi-layout-mode',mode);} catch { /* tab storage unavailable */ }
  }
  useEffect(()=>{
    if(!handset&&viewOverride!=='web')return;
    const meta=document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if(!meta)return;
    const original=meta.content;
    meta.content=handset?original+',interactive-widget=resizes-content':'width=1024,viewport-fit=cover';
    return ()=>{meta.content=original;};
  },[viewOverride,handset]);
  const [offlineAlertCount,setOfflineAlertCount]=useState(0);
  const [dotPageContext,setDotPageContext]=useState<{label:string;courseId?:string;docId?:string}>({label:''});
  const [downloadRunning,setDownloadRunning]=useState(false);
  const [sidebarDeadline,setSidebarDeadline]=useState<SidebarDeadlineInfo|null>(null);
  const [onboardingOpen,setOnboardingOpen]=useState(()=>!NATIVE&&!import.meta.env.VITEST&&!hasSeenOnboarding()&&
    getCloudState().experienceMode !== 'real');
  useEffect(()=>{
    if(onboardingOpen){
      setLayout(old=>old[old.active]==='assistant'?old:navigateWorkspace(old,'assistant'));
    }
  },[onboardingOpen]);
  useEffect(()=>{
    const onOpenGuide=()=>{
      setLayout(old=>old[old.active]==='assistant'?old:navigateWorkspace(old,'assistant'));
      setOnboardingOpen(true);
    };
    const onTourNav=(ev:Event)=>{
      const detail=(ev as CustomEvent<{tab?:Tab}>).detail;
      if(detail?.tab)setLayout(old=>old[old.active]===detail.tab!?old:navigateWorkspace(old,detail.tab!));
    };
    window.addEventListener('yansi-open-onboarding',onOpenGuide);
    window.addEventListener('yansi-tour-navigate',onTourNav);
    return()=>{
      window.removeEventListener('yansi-open-onboarding',onOpenGuide);
      window.removeEventListener('yansi-tour-navigate',onTourNav);
    };
  },[]);
  useEffect(()=>{if(!split){setHandleMenuOpen(false);setDraggingSplit(false);setDockCollapsed(false);}},[split]);
  useEffect(()=>{
    if(!handleMenuOpen)return;
    const onDown=(e:PointerEvent)=>{if(!splitHandleRef.current?.contains(e.target as Node))changeHandleMenu(false);};
    if(!NATIVE){
      const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape')setHandleMenuOpen(false);};
      document.addEventListener('pointerdown',onDown);
      document.addEventListener('keydown',onKey);
      return()=>{document.removeEventListener('pointerdown',onDown);document.removeEventListener('keydown',onKey);};
    }
    const onKey=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();changeHandleMenu(false);}};
    document.addEventListener('pointerdown',onDown);
    document.addEventListener('keydown',onKey,true);
    const removeBack=registerBackHandler(35,()=>{if(hasOpenModalLayer())return false;changeHandleMenu(false);return true;});
    return()=>{document.removeEventListener('pointerdown',onDown);document.removeEventListener('keydown',onKey,true);removeBack();};
  },[handleMenuOpen,changeHandleMenu]);
  const change=(side:WorkspaceSide,tab:Tab)=>setLayout(old=>old[side]===tab?old:{...old,[side]:tab});
  const focus=(side:WorkspaceSide)=>setLayout(old=>old.active===side?old:{...old,active:side});
  const applySplitRatio=(next:number,snap=false)=>{
    const value=snap?snapSplitRatio(next):clampSplitRatio(next);
    splitRatioRef.current=value;
    setSplitRatio(value);
    if(snap){
      saveSplitRatio(scope,value);
      requestAnimationFrame(()=>{
        window.dispatchEvent(new Event('resize'));
        window.dispatchEvent(new Event('canvas-floating-layout'));
      });
    }
  };
  useAndroidNotificationTarget(scope,target=>window.dispatchEvent(new CustomEvent(`canvas-open-${target.kind==='ai'?'ai':'deadline'}-${layout.active}`,{detail:target.id})));
  useEffect(()=>{
    const openForge=()=>{
      setLayout(old=>{
        if(old.left==='assistant')return {...old,active:'left'};
        if(old.right==='assistant')return {...old,active:'right'};
        return {...old,[old.active]:'assistant'};
      });
    };
    window.addEventListener('yansi-open-forge',openForge);
    return()=>window.removeEventListener('yansi-open-forge',openForge);
  },[setLayout]);
  useEffect(()=>{
    const onOffline=(ev:Event)=>{
      const detail=(ev as CustomEvent<{pane?:string;alerts?:number;downloading?:boolean;contextLabel?:string;courseId?:string;docId?:string;nextDeadline?:SidebarDeadlineInfo|null}>).detail;
      if(!detail)return;
      if(typeof detail.alerts==='number')setOfflineAlertCount(detail.alerts);
      if(typeof detail.downloading==='boolean')setDownloadRunning(detail.downloading);
      if(typeof detail.contextLabel==='string')setDotPageContext({label:detail.contextLabel,courseId:detail.courseId,docId:detail.docId});
      if(detail.nextDeadline!==undefined)setSidebarDeadline(detail.nextDeadline);
    };
    window.addEventListener('yansi-workspace-telemetry',onOffline);
    window.dispatchEvent(new Event('yansi-request-telemetry'));
    return()=>window.removeEventListener('yansi-workspace-telemetry',onOffline);
  },[]);
  useEffect(()=>{
    const onKeyDown=(e:KeyboardEvent)=>{
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){
        e.preventDefault();
        window.dispatchEvent(new CustomEvent('canvas-open-search-'+layout.active));
      }
    };
    window.addEventListener('keydown',onKeyDown);
    return()=>window.removeEventListener('keydown',onKeyDown);
  },[layout.active]);
  const tabLabels:Record<Tab,string>={dashboard:'概览',courses:'课程',recordings:'录播',assistant:'砚思',downloads:'下载',profile:'设置'};
  const activePageLabel=tabLabels[layout[layout.active]]||'学习空间';
  const icons={dashboard:OverviewIcon,courses:BookOpen,recordings:Video,assistant:Sparkles,downloads:Download,profile:UserRound};
  const webNavItems:WebNavItem[]=[
    {id:'assistant',label:'砚思',hint:'主问答与工坊',renderIcon:active=><Sparkles size={19} strokeWidth={active?2.1:1.75}/>},
    {id:'dashboard',label:'总览',hint:'待办与日程',renderIcon:active=><OverviewIcon size={19} strokeWidth={active?2.1:1.75}/>},
    {id:'courses',label:'课程',hint:'课件与资料',renderIcon:active=><BookOpen size={19} strokeWidth={active?2.1:1.75}/>},
    {id:'recordings',label:'录播',hint:'视频与字幕',renderIcon:active=><Video size={19} strokeWidth={active?2.1:1.75}/>},
    {id:'downloads',label:'下载',hint:'缓存与导出',renderIcon:active=><Download size={19} strokeWidth={active?2.1:1.75}/>,badgeDot:downloadRunning},
    {id:'profile',label:'设置',hint:'记忆与模型',renderIcon:active=><UserRound size={19} strokeWidth={active?2.1:1.75}/>},
  ];
  const renderPane=(side:WorkspaceSide)=><section key={side} className={`workspace-pane ${layout.active===side?'active':''}`} aria-label={`${side==='left'?'左':'右'}栏 ${workspacePages.find(([tab])=>tab===layout[side])?.[1]}`} onPointerDownCapture={()=>focus(side)} onFocusCapture={()=>focus(side)}>
    <LearningApp live={live} scope={scope} appearance={appearance} pane={side==='left'?'primary':'secondary'} paneActive={!split||layout.active===side} workspacePad={split} embedded={split} hideNav={useWebRail} onWebView={handset?()=>changeView('web'):undefined} tabletDevice={NATIVE||layoutPreview?pad:webTabletMode?pad:undefined} fullPreview={layoutPreview||webTabletMode} webTabletMode={webTabletMode} onEditSidebar={useWebRail?()=>setSidebarDialog('widgets'):undefined} workspaceToggle={!split&&!handset&&display.canSplit?<button className="icon-button" aria-label="切换为双栏" title="切换为双栏" onClick={()=>setLayout(toggleWorkspace)}><Columns2 size={21}/></button>:undefined} controlledTab={layout[side]} onTabChange={tab=>change(side,tab)} playbackActive={!split||layout.left!==layout.right||layout.active===side}/>
  </section>;
  const splitHandleNode=(
        <div ref={splitHandleRef} key="split-handle" className={`workspace-split-handle-wrap ${draggingSplit?'is-dragging':''} ${handleMenuOpen?'menu-open':''}`}>
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="调整分屏比例与操作"
            aria-valuenow={Math.round(splitRatio*100)}
            aria-valuemin={30}
            aria-valuemax={70}
            tabIndex={0}
            className="workspace-split-handle"
            onPointerDown={e=>{
              if(e.pointerType==='mouse'&&e.button!==0)return;
              e.stopPropagation();
              e.currentTarget.setPointerCapture?.(e.pointerId);
              splitDrag.current={pointerId:e.pointerId,startX:e.clientX,startRatio:splitRatioRef.current,moved:false};
            }}
            onPointerMove={e=>{
              const drag=splitDrag.current;
              if(!drag||drag.pointerId!==e.pointerId)return;
              const dx=e.clientX-drag.startX;
              if(!drag.moved&&Math.abs(dx)<6)return;
              if(!drag.moved){
                drag.moved=true;
                setDraggingSplit(true);
                changeHandleMenu(false);
              }
              const width=pagesRef.current?.getBoundingClientRect().width||innerWidth||1000;
              const next=clampSplitRatio(drag.startRatio+dx/Math.max(320,width));
              splitRatioRef.current=next;
              if(!splitRaf.current){
                splitRaf.current=requestAnimationFrame(()=>{
                  splitRaf.current=0;
                  paintSplitRatio(splitRatioRef.current);
                });
              }
            }}
            onPointerUp={e=>{
              const drag=splitDrag.current;
              if(!drag||drag.pointerId!==e.pointerId)return;
              splitDrag.current=null;
              cancelAnimationFrame(splitRaf.current);
              splitRaf.current=0;
              if(drag.moved){
                setDraggingSplit(false);
                applySplitRatio(splitRatioRef.current,true);
              }else{
                hapticSoft();
                if(!handleMenuOpen&&e.pointerType==='touch'){
                  ignoreCapsuleGhostClick.current=true;
                  clearTimeout(ghostClickTimer.current);
                  ghostClickTimer.current=setTimeout(()=>{ignoreCapsuleGhostClick.current=false;},380);
                }
                changeHandleMenu(!handleMenuOpen);
              }
            }}
            onPointerCancel={()=>{
              cancelAnimationFrame(splitRaf.current);
              splitRaf.current=0;
              if(splitDrag.current?.moved){
                setDraggingSplit(false);
                applySplitRatio(splitRatioRef.current,true);
              }
              splitDrag.current=null;
            }}
            onKeyDown={e=>{
              if(e.key==='Enter'||e.key===' '){e.preventDefault();changeHandleMenu(!handleMenuOpen);}
              else if(e.key==='ArrowLeft'){e.preventDefault();applySplitRatio(splitRatioRef.current-0.05,true);}
              else if(e.key==='ArrowRight'){e.preventDefault();applySplitRatio(splitRatioRef.current+0.05,true);}
            }}
          >
            <span className="split-handle-dots" aria-hidden="true"><i/><i/><i/></span>
            {draggingSplit&&<span ref={ratioPillRef} className="split-ratio-pill" aria-hidden="true">{Math.round(splitRatioRef.current*100)}% : {100-Math.round(splitRatioRef.current*100)}%</span>}
          </div>
          {handleMenuOpen&&<div className={`split-handle-capsule is-open ${handleMenuLeaving?'is-closing':''}`} role="dialog" aria-label="分屏控制菜单">
            <button
              type="button"
              className="split-capsule-btn"
              onPointerDown={e=>{e.stopPropagation();ignoreCapsuleGhostClick.current=false;}}
              onClick={()=>{if(ignoreCapsuleGhostClick.current)return;hapticSoft();setLayout(swapWorkspace);changeHandleMenu(false);}}
            >
              <ArrowLeftRight size={14}/><span>调换左右栏</span>
            </button>
            <button
              type="button"
              className="split-capsule-core-btn"
              aria-label="收起分屏控制菜单"
              onPointerDown={e=>{e.stopPropagation();ignoreCapsuleGhostClick.current=false;}}
              onClick={()=>{if(ignoreCapsuleGhostClick.current)return;hapticSoft();changeHandleMenu(false);}}
            >
              <span className="split-handle-dots" aria-hidden="true"><i/><i/><i/></span>
            </button>
            <button
              type="button"
              className="split-capsule-btn split-capsule-exit"
              onPointerDown={e=>{e.stopPropagation();ignoreCapsuleGhostClick.current=false;}}
              onClick={()=>{if(ignoreCapsuleGhostClick.current)return;hapticSoft();setLayout(toggleWorkspace);changeHandleMenu(false);}}
            >
              <PanelLeft size={14}/><span>退出分屏</span>
            </button>
          </div>}
        </div>
  );
  const pagesContent=<div className={`workspace-pages ${draggingSplit?'is-split-dragging':''}`} ref={pagesRef} style={split?({'--split-ratio':splitRatio} as CSSProperties):undefined}>
      {!NATIVE
        ? (split?<>{renderPane('left')}{splitHandleNode}{renderPane('right')}</>:renderPane(layout.active))
        : (split?[renderPane('left'),splitHandleNode,renderPane('right')]:[renderPane(layout.active)])}
    </div>;
  function openReplyConversation(id:string) {
    if(layout[layout.active]==='recordings'){
      const resume=new CustomEvent('canvas-resume-lecture-'+layout.active,{detail:id,cancelable:true});
      if(!window.dispatchEvent(resume))return;
    }
    openMainConversation(id);
  }
  function openMainConversation(id: string) {
    setLayout(old => old[old.active] === 'assistant' ? old :
      old.enabled && old.right === 'assistant' ? {...old,active:'right'} :
      old.left === 'assistant' ? {...old,active:'left'} : navigateWorkspace(old,'assistant'));
    if(NATIVE)window.dispatchEvent(new CustomEvent('canvas-close-ai-dock',{detail:{pane:layout.active}}));
    window.dispatchEvent(new CustomEvent('canvas-close-ai-dock'));
    requestOpenConversation(id);
  }
  return <StudyAiHub scope={scope} accountId={live.account?.accountId} courses={NATIVE?live.courses:materialCourses} loadFiles={NATIVE?live.files:loadMaterialFiles}><div data-companion-align={useWebRail && layout[split?'right':layout.active]!=='assistant' ? 'top' : undefined} className={`study-workspace ${split?'workspace-pad':'workspace-phone'} ${split?'split':'single'} ${split&&dockCollapsed?'dock-collapsed':''} ${useWebRail?'yansi-web-shell':handset?'yansi-handset':''}`}>
    {useWebRail&&<WebCollapsibleSidebar
      items={webNavItems}
      onPhoneView={()=>changeView('phone')}
      layout={layout}
      split={split}
      canSplit={display.canSplit}
      resolvedTheme={appearance.resolved}
      viewportWidth={viewport.width}
      scope={scope}
      nextDeadline={sidebarDeadline}
      widgets={sidebarWidgets}
      onUpdateWidgets={setSidebarWidgets}
      onEditWidgets={()=>setSidebarDialog('widgets')}
      onMoveWidget={(from,to)=>setSidebarWidgets(old=>moveSidebarCard(old,from,to))}
      onOpenTodos={()=>setSidebarDialog('todos')}
      onSelectTab={tab=>setLayout(old=>navigateWorkspace(old,tab))}
      onToggleSplit={()=>setLayout(toggleWorkspace)}
      onFocusSide={focus}
      onSwapPanes={()=>setLayout(swapWorkspace)}
      onOpenSearch={()=>window.dispatchEvent(new CustomEvent('canvas-open-search-'+layout.active))}
      onThemeChange={appearance.setMode}
      onOpenDeadline={id=>window.dispatchEvent(new CustomEvent(`canvas-open-deadline-${layout.active}`,{detail:id}))}
      onOpenAsyncTask={taskId=>{
        setLayout(old=>{
          if(old.left==='assistant')return {...old,active:'left'};
          if(old.right==='assistant')return {...old,active:'right'};
          return {...old,[old.active]:'assistant'};
        });
        requestForgeSection(taskId);
      }}
      onOpenConversation={openReplyConversation}
      onOpenApiConfig={()=>window.dispatchEvent(new CustomEvent(`canvas-open-models-${layout.active}`))}
    />}
    {webTabletMode?<div className={useWebRail?'yansi-web-main':'yansi-phone-main'}>{pagesContent}</div>:pagesContent}
    {handset&&viewOverride==='phone'&&<button className="restore-wide-view" type="button" onClick={()=>changeView('web')}><Monitor size={17}/>切换到网页版</button>}
    {!useWebRail&&runningChatId&&<button className="yansi-rail-running workspace-chat-running" type="button" aria-label="回答中，返回正在生成的对话" onClick={()=>openReplyConversation(runningChatId)}><LoaderCircle size={13} className="spin" aria-hidden="true"/>回答中</button>}
    {sidebarDialog==='widgets'&&<SidebarWidgetSettings selected={sidebarWidgets} onChange={setSidebarWidgets} onClose={()=>setSidebarDialog(null)}/>}
    {sidebarDialog==='todos'&&(NATIVE?<ModalPresence><Modal key="sidebar-todos" title="待办" onClose={()=>setSidebarDialog(null)}><Today scope={scope} todosOnly/></Modal></ModalPresence>:<SidebarTodos onClose={()=>setSidebarDialog(null)}/>)}
    {!useWebRail&&split&&<aside className={`workspace-bottom-dock ${dockCollapsed?'is-collapsed':''}`} aria-label="分屏导航">
      {dockCollapsed?<button type="button" className="dock-restore-btn" aria-label="展开分屏导航栏" onClick={()=>{hapticSoft();setDockCollapsed(false);}}>
        <ChevronUp size={15}/>
        <span>{layout.active==='left'?'左栏':'右栏'} · {(NATIVE?mobilePages:workspacePages).find(([t])=>t===mainTab(layout[layout.active]))?.[1]}</span>
      </button>:<>
        <nav aria-label="分屏快捷导航">
          {(NATIVE?mobilePages:workspacePages).map(([tab,label])=>{const Icon=icons[tab];return <button key={tab} type="button" aria-label={label} aria-current={mainTab(layout[layout.active])===tab?'page':undefined} onClick={()=>setLayout(old=>navigateWorkspace(old,tab))}>{mainTab(layout[layout.active])===tab&&<m.b aria-hidden="true" className="phone-nav-thumb" layoutId="split-nav-thumb" transition={JELLY_SPRING}><span key={tab} className="phone-nav-jelly-inner"/></m.b>}<Icon size={18}/><span>{label}</span></button>;})}
        </nav>
        <div className="workspace-dock-actions">
          <button type="button" aria-label="切换为单栏" title="切换为单栏" onClick={()=>setLayout(toggleWorkspace)}><PanelLeft size={18}/></button>
          <button type="button" aria-label="收起分屏导航栏" title="收起导航栏" onClick={()=>{hapticSoft();setDockCollapsed(true);}}><ChevronDown size={16}/></button>
        </div>
      </>}
    </aside>}
    <ReplyNotice scope={scope} onOpen={id=>window.dispatchEvent(new CustomEvent('canvas-open-ai-'+layout.active,{detail:id}))}/>
    {!layoutPreview&&<>

      {!NATIVE&&<DotPetWidget scope={scope} activePageLabel={dotPageContext.label||activePageLabel} courseId={dotPageContext.courseId} docId={dotPageContext.docId} offlineReminderCount={offlineAlertCount} onOpenConversation={openMainConversation}/>}
      <TextSelectionBar scope={NATIVE?scope:undefined} onNotify={msg=>window.dispatchEvent(new CustomEvent('yansi-global-toast',{detail:msg}))}/>
      {!NATIVE&&onboardingOpen&&<Suspense fallback={null}><OnboardingGuideModal open={onboardingOpen} onClose={()=>setOnboardingOpen(false)}/></Suspense>}
    </>}
  </div></StudyAiHub>;
}
function LearningApp({live,scope,appearance,pane,paneActive=true,embedded=false,hideNav=false,controlledTab,onTabChange,workspacePad=false,playbackActive=true,workspaceToggle,tabletDevice,fullPreview=false,webTabletMode=false,onWebView,onEditSidebar}:{live:ReturnType<typeof useLiveCanvas>;scope:string;appearance:ReturnType<typeof useTheme>;pane:'primary'|'secondary';paneActive?:boolean;embedded?:boolean;hideNav?:boolean;controlledTab:Tab;onTabChange:(tab:Tab)=>void;workspacePad?:boolean;playbackActive?:boolean;workspaceToggle?:ReactNode;tabletDevice?:boolean;fullPreview?:boolean;webTabletMode?:boolean;onWebView?:()=>void;onEditSidebar?:()=>void}) {
  const hub=useStudyAi();
  const cloud=useCloudStore();
  const progressScene=useProgressScene();
  const pageScope=scope+(pane==='secondary'?':secondary':'');
  const [page,setPage]=useRememberedState(`canvas-page-v1:${pageScope}`,defaultPage,decodePage);
  const field=<K extends keyof typeof page>(key:K)=>pageField(page,setPage,key);
  const stateKey=scope.startsWith('web:') ? KEY+':'+scope : KEY;
  const [demoState, setDemoState] = useState<DemoState>(() => {
    if(stateKey===KEY)return loadState();
    try {const own=JSON.parse(localStorage.getItem(stateKey)||'null'); if(own?.version===1)return own;} catch {}
    const defaults=initialState();
    return cloud.experienceMode==='real'?{...defaults,assignments:[],downloads:[],seen:[],reminders:[]}:defaults;
  });
  const state = NATIVE ? live.state : demoState;
  const setState = NATIVE ? live.setState : setDemoState;
  const demoTerm = academicTerm(Date.now());
  const isRealMode = !NATIVE && cloud.experienceMode === 'real';
  const realConnected = Boolean(cloud.canvasStatus?.connected || cloud.authStatus?.authenticated);
  const realConnectionChecked = cloud.canvasStatus?.connected === false || cloud.authStatus?.authenticated === false;
  const realUserLabel = cloud.canvasStatus?.user_name || cloud.authStatus?.user?.name || cloud.authStatus?.user?.account || '已接入交大账号';
  const mappedCanvasCourses=useCanvasCourses(cloud);
  const mappedCanvasAssignments = useMemo<Assignment[]>(() => (cloud.canvasStatus?.assignments || []).map(a => ({
    id: String(a.id),
    courseId: String(a.courseId),
    title: a.title,
    description: a.description || '来自交大 Canvas 实时同步作业。',
    dueAt: assignmentDueAt(a.dueAt),
    submission: a.submission,
    ...(a.submittedAt ? { submittedAt: Number(a.submittedAt) } : {}),
  })), [cloud.canvasStatus?.assignments]);
  const [uploadedFilesByCourse, setUploadedFilesByCourse] = useState<Record<string, CourseFile[]>>({});
  const [busyCourseUpload, setBusyCourseUpload] = useState(false);
  const [refreshingCourseFiles, setRefreshingCourseFiles] = useState(false);
  const [fileFolder, setFileFolder] = useState('');
  const [announcementsOpen, setAnnouncementsOpen] = useState(false);
  const baseCourses = NATIVE
    ? live.courses
    : isRealMode
      ? mappedCanvasCourses
      : demoCourses.map(c=>({...c,term:{id:'demo-'+demoTerm.season+'-'+demoTerm.year,name:demoTerm.year+'-'+(demoTerm.year+1)+' '+demoTerm.season}}));
  const allCourses = NATIVE
    ? baseCourses
    : baseCourses.map(c => ({ ...c, files: mergeCourseFiles(c.files, uploadedFilesByCourse[c.id]?.filter(file => file.source !== 'canvas')) }));
  const [now, setNow] = useState(Date.now());
  const [savedTab, setSavedTab] = field('tab');
  const tab=controlledTab;
  const setTab=(next:Tab|((old:Tab)=>Tab))=>{const value=typeof next==='function'?next(tab):next;setSavedTab(value);onTabChange(value);};
  useEffect(()=>{if(savedTab!==controlledTab)setSavedTab(controlledTab);},[controlledTab]);
  const [visitedRecordings,setVisitedRecordings]=useState(tab==='recordings');
  useEffect(()=>{if(tab==='recordings')setVisitedRecordings(true);},[tab]);
  const [visitedDashboard,setVisitedDashboard]=useState(tab==='dashboard');
  useEffect(()=>{if(tab==='dashboard')setVisitedDashboard(true);},[tab]);
  const [previewSize,setPreviewSize] = useState<'phone'|'tablet'>('phone');
  const [screenWidth,setScreenWidth] = useState(window.innerWidth);
  useEffect(()=>{const changed=()=>setScreenWidth(window.innerWidth);window.addEventListener('resize',changed);return()=>window.removeEventListener('resize',changed);},[]);
  const tablet = !embedded&&(tabletDevice??(NATIVE ? screenWidth>=600 : previewSize==='tablet'&&screenWidth>=600));
  const [dialog, setDialog] = useState<Dialog>(null);
  const [storageSubView, setStorageSubView] = useState<'root' | 'sandbox'>('root');
  useEffect(()=>{if(dialog!=='mobileStorage')setStorageSubView('root');},[dialog]);
  const [notificationView, setNotificationView] = useState<'inbox' | 'settings'>('inbox');
  useEffect(()=>{if(dialog!=='notifications')setNotificationView('inbox');},[dialog]);
  const osNotifications=useAndroidNotificationStatus(dialog==='reminders',scope);
  const [deadlineTarget,setDeadlineTarget]=useState<string>();
  const [detail, setDetail] = useState<string | null>(null);
  const [assignmentCheck,setAssignmentCheck]=useState<{id:string;pending:boolean;error?:string}|null>(null);
  const assignmentCheckSequence=useRef(0);
  const [courseId, setCourseId] = field('courseId');
  const [courseSection, setCourseSection] = field('courseSection');
  const [filter, setFilter] = field('filter');
  const [itemActions,setItemActions]=useState<{kind:'assignment'|'course';id:string}|null>(null);
  const [showHiddenCourses,setShowHiddenCourses]=field('showHiddenCourses');
  const [courseFilter, setCourseFilter] = field('courseFilter');
  const [courseQuery,setCourseQuery]=field('courseQuery');
  const [query, setQuery] = useState('');
  const [assignmentQuery, setAssignmentQuery] = field('assignmentQuery');
  const [deadlineWindow, setDeadlineWindow] = field('deadlineWindow');
  const [fileQuery, setFileQuery] = field('fileQuery');
  const [reading,setReading]=useRememberedState<{courseId:string;file:CourseFile;page?:number}|null>(`canvas-open-file-v1:${pageScope}`,null,value=>{const row=value as {courseId:string;file:CourseFile;page?:number}|null;return row&&(NATIVE||isRealMode||row.courseId!=='theory')&&typeof row.courseId==='string'&&typeof row.file?.id==='string'&&typeof row.file?.name==='string'?{courseId:row.courseId,file:safeFile(row.file),...(Number.isInteger(row.page)&&row.page!>0?{page:row.page}:{})}:null});
  const [assignmentReturn,setAssignmentReturn]=useState<string>();
  const [lectureTarget,setLectureTarget]=useState<LectureTarget>();
  const [undo, setUndo] = useState<null | { run: () => void }>(null);
  const [toast, setToast] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitResult, setSubmitResult] = useState(false);
  const [celebration, setCelebration] = useState(false);
  const [confirmSubmit, setConfirmSubmit] = useState(false);
  const [video, setVideo] = field('video');
  const recordingZoom = useRecordingZoom();
  const activeLecture = !NATIVE && !isRealMode && video ? getLectureRecording(video) : undefined;
  const captions=useLectureCaptions(tab==='recordings'?activeLecture:undefined);
  const videoPositionKey = `canvas-video-position-v1:${pageScope}:study:${activeLecture?.id || 'none'}`;
  const [videoTime, setVideoTime] = useRememberedState(videoPositionKey, 0, value =>
    typeof value==='number' && value>=0 && value<(activeLecture?.durationSec??0) ? value : 0);
  const [lastLesson, setLastLesson]=useRememberedState('demo-last-lesson:'+pageScope,'',v=>typeof v==='string'?v:'');
  const lastRecording=lastLesson?getLectureRecording(lastLesson):undefined;
  function openLesson(r:DemoRecording, at?:number) {
    setDetail(null);setDialog(null);setVideo(r.id);setLastLesson(r.id);
    setSubtitleQuery('');setVideoSection('subtitles');
    setLectureTarget(at===undefined?undefined:{id:'demo-'+Date.now(),positionMs:Math.round(at*1000),notes:false,
      recording:{id:r.id,title:r.lectureTitle,courseId:r.courseId,materialsId:0,source:'canvas',raw:{}}});
    navigate('recordings');
  }
  function readLesson(r:Pick<DemoRecording,"assignmentId"|"courseId">,fileId='lesson_'+r.assignmentId) {
    const file=courseById(r.courseId).files.find(f=>f.id===fileId);
    if(!file)return;
    setAssignmentReturn(assignment?.id);setDetail(null);setCourseId(r.courseId);
    setCourseSection('files');setReading({courseId:r.courseId,file});navigate('courses');
  }
  const [angle, setAngle] = field('angle');
  const [videoSection, setVideoSection] = field('videoSection');
  const [videoSpeed, setVideoSpeed] = field('speed');
  const [subtitleQuery, setSubtitleQuery] = field('subtitleQuery');
  const [aiOpen, setAiOpen] = useState(false);
  const [aiVisited,setAiVisited]=useState(false);
  const [chatProgress,setChatProgress]=useState(()=>chatSummary(scope));
  useEffect(()=>subscribeChat(()=>setChatProgress(old=>{const next=chatSummary(scope);return old.busy===next.busy&&old.completed===next.completed?old:next})),[scope]);
  useEffect(()=>{if(!paneActive)return;const onToast=(e:Event)=>{const msg=(e as CustomEvent<string>).detail;if(typeof msg==='string'&&msg)notify(msg);};window.addEventListener('yansi-global-toast',onToast);return()=>window.removeEventListener('yansi-global-toast',onToast);},[paneActive]);
  useEffect(()=>{const show=()=>setDialog('notifications');const event=`canvas-notifications-${pane==='primary'?'left':'right'}`;window.addEventListener(event,show);return()=>window.removeEventListener(event,show);},[pane]);
  useEffect(()=>{const openSearch=()=>{setQuery('');setDialog('search');};const event=`canvas-open-search-${pane==='primary'?'left':'right'}`;window.addEventListener(event,openSearch);return()=>window.removeEventListener(event,openSearch);},[pane]);
  useEffect(()=>{const openModels=()=>setDialog('models');const event=`canvas-open-models-${pane==='primary'?'left':'right'}`;window.addEventListener(event,openModels);return()=>window.removeEventListener(event,openModels);},[pane]);
  useEffect(()=>{if(!paneActive)return;const openReal=()=>setDialog('login');window.addEventListener('yansi-open-real-connect',openReal);return()=>window.removeEventListener('yansi-open-real-connect',openReal);},[paneActive]);
  useEffect(()=>{
    if(!paneActive)return;
    const onTourCourse=(ev:Event)=>{
      const detail=(ev as CustomEvent<{courseId?:string;section?:string}>).detail;
      navigate('courses');
      setCourseId(detail?.courseId||'net');
      const sec=detail?.section||'files';
      setCourseSection(sec);
      setReading(null);
      if(sec==='mistakes'&&!isRealMode&&!realConnected&&cloud.authStatus&&!cloud.authStatus.account?.is_persistent)void ensureSampleMistakesForCourse(detail?.courseId||'net');
    };
    const onTourRecording=(ev:Event)=>{
      const detail=(ev as CustomEvent<{video?:string;time?:number;section?:string;angle?:string}>).detail;
      navigate('recordings');
      const r=getLectureRecording(detail?.video||'net');
      if(r&&!isRealMode)openLesson(r,(detail?.time??0)<r.durationSec?detail?.time:0);
      setVideoSection(detail?.section||'subtitles');
      if(detail?.angle)setAngle(detail.angle);
    };
    const onTourRecordingDock=()=>{
      navigate('recordings');
      if(!isRealMode)openLesson(getLectureRecording('net')!,257);
      setVideoSection('subtitles');
      setAngle('dual');
    };
    window.addEventListener('yansi-tour-open-course',onTourCourse);
    window.addEventListener('yansi-tour-open-recording',onTourRecording);
    window.addEventListener('yansi-tour-open-recording-dock',onTourRecordingDock);
    return()=>{
      window.removeEventListener('yansi-tour-open-course',onTourCourse);
      window.removeEventListener('yansi-tour-open-recording',onTourRecording);
      window.removeEventListener('yansi-tour-open-recording-dock',onTourRecordingDock);
    };
  },[paneActive,isRealMode,cloud.authStatus?.account?.is_persistent]);
  useEffect(()=>{if(aiOpen)window.dispatchEvent(new CustomEvent('yansi-dot-close'));},[aiOpen]);
  useEffect(()=>{const onDeckNotify=(ev:Event)=>{const msg=(ev as CustomEvent<{message?:string}>).detail?.message;if(msg&&paneActive)notify(msg);};window.addEventListener('yansi-deck-notify',onDeckNotify);return()=>window.removeEventListener('yansi-deck-notify',onDeckNotify);},[paneActive]);
  useEffect(()=>{if(!NATIVE){const closeDock=()=>setAiOpen(false);window.addEventListener('canvas-close-ai-dock',closeDock);return()=>window.removeEventListener('canvas-close-ai-dock',closeDock);}const closeDock=(event:Event)=>{const targetPane=(event as CustomEvent<{pane?:string}>).detail?.pane;if(targetPane&&targetPane!==pane)return;setAiOpen(false);};window.addEventListener('canvas-close-ai-dock',closeDock);return()=>window.removeEventListener('canvas-close-ai-dock',closeDock);},[pane]);
  const [aiContext, setAiContext] = useState('');
  const [aiPayload,setAiPayload] = useState<AiPayload>({mode:'agent',args:{}});
  const [recordingAssistant, setRecordingAssistant] = useState<RecordingAssistantControls>();
  const activeRecordingAssistant = recordingAssistant?.resourceId === aiPayload.args.resourceId ? recordingAssistant : undefined;
  const readerFocus=NATIVE&&tab==='courses'&&courseSection==='files'&&!!reading&&reading.courseId===courseId;
  const splitOverview=tab==='dashboard'&&tablet&&!workspacePad;
  const dualScrollRef=useDualTouchScroll(splitOverview);
  const aiDocked=tablet&&screenWidth>=(NATIVE?760:960);
  const [filtersOpen,setFiltersOpen]=useState(false);
  const [confirmBulkDownload,setConfirmBulkDownload]=useState(false);
  useEffect(()=>{setConfirmBulkDownload(false);},[courseId]);
  useEffect(()=>{
    if(!confirmBulkDownload)return;
    const id=window.setTimeout(()=>setConfirmBulkDownload(false),5000);
    return()=>window.clearTimeout(id);
  },[confirmBulkDownload]);
  const courseTabsBarRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!NATIVE||!activeCourse)return;
    const bar=courseTabsBarRef.current;
    if(!bar)return;
    const selected=bar.querySelector<HTMLElement>('.selected');
    if(!selected)return;
    const barLeft=bar.scrollLeft,barRight=barLeft+bar.clientWidth;
    const itemLeft=selected.offsetLeft,itemRight=itemLeft+selected.offsetWidth;
    let nextLeft=barLeft;
    if(itemLeft<barLeft+10)nextLeft=Math.max(0,itemLeft-18);
    else if(itemRight>barRight-10)nextLeft=itemRight-bar.clientWidth+18;
    if(Math.abs(nextLeft-barLeft)>2)bar.scrollTo({left:nextLeft,behavior:import.meta.env.VITEST?'auto':'smooth'});
  },[courseSection,courseId]);
  const [showCalendar, setShowCalendar] = field('showCalendar');
  const [selectedDay, setSelectedDay] = field('selectedDay');
  const mainRef=usePageScroll(pageScope,`${tab}:${tab==='courses'?(courseId||'list')+':'+courseSection+(reading&&reading.courseId===courseId?':file:'+reading.file.id:''):tab==='recordings'?video||'native':'root'}`,workspacePad);
  const mistakes = useMistakeStore();
  useEffect(() => {
    if (!paneActive) return;
    const onOpenMistakes = (ev: Event) => {
      const detail = (ev as CustomEvent<{ courseId?: string }>).detail;
      const targetCourseId = detail?.courseId || 'net';
      navigate('courses');
      setCourseId(targetCourseId);
      setCourseSection('mistakes');
    };
    window.addEventListener('yansi-open-course-mistakes', onOpenMistakes);
    return () => window.removeEventListener('yansi-open-course-mistakes', onOpenMistakes);
  }, [paneActive]);
  const [storageOk, setStorageOk] = useState(true);
  const toastTimer = useRef<ReturnType<typeof setTimeout>>();
  const syncTimer = useRef<ReturnType<typeof setTimeout>>();
  const submitTimer = useRef<ReturnType<typeof setTimeout>>();
  const uploadInput = useRef<HTMLInputElement>(null);
  const notified = useRef(new Set(state.reminders.map(r => r.id)));
  const prefs=studyPreferences(state.study);
  const rawTermCourses=coursesForTerm(allCourses,prefs.term,now);
  const termCourses = !NATIVE && prefs.term !== 'current' && isRealMode && realConnected && rawTermCourses.length === 0 ? allCourses : rawTermCourses;
  const courses=orderCourses(termCourses.filter(c=>!prefs.hiddenCourses.includes(c.id)),prefs.pinnedCourses);
  const scopedIds=new Set(courses.map(c=>c.id));
  const sourceAssignments = isRealMode ? mappedCanvasAssignments : state.assignments;
  const scopedAssignments=sourceAssignments.filter(a=>scopedIds.has(a.courseId));
  function editStudy(edit:(prefs:StudyPreferences)=>StudyPreferences,readAssignmentId?:string){
    if(NATIVE){live.editStudy(scope,edit,readAssignmentId);return;}
    setDemoState(s=>({...s,study:edit(studyPreferences(s.study)),reminders:readAssignmentId?s.reminders.map(r=>r.assignmentId===readAssignmentId?{...r,read:true}:r):s.reminders}));
  }
  function setTerm(term:string){editStudy(p=>({...p,term}));setCourseFilter('all');setCourseId(null);setSelectedDay(null);setAssignmentQuery('');setDeadlineWindow('all');}
  function changeItem(kind:'assignment'|'course',id:string,action:'ignore'|'hide'|'restore'){
    const before = studyPreferences(state.study);
    if (action !== 'restore') setUndo({run: () => {
      editStudy(current => {
        const keys = kind === 'course' ? ['hiddenCourses'] as const : ['hiddenAssignments','ignoredAssignments'] as const;
        for (const key of keys) current[key] = before[key].includes(id) ? Array.from(new Set([...current[key],id])) : current[key].filter(v=>v!==id);
        return current;
      });
      notify('已撤销，原有显示与提醒设置已恢复');
    }});
    editStudy(p=>updateStudy(p,kind,id,action),kind==='assignment'?id:undefined);
    setItemActions(null);notify(action==='restore'?'已恢复显示与正常提醒':action==='ignore'?'已忽略这项作业，停止后续提醒':'已从本机列表移除，可在已移除中恢复', action !== 'restore');
  }
  function notify(message: string, preserveUndo = false) { if (!preserveUndo) setUndo(null); setToast(message); clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToast(''), NATIVE?4800:7000); }
  useEffect(() => { if (!undo) return; const id = setTimeout(() => setUndo(null), NATIVE?8000:6500); return () => clearTimeout(id); }, [undo]);
  useEffect(() => {
    let id: number;
    const tick = () => {
      const time = Date.now();
      setNow(time);
      id = window.setTimeout(tick, nextWorkspaceTick(time, sourceAssignments, state.settings.offsets));
    };
    const onVisibility = () => { window.clearTimeout(id); tick(); };
    tick();
    document.addEventListener('visibilitychange', onVisibility);
    return () => { window.clearTimeout(id); document.removeEventListener('visibilitychange', onVisibility); };
  }, [sourceAssignments, state.settings.offsets]);
  const prepared=useRef(new Map<string,Blob>());
  const requests=useRef(new Map<string,AbortController>());
  const ownerKey=isRealMode ? cloud.authStatus?.account?.tenant_id : undefined;
  const transfers=useTransfers(ownerKey);
  const [rememberedDownloadView,setRememberedDownloadView]=useRememberedState<'running'|'completed'|'all'>(`canvas-download-view-v1:${scope}`,'all',raw=>raw==='running'||raw==='completed'||raw==='all'?raw:'all');
  const [plainDownloadView,setPlainDownloadView]=useState<'running'|'completed'|'all'>('all');
  const downloadView=NATIVE?rememberedDownloadView:plainDownloadView;
  const setDownloadView:(value:'running'|'completed'|'all')=>void=NATIVE?setRememberedDownloadView:setPlainDownloadView;
  const visibleDownloads=NATIVE?state.downloads:isRealMode?transfers.flatMap<DownloadTask>(record=>{
    for(const course of allCourses){
      const file=course.files.find(f=>(f.docId||f.id)===record.id);
      if(file)return [{id:record.id,courseId:course.id,name:file.name,status:record.state,progress:record.progress}];
    }
    return [];
  }):state.downloads.filter(d=>demoResource(d));
  function openTransfer(task:DownloadTask){
    const id=isRealMode?task.id:task.id.slice(task.courseId.length+1);
    if(!isRealMode && id.startsWith('video-')){
      const lecture=getLectureRecording(id.slice(6));
      if(lecture?.courseId===task.courseId){openLesson(lecture);return;}
    }
    const file=courseById(task.courseId).files.find(f=>isRealMode?(f.docId||f.id)===id:f.id===id);
    if(!file){notify('未找到文件，请刷新课程资料');return;}
    setAssignmentReturn(undefined);setDetail(null);setCourseId(task.courseId);setCourseSection('files');
    setReading({courseId:task.courseId,file:safeFile(file)});navigate('courses');
  }
  function saveTransfer(task:DownloadTask){
    if(isRealMode){void downloadDocument(task.id,task.name).catch(err=>notify(String(err)));return;}
    if(task.status!=='completed'){
      setDemoState(s=>({...s,downloads:s.downloads.map(t=>t.id===task.id?{...t,status:'running',progress:0}:t)}));return;
    }
    const resource=demoResource(task);
    if(!resource){notify('原文件暂不可用');return;}
    const blob=prepared.current.get(task.id);
    if(blob){saveBlob(blob,resource.name);return;}
    if(task.id.startsWith(task.courseId+':video-')){
      const link=document.createElement('a');link.href=resource.url;link.download=resource.name;link.click();return;
    }
    const file=courseById(task.courseId).files.find(f=>task.id===task.courseId+':'+f.id);
    if(file)void downloadDocument(file.docId||file.id,file.name).catch(err=>notify(String(err)));
    else notify('未找到原文件');
  }
  useEffect(()=>()=>{
    for(const job of requests.current.values())job.abort();
    requests.current.clear();
    prepared.current.clear();
  },[isRealMode]);
  useEffect(()=>{
    if(NATIVE||isRealMode)return;
    const tasks=state.downloads;
    for(const key of prepared.current.keys())if(!tasks.some(t=>t.id===key))prepared.current.delete(key);
    for(const [key,job] of requests.current)if(!tasks.some(t=>t.id===key&&t.status==='running')){
      job.abort();requests.current.delete(key);
    }
    for(const task of tasks){
      if(task.status!=='running'||requests.current.has(task.id))continue;
      if(requests.current.size>=3)break;
      const resource=demoResource(task);
      if(!resource)continue;
      const job=new AbortController();
      requests.current.set(task.id,job);
      const update=(progress:number,status:DownloadTask['status'])=>{
        if(job.signal.aborted)return;
        setDemoState(s=>({...s,downloads:s.downloads.map(t=>t.id===task.id&&t.status==='running'?{...t,progress,status}:t)}));
      };
      prepareDownload(resource.url,job.signal,n=>update(n,'running'),resource.name).then(blob=>{
        if(job.signal.aborted)return;
        prepared.current.set(task.id,blob);
        update(100,'completed');
      }).catch(()=>update(0,'failed'));
    }
  },[state.downloads,isRealMode]);
  useEffect(() => { if(NATIVE)return;try { localStorage.setItem(stateKey, JSON.stringify(state)); } catch { setStorageOk(false); } }, [state]);
  useEffect(() => {
    setState(s => {
      if(isRealMode)return s;
      const candidates = reminderCandidates(reminderScope(s.assignments,allCourses,studyPreferences(s.study),now), s.settings, now, new Set(s.seen));
      if (!candidates.length) return s;
      return { ...s, reminders: [...candidates, ...s.reminders].slice(0, 40), seen: [...s.seen, ...candidates.map(r => r.id)] };
    });
  }, [now, state.study, state.settings, state.assignments, courses.map(c=>c.id).join(',')]);
  useEffect(() => {
    if(isRealMode)return;
    for (const reminder of state.reminders) {
      if (notified.current.has(reminder.id)) continue;
      notified.current.add(reminder.id);
      if (!reminder.read && !reminder.demo && 'Notification' in window && Notification.permission === 'granted') {
        try { new Notification(`演示提醒 · ${reminder.title}`, { body: reminder.body, tag: reminder.id }); } catch { /* In-app reminders remain available. */ }
      }
    }
  }, [state.reminders,isRealMode]);
  useEffect(() => () => { clearTimeout(toastTimer.current); clearTimeout(syncTimer.current); clearTimeout(submitTimer.current);  }, []);
  const assignments = scopedAssignments.filter(a=>!prefs.ignoredAssignments.includes(a.id)&&!prefs.hiddenAssignments.includes(a.id));
  const pending = assignments.filter(a => a.submission === 'unsubmitted');
  const submitted = assignments.filter(a=>a.submission==='submitted'||a.submission==='late').length;
  const overdue = pending.filter(a => a.dueAt > 0 && a.dueAt < 1e15 && a.dueAt <= now && !a.deadlineUncertain);
  const urgent = pending.filter(a => a.dueAt > now && a.dueAt > 0 && a.dueAt < 1e15 && a.dueAt - now <= 24 * HOUR && !a.deadlineUncertain);
  const reminderAssignmentIds=new Set(assignments.map(a=>a.id));
  const visibleReminders=state.reminders.filter(r=>reminderAssignmentIds.has(r.assignmentId));
  const unread = visibleReminders.filter(r => !r.read).length;
  const activeCourse = courses.find(c => c.id === courseId);
  const [recordingCourse,setRecordingCourse]=useState<string>();
  useEffect(()=>{
    if(!NATIVE)return;
    if(tab==='recordings'){
      if(courseId)setRecordingCourse(courseId);
      else setTab('courses');
    }
  },[tab,courseId]);
  const fileFolders = [...new Set((activeCourse?.files || []).flatMap(file => file.folderName ? [file.folderName] : []))].sort();
  const selectedFolder = fileFolders.includes(fileFolder) ? fileFolder : '';
  const matchesCourseFile = (file: CourseFile) => (!selectedFolder || file.folderName === selectedFolder) &&
    [file.name, file.folderName || ''].some(value => value.toLocaleLowerCase().includes(fileQuery.toLocaleLowerCase().trim()));
  const assignment = sourceAssignments.find(a => a.id === detail);
  const selectedCourse = assignment && allCourses.find(c => c.id === assignment.courseId)!;
  const courseById = (id: string) => allCourses.find(c => c.id === id) || {id,name:'已归档课程',code:'',teacher:'',color:'blue' as const,glyph:'network',files:[],announcements:[]};
  const nextPending=sortAssignments(pending.filter(item=>item.dueAt>now&&item.dueAt<1e15))[0] ?? sortAssignments(overdue).at(-1);
  const minuteBucket=Math.floor(now/60000);
  useEffect(()=>{
    if(!paneActive)return;
    const emitTelemetry=()=>{
      const contextParts:string[]=[{dashboard:'概览',courses:'课程',recordings:'录播',assistant:'砚思',downloads:'下载',profile:'设置'}[tab]||'学习空间'];
      if(mainTab(tab)==='courses'&&activeCourse){
        contextParts.push(activeCourse.name);
        if(reading?.courseId===activeCourse.id){
          contextParts.push(`${reading.file.name}${reading.page?` (第 ${reading.page} 页)`:''}`);
        }
      }else if(tab==='recordings'&&video){
        const vc=courseById(activeLecture?.courseId||video);
        contextParts.push(`${vc.name} ${timeString(videoTime)}`);
      }else if(assignment&&selectedCourse){
        contextParts.push(`${selectedCourse.name} · ${assignment.title}`);
      }
      const nextDeadline:SidebarDeadlineInfo|null=nextPending?{
        id:nextPending.id,
        title:nextPending.title,
        courseName:courseById(nextPending.courseId).name,
        dueAt:nextPending.dueAt,
        overdue:nextPending.dueAt<=now,
        urgent:nextPending.dueAt>now&&nextPending.dueAt-now<=24*HOUR,
        label:countdown(nextPending.dueAt,now),
      }:null;
      window.dispatchEvent(new CustomEvent('yansi-workspace-telemetry',{
        detail:{
          pane,
          alerts:unread+urgent.length,
          downloading:visibleDownloads.some(d=>d.status==='running'),
          contextLabel:contextParts.join(' · '),
          courseId:tab==='courses'?activeCourse?.id:tab==='recordings'?activeLecture?.courseId:selectedCourse?.id,
          docId:tab==='courses'&&reading?.courseId===activeCourse?.id&&reading?String(reading.file.docId||reading.file.id):undefined,
          nextDeadline,
        },
      }));
    };
    emitTelemetry();
    window.addEventListener('yansi-request-telemetry',emitTelemetry);
    return()=>window.removeEventListener('yansi-request-telemetry',emitTelemetry);
  },[paneActive,pane,tab,activeCourse?.id,reading?.file?.id,reading?.page,video,Math.floor(videoTime/15),assignment?.id,unread,urgent.length,state.downloads,visibleDownloads.some(d=>d.status==='running'),nextPending?.id,nextPending?.dueAt,minuteBucket]);
  useEffect(()=>{if(NATIVE&&activeCourse){void live.files(activeCourse).catch(e=>notify(String(e)));}},[courseId,!!activeCourse]);
  useEffect(()=>{setAnnouncementsOpen(false);setFileFolder('');},[courseId]);
  useEffect(()=>{
    if(NATIVE||!courseId||!isCloudOnline())return;
    let alive=true;
    void cloudApi.listCourseFiles(courseId).then(res=>{
      if(!alive||!Array.isArray(res.files))return;
      setUploadedFilesByCourse(prev=>({...prev,[courseId]:res.files.map(toCourseFile)}));
    }).catch(()=>{});
    return()=>{alive=false;};
  },[courseId,cloud.online]);
  async function handleCourseFilesRefresh(id: string) {
    setRefreshingCourseFiles(true);
    try {
      const files = await refreshCanvasCourseFiles(id);
      notify(`已同步 ${files.length} 份 Canvas 课件`);
    } catch (error) {
      notify(error instanceof Error ? error.message : '课件列表刷新失败');
    } finally {
      setRefreshingCourseFiles(false);
    }
  }
  async function handleCourseFileUpload(e:ChangeEvent<HTMLInputElement>){
    const file=e.target.files?.[0];
    e.target.value='';
    if(!file||!activeCourse||busyCourseUpload)return;
    if(!isCloudOnline()){notify('当前未连接云端服务，请稍后重试上传');return;}
    setBusyCourseUpload(true);
    try{
      const res=await cloudApi.uploadCourseFile(activeCourse.id,file,activeCourse.name,true);
      if(Array.isArray(res.files)){
        setUploadedFilesByCourse(prev=>({...prev,[activeCourse.id]:res.files.map(toCourseFile)}));
      }
      const scanHint=res.image_only_pages?.length?`（第 ${res.image_only_pages.slice(0,3).join('/')} 页疑似扫描图片）`:'';
      notify(`已上传《${file.name}》${res.page_count ? `（已索引 ${res.page_count} 页）` : ''}${scanHint}`);
    }catch(err){
      notify(err instanceof Error?err.message:'上传课程资料失败');
    }finally{
      setBusyCourseUpload(false);
    }
  }
  async function handleCourseFileDelete(cid:string,file:CourseFile){
    const targetDocId=file.docId||file.id;
    try{
      const res=await cloudApi.deleteCourseFile(cid,targetDocId);
      setUploadedFilesByCourse(prev=>({...prev,[cid]:(res.files||[]).map(toCourseFile)}));
      if(reading?.file.id===file.id||reading?.file.docId===targetDocId)setReading(null);
      notify(`已移除上传资料《${file.name}》`);
    }catch(err){
      notify(err instanceof Error?err.message:'删除上传资料失败');
    }
  }
  const stateFilteredAssignments = sortAssignments((filter==='ignored'?scopedAssignments.filter(a=>prefs.ignoredAssignments.includes(a.id)&&!prefs.hiddenAssignments.includes(a.id)):filter==='hidden'?scopedAssignments.filter(a=>prefs.hiddenAssignments.includes(a.id)):assignments).filter(a => (['all','ignored','hidden'].includes(filter) || (filter === 'pending' ? a.submission === 'unsubmitted' : a.submission === 'submitted'||a.submission === 'late')) && (courseFilter === 'all' || a.courseId === courseFilter) && (!showCalendar || !selectedDay || assignmentDayKey(a.dueAt) === selectedDay)));
  const visibleAssignments = stateFilteredAssignments.filter(a => matchesDeadline(a, deadlineWindow, now) && matchesAssignment(a, allCourses, assignmentQuery));
  const exportable = visibleAssignments.filter(a => a.submission === 'unsubmitted' && hasDeadline(a.dueAt));
  function exportCalendar() {
    if (!exportable.length) return;
    const calendar = assignmentCalendar(exportable, allCourses, Date.now(), !NATIVE && !isRealMode);
    exportText('Canvas随行_作业截止.ics', calendar.text, 'text/calendar');
    notify('已准备日历快照；提交或改期后请重新导出，无自动同步');
  }
  function togglePin(id: string) {
    editStudy(p=>({...p,pinnedCourses:p.pinnedCourses.includes(id)?p.pinnedCourses.filter(v=>v!==id):[...p.pinnedCourses,id]}));
    setItemActions(null); notify(prefs.pinnedCourses.includes(id)?'已取消课程置顶':'课程已置顶，下次打开仍会保留');
  }
  const today = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Taipei', month: 'long', day: 'numeric', weekday: 'long' }).format(now);
  const dayOptions = Array.from({ length: 7 }, (_, i) => now + i * 86400_000);
  const navIcons={dashboard:OverviewIcon,courses:BookOpen,recordings:Video,assistant:Sparkles,downloads:Download,profile:UserRound};
  const navItems=(NATIVE?mobilePages:workspacePages).map(([id,name])=>({id,name,icon:navIcons[id]}));
  function navigate(target: Tab) { if(target==='recordings')setVisitedRecordings(true);setTab(target); }
  function openAssignment(id: string) {
    setDetail(id); setFiles([]); setSubmitResult(false); setCelebration(false); setConfirmSubmit(false);
    const sequence=++assignmentCheckSequence.current;
    const target=sourceAssignments.find(item=>item.id===id);
    if (NATIVE || !isRealMode || !target) {setAssignmentCheck(null);return;}
    setAssignmentCheck({id,pending:true});
    void checkCanvasAssignment(target.courseId,id).then(item=>{
      if(assignmentCheckSequence.current===sequence) setAssignmentCheck({id,pending:false,...(item.submission==='unknown'?{error:'Canvas 尚未给出明确的提交状态'}:{})});
    }).catch(error=>{
      if(assignmentCheckSequence.current===sequence) setAssignmentCheck({id,pending:false,error:error instanceof Error?error.message:'暂时无法核对提交状态'});
    });
  }
  useEffect(()=>{const name=`canvas-open-deadline-${pane==='primary'?'left':'right'}`;const open=(e:Event)=>{const id=(e as CustomEvent).detail;if(typeof id==='string'&&id)setDeadlineTarget(id)};window.addEventListener(name,open);return()=>window.removeEventListener(name,open)},[pane]);
  useEffect(()=>{
    if(!paneActive)return;
    const hint=()=>{hapticSoft();notify('再滑一次返回桌面');};
    window.addEventListener('canvas-back-exit-hint',hint);
    return()=>window.removeEventListener('canvas-back-exit-hint',hint);
  },[paneActive]);
  useEffect(()=>{
    if(!paneActive)return;
    const stopAi=registerBackHandler(30,()=>{if(!aiOpen)return false;setAiOpen(false);return true;});
    const stopInPage=registerBackHandler(25,()=>{
      if(tab==='courses'&&courseSection==='files'&&reading?.courseId===courseId){
        setReading(null);
        if(assignmentReturn){setDetail(assignmentReturn);setAssignmentReturn(undefined);}
        return true;
      }
      if(NATIVE&&tab==='recordings'){navigate('courses');return true;}
      if(tab==='courses'&&activeCourse){setCourseId(null);return true;}
      if(!NATIVE&&tab==='recordings'&&video){setVideo(null);return true;}
      return false;
    });
    return()=>{stopAi();stopInPage();};
  },[paneActive,aiOpen,tab,courseSection,reading?.courseId,courseId,assignmentReturn,activeCourse,video]);
  useEffect(()=>{
    if(!deadlineTarget)return;
    const target=state.assignments.find(value=>value.id===deadlineTarget);
    if(target&&allCourses.some(course=>course.id===target.courseId)){setDialog(null);setAiOpen(false);openAssignment(target.id);setDeadlineTarget(undefined);return;}
    if(NATIVE){notify('正在定位并同步该作业…');void live.refresh(true).catch(()=>{});}
    const unresolved=setTimeout(()=>{setDeadlineTarget(undefined);notify('当前课程列表没有找到此作业，可刷新后再试。')},12000);
    return()=>clearTimeout(unresolved);
  },[deadlineTarget,state.assignments,live.courses]);
  function sync() { if(NATIVE){if(!live.account){setDialog('login');return;}void live.refresh(true);return;}if (syncing) return; setSyncing(true); syncTimer.current = setTimeout(() => { setState(s => ({...s, syncedAt: Date.now()})); setSyncing(false); notify('示例数据已刷新 · 未连接真实 Canvas'); }, 650); }
  function enqueue(file: Pick<CourseFile, 'id' | 'name'>, cid: string) {
    if(NATIVE){const resource=courses.find(c=>c.id===cid)?.files.find(f=>f.id===file.id);if(!resource||!live.account){notify('请先连接账号并刷新课程文件');return;}void runtime.enqueueFile(resource,cid,live.account.accountId).then(()=>notify('已加入系统后台下载')).catch(e=>notify(String(e)));return;}
    const id = `${cid}:${file.id}`;
    if(isRealMode||!demoResource({id,courseId:cid})){
      const item=courseById(cid).files.find(f=>f.id===file.id);
      if(!item){notify('未找到课程资料');return;}
      void downloadDocument(item.docId||item.id,item.name).catch(err=>notify(String(err)));return;
    }
    if (state.downloads.some(d => d.id === id && (d.status==='running'||d.status==='completed'))) { notify('已在下载列表中，无需重复添加'); return; }
    setState(s => ({ ...s, downloads: [...s.downloads.filter(d => d.id !== id), { id, courseId: cid, name: file.name, status: 'running', progress: 0 }] })); notify('已加入演示下载队列');
  }
  function exportText(name: string, content: string, mime = 'text/plain') { if(NATIVE){void runtime.native('exportFile',{name,text:content,mime}).catch(e=>notify(String(e)));return;}const url = URL.createObjectURL(new Blob([content], {type: `${mime};charset=utf-8`})); const link = document.createElement('a'); link.href = url; link.download = name; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); }
  function demonstrateReminder() {
    const next = sortAssignments(pending.filter(a => a.dueAt > now))[0] || pending[0];
    if (!next) { notify('作业已全部提交，无需截止提醒'); return; }
    const reminder: Reminder = { id: `preview:${Date.now()}`, assignmentId: next.id, title: '演示提醒 · 作业即将截止', body: `${next.title} 尚未提交，请在 ${formatDate(next.dueAt)} 前完成。`, createdAt: Date.now(), read: false, demo: true };
    setState(s => ({ ...s, reminders: [reminder, ...s.reminders] }));
    if ('Notification' in window && Notification.permission === 'granted') new Notification(reminder.title, { body: reminder.body });
    notify(reminder.body);
  }
  async function requestNotifications() {
    if(NATIVE){try{const result=await requestAndroidNotifications();notify(result==='settings'?'已打开系统通知设置':notificationPermissionText(result,'deadline'));}catch{notify('暂时无法读取 Android 通知设置');}return;}
    if (!('Notification' in window)) { notify('当前浏览器不支持系统通知，站内提醒仍可用'); return; }
    const result = await Notification.requestPermission();
    notify(result === 'granted' ? '浏览器通知已开启，可点击预览提醒' : '通知未开启，站内提醒仍可用');
  }
  function submit() {
    if (files.length === 0 || !assignment || submitting) return;
    const id = assignment.id, names = files.map(f => f.name);
    setSubmitting(true); submitTimer.current = setTimeout(() => {
      setState(s => ({ ...s, assignments: submitDemo(s.assignments, id, names, Date.now()), reminders: s.reminders.map(r => r.assignmentId === id ? {...r, read: true} : r), syncedAt: Date.now() }));
      setSubmitting(false); setSubmitResult(true); setCelebration(true); setConfirmSubmit(false); notify('演示提交完成，控制面板已同步更新');
    }, 1100);
  }
  useEffect(()=>{let active=true;const resume=(event:Event)=>{const id=(event as CustomEvent).detail;if(typeof id!=='string')return;void listConversations(scope).then(rows=>{const row=rows.find(r=>r.id===id);if(active&&!row)notify('找不到此对话，可能已删除');if(active&&row){setDialog(null);setDetail(null);if(tab==='assistant'){setAiOpen(false);requestOpenConversation(row.id);return;}setAiPayload({...row.payload,args:{...row.payload.args,conversationId:row.id}});setAiContext(row.title);setAiVisited(true);setAiOpen(true)}}).catch(()=>{if(active)notify('对话暂时无法读取，请到助手中重试')})};const name='canvas-open-ai-'+(pane==='primary'?'left':'right');window.addEventListener(name,resume);return()=>{active=false;window.removeEventListener(name,resume)}},[scope,pane,tab]);
  function openAi(context:string, payload?:AiPayload, recording?:RecordingAssistantControls) {
    window.dispatchEvent(new CustomEvent('yansi-dot-close'));
    const file = activeCourse?.files.find(f => f.name === context);
    const next = payload || (file?.raw ? {mode:'file',args:{file:file.raw,courseId:activeCourse?.id,fileName:file.name}} : {mode:'agent',args:{}});
    const args = { ...next.args, ...(next.mode === 'file' && !next.args.courseId ? { courseId: activeCourse?.id, fileName: context } : {}),
      intentId: `intent-${Date.now()}-${Math.random().toString(36).slice(2)}` };
    hub.open(context, {...next, args}, value => {
      if (recording) setRecordingAssistant(recording);
      setAiPayload(value);
      setAiContext(context);
      setAiVisited(true);
      setAiOpen(true);
    });
  }
  function openAgent(title:string,initialQuestion:string){openAi(title,{mode:'agent',args:{agentPack:'campus-teaching',agentLoop:true,initialQuestion,newChat:true}});}
  useEffect(()=>{
    if(!paneActive)return;
    const ask=(event:Event)=>{const {title,question}=(event as CustomEvent).detail;openAgent(title,question)};
    window.addEventListener('mobile-selection-ask',ask);
    return()=>window.removeEventListener('mobile-selection-ask',ask);
  });
  function openCourseRag(course:Course){setDialog(null);openAi(`${course.name} · 课件问答`,{mode:'materials',args:{title:course.name,courseId:course.id,resourceId:`course-library:${course.id}`,courseLibrary:true}});}
  function resumeAiVideo(currentPayload:import('./chatHistory').AiPayload,positionMs:number,play:boolean){
    const resource=String(currentPayload.args.resourceId||'');
    void runtime.native<{opened:boolean;resourceId:string}>('playerStatus').then(status=>{
      if(!status.opened||status.resourceId!==resource){notify('请先打开对应课堂');return;}
      setAiOpen(false);navigate('recordings');requestAnimationFrame(()=>{void(async()=>{if(positionMs>=0)await runtime.native('playerControl',{action:'seek',resourceId:resource,positionMs});await runtime.native('playerControl',{action:play?'play':'pause',resourceId:resource})})().catch(e=>notify(String(e)))});
    }).catch(e=>notify(String(e)));
  }
  function seekAiReference(href:string,currentPayload=aiPayload){
    if(!NATIVE){
      const params=new URLSearchParams(href.slice(1));const seconds=Number(params.get('t'));const resource=params.get('video');const points=currentPayload.args.timePoints;
      if(!Number.isFinite(seconds)||seconds<0||resource!==currentPayload.args.resourceId||!Array.isArray(points)||!points.includes(seconds)){notify('该引用没有可核对的课堂时间点');return;}
      void runtime.native<{opened:boolean;resourceId:string}>('playerStatus').then(async status=>{if(!status.opened||status.resourceId!==resource){notify('请先打开对应课堂，再跳转时间点');return;}setAiOpen(false);navigate('recordings');await runtime.native('playerControl',{action:'seek',positionMs:seconds*1000,resourceId:resource});}).catch(e=>notify(String(e)));
      return;
    }
    const raw=href.replace(/^#/,'');
    const params=new URLSearchParams(raw);
    const rawVideo=params.get('video')||'';
    const clockText=/^\d{1,3}:\d{2}(?::\d{2})?$/.test(rawVideo)?rawVideo:'';
    let seconds=Number(params.get('t'));
    if(!params.get('t')&&clockText){
      const parts=clockText.split(':').map(Number);
      seconds=parts.length===3?parts[0]*3600+parts[1]*60+parts[2]:parts[0]*60+parts[1];
    }
    const resource=clockText?(currentPayload.args.resourceId||''):rawVideo;
    if(!Number.isFinite(seconds)||seconds<0){notify('该引用没有可识别的课堂时间点');return;}
    const expectedResource=resource||String(currentPayload.args.resourceId||'');
    // Prefer jumping straight to the matching recording so citation links work even when
    // the lecture is not currently open in the native player.
    if(NATIVE){
      const jumpToRecording=(match:runtime.Recording)=>{
        setAiOpen(false);setDialog(null);
        setCourseId(match.courseId);setRecordingCourse(match.courseId);
        setLectureTarget({id:`cite-${Date.now()}-${Math.random().toString(36).slice(2,6)}`,recording:match,positionMs:Math.round(seconds*1000),notes:false});
        navigate('recordings');
        window.setTimeout(()=>{window.dispatchEvent(new CustomEvent('canvas-force-subtitle-locate',{detail:{timeMs:Math.round(seconds*1000)}}));},320);
      };
      const findIn=(rows:runtime.Recording[])=>{
        if(expectedResource)return rows.find(r=>`${r.source}:${r.id}`===expectedResource)||rows.find(r=>r.id===expectedResource);
        return undefined;
      };
      const inMemory=findIn(live.recordings||[]);
      if(inMemory){jumpToRecording(inMemory);return;}
      const activeCourseId=String(currentPayload.args.courseId||'');
      const candidateCourses=allCourses.filter(c=>!activeCourseId||c.id===activeCourseId).slice(0,4);
      const searchRemote=async()=>{
        for(const course of candidateCourses){
          try{
            const rows=await runtime.loadRecordings(course);
            const match=findIn(rows)||(!expectedResource&&rows.length===1?rows[0]:undefined);
            if(match){jumpToRecording(match);return true;}
          }catch{/* Try next candidate course. */}
        }
        return false;
      };
      void searchRemote().then(found=>{
        if(found)return;
        return runtime.native<{opened:boolean;resourceId:string}>('playerStatus').then(async status=>{
          if(!status.opened||(expectedResource&&status.resourceId!==expectedResource)){notify('未找到该时间点对应的课堂，请先在课程中打开录播');return;}
          setAiOpen(false);navigate('recordings');
          await runtime.native('playerControl',{action:'seek',positionMs:seconds*1000,...(expectedResource?{resourceId:expectedResource}:{})});
          window.setTimeout(()=>{window.dispatchEvent(new CustomEvent('canvas-force-subtitle-locate',{detail:{timeMs:Math.round(seconds*1000)}}));},200);
        });
      }).catch(e=>notify(String(e)));
      return;
    }
    void runtime.native<{opened:boolean;resourceId:string}>('playerStatus').then(async status=>{
      if(!status.opened||(expectedResource&&status.resourceId!==expectedResource)){notify('请先打开对应课堂，再跳转时间点');return;}
      setAiOpen(false);navigate('recordings');
      await runtime.native('playerControl',{action:'seek',positionMs:seconds*1000,...(expectedResource?{resourceId:expectedResource}:{})});
      window.setTimeout(()=>{window.dispatchEvent(new CustomEvent('canvas-force-subtitle-locate',{detail:{timeMs:Math.round(seconds*1000)}}));},200);
    }).catch(e=>notify(String(e)));
  }
  function seekDockReference(href: string, currentPayload = aiPayload) {
    if (!NATIVE && activeRecordingAssistant?.resourceId === currentPayload.args.resourceId && activeRecordingAssistant) {
      if (activeRecordingAssistant.onTime(href)) navigate('recordings');
      else notify('请先打开对应课堂，再跳转时间点');
      return;
    }
    seekAiReference(href, currentPayload);
  }
  function openStudyHit(hit:StudyHit){
    setDialog(null);if(hit.kind==='conversation'&&hit.conversationId){window.dispatchEvent(new CustomEvent('canvas-open-ai-'+(pane==='primary'?'left':'right'),{detail:hit.conversationId}));return;}
    if(hit.kind==='note'&&hit.noteId){requestNoteOpen(hit.noteId);navigate('assistant');return;}
    if(!courses.some(c=>c.id===hit.courseId))setTerm('all');
    if(hit.recording){if(!NATIVE&&!isRealMode){const r=getLectureRecording(hit.recording.id);if(r&&r.courseId===hit.courseId)openLesson(r,(hit.timeMs||0)/1000);else notify('当前示例空间没有这节课');return;}if(NATIVE){setCourseId(hit.recording.courseId);setRecordingCourse(hit.recording.courseId);}setLectureTarget({id:`search-${Date.now()}`,recording:hit.recording,positionMs:hit.timeMs||0,notes:hit.kind==='note'});navigate('recordings');}
    else if(hit.file){setCourseId(hit.courseId);setCourseSection('files');setReading({courseId:hit.courseId,file:safeFile(hit.file),page:hit.page});navigate('courses');}
  }
  useEffect(()=>{
    if(!NATIVE||!paneActive)return;
    const onOpenFile=(event:Event)=>{
      const detail=(event as CustomEvent<{fileId?:string;docId?:string;courseId?:string;page?:number}>).detail||{};
      const currentCourse=allCourses.find(c=>c.id===courseId);
      const targetCourse=currentCourse&&(!detail.courseId||detail.courseId===currentCourse.id)?currentCourse:allCourses.find(c=>c.id===detail.courseId)||currentCourse;
      const locate=(course:Course|undefined)=>course?.files.find(f=>f.id===detail.fileId||f.docId===detail.docId||(detail.docId&&f.id===detail.docId)||(detail.fileId&&f.docId===detail.fileId));
      const direct=locate(targetCourse)||allCourses.map(c=>locate(c)).find(Boolean);
      if(direct){const owner=allCourses.find(c=>c.files.some(f=>f.id===direct.id))?.id||targetCourse?.id||'';openStudyHit({id:direct.id,title:direct.name,kind:'file',snippet:'',courseId:owner,file:direct,page:detail.page});return;}
      if(targetCourse){
        notify('正在同步课程资料…');
        void live.files(targetCourse,true).then(()=>{
          const fresh=allCourses.find(c=>c.id===targetCourse.id)?.files.find(f=>f.id===detail.fileId||f.docId===detail.docId);
          if(fresh)openStudyHit({id:fresh.id,title:fresh.name,kind:'file',snippet:'',courseId:targetCourse.id,file:fresh,page:detail.page});
          else notify('暂未找到这份文件，可进入课程资料页刷新');
        }).catch(()=>notify('读取课程资料失败，请稍后再试'));
      }else notify('请在课程资料页找到并打开该文件');
    };
    window.addEventListener('canvas-open-internal-file',onOpenFile);
    return()=>window.removeEventListener('canvas-open-internal-file',onOpenFile);
  },[paneActive,allCourses,courseId]);
  function renderReminderSettingsContent() {
    return <>
      <div className="reminder-hero"><BellRing size={25}/><div><h3>让截止日期有个提前量</h3><p>已提交的作业，自动停止后续提醒。</p></div></div>
      <label className="toggle-row"><span><strong>开启作业提醒</strong><small>在应用内生成截止与逾期提醒</small></span><input type="checkbox" checked={state.settings.enabled} onChange={e=>setState(s=>({...s,settings:{...s.settings,enabled:e.target.checked}}))}/><i className="toggle"/></label>
      <div className="detail-section"><h3>截止前提醒</h3><div className="reminder-options">{[{value:24*HOUR,label:'24 小时前'},{value:2*HOUR,label:'2 小时前'},{value:HOUR/2,label:'30 分钟前'}].map(o=><button key={o.value} disabled={!state.settings.enabled} aria-pressed={state.settings.offsets.includes(o.value)} className={state.settings.offsets.includes(o.value)?'selected':''} onClick={()=>setState(s=>({...s,settings:{...s.settings,offsets:s.settings.offsets.includes(o.value)?s.settings.offsets.filter(v=>v!==o.value):[...s.settings.offsets,o.value]}}))}>{state.settings.offsets.includes(o.value)&&<Check size={13}/>} {o.label}</button>)}</div></div>
      <label className="toggle-row"><span><strong>逾期未提交提醒</strong><small>截止后提醒一次，不重复打扰</small></span><input type="checkbox" disabled={!state.settings.enabled} checked={state.settings.overdue} onChange={e=>setState(s=>({...s,settings:{...s.settings,overdue:e.target.checked}}))}/><i className="toggle"/></label>
      <div className="notice"><CircleHelp size={17}/><p>{NATIVE?'前台每分钟刷新；后台定期核对提交状态，并根据最近同步安排提醒。系统省电策略可能推迟通知。':'Demo 在页面打开时检查提醒；可开启浏览器通知并预览效果。关闭页面后的后台提醒将在正式 APK 中实现。'}</p></div>
      {NATIVE&&<div className="detail-section notification-status-box" aria-label="系统通知状态"><small>{notificationPermissionText(osNotifications,'deadline')}</small><p className="notification-status-line" role="status">{deadlineScheduleText(osNotifications)}</p><small>点击系统提醒可打开对应作业详情。</small></div>}
      <div className="button-row"><button className="button secondary" onClick={requestNotifications}><Bell size={16}/>{NATIVE?'系统通知权限':'浏览器通知'}</button><button className="button primary" onClick={demonstrateReminder}><BellRing size={16}/>预览提醒</button></div>
    </>;
  }

  function assignmentCard(a: Assignment) {
    const course = courseById(a.courseId), status = statusOf(a, now);
    return <ItemShell key={a.id} label={a.title} onActions={()=>setItemActions({kind:'assignment',id:a.id})}><m.button layout="position" transition={SOFT_SPRING} whileHover={CARD_HOVER} whileTap={CARD_TAP} className={`assignment-card ${status.tone === 'red' ? 'overdue-card' : ''}`} onClick={e => { captureCardOrigin(e.currentTarget); openAssignment(a.id); }}>
      <div className="assignment-top"><span className={`course-label ${course.color}`}>{course.name}</span><span className={`pill ${status.tone}`}>{(a.submission === 'submitted'||a.submission==='late') && <Check size={11}/>} {status.text}</span></div>
      <h3>{a.title}</h3>
      {a.deadlineUncertain ? <>
        <div className="assignment-bottom"><span><CalendarDays size={13}/>{new Date(a.dueAt).toLocaleString('zh-CN',{year:'numeric',month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}</span><span className="warning">截止日期待核对</span></div>
        {a.deadlineNote && <small className="form-caption">{a.deadlineNote}</small>}
      </> : <div className="assignment-bottom"><span><CalendarDays size={13}/>{formatDate(a.dueAt)} 截止</span>{a.submission === 'unsubmitted' ? <span className={a.dueAt > 0 && a.dueAt < 1e15 && a.dueAt <= now ? 'danger' : a.dueAt - now <= 24*HOUR ? 'warning' : ''}>{countdown(a.dueAt, now)}</span> : <span className={a.submission==='unknown'?'subtle':'success'}>{a.submission==='unknown'?'需要刷新核对':'附件已提交'}</span>}</div>}
      {a.submission === 'unsubmitted' && <span className="card-arrow"><ChevronRight size={18}/></span>}
    </m.button></ItemShell>;
  }
  const fileListMotionRef = useNativeListMotion<HTMLDivElement>();
  function fileRows(course: Course) {
    return <div className="file-list" ref={NATIVE?fileListMotionRef:undefined}>{course.files.filter(matchesCourseFile).map((file, idx) => {
      const openPreview = (targetEl?: HTMLElement | null) => {
        if (targetEl) captureCardOrigin(targetEl);
        setReading({courseId:course.id,file:safeFile(file)});
      };
      return <div className="file-row file-row-clickable" key={file.id}>
        <div
          className="file-row-hit"
          role="button"
          tabIndex={0}
          aria-label={`预览 ${file.name}`}
          onClick={e=>openPreview(e.currentTarget)}
          onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openPreview(e.currentTarget);}}}
        >
          <FileTypeBadge name={file.name} kind={file.kind} size="sm" />
          <div className="file-info">
            <span className="file-name-title">{file.name}</span>
            <span>{file.size}<i/> {file.updated}更新{file.folderName && <> · {file.folderName}</>}</span>
          </div>
        </div>
        <div className="file-row-actions">
          <button type="button" data-tour={idx===0?'course-first-ask-ai':undefined} className="text-button tiny" aria-label={`询问 AI ${file.name}`} onClick={e=>{e.stopPropagation();if(NATIVE&&tablet)setReading({courseId:course.id,file:safeFile(file)});openAi(file.name,{mode:'file',args:{...(file.raw?{file:file.raw}:{}),fileId:file.id,docId:file.docId||file.id,readMode:'relevant',courseId:activeCourse?.id,fileName:file.name}})}}><Sparkles size={12}/><span>问 AI</span></button>
          {!NATIVE&&file.deletable&&<IconButton label={`删除 ${file.name}`} onClick={()=>{void handleCourseFileDelete(course.id,file);}}><Trash2 size={16}/></IconButton>}
          <IconButton label={`下载 ${file.name}`} onClick={() => enqueue(file, course.id)}><ArrowDownToLine size={18}/></IconButton>
        </div>
      </div>;
    })}</div>;
  }
  const timeString = (t: number) => `${Math.floor(t / 60).toString().padStart(2, '0')}:${Math.floor(t % 60).toString().padStart(2, '0')}`;

  return <div className={`demo-stage ${NATIVE||fullPreview?'native-runtime':''} ${webTabletMode?'web-tablet-fullscreen':''} ${tablet?'tablet-preview':''}`}>
    {!NATIVE&&!fullPreview&&<div className="preview-controls" aria-label="预览设备"><span>预览设备</span><button className={!tablet?'selected':''} aria-pressed={!tablet} onClick={()=>setPreviewSize('phone')}>手机</button><button className={tablet?'selected':''} aria-pressed={tablet} onClick={()=>{if(screenWidth<600)notify('请在较宽的窗口中预览平板布局');else setPreviewSize('tablet');}}>平板</button></div>}
    <aside className="preview-intro">
      <div className="intro-brand"><BrandIcon/><span>砚思 <b>YanSi</b></span></div>
      <div className="intro-kicker"><span/> ANDROID EXPERIENCE · 01</div>
      <h1>课程随身，<br/>待办有序。</h1>
      <p className="intro-description">把课程资料、作业截止日期和课堂录播，<br/>放进一个随手可用的学习空间。</p>
      <div className="intro-features"><span><CheckCircle2 size={17}/> 作业状态，一眼看清</span><span><Clock3 size={17}/> 截止提醒，提前一步</span><span><BookOpen size={17}/> 课程资料与录播</span></div>
      <div className="demo-guide"><span className="small-label">试着点一点</span><p>打开一项作业 → 选择附件 → 演示提交<br/>回到总览，查看状态与完成进度的变化。</p><button onClick={() => { navigate('dashboard'); openAssignment('a1'); }}>体验提交流程 <ArrowRight size={15}/></button></div>
      <div className="intro-footer"><span className="version-dot"/> 可交互前端 Demo <span>Android · 中文版</span></div>
    </aside>

    <div className="device-wrap"><div className="device-caption"><span><span className="version-dot"/> LIVE PREVIEW</span><span>Android 10+</span></div>
      <div className={`app-shell ${tablet?'tablet-layout':''} ${readerFocus?'reader-focus':''} ${tab==='dashboard'?'has-overview-header':'content-first'}`}>
        <div className="status-bar"><span>{new Intl.DateTimeFormat('zh-CN', {timeZone:'Asia/Taipei', hour:'2-digit',minute:'2-digit',hour12:false}).format(now)}</span><span className="status-indicators"><i/><i/><span className="battery"/></span></div>
        <a className="skip-link" href={pane==='primary'?'#main-content':'#main-content-secondary'}>跳到主要内容</a>{tab==='dashboard'&&<header className="app-header"><button className="header-search" aria-label="搜索" onClick={() => { setQuery(''); setDialog('search'); }}><Search size={19}/><span>搜索课程、作业和资料</span></button>{!hideNav&&<ThemeInkToggle resolved={appearance.resolved} onChange={appearance.setMode}/>}<IconButton label="提醒消息" badge={unread > 0} onClick={() => setDialog('notifications')}><Bell size={21}/></IconButton></header>}
        {!NATIVE&&<div className="demo-ribbon" role="button" tabIndex={0} onClick={()=>setDialog('login')} onKeyDown={e=>{if(e.key==='Enter'||e.key===' ')setDialog('login');}} style={{cursor:'pointer'}}><span/> {isRealMode?(realConnected?`我的真实学习空间 · ${realUserLabel}${cloud.authStatus?.account?.is_persistent?' · 云同步':''}`:'我的真实学习空间 · 待接入资料'):'内置示例空间 · 全功能可逛'} <span className="ribbon-right">{isRealMode?'管理双认证 / 切示例 ›':'扫码或填 Token 接真实数据 ›'}</span></div>}
        <ConnectionBanner/>{!NATIVE&&cloud.sharedPackPrompt&&<div className="notice" style={{marginInline:20}}><Blocks size={16}/><div style={{flex:1}}>检测到分享模式包：<strong>「{cloud.sharedPackPrompt.name}」</strong>（{cloud.sharedPackPrompt.discipline}）</div><button type="button" className="text-button" onClick={()=>void importSharedCloudPack()}>一键导入启用</button><button type="button" className="text-button" onClick={dismissSharedCloudPack}>忽略</button></div>}<LayoutGroup id={`pane-${pane}`}><m.main layoutScroll className={`app-content ${tab==='profile'?'settings-page':''} ${tab==='assistant'?'is-assistant-tab':''} ${splitOverview?'dashboard-split-scroll':''}`} id={pane==='primary'?'main-content':'main-content-secondary'} tabIndex={-1} ref={mainRef}
          onScroll={event=>{
            const page=event.currentTarget;
            page.toggleAttribute('data-past-heading',page.scrollTop>12);
          }}>
          {!NATIVE&&isRealMode&&realConnectionChecked&&!realConnected&&<div className="notice amber yansi-real-reconnect-banner" role="status" style={{margin:tab==='assistant'?'10px 18px 0':'0 0 14px'}}><BellRing size={16}/><div style={{flex:1}}>{onWebView?'Canvas 未连接或会话已过期':'真实 Canvas 会话尚未连接或已过期，请连接后再查看同步课程与资料；也可先切回示例空间。'}</div><button type="button" className="text-button" onClick={()=>setDialog('login')}>重新连接 Canvas</button><button type="button" className="text-button" onClick={()=>switchWorkspace('demo')}>切回示例空间</button></div>}
          <div className="dashboard-layout motion-view desktop-overview" ref={dualScrollRef} hidden={tab!=='dashboard'} style={tab!=='dashboard'?{display:'none'}:undefined}><div className="dashboard-summary" data-tour="dashboard-overview">
            <h1 className="sr-only">学习总览</h1><div className="page-quiet-head"><p className="eyebrow">{today} · {new Date(now).getHours()<6?'凌晨':new Date(now).getHours()<12?'上午':new Date(now).getHours()<18?'下午':'晚间'}</p><button className={`refresh-button ${syncing ? 'syncing' : ''}`} onClick={sync} aria-label="刷新作业状态"><RefreshCw size={16}/></button></div>


            <TermFilter courses={allCourses} value={prefs.term} onChange={setTerm}/><div className="overview-card"><div className="overview-top"><span><span className="live-dot"/> 作业控制面板</span><button onClick={() => setDialog('reminders')} aria-label="设置截止提醒"><Settings2 size={17}/></button></div><div className="overview-main"><div>{NATIVE?<CountUpNumber value={pending.length} className="overview-number"/>:<span className="overview-number">{pending.length}</span>}<span className="overview-number-label">份作业待完成</span><p>{NATIVE&&!live.account?.token?'连接账号后显示真实作业状态':overdue.length ? `${overdue.length} 份已逾期，记得优先处理` : '暂无逾期作业'}</p></div>{visitedDashboard?<Suspense fallback={NATIVE?<div className="crane-steps-stage crane-fallback-poster" aria-hidden="true"><img src={sceneArt[progressScene.scene]} alt="" draggable={false}/></div>:null}><CraneStepsStage completed={submitted} total={assignments.length} active={tab==='dashboard'&&paneActive} sceneKind={progressScene.scene}/></Suspense>:null}</div><div className="overview-divider"/><div className="overview-footer"><span><Clock3 size={14}/><b>{urgent.length}</b> 份将在 24 小时内截止</span><button onClick={() => setDialog('reminders')}>提醒已{state.settings.enabled ? '开启' : '关闭'}<ChevronRight size={13}/></button></div></div>
            {overdue.length > 0 && <button className="overdue-notice" onClick={() => openAssignment(overdue[0].id)}><span className="notice-icon">!</span><span><strong>有 {overdue.length} 份作业逾期未提交</strong><small>{overdue[0].title}</small></span><ChevronRight size={16}/></button>}
            {NATIVE&&<Today scope={scope} assignments={assignments} open={openAssignment}/>}
            <UpcomingSchedule key={scope} account={live.account} courses={courses} assignments={assignments}/>
            <ProactiveBriefing disconnected={NATIVE&&!live.account?.token} assignments={assignments} courses={courses} now={now} onLaunchAgent={openAgent}/>

            </div><div className="dashboard-timeline">{(()=>{
              const ignoredCount=prefs.ignoredAssignments.filter(id=>scopedAssignments.some(a=>a.id===id)).length;
              const removedCount=prefs.hiddenAssignments.filter(id=>scopedAssignments.some(a=>a.id===id)).length;
              const hasExtraFilter=courseFilter!=='all'||deadlineWindow!=='all'||showCalendar||!!selectedDay||filter==='ignored'||filter==='hidden';
              return <>
                <div className="section-heading timeline-head-compact">
                  <h2>作业时间线 <span>{visibleAssignments.length}</span></h2>
                  <div className="segmented yansi-animated-seg" aria-label="作业状态筛选">{[{id:'pending',label:`待完成 ${pending.length}`},{id:'submitted',label:`已提交 ${submitted}`},{id:'all',label:'全部'}].map(f => <button key={f.id} aria-pressed={filter===f.id} className={filter === f.id ? 'selected' : ''} onClick={() => setFilter(f.id)}>{filter === f.id && <m.span layoutId={`dash-seg-${pane}`} className="yansi-slide-pill" transition={JELLY_SPRING} aria-hidden="true"/>}{f.label}</button>)}</div>
                </div>
                <div className="timeline-toolbar-row">
                  <label className="search-field timeline-search-field"><Search size={14}/><input aria-label="搜索作业" placeholder="搜索作业、课程或代码" value={assignmentQuery} onChange={e=>setAssignmentQuery(e.target.value)}/>{assignmentQuery&&<button type="button" aria-label="清除作业搜索" onClick={()=>setAssignmentQuery('')}><X size={14}/></button>}</label>
                  <button type="button" className={`timeline-filter-toggle ${filtersOpen||hasExtraFilter?'active':''}`} aria-expanded={filtersOpen} onClick={()=>setFiltersOpen(v=>!v)}>
                    <ListFilter size={14}/><span>筛选与导出</span>{hasExtraFilter&&<i className="filter-active-dot" aria-hidden="true"/>}
                  </button>
                </div>
                <PresenceCompat initial={false}>
                {filtersOpen&&<m.div key="timeline-filter-drawer" className="timeline-filter-drawer" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2, ease: GENTLE_EASE }} style={{ overflow: 'hidden' }}>
                  <div className="timeline-filter-top">
                    <label className="course-filter"><ListFilter size={13}/><ChoicePicker label="筛选课程" value={courseFilter} onChange={setCourseFilter} options={[{value:"all",label:"全部课程"},...courses.map(c=>({value:c.id,label:c.name}))]}/></label>
                    <button type="button" className={`text-button ${showCalendar ? 'active-text' : ''}`} onClick={() => { setShowCalendar(!showCalendar); setSelectedDay(null); }}><CalendarDays size={15}/>{showCalendar ? '收起日历' : '日历'}</button>
                  </div>
                  <PresenceCompat initial={false}>
                  {showCalendar && <m.div key="calendar-strip" className="calendar-strip" aria-label="作业日历" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.18, ease: GENTLE_EASE }} style={{ overflow: 'hidden' }}>{dayOptions.map(t => { const key = assignmentDayKey(t); const count = pending.filter(a => assignmentDayKey(a.dueAt) === key).length; return <button key={key} className={selectedDay === key ? 'selected' : ''} onClick={() => setSelectedDay(selectedDay === key ? null : key)}><small>{new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Taipei',weekday:'narrow'}).format(t)}</small><strong>{new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Taipei',day:'numeric'}).format(t).replace('日','')}</strong><i className={count ? 'has-events' : ''}/></button>; })}</m.div>}
                  </PresenceCompat>
                  <div className="local-filters"><button className={filter==='ignored'?'selected':''} onClick={()=>setFilter(filter==='ignored'?'pending':'ignored')}>已忽略 {ignoredCount}</button><button className={filter==='hidden'?'selected':''} onClick={()=>setFilter(filter==='hidden'?'pending':'hidden')}>已移除 {removedCount}</button><span className="timeline-sort"><ArrowDown size={11}/>按截止时间</span></div>
                  <DeadlineTools showSearch={false} window={deadlineWindow} onWindow={setDeadlineWindow} query={assignmentQuery} onQuery={setAssignmentQuery} count={exportable.length} onExport={exportCalendar}/>
                </m.div>}
                </PresenceCompat>
              </>;
            })()}<div className="assignment-list">{visibleAssignments.length ? visibleAssignments.map(assignmentCard) : NATIVE&&!live.account?.token?<div className="empty"><BookOpen size={27}/><h3>连接 Canvas</h3><p>连接后展示你的真实作业、提交状态和截止日期。</p><button className="button primary" style={{marginTop:15}} onClick={()=>setDialog('login')}>连接账号</button></div>:isRealMode&&!realConnected?<div className="empty"><GraduationCap size={27}/><h3>我的真实学习空间</h3><p>填入个人 oc.sjtu.edu.cn Canvas Token 后立即同步真实课程与 DDL。</p><div className="button-row" style={{marginTop:14,justifyContent:'center'}}><button className="button primary" onClick={()=>setDialog('login')}>连接 Canvas</button><button className="button secondary" onClick={()=>switchWorkspace('demo')}>切回内置示例</button></div></div>:NATIVE&&live.busy&&state.syncedAt===0&&allCourses.length===0?<div className="assignment-skeleton-list" role="status" aria-label="正在同步作业">{[0,1,2].map(n=><div key={n} className="assignment-skeleton-card"><i/><b/><span/></div>)}</div>:<Empty title="这里暂时没有作业" text={filter === 'pending' ? '当前筛选下没有待完成作业。' : '换一个日期或课程看看。'}/>}</div>
            <div className="sync-caption"><ShieldCheck size={12}/>{NATIVE&&state.syncedAt===0?'等待首次同步':'最近刷新'} {state.syncedAt>0&&new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Taipei',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(state.syncedAt)} · {NATIVE?'自动检查更新':'学习空间状态保存在本机'}</div>
            {!live.account?.token&&<div className="ms-welcome"><span>砚思　/　个人空间</span><h2>今天想学点什么？</h2><button onClick={()=>navigate('assistant')}>问问砚思 <ArrowRight size={16}/></button><svg viewBox="0 0 320 135" preserveAspectRatio="xMaxYMax meet" aria-hidden="true"><circle cx="261" cy="39" r="21" fill="#d87a53"/><path fill="#9a957c" opacity=".3" d="M65 135L154 69 175 83 221 45 280 97 320 54V135Z"/><path fill="#55766b" opacity=".55" d="M38 135L121 113 180 94 203 101 272 66 320 84V135Z"/><path fill="#345954" opacity=".68" d="M105 135Q180 108 199 118L260 94 320 102V135Z"/></svg></div>}
          </div></div>
          {NATIVE&&tab==='recordings'&&<button className="text-button ms-course-back" onClick={()=>navigate('courses')}><ChevronRight size={18} style={{transform:'rotate(180deg)'}}/>{activeCourse?.name||'返回课程'}</button>}
{tab === 'courses' && <PresenceCompat initial={false} mode="wait" custom={activeCourse ? 1 : 0}>
          {!activeCourse && <m.div {...drillMotion(0,1)} className="yansi-morph-list" key="courses-list">
            {NATIVE&&!live.account?.token&&allCourses.length===0&&<section className="ms-connect"><GraduationCap size={36}/><h2>我的课程</h2><p>连接交大 Canvas 后，在这里查看课程、课件和作业。课堂录播与字幕还需登录学校录播服务。</p><button className="button primary" onClick={()=>setDialog('login')}>连接 Canvas <ArrowRight size={16}/></button><button className="text-button" onClick={()=>navigate('downloads')}>查看本机工作区</button></section>}

<h1 className="sr-only">我的课程</h1><m.div className="courses-toolbar" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.18, ease: GENTLE_EASE }}><TermFilter courses={allCourses} value={prefs.term} onChange={setTerm}/><label className="search-field"><Search size={17}/><input placeholder={onWebView?"课程名或课号":"搜索课程名称或课程代码"} aria-label="搜索课程" value={courseQuery} onChange={e=>setCourseQuery(e.target.value)}/>{courseQuery && <button aria-label="清除搜索" onClick={()=>setCourseQuery('')}><X size={16}/></button>}</label><div className="local-filters"><button className={showHiddenCourses?'selected':''} onClick={()=>setShowHiddenCourses(!showHiddenCourses)}>{showHiddenCourses?'返回课程':'已移除课程'} {termCourses.filter(c=>prefs.hiddenCourses.includes(c.id)).length}</button></div></m.div>
            {!NATIVE&&!isRealMode&&lastRecording&&courses.some(c=>c.id===lastRecording.courseId)&&<m.button whileHover={CARD_HOVER} whileTap={CARD_TAP} transition={SOFT_SPRING} className="continue-card" onClick={()=>openLesson(lastRecording)}><div className="play-round"><Play size={16} fill="currentColor"/></div><div><small>继续上次学习</small><strong>{courseById(lastRecording.courseId).name} · {lastRecording.lectureTitle}</strong><span>{lastRecording.metaLabel}</span></div><ChevronRight size={18}/></m.button>}
            <div className="course-grid">{(showHiddenCourses?termCourses.filter(c=>prefs.hiddenCourses.includes(c.id)):courses).filter(c=>`${c.name}${c.code}`.toLowerCase().includes(courseQuery.toLowerCase())).map(c=>{const dueMistakes=mistakes.summary.by_course[c.id]?.due??0;return <ItemShell key={c.id} label={c.name} onActions={()=>setItemActions({kind:'course',id:c.id})}><m.button layoutId={`course-card-${pane}-${c.id}`} transition={MORPH_SPRING} whileHover={CARD_HOVER} whileTap={CARD_TAP} className={`course-card ${c.color}`} onClick={e=>{captureCardOrigin(e.currentTarget);setCourseId(c.id);setCourseSection('files');}}><div className="course-card-top"><m.span layoutId={`course-code-${pane}-${c.id}`} layout="position" transition={MORPH_SPRING} className="course-code" title={c.code}>{prefs.pinnedCourses.includes(c.id)&&<Pin size={12} aria-label="已置顶"/>}{formatCourseCode(c.code)}</m.span>{dueMistakes>0&&<span className="pill amber yansi-mistake-pill">错题 {dueMistakes}</span>}</div><m.h2 layoutId={`course-title-${pane}-${c.id}`} layout="position" transition={MORPH_SPRING}>{c.name}</m.h2><m.p layoutId={`course-teacher-${pane}-${c.id}`} layout="position" transition={MORPH_SPRING}>{c.teacher}</m.p><div className="course-card-bottom"><span><FolderOpen size={12}/>{NATIVE&&!c.filesLoaded?"课程资料":`${c.files.length} 份资料`}</span><span>{pending.filter(a=>a.courseId===c.id).length} 项待办 <ArrowRight size={13}/></span></div></m.button></ItemShell>;})}</div>
            {(!NATIVE||!!live.account?.token||allCourses.length>0)&&!(NATIVE&&live.busy&&allCourses.length===0)&&!(showHiddenCourses?termCourses.filter(c=>prefs.hiddenCourses.includes(c.id)):courses).some(c=>`${c.name}${c.code}`.toLowerCase().includes(courseQuery.toLowerCase())) && <Empty icon={<Search size={28}/>} title="没有找到课程" text="试试其他学期、课程名称或课程代码。"/>}

          </m.div>}
          {activeCourse && (() => {
            const activeCourseMistakes = mistakes.summary.by_course[activeCourse.id]?.due ?? 0;
            return <m.div {...drillMotion(1,0)} className="drill-view yansi-motion-drill" key={`course:${activeCourse.id}`}>
            {!readerFocus&&<><BackButton onClick={()=>setCourseId(null)}>返回我的课程</BackButton>
            <m.div layoutId={`course-card-${pane}-${activeCourse.id}`} transition={MORPH_SPRING} className={`course-detail-hero ${activeCourse.color}`}><div className="course-detail-main"><Glyph course={activeCourse} size={24}/><div className="course-detail-meta"><m.p layoutId={`course-code-${pane}-${activeCourse.id}`} layout="position" transition={MORPH_SPRING} title={activeCourse.code}>{formatCourseCode(activeCourse.code)}{!NATIVE?' · 秋季学期':''}</m.p><m.h1 layoutId={`course-title-${pane}-${activeCourse.id}`} layout="position" transition={MORPH_SPRING}>{activeCourse.name}</m.h1>{activeCourse.teacher&&<m.span layoutId={`course-teacher-${pane}-${activeCourse.id}`} layout="position" transition={MORPH_SPRING}>{activeCourse.teacher}</m.span>}</div></div><div className="course-detail-stats"><span><FolderOpen size={13}/>{NATIVE&&!activeCourse.filesLoaded?'资料加载中':`${activeCourse.files.length} 份资料`}</span><span><Clock3 size={13}/>{pending.filter(a=>a.courseId===activeCourse.id).length} 项待办</span>{activeCourseMistakes>0&&<span className="yansi-mistake-stat">错题 {activeCourseMistakes} 待复习</span>}</div></m.div>
            {!NATIVE&&!isRealMode&&courseSection==='files'&&!reading&&<DemoLessons courseId={activeCourse.id} onOpen={openLesson}/>}
            {!NATIVE&&activeCourse.announcements&&activeCourse.announcements.length>0&&<div className="yansi-course-announcements"><button type="button" className="yansi-course-ann-toggle" aria-expanded={announcementsOpen} onClick={()=>setAnnouncementsOpen(v=>!v)}><BellRing size={13}/><strong>课程公告 ({activeCourse.announcements.length})</strong><span className="yansi-ann-preview">{activeCourse.announcements[0].title}</span><small>{activeCourse.announcements[0].postedAt}</small>{announcementsOpen?<ChevronUp size={14}/>:<ChevronDown size={14}/>}</button>{announcementsOpen&&<div className="yansi-course-ann-list">{activeCourse.announcements.map(ann=><div key={ann.id} className="yansi-course-ann-item"><div className="yansi-course-ann-head"><strong>{ann.title}</strong><span>{[ann.author,ann.postedAt].filter(Boolean).join(' · ')}</span></div><p>{ann.summary}</p></div>)}</div>}</div>}
            <m.div ref={courseTabsBarRef} data-tour="course-tabs-bar" className={NATIVE?"underlined-tabs yansi-animated-ink-tabs native-scroll-tabs":"underlined-tabs yansi-animated-ink-tabs"} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.24, delay: 0.04, ease: GENTLE_EASE }}>{[{id:'files',label:'课程资料'},{id:'assignments',label:'课程作业'},...(NATIVE?[{id:'recordings',label:'录播与字幕'}]:[]),{id:'mistakes',label:activeCourseMistakes>0?`错题复习 (${activeCourseMistakes})`:'错题复习'},{id:'syllabus',label:'课程大纲'},...(ANDROID_FEATURES?[{id:'exam',label:'备考'}]:[])].map(s=><button key={s.id} data-tour={`course-tab-${s.id}`} className={courseSection===s.id?'selected':''} onClick={()=>{if(s.id==='recordings'){setReading(null);setRecordingCourse(activeCourse.id);navigate('recordings')}else setCourseSection(s.id)}}>{s.label}{courseSection===s.id&&<m.span layoutId={`course-tab-${pane}`} className="yansi-tab-ink-line" transition={JELLY_SPRING} aria-hidden="true"/>}</button>)}</m.div></>}
            {courseSection === 'files' && reading?.courseId===activeCourse.id&&<m.div className="mobile-reader-slot" key={`reader-${reading.file.id}`} initial={NATIVE?(import.meta.env.VITEST?false:{ opacity: 0, y: 8 }):{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2, ease: GENTLE_EASE }}><Suspense fallback={NATIVE?<div className="skeleton-block" role="status" aria-label="正在打开课件阅读器…" style={{minHeight:320}}/>:<p className="paragraph">正在打开课件阅读器…</p>}><DocumentReader compact={!!onWebView} maximized={readerFocus} key={reading.file.id} pane={pane==='primary'?'left':'right'} scope={scope} accountId={live.account?.accountId} courseId={activeCourse.id} courseName={activeCourse.name} courses={courses} modelName={NATIVE?(live.account?.modelKey?live.account.modelName:'配置模型'):cloud.online?cloudModelSummary():undefined} onConfigureModel={()=>setDialog('models')} onOpenInMain={convId=>{setReading(null);navigate('assistant');if(convId)requestOpenConversation(convId);}} onTime={seekDockReference} onNotify={notify} file={activeCourse.files.find(f=>f.id===reading.file.id)||reading.file} initialPage={reading.page} onPage={page=>setReading(old=>old?{...old,page}:null)} onClose={()=>{setReading(null);if(assignmentReturn){setDetail(assignmentReturn);setAssignmentReturn(undefined)}}} onAi={payload=>openAi(reading.file.name,payload||{mode:'file',args:{file:reading.file.raw,docId:reading.file.docId||reading.file.id,courseId:activeCourse.id,fileName:reading.file.name}})}/></Suspense></m.div>}{courseSection === 'files' && reading?.courseId!==activeCourse.id&&<m.div data-tour="course-files-ai" initial={NATIVE?(import.meta.env.VITEST?false:{ opacity: 0, y: 12 }):{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={NATIVE?{ duration: 0.22, ease: GENTLE_EASE }:{ duration: 0.24, delay: 0.05, ease: GENTLE_EASE }} key="course-files"><div className="section-heading"><h2>全部资料 <span>{activeCourse.files.length}</span></h2><div className="file-refresh-tools">{ANDROID_FEATURES&&<button className="text-button" onClick={()=>openCourseRag(activeCourse)}><Sparkles size={13}/>问本课资料</button>}{!NATIVE&&<label className="text-button yansi-course-upload-btn" title="上传原版课件、表格、代码、图片或压缩包"><input type="file" accept={courseUploadAccept} disabled={busyCourseUpload} style={{display:'none'}} onChange={e=>void handleCourseFileUpload(e)}/>{busyCourseUpload?<LoaderCircle size={13} className="spin"/>:<UploadCloud size={13}/>}<span>{busyCourseUpload?'上传解析中…':'上传本地课件'}</span></label>}{!NATIVE&&isRealMode&&<button className="text-button" disabled={refreshingCourseFiles} onClick={()=>void handleCourseFilesRefresh(activeCourse.id)}><RefreshCw size={13} className={refreshingCourseFiles?'spin':undefined}/>刷新本课资料</button>}{NATIVE&&<button type="button" className="text-button" disabled={activeCourse.fileLoading} aria-label="刷新列表" title="刷新列表" onClick={()=>void live.files(activeCourse,true).catch(e=>notify(String(e)))}><RefreshCw size={14} className={activeCourse.fileLoading?'spin':undefined}/><span className="refresh-label">刷新列表</span></button>}{NATIVE?<div className={`bulk-download-slot ${confirmBulkDownload?'is-confirming':''}`}><button type="button" className={`text-button ${confirmBulkDownload?'danger':''}`} disabled={!activeCourse.files.length} onClick={()=>{if(!confirmBulkDownload){setConfirmBulkDownload(true);return;}activeCourse.files.forEach(f=>enqueue(f,activeCourse.id));setConfirmBulkDownload(false);notify(`已将 ${activeCourse.files.length} 份资料加入后台下载`);}}><ArrowDownToLine size={13}/><span>{confirmBulkDownload?'确认下载':'全部下载'}</span></button>{confirmBulkDownload&&<button type="button" className="bulk-cancel-btn" aria-label="取消全部下载" onClick={()=>setConfirmBulkDownload(false)}><X size={13}/></button>}</div>:confirmBulkDownload?<div className="bulk-download-confirm"><button type="button" className="text-button danger" onClick={()=>{activeCourse.files.forEach(f=>enqueue(f,activeCourse.id));setConfirmBulkDownload(false);notify(isRealMode?'已开始准备课程文件':'课程资料已加入演示下载队列');}}><ArrowDownToLine size={13}/>确认下载 {activeCourse.files.length} 份</button><button type="button" className="icon-button tiny" aria-label="取消全部下载" onClick={()=>setConfirmBulkDownload(false)}><X size={13}/></button></div>:<button type="button" className="text-button" disabled={!activeCourse.files.length} onClick={()=>setConfirmBulkDownload(true)}><ArrowDownToLine size={13}/>全部下载</button>}</div></div>{activeCourse.fileLoading&&(NATIVE?!activeCourse.files.length:true)&&<div className="file-loading" role="status"><LoaderCircle size={16} className="spin"/>正在更新资料…</div>}{activeCourse.fileError&&<div role="alert" className="notice amber">{activeCourse.fileError}</div>}<label className="search-field compact-search"><Search size={16}/><input aria-label="搜索课程资料" placeholder="搜索资料名称或扩展名" value={fileQuery} onChange={e=>setFileQuery(e.target.value)}/>{fileQuery&&<button aria-label="清除资料搜索" onClick={()=>setFileQuery('')}><X size={16}/></button>}</label>{fileFolders.length>0&&<label className="course-sheet-filters">目录 <select aria-label="课件目录" value={selectedFolder} onChange={e=>setFileFolder(e.target.value)}><option value="">全部目录</option>{fileFolders.map(folder=><option key={folder}>{folder}</option>)}</select></label>}{fileRows(activeCourse)}{!activeCourse.fileLoading&&!activeCourse.files.some(matchesCourseFile)&&<Empty title={fileQuery?'没有匹配的资料':'暂无课程资料'} text={fileQuery?'换个名称或扩展名试试。':'平台尚未提供资料，可稍后刷新列表。'}/>}<div className="notice"><ExternalLink size={16}/><p>{NATIVE?'点击整行资料直接预览，也可提问 AI、下载或外部打开。':(webTabletMode?'点击整行资料即可在本页预览、提问砚思，或下载到本地缓存。':'下载后交给手机已有应用打开，也可直接提问 AI。')}</p></div></m.div>}
            {courseSection === 'assignments' && <m.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18, ease: GENTLE_EASE }} className="assignment-list padded-top" key="sec-assignments">{sortAssignments(assignments.filter(a=>a.courseId===activeCourse.id)).map(assignmentCard)}</m.div>}
            {courseSection === 'mistakes' && <m.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18, ease: GENTLE_EASE }} key={`sec-mistakes-${activeCourse.id}`}><Suspense fallback={NATIVE?<div className="skeleton-block" role="status" aria-label="正在加载错题本…" style={{minHeight:220}}/>:<p className="paragraph">正在加载错题本…</p>}><CourseMistakeNotebook courseId={activeCourse.id} courseName={activeCourse.name} onNotify={notify} onAskYansi={prompt=>{if(!NATIVE){navigate('assistant');requestOpenForge(prompt);}else{openAgent(`${activeCourse.name} · 错题抽查`,prompt);}}}/></Suspense></m.div>}
            {ANDROID_FEATURES&&courseSection==='exam'&&<m.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18, ease: GENTLE_EASE }} key="sec-exam"><Suspense fallback={NATIVE?<div className="skeleton-block" role="status" aria-label="正在读取备考进度…" style={{minHeight:220}}/>:<p className="paragraph">正在读取备考进度…</p>}><ExamTasks scope={scope} course={activeCourse} account={live.account} assignments={state.assignments}/></Suspense></m.div>}
            {NATIVE&&courseSection==='syllabus'&&<m.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18, ease: GENTLE_EASE }} key="sec-syllabus"><NativeSyllabus course={activeCourse}/></m.div>}
            {!NATIVE&&courseSection === 'syllabus' && <m.article initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18, ease: GENTLE_EASE }} className="syllabus" key={`sec-syllabus-${activeCourse.id}`}><span className={activeCourse.syllabus?'pill blue':'pill gray'}>{activeCourse.syllabus?'教学大纲':'课程大纲'}</span><h2>课程简介</h2><p>{activeCourse.syllabus?.intro||'本课程通过理论学习与实验实践，帮助理解核心概念、建立知识体系，并培养独立分析与解决问题的能力。'}</p><h2>教学进度安排</h2>{(activeCourse.syllabus?.weeks||[{label:'基础概念与问题导论',topic:'第 1–5 周'},{label:'核心原理与案例分析',topic:'第 6–10 周'},{label:'实验实践与课程总结',topic:'第 11–15 周'}]).map((w,i)=><div className="syllabus-row" key={`${w.label}-${i}`}><span>0{i+1}</span><div><strong>{w.label}</strong><p>{w.topic}</p></div></div>)}</m.article>}
          </m.div>;})()}
          </PresenceCompat>}
          {NATIVE&&!playbackActive&&tab==='recordings'&&<div className="empty motion-view"><Video size={26}/><p>点击此栏继续查看录播</p></div>}{NATIVE&&playbackActive&&visitedRecordings&&(tab==='recordings'?courseId:recordingCourse)&&(!embedded||tab==='recordings')&&<div hidden={tab!=='recordings'} className={tab==='recordings'?'recordings-stage motion-view ms-recording-enter':'recordings-stage'}>{!courses.length&&<section className="ms-connect"><Video size={32}/><h2>课堂录播与字幕</h2><p>{live.account?.token?'本学期暂无可见课程，请切换学期或检查隐藏课程。':'连接 Canvas 后，可按课程查看录播、字幕和配套讲义。'}</p>{!live.account?.token&&<button className="button primary" onClick={()=>setDialog('login')}>连接 Canvas</button>}</section>}<NativeRecordings fixedCourseId={(tab==='recordings'?courseId:recordingCourse)||undefined} pane={pane==='primary'?'left':'right'} live={live} courses={courses} allCourses={allCourses} term={prefs.term} setTerm={setTerm} notify={notify} onAi={openAi} target={lectureTarget} onTargetHandled={()=>setLectureTarget(undefined)} obscured={tab!=='recordings'||(aiOpen&&!aiDocked)||dialog!==null||itemActions!==null}/></div>}
          {!NATIVE && tab === 'recordings' && isRealMode && <div className="yansi-morph-list" key="rec-real">
            <h1 className="sr-only">课堂录播</h1>
            <RealWebRecordingsPanel handset={!!onWebView} pane={pane==='primary'?'left':'right'} onOpenLogin={()=>setDialog('login')} onAsk={openAi} scope={scope} canvasCourses={courses} target={lectureTarget} notify={notify}/>
          </div>}
          {!NATIVE && tab === 'recordings' && !isRealMode && <>
          {!activeLecture && <m.div ref={recordingZoom.page} className="yansi-morph-list" key="rec-list">
            <h1 className="recording-web-heading">课堂录播</h1>
            <m.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.18, ease: GENTLE_EASE }}><TermFilter courses={allCourses} value={prefs.term} onChange={setTerm}/></m.div>
    <div className="recording-course-grid">{courses.map(c=><m.button layoutId={`rec-card-${pane}-${c.id}`} transition={MORPH_SPRING} whileHover={CARD_HOVER} whileTap={CARD_TAP} className={`recording-course-card ${c.color}`} key={c.id} data-zoom-key={c.id} onClick={e=>{const r=courseOriginals(c.id)[0]??getLectureRecording(c.id);if(r)recordingZoom.move(1,e.currentTarget,()=>openLesson(r));}}><m.span layoutId={`rec-code-${pane}-${c.id}`} layout="position" transition={MORPH_SPRING} className="recording-card-code">{c.code?formatCourseCode(c.code):'课堂录播'}</m.span><m.strong data-zoom-title layoutId={`rec-title-${pane}-${c.id}`} layout="position" transition={MORPH_SPRING}>{c.name}</m.strong><span>查看录播 · {courseOriginals(c.id).length+' 讲真人课堂'}<ChevronRight size={13}/></span></m.button>)}</div>
          </m.div>}
          {video && activeLecture && <m.div ref={recordingZoom.page} className="recordings-player-stage yansi-motion-drill recording-detail" key={`rec:${activeLecture.id}:${lectureTarget?.id??""}`}>
            <BackButton onClick={()=>recordingZoom.move(1,null,()=>{setVideo(null);setLectureTarget(undefined);})}>返回课堂录播</BackButton>
            <header className="video-title"><h2 data-zoom-title>{activeLecture.lectureTitle}</h2><p>{activeLecture.metaLabel}</p></header>
            <LectureCredit lecture={activeLecture}/>
            <div className="demo-lesson-actions">
              <button className="text-button" onClick={()=>openAssignment(activeLecture.assignmentId)}><FileText size={15}/>{activeLecture.task}</button>
              <button className="text-button" onClick={()=>readLesson(activeLecture)}><BookOpen size={15}/>随堂讲义</button>
              {captions.failed&&<button className="text-button" onClick={captions.retry}>字幕加载失败，重试</button>}
            </div>
            <RecordingStudyWorkspace pane={pane==='primary'?'left':'right'} scope={scope} demo courseId={activeLecture.courseId} courseName={courseById(activeLecture.courseId).name}
              title={activeLecture.lectureTitle} courses={courses}
              subtitleTrack={'./media/ocw/'+activeLecture.original.captions.replace(/\.json$/,'.vtt')}
              sourceCredit={activeLecture.original?[activeLecture.original.teacher,'MIT OpenCourseWare',activeLecture.original.course,activeLecture.original.name,activeLecture.original.captionLabel,activeLecture.original.url,'CC BY-NC-SA 4.0 https://creativecommons.org/licenses/by-nc-sa/4.0/'].join(' · '):undefined}
              durationHint={activeLecture.durationSec} initialTime={lectureTarget?.recording.id===activeLecture.id ? lectureTarget.positionMs/1000 : videoTime}
              initialTab={videoSection==='slides'?'slides':videoSection==='chapters'?'outline':'subtitles'}
              initialAngle={angle} initialSpeed={videoSpeed} initialSubtitleFilter={subtitleQuery}
              onPreference={(key, value)=>({angle:setAngle, speed:setVideoSpeed, videoSection:setVideoSection, subtitleQuery:setSubtitleQuery}[key](value))}
              onProgress={setVideoTime} onAsk={openAi} notify={notify}
              detail={{
                videoId: activeLecture.id, source: 'demo',
                streams: [{id:'slide',label:'课堂原声',url:activeLecture.slideVideoUrl}],
                subtitles: captions.lines,slides:activeLecture.slides,
              }}
              initialOutline={activeLecture.outline}
              onDownload={()=>{
                const link=document.createElement('a');
                link.href=activeLecture.slideVideoUrl;link.download=activeLecture.downloadName;link.click();
                const id=activeLecture.courseId+':video-'+activeLecture.id;
                setDemoState(s=>({...s,downloads:[...s.downloads.filter(d=>d.id!==id),{id,courseId:activeLecture.courseId,name:activeLecture.downloadName,status:'completed',progress:100}]}));
              }}
            />
            <DemoLessons courseId={activeLecture.courseId} current={activeLecture.id} onOpen={openLesson}/>
          </m.div>}
          </>}
          {tab === 'downloads' && (NATIVE ? <div className="motion-view" key="downloads">
            <h1 className="ms-download-title">下载任务</h1>
            {(()=>{
              const groups={running:visibleDownloads.filter(d=>['running','waiting','queued'].includes(d.status)),completed:visibleDownloads.filter(d=>d.status==='completed'),all:visibleDownloads};
              const rows=groups[downloadView];return <>
              <div className="ms-filter" role="group" aria-label="下载筛选">{(['running','completed','all'] as const).map((id,i)=><button key={id} aria-pressed={downloadView===id} onClick={()=>setDownloadView(id)}>{id===downloadView&&<m.span className="ms-filter-pill" layoutId={'download-view-'+pane} transition={JELLY_SPRING}/>}{['进行中','已完成','全部任务'][i]} <b>{groups[id].length}</b></button>)}</div>
              {!rows.length&&<div className="ms-download-empty"><Download size={30}/><h3>{downloadView==='running'?'暂无进行中的任务':downloadView==='completed'?'暂无已完成的任务':'还没有下载'}</h3><small>课件、录播下载任务会显示在这里。</small></div>}
              <NativeDownloadList tasks={rows} notify={notify} scope={scope}/></>})()}
          </div> : <WebDownloads rows={visibleDownloads} real={isRealMode} course={id=>courseById(id).name}
            open={openTransfer} save={saveTransfer} visit={()=>{setCourseId(null);navigate('courses');}}
            remove={row=>{
              if(isRealMode){if(ownerKey)forgetTransfer(ownerKey,row.id);return;}
              if(row.status==='running'){
                requests.current.get(row.id)?.abort();
                setDemoState(s=>({...s,downloads:s.downloads.map(t=>t.id===row.id?{...t,status:'cancelled',progress:0}:t)}));
                return;
              }
              setDemoState(s=>({...s,downloads:s.downloads.filter(t=>t.id!==row.id)}));
            }}
            clear={()=>{
              if(isRealMode){if(ownerKey)forgetTransfer(ownerKey);return;}
              setDemoState(s=>({...s,downloads:s.downloads.filter(t=>t.status==='running')}));
            }}/>)}
          {tab === 'assistant' && <Suspense fallback={<span role="status" className="paragraph">正在打开对话…</span>}><AssistantHome scope={scope} onOpen={openAi} courses={courses} assignments={scopedAssignments} modelName={NATIVE?(live.account?.modelKey?live.account.modelName:'配置模型'):cloud.online?cloudModelSummary():undefined} onConfigureModel={()=>setDialog('models')} onOpenModePacks={!NATIVE?()=>setDialog('modePacks'):undefined} onTime={seekAiReference} onPlayback={resumeAiVideo} notebook={ANDROID_FEATURES&&live.account?<Suspense fallback={<p role="status" className="paragraph">正在读取作业错题本…</p>}><HomeworkNotebook key={scope} scope={scope}/></Suspense>:undefined}/></Suspense>}
          {tab === 'profile' && (() => {
            const mcpEnabledCount = !NATIVE && cloud.online ? (cloud.health?.mcp_enabled_count ?? cloud.mcpServers.filter(s => s.enabled).length) : loadMcpServers(scope).filter(s => s.enabled).length;
            const connected=Boolean(live.account?.token);
            return <div className="motion-view" key="profile">
              <h1 className="sr-only">设置</h1>
<div className="profile-card" data-tour="settings-real-connect"><ProfileAvatar scope={scope}/><div><h2>{NATIVE&&live.name&&live.name!=='同学'?live.name:isRealMode&&realConnected?realUserLabel:'我的学习空间'}</h2><p>{connected?'上海交通大学':'本地独立账号'}</p><span className={`pill ${connected||(isRealMode&&realConnected)?'green':'gray'}`}>{NATIVE?(connected?'已连接':'仅本机'):isRealMode?(cloud.canvasStatus?.connected?'真实 Canvas':realConnected?'交大账号已连接':'待接入真实数据'):'内置示例空间'}</span></div><button className="text-button" onClick={e=>{captureCardOrigin(e.currentTarget);setDialog('login');}}>{NATIVE?(connected?'管理账号':'连接账号'):'模式与真实接入'}<ChevronRight size={13}/></button></div>
              {onWebView&&<button className="phone-web-view" type="button" onClick={onWebView}><Monitor size={18}/>切换到网页版<ChevronRight size={16}/></button>}
              <ThemePicker mode={appearance.mode} onChange={appearance.setMode}/><ProgressScenePicker scene={progressScene.scene} onChange={progressScene.setScene}/><ReplyReminderSetting key={scope} scope={scope}/>
              <p className="settings-section-label">学习与提醒</p>
              <div className="settings-group">
                {onEditSidebar&&<m.button className="yansi-jelly-btn" whileTap={JELLY_TAP} onClick={onEditSidebar}><span className="setting-icon green"><PanelLeft size={20}/></span><div><strong>编辑侧栏小组件</strong><small>选择要显示的快捷入口和工具</small></div><ChevronRight size={17}/></m.button>}
                <m.button className="yansi-jelly-btn" whileTap={JELLY_TAP} onClick={e=>{captureCardOrigin(e.currentTarget);setDialog('reminders');}}><span className="setting-icon amber"><BellRing size={20}/></span><div><strong>作业截止提醒</strong><small>{state.settings.enabled?'24 小时 / 2 小时 / 30 分钟前':'已关闭'}</small></div><ChevronRight size={17}/></m.button>
                <m.button className="yansi-jelly-btn" whileTap={JELLY_TAP} onClick={e=>{captureCardOrigin(e.currentTarget);setDialog('notifications');}}><span className="setting-icon blue"><Bell size={20}/></span><div><strong>提醒消息</strong><small>{unread?`${unread} 条未读消息`:'暂无未读消息'}</small></div><ChevronRight size={17}/></m.button>
              </div>
              {NATIVE&&<><p className="settings-section-label">记忆与用量</p><div className="settings-group">
                <m.button whileTap={JELLY_TAP} onClick={()=>setDialog('mobileMemory')}><span className="setting-icon amber"><BookOpen size={19}/></span><div><strong>记忆管理与对话用量</strong><small>本机记忆、对话统计与上下文占用</small></div><ChevronRight size={17}/></m.button>
              </div></>}
              <p className="settings-section-label">智能体与算力</p>
              <div className="settings-group">
                <m.button className="yansi-jelly-btn" whileTap={JELLY_TAP} onClick={e=>{captureCardOrigin(e.currentTarget);openAi(NATIVE?'砚思学习助手':'学习助手 · 示例课程');}}><span className="setting-icon purple"><Sparkles size={20}/></span><div><strong>砚思学习助手</strong><small>通用规划 · 课件问答 · 数值核验</small></div><ChevronRight size={17}/></m.button>
                {!NATIVE&&<m.button className="yansi-jelly-btn" whileTap={JELLY_TAP} onClick={e=>{captureCardOrigin(e.currentTarget);setDialog('dotMemory');}}><span className="setting-icon amber"><Clock3 size={20}/></span><div><strong>涵鹿记忆与巡检</strong><small>{cloud.online?`${cloud.dotStatus?.memories?.length??0} 条记忆 · ${cloud.dotStatus?.config?.watch_topics?.length??0} 项关注 · ${cloud.dotStatus?.config?.enabled!==false?`每 ${cloud.dotStatus?.config?.interval_minutes??30} 分钟巡检`:'巡检已暂停'}`:'管理涵鹿私人助理的记忆、关注主题与巡检频率'}</small></div><ChevronRight size={17}/></m.button>}
                <m.button className="yansi-jelly-btn" whileTap={JELLY_TAP} onClick={e=>{captureCardOrigin(e.currentTarget);setDialog('models');}}><span className="setting-icon green"><Settings2 size={20}/></span><div><strong>{NATIVE?'AI 服务配置':'AI 模型与 API Key'}</strong><small>{NATIVE?(live.account?.modelName?`当前模型：${live.account.modelName}`:'尚未配置模型 · 服务地址与云端沙箱'):cloud.online?`${cloudModelSummary()} · 自定义 API Key / 致远一号备选`:'支持 OpenAI · DeepSeek · 硅基流动，一键切换致远一号备选'}</small></div><ChevronRight size={17}/></m.button>
                {!NATIVE&&<m.button className="yansi-jelly-btn" whileTap={JELLY_TAP} onClick={e=>{captureCardOrigin(e.currentTarget);setDialog('modePacks');}}><span className="setting-icon purple"><Blocks size={20}/></span><div><strong>模式包与学科定制</strong><small>当前：{activeCloudPack()?.name||'标准通识模式'} · 支持自由拼装与口令分享</small></div><ChevronRight size={17}/></m.button>}
                <m.button className="yansi-jelly-btn" whileTap={JELLY_TAP} onClick={e=>{captureCardOrigin(e.currentTarget);setDialog('sandbox');}}><span className="setting-icon blue"><Cpu size={20}/></span><div><strong>{NATIVE?'Python 与本机沙箱':'云端隔离沙箱与工作区'}</strong><small>{NATIVE?'1 GB 工作区 · Python 扩展包 · SAF 挂载':'无网 Bubblewrap 隔离执行 · 256 MB 独立临时空间'}</small></div><ChevronRight size={17}/></m.button>
                <m.button className="yansi-jelly-btn" whileTap={JELLY_TAP} onClick={e=>{captureCardOrigin(e.currentTarget);setDialog('mcp');}}><span className="setting-icon green"><Plug size={20}/></span><div><strong>MCP 外部工具服务</strong><small>{mcpEnabledCount?`已启用 ${mcpEnabledCount} 个 MCP 服务`:'自定义 Streamable HTTP / SSE 外部工具'}</small></div><ChevronRight size={17}/></m.button>
              </div>
              {NATIVE&&<><p className="settings-section-label">文件与设备</p><div className="settings-group">
                {NATIVE?<m.button whileTap={JELLY_TAP} onClick={()=>setDialog('mobileStorage')}><span className="setting-icon green"><Download size={19}/></span><div><strong>下载文件夹与工作区</strong><small>保存位置 · 独立存储</small></div><ChevronRight size={16}/></m.button>:<button onClick={()=>setDialog('mobileStorage')}><span className="setting-icon green"><Download size={19}/></span><div><strong>下载文件夹与工作区</strong><small>保存位置 · 独立存储</small></div><ChevronRight size={16}/></button>}
                {NATIVE?<m.button whileTap={JELLY_TAP} onClick={()=>setDialog('transfer')}><span className="setting-icon blue"><ArrowRight size={19}/></span><div><strong>设备间传输</strong><small>局域网扫码发送或接收</small></div><ChevronRight size={16}/></m.button>:<button onClick={()=>setDialog('transfer')}><span className="setting-icon blue"><ArrowRight size={19}/></span><div><strong>设备间传输</strong><small>局域网扫码发送或接收</small></div><ChevronRight size={16}/></button>}</div></>}
              <p className="settings-section-label">数据与关于</p>
              <div className="settings-group">
                {!NATIVE&&<m.button className="yansi-jelly-btn" whileTap={JELLY_TAP} onClick={()=>{hapticSoft();window.dispatchEvent(new CustomEvent('yansi-open-onboarding'));}}><span className="setting-icon amber"><BookOpen size={20}/></span><div><strong>新手使用引导</strong><small>全流程聚光灯带看 · 体验对话、伴学、错题与录播 Agent</small></div><ChevronRight size={17}/></m.button>}
                <m.button className="yansi-jelly-btn" whileTap={JELLY_TAP} onClick={()=>{if(NATIVE){void Promise.all([runtime.native('clearCache'),clearDocumentEvidence(scope)]).then(()=>notify('临时文件与资料缓存已清理，下载文件和对话仍保留')).catch(e=>notify(`清理未完成：${String(e)}`));}else{setState(initialState());notify('已恢复初始示例数据');}}}><span className="setting-icon gray"><RefreshCw size={20}/></span><div><strong>{NATIVE?'清理临时缓存':'重置演示数据'}</strong><small>{NATIVE?'保留课程下载与账号配置':'恢复作业、提醒与下载初始状态'}</small></div><ChevronRight size={17}/></m.button>
                <m.button className="yansi-jelly-btn" whileTap={JELLY_TAP} onClick={e=>{captureCardOrigin(e.currentTarget);setDialog('about');}}><span className="setting-icon gray"><CircleHelp size={20}/></span><div><strong>关于 砚思</strong><small>{NATIVE?`YanSi · Android v${APP_VERSION}`:`交互预览 · v${APP_VERSION}`}</small></div><ChevronRight size={17}/></m.button>
              </div>

              <div className="privacy-note"><ShieldCheck size={21}/><p>{NATIVE?'账号凭据加密保存在本机':isRealMode?(cloud.canvasStatus?.connected?'真实课程已接入':realConnected?'交大账号已连接':'真实课程待接入'):'当前使用示例数据'}<br/><small>{NATIVE?'Token、登录凭据与模型 Key 使用加密存储。':isRealMode?'课程与录播连接状态可在「模式与真实接入」查看。':'可在「模式与真实接入」连接课程与录播。'}</small></p></div>
            </div>;
          })()}
        </m.main></LayoutGroup>
        {((NATIVE&&live.error)||!storageOk)&&<div className="bottom-error-bar" role="alert"><span className="bottom-error-dot" aria-hidden="true"/><span className="bottom-error-text" title={(NATIVE&&live.error)||'浏览器无法保存数据，本次体验仅保留在当前页面。'}>{(NATIVE&&live.error)||'浏览器无法保存数据，本次体验仅保留在当前页面。'}</span>{NATIVE&&live.error&&( /401|登录未通过|Token|令牌|未授权/i.test(live.error) ? <button className="text-button" onClick={()=>setDialog('login')}>检查账号</button> : <button className="text-button" onClick={()=>void live.refresh(true)}>重试</button> )}</div>}
        {!workspacePad&&!hideNav&&<LayoutGroup id={`mobile-float-nav-${pane||'main'}`}><nav className={NATIVE?"bottom-nav mobile-float-nav":"bottom-nav"} aria-label="主导航">{navItems.map(n=>(
          <m.button key={n.id} type="button" data-tour={`nav-${n.id}`} aria-current={(mainTab(tab)===n.id)?'page':undefined}
            className={(mainTab(tab)===n.id)?'selected':''} onClick={()=>{if(tab!==n.id)hapticSoft();navigate(n.id)}} whileTap={JELLY_TAP} transition={NAV_JELLY_SPRING}>
            {(mainTab(tab)===n.id)&&<m.b className="phone-nav-thumb" aria-hidden="true" layoutId="mobile-float-nav-active" transition={NAV_JELLY_SPRING}/>}
            <m.span initial={false} animate={{y:(mainTab(tab)===n.id)?-1:0,scale:(mainTab(tab)===n.id)?1.08:1}} transition={NAV_JELLY_SPRING}>
              {NATIVE&&n.id==='courses'?<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><path className="book-left" d="M12 6Q8 3 2 4V19Q8 18 12 21Z"/><path className="book-right" d="M12 6Q16 3 22 4V19Q16 18 12 21Z"/></svg>:NATIVE&&n.id==='downloads'?<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path className="download-stem" d="M12 3V15M7 10L12 15 17 10"/><path d="M3 16V20H21V16"/></svg>:<n.icon size={20} strokeWidth={(mainTab(tab)===n.id)?2:1.7}/>}
              {n.id==='downloads'&&state.downloads.some(d=>d.status==='running')&&<i/>}
            </m.span>
            <strong>{n.name}</strong>
          </m.button>
        ))}{workspaceToggle&&<div className="nav-layout-toggle">{workspaceToggle}</div>}</nav></LayoutGroup>}
        <div className="home-indicator"><span/></div>
      </div>
    </div>

    <PresenceCompat>
    {toast && (NATIVE
      ? <m.div key="app-toast" initial={import.meta.env.VITEST?false:{opacity:0}} animate={{opacity:1}} exit={import.meta.env.VITEST?undefined:{opacity:0}} transition={{duration:0.18,ease:GENTLE_EASE}} className={`toast ${/失败|错误|未完成|无法|超时|异常|不存在|拒绝|不能/.test(toast)?'is-error':''}`} role="status"><CheckCircle2 size={17}/><span>{toast}</span><button onClick={()=>setToast('')} aria-label="关闭提示"><X size={15}/></button></m.div>
      : <m.div key="app-toast" initial={{ opacity: 0, y: 12, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8, scale: 0.97 }} transition={SOFT_SPRING} className={`toast ${/失败|错误|未完成|无法|超时|异常|不存在|拒绝|不能/.test(toast)?'is-error':''}`} role="status"><CheckCircle2 size={17}/><span>{toast}</span>{undo&&<button className="undo-button" onClick={()=>{undo.run();setUndo(null);}}><Undo2 size={14}/>撤销</button>}<button onClick={()=>{setToast('');setUndo(null);}} aria-label="关闭提示"><X size={15}/></button></m.div>)}
    </PresenceCompat>
    {NATIVE&&<PresenceCompat initial={false}>
      {undo&&<m.div key="app-undo-capsule" initial={import.meta.env.VITEST?false:{opacity:0}} animate={{opacity:1}} exit={import.meta.env.VITEST?undefined:{opacity:0}} transition={{duration:0.2,ease:GENTLE_EASE}} className={`native-undo-capsule ${toast?'has-toast':''}`} role="status"><button type="button" className="undo-button" onClick={()=>{undo.run();setUndo(null);}}><Undo2 size={14}/>撤销刚才的操作</button><button type="button" className="undo-dismiss" aria-label="关闭撤销提示" onClick={()=>setUndo(null)}><X size={13}/></button></m.div>}
    </PresenceCompat>}

    <ModalPresence>
    {NATIVE&&assignment&&selectedCourse&&<Modal key="native-assignment-detail" wide title="作业详情" subtitle={selectedCourse.name} onClose={()=>{if(!submitting)setDetail(null);}}><NativeAssignmentPanel onPreview={file=>{setAssignmentReturn(assignment.id);setDetail(null);setCourseId(assignment.courseId);setCourseSection('files');setReading({courseId:assignment.courseId,file});navigate('courses')}} assignment={assignment} live={live} notify={notify} onDone={()=>setDetail(null)} onBusy={setSubmitting}/></Modal>}
    </ModalPresence>
    {!NATIVE && isRealMode && assignment && selectedCourse && <Modal wide title="作业详情" subtitle={selectedCourse.name} onClose={()=>setDetail(null)}>
      <div className="assignment-detail-heading">
        <span className={`pill ${statusOf(assignment,now).tone}`}>{statusOf(assignment,now).text}</span>
        <h2>{assignment.title}</h2><div><CalendarDays size={14}/>{formatDate(assignment.dueAt)}</div>
        {assignment.submittedAt&&<p>提交于 {formatDate(assignment.submittedAt)}</p>}
        {assignmentCheck?.id===assignment.id&&assignmentCheck.pending&&<p role="status">正在向 Canvas 核对提交状态…</p>}
        {assignmentCheck?.id===assignment.id&&assignmentCheck.error&&<p role="status">{assignmentCheck.error}。上方显示最近同步的状态。</p>}
      </div>
      <div className="detail-section"><h3>作业要求</h3><p>{assignment.description}</p></div>
      <a className="button secondary full" target="_blank" rel="noopener noreferrer" href={`${cloud.canvasStatus?.base_url||'https://oc.sjtu.edu.cn'}/courses/${encodeURIComponent(assignment.courseId)}/assignments/${encodeURIComponent(assignment.id)}`}>前往 Canvas 作业页<ExternalLink size={15}/></a>
    </Modal>}
    {!NATIVE && !isRealMode && assignment && selectedCourse && <Modal wide title={submitResult?'演示提交完成':'作业详情'} subtitle={selectedCourse.name} onClose={()=>{if(!submitting)setDetail(null);}}>
      {submitResult?<div className="submission-success"><SubmissionCelebration show={celebration} onFinished={()=>setCelebration(false)}/><span><Check size={34}/></span><h2>这项待办，完成了。</h2><p>示例提交状态已更新，总览和提醒也已同步。<br/>没有向真实 Canvas 上传任何内容。</p><div className="receipt"><span>提交状态<strong>{assignment.submission==='late'?'演示迟交':'演示已提交'}</strong></span><span>提交时间<strong>{formatDate(assignment.submittedAt!)}</strong></span>{assignment.attachments?.map(n=><span key={n}><FileText size={14}/>{n}</span>)}</div><button className="button primary full" onClick={()=>{setDetail(null);navigate('dashboard');setFilter('submitted');}}>查看控制面板<ArrowRight size={16}/></button></div>:<>
        <div className="assignment-detail-heading"><span className={`pill ${statusOf(assignment,now).tone}`}>{statusOf(assignment,now).text}</span><h2>{assignment.title}</h2><div><CalendarDays size={14}/>{formatDate(assignment.dueAt)} 截止</div><p className={assignment.deadlineUncertain?'warning':assignment.dueAt>0&&assignment.dueAt<1e15&&assignment.dueAt<=now?'danger':'warning'}>{assignment.deadlineUncertain?`截止日期待核对${assignment.deadlineNote?` · ${assignment.deadlineNote}`:''}`:assignment.submission==='unsubmitted'?countdown(assignment.dueAt,now):`提交于 ${formatDate(assignment.submittedAt!)}`}</p></div>
        <div className="detail-section"><h3>作业要求</h3><p>{assignment.description}</p></div>
        {(()=>{const r={assignmentId:assignment.id,courseId:assignment.courseId};const original=relatedOriginal(assignment.id);return <div className="demo-lesson-actions">
          {original&&<button type="button" className="text-button" disabled={submitting} onClick={()=>openLesson(original)}><Play size={15}/>真人课堂 · {original.lectureTitle}</button>}
          <button type="button" className="text-button" disabled={submitting} onClick={()=>readLesson(r)}><BookOpen size={15}/>随堂讲义</button>
          {selectedCourse.files.filter(f=>lessonFiles[r.assignmentId]?.includes(f.id)).map(f=><button key={f.id} className="text-button" disabled={submitting} onClick={()=>readLesson(r,f.id)}><FileText size={15}/>{f.name}</button>)}
        </div>})()}
        {assignment.submission!=='unsubmitted'?<div className="detail-section"><h3>已提交附件</h3>{assignment.attachments?.map(n=><div className="attachment-row" key={n}><FileText size={18}/><span>{n}</span><CheckCircle2 size={17} className="success"/></div>)}<div className="notice"><CheckCircle2 size={16}/>已提交作业不会再产生截止提醒。</div></div>:<>
          <div className="detail-section"><h3>提交附件 <span className="subtle">{files.length} 个</span></h3><input ref={uploadInput} data-testid="attachment-input" type="file" multiple style={{display:'none'}} onChange={e=>{const next=Array.from(e.target.files||[]);if(next.some(f=>f.size>50*1024*1024)){notify('演示附件限每个 50 MB 以内');return;}setFiles(current=>[...current,...next].filter((f,i,all)=>all.findIndex(a=>a.name===f.name&&a.size===f.size)===i));setConfirmSubmit(false);e.target.value='';}}/><button className="upload-zone" onClick={()=>uploadInput.current?.click()} disabled={submitting}><UploadCloud size={27}/><strong>选择作业附件</strong><span>支持多个文件 · 仅在本机演示，不上传</span></button>{files.map((f,i)=><div className="attachment-row" key={`${f.name}-${i}`}><FileText size={18}/><span>{f.name}<small>{f.size===0?'空文件':`${Math.max(1,Math.round(f.size/1024))} KB`}</small></span><IconButton label={`移除 ${f.name}`} onClick={()=>{if(!submitting){setFiles(files.filter((_,j)=>j!==i));setConfirmSubmit(false);}}}><X size={16}/></IconButton></div>)}</div>
          {confirmSubmit&&<div className="notice amber"><ShieldCheck size={18}/><p>确认演示提交给「{selectedCourse.name}」的「{assignment.title}」，共 {files.length} 个附件。此操作只更新本机示例状态。</p></div>}
          <button className="button primary full" disabled={!files.length||submitting} onClick={()=>confirmSubmit?submit():setConfirmSubmit(true)}>{submitting?<><LoaderCircle size={17} className="spin"/>正在演示提交…</>:confirmSubmit?<><Check size={17}/>确认演示提交</>:<><CloudUpload size={17}/>检查并提交</>}</button><p className="form-caption">{webTabletMode?'演示提交后可在「设置」中重置数据。':'演示提交后可在“我的”中重置数据。'}</p>
        </>}
      </>}
    </Modal>}

    <ModalPresence>
    {dialog==='reminders'&&<Modal title="作业截止提醒" subtitle="只提醒尚未提交的作业" onClose={()=>setDialog(null)}>
      <div className="reminder-hero"><BellRing size={25}/><div><h3>让截止日期有个提前量</h3><p>已提交的作业，自动停止后续提醒。</p></div></div>
      <label className="toggle-row"><span><strong>开启作业提醒</strong><small>在应用内生成截止与逾期提醒</small></span><input type="checkbox" checked={state.settings.enabled} onChange={e=>setState(s=>({...s,settings:{...s.settings,enabled:e.target.checked}}))}/><i className="toggle"/></label>
      <div className="detail-section"><h3>截止前提醒</h3><div className="reminder-options">{[{value:24*HOUR,label:'24 小时前'},{value:2*HOUR,label:'2 小时前'},{value:HOUR/2,label:'30 分钟前'}].map(o=><button key={o.value} disabled={!state.settings.enabled} aria-pressed={state.settings.offsets.includes(o.value)} className={state.settings.offsets.includes(o.value)?'selected':''} onClick={()=>setState(s=>({...s,settings:{...s.settings,offsets:s.settings.offsets.includes(o.value)?s.settings.offsets.filter(v=>v!==o.value):[...s.settings.offsets,o.value]}}))}>{state.settings.offsets.includes(o.value)&&<Check size={13}/>} {o.label}</button>)}</div></div>
      <label className="toggle-row"><span><strong>逾期未提交提醒</strong><small>截止后提醒一次，不重复打扰</small></span><input type="checkbox" disabled={!state.settings.enabled} checked={state.settings.overdue} onChange={e=>setState(s=>({...s,settings:{...s.settings,overdue:e.target.checked}}))}/><i className="toggle"/></label>
      <div className="notice"><CircleHelp size={17}/><p>{NATIVE?'前台每分钟刷新；后台定期核对提交状态，并根据最近同步安排提醒。系统省电策略可能推迟通知。':'Demo 在页面打开时检查提醒；可开启浏览器通知并预览效果。关闭页面后的后台提醒将在正式 APK 中实现。'}</p></div>
      {NATIVE&&<div className="detail-section notification-status-box" aria-label="系统通知状态"><small>{notificationPermissionText(osNotifications,'deadline')}</small><p className="notification-status-line" role="status">{deadlineScheduleText(osNotifications)}</p><small>点击系统提醒可打开对应作业详情。</small></div>}
       <div className="button-row"><button className="button secondary" onClick={requestNotifications}><Bell size={16}/>{NATIVE?'系统通知权限':'浏览器通知'}</button><button className="button primary" onClick={demonstrateReminder}><BellRing size={16}/>预览提醒</button></div>
    </Modal>}
    {NATIVE&&dialog==='notifications'&&<Modal key="notifications" title={notificationView==='settings'?'作业截止提醒':'提醒消息'} subtitle={notificationView==='settings'?'只提醒尚未提交的作业':`${unread} 条未读 · 作业截止提醒`} onBack={notificationView==='settings'?()=>setNotificationView('inbox'):undefined} backLabel="返回提醒消息" onClose={()=>setDialog(null)}>
      <AnimatePresence initial={false} mode="wait">
        {notificationView==='settings'
          ? <m.div key="notification-settings" initial={import.meta.env.VITEST?false:{opacity:0,x:16}} animate={{opacity:1,x:0}} exit={{opacity:0,x:16}} transition={{duration:0.18,ease:GENTLE_EASE}}>{renderReminderSettingsContent()}</m.div>
          : <m.div key="notification-inbox" initial={import.meta.env.VITEST?false:{opacity:0,x:-14}} animate={{opacity:1,x:0}} exit={{opacity:0,x:-14}} transition={{duration:0.18,ease:GENTLE_EASE}}>
              <div className="section-heading"><span className="subtle">截止与提交动态</span><button className="text-button" onClick={()=>setState(s=>({...s,reminders:s.reminders.map(r=>({...r,read:true}))}))}><CheckCheck size={14}/>全部已读</button></div>
              <TermFilter courses={allCourses} value={prefs.term} onChange={setTerm}/>{visibleReminders.length?visibleReminders.map(r=><button key={r.id} className={`reminder-message ${r.read?'read':''}`} onClick={()=>{setState(s=>({...s,reminders:s.reminders.map(n=>n.id===r.id?{...n,read:true}:n)}));setDialog(null);openAssignment(r.assignmentId);}}><span className="message-icon"><BellRing size={18}/></span><div><strong>{r.title}{!r.read&&<i/>}</strong><p>{r.body}</p><small>{formatDate(r.createdAt)} · 最近同步状态</small></div><ChevronRight size={15}/></button>):<Empty icon={<Bell size={30}/>} title="没有提醒消息" text="开启作业提醒后，会在临近截止时显示在这里。"/>}<button className="button secondary full" onClick={()=>setNotificationView('settings')}><Settings2 size={15}/>管理提醒</button>
            </m.div>}
      </AnimatePresence>
    </Modal>}
    {!NATIVE&&dialog==='notifications'&&<Modal key="web-notifications" title="提醒消息" subtitle={`${unread} 条未读 · 仅包含演示作业`} onClose={()=>setDialog(null)}>
      <div className="section-heading"><span className="subtle">截止与提交动态</span><button className="text-button" onClick={()=>setState(s=>({...s,reminders:s.reminders.map(r=>({...r,read:true}))}))}><CheckCheck size={14}/>全部已读</button></div>
      <TermFilter courses={allCourses} value={prefs.term} onChange={setTerm}/>{visibleReminders.length?visibleReminders.map(r=><button key={r.id} className={`reminder-message ${r.read?'read':''}`} onClick={()=>{setState(s=>({...s,reminders:s.reminders.map(n=>n.id===r.id?{...n,read:true}:n)}));setDialog(null);openAssignment(r.assignmentId);}}><span className="message-icon"><BellRing size={18}/></span><div><strong>{r.title}{!r.read&&<i/>}</strong><p>{r.body}</p><small>{formatDate(r.createdAt)} · 示例数据</small></div><ChevronRight size={15}/></button>):<Empty icon={<Bell size={30}/>} title="没有提醒消息" text="开启作业提醒后，会在临近截止时显示在这里。"/>}<button className="button secondary full" onClick={()=>setDialog('reminders')}><Settings2 size={15}/>管理提醒</button>
    </Modal>}
    </ModalPresence>
    <CompletionSummary scope={scope+':'+prefs.term} assignments={scopedAssignments}/>
    <ModalPresence>
    {dialog==='search'&&<Modal key="search" title="搜索" className="study-search-overlay" onClose={()=>setDialog(null)}><label className="search-field"><Search size={18}/><input autoFocus placeholder="课程、作业、课件、字幕或笔记" aria-label="全局搜索" value={query} onChange={e=>setQuery(e.target.value)}/></label><div className="study-search-body"><div className="search-results"><p className="search-category">课程与作业</p>{courses.filter(c=>`${c.name}${c.code}`.toLowerCase().includes(query.toLowerCase())).slice(0,query.trim()?24:6).map(c=><button key={c.id} onClick={()=>{navigate('courses');setCourseId(c.id);setCourseSection('files');setDialog(null);}}><Glyph course={c} size={19}/><span><strong>{c.name}</strong><small>课程 · {c.code}</small></span><ChevronRight size={15}/></button>)}{assignments.filter(a=>a.title.toLowerCase().includes(query.toLowerCase())).slice(0,query.trim()?24:6).map(a=><button key={a.id} onClick={()=>{setDialog(null);openAssignment(a.id);}}><FileText size={20}/><span><strong>{a.title}</strong><small>作业 · {formatDate(a.dueAt)} 截止</small></span><ChevronRight size={15}/></button>)}
      {!NATIVE&&!isRealMode&&query.trim()&&matchingLessons(query,scopedIds).map(({recording:r,at,excerpt})=><button key={r.id} onClick={()=>openLesson(r,at)}><Play size={16}/><span><strong>{r.lectureTitle} · {recordingClock(at)}</strong><small>{excerpt}</small></span></button>)}
      </div><Suspense fallback={NATIVE?<div className="skeleton-block" role="status" aria-label="正在读取本地资料库…" style={{minHeight:120}}/>:<p className="paragraph">正在读取本地资料库…</p>}><StudySearch scope={scope} courses={courses} query={query} defaultCourseId={activeCourse?.id} loadFiles={live.files} onOpen={openStudyHit} onAskCourse={ANDROID_FEATURES?openCourseRag:undefined}/></Suspense></div></Modal>}
    {NATIVE&&dialog==='login'&&<Modal key="login" wide title="连接交大本部" subtitle="账号与本机身份验证" onClose={()=>setDialog(null)}><AccountPanel live={live} notify={notify} onDone={()=>setDialog(null)}/></Modal>}
    {NATIVE&&dialog==='mobileStorage'&&<Modal key="mobileStorage" wide={storageSubView==='sandbox'} title={storageSubView==='sandbox'?'Python 与本机沙箱':'下载文件夹与工作区'} subtitle={storageSubView==='sandbox'?'1 GB 独立空间 · 按需安装扩展包':undefined} onBack={storageSubView==='sandbox'?()=>setStorageSubView('root'):undefined} backLabel="返回下载与工作区" onClose={()=>setDialog(null)}>
      <AnimatePresence initial={false} mode="wait">
        {storageSubView==='sandbox'
          ? <m.div key="storage-sandbox" initial={import.meta.env.VITEST?false:{opacity:0,x:16}} animate={{opacity:1,x:0}} exit={{opacity:0,x:16}} transition={{duration:0.18,ease:GENTLE_EASE}}><Suspense fallback={<div className="skeleton-block" role="status" aria-label="正在加载沙箱…" style={{minHeight:280}}/>}><LocalSandboxPanel scope={scope} notify={notify}/></Suspense></m.div>
          : <m.div key="storage-root" initial={import.meta.env.VITEST?false:{opacity:0,x:-14}} animate={{opacity:1,x:0}} exit={{opacity:0,x:-14}} transition={{duration:0.18,ease:GENTLE_EASE}}><DownloadFolderCard/><Storage scope={scope} open={()=>setStorageSubView('sandbox')}/></m.div>}
      </AnimatePresence>
    </Modal>}
    {NATIVE&&dialog==='transfer'&&<Modal key="transfer" title="设备间传输" onClose={()=>setDialog(null)}><Transfer scope={scope}/></Modal>}
    {NATIVE&&dialog==='models'&&<Modal key="models" wide title="AI 服务配置" onClose={()=>setDialog(null)}><ModelPanel live={live} notify={notify} onDone={()=>setDialog(null)}/></Modal>}
    {dialog==='sandbox'&&<Modal key="sandbox" wide title={NATIVE?'Python 与本机沙箱':'云端隔离沙箱与工作区'} subtitle={NATIVE?'1 GB 独立空间 · 按需安装扩展包':'无网 Bubblewrap 隔离执行 · 256 MB 独立临时空间'} onClose={()=>setDialog(null)}><Suspense fallback={NATIVE?<div className="skeleton-block" role="status" aria-label="正在加载沙箱设置…" style={{minHeight:280}}/>:<span role="status">正在加载设置…</span>}>{NATIVE?<LocalSandboxPanel scope={scope} notify={notify}/>:<CloudSandboxPanel notify={notify}/>}</Suspense></Modal>}
    {dialog==='mcp'&&<Modal key="mcp" wide title="MCP 外部工具服务" subtitle={!NATIVE&&cloud.online?'内置科研/源码预设 · 支持自定义 Streamable HTTP / SSE MCP 经后端安全代理':'连接自定义 HTTPS / 本机回环 MCP 服务器'} onClose={()=>setDialog(null)}><Suspense fallback={NATIVE?<div className="skeleton-block" role="status" aria-label="正在加载工具服务…" style={{minHeight:240}}/>:<span role="status">正在加载设置…</span>}>{!NATIVE&&cloud.online?<CloudMcpPanel compact onNotify={notify}/>:<McpServersPanel scope={scope} notify={notify}/>}</Suspense></Modal>}
    {NATIVE&&dialog==='mobileMemory'&&<Modal key="mobileMemory" title="记忆与用量" onClose={()=>setDialog(null)}><MobileMemory scope={scope}/></Modal>}
    {NATIVE&&dialog==='about'&&<Modal key="native-about" title="砚思" subtitle={`YanSi · Android ${APP_VERSION}`} onClose={()=>setDialog(null)}><div className="about-logo"><BrandIcon/></div><p className="paragraph">通用智能体内核与上海交通大学学生伴学空间：支持交前作业体检、录播极速抢救与交互原理实验、长程自适应备考规划与本机数值核验，并可按需挂载云端算力沙箱。</p><div className="notice">使用同签名新版 APK 覆盖安装即可保留全部本机账号、下载资料与对话记录。</div><button className="button secondary full" onClick={()=>{void live.logout().then(()=>{setDialog(null);notify('已退出账号并取消未完成任务');}).catch(e=>notify(String(e)));}}>退出当前账号</button></Modal>}
    {itemActions&&<Modal key="itemActions" title={itemActions.kind==='course'?'管理课程':'管理作业'} subtitle={itemActions.kind==='course'?courseById(itemActions.id).name:sourceAssignments.find(a=>a.id===itemActions.id)?.title} onClose={()=>setItemActions(null)}><div className="action-sheet"><p>操作保存在当前账号的手机中，随同步保留。</p>{itemActions.kind==='course'&&<button className="button secondary full" onClick={()=>togglePin(itemActions.id)}><Pin size={17}/>{prefs.pinnedCourses.includes(itemActions.id)?'取消课程置顶':'置顶这门课程'}</button>}{itemActions.kind==='assignment'&&!prefs.ignoredAssignments.includes(itemActions.id)&&!prefs.hiddenAssignments.includes(itemActions.id)&&<button className="button secondary full" onClick={()=>changeItem('assignment',itemActions.id,'ignore')}><Bell size={17}/>忽略这项作业 · 停止提醒</button>}{(itemActions.kind==='course'?prefs.hiddenCourses.includes(itemActions.id):prefs.ignoredAssignments.includes(itemActions.id)||prefs.hiddenAssignments.includes(itemActions.id))&&<button className="button primary full" onClick={()=>changeItem(itemActions.kind,itemActions.id,'restore')}><RefreshCw size={17}/>恢复显示与提醒</button>}<button className="button secondary full danger" onClick={()=>changeItem(itemActions.kind,itemActions.id,'hide')}><Trash2 size={17}/>从本机列表移除</button><div className="notice">不会删除 Canvas 上的课程、作业或提交记录。移除的课程与作业停止提醒，可在“已移除”中恢复。</div></div></Modal>}
    </ModalPresence>
    <ModalPresence>
    {!NATIVE&&dialog==='mobileStorage'&&<Modal key="web-mobileStorage" title="下载文件夹与工作区" onClose={()=>setDialog(null)}><DownloadFolderCard/><Storage scope={scope} open={()=>setDialog('sandbox')}/></Modal>}
    </ModalPresence>
    {!NATIVE&&<RealDataConnectModal open={dialog==='login'} onClose={()=>setDialog(null)} notify={notify}/>}
    {!NATIVE&&<ZhiyuanConfigModal open={dialog==='models'} onClose={()=>setDialog(null)}/>}
    {!NATIVE&&<ModeStudioModal open={dialog==='modePacks'} onClose={()=>setDialog(null)}/>}
    {!NATIVE&&dialog==='dotMemory'&&<Modal wide title="涵鹿记忆与巡检" subtitle="所有涵鹿记忆自动接入统一 RAG，供涵鹿与砚思共同检索复用" onClose={()=>setDialog(null)}><Suspense fallback={<span role="status">正在加载设置…</span>}><DotMemorySettingsModal/></Suspense></Modal>}
    {!NATIVE&&dialog==='about'&&<Modal title="砚思" subtitle={`YanSi · Android ${APP_VERSION}`} onClose={()=>setDialog(null)}><div className="about-logo"><BrandIcon/></div><p className="paragraph">面向交大同学的通用智能体与课程伴学空间。支持交前作业体检、录播精定位与交互原理实验、数值计算核验、截止提醒与双栏工作区。</p><div className="notice">课程、日期、提交和播放画面均为示例。真实账号、安卓后台下载与系统提醒将在设备端运行。</div><button className="button secondary full" onClick={()=>exportText('砚思_演示反馈.txt','砚思 (YanSi) · Demo 反馈\n\n1. 作业总览与简报：\n2. 通用智能体与作业体检：\n3. 录播抢救与交互原理实验：\n4. 长程备考与错题复习：\n5. 希望调整的地方：\n')}>导出反馈模板<ArrowDownToLine size={15}/></button></Modal>}
    <PresenceCompat initial={false}>
      {NATIVE&&!hideNav&&tab!=='assistant'&&!aiOpen&&(chatProgress.busy||chatProgress.completed)&&<m.button key="native-chat-progress" type="button" initial={{opacity:0,y:10}} animate={{opacity:1,y:0}} exit={{opacity:0,y:8}} transition={{duration:0.18,ease:GENTLE_EASE}} className={`chat-progress-pill ${chatProgress.busy?'is-busy':'is-done'}`} onClick={()=>{const job=latestChat(scope);if(job){setAiPayload({...job.row.payload,args:{...job.row.payload.args,conversationId:job.row.id}});setAiContext(job.row.title)}setAiVisited(true);setAiOpen(true)}}>{chatProgress.busy?<><span className="chat-progress-pulse" aria-hidden="true"/>正在回答</>:<><Sparkles size={12}/>已回复</>}</m.button>}
    </PresenceCompat>
    {!NATIVE&&!hideNav&&tab!=='assistant'&&!aiOpen&&!chatProgress.busy&&chatProgress.completed&&<button className="chat-progress-pill" onClick={()=>{const job=latestChat(scope);if(job){setAiPayload({...job.row.payload,args:{...job.row.payload.args,conversationId:job.row.id}});setAiContext(job.row.title)}setAiVisited(true);setAiOpen(true)}}>{chatProgress.busy?<LoaderCircle size={12} className="spin"/>:<Sparkles size={12}/>} {chatProgress.busy?'回答中':'已回复'}</button>}
    {aiVisited&&<Suspense fallback={<span role="status" className="paragraph">正在打开对话…</span>}><AiChat onPlayback={NATIVE?resumeAiVideo:undefined} recordingWorkspace={!!activeRecordingAssistant} getTurnContext={activeRecordingAssistant?.getTurnContext} onSaveRecordingAnswer={activeRecordingAssistant?.onSaveRecordingAnswer} context={aiContext} payload={aiPayload} courses={courses} storageScope={scope} docked={aiDocked} open={aiOpen} onClose={()=>setAiOpen(false)} onOpenInMain={convId=>{setAiOpen(false);navigate('assistant');if(convId)requestOpenConversation(convId);}} modelName={NATIVE?(live.account?.modelKey?live.account.modelName:'配置模型'):cloud.online?cloudModelSummary():undefined} onOpenModePacks={!NATIVE?()=>setDialog('modePacks'):undefined} onTime={seekDockReference} onConfigure={()=>{setAiOpen(false);setDialog('models');}}/></Suspense>}
  </div>;
}
