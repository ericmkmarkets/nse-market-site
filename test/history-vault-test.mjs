// Runs apps-script/HistoryVault.gs against a small in-memory spreadsheet and fake sources. node test/history-vault-test.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const DAY = 864e5; let now = Date.parse('2026-12-22T13:15:00Z');
const iso = (t) => new Date(t).toISOString().slice(0, 10); const dmy = (d) => d.split('-').reverse().join('/');
let failWrites = 0, writes = 0;
class Sheet {
  constructor(name, v = []) { this.name = name; this.v = v; this.mr = 60; this.mc = 26; }
  getLastRow() { let n = this.v.length; while (n && !(this.v[n - 1] || []).some((x) => x !== '' && x != null)) n--; return n; }
  getLastColumn() { return Math.max(0, ...this.v.map((r) => { let n = (r || []).length; while (n && (r[n - 1] === '' || r[n - 1] == null)) n--; return n; })); }
  getMaxRows() { return this.mr; } getMaxColumns() { return this.mc; } setFrozenRows() {} setFrozenColumns() {}
  insertRowsAfter(_, n) { this.mr += n; } insertColumnsAfter(_, n) { this.mc += n; }
  getDataRange() { return this.getRange(1, 1, this.getLastRow(), this.getLastColumn()); }
  getRange(r, c, h = 1, w = 1) {
    assert(r >= 1 && h >= 1 && w >= 1 && r + h - 1 <= this.mr && c + w - 1 <= this.mc, `range outside ${this.name}: ${r},${c},${h},${w} of ${this.mr},${this.mc}`);
    const self = this; const g = {
      getValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => self.v[r - 1 + i]?.[c - 1 + j] ?? '')),
      setValues: (a) => { if (failWrites && r > 700) { failWrites--; throw new Error('Service timed out'); } assert.equal(a.length, h); writes += h; a.forEach((x, i) => { assert.equal(x.length, w); const row = (self.v[r - 1 + i] ||= []); x.forEach((y, j) => { row[c - 1 + j] = y; }); }); return g; },
      clearContent: () => { for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) if (self.v[r - 1 + i]) self.v[r - 1 + i][c - 1 + j] = ''; return g; },
      setNumberFormat: () => g, setFontFamily: () => g, setFontSize: () => g, setFontWeight: () => g, setBackground: () => g, setFontColor: () => g,
    }; return g;
  }
}
const HEAD = ['Series id', 'Name', 'Data type', 'Worksheet', 'Unit', 'Source', 'Symbol', 'Backfill source', 'Backfill until', 'Full history', 'First date', 'Last date', 'Values'];
const row = (id, tab, src, sym = '', bs = '', bu = '', full = '') => [id, id, '', tab, '', src, sym, bs, bu, full, '', '', ''];
const store = (ids, rows) => [['Date', ...ids], ['Series id', ...ids], ...rows];
const sheets = {
  Catalogue: new Sheet('Catalogue', [HEAD, row('stock:SCOM', 'NSE Stocks Close', 'NSE daily price list'), row('index:NASI', 'NSE Indices', 'NSE daily price list', '', 'Refinitiv', '2010-01-05', 'yes'),
    row('q:AAPL', 'World Stocks', 'Yahoo Finance', 'AAPL'), row('q:000300.SS', 'World Indices', 'Yahoo Finance', '000300.SS', 'Refinitiv', '2026-12-18', 'yes'), row('cbk:cbr', 'CBK Rates', 'Central Bank of Kenya', '', '', '', 'yes')]),
  'NSE Stocks Close': new Sheet('c', store(['stock:SCOM'], [['2010-01-04', 5.5], ['2026-12-18', 32]])),
  'NSE Indices': new Sheet('i', store(['index:NASI'], [['2010-01-04', 71], ['2010-01-05', 72]])),
  'World Stocks': new Sheet('w', store(['q:AAPL'], [['2026-12-18', 1]])),
  'World Indices': new Sheet('x', store(['q:000300.SS'], [['2010-01-04', 3500], ['2026-12-18', 3990]])),
  'Bond Auctions': new Sheet('b', [['Auction Date', 'Issue', 'ISIN', 'Tenor', 'Amount', 'Maturity', 'Coupon', 'Yield']]),
};
const ss = { getSheetByName: (n) => sheets[n] || null, insertSheet: (n) => (sheets[n] = new Sheet(n)), getNumSheets: () => 9, getSpreadsheetTimeZone: () => 'UTC' };
// an older history to import: it may only fill days the store does not have
const older = { Catalogue: new Sheet('oc', [HEAD, row('index:NASI', 'NSE Indices', 'x', '', 'LSEG Refinitiv', '2026-12-18'), row('index:NSE25', 'NSE Indices', 'NSE daily price list', '', 'LSEG Refinitiv', '2026-12-18')]),
  'NSE Indices': new Sheet('oi', store(['index:NASI', 'index:NSE25'], [['2009-12-31', 70, ''], ['2010-01-04', 999, 100], ['2015-09-18', 150, 200]])) };
let official = { '2026-12-21': { idx: { NASI: { l: 230.1 } }, rows: { SCOM: [32.2, 32, 0, 0, 100, 1], KPLC: [1, 1, 1, 1, 1, 1] } }, '2026-12-22': { idx: { NASI: { l: 231.59 }, 'NSE Banking': { l: 274 } }, rows: { SCOM: [32.65, 32.2, 0, 0, 900, 1] } } };
const latest = { sections: { crypto: { quotes: [{ name: 'Bitcoin', symbol: 'BTC', price: 100 }, { name: 'Wrong', symbol: 'HYPE', price: 9999 }] }, equities: { rows: [{ s: 'SCOM' }, { s: 'NEWL', n: 'New Listing' }] } } };
const cbk = { 15360: [['08/12/2026', '8.75'], ['07/10/2026', '8.75']], 15331: [['08/12/2026', '9.25']], 30509: [['08/12/2026', '3.25']], 15362: [['21/12/2026', '8.7526']], 16267: [['21/12/2026', '2,643', '364', '8.9987'], ['21/12/2026', '2,700', '91', '8.7493']],
  15329: [['2026', 'November', '5.4', '7.63']], 16369: [['2026', 'October', '6.94', '3.25', '14.37', '—']], 15312: [['2026', 'October', '1', '2', '3', '411,333.92']], 15357: [['2026', 'September', '1', '1', '276,777.72', '1', '1', '129,273.15', '-147,504.58']], 38909: [['2026', 'Q2', '1', '4.9']],
  15318: [['06/04/2026', 'FXD1/2018/025', 'KE5', '25', '13,219.3', '25/05/2043', '13.4', '12.9872'], ['—', 'IFB', 'X', '1', '1', '20/02/2040', '1', '1']] };
let scale = 1, asked = [], props = {}, triggers = [];
const price = (s, t) => +((s === 'AAPL' ? 200 : 100) * scale).toFixed(4) + (s === 'AAPL' ? Math.round((t / DAY) % 7) : 0);
function yahoo(url) {
  const s = decodeURIComponent(/chart\/([^?]+)/.exec(url)[1]); const p1 = +/period1=(\d+)/.exec(url)[1]; asked.push([s, iso(p1 * 1000)]);
  const ts = []; for (let t = Math.ceil(p1 / 86400) * 86400 + 52200; t * 1000 <= now + DAY / 2; t += 86400) if (![0, 6].includes(new Date(t * 1000).getUTCDay())) ts.push(t);
  if (s === 'SHORT') ts.splice(0, ts.length - 3);
  const today = Math.floor(now / DAY) * 86400;
  return { chart: { result: [{ meta: { gmtoffset: -18000, currentTradingPeriod: { regular: { start: today + 52200, end: today + 75600 } } }, timestamp: ts, indicators: { quote: [{ close: ts.map((t) => price(s, t * 1000)) }] } }] } };
}
const reply = (o, code = 200) => ({ getResponseCode: () => code, getContentText: () => (typeof o === 'string' ? o : JSON.stringify(o)) });
let fixes = null;
const get = (url, o) => {
  if (/fixes\.json/.test(url)) return reply(fixes);
  if (/official\.json/.test(url)) return reply({ days: official }); if (/latest\.json/.test(url)) return reply(latest); if (/yahoo/.test(url)) return reply(yahoo(url));
  if (/exchange-rates/.test(url)) return reply('var forexData = {"x":1,"nonce":"abc123"}');
  if (o?.payload?.action === 'forex_get_rates_frontend_table') return reply({ data: [{ currency_name: '<strong>US DOLLAR</strong>', exchange_rate: '<strong>130.35</strong>', DT_RowAttr: { 'data-currency': 'USD', 'data-date': '2026-12-22' } }] });
  return reply({ data: cbk[o.payload.post_id] });
};
const trig = (fn) => { const b = { create: () => { triggers.push(fn); return {}; } }; for (const k of ['timeBased', 'everyDays', 'atHour', 'nearMinute', 'inTimezone', 'after']) b[k] = () => b; return b; };
class FakeDate extends Date { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } }
const ctx = vm.createContext({ console: { log() {} }, JSON, Math, Object, String, Number, encodeURIComponent, isFinite, parseFloat, Infinity, Date: FakeDate,
  SpreadsheetApp: { getActive: () => ss, openById: () => ({ getSheetByName: (n) => older[n] || null }), flush() {} }, LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) }, Utilities: { sleep() {}, formatDate: (d) => iso(d.getTime()) },
  UrlFetchApp: { fetch: get, fetchAll: (a) => a.map((x) => get(x.url, x)) }, ContentService: { createTextOutput: (t) => ({ setMimeType: () => JSON.parse(t) }), MimeType: {} },
  PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => { props[k] = v; }, deleteProperty: (k) => { delete props[k]; } }) },
  ScriptApp: { newTrigger: trig, getProjectTriggers: () => triggers.map((f) => ({ getHandlerFunction: () => f })), deleteTrigger: (t) => { triggers.splice(triggers.indexOf(t.getHandlerFunction()), 1); } } });
vm.runInContext(readFileSync(new URL('../apps-script/HistoryVault.gs', import.meta.url), 'utf8'), ctx);
const series = (tab, id) => { const v = sheets[tab].v; const c = v[1].indexOf(id); return Object.fromEntries(v.slice(2).filter((r) => r && r[0] && r[c] !== '' && r[c] != null).map((r) => [r[0], r[c]])); };
const sorted = (tab) => { const d = sheets[tab].v.slice(2).map((r) => r?.[0]).filter(Boolean); assert.deepEqual(d, [...new Set(d)].sort(), `${tab}: dates in order, none twice`); };
const cat = (id) => sheets.Catalogue.v.find((r) => r[0] === id);

// first run
let log = ctx.historyVaultInstall(); assert.ok(!log.some((x) => /FAILED/.test(x)), log.join('\n'));
assert.deepEqual(series('NSE Stocks Close', 'stock:SCOM'), { '2010-01-04': 5.5, '2026-12-18': 32, '2026-12-21': 32.2, '2026-12-22': 32.65 });
assert.deepEqual(series('NSE Stocks Volume', 'stock:SCOM'), { '2026-12-21': 100, '2026-12-22': 900 });
assert.deepEqual(series('NSE Stocks Change %', 'stock:SCOM'), { '2026-12-21': 0.625, '2026-12-22': 1.3975 });
assert.equal(cat('stock:KPLC'), undefined); assert.equal(cat('stock:NEWL')[1], 'New Listing'); // only shares the site lists
assert.deepEqual(series('NSE Indices', 'index:NASI'), { '2010-01-04': 71, '2010-01-05': 72, '2026-12-21': 230.1, '2026-12-22': 231.59 });
assert.deepEqual(series('NSE Indices', 'index:NSEBANKING'), { '2026-12-22': 274 });
const a = series('World Stocks', 'q:AAPL'); assert.equal(Object.keys(a)[0], '2010-01-01'); assert.ok(a['2026-12-21'] >= 200 && a['2026-12-18'] >= 200); assert.equal(a['2026-12-22'], undefined, 'New York is still open');
assert.deepEqual([cat('q:AAPL')[9], cat('q:AAPL')[10], cat('q:AAPL')[11]], ['yes', '2010-01-01', '2026-12-21']);
assert.equal(series('Crypto', 'crypto:BTC')['2026-12-21'], 100); assert.ok(!sheets.Crypto.v[1].includes('crypto:HYPE'), 'wrong instrument refused');
assert.equal(series('World Indices', 'q:000300.SS')['2010-01-04'], 3500);
assert.deepEqual([series('CBK Rates', 'cbk:tbill91'), series('CBK Monthly', 'cbk:remittances'), series('CBK Monthly', 'cbk:tradeBalance'), series('GDP Quarterly', 'cbk:gdp')], [{ '2026-12-21': 8.7493 }, { '2026-10': 411.3 }, { '2026-09': -147.5 }, { '2026-Q2': 4.9 }]);
assert.deepEqual(series('CBK Exchange Rates', 'fx:USD'), { '2026-12-22': 130.35 });
assert.deepEqual(sheets['Bond Auctions'].v.slice(1), [['2026-04-06', 'FXD1/2018/025', 'KE5', 25, 13219.3, '2043-05-25', 13.4, 12.9872]]);
Object.keys(sheets).filter((k) => !/Cat|Bond/.test(k)).forEach(sorted);
assert.deepEqual(triggers, Array(4).fill('historyVaultUpdate'));

// second run on the same data: nothing changes, only recent prices are asked for
asked = []; writes = 0; log = ctx.historyVaultUpdate(); assert.ok(asked.every(([, d]) => d > '2026-11-01')); assert.match(log.at(-1), / 0 values changed/); assert.ok(writes < 40, `${writes} rows written`);
// the next day: one more row per worksheet, not a rewrite
now += DAY; writes = 0; ctx.historyVaultUpdate(); assert.ok(series('World Stocks', 'q:AAPL')['2026-12-22']); assert.ok(writes < 45, `${writes} rows written`);
// a 4-for-1 split: the whole series is fetched again on the new scale; imported history is never touched
scale = 0.25; asked = []; ctx.historyVaultUpdate(); assert.ok(asked.some(([s, d]) => s === 'AAPL' && d === '2010-01-01'));
assert.ok(Object.values(series('World Stocks', 'q:AAPL')).every((v) => v < 60)); assert.equal(series('World Indices', 'q:000300.SS')['2010-01-04'], 3500); scale = 1;
// a write cut short is repaired by the next run
cat('q:AAPL')[9] = ''; failWrites = 1; log = ctx.historyVaultUpdate(); assert.ok(log.some((x) => /FAILED/.test(x))); assert.equal(props.HV_OPEN, 'World Stocks'); assert.ok(triggers.includes('historyVaultRetry'));
ctx.historyVaultRetry(); assert.equal(props.HV_OPEN, undefined); sorted('World Stocks'); assert.ok(Object.values(series('World Stocks', 'q:AAPL')).every((v) => v >= 200)); assert.ok(!triggers.includes('historyVaultRetry'));
// web app
const T = ctx.doGet({ parameter: { v: 'tab', name: 'NSE Indices', from: '2026-12-01' } }); assert.deepEqual([T.d, T.c[T.ids.indexOf('index:NASI')]], [['2026-12-21', '2026-12-22'], [230.1, 231.59]]);
assert.equal(ctx.doGet({ parameter: { v: 'tab', name: 'Secrets' } }).ok, false); assert.equal(ctx.doGet({}).series.find((r) => r[0] === 'q:AAPL')[9], 'yes');
assert.deepEqual(vm.runInContext('Object.values(hvClean_({a:10,b:10.1,c:1010,d:10,e:10,f:10,g:10}))', ctx).join(), '10,10.1,,10,10,10,10');
// summer days of futures start at 04:00 UTC while the offset is winter's: Friday 12 June stays Friday
const fut = (ts) => ctx.hvChart_({ chart: { result: [{ meta: { gmtoffset: -18000 }, timestamp: ts.map((d) => Date.parse(d) / 1000), indicators: { quote: [{ close: ts.map(() => 70) }] } }] } }, now);
assert.deepEqual(Object.keys(fut(['2026-06-12T04:00:00Z', '2026-12-11T05:00:00Z', '2026-06-15T13:30:00Z'])), ['2026-06-12', '2026-12-11', '2026-06-15']);
// Yahoo knows only one day of an index: the days the store already has stay
sheets['World Stocks'].v[1].push('q:SHORT'); sheets['World Stocks'].v[0].push('SHORT'); const kept = sheets['World Stocks'].v.slice(2, 12).map((r) => { r[sheets['World Stocks'].v[1].indexOf('q:SHORT')] = 55; return r[0]; });
sheets.Catalogue.v.push(row('q:SHORT', 'World Stocks', 'Yahoo Finance', 'SHORT')); ctx.historyVaultUpdate(); assert.ok(kept.every((d) => series('World Stocks', 'q:SHORT')[d] === 55));
// one-off import of older prices
assert.throws(() => ctx.historyVaultImport()); vm.runInContext("HV.importId = 'x'", ctx); ctx.historyVaultImport(); sorted('NSE Indices');
assert.deepEqual([series('NSE Indices', 'index:NASI')['2009-12-31'], series('NSE Indices', 'index:NASI')['2010-01-04'], series('NSE Indices', 'index:NASI')['2015-09-18'], series('NSE Indices', 'index:NSE25')['2015-09-18']], [70, 71, 150, 200]);
assert.deepEqual([cat('index:NSE25')[7], cat('index:NSE25')[10], cat('index:NASI')[8]], ['LSEG Refinitiv', '2010-01-04', '2026-12-18']);
// one-off corrections: a wrong value is replaced, a missing one filled, one left blank, each logged with the value it replaced
assert.throws(() => ctx.historyVaultCorrect()); vm.runInContext("HV.fixUrl = 'https://x/fixes.json'", ctx);
fixes = { rows: [['NSE Indices', 'index:NASI', '2010-01-04', 71.5, 'src', 'why'], ['NSE Indices', 'index:NASI', '2010-01-05', '', 'src', 'why'], ['NSE Indices', 'index:NASI', '2012-05-02', 80, 'src', 'why'], ['NSE Indices', 'index:NASI', '2015-09-18', 150, 'src', 'same']], marks: { 'index:NASI': ['NSE price lists', '2026-12-09'] } };
assert.equal(ctx.historyVaultCorrect(), 3); sorted('NSE Indices');
{ const s = series('NSE Indices', 'index:NASI'); assert.deepEqual([s['2010-01-04'], s['2010-01-05'], s['2012-05-02'], s['2026-12-22']], [71.5, undefined, 80, 231.59]); }
assert.deepEqual(sheets.Corrections.v.slice(1).map((r) => r.slice(1, 6)), [['NSE Indices', 'index:NASI', '2010-01-04', 71, 71.5], ['NSE Indices', 'index:NASI', '2010-01-05', 72, ''], ['NSE Indices', 'index:NASI', '2012-05-02', '', 80]]);
assert.equal(cat('index:NASI')[8], '2026-12-09'); assert.equal(ctx.historyVaultCorrect(), 0); assert.equal(sheets.Corrections.v.length, 4);
fixes.rows[0][1] = 'index:NONE'; assert.throws(() => ctx.historyVaultCorrect(), /unknown series/);
console.log('history vault: all checks passed');
