import { renderToStaticMarkup } from 'react-dom/server';
import ReactMarkdown from 'react-markdown';
import rehypeKatex from 'rehype-katex';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rawKatexCss from 'katex/dist/katex.min.css?raw';
import { normalizeMath } from '../RichAnswer';
import type { MistakeItem } from './cloudApi';
import {
  MASTERY_CN,
  buildMistakeReviewMarkdown,
  downloadMistakeMarkdown,
  orderItemsForMode,
  triggerTextDownload,
  type MistakeExportMode,
} from './mistakeMarkdownExport';

export { buildMistakeReviewMarkdown, downloadMistakeMarkdown, triggerTextDownload, type MistakeExportMode };

const katexFonts = import.meta.glob<string>(
  '/node_modules/katex/dist/fonts/*.woff2',
  { eager: true, query: '?inline', import: 'default' },
);

function buildInlineKatexCss(): string {
  try {
    const css = rawKatexCss.replace(
      /src:url\((?:["'])?fonts\/(KaTeX_[\w-]+\.woff2)(?:["'])?\)[^;}]+/g,
      (match, filename: string) => {
        const font = katexFonts[`/node_modules/katex/dist/fonts/${filename}`];
        return font?.startsWith('data:') ? `src:url(${font}) format("woff2")` : match;
      },
    );
    return css;
  } catch {
    return rawKatexCss;
  }
}

function MathMarkdown({ text }: { text: string }) {
  return (
    <ReactMarkdown
      skipHtml
      remarkPlugins={[remarkGfm, remarkMath]}
      rehypePlugins={[
        [
          rehypeKatex,
          { throwOnError: false, trust: false, strict: 'ignore', maxExpand: 1000, maxSize: 12 },
        ],
      ]}
      components={{
        a: ({ children }) => <span>{children}</span>,
        img: ({ alt }) => <span>{alt || '[公式图]'}</span>,
      }}
    >
      {normalizeMath(text)}
    </ReactMarkdown>
  );
}

export function buildMistakePrintHtml(
  courseName: string,
  items: MistakeItem[],
  mode: MistakeExportMode,
): { title: string; html: string } {
  const ordered = orderItemsForMode(items, mode);
  const modeLabel = mode === 'exam' ? '考前自测卷（题答分离）' : '错因速查讲义';
  const docTitle = `《${courseName}》${modeLabel}`;
  const generatedAt = new Date().toLocaleString('zh-CN', { hour12: false });

  const body = renderToStaticMarkup(
    <main lang="zh-CN">
      <header className="sheet-header">
        <div>
          <span className="sheet-kicker">砚思 YANSI · 个人错题复盘资料</span>
          <h1>{docTitle}</h1>
          <p className="muted">
            共收录 {ordered.length} 道错题 · 导出时间 {generatedAt} · 建议打印或存为 PDF 离线复盘
          </p>
        </div>
      </header>

      {mode === 'exam' ? (
        <>
          <h2>第一部分 · 考前自测题面（建议先遮盖答案作答）</h2>
          {ordered.map((item, idx) => (
            <section className="question-card" key={`q-${item.id}`}>
              <div className="q-head">
                <strong>第 {idx + 1} 题 · {item.title}</strong>
                <span className="tag-line">{item.tags.join(' / ')}</span>
              </div>
              <div className="q-body">
                <MathMarkdown text={item.question || item.title} />
              </div>
              <div className="scratch-box">自测草稿区</div>
            </section>
          ))}

          <div className="page-break" />
          <h2>第二部分 · 错因对照与标准解析</h2>
          {ordered.map((item, idx) => (
            <section className="answer-card" key={`a-${item.id}`}>
              <h3>第 {idx + 1} 题解析 · {item.title}</h3>
              <p className="mistake-note">
                <strong>曾踩错因：</strong>
              </p>
              <MathMarkdown text={item.my_mistake} />
              <p className="correct-note">
                <strong>正解要点：</strong>
              </p>
              <MathMarkdown text={item.correct_analysis} />
            </section>
          ))}
        </>
      ) : (
        <>
          <h2>错因聚类速查讲义</h2>
          {ordered.map((item, idx) => (
            <section className="answer-card" key={`c-${item.id}`}>
              <div className="q-head">
                <strong>{idx + 1}. {item.title}</strong>
                <span className="tag-line">
                  {(item.tags.join(' / ') || '综合')} · {MASTERY_CN[item.mastery] || item.mastery}
                </span>
              </div>
              <div className="q-body">
                <MathMarkdown text={item.question || item.title} />
              </div>
              <p className="mistake-note">
                <strong>易错陷阱：</strong>
              </p>
              <MathMarkdown text={item.my_mistake} />
              <p className="correct-note">
                <strong>核心正解：</strong>
              </p>
              <MathMarkdown text={item.correct_analysis} />
            </section>
          ))}
        </>
      )}
    </main>,
  );

  const css = `${buildInlineKatexCss()}
@page { size: A4; margin: 15mm; }
html, body { margin: 0; color: #161b22; background: #fff; font: 11pt/1.6 "PingFang SC", "Microsoft YaHei", sans-serif; }
main { max-width: 180mm; margin: 0 auto; padding: 8px 0; }
.sheet-header { border-bottom: 2px solid #b85f48; padding-bottom: 8px; margin-bottom: 14px; }
.sheet-kicker { font-size: 8.5pt; letter-spacing: .08em; color: #b85f48; font-weight: 700; }
h1 { font-size: 18pt; margin: 4px 0; }
h2 { font-size: 13.5pt; margin: 16px 0 8px; color: #243040; border-left: 3.5px solid #b85f48; padding-left: 8px; break-after: avoid; }
h3 { font-size: 11.5pt; margin: 0 0 6px; break-after: avoid; }
.muted { color: #5c6672; font-size: 9.5pt; margin: 2px 0; }
.question-card, .answer-card { border: 1px solid #d8dee6; border-radius: 8px; padding: 10px 12px; margin-bottom: 10px; break-inside: avoid; }
.q-head { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; margin-bottom: 6px; }
.tag-line { font-size: 9pt; color: #5c6672; flex-shrink: 0; }
.scratch-box { margin-top: 8px; height: 54px; border: 1px dashed #c8d0da; border-radius: 6px; padding: 4px 8px; font-size: 8.5pt; color: #8c96a4; }
.mistake-note { color: #9c3d28; margin: 6px 0 2px; font-size: 10pt; }
.correct-note { color: #1f6b48; margin: 8px 0 2px; font-size: 10pt; }
.page-break { page-break-before: always; break-before: page; }
.katex-display { break-inside: avoid; overflow-x: auto; text-align: left; }`;

  const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<title>${docTitle}</title>
<style>${css}</style>
</head>
<body>${body}</body>
</html>`;

  return { title: docTitle, html };
}

export function exportMistakePrintPdf(
  courseName: string,
  items: MistakeItem[],
  mode: MistakeExportMode,
): 'print' | 'html-fallback' {
  const { title, html } = buildMistakePrintHtml(courseName, items, mode);
  const win = typeof window !== 'undefined' && typeof window.open === 'function' ? window.open('', '_blank') : null;
  if (win && win.document) {
    win.document.open();
    win.document.write(html);
    win.document.close();
    win.document.title = title;
    setTimeout(() => {
      try {
        win.focus();
        win.print();
      } catch {
        // Ignore blocked print dialogs
      }
    }, 180);
    return 'print';
  }
  const suffix = mode === 'exam' ? '自测卷' : '速查讲义';
  triggerTextDownload(`${courseName}-错题${suffix}-打印版.html`, html, 'text/html');
  return 'html-fallback';
}
