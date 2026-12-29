// What the home page says about the market: the headline, each share's push on the NASI, the heat map's shapes, the search box.
import assert from 'node:assert/strict';
import '../site/assets/js/market.js';
const M = globalThis.MPMarket; const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} is not ${b}`);
const rows = [
  { s: 'EQTY', p: 80, pct: 25, mc: 500 }, { s: 'KCB', p: 60, pct: -20, mc: 400 }, { s: 'SCOM', p: 33, pct: 0, mc: 900 },
  { s: 'DNTE', p: 60, pct: 9, mc: 1e6 }, { s: 'NEWB', p: 5, pct: 3 }, { s: 'SKL', p: 9, pct: 50, mc: 0.3 },
];
const day = '2026-12-29';

// ---- each share's push, in index points: 400 to 500 is +100, 500 to 400 is -100, out of 1,800.2 the day before
const nasi = { name: 'NASI', level: 100.0055, pct: 0.0055, asOf: day };
const e = M.effects(rows, nasi, day);
near(e.list.find((x) => x.s === 'EQTY').pts, 100 / 1800.2 * 100, 1e-3); near(e.list.find((x) => x.s === 'KCB').pts, -100 / 1800.2 * 100, 1e-3);
assert.equal(e.list[0].s, 'EQTY'); assert.equal(e.list.some((x) => x.s === 'DNTE' || x.s === 'NEWB'), false); // a receipt valued as its whole parent, and a share with no value
assert.equal(e.actual.toFixed(4), '0.0055'); assert.equal(e.live, false);
assert.equal(M.effects(rows, { ...nasi, level: 103, pct: 3 }, day), null);        // the parts do not add up to the index: say nothing
assert.equal(M.effects(rows, { ...nasi, asOf: '2026-12-28' }, day).live, true);   // prices of today on yesterday's close
assert.equal(M.effects(rows, { ...nasi, asOf: '2026-12-22' }, day, '2026-12-28'), null); // an older index close than the last trading day cannot be the base
assert.equal(M.effects([], nasi, day), null); assert.equal(M.effects(rows, undefined, day), null);

// ---- the headline leads with the index and what moved it, not with a tiny share's jump
const name = (s) => ({ EQTY: 'Equity', KCB: 'KCB', ABSA: 'Absa', SBIC: 'Stanbic', SKL: 'Shri Krishana Overseas' }[s] || s);
const big = [{ s: 'EQTY', p: 80, pct: 3, mc: 300 }, { s: 'SBIC', p: 9, pct: 2, mc: 100 }, { s: 'ABSA', p: 30, pct: -1.5, mc: 150 }, { s: 'SCOM', p: 33, pct: 0, mc: 450 }, { s: 'SKL', p: 9, pct: 5.8, mc: 0.1 }];
const move = M.effects(big, { name: 'NASI', level: 100, pct: 0, asOf: day }, day)?.sum ?? 0.86; const idx = { name: 'NASI', level: 235.56, pct: move, asOf: day };
const say = (o) => M.headline({ rows: big, index: idx, day, name, ...o });
assert.match(say({}), /^The NASI rose 0\.\d\d% to 235\.56, lifted by Equity and Stanbic\.$/); assert.doesNotMatch(say({}), /Shri/);
const fall = big.map((r) => ({ ...r, pct: -r.pct })); assert.match(M.headline({ rows: fall, index: { ...idx, pct: -0.87 }, day, name }), /^The NASI fell 0\.87% to 235\.56, pulled down by Equity and Stanbic\.$/);
assert.match(M.headline({ rows: big, index: { ...idx, pct: 0.001 }, day, name }), /^The NASI ended almost unchanged at 235\.56/);
assert.equal(say({ open: true, index: { ...idx, asOf: '2026-12-28' } }), '3 NSE stocks are up and 1 is down. Equity is lifting the market most.');
assert.equal(M.headline({ rows: big.map(({ mc, ...r }) => r), index: null, day, name }), '3 NSE stocks rose and 1 fell at the last close.');
assert.equal(M.headline({ rows: [], name }), 'Waiting for NSE prices');

// ---- the heat map: areas follow market value, nothing overlaps, the whole box is used
const boxes = M.treemap([{ k: 'a', v: 6 }, { k: 'b', v: 6 }, { k: 'c', v: 4 }, { k: 'd', v: 3 }, { k: 'e', v: 2 }, { k: 'f', v: 2 }, { k: 'g', v: 1 }], 600, 400);
near(boxes.reduce((a, b) => a + b.w * b.h, 0), 240000, 1e-3); for (const b of boxes) near(b.w * b.h, 10000 * { a: 6, b: 6, c: 4, d: 3, e: 2, f: 2, g: 1 }[b.k], 1e-3);
for (const b of boxes) { assert.ok(b.x >= -1e-9 && b.y >= -1e-9 && b.x + b.w <= 600.001 && b.y + b.h <= 400.001); assert.ok(Math.max(b.w / b.h, b.h / b.w) < 4); }
for (const a of boxes) for (const b of boxes) if (a !== b) assert.ok(a.x + a.w <= b.x + 1e-6 || b.x + b.w <= a.x + 1e-6 || a.y + a.h <= b.y + 1e-6 || b.y + b.h <= a.y + 1e-6);
assert.deepEqual(M.treemap([], 600, 400), []); assert.deepEqual(M.treemap([{ k: 'a', v: 0 }], 600, 400), []);
// shares too small to read go to the row underneath; so do those with no value and the receipt
const h = M.heat([...big.map((r) => ({ ...r, sec: r.s === 'SCOM' ? 'Telecommunication' : 'Banking' })), { s: 'DNTE', sec: 'Banking', p: 1, pct: 1, mc: 1e9 }, { s: 'NEWB', sec: 'Banking', p: 1, pct: 1 }], 1000, 560, 2400);
assert.deepEqual(h.sectors.map((s) => s.k), ['Banking', 'Telecommunication']); assert.deepEqual(h.small.map((r) => r.s), ['SKL', 'NEWB', 'DNTE']);
near(h.sectors.reduce((a, s) => a + s.w * s.h, 0), 560000, 1e-3); assert.equal(h.sectors[0].tiles.length, 3);

// ---- the search box: ticker first, then names, then bonds and pages
const list = [{ t: 'SCOM', n: 'Safaricom', k: 'share' }, { t: 'SCBK', n: 'Standard Chartered Kenya', k: 'share' }, { t: 'SCAN', n: 'WPP Scangroup', k: 'share' }, { t: 'FXD1/2024/010', n: 'Treasury bond, due 2034', k: 'bond' }, { t: '', n: 'Economy and FX', k: 'page' }];
const hit = (q) => M.find(list, q).map((x) => x.t || x.n);
assert.deepEqual(hit('sc'), ['SCOM', 'SCBK', 'SCAN']); assert.deepEqual(hit('chart'), ['SCBK']); assert.deepEqual(hit('safa'), ['SCOM']); assert.deepEqual(hit('2024/010'), ['FXD1/2024/010']); assert.deepEqual(hit('fxd1 2024'), ['FXD1/2024/010']); assert.deepEqual(hit('econ'), ['Economy and FX']); assert.deepEqual(hit(' '), []); assert.deepEqual(hit('zzz'), []);
console.log('market: ok');
