import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
vi.mock('./runtime', () => ({
  NATIVE: true,
  savedSettings: vi.fn().mockResolvedValue({ currentId: '', accounts: [] }),
  modelCapabilities: vi.fn().mockResolvedValue(null),
  ai: vi.fn(),
  native: vi.fn().mockResolvedValue({}),
  cancelAi: vi.fn().mockResolvedValue(undefined),
}));
import * as runtime from './runtime';
import { AiChat } from './AiChat';
import { listConversations } from './chatHistory';
import { activateChatScope } from './chatSession';
import type { Course } from './domain';

const courses: Course[] = [
  { id: 'c101', name: '数字信号处理', code: 'EE210', teacher: '张老师', color: 'blue', glyph: 'sigma', files: [] },
  { id: 'c102', name: '自动控制原理', code: 'AU302', teacher: '李老师', color: 'green', glyph: 'cpu', files: [] },
];

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  activateChatScope('agent-ui-test');
});

afterEach(() => {
  cleanup();
  activateChatScope('cleanup');
});

async function ready() {
  await waitFor(() =>
    expect((screen.getByRole('textbox', { name: '向学习助手提问' }) as HTMLTextAreaElement).disabled).toBe(false),
  );
}

describe('YanSi General-Agent UI popovers and workspace binding', () => {
  it('supports slash commands and @ course workspace binding', async () => {
    vi.mocked(runtime.ai).mockResolvedValue('完成体检提示');
    render(
      <AiChat
        embedded
        context="学习助手"
        payload={{ mode: 'agent', args: { newChat: true, agentLoop: true, agentPack: 'campus-teaching' } }}
        courses={courses}
        modelName="deepseek-chat"
        storageScope="agent-ui-test"
        onTime={vi.fn()}
        onConfigure={vi.fn()}
      />,
    );
    await ready();
    expect(screen.getByText('你好，我是 砚思')).toBeTruthy();

    const input = screen.getByRole('textbox', { name: '向学习助手提问' }) as HTMLTextAreaElement;
    fireEvent.change(input, { target: { value: '/作业' } });
    const slashOption = await screen.findByRole('option', { name: /交前作业体检/ });
    fireEvent.mouseDown(slashOption);
    expect(input.value).toContain('交前作业体检官');

    fireEvent.change(input, { target: { value: '帮我查 @数字信号' } });
    const mentionOption = await screen.findByRole('option', { name: /数字信号处理/ });
    fireEvent.mouseDown(mentionOption);
    fireEvent.click(screen.getByRole('button', { name: '添加操作' }));
    expect(screen.getByRole('button', { name: '切换工作区与课程' }).textContent).toContain('数字信号处理');

    fireEvent.change(input, { target: { value: '检验混叠频率' } });
    fireEvent.click(screen.getByRole('button', { name: '发送问题' }));
    await waitFor(() => expect(runtime.ai).toHaveBeenCalledOnce());
    expect(vi.mocked(runtime.ai).mock.calls[0][1]).toMatchObject({
      courseId: 'c101',
      agentPack: 'campus-teaching',
    });
  });

  it('switches between campus workspace and general mode and opens model settings', async () => {
    const onConfigure = vi.fn();
    vi.mocked(runtime.ai).mockResolvedValue('通用回复');
    render(
      <AiChat
        embedded
        context="学习助手"
        payload={{ mode: 'agent', args: { newChat: true, agentLoop: true, agentPack: 'campus-teaching' } }}
        courses={courses}
        modelName="deepseek-reasoner"
        storageScope="agent-ui-test"
        onTime={vi.fn()}
        onConfigure={onConfigure}
      />,
    );
    await ready();

    fireEvent.click(screen.getByRole('button', { name: '添加操作' }));
    fireEvent.click(screen.getByRole('button', { name: '切换工作区与课程' }));
    fireEvent.click(screen.getByRole('button', { name: /不使用工作区（通用模式）/ }));
    fireEvent.click(screen.getByRole('button', { name: '添加操作' }));
    expect(screen.getByRole('button', { name: '切换工作区与课程' }).textContent).toContain('不使用工作区');

    const input = screen.getByRole('textbox', { name: '向学习助手提问' });
    fireEvent.change(input, { target: { value: '做个矩阵特征值计算' } });
    fireEvent.click(screen.getByRole('button', { name: '发送问题' }));
    await waitFor(() => expect(runtime.ai).toHaveBeenCalledOnce());
    expect(vi.mocked(runtime.ai).mock.calls[0][1]).toMatchObject({
      agentPack: 'general',
    });

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '切换模型与思考模式' }));
    });
    fireEvent.click(screen.getByRole('button', { name: '始终开启' }));
    expect(localStorage.getItem('yansi-thinking-pref:agent-ui-test')).toBe('open');
    fireEvent.click(screen.getByRole('button', { name: '配置模型服务与云端沙箱' }));
    expect(onConfigure).toHaveBeenCalledOnce();
  });

  it('renders icon-only footer buttons with copy, regenerate, fork and smart naming', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });
    vi.mocked(runtime.ai)
      .mockResolvedValueOnce('这是第一次的混叠解释回答')
      .mockResolvedValueOnce('这是重新生成后的解释回答');

    render(
      <AiChat
        embedded
        context="学习助手"
        payload={{ mode: 'agent', args: { newChat: true, agentLoop: true, agentPack: 'campus-teaching' } }}
        courses={courses}
        modelName="deepseek-chat"
        storageScope="agent-ui-test"
        onTime={vi.fn()}
        onConfigure={vi.fn()}
      />,
    );
    await ready();

    fireEvent.change(screen.getByRole('textbox', { name: '向学习助手提问' }), {
      target: { value: '请解释 @数字信号' },
    });
    const mentionOption = await screen.findByRole('option', { name: /数字信号处理/ });
    fireEvent.mouseDown(mentionOption);

    const input = screen.getByRole('textbox', { name: '向学习助手提问' });
    fireEvent.change(input, { target: { value: '检验混叠频率' } });
    fireEvent.click(screen.getByRole('button', { name: '发送问题' }));

    await waitFor(() => expect(screen.getByText('这是第一次的混叠解释回答')).toBeTruthy());

    // Smart rule-based naming sets course-prefixed title on header
    expect(document.querySelector('.agent-topbar-title')?.textContent).toBe('数字信号处理 · 检验混叠频率');

    // Clean 4-button primary action bar (no 10-icon clutter) + controlled more menu
    for (const label of ['复制回答', '重新生成', '从此处分支对话', '更多回答操作']) {
      const btn = screen.getByRole('button', { name: label });
      expect(btn.textContent?.trim()).toBe('');
    }
    expect(screen.queryByRole('button', { name: '太难了' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '更多回答操作' }));
    expect(screen.getByRole('menuitem', { name: /追问这段/ })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: /固定解释/ })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: /太难了/ })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: /太长了/ })).toBeTruthy();
    expect(screen.getByRole('menuitem', { name: /答偏了/ })).toBeTruthy();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu', { name: '更多回答操作菜单' })).toBeNull();

    // Controlled overflow menu opens and closes cleanly on outside click
    fireEvent.click(screen.getByRole('button', { name: '对话工具' }));
    expect(screen.getByRole('menu', { name: '对话工具菜单' })).toBeTruthy();
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('menu', { name: '对话工具菜单' })).toBeNull();

    // In-chat search highlights matching message
    fireEvent.click(screen.getByRole('button', { name: '搜索当前对话' }));
    fireEvent.change(screen.getByRole('textbox', { name: '搜索当前对话内容' }), { target: { value: '混叠' } });
    expect(screen.getByText('2 条匹配')).toBeTruthy();

    // User inline edit and resend
    const edit = screen.getByRole('button', { name: '编辑并重发此问题' });
    expect(edit.parentElement?.previousElementSibling?.classList.contains('study-question-bubble')).toBe(true);
    expect(screen.queryByRole('button', { name: '从此问题分支对话' })).toBeNull();
    fireEvent.click(edit);
    fireEvent.change(screen.getByRole('textbox', { name: '修改问题并重新发送' }), { target: { value: '改问奈奎斯特采样率' } });
    fireEvent.click(screen.getByRole('button', { name: '重新发送' }));
    await waitFor(() => expect(runtime.ai).toHaveBeenCalledTimes(2));

    // Copy action
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '复制回答' }));
    });
    expect(writeText).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: '已复制' })).toBeTruthy();

    // Regenerate action
    fireEvent.click(screen.getByRole('button', { name: '重新生成' }));
    await waitFor(() => expect(runtime.ai).toHaveBeenCalledTimes(3));

    // Fork action
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '从此处分支对话' }));
    });
    await waitFor(async () => {
      const saved = await listConversations('agent-ui-test');
      expect(saved.some(c => c.title.includes('· 分支'))).toBe(true);
    });
    expect(screen.getByText(/已创建分支对话：.*· 分支/)).toBeTruthy();
  });
});
