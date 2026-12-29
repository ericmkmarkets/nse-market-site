// Market turnover from volumes and closes, and the table of foreign flows typed in from the CMA's reports
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { flowsLate, shapeTurnover, typicalTrade, usualTurnover } from '../scripts/turnover.mjs';
const A = { s: 'A', d: ['2024-01-31', '2026-01-30', '2026-02-02', '2026-02-03'], c: [10, 10, 20, 20], v: [1e6, 1e6, 2e6, null] };
const r = shapeTurnover([A, { s: 'B', d: ['2026-02-02'], c: [5], v: [2e6] }, { s: 'ALP', d: ['2026-02-02'], c: [1], v: [9e9] }], { '2026-02-02': { turnover: 48e6 }, '2026-02-03': { turnover: 12e6 }, '2026-02-04': {} });
assert.deepEqual(r, { d: ['2026-01-30', '2026-02-02', '2026-02-03'], t: [10, 48, 12], m: [['2024-01', 10, 1], ['2026-01', 10, 1], ['2026-02', 30, 2]] });
const { rows } = JSON.parse(readFileSync(new URL('../scripts/data/foreign-flows.json', import.meta.url), 'utf8'));
rows.forEach(([m, net, share], i) => { assert.ok(share > 0 && share < 100 && Math.abs(net) < 20000); if (i) { const [y, k] = rows[i - 1][0].split('-').map(Number); assert.equal(m, new Date(Date.UTC(y, k, 1)).toISOString().slice(0, 7), `${m} follows ${rows[i - 1][0]}`); } });
// quarter totals as the reports print them (rounded there)
for (const [m, sum] of [['2022-04', -10896], ['2022-10', -4870], ['2023-01', -13930], ['2023-07', -3540], ['2024-01', -2228], ['2024-04', 2978], ['2024-10', -16639.15], ['2025-07', -3838], ['2025-10', -4620], ['2026-01', -8783], ['2026-04', -1203], ['2026-07', -5668]]) { const i = rows.findIndex((x) => x[0] === m); assert.ok(Math.abs(rows.slice(i, i + 3).reduce((a, x) => a + x[1], 0) - sum) <= 1.5, m); }
assert.equal(flowsLate([['2026-09']], '2026-12-23'), null); assert.equal(flowsLate([['2026-09']], '2027-02-15'), null); assert.equal(flowsLate([['2026-09']], '2027-03-02'), '2026-12'); assert.equal(flowsLate([['2026-06']], '2026-12-23'), '2026-09');
// a share's normal day: the middle one of its last 20 days with a known volume, in shillings
const T20 = (v, c = v.map(() => 10)) => ({ s: 'A', d: v.map((_, i) => new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10)), c, v });
assert.equal(typicalTrade(T20([9e9, ...Array(19).fill(100), 1e9])), 1000); assert.equal(typicalTrade(T20(Array(24).fill(0))), 0); assert.equal(typicalTrade(T20([1, 2, 3])), null);
assert.equal(typicalTrade(T20([...Array(12).fill(50), null, null])), 500); assert.equal(typicalTrade({ ...T20(Array(12).fill(5)), s: 'ALP' }), null); // priced in dollars
assert.equal(usualTurnover({ d: ['1', '2', '3', '4', '5', '6'], t: [1, 5, 3, 4, 2, 900] }, '6'), 3e6); assert.equal(usualTurnover({ d: ['1'], t: [1] }, '1'), null);
console.log('turnover: ok');
