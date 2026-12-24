import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import {createContext, isValidElement, memo, useContext, useEffect, useRef, useState, type ReactNode} from 'react';
import {Check, Copy} from 'lucide-react';
import {InteractiveArtifact} from './InteractiveArtifact';
import {copyText} from './cloud/clipboard';
import {loadZhiyuanOverrides} from './cloud/cloudApi';
import {NATIVE} from './runtime';

function resolveSafeImageSrc(rawSrc?:string):string|null{
  if(!rawSrc)return null;
  const trimmed=rawSrc.trim();
  if(!trimmed)return null;
  if(/^data:image\/(?:png|jpeg|jpg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)){
    return trimmed;
  }
  if(/^(?:\.?\/api\/v1\/artifacts\/)[A-Za-z0-9._\-/%?=&]+$/.test(trimmed)){
    const pin=loadZhiyuanOverrides().accessPin.trim();
    if(pin&&!/(?:\?|&)pin=/.test(trimmed)){
      const sep=trimmed.includes('?')?'&':'?';
      return `${trimmed}${sep}pin=${encodeURIComponent(pin)}`;
    }
    return trimmed;
  }
  return null;
}

function extractCodeText(node:ReactNode):string{
  if(typeof node==='string'||typeof node==='number')return String(node);
  if(Array.isArray(node))return node.map(extractCodeText).join('');
  if(isValidElement<{children?:ReactNode}>(node))return extractCodeText(node.props.children);
  return '';
}

function parseLatexThreeLineTable(code:string):{caption?:string;headers:string[];rows:string[][]}|null{
  const tabMatch=/\\begin\{tabular\}\{[^}]*\}([\s\S]*?)\\end\{tabular\}/.exec(code);
  if(!tabMatch)return null;
  const captionMatch=/\\caption\{([^}]*)\}/.exec(code);
  const body=tabMatch[1]
    .replace(/\\(?:top|mid|bottom)rule/g,'')
    .replace(/\\hline/g,'')
    .trim();
  const rawRows=body.split(/\\\\/).map(r=>r.trim()).filter(Boolean);
  if(rawRows.length<2)return null;
  const cleanCell=(c:string)=>c
    .replace(/\\textbf\{([^}]*)\}/g,'$1')
    .replace(/\\(?:text|mathrm|emph|textit)\{([^}]*)\}/g,'$1')
    .replace(/\$([^$]+)\$/g,'$1')
    .replace(/\\([%_&#])/g,'$1')
    .trim();
  const parsed=rawRows.map(r=>r.split('&').map(cleanCell));
  return {
    caption:captionMatch?.[1]?cleanCell(captionMatch[1]):undefined,
    headers:parsed[0],
    rows:parsed.slice(1).filter(r=>r.some(Boolean)),
  };
}

function CodeBlock({children}:{children?:ReactNode}){
  const [copyState,setCopyState]=useState<'idle'|'copied'|'failed'>('idle');
  const copied=copyState==='copied';
  const copyLabel=copied?'已复制':copyState==='failed'?'复制失败，请重试':'复制';
  const timer=useRef<ReturnType<typeof setTimeout>>();
  useEffect(()=>()=>clearTimeout(timer.current),[]);
  const child=Array.isArray(children)?children[0]:children;
  const props=(child as {props?:{className?:string;children?:ReactNode}}|undefined)?.props;
  const rawClass=String(props?.className||'');
  const langMatch=/language-([a-zA-Z0-9_+-]+)/.exec(rawClass);
  const lang=langMatch?.[1]?.toLowerCase();
  const codeText=extractCodeText(props?.children??children).replace(/\n$/,'');
  if(lang==='html'||lang==='svg')return <InteractiveArtifact kind={lang} code={codeText}/>;
  const tablePreview=(lang==='latex'||lang==='tex')?parseLatexThreeLineTable(codeText):null;
  async function copyCode(){
    const ok=await copyText(codeText);
    setCopyState(ok?'copied':'failed');
    clearTimeout(timer.current);
    timer.current=setTimeout(()=>setCopyState('idle'),1800);
  }
  const sourceCard=<div className="code-block-card"><div className="code-block-head"><span className="code-block-lang">{(lang||'text').toUpperCase()}</span><button type="button" className={`code-block-copy ${copied?'is-copied':''}`} aria-label={copyState==='failed'?copyLabel:copied?'已复制代码':'复制代码'} onClick={()=>void copyCode()}>{copied?<Check size={13}/>:<Copy size={13}/>}<span aria-live="polite">{copyLabel}</span></button></div><pre>{children}</pre></div>;
  if(tablePreview){
    return <div className="latex-table-preview-wrap">
      {tablePreview.caption&&<p className="latex-table-caption">{tablePreview.caption}</p>}
      <div className="rich-table-wrap"><table><thead><tr>{tablePreview.headers.map((h,i)=><th key={i}>{h}</th>)}</tr></thead><tbody>{tablePreview.rows.map((row,ri)=><tr key={ri}>{row.map((cell,ci)=><td key={ci}>{cell}</td>)}</tr>)}</tbody></table></div>
      <details className="latex-source-fold"><summary>查看 / 复制 LaTeX 三线表源码</summary>{sourceCard}</details>
    </div>;
  }
  return sourceCard;
}
export function normalizeMath(value:string){
  return value.split(/(```[\s\S]*?```|`[^`\n]*`)/g).map((part,i)=>{
    if(i%2)return part;
    return part
      .replace(/\\\[([\s\S]*?)\\\]/g,(_,m)=>`\n\n$$\n${m.trim()}\n$$\n\n`)
      .replace(/\\\(([\s\S]*?)\\\)/g,(_,m)=>`$${m.trim()}$`)
      .replace(/(?<!\\)\$\$([\s\S]*?)(?<!\\)\$\$/g,(_,m)=>`\n\n$$\n${m.trim()}\n$$\n\n`)
      .replace(/(?<!\\)\$(?!\$)[ \t]*([^$\n]+?)[ \t]*(?<!\\)\$(?!\$)/g,(full,inner)=>{
        const trimmed=inner.trim();
        if(!trimmed)return full;
        if(!/[\\^_{}=+\-*/()<>α-ωΑ-Ωa-zA-Z]/.test(trimmed))return full;
        return `$${trimmed}$`;
      });
  }).join('');
}
function linkRecordingTimes(text: string) {
  return text.split(/(```[\s\S]*?```|`[^`\n]*`|\$\$[\s\S]*?\$\$|\$[^$\n]*\$|!?\[[^\]\n]*\]\([^\n)]*\)|https?:\/\/[^\s<]+)/g)
    .map((segment, index) => index % 2 ? segment :
      segment.replace(/(^|[^\d:])(?:\[(\d{1,3}:\d{2}(?::\d{2})?)\]|(\d{1,3}:\d{2}(?::\d{2})?))(?![\d:])/g,
        (_, prefix, bracketed, plain) => {
          const time = bracketed || plain;
          return `${prefix}[${time}](#video=${time})`;
        })).join('');
}

export function linkSlidePages(text: string) {
  return text.split(/(```[\s\S]*?```|`[^`\n]*`|\$\$[\s\S]*?\$\$|\$[^$\n]*\$|!?\[[^\]\n]*\]\([^\n)]*\)|https?:\/\/[^\s<]+)/g)
    .map((segment, index) => index % 2 ? segment :
      segment
        .replace(/\[[Pp]\s*(\d{1,4})\s*[-–—~]\s*[Pp]?(\d{1,4})\]/g, (_, start, end) => `[P${start}–P${end}](#slide-page=${start})`)
        .replace(/\[[Pp]\s*(\d{1,4})\]/g, (_, page) => `[P${page}](#slide-page=${page})`)
        .replace(/\[第\s*(\d{1,4})\s*页\]/g, (_, page) => `[第 ${page} 页](#slide-page=${page})`)
    ).join('');
}

type TimeHandler = (href: string) => void;
type PageHandler = (page: number) => void;
const TimeContext = createContext<TimeHandler | undefined>(undefined);
const PageContext = createContext<PageHandler | undefined>(undefined);
function TimeLink({href,children}:{href:string;children?:ReactNode}){
  const onTime = useContext(TimeContext);
  return onTime ? <button className="time-link" onClick={()=>onTime(href)}>{children}</button>
    : <span className="time-citation">{children}</span>;
}
function SlidePageLink({page,children}:{page:number;children?:ReactNode}){
  const onPage = useContext(PageContext);
  return onPage && Number.isInteger(page) && page > 0
    ? <button type="button" className="slide-page-chip" onClick={()=>onPage(page)}>{children}</button>
    : <span className="time-citation">{children}</span>;
}

function FileCitationLink({href,children}:{href:string;children?:ReactNode}){
  if(!NATIVE)return <a href={href} target="_blank" rel="noopener noreferrer">{children}</a>;
  const params=new URLSearchParams(href.replace(/^#/, ''));
  const token=href.slice(6).split(/[?&#]/)[0];
  const fileId=params.get('fileId')||params.get('file')||params.get('docId')||params.get('doc')||(token&&!token.includes('=')?decodeURIComponent(token):'');
  return <button type="button" className="file-citation-link" onClick={e=>{
    e.preventDefault();
    e.stopPropagation();
    window.dispatchEvent(new CustomEvent('canvas-open-internal-file',{detail:{href,fileId,docId:params.get('docId')||params.get('doc')||params.get('doc_id')||'',courseId:params.get('courseId')||'',page:Number(params.get('page'))||undefined,title:typeof children==='string'?children:undefined}}));
  }}>{children}</button>;
}

function RichInlineImage({src,alt}:{src:string;alt?:string}){
  const [loaded,setLoaded]=useState(false);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{setLoaded(false);setFailed(false);},[src]);
  if(!NATIVE)return <img className="rich-inline-img" src={src} alt={alt||'图表'} loading="lazy"/>;
  return <span className={`rich-inline-img-slot ${loaded?'is-loaded':''} ${failed?'is-failed':''}`}>
    {!failed
      ? <img className="rich-inline-img" src={src} alt={alt||'图表'} loading="lazy" onLoad={()=>setLoaded(true)} onError={()=>setFailed(true)}/>
      : <span className="rich-inline-img-fallback">{alt?`${alt} · 图片暂时无法显示`:'图片暂时无法显示'}</span>}
  </span>;
}

export function RichAnswer({text,onTime,onPage,recordingTimes=false}:{text:string;onTime?:TimeHandler;onPage?:PageHandler;recordingTimes?:boolean}){
  return <TimeContext.Provider value={onTime}>
    <PageContext.Provider value={onPage}>
      <FormattedAnswer text={text} recordingTimes={recordingTimes} slidePages={Boolean(onPage)}/>
    </PageContext.Provider>
  </TimeContext.Provider>;
}

// A new playback handler should update time links without reparsing the message.
const FormattedAnswer = memo(function FormattedAnswer({text,recordingTimes,slidePages}:{text:string;recordingTimes:boolean;slidePages:boolean}){
  let processed = normalizeMath(text);
  if (recordingTimes) processed = linkRecordingTimes(processed);
  if (slidePages) processed = linkSlidePages(processed);
  return <div className="rich-answer"><ReactMarkdown skipHtml remarkPlugins={[remarkGfm,remarkMath]} rehypePlugins={[[rehypeKatex,{throwOnError:false,trust:false,strict:'ignore',maxExpand:1000,maxSize:12}]]} components={{
    pre:CodeBlock as never,
    table:({children})=><div className="rich-table-wrap"><table>{children}</table></div>,
    a:({href,children})=>href?.startsWith('#video=')?<TimeLink href={href}>{children}</TimeLink>:href?.startsWith('#slide-page=')?<SlidePageLink page={Number(href.slice(12))}>{children}</SlidePageLink>:NATIVE&&href&&(href.startsWith('#file=')||href.startsWith('#doc='))?<FileCitationLink href={href}>{children}</FileCitationLink>:<a href={href} target="_blank" rel="noopener noreferrer">{children}</a>,
    img:({src,alt})=>{
      const safeSrc=resolveSafeImageSrc(src);
      return safeSrc?<RichInlineImage src={safeSrc} alt={alt}/>:<span className="subtle">{alt||'图片引用'}</span>;
    }
  }}>{processed}</ReactMarkdown></div>;
});
