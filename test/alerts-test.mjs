// Alert rules on a made-up snapshot. Run: node test/alerts-test.mjs
import assert from 'node:assert/strict';
import { alertsFor, cleanSettings, emailFor, isQuiet, mergeNews, mentions, NEWS_WORDS, newsUrl, parseRss, updateMemory, isHeld, retryDue } from '../supabase/functions/alerts/rules.js';

const at = (s) => Date.parse(`${s}+03:00`);
const snapAt = (day, rows, extra = {}) => ({ sections: { equities: { asOf: `${day} 11:00:00 EAT`, rows }, commodities: { quotes: [] }, macro: { indicators: [] }, fixedIncome: {}, ...extra } });
const row = (s, p, pc) => ({ s, p, pc, pct: +(((p - pc) / pc) * 100).toFixed(4) });
const run = (o) => alertsFor({ settings: {}, watch: ['AAA'], since: '2026-12-01T00:00:00Z', mem: {}, news: {}, ...o });
const keys = (l) => l.map((a) => a.key);

// ---- prices: Tuesday 22 Dec 2026 ----
const D = '2026-12-22';
const pre = snapAt(D, [row('AAA', 91, 100), row('BBB', 91, 100), row('CCC', 100, 100)]);
let mem = updateMemory({}, pre, at(`${D}T09:10:00`));
assert.equal(mem.open.date, D);
assert.deepEqual(run({ snap: pre, mem, now: at(`${D}T09:10:00`) }), [], 'nothing before the open');
assert.deepEqual(run({ snap: pre, mem, now: at(`${D}T09:40:00`) }), [], "yesterday's fall is not repeated while a stock has not traded");
let live = snapAt(D, [row('AAA', 83.5, 91), row('BBB', 82, 91), row('CCC', 109, 100)]);
let got = run({ snap: live, mem, now: at(`${D}T11:00:00`) });
assert.deepEqual(keys(got), [`price:AAA:${D}:down:near`]); assert.equal(got[0].url, './#equities/AAA', 'an alert opens the share it is about');
assert.match(got[0].title, /AAA down 8\.2%/);
assert.deepEqual(keys(run({ snap: live, mem, now: at(`${D}T11:00:00`), settings: { price: { all: true, rise: true } } })), [`price:AAA:${D}:down:near`, `price:BBB:${D}:down:limit`, `price:CCC:${D}:up:near`]);
assert.deepEqual(run({ snap: live, mem, now: at(`${D}T11:00:00`), settings: { price: { at: 9 } } }), []);
assert.deepEqual(run({ snap: live, mem, now: at(`${D}T11:00:00`), settings: { price: { on: false } } }), []);
assert.deepEqual(run({ snap: snapAt('2026-12-21', live.sections.equities.rows), mem, now: at(`${D}T11:00:00`) }), [], 'old feed');
assert.deepEqual(run({ snap: live, mem: {}, now: at(`${D}T09:45:00`) }), [], 'no pre-open picture: wait');
assert.equal(run({ snap: live, mem: {}, now: at(`${D}T10:05:00`) }).length, 1);
assert.deepEqual(run({ snap: snapAt('2026-12-26', live.sections.equities.rows), mem: {}, now: at('2026-12-26T11:00:00') }), [], 'Saturday');
assert.deepEqual(run({ snap: snapAt(D, [row('AAA', 50, 100)]), mem, now: at(`${D}T11:00:00`) }), [], 'a split is not a limit move');

// ---- target prices ----
const T = (p) => ({ settings: { price: { on: false }, targets: { AAA: p } }, watch: [], mem, now: at(`${D}T11:00:00`) });
got = run({ snap: live, ...T({ down: { at: 84, set: 'x' }, up: { at: 95, set: 'y' } }) });
assert.deepEqual(keys(got), ['target:AAA:down:84:x']); assert.equal(got[0].url, './#equities/AAA');
assert.equal(got[0].title, 'AAA reached your target of KES 84.00'); assert.equal(got[0].body, 'It fell to KES 83.50, down 8.2% today.');
assert.deepEqual(keys(run({ snap: live, ...T({ up: { at: 83.5, set: 'y' } }) })), ['target:AAA:up:83.5:y'], 'touching counts');
assert.deepEqual(run({ snap: pre, ...T({ down: { at: 95, set: 'x' } }) }), [], 'not on a price left over from yesterday');
assert.deepEqual(cleanSettings({ targets: { AAA: { up: { at: '9' } }, BBB: null } }).targets, {});

// ---- oil ----
const oil = (pct, time) => snapAt(D, [], { commodities: { quotes: [{ symbol: 'BZ=F', name: 'Brent crude', price: 92.4, pct, pct7d: 5, time }] } });
assert.deepEqual(keys(run({ snap: oil(3.4, `${D} 14:01`), now: at(`${D}T14:10:00`) })), [`oil:${D}:up`]);
assert.deepEqual(run({ snap: oil(2.4, `${D} 14:01`), now: at(`${D}T14:10:00`) }), []);
assert.deepEqual(run({ snap: oil(-4, `${D} 14:01`), now: at(`${D}T14:10:00`) }), []);
assert.equal(run({ snap: oil(-4, `${D} 14:01`), now: at(`${D}T14:10:00`), settings: { oil: { fall: true } } }).length, 1);
assert.deepEqual(run({ snap: oil(4, '2026-12-19 01:00'), now: at('2026-12-20T12:00:00') }), [], 'weekend: old move');
assert.deepEqual(keys(run({ snap: oil(4, '2026-12-23 00:30'), now: at('2026-12-23T00:40:00'), settings: { quiet: false } })), [`oil:${D}:up`], 'same trading day after midnight');

// ---- CBR and T-bills: baseline is silent, the next one is not ----
const cb = (asOf, value, prev, tb) => snapAt(D, [], { macro: { indicators: [{ key: 'cbr', value, prev, asOf }] }, fixedIncome: { tbills: { latest: [{ tenor: 91, rate: 8.75, prev: 8.74, date: tb }] } } });
mem = updateMemory({}, cb('2026-12-08', 8.75, 8.75, '2026-12-21'), at(`${D}T10:00:00`));
assert.deepEqual(run({ snap: snapAt(D, []), mem, now: at(`${D}T10:00:00`), settings: { tbill: true } }), []);
mem = updateMemory(mem, cb('2027-02-09', 8.5, 8.75, '2027-02-08'), at('2027-02-09T16:00:00'));
got = run({ snap: snapAt(D, []), mem, now: at('2027-02-09T16:05:00'), settings: { tbill: true } });
assert.deepEqual(keys(got), ['cbr:2027-02-09', 'tbill:2027-02-08']);
assert.equal(got[0].title, 'CBK cuts its rate to 8.5%');
assert.deepEqual(run({ snap: snapAt(D, []), mem, now: at('2027-02-09T16:05:00'), since: '2027-02-09T13:02:00Z' }), [], 'turned on after the announcement');

// ---- auctions ----
const A = { id: 'primary:X:2027-01', type: 'primary', status: 'open', issues: ['FXD1/2026/010', 'FXD1/2019/020'], bonds: [{ coupon: 12.873 }], saleEnd: '2026-12-22', offeredM: 70000, prospectusUrl: 'https://www.centralbank.go.ke/x.pdf' };
const auc = (...l) => snapAt(D, [], { fixedIncome: { auctions: l } });
got = run({ snap: auc(A, { ...A, id: 'old', saleEnd: '2026-12-21' }), now: at(`${D}T10:00:00`) });
assert.deepEqual(keys(got), ['auction:primary:X:2027-01']);
assert.equal(got[0].body, 'KES 70 billion on offer, coupon 12.873%, bids close 22 Dec.');
assert.equal(run({ snap: auc({ ...A, type: 'switch', saleEnd: null, auctionDate: null, settlementDate: '2026-12-29', prospectusUrl: 'javascript:alert(1)' }), now: at(`${D}T10:00:00`) })[0].url, './#fixed');
mem = updateMemory({}, auc(A, { ...A, id: 'done', status: 'result' }), at(`${D}T10:00:00`));
assert.deepEqual(mem.results, { done: null });
const res = auc({ ...A, status: 'result', acceptedM: 81250 }, { ...A, id: 'done', status: 'result' });
mem = updateMemory(mem, res, at('2026-12-23T18:00:00'));
got = run({ snap: res, mem, now: at('2026-12-23T18:05:00') });
assert.deepEqual(keys(got), ['auction-result:primary:X:2027-01']);
assert.equal(got[0].body, 'CBK accepted KES 81.3 billion against KES 70 billion on offer.');

// ---- news ----
const rss = `<rss><item><title>Safaricom profit rises &amp; dividend up - Business Daily</title><link>https://news.google.com/a</link><pubDate>Tue, 22 Dec 2026 06:00:00 GMT</pubDate><source url="x">Business Daily</source></item>
<item><title>Dividend up as Safaricom profit rises - Nation</title><link>https://news.google.com/b</link><pubDate>Tue, 22 Dec 2026 07:00:00 GMT</pubDate><source url="x">Nation</source></item>
<item><title>Unrelated bank story - Nation</title><link>https://news.google.com/c</link><pubDate>Tue, 22 Dec 2026 07:00:00 GMT</pubDate><source url="x">Nation</source></item></rss>`;
const items = parseRss(rss); assert.equal(items.length, 3); assert.equal(items[0].title, 'Safaricom profit rises & dividend up');
const news = { SCOM: mergeNews([], 'SCOM', items, at(`${D}T11:00:00`)) };
assert.equal(news.SCOM.length, 1, 'one alert per story');
got = run({ watch: ['SCOM'], snap: snapAt(D, []), news, now: at(`${D}T11:00:00`) });
assert.equal(got[0].title, 'SCOM: Safaricom profit rises & dividend up');
assert.deepEqual(run({ watch: ['KCB'], snap: snapAt(D, []), news, now: at(`${D}T11:00:00`) }), []);
assert.deepEqual(run({ watch: ['SCOM'], snap: snapAt(D, []), news, now: at(`${D}T11:00:00`), since: '2026-12-22T07:30:00Z' }), []);
const h = (title, source = 'Nation', m = 0) => ({ title, source, link: 'https://x.y/', ts: at(`${D}T08:00:00`) + m });
assert.deepEqual(mergeNews([], 'KCB', [h('KCB whip Shabana to remain on KPL table'), h('KCB break hearts, tighten grip', 'Mozzart Sport Kenya'), h('KCB completes acquisition of stake in payments firm Pesapal', 'A', 1), h('KCB Strengthens Digital Banking Business with Completion of PesaPal Acquisition', 'B', 2), h('KCB raises dividend after record profit', 'C', 3)], at(`${D}T11:00:00`)).map((x) => x.source), ['A', 'C']);
assert.ok(!mentions('EQTY', 'Aland Equity Group Applies to Quote Shares'));
assert.ok(!mentions('KQ', 'Kakuzi results')); assert.ok(mentions('IMH', 'I&M Group lifts payout'));
for (const s of Object.keys(NEWS_WORDS)) assert.match(newsUrl(s), /^https:\/\/news\.google\.com\/rss\/search\?q=/);

// ---- quiet hours, settings, email ----
assert.ok(isQuiet(at(`${D}T23:00:00`)) && isQuiet(at(`${D}T05:59:00`)) && !isQuiet(at(`${D}T06:00:00`)));
assert.deepEqual(run({ snap: auc(A), now: at(`${D}T23:00:00`) }), []);
assert.equal(cleanSettings({ price: { at: 'x' }, oil: { at: 999 } }).price.at, 8);
assert.equal(cleanSettings(null).oil.at, 3);
const m = emailFor([{ title: '<b>x</b>', body: 'y', url: 'javascript:alert(1)' }], 'https://example.org/');
assert.ok(!m.html.includes('<b>x') && !m.html.includes('javascript:'));
// ---- the build's headline collector ----
const { buildStockNews } = await import('../scripts/stock-news.mjs');
const now0 = at(`${D}T11:00:00`); let calls = 0;
const sn = await buildStockNews({ now: now0, pause: 0, getter: async () => { calls++; return rss; } });
assert.ok(calls <= 10); assert.deepEqual(Object.keys(sn.items), ['SCOM']);
assert.equal(await buildStockNews({ prev: sn, now: now0 + 10 * 60e3, getter: () => assert.fail('too soon') }), sn);
const bad = await buildStockNews({ prev: sn, now: now0 + 40 * 60e3, pause: 0, getter: async () => { throw new Error('HTTP 503'); } });
assert.equal(bad.fetchedAt, sn.fetchedAt); assert.equal(bad.items.SCOM.length, 1, 'kept when the search fails');
// TRFC is the TRIFIC dollar REIT; TransCentury trades as TCL
assert.ok(mentions('TRFC', 'TRIFIC REIT pays first distribution'));
assert.ok(!mentions('TRFC', 'TransCentury creditors meet'));
assert.ok(mentions('TCL', 'TransCentury creditors meet'));

// ---- trying again after a failed send ----
{
  const sentAt = `${D}T11:00:00+03:00`; const both = { push: true, email: true };
  const row = (o) => ({ kind: 'news', sent_at: sentAt, tries: 1, push_result: 'sent', email_result: 'sent', ...o });
  const due = (o, min, on = both) => retryDue(row(o), on, Date.parse(sentAt) + min * 60e3);
  assert.deepEqual(due({}, 6), { push: false, email: false }, 'delivered alerts are left alone');
  assert.deepEqual(due({ push_result: 'error 503' }, 5), { push: true, email: false }, 'only the failed part');
  assert.deepEqual(due({ push_result: null, email_result: null }, 5), { push: true, email: true }, 'a run that stopped half way');
  assert.deepEqual(due({ push_result: null, email_result: null }, 2), { push: false, email: false }, 'that run may still be going');
  assert.equal(due({ push_result: 'error 503' }, 5, { push: false, email: true }).push, false, 'channel switched off since');
  for (const r of ['expired', 'no device', 'off', 'unsupported']) assert.equal(due({ push_result: r }, 5).push, false, r);
  assert.equal(due({ email_result: 'unconfirmed' }, 5).email, false, 'probably sent, so not sent twice');
  assert.equal(due({ push_result: 'error 503', tries: 3 }, 15).push, false, 'waits longer each time');
  assert.equal(due({ push_result: 'error 503', tries: 3 }, 20).push, true);
  assert.equal(due({ push_result: 'error 503', tries: 7 }, 600).push, false, 'gives up in the end');
  assert.equal(due({ push_result: 'error 503' }, 19 * 60).push, true, 'news held overnight still goes out');
  assert.equal(due({ push_result: 'error 503', kind: 'price' }, 19 * 60).push, false, "yesterday's price move does not");
  assert.ok(isHeld({}, at(`${D}T23:00:00`)) && !isHeld({ quiet: false }, at(`${D}T23:00:00`)));
}
console.log('alert rules: all checks passed');
