import type { AiPayload } from './chatHistory';

const GENERIC_TITLES = new Set([
  '学习助手',
  '新对话',
  '对话',
  '学习助手 · 示例课程',
  '通用对话',
]);

export function isGenericTitle(title: string): boolean {
  const trimmed = title.trim();
  if (!trimmed || GENERIC_TITLES.has(trimmed)) return true;
  return trimmed.endsWith(' · 新对话');
}

function truncate(text: string, maxChars: number): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars)}…`;
}

function normalizeCourseAlias(raw: string): string {
  let s = raw.trim();
  // Strip patterns like "本-(2026-2027-1)-AU3325-02-" or course code prefixes
  s = s.replace(/^本-\([^)]+\)-[A-Za-z0-9-]+-/, '');
  s = s.replace(/^[A-Z]{2,}\d{3,}[A-Za-z0-9-]*\s*[-·]\s*/, '');
  s = s.replace(/[（(][^）)]*[）)]\s*$/, '').trim();
  if (!s) s = raw.trim();
  return s.length > 8 ? s.slice(0, 8) : s;
}

function stripFileExtension(raw: string): string {
  const clean = raw.trim().replace(/\.[^.]{1,6}$/, '');
  return clean.length > 10 ? clean.slice(0, 10) : clean;
}

function extractPrefix(payload?: AiPayload, rawQuestion = ''): { prefix: string; isCourse: boolean } {
  const args = payload?.args || {};
  const mode = payload?.mode || '';
  const courseName =
    (typeof args.workspaceCourseName === 'string' && args.workspaceCourseName.trim()) ||
    (args.courseLibrary === true && typeof args.title === 'string' && args.title.trim()) ||
    '';

  if (courseName) {
    return { prefix: normalizeCourseAlias(courseName), isCourse: true };
  }

  if (mode === 'file' || (typeof args.fileName === 'string' && args.fileName.trim())) {
    const fileName = (typeof args.fileName === 'string' && args.fileName.trim()) ||
      (typeof args.title === 'string' && args.title.trim()) || '';
    if (fileName) return { prefix: stripFileExtension(fileName), isCourse: false };
  }

  const resourceId = typeof args.resourceId === 'string' ? args.resourceId : '';
  if (resourceId.startsWith('course-library:') && typeof args.title === 'string' && args.title.trim()) {
    return { prefix: normalizeCourseAlias(args.title), isCourse: true };
  }

  const combined = rawQuestion.trim();
  if (/作业体检|交前作业体检|交前核查/.test(combined)) {
    return { prefix: '作业体检', isCourse: false };
  }
  if (args.learningSkill === 'intelligence-ui' || /交互.*(?:图解|实验)|HTML\/SVG/.test(combined)) {
    return { prefix: '原理实验', isCourse: false };
  }
  if (args.learningSkill === 'coach' || /备考|复习计划|攻坚计划/.test(combined)) {
    return { prefix: '备考', isCourse: false };
  }
  return { prefix: '', isCourse: false };
}

function cleanQuestionTopic(question: string): string {
  let s = question.trim();

  // Strip quoted follow-up suffix
  s = s.replace(/\n\n我引用的是：[\s\S]*$/, '');
  s = s.replace(/\n引用上一条解释：[\s\S]*$/, '');

  // Strip leading /slash or @mention tokens BEFORE workflow boilerplate stripping
  while (/^(?:\/[^\s]+|@[^\s@]+)\s*/.test(s)) {
    s = s.replace(/^(?:\/[^\s]+|@[^\s@]+)\s*/, '');
  }

  // Strip embedded workflow starter boilerplate prefixes
  const boilerplatePatterns = [
    /^请担任我的「交前作业体检官」[^：\n]*：\s*/,
    /^请帮我从本课程讲义与课堂录播字幕中快速定位[^：\n]*：\s*/,
    /^请生成一段自包含交互式\s*HTML\/SVG[^：\n]*：\s*/,
    /^请根据我的可用备考时间预算与薄弱考点[^：\n]*：\s*/,
    /^请先使用\s*plan_and_track\s*工具[，,][^。\n]*[。\n]\s*/,
    /^请帮我拆解这项最紧迫作业[：:]/,
  ];
  for (const re of boilerplatePatterns) {
    s = s.replace(re, '');
  }

  // Strip URLs, markdown symbols, LaTeX delimiters
  s = s
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\$\$[\s\S]*?\$\$|\$[^$]*\$/g, ' 公式 ')
    .replace(/[`*_#>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Extract first clause
  const clauses = s
    .split(/[\n。？！?!；;]+/)
    .map(c => c.trim())
    .filter(Boolean);

  for (const clause of clauses) {
    let t = clause;
    // Repeatedly strip leading conversational filler
    const openerRe =
      /^(?:你好|您好|嗨|哈喽|hi|hello|在吗|请问一下|请问下|请问|麻烦你|麻烦|能不能|可不可以|可以帮我|请帮我|帮我|我想问一下|我想问|问一下|请解释一下|解释一下|讲一下|看一下|说说|一下|请)\s*[，,：:\s]*/i;
    let prev = '';
    while (t !== prev) {
      prev = t;
      t = t.replace(openerRe, '').trim();
    }
    t = t.replace(/^[「『"'(（【\[]+|[」』"')）】\]，,、：:]+$/g, '').trim();

    const meaningfulCount = (t.match(/[\u4e00-\u9fa5A-Za-z0-9]/g) || []).length;
    if (meaningfulCount >= 2 && !/^(?:你是谁|在干嘛|好的|谢谢|收到|开始)$/.test(t)) {
      return t;
    }
  }

  return '';
}

function extractAnswerTopic(answer: string): string {
  const lines = answer
    .replace(/```[\s\S]*?```/g, '')
    .split('\n')
    .map(l => l.replace(/^[#>*\-\s\d.]+/, '').replace(/[*`]/g, '').trim())
    .filter(Boolean);

  for (const line of lines) {
    if (/^(?:你好|您好|我是砚思|我可以帮你|很高兴|如果你现在有具体问题)/.test(line)) continue;
    const cleaned = line.split(/[：:。？！?!；;]/)[0]?.trim() || '';
    const count = (cleaned.match(/[\u4e00-\u9fa5A-Za-z0-9]/g) || []).length;
    if (count >= 3 && count <= 22) {
      return cleaned;
    }
  }
  return '';
}

export function buildSmartTitle({
  question,
  answer,
  payload,
  currentTitle,
}: {
  question: string;
  answer?: string;
  payload?: AiPayload;
  currentTitle?: string;
}): string {
  if (currentTitle && !isGenericTitle(currentTitle)) {
    return currentTitle.trim();
  }

  const { prefix } = extractPrefix(payload, question);
  let topic = cleanQuestionTopic(question);

  if (!topic && answer) {
    topic = extractAnswerTopic(answer);
  }

  if (!topic) {
    return prefix ? `${prefix} · 新对话` : '新对话';
  }

  if (prefix) {
    const cleanTopic = topic.includes(prefix) ? topic : truncate(topic, 14);
    const candidate = cleanTopic.includes(prefix) ? cleanTopic : `${prefix} · ${cleanTopic}`;
    return truncate(candidate, 24);
  }

  return truncate(topic, 18);
}

export function makeForkTitle(baseTitle: string, existingTitles: readonly string[]): string {
  const trimmed = baseTitle.trim();
  const stripped = trimmed.replace(/\s*·\s*分支(?:\s*\d+)?$/, '').trim();
  const root = !stripped || isGenericTitle(stripped) ? '新对话' : stripped;
  const set = new Set(existingTitles.map(t => t.trim()));

  const first = `${root} · 分支`;
  if (!set.has(first)) return first;

  let n = 2;
  while (set.has(`${root} · 分支 ${n}`)) {
    n += 1;
  }
  return `${root} · 分支 ${n}`;
}
