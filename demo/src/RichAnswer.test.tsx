import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { normalizeMath, RichAnswer } from './RichAnswer';

describe('RichAnswer LaTeX and three-line table rendering', () => {
  it('normalizes inner spaces inside inline delimiters so KaTeX renders cleanly', () => {
    expect(normalizeMath('设置比例系数 \\( K_p = 4.0 \\) 即可')).toBe('设置比例系数 $K_p = 4.0$ 即可');
    expect(normalizeMath('当 $ K_p = 4.0 $ 且 $\\zeta = 0.7$ 时')).toBe('当 $K_p = 4.0$ 且 $\\zeta = 0.7$ 时');
    // Currency values without math symbols stay untouched
    expect(normalizeMath('价格约为 $ 100 或 $ 200 元')).toBe('价格约为 $ 100 或 $ 200 元');
  });

  it('renders KaTeX spans for inline and display equations', () => {
    const { container } = render(
      <RichAnswer text={'已知\\( K_p = 4.0 \\)与公式\n\n\\[ G(s) = \\frac{1}{s+1} \\]'} />,
    );
    expect(container.querySelectorAll('.katex').length).toBeGreaterThanOrEqual(2);
  });

  it('renders a visual preview table and collapsible source for LaTeX booktabs tables', () => {
    const md = [
      '```latex',
      '\\begin{table}[htbp]',
      '\\caption{PID pid\\_step\\_response.csv 参数性能对比}',
      '\\begin{tabular}{ccc}',
      '\\toprule',
      '控制器 & 超调量 & 调节时间 \\\\',
      '\\midrule',
      'PID 整定 & 3.2\\% & 1.4s \\\\',
      '\\bottomrule',
      '\\end{tabular}',
      '\\end{table}',
      '```',
    ].join('\n');
    const { container } = render(<RichAnswer text={md} />);
    expect(container.querySelector('.latex-table-caption')?.textContent).toBe('PID pid_step_response.csv 参数性能对比');
    expect(screen.getByText('超调量')).toBeTruthy();
    expect(screen.getByText('PID 整定')).toBeTruthy();
    expect(screen.getByText('3.2%')).toBeTruthy();
    expect(screen.getByText('查看 / 复制 LaTeX 三线表源码')).toBeTruthy();
  });
});
