// Watchdog rules: when is a part of the site counted as stopped?
import assert from 'node:assert/strict';
import '../site/assets/js/nse-days.js';
import { BACK, health, isTradingDay } from '../supabase/functions/watchdog/health.js';

const holiday = globalThis.MPDays.holiday;
const T = (s) => Date.parse(`${s}+03:00`); const iso = (s) => new Date(T(s)).toISOString();
const D = '2026-12-23';
/** Everything healthy at the given time; override what should be wrong. */
const look = (time, { day = D, built = time, prices = time, ran = time, status = {}, ...rest } = {}) => health({
  now: T(`${day}T${time}:00`), holiday, lastRun: iso(`${day}T${ran}:00`), backup: { at: iso(`${day}T01:00:00`) },
  snap: { generatedAt: iso(`${day}T${built}:00`), status: { sheetTime: `${day} ${built}:00 EAT`, dayStatus: 'MARKET OPEN', reason: 'Trading day', ...status }, sections: { equities: { asOf: `${day} ${prices}:00 EAT` } } },
  ...rest,
});
const ids = (r) => r.problems.map((p) => p.id);

let r = look('11:00'); assert.deepEqual(r.part, { timer: true, prices: true, alerts: true, report: null, backup: true });
// prices
r = look('11:00', { prices: '10:20' }); assert.deepEqual(ids(r), ['prices']); assert.match(r.problems[0].body, /10:20/);
r = look('12:00', { built: '11:35', prices: '11:30' }); assert.deepEqual(ids(r), [], 'a slow build is not a price fault');
assert.equal(look('09:40', { prices: '09:01' }).part.prices, null, 'too early to judge');
assert.equal(look('19:00', { prices: '15:01', lastDailyAt: iso(`${D}T16:05:00`) }).part.prices, true, 'the last price of the day is enough after the close');
assert.deepEqual(ids(look('17:00', { prices: '14:00' })), ['prices'], 'a stop before the close still shows after it');
{ // official closes replace a stopped feed's prices on the site; the feed is still reported as stopped
  const snap = { generatedAt: iso(`${D}T16:00:00`), status: { sheetTime: `${D} 16:00:00 EAT`, dayStatus: 'MARKET OPEN', reason: 'Trading day' }, sections: { equities: { asOf: `${D} 15:00:00 EAT`, feedAsOf: `${D} 09:54:44 EAT` } } };
  const at4 = (e) => health({ now: Date.parse(`${D}T16:05:00+03:00`), snap: { ...snap, sections: { equities: e } }, holiday: () => null, lastRun: iso(`${D}T16:04:00`) }).part.prices;
  assert.equal(at4(snap.sections.equities), false); assert.equal(at4({ asOf: `${D} 15:00:00 EAT` }), true);
}
assert.deepEqual(ids(look('16:30', { day: '2027-01-05', prices: '15:20' })), ['prices'], 'the close is 16:00 from 4 January 2027');
r = look('11:00'); r = health({ now: T(`${D}T11:00:00`), holiday, lastRun: iso(`${D}T11:00:00`), backup: { at: iso(`${D}T01:00:00`) }, snap: { generatedAt: iso(`${D}T11:00:00`), sections: {} } });
assert.deepEqual(ids(r), ['prices'], 'no price time at all'); assert.match(r.problems[0].body, /unknown time/);
// timer, and one fault is reported once
r = look('11:00', { built: '10:10', prices: '10:09' }); assert.deepEqual(ids(r), ['timer']); assert.equal(r.part.prices, null);
r = health({ now: T(`${D}T11:00:00`), holiday, snap: null, lastRun: iso(`${D}T08:00:00`), backup: { at: iso(`${D}T01:00:00`) } }); assert.deepEqual(ids(r), ['timer']); assert.equal(r.part.alerts, null);
// alerts
assert.deepEqual(ids(look('11:00', { ran: '10:30' })), ['alerts']); assert.deepEqual(ids(look('11:00', { ran: '10:45' })), []);
// daily report
const eve = (o) => look('18:50', { prices: '15:00', ...o });
assert.equal(look('18:00', { prices: '15:00' }).part.report, null, 'the 17:30 retry may still be running');
assert.deepEqual(ids(eve({})), ['report'], 'never ran');
assert.deepEqual(ids(eve({ lastDailyAt: iso('2026-12-22T16:05:00') })), ['report'], 'yesterday does not count');
assert.equal(eve({ lastDailyAt: iso(`${D}T16:05:00`) }).part.report, true, 'no subscribers is fine');
r = eve({ lastDailyAt: iso(`${D}T16:05:00`), daily: [{ status: 'sent' }, { status: 'failed' }] }); assert.match(r.problems[0].body, /^1 of 2/);
// weekly backup
assert.deepEqual(ids(look('11:00', { backup: { at: iso('2026-12-15T06:20:00') } })), [], 'one missed week day is tried again first');
r = look('11:00', { backup: { at: iso('2026-12-14T06:20:00'), error: 'Google Drive did not answer' } }); assert.deepEqual(ids(r), ['backup']); assert.match(r.problems[0].body, /14\/12\/2026.*Google Drive/);
assert.deepEqual(ids(look('11:00', { backup: null })), ['backup'], 'never made');
// days and hours when nothing is judged
const quiet = { timer: null, prices: null, alerts: null, report: null, backup: null };
for (const [time, day] of [['11:00', '2026-12-25'], ['11:00', '2026-12-26'], ['06:30', D], ['21:30', D]]) assert.deepEqual(look(time, { day, built: '01:00', prices: '01:00', ran: '01:00' }), { part: quiet, problems: [] }, `${day} ${time}`);
assert.equal(isTradingDay(T(`${D}T11:00:00`), holiday, { sheetTime: `${D} 11:00:00 EAT`, dayStatus: 'MARKET CLOSED', reason: 'Idd-ul-Fitr day' }), false, 'a holiday set in the sheet');
assert.equal(isTradingDay(T(`${D}T11:00:00`), holiday, { sheetTime: '2026-12-22 11:00:00 EAT', dayStatus: 'MARKET CLOSED', reason: 'Public holiday' }), true, "yesterday's holiday says nothing about today");
assert.equal(isTradingDay(T(`${D}T02:00:00`), holiday, { sheetTime: `${D} 02:00:00 EAT`, dayStatus: 'MARKET CLOSED NOW (TRADING DAY)', reason: 'Trading day' }), true);
// a date that is only expected to be a holiday (Idd): no fault while no price of that day has come, the usual rules once one has
{ const X = { day: '2027-03-10', expected: globalThis.MPDays.expected };
  const none = (time) => health({ now: T(`${X.day}T${time}:00`), holiday, expected: X.expected, lastRun: iso(`${X.day}T${time}:00`), backup: { at: iso(`${X.day}T01:00:00`) }, snap: { generatedAt: iso(`${X.day}T${time}:00`), sections: { equities: { asOf: '2027-03-09 16:00:00 EAT' } } } });
  assert.deepEqual(none('11:00').problems, []); assert.equal(none('11:00').part.prices, null); assert.deepEqual(none('20:00').problems, []);
  assert.deepEqual(ids(look('12:00', { ...X, prices: '10:00' })), ['prices']); }
// from 4 January the report run is an hour later too
{ const J = { day: '2027-01-05', prices: '16:00' }; assert.equal(look('18:50', J).part.report, null); assert.deepEqual(ids(look('19:50', J)), ['report']); }
for (const id of Object.keys(quiet)) assert.ok(BACK[id]);
console.log('watchdog: all checks passed');
