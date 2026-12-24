import {describe,expect,it} from 'vitest';
import {normalizeMarkdownMath} from './CourseFilePreview';

describe('markdown math delimiters',()=>{
  it('converts LaTeX bracket delimiters outside fenced and inline code',()=>{
    const source=['正文 \\(a^2+b^2=c^2\\)，块级：','\\[','\\int_0^1 x dx','\\]','```latex','\\(raw\\)','```','行内 `\\(keep\\)`'].join('\n');
    const result=normalizeMarkdownMath(source);
    expect(result).toContain('$a^2+b^2=c^2$');
    expect(result).toContain('\n$$\n\\int_0^1 x dx\n$$\n');
    expect(result).toContain('```latex\n\\(raw\\)\n```');
    expect(result).toContain('`\\(keep\\)`');
  });
});
