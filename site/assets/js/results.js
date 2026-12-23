/* Five years of results for a listed company: revenue, profit, earnings per share and return on equity, in
   the stock popup (three years) and on its full page (five years, with charts and links to the reports).
   Data: assets/data/financials.json, typed in from the published results and checked by test/results-test.mjs.
   overview.js waits for ready() before it draws a stock, so nothing on the page moves afterwards. */
(function (root) {
  'use strict';
  const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
  const MON = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const NAMES = { UGX: 'UGX', RWF: 'RWF' };
  let D = null, wait = null;

  /** Profit over the average of opening and closing equity, in %. None when either is missing or not above zero. */
  function roe(profit, open, close) { return isNum(profit) && isNum(open) && isNum(close) && open > 0 && close > 0 ? (profit / ((open + close) / 2)) * 100 : null; }

  /** Rows of a company as { y, rev, profit, eps, equity, roe }, oldest first, at most n years. */
  function years(c, n = 5) {
    const rows = c.rows.map(([y, rev, profit, eps, equity, opening], i) => {
      const b = c.rows[i - 1]; const open = isNum(opening) ? opening : b && b[0] === y - 1 ? b[4] : null;
      return { y, rev, profit, eps, equity, roe: c.noRoe?.includes(y) ? null : roe(profit, open, equity) };
    });
    return rows.slice(-n);
  }
  /** One scale for all money rows of a company: billions, millions or thousands, whichever keeps the figures short. */
  function scale(c, rows) {
    const top = Math.max(...rows.flatMap((r) => [r.rev, r.profit, r.equity]).filter(isNum).map(Math.abs)) * c.unit;
    const [div, word] = top >= 1e10 ? [1e9, 'billion'] : top >= 1e6 ? [1e6, 'million'] : [1e3, 'thousand'];
    return { k: c.unit / div, word, cur: NAMES[c.cur] || 'KES' };
  }
  const fmt = (x, d) => (isNum(x) ? x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }).replace('-', '\u2212') : '–');
  /** enough decimals to tell small figures apart: 0.04 billion must not become 0.0 */
  const digits = (xs) => { const v = xs.filter(isNum).map(Math.abs).filter(Boolean); const lo = Math.min(...v), hi = Math.max(...v); return hi >= 1000 ? 0 : lo < 0.1 ? 2 : 1; };
  const labels = { profit: 'Profit after tax', eps: 'Earnings per share', roe: 'Return on equity', equity: 'Shareholders’ equity' };

  function measures(c, rows) {
    const S = scale(c, rows); const out = [];
    const money = (key, label) => { const xs = rows.map((r) => (isNum(r[key]) ? r[key] * S.k : null)); if (xs.some(isNum)) out.push({ key, label, unit: `${S.cur} ${S.word}`, xs, d: digits(xs) }); };
    money('rev', c.label); money('profit', labels.profit);
    if (rows.some((r) => isNum(r.eps))) out.push({ key: 'eps', label: labels.eps, unit: S.cur, xs: rows.map((r) => r.eps), d: Math.max(...rows.map((r) => Math.abs(r.eps || 0))) >= 100 ? 1 : 2 });
    if (rows.some((r) => isNum(r.roe))) out.push({ key: 'roe', label: labels.roe, unit: '%', xs: rows.map((r) => r.roe), d: 1 });
    money('equity', labels.equity);
    return { S, out };
  }

  // ---------- drawing ----------
  /** Small bar chart, one bar a year, the figure on each bar and the zero line where it belongs. */
  function bars(m, rows) {
    const W = 200, H = 140, top = 18, foot = 20, w = W / rows.length; const xs = m.xs; const hi = Math.max(0, ...xs.filter(isNum)), lo = Math.min(0, ...xs.filter(isNum));
    const low = lo < 0 ? 16 : 0; const span = hi - lo || 1; const Y = (v) => top + ((hi - v) / span) * (H - top - foot - low); const zero = Y(0); const text = (v) => fmt(v, m.d);
    const one = xs.map((v, i) => {
      const x = i * w + w * 0.18, bw = w * 0.64, mid = i * w + w / 2; const year = `<text x="${mid.toFixed(1)}" y="${H - 5}" text-anchor="middle">${rows[i].y}</text>`;
      if (!isNum(v)) return `<text x="${mid.toFixed(1)}" y="${(zero - 5).toFixed(1)}" text-anchor="middle">–</text>${year}`;
      const y = Math.min(Y(v), zero), h = Math.max(1, Math.abs(Y(v) - zero));
      return `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="1.500" class="${i === xs.length - 1 ? 'now' : ''}"/><text class="v" x="${mid.toFixed(1)}" y="${(v < 0 ? y + h + 12 : y - 5).toFixed(1)}" text-anchor="middle">${text(v)}</text>${year}`;
    }).join('');
    return `<figure class="fin-fig"><figcaption>${m.label} <span>${m.unit}</span></figcaption><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${m.label}, ${m.unit}: ${rows.map((r, i) => `${r.y} ${isNum(xs[i]) ? text(xs[i]) : 'not given'}`).join(', ')}">${one}<line x1="0" x2="${W}" y1="${zero.toFixed(1)}" y2="${zero.toFixed(1)}"/></svg></figure>`;
  }
  const yearHead = (c, y) => (c.month === 12 ? `${y}` : `${y} <small>${MON[c.month - 1].slice(0, 3)}</small>`);
  function table(c, rows, list, reports) {
    return `<div class="table-wrap"><table class="data no-tx fin-table"><thead><tr><th class="l nosort" scope="col"><span class="sr">Figure</span></th>${rows.map((r) => `<th class="nosort" scope="col">${yearHead(c, r.y)}</th>`).join('')}</tr></thead><tbody>${list.map((m) => `<tr><th class="l" scope="row">${m.label} <small>${m.unit}</small></th>${m.xs.map((v) => `<td>${fmt(v, m.d)}${m.unit === '%' && isNum(v) ? '%' : ''}</td>`).join('')}</tr>`).join('')}${reports ? `<tr class="fin-docs"><th class="l" scope="row">Report</th>${rows.map((r) => `<td data-fin-doc="${r.y}">–</td>`).join('')}</tr>` : ''}</tbody></table></div>`;
  }
  const of = (sym) => (D?.companies[sym] ? { c: D.companies[sym], sym } : null);

  /** the popup: the last three years, without charts */
  function small(sym) {
    const x = of(sym); if (!x) return ''; const rows = years(x.c, 3); const { out } = measures(x.c, rows);
    return `<h3>Yearly results</h3>${table(x.c, rows, out.filter((m) => m.key !== 'equity'), false)}`;
  }
  /** the full page: five years, four charts, equity and the reports */
  function full(sym) {
    const x = of(sym); if (!x) return ''; const { c } = x; const rows = years(c); const { out } = measures(c, rows);
    const last = rows[rows.length - 1].y; const old = last < new Date().getFullYear() - 1 ? ` No later full-year results are in the exchange’s files.` : '';
    const note = [c.month === 12 ? '' : `The financial year ends in ${MON[c.month - 1]}.`, c.note || '', old.trim()].filter(Boolean).join(' ');
    return `<section class="fin" data-fin="${sym}"><h3>Yearly results</h3><div class="fin-figs" data-xp-off>${out.filter((m) => m.key !== 'equity').map((m) => bars(m, rows)).join('')}</div>${table(c, rows, out, true)}${note ? `<p class="ov-note">${note}</p>` : ''}</section>`;
  }
  /** puts the links to the reports into the table once the list of documents is there */
  async function links(el) {
    const s = el?.querySelector('.fin'); if (!s) return; const x = of(s.dataset.fin); let docs = [];
    try { docs = await root.MPCompany.reports(x.sym); } catch { /* the figures stand without the links */ }
    s.querySelectorAll('[data-fin-doc]').forEach((td) => {
      const y = +td.dataset.finDoc; const own = x.c.links?.[y]; const d = own ? null : pick(docs, y, x.c); const href = own || d?.href; const of = d && d.y > y ? `${d.y}, which also gives ${y}` : y;
      if (href) td.innerHTML = `<a href="${href.replace(/"/g, '%22')}" target="_blank" rel="noopener" aria-label="Report for ${of}, opens in a new tab">Open</a>`;
    });
  }
  /** The report a year's figures can be read in: the full-year announcement (not a half-year one filed under the
      same name), else the annual report, else the next year's announcement, which repeats the year beside its own. */
  function pick(docs, y, c) {
    const right = (d) => !d.end || [c.month, c.otherMonth].includes(+d.end.slice(5, 7)); const at = (k, year) => docs.find((d) => d.k === k && d.y === year && right(d));
    return at('fy', y) || at('ar', y) || at('fy', y + 1) || at('ar', y + 1) || null;
  }
  function ready() {
    if (D) return Promise.resolve(); wait ||= fetch('assets/data/financials.json').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((j) => { D = j; }).catch((e) => { wait = null; console.warn('results', e); });
    return wait;
  }
  const api = { ready, small, full, links, roe, years, pick, measures, set: (d) => { D = d; } };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.MPResults = api;
})(typeof window === 'undefined' ? globalThis : window);
