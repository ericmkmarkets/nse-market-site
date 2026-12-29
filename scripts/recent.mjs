// Less waiting in each build: the Central Bank publishes a few times a week, so its last answer is used again for a while.

/** Auction results come out on Wednesday (bonds) and Thursday (T-bills) afternoons; then nothing older than 20 minutes will do. */
const results = (now) => { const t = new Date(now + 3 * 3600e3); return [3, 4].includes(t.getUTCDay()) && t.getUTCHours() >= 12 && t.getUTCHours() < 21; };

/** May the published answer `prev` ({ fetchedAt, sig, errors }) be used again? `sig` names what it was made from. */
export function reuse(prev, { hours, sig, now = Date.now() }) {
  const age = now - Date.parse(prev?.fetchedAt || ''); if (!(age >= 0) || prev.sig !== sig || prev.errors?.length) return false;
  return age < (results(now) ? Math.min(hours, 1 / 3) : hours) * 3600e3;
}

/** fn over the list, at most n at a time, answers in the list's order; the first failure ends it. */
export async function pool(list, n, fn) {
  const out = new Array(list.length); let i = 0, stop = false;
  await Promise.all(Array.from({ length: Math.min(n, list.length) }, async () => { while (!stop && i < list.length) { const k = i++; try { out[k] = await fn(list[k], k); } catch (e) { stop = true; throw e; } } }));
  return out;
}
