import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AssistantHome } from './AssistantHome';
import { newConversation, saveConversation } from './chatHistory';

afterEach(cleanup);

describe('assistant conversation discovery and General-Agent workspace', () => {
  it('finds file and lecture conversations after reopening and resumes the chosen context', async () => {
    const file = newConversation('home-08', '实验指导书.pdf', {
      mode: 'materials',
      args: {
        file: { id: 42 },
        fileName: '实验指导书.pdf',
        courseId: '7',
        screenshot: 'data:image/jpeg;base64,YWJj',
      },
    });
    const lecture = newConversation('home-08', '电感课堂', {
      mode: 'materials',
      args: { resourceId: 'canvas:201', courseId: '7', positionMs: 65000 },
    });
    file.messages = [{ role: 'user', content: '请解释图中的电路' }];
    lecture.messages = [{ role: 'user', content: '为什么连续' }];
    await saveConversation(file);
    await saveConversation(lecture);

    const open = vi.fn();
    const view = render(<AssistantHome scope="home-08" onOpen={open} />);
    fireEvent.click(await screen.findByRole('button', { name: /文件.*实验指导书/ }));
    expect(open).toHaveBeenCalledWith(
      file.title,
      expect.objectContaining({
        args: expect.objectContaining({ conversationId: file.id, file: { id: 42 } }),
      }),
    );

    view.unmount();
    render(<AssistantHome scope="home-08" onOpen={open} />);
    fireEvent.click(await screen.findByRole('button', { name: /课堂.*电感课堂/ }));
    expect(open).toHaveBeenLastCalledWith(
      lecture.title,
      expect.objectContaining({ args: expect.objectContaining({ positionMs: 65000 }) }),
    );
  });

  it('supports switching to the integrated homework notebook tab when provided', () => {
    render(
      <AssistantHome
        scope="home-08-notebook"
        onOpen={vi.fn()}
        notebook={<div>错题本集成视图</div>}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: '错题本' }));
    expect(screen.getByText('错题本集成视图')).toBeTruthy();
  });

  it('opens directly into the YanSi Agent canvas with drawer controls, mid-screen swipe gesture and zero TA workbench', async () => {
    const view = render(
      <AssistantHome
        scope="home-095-agent"
        onOpen={vi.fn()}
        onTime={vi.fn()}
        onConfigureModel={vi.fn()}
      />,
    );
    expect(await screen.findByText('你好，我是 砚思')).toBeTruthy();
    expect(screen.queryByText(/助教工作台/)).toBeNull();
    const workspace = view.container.querySelector('.assistant-workspace')!;
    const toggleBtn = screen.getByRole('button', { name: '历史与侧边栏' });
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
    fireEvent.touchStart(workspace, { touches: [{ clientX: 260, clientY: 300 }] });
    fireEvent.touchMove(workspace, { touches: [{ clientX: 340, clientY: 304 }] });
    fireEvent.touchEnd(workspace, { changedTouches: [{ clientX: 390, clientY: 306 }] });
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');
    fireEvent.touchStart(workspace, { touches: [{ clientX: 360, clientY: 300 }] });
    fireEvent.touchMove(workspace, { touches: [{ clientX: 240, clientY: 305 }] });
    fireEvent.touchEnd(workspace, { changedTouches: [{ clientX: 200, clientY: 306 }] });
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(toggleBtn);
    expect(toggleBtn.getAttribute('aria-expanded')).toBe('true');
  });
});
