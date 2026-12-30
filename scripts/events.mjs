// How each NSE share moved around its results and dividends, against the NASI, for the study in the Risk section (site/assets/js/extras.js):
//   site/data/history/events.json   { side: 10, rows: [{ s, k: fy | h1 | q1 | q3 | div, d: day 0, a: [21 running differences in %], y?: dividend as % of the price }] }
// Day 0: for results, the day the report was put on the NSE's website, or the next trading day; for dividends, the first day the share trades
// without the dividend, which is added back. A share's daily move less that of the NASI is added up from ten trading days before to ten after,
// and set to zero on the day before day 0. Left out: events without ten trading days on each side, shares whose price moved on fewer than
// five of the 21 days, and stretches with a one-day jump above 35%.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { adjusted } from './levels.mjs';
import '../site/assets/js/nse-days.js';
import '../site/assets/js/metrics.js';

const OWN = { TRFC: 'USD', ALP: 'USD' }; // priced in dollars on the NSE
const SIDE = 10; const isNum = (x) => typeof x === 'number' && Number.isFinite(x);

export function studyRows({ files, index, results, divs }) {
  const D = index.d, at = new Map(D.map((d, i) => [d, i])); const rows = [];
  const next = (d) => { let lo = 0, hi = D.length; while (lo < hi) { const m = (lo + hi) >> 1; if (D[m] < d) lo = m + 1; else hi = m; } return lo; };
  for (const f of files) {
    const g = adjusted(f); if (g.rows.length < 2) continue; const v = new Map(g.rows), plain = new Map(f.d.map((d, i) => [d, f.c[i]]));
    const seen = new Set(); const jobs = [...results.filter((r) => r.s === f.s && r.d).map((r) => ({ k: r.k, i: next(r.d) })), ...(divs[f.s] || []).map(([d, amt]) => ({ k: 'div', i: at.get(d) ?? -1, amt }))];
    for (const j of jobs) {
      const from = j.i - SIDE - 1, to = j.i + SIDE; if (from < 0 || to >= D.length || D[from] < g.rows[0][0] || D[to] > g.rows[g.rows.length - 1][0] || seen.has(`${j.k}${j.i}`)) continue; seen.add(`${j.k}${j.i}`);
      let p = from; while (p > 0 && !v.has(D[p])) p--; let prev = v.get(D[p]); if (!(prev > 0)) continue; // the price stands still on days without a trade
      let sum = 0, moves = 0, wild = false, y = null; const a = [];
      for (let i = from + 1; i <= to; i++) {
        const now = v.get(D[i]) ?? prev; let r = now / prev - 1; if (Math.abs(r) > 1e-9) moves++; if (Math.abs(r) > 0.35) wild = true;
        if (j.k === 'div' && i === j.i) { let q = i - 1; while (q > 0 && !plain.has(D[q])) q--; const was = plain.get(D[q]); y = j.amt / was; r += y; }
        prev = now; sum += (r - (index.c[i] / index.c[i - 1] - 1)) * 100; a.push(sum);
      }
      if (moves < 5 || wild || !a.every(isNum)) continue; const zero = a[SIDE - 1]; rows.push({ s: f.s, k: j.k, d: D[j.i], a: a.map((x) => +(x - zero).toFixed(3)), ...(y ? { y: +(y * 100).toFixed(2) } : {}) });
    }
  }
  return { side: SIDE, rows: rows.sort((x, z) => (x.d < z.d ? 1 : x.d > z.d ? -1 : x.s < z.s ? -1 : 1)) };
}

/** dir = data/history, index = { d, c } of the NASI, actions = company-actions rows, documents = documents rows */
export async function buildEvents({ dir, index, actions, documents }) {
  const { symbols } = JSON.parse(await readFile(join(dir, 'index.json'), 'utf8')); const files = [];
  for (const x of symbols) { try { files.push(JSON.parse(await readFile(join(dir, `${x.s || x}.json`), 'utf8'))); } catch { /* listed but not written */ } }
  const days = new Set(index.d), end = index.d[index.d.length - 1]; const M = globalThis.MPDays; const step = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
  const open = (x) => (x <= end ? days.has(x) : new Date(x).getUTCDay() % 6 !== 0 && !M.holiday(x));
  const firstDayWithout = (books) => { let x = step(books, 1); while (!open(x)) x = step(x, 1); return x; }; // the trading day after the books close: pf-core.js lastCumDay
  // dividends alone, without the bonus issues after them: the amount as paid is measured against the plain price of that day. Those in another currency are left out.
  const divs = globalThis.MPMetrics.dividends(actions.filter((a) => a.k === 'dividend' && a.books), { firstDayWithout, own: OWN });
  const out = studyRows({ files, index, results: documents.filter((x) => ['fy', 'h1', 'q1', 'q3'].includes(x.k) && x.d), divs });
  await writeFile(join(dir, 'events.json'), JSON.stringify(out)); return out.rows.length;
}
