import { describe, expect, it, vi } from 'vitest';
import { copyText } from './clipboard';
import {
  applyServerUsage,
  getUsageState,
  resetUsageStoreForTest,
} from './usageTracker';
import {
  cloudApi,
  cloudChatHistory,
  decodePackFromShareParam,
  encodePackToShareParam,
  extractZhiyuanKeyFromNotice,
  streamCloudChat,
  type YanSiModePack,
} from './cloudApi';
import {
  getCloudState,
  selectForgePreset,
  selectForgeTask,
  setCloudArchetype,
  setCloudPacks,
} from './cloudStore';

describe('YanSi Cloud Web helpers', () => {
  it('establishes one anonymous cookie session before parallel production requests', async () => {
    vi.stubEnv('VITE_YANSI_VISITOR_SESSIONS', '1');
    let finishSession!: (response: Response) => void;
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      if (String(input).endsWith('/session')) {
        return new Promise<Response>(resolve => { finishSession = resolve; });
      }
      return Promise.resolve(new Response('{}', { status: 200 }));
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const parallel = Promise.all([cloudApi.modules(), cloudApi.getDotStatus()]);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledWith('./api/v1/session', { method: 'POST', credentials: 'same-origin' });
      finishSession(new Response('{}', { status: 200 }));
      await parallel;
      expect(fetchMock.mock.calls.map(([input]) => input)).toEqual([
        './api/v1/session', './api/v1/modules', './api/v1/dot/status',
      ]);
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  });
  it('extracts SJTU Zhiyuan-1 key from pasted 交我办 notification text', () => {
    const notice = '【上海交大致远一号】您的访问令牌已生成：sk-MockNoticeKey9876543210 请妥善保管并在校内访问。';
    expect(extractZhiyuanKeyFromNotice(notice)).toBe('sk-MockNoticeKey9876543210');
    expect(extractZhiyuanKeyFromNotice('无密钥文本')).toBeNull();
  });

  it('round-trips YanSiModePack to URL-safe share param with Unicode preserved', () => {
    const sample: YanSiModePack = {
      id: 'sjtu-ctrl-lab',
      name: '自控课程设计积木',
      discipline: '机动/电院',
      badge: 'PID × Typst',
      description: '专注根轨迹与阶跃超调分析',
      default_archetype: 'forge',
      default_channel: 'reasoning',
      system_prompt: '输出严格单位与阻尼比公式',
      capabilities: {
        rag_default: true,
        research_mcp: false,
        github_mcp: true,
        sandbox_plot: true,
        reviewer_arena: false,
        citation_strict: true,
      },
      quick_prompts: ['推导超调量'],
    };

    const encoded = encodePackToShareParam(sample);
    expect(encoded).not.toContain('+');
    expect(encoded).not.toContain('/');
    const decoded = decodePackFromShareParam(encoded);
    expect(decoded).not.toBeNull();
    expect(decoded?.name).toBe('自控课程设计积木');
    expect(decoded?.capabilities.sandbox_plot).toBe(true);
    expect(decoded?.default_archetype).toBe('forge');
  });

  it('falls back to document.execCommand when navigator.clipboard is unavailable on plain HTTP EIP', async () => {
    const execMock = vi.fn().mockReturnValue(true);
    const origClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    const origExec = (document as unknown as { execCommand?: unknown }).execCommand;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    (document as unknown as { execCommand: typeof execMock }).execCommand = execMock;

    try {
      const ok = await copyText('http://123.45.67.89/?pack=abc');
      expect(ok).toBe(true);
      expect(execMock).toHaveBeenCalledWith('copy');
    } finally {
      if (origClipboard) Object.defineProperty(navigator, 'clipboard', origClipboard);
      if (origExec) (document as unknown as { execCommand: unknown }).execCommand = origExec;
    }
  });

  it('streams meta, tool, delta, and done SSE events via streamCloudChat', async () => {
    const encoder = new TextEncoder();
    const sseBody = [
      'data: {"type":"meta","model":"deepseek-chat","channel":"chat","archetype":"forge","pack_id":"standard-general","pack_name":"标准","rag_mode":"siliconflow","citations":[]}\n\n',
      'data: {"type":"tool","server_id":"preset-research-mcp","server_name":"科研检索 MCP","tool":"search_papers","ok":true,"duration_ms":12,"summary":"命中 2 篇"}\n\n',
      'data: {"type":"delta","text":"结论如下"}\n\n',
      'data: {"type":"artifact","markdown":"\\n\\n![chart](./api/v1/artifacts/demo.png)"}\n\n',
      'data: {"type":"done"}\n\n',
    ];
    const stream = new ReadableStream({
      start(controller) {
        sseBody.forEach(chunk => controller.enqueue(encoder.encode(chunk)));
        controller.close();
      },
    });
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValue(new Response(stream, { status: 200 }));

    const seenTools: string[] = [];
    let delta = '';
    let artifact = '';
    let finished = false;
    try {
      await streamCloudChat(
        {
          messages: [{ role: 'user', content: 'LoRA' }],
          archetype: 'forge',
          channel: 'reasoning',
          pack_id: 'standard-general',
        },
        {
          onTool: evt => seenTools.push(String(evt.tool || '')),
          onDelta: txt => {
            delta += txt;
          },
          onArtifact: md => {
            artifact += md;
          },
          onDone: () => {
            finished = true;
          },
        },
      );
      expect(seenTools).toEqual(['search_papers']);
      expect(delta).toBe('结论如下');
      expect(artifact).toContain('demo.png');
      expect(finished).toBe(true);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('keeps streamed text and reports a disconnect when no terminal event arrives', async () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValue(new Response('data: {"type":"delta","text":"半截回答"}\n\n'));
    const onDelta = vi.fn();
    const onError = vi.fn();
    const onDone = vi.fn();
    try {
      await streamCloudChat({
        messages: [{ role: 'user', content: '继续' }],
        archetype: 'companion',
        channel: 'chat',
        pack_id: 'standard-general',
      }, { onDelta, onError, onDone });
      expect(onDelta).toHaveBeenCalledWith('半截回答');
      expect(onError).toHaveBeenCalledWith(expect.stringContaining('提前结束'));
      expect(onDone).not.toHaveBeenCalled();
    } finally {
      globalThis.fetch = originalFetch;
    }
  });

  it('switches Dot/Forge archetypes and keeps forge archetype when picking forge presets', () => {
    const companionPack: YanSiModePack = {
      id: 'companion-preset',
      name: '课业辅导',
      discipline: '通用',
      badge: '伴学',
      description: 'desc',
      default_archetype: 'companion',
      default_channel: 'chat',
      system_prompt: 'prompt',
      capabilities: {
        rag_default: false,
        research_mcp: false,
        github_mcp: false,
        sandbox_plot: false,
        reviewer_arena: false,
        citation_strict: false,
      },
      quick_prompts: [],
    };
    setCloudPacks([companionPack]);
    setCloudArchetype('forge');
    selectForgePreset(companionPack);
    expect(getCloudState().activePackId).toBe('companion-preset');
    expect(getCloudState().archetype).toBe('forge');
    selectForgeTask('forge-unit-1');
    expect(getCloudState().activeForgeTaskId).toBe('forge-unit-1');
    setCloudArchetype('companion');
    expect(getCloudState().archetype).toBe('companion');
    expect(getCloudState().channel).toBe('chat');
  });

  it('flushes trailing unterminated SSE frame at end of stream', async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode('data: {"type":"delta","text":"尾部"}\n\n'));
        controller.enqueue(encoder.encode('data: {"type":"done"}'));
        controller.close();
      },
    });
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn().mockResolvedValue(new Response(stream, { status: 200 }));
    let delta = '';
    let done = false;
    try {
      await streamCloudChat(
        { messages: [{ role: 'user', content: 'hi' }], archetype: 'companion', channel: 'chat', pack_id: 'standard-general' },
        {
          onDelta: t => { delta += t; },
          onDone: () => { done = true; },
        },
      );
      expect(delta).toBe('尾部');
      expect(done).toBe(true);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('uses local calendar date and keeps getUsageState side-effect free across day rollover', () => {
    resetUsageStoreForTest();
    applyServerUsage({
      date: '1999-12-31',
      requests_today: 3,
      prompt_tokens_today: 50,
      completion_tokens_today: 50,
      total_tokens_today: 100,
      daily_token_quota: 200_000,
    });
    const rawBefore = localStorage.getItem('yansi-usage-quota-v1');
    const snap = getUsageState();
    const rawAfter = localStorage.getItem('yansi-usage-quota-v1');
    expect(snap.totalTokensToday).toBe(0);
    expect(rawAfter).toBe(rawBefore);
  });
});

it('preserves early goals, embedded files and the newest constraint', () => {
  const long = '原目标' + '甲'.repeat(35000) + '/api/v1/artifacts/report.xlsx ' + '乙'.repeat(35000) + '只要三月';
  const history = cloudChatHistory([{role:'user', content:long}, ...Array.from({length:175}, () => ({role:'user' as const, content:'继续'})), {role:'user', content:long+'。'}]);
  expect(history.length).toBeLessThanOrEqual(160);
  expect(history[0].content).toContain('原目标');
  expect(history[0].content).toContain('report.xlsx');
  expect(history.at(-1)?.content).toContain('只要三月。');
});
