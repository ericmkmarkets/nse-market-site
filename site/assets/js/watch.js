/* The watchlist: stocks picked by the reader, with a private note on each. Shown as a section, and on the
   star in a stock's popup (overview.js). Signed out, or in the portfolio's device-only mode, the list stays
   in this browser; signed in, it is kept in the account, in the profile's aliases JSON under '__watch'
   (like the reader's own fees), so no database change is needed. The two lists are never mixed by themselves:
   the section offers to copy the browser's stocks into the account.
   One item: { a: day added, n: note, x: 1 when taken off (the note is kept for if it comes back) } */
window.MPWatch = (() => {
  'use strict';
  const KEY = 'mp-watch', MAX = 100, NOTE = 600;
  const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
  const nf = (x, d = 2) => x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
  const signed = (x, d = 1) => { if (!isNum(x)) return '—'; const v = +x.toFixed(d) || 0; return `${v > 0 ? '+' : ''}${nf(v, d)}%`; };
  const tone = (x) => (!isNum(x) || Math.abs(x) < 0.005 ? '' : x > 0 ? 'up' : 'down'); const sort = (x) => ` data-sort="${isNum(x) ? x : ''}"`;
  const today = () => new Date(Date.now() + 3 * 36e5).toISOString().slice(0, 10); // Nairobi
  const P = () => window.MPPortfolio; const say = (t) => (T?.toast || P()?.toast)?.(t);
  let T = null, D = null, el = null, H = null, timer = 0;

  // ---------- where the list lives ----------
  /** 'browser', 'account', or 'wait' while an account is still loading (writing then would lose its settings) */
  function place() { const S = P()?.state; if (!S?.user || S.store?.kind !== 'cloud') return 'browser'; return S.loaded === S.user.id ? 'account' : 'wait'; }
  /** only well-formed items, whatever the storage holds */
  function clean(o) {
    const out = {}; if (o && typeof o === 'object' && !Array.isArray(o)) for (const [s, x] of Object.entries(o)) if (/^[A-Z0-9.&-]{1,12}$/.test(s) && x && typeof x === 'object') out[s] = { a: /^\d{4}-\d{2}-\d{2}$/.test(x.a) ? x.a : today(), n: String(x.n || '').slice(0, NOTE), ...(x.x ? { x: 1 } : {}) };
    return out;
  }
  const browser = () => { try { return clean(JSON.parse(localStorage.getItem(KEY))); } catch { return {}; } };
  const items = () => (place() === 'account' ? clean(P().state.profile.aliases?.__watch) : place() === 'browser' ? browser() : {});
  const symbols = (all = items()) => Object.keys(all).filter((s) => !all[s].x);

  function save(all) {
    if (place() === 'wait') { say('Your account is still loading. Try again in a moment.'); return false; }
    if (place() === 'browser') { try { localStorage.setItem(KEY, JSON.stringify(all)); return true; } catch { say('This browser does not allow saving.'); return false; } }
    const S = P().state; S.profile.aliases = { ...(S.profile.aliases || {}), __watch: all };
    clearTimeout(timer); timer = setTimeout(flush, 700); return true;
  }
  /** sends the account's list; typing a note calls save() at every key, this runs once it stops */
  async function flush() {
    if (!timer) return; clearTimeout(timer); timer = 0; if (place() !== 'account') return; const S = P().state;
    try { await S.store.saveProfile(S.profile); } catch (e) { console.warn('watchlist', e); say('The watchlist could not be saved to your account. Check your connection.'); }
  }
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

  // ---------- changes ----------
  const has = (s) => { const x = items()[s]; return !!x && !x.x; };
  const note = (s) => items()[s]?.n || '';
  function add(list) {
    const all = items(); let n = 0;
    for (const [s, x] of list) { if (all[s] && !all[s].x) continue; if (symbols(all).length >= MAX) { say(`A watchlist holds up to ${MAX} stocks.`); break; } all[s] = { a: x?.a || today(), n: x?.n || all[s]?.n || '' }; n++; }
    if (n && !save(all)) return 0; paint(); return n;
  }
  function remove(s) { const all = items(); if (!all[s]) return; if (all[s].n) all[s].x = 1; else delete all[s]; if (save(all)) paint(); }
  function toggle(s) { if (has(s)) { remove(s); say(`${s} is off your watchlist`); } else if (add([[s]])) say(`${s} is on your watchlist`); }
  function setNote(s, text) { const all = items(); if (!all[s]) return; all[s].n = String(text).slice(0, NOTE); if (save(all)) paint(); }

  // ---------- in the stock popup ----------
  const popup = (s) => (has(s) ? `<div class="wl-note"><label for="wlNote">My note on ${T ? T.esc(s) : s}</label><textarea id="wlNote" class="input" data-wl-note="${s}" rows="2" maxlength="${NOTE}" placeholder="Why I am watching it, a price I would pay, what to check next">${T ? T.esc(note(s)) : ''}</textarea></div>` : '');
  document.addEventListener('input', (e) => { const s = e.target.dataset?.wlNote; if (s) setNote(s, e.target.value); });
  document.addEventListener('focusout', (e) => { if (e.target.dataset?.wlNote) flush(); });

  // ---------- the section ----------
  function table(rows, all) {
    const by = new Map(rows.map((r) => [r.s, r])); const list = symbols(all).sort();
    const cell = (x, c = '') => `<td class="${c} ${tone(x)}"${sort(x)}>${signed(x)}</td>`;
    return `<div class="table-wrap"><table class="data wl-table" data-tkey="watchlist" data-tx-limit="25"><thead><tr><th class="l" scope="col">Ticker</th><th scope="col">Price</th><th scope="col">1 day</th><th scope="col">Since added</th><th class="hide-sm" scope="col">1 month</th><th class="hide-sm" scope="col">This year</th><th class="l hide-sm nosort" scope="col">My note</th><th class="nosort"><span class="sr">Remove</span></th></tr></thead><tbody>${list.map((s) => {
      const r = by.get(s), x = all[s]; const n = x.n.trim();
      return `<tr${T.ov(`stock:${s}`)}><td class="sym l" data-sort="${T.esc(s)}"><span class="symcell" title="${T.esc(T.coName(s))}">${T.logo(s, 22)}<span>${T.esc(s)}${n ? `<small class="wl-s">${T.esc(n)}</small>` : ''}</span></span></td><td${sort(r?.p)}>${isNum(r?.p) ? nf(r.p) : '—'}</td><td class="${tone(r?.pct)}"${sort(r?.pct)}>${signed(r?.pct, 2)}</td><td class="${tone(H?.since(s, x.a))}"${sort(H?.since(s, x.a))} title="Since the close of ${T.esc(T.prettyDate(x.a))}">${signed(H?.since(s, x.a))}</td>${cell(H?.change(s, 'm1'), 'hide-sm')}${cell(H?.change(s, 'ytd'), 'hide-sm')}<td class="l hide-sm wl-n"><button type="button" class="wl-edit${n ? '' : ' none'}" data-wl-edit="${T.esc(s)}">${n ? T.esc(n) : 'Add a note'}</button></td><td class="wl-x"><button type="button" class="wl-rm" data-wl-rm="${T.esc(s)}" aria-label="Take ${T.esc(s)} off the watchlist" title="Take off the watchlist"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7L7 17"/></svg></button></td></tr>`;
    }).join('')}</tbody></table></div>`;
  }
  function paint() {
    if (!el?.isConnected || !D || !el.querySelector('[data-wl-list]')) return;
    const all = items(), n = symbols(all).length, at = place(), rows = D.sections.equities?.rows || [];
    const more = at === 'account' ? symbols(browser()).filter((s) => !(all[s] && !all[s].x)) : [];
    el.querySelector('[data-wl-list]').innerHTML = at === 'wait' ? '<div class="empty">Loading the list in your account…</div>' : n ? table(rows, all) : '<div class="empty">No stocks here yet. Add one above, or open any stock and press the star.</div>';
    el.querySelector('[data-wl-where]').innerHTML = `${at === 'account' ? 'The list and your notes are kept in your account. Other users cannot see them.' : 'The list and your notes are kept in this browser only. Sign in to My portfolio to keep a list in your account.'}${more.length ? ` <button type="button" class="pf-link" data-wl-copy>Add ${more.length === 1 ? more[0] : `the ${more.length} stocks`} saved in this browser</button>` : ''}`;
  }
  function draw(node, d, tools) {
    T = tools; D = d; el = node; const rows = d.sections.equities?.rows || [];
    if (!node.querySelector('[data-wl-list]')) {
      node.innerHTML = `<div data-upd></div><form class="controls wl-add" novalidate><input class="input" list="wlSyms" name="s" placeholder="Ticker or company, e.g. SCOM" autocomplete="off" aria-label="Stock to add"><datalist id="wlSyms"></datalist><button class="pill-btn">Add to watchlist</button></form><div data-wl-list></div><p class="muted small" data-wl-where></p>`;
      node.querySelector('form').addEventListener('submit', (e) => {
        e.preventDefault(); const i = e.target.s, q = i.value.trim(); if (!q) return; const R = D.sections.equities?.rows || [];
        const f = R.find((r) => r.s === q.toUpperCase()) || R.find((r) => T.coName(r.s).toLowerCase().includes(q.toLowerCase()));
        if (!f) return say(`No NSE stock matches \u201c${q}\u201d.`);
        if (has(f.s)) say(`${f.s} is already on your watchlist`); else if (add([[f.s]])) i.value = '';
      });
      node.addEventListener('click', (e) => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.wlRm) { const s = b.dataset.wlRm; remove(s); say(`${s} is off your watchlist`); node.querySelector('.wl-add .input').focus({ preventScroll: true }); }
        else if (b.dataset.wlEdit) { const q = b.getBoundingClientRect(); window.MPOverview?.open(`stock:${b.dataset.wlEdit}`, { x: q.left, y: q.bottom }); document.getElementById('wlNote')?.focus(); }
        else if ('wlCopy' in b.dataset) { const from = browser(); const n = add(symbols(from).map((s) => [s, from[s]])); if (n) say(`Added ${n} stock${n === 1 ? '' : 's'} to the list in your account`); }
      });
    }
    node.querySelector('[data-upd]').innerHTML = T.updLine(d.sections.equities?.updatedAt || d.sections.equities?.asOf);
    node.querySelector('datalist').innerHTML = rows.map((r) => `<option value="${T.esc(r.s)}">${T.esc(T.coName(r.s))}</option>`).join('');
    paint(); if (location.hash === '#watchlist' || symbols().length) window.MPRisk?.metrics(d).then((x) => { if (H !== x) { H = x; paint(); } }, () => {});
  }
  window.addEventListener('mp:pf-user', paint);
  return { has, note, toggle, setNote, popup, draw, symbols: () => symbols(), clean };
})();
