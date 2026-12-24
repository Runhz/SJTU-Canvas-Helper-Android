import { useEffect, useRef, useState } from 'react';
import { Maximize2, RotateCcw, Sparkles } from 'lucide-react';
import { Modal } from './Modal';
import { hapticTap } from './haptics';
import { NATIVE } from './runtime';

const CSP =
  "default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; font-src data:; connect-src 'none'; media-src data:;";

function baseCss(dark: boolean) {
  const bg = dark ? '#181412' : '#FAF7F2';
  const ink = dark ? '#F2ECE3' : '#241E1A';
  const muted = dark ? '#B8ABA0' : '#6F635B';
  const card = dark ? '#241F1C' : '#FFFFFF';
  const line = dark ? 'rgba(255,244,232,0.14)' : 'rgba(62,45,35,0.12)';
  const accent = dark ? '#DE6B4D' : '#B85F48';
  return `:root{--bg:${bg};--ink:${ink};--muted:${muted};--card:${card};--line:${line};--accent:${accent}}html,body{margin:0;padding:0;height:100%;overflow:auto;background:var(--bg);color:var(--ink);font:13px/1.55 -apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif}*{box-sizing:border-box}body{padding:14px}.wrap{height:100%;display:grid;place-items:center}svg{max-width:100%;max-height:100%}button,input,select{font:inherit;color:var(--ink);background:var(--card);border:1px solid var(--line);border-radius:8px;padding:4px 9px}button{background:var(--accent);color:#fff;border-color:var(--accent);cursor:pointer}`;
}

function fragment(code: string) {
  return code
    .replace(/<!doctype[^>]*>/gi, '')
    .replace(/<\/?html[^>]*>/gi, '')
    .replace(/<\/?head[^>]*>/gi, '')
    .replace(/<\/?body[^>]*>/gi, '')
    .trim();
}

const STATE_BRIDGE = `<script>(function(){var sel='input,select,textarea';function keyOf(el,i){return el.id?'id:'+el.id:el.name?'name:'+el.name+':'+(el.type||''):'idx:'+i+':'+(el.tagName||'');}function snap(){var out={};var els=document.querySelectorAll(sel);for(var i=0;i<els.length;i++){var el=els[i];out[keyOf(el,i)]=(el.type==='checkbox'||el.type==='radio')?el.checked:el.value;}return out;}function apply(values){if(!values||typeof values!=='object')return;var els=document.querySelectorAll(sel);for(var i=0;i<els.length;i++){var el=els[i],k=keyOf(el,i);if(!(k in values))continue;if(el.type==='checkbox'||el.type==='radio')el.checked=Boolean(values[k]);else el.value=values[k];try{el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}));}catch(e){}}}document.addEventListener('input',function(){parent.postMessage({type:'yansi-artifact-input',values:snap()},'*');});document.addEventListener('change',function(){parent.postMessage({type:'yansi-artifact-input',values:snap()},'*');});window.addEventListener('message',function(e){if(e.data&&e.data.type==='yansi-artifact-state')apply(e.data.state);});})();</script>`;

function documentFor(code: string, kind: 'html' | 'svg', dark: boolean) {
  const body = kind === 'svg' ? `<div class="wrap">${fragment(code)}</div>` : fragment(code);
  return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}"><style>${baseCss(dark)}</style></head><body>${body}${NATIVE?STATE_BRIDGE:''}</body></html>`;
}

function readDomDark(): boolean {
  return typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark';
}

function isClosedDocument(code: string, kind: 'html' | 'svg') {
  const trimmed = code.trimEnd();
  return kind === 'svg' ? /<\/svg>$/i.test(trimmed) : /<\/html>$/i.test(trimmed);
}

export function InteractiveArtifact({ code, kind }: { code: string; kind: 'html' | 'svg' }) {
  const [revision, setRevision] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const [dark, setDark] = useState(readDomDark);
  const [stableCode, setStableCode] = useState(code);
  const [updating, setUpdating] = useState(false);
  const inlineRef = useRef<HTMLIFrameElement>(null);
  const fullRef = useRef<HTMLIFrameElement>(null);
  const formValuesRef = useRef<Record<string, unknown>>({});

  useEffect(() => {
    if (!NATIVE) { setStableCode(code); setUpdating(false); return; }
    if (code === stableCode) {
      setUpdating(false);
      return;
    }
    setUpdating(true);
    const timer = window.setTimeout(() => {
      setStableCode(code);
      setUpdating(false);
    }, isClosedDocument(code, kind) ? 120 : 350);
    return () => window.clearTimeout(timer);
  }, [code, kind, stableCode]);

  useEffect(() => {
    if (!NATIVE) return;
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; values?: Record<string, unknown> } | null;
      if (!data || data.type !== 'yansi-artifact-input' || !data.values) return;
      const fromInline = Boolean(inlineRef.current && event.source === inlineRef.current.contentWindow);
      const fromFull = Boolean(fullRef.current && event.source === fullRef.current.contentWindow);
      if (fromInline || fromFull) formValuesRef.current = data.values;
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const pushState = (frame: HTMLIFrameElement | null) => {
    try {
      frame?.contentWindow?.postMessage({ type: 'yansi-artifact-state', state: formValuesRef.current }, '*');
    } catch {
      // The sandbox frame may still be initializing.
    }
  };

  useEffect(() => {
    setDark(readDomDark());
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return;
    const obs = new MutationObserver(() => {
      setDark(readDomDark());
    });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => obs.disconnect();
  }, []);

  const srcDoc = documentFor(stableCode, kind, dark);
  const frameKey = `${revision}:${dark ? 'dark' : 'light'}`;
  const resetExperiment = () => {
    formValuesRef.current = {};
    setRevision(r => r + 1);
  };

  return (
    <>
      <figure className={NATIVE?`interactive-artifact${updating ? ' is-artifact-updating' : ''}`:'interactive-artifact'}>
        <figcaption>
          <span>
            <Sparkles size={14} />
            交互原理实验室
          </span>
          <div className="interactive-artifact-actions">
            <button
              type="button"
              aria-label="重置交互图解"
              title="重置参数"
              onClick={() => {
                hapticTap();
                resetExperiment();
              }}
            >
              <RotateCcw size={13} />
            </button>
            <button
              type="button"
              aria-label="全屏查看交互图解"
              title="全屏把玩"
              onClick={() => {
                hapticTap();
                setFullscreen(true);
              }}
            >
              <Maximize2 size={13} />
            </button>
          </div>
        </figcaption>
        {NATIVE ? (
          <div className="interactive-artifact-stage">
            <span className={`interactive-artifact-updating${updating ? ' is-visible' : ''}`} aria-hidden={!updating}>
              正在更新…
            </span>
            <iframe
              key={`inline:${frameKey}`}
              ref={inlineRef}
              title="AI 交互图解"
              sandbox="allow-scripts"
              referrerPolicy="no-referrer"
              loading="lazy"
              srcDoc={srcDoc}
              onLoad={() => pushState(inlineRef.current)}
            />
          </div>
        ) : (
          <iframe
            key={`inline:${frameKey}`}
            title="AI 交互图解"
            sandbox="allow-scripts"
            referrerPolicy="no-referrer"
            loading="lazy"
            srcDoc={srcDoc}
          />
        )}
      </figure>

      {fullscreen && (
        <Modal
          fullscreen
          title="交互原理实验室"
          subtitle={kind === 'svg' ? '矢量结构图解 · 支持参数重绘' : '本地隔离沙箱 · 可调参仿真'}
          onClose={() => setFullscreen(false)}
        >
          <div className="interactive-artifact-modal">
            <div className="interactive-artifact-modal-bar">
              <button
                type="button"
                className="button secondary"
                onClick={() => {
                  hapticTap();
                resetExperiment();
                }}
              >
                <RotateCcw size={14} />
                重置实验状态
              </button>
            </div>
            <iframe
              key={`full:${frameKey}`}
              ref={NATIVE ? fullRef : undefined}
              title="AI 交互图解全屏"
              sandbox="allow-scripts"
              referrerPolicy="no-referrer"
              srcDoc={srcDoc}
              onLoad={NATIVE ? () => pushState(fullRef.current) : undefined}
            />
          </div>
        </Modal>
      )}
    </>
  );
}
