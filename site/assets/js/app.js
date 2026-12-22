/* Market Pulse — renders data/latest.json (built every few minutes by GitHub Actions). */
(() => {
  'use strict';

  const CFG = window.MP_CONFIG || {};
  // The Cloudflare copy has no data folder of its own: it reads the snapshot GitHub Pages publishes.
  const DATA_BASE = /^https:\/\//.test(CFG.dataBase || '') ? CFG.dataBase.replace(/\/?$/, '/') : '';
  const DATA_URL = `${DATA_BASE}data/latest.json`;
  const NEWS_URL = `${DATA_BASE}data/news.json`;
  const WORLD_URL = 'assets/data/world.json';
  const REFRESH_MS = 60_000;
  const LIVE_MS = 30_000; // Apps Script live feed (when configured)
  const TZ = 'Africa/Nairobi';
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const px = (id, w = 1600, h = 520) => `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=${w}&h=${h}&fit=crop`;
  const IMG = { hero: 9833516, equities: 29069329, indices: 9833513, sectors: 15496531, global: 30596237, commodities: 38938041, gold: 321452, coffee: 30837715, crypto: 29968366, macro: 9833516, news: 15496531, history: 9833513 };
  // fallback pictures for headlines that arrive without one (Google News items)
  const NEWS_IMG = { 'Kenya markets': [29069329, 9833513], 'Kenya business': [9833516, 15496531], 'Fixed income': [9833513], 'Global markets': [30596237], 'Commodities': [38938041, 321452, 30837715], 'Crypto': [29968366] };

  const SECTIONS = [
    { id: 'equities', title: 'NSE <em>equities</em>', menu: 'NSE equities', sub: 'Every counter, live prices, heatmap', img: IMG.equities, fb: 'linear-gradient(120deg,#3a1d0c,#141416)', render: renderEquities, open: true },
    { id: 'indices', title: 'NSE <em>indices</em> & breadth', menu: 'Indices & breadth', sub: 'NASI, NSE 20/25/10, intraday breadth', img: IMG.indices, fb: 'linear-gradient(120deg,#2b2013,#141416)', render: renderIndices },
    { id: 'sectors', title: 'Sector <em>performance</em>', menu: 'Sectors', sub: 'Equal-weighted moves by sector', img: IMG.sectors, fb: 'linear-gradient(120deg,#1f2a22,#141416)', render: renderSectors },
    { id: 'history', title: 'Historical <em>prices</em>', menu: 'Historical prices', sub: 'Daily closes since 2010 · filter and download', img: IMG.history, fb: 'linear-gradient(120deg,#22180e,#141416)', render: (el) => window.MPHistory?.render(el, { setMeta, toast, updChip: (x) => updChip(x, TIP.history), updLine: (x) => updLine(x, TIP.history) }) },
    { id: 'news', title: 'Market <em>news</em>', menu: 'News', sub: 'Kenya, fixed income, global, commodities, crypto', img: IMG.news, fb: 'linear-gradient(120deg,#2a1a10,#141416)', render: renderNews },
    { id: 'global', title: 'Global <em>markets</em>', menu: 'Global markets', sub: 'World map: tap a country for its market', img: IMG.global, fb: 'linear-gradient(120deg,#0e1a2e,#141416)', render: renderGlobal },
    { id: 'commodities', title: 'Oil & <em>commodities</em>', menu: 'Oil & commodities', sub: 'Brent, WTI, gold, coffee and more', img: IMG.commodities, fb: 'linear-gradient(120deg,#3b1d08,#141416)', render: (el, d) => renderQuotes(el, d.sections.commodities, { kind: 'commodities' }) },
    { id: 'crypto', title: 'Crypto<em>currencies</em>', menu: 'Crypto', sub: 'Top coins, 24/7', img: IMG.crypto, fb: 'linear-gradient(120deg,#2d230a,#141416)', render: (el, d) => renderQuotes(el, d.sections.crypto, { kind: 'crypto' }) },
    { id: 'fixed', title: 'Fixed <em>income</em>', menu: 'Fixed income', sub: 'T-bills, bond yields, yield curve', img: IMG.indices, fb: 'linear-gradient(120deg,#13202a,#141416)', render: renderFixed },
    { id: 'macro', title: 'Macro & <em>FX</em>', menu: 'Macro & FX', sub: 'CBK rates, inflation, GDP, trade, shilling', img: IMG.macro, fb: 'linear-gradient(120deg,#1b1b2b,#141416)', render: renderMacro },
  ];

  // ---------- utils ----------
  const $ = (s, r = document) => r.querySelector(s);
  const h = (tag, attrs = {}, html = '') => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (v === undefined || v === null || v === false) continue; if (k === 'class') e.className = v; else if (k === 'style') e.style.cssText = v; else e.setAttribute(k, v); } if (html) e.innerHTML = html; return e; };
  const logo = (sym, size) => window.MPLogos?.logo(sym, size) || '';
  const coName = (sym) => window.MPLogos?.name(sym) || '';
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
  // "2026-12-08" -> "8 Dec 2026", "2026-11" -> "Nov 2026", "2026-12-11 14:05" -> "11 Dec 2026, 14:05"; anything else unchanged
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function prettyDate(x) {
    const str = String(x ?? '').trim();
    let m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{1,2}:\d{2}))?/.exec(str);
    if (m) return `${+m[3]} ${MONTHS[+m[2] - 1]} ${m[1]}${m[4] && m[4] !== '0:00' && m[4] !== '00:00' ? `, ${m[4]}` : ''}`;
    m = /^(\d{4})-(\d{2})$/.exec(str);
    if (m) return `${MONTHS[+m[2] - 1]} ${m[1]}`;
    return str;
  }
  function ago(d) {
    const s = Math.round((Date.now() - d.getTime()) / 1000);
    if (s < 45) return 'just now'; if (s < 3600) return `${Math.round(s / 60)} min ago`;
    if (s < 86400) return `${Math.round(s / 3600)} h ago`; return `${Math.round(s / 86400)} d ago`;
  }

  // Per-table "updated at" stamp: DD/MM/YYYY; HH:MM:SS EAT. Each section's updatedAt is the time its
  // source last wrote the data (or, where the source keeps no time, when the site last read it).
  const UPD_FMT = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  function updText(x) {
    const d = parseTime(x); if (!d || isNaN(d)) return '';
    const p = Object.fromEntries(UPD_FMT.formatToParts(d).map((q) => [q.type, q.value]));
    return `${p.day}/${p.month}/${p.year}; ${p.hour}:${p.minute}:${p.second} EAT`;
  }
  const firstTime = (...xs) => xs.find((x) => parseTime(x)) || null;
  const updChip = (x, tip) => { const t = updText(x); return t ? { text: `Updated at ${t}`, title: tip, cls: 'upd-chip' } : null; };
  function updLine(x, tip) {
    const d = parseTime(x); const t = updText(x); if (!t) return '';
    return `<p class="upd" title="${esc(tip || '')}"><span class="upd-dot" aria-hidden="true"></span>Updated at ${t}<span class="upd-ago" data-ago="${d.getTime()}"> · ${ago(d)}</span></p>`;
  }
  const tickAgo = () => document.querySelectorAll('.upd-ago[data-ago]').forEach((e) => { e.textContent = ` · ${ago(new Date(+e.dataset.ago))}`; });
  const TIP = {
    equities: 'When prices were last pulled from AIB DigiTrader into the sheet',
    indices: 'When the newest index close was last read from nse.co.ke or the sheet. The NSE publishes index levels once a day, after the close.',
    breadth: 'Time of the latest DigiTrader pull in this intraday series',
    world: 'When the site last fetched these quotes from Yahoo Finance (quotes themselves can be delayed)',
    sheetTab: 'When the sheet script last refreshed this table (its Last Updated column)',
    cbk: 'When the site last read this from the Central Bank of Kenya statistics. CBK publishes on its own schedule; the dates on the cards are the data dates.',
    sheetMacro: "When the site last read the Dashboard's CBK block in the sheet",
    cbkFx: "When the site last read the sheet's CBK_FX tab (CBK publishes one rate per business day)",
    yahoo: 'When the site last fetched these quotes from Yahoo Finance (quotes themselves can be delayed)',
    news: 'When the headline list was last rebuilt from the news feeds',
    history: 'When the historical price files were last rebuilt from the sheet',
  };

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

    // personal portfolio (opens its own private view, see portfolio.js)
    const pli = h('li', { role: 'none' });
    pli.innerHTML = `<a role="menuitem" href="#portfolio" class="mi-pf"><span class="mi-icon pf-mi" aria-hidden="true"></span><span><span class="mi-title">My portfolio</span><span class="mi-sub">Private: sign in to track your holdings &amp; P/L</span></span><span class="mi-chg"></span></a>`;
    menu.prepend(pli);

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
    el.innerHTML = chips.filter(Boolean).map((c) => `<span class="chip ${c.cls || ''}"${c.title ? ` title="${esc(c.title)}"` : ''}>${esc(c.text)}</span>`).join('');
  }
  const asOfChip = (s, prefix = 'As of') => (s ? { text: `${prefix} ${s}` } : null);

  // ---------- hero ----------
  function renderHero(d) {
    const st = d.status || {};
    const gen = new Date(d.generatedAt);
    const pull = parseTime(st.lastPull) || parseTime(st.sheetTime);
    const latest = pull && pull <= Date.now() + 60_000 ? pull : gen;
    $('#stampTime').textContent = `${timeEAT(latest)} EAT · ${dateEAT(latest)}`;
    const fresh = d.live && liveAt ? liveAt : gen; // live feed time when connected, else the snapshot build time
    const ageMin = (Date.now() - fresh.getTime()) / 60000;
    const stale = ageMin > 40;
    $('#stamp').classList.toggle('stale', stale);
    $('#stampSub').textContent = d.live && liveAt
      ? `Live from the sheet · checked ${timeEAT(liveAt)} EAT (${ago(liveAt)}) · NSE feed ${st.feed ? st.feed.toLowerCase() : 'n/a'}`
      : `NSE feed ${st.feed ? st.feed.toLowerCase() : 'n/a'} · snapshot built ${timeEAT(gen)} EAT (${ago(gen)})${stale ? ' · waiting for the next update' : ''}`;
    $('#footStamp').textContent = `Snapshot ${dateEAT(gen)}, ${timeEAT(gen)} EAT.${CFG.feedUrl ? ' NSE prices refresh live every 30 seconds.' : ' Page checks for new data every minute.'}`;

    // live pill follows the same clock as the countdown (sheet status only adds holidays)
    const pill = $('#livePill'); const S = nseSession(Date.now(), st);
    pill.className = 'live-pill ' + (S.state === 'open' ? 'open' : S.state === 'pre' ? 'pre' : 'closed');
    pill.querySelector('.live-text').textContent = S.state === 'open' ? 'NSE open' : S.holiday ? 'NSE holiday' : 'NSE closed';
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
      idx[0] && { name: idx[0].name, val: idx[0].level, chg: idx[0].pct, asof: `Close ${prettyDate(idx[0].asOf)}`, spark: idx[0].h },
      v.length && { name: 'Breadth', html: `<span class="up">${adv}▲</span> <span class="down">${dec}▼</span>`, chg: null, sub: `Avg move ${pct(ew)}`, subCls: cls(ew), asof: `${v.length} counters` },
      usd && { name: 'USD/KES', val: usd.value, asof: `CBK ${prettyDate(usd.asOf)}` },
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
    const items = eq.filter((r) => isNum(r.p)).map((r) => `<span class="tape-item">${logo(r.s, 16)}<b>${esc(r.s)}</b>${fmt(r.p)} <span class="${cls(r.pct)}">${arrow(r.pct)} ${pct(r.pct)}</span></span>`).join('');
    const tape = $('#tape');
    if (items) { tape.innerHTML = items + items; tape.style.setProperty('--tape-dur', `${Math.max(40, eq.length * 2.2)}s`); }
    else tape.innerHTML = '<span class="tape-item muted">NSE prices appear here once the sheet feed is connected.</span>';
  }

  // ---------- equities ----------
  const eqState = { q: '', sector: 'All', view: 'table' };
  let prevPrices = new Map();

  function renderEquities(el, d) {
    const S = d.sections.equities;
    if (!S?.rows?.length) { el.innerHTML = `<div class="empty">No NSE prices in this snapshot yet.</div>`; setMeta('equities', [{ text: 'Waiting for data', cls: 'warn' }]); return; }
    const eqUpd = firstTime(S.updatedAt, S.asOf);
    setMeta('equities', [updChip(eqUpd, TIP.equities), S.official ? { text: `Official close ${prettyDate(S.official.day)}`, title: 'Volume-weighted average price from the NSE daily price list' } : { text: 'Last trade', title: 'Official closes (volume-weighted averages) replace these about 40 minutes after the market closes' }, { text: S.source }, S.stale && { text: 'Stale copy', cls: 'warn' }, S.fundamentalsAsOf && { text: `Fundamentals ${S.fundamentalsAsOf}` }]);
    const rows = S.rows;
    const sectors = ['All', ...[...new Set(rows.map((r) => r.sec))].sort()];
    if (!el.querySelector('.controls')) {
      el.innerHTML = `
        <div data-upd></div>
        <div class="movers"></div>
        <div class="controls">
          <input class="input" type="search" placeholder="Search ticker or company…" aria-label="Search ticker or company">
          <select class="select" aria-label="Filter by sector"></select>
          <div class="seg" role="tablist" aria-label="View"><button data-v="table" class="on">Table</button><button data-v="heat">Heatmap</button></div>
        </div>
        <div class="eq-view"></div>`;
      el.querySelector('.input').addEventListener('input', (e) => { eqState.q = e.target.value.trim().toUpperCase(); drawEq(); });
      el.querySelector('.select').addEventListener('change', (e) => { eqState.sector = e.target.value; drawEq(); });
      el.querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => { eqState.view = b.dataset.v; el.querySelectorAll('.seg button').forEach((x) => x.classList.toggle('on', x === b)); drawEq(); }));
    }
    el.querySelector('[data-upd]').innerHTML = updLine(eqUpd, TIP.equities);
    const sel = el.querySelector('.select');
    sel.innerHTML = sectors.map((s) => `<option ${s === eqState.sector ? 'selected' : ''}>${esc(s)}</option>`).join('');

    // movers
    const withPct = rows.filter((r) => isNum(r.pct));
    const g = [...withPct].sort((a, b) => b.pct - a.pct).slice(0, 5).filter((r) => r.pct > 0);
    const l = [...withPct].sort((a, b) => a.pct - b.pct).slice(0, 5).filter((r) => r.pct < 0);
    const maxAbs = Math.max(1, ...withPct.map((r) => Math.abs(r.pct)));
    const mv = (r) => `<div class="mover"><span class="bar" style="--w:${(Math.abs(r.pct) / maxAbs).toFixed(3)};width:100%;background:${r.pct >= 0 ? 'var(--up-bg)' : 'var(--down-bg)'}"></span><span class="symcell">${logo(r.s, 22)}<b>${esc(r.s)}</b></span><span class="nm" title="${esc(coName(r.s))}">${esc(coName(r.s) || r.sec)} · ${fmt(r.p)}</span><span class="pc ${cls(r.pct)}">${pct(r.pct)}</span></div>`;
    const movers = el.querySelector('.movers');
    movers.innerHTML = `<div class="mover-col"><h4>Top gainers</h4>${g.map(mv).join('') || '<div class="muted small">No gainers</div>'}</div><div class="mover-col"><h4>Top losers</h4>${l.map(mv).join('') || '<div class="muted small">No losers</div>'}</div>`;
    observe(movers);

    function drawEq() {
      const view = el.querySelector('.eq-view');
      let list = rows.filter((r) => (eqState.sector === 'All' || r.sec === eqState.sector) && (!eqState.q || r.s.includes(eqState.q) || coName(r.s).toUpperCase().includes(eqState.q)));
      if (eqState.view === 'heat') { view.innerHTML = heatmap(list); view.classList.remove('in'); observe(view); return; }
      const cols = [['s', 'Ticker', 'l'], ['sec', 'Sector', 'l hide-sm'], ['p', 'Price'], ['c', 'Chg', 'hide-sm'], ['pct', '% Chg', '', 'desc'], ['h', `${(S.histDates || []).length || ''}D trend`, 'hide-sm nosort'], ['mc', 'Mkt cap', 'hide-sm'], ['pe', 'P/E', 'hide-sm'], ['dy', 'Div yld', 'hide-sm']];
      // sorting and the 10-row collapse come from tables.js (state survives the 30 s refresh)
      const th = cols.map(([k, t, c = '', def]) => `<th class="${c}" data-k="${k}"${def ? ` data-tx-default="${def}"` : ''} scope="col">${t}</th>`).join('');
      const tr = list.map((r) => {
        const old = prevPrices.get(r.s); const fl = isNum(old) && isNum(r.p) && old !== r.p ? (r.p > old ? 'flash-up' : 'flash-down') : '';
        return `<tr class="${fl}"><td class="sym l" data-sort="${esc(r.s)}"><span class="symcell" title="${esc(coName(r.s))}">${logo(r.s, 22)}${esc(r.s)}</span></td><td class="sec l hide-sm">${esc(r.sec)}</td><td${isNum(r.last) && S.official ? ` title="Last trade ${fmt(r.last)}"` : ''}>${fmt(r.p)}</td><td class="hide-sm ${cls(r.c)}">${isNum(r.c) ? (r.c > 0 ? '+' : '') + fmt(r.c, 2) : '—'}</td><td><span class="pct-pill ${cls(r.pct)}">${pct(r.pct)}</span></td><td class="hide-sm">${spark(r.h, { w: 90, h: 24, area: false })}</td><td class="hide-sm" data-sort="${isNum(r.mc) ? r.mc : ''}">${big(r.mc)}</td><td class="hide-sm">${fmt(r.pe, 1)}</td><td class="hide-sm">${isNum(r.dy) ? fmt(r.dy, 1) + '%' : '—'}</td></tr>`;
      }).join('');
      view.innerHTML = `<div class="table-wrap"><table class="data"><thead><tr>${th}</tr></thead><tbody>${tr || `<tr><td colspan="9" class="l muted">No match</td></tr>`}</tbody></table></div><p class="muted small">Market cap, P/E and dividend yield come from Refinitiv and update when the laptop bridge runs. Trend uses daily closes from the sheet's Hist_Price tab.</p>`;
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
      return `<div class="heat-sector"><h4><span>${esc(s)}</span><span class="${cls(avg)}">${pct(avg)}</span></h4><div class="heat-grid">${rs.map((r) => `<div class="tile" title="${esc(coName(r.s) || r.s)} ${fmt(r.p)} (${pct(r.pct)})" style="--i:${i++};background:${heatColor(r.pct)};--basis:${Math.round(70 + 140 * Math.sqrt((r.mc || 0) / maxMc))}px">${logo(r.s, 18)}<b>${esc(r.s)}</b><span>${pct(r.pct)}</span></div>`).join('')}</div></div>`;
    }).join('')}</div><p class="muted small">Tile size follows market cap where known; colour shows today's move (full colour at ±5%).</p>`;
  }
  const sum = (a, k) => a.reduce((s, r) => s + (isNum(r[k]) ? r[k] : 0), 0);
  const mean = (a) => { const v = a.filter(isNum); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null; };

  // ---------- indices ----------
  function renderIndices(el, d) {
    const S = d.sections.indices; const intr = d.intraday;
    const parts = [];
    if (S?.rows?.length) {
      const iu = firstTime(S.updatedAt, d.generatedAt);
      setMeta('indices', [updChip(iu, TIP.indices), asOfChip(prettyDate(S.asOf), 'Close'), { text: S.source }, S.stale && { text: 'Stale copy', cls: 'warn' }]);
      parts.push(updLine(iu, TIP.indices));
      parts.push(`<div class="cards">${S.rows.map((r) => `<div class="card"><div class="c-top"><span class="c-name">${esc(r.name)}</span><span class="c-sym">${esc(r.ric || '')}</span></div><div class="c-val">${fmt(r.level)}</div><div class="c-row ${cls(r.pct)}">${arrow(r.pct)} ${pct(r.pct)}</div>${spark(r.h, { w: 220, h: 40 })}<div class="c-foot">Close ${esc(prettyDate(r.asOf) || '—')}${r.src ? ` · ${esc(r.src)}` : ''}${isNum(r.chg) ? ` · ${r.chg > 0 ? '+' : ''}${fmt(r.chg, 2)} pts` : ''}</div></div>`).join('')}</div>`);
    } else { setMeta('indices', [{ text: 'Index levels unavailable', cls: 'warn' }]); }
    if (intr?.points?.length > 1) parts.push(breadthChart(intr));
    else {
      const eq = d.sections.equities?.rows || [];
      parts.push(`<div class="chart-card"><h4>Intraday breadth</h4><p class="muted small">The intraday line builds up through the trading day, one point each time the site refreshes during market hours.${eq.length ? ` Right now: ${eq.filter((r) => r.pct > 0).length} up, ${eq.filter((r) => r.pct < 0).length} down.` : ''}</p></div>`);
    }
    parts.push(`<p class="muted small">NSE publishes index levels once a day, after the close, so each card shows the newest official close from nse.co.ke or Refinitiv, whichever is more recent. No free source carries intraday NASI; the breadth line above is the live proxy.</p>`);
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
    return `<div class="chart-card"><h4>Intraday breadth · ${esc(intr.day)}</h4>${updLine(last.t, TIP.breadth)}<p class="muted small">Line: equal-weighted average move of all counters. Bars: advancers at each update. Latest ${esc(last.t)}: <span class="up">${last.adv} up</span>, <span class="down">${last.dec} down</span>, ${last.unch} flat.</p>
      <svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Intraday average change">${ticks}<line class="zero" x1="${L}" x2="${W - R}" y1="${ys(0)}" y2="${ys(0)}"/>${bars}<path class="area" d="${line}L${xs(P.length - 1)},${ys(0)}L${xs(0)},${ys(0)}Z" fill="${c}"/><path class="line" d="${line}" stroke="${c}" style="--len:${Math.ceil(len)}"/>${lab(0)}${P.length > 2 ? lab(Math.floor(P.length / 2)) : ''}${lab(P.length - 1)}</svg></div>`;
  }

  // ---------- sectors ----------
  function renderSectors(el, d) {
    const rows = d.sections.equities?.rows || [];
    if (!rows.length) { el.innerHTML = '<div class="empty">Sector view needs NSE prices.</div>'; setMeta('sectors', [{ text: 'Waiting for data', cls: 'warn' }]); return; }
    const su = firstTime(d.sections.equities.updatedAt, d.sections.equities.asOf);
    setMeta('sectors', [updChip(su, TIP.equities), { text: 'Sector map from the Sectors tab' }]);
    const by = {}; rows.forEach((r) => (by[r.sec] ||= []).push(r));
    const list = Object.entries(by).map(([s, rs]) => ({ s, n: rs.length, avg: mean(rs.map((r) => r.pct)), adv: rs.filter((r) => r.pct > 0).length, dec: rs.filter((r) => r.pct < 0).length, best: [...rs].sort((a, b) => (b.pct ?? -1e9) - (a.pct ?? -1e9))[0] })).sort((a, b) => (b.avg ?? -1e9) - (a.avg ?? -1e9));
    const m = Math.max(0.5, ...list.map((x) => Math.abs(x.avg || 0)));
    el.innerHTML = `${updLine(su, TIP.equities)}<div class="bars">${list.map((x) => {
      const w = (Math.abs(x.avg || 0) / m) * 50; const left = x.avg >= 0 ? 50 : 50 - w;
      return `<div class="bar-row"><span class="lbl">${esc(x.s)}<small>${x.n} counters · ${x.adv}▲ ${x.dec}▼${x.best ? ` · best ${esc(x.best.s)}` : ''}</small></span><span class="track"><span class="fill" style="left:${left}%;width:${w}%;background:${x.avg >= 0 ? 'var(--up)' : 'var(--down)'};transform-origin:${x.avg >= 0 ? 'left' : 'right'}"></span></span><span class="meta ${cls(x.avg)}">${pct(x.avg)}</span></div>`;
    }).join('')}</div><p class="muted small">Equal-weighted: each counter counts once, whatever its size. "Unclassified" means the ticker is missing from the sheet's Sectors tab.</p>`;
    observe(el.querySelector('.bars'));
  }

  // ---------- generic quotes (global / commodities / crypto / fx) ----------
  function renderQuotes(el, S, { kind, meta = true }) {
    if (!S?.quotes?.length) { el.innerHTML = `<div class="empty">No ${kind} data in this snapshot yet.</div>`; setMeta(kind, [{ text: 'Waiting for data', cls: 'warn' }]); return; }
    const times = S.quotes.map((q) => parseTime(q.time)).filter(Boolean).sort((a, b) => b - a);
    const qu = firstTime(S.updatedAt, times[0]);
    const tip = /sheet/i.test(S.source || '') ? TIP.sheetTab : /coingecko/i.test(S.source || '') ? 'When CoinGecko last updated these prices' : TIP.yahoo;
    if (meta) setMeta(kind, [updChip(qu, tip), { text: S.source }, S.stale && { text: 'Stale copy', cls: 'warn' }, kind === 'crypto' && { text: '24/7', cls: 'accent' }]);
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
    el.innerHTML = updLine(qu, tip) + html + extra + credit;
    el.querySelectorAll('.cards').forEach(observe);
  }

  // ---------- macro ----------
  // CBK indicators (data API, with history) first; sheet rows fill what the API lacks (KESONIA, discount window, CRR, FX).
  const SHEET_TO_KEY = [[/central bank rate|^cbr/i, 'cbr'], [/91/, 'tbill91'], [/182/, 'tbill182'], [/364/, 'tbill364'], [/inflation/i, 'inflation'], [/lending/i, 'lending'], [/deposit/i, 'deposit'], [/savings/i, 'savings'], [/kesonia/i, 'kesonia'], [/discount|slf/i, 'slf'], [/reserve ratio|crr/i, 'crr']];
  function macroCards(M) {
    const ind = (M?.indicators || []).map((x) => ({ ...x }));
    for (const r of M?.rows || []) {
      if (!/%/.test(r.name)) continue;
      const k = SHEET_TO_KEY.find(([re]) => re.test(r.name))?.[1] || r.name;
      const have = ind.find((x) => x.key === k);
      const asOf = String(r.asOf || '');
      if (have) { if (asOf.slice(0, 7) > String(have.asOf).slice(0, 7) && isNum(r.value)) Object.assign(have, { prev: have.value, chg: +(r.value - have.value).toFixed(4), value: r.value, asOf, src: 'CBK via sheet' }); continue; }
      ind.push({ key: k, name: r.name.replace(/\s*\(%\)/, ''), unit: '%', value: r.value, asOf, group: /inflation|gdp/i.test(r.name) ? 'Prices & growth' : /lending|deposit|savings|overdraft/i.test(r.name) ? 'Commercial bank rates' : 'Policy & money market', src: r.src || 'CBK via sheet' });
    }
    return ind;
  }
  const prettyPeriod = (x) => { const m = /^(\d{4})-Q([1-4])$/.exec(String(x || '')); return m ? `Q${m[2]} ${m[1]}` : prettyDate(x); };
  function indCard(x) {
    const unit = x.unit === '%' ? '<span class="c-unit">%</span>' : `<span class="c-unit">${esc(x.unit || '')}</span>`;
    const dp = x.unit === '%' ? 2 : 1; const c = isNum(x.chg) && Math.abs(x.chg) >= 0.5 * 10 ** -dp ? x.chg : isNum(x.chg) ? 0 : null;
    const vs = x.prevAsOf ? ` vs ${esc(prettyPeriod(x.prevAsOf))}` : '';
    const ch = c === null ? '' : c === 0 ? `<div class="c-row flat">■ unchanged${vs}</div>` : `<div class="c-row ${cls(c)}">${arrow(c)} ${c > 0 ? '+' : ''}${fmt(c, dp)}${x.unit === '%' ? ' pts' : ''}${vs}</div>`;
    return `<div class="card"><div class="c-top"><span class="c-name">${esc(x.name)}</span></div><div class="c-val">${fmt(x.value, x.unit === '%' ? 2 : 1)}${unit}</div>${ch}${spark(x.h, { w: 220, h: 34 })}<div class="c-foot">${esc(prettyPeriod(x.asOf) || '—')}${x.src ? ` · ${esc(x.src)}` : ''}</div></div>`;
  }
  function renderMacro(el, d) {
    const M = d.sections.macro; const fx = d.sections.fx;
    if (!M?.rows?.length && !M?.indicators?.length && !fx?.quotes?.length) { el.innerHTML = '<div class="empty">No macro data in this snapshot yet.</div>'; return; }
    setMeta('macro', [updChip(firstTime(M?.updatedAt, fx?.updatedAt), TIP.cbk), M && { text: M.source }, M?.stale && { text: 'Stale copy', cls: 'warn' }, M?.indicators?.length && { text: `${M.indicators.length} CBK series`, cls: 'accent' }]);
    const ind = macroCards(M);
    const groups = ['Policy & money market', 'Prices & growth', 'Commercial bank rates', 'External sector'];
    let html = ind.length ? updLine(firstTime(M?.indicatorsUpdatedAt, M?.updatedAt), TIP.cbk) : '';
    for (const g of [...groups, ...new Set(ind.map((x) => x.group).filter((x) => !groups.includes(x)))]) {
      const list = ind.filter((x) => x.group === g); if (!list.length) continue;
      html += `<p class="group-title">${esc(g)}</p><div class="cards">${list.map(indCard).join('')}</div>`;
    }
    const fxr = (M?.rows || []).filter((r) => !/%/.test(r.name));
    const fxCard = (r) => `<div class="card"><div class="c-top"><span class="c-name">${esc(r.name)}</span></div><div class="c-val">${fmt(r.value, 2)}</div>${isNum(r.pct) ? `<div class="c-row ${cls(r.pct)}">${arrow(r.pct)} ${pct(r.pct)} on the day</div>` : ''}<div class="c-foot">As of ${esc(prettyDate(r.asOf) || '—')}${r.src ? ` · ${esc(r.src)}` : ''}</div></div>`;
    if (fxr.length) html += `<p class="group-title">Kenya shilling (CBK indicative)</p>${updLine(firstTime(M?.rowsUpdatedAt, M?.updatedAt), TIP.sheetMacro)}<div class="cards">${fxr.map(fxCard).join('')}</div>`;
    const cf = M?.cbkFx;
    if (cf?.rows?.length) html += `<div class="chart-card"><h4>All CBK indicative rates · ${esc(prettyDate(cf.asOf))}</h4>${updLine(firstTime(cf.updatedAt, M?.updatedAt), TIP.cbkFx)}<p class="muted small">Kenya shillings per unit of each currency (per 100 for JPY; KES/xxx rows are units per shilling). Change is against the previous published day.</p><div class="table-wrap"><table class="data"><thead><tr><th class="l">Currency</th><th class="l hide-sm">Code</th><th>Rate</th><th class="hide-sm">Previous</th><th data-tx-default="desc">Change %</th></tr></thead><tbody>${cf.rows.map((r) => `<tr><td class="l">${esc(r.name)}</td><td class="l hide-sm">${esc(r.code || '')}</td><td>${fmt(r.rate, 4)}</td><td class="hide-sm">${fmt(r.prev, 4)}</td><td><span class="pct-pill ${cls(r.pct)}">${pct(r.pct, 3)}</span></td></tr>`).join('')}</tbody></table></div></div>`;
    el.innerHTML = html + '<p class="muted small">Rates, inflation, bank rates, remittances, trade and GDP come from the Central Bank of Kenya\'s statistics tables; the small line on each card is its recent history. "pts" are percentage points.</p>';
    el.querySelectorAll('.cards').forEach(observe);
    if (fx?.quotes?.length) { const box = h('div'); el.append(box); box.insertAdjacentHTML('beforebegin', '<p class="group-title">Major currency pairs</p>'); renderQuotes(box, fx, { kind: 'macro-fx', meta: false }); }
  }

  // ---------- fixed income ----------
  const LINE_C = ['var(--accent)', 'var(--gold)', '#6FA8DC'];
  function lineChart({ dates, series, W = 720, H = 230, unit = '%' }) {
    const L = 44, R = 12, T = 12, B = 26;
    const all = series.flatMap((s) => s.v).filter(isNum); if (all.length < 2) return '';
    let lo = Math.min(...all), hi = Math.max(...all); const pad = (hi - lo) * 0.12 || 0.2; lo -= pad; hi += pad;
    const xs = (i) => L + (i / Math.max(1, dates.length - 1)) * (W - L - R); const ys = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
    const grid = [0, 0.5, 1].map((k) => { const v = lo + pad + (hi - lo - 2 * pad) * k; return `<line class="grid" x1="${L}" x2="${W - R}" y1="${ys(v)}" y2="${ys(v)}"/><text x="${L - 6}" y="${ys(v) + 3}" text-anchor="end">${v.toFixed(2)}${unit}</text>`; }).join('');
    const paths = series.map((s, k) => { let d = ''; let pen = false; s.v.forEach((v, i) => { if (!isNum(v)) { pen = false; return; } d += `${pen ? 'L' : 'M'}${xs(i).toFixed(1)},${ys(v).toFixed(1)}`; pen = true; }); return `<path class="hl" d="${d}" stroke="${LINE_C[k % LINE_C.length]}"/>`; }).join('');
    const lab = [0, Math.floor((dates.length - 1) / 2), dates.length - 1].filter((v, i, a) => a.indexOf(v) === i).map((i) => `<text x="${xs(i)}" y="${H - 8}" text-anchor="${i === 0 ? 'start' : i === dates.length - 1 ? 'end' : 'middle'}">${esc(prettyDate(dates[i]))}</text>`).join('');
    const legend = series.map((s, k) => { const v = s.v.filter(isNum); return `<span class="hleg"><i style="background:${LINE_C[k % LINE_C.length]}"></i><b>${esc(s.name)}</b> ${fmt(v[v.length - 1], 2)}${unit}</span>`; }).join('');
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img">${grid}${paths}${lab}</svg><div class="hlegend">${legend}</div>`;
  }
  function curveChart(curve, latest) {
    const W = 720, H = 240, L = 44, R = 14, T = 14, B = 30;
    const pts = curve.filter((p) => isNum(p.years) && isNum(p.ytm)); if (pts.length < 2) return '';
    const maxX = Math.max(5, Math.ceil(Math.max(...pts.map((p) => p.years)) / 5) * 5);
    // square-root time axis so the bills (under a year) do not crowd into one corner
    const xs = (y) => L + Math.sqrt(y / maxX) * (W - L - R);
    let lo = Math.min(...pts.map((p) => p.ytm)), hi = Math.max(...pts.map((p) => p.ytm)); const pad = (hi - lo) * 0.15 || 0.5; lo -= pad; hi += pad;
    const ys = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
    const ticks = [0.25, 1, 2, 5, 10, 15, 20, 25, 30].filter((x) => x <= maxX).map((x) => `<line class="grid" x1="${xs(x)}" x2="${xs(x)}" y1="${T}" y2="${H - B}"/><text x="${xs(x)}" y="${H - 12}" text-anchor="middle">${x < 1 ? `${Math.round(x * 12)}m` : `${x}y`}</text>`).join('');
    const yt = [lo + pad, (lo + hi) / 2, hi - pad].map((v) => `<text x="${L - 6}" y="${ys(v) + 3}" text-anchor="end">${v.toFixed(1)}%</text>`).join('');
    const newest = Date.parse(latest || pts[pts.length - 1].date);
    const dots = pts.map((p) => { const age = Math.max(0, (newest - Date.parse(p.date)) / (365 * 864e5)); const bill = /T-bill/.test(p.issue); return `<circle cx="${xs(p.years).toFixed(1)}" cy="${ys(p.ytm).toFixed(1)}" r="${bill ? 5 : 4.5}" fill="${bill ? 'var(--accent)' : 'var(--gold)'}" opacity="${bill ? 1 : Math.max(0.35, 1 - age * 0.6).toFixed(2)}"><title>${esc(p.issue)} · ${fmt(p.ytm, 2)}% · ${p.years} y left · auction ${esc(prettyDate(p.date))}</title></circle>`; }).join('');
    // fitted curve: yield = a + b·ln(years), least squares over all points (a simple, honest summary of the scatter)
    const X = pts.map((p) => Math.log(Math.max(0.08, p.years))), Y = pts.map((p) => p.ytm); const n = X.length;
    const mx = X.reduce((a, b) => a + b, 0) / n, my = Y.reduce((a, b) => a + b, 0) / n;
    const sxx = X.reduce((a, x) => a + (x - mx) ** 2, 0); const bb = sxx ? X.reduce((a, x, i) => a + (x - mx) * (Y[i] - my), 0) / sxx : 0; const aa = my - bb * mx;
    const fit = Array.from({ length: 41 }, (_, i) => { const yv = 0.25 + (maxX - 0.25) * (i / 40) ** 2; return `${i ? 'L' : 'M'}${xs(yv).toFixed(1)},${ys(aa + bb * Math.log(yv)).toFixed(1)}`; }).join('');
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Kenya government yield curve">${ticks}${yt}<path d="${fit}" fill="none" stroke="var(--muted)" stroke-dasharray="4 4" stroke-width="1.3"/>${dots}</svg>`;
  }
  function renderFixed(el, d) {
    const F = d.sections.fixedIncome;
    if (!F?.tbills && !F?.bonds) { el.innerHTML = '<div class="empty">No fixed income data in this snapshot yet.</div>'; setMeta('fixed', [{ text: 'Waiting for data', cls: 'warn' }]); return; }
    const fu = firstTime(F.updatedAt, d.generatedAt);
    setMeta('fixed', [updChip(fu, TIP.cbk), F.tbills?.latest?.[0] && { text: `T-bills ${prettyDate(F.tbills.latest[0].date)}` }, F.bonds?.latestAuction && { text: `Bonds ${prettyDate(F.bonds.latestAuction)}` }, { text: F.source || 'Central Bank of Kenya' }, F.stale && { text: 'Stale copy', cls: 'warn' }]);
    let html = '';
    const T = F.tbills;
    if (T?.latest?.length) {
      html += `<p class="group-title">Treasury bills · latest auction</p>${updLine(fu, TIP.cbk)}<div class="cards">${T.latest.map((t) => `<div class="card"><div class="c-top"><span class="c-name">${t.tenor}-day T-bill</span><span class="c-sym">Issue ${esc(t.issue || '')}</span></div><div class="c-val">${fmt(t.rate, 3)}<span class="c-unit">%</span></div><div class="c-row ${cls(t.chgBp)}">${isNum(t.chgBp) ? `${arrow(t.chgBp)} ${t.chgBp > 0 ? '+' : ''}${t.chgBp} bp vs last week` : ''}</div>${spark(T.history[`t${t.tenor}`], { w: 220, h: 34 })}<div class="c-foot">Value date ${esc(prettyDate(t.date))} · weighted average rate</div></div>`).join('')}</div>`;
      html += `<div class="chart-card"><h4>T-bill rates, last ${T.history.dates.length} auctions</h4><p class="muted small">Weighted average rate accepted at each weekly auction.</p>${lineChart({ dates: T.history.dates, series: [91, 182, 364].map((n) => ({ name: `${n}-day`, v: T.history[`t${n}`] })) })}</div>`;
    }
    const B = F.bonds;
    if (B?.curve?.length) html += `<div class="chart-card"><h4>Government yield curve</h4><p class="muted small">Orange: this week's T-bills. Gold: the newest primary-auction yield of each bond, placed at its remaining life; fainter dots are older auctions (hover for details). Dashed line: best-fit curve through all points. CBK's latest posted bond results are from ${esc(prettyDate(B.latestAuction))}.</p>${curveChart(B.curve, B.latestAuction)}</div>`;
    if (B?.recent?.length) html += `<div class="chart-card"><h4>Treasury bond auctions</h4>${updLine(fu, TIP.cbk)}<div class="table-wrap"><table class="data"><thead><tr><th class="l" data-tx-default="desc">Auction date</th><th class="l">Issue</th><th class="hide-sm l">ISIN</th><th>Tenor (y)</th><th class="hide-sm">Maturity</th><th>Coupon</th><th>Yield</th><th class="hide-sm">Amount (KES m)</th></tr></thead><tbody>${B.recent.map((b) => `<tr><td class="l" data-sort="${esc(b.date)}">${esc(prettyDate(b.date))}</td><td class="l sym">${esc(b.issue)}</td><td class="l hide-sm muted">${esc(b.isin || '')}</td><td>${fmt(b.tenor, b.tenor % 1 ? 1 : 0)}</td><td class="hide-sm" data-sort="${esc(b.maturity || '')}">${esc(prettyDate(b.maturity) || '—')}</td><td>${isNum(b.coupon) ? `${fmt(b.coupon, 3)}%` : '—'}</td><td>${isNum(b.ytm) ? `${fmt(b.ytm, 3)}%` : '—'}</td><td class="hide-sm">${fmt(b.amount, 1)}</td></tr>`).join('')}</tbody></table></div></div>`;
    el.innerHTML = html + '<p class="muted small">Source: Central Bank of Kenya statistics (T-bill average rates, issues of Treasury bonds). Yields are primary-auction rates, not secondary-market prices. IFB = tax-free infrastructure bond.</p>';
    el.querySelectorAll('.cards, .chart-card').forEach(observe);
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


  // ---------- market clock (NSE session countdown) ----------
  // Continuous trading 09:30-15:00 EAT; the NSE moves the close to 16:00 from Mon 4 Jan 2027.
  const NSE = { open: [9, 30], closes: [['2027-01-04', [16, 0]], ['0000-00-00', [15, 0]]] };
  const eatParts = (t) => { const d = new Date(t + 3 * 3600e3); return { y: d.getUTCFullYear(), mo: d.getUTCMonth(), d: d.getUTCDate(), wd: d.getUTCDay(), key: d.toISOString().slice(0, 10) }; };
  const eatAt = (p, [hh, mm]) => Date.UTC(p.y, p.mo, p.d, hh - 3, mm);
  const nseClose = (key) => NSE.closes.find(([from]) => key >= from)[1];
  let clockStatus = null;
  function isHolidayToday(st, key) {
    if (!st) return false;
    const sheetDay = String(st.sheetTime || st.lastPull || '').slice(0, 10);
    if (sheetDay !== key) return false;
    return /holiday/i.test(`${st.dayStatus} ${st.reason}`) || (/closed/i.test(st.dayStatus || '') && /holiday|day$/i.test(st.reason || '') && !/trading day|weekend/i.test(st.reason || ''));
  }
  function nseSession(now = Date.now(), st = clockStatus) {
    const p = eatParts(now);
    const weekday = p.wd >= 1 && p.wd <= 5;
    const hol = weekday && isHolidayToday(st, p.key);
    const o = eatAt(p, NSE.open), c = eatAt(p, nseClose(p.key));
    if (weekday && !hol && now >= o && now < c) return { state: 'open', target: c, from: o, close: nseClose(p.key) };
    // next session
    let t = now < o && weekday && !hol ? now : now + 86400e3;
    let q = eatParts(t);
    while (q.wd === 0 || q.wd === 6) { t += 86400e3; q = eatParts(t); }
    return { state: now < o && weekday && !hol ? 'pre' : 'closed', target: eatAt(q, NSE.open), next: q, close: nseClose(q.key), holiday: hol ? st.reason || 'Holiday' : null };
  }
  const hms = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return `${h ? `${h}h ` : ''}${String(m).padStart(2, '0')}m ${String(x).padStart(2, '0')}s`; };
  const hhmm = ([h, m]) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  function tickClock() {
    const now = Date.now(); const S = nseSession(now);
    const box = $('#mclock'); if (!box) return;
    box.classList.toggle('closed', S.state !== 'open');
    const ring = box.querySelector('.fg'); const C = 94.25;
    if (S.state === 'open') {
      $('#mcLabel').textContent = 'NSE closes in';
      $('#mcTime').textContent = hms(S.target - now);
      $('#mcSub').textContent = `Session ${hhmm(NSE.open)}–${hhmm(S.close)} EAT${S.close[0] === 15 && now < Date.UTC(2027, 0, 4) ? ' · 4:00 pm close from 4 Jan' : ''}`;
      ring.style.strokeDashoffset = (C * (1 - (now - S.from) / (S.target - S.from))).toFixed(2);
    } else {
      $('#mcLabel').textContent = S.holiday ? `Closed today · ${S.holiday}` : S.state === 'pre' ? 'NSE opens in' : 'NSE closed · opens in';
      $('#mcTime').textContent = hms(S.target - now);
      const n = S.next; const dayName = new Date(Date.UTC(n.y, n.mo, n.d)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
      $('#mcSub').textContent = `${S.state === 'pre' ? 'Today' : dayName}, ${hhmm(NSE.open)}–${hhmm(S.close)} EAT${S.close[0] === 16 && n.key < '2027-01-11' ? ' (new 4 pm close)' : ''}`;
      ring.style.strokeDashoffset = C;
    }
  }

  // ---------- live feed (Apps Script web app, optional) ----------
  let current = null; let liveAt = null;
  function jsonp(url, ms = 15000) {
    return new Promise((res, rej) => {
      const cb = `__mp${Date.now()}${Math.floor(Math.random() * 1e4)}`; const s = document.createElement('script');
      const done = (fn, v) => { clearTimeout(t); delete window[cb]; s.remove(); fn(v); };
      const t = setTimeout(() => done(rej, new Error('timeout')), ms);
      window[cb] = (v) => done(res, v); s.onerror = () => done(rej, new Error('load error'));
      s.src = `${url}${url.includes('?') ? '&' : '?'}callback=${cb}`; document.head.append(s);
    });
  }
  async function feed(params) {
    const url = `${CFG.feedUrl}?${params}&t=${Date.now()}`;
    try { const r = await fetch(url, { cache: 'no-store' }); if (!r.ok) throw new Error(r.status); return await r.json(); }
    catch { return jsonp(`${CFG.feedUrl}?${params}`); }
  }
  // Overlay the live sheet values on the snapshot; history, fundamentals and other sections stay from the snapshot.
  function mergeLive(d, L) {
    if (!L?.ok) return d;
    const out = { ...d, sections: { ...d.sections }, live: true };
    if (L.status) { out.status = { ...(d.status || {}), ...L.status }; delete out.status.stale; }
    const E = d.sections.equities; const lp = parseTime(L.equities?.asOf); const sp = parseTime(E?.asOf);
    if (L.equities?.rows?.length && (!sp || !lp || lp >= sp)) {
      const old = new Map((E?.rows || []).map((r) => [r.s, r]));
      const settled = E?.official && String(L.equities.asOf || '').slice(0, 10) === E.official.day; // the official close is out: the feed still shows the last trade
      const keep = (o) => (settled && isNum(o.last) ? { p: o.p, pc: o.pc, c: o.c, pct: o.pct } : {});
      out.sections.equities = { ...(E || { source: 'AIB DigiTrader via Google Sheet' }), stale: false, asOf: L.equities.asOf, updatedAt: L.equities.asOf || E?.updatedAt, rows: L.equities.rows.map((r) => { const o = old.get(r.s) || {}; return { ...o, ...r, ...keep(o), sec: r.sec !== 'Unclassified' ? r.sec : o.sec || r.sec }; }) };
    }
    if (L.macro?.length && d.sections.macro) {
      const rows = d.sections.macro.rows.map((r) => { const x = L.macro.find((m) => m.name === r.name); return x && !(r.src && String(r.asOf) > String(x.asOf)) ? { ...r, value: x.value, asOf: x.asOf } : r; });
      out.sections.macro = { ...d.sections.macro, rows, rowsUpdatedAt: L.generatedAt || d.sections.macro.rowsUpdatedAt };
    }
    if (L.indices?.length && d.sections.indices) {
      const rows = d.sections.indices.rows.map((r) => { const x = L.indices.find((i) => i.name.replace(/\s/g, '') === r.name.replace(/\s/g, '')); return x && String(x.asOf) > String(r.asOf) ? { ...r, level: x.level, chg: x.chg, pct: x.pct, asOf: x.asOf, src: 'nse.co.ke' } : r; });
      out.sections.indices = { ...d.sections.indices, rows };
    }
    return out;
  }
  async function pollLive() {
    if (!CFG.feedUrl || !current || document.hidden) return;
    try {
      const L = await feed('v=live');
      if (!L?.ok) return;
      liveAt = new Date(L.generatedAt || Date.now());
      render(mergeLive(current, L), { live: true });
    } catch (e) { console.warn('live feed', e); }
  }

  // ---------- news ----------
  let news = null; const newsState = { cat: 'All' };
  async function loadNews(force) {
    const btn = $('#newsRefresh'); btn?.classList.add('busy');
    try {
      let n = null;
      if (force && CFG.feedUrl) { try { n = await feed('v=news&force=1'); } catch {} }
      if (!n?.items?.length) { const r = await fetch(`${NEWS_URL}?t=${Date.now()}`, { cache: 'no-store' }); if (r.ok) n = await r.json(); }
      if (n?.items?.length) {
        const changed = !news || news.fetchedAt !== n.fetchedAt;
        news = n; drawNews();
        if (force) toast(changed ? `Headlines updated · ${n.items.length} stories` : 'No newer headlines yet');
      } else if (force) toast('News feed unavailable right now');
    } catch { if (force) toast('News feed unavailable right now'); }
    finally { btn?.classList.remove('busy'); }
  }
  function renderNews(el) {
    if (!el.querySelector('.news-bar')) {
      el.innerHTML = `<div class="news-bar"><div class="news-cats"></div><span class="grow"></span><span class="muted small" id="newsStamp"></span><button class="pill-btn" id="newsRefresh" aria-label="Refresh headlines"><span class="spin">↻</span> Refresh</button></div><div class="news-grid"><div class="empty">Loading headlines…</div></div><p class="muted small">Headlines link to the publishers' own sites. The list refreshes every 5 hours; Refresh checks for newer stories now.</p>`;
      el.querySelector('#newsRefresh').addEventListener('click', () => loadNews(true));
      if (!news) loadNews(false);
    }
    drawNews();
  }
  function drawNews() {
    const el = document.querySelector('#news [data-body]'); if (!el || !news?.items) return;
    const cats = ['All', ...new Set(news.items.map((x) => x.cat).filter(Boolean))];
    if (!cats.includes(newsState.cat)) newsState.cat = 'All';
    const bar = el.querySelector('.news-cats');
    bar.innerHTML = cats.map((c) => `<button class="pill-btn ${c === newsState.cat ? 'on' : ''}" data-cat="${esc(c)}">${esc(c)}</button>`).join(' ');
    bar.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { newsState.cat = b.dataset.cat; drawNews(); }));
    const f = new Date(news.fetchedAt);
    el.querySelector('#newsStamp').textContent = isNaN(f) ? '' : `Updated at ${updText(f)} (${ago(f)})`;
    el.querySelector('#newsStamp').title = TIP.news;
    setMeta('news', [!isNaN(f) && updChip(f, TIP.news), { text: `${news.items.length} stories` }]);
    const list = news.items.filter((x) => newsState.cat === 'All' || x.cat === newsState.cat);
    const grid = el.querySelector('.news-grid');
    grid.innerHTML = list.map((x, i) => {
      const fb = NEWS_IMG[x.cat] || [IMG.news]; const fbUrl = px(fb[i % fb.length], 640, 360);
      const pub = x.published ? new Date(x.published) : null;
      return `<a class="news-card" style="--i:${i}" href="${esc(x.link)}" target="_blank" rel="noopener noreferrer">
        <span class="ni" style="background-image:url('${fbUrl}')">${x.image ? `<img src="${esc(x.image)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : ''}<span class="ncat">${esc(x.cat || 'Markets')}</span></span>
        <span class="nb"><h3>${esc(x.title)}</h3>${x.summary ? `<p>${esc(x.summary.length > 160 ? x.summary.slice(0, 157) + '…' : x.summary)}</p>` : ''}<span class="nmeta"><b>${esc(x.source || '')}</b><span>${pub && !isNaN(pub) ? ago(pub) : ''}</span></span></span></a>`;
    }).join('') || '<div class="empty">No stories in this category.</div>';
    grid.classList.remove('in'); observe(grid);
  }

  // ---------- global markets: world map ----------
  let worldGeo = null; const worldState = { sel: null };
  // minutes east of UTC for an IANA zone at instant t
  function tzOffset(tz, t) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute) - Math.floor(t / 60000) * 60000) / 60000;
  }
  function localParts(tz, t) {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return { y: +p.year, mo: +p.month - 1, d: +p.day, wd: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(p.weekday), key: `${p.year}-${p.month}-${p.day}` };
  }
  // local exchange "HH:MM" on the zone's current day -> instant
  const zoneTime = (tz, p, hm) => { const [h, m] = hm.split(':').map(Number); const guess = Date.UTC(p.y, p.mo, p.d, h, m); return guess - tzOffset(tz, guess) * 60000; };
  function exchangeStatus(c, now = Date.now()) {
    const tz = c.tz; const p = localParts(tz, now);
    let close = c.close; (c.closeFrom || []).forEach(([from, hm]) => { if (p.key >= from) close = hm; });
    const o = zoneTime(tz, p, c.open), cl = zoneTime(tz, p, close);
    const L = c.lunch ? [zoneTime(tz, p, c.lunch[0]), zoneTime(tz, p, c.lunch[1])] : null;
    const wk = p.wd >= 1 && p.wd <= 5;
    const st = !wk ? 'closed' : now >= o && now < cl ? (L && now >= L[0] && now < L[1] ? 'lunch' : 'open') : 'closed';
    return { st, openEAT: timeEAT(new Date(o)), closeEAT: timeEAT(new Date(cl)), lunchEAT: L ? `${timeEAT(new Date(L[0]))}–${timeEAT(new Date(L[1]))}` : '', localNow: new Date(now).toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' }), offset: tzOffset(tz, now) - 180 };
  }
  async function renderGlobal(el, d) {
    const W = d.sections.world; const G = d.sections.global;
    const countries = W?.countries?.length ? W.countries : [];
    const wu = firstTime(W?.updatedAt, W?.fetchedAt);
    setMeta('global', [updChip(wu, TIP.world), W && { text: W.source }, W?.stale && { text: 'Stale copy', cls: 'warn' }, { text: `${countries.length} markets`, cls: 'accent' }]);
    if (!el.querySelector('.world')) {
      el.innerHTML = `<div class="world">
        <div data-upd></div>
        <div class="world-tools"><input class="input" type="search" list="countryList" placeholder="Search a country or market (e.g. Japan, Hang Seng)…" aria-label="Search countries"><datalist id="countryList"></datalist></div>
        <div class="map-wrap"><div class="empty">Loading map…</div><div class="map-legend"><span><i style="background:var(--up)"></i>Up today</span><span><i style="background:var(--down)"></i>Down</span><span><i style="background:color-mix(in srgb,var(--muted) 22%,var(--panel-2))"></i>Not covered</span></div></div>
        <div class="country-chips"></div>
        <div class="cpanel-slot"></div>
        <div class="gq"></div></div>`;
      const inp = el.querySelector('.input');
      const go = () => { const v = inp.value.trim().toLowerCase(); if (!v) return; const c = (current?.sections?.world?.countries || []).find((x) => x.name.toLowerCase() === v || x.name.toLowerCase().startsWith(v) || x.id.toLowerCase() === v || (x.exchange || '').toLowerCase().includes(v) || [...(x.indices || []), ...(x.stocks || [])].some((i) => i.name.toLowerCase().includes(v))); if (c) { selectCountry(c.id); inp.blur(); } else toast('Not covered yet. Try one of the highlighted countries.'); };
      inp.addEventListener('change', go); inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    }
    el.querySelector('.world > [data-upd]').innerHTML = updLine(wu, TIP.world);
    el.querySelector('#countryList').innerHTML = countries.map((c) => `<option value="${esc(c.name)}">${esc(c.exchange || '')}</option>`).join('');
    el.querySelector('.country-chips').innerHTML = countries.map((c) => { const m = c.local ? null : mean((c.indices || []).map((i) => i.pct)); return `<button class="pill-btn ${worldState.sel === c.id ? 'on' : ''}" data-c="${c.id}">${esc(c.name)} ${isNum(m) ? `<span class="${cls(m)}">${pct(m)}</span>` : ''}</button>`; }).join('');
    el.querySelectorAll('.country-chips button').forEach((b) => b.addEventListener('click', () => selectCountry(b.dataset.c)));
    try { if (!worldGeo) worldGeo = await (await fetch(WORLD_URL)).json(); drawMap(el, countries); } catch (e) { el.querySelector('.map-wrap .empty').textContent = 'Map unavailable.'; }
    if (worldState.sel) drawPanel(el, countries.find((c) => c.id === worldState.sel));
    const gq = el.querySelector('.gq');
    if (G?.quotes?.length) { gq.innerHTML = '<p class="group-title">Headline indices</p><div></div>'; renderQuotes(gq.lastElementChild, G, { kind: 'global', meta: false }); }
  }
  function drawMap(el, countries) {
    const wrap = el.querySelector('.map-wrap'); const byIso = new Map(countries.map((c) => [c.iso, c]));
    const moveOf = (c) => (c.local ? mean((current?.sections?.equities?.rows || []).map((r) => r.pct)) : mean((c.indices || []).map((i) => i.pct)));
    const paths = worldGeo.countries.map((g) => { const c = byIso.get(g.id); const m = c ? moveOf(c) : null; return `<path d="${g.d}" class="${c ? `avail ${cls(m)} ${worldState.sel === c.id ? 'sel' : ''}` : ''}" ${c ? `data-c="${c.id}" tabindex="0" role="button" aria-label="${esc(c.name)}"` : ''}><title>${esc(c ? `${c.name}${isNum(m) ? ` ${pct(m)}` : ''}` : g.n)}</title></path>`; }).join('');
    const marks = countries.filter((c) => worldGeo.markers[c.iso]).map((c) => { const [x, y] = worldGeo.markers[c.iso]; return `<g class="mk" data-c="${c.id}" transform="translate(${x},${y})"><circle class="pulse" r="5"/><circle class="dot" r="3.2"/><text x="6" y="-5">${esc(c.id)}</text></g>`; }).join('');
    wrap.querySelector('svg')?.remove(); wrap.querySelector('.empty')?.remove();
    wrap.insertAdjacentHTML('afterbegin', `<svg class="worldmap" viewBox="0 0 ${worldGeo.w} ${worldGeo.h}" role="img" aria-label="World map of covered markets">${paths}${marks}</svg>`);
    wrap.querySelectorAll('[data-c]').forEach((n) => { n.addEventListener('click', () => selectCountry(n.dataset.c)); n.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectCountry(n.dataset.c); } }); });
  }
  function selectCountry(id) {
    const el = document.querySelector('#global [data-body]'); const c = (current?.sections?.world?.countries || []).find((x) => x.id === id); if (!c) return;
    if (c.local) { const s = $('#equities'); if (!s.classList.contains('open')) toggleSection(s, true); s.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth' }); return; }
    worldState.sel = id;
    el.querySelectorAll('svg.worldmap path.avail').forEach((p) => p.classList.toggle('sel', p.dataset.c === id));
    el.querySelectorAll('.country-chips button').forEach((b) => b.classList.toggle('on', b.dataset.c === id));
    drawPanel(el, c);
    el.querySelector('.cpanel')?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'nearest' });
  }
  function drawPanel(el, c) {
    const slot = el.querySelector('.cpanel-slot'); if (!c || !slot) return;
    const x = exchangeStatus(c);
    const off = x.offset === 0 ? 'same time as Nairobi' : `${x.offset > 0 ? '+' : '−'}${Math.abs(x.offset / 60)} h vs Nairobi`;
    const idx = (c.indices || []).filter((i) => !i.missing);
    const stk = (c.stocks || []);
    const times = [...idx, ...stk].map((q) => parseTime(q.time)).filter(Boolean).sort((a, b) => b - a);
    slot.innerHTML = `<div class="cpanel">
      <div class="cpanel-head"><div><p class="kicker">${esc(c.exchange || '')} · ${esc(c.currency || '')}</p><h3>${esc(c.name)}</h3><span class="sub">Local time ${x.localNow} (${off})${times[0] ? ` · prices as of ${timeEAT(times[0])} EAT, ${fmtEAT(times[0], { day: 'numeric', month: 'short' })}` : ''}</span></div>
        <div class="hours"><span class="st ${x.st}">${x.st === 'open' ? 'Open now' : x.st === 'lunch' ? 'Lunch break' : 'Closed'}</span><span>Opens ${x.openEAT} EAT</span><span>Closes ${x.closeEAT} EAT</span>${x.lunchEAT ? `<span class="muted">Lunch ${x.lunchEAT} EAT</span>` : ''}</div></div>
      ${idx.length ? `<div class="cards">${idx.map((q) => `<div class="card"><div class="c-top"><span class="c-name">${esc(q.name)}</span><span class="c-sym">${esc(q.symbol)}</span></div><div class="c-val">${fmt(q.price)}</div><div class="c-row ${cls(q.pct)}">${arrow(q.pct)} ${pct(q.pct)}</div>${spark(q.spark, { w: 220, h: 40 })}</div>`).join('')}</div>` : ''}
      <p class="group-title">Largest listed companies</p>${updLine(firstTime(current?.sections?.world?.updatedAt, current?.sections?.world?.fetchedAt), TIP.world)}
      <div class="table-wrap"><table class="data"><thead><tr><th class="l">Company</th><th class="l hide-sm">Ticker</th><th>Price (${esc(c.currency || '')})</th><th>% Chg</th><th class="hide-sm">1M trend</th></tr></thead><tbody>${stk.map((q) => `<tr><td class="l">${esc(q.name)}</td><td class="l sym hide-sm">${esc(q.symbol)}</td><td>${q.missing ? '—' : fmt(q.price)}</td><td><span class="pct-pill ${cls(q.pct)}">${pct(q.pct)}</span></td><td class="hide-sm">${spark(q.spark, { w: 90, h: 24, area: false })}</td></tr>`).join('')}</tbody></table></div>
      <p class="muted small">Delayed quotes from Yahoo Finance. Opening hours are the regular session, shown in Nairobi time (EAT) and adjusted for daylight saving; public holidays are not reflected.</p></div>`;
  }

  // ---------- load loop ----------
  let lastGen = null;
  function render(d, { live = false } = {}) {
    d.sections ||= {};
    clockStatus = d.status || null;
    renderHero(d); renderMenuBadges(d);
    for (const s of SECTIONS) {
      if (live && !['equities', 'indices', 'sectors', 'macro'].includes(s.id)) continue;
      const body = document.querySelector(`#${s.id} [data-body]`);
      try { s.render(body, d); } catch (e) { console.error(s.id, e); body.innerHTML = `<div class="empty">Could not draw this section.</div>`; }
    }
    tickClock();
    window.MP_LAST = d;
    try { window.dispatchEvent(new CustomEvent('mp:data', { detail: d })); } catch (e) { console.error(e); }
  }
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
    if (d.generatedAt === lastGen) { renderHero(current && current.live ? current : d); return; }
    const changed = lastGen !== null; lastGen = d.generatedAt;
    current = d;
    render(d);
    if (CFG.feedUrl) pollLive();
    if (changed && !CFG.feedUrl) toast(`Updated · ${timeEAT(new Date(d.generatedAt))} EAT`);
  }

  buildShell();
  load(true);
  setInterval(() => { if (!document.hidden) load(false); }, REFRESH_MS);
  if (CFG.feedUrl) setInterval(pollLive, LIVE_MS);
  setInterval(tickClock, 1000); tickClock();
  setInterval(tickAgo, 30_000);
  setInterval(() => { if (!document.hidden) loadNews(false); }, 30 * 60_000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { load(false); pollLive(); } });
})();
