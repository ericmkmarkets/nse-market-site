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
assert.equal(g.txns.length, 4);
const gc = P.compute(g.txns.map((t) => ({ ...t, broker: 'ziidi' })));
assert.equal(gc.realisedTotal, 355.4);

const s = P.series(tx, quotes, new Map(), '2026-03-20');
assert.equal(s[0].date, '2026-01-05');
assert.equal(s.at(-1).value, 9478.9);
console.log('portfolio engine: all checks passed');
