// dropBadTicks in scripts/assets.mjs: wrong ticks go, real moves stay. node test/bad-ticks-test.mjs
import assert from 'node:assert/strict';
import { dropBadTicks } from '../scripts/assets.mjs';
const run = (id, a) => Object.values(dropBadTicks(id, Object.fromEntries(a.map((v, i) => [new Date(Date.UTC(2020, 0, 1 + i)).toISOString().slice(0, 10), v]))));
const b = [10, 10.1, 10.2, 10, 9.9, 10, 10.1];
assert.deepEqual(run('q:A', [...b, 1010, 1000, 1005, ...b]), [...b, ...b]); // price in cents for three days
assert.deepEqual(run('q:A', [...b, 0.1, ...b]), [...b, ...b]);
assert.deepEqual(run('q:A', [5, ...b, ...b]), [...b, ...b]); // wrong first value
assert.deepEqual(run('fx:NOK', [10, 10, 10.1, 10, 10, 14.1, 10, 10.1, 10, 10, 10]), [10, 10, 10.1, 10, 10, 10, 10.1, 10, 10, 10]);
for (const [id, a] of [
  ['crypto:DOGE', [8, 8.3, 8.2, 7.5, 34, 47, 28, 37, 35, 31, 37, 36, 35, 34]],
  ['q:CL=F', [20, 20, 19, 18, 20, 18, -37, 10, 14, 16, 15, 16, 17]],
  ['q:^VIX', [13, 14, 13, 13, 17, 37, 30, 27, 33, 29, 25, 25, 20]],
  ['fx:GBP', [150, 150, 150, 150, 150, 135, 134, 134, 135, 134, 133, 133, 133]],
  ['cbk:cbr', [6, 6, 6, 18, 6, 6, 6, 6, 6, 6, 6, 6, 6]],
]) assert.deepEqual(run(id, a), a, id);
console.log('bad ticks: all checks passed');
