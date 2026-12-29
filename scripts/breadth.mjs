// The day's breadth line (share of risers and fallers through the session), carried from build to build.

/** A point belongs to `day` only when it carries a time of that day ("2026-12-28 09:05:44 EAT"). */
export const isBreadthPoint = (p, day) => { const m = /^(\d{4}-\d{2}-\d{2})[ T]\d{1,2}:\d{2}/.exec(String(p?.t ?? '')); return m?.[1] === day; };

const only = (x) => ({ ...x, points: (x.points || []).filter((p) => isBreadthPoint(p, x.day)) });
/** The stored series without points of another day or without a time. */
export function cleanBreadth(x) {
  if (!x) return null; const y = only(x);
  if (y.last) { y.last = only(y.last); if (!y.last.points.length) y.last = null; }
  return y;
}
