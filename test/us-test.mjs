// US share prices for the portfolio (scripts/us.mjs), with a made-up Yahoo answer.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { US_LIST, readSpark, shapeUs, stillFresh, buildUs } from '../scripts/us.mjs';
assert.ok(US_LIST.length > 90 && US_LIST.every((x) => /^[A-Z]{1,5}(\.[A-Z])?$/.test(x.s) && x.n)); assert.equal(new Set(US_LIST.map((x) => x.s)).size, US_LIST.length);
const T = (iso) => Date.parse(iso) / 1000;
const bar = [T('2026-12-18T14:30Z'), T('2026-12-21T14:30Z'), T('2026-12-22T14:30Z')];
const j = { spark: { result: [{ symbol: 'AAPL', response: [{ meta: { regularMarketPrice: 203, regularMarketTime: T('2026-12-22T21:00:01Z') }, timestamp: bar, indicators: { quote: [{ close: [200, 201, null] }] } }] }, { symbol: 'BRK-B', response: [{ meta: {}, timestamp: bar.slice(0, 2), indicators: { quote: [{ close: [500, 505] }] } }] }] } };
const old = { d: ['2026-12-18'], rows: { MSFT: { n: 'x', p: 400, prev: 399, day: '2026-12-18' } }, c: { MSFT: [400] } };
const u = shapeUs(readSpark(j), 'now', old);
assert.deepEqual(u.d, ['2026-12-18', '2026-12-21', '2026-12-22']);
assert.deepEqual(u.rows.AAPL, { n: 'Apple', p: 203, prev: 201, day: '2026-12-22' });
assert.deepEqual(u.c['BRK.B'], [500, 505, null]); assert.deepEqual(u.c.MSFT, [400, null, null]); assert.equal(u.rows.MSFT.n, 'Microsoft');
assert.equal(readSpark({ AAPL: { timestamp: bar, close: [1, 2, 3] } }).get('AAPL').get('2026-12-22'), 3);
// Tuesday: every half hour while New York trades, once after the close, then nothing until the next session
assert.ok(!stillFresh('2026-12-22T15:00:00Z', Date.parse('2026-12-22T15:40:00Z'))); assert.ok(stillFresh('2026-12-22T15:20:00Z', Date.parse('2026-12-22T15:40:00Z')));
assert.ok(!stillFresh('2026-12-22T20:59:00Z', Date.parse('2026-12-22T21:40:00Z'))); assert.ok(stillFresh('2026-12-22T21:20:00Z', Date.parse('2026-12-23T08:00:00Z')));
assert.ok(!stillFresh(undefined)); assert.ok(!stillFresh('2027-01-01T00:00:00Z', Date.parse('2026-12-23T08:00:00Z')));
// Yahoo down: the last file stays; no file at all: an error, nothing written
const f = '/tmp/us-test.json'; const now = Date.parse('2026-12-23T16:00:00Z'); const calls = [];
await buildUs(f, { now, wait: 0, pages: 'http://p', getJSON: async (url) => { calls.push(url); if (url.startsWith('http://p')) return { at: '2026-12-22T00:00:00Z', ...old }; throw new Error('429'); } });
assert.equal(JSON.parse(await readFile(f)).rows.MSFT.p, 400); assert.equal(calls.length, 1 + Math.ceil(US_LIST.length / 20));
await assert.rejects(buildUs(f, { now, wait: 0, getJSON: async () => { throw new Error('429'); } }), /no US prices/);
console.log('us test ok');
