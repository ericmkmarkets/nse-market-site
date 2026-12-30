// Since you last looked, the bond ladder, and shares around their results and dividends: sums on made-up figures whose answers are known
import assert from 'node:assert/strict';
import '../site/assets/js/bond-core.js';
import '../site/assets/js/extras-core.js';
import { studyRows } from '../scripts/events.mjs';
const X = globalThis.MPExtras; const near = (a, b, d = 1e-9, m = '') => assert.ok(Math.abs(a - b) <= d, `${m} ${a} vs ${b}`); const HOUR = 36e5;

// ---------- when did this reader last look ----------
{ let s = X.visit(null, '2026-12-22', 0); assert.deepEqual(s, { day: '2026-12-22', at: 0, base: '2026-12-22' }); assert.equal(X.away(s), null); // a first visit has nothing to compare
  s = X.visit(s, '2026-12-23', 20 * HOUR); assert.equal(X.away(s), '2026-12-22');
  s = X.visit(s, '2026-12-23', 21 * HOUR); assert.equal(X.away(s), '2026-12-22'); // the same sitting, or a reload, keeps the comparison
  s = X.visit(s, '2026-12-23', 30 * HOUR); assert.equal(X.away(s), null); // back in the evening: that day was seen
  s = X.visit(s, '2026-12-29', 200 * HOUR); assert.equal(X.away(s), '2026-12-23'); assert.equal(X.away(X.seen(s)), null);
  assert.equal(X.away(X.visit({ day: 'x', at: 'y' }, '2026-12-23', 5)), null); assert.equal(X.away(X.visit({ day: '2027-01-05', at: 0, base: '2027-01-05' }, '2026-12-23', 99 * HOUR)), null); }
{ const H = { end: '2026-12-29', indexSince: () => 1.234, since: (s) => ({ SCOM: 3, KCB: -4.5, EQTY: 0, ABSA: 9, NEW: null })[s] };
  const d = { sections: { equities: { rows: [{ s: 'SCOM' }, { s: 'KCB' }, { s: 'EQTY' }, { s: 'ABSA' }, { s: 'NEW' }] }, fixedIncome: {
    tbills: { history: { dates: ['2026-12-14', '2026-12-21', '2026-12-28'], t364: [9, 9.2, 9.1] } }, auctions: [{ status: 'result', type: 'sale', auctionDate: '2026-12-24', bonds: [{ issue: 'FXD1/2020/015', avgRate: 13.456 }] }, { status: 'open', type: 'sale', auctionDate: '2026-12-24', bonds: [] }, { status: 'result', type: 'sale', auctionDate: '2026-12-02', bonds: [{ issue: 'OLD', avgRate: 1 }] }] } } };
  const A = { rows: [{ s: 'KCB', k: 'dividend', type: 'Interim', amt: 2, cur: 'KES', announced: '2026-12-23' }, { s: 'ABSA', k: 'dividend', type: 'Final', amt: 1, cur: 'KES', announced: '2026-12-22' }], results: [{ s: 'EQTY', k: 'fy', end: '2026-09-30', d: '2026-12-28' }, { s: 'KCB', k: 'q3', d: '2026-12-01' }] };
  const said = X.news({ d, H, A, from: '2026-12-22', today: '2026-12-30', watch: ['SCOM', 'KCB', 'EQTY', 'NEW'], name: (s) => s }); const t = said.map((x) => x.text);
  assert.ok(t.includes('The NASI rose 1.23%.')); assert.ok(t.includes('KCB fell 4.50%, SCOM rose 3.00% and EQTY did not move.')); assert.ok(!t.join().includes('ABSA'));
  assert.ok(t.includes('KCB announced an interim dividend of KES 2.00 a share.')); assert.ok(t.includes('EQTY published full-year results.'));
  assert.ok(t.includes('The 364-day T-bill rate went from 9.200% to 9.100%.')); assert.ok(t.includes('Bond auction: FXD1/2020/015 sold at an average of 13.456%.'));
  assert.ok(said.every((x) => x.ref || x.to || x.refs));
  const all = X.news({ d, H, A, from: '2026-12-22', today: '2026-12-30', watch: [], name: (s) => s }).map((x) => x.text); assert.ok(all.includes('ABSA rose most, by 9.00%, and KCB fell most, by 4.50%.'), all.join('|')); }

// ---------- bond ladder ----------
{ const list = [{ issue: 'FXD1/2024/003', maturity: '2027-06-28', coupon: 18 }, { issue: 'FXD1/2020/015', maturity: '2030-01-07', coupon: 12 }, { issue: 'IFB1/2022/010', maturity: '2032-02-02', coupon: 13, parts: [['2029-02-05', 0.5]] }];
  const L = X.ladder({ list, today: '2026-12-30', holdings: [['FXD1/2024/003', 1e6], ['FXD1/2020/015', 2e6], ['GONE', 5e5]] });
  assert.equal(L.face, 3e6); assert.deepEqual(L.unknown, ['GONE']);
  const y27 = L.years.find((y) => y.y === 2027); near(y27.back, 1e6); near(L.years.find((y) => y.y === 2030).back, 2e6); assert.deepEqual(L.gaps, [2028, 2029]);
  near(L.years.reduce((a, y) => a + y.back, 0), 3e6); // every shilling lent comes back once
  // coupons by hand: 18% a year at 15% tax, every 182 days back from maturity; 12% a year at 10% tax
  const B = globalThis.MPBond; const n1 = B.couponDates('2027-06-28', '2026-12-30').length, n2 = B.couponDates('2030-01-07', '2026-12-30').length;
  near(L.years.reduce((a, y) => a + y.coupon, 0), n1 * 1e6 * 0.09 * 0.85 + n2 * 2e6 * 0.06 * 0.9, 1e-6);
  assert.equal(L.months.length, 12); assert.equal(L.months[0].m, '2027-01'); near(L.months.reduce((a, m) => a + m.back, 0), 1e6); near(L.next12, L.months.reduce((a, m) => a + m.coupon, 0), 1e-9);
  // a bond that repays half early: large holdings get half back, holdings up to a million all of it
  const big = X.ladder({ list, today: '2026-12-30', holdings: [['IFB1/2022/010', 4e6]] }), small = X.ladder({ list, today: '2026-12-30', holdings: [['IFB1/2022/010', 1e6]] });
  near(big.years.find((y) => y.y === 2029).back, 2e6); near(big.years.find((y) => y.y === 2032).back, 2e6); near(small.years.find((y) => y.y === 2029).back, 1e6); assert.equal(small.years[small.years.length - 1].y, 2029);
  const after = big.years.find((y) => y.y === 2030).coupon, before = big.years.find((y) => y.y === 2028).coupon; near(after / before, 0.5, 1e-9); // half the principal, half the coupons, no tax
  assert.equal(X.ladder({ list, today: '2026-12-30', holdings: [] }), null); assert.equal(X.ladder({ list, today: '2026-12-30', holdings: [['FXD1/2020/015', -5], ['FXD1/2020/015', 'x']] }), null); }

// ---------- shares around results and dividends ----------
const DAY = 864e5; const days = []; for (let t = Date.parse('2026-01-05'); days.length < 80; t += DAY) if (new Date(t).getUTCDay() % 6) days.push(new Date(t).toISOString().slice(0, 10));
const run = (f, from = 100) => { let v = from; return days.map((_, i) => (i ? (v *= 1 + f(i)) : v)); };
const wob = (i) => (i % 2 ? 0.004 : -0.003); const index = { d: days, c: run(wob) };
{ const at = 30; const file = { s: 'AAA', d: days, c: run((i) => wob(i) + (i === at ? 0.05 : i === at + 1 ? 0.02 : 0)), p: days.map(() => null) };
  const R = studyRows({ files: [file], index, results: [{ s: 'AAA', k: 'fy', d: days[at] }, { s: 'AAA', k: 'h1', d: days[75] }, { s: 'AAA', k: 'q3', d: days[4] }, { s: 'ZZZ', k: 'fy', d: days[at] }], divs: {} });
  assert.equal(R.rows.length, 1, 'only events with ten trading days on each side'); const a = R.rows[0].a; assert.equal(a.length, 21); near(a[9], 0, 1e-6); near(a[10], 5, 0.001); near(a[11], 7, 0.001); near(a[20], 7, 0.001);
  // a result put up on a Saturday counts from Monday
  const sat = days.findIndex((d, i) => i > 20 && new Date(d).getUTCDay() === 5); const S = studyRows({ files: [file], index, results: [{ s: 'AAA', k: 'fy', d: new Date(Date.parse(days[sat]) + DAY).toISOString().slice(0, 10) }], divs: {} }); assert.equal(S.rows[0].d, days[sat + 1]); }
{ const at = 40; const drop = 100 * run(wob, 1)[at - 1]; const file = { s: 'DIV', d: days, c: [], p: days.map(() => null) }; let v = 100; file.c = days.map((_, i) => (i ? (i === at ? (v = v * (1 + wob(i)) - 5) : (v *= 1 + wob(i))) : v)); // falls by exactly the dividend of 5
  const R = studyRows({ files: [file], index, results: [], divs: { DIV: [[days[at], 5]] } }); assert.equal(R.rows[0].k, 'div'); near(R.rows[0].a[10], 0, 0.001); near(R.rows[0].a[20], 0, 0.01); assert.ok(R.rows[0].y > 4.5 && R.rows[0].y < 5.5, `${drop}`); }
{ const still = { s: 'STILL', d: days, c: days.map(() => 10), p: days.map(() => null) }; assert.equal(studyRows({ files: [still], index, results: [{ s: 'STILL', k: 'fy', d: days[30] }], divs: {} }).rows.length, 0, 'a share that did not trade says nothing'); }
{ const mk = (x) => ({ s: 'A', k: 'fy', d: '2026-03-02', a: Array.from({ length: 21 }, (_, i) => (i < 10 ? 0 : x)) }); const S = X.study([mk(1), mk(2), mk(3), mk(6)]);
  assert.equal(S.n, 4); near(S.path[10], 3); near(S.first.mean, 3); near(S.first.median, 2.5); assert.equal(S.first.up, 4); near(S.first.t, 3 / (Math.sqrt(14 / 3) / 2), 1e-9); near(S.after.mean, 0); near(S.before.mean, 0); assert.equal(S.after.t, null);
  assert.equal(X.study([]), null); assert.equal(X.study([mk(1)]).first.t, null); }

// ---------- the picture's words ----------
assert.equal(X.fileName('SCOM', '2026-12-29'), 'market-pulse-scom-2026-12-29.png'); assert.equal(X.fileName('', '2026-12-29'), 'market-pulse-2026-12-29.png');
console.log('extras: ok');
