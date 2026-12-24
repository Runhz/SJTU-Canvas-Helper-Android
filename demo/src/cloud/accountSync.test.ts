import { beforeEach, describe, expect, it, vi } from 'vitest';
import { listConversations, newConversation, saveConversation } from '../chatHistory';
import { createInitialTrace } from '../agent/types';
import { pullAndMergeAccountSync } from './accountSync';
import { cloudApi, type AccountSyncResponse } from './cloudApi';

vi.mock('./cloudApi', () => ({
  cloudApi: { fetchAccountSync: vi.fn(), pushAccountConversations: vi.fn() },
}));

const account = { tenant_id: 'acct-test', is_persistent: true } as AccountSyncResponse['account'];

function setCloud(conversations: Array<Record<string, unknown>>) {
  vi.mocked(cloudApi.fetchAccountSync).mockResolvedValue({
    ok: true, account, user: {}, preferences: {}, updated_at: 0, conversations,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('account conversation synchronization', () => {
  it('publishes a stopped turn newer than the cloud copy and leaves running turns local', async () => {
    const scope = 'sync-interrupted';
    const interrupted = newConversation(scope, '停止的对话', { mode: 'agent', args: {} });
    interrupted.interrupted = true;
    interrupted.messages = [{ role: 'user', content: '测试' }, { role: 'assistant', content: '保留的半截回答' }];
    const running = newConversation(scope, '仍在生成', { mode: 'agent', args: {} });
    await saveConversation(interrupted, { streaming: true });
    await saveConversation(running, { streaming: true });
    await saveConversation(interrupted);
    setCloud([
      { ...interrupted, updatedAt: interrupted.updatedAt - 1, messages: [] },
      { ...running, updatedAt: running.updatedAt + 1, title: '不应覆盖生成中的本地对话' },
    ]);

    expect(await pullAndMergeAccountSync(scope, undefined, account.tenant_id)).toEqual({ mergedFromCloud: 0, pushedToCloud: 1 });
    const [batch] = vi.mocked(cloudApi.pushAccountConversations).mock.calls[0];
    expect(batch).toEqual([expect.objectContaining({
      id: interrupted.id,
      interrupted: true,
      messages: expect.arrayContaining([{ role: 'assistant', content: '保留的半截回答' }]),
    })]);
    expect((await listConversations(scope)).find(row => row.id === running.id)?.title).toBe('仍在生成');
  });

  it('restores verified tool results and source titles on another device without an upload echo', async () => {
    const row = newConversation('sync-source', '指定讲次', { mode: 'agent', args: {} });
    row.messages = [
      { role: 'user', content: '查字幕' },
      { role: 'assistant', content: '已检查', reasoning:'甲'.repeat(9500)+'已核对',
        activity:[{kind:'reasoning',end:9500},{kind:'tool',id:'recording'},{kind:'reasoning',end:9503}], trace: {
        ...createInitialTrace('general'),
        citations: [{ title: '公开条目', source: '课堂目录' }],
        tools: [{ id: 'recording', name: 'lecture_recordings', label: '录播字幕', authority: 'L1', status: 'done', summary: '扫描全讲' }],
      } },
    ];
    await saveConversation(row);
    setCloud([]);
    await pullAndMergeAccountSync(row.scope, undefined, account.tenant_id);
    const [published] = vi.mocked(cloudApi.pushAccountConversations).mock.calls[0];
    vi.mocked(cloudApi.pushAccountConversations).mockClear();

    setCloud(published);
    expect(await pullAndMergeAccountSync('sync-destination', undefined, account.tenant_id)).toEqual({ mergedFromCloud: 1, pushedToCloud: 0 });
    const [restored] = await listConversations('sync-destination');
    expect(restored.messages[1].reasoning).toEqual(row.messages[1].reasoning);
    expect(restored.messages[1].activity).toEqual(row.messages[1].activity);
    expect(restored.messages[1].trace?.tools).toMatchObject([{ id: 'recording', status: 'done', summary: '扫描全讲' }]);
    expect(restored.messages[1].trace?.citations).toMatchObject([{ title: '公开条目', source: '课堂目录' }]);
    expect(cloudApi.pushAccountConversations).not.toHaveBeenCalled();
  });
});
