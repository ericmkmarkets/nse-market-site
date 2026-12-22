// scripts/levels.mjs: split-adjusted price levels for the sector popup. node test/levels-test.mjs
import assert from 'node:assert/strict';
import { adjusted, shapeLevels } from '../scripts/levels.mjs';
const days = (n, from = '2026-01-05') => { const o = []; for (let t = Date.parse(from); o.length < n; t += 864e5) if (new Date(t).getUTCDay() % 6) o.push(new Date(t).toISOString().slice(0, 10)); return o; };
const chg = (c) => c.map((x, i) => (i ? +((x / c[i - 1] - 1) * 100).toFixed(4) : null));
const mk = (s, c, p = chg(c), from) => ({ s, d: days(c.length, from), c, p });
const near = (a, b) => assert(Math.abs(a - b) < 1e-3, `${a} is not ${b}`);
const flat = Array(10).fill(100);
// a 2-for-1 split: price halves, the change column says +1%
let c = [...flat, 50.5, ...Array(10).fill(50.5)], p = chg(c); p[10] = 1;
let a = adjusted(mk('A', c, p)); near(a.rows.at(-1)[1], 1.01); assert.equal(a.jumps.length, 0);
// a wrong price for one day and a price of -1 leave no trace
c = [...flat, 500, ...flat]; near(adjusted(mk('B', c)).rows.at(-1)[1], 1); assert.equal(adjusted(mk('B', c)).rows.length, 20);
c = [...flat, -1, ...flat]; near(adjusted(mk('B', c)).rows.at(-1)[1], 1);
// a real jump stays and is listed
c = [...flat, 160, ...Array(10).fill(160)]; a = adjusted(mk('C', c)); near(a.rows.at(-1)[1], 1.6); assert.deepEqual(a.jumps, [[days(11).at(-1), 60]]);
// levels: scaled to the last close, carried over missing days, later listings start later, old days thinned to week and month ends
const long = Array.from({ length: 700 }, (_, i) => 50 + i / 10); const late = mk('L', [10, 11, 12], undefined, '2026-08-03');
const L = shapeLevels([mk('X', long, undefined, '2024-01-01'), late]);
near(L.s.X.v.at(-1), 119.9); near(L.s.X.v[0], 50); assert.equal(L.s.X.v.length, L.d.length); assert(L.s.L.i > 0 && L.s.L.i + L.s.L.v.length === L.d.length); near(L.s.L.v.at(-1), 12);
assert(L.d.includes('2024-01-31') && L.d.includes('2024-01-05') && !L.d.includes('2024-01-09')); assert(L.d.length < 420);
console.log('levels: all checks passed');
