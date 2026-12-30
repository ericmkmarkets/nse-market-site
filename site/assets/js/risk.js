/* Risk and return, the share screener with its comparison, and the Performance view of the stock table.
   The arithmetic is in metrics.js. app.js calls risk() and screener() on every refresh; they draw once the
   section is open, and again when prices change. Choices made on the page are kept. */
window.MPRisk = (() => {
  'use strict';
  const BASE = /^https:\/\//.test((window.MP_CONFIG || {}).dataBase || '') ? window.MP_CONFIG.dataBase.replace(/\/?$/, '/') : '';
  const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
  const nf = (x, d = 1) => x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  const pc = (x, d = 1) => (isNum(x) ? `${nf(x, d)}%` : '—'); const signed = (x, d = 1) => { if (!isNum(x)) return '—'; const v = +x.toFixed(d) || 0; return `${v > 0 ? '+' : ''}${nf(v, d)}%`; };
  const n2 = (x) => (isNum(x) ? nf(x, 2) : '—'); const sort = (x) => ` data-sort="${isNum(x) ? x : ''}"`;
  const tone = (x) => (!isNum(x) || Math.abs(x) < 0.005 ? '' : x > 0 ? 'up' : 'down');
  let T = null; // helpers from app.js
  const USD_SHARES = { TRFC: 'USD', ALP: 'USD' }; // priced in dollars on the NSE

  // ---------- data ----------
  const files = new Map();
  function get(path, v) {
    const k = `${path}?v=${v}`; if (files.has(k)) return files.get(k);
    const p = fetch(`${BASE}data/${k}`).then((r) => { if (!r.ok) throw new Error(`${path} ${r.status}`); return r.json(); });
    files.set(k, p); p.catch(() => files.delete(k)); return p;
  }
  let made = null; // { key, H }
  async function metrics(d) {
    const eq = d.sections.equities, v = d.historyIndex?.last || '', key = `${v}|${eq.asOf}`; if (made?.key === key) return made.H;
    const [levels, index, bill, actions] = await Promise.all([get('history/levels.json', v), get('assets/index_NASI.json', v), get('assets/cbk_tbill91.json', v), get('company-actions.json', v)]);
    const days = new Set(index.d), end = index.d[index.d.length - 1];
    const open = (x) => (x <= end ? days.has(x) : ![0, 6].includes(new Date(`${x}T00:00:00Z`).getUTCDay()) && !window.MPDays?.holiday(x));
    const firstDayWithout = (books) => { let x = window.PFCore.lastCumDay(books, open); do x = window.PFCore.addDay(x, 1); while (!open(x)); return x; };
    const fx = {}; for (const q of d.sections.macro?.cbkFx?.rows || []) fx[q.code] = ['UGX', 'TZS', 'RWF', 'BIF'].includes(q.code) ? 1 / q.rate : q.rate;
    const H = window.MPMetrics.build({ levels, index, bill, divs: window.MPMetrics.dividends(actions.rows, { firstDayWithout, fx, own: USD_SHARES }), now: { day: String(eq.asOf || '').slice(0, 10), rows: eq.rows } });
    made = { key, H }; return H;
  }
  /** Draws a section when it is on screen, keeps quiet while nothing has changed. */
  const drawn = new Map();
  function section(el, d, tools, draw) {
    T = tools; const box = el.closest('.sec'); el._d = d;
    const go = async () => {
      const D = el._d; if (!D.sections.equities?.rows?.length) return;
      let H; try { H = await metrics(D); } catch (e) { console.error(e); if (!drawn.has(el)) window.MPRetry(el, 'The price history could not be loaded. Check the connection.', go); return; }
      if (drawn.get(el) === made?.key) return; drawn.set(el, made?.key); draw(el, D, H);
    };
    if (box?.classList.contains('open')) return go();
    if (el.dataset.wait) return; el.dataset.wait = '1';
    new MutationObserver((_, o) => { if (box.classList.contains('open')) { o.disconnect(); delete el.dataset.wait; go(); } }).observe(box, { attributes: true, attributeFilter: ['class'] });
  }
  const few = (r, k) => (r?.thin ? '<span class="muted small" title="The price moved in fewer than one week in four, too seldom to measure this">Too few trades</span>' : n2(r?.[k]));
  const who = (s) => `<span class="symcell" title="${T.esc(T.coName(s))}">${T.logo(s, 22)}${T.esc(s)}</span>`;
  const seg = (name, now, opts, label) => `<div class="seg" role="group" aria-label="${label}">${opts.map(([k, t]) => `<button type="button" data-${name}="${k}" class="${String(k) === String(now) ? 'on' : ''}" aria-pressed="${String(k) === String(now)}">${t}</button>`).join('')}</div>`;
  const YEARS = [[1, '1 year'], [3, '3 years'], [5, '5 years']];
  const options = (list, now) => list.map(([k, t]) => `<option value="${T.esc(k)}"${k === now ? ' selected' : ''}>${T.esc(t)}</option>`).join('');
  const sectorsOf = (eq) => [['', 'All sectors'], ...[...new Set(eq.rows.map((r) => r.sec))].sort().map((x) => [x, x])];

  // ---------- risk and return ----------
  const R = { years: 1, sec: '' };
  /** Volatility across, return up. Both scales tighten towards the far end (square root, and growth in
      logarithms, where doubling and halving are equal steps), so a few wild shares do not flatten the rest. */
  function scatter(pts, base, W) {
    const Ht = W < 560 ? 380 : 440, L = 46, Rt = 16, Tp = 14, B = 42; const xs0 = pts.map((p) => p.vol).concat(base.vol), g = (v) => Math.log(1 + Math.max(v, -99) / 100), ys0 = pts.map((p) => g(p.ret)).concat(g(base.ret), 0);
    const xmin = Math.min(...xs0) * 0.92, xmax = Math.max(...xs0) * 1.06, lo0 = Math.min(...ys0), hi0 = Math.max(...ys0), pad = (hi0 - lo0) * 0.06, lo = lo0 - pad, hi = hi0 + pad;
    const q = Math.sqrt; const x = (v) => L + (q(v) - q(xmin)) / (q(xmax) - q(xmin)) * (W - L - Rt); const y = (v) => Tp + (hi - g(v)) / (hi - lo) * (Ht - Tp - B);
    const gy = [0, 100, -50, 50, 25, -25, 200, 400, -75, 10, -10, 800].filter((v) => g(v) >= lo && g(v) <= hi).filter((v, i, a) => a.slice(0, i).every((w) => Math.abs(y(v) - y(w)) > 30));
    const gx = [10, 15, 20, 30, 40, 60, 80, 120, 160, 240].filter((v) => v >= xmin && v <= xmax).filter((v, i, a) => !i || x(v) - x(a[i - 1]) > 34);
    const boxes = []; const free = (b) => b[0] > L && b[2] < W - 4 && b[1] > 2 && b[3] < Ht - B && !boxes.some((c) => b[0] < c[2] && b[2] > c[0] && b[1] < c[3] && b[3] > c[1]);
    const all = pts.map((p) => ({ ...p, cx: x(p.vol), cy: y(p.ret) })); all.forEach((p) => boxes.push([p.cx - 5, p.cy - 5, p.cx + 5, p.cy + 5]));
    const nx = x(base.vol), ny = y(base.ret); const label = (p, t, bold) => { const w = t.length * 7.4 + 4; for (const [dx, dy] of [[8, 4], [-w - 6, 4], [-w / 2, -9], [-w / 2, 17]]) { const b = [p.cx + dx, p.cy + dy - 11, p.cx + dx + w, p.cy + dy + 3]; if (free(b)) { boxes.push(b); return `<text class="${bold ? 'rk-nasi' : 'rk-name'}" x="${(p.cx + dx).toFixed(1)}" y="${(p.cy + dy).toFixed(1)}">${T.esc(t)}</text>`; } } return ''; };
    boxes.push([nx - 7, ny - 7, nx + 7, ny + 7]); const names = label({ cx: nx, cy: ny }, 'NASI', true) + [...all].sort((a, b) => (b.mc || 0) - (a.mc || 0)).map((p) => label(p, p.s)).join('');
    return `<svg class="chart rk-plot" viewBox="0 0 ${W} ${Ht}" width="${W}" height="${Ht}" role="img" aria-label="Return against volatility of ${pts.length} shares; the figures are in the table below">
      ${gy.map((v) => `<line class="grid${v === 0 ? ' zero' : ''}" x1="${L}" x2="${W - Rt}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text x="${L - 8}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${v}%</text>`).join('')}
      ${gx.map((v) => `<text x="${x(v).toFixed(1)}" y="${Ht - B + 18}" text-anchor="middle">${v}%</text>`).join('')}
      <text x="${W - Rt}" y="${Ht - 4}" text-anchor="end">Volatility, a year</text>
      ${all.map((p) => `<circle class="rk-dot"${T.ov(`stock:${p.s}`, false)} cx="${p.cx.toFixed(1)}" cy="${p.cy.toFixed(1)}" r="5"><title>${T.esc(T.coName(p.s) || p.s)}: ${signed(p.ret)} a year, volatility ${pc(p.vol)}</title></circle>`).join('')}
      <path class="rk-base" d="M${nx},${ny - 7}l7,7l-7,7l-7,-7z"><title>NASI: ${signed(base.ret)} a year, volatility ${pc(base.vol)}</title></path>${names}</svg>`;
  }
  function risk(el, d, tools) { section(el, d, tools, drawRisk); }
  function drawRisk(el, d, H) {
    const eq = d.sections.equities; const names = YEARS.filter(([y]) => H.risk(null, y)); if (!names.length) { el.innerHTML = '<div class="empty">Not enough history yet.</div>'; return; }
    el.innerHTML = `${T.updLine(eq.updatedAt || eq.asOf)}<div class="controls">${seg('years', R.years, names, 'Period')}<select class="select" aria-label="Filter by sector">${options(sectorsOf(eq), R.sec)}</select></div><div data-out></div><div data-study></div>`;
    window.MPExtra?.study(el.querySelector('[data-study]'), d, T);
    const out = el.querySelector('[data-out]');
    const paint = () => {
      const base = H.risk(null, R.years); const rows = eq.rows.filter((r) => !R.sec || r.sec === R.sec).map((r) => ({ s: r.s, mc: r.mc, ...H.risk(r.s, R.years) })).filter((r) => isNum(r.vol));
      const W = Math.round(Math.max(300, Math.min(1100, out.clientWidth || 720)));
      out.innerHTML = `<div class="chart-card rk-card"><h2>Return against risk, ${T.prettyDate(base.from)} to ${T.prettyDate(base.to)}</h2><div class="hlegend"><span class="hleg"><i class="dot" style="background:var(--c2)"></i>Shares, return a year with dividends</span><span class="hleg"><i class="rk-key"></i>NASI, the whole market, without dividends</span></div>${rows.length ? scatter(rows, base, W) : ''}</div>
      <div class="chart-card"><h2>Risk measures</h2><div class="table-wrap"><table class="data rk-table"><thead><tr><th class="l" scope="col">Stock</th><th scope="col" data-tx-default="desc">Return a year</th><th scope="col">Volatility</th><th scope="col">Beta</th><th class="hide-sm" scope="col">Largest fall</th><th scope="col">Sharpe</th><th class="hide-sm" scope="col">Weeks the price moved</th></tr></thead><tbody>
      ${rows.map((r) => `<tr${T.ov(`stock:${r.s}`)}><td class="sym l" data-sort="${T.esc(r.s)}">${who(r.s)}</td><td class="${tone(r.ret)}"${sort(r.ret)}>${signed(r.ret)}</td><td${sort(r.vol)}>${pc(r.vol)}</td><td${sort(r.beta)}>${few(r, 'beta')}</td><td class="hide-sm"${sort(r.fall)}>${pc(r.fall)}</td><td${sort(r.sharpe)}>${few(r, 'sharpe')}</td><td class="hide-sm"${sort(r.traded)}>${pc(r.traded, 0)}</td></tr>`).join('') || '<tr><td colspan="7" class="l muted">No share here has traded for the whole period.</td></tr>'}</tbody></table></div>
      <p class="muted small">NASI: ${signed(base.ret)} a year, volatility ${pc(base.vol)}, largest fall ${pc(base.fall)}. A 91-day T-bill paid ${pc(base.rf)} on average.${rows.length < eq.rows.length && !R.sec ? ` ${eq.rows.length - rows.length} shares listed after the start are left out.` : ''}</p></div>`;
    };
    paint();
    el.querySelector('.seg').addEventListener('click', (e) => { const b = e.target.closest('[data-years]'); if (!b) return; R.years = +b.dataset.years; el.querySelectorAll('[data-years]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); }); paint(); });
    el.querySelector('.select').addEventListener('change', (e) => { R.sec = e.target.value; paint(); });
  }

  // ---------- screener ----------
  const FILTERS = {
    size: ['Size', [['', 'Any size'], ['l', 'Over KES 50 bn', (r) => r.mc > 50e9], ['m', 'KES 10 to 50 bn', (r) => r.mc >= 10e9 && r.mc <= 50e9], ['s', 'Under KES 10 bn', (r) => r.mc < 10e9]]],
    dy: ['Dividend yield', [['', 'Any dividend yield'], ['0', 'Pays a dividend', (r) => r.dy > 0], ['4', 'Yield over 4%', (r) => r.dy > 4], ['7', 'Yield over 7%', (r) => r.dy > 7], ['10', 'Yield over 10%', (r) => r.dy > 10]]],
    y1: ['Price change in 12 months', [['', 'Any 1-year change'], ['up', 'Up in 12 months', (r) => r.y1 > 0], ['25', 'Up over 25%', (r) => r.y1 > 25], ['nasi', 'Beat the NASI', (r, b) => r.y1 > b.y1], ['down', 'Down in 12 months', (r) => r.y1 < 0]]],
    vol: ['Volatility', [['', 'Any volatility'], ['25', 'Volatility under 25%', (r) => r.vol < 25], ['35', 'Volatility under 35%', (r) => r.vol < 35], ['50', 'Volatility over 50%', (r) => r.vol > 50]]],
    beta: ['Beta', [['', 'Any beta'], ['lo', 'Beta under 0.8', (r) => r.beta < 0.8], ['mid', 'Beta 0.8 to 1.2', (r) => r.beta >= 0.8 && r.beta <= 1.2], ['hi', 'Beta over 1.2', (r) => r.beta > 1.2]]],
    tv: ['How fast KES 100,000 sells', [['', 'Any trading'], ['1', 'Sells within a day', (r) => r.tv >= 5e5], ['5', 'Sells within a week', (r) => r.tv >= 1e5], ['slow', 'Takes over a week', (r) => r.tv < 1e5]]],
    off: ['Distance from the 12-month high', [['', 'Any gap to high'], ['5', 'Within 5% of the high', (r) => r.off >= -5], ['10', 'Within 10% of the high', (r) => r.off >= -10], ['20', 'Over 20% below the high', (r) => r.off < -20]]],
  };
  const S = { sec: '', f: {}, pick: null, years: 1 };
  const MAX = 4; const COLOURS = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)'];
  function screener(el, d, tools) { section(el, d, tools, drawScreener); }
  function drawScreener(el, d, H) {
    const eq = d.sections.equities; const m = H.risk(null, 1);
    const rows = eq.rows.map((r) => ({ ...r, y1: H.change(r.s, 'y1'), off: H.range(r.s)?.off ?? null, vol: null, beta: null, ...(({ vol, beta } = {}) => ({ vol, beta }))(H.risk(r.s, 1) || {}) })); const base = { y1: m?.ret ?? 0 };
    if (!S.pick) S.pick = [...rows].filter((r) => H.risk(r.s, 1) && r.mc && !/Exchange Traded|Global Dep/.test(r.sec)).sort((a, b) => b.mc - a.mc).slice(0, 2).map((r) => r.s);
    S.pick = S.pick.filter((s) => H.has(s));
    el.innerHTML = `${T.updLine(eq.updatedAt || eq.asOf)}<div class="sc-filters"><select class="select" data-f="sec" aria-label="Sector">${options(sectorsOf(eq), S.sec)}</select>${Object.entries(FILTERS).map(([k, [label, opts]]) => `<select class="select" data-f="${k}" aria-label="${label}">${options(opts, S.f[k] || '')}</select>`).join('')}<button type="button" class="pill-btn" data-reset>Clear</button></div><div data-list></div><div class="chart-card sc-cmp" data-cmp></div>`;
    const list = el.querySelector('[data-list]'), cmp = el.querySelector('[data-cmp]');
    const hits = () => rows.filter((r) => (!S.sec || r.sec === S.sec) && Object.entries(S.f).every(([k, v]) => { const f = v && FILTERS[k][1].find((o) => o[0] === v)?.[2]; if (!f) return true; const need = { size: 'mc' }[k] || k; return isNum(r[need]) && f(r, base); }));
    const paintList = () => {
      const xs = hits(); el.querySelector('[data-reset]').hidden = !S.sec && !Object.values(S.f).some(Boolean);
      list.innerHTML = `<p class="sc-count" role="status">${xs.length === rows.length ? `All ${rows.length} shares` : `${xs.length} of ${rows.length} shares`}</p>${xs.length ? `<div class="table-wrap"><table class="data sc-table"><thead><tr><th class="l nosort" scope="col">Pick</th><th class="l" scope="col">Stock</th><th class="hide-sm l" scope="col">Sector</th><th class="hide-sm" scope="col">Price</th><th scope="col">12 months</th><th scope="col">Dividend</th><th class="hide-sm" scope="col">Volatility</th><th class="hide-sm" scope="col">Beta</th><th class="hide-sm" scope="col">From high</th><th class="hide-sm" scope="col" data-tx-default="desc">Market cap</th></tr></thead><tbody>${xs.map((r) => `<tr${T.ov(`stock:${r.s}`)}><td class="l"><label class="sc-tick"><input type="checkbox" value="${T.esc(r.s)}" aria-label="Compare ${T.esc(r.s)}"${S.pick.includes(r.s) ? ' checked' : ''}${H.has(r.s) ? '' : ' disabled'}></label></td><td class="sym l" data-sort="${T.esc(r.s)}">${who(r.s)}</td><td class="l sec hide-sm">${T.esc(r.sec)}</td><td class="hide-sm"${sort(r.p)}>${isNum(r.p) ? nf(r.p, 2) : '—'}</td><td class="${tone(r.y1)}"${sort(r.y1)}>${signed(r.y1)}</td><td${sort(r.dy)}>${r.dy > 0 ? pc(r.dy) : '—'}</td><td class="hide-sm"${sort(r.vol)}>${pc(r.vol)}</td><td class="hide-sm"${sort(r.beta)}>${n2(r.beta)}</td><td class="hide-sm"${sort(r.off)}>${pc(r.off)}</td><td class="hide-sm"${sort(r.mc)}>${T.big(r.mc)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">No share fits all of these. Loosen one of the filters.</div>'}`;
      lock();
    };
    const lock = () => list.querySelectorAll('.sc-tick input').forEach((b) => { b.checked = S.pick.includes(b.value); b.disabled = !H.has(b.value) || (!b.checked && S.pick.length >= MAX); });
    const paintCmp = () => {
      const p = S.pick; const L = p.length ? H.lines(p, S.years) : null; const by = Object.fromEntries(rows.map((r) => [r.s, r]));
      const K = p.map((s) => H.risk(s, S.years)); const g = p.map((s) => H.range(s));
      const line = (name, f, note = '') => `<tr><th scope="row" class="l">${name}${note ? `<small>${note}</small>` : ''}</th>${p.map((s, i) => `<td>${f(s, i)}</td>`).join('')}</tr>`;
      const from = K.find(Boolean)?.from; const since = L && from && L.dates[0] > from ? `<p class="muted small">The chart starts on ${T.prettyDate(L.dates[0])}, when the youngest of these began trading.</p>` : '';
      cmp.innerHTML = `<h2>Side by side</h2><div class="controls">${seg('years', S.years, YEARS, 'Period')}<div class="sc-picked">${p.map((s, i) => `<button type="button" class="pill-btn" data-drop="${T.esc(s)}" aria-label="Remove ${T.esc(s)}"><i style="background:${COLOURS[i]}"></i>${T.esc(s)}<span aria-hidden="true">×</span></button>`).join('')}</div></div>
      ${!p.length ? '<div class="empty">Tick up to four shares in the list above.</div>' : `${L ? T.lineChart({ dates: L.dates, series: L.series, label: `Change in value of ${p.join(', ')}, dividends included` }) : ''}${since}
      <div class="table-wrap"><table class="data no-tx sc-side"><thead><tr><th class="l" scope="col">Measure</th>${p.map((s) => `<th scope="col">${T.esc(s)}</th>`).join('')}</tr></thead><tbody>
      ${line('Sector', (s) => T.esc(by[s]?.sec || '—'))}${line('Price', (s) => (isNum(by[s]?.p) ? nf(by[s].p, 2) : '—'))}${line('Market cap', (s) => T.big(by[s]?.mc))}${line('Dividend yield', (s) => (by[s]?.dy > 0 ? pc(by[s].dy) : '—'))}
      ${line('Return a year', (s, i) => `<span class="${tone(K[i]?.ret)}">${signed(K[i]?.ret)}</span>`, 'with dividends')}${line('Price only, a year', (s, i) => signed(K[i]?.priceRet))}${line('Volatility', (s, i) => pc(K[i]?.vol))}${line('Beta', (s, i) => few(K[i], 'beta'))}${line('Largest fall', (s, i) => pc(K[i]?.fall))}${line('Sharpe', (s, i) => few(K[i], 'sharpe'))}
      ${line('12-month low and high', (s, i) => (g[i] ? `${nf(g[i].lo, 2)} to ${nf(g[i].hi, 2)}` : '—'), 'closing prices')}${line('Weeks the price moved', (s, i) => pc(K[i]?.traded, 0))}</tbody></table></div>`}`;
    };
    paintList(); paintCmp();
    el.onchange = (e) => {
      const f = e.target.dataset.f; if (f) { if (f === 'sec') S.sec = e.target.value; else S.f[f] = e.target.value; paintList(); return; }
      if (e.target.closest('.sc-tick')) { const s = e.target.value; S.pick = e.target.checked ? [...S.pick, s].slice(0, MAX) : S.pick.filter((x) => x !== s); lock(); paintCmp(); }
    };
    el.onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if ('reset' in b.dataset) { S.sec = ''; S.f = {}; el.querySelectorAll('[data-f]').forEach((x) => { x.value = ''; }); paintList(); }
      if (b.dataset.drop) { S.pick = S.pick.filter((x) => x !== b.dataset.drop); lock(); paintCmp(); }
      if (b.dataset.years) { S.years = +b.dataset.years; paintCmp(); cmp.querySelector(`[data-years="${S.years}"]`).focus({ preventScroll: true }); }
    };
  }

  // ---------- the Performance view of the stock table ----------
  const COLS = [['w1', '1 week', ''], ['m1', '1 month', ''], ['m3', '3 months', 'hide-sm'], ['ytd', 'This year', ''], ['y1', '12 months', 'hide-sm']];
  const bar = (g) => (g ? `<span class="rg" title="Lowest close ${nf(g.lo, 2)}, highest ${nf(g.hi, 2)}"><span class="rg-n">${nf(g.lo, 2)}</span><span class="rg-b"><i style="left:${(g.at * 100).toFixed(1)}%"></i></span><span class="rg-n r">${nf(g.hi, 2)}</span></span>` : '—');
  async function performance(d, list, tools) {
    T = tools; const H = await metrics(d);
    return `<div class="table-wrap"><table class="data rg-table"><thead><tr><th class="l" scope="col">Ticker</th><th class="hide-sm" scope="col">Price</th><th class="hide-sm" scope="col">1 day</th>${COLS.map(([k, t, c]) => `<th class="${c}" scope="col"${k === 'ytd' ? ' data-tx-default="desc"' : ''}>${t}</th>`).join('')}<th class="hide-sm rg-h" scope="col">12-month low to high</th></tr></thead><tbody>${list.map((r) => { const g = H.range(r.s); return `<tr${T.ov(`stock:${r.s}`)}><td class="sym l" data-sort="${T.esc(r.s)}">${who(r.s)}</td><td class="hide-sm"${sort(r.p)}>${isNum(r.p) ? nf(r.p, 2) : '—'}</td><td class="hide-sm ${tone(r.pct)}"${sort(r.pct)}>${signed(r.pct, 2)}</td>${COLS.map(([k, , c]) => { const x = H.change(r.s, k); return `<td class="${c} ${tone(x)}"${sort(x)}>${signed(x)}</td>`; }).join('')}<td class="hide-sm"${sort(g?.at)}>${bar(g)}</td></tr>`; }).join('') || '<tr><td colspan="9" class="l muted">No match</td></tr>'}</tbody></table></div>`;
  }

  return { risk, screener, performance, metrics };
})();
