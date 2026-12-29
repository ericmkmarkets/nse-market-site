// Treasury bill rates: CBK's weekly result notice beats a wrong line in CBK's own table. node test/bills-test.mjs
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { checkBills, noticeUrl, parseBillNotice } from '../scripts/bills.mjs';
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
console.log('bills test passed');
