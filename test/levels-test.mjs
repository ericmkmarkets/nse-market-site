// scripts/levels.mjs: split-adjusted price levels for the sector popup. node test/levels-test.mjs
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { adjusted, buildLevels, shapeLevels } from '../scripts/levels.mjs';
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
// a 1-for-10 bonus (CIC, 23 Apr 2025: 3.07 -> 2.91, change column +4.27%) counts, however small the step
c = [...Array(10).fill(3.07), 2.91, ...Array(10).fill(2.91)]; p = chg(c); p[10] = 4.2671; a = adjusted(mk('CIC', c, p)); near(a.rows.at(-1)[1], 1.042671); assert.equal(a.shares.length, 1); near(a.shares[0][1], 1.1);
// a special dividend is not a bonus: KCB on 4 Sep 2025 (53.75 -> 50.50, column -2.42%) and Liberty on 16 Jun 2025 (10.55 -> 10.15, +2.01%) keep their plain move
for (const [x, y, q] of [[53.75, 50.5, -2.4155], [10.55, 10.15, 2.0101]]) { c = [...Array(10).fill(x), y, ...Array(10).fill(y)]; p = chg(c); p[10] = q; a = adjusted(mk('D', c, p)); near(a.rows.at(-1)[1], y / x); assert.deepEqual(a.shares, []); }
// a consolidation (Kenya Airways, 29 Nov 2017) works the other way, and a wrong price between two days says nothing about shares
c = [...Array(10).fill(5.3), 10.35, ...Array(10).fill(10.35)]; p = chg(c); p[10] = -51.1792; near(adjusted(mk('KQ', c, p)).rows.at(-1)[1], 0.488208);
c = [...flat, 1000, ...flat]; p = chg(c); p[11] = 0; assert.deepEqual(adjusted(mk('B', c, p)).shares, []);
assert.deepEqual(adjusted(mk('B', c, p)).bad, [days(11).at(-1)]);
// buildLevels leaves the share-count changes in each stock's own file, for the pages that read it
const dir = await mkdtemp(join(tmpdir(), 'lv-')); c = [...Array(10).fill(3.07), 2.91, ...Array(10).fill(2.91)]; p = chg(c); p[10] = 4.2671;
await writeFile(join(dir, 'index.json'), JSON.stringify({ symbols: [{ s: 'CIC' }, { s: 'E' }] })); await writeFile(join(dir, 'CIC.json'), JSON.stringify(mk('CIC', c, p))); await writeFile(join(dir, 'E.json'), JSON.stringify(mk('E', flat)));
await buildLevels(dir); const read = async (s) => JSON.parse(await readFile(join(dir, `${s}.json`), 'utf8')); assert.deepEqual((await read('E')).k, []); assert.equal((await read('E')).bad, undefined); const ck = (await read('CIC')).k; assert.equal(ck.length, 1); assert.equal(ck[0][0], days(11).at(-1)); near(ck[0][1], 1.1);
console.log('levels: all checks passed');
