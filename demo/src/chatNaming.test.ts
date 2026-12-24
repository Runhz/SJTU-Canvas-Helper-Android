import { describe, expect, it } from 'vitest';
import { buildSmartTitle, isGenericTitle, makeForkTitle } from './chatNaming';

describe('smart conversation naming', () => {
  it('recognizes generic placeholder titles', () => {
    expect(isGenericTitle('')).toBe(true);
    expect(isGenericTitle('学习助手')).toBe(true);
    expect(isGenericTitle('对话')).toBe(true);
    expect(isGenericTitle('数字信号 · 新对话')).toBe(true);
    expect(isGenericTitle('数字信号 · 混叠频率')).toBe(false);
  });

  it('combines course workspace prefix with cleaned topic', () => {
    const title = buildSmartTitle({
      question: '请问一下 Nyquist 采样定理为什么会出现混叠现象？',
      payload: {
        mode: 'agent',
        args: { workspaceCourseName: '本-(2026-2027-1)-EE210-01-数字信号处理（A类）' },
      },
    });
    expect(title).toBe('数字信号处理 · Nyquist 采样定理为什…');
  });

  it('normalizes trailing course class suffixes cleanly', () => {
    const title = buildSmartTitle({
      question: '帮我解释一下 PID 积分饱和的抑制办法',
      payload: {
        mode: 'agent',
        args: { workspaceCourseName: '自动控制原理（A类）' },
      },
    });
    expect(title).toBe('自动控制原理 · PID 积分饱和的抑制办法');
  });

  it('strips workflow boilerplate and slash tokens cleanly', () => {
    const title = buildSmartTitle({
      question:
        '/作业体检 请担任我的「交前作业体检官」，先查询本课待交作业要求与限制，再核查我的思路或草稿图片；若有计算步骤请调用算力沙箱验算并指出边界疏漏（绝不代写整份答案，也不自动提交）：\n第 3 题傅里叶变换边界条件怎么检验？',
      payload: { mode: 'agent', args: {} },
    });
    expect(title).toBe('作业体检 · 第 3 题傅里叶变换边界条件…');
  });

  it('does not add a lecture prefix or misclassify ordinary course files as recordings', () => {
    const general = buildSmartTitle({
      question: '字幕文件太大了怎么压缩？',
      payload: { mode: 'agent', args: {} },
    });
    expect(general).toBe('字幕文件太大了怎么压缩');
    expect(general.startsWith('录播')).toBe(false);

    const lecture = buildSmartTitle({
      question: '这个公式怎么推导？',
      payload: { mode: 'materials', args: { resourceId: 'canvas:201', positionMs: 12000, recording: { id: '201' } } },
    });
    expect(lecture).toBe('这个公式怎么推导');
    const ordinaryCourseMaterial = buildSmartTitle({
      question: '讲一下这个定理',
      payload: { mode: 'materials', args: { resourceId: 'canvas:201', timePoints: [1, 4], subtitleScope: 'none' } },
    });
    expect(ordinaryCourseMaterial).not.toContain('录播');
  });

  it('uses the course name for course-library questions and the file name for file questions', () => {
    const library = buildSmartTitle({
      question: '帮我梳理这一章的概念',
      payload: { mode: 'materials', args: { resourceId: 'course-library:7', title: '自动控制原理（A类）' } },
    });
    expect(library).toBe('自动控制原理 · 梳理这一章的概念');
    const file = buildSmartTitle({
      question: '这里为什么取极限？',
      payload: { mode: 'file', args: { fileName: '实验指导书.pdf', fileId: 42 } },
    });
    expect(file).toBe('实验指导书 · 这里为什么取极限');
  });

  it('keeps greetings generic until a real question arrives and refines from answer when helpful', () => {
    const greetingOnly = buildSmartTitle({
      question: '你好',
      payload: { mode: 'agent', args: {} },
    });
    expect(greetingOnly).toBe('新对话');
    expect(isGenericTitle(greetingOnly)).toBe(true);

    const refined = buildSmartTitle({
      question: '你好',
      answer: '你好！我是砚思。\n- 卷积积分边界验证\n- 快速傅里叶变换推导',
      payload: { mode: 'agent', args: {} },
    });
    expect(refined).toBe('卷积积分边界验证');

    const followUp = buildSmartTitle({
      question: '解释一下拉普拉斯变换收敛域',
      currentTitle: greetingOnly,
      payload: { mode: 'agent', args: {} },
    });
    expect(followUp).toBe('拉普拉斯变换收敛域');
  });

  it('generates sequential branch titles without duplicates', () => {
    expect(makeForkTitle('自动控制 · 根轨迹绘制', ['自动控制 · 根轨迹绘制'])).toBe(
      '自动控制 · 根轨迹绘制 · 分支',
    );
    expect(
      makeForkTitle('自动控制 · 根轨迹绘制 · 分支', [
        '自动控制 · 根轨迹绘制',
        '自动控制 · 根轨迹绘制 · 分支',
      ]),
    ).toBe('自动控制 · 根轨迹绘制 · 分支 2');
    expect(
      makeForkTitle('自动控制 · 根轨迹绘制 · 分支 2', [
        '自动控制 · 根轨迹绘制 · 分支',
        '自动控制 · 根轨迹绘制 · 分支 2',
      ]),
    ).toBe('自动控制 · 根轨迹绘制 · 分支 3');
  });
});
