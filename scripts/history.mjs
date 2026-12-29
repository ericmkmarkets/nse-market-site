// Builds the static files behind the "Historical prices" section:
//   site/data/history/index.json      symbols, sectors, date span (small, loaded first)
//   site/data/history/<SYMBOL>.json   { s, sec, d:[yyyy-mm-dd], c:[close], v:[volume], p:[change %] }
// from the sheet's Hist_Price, Hist_Volume and Hist_ChangePct tabs (A = symbol, B/C = summary,
// D+ = one column per trading day, oldest first). Daily data from 2010 (Refinitiv backfill) onwards.
//
// The tabs are large (~4,300 date columns), so they are rebuilt only when the sheet has a new
// day; otherwise the previous files are copied from the live site.
// With the price history store (scripts/vault.mjs) connected, the past comes from there and the sheet only adds its latest days.

import { pool } from './recent.mjs';
import { writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { STOCK_TABS } from './vault.mjs';

const CHUNK = +process.env.HISTORY_CHUNK || 700; // date columns per gviz request
// Bump when the file contents change meaning, so the next run rebuilds instead of carrying old files forward.
// 2: rows matched by symbol (gviz drops rows that are empty across a whole chunk, which shifted every row below
//    a newly listed counter onto its neighbour's prices in the older chunks).
const SCHEMA = 2;

export async function buildHistory({ gviz, readColA, cellText, cellNum, colLetter, getJSON, sectors = {}, outDir, pagesUrl = '', log = () => {}, official = null, vault = null }) {
  // Days whose archived value was the last trade get the NSE's official close (VWAP) and volume; a new or corrected list triggers a rebuild.
  const offDays = official?.days || {}; const officialAt = official?.updatedAt || null;
  const tabs = { c: 'Hist_Price', v: 'Hist_Volume', p: 'Hist_ChangePct' };
  const read = async (sheet) => {
    // column A (symbols), header row (dates) and the date block, in column chunks
    const colA = await readColA(sheet, 400);                      // index i = sheet row i + 1
    const h = colA.findIndex((s) => s);                         // header row (label in column A)
    if (h < 0) throw new Error(` is empty`);
    const hdr = ((await gviz(sheet, `A${h + 1}:ZZZ${h + 1}`))[0] || []).map(cellText);
    const cols = []; hdr.forEach((x, i) => { if (i >= 3 && /^\d{4}-\d{2}-\d{2}$/.test(x)) cols.push(i); });
    let end = h + 1; while (end < colA.length && colA[end]) end++;
    const syms = colA.slice(h + 1, end);
    return { syms, cols, hdr, start: h + 2, end };
  };
  const block = async (sheet, meta, key) => {
    const out = {}; meta.syms.forEach((s) => (out[s] = {}));
    let kept = null;
    if (vault) { try { kept = await vault.tab(STOCK_TABS[key]); } catch (e) { log(`history: ${e.message}; reading ${sheet} instead`); } }
    if (kept) {
      // the store holds change % in percent units, the sheet as a fraction
      const lastDay = Object.values(kept).flatMap((o) => Object.keys(o)).reduce((a, b) => (b > a ? b : a), '');
      if (lastDay) meta = { ...meta, cols: meta.cols.filter((ci) => meta.hdr[ci] > new Date(Date.parse(lastDay) - 20 * 864e5).toISOString().slice(0, 10)) };
    }
    let positional = 0;
    for (let k = 0; k < meta.cols.length; k += CHUNK) {
      const part = meta.cols.slice(k, k + CHUNK);
      const a = part[0], z = part[part.length - 1];
      // gviz silently drops rows that are empty in the requested range (e.g. a counter listed after this chunk's
      // dates), so rows cannot be matched by position. Select column A with the dates and match by symbol.
      // Column ids are back-quoted: some are query keywords (BY, AS, OR, AND, MAX, ...).
      let rows = null;
      try {
        const g = await gviz(sheet, `A${meta.start}:${colLetter(z)}${meta.end}`, `select A,${part.map((ci) => `\`${colLetter(ci)}\``).join(',')}`);
        rows = new Map(g.map((r) => [cellText(r[0]), r.slice(1)]));
      } catch (e) {
        const g = await gviz(sheet, `${colLetter(a)}${meta.start}:${colLetter(z)}${meta.end}`);
        if (g.length !== meta.syms.length) throw new Error(`${sheet}: query failed (${e.message}) and the plain read returned ${g.length} of ${meta.syms.length} rows`);
        rows = new Map(meta.syms.map((s, r) => [s, part.map((ci) => g[r]?.[ci - a] ?? null)])); positional++;
      }
      meta.syms.forEach((s) => { const r = rows.get(s); if (r) part.forEach((ci, j) => { const v = cellNum(r[j] ?? null); if (v !== null) out[s][meta.hdr[ci]] = v; }); });
    }
    if (kept) for (const s of meta.syms) { const o = kept[`stock:${s}`]; if (o) for (const d of Object.keys(o)) out[s][d] = key === 'p' ? o[d] / 100 : o[d]; }
    if (positional) log(`history: ${sheet} read by row position in ${positional} chunk(s)`);
    return out;
  };

  const P = await read(tabs.c);
  if (!P.cols.length) throw new Error('Hist_Price has no date columns');
  const first = P.hdr[P.cols[0]], last = P.hdr[P.cols[P.cols.length - 1]];

  // copy the deployed files forward instead of re-reading ~1M cells: when nothing changed, or when the rebuild fails
  const carry = async (why, accept) => {
    if (!pagesUrl || !getJSON) return null;
    try {
      const prev = await getJSON(`${pagesUrl}/data/history/index.json?ts=${Date.now()}`, { timeout: 15000 });
      if (!prev?.symbols?.length || !accept(prev)) return null;
      await mkdir(outDir, { recursive: true });
      await writeFile(join(outDir, 'index.json'), JSON.stringify(prev));
      await pool(prev.symbols, 12, async (x) => writeFile(join(outDir, `${x.s}.json`), JSON.stringify(await getJSON(`${pagesUrl}/data/history/${encodeURIComponent(x.s)}.json?v=${prev.last}`, { timeout: 15000 }))));
      log(`history ${why} (${prev.first}..${prev.last}); carried forward ${prev.symbols.length} files`);
      return prev;
    } catch { return null; }
  };
  if (!process.env.HISTORY_FORCE) {
    const kept = await carry('unchanged', (prev) => prev.schema === SCHEMA && prev.last === last && prev.first === first && prev.days === P.cols.length && (prev.officialAt || null) === officialAt && (!vault || prev.vaultAt === vault.updatedAt) && Date.now() - Date.parse(prev.builtAt) < 20 * 3600e3);
    if (kept) return kept;
  }

  let close;
  try { close = await block(tabs.c, P, 'c'); } catch (e) {
    // keep the section online with the last published files; the error still shows in the run's notices
    if (await carry('rebuild failed, kept previous', () => true)) throw new Error(`${e.message} (previous files kept)`);
    throw e;
  }
  let vol = {}, chg = {};
  try { vol = await block(tabs.v, await read(tabs.v), 'v'); } catch (e) { log(`history: volume skipped (${e.message})`); }
  try { chg = await block(tabs.p, await read(tabs.p), 'p'); } catch (e) { log(`history: change % skipped (${e.message})`); }

  await mkdir(outDir, { recursive: true });
  const symbols = [];
  for (const s of P.syms) {
    if (!s || !/^[A-Za-z0-9.&\- ]{1,24}$/.test(s)) continue;
    const dates = Object.keys(close[s] || {}).sort();
    if (!dates.length) continue;
    const c = dates.map((d) => offDays[d]?.rows?.[s]?.[0] ?? close[s][d]);
    const v = dates.map((d) => offDays[d]?.rows?.[s]?.[4] ?? (vol[s] && vol[s][d] !== undefined ? vol[s][d] : null));
    // change % in percent units; sheet stores a fraction (0.0123 = 1.23%). Fill gaps from closes.
    const p = dates.map((d, i) => {
      const o = offDays[d]?.rows?.[s]; if (o) { const pc = o[1] > 0 ? o[1] : i ? c[i - 1] : null; return pc ? +((o[0] / pc - 1) * 100).toFixed(4) : null; }
      const x = chg[s]?.[d];
      if (x !== undefined && x !== null) return +(x * 100).toFixed(4);
      return i && c[i - 1] ? +((c[i] / c[i - 1] - 1) * 100).toFixed(4) : null;
    });
    const sec = sectors[s] || (/\s/.test(s) || /^N(ASI|SE)/.test(s) ? 'Index' : 'Unclassified');
    await writeFile(join(outDir, `${s}.json`), JSON.stringify({ s, sec, d: dates, c, v, p }));
    symbols.push({ s, sec, first: dates[0], last: dates[dates.length - 1], n: dates.length });
  }
  symbols.sort((a, b) => a.s.localeCompare(b.s));
  const index = {
    schema: SCHEMA, builtAt: new Date().toISOString(), first, last, days: P.cols.length, officialAt, ...(vault ? { vaultAt: vault.updatedAt } : {}),
    source: 'Google Sheet Hist_Price / Hist_Volume / Hist_ChangePct (Refinitiv backfill from 2010, then the daily archive with the NSE price list closes)',
    sectors: [...new Set(symbols.map((x) => x.sec))].sort(), symbols,
  };
  await writeFile(join(outDir, 'index.json'), JSON.stringify(index));
  log(`history rebuilt: ${symbols.length} symbols, ${P.cols.length} days (${first}..${last})`);
  return index;
}
