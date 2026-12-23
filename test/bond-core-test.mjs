// Treasury bill and bond arithmetic against CBK's published prices, and the coming dates
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import '../site/assets/js/nse-days.js';
import '../site/assets/js/bond-core.js';
import { bondName, mergeBonds, bondList, PARTS } from '../scripts/bond-list.mjs';
const B = globalThis.MPBond; const near = (a, b, d, m) => assert.ok(Math.abs(a - b) <= d, `${m || ''} ${a} vs ${b}`);

// CBK's worked example: KES 12 million for 91 days at 7.65%
const t = B.bill({ face: 12e6, rate: 7.65, days: 91 });
near(t.price, 98.128, 0.0005); near(t.interest, 224640, 60); near(t.net, 190944, 60);
near(t.netYield, 7.65 * 0.85, 1e-9); // tax takes 15% of the quoted rate

// every bond auction result CBK has published: its price per 100 from its average yield
const docs = JSON.parse(readFileSync(new URL('../scripts/data/bond-docs.json', import.meta.url), 'utf8')).docs;
let exact = 0, all = 0;
for (const d of docs.filter((x) => x.kind === 'result')) for (const b of d.bonds) {
  if (!b.price || !b.avgRate || !b.maturity || /^IFB/.test(b.issue)) continue; // some IFBs repay in parts
  all++; const r = B.bond({ coupon: b.coupon, maturity: b.maturity, settle: d.settlementDate, yield: b.avgRate, tax: 0.1 });
  if (Math.abs(r.dirty - b.price) < 0.001) exact++; else console.log(b.issue, d.settlementDate, r.dirty, b.price);
}
assert.ok(all >= 50); assert.equal(exact, all, `${exact} of ${all} prices`);

// CBK's January 2027 prospectus: coupon dates, clean prices and accrued interest for settlement on 11 Jan 2027
for (const [coupon, maturity, next, n, accrued, prices] of [
  [12.857, '2034-01-09', ['2027-01-18', '2027-07-19', '2028-01-17'], 15, 6.1812, { 10: 114.1615, 12: 103.983, 12.857: 99.9926, 14: 94.9857 }],
  [12.873, '2039-03-21', ['2027-04-05', '2027-10-04', '2028-04-03'], 25, 3.4658, { 10: 119.9811, 12: 105.4793, 14: 93.4341 }],
  [12.5, '2056-03-13', ['2027-04-19', '2027-10-18', '2028-04-17'], 59, 2.8846, { 10: 123.5248, 12.5: 99.953, 14: 89.4374 }]]) {
  for (const [y, clean] of Object.entries(prices)) {
    const r = B.bond({ coupon, maturity, settle: '2027-01-11', yield: +y });
    near(r.price, clean, 0.0002, maturity); near(r.accrued, accrued, 0.0001); assert.deepEqual(r.dates.slice(0, 3), next); assert.equal(r.dates.length, n);
  }
}

// infrastructure bonds that repay in parts: clean prices at 12% in the prospectuses of 2025 and 2026
for (const [issue, coupon, maturity, settle, clean] of [['IFB1/2019/016', 11.75, '2035-10-08', '2026-08-17', 98.876], ['IFB1/2021/018', 12.667, '2039-03-21', '2026-08-17', 103.0649], ['IFB1/2021/021', 12.737, '2042-08-18', '2026-08-17', 103.9467], ['IFB1/2018/015', 12.5, '2033-01-10', '2025-08-18', 101.834], ['IFB1/2022/019', 12.965, '2041-01-28', '2025-08-18', 105.4961], ['IFB1/2022/014', 13.938, '2036-10-27', '2025-02-17', 109.9007], ['IFB1/2023/017', 14.399, '2040-02-20', '2025-02-17', 114.3329]])
  near(B.bond({ coupon, maturity, settle, yield: 12, tax: 0, parts: PARTS[issue] }).price, clean, 0.0002, issue);
for (const b of bondList({ today: '2026-12-23' })) for (const [d] of b.parts || []) assert.ok(B.couponDates(b.maturity, '2026-01-01').includes(d), `${b.issue} ${d} is a coupon date`);
const small = B.bond({ coupon: 14, maturity: '2036-10-27', settle: '2026-12-23', price: 107, tax: 0, parts: [['2030-11-04', 1]] });
assert.deepEqual(small.repaid, [['2030-11-04', 100]]); assert.equal(small.dates.at(-1), '2030-11-04');
near(small.yield, B.bond({ coupon: 14, maturity: '2030-11-04', settle: '2026-12-23', price: 107 }).yield, 1e-6); // the same as a bond ending there

// price and yield are two ways into the same sum
const p = { coupon: 12.756, maturity: '2035-02-05', settle: '2026-12-14' };
const a = B.bond({ ...p, yield: 12.785 }); near(a.dirty, 103.9809, 0.0001); near(B.bond({ ...p, price: a.price }).yield, 12.785, 1e-6);
assert.equal(a.dates[0], '2027-02-15'); assert.equal(a.dates.at(-1), '2035-02-05');
near(B.bond({ ...p, yield: 12.785, tax: 0 }).netYield, 12.785, 1e-6); // an infrastructure bond keeps it all
const par = B.bond({ coupon: 12, maturity: '2036-12-01', settle: B.addDays('2036-12-01', -182 * 20), yield: 12 });
near(par.price, 100, 1e-9); near(par.accrued, 0, 1e-12); near(par.netYield, 10.8, 1e-6); // at par, tax takes 10%
assert.ok(B.bond({ ...p, price: 80 }).taxOnGain > 1.9); assert.equal(B.bond({ ...p, settle: '2035-02-05', yield: 10 }), null);
assert.equal(B.bond({ ...p, price: 0 }), null);

assert.deepEqual(['FXD1/2024/003', 'FXD1/2018/010', 'IFB1/2023/6.5', 'SDB1/2011/030', 'FXD1/2023/005'].map(B.taxRate), [0.15, 0.1, 0, 0.1, 0.15]);
near(B.real(7.63, 7.63), 0, 1e-12); near(B.real(10, 5), 4.7619, 0.0001);

// T-bill auctions: Thursday, or the working day before; dated the next Monday
const hol = globalThis.MPDays.holiday; const latest = { date: '2026-12-21', issues: { 91: 2713, 182: 2687, 364: 2643 } };
const s = B.billAuctions({ latest, today: '2026-12-23', count: 3, holiday: hol });
assert.deepEqual(s.map((x) => [x.sale, x.value, x.issues[0].issue]), [['2026-12-24', '2026-12-28', '2714/091'], ['2026-12-31', '2027-01-04', '2715/091'], ['2027-01-07', '2027-01-11', '2716/091']]);
assert.equal(s[0].issues[0].matures, '2027-03-29');
assert.equal(B.billAuctions({ latest: { date: '2026-09-28', issues: { 91: 1 } }, today: '2026-10-01', count: 4, holiday: (k) => k === '2026-10-08' })[1].sale, '2026-10-07');
assert.equal(B.billAuctions({ latest, today: '2026-12-25', count: 1, holiday: hol })[0].sale, '2026-12-31');

// coupons
const pay = B.payments([{ issue: 'FXD1/2024/003', maturity: '2027-01-11', coupon: 18.3854 }, { issue: 'FXD1/2020/015', maturity: '2035-02-05', coupon: 12.756 }], '2026-12-23', 90, hol);
assert.deepEqual(pay.map((x) => [x.date, x.issue, x.last]), [['2027-01-11', 'FXD1/2024/003', true], ['2027-02-15', 'FXD1/2020/015', false]]);

// the bond list: CBK's spellings, typing errors and part repayments
assert.deepEqual(['FXD 1/2017/10(R1)', 'FXD1-2017-010(T1)', 'IFB1/2023/6.5', 'MAB1/2017/3', null].map(bondName), ['FXD1/2017/010', 'FXD1/2017/010', 'IFB1/2023/6.5', null, null]);
const m = mergeBonds([[], [{ issue: 'IFB1/2022/6', maturity: '2025-12-01', coupon: 13.215 }, { issue: 'IFB1/2022/006', maturity: '2028-11-27', coupon: 13.215 }, { issue: 'FXD1/2021/20', maturity: '2032-11-01', coupon: 12 }, { issue: 'FXD1/2021/020', maturity: '2041-07-22', coupon: 13.444 }, { issue: 'FXD1/2021/020', maturity: '2041-07-22', coupon: 13.444 }, { issue: 'FXD1/2010/002', maturity: '2012-01-01', coupon: 5 }]], '2026-12-23');
assert.deepEqual(m, [{ issue: 'IFB1/2022/006', maturity: '2028-11-27', coupon: 13.215 }, { issue: 'FXD1/2021/020', maturity: '2041-07-22', coupon: 13.444 }]);
const list = bondList({ today: '2026-12-23', auctions: [{ bonds: [{ issue: 'FXD1/2027/010', maturity: '2037-01-05', coupon: 12 }] }] });
assert.ok(list.length > 50 && list.some((x) => x.issue === 'FXD1/2027/010') && list.every((x) => x.coupon > 5 && x.coupon < 20));
console.log(`bond core: ok (${exact} auction prices matched)`);
