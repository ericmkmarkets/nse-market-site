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

// ---- how long a sale takes, when a fifth of a normal day's trade is yours
assert.equal(M.sellDays(100000, 5e6), 1); assert.equal(M.sellDays(100000, 500000), 1); assert.equal(M.sellDays(100000, 100000), 5); assert.equal(M.sellDays(100000, 0), Infinity); assert.equal(M.sellDays(100000, null), null);
assert.equal(M.sellText(1), 'Within a day'); assert.equal(M.sellText(5), 'About 5 days'); assert.equal(M.sellText(48), 'About 10 weeks'); assert.equal(M.sellText(700), 'Over a year'); assert.equal(M.sellText(Infinity), 'Hardly trades'); assert.equal(M.sellText(null), '');

// ---- the day in a few sentences, each from a rule
const S = { rows: [{ s: 'SCOM', sec: 'Telecommunication', p: 30, pct: 0, mc: 900, vol: 1e6 }, ...['EQTY', 'KCB', 'ABSA'].map((x, i) => ({ s: x, sec: 'Banking', p: 50, pct: i + 1, mc: 100, vol: 1000 })), ...['BAT', 'EABL', 'UNGA'].map((x) => ({ s: x, sec: 'Manufacturing & Allied', p: 10, pct: -1, mc: 100, vol: 10 }))],
  day, name: (x) => x, index: { name: 'NASI', level: 104, pct: 1, asOf: day, h: [106, 103, 101, 102, 103, 104] }, market: { asOf: day, turnover: 60e6, usual: 120e6 } };
assert.deepEqual(M.story(S).map((x) => x.text), ['The NASI closed higher for the third day in a row, at its highest in five trading days.', '3 shares rose, 3 fell and 1 did not move.', 'KES 60 m changed hands, 50% less than on a normal day. SCOM alone was 50% of it.', 'Banking shares did best, with an average gain of 2.00%. Manufacturing & Allied shares did worst, down 1.00%.']);
assert.equal(M.story(S).every((x) => x.ref), true);
assert.deepEqual(M.story({ ...S, day: '2026-12-30', open: true }).map((x) => x.text), ['So far 3 shares are up, 3 are down and 1 has not moved.', 'Banking shares are doing best, with an average gain of 2.00%. Manufacturing & Allied shares are doing worst, down 1.00%.']); // yesterday's index and turnover stay out
assert.deepEqual(M.story({ rows: [], day }), []);
assert.match(M.story({ ...S, market: { asOf: day, turnover: 122e6, usual: 120e6 } })[2].text, /^KES 122 m changed hands, about as much as on a normal day\./);
assert.match(M.story({ ...S, index: { ...S.index, h: [106, 103, 105, 104], pct: -1 } })[0].text, /^The NASI closed lower/);

// ---- the days ahead
const F = { tbills: { latest: [{ tenor: 91, date: '2026-12-28', issue: '2,714' }] }, auctions: [{ type: 'switch', saleEnd: '2027-01-11', issues: ['FXD1/2018/015'] }, { type: 'primary', saleEnd: '2027-01-05', issues: ['FXD1/2027/010'] }, { type: 'primary', saleEnd: '2027-01-05', status: 'result', issues: ['X'] }] };
const acts = [{ s: 'KPLC', k: 'dividend', amt: 1.2, cur: 'KES', type: 'Final', books: '2026-11-27', pay: '2026-12-31' }, { s: 'IMH', k: 'dividend', amt: 1.75, cur: 'KES', type: 'Interim', books: '2026-12-15', pay: '2027-01-14' }, { s: 'AAA', k: 'bonus', books: '2027-01-04' }];
const ahead = M.ahead({ today: '2026-12-30', days: 14, actions: acts, results: [{ s: 'BAT', k: 'fy', d: '2027-01-08' }], fixed: F, bills: () => [{ sale: '2026-12-31' }, { sale: '2027-01-07' }, { sale: '2027-01-14' }], holiday: (k) => (k === '2027-01-01' ? "New Year's Day" : null), name: (x) => x });
assert.deepEqual(ahead.map((x) => `${x.d} ${x.text}`), ['2026-12-31 KPLC pays its final dividend of KES 1.20 a share', '2026-12-31 T-bill auction', "2027-01-01 NSE closed for New Year's Day", '2027-01-04 AAA closes its books for a bonus issue', '2027-01-05 Bond sale closes: FXD1/2027/010', '2027-01-07 T-bill auction', '2027-01-08 BAT results expected, going by last year', '2027-01-11 Bond switch closes: FXD1/2018/015']);
assert.equal(ahead[0].ref, 'stock:KPLC'); assert.equal(ahead[1].to, 'fixed'); assert.deepEqual(M.ahead({ today: '2026-12-30' }), []);

// ---- the data health page: what is late, by the rhythm of each source
const now = Date.parse('2026-12-29T21:30:00Z'); const iso = (h) => new Date(now - h * 3600e3).toISOString(); const holi = (k) => (['2026-12-25', '2026-12-26', '2027-01-01'].includes(k) ? 'x' : null);
const D = { generatedAt: iso(0.1), historyIndex: { last: '2026-12-29' }, disclosures: { checkedAt: iso(2) }, soon: {}, sections: {
  equities: { asOf: '2026-12-29 15:00:00 EAT', feedAsOf: '2026-12-24 12:59:00 EAT', fundamentalsDates: { pe: '2026-12-29', mc: '2026-12-29' }, rows: [{ s: 'A' }, { s: 'B', mc: 1 }] }, market: { asOf: '2026-12-29' }, indices: { rows: [{ name: 'NASI', asOf: '2026-12-29' }] },
  macro: { indicatorsUpdatedAt: iso(1), cbkFx: { asOf: '2026-12-24' } }, fixedIncome: { tbills: { latest: [{ date: '2026-12-28' }] }, auctionsUpdatedAt: iso(1), trades: { to: '2026-12-16' } }, global: { updatedAt: iso(0.5) }, world: { updatedAt: iso(9) }, commodities: { updatedAt: iso(0.5) }, crypto: { updatedAt: iso(0.5) }, fx: { updatedAt: iso(0.5) } } };
const H = (d, t = now) => Object.fromEntries(M.health(d, { now: t, holiday: holi, news: { fetchedAt: iso(1) } }).map((x) => [x.id, x.late]));
assert.deepEqual(H(D), { feed: true, closes: false, indices: false, history: false, ratios: false, shilling: true, bills: false, auctions: false, trades: false, cbk: false, company: false, world: true, global: false, commodities: false, fx: false, crypto: false, news: false });
assert.equal(H({ ...D, sections: { ...D.sections, equities: { ...D.sections.equities, feedAsOf: '2026-12-29 14:59:00 EAT' } } }).feed, false);
assert.equal(H({ ...D, sections: { ...D.sections, macro: { cbkFx: { asOf: '2026-12-24' } } } }, Date.parse('2026-12-28T18:00:00Z')).shilling, false); // the 25th was a holiday, the 26th and 27th a weekend
assert.equal(H({ ...D, sections: { ...D.sections, market: { asOf: '2026-12-28' } } }, Date.parse('2026-12-29T14:00:00Z')).closes, false); // the list comes out in the evening
assert.equal(H({ ...D, sections: { ...D.sections, market: undefined } }).closes, true); assert.ok(M.health({ sections: {} }, { now }).every((x) => x.late));
console.log('market: ok');
