import { describe, expect, it } from 'vitest';
import {
  evaluateExpression,
  numericalDerivative,
  runMathSandbox,
  simpsonIntegrate,
  solveLinearSystem,
} from './mathSandbox';

describe('zero-eval mathSandbox', () => {
  it('evaluates arithmetic, exponent precedence, trig functions, constants and variables', () => {
    expect(evaluateExpression('2 + 3 * 4')).toBe(14);
    expect(evaluateExpression('2 ^ 3 ^ 2')).toBe(512);
    expect(evaluateExpression('sin(pi/4)^2 + cos(pi/4)^2')).toBeCloseTo(1, 12);
    expect(evaluateExpression('a * x^2 + b', { a: 3, x: 2, b: 5 })).toBe(17);
  });

  it('computes derivatives, integrals, linear systems and verified matches', () => {
    expect(numericalDerivative('x^3', 'x', 2)).toBeCloseTo(12, 5);
    expect(simpsonIntegrate('sin(x)', 'x', 0, Math.PI, 200)).toBeCloseTo(2, 6);
    expect(solveLinearSystem([[2, 1], [1, -1]], [5, 1])).toEqual([2, 1]);

    const verified = runMathSandbox({ operation: 'eval', expression: '2^10', expected: 1024 });
    expect(verified.ok).toBe(true);
    expect(verified.verified).toBe(true);
    expect(verified.authority).toBe('L2');

    const mismatch = runMathSandbox({ operation: 'eval', expression: '2^10', expected: 1000 });
    expect(mismatch.ok).toBe(true);
    expect(mismatch.verified).toBe(false);
  });

  it('rejects unsupported tokens and injection attempts safely', () => {
    expect(() => evaluateExpression('window.alert(1)')).toThrow();
    expect(() => evaluateExpression('process.exit(1)')).toThrow();
    expect(() => evaluateExpression('1 / 0')).toThrow('除数不能为零');
    const bad = runMathSandbox({ operation: 'eval', expression: '() => 1' });
    expect(bad.ok).toBe(false);
  });

  it('supports stats, regression, t-test, chi-square, matrix, complex and unit conversions', () => {
    const s = runMathSandbox({ operation: 'stats', data: [2, 4, 4, 4, 5, 5, 7, 9] });
    expect(s.ok).toBe(true);
    expect((s.value as { mean: number }).mean).toBe(5);

    const reg = runMathSandbox({ operation: 'regression', x: [1, 2, 3, 4], y: [3, 5, 7, 9] });
    expect(reg.ok).toBe(true);
    expect((reg.value as { slope: number; intercept: number; r2: number }).slope).toBeCloseTo(2, 6);
    expect((reg.value as { intercept: number }).intercept).toBeCloseTo(1, 6);
    expect((reg.value as { r2: number }).r2).toBeCloseTo(1, 6);

    const tt = runMathSandbox({ operation: 'ttest', data: [10, 12, 11, 13, 14], mu0: 10 });
    expect(tt.ok).toBe(true);
    expect((tt.value as { df: number }).df).toBe(4);

    const chi = runMathSandbox({ operation: 'chi_square', observed: [30, 20], expected_freq: [25, 25] });
    expect(chi.ok).toBe(true);
    expect((chi.value as { chi2: number }).chi2).toBeCloseTo(2, 6);

    const inv = runMathSandbox({ operation: 'matrix', sub_op: 'inverse', matrixA: [[1, 2], [3, 4]] });
    expect(inv.ok).toBe(true);
    expect((inv.value as number[][])[0][0]).toBeCloseTo(-2, 6);

    const cplx = runMathSandbox({ operation: 'complex', sub_op: 'mul', re1: 1, im1: 2, re2: 3, im2: -1 });
    expect(cplx.ok).toBe(true);
    expect((cplx.value as { re: number; im: number }).re).toBe(5);
    expect((cplx.value as { re: number; im: number }).im).toBe(5);

    const unit = runMathSandbox({ operation: 'unit_convert', value: 100, from: 'C', to: 'F' });
    expect(unit.ok).toBe(true);
    expect(unit.value).toBeCloseTo(212, 6);
  });
});
