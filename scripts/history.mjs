// Builds the static files behind the "Historical prices" section:
//   site/data/history/index.json      symbols, sectors, date span (small, loaded first)
//   site/data/history/<SYMBOL>.json   { s, sec, d:[yyyy-mm-dd], c:[close], v:[volume], p:[change %] }
// from the sheet's Hist_Price, Hist_Volume and Hist_ChangePct tabs (A = symbol, B/C = summary,
// D+ = one column per trading day, oldest first). Daily data from 2010 (Refinitiv backfill) onwards.
//
// The tabs are large (~4,300 date columns), so they are rebuilt only when the sheet has a new
// day; otherwise the previous files are copied from the live site.

import { writeFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';

const CHUNK = 700; // date columns per gviz request

export async function buildHistory({ gviz, readColA, cellText, cellNum, colLetter, getJSON, sectors = {}, outDir, pagesUrl = '', log = () => {} }) {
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
  const block = async (sheet, meta) => {
    const out = {}; meta.syms.forEach((s) => (out[s] = {}));
    for (let k = 0; k < meta.cols.length; k += CHUNK) {
      const part = meta.cols.slice(k, k + CHUNK);
      const a = part[0], z = part[part.length - 1];
      const g = await gviz(sheet, `${colLetter(a)}${meta.start}:${colLetter(z)}${meta.end}`);
      meta.syms.forEach((s, r) => part.forEach((ci) => { const v = cellNum(g[r]?.[ci - a] ?? null); if (v !== null) out[s][meta.hdr[ci]] = v; }));
    }
    return out;
  };

  const P = await read(tabs.c);
  if (!P.cols.length) throw new Error('Hist_Price has no date columns');
  const first = P.hdr[P.cols[0]], last = P.hdr[P.cols[P.cols.length - 1]];

  // unchanged since the last build? copy the deployed files instead of re-reading ~1M cells
  if (pagesUrl && getJSON && !process.env.HISTORY_FORCE) {
    try {
      const prev = await getJSON(`${pagesUrl}/data/history/index.json?ts=${Date.now()}`, { timeout: 15000 });
      if (prev?.last === last && prev?.first === first && prev?.days === P.cols.length && Date.now() - Date.parse(prev.builtAt) < 20 * 3600e3) {
        await mkdir(outDir, { recursive: true });
        await writeFile(join(outDir, 'index.json'), JSON.stringify(prev));
        for (const x of prev.symbols) {
          const f = await getJSON(`${pagesUrl}/data/history/${encodeURIComponent(x.s)}.json?v=${prev.last}`, { timeout: 15000 });
          await writeFile(join(outDir, `${x.s}.json`), JSON.stringify(f));
        }
        log(`history unchanged (${first}..${last}); carried forward ${prev.symbols.length} files`);
        return prev;
      }
    } catch { /* rebuild below */ }
  }

  const close = await block(tabs.c, P);
  let vol = {}, chg = {};
  try { vol = await block(tabs.v, await read(tabs.v)); } catch (e) { log(`history: volume skipped (${e.message})`); }
  try { chg = await block(tabs.p, await read(tabs.p)); } catch (e) { log(`history: change % skipped (${e.message})`); }

  await mkdir(outDir, { recursive: true });
  const symbols = [];
  for (const s of P.syms) {
    if (!s || !/^[A-Za-z0-9.&\- ]{1,24}$/.test(s)) continue;
    const dates = Object.keys(close[s] || {}).sort();
    if (!dates.length) continue;
    const c = dates.map((d) => close[s][d]);
    const v = dates.map((d) => (vol[s] && vol[s][d] !== undefined ? vol[s][d] : null));
    // change % in percent units; sheet stores a fraction (0.0123 = 1.23%). Fill gaps from closes.
    const p = dates.map((d, i) => {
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
    builtAt: new Date().toISOString(), first, last, days: P.cols.length,
    source: 'Google Sheet Hist_Price / Hist_Volume / Hist_ChangePct (Refinitiv backfill from 2010, then the daily archive)',
    sectors: [...new Set(symbols.map((x) => x.sec))].sort(), symbols,
  };
  await writeFile(join(outDir, 'index.json'), JSON.stringify(index));
  log(`history rebuilt: ${symbols.length} symbols, ${P.cols.length} days (${first}..${last})`);
  return index;
}
