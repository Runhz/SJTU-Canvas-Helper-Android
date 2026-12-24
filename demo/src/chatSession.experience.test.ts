import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./runtime', () => ({
  NATIVE: true,
  ai: vi.fn(),
  cancelAi: vi.fn().mockResolvedValue(undefined),
  savedSettings: vi.fn(async () => ({ currentId: 'acc1', accounts: [{ accountId: 'acc1', contextWindowTokens: 1000 }] })),
  compactChatHistory: vi.fn(async () => ({ summary: '旧目标与关键结论', compactedCount: 8 })),
  suggestFollowUps: vi.fn(async () => ['那边界条件呢？', '给个数值例子？']),
  generateChatTitle: vi.fn(async () => '压缩测试对话'),
  native: vi.fn(),
  agentToolResult: vi.fn(async () => {}),
  agentApprovalReply: vi.fn(async () => {}),
}));

import * as runtime from './runtime';
import { newConversation, listConversations, type Conversation } from './chatHistory';
import { activateChatScope, chatJob, compactConversationNow, startChat } from './chatSession';

function longConversation(): Conversation {
  const row = newConversation('exp-scope', '通用对话', { mode: 'agent', args: { agentLoop: true } });
  row.messages = Array.from({ length: 24 }, (_, i) => ({
    role: i % 2 === 0 ? 'user' : 'assistant',
    content: `第 ${i} 轮讨论内容，包含较多中文字符用来增加估算 token 数。`,
  }));
  return row;
}

beforeEach(async () => {
  activateChatScope('exp-scope');
  localStorage.clear();
  vi.clearAllMocks();
    vi.mocked(runtime.ai).mockResolvedValue('最新完整回答正文内容足够长以生成后续建议追问列表');
  vi.mocked(runtime.compactChatHistory).mockResolvedValue({ summary: '旧目标与关键结论', compactedCount: 8 });
  vi.mocked(runtime.suggestFollowUps).mockResolvedValue(['那边界条件呢？', '给个数值例子？']);
});

afterEach(() => {
  activateChatScope('cleanup-exp');
});

describe('chat session experience integration', () => {
  it('auto-compacts history over 70% while preserving all user-visible messages', async () => {
    const row = longConversation();
    startChat(row, '这是当前的新问题');
    await vi.waitFor(() => expect(chatJob(row.id)?.busy).toBe(false));
    const job = chatJob(row.id)!;
    expect(runtime.compactChatHistory).toHaveBeenCalled();
    expect(job.row.contextSummary?.text).toBe('旧目标与关键结论');
    expect(job.row.messages).toHaveLength(26);
    expect(job.row.messages.at(-1)?.content).toBe('最新完整回答正文内容足够长以生成后续建议追问列表');
    const historySent = vi.mocked(runtime.ai).mock.calls[0]![4]!;
    expect(historySent[0].content).toContain('前情摘要');
    expect(historySent[0].content).toContain('旧目标与关键结论');
    expect(historySent.at(-1)?.content).not.toBe('这是当前的新问题');
    expect(vi.mocked(runtime.ai).mock.calls[0][1].studyAssist).toBe(false);
    await vi.waitFor(() => expect(job.row.followUps).toEqual(['那边界条件呢？', '给个数值例子？']));
  });

  it('supports manual compactConversationNow without deleting messages and rejects while busy', async () => {
    const row = longConversation();
    const res = await compactConversationNow(row);
    expect(res.ok).toBe(true);
    expect(res.message).toContain('聊天记录保持不变');
    const saved = (await listConversations('exp-scope')).find(r => r.id === row.id)!;
    expect(saved.messages).toHaveLength(24);
    expect(saved.contextSummary?.text).toBe('旧目标与关键结论');

    let release!: (s: string) => void;
    vi.mocked(runtime.ai).mockImplementationOnce(() => new Promise<string>(r => { release = r; }));
    startChat(saved, '第二轮全新问题');
    expect(await compactConversationNow(chatJob(row.id)!.row)).toEqual({ ok: false, message: '正在生成回答，请结束后再压缩' });
    await vi.waitFor(() => expect(typeof release).toBe('function'));
    release('完成');
    await vi.waitFor(() => expect(chatJob(row.id)?.busy).toBe(false));
  });

  it('lets final_answer override duplicate on_chunk text and persists native sample and context usage', async () => {
    vi.mocked(runtime.ai).mockImplementationOnce(async (_m, _a, _q, emit, _h, options) => {
      emit('不完整流式残片');
      options?.onTrace?.({ type: 'final_answer', content: '最终确定正文' });
      options?.onSample?.({ id: 's1', model: 'qwen', input: 100, output: 40, first: 1.2, elapsed: 6, decodeSeconds: 2, estimated: false });
      options?.onContextUsage?.({ usedTokens: 9000, windowTokens: 64000, estimated: false, parts: { messages: 9000 } });
      return '最终确定正文';
    });
    const row = newConversation('exp-scope', '新对话', { mode: 'agent', args: { agentLoop: true } });
    startChat(row, '问一个问题');
    await vi.waitFor(() => expect(chatJob(row.id)?.busy).toBe(false));
    await vi.waitFor(async () => expect((await listConversations('exp-scope')).find(r => r.id === row.id)?.contextUsage?.usedTokens).toBe(9000));
    const saved = (await listConversations('exp-scope')).find(r => r.id === row.id)!;
    expect(saved.messages.at(-1)?.content).toBe('最终确定正文');
    expect(saved.messages.at(-1)?.samples?.[0]).toMatchObject({ id: 's1', decodeSeconds: 2 });
    expect(saved.contextUsage).toMatchObject({ usedTokens: 9000, windowTokens: 64000, estimated: false });
  });

  it('reuses existing contextSummary on the very next turn even when below 16 unsummarized messages', async () => {
    const row = longConversation();
    const res = await compactConversationNow(row);
    expect(res.ok).toBe(true);
    const saved = (await listConversations('exp-scope')).find(r => r.id === row.id)!;
    expect(saved.contextUsage?.compressed).toBe(true);
    expect(saved.contextSummary?.upToMessageIndex).toBeGreaterThan(0);

    vi.mocked(runtime.compactChatHistory).mockClear();
    startChat(saved, '压缩后下一轮追问');
    await vi.waitFor(() => expect(chatJob(row.id)?.busy).toBe(false));
    expect(runtime.compactChatHistory).not.toHaveBeenCalled();
    const historySent = vi.mocked(runtime.ai).mock.calls[0]![4]!;
    expect(historySent[0].role).toBe('user');
    expect(historySent[0].content).toContain('前情摘要');
    expect(historySent[0].content).toContain('旧目标与关键结论');
    expect(historySent[1].role).toBe('assistant');
    expect(historySent.length).toBeLessThan(row.messages.length);
  });

  it('clears streamed transitional text when note carries replaceLiveText and finalizes cleanly', async () => {
    vi.mocked(runtime.ai).mockImplementationOnce(async (_m, _a, _q, emit, _h, options) => {
      emit('先查一下课件…');
      options?.onTrace?.({ type: 'note', id: 'n1', text: '先查一下课件…', replaceLiveText: true });
      emit('正式回答开始，');
      emit('正式回答结束。');
      options?.onTrace?.({ type: 'final_answer', content: '正式回答开始，正式回答结束。' });
      return '正式回答开始，正式回答结束。';
    });
    const row = newConversation('exp-scope', '新对话', { mode: 'agent', args: { agentLoop: true } });
    startChat(row, '帮我总结');
    await vi.waitFor(() => expect(chatJob(row.id)?.busy).toBe(false));
    const job = chatJob(row.id)!;
    expect(job.row.messages.at(-1)?.content).toBe('正式回答开始，正式回答结束。');
    expect(job.row.messages.at(-1)?.trace?.notes?.[0]?.text).toBe('先查一下课件…');
  });
});
