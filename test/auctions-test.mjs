// Offline test of the bond auction parsers on the text of real CBK notices (test/fixtures/auctions).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { auctionBondRows, findDates, findIssues, fromTitle, parseList, parseOffer, parseResult, readSeed, shapeAuctions } from '../scripts/auctions.mjs';
import { shapeCbk } from '../scripts/cbk.mjs';
const fx = (n) => readFileSync(new URL(`./fixtures/auctions/${n}.txt`, import.meta.url), 'utf8');

assert.deepEqual(findDates('15-Dec-2026 to 06-Jan-27; January 11, 2027; 25th August 2025; Monday,14th, April 2025; November,11,2025; 22/09/2025; 11-05-26; 30-July 2026'),
  ['2026-12-15', '2027-01-06', '2027-01-11', '2025-08-25', '2025-04-14', '2025-11-11', '2025-09-22', '2026-05-11', '2026-07-30']);
assert.deepEqual(findIssues('FXD1-2026-30, IFBI/2023/17 and 2704/091', { bills: true }), ['FXD1/2026/030', 'IFB1/2023/017', '2704/091']);

// switch: the last column is the bond investors move into
const sw = parseOffer('JANUARY 2027 SWITCH', fx('offer-switch'));
assert.equal(sw.type, 'switch'); assert.deepEqual(sw.sources, ['2704/091', '2665/182', '2594/364', 'FXD1/2012/015']);
assert.deepEqual(sw.parts, [{ saleStart: '2026-12-14', saleEnd: '2027-01-11', auctionDate: '2027-01-11', settlementDate: '2027-01-13', offeredM: 10000, bonds: [{ issue: 'FXD1/2018/015', isin: 'KE5000008432', coupon: 12.65, maturity: '2033-05-09' }] }]);
// one prospectus, two sales
const two = parseOffer('MAY 2025', fx('offer-two-dates')).parts;
assert.deepEqual(two.map((p) => [p.saleEnd, p.settlementDate, p.offeredM, p.bonds.map((b) => b.issue).join()]), [['2025-04-30', '2025-05-05', 50000, 'FXD1/2022/015,FXD1/2022/025'], ['2025-05-07', '2025-05-12', 30000, 'FXD1/2012/020']]);
const tap = parseOffer('JUNE TAP SALE', fx('offer-tap'));
assert.deepEqual([tap.type, tap.parts[0].saleStart, tap.parts[0].saleEnd, tap.parts[0].settlementDate, tap.parts[0].offeredM, tap.parts[0].bonds[1].coupon], ['tap', '2026-06-23', '2026-06-25', '2026-06-29', 20000, 13.924]);
// a PDF whose columns come out scrambled must not turn into a sale with made-up dates
assert.throws(() => parseOffer('JANUARY 2025', fx('offer-garbled')));
assert.equal(fromTitle('offer', 'JANUARY 2027 SWITCH FROM FXD1-2012-015, 2704-091 TO FXD1-2018-015 DATED 13-01-2027', '').parts[0].bonds[0].issue, 'FXD1/2018/015');

const rp = parseResult('JANUARY', fx('result-primary'));
assert.deepEqual([rp.settlementDate, rp.offeredM, rp.bidsM, rp.acceptedM, rp.performance, rp.bidCover], ['2026-01-12', 60000, 71543.99, 60581.53, 119.24, 1.18]);
assert.deepEqual(rp.bonds[1], { issue: 'FXD1/2022/025', isin: 'KE8000005093', maturity: '2047-09-23', coupon: 14.188, bidsM: 48180.98, acceptedM: 40341.94, bidCover: 1.19, marketRate: 13.7907, avgRate: 13.7561, price: 106.1818 });
const rs = parseResult('RESULTS OF SWITCH', fx('result-switch'));
assert.deepEqual([rs.type, rs.sources.length, rs.bonds.length, rs.acceptedM, rs.bonds[0].avgRate], ['switch', 4, 1, 3785.79, 11.24]);
const rt = parseResult('TAP SALE', fx('result-tap')); assert.deepEqual([rt.type, rt.acceptedM, rt.bonds[0].avgRate], ['tap', 29241.45, 13.9885]);
const rb = parseResult('BUYBACK', fx('result-buyback')); assert.deepEqual([rb.type, rb.settlementDate, rb.bonds.length, rb.acceptedM], ['buyback', '2025-02-19', 3, 50085.76]);

// offer -> result keeps the id; status follows the deadline
const offer = { url: 'o', ...sw }; const id = 'switch:FXD1/2018/015:2027-01';
const at = (today, docs = [offer]) => shapeAuctions(docs, { today })[0];
assert.deepEqual([at('2027-01-11').id, at('2027-01-11').status, at('2027-01-12').status, at('2027-03-01').status, at('2026-12-01').status], [id, 'open', 'awaiting', 'closed', 'upcoming']);
const done = at('2027-01-12', [offer, { kind: 'result', url: 'r', type: 'switch', settlementDate: '2027-01-13', offeredM: 10000, bidsM: 9000, acceptedM: 8000, performance: 90, bidCover: 1.1, sources: [], bonds: [{ issue: 'FXD1/2018/015', isin: null, maturity: null, coupon: null, avgRate: 12.4, acceptedM: 8000 }] }]);
assert.deepEqual([done.id, done.status, done.saleEnd, done.sources.length, done.bonds[0].coupon, done.bonds[0].yearsLeft], [id, 'result', '2027-01-11', 4, 12.65, 6.3]);

// only CBK links dated 2025 or later are read
const row = (t, u) => [t, `<a href="${u}">Download</a>`];
assert.equal(parseList('result', [row('RESULTS FXD1-2020-015 DATED 14-12-2026', 'https://centralbank.go.ke/a.pdf'), row('RESULTS FXD1-2020-015 DATED 14-12-2026', 'https://example.com/a.pdf'), row('RESULTS DATED 14-12-2020', 'https://centralbank.go.ke/b.pdf'), row('FXD_1_2010_5', 'https://centralbank.go.ke/c.pdf')]).length, 1);

// the committed starting set
const seed = shapeAuctions(await readSeed(), { today: '2026-12-22' });
assert.ok(seed.length >= 45); assert.equal(new Set(seed.map((a) => a.id)).size, seed.length);
assert.deepEqual(seed.filter((a) => a.status === 'open').map((a) => a.id), ['switch:FXD1/2018/015:2027-01', 'primary:FXD1/2019/015+FXD1/2019/020+FXD1/2026/030:2027-01']);
for (const a of seed.filter((x) => x.status === 'result')) assert.ok(Math.abs(a.bonds.reduce((t, b) => t + b.acceptedM, 0) - a.acceptedM) < 1, a.id);
// result notices replace CBK's own late (and sometimes wrong) table rows for the same sale
const T = { bonds: [{ date: '2025-04-07', issue: 'FXD1/2022/015', isin: 'KE7000009329', tenor: 15, amount: 17, maturity: '2037-04-06', coupon: 13.942, ytm: 13.8275 }] };
const merged = shapeCbk(T, { today: '2026-12-22', auctionRows: auctionBondRows(seed) }).bonds;
assert.equal(merged.latestAuction, '2026-12-14'); assert.ok(!merged.recent.some((b) => b.amount === 17));
console.log('auctions test passed');
