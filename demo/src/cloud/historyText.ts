export function artifactIndex(text: string) {
  return [...new Set(text.match(/\/api\/v1\/artifacts\/[\w.-]{1,150}/g) || [])].slice(-12).join('\n');
}

export function compactChatText(text: string, limit: number) {
  if (text.length <= limit) return text;
  const refs = artifactIndex(text);
  const mark = '\n…（长消息节选）\n' + (refs ? refs + '\n' : '');
  const head = Math.floor((limit - mark.length) * .55);
  return text.slice(0, head).replace(/[\uD800-\uDBFF]$/, '') + mark +
    text.slice(-(limit - mark.length - head)).replace(/^[\uDC00-\uDFFF]/, '');
}

