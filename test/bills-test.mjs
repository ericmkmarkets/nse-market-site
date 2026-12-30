// Treasury bill rates: CBK's weekly result notice beats a wrong line in CBK's own table. node test/bills-test.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { applyNotices, checkBills, correctSeries, noticeUrl, parseBillNotice, readBillFixes, tidyBills } from '../scripts/bills.mjs';
import { shapeCbk } from '../scripts/cbk.mjs';
const text = (d) => readFile(new URL(`./fixtures/bills/${d}.txt`, import.meta.url), 'utf8');

// the notice itself
assert.deepEqual(parseBillNotice(await text('2026-12-28')), { date: '2026-12-28', rates: { 91: 8.7471, 182: 8.794, 364: 8.9824 }, last: { 91: 8.7493, 182: 8.8048, 364: 8.9987 } });
assert.deepEqual(parseBillNotice(await text('2026-12-14')).rates, { 91: 8.749, 182: 8.8082, 364: 8.9871 });
assert.throws(() => parseBillNotice('<html>Request Rejected</html>'), /not recognised/);

// CBK's table as it stood on 29 Dec 2026: the 182-day rate of 28 Dec is wrong (the notice says 8.7940)
const table = [['2026-12-28', 364, '2,644', 8.9824], ['2026-12-28', 182, '2,688', 8.749], ['2026-12-28', 91, '2,714', 8.7471], ['2026-12-21', 364, '2,643', 8.9987], ['2026-12-21', 182, '2,687', 8.8048], ['2026-12-21', 91, '2,713', 8.7493],
  ['2026-12-14', 364, '2,642', 8.9871], ['2026-12-14', 182, '2,686', 8.8082], ['2026-12-14', 91, '2,712', 8.749]].map(([date, tenor, issue, rate]) => ({ date, tenor, issue, rate }));
assert.equal(noticeUrl(table, '2026-12-28'), 'https://centralbank.go.ke/wp-content/uploads/media/RESULTS-2714-091-2688-182-2644-364-DATED-28-12-2026.pdf');
assert.equal(noticeUrl(table.filter((r) => r.tenor !== 182), '2026-12-28'), null); // no complete set of issue numbers, no guess
const asked = []; const logged = [];
const read = async (url) => { asked.push(url); return text(url.slice(-14, -4).split('-').reverse().join('-')); };
const r = await checkBills(table, { read, warn: (m) => logged.push(m), today: '2026-12-29' });
const at = (rows, d, t) => rows.find((x) => x.date === d && x.tenor === t).rate;
assert.equal(at(r.rows, '2026-12-28', 182), 8.794); assert.equal(at(r.rows, '2026-12-28', 91), 8.7471); assert.equal(at(r.rows, '2026-12-21', 182), 8.8048);
assert.equal(table[1].rate, 8.749, 'the input is left alone'); assert.equal(logged.length, 1); assert.match(logged[0], /8\.749 for the 182-day bill.*8\.794/);
assert.deepEqual(shapeCbk({ tbills: r.rows }).tbills.latest.map((x) => [x.tenor, x.rate, x.prev, x.chgBp || 0]), [[91, 8.7471, 8.7493, 0], [182, 8.794, 8.8048, -1], [364, 8.9824, 8.9987, -2]]);

// notices already read are not downloaded again, and keep correcting the table
asked.length = 0; const again = await checkBills(table, { cached: r.notices, read, today: '2026-12-29' });
assert.equal(asked.length, 0); assert.equal(at(again.rows, '2026-12-28', 182), 8.794);
// a notice that cannot be read changes nothing and is asked for again; one for another date is refused
const none = await checkBills(table, { read: async () => { throw new Error('HTTP 404'); }, today: '2026-12-29' });
assert.deepEqual(none.rows, table); assert.deepEqual(none.notices, {});
const wrong = await checkBills(table, { read: () => text('2026-12-14'), today: '2026-12-29' }); assert.equal(at(wrong.rows, '2026-12-28', 182), 8.749);
// the notice can be out before CBK adds the week to its table: the row is not invented without issue numbers
assert.equal((await checkBills(table.slice(3), { cached: r.notices, read, today: '2026-12-29' })).rows.length, 6);
// a table line CBK left out is filled from the notice
const gap = await checkBills(table.filter((x) => !(x.date === '2026-12-28' && x.tenor === 182)), { cached: r.notices, read, today: '2026-12-29' });
assert.equal(at(gap.rows, '2026-12-28', 182), 8.794);
// slips in CBK's table, as it stood on 30 Dec 2026, checked against 550 weekly bulletins
const rows = (a) => a.map(([date, tenor, issue, rate]) => ({ date, tenor, issue, rate }));
const flat = (a) => a.map((r) => `${r.date} ${r.tenor} ${r.rate}`);
// the auctions of 28 Sep and 5 Oct 2026 are both filed under 5 Oct: the lower issue number is the week before
assert.deepEqual(flat(tidyBills(rows([['2026-10-05', 91, '2,701', 8.7781], ['2026-10-05', 91, '2,702', 8.7694], ['2026-09-21', 91, '2,700', 8.7837]]))),
  ['2026-10-05 91 8.7694', '2026-09-28 91 8.7781', '2026-09-21 91 8.7837']);
// a line entered twice counts once; two issues that do not follow each other are left for the seed file
assert.equal(tidyBills(rows([['2026-07-27', 91, '2,692', 8.7821], ['2026-07-27', 91, '2,692', 8.7821]])).length, 1);
const old = applyNotices(rows([['2025-04-28', 182, '2,601', 8.619], ['2025-04-21', 182, '2,600', 10.0712], ['2025-04-21', 91, '2,626', 8.4699],
  ['2023-04-24', 182, '2,448', 11.059], ['2023-04-24', 182, '2,495', 10.477], ['2023-04-24', 91, '2,522', 10.159]]), await readBillFixes());
assert.deepEqual(flat(old).sort(), ['2023-04-24 182 10.477', '2023-04-24 364 11.059', '2023-04-24 91 10.159', '2025-04-21 182 8.759', '2025-04-21 364 10.0712', '2025-04-21 91 8.4699', '2025-04-28 182 8.619']);
// 2014 and 2015: the next week's issue is listed under this week as well, after it
assert.deepEqual(flat(tidyBills(rows([['2014-07-07', 364, '1,965', 11.788], ['2014-06-30', 364, '1,964', 11.186], ['2014-06-30', 364, '1,965', 11.788], ['2014-06-30', 364, '1,964', 11.186]]))), ['2014-07-07 364 11.788', '2014-06-30 364 11.186']);
// day and month swapped: issue 1,933 is of 9 Jan 2012, not 1 Sep
assert.deepEqual(flat(tidyBills(rows([['2012-09-03', 91, '1,967', 8.119], ['2012-09-01', 91, '1,933', 20.696], ['2012-01-09', 91, '1,933', 20.696]]))), ['2012-09-03 91 8.119', '2012-01-09 91 20.696']);
// the long history comes from the sheet's own store, which holds CBK's table as it was: same corrections, and only inside the series
assert.deepEqual(correctSeries({ '2025-04-14': 8.8941, '2025-04-21': 10.0712, '2025-04-28': 8.619 }, 182, await readBillFixes()), { '2025-04-14': 8.8941, '2025-04-21': 8.759, '2025-04-28': 8.619 });
assert.deepEqual(correctSeries({ '2023-07-17': 12.109, '2023-07-31': 12.352 }, 91, await readBillFixes()), { '2023-07-17': 12.109, '2023-07-24': 12.233, '2023-07-31': 12.352 });
assert.deepEqual(correctSeries({ '2012-08-27': 8.583, '2012-09-01': 20.696, '2012-09-03': 8.119 }, 91, await readBillFixes()), { '2012-08-27': 8.583, '2012-09-03': 8.119 });
assert.deepEqual(correctSeries({ '1997-01-06': 21.6, '2026-12-21': 8.7493 }, 91, await readBillFixes()), { '1997-01-06': 21.6, '2026-12-21': 8.7493 });
console.log('bills test passed');
