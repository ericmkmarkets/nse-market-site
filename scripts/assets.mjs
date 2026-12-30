// Daily price history for everything on the site that is not an NSE stock, for the overview popup:
//   site/data/assets/index.json    { schema, builtAt, items: [{ id, f, n, first, last, nm, k, u }], misses: [id] }
//                                  (nm, k, u: name, data type and unit from the history store, for the Historical prices section)
//   site/data/assets/<file>.json   { id, d: [yyyy-mm-dd], c: [close] }   oldest first
// (NSE stocks already have site/data/history/<SYMBOL>.json, see history.mjs.)
//
// Ids: q:<Yahoo symbol or index name>   global indices, world stocks, commodities, currency pairs
//      crypto:<TICKER>   fx:<CODE> (against the shilling)   cbk:<indicator key>   index:<NASI|NSE20|NSE25|NSE10>
//
// The Google Sheet is the store: Mkt_History (commodities, crypto, USD/KES), Global_Index_History,
// Hist_Macro (shilling and CBK rates) and the tabs of apps-script/HistoryStore.gs (Hist_World, Hist_CBK_FX,
// Hist_NSE_Index). What the sheet does not hold yet comes from Yahoo Finance and the CBK statistics API.
// Every rebuild merges into the files already published, so a series never gets shorter when a source fails.

import { writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { cbkTable } from './cbk.mjs';
import { applyNotices, correctSeries, readBillFixes, tidyBills } from './bills.mjs';
import { extend } from './vault.mjs';

const SCHEMA = 1;
const MAX_AGE_H = 12;
export const fileOf = (id) => `${id.replace(/[^A-Za-z0-9.-]/g, '_')}.json`;
export const idxId = (name) => `index:${String(name).toUpperCase().replace(/\s+/g, '')}`;
const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
const isDay = (d) => /^\d{4}-\d{2}(-\d{2}|)$|^\d{4}-Q[1-4]$/.test(d);

/** CBK writes some rates per 100 units and some the other way round; same rule as the Dashboard names. */
export const fxCode = (name) => (/%/.test(name) ? '' : /^(?:KES\/([A-Z]{3})|([A-Z]{3})(?:\(100\))?\/KES)$/.exec(String(name).trim())?.slice(1).find(Boolean) || '');
const MACRO_KEYS = [[/^kesonia/i, 'kesonia'], [/discount window/i, 'slf'], [/reserve ratio/i, 'crr']];

/** Shilling rate history from two Yahoo USD series, put on the scale CBK quotes (per 1, per 100, or foreign per KES).
 *  Returns null unless one scale lands within 6% of CBK's own rate. */
export function crossKes(kes, other, cbkRate) {
  const days = Object.keys(kes).filter((d) => isNum(kes[d]) && other[d] > 0).sort();
  if (!days.length || !(cbkRate > 0)) return null;
  const forms = [(k, o) => k / o, (k, o) => (100 * k) / o, (k, o) => o / k];
  const last = days[days.length - 1];
  const f = forms.find((g) => Math.abs(g(kes[last], other[last]) / cbkRate - 1) < 0.06);
  return f ? Object.fromEntries(days.map((d) => [d, +f(kes[d], other[d]).toPrecision(7)])) : null;
}

export function parseChart(j) {
  const r = j?.chart?.result?.[0]; if (!r) return {};
  const off = r.meta?.gmtoffset || 0; const close = r.indicators?.quote?.[0]?.close || []; const out = {};
  // one offset for all days: in winter a summer day that starts at midnight reads 23:00 the day before, hence the extra hour
  (r.timestamp || []).forEach((t, i) => { if (isNum(close[i])) out[new Date((t + off + 3600) * 1000).toISOString().slice(0, 10)] = +close[i].toPrecision(8); });
  return out;
}

/** Everything the page shows, as {id, price, y: Yahoo symbol, range, mkt | gih | macro: where the sheet keeps it}. */
export function catalogue(S) {
  const m = new Map(); const add = (x) => { if (!m.has(x.id)) m.set(x.id, x); };
  for (const q of S.global?.quotes || []) add({ id: `q:${q.symbol || q.name}`, price: q.price, y: q.symbol, range: '10y', gih: q.name });
  for (const q of S.commodities?.quotes || []) add({ id: `q:${q.symbol || q.name}`, price: q.price, y: q.symbol, range: '10y', mkt: q.symbol });
  for (const q of S.crypto?.quotes || []) if (q.symbol) add({ id: `crypto:${q.symbol}`, price: q.price, y: `${q.symbol}-USD`, range: '10y', mkt: q.symbol });
  for (const q of S.fx?.quotes || []) add({ id: `q:${q.symbol}`, price: q.price, y: q.symbol, range: '10y' });
  for (const c of S.world?.countries || []) {
    for (const q of c.indices || []) add({ id: `q:${q.symbol}`, price: q.price, y: q.symbol, range: '10y' });
    for (const q of c.stocks || []) add({ id: `q:${q.symbol}`, price: q.price, y: q.symbol, range: '5y' });
  }
  for (const r of S.macro?.cbkFx?.rows || []) if (r.code) add({ id: `fx:${r.code}`, price: r.rate, fx: r.code });
  for (const r of S.macro?.rows || []) { const c = fxCode(r.name); if (c) add({ id: `fx:${c}`, price: r.value, fx: c }); }
  return [...m.values()];
}

/** Newest values the build already has: added on every run, so the shilling and NSE index series grow by themselves. */
export function todays(S) {
  const out = []; const put = (id, d, c) => { if (isDay(d || '') && isNum(c)) out.push({ id, d, c }); };
  for (const r of S.indices?.rows || []) put(idxId(r.name), String(r.asOf || '').slice(0, 10), r.level);
  for (const r of S.macro?.cbkFx?.rows || []) if (r.code) put(`fx:${r.code}`, r.date, r.rate);
  for (const r of S.macro?.rows || []) { const k = MACRO_KEYS.find(([re]) => re.test(r.name))?.[1]; if (k) put(`cbk:${k}`, String(r.asOf || '').slice(0, 10), r.value); }
  return out;
}

/** Drops bad ticks: up to 8 days in a row far from the level both before and after them (a price in cents
 *  for one day, say). Lasting moves stay, and so do real spikes: shares, commodities and coins must be 2.5 times
 *  off, shilling rates 10%. Zero and negative prices are never touched (oil in April 2020). */
export function dropBadTicks(id, o, limit = 0) {
  if (!limit && !/^(q|fx|crypto):/.test(id)) return o;
  const far = limit || (id.startsWith('fx:') ? 1.1 : 2.5); const out = { ...o }; const d = Object.keys(o).filter((k) => o[k] > 0).sort();
  const med = (a) => { const v = a.map((k) => o[k]).sort((x, y) => x - y); return v.length ? v[Math.floor(v.length / 2)] : null; };
  const off = (a, b) => (a > b ? a / b : b / a);
  const lvl = med(d.slice(1, 8)); // a wrong first value: the ones after it agree with each other, not with it
  if (d.length > 12 && Math.min(off(o[d[0]], lvl), off(o[d[0]], o[d[1]])) > Math.min(far, 1.7) && off(o[d[1]], lvl) < 1.1) delete out[d.shift()];
  const ok = d.slice(0, 1);
  for (let i = 1; i < d.length; i++) {
    const before = med(ok.slice(-5)); let n = 0;
    if (off(o[d[i]], before) > far) for (let k = 1; k <= 8 && i + k < d.length; k++) if (off(o[d[i + k]], before) < Math.sqrt(far)) { n = k; break; }
    const after = n && med(d.slice(i + n, i + n + 5));
    if (n && off(after, before) < Math.sqrt(far) && d.slice(i, i + n).every((k) => off(o[k], after) > Math.sqrt(far))) { d.slice(i, i + n).forEach((k) => delete out[k]); i += n - 1; } else ok.push(d[i]);
  }
  return out;
}

async function pool(list, n, fn) { const q = [...list]; await Promise.all(Array.from({ length: n }, async () => { while (q.length) await fn(q.shift()); })); }

/** Wide sheet tab, one row per series and one column per day (Hist_Macro) -> {row name: {day: value}} */
async function readByRow({ gviz, readColA, cellText, cellNum, colLetter }, sheet) {
  const colA = await readColA(sheet, 60); const h = colA.findIndex(Boolean); const out = {};
  const hdr = ((await gviz(sheet, `A${h + 1}:ZZZ${h + 1}`))[0] || []).map(cellText);
  const cols = hdr.map((x, i) => i).filter((i) => i >= 1 && isDay(hdr[i]));
  for (let k = 0; k < cols.length; k += 700) {
    const part = cols.slice(k, k + 700);
    for (const r of await gviz(sheet, `A${h + 2}:${colLetter(part[part.length - 1])}${colA.length}`, `select A,${part.map((c) => `\`${colLetter(c)}\``).join(',')}`)) {
      const o = (out[cellText(r[0])] ||= {}); part.forEach((c, j) => { const v = cellNum(r[j + 1]); if (isNum(v)) o[hdr[c]] = v; });
    }
  }
  return out;
}
/** Wide sheet tab, one row per day and one column per series -> {column name: {day: value}} */
async function readByColumn({ gviz, cellText, cellNum, colLetter }, sheet) {
  const hdr = ((await gviz(sheet, 'A1:ZZ1'))[0] || []).map(cellText); const out = {};
  const cols = hdr.map((x, i) => i).filter((i) => i > 0 && hdr[i]);
  for (let k = 0; k < cols.length; k += 40) {
    const part = cols.slice(k, k + 40);
    for (const r of await gviz(sheet, `A2:${colLetter(part[part.length - 1])}6000`, `select A,${part.map((c) => `\`${colLetter(c)}\``).join(',')}`)) {
      const d = cellText(r[0]).slice(0, 10); if (!isDay(d)) continue;
      part.forEach((c, j) => { const v = cellNum(r[j + 1]); if (isNum(v)) (out[hdr[c]] ||= {})[d] = v; });
    }
  }
  return out;
}

async function cbkSeries(warn, notices = {}) {
  const out = {}; const take = (id, rows, k, div = 1) => { const o = {}; for (const r of rows) if (isNum(r[k])) o[r.date] = div === 1 ? r[k] : +(r[k] / div).toFixed(1); if (Object.keys(o).length) out[`cbk:${id}`] = o; };
  const get = async (key, fn) => { try { fn(await cbkTable(key, { length: 5000 })); } catch (e) { warn(`assets: CBK ${key}: ${e.message}`); } };
  await get('cbr', (r) => take('cbr', r, 'rate'));
  await get('tbills', (rows) => { const r = applyNotices(tidyBills(rows), notices); [91, 182, 364].forEach((t) => take(`tbill${t}`, r.filter((x) => x.tenor === t), 'rate')); });
  await get('inflation', (r) => { take('inflation', r, 'yoy'); take('inflationAvg', r, 'annualAvg'); });
  await get('gdpQuarterly', (r) => take('gdp', r, 'growth'));
  await get('bankRates', (r) => ['lending', 'deposit', 'savings', 'overdraft'].forEach((k) => take(k, r, k)));
  await get('remittances', (r) => take('remittances', r, 'total', 1000));
  await get('trade', (r) => { take('exports', r, 'exports', 1000); take('imports', r, 'imports', 1000); take('tradeBalance', r, 'balance', 1000); });
  return out;
}

/** ctx: the sheet helpers of fetch-data.mjs (sheet = false when no sheet is configured). */
export async function buildAssets(S, ctx) {
  const { sheet, gviz, tabExists, cellText, cellNum, getJSON, outDir, pagesUrl = '', log = () => {}, warn = log, now = Date.now(), budgetMs = 200e3, vault = null, closes = {} } = ctx;
  const t0 = Date.now(); const late = () => Date.now() - t0 > budgetMs;
  const series = new Map(); // id -> {day: close}
  const merge = (id, o) => { if (o && Object.keys(o).length) series.set(id, { ...(series.get(id) || {}), ...o }); };
  const attempt = async (what, fn, fallback = {}) => { try { return await fn(); } catch (e) { warn(`assets: ${what}: ${e.message}`); return fallback; } };

  // 1. what is already published
  // (retried, because the NSE index and shilling series are grown day by day and live only here and in the sheet)
  const published = async (path) => { for (let i = 0; ; i++) { try { return await getJSON(`${pagesUrl}/data/assets/${path}`, { timeout: 15000 }); } catch (e) { if (i >= 2 || /HTTP 404/.test(e.message)) throw e; await new Promise((r) => setTimeout(r, 1000 * (i + 1))); } } };
  let prev = null;
  if (pagesUrl) { try { prev = await published(`index.json?ts=${now}`); } catch { /* first run */ } }
  if (prev && prev.schema !== SCHEMA) prev = null;
  let lost = 0;
  await pool(prev?.items || [], 12, async (x) => {
    try {
      const f = await published(`${encodeURIComponent(x.f)}?v=${encodeURIComponent(prev.updatedAt || prev.builtAt)}`); series.set(x.id, Object.fromEntries(f.d.map((d, i) => [d, f.c[i]])));
      // just after a deploy the host can still hand out the file of the build before: not what the index lists, so rebuild
      if (f.d.length !== x.n || f.d[0] !== x.first) lost++;
    }
    catch { lost++; }
  });

  // 2. rebuild twice a day; in between only fetch what the page shows for the first time (a coin entering the top 15)
  const list = catalogue(S); const stale = !prev || lost || (vault?.updatedAt && vault.updatedAt !== prev.vaultAt) || now - Date.parse(prev.builtAt) > MAX_AGE_H * 3600e3 || !!process.env.ASSETS_FORCE;
  const missed = new Set(stale ? [] : prev.misses || []);
  const want = stale ? list : list.filter((x) => !series.has(x.id) && !missed.has(x.id));
  const misses = new Set(missed);
  const store = vault && (want.length || stale) ? await attempt('history store', () => vault.series(), null) : null;
  // a series the store keeps up to date needs nothing from the other sources
  const fresh = (id, days = 6) => { const d = Object.keys(store?.[id] || {}).sort().pop(); return !!d && d >= new Date(now - days * 864e5).toISOString().slice(0, 10); };
  if (want.length || stale) {
    const has = async (t) => sheet && (await attempt(t, () => tabExists(t), false));
    const world = (await has('Hist_World')) ? await attempt('Hist_World', () => readByColumn(ctx, 'Hist_World')) : {};
    const gih = want.some((x) => x.gih) && (await has('Global_Index_History')) ? await attempt('Global_Index_History', () => readByColumn(ctx, 'Global_Index_History')) : {};
    const mkt = want.some((x) => x.mkt) && (await has('Mkt_History'));
    const recent = new Date(now - 6 * 864e5).toISOString().slice(0, 10);
    const yahoo = (sym, range) => attempt(`Yahoo ${sym}`, async () => parseChart(await getJSON(`https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(sym)}?range=${range}&interval=1d`)));
    const near = (o, price) => { const d = Object.keys(o).sort().pop(); return d && (!(price > 0) || Math.abs(o[d] / price - 1) < 0.3); }; // wrong instrument or unit
    await pool(want.filter((x) => !x.fx && !fresh(x.id)), 5, async (x) => {
      if (late()) return;
      const got = { ...(x.gih ? gih[x.gih] : null) };
      if (mkt && x.mkt && /^[\w=.^-]+$/.test(x.mkt)) for (const r of await attempt(`Mkt_History ${x.mkt}`, () => gviz('Mkt_History', null, `select A,E where C='${x.mkt}'`), [])) { const d = cellText(r[0]).slice(0, 10), v = cellNum(r[1]); if (isDay(d) && isNum(v)) got[d] = v; }
      Object.assign(got, x.y ? world[x.y] : null);
      const days = Object.keys(got).sort(); const deep = days.length && days[0] < new Date(now - 3 * 365 * 864e5).toISOString().slice(0, 10);
      if (x.y && (!deep || days[days.length - 1] < recent)) { const y = await yahoo(x.y, deep || (!stale && days.length) ? '1mo' : x.range); if (near(y, x.price)) Object.assign(got, y); }
      if (Object.keys(got).length && near(got, x.price)) merge(x.id, got); else if (!series.has(x.id)) misses.add(x.id);
    });
    const fxs = want.filter((x) => x.fx && !fresh(x.id));
    if (fxs.length && !late()) {
      const macro = (await has('Hist_Macro')) ? await attempt('Hist_Macro', () => readByRow(ctx, 'Hist_Macro')) : {};
      const cbkFx = (await has('Hist_CBK_FX')) ? await attempt('Hist_CBK_FX', () => readByColumn(ctx, 'Hist_CBK_FX')) : {};
      const own = {}; for (const [n, o] of Object.entries(macro)) { const c = fxCode(n); if (c) own[c] = o; const k = MACRO_KEYS.find(([re]) => re.test(n))?.[1]; if (k) merge(`cbk:${k}`, o); }
      const kes = world['KES=X'] || (await yahoo('KES=X', '10y'));
      await pool(fxs, 5, async (x) => {
        // CBK's own rates win; market crosses only fill the days before CBK rates were being stored
        const cross = own[x.fx] || x.fx === 'USD' || late() ? null : crossKes(kes, world[`${x.fx}=X`] || (await yahoo(`${x.fx}=X`, '10y')), x.price);
        const old = series.get(x.id) || {}; const o = { ...cross, ...old, ...own[x.fx], ...cbkFx[x.fx] };
        if (Object.keys(o).length) merge(x.id, o);
      });
    }
    if (stale) {
      if (!fresh('cbk:tbill91', 12)) for (const [id, o] of Object.entries(await cbkSeries(warn, S.fixedIncome?.tbills?.notices))) merge(id, o);
      if (await has('Hist_NSE_Index')) for (const [n, o] of Object.entries(await attempt('Hist_NSE_Index', () => readByColumn(ctx, 'Hist_NSE_Index')))) merge(idxId(n), o);
    }
  }
  for (const x of todays(S)) merge(x.id, { [x.d]: x.c });
  for (const [id, o] of Object.entries(closes)) merge(id, o); // indices without a Yahoo symbol, see gaps.mjs
  for (const [id, o] of Object.entries(store || {})) if (Object.keys(o).length) series.set(id, extend(o, series.get(id)));

  // the T-bill history as CBK's table and the store hold it has slips: the notices and bulletins settle them
  const fixes = { ...await readBillFixes(), ...S.fixedIncome?.tbills?.notices };
  for (const t of [91, 182, 364]) if (series.has(`cbk:tbill${t}`)) series.set(`cbk:tbill${t}`, correctSeries(series.get(`cbk:tbill${t}`), t, fixes));

  // 3. write
  await mkdir(outDir, { recursive: true });
  const items = [];
  for (const [id, all] of [...series].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const o = dropBadTicks(id, all);
    const d = Object.keys(o).filter(isDay).sort(); if (!d.length) continue;
    const f = fileOf(id); await writeFile(join(outDir, f), JSON.stringify({ id, d, c: d.map((k) => o[k]) }));
    const x = vault?.info?.get(id); const o0 = prev?.items?.find((y) => y.id === id);
    items.push({ id, f, n: d.length, first: d[0], last: d[d.length - 1], ...(x ? { nm: x.name, k: x.tab, u: x.unit } : o0?.nm ? { nm: o0.nm, k: o0.k, u: o0.u } : {}) });
  }
  const at = new Date(now).toISOString();
  const complete = stale && !late();
  const index = { schema: SCHEMA, builtAt: complete ? at : prev?.builtAt || new Date(0).toISOString(), updatedAt: at, ...(store || prev?.vaultAt ? { vaultAt: store ? vault.updatedAt : prev.vaultAt } : {}), items, misses: [...misses].filter((id) => !series.has(id)) };
  await writeFile(join(outDir, 'index.json'), JSON.stringify(index));
  log(`assets: ${items.length} series (${want.length} refreshed, ${lost} not carried or out of date, missing ${index.misses.join(' ') || 'none'})`);
  return index;
}
