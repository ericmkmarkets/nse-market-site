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
export const readBillSeed = async () => { try { return JSON.parse(await readFile(SEED, 'utf8')); } catch { return {}; } };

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

/** Table rows with the notices' rates on the dates the table has. */
export function applyNotices(rows, notices, warn = () => {}) {
  const dates = new Set(rows.map((r) => r.date));
  const out = rows.map((r) => {
    const v = notices[r.date]?.[r.tenor]; if (!(v > 0) || v === r.rate) return r;
    warn(`T-bills ${r.date}: CBK's table says ${r.rate} for the ${r.tenor}-day bill, its result notice ${v}; using the notice`); return { ...r, rate: v };
  });
  for (const [date, x] of Object.entries(notices)) if (dates.has(date)) for (const t of TENORS) if (x[t] > 0 && !rows.some((r) => r.date === date && r.tenor === t)) out.push({ date, issue: '', tenor: t, rate: x[t] });
  return out.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

/** rows = CBK's table, newest first. Reads the notices of the last weeks that are not in `cached`, and lets them win. */
export async function checkBills(rows, { cached = {}, read = pdfText, warn = () => {}, log = () => {}, today = new Date().toISOString().slice(0, 10) } = {}) {
  const notices = { ...cached };
  const dates = [...new Set(rows.map((r) => r.date))].filter((d) => !notices[d] && (Date.parse(today) - Date.parse(d)) / 864e5 <= RECENT).slice(0, 3);
  await Promise.all(dates.map(async (d) => {
    const url = noticeUrl(rows, d); if (!url) return;
    try { const n = parseBillNotice(await read(url)); if (n.date !== d) throw new Error(`the notice is for ${n.date}`); notices[d] = n.rates; log(`T-bill notice ${d} read`); }
    catch (e) { log(`T-bill notice ${d}: ${e.message}`); }
  }));
  return { rows: applyNotices(rows, notices, warn), notices };
}
