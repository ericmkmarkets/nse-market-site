/* Secondary-market bond trading (Fixed income section): what each Treasury bond changed hands at over
   the last trading days CBK has published. Data: sections.fixedIncome.trades (scripts/bond-trades.mjs).
   curve() gives app.js the points for the yield curve, table() the list under it. */
(() => {
  'use strict';
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const MIN_CURVE_M = 10; // KES m traded before a bond counts as a point on the curve
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const day = (s, year = true) => { const [y, m, d] = String(s).split('-').map(Number); return `${d} ${MON[m - 1]}${year ? ` ${y}` : ''}`; };
  const nf = (x, d) => x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  const span = (T) => (T.from === T.to ? day(T.to) : `${T.from.slice(0, 7) === T.to.slice(0, 7) ? +T.from.slice(8) : day(T.from, T.from.slice(0, 4) !== T.to.slice(0, 4))} to ${day(T.to)}`);

  const curve = (T) => (T?.rows || []).filter((r) => r.valueM >= MIN_CURVE_M).map((r) => ({ years: r.years, ytm: r.ytm, date: r.last, issue: r.issue, note: `KES ${nf(r.valueM, 0)} m traded` }));

  function table(T, updated = '') {
    if (!T?.rows?.length) return '';
    return `<div class="chart-card"><h4>Treasury bond trading, ${span(T)}</h4>${updated}<div class="table-wrap"><table class="data au-table"><thead><tr><th class="l">Bond</th><th>Years left</th><th>Avg yield</th><th class="hide-sm">Lowest</th><th class="hide-sm">Highest</th><th class="hide-sm">Price per 100</th><th data-tx-default="desc">KES m</th><th class="hide-sm">Trades</th><th class="hide-sm">Last traded</th></tr></thead><tbody>${[...T.rows].sort((a, b) => b.valueM - a.valueM).map((r) => `<tr data-ov="${esc(`trade:${r.issue}`)}" tabindex="0"><td class="l sym">${esc(r.issue)}</td><td>${nf(r.years, 1)}</td><td>${nf(r.ytm, 2)}%</td><td class="hide-sm">${nf(r.low, 2)}%</td><td class="hide-sm">${nf(r.high, 2)}%</td><td class="hide-sm">${nf(r.price, 2)}</td><td>${nf(r.valueM, 1)}</td><td class="hide-sm">${r.trades}</td><td class="hide-sm" data-sort="${esc(r.last)}">${day(r.last)}</td></tr>`).join('')}</tbody></table></div></div>`;
  }

  window.MPTrades = { curve, table, span };
})();
