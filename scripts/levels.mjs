// One small file with the split-adjusted price of every NSE stock, for the sector popup (site/assets/js/sectors.js):
//   site/data/history/levels.json   { d: [day], s: { SCOM: { i: first index, v: [price, ...] } }, jumps: { OCH: [[day, change %]] } }
// Days: the last trading day of every week, month and year since the start, and every trading day of the last 400 days.
// Prices are carried forward over days without a trade, and scaled so that the newest one is the plain closing price.
// Built from the data/history/<SYMBOL>.json files of the same run.

import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { dropBadTicks } from './assets.mjs';

const isNum = (x) => typeof x === 'number' && Number.isFinite(x);

/* The change column allows for splits, bonus and rights issues, so (1 + column) / (1 + plain move) is the number of shares one old share
   became. The smallest issue on the NSE is 1 for 10 (1.10); a special dividend, which the column also allows for, stays under 1.07. */
const MORE = 1.09, FEWER = 0.92;
/** history file -> [[day, growth factor since the first day]], one-day moves above 35%, and shares = [[day, new shares for each old one]] */
export function adjusted(f) {
  const raw = {}, chg = {}; f.d.forEach((d, i) => { if (f.c[i] > 0) { raw[d] = f.c[i]; chg[d] = f.p?.[i]; } });
  const ok = dropBadTicks('stock:', raw, 1.6); const out = []; const jumps = [], shares = [], bad = []; let v = 1, prev = null, gone = false;
  for (const d of Object.keys(raw).sort()) {
    if (!(d in ok)) { gone = true; bad.push(d); continue; }
    if (prev !== null) {
      let r = ok[d] / prev - 1; const p = chg[d];
      // (After a dropped price the column compares with that wrong price, so it says nothing.)
      const k = !gone && isNum(p) && p > -95 ? (1 + p / 100) / (1 + r) : 1;
      if (k >= MORE || k <= FEWER) { r = p / 100; shares.push([d, +k.toFixed(5)]); }
      if (Math.abs(r) > 0.35) jumps.push([d, +(r * 100).toFixed(1)]);
      v *= 1 + r;
    }
    prev = ok[d]; gone = false; out.push([d, v]);
  }
  return { rows: out, last: prev, jumps, shares, bad };
}

export function shapeLevels(files, { recentDays = 400 } = {}) {
  const all = [...new Set(files.flatMap((f) => f.d))].sort(); if (!all.length) return null;
  const from = new Date(Date.parse(all[all.length - 1]) - recentDays * 864e5).toISOString().slice(0, 10);
  const week = (d) => Math.floor((Date.parse(d) / 864e5 + 3) / 7); // Monday to Sunday
  const d = all.filter((x, i) => { const n = all[i + 1]; return !n || i === 0 || x >= from || week(x) !== week(n) || x.slice(0, 7) !== n.slice(0, 7); });
  const s = {}, jumps = {};
  for (const f of files) {
    const a = adjusted(f); if (a.rows.length < 2) continue;
    const k = a.last / a.rows[a.rows.length - 1][1]; const v = []; let i = -1, j = 0, cur = null;
    d.forEach((day, n) => { while (j < a.rows.length && a.rows[j][0] <= day) cur = a.rows[j++][1]; if (cur === null) return; if (i < 0) i = n; v.push(+(cur * k).toPrecision(5)); });
    s[f.s] = { i, v }; if (a.jumps.length) jumps[f.s] = a.jumps;
  }
  return { d, s, jumps };
}

export async function buildLevels(dir) {
  const { symbols } = JSON.parse(await readFile(join(dir, 'index.json'), 'utf8')); const files = [];
  for (const x of symbols) { try { files.push(JSON.parse(await readFile(join(dir, `${x.s || x}.json`), 'utf8'))); } catch { /* listed but not written */ } }
  // each stock's own file gets its share-count changes (k), for the pages that work from the plain prices
  // and the days whose price is plainly wrong (bad)
  for (const f of files) { const a = adjusted(f); f.k = a.shares; delete f.bad; if (a.bad.length) f.bad = a.bad; await writeFile(join(dir, `${f.s}.json`), JSON.stringify(f)); }
  const out = shapeLevels(files); if (!out) return null;
  await writeFile(join(dir, 'levels.json'), JSON.stringify(out));
  return { days: out.d.length, stocks: Object.keys(out.s).length };
}
