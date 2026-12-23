/* Kenyan public holidays for the market clock: fixed dates, Easter, and Sundays moved to the next
   free day. Same rules as holidaysForYear_ in the sheet's script. Holidays set by the moon or by a
   gazette notice (Idd-ul-Fitr, elections) are not known here; on the day they come from the sheet. */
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
  /** Name of the public holiday on yyyy-mm-dd, or null. */
  (typeof window === 'undefined' ? globalThis : window).MPDays = { holiday: (k) => year(+k.slice(0, 4))[k] || null };
})();
