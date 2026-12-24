import { afterEach, expect, it, vi } from 'vitest';
import { listConversations, newConversation, saveConversation } from './chatHistory';
import { activateChatScope, chatJob, replyCardState } from './chatSession';

vi.mock('./cloud/cloudApi', async importOriginal => ({
  ...await importOriginal<typeof import('./cloud/cloudApi')>(),
  backgroundChatEnabled: true,
}));

afterEach(() => {
  activateChatScope('background-test-cleanup');
  vi.unstubAllGlobals();
});

it('automatically attaches to the saved turn and saves one completed answer', async () => {
  const scope = 'background-reload';
  const row = newConversation(scope, '保存中的推导', { mode: 'agent', args: {} });
  const id = 'chat-1796900000000-123456789abc';
  await saveConversation({
    ...row, backgroundJobId: id, interrupted: true, draft: '未发送的追问',
    messages: [{ role: 'user', content: '推导间隔公式' }, { role: 'assistant', content: '旧的部分结果' }],
    turns: [{ id, messageIndex: 0, payload: row.payload, status: 'open', createdAt: Date.now() }],
  });
  const encoder = new TextEncoder();
  let stream!: ReadableStreamDefaultController<Uint8Array>;
  const fetchEvents = vi.fn().mockResolvedValue(new Response(new ReadableStream<Uint8Array>({
    start(controller) { stream = controller; },
  }), { headers: { 'X-Yansi-Chat-Status': 'running' } }));
  const session = vi.fn(async () => Response.json({ok:true}));
  vi.stubGlobal('fetch', (url: string, init: RequestInit) =>
    url === './api/v1/session' ? session() : fetchEvents(url, init));

  activateChatScope(scope);
  await vi.waitFor(() => expect(replyCardState(scope).status).toBe('running'));
  expect(session).toHaveBeenCalledTimes(import.meta.env.VITE_YANSI_VISITOR_SESSIONS === '1' ? 1 : 0);
  expect(fetchEvents).toHaveBeenCalledOnce();
  expect(fetchEvents.mock.calls[0][0]).toBe(`./api/v1/chat/jobs/${id}/events?after=0`);
  expect(chatJob(row.id)?.row.messages.at(-1)?.content).toBe('旧的部分结果');

  stream.enqueue(encoder.encode('id: 1\ndata: {"type":"delta","text":"完整的推导"}\n\nid: 2\ndata: {"type":"done"}\n\n'));
  stream.close();
  await vi.waitFor(() => expect(replyCardState(scope).status).toBe('completed'));
  const [saved] = await listConversations(scope);
  expect(saved.backgroundJobId).toBeUndefined();
  expect(saved.draft).toBe('未发送的追问');
  expect(saved.messages.map(({ role, content }) => [role, content])).toEqual([
    ['user', '推导间隔公式'], ['assistant', '完整的推导'],
  ]);
});


it('reattaches a suspended reader at the last cursor without another POST', async () => {
  const { streamCloudChat } = await import('./cloud/cloudApi');
  const urls: string[] = [];
  const delta = vi.fn(), done = vi.fn();
  vi.stubGlobal('fetch', async (url:string, init:RequestInit) => {
    if (url.endsWith('/session')) return Response.json({ok:true});
    urls.push(url);
    expect(init.method).not.toBe('POST');
    if (urls.length === 1) return new Response(new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('id: 1\ndata: {"type":"delta","text":"A"}\n\n'));
        init.signal?.addEventListener('abort',()=>controller.error(new Error('suspended')));
      }
    }));
    return new Response('id: 2\ndata: {"type":"delta","text":"B"}\n\nid: 3\ndata: {"type":"done"}\n\n');
  });
  const restore = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
  try {
    const result = streamCloudChat({messages:[],archetype:'forge',channel:'auto',pack_id:'p'},
      {onDelta:delta,onDone:done}, undefined, undefined, {id:'chat-1796900000000-123456789abc',resume:true,onStatus:vi.fn()});
    await vi.waitFor(()=>expect(delta).toHaveBeenCalledWith('A'));
    document.dispatchEvent(new Event('visibilitychange'));
    await result;
    expect(urls.map(url=>url.split('?')[1])).toEqual(['after=0','after=1']);
    expect(delta.mock.calls.flat()).toEqual(['A','B']);
    expect(done).toHaveBeenCalledOnce();
  } finally { restore.mockRestore(); }
});
