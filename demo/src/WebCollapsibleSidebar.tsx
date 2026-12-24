import {createPortal} from 'react-dom';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { LayoutGroup } from 'motion/react';
import * as m from 'motion/react-m';
import {
  ArrowLeftRight,
  Columns2,
  CircleCheck,
  ListTodo,
  LoaderCircle,
  MessageSquareText,
  PanelLeft,
  PanelLeftClose,
  PanelLeftOpen,
  Smartphone,
  RefreshCw,
  Search,
  Sparkles,
} from 'lucide-react';
import { BrandIcon } from './BrandIcon';
import { AsyncActivityStrip, FocusIncenseWidget, NextDeadlineWidget, readStoredFocusTimer, UsageQuotaWidget, type SidebarDeadlineInfo } from './SidebarWidgets';
import { WIDGETS,defaultSidebarWidgets, sidebarCardId, type SidebarCardId, type SidebarWidgetId } from './SidebarWidgetSettings';
import { listConversations } from './chatHistory';
import { replyCardState, subscribeChat } from './chatSession';
import { ThemeInkToggle } from './ThemeInkToggle';
import { GENTLE_EASE, JELLY_SPRING, JELLY_TAP } from './motionPresets';
import type { ThemeMode } from './Theme';
import type { Tab } from './pageMemory';
import type { WorkspaceSide, WorkspaceState } from './workspace';
import { emitDotReact, runDotPatrol, useCloudStore } from './cloud/cloudStore';
import { hapticSoft, hapticTap } from './haptics';
import './webSidebar.css';

export interface WebNavItem {
  id: Tab;
  label: string;
  hint: string;
  renderIcon: (active: boolean) => ReactNode;
  badgeDot?: boolean;
}

const SIDEBAR_STORAGE_KEY = 'yansi-web-sidebar-expanded-v1';

function loadInitialExpanded(): boolean {
  try {
    const saved = localStorage.getItem(SIDEBAR_STORAGE_KEY);
    if (saved === '1') return true;
    if (saved === '0') return false;
  } catch {
    // ignore storage errors
  }
  return typeof window !== 'undefined' ? window.innerWidth >= 1080 : true;
}

/** Collapsible desktop web navigation sidebar with pure horizontal icon-slot glide. */
export function WebCollapsibleSidebar({
  items,
  layout,
  split,
  canSplit,
  resolvedTheme,
  viewportWidth,
  scope = 'demo',
  nextDeadline = null,
  onSelectTab,
  onToggleSplit,
  onPhoneView,
  onFocusSide,
  onSwapPanes,
  onOpenSearch,
  onThemeChange,
  onOpenDeadline,
  onOpenAsyncTask,
  onOpenConversation,
  onOpenApiConfig,
  widgets = defaultSidebarWidgets,
  onOpenTodos,
  onMoveWidget,onUpdateWidgets,onEditWidgets,
}: {
  items: WebNavItem[];
  layout: WorkspaceState;
  split: boolean;
  canSplit: boolean;
  resolvedTheme: 'light' | 'dark';
  viewportWidth?: number;
  scope?: string;
  nextDeadline?: SidebarDeadlineInfo | null;
  onSelectTab: (tab: Tab) => void;
  onToggleSplit: () => void;
  onPhoneView?: () => void;
  onFocusSide: (side: WorkspaceSide) => void;
  onSwapPanes: () => void;
  onOpenSearch: () => void;
  onThemeChange: (next: ThemeMode) => void;
  onOpenDeadline?: (id: string) => void;
  onOpenAsyncTask?: (taskId?: string) => void;
  onOpenConversation?: (conversationId: string) => void;
  onOpenApiConfig?: () => void;
  widgets?: SidebarWidgetId[];
  onOpenTodos?: () => void;
  onUpdateWidgets?:(ids:SidebarWidgetId[])=>void;
  onEditWidgets?:()=>void;
  onMoveWidget?: (from: SidebarCardId, to: SidebarCardId) => void;
}) {
  const cloud = useCloudStore();
  const [expanded, setExpanded] = useState<boolean>(loadInitialExpanded);
  const [patrolling, setPatrolling] = useState(false);
  const workingReplyId = useSyncExternalStore(subscribeChat, () => {
    const reply = replyCardState(scope);
    return reply.status === 'running' ? reply.id : undefined;
  });
  const replyStatus = useSyncExternalStore(subscribeChat, () => replyCardState(scope).status);
  const replyUnread = useSyncExternalStore(subscribeChat, () => Boolean(replyCardState(scope).unread));
  const replyLabel = {
    running: '回答中', preparing: '正在连接', completed: '回答完成',
    interrupted: '回答已中断', idle: '尚未开始回答',
  }[replyStatus];
  const [menu,setMenu]=useState<{card?:SidebarCardId;x:number;y:number}>();
  useEffect(()=>{
    if(!menu)return;
    const close=()=>setMenu(undefined);
    const outside=(e:Event)=>{if(!(e.target instanceof Element && e.target.closest('.rail-card-menu')))close()};
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape')close()};
    window.addEventListener('pointerdown',outside,true);
    window.addEventListener('keydown',key);
    window.addEventListener('resize',close);
    return ()=>{window.removeEventListener('pointerdown',outside,true);window.removeEventListener('keydown',key);window.removeEventListener('resize',close)};
  },[menu]);
  const visible = (id: SidebarWidgetId) => widgets.includes(id);
  const workbenchVisible = split || visible('search') || visible('memory') || visible('patrol') || visible('hanlu');

  const effectiveExpanded = viewportWidth !== undefined && viewportWidth < 980 ? false : expanded;
  const cardOrder = [...new Set(widgets.map(sidebarCardId))].filter(id => id !== 'workbench' || workbenchVisible);
  if (workbenchVisible && !cardOrder.includes('workbench')) cardOrder.unshift('workbench');
  const visibleCards = effectiveExpanded ? [...cardOrder] : cardOrder.filter(id => id === 'todos' || id === 'replies');
  if (!cardOrder.includes('focus') && readStoredFocusTimer()) cardOrder.push('focus');

  const activeTab = layout[layout.active];
  const ragMemoryCount =
    cloud.dotStatus?.rag_memory_count ?? cloud.dotStatus?.memories?.length ?? 0;

  function toggleExpanded() {
    hapticSoft();
    setExpanded(prev => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      window.setTimeout(() => {
        window.dispatchEvent(new Event('resize'));
      }, 340);
      return next;
    });
  }

  async function handleQuickPatrol() {
    if (!cloud.online || patrolling) return;
    hapticTap();
    setPatrolling(true);
    try {
      await runDotPatrol();
      emitDotReact('patrol_done', '涵鹿巡检完成');
    } catch {
      // transient network failure already reflected by dot store
    } finally {
      setPatrolling(false);
    }
  }

  async function openReply() {
    const { id } = replyCardState(scope);
    if (id && onOpenConversation) return onOpenConversation(id);
    const rows = await listConversations(scope).catch(() => []);
    const latest = rows.find(row => row.messages.some(message => message.role === 'user'));
    if (latest && onOpenConversation) onOpenConversation(latest.id);
    else onSelectTab('assistant');
  }

  return (
    <aside
      data-tour="sidebar-workbench"
      className={`yansi-web-rail ${effectiveExpanded ? 'is-expanded' : 'is-collapsed'}`}
      aria-label="桌面导航栏"
      onContextMenu={e=>{
        if(!onUpdateWidgets || !(e.target instanceof Element) || e.target.closest('input,textarea,[contenteditable=true],.rail-card-menu'))return;
        e.preventDefault();
        const card=e.target.closest<HTMLElement>('[data-sidebar-card]')?.dataset.sidebarCard as SidebarCardId|undefined;
        setMenu({card,x:Math.min(innerWidth-196,e.clientX),y:Math.min(innerHeight-12,e.clientY)});
      }}
    >
      {/* Fixed 44px brand row — icon stays in the fixed 48px slot across both states */}
      <div className="yansi-rail-brand-row">
        <span className="yansi-rail-icon yansi-rail-brand-slot" aria-hidden="true">
          <BrandIcon className="yansi-rail-brand-img" />
        </span>
        <span className="yansi-rail-text yansi-rail-brand-copy">
          <strong>砚思</strong>
          <small>双核学习科研</small>
        </span>
      </div>

      {/* Fixed 38px expand/collapse toggle row — prevents any vertical icon shift */}
      <m.button
        type="button"
        className="yansi-rail-item yansi-rail-toggle-btn"
        whileTap={JELLY_TAP}
        aria-expanded={effectiveExpanded}
        aria-label={effectiveExpanded ? '收起导航栏' : '展开导航栏'}
        title={
          viewportWidth !== undefined && viewportWidth < 980
            ? '当前窄平板宽度自动保持图标栏，加宽窗口后自动展开'
            : effectiveExpanded
              ? '收起导航栏'
              : '展开导航栏'
        }
        onClick={toggleExpanded}
      >
        <span className="yansi-rail-icon" aria-hidden="true">
          {effectiveExpanded ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
        </span>
        <span className="yansi-rail-text">
          <strong>{effectiveExpanded ? '收起导航栏' : '展开导航栏'}</strong>
          <small>切换视图</small>
        </span>
        {!effectiveExpanded && (
          <span className="yansi-rail-tooltip" role="tooltip">
            展开导航栏
          </span>
        )}
      </m.button>

      <div className="yansi-rail-divider" aria-hidden="true" />

      {/* Main navigation list: identical DOM slots, zero vertical displacement */}
      <LayoutGroup id="yansi-web-rail">
        <nav className="yansi-rail-nav" aria-label="主导航">
          {items.map(item => {
            const isLeft = split && layout.left === item.id;
            const isRight = split && layout.right === item.id;
            const isActive = activeTab === item.id;
            const ariaCurrent = isActive ? 'page' : undefined;

            return (
              <m.button
                key={item.id}
                type="button"
                data-tour={`nav-${item.id}`}
                className={`yansi-rail-item yansi-has-jelly ${isActive ? 'is-selected' : ''} ${
                  isLeft || isRight ? 'is-pane-shown' : ''
                }`}
                whileTap={JELLY_TAP}
                aria-current={ariaCurrent}
                aria-label={item.label}
                onClick={() => {
                  hapticTap();
                  onSelectTab(item.id);
                }}
              >
                {isActive && (
                  <m.span
                    layoutId="yansi-rail-jelly-pill"
                    className="yansi-rail-jelly-pill"
                    transition={JELLY_SPRING}
                    aria-hidden="true"
                  >
                    <span key={activeTab} className="yansi-rail-jelly-inner" />
                  </m.span>
                )}
                <span className="yansi-rail-icon" aria-hidden="true">
                  <m.span
                    className="yansi-rail-icon-pop"
                    animate={{ scale: isActive ? [0.9, 1.1, 1] : 1 }}
                    transition={{ duration: 0.34, ease: GENTLE_EASE }}
                    style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                  >
                    {item.renderIcon(isActive)}
                  </m.span>
                  {item.badgeDot && <i className="yansi-rail-dot" />}
                </span>
                <span className="yansi-rail-text">
                  <strong>{item.label}</strong>
                  {split && (isLeft || isRight) ? (
                    <span className="yansi-rail-pane-badges">
                      {isLeft && (
                        <em className={layout.active === 'left' ? 'is-focused' : ''}>左栏</em>
                      )}
                      {isRight && (
                        <em className={layout.active === 'right' ? 'is-focused' : ''}>右栏</em>
                      )}
                    </span>
                  ) : (
                    <small>{item.hint}</small>
                  )}
                </span>
                {!effectiveExpanded && (
                  <span className="yansi-rail-tooltip" role="tooltip">
                    {item.label} · {item.hint}
                  </span>
                )}
              </m.button>
            );
          })}
        </nav>
      </LayoutGroup>

      <m.Reorder.Group as="section" axis="y" layoutScroll className="yansi-rail-cards" aria-label="侧栏卡片"
        values={visibleCards}
        onReorder={(next, moved) => {
          const target = visibleCards[next.indexOf(moved)];
          if (target && target !== moved) onMoveWidget?.(moved, target);
        }}>
        {cardOrder.map(card => <m.Reorder.Item as="div" value={card} key={card} data-sidebar-card={card}
          data-folded={!visibleCards.includes(card)}
          layoutDependency={cardOrder.join(",")}
          className="yansi-rail-sort-card"
          layout="position"
          dragListener={Boolean(onMoveWidget && visibleCards.includes(card) && widgets.some(id => sidebarCardId(id) === card))}
          dragMomentum={false}
          dragTransition={{ bounceStiffness: 570, bounceDamping: 34 }}
          transition={{ layout: JELLY_SPRING, ...JELLY_SPRING }}
          whileDrag={{ scale: 0.975, boxShadow: '0 6px 18px rgba(57,37,21,.15), inset 0 0 0 1.5px var(--accent)' }}
          style={{ position: 'relative', touchAction: 'pan-x', userSelect: 'none' }}
          onKeyDown={event => {
            if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
            const target = visibleCards[visibleCards.indexOf(card) + (event.key === 'ArrowUp' ? -1 : 1)];
            if (target) { event.preventDefault(); onMoveWidget?.(card, target); }
          }}>
          <div className="rail-card-clip"><div className="rail-card-content">
        {card === 'todos' && <m.button className="yansi-side-widget yansi-side-widget-btn yansi-rail-action-card" type="button" aria-label="待办" title="待办" whileTap={JELLY_TAP} onClick={() => {
          hapticTap();
          onOpenTodos?.();
        }}>
          <strong className="yansi-side-widget-title">待办</strong>
          <span className="yansi-rail-action-icon" aria-hidden="true"><ListTodo size={17} /></span>
        </m.button>}
        {card === 'replies' && <m.button className="yansi-side-widget yansi-side-widget-btn yansi-rail-action-card" type="button" aria-label={`回答回复，${replyLabel}${replyUnread ? '，有未读回答' : ''}`} title={replyLabel} whileTap={JELLY_TAP} onClick={() => {
          hapticTap();
          void openReply();
        }}>
          <strong className="yansi-side-widget-title">{replyLabel}</strong>
          <span className="yansi-rail-action-icon yansi-rail-reply-icon" data-reply-status={replyStatus} aria-hidden="true">
            {replyStatus === 'completed' ? <CircleCheck size={15} /> : <MessageSquareText size={13} />}
            {replyUnread && <i />}
          </span>
        </m.button>}

          {card === 'workbench' && <div className="yansi-rail-extra-card">
            {visible('search') && <div className="yansi-rail-extra-head">
              <button
                type="button"
                className="yansi-rail-kbd-btn"
                aria-label="全局搜索"
                onClick={() => {
                  hapticTap();
                  onOpenSearch();
                }}
              >
                <Search size={12} />
                <span>检索 Ctrl+K</span>
              </button>
            </div>}

            {split ? (
              <div className="yansi-rail-split-box">
                <div className="yansi-rail-split-focus" role="group" aria-label="分屏焦点切换与互换">
                  <button
                    type="button"
                    aria-label="焦点：左栏"
                    className={layout.active === 'left' ? 'is-active' : ''}
                    onClick={() => {
                      hapticTap();
                      onFocusSide('left');
                    }}
                  >
                    左栏
                  </button>
                  <button
                    type="button"
                    aria-label="焦点：右栏"
                    className={layout.active === 'right' ? 'is-active' : ''}
                    onClick={() => {
                      hapticTap();
                      onFocusSide('right');
                    }}
                  >
                    右栏
                  </button>
                  <button
                    type="button"
                    className="yansi-rail-mini-action"
                    aria-label="互换左右分屏页面"
                    title="互换左右分屏页面"
                    onClick={() => {
                      hapticTap();
                      onSwapPanes();
                    }}
                  >
                    <ArrowLeftRight size={12} />
                    <span>互换</span>
                  </button>
                </div>
              </div>
            ) : null}

            {(visible('memory') || (visible('patrol') && cloud.online) || visible('hanlu')) && <div className="yansi-rail-dot-pulse">
              {visible('memory') && <div className="yansi-rail-dot-meta">
                <i className={cloud.online ? 'is-on' : ''} aria-hidden="true" />
                <span>
                  {cloud.online
                    ? `RAG 记忆 ${ragMemoryCount} 条`
                    : '本地演示 · 连网关启 RAG'}
                </span>
              </div>}
              <div className="yansi-rail-dot-btns">
                {visible('patrol') && cloud.online && (
                  <button
                    type="button"
                    className="yansi-rail-pill-btn"
                    disabled={patrolling}
                    onClick={() => void handleQuickPatrol()}
                  >
                    <RefreshCw size={11} className={patrolling ? 'spin' : ''} />
                    <span>{patrolling ? '巡检中' : '立即巡检'}</span>
                  </button>
                )}
                {visible('hanlu') && <button
                  type="button"
                  className="yansi-rail-pill-btn"
                  onClick={() => {
                    hapticTap();
                    window.dispatchEvent(new CustomEvent('yansi-dot-open'));
                  }}
                >
                  <Sparkles size={11} />
                  <span>涵鹿</span>
                </button>}
              </div>
            </div>}
          </div>}

          {card === 'deadline' && <NextDeadlineWidget nextDeadline={nextDeadline} onOpenDeadline={id => onOpenDeadline?.(id)} />}
          {card === 'focus' && <FocusIncenseWidget />}
          {card === 'activity' && <AsyncActivityStrip scope={scope}
            onOpenAsyncTask={id => onOpenAsyncTask?.(id)}
            onOpenConversation={id => onOpenConversation?.(id)} showRecentConversation={!visible('replies')} />}
          {card === 'usage' && <UsageQuotaWidget onOpenApiConfig={() => onOpenApiConfig?.()} />}
          </div></div>
        </m.Reorder.Item>)}
      </m.Reorder.Group>

      {/* Fixed bottom utilities: same 48px icon slot for Split & Day/Night ink spread */}
      <div className="yansi-rail-footer">
        {workingReplyId && <button className="yansi-rail-running" type="button" aria-label="回答中，返回正在生成的对话" onClick={() => onOpenConversation?.(workingReplyId)}>
          <LoaderCircle className="spin" size={13} aria-hidden="true" /><span>回答中</span>
        </button>}
        <div className="yansi-rail-divider" aria-hidden="true" />
        {canSplit && (
          <m.button
            type="button"
            className={`yansi-rail-item ${split ? 'is-selected' : ''}`}
            whileTap={JELLY_TAP}
            aria-label={split ? '切换为单栏' : '切换为双栏'}
            aria-pressed={split}
            title={split ? '退出双栏分屏' : '开启双栏对比分屏'}
            onClick={() => {
              hapticTap();
              onToggleSplit();
            }}
          >
            <span className="yansi-rail-icon" aria-hidden="true">
              {split ? <PanelLeft size={18} /> : <Columns2 size={18} />}
            </span>
            <span className="yansi-rail-text">
              <strong>{split ? '退出双栏' : '双栏分屏'}</strong>
              <small>{split ? '单栏视图' : '对照研习'}</small>
            </span>
            {!effectiveExpanded && (
              <span className="yansi-rail-tooltip" role="tooltip">
                {split ? '退出双栏分屏' : '开启双栏对比分屏'}
              </span>
            )}
          </m.button>
        )}

        {onPhoneView && (
          <m.button type="button" className="yansi-rail-item" whileTap={JELLY_TAP}
            aria-label="切换到手机版" title="切换到手机版" onClick={onPhoneView}>
            <span className="yansi-rail-icon" aria-hidden="true"><Smartphone size={18}/></span>
            <span className="yansi-rail-text"><strong>手机版</strong><small>切换布局</small></span>
            {!effectiveExpanded && <span className="yansi-rail-tooltip" role="tooltip">切换到手机版</span>}
          </m.button>
        )}
        <ThemeInkToggle
          embedded
          sidebarExpanded={effectiveExpanded}
          resolved={resolvedTheme}
          onChange={onThemeChange}
        />
      </div>
      {menu&&onUpdateWidgets&&createPortal(<div role="menu" className="rail-card-menu"
        style={{left:menu.x,...(menu.y>innerHeight/2?{bottom:innerHeight-menu.y}:{top:menu.y})}} onClick={()=>setMenu(undefined)}>
        {menu.card&&<>
          <small>{menu.card==='workbench'?'快捷工具':WIDGETS[menu.card]}</small>
          {visibleCards.indexOf(menu.card)>0&&<button onClick={()=>onMoveWidget?.(menu.card!,visibleCards[0])}>置顶卡片</button>}
          <button className="rail-remove" onClick={()=>onUpdateWidgets(widgets.filter(id=>sidebarCardId(id)!==menu.card))}>从侧栏移除</button>
        </>}
        {!menu.card&&defaultSidebarWidgets.some(id=>!visible(id))&&<small>添加卡片</small>}
        {!menu.card&&defaultSidebarWidgets.filter(id=>!visible(id)).map(id=><button key={id} onClick={()=>onUpdateWidgets([...widgets,id])}>＋ {WIDGETS[id]}</button>)}
        <button onClick={onEditWidgets}>{menu.card?'添加或管理卡片':'添加卡片与布局设置'}</button>
      </div>,document.body)}
    </aside>
  );
}
