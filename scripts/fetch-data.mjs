#!/usr/bin/env node
// Builds site/data/latest.json from the "Live NSE Data v1" Google Sheet
// (read anonymously through the gviz endpoint) plus free public feeds as
// fallbacks for global indices, commodities and crypto.
//
// Env:
//   SHEET_ID      Google Sheet id (repo secret; never committed)
//   PAGES_URL     deployed site base URL, used to carry the intraday series forward
//   OUT           output path (default site/data/latest.json)
//
// Node 20+, no dependencies.

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';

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
    if (!r.ok) throw new Error(`HTTP ${r.status} for ${String(url).replace(SHEET_ID, '<sheet>')}`);
    return await r.text();
  } finally { clearTimeout(t); }
}
const getJSON = async (url, opts) => JSON.parse(await getText(url, opts));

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
  if (typeof c.v === 'string' && c.v.startsWith('Date(')) return c.f || gvizDate(c.v) || '';
  if (c.f !== undefined && c.f !== null) return String(c.f).trim();
  if (c.v === null || c.v === undefined) return '';
  return String(c.v).trim();
};
const cellNum = (c) => (!c ? null : typeof c.v === 'number' ? c.v : parseNum(c.f ?? c.v));
const colLetter = (n) => { let s = ''; n++; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };

// gviz returns a grid; headers=0 keeps every row as data. Columns of mixed
// type lose their minority-type cells, so callers ask for narrow ranges.
async function gviz(sheet, range) {
  const u = new URL(`https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq`);
  u.searchParams.set('tqx', 'out:json');
  u.searchParams.set('sheet', sheet);
  u.searchParams.set('headers', '0');
  if (range) u.searchParams.set('range', range);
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
      status: cellText(g(r, 'status')),
    };
    const sp = cellText(g(r, 'spark'));
    if (sp) q.spark = sp.split(/[,;\s]+/).map(Number).filter(Number.isFinite);
    for (const k of Object.keys(q)) if (q[k] === '' || q[k] === null) delete q[k];
    return q;
  }).filter((q) => q.name && (q.price !== undefined || q.pct !== undefined));
}

// ---------- sheet sections ----------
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
    feed: map['Feed status'] || null,
    lastArchived: map['Last archived day'] || null,
  };
}

async function sheetMacro() {
  const colA = await readColA('Dashboard', 80);
  const h = colA.findIndex((s) => s === 'Indicator');
  if (h < 0) return [];
  let end = h + 1; while (end < colA.length && colA[end]) end++;
  const g = await gviz('Dashboard', `A${h + 2}:C${end}`);
  return g.map((r) => ({ name: cellText(r[0]), value: cellNum(r[1]), text: cellText(r[1]), asOf: cellText(r[2]) }))
    .filter((r) => r.name && r.value !== null);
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
  const g = await gviz('Raw_Tables', `A${first + 1}:E${end}`);
  const asOf = (colA.find((s) => /RAW TABLES/i.test(s)) || '').match(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2})? ?EAT/)?.[0] || null;
  const rows = [];
  for (const r of g) {
    const sym = cellText(r[0]); if (!sym) continue;
    const price = cellNum(r[1]); const chg = cellNum(r[2]); const prev = cellNum(r[3]); let pct = cellNum(r[4]);
    const calc = price !== null && prev ? (price / prev - 1) * 100 : null;
    if (pct === null || (calc !== null && Math.abs(calc - pct) > 0.06)) pct = calc;
    rows.push({ s: sym, p: price, c: chg ?? (price !== null && prev !== null ? +(price - prev).toFixed(4) : null), pc: prev, pct: pct === null ? null : +pct.toFixed(4) });
  }
  return { asOf, rows };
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
  const t = await readTable('Ref_Indices', { match: 'Index', lastCol: 'F' });
  const ix = (re, d) => { const i = t.headers.findIndex((h) => re.test(h)); return i < 0 ? d : i; };
  const L = ix(/level|last|close$/i, 2), C = ix(/change/i, 3), D = ix(/date|as-?of|time/i, 4);
  return t.rows.map((r) => ({ name: cellText(r[0]), ric: cellText(r[1]), level: cellNum(r[L]), pct: cellNum(r[C]), asOf: cellText(r[D]).replace(/ 0:00$/, '') }))
    .filter((r) => r.name && r.level !== null);
}

async function sheetHistory(keep = 60) {
  const colA = await readColA('Hist_Price', 400);
  const h = colA.findIndex((s) => /closing price/i.test(s));
  if (h < 0) return null;
  const hdr = (await gviz('Hist_Price', `A${h + 1}:ZZ${h + 1}`))[0] || [];
  const dateCols = [];
  hdr.forEach((c, i) => { if (i >= 3 && cellText(c)) dateCols.push(i); });
  const cols = dateCols.slice(-keep);
  let end = h + 1; while (end < colA.length && colA[end]) end++;
  if (!cols.length || end <= h + 1) return null;
  const firstCol = colLetter(cols[0]); const lastCol = colLetter(cols[cols.length - 1]);
  const data = await gviz('Hist_Price', `${firstCol}${h + 2}:${lastCol}${end}`);
  const series = {};
  colA.slice(h + 1, end).forEach((sym, k) => {
    if (!sym) return;
    series[sym] = cols.map((ci) => cellNum(data[k]?.[ci - cols[0]] ?? null));
  });
  return { dates: cols.map((ci) => cellText(hdr[ci])), series };
}

// ---------- public fallbacks ----------
async function yahooQuote(sym) {
  const j = await getJSON(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=1mo&interval=1d`);
  const r = j?.chart?.result?.[0]; if (!r) throw new Error('no result');
  const m = r.meta; const closes = (r.indicators?.quote?.[0]?.close || []).filter((x) => x !== null);
  const price = m.regularMarketPrice; const prev = m.chartPreviousClose && closes.length > 1 ? closes[closes.length - 2] : m.previousClose ?? m.chartPreviousClose;
  return { price, prev, pct: prev ? (price / prev - 1) * 100 : null, currency: m.currency, time: m.regularMarketTime ? new Date(m.regularMarketTime * 1000).toISOString() : null, spark: closes.slice(-22) };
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

// ---------- intraday carry-forward ----------
async function previousSnapshot() {
  if (!PAGES_URL) return null;
  try { return await getJSON(`${PAGES_URL}/data/latest.json?ts=${Date.now()}`, { timeout: 15000 }); } catch { return null; }
}

function eatDay(d = new Date()) { return new Date(d.getTime() + 3 * 3600e3).toISOString().slice(0, 10); }

// ---------- main ----------
async function main() {
  const out = { generatedAt: new Date().toISOString(), schema: 1, sections: {}, errors: [] };
  const step = async (name, fn) => {
    try { const v = await fn(); log(`ok ${name}`); return v; }
    catch (e) { warn(`${name}: ${e.message}`); out.errors.push({ section: name, message: e.message }); return null; }
  };

  if (SHEET_ID) {
    dashboardFingerprint = await step('fingerprint', () => fingerprint('Dashboard'));
    out.status = await step('status', sheetStatus);
    const eq = await step('equities', sheetEquities);
    const sectors = (await step('sectors', sheetSectors)) || {};
    const fund = (await step('fundamentals', sheetFundamentals)) || {};
    const hist = await step('history', () => sheetHistory(60));
    if (eq) {
      for (const r of eq.rows) {
        r.sec = sectors[r.s] || 'Unclassified';
        const f = fund[r.s]; if (f) Object.assign(r, { pe: f.pe, pb: f.pb, dy: f.dy, mc: f.mc });
        const h = hist?.series?.[r.s]; if (h && h.some((x) => x !== null)) r.h = h;
      }
      out.sections.equities = { asOf: eq.asOf || out.status?.lastPull || null, source: 'AIB DigiTrader via Google Sheet', fundamentalsAsOf: fund._asOf || null, histDates: hist?.dates || [], rows: eq.rows };
    }
    const idx = await step('indices', sheetIndices);
    if (idx) {
      if (hist) for (const r of idx) { const key = Object.keys(hist.series).find((k) => k.replace(/\s/g, '').toUpperCase() === r.name.replace(/\s/g, '').toUpperCase()); if (key) r.h = hist.series[key]; }
      out.sections.indices = { asOf: idx[0]?.asOf || null, source: 'Refinitiv via Google Sheet (end of day)', rows: idx };
    }
    const macro = await step('macro', sheetMacro);
    if (macro) out.sections.macro = { asOf: out.status?.sheetTime || null, source: 'Central Bank of Kenya via Google Sheet', rows: macro };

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
        out.sections[section] = { source: srcs ? `${srcs} via Google Sheet` : 'Google Sheet', quotes: main.quotes, tables };
      }
    }
  } else {
    warn('SHEET_ID not set: skipping Google Sheet sections');
    out.errors.push({ section: 'sheet', message: 'SHEET_ID secret is not set' });
  }

  // public fallbacks for sections the sheet does not have yet
  if (!out.sections.global) {
    const q = await step('global (Yahoo)', () => yahooList(sources.fallback.global));
    if (q?.length) out.sections.global = { source: 'Yahoo Finance (delayed)', quotes: q };
  }
  if (!out.sections.commodities) {
    const q = await step('commodities (Yahoo)', () => yahooList(sources.fallback.commodities));
    if (q?.length) out.sections.commodities = { source: 'Yahoo Finance futures (delayed)', quotes: q };
  }
  if (!out.sections.crypto) {
    const q = await step('crypto (CoinGecko)', () => coingecko(sources.fallback.crypto));
    if (q?.length) out.sections.crypto = { source: 'CoinGecko', quotes: q };
  }
  if (!out.sections.fx) {
    const q = await step('fx (Yahoo)', () => yahooList(sources.fallback.fx));
    if (q?.length) out.sections.fx = { source: 'Yahoo Finance (delayed)', quotes: q };
  }

  // intraday breadth series for today (EAT), carried forward between runs
  const prev = await previousSnapshot();
  const eqRows = out.sections.equities?.rows || [];
  const today = eatDay();
  let intraday = prev?.intraday?.day === today ? prev.intraday : { day: today, points: [] };
  if (eqRows.length && out.status?.lastPull && /OPEN/i.test(out.status?.dayStatus || '')) {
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

  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(out));
  const summary = Object.entries(out.sections).map(([k, v]) => `${k}=${v.rows?.length ?? v.quotes?.length ?? v.tables?.length ?? 0}${v.stale ? '(stale)' : ''}`).join(' ');
  console.log(`::notice title=Data snapshot::${summary} | errors=${out.errors.length}`);
}

export { main };
if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
