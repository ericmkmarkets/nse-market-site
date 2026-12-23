// Ziidi Trader screenshots: words on the picture -> trades. All trades here are made up.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const C = createRequire(import.meta.url)('../site/assets/js/shot-core.js');
const P = createRequire(import.meta.url)('../site/assets/js/pf-core.js');

// one line of words starting at x, on height y
const line = (text, x, y, h = 26) => { let at = x; return text.split(' ').map((t) => { const w = { t, x0: at, x1: at + t.length * 16, y0: y, y1: y + h }; at = w.x1 + 12; return w; }); };
const card = (y, [tick, badge, when, paid, detail]) => [...line(`${tick} ${badge}`, 300, y), ...line(paid, 1150, y + 3), ...line(when, 310, y + 64), ...line(detail, 930, y + 58)];
const live = new Set(['SCOM', 'KCB', 'EQTY', 'COOP', 'KQ']);
const cards = [
  ['SCOM', 'sell', '14 Jan, 10:05', 'KSH 2,953.60', '100 shares | KES 30/share'],
  ['KCB', 'Bly', '02 Dec, 14:41', 'KSH 5,176.00', '100 shares | KES 51/share'],
  ['KC8', 'buy', '02 Dec, 09:31', 'KSH 5,176.00', '100 shares | KES 51/share'],
  ['EQTY', 'geil', '29 Feb, 11:00', 'KSH 1,180.24', '20 shares | KES 60/share'],
];
const words = [...line('262', 1345, 61), ...line('ZiiDi Trader', 160, 190, 40), ...line('Pending Orders 0 My Trades 4', 197, 419), ...cards.flatMap((c, i) => card(680 + i * 280, c)), ...line('Home Trade Portfolio Account', 157, 3100)].sort(() => 0.5 - Math.random());
const colour = { 680: 'sell', 960: 'buy', 1240: null, 1520: 'sell' };
const fee = (v) => P.estimateFee('ziidi', v, '2026-12-01').total;
const r = C.read(words, { live, side: (w) => colour[w.y0], fee });
assert.equal(r.trades.length, 4); assert.equal(r.cut, 0); assert.ok(r.ziidi && r.tab);
const [a, b, c, d] = r.trades;
assert.deepEqual([a.symbol, a.kind, a.day, a.mon, a.time, a.qty, a.price, a.amount, a.fees], ['SCOM', 'sell', 14, 1, '10:05', 100, 30, 2953.6, 46.4]);
assert.deepEqual([b.symbol, b.kind, b.fees, b.flags], ['KCB', 'buy', 76, []]);
assert.equal(c.symbol, 'KCB'); assert.equal(c.kind, 'buy'); assert.match(c.flags.join(), /Check the share/); // misread ticker, side from the amounts
assert.equal(d.kind, 'sell');

// a number read wrongly does not pass quietly: charges far from the usual, or the colour against the sum
const bad = (paid, detail, side) => C.read(card(100, ['SCOM', 'x', '14 Jan, 10:05', paid, detail]), { live, side: () => side, fee }).trades[0].flags.join();
assert.match(bad('KSH 2,353.60', '100 shares | KES 30/share', 'sell'), /do not fit/);
assert.match(bad('KSH 3,046.40', '100 shares | KES 30/share', 'sell'), /do not fit/);
assert.match(bad('KSH 304.64', '100 shares | KES 30/share', null), /do not fit/);
assert.equal(bad('KSH 3,046.40', '100 shares | KES 30/share', 'buy'), '');
// a card cut off at the top of the picture has no ticker line
assert.equal(C.read(card(100, cards[0]).filter((w) => w.y0 > 120), { live, fee }).cut, 1);
assert.equal(C.read(line('Nothing to see here', 10, 10), { live }).trades.length, 0);

// years: from the day of the picture backwards; 29 February only exists in a leap year
const y = C.addYears(r.trades, '2027-01-20').map((t) => t.date);
assert.deepEqual(y, ['2027-01-14', '2026-12-02', '2026-12-02', '2024-02-29']);
assert.equal(C.addYears([a], '2027-01-10')[0].date, '2026-01-14');
// the market price settles it when the order cannot: SCOM at 30 fits 2026, not 2027
const fits = (s, day, p) => (day.startsWith('2026') ? p === 30 : day.startsWith('2027') ? p === 20 : null);
assert.equal(C.addYears([a], '2027-01-20', fits)[0].date, '2026-01-14');
assert.match(C.addYears([{ ...a, price: 99 }], '2027-01-20', fits)[0].flags.join(), /far from the market price/);

// the same card on two pictures has one reference; two equal trades in one minute stay two
const one = C.addRefs(C.addYears(r.trades, '2027-01-20')), two = C.addRefs(C.addYears(r.trades.slice(1), '2027-01-20'));
assert.equal(one[1].ref, two[0].ref); assert.equal(new Set(one.map((t) => t.ref)).size, 4);
assert.equal(C.addRefs([one[0], one[0]].map(({ ref, ...t }) => t))[1].ref, `${one[0].ref}#2`);
console.log('shot test ok');
