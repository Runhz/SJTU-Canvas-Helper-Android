import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { LazyMotion, domMax } from 'motion/react';
import { CourseMistakeNotebook } from './CourseMistakeNotebook';
import { addCourseMistake, seedLocalSampleMistakes } from './mistakeStore';

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
});

function wrap(ui: React.ReactNode) {
  return <LazyMotion features={domMax}>{ui}</LazyMotion>;
}

describe('CourseMistakeNotebook', () => {
  it('renders math and tables in the list and after revealing a review answer', async () => {
    await addCourseMistake({course_id:'signals',course_name:'通信原理',title:'测试信号',question:'测试信号',
      my_mistake:'对话自查与薄弱点定位',source:'ai_chat',
      correct_analysis:'|信号|结论|\n|---|---|\n|\\(s_i(t)\\)|确定|\n\n\\[s(t)=A\\]'});
    const {container}=render(wrap(<CourseMistakeNotebook courseId="signals" courseName="通信原理" onAskYansi={vi.fn()} onNotify={vi.fn()}/>));
    await screen.findByRole('table');
    expect(screen.getAllByText('测试信号')).toHaveLength(1);
    expect(container.querySelectorAll('.katex')).toHaveLength(2);
    fireEvent.click(screen.getByRole('button',{name:/开始错题复习/}));
    fireEvent.click(await screen.findByRole('button',{name:/翻开正解/}));
    await waitFor(()=>expect(container.querySelector('.yansi-flashcard-answer table .katex')).toBeTruthy());
  });

  it('supports adding mistakes, entering active-recall flashcards, revealing answers, and marking mastered', async () => {
    const onAskYansi = vi.fn();
    const onNotify = vi.fn();

    seedLocalSampleMistakes();
    render(
      wrap(
        <CourseMistakeNotebook
          courseId="net"
          courseName="计算机网络"
          onAskYansi={onAskYansi}
          onNotify={onNotify}
        />,
      ),
    );

    await waitFor(() => {
      expect(screen.getByText('最长前缀匹配与子网聚合判别失误')).toBeTruthy();
    });

    // Add a new mistake
    fireEvent.click(screen.getByRole('button', { name: '记一道错题' }));
    fireEvent.change(screen.getByPlaceholderText(/最长前缀匹配与路由表优先级/), {
      target: { value: 'TCP 慢启动与拥塞避免阈值混用' },
    });
    fireEvent.change(screen.getByPlaceholderText(/简要贴入题目描述/), {
      target: { value: '发生三次重复 ACK 快重传后，cwnd 与 ssthresh 如何更新？' },
    });
    fireEvent.click(screen.getByRole('button', { name: '存入错题本' }));

    await waitFor(() => {
      expect(screen.getByText('TCP 慢启动与拥塞避免阈值混用')).toBeTruthy();
    });

    // Enter active-recall flashcard mode
    fireEvent.click(screen.getByRole('button', { name: /开始错题复习/ }));
    expect(screen.getByRole('region', { name: '主动回忆复习卡片' })).toBeTruthy();

    // Answer hidden initially; reveal on click
    const revealBtn = screen.getByRole('button', { name: /先自己想 5 秒，再翻开正解/ });
    fireEvent.click(revealBtn);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '已完全掌握' })).toBeTruthy();
    });

    // Trigger Agent variant generation
    fireEvent.click(screen.getByRole('button', { name: /让砚思出同考点变式题/ }));
    expect(onAskYansi).toHaveBeenCalledTimes(1);
    expect(onAskYansi.mock.calls[0][0]).toContain('计算机网络');

    // Mark mastered
    fireEvent.click(screen.getByRole('button', { name: '已完全掌握' }));
    await waitFor(() => {
      expect(screen.getByText(/第 2 \/ 2 题/)).toBeTruthy();
    });
  });

  it('triggers agent mistake quiz flow via 让砚思抽查 button', () => {
    const onAskYansi = vi.fn();
    render(
      wrap(
        <CourseMistakeNotebook
          courseId="os"
          courseName="操作系统"
          onAskYansi={onAskYansi}
        />,
      ),
    );

    fireEvent.click(screen.getByRole('button', { name: '让砚思抽查' }));
    expect(onAskYansi).toHaveBeenCalledTimes(1);
    expect(onAskYansi.mock.calls[0][0]).toContain('course_id=os');
  });

  it('auto-extracts pasted problem text into mistake fields and exports review markdown', async () => {
    const onAskYansi = vi.fn();
    const onNotify = vi.fn();
    const createObjectUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-md');
    const revokeObjectUrlSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const anchorClickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});

    try {
      seedLocalSampleMistakes();
      render(
        wrap(
          <CourseMistakeNotebook
            courseId="net"
            courseName="计算机网络"
            onAskYansi={onAskYansi}
            onNotify={onNotify}
          />,
        ),
      );

      fireEvent.click(screen.getByRole('button', { name: '记一道错题' }));
      fireEvent.change(screen.getByLabelText('粘贴题目原文或直接 Ctrl+V 粘贴错题截图'), {
        target: { value: 'OSPF 链路状态路由收敛慢原因\n节点未及时泛洪 LSA 导致局部路由环路。' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'AI 自动识别并填表' }));

      await waitFor(() => {
        const titleInput = screen.getByPlaceholderText(/最长前缀匹配与路由表优先级/) as HTMLInputElement;
        expect(titleInput.value).toContain('OSPF 链路状态路由收敛慢原因');
      });

      fireEvent.click(screen.getByRole('button', { name: '导出复习卷' }));
      const modalDialog = await screen.findByRole('dialog');
      expect(modalDialog).toBeTruthy();

      const cheatsheetRadio = within(modalDialog).getByRole('radio', { name: /错因速查讲义/ });
      fireEvent.click(cheatsheetRadio);
      expect(cheatsheetRadio.getAttribute('aria-checked')).toBe('true');

      fireEvent.click(within(modalDialog).getByRole('button', { name: /下载 Markdown/ }));
      expect(createObjectUrlSpy).toHaveBeenCalledTimes(1);
      expect(anchorClickSpy).toHaveBeenCalledTimes(1);
      expect(onNotify).toHaveBeenCalledWith(expect.stringContaining('Markdown'));
    } finally {
      createObjectUrlSpy.mockRestore();
      revokeObjectUrlSpy.mockRestore();
      anchorClickSpy.mockRestore();
    }
  });
});
