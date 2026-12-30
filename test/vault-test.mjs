// The price history store: scripts/vault.mjs, and how assets.mjs and history.mjs use it. node test/vault-test.mjs
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openVault, extend } from '../scripts/vault.mjs';
import { buildAssets, fileOf } from '../scripts/assets.mjs';
import { buildHistory } from '../scripts/history.mjs';

const url = 'https://script.google.com/macros/s/x/exec'; const now = Date.parse('2026-12-22T14:00:00Z');
const head = ['Series id', 'Name', 'Data type', 'Worksheet', 'Unit', 'Source', 'Symbol', 'Backfill source', 'Backfill until'];
const cat = { ok: true, updatedAt: 'v1', head, series: [
  ['stock:SCOM', 'Safaricom', '', 'NSE Stocks Close', '', 'NSE daily price list', '', 'Refinitiv', '2026-12-18'],
  ['index:NASI', 'NASI', '', 'NSE Indices', '', 'NSE daily price list', '', 'Refinitiv', '2010-01-05'],
  ['q:TOPIX', 'TOPIX', '', 'World Indices', '', 'none', '', 'Refinitiv', '2026-12-18'],
  ['cbk:tbill91', '91-Day', '', 'CBK Rates', '', 'Central Bank of Kenya', '', '', ''],
] };
const tab = (ids, d, c) => ({ ok: true, ids, d, c });
const tabs = {
  'NSE Stocks Close': tab(['stock:SCOM'], ['2010-01-04', '2026-12-18', '2026-12-21'], [[5.5, 32, 32.2]]),
  'NSE Stocks Volume': tab(['stock:SCOM'], ['2010-01-04', '2026-12-18', '2026-12-21'], [[100, 200, null]]),
  'NSE Stocks Change %': tab(['stock:SCOM'], ['2010-01-04', '2026-12-18', '2026-12-21'], [[1.5, -0.5, 0.15]]),
  'NSE Indices': tab(['index:NASI'], ['2010-01-04', '2010-01-05', '2026-12-21'], [[71, 72, 230.1]]),
  'World Indices': tab(['q:TOPIX'], ['2010-01-04', '2026-12-18'], [[900, 3844]]),
  'CBK Rates': tab(['cbk:tbill91'], ['1997-01-06', '2026-12-21'], [[21.6, 8.7493]]),
};
const asked = [];
const getJSON = async (u) => {
  asked.push(u); const q = new URL(u); if (!u.startsWith(url)) throw new Error('HTTP 404');
  return q.searchParams.get('v') === 'tab' ? tabs[q.searchParams.get('name')] : cat;
};
assert.equal(await openVault({ url: '', getJSON }), null);
assert.deepEqual(extend({ a: 1, c: 3 }, { b: 2, c: 9, d: 4 }), { a: 1, c: 3, d: 4 }); // only days after the store's last one are added

// assets: the store's series are used whole, today's level is added, and nothing else is downloaded for them
const S = { global: { quotes: [{ name: 'TOPIX', price: 3844 }] }, indices: { rows: [{ name: 'NASI', asOf: '2026-12-22', level: 231.59 }] }, macro: { rows: [] } };
const run = async (hide) => {
  const vault = await openVault({ url, getJSON, hide }); const outDir = mkdtempSync(join(tmpdir(), 'v'));
  const index = await buildAssets(S, { sheet: false, getJSON, outDir, now, vault });
  return { index, get: (id) => { const f = JSON.parse(readFileSync(join(outDir, fileOf(id)), 'utf8')); return Object.fromEntries(f.d.map((d, i) => [d, f.c[i]])); } };
};
let r = await run([]);
assert.deepEqual(r.get('index:NASI'), { '2010-01-04': 71, '2010-01-05': 72, '2026-12-21': 230.1, '2026-12-22': 231.59 });
// (the store holds CBK's table as it was: the history written for the page carries the corrected rates, see bills-test.mjs)
assert.deepEqual(r.get('cbk:tbill91'), { '1997-01-06': 21.6, '2026-12-21': 8.7493 });
assert.equal(r.index.vaultAt, 'v1'); assert.ok(!asked.some((u) => /yahoo/.test(u)), 'no other source is asked for stored series');
r = await run(['Refinitiv']); // everything imported from Refinitiv goes, the rest stays
assert.deepEqual(r.get('index:NASI'), { '2026-12-21': 230.1, '2026-12-22': 231.59 });
assert.throws(() => r.get('q:TOPIX'));

// right after a deploy the host can still hand out an old file: the store is read again although its update time is unchanged
{
  const pagesUrl = 'https://site.test'; const vault = await openVault({ url, getJSON }); const outDir = mkdtempSync(join(tmpdir(), 'v'));
  const day = new Date(now).toISOString(); const item = { id: 'index:NASI', f: fileOf('index:NASI'), n: 3, first: '2010-01-04', last: '2026-12-21' };
  const site = async (u) => (!u.startsWith(pagesUrl) ? getJSON(u) : /index\.json/.test(u)
    ? { schema: r.index.schema, builtAt: day, updatedAt: day, vaultAt: 'v1', items: [item], misses: ['q:TOPIX'] } : { id: item.id, d: ['2026-12-21'], c: [230.1] });
  await buildAssets(S, { sheet: false, getJSON: site, outDir, now, vault, pagesUrl });
  assert.equal(JSON.parse(readFileSync(join(outDir, item.f), 'utf8')).d[0], '2010-01-04');
}

// history: the past from the store, the newest days from the sheet; the store's value wins where both have one
const cell = (v) => (v === null ? null : { v });
const sheet = { Hist_Price: [32.9, 99, 32.65], Hist_Volume: [7, 8, 9], Hist_ChangePct: [0.01, 0.02, 0.014] }; const hdr = ['Symbol', '', '', '2026-12-18', '2026-12-21', '2026-12-22'];
const letters = 'ABCDEF';
const gviz = async (name, range, q) => (q ? [[cell('SCOM'), ...[...q.matchAll(/`([A-F])`/g)].map((m) => cell(sheet[name][letters.indexOf(m[1]) - 3]))]] : [hdr.map(cell)]);
const args = { gviz, readColA: async () => ['Symbol', 'SCOM'], cellText: (c) => String(c?.v ?? ''), cellNum: (c) => c?.v ?? null, colLetter: (n) => letters[n], getJSON };
const hist = async (vault) => { const outDir = mkdtempSync(join(tmpdir(), 'h')); await buildHistory({ ...args, outDir, vault }); return JSON.parse(readFileSync(join(outDir, 'SCOM.json'), 'utf8')); };
let h = await hist(await openVault({ url, getJSON }));
assert.deepEqual([h.d, h.c], [['2010-01-04', '2026-12-18', '2026-12-21', '2026-12-22'], [5.5, 32, 32.2, 32.65]]);
assert.deepEqual([h.v, h.p], [[100, 200, 8, 9], [1.5, -0.5, 0.15, 1.4]]);
h = await hist({ tab: async () => { throw new Error('down'); } }); // the store is down: the sheet alone, as before
assert.deepEqual(h.c, [32.9, 99, 32.65]);
console.log('history store: all checks passed');
