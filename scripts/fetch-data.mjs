#!/usr/bin/env node
// Builds site/data/latest.json from the "Live NSE Data v1" Google Sheet
// (read anonymously through the gviz endpoint) plus free public feeds as
// fallbacks for global indices, commodities and crypto.
//
// Env:
//   SHEET_ID      Google Sheet id (repo secret; never committed)
//   HISTORY_URL   web app address of the price history store (repo secret, optional; see vault.mjs)
//   PAGES_URL     deployed site base URL, used to carry the intraday series forward
//   OUT           output path (default site/data/latest.json)
//
// Node 20+, no dependencies.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { buildNews } from './news.mjs';
import { buildHistory } from './history.mjs';
import { buildAssets, fileOf, idxId } from './assets.mjs';
import { openVault } from './vault.mjs';
import { buildLevels } from './levels.mjs';
import { buildTurnover } from './turnover.mjs';
import { buildUs } from './us.mjs';
import { FIGURES, keepLastGood } from './fundamentals.mjs';
import { updateOfficial, pdfStamp, daysSince, afterClose, applyToEquities, applyToSeries, indexRows, indexHistory } from './pricelist.mjs';
import '../site/assets/js/nse-days.js';
import { buildCbk, correctBills, shapeCbk, CBK_TABLES } from './cbk.mjs';
import { checkBills, readBillSeed } from './bills.mjs';
import { bondList } from './bond-list.mjs';
import { buildTrades } from './bond-trades.mjs';
import { applyCoins, coinGeckoUrl, fillFromHistory, indexCloses, keepNewer } from './gaps.mjs';
import { buildDisclosures } from './disclosures.mjs';
import { reuse } from './recent.mjs';
import { createHash } from 'node:crypto';
import { readStored } from './stored.mjs';
import { aheadList } from './ahead.mjs';
import { buildEvents } from './events.mjs';
import { cleanBreadth, isBreadthPoint } from './breadth.mjs';
import { auctionBondRows, buildAuctions, readSeed, shapeAuctions } from './auctions.mjs';

const SHEET_ID = process.env.SHEET_ID || '';
const PAGES_URL = (process.env.PAGES_URL || '').replace(/\/$/, '');
const OUT = process.env.OUT || 'site/data/latest.json';
const UA = 'Mozilla/5.0 (compatible; nse-market-site/1.0)';
const log = (...a) => console.log('[fetch]', ...a);
const warn = (...a) => console.log('::warning::', ...a);

const sources = JSON.parse(await readFile(new URL('../sources.json', import.meta.url), 'utf8'));

// ---------- helpers ----------
async function getText(url, opts = {}) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), opts.timeout || 25000);
  try {
    const r = await fetch(url, { headers: { 'user-agent': UA, accept: '*/*', ...(opts.headers || {}) }, signal: ctl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}${r.headers.get('location') ? ` -> ${r.headers.get('location')}` : ''} for ${String(url).replace(SHEET_ID, '<sheet>')}`);
    return await r.text();
  } catch (e) {
    // undici hides the real reason (TLS, DNS, reset) in e.cause
    if (e?.cause) e.message = `${e.message}: ${e.cause.code || ''} ${e.cause.message || ''}`.trim();
    throw e;
  } finally { clearTimeout(t); }
}
const getJSON = async (url, opts) => JSON.parse(await getText(url, opts));

// Some Kenyan sites send headers Node's strict parser rejects (nse.co.ke) or bounce
// bots with odd redirects (cbk.go.ke); curl is more lenient, so use it as a fallback.
async function getTextLenient(url, opts = {}) {
  try { return await getText(url, opts); }
  catch (e) {
    const { execFile } = await import('node:child_process');
    const secs = String(Math.ceil((opts.timeout || 25000) / 1000));
    return await new Promise((res, rej) => execFile('curl', ['-sSL', '--fail', '--compressed', '--max-time', secs, '-A', UA, '-c', '/dev/null', url], { maxBuffer: 8e6 }, (err, out) => (err ? rej(new Error(`${e.message}; curl: ${err.message.split('\n')[0]}`)) : res(out))));
  }
}

export function parseNum(x) {
  if (x === null || x === undefined) return null;
  if (typeof x === 'number') return Number.isFinite(x) ? x : null;
  let s = String(x).trim();
  if (!s || /^(n\/?a|-+|—)$/i.test(s)) return null;
  const neg = /▼/.test(s) || /^\(.*\)%?$/.test(s.replace(/^[▲▼]\s*/, '').replace(/ksh\s*/i, '')) || /^-/.test(s.replace(/^[▲▼]\s*/, '').replace(/^ksh\s*/i, ''));
  let mult = 1;
  if (/\d\s*(tn|t)\b/i.test(s)) mult = 1e12; else if (/\d\s*(bn|b)\b/i.test(s)) mult = 1e9; else if (/\d\s*(mn|m)\b/i.test(s)) mult = 1e6;
  const m = s.replace(/,/g, '').match(/\d+(\.\d+)?(e[+-]?\d+)?/i);
  if (!m) return null;
  const v = parseFloat(m[0]) * mult;
  return neg ? -v : v;
}

function gvizDate(v) {
  // "Date(2026,11,11,0,0,0)" -> "2026-12-11" (or with time)
  const m = /^Date\((\d+),(\d+),(\d+)(?:,(\d+),(\d+)(?:,(\d+))?)?\)$/.exec(String(v));
  if (!m) return null;
  const p = (n) => String(n).padStart(2, '0');
  const d = `${m[1]}-${p(+m[2] + 1)}-${p(m[3])}`;
  return m[4] !== undefined && (+m[4] || +m[5]) ? `${d} ${p(m[4])}:${p(m[5])}` : d;
}
const cellText = (c) => {
  if (!c) return '';
  // Real date cells go out as ISO (yyyy-MM-dd), never in the sheet's US display format
  if (typeof c.v === 'string' && c.v.startsWith('Date(')) return gvizDate(c.v) || c.f || '';
  if (c.f !== undefined && c.f !== null) return String(c.f).trim();
  if (c.v === null || c.v === undefined) return '';
  return String(c.v).trim();
};
const cellNum = (c) => (!c ? null : typeof c.v === 'number' ? c.v : parseNum(c.f ?? c.v));
const colLetter = (n) => { let s = ''; n++; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };

// gviz returns a grid; headers=0 keeps every row as data. Columns of mixed
// type lose their minority-type cells, so callers ask for narrow ranges.
async function gviz(sheet, range, tq) {
  const u = new URL(`https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq`);
  u.searchParams.set('tqx', 'out:json');
  u.searchParams.set('sheet', sheet);
  u.searchParams.set('headers', '0');
  if (range) u.searchParams.set('range', range);
  if (tq) u.searchParams.set('tq', tq);
  const txt = await getText(u);
  const json = JSON.parse(txt.slice(txt.indexOf('(') + 1, txt.lastIndexOf(')')));
  if (json.status === 'error') throw new Error(`gviz ${sheet}: ${(json.errors || []).map((e) => e.detailed_message || e.message).join('; ')}`);
  return (json.table.rows || []).map((r) => (r.c || []).map((c) => (c ? { v: c.v, f: c.f } : null)));
}

// gviz silently drops empty rows at the top of a range, which would shift
// row numbers. readColA() counts those rows (one-cell probes) and pads them
// back, so index i in the result is always sheet row i + 1.
async function readColA(sheet, maxRows) {
  let lead = 0;
  for (let i = 1; i <= 12; i++) {
    const g = await gviz(sheet, `A${i}:A${i}`);
    if (cellText(g[0]?.[0])) break;
    lead++;
  }
  const body = (await gviz(sheet, `A${lead + 1}:A${maxRows}`)).map((r) => cellText(r[0]));
  return [...Array(lead).fill(''), ...body];
}

let dashboardFingerprint = null; // gviz may fall back to the first tab for unknown names
async function fingerprint(sheet) {
  const g = await gviz(sheet, 'A1:A6');
  return g.map((r) => cellText(r[0])).join('|');
}
async function tabExists(sheet) {
  try {
    const fp = await fingerprint(sheet);
    if (sheet !== 'Dashboard' && fp === dashboardFingerprint) return false;
    return fp.replace(/\|/g, '').length > 0;
  } catch { return false; }
}

// Locate a table: header row = first row whose col A matches `match`
// (or the first non-empty row). Data runs until the first blank col-A cell.
async function readTable(sheet, { match, maxRows = 1500, lastCol = 'Z' } = {}) {
  let h = -1;
  if (match) {
    // Col A holds text (symbols / names) for these tabs, so one query is safe.
    const colA = await readColA(sheet, Math.min(maxRows, 400));
    h = colA.findIndex((s) => (match instanceof RegExp ? match.test(s) : s === match));
  } else {
    // A text header above numeric data loses its cells in a multi-row query,
    // so probe the first rows one at a time.
    for (let i = 0; i < 6 && h < 0; i++) {
      const row = ((await gviz(sheet, `A${i + 1}:${lastCol}${i + 1}`))[0] || []).map(cellText).filter(Boolean);
      if (row.length >= 2 && row.filter((x) => isNaN(parseFloat(x))).length >= row.length * 0.6) h = i;
    }
  }
  if (h < 0) throw new Error(`header ${match || 'row'} not found in ${sheet}`);
  const hdrRow = (await gviz(sheet, `A${h + 1}:${lastCol}${h + 1}`))[0] || [];
  const headers = hdrRow.map(cellText);
  while (headers.length && !headers[headers.length - 1]) headers.pop();
  // Data starts on a non-empty row, so nothing is trimmed at the top; stop at
  // the first row with an empty first cell.
  const data = await gviz(sheet, `A${h + 2}:${lastCol}${h + 1 + maxRows}`);
  const rows = [];
  for (const r of data) { if (!cellText(r[0])) break; rows.push(headers.map((_, i) => r[i] || null)); }
  return { headers, rows, headerRow: h + 1 };
}

const tableToGeneric = (name, t) => ({
  name,
  headers: t.headers,
  rows: t.rows.map((r) => r.map(cellText)),
});

// Map a sheet table with arbitrary headers onto the quote shape the site uses.
export function normalizeQuotes(headers, rows) {
  const find = (...res) => { for (const re of res) { const i = headers.findIndex((h) => re.test(h.trim())); if (i >= 0) return i; } return -1; };
  const I = {
    name: find(/^name$/i, /^index( name)?$/i, /^instrument$/i, /^market$/i, /^exchange$/i, /^country$/i),
    symbol: find(/^symbol$/i, /^ticker$/i, /^ric$/i, /symbol/i),
    price: find(/^price \(usd\)$/i, /^price$/i, /^last$/i, /^level$/i, /^close$/i, /^last price$/i, /^value$/i),
    pct: find(/^change %( 24h)?$/i, /^chg %$/i, /^% ?chg$/i, /^change %/i, /^1d %$/i, /^day %$/i),
    pct7d: find(/^(7d|1w) %$/i),
    ytd: find(/^ytd %$/i),
    group: find(/^group$/i, /^asset class$/i, /^region$/i, /^country$/i),
    unit: find(/^unit$/i),
    currency: find(/^currency$/i),
    kes: find(/^price \(kes\)$/i),
    mcap: find(/^market cap/i),
    time: find(/^market time/i, /^last updated/i, /^as-?of/i, /^date$/i, /time/i),
    status: find(/^status$/i),
    day: find(/^price date$/i), // the trading day the price belongs to
    spark: find(/^spark/i),
  };
  if (I.name < 0) I.name = I.symbol >= 0 ? I.symbol : 0;
  if (I.group === I.name) I.group = -1;
  const g = (r, k) => (I[k] >= 0 ? r[I[k]] : null);
  return rows.map((r) => {
    const q = {
      name: cellText(g(r, 'name')), symbol: cellText(g(r, 'symbol')), price: cellNum(g(r, 'price')), pct: cellNum(g(r, 'pct')),
      pct7d: cellNum(g(r, 'pct7d')), ytd: cellNum(g(r, 'ytd')), group: cellText(g(r, 'group')), unit: cellText(g(r, 'unit')),
      currency: cellText(g(r, 'currency')), kes: cellNum(g(r, 'kes')), mcap: cellNum(g(r, 'mcap')), time: cellText(g(r, 'time')),
      status: cellText(g(r, 'status')), day: normDate(cellText(g(r, 'day')), 'mdy').slice(0, 10),
    };
    const sp = cellText(g(r, 'spark'));
    if (sp) q.spark = sp.split(/[,;\s]+/).map(Number).filter(Number.isFinite);
    for (const k of Object.keys(q)) if (q[k] === '' || q[k] === null) delete q[k];
    return q;
  }).filter((q) => q.name && (q.price !== undefined || q.pct !== undefined));
}

// ---------- sheet sections ----------
/** The sheet's own fault messages ("LOGIN LOCKED - fix password") are for its owner, not for a public file. */
export const feedText = (t) => (t && /lock|login|password|credential|error|fail|expired/i.test(t) ? 'Paused' : t);

async function sheetStatus() {
  const g = await gviz('Dashboard', 'A1:B12');
  const map = {};
  for (const r of g) { const k = cellText(r[0]); if (k) map[k] = cellText(r[1]); }
  return {
    title: cellText(g[0]?.[0]) || 'NSE LIVE DASHBOARD',
    sheetTime: map['Date / time'] || null,
    dayStatus: map['Day status'] || null,
    reason: map['Reason'] || null,
    session: map['Session phase'] || null,
    lastPull: map['Last live pull'] || null,
    feed: feedText(map['Feed status'] || null),
    lastArchived: map['Last archived day'] || null,
  };
}

async function sheetMacro() {
  const colA = await readColA('Dashboard', 80);
  const h = colA.findIndex((s) => s === 'Indicator');
  if (h < 0) return [];
  let end = h + 1; while (end < colA.length && colA[end]) end++;
  const g = await gviz('Dashboard', `A${h + 2}:C${end}`);
  const rows = g.map((r) => ({ name: cellText(r[0]), value: cellNum(r[1]), text: cellText(r[1]), asOf: cellText(r[2]) }))
    .filter((r) => r.name && r.value !== null);
  const order = numericDateOrder(rows.map((r) => r.asOf));
  for (const r of rows) r.asOf = normDate(r.asOf, order);
  return rows;
}

// "12/08/2026" is ambiguous. Decide per block: if any date has a middle part
// above 12 the block is month-first (US, the sheet's locale); if any first
// part is above 12 it is day-first; otherwise assume the sheet's US locale.
export function numericDateOrder(list) {
  let us = 0, eu = 0;
  for (const s of list) { const m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(String(s || '').trim()); if (!m) continue; if (+m[2] > 12) us++; if (+m[1] > 12) eu++; }
  return eu > us ? 'dmy' : 'mdy';
}
export function normDate(s, order = 'mdy') {
  const str = String(s || '').trim();
  const mm = /^(?:(\d{1,2})\s+)?([A-Za-z]{3})[A-Za-z]*,?\s+(\d{4})$/.exec(str); // "November 2026", "8 Dec 2026"
  const MI = mm ? ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(mm[2].toLowerCase()) : -1;
  if (MI >= 0) return `${mm[3]}-${String(MI + 1).padStart(2, '0')}${mm[1] ? `-${mm[1].padStart(2, '0')}` : ''}`;
  const m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(str);
  if (!m) return str;
  const [mo, d] = order === 'dmy' ? [+m[2], +m[1]] : [+m[1], +m[2]];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return str;
  return `${m[3]}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// ---------- per-table "updated at" times ----------
// Each section carries updatedAt (ISO, UTC): the time its source last wrote the data when the
// source records one (sheet "Last Updated" columns, DigiTrader pull time, API timestamps),
// otherwise the time this script read it. The page shows it in EAT as DD/MM/YYYY; HH:MM:SS.
export function toIso(x) {
  if (x === null || x === undefined || x === '') return null;
  const s = String(x).trim();
  let m = /^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?\s*(?:EAT)?$/i.exec(s); // sheet text, EAT
  if (m) return new Date(`${m[1]}T${m[2].padStart(2, '0')}:${m[3]}:${m[4] || '00'}+03:00`).toISOString();
  m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s); // gviz datetime, US order, EAT
  if (m) return new Date(`${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}T${m[4].padStart(2, '0')}:${m[5]}:${m[6] || '00'}+03:00`).toISOString();
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) { const d = new Date(s); return isNaN(d) ? null : d.toISOString(); }
  return null; // a bare date is a data date, not an update time
}
export const latestIso = (list) => (list || []).map(toIso).filter(Boolean).sort().pop() || null;
const nowIso = () => new Date().toISOString();
// newest value of the table's "Last Updated" / "Updated EAT" column
export function tableUpdated(headers, rows) {
  const i = headers.findIndex((h) => /^(last )?updated\b/i.test(String(h).trim()));
  return i < 0 ? null : latestIso(rows.map((r) => (typeof r[i] === 'string' ? r[i] : cellText(r[i]))));
}

/** DigiTrader gives a rights issue the ticker of its share (Express Kenya, from 23 Dec 2026: XPRS twice, the second one
 *  is what the NSE lists as XPRS-R). A right is worth less than the share it buys, so the row with the higher previous
 *  close is the share; the other is left out. The page does the same with the live feed (mergeLive in app.js). */
export function sharesOnly(rows) {
  const ref = (r) => r.pc ?? r.p ?? 0; const best = new Map();
  for (const r of rows) if (!best.has(r.s) || ref(r) > ref(best.get(r.s))) best.set(r.s, r);
  return rows.filter((r) => best.get(r.s) === r);
}

async function sheetEquities() {
  // Column A is text all the way down (ticker block, then the Live Trades
  // block, also symbols), so one query is safe once leading blanks are padded.
  const colA = await readColA('Raw_Tables', 800);
  const t = colA.findIndex((s) => /^Ticker Prices/i.test(s));
  if (t < 0) throw new Error('Ticker Prices block not found in Raw_Tables');
  const declared = +((colA[t].match(/\((\d+) rows?\)/i) || [])[1] || 0);
  let end = t + 2;
  while (end < colA.length && colA[end] && /^[A-Z0-9.&-]{1,12}$/.test(colA[end]) && !/^(Live Trades|Symbol)/i.test(colA[end]) && (!declared || end < t + 2 + declared)) end++;
  const first = t + 2; // row after the "Symbol" header (0-based index)
  // gviz also drops blank rows inside the block (the one under the title), so the real rows can sit a little lower
  // than counted here: read on past the end and stop at the declared count or the next block.
  const g = await gviz('Raw_Tables', `A${first + 1}:E${end + 12}`);
  const asOf = (colA.find((s) => /RAW TABLES/i.test(s)) || '').match(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})? ?EAT/)?.[0] || null;
  const rows = [];
  for (const r of g) {
    const sym = cellText(r[0]); if (!sym || /^symbol$/i.test(sym) || /^Ticker Prices/i.test(sym)) continue;
    if (/^Live Trades/i.test(sym) || (declared && rows.length >= declared)) break;
    const price = cellNum(r[1]); const chg = cellNum(r[2]); const prev = cellNum(r[3]); let pct = cellNum(r[4]);
    const calc = price !== null && prev ? (price / prev - 1) * 100 : null;
    if (pct === null || (calc !== null && Math.abs(calc - pct) > 0.06)) pct = calc;
    rows.push({ s: sym, p: price, c: chg ?? (price !== null && prev !== null ? +(price - prev).toFixed(4) : null), pc: prev, pct: pct === null ? null : +pct.toFixed(4) });
  }
  if (declared && rows.length !== declared) warn(`equities: ${rows.length} of ${declared} tickers read`);
  const shares = sharesOnly(rows); if (shares.length < rows.length) log(`equities: left out a second row of ${[...new Set(rows.filter((r) => !shares.includes(r)).map((r) => r.s))].join(', ')} (rights issue)`);
  return { asOf, rows: shares };
}

async function sheetSectors() {
  const t = await readTable('Sectors', { match: 'Symbol', lastCol: 'C' });
  const out = {}; for (const r of t.rows) { const s = cellText(r[0]); const sec = cellText(r[1]); if (s && sec) out[s] = sec; }
  return out;
}

async function sheetFundamentals() {
  const t = await readTable('Ref_Fundamentals', { match: 'Symbol', lastCol: 'L' });
  const ix = (re) => t.headers.findIndex((h) => re.test(h));
  const I = { pe: ix(/^P\/E/i), pb: ix(/^P\/B/i), dy: ix(/yield/i), mc: ix(/market cap/i), eps: ix(/^EPS/i), asof: ix(/as-?of/i) };
  const out = {};
  for (const r of t.rows) {
    const s = cellText(r[0]); if (!s) continue;
    out[s] = { pe: cellNum(r[I.pe]), pb: cellNum(r[I.pb]), dy: cellNum(r[I.dy]), mc: cellNum(r[I.mc]), eps: cellNum(r[I.eps]) };
    out._asOf = cellText(r[I.asof]) || out._asOf;
  }
  return out;
}

async function sheetIndices() {
  const t = await readTable('Ref_Indices', { match: /^index\b/i, lastCol: 'F' });
  const ix = (re, d) => { const i = t.headers.findIndex((h) => re.test(h)); return i < 0 ? d : i; };
  const L = ix(/level|last|close$/i, 2), C = ix(/change/i, 3), D = ix(/date|as-?of|time/i, 4), U = ix(/updated/i, -1);
  return t.rows.map((r) => ({ name: cellText(r[0]), ric: cellText(r[1]), level: cellNum(r[L]), pct: cellNum(r[C]), asOf: cellText(r[D]).replace(/ 0:00$/, ''), upd: U >= 0 ? toIso(cellText(r[U])) : null }))
    .filter((r) => r.name && r.level !== null);
}

export async function sheetHistory(keep = 60, io = { gviz, readColA }) {
  const { gviz, readColA } = io;
  const colA = await readColA('Hist_Price', 400);
  const h = colA.findIndex((s) => /closing price/i.test(s));
  if (h < 0) return null;
  const hdr = (await gviz('Hist_Price', `A${h + 1}:ZZZ${h + 1}`))[0] || [];
  const dateCols = [];
  hdr.forEach((c, i) => { if (i >= 3 && cellText(c)) dateCols.push(i); });
  const cols = dateCols.slice(-keep);
  let end = h + 1; while (end < colA.length && colA[end]) end++;
  if (!cols.length || end <= h + 1) return null;
  const firstCol = colLetter(cols[0]); const lastCol = colLetter(cols[cols.length - 1]);
  // Google drops the row of a share with no price in the whole range, so rows are matched by ticker, not by position
  const syms = colA.slice(h + 1, end); let rows;
  try {
    const g = await gviz('Hist_Price', `A${h + 2}:${lastCol}${end}`, `select A,${cols.map((ci) => `\`${colLetter(ci)}\``).join(',')}`);
    rows = new Map(g.map((r) => [cellText(r[0]), r.slice(1)]));
  } catch (e) {
    const g = await gviz('Hist_Price', `${firstCol}${h + 2}:${lastCol}${end}`);
    if (g.length !== syms.length) throw new Error(`Hist_Price: query failed (${e.message}) and the plain read returned ${g.length} of ${syms.length} rows`);
    rows = new Map(syms.map((x, k) => [x, cols.map((ci) => g[k]?.[ci - cols[0]] ?? null)]));
  }
  const series = Object.fromEntries(syms.map((x) => [x, cols.map((_, j) => cellNum(rows.get(x)?.[j] ?? null))]));
  return { dates: cols.map((ci) => cellText(hdr[ci])), series };
}

// ---------- public fallbacks ----------
// Previous close of a Yahoo quote. Yahoo sometimes leaves out the bar of the quote's own day (all of
// Asia on 22 Dec 2026); the last close is then the previous close, not the one before it.
function dayBefore(meta, close, ts) {
  const day = (t) => Math.floor((t + (meta?.gmtoffset || 0)) / 86400); // exchange's own calendar day
  const bars = (close || []).map((v, i) => ({ v, t: ts?.[i] })).filter((b) => b.v !== null && Number.isFinite(b.v));
  const closes = bars.map((b) => b.v); const last = bars[bars.length - 1];
  const noBarToday = !!last?.t && !!meta?.regularMarketTime && day(last.t) < day(meta.regularMarketTime);
  if (noBarToday && Number.isFinite(meta.regularMarketPrice)) closes.push(meta.regularMarketPrice);
  const before = noBarToday ? last : bars[bars.length - 2]; const isoDay = (t) => (t ? new Date(day(t) * 864e5).toISOString().slice(0, 10) : undefined);
  return { closes, day: isoDay(meta?.regularMarketTime), prevDay: isoDay(before?.t), prev: closes.length > 1 ? closes[closes.length - 2] : meta?.previousClose ?? meta?.chartPreviousClose };
}
async function yahooQuote(sym) {
  const j = await getJSON(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=1mo&interval=1d`);
  const r = j?.chart?.result?.[0]; if (!r) throw new Error('no result');
  const m = r.meta; const price = m.regularMarketPrice; const { prev, closes, day, prevDay } = dayBefore(m, r.indicators?.quote?.[0]?.close, r.timestamp);
  return { price, prev, day, prevDay, pct: prev ? (price / prev - 1) * 100 : null, currency: m.currency, time: m.regularMarketTime ? new Date(m.regularMarketTime * 1000).toISOString() : null, spark: closes.slice(-22) };
}
async function yahooList(list) {
  const out = [];
  for (const it of list) {
    try { out.push({ ...it, ...(await yahooQuote(it.symbol)) }); }
    catch (e) { warn(`yahoo ${it.symbol}: ${e.message}`); }
    await new Promise((r) => setTimeout(r, 250));
  }
  return out;
}
async function coingecko(ids) {
  const u = `https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids=${ids.join(',')}&order=market_cap_desc&sparkline=true&price_change_percentage=24h,7d`;
  const j = await getJSON(u);
  return j.map((c) => ({
    name: c.name, symbol: String(c.symbol).toUpperCase(), price: c.current_price, pct: c.price_change_percentage_24h,
    pct7d: c.price_change_percentage_7d_in_currency, mcap: c.market_cap, vol: c.total_volume, time: c.last_updated,
    spark: (c.sparkline_in_7d?.price || []).filter((_, i, a) => i % 6 === 0 || i === a.length - 1), image: c.image,
  }));
}

// ---------- NSE and CBK websites (no laptop needed) ----------
const MON = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
const iso = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
const htmlText = (html) => String(html).replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
  .replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&amp;/g, '&').replace(/&#37;/g, '%').replace(/\s+/g, ' ');

/** nse.co.ke home page "Market Statistics Summary" -> {asOf, rows:[{name, level, chg, pct}]}. Same rules as MktFeeds.gs. */
export function parseNseHome(html) {
  const txt = htmlText(html);
  const d = /Statistics\s+As\s+of\s+(\d{1,2})-([A-Za-z]{3})-(\d{2,4})/i.exec(txt);
  const asOf = d ? iso(d[3].length === 2 ? `20${d[3]}` : d[3], MON[d[2].toUpperCase()], d[1]) : '';
  const rows = [];
  for (const [name, label] of [['NASI', 'NSE ALL SHARE INDEX'], ['NSE 20', 'NSE 20 SHARE INDEX'], ['NSE 25', 'NSE 25 SHARE INDEX'], ['NSE 10', 'NSE 10 SHARE INDEX']]) {
    const m = new RegExp(`${label}\\s+([\\d,]+\\.\\d+)\\s*([-+]?\\s?[\\d,]*\\.\\d+)`, 'i').exec(txt);
    if (!m) continue;
    const level = Number(m[1].replace(/,/g, '')); const chg = Number(m[2].replace(/[,\s]/g, ''));
    if (level > 0 && Number.isFinite(chg)) rows.push({ name, level, chg, pct: level - chg > 0 ? +(chg / (level - chg) * 100).toFixed(4) : null });
  }
  return { asOf, rows: asOf ? rows : [] };
}
async function nseHome() {
  const p = parseNseHome(await getTextLenient('https://www.nse.co.ke/', { timeout: 20000 }));
  if (!p.rows.length) throw new Error('Market Statistics block not found on nse.co.ke');
  return { ...p, fetchedAt: nowIso() };
}
async function sheetNseIndices() {
  const t = await readTable('NSE_Indices', { match: /^Index$/i, lastCol: 'G' });
  const ix = (re) => t.headers.findIndex((x) => re.test(x));
  const L = ix(/^level/i), C = ix(/^change$/i), P = ix(/^change %/i), A = ix(/^as of/i), U = ix(/updated/i);
  return t.rows.map((r) => ({ name: cellText(r[0]), level: cellNum(r[L]), chg: C >= 0 ? cellNum(r[C]) : null, pct: P >= 0 ? cellNum(r[P]) : null, asOf: normDate(cellText(r[A])), upd: U >= 0 ? toIso(cellText(r[U])) : null }))
    .filter((r) => r.name && r.level !== null);
}

// Last resort: index rows kept in Hist_Price (one column per day), so the cards never go blank.
function histIndexRows(hist) {
  if (!hist?.series) return [];
  const out = []; const order = numericDateOrder(hist.dates);
  for (const [k, v] of Object.entries(hist.series)) {
    if (!/^(NASI|NSE\s?(10|20|25))$/i.test(k.trim())) continue;
    let i = v.length - 1; while (i >= 0 && v[i] === null) i--;
    if (i < 0) continue;
    let j = i - 1; while (j >= 0 && v[j] === null) j--;
    const asOf = normDate(hist.dates[i], order);
    out.push({ name: k.trim(), level: v[i], chg: j >= 0 ? +(v[i] - v[j]).toFixed(2) : null, pct: j >= 0 && v[j] ? +((v[i] / v[j] - 1) * 100).toFixed(4) : null, asOf: /^\d{4}-\d{2}-\d{2}/.test(asOf) ? asOf : '', src: 'sheet history' });
  }
  return out;
}

// One row per index, from whichever source has the latest close date.
export function mergeIndices(cands) {
  const key = (n) => { const s = String(n).toUpperCase().replace(/\s+/g, ''); return /ALLSHARE|^NASI/.test(s) ? 'NASI' : s.replace(/SHAREINDEX$/, ''); };
  const best = new Map();
  for (const c of cands) {
    if (!(c.level > 0)) continue;
    const k = key(c.name); const d = String(c.asOf || '').slice(0, 10);
    const cur = best.get(k);
    if (!cur || d > String(cur.asOf || '').slice(0, 10)) best.set(k, { ...c, name: k === 'NASI' ? 'NASI' : c.name, asOf: d || c.asOf });
  }
  const order = ['NASI', 'NSE20', 'NSE25', 'NSE10'];
  return [...best.entries()].sort((a, b) => (order.indexOf(a[0]) + 1 || 99) - (order.indexOf(b[0]) + 1 || 99)).map((e) => e[1]);
}

// ---------- CBK tabs written by apps-script/CbkFeeds.gs ----------
// Each tab: header row 1, first column Date (text yyyy-MM-dd, yyyy-MM or yyyy-Qn), then the
// table's columns in CBK_TABLES order (year/month/quarter folded into Date).
export const CBK_TABS = { tbills: 'CBK_TBills', bonds: 'CBK_Bonds', cbr: 'CBK_CBR', inflation: 'CBK_Inflation', bankRates: 'CBK_BankRates', remittances: 'CBK_Remittances', gdpQuarterly: 'CBK_GDP', trade: 'CBK_Trade' };
export const cbkTabCols = (key) => ['date', ...CBK_TABLES[key].cols.filter((c) => !['date', 'year', 'month', 'quarter'].includes(c))];
async function sheetCbk(auctionRows, bills) {
  const T = {};
  for (const [key, tab] of Object.entries(CBK_TABS)) {
    if (!(await tabExists(tab))) continue;
    const t = await readTable(tab, { lastCol: 'J', maxRows: 600 });
    const cols = cbkTabCols(key);
    T[key] = t.rows.map((r) => Object.fromEntries(cols.map((c, i) => [c, ['date', 'maturity', 'issue', 'isin'].includes(c) ? cellText(r[i]) : cellNum(r[i])])))
      .filter((o) => o.date).sort((a, b) => (a.date < b.date ? 1 : -1));
  }
  if (!Object.keys(T).length) throw new Error('no CBK_* tabs in the sheet yet');
  return shapeCbk(T, { auctionRows, notices: await correctBills(T, bills) });
}
async function sheetCbkFx() {
  const t = await readTable('CBK_FX', { lastCol: 'F' });
  const rows = t.rows.map((r) => ({ date: cellText(r[0]), code: cellText(r[1]), name: cellText(r[2]), rate: cellNum(r[3]), prev: cellNum(r[4]), pct: cellNum(r[5]) })).filter((r) => r.name && r.rate !== null);
  return rows.length ? { asOf: rows.map((r) => r.date).sort().pop(), updatedAt: nowIso(), rows } : null;
}
// Dashboard FX rows (USD/KES ...) get the day's change from the CBK_FX list when it has them.
function withFxChange(rows, fx) {
  if (!fx?.rows?.length) return rows;
  const code = (n) => (/USD/.test(n) ? 'USD' : /GBP/.test(n) ? 'GBP' : /EUR/.test(n) ? 'EUR' : /JPY/.test(n) ? 'JPY' : /UGX/.test(n) ? 'UGX' : /TZS/.test(n) ? 'TZS' : /RWF/.test(n) ? 'RWF' : /ZAR/.test(n) ? 'ZAR' : '');
  return rows.map((r) => { if (/%/.test(r.name)) return r; const f = fx.rows.find((x) => x.code === code(r.name)); return f && isFinite(f.pct) && f.pct !== null ? { ...r, pct: f.pct } : r; });
}

// ---------- world markets (map panels) ----------
// Yahoo's spark endpoint returns many symbols per request; the chart endpoint is the fallback.
export function parseSpark(j) {
  const out = {};
  const put = (sym, meta, closes, ts) => {
    const { prev, closes: c, day, prevDay } = dayBefore(meta, closes, ts);
    const price = meta?.regularMarketPrice ?? c[c.length - 1];
    if (!Number.isFinite(price)) return;
    out[sym] = { price, prev, day, prevDay, pct: prev ? +((price / prev - 1) * 100).toFixed(4) : null, currency: meta?.currency, time: (meta?.regularMarketTime || ts?.[ts.length - 1]) ? new Date((meta?.regularMarketTime || ts[ts.length - 1]) * 1000).toISOString() : null, spark: c.slice(-22) };
  };
  if (j?.spark?.result) for (const r of j.spark.result) { const x = r.response?.[0]; if (x) put(r.symbol, x.meta, x.indicators?.quote?.[0]?.close, x.timestamp); }
  else if (j && typeof j === 'object') for (const [sym, x] of Object.entries(j)) if (x && Array.isArray(x.close)) put(sym, { regularMarketPrice: x.close[x.close.length - 1], chartPreviousClose: x.chartPreviousClose, previousClose: x.previousClose }, x.close, x.timestamp);
  return out;
}
async function yahooMany(symbols) {
  const got = {};
  for (let i = 0; i < symbols.length; i += 15) {
    const chunk = symbols.slice(i, i + 15);
    try {
      const j = await getJSON(`https://query1.finance.yahoo.com/v7/finance/spark?symbols=${chunk.map(encodeURIComponent).join(',')}&range=1mo&interval=1d`);
      Object.assign(got, parseSpark(j));
    } catch (e) { warn(`yahoo spark: ${e.message}`); }
    await new Promise((r) => setTimeout(r, 300));
  }
  const missing = symbols.filter((s) => !got[s]);
  for (const sym of missing) {
    try { got[sym] = await yahooQuote(sym); } catch (e) { warn(`yahoo ${sym}: ${e.message}`); }
    await new Promise((r) => setTimeout(r, 250));
  }
  return got;
}
/** Yahoo can also leave out the bar of the session before (Asia, night of 22 Dec 2026: the map compared two
 *  sessions again). The sheet's quote of the same day knows the previous close; so does our own last build. */
export function fixPrev(q, row, before) {
  let prev = null; let prevDay = q.prevDay;
  if (row && q.day && row.day === q.day && row.price > 0 && Number.isFinite(row.pct) && row.pct > -100) prev = row.price / (1 + row.pct / 100);
  else {
    const known = !before?.day || !q.day || before.day > q.day ? null : before.day < q.day ? { day: before.day, close: before.price } : { day: before.prevDay, close: before.prev };
    if (known?.day && known.close > 0 && known.day > (q.prevDay || '')) { prev = known.close; prevDay = known.day; }
  }
  if (!prev || (q.prev && Math.abs(prev / q.prev - 1) < 2e-4)) return q; // the same close, only rounded
  return { ...q, prev: +prev.toFixed(4), prevDay, pct: +((q.price / prev - 1) * 100).toFixed(4), spark: [...(q.spark || []).slice(0, -1), +prev.toFixed(4), q.price].slice(-22) };
}
async function worldMarkets(cfg, rows = [], old = null) {
  const syms = [...new Set(cfg.countries.flatMap((c) => [...(c.indices || []), ...(c.stocks || [])].map((x) => x.symbol)))];
  const q = await yahooMany(syms);
  if (!Object.keys(q).length) throw new Error('no world quotes');
  const row = new Map(rows.filter((r) => r.symbol).map((r) => [r.symbol, r]));
  const was = new Map((old?.countries || []).flatMap((c) => [...(c.indices || []), ...(c.stocks || [])]).map((x) => [x.symbol, x]));
  for (const k of Object.keys(q)) q[k] = fixPrev(q[k], row.get(k), was.get(k));
  const pick = (list) => (list || []).map((x) => (q[x.symbol] ? { ...x, ...q[x.symbol] } : { ...x, missing: true }));
  const at = nowIso();
  return { fetchedAt: at, updatedAt: at, source: 'Yahoo Finance (delayed)', countries: cfg.countries.filter((c) => !c.local).map((c) => ({ ...c, indices: pick(c.indices), stocks: pick(c.stocks) })).concat(cfg.countries.filter((c) => c.local)) };
}

// ---------- intraday carry-forward ----------
let prevSnapshot; // read once per build
function previousSnapshot() {
  const read = () => getJSON(`${PAGES_URL}/data/latest.json?ts=${Date.now()}`, { timeout: 15000 });
  prevSnapshot ??= PAGES_URL ? read().catch(read).catch(() => null) : Promise.resolve(null); // second try: kept figures live only in this file
  return prevSnapshot;
}

/** The session to keep when a new day starts: the one just carried, or the one before it if that day had no trading. */
export const lastSession = (x) => (x?.points?.length > 1 ? { day: x.day, points: x.points } : x?.last || null);

function eatDay(d = new Date()) { return new Date(d.getTime() + 3 * 3600e3).toISOString().slice(0, 10); }

// Sectors for counters the sheet's Sectors tab does not list yet (as printed on the NSE price list)
const SECTOR_FALLBACK = { QMRT: 'Commercial & Services', DNTE: 'Global Depository Receipts', WSAB: 'Exchange Traded Funds', TRFC: 'Real Estate Investment Trusts', LAPR: 'Real Estate Investment Trusts', ALP: 'Real Estate Investment Trusts' };

// ---------- official closes ----------
async function officialCloses(eq, hist, status, store) {
  const order = numericDateOrder(hist?.dates || []);
  const days = (hist?.dates || []).map((d) => normDate(d, order).slice(0, 10)).filter((d) => d >= '2026-12-10'); // earlier days come from Refinitiv, which already holds the VWAP
  const feedDay = String(eq?.asOf || '').slice(0, 10);
  if (feedDay && !days.includes(feedDay) && (feedDay < eatDay() || afterClose(Date.now()))) days.push(feedDay);
  const lastKnown = [...days].sort().pop(); // the sheet can fall behind: a login lock stops both its feed and its archive
  days.push(...daysSince(lastKnown > feedDay ? lastKnown : feedDay, Date.now(), globalThis.MPDays.holiday).filter((d) => !days.includes(d)));
  const feed = eq ? { day: feedDay, regular: /Regular Trading/i.test(status?.session || '') && String(status?.lastPull || '').startsWith(feedDay), rows: eq.rows } : null;
  const rec = await updateOfficial({ store, days: [...new Set(days)], feed, max: 4, log, warn, ...(process.env.PRICELIST === 'off' ? { getPdf: async () => null } : { stat: pdfStamp }) });
  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(join(dirname(OUT), 'official.json'), JSON.stringify(rec));
  return rec;
}

// ---------- main ----------
async function main() {
  let disclosures = null; // the dividends and documents, for the study of shares around them
  const out = { generatedAt: new Date().toISOString(), schema: 1, sections: {}, errors: [] };
  const step = async (name, fn) => {
    try { const v = await fn(); log(`ok ${name}`); return v; }
    catch (e) { warn(`${name}: ${e.message}`); out.errors.push({ section: name, message: e.message }); return null; }
  };

  // read first: without its own record of official closes the build stops, and the live site stays as it is
  const store = PAGES_URL && SHEET_ID ? await readStored({ get: () => getJSON(`${PAGES_URL}/data/official.json?ts=${Date.now()}`, { timeout: 15000 }), siteUp: async () => !!(await previousSnapshot()) }) : null;
  const vault = process.env.HISTORY_URL ? await step('history store', () => openVault({ url: process.env.HISTORY_URL, getJSON, hide: sources.hideHistoryFrom, log })) : null;
  if (SHEET_ID) {
    dashboardFingerprint = await step('fingerprint', () => fingerprint('Dashboard'));
    out.status = await step('status', sheetStatus);
    const eq = await step('equities', sheetEquities);
    const sectors = (await step('sectors', sheetSectors)) || {};
    for (const [s, x] of Object.entries(SECTOR_FALLBACK)) if (!sectors[s] || /^(unclassified|other)$/i.test(sectors[s])) sectors[s] = x;
    const { _asOf: fundAsOf, ...fresh } = (await step('fundamentals', sheetFundamentals)) || {};
    const fund = keepLastGood(fresh, fundAsOf || null, (await previousSnapshot())?.sections?.equities);
    if (fund.kept.length) warn(`fundamentals: no new ${fund.kept.join(', ')}, kept those of ${fund.asOf}`);
    const hist = await step('history', () => sheetHistory(60));
    // Official closes (VWAP) from the NSE daily price list, see pricelist.mjs. The feed only knows the last trade.
    const official = await step('official closes', () => officialCloses(eq, hist, out.status, store));
    applyToSeries(hist, official);
    out.historyIndex = await step('history files', () => buildHistory({ gviz, readColA, cellText, cellNum, colLetter, getJSON, sectors, outDir: join(dirname(OUT), 'history'), pagesUrl: PAGES_URL, log, official, vault }))
      .then((x) => (x ? { first: x.first, last: x.last, symbols: x.symbols.length } : null));
    await step('index history', async () => { for (const [s, f] of Object.entries(indexHistory(official))) await writeFile(join(dirname(OUT), 'history', `${s}.json`), JSON.stringify(f)); });
    if (out.historyIndex) await step('stock levels', () => buildLevels(join(dirname(OUT), 'history')));
    const trade = !out.historyIndex ? null : await step('market turnover', () => buildTurnover(join(dirname(OUT), 'history'), official, { warn }));
    if (eq) {
      for (const r of eq.rows) {
        r.sec = sectors[r.s] || 'Unclassified';
        const f = fund.rows[r.s]; for (const k of FIGURES) r[k] = f?.[k] ?? null;
        if (trade?.typical?.[r.s] !== undefined) r.tv = trade.typical[r.s]; // KES traded on a normal day
        const h = hist?.series?.[r.s]; if (h && h.some((x) => x !== null)) r.h = h;
      }
      out.sections.equities = { asOf: eq.asOf || out.status?.lastPull || null, updatedAt: toIso(eq.asOf) || toIso(out.status?.lastPull) || nowIso(), source: 'AIB DigiTrader via Google Sheet', fundamentalsAsOf: fund.asOf, fundamentalsDates: fund.dates, histDates: hist?.dates || [], rows: eq.rows };
      applyToEquities(out.sections.equities, official);
    }
    const offDay = Object.keys(official?.days || {}).filter((d) => official.days[d].mcapBn).sort().pop();
    if (offDay) { const { mcapBn, mcapBnPrev, turnover, turnoverPrev, shares, sharesPrev, deals, dealsPrev, readAt } = official.days[offDay]; out.sections.market = { asOf: offDay, updatedAt: readAt, source: 'NSE daily price list', mcapBn, mcapBnPrev, turnover, turnoverPrev, shares, sharesPrev, deals, dealsPrev, usual: trade?.usual?.(offDay) ?? null }; }
    // Index levels: newest of Refinitiv (Ref_Indices), the sheet's NSE_Indices tab and nse.co.ke itself
    const ref = (await step('indices (Refinitiv tab)', sheetIndices)) || [];
    const nseTab = (await tabExists('NSE_Indices')) ? ((await step('indices (NSE_Indices tab)', sheetNseIndices)) || []) : [];
    const web = await step('indices (nse.co.ke)', nseHome);
    log(`index sources: Refinitiv ${ref.length}, NSE_Indices tab ${nseTab.length}, nse.co.ke ${web?.rows?.length ?? 'failed'}`);
    out.indexSources = { refinitiv: ref.length, nseTab: nseTab.length, web: web?.rows?.length ?? null };
    const offIdx = indexRows(official);
    const idx = mergeIndices([
      ...offIdx.map(({ levels, ...r }) => r),
      ...ref.map((r) => ({ ...r, src: 'Refinitiv' })),
      ...nseTab.map((r) => ({ ...r, src: 'nse.co.ke' })),
      ...(web?.rows || []).map((r) => ({ ...r, asOf: web.asOf, src: 'nse.co.ke', upd: web.fetchedAt })),
      ...histIndexRows(hist),
    ]);
    if (idx.length) {
      if (hist) for (const r of idx) { const key = Object.keys(hist.series).find((k) => k.replace(/\s/g, '').toUpperCase() === r.name.replace(/\s/g, '').toUpperCase()); if (key) r.h = hist.series[key]; }
      for (const r of idx) { const l = offIdx.find((x) => x.name.replace(/\s/g, '') === r.name.replace(/\s/g, ''))?.levels; if (!r.h && l?.filter((x) => x).length > 1) r.h = l; }
      const srcs = [...new Set(idx.map((r) => r.src))].join(' + ');
      out.sections.indices = { asOf: idx.map((r) => r.asOf).sort().pop() || null, updatedAt: latestIso(idx.map((r) => r.upd)) || nowIso(), source: `${srcs} (end of day)`, rows: idx };
    }
    const macro = await step('macro', sheetMacro);
    const macroReadAt = nowIso();
    // Bond auctions from CBK's prospectus and result notices. Parsed notices are kept in
    // data/bond-docs.json between builds, so only new PDFs are downloaded.
    const seed = await readSeed();
    const madeBy = `${process.env.GITHUB_SHA || ''}`; // new code asks again
    const published = async (f) => { try { return PAGES_URL ? await getJSON(`${PAGES_URL}/data/${f}.json?ts=${Date.now()}`, { timeout: 15000 }) : null; } catch { return null; } };
    const auc = await step('bond auctions (CBK notices)', async () => {
      const last = await published('bond-docs'); const kept = last?.docs || [];
      if (kept.length && reuse(last, { hours: 1, sig: madeBy })) { log('bond auctions: asked less than an hour ago'); return { ...last, complete: true, auctions: shapeAuctions(kept) }; }
      return buildAuctions({ cached: [...seed, ...kept], log, warn });
    }) || { docs: seed, auctions: shapeAuctions(seed), complete: false };
    await mkdir(dirname(OUT), { recursive: true });
    await writeFile(join(dirname(OUT), 'bond-docs.json'), JSON.stringify({ ...(auc.complete ? { fetchedAt: auc.fetchedAt, sig: madeBy } : {}), docs: auc.docs }));
    const auctionRows = auctionBondRows(auc.auctions);
    // Corporate calendar and company documents (NSE, CMA): two files the page loads when those sections open
    const disc = await step('company disclosures (NSE)', async () => {
      const old = async (f) => { try { return PAGES_URL ? await getJSON(`${PAGES_URL}/data/${f}.json?ts=${Date.now()}`, { timeout: 15000 }) : null; } catch { return null; } };
      const [actions, documents] = await Promise.all([old('company-actions'), old('documents')]);
      return buildDisclosures({ old: { actions, documents }, offline: !PAGES_URL, lists: official?.days, log: warn });
    });
    if (disc) {
      disclosures = { actions: disc.actions.rows, documents: disc.documents.rows };
      await writeFile(join(dirname(OUT), 'company-actions.json'), JSON.stringify(disc.actions)); await writeFile(join(dirname(OUT), 'documents.json'), JSON.stringify(disc.documents));
      // the next weeks alone go into the main file, for the home page
      const from = nowIso().slice(0, 10), to = new Date(Date.now() + 21 * 864e5).toISOString().slice(0, 10); const near = (d) => d >= from && d <= to;
      out.soon = { actions: disc.actions.rows.filter((x) => near(x.books) || near(x.pay)).map(({ s, k, type, amt, cur, books, pay }) => ({ s, k, type, amt, cur, books, pay })), results: (disc.actions.expected?.rows || []).filter((x) => near(x.d)).map(({ s, k, d }) => ({ s, k, d })) };
      out.disclosures = { actions: disc.actions.rows.length, documents: disc.documents.rows.length, checkedAt: disc.actions.checkedAt };
    }
    // CBK: the public statistics API answers runners (the HTML pages do not, see cbk.mjs);
    // the sheet's CBK_* tabs (apps-script/CbkFeeds.gs) are the fallback and the only FX list.
    const known = { ...((await previousSnapshot())?.sections?.fixedIncome?.tbills?.notices || {}), ...(await readBillSeed()) };
    const bills = (rows) => checkBills(rows, { cached: known, log, warn: log });
    const cbkSig = createHash('sha256').update(JSON.stringify([madeBy, eatDay(), auctionRows])).digest('hex').slice(0, 16);
    let cbk = await step('cbk (statistics API)', async () => {
      const last = await published('cbk'); if (last?.tbills && last.indicators?.length && reuse(last, { hours: 3, sig: cbkSig })) { log('cbk: asked less than three hours ago'); return last; }
      const r = await buildCbk({ log, auctionRows, checkBills: bills });
      if (!r.tables) throw new Error(r.errors.join('; ') || 'no tables');
      if (r.errors.length) warn(`cbk partial: ${r.errors.join('; ')}`);
      return r;
    });
    if (!cbk?.tbills || !cbk?.indicators?.length) {
      const tabs = await step('cbk (sheet CBK_* tabs)', () => sheetCbk(auctionRows, bills));
      if (tabs?.tbills || tabs?.indicators?.length) cbk = { ...tabs, viaSheet: true, fetchedAt: nowIso() };
    }
    if (cbk && !cbk.viaSheet) await writeFile(join(dirname(OUT), 'cbk.json'), JSON.stringify({ ...cbk, sig: cbkSig }));
    const cbkFx = (await tabExists('CBK_FX')) ? await step('cbk fx (CBK_FX tab)', sheetCbkFx) : null;
    out.cbkSources = { api: cbk && !cbk.viaSheet ? (cbk.indicators?.length || 0) : null, sheet: cbk?.viaSheet ? (cbk.indicators?.length || 0) : null, fx: cbkFx?.rows?.length ?? null };
    if (macro || cbk) {
      const parts = { indicatorsUpdatedAt: cbk?.indicators?.length ? cbk.fetchedAt || nowIso() : null, rowsUpdatedAt: macro?.length ? macroReadAt : null };
      out.sections.macro = {
        asOf: out.status?.sheetTime || null,
        updatedAt: latestIso([parts.indicatorsUpdatedAt, parts.rowsUpdatedAt, cbkFx?.updatedAt]) || nowIso(), ...parts,
        source: cbk ? `Central Bank of Kenya (${cbk.viaSheet ? 'via Google Sheet' : 'statistics API + Google Sheet'})` : 'Central Bank of Kenya via Google Sheet',
        rows: withFxChange(macro || [], cbkFx), indicators: cbk?.indicators || [], ...(cbkFx?.rows?.length ? { cbkFx } : {}),
      };
    }
    // Secondary-market bond trades: CBK adds a day at a time, so a copy under 3 hours old is reused,
    // and an older one is kept if CBK does not answer.
    const oldTrades = (await previousSnapshot())?.sections?.fixedIncome?.trades || null;
    const trades = oldTrades && Date.now() - Date.parse(oldTrades.fetchedAt) < 3 * 3600e3 ? oldTrades
      : (await step('bond trades (CBK)', () => buildTrades({ log }))) || oldTrades;
    if (cbk?.tbills || cbk?.bonds) out.sections.fixedIncome = { asOf: cbk.tbills?.latest?.[0]?.date || cbk.bonds?.latestAuction || null, updatedAt: cbk.fetchedAt || nowIso(), source: `Central Bank of Kenya${cbk.viaSheet ? ' via Google Sheet' : ''}`, tbills: cbk.tbills, bonds: cbk.bonds, auctions: auc.auctions, auctionsUpdatedAt: auc.complete ? auc.fetchedAt : null, ...(trades ? { trades } : {}), list: bondList({ auctions: auc.auctions, trades: trades?.rows, recent: cbk.bonds?.recent }) };

    // optional tabs (global / commodities / crypto) written by other jobs
    for (const [section, names] of Object.entries(sources.sheetTabs)) {
      const tables = [];
      for (const name of names) {
        if (!(await tabExists(name))) continue;
        const t = await step(`tab ${name}`, () => readTable(name, {}));
        if (t && t.rows.length) tables.push({ ...tableToGeneric(name, t), quotes: normalizeQuotes(t.headers, t.rows) });
      }
      const main = tables.find((t) => t.quotes.length);
      if (main) {
        const si = main.headers.findIndex((h) => /^source$/i.test(h));
        const srcs = si >= 0 ? [...new Set(main.rows.map((r) => r[si]).filter(Boolean))].slice(0, 3).join(', ') : '';
        out.sections[section] = { source: srcs ? `${srcs} via Google Sheet` : 'Google Sheet', updatedAt: tableUpdated(main.headers, main.rows) || nowIso(), quotes: main.quotes, tables };
      }
    }
  } else {
    warn('SHEET_ID not set: skipping Google Sheet sections');
    out.errors.push({ section: 'sheet', message: 'SHEET_ID secret is not set' });
  }

  // public fallbacks for sections the sheet does not have yet
  if (!out.sections.global) {
    const q = await step('global (Yahoo)', () => yahooList(sources.fallback.global));
    if (q?.length) out.sections.global = { source: 'Yahoo Finance (delayed)', updatedAt: nowIso(), quotes: q };
  }
  if (!out.sections.commodities) {
    const q = await step('commodities (Yahoo)', () => yahooList(sources.fallback.commodities));
    if (q?.length) out.sections.commodities = { source: 'Yahoo Finance futures (delayed)', updatedAt: nowIso(), quotes: q };
  }
  if (!out.sections.crypto) {
    const q = await step('crypto (CoinGecko)', () => coingecko(sources.fallback.crypto));
    if (q?.length) out.sections.crypto = { source: 'CoinGecko', updatedAt: latestIso(q.map((x) => x.time)) || nowIso(), quotes: q };
  }
  if (!out.sections.fx) {
    const q = await step('fx (Yahoo)', () => yahooList(sources.fallback.fx));
    if (q?.length) out.sections.fx = { source: 'Yahoo Finance (delayed)', updatedAt: nowIso(), quotes: q };
  }

  const prev = await previousSnapshot();

  // world markets for the map (refreshed every 15 min, carried forward in between)
  const pw = prev?.sections?.world;
  if (pw?.fetchedAt && Date.now() - Date.parse(pw.fetchedAt) < 14 * 60e3 && !process.env.FORCE_WORLD) out.sections.world = { ...pw, updatedAt: pw.fetchedAt };
  else {
    const w = await step('world markets (Yahoo)', () => worldMarkets(sources.world, out.sections.global?.quotes, pw));
    if (w) out.sections.world = w;
  }

  // intraday breadth series for today (EAT), carried forward between runs
  const eqRows = out.sections.equities?.rows || [];
  const today = eatDay();
  // and the last finished session, which the site shows until the new day has a line of its own
  const kept = cleanBreadth(prev?.intraday);
  const intraday = kept?.day === today ? kept : { day: today, points: [], last: lastSession(kept) };
  if (eqRows.length && isBreadthPoint({ t: out.status?.lastPull }, today) && /OPEN/i.test(out.status?.dayStatus || '')) {
    const v = eqRows.map((r) => r.pct).filter((x) => x !== null);
    const pt = { t: out.status.lastPull, ew: +(v.reduce((a, b) => a + b, 0) / (v.length || 1)).toFixed(3), adv: v.filter((x) => x > 0).length, dec: v.filter((x) => x < 0).length, unch: v.filter((x) => x === 0).length };
    const last = intraday.points[intraday.points.length - 1];
    if (!last || last.t !== pt.t) intraday.points.push(pt);
    intraday.points = intraday.points.slice(-200);
  }
  out.intraday = intraday;

  // keep last good copy of any section that failed this run
  if (prev?.sections) for (const k of Object.keys(prev.sections)) {
    if (!out.sections[k]) { out.sections[k] = { ...prev.sections[k], stale: true }; log(`carried forward stale ${k}`); }
  }
  if (!out.status && prev?.status) out.status = { ...prev.status, stale: true };

  // coins and indices the sheet could not refresh (gaps.mjs)
  const cry = out.sections.crypto;
  if (cry?.tables && !cry.stale) {
    // a refusal is not an error of the site: the sheet's rows and the last build stand in
    const coins = await getJSON(coinGeckoUrl).catch((e) => { warn(`CoinGecko: ${e.message}`); return null; });
    const n = coins?.length ? applyCoins(cry, coins) : keepNewer(cry, prev?.sections?.crypto);
    if (n) {
      const t = cry.tables[0]; const si = t.headers.indexOf('Source'); const srcs = [...new Set(t.rows.map((r) => r[si]).filter(Boolean))];
      cry.source = srcs.join() === 'CoinGecko' ? 'CoinGecko' : `${srcs.join(', ')} via Google Sheet`; cry.updatedAt = tableUpdated(t.headers, t.rows) || cry.updatedAt;
    }
    log(`crypto: ${n} of ${cry.quotes.length} coins ${coins?.length ? 'from CoinGecko' : 'kept from the last build'}`);
  }
  const closes = out.sections.global?.stale ? {} : await indexCloses(out.sections.global, { getJSON, warn });

  // daily history for everything that is not an NSE stock (overview popup): data/assets/*.json
  const assets = await step('asset history', () => buildAssets(out.sections, { sheet: !!SHEET_ID, gviz, tabExists, readColA, cellText, cellNum, colLetter, getJSON, outDir: join(dirname(OUT), 'assets'), pagesUrl: PAGES_URL, log, warn, vault, closes }));
  if (assets) {
    const has = new Set(assets.items.map((x) => x.id));
    const n = await step('missing changes', () => fillFromHistory(out.sections, async (id) => (has.has(id) ? JSON.parse(await readFile(join(dirname(OUT), 'assets', fileOf(id)), 'utf8')) : null)));
    if (n) log(`missing changes: ${n.closes} indices brought up to date, ${n.filled} cards filled`);
  }
  // shares around their results and dividends, against the NASI (Risk section)
  if (out.historyIndex && disclosures) await step('shares around results', async () => log(`events: ${await buildEvents({ dir: join(dirname(OUT), 'history'), index: JSON.parse(await readFile(join(dirname(OUT), 'assets', fileOf('index:NASI')), 'utf8')), ...disclosures })}`));
  // the small chart on each NSE index card: the last 60 closes, not only the days since the price lists were first read
  if (assets) for (const r of out.sections.indices?.rows || []) { try { const f = JSON.parse(await readFile(join(dirname(OUT), 'assets', fileOf(idxId(r.name))), 'utf8')); if (f.c.length > (r.h?.length || 0)) r.h = f.c.slice(-60); } catch {} }
  out.assetsIndex = assets ? { updatedAt: assets.updatedAt, series: assets.items.length, misses: assets.misses.length, ...(assets.vaultAt ? { storeUpdatedAt: assets.vaultAt } : {}) } : null;

  await mkdir(dirname(OUT), { recursive: true });
  try { log(`us shares: ${await buildUs(join(dirname(OUT), 'us.json'), { getJSON, pages: PAGES_URL, warn })}`); } catch (e) { warn(`US shares: ${e.message}`); } // only the portfolio uses them
  try { out.ahead = aheadList(out, eatDay()); } catch (e) { warn(`dates ahead: ${e.message}`); } // read by the PDF report
  await writeFile(OUT, JSON.stringify(out));

  // news.json: rebuilt when the last list is 5 h old (or NEWS_FORCE=1), else carried forward
  const newsOut = join(dirname(OUT), 'news.json');
  let prevNews = null;
  if (PAGES_URL) { try { prevNews = await getJSON(`${PAGES_URL}/data/news.json?ts=${Date.now()}`, { timeout: 15000 }); } catch {} }
  let news = prevNews;
  const ageH = prevNews?.fetchedAt ? (Date.now() - Date.parse(prevNews.fetchedAt)) / 3600e3 : Infinity;
  if (ageH >= 5 || process.env.NEWS_FORCE === '1' || (prevNews?.items?.length || 0) < 10) {
    const fresh = await step('news', () => buildNews());
    if (fresh?.items?.length >= Math.min(10, prevNews?.items?.length || 0)) news = fresh;
    else if (prevNews) news = { ...prevNews, note: 'Feeds unavailable on the last try; showing the previous list' };
  }
  if (news) await writeFile(newsOut, JSON.stringify(news));

  // config.js: the Apps Script live feed URL (repo secret FEED_URL), read by the page
  const feedUrl = /^https:\/\/script\.google(usercontent)?\.com\//.test(process.env.FEED_URL || '') ? process.env.FEED_URL : '';
  // Portfolio sign-in: Supabase project URL + public anon/publishable key (safe to publish; Row Level Security protects the data)
  const sb = supabaseConfig(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY);
  const supabaseUrl = sb.url; const supabaseKey = sb.key;
  if (sb.problem && !process.env.CONFIG_OUT) console.log(`::warning title=Portfolio accounts off::${sb.problem}`);
  await writeFile(process.env.CONFIG_OUT || 'site/config.js', `window.MP_CONFIG = ${JSON.stringify({ feedUrl, supabaseUrl, supabaseKey })};\n`);
  const summary = Object.entries(out.sections).map(([k, v]) => `${k}=${v.rows?.length ?? v.quotes?.length ?? v.tbills?.latest?.length ?? v.countries?.length ?? v.tables?.length ?? 0}${v.stale ? '(stale)' : ''}`).join(' ');
  console.log(`::notice title=Data snapshot::${summary} | news=${news?.items?.length ?? 0} (${news?.fetchedAt || 'none'}) | idx src ref=${out.indexSources?.refinitiv ?? '-'} tab=${out.indexSources?.nseTab ?? '-'} web=${out.indexSources?.web ?? 'x'} | assets=${out.assetsIndex ? `${out.assetsIndex.series} (${out.assetsIndex.misses} missing)` : 'x'} | cbk api=${out.cbkSources?.api ?? 'x'} sheet=${out.cbkSources?.sheet ?? '-'} fx=${out.cbkSources?.fx ?? '-'} | auctions=${out.sections.fixedIncome?.auctions?.length ?? 'x'} (${out.sections.fixedIncome?.auctions?.filter((a) => a.status === 'open').length ?? 0} open) | disclosures=${out.disclosures ? `${out.disclosures.actions}+${out.disclosures.documents}` : 'x'} | bond trades=${out.sections.fixedIncome?.trades?.count ?? 0} | live feed ${feedUrl ? 'on' : 'off'} | accounts ${supabaseUrl && supabaseKey ? 'on' : `off (${sb.short})`} | errors=${out.errors.length}`);
}

export { main };
if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error(e); process.exit(1); });
}

// Reads the Supabase settings leniently (quotes, spaces, a pasted /rest/v1 path) and says exactly what is wrong.
// Never accepts a secret/service_role key: that one bypasses Row Level Security and must not reach a public page.
export function supabaseConfig(rawUrl, rawKey) {
  const clean = (v) => String(v ?? '').trim().replace(/^['"]+|['"]+$/g, '').trim();
  const u = clean(rawUrl); const k = clean(rawKey).replace(/\s+/g, '');
  const m = /^(?:https?:\/\/)?([a-z0-9-]+)\.supabase\.co(?:[/?#].*)?$/i.exec(u) || /supabase\.com\/dashboard\/project\/([a-z0-9]+)/i.exec(u); // also a pasted dashboard link
  let role = '';
  if (/^eyJ/.test(k)) { try { role = JSON.parse(Buffer.from(k.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8')).role || ''; } catch { role = '?'; } }
  const keyOk = /^sb_publishable_[\w-]+$/.test(k) || (/^eyJ[\w-]+\.[\w-]+\.[\w-]+$/.test(k) && role === 'anon');
  const problems = [];
  if (!u) problems.push('SUPABASE_URL is empty (add it under Settings > Secrets and variables > Actions, Variables or Repository secrets, not an environment)');
  else if (!m) problems.push(`SUPABASE_URL is not a Supabase project URL (expected https://<project-ref>.supabase.co; got something starting "${u.slice(0, 12)}…", ${u.length} chars)`);
  if (!k) problems.push('SUPABASE_ANON_KEY is empty (add it the same way)');
  else if (/^sb_secret_/.test(k) || role === 'service_role') problems.push('SUPABASE_ANON_KEY is the SECRET/service_role key: replace it with the anon or publishable key and rotate the secret key in Supabase');
  else if (!keyOk) problems.push(`SUPABASE_ANON_KEY is not an anon/publishable key (starts "${k.slice(0, 6)}…", ${k.length} chars)`);
  const ok = !problems.length;
  return { url: ok ? `https://${m[1].toLowerCase()}.supabase.co` : '', key: ok ? k : '', problem: problems.join('; '), short: !u && !k ? 'not set' : problems.length ? 'value problem, see warning' : '' };
}
