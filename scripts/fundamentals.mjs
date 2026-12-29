// P/E, price to book, dividend yield and market cap come from one closing update a day. When that update
// comes back empty (23 Dec 2026: every request failed and blanks were written to the sheet), the figures
// already on the site stay, with the day they belong to.
export const FIGURES = ['pe', 'pb', 'dy', 'mc'];
const num = (x) => typeof x === 'number' && Number.isFinite(x);

/**
 * fresh: {SYM: {pe, pb, dy, mc}} read from the sheet, asOf: its date, prev: the last published equities section.
 * A figure that is blank for every company is a failed update, so that whole column is kept from prev.
 * One company's blank next to others' values is an answer (a loss-maker has no P/E) and is left blank.
 */
export function keepLastGood(fresh, asOf, prev) {
  const rows = {}; const dates = {};
  for (const k of FIGURES) {
    const now = Object.entries(fresh || {}).filter(([, f]) => num(f?.[k])).map(([s, f]) => [s, f[k]]);
    const old = now.length ? [] : (prev?.rows || []).filter((r) => num(r[k])).map((r) => [r.s, r[k]]);
    const day = now.length ? asOf : prev?.fundamentalsDates?.[k] || prev?.fundamentalsAsOf;
    for (const [s, v] of [...now, ...old]) (rows[s] ??= {})[k] = v;
    if (now.length || old.length) dates[k] = day || null;
  }
  return { rows, dates, asOf: Object.values(dates).filter(Boolean).sort().pop() || null, kept: FIGURES.filter((k) => dates[k] && dates[k] !== asOf) };
}
