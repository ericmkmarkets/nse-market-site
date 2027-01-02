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
  const LIVE_MS = 10_000, REST_MS = 60_000; // Apps Script live feed (when configured): in trading hours, and outside them
  const TZ = 'Africa/Nairobi';
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Photographs (site/assets/img/photos, from Pexels): one at the top of every page, some on the board and beside headlines.
  const photo = (name, w = 1600) => `assets/img/photos/${name}-${w}.webp`;
  const NEWS_PHOTOS = { 'Kenya markets': ['nairobi-dusk', 'skyline', 'nairobi'], 'Kenya business': ['nairobi', 'towers', 'skyline'], 'Fixed income': ['skyline', 'towers'], 'Global markets': ['earth'], 'Commodities': ['rig', 'gold', 'coffee'], 'Crypto': ['bitcoin'] };

  // Line icons for the menu (24 x 24, drawn with currentColor). A section without one gets the plain dot.
  const ICONS = {
    watchlist: '<path d="M12 4l2.500 5.200 5.700.800-4.100 4 1 5.700-5.100-2.700-5.100 2.700 1-5.700-4.100-4 5.700-.800z"/>',
    equities: '<path d="M6 4v3m0 8v5M6 7h0a1.5 1.5 0 011.5 1.5v5A1.5 1.5 0 016 15a1.5 1.5 0 01-1.5-1.5v-5A1.5 1.5 0 016 7zM18 3v4m0 7v4M18 7a1.5 1.5 0 011.5 1.5v4a1.5 1.5 0 01-3 0v-4A1.5 1.5 0 0118 7zM12 6v5m0 7v2M12 11a1.5 1.5 0 011.5 1.5v4a1.5 1.5 0 01-3 0v-4A1.5 1.5 0 0112 11z"/>',
    indices: '<path d="M3 18l5.5-6.5 4 3.5L21 6M15.5 6H21v5.5"/>',
    sectors: '<path d="M4 6h15M4 12h9M4 18h12"/>',
    history: '<path d="M4 12a8 8 0 108-8 8.5 8.5 0 00-6.5 3M4 3.5V8h4.5M12 8v4.5l3 2"/>',
    risk: '<path d="M4 4v16h16M8 15.500l3.500-4 3 2.500L19.500 7"/><circle cx="8" cy="15.500" r=".9"/><circle cx="19.500" cy="7" r=".9"/>',
    screener: '<path d="M4 5h16l-6 7.500V19l-4 1.500v-8z"/>',
    calendar: '<path d="M4 6h16v14H4zM4 10.5h16M8.500 3.500V8M15.500 3.500V8M8 14h2.500M13.500 14H16M8 17h2.500"/>',
    documents: '<path d="M6 3.500h8L18.500 8v12.500H6zM14 3.500V8h4.500M9 12h6.500M9 15h6.500M9 18h4"/>',
    news: '<path d="M4 5h12v14H6a2 2 0 01-2-2zM16 9h4v8a2 2 0 01-4 0M7.5 9h5M7.5 12.5h5M7.5 16h3"/>',
    global: '<path d="M12 3a9 9 0 100 18 9 9 0 000-18zM3.5 9.5h17M3.5 14.5h17M12 3c-5 5.5-5 12.500 0 18M12 3c5 5.500 5 12.500 0 18"/>',
    commodities: '<path d="M12 3.500c3.500 4.200 5.500 7 5.500 10a5.500 5.500 0 01-11 0c0-3 2-5.800 5.500-10zM9.500 14a2.500 2.500 0 002.500 2.500"/>',
    crypto: '<path d="M8 5h6a3.250 3.250 0 010 6.500H8zM8 11.500h7a3.500 3.500 0 010 7H8zM8 5v13.500M5.500 5H8M5.500 18.500H8M10.500 3v2M13.500 3v2M10.500 18.500v2M13.500 18.500v2"/>',
    fixed: '<path d="M4 9.500L12 4l8 5.500M4.500 20h15M6.500 10v7M10.200 10v7M13.800 10v7M17.500 10v7"/>',
    macro: '<path d="M4 8h13M13.500 4.500L17 8l-3.500 3.500M20 16H7M10.500 12.500L7 16l3.500 3.500"/>',
    portfolio: '<path d="M4 8h16v11H4zM9 8V5h6v3M4 13h16M12 12v2.500"/>',
  };
  const icon = (id) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[id] || '<circle cx="12" cy="12" r="4"/>'}</svg>`;
  // Menu groups in display order; a section without a group is listed at the end.
  const GROUPS = ['Nairobi', 'Kenya', 'World'];

  const SECTIONS = [
    { id: 'equities', title: 'NSE stocks', menu: 'NSE stocks', group: 'Nairobi', img: 'nairobi-dusk', render: renderEquities },
    { id: 'watchlist', title: 'My watchlist', menu: 'Watchlist', group: 'Nairobi', img: 'nairobi', render: (el, d) => window.MPWatch?.draw(el, d, { ...riskTools, toast }) },
    { id: 'indices', title: 'Indices and breadth', menu: 'Indices', group: 'Nairobi', img: 'skyline', render: renderIndices },
    { id: 'sectors', title: 'Sectors', menu: 'Sectors', group: 'Nairobi', img: 'towers', render: renderSectors },
    { id: 'history', title: 'Historical prices', menu: 'Historical prices', group: 'Nairobi', img: 'nairobi', render: (el) => window.MPHistory?.render(el, { setMeta, toast, updChip: (x) => updChip(x, TIP.history), updLine: (x) => updLine(x, TIP.history) }) },
    { id: 'risk', title: 'Risk and return', menu: 'Risk', both: 'Risk and screener', pair: 'screener', group: 'Nairobi', img: 'skyline', render: (el, d) => window.MPRisk?.risk(el, d, riskTools) },
    { id: 'screener', title: 'Share screener', menu: 'Screener', under: 'risk', group: 'Nairobi', img: 'towers', render: (el, d) => window.MPRisk?.screener(el, d, riskTools) },
    { id: 'calendar', title: 'Corporate calendar', menu: 'Corporate calendar', group: 'Nairobi', img: 'nairobi-dusk', render: (el) => window.MPCompany?.calendar(el, companyTools) },
    { id: 'documents', title: 'Financial statements', menu: 'Financial statements', group: 'Nairobi', img: 'skyline', render: (el) => window.MPCompany?.documents(el, companyTools) },
    { id: 'news', title: 'News', menu: 'News', group: 'World', img: 'towers', render: renderNews },
    { id: 'global', title: 'Global markets', menu: 'Global', group: 'World', img: 'earth', render: renderGlobal },
    { id: 'commodities', title: 'Oil and commodities', menu: 'Commodities', both: 'Commodities, crypto', pair: 'crypto', group: 'World', img: 'rig', render: (el, d) => renderQuotes(el, d.sections.commodities, { kind: 'commodities' }) },
    { id: 'crypto', title: 'Crypto', menu: 'Crypto', under: 'commodities', group: 'World', img: 'bitcoin', render: (el, d) => renderQuotes(el, d.sections.crypto, { kind: 'crypto' }) },
    { id: 'fixed', title: 'Fixed income', menu: 'Fixed income', group: 'Kenya', img: 'skyline', render: renderFixed },
    { id: 'macro', title: 'Economy and shilling', menu: 'Economy and FX', group: 'Kenya', img: 'nairobi', render: renderMacro },
    { id: 'health', title: 'Data health', menu: 'Data health', group: 'Kenya', img: 'towers', quiet: true, render: renderHealth }, // reached from the foot of the page and the search box
    { id: 'privacy', title: 'How your data is kept', menu: 'Privacy', group: 'Kenya', img: 'skyline', quiet: true, render: (el) => { if (!el.querySelector('.legal')) el.innerHTML = `<div class="legal">${window.MPLegal.privacy}</div>`; } },
    { id: 'terms', title: 'Terms of use', menu: 'Terms of use', group: 'Kenya', img: 'towers', quiet: true, render: (el) => { if (!el.querySelector('.legal')) el.innerHTML = `<div class="legal">${window.MPLegal.terms}</div>`; } },
  ];

  // ---------- utils ----------
  const $ = (s, r = document) => r.querySelector(s);
  const h = (tag, attrs = {}, html = '') => { const e = document.createElement(tag); for (const [k, v] of Object.entries(attrs)) { if (v === undefined || v === null || v === false) continue; if (k === 'class') e.className = v; else if (k === 'style') e.style.cssText = v; else e.setAttribute(k, v); } if (html) e.innerHTML = html; return e; };
  const logo = (sym, size) => window.MPLogos?.logo(sym, size) || '';
  const coName = (sym) => window.MPLogos?.name(sym) || '';
  // marks an element for the data overview (overview.js: right-click, press and hold, or Enter)
  const ov = (ref, focus = true) => ` data-ov="${esc(ref)}"${focus ? ' tabindex="0"' : ''}`;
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
    return `<p class="upd" title="${esc(tip || '')}">Updated at ${t}<span class="upd-ago" data-ago="${d.getTime()}">(${ago(d)})</span></p>`;
  }
  const tickAgo = () => document.querySelectorAll('.upd-ago[data-ago]').forEach((e) => { e.textContent = `(${ago(new Date(+e.dataset.ago))})`; });
  const TIP = {
    equities: 'When prices were last pulled from AIB DigiTrader into the sheet',
    indices: 'When the newest index close was last read from nse.co.ke or the sheet. The NSE publishes index levels once a day, after the close.',
    breadth: 'Time of the latest DigiTrader pull in this intraday series',
    world: 'When the site last fetched these quotes from Yahoo Finance (quotes themselves can be delayed)',
    sheetTab: 'When the sheet script last refreshed this table (its Last Updated column)',
    cbk: 'When the site last read this from the Central Bank of Kenya statistics. CBK publishes on its own schedule; the dates on the cards are the data dates.',
    auctions: "When the site last checked CBK's lists of bond prospectuses and results",
    trades: 'When the site last read bond trades from the Central Bank of Kenya, which publishes them a few days after they happen',
    sheetMacro: "When the site last read the Dashboard's CBK block in the sheet",
    cbkFx: "When the site last read the sheet's CBK_FX tab (CBK publishes one rate per business day)",
    yahoo: 'When the site last fetched these quotes from Yahoo Finance (quotes themselves can be delayed)',
    company: 'When the site last checked the Nairobi Securities Exchange for new entries',
    news: 'When the headline list was last rebuilt from the news feeds',
    history: 'When the historical price files were last rebuilt from the sheet',
  };

  function spark(values, { w = 120, h = 32, color, area = true } = {}) {
    const v = (values || []).filter(isNum);
    if (v.length < 2) return '';
    const min = Math.min(...v), max = Math.max(...v), rng = max - min || 1;
    const pts = v.map((y, i) => [(i / (v.length - 1)) * w, h - 2 - ((y - min) / rng) * (h - 4)]);
    const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join('');
    const c = color || 'var(--c-rest)'; // neutral: the line covers weeks, the green or red figure beside it only the day
    let len = 0; for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">${area ? `<path class="area" d="${d}L${w},${h}L0,${h}Z" fill="${c}"/>` : ''}<path class="line" d="${d}" stroke="${c}" style="--len:${Math.ceil(len)}"/></svg>`;
  }

  const io = 'IntersectionObserver' in window ? new IntersectionObserver((ents) => ents.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { threshold: 0.08, rootMargin: '0px 0px -40px 0px' }) : null;
  const observe = (el) => { if (io && !reduceMotion) io.observe(el); else el.classList.add('in'); };

  function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 3200); }

  // ---------- shell ----------
  // One section is on screen at a time; the menu, the phone tab bar and the URL hash pick it.
  const HOME = 'equities';
  const hashId = () => location.hash.slice(1).split('/')[0]; // #equities/SCOM is a share on the stocks page (overview.js)
  function buildShell() {
    const menu = $('#navMenu'); const wrap = $('#sections');
    const item = (s) => `<li role="none"><a role="menuitem" href="#${s.id}" data-target="${s.id}">${icon(s.id)}<span class="mi-title">${esc(s.both || s.menu)}</span></a></li>`;
    const order = [...GROUPS.map((g) => [g, SECTIONS.filter((s) => s.group === g && !s.under && !s.quiet)]), ['More', SECTIONS.filter((s) => !GROUPS.includes(s.group))]].filter(([, l]) => l.length);
    menu.innerHTML = `<li role="none" class="mi-find"><input type="search" class="input" placeholder="Find a share, bond or page" aria-label="Find a share, bond or page" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="false" aria-controls="findList"><ul id="findList" role="listbox" hidden></ul></li><li role="none"><a role="menuitem" href="#portfolio" class="mi-pf">${icon('portfolio')}<span class="mi-title">My portfolio</span></a></li>`
      + order.map(([g, l]) => `<li class="mi-group" role="presentation">${g}</li>${l.map(item).join('')}`).join('');
    menu.insertAdjacentHTML('beforeend', '<li role="none" class="mi-tabs"><button type="button" role="menuitem" class="pill-btn" data-pick>Choose the tabs below</button><button type="button" role="menuitem" class="pill-btn" data-theme-too>Light or dark</button></li>');
    drawTabs(); finder(menu.querySelector('.mi-find'));

    for (const s of SECTIONS) {
      const sec = h('section', { class: 'sec', id: s.id, 'aria-labelledby': `${s.id}-t` });
      const H = s.id === HOME ? 'h2' : 'h1';
      sec.innerHTML = `<header class="sec-head"><${H} class="sec-title" id="${s.id}-t">${s.title}</${H}>${pairSwitch(s)}<span class="sec-meta" data-meta></span></header><div class="sec-inner" data-body>${window.MPSkel(s.id)}</div>`;
      wrap.append(sec);
    }

    const dd = $('#navDropdown'); const btn = dd.querySelector('.dropdown-btn');
    const close = () => { dd.classList.remove('open'); btn.setAttribute('aria-expanded', 'false'); };
    btn.addEventListener('click', (e) => { e.stopPropagation(); const o = dd.classList.toggle('open'); btn.setAttribute('aria-expanded', String(o)); if (o) menu.querySelector('a')?.focus({ preventScroll: true }); });
    document.addEventListener('click', (e) => { if (!dd.contains(e.target)) close(); });
    document.addEventListener('keydown', (e) => {
      if (!dd.classList.contains('open')) return;
      if (e.key === 'Escape') { close(); btn.focus(); }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); const items = [...menu.querySelectorAll('[role=menuitem]')].filter((x) => x.offsetParent); const i = items.indexOf(document.activeElement);
        items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus();
      }
    });
    menu.querySelector('[data-pick]').addEventListener('click', () => { close(); chooseTabs(); });
    menu.querySelector('[data-theme-too]').addEventListener('click', () => $('#themeBtn').click());
    $('#findBtn').addEventListener('click', (e) => { e.stopPropagation(); dd.classList.add('open'); btn.setAttribute('aria-expanded', 'true'); menu.scrollTop = 0; menu.querySelector('.mi-find input').focus(); });
    $('#toTop').addEventListener('click', () => { window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' }); $('#main').focus({ preventScroll: true }); });
    document.addEventListener('click', (e) => {
      const a = e.target.closest('a[data-target], a.mi-pf'); if (!a) return;
      close(); if (!a.dataset.target) return; // the portfolio opens from its hash (portfolio.js)
      e.preventDefault(); showView(a.dataset.target, { push: true });
    });
    window.addEventListener('popstate', (e) => { if (e.state?.mpov) return; const id = hashId(); if (id !== 'portfolio') showView(id || HOME); }); // a popup moves over the page, not away from it

    $('#themeBtn').addEventListener('click', () => {
      const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
      document.documentElement.dataset.theme = t; try { localStorage.setItem('nmp-theme', t); } catch {}
      document.querySelector('meta[name=theme-color]').content = '#17171A';
    });

    showView(hashId());
    // a section link (#fixed) picks the view; keep the browser from also scrolling down to that element
    if (location.hash) addEventListener('load', () => setTimeout(() => window.scrollTo(0, 0), 0), { once: true });
  }

  // two short pages that share one line of the menu: a switch beside the title moves between them
  function pairSwitch(s) {
    const a = s.pair ? s : SECTIONS.find((x) => x.id === s.under); if (!a) return ''; const b = SECTIONS.find((x) => x.id === a.pair);
    return `<nav class="seg pair" aria-label="${esc(a.both)}">${[a, b].map((x) => `<a href="#${x.id}" data-target="${x.id}">${esc(x.menu)}</a>`).join('')}</nav>`;
  }
  // the search box at the top of the menu: shares and bonds open their overview, pages open themselves
  function findable() {
    const S = current?.sections || {}; const seen = new Set(); const bond = (issue, ref, due) => (seen.has(issue) ? null : (seen.add(issue), { t: issue, n: `Treasury bond${due ? `, due ${String(due).slice(0, 4)}` : ''}`, ov: ref }));
    return [...SECTIONS.map((s) => ({ t: '', n: s.menu === s.title ? s.title : `${s.menu}${s.title.toLowerCase().includes(s.menu.toLowerCase()) ? '' : `: ${s.title}`}`, to: s.id, ic: s.id })), { t: '', n: 'My portfolio', to: 'portfolio', ic: 'portfolio' },
      ...[...(S.equities?.rows || [])].sort((a, b) => (b.mc || 0) - (a.mc || 0)).map((r) => ({ t: r.s, n: coName(r.s) || r.sec, ov: `stock:${r.s}` })), ...(S.fixedIncome?.trades?.rows || []).map((r) => bond(r.issue, `trade:${r.issue}`, r.maturity)),
      ...(S.fixedIncome?.auctions || []).flatMap((a) => (a.bonds || []).map((b) => bond(b.issue, `bond:${b.isin || b.issue}|${a.settlementDate}`, b.maturity)))].filter(Boolean);
  }
  function finder(box) {
    const input = box.querySelector('input'), list = box.querySelector('ul'); let hits = [], at = 0;
    const draw = () => {
      hits = window.MPMarket.find(findable(), input.value); at = Math.min(at, Math.max(0, hits.length - 1)); const on = !!input.value.trim();
      list.hidden = !on; input.setAttribute('aria-expanded', String(on)); if (hits.length) input.setAttribute('aria-activedescendant', `find${at}`); else input.removeAttribute('aria-activedescendant');
      list.innerHTML = hits.map((x, i) => `<li role="option" id="find${i}" data-i="${i}" aria-selected="${i === at}">${x.t && !x.t.includes('/') ? logo(x.t, 20) : icon(x.ic || 'fixed')}<span>${x.t ? `<b>${esc(x.t)}</b> ` : ''}${esc(x.n)}</span></li>`).join('') || (on ? '<li class="none" role="option" aria-disabled="true">Nothing found</li>' : '');
    };
    const go = (x) => {
      if (!x) return; const r = box.getBoundingClientRect(); input.value = ''; at = 0; draw(); input.blur(); $('#navDropdown').classList.remove('open'); $('#navDropdown .dropdown-btn').setAttribute('aria-expanded', 'false');
      if (x.to === 'portfolio') location.hash = '#portfolio'; else if (x.to) showView(x.to, { push: true }); else window.MPOverview?.open(x.ov, innerWidth < 1000 ? { x: 20, y: 90 } : { x: r.right + 24, y: r.top });
    };
    input.addEventListener('input', () => { at = 0; draw(); });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); if (hits.length) { at = (at + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length; draw(); } }
      else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); go(hits[at]); } else if (e.key === 'Escape' && input.value) { e.stopPropagation(); input.value = ''; draw(); }
    });
    list.addEventListener('mousedown', (e) => e.preventDefault()); // keeps the box in focus until the click lands
    list.addEventListener('click', (e) => { const li = e.target.closest('[data-i]'); if (li) { e.stopPropagation(); go(hits[+li.dataset.i]); } });
    input.addEventListener('blur', () => { list.hidden = true; input.setAttribute('aria-expanded', 'false'); }); input.addEventListener('focus', () => { if (input.value) draw(); });
  }

  // ---------- phone tab bar: up to four sections of the reader's choice, then the portfolio ----------
  const TAB_NAMES = { equities: 'Stocks', calendar: 'Calendar', documents: 'Reports', history: 'History', global: 'World', fixed: 'Rates', macro: 'Economy' };
  const tabName = (s) => TAB_NAMES[s.id] || s.menu;
  function tabIds() {
    let ids = null; try { ids = JSON.parse(localStorage.getItem('nmp-tabs')); } catch {}
    ids = Array.isArray(ids) ? SECTIONS.map((s) => s.id).filter((id) => ids.includes(id)).slice(0, 4) : [];
    return ids.length ? ids : ['equities', 'global', 'fixed', 'news'];
  }
  function drawTabs() {
    const list = tabIds().map((id) => SECTIONS.find((s) => s.id === id)); const box = $('#tabs');
    box.style.setProperty('--n', list.length + 1);
    box.innerHTML = list.map((s) => `<a href="#${s.id}" data-target="${s.id}">${icon(s.id)}<span>${esc(tabName(s))}</span></a>`).join('') + `<a href="#portfolio" class="mi-pf">${icon('portfolio')}<span>Portfolio</span></a>`;
  }
  function chooseTabs() {
    const on = tabIds(); const dlg = h('dialog', { class: 'tabs-dlg', 'aria-labelledby': 'tabsT' }, `<form method="dialog"><h2 id="tabsT">Tabs at the bottom</h2><p class="muted small">Pick up to four. My portfolio always stays.</p>${SECTIONS.filter((s) => !s.quiet).map((s) => `<label><input type="checkbox" value="${s.id}"${on.includes(s.id) ? ' checked' : ''}>${icon(s.id)}<span>${esc(s.menu)}</span></label>`).join('')}<div class="row"><button class="pill-btn" value="no">Cancel</button><button class="pill-btn main" value="yes">Save</button></div></form>`);
    const boxes = [...dlg.querySelectorAll('input')]; const picked = () => boxes.filter((b) => b.checked).map((b) => b.value);
    const limit = () => { const n = picked().length; boxes.forEach((b) => { b.disabled = !b.checked && n >= 4; }); dlg.querySelector('[value=yes]').disabled = !n; };
    dlg.addEventListener('change', limit); limit();
    dlg.addEventListener('close', () => {
      if (dlg.returnValue === 'yes') { try { localStorage.setItem('nmp-tabs', JSON.stringify(picked())); } catch {} drawTabs(); showView(document.body.dataset.view); }
      dlg.remove(); $('#navDropdown .dropdown-btn').focus();
    });
    document.body.append(dlg); dlg.showModal();
  }

  // the photograph behind the page title: the next one fades in over the last once it has loaded
  function setBanner(name) {
    const box = $('#banner'); if (!box || box.dataset.name === name) return; box.dataset.name = name;
    const src = photo(name, innerWidth * Math.min(2, devicePixelRatio || 1) > 900 ? 1600 : 800); const pre = new Image(); pre.fetchPriority = 'high';
    pre.onload = () => {
      if (box.dataset.name !== name) return;
      const el = h('i', { style: `--img:url("${pre.src}")` }); const old = [...box.children]; box.append(el);
      const a = window.MPMotion?.run(el, [{ opacity: 0 }, { opacity: 1 }], { duration: 600, easing: 'ease' }); const done = () => old.forEach((x) => x.remove());
      if (a) a.onfinish = done; else done();
    };
    pre.src = src;
  }

  let shown = null; const due = new Map(); // due: section -> data it has not drawn yet
  function showView(id, { push = false } = {}) {
    if (!SECTIONS.some((s) => s.id === id)) id = HOME;
    document.querySelectorAll('.sec').forEach((s) => s.classList.toggle('open', s.id === id));
    document.querySelectorAll('a[data-target]').forEach((a) => { const on = a.dataset.target === id || (a.closest('#navMenu') && SECTIONS.some((s) => s.id === id && s.under === a.dataset.target)); a.classList.toggle('on', on); if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    const was = shown; shown = id; document.body.dataset.view = id; drawDue(id);
    setBanner(SECTIONS.find((s) => s.id === id).img);
    if (was && was !== id) window.MPMotion?.view();
    if (push) {
      if (location.hash !== `#${id}`) history.pushState(null, '', `#${id}`);
      if (document.body.classList.contains('pf-on')) window.dispatchEvent(new PopStateEvent('popstate')); // lets the portfolio view close itself
      window.scrollTo(0, 0);
    }
  }
  // kept for callers that open a section by element
  const toggleSection = (sec) => showView(sec.id, { push: true });

  function setMeta(id, chips) {
    const el = document.querySelector(`#${id} [data-meta]`);
    if (!el) return;
    el.innerHTML = chips.filter(Boolean).map((c) => `<span class="chip ${c.cls || ''}"${c.title ? ` title="${esc(c.title)}"` : ''}>${esc(c.text)}</span>`).join('');
  }

  // ---------- hero ----------
  // The page headline is the market itself, in one or two sentences (market.js).
  const nasi = (d) => (d.sections.indices?.rows || []).find((r) => r.name === 'NASI');
  /** what market.js needs to measure each share's push on the NASI: the shares, the index, the day of the prices and the trading day before it */
  function marketDay(d) {
    const E = d.sections.equities || {}; const day = String(E.asOf || '').slice(0, 10);
    return { rows: E.rows || [], index: nasi(d), day, prevDay: (E.histDates || []).filter((x) => x < day).pop() };
  }
  function headline(d, S) {
    const m = marketDay(d); const today = m.day === eatParts(Date.now()).key;
    return window.MPMarket.headline({ ...m, name: (s) => coName(s) || s, open: S.state === 'open' && today, today });
  }
  function renderHero(d) {
    const st = d.status || {};
    const gen = new Date(d.generatedAt);
    // The time of the prices themselves. The sheet's own clock keeps running when its feed has stopped, so it is not used here.
    const now = Date.now(); const E = d.sections.equities; const key = eatParts(now).key; const S = nseSession(now, st);
    const read = parseTime(E?.asOf); const day = String(E?.asOf || '').slice(0, 10);
    const priced = read && E.official?.day === day ? new Date(eatAt(eatParts(+read), nseClose(day))) : read; // the official close is out
    const { old } = window.MPDays.priceState(priced, now, isHolidayToday(st, key));
    const maybe = S.state === 'open' && day !== key && window.MPDays.expected(key); // Idd and the like, until the notice is out
    const latest = priced && priced <= now + 60_000 ? priced : gen;
    $('#stampTime').textContent = `${timeEAT(latest)} EAT, ${dateEAT(latest).replace(',', '')}`;
    const waiting = !(d.live && liveAt) && now - gen > 40 * 60_000; // no live feed, and the snapshot is old
    $('#stamp').classList.toggle('stale', old || waiting);
    $('#stampSub').textContent = maybe ? `${maybe} is expected today, so the NSE may be closed` : old ? (S.state === 'open' ? (day === key ? `No new NSE prices since ${timeEAT(latest)}` : 'No NSE prices have come in today') : 'Newer closing prices have not come in yet') : waiting ? 'Waiting for the next update' : '';
    $('#footStamp').textContent = `Snapshot ${dateEAT(gen)}, ${timeEAT(gen)} EAT.${CFG.feedUrl ? ' In trading hours the page checks for new NSE prices every 10 seconds.' : ' The page checks for new data every minute.'}`;

    // live pill follows the same clock as the countdown (sheet status only adds holidays)
    const pill = $('#livePill');
    pill.className = 'live-pill ' + (S.state === 'open' ? 'open' : S.state === 'pre' ? 'pre' : 'closed');
    const word = S.state === 'open' ? 'open' : S.holiday ? 'holiday' : 'closed'; pill.querySelector('.live-text').innerHTML = `<span class="lg">NSE ${word}</span><span class="sm">${word[0].toUpperCase()}${word.slice(1)}</span>`;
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
    $('#heroTitle').textContent = headline(d, S);
    const kpis = [
      idx[0] && { ov: `index:${idx[0].name.toUpperCase().replace(/\s+/g, '')}`, hue: 'orange', img: 'skyline', name: idx[0].name, val: idx[0].level, chg: idx[0].pct, asof: `Close ${prettyDate(idx[0].asOf)}`, spark: idx[0].h, to: 'indices' },
      v.length && { ov: 'breadth:NSE', hue: 'cream', img: 'towers', name: 'Breadth', html: `${adv}<small>up</small> ${dec}<small>down</small>`, sub: `${pct(ew)} average move`, asof: `${v.length} stocks`, to: 'sectors' },
      usd && { ov: 'fx:USD', hue: 'brass', img: 'nairobi', name: 'USD/KES', val: usd.value, chg: usd.pct, asof: `CBK, ${prettyDate(usd.asOf)}`, to: 'macro' },
      spx && { ov: `q:${spx.symbol || spx.name}`, hue: 'photo', img: 'earth', name: 'S&P 500', val: spx.price, chg: spx.pct, asof: 'US index', spark: spx.spark, to: 'global' },
      brent && { ov: `q:${brent.symbol || brent.name}`, hue: 'photo', img: 'rig', name: 'Brent', val: brent.price, chg: brent.pct, asof: 'USD per barrel', spark: brent.spark, to: 'commodities' },
      gold && { ov: `q:${gold.symbol || gold.name}`, hue: 'photo', img: 'gold', name: 'Gold', val: gold.price, chg: gold.pct, asof: 'USD per ounce', spark: gold.spark, to: 'commodities' },
      btc && { ov: `crypto:${btc.symbol}`, hue: 'photo', img: 'bitcoin', name: 'Bitcoin', val: btc.price, chg: btc.pct, asof: 'USD, 24 hours', spark: btc.spark, dec: 0, to: 'crypto' },
    ].filter(Boolean);
    const wrap = $('#kpis');
    const firstDraw = wrap.children.length !== kpis.length || !!wrap.querySelector('.wait');
    if (firstDraw) wrap.innerHTML = kpis.map((k) => `<a class="kpi" href="#${k.to}" data-target="${k.to}" data-hue="${k.hue}"${k.img ? ` style="--img:url(${new URL(photo(k.img, innerWidth <= 600 ? 400 : 800), document.baseURI)})"` : ''}><span class="k-name"></span><span class="k-body"><span class="k-val"></span><span class="k-chg"></span><span class="k-asof"></span><span class="k-spark"></span></span></a>`).join('');
    kpis.forEach((k, i) => {
      const el = wrap.children[i]; el.dataset.ov = k.ov;
      el.querySelector('.k-name').textContent = k.name;
      const val = el.querySelector('.k-val');
      if (k.html) val.innerHTML = k.html; else MPRoll(val, isNum(k.val) ? fmt(k.val, k.dec) : '—');
      const c = el.querySelector('.k-chg');
      if (k.sub) c.textContent = k.sub;
      else { c.textContent = isNum(k.chg) ? `${arrow(k.chg)} ${pct(k.chg)}` : ''; }
      el.querySelector('.k-asof').textContent = k.asof || '';
      el.querySelector('.k-spark').innerHTML = spark(k.spark, { w: 120, h: 40, color: 'currentColor' });
    });

    if (firstDraw) [...wrap.children].forEach((el, i) => window.MPMotion?.reveal(el, 80 + i * 60));

    // ticker tape
    const items = eq.filter((r) => isNum(r.p)).map((r) => `<span class="tape-item"${ov(`stock:${r.s}`, false)}>${logo(r.s, 20)}<b>${esc(r.s)}</b>${fmt(r.p)} <span class="${cls(r.pct)}">${arrow(r.pct)} ${pct(r.pct)}</span></span>`).join('');
    const tape = $('#tape');
    if (items) { tape.innerHTML = `<span class="tape-set">${items}</span><span class="tape-set" aria-hidden="true">${items}</span>`; tape.style.setProperty('--tape-dur', `${Math.max(40, eq.length * 2.2)}s`); }
    else tape.innerHTML = '<span class="tape-item muted">NSE prices appear here once the sheet feed is connected.</span>';
  }

  // ---------- equities ----------
  const eqState = { q: '', sector: 'All', view: 'table' };
  let prevPrices = new Map();

  function renderEquities(el, d) {
    const S = d.sections.equities;
    if (!S?.rows?.length) { el.innerHTML = `<div class="empty">No NSE prices in this snapshot yet.</div>`; setMeta('equities', [{ text: 'Waiting for data', cls: 'warn' }]); return; }
    const eqUpd = firstTime(S.updatedAt, S.asOf);
    setMeta('equities', [S.stale && { text: 'Stale copy', cls: 'warn' }]);
    const rows = S.rows;
    const sectors = ['All', ...[...new Set(rows.map((r) => r.sec))].sort()];
    if (!el.querySelector('.controls')) {
      el.innerHTML = `
        <div data-upd></div>
        <div class="movers"></div>
        <div data-away></div>
        <div class="brief" data-brief></div>
        <p class="ex-share"><button type="button" class="pill-btn" data-share-day>Share the day as a picture</button></p>
        <div class="controls">
          <input class="input" type="search" placeholder="Search ticker or company…" aria-label="Search ticker or company">
          <select class="select" aria-label="Filter by sector"></select>
          <div class="seg" role="group" aria-label="View"><button type="button" data-v="table" class="on" aria-pressed="true">Table</button><button type="button" data-v="perf" aria-pressed="false">Performance</button><button type="button" data-v="heat" aria-pressed="false">Heatmap</button></div>
        </div>
        <div class="eq-view"></div>`;
      el.querySelector('.input').addEventListener('input', (e) => { eqState.q = e.target.value.trim().toUpperCase(); drawEq(); });
      el.querySelector('.select').addEventListener('change', (e) => { eqState.sector = e.target.value; drawEq(); });
      el.querySelector('[data-share-day]').addEventListener('click', (e) => sharePicture(e.currentTarget, () => { const m = marketDay(current); return MPExtra.shareDay({ ...m, open: nseSession(Date.now(), current.status || {}).state === 'open' && m.day === eatParts(Date.now()).key, when: prettyDate(m.day) }, (s) => coName(s) || s); }));
      el.querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => { eqState.view = b.dataset.v; el.querySelectorAll('.seg button').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); }); drawEq(); }));
    }
    el.querySelector('[data-upd]').innerHTML = updLine(eqUpd, TIP.equities);
    const sel = el.querySelector('.select');
    sel.innerHTML = sectors.map((s) => `<option ${s === eqState.sector ? 'selected' : ''}>${esc(s)}</option>`).join('');

    // movers
    const withPct = rows.filter((r) => isNum(r.pct));
    const g = [...withPct].sort((a, b) => b.pct - a.pct).slice(0, 5).filter((r) => r.pct > 0);
    const l = [...withPct].sort((a, b) => a.pct - b.pct).slice(0, 5).filter((r) => r.pct < 0);
    const maxAbs = Math.max(1, ...withPct.map((r) => Math.abs(r.pct)));
    const mv = (r) => `<div class="mover"${ov(`stock:${r.s}`)}><span class="bar" style="--w:${(Math.abs(r.pct) / maxAbs).toFixed(3)};width:100%;background:${r.pct >= 0 ? 'var(--up-bg)' : 'var(--down-bg)'}"></span><span class="symcell">${logo(r.s, 22)}<b>${esc(r.s)}</b></span><span class="nm" title="${esc(coName(r.s))}">${esc(coName(r.s) || r.sec)}</span><span class="px">${fmt(r.p)}</span><span class="pc ${cls(r.pct)}">${pct(r.pct)}</span></div>`;
    const movers = el.querySelector('.movers');
    movers.innerHTML = `<div class="mover-col"><h3>Top gainers</h3>${g.map(mv).join('') || '<div class="muted small">No gainers</div>'}</div><div class="mover-col"><h3>Top losers</h3>${l.map(mv).join('') || '<div class="muted small">No losers</div>'}</div>`;
    observe(movers); brief(el.querySelector('[data-brief]'), d); window.MPExtra?.away(el.querySelector('[data-away]'), d, marketDay(d).day, (s) => coName(s) || s);

    function drawEq() {
      const view = el.querySelector('.eq-view');
      const match = (r) => (eqState.sector === 'All' || r.sec === eqState.sector) && (!eqState.q || r.s.includes(eqState.q) || (r.name || coName(r.s)).toUpperCase().includes(eqState.q));
      const list = rows.filter(match);
      if (eqState.view === 'heat') { const known = new Set(rows.map((r) => r.s)); view.innerHTML = heatmap([...list, ...(S.suspended || []).filter((r) => !known.has(r.s) && match(r))], new Set((S.suspended || []).map((r) => r.s)), view.clientWidth); view.classList.add('in'); return; }
      if (eqState.view === 'perf' && window.MPRisk) {
        const show = () => MPRisk.performance(d, list, riskTools).then((html) => { if (eqState.view === 'perf') { view.innerHTML = html; view.classList.add('in'); } }, () => { if (eqState.view === 'perf') MPRetry(view, 'The price history could not be loaded. Check the connection.', show); }); show();
        return;
      }
      const cols = [['s', 'Ticker', 'l'], ['sec', 'Sector', 'l hide-sm'], ['p', 'Price'], ['c', 'Chg', 'hide-sm'], ['pct', '% Chg', '', 'desc'], ['h', `${(S.histDates || []).length || ''}D trend`, 'hide-sm nosort'], ['mc', 'Mkt cap', 'hide-sm'], ['pe', 'P/E', 'hide-sm'], ['dy', 'Div yld', 'hide-sm']];
      // sorting and the 10-row collapse come from tables.js (state survives the 30 s refresh)
      const th = cols.map(([k, t, c = '', def]) => `<th class="${c}" data-k="${k}"${def ? ` data-tx-default="${def}"` : ''} scope="col">${t}</th>`).join('');
      const tr = list.map((r) => {
        const old = prevPrices.get(r.s); const fl = isNum(old) && isNum(r.p) && old !== r.p ? (r.p > old ? 'flash-up' : 'flash-down') : '';
        return `<tr class="${fl}"${ov(`stock:${r.s}`)}><td class="sym l" data-sort="${esc(r.s)}"><span class="symcell" title="${esc(coName(r.s))}">${logo(r.s, 22)}${esc(r.s)}</span></td><td class="sec l hide-sm">${esc(r.sec)}</td><td${isNum(r.last) && S.official ? ` title="Last trade ${fmt(r.last)}"` : ''}>${fmt(r.p)}</td><td class="hide-sm ${cls(r.c)}">${isNum(r.c) ? (r.c > 0 ? '+' : '') + fmt(r.c, 2) : '—'}</td><td><span class="pct-pill ${cls(r.pct)}">${pct(r.pct)}</span></td><td class="hide-sm">${spark(r.h, { w: 90, h: 24, area: false })}</td><td class="hide-sm" data-sort="${isNum(r.mc) ? r.mc : ''}">${big(r.mc)}</td><td class="hide-sm">${fmt(r.pe, 1)}</td><td class="hide-sm">${r.dy > 0 ? fmt(r.dy, 1) + '%' : '—'}</td></tr>`;
      }).join('');
      const figs = window.MPMetrics?.figuresAsOf(S.fundamentalsDates, ['mc', 'pe', 'dy'], prettyDate);
      view.innerHTML = `<div class="table-wrap"><table class="data"><thead><tr>${th}</tr></thead><tbody>${tr || `<tr><td colspan="9" class="l muted">No match</td></tr>`}</tbody></table></div>${figs ? `<p class="muted small hide-sm eq-asof">${esc(figs)}</p>` : ''}`;
      view.classList.add('in');
    }
    drawEq();
    prevPrices = new Map(rows.map((r) => [r.s, r.p]));
  }

  async function sharePicture(btn, make) {
    btn.disabled = true; try { if (await make() === 'saved') toast('The picture is in your downloads'); } catch (e) { console.error(e); toast('The picture could not be made'); } btn.disabled = false;
  }
  window.MPShare = sharePicture;

  // under the movers: the day in a few sentences, the days ahead, and each share's push on the NASI (market.js works them out)
  function brief(box, d) {
    const M = window.MPMarket; const S = nseSession(Date.now(), d.status || {}); const m = marketDay(d); const key = eatParts(Date.now()).key; const open = S.state === 'open' && m.day === key; const name = (s) => coName(s) || s;
    const said = M.story({ ...m, market: d.sections.market, name, open }); const E = M.effects(m.rows, m.index, m.day, m.prevDay);
    const soon = M.ahead({ today: key, days: 14, ...(d.soon || {}), fixed: d.sections.fixedIncome, bills: window.MPBond?.billAuctions, holiday: window.MPDays.holiday, name }).slice(0, 8);
    const when = (x) => (x === key ? 'Today' : fmtEAT(new Date(`${x}T09:00:00Z`), { weekday: 'short', day: 'numeric', month: 'short' }));
    const line = (x) => (x.to ? `<a href="#${x.to}" data-target="${x.to}">${esc(x.text)}</a>` : `<span${ov(x.ref)}>${esc(x.text)}</span>`);
    let push = '';
    if (E) {
      const top = E.list.filter((x) => Math.abs(x.pts) >= 0.005).slice(0, 8).sort((a, b) => b.pts - a.pts); const max = Math.max(...top.map((x) => Math.abs(x.pts)), 0.01); const sg = (x) => `${x < 0 ? '−' : '+'}${Math.abs(x).toFixed(2)}`;
      if (top.length) push = `<div class="br-push"><h3>${E.live ? 'What is moving the NASI' : 'What moved the NASI'}</h3><p class="muted small">${E.live ? `Points added or taken since the last official close of ${fmt(E.base)}. All shares together: ${sg(E.sum)}.` : `Index points on ${esc(prettyDate(m.day))}. The NASI moved ${sg(E.actual)}.`}</p>${top.map((x) => `<div class="br-bar"${ov(`stock:${x.s}`)}><b>${esc(x.s)}</b><span class="br-track"><i class="${x.pts < 0 ? 'dn' : 'up'}" style="width:${(Math.abs(x.pts) / max * 50).toFixed(1)}%"></i></span><span class="${cls(x.pts)}">${sg(x.pts)}</span></div>`).join('')}</div>`;
    }
    box.innerHTML = `<div class="br-text">${said.length ? `<h3>${open ? 'So far today' : 'The day in short'}</h3><ul class="br-say">${said.map((x) => `<li>${line(x)}</li>`).join('')}</ul>` : ''}${soon.length ? `<h3>The next two weeks</h3><ul class="br-soon">${soon.map((x) => `<li><time datetime="${x.d}">${when(x.d)}</time>${line(x)}</li>`).join('')}</ul>` : ''}</div>${push}`;
  }

  // four steps each way, so neighbouring tiles are easy to tell apart; colours are --hu1..4 / --hd1..4 in style.css
  const HEAT_STEPS = [1, 3, 5];
  function heatStyle(p) {
    const k = !isNum(p) ? 'none' : p === 0 ? 'flat' : `${p > 0 ? 'u' : 'd'}${1 + HEAT_STEPS.filter((x) => Math.abs(p) >= x).length}`;
    return `background:var(--h${k});color:var(--h${k}-t)`;
  }
  function heatKey() {
    const sw = (k, t) => `<span><i style="background:var(--h${k})"></i>${t}</span>`;
    return `<div class="heat-key" aria-label="Heat map colours">${sw('d4', '−5% or more')}${sw('d3', '−3 to −5%')}${sw('d2', '−1 to −3%')}${sw('d1', 'under −1%')}${sw('flat', 'Unchanged')}${sw('u1', 'under +1%')}${sw('u2', '+1 to +3%')}${sw('u3', '+3 to +5%')}${sw('u4', '+5% or more')}${sw('susp', 'Suspended')}</div>`;
  }
  // One box for the whole market: a share takes the room its market value takes. The smallest ones, and those with no value, sit in a row below.
  function heatmap(list, suspended, width) {
    const W = Math.max(280, width || 900), H = W < 560 ? 620 : 560; const M = window.MPMarket.heat(list.map((r) => (suspended.has(r.s) ? { ...r, halted: true } : r)), W, H, W < 560 ? 1900 : 2600, 22);
    const at = (b, w, h) => `left:${(b.x / w * 100).toFixed(3)}%;top:${(b.y / h * 100).toFixed(3)}%;width:${(b.w / w * 100).toFixed(3)}%;height:${(b.h / h * 100).toFixed(3)}%`;
    const tip = (r) => `${coName(r.s) || r.name || r.s} ${fmt(r.p)} (${pct(r.pct)})${r.mc ? `, market value KES ${big(r.mc)}` : ''}`;
    const inner = (r, w, h) => `${w > 92 && h > 88 ? logo(r.s, 22) : ''}<b style="font-size:${Math.max(11, Math.min(26, w / 5.2, h / 2.4)).toFixed(0)}px">${esc(r.s)}</b>${h > 38 ? `<span${w < 60 ? ' class="s"' : ''}>${pct(r.pct, w < 60 ? 1 : 2)}</span>` : ''}`;
    const box = M.sectors.length ? `<div class="hm" style="height:${H}px">${M.sectors.map((s) => `<div class="hm-s" style="${at(s, W, H)}">${s.top ? `<h3 style="height:${s.top}px"${ov(`sector:${s.k}`)}>${esc(s.k)}</h3>` : ''}${s.tiles.map((t) => `<div class="hm-t"${ov(`stock:${t.r.s}`)} title="${esc(tip(t.r))}" style="${at(t, s.w, s.h)}"><div style="${heatStyle(t.r.pct)}">${inner(t.r, t.w, t.h)}</div></div>`).join('')}</div>`).join('')}</div>` : '';
    const small = M.small.map((r) => (r.halted ? `<div class="tile halted" title="${esc(r.name || coName(r.s) || r.s)}: trading suspended${isNum(r.p) ? `, last price ${fmt(r.p)}` : ''}"><b>${esc(r.s)}</b><span>Suspended</span></div>`
      : `<div class="tile"${ov(`stock:${r.s}`)} title="${esc(tip(r))}" style="${heatStyle(r.pct)}"><b>${esc(r.s)}</b><span>${pct(r.pct)}</span></div>`)).join('');
    return `${heatKey()}${box}${small ? `${box ? '<p class="group-title">Smaller shares, and those with no market value here</p>' : ''}<div class="heat-grid">${small}</div>` : ''}${box ? '<p class="muted small">Tiles are sized by market value. Dangote\'s depository receipt is in the row above this line, since its market value is that of the whole company.</p>' : ''}`;
  }
  const sum = (a, k) => a.reduce((s, r) => s + (isNum(r[k]) ? r[k] : 0), 0);
  const mean = (a) => { const v = a.filter(isNum); return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null; };

  // ---------- indices ----------
  function renderIndices(el, d) {
    const S = d.sections.indices; const intr = d.intraday;
    const parts = [];
    if (S?.rows?.length) {
      const iu = firstTime(S.updatedAt, d.generatedAt);
      setMeta('indices', [S.stale && { text: 'Stale copy', cls: 'warn' }]);
      parts.push(updLine(iu, TIP.indices));
      parts.push(`<div class="cards">${S.rows.map((r) => `<div class="card"${ov(`index:${r.name.toUpperCase().replace(/\s+/g, '')}`)}><div class="c-top"><span class="c-name">${esc(r.name)}</span><span class="c-sym">${esc(r.ric || '')}</span></div><div class="c-val">${fmt(r.level)}</div><div class="c-row ${cls(r.pct)}">${arrow(r.pct)} ${pct(r.pct)}</div>${spark(r.h, { w: 220, h: 40 })}<div class="c-foot">Close ${esc(prettyDate(r.asOf) || '—')}</div></div>`).join('')}</div>`);
    } else { setMeta('indices', [{ text: 'Index levels unavailable', cls: 'warn' }]); }
    const day = [intr, intr?.last].find((x) => x?.points?.length > 1); // before the open: the last session
    if (day) parts.push(breadthChart(day));
    else {
      parts.push(`<div class="chart-card"><h2>Intraday breadth</h2><p class="empty">The line starts at the second update of the trading day.</p></div>`);
    }
    el.innerHTML = `${parts.join('')}<div data-activity></div>`;
    window.MPActivity?.draw(el.querySelector('[data-activity]'), d); // activity.js: turnover, foreign investors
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
    const bars = P.map((p, i) => { const ha = (p.adv / maxN) * 40; return `<rect x="${(xs(i) - bw / 2).toFixed(1)}" y="${H - B - ha}" width="${bw.toFixed(1)}" height="${ha}" fill="var(--c-rest)" opacity=".35"/>`; }).join('');
    const ticks = [y0 + pad, 0, y1 - pad].filter((v, i, a) => a.indexOf(v) === i).map((v) => `<line class="grid" x1="${L}" x2="${W - R}" y1="${ys(v)}" y2="${ys(v)}"/><text x="${L - 6}" y="${ys(v) + 3}" text-anchor="end">${v.toFixed(2)}%</text>`).join('');
    const lab = (i) => { const t = String(P[i].t).match(/\d{1,2}:\d{2}/)?.[0] || ''; return `<text x="${xs(i)}" y="${H - 8}" text-anchor="middle">${t}</text>`; };
    let len = 0; for (let i = 1; i < P.length; i++) len += Math.hypot(xs(i) - xs(i - 1), ys(P[i].ew) - ys(P[i - 1].ew));
    const last = P[P.length - 1];
    const c = last.ew >= 0 ? 'var(--up)' : 'var(--down)';
    return `<div class="chart-card"><h2>Intraday breadth, ${esc(prettyDate(intr.day))}</h2>${updLine(last.t, TIP.breadth)}<div class="hlegend"><span class="hleg"><i style="background:${c}"></i>Average move of all stocks</span><span class="hleg"><i class="sq"></i>Stocks rising</span><span class="hleg"><b class="up">${last.adv} up</b><b class="down">${last.dec} down</b><b>${last.unch} flat</b></span></div>
      <svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Intraday average change">${ticks}<line class="zero" x1="${L}" x2="${W - R}" y1="${ys(0)}" y2="${ys(0)}"/>${bars}<path class="area" d="${line}L${xs(P.length - 1)},${ys(0)}L${xs(0)},${ys(0)}Z" fill="${c}"/><path class="line" d="${line}" stroke="${c}" style="--len:${Math.ceil(len)}"/>${lab(0)}${P.length > 2 ? lab(Math.floor(P.length / 2)) : ''}${lab(P.length - 1)}</svg></div>`;
  }

  // ---------- sectors ----------
  function renderSectors(el, d) {
    const rows = d.sections.equities?.rows || [];
    if (!rows.length) { el.innerHTML = '<div class="empty">Sector view needs NSE prices.</div>'; setMeta('sectors', [{ text: 'Waiting for data', cls: 'warn' }]); return; }
    const su = firstTime(d.sections.equities.updatedAt, d.sections.equities.asOf);
    setMeta('sectors', []);
    const by = {}; rows.forEach((r) => (by[r.sec] ||= []).push(r));
    const list = Object.entries(by).map(([s, rs]) => ({ s, n: rs.length, avg: mean(rs.map((r) => r.pct)), adv: rs.filter((r) => r.pct > 0).length, dec: rs.filter((r) => r.pct < 0).length, best: [...rs].sort((a, b) => (b.pct ?? -1e9) - (a.pct ?? -1e9))[0] })).sort((a, b) => (b.avg ?? -1e9) - (a.avg ?? -1e9));
    const m = Math.max(0.5, ...list.map((x) => Math.abs(x.avg || 0)));
    el.innerHTML = `${updLine(su, TIP.equities)}<div class="bars">${list.map((x) => {
      const w = (Math.abs(x.avg || 0) / m) * 50; const left = x.avg >= 0 ? 50 : 50 - w;
      return `<div class="bar-row"${ov(`sector:${x.s}`)}><span class="lbl">${esc(x.s)}<small>${x.adv} up, ${x.dec} down of ${x.n}${x.best ? `, best ${esc(x.best.s)}` : ''}</small></span><span class="track"><span class="fill" style="left:${left}%;width:${w}%;background:${x.avg >= 0 ? 'var(--up)' : 'var(--down)'};transform-origin:${x.avg >= 0 ? 'left' : 'right'}"></span></span><span class="meta ${cls(x.avg)}">${pct(x.avg)}</span></div>`;
    }).join('')}</div>`;
    observe(el.querySelector('.bars'));
  }

  // ---------- generic quotes (global / commodities / crypto / fx) ----------
  // coins held at one dollar (or that copy another coin) say little about the market: shown on request
  const STABLE = /^(USDT|USDC|USDS|USDE|SUSDE|SUSDS|DAI|USD1|USDG|PYUSD|FDUSD|TUSD|USDD|BUIDL|USYC|FIGR_HELOC|WBTC|CBBTC|STETH|WSTETH|WETH|WEETH)$/i;
  let stableOn = false;
  const weekdays = (a, b) => { let n = 0; for (let t = Date.parse(a) + 864e5; t <= Date.parse(b); t += 864e5) if (new Date(t).getUTCDay() % 6) n++; return n; };
  function renderQuotes(el, S, { kind, meta = true }) {
    if (!S?.quotes?.length) { el.innerHTML = `<div class="empty">No ${kind} data in this snapshot yet.</div>`; setMeta(kind, [{ text: 'Waiting for data', cls: 'warn' }]); return; }
    const times = S.quotes.map((q) => parseTime(q.time)).filter(Boolean).sort((a, b) => b - a);
    const qu = firstTime(S.updatedAt, times[0]);
    const tip = /sheet/i.test(S.source || '') ? TIP.sheetTab : /coingecko/i.test(S.source || '') ? 'When CoinGecko last updated these prices' : TIP.yahoo;
    if (meta) setMeta(kind, [S.stale && { text: 'Stale copy', cls: 'warn' }]);
    const stable = kind === 'crypto' ? S.quotes.filter((q) => STABLE.test(q.symbol || '')) : [];
    const quotes = stableOn ? S.quotes : S.quotes.filter((q) => !stable.includes(q));
    const newest = quotes.map((q) => q.day || '').sort().pop(); const today = eatParts(Date.now()).key;
    const groups = {}; quotes.forEach((q) => (groups[q.group || ''] ||= []).push(q));
    const tone = kind === 'macro-fx' ? () => 'flat' : cls; // a dearer dollar is neither good nor bad
    const card = (q, showGroup) => {
      const t = parseTime(q.time);
      const cur = q.currency && !/usd/i.test(q.currency) ? ` ${q.currency}` : '';
      const unit = q.unit || (kind === 'crypto' ? 'USD' : cur.trim());
      return `<div class="card"${ov(`${kind === 'crypto' ? 'crypto' : 'q'}:${q.symbol || q.name}`)}>${showGroup && q.group ? `<p class="kicker" style="margin:0 0 4px">${esc(q.group)}</p>` : ''}<div class="c-top"><span class="c-name">${q.image ? `<img class="coin" src="${esc(q.image)}" alt="" loading="lazy">` : ''}${esc(q.name)}</span><span class="c-sym">${esc(q.symbol || '')}</span></div>
        <div class="c-val">${fmt(q.price, kind === 'crypto' && q.price >= 1000 ? 0 : undefined)}<span class="c-unit">${esc(unit || '')}</span></div>
        <div class="c-row"><span class="${tone(q.pct)}">${arrow(q.pct)} ${pct(q.pct)}${kind === 'crypto' ? ' 24h' : ''}</span>${isNum(q.pct7d) ? `<span class="${tone(q.pct7d)}">7D ${pct(q.pct7d)}</span>` : ''}${isNum(q.ytd) ? `<span class="${tone(q.ytd)}">YTD ${pct(q.ytd)}</span>` : ''}</div>
        ${spark(q.spark, { w: 220, h: 40 })}
        <div class="c-foot">${[isNum(q.kes) ? `KES ${fmt(q.kes, q.kes >= 1000 ? 0 : 2)}` : '', isNum(q.mcap) ? `Mkt cap ${big(q.mcap, '$')}` : '', q.day ? (weekdays(q.day, newest) > 1 ? `<span class="old">No newer price since ${prettyDate(q.day)}</span>` : `Price of ${prettyDate(q.day)}`) : t ? `${eatParts(+t).key === today ? '' : `${fmtEAT(t, { day: 'numeric', month: 'short' })}, `}${timeEAT(t)} EAT` : (q.time ? esc(q.time) : ''), q.status && !/^(ok|live)$/i.test(q.status) ? esc(q.status) : ''].filter(Boolean).map((x) => `<span>${x}</span>`).join('')}</div></div>`;
    };
    const nG = Object.keys(groups).length;
    const useHeads = nG > 1 && quotes.length / nG >= 2.5; // otherwise show the group on each card
    const html = useHeads
      ? Object.entries(groups).map(([g, qs]) => `${g ? `<p class="group-title">${esc(g)}</p>` : ''}<div class="cards">${qs.map((q) => card(q)).join('')}</div>`).join('')
      : `<div class="cards">${quotes.map((q) => card(q, nG > 1)).join('')}</div>`;
    const extra = (S.tables || []).filter((t) => t.rows?.length).map((t) => `<details class="chart-card"><summary class="muted small" style="cursor:pointer">Full table: ${esc(String(t.name).replace(/^(Global|Mkt|CBK)_/, '').replace(/_/g, ' '))} (${t.rows.length} rows)</summary><div class="table-wrap" style="margin-top:10px"><table class="data"><thead><tr>${t.headers.map((x, i) => `<th class="${i ? '' : 'l'}">${esc(x)}</th>`).join('')}</tr></thead><tbody>${t.rows.map((r) => `<tr${tableRef(t, r, kind)}>${r.map((c, i) => `<td class="${i ? '' : 'l'} ${/%/.test(t.headers[i]) ? cls(parseFloat(String(c).replace(/[^0-9.\-]/g, ''))) : ''}">${esc(String(c).length > 40 ? String(c).slice(0, 40) + '…' : c)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>`).join('');
    const more = stable.length ? `<p class="q-more"><button type="button" class="pill-btn" data-stable aria-pressed="${stableOn}">${stableOn ? 'Hide' : 'Show'} stablecoins and similar (${stable.length})</button></p>` : '';
    el.innerHTML = updLine(qu, tip) + html + more + extra;
    el.querySelector('[data-stable]')?.addEventListener('click', () => { stableOn = !stableOn; renderQuotes(el, S, { kind, meta }); el.querySelector('[data-stable]').focus({ preventScroll: true }); });
    el.querySelectorAll('.cards').forEach(observe);
  }

  // overview ref for a row of a "full table" (the tables that list one instrument per row)
  function tableRef(t, r, kind) {
    const i = t.headers.findIndex((x) => /^(symbol|ric)$/i.test(x)); if (i < 0) return '';
    const n = t.headers.findIndex((x) => /^(index|name)$/i.test(x)); const id = r[i] || r[n];
    return id ? ov(`${kind === 'crypto' ? 'crypto' : 'q'}:${id}`) : '';
  }

  // ---------- data health: every source, its newest data, and what is known to be missing ----------
  const GAPS = [
    ['28 and 29 December 2026', 'The live feed was down. The closes, volumes and index levels come from the exchange\'s own price lists; the record of single trades is missing for good.'],
    ['TOPIX', 'No free daily source, so the last stored close is shown with its date.'],
    ['Foreign investors', 'Monthly figures, printed about a month after each quarter ends.'],
    ['Traded bond yields', 'The Central Bank publishes the trades some days after they happen.'],
    ['Shares that hardly trade', 'Volatility, beta and the Sharpe ratio are left out when the price moved in fewer than a quarter of the weeks.'],
  ];
  let newsAsked = false; // the headlines are a file of their own: read it once, and leave its row out until it is here
  function renderHealth(el, d) {
    const waiting = !news && !newsAsked; if (waiting) { newsAsked = true; loadNews(false).finally(() => renderHealth(el, current || d)); }
    const xs = window.MPMarket.health(d, { holiday: (k) => window.MPDays.holiday(k) || window.MPDays.expected(k), news }).filter((x) => x.id !== 'news' || !waiting); const late = xs.filter((x) => x.late); const none = (d.sections.equities?.rows || []).filter((r) => !r.mc).map((r) => r.s);
    const when = (x) => (x.at ? `${ago(new Date(x.at))}` : x.day ? prettyDate(x.day) : 'Nothing yet'); const gaps = [...GAPS, ...(none.length ? [['No market value', `${none.join(', ')}: the source has none, so these shares are left out of the heat map's sizes and the index sums.`]] : [])];
    el.innerHTML = `<p class="hl-say">${late.length ? `${xs.length - late.length} of ${xs.length} sources are up to date. Late: ${esc(late.map((x) => x.name.replace(/^(?!NSE|T-bill|P\/E)./, (c) => c.toLowerCase())).join(', '))}.` : `All ${xs.length} sources are up to date.`}</p>
      <div class="table-wrap"><table class="data no-tx"><thead><tr><th class="l">Data</th><th class="l hide-sm">Source</th><th class="l">Newest</th><th class="l hide-sm">State</th></tr></thead><tbody>${xs.map((x) => `<tr><td class="l hl-name"><a href="#${x.to}" data-target="${x.to}">${esc(x.name)}</a><small class="muted">${esc(x.what)}</small></td><td class="l hide-sm">${esc(x.source)}</td><td class="l">${esc(when(x))}<span class="hl-sm hl ${x.late ? 'bad' : 'ok'}">${x.late ? 'Late' : 'OK'}</span></td><td class="l hide-sm"><span class="hl ${x.late ? 'bad' : 'ok'}">${x.late ? 'Late' : 'Up to date'}</span></td></tr>`).join('')}</tbody></table></div><p class="muted small">Late means that the newest data is older than usual. Often the source itself has not published yet, for example around holidays.</p>
      <div class="chart-card"><h2>Known gaps</h2><dl class="hl-gaps">${gaps.map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join('')}</dl></div>`;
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
    const ch = c === null ? '' : c === 0 ? `<div class="c-row flat">■ unchanged${vs}</div>` : `<div class="c-row">${arrow(c)} ${c > 0 ? '+' : ''}${fmt(c, dp)}${x.unit === '%' ? ' pts' : ''}${vs}</div>`;
    return `<div class="card"${ov(`cbk:${x.key}`)}><div class="c-top"><span class="c-name">${esc(x.name)}</span></div><div class="c-val">${fmt(x.value, x.unit === '%' ? 2 : 1)}${unit}</div>${ch}${spark(x.h, { w: 220, h: 34 })}<div class="c-foot">${esc(prettyPeriod(x.asOf) || '—')}</div></div>`;
  }
  function renderMacro(el, d) {
    const M = d.sections.macro; const fx = d.sections.fx;
    if (!M?.rows?.length && !M?.indicators?.length && !fx?.quotes?.length) { el.innerHTML = '<div class="empty">No macro data in this snapshot yet.</div>'; return; }
    setMeta('macro', [M?.stale && { text: 'Stale copy', cls: 'warn' }]);
    const ind = macroCards(M);
    const groups = ['Policy & money market', 'Prices & growth', 'Commercial bank rates', 'External sector'];
    let html = ind.length ? updLine(firstTime(M?.indicatorsUpdatedAt, M?.updatedAt), TIP.cbk) : '';
    for (const g of [...groups, ...new Set(ind.map((x) => x.group).filter((x) => !groups.includes(x)))]) {
      const list = ind.filter((x) => x.group === g); if (!list.length) continue;
      html += `<p class="group-title">${esc(g)}</p><div class="cards">${list.map(indCard).join('')}</div>`;
    }
    const fxr = (M?.rows || []).filter((r) => !/%/.test(r.name));
    const fxRef = (n) => (/^(?:KES\/([A-Z]{3})|([A-Z]{3})(?:\(100\))?\/KES)$/.exec(String(n).trim()) || []).slice(1).find(Boolean);
    const fxCard = (r) => `<div class="card"${fxRef(r.name) ? ov(`fx:${fxRef(r.name)}`) : ''}><div class="c-top"><span class="c-name">${esc(r.name)}</span></div><div class="c-val">${fmt(r.value, 2)}</div>${isNum(r.pct) ? `<div class="c-row flat">${arrow(r.pct)} ${pct(r.pct)} on the day</div>` : ''}<div class="c-foot">As of ${esc(prettyDate(r.asOf) || '—')}</div></div>`;
    if (fxr.length) html += `<p class="group-title">Kenya shilling (CBK indicative)</p>${updLine(firstTime(M?.rowsUpdatedAt, M?.updatedAt), TIP.sheetMacro)}<div class="cards">${fxr.map(fxCard).join('')}</div>`;
    const cf = M?.cbkFx;
    if (cf?.rows?.length) html += `<div class="chart-card"><h2>CBK indicative rates, ${esc(prettyDate(cf.asOf))}</h2>${updLine(firstTime(cf.updatedAt, M?.updatedAt), TIP.cbkFx)}<div class="table-wrap"><table class="data"><thead><tr><th class="l">Currency</th><th class="l hide-sm">Code</th><th>Rate</th><th class="hide-sm">Previous</th><th data-tx-default="desc">Change %</th></tr></thead><tbody>${cf.rows.map((r) => `<tr${ov(`fx:${r.code}`)}><td class="l">${esc(r.name)}</td><td class="l hide-sm">${esc(r.code || '')}</td><td>${fmt(r.rate, 4)}</td><td class="hide-sm">${fmt(r.prev, 4)}</td><td><span class="pct-pill flat">${pct(r.pct, 3)}</span></td></tr>`).join('')}</tbody></table></div></div>`;
    el.innerHTML = html;
    el.querySelectorAll('.cards').forEach(observe);
    if (fx?.quotes?.length) { const box = h('div'); el.append(box); box.insertAdjacentHTML('beforebegin', '<p class="group-title">Major currency pairs</p>'); renderQuotes(box, fx, { kind: 'macro-fx', meta: false }); }
  }

  // ---------- fixed income ----------
  const LINE_C = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)'];
  function lineChart({ dates, series, W = 720, H = 230, unit = '%', label = '' }) {
    const L = 44, R = 12, T = 12, B = 26;
    const all = series.flatMap((s) => s.v).filter(isNum); if (all.length < 2) return '';
    let lo = Math.min(...all), hi = Math.max(...all); const pad = (hi - lo) * 0.12 || 0.2; lo -= pad; hi += pad;
    const xs = (i) => L + (i / Math.max(1, dates.length - 1)) * (W - L - R); const ys = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
    const grid = [0, 0.5, 1].map((k) => { const v = lo + pad + (hi - lo - 2 * pad) * k; return `<line class="grid" x1="${L}" x2="${W - R}" y1="${ys(v)}" y2="${ys(v)}"/><text x="${L - 6}" y="${ys(v) + 3}" text-anchor="end">${v.toFixed(2)}${unit}</text>`; }).join('');
    const paths = series.map((s, k) => { let d = ''; let pen = false; s.v.forEach((v, i) => { if (!isNum(v)) { pen = false; return; } d += `${pen ? 'L' : 'M'}${xs(i).toFixed(1)},${ys(v).toFixed(1)}`; pen = true; }); return `<path class="hl" d="${d}" stroke="${LINE_C[k % LINE_C.length]}"/>`; }).join('');
    const lab = [0, Math.floor((dates.length - 1) / 2), dates.length - 1].filter((v, i, a) => a.indexOf(v) === i).map((i) => `<text x="${xs(i)}" y="${H - 8}" text-anchor="${i === 0 ? 'start' : i === dates.length - 1 ? 'end' : 'middle'}">${esc(prettyDate(dates[i]))}</text>`).join('');
    const legend = series.map((s, k) => { const v = s.v.filter(isNum); return `<span class="hleg"><i style="background:${LINE_C[k % LINE_C.length]}"></i><b>${esc(s.name)}</b> ${fmt(v[v.length - 1], 2)}${unit}</span>`; }).join('');
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)}">${grid}${paths}${lab}</svg><div class="hlegend">${legend}</div>`;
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
    const dots = pts.map((p) => { const age = Math.max(0, (newest - Date.parse(p.date)) / (365 * 864e5)); const bill = /T-bill/.test(p.issue); const infra = /^IFB/.test(p.issue); const c = `var(--${bill ? 'c1' : infra ? 'c3' : 'c2'})`; const old = !bill && !p.note && age > 0.5; return `<circle class="pt" cx="${xs(p.years).toFixed(1)}" cy="${ys(p.ytm).toFixed(1)}" r="${bill ? 5 : 4.5}" fill="${old ? 'var(--bg)' : c}" stroke="${c}" stroke-width="1.5"><title>${esc(p.issue)} · ${fmt(p.ytm, 2)}% · ${p.years} y left · ${p.note ? `${esc(p.note)}, last ` : 'auction '}${esc(prettyDate(p.date))}</title></circle>`; }).join('');
    // fitted curve: yield = a + b·ln(years), least squares (a simple, honest summary of the scatter).
    // Infrastructure bonds are left out: their interest is tax free, so they trade at lower yields.
    const taxed = pts.filter((p) => !/^IFB/.test(p.issue));
    const X = taxed.map((p) => Math.log(Math.max(0.08, p.years))), Y = taxed.map((p) => p.ytm); const n = X.length;
    const mx = X.reduce((a, b) => a + b, 0) / n, my = Y.reduce((a, b) => a + b, 0) / n;
    const sxx = X.reduce((a, x) => a + (x - mx) ** 2, 0); const bb = sxx ? X.reduce((a, x, i) => a + (x - mx) * (Y[i] - my), 0) / sxx : 0; const aa = my - bb * mx;
    const fit = Array.from({ length: 41 }, (_, i) => { const yv = 0.25 + (maxX - 0.25) * (i / 40) ** 2; return `${i ? 'L' : 'M'}${xs(yv).toFixed(1)},${ys(aa + bb * Math.log(yv)).toFixed(1)}`; }).join('');
    return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Kenya government yield curve">${ticks}${yt}<path class="fit" d="${fit}" fill="none" stroke="var(--muted)" stroke-dasharray="4 4" stroke-width="1.3"/>${dots}</svg>`;
  }
  // the auction curve mixes sales many months apart: say which dates, and which dots are old
  function oldNote(B) {
    const d = B.curve.filter((p) => !/T-bill/.test(p.issue) && p.date).map((p) => p.date).sort(); if (!d.length) return '';
    return `<p class="muted small">Bond auctions from ${prettyDate(d[0])} to ${prettyDate(d[d.length - 1])}. <span class="hleg"><i class="dot ring"></i>Hollow: more than six months older than the latest, so the rate today may differ.</span></p>`;
  }
  // the curve from actual trades, or from the auctions; the choice survives a data refresh
  let curveView = 'traded';
  function curveCard(F) {
    const B = F.bonds; const TR = window.MPTrades; // bond-trades.js
    const bills = (B?.curve || []).filter((p) => /T-bill/.test(p.issue)); const traded = TR?.curve(F.trades) || [];
    if (!traded.length && !B?.curve?.length) return '';
    const has = { traded: traded.length > 2, auctions: (B?.curve?.length || 0) > bills.length };
    const view = has[curveView] ? curveView : has.traded ? 'traded' : 'auctions';
    const dot = (c, t) => `<span class="hleg"><i class="dot" style="background:var(--${c})"></i>${t}</span>`;
    const pane = (k, svg) => (has[k] ? `<div data-curve-pane="${k}"${k === view ? '' : ' hidden'}><div class="hlegend">${dot('c1', 'T-bills, latest auction')}${dot('c2', 'Bonds')}${dot('c3', 'Infrastructure bonds, tax free')}<span class="hleg"><i class="dash"></i>Best fit, without tax-free bonds</span></div>${k === 'auctions' ? oldNote(B) : ''}${svg}</div>` : '');
    return `<div class="chart-card" id="curveCard"><h2>Government yield curve</h2>${has.traded && has.auctions ? `<div class="controls"><div class="seg" role="group" aria-label="Yields from">${[['traded', 'From trades'], ['auctions', 'From auctions']].map(([k, t]) => `<button type="button" data-curve="${k}" class="${k === view ? 'on' : ''}" aria-pressed="${k === view}">${t}</button>`).join('')}</div></div>` : ''}${pane('traded', has.traded ? curveChart([...bills, ...traded], F.trades.to) : '')}${pane('auctions', has.auctions ? curveChart(B.curve, B.latestAuction) : '')}</div>`;
  }
  function bindCurve(el) {
    const box = el.querySelector('#curveCard'); if (!box) return;
    box.querySelectorAll('[data-curve]').forEach((b) => b.addEventListener('click', () => {
      curveView = b.dataset.curve;
      box.querySelectorAll('[data-curve]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); });
      box.querySelectorAll('[data-curve-pane]').forEach((x) => { x.hidden = x.dataset.curvePane !== curveView; if (!x.hidden) window.MPMotion?.draw(x.querySelector('svg')); });
    }));
  }
  function renderFixed(el, d) {
    const F = d.sections.fixedIncome;
    if (!F?.tbills && !F?.bonds) { el.innerHTML = '<div class="empty">No fixed income data in this snapshot yet.</div>'; setMeta('fixed', [{ text: 'Waiting for data', cls: 'warn' }]); return; }
    const fu = firstTime(F.updatedAt, d.generatedAt);
    setMeta('fixed', [F.stale && { text: 'Stale copy', cls: 'warn' }]);
    let html = '';
    const T = F.tbills;
    const AU = window.MPAuctions, FX = window.MPFixed; // auctions.js, fixed-tools.js
    if (T?.latest?.length) {
      html += `<p class="group-title">Treasury bills, latest auction</p>${updLine(fu, TIP.cbk)}<div class="cards">${T.latest.map((t) => `<div class="card"${ov(`cbk:tbill${t.tenor}`)}><div class="c-top"><span class="c-name">${t.tenor}-day T-bill</span><span class="c-sym">Issue ${esc(t.issue || '')}</span></div><div class="c-val">${fmt(t.rate, 3)}<span class="c-unit">%</span></div><div class="c-row">${isNum(t.chgBp) ? `${arrow(t.chgBp)} ${t.chgBp > 0 ? '+' : ''}${t.chgBp} bp vs last week` : ''}</div>${spark(T.history[`t${t.tenor}`], { w: 220, h: 34 })}<div class="c-foot">Value date ${esc(prettyDate(t.date))}</div></div>`).join('')}</div>`;
      html += AU?.open(F.auctions) || '';
      html += FX?.coming(F, updLine(firstTime(F.auctionsUpdatedAt, F.updatedAt), TIP.cbk)) || '';
      html += `<div class="chart-card"><h2>T-bill rates, last ${T.history.dates.length} auctions</h2>${lineChart({ dates: T.history.dates, series: [91, 182, 364].map((n) => ({ name: `${n}-day`, v: T.history[`t${n}`] })), label: `Treasury bill rates from ${prettyDate(T.history.dates[0])} to ${prettyDate(T.history.dates[T.history.dates.length - 1])}` })}</div>`;
    }
    const B = F.bonds;
    html += curveCard(F);
    html += FX?.calculator(F, (d.sections.macro?.indicators || []).find((x) => x.key === 'inflation')?.value) || '';
    html += window.MPExtra?.ladder(F) || '';
    html += window.MPTrades?.table(F.trades, updLine(firstTime(F.trades?.fetchedAt, F.updatedAt), TIP.trades)) || '';
    if (F.auctions?.length && AU) html += AU.results(F.auctions, updLine(firstTime(F.auctionsUpdatedAt, F.updatedAt), TIP.auctions));
    else if (B?.recent?.length) html += `<div class="chart-card"><h2>Treasury bond auctions</h2>${updLine(fu, TIP.cbk)}<div class="table-wrap"><table class="data"><thead><tr><th class="l" data-tx-default="desc">Auction date</th><th class="l">Issue</th><th class="hide-sm l">ISIN</th><th>Tenor (y)</th><th class="hide-sm">Maturity</th><th>Coupon</th><th>Yield</th><th class="hide-sm">Amount (KES m)</th></tr></thead><tbody>${B.recent.map((b) => `<tr${ov(`bond:${b.isin || b.issue}|${b.date}`)}><td class="l" data-sort="${esc(b.date)}">${esc(prettyDate(b.date))}</td><td class="l sym">${esc(b.issue)}</td><td class="l hide-sm muted">${esc(b.isin || '')}</td><td>${fmt(b.tenor, b.tenor % 1 ? 1 : 0)}</td><td class="hide-sm" data-sort="${esc(b.maturity || '')}">${esc(prettyDate(b.maturity) || '—')}</td><td>${isNum(b.coupon) ? `${fmt(b.coupon, 3)}%` : '—'}</td><td>${isNum(b.ytm) ? `${fmt(b.ytm, 3)}%` : '—'}</td><td class="hide-sm">${fmt(b.amount, 1)}</td></tr>`).join('')}</tbody></table></div></div>`;
    el.innerHTML = html;
    AU?.bind(el); FX?.bind(el); window.MPExtra?.bindLadder(el); bindCurve(el);
    el.querySelectorAll('.cards, .chart-card').forEach(observe);
  }

  // ---------- market clock (NSE session countdown) ----------
  // Continuous trading 09:30-15:00 EAT; the NSE moves the close to 16:00 from Mon 4 Jan 2027.
  const NSE = { open: [9, 30] };
  const eatParts = (t) => { const d = new Date(t + 3 * 3600e3); return { y: d.getUTCFullYear(), mo: d.getUTCMonth(), d: d.getUTCDate(), wd: d.getUTCDay(), key: d.toISOString().slice(0, 10) }; };
  const eatAt = (p, [hh, mm]) => Date.UTC(p.y, p.mo, p.d, hh - 3, mm);
  const nseClose = (key) => window.MPDays.close(key);
  let clockStatus = null;
  const holidayOn = (key) => window.MPDays?.holiday(key) || null; // nse-days.js
  function isHolidayToday(st, key) {
    if (holidayOn(key)) return true;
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
    while (q.wd === 0 || q.wd === 6 || holidayOn(q.key)) { t += 86400e3; q = eatParts(t); }
    return { state: now < o && weekday && !hol ? 'pre' : 'closed', target: eatAt(q, NSE.open), next: q, close: nseClose(q.key), holiday: hol ? holidayOn(p.key) || st?.reason || 'Holiday' : null };
  }
  const hms = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return `${h ? `${h}h ` : ''}${String(m).padStart(2, '0')}m ${String(x).padStart(2, '0')}s`; };
  const hhmm = ([h, m]) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  function tickClock() {
    const now = Date.now(); const S = nseSession(now);
    const box = $('#mclock'); if (!box) return;
    box.classList.toggle('closed', S.state !== 'open');
    const day = box.querySelector('.mc-track');
    if (S.state === 'open') {
      $('#mcLabel').textContent = 'NSE closes in';
      $('#mcTime').textContent = hms(S.target - now);
      $('#mcSub').textContent = `Session ${hhmm(NSE.open)}–${hhmm(S.close)} EAT${S.close[0] === 15 && now < Date.UTC(2027, 0, 4) ? ', closing at 16:00 from 4 Jan' : ''}`;
      day.style.setProperty('--p', ((now - S.from) / (S.target - S.from)).toFixed(4));
    } else {
      $('#mcLabel').textContent = S.holiday ? `Closed today (${S.holiday}), opens in` : S.state === 'pre' ? 'NSE opens in' : 'NSE opens in';
      $('#mcTime').textContent = hms(S.target - now);
      const n = S.next; const dayName = new Date(Date.UTC(n.y, n.mo, n.d)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
      $('#mcSub').textContent = `${S.state === 'pre' ? 'Today' : dayName}, ${hhmm(NSE.open)}–${hhmm(S.close)} EAT${S.close[0] === 16 && n.key < '2027-01-11' ? ' (new 4 pm close)' : ''}`;
      day.style.setProperty('--p', S.state === 'closed' && !S.holiday && now > eatAt(eatParts(now), NSE.open) && ![0, 6].includes(eatParts(now).wd) ? 1 : 0);
    }
  }

  // ---------- live feed (Apps Script web app, optional) ----------
  let current = null; let liveAt = null; let lastLive = null, liveSig = '';
  function jsonp(url, ms = 15000) {
    return new Promise((res, rej) => {
      const cb = `__mp${Date.now()}${Math.floor(Math.random() * 1e4)}`; const s = document.createElement('script');
      const done = (fn, v) => { clearTimeout(t); delete window[cb]; s.remove(); fn(v); };
      const t = setTimeout(() => done(rej, new Error('timeout')), ms);
      window[cb] = (v) => done(res, v); s.onerror = () => done(rej, new Error('load error'));
      s.src = `${url}${url.includes('?') ? '&' : '?'}callback=${cb}`; document.head.append(s);
    });
  }
  const web = (u) => (/^https?:\/\//i.test(u || '') ? u : ''); // what a feed calls a link must be a web address
  async function feed(params) {
    const url = `${CFG.feedUrl}?${params}&t=${Date.now()}`;
    try { const r = await fetch(url, { cache: 'no-store' }); if (!r.ok) throw new Error(r.status); return await r.json(); }
    catch { return jsonp(`${CFG.feedUrl}?${params}`); }
  }
  // A rights issue comes through with the ticker of its share; the share has the higher previous close (sharesOnly in fetch-data.mjs).
  function sharesOnly(rows) {
    const ref = (r) => r.pc ?? r.p ?? 0; const best = new Map();
    for (const r of rows) if (!best.has(r.s) || ref(r) > ref(best.get(r.s))) best.set(r.s, r);
    return rows.filter((r) => best.get(r.s) === r);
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
      out.sections.equities = { ...(E || { source: 'AIB DigiTrader via Google Sheet' }), stale: false, asOf: L.equities.asOf, updatedAt: L.equities.asOf || E?.updatedAt, rows: sharesOnly(L.equities.rows).map((r) => { const o = old.get(r.s) || {}; return { ...o, ...r, ...keep(o), sec: r.sec !== 'Unclassified' ? r.sec : o.sec || r.sec }; }) };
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
  // what is on screen: the snapshot with the newest live answer on top
  const merged = () => mergeLive(current, lastLive);
  // Asks one at a time, draws again only when a figure changed, and waits longer after failures.
  let polling = false, pollTimer = null, misses = 0;
  async function pollLive() {
    if (!CFG.feedUrl || !current || document.hidden || polling) return;
    polling = true;
    try {
      const L = await feed('v=live'); if (!L?.ok) throw new Error(L?.error || 'no answer');
      misses = 0; liveAt = new Date(L.generatedAt || Date.now()); lastLive = L;
      const { generatedAt, status, ...rest } = L; const sig = JSON.stringify([rest, status?.dayStatus, status?.session, status?.reason, current.generatedAt]);
      if (sig !== liveSig) { liveSig = sig; render(merged(), { live: true }); } else renderHero(merged());
    } catch (e) { misses++; console.warn('live feed', e); }
    finally { polling = false; }
  }
  function pollWait(now = Date.now()) {
    const p = eatParts(now); const min = (h, m) => eatAt(p, [h, m]); const c = nseClose(p.key);
    const busy = p.wd >= 1 && p.wd <= 5 && !isHolidayToday(clockStatus, p.key) && now >= min(9, 0) && now < min(c[0], c[1]) + 25 * 60_000; // the pre-open and the closing prices count too
    return Math.min((busy ? LIVE_MS : REST_MS) * 2 ** Math.min(misses, 3), 60_000);
  }
  function pollLoop() { clearTimeout(pollTimer); pollLive().finally(() => { clearTimeout(pollTimer); pollTimer = setTimeout(pollLoop, pollWait()); }); }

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
      el.innerHTML = `<div class="news-bar"><div class="news-cats"></div><span class="grow"></span><span class="muted small" id="newsStamp"></span><button class="pill-btn" id="newsRefresh" aria-label="Refresh headlines"><span class="spin">↻</span> Refresh</button></div><div class="news-grid">${window.MPSkel('news')}</div>`;
      el.querySelector('#newsRefresh').addEventListener('click', () => loadNews(true));
      if (!news) loadNews(false);
    }
    drawNews();
  }
  function drawNews() {
    const el = document.querySelector('#news [data-body]'); if (!el || !news?.items) return;
    const cats = ['All', ...new Set(news.items.map((x) => x.cat).filter(Boolean))];
    if (!cats.includes(newsState.cat)) newsState.cat = 'All';
    const bar = el.querySelector('.news-cats'); if (!bar) return; // drawn when the section is opened
    bar.innerHTML = cats.map((c) => `<button class="pill-btn ${c === newsState.cat ? 'on' : ''}" aria-pressed="${c === newsState.cat}" data-cat="${esc(c)}">${esc(c)}</button>`).join(' ');
    bar.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { newsState.cat = b.dataset.cat; drawNews(); }));
    const f = new Date(news.fetchedAt);
    el.querySelector('#newsStamp').textContent = isNaN(f) ? '' : `Updated at ${updText(f)} (${ago(f)})`;
    el.querySelector('#newsStamp').title = TIP.news;
    setMeta('news', []);
    const list = news.items.filter((x) => newsState.cat === 'All' || x.cat === newsState.cat);
    const grid = el.querySelector('.news-grid');
    // headlines that arrive without a picture get one of ours, by topic
    const used = new Set(); const stock = (x) => { const p = (NEWS_PHOTOS[x.cat] || NEWS_PHOTOS['Kenya business']).find((n) => !used.has(n)); if (!p) return ''; used.add(p); return `<img class="ni" src="${photo(p, 400)}" alt="" loading="lazy">`; }; // each once: the same view beside five stories says nothing
    grid.innerHTML = list.map((x, i) => {
      const pub = x.published ? new Date(x.published) : null;
      return `<a class="news-card" style="--i:${i}" href="${esc(web(x.link) || '#news')}" target="_blank" rel="noopener noreferrer">
        <span class="nb"><h2>${esc(x.title)}</h2>${x.summary ? `<p>${esc(x.summary.length > 160 ? x.summary.slice(0, 157) + '…' : x.summary)}</p>` : ''}<span class="nmeta"><b>${esc(x.source || '')}</b><span>${esc(x.cat || 'Markets')}</span><span>${pub && !isNaN(pub) ? ago(pub) : ''}</span></span></span>${web(x.image) ? `<img class="ni" src="${esc(x.image)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : stock(x)}</a>`;
    }).join('') || '<div class="empty">No stories in this category.</div>';
    grid.querySelectorAll('img[referrerpolicy]').forEach((i) => i.addEventListener('error', () => i.remove()));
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
    // a holiday there: the site read the prices more than an hour after the open, and none is from today
    const read = parseTime(current?.sections?.world?.fetchedAt); const last = Math.max(0, ...[...(c.indices || []), ...(c.stocks || [])].map((q) => +(parseTime(q.time) || 0)));
    const holiday = wk && now >= o && now < cl && last > 0 && last < o && +read > o + 75 * 60e3;
    const st = !wk || holiday ? 'closed' : now >= o && now < cl ? (L && now >= L[0] && now < L[1] ? 'lunch' : 'open') : 'closed';
    return { st, holiday, openEAT: timeEAT(new Date(o)), closeEAT: timeEAT(new Date(cl)), lunchEAT: L ? `${timeEAT(new Date(L[0]))}–${timeEAT(new Date(L[1]))}` : '', localNow: new Date(now).toLocaleTimeString('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit' }), offset: tzOffset(tz, now) - 180 };
  }
  async function renderGlobal(el, d) {
    const W = d.sections.world; const G = d.sections.global;
    const countries = W?.countries?.length ? W.countries : [];
    const wu = firstTime(W?.updatedAt, W?.fetchedAt);
    setMeta('global', [W?.stale && { text: 'Stale copy', cls: 'warn' }]);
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
    el.querySelector('.country-chips').innerHTML = countries.map((c) => { const m = c.local ? null : mean((c.indices || []).map((i) => i.pct)); return `<button class="pill-btn ${worldState.sel === c.id ? 'on' : ''}" aria-pressed="${worldState.sel === c.id}" data-c="${c.id}">${esc(c.name)} ${isNum(m) ? `<span class="${cls(m)}">${pct(m)}</span>` : ''}</button>`; }).join('');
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
    wrap.insertAdjacentHTML('afterbegin', `<svg class="worldmap" viewBox="0 0 ${worldGeo.w} ${worldGeo.h}" role="group" aria-label="World map of covered markets">${paths}${marks}</svg>`);
    wrap.querySelectorAll('[data-c]').forEach((n) => { n.addEventListener('click', () => selectCountry(n.dataset.c)); n.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectCountry(n.dataset.c); } }); });
  }
  function selectCountry(id) {
    const el = document.querySelector('#global [data-body]'); const c = (current?.sections?.world?.countries || []).find((x) => x.id === id); if (!c) return;
    if (c.local) { showView('equities', { push: true }); return; }
    worldState.sel = id;
    el.querySelectorAll('svg.worldmap path.avail').forEach((p) => p.classList.toggle('sel', p.dataset.c === id));
    el.querySelectorAll('.country-chips button').forEach((b) => { b.classList.toggle('on', b.dataset.c === id); b.setAttribute('aria-pressed', String(b.dataset.c === id)); });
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
      <div class="cpanel-head"><div><p class="kicker">${esc([c.exchange, c.currency].filter(Boolean).join(', '))}</p><h2>${esc(c.name)}</h2><span class="sub">Local time ${x.localNow} (${off})${times[0] ? `, prices as of ${timeEAT(times[0])} EAT, ${fmtEAT(times[0], { day: 'numeric', month: 'short' })}` : ''}</span></div>
        <div class="hours"><span class="st ${x.st}">${x.st === 'open' ? 'Open now' : x.st === 'lunch' ? 'Lunch break' : x.holiday ? 'No trading today' : 'Closed'}</span><span>Opens ${x.openEAT} EAT</span><span>Closes ${x.closeEAT} EAT</span>${x.lunchEAT ? `<span class="muted">Lunch ${x.lunchEAT} EAT</span>` : ''}</div></div>
      ${idx.length ? `<div class="cards">${idx.map((q) => `<div class="card"${ov(`q:${q.symbol}`)}><div class="c-top"><span class="c-name">${esc(q.name)}</span><span class="c-sym">${esc(q.symbol)}</span></div><div class="c-val">${fmt(q.price)}</div><div class="c-row ${cls(q.pct)}">${arrow(q.pct)} ${pct(q.pct)}</div>${spark(q.spark, { w: 220, h: 40 })}</div>`).join('')}</div>` : ''}
      <p class="group-title">Largest listed companies</p>${updLine(firstTime(current?.sections?.world?.updatedAt, current?.sections?.world?.fetchedAt), TIP.world)}
      <div class="table-wrap"><table class="data"><thead><tr><th class="l">Company</th><th class="l hide-sm">Ticker</th><th>Price (${esc(c.currency || '')})</th><th>% Chg</th><th class="hide-sm">1M trend</th></tr></thead><tbody>${stk.map((q) => `<tr${q.missing ? '' : ov(`q:${q.symbol}`)}><td class="l">${esc(q.name)}</td><td class="l sym hide-sm">${esc(q.symbol)}</td><td>${q.missing ? '—' : fmt(q.price)}</td><td><span class="pct-pill ${cls(q.pct)}">${pct(q.pct)}</span></td><td class="hide-sm">${spark(q.spark, { w: 90, h: 24, area: false })}</td></tr>`).join('')}</tbody></table></div></div>`;
  }

  // corporate calendar and financial statements (company.js)
  const riskTools = { esc, logo, coName, ov, prettyDate, big, lineChart, updLine: (x) => updLine(x, TIP.equities) }; // risk.js
  const companyTools = { esc, logo, coName, ov, prettyDate, updLine: (x) => updLine(x, TIP.company), sectorOf: (sym) => (current?.sections?.equities?.rows || []).find((r) => r.s === sym)?.sec || '' };

  // ---------- load loop ----------
  let lastGen = null;
  // Only the section on screen is drawn; the others wait with their newest data until they are opened.
  function drawDue(id) {
    const s = SECTIONS.find((x) => x.id === id), d = due.get(id); if (!s || !d) return; due.delete(id);
    const body = document.querySelector(`#${id} [data-body]`);
    try { s.render(body, d); } catch (e) { console.error(id, e); body.innerHTML = '<div class="empty">Could not draw this section.</div>'; }
  }
  function render(d, { live = false } = {}) {
    d.sections ||= {};
    clockStatus = d.status || null;
    renderHero(d); 
    for (const s of SECTIONS) if (!live || ['equities', 'indices', 'sectors', 'macro'].includes(s.id)) due.set(s.id, d);
    drawDue(shown);
    tickClock();
    window.MP_LAST = d;
    try { window.dispatchEvent(new CustomEvent('mp:data', { detail: d })); } catch (e) { console.error(e); }
  }
  // the service worker answers with its saved copy when there is no connection (sw.js); the page then says so
  function offline(on) {
    const el = $('#offline'); if (el.hidden === !on) return; el.hidden = !on;
    if (on) el.textContent = `No connection. These are the figures saved on this device, from ${$('#stampTime').textContent}.`; tickClock();
  }
  async function load(first) {
    let d, saved = false; const loaded = () => document.documentElement.classList.remove('wait');
    try {
      const r = await fetch(`${DATA_URL}?t=${Date.now()}`, { cache: 'no-store' });
      if (!r.ok) throw new Error(r.status);
      d = await r.json(); saved = r.headers.get('x-offline') === '1';
    } catch (e) {
      if (!first && navigator.onLine === false) offline(true);
      if (first) { $('#stampSub').textContent = 'Could not load data yet. Retrying every minute.'; document.querySelectorAll('[data-body]').forEach((b) => MPRetry(b, 'The figures have not arrived. Check the connection.', () => load(true))); loaded(); }
      return;
    }
    if (d.generatedAt === lastGen) { renderHero(merged()); offline(saved); return; }
    const changed = lastGen !== null; lastGen = d.generatedAt;
    current = d;
    if (lastLive && new Date(lastLive.generatedAt) < new Date(d.generatedAt)) lastLive = null; // the snapshot is newer than the last live answer
    render(merged()); loaded(); offline(saved);
    if (CFG.feedUrl && !pollTimer) pollLoop();
    if (changed && !CFG.feedUrl) toast(`Updated · ${timeEAT(new Date(d.generatedAt))} EAT`);
  }

  buildShell();
  load(true);
  setInterval(() => { if (!document.hidden) load(false); }, REFRESH_MS);
  setInterval(tickClock, 1000); tickClock();
  setInterval(tickAgo, 30_000);
  setInterval(() => { if (!document.hidden) loadNews(false); }, 30 * 60_000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { load(false); if (CFG.feedUrl && current) pollLoop(); } });
})();
