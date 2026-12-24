import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AgentTracePanel } from './AgentTracePanel';
import { ChatAnalysis } from '../ChatAnalysis';
import { applyTraceEvent, createInitialTrace } from './types';

afterEach(cleanup);

describe('AgentTracePanel', () => {
  it('renders a compact collapsed summary pill by default, keeps HITL approval visible, and expands details on tap', () => {
    let trace = createInitialTrace('campus-teaching');
    trace = applyTraceEvent(trace, {
      type: 'plan',
      goal: '核验卷积结果并总结步骤',
      steps: [
        { id: '1', title: '查课件定义', status: 'done' },
        { id: '2', title: '沙箱验算积分', status: 'in_progress' },
      ],
    });
    trace = applyTraceEvent(trace, { type: 'role', role: 'verifier' });
    trace = applyTraceEvent(trace, {
      type: 'tool_done',
      id: 't1',
      name: 'canvas_course_query',
      label: '查询课程与 Canvas 资料',
      authority: 'L1',
      route: 'canvas_readonly',
      durationMs: 42,
      ok: true,
      summary: '获取到 3 门课程',
    });
    trace = applyTraceEvent(trace, {
      type: 'tool_done',
      id: 't2',
      name: 'compute_verify',
      label: '数值计算与公式核验',
      authority: 'L2',
      route: 'local_sandbox',
      durationMs: 5,
      ok: true,
      summary: '2^10 = 1024',
    });
    trace = applyTraceEvent(trace, {
      type: 'fallback',
      message: '当前模型已切换直答模式',
    });
    trace = applyTraceEvent(trace, {
      type: 'approval_request',
      approvalId: 'apr-1',
      title: '生成习题自查清单',
      summary: '将整理 2 道交前核查要点',
      impact: '仅保存在本机工作区',
    });

    const onApprove = vi.fn();
    const { container } = render(<AgentTracePanel trace={trace} active onApprove={onApprove} />);

    // Compact summary pill starts collapsed even during execution
    const pill = screen.getByRole('button', { name: /沙箱验算积分|已调用 2 项/ });
    expect(pill.getAttribute('aria-expanded')).toBe('false');
    expect(container.querySelector('.agent-trace-collapse')?.getAttribute('data-open')).toBe('false');

    // HITL approval card stays immediately visible outside the collapsible trace
    fireEvent.click(screen.getByRole('button', { name: '批准继续' }));
    expect(onApprove).toHaveBeenCalledWith('apr-1', true);

    // Expanding the pill reveals full plan steps, role/route badges, L1/L2 cards, and notices
    fireEvent.click(pill);
    expect(pill.getAttribute('aria-expanded')).toBe('true');
    expect(container.querySelector('.agent-trace-collapse')?.getAttribute('data-open')).toBe('true');
    expect(screen.getByText('教学特例')).toBeTruthy();
    expect(screen.getByText(/结果核验/)).toBeTruthy();
    expect(screen.getByText(/本机隔离沙箱/)).toBeTruthy();
    expect(screen.getByText('目标：核验卷积结果并总结步骤')).toBeTruthy();
    expect(screen.getByText('查课件定义')).toBeTruthy();
    expect(screen.getByText('L1')).toBeTruthy();
    expect(screen.getByText('L2')).toBeTruthy();
    expect(screen.getByText('当前模型已切换直答模式')).toBeTruthy();
  });

  it('does not duplicate 正在 prefix or ellipsis on running tool labels', () => {
    let trace = createInitialTrace('campus-teaching');
    trace = applyTraceEvent(trace, {
      type: 'tool_start',
      id: 'mcp-ret',
      name: 'retrieval',
      label: '正在检索个人记忆与知识库…',
      authority: 'L1',
    });

    const { container } = render(<AgentTracePanel trace={trace} active />);
    expect(container.querySelector('.agent-trace-pill-text')?.textContent).toBe('正在检索个人记忆与知识库…');
    expect(screen.getAllByText('正在检索个人记忆与知识库…').length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/正在正在/)).toBeNull();
  });

  it('renders goal and plan steps outside collapsed thinking panel in ChatAnalysis without duplicating inside', () => {
    let trace = createInitialTrace('general');
    trace = applyTraceEvent(trace, {
      type: 'plan',
      goal: '下载最新一节字幕',
      steps: [
        { id: '1', title: '查询课程录播', status: 'done' },
        { id: '2', title: '导出 SRT 字幕', status: 'in_progress' },
      ],
    });
    trace = applyTraceEvent(trace, {
      type: 'tool_done',
      id: 't-sub',
      name: 'export_lecture_subtitles',
      label: '导出课堂字幕',
      authority: 'L1',
      ok: true,
      summary: '完成',
    });

    const { container } = render(
      <ChatAnalysis text="正在思考中" trace={trace} active={false} hasBody defaultOpen={false} />,
    );
    const planCard = container.querySelector('.agent-plan-card');
    expect(planCard).not.toBeNull();
    expect(planCard?.closest('details')).toBeNull();
    expect(screen.getAllByText('目标：下载最新一节字幕')).toHaveLength(1);
    expect(screen.getAllByText('查询课程录播')).toHaveLength(1);
    expect(container.querySelector('.agent-trace-plan')).toBeNull();
  });
});
