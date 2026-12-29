// The Historical prices section: change over a week, a month or the whole range allows for bonus issues
import assert from 'node:assert/strict';
globalThis.window = globalThis; globalThis.MP_CONFIG = {};
await import('../site/assets/js/metrics.js'); await import('../site/assets/js/history.js');
const { _shape: shape, _summary: summary } = globalThis.MPHistory; const near = (a, b, m) => assert.ok(Math.abs(a - b) < 0.01, `${m || ''} ${a} vs ${b}`);
// Kenya Re, June 2024: one bonus share for each share on 26 June, the price halves
const j = { s: 'KNRE', sec: 'Insurance', d: ['2024-05-31', '2024-06-14', '2024-06-21', '2024-06-25', '2024-06-26', '2024-06-28', '2024-07-31'], c: [2.5, 2.6, 2.8, 2.83, 1.43, 1.45, 1.5], p: [null, 4, 7.69, 1.07, 1.0601, 1.4, 3.45], v: [1, 1, 1, 1, 1, 1, 1], k: [['2024-06-26', 2]] };
const M = shape(j, '2024-05-31', '2024-07-31', 'M'); assert.deepEqual(M.map((r) => r.close), [2.5, 1.45, 1.5]); near(M[1].chg, 16, 'June'); near(M[2].chg, 3.4483, 'July'); assert.equal(M[0].chg, null);
const W = shape(j, '2024-06-14', '2024-06-28', 'W'); near(W.at(-1).chg, (1.45 * 2 / 2.8 - 1) * 100, 'week of the bonus'); near(W[0].chg, 4, 'first week, from the close before the range');
assert.deepEqual(shape(j, '2024-06-25', '2024-06-26', 'D').map((r) => r.chg), [1.07, 1.0601]); // daily figures come from the sheet
const noColumn = { ...j, p: j.p.map(() => null) }; near(shape(noColumn, '2024-06-25', '2024-06-26', 'D')[1].chg, (1.43 * 2 / 2.83 - 1) * 100);
for (const f of ['D', 'W', 'M']) { const [s] = summary([{ s: 'KNRE', rows: shape(j, '2024-05-31', '2024-07-31', f) }]); near(s.chg, 20, f); assert.equal(s.firstClose, 2.5); assert.equal(s.lastClose, 1.5); }
// no bonus, or a file written before the list existed: the plain change
const { k, ...plain } = j; near(shape(plain, '2024-05-31', '2024-07-31', 'M')[2].chg, 3.4483);
console.log('history page test passed');
