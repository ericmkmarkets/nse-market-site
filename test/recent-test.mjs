// Central Bank answers are reused for a while, and copies are fetched a few at a time.
import assert from 'node:assert/strict';
import { reuse, pool } from '../scripts/recent.mjs';
const H = 3600e3; const at = (s) => Date.parse(`${s}+03:00`); const p = (s, more = {}) => ({ fetchedAt: new Date(at(s)).toISOString(), sig: 'a', ...more });
const ok = (prev, now, o = {}) => reuse(prev, { hours: 3, sig: 'a', now: at(now), ...o });
assert.equal(ok(p('2026-12-29T10:00'), '2026-12-29T12:30'), true); // a Tuesday
assert.equal(ok(p('2026-12-29T10:00'), '2026-12-29T13:01'), false);
assert.equal(ok(p('2026-12-31T13:00'), '2026-12-31T13:30'), false); // Thursday afternoon: T-bill results come out
assert.equal(ok(p('2026-12-31T13:00'), '2026-12-31T13:15'), true);
assert.equal(ok(p('2026-12-30T10:00'), '2026-12-30T12:10'), false); // Wednesday afternoon: bond results
assert.equal(ok(p('2026-12-29T10:00'), '2026-12-29T11:00', { sig: 'b' }), false); // new code, another day or new auctions
assert.equal(ok(p('2026-12-29T10:00', { errors: ['cbr: HTTP 500'] }), '2026-12-29T10:10'), false); // an incomplete answer is asked again
assert.equal(ok(p('2026-12-29T12:00'), '2026-12-29T11:00'), false); // a stamp from the future is not trusted
for (const x of [null, {}, { fetchedAt: 'x', sig: 'a' }]) assert.equal(ok(x, '2026-12-29T11:00'), false);
let live = 0, most = 0; const out = await pool([...Array(20).keys()], 6, async (x) => { most = Math.max(most, ++live); await new Promise((r) => setTimeout(r, 20 - x)); live--; return x * 2; });
assert.deepEqual(out, [...Array(20).keys()].map((x) => x * 2)); assert.equal(most, 6);
await assert.rejects(pool([1, 2, 3], 2, async (x) => { if (x === 2) throw new Error('no'); return x; }), /no/);
console.log('recent: ok');
