// An empty Refinitiv update keeps the last good figures and their date.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { keepLastGood } from '../scripts/fundamentals.mjs';
createRequire(import.meta.url)('../site/assets/js/metrics.js');
const { figuresAsOf } = globalThis.MPMetrics;
const row = (pe, pb, dy, mc) => ({ pe, pb, dy, mc });
const good = { ABSA: row(7.7, 1.6, 7.5, 164e9), KQ: row(null, null, 0, 20e9) };
const blank = { ABSA: row(null, null, null, null), KQ: row(null, null, null, null) };
const section = (r) => ({ fundamentalsAsOf: r.asOf, fundamentalsDates: r.dates, rows: Object.entries(r.rows).map(([s, f]) => ({ s, p: 1, ...f })) });

const day1 = keepLastGood(good, '2026-12-22', null);
assert.equal(day1.asOf, '2026-12-22'); assert.deepEqual(day1.kept, []);
assert.equal(day1.rows.KQ.pe, undefined); assert.equal(day1.rows.KQ.dy, 0); // no P/E is an answer, a zero yield too

// blank update: values and date stay, also after many rebuilds and when the tab cannot be read at all
let s = section(day1);
for (const [f, d] of [[blank, '2026-12-23'], [blank, '2026-12-23'], [{}, null]]) {
  const r = keepLastGood(f, d, s);
  assert.deepEqual(r.rows, day1.rows); assert.equal(r.asOf, '2026-12-22'); assert.equal(r.kept.length, 4); s = section(r);
}
// a snapshot from before the dates were kept per figure
assert.equal(keepLastGood(blank, '2026-12-23', { fundamentalsAsOf: '2026-12-22', rows: [{ s: 'ABSA', pe: 7.7 }] }).dates.pe, '2026-12-22');
// only one figure failed; a company blank among good ones does not get its old value back
const part = keepLastGood({ ABSA: row(null, 1.7, null, 165e9), KQ: row(null, null, 0, 21e9) }, '2026-12-24', s);
assert.deepEqual(part.dates, { pe: '2026-12-22', pb: '2026-12-24', dy: '2026-12-24', mc: '2026-12-24' });
assert.equal(part.rows.ABSA.pe, 7.7); assert.equal(part.rows.ABSA.dy, undefined); assert.equal(part.rows.ABSA.mc, 165e9);
// the next good update replaces everything
const back = keepLastGood(good, '2026-12-28', section(part));
assert.deepEqual([back.asOf, back.kept], ['2026-12-28', []]);
// nothing now and nothing before: no date is claimed
assert.deepEqual(keepLastGood(blank, '2026-12-23', null), { rows: {}, dates: {}, asOf: null, kept: [] });

const at = (d) => ({ '2026-12-22': '22 Dec 2026', '2026-12-24': '24 Dec 2026' })[d];
assert.equal(figuresAsOf(day1.dates, ['mc', 'pe', 'dy'], at), 'Market value, P/E and dividend yield as at 22 Dec 2026.');
assert.equal(figuresAsOf(part.dates, ['mc', 'pe', 'dy'], at), 'Market value and dividend yield as at 24 Dec 2026. P/E as at 22 Dec 2026.');
assert.equal(figuresAsOf({}, ['mc'], at), ''); assert.equal(figuresAsOf(undefined, ['mc'], at), '');
console.log('fundamentals: all checks passed');
