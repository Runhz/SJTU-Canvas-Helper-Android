import { useEffect, useState, type ChangeEvent } from 'react';
import * as m from 'motion/react-m';
import {
  Check,
  Database,
  FileSpreadsheet,
  LoaderCircle,
  Menu,
  Play,
  Plug,
  RefreshCw,
  Search,
  Send,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { JELLY_SPRING, JELLY_TAP } from '../motionPresets';
import { RichAnswer } from '../RichAnswer';
import { CloudMcpPanel } from './CloudMcpPanel';
import {
  cloudApi,
  type ModuleStateItem,
  type RagChunk,
  type RagConfigState,
  type RagDocItem,
} from './cloudApi';
import {
  refreshCloudHealth,
  refreshMcpServers,
  setCloudPendingContext,
  useCloudStore,
  type StudioTab,
} from './cloudStore';

type CleanStudioTab = 'capabilities' | 'mcp' | 'rag';

function normalizeStudioTab(tab?: StudioTab): CleanStudioTab {
  if (tab === 'mcp') return 'mcp';
  if (tab === 'rag') return 'rag';
  return 'capabilities';
}

const DEFAULT_CAPABILITY_EXAMPLES: Record<string, string> = {
  research_search: '帮我检索近两年关于 LoRA 低秩剪枝的代表性论文，并总结主要结论。',
  github_code_align: '拉取 microsoft/LoRA 的 loralib/layers.py 对照公式 h = W0x + (alpha/r)BAx 校验维度。',
  sandbox_runner: '分析当前实验 CSV 数据并绘制 300 DPI IEEE 风格对比图与 LaTeX 三线表。',
  reviewer_arena: '请用 Reviewer #2 三视角审稿模式拷打并批注我的论文摘要与实验结论。',
};

export function CloudResearchStudio({
  initialTab = 'capabilities',
  inModal = false,
  onToggleDrawer,
  onBackToChat,
  onSendToChat,
}: {
  initialTab?: StudioTab;
  inModal?: boolean;
  onToggleDrawer: () => void;
  onBackToChat: () => void;
  onSendToChat: (prompt: string, forceForge?: boolean) => void;
}) {
  const cloud = useCloudStore();
  const [tab, setTab] = useState<CleanStudioTab>(() => normalizeStudioTab(initialTab));
  const [togglingName, setTogglingName] = useState<string | null>(null);
  const [capError, setCapError] = useState<string | null>(null);

  useEffect(() => {
    setTab(normalizeStudioTab(initialTab));
  }, [initialTab]);

  // Seed & External RAG states
  const [datasets, setDatasets] = useState<string[]>([]);
  const [uploadedDatasets, setUploadedDatasets] = useState<string[]>([]);
  const [ragMode, setRagMode] = useState<RagConfigState['mode']>('demo_seed');
  const [ragProvider, setRagProvider] = useState<RagConfigState['provider']>('siliconflow');
  const [ragUrl, setRagUrl] = useState('https://api.siliconflow.cn/v1');
  const [ragKey, setRagKey] = useState('');
  const [ragEmbedModel, setRagEmbedModel] = useState('BAAI/bge-m3');
  const [ragRerankModel, setRagRerankModel] = useState('BAAI/bge-reranker-v2-m3');
  const [ragDatasetId, setRagDatasetId] = useState('');
  const [ragQueryText, setRagQueryText] = useState('');
  const [ragHits, setRagHits] = useState<RagChunk[]>([]);
  const [ragDocs, setRagDocs] = useState<RagDocItem[]>([]);
  const [ragTestMeta, setRagTestMeta] = useState<string | null>(null);
  const [ingestTitle, setIngestTitle] = useState('');
  const [ingestSource, setIngestSource] = useState('个人学习笔记');
  const [ingestContent, setIngestContent] = useState('');
  const [ragNotice, setRagNotice] = useState<string | null>(null);
  const [busyRag, setBusyRag] = useState(false);

  useEffect(() => {
    if(cloud.experienceMode==='demo') void cloudApi
      .seedStatus()
      .then(res => {
        setDatasets(res.datasets || []);
      })
      .catch(() => {});

    void cloudApi
      .listRagDocs()
      .then(res => setRagDocs(res.docs || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (cloud.health?.rag?.config) {
      setRagMode(cloud.health.rag.config.mode);
      setRagProvider(cloud.health.rag.config.provider);
      if (cloud.health.rag.config.endpoint_url) setRagUrl(cloud.health.rag.config.endpoint_url);
      if (cloud.health.rag.config.embed_model) setRagEmbedModel(cloud.health.rag.config.embed_model);
      if (cloud.health.rag.config.rerank_model) setRagRerankModel(cloud.health.rag.config.rerank_model);
      if (cloud.health.rag.config.dataset_id) setRagDatasetId(cloud.health.rag.config.dataset_id);
    }
  }, [cloud.health]);

  async function handleToggleModule(mod: ModuleStateItem) {
    setTogglingName(mod.name);
    setCapError(null);
    try {
      await cloudApi.toggleModule(mod.name, !mod.enabled);
      await Promise.all([refreshCloudHealth(), refreshMcpServers()]);
    } catch (err) {
      setCapError(err instanceof Error ? err.message : '开关切换失败');
    } finally {
      setTogglingName(null);
    }
  }

  async function handleSeedLoad() {
    setBusyRag(true);
    setRagNotice(null);
    try {
      await cloudApi.seedLoad();
      await refreshCloudHealth();
      const qRes = await cloudApi.queryRag(ragQueryText, 4);
      setRagHits(qRes.chunks || []);
      setRagNotice('已挂载纯 JSON 示范课与论文记忆包（0 本地大模型）');
    } catch (err) {
      setRagNotice(err instanceof Error ? err.message : '加载失败');
    } finally {
      setBusyRag(false);
    }
  }

  async function handleSeedReset() {
    setBusyRag(true);
    setRagNotice(null);
    try {
      await cloudApi.seedReset();
      await refreshCloudHealth();
      setRagHits([]);
      setRagNotice('已释放演示缓存，RAG 恢复未启动状态 (0 MB)');
    } finally {
      setBusyRag(false);
    }
  }

  async function handleSaveExternalRag() {
    setBusyRag(true);
    setRagNotice(null);
    try {
      await cloudApi.setRagConfig({
        mode: ragMode,
        provider: ragMode === 'siliconflow' ? 'siliconflow' : ragProvider,
        endpoint_url: ragUrl || (ragMode === 'siliconflow' ? 'https://api.siliconflow.cn/v1' : ''),
        api_key: ragKey || undefined,
        embed_model: ragEmbedModel || 'BAAI/bge-m3',
        rerank_model: ragRerankModel || 'BAAI/bge-reranker-v2-m3',
        dataset_id: ragDatasetId,
        top_k: 4,
      });
      const docsRes = await cloudApi.listRagDocs().catch(() => null);
      if (docsRes?.docs) setRagDocs(docsRes.docs);
      await refreshCloudHealth();
      setRagNotice(`已应用外部 RAG 配置（${ragMode === 'siliconflow' ? '硅基流动语义检索' : ragMode}）`);
    } catch (err) {
      setRagNotice(err instanceof Error ? err.message : '配置保存失败');
    } finally {
      setBusyRag(false);
    }
  }

  async function handleTestSiliconFlow() {
    setBusyRag(true);
    setRagNotice(null);
    setRagTestMeta(null);
    try {
      const res = await cloudApi.testRag({
        base_url: ragUrl || undefined,
        api_key: ragKey || undefined,
        embed_model: ragEmbedModel || undefined,
        rerank_model: ragRerankModel || undefined,
      });
      if (res.ok) {
        setRagTestMeta(`连通成功 ${res.latency_ms} ms · ${res.embed_model} (${res.embed_dim} 维) + ${res.rerank_model} · Rerank 得分 ${res.top_score}`);
      } else {
        setRagNotice(res.error || '硅基流动连通失败');
      }
    } catch (err) {
      setRagNotice(err instanceof Error ? err.message : '连通测试失败');
    } finally {
      setBusyRag(false);
    }
  }

  async function handleIngestRagNote() {
    if (!ingestTitle.trim() || !ingestContent.trim()) {
      setRagNotice('请填写知识标题和正文后再写入记忆库。');
      return;
    }
    setBusyRag(true);
    setRagNotice(null);
    try {
      const res = await cloudApi.ingestRagDoc({
        title: ingestTitle.trim(),
        source: ingestSource.trim() || '个人学习笔记',
        content: ingestContent.trim(),
      });
      if (!res.ok) {
        setRagNotice(res.reason || 'MemoryGuard 拦截了空内容或纯敏感密钥');
      } else {
        const docsRes = await cloudApi.listRagDocs().catch(() => null);
        if (docsRes?.docs) setRagDocs(docsRes.docs);
        await refreshCloudHealth();
        setIngestTitle('');
        setIngestContent('');
        const guardMsg = res.stripped?.length ? `（MemoryGuard 已脱敏：${res.stripped.join(' / ')}）` : '';
        setRagNotice(`已存入「${res.title}」${res.vectorized ? '并完成 bge-m3 向量化' : ''} ${guardMsg}`);
      }
    } catch (err) {
      setRagNotice(err instanceof Error ? err.message : '知识入库失败');
    } finally {
      setBusyRag(false);
    }
  }

  async function handleDeleteRagDoc(docId: string) {
    try {
      const res = await cloudApi.deleteRagDoc(docId);
      setRagDocs(res.docs || []);
      await refreshCloudHealth();
    } catch (err) {
      setRagNotice(err instanceof Error ? err.message : '删除知识切片失败');
    }
  }

  async function handleRunRagQuery() {
    setBusyRag(true);
    setRagNotice(null);
    try {
      const res = await cloudApi.queryRag(ragQueryText, 4);
      setRagHits(res.chunks || []);
      if (res.warning) setRagNotice(res.warning);
      else if (!res.chunks.length) setRagNotice(res.mode === 'off' ? 'RAG 插件未启动，请先选择演示包或外部 RAG API。' : '未命中相关片段。');
    } finally {
      setBusyRag(false);
    }
  }

  async function handleUploadRagFile(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusyRag(true);
    setRagNotice(null);
    try {
      if(cloud.experienceMode==='real' && !cloud.authStatus?.account?.is_persistent)
        throw new Error('请先登录个人账号，再导入个人知识库');
      const res = await cloudApi.uploadRagFile(file);
      setRagDocs(res.docs || []);
      await refreshCloudHealth();
      setRagNotice(`已解析《${res.filename}》并写入 ${res.chunks_added} 段知识切片，可在上方直接测试检索命中。`);
    } catch (err) {
      setRagNotice(err instanceof Error ? err.message : '导入资料进 RAG 失败');
    } finally {
      setBusyRag(false);
    }
  }

  async function handleUploadCsv(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const up = await cloudApi.uploadCsv(file);
      setUploadedDatasets(prev => (prev.includes(up.filename) ? prev : [up.filename, ...prev]));
      setRagNotice(`已导入实验数据集 ${up.filename}，可直接回到对话让砚思分析或出图。`);
    } catch (err) {
      setRagNotice(err instanceof Error ? err.message : '上传失败');
    }
    e.target.value = '';
  }

  const allModules = cloud.health?.modules || [];
  const capabilityModules = allModules.filter(
    mod => mod.category === 'capability' || (mod.name !== 'external_rag' && mod.name !== 'mcp_hub'),
  );
  const mcpHubModule = allModules.find(mod => mod.name === 'mcp_hub');
  const activeCapCount = capabilityModules.filter(m => m.enabled).length;

  return (
    <div className={inModal ? 'yansi-studio-modal-body' : 'assistant-subview yansi-studio-subview'}>
      {!inModal && (
        <header className="agent-topbar">
          <button type="button" className="icon-button yansi-jelly-btn" aria-label="历史与侧边栏" onClick={onToggleDrawer}>
            <Menu size={20} />
          </button>
          <span className="agent-topbar-title">能力与扩展配置</span>
          <button type="button" className="yansi-back-chat-btn yansi-jelly-btn" onClick={onBackToChat}>
            返回对话
          </button>
        </header>
      )}

      <div className={inModal ? 'yansi-studio-modal-shell' : 'yansi-studio-shell'}>
        <div className="underlined-tabs yansi-studio-tabs yansi-animated-ink-tabs" role="tablist">
          {(
            [
              ['capabilities', '内置能力', SlidersHorizontal],
              ['mcp', 'MCP 扩展', Plug],
              ['rag', '知识库与数据', Database],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={tab === id ? 'selected' : ''}
              onClick={() => setTab(id)}
            >
              <Icon size={14} /> {label}
              {tab === id && (
                <m.span
                  layoutId="yansi-studio-tab-ink"
                  className="yansi-tab-ink-line"
                  transition={JELLY_SPRING}
                  aria-hidden="true"
                />
              )}
            </button>
          ))}
        </div>

        <div className={inModal ? 'yansi-studio-modal-scroll' : 'yansi-studio-scroll'}>
          {!cloud.online && (
            <div className="notice amber">
              当前未连接到本地云端后端服务，部分开关与检索配置需要后端运行后生效。
            </div>
          )}

          {tab === 'capabilities' && (
            <div className="yansi-studio-stack">
              <div className="yansi-cap-intro">
                <Sparkles size={15} />
                <span>
                  科研检索、源码对照、Python 出图与三视角审稿已内化为砚思自主工具。开启对应开关后，只需在主对话自然描述需求即可，已开启 {activeCapCount}/{capabilityModules.length || 4} 项。
                </span>
              </div>

              {capError && <div className="notice amber">{capError}</div>}

              <div className="yansi-cap-grid">
                {capabilityModules.map(mod => {
                  const example = mod.example || DEFAULT_CAPABILITY_EXAMPLES[mod.name];
                  const busySwitch = togglingName === mod.name;
                  return (
                    <div key={mod.name} className={`yansi-cap-card ${mod.enabled ? 'is-on' : ''}`}>
                      <div className="yansi-cap-card-head">
                        <div className="yansi-cap-card-title">
                          <strong>{mod.title}</strong>
                          <span className={`pill ${mod.enabled ? 'green' : 'gray'}`}>
                            {mod.enabled ? '自主开启' : '已关闭'}
                          </span>
                        </div>
                        <m.button
                          type="button"
                          role="switch"
                          aria-checked={mod.enabled}
                          aria-label={`${mod.enabled ? '关闭' : '开启'} ${mod.title}`}
                          disabled={busySwitch}
                          whileTap={JELLY_TAP}
                          className={`yansi-cap-switch ${mod.enabled ? 'is-on' : ''}`}
                          onClick={() => void handleToggleModule(mod)}
                        >
                          <span className="yansi-cap-switch-thumb" />
                        </m.button>
                      </div>
                      <p className="yansi-cap-desc">{mod.description}</p>
                      {example && (
                        <button
                          type="button"
                          className="yansi-cap-example-btn yansi-jelly-btn"
                          onClick={() => onSendToChat(example)}
                          title="点击直接回到对话发送此示例"
                        >
                          <Send size={12} />
                          <span>试试这样问：{example}</span>
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'mcp' && (
            <div className="yansi-studio-stack">
              {mcpHubModule && (
                <div className={`yansi-cap-card ${mcpHubModule.enabled ? 'is-on' : ''}`}>
                  <div className="yansi-cap-card-head">
                    <div className="yansi-cap-card-title">
                      <strong>允许砚思自主调度外部 MCP 扩展</strong>
                      <span className={`pill ${mcpHubModule.enabled ? 'green' : 'gray'}`}>
                        {mcpHubModule.enabled ? '已开启' : '已暂停'}
                      </span>
                    </div>
                    <m.button
                      type="button"
                      role="switch"
                      aria-checked={mcpHubModule.enabled}
                      aria-label="切换 MCP 外部扩展总开关"
                      disabled={togglingName === mcpHubModule.name}
                      whileTap={JELLY_TAP}
                      className={`yansi-cap-switch ${mcpHubModule.enabled ? 'is-on' : ''}`}
                      onClick={() => void handleToggleModule(mcpHubModule)}
                    >
                      <span className="yansi-cap-switch-thumb" />
                    </m.button>
                  </div>
                  <p className="yansi-cap-desc">{mcpHubModule.description}</p>
                </div>
              )}
              <CloudMcpPanel />
            </div>
          )}

          {tab === 'rag' && (
            <div className="yansi-studio-stack">
              <div className="yansi-card">
                <div className="yansi-card-head">
                  <div>
                    <h3>外部 RAG 语义接口插件</h3>
                    <small>默认关闭以维持零内存开销；支持硅基流动云端语义检索 (bge-m3 + Rerank)、本地检索或通用外部 RAG API</small>
                  </div>
                  {cloud.experienceMode==='demo' && <div className="yansi-inline-actions">
                    <button type="button" className="yansi-chip-btn yansi-jelly-btn" onClick={() => void handleSeedLoad()} disabled={busyRag}>
                      <Play size={12} /> 装载演示包
                    </button>
                    <button type="button" className="yansi-chip-btn yansi-jelly-btn" onClick={() => void handleSeedReset()} disabled={busyRag}>
                      <RefreshCw size={12} /> 卸载重置 (0 MB)
                    </button>
                  </div>}
                </div>

                <div className="yansi-pill-row">
                  {(
                    [
                      ['off', '关闭 (0 MB)'],
                      ['siliconflow', '硅基流动 RAG (bge-m3 + Rerank)'],
                      ['demo_seed', cloud.experienceMode==='demo'?'演示数据包 (纯 JSON)':'个人资料检索'],
                      ['external_api', '通用外部 RAG API'],
                    ] as const
                  ).map(([modeKey, label]) => (
                    <button
                      key={modeKey}
                      type="button"
                      className={`yansi-option-pill ${ragMode === modeKey ? 'selected' : ''}`}
                      onClick={() => {
                        setRagMode(modeKey);
                        if (modeKey === 'siliconflow') {
                          setRagProvider('siliconflow');
                          if (!ragUrl || ragUrl.includes('/retrieve')) setRagUrl('https://api.siliconflow.cn/v1');
                        } else if (modeKey === 'external_api' && ragProvider === 'siliconflow') {
                          setRagProvider('generic');
                        }
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {ragMode === 'siliconflow' && (
                  <div className="yansi-rag-sf-panel">
                    <div className="yansi-two-col">
                      <label className="yansi-field">
                        <span>SiliconFlow Base URL</span>
                        <input
                          value={ragUrl}
                          onChange={e => setRagUrl(e.target.value)}
                          placeholder="https://api.siliconflow.cn/v1"
                        />
                      </label>
                      <label className="yansi-field">
                        <span>
                          API Key {cloud.health?.rag?.config?.server_has_rag_key ? '（服务端已预置 · 留空即用）' : '（必填）'}
                        </span>
                        <input
                          type="password"
                          value={ragKey}
                          onChange={e => setRagKey(e.target.value)}
                          placeholder={cloud.health?.rag?.config?.server_has_rag_key ? '已保存在云端 .env（可留空）' : 'sk-...'}
                        />
                      </label>
                      <label className="yansi-field">
                        <span>Embedding 模型</span>
                        <input value={ragEmbedModel} onChange={e => setRagEmbedModel(e.target.value)} placeholder="BAAI/bge-m3" />
                      </label>
                      <label className="yansi-field">
                        <span>Rerank 精排模型</span>
                        <input value={ragRerankModel} onChange={e => setRagRerankModel(e.target.value)} placeholder="BAAI/bge-reranker-v2-m3" />
                      </label>
                    </div>
                  </div>
                )}

                {ragMode === 'external_api' && (
                  <div className="yansi-two-col">
                    <label className="yansi-field">
                      <span>协议模板</span>
                      <select value={ragProvider} onChange={e => setRagProvider(e.target.value as RagConfigState['provider'])}>
                        <option value="generic">标准 REST (POST {'{query, top_k}'})</option>
                        <option value="dify">Dify Knowledge Retrieval</option>
                        <option value="ragflow">RAGFlow Retrieval</option>
                      </select>
                    </label>
                    <label className="yansi-field">
                      <span>Dataset ID（可选）</span>
                      <input value={ragDatasetId} onChange={e => setRagDatasetId(e.target.value)} placeholder="dataset-id" />
                    </label>
                    <label className="yansi-field">
                      <span>Endpoint URL</span>
                      <input value={ragUrl} onChange={e => setRagUrl(e.target.value)} placeholder="https://.../retrieve" />
                    </label>
                    <label className="yansi-field">
                      <span>API Key（仅内存）</span>
                      <input type="password" value={ragKey} onChange={e => setRagKey(e.target.value)} placeholder="sk-..." />
                    </label>
                  </div>
                )}

                <div className="yansi-inline-actions">
                  <button type="button" className="button primary yansi-jelly-btn" onClick={() => void handleSaveExternalRag()} disabled={busyRag}>
                    {busyRag ? <LoaderCircle size={14} className="spin" /> : <Check size={14} />} 应用 RAG 模式
                  </button>
                  {ragMode === 'siliconflow' && (
                    <button type="button" className="button secondary" onClick={() => void handleTestSiliconFlow()} disabled={busyRag}>
                      <Play size={14} /> 实测硅基流动连通
                    </button>
                  )}
                  <div className="yansi-search-inline">
                    <input value={ragQueryText} onChange={e => setRagQueryText(e.target.value)} placeholder="测试检索命中…" />
                    <button type="button" className="button secondary" onClick={() => void handleRunRagQuery()} disabled={busyRag}>
                      <Search size={14} /> 检索测试
                    </button>
                  </div>
                </div>

                {ragTestMeta && <div className="notice">{ragTestMeta}</div>}
                {ragNotice && <div className="notice">{ragNotice}</div>}

                {ragHits.map(hit => (
                  <div key={hit.id} className="yansi-hit-item">
                    <div className="yansi-hit-head">
                      <strong>{hit.title}</strong>
                      <span className="pill green">{hit.source}</span>
                    </div>
                    <div className="yansi-hit-rich"><RichAnswer text={hit.content} /></div>
                    {hit.pitfall && <small className="yansi-pitfall">{hit.pitfall}</small>}
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => {
                        setCloudPendingContext({
                          title: `记忆切片：${hit.title}`,
                          body: `${hit.source}\n${hit.content}\n${hit.pitfall || ''}`,
                        });
                        onSendToChat(`请结合「${hit.title}」串讲核心公式与常见易错点。`);
                      }}
                    >
                      <Send size={12} /> 载入对话提问
                    </button>
                  </div>
                ))}
              </div>

              <div className="yansi-card yansi-rag-ingest">
                <div className="yansi-card-head">
                  <div>
                    <h3>可见知识库文档与个人资料入库（{ragDocs.length} 篇已就绪）</h3>
                    <small>支持 PDF、Office、Markdown、TXT、CSV（每份最多 20 MB），扫描件请先识别文字</small>
                  </div>
                  <label className="yansi-upload-btn yansi-jelly-btn">
                    <Upload size={14} /> 上传资料入库
                    <input type="file" accept=".pdf,application/pdf,.ppt,.pptx,.doc,.docx,.xls,.xlsx,.md,.txt,.csv,.tsv,.odp,.odt,.ipynb,.rtf" hidden onChange={e => void handleUploadRagFile(e)} />
                  </label>
                </div>
                <div className="yansi-two-col">
                  <label className="yansi-field">
                    <span>知识标题</span>
                    <input value={ingestTitle} onChange={e => setIngestTitle(e.target.value)} placeholder="例如：LoRA B矩阵零初始化推导笔记" />
                  </label>
                  <label className="yansi-field">
                    <span>来源标签</span>
                    <input value={ingestSource} onChange={e => setIngestSource(e.target.value)} placeholder="个人学习笔记" />
                  </label>
                </div>
                <label className="yansi-field">
                  <span>笔记 / 知识内容</span>
                  <textarea
                    rows={3}
                    value={ingestContent}
                    onChange={e => setIngestContent(e.target.value)}
                    placeholder="输入你希望 涵鹿 与 砚思 长期记住的核心概念、实验结论或避坑要点…"
                  />
                </label>
                <div className="yansi-inline-actions">
                  <button type="button" className="button secondary" onClick={() => void handleIngestRagNote()} disabled={busyRag}>
                    <Upload size={14} /> 存入记忆库
                  </button>
                </div>
                {ragDocs.length > 0 && (
                  <div className="yansi-rag-doc-list">
                    {ragDocs.slice(0, 24).map(doc => {
                      const isBuiltin = doc.deletable === false || doc.kind === 'builtin_seed' || doc.kind === 'course' || doc.kind === 'paper';
                      return (
                      <div key={doc.id} className="yansi-rag-doc-row">
                        <div>
                          <div className="yansi-module-title">
                            <strong>{doc.title}</strong>
                            <span className={`pill ${doc.has_embedding || doc.vectorized ? 'green' : isBuiltin ? 'blue' : 'gray'}`}>
                              {doc.has_embedding || doc.vectorized ? '已向量化' : isBuiltin ? '内置语料' : '纯文本'}
                            </span>
                            <span className="pill gray">{doc.source}</span>
                          </div>
                          <small>{doc.preview}</small>
                        </div>
                        {!isBuiltin && (
                          <button
                            type="button"
                            className="yansi-chip-btn danger"
                            onClick={() => void handleDeleteRagDoc(doc.id)}
                            aria-label={`删除 ${doc.title}`}
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                    );
                    })}
                  </div>
                )}
              </div>

              <div className="yansi-card">
                <div className="yansi-card-head">
                  <div>
                    <h3>实验数据集 (.csv)</h3>
                    <small>上传后的 CSV 可在对话中直接要求砚思分析出图；点击下方数据集也可一键发起分析</small>
                  </div>
                  <label className="yansi-upload-btn yansi-jelly-btn">
                    <FileSpreadsheet size={14} /> 导入实验 CSV
                    <input type="file" accept=".csv" hidden onChange={e => void handleUploadCsv(e)} />
                  </label>
                </div>
                <div className="yansi-pill-row">
                  {uploadedDatasets.map(d => (
                    <button
                      key={`up-${d}`}
                      type="button"
                      className="yansi-option-pill"
                      onClick={() => onSendToChat(`请分析已上传的实验数据集 ${d}，绘制 300 DPI IEEE 风格对比图并输出 LaTeX 三线表。`)}
                    >
                      已上传：{d}
                    </button>
                  ))}
                  {datasets.map(d => (
                    <button
                      key={`seed-${d}`}
                      type="button"
                      className="yansi-option-pill"
                      onClick={() => onSendToChat(`请分析示范数据集 ${d}，绘制 300 DPI IEEE 风格对比图并输出 LaTeX 三线表。`)}
                    >
                      示范：{d}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
