import { afterEach, expect, it, vi } from 'vitest';
import { getChatModelConfig, pickCustomChatModel } from './chatModelRouting';
import { cloudApi, SJTU_MODEL_URL, saveZhiyuanOverrides, streamCloudChat, type ZhiyuanLocalOverrides } from './cloud/cloudApi';

afterEach(() => {
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

const custom: ZhiyuanLocalOverrides = {
  baseUrl: 'https://custom.example/v1',
  apiKey: 'custom-test-key',
  accessPin: '',
  customModel: 'text-model',
  contextWindowTokens: 900_000,
  modelIds: ['text-model', 'reasoner-model', 'image-model'],
  modelCatalog: [
    {id:'text-model',supports_vision:false,supports_reasoning:false},
    {id:'reasoner-model',supports_vision:false,supports_reasoning:true},
    {id:'image-model',supports_vision:true,supports_reasoning:false},
  ],
};

it('keeps the text model regardless of wording and honors vision capability', () => {
  expect(pickCustomChatModel(custom, '你好', false)).toBe('text-model');
  expect(pickCustomChatModel(custom, '请逐步推导结果', false)).toBe('text-model');
  expect(pickCustomChatModel(custom, '请逐步推导图中公式', true)).toBe('image-model');
});

it('uses each selected gateway with its own credentials after changing the active provider', async () => {
  saveZhiyuanOverrides(custom);
  saveZhiyuanOverrides({baseUrl:SJTU_MODEL_URL,apiKey:'sjtu-test-key',accessPin:'test-pin'});
  const request = vi.fn(async (_url: string, _init?: RequestInit) => new Response('data: {"type":"done"}\n\n'));
  const session = vi.fn(async (_init?: RequestInit) => Response.json({ok:true}));
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => url === './api/v1/session' ? session(init) : request(url,init));
  const messages = [{role:'user' as const,content:'你好'}];
  const payload = {messages,archetype:'forge' as const,channel:'auto' as const,pack_id:'test-pack'};
  await streamCloudChat({...payload,model:'image-model'}, {}, undefined, getChatModelConfig({source:'custom',model:'image-model'}));
  await streamCloudChat(payload, {}, undefined, getChatModelConfig({source:'sjtu',channel:'auto'}));
  if (import.meta.env.VITE_YANSI_VISITOR_SESSIONS === '1') {
    expect(session).toHaveBeenCalledOnce();
    expect(session.mock.calls[0][0]?.headers).toEqual({'X-Access-Pin':'test-pin'});
  }
  expect(request).toHaveBeenCalledTimes(2);
  expect(request).toHaveBeenNthCalledWith(1, './api/v1/chat/stream', expect.objectContaining({
    headers: expect.objectContaining({'X-Zhiyuan-Base-Url':custom.baseUrl,'X-Zhiyuan-Key':'custom-test-key','X-Access-Pin':'test-pin'}),
    body: expect.stringContaining('"custom_context_window_tokens":900000'),
  }));
  expect(request).toHaveBeenNthCalledWith(2, './api/v1/chat/stream', expect.objectContaining({
    headers: expect.objectContaining({'X-Zhiyuan-Base-Url':SJTU_MODEL_URL,'X-Zhiyuan-Key':'sjtu-test-key'}),
  }));
});

it('keeps model keys off ordinary APIs and respects the chosen model draft', async () => {
  saveZhiyuanOverrides({...custom, accessPin:'test-pin'});
  const calls = new Map<string, Headers>();
  vi.stubGlobal('fetch', async (url:string, init: RequestInit) => {
    calls.set(url, new Headers(init.headers));
    return Response.json({});
  });
  await cloudApi.listTodos();
  await cloudApi.getForgeTasks();
  await cloudApi.getAuthStatus();
  for (const path of ['/todos','/forge/tasks','/auth/status']) {
    const headers = calls.get('./api/v1'+path)!;
    expect(headers.get('X-Access-Pin')).toBe('test-pin');
    expect(headers.has('X-Zhiyuan-Key')).toBe(false);
    expect(headers.has('X-Zhiyuan-Base-Url')).toBe(false);
  }
  await cloudApi.models({...custom, accountManaged:true});
  expect(calls.get('./api/v1/models')?.get('X-Yansi-Account-Model')).toBe('1');
  expect(calls.get('./api/v1/models')?.has('X-Zhiyuan-Key')).toBe(false);
  await cloudApi.models(custom);
  expect(calls.get('./api/v1/models')?.get('X-Zhiyuan-Key')).toBe(custom.apiKey);
  expect(calls.get('./api/v1/models')?.has('X-Yansi-Account-Model')).toBe(false);
});
