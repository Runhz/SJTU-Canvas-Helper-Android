import * as runtime from './runtime';
import { useMemo, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { RequestTrend } from './RequestTrend';
import { Gauge } from 'lucide-react';
import './chatMetrics.css';
import { registerBackHandler } from './backStack';
import type { Conversation } from './chatHistory';
import { compactConversationNow } from './chatSession';
import { getChatModelConfig } from './chatModelRouting';
import { cloudChatHistory, isSjtuModelEndpoint } from './cloud/cloudApi';
import { getActiveCustomModel, isUsingSjtuGateway, useCloudStore } from './cloud/cloudStore';

const NEAR_CAPACITY = 85;
const tokenNumber = new Intl.NumberFormat('zh-CN');

function estimateHistoryTokens(messages: Conversation['messages']): number {
  return cloudChatHistory(messages).reduce((total, { content }) => {
    let textTokens = 0;
    for (const character of content) {
      textTokens += character.charCodeAt(0) <= 127 ? 0.28 : 1.15;
    }
    return total + 4 + (content ? Math.ceil(textTokens) + 2 : 0);
  }, 0);
}
const sampleSeconds = (s: { decodeSeconds?: number; elapsed: number }) =>
  s.decodeSeconds && s.decodeSeconds > 0 ? s.decodeSeconds : s.elapsed;

export function ChatContextIndicator({ conversation, hidden = false }: { conversation: Conversation; hidden?: boolean }) {
  const cloud = useCloudStore();
  const [nativeManual,setNativeManual]=useState<number | undefined>();
  const [nativeCap,setNativeCap]=useState<number | undefined>();
  const [nativeReady,setNativeReady]=useState(!runtime.NATIVE);
  const [compactBusy,setCompactBusy]=useState(false);
  const [compactNotice,setCompactNotice]=useState<{ok:boolean;message:string}>();
  const panelId = useRef(`ci-${Math.random().toString(36).slice(2, 9)}`);
  useEffect(()=>{
    if(!runtime.NATIVE)return;
    let alive=true;
    const update=()=>void runtime.savedSettings().then(async settings=>{
      const account=settings.accounts.find(a=>a.accountId===settings.currentId);
      if(!alive)return;
      if(!account){setNativeManual(undefined);setNativeCap(undefined);setNativeReady(true);return;}
      const manual=account.contextWindowTokens;
      const cap=account.modelKey&&runtime.modelCapabilities?(await runtime.modelCapabilities(account).catch(()=>null))?.contextTokens:null;
      if(alive){setNativeManual(manual);setNativeCap(cap||undefined);setNativeReady(true);}
    }).catch(()=>{});
    update();window.addEventListener('mobile-model-changed',update);
    return()=>{alive=false;window.removeEventListener('mobile-model-changed',update)};
  },[conversation.scope]);
  const [panel,setPanel] = useState<{kind:'context'|'stats';left:number;top:number;above:boolean}>();
  useEffect(()=>{if(hidden)setPanel(undefined);},[hidden]);
  function close(){setPanel(undefined)}
  function toggle(el:HTMLElement,kind:'context'|'stats'){
    if(panel?.kind===kind)return close();
    const box=el.getBoundingClientRect();
    const above=box.top>innerHeight-box.bottom;
    setPanel({kind,left:Math.max(10,Math.min(innerWidth-324,box.right-314)),top:above?box.top-8:box.bottom+8,above});
  }
  useEffect(()=>{
    if(!panel)return;
    const dismiss=(e:Event)=>{if(!(e.target instanceof Element && e.target.closest('.chat-metrics,.chat-context-button,.chat-speed')))close()};
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape')close()};
    window.addEventListener('keydown',escape);
    window.addEventListener('pointerdown',dismiss,true);
    window.addEventListener('scroll',dismiss,true);
    window.addEventListener('resize',close);
    return ()=>{
      window.removeEventListener('keydown',escape);
      window.removeEventListener('pointerdown',dismiss,true);
      window.removeEventListener('scroll',dismiss,true);
      window.removeEventListener('resize',close);
    };
  },[panel]);
  useEffect(()=>{
    if(!panel||!runtime.NATIVE)return;
    const detail={id:`chat-metrics-${panelId.current}`,active:true};
    window.dispatchEvent(new CustomEvent('yansi-native-occlusion',{detail}));
    return()=>{
      window.dispatchEvent(new CustomEvent('yansi-native-occlusion',{detail:{...detail,active:false}}));
    };
  },[panel]);
  useEffect(()=>{
    if(!panel)return;
    return registerBackHandler(60,()=>{close();return true;});
  },[panel]);
  const trigger=(kind:'context'|'stats')=>({
    'aria-expanded':panel?.kind===kind,
    'data-chat-hint':panel?.kind===kind ? undefined :
      kind==='context'?'查看上下文用量和剩余空间':'查看生成速度和会话统计',
    onClick:(e:React.MouseEvent<HTMLElement>)=>toggle(e.currentTarget,kind),
  });
  const reported = conversation.contextUsage;
  const hasReport = reported && Number.isFinite(reported.usedTokens) && reported.usedTokens >= 0
    && Number.isFinite(reported.windowTokens) && reported.windowTokens > 0;
  const estimate = useMemo(
    () => hasReport ? 0 : estimateHistoryTokens(conversation.messages),
    [conversation.messages, hasReport],
  );
  const selection = conversation.modelSelection;
  const config = getChatModelConfig(selection);
  const isSjtu = config ? isSjtuModelEndpoint(config.baseUrl) : isUsingSjtuGateway();
  const model = selection?.source === 'custom' ? selection.model : !selection ? getActiveCustomModel() : null;
  const channel = selection?.source === 'sjtu' ? selection.channel : cloud.channel;
  const modelWindow = model?.toLowerCase().includes('qwen') || (isSjtu && channel === 'vision')
    ? 262_144
    : isSjtu ? cloud.health?.context_window || 524_288 : 128_000;
  const companion = conversation.payload.args.cloudArchetype === 'companion' || cloud.archetype === 'companion';
  const manualLimit = runtime.NATIVE ? nativeManual : config?.contextWindowTokens;
  const cap = runtime.NATIVE ? nativeCap : (companion ? modelWindow : Math.min(modelWindow, cloud.forgeContextTokens));
  const autoLimit = hasReport && reported.windowTokens > 0 ? reported.windowTokens : (cap || 128_000);
  const limit = manualLimit && manualLimit >= 1024 ? manualLimit : autoLimit;
  const limitPending = runtime.NATIVE && !nativeReady && !(manualLimit && manualLimit >= 1024);
  const used = hasReport ? reported.usedTokens : estimate;
  const percent = limitPending ? 0 : Math.min(100, used / limit * 100);
  const isNearCapacity = percent >= NEAR_CAPACITY;
  const status = isNearCapacity ? '接近上限' : '正常';
  const source = !hasReport ? '按对话文本估算' : reported.estimated ? '本地估算 Token（服务未返回 usage）' : '模型服务返回的真实 Token 用量';
  const details = `${status} · ${source} · ${tokenNumber.format(used)} / ${tokenNumber.format(limit)} tokens · ${percent.toFixed(1)}%`;

  const samples=useMemo(()=>conversation.messages.flatMap(m=>m.samples || []),[conversation.messages]);
  const last=samples.at(-1);
  const total=samples.reduce((n,s)=>n+s.input+s.output,0);
  const seconds=samples.reduce((n,s)=>n+sampleSeconds(s),0);
  const speed=samples.map(s=>sampleSeconds(s)>0?s.output/sampleSeconds(s):0);
  const peak=Math.max(...speed,0);
  const cachedSamples=samples.filter(s=>s.cached!=null&&s.input>0);
  const avgCacheHit=cachedSamples.length?cachedSamples.reduce((n,s)=>n+(s.cached||0)/s.input,0)/cachedSamples.length*100:undefined;
  const firstSamples=samples.filter(s=>s.first!=null&&s.first>=0);
  const avgFirst=firstSamples.length?firstSamples.reduce((n,s)=>n+(s.first||0),0)/firstSamples.length:undefined;
  const toolMs=conversation.messages.flatMap(m=>m.trace?.tools||[]).reduce((n,t)=>n+(t.durationMs||0),0);
  const groups: [string,string,string][]=[
    ['messages','对话消息','#557ad6'],['system','系统提示词','#ce7146'],['schemas','工具定义','#269487'],
    ['calls','工具调用参数','#9876cc'],['results','工具返回内容','#ca9651'],['images','图片','#c87199'],['overhead','消息格式开销','#87909e']
  ];
  const parts=reported?.parts || (hasReport?{other:used}:{messages:used});
  if(hasReport&&!reported.parts)groups.push(['other','未分类的历史用量','#87909e']);
  const rows=groups.filter(([key])=>parts[key]>0);
  const left=Math.max(0,limit-used);
  const fmt=(n:number)=>tokenNumber.format(n);
  const hiddenProps = hidden
    ? { style: { visibility: 'hidden', opacity: 0, pointerEvents: 'none' } as React.CSSProperties, tabIndex: -1, 'aria-hidden': true }
    : {};
  return (<>
    <button type="button" className="chat-context-button" aria-label="查看上下文用量" {...hiddenProps} {...trigger('context')}>
    <span
      className={`chat-context-meter${isNearCapacity ? ' is-near-capacity' : ''}`}
      role="meter"
      aria-label="当前对话的上下文窗口"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={limitPending ? undefined : Number(percent.toFixed(1))}
      aria-valuetext={details}
    >
      <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true">
        <circle className="chat-context-track" cx="10" cy="10" r="7.5" />
        {percent > 0 && (
          <circle cx="10" cy="10" r="7.5" pathLength="100" strokeDasharray={`${percent} 100`} transform="rotate(-90 10 10)" />
        )}
      </svg>
    </span><small className={limitPending?'is-limit-pending':''}>{limitPending?'--%':`${Math.round(percent)}%`}</small></button>
    <button type="button" className="chat-speed" aria-label="查看速率统计" {...hiddenProps} {...trigger('stats')}><Gauge size={16}/><small>{last?`${speed.at(-1)?.toFixed(0)} tok/s`:'速率'}</small></button>
    {panel && createPortal(<div className="chat-metrics" role="region" aria-label={panel.kind==='context'?'上下文窗口':'会话统计'}
      style={{left:panel.left,top:panel.top,transform:panel.above?'translateY(-100%)':undefined,
        maxHeight:Math.max(80,(panel.above?panel.top:innerHeight-panel.top)-12)}}>
      {panel.kind==='context'?<>
        <header><strong>上下文窗口</strong><small>{source}{reported?.compressed?' · 已压缩':''}</small></header>
        <div className="metric-line"><b>已使用 {limitPending?'--':percent.toFixed(1)}%</b><span>{fmt(used)} / {fmt(limit)} tokens</span></div>
        <div className="metric-bar">{rows.map(([key,,color])=><i key={key} style={{background:color,width:(parts[key]/Math.max(limit,used)*100)+'%'}}/>)}</div>
        {[...rows,['free','剩余空间','var(--line)']].map(([key,label,color])=>{
          const n=key==='free'?left:parts[key];
          return <div className="metric-part" key={key}><i style={{background:color}}/><span>{label}</span>
            <span>{fmt(n)}</span><span>{(n/limit*100).toFixed(1)}%</span></div>;
        })}
        {conversation.contextSummary?.text && (
          <details className="context-summary-box">
            <summary>已启用前情摘要压缩（原记录完整保留）</summary>
            <p>{conversation.contextSummary.text}</p>
          </details>
        )}
        <div className="context-compact-actions">
          {percent>=70 && !limitPending && <small>达到 70% 发送时将自动压缩</small>}
          <button type="button" className="button secondary compact" disabled={compactBusy} onClick={()=>{
            setCompactBusy(true);setCompactNotice(undefined);
            void compactConversationNow(conversation).then(res=>setCompactNotice(res)).catch(e=>setCompactNotice({ok:false,message:String(e)})).finally(()=>setCompactBusy(false));
          }}>{compactBusy?'正在用千问压缩…':'立即压缩上下文'}</button>
          {compactNotice && <small role="status">{compactNotice.message}</small>}
        </div>
        <footer>{hasReport ? reported.parts ? '组成明细来自模型服务返回的分类用量。' : '本次服务上报未包含分类明细。' : '发送后可查看系统提示词和工具的用量。'}</footer>
      </>:<>
        <header><strong>速率统计</strong><small>本对话</small></header>
        <div className="metric-line">提问轮次 / 已记录模型请求<span>{conversation.messages.filter(m=>m.role==='user').length} / {samples.length}</span></div>
        {last ? <>
          <div className="metric-line">最近模型<b>{last.model}</b></div>
          <div className="metric-line">累计 Token<span>{samples.some(s=>s.estimated)?'约 ':''}{fmt(total)}</span></div>
          <div className="metric-line">平均速度<span>{(samples.reduce((n,s)=>n+s.output,0)/Math.max(.001,seconds)).toFixed(1)} tok/s</span></div>
          <div className="metric-line">峰值 / 最近速度<span>{peak.toFixed(1)} / {speed.at(-1)?.toFixed(1)} tok/s</span></div>
          {avgFirst!==undefined && <div className="metric-line">首段平均延迟<span>{avgFirst.toFixed(2)} 秒</span></div>}
          {avgCacheHit!==undefined && <div className="metric-line">平均缓存命中<span>{avgCacheHit.toFixed(1)}%</span></div>}
          <RequestTrend samples={samples}/>
          <div className="metric-line">累计纯解码用时<span>{seconds.toFixed(1)} 秒</span></div>
          {toolMs>0 && <div className="metric-line">累计工具用时<span>{(toolMs/1000).toFixed(1)} 秒</span></div>}
          <footer>仅统计有记录的请求。速度优先按输出 Token 除以纯解码耗时（不含首 token 等待）计算；首段延迟单独统计。</footer>
        </>:<footer>模型返回用量后，这里会显示 Token、响应耗时和速度趋势。</footer>}
      </>}
    </div>,document.body)}
  </>);
}
