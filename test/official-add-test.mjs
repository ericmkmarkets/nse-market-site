// OfficialClose.gs: a trading day the sheet's own archive missed gets a column from the NSE price list. Run: node test/official-add-test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const D = (k) => new Date(`${k}T00:00:00+03:00`); const key = (d) => new Date(d.getTime() + 3 * 3600e3).toISOString().slice(0, 10);
const filler = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`X${i}`, [1, 1, 1, 1, 1, 1]]));
function run({ now = '2026-12-29', mins = 1150, cols = ['2026-12-23', '2026-12-24'], layout = 'Latest historical value' } = {}) {
  const logs = []; const made = []; let asked = 0;
  const mk = () => {
    const d = [['T', layout, 'c', ...cols.map(D)], ['SCOM', 5, '', ...cols.map(() => 5)], ['NOPE', 7, '', ...cols.map(() => 7)]];
    return { d, getLastRow: () => d.length, getLastColumn: () => d[0].length,
      insertColumnAfter(c) { d.forEach((r) => r.splice(c, 0, '')); },
      getRange: (r, c, h = 1, w = 1) => ({ getValue: () => d[r - 1][c - 1], getValues: () => d.slice(r - 1, r - 1 + h).map((x) => x.slice(c - 1, c - 1 + w)), setValue(v) { d[r - 1][c - 1] = v; },
        setValues(v) { v.forEach((q, i) => q.forEach((z, j) => { d[r - 1 + i][c - 1 + j] = z; })); }, copyFormatToRange(s, a, b) { made.push([c, a, b]); } }) };
  };
  const sh = { P: mk(), V: mk(), C: mk() }; const day = (c, p, v) => ({ url: 'u', rows: { ...filler, SCOM: [c, p, c, c, v, 1] } });
  const days = { '2026-12-23': day(5, 5, 5), '2026-12-24': day(5, 5, 5), '2026-12-28': day(6, 5, 100), '2026-12-29': day(9, 6, 200) };
  const g = vm.createContext({ console, Date, CFG: { SHEETS: { HP: 'P', HV: 'V', HC: 'C' } }, marketState_: () => ({}), nowEAT_: () => ({ key: now, mins }), log_: (l, m) => logs.push(m), ss_: () => ({ getSheetByName: (n) => sh[n] }),
    Utilities: { formatDate: (d) => { asked++; return key(d); }, parseDate: D }, UrlFetchApp: { fetch: () => ({ getResponseCode: () => 200, getContentText: () => JSON.stringify({ days }) }) } });
  vm.runInContext(readFileSync(new URL('../apps-script/OfficialClose.gs', import.meta.url), 'utf8'), g); g.offSync();
  const shape = (s) => s.d.map((r) => r.map((x) => (x instanceof Date ? key(x) : x)));
  return { asked, P: shape(sh.P), V: shape(sh.V), C: shape(sh.C), logs, made, again: () => { const b = JSON.stringify(shape(sh.P)); g.offSync(); assert.equal(JSON.stringify(shape(sh.P)), b); } };
}
let r = run();
assert.deepEqual(r.P, [['T', 'Latest historical value', 'c', '2026-12-23', '2026-12-24', '2026-12-28', '2026-12-29'], ['SCOM', 9, '', 5, 5, 6, 9], ['NOPE', '', '', 7, 7, '', '']]);
assert.deepEqual(r.V[1].slice(-2), [100, 200]); assert.ok(Math.abs(r.C[1].at(-2) - 0.2) < 1e-9 && Math.abs(r.C[1].at(-1) - 0.5) < 1e-9); // a fraction, like the script's own
assert.ok(r.logs.some((m) => /2026-12-28, 2026-12-29/.test(m))); assert.deepEqual(r.made.slice(0, 2), [[5, 6, 6], [6, 7, 7]]); r.again();
assert.deepEqual(run({ mins: 1000 }).P[0].slice(3), ['2026-12-23', '2026-12-24', '2026-12-28']); // today waits: the script's own archive may still add it
assert.deepEqual(run({ cols: ['2026-12-24', '2026-12-29'] }).P[0].slice(3), ['2026-12-24', '2026-12-28', '2026-12-29']); // a gap in the middle, nothing before the first column
assert.deepEqual(run({ layout: 'Price' }).P[0].slice(3), ['2026-12-23', '2026-12-24']); // another layout is left alone
// the live tabs have over 4,000 dated columns and Google's date formatter takes about a millisecond a call: the hourly run hit the six-minute limit
const many = Array.from({ length: 1500 }, (_, i) => key(new Date(Date.UTC(2026, 11, 24 - 1499 + i)))); r = run({ cols: many });
assert.deepEqual(r.P[0].slice(-3), [many.at(-1), '2026-12-28', '2026-12-29']); assert.ok(r.asked < 20, `${r.asked} calls to formatDate`);
console.log('official add test passed');
