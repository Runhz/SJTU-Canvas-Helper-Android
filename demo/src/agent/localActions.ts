import katex from 'katex';
import type { CitationStyle } from './types_local';

export interface CitationItem {
  authors?: string[];
  title?: string;
  venue?: string;
  year?: string | number;
  doi?: string;
  volume?: string;
  pages?: string;
  url?: string;
}

export function accountIdFromScope(scope: string): string {
  try {
    const parsed = JSON.parse(scope);
    if (Array.isArray(parsed) && typeof parsed[0] === 'string') {
      return parsed[0];
    }
  } catch {
    /* Non-tuple scope falls back to caller lookup. */
  }
  return '';
}

export function sanitizeFilename(raw: string, fallbackExt: string): string {
  const base = String(raw || '')
    .replace(/\.\.+/g, '.')
    .replace(/[\u0000-\u001f\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[._\s]+/, '')
    .slice(0, 96);
  const ext = fallbackExt.replace(/^\.+/, '').toLowerCase();
  if (!base || base === '.' || base === '..') {
    return `学习导出.${ext || 'txt'}`;
  }
  if (ext && base.toLowerCase().endsWith(`.${ext}`)) {
    return base;
  }
  const cleanBase = base.replace(/\.+$/, '') || '学习导出';
  return ext ? `${cleanBase}.${ext}` : cleanBase;
}

function joinAuthors(authors: string[] | undefined, maxCount: number, etAl: string): string {
  const list = (authors || []).map(s => String(s || '').trim()).filter(Boolean);
  if (!list.length) return etAl === '等' ? '佚名' : 'Unknown';
  if (list.length > maxCount) return `${list.slice(0, maxCount).join(', ')}, ${etAl}`;
  return list.join(', ');
}

export function formatCitations(items: CitationItem[], style: CitationStyle = 'gbt7714'): string[] {
  return items.map((item, idx) => {
    const title = String(item.title || 'Untitled').trim();
    const venue = String(item.venue || '').trim();
    const year = item.year != null ? String(item.year).trim() : '';
    const doi = String(item.doi || '')
      .trim()
      .replace(/^https?:\/\/doi\.org\//i, '')
      .replace(/^doi:/i, '');
    const pages = String(item.pages || '').trim();
    const volume = String(item.volume || '').trim();

    if (style === 'apa') {
      const a = joinAuthors(item.authors, 5, 'et al.');
      const y = year || 'n.d.';
      return `${a} (${y}). ${title}.${venue ? ` ${venue}${volume ? `, ${volume}` : ''}${pages ? `, ${pages}` : ''}.` : ''}${doi ? ` https://doi.org/${doi}` : ''}`.trim();
    }
    if (style === 'ieee') {
      const a = joinAuthors(item.authors, 3, 'et al.');
      return `[${idx + 1}] ${a}, "${title},"${venue ? ` ${venue},` : ''}${volume ? ` vol. ${volume},` : ''}${pages ? ` pp. ${pages},` : ''}${year ? ` ${year}` : ''}.${doi ? ` doi: ${doi}.` : ''}`.trim();
    }
    if (style === 'mla') {
      const a = joinAuthors(item.authors, 2, 'et al.');
      return `${a}. "${title}."${venue ? ` ${venue}` : ''}${year ? `, ${year}` : ''}${pages ? `, pp. ${pages}` : ''}.${doi ? ` https://doi.org/${doi}.` : ''}`.trim();
    }
    // GB/T 7714-2015 default
    const a = joinAuthors(item.authors, 3, '等');
    return `[${idx + 1}] ${a}. ${title}[J].${venue ? ` ${venue},` : ''}${year ? ` ${year}` : ''}${volume ? `, ${volume}` : ''}${pages ? `: ${pages}` : ''}.${doi ? ` DOI:${doi}.` : ''}`.trim();
  });
}

export function analyzeTextStats(text: string) {
  const clean = String(text || '');
  const cjkMatches = clean.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g);
  const cjkChars = cjkMatches ? cjkMatches.length : 0;
  const englishWords = (clean.replace(/[\u4e00-\u9fff]/g, ' ').match(/[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g) || []).length;
  const totalCharsNoSpace = clean.replace(/\s+/g, '').length;
  const paragraphs = clean
    .split(/\n\s*\n/)
    .map(p => p.trim())
    .filter(Boolean).length;
  const lines = clean.split(/\r?\n/).filter(l => l.trim()).length;
  return {
    cjkChars,
    englishWords,
    estimatedWordCount: cjkChars + englishWords,
    totalCharsWithSpaces: clean.length,
    totalCharsNoSpace,
    paragraphs,
    lines,
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

type RenderState={mathFallback:number};

export function splitMarkdownTableRow(line:string):string[]{
  const trimmed=line.trim();
  const chars:string[]=Array.from(trimmed);
  let start=0,end=chars.length;
  if(start<end&&chars[start]==='|')start++;
  if(end>start&&chars[end-1]==='|'&&(end<2||chars[end-2]!=='\\'))end--;
  const cells:string[]=[];let current='',escaped=false,inCode=false,inMath=false;
  let index=start;
  while(index<end){
    const ch=chars[index];
    if(escaped){current+=ch==='|'?'|':'\\'+ch;escaped=false;index++;continue;}
    if(ch==='\\'){escaped=true;index++;continue;}
    if(ch==='`'&&!inMath){inCode=!inCode;current+=ch;index++;continue;}
    if(ch==='$'&&!inCode){current+=ch;if(index+1<end&&chars[index+1]==='$'){current+='$';index++;}inMath=!inMath;index++;continue;}
    if(ch==='|'&&!inCode&&!inMath){cells.push(current.trim());current='';}
    else current+=ch;
    index++;
  }
  cells.push(current.trim());
  return cells;
}

function isTableSeparator(cells:string[]):boolean{
  return cells.length>0&&cells.every(cell=>{const value=cell.trim();return !!value&&value.includes('-')&&/[-: ]+$/.test(value)&&!value.replace(/[-: ]/g,'')});
}

function renderMath(tex:string,display:boolean,state:RenderState):string{
  const formula=tex.trim();
  try{
    const rendered=katex.renderToString(formula,{displayMode:display,output:'mathml',throwOnError:true,strict:'ignore',trust:false});
    return `<span class="${display?'math-block':'math-inline'}">${rendered}</span>`;
  }catch{
    state.mathFallback++;
    return `<code class="math-source">${escapeHtml(display?`$$${formula}$$`:`$${formula}$`)}</code>`;
  }
}

function renderInline(raw:string,state:RenderState):string{
  const tokens:string[]=[];
  const hold=(html:string)=>{tokens.push(html);return `\uE000${tokens.length-1}\uE001`;};
  let text=raw;
  text=text.replace(/`([^`]+)`/g,(_match,code:string)=>hold(`<code>${escapeHtml(code)}</code>`));
  text=text.replace(/\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|\$([^$\n]+?)\$/g,
    (_match,blockA:string|undefined,blockB:string|undefined,inlineB:string|undefined,inlineA:string|undefined)=>
      hold(renderMath(blockA??blockB??inlineB??inlineA??'',blockA!==undefined||blockB!==undefined,state)));
  text=escapeHtml(text).replace(/\*\*([^*]+)\*\*/g,'<strong>$1</strong>');
  return text.replace(/\uE000(\d+)\uE001/g,(_match,index:string)=>tokens[Number(index)]);
}

function renderTable(rawRows:string[],state:RenderState):string{
  const rows=rawRows.map(splitMarkdownTableRow);
  const separator=rows.findIndex(isTableSeparator);
  const header=separator>0?rows[0]:undefined;
  const body=rows.filter((_row,index)=>index!==separator);
  const headHtml=header?`<thead><tr>${header.map(cell=>`<th>${renderInline(cell,state)}</th>`).join('')}</tr></thead>`:'';
  const bodyRows=header?body.slice(1):body;
  const bodyHtml=bodyRows.length?`<tbody>${bodyRows.map(row=>`<tr>${row.map(cell=>`<td>${renderInline(cell,state)}</td>`).join('')}</tr>`).join('')}</tbody>`:'';
  return `<table>${headHtml}${bodyHtml}</table>`;
}

export function buildPrintablePdfHtml(
  title: string,
  content: string,
  images: { label?: string; dataUrl: string }[] = [],
): { body: string; css: string } {
  const lines = String(content || '').replace(/\r\n/g, '\n').split('\n');
  const htmlParts: string[] = [`<h1>${escapeHtml(title || '学习资料导出')}</h1>`];
  const state:RenderState={mathFallback:0};
  let inList = false;
  let inCode = false;
  const codeBuf: string[] = [];
  let mathDelimiter: '$$'|'\\['|null = null;
  const mathBuf: string[] = [];

  const flushList = () => {
    if (inList) {
      htmlParts.push('</ul>');
      inList = false;
    }
  };

  for (let lineIndex=0;lineIndex<lines.length;lineIndex++) {
    const rawLine=lines[lineIndex];
    const line = rawLine.trimEnd();
    const trimmed = line.trim();
    if (mathDelimiter) {
      const closing=mathDelimiter==='$$'?trimmed==='$$':trimmed==='\\]';
      if (closing) {
        htmlParts.push(`<div class="math-block">${renderMath(mathBuf.join('\n'),true,state)}</div>`);
        mathBuf.length=0;mathDelimiter=null;
      } else mathBuf.push(rawLine);
      continue;
    }
    if (line.startsWith('```')) {
      flushList();
      if (inCode) {
        htmlParts.push(`<pre><code>${escapeHtml(codeBuf.join('\n'))}</code></pre>`);
        codeBuf.length = 0;
        inCode = false;
      } else {
        inCode = true;
      }
      continue;
    }
    if (inCode) {
      codeBuf.push(rawLine);
      continue;
    }
    if (!trimmed) {
      flushList();
      continue;
    }
    if(trimmed==='$$'||trimmed==='\\['){flushList();mathDelimiter=trimmed;mathBuf.length=0;continue;}
    if(trimmed.startsWith('$$')&&trimmed.endsWith('$$')&&trimmed.length>4){flushList();htmlParts.push(`<div class="math-block">${renderMath(trimmed.slice(2,-2),true,state)}</div>`);continue;}
    if((trimmed.startsWith('\\[')&&trimmed.endsWith('\\]'))||(trimmed.startsWith('\\(')&&trimmed.endsWith('\\)'))){flushList();const display=trimmed.startsWith('\\[');htmlParts.push(display?`<div class="math-block">${renderMath(trimmed.slice(2,-2),true,state)}</div>`:`<p>${renderInline(trimmed,state)}</p>`);continue;}
    if(trimmed.startsWith('|')&&trimmed.includes('|')){
      flushList();
      const tableLines:string[]=[rawLine];
      while(lineIndex+1<lines.length&&lines[lineIndex+1].trim().startsWith('|')&&lines[lineIndex+1].includes('|')){
        tableLines.push(lines[++lineIndex]);
      }
      htmlParts.push(renderTable(tableLines,state));continue;
    }
    if (trimmed.startsWith('### ')) {
      flushList();
      htmlParts.push(`<h3>${renderInline(trimmed.slice(4),state)}</h3>`);
    } else if (trimmed.startsWith('## ')) {
      flushList();
      htmlParts.push(`<h2>${renderInline(trimmed.slice(3),state)}</h2>`);
    } else if (trimmed.startsWith('# ')) {
      flushList();
      htmlParts.push(`<h2>${renderInline(trimmed.slice(2),state)}</h2>`);
    } else if (/^[-*•]\s+/.test(trimmed)) {
      if (!inList) {
        htmlParts.push('<ul>');
        inList = true;
      }
      htmlParts.push(`<li>${renderInline(trimmed.replace(/^[-*•]\s+/, ''),state)}</li>`);
    } else {
      flushList();
      htmlParts.push(`<p>${renderInline(trimmed,state)}</p>`);
    }
  }
  if (inCode && codeBuf.length) {
    htmlParts.push(`<pre><code>${escapeHtml(codeBuf.join('\n'))}</code></pre>`);
  }
  if(mathDelimiter&&mathBuf.length){
    htmlParts.push(`<div class="math-block">${renderMath(mathBuf.join('\n'),true,state)}</div>`);
  }
  flushList();

  if(state.mathFallback>0){
    htmlParts.push(`<p class="layout-warning">有 ${state.mathFallback} 处公式无法排版，已保留 LaTeX 源码。</p>`);
  }

  const validImages = images.filter(
    img => typeof img?.dataUrl === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(img.dataUrl),
  );
  if (validImages.length) {
    htmlParts.push('<section class="figures"><h2>附图与课堂截帧</h2>');
    const included=validImages.slice(0,6);
    if(validImages.length>included.length){
      htmlParts.push(`<p class="layout-warning">附图超过 6 张，仅排版前 6 张，另有 ${validImages.length-included.length} 张未包含。</p>`);
    }
    for (const img of included) {
      htmlParts.push(
        `<figure><img src="${img.dataUrl}" alt="${escapeHtml(img.label || '附图')}" />${img.label ? `<figcaption>${escapeHtml(img.label)}</figcaption>` : ''}</figure>`,
      );
    }
    htmlParts.push('</section>');
  }

  const body = `<main lang="zh-CN">${htmlParts.join('\n')}</main>`;
  const css = `
@page { size: A4; margin: 16mm 15mm; }
body { font-family: "Noto Serif CJK SC", "PingFang SC", "Microsoft YaHei", sans-serif; color: #202736; line-height: 1.72; font-size: 11.5pt; margin: 0; }
main { max-width: 100%; }
h1 { font-size: 18pt; border-bottom: 1.5pt solid #b85f48; padding-bottom: 6pt; margin: 0 0 14pt; color: #202736; }
h2 { font-size: 13.5pt; margin: 14pt 0 6pt; color: #9c4f3c; break-after: avoid; }
h3 { font-size: 11.5pt; margin: 10pt 0 4pt; color: #202736; break-after: avoid; }
p { margin: 5pt 0; white-space: pre-wrap; }
ul { margin: 5pt 0 8pt; padding-left: 18pt; }
li { margin: 3pt 0; }
  table { width: 100%; border-collapse: collapse; margin: 8pt 0; font-size: 10.5pt; }
  th, td { border: 0.75pt solid #c8beb3; padding: 4pt 6pt; text-align: left; vertical-align: top; }
  th { background: #f3ede6; font-weight: 600; }
  tr { break-inside: avoid; page-break-inside: avoid; }
  .math-block { margin: 8pt 0; overflow-x: auto; text-align: center; }
  .math-inline { white-space: nowrap; }
  .math-source { white-space: pre-wrap; }
  .layout-warning { color: #8a4b2f; background: #fff5ec; border: 0.75pt solid #e6c7ae; padding: 5pt 8pt; border-radius: 4pt; }
code { font-family: ui-monospace, monospace; font-size: 10pt; background: #f3ede6; padding: 1pt 4pt; border-radius: 3pt; }
pre { background: #f6f2ec; border: 0.75pt solid #dfd5ca; padding: 8pt 10pt; border-radius: 6pt; overflow-x: auto; break-inside: avoid; }
pre code { background: transparent; padding: 0; }
figure { margin: 10pt 0; page-break-inside: avoid; break-inside: avoid; border: 0.75pt solid #e3dbd2; padding: 6pt; border-radius: 6pt; }
figure img { max-width: 100%; max-height: 260pt; height: auto; display: block; margin: 0 auto; border-radius: 4pt; }
figcaption { font-size: 9.5pt; color: #716b65; text-align: center; margin-top: 4pt; }
`.trim();

  return { body, css };
}
