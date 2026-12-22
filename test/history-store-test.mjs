// Runs apps-script/HistoryStore.gs against a small in-memory spreadsheet and a fake Yahoo. node test/history-store-test.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const DAY = 864e5; let now = Date.parse('2026-12-21T16:00:00Z');
const iso = (t) => new Date(t).toISOString().slice(0, 10);
class Sheet {
  constructor(name, v = []) { this.name = name; this.v = v; this.mr = 1000; this.mc = 26; }
  getLastRow() { let n = this.v.length; while (n && !this.v[n - 1].some((x) => x !== '' && x != null)) n--; return n; }
  getLastColumn() { return Math.max(0, ...this.v.map((r) => { let n = r.length; while (n && (r[n - 1] === '' || r[n - 1] == null)) n--; return n; })); }
  getMaxRows() { return this.mr; } getMaxColumns() { return this.mc; } getFrozenRows() { return this.fr || 0; } setFrozenRows(n) { this.fr = n; }
  insertRowsAfter(_, n) { this.mr += n; } insertColumnsAfter(_, n) { this.mc += n; }
  getDataRange() { return this.getRange(1, 1, this.getLastRow(), this.getLastColumn()); }
  getRange(r, c, h = 1, w = 1) {
    assert(r >= 1 && h >= 1 && w >= 1 && r + h - 1 <= this.mr && c + w - 1 <= this.mc, `range outside ${this.name}: ${r},${c},${h},${w}`);
    const self = this; const g = {
      getValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => self.v[r - 1 + i]?.[c - 1 + j] ?? '')),
      setValues: (a) => { if (failWrites && r > 400) { failWrites--; throw new Error('Service timed out: Spreadsheets'); } assert.equal(a.length, h); a.forEach((x, i) => { assert.equal(x.length, w); const row = (self.v[r - 1 + i] ||= []); x.forEach((y, j) => { row[c - 1 + j] = y; }); }); return g; },
      clearContent: () => { for (let i = 0; i < h; i++) for (let j = 0; j < w; j++) if (self.v[r - 1 + i]) self.v[r - 1 + i][c - 1 + j] = ''; return g; },
      setNumberFormat: () => g, setFontWeight: () => g,
    }; return g;
  }
}
let failWrites = 0, triggers = [], props = {}, calls = [], scale = {}, down = new Set(['^NYA']);
const sheets = {
  CBK_FX: new Sheet('CBK_FX', [['Date', 'Code', 'Currency', 'Rate', 'Previous', 'Change %'], ['2026-12-21', 'USD', 'US Dollar', 130.35, 130.3, 0.1], ['2026-12-21', 'JPY', 'Jpy (100)', '80.60', 80, 1]]),
  NSE_Indices: new Sheet('NSE_Indices', [['Index', 'Level', 'Change', 'Change %', 'As Of'], ['NASI', '229.50', -1, -0.4, '18 Dec 2026'], ['NSE 20', '4,057.94', 1, 1, '18 Dec 2026'], ['NSE BANK', 100, 1, 1, '05/06/2026']]),
  Ref_Indices: new Sheet('Ref_Indices', [['Refinitiv'], ['Index', 'RIC', 'Level', 'Change %', 'Close date'], ['NASI', '.NASI', 229.51, 0, new Date('2026-12-18T00:00:00Z')], ['NSE20', '.NSE20', '', 0, '']]),
};
const ss = { getSheetByName: (n) => sheets[n] || null, insertSheet: (n) => (sheets[n] = new Sheet(n)), getNumSheets: () => 3, getSpreadsheetTimeZone: () => 'UTC' };
const trig = (fn) => { const b = { timeBased: () => b, everyDays: () => b, atHour: () => b, inTimezone: () => b, after: () => b, create: () => { triggers.push(fn); return {}; } }; return b; };
const price = (s, t) => +((100 + (s.length * 7) % 50) * (1 + 0.1 * Math.sin(t / DAY / 90)) * (scale[s] || 1)).toPrecision(8);
class FakeDate extends Date { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } }
const ctx = vm.createContext({
  console: { log() {} }, JSON, Math, Object, String, Number, encodeURIComponent, isFinite, parseFloat, Date: FakeDate,
  SpreadsheetApp: { getActive: () => ss, flush() {} }, LockService: { getDocumentLock: () => ({ tryLock: () => true, releaseLock() {} }) },
  Utilities: { sleep() {}, formatDate: (d) => iso(d.getTime()) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => { props[k] = v; }, deleteProperty: (k) => { delete props[k]; } }) },
  ScriptApp: { newTrigger: trig, getProjectTriggers: () => triggers.map((f) => ({ getHandlerFunction: () => f })), deleteTrigger: (t) => { triggers.splice(triggers.indexOf(t.getHandlerFunction()), 1); } },
  UrlFetchApp: { fetchAll: (l) => l.map((q) => {
    const s = decodeURIComponent(/chart\/([^?]+)/.exec(q.url)[1]), range = /range=(\w+)/.exec(q.url)[1]; calls.push(`${s} ${range}`); now += tick;
    if (down.has(s)) return { getResponseCode: () => 404, getContentText: () => '' };
    const n = { '1mo': 30, '5y': 1826, '10y': 3652 }[range]; const ts = []; for (let t = Math.floor(now / DAY) * DAY - n * DAY; t <= now; t += DAY) if (new Date(t).getUTCDay() % 6) ts.push(t / 1000 + 14 * 3600);
    return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ chart: { result: [{ meta: { gmtoffset: -18000 }, timestamp: ts, indicators: { quote: [{ close: ts.map((t) => price(s, t * 1000)) }] } }] } }) };
  }) },
});
let tick = 0;
vm.runInContext(readFileSync(new URL('../apps-script/HistoryStore.gs', import.meta.url), 'utf8'), ctx);
const run = (f) => { calls = []; return vm.runInContext(`${f}()`, ctx); };
const col = (s) => { const w = sheets.Hist_World.v; const c = w[0].indexOf(s); return Object.fromEntries(w.slice(1).filter((r) => r[0]).map((r) => [r[0], r[c]])); };
const tidy = () => { const d = sheets.Hist_World.v.slice(1).map((r) => r[0]).filter(Boolean); assert.deepEqual(d, [...new Set(d)].sort(), 'days in order, none twice'); return d; };

// first run is cut short by the time budget, the retry finishes it
tick = 4000; let log = run('historyInstall').join(' | '); console.log(log);
assert.match(log, /still to fetch/); assert.deepEqual(triggers, ['historyStore', 'historyStore', 'historyStoreRetry']);
for (let i = 0; i < 6 && triggers.includes('historyStoreRetry'); i++) { log = run('historyStoreRetry').join(' | '); console.log(log); }
assert.deepEqual(triggers, ['historyStore', 'historyStore']);
tick = 0; const n0 = tidy().length; assert(n0 > 2500 && sheets.Hist_World.v[0].length > 115); assert(col('^GSPC')['2018-03-01'] > 0 && col('AAPL')['2018-03-01'] === '' && col('AAPL')['2023-03-01'] > 0);
assert(!sheets.Hist_World.v[0].includes('^NYA'));
// other tabs
assert.deepEqual(sheets.Hist_CBK_FX.v, [['Date', 'USD', 'JPY'], ['2026-12-21', 130.35, 80.6]]);
assert.deepEqual(sheets.Hist_NSE_Index.v, [['Date', 'NASI', 'NSE 20'], ['2026-12-18', 229.51, 4057.94]]);
// an ordinary day: one short request per series, new days appended, old rows untouched
now += 3 * DAY; sheets.CBK_FX.v[1][0] = sheets.CBK_FX.v[2][0] = '2026-12-24'; const old = JSON.stringify(sheets.Hist_World.v.slice(0, 2000)); log = run('historyStore').join(' | '); console.log(log);
assert(calls.every((c) => / 1mo$/.test(c))); assert(tidy().length > n0); assert.equal(JSON.stringify(sheets.Hist_World.v.slice(0, 2000)), old); assert.equal(sheets.Hist_CBK_FX.v.length, 3);
// 10-for-1 split: the whole column is rebuilt on the new scale; a write that times out for good is repaired by the next run
const before = col('AAPL')['2024-03-01']; scale.AAPL = 0.1; failWrites = 4; now += DAY; log = run('historyStore').join(' | '); console.log(log);
assert.match(log, /Hist_World FAILED/); assert(triggers.includes('historyStoreRetry')); log = run('historyStoreRetry').join(' | '); console.log(log); tidy();
const a = Object.values(col('AAPL')).filter((x) => x > 0); assert(Math.max(...a) / Math.min(...a) < 2, 'one price scale'); assert(Math.abs(col('AAPL')['2024-03-01'] / before - 0.1) < 1e-6);
console.log('history store test passed');
