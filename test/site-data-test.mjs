// The day a quote belongs to, and the last session's breadth line kept until the new day has one.
import assert from 'node:assert/strict';
import { lastSession, normalizeQuotes } from '../scripts/fetch-data.mjs';
const c = (v) => ({ v, f: v });
const [q, r] = normalizeQuotes(['Index', 'RIC', 'Last', 'Change %', 'Price date', 'Updated EAT'], [['TOPIX', '', 3844.38, 0.74, '2026-12-18', '2026-12-23 00:59:16'], ['X', 'X', 1, 1, '', '']].map((x) => x.map(c)));
assert.equal(q.day, '2026-12-18');
assert.ok(!('day' in r));
const p = [{ t: 1 }, { t: 2 }];
assert.deepEqual(lastSession({ day: 'Mon', points: p }), { day: 'Mon', points: p });
assert.deepEqual(lastSession({ day: 'Sat', points: [], last: { day: 'Fri', points: p } }), { day: 'Fri', points: p });
assert.equal(lastSession(null), null);
console.log('site data: all checks passed');
