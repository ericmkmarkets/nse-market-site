// Treasury bill rates, checked against the Central Bank's weekly result notice.
//
// CBK's statistics table (cbk.mjs, id 16267) is typed in by hand and can be wrong: on 28 Dec 2026 it gave the 182-day bill
// 8.7490%, the notice of the same auction 8.7940%. The notice is the official result, so its rates win.
// Its address is made of the three issue numbers and the date, all of which the table has. Notices read once are kept
// (scripts/data/bill-notices.json is the starting set, latest.json carries the rest).

import { readFile } from 'node:fs/promises';
import { findDates, pdfText } from './auctions.mjs';

const TENORS = [91, 182, 364];
const RECENT = 21; // days a notice is looked for: CBK takes old ones down
const SEED = new URL('./data/bill-notices.json', import.meta.url);
const FIXES = new URL('./data/bill-fixes.json', import.meta.url);
const readJson = async (u) => { try { return JSON.parse(await readFile(u, 'utf8')); } catch { return {}; } };
export const readBillSeed = () => readJson(SEED);
/** Slips in CBK's table since 1997 (scripts/data/bill-fixes.json), settled with its weekly bulletins and issue numbers. Kept out of latest.json. */
export const readBillFixes = () => readJson(FIXES);

/** Text of a result notice -> { date, rates: {91, 182, 364}, last: the auction before }. */
export function parseBillNotice(text) {
  const t = String(text); const bad = () => new Error('T-bill notice not recognised');
  const date = findDates(/RESULTS OF[^\n]*TREASURY BILLS[^\n]*DATED\s+([^\n]*)/i.exec(t)?.[1] || '')[0]; if (!date) throw bad();
  const part = t.slice(t.search(/COMPARATIVE AVERAGE INTEREST RATES/i)).split(/NEXT TREASURY BILLS/i)[0];
  const rates = {}, last = {};
  for (const n of TENORS) {
    const m = new RegExp(`^\\s*${n}\\s*-?\\s*days?\\s+(\\d{1,2}\\.\\d+)\\s+(\\d{1,2}\\.\\d+)`, 'im').exec(part); if (!m || !(+m[1] > 0)) throw bad();
    rates[n] = +m[1]; last[n] = +m[2];
  }
  return { date, rates, last };
}

/** Address of the notice for one auction date, from the table's issue numbers; null when one is missing. */
export function noticeUrl(rows, date) {
  const no = TENORS.map((t) => String(rows.find((r) => r.date === date && r.tenor === t)?.issue || '').replace(/\D/g, '')); if (no.some((x) => !x)) return null;
  return `https://centralbank.go.ke/wp-content/uploads/media/RESULTS-${TENORS.map((t, i) => `${no[i]}-${String(t).padStart(3, '0')}`).join('-')}-DATED-${date.split('-').reverse().join('-')}.pdf`;
}

const no = (r) => +String(r.issue || '').replace(/\D/g, '') || 0;
const day = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
/** One row for each tenor and date. CBK's table repeats lines, lists some issues under the week before as well, and once
 *  filed two auctions under one date (28 Sep and 5 Oct 2026): issue numbers go up by one a week, so they settle it. */
export function tidyBills(rows) {
  const out = [];
  for (const t of [...new Set(rows.map((r) => r.tenor))]) {
    const by = new Map(); const dates = new Map(); // date -> rows, issue number -> dates
    const monday = (r) => new Date(r.date).getUTCDay() === 1; const onMonday = new Set(rows.filter((r) => r.tenor === t && no(r) && monday(r)).map((r) => `${no(r)}|${r.rate}`));
    for (const r of rows) if (r.tenor === t) {
      if (!monday(r) && onMonday.has(`${no(r)}|${r.rate}`)) continue; // entered again under a mistyped date (01/09/2012 for 09/01/2012)
      const have = by.get(r.date) || by.set(r.date, []).get(r.date); if (have.some((x) => no(x) === no(r))) continue;
      have.push(r); if (no(r)) dates.set(no(r), [...(dates.get(no(r)) || []), r.date]);
    }
    for (const [d, a] of by) if (a.length > 1) by.set(d, a.filter((r) => !(a.some((x) => no(x) && no(x) < no(r)) && dates.get(no(r))?.some((x) => x > d))));
    for (const [d, a] of [...by]) {
      if (a.length !== 2) continue;
      const [lo, hi] = [...a].sort((x, y) => no(x) - no(y)); const before = day(d, -7);
      if (no(hi) - no(lo) === 1 && !by.has(before)) { by.set(d, [hi]); by.set(before, [{ ...lo, date: before }]); }
    }
    for (const a of by.values()) out.push(...a);
  }
  return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

/** Table rows with the notices' rates on the dates the table has. */
export function applyNotices(rows, notices, warn = () => {}) {
  const dates = new Set(rows.map((r) => r.date));
  const out = rows.map((r) => {
    const v = notices[r.date]?.[r.tenor]; if (v === null || !(v > 0) || v === r.rate) return r;
    warn(`T-bills ${r.date}: CBK's table says ${r.rate} for the ${r.tenor}-day bill, its result notice ${v}; using the notice`); return { ...r, rate: v };
  });
  for (const [date, x] of Object.entries(notices)) if (dates.has(date)) for (const t of TENORS) if (x[t] > 0 && !rows.some((r) => r.date === date && r.tenor === t)) out.push({ date, issue: '', tenor: t, rate: x[t] });
  const seen = new Set(); // two issues under one tenor and date: with a notice both now carry its rate
  return out.filter((r) => { const k = `${r.date}|${r.tenor}`; if (!notices[r.date]?.[r.tenor]) return notices[r.date]?.[r.tenor] !== null; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

/** One tenor's long history ({day: rate}) with the corrections: wrong rates replaced, false dates dropped, a missing week filled when its neighbours are there. */
export function correctSeries(o, tenor, fixes) {
  const out = { ...o };
  for (const [d, x] of Object.entries(fixes)) {
    const v = x[tenor]; if (v === undefined) continue;
    if (v === null) delete out[d]; else if (d in out || (day(d, -7) in o && day(d, 7) in o)) out[d] = v;
  }
  return out;
}

/** rows = CBK's table, newest first. Reads the notices of the last weeks that are not in `cached`, and lets them win. */
export async function checkBills(rows, { cached = {}, read = pdfText, warn = () => {}, log = () => {}, today = new Date().toISOString().slice(0, 10) } = {}) {
  const notices = { ...cached }; rows = tidyBills(rows);
  const dates = [...new Set(rows.map((r) => r.date))].filter((d) => !notices[d] && (Date.parse(today) - Date.parse(d)) / 864e5 <= RECENT).slice(0, 3);
  await Promise.all(dates.map(async (d) => {
    const url = noticeUrl(rows, d); if (!url) return;
    try { const n = parseBillNotice(await read(url)); if (n.date !== d) throw new Error(`the notice is for ${n.date}`); notices[d] = n.rates; log(`T-bill notice ${d} read`); }
    catch (e) { log(`T-bill notice ${d}: ${e.message}`); }
  }));
  return { rows: applyNotices(rows, { ...await readBillFixes(), ...notices }, warn), notices };
}
