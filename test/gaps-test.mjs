// scripts/gaps.mjs: missing changes, coins the sheet could not refresh, indices without a Yahoo symbol.
import assert from 'node:assert/strict';
import { applyClose, applyCoins, changes, closeAt, fillBlanks, fillFromHistory, INDEX_FEEDS, indexCloses, keepNewer } from '../scripts/gaps.mjs';

const H = (o) => ({ d: Object.keys(o), c: Object.values(o) });
globalThis.MPDays.today = () => '2026-12-24'; // the made-up closes are from then
const now = Date.parse('2026-12-24T11:58:00Z');

// the close on or before a day, but not one from long before it
const h = H({ '2025-12-31': 6065, '2026-11-24': 5000, '2026-12-16': 5195, '2026-12-18': 5658, '2026-12-23': 5743 });
assert.equal(closeAt(h, '2026-12-17'), 5195); assert.equal(closeAt(h, '2026-12-10'), null); assert.equal(closeAt(h, '2020-01-01'), null);
assert.deepEqual(changes(h, 5786, '2026-12-24'), { pct7d: 11.3763, m1: 15.72, ytd: -4.6002, y1: null });
{ const t = globalThis.MPDays.today; globalThis.MPDays.today = () => '2027-01-02'; assert.equal(changes(h, 5786, '2026-12-31').ytd, null, 'no price of the new year yet'); globalThis.MPDays.today = t; }

// cocoa: only the blanks are filled, in the card and in the table
const com = () => ({ quotes: [{ name: 'Cocoa', symbol: 'CC=F', price: 5786, pct: 0.98, time: '2026-12-24 14:22', spark: [5786] }],
  tables: [{ name: 'Mkt_Commodities', headers: ['Group', 'Name', 'Symbol', 'Price', 'Change %', '1W %', '1M %', 'YTD %', '1Y %', 'Spark 30D'], rows: [['Agriculture', 'Cocoa', 'CC=F', '5,786.00', '+0.98', '', '+9.99', '', '', '5786']] }] });
const c = com(); assert.ok(fillBlanks(c, c.quotes[0], h));
assert.deepEqual([c.quotes[0].pct, c.quotes[0].pct7d, c.quotes[0].ytd], [0.98, 11.3763, -4.6002]);
assert.deepEqual(c.tables[0].rows[0].slice(4, 9), ['+0.98', '+11.38', '+9.99', '-4.60', '']);
assert.deepEqual(c.quotes[0].spark, [5000, 5195, 5658, 5743, 5786]);
const none = com(); assert.equal(fillBlanks(none, none.quotes[0], null), false); assert.equal(none.quotes[0].pct7d, undefined);

// coins
const cryHead = ['Rank', 'Name', 'Symbol', 'Price (USD)', 'Change % 24h', '7D %', '30D %', 'YTD %', '1Y %', 'Market Cap (USD)', 'Price (KES)', 'Market Time (EAT)', 'Status', 'Source', 'Last Updated (EAT)', 'Spark 7D'];
const cry = () => ({ quotes: [
  { name: 'Bitcoin', symbol: 'BTC', price: 48300.24, pct: 2.77, kes: 6284827.23, time: '2026-12-24 14:42', status: 'Live', spark: [1, 2, 3, 4, 48300] },
  { name: 'Hyperliquid', symbol: 'HYPE', price: 66.3, pct: 1.5, pct7d: 4.06, kes: 8633.59, time: '2026-12-23 16:11', status: 'Stale' },
  { name: 'Same Ticker', symbol: 'XYZ', price: 10, time: '2026-12-24 14:42', status: 'Live' }],
tables: [{ name: 'Mkt_Crypto', headers: cryHead, rows: [
  ['1', 'Bitcoin', 'BTC', '48,300.24', '+2.77', '', '', '', '', '9', '6,284,827.23', '2026-12-24 14:42', 'Live', 'Yahoo Finance (CoinGecko unavailable)', '2026-12-24 14:42:31', '1'],
  ['10', 'Hyperliquid', 'HYPE', '66.30', '+1.50', '+4.06', '', '', '', '9', '8,633.59', '2026-12-23 16:11', 'Stale', 'CoinGecko', '2026-12-23 16:12:30', '1'],
  ['11', 'Same Ticker', 'XYZ', '10', '', '', '', '', '', '', '', '2026-12-24 14:42', 'Live', 'Yahoo Finance', '2026-12-24 14:42:31', '']] }] });
const coin = (symbol, price, d7) => ({ symbol, name: symbol, current_price: price, market_cap: 1e9, last_updated: '2026-12-24T11:57:00.000Z', price_change_percentage_24h_in_currency: 2, price_change_percentage_7d_in_currency: d7,
  price_change_percentage_30d_in_currency: 3, price_change_percentage_1y_in_currency: -44, sparkline_in_7d: { price: Array.from({ length: 168 }, (_, i) => price + i) } });
const k = cry(); assert.equal(applyCoins(k, [coin('btc', 48277, 7.8), coin('hype', 68.98, 10.2), coin('xyz', 900, 1)], now), 2);
const [btc, hype, xyz] = k.quotes;
assert.deepEqual([btc.price, btc.pct, btc.pct7d, btc.time, btc.status, btc.kes], [48277, 2, 7.8, '2026-12-24 14:57', 'Live', 6281803.24]);
assert.deepEqual([hype.price, hype.pct7d, hype.status], [68.98, 10.2, 'Live']); assert.equal(btc.spark.length, 43);
assert.equal(xyz.price, 10, 'another coin with the same ticker is refused');
assert.deepEqual(k.tables[0].rows[1].slice(3, 9), ['68.98', '+2.00', '+10.20', '+3.00', '', '-44.00']); assert.deepEqual(k.tables[0].rows[1].slice(11, 15), ['2026-12-24 14:57', 'Live', 'CoinGecko', '2026-12-24 14:58:00']);
const older = cry(); assert.equal(applyCoins(older, [{ ...coin('btc', 48000, 1), last_updated: '2026-12-24T10:00:00Z' }], now), 0, 'an older answer changes nothing');

// CoinGecko silent: what the site showed a moment ago stays, for a day at most
const later = cry(); assert.equal(keepNewer(later, k, now + 3600e3), 2); assert.deepEqual([later.quotes[1].price, later.quotes[1].status, later.tables[0].rows[1][3], later.tables[0].rows[1][12]], [68.98, 'Stale', '68.98', 'Stale']);
const old = cry(); assert.equal(keepNewer(old, k, now + 30 * 3600e3), 0); assert.equal(old.quotes[1].price, 66.3); assert.equal(keepNewer(cry(), null), 0);

// indices without a live source: 18 Dec was compared with 17 Dec and called a week
assert.deepEqual(INDEX_FEEDS['TPEx Index'].parse([{ Date: '20261224', Close: '290.22' }]), [['2026-12-24', 290.22]]);
assert.deepEqual(INDEX_FEEDS['BSE 50 (Beijing)'].parse({ data: { code: '899050', klines: ['2026-12-24,784.57,796.15,801.88,782.54'] } }), [['2026-12-24', 796.15]]);
const glo = () => ({ quotes: [{ name: 'TPEx Index', price: 300.16, pct: -1.14, pct7d: -1.14, ytd: 8.66, day: '2026-12-18' }, { name: 'S&P 500', symbol: '^GSPC', price: 7378, pct7d: 2.5, day: '2026-12-23' }],
  tables: [{ name: 'Global_Indices', headers: ['Index', 'RIC', 'Last', 'Change', 'Change %', 'Open', 'Prev close', '52W high', '52W low', '1W %', '1M %', 'YTD %', '1Y %', 'Price date', 'Note'], rows: [['TPEx Index', '', '300.16', '-3.46', '-1.14', '299', '303.62', '453.5', '263.31', '-1.14', '2.36', '8.66', '11.27', '2026-12-18', 'last stored close (no free live source found)']] }] });
const G = glo(); const got = await indexCloses(G, { getJSON: async () => [{ Date: '20261223', Close: '289.94' }, { Date: '20261224', Close: '290.22' }, { Date: '20261222', Close: '3' }] });
assert.deepEqual(got, { 'q:TPEx Index': { '2026-12-23': 289.94, '2026-12-24': 290.22 } });
assert.deepEqual(await indexCloses(glo(), { getJSON: async () => { throw new Error('down'); } }), {});
const th = H({ '2025-12-31': 276.23, '2026-12-11': 290.7, '2026-12-17': 303.62, '2026-12-18': 300.16, '2026-12-23': 289.94, '2026-12-24': 290.22 });
const n = await fillFromHistory({ global: G, commodities: com(), crypto: cry() }, async (id) => (id === 'q:TPEx Index' ? th : id === 'q:CC=F' ? h : null));
assert.deepEqual(n, { closes: 1, filled: 1 });
assert.deepEqual(G.quotes[0], { name: 'TPEx Index', price: 290.22, pct: 0.1, pct7d: -4.41, ytd: 5.06, day: '2026-12-24' });
assert.deepEqual(G.tables[0].rows[0].slice(2, 7), ['290.22', '0.28', '0.1', '', '289.94']); assert.deepEqual(G.tables[0].rows[0].slice(9), ['-4.41', '', '5.06', '', '2026-12-24', 'daily close, Taipei Exchange']);
assert.equal(G.quotes[1].pct7d, 2.5);
// same day, no newer close: the week is still counted from the price's own day
const S = glo(); applyClose(S, S.quotes[0], H({ '2026-12-11': 290.7, '2026-12-17': 303.62, '2026-12-18': 300.16 })); assert.equal(S.quotes[0].pct7d, 3.25);
console.log('gaps test passed');
