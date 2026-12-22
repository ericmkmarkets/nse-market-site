// Treasury bond trading on the secondary market, from CBK statistics table 36025 (one row per trade:
// date, ISIN, issue, face value, amount paid, days to maturity, clean price, dirty price, yield).
//
// The site shows one line per bond over the last TRADING_DAYS days CBK has published. The yield is
// weighted by face value: trades are negotiated, so one small retail deal can sit 2 points away
// from the rest, and a plain average or the last deal would follow it.
import { cbkRows, dmy, num } from './cbk.mjs';

export const TRADES_TABLE = 36025;
export const TRADING_DAYS = 10;
const PAGE = 1000; // the endpoint returns at most 1,000 rows a call
const MAX_PAGES = 6;
// date first, then enough other columns to make the order total: with ties, pages overlap and skip rows
const ORDER = [[0, 'desc'], [2, 'asc'], [3, 'asc'], [4, 'asc'], [8, 'asc'], [1, 'asc']];

/** Raw rows -> trades. Rows without a date, issue, amount or believable yield are left out. */
export function parseTrades(data) {
  return data.map((r) => ({ date: dmy(r[0]), isin: String(r[1] ?? '').trim(), issue: String(r[2] ?? '').trim(), face: num(r[3]), days: num(r[5]), price: num(r[6]), ytm: num(r[8]) }))
    .filter((t) => t.date && t.issue && t.face > 0 && t.days > 0 && t.price > 0 && t.ytm > 0 && t.ytm < 40);
}

/** Trades -> {from, to, days, count, valueM, rows: one per bond, shortest first}. */
export function shapeTrades(trades, { days = TRADING_DAYS } = {}) {
  const dates = [...new Set(trades.map((t) => t.date))].sort().slice(-days);
  if (!dates.length) return null;
  const by = new Map();
  for (const t of trades) if (t.date >= dates[0]) { if (!by.has(t.issue)) by.set(t.issue, []); by.get(t.issue).push(t); }
  const to = dates[dates.length - 1];
  const rows = [...by].map(([issue, ts]) => {
    const face = ts.reduce((a, t) => a + t.face, 0); const avg = (k) => ts.reduce((a, t) => a + t.face * t[k], 0) / face;
    const last = ts.reduce((a, t) => (t.date > a.date ? t : a)); const y = ts.map((t) => t.ytm);
    const maturity = new Date(Date.parse(last.date) + last.days * 864e5).toISOString().slice(0, 10);
    return { issue, isin: last.isin, maturity, years: +((Date.parse(maturity) - Date.parse(to)) / (365.25 * 864e5)).toFixed(1), ytm: +avg('ytm').toFixed(3), low: Math.min(...y), high: Math.max(...y), price: +avg('price').toFixed(3), valueM: +(face / 1e6).toFixed(2), trades: ts.length, last: last.date };
  }).sort((a, b) => a.maturity.localeCompare(b.maturity) || a.issue.localeCompare(b.issue));
  return { from: dates[0], to, days: dates.length, count: rows.reduce((a, r) => a + r.trades, 0), valueM: +rows.reduce((a, r) => a + r.valueM, 0).toFixed(1), rows };
}

/** Newest trading days from CBK. Reads pages until one day more than needed has appeared, so the oldest day used is whole. */
export async function buildTrades({ fetchImpl = fetch, log = () => {} } = {}) {
  const all = []; let whole = false;
  for (let p = 0; p < MAX_PAGES && !whole; p++) {
    const raw = await cbkRows(TRADES_TABLE, { fetchImpl, length: PAGE, start: p * PAGE, order: ORDER });
    all.push(...parseTrades(raw));
    whole = raw.length < PAGE || new Set(all.map((t) => t.date)).size > TRADING_DAYS;
  }
  if (!whole) { const oldest = all.map((t) => t.date).sort()[0]; all.splice(0, all.length, ...all.filter((t) => t.date > oldest)); }
  const out = shapeTrades(all);
  if (!out) throw new Error('no trades');
  log(`bond trades: ${out.count} trades in ${out.rows.length} bonds, ${out.from} to ${out.to}`);
  return { fetchedAt: new Date().toISOString(), ...out };
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(JSON.stringify(await buildTrades({ log: (m) => console.log(m) }), null, 1));
