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
console.log('nse days: all checks passed');
