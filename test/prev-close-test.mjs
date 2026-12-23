// Day change of the world quotes. 22 Dec 2026 bug: when Yahoo leaves out the bar of the quote's
// own day, the last close IS the previous close (the Nikkei showed +0.88% instead of -0.69%).
import assert from 'node:assert/strict';
import { parseSpark, fixPrev } from '../scripts/fetch-data.mjs';

const T = (s) => Date.parse(s) / 1000;
const days = ['2026-12-18T00:00:00Z', '2026-12-21T00:00:00Z', '2026-12-22T00:00:00Z'].map(T);
const quote = (meta, close, timestamp = days) => parseSpark({ spark: { result: [{ symbol: 'X', response: [{ meta, timestamp, indicators: { quote: [{ close }] } }] }] } }).X;
const tokyo = { regularMarketPrice: 61013.6, regularMarketTime: T('2026-12-22T06:45:02Z'), gmtoffset: 32400 };

for (const [name, q] of [
  ['bar of the day is empty', quote(tokyo, [60482.35, 61438.76, null])],
  ['bar of the day is missing', quote(tokyo, [60482.35, 61438.76], days.slice(0, 2))],
  ['bar of the day is there', quote(tokyo, [60482.35, 61438.76, 61013.6])],
]) {
  assert.equal(q.prev, 61438.76, name);
  assert.equal(q.pct.toFixed(2), '-0.69', name);
  assert.deepEqual(q.spark, [60482.35, 61438.76, 61013.6], name); // the line ends at the price shown
}
// a gap in the middle must not shift the dates
assert.equal(quote(tokyo, [60482.35, null, 61013.6]).prev, 60482.35);
// the day is the exchange's own: 21:00 UTC on 22 Dec is already 23 Dec in Auckland
const nz = { regularMarketPrice: 102, regularMarketTime: T('2026-12-22T21:30:00Z'), gmtoffset: 46800 };
assert.equal(quote(nz, [99, 100, 102], ['2026-12-20T21:00:00Z', '2026-12-21T21:00:00Z', '2026-12-22T21:00:00Z'].map(T)).prev, 100);
assert.equal(quote(nz, [99, 100], ['2026-12-20T21:00:00Z', '2026-12-21T21:00:00Z'].map(T)).prev, 100);
// one bar only: Yahoo's own previous close, unless that bar is the previous day
assert.equal(quote({ ...tokyo, chartPreviousClose: 61438.76 }, [61013.6], [days[2]]).prev, 61438.76);
assert.equal(quote({ ...tokyo, chartPreviousClose: 59000 }, [61438.76], [days[1]]).prev, 61438.76);
// compact answer without market time: as before
assert.equal(parseSpark({ X: { close: [1, 2, 3], timestamp: days, chartPreviousClose: 1 } }).X.prev, 2);
// the bar of the session before is missing: 23 Dec, Yahoo has 21 Dec and today only
const next = quote({ ...tokyo, regularMarketPrice: 60341.97, regularMarketTime: T('2026-12-23T02:30:00Z') }, [60482.35, 61438.76, null, 60341.97], [...days, T('2026-12-23T00:00:00Z')]);
assert.deepEqual([next.day, next.prevDay, next.pct.toFixed(2)], ['2026-12-23', '2026-12-21', '-1.79']);
const old = { day: '2026-12-22', price: 61013.6, prevDay: '2026-12-21', prev: 61438.76 };
for (const [name, q] of [
  ['sheet', fixPrev(next, { day: '2026-12-23', price: 60335, pct: -1.11 }, null)],
  ['last build, day before', fixPrev(next, null, old)],
  ['last build, same day', fixPrev(next, { day: '2026-12-22', price: 61013.6, pct: -0.69 }, fixPrev(next, null, old))],
]) { assert.equal(q.pct.toFixed(2), '-1.10', name); assert.equal(q.spark.length, 4, name); assert.equal(q.spark.at(-1), 60341.97, name); }
assert.equal(fixPrev(next, null, null), next); // nothing better known
assert.equal(fixPrev(next, null, { day: '2026-12-21', price: 61438.76 }), next); // no newer than Yahoo's own bar
const good = quote(tokyo, [60482.35, 61438.76, 61013.6]);
assert.equal(fixPrev(good, { day: '2026-12-22', price: 61013.6, pct: -0.69 }, null), good); // rounding is not a difference
console.log('previous close: all checks passed');
