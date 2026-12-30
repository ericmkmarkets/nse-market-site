// Offline test for the portfolio engine (site/assets/js/pf-core.js) using a made-up AIB-AXYS-format statement.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const P = require('../site/assets/js/pf-core.js');

const text = readFileSync(new URL('./fixtures/sample-axys-statement.csv', import.meta.url), 'utf8');
const p = P.parseStatement(text, new Set(['SCOM', 'KCB']));
assert.equal(p.format, 'AIB-AXYS statement');
assert.equal(p.txns.length, 10);
assert.equal(p.check.ok, true, `rebuilt cash ${p.check.cash} should equal closing ${p.check.closing}`);
const k = (kind) => p.txns.filter((t) => t.kind === kind);
assert.equal(k('deposit').length, 1);
assert.equal(k('buy').length, 3);
assert.equal(k('sell').length, 2);
assert.equal(k('withdrawal').length, 1);
assert.equal(k('fee').length, 2); // maintenance + withdrawal charge
assert.equal(k('income').length, 1); // referral credit
assert.deepEqual(k('buy').map((t) => t.symbol), ['SCOM', 'KCB', 'ACME WIDGETS LTD']);
assert.equal(k('buy')[0].fees, 44.1);
assert.equal(k('sell')[0].fees, 20.8);
assert.equal(P.parseDate('20-Jan-2026'), '2026-01-20');
assert.equal(P.resolveTicker('KENYA RE INSURANCE CORPORATION LTD'), 'KNRE');
assert.equal(P.resolveTicker('KENYA POWER & LIGHTING  CO LTD'), 'KPLC');
assert.equal(P.resolveTicker('HOME AFRIKA LTD ORD 1.00'), 'HAFR');
assert.equal(P.resolveTicker('FAMILY BANK LIMITED'), 'FMLY');

const tx = p.txns.map((t) => ({ ...t, broker: 'aib-axys' }));
const quotes = new Map([['KCB', { p: 45, c: 1, pc: 44, pct: 2.27 }]]);
const c = P.compute(tx, quotes);
assert.equal(c.cash, 7178.9);
assert.equal(c.realisedTotal, 462.7); // SCOM bought 100 for 2,544.10 incl. fees, sold in two lots on different days
assert.deepEqual(c.realised.map((r) => r.pl), [161.56, 301.14]);
assert.equal(c.fees.trading, 134.6);
assert.equal(c.fees.other, 209);
assert.equal(c.income, 12.5);
assert.equal(c.invested, 2087.3);
assert.equal(c.marketValue, 2300); // KCB live 45 x 50 + ACME at last trade 5 x 10
assert.equal(c.netContrib, 9000);
assert.equal(c.gain, 478.9);
assert.equal(c.today, 50);
// gain bridge: realised + unrealised + income - other charges = all-time gain
assert.ok(Math.abs(c.realisedTotal + c.unrealised + c.income - c.fees.other - c.gain) < 0.01);

// selling more than held is flagged, not silently accepted
const bad = P.compute([...tx, { broker: 'aib-axys', date: '2026-04-01', kind: 'sell', symbol: 'KCB', name: 'KCB', qty: 80, price: 45, amount: 3500, fees: 100 }], quotes);
assert.equal(bad.warnings.length, 1);

// generic template round trip
const g = P.parseStatement(P.TEMPLATE_CSV, new Set(['SCOM']));
assert.equal(g.format, 'Market Pulse template');
assert.equal(g.txns.length, 5);
// the dollar row of the template: 0.5 x USD 260 + USD 1.30, at 129.5
const usd = g.txns.at(-1);
assert.deepEqual([usd.symbol, usd.name, usd.price, usd.fees, usd.amount], ['US:AAPL', 'AAPL', 33670, 168.35, 17003.35]);
assert.deepEqual(P.parseUsNote(usd.note), { usd: 260, rate: 129.5, note: 'Bought on Hisa' });
assert.equal(P.parseUsNote('Paid to M-PESA'), null);
assert.equal(P.resolveTicker('nasdaq: brk-b'), 'US:BRK.B'); assert.equal(P.resolveTicker('GLD'), 'GLD'); assert.ok(!P.isUS('KCB'));
// no rate given: the Central Bank's for that day; none known: the row is left out with a warning; shillings stay as they are
const usRow = (extra) => `date,type,symbol,quantity,price,fees,amount,ref,note,currency,rate\n2026-03-02,buy,${extra}\n`;
assert.equal(P.parseStatement(usRow('AAPL,1,200,2,,,,USD,'), new Set(), { usdRate: () => 130 }).txns[0].amount, 26260);
const noRate = P.parseStatement(usRow('AAPL,1,200,2,,,,USD,'), new Set()); assert.equal(noRate.txns.length, 0); assert.match(noRate.warnings[0], /rate/);
assert.equal(P.parseStatement(usRow('US:AAPL,1,26000,260,,,USD 200 × 130,KES,'), new Set()).txns[0].amount, 26260);
assert.equal(P.estimateFee('pandapanda', 1000, '2026-12-01').total, 20); assert.equal(P.estimateFee('hisa', 1000, '2026-12-01').total, 10);
const gc = P.compute(g.txns.slice(0, 4).map((t) => ({ ...t, broker: 'ziidi' })));
assert.equal(gc.realisedTotal, 355.4);

const s = P.series(tx, quotes, new Map(), '2026-03-20');
assert.equal(s[0].date, '2026-01-05');
assert.equal(s.at(-1).value, 9478.9);

// ---------- trading costs ----------
for (const id of ['faida', 'hisa', 'dosikaa', 'fintrust', 'ziidi']) assert.ok(P.BROKERS.some((b) => b.id === id), id);
assert.equal(new Set(P.BROKERS.map((b) => b.id)).size, P.BROKERS.length, 'broker ids unique');
assert.equal(P.levies('2026-12-31').total.toFixed(2), '0.34');
assert.equal(P.levies('2027-01-01').total.toFixed(2), '0.38'); // CDSC 0.08 -> 0.12
assert.equal(P.stampDuty(9999), 2); assert.equal(P.stampDuty(10001), 4);
assert.equal(P.estimateFee('ziidi', 1000, '2026-12-01').total, 16.8); // 1.14% + 0.34% + KES 2
assert.equal(P.estimateFee('aib-axys', 5000, '2026-12-01').total, 84); // 1.30% + 0.34% + KES 2
assert.equal(P.estimateFee('hisa', 5000, '2026-12-01').total, 50);
assert.equal(P.estimateFee('faida', 1000, '2026-12-01').basis, 'cap');
assert.equal(P.estimateFee('faida', 1000, '2026-12-01', { custom: { faida: { brokerage: 1.2 } } }).total, 17.4);
// fitted rate recovers fee = 2 + 1.64% x value
const synth = [500, 900, 2500, 4000, 8000].map((v, i) => ({ broker: 'x', kind: 'buy', date: '2026-05-0' + (i + 1), qty: v / 10, price: 10, fees: Math.round((2 + 0.0164 * v) * 100) / 100 }));
const fx = P.fitFees(synth).x; assert.ok(fx.ok); assert.ok(Math.abs(fx.pct - 1.64) < 0.01); assert.ok(Math.abs(fx.fixed - 2) < 0.05);
// CDSC's levy goes from 0.08% to 0.12% on 1 Jan 2027: rates learned from 2026 trades rise with it, also once the first 2027 trade is in
assert.equal(P.estimateFee('x', 100000, '2026-12-31', { fit: fx }).total, 1642); assert.equal(P.estimateFee('x', 100000, '2027-01-04', { fit: fx }).total, 1682);
const later = (n) => P.fitFees([...synth, ...[3000, 6000].slice(0, n).map((v, i) => ({ broker: 'x', kind: 'buy', date: `2027-01-0${i + 4}`, qty: v / 10, price: 10, fees: Math.round((2 + 0.0168 * v) * 100) / 100 }))]).x;
for (const n of [1, 2]) { const g = later(n); assert.ok(g.ok && g.maxErr < 0.02, `fits across the change, ${g.maxErr}`); assert.ok(Math.abs(P.estimateFee('x', 100000, '2027-01-08', { fit: g }).total - 1682) < 1.5); assert.ok(Math.abs(P.estimateFee('x', 100000, '2026-12-08', { fit: g }).total - 1642) < 1.5); }
// price moves - trading fees = realised + unrealised; exit fees estimated per broker
const cf = P.compute(tx, quotes, { feeFor: (b, v) => P.estimateFee(b, v, '2026-12-01').total });
assert.equal(Math.round((cf.priceGain - cf.fees.trading) * 100) / 100, Math.round((cf.realisedTotal + cf.unrealised) * 100) / 100);
assert.ok(cf.exitFees > 0 && cf.holdings.every((h) => h.netIfSold < h.value));
// selling every share at the break-even price returns exactly the cost
for (const h of cf.holdings) { const v = h.qty * h.breakEven; const net = v - P.estimateFee('aib-axys', v, '2026-12-01').total; assert.ok(Math.abs(net - h.cost) < 0.02, `${h.symbol} break-even`); assert.ok(h.breakEven > h.avg); }

// ---------- cash: trading space vs direct M-PESA (Ziidi) ----------
const zz = [{ broker: 'ziidi', kind: 'buy', date: '2026-03-02', symbol: 'SCOM', name: 'SCOM', qty: 100, price: 20, fees: 30, amount: 2030 },
  { broker: 'ziidi', kind: 'sell', date: '2026-04-02', symbol: 'SCOM', name: 'SCOM', qty: 100, price: 25, fees: 37, amount: 2463 }];
const zc = P.compute(zz);
assert.equal(zc.cash, 0); assert.equal(zc.deposits, 2030); assert.equal(zc.withdrawals, 2463); assert.equal(zc.gain, 433); assert.equal(zc.cashBy.length, 0);
// a broker account emptied after taking profits out: value = trading space, profit stays, chart lines never go below 0
const out = [{ broker: 'aib-axys', kind: 'deposit', date: '2026-01-05', amount: 1000 },
  { broker: 'aib-axys', kind: 'buy', date: '2026-01-06', symbol: 'KCB', name: 'KCB', qty: 20, price: 45, fees: 16, amount: 916 },
  { broker: 'aib-axys', kind: 'sell', date: '2026-03-02', symbol: 'KCB', name: 'KCB', qty: 20, price: 60, fees: 21.6, amount: 1178.4 },
  { broker: 'aib-axys', kind: 'withdrawal', date: '2026-03-10', amount: 1255 }];
const oc = P.compute(out); assert.equal(oc.cash, 7.4); assert.equal(oc.marketValue, 0); assert.equal(oc.gain, 262.4); assert.deepEqual(oc.cashBy, [{ broker: 'aib-axys', cash: 7.4 }]);
const os = P.series(out, new Map(), new Map(), '2026-06-30');
assert.ok(os.every((p) => p.invested >= 0 && p.value >= 0)); assert.equal(os.find((p) => p.date === '2026-02-01').invested, 916);
const op = P.periods(os); const all = op.find((r) => r.label === 'ALL');
assert.equal(all.profit, 262.4); assert.equal(all.inflow, 1000); assert.equal(all.outflow, 1255); assert.equal(Math.round(all.pct * 100) / 100, 26.24);
// a month back from 31 March is the end of February, not 3 March
const mar = P.series(out, new Map(), new Map(), '2026-03-31'); assert.equal(P.periods(mar).find((r) => r.label === '1M').from, '2026-02-28');
const m1 = op.find((r) => r.label === '1M'); assert.equal(m1.profit, 0); assert.equal(op.find((r) => r.label === '1Y').available, false);
assert.equal(op.find((r) => r.label === '6M').available, false); assert.equal(op.find((r) => r.label === 'YTD').profit, 262.4);
console.log('portfolio engine: all checks passed');

{
// ---------- dividends, bonus shares ----------
const wk = (d) => new Date(d + 'T00:00:00Z').getUTCDay() % 6 !== 0;
// The NSE marks a share cum dividend up to and including the day the books close and ex dividend on the next trading day (price lists: I&M 14 to 16 Dec 2026,
// Kenya Power 26 to 30 Nov 2026); over 141 dividends since 2022 the price fell on that next day too, not when a trade could no longer settle in time.
assert.equal(P.lastCumDay('2026-12-15', wk), '2026-12-15'); assert.equal(P.lastCumDay('2026-12-13', wk), '2026-12-11'); // a Sunday counts as the Friday before
assert.equal(P.settledBy('2026-12-15', wk), '2026-12-10'); // Tuesday: Thursday's trade settles on it (T+3)
assert.equal(P.settledBy('2026-12-15', (d) => wk(d) && d !== '2026-12-14'), '2026-12-09'); // a holiday in between
const buy = (date, symbol, qty, price, broker = 'ziidi') => ({ broker, kind: 'buy', date, symbol, name: symbol, qty, price, fees: 0, amount: qty * price });
const acts = [
  { s: 'AAA', k: 'dividend', type: 'Final', amt: 1, cur: 'KES', books: '2026-06-16', pay: '2026-07-10' },
  { s: 'AAA', k: 'dividend', type: 'Special', amt: 0.5, cur: 'KES', books: '2026-06-16', pay: '2026-07-10' },
  { s: 'AAA', k: 'bonus', ratio: '1:10', books: '2026-08-18', pay: '2026-09-08' },
  { s: 'AAA', k: 'dividend', type: 'Interim', amt: 2, cur: 'KES', books: '2026-10-13', pay: '2027-01-05' },
];
const on = { today: '2026-12-23', trading: wk };
let en = P.entitlements([buy('2026-06-16', 'AAA', 105, 10), buy('2026-06-17', 'AAA', 100, 10)], acts, on);
const by = (k, st) => en.rows.filter((x) => x.k === k && x.state === st);
assert.equal(by('dividend', 'paid').length, 1); // final and special together; the shares bought a day too late do not count
assert.deepEqual([by('dividend', 'paid')[0].qty, by('dividend', 'paid')[0].gross, by('dividend', 'paid')[0].net], [105, 157.5, 149.63]);
assert.equal(by('bonus', 'paid')[0].add, 20); // 205 held, 1 for 10, whole shares only
assert.deepEqual([by('dividend', 'due')[0].qty, by('dividend', 'due')[0].net], [225, 427.5]); // the bonus shares earn the next one
let all = [buy('2026-06-16', 'AAA', 105, 10), buy('2026-06-17', 'AAA', 100, 10), ...en.txns]; let ec = P.compute(all, new Map([['AAA', { p: 10 }]]));
assert.equal(ec.holdings[0].qty, 225); assert.equal(ec.invested, 2050); assert.equal(ec.cash, 0); assert.equal(ec.dividends, 149.63); assert.equal(ec.divOut, 149.63);
assert.equal(ec.gain, Math.round((2250 - 2050 + 149.63) * 100) / 100); // bonus shares and dividends both count in the gain
// recorded by the user: nothing is added twice, and the amount they received wins
en = P.entitlements([buy('2026-06-16', 'AAA', 100, 10, 'faida'), { broker: 'faida', kind: 'dividend', symbol: 'AAA', date: '2026-07-14', amount: 140 }, { ...buy('2026-09-08', 'AAA', 10, 0, 'faida') }], acts, on);
assert.equal(by('dividend', 'received')[0].net, 140); assert.equal(by('bonus', 'received').length, 1); assert.equal(en.txns.length, 0);
// sold after the last cum day: still entitled; sold before: not
const sale = (date) => ({ broker: 'ziidi', kind: 'sell', date, symbol: 'AAA', name: 'AAA', qty: 100, price: 10, fees: 0, amount: 1000 });
assert.equal(P.entitlements([buy('2026-05-04', 'AAA', 100, 10), sale('2026-06-17')], acts, on).rows.length, 1);
assert.equal(P.entitlements([buy('2026-05-04', 'AAA', 100, 10), sale('2026-06-16')], acts, on).rows.length, 0);
assert.equal(P.moneyMove({ broker: 'faida', kind: 'dividend', amount: 5, note: 'Paid to M-PESA or bank' }).cash, 0);
assert.equal(P.moneyMove({ broker: 'faida', kind: 'dividend', amount: 5 }).cash, 5);

// ---------- money-weighted return against the index ----------
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} vs ${b}`);
near(P.moneyReturn([{ t: 0, a: -100 }, { t: 1, a: 110 }]), 0.1);
near(P.moneyReturn([{ t: 0, a: -100 }, { t: 0.5, a: -100 }, { t: 1, a: 210 + 5 }]), 0.10062, 1e-3);
assert.equal(P.moneyReturn([{ t: 0, a: -100 }]), null);
// Excel's own XIRR example: 37.34% a year
{ const d = ['2008-01-01', '2008-03-01', '2008-10-30', '2009-02-15', '2009-04-01'].map((x) => Date.parse(x) / 864e5); const v = [-10000, 2750, 4250, 3250, 2750]; const T = d[4] - d[0];
  near(Math.pow(1 + P.moneyReturn(v.map((a, i) => ({ a, t: (d[i] - d[0]) / T }))), 365 / T) - 1, 0.3733625, 1e-5); }
// a portfolio that IS the index earns exactly the index, whatever goes in and out
{ const closes = new Map(); let px = 100; const sr = []; let v = 0;
  for (let i = 0, d = '2025-01-01'; i < 500; i++, d = P.addDay(d)) { const w = wk(d); const nx = w ? px * (1 + 0.01 * Math.sin(i)) : px; if (w) closes.set(d, nx); v *= nx / px; px = nx; const flow = i === 0 ? 1000 : i === 100 ? 500 : i === 200 ? -900 : i === 300 ? 50 : 0; v += flow; sr.push({ date: d, value: v, flow }); }
  // the same money in a rate: 10% a year on 91-day bills with 15% tax makes 8.5%, rolled over every 91 days
  { const bill = P.rateIndex({ d: ['2024-01-01', '2024-07-01'], c: [10, 20] }, { keep: 0.85, term: 91, to: '2024-12-31' });
    near(bill.get('2024-04-01') / bill.get('2024-01-01'), 1 + 0.085 * 91 / 365, 1e-9); near(bill.get('2024-09-30') / bill.get('2024-07-01'), 1 + 0.17 * 91 / 365, 1e-9); assert.equal(bill.has('2023-12-31'), false); assert.equal([...bill.keys()].at(-1), '2024-12-31');
    const cpi = P.rateIndex({ d: ['2024-01-31'], c: [5] }, { to: '2025-01-30' }); near(cpi.get('2025-01-30'), 1.05, 1e-9); assert.equal(P.rateIndex({ d: [], c: [] }, {}).size, 0); }
  for (const r of P.versus(sr, closes)) { near(r.you, r.index, 1e-2); near(r.profit, r.indexProfit, 0.05); }
  assert.ok(P.versus(sr, closes).find((r) => r.label === 'ALL').yearly); }
{ const L = P.linkProblem; // an e-mail link that has expired is explained
  assert.equal(L('#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired').code, 'expired'); assert.equal(L('#error=server_error&error_description=Unable').code, 'other'); assert.equal(L('', '?pf=1&error=access_denied&error_code=otp_expired').code, 'expired');
  for (const h of ['', '#portfolio', '#access_token=abc&type=signup', '#equities']) assert.equal(L(h, '?pf=1'), null); }
console.log('dividends and index comparison passed');
}
