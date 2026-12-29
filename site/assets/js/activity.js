/* How much was traded on the NSE and what foreign investors did, under the index cards. Data:
   sections.market (the NSE's daily price list) and data/history/turnover.json (scripts/turnover.mjs).
   app.js calls draw() each time it rewrites the section; the file is read once. */
window.MPActivity = (() => {
  'use strict';
  const BASE = /^https:\/\//.test((window.MP_CONFIG || {}).dataBase || '') ? window.MP_CONFIG.dataBase.replace(/\/?$/, '/') : '';
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
  const nf = (x, d = 0) => x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  const month = (m) => `${MON[+m.slice(5) - 1]} ${m.slice(0, 4)}`; const day = (d) => `${+d.slice(8)} ${MON[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`;
  const kes = (m) => (Math.abs(m) >= 1000 ? `KES ${nf(m / 1000, 1)} bn` : `KES ${nf(m)} m`);
  let file = null, F = null, view = 'days';
  const load = (v) => { if (!file || file.v !== v) { file = { v, p: fetch(`${BASE}data/history/turnover.json?v=${v}`).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }) }; file.p.then((x) => { F = x; }, () => { file = null; }); } return file.p; };

  /** Bars from a zero line. rows = [[label, value, hover text]] */
  function bars(rows, { H = 210, colour = () => 'var(--c2)', label, tick }) {
    const W = 720, L = 52, R = 4, T = 12, B = 26; const v = rows.map((r) => r[1]); const hi = Math.max(0, ...v), lo = Math.min(0, ...v);
    const step = [1, 2, 5, 10, 20, 50, 100, 200, 250, 500, 1000, 2000, 2500, 5000, 10000, 20000].find((s) => (hi - lo) / s <= 5) || 50000; const top = Math.ceil(hi / step) * step, bot = Math.floor(lo / step) * step;
    const y = (x) => T + (top - x) / (top - bot || 1) * (H - T - B); const w = (W - L - R) / rows.length; const grid = []; for (let g = bot; g <= top; g += step) grid.push(g);
    const every = Math.ceil(rows.length / 6); const marks = rows.map((r, i) => i).filter((i) => i % every === Math.floor(every / 2));
    return `<svg class="chart ac-bars" viewBox="0 0 ${W} ${H}" role="img" aria-label="${label}">${grid.map((g) => `<line class="${g === 0 ? 'zero' : 'grid'}" x1="${L}" x2="${W - R}" y1="${y(g).toFixed(1)}" y2="${y(g).toFixed(1)}"/><text x="${L - 7}" y="${(y(g) + 3.500).toFixed(1)}" text-anchor="end">${tick(g)}</text>`).join('')}${rows.map((r, i) => `<g class="ac-bar"><rect class="hit" x="${(L + i * w).toFixed(2)}" y="${T}" width="${w.toFixed(2)}" height="${H - T - B}"/><rect x="${(L + i * w + w * 0.14).toFixed(2)}" y="${Math.min(y(0), y(r[1])).toFixed(1)}" width="${Math.max(1, w * 0.72).toFixed(2)}" height="${Math.max(0.6, Math.abs(y(r[1]) - y(0))).toFixed(1)}" fill="${colour(r)}"/><title>${r[2]}</title></g>`).join('')}${marks.map((i) => `<text x="${(L + (i + 0.5) * w).toFixed(1)}" y="${H - 8}" text-anchor="middle">${rows[i][0]}</text>`).join('')}</svg>`;
  }
  function cards(M, nasi) { // the list's total sometimes moves against the index (a share left out or added): no comparison then
    if (!M?.turnover) return '';
    const than = (a, b) => { if (!isNum(a) || !(b > 0)) return ''; const p = (a / b - 1) * 100; return Math.abs(p) < 0.05 ? 'Same as the day before' : `${nf(Math.abs(p), 1)}% ${p > 0 ? 'more' : 'less'} than the day before`; };
    const card = (n, v, note) => `<div class="card"><div class="c-top"><span class="c-name">${n}</span></div><div class="c-val">${v}</div><div class="c-foot">${note}</div></div>`;
    return `<p class="group-title">Trading on ${day(M.asOf)}</p><div class="cards ac-cards">${card('Turnover', kes(M.turnover / 1e6), than(M.turnover, M.turnoverPrev))}${card('Shares traded', `${nf(M.shares / 1e6, 1)} m`, than(M.shares, M.sharesPrev))}${card('Deals', nf(M.deals), than(M.deals, M.dealsPrev))}${card('Value of all shares', `KES ${nf(M.mcapBn)} bn`, (M.mcapBn - M.mcapBnPrev) * (nasi?.pct ?? 1) < 0 ? '' : than(M.mcapBn, M.mcapBnPrev))}</div>`;
  }
  function turnover() {
    const n = view === 'days' ? 66 : 36; const rows = view === 'days' ? F.d.slice(-n).map((d, i) => { const v = F.t[F.t.length - Math.min(n, F.t.length) + i]; return [`${+d.slice(8)} ${MON[+d.slice(5, 7) - 1]}`, v, `${day(d)}: ${kes(v)}`]; }) : F.m.slice(-n).map(([m, v, k]) => [month(m), v, `${month(m)}: ${kes(v)} a day over ${k} days`]);
    return `<div class="chart-card" data-turnover><h2>${view === 'days' ? 'Turnover each day, last three months' : 'Average turnover a day, by month'}</h2><div class="controls"><div class="seg" role="group" aria-label="Turnover by">${[['days', 'Daily'], ['months', 'Monthly']].map(([k, t]) => `<button type="button" data-ac="${k}" class="${k === view ? 'on' : ''}" aria-pressed="${k === view}">${t}</button>`).join('')}</div></div>${bars(rows, { label: 'Value of shares traded', tick: (g) => (g >= 1000 ? `${nf(g / 1000, g % 1000 ? 1 : 0)} bn` : g ? `${nf(g)} m` : '0') })}</div>`;
  }
  function foreign() {
    const f = F.foreign || []; if (f.length < 6) return ''; const last = f[f.length - 1], y = last[0].slice(0, 4), year = f.filter((x) => x[0].startsWith(y)); const sum = year.reduce((a, x) => a + x[1], 0);
    return `<div class="chart-card"><h2>Foreign investors, by month</h2><p class="ac-say">In ${month(last[0])} they ${last[1] < 0 ? 'sold' : 'bought'} ${kes(Math.abs(last[1]))} more than they ${last[1] < 0 ? 'bought' : 'sold'}. Since January ${y} the balance is ${kes(Math.abs(sum))} ${sum < 0 ? 'out of' : 'into'} the market.</p>
      <div class="hlegend"><span class="hleg"><i class="sq" style="background:var(--c2)"></i>Bought more than they sold</span><span class="hleg"><i class="sq" style="background:var(--c1)"></i>Sold more than they bought</span></div>
      ${bars(f.map(([m, v]) => [month(m), v, `${month(m)}: ${v < 0 ? 'sold' : 'bought'} ${kes(Math.abs(v))} net`]), { colour: (r) => (r[1] < 0 ? 'var(--c1)' : 'var(--c2)'), label: 'Net purchases by foreign investors, by month', tick: (g) => (g ? `${nf(g / 1000, g % 1000 ? 1 : 0)} bn` : '0') })}
      <h3 class="ac-h3">Their share of all trading</h3>${bars(f.map(([m, , s]) => [month(m), s, `${month(m)}: ${nf(s, 1)}% of turnover`]), { H: 150, colour: () => 'var(--c-rest)', label: 'Foreign share of turnover, by month', tick: (g) => `${g}%` })}${f.some((x) => x[0] === '2026-06') ? '<p class="muted small">June 2026 is low because one block trade in Safaricom made up most of that month’s turnover (Capital Markets Authority).</p>' : ''}</div>`;
  }
  function draw(el, d) {
    if (!el) return; const v = d.historyIndex?.last || '';
    const paint = () => { el.innerHTML = cards(d.sections.market, (d.sections.indices?.rows || []).find((r) => r.name === 'NASI')) + (F ? turnover() + foreign() : ''); el.classList.toggle('waiting', !F); };
    paint(); if (!F || file?.v !== v) load(v).then(() => el.isConnected && paint(), () => el.classList.remove('waiting'));
    el.onclick = (e) => { const b = e.target.closest('[data-ac]'); if (!b) return; view = b.dataset.ac; el.querySelector('[data-turnover]').outerHTML = turnover(); el.querySelector(`[data-ac="${view}"]`).focus({ preventScroll: true }); };
  }
  return { draw };
})();
