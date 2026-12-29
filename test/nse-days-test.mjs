// Kenyan public holidays used by the market clock (same rules as the sheet's holidaysForYear_).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
const window = {};
vm.runInNewContext(readFileSync(new URL('../site/assets/js/nse-days.js', import.meta.url), 'utf8'), { window });
const { holiday } = window.MPDays;
for (const [key, want] of Object.entries({
  '2026-12-24': null, '2026-12-25': 'Christmas Day', '2026-12-28': null, '2027-01-01': "New Year's Day", '2027-01-04': null,
  '2026-04-03': 'Good Friday', '2026-04-06': 'Easter Monday', '2027-03-26': 'Good Friday', '2027-03-29': 'Easter Monday',
  '2027-10-11': 'Mazingira Day', '2027-12-13': 'Jamhuri Day', // Sundays move to the Monday
  '2027-12-27': 'Boxing Day', '2022-12-26': 'Boxing Day', '2022-12-27': 'Christmas Day', // Sunday Christmas skips Boxing Day
})) assert.equal(holiday(key), want, key);
// the close moves to 16:00 on 4 January 2027
const { close, expected, yearStart, lastDue, priceState } = window.MPDays; const T = (s) => Date.parse(`${s}+03:00`);
const same = (a, b, m) => assert.equal(JSON.stringify(a), JSON.stringify(b), m);
same(close('2026-12-31'), [15, 0]); same(close('2027-01-01'), [15, 0]); same(close('2027-01-04'), [16, 0]); same(close('2028-06-01'), [16, 0]);
// days that depend on the moon or on a notice are only expected: they do not close the market here
assert.match(expected('2027-03-10'), /Idd-ul-Fitr/); assert.match(expected('2027-03-09'), /Idd-ul-Fitr/); // the calendars differ by a day assert.match(expected('2027-05-17'), /Idd-ul-Adha/); assert.match(expected('2027-08-10'), /lection/);
assert.equal(expected('2027-03-11'), null); assert.equal(holiday('2027-03-10'), null);
// year to date: from the last day of the old year, blank until the new year has a price
assert.equal(yearStart('2026-12-31', '2026-12-31'), '2025-12-31'); assert.equal(yearStart('2026-12-31', '2027-01-02'), null); assert.equal(yearStart('2027-01-04', '2027-01-04'), '2026-12-31');
// the newest price that should be there by now
same(lastDue(T('2026-12-30T09:35:00')), T('2026-12-29T15:00:00'), 'the first minutes of a session'); same(lastDue(T('2026-12-30T11:00:00')), T('2026-12-30T11:00:00'));
same(lastDue(T('2026-12-30T19:00:00')), T('2026-12-30T15:00:00')); same(lastDue(T('2027-01-03T12:00:00')), T('2026-12-31T15:00:00'), 'Sunday after New Year');
same(lastDue(T('2027-01-05T08:00:00')), T('2027-01-04T16:00:00')); same(lastDue(T('2026-12-30T12:00:00'), true), T('2026-12-29T15:00:00'), 'closed by a notice today');
same(lastDue(T('2027-03-11T08:00:00')), T('2027-03-08T16:00:00'), 'an expected holiday is not held against the prices'); same(lastDue(T('2027-03-10T12:00:00')), T('2027-03-08T16:00:00'));
// prices that stopped are called old, whatever else on the page is new
const st = (at, now, shut) => priceState(at && T(at), T(now), shut).old;
assert.equal(st('2026-12-28T09:54:00', '2026-12-28T10:10:00'), false); assert.equal(st('2026-12-28T09:54:00', '2026-12-28T10:20:00'), true, 'the login lock of 28 December');
assert.equal(st('2026-12-28T09:54:00', '2026-12-28T20:00:00'), true); assert.equal(st('2026-12-24T15:00:00', '2026-12-28T08:00:00'), false, 'Christmas and a weekend');
assert.equal(st('2026-12-29T15:00:00', '2026-12-29T20:00:00'), false, 'the official close'); assert.equal(st('2026-12-29T14:50:00', '2026-12-29T15:05:00'), false);
assert.equal(st('2027-01-04T15:19:00', '2027-01-04T15:50:00'), true, 'open until 16:00'); assert.equal(st(null, '2027-01-04T15:50:00'), true);
assert.equal(st('2026-12-29T15:00:00', '2026-12-30T12:00:00', true), false);
console.log('nse days: all checks passed');
