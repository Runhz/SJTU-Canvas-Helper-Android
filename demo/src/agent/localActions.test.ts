import {describe,expect,it} from 'vitest';
import {buildPrintablePdfHtml,splitMarkdownTableRow} from './localActions';

describe('printable PDF markdown fidelity',()=>{
  it('keeps escaped pipes, code spans and math inside table cells',()=>{
    expect(splitMarkdownTableRow('| a \\| b | `c|d` | $|x|$ |')).toEqual(['a | b','`c|d`','$|x|$']);
  });
  it('renders markdown tables and TeX math instead of raw pipe or dollar text',()=>{
    const {body}=buildPrintablePdfHtml('讲义',[
      '| 项目 | 公式 |',
      '| --- | --- |',
      '| 速度 | $v=\\frac{s}{t}$ |',
      '| 绝对值 | $|x|$ |',
      '',
      '$$',
      'E=mc^2',
      '$$',
    ].join('\n'),[]);
    expect(body).toContain('<table>');
    expect(body).toContain('<th>项目</th>');
    expect(body).toContain('<td>速度</td>');
    expect(body).toContain('<math');
    expect(body).not.toContain('<p>| 项目');
    expect(body).not.toContain('<p>$$');
  });
  it('warns when a formula cannot be rendered or more than six images were supplied',()=>{
    const images=Array.from({length:7},(_,index)=>({label:`图${index+1}`,dataUrl:'data:image/png;base64,AAAA'}));
    const {body}=buildPrintablePdfHtml('讲义','$$\\definitelyUnknownCommand{$$',images);
    expect(body).toContain('公式无法排版');
    expect(body).toContain('math-source');
    expect(body).toContain('另有 1 张未包含');
  });
});
