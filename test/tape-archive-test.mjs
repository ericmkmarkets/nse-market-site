// Runs apps-script/TapeArchive.gs on an in-memory workbook that, like Google's, turns date-like text into dates unless the cell is text.
import assert from 'node:assert/strict'; import vm from 'node:vm'; import { readFileSync } from 'node:fs';
let now = Date.parse('2026-12-30T19:00:00Z'), step = 0, spoil = 0; const files = new Map(), props = {}; let triggers = [], locked = 0, asked = 0; const logs = [];
const blank = (x) => x === '' || x == null;
class Sheet {
  constructor(n) { this.name = n; this.v = []; this.f = []; this.mr = 1000; this.mc = 26; }
  setName(n) { this.name = n; } getName() { return this.name; } getMaxRows() { return this.mr; } getMaxColumns() { return this.mc; } setFrozenRows() {}
  getLastRow() { let n = this.v.length; while (n && !this.v[n - 1]?.some((x) => !blank(x))) n--; return n; }
  insertRowsAfter(a, n) { this.mr += n; } deleteColumns(a, n) { this.mc -= n; } deleteRows(a, n) { assert(locked, 'the live prices must wait'); this.v.splice(a - 1, n); this.f.splice(a - 1, n); this.mr -= n; }
  getRange(r, c, h = 1, w = 1) {
    assert(r + h - 1 <= this.mr && c + w - 1 <= this.mc && h > 0, `outside ${r},${c},${h},${w}`); const S = this; now += step;
    const g = { getValues: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => S.v[r - 1 + i]?.[c - 1 + j] ?? '')), getValue: () => S.v[r - 1]?.[c - 1] ?? '',
      getNumberFormats: () => Array.from({ length: h }, (_, i) => Array.from({ length: w }, (_, j) => S.f[r - 1 + i]?.[c - 1 + j] ?? 'General')),
      setNumberFormats: (a) => { a.forEach((x, i) => x.forEach((y, j) => { (S.f[r - 1 + i] ||= [])[c - 1 + j] = y; })); return g; }, setFontWeight: () => g,
      setValues: (a) => { assert.equal(a.length, h); a.forEach((x, i) => x.forEach((y, j) => { const t = S.f[r - 1 + i]?.[c - 1 + j] === '@'; let z = t && !blank(y) ? String(y) : y; if (!t && typeof y === 'string' && /^\d{4}-\d\d-\d\d /.test(y)) z = new Date(`${y.replace(' ', 'T')}Z`); if (spoil && r > 1 && i === 3 && j === 5) { spoil--; z = -1; } (S.v[r - 1 + i] ||= [])[c - 1 + j] = z; })); return g; } }; return g;
  }
}
class Book { constructor(n) { this.n = n; this.id = `id${files.size}`; this.s = [new Sheet('Sheet1')]; files.set(this.id, this); } getId() { return this.id; } getSheets() { return this.s; } getSheetByName(n) { return this.s.find((x) => x.name === n) || null; } getSpreadsheetTimeZone() { return 'Africa/Nairobi'; } setSpreadsheetTimeZone(z) { this.z = z; } }
const live = new Book('live'); live.s[0].setName('An_Live_Trades'); const tab = live.s[0]; tab.mc = 10; tab.mr = 100000;
const eat = (d, f) => { const s = new Date(+d + 3 * 3600e3).toISOString(); return f === 'yyyy-MM' ? s.slice(0, 7) : s.slice(0, 10); };
class D extends Date { constructor(...a) { super(...(a.length ? a : [now])); } static now() { return now; } static [Symbol.hasInstance](x) { return Object.prototype.toString.call(x) === '[object Date]'; } }
const trig = (fn) => { const b = {}; for (const k of ['timeBased', 'everyDays', 'atHour', 'inTimezone', 'after']) b[k] = () => b; b.create = () => { triggers.push(fn); }; return b; };
const ctx = vm.createContext({ console, JSON, Math, Object, String, Number, Date: D, log_: (l, s) => logs.push(s),
  SpreadsheetApp: { getActive: () => live, create: (n) => new Book(n), openById: (i) => files.get(i), flush() {}, getUi() { throw new Error('no page'); } }, Utilities: { formatDate: (d, z, f) => { asked++; return eat(d, f); } },
  LockService: { getUserLock: () => ({ tryLock: () => true, releaseLock() {} }), getScriptLock: () => ({ tryLock: () => { locked++; return true; }, releaseLock() { locked--; } }) },
  PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => { props[k] = String(v); }, deleteProperty: (k) => { delete props[k]; } }) },
  ScriptApp: { newTrigger: trig, getProjectTriggers: () => triggers.map((f) => ({ getHandlerFunction: () => f })), deleteTrigger: (t) => { triggers.splice(triggers.indexOf(t.getHandlerFunction()), 1); } } });
vm.runInContext(readFileSync(new URL('../apps-script/TapeArchive.gs', import.meta.url), 'utf8'), ctx); const run = (f) => JSON.parse(JSON.stringify(vm.runInContext(`${f}()`, ctx)));

const head = ['Observed At (EAT)', 'Trade ID', 'Transaction Time', 'Symbol', 'Security Name', 'Price', 'Quantity', 'Net Change', 'Sub-Book', 'Source Key'];
const add = (day, n) => { for (let i = 0; i < n; i++) { const r = tab.getLastRow(); tab.v[r] = [new Date(Date.parse(`${day}T06:30:00Z`) + i * 1000), i % 3 ? '' : `0${i}`, `${day} 09:30:${String(i % 60).padStart(2, '0')}`, 'SCOM', 'Safaricom', 30 + (i % 7) / 20, 100 * i, i % 2 ? -0.05 : '', 'NORMAL', `${day}|${i}`]; tab.f[r] = ['yyyy-mm-dd HH:mm:ss "EAT"', ...Array(9).fill('General')]; } };
tab.v[0] = head; add('2026-11-17', 12000); add('2026-11-30', 9000); add('2026-12-01', 4000); add('2026-12-29', 3000); const before = JSON.stringify(tab.v);

// a run that is too short carries on by itself; a damaged block is copied again
step = 60000; spoil = 1; let log = run('tapeInstall'); assert.match(log[0], /2026-11: \d+ of 21000 copied/); assert.deepEqual([...triggers].sort(), ['tapeArchive', 'tapeArchiveMore']);
for (let i = 0; i < 12 && triggers.includes('tapeArchiveMore'); i++) log = run('tapeArchiveMore'); step = 0; now = Date.parse('2026-12-30T19:00:00Z');
assert.deepEqual(log, ['2026-11: 21000 trades copied and checked']); assert.deepEqual(triggers, ['tapeArchive']);
const nov = [...files.values()].find((b) => b.n === 'NSE live trades 2026-11'); const got = nov.getSheetByName('An_Live_Trades'); assert.equal(got.getLastRow(), 21001); assert.equal(JSON.stringify(got.v.slice(0, 21001)), JSON.stringify(tab.v.slice(0, 21001))); assert.equal(files.size, 2, 'December is not over: no file yet'); assert.equal(nov.z, 'Africa/Nairobi');
assert.equal(JSON.stringify(tab.v), before, 'the live tab is untouched'); assert.deepEqual(run('tapeArchive'), ['nothing new']);
// its owner allowed it on 31 December 2026; the property can still stop it, and the month has to be old enough
props.TAPE_MAY_CLEAR = 'no'; now = Date.parse('2027-01-20T19:00:00Z'); assert.deepEqual(run('tapeArchive'), ['2026-12: 7000 trades copied and checked']); assert.equal(tab.getLastRow(), 28001);
delete props.TAPE_MAY_CLEAR; now = Date.parse('2027-01-10T19:00:00Z'); assert.deepEqual(run('tapeArchive'), ['nothing new']); assert.equal(tab.getLastRow(), 28001);
// a copy that was changed since is a reason to stop
now = Date.parse('2027-01-20T19:00:00Z'); props.TAPE_DAY_START = '2027-01-20|28002|id0'; const was = got.v[500][5]; got.v[500][5] = 1; assert.throws(() => run('tapeArchive'), /no longer matches/); assert.equal(tab.getLastRow(), 28001); got.v[500][5] = was;
assert.deepEqual(run('tapeArchive'), ['2026-11: 21000 trades removed from the live tab, copy checked']); assert.equal(tab.getLastRow(), 7001); assert.equal(tab.v[0][0], head[0]); assert.equal(eat(tab.v[1][0]), '2026-12-01'); assert.equal(props.TAPE_DAY_START, undefined); assert.equal(locked, 0);
now = Date.parse('2027-03-01T19:00:00Z'); assert.deepEqual(run('tapeArchive'), ['nothing new'], 'the last month in the tab stays'); assert.equal(tab.getLastRow(), 7001);
// trades out of order: stop rather than guess
add('2026-11-20', 1); assert.throws(() => run('tapeArchive'), /not in order/);
// every call to Google's date formatter costs about a millisecond, and the tab holds hundreds of thousands of trades
assert(asked < 50, `${asked} calls to formatDate`);
// the month is Nairobi's: 21:00 UTC is midnight there
assert.equal(vm.runInContext("taMonth_(new Date(Date.UTC(2026, 10, 30, 20, 59))) + taMonth_(new Date(Date.UTC(2026, 10, 30, 21, 0)))", ctx), '2026-112026-12');
console.log('trade archive: ok');
