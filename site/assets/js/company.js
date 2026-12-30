/* Corporate calendar and financial statements, the two sections about what listed companies announce.
   Data: data/company-actions.json and data/documents.json (scripts/disclosures.mjs), read when a section is
   first opened. app.js calls calendar() and documents() on every refresh; they draw once, then only again
   when the files have changed. Documents stay on the NSE and CMA websites, this page links to them. */
window.MPCompany = (() => {
  'use strict';
  const BASE = /^https:\/\//.test((window.MP_CONFIG || {}).dataBase || '') ? window.MP_CONFIG.dataBase.replace(/\/?$/, '/') : '';
  const NSE = 'https://www.nse.co.ke/wp-content/uploads/'; const CMA = 'https://annualreport.cma.or.ke/media/';
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const REPORT = { fy: 'Full-year results', h1: 'Half-year results', q1: 'First-quarter results', q3: 'Nine-month results' };
  const today = () => new Date(Date.now() + 3 * 3600e3).toISOString().slice(0, 10); // Nairobi
  const add = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
  const until = (d) => { const n = Math.round((Date.parse(d) - Date.parse(today())) / 864e5); return n === 0 ? 'today' : n === 1 ? 'tomorrow' : n > 1 ? `in ${n} days` : ''; };
  const long = (d) => `${+d.slice(8)} ${MONTHS[+d.slice(5, 7) - 1]} ${d.slice(0, 4)}`;
  const url = (u) => (u.startsWith('cma:') ? CMA + u.slice(4) : NSE + u);
  let T = null; // helpers from app.js
  const nm = (s) => T.coName(s) || s;

  // ---------- loading ----------
  const files = {};
  const get = (f) => {
    const x = files[f]; if (x && Date.now() - x.at < 30 * 60e3) return x.p;
    const p = fetch(`${BASE}data/${f}.json?t=${Math.floor(Date.now() / 600000)}`).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); });
    files[f] = { at: Date.now(), p }; p.catch(() => { delete files[f]; }); return p;
  };
  const shown = new Map(); // section -> version drawn
  /** Draws a section when it is on screen; hidden sections wait until they are opened. */
  function section(el, file, draw) {
    const go = async () => {
      let d; try { d = await get(file); } catch { if (!shown.has(el)) window.MPRetry(el, 'This list could not be loaded. Check the connection.', go); return; }
      const v = `${d.checkedAt}|${d.rows.length}|${today()}`; if (shown.get(el) === v) return; shown.set(el, v); draw(el, d);
    };
    if (el.closest('.sec')?.classList.contains('open')) return go();
    if (el.dataset.co) return; el.dataset.co = '1';
    new MutationObserver((_, o) => { if (el.closest('.sec').classList.contains('open')) { o.disconnect(); delete el.dataset.co; go(); } }).observe(el.closest('.sec'), { attributes: true, attributeFilter: ['class'] });
  }

  // ---------- corporate calendar ----------
  const KIND = { dividend: 'Dividends', bonus: 'Bonus issues', rights: 'Rights issues', split: 'Share splits' };
  const money = (a) => `${a.cur} ${a.amt.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 4 })}`;
  const what = (a) => (a.k === 'dividend' ? `${a.type} dividend` : a.k === 'bonus' ? 'Bonus issue' : a.k === 'rights' ? 'Rights issue' : 'Share split');
  const amount = (a) => (a.k === 'dividend' ? money(a) : a.ratio.replace(':', ' for '));
  const C = { month: null, kind: 'all', q: '', open: new Set() };
  const waiting = (a) => (a.pay ? a.pay >= today() : !!a.payTba && (a.books ? a.books >= add(today(), -60) : a.announced >= add(today(), -270)));

  // The last trade that also settles (T+3) by the day the books close; pf-core.js has the rule
  const open = (d) => new Date(`${d}T00:00:00Z`).getUTCDay() % 6 !== 0 && !window.MPDays?.holiday(d);
  const settled = (a) => (a.books && a.books >= today() && window.PFCore ? window.PFCore.settledBy(a.books, open) : null);
  function upcoming(rows) {
    const xs = rows.filter((a) => waiting(a) || a.books >= today()).sort((a, b) => ((a.books >= today() ? a.books : a.pay || '9') < (b.books >= today() ? b.books : b.pay || '9') ? -1 : 1));
    if (!xs.length) return '<div class="empty">No announced dividend is waiting to be paid.</div>';
    const line = (t, d, tba) => `<div><dt>${t}</dt><dd>${d ? `${T.prettyDate(d)} <span class="muted">${until(d)}</span>` : `<span class="muted">${tba ? 'Waiting for approval' : 'Not given'}</span>`}</dd></div>`;
    return `<div class="co-next">${xs.map((a) => `<div class="co-act"${T.ov(`stock:${a.s}`)}><div class="co-who">${T.logo(a.s, 30)}<div><b>${T.esc(nm(a.s))}</b><span>${T.esc(what(a))}</span></div></div><div class="co-amt">${T.esc(amount(a))}<small>${a.k === 'dividend' ? 'a share' : 'shares'}</small></div><dl>${settled(a) ? line('Settles in time if bought by', settled(a)) : ''}${line('Books close', a.books, a.booksTba)}${line(a.k === 'dividend' ? 'Payment' : 'Shares credited', a.pay, a.payTba)}</dl></div>`).join('')}</div>`;
  }

  /** Everything dated, as { d, s, t: books | pay | out | exp, text } */
  function events(D) {
    const out = [];
    for (const a of D.rows) {
      if (a.books) out.push({ d: a.books, s: a.s, t: 'books', text: `Books close for the ${what(a).toLowerCase()} of ${amount(a)}` });
      if (a.pay) out.push({ d: a.pay, s: a.s, t: 'pay', text: a.k === 'dividend' ? `Pays the ${what(a).toLowerCase()} of ${amount(a)}` : `Credits the ${what(a).toLowerCase()} of ${amount(a)}` });
    }
    for (const r of D.results) out.push({ d: r.d, s: r.s, t: 'out', text: `${REPORT[r.k]} to ${T.prettyDate(r.end)}`, u: r.u });
    for (const r of D.expected.rows) if (r.d >= today()) out.push({ d: r.d, s: r.s, t: 'exp', text: `${REPORT[r.k]} to ${T.prettyDate(r.end)}, estimated from ${T.prettyDate(r.last)}` });
    const order = { books: 0, pay: 1, out: 2, exp: 3 };
    // two dividends of one company on one day make one entry
    const by = new Map(); for (const e of out) { const k = `${e.d}|${e.s}|${e.t}`; const x = by.get(k); if (x && x.t !== 'exp') x.text += `. ${e.text}`; else if (!x) by.set(k, e); }
    return [...by.values()].sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : order[a.t] - order[b.t] || (a.s < b.s ? -1 : 1)));
  }
  const SHORT = { books: 'books close', pay: 'pays', out: 'results', exp: 'results due' };
  function month(evs) {
    const m = C.month; const [y, mo] = [+m.slice(0, 4), +m.slice(5)]; const first = (new Date(Date.UTC(y, mo - 1, 1)).getUTCDay() + 6) % 7; const days = new Date(Date.UTC(y, mo, 0)).getUTCDate();
    const inM = evs.filter((e) => e.d.startsWith(m)); const by = {}; inM.forEach((e) => (by[e.d] ||= []).push(e));
    const item = (e, full) => `<li class="ev-${e.t}"${T.ov(`stock:${e.s}`)} title="${T.esc(`${nm(e.s)}: ${e.text}`)}"><i></i><span>${full ? `<b>${T.esc(nm(e.s))}</b> ${T.esc(e.text)}` : `<b>${T.esc(e.s)}</b> ${SHORT[e.t]}`}</span></li>`;
    const cell = (d) => { const list = by[d] || []; const all = C.open.has(d) || list.length <= 4; const wd = new Date(d).getUTCDay(); return `<div class="co-day${d === today() ? ' now' : ''}${wd % 6 ? '' : ' we'}"><span class="n">${+d.slice(8)}</span>${list.length ? `<ul>${(all ? list : list.slice(0, 3)).map((e) => item(e)).join('')}</ul>${all ? '' : `<button type="button" class="link-btn" data-day="${d}">${list.length - 3} more</button>`}` : ''}</div>`; };
    const blanks = '<div class="co-day off"></div>'.repeat(first);
    const grid = Array.from({ length: days }, (_, i) => cell(`${m}-${String(i + 1).padStart(2, '0')}`)).join('');
    const agenda = Object.keys(by).sort().map((d) => `<div class="co-ag${d === today() ? ' now' : ''}"><h3>${long(d).replace(/ \d{4}$/, '')}</h3><ul>${by[d].map((e) => item(e, true)).join('')}</ul></div>`).join('');
    const lim = [evs[0]?.d.slice(0, 7), evs[evs.length - 1]?.d.slice(0, 7)];
    return `<div class="co-mhead"><button type="button" class="pill-btn" data-step="-1" aria-label="Previous month"${m <= lim[0] ? ' disabled' : ''}>‹</button><h2 aria-live="polite">${MONTHS[mo - 1]} ${y}</h2><button type="button" class="pill-btn" data-step="1" aria-label="Next month"${m >= lim[1] ? ' disabled' : ''}>›</button>${m === today().slice(0, 7) ? '' : '<button type="button" class="pill-btn" data-step="0">This month</button>'}
      <div class="co-key"><span class="ev-books"><i></i>Books close</span><span class="ev-pay"><i></i>Payment</span><span class="ev-out"><i></i>Results out</span><span class="ev-exp"><i></i>Results expected</span></div></div>
      <div class="co-grid">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => `<span class="wd">${d}</span>`).join('')}${blanks}${grid}</div><div class="co-agenda">${agenda || '<div class="empty">Nothing dated in this month.</div>'}</div>`;
  }
  function expected(E) {
    const xs = E.rows.filter((r) => r.d >= add(today(), -20)).slice(0, 40); if (!xs.length) return '';
    return `<div class="chart-card"><h2>Results expected next</h2><p class="muted small">Estimates: the day the same report came out a year earlier.${E.off ? ` Half of the past ones landed within ${Math.round(E.off.median)} days of this, three in four within ${Math.round(E.off.p75)}.` : ''}</p><div class="table-wrap"><table class="data co-table co-exp"><thead><tr><th class="l" data-tx-default="asc">Around</th><th class="l">Company</th><th class="l">Report</th><th class="l hide-sm">Period ends</th></tr></thead><tbody>${xs.map((r) => `<tr${T.ov(`stock:${r.s}`)}><td class="l" data-sort="${r.d}">${T.prettyDate(r.d)}</td><td class="l"><span class="symcell">${T.logo(r.s, 22)}${T.esc(nm(r.s))}</span></td><td class="l">${REPORT[r.k]}</td><td class="l hide-sm" data-sort="${r.end}">${T.prettyDate(r.end)}</td></tr>`).join('')}</tbody></table></div></div>`;
  }
  const hit = (s, q) => !q || `${s} ${nm(s)}`.toLowerCase().includes(q.trim().toLowerCase());
  function actionTable(rows) {
    const xs = rows.filter((a) => (C.kind === 'all' || a.k === C.kind) && hit(a.s, C.q)); if (!xs.length) return '<div class="empty">No entry fits this search.</div>';
    const cell = (d, tba) => `data-sort="${d || ''}">${d ? T.prettyDate(d) : `<span class="muted">${tba ? 'Not set yet' : '—'}</span>`}`;
    const old = (a) => (a.announced || a.books || '') < add(today(), -365);
    return `<div class="table-wrap"><table class="data co-table"><thead><tr><th class="l">Company</th><th class="l hide-sm">Type</th><th>Per share</th><th class="hide-sm" data-tx-default="desc">Announced</th><th>Books close</th><th>Payment</th></tr></thead><tbody>${xs.map((a) => `<tr${T.ov(`stock:${a.s}`)}><td class="l sym" data-sort="${a.s}"><span class="symcell" title="${T.esc(nm(a.s))}">${T.logo(a.s, 22)}${a.s}</span></td><td class="l hide-sm">${T.esc(what(a))}</td><td data-sort="${a.amt ?? ''}">${T.esc(amount(a))}</td><td class="hide-sm" ${cell(a.announced)}</td><td ${cell(a.books, a.booksTba && !old(a))}</td><td ${cell(a.pay, a.payTba && !old(a))}</td></tr>`).join('')}</tbody></table></div>`;
  }
  function drawCalendar(el, D) {
    C.month ||= today().slice(0, 7); const evs = events(D); const kinds = ['all', ...Object.keys(KIND).filter((k) => D.rows.some((a) => a.k === k))];
    el.innerHTML = `${T.updLine(D.checkedAt)}<p class="group-title">Dividends and bonus shares on the way</p><p class="muted small co-lead">The NSE trades a share with its dividend up to and including the day the books close; on the next trading day the price drops by about the dividend. A trade takes three trading days to settle, so the surest way to be on the register is to buy by the earlier date shown.</p>${upcoming(D.rows)}
      <div class="chart-card co-month">${month(evs)}</div>${expected(D.expected)}
      <div class="chart-card"><h2>Dividends, bonus and rights issues since 2021</h2>${T.updLine(D.checkedAt)}<div class="controls"><input class="input" type="search" placeholder="Company or ticker" aria-label="Search by company" value="${T.esc(C.q)}"><div class="seg" role="group" aria-label="Type">${kinds.map((k) => `<button type="button" data-kind="${k}" class="${k === C.kind ? 'on' : ''}" aria-pressed="${k === C.kind}">${k === 'all' ? 'All' : KIND[k]}</button>`).join('')}</div></div><div class="co-body">${actionTable(D.rows)}</div></div>`;
    const box = el.querySelector('.co-month'); const body = el.querySelector('.co-body');
    box.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return; e.stopPropagation();
      if (b.dataset.day) C.open.add(b.dataset.day);
      else { const n = +b.dataset.step; C.month = n ? new Date(Date.UTC(+C.month.slice(0, 4), +C.month.slice(5) - 1 + n, 1)).toISOString().slice(0, 7) : today().slice(0, 7); }
      const again = b.dataset.step; box.innerHTML = month(evs); if (again) (box.querySelector(`[data-step="${again}"]:not(:disabled)`) || box.querySelector('[data-step]:not(:disabled)'))?.focus();
    });
    el.querySelector('input[type=search]').addEventListener('input', (e) => { C.q = e.target.value; body.innerHTML = actionTable(D.rows); });
    el.querySelectorAll('[data-kind]').forEach((b) => b.addEventListener('click', () => { C.kind = b.dataset.kind; el.querySelectorAll('[data-kind]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); }); body.innerHTML = actionTable(D.rows); }));
  }

  // ---------- financial statements ----------
  const GROUP = { all: 'All', results: 'Results', ar: 'Annual reports', notice: 'Notices' };
  const groupOf = (d) => (d.k === 'ar' ? 'ar' : ['fy', 'h1', 'q1', 'q3', 'rs'].includes(d.k) ? 'results' : 'notice');
  const LABEL = { ar: 'Annual report', fy: 'Audited results', h1: 'Half-year results', q1: 'Quarterly results', q3: 'Quarterly results', rs: 'Results', dv: 'Dividend notice', ag: 'Shareholder meeting', pw: 'Profit warning', cl: 'Events calendar', an: 'Company notice' };
  const SVG = {
    doc: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3.500h8L18.500 8v12.500H6zM14 3.500V8h4.500M9 12h6.500M9 15h6.500M9 18h4"/></svg>',
    cal: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16v14H4zM4 10.500h16M8.500 3.500V8M15.500 3.500V8"/></svg>',
    down: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7.500 10.500L12 15l4.500-4.500M4.500 19.500h15"/></svg>',
  };
  const P = { q: '', type: 'all', year: '', sector: '', sort: 'new', open: new Set(), n: 10 };
  const FIRST = 3; const MORE = 10;
  function docCard(d) {
    // "Half-year results, six months to 30 June 2026": the title keeps the kind and year, the period goes underneath
    const [head, period] = d.end ? d.name.split(/, (?=\S+(?: months)? to )/) : [d.name];
    const title = d.end ? `${head} ${d.end.slice(0, 4)}` : d.name;
    return `<article class="doc"><span class="doc-ic">${SVG.doc}</span><h3>${T.esc(title)}</h3><p class="doc-kind">${T.esc(period ? period.charAt(0).toUpperCase() + period.slice(1) : LABEL[d.k])}</p><p class="doc-date">${SVG.cal}${d.d ? `<time datetime="${d.d}">${long(d.d)}</time>` : d.k === 'ar' ? `Year ${d.y}` : d.y || 'Date not given'}</p><a class="doc-get" href="${T.esc(url(d.u))}" target="_blank" rel="noopener" aria-label="Download ${T.esc(`${title}, ${nm(d.s)}`)} (PDF)">Download${SVG.down}</a></article>`;
  }
  function docList(D) {
    const xs = D.rows.filter((d) => (P.type === 'all' || groupOf(d) === P.type) && (!P.year || String(d.y) === P.year) && hit(d.s, P.q) && (!P.sector || T.sectorOf(d.s) === P.sector));
    const by = new Map(); xs.forEach((d) => { if (!by.has(d.s)) by.set(d.s, []); by.get(d.s).push(d); }); // newest first already
    let cos = [...by.keys()]; if (P.sort === 'az') cos.sort((a, b) => nm(a).localeCompare(nm(b)));
    if (!cos.length) return '<div class="empty">No document fits these filters.</div>';
    const html = cos.slice(0, P.n).map((s) => {
      const list = by.get(s); const all = P.open.has(s); const sec = T.sectorOf(s);
      return `<section class="doc-co" data-co="${s}" aria-label="${T.esc(nm(s))}"><header${T.ov(`stock:${s}`)}>${T.logo(s, 36)}<div><h2>${T.esc(nm(s))}</h2><p>${T.esc([s, sec, `${list.length} ${list.length === 1 ? 'document' : 'documents'}`].filter(Boolean).join(', '))}</p></div></header><div class="docs">${(all ? list : list.slice(0, FIRST)).map(docCard).join('')}</div>${list.length > FIRST ? `<button type="button" class="pill-btn doc-all" data-all="${s}" aria-expanded="${all}">${all ? `Show the latest ${FIRST}` : `Show all ${list.length}`}</button>` : ''}</section>`;
    }).join('');
    return `${html}${cos.length > P.n ? `<p class="doc-more"><button type="button" class="pill-btn on" data-more>Show ${Math.min(MORE, cos.length - P.n)} more companies</button> <span class="muted small">${P.n} of ${cos.length}</span></p>` : ''}`;
  }
  function drawDocuments(el, D) {
    const years = [...new Set(D.rows.map((d) => d.y).filter(Boolean))].sort((a, b) => b - a); const secs = [...new Set(D.rows.map((d) => T.sectorOf(d.s)).filter(Boolean))].sort();
    const opt = (v, t, on) => `<option value="${T.esc(v)}"${v === on ? ' selected' : ''}>${T.esc(t)}</option>`;
    el.innerHTML = `${T.updLine(D.checkedAt)}<div class="controls doc-controls"><input class="input" type="search" placeholder="Company or ticker" aria-label="Search by company" value="${T.esc(P.q)}"><div class="seg" role="group" aria-label="Type of document">${Object.entries(GROUP).map(([k, t]) => `<button type="button" data-type="${k}" class="${k === P.type ? 'on' : ''}" aria-pressed="${k === P.type}">${t}</button>`).join('')}</div>
      <select class="select" data-f="sector" aria-label="Industry">${opt('', 'All industries', P.sector)}${secs.map((s) => opt(s, s, P.sector)).join('')}</select><select class="select" data-f="year" aria-label="Year">${opt('', 'All years', P.year)}${years.map((y) => opt(String(y), String(y), P.year)).join('')}</select><select class="select" data-f="sort" aria-label="Order">${opt('new', 'Latest first', P.sort)}${opt('az', 'Companies A to Z', P.sort)}</select></div><div class="doc-list">${docList(D)}</div>`;
    const list = el.querySelector('.doc-list'); const redo = () => { P.n = MORE; list.innerHTML = docList(D); };
    el.querySelector('input').addEventListener('input', (e) => { P.q = e.target.value; redo(); });
    el.querySelectorAll('select').forEach((x) => x.addEventListener('change', () => { P[x.dataset.f] = x.value; redo(); }));
    el.querySelectorAll('[data-type]').forEach((b) => b.addEventListener('click', () => { P.type = b.dataset.type; el.querySelectorAll('[data-type]').forEach((x) => { x.classList.toggle('on', x === b); x.setAttribute('aria-pressed', String(x === b)); }); redo(); }));
    list.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.all) { const s = b.dataset.all; const open = !P.open.has(s); if (open) P.open.add(s); else P.open.delete(s); list.innerHTML = docList(D); const co = list.querySelector(`[data-co="${s}"]`); co.querySelector('[data-all]').focus({ preventScroll: true }); if (!open) co.scrollIntoView({ block: 'nearest' }); } else if ('more' in b.dataset) { const at = P.n; P.n += MORE; list.innerHTML = docList(D); list.querySelectorAll('.doc-co')[at]?.querySelector('header').focus({ preventScroll: true }); }
    });
  }

  return {
    calendar: (el, tools) => { T = tools; section(el, 'company-actions', drawCalendar); },
    /** a company's documents, newest first, for its results table (results.js) */
    reports: async (s) => (await get('documents')).rows.filter((d) => d.s === s).map((d) => ({ ...d, href: url(d.u) })),
    documents: (el, tools) => { T = tools; section(el, 'documents', drawDocuments); },
  };
})();
