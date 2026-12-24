import './modelSettings.css';
import { EffortControl } from '../EffortControl';
import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Gauge,
  LoaderCircle,
  Wifi,
  XCircle,
} from 'lucide-react';
import * as m from 'motion/react-m';
import { Modal } from '../Modal';
import { JELLY_TAP } from '../motionPresets';
import { pickCustomChatModel } from '../chatModelRouting';
import {
  cloudApi,
  applyAccountModel,
  extractZhiyuanKeyFromNotice,
  isSjtuModelEndpoint,
  loadZhiyuanOverrides,
  MAX_CUSTOM_CONTEXT_TOKENS,
  MIN_CUSTOM_CONTEXT_TOKENS,
  saveZhiyuanOverrides,
  SJTU_MODEL_URL,
  type CloudChannel,
  type CustomModelProfile,
  type ProviderPreset,
  type ThinkingProtocol,
  type ZhiyuanLocalOverrides,
  type ZhiyuanModelInfo,
} from './cloudApi';
import {
  COMPANION_CONTEXT_OPTIONS,
  FORGE_CONTEXT_OPTIONS,
  refreshCloudHealth,
  getCloudState,
  setCloudRouting,
  setCompanionContextTokens,
  setForgeContextTokens,
  useCloudStore,
} from './cloudStore';
import { formatTokenCount, updateDailyQuota, useUsageStore } from './usageTracker';

const CUSTOM_PROVIDERS: Array<{
  id: Exclude<ProviderPreset, 'sjtu'>;
  label: string;
  baseUrl: string;
  modelHint: string;
}> = [
  { id: 'custom', label: '自定义兼容', baseUrl: '', modelHint: '例如 gpt-4o-mini / custom-model' },
  { id: 'openai', label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', modelHint: 'gpt-4o-mini' },
  { id: 'deepseek', label: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', modelHint: 'deepseek-chat' },
  { id: 'siliconflow', label: '硅基流动', baseUrl: 'https://api.siliconflow.cn/v1', modelHint: 'Qwen/Qwen2.5-72B-Instruct' },
  { id: 'openrouter', label: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', modelHint: 'openai/gpt-4o-mini' },
];

export function ZhiyuanConfigModal({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  const cloud = useCloudStore();
  const usage = useUsageStore();
  const owner = cloud.authStatus?.account?.tenant_id;
  const canSave = Boolean(cloud.authStatus?.account?.can_save_connections);
  const [providerPreset, setProviderPreset] = useState<ProviderPreset>('custom');
  const [baseUrl, setBaseUrl] = useState('https://models.sjtu.edu.cn/api/v1');
  const [apiKey, setApiKey] = useState('');
  const [rememberModel, setRememberModel] = useState(false);
  const [savingModel, setSavingModel] = useState(false);
  const [dotProtocol,setDotProtocol]=useState<ThinkingProtocol>('provider');
  const [dotEffort,setDotEffort]=useState<NonNullable<CustomModelProfile['effort']>>('auto');
  function restoreDot(saved?:ZhiyuanLocalOverrides) {
    setDotProtocol(saved?.companionProtocol || 'provider');
    setDotEffort(saved?.companionEffort || 'auto');
  }
  const [companionModel,setCompanionModel] = useState('');
  const [customModel, setCustomModel] = useState('');
  const [contextWindow, setContextWindow] = useState('');
  const [visionModel,setVisionModel]=useState('');
  const [profiles,setProfiles]=useState<Record<string,CustomModelProfile>>({});
  const [modelIds,setModelIds]=useState<string[]>([]);
  const [modelCatalog,setModelCatalog]=useState<NonNullable<ZhiyuanLocalOverrides['modelCatalog']>>([]);
  const [loadingModels,setLoadingModels]=useState(false);
  const modelListEpoch=useRef(0);
  const [accessPin, setAccessPin] = useState('');

  const [noticeText, setNoticeText] = useState('');
  const [testing, setTesting] = useState(false);
  const [models, setModels] = useState<ZhiyuanModelInfo[]>([]);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    message: string;
    latency?: number;
  } | null>(null);

  useEffect(() => {
    if (!open) return;
    const epoch=++modelListEpoch.current;
    const saved = loadZhiyuanOverrides();
    const isSjtu = isSjtuModelEndpoint(saved.baseUrl);
    setProviderPreset(saved.providerPreset || (isSjtu ? 'sjtu' : 'custom'));
    setBaseUrl(saved.baseUrl);
    setApiKey(saved.apiKey);
    setRememberModel(canSave);
    setCompanionModel(saved.companionModel || '');restoreDot(saved);
    setCustomModel(saved.customModel || '');
    setContextWindow(saved.contextWindowTokens?.toString() || '');
    setVisionModel(saved.visionModel || '');
    setProfiles(saved.modelProfiles || {});
    setModelIds(saved.modelIds || []);
    setModelCatalog(saved.modelCatalog || []);
    setLoadingModels(false);
    setTesting(false);
    setAccessPin(saved.accessPin);

    setTestResult(null);
    void cloudApi
      .models()
      .then(res => {
        if (modelListEpoch.current!==epoch) return;
        setModels(res.models || []);
        if (!isSjtu && res.ok && res.models.length) {
          setModelIds(res.models.map(model=>model.id));
          setModelCatalog(res.models);
        }
      })
      .catch(() => {});
    return ()=>{modelListEpoch.current++;};
  }, [open, owner, canSave]);

  if (!open) return null;

  const serverHasKey = Boolean(cloud.health?.server_has_zhiyuan_key);

  function endpointOrigin(value:string) {
    try { return new URL(value.trim()).origin; } catch { return ''; }
  }

  function changeEndpoint(next:string) {
    if(next===baseUrl) return;
    modelListEpoch.current++;
    setBaseUrl(next);
    setCompanionModel('');restoreDot();
    setLoadingModels(false);
    setTesting(false);
    setModelIds([]);
    setModelCatalog([]);
    setModels([]);
    if(endpointOrigin(baseUrl)!==endpointOrigin(next)) {
      setApiKey('');
      setContextWindow('');
      setVisionModel('');
      setProfiles({});
    }
  }

  function selectProviderPreset(preset: typeof CUSTOM_PROVIDERS[number]) {
    setProviderPreset(preset.id);

    const saved = loadZhiyuanOverrides('custom');
    if (saved && (saved.baseUrl === preset.baseUrl || saved.providerPreset === preset.id)) {
      changeEndpoint(saved.baseUrl);
      setApiKey(saved.apiKey);
      setCompanionModel(saved.companionModel || '');restoreDot(saved);
      setCustomModel(saved.customModel || '');
      setContextWindow(saved.contextWindowTokens?.toString() || '');
      setVisionModel(saved.visionModel || '');
      setProfiles(saved.modelProfiles || {});
      setModelIds(saved.modelIds || []);
      setModelCatalog(saved.modelCatalog || []);
    } else if (preset.baseUrl) {
      changeEndpoint(preset.baseUrl);
      setCustomModel(preset.modelHint);
    } else if (isSjtuModelEndpoint(baseUrl)) {
      changeEndpoint('');
      setCustomModel('');
    }
    setTestResult(null);
  }

  function applySjtuOneClick() {
    const saved = loadZhiyuanOverrides('sjtu');
    const nextKey = isSjtuModelEndpoint(baseUrl) ? apiKey.trim() : saved?.apiKey || '';
    setProviderPreset('sjtu');
    changeEndpoint(SJTU_MODEL_URL);
    setApiKey(nextKey);
    setCustomModel('');

    setCloudRouting('auto', 'auto');
    saveZhiyuanOverrides({
      baseUrl: SJTU_MODEL_URL,
      apiKey: nextKey,
      accessPin: accessPin.trim(),
      providerPreset: 'sjtu',
      customModel: '',
    });
    void refreshCloudHealth();
    setTestResult({
      ok: true,
      message: serverHasKey
        ? '已一键接入上海交大「致远一号」（服务端全局 Key 已就绪，支持智能三通道分流）'
        : '已一键填入上海交大「致远一号」网关地址，粘贴个人 Key 或通知文本即可启用',
    });
  }

  function handleNoticePaste(raw: string) {
    setNoticeText(raw);
    const extracted = extractZhiyuanKeyFromNotice(raw);
    if (extracted) {
      setProviderPreset('sjtu');
      changeEndpoint('https://models.sjtu.edu.cn/api/v1');
      setApiKey(extracted);
      setCustomModel('');
      setTestResult({
        ok: true,
        message: `已自动识别致远一号 Key (${extracted.slice(0, 7)}…${extracted.slice(-4)})，请点击测试或保存`,
      });
    }
  }

  async function persistOverrides() {
    const cleanUrl = baseUrl.trim();
    if (!endpointOrigin(cleanUrl) || !/^https?:\/\//i.test(cleanUrl)) {
      setTestResult({ok:false,message:'请输入完整的 HTTP 或 HTTPS 接口地址'});
      return;
    }
    const cleanModel = customModel.trim();
    const contextWindowTokens = !isSjtuModelEndpoint(cleanUrl) && contextWindow.trim() ? Number(contextWindow.trim()) : undefined;
    if (contextWindowTokens !== undefined && (!Number.isInteger(contextWindowTokens) ||
      contextWindowTokens < MIN_CUSTOM_CONTEXT_TOKENS || contextWindowTokens > MAX_CUSTOM_CONTEXT_TOKENS)) {
      setTestResult({ok:false,message:'上下文窗口请输入 8,192 到 2,000,000 之间的整数 token 数'});
      return;
    }
    let next: ZhiyuanLocalOverrides = {
      baseUrl: cleanUrl,
      apiKey: apiKey.trim(),
      accessPin: accessPin.trim(),
      providerPreset,
      companionProtocol:dotProtocol, companionEffort:dotEffort,
      companionModel: isSjtuModelEndpoint(cleanUrl) ? '' : companionModel.trim(),
      customModel: cleanModel,
      modelIds,
      contextWindowTokens,
      modelCatalog: modelCatalog.map(({id,supports_vision,supports_reasoning,reasoning_efforts}) => ({id,supports_vision,supports_reasoning,reasoning_efforts})),
      visionModel:visionModel.trim(),
      modelProfiles:profiles,
    };
    if (rememberModel && !isSjtuModelEndpoint(cleanUrl) && canSave) {
      if (getCloudState().authStatus?.account?.tenant_id !== owner) return;
      setSavingModel(true);
      try {
        const saved = await cloudApi.saveAccountModel({
          base_url: cleanUrl, ...(next.apiKey ? { api_key: next.apiKey } : {}), model: cleanModel, companion_model: next.companionModel, companion_protocol:dotProtocol, companion_effort:dotEffort,
          model_ids: modelIds.slice(0, 150), context_tokens: contextWindowTokens, vision_model: next.visionModel || '',
          model_profiles: profiles, model_catalog: next.modelCatalog?.slice(0, 150),
        });
        if (getCloudState().authStatus?.account?.tenant_id !== owner) return;
        applyAccountModel(saved.profile);
        next = { ...next, baseUrl: saved.profile.base_url, apiKey: '', accountManaged: true };
        setApiKey('');
      } catch (error) {
        setTestResult({ ok: false, message: error instanceof Error ? error.message : '云端连接保存失败' });
        return;
      } finally { setSavingModel(false); }
    }
    saveZhiyuanOverrides(next);
    if (cleanModel) {
      setCloudRouting(isSjtuModelEndpoint(cleanUrl) ? cloud.channel : 'auto', cleanModel);
    } else {
      setCloudRouting(isSjtuModelEndpoint(cleanUrl) ? cloud.channel : 'auto', 'auto');
    }
    void refreshCloudHealth();
    return next;
  }

  async function loadModelsForDraft() {
    const epoch=++modelListEpoch.current;
    setLoadingModels(true);
    setTestResult(null);
    try {
      const existing=loadZhiyuanOverrides('custom');
      const result=await cloudApi.models({baseUrl:baseUrl.trim(),apiKey:apiKey.trim(),accessPin:accessPin.trim(),
        accountManaged:!apiKey.trim()&&existing?.baseUrl===baseUrl.trim()&&existing?.accountManaged});
      if (modelListEpoch.current!==epoch) return;
      if (!result.ok || !result.models.length) throw new Error(result.error || '该服务未返回模型列表，可手动填写模型 ID');
      setModels(result.models);
      setModelIds(result.models.map(item=>item.id));
      setModelCatalog(result.models);
      setTestResult({ok:true,message:`已获取 ${result.models.length} 个模型 ID`});
    } catch (error) {
      if (modelListEpoch.current===epoch) setTestResult({ok:false,message:error instanceof Error?error.message:'无法获取模型列表'});
    } finally {
      if (modelListEpoch.current===epoch) setLoadingModels(false);
    }
  }

  async function runConnectionTest() {
    const config = await persistOverrides();
    if (!config) return;
    const epoch=++modelListEpoch.current;
    setLoadingModels(false);
    setTesting(true);
    setTestResult(null);
    const probeModel = isSjtuModelEndpoint(config.baseUrl) ? undefined : pickCustomChatModel(config, '', false);
    try {
      const res = await cloudApi.testZhiyuan(true, probeModel);
      if (modelListEpoch.current!==epoch) return;
      setModels(res.models || []);
      if (!isSjtuModelEndpoint(config.baseUrl) && res.ok && res.models.length) {
        const modelIds = res.models.map(model => model.id);
        const modelCatalog = res.models.map(({id,supports_vision,supports_reasoning,reasoning_efforts}) => ({id,supports_vision,supports_reasoning,reasoning_efforts}));
        setModelIds(modelIds);
        setModelCatalog(modelCatalog);
        if (config.accountManaged) {
          const saved = await cloudApi.saveAccountModel({
            base_url: config.baseUrl, model: config.customModel || '', companion_model: config.companionModel, companion_protocol:config.companionProtocol, companion_effort:config.companionEffort, model_ids: modelIds.slice(0,150),
            vision_model: config.visionModel || '', context_tokens: config.contextWindowTokens,
            model_profiles: config.modelProfiles || {}, model_catalog: modelCatalog.slice(0,150),
          });
          if (modelListEpoch.current!==epoch || getCloudState().authStatus?.account?.tenant_id !== owner) return;
          applyAccountModel(saved.profile);
          setCloudRouting('auto', saved.profile.model || 'auto');
        }
        saveZhiyuanOverrides({ ...config, modelIds, modelCatalog });
      }
      if (res.ok && res.probe_ok !== false) {
        setTestResult({
          ok: true,
          latency: res.probe_latency_ms || res.latency_ms,
          message: `网关连通成功 · ${res.models.length} 个可用模型 · 探针(${res.probe_model || 'auto'})响应 ${res.probe_reply || 'OK'}`,
        });
      } else {
        setTestResult({
          ok: false,
          latency: res.latency_ms,
          message: res.error || '连接测试未通过',
        });
      }
    } catch (err) {
      if (modelListEpoch.current!==epoch) return;
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : '测试请求失败',
      });
    } finally {
      if (modelListEpoch.current===epoch) setTesting(false);
    }
  }

  const quotaPresets = [100_000, 200_000, 500_000, 1_000_000];
  const isFreeAccess = Boolean(cloud.health?.demo_free_access ?? usage.demoFreeAccess);
  const isSjtuGateway = isSjtuModelEndpoint(baseUrl);
  const activeId = customModel.trim();
  const profile = activeId && Object.hasOwn(profiles,activeId) ? profiles[activeId] : undefined;
  const modelProfile: CustomModelProfile = profile ?? {vision:true,thinkingProtocol:'provider',thinkingEnabled:false};
  function updateModelProfile(next:Partial<CustomModelProfile>) {
    if (activeId) setProfiles(current=>({...current,[activeId]:{...modelProfile,...next}}));
  }
  const visibleModels = isSjtuGateway
    ? models.filter(item => ['deepseek-chat', 'deepseek-reasoner', 'qwen'].includes(item.id))
    : models;
  const usagePct = Math.min(
    100,
    Math.round((usage.totalTokensToday / Math.max(1, usage.dailyTokenQuota)) * 100),
  );

  return (
    <Modal
      title="模型与连接" wide onClose={onClose}
    >
      <div className="cloud-modal-stack model-settings">
        <div className="cloud-channel-pills model-providers" role="group" aria-label="选择服务商">
          <button type="button" aria-label="一键配置致远一号" className={`cloud-pill-option ${isSjtuGateway?'is-active':''}`}
            onClick={()=>{if (!isSjtuGateway) applySjtuOneClick()}}>致远一号</button>
            {CUSTOM_PROVIDERS.map(item => (
              <m.button
                key={item.id}
                type="button"
                whileTap={JELLY_TAP}
                className={`cloud-pill-option ${providerPreset === item.id ? 'is-active' : ''}`}
                onClick={() => selectProviderPreset(item)}
              >
                {item.label}
              </m.button>
            ))}
        </div>
        <div className="model-credentials" hidden={isSjtuGateway}>
          <div className="cloud-field-row">
            <label htmlFor="zy-base-url">接口地址 · Base URL</label>
            <input
              id="zy-base-url"
              className="cloud-input"
              value={baseUrl}
              onChange={e => {
                changeEndpoint(e.target.value);
                if (!isSjtuModelEndpoint(e.target.value)) {
                  setProviderPreset(cur => (cur === 'sjtu' ? 'custom' : cur));
                }
              }}
              placeholder="https://api.openai.com/v1"
            />
          </div>

            <div className="cloud-field-row">
              <label htmlFor="zy-api-key">
                API Key<span className="sr-only">（自定义 / 私人密钥）</span>
              </label>
              <input
                id="zy-api-key"
                type="password"
                className="cloud-input"
                value={apiKey}
                onChange={e => setApiKey(e.target.value)}
                placeholder={rememberModel && loadZhiyuanOverrides('custom')?.accountManaged &&
                  loadZhiyuanOverrides('custom')?.baseUrl === baseUrl.trim().replace(/\/+$/, '')
                  ? '已加密保存，留空沿用原 Key' : 'sk-...'}
              />
            </div>
          <div className="cloud-field-row">
            <label htmlFor="zy-custom-model">砚思模型</label>
              <input
                id="zy-custom-model"
                className="cloud-input"
                value={customModel}
                list={modelIds.length ? 'zy-model-ids' : undefined}
                onChange={e => setCustomModel(e.target.value)}
                placeholder={
                  CUSTOM_PROVIDERS.find(p => p.id === providerPreset)?.modelHint ||
                  '可留空，由模型列表智能选择'
                }
              />
          </div>
          <div className="cloud-field-row">
            <label htmlFor="zy-companion-model">涵鹿模型</label>
            <input id="zy-companion-model" className="cloud-input" value={companionModel}
              list="zy-model-ids" onChange={event=>{setCompanionModel(event.target.value);restoreDot()}}
              placeholder="留空跟随砚思默认模型"/>
          </div>
          <div className="model-id-row">
            <span>可直接填写模型 ID，或从列表选择</span>
            <div className="yansi-inline-actions"><button type="button" className="button secondary" disabled={testing || loadingModels || !baseUrl.trim()} onClick={()=>void loadModelsForDraft()}>
              {loadingModels?'正在获取模型…':'获取模型列表'}
            </button></div>
            <datalist id="zy-model-ids">{modelIds.map(id=><option value={id} key={id}/>)}</datalist>
          </div>
        </div>
        {!isSjtuGateway && <div className="cloud-field-row">
          <label htmlFor="zy-custom-context">上下文窗口 · tokens</label>
          <div className="model-sizes" role="group" aria-label="上下文预设">
            {[0,32,64,128,256,512,1024].map(k=><button type="button" key={k}
              aria-pressed={Number(contextWindow)===k*1024}
              onClick={()=>setContextWindow(k?String(k*1024):'')}>{k===0?'自动':k===1024?'1M':k+'K'}</button>)}
            <input
              id="zy-custom-context"
              className="cloud-input"
              type="number"
              min={MIN_CUSTOM_CONTEXT_TOKENS}
              max={MAX_CUSTOM_CONTEXT_TOKENS}
              step={1}
              value={contextWindow}
              onChange={event => setContextWindow(event.target.value)}
              placeholder="自动"
            />
          </div>
        </div>}
        {isSjtuGateway && <div className="cloud-field-row">
          <div className="cloud-field-head">
            <span>响应模式</span>
            <small>传图由千问提取信息，再交给当前文字模型推理</small>
          </div>
          <div className="cloud-channel-pills">
            {(
              [
                ['auto', '智能分流'],
                ['chat', '极速对话 (Chat)'],
                ['reasoning', '深度推理 (Reasoner)'],
                ['vision', '多模态识图 (Vision)'],
              ] as Array<[CloudChannel, string]>
            ).map(([ch, label]) => (
              <m.button
                key={ch}
                type="button"
                whileTap={JELLY_TAP}
                className={`cloud-pill-option ${cloud.channel === ch && !customModel.trim() && cloud.explicitModel === 'auto' ? 'is-active' : ''}`}
                onClick={() => {
                  setCustomModel('');
                  setCloudRouting(ch, 'auto');
                }}
              >
                {label}
              </m.button>
            ))}
          </div>
          {visibleModels.length > 0 && <details><summary>指定致远模型</summary>
            <div className="cloud-model-grid">
              {visibleModels.map(item => (
                <m.button
                  key={item.id}
                  type="button"
                  whileTap={JELLY_TAP}
                  className={`cloud-model-card ${(customModel.trim() || cloud.explicitModel) === item.id ? 'is-active' : ''}`}
                  onClick={() => {
                    setCustomModel(item.id);
                    setCloudRouting((item.channel as CloudChannel) || 'auto', item.id);
                  }}
                >
                  <strong>
                    {item.id}
                    {item.label && item.label !== item.id ? ` · ${item.label}` : ''}
                    {item.context_window ? ` · ${Math.round(item.context_window / 1024)}k` : ''}
                  </strong>
                  <span>{item.description}</span>
                </m.button>
              ))}
            </div>
          </details>}
        </div>}

        {isSjtuGateway && <>
        <section className="yansi-api-card" aria-label="双智能体上下文窗口档位">
          <div className="cloud-field-head">
            <strong>上下文窗口</strong>
            <small>DeepSeek 最高 512K · Qwen 最高 256K</small>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>主智能体 · 砚思</span>
              <div className="cloud-channel-pills" role="group" aria-label="砚思上下文窗口选择">
                {FORGE_CONTEXT_OPTIONS.map(opt => {
                  const kLabel = `${Math.round(opt / 1024)}k`;
                  return (
                    <m.button
                      key={`forge-${opt}`}
                      type="button"
                      whileTap={JELLY_TAP}
                      className={`cloud-pill-option ${cloud.forgeContextTokens === opt ? 'is-active' : ''}`}
                      onClick={() => setForgeContextTokens(opt)}
                    >
                      {kLabel}{opt === 524_288 ? ' (推荐)' : ''}
                    </m.button>
                  );
                })}
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12, fontWeight: 600 }}>私人助理 · 涵鹿</span>
              <div className="cloud-channel-pills" role="group" aria-label="涵鹿上下文窗口选择">
                {COMPANION_CONTEXT_OPTIONS.map(opt => {
                  const kLabel = `${Math.round(opt / 1024)}k`;
                  return (
                    <m.button
                      key={`comp-${opt}`}
                      type="button"
                      whileTap={JELLY_TAP}
                      className={`cloud-pill-option ${cloud.companionContextTokens === opt ? 'is-active' : ''}`}
                      onClick={() => setCompanionContextTokens(opt)}
                    >
                      {kLabel}{opt === 32_768 ? ' (极速)' : opt === 131_072 ? ' (推荐)' : ''}
                    </m.button>
                  );
                })}
              </div>
            </div>
          </div>
        </section>

        </>}
        <details className="model-extra" key={isSjtuGateway?'sjtu':'custom'}>
          <summary>{isSjtuGateway?'校内密钥与访问设置':'高级设置'}</summary>
          <div className="cloud-field-row">
            {isSjtuGateway ? <>
              <label htmlFor="zy-campus-key">个人 API Key{serverHasKey?'（留空使用校内共享连接）':''}</label>
              <input id="zy-campus-key" type="password" className="cloud-input" value={apiKey} onChange={e=>setApiKey(e.target.value)} placeholder="sk-…"/>
                <div className="cloud-field-row">
                  <label htmlFor="zy-notice-paste">整段粘贴「交我办」开通通知（自动识别 sk-...）</label>
                  <textarea
                    id="zy-notice-paste"
                    className="cloud-textarea"
                    rows={2}
                    value={noticeText}
                    onChange={e => handleNoticePaste(e.target.value)}
                    placeholder="粘贴开通通知文本后，系统会自动提取 sk- 密钥并配置致远一号地址…"
                  />
                </div>
                <div className="cloud-link-group" style={{ flexDirection: 'row', gap: 14 }}>
                  <a href="https://my.sjtu.edu.cn" target="_blank" rel="noreferrer">
                    交我办申请 <ExternalLink size={12} />
                  </a>
                  <a href="https://aic.sjtu.edu.cn/top" target="_blank" rel="noreferrer">
                    算力平台用量监控 <ExternalLink size={12} />
                  </a>
                </div>
            </> : <>
            {activeId&&<>
              <label><input type="checkbox" checked={modelProfile.vision} onChange={event=>updateModelProfile({vision:event.target.checked})}/> 当前模型支持图片</label>
              {!modelProfile.vision&&<label>备用看图模型 ID<input className="cloud-input" list={modelIds.length?'zy-model-ids':undefined} value={visionModel} onChange={event=>setVisionModel(event.target.value)} placeholder="从列表选择或填写看图模型 ID"/></label>}
            </>}
            {(['砚思','涵鹿'] as const).map(role=>{
              const dot=role==='涵鹿';
              const id=dot ? companionModel.trim() || activeId : activeId;
              if(!id)return null;
              const levels=modelCatalog.find(item=>item.id===id)?.reasoning_efforts;
              const protocol=dot?dotProtocol:modelProfile.thinkingProtocol;
              return <div className="cloud-field-row" key={role}>
                <label>{role}思考参数格式<select className="cloud-input" value={protocol} onChange={event=>{
                  const next=event.target.value as ThinkingProtocol;
                  if(dot){setDotProtocol(next);setDotEffort('auto')}
                  else updateModelProfile({thinkingProtocol:next,thinkingEnabled:true,effort:'auto'});
                }}>
                  <option value="provider">跟随服务商默认</option>
                  <option value="deepseek">DeepSeek thinking</option>
                  <option value="qwen">Qwen enable_thinking</option>
                  <option value="openai">OpenAI reasoning_effort</option>
                </select></label>
                {(protocol==='openai'||(protocol==='provider'&&!!levels?.length)) && <EffortControl label={role+'思考强度'} levels={levels}
                  value={dot?dotEffort:modelProfile.effort ?? (modelProfile.thinkingEnabled?'medium':'auto')}
                  onChange={effort=>{
                    if(dot){setDotProtocol('openai');setDotEffort(effort)}
                    else updateModelProfile({thinkingProtocol:'openai',thinkingEnabled:true,effort});
                  }}/>}
              </div>;
            })}
            </>}
          <div className="cloud-field-row">
            <label htmlFor="zy-pin">网关访问口令（可选）</label>
            <input
              id="zy-pin"
              type="password"
              className="cloud-input"
              value={accessPin}
              onChange={e => setAccessPin(e.target.value)}
              placeholder="本地或服务端未设口令可留空"
            />
          </div>
          </div>
        </details>
        {!isFreeAccess && (
          <section className="yansi-api-card" aria-label="每日用量额度监控设置">
            <div className="cloud-field-head">
              <strong style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <Gauge size={14} />{' '}
                {`今日用量额度 · ${formatTokenCount(usage.totalTokensToday)} / ${formatTokenCount(usage.dailyTokenQuota)} (${usagePct}%)`}
              </strong>
              <small>今日请求 {usage.requestsToday} 次</small>
            </div>
            <div className="cloud-channel-pills">
              {quotaPresets.map(q => (
                <m.button
                  key={q}
                  type="button"
                  whileTap={JELLY_TAP}
                  className={`cloud-pill-option ${usage.dailyTokenQuota === q ? 'is-active' : ''}`}
                  onClick={() => void updateDailyQuota(q, cloud.online)}
                >
                  每日 {formatTokenCount(q)}
                </m.button>
              ))}
            </div>
          </section>
        )}

        {testResult && (
          <div className={`cloud-status-box ${testResult.ok ? 'is-ok' : 'is-err'}`}>
            {testResult.ok ? <CheckCircle2 size={16} /> : <XCircle size={16} />}
            <span>
              {testResult.message}
              {typeof testResult.latency === 'number' && ` (${testResult.latency} ms)`}
            </span>
          </div>
        )}

        <div className="cloud-modal-actions">
          {!isSjtuModelEndpoint(baseUrl) && cloud.authStatus?.account?.can_save_connections && (
            <label className="yansi-api-remember">
              <input type="checkbox" checked={rememberModel} onChange={event => setRememberModel(event.target.checked)}/>
              加密保存到砚思账号，退出后保留
            </label>
          )}
          {loadZhiyuanOverrides('custom')?.accountManaged && !isSjtuModelEndpoint(baseUrl) && (
            <button type="button" className="text-button" disabled={savingModel} onClick={() => {
              setSavingModel(true);
              void cloudApi.deleteAccountModel().then(() => {
                applyAccountModel(null);
                setRememberModel(false);
                setTestResult({ok:true,message:'已移除账号中的云端 API 连接'});
              }).catch(error => setTestResult({ok:false,message:String(error)})).finally(() => setSavingModel(false));
            }}>移除云端连接</button>
          )}
          <m.button
            type="button"
            whileTap={JELLY_TAP}
            className="button secondary"
            onClick={() => void runConnectionTest()}
            disabled={testing || loadingModels || savingModel}
          >
            {testing ? <LoaderCircle size={14} className="spin" /> : <Wifi size={14} />}
            <span>{testing ? '正在探测接口…' : '测试连通并保存'}</span>
          </m.button>
          <m.button
            type="button"
            whileTap={JELLY_TAP}
            className="button primary"
            disabled={savingModel || testing}
            onClick={() => void persistOverrides().then(saved => { if (saved) onClose(); })}
          >
            保存完成
          </m.button>
        </div>
      </div>
    </Modal>
  );
}
