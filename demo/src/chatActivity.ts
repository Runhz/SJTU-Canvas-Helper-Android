export type ChatActivity = ({ kind: 'reasoning'; end: number } | { kind: 'tool'; id: string }) & { answerAt?: number };

export function restoreChatActivity(value: unknown, reasoningLength: number): ChatActivity[] {
  if (!Array.isArray(value)) return [];
  const events: ChatActivity[] = [];
  let end = 0;
  for (const item of value.slice(0, 512)) {
    const anchor = Number.isSafeInteger(item?.answerAt) && item.answerAt >= 0 ? {answerAt:item.answerAt} : {};
    if (item?.kind === 'tool' && typeof item.id === 'string' && item.id.length <= 140) {
      events.push({ kind: 'tool', id: item.id, ...anchor });
    } else if (item?.kind === 'reasoning' && Number.isInteger(item.end)) {
      const next = Math.min(reasoningLength, item.end);
      if (next > end) {
        end = next;
        events.push({ kind: 'reasoning', end, ...anchor });
      }
    }
  }
  return events;
}

export type PendingDownload = { at: number; markdown: string };

export function placeDownloads(body: string, files: PendingDownload[], activity: ChatActivity[]) {
  const known = new Set(Array.from(body.matchAll(/\]\([^)]*?\/?api\/v1\/artifacts\/([\w.-]+)/g), m=>m[1]));
  const events = activity.map(item=>({...item}));
  let shift = 0;
  for (const file of files) {
    const name = file.markdown.match(/api\/v1\/artifacts\/([\w.-]+)/)?.[1];
    if (name && known.has(name)) continue;
    if (name) known.add(name);
    const at = Math.min(body.length, file.at + shift);
    const text = '\n\n' + file.markdown.trim() + '\n\n';
    body = body.slice(0,at) + text + body.slice(at);
    for (const event of events) if (event.answerAt !== undefined && event.answerAt > at) event.answerAt += text.length;
    shift += text.length;
  }
  return {body,events};
}
