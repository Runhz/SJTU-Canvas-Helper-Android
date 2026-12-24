import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('./CanvasWater', () => ({ createCanvasWater: () => ({ setFill: vi.fn(), impulse: vi.fn(), dispose: vi.fn() }) }));
import { act, cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import App from './App';
import { cloudApi } from './cloud/cloudApi';
import { deleteConversation, newConversation } from './chatHistory';
import { forgetChat, startChat } from './chatSession';

beforeEach(() => {
  localStorage.clear();
  window.scrollTo = vi.fn();
  Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Desktop Web Collapsible Sidebar & Split Coexistence', () => {
  it('switches between the web rail and phone dock without losing the current tab', () => {
    const view = render(<App forceWebRail />);
    try {
      const rail = view.container.querySelector('.yansi-web-rail')!;
      fireEvent.click(within(rail as HTMLElement).getByRole('button',{name:/^课程/}));
      fireEvent.click(screen.getByRole('button',{name:'切换到手机版'}));
      expect(view.container.querySelector('.yansi-web-rail')).toBeNull();
      expect(view.container.querySelector('.bottom-nav .selected')?.textContent).toContain('课程');
      fireEvent.click(screen.getByRole('button',{name:'切换到网页版'}));
      expect(view.container.querySelector('.bottom-nav')).toBeNull();
      expect(view.container.querySelector('.yansi-web-rail')).toBeTruthy();
      expect(view.container.querySelector('.course-grid')).toBeTruthy();
    } finally {
      sessionStorage.removeItem('yansi-layout-mode');
    }
  });

  it('glides persistent icon DOM nodes smoothly across expand/collapse and supports dual split focus', () => {
    const view = render(<App forceWebRail />);

    const aside = view.container.querySelector('.yansi-web-rail') as HTMLElement;
    expect(aside).toBeTruthy();
    expect(aside.className).toContain('is-expanded');
    expect(view.container.querySelector('.bottom-nav')).toBeNull();
    const cards = within(aside).getByRole('region', { name: '侧栏卡片' });
    expect(within(cards).getByRole('button', { name: '待办' }).classList.contains('yansi-side-widget')).toBe(true);
    const reply = within(cards).getByRole('button', { name: '回答回复，尚未开始回答' });
    expect(reply.classList.contains('yansi-side-widget')).toBe(true);
    expect(reply.querySelector('.yansi-rail-reply-icon')?.getAttribute('data-reply-status')).toBe('idle');
    expect(within(cards).getByRole('region', { name: '研习专注钟' })).toBeTruthy();
    const todoCard=within(cards).getByRole('button',{name:'待办'}).closest('[data-sidebar-card]')!;
    const replyCard=reply.closest('[data-sidebar-card]')!;
    // Motion uses pointer gestures, not HTML5 drag events. Exercise the same reorder via the card menu.
    fireEvent.contextMenu(replyCard,{clientX:100,clientY:200});
    fireEvent.click(within(document.body).getByRole('button',{name:'置顶卡片'}));
    expect(cards.querySelector('[data-sidebar-card]')).toBe(replyCard);
    fireEvent.keyDown(reply,{altKey:true,key:'ArrowDown'});
    expect(cards.querySelector('[data-sidebar-card]')).toBe(todoCard);

    // Capture exact SVG node inside the 砚思 nav item so we prove icon node stays mounted across toggle
    const yansiNavBtn = within(aside).getByRole('button', { name: '砚思' });
    const iconSvgBefore = yansiNavBtn.querySelector('svg');
    expect(iconSvgBefore).toBeTruthy();
    expect(within(aside).getByText('主问答与工坊')).toBeTruthy();

    // Collapse the sidebar
    const collapseBtn = within(aside).getByRole('button', { name: '收起导航栏' });
    fireEvent.click(collapseBtn);
    expect(aside.className).toContain('is-collapsed');

    // Exact same SVG element stays mounted (zero unmount/remount flicker during horizontal glide)
    const iconSvgAfter = within(aside).getByRole('button', { name: '砚思' }).querySelector('svg');
    expect(iconSvgAfter).toBe(iconSvgBefore);
    expect(within(cards).getByRole('button', { name: '回答回复，尚未开始回答' })).toBe(reply);

    // Expand back and activate Dual Split Workspace
    fireEvent.click(within(aside).getByRole('button', { name: '展开导航栏' }));
    expect(aside.className).toContain('is-expanded');

    fireEvent.click(within(aside).getByRole('button', { name: '切换为双栏' }));
    expect(view.container.querySelectorAll('.app-shell')).toHaveLength(2);
    expect(view.container.querySelector('.workspace-bottom-dock')).toBeNull();

    // Switch active split focus via sidebar utility controls and navigate pane
    const rightFocusBtn = within(aside).getByRole('button', { name: '焦点：右栏' });
    fireEvent.click(rightFocusBtn);
    fireEvent.click(within(aside).getByRole('button', { name: '课程' }));
    expect(screen.getByRole('region', { name: '右栏 课程' })).toBeTruthy();
  });

  it('saves widget visibility and lets users edit an existing sidebar todo', async () => {
    const item = { id: 'todo_test', title: '复习支持向量机', due_at: '周三', course: '', done: false };
    vi.spyOn(cloudApi, 'listTodos').mockResolvedValue({ items: [item] });
    const update = vi.spyOn(cloudApi, 'updateTodo').mockResolvedValue({ item: { ...item, due_at: '周五' } });
    const view = render(<App forceWebRail />);
    const rail = within(screen.getByRole('complementary', { name: '桌面导航栏' }));
    fireEvent.click(rail.getByRole('button', { name: '设置' }));
    fireEvent.click(screen.getByRole('button', { name: /编辑侧栏小组件/ }));
    let modal = within(screen.getByRole('dialog', { name: '编辑侧栏小组件' }));
    fireEvent.click(modal.getByRole('checkbox', { name: '回答回复' }));
    fireEvent.click(modal.getByRole('button', { name: '完成' }));
    expect(rail.queryByRole('button', { name: /^回答回复/ })).toBeNull();
    view.unmount();
    render(<App forceWebRail />);
    expect(screen.queryByRole('button', { name: /^回答回复/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '待办' }));
    modal = within(screen.getByRole('dialog', { name: '待办' }));
    fireEvent.click(await modal.findByRole('button', { name: '编辑 复习支持向量机' }));
    fireEvent.change(modal.getByLabelText('截止时间'), { target: { value: '周五' } });
    fireEvent.click(modal.getByRole('button', { name: '保存修改' }));
    await waitFor(() => expect(update).toHaveBeenCalledWith('todo_test', { title: item.title, due_at: '周五' }));
    expect(await modal.findByText('周五')).toBeTruthy();
  });

  it('keeps the answering shortcut across pages and returns to the same running chat', async () => {
    render(<App forceWebRail/>);
    const rail=within(screen.getByRole('complementary',{name:'桌面导航栏'}));
    const pending=newConversation('demo','切页验收',{mode:'agent',args:{}});
    try {
      act(()=>startChat(pending,'正在生成的验收问题'));
      expect(rail.getByRole('button',{name:'回答回复，回答中'}).querySelector('[data-reply-status="running"]')).toBeTruthy();
      fireEvent.click(rail.getByRole('button',{name:'课程'}));
      expect(screen.getByRole('region',{name:'左栏 课程'})).toBeTruthy();
      fireEvent.click(rail.getByRole('button',{name:/回答中，返回/}));
      const workspace=within(screen.getByRole('region',{name:'左栏 砚思'}));
      await waitFor(()=>expect(workspace.getAllByText('正在生成的验收问题').length).toBeGreaterThan(0));
    } finally {
      act(()=>forgetChat(pending.id));
      await deleteConversation('demo',pending.id);
    }
  });
});
