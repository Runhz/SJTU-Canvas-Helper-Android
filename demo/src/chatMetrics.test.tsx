import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('./runtime', () => ({
  NATIVE: true,
  savedSettings: vi.fn(async () => ({ currentId: 'a1', accounts: [{ accountId: 'a1', contextWindowTokens: 50000, modelUrl: 'https://x.test', modelName: 'm' }] })),
  modelCapabilities: vi.fn(async () => ({ contextTokens: 128000 })),
  native: vi.fn(async () => ({})),
}));
vi.mock('./chatSession', () => ({ compactConversationNow: vi.fn(async () => ({ ok: true, message: '已压缩' })) }));

import { ChatContextIndicator } from './ChatContextIndicator';
import { ChatTimeline } from './ChatAnalysis';
import { RequestTrend } from './RequestTrend';
import { newConversation } from './chatHistory';
import { applyTraceEvent, createInitialTrace } from './agent/types';
import { compactConversationNow } from './chatSession';

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
});
afterEach(cleanup);

describe('context and speed metrics UI', () => {
  it('honors manual window over reported/cap, uses decodeSeconds for speed and triggers manual compaction', async () => {
    const row = { ...newConversation('s', 't', { mode: 'agent', args: {} }), contextUsage: { usedTokens: 25000, windowTokens: 200000, compressed: false, estimated: false } };
    row.messages = [{ role: 'assistant', content: '答', samples: [{ id: '1', model: 'qwen', input: 100, output: 60, first: 1.5, elapsed: 10, decodeSeconds: 2, estimated: false }] }];
    render(<ChatContextIndicator conversation={row} />);
    await waitFor(() => expect(screen.getByRole('meter').getAttribute('aria-valuenow')).toBe('50'));
    expect(screen.getByRole('button', { name: '查看速率统计' }).textContent).toContain('30 tok/s');
    fireEvent.click(screen.getByRole('button', { name: '查看上下文用量' }));
    expect(screen.getByText('模型服务返回的真实 Token 用量')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '立即压缩上下文' }));
    await waitFor(() => expect(compactConversationNow).toHaveBeenCalledWith(row));
    expect(await screen.findByText('已压缩')).toBeTruthy();
  });

  it('renders notes inside reasoning, JSON arguments in tool lines and artifacts only once after body', () => {
    let trace = createInitialTrace('general');
    trace = applyTraceEvent(trace, { type: 'note', id: 'n1', text: '我先查一下资料' });
    trace = applyTraceEvent(trace, { type: 'tool_start', id: 't1', name: 'sandbox_run', label: '沙箱计算', arguments: {} });
    trace = { ...trace, artifacts: [{ path: '/workspace/out/a.zip', name: 'a.zip', bytes: 10, mime: 'application/zip', savedPath: '下载文件夹/a.zip', exported: true }] };
    const { container } = render(
      <ChatTimeline body="最终正文段落" text="" trace={trace} defaultOpen renderBody={b => <div data-testid="body">{b}</div>} />,
    );
    const details = container.querySelector('.reasoning-card');
    expect(details?.textContent).toContain('我先查一下资料');
    expect(details?.querySelector('.tool-args-json')?.textContent).toBe('{}');
    const cards = container.querySelectorAll('.agent-artifact-card');
    expect(cards).toHaveLength(1);
    const body = screen.getByTestId('body');
    expect(details!.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(body.compareDocumentPosition(cards[0]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('keeps selected sample in RequestTrend on pointer up and uses decodeSeconds', () => {
    const samples = [
      { id: 'a', model: 'm1', input: 100, output: 50, cached: 40, first: 1, elapsed: 10, decodeSeconds: 2, estimated: false },
      { id: 'b', model: 'm2', input: 200, output: 40, first: 0.5, elapsed: 4, decodeSeconds: 4, estimated: false },
    ];
    const { container } = render(<RequestTrend samples={samples} />);
    expect(container.textContent).toContain('m2');
    const svg = container.querySelector('svg')!;
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 256, height: 62, right: 256, bottom: 62, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.click(svg, { clientX: 6 });
    expect(container.textContent || '').toContain('m1');
    expect(container.textContent || '').toContain('25.0 tok/s');
  });
});
