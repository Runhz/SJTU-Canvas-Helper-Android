import {renderToStaticMarkup} from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkMath from 'remark-math';
import remarkGfm from 'remark-gfm';
import rawKatexCss from 'katex/dist/katex.min.css?raw';
import {normalizeMath} from './RichAnswer';
import {native} from './runtime';
import type {HomeworkReview, WrongAnswer} from './homeworkReview';

const fonts = import.meta.glob<string>('/node_modules/katex/dist/fonts/*.woff2', {eager:true,query:'?inline',import:'default'});
function katexCss(){
  const css = rawKatexCss.replace(/src:url\((?:["'])?fonts\/(KaTeX_[\w-]+\.woff2)(?:["'])?\)[^;}]+/g, (_,filename: string) => {
    const font = fonts[`/node_modules/katex/dist/fonts/${filename}`];
    if(!font?.startsWith('data:')) throw new Error('数学字体未打包');
    return `src:url(${font}) format("woff2")`;
  });
  if(!css.includes('src:url(data:') || /url\((?!data:)/i.test(css)) throw new Error('数学样式未打包');
  return css;
}

function MathText({text}:{text:string}){
  return <ReactMarkdown skipHtml remarkPlugins={[remarkGfm,remarkMath]} rehypePlugins={[[rehypeKatex,{throwOnError:false,trust:false,strict:'ignore',maxExpand:1000,maxSize:12}]]} components={{a:({children})=><span>{children}</span>,img:({alt})=><span>{alt || '图片未导出'}</span>}}>{normalizeMath(text)}</ReactMarkdown>;
}

export function homeworkPrintDocument(title: string, corrections: WrongAnswer[], review?: HomeworkReview) {
  const body = renderToStaticMarkup(<main lang="zh-CN"><h1>{title}</h1>
    <p className="muted">Canvas 作业检查 · AI 结果供复核，不是教师判分或官方答案</p>
    {review && <><p>Canvas 提交时间：{new Date(review.submittedAt).toLocaleString('zh-CN')}{review.attempt ? ` · 第 ${review.attempt} 次提交` : ''}</p><ul>{review.coverage.map((line,index)=><li key={index}>{line}</li>)}</ul><h2>要求核对</h2>{review.items.map((item,index)=><section key={index}><h3>{item.status==='pass'?'匹配':item.status==='issue'?'发现问题':'待核对'}</h3><MathText text={item.requirement}/><MathText text={item.detail}/>{item.evidence.map((e,i)=><blockquote key={i}><strong>{e.source}</strong><br/>{e.quote}</blockquote>)}</section>)}</>}
    <h2>错题复盘</h2>{!corrections.length && <p>没有生成有来源证据的错题；不代表全部答对。</p>}
    {corrections.map((item,index)=><section key={item.id}><h3>错题 {index+1}</h3>{!review && <p>Canvas 提交时间：{new Date(item.submittedAt).toLocaleString('zh-CN')}</p>}<MathText text={item.question}/><h4>原提交答案</h4><MathText text={item.submittedAnswer}/><h4>建议正确答案（AI 推导）</h4><MathText text={item.correctAnswer}/><h4>推导与复核</h4><MathText text={item.rationale}/><h4>原文依据</h4>{item.evidence.map((e,i)=><blockquote key={i}><strong>{e.source}</strong><br/>{e.quote}</blockquote>)}</section>)}
  </main>);
  return {body,css:`${katexCss()}\n@page{size:A4;margin:16mm}html,body{margin:0;color:#14191f;background:#fff}body{font:12pt/1.55 sans-serif;overflow-wrap:anywhere}h1{font-size:23pt}h2{font-size:17pt}h3{font-size:14pt;border-bottom:1px solid #84939e}h4{margin:.8em 0 .25em}h1,h2,h3,h4{break-after:avoid;page-break-after:avoid}p,li{orphans:3;widows:3}blockquote{border-left:3px solid #8997a4;margin:.5em 0;padding-left:.7em;white-space:pre-wrap}pre{white-space:pre-wrap}table{max-width:100%;border-collapse:collapse}td,th{border:1px solid #84939e;padding:.2em .4em}.muted{color:#48535c}.katex-display{break-inside:avoid;page-break-inside:avoid;white-space:normal;max-width:100%;text-align:left;font-size:.91em}.katex-display>.katex,.katex-display>.katex>.katex-html{text-align:left;white-space:normal}.katex-html>.base{white-space:nowrap}\n`};
}

export async function printHomeworkPdf(scope: string, title: string, corrections: WrongAnswer[], review?: HomeworkReview) {
  await native('printHomeworkPdf',{scope,title,...homeworkPrintDocument(title,corrections,review)});
}
