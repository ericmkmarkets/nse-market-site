// Google Sheet scripts: the live price feed for the website (SiteFeed.gs) and the start of the year (GlobalMarkets.gs, MktFeeds.gs).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const src = (f) => readFileSync(new URL(`../apps-script/${f}.gs`, import.meta.url), 'utf8');

/** SiteFeed.gs with a small workbook, a cache whose clock can be moved, and a count of sheet reads. */
function feed({ title = 'RAW TABLES from AIB DigiTrader - cleaned and sorted - 2026-12-30 10:00:02 EAT', rows = [['SCOM', '30.00', '0.50', '29.50', '1.69'], ['KCB', '50.00', '0.00', '50.00', '0.00']] } = {}) {
  let t = Date.parse('2026-12-30T10:01:00+03:00'); const store = {}; let reads = 0;
  const tabs = {
    Dashboard: [['Date / time', '2026-12-30 10:01:00 EAT', ''], ['Day status', 'MARKET OPEN NOW', ''], ['Last live pull', '2026-12-30 10:00:02 EAT', ''], ['Feed status', 'OK', '']],
    Sectors: [['Symbol', 'Sector'], ['SCOM', 'Telecommunication'], ['KCB', 'Banking']],
    Raw_Tables: [[title, '', '', '', ''], ['', '', '', '', ''], ['Ticker Prices (2 rows)', '', '', '', ''], ['Symbol', 'Last Price', 'Change', 'Prev Close', 'Change %'], ...rows, ['', '', '', '', '']],
  };
  const sheet = (g) => ({ getLastRow: () => g.length, getRange: (r, c, n, m) => { const cut = () => { reads++; return g.slice(r - 1, r - 1 + n).map((x) => Array.from({ length: m }, (_, i) => x[c - 1 + i] ?? '')); }; return { getDisplayValues: cut, getValues: cut }; } });
  class D extends Date { constructor(...a) { super(...(a.length ? a : [t])); } static now() { return t; } }
  const g = { Date: D, JSON, Math, Object, Array, String, isFinite, parseFloat, console,
    CacheService: { getScriptCache: () => ({ get: (k) => (store[k] && store[k].end > t ? store[k].v : null), put: (k, v, s) => { assert.ok(v.length < 100000, 'the cache takes 100 KB'); store[k] = { v, end: t + s * 1000 }; }, remove: (k) => { delete store[k]; } }) },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({ getSpreadsheetTimeZone: () => 'Africa/Nairobi', getSheetByName: (n) => (tabs[n] ? sheet(tabs[n]) : null) }) },
    Utilities: { formatDate: (d) => d.toISOString().slice(0, 10) }, ContentService: { MimeType: {}, createTextOutput: (x) => ({ x, setMimeType() { return this; } }) } };
  vm.createContext(g); vm.runInContext(src('SiteFeed'), g);
  return { g, tabs, store, tick: (s) => { t += s * 1000; }, reads: () => reads, get: () => JSON.parse(g.doGet({ parameter: { v: 'live' } }).x) };
}
const plain = (x) => JSON.parse(JSON.stringify(x));
{ // without a push it reads the sheet as before, at most every 20 seconds
  const f = feed(); let L = f.get(); assert.equal(L.ok, true); assert.equal(L.equities.asOf, '2026-12-30 10:00:02 EAT');
  assert.deepEqual(L.equities.rows[0], { s: 'SCOM', p: 30, c: 0.5, pc: 29.5, pct: 1.69, sec: 'Telecommunication' });
  const n = f.reads(); f.tick(19); f.get(); assert.equal(f.reads(), n); f.tick(2); f.get(); assert.ok(f.reads() > n);
  assert.ok(!('sectors' in L), 'nothing internal goes out');
}
{ // pushed prices are served at once, although the sheet and the cached answer still have the old ones
  const f = feed(); f.get(); const n = f.reads();
  f.g.siteFeedPush_([['SCOM', 31, 1.5, 29.5, 1.5 / 29.5 * 100], ['KCB', 50, 0, 50, 0], ['NEW', 7, '', '', '']], '2026-12-30 10:01:03 EAT');
  const L = f.get(); assert.equal(f.reads(), n, 'no sheet read'); assert.equal(L.equities.asOf, '2026-12-30 10:01:03 EAT'); assert.equal(L.status.lastPull, '2026-12-30 10:01:03 EAT');
  assert.deepEqual(L.equities.rows, [{ s: 'SCOM', p: 31, c: 1.5, pc: 29.5, pct: 5.0847, sec: 'Telecommunication' }, { s: 'KCB', p: 50, c: 0, pc: 50, pct: 0, sec: 'Banking' }, { s: 'NEW', p: 7, c: null, pc: null, pct: null, sec: 'Unclassified' }]);
  f.g.siteFeedPush_([['SCOM', 32, 2.5, 29.5, 8.47]], '2026-12-30 10:02:03 EAT'); assert.equal(f.get().equities.rows[0].p, 32, 'the next push shows straight away'); assert.equal(f.get().equities.rows.length, 1);
  assert.equal(L.generatedAt, new Date('2026-12-30T10:01:00+03:00').toISOString());
}
{ // while pushes come, the rest of the sheet is read once a minute, not every 20 seconds
  const f = feed(); f.g.siteFeedPush_([['SCOM', 31, 1.5, 29.5, 5.08]], '2026-12-30 10:01:00 EAT'); f.get(); const n = f.reads(); f.tick(50); f.get(); assert.equal(f.reads(), n); f.tick(15); f.get(); assert.ok(f.reads() > n);
}
{ // pushed prices older than the sheet's are ignored; a broken or empty push changes nothing
  const f = feed(); f.g.siteFeedPush_([['SCOM', 1, 1, 1, 1]], '2026-12-30 09:59:00 EAT'); assert.equal(f.get().equities.rows[0].p, 30);
  const e = feed(); e.g.siteFeedPush_([], '2026-12-30 10:05:00 EAT'); assert.equal(e.get().equities.rows.length, 2); e.store.sitefeed_prices = { v: '{oops', end: 9e15 }; assert.equal(e.get().equities.rows.length, 2);
  e.g.siteFeedPush_([['bad symbol!', 1, 1, 1, 1], ['', 2, 2, 2, 2], ['KCB', '', '', '', '']], '2026-12-30 10:05:00 EAT'); assert.deepEqual(e.get().equities.rows.map((r) => r.s), ['KCB']);
}
{ // the JSONP answer and the same percentage check as for the sheet
  const f = feed({ rows: [['SCOM', '30.00', '0.50', '29.50', '9.99']] }); assert.equal(f.get().equities.rows[0].pct, 1.6949);
  assert.match(f.g.doGet({ parameter: { v: 'live', callback: '__mp1' } }).x, /^__mp1\(\{"ok":true/);
}
// year to date: from the last close of the old year, blank until the new year has a price
{ const g = { console, Utilities: { formatDate: (d) => d.toISOString().slice(0, 10) } }; vm.createContext(g); vm.runInContext(src('GlobalMarkets'), g);
  const h = { '2025-12-30': 90, '2026-06-01': 100, '2026-12-30': 110, '2026-12-31': 120 };
  assert.equal(g.gmYearRef_(h, '2026-12-31', '2026-12-31'), 90); assert.equal(g.gmYearRef_(h, '2026-12-31', '2027-01-02'), null); assert.equal(g.gmPct_(120, null), '');
  assert.equal(g.gmYearRef_({ ...h, '2027-01-04': 126 }, '2027-01-04', '2027-01-04'), 120); assert.equal(g.gmYearRef_(h, '', '2027-01-02'), null); }
{ const g = { console, Utilities: { formatDate: (d) => d.toISOString().slice(0, 10) } }; vm.createContext(g); vm.runInContext(src('MktFeeds'), g);
  const p = [['2025-12-31', 90], ['2026-12-31', 120]]; assert.equal(g.mktYearRef_(p, '2026-12-31', '2026-12-31'), 90); assert.ok(Number.isNaN(g.mktYearRef_(p, '2026-12-31', '2027-01-01')));
  assert.equal(g.mktYearRef_([...p, ['2027-01-04', 126]], '2027-01-04', '2027-01-04'), 120); assert.equal(plain(g.mktPct_(120, NaN)), ''); }
// the commodity run holds a lock of its own: with the script lock it would make the minute-by-minute price check skip a turn
{ let script = 0, own = 0; const g = { console, LockService: { getScriptLock: () => { script++; return { tryLock: () => false }; }, getUserLock: () => { own++; return { tryLock: () => false }; } } }; vm.createContext(g); vm.runInContext(src('MktFeeds'), g);
  assert.equal(g.mktRefresh(), 'busy'); assert.deepEqual([script, own], [0, 1]); }
console.log('sheet scripts: all checks passed');
