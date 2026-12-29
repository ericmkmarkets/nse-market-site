// The report e-mail's portfolio numbers must equal the website's (pf-core.js), on made-up statements.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { overview, overviewHtml } from '../supabase/functions/reports/overview.js';
const P = createRequire(import.meta.url)('../site/assets/js/pf-core.js');

const text = readFileSync(new URL('./fixtures/sample-axys-statement.csv', import.meta.url), 'utf8');
const base = P.parseStatement(text, new Set(['SCOM', 'KCB'])).txns.map((t) => ({ ...t, broker: 'aib-axys' }));
const second = P.parseStatement(P.TEMPLATE_CSV, new Set(['SCOM'])).txns.map((t) => ({ ...t, broker: 'ziidi' }));
const oversold = [{ broker: 'aib-axys', date: '2026-04-01', kind: 'sell', symbol: 'KCB', name: 'KCB', qty: 80, price: 45, amount: 3500, fees: 100 }];
const more = [{ broker: 'ziidi', date: '2026-05-01', kind: 'buy', symbol: 'KCB', name: 'KCB', qty: 10, price: 40, amount: 405, fees: 5 }, { broker: 'ziidi', date: '2026-05-02', kind: 'dividend', symbol: 'KCB', name: 'KCB', amount: 30 }];
const eq = { asOf: '2026-12-21 15:00:00 EAT', rows: [{ s: 'KCB', p: 45, c: 1, pc: 44, pct: 2.27 }, { s: 'SCOM', p: 30, c: -0.5, pc: 30.5, pct: -1.64 }] };
const quotes = new Map(eq.rows.map((r) => [r.s, r]));
// numerics come back from Postgres as strings in some clients: feed strings on purpose
const toDb = (t) => ({ broker: t.broker, trade_date: t.date, kind: t.kind, symbol: t.symbol || null, name: t.name || null, quantity: t.qty ? String(t.qty) : null, price: t.price ? String(t.price) : null, amount: String(t.amount), fees: String(t.fees || 0), seq: t.seq || 0 });

for (const [label, tx] of [['one broker', base], ['two brokers', [...base, ...second, ...more]], ['oversold', [...base, ...oversold]], ['empty', []]]) {
  const a = P.compute(tx, quotes); const b = overview(tx.map(toDb), eq);
  for (const [x, y] of [['cash', 'cash'], ['accountValue', 'accountValue'], ['netContrib', 'net'], ['gain', 'gain'], ['invested', 'invested'], ['marketValue', 'marketValue'], ['unrealised', 'unrealised'], ['realisedTotal', 'realised'], ['today', 'day'], ['dividends', 'dividends'], ['income', 'income'], ['gainPct', 'gainPct'], ['todayPct', 'dayPct']]) assert.equal(b[y], a[x], `${label}: ${y}`);
  assert.deepEqual(b.fees, { trading: a.fees.trading, other: a.fees.other }, `${label}: fees`);
  assert.deepEqual(b.holdings.map((h) => [h.symbol, h.qty, h.value, h.price]), a.holdings.map((h) => [P.usTicker(h.symbol), h.qty, h.value, h.price]), `${label}: holdings`);
}
// bonus shares, dividends worked out from the calendar and US shares, as on the website
{
  const tx = [{ broker: 'ziidi', date: '2026-01-05', kind: 'buy', symbol: 'KCB', name: 'KCB', qty: 100, price: 40, amount: 4060, fees: 60 }, { broker: 'hisa', date: '2026-01-06', kind: 'buy', symbol: 'US:AAPL', name: 'AAPL', qty: 2, price: 26000, amount: 52520, fees: 520 }];
  const actions = [{ s: 'KCB', k: 'bonus', ratio: '1:1', books: '2026-05-15' }, { s: 'KCB', k: 'dividend', type: 'Final', amt: 2, books: '2026-06-15', pay: '2026-07-10' }];
  const market = { sections: { equities: eq, macro: { cbkFx: { rows: [{ code: 'USD', name: 'US DOLLAR', rate: 130 }] } } } }; const us = { rows: { AAPL: { n: 'Apple', p: 210, prev: 200 } } };
  const extra = P.entitlements(tx, actions, { today: '2026-12-30', trading: P.weekday, fx: (c) => P.kesRate(market.sections.macro.cbkFx.rows, c) }).txns; assert.equal(extra.length, 2);
  const a = P.compute([...tx, ...extra], P.quoteMap(eq, us, 130)); const b = overview(tx.map(toDb), eq, { actions, us, fxRows: market.sections.macro.cbkFx.rows, today: '2026-12-30', trading: P.weekday });
  assert.equal(b.holdings.find((h) => h.symbol === 'KCB').qty, 200); assert.equal(b.holdings.find((h) => h.symbol === 'KCB').value, 9000);
  assert.equal(b.holdings.find((h) => h.symbol === 'AAPL').value, 54600); assert.ok(b.holdings.every((h) => h.live)); assert.equal(b.dividends, 380);
  for (const [x, y] of [['accountValue', 'accountValue'], ['gain', 'gain'], ['dividends', 'dividends'], ['today', 'day'], ['netContrib', 'net']]) assert.equal(b[y], a[x], y);
  assert.ok(overviewHtml(b, 'https://example.com/').includes('AAPL'));
}
const evil = overviewHtml(overview([toDb({ broker: 'x', date: '2026-01-01', kind: 'buy', symbol: '<IMG>', name: '<b>', qty: 1, price: 1, amount: 1 })], eq), 'https://example.com/');
assert.ok(!evil.includes('<IMG>'), 'names are escaped');
console.log('report overview: matches the website engine');
