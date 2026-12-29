// Value of shares traded on the NSE, for the Indices section (site/assets/js/activity.js):
//   site/data/history/turnover.json  { d: [day], t: [KES m], m: [[month, KES m a day, days]], foreign: [[month, net KES m, share %]] }
// A day's value is the NSE's own total where its price list has been read (official.json), otherwise every stock's
// volume times its closing price, which comes to within about 5% of that total. Trades arranged off the
// order book are not in the volumes. Foreign investors: scripts/data/foreign-flows.json, typed in from the CMA's reports.

import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const IN_DOLLARS = new Set(['TRFC', 'ALP']);

export function shapeTurnover(files, official = {}, { recentDays = 400 } = {}) {
  const by = new Map();
  for (const f of files) if (!IN_DOLLARS.has(f.s)) f.d.forEach((d, i) => { const x = f.v?.[i] * f.c[i]; if (x > 0) by.set(d, (by.get(d) || 0) + x); });
  for (const [d, o] of Object.entries(official)) if (o?.turnover > 0) by.set(d, o.turnover);
  const days = [...by.keys()].sort(); if (!days.length) return null;
  const from = new Date(Date.parse(days[days.length - 1]) - recentDays * 864e5).toISOString().slice(0, 10); const m = new Map();
  for (const d of days) { const k = d.slice(0, 7), x = m.get(k) || [0, 0]; x[0] += by.get(d); x[1]++; m.set(k, x); }
  const d = days.filter((x) => x >= from);
  return { d, t: d.map((x) => +(by.get(x) / 1e6).toFixed(1)), m: [...m].map(([k, [sum, n]]) => [k, +(sum / n / 1e6).toFixed(1), n]) };
}

const middle = (a) => { const v = [...a].sort((x, y) => x - y), n = v.length; return n % 2 ? v[(n - 1) / 2] : (v[n / 2 - 1] + v[n / 2]) / 2; };
/** What a share trades on a normal day, in shillings: the middle one of its last 20 days with a known volume. null: too few days to say. */
export function typicalTrade(f, n = 20) {
  if (IN_DOLLARS.has(f.s)) return null; const x = []; for (let i = f.d.length - 1; i >= 0 && x.length < n; i--) if (typeof f.v?.[i] === 'number' && f.c[i] > 0) x.push(f.v[i] * f.c[i]);
  return x.length < 10 ? null : Math.round(middle(x));
}
/** The market's normal day before `day`, in shillings: the middle one of the 20 days before it. */
export function usualTurnover({ d, t }, day) { const x = t.filter((_, i) => d[i] < day).slice(-20); return x.length < 5 ? null : Math.round(middle(x) * 1e6); }

/** Months without a figure though the report that has them should be out (a quarter ends, plus two months). */
export function flowsLate(rows, today) {
  const [y, m] = today.split('-').map(Number); const k = y * 12 + (m - 1) - 3; const e = k - ((k + 1) % 3); // last month of that quarter
  const want = `${Math.floor(e / 12)}-${String((e % 12) + 1).padStart(2, '0')}`;
  return rows[rows.length - 1][0] < want ? want : null;
}

export async function buildTurnover(dir, official, { warn = () => {}, today = new Date().toISOString().slice(0, 10) } = {}) {
  const { symbols } = JSON.parse(await readFile(join(dir, 'index.json'), 'utf8')); const files = [];
  for (const x of symbols) { try { files.push(JSON.parse(await readFile(join(dir, `${x.s || x}.json`), 'utf8'))); } catch { /* listed but not written */ } }
  const out = shapeTurnover(files, official?.days); if (!out) return null;
  const { rows } = JSON.parse(await readFile(new URL('./data/foreign-flows.json', import.meta.url), 'utf8'));
  const late = flowsLate(rows, today); if (late) warn(`foreign flows end in ${rows[rows.length - 1][0]}; the CMA's Soundness Report up to ${late} should be out: add it to scripts/data/foreign-flows.json`);
  await writeFile(join(dir, 'turnover.json'), JSON.stringify({ ...out, foreign: rows }));
  return { days: out.d.length, months: out.m.length, usual: (day) => usualTurnover(out, day), typical: Object.fromEntries(files.map((f) => [f.s, typicalTrade(f)])) };
}
