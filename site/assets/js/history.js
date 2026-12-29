/* Market Pulse — "Historical prices" section.
 * Also lists everything else in data/assets/index.json that carries a name (indices, commodities, crypto, currencies,
 * CBK rates): pick the data type first. Monthly and quarterly figures sit on the first day of their period.
 * Reads data/history/index.json, then one data/history/<SYMBOL>.json per selected stock (built by
 * scripts/history.mjs from the sheet's Hist_ tabs). Filters by industry and stock (multi-select),
 * date range and frequency; downloads clean, sorted CSV, XLSX and PDF in the browser.
 * The XLSX and PDF libraries load only when those buttons are used. */
window.MPHistory = (() => {
  'use strict';
  // The Cloudflare copy has no data folder; config.js points it at the GitHub Pages data.
  const DATA_BASE = /^https:\/\//.test((window.MP_CONFIG || {}).dataBase || '') ? window.MP_CONFIG.dataBase.replace(/\/?$/, '/') : '';
  const IDX_URL = `${DATA_BASE}data/history/index.json`;
  const LIBS = {
    // stored with the site (assets/vendor), so nothing loads from outside servers
    xlsx: ['assets/vendor/xlsx-0.20.3.full.min.js'],
    pdf: ['assets/vendor/jspdf-2.5.2.umd.min.js', 'assets/vendor/jspdf-autotable-3.8.4.min.js'],
  };
  const PDF_MAX_ROWS = 20000;
  const PREVIEW_ROWS = 400;
  const COLORS = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `var(--c${n})`); // series colours, set per theme in style.css

  const S = { idx: null, sel: new Set(), from: '', to: '', freq: 'D', mode: 'price', q: '', kind: 'NSE stocks', cache: new Map(), busy: false, rows: [], series: [] };
  let H = null; let root = null;

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
  const nf = (x, d = 2) => (isNum(x) ? x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—');
  const pctS = (x) => (isNum(x) ? `${x > 0 ? '+' : ''}${x.toFixed(2)}%` : '—');
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const pretty = (d) => (d ? `${+d.slice(8, 10)} ${MON[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}` : '');
  const addDays = (iso, n) => { const t = new Date(`${iso}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  const addMonths = (iso, n) => { const t = new Date(`${iso}T00:00:00Z`), day = t.getUTCDate(); t.setUTCDate(1); t.setUTCMonth(t.getUTCMonth() + n); t.setUTCDate(Math.min(day, new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0)).getUTCDate())); return t.toISOString().slice(0, 10); };
  const STOCKS = 'NSE stocks';
  const itemOf = (s) => S.idx?.symbols.find((x) => x.s === s);
  const unitOf = (s) => itemOf(s)?.u ?? 'KES';
  /** the unit all selected series share, or '' when they differ */
  const oneUnit = () => { const u = [...new Set(S.series.map((x) => unitOf(x.s)))]; return u.length === 1 ? u[0] : ''; };
  const inU = (v, s) => { const u = unitOf(s); return u === 'KES' ? `KES ${nf(v)}` : u === '%' ? `${nf(v)}%` : nf(v, Math.abs(v) >= 1 || !v ? 2 : 4); };
  const closeHead = () => { const u = oneUnit(); return u ? `Close (${u})` : 'Close'; };
  const fullDay = (d) => (/^\d{4}-\d{2}$/.test(d) ? `${d}-01` : /^\d{4}-Q[1-4]$/.test(d) ? `${d.slice(0, 4)}-${String((d[6] - 1) * 3 + 1).padStart(2, '0')}-01` : d);
  const sectorOf = (s) => S.idx?.symbols.find((x) => x.s === s)?.sec || '';

  function loadScript(src) {
    return new Promise((res, rej) => {
      if (document.querySelector(`script[src="${src}"]`)) return res();
      const t = document.createElement('script'); t.src = src; t.async = true; t.crossOrigin = 'anonymous';
      t.onload = () => res(); t.onerror = () => rej(new Error(`could not load ${src}`)); document.head.append(t);
    });
  }
  async function needLib(k) { for (const src of LIBS[k]) await loadScript(src); }

  async function getSym(s) {
    if (S.cache.has(s)) return S.cache.get(s);
    const it = itemOf(s);
    if (it?.f) {
      const r = await fetch(`${DATA_BASE}data/assets/${encodeURIComponent(it.f)}?v=${encodeURIComponent(S.assetsAt || '')}`);
      if (!r.ok) throw new Error(`${s}: HTTP ${r.status}`);
      const j = await r.json(); const o = { s, sec: it.sec, d: j.d.map(fullDay), c: j.c, v: [], p: [] }; S.cache.set(s, o); return o;
    }
    const r = await fetch(`${DATA_BASE}data/history/${encodeURIComponent(s)}.json?v=${encodeURIComponent(S.idx?.last || '')}`);
    if (!r.ok) throw new Error(`${s}: HTTP ${r.status}`);
    const j = await r.json(); S.cache.set(s, j); return j;
  }

  // ---------- data shaping ----------
  const periodKey = (d, f) => {
    if (f === 'M') return d.slice(0, 7);
    if (f === 'W') { const t = new Date(`${d}T00:00:00Z`); const day = (t.getUTCDay() + 6) % 7; t.setUTCDate(t.getUTCDate() - day); return t.toISOString().slice(0, 10); }
    return d;
  };
  /** rows for one symbol in [from,to] at frequency f: last close of each period, summed volume,
   *  change vs the previous period's close (first row: vs the close before the range). */
  const factor = (k, a, b) => (window.MPMetrics ? MPMetrics.sharesFactor(k, a, b) : 1);
  const move = (k, a, b) => (isNum(a?.close) && a.close ? (b.close * factor(k, a.date, b.date) / a.close - 1) * 100 : null); // allows for bonus issues and splits
  function shape(j, from, to, f) {
    const out = []; let prev = null;
    for (let i = 0; i < j.d.length; i++) {
      const d = j.d[i]; const c = j.c[i];
      if (d < from) { if (isNum(c)) prev = { date: d, close: c }; continue; }
      if (d > to) break;
      if (!isNum(c)) continue;
      const k = periodKey(d, f); const last = out[out.length - 1];
      if (f !== 'D' && last && last.k === k) { last.date = d; last.close = c; last.vol = (last.vol || 0) + (isNum(j.v[i]) ? j.v[i] : 0); last.hasVol ||= isNum(j.v[i]); continue; }
      if (last) prev = last;
      out.push({ k, date: d, close: c, vol: isNum(j.v[i]) ? j.v[i] : 0, hasVol: isNum(j.v[i]), base: prev && { date: prev.date, close: prev.close }, chgSheet: f === 'D' ? j.p[i] : null });
    }
    const round4 = (x) => (x === null ? null : +x.toFixed(4));
    const rows = out.map((r) => ({
      date: r.date, symbol: j.s, sector: j.sec || sectorOf(j.s), close: r.close,
      chg: f === 'D' && isNum(r.chgSheet) ? r.chgSheet : r.base ? round4(move(j.k, r.base, r)) : null,
      vol: r.hasVol ? r.vol : null,
    }));
    rows.k = j.k; return rows;
  }

  async function compute() {
    const syms = [...S.sel].sort();
    const series = [];
    for (const s of syms) { try { series.push({ s, rows: shape(await getSym(s), S.from, S.to, S.freq) }); } catch (e) { H?.toast?.(`Could not load ${s}`); } }
    S.series = series;
    S.rows = series.flatMap((x) => x.rows); // already Symbol A-Z, Date oldest -> newest
  }

  // ---------- UI ----------
  // a browser shows its date box in its own order (often MM/DD), so the date is typed and read as
  // DD/MM/YYYY in a text box, with the browser's calendar behind the icon
  const dateBox = (label, k) => `<div class="hist-date"><label for="hd-${k}">${label}</label><span class="hist-dt"><input class="input" id="hd-${k}" type="text" inputmode="numeric" placeholder="DD/MM/YYYY" maxlength="10" autocomplete="off" data-${k}-text><input type="date" tabindex="-1" aria-hidden="true" title="Open the calendar" data-${k}></span></div>`;
  const dmy = (iso) => String(iso || '').split('-').reverse().join('/');
  function readDmy(s) {
    const m = /^\s*(\d{1,2})[/.\- ](\d{1,2})[/.\- ](\d{4})\s*$/.exec(s); if (!m) return null;
    const iso = `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; const d = new Date(`${iso}T00:00:00Z`);
    return !isNaN(d) && d.toISOString().slice(0, 10) === iso ? iso : null;
  }
  const showDates = () => ['from', 'to'].forEach((k) => { root.querySelector(`[data-${k}-text]`).value = dmy(root.querySelector(`[data-${k}]`).value); });
  function skeleton() {
    root.innerHTML = `
      <div class="hist">
        <div class="hist-panel">
          <label class="hist-label" data-kindrow hidden><span>Data type</span> <select class="select" data-kind></select></label>
          <div class="hist-label" data-seclabel><span>Industries</span></div>
          <div class="hist-chips" data-secs></div>
          <div class="hist-label"><span data-symlabel>Stocks</span><span class="muted small" data-count></span></div>
          <div class="controls hist-ctl">
            <input class="input" type="search" placeholder="Search…" aria-label="Search" data-q>
            <button class="pill-btn" data-act="all">Select all</button><button class="pill-btn" data-act="clear">Clear</button>
          </div>
          <div class="hist-chips hist-syms" data-syms role="group" aria-label="Stocks"></div>
          <div class="controls hist-ctl">
            ${dateBox('From', 'from')}
            ${dateBox('To', 'to')}
            <div class="seg" role="group" aria-label="Quick range" data-quick><button data-r="1M">1M</button><button data-r="6M">6M</button><button data-r="1Y" class="on">1Y</button><button data-r="5Y">5Y</button><button data-r="ALL">All</button></div>
            <select class="select" data-freq aria-label="Frequency"><option value="D">Daily</option><option value="W">Weekly</option><option value="M">Monthly</option></select>
          </div>
        </div>
        <div class="chart-card hist-chart" data-chart><div class="empty">Pick at least one stock.</div></div>
        <div class="controls hist-dl">
          <span class="muted small" data-summary></span><span class="grow"></span>
          <button class="pill-btn" data-dl="csv">Download CSV</button><button class="pill-btn" data-dl="xlsx">Download Excel</button><button class="pill-btn" data-dl="pdf">Download PDF</button>
        </div>
        <div class="table-wrap" data-table></div>
        <p class="muted small" data-note></p>
      </div>`;
  }

  function drawChips() {
    const I = S.idx; const q = S.q;
    const stocks = S.kind === STOCKS; const mine = I.symbols.filter((x) => x.k === S.kind);
    for (const k of ['[data-secs]', '[data-seclabel]']) root.querySelector(k).hidden = !stocks;
    root.querySelector('[data-symlabel]').textContent = S.kind === STOCKS ? 'Stocks' : S.kind;
    const secHtml = I.sectors.map((sec) => {
      const all = I.symbols.filter((x) => x.sec === sec); const n = all.filter((x) => S.sel.has(x.s)).length;
      const st = n === 0 ? '' : n === all.length ? 'on' : 'part';
      return `<button class="hchip ${st}" data-sec="${esc(sec)}" aria-pressed="${st === 'on'}">${esc(sec)} <small>${n ? `${n}/` : ''}${all.length}</small></button>`;
    }).join('');
    root.querySelector('[data-secs]').innerHTML = secHtml;
    const syms = mine.filter((x) => !q || x.s.toUpperCase().includes(q) || x.sec.toUpperCase().includes(q));
    root.querySelector('[data-syms]').innerHTML = syms.map((x) => `<button class="hchip ${S.sel.has(x.s) ? 'on' : ''}" data-sym="${esc(x.s)}" aria-pressed="${S.sel.has(x.s)}" title="${esc(x.sec)} · ${esc(pretty(x.first))} to ${esc(pretty(x.last))}">${esc(x.s)}</button>`).join('') || '<span class="muted small">No match</span>';
    root.querySelector('[data-count]').textContent = `${mine.filter((x) => S.sel.has(x.s)).length} of ${mine.length} selected${S.sel.size > mine.filter((x) => S.sel.has(x.s)).length ? `, ${S.sel.size} in all types` : ''}`;
  }

  /** "Nice" axis ticks inside [lo, hi] (steps of 1, 2, 2.5 or 5 x 10^n): the step giving 4 to 6 ticks, closest to n. */
  function niceTicks(lo, hi, n = 5) {
    const p0 = 10 ** Math.floor(Math.log10((hi - lo) / n)); let best = null;
    for (const p of [p0 / 10, p0, p0 * 10]) for (const f of [1, 2, 2.5, 5]) {
      const step = f * p; const ticks = [];
      for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-9; v += step) ticks.push(+v.toFixed(10));
      const score = Math.abs(ticks.length - n) + (ticks.length < 4 || ticks.length > 6 ? 10 : 0);
      if (!best || score < best.score) best = { score, ticks, step, f };
    }
    const dec = Math.max(0, Math.min(4, -Math.floor(Math.log10(best.step) + 1e-9) + (best.f === 2.5 ? 1 : 0)));
    return { ticks: best.ticks, dec };
  }
  /** last row of a series on or before date d (rows are oldest first); null before its first row */
  function rowAt(rows, d) {
    let a = 0, b = rows.length - 1, hit = -1;
    while (a <= b) { const m = (a + b) >> 1; if (rows[m].date <= d) { hit = m; a = m + 1; } else b = m - 1; }
    return hit < 0 ? null : rows[hit];
  }

  function chart() {
    const el = root.querySelector('[data-chart]');
    const ser = S.series.filter((x) => x.rows.length > 1);
    if (!ser.length) { el.innerHTML = `<div class="empty">${S.sel.size ? 'No prices in this date range.' : 'Pick at least one series.'}</div>`; return; }
    const one = ser.length === 1; const shown = ser.slice(0, COLORS.length);
    const pct = !one && S.mode === 'pct';
    const allDates = [...new Set(shown.flatMap((x) => x.rows.map((r) => r.date)))].sort();
    const xi = new Map(allDates.map((d, i) => [d, i]));
    // value plotted: the real close in KES (default) or, in % mode, the change since each stock's first close in the range
    const val = (x, r) => (pct ? move(x.rows.k, x.rows[0], r) : r.close);
    const vals = shown.flatMap((x) => x.rows.map((r) => val(x, r))).filter(isNum);
    const vMin = Math.min(...vals), vMax = Math.max(...vals);
    // y-axis fitted to the actual lowest and highest values, with a 4% margin so the line never touches the frame
    const pad = (vMax - vMin) * 0.04 || Math.abs(vMax) * 0.02 || 1; const lo = vMin - pad, hi = vMax + pad;
    const { ticks, dec } = niceTicks(lo, hi, 5);
    const fmtY = (v) => (pct ? `${v > 0 ? '+' : ''}${nf(v, dec)}%` : nf(v, dec));
    // drawn at the card's real width (760 max) so labels stay readable on phones instead of shrinking with the SVG
    const W = Math.round(Math.max(320, Math.min(760, (el.clientWidth || 760) - 32))), Hh = W < 520 ? 240 : 260, R = 12, T = 12, B = 26;
    chartW = W;
    const L = Math.max(40, Math.max(...ticks.map((v) => fmtY(v).length)) * (W < 520 ? 7.4 : 6.2) + 12);
    const xs = (d) => L + (xi.get(d) / Math.max(1, allDates.length - 1)) * (W - L - R);
    const ys = (v) => T + (1 - (v - lo) / (hi - lo)) * (Hh - T - B);
    const grid = ticks.map((v) => `<line class="grid" x1="${L}" x2="${W - R}" y1="${ys(v).toFixed(1)}" y2="${ys(v).toFixed(1)}"/><text x="${L - 6}" y="${(ys(v) + 3).toFixed(1)}" text-anchor="end">${fmtY(v)}</text>`).join('');
    const lab = [0, Math.floor((allDates.length - 1) / 2), allDates.length - 1].filter((v, i, a) => a.indexOf(v) === i).map((i) => `<text x="${xs(allDates[i])}" y="${Hh - 8}" text-anchor="${i === 0 ? 'start' : i === allDates.length - 1 ? 'end' : 'middle'}">${esc(pretty(allDates[i]))}</text>`).join('');
    const paths = shown.map((x, k) => {
      const step = Math.max(1, Math.floor(x.rows.length / 900)); // keep the SVG light on long ranges
      const pts = x.rows.filter((_, i) => i % step === 0 || i === x.rows.length - 1);
      const d = pts.map((r, i) => `${i ? 'L' : 'M'}${xs(r.date).toFixed(1)},${ys(val(x, r)).toFixed(1)}`).join('');
      return `<path class="hl" d="${d}" stroke="${COLORS[k]}"/>`;
    }).join('');
    const base = pct && lo < 0 && hi > 0 ? `<line class="zero" x1="${L}" x2="${W - R}" y1="${ys(0)}" y2="${ys(0)}"/>` : '';
    const legend = shown.map((x, k) => { const b = x.rows[x.rows.length - 1].close; const ch = move(x.rows.k, x.rows[0], x.rows[x.rows.length - 1]); return `<span class="hleg"><i style="background:${COLORS[k]}"></i><b>${esc(x.s)}</b> ${nf(b)} <span class="${ch > 0 ? 'up' : ch < 0 ? 'down' : 'flat'}">${pctS(ch)}</span></span>`; }).join('');
    const title = one ? `${esc(shown[0].s)}${unitOf(shown[0].s) ? ` (${esc(unitOf(shown[0].s))})` : ''}` : pct ? `% change since ${esc(pretty(allDates[0]))}` : closeHead().replace('Close', 'Closing prices');
    const modeSeg = one ? '' : `<div class="seg hist-mode" role="group" aria-label="Chart values"><button data-mode="price" class="${pct ? '' : 'on'}" aria-pressed="${!pct}">Price</button><button data-mode="pct" class="${pct ? 'on' : ''}" aria-pressed="${pct}">% change</button></div>`;
    el.innerHTML = `<div class="hist-chart-head"><div><h2>${title}</h2><p class="muted small">${esc(pretty(allDates[0]))} to ${esc(pretty(allDates[allDates.length - 1]))} · ${{ D: 'daily', W: 'weekly', M: 'monthly' }[S.freq]} closes · low ${pct ? pctS(vMin) : one ? inU(vMin, shown[0].s) : nf(vMin)}, high ${pct ? pctS(vMax) : one ? inU(vMax, shown[0].s) : nf(vMax)}${ser.length > shown.length ? ` · chart shows the first ${shown.length} of ${ser.length}; downloads include all` : ''}</p></div>${modeSeg}</div>
      <div class="hist-plot"><svg class="chart hist-svg" viewBox="0 0 ${W} ${Hh}" role="img" aria-label="${title}" tabindex="0">${grid}${base}${paths}${lab}<g class="hx" style="display:none"><line class="hx-line" y1="${T}" y2="${Hh - B}"/>${shown.map((_, k) => `<circle class="hx-dot" r="3.5" fill="${COLORS[k]}"/>`).join('')}</g></svg><div class="htip" role="status" aria-live="polite" hidden></div></div><div class="hlegend">${legend}</div>`;
    hover(el, { shown, allDates, xs, ys, val, pct, L, Wp: W - L - R, T, Hh, B });
  }

  /** Crosshair + tooltip: mouse hover on laptops, touch-and-drag on phones, arrow keys when the chart has focus.
   *  Shows the date and, for every line, ticker and price; the line nearest the pointer is highlighted. */
  function hover(el, G) {
    const svg = el.querySelector('svg'); const tip = el.querySelector('.htip'); const plot = el.querySelector('.hist-plot');
    const gx = svg.querySelector('.hx'); const line = gx.querySelector('.hx-line'); const dots = [...gx.querySelectorAll('.hx-dot')];
    let cur = -1;
    const toSvg = (cx, cy) => { const m = svg.getScreenCTM(); if (!m) return null; const p = new DOMPoint(cx, cy).matrixTransform(m.inverse()); return p; };
    function show(i, py) {
      i = Math.max(0, Math.min(G.allDates.length - 1, i)); cur = i;
      const d = G.allDates[i]; const x = G.xs(d);
      const pts = G.shown.map((s, k) => { const r = rowAt(s.rows, d); if (!r) return null; return { k, s: s.s, r, y: G.ys(G.val(s, r)), since: (r.close / s.rows[0].close - 1) * 100 }; });
      let near = null;
      pts.forEach((p, k) => { const dot = dots[k]; if (!p) { dot.style.display = 'none'; return; } dot.style.display = ''; dot.setAttribute('cx', G.xs(p.r.date).toFixed(1)); dot.setAttribute('cy', p.y.toFixed(1)); if (py != null && (!near || Math.abs(p.y - py) < Math.abs(near.y - py))) near = p; });
      dots.forEach((dt, k) => dt.setAttribute('r', near && near.k === k ? 5 : 3.5));
      line.setAttribute('x1', x.toFixed(1)); line.setAttribute('x2', x.toFixed(1)); gx.style.display = '';
      const hot = (p) => (near && p.k === near.k ? 0 : 1);
      const list = pts.filter(Boolean).sort((a, b) => hot(a) - hot(b) || a.y - b.y); // nearest line first, then highest price
      tip.innerHTML = `<div class="htip-date">${esc(pretty(d))}</div>${list.map((p) => `<div class="htip-row${near && p.k === near.k ? ' hot' : ''}"><i style="background:${COLORS[p.k]}"></i><b>${esc(p.s)}</b><span class="htip-px">${esc(inU(p.r.close, p.s))}</span><span class="htip-ch ${p.since > 0 ? 'up' : p.since < 0 ? 'down' : 'flat'}">${pctS(p.since)}</span>${p.r.date !== d ? `<small class="muted">as of ${esc(pretty(p.r.date))}</small>` : ''}</div>`).join('')}<div class="htip-foot">% = change since ${esc(pretty(G.allDates[0]))}</div>`;
      tip.hidden = false;
      // place the box beside the crosshair, flipping to the left half when it would overflow
      const m = svg.getScreenCTM(); const pr = plot.getBoundingClientRect(); if (!m) return;
      const sx = new DOMPoint(x, 0).matrixTransform(m).x - pr.left; const sy = near ? new DOMPoint(0, near.y).matrixTransform(m).y - pr.top : 12;
      const tw = tip.offsetWidth, th = tip.offsetHeight;
      let left = sx + 14; if (left + tw > pr.width - 4) left = sx - tw - 14; if (left < 4) left = Math.max(4, Math.min(pr.width - tw - 4, sx - tw / 2));
      const top = Math.max(4, Math.min(pr.height - th - 4, sy - th / 2));
      tip.style.transform = `translate(${left.toFixed(0)}px, ${top.toFixed(0)}px)`;
    }
    function hide() { cur = -1; tip.hidden = true; gx.style.display = 'none'; }
    function at(e) {
      const p = toSvg(e.clientX, e.clientY); if (!p) return;
      const i = Math.round(((p.x - G.L) / G.Wp) * (G.allDates.length - 1));
      show(i, Math.max(G.T, Math.min(G.Hh - G.B, p.y)));
    }
    svg.addEventListener('pointermove', at);
    svg.addEventListener('pointerdown', at);
    svg.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') hide(); });
    svg.addEventListener('keydown', (e) => {
      const n = G.allDates.length; const jump = e.shiftKey ? Math.max(1, Math.round(n / 20)) : 1;
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); show((cur < 0 ? n - 1 : cur) + (e.key === 'ArrowRight' ? jump : -jump), null); }
      else if (e.key === 'Escape') hide();
    });
    svg.addEventListener('blur', hide);
    // a tap anywhere else closes the touch tooltip
    if (hoverOff) document.removeEventListener('pointerdown', hoverOff);
    hoverOff = (e) => { if (!plot.isConnected) { document.removeEventListener('pointerdown', hoverOff); hoverOff = null; return; } if (!plot.contains(e.target)) hide(); };
    document.addEventListener('pointerdown', hoverOff);
  }
  let hoverOff = null; let chartW = 0; let resizeT = 0;
  // drawn again when its room changes: a turned phone, or a chart first drawn while its page was hidden
  function watchWidth(el) {
    new ResizeObserver(() => { clearTimeout(resizeT); resizeT = setTimeout(() => { if (el.clientWidth && chartW && Math.abs(Math.max(320, Math.min(760, el.clientWidth - 32)) - chartW) > 24) chart(); }, 60); }).observe(el);
  }

  const short = (v) => (v >= 1e6 ? `${(v / 1e6).toFixed(1)}m` : v >= 1e3 ? `${(v / 1e3).toFixed(1)}k` : String(v));
  function table() {
    const el = root.querySelector('[data-table]');
    const total = S.rows.length;
    root.querySelector('[data-summary]').textContent = total ? `${total.toLocaleString('en-US')} rows · ${S.series.length} series` : '';
    if (!total) { el.innerHTML = ''; return; }
    // preview: newest first within each stock; the downloads use Symbol A-Z, then Date oldest first
    const prev = S.series.flatMap((x) => [...x.rows].reverse().slice(0, Math.max(10, Math.ceil(PREVIEW_ROWS / S.series.length)))).slice(0, PREVIEW_ROWS);
    el.classList.toggle('one', S.series.length === 1); // on a phone one stock needs no Symbol column
    el.innerHTML = `<table class="data"><thead><tr><th class="l">Date</th><th class="l">Symbol</th><th class="l hide-sm">Industry</th><th>${esc(closeHead())}</th><th>Change %</th><th>Volume</th></tr></thead><tbody>${prev.map((r) => `<tr><td class="l" data-sort="${esc(r.date)}">${esc(dmy(r.date))}</td><td class="l sym" data-sort="${esc(r.symbol)}"><span class="symcell">${window.MPLogos && !itemOf(r.symbol)?.f ? window.MPLogos.logo(r.symbol, 20) : ''}${esc(r.symbol)}</span></td><td class="l sec hide-sm">${esc(r.sector)}</td><td>${nf(r.close)}</td><td><span class="pct-pill ${r.chg > 0 ? 'up' : r.chg < 0 ? 'down' : 'flat'}">${pctS(r.chg)}</span></td><td data-sort="${isNum(r.vol) ? r.vol : ''}">${isNum(r.vol) ? `<span class="hide-sm">${r.vol.toLocaleString('en-US')}</span><span class="only-sm">${short(r.vol)}</span>` : '—'}</td></tr>`).join('')}</tbody></table>`;
    root.querySelector('[data-note]').innerHTML = `${total > prev.length ? `Showing the latest ${prev.length.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} rows; the downloads include every row.` : ''}`;
  }

  let seq = 0;
  async function refresh() {
    const my = ++seq;
    drawChips();
    root.querySelector('[data-chart]').classList.add('busy');
    await compute();
    if (my !== seq) return;
    root.querySelector('[data-chart]').classList.remove('busy');
    chart(); table();
    saveState();
  }
  function saveState() { try { localStorage.setItem('nmp-hist', JSON.stringify({ sel: [...S.sel], freq: S.freq, mode: S.mode })); } catch {} }

  function setRange(r) {
    const last = S.idx.last; S.to = last;
    S.from = r === 'ALL' ? S.idx.first : r === '5Y' ? addMonths(last, -60) : r === '1Y' ? addMonths(last, -12) : r === '6M' ? addMonths(last, -6) : addMonths(last, -1);
    if (S.from < S.idx.first) S.from = S.idx.first;
    root.querySelector('[data-from]').value = S.from; root.querySelector('[data-to]').value = S.to; showDates();
    root.querySelectorAll('[data-quick] button').forEach((b) => b.classList.toggle('on', b.dataset.r === r));
  }

  function wire() {
    if ('ResizeObserver' in window) watchWidth(root.querySelector('[data-chart]'));
    root.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b || !root.contains(b)) return;
      if (b.dataset.sym) { S.sel.has(b.dataset.sym) ? S.sel.delete(b.dataset.sym) : S.sel.add(b.dataset.sym); refresh(); }
      else if (b.dataset.sec !== undefined) {
        const all = S.idx.symbols.filter((x) => x.sec === b.dataset.sec).map((x) => x.s);
        const allOn = all.every((s) => S.sel.has(s)); all.forEach((s) => (allOn ? S.sel.delete(s) : S.sel.add(s))); refresh();
      } else if (b.dataset.act === 'all') { S.idx.symbols.filter((x) => x.k === S.kind).filter((x) => !S.q || x.s.toUpperCase().includes(S.q) || x.sec.toUpperCase().includes(S.q)).forEach((x) => S.sel.add(x.s)); refresh(); }
      else if (b.dataset.act === 'clear') { S.sel.clear(); refresh(); }
      else if (b.dataset.r) { setRange(b.dataset.r); refresh(); }
      else if (b.dataset.mode) { S.mode = b.dataset.mode === 'pct' ? 'pct' : 'price'; chart(); saveState(); }
      else if (b.dataset.dl) download(b.dataset.dl, b);
    });
    root.querySelector('[data-q]').addEventListener('input', (e) => { S.q = e.target.value.trim().toUpperCase(); drawChips(); });
    root.querySelector('[data-kind]').addEventListener('change', (e) => { S.kind = e.target.value; S.q = ''; root.querySelector('[data-q]').value = ''; drawChips(); });
    const dateIn = () => {
      let f = root.querySelector('[data-from]').value || S.idx.first, t = root.querySelector('[data-to]').value || S.idx.last;
      if (f > t) [f, t] = [t, f];
      S.from = f; S.to = t; root.querySelector('[data-from]').value = f; root.querySelector('[data-to]').value = t; showDates(); root.querySelectorAll('[data-quick] button').forEach((x) => x.classList.remove('on')); refresh();
    };
    root.querySelector('[data-from]').addEventListener('change', dateIn);
    root.querySelector('[data-to]').addEventListener('change', dateIn);
    for (const k of ['from', 'to']) root.querySelector(`[data-${k}-text]`).addEventListener('change', (e) => {
      const iso = readDmy(e.target.value); if (!iso) { showDates(); return; }
      root.querySelector(`[data-${k}]`).value = iso < S.idx.first ? S.idx.first : iso > S.idx.last ? S.idx.last : iso; dateIn();
    });
    root.querySelector('[data-freq]').addEventListener('change', (e) => { S.freq = e.target.value; refresh(); });
  }

  // ---------- downloads ----------
  const FREQ_NAME = { D: 'daily', W: 'weekly', M: 'monthly' };
  function fileBase() {
    const syms = [...S.sel].sort();
    const secs = S.idx.sectors.filter((sec) => { const all = S.idx.symbols.filter((x) => x.sec === sec); return all.length && all.every((x) => S.sel.has(x.s)); });
    const who = syms.length <= 3 ? syms.join('-').replace(/[^A-Za-z0-9.-]+/g, '-') : secs.length === 1 && syms.length === S.idx.symbols.filter((x) => x.sec === secs[0]).length ? secs[0].replace(/[^A-Za-z0-9]+/g, '-') : `${syms.length}-series`;
    return `${syms.every((x) => !itemOf(x)?.f) ? 'NSE_prices' : 'Prices'}_${who}_${S.from}_to_${S.to}_${FREQ_NAME[S.freq]}`;
  }
  function save(blob, name) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.append(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
  }
  function summaryRows(series = S.series) {
    return series.filter((x) => x.rows.length).map((x) => {
      const r = x.rows; const a = r[0], z = r[r.length - 1]; const cl = r.map((y) => y.close);
      const vols = r.map((y) => y.vol).filter(isNum);
      return { symbol: x.s, sector: a.sector, first: a.date, firstClose: a.close, last: z.date, lastClose: z.close, chg: a.close ? +move(r.k, a, z).toFixed(2) : null, high: Math.max(...cl), low: Math.min(...cl), avgVol: vols.length ? Math.round(vols.reduce((p, q) => p + q, 0) / vols.length) : null, n: r.length };
    });
  }
  // Excel serial day number (timezone-free), shown with a yyyy-mm-dd format
  const excelDate = (iso) => (Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 864e5;
  const csvCell = (v) => { if (v === null || v === undefined) return ''; const s = String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

  async function download(kind, btn) {
    if (!S.rows.length) { H?.toast?.('Pick at least one series with prices in the range first.'); return; }
    btn.classList.add('busy'); btn.disabled = true;
    try {
      const base = fileBase();
      if (kind === 'csv') {
        const head = ['Date', 'Symbol', 'Industry', closeHead(), 'Change %', 'Volume'];
        const lines = [head.join(',')].concat(S.rows.map((r) => [r.date, r.symbol, r.sector, r.close, isNum(r.chg) ? r.chg.toFixed(2) : '', isNum(r.vol) ? Math.round(r.vol) : ''].map(csvCell).join(',')));
        save(new Blob(['\ufeff' + lines.join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' }), `${base}.csv`);
      } else if (kind === 'xlsx') {
        await needLib('xlsx'); const X = window.XLSX;
        const aoa = [['Date', 'Symbol', 'Industry', closeHead(), 'Change %', 'Volume']].concat(S.rows.map((r) => [excelDate(r.date), r.symbol, r.sector, r.close, isNum(r.chg) ? r.chg / 100 : null, isNum(r.vol) ? r.vol : null]));
        const ws = X.utils.aoa_to_sheet(aoa);
        for (let i = 1; i < aoa.length; i++) {
          const a = X.utils.encode_cell; const c0 = ws[a({ r: i, c: 0 })]; if (c0) c0.z = 'yyyy-mm-dd';
          const c3 = ws[a({ r: i, c: 3 })]; if (c3) c3.z = '#,##0.00'; const c4 = ws[a({ r: i, c: 4 })]; if (c4) c4.z = '0.00%'; const c5 = ws[a({ r: i, c: 5 })]; if (c5) c5.z = '#,##0';
        }
        ws['!cols'] = [{ wch: 12 }, { wch: 9 }, { wch: 26 }, { wch: 13 }, { wch: 10 }, { wch: 14 }];
        ws['!autofilter'] = { ref: X.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: aoa.length - 1, c: 5 } }) };
        const sm = summaryRows();
        const ws2 = X.utils.aoa_to_sheet([['Symbol', 'Industry', 'First date', 'First close', 'Last date', 'Last close', 'Change %', 'High', 'Low', 'Average volume', 'Rows']]
          .concat(sm.map((s) => [s.symbol, s.sector, s.first, s.firstClose, s.last, s.lastClose, isNum(s.chg) ? s.chg / 100 : null, s.high, s.low, s.avgVol, s.n])));
        const fmt2 = { 3: '#,##0.00', 5: '#,##0.00', 6: '0.00%', 7: '#,##0.00', 8: '#,##0.00', 9: '#,##0' };
        for (let i = 1; i <= sm.length; i++) for (const [c, z] of Object.entries(fmt2)) { const x = ws2[X.utils.encode_cell({ r: i, c: +c })]; if (x) x.z = z; }
        ws2['!cols'] = [{ wch: 9 }, { wch: 26 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 12 }, { wch: 10 }, { wch: 11 }, { wch: 11 }, { wch: 15 }, { wch: 7 }];
        const ws3 = X.utils.aoa_to_sheet([['Historical prices'], [], ['Series', [...S.sel].sort().join(', ')], ['From', S.from], ['To', S.to], ['Frequency', FREQ_NAME[S.freq]], ['Rows', S.rows.length], ['Sorted by', 'Symbol (A-Z), then date (oldest first)'],
          ['Close', 'NSE stocks: official close in KES as traded that day (not adjusted for splits or bonus issues). World stocks: adjusted for splits'], ['Units', [...S.sel].sort().map((x) => `${x}: ${unitOf(x) || '-'}`).join('; ')], ['Change %', S.freq === 'D' ? 'vs previous close, from adjusted closes' : 'vs the previous period close, allowing for bonus issues and splits'], ['Source', [...S.sel].some((x) => itemOf(x)?.f) ? 'Market Pulse price history: central bank, exchange and market data feeds' : 'LSEG Refinitiv (from 2010) and the sheet daily archive'], ['Downloaded', new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC']]);
        ws3['!cols'] = [{ wch: 12 }, { wch: 90 }];
        const wb = X.utils.book_new(); X.utils.book_append_sheet(wb, ws, 'Prices'); X.utils.book_append_sheet(wb, ws2, 'Summary'); X.utils.book_append_sheet(wb, ws3, 'About');
        X.writeFile(wb, `${base}.xlsx`, { compression: true });
      } else if (kind === 'pdf') {
        if (S.rows.length > PDF_MAX_ROWS) { H?.toast?.(`That is ${S.rows.length.toLocaleString('en-US')} rows, too many for a PDF. Choose Weekly or Monthly, or a shorter range (CSV and Excel have no limit).`); return; }
        await needLib('pdf'); const { jsPDF } = window.jspdf;
        const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
        const NAVY = [0, 32, 96], INK = [11, 21, 51], GREY = [86, 100, 130];
        doc.setFont('helvetica', 'bold'); doc.setFontSize(18); doc.setTextColor(...INK); doc.text('Historical prices', 40, 46);
        doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(...GREY);
        doc.text(`${pretty(S.from)} to ${pretty(S.to)} · ${FREQ_NAME[S.freq]} · ${S.series.length} series · ${S.rows.length.toLocaleString('en-US')} rows`, 40, 64);
        doc.text(doc.splitTextToSize(`Series: ${[...S.sel].sort().join(', ')}`, 760), 40, 78);
        const sm = summaryRows();
        doc.autoTable({ startY: 96, head: [['Symbol', 'Industry', 'First date', 'First close', 'Last date', 'Last close', 'Change %', 'High', 'Low', 'Avg volume']],
          body: sm.map((s) => [s.symbol, s.sector, s.first, nf(s.firstClose), s.last, nf(s.lastClose), pctS(s.chg), nf(s.high), nf(s.low), isNum(s.avgVol) ? s.avgVol.toLocaleString('en-US') : '']),
          styles: { fontSize: 8, cellPadding: 3 }, headStyles: { fillColor: NAVY, textColor: 255 }, alternateRowStyles: { fillColor: [241, 244, 250] },
          columnStyles: { 3: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right' }, 7: { halign: 'right' }, 8: { halign: 'right' }, 9: { halign: 'right' } } });
        doc.autoTable({ startY: doc.lastAutoTable.finalY + 18, head: [['Date', 'Symbol', 'Industry', closeHead(), 'Change %', 'Volume']],
          body: S.rows.map((r) => [r.date, r.symbol, r.sector, nf(r.close), pctS(r.chg), isNum(r.vol) ? Math.round(r.vol).toLocaleString('en-US') : '']),
          styles: { fontSize: 8, cellPadding: 2.5 }, headStyles: { fillColor: INK, textColor: 255 }, alternateRowStyles: { fillColor: [241, 244, 250] },
          columnStyles: { 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' } },
          didDrawPage: () => { const n = doc.internal.getNumberOfPages(); doc.setFontSize(8); doc.setTextColor(...GREY); doc.text(`Market Pulse · Historical prices · Source: LSEG Refinitiv and the sheet's daily archive · Not investment advice · Page ${n}`, 40, doc.internal.pageSize.getHeight() - 18); } });
        doc.save(`${base}.pdf`);
      }
    } catch (e) {
      console.error(e); H?.toast?.(`Download failed: ${e.message}`);
    } finally { btn.classList.remove('busy'); btn.disabled = false; }
  }

  // ---------- entry ----------
  /** adds every named series of data/assets/index.json, grouped by data type */
  async function others() {
    const r = await fetch(`${DATA_BASE}data/assets/index.json?t=${Math.floor(Date.now() / 600000)}`); if (!r.ok) return;
    const A = await r.json(); S.assetsAt = A.updatedAt; const taken = new Set(S.idx.symbols.map((x) => x.s));
    const add = (A.items || []).filter((x) => x.nm && x.k && x.n > 1).map((x) => { const s = taken.has(x.nm) ? `${x.nm} (${x.id.split(':')[1]})` : x.nm; taken.add(s); return { s, sec: x.k, k: x.k, u: x.u || '', f: x.f, first: fullDay(x.first), last: fullDay(x.last), n: x.n }; });
    const order = ['NSE Indices', 'World Indices', 'World Stocks', 'Commodities', 'Crypto', 'Currency Pairs', 'CBK Exchange Rates', 'CBK Rates', 'CBK Monthly', 'GDP Quarterly'];
    add.sort((a, b) => order.indexOf(a.k) - order.indexOf(b.k)); S.idx.symbols.push(...add);
    for (const x of add) { if (x.first < S.idx.first) S.idx.first = x.first; if (x.last > S.idx.last) S.idx.last = x.last; }
  }
  async function render(el, helpers) {
    H = helpers || {};
    if (root === el && S.idx) return; // built once; the minute refresh of latest.json does not touch it
    root = el;
    if (el.dataset.histInit) return; el.dataset.histInit = '1';
    el.innerHTML = '<div class="empty">Loading price history…</div>';
    try {
      const r = await fetch(`${IDX_URL}?t=${Math.floor(Date.now() / 600000)}`);
      if (!r.ok) throw new Error(r.status);
      S.idx = await r.json();
      S.idx.symbols = S.idx.symbols.filter((x) => x.sec !== 'Index').map((x) => ({ ...x, k: STOCKS })); S.idx.sectors = S.idx.sectors.filter((x) => x !== 'Index');
      try { await others(); } catch { /* stocks only */ }
    } catch {
      delete el.dataset.histInit;
      el.innerHTML = '<div class="empty">Price history is not published yet. It appears after the next site update once the sheet has its history tabs.</div>';
      H.setMeta?.('history', [{ text: 'Waiting for data', cls: 'warn' }]);
      return;
    }
    H.setMeta?.('history', []);
    skeleton(); wire();
    if (S.idx.builtAt && H.updLine) root.querySelector('.hist')?.insertAdjacentHTML('beforebegin', H.updLine(S.idx.builtAt));
    let saved = null; try { saved = JSON.parse(localStorage.getItem('nmp-hist') || 'null'); } catch {}
    const kinds = [...new Set(S.idx.symbols.map((x) => x.k))];
    root.querySelector('[data-kind]').innerHTML = kinds.map((k) => `<option>${esc(k)}</option>`).join(''); root.querySelector('[data-kindrow]').hidden = kinds.length < 2;
    const known = new Set(S.idx.symbols.map((x) => x.s));
    (saved?.sel?.length ? saved.sel : ['SCOM']).filter((s) => known.has(s)).forEach((s) => S.sel.add(s));
    if (!S.sel.size && S.idx.symbols[0]) S.sel.add(S.idx.symbols[0].s);
    if (saved?.mode === 'pct') S.mode = 'pct';
    if (saved?.freq && /^[DWM]$/.test(saved.freq)) { S.freq = saved.freq; root.querySelector('[data-freq]').value = S.freq; }
    root.querySelector('[data-from]').min = root.querySelector('[data-to]').min = S.idx.first;
    root.querySelector('[data-from]').max = root.querySelector('[data-to]').max = S.idx.last;
    setRange('1Y');
    refresh();
  }

  return { render, _shape: shape, _summary: summaryRows };
})();
