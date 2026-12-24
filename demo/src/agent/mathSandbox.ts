/** Zero-eval recursive-descent mathematical evaluator and engineering computation verifier. */

type Token =
  | { type: 'num'; value: number }
  | { type: 'id'; value: string }
  | { type: 'op'; value: string }
  | { type: 'paren'; value: '(' | ')' }
  | { type: 'comma' };

const CONSTANTS: Record<string, number> = {
  pi: Math.PI,
  PI: Math.PI,
  e: Math.E,
  E: Math.E,
  tau: Math.PI * 2,
};

function factorial(n: number): number {
  if (!Number.isInteger(n) || n < 0 || n > 170) {
    throw new Error('阶乘参数须为 0 至 170 的整数');
  }
  let acc = 1;
  for (let i = 2; i <= n; i++) acc *= i;
  return acc;
}

const FUNCTIONS: Record<string, (...args: number[]) => number> = {
  sin: x => Math.sin(x),
  cos: x => Math.cos(x),
  tan: x => Math.tan(x),
  asin: x => Math.asin(x),
  acos: x => Math.acos(x),
  atan: x => Math.atan(x),
  atan2: (y, x) => Math.atan2(y, x),
  sinh: x => Math.sinh(x),
  cosh: x => Math.cosh(x),
  tanh: x => Math.tanh(x),
  sqrt: x => {
    if (x < 0) throw new Error('负数不支持实数平方根');
    return Math.sqrt(x);
  },
  cbrt: x => Math.cbrt(x),
  abs: x => Math.abs(x),
  ln: x => Math.log(x),
  log: (x, base) => (base === undefined ? Math.log(x) : Math.log(x) / Math.log(base)),
  log10: x => Math.log10(x),
  log2: x => Math.log2(x),
  exp: x => Math.exp(x),
  floor: x => Math.floor(x),
  ceil: x => Math.ceil(x),
  round: x => Math.round(x),
  min: (...xs) => Math.min(...xs),
  max: (...xs) => Math.max(...xs),
  pow: (a, b) => Math.pow(a, b),
  fact: factorial,
};

function tokenize(expr: string): Token[] {
  const input = expr.replace(/−/g, '-').replace(/×/g, '*').replace(/÷/g, '/').replace(/\^/g, '^').trim();
  if (!input || input.length > 600) {
    throw new Error('表达式为空或过长');
  }
  const tokens: Token[] = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let j = i;
      while (j < input.length && /[0-9.]/.test(input[j])) j++;
      if (j < input.length && (input[j] === 'e' || input[j] === 'E')) {
        let k = j + 1;
        if (k < input.length && (input[k] === '+' || input[k] === '-')) k++;
        if (k < input.length && /[0-9]/.test(input[k])) {
          while (k < input.length && /[0-9]/.test(input[k])) k++;
          j = k;
        }
      }
      const num = Number(input.slice(i, j));
      if (!Number.isFinite(num)) throw new Error(`无效数字：${input.slice(i, j)}`);
      tokens.push({ type: 'num', value: num });
      i = j;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i + 1;
      while (j < input.length && /[A-Za-z0-9_]/.test(input[j])) j++;
      tokens.push({ type: 'id', value: input.slice(i, j) });
      i = j;
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push({ type: 'paren', value: ch });
      i++;
      continue;
    }
    if (ch === ',') {
      tokens.push({ type: 'comma' });
      i++;
      continue;
    }
    if ('+-*/%^'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    throw new Error(`不支持的字符：${ch}`);
  }
  return tokens;
}

export function evaluateExpression(expr: string, variables: Record<string, number> = {}): number {
  const tokens = tokenize(expr);
  let pos = 0;
  const peek = () => tokens[pos];
  const take = () => tokens[pos++];

  function parseAdd(): number {
    let left = parseMul();
    while (peek()?.type === 'op' && (peek() as { value: string }).value.match(/^[+-]$/)) {
      const op = (take() as { value: string }).value;
      const right = parseMul();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseMul(): number {
    let left = parseUnary();
    while (peek()?.type === 'op' && ['*', '/', '%'].includes((peek() as { value: string }).value)) {
      const op = (take() as { value: string }).value;
      const right = parseUnary();
      if (op === '*') left *= right;
      else if (op === '/') {
        if (right === 0) throw new Error('除数不能为零');
        left /= right;
      } else {
        if (right === 0) throw new Error('取模除数不能为零');
        left %= right;
      }
    }
    return left;
  }

  function parseUnary(): number {
    if (peek()?.type === 'op' && ((peek() as { value: string }).value === '+' || (peek() as { value: string }).value === '-')) {
      const op = (take() as { value: string }).value;
      const val = parseUnary();
      return op === '-' ? -val : val;
    }
    return parsePow();
  }

  function parsePow(): number {
    const base = parsePrimary();
    if (peek()?.type === 'op' && (peek() as { value: string }).value === '^') {
      take();
      const exp = parseUnary();
      return Math.pow(base, exp);
    }
    return base;
  }

  function parsePrimary(): number {
    const tok = peek();
    if (!tok) throw new Error('表达式不完整');
    if (tok.type === 'num') {
      take();
      return tok.value;
    }
    if (tok.type === 'paren' && tok.value === '(') {
      take();
      const inner = parseAdd();
      const close = take();
      if (!close || close.type !== 'paren' || close.value !== ')') {
        throw new Error('缺少右括号');
      }
      return inner;
    }
    if (tok.type === 'id') {
      take();
      const next = peek();
      if (next?.type === 'paren' && next.value === '(') {
        take();
        const args: number[] = [];
        if (peek()?.type !== 'paren' || (peek() as { value: string }).value !== ')') {
          args.push(parseAdd());
          while (peek()?.type === 'comma') {
            take();
            args.push(parseAdd());
          }
        }
        const close = take();
        if (!close || close.type !== 'paren' || close.value !== ')') {
          throw new Error(`函数 ${tok.value} 缺少右括号`);
        }
        const fn = FUNCTIONS[tok.value];
        if (!fn) throw new Error(`不支持的函数：${tok.value}`);
        return fn(...args);
      }
      if (Object.prototype.hasOwnProperty.call(variables, tok.value)) {
        return Number(variables[tok.value]);
      }
      if (Object.prototype.hasOwnProperty.call(CONSTANTS, tok.value)) {
        return CONSTANTS[tok.value];
      }
      throw new Error(`未定义的符号或变量：${tok.value}`);
    }
    throw new Error('表达式语法无效');
  }

  const result = parseAdd();
  if (pos !== tokens.length) throw new Error('表达式存在多余符号');
  if (!Number.isFinite(result)) throw new Error('计算结果溢出或非有限数');
  return result;
}

export function numericalDerivative(
  expr: string,
  varName = 'x',
  at = 0,
  vars: Record<string, number> = {},
): number {
  const h = Math.max(1e-6, Math.abs(at) * 1e-6);
  const fPlus = evaluateExpression(expr, { ...vars, [varName]: at + h });
  const fMinus = evaluateExpression(expr, { ...vars, [varName]: at - h });
  return (fPlus - fMinus) / (2 * h);
}

export function simpsonIntegrate(
  expr: string,
  varName = 'x',
  a = 0,
  b = 1,
  segments = 200,
  vars: Record<string, number> = {},
): number {
  const n = Math.min(2000, Math.max(4, segments % 2 === 0 ? segments : segments + 1));
  const h = (b - a) / n;
  let sum =
    evaluateExpression(expr, { ...vars, [varName]: a }) +
    evaluateExpression(expr, { ...vars, [varName]: b });
  for (let i = 1; i < n; i++) {
    const x = a + i * h;
    sum += (i % 2 === 0 ? 2 : 4) * evaluateExpression(expr, { ...vars, [varName]: x });
  }
  return (sum * h) / 3;
}

export function solveLinearSystem(matrix: number[][], rhs: number[]): number[] {
  const n = matrix.length;
  if (n === 0 || n > 8 || rhs.length !== n || matrix.some(row => !Array.isArray(row) || row.length !== n)) {
    throw new Error('线性方程组维度无效（支持 1 至 8 阶方阵）');
  }
  const a = matrix.map((row, i) => [...row.map(Number), Number(rhs[i])]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) {
      if (Math.abs(a[r][col]) > Math.abs(a[pivot][col])) pivot = r;
    }
    if (Math.abs(a[pivot][col]) < 1e-12) throw new Error('矩阵奇异或接近奇异，无唯一解');
    [a[col], a[pivot]] = [a[pivot], a[col]];
    const diag = a[col][col];
    for (let j = col; j <= n; j++) a[col][j] /= diag;
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = a[r][col];
      for (let j = col; j <= n; j++) a[r][j] -= factor * a[col][j];
    }
  }
  return a.map(row => Number(row[n].toFixed(10)));
}

function toNumbers(raw: unknown, label: string): number[] {
  if (!Array.isArray(raw)) throw new Error(`${label} 必须是数字数组`);
  const nums = raw.map(v => Number(v));
  if (!nums.length || nums.some(v => !Number.isFinite(v))) throw new Error(`${label} 包含无效数字`);
  return nums;
}

function toMatrix(raw: unknown, label: string): number[][] {
  if (!Array.isArray(raw) || !raw.length) throw new Error(`${label} 必须是二维矩阵`);
  const cols = Array.isArray(raw[0]) ? raw[0].length : 0;
  if (!cols || raw.length > 12 || cols > 12) throw new Error(`${label} 维度须在 1x1 至 12x12 之间`);
  return raw.map(r => {
    if (!Array.isArray(r) || r.length !== cols) throw new Error(`${label} 每行列数必须一致`);
    const row = r.map(Number);
    if (row.some(v => !Number.isFinite(v))) throw new Error(`${label} 包含非有限数值`);
    return row;
  });
}

function quantile(sorted: number[], q: number): number {
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

// Regularized incomplete gamma / normal approximation for two-tailed t-test p-value (good for df >= 1)
function approxNormalTwoTailed(z: number): number {
  const x = Math.abs(z);
  const t = 1 / (1 + 0.2316419 * x);
  const poly = t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  const pdf = Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
  return Math.max(0, Math.min(1, 2 * pdf * poly));
}

function computeStats(rawData: unknown) {
  const data = toNumbers(rawData, 'data');
  const sorted = [...data].sort((a, b) => a - b);
  const n = data.length;
  const mean = data.reduce((s, v) => s + v, 0) / n;
  const sumSq = data.reduce((s, v) => s + (v - mean) ** 2, 0);
  const variance = n > 1 ? sumSq / (n - 1) : 0;
  const stdSample = Math.sqrt(variance);
  const stdPop = Math.sqrt(sumSq / n);
  const q1 = quantile(sorted, 0.25), median = quantile(sorted, 0.5), q3 = quantile(sorted, 0.75);
  const r = (v: number) => Number(v.toPrecision(10));
  return {
    n,
    mean: r(mean),
    median: r(median),
    stdSample: r(stdSample),
    stdPop: r(stdPop),
    variance: r(variance),
    sem: r(stdSample / Math.sqrt(n)),
    min: sorted[0],
    max: sorted[n - 1],
    q1: r(q1),
    q3: r(q3),
    iqr: r(q3 - q1),
  };
}

function computeRegression(rawX: unknown, rawY: unknown) {
  const x = toNumbers(rawX, 'x');
  const y = toNumbers(rawY, 'y');
  if (x.length !== y.length || x.length < 2) throw new Error('回归分析需要至少 2 组等长的 (x, y) 数据');
  const n = x.length;
  const mx = x.reduce((s, v) => s + v, 0) / n;
  const my = y.reduce((s, v) => s + v, 0) / n;
  let sxx = 0, syy = 0, sxy = 0;
  for (let i = 0; i < n; i++) {
    const dx = x[i] - mx, dy = y[i] - my;
    sxx += dx * dx;
    syy += dy * dy;
    sxy += dx * dy;
  }
  if (sxx === 0) throw new Error('x 值全部相同，无法拟合斜率');
  const slope = sxy / sxx;
  const intercept = my - slope * mx;
  const r = syy === 0 ? 1 : sxy / Math.sqrt(sxx * syy);
  const r2 = r * r;
  let sse = 0;
  for (let i = 0; i < n; i++) {
    const err = y[i] - (slope * x[i] + intercept);
    sse += err * err;
  }
  const rmse = Math.sqrt(sse / n);
  const round = (v: number) => Number(v.toPrecision(8));
  return {
    n,
    slope: round(slope),
    intercept: round(intercept),
    r: round(r),
    r2: round(r2),
    rmse: round(rmse),
    equation: `y = ${round(slope)} * x ${intercept >= 0 ? '+' : '-'} ${round(Math.abs(intercept))}`,
  };
}

function computeTTest(args: Record<string, unknown>) {
  const x = toNumbers(args.data, 'data');
  if (x.length < 2) throw new Error('t 检验每组至少需要 2 个样本');
  const round = (v: number) => Number(v.toPrecision(8));
  const mean = (arr: number[]) => arr.reduce((s, v) => s + v, 0) / arr.length;
  const varSample = (arr: number[], m: number) => arr.reduce((s, v) => s + (v - m) ** 2, 0) / (arr.length - 1);

  if (Array.isArray(args.data2)) {
    const y = toNumbers(args.data2, 'data2');
    if (y.length < 2) throw new Error('双样本 t 检验 second 组至少需要 2 个样本');
    const mx = mean(x), my = mean(y);
    const vx = varSample(x, mx), vy = varSample(y, my);
    const se = Math.sqrt(vx / x.length + vy / y.length);
    if (se === 0) throw new Error('两组方差均为空，无法计算 t 值');
    const t = (mx - my) / se;
    const dfNum = (vx / x.length + vy / y.length) ** 2;
    const dfDen = (vx / x.length) ** 2 / (x.length - 1) + (vy / y.length) ** 2 / (y.length - 1);
    const df = dfDen > 0 ? dfNum / dfDen : x.length + y.length - 2;
    const approxP = approxNormalTwoTailed(t * (1 - 1 / (4 * Math.max(1, df))));
    return {
      mode: 'two_sample_welch',
      t: round(t),
      df: round(df),
      meanDiff: round(mx - my),
      approxPTwoTailed: round(approxP),
      significant05: approxP < 0.05,
    };
  }

  const mu0 = typeof args.mu0 === 'number' && Number.isFinite(args.mu0) ? args.mu0 : 0;
  const mx = mean(x), vx = varSample(x, mx);
  const se = Math.sqrt(vx / x.length);
  if (se === 0) throw new Error('样本方差为空，无法计算 t 值');
  const t = (mx - mu0) / se;
  const df = x.length - 1;
  const approxP = approxNormalTwoTailed(t * (1 - 1 / (4 * Math.max(1, df))));
  return {
    mode: 'one_sample',
    t: round(t),
    df,
    meanDiff: round(mx - mu0),
    approxPTwoTailed: round(approxP),
    significant05: approxP < 0.05,
  };
}

function determinant(mat: number[][]): number {
  const n = mat.length;
  if (n === 1) return mat[0][0];
  if (n === 2) return mat[0][0] * mat[1][1] - mat[0][1] * mat[1][0];
  const a = mat.map(r => [...r]);
  let det = 1;
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(a[r][col]) > Math.abs(a[pivot][col])) pivot = r;
    if (Math.abs(a[pivot][col]) < 1e-12) return 0;
    if (pivot !== col) { [a[col], a[pivot]] = [a[pivot], a[col]]; det = -det; }
    det *= a[col][col];
    for (let r = col + 1; r < n; r++) {
      const f = a[r][col] / a[col][col];
      for (let j = col; j < n; j++) a[r][j] -= f * a[col][j];
    }
  }
  return det;
}

function computeMatrix(args: Record<string, unknown>) {
  const sub = String(args.sub_op || args.op || 'det').toLowerCase();
  const a = toMatrix(args.matrixA ?? args.matrix, 'matrixA');
  const round = (v: number) => Number(v.toFixed(10));
  if (sub === 'transpose') {
    return a[0].map((_, c) => a.map(r => round(r[c])));
  }
  if (sub === 'multiply') {
    const b = toMatrix(args.matrixB, 'matrixB');
    if (a[0].length !== b.length) throw new Error(`矩阵乘法维度不匹配：${a.length}x${a[0].length} 无法乘 ${b.length}x${b[0].length}`);
    return a.map(row => b[0].map((_, c) => round(row.reduce((s, v, k) => s + v * b[k][c], 0))));
  }
  if (a.length !== a[0].length) throw new Error('行列式或求逆要求方阵');
  if (sub === 'det') return round(determinant(a));
  if (sub === 'inverse') {
    const n = a.length;
    const aug = a.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
    for (let col = 0; col < n; col++) {
      let pivot = col;
      for (let r = col + 1; r < n; r++) if (Math.abs(aug[r][col]) > Math.abs(aug[pivot][col])) pivot = r;
      if (Math.abs(aug[pivot][col]) < 1e-12) throw new Error('奇异矩阵不可逆');
      [aug[col], aug[pivot]] = [aug[pivot], aug[col]];
      const diag = aug[col][col];
      for (let j = 0; j < 2 * n; j++) aug[col][j] /= diag;
      for (let r = 0; r < n; r++) {
        if (r === col) continue;
        const f = aug[r][col];
        for (let j = 0; j < 2 * n; j++) aug[r][j] -= f * aug[col][j];
      }
    }
    return aug.map(row => row.slice(n).map(round));
  }
  throw new Error(`不支持的矩阵操作：${sub}`);
}

function computeComplex(args: Record<string, unknown>) {
  const sub = String(args.sub_op || args.op || 'add').toLowerCase();
  const re1 = Number(args.re1 ?? 0), im1 = Number(args.im1 ?? 0);
  const re2 = Number(args.re2 ?? 0), im2 = Number(args.im2 ?? 0);
  if (![re1, im1, re2, im2].every(Number.isFinite)) throw new Error('复数实部与虚部必须是有限数字');
  let re = re1, im = im1;
  if (sub === 'add') { re = re1 + re2; im = im1 + im2; }
  else if (sub === 'sub') { re = re1 - re2; im = im1 - im2; }
  else if (sub === 'mul') { re = re1 * re2 - im1 * im2; im = re1 * im2 + im1 * re2; }
  else if (sub === 'div') {
    const denom = re2 * re2 + im2 * im2;
    if (denom === 0) throw new Error('复数除数不能为零');
    re = (re1 * re2 + im1 * im2) / denom;
    im = (im1 * re2 - re1 * im2) / denom;
  } else if (sub === 'rect') {
    const mag = Number(args.magnitude ?? 0), deg = Number(args.phaseDeg ?? 0);
    const rad = (deg * Math.PI) / 180;
    re = mag * Math.cos(rad);
    im = mag * Math.sin(rad);
  }
  const round = (v: number) => Number(v.toPrecision(10));
  const magnitude = Math.hypot(re, im);
  const phaseRad = Math.atan2(im, re);
  return {
    re: round(re),
    im: round(im),
    magnitude: round(magnitude),
    phaseRad: round(phaseRad),
    phaseDeg: round((phaseRad * 180) / Math.PI),
  };
}

const LINEAR_UNITS: Record<string, { group: string; factor: number }> = {
  m: { group: 'length', factor: 1 }, km: { group: 'length', factor: 1000 }, cm: { group: 'length', factor: 0.01 }, mm: { group: 'length', factor: 0.001 }, um: { group: 'length', factor: 1e-6 }, nm: { group: 'length', factor: 1e-9 }, in: { group: 'length', factor: 0.0254 }, ft: { group: 'length', factor: 0.3048 },
  kg: { group: 'mass', factor: 1 }, g: { group: 'mass', factor: 1e-3 }, mg: { group: 'mass', factor: 1e-6 }, ug: { group: 'mass', factor: 1e-9 }, lb: { group: 'mass', factor: 0.45359237 },
  s: { group: 'time', factor: 1 }, ms: { group: 'time', factor: 1e-3 }, us: { group: 'time', factor: 1e-6 }, min: { group: 'time', factor: 60 }, h: { group: 'time', factor: 3600 }, day: { group: 'time', factor: 86400 },
  j: { group: 'energy', factor: 1 }, kj: { group: 'energy', factor: 1000 }, cal: { group: 'energy', factor: 4.184 }, kcal: { group: 'energy', factor: 4184 }, wh: { group: 'energy', factor: 3600 }, kwh: { group: 'energy', factor: 3.6e6 }, ev: { group: 'energy', factor: 1.602176634e-19 },
  w: { group: 'power', factor: 1 }, kw: { group: 'power', factor: 1000 }, mw: { group: 'power', factor: 1e6 }, hp: { group: 'power', factor: 745.7 },
  pa: { group: 'pressure', factor: 1 }, kpa: { group: 'pressure', factor: 1000 }, mpa: { group: 'pressure', factor: 1e6 }, bar: { group: 'pressure', factor: 1e5 }, atm: { group: 'pressure', factor: 101325 }, mmhg: { group: 'pressure', factor: 133.322387 },
  hz: { group: 'freq', factor: 1 }, khz: { group: 'freq', factor: 1e3 }, mhz: { group: 'freq', factor: 1e6 }, ghz: { group: 'freq', factor: 1e9 }, rpm: { group: 'freq', factor: 1 / 60 },
  rad: { group: 'angle', factor: 1 }, deg: { group: 'angle', factor: Math.PI / 180 },
  b: { group: 'data', factor: 1 }, kb: { group: 'data', factor: 1024 }, mb: { group: 'data', factor: 1024 ** 2 }, gb: { group: 'data', factor: 1024 ** 3 },
};

function convertUnit(value: number, fromRaw: string, toRaw: string): number {
  if (!Number.isFinite(value)) throw new Error('待换算数值无效');
  const from = fromRaw.trim().toLowerCase(), to = toRaw.trim().toLowerCase();
  const tempSet = new Set(['c', 'k', 'f', '℃', '℉']);
  if (tempSet.has(from) && tempSet.has(to)) {
    const celsius = from === 'c' || from === '℃' ? value : from === 'k' ? value - 273.15 : ((value - 32) * 5) / 9;
    const out = to === 'c' || to === '℃' ? celsius : to === 'k' ? celsius + 273.15 : (celsius * 9) / 5 + 32;
    return Number(out.toPrecision(10));
  }
  const u1 = LINEAR_UNITS[from], u2 = LINEAR_UNITS[to];
  if (!u1 || !u2 || u1.group !== u2.group) {
    throw new Error(`不支持或量纲不匹配的单位换算：${fromRaw} -> ${toRaw}`);
  }
  return Number(((value * u1.factor) / u2.factor).toPrecision(10));
}

export function runMathSandbox(args: Record<string, unknown>): Record<string, unknown> {
  try {
    const op = typeof args.operation === 'string' ? args.operation : 'eval';
    const vars: Record<string, number> = {};
    if (args.variables && typeof args.variables === 'object' && !Array.isArray(args.variables)) {
      for (const [k, v] of Object.entries(args.variables as Record<string, unknown>)) {
        if (typeof v === 'number' && Number.isFinite(v)) vars[k] = v;
      }
    }
    const expr = typeof args.expression === 'string' ? args.expression : '';
    const varName = typeof args.varName === 'string' && args.varName.trim() ? args.varName.trim() : 'x';

    if (op === 'solve_linear') {
      const solution = solveLinearSystem(
        (Array.isArray(args.matrix) ? args.matrix : []) as number[][],
        (Array.isArray(args.rhs) ? args.rhs : []) as number[],
      );
      return {
        ok: true,
        operation: op,
        value: solution,
        route: 'local_sandbox',
        authority: 'L2',
        summary: `方程组求解完成：[${solution.join(', ')}]`,
      };
    }

    if (op === 'stats') {
      const result = computeStats(args.data);
      return {
        ok: true,
        operation: op,
        value: result,
        route: 'local_sandbox',
        authority: 'L2',
        summary: `描述统计 (n=${result.n})：均值 ${result.mean}，标准差 ${result.stdSample}，中位数 ${result.median}`,
      };
    }

    if (op === 'regression') {
      const result = computeRegression(args.x, args.y);
      return {
        ok: true,
        operation: op,
        value: result,
        route: 'local_sandbox',
        authority: 'L2',
        summary: `线性回归：${result.equation}（R²=${result.r2}）`,
      };
    }

    if (op === 'ttest') {
      const result = computeTTest(args);
      return {
        ok: true,
        operation: op,
        value: result,
        route: 'local_sandbox',
        authority: 'L2',
        summary: `t 检验 (${result.mode})：t=${result.t}, df=${result.df}, p≈${result.approxPTwoTailed}`,
      };
    }

    if (op === 'chi_square') {
      const obs = toNumbers(args.observed, 'observed');
      const exp = toNumbers(args.expected_freq ?? args.expected, 'expected');
      if (obs.length !== exp.length || obs.length < 2) throw new Error('卡方检验观测值与期望值长度须一致且>=2');
      if (exp.some(v => v <= 0)) throw new Error('期望频数必须大于 0');
      const chi2 = Number(obs.reduce((s, o, i) => s + (o - exp[i]) ** 2 / exp[i], 0).toPrecision(8));
      const df = obs.length - 1;
      return {
        ok: true,
        operation: op,
        value: { chi2, df },
        route: 'local_sandbox',
        authority: 'L2',
        summary: `卡方检验：χ²=${chi2}（自由度 df=${df}）`,
      };
    }

    if (op === 'matrix') {
      const value = computeMatrix(args);
      return {
        ok: true,
        operation: op,
        value,
        route: 'local_sandbox',
        authority: 'L2',
        summary: `矩阵运算（${String(args.sub_op || args.op || 'det')}）完成`,
      };
    }

    if (op === 'complex') {
      const value = computeComplex(args);
      return {
        ok: true,
        operation: op,
        value,
        route: 'local_sandbox',
        authority: 'L2',
        summary: `复数结果：${value.re} ${value.im >= 0 ? '+' : '-'} ${Math.abs(value.im)}j（模 ${value.magnitude}，相角 ${value.phaseDeg}°）`,
      };
    }

    if (op === 'unit_convert') {
      const rawVal = Number(args.value);
      const from = String(args.from || ''), to = String(args.to || '');
      const value = convertUnit(rawVal, from, to);
      return {
        ok: true,
        operation: op,
        value,
        route: 'local_sandbox',
        authority: 'L2',
        summary: `单位换算：${rawVal} ${from} = ${value} ${to}`,
      };
    }

    let value: number;
    if (op === 'derivative') {
      const at = typeof args.at === 'number' ? args.at : 0;
      value = numericalDerivative(expr, varName, at, vars);
    } else if (op === 'integrate') {
      const a = typeof args.a === 'number' ? args.a : 0;
      const b = typeof args.b === 'number' ? args.b : 1;
      value = simpsonIntegrate(expr, varName, a, b, 200, vars);
    } else {
      value = evaluateExpression(expr, vars);
    }

    const rounded = Number(value.toPrecision(12));
    const hasExpected = typeof args.expected === 'number' && Number.isFinite(args.expected);
    const diff = hasExpected ? Math.abs(value - (args.expected as number)) : undefined;
    const verified = hasExpected ? diff! <= 1e-6 * Math.max(1, Math.abs(args.expected as number)) : undefined;

    return {
      ok: true,
      operation: op,
      value: rounded,
      ...(hasExpected ? { verified, diff } : {}),
      route: 'local_sandbox',
      authority: 'L2',
      summary: hasExpected
        ? `${expr} = ${rounded}（与预期${verified ? '一致' : `差 ${diff?.toExponential(2)}`}）`
        : `${op === 'eval' ? expr : `${op}(${expr})`} = ${rounded}`,
    };
  } catch (error) {
    return {
      ok: false,
      route: 'local_sandbox',
      authority: 'L2',
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
