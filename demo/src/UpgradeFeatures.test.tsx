import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('./CanvasWater', () => ({ createCanvasWater: () => ({ setFill: vi.fn(), impulse: vi.fn(), dispose: vi.fn() }) }));
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import App from './App';
import { deleteConversation, newConversation, saveConversation } from './chatHistory';
import { forgetChat, sourceJob } from './chatSession';
import { SidebarWidgets } from './SidebarWidgets';
import { TextSelectionBar } from './TextSelectionBar';
import { AiChat } from './AiChat';
import { Modal } from './Modal';
import { CloudResearchStudio } from './cloud/CloudResearchStudio';
import { DotMemorySettingsModal } from './cloud/DotMemorySettingsModal';
import { CloudSandboxPanel } from './cloud/CloudSandboxPanel';
import { ZhiyuanConfigModal } from './cloud/ZhiyuanConfigModal';
import { RealDataConnectModal } from './cloud/RealDataConnectModal';
import { RealWebRecordingsPanel } from './cloud/RealWebRecordingsPanel';
import { DotMiniChat } from './cloud/DotMiniChat';
import DocumentReader from './DocumentReader';
import { ProfileAvatar } from './ProfileAvatar';
import { deletePlaybook, loadPlaybooks, savePlaybook } from './cloud/playbooks';
import { recordLocalUsage, resetUsageStoreForTest } from './cloud/usageTracker';
import {
  consumePendingForgeHandoff,
  getCloudState, workspaceScope,
  pulseDotBriefings,
  refreshAuthStatus,
  refreshCloudHealth,
  refreshDotStatus,
  setCloudFocusSilent,
  setCloudPacks,
  setExperienceMode,
} from './cloud/cloudStore';

beforeEach(() => {
  localStorage.clear();
  resetUsageStoreForTest();
  window.scrollTo = vi.fn();
  setCloudFocusSilent(false);
  Object.defineProperty(window, 'innerWidth', { value: 1280, configurable: true });
  Object.defineProperty(window, 'innerHeight', { value: 800, configurable: true });
});

afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

describe('Sidebar widgets (2, 3, 4 only), Playbooks, Selection bar & One-click Demo', () => {
  it('opens the assistant first for a fresh production visitor', () => {
    vi.stubEnv('VITE_YANSI_VISITOR_SESSIONS', '1');
    try {
      const view = render(<App forceWebRail />);
      const aside = view.container.querySelector('.yansi-web-rail') as HTMLElement;
      expect(within(aside).getByRole('button', { name: '砚思' }).getAttribute('aria-current')).toBe('page');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('renders only DDL (#2), Focus timer (#3), and Async strip (#4) without #1 quick-note', async () => {
    const onOpenDeadline = vi.fn();
    const onOpenAsyncTask = vi.fn();
    const onOpenConversation = vi.fn();
    const onOpenApiConfig = vi.fn();
    const focusListener = vi.fn();
    window.addEventListener('yansi-focus-mode', focusListener);

    try {
      render(
        <SidebarWidgets
          scope="unit-widgets"
          nextDeadline={{
            id: 'a1',
            title: '实验 2：Socket 编程',
            courseName: '计算机网络',
            dueAt: Date.now() + 3600_000,
            overdue: false,
            urgent: true,
            label: '剩 1 小时',
          }}
          onOpenDeadline={onOpenDeadline}
          onOpenAsyncTask={onOpenAsyncTask}
          onOpenConversation={onOpenConversation}
          onOpenApiConfig={onOpenApiConfig}
        />,
      );

      // Strictly NO widget #1 (quick note to RAG)
      expect(screen.queryByPlaceholderText(/速记|RAG/)).toBeNull();
      expect(screen.queryByText(/速记入 RAG/)).toBeNull();

      // Widget #2: DDL card
      fireEvent.click(screen.getByRole('button', { name: /临近 DDL 实验 2：Socket 编程/ }));
      expect(onOpenDeadline).toHaveBeenCalledWith('a1');

      // Widget #3: Focus timer 25m -> 45m & Play syncs silent DND state
      const durBtn = screen.getByRole('button', { name: /切换专注时长/ });
      expect(durBtn.textContent).toContain('25m');
      fireEvent.click(durBtn);
      expect(durBtn.textContent).toContain('45m');
      expect(screen.getByText('45:00')).toBeTruthy();

      fireEvent.click(screen.getByRole('button', { name: '开始专注钟' }));
      expect(getCloudState().focusSilent).toBe(true);
      expect(focusListener).toHaveBeenCalled();

      // Widget #4: Async strip click opens Forge queue
      fireEvent.click(screen.getByRole('button', { name: '打开砚思异步交付' }));
      expect(onOpenAsyncTask).toHaveBeenCalled();

      // Widget #5: Usage Quota monitor updates on local usage & opens API config modal on click
      const usageBtn = screen.getByRole('button', { name: '查看或配置 AI 用量额度' });
      expect(usageBtn.textContent).toContain('用量统计');
      recordLocalUsage(2400, 600, 'deepseek-chat');
      await waitFor(() => {
        expect(screen.getByRole('button', { name: '查看或配置 AI 用量额度' }).textContent).toContain('1.50k / 200k');
      });
      fireEvent.click(usageBtn);
      expect(onOpenApiConfig).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener('yansi-focus-mode', focusListener);
    }
  });

  it('shows TextSelectionBar on readable study selection and dispatches Dot/Forge actions', async () => {
    const dotOpenSpy = vi.fn();
    const forgeOpenSpy = vi.fn();
    window.addEventListener('yansi-dot-open', dotOpenSpy);
    window.addEventListener('yansi-open-forge', forgeOpenSpy);

    const view = render(
      <div>
        <div className="detail-section">
          <p data-testid="study-text">PID 微分先行与积分限幅能够显著降低超调量。</p>
        </div>
        <TextSelectionBar />
      </div>,
    );

    try {
      const pEl = view.getByTestId('study-text');
      const textNode = pEl.firstChild!;
      const mockRange = {
        getBoundingClientRect: () => ({
          left: 200,
          top: 180,
          width: 140,
          height: 20,
          right: 340,
          bottom: 200,
          x: 200,
          y: 180,
          toJSON: () => ({}),
        }),
      };
      vi.spyOn(window, 'getSelection').mockReturnValue({
        rangeCount: 1,
        isCollapsed: false,
        anchorNode: textNode,
        toString: () => 'PID 微分先行与积分限幅',
        getRangeAt: () => mockRange as unknown as Range,
        removeAllRanges: vi.fn(),
      } as unknown as Selection);

      fireEvent.mouseUp(pEl);
      const toolbar = await waitFor(() => screen.getByRole('toolbar', { name: '划词快捷操作' }));
      expect(toolbar).toBeTruthy();

      fireEvent.click(within(toolbar).getByRole('button', { name: '涵鹿快解' }));
      expect(dotOpenSpy).toHaveBeenCalledTimes(1);

      fireEvent.mouseUp(pEl);
      const toolbar2 = await waitFor(() => screen.getByRole('toolbar', { name: '划词快捷操作' }));
      fireEvent.click(within(toolbar2).getByRole('button', { name: '砚思深研' }));
      expect(forgeOpenSpy).toHaveBeenCalledTimes(1);
      expect(consumePendingForgeHandoff()?.prompt).toContain('PID 微分先行与积分限幅');
    } finally {
      window.removeEventListener('yansi-dot-open', dotOpenSpy);
      window.removeEventListener('yansi-open-forge', forgeOpenSpy);
    }
  });

  it('persists, dedupes, and deletes reusable scientific playbooks', () => {
    const saved = savePlaybook({
      name: 'IEEE 300DPI 绘图表',
      kind: 'experiment_plot',
      prompt: '生成 300 DPI IEEE 图与 LaTeX 三线表',
      useReasoner: true,
    });
    savePlaybook({
      name: 'IEEE 300DPI 绘图表',
      kind: 'experiment_plot',
      prompt: '更新后的工作流提示词',
      useReasoner: false,
    });
    const list = loadPlaybooks();
    expect(list).toHaveLength(1);
    expect(list[0].prompt).toBe('更新后的工作流提示词');

    deletePlaybook(saved.id);
    // Remaining entry uses new id after dedupe upsert, so delete it as well
    deletePlaybook(loadPlaybooks()[0].id);
    expect(loadPlaybooks()).toHaveLength(0);
  });

  it('edits scheduled morning briefing, DDL precheck and DND routine inside Dot settings modal', async () => {
    const origFetch = globalThis.fetch;
    const configBodies: Array<Record<string, unknown>> = [];
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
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
            config: {
              enabled: true,
              interval_minutes: 30,
              watch_topics: [],
              last_run_at: 0,
              next_run_at: 0,
              morning_briefing_enabled: true,
              morning_briefing_time: '08:30',
              ddl_precheck_enabled: true,
              ddl_precheck_hours: 2,
              dnd_enabled: false,
              dnd_start: '23:00',
              dnd_end: '07:30',
              focus_silent: false,
            },
            cached_assignments_count: 0,
            unread_count: 0,
            latest_unread: null,
            digests: [],
            memories: [],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/dot/config')) {
        const parsed = JSON.parse(String(init?.body || '{}'));
        configBodies.push(parsed);
        return new Response(
          JSON.stringify({
            edition: 'live',
            config: {
              enabled: true,
              interval_minutes: 30,
              watch_topics: [],
              last_run_at: 0,
              next_run_at: 0,
              morning_briefing_enabled: true,
              morning_briefing_time: '08:30',
              ddl_precheck_enabled: true,
              ddl_precheck_hours: Number(parsed.ddl_precheck_hours || 2),
              dnd_enabled: Boolean(parsed.dnd_enabled ?? false),
              dnd_start: '23:00',
              dnd_end: '07:30',
              focus_silent: false,
            },
            cached_assignments_count: 0,
            unread_count: 0,
            latest_unread: null,
            digests: [],
            memories: [],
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

      expect(screen.getByText('定时例程与免打扰')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: '提前 6h' }));
      await waitFor(() => {
        expect(configBodies.some(b => b.ddl_precheck_hours === 6)).toBe(true);
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('shows 256MB cloud sandbox, 15-step interactive spotlight tour with unified YanSi dock, and dual-mode connector', async () => {
    const view = render(<App forceWebRail />);
    const aside = view.container.querySelector('.yansi-web-rail') as HTMLElement;
    fireEvent.click(within(aside).getByRole('button', { name: '设置' }));

    // Removed judge pack; replaced 1GB local sandbox with 256MB cloud sandbox
    expect(screen.queryByRole('button', { name: /评委自助体验包/ })).toBeNull();
    expect(screen.getByRole('button', { name: /云端隔离沙箱与工作区/ })).toBeTruthy();
    expect(screen.getAllByText(/256 MB/).length).toBeGreaterThanOrEqual(1);

    // Open dual-mode real Canvas / RAG upload modal
    fireEvent.click(screen.getByRole('button', { name: /模式与真实接入/ }));
    expect(screen.getByText(/方案一 · 内置示例空间/)).toBeTruthy();
    expect(screen.getByText(/方案二 · 我的真实学习空间/)).toBeTruthy();
    expect(screen.getByPlaceholderText(/访问令牌/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /关闭|取消/ }));

    // Open 14-step V6 full-feature + deep-Agent spotlight tour across all 6 chapters
    fireEvent.click(screen.getByRole('button', { name: /新手使用引导/ }));
    const tour = await screen.findByRole('dialog', { name: /交互式新手导览/ });
    expect(within(tour).getByText(/1 \/ 14 · 双智能体协同/)).toBeTruthy();
    expect(within(tour).getByText(/科研与学习主智能体/)).toBeTruthy();
    expect(within(tour).getByText(/长期记忆私人助理/)).toBeTruthy();

    // Step 1 -> 2 (YanSi topbar controls: non-blocking mode dropdown & history drawer)
    fireEvent.click(within(tour).getByRole('button', { name: /下一步/ }));
    await waitFor(() => expect(within(tour).getByText(/2 \/ 14 · 模式与课题历史/)).toBeTruthy());
    expect(view.container.querySelector('[data-tour="yansi-topbar-controls"]')).toBeTruthy();
    expect(document.querySelectorAll('.yansi-tour-blocker').length).toBe(0);
    const modeSwitchBtn = view.container.querySelector('button[aria-label="切换学科与科研模式"]') as HTMLElement;
    fireEvent.click(modeSwitchBtn);
    await waitFor(() => expect(view.container.querySelector('.yansi-topbar-mode-menu')).toBeTruthy());
    fireEvent.click(modeSwitchBtn);

    // Step 2 -> 3 (YanSi Agent tool capabilities + floating companion bar while modal is open)
    fireEvent.click(within(tour).getByRole('button', { name: /下一步/ }));
    await waitFor(() => expect(within(tour).getByText(/3 \/ 14 · Agent 工具能力/)).toBeTruthy());
    const capBtn = view.container.querySelector('[data-tour="yansi-capability-btn"]') as HTMLElement;
    expect(capBtn).toBeTruthy();
    fireEvent.click(capBtn);
    const studioModal = await screen.findByRole('dialog', { name: /能力与扩展/ });
    expect(studioModal).toBeTruthy();
    const modalBar = await screen.findByRole('region', { name: /弹窗导览指引/ });
    expect(within(modalBar).getByText(/正在浏览「能力与扩展」/)).toBeTruthy();
    expect(within(modalBar).getByText(/内置能力可开关 6 项工具/)).toBeTruthy();
    fireEvent.click(within(modalBar).getByRole('button', { name: /返回导览/ }));
    const resumedTour = await screen.findByRole('dialog', { name: /交互式新手导览/ });
    expect(within(resumedTour).getByText(/3 \/ 14 · Agent 工具能力/)).toBeTruthy();

    // Step 3 -> 4 (YanSi PID demo answer stage)
    fireEvent.click(within(resumedTour).getByRole('button', { name: /下一步/ }));
    await waitFor(() => expect(within(resumedTour).getByText(/4 \/ 14 · 实景答复与核验/)).toBeTruthy());
    await waitFor(() => expect(screen.getByText(/PID 阶跃响应/)).toBeTruthy());

    // Step 4 -> 5 (Bottom composer: models, @course workspace, attachments)
    fireEvent.click(within(resumedTour).getByRole('button', { name: /下一步/ }));
    await waitFor(() => expect(within(resumedTour).getByText(/5 \/ 14 · 输入区与多模态/)).toBeTruthy());
    expect(view.container.querySelector('[data-tour="yansi-composer"]')).toBeTruthy();

    // Step 5 -> 6 -> 7 (Direct click on companion pet opens Hanlu long-term memory assistant)
    fireEvent.click(within(resumedTour).getByRole('button', { name: /下一步/ }));
    await waitFor(() => expect(within(resumedTour).getByText(/6 \/ 14 · 私人助理入口/)).toBeTruthy());
    expect(within(resumedTour).queryByRole('button', { name: /帮我打开/ })).toBeNull();
    const petBtn = view.container.querySelector('[data-tour="companion-pet-btn"]') as HTMLElement;
    fireEvent.click(petBtn);
    await waitFor(() => expect(within(resumedTour).getByText(/7 \/ 14 · 定时主动跟进与长期记忆/)).toBeTruthy());
    expect(document.querySelector('[data-tour="companion-popup"]')).toBeTruthy();

    // Step 7 -> 8 (Left workbench efficiency utilities)
    fireEvent.click(within(resumedTour).getByRole('button', { name: /下一步/ }));
    await waitFor(() => expect(within(resumedTour).getByText(/8 \/ 14 · 左侧工作台/)).toBeTruthy());
    expect(view.container.querySelector('[data-tour="sidebar-workbench"]')).toBeTruthy();

    // Step 8 -> 9 (Dashboard overview, briefing & timeline)
    fireEvent.click(within(resumedTour).getByRole('button', { name: /下一步/ }));
    await waitFor(() => expect(within(resumedTour).getByText(/9 \/ 14 · 学业总览/)).toBeTruthy());
    await waitFor(() => expect(view.container.querySelector('[data-tour="dashboard-overview"]')).toBeTruthy());

    // Step 9 -> 10 -> 11 (Direct click on course "问 AI" -> split-push YanSi dock & keeps file list intact)
    fireEvent.click(within(resumedTour).getByRole('button', { name: /下一步/ }));
    await waitFor(() => expect(within(resumedTour).getByText(/10 \/ 14 · 课程空间与伴读/)).toBeTruthy());
    const askAiBtn = await waitFor(() => {
      const el = view.container.querySelector('[data-tour="course-first-ask-ai"]') as HTMLElement | null;
      expect(el).toBeTruthy();
      return el!;
    });
    fireEvent.click(askAiBtn);
    await waitFor(() => expect(within(resumedTour).getByText(/11 \/ 14 · 推挤分栏伴读/)).toBeTruthy());
    const fileDock = await waitFor(() => {
      const el = document.querySelector('[data-tour="yansi-side-dock"]') as HTMLElement | null;
      expect(el).toBeTruthy();
      return el!;
    });
    await waitFor(() => expect(within(fileDock).getByText(/最长前缀 LPM/)).toBeTruthy());
    expect(document.documentElement.classList.contains('has-study-dock')).toBe(true);
    expect(view.container.querySelector('[data-tour="course-first-ask-ai"]')).toBeTruthy();
    expect(document.querySelector('[data-tour="companion-popup"]')).toBeNull();
    expect(screen.getByRole('button', { name: /在砚思主窗口打开/ })).toBeTruthy();

    // Step 11 -> 12 (Mistake notebook full closed loop)
    fireEvent.click(within(resumedTour).getByRole('button', { name: /下一步/ }));
    await waitFor(() => expect(within(resumedTour).getByText(/12 \/ 14 · 错题本与复习闭环/)).toBeTruthy());
    await waitFor(() => expect(view.container.querySelector('[data-tour="course-mistake-board"]')).toBeTruthy());

    // Step 12 -> 13 (Recording AI learning split dock)
    fireEvent.click(within(resumedTour).getByRole('button', { name: /下一步/ }));
    await waitFor(() => expect(within(resumedTour).getByText(/13 \/ 14 · 课堂录播伴学/)).toBeTruthy());
    await waitFor(() => expect(view.container.querySelector('[data-tour="recording-ai-stage"]')).toBeTruthy());
    await waitFor(() => expect(view.container.querySelector('[data-tour="recording-ask-ai-btn"]')).toBeTruthy());
    expect(document.querySelector('[data-tour="yansi-side-dock"]')).toBeNull();
    // jsdom does not fetch same-origin slide JPEGs. Emulate the browser's image decoder.
    const capture=await import('./visualCapture');
    const captureSlide=vi.spyOn(capture,'captureImageUrl').mockResolvedValue('data:image/jpeg;base64,YWJj');
    fireEvent.click(screen.getByRole('button', { name: '这段没听懂' }));
    await waitFor(() => expect(screen.getByLabelText('随课问答')).toBeTruthy());
    expect(document.documentElement.classList.contains('has-study-dock')).toBe(true);
    expect(captureSlide).toHaveBeenCalledWith(expect.stringMatching(/ocw\/a7-.+\.jpg$/));
    captureSlide.mockRestore();
    const recordingChat = await waitFor(() => {
      const job = sourceJob('demo', 'materials:demo:ocw-a7');
      expect(job).toBeDefined();
      return job!;
    });
    const videoBefore=screen.getByLabelText('主机位视频');
    const request=recordingChat.requestId;
    fireEvent.click(screen.getByRole('button',{name:'收起 AI'}));
    expect(screen.queryByLabelText('随课问答')).toBeNull();
    fireEvent.click(screen.getByRole('button',{name:/^回答回复/}));
    await waitFor(()=>expect(screen.getByLabelText('随课问答')).toBeTruthy());
    expect(screen.getByLabelText('主机位视频')).toBe(videoBefore);
    expect(recordingChat.requestId).toBe(request);
    await deleteConversation('demo', recordingChat.row.id);
    forgetChat(recordingChat.row.id);

    // Step 13 -> 14 (Downloads center & 30s real Canvas onboarding, then finish cleanly)
    fireEvent.click(within(resumedTour).getByRole('button', { name: /下一步/ }));
    await waitFor(() => expect(within(resumedTour).getByText(/14 \/ 14 · 下载中心与真实接入/)).toBeTruthy());
    await waitFor(() => expect(view.container.querySelector('[data-tour="settings-real-connect"]')).toBeTruthy());

    fireEvent.click(within(resumedTour).getByRole('button', { name: /完成导览 · 回到砚思/ }));
    expect(screen.queryByRole('dialog', { name: /交互式新手导览/ })).toBeNull();
    expect(localStorage.getItem('yansi-onboarding-v6-seen')).toBe('1');
  }, 15_000);

  it('defaults ZhiyuanConfigModal to universal custom API Key with one-click SJTU backup', () => {
    render(<ZhiyuanConfigModal open onClose={vi.fn()} />);

    expect(screen.getByRole('group',{name:'选择服务商'})).toBeTruthy();
    const baseUrlInput = screen.getByLabelText(/Base URL/) as HTMLInputElement;
    expect(baseUrlInput.value).toBe('https://models.sjtu.edu.cn/api/v1');

    fireEvent.click(screen.getByRole('button', { name: 'DeepSeek' }));
    expect(baseUrlInput.value).toBe('https://api.deepseek.com/v1');
    const windowInput = screen.getByLabelText('上下文窗口 · tokens') as HTMLInputElement;
    fireEvent.click(screen.getByRole('button',{name:'128K'}));
    expect(windowInput.value).toBe('131072');
    fireEvent.click(screen.getByRole('button',{name:'自动'}));
    expect(windowInput.value).toBe('');
    expect((screen.getByLabelText(/砚思模型/) as HTMLInputElement).value).toBe('deepseek-chat');
    const keyInput=screen.getByLabelText(/API Key（自定义/) as HTMLInputElement;
    fireEvent.change(keyInput,{target:{value:'test-provider-key'}});

    fireEvent.click(screen.getByRole('button', { name: 'OpenAI' }));
    expect(baseUrlInput.value).toBe('https://api.openai.com/v1');
    expect(keyInput.value).toBe('');

    // One-click SJTU Zhiyuan-1 backup entry
    fireEvent.change(keyInput,{target:{value:'test-openai-key'}});
    fireEvent.click(screen.getByRole('button', { name: /一键配置致远一号/ }));
    expect(baseUrlInput.value).toBe('https://models.sjtu.edu.cn/api/v1');
    expect(keyInput.value).toBe('');
  });

  it('renders cute witty avatar presets for demo scope and allows switching', () => {
    render(<ProfileAvatar scope="demo" />);

    expect(screen.queryByAltText('我的头像')).toBeNull();
    const trigger = screen.getByRole('button', { name: '自定义头像' });
    expect(trigger.querySelector('img')?.alt).toBe('提灯夜读猫');

    fireEvent.click(trigger);
    expect(screen.getByText(/提灯夜读猫 · 灯火长明 · 伴学不打烊/)).toBeTruthy();
    const capybaraBtn = screen.getByRole('button', { name: /稳住水豚/ });
    fireEvent.click(capybaraBtn);

    expect(capybaraBtn.getAttribute('aria-pressed')).toBe('true');
    expect(trigger.querySelector('img')?.src).toBe(capybaraBtn.querySelector('img')?.src);
    expect(trigger.querySelector('img')?.alt).toBe('稳住水豚');
    expect(screen.getByText(/稳住水豚 · 实验报错？先把心态稳住/)).toBeTruthy();
  });

  it('opens the latest answered chat from 回答回复 without opening the side dock', async () => {
    const conv = newConversation('demo', '直接跳转的主对话', {
      mode: 'agent',
      args: { agentPack: 'campus-teaching' },
    });
    conv.messages = [
      { role: 'user', content: '直接回到主对话检查' },
      { role: 'assistant', content: '已直接切回主对话区域。' },
    ];
    await saveConversation(conv);

    try {
      const view = render(<App forceWebRail />);
      const aside = view.container.querySelector('.yansi-web-rail') as HTMLElement;

      // Open settings so the reply shortcut has to return to the main assistant workspace.
      fireEvent.click(within(aside).getByRole('button', { name: '设置' }));
      expect(within(aside).getByRole('button', { name: '设置' }).getAttribute('aria-current')).toBe('page');

      expect(within(aside).queryByRole('button', { name: /继续最近对话 直接跳转的主对话/ })).toBeNull();
      fireEvent.click(within(aside).getByRole('button', { name: /^回答回复/ }));

      await waitFor(
        () => {
          expect(within(aside).getByRole('button', { name: '砚思' }).getAttribute('aria-current')).toBe('page');
          expect(screen.getByText('已直接切回主对话区域。')).toBeTruthy();
        },
        { timeout: 4000 },
      );

      // Strictly NO redundant docked side chat popup (.study-chat-dock)
      expect(document.querySelector('.study-chat-dock')).toBeNull();
    } finally {
      await deleteConversation('demo', conv.id);
    }
  });

  it('excludes .yansi-dot-popup from TextSelectionBar and persists offline RAG snippet with single toast', async () => {
    const notify = vi.fn();
    const view = render(
      <div>
        <div className="yansi-dot-popup">
          <p data-testid="dot-text">涵鹿浮窗内的示例文本不应该二次弹出划词浮条。</p>
        </div>
        <div className="detail-section">
          <p data-testid="course-text">需要离线暂存到统一 RAG 队列的课程核心笔记片段。</p>
        </div>
        <TextSelectionBar onNotify={notify} />
      </div>,
    );

    const mockRect = () => ({
      left: 180, top: 180, width: 120, height: 18, right: 300, bottom: 198, x: 180, y: 180, toJSON: () => ({}),
    });
    const dotNode = view.getByTestId('dot-text').firstChild!;
    vi.spyOn(window, 'getSelection').mockReturnValue({
      rangeCount: 1,
      isCollapsed: false,
      anchorNode: dotNode,
      toString: () => '涵鹿浮窗内的示例文本',
      getRangeAt: () => ({ getBoundingClientRect: mockRect }) as unknown as Range,
      removeAllRanges: vi.fn(),
    } as unknown as Selection);
    fireEvent.mouseUp(view.getByTestId('dot-text'));
    await new Promise(r => setTimeout(r, 120));
    expect(screen.queryByRole('toolbar', { name: '划词快捷操作' })).toBeNull();

    const courseNode = view.getByTestId('course-text').firstChild!;
    vi.spyOn(window, 'getSelection').mockReturnValue({
      rangeCount: 1,
      isCollapsed: false,
      anchorNode: courseNode,
      toString: () => '需要离线暂存到统一 RAG 队列',
      getRangeAt: () => ({ getBoundingClientRect: mockRect }) as unknown as Range,
      removeAllRanges: vi.fn(),
    } as unknown as Selection);
    fireEvent.mouseUp(view.getByTestId('course-text'));
    const bar = await waitFor(() => screen.getByRole('toolbar', { name: '划词快捷操作' }));
    fireEvent.click(within(bar).getByRole('button', { name: '存入 RAG' }));

    await waitFor(() => expect(notify).toHaveBeenCalledTimes(1));
    expect(notify.mock.calls[0][0]).toContain('本地暂存');
    expect(localStorage.getItem('yansi-offline-rag-queue-v1:' + workspaceScope(getCloudState()))).toContain('需要离线暂存到统一 RAG 队列');
  });

  it('renders 3-tab capability configuration modal inside .modal-body and removes manual form tabs', async () => {
    const origFetch = globalThis.fetch;
    const toggleCalls: Array<{ url: string; body: string }> = [];
    let sandboxEnabled = true;

    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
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
            modules: [
              {
                name: 'research_search',
                title: '科研文献检索',
                description: '自主检索学术论文',
                status: 'READY',
                enabled: true,
                memory_mb: 0.1,
                driver: 'agent-tool',
                details: '',
                category: 'capability',
                example: '帮我检索近期 LoRA 剪枝论文',
              },
              {
                name: 'sandbox_runner',
                title: '实验出图与 LaTeX 三线表',
                description: '自动生成 300 DPI 实验图与三线表',
                status: sandboxEnabled ? 'READY' : 'UNLOADED',
                enabled: sandboxEnabled,
                memory_mb: sandboxEnabled ? 0.2 : 0,
                driver: 'subprocess-isolated',
                details: '',
                category: 'capability',
                example: '分析当前实验 CSV 数据并绘制 300 DPI 图表',
              },
              {
                name: 'external_rag',
                title: '外部 RAG 语义记忆',
                description: 'RAG 插件',
                status: 'UNLOADED',
                enabled: false,
                memory_mb: 0,
                driver: 'off',
                details: '',
                category: 'system',
              },
            ],
            module_summary: { loaded_count: sandboxEnabled ? 2 : 1, total_count: 3, estimated_plugin_memory_mb: 0.3 },
            rag: {
              config: { mode: 'off', provider: 'siliconflow', endpoint_url: '', has_api_key: false, dataset_id: '', upsert_url: '', top_k: 4 },
              module: { name: 'external_rag', title: 'RAG', description: '', status: 'UNLOADED', enabled: false, memory_mb: 0, driver: '', details: '' },
              seed_chunks_in_memory: 0,
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/v1/modules/sandbox_runner/toggle')) {
        const body = String(init?.body || '{}');
        toggleCalls.push({ url, body });
        sandboxEnabled = JSON.parse(body).enabled;
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }
      if (url.endsWith('/api/v1/mcp/servers')) {
        return new Response(JSON.stringify({ servers: [] }), { status: 200 });
      }
      if (url.endsWith('/api/v1/seed/status')) {
        return new Response(JSON.stringify({ datasets: ['pid_step_response.csv'], papers: [] }), { status: 200 });
      }
      if (url.endsWith('/api/v1/rag/docs')) {
        return new Response(JSON.stringify({ docs: [] }), { status: 200 });
      }
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    try {
      await refreshCloudHealth();
      const onSendToChat = vi.fn();
      render(
        <Modal wide title="能力与扩展" onClose={vi.fn()}>
          <CloudResearchStudio
            inModal
            initialTab="capabilities"
            onToggleDrawer={vi.fn()}
            onBackToChat={vi.fn()}
            onSendToChat={onSendToChat}
          />
        </Modal>,
      );

      // Modal preserves outer rounded shell by scrolling inside .modal-body
      const modalBody = document.querySelector('.modal > .modal-body');
      expect(modalBody).toBeTruthy();

      // Strictly 3 configuration tabs and zero manual form tabs
      expect(screen.getByRole('tab', { name: '内置能力' })).toBeTruthy();
      expect(screen.getByRole('tab', { name: 'MCP 扩展' })).toBeTruthy();
      expect(screen.getByRole('tab', { name: '知识库与数据' })).toBeTruthy();
      expect(screen.queryByRole('tab', { name: /科研检索|论文↔源码|实验出图|审稿拷打/ })).toBeNull();

      const sandboxSwitch = await screen.findByRole('switch', { name: /实验出图与 LaTeX 三线表/ });
      expect(sandboxSwitch.getAttribute('aria-checked')).toBe('true');
      fireEvent.click(sandboxSwitch);

      await waitFor(() => {
        expect(toggleCalls).toHaveLength(1);
        expect(JSON.parse(toggleCalls[0].body)).toEqual({ enabled: false });
      });

      fireEvent.click(screen.getByRole('button', { name: /试试这样问：分析当前实验 CSV/ }));
      expect(onSendToChat).toHaveBeenCalledWith('分析当前实验 CSV 数据并绘制 300 DPI 图表');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('renders Plan B ultra-clean home without hero preset pills and places mode selector in top-left', async () => {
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
              module: { name: 'external_rag', title: 'RAG', description: '', status: 'UNLOADED', enabled: false, memory_mb: 0, driver: '', details: '' },
              seed_chunks_in_memory: 0,
            },
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    try {
      await refreshCloudHealth();
      setCloudPacks([
        {
          id: 'standard-general',
          name: '标准通识模式',
          discipline: '通用',
          badge: '通识',
          description: '日常学习与科研推演',
          default_archetype: 'forge',
          default_channel: 'auto',
          system_prompt: '',
          capabilities: {
            rag_default: false,
            research_mcp: true,
            github_mcp: true,
            sandbox_plot: true,
            reviewer_arena: true,
            citation_strict: true,
          },
          quick_prompts: [],
        },
        {
          id: 'sci-quant',
          name: '理工定量模式',
          discipline: '理工',
          badge: '定量',
          description: '偏重数值推导与实验绘图',
          default_archetype: 'forge',
          default_channel: 'auto',
          system_prompt: '',
          capabilities: {
            rag_default: false,
            research_mcp: true,
            github_mcp: true,
            sandbox_plot: true,
            reviewer_arena: true,
            citation_strict: true,
          },
          quick_prompts: [],
        },
      ]);
      const onOpenStudio = vi.fn();
      const view = render(
        <AiChat
          embedded
          context="学习助手"
          payload={{ mode: 'agent', args: { newChat: true, agentLoop: true, agentPack: 'campus-teaching' } }}
          courses={[]}
          modelName="deepseek-chat"
          storageScope="plan-b-test"
          onTime={vi.fn()}
          onConfigure={vi.fn()}
          onOpenModePacks={vi.fn()}
          onOpenStudio={onOpenStudio}
        />,
      );

      await waitFor(() => {
        expect(screen.getByText('你好，我是 砚思')).toBeTruthy();
      });

      // Plan B removes hero mode pills row, duplicate topbar badge, and duplicate composer mode pill
      expect(view.container.querySelector('.yansi-forge-preset-row')).toBeNull();
      expect(view.container.querySelector('.yansi-forge-topbar-badge')).toBeNull();
      expect(screen.queryByRole('button', { name: '切换学科模式包' })).toBeNull();
      expect(screen.queryByText('智能学习与科研助理 · 按需自主调度扩展工具与知识库')).toBeNull();

      // Left-top mode dropdown switches pack cleanly
      const modeTrigger = screen.getByRole('button', { name: '切换学科与科研模式' });
      expect(modeTrigger.textContent).toContain('标准通识模式');
      fireEvent.click(modeTrigger);
      const sciOption = await screen.findByRole('menuitemradio', { name: /理工定量模式/ });
      fireEvent.click(sciOption);
      expect(getCloudState().activePackId).toBe('sci-quant');

      // Right capability config button opens streamlined capabilities tab
      fireEvent.click(screen.getByRole('button', { name: '打开能力与扩展配置' }));
      expect(onOpenStudio).toHaveBeenCalledWith('capabilities');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('shows 30-second SJTU Canvas token guide link in RealDataConnectModal', () => {
    render(<RealDataConnectModal open onClose={vi.fn()} notify={vi.fn()} />);
    expect(screen.getByText(/30 秒获取交大 Canvas 访问令牌/)).toBeTruthy();
    const link = screen.getByRole('link', { name: /一键打开交大 Canvas 设置页/ });
    expect(link.getAttribute('href')).toBe('https://oc.sjtu.edu.cn/profile/settings');
    expect(link.getAttribute('target')).toBe('_blank');
  });

  it('keeps the page selection in the original Web reader when the parent updates the page', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes('/api/v1/healthz')) {
        return new Response(
          JSON.stringify({
            status: 'ok',
            edition: 'live',
            zhiyuan_configured: true,
            zhiyuan_connected: true,
            sandbox_mode: 'live',
            requires_pin: false,
            modules: [],
            module_summary: { loaded_count: 0, total_count: 0, estimated_plugin_memory_mb: 0 },
            rag: {
              config: { mode: 'demo_seed', provider: 'siliconflow', endpoint_url: '', has_api_key: false, dataset_id: '', upsert_url: '', top_k: 4 },
              module: { name: 'rag', title: 'RAG', description: '', status: 'READY', enabled: true, memory_mb: 1, driver: 'seed', details: '' },
              seed_chunks_in_memory: 10,
            },
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/v1/docs/net1/preview-meta')) {
        return new Response(
          JSON.stringify({
            name: '第 5 讲 · 网络层.pdf',
            mode: 'visual_pages',
            size: 1024,
            total_pages: 2,
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    try {
      await refreshCloudHealth();
      const onAi = vi.fn();
      const onPage = vi.fn();
      const { rerender } = render(
        <DocumentReader
          pane="left"
          scope="demo"
          courseId="net"
          file={{ id: 'net1', docId: 'net1', name: '第 5 讲 · 网络层.pdf', size: '4.2 MB', kind: 'PDF', updated: '今天', source: 'seed' }}
          onClose={vi.fn()}
          onPage={onPage}
          onAi={onAi}
        />,
      );

      expect(await screen.findByAltText('第 5 讲 · 网络层.pdf 第 1 页原版画面')).toBeTruthy();
      expect(screen.queryByRole('tab', { name: /逐页精读/ })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: '转到第 2 页' }));
      expect(onPage).toHaveBeenCalledWith(2);
      rerender(
        <DocumentReader
          pane="left"
          scope="demo"
          courseId="net"
          file={{ id: 'net1', docId: 'net1', name: '第 5 讲 · 网络层.pdf', size: '4.2 MB', kind: 'PDF', updated: '今天', source: 'seed' }}
          initialPage={2}
          onClose={vi.fn()}
          onPage={onPage}
          onAi={onAi}
        />,
      );

      const page = await screen.findByAltText('第 5 讲 · 网络层.pdf 第 2 页原版画面');
      expect(page.getAttribute('src')).toContain('/docs/net1/pages/2/image');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('surfaces Hanlu due-mistake and announcement briefings in DotMiniChat with jump triggers', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes('/api/v1/healthz')) {
        return new Response(
          JSON.stringify({
            status: 'ok',
            edition: 'live',
            zhiyuan_configured: true,
            zhiyuan_connected: true,
            sandbox_mode: 'live',
            requires_pin: false,
            modules: [],
            module_summary: { loaded_count: 0, total_count: 0, estimated_plugin_memory_mb: 0 },
            rag: { config: { mode: 'off', provider: 'siliconflow', endpoint_url: '', has_api_key: false, dataset_id: '', upsert_url: '', top_k: 4 }, module: { name: 'rag', title: 'RAG', description: '', status: 'UNLOADED', enabled: false, memory_mb: 0, driver: '', details: '' }, seed_chunks_in_memory: 0 },
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/v1/dot/pulse')) {
        return new Response(
          JSON.stringify({
            ok: true,
            refreshed_at: 100,
            briefings: [
              {
                id: 'dot-mistake-due',
                kind: 'mistake',
                badge: '错题到期',
                title: '还有 4 道错题到期该复习啦',
                summary: '优先复习《计算机网络》最长前缀匹配失误。',
                suggested_prompt: '考我 1 道错题',
                forge_handoff_prompt: '围绕我的待复习错题出 1 道变式题。',
                sources: ['错题本'],
                created_at: 100,
              },
              {
                id: 'dot-canvas-ann',
                kind: 'announcement',
                badge: '新公告',
                title: '《计算机网络》发布实验 2 补充说明',
                summary: '新增半包拆分与并发多连接压测用例。',
                suggested_prompt: '总结公告要点',
                forge_handoff_prompt: '结合实验 2 公告逐条梳理评测踩坑点。',
                sources: ['Canvas 公告'],
                created_at: 99,
              },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    try {
      await refreshCloudHealth();
      await pulseDotBriefings();
      const mistakeEventSpy = vi.fn();
      window.addEventListener('yansi-open-course-mistakes', mistakeEventSpy);
      const onClose = vi.fn();

      render(
        <DotMiniChat
          open
          scope="demo"
          activePageLabel="课程"
          offlineReminderCount={0}
          onClose={onClose}
        />,
      );

      await waitFor(() => {
        expect(screen.getByText('还有 4 道错题到期该复习啦')).toBeTruthy();
        expect(screen.getByText('《计算机网络》发布实验 2 补充说明')).toBeTruthy();
      });

      fireEvent.click(screen.getByRole('button', { name: '去复习错题' }));
      expect(mistakeEventSpy).toHaveBeenCalledTimes(1);
      expect(onClose).toHaveBeenCalledTimes(1);
      window.removeEventListener('yansi-open-course-mistakes', mistakeEventSpy);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('shows real-mode Canvas reconnect banner, recordings Web boundary notice, and memory category badges', async () => {
    setExperienceMode('real');
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/api/v1/auth/status')) {
        return Response.json({ authenticated: false, services: {} });
      }
      if (url.endsWith('/api/v1/healthz')) {
        return new Response(
          JSON.stringify({
            status: 'ok',
            service: 'yansi-cloud-backend',
            edition: 'live',
            server_has_zhiyuan_key: true,
            sandbox_mode: 'bubblewrap',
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
            config: {
              enabled: true,
              interval_minutes: 30,
              watch_topics: [],
              last_run_at: 0,
              next_run_at: 0,
              morning_briefing_enabled: true,
              morning_briefing_time: '08:30',
              ddl_precheck_enabled: true,
              ddl_precheck_hours: 2,
              dnd_enabled: false,
              dnd_start: '23:00',
              dnd_end: '07:30',
              focus_silent: false,
            },
            cached_assignments_count: 0,
            unread_count: 0,
            latest_unread: null,
            digests: [],
            memories: [
              {
                id: 'mem-1',
                kind: 'memory',
                category: 'preference',
                slot_key: 'pref:plot_legend',
                content: '画图图例改放在图外上方',
                source: 'passive_distill',
                created_at: 1000,
              },
              {
                id: 'mem-2',
                kind: 'memory',
                category: 'project',
                slot_key: 'project:lora',
                content: '正在做 LoRA 显存优化实验',
                source: 'dot_chat',
                created_at: 999,
              },
            ],
            memories_total: 2,
            patrol_logs: [],
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    try {
      await refreshAuthStatus();
      const view = render(<App forceWebRail />);
      expect(await screen.findByText(/真实 Canvas 会话尚未连接或已过期/)).toBeTruthy();
      expect(screen.getByRole('button', { name: '重新连接 Canvas' })).toBeTruthy();
      expect(screen.getByRole('button', { name: '切回示例空间' })).toBeTruthy();

      const aside = view.container.querySelector('.yansi-web-rail') as HTMLElement;
      fireEvent.click(within(aside).getByRole('button', { name: '录播' }));
      expect(await screen.findByText(/扫码登录 jAccount 解锁交大真实录播与字幕/)).toBeTruthy();

      view.unmount();
      await refreshCloudHealth();
      await refreshDotStatus();
      render(<DotMemorySettingsModal />);
      expect(screen.getByText('偏好规范')).toBeTruthy();
      expect(screen.getByText('在研课题')).toBeTruthy();
      expect(screen.getByText('画图图例改放在图外上方')).toBeTruthy();
      expect(screen.getByText(/2\/100 条/)).toBeTruthy();
    } finally {
      setExperienceMode('demo');
      localStorage.removeItem('yansi-experience-mode-v1');
      globalThis.fetch = origFetch;
    }
  });

  it('runs dynamic Python script in CloudSandboxPanel and renders stdout + PNG preview', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/api/v1/healthz')) {
        return new Response(
          JSON.stringify({
            status: 'ok',
            service: 'yansi-cloud-backend',
            edition: 'live',
            server_has_zhiyuan_key: true,
            sandbox_mode: 'bubblewrap',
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
      if (url.endsWith('/api/v1/sandbox/workspace')) {
        return new Response(
          JSON.stringify({
            used_bytes: 1024,
            limit_bytes: 256 * 1024 * 1024,
            isolation_mode: 'bubblewrap',
            files: [],
          }),
          { status: 200 },
        );
      }
      if (url.endsWith('/api/v1/tools/sandbox/python') && init?.method === 'POST') {
        const body = JSON.parse(String(init.body || '{}'));
        expect(body.code).toContain('PLOT_PATH');
        return new Response(
          JSON.stringify({
            ok: true,
            returncode: 0,
            stdout: '峰值超调: 14.23%',
            stderr: '',
            plot_artifact: 'dynamic_demo123.png',
            plot_url: './api/v1/artifacts/dynamic_demo123.png',
            runtime_driver: 'bubblewrap',
            available_datasets: ['pid_step_response.csv'],
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    try {
      await refreshCloudHealth();
      const notify = vi.fn();
      render(<CloudSandboxPanel notify={notify} />);

      const runBtn = await screen.findByRole('button', { name: /运行 Python 脚本/ });
      fireEvent.click(runBtn);

      await waitFor(() => {
        expect(screen.getByText(/峰值超调: 14.23%/)).toBeTruthy();
        expect(screen.getByText(/完成 · bubblewrap/)).toBeTruthy();
      });
      const img = screen.getByAltText('二阶系统阶跃响应仿真') as HTMLImageElement;
      expect(img.getAttribute('src')).toBe('./api/v1/artifacts/dynamic_demo123.png');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it('renders both jAccount QR login and Canvas Token sections simultaneously in RealDataConnectModal', () => {
    render(<RealDataConnectModal open onClose={vi.fn()} notify={vi.fn()} />);
    expect(screen.getByText(/方式一：交大 jAccount 扫码登录/)).toBeTruthy();
    expect(screen.getByText(/方式二：Canvas 访问令牌/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /生成 jAccount 二维码/ })).toBeTruthy();
    expect(screen.getByRole('button', { name: /连接 Token 并同步真实 Canvas/ })).toBeTruthy();
    expect(screen.getByText('jAccount 扫码')).toBeTruthy();
    expect(screen.getByText('Canvas Token')).toBeTruthy();
    expect(screen.getByText('交大录播/字幕')).toBeTruthy();
  });

  it('loads real SJTU recording courses and searches real subtitles in RealWebRecordingsPanel when authenticated', async () => {
    const origFetch = globalThis.fetch;
    globalThis.fetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input instanceof Request ? input.url : String(input);
      if (url.includes('/api/v1/auth/status')) {
        return new Response(
          JSON.stringify({
            ok: true,
            authenticated: true,
            user: { account: 'sjtu_demo', name: '张同学' },
            services: {
              jaccount: true,
              canvas_cookie: true,
              canvas_token: true,
              video_space: true,
              legacy_video: false,
            },
            account: { tenant_id: 'acct_demo123', is_persistent: true, conversations_count: 2, updated_at: 1000 },
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/v1/recordings/search-subtitles')) {
        return new Response(
          JSON.stringify({
            ok: true,
            coursesMatched: ['数字图像处理基础'],
            lecturesScanned: 1,
            matches: [
              {
                courseName: '数字图像处理基础',
                videoId: 'vid-881',
                lectureTitle: '数字图像处理基础 · 第 3 周',
                date: '2026-10-12',
                timeLabel: '14:20',
                timeSec: 860,
                text: '直方图均衡化通过累积分布函数扩展图像灰度动态范围。',
              },
            ],
          }),
          { status: 200 },
        );
      }
      if (url.includes('/api/v1/recordings/courses')) {
        return new Response(
          JSON.stringify({
            ok: true,
            courses: [
              { teclId: 'tecl-101', name: '数字图像处理基础', code: 'CS386', teacher: '李教授', term: '2026-2027-1', source: 'video_space' },
            ],
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 200 });
    }) as typeof fetch;

    try {
      await refreshAuthStatus();
      render(<RealWebRecordingsPanel onOpenLogin={vi.fn()} onAsk={vi.fn()} notify={vi.fn()} />);
      expect(await screen.findByText('真实交大课堂录播与字幕（v.sjtu.edu.cn）')).toBeTruthy();

      fireEvent.change(screen.getByLabelText('课程名筛选'), { target: { value: '数字图像处理基础' } });
      fireEvent.click(screen.getByRole('button', { name: /检索真实字幕/ }));
      expect(await screen.findByText(/直方图均衡化通过累积分布函数扩展图像灰度动态范围/)).toBeTruthy();
      expect(screen.getByText(/数字图像处理基础 · 14:20/)).toBeTruthy();
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
