/* Sortable column headers and a 10-row collapse for every data table on the site.
   Works on any <table class="data"> as soon as it appears (sections, the portfolio view and
   tables drawn later), so the rendering code only writes plain tables.
   - Click (or Enter on) a header to sort: dates oldest -> newest, text A -> Z, numbers
     largest first; click again to reverse. A cell may carry data-sort="<value>" to sort by.
   - Headers marked class="nosort" (sparklines, buttons) stay plain.
   - Tables with more than 10 rows show 10 plus a "Show all" button.
   - Sort and open state are remembered per table, so a refresh (every 30-60 s) keeps them.
   - Add class "no-tx" to a table to leave it alone; data-tx-limit="N" changes the row limit;
     th[data-tx-default="asc|desc"] picks the starting sort. */
(() => {
  'use strict';
  const LIMIT = 10;
  const memory = new Map(); // table key -> { col, dir, open }
  const states = new WeakMap(); // <table> -> its state object
  const MON = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

  // ---------- values ----------
  function asDate(s) {
    let m = /^(\d{4})-(\d{2})(?:-(\d{2}))?(?:[ T](\d{1,2}):(\d{2}))?/.exec(s);
    if (m) return Date.UTC(+m[1], +m[2] - 1, +(m[3] || 1), +(m[4] || 0), +(m[5] || 0));
    m = /^(\d{4})-Q([1-4])$/.exec(s); if (m) return Date.UTC(+m[1], (+m[2] - 1) * 3, 1);
    m = /^(?:[A-Za-z]{3},?\s+)?(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?,?\s+(\d{4})(?:,?\s+(\d{1,2}):(\d{2}))?/.exec(s);
    if (m && MON[m[2].toLowerCase()]) return Date.UTC(+m[3], MON[m[2].toLowerCase()] - 1, +m[1], +(m[4] || 0), +(m[5] || 0));
    m = /^([A-Za-z]{3})[a-z]*\s+(\d{4})$/.exec(s); if (m && MON[m[1].toLowerCase()]) return Date.UTC(+m[2], MON[m[1].toLowerCase()] - 1, 1);
    m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s); if (m) return Date.UTC(+m[3], +m[2] - 1, +m[1]); // CBK / Kenyan style, day first
    return null;
  }
  function asNum(s) {
    const t = s.replace(/[\s,]/g, '').replace(/^(KES|KSh|Ksh|USD|US\$|\$|€|£)/i, '').replace(/[▲▼■]/g, '');
    const m = /^([-+−]?)(\d*\.?\d+)(tn|bn|m|k|%|bp|pts|x)?$/i.exec(t);
    if (!m) return null;
    const mult = { tn: 1e12, bn: 1e9, m: 1e6, k: 1e3 }[(m[3] || '').toLowerCase()] || 1;
    return (m[1] === '-' || m[1] === '−' ? -1 : 1) * parseFloat(m[2]) * mult;
  }
  const cellText = (td) => (td?.dataset.sort ?? td?.textContent ?? '').trim();
  const empty = (s) => !s || /^(—|-|–|n\/?a)$/i.test(s);

  function colType(rows, i) {
    let d = 0, n = 0, t = 0;
    for (const r of rows.slice(0, 40)) {
      const s = cellText(r.cells[i]); if (empty(s)) continue;
      if (asDate(s) !== null) d++; else if (asNum(s) !== null) n++; else t++;
    }
    if (!d && !n && !t) return null; // nothing to sort (sparklines, buttons)
    return d >= n && d >= t ? 'date' : n >= t ? 'num' : 'text';
  }
  const value = (td, type) => { const s = cellText(td); if (empty(s)) return null; return type === 'date' ? asDate(s) : type === 'num' ? asNum(s) : s.toLowerCase(); };

  // ---------- table ----------
  const bodyRows = (t) => [...(t.tBodies[0]?.rows || [])].filter((r) => r.cells.length > 1 || !r.cells[0]?.colSpan || r.cells[0].colSpan <= 1);
  function keyOf(t) {
    if (t.dataset.tkey) return t.dataset.tkey;
    const sec = t.closest('.cpanel') ? 'cpanel' : t.closest('[id]')?.id || '';
    const hdr = [...(t.tHead?.rows[t.tHead.rows.length - 1]?.cells || [])].map((c) => c.textContent.trim()).join('|');
    return `${sec}::${hdr}`;
  }

  function sortBy(t, col, dir) {
    const tb = t.tBodies[0]; const hdr = t.tHead.rows[t.tHead.rows.length - 1];
    const th = hdr.cells[col]; const type = th?.dataset.txType; if (!type) return;
    const rows = bodyRows(t);
    const keyed = rows.map((r, i) => ({ r, i, v: value(r.cells[col], type) }));
    keyed.sort((a, b) => {
      if (a.v === null && b.v === null) return a.i - b.i;
      if (a.v === null) return 1; if (b.v === null) return -1; // blanks always last
      const c = type === 'text' ? a.v.localeCompare(b.v, 'en', { numeric: true }) : a.v - b.v;
      return (c || a.i - b.i) * (c ? dir : 1);
    });
    keyed.forEach(({ r }) => tb.append(r));
    [...hdr.cells].forEach((c, i) => { if (!c.dataset.txType) return; c.setAttribute('aria-sort', i === col ? (dir > 0 ? 'ascending' : 'descending') : 'none'); c.classList.toggle('tx-on', i === col); });
  }

  function hint(type, dir) {
    if (type === 'date') return dir > 0 ? 'oldest first' : 'newest first';
    if (type === 'text') return dir > 0 ? 'A to Z' : 'Z to A';
    return dir > 0 ? 'smallest first' : 'largest first';
  }

  function collapse(t, st) {
    const limit = +(t.dataset.txLimit || LIMIT);
    const rows = bodyRows(t);
    const host = t.closest('.table-wrap') || t;
    let bar = host.nextElementSibling?.classList.contains('tx-more') ? host.nextElementSibling : null;
    if (rows.length <= limit) { rows.forEach((r) => r.classList.remove('tx-hide')); bar?.remove(); return; }
    rows.forEach((r, i) => r.classList.toggle('tx-hide', !st.open && i >= limit));
    if (!bar) {
      bar = document.createElement('div'); bar.className = 'tx-more';
      bar.innerHTML = '<button type="button" class="pill-btn"></button>';
      host.after(bar);
    }
    const b = bar.firstElementChild;
    b.setAttribute('aria-expanded', String(!!st.open));
    b.innerHTML = st.open ? `Show first ${limit} <span aria-hidden="true">▴</span>` : `Show all ${rows.length} rows <span aria-hidden="true">▾</span>`;
    b.onclick = () => {
      st.open = !st.open; collapse(t, st);
      if (!st.open) { const top = host.getBoundingClientRect().top; if (top < 0) host.scrollIntoView({ block: 'start', behavior: 'smooth' }); }
    };
  }

  function enhance(t) {
    if (t.dataset.tx || t.classList.contains('no-tx') || !t.tHead || !t.tBodies[0]) return;
    t.dataset.tx = '1';
    const key = keyOf(t);
    const st = memory.get(key) || { col: -1, dir: 1, open: false };
    memory.set(key, st); states.set(t, st);
    const hdr = t.tHead.rows[t.tHead.rows.length - 1];
    const rows = bodyRows(t);
    let def = null;
    [...hdr.cells].forEach((th, i) => {
      if (th.classList.contains('nosort') || !th.textContent.trim()) return;
      const type = colType(rows, i); if (!type) return;
      th.dataset.txType = type; th.classList.add('tx-sort'); th.tabIndex = 0;
      if (!th.querySelector('.tx-ind')) th.insertAdjacentHTML('beforeend', '<span class="tx-ind" aria-hidden="true"></span>');
      th.title = `Sort ${hint(type, type === 'num' ? -1 : 1)}`;
      if (th.dataset.txDefault && def === null) def = { col: i, dir: th.dataset.txDefault === 'desc' ? -1 : 1 };
    });
    if (st.col < 0 && def) { st.col = def.col; st.dir = def.dir; }
    if (st.col >= 0 && hdr.cells[st.col]?.dataset.txType) sortBy(t, st.col, st.dir);
    collapse(t, st);
  }

  // Every render writes a new <table>, so marking the element is enough.
  const scan = (root = document) => root.querySelectorAll('table.data:not([data-tx])').forEach(enhance);

  function onSort(e) {
    const th = e.target.closest?.('th.tx-sort'); if (!th) return;
    if (e.type === 'keydown') { if (e.key !== 'Enter' && e.key !== ' ') return; e.preventDefault(); }
    const t = th.closest('table'); const st = states.get(t); if (!st) return;
    const i = th.cellIndex; const type = th.dataset.txType;
    if (st.col === i) st.dir = -st.dir; else { st.col = i; st.dir = type === 'num' ? -1 : 1; }
    sortBy(t, st.col, st.dir);
    th.title = `Sort ${hint(type, -st.dir)}`;
    collapse(t, st);
  }
  document.addEventListener('click', onSort);
  document.addEventListener('keydown', onSort);
  let queued = false;
  const queue = () => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; scan(); }); };
  if ('MutationObserver' in window) new MutationObserver((ms) => { if (ms.some((m) => m.addedNodes.length)) queue(); }).observe(document.documentElement, { childList: true, subtree: true });
  document.addEventListener('DOMContentLoaded', () => scan());
  window.MPTables = { scan, asDate, asNum };
})();
