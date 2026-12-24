export type AgentPack = 'campus-teaching' | 'general';

export type AgentRole =
  | 'planner'
  | 'tutor'
  | 'verifier'
  | 'general_assistant';

export type AgentAuthority = 'L1' | 'L2' | 'L3';

export type AgentRoute =
  | 'local'
  | 'local_sandbox'
  | 'cloud_sandbox'
  | 'canvas_readonly'
  | 'mcp';

export interface AgentPlanStep {
  id: string;
  title: string;
  status: 'pending' | 'in_progress' | 'done';
}

export interface AgentArtifact {
  path: string;
  name: string;
  bytes: number;
  mime: string;
  savedPath?: string;
  savedUri?: string;
  exported?: boolean;
  staged?: boolean;
  previewDataUrl?: string;
}

export interface AgentToolTrace {
  arguments?: Record<string, unknown>;
  id: string;
  name: string;
  label: string;
  authority: AgentAuthority;
  route?: AgentRoute;
  status: 'running' | 'done' | 'error';
  durationMs?: number;
  summary?: string;
  artifacts?: AgentArtifact[];
}

export interface AgentApprovalRequest {
  approvalId: string;
  title: string;
  summary: string;
  impact: string;
  resolved?: boolean;
  approved?: boolean;
}

export interface AgentRecalledMemory {
  id: string;
  content: string;
  source?: string;
}

export interface AgentCitation {
  title: string;
  source: string;
  snippet?: string;
}

export interface AgentTraceState {
  pack: AgentPack;
  role: AgentRole;
  route: AgentRoute;
  routeNote?: string;
  goal?: string;
  steps: AgentPlanStep[];
  tools: AgentToolTrace[];
  notes?: { id: string; text: string }[];
  partial?: boolean;
  citations?: AgentCitation[];
  ragMode?: string;
  artifacts?: AgentArtifact[];
  approval?: AgentApprovalRequest;
  recalledMemories?: AgentRecalledMemory[];
  fallbackNotice?: string;
  done: boolean;
}

export interface ClientToolRequest {
  callId: string;
  name: string;
  arguments: Record<string, unknown>;
}

export interface CloudSandboxConfig {
  enabled: boolean;
  url: string;
  token: string;
  updatedAt: number;
}

export function createInitialTrace(pack: AgentPack = 'campus-teaching'): AgentTraceState {
  return {
    pack,
    role: pack === 'campus-teaching' ? 'tutor' : 'general_assistant',
    route: 'local',
    steps: [],
    tools: [],
    done: false,
  };
}

function asAuthority(value: unknown): AgentAuthority {
  return value === 'L1' || value === 'L2' || value === 'L3' ? value : 'L2';
}

function asRoute(value: unknown): AgentRoute {
  return value === 'local_sandbox' ||
    value === 'cloud_sandbox' ||
    value === 'canvas_readonly' ||
    value === 'mcp'
    ? value
    : 'local';
}

function parseArtifacts(raw: unknown): AgentArtifact[] {
  if (!Array.isArray(raw)) return [];
  const out: AgentArtifact[] = [];
  for (const item of raw.slice(0, 8)) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const path = typeof rec.path === 'string' ? rec.path : '';
    const name = typeof rec.name === 'string' ? rec.name : '';
    if (!path || !name) continue;
    out.push({
      path,
      name,
      bytes: typeof rec.bytes === 'number' ? rec.bytes : 0,
      mime: typeof rec.mime === 'string' ? rec.mime : 'application/octet-stream',
      ...(typeof rec.savedPath === 'string' ? { savedPath: rec.savedPath } : {}),
      ...(typeof rec.savedUri === 'string' ? { savedUri: rec.savedUri } : {}),
      ...(typeof rec.exported === 'boolean' ? { exported: rec.exported } : {}),
      ...(typeof rec.staged === 'boolean' ? { staged: rec.staged } : {}),
      ...(typeof rec.previewDataUrl === 'string' && rec.previewDataUrl.startsWith('data:image/')
        ? { previewDataUrl: rec.previewDataUrl }
        : {}),
    });
  }
  return out;
}

export function applyTraceEvent(
  prev: AgentTraceState | undefined,
  event: Record<string, unknown>,
): AgentTraceState {
  const base = prev ? { ...prev, steps: [...prev.steps], tools: [...prev.tools] } : createInitialTrace();
  switch (event.type) {
    case 'init': {
      const pack: AgentPack = event.pack === 'general' ? 'general' : 'campus-teaching';
      const role = typeof event.role === 'string' ? (event.role as AgentRole) : base.role;
      return {
        ...base,
        pack,
        role,
        route: asRoute(event.route),
        done: false,
      };
    }
    case 'plan': {
      const rawSteps = Array.isArray(event.steps) ? event.steps : [];
      const steps: AgentPlanStep[] = rawSteps
        .slice(0, 12)
        .map((item, idx) => {
          const rec = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
          const status =
            rec.status === 'done' || rec.status === 'in_progress' ? rec.status : 'pending';
          return {
            id: typeof rec.id === 'string' && rec.id ? rec.id : `step-${idx + 1}`,
            title: typeof rec.title === 'string' ? rec.title.slice(0, 120) : `步骤 ${idx + 1}`,
            status,
          };
        });
      return {
        ...base,
        goal: typeof event.goal === 'string' ? event.goal.slice(0, 160) : base.goal,
        steps,
      };
    }
    case 'role': {
      const role = typeof event.role === 'string' ? (event.role as AgentRole) : base.role;
      return { ...base, role };
    }
    case 'route': {
      return {
        ...base,
        route: asRoute(event.route),
        routeNote: typeof event.note === 'string' ? event.note.slice(0, 180) : base.routeNote,
      };
    }
    case 'note': {
      const id = String(event.id || `note-${(base.notes?.length || 0) + 1}`);
      const text = typeof event.text === 'string' ? event.text.trim() : '';
      if (!text) return base;
      const notes = [...(base.notes || [])];
      const existing = notes.findIndex(n => n.id === id);
      if (existing >= 0) notes[existing] = { id, text: text.slice(0, 4000) };
      else notes.push({ id, text: text.slice(0, 4000) });
      return { ...base, notes: notes.slice(-24) };
    }
    case 'tool_start': {
      const id = String(event.id || `tool-${base.tools.length + 1}`);
      const nextTool: AgentToolTrace = {
        arguments: event.arguments as Record<string, unknown> | undefined,
        id,
        name: String(event.name || 'tool'),
        label: String(event.label || event.name || '工具调用').slice(0, 80),
        authority: asAuthority(event.authority),
        status: 'running',
      };
      const existingIdx = base.tools.findIndex(t => t.id === id);
      if (existingIdx >= 0) base.tools[existingIdx] = nextTool;
      else base.tools.push(nextTool);
      return { ...base, tools: base.tools.slice(-48) };
    }
    case 'tool_done': {
      const id = String(event.id || '');
      const idx = base.tools.findIndex(t => t.id === id);
      const arts = parseArtifacts(event.artifacts);
      const finished: AgentToolTrace = {
        arguments: event.arguments as Record<string, unknown> | undefined ?? base.tools[idx]?.arguments,
        id: id || `tool-${base.tools.length + 1}`,
        name: String(event.name || (idx >= 0 ? base.tools[idx].name : 'tool')),
        label: String(event.label || (idx >= 0 ? base.tools[idx].label : '工具调用')).slice(0, 80),
        authority: asAuthority(event.authority),
        route: event.route ? asRoute(event.route) : undefined,
        status: event.ok === false ? 'error' : 'done',
        durationMs: typeof event.durationMs === 'number' ? Math.max(0, Math.round(event.durationMs)) : undefined,
        summary: typeof event.summary === 'string' ? event.summary.slice(0, 200) : undefined,
        ...(arts.length ? { artifacts: arts } : {}),
      };
      if (idx >= 0) base.tools[idx] = finished;
      else base.tools.push(finished);
      let nextArtifacts = base.artifacts ? [...base.artifacts] : [];
      for (const art of arts) {
        if (art.exported !== true && !art.savedPath) continue;
        nextArtifacts = nextArtifacts.filter(existing => existing.path !== art.path);
        nextArtifacts.push({ ...art, exported: true });
      }
      if (nextArtifacts.length > 12) {
        nextArtifacts = nextArtifacts.slice(-12);
      }
      return {
        ...base,
        route: finished.route ?? base.route,
        tools: base.tools.slice(-48),
        ...(nextArtifacts.length ? { artifacts: nextArtifacts } : {}),
      };
    }
    case 'approval_request': {
      return {
        ...base,
        approval: {
          approvalId: String(event.approvalId || ''),
          title: String(event.title || '需要确认').slice(0, 100),
          summary: String(event.summary || '').slice(0, 260),
          impact: String(event.impact || '请确认是否继续执行此建议动作').slice(0, 180),
          resolved: false,
        },
      };
    }
    case 'approval_resolved': {
      if (!base.approval || (event.approvalId && base.approval.approvalId !== String(event.approvalId))) {
        return base;
      }
      return {
        ...base,
        approval: {
          ...base.approval,
          resolved: true,
          approved: Boolean(event.approved),
        },
      };
    }
    case 'fallback': {
      return {
        ...base,
        fallbackNotice: String(event.message || '已切换直答模式').slice(0, 180),
      };
    }
    case 'recalled_memories': {
      const rawList = Array.isArray(event.memories) ? event.memories : [];
      const memories: AgentRecalledMemory[] = rawList
        .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object' && typeof (m as Record<string, unknown>).content === 'string'))
        .slice(0, 8)
        .map((m, idx) => ({
          id: typeof m.id === 'string' && m.id ? m.id : `mem-${idx}`,
          content: String(m.content).slice(0, 320),
          ...(typeof m.source === 'string' && m.source ? { source: m.source.slice(0, 60) } : {}),
        }));
      return {
        ...base,
        recalledMemories: memories,
      };
    }
    case 'citations': {
      const rawList = Array.isArray(event.citations) ? event.citations : [];
      const citations: AgentCitation[] = rawList
        .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
        .slice(0, 8)
        .map((c, idx) => ({
          title: String(c.title || `资料 ${idx + 1}`).slice(0, 120),
          source: String(c.source || '知识库').slice(0, 80),
          ...(typeof c.snippet === 'string' && c.snippet ? { snippet: c.snippet.slice(0, 220) } : {}),
        }));
      return {
        ...base,
        citations,
        ragMode: typeof event.ragMode === 'string' ? event.ragMode : base.ragMode,
      };
    }
    case 'done': {
      return { ...base, done: true, ...(event.partial === true ? { partial: true } : {}) };
    }
    default:
      return base;
  }
}
