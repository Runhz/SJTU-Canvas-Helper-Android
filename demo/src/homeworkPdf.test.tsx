import {describe, expect, it, vi} from 'vitest';
import {homeworkPrintDocument, printHomeworkPdf} from './homeworkPdf';
import {native} from './runtime';
import type {WrongAnswer} from './homeworkReview';

vi.mock('./runtime',async original=>({...await original<typeof import('./runtime')>(),native:vi.fn().mockResolvedValue(null)}));
// Vitest's default CSS stub drops ?raw; use the exact installed stylesheet in this check.
vi.mock('katex/dist/katex.min.css?raw',async()=>{
  const {readFileSync} = await import('node:fs');
  const {createRequire} = await import('node:module');
  return {default:readFileSync(createRequire(import.meta.url).resolve('katex/dist/katex.min.css'),'utf8')};
});
const wrong:WrongAnswer = {id:'wrong',reviewId:'review',assignmentId:'7:8',title:'极限练习',submittedAt:'2026-11-20T12:00:00Z',updatedAt:1,question:'求 $\\lim_{x\\to0} \\frac{\\sin x}{x}$',submittedAnswer:'$9$',correctAnswer:'$1$',rationale:'参考[外部链接](https://example.test)和 ![远程图](https://example.test/p.png)。<script>恶意</script>',evidence:[{source:'Canvas 要求',quote:'原题含 < 与 >'}]};

describe('Android PDF print content',()=>{
  it('uses bundled font data and rendered KaTeX; excludes remote or executable markup',()=>{
    const {body,css} = homeworkPrintDocument('极限练习',[wrong]);
    const doc = new DOMParser().parseFromString(body,'text/html');
    expect(doc.querySelector('.katex-html .mfrac')).not.toBeNull();
    expect(doc.body.textContent).toContain('原题含 < 与 >');
    expect(doc.querySelector('a, img, script, iframe')).toBeNull();
    expect(body).not.toContain('example.test');
    expect(css).toContain('src:url(data:');expect(css).not.toContain('url(fonts/');
    expect(css.length).toBeLessThan(650_000);
  });
  it('passes report print data with the account scope to the Android system print route',async()=>{
    await printHomeworkPdf('["student","42"]','数学复盘',[wrong]);
    expect(native).toHaveBeenCalledWith('printHomeworkPdf',expect.objectContaining({scope:'["student","42"]',title:'数学复盘',body:expect.stringContaining('AI 推导')}));
  });
});
