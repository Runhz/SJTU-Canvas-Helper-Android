import type {Assignment} from './domain';

const minute = 60_000;

// The UI shows whole minutes. Deadlines and reminders may include seconds.
export function nextWorkspaceTick(now: number, assignments: Assignment[], offsets: number[]) {
  let next = minute - now % minute;
  for (const item of assignments) {
    if (item.submission !== 'unsubmitted' || !Number.isFinite(item.dueAt) || item.dueAt >= 1e15) continue;
    const left = item.dueAt - now;
    // Future minutes round up. For overdue items the next minute starts just after the boundary.
    const change = left > 0 ? left % minute || minute : minute - (-left % minute) + 1;
    next = Math.min(next, change);
    if (left > 0) {
      for (const offset of offsets) {
        const until = left - offset;
        if (until > 0 && until < next) next = until;
      }
    }
  }
  return next;
}

export function byCourse<T extends {courseId: string}>(rows: T[]) {
  const index = new Map<string,T[]>();
  for (const row of rows) {
    const key = String(row.courseId);
    const bucket = index.get(key);
    if (bucket) bucket.push(row);
    else index.set(key,[row]);
  }
  return index;
}
