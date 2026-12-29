/* Kenyan public holidays for the market clock: fixed dates, Easter, and Sundays moved to the next
   free day. Same rules as holidaysForYear_ in the sheet's script. Holidays set by the moon or by a
   gazette notice (Idd-ul-Fitr, elections) are only expected here; on the day they come from the sheet.
   Also the closing time, the start of the year for "this year", and whether the prices are old. */
(() => {
  'use strict';
  const DAY = 86400e3; const key = (t) => new Date(t).toISOString().slice(0, 10);
  const FIXED = [[1, 1, "New Year's Day"], [5, 1, 'Labour Day'], [6, 1, 'Madaraka Day'], [10, 10, 'Mazingira Day'], [10, 20, 'Mashujaa Day'], [12, 12, 'Jamhuri Day'], [12, 25, 'Christmas Day'], [12, 26, 'Boxing Day']];
  function easter(y) { // Meeus/Jones/Butcher
    const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4;
    const g = Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
    const l = (32 + 2 * e + 2 * Math.floor(c / 4) - h - (c % 4)) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
    return Date.UTC(y, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1);
  }
  const years = {};
  function year(y) {
    if (years[y]) return years[y];
    const map = {}; FIXED.forEach(([m, d, name]) => { map[key(Date.UTC(y, m - 1, d))] = name; });
    const E = easter(y); map[key(E - 2 * DAY)] = 'Good Friday'; map[key(E + DAY)] = 'Easter Monday';
    for (const [k, name] of Object.entries(map)) {
      let t = Date.parse(k); if (new Date(t).getUTCDay() !== 0) continue;
      do t += DAY; while (map[key(t)]);
      map[key(t)] = name;
    }
    return (years[y] = map);
  }
  const holiday = (k) => year(+k.slice(0, 4))[k] || null;
  /* Dates that are not final until they are gazetted. The clock does not close the market for them; they only stop
     a quiet day from being reported as a fault. Add the next year's when they are known (upkeep: every December). */
  const EXPECTED = { '2027-03-09': 'Idd-ul-Fitr', '2027-03-10': 'Idd-ul-Fitr', '2027-05-17': 'Idd-ul-Adha', '2027-08-10': 'General election' };
  const expected = (k) => EXPECTED[k] || null;
  /** Closing time [hour, minute] in Nairobi: 16:00 from Monday 4 January 2027. */
  const close = (k) => (k >= '2027-01-04' ? [16, 0] : [15, 0]);
  const EAT = 3 * 3600e3, MIN = 60e3, SLOW = 20 * MIN; const today = () => key(Date.now() + EAT);
  const at = (k, [h, m]) => Date.parse(k) - EAT + (h * 60 + m) * MIN;
  const trades = (k) => new Date(k).getUTCDay() % 6 !== 0 && !holiday(k) && !expected(k);
  /** Last day of the year before `end` (a day with a price), or null while the new year has no price yet. */
  const yearStart = (end, now = API.today()) => (end.slice(0, 4) < now.slice(0, 4) ? null : `${+end.slice(0, 4) - 1}-12-31`);
  /** The time the newest NSE price should have by `now`. `shut`: the sheet says that today is a holiday. */
  function lastDue(now, shut = false) {
    const k = key(now + EAT);
    if (!shut && trades(k) && now >= at(k, [9, 30]) + SLOW) return Math.min(now, at(k, close(k)));
    let t = Date.parse(k); do t -= DAY; while (!trades(key(t))); return at(key(t), close(key(t)));
  }
  /** Prices are old when they are more than 20 minutes behind the time they should have. */
  const priceState = (time, now, shut = false) => { const due = lastDue(now, shut); return { due, old: !(+time > 0) || due - time > SLOW }; };
  const API = { /** Name of the public holiday on yyyy-mm-dd, or null. */ holiday, expected, close, today, yearStart, lastDue, priceState };
  (typeof window === 'undefined' ? globalThis : window).MPDays = API;
})();
