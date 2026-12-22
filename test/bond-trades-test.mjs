// Offline test of the secondary-market bond trades (rows as CBK's table 36025 returns them).
import assert from 'node:assert/strict';
import { buildTrades, parseTrades, shapeTrades, TRADING_DAYS } from '../scripts/bond-trades.mjs';

const real = [
  ['16/12/2026', 'KE8000006760', 'FXD1/2026/030', '250,000,000.00', '235,909,500.00', '10,680', '92.372', '94.3638', '13.55'],
  ['16/12/2026', 'KE8000006760', 'FXD1/2026/030', '100,000,000.00', '92,714,100.00', '10,680', '90.7223', '92.7141', '13.8'],
  ['08/12/2026', 'KE5000008432', 'FXD1/2018/015', '650,000,000.00', '681,029,050.00', '2,344', '104.0091', '104.7737', '11.7411'],
  ['07/12/2026', 'KE5000008432', 'FXD1/2018/015', '570,000,000.00', '572,818,650.00', '2,345', '99.7647', '100.4945', '12.7'],
];
const s = shapeTrades(parseTrades([...real, ['', '', '', '', '', '', '', '', ''], ['16/12/2026', 'X', 'FXD9/2026/001', '1,000', '1,000', '10', '100', '100', '']]));
assert.deepEqual([s.from, s.to, s.days, s.count, s.rows.length], ['2026-12-07', '2026-12-16', 3, 4, 2]);
assert.deepEqual(s.rows.map((r) => [r.issue, r.maturity, r.trades, r.valueM, r.last]), [['FXD1/2018/015', '2033-05-09', 2, 1220, '2026-12-08'], ['FXD1/2026/030', '2056-03-13', 2, 350, '2026-12-16']]);
// weighted by face value: (250 x 13.55 + 100 x 13.80) / 350
assert.equal(s.rows[1].ytm, 13.621); assert.deepEqual([s.rows[1].low, s.rows[1].high], [13.55, 13.8]);
assert.equal(shapeTrades([]), null);

// paging: 300 trades a day, 1,000 a page -> reads on until the oldest day used is whole
const days = Array.from({ length: 20 }, (_, i) => `${String(28 - i).padStart(2, '0')}/11/2026`);
const table = days.flatMap((d) => Array.from({ length: 300 }, (_, i) => [d, 'KE1', 'FXD1/2020/015', String(1000 + i), '1', '3,000', '100', '101', '12.5']));
let calls = 0;
const fetchImpl = async (_, { body }) => { calls++; const p = new URLSearchParams(body); assert.equal(p.get('order[1][column]'), '2'); const st = +p.get('start'); return { ok: true, text: async () => JSON.stringify({ data: table.slice(st, st + +p.get('length')) }) }; };
const b = await buildTrades({ fetchImpl });
assert.deepEqual([calls, b.days, b.count, b.to], [4, TRADING_DAYS, 3000, '2026-11-28']);
await assert.rejects(buildTrades({ fetchImpl: async () => ({ ok: true, text: async () => '0' }) }));
console.log('bond trades test passed');
