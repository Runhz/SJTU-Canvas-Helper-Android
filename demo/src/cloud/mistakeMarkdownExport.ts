import type { MistakeItem } from './cloudApi';

export type MistakeExportMode = 'exam' | 'cheatsheet';

export const MASTERY_CN: Record<string, string> = {
  pending: '待复习',
  reviewing: '巩固中',
  mastered: '已掌握',
};

export function orderItemsForMode(items: MistakeItem[], mode: MistakeExportMode): MistakeItem[] {
  const copy = [...items];
  if (mode === 'cheatsheet') {
    copy.sort((a, b) => (a.tags[0] || '').localeCompare(b.tags[0] || '', 'zh-CN'));
  }
  return copy;
}

export function buildMistakeReviewMarkdown(
  courseName: string,
  items: MistakeItem[],
  mode: MistakeExportMode,
): string {
  const ordered = orderItemsForMode(items, mode);
  const modeLabel = mode === 'exam' ? '考前自测卷（题答分离）' : '错因速查讲义（按错因聚类）';
  const generatedAt = new Date().toLocaleString('zh-CN', { hour12: false });
  const lines: string[] = [
    `# 《${courseName}》${modeLabel}`,
    '',
    `> 由「砚思 YanSi」导出的个人可带走复习资料 · 共 ${ordered.length} 题 · 生成时间 ${generatedAt}`,
    '',
  ];

  if (mode === 'exam') {
    lines.push('## 一、自测题面（建议先独立作答）', '');
    ordered.forEach((item, idx) => {
      lines.push(`### 第 ${idx + 1} 题 · ${item.title}`);
      lines.push(`- 考点标签：${item.tags.join(' / ') || '综合'} · 状态：${MASTERY_CN[item.mastery] || item.mastery}`);
      lines.push('');
      lines.push(item.question || item.title);
      lines.push('');
      lines.push('> 我的草稿 / 思路：________________________________________________');
      lines.push('');
    });
    lines.push('---', '', '## 二、参考解析与避坑提示', '');
    ordered.forEach((item, idx) => {
      lines.push(`### 【第 ${idx + 1} 题解析】${item.title}`);
      lines.push(`- **曾踩错因**：${item.my_mistake}`);
      lines.push(`- **正解要点**：${item.correct_analysis}`);
      lines.push('');
    });
    return lines.join('\n');
  }

  let currentTag = '';
  ordered.forEach((item, idx) => {
    const primaryTag = item.tags[0] || '未分类考点';
    if (primaryTag !== currentTag) {
      currentTag = primaryTag;
      lines.push(`## 专题 · ${currentTag}`, '');
    }
    lines.push(`### ${idx + 1}. ${item.title}（${MASTERY_CN[item.mastery] || item.mastery}）`);
    lines.push(`- **原题摘要**：${item.question}`);
    lines.push(`- **容易踩坑**：${item.my_mistake}`);
    lines.push(`- **避坑正解**：${item.correct_analysis}`);
    lines.push('');
  });
  return lines.join('\n');
}

export function triggerTextDownload(filename: string, content: string, mime = 'text/markdown'): void {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadMistakeMarkdown(
  courseName: string,
  items: MistakeItem[],
  mode: MistakeExportMode,
): void {
  const md = buildMistakeReviewMarkdown(courseName, items, mode);
  const suffix = mode === 'exam' ? '自测卷' : '速查讲义';
  triggerTextDownload(`${courseName}-错题${suffix}.md`, md, 'text/markdown');
}
