/* Market Pulse — renders data/latest.json (built every few minutes by GitHub Actions). */
(() => {
  'use strict';

  const DATA_URL = 'data/latest.json';
  const REFRESH_MS = 60_000;
  const TZ = 'Africa/Nairobi';
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const px = (id, w = 1600, h = 520) => `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=${w}&h=${h}&fit=crop`;
  const IMG = { hero: 9833516, equities: 29069329, indices: 9833513, sectors: 15496531, global: 30596237, commodities: 38938041, gold: 321452, coffee: 30837715, crypto: 29968366, macro: 9833516 };

  const SECTIONS = [
    { id: 'equities', title: 'NSE <em>equities</em>', menu: 'NSE equities', sub: 'Every counter, live prices, heatmap', img: IMG.equities, fb: 'linear-gradient(120deg,#3a1d0c,#141416)', render: renderEquities, open: true },
    { id: 'indices', title: 'NSE <em>indices</em> & breadth', menu: 'Indices & breadth', sub: 'NASI, NSE 20/25/10, intraday breadth', img: IMG.indices, fb: 'linear-gradient(120deg,#2b2013,#141416)', render: renderIndices },
    { id: 'sectors', title: 'Sector <em>performance</em>', menu: 'Sectors', sub: 'Equal-weighted moves by sector', img: IMG.sectors, fb: 'linear-gradient(120deg,#1f2a22,#141416)', render: renderSectors },
    { id: 'global', title: 'Global <em>markets</em>', menu: 'Global markets', sub: 'US, China, Japan, HK, India, Taiwan…', img: IMG.global, fb: 'linear-gradient(120deg,#0e1a2e,#141416)', render: (el, d) => renderQuotes(el, d.sections.global, { kind: 'global' }) },
    { id: 'commodities', title: 'Oil & <em>commodities</em>', menu: 'Oil & commodities', sub: 'Brent, WTI, gold, coffee and more', img: IMG.commodities, fb: 'linear-gradient(120deg,#3b1d08,#141416)', render: (el, d) => renderQuotes(el, d.sections.commodities, { kind: 'commodities' }) },
    { id: 'crypto', title: 'Crypto<em>currencies</em>', menu: 'Crypto', sub: 'Top coins, 24/7', img: IMG.crypto, fb: 'linear-gradient(120deg,#2d230a,#141416)', render: (el, d) => renderQuotes(el, d.sections.crypto, { kind: 'crypto' }) },
    { id: 'macro', title: 'Macro & <em>FX</em>', menu: 'Macro & FX', sub: 'CBK rates, inflation, shilling', img: IMG.macro, fb: 'linear-gradient(120deg,#1b1b2b,#141416)', render: renderMacro },
  ];

  // ---------- utils ----------
  const $ = (s, r = document) => r.querySelector(s);
  const h = (tag, attrs = {}, html = '') => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (v === undefined || v === null || v === false) continue; if (k === 'class') e.className = v; else if (k === 'style') e.style.cssText = v; else e.setAttribute(k, v); } if (html) e.innerHTML = html; return e; };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
  const cls = (x) => (!isNum(x) ? 'flat' : x > 0.0001 ? 'up' : x < -0.0001 ? 'down' : 'flat');
  const arrow = (x) => (!isNum(x) ? '' : x > 0.0001 ? '▲' : x < -0.0001 ? '▼' : '■');
  function fmt(x, d) {
    if (!isNum(x)) return '—';
    if (d === undefined) { const a = Math.abs(x); d = a >= 1000 ? 2 : a >= 1 ? 2 : a >= 0.01 ? 4 : 6; }
    return x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  const pct = (x, d = 2) => (isNum(x) ? `${x > 0 ? '+' : ''}${x.toFixed(d)}%` : '—');
  function big(x, cur = '') {
    if (!isNum(x)) return '—';
    const a = Math.abs(x); const u = a >= 1e12 ? ['tn', 1e12] : a >= 1e9 ? ['bn', 1e9] : a >= 1e6 ? ['m', 1e6] : a >= 1e3 ? ['k', 1e3] : ['', 1];
    return `${cur}${(x / u[1]).toFixed(u[0] ? (x / u[1] >= 100 ? 0 : 1) : 2)}${u[0]}`;
  }
  // "2026-12-17 11:40:45 EAT" / "2026-12-17 11:40" (EAT) / ISO -> Date
  function parseTime(s) {
    if (!s) return null;
    if (s instanceof Date) return s;
    const str = String(s).trim();
    const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?\s*(EAT)?$/i.exec(str);
    if (m) return new Date(`${m[1]}T${m[2].padStart(2, '0')}:${m[3]}:${m[4] || '00'}+03:00`);
    const d = new Date(str); return isNaN(d) ? null : d;
  }
  const fmtEAT = (d, opts) => d.toLocaleString('en-GB', { timeZone: TZ, ...opts });
  const timeEAT = (d) => fmtEAT(d, { hour: '2-digit', minute: '2-digit' });
  const dateEAT = (d) => fmtEAT(d, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  function ago(d) {
    const s = Math.round((Date.now() - d.getTime()) / 1000);
    if (s < 45) return 'just now'; if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} h ago`; return `${Math.round(s / 86400)} d ago`;
  }

  function spark(values, { w = 120, h = 32, color, area = true } = {}) {
    const v = (values || []).filter(isNum);
    if (v.length < 2) return '';
    const min = Math.min(...v), max = Math.max(...v), rng = max - min || 1;
    const pts = v.map((y, i) => [(i / (v.length - 1)) * w, h - 2 - ((y - min) / rng) * (h - 4)]);
    const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('');
    const c = color || (v[v.length - 1] >= v[0] ? 'var(--up)' : 'var(--down)');
    let len = 0; for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">${area ? `<path class="area" d="${d}L${w},${h}L0,${h}Z" fill="${c}"/>` : ''}<path class="line" d="${d}" stroke="${c}" style="--len:${Math.ceil(len)}"/></svg>`;
  }

  function countUp(el, to, decimals) {
    if (!isNum(to)) { el.textContent = '—'; return; }
    const from = parseFloat(el.dataset.v ?? 'NaN');
    el.dataset.v = to;
    if (reduceMotion) { el.textContent = fmt(to, decimals); return; }
    const start = isNum(from) ? from : to * 0.96; const t0 = performance.now(); const dur = 900;
    const step = (t) => { const k = Math.min(1, (t - t0) / dur); const e = 1 - Math.pow(1 - k, 3); el.textContent = fmt(start + (to - start) * e, decimals); if (k < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }

  const io = 'IntersectionObserver' in window ? new IntersectionObserver((ents) => ents.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: 0.08, rootMargin: '0px 0px -40px 0px' }) : null;
  const observe = (el) => { if (io && !reduceMotion) io.observe(el); else el.classList.add('in'); };

  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 3200); }

  // ---------- shell ----------
  function buildShell() {
    document.querySelector('.hero-bg').style.setProperty('--hero-img', `url("${px(IMG.hero, 1920, 1100)}")`);
    const menu = $('#navMenu'); const wrap = $('#sections');
    for (const s of SECTIONS) {
      const li = h('li', { role: 'none' });
      li.innerHTML = `<a role="menuitem" href="#${s.id}" data-target="${s.id}"><span class="mi-icon" style="background-image:url('${px(s.img, 120, 120)}')"></span><span><span class="mi-title">${esc(s.menu)}</span><span class="mi-sub">${esc(s.sub)}</span></span><span class="mi-chg" data-chg="${s.id}"></span></a>`;
      menu.append(li);

      const sec = h('section', { class: `sec reveal${s.open ? ' open' : ''}`, id: s.id, 'aria-labelledby': `${s.id}-t` });
      sec.innerHTML = `
        <button class="sec-head" aria-expanded="${s.open ? 'true' : 'false'}" aria-controls="${s.id}-b" style="--img:url('${px(s.img)}');--fallback:${s.fb}">
          <span><p class="kicker">${esc(s.menu)}</p><h2 class="sec-title" id="${s.id}-t">${s.title}</h2><span class="sec-meta" data-meta></span></span>
          <span class="toggle" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M6 9l6 6 6-6"/></svg></span>
        </button>
        <div class="sec-body-wrap" id="${s.id}-b"><div class="sec-body"><div class="sec-inner" data-body><div class="empty">Loading…</div></div></div></div>`;
      wrap.append(sec);
      sec.querySelector('.sec-head').addEventListener('click', () => toggleSection(sec));
      observe(sec);
    }

    const dd = $('#navDropdown'); const btn = dd.querySelector('.dropdown-btn');
    const close = () => { dd.classList.remove('open'); btn.setAttribute('aria-expanded', 'false'); };
    btn.addEventListener('click', (e) => { e.stopPropagation(); const o = dd.classList.toggle('open'); btn.setAttribute('aria-expanded', String(o)); if (o) menu.querySelector('a')?.focus({ preventScroll: true }); });
    document.addEventListener('click', (e) => { if (!dd.contains(e.target)) close(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { close(); btn.focus(); }
      if (dd.classList.contains('open') && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        e.preventDefault(); const items = [...menu.querySelectorAll('a')]; const i = items.indexOf(document.activeElement);
        items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
      }
    });
    menu.addEventListener('click', (e) => {
      const a = e.target.closest('a[data-target]'); if (!a) return;
      e.preventDefault(); close();
      const sec = document.getElementById(a.dataset.target); if (!sec.classList.contains('open')) toggleSection(sec, true);
      sec.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
      history.replaceState(null, '', `#${a.dataset.target}`);
    });

    $('#themeBtn').addEventListener('click', () => {
      const t = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';
      document.documentElement.dataset.theme = t; try { localStorage.setItem('nmp-theme', t); } catch {}
      document.querySelector('meta[name=theme-color]').content = t === 'light' ? '#FCFAF6' : '#0E0E0F';
    });

    document.querySelectorAll('.hero .reveal').forEach(observe);
    if (location.hash) { const s = document.getElementById(location.hash.slice(1)); if (s?.classList.contains('sec') && !s.classList.contains('open')) toggleSection(s, true); }
  }

  function toggleSection(sec, force) {
    const open = force ?? !sec.classList.contains('open');
    sec.classList.toggle('open', open); sec.querySelector('.sec-head').setAttribute('aria-expanded', String(open));
    if (open) sec.querySelectorAll('[data-body] > *').forEach((el) => { el.classList.remove('in'); requestAnimationFrame(() => observe(el)); });
  }

  function setMeta(id, chips) {
    const el = document.querySelector(`#${id} [data-meta]`);
    if (!el) return;
    el.innerHTML = chips.filter(Boolean).map((c) => `<span class="chip ${c.cls || ''}">${esc(c.text)}</span>`).join('');
  }
  const asOfChip = (s, prefix = 'As of') => (s ? { text: `${prefix} ${s}` } : null);

  // ---------- hero ----------
  function renderHero(d) {
    const st = d.status || {};
    const gen = new Date(d.generatedAt);
    const pull = parseTime(st.lastPull) || parseTime(st.sheetTime);
    const latest = pull && pull <= Date.now() + 60_000 ? pull : gen;
    $('#stampTime').textContent = `${timeEAT(latest)} EAT · ${dateEAT(latest)}`;
    const ageMin = (Date.now() - gen.getTime()) / 60000;
    const stale = ageMin > 40;
    $('#stamp').classList.toggle('stale', stale);
    $('#stampSub').textContent = `NSE feed ${st.feed ? st.feed.toLowerCase() : 'n/a'} · snapshot built ${timeEAT(gen)} EAT (${ago(gen)})${stale ? ' · waiting for the next update' : ''}`;
    $('#footStamp').textContent = `Snapshot ${dateEAT(gen)}, ${timeEAT(gen)} EAT. Page checks for new data every minute.`;

    // live pill
    const pill = $('#livePill'); const ds = (st.dayStatus || '').toUpperCase();
    pill.className = 'live-pill ' + (/OPEN/.test(ds) ? 'open' : /PRE|AUCTION|OPENING/.test((st.session || '').toUpperCase()) ? 'pre' : 'closed');
    pill.querySelector('.live-text').textContent = /OPEN/.test(ds) ? 'NSE open' : ds ? 'NSE closed' : 'NSE status n/a';
    pill.title = [st.dayStatus, st.session, st.reason].filter(Boolean).join(' · ');

    // KPIs
    const eq = d.sections.equities?.rows || [];
    const v = eq.map((r) => r.pct).filter(isNum);
    const adv = v.filter((x) => x > 0).length, dec = v.filter((x) => x < 0).length;
    const ew = v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
    const idx = d.sections.indices?.rows || [];
    const find = (list, re) => (list || []).find((q) => re.test(`${q.name} ${q.symbol || ''}`));
    const brent = find(d.sections.commodities?.quotes, /brent|BZ=F/i);
    const gold = find(d.sections.commodities?.quotes, /^gold|GC=F/i);
    const btc = find(d.sections.crypto?.quotes, /bitcoin|BTC/i);
    const usd = (d.sections.macro?.rows || []).find((r) => /USD\/KES/i.test(r.name));
    const spx = find(d.sections.global?.quotes, /S&P 500|\^GSPC|\.SPX/i);
    const kpis = [
      idx[0] && { name: idx[0].name, val: idx[0].level, chg: idx[0].pct, asof: `Close ${idx[0].asOf || ''}`, spark: idx[0].h },
      v.length && { name: 'Breadth', html: `<span class="up">${adv}▲</span> <span class="down">${dec}▼</span>`, chg: null, sub: `Avg move ${pct(ew)}`, subCls: cls(ew), asof: `${v.length} counters` },
      usd && { name: 'USD/KES', val: usd.value, asof: `CBK ${usd.asOf}` },
      brent && { name: 'Brent', val: brent.price, chg: brent.pct, asof: 'USD/bbl', spark: brent.spark },
      gold && { name: 'Gold', val: gold.price, chg: gold.pct, asof: 'USD/oz', spark: gold.spark },
      btc && { name: 'Bitcoin', val: btc.price, chg: btc.pct, asof: 'USD · 24h', spark: btc.spark, dec: 0 },
      spx && { name: 'S&P 500', val: spx.price, chg: spx.pct, asof: 'Index', spark: spx.spark },
    ].filter(Boolean);
    const wrap = $('#kpis');
    if (wrap.children.length !== kpis.length) wrap.innerHTML = kpis.map((_, i) => `<div class="kpi" style="--i:${i}"><div class="k-name"></div><div class="k-val"></div><div class="k-chg"></div><div class="k-asof"></div><div class="k-spark"></div></div>`).join('');
    kpis.forEach((k, i) => {
      const el = wrap.children[i];
      el.querySelector('.k-name').textContent = k.name;
      const val = el.querySelector('.k-val');
      if (k.html) val.innerHTML = k.html; else countUp(val, k.val, k.dec);
      const c = el.querySelector('.k-chg');
      if (k.sub) { c.className = `k-chg ${k.subCls || ''}`; c.textContent = k.sub; }
      else { c.className = `k-chg ${cls(k.chg)}`; c.textContent = isNum(k.chg) ? `${arrow(k.chg)} ${pct(k.chg)}` : ''; }
      el.querySelector('.k-asof').textContent = k.asof || '';
      el.querySelector('.k-spark').innerHTML = spark(k.spark, { w: 70, h: 26 });
    });

    // ticker tape
    const items = eq.filter((r) => isNum(r.p)).map((r) => `<span class="tape-item"><b>${esc(r.s)}</b>${fmt(r.p)} <span class="${cls(r.pct)}">${arrow(r.pct)} ${pct(r.pct)}</span></span>`).join('');
    const tape = $('#tape');
    if (items) { tape.innerHTML = items + items; tape.style.setProperty('--tape-dur', `${Math.max(40, eq.length * 2.2)}s`); }
    else tape.innerHTML = '<span class="tape-item muted">NSE prices appear here once the sheet feed is connected.</span>';
  }

  // ---------- equities ----------
  const eqState = { q: '', sector: 'All', sort: 'pct', dir: -1, view: 'table' };
  let prevPrices = new Map();

  function renderEquities(el, d) {
    const S = d.sections.equities;
    if (!S?.rows?.length) { el.innerHTML = `<div class="empty">No NSE prices in this snapshot yet.</div>`; setMeta('equities', [{ text: 'Waiting for data', cls: 'warn' }]); return; }
    setMeta('equities', [asOfChip(S.asOf, 'Prices'), { text: S.source }, S.stale && { text: 'Stale copy', cls: 'warn' }, S.fundamentalsAsOf && { text: `Fundamentals ${S.fundamentalsAsOf}` }]);
    const rows = S.rows;
    const sectors = ['All', ...[...new Set(rows.map((r) => r.sec))].sort()];
    if (!el.querySelector('.controls')) {
      el.innerHTML = `
        <div class="movers"></div>
        <div class="controls">
          <input class="input" type="search" placeholder="Search ticker…" aria-label="Search ticker">
          <select class="select" aria-label="Filter by sector"></select>
          <div class="seg" role="tablist" aria-label="View"><button data-v="table" class="on">Table</button><button data-v="heat">Heatmap</button></div>
        </div>
        <div class="eq-view"></div>`;
      el.querySelector('.input').addEventListener('input', (e) => { eqState.q = e.target.value.trim().toUpperCase(); drawEq(); });
      el.querySelector('.select').addEventListener('change', (e) => { eqState.sector = e.target.value; drawEq(); });
      el.querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => { eqState.view = b.dataset.v; el.querySelectorAll('.seg button').forEach((x) => x.classList.toggle('on', x === b)); drawEq(); }));
    }
    const sel = el.querySelector('.select');
    sel.innerHTML = sectors.map((s) => `<option ${s === eqState.sector ? 'selected' : ''}>${esc(s)}</option>`).join('');

    // movers
    const withPct = rows.filter((r) => isNum(r.pct));
    const g = [...withPct].sort((a, b) => b.pct - a.pct).slice(0, 5).filter((r) => r.pct > 0);
    const l = [...withPct].sort((a, b) => a.pct - b.pct).slice(0, 5).filter((r) => r.pct < 0);
    const maxAbs = Math.max(1, ...withPct.map((r) => Math.abs(r.pct)));
    const mv = (r) => `<div class="mover"><span class="bar" style="--w:${(Math.abs(r.pct) / maxAbs).toFixed(3)};width:100%;background:${r.pct >= 0 ? 'var(--up-bg)' : 'var(--down-bg)'}"></span><b>${esc(r.s)}</b><span class="nm">${esc(r.sec)} · ${fmt(r.p)}</span><span class="pc ${cls(r.pct)}">${pct(r.pct)}</span></div>`;
    const movers = el.querySelector('.movers');
    movers.innerHTML = `<div class="mover-col"><h4>Top gainers</h4>${g.map(mv).join('') || '<div class="muted small">No gainers</div>'}</div><div class="mover-col"><h4>Top losers</h4>${l.map(mv).join('') || '<div class="muted small">No losers</div>'}</div>`;
    observe(movers);

    function drawEq() {
      const view = el.querySelector('.eq-view');
      let list = rows.filter((r) => (eqState.sector === 'All' || r.sec === eqState.sector) && (!eqState.q || r.s.includes(eqState.q)));
      if (eqState.view === 'heat') { view.innerHTML = heatmap(list); view.classList.remove('in'); observe(view); return; }
      const key = eqState.sort; const dir = eqState.dir;
      list = [...list].sort((a, b) => { const x = a[key], y = b[key]; if (typeof x === 'string' || typeof y === 'string') return dir * String(x ?? '').localeCompare(String(y ?? '')); return dir * ((isNum(x) ? x : -Infinity) - (isNum(y) ? y : -Infinity)); });
      const cols = [['s', 'Ticker', 'l'], ['sec', 'Sector', 'l hide-sm'], ['p', 'Price'], ['c', 'Chg', 'hide-sm'], ['pct', '% Chg'], ['h', `${(S.histDates || []).length || ''}D trend`, 'hide-sm nosort'], ['mc', 'Mkt cap', 'hide-sm'], ['pe', 'P/E', 'hide-sm'], ['dy', 'Div yld', 'hide-sm']];
      const th = cols.map(([k, t, c = '']) => `<th class="${c}" data-k="${k}" ${k === key ? `aria-sort="${dir > 0 ? 'ascending' : 'descending'}"` : ''} scope="col">${t}</th>`).join('');
      const tr = list.map((r) => {
        const old = prevPrices.get(r.s); const fl = isNum(old) && isNum(r.p) && old !== r.p ? (r.p > old ? 'flash-up' : 'flash-down') : '';
        return `<tr class="${fl}"><td class="sym l">${esc(r.s)}</td><td class="sec l hide-sm">${esc(r.sec)}</td><td>${fmt(r.p)}</td><td class="hide-sm ${cls(r.c)}">${isNum(r.c) ? (r.c > 0 ? '+' : '') + fmt(r.c, 2) : '—'}</td><td><span class="pct-pill ${cls(r.pct)}">${pct(r.pct)}</span></td><td class="hide-sm">${spark(r.h, { w: 90, h: 24, area: false })}</td><td class="hide-sm">${big(r.mc)}</td><td class="hide-sm">${fmt(r.pe, 1)}</td><td class="hide-sm">${isNum(r.dy) ? fmt(r.dy, 1) + '%' : '—'}</td></tr>`;
      }).join('');
      view.innerHTML = `<div class="table-wrap"><table class="data"><thead><tr>${th}</tr></thead><tbody>${tr || `<tr><td colspan="9" class="l muted">No match</td></tr>`}</tbody></table></div><p class="muted small">Market cap, P/E and dividend yield come from Refinitiv and update when the laptop bridge runs. Trend uses daily closes from the sheet's Hist_Price tab.</p>`;
      view.querySelectorAll('th[data-k]').forEach((t) => { if (t.classList.contains('nosort')) return; t.addEventListener('click', () => { const k = t.dataset.k; eqState.dir = eqState.sort === k ? -eqState.dir : (k === 's' || k === 'sec' ? 1 : -1); eqState.sort = k; drawEq(); }); });
      view.classList.add('in');
    }
    drawEq();
    prevPrices = new Map(rows.map((r) => [r.s, r.p]));
  }

  function heatColor(p) {
    if (!isNum(p)) return '#3a3a40';
    const a = Math.min(1, Math.abs(p) / 5);
    return p > 0 ? `rgba(63,182,139,${0.25 + a * 0.75})` : p < 0 ? `rgba(229,83,75,${0.25 + a * 0.75})` : '#4a4740';
  }
  function heatmap(list) {
    const by = {}; list.forEach((r) => (by[r.sec] ||= []).push(r));
    const secs = Object.entries(by).sort((a, b) => (sum(b[1], 'mc') - sum(a[1], 'mc')) || b[1].length - a[1].length);
    let i = 0;
    return `<div class="heat">${secs.map(([s, rs]) => {
      const avg = mean(rs.map((r) => r.pct));
      rs.sort((a, b) => (b.mc || 0) - (a.mc || 0));
      const maxMc = Math.max(...rs.map((r) => r.mc || 0), 1);
      return `<div class="heat-sector"><h4><span>${esc(s)}</span><span class="${cls(avg)}">${pct(avg)}</span></h4><div class="heat-grid">${rs.map((r) => `<div class="tile" title="${esc(r.s)} ${fmt(r.p)} (${pct(r.pct)})" style="--i:${i++};background:${heatColor(r.pct)};--basis:${Math.round(70 + 140 * Math.sqrt((r.mc || 0) / maxMc))}px"><b>${esc(r.s)}</b><span>${pct(r.pct)}</span></div>`).join('')}</div></div>`;
    }).join('')}</div><p class="muted small">Tile size follows market cap where known; colour shows today's move (full colour at ±5%).</p>`;
  }
  const sum = (a, k) => a.reduce((s, r) => s + (isNum(r[k]) ? r[k] : 0), 0);
  const mean = (a) => { const v = a.filter(isNum); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null; };

  // ---------- indices ----------
  function renderIndices(el, d) {
    const S = d.sections.indices; const intr = d.intraday;
    const parts = [];
    if (S?.rows?.length) {
      setMeta('indices', [asOfChip(S.asOf, 'Close'), { text: S.source }, S.stale && { text: 'Stale copy', cls: 'warn' }]);
      parts.push(`<div class="cards">${S.rows.map((r) => `<div class="card"><div class="c-top"><span class="c-name">${esc(r.name)}</span><span class="c-sym">${esc(r.ric || '')}</span></div><div class="c-val">${fmt(r.level)}</div><div class="c-row ${cls(r.pct)}">${arrow(r.pct)} ${pct(r.pct)}</div>${spark(r.h, { w: 220, h: 40 })}<div class="c-foot">Close date ${esc(r.asOf || '—')}</div></div>`).join('')}</div>`);
    } else { setMeta('indices', [{ text: 'Index levels unavailable', cls: 'warn' }]); }
    if (intr?.points?.length > 1) parts.push(breadthChart(intr));
    else {
      const eq = d.sections.equities?.rows || [];
      parts.push(`<div class="chart-card"><h4>Intraday breadth</h4><p class="muted small">The intraday line builds up through the trading day, one point each time the site refreshes during market hours.${eq.length ? ` Right now: ${eq.filter((r) => r.pct > 0).length} up, ${eq.filter((r) => r.pct < 0).length} down.` : ''}</p></div>`);
    }
    parts.push(`<p class="muted small">Refinitiv only provides NSE index levels at the end of the day, so these show the latest official close.</p>`);
    el.innerHTML = parts.join('');
    observe(el.firstElementChild || el);
    el.querySelectorAll('.chart-card').forEach(observe);
    el.querySelectorAll('.cards').forEach(observe);
  }

  function breadthChart(intr) {
    const P = intr.points; const W = 720, H = 220, L = 38, R = 10, T = 12, B = 26;
    const xs = (i) => L + (i / Math.max(1, P.length - 1)) * (W - L - R);
    const ev = P.map((p) => p.ew); const lo = Math.min(0, ...ev), hi = Math.max(0, ...ev); const pad = (hi - lo) * 0.15 || 0.2;
    const y0 = lo - pad, y1 = hi + pad; const ys = (v) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
    const line = P.map((p, i) => `${i ? 'L' : 'M'}${xs(i).toFixed(1)},${ys(p.ew).toFixed(1)}`).join('');
    const maxN = Math.max(...P.map((p) => p.adv + p.dec + p.unch), 1);
    const bw = Math.max(2, (W - L - R) / P.length * 0.6);
    const bars = P.map((p, i) => { const ha = (p.adv / maxN) * 40; return `<rect x="${(xs(i) - bw / 2).toFixed(1)}" y="${H - B - ha}" width="${bw.toFixed(1)}" height="${ha}" fill="var(--up)" opacity=".35"/>`; }).join('');
    const ticks = [y0 + pad, 0, y1 - pad].filter((v, i, a) => a.indexOf(v) === i).map((v) => `<line class="grid" x1="${L}" x2="${W - R}" y1="${ys(v)}" y2="${ys(v)}"/><text x="${L - 6}" y="${ys(v) + 3}" text-anchor="end">${v.toFixed(2)}%</text>`).join('');
    const lab = (i) => { const t = String(P[i].t).match(/\d{1,2}:\d{2}/)?.[0] || ''; return `<text x="${xs(i)}" y="${H - 8}" text-anchor="middle">${t}</text>`; };
    let len = 0; for (let i = 1; i < P.length; i++) len += Math.hypot(xs(i) - xs(i - 1), ys(P[i].ew) - ys(P[i - 1].ew));
    const last = P[P.length - 1];
    const c = last.ew >= 0 ? 'var(--up)' : 'var(--down)';
    return `<div class="chart-card"><h4>Intraday breadth · ${esc(intr.day)}</h4><p class="muted small">Line: equal-weighted average move of all counters. Bars: advancers at each update. Latest ${esc(last.t)}: <span class="up">${last.adv} up</span>, <span class="down">${last.dec} down</span>, ${last.unch} flat.</p>
      <svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Intraday average change">${ticks}<line class="zero" x1="${L}" x2="${W - R}" y1="${ys(0)}" y2="${ys(0)}"/>${bars}<path class="area" d="${line}L${xs(P.length - 1)},${ys(0)}L${xs(0)},${ys(0)}Z" fill="${c}"/><path class="line" d="${line}" stroke="${c}" style="--len:${Math.ceil(len)}"/>${lab(0)}${P.length > 2 ? lab(Math.floor(P.length / 2)) : ''}${lab(P.length - 1)}</svg></div>`;
  }

  // ---------- sectors ----------
  function renderSectors(el, d) {
    const rows = d.sections.equities?.rows || [];
    if (!rows.length) { el.innerHTML = '<div class="empty">Sector view needs NSE prices.</div>'; setMeta('sectors', [{ text: 'Waiting for data', cls: 'warn' }]); return; }
    setMeta('sectors', [asOfChip(d.sections.equities.asOf, 'Prices'), { text: 'Sector map from the Sectors tab' }]);
    const by = {}; rows.forEach((r) => (by[r.sec] ||= []).push(r));
    const list = Object.entries(by).map(([s, rs]) => ({ s, n: rs.length, avg: mean(rs.map((r) => r.pct)), adv: rs.filter((r) => r.pct > 0).length, dec: rs.filter((r) => r.pct < 0).length, best: [...rs].sort((a, b) => (b.pct ?? -1e9) - (a.pct ?? -1e9))[0] })).sort((a, b) => (b.avg ?? -1e9) - (a.avg ?? -1e9));
    const m = Math.max(0.5, ...list.map((x) => Math.abs(x.avg || 0)));
    el.innerHTML = `<div class="bars">${list.map((x) => {
      const w = (Math.abs(x.avg || 0) / m) * 50; const left = x.avg >= 0 ? 50 : 50 - w;
      return `<div class="bar-row"><span class="lbl">${esc(x.s)}<small>${x.n} counters · ${x.adv}▲ ${x.dec}▼${x.best ? ` · best ${esc(x.best.s)}` : ''}</small></span><span class="track"><span class="fill" style="left:${left}%;width:${w}%;background:${x.avg >= 0 ? 'var(--up)' : 'var(--down)'};transform-origin:${x.avg >= 0 ? 'left' : 'right'}"></span></span><span class="meta ${cls(x.avg)}">${pct(x.avg)}</span></div>`;
    }).join('')}</div><p class="muted small">Equal-weighted: each counter counts once, whatever its size. "Unclassified" means the ticker is missing from the sheet's Sectors tab.</p>`;
    observe(el.firstElementChild);
  }

  // ---------- generic quotes (global / commodities / crypto / fx) ----------
  function renderQuotes(el, S, { kind }) {
    if (!S?.quotes?.length) { el.innerHTML = `<div class="empty">No ${kind} data in this snapshot yet.</div>`; setMeta(kind, [{ text: 'Waiting for data', cls: 'warn' }]); return; }
    const times = S.quotes.map((q) => parseTime(q.time)).filter(Boolean).sort((a, b) => b - a);
    setMeta(kind, [times[0] && { text: `Latest ${timeEAT(times[0])} EAT, ${fmtEAT(times[0], { day: 'numeric', month: 'short' })}` }, { text: S.source }, S.stale && { text: 'Stale copy', cls: 'warn' }, kind === 'crypto' && { text: '24/7', cls: 'accent' }]);
    const groups = {}; S.quotes.forEach((q) => (groups[q.group || ''] ||= []).push(q));
    const card = (q, showGroup) => {
      const t = parseTime(q.time);
      const cur = q.currency && !/usd/i.test(q.currency) ? ` ${q.currency}` : '';
      const unit = q.unit || (kind === 'crypto' ? 'USD' : cur.trim());
      return `<div class="card">${showGroup && q.group ? `<p class="kicker" style="margin:0 0 4px">${esc(q.group)}</p>` : ''}<div class="c-top"><span class="c-name">${q.image ? `<img class="coin" src="${esc(q.image)}" alt="" loading="lazy">` : ''}${esc(q.name)}</span><span class="c-sym">${esc(q.symbol || '')}</span></div>
        <div class="c-val">${fmt(q.price, kind === 'crypto' && q.price >= 1000 ? 0 : undefined)}<span class="c-unit">${esc(unit || '')}</span></div>
        <div class="c-row"><span class="${cls(q.pct)}">${arrow(q.pct)} ${pct(q.pct)}${kind === 'crypto' ? ' 24h' : ''}</span>${isNum(q.pct7d) ? `<span class="${cls(q.pct7d)}">7D ${pct(q.pct7d)}</span>` : ''}${isNum(q.ytd) ? `<span class="${cls(q.ytd)}">YTD ${pct(q.ytd)}</span>` : ''}</div>
        ${spark(q.spark, { w: 220, h: 40 })}
        <div class="c-foot">${[isNum(q.kes) ? `KES ${fmt(q.kes, q.kes >= 1000 ? 0 : 2)}` : '', isNum(q.mcap) ? `Mkt cap ${big(q.mcap, '$')}` : '', t ? `${timeEAT(t)} EAT` : (q.time ? esc(q.time) : ''), q.status && !/^ok$/i.test(q.status) ? esc(q.status) : ''].filter(Boolean).join(' · ')}</div></div>`;
    };
    const nG = Object.keys(groups).length;
    const useHeads = nG > 1 && S.quotes.length / nG >= 2.5; // otherwise show the group on each card
    const html = useHeads
      ? Object.entries(groups).map(([g, qs]) => `${g ? `<p class="group-title">${esc(g)}</p>` : ''}<div class="cards">${qs.map((q) => card(q)).join('')}</div>`).join('')
      : `<div class="cards">${S.quotes.map((q) => card(q, nG > 1)).join('')}</div>`;
    const extra = (S.tables || []).filter((t) => t.rows?.length).map((t) => `<details class="chart-card"><summary class="muted small" style="cursor:pointer">Full table: ${esc(t.name)} (${t.rows.length} rows)</summary><div class="table-wrap" style="margin-top:10px"><table class="data"><thead><tr>${t.headers.map((x, i) => `<th class="${i ? '' : 'l'}">${esc(x)}</th>`).join('')}</tr></thead><tbody>${t.rows.map((r) => `<tr>${r.map((c, i) => `<td class="${i ? '' : 'l'} ${/%/.test(t.headers[i]) ? cls(parseFloat(String(c).replace(/[^0-9.\-]/g, ''))) : ''}">${esc(String(c).length > 40 ? String(c).slice(0, 40) + '…' : c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`).join('');
    const credit = kind === 'crypto' && /coingecko/i.test(S.source) ? '<p class="muted small">Data: <a href="https://www.coingecko.com" rel="noopener">CoinGecko</a>.</p>' : '';
    el.innerHTML = html + extra + credit;
    el.querySelectorAll('.cards').forEach(observe);
  }

  // ---------- macro ----------
  function renderMacro(el, d) {
    const M = d.sections.macro; const fx = d.sections.fx;
    if (!M?.rows?.length && !fx?.quotes?.length) { el.innerHTML = '<div class="empty">No macro data in this snapshot yet.</div>'; return; }
    setMeta('macro', [M && { text: M.source }, M?.stale && { text: 'Stale copy', cls: 'warn' }]);
    const rates = (M?.rows || []).filter((r) => /%/.test(r.name)); const fxr = (M?.rows || []).filter((r) => !/%/.test(r.name));
    const card = (r) => `<div class="card"><div class="c-top"><span class="c-name">${esc(r.name.replace(/\s*\(%\)/, ''))}</span></div><div class="c-val">${fmt(r.value, /%/.test(r.name) ? 2 : 2)}${/%/.test(r.name) ? '<span class="c-unit">%</span>' : ''}</div><div class="c-foot">As of ${esc(r.asOf || '—')}</div></div>`;
    let html = '';
    if (rates.length) html += `<p class="group-title">Rates & inflation (CBK)</p><div class="cards">${rates.map(card).join('')}</div>`;
    if (fxr.length) html += `<p class="group-title">Kenya shilling (CBK indicative)</p><div class="cards">${fxr.map(card).join('')}</div>`;
    el.innerHTML = html; el.querySelectorAll('.cards').forEach(observe);
    if (fx?.quotes?.length) { const box = h('div'); el.append(box); renderQuotes(box, fx, { kind: 'macro-fx' }); }
  }

  // ---------- menu change badges ----------
  function renderMenuBadges(d) {
    const set = (id, v) => { const e = document.querySelector(`[data-chg="${id}"]`); if (e) { e.className = `mi-chg ${cls(v)}`; e.textContent = isNum(v) ? pct(v) : ''; } };
    set('equities', mean((d.sections.equities?.rows || []).map((r) => r.pct)));
    set('indices', d.sections.indices?.rows?.[0]?.pct);
    set('global', mean((d.sections.global?.quotes || []).map((q) => q.pct)));
    set('commodities', (d.sections.commodities?.quotes || []).find((q) => /brent/i.test(q.name))?.pct);
    set('crypto', (d.sections.crypto?.quotes || []).find((q) => /bitcoin|btc/i.test(q.name))?.pct);
  }

  function renderSources(d) {
    const s = new Set(); Object.values(d.sections).forEach((x) => x?.source && s.add(x.source));
    $('#sourcesList').textContent = [...s].join(' · ') || '—';
  }

  // ---------- load loop ----------
  let lastGen = null;
  async function load(first) {
    let d;
    try {
      const r = await fetch(`${DATA_URL}?t=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      d = await r.json();
    } catch (e) {
      if (first) { $('#stampSub').textContent = 'Could not load data yet. Retrying every minute.'; document.querySelectorAll('[data-body]').forEach((b) => (b.innerHTML = '<div class="empty">No data yet.</div>')); }
      return;
    }
    if (d.generatedAt === lastGen) { renderHero(d); return; }
    const changed = lastGen !== null; lastGen = d.generatedAt;
    d.sections ||= {};
    renderHero(d); renderMenuBadges(d); renderSources(d);
    for (const s of SECTIONS) {
      const body = document.querySelector(`#${s.id} [data-body]`);
      try { s.render(body, d); } catch (e) { console.error(s.id, e); body.innerHTML = `<div class="empty">Could not draw this section.</div>`; }
    }
    if (changed) toast(`Updated · ${timeEAT(new Date(d.generatedAt))} EAT`);
  }

  buildShell();
  load(true);
  setInterval(() => { if (!document.hidden) load(false); }, REFRESH_MS);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) load(false); });
})();
