// Risk and return figures on made-up prices whose answers are known
import assert from 'node:assert/strict';
import '../site/assets/js/metrics.js';
const M = globalThis.MPMetrics; const near = (a, b, d, m) => assert.ok(Math.abs(a - b) <= d, `${m || ''} ${a} vs ${b}`);
const DAY = 864e5; const fridays = Array.from({ length: 270 }, (_, i) => new Date(Date.parse('2021-10-15') + i * 7 * DAY).toISOString().slice(0, 10));
const move = (i) => 0.02 * Math.sin(i * 1.7) + 0.001; const run = (f) => { let v = 100; return fridays.map((_, i) => (i ? (v *= 1 + f(i)) : v)); };
const idx = run(move); const s = { TWICE: { i: 0, v: run((i) => 2 * move(i)) }, SAME: { i: 0, v: idx }, FLAT: { i: 0, v: idx.map(() => 50) }, NEW: { i: 200, v: idx.slice(200) }, LUMP: { i: 0, v: idx.map((_, i) => (i < 100 ? 10 : i < 120 ? 5 : 20)) } };
const levels = { d: fridays, s }; const index = { d: fridays, c: idx }; const bill = { d: fridays, c: fridays.map(() => 8) };
const divs = M.dividends([{ s: 'FLAT', k: 'dividend', type: 'Final', amt: 5, cur: 'KES', books: '2026-06-05' }, { s: 'FLAT', k: 'dividend', type: 'Final', amt: 5, cur: 'KES', books: '2026-06-05' }], { firstDayWithout: (d) => d });
const H = M.build({ levels, index, bill, divs });
near(H.risk('SAME', 1).beta, 1, 1e-9); near(H.risk('TWICE', 3).beta, 2, 1e-9); near(H.risk('TWICE', 5).vol, 2 * H.risk('SAME', 5).vol, 1e-9); near(H.risk('TWICE', 1).fit, 1, 1e-9);
near(H.risk(null, 1).vol, H.risk('SAME', 1).vol, 1e-9); assert.equal(H.risk('NEW', 3), null); assert.ok(H.risk('NEW', 1)); assert.equal(H.risk('NOPE', 1), null);
{ const x = H.risk('FLAT', 1); assert.equal(x.thin, true); assert.equal(x.beta, null); assert.equal(x.sharpe, null); assert.equal(H.risk('SAME', 1).thin, false); assert.equal(H.risk(null, 1).thin, false); } // too few trades to measure
const f = H.risk('FLAT', 1); near(f.ret, 10, 0.3); near(f.priceRet, 0, 1e-9); assert.equal(f.traded, 0); near(f.vol, 0, 1e-9); // one dividend of 5 on 50, counted once
near(H.risk('LUMP', 5).fall, -50, 1e-9); near(H.risk('SAME', 1).rf, 8, 1e-9);
// Sharpe by hand
const r = Array.from({ length: 269 }, (_, i) => 2 * move(i + 1)).slice(-52), mu = r.reduce((a, b) => a + b) / 52, sd = Math.sqrt(r.reduce((a, x) => a + (x - mu) ** 2, 0) / 51);
near(H.risk('TWICE', 1).sharpe, (mu * 52 - 0.08) / (sd * Math.sqrt(52)), 0.02);
// dividends before a 1 for 1 bonus are halved per share as counted today; foreign ones are converted or left out
const d2 = M.dividends([{ s: 'A', k: 'dividend', amt: 4, cur: 'KES', books: '2025-01-10' }, { s: 'A', k: 'bonus', ratio: '1:1', books: '2025-10-13' }, { s: 'A', k: 'dividend', amt: 3, cur: 'KES', books: '2026-01-10' }, { s: 'B', k: 'dividend', amt: 10, cur: 'RWF', books: '2026-01-10' }, { s: 'C', k: 'dividend', amt: 1, cur: 'USD', books: '2026-01-10' }], { firstDayWithout: (d) => d, fx: { RWF: 0.09 } });
assert.deepEqual(d2, { A: [['2025-01-10', 2], ['2026-01-10', 3]], B: [['2026-01-10', 0.8999999999999999]] });
// today's price is added on top, and moves the range
const H2 = M.build({ levels, index, bill, now: { day: '2026-12-16', rows: [{ s: 'FLAT', pct: 10 }] } });
near(H2.change('FLAT', 'w1'), 10, 1e-9); near(H2.since('FLAT', '2026-12-16'), 0, 1e-9); near(H2.since('FLAT', '2026-12-14'), 10, 1e-9); assert.equal(H2.since('NOPE', '2026-12-14'), null); const g = H2.range('FLAT'); near(g.hi, 55, 1e-9); near(g.at, 1, 1e-9); near(g.off, 0, 1e-9); assert.equal(H2.change('NOPE', 'w1'), null);
// "this year" is blank until the new year has a price
{ assert.ok(Number.isFinite(H2.change('FLAT', 'ytd'))); globalThis.MPDays = { yearStart: () => null }; assert.equal(H2.change('FLAT', 'ytd'), null); delete globalThis.MPDays; }
const L = H.lines(['TWICE', 'NEW'], 3); assert.equal(L.dates[0], fridays[200]); assert.equal(L.series[1].v[0], 0);
// one volatility everywhere: the weekly one of the risk table, from the plain daily closes and the share-count changes
{ const ds = [], cs = []; let v = 100; for (let t = Date.parse('2025-06-02'), i = 0; t <= Date.parse('2026-12-23'); t += DAY) if (new Date(t).getUTCDay() % 6) { ds.push(new Date(t).toISOString().slice(0, 10)); v *= 1 + 0.01 * Math.sin(i++ * 2.3); cs.push(v); }
  const lv = { d: ds, s: { X: { i: 0, v: cs } } }; const want = M.build({ levels: lv, index: { d: ds, c: cs }, bill: { d: ds, c: ds.map(() => 8) } }).risk('X', 1).vol;
  near(M.volatility(ds, cs), want, 1e-9, 'plain'); const cut = ds.indexOf('2026-07-15'); near(M.volatility(ds, cs.map((x, i) => (i >= cut ? x / 2 : x)), [['2026-07-15', 2]]), want, 1e-9, 'with a bonus');
  { const gap = (d) => d >= '2026-08-10' && d <= '2026-08-21'; const lv2 = { d: ds, s: { X: { i: 0, v: cs.map((x, i) => (gap(ds[i]) ? cs[ds.indexOf('2026-08-07')] : x)) } } }; // no trade for two weeks: the price stands still
    near(M.volatility(ds.filter((d) => !gap(d)), cs.filter((x, i) => !gap(ds[i]))), M.build({ levels: lv2, index: { d: ds, c: cs }, bill: { d: ds, c: ds.map(() => 8) } }).risk('X', 1).vol, 1e-9, 'two weeks without a trade'); }
  assert.equal(M.volatility(ds.slice(0, 60), cs.slice(0, 60)), null);
  near(M.sharesFactor([['2026-01-05', 2], ['2026-07-15', 1.1]], '2026-01-05', '2026-12-01'), 1.1, 1e-9); near(M.sharesFactor([['2026-01-05', 2], ['2026-07-15', 1.1]], '2026-01-04', '2026-12-01'), 2.2, 1e-9); assert.equal(M.sharesFactor(undefined, '2026-01-04', '2026-12-01'), 1); }
console.log('metrics: ok');
