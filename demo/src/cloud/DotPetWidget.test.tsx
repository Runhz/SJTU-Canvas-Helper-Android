import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import 'fake-indexeddb/auto';
import { DotPetWidget } from './DotPetWidget';
import { DotMemorySettingsModal } from './DotMemorySettingsModal';
import { ThemeInkToggle } from '../ThemeInkToggle';
import {
  consumePendingForgeHandoff,
  emitDotPatrolState,
  emitDotReact,
  getCloudState,
  dismissDotBriefing,
  refreshDotBriefings,
  refreshCloudHealth,
  refreshDotHandoffs,
  refreshDotStatus,
  selectCloudPack,
} from './cloudStore';
import type { DotHandoff, YanSiModePack } from './cloudApi';
import { listConversations } from '../chatHistory';
import { pullAndMergeAccountSync } from './accountSync';
import { chatJob } from '../chatSession';
import { ForgeWorkspace } from './ForgeWorkspace';

afterEach(cleanup);

describe('Minimalist Dot popup, Settings memory editing, and Day/Night ink toggle', () => {
  it('renders minimalist Dot popup without scrollbar clutter or memory tab and moves handoff to top-right', () => {
    const forgeListener = vi.fn();
    window.addEventListener('yansi-open-forge', forgeListener);

    try {
      render(<DotPetWidget scope="unit-dot" activePageLabel="课程 · 自动控制" offlineReminderCount={2} />);

      const petBtn = screen.getByRole('button', { name: /打开涵鹿/ });
      expect(petBtn.className).toContain('dot-pet-state-unread');

      fireEvent.click(petBtn);
      expect(screen.getByRole('dialog', { name: '砚思 · 涵鹿私人助理浮窗' })).toBeTruthy();

      // Memory tab, context banner, and old bottom handoff prompt are removed from Dot popup
      expect(screen.queryByRole('tab', { name: '记忆' })).toBeNull();
      expect(screen.queryByText(/正在浏览/)).toBeNull();
      expect(screen.queryByText(/重型推导/)).toBeNull();

      // The top-right action waits for a goal instead of leaving the popup or starting a job.
      fireEvent.click(screen.getByRole('button', { name: '转交砚思处理' }));
      expect(forgeListener).not.toHaveBeenCalled();
      expect(consumePendingForgeHandoff()).toBeNull();
      expect(screen.getByRole('alert').textContent).toContain('先写下要交给砚思的任务');
      expect(screen.getByRole('dialog', { name: '砚思 · 涵鹿私人助理浮窗' })).toBeTruthy();
    } finally {
      window.removeEventListener('yansi-open-forge', forgeListener);
    }
  });

  it('edits a sent companion message, forks from the reply, and preserves both chat records', async () => {
    const openConversation = vi.fn();
    const scope = 'companion-message-actions';
    const view = render(<DotPetWidget scope={scope} activePageLabel="课程工作台" onOpenConversation={openConversation} />);
    fireEvent.click(screen.getByRole('button', { name: /打开涵鹿/ }));
    fireEvent.change(screen.getByRole('textbox', { name: '向涵鹿发消息' }), { target: { value: '原始问题' } });
    fireEvent.click(screen.getByRole('button', { name: '发送给涵鹿' }));
    const edit = await screen.findByRole('button', { name: '编辑并重发涵鹿消息' });
    expect(edit.parentElement?.previousElementSibling?.classList.contains('yansi-dot-msg-bubble')).toBe(true);
    expect(edit.closest('.yansi-dot-msg.user')?.querySelectorAll('button')).toHaveLength(1);
    fireEvent.click(edit);
    fireEvent.change(screen.getByRole('textbox', { name: '编辑涵鹿消息' }), { target: { value: '修改后问题' } });
    fireEvent.click(screen.getByRole('button', { name: '重新发送' }));
    expect(await screen.findByText('修改后问题')).toBeTruthy();
    expect(screen.queryByText('原始问题')).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: '从此处分支涵鹿对话' }));
    await waitFor(() => expect(openConversation).toHaveBeenCalledTimes(1));
    const records = await listConversations(scope);
    expect(records).toHaveLength(2);
    expect(records.every(row => row.payload.args.cloudArchetype === 'companion' && row.messages[0].content === '修改后问题')).toBe(true);
    expect(records.some(row => row.id === openConversation.mock.calls[0][0] && row.messages.length === 2)).toBe(true);
    view.unmount();
    render(<DotPetWidget scope={scope} activePageLabel="课程工作台" onOpenConversation={openConversation} />);
    fireEvent.click(screen.getByRole('button', { name: /打开涵鹿/ }));
    expect(await screen.findByText('修改后问题')).toBeTruthy();
    expect((await listConversations(scope)).map(row => row.id)).toEqual(records.map(row => row.id));
  });

  it('shows the report directly with a single collapse control', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/dot/status')) {
        return new Response(
          JSON.stringify({
            edition: 'live',
            config: { enabled: true, interval_minutes: 30, watch_topics: ['LoRA 消融'], last_run_at: 1, next_run_at: 2 },
            cached_assignments_count: 1,
            unread_count: 1,
            latest_unread: {
              id: 'dg-test-1',
              created_at: 1,
              trigger: 'chat_request',
              title: '涵鹿即时巡检结果',
              summary: '扫描到 1 项待核对的实验指标。',
              highlights: ['指标 A 待确认'],
              sources: ['涵鹿'],
              read: false,
              forge_handoff_prompt: '核对指标 A',
            },
            digests: [],
            memories: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response(JSON.stringify({ status: 'ok', service: 'yansi', edition: 'live', server_has_zhiyuan_key: false, sandbox_mode: 'mock', requires_pin: false, modules: [], module_summary: { loaded_count: 0, total_count: 0, estimated_plugin_memory_mb: 0 }, rag: { config: { mode: 'off', provider: 'siliconflow', endpoint_url: '', has_api_key: false, dataset_id: '', upsert_url: '', top_k: 4 }, module: { name: 'rag', title: 'RAG', description: '', status: 'UNLOADED', enabled: false, memory_mb: 0, driver: '', details: '' }, seed_chunks_in_memory: 0 } }), { status: 200 });
    }) as typeof fetch;

    try {
      await refreshCloudHealth();
      await refreshDotStatus();

      render(<DotPetWidget scope="unit-collapse" activePageLabel="砚思" />);
      fireEvent.click(screen.getByRole('button', { name: /打开涵鹿/ }));

      expect(document.querySelectorAll('.companion-sprite')).toHaveLength(1);
      const inbox = screen.getByRole('button', {name:/巡检报告/});
      expect(inbox.getAttribute('aria-expanded')).toBe('true');
      fireEvent.click(inbox);
      expect(inbox.getAttribute('aria-expanded')).toBe('false');
      fireEvent.click(inbox);
      const report = screen.getByRole('article', {name:'涵鹿即时巡检结果'});
      expect(report.closest('.yansi-dot-popup-body')).toBeNull();
      expect(report.querySelector('details')).toBeNull();
      expect(report.textContent).toContain('扫描到 1 项待核对的实验指标。');
      fireEvent.click(screen.getByRole('button',{name:/切换伴学形象/}));
      expect(screen.getByText('伴学形象')).toBeTruthy();
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('allows viewing and inline-editing Dot memories inside Settings modal', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = (init?.method || 'GET').toUpperCase();
      if (url.endsWith('/api/v1/healthz')) {
        return new Response(
          JSON.stringify({
            status: 'ok',
            service: 'yansi',
            edition: 'live',
            server_has_zhiyuan_key: false,
            sandbox_mode: 'mock',
            requires_pin: false,
            modules: [],
            module_summary: { loaded_count: 0, total_count: 0, estimated_plugin_memory_mb: 0 },
            rag: {
              config: { mode: 'off', provider: 'siliconflow', endpoint_url: '', has_api_key: false, dataset_id: '', upsert_url: '', top_k: 4 },
              module: { name: 'rag', title: 'RAG', description: '', status: 'UNLOADED', enabled: false, memory_mb: 0, driver: '', details: '' },
              seed_chunks_in_memory: 0,
            },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/dot/status')) {
        return new Response(
          JSON.stringify({
            edition: 'live',
            config: { enabled: true, interval_minutes: 30, watch_topics: ['离散数学实验'], last_run_at: 0, next_run_at: 0 },
            cached_assignments_count: 0,
            unread_count: 0,
            latest_unread: null,
            digests: [],
            memories: [{ id: 'mem-1', kind: 'memory', content: '图表默认高对比黑白', source: '设置', created_at: 1 }],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/v1/dot/memory/mem-1') && method === 'PATCH') {
        const body = JSON.parse(String(init?.body || '{}'));
        return new Response(
          JSON.stringify({
            ok: true,
            item: { id: 'mem-1', kind: 'memory', content: body.content, source: '设置', created_at: 1 },
            status: {
              edition: 'live',
              config: { enabled: true, interval_minutes: 30, watch_topics: ['离散数学实验'], last_run_at: 0, next_run_at: 0 },
              cached_assignments_count: 0,
              unread_count: 0,
              latest_unread: null,
              digests: [],
              memories: [{ id: 'mem-1', kind: 'memory', content: body.content, source: '设置', created_at: 1 }],
            },
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    try {
      await refreshCloudHealth();
      await refreshDotStatus();

      render(<DotMemorySettingsModal />);
      expect(screen.getByText('图表默认高对比黑白')).toBeTruthy();

      fireEvent.click(screen.getByRole('button', { name: '编辑记忆 图表默认高对比黑白' }));
      const input = screen.getByLabelText('修改记忆 图表默认高对比黑白') as HTMLInputElement;
      fireEvent.change(input, { target: { value: '图表默认采用高对比灰度与三线表' } });
      fireEvent.click(screen.getByRole('button', { name: '保存修改' }));

      await waitFor(() => {
        expect(screen.getByText('图表默认采用高对比灰度与三线表')).toBeTruthy();
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('reacts visually on top-right Dot pet when Yansi saves a memory', () => {
    render(<DotPetWidget scope="unit-react" activePageLabel="砚思" />);

    act(() => {
      emitDotReact('memory_saved', '已存入涵鹿记忆');
    });

    const petBtn = screen.getByRole('button', { name: /打开涵鹿私人助理浮窗/ });
    expect(petBtn.className).toContain('dot-pet-state-memory_saved');
    expect(screen.getByText('已存入涵鹿记忆')).toBeTruthy();
  });

  it('keeps main assistant archetype locked to forge even when selecting packs', () => {
    const mockPack: YanSiModePack = {
      id: 'unit-pack',
      name: '数学推演',
      discipline: '数理',
      badge: 'TeX',
      description: 'desc',
      default_archetype: 'companion',
      default_channel: 'reasoning',
      system_prompt: 'prompt',
      capabilities: {
        rag_default: true,
        research_mcp: false,
        github_mcp: false,
        sandbox_plot: true,
        reviewer_arena: false,
        citation_strict: true,
      },
      quick_prompts: [],
    };
    selectCloudPack(mockPack);
    expect(getCloudState().archetype).toBe('forge');
  });

  it('toggles light and dark appearance via ThemeInkToggle', () => {
    const onChange = vi.fn();
    render(<ThemeInkToggle resolved="light" onChange={onChange} />);

    const btn = screen.getByRole('button', { name: '切换为夜间松烟模式' });
    fireEvent.click(btn);
    expect(onChange).toHaveBeenCalledWith('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('activates patrolling state class when emitDotPatrolState fires', () => {
    render(<DotPetWidget scope="unit-patrol" activePageLabel="砚思" />);
    const petBtn = screen.getByRole('button', { name: /打开涵鹿私人助理浮窗/ });
    expect(petBtn.className).toContain('dot-pet-state-idle');

    act(() => {
      emitDotPatrolState(true);
    });
    expect(petBtn.className).toContain('dot-pet-state-patrolling');

    act(() => {
      emitDotPatrolState(false);
    });
    expect(petBtn.className).toContain('dot-pet-state-idle');
  });

  it('shows RAG indexing status badges and patrol logs in Settings modal', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/v1/healthz')) {
        return new Response(
          JSON.stringify({
            status: 'ok',
            service: 'yansi',
            edition: 'live',
            server_has_zhiyuan_key: false,
            sandbox_mode: 'mock',
            requires_pin: false,
            modules: [],
            module_summary: { loaded_count: 0, total_count: 0, estimated_plugin_memory_mb: 0 },
            rag: {
              config: { mode: 'off', provider: 'siliconflow', endpoint_url: '', has_api_key: false, dataset_id: '', upsert_url: '', top_k: 4 },
              module: { name: 'rag', title: 'RAG', description: '', status: 'UNLOADED', enabled: false, memory_mb: 0, driver: '', details: '' },
              seed_chunks_in_memory: 0,
            },
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/dot/status')) {
        return new Response(
          JSON.stringify({
            edition: 'live',
            config: { enabled: true, interval_minutes: 30, watch_topics: [], last_run_at: 0, next_run_at: 0 },
            cached_assignments_count: 0,
            unread_count: 0,
            latest_unread: null,
            digests: [],
            rag_memory_count: 1,
            memories: [
              { id: 'mem-vec-1', kind: 'memory', content: '公式附带量纲检验', source: '设置', created_at: 1, rag_indexed: true, vectorized: true },
            ],
            patrol_logs: [
              { id: 'log-1', created_at: 1733280000000, trigger: 'auto_schedule', summary: '扫描课表与统一 RAG 记忆库' },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    try {
      await refreshCloudHealth();
      await refreshDotStatus();
      render(<DotMemorySettingsModal />);
      expect(screen.getByText('RAG 语义向量')).toBeTruthy();
      expect(screen.getByText('扫描课表与统一 RAG 记忆库')).toBeTruthy();
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('edits a streamed proposal, confirms once, and opens the completed conversation with its file', async () => {
    const id = 'handoff-ui-acceptance';
    const conversationId = `yansi-${id}`;
    const clock=Date.now();
    const pending: DotHandoff = {
      id, task_id: id, title: '矩阵计算报告', summary: '核对特征值后导出 Markdown',
      compiled_prompt: '计算矩阵特征值', expected_tools: ['Python 计算沙箱', '文件导出'],
      status: 'pending_confirm', phase: '等待确认', read: true, created_at: clock, updated_at: clock,
    };
    const initialConversation = {
      id:conversationId,title:pending.title,source:'handoff',createdAt:clock,updatedAt:clock+10,
      payload:{mode:'agent',args:{cloudArchetype:'forge'}},messages:[{role:'user' as const,content:'计算并保留六位有效数字'}],
      turns:[{id,messageIndex:0,payload:{mode:'agent',args:{}},status:'open' as const,createdAt:clock}],
      handoff:{id,status:'running' as const},interrupted:true,readMode:'relevant',draft:'',
    };
    let stream!:ReadableStreamDefaultController<Uint8Array>;
    const encoder=new TextEncoder();
    let latest: DotHandoff | undefined;
    const open = vi.fn();
    const confirm = vi.fn();
    const originalFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/healthz')) return Response.json({ status: 'ok' });
      if (url.endsWith('/chat/stream')) {
        latest = pending;
        return new Response(`data: ${JSON.stringify({ type: 'handoff_proposal', proposal: pending })}\n\n` +
          'data: {"type":"delta","text":"提案已起草。"}\n\ndata: {"type":"done"}\n\n');
      }
      if (url.endsWith(`/handoffs/${id}/confirm`)) {
        confirm(JSON.parse(String(init?.body)).compiled_prompt);
        latest = { ...pending, status: 'running', phase: '正在 Python 沙箱验算', updated_at: clock+10,
          conversation_id:conversationId,conversation:initialConversation };
        return Response.json(latest);
      }
      if(url.includes(`/handoffs/${id}/events?`)) {
        return new Response(new ReadableStream({start(controller){stream=controller}}),{headers:{'X-Yansi-Chat-Status':'running'}});
      }
      if(url.endsWith('/forge/tasks'))return Response.json({tasks:[]});
      if (url.endsWith('/dot/handoffs')) return Response.json({ handoffs: latest ? [latest] : [] });
      if (url.endsWith(`/handoffs/${id}`)) return Response.json(latest);
      if (url.endsWith(`/handoffs/${id}/read`)) return Response.json({ ...latest, read: true, updated_at: clock+40 });
      return Response.json({});
    }) as typeof fetch;

    try {
      await refreshCloudHealth();
      render(<><DotPetWidget scope="a2a-ui" activePageLabel="课程" onOpenConversation={open} />
        <ForgeWorkspace scope="a2a-ui" onToggleDrawer={()=>{}} onOpenStudio={()=>{}} onSendToDot={()=>{}} onOpenConversation={open}/></>);
      fireEvent.click(screen.getByRole('button', { name: /打开涵鹿/ }));
      fireEvent.change(screen.getByRole('textbox', { name: '向涵鹿发消息' }), { target: { value: '帮我计算并导出报告' } });
      fireEvent.click(screen.getByRole('button', { name: '发送给涵鹿' }));
      const proposal = await screen.findByRole('article', { name: /^确认派单/ });
      const proposalDetails = proposal.querySelector('details')!;
      expect(proposalDetails.open).toBe(false);
      fireEvent.click(proposalDetails.querySelector('summary')!);
      const button = within(proposal).getByRole('button', { name: '确认交给砚思（后台执行）' });
      expect(confirm).not.toHaveBeenCalled();
      fireEvent.click(screen.getByText('查看或编辑任务提示词'));
      fireEvent.change(screen.getByRole('textbox', { name: '任务提示词' }), { target: { value: '计算并保留六位有效数字' } });
      fireEvent.click(button);
      await waitFor(()=>expect(screen.getByLabelText('活跃派单').textContent).toContain('正在 Python 沙箱验算'));
      expect(document.querySelector('.yansi-dot-pet-btn')?.getAttribute('data-work')).toBe('running');
      expect(confirm).toHaveBeenCalledExactlyOnceWith('计算并保留六位有效数字');
      await waitFor(async()=>expect((await listConversations('a2a-ui')).find(row=>row.id===conversationId)?.handoff?.status).toBe('running'));
      const queueItem = screen.getByRole('article', { name: /^涵鹿派单 · 砚思执行中/ });
      const queueDetails = queueItem.querySelector('details')!;
      expect(queueDetails.open).toBe(false);
      fireEvent.click(queueDetails.querySelector('summary')!);
      expect(within(queueItem).getByRole('button',{name:/进入对话/})).toBeTruthy();
      await vi.waitFor(()=>expect(stream).toBeTruthy());
      await act(async()=>stream.enqueue(encoder.encode('id: 1\ndata: {"type":"delta","text":"正在实时分析矩阵"}\n\n')));
      await vi.waitFor(()=>expect(chatJob(conversationId)?.row.messages.at(-1)?.content).toBe('正在实时分析矩阵'));
      latest = {
        ...pending, status: 'completed', phase: '砚思已交付', updated_at: clock+30, read: false,
        conversation_id: conversationId, result_summary: '特征值为 2 和 5',
        artifacts: [{ label: '下载报告', url: './api/v1/artifacts/matrix.md' }],
        conversation: {
          ...initialConversation, handoff:{id,status:'completed'},
          updatedAt: clock+30,
          messages: [{ role: 'user', content: '计算并保留六位有效数字' }, { role: 'assistant', content: '特征值为 2 和 5' }],
          interrupted: false, readMode: 'relevant', draft: '',
        },
      };
      await act(async()=>{stream.enqueue(encoder.encode('id: 2\ndata: {"type":"done","status":"completed"}\n\n'));stream.close()});
      await act(refreshDotHandoffs);
      const receipt=await screen.findByRole('article',{name:/^砚思已交付/});
      expect(document.querySelector('.yansi-dot-pet-btn')?.getAttribute('data-work')).toBe('idle');
      expect(receipt.closest('[data-dot-message]')).toBeTruthy();
      const receiptDetails = receipt.querySelector('details')!;
      expect(receiptDetails.open).toBe(false);
      expect(receipt.querySelector('a')?.getAttribute('href')).toBe('./api/v1/artifacts/matrix.md');
      expect(document.querySelector('.yansi-dot-handoff-list')).toBeNull();
      fireEvent.click(screen.getByLabelText('活跃派单').querySelector('button:last-child')!);
      await waitFor(()=>expect(screen.queryByLabelText('活跃派单')).toBeNull());
      expect(screen.getByRole('article',{name:/^砚思已交付/})).toBeTruthy();
      fireEvent.click(receiptDetails.querySelector('summary')!);
      fireEvent.click(within(receipt).getByRole('button', { name: /在砚思主屏查看完整推演/ }));
      await waitFor(() => expect(open).toHaveBeenCalledWith(conversationId));
      expect((await listConversations('a2a-ui')).find(row => row.id === conversationId)?.messages[1]?.content).toBe('特征值为 2 和 5');
    } finally {
      cleanup();
      latest = undefined;
      await refreshDotHandoffs();
      globalThis.fetch = originalFetch;
    }
  });

  it('restores a long cloud timeline with references and searches beyond the first rendered page', async () => {
    const records=Array.from({length:145},(_,index)=>({id:`timeline-${index}`,role:'user',content:index===1?'早期蓝色矩阵':`较新话题 ${index}`,createdAt:index+1}));
    const api=vi.spyOn(globalThis,'fetch').mockImplementation(async input=>{
      if(String(input).endsWith('/account/sync'))return Response.json({conversations:[{
        id:'dot-main:timeline-restored',source:'companion',title:'涵鹿主对话',createdAt:1,updatedAt:200,
        messages:[...records,{id:'receipt-restored',role:'assistant',content:'已交付摘要',createdAt:146,handoffRef:{id:'handoff-old',kind:'receipt'}}],
      }]});
      return Response.json({});
    });
    try{
      await pullAndMergeAccountSync('timeline-restored');
      render(<DotPetWidget scope="timeline-restored" activePageLabel="课程"/>);
      fireEvent.click(screen.getByRole('button',{name:/打开涵鹿/}));
      await screen.findByText('较新话题 144');
      expect(screen.queryByText('早期蓝色矩阵')).toBeNull();
      fireEvent.click(screen.getByRole('button',{name:'涵鹿记录'}));
      fireEvent.change(screen.getByRole('textbox',{name:'搜索涵鹿历史'}),{target:{value:'蓝色矩阵'}});
      fireEvent.click(screen.getByRole('button',{name:/早期蓝色矩阵/}));
      expect(await screen.findByText('早期蓝色矩阵')).toBeTruthy();
      const [main]=await listConversations('timeline-restored');
      expect(main.messages).toHaveLength(146);
      expect(main.messages.at(-1)?.handoffRef).toEqual({id:'handoff-old',kind:'receipt'});
    }finally{api.mockRestore()}
  });

  it('does not bring an ignored reminder back after a stale refresh', async ()=>{
    const reminder={id:'dot-poll-race',title:'已忽略的公告',summary:'测试',kind:'announcement'};
    const api=vi.spyOn(globalThis,'fetch').mockImplementation(async()=>Response.json({briefings:[reminder]}));
    try{
      await refreshDotBriefings();
      expect(getCloudState().dotBriefings.some(row=>row.id===reminder.id)).toBe(true);
      await dismissDotBriefing(reminder.id);
      await refreshDotBriefings();
      expect(getCloudState().dotBriefings.some(row=>row.id===reminder.id)).toBe(false);
    }finally{api.mockRestore()}
  });
});
