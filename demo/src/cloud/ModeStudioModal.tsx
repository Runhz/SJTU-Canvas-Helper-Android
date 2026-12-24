import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Blocks, Check, Download, LoaderCircle, RefreshCw, Share2, Sparkles, Trash2, Upload } from 'lucide-react';
import { Modal } from '../Modal';
import { copyText } from './clipboard';
import {
  cloudApi,
  encodePackToShareParam,
  type CloudArchetype,
  type CloudChannel,
  type PackCapabilities,
  type YanSiModePack,
} from './cloudApi';
import { getActiveCustomModel, selectCloudPack, setCloudPacks, useCloudStore } from './cloudStore';

const FALLBACK_OFFLINE_PACK: YanSiModePack = {
  id: 'standard-general',
  name: '标准通识模式（离线草稿）',
  discipline: '通用学习与科研',
  badge: '离线预设',
  description: '离线状态下可先编辑导出 .yansi-pack.json 或生成口令链接，连接后端后自动同步。',
  default_archetype: 'forge',
  default_channel: 'reasoning',
  system_prompt: '面向课程学习与科研任务，先给核心结论与物理直觉，再展示关键公式或验证步骤。',
  capabilities: {
    rag_default: false,
    research_mcp: false,
    github_mcp: false,
    sandbox_plot: false,
    reviewer_arena: false,
    citation_strict: true,
  },
  quick_prompts: ['总结本节核心公式与适用边界', '帮我列一份考前自查清单'],
  builtin: true,
};

const CAPABILITY_BRICKS: Array<{ key: keyof PackCapabilities; label: string; hint: string }> = [
  { key: 'rag_default', label: 'RAG 记忆召回', hint: '提问前检索已挂载知识源' },
  { key: 'research_mcp', label: '科研检索 MCP', hint: 'arXiv / OpenAlex / CrossRef 实时引文' },
  { key: 'github_mcp', label: 'GitHub 源码对照', hint: '按需拉取代码仓库行号对照公式' },
  { key: 'sandbox_plot', label: '实验出图 × Typst', hint: '300 DPI Matplotlib + 三线表沙箱' },
  { key: 'reviewer_arena', label: 'Reviewer #2 委员会', hint: '三视角审稿与防漏洞 Checklist' },
  { key: 'citation_strict', label: '严禁臆造引用', hint: '未核验出处一律明确标注' },
];

export function ModeStudioModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const cloud = useCloudStore();
  const [editing, setEditing] = useState<YanSiModePack>(() => JSON.parse(JSON.stringify(FALLBACK_OFFLINE_PACK)));
  const [aiPrompt, setAiPrompt] = useState('');
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [retryingLoad, setRetryingLoad] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const wasOpenRef = useRef(false);
  const dirtyRef = useRef(false);

  async function reloadPacks() {
    setRetryingLoad(true);
    try {
      const res = await cloudApi.getPacks();
      if (res.packs?.length) {
        setCloudPacks(res.packs);
        if (!dirtyRef.current) {
          const picked = res.packs.find(p => p.id === cloud.activePackId) || res.packs[0];
          if (picked) setEditing(JSON.parse(JSON.stringify(picked)));
        }
      }
    } catch {
      setFeedback('暂未连上后端服务，已提供本地预设草稿，可先编辑并导出 .yansi-pack.json');
    } finally {
      setRetryingLoad(false);
    }
  }

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      dirtyRef.current = false;
      return;
    }
    const justOpened = !wasOpenRef.current;
    wasOpenRef.current = true;
    if (justOpened) {
      dirtyRef.current = false;
      setFeedback(null);
      if (!cloud.packs.length) {
        setEditing(JSON.parse(JSON.stringify(FALLBACK_OFFLINE_PACK)));
        void reloadPacks();
      } else {
        const current = cloud.packs.find(p => p.id === cloud.activePackId) || cloud.packs[0];
        if (current) setEditing(JSON.parse(JSON.stringify(current)));
      }
    } else if (!dirtyRef.current && cloud.packs.length) {
      const current = cloud.packs.find(p => p.id === cloud.activePackId) || cloud.packs[0];
      if (current) setEditing(JSON.parse(JSON.stringify(current)));
    }
  }, [open, cloud.activePackId, cloud.packs]);

  if (!open) return null;

  function patchEditing(updater: (prev: YanSiModePack) => YanSiModePack) {
    dirtyRef.current = true;
    setEditing(prev => updater(prev));
  }

  function toggleCap(key: keyof PackCapabilities) {
    patchEditing(prev => ({
      ...prev,
      capabilities: { ...prev.capabilities, [key]: !prev.capabilities[key] },
    }));
  }

  async function handleAiGenerate() {
    if (!aiPrompt.trim()) return;
    setGenerating(true);
    setFeedback(null);
    try {
      const res = await cloudApi.generatePack(aiPrompt.trim(), getActiveCustomModel());
      dirtyRef.current = true;
      setEditing(res.pack);
      setFeedback('已自动编译出一套学科模式积木，可继续微调或保存启用');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : '生成失败');
    } finally {
      setGenerating(false);
    }
  }

  async function handleSaveCustom() {
    setSaving(true);
    setFeedback(null);
    try {
      const targetId = editing.builtin ? `${editing.id}-custom-${Date.now().toString(36).slice(-4)}` : editing.id;
      const res = await cloudApi.savePack({ ...editing, id: targetId, builtin: false });
      dirtyRef.current = false;
      setCloudPacks(res.packs);
      selectCloudPack(res.pack);
      setEditing(res.pack);
      setFeedback(`已保存并启用「${res.pack.name}」`);
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : '保存失败（请确认云主机网关已连接）');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    try {
      const res = await cloudApi.deletePack(id);
      setCloudPacks(res.packs);
      if (res.packs[0]) {
        selectCloudPack(res.packs[0]);
        setEditing(res.packs[0]);
      }
      setFeedback('已删除自定义模式包');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : '删除失败');
    }
  }

  function handleExportJson() {
    if (!editing) return;
    const blob = new Blob([JSON.stringify({ ...editing, builtin: false }, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${editing.id || 'yansi-mode'}.yansi-pack.json`;
    a.click();
    URL.revokeObjectURL(url);
    setFeedback('已导出 .yansi-pack.json 模式描述包');
  }

  async function handleCopyShareLink() {
    if (!editing) return;
    const encoded = encodePackToShareParam(editing);
    const shareUrl = `${window.location.origin}${window.location.pathname}?pack=${encoded}`;
    const ok = await copyText(shareUrl);
    setFeedback(ok ? '已复制分享口令链接！同学打开链接即可一键导入该模式积木' : '复制失败，请检查浏览器权限');
  }

  function handleImportFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        const res = await cloudApi.savePack({ ...parsed, builtin: false });
        setCloudPacks(res.packs);
        selectCloudPack(res.pack);
        setEditing(res.pack);
        setFeedback(`已导入并启用「${res.pack.name}」`);
      } catch (err) {
        setFeedback(err instanceof Error ? err.message : '导入 JSON 无效');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  return (
    <Modal
      title="模式包与学科定制 · 乐高工坊"
      subtitle="标准通识、理工定量、人文法学、医学生科与科研工坊预设，支持自由拼装、JSON 导出与口令分享"
      wide
      onClose={onClose}
    >
      <div className="cloud-studio-layout">
        <div className="cloud-studio-sidebar">
          <div className="cloud-studio-section-title">
            <Blocks size={13} /> 已安装模式包
          </div>
          <div className="cloud-pack-list">
            {cloud.packs.length === 0 ? (
              <div className="cloud-status-box">
                <p style={{ margin: '0 0 6px' }}>
                  {retryingLoad ? '正在加载云端模式包…' : '暂未获取到云端模式包列表（可离线编辑右侧模板）'}
                </p>
                <button
                  type="button"
                  className="cloud-mini-link"
                  disabled={retryingLoad}
                  onClick={() => void reloadPacks()}
                >
                  <RefreshCw size={12} className={retryingLoad ? 'spin' : ''} /> 重新拉取
                </button>
              </div>
            ) : (
              cloud.packs.map(p => (
                <div
                  key={p.id}
                  className={`cloud-pack-item ${editing.id === p.id ? 'is-selected' : ''}`}
                  onClick={() => {
                    dirtyRef.current = false;
                    setEditing(JSON.parse(JSON.stringify(p)));
                  }}
                >
                <div className="cloud-pack-item-top">
                  <strong>{p.name}</strong>
                  {cloud.activePackId === p.id && <span className="cloud-badge-active">使用中</span>}
                </div>
                <small>{p.discipline}</small>
                <div className="cloud-pack-item-actions">
                  <button
                    type="button"
                    className="cloud-mini-link"
                    onClick={ev => {
                      ev.stopPropagation();
                      selectCloudPack(p);
                      setFeedback(`已切换至「${p.name}」`);
                    }}
                  >
                    <Check size={12} /> 启用
                  </button>
                  {!p.builtin && (
                    <button
                      type="button"
                      className="cloud-mini-link danger"
                      onClick={ev => {
                        ev.stopPropagation();
                        void handleDelete(p.id);
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              </div>
              ))
            )}
          </div>

          <label className="cloud-import-label">
            <Upload size={13} />
            <span>导入 .yansi-pack.json</span>
            <input type="file" accept=".json" hidden onChange={handleImportFile} />
          </label>
        </div>

        <div className="cloud-studio-editor">
          <div className="cloud-ai-pack-bar">
            <input
              className="cloud-input"
              value={aiPrompt}
              onChange={e => setAiPrompt(e.target.value)}
              placeholder="输入一句课程/科研场景描述，例如：交大机动机器人控制实验审查…"
            />
            <button type="button" className="button primary" onClick={() => void handleAiGenerate()} disabled={generating || !aiPrompt.trim()}>
              {generating ? <LoaderCircle size={13} className="spin" /> : <Sparkles size={13} />}
              <span>AI 组装</span>
            </button>
          </div>

          <div className="cloud-two-col">
            <div className="cloud-field-row">
              <label>模式名称</label>
              <input className="cloud-input" value={editing.name} onChange={e => patchEditing(prev => ({ ...prev, name: e.target.value }))} />
            </div>
            <div className="cloud-field-row">
              <label>学院 / 适用领域</label>
              <input className="cloud-input" value={editing.discipline} onChange={e => patchEditing(prev => ({ ...prev, discipline: e.target.value }))} />
            </div>
          </div>

          <div className="cloud-two-col">
            <div className="cloud-field-row">
              <label>默认工作形态</label>
              <select
                className="cloud-input"
                value={editing.default_archetype}
                onChange={e => patchEditing(prev => ({ ...prev, default_archetype: e.target.value as CloudArchetype }))}
              >
                <option value="companion">涵鹿 (私人学研助理)</option>
                <option value="forge">砚思 (深度科研)</option>
              </select>
            </div>
            <div className="cloud-field-row">
              <label>默认算力通道</label>
              <select
                className="cloud-input"
                value={editing.default_channel}
                onChange={e => patchEditing(prev => ({ ...prev, default_channel: e.target.value as CloudChannel }))}
              >
                <option value="auto">智能三通道分流</option>
                <option value="chat">DeepSeek Chat (极速)</option>
                <option value="reasoning">DeepSeek Reasoner (深思)</option>
                <option value="vision">Qwen VL (识图)</option>
              </select>
            </div>
          </div>

          <div className="cloud-field-row">
            <label>能力积木开关</label>
            <div className="cloud-brick-grid">
              {CAPABILITY_BRICKS.map(b => {
                const active = Boolean(editing.capabilities[b.key]);
                return (
                  <button
                    key={b.key}
                    type="button"
                    className={`cloud-brick-card ${active ? 'is-on' : ''}`}
                    onClick={() => toggleCap(b.key)}
                  >
                    <strong>{b.label}</strong>
                    <small>{b.hint}</small>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="cloud-field-row">
            <label>学科规则 System Prompt</label>
            <textarea
              className="cloud-textarea"
              rows={3}
              value={editing.system_prompt}
              onChange={e => patchEditing(prev => ({ ...prev, system_prompt: e.target.value }))}
            />
          </div>

          {feedback && <div className="cloud-status-box is-ok">{feedback}</div>}

          <div className="cloud-modal-actions">
            <button type="button" className="button secondary" onClick={handleExportJson}>
              <Download size={13} /> 导出 JSON
            </button>
            <button type="button" className="button secondary" onClick={() => void handleCopyShareLink()}>
              <Share2 size={13} /> 复制口令链接
            </button>
            <button type="button" className="button primary" onClick={() => void handleSaveCustom()} disabled={saving}>
              {saving ? <LoaderCircle size={13} className="spin" /> : <Check size={13} />}
              <span>{editing.builtin ? '另存自定义并启用' : '保存并启用'}</span>
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}
