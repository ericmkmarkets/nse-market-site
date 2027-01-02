/* Market Pulse: personal portfolio (sign-in, statement import, manual entry, performance).
   Accounts and data live in Supabase (Postgres + Row Level Security), so each person only ever sees
   their own rows. Statement files are read in the browser and never uploaded: only the parsed
   transactions are saved. Without Supabase settings the page offers a device-only mode. */
(() => {
  'use strict';
  const C = window.PFCore;
  const CFG = window.MP_CONFIG || {};
  const SB = { url: CFG.supabaseUrl || '', key: CFG.supabaseKey || '' };
  const SB_SRC = 'assets/vendor/supabase-2.120.1.min.js';
  const LOCAL_KEY = 'mp-pf-local-v1';
  const MIN_PASSWORD = 10;      // for new accounts and new passwords; a shorter one set before 31 Dec 2026 still signs in
  const human = async () => window.MPHuman?.token();   // see human.js
  const IDLE_MS = 5 * 60_000;   // sign out after 5 minutes without any activity (or 5 minutes away from the page)
  const LEAVE_MS = 30_000;      // leaving the page counts as signing out; 30 s grace so a refresh keeps you in
  const SS = (() => { try { sessionStorage.setItem('mp-t', '1'); sessionStorage.removeItem('mp-t'); return sessionStorage; } catch { return null; } })();
  // Sessions live in this tab only (sessionStorage), never as a remembered default account in localStorage.
  try { Object.keys(localStorage).filter((k) => /^sb-.*-auth-token/.test(k) || k === LOCAL_KEY + '-on').forEach((k) => localStorage.removeItem(k)); } catch {}
  const tabStore = { getItem: (k) => SS?.getItem(k) ?? null, setItem: (k, v) => SS?.setItem(k, v), removeItem: (k) => SS?.removeItem(k) };
  const KIND_LABEL = { deposit: 'Deposit', withdrawal: 'Withdrawal', buy: 'Buy', sell: 'Sell', fee: 'Fee / charge', income: 'Other income', dividend: 'Dividend' };

  // ---------- small helpers ----------
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
  const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
  const cls = (x) => (!isNum(x) ? 'flat' : x > 0.004 ? 'up' : x < -0.004 ? 'down' : 'flat');
  const n2 = (x, d = 2) => (isNum(x) ? x.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d }) : '—');
  const nq = (x) => (isNum(x) ? x.toLocaleString('en-US', { maximumFractionDigits: 4 }) : '—');
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const dShort = (iso) => (iso ? `${+iso.slice(8, 10)} ${MONTHS[+iso.slice(5, 7) - 1]} ${iso.slice(0, 4)}` : '—');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const S = { store: null, user: null, profile: { display_name: '', brokers: [], aliases: {} }, txns: [], data: window.MP_LAST || null,
    broker: 'all', range: 'ALL', alloc: 'stock', hide: localStorage.getItem('mp-pf-hide') === '1', txKind: 'all', open: false, busy: false };

  const money = (x, { sign = false, cur = true } = {}) => {
    if (!isNum(x)) return '—';
    if (S.hide) return `${cur ? 'KES ' : ''}•••••`;
    const s = sign ? (x > 0.004 ? '+' : x < -0.004 ? '−' : '') : x < -0.004 ? '−' : '';
    return `${s}${cur ? 'KES ' : ''}${n2(Math.abs(x))}`;
  };
  const pctTxt = (x) => (isNum(x) ? `${x > 0.004 ? '+' : x < -0.004 ? '−' : ''}${Math.abs(x).toFixed(2)}%` : '—');

  function logo(brokerId, size = 22) {
    const b = C.brokerById(brokerId);
    const ini = b.name.replace(/[^A-Za-z0-9 ]/g, '').split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
    const img = b.domain ? `<img data-logo alt="" loading="lazy" src="https://www.google.com/s2/favicons?domain=${encodeURIComponent(b.domain)}&sz=64">` : '';
    return `<span class="pf-logo" style="--c:${esc(b.color)};--s:${size}px" aria-hidden="true"><i>${esc(ini)}</i>${img}</span>`;
  }
  // Hide a logo image that fails to load so the initials show instead.
  function wireLogos(root) { $$('img[data-logo]', root).forEach((i) => { if (i.dataset.w) return; i.dataset.w = 1; const off = () => i.remove(); i.addEventListener('error', off); if (i.complete && !i.naturalWidth) off(); }); }
  function stockBadge(sym) {
    let hsh = 0; for (const ch of String(sym)) hsh = (hsh * 31 + ch.charCodeAt(0)) >>> 0;
    return `<span class="pf-badge" style="--h:${hsh % 360}" aria-hidden="true">${esc(C.usTicker(sym).replace(/[^A-Z0-9]/gi, '').slice(0, 4))}</span>`;
  }

  // ---------- market data from the main page ----------
  const quotes = () => C.quoteMap(S.data?.sections?.equities, X.us, fxKes('USD'));
  const BASE = /^https:\/\//.test(CFG.dataBase || '') ? CFG.dataBase.replace(/\/?$/, '/') : '';
  const X = { closes: new Map(), nasi: null, actions: null, us: null, fx: null, want: new Set() };
  /** Full price history of the shares in the account, the NASI and the corporate calendar; the page redraws as they arrive. */
  const US_FILES = [['#us', 'data/us.json'], ['#fx', 'data/assets/fx_USD.json']];
  const histFile = (s) => [s, `data/history/${encodeURIComponent(s)}.json`];
  function loadExtras() {
    const syms = [...new Set(S.txns.filter((t) => t.symbol && (t.kind === 'buy' || t.kind === 'sell')).map((t) => t.symbol))];
    return getFiles([...syms.filter((s) => !C.isUS(s)).map(histFile), ['#nasi', 'data/assets/index_NASI.json'], ['#actions', 'data/company-actions.json'], US_FILES[1], ['#bill', 'data/assets/cbk_tbill91.json'], ['#cpi', 'data/assets/cbk_inflation.json'], ...(syms.some(C.isUS) ? [US_FILES[0]] : [])]);
  }
  const loading = new Map(); // so a second caller waits for a file that is already on its way
  function getFiles(need) {
    const todo = need.filter(([k]) => !X.want.has(k)); if (!todo.length) return Promise.all(need.map(([k]) => loading.get(k))); todo.forEach(([k]) => X.want.add(k));
    const v = String(S.data?.generatedAt || '').slice(0, 13);
    const all = Promise.all(todo.map(async ([k, f]) => {
      try {
        const res = await fetch(`${BASE}${f}?v=${encodeURIComponent(v)}`); if (!res.ok) throw new Error(res.status); const j = await res.json();
        if (k === '#actions') X.actions = j.rows; else if (k === '#bill') X.bill = C.rateIndex(j, { keep: 0.85, term: 91 }); else if (k === '#cpi') X.cpi = C.rateIndex(j); else if (k === '#us') { X.us = j; X.usHist = null; } else { const m = new Map(); j.d.forEach((d, i) => { if (isNum(j.c[i])) m.set(d, j.c[i]); }); if (k === '#nasi') X.nasi = m; else if (k === '#fx') { X.fx = [...m].sort((a, b) => (a[0] < b[0] ? -1 : 1)); X.usHist = null; } else X.closes.set(k, m); }
      } catch (e) { if (!/404/.test(e.message)) X.want.delete(k); }
    })).then(() => { if (S.open && S.user) draw(); });
    todo.forEach(([k]) => loading.set(k, all));
    return Promise.all(need.map(([k]) => loading.get(k)));
  }
  /** KES for one dollar on a day: the last Central Bank rate on or before it. */
  function usdRate(day) {
    const a = X.fx; if (!a?.length || day > a.at(-1)[0]) return fxKes('USD') || a?.at(-1)[1] || null;
    let lo = 0, hi = a.length - 1; if (day < a[0][0]) return null; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (a[m][0] <= day) lo = m; else hi = m - 1; } return a[lo][1];
  }
  function usHist() {
    if (!X.us || !X.fx) return new Map();
    return (X.usHist ||= new Map([...new Set(S.txns.map((t) => t.symbol).filter(C.isUS))].filter((s) => X.us.c[C.usTicker(s)]).map((s) => [s, new Map(X.us.d.map((d, i) => { const v = X.us.c[C.usTicker(s)][i]; return [d, isNum(v) ? v * usdRate(d) : null]; }))])));
  }
  // KES for one unit of a foreign currency, at the latest Central Bank rate (the bank quotes some of them the other way round)
  const fxKes = (cur) => C.kesRate(S.data?.sections?.macro?.cbkFx?.rows, cur);
  const tradingDay = (d) => { const w = new Date(`${d}T00:00:00Z`).getUTCDay(); return w % 6 !== 0 && !window.MPDays?.holiday(d); };
  const entitled = (tx) => C.entitlements(tx, X.actions || [], { trading: tradingDay, fx: fxKes });
  const withExtras = (tx) => [...tx, ...entitled(tx).txns];
  function hist() {
    const E = S.data?.sections?.equities; const dates = E?.histDates || []; const m = new Map([...X.closes, ...usHist()]);
    for (const r of E?.rows || []) if (!m.has(r.s)) if (Array.isArray(r.h) && r.h.length === dates.length) m.set(r.s, new Map(dates.map((d, i) => [String(d).slice(0, 10), r.h[i]])));
    return m;
  }
  const liveSymbols = () => new Set((S.data?.sections?.equities?.rows || []).map((r) => r.s));
  window.addEventListener('mp:data', (e) => { S.data = e.detail; if (S.open && S.user) draw(); });

  // ---------- storage: Supabase (accounts) or this device only ----------
  function loadScript(src) { return new Promise((res, rej) => { if (window.supabase) return res(); const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('Could not load the sign-in library.')); document.head.append(s); }); }
  const toDb = (t, uid) => ({ user_id: uid, broker: t.broker, trade_date: t.date, kind: t.kind, symbol: t.symbol || null, name: t.name || null, quantity: t.qty || null, price: t.price || null, amount: Math.abs(+t.amount || 0), fees: +t.fees || 0, ref: t.ref || null, note: t.note || null, source: t.source || 'manual', seq: t.seq || 0 });
  const fromDb = (r) => ({ id: r.id, broker: r.broker, date: r.trade_date, kind: r.kind, symbol: r.symbol || '', name: r.name || '', qty: +r.quantity || 0, price: +r.price || 0, amount: +r.amount || 0, fees: +r.fees || 0, ref: r.ref, note: r.note || '', source: r.source, seq: r.seq || 0 });

  async function cloudStore() {
    await loadScript(SB_SRC);
    const sb = window.supabase.createClient(SB.url, SB.key, { auth: { persistSession: true, storage: tabStore, storageKey: 'mp-pf-auth', autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit' } });
    const redirect = `${location.origin}${location.pathname}?pf=1`;
    const store = {
      kind: 'cloud', sb,
      async deleteAccount() {
        // report PDFs live in storage under <user id>/<report id>/ and do not cascade, so remove them first
        try {
          const B = sb.storage.from('reports'); const uid = S.user.id;
          const { data: dirs } = await B.list(uid, { limit: 1000 }); const paths = [];
          for (const d of dirs || []) { const { data: fs } = await B.list(`${uid}/${d.name}`, { limit: 100 }); (fs || []).forEach((f) => paths.push(`${uid}/${d.name}/${f.name}`)); }
          for (let i = 0; i < paths.length; i += 100) await B.remove(paths.slice(i, i + 100));
        } catch (e) { console.warn('report files', e); }
        const { error } = await sb.rpc('delete_my_account'); if (error) throw error;
      },
      async session() { const { data } = await sb.auth.getSession(); return data.session?.user || null; },
      async signIn(email, password) { const { data, error } = await sb.auth.signInWithPassword({ email, password, options: { captchaToken: await human() } }); if (error) throw error; return data.user; },
      async signUp(email, password, name) { const { data, error } = await sb.auth.signUp({ email, password, options: { captchaToken: await human(), data: { display_name: name }, emailRedirectTo: redirect } }); if (error) throw error; return data; },
      async resend(email) { const { error } = await sb.auth.resend({ type: 'signup', email, options: { captchaToken: await human(), emailRedirectTo: redirect } }); if (error) throw error; },
      async reset(email) { const { error } = await sb.auth.resetPasswordForEmail(email, { captchaToken: await human(), redirectTo: redirect }); if (error) throw error; },
      async setPassword(password) { const { error } = await sb.auth.updateUser({ password }); if (error) throw error; },
      async signOut() { try { await sb.auth.signOut({ scope: 'local' }); } catch {} tabStore.removeItem('mp-pf-auth'); },
      async setName(name) { try { await sb.auth.updateUser({ data: { display_name: name } }); } catch {} },
      async load() {
        const uid = S.user.id; const all = [];
        for (let from = 0; ; from += 1000) {
          const { data, error } = await sb.from('pf_transactions').select('*').order('trade_date').order('seq').range(from, from + 999);
          if (error) throw error; all.push(...data); if (data.length < 1000) break;
        }
        const { data: p } = await sb.from('pf_profiles').select('*').eq('user_id', uid).maybeSingle();
        return { txns: all.map(fromDb), profile: p || { display_name: S.user.user_metadata?.display_name || '', brokers: [], aliases: {} } };
      },
      async add(rows) {
        const uid = S.user.id; let added = 0;
        for (let i = 0; i < rows.length; i += 500) {
          const chunk = rows.slice(i, i + 500).map((t) => toDb(t, uid));
          const { data, error } = await sb.from('pf_transactions').upsert(chunk, { onConflict: 'user_id,broker,kind,ref', ignoreDuplicates: true }).select('id');
          if (error) throw error; added += data.length;
        }
        return added;
      },
      async remove(ids) { for (let i = 0; i < ids.length; i += 200) { const { error } = await sb.from('pf_transactions').delete().in('id', ids.slice(i, i + 200)); if (error) throw error; } },
      async update(ids, patch) { const { error } = await sb.from('pf_transactions').update(patch).in('id', ids); if (error) throw error; },
      // edit one saved row; ref, source and seq stay as they were so a re-imported statement still finds it
      async edit(id, t) { const { user_id, ref, source, seq, ...patch } = toDb(t, S.user.id); const { error } = await sb.from('pf_transactions').update(patch).eq('id', id); if (error) throw error; },
      async saveProfile(p) { const { error } = await sb.from('pf_profiles').upsert({ user_id: S.user.id, display_name: p.display_name || null, brokers: p.brokers || [], aliases: p.aliases || {}, updated_at: new Date().toISOString() }); if (error) throw error; },
    };
    sb.auth.onAuthStateChange((evt, session) => {
      if (evt === 'PASSWORD_RECOVERY') { openPortfolio(); newPasswordModal(); }
      if (evt === 'SIGNED_OUT' && S.user) { S.user = null; S.loaded = null; S.txns = []; S.profile = { display_name: '', brokers: [], aliases: {} }; if (S.open) { draw(); authModal(); } }
      if (evt === 'SIGNED_IN' && session && !S.user) { S.user = session.user; afterLogin(); }
    });
    return store;
  }
  function localStore() {
    const read = () => { try { return JSON.parse(localStorage.getItem(LOCAL_KEY)) || { txns: [], profile: { brokers: [], aliases: {} } }; } catch { return { txns: [], profile: { brokers: [], aliases: {} } }; } };
    const write = (d) => localStorage.setItem(LOCAL_KEY, JSON.stringify(d));
    const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()));
    return {
      kind: 'local',
      async session() { return tabStore.getItem(LOCAL_KEY + '-on') ? { id: 'local', email: 'This device only' } : null; },
      async signIn() { tabStore.setItem(LOCAL_KEY + '-on', '1'); return { id: 'local', email: 'This device only' }; },
      async signOut() { tabStore.removeItem(LOCAL_KEY + '-on'); },
      async setName() {},
      async load() { const d = read(); return { txns: d.txns, profile: d.profile }; },
      async add(rows) {
        const d = read(); const keys = new Set(d.txns.filter((t) => t.ref).map((t) => `${t.broker}|${t.kind}|${t.ref}`)); let n = 0;
        for (const t of rows) { const k = `${t.broker}|${t.kind}|${t.ref}`; if (t.ref && keys.has(k)) continue; keys.add(k); d.txns.push({ ...t, id: uid() }); n++; }
        write(d); return n;
      },
      async remove(ids) { const d = read(); const s = new Set(ids); d.txns = d.txns.filter((t) => !s.has(t.id)); write(d); },
      async update(ids, patch) { const d = read(); const s = new Set(ids); d.txns.forEach((t) => { if (s.has(t.id)) Object.assign(t, patch.symbol !== undefined ? { symbol: patch.symbol } : patch); }); write(d); },
      async edit(id, t) { const d = read(); const x = d.txns.find((y) => y.id === id); if (x) { const { ref, source, seq, id: _i, ...patch } = t; Object.assign(x, patch); } write(d); },
      async saveProfile(p) { const d = read(); d.profile = p; write(d); },
      wipe() { localStorage.removeItem(LOCAL_KEY); tabStore.removeItem(LOCAL_KEY + '-on'); },
    };
  }

  async function ensureStore() {
    if (S.store) return S.store;
    if (SB.url && SB.key) { try { S.store = await cloudStore(); return S.store; } catch (e) { console.error(e); toast('Could not reach the sign-in service. Check your connection.'); } }
    return null;
  }

  // ---------- shell ----------
  let root;
  function buildRoot() {
    root = document.getElementById('pf');
    root.innerHTML = `
      <div class="pf-top">
        <button class="pf-back" data-act="close" aria-label="Back to markets"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg><span>Markets</span></button>
        <h2 class="pf-title">My portfolio <span class="pf-verified" title="Private to your account" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 2l2.4 2.1 3.2-.4.9 3.1 2.8 1.6-1 3 1 3-2.8 1.6-.9 3.1-3.2-.4L12 22l-2.4-2.1-3.2.4-.9-3.1L2.7 15.6l1-3-1-3 2.8-1.6.9-3.1 3.2.4z"/><path class="tick" d="M8 12.5l2.6 2.5L16 9.5"/></svg></span></h2>
        <p class="pf-hello" id="pfHello" aria-live="polite"></p>
        <div class="pf-actions">
          <div class="pf-bpick" id="pfBrokerFilter"></div>
          <button class="pill-btn" data-act="add">＋ Transaction</button>
          <button class="pill-btn" data-act="import">Import statement</button>
          <button class="icon-btn" data-act="hide" aria-label="Hide or show amounts" title="Hide or show amounts"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5C6.5 5 2.7 9.4 1.5 12c1.2 2.6 5 7 10.5 7s9.3-4.4 10.5-7C21.3 9.4 17.5 5 12 5zm0 11a4 4 0 110-8 4 4 0 010 8z"/></svg></button>
          <div class="pf-acct"><button class="icon-btn" data-act="acct" aria-label="Account" aria-haspopup="true"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 12a5 5 0 100-10 5 5 0 000 10zm0 2c-4.4 0-9 2.2-9 5v3h18v-3c0-2.8-4.6-5-9-5z"/></svg></button><div class="pf-acct-menu" role="menu"></div></div>
        </div>
      </div>
      <div class="pf-body" id="pfBody"><div class="empty">Loading your portfolio…</div></div>`;
    root.addEventListener('click', onClick);
  }
  function onClick(e) {
    const b = e.target.closest('[data-act]'); if (!b || !root.contains(b)) return;
    const a = b.dataset.act;
    if (a === 'close') closePortfolio();
    else if (a === 'add') { if (S.user) txModal(); else authModal(); }
    else if (a === 'import') { if (S.user) importModal(); else authModal(); }
    else if (a === 'hide') { S.hide = !S.hide; localStorage.setItem('mp-pf-hide', S.hide ? '1' : '0'); draw(); }
    else if (a === 'acct') { e.stopPropagation(); acctMenu(); }
    else if (a === 'range') { S.range = b.dataset.v; draw(); }
    else if (a === 'alloc') { S.alloc = b.dataset.v; draw(); }
    else if (a === 'signin') authModal();
    else if (a === 'del') delTx(b.dataset.id);
    else if (a === 'recdiv') txModal(null, { kind: 'dividend', broker: b.dataset.b, symbol: b.dataset.s, date: b.dataset.d, amount: b.dataset.n, note: 'Paid to M-PESA or bank' });
    else if (a === 'edit') { const t = S.txns.find((x) => x.id === b.dataset.id); if (t) txModal(t); }
    else if (a === 'link') linkModal(b.dataset.name);
    else if (a === 'export') exportCsv();
    else if (a === 'brokers') brokersModal();
    else if (a === 'nosetup') { try { localStorage.setItem(SETUP_KEY, '1'); } catch {} draw(); }
    else if (a === 'feerate') feeRateModal(b.dataset.id);
    else if (a === 'rl') { const tr = b.closest('tr'); const open = tr.classList.toggle('open'); $$(`tr[data-parent="${CSS.escape(tr.dataset.sym)}"]`, root).forEach((r) => (r.hidden = !open)); }
  }

  function openPortfolio() {
    if (!root) buildRoot();
    $('#navDropdown')?.classList.remove('open');
    if (!S.open) { S.from = window.scrollY; S.open = true; root.hidden = false; document.body.classList.add('pf-on'); requestAnimationFrame(() => root.classList.add('show')); if (location.hash !== '#portfolio') history.pushState(null, '', '#portfolio'); }
    start();
  }
  function closePortfolio() {
    S.open = false; root.classList.remove('show'); document.body.classList.remove('pf-on');
    const back = S.from || 0; if (window.scrollY !== back) window.scrollTo({ top: back, behavior: 'instant' }); // where the page was before
    closeModal(); setTimeout(() => { if (!S.open) root.hidden = true; }, reduceMotion ? 0 : 320);
    if (location.hash === '#portfolio') history.pushState(null, '', location.pathname + location.search.replace(/([?&])pf=1&?/, '$1').replace(/\?$/, ''));
  }

  async function start() {
    if (S.user) { draw(); return; }
    if (awayTooLong()) await forgetSession();
    const store = await ensureStore();
    let user = store ? await store.session() : null;
    if (!user && tabStore.getItem(LOCAL_KEY + '-on')) { S.store = localStore(); user = await S.store.session(); }
    if (user) { S.user = user; await afterLogin(); return; }
    draw(); authModal('in', { problem: badLink }); badLink = null;
  }
  async function afterLogin() {
    closeModal();
    try {
      const { txns, profile } = await S.store.load();
      S.txns = txns; S.profile = { display_name: '', brokers: [], aliases: {}, ...profile }; S.loaded = S.user.id;
    } catch (e) { console.error(e); toast(friendly(e)); }
    if (!S.data) { try { S.data = await (await fetch(`data/latest.json?t=${Date.now()}`, { cache: 'no-store' })).json(); } catch {} }
    touch(); draw(); alertsState();
    const ready = new CustomEvent('mp:pf-ready', { cancelable: true });
    const first = firstName();
    if (!first && S.store.kind === 'cloud') nameModal();
    else { greetToast(); if (window.dispatchEvent(ready) && !S.txns.length) onboardModal(); }
  }

  // ---------- first steps: a short list until the account is set up ----------
  const SETUP_KEY = 'mp-setup-hide';
  /** S.alerts: true or false once known; null while unknown or on a device-only portfolio, which cannot have alerts */
  async function alertsState() {
    S.alerts = null; if (S.store?.kind !== 'cloud') return; const uid = S.user.id;
    const { data, error } = await S.store.sb.from('notification_settings').select('alert_push, alert_email').eq('user_id', uid).maybeSingle();
    if (error || S.user?.id !== uid) return; S.alerts = !!(data?.alert_push || data?.alert_email); draw();
  }
  window.addEventListener('mp:alerts-saved', (e) => { S.alerts = e.detail; draw(); });
  function setupCard() {
    const some = !!S.txns.length; let hid = false; try { hid = localStorage.getItem(SETUP_KEY) === '1'; } catch {}
    const steps = [
      [!!S.profile.brokers?.length, 'Choose your brokers', 'Each one charges its own fees, and the sums use them.', '<button type="button" class="@" data-act="brokers">Choose</button>'],
      [some, 'Add your history', 'Upload a client statement, use Ziidi screenshots or type the trades in.', '<button type="button" class="pf-link" data-act="add">Type in</button><button type="button" class="@" data-act="import">Upload</button>'],
      ...(S.store?.kind === 'cloud' ? [[S.alerts === true, 'Turn on alerts', 'A message when a share you follow moves or reaches your price.', '<button type="button" class="@" data-open-alerts>Turn on</button>']] : []),
    ];
    const done = steps.filter((x) => x[0]).length; if (some && (hid || done === steps.length || S.alerts !== false)) return '';
    const next = steps.findIndex((x) => !x[0]);
    return `<section class="pf-card pf-setup" aria-labelledby="pfSetup"><div class="pf-card-h"><h4 id="pfSetup">Set up your portfolio</h4><span class="muted small">${done} of ${steps.length} done</span></div>
      <ol>${steps.map(([ok, t, s, b], i) => `<li class="${ok ? 'done' : ''}"><i aria-hidden="true">${ok ? '✓' : i + 1}</i><span><b>${t}</b>${ok ? '<small>Done</small>' : `<small>${s}</small>`}</span>${ok ? '' : `<span class="pf-do">${b.replace('@', i === next ? 'pf-btn' : 'pill-btn')}</span>`}</li>`).join('')}</ol>${some ? '<button type="button" class="pf-link" data-act="nosetup">Hide this list</button>' : ''}</section>`;
  }

  // ---------- greeting ----------
  const firstName = () => String(S.profile.display_name || S.user?.user_metadata?.display_name || '').trim().split(/\s+/)[0] || '';
  function greeting(name) {
    const hr = +new Date().toLocaleString('en-GB', { timeZone: 'Africa/Nairobi', hour: '2-digit', hour12: false });
    const part = hr < 5 ? 'Up late' : hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
    const day = new Date().toLocaleString('en-GB', { timeZone: 'Africa/Nairobi', weekday: 'long' });
    if (!name) return hr < 5 ? 'Up late? Markets open at 9:30' : `${part}`;
    const n = name;
    const opts = [`${part}, ${n}`, `${part}, ${n}`, `Hello, ${n}`, `Welcome back, ${n}`, `How is the day going, ${n}?`, `Happy ${day}, ${n}`];
    if (hr < 5) return `Up late, ${n}? Markets open at 9:30`;
    return opts[Math.floor(Math.random() * opts.length)];
  }
  function greetToast() { const n = firstName(); if (n || S.store?.kind === 'local') toast(`${greeting(n)} 👋`); }
  function nameModal() {
    const m = modal(`<h3>What should we call you?</h3><p class="muted small">Used only to greet you when you sign in.</p><form novalidate><label class="pf-f"><span>Your name</span><input class="input" name="n" autocomplete="name" maxlength="80" required></label><p class="pf-err" role="alert"></p><div class="pf-row end"><button class="pf-btn">Save</button></div></form>`, { locked: true });
    m.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault(); const n = e.target.n.value.trim(); if (n.length < 2) { m.querySelector('.pf-err').textContent = 'Enter your name.'; return; }
      S.profile.display_name = n; try { await S.store.saveProfile(S.profile); await S.store.setName(n); } catch (x) { console.warn(x); }
      closeModal(); draw(); greetToast(); if (window.dispatchEvent(new CustomEvent('mp:pf-ready', { cancelable: true })) && !S.txns.length) onboardModal();
    });
  }

  // ---------- automatic sign-out (5 min idle, or leaving the page) ----------
  const ACT_KEY = 'mp-pf-active'; const LEFT_KEY = 'mp-pf-left';
  let lastAct = Date.now(); let idleTimer = null;
  function touch() { lastAct = Date.now(); try { SS?.setItem(ACT_KEY, String(lastAct)); SS?.removeItem(LEFT_KEY); } catch {} }
  function awayTooLong() {
    const now = Date.now(); const act = +(SS?.getItem(ACT_KEY) || 0); const left = +(SS?.getItem(LEFT_KEY) || 0);
    return (left && now - left > LEAVE_MS) || (act && now - act > IDLE_MS);
  }
  async function forgetSession() {
    try { if (!S.store) await ensureStore(); await S.store?.signOut(); } catch {}
    tabStore.removeItem('mp-pf-auth'); tabStore.removeItem(LOCAL_KEY + '-on'); SS?.removeItem(ACT_KEY); SS?.removeItem(LEFT_KEY);
  }
  async function autoSignOut(reason) {
    if (!S.user) return;
    await forgetSession();
    S.user = null; S.loaded = null; S.txns = []; S.profile = { display_name: '', brokers: [], aliases: {} }; S.store = null;
    closeModal(); draw(); if (S.open) authModal();
    toast(reason);
  }
  function checkIdle() { if (S.user && Date.now() - lastAct > IDLE_MS) autoSignOut('Signed out after 5 minutes without activity. Sign in again to continue.'); }
  let lastTouchWrite = 0;
  const onAct = () => { if (!S.user || document.hidden) return; lastAct = Date.now(); if (lastAct - lastTouchWrite > 5000) { lastTouchWrite = lastAct; touch(); } };
  ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart', 'scroll'].forEach((ev) => document.addEventListener(ev, onAct, { passive: true, capture: true }));
  document.addEventListener('visibilitychange', () => { if (document.hidden) { try { SS?.setItem(ACT_KEY, String(lastAct)); } catch {} } else checkIdle(); });
  window.addEventListener('pagehide', () => { if (S.user) { try { SS?.setItem(LEFT_KEY, String(Date.now())); SS?.setItem(ACT_KEY, String(lastAct)); } catch {} } });
  window.addEventListener('pageshow', (e) => { if (e.persisted && S.user && awayTooLong()) autoSignOut('Signed out because you left the page. Sign in again to continue.'); });
  idleTimer = setInterval(checkIdle, 15_000);

  // ---------- account menu ----------
  function acctMenu() {
    const m = $('.pf-acct-menu', root); const open = !m.classList.contains('open');
    m.innerHTML = S.user ? `<p class="small"><b>${esc(S.profile.display_name || S.user.user_metadata?.display_name || '')}</b><br><span class="muted">${esc(S.user.email || '')}</span></p>
      <button data-m="brokers">My brokers</button><button data-open-alerts>Alerts</button><button data-m="export">Export transactions (CSV)</button><button data-m="privacy">Privacy</button>${S.store?.kind === 'local' ? '<button data-m="wipe" class="danger">Delete all data on this device</button>' : '<button data-m="delacct" class="danger">Delete my account</button>'}<button data-m="out">Sign out</button>`
      : `<button data-m="in">Sign in</button>`;
    m.classList.toggle('open', open);
    m.onclick = async (e) => {
      const k = e.target.closest('button')?.dataset.m; if (!k) return; m.classList.remove('open');
      if (k === 'out') { await forgetSession(); S.user = null; S.loaded = null; S.txns = []; S.profile = { display_name: '', brokers: [], aliases: {} }; S.store = null; draw(); authModal(); toast('Signed out'); }
      if (k === 'in') authModal();
      if (k === 'brokers') brokersModal();
      if (k === 'export') exportCsv();
      if (k === 'privacy') privacyModal();
      if (k === 'delacct') deleteAccountModal();
      if (k === 'wipe') confirmModal('Delete everything saved on this device?', 'This removes the transactions stored in this browser. It cannot be undone.', 'Delete', () => { S.store.wipe(); S.user = null; S.loaded = null; S.txns = []; S.profile = { display_name: '', brokers: [], aliases: {} }; S.store = null; draw(); authModal(); });
    };
    const off = (e) => { if (!m.contains(e.target)) { m.classList.remove('open'); document.removeEventListener('click', off); } };
    if (open) setTimeout(() => document.addEventListener('click', off), 0);
  }

  // ---------- privacy ----------
  const PRIVACY = `<h3>How your data is kept</h3>${window.MPLegal.privacy}<div class="pf-row end"><button class="pf-btn" data-close>OK</button></div>`; // legal.js holds the text, the privacy page shows it too
  function privacyModal(back) { const m = modal(PRIVACY); m.querySelector('[data-close]').addEventListener('click', () => { closeModal(); if (back) setTimeout(back, 220); }); }
  function deleteAccountModal() {
    const m = modal(`<h3>Delete your account?</h3>
      <p class="small">This permanently removes your account, every transaction, your brokers, and your alert and email settings. It cannot be undone. Backup copies that still hold your data are deleted within three months. <button type="button" class="pf-link" data-exp>Export your transactions first</button>.</p>
      <form class="pf-form" novalidate><label class="pf-f"><span>Type DELETE to confirm</span><input class="input" name="c" autocomplete="off" autocapitalize="characters"></label>
      <p class="pf-err" role="alert"></p>
      <div class="pf-row end"><button type="button" class="pill-btn" data-cancel>Cancel</button><button class="pf-btn danger" type="submit" disabled>Delete my account</button></div></form>`);
    const f = m.querySelector('form'); const btn = f.querySelector('[type=submit]');
    f.c.addEventListener('input', () => { btn.disabled = f.c.value.trim().toUpperCase() !== 'DELETE'; });
    m.querySelector('[data-cancel]').addEventListener('click', closeModal);
    m.querySelector('[data-exp]').addEventListener('click', exportCsv);
    f.addEventListener('submit', async (e) => {
      e.preventDefault(); if (btn.disabled) return; btn.disabled = true; btn.textContent = 'Deleting…';
      try { await S.store.deleteAccount(); }
      catch (x) { btn.disabled = false; btn.textContent = 'Delete my account'; f.querySelector('.pf-err').textContent = friendly(x); return; }
      await forgetSession(); S.user = null; S.loaded = null; S.txns = []; S.profile = { display_name: '', brokers: [], aliases: {} }; S.store = null;
      closeModal(); draw(); toast('Your account and its data have been deleted');
    });
  }

  // ---------- modals ----------
  let modalEl = null; let lastFocus = null;
  function modal(html, { wide = false, locked = false, cls: extra = '' } = {}) {
    closeModal(); lastFocus = document.activeElement;
    modalEl = el('div', 'pf-modal-wrap');
    modalEl.innerHTML = `<div class="pf-modal ${wide ? 'wide' : ''} ${extra}" role="dialog" aria-modal="true">${locked ? '' : '<button class="pf-x" aria-label="Close">×</button>'}${html}</div>`;
    root.append(modalEl); wireLogos(modalEl);
    requestAnimationFrame(() => modalEl.classList.add('show'));
    if (!locked) { modalEl.querySelector('.pf-x').addEventListener('click', closeModal); modalEl.addEventListener('mousedown', (e) => { if (e.target === modalEl) closeModal(); }); }
    modalEl.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); if (!locked) closeModal(); } if (e.key === 'Tab') trap(e); });
    setTimeout(() => (modalEl?.querySelector('[data-focus]') || modalEl?.querySelector('input:not([type=hidden]),select,button:not(.pf-x)'))?.focus(), 60);
    return modalEl.querySelector('.pf-modal');
  }
  function trap(e) { const f = $$('button,input,select,textarea,a[href]', modalEl).filter((x) => !x.disabled && x.offsetParent); if (!f.length) return; const i = f.indexOf(document.activeElement); if (e.shiftKey && i <= 0) { e.preventDefault(); f.at(-1).focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); } }
  function closeModal() { if (!modalEl) return; const m = modalEl; modalEl = null; m.classList.remove('show'); setTimeout(() => m.remove(), 200); lastFocus?.focus?.({ preventScroll: true }); }
  function confirmModal(title, text, ok, fn) {
    const m = modal(`<h3>${esc(title)}</h3><p class="muted">${esc(text)}</p><div class="pf-row end"><button class="pill-btn" data-c="no">Cancel</button><button class="pf-btn danger" data-c="yes">${esc(ok)}</button></div>`);
    m.querySelector('[data-c=no]').onclick = closeModal; m.querySelector('[data-c=yes]').onclick = async () => { closeModal(); await fn(); };
  }

  // a password box with a Show button; it hides the password again when the form is sent
  const pwField = (name, label, attrs, cls2 = '') => `<div class="pf-f ${cls2}"><label for="pw-${name}">${label}</label><span class="pf-pw"><input class="input" id="pw-${name}" name="${name}" type="password" ${attrs}><button type="button" data-eye aria-label="Show ${label.toLowerCase()}" aria-pressed="false">Show</button></span></div>`;
  function eye(b, on) { const i = b.previousElementSibling; i.type = on ? 'text' : 'password'; b.textContent = on ? 'Hide' : 'Show'; b.setAttribute('aria-pressed', String(on)); }
  document.addEventListener('click', (e) => { const b = e.target.closest?.('[data-eye]'); if (!b) return; eye(b, b.getAttribute('aria-pressed') !== 'true'); b.previousElementSibling.focus({ preventScroll: true }); });
  document.addEventListener('submit', (e) => e.target.querySelectorAll('[data-eye]').forEach((b) => eye(b, false)), true);

  // Landing pop-up: sign in / create account
  let resendAt = 0; // when the next confirmation e-mail may be asked for
  function authModal(tab = 'in', { problem = null } = {}) {
    const cloud = !!(SB.url && SB.key);
    const m = modal(`
      <div class="pf-auth">
        <div class="pf-auth-art"><span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span><h3>Your portfolio, kept private</h3><p class="muted small">Track every deposit, trade and withdrawal across your brokers, with live NSE prices. Other users can't see your account. <button type="button" class="pf-link" data-privacy>How your data is kept</button></p></div>
        <div class="pf-auth-form">
          ${cloud ? `<div class="seg pf-tabs" role="group" aria-label="Account"><button type="button" data-t="in" aria-pressed="${tab === 'in'}" class="${tab === 'in' ? 'on' : ''}">Sign in</button><button type="button" data-t="up" aria-pressed="${tab === 'up'}" class="${tab === 'up' ? 'on' : ''}">Create account</button></div>
          <form novalidate>
            <label class="pf-f up-only"><span>Your name</span><input class="input" name="name" autocomplete="name" maxlength="80" placeholder="e.g. Eric" ${tab === 'up' ? 'data-focus' : ''}></label>
            <label class="pf-f"><span>Email</span><input class="input" name="email" type="email" autocomplete="username" autocapitalize="off" spellcheck="false" required value="" ${tab === 'in' ? 'data-focus' : ''}></label>
            ${pwField('password', 'Password', 'autocomplete="current-password" required')}
            ${pwField('password2', 'Confirm password', `autocomplete="new-password" minlength="${MIN_PASSWORD}"`, 'up-only')}
            <div data-human></div>
            <p class="pf-err" role="alert"></p>
            <button class="pf-btn" type="submit">${tab === 'in' ? 'Sign in' : 'Create account'}</button>
            <button class="pill-btn" type="button" data-resend hidden>Send the link again</button>
            <button class="pf-link in-only" type="button" data-forgot>Forgot password?</button>
          </form>` : `<p class="kicker">Accounts</p><p class="muted small">Online accounts are not switched on for this site yet. You can still use the tracker: your data stays in this browser on this device.</p>`}
          <div class="pf-or"><span>or</span></div>
          <button class="pill-btn pf-local" type="button">Use on this device only (no account)</button>
          <p class="muted tiny">Statements are read in your browser. Only the transactions are saved, never the file. For your security you are signed out when you leave the page or after 5 minutes without activity.</p>
        </div>
      </div>`, { wide: true, cls: 'auth' });
    const setTab = (t) => { tab = t; m.classList.toggle('mode-up', t === 'up'); $$('.pf-tabs button', m).forEach((b) => { b.classList.toggle('on', b.dataset.t === t); b.setAttribute('aria-pressed', String(b.dataset.t === t)); }); const sb = m.querySelector('[type=submit]'); if (sb) sb.textContent = t === 'in' ? 'Sign in' : 'Create account'; const pw = m.querySelector('[name=password]'); if (pw) pw.autocomplete = t === 'in' ? 'current-password' : 'new-password'; const er = m.querySelector('.pf-err'); if (er) { er.className = 'pf-err'; er.textContent = ''; } };
    setTab(tab);
    $$('.pf-tabs button', m).forEach((b) => b.addEventListener('click', () => setTab(b.dataset.t)));
    m.querySelector('[data-privacy]')?.addEventListener('click', () => privacyModal(() => authModal(tab)));
    m.querySelector('.pf-local').addEventListener('click', async () => { S.store = localStore(); S.user = await S.store.signIn(); await afterLogin(); });
    const f = m.querySelector('form'); if (!f) return;
    window.MPHuman?.start(m.querySelector('[data-human]'));
    const err = m.querySelector('.pf-err'), again = m.querySelector('[data-resend]'); const say = (text, ok) => { err.className = `pf-err${ok ? ' ok' : ''}`; err.textContent = text; };
    // the confirmation link: sent again at most once a minute
    let tick = null; const wait = () => { clearInterval(tick); const show = () => { const s = Math.ceil((resendAt - Date.now()) / 1000); again.disabled = s > 0; again.textContent = s > 0 ? `Send the link again in ${s} s` : 'Send the link again'; if (s <= 0 || !again.isConnected) clearInterval(tick); }; show(); tick = setInterval(show, 1000); };
    const offer = () => { again.hidden = false; wait(); };
    again.addEventListener('click', async () => {
      const email = f.email.value.trim(); if (!/^\S+@\S+\.\S+$/.test(email)) { say('Type your email above first, then send the link.'); f.email.focus(); return; }
      again.disabled = true; again.textContent = 'Sending…';
      try { const st = await ensureStore(); if (!st) throw new Error('Sign-in service unavailable.'); await st.resend(email); resendAt = Date.now() + 60e3; say(`If ${email} is still waiting to be confirmed, a new link is on its way. Only the newest link works. Look in the spam folder too.`, true); }
      catch (e2) { if (/rate limit|security purposes|after \d+ seconds/i.test(e2?.message || '')) resendAt = Date.now() + 60e3; say(friendly(e2)); }
      wait();
    });
    if (problem) { say(problem.text); offer(); }
    m.querySelector('[data-forgot]').addEventListener('click', async () => {
      const email = f.email.value.trim(); if (!/^\S+@\S+\.\S+$/.test(email)) { err.textContent = 'Type your email above first, then tap “Forgot password?”.'; return; }
      try { const st = await ensureStore(); await st.reset(email); err.className = 'pf-err ok'; err.textContent = 'Check your email for a link to set a new password.'; } catch (e2) { err.className = 'pf-err'; err.textContent = friendly(e2); }
    });
    f.addEventListener('submit', async (e) => {
      e.preventDefault(); err.className = 'pf-err'; err.textContent = '';
      const email = f.email.value.trim(); const pw = f.password.value;
      if (!/^\S+@\S+\.\S+$/.test(email)) { err.textContent = 'Enter a valid email address.'; return; }
      if (pw.length < (tab === 'up' ? MIN_PASSWORD : 1)) { err.textContent = tab === 'up' ? `Use at least ${MIN_PASSWORD} characters for the password.` : 'Enter your password.'; return; }
      if (tab === 'up' && f.name.value.trim().length < 2) { err.textContent = 'Enter your name so we can greet you.'; return; }
      if (tab === 'up' && pw !== f.password2.value) { err.textContent = 'The two passwords do not match.'; return; }
      const btn = f.querySelector('[type=submit]'); btn.disabled = true; btn.textContent = 'Please wait…';
      try {
        const st = await ensureStore(); if (!st) throw new Error('Sign-in service unavailable.');
        if (tab === 'in') { S.user = await st.signIn(email, pw); await afterLogin(); }
        else {
          const r = await st.signUp(email, pw, f.name.value.trim());
          if (r.session) { S.user = r.user; S.profile.display_name = f.name.value.trim(); await afterLogin(); try { await st.saveProfile(S.profile); } catch {} }
          else if (r.user && r.user.identities && !r.user.identities.length) say('That email already has an account. Sign in instead, or use “Forgot password?” there.');
          else { say(`Almost there. We sent a confirmation link to ${email}. Open it on this device to finish. If nothing arrives in a few minutes, look in the spam folder.`, true); resendAt = Date.now() + 60e3; offer(); }
        }
      } catch (e2) { err.textContent = friendly(e2); if (/email not confirmed/i.test(e2?.message || '')) offer(); }
      finally { btn.disabled = false; btn.textContent = tab === 'in' ? 'Sign in' : 'Create account'; }
    });
  }
  function newPasswordModal() {
    const m = modal(`<h3>Set a new password</h3><form novalidate>${pwField('p', 'New password', `autocomplete="new-password" minlength="${MIN_PASSWORD}"`)}<p class="pf-err" role="alert"></p><button class="pf-btn" type="submit">Save password</button></form>`);
    m.querySelector('form').addEventListener('submit', async (e) => { e.preventDefault(); const p = e.target.p.value; const er = m.querySelector('.pf-err'); if (p.length < MIN_PASSWORD) { er.textContent = `Use at least ${MIN_PASSWORD} characters.`; return; } try { await S.store.setPassword(p); closeModal(); toast('Password updated'); } catch (x) { er.textContent = friendly(x); } });
  }
  function friendly(e) {
    const m = String(e?.message || e || 'Something went wrong');
    if (/captcha/i.test(m)) return 'The check against bots did not finish. Reload the page and try again.';
    if (/invalid login/i.test(m)) return 'Wrong email or password.';
    if (/email not confirmed/i.test(m)) return 'Please confirm your email first: open the link we sent you, or send it again.';
    if (/already registered|already been registered/i.test(m)) return 'That email already has an account. Sign in instead.';
    if (/rate limit|security purposes|after \d+ seconds/i.test(m)) return 'Too many attempts. Wait a minute and try again.';
    if (/failed to fetch|network/i.test(m)) return 'No connection to the server. Check your internet.';
    if (/relation .* does not exist|schema cache/i.test(m)) return 'The portfolio database tables are not set up yet (run supabase/schema.sql).';
    return m;
  }

  // Broker picker: a dropdown that shows each broker's logo.
  function brokerPicker(host, { value, all = false, mine = false, onChange }) {
    const ids = mine ? [...new Set([...(S.profile.brokers || []), ...S.txns.map((t) => t.broker)])] : C.BROKERS.map((b) => b.id);
    const used = [...new Set([...(S.profile.brokers || []), ...S.txns.map((t) => t.broker)])];
    let list = mine ? ids : [...used.filter((id) => !C.BROKERS.some((b) => b.id === id)), ...C.BROKERS.map((b) => b.id)];
    if (!mine) list.sort((a, b) => (used.includes(b) - used.includes(a)));
    const opts = [...(all ? ['all'] : []), ...list];
    const label = (id) => (id === 'all' ? `<span class="pf-logo all" aria-hidden="true"><i>★</i></span><span>All brokers</span>` : `${logo(id)}<span>${esc(C.brokerById(id).name)}</span>`);
    host.classList.add('pf-dd'); host.innerHTML = `<button type="button" class="pf-dd-btn" aria-haspopup="listbox" aria-expanded="false">${value ? label(value) : '<span class="muted">Choose broker…</span>'}<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>
      <ul class="pf-dd-menu" role="listbox">${opts.map((id) => `<li role="option" tabindex="-1" data-id="${esc(id)}" aria-selected="${id === value}">${label(id)}</li>`).join('')}${all ? '' : '<li role="option" tabindex="-1" data-id="__other"><span class="pf-logo" aria-hidden="true"><i>＋</i></span><span>Other broker…</span></li>'}</ul>`;
    wireLogos(host);
    const btn = host.querySelector('.pf-dd-btn'); const menu = host.querySelector('.pf-dd-menu');
    const close = () => { host.classList.remove('open'); btn.setAttribute('aria-expanded', 'false'); document.removeEventListener('click', outside); };
    const outside = (e) => { if (!host.contains(e.target)) close(); };
    btn.addEventListener('click', () => { const o = host.classList.toggle('open'); btn.setAttribute('aria-expanded', String(o)); if (o) { setTimeout(() => document.addEventListener('click', outside), 0); (menu.querySelector('[aria-selected=true]') || menu.firstElementChild).focus(); } else close(); });
    menu.addEventListener('keydown', (e) => { const items = [...menu.children]; const i = items.indexOf(document.activeElement); if (e.key === 'ArrowDown') { e.preventDefault(); items[Math.min(items.length - 1, i + 1)].focus(); } if (e.key === 'ArrowUp') { e.preventDefault(); items[Math.max(0, i - 1)].focus(); } if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); document.activeElement.click(); } if (e.key === 'Escape') { e.stopPropagation(); close(); btn.focus(); } });
    menu.addEventListener('click', (e) => {
      const li = e.target.closest('li'); if (!li) return; let id = li.dataset.id;
      if (id === '__other') { const n = (prompt('Broker name') || '').trim().slice(0, 60); if (!n) return; id = `custom:${n}`; }
      close(); host.dataset.value = id; btn.innerHTML = `${label(id)}<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg>`; wireLogos(btn); onChange?.(id);
    });
    if (value) host.dataset.value = value;
  }

  function onboardModal() {
    const sel = new Set(S.profile.brokers || []);
    const m = modal(`<p class="kicker">Welcome${S.profile.display_name ? ', ' + esc(S.profile.display_name.split(' ')[0]) : ''}</p><h3>Which brokers do you trade with?</h3><p class="muted small">Pick all that apply. You can add more later.</p>
      <div class="pf-bgrid">${C.BROKERS.map((b) => `<button type="button" class="pf-bcard ${sel.has(b.id) ? 'on' : ''}" data-id="${b.id}" aria-pressed="${sel.has(b.id)}">${logo(b.id, 28)}<span>${esc(b.name)}</span></button>`).join('')}</div>
      <h3 class="mt">How would you like to add your history?</h3>
      <div class="pf-row"><button class="pf-btn" data-go="import">Upload a client statement</button><button class="pill-btn" data-go="manual">Enter transactions manually</button></div>`, { wide: true });
    $$('.pf-bcard', m).forEach((b) => b.addEventListener('click', () => { const id = b.dataset.id; sel.has(id) ? sel.delete(id) : sel.add(id); b.classList.toggle('on', sel.has(id)); b.setAttribute('aria-pressed', sel.has(id)); }));
    $$('[data-go]', m).forEach((b) => b.addEventListener('click', async () => {
      S.profile.brokers = [...sel]; try { await S.store.saveProfile(S.profile); } catch (e) { console.warn(e); }
      draw(); b.dataset.go === 'import' ? importModal() : txModal();
    }));
  }
  function brokersModal() {
    const sel = new Set(S.profile.brokers || []);
    const m = modal(`<h3>My brokers</h3><div class="pf-bgrid">${C.BROKERS.map((b) => `<button type="button" class="pf-bcard ${sel.has(b.id) ? 'on' : ''}" data-id="${b.id}" aria-pressed="${sel.has(b.id)}">${logo(b.id, 28)}<span>${esc(b.name)}</span></button>`).join('')}</div><div class="pf-row end"><button class="pf-btn" data-save>Save</button></div>`, { wide: true });
    $$('.pf-bcard', m).forEach((b) => b.addEventListener('click', () => { const id = b.dataset.id; sel.has(id) ? sel.delete(id) : sel.add(id); b.classList.toggle('on', sel.has(id)); }));
    m.querySelector('[data-save]').addEventListener('click', async () => { S.profile.brokers = [...new Set([...sel, ...(S.profile.brokers || []).filter((x) => x.startsWith('custom:'))])]; try { await S.store.saveProfile(S.profile); } catch (e) { toast(friendly(e)); } closeModal(); draw(); });
  }

  // Manual entry
  function txModal(ed = null, pre = null) {
    const syms = [...liveSymbols()].sort();
    const defBroker = ed ? ed.broker : pre ? pre.broker : S.broker !== 'all' ? S.broker : (S.profile.brokers?.[0] || S.txns.at(-1)?.broker || '');
    // A statement line is matched on re-import by broker + type + reference, so those two stay fixed for it.
    const locked = !!(ed && ed.ref && ed.source === 'statement');
    const KINDS = ['deposit', 'buy', 'sell', 'withdrawal', 'dividend', 'fee'];
    const m = modal(`<h3>${ed ? 'Edit transaction' : 'Add a transaction'}</h3>
      <form class="pf-form" novalidate>
        ${locked ? `<p class="muted small pf-lockn">This came from your ${esc(C.brokerById(ed.broker).name)} statement (ref ${esc(ed.ref)}), so its broker and type stay as imported. That way, importing the same statement again won’t add it twice. If the broker or type is wrong, delete the row and add it again.</p>
        <div class="pf-grid2"><div class="pf-f"><span>Broker</span><div class="pf-bname">${logo(ed.broker, 18)}${esc(C.brokerById(ed.broker).name)}</div></div><div class="pf-f"><span>Type</span><div><span class="pf-kind k-${ed.kind}">${KIND_LABEL[ed.kind]}</span></div></div></div>`
        : `<div class="pf-f"><span>Broker</span><div class="pf-bsel"></div></div>
        <div class="pf-f"><span>Type</span><div class="seg pf-kinds">${(ed && !KINDS.includes(ed.kind) ? [...KINDS, ed.kind] : KINDS).map((k) => `<button type="button" data-k="${k}" class="${k === (ed || pre || { kind: 'buy' }).kind ? 'on' : ''}">${KIND_LABEL[k].replace(' / charge', '')}</button>`).join('')}</div></div>`}
        <div class="pf-f usmk" hidden><span>Market</span><div class="seg"><button type="button" data-mk="ke">Nairobi</button><button type="button" data-mk="us">United States</button></div></div>
        <div class="pf-grid2">
          <label class="pf-f"><span>Date</span><input class="input" name="date" type="date" required value="${C.isoToday()}" max="${C.isoToday()}"></label>
          <label class="pf-f trade div"><span>Stock (ticker)</span><input class="input" name="symbol" list="pfSyms" autocomplete="off" placeholder="e.g. SCOM" maxlength="40"></label>
          <label class="pf-f trade"><span>Shares</span><input class="input" name="qty" type="number" min="0" step="any" inputmode="decimal"></label>
          <label class="pf-f trade"><span class="price-l">Price per share (KES)</span><input class="input" name="price" type="number" min="0" step="any" inputmode="decimal"></label>
          <label class="pf-f usrate" hidden><span>KES for one dollar</span><input class="input" name="rate" type="number" min="0" step="any" inputmode="decimal"></label>
          <label class="pf-f trade"><span>Fees &amp; levies (KES)</span><input class="input" name="fees" type="number" min="0" step="any" inputmode="decimal" placeholder="0.00"></label>
          <label class="pf-f"><span class="amt-l">Total paid (KES)</span><input class="input" name="amount" type="number" min="0" step="any" inputmode="decimal"></label>
          <label class="pf-f full"><span>Note (optional)</span><input class="input" name="note" maxlength="120"></label>
        </div>
        <datalist id="pfSyms">${syms.map((s) => `<option value="${esc(s)}">`).join('')}</datalist>
        <p class="muted tiny pf-hint"></p>
        <p class="pf-err" role="alert"></p>
        <div class="pf-row end">${ed ? '' : '<button type="button" class="pill-btn" data-more>Save &amp; add another</button>'}<button class="pf-btn" type="submit">${ed ? 'Save changes' : 'Save'}</button></div>
      </form>`, { wide: true });
    let kind = ed ? ed.kind : pre ? pre.kind : 'buy'; let broker = defBroker;
    const US_APPS = ['hisa', 'pandapanda']; let us = ed ? C.isUS(ed.symbol) : broker === 'pandapanda'; let rateTouched = false;
    if (!locked) brokerPicker(m.querySelector('.pf-bsel'), { value: broker, onChange: (id) => { broker = id; us = id === 'pandapanda' || (us && id === 'hisa'); sync(); } });
    const f = m.querySelector('form'); const hint = m.querySelector('.pf-hint');
    if (ed) { f.date.value = ed.date; f.symbol.value = ed.symbol || ''; f.qty.value = ed.qty || ''; f.price.value = ed.price || ''; f.fees.value = ed.fees ? ed.fees : ''; f.amount.value = ed.amount || ''; f.note.value = ed.note || '';
      if (us) { f.symbol.value = C.usTicker(ed.symbol); const u = C.parseUsNote(ed.note); if (u) { f.price.value = u.usd; f.rate.value = u.rate; f.note.value = u.note; rateTouched = true; } else if (ed.price) { rateTouched = true; f.rate.value = 1; getFiles(US_FILES).then(() => { const k = usdRate(ed.date); if (k && +f.rate.value === 1) { f.rate.value = k; f.price.value = +(ed.price / k).toFixed(4); sync(); } }); } } }
    else if (pre) { f.date.value = pre.date; f.symbol.value = pre.symbol; f.amount.value = pre.amount; f.note.value = pre.note; }
    // when editing, keep the saved fees unless the person clears the box
    let feesTouched = !!ed; f.fees.addEventListener('input', () => (feesTouched = f.fees.value !== ''));
    let mkLoaded = false;
    const sync = () => {
      const trade = kind === 'buy' || kind === 'sell';
      const shares = trade || kind === 'dividend'; if (!shares) us = us && ed && C.isUS(ed.symbol);
      m.querySelector('.usmk').hidden = !shares || !(us || US_APPS.includes(broker)); $$('[data-mk]', m).forEach((b) => b.classList.toggle('on', (b.dataset.mk === 'us') === !!us));
      m.querySelector('.usrate').hidden = !us || !trade; m.querySelector('.price-l').textContent = `Price per share (${us ? 'USD' : 'KES'})`; f.symbol.placeholder = us ? 'e.g. AAPL' : 'e.g. SCOM';
      if (us && !mkLoaded) { mkLoaded = true; getFiles(US_FILES).then(() => { if (m.isConnected) sync(); }); }
      const list = us ? Object.entries(X.us?.rows || {}).map(([s, q]) => `<option value="${esc(s)}">${esc(q.n)}</option>`).join('') : syms.map((s) => `<option value="${esc(s)}">`).join(''); const dl = m.querySelector('#pfSyms'); if (dl.dataset.k !== `${us}${list.length}`) { dl.dataset.k = `${us}${list.length}`; dl.innerHTML = list; }
      if (us && trade && !rateTouched) { const k = usdRate(f.date.value || C.isoToday()); f.rate.value = k ? +k.toFixed(4) : ''; }
      $$('.trade', m).forEach((x) => (x.hidden = !trade)); m.querySelector('.div').hidden = !(trade || kind === 'dividend');
      m.querySelector('.amt-l').textContent = { buy: 'Total paid (KES)', sell: 'Net received (KES)', deposit: 'Amount deposited (KES)', withdrawal: 'Amount withdrawn (KES)', dividend: 'Dividend received (KES)', fee: 'Charge (KES)', income: 'Amount received (KES)' }[kind] || 'Amount (KES)';
      if (trade) {
        const q = +f.qty.value, k = us ? +f.rate.value || 0 : 1, p = +f.price.value * k; let est = null;
        if (q && p && !feesTouched && broker) { est = feeEst(broker, q * p, f.date.value); f.fees.value = est.total.toFixed(2); }
        const fe = +f.fees.value || 0;
        if (q && p) { f.amount.value = (kind === 'buy' ? q * p + fe : q * p - fe).toFixed(2); hint.textContent = `${nq(q)} × ${us ? `USD ${n2(+f.price.value)} × ${n2(k)}` : n2(p)} = KES ${n2(q * p)} ${kind === 'buy' ? '+' : '−'} fees KES ${n2(fe)}${est ? ` (estimated ${est.pct.toFixed(2)}%, ${BASIS[est.basis] || ''}; type the contract-note figure if it differs)` : ''}`; }
        else if (us) hint.textContent = 'The rate shown is the Central Bank’s for that day. Apps add a margin of their own, so type the rate the app gave you if you know it.';
        else hint.textContent = 'Fees fill in from your broker’s rate and the total from shares × price ± fees. Your contract note shows the exact fees.';
      }
      else hint.textContent = '';
    };
    $$('.pf-kinds button', m).forEach((b) => b.addEventListener('click', () => { kind = b.dataset.k; $$('.pf-kinds button', m).forEach((x) => x.classList.toggle('on', x === b)); sync(); }));
    f.rate.addEventListener('input', () => { rateTouched = f.rate.value !== ''; sync(); });
    $$('[data-mk]', m).forEach((b) => b.addEventListener('click', () => { us = b.dataset.mk === 'us'; f.symbol.value = ''; sync(); }));
    ['qty', 'price', 'fees', 'date'].forEach((k) => f[k].addEventListener('input', sync)); sync();
    const save = async (again) => {
      const er = m.querySelector('.pf-err'); er.textContent = '';
      const t = { broker, kind, date: f.date.value, amount: +f.amount.value, note: f.note.value.trim(), source: ed ? ed.source : 'manual' };
      if (ed) { t.symbol = ed.symbol || ''; t.name = ed.name || ''; t.qty = 0; t.price = 0; t.fees = 0; }
      if (!broker) return (er.textContent = 'Choose the broker.');
      if (!t.date || t.date > C.isoToday()) return (er.textContent = 'Enter a valid date (not in the future).');
      if (kind === 'buy' || kind === 'sell' || kind === 'dividend') {
        const raw = f.symbol.value.trim(); if (!raw) return (er.textContent = 'Enter the stock ticker or name.');
        if (us) {
          const hit = Object.entries(X.us?.rows || {}).find(([, q]) => q.n.toLowerCase() === raw.toLowerCase()); t.symbol = C.resolveTicker(`US:${hit ? hit[0] : raw.replace(/^us:/i, '')}`); t.name = C.usTicker(t.symbol);
          if (!C.isUS(t.symbol)) return (er.textContent = 'Enter the US ticker, such as AAPL.');
        } else { t.symbol = alias(raw); t.name = raw.toUpperCase() === t.symbol ? t.symbol : C.titleCase(raw); }
      }
      if (kind === 'buy' || kind === 'sell') {
        t.qty = +f.qty.value; t.price = +f.price.value; t.fees = +f.fees.value || 0;
        if (!(t.qty > 0) || !(t.price > 0)) return (er.textContent = 'Enter the number of shares and the price.');
        if (us) { const k = +f.rate.value; if (!(k > 0)) return (er.textContent = 'Enter how many shillings one dollar cost.'); t.note = C.usNote(t.price, k, t.note); t.price = +(t.price * k).toFixed(4); }
        if (kind === 'sell') { const held = C.compute(S.txns.filter((x) => x.broker === broker && x.date <= t.date && (!ed || x.id !== ed.id))).holdings.find((h) => h.symbol === t.symbol)?.qty || 0; if (held + 1e-9 < t.qty) return (er.textContent = `You only hold ${nq(held)} ${C.usTicker(t.symbol)} at ${C.brokerById(broker).name} on that date.`); }
      }
      if (!(t.amount > 0)) return (er.textContent = 'Enter the amount.');
      if (ed && !['buy', 'sell', 'dividend'].includes(kind)) { t.symbol = ''; t.name = ''; }
      if (ed) { try { await S.store.edit(ed.id, t); await reload(); toast('Changes saved'); closeModal(); } catch (x) { er.textContent = friendly(x); } return; }
      try { await S.store.add([t]); await reload(); toast(`${KIND_LABEL[kind]} saved`); if (again) { feesTouched = false; f.qty.value = f.price.value = f.fees.value = f.amount.value = f.note.value = ''; f.symbol.value = ''; sync(); } else closeModal(); }
      catch (x) { er.textContent = friendly(x); }
    };
    f.addEventListener('submit', (e) => { e.preventDefault(); save(false); });
    m.querySelector('[data-more]')?.addEventListener('click', () => save(true));
  }
  const alias = (raw) => { const k = C.cleanName(raw); const v = (S.profile.aliases || {})[k]; return typeof v === 'string' ? v : C.resolveTicker(raw, liveSymbols()); };
  // ---------- trading costs ----------
  // Own rates live in the profile's aliases JSON under '__fees' (no schema change needed).
  const customFees = () => { const f = (S.profile.aliases || {}).__fees; return f && typeof f === 'object' ? f : {}; };
  let fitCache = { key: '', fits: {} };
  const fits = () => { const key = `${S.txns.length}|${S.txns.at(-1)?.id || ''}`; if (fitCache.key !== key) fitCache = { key, fits: C.fitFees(S.txns) }; return fitCache.fits; };
  const feeEst = (broker, value, date) => C.estimateFee(broker, value, date || C.isoToday(), { custom: customFees(), fit: customFees()[broker] ? null : fits()[broker] });
  const BASIS = { fitted: 'from your trades', published: 'published rate', cap: 'regulatory maximum', yours: 'your rate' };

  // Statement import
  function importModal() {
    const m = modal(`<h3>Import a client statement</h3>
      <p class="muted small">Choose the AIB-AXYS equity statement (CSV export), or screenshots of the My Trades screen in Ziidi Trader. For other brokers, including Hisa and PandaPanda, fill in the <button type="button" class="pf-link" data-tpl>Market Pulse template</button> and upload it. Files and pictures are read on this device only.</p>
      <div class="pf-f"><span>Broker for this statement</span><div class="pf-bsel"></div></div>
      <label class="pf-drop"><input type="file" accept=".csv,text/csv,image/*" multiple hidden><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m0-12l-4 4m4-4l4 4M4 15v4a2 2 0 002 2h12a2 2 0 002-2v-4"/></svg><b>Drop the statement or screenshots here</b><span class="muted small">or tap to choose a .csv file or pictures</span></label>
      <div class="pf-preview"></div>`, { wide: true });
    let broker = S.broker !== 'all' ? S.broker : (S.profile.brokers?.includes('aib-axys') ? 'aib-axys' : S.profile.brokers?.[0] || 'aib-axys');
    let parsed = null;
    const pick = () => brokerPicker(m.querySelector('.pf-bsel'), { value: broker, onChange: (id) => { broker = id; if (parsed) preview(); } }); pick();
    m.querySelector('[data-tpl]').addEventListener('click', () => download('market-pulse-transactions-template.csv', C.TEMPLATE_CSV, 'text/csv'));
    const drop = m.querySelector('.pf-drop'); const inp = drop.querySelector('input');
    inp.addEventListener('change', () => { const l = [...inp.files]; inp.value = ''; take(l); });
    ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
    ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
    drop.addEventListener('drop', (e) => take([...e.dataTransfer.files]));
    const isPic = (x) => /^image\//.test(x.type) || /\.(png|jpe?g|webp|heic|heif)$/i.test(x.name);
    function take(files) { if (!files.length) return; const pics = files.filter(isPic); if (pics.length) { parsed = null; broker = 'ziidi'; pick(); readShots(m, pics); } else readFile(files[0]); }
    async function readFile(file) {
      const pv = m.querySelector('.pf-preview');
      if (file.size > 5e6) { pv.innerHTML = '<p class="pf-err">That file is too large for a statement (over 5 MB).</p>'; return; }
      if (/\.(pdf|xlsx?)$/i.test(file.name)) { pv.innerHTML = '<p class="pf-err">Please export the statement as CSV (AIB-AXYS: Statement → Download → CSV). PDF and Excel are not read yet.</p>'; return; }
      const text = await file.text(); if (/\bUSD\b|\bUS:|NYSE|NASDAQ/i.test(text)) await getFiles(US_FILES);
      parsed = C.parseStatement(text, liveSymbols(), { usdRate });
      if (parsed.error) { pv.innerHTML = `<p class="pf-err">${esc(parsed.error)}</p>`; parsed = null; return; }
      parsed.txns.forEach((t) => { if (t.rawName && (S.profile.aliases || {})[C.cleanName(t.rawName)]) t.symbol = S.profile.aliases[C.cleanName(t.rawName)]; });
      parsed.file = file.name; preview();
    }
    function preview() {
      const pv = m.querySelector('.pf-preview'); const tx = parsed.txns.map((t) => ({ ...t, broker: t.broker || broker })); const into = [...new Set(tx.map((t) => t.broker))];
      const c = C.compute(tx, quotes());
      const counts = {}; tx.forEach((t) => (counts[t.kind] = (counts[t.kind] || 0) + 1));
      const live = liveSymbols();
      const unknown = [...new Set(tx.filter((t) => t.symbol && !live.has(t.symbol) && !(C.isUS(t.symbol) && quotes().has(t.symbol))).map((t) => C.usTicker(t.symbol)))];
      const dates = tx.map((t) => t.date).sort();
      const ck = parsed.check;
      pv.innerHTML = `
        <div class="pf-prev-head"><b>${esc(parsed.file)}</b><span class="chip">${esc(parsed.format)}</span><span class="chip">${dShort(dates[0])} → ${dShort(dates.at(-1))}</span>${ck.ok === true ? `<span class="chip ok">✓ Balance matches statement (KES ${n2(ck.closing)})</span>` : ck.ok === false ? `<span class="chip warn">Rebuilt balance KES ${n2(ck.cash)} vs statement KES ${n2(ck.closing)}</span>` : ''}</div>
        <div class="pf-mini">${Object.entries(counts).map(([k, v]) => `<div><span>${esc(KIND_LABEL[k])}</span><b>${v}</b></div>`).join('')}</div>
        <div class="pf-mini">
          <div><span>Deposited</span><b>${money(c.deposits)}</b></div><div><span>Withdrawn</span><b>${money(c.withdrawals)}</b></div>
          <div><span>Trading fees</span><b>${money(c.fees.trading)}</b></div><div><span>Other charges</span><b>${money(c.fees.other)}</b></div>
          <div><span>Realised profit</span><b class="${cls(c.realisedTotal)}">${money(c.realisedTotal, { sign: true })}</b></div><div><span>Cash left</span><b>${money(c.cash)}</b></div>
        </div>
        ${unknown.length ? `<p class="muted small">No live price found for: ${unknown.map((u) => `<b>${esc(u)}</b>`).join(', ')}. They will use their last traded price. You can link a ticker later from Holdings.</p>` : ''}
        ${[...parsed.warnings, ...c.warnings].map((w) => `<p class="pf-warn">${esc(w)}</p>`).join('')}
        <p class="pf-err" role="alert"></p>
        <div class="pf-row end"><button class="pf-btn" data-save>Save ${tx.length} transactions to ${into.length > 1 ? `${into.length} brokers` : esc(C.brokerById(into[0] || broker).name)}</button></div>`;
      pv.querySelector('[data-save]').addEventListener('click', async (e) => {
        e.target.disabled = true; e.target.textContent = 'Saving…';
        try {
          const { rows } = C.withRefs(tx, S.txns);
          const n = await S.store.add(rows.map((t) => ({ broker: t.broker, date: t.date, kind: t.kind, symbol: t.symbol, name: t.name, qty: t.qty, price: t.price, amount: t.amount, fees: t.fees, ref: t.ref, note: t.note, source: 'statement', seq: t.seq })));
          const fresh = into.filter((b) => !S.profile.brokers?.includes(b));
          if (fresh.length) { S.profile.brokers = [...(S.profile.brokers || []), ...fresh]; try { await S.store.saveProfile(S.profile); } catch {} }
          await reload(); importedModal(n === tx.length ? `Imported ${n} transactions` : `Imported ${n} new transactions (${tx.length - n} were already saved)`);
        } catch (x) { pv.querySelector('.pf-err').textContent = friendly(x); e.target.disabled = false; e.target.textContent = 'Try again'; }
      });
    }
  }

  /** after an import: what the saved history adds up to, over the whole portfolio and by the same sums as the page */
  async function importedModal(title) {
    await Promise.race([loadExtras(), new Promise((r) => setTimeout(r, 4000))]); // dividends and US prices count too
    const c = C.compute(withExtras(S.txns), quotes(), { feeFor: (b, v) => feeEst(b, v).total }); const n = c.holdings.length; const asOf = S.data?.sections?.equities?.asOf;
    const m = modal(`<h3>${esc(title)}</h3><p class="muted small">Your whole portfolio now looks like this.</p>
      <dl class="pf-sum"><div><dt>Shares held</dt><dd>${n ? `${n} ${n === 1 ? 'company' : 'companies'}` : 'None'}</dd></div><div><dt>Value today</dt><dd>${money(c.marketValue)}</dd></div><div><dt>Profit to date</dt><dd class="${cls(c.gain)}">${money(c.gain, { sign: true })}</dd></div></dl>
      <p class="muted tiny">Profit to date counts shares sold and held, dividends and fees.${asOf ? ` Prices as of ${esc(asOf)}.` : ''}</p>
      <div class="pf-row end">${S.alerts === false ? '<button type="button" class="pill-btn" data-open-alerts>Turn on alerts</button>' : ''}<button type="button" class="pf-btn" data-see data-focus>See my portfolio</button></div>`);
    m.querySelector('[data-see]').addEventListener('click', closeModal);
  }

  // Screenshots of Ziidi Trader: read, then shown for checking before anything is saved
  async function readShots(m, files) {
    const pv = m.querySelector('.pf-preview'); const live = liveSymbols(); const note = (t) => { const b = pv.querySelector('[data-say]'); if (b) b.textContent = t; };
    pv.innerHTML = '<p class="muted small" data-say role="status">Getting the reader ready. The first time it downloads about 7 MB.</p>';
    const notes = []; let found = [];
    try {
      if (!live.size) throw new Error('The share list has not loaded yet. Try again in a moment.');
      const today = C.isoToday(); const got = [];
      for (const [i, file] of files.entries()) {
        if (file.size > 2e7) { notes.push(`${file.name} is over 20 MB and was skipped.`); continue; }
        const r = await window.MPShot.read(file, { live, fee: (v) => C.estimateFee('ziidi', v, today).total, progress: (p) => note(`Reading picture ${i + 1} of ${files.length}: ${Math.round(p * 100)}%`) });
        if (!r.trades.length) { notes.push(`No trades were found on ${file.name}. Use the My Trades screen of Ziidi Trader, with whole cards showing.`); continue; }
        if (r.cut) notes.push(`${r.cut} card${r.cut > 1 ? 's' : ''} on ${file.name} ${r.cut > 1 ? 'are' : 'is'} cut off or unclear and ${r.cut > 1 ? 'were' : 'was'} left out.`);
        const day = file.lastModified ? new Date(file.lastModified + 3 * 36e5).toISOString().slice(0, 10) : today;
        got.push({ trades: r.trades, until: day < today ? day : today });
      }
      await getFiles([...new Set(got.flatMap((g) => g.trades.map((t) => t.symbol)))].filter((s) => live.has(s)).map(histFile));
      const fits = (s, d, p) => { const h = X.closes.get(s); if (!h) return null; for (let k = 0; k < 6; k++) { const c = h.get(C.addDay(d, -k)); if (isNum(c)) return Math.abs(p / c - 1) <= 0.12; } return null; };
      const SC = window.MPShotCore; const seen = new Set();
      for (const g of got) for (const t of SC.addRefs(SC.addYears(g.trades, g.until, fits))) if (!seen.has(t.ref)) { seen.add(t.ref); found.push(t); }
      found.sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time));
    } catch (e) { notes.push(e.message || 'The picture could not be read.'); }
    if (!m.isConnected) return;
    const saved = new Set(S.txns.filter((t) => t.broker === 'ziidi' && t.ref).map((t) => t.ref));
    const fees = (t) => Math.round((t.kind === 'buy' ? t.amount - t.qty * t.price : t.qty * t.price - t.amount) * 100) / 100;
    // an edited trade gets the reference of what it now says, still different from every other line
    const refOf = (t) => { const base = window.MPShotCore.addRefs([t])[0].ref; let x = base; for (let i = 2; found.some((o) => o !== t && o.ref === x); i++) x = `${base}#${i}`; return x; };
    const fresh = () => found.filter((t) => !saved.has(t.ref));
    const render = () => {
      const old = found.length - fresh().length;
      pv.innerHTML = `${notes.map((n) => `<p class="pf-warn">${esc(n)}</p>`).join('')}
        ${found.length ? `<p class="small">Check each line against your screenshot. Ziidi shows no year, so the year is worked out from the order of the trades and the market price of the day.${old ? ` ${old} of these ${old > 1 ? 'are' : 'is'} already in your portfolio and will be skipped.` : ''}</p>
        <div class="pf-shots">${found.map((t, i) => { const was = saved.has(t.ref); return `<fieldset data-i="${i}" ${was ? 'disabled' : ''} class="${was ? 'was' : t.flags.length ? 'look' : ''}" aria-label="Trade ${i + 1}">
          <label><span>Date</span><input class="input" type="date" name="date" value="${t.date}" max="${C.isoToday()}"></label>
          <label><span>Type</span><select class="select" name="kind"><option value="buy" ${t.kind === 'buy' ? 'selected' : ''}>Buy</option><option value="sell" ${t.kind === 'sell' ? 'selected' : ''}>Sell</option></select></label>
          <label><span>Stock</span><input class="input" name="symbol" value="${esc(t.symbol)}" maxlength="8" autocomplete="off"></label>
          <label><span>Shares</span><input class="input" name="qty" inputmode="decimal" value="${t.qty}"></label>
          <label><span>Price (KES)</span><input class="input" name="price" inputmode="decimal" value="${t.price}"></label>
          <label><span>${t.kind === 'buy' ? 'Paid' : 'Received'} (KES)</span><input class="input" name="amount" inputmode="decimal" value="${t.amount}"></label>
          <p class="muted tiny">${was ? 'Already saved' : `Charges <b data-fee>${n2(fees(t))}</b>`}</p>${was ? '' : '<button type="button" class="pf-del" data-rm aria-label="Leave this trade out" title="Leave out">×</button>'}
          ${t.flags.length && !was ? `<p class="pf-warn">${t.flags.map(esc).join(' ')}</p>` : ''}</fieldset>`; }).join('')}</div>` : ''}
        <p class="pf-err" role="alert"></p>
        ${fresh().length ? `<div class="pf-row end"><button class="pf-btn" data-save>Save ${fresh().length} trade${fresh().length > 1 ? 's' : ''} to Ziidi Trader</button></div>` : ''}`;
      $$('.pf-shots fieldset', pv).forEach((fs) => {
        const t = found[+fs.dataset.i];
        fs.addEventListener('change', (e) => { const k = e.target.name; if (!k) return; const v = e.target.value.trim(); t[k] = ['qty', 'price', 'amount'].includes(k) ? +v.replace(/,/g, '') : k === 'symbol' ? alias(v) : v; t.flags = []; t.ref = refOf(t); if (k === 'kind' || k === 'symbol') return render(); const b = fs.querySelector('[data-fee]'); if (b) b.textContent = n2(fees(t)); fs.classList.remove('look'); fs.querySelector('.pf-warn')?.remove(); });
        fs.querySelector('[data-rm]')?.addEventListener('click', () => { found = found.filter((x) => x !== t); render(); });
      });
      pv.querySelector('[data-save]')?.addEventListener('click', async (e) => {
        const er = pv.querySelector('.pf-err'); er.textContent = ''; const list = fresh();
        const bad = list.find((t) => !live.has(t.symbol) || !t.date || t.date > C.isoToday() || !(t.qty > 0) || !(t.price > 0) || !(t.amount > 0) || fees(t) < 0);
        if (bad) { er.textContent = `Trade ${found.indexOf(bad) + 1} needs a look: ${!live.has(bad.symbol) ? 'the stock must be an NSE ticker, such as SCOM' : fees(bad) < 0 ? 'the charges come out below zero, so one of the numbers or the type is wrong' : 'the date, shares, price and amount must all be filled in'}.`; return; }
        e.target.disabled = true; e.target.textContent = 'Saving…';
        try {
          const n = await S.store.add([...list].reverse().map((t, i) => ({ broker: 'ziidi', date: t.date, kind: t.kind, symbol: t.symbol, name: t.symbol, qty: t.qty, price: t.price, amount: t.amount, fees: fees(t), ref: t.ref, note: '', source: 'statement', seq: i })));
          if (!S.profile.brokers?.includes('ziidi')) { S.profile.brokers = [...(S.profile.brokers || []), 'ziidi']; try { await S.store.saveProfile(S.profile); } catch {} }
          await reload(); importedModal(`${n} trade${n === 1 ? '' : 's'} saved`);
        } catch (x) { er.textContent = friendly(x); e.target.disabled = false; e.target.textContent = 'Try again'; }
      });
    };
    render(); window.MPShot.stop();
  }

  function linkModal(name) {
    const syms = [...liveSymbols()].sort();
    const m = modal(`<h3>Link “${esc(name)}” to a ticker</h3><p class="muted small">Pick the NSE ticker so this stock uses live prices.</p><form><label class="pf-f"><span>Ticker</span><input class="input" name="t" list="pfSyms2" autocomplete="off" required></label><datalist id="pfSyms2">${syms.map((s) => `<option value="${esc(s)}">`).join('')}</datalist><div class="pf-row end"><button class="pf-btn">Link</button></div></form>`);
    m.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault(); const t = e.target.t.value.trim().toUpperCase(); if (!t) return;
      const ids = S.txns.filter((x) => x.symbol === name).map((x) => x.id);
      const keys = new Set(S.txns.filter((x) => x.symbol === name).map((x) => C.cleanName(x.name)));
      S.profile.aliases = { ...(S.profile.aliases || {}) }; keys.forEach((k) => (S.profile.aliases[k] = t));
      try { await S.store.update(ids, { symbol: t }); await S.store.saveProfile(S.profile); await reload(); closeModal(); toast(`Linked to ${t}`); } catch (x) { toast(friendly(x)); }
    });
  }

  async function delTx(id) {
    const t = S.txns.find((x) => x.id === id); if (!t) return;
    confirmModal('Delete this transaction?', `${KIND_LABEL[t.kind]} on ${dShort(t.date)}${t.symbol ? ' · ' + t.symbol : ''} · KES ${n2(t.amount)}`, 'Delete', async () => { try { await S.store.remove([id]); await reload(); toast('Deleted'); } catch (e) { toast(friendly(e)); } });
  }
  async function reload() { const { txns } = await S.store.load(); S.txns = txns; X.usHist = null; draw(); }

  const exportCsv = () => download(`portfolio-transactions-${C.isoToday()}.csv`, C.exportCsv(filtered()), 'text/csv');
  function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
  function toast(msg) { const t = document.getElementById('toast'); if (!t) return; t.textContent = msg; t.classList.add('show'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 3400); }

  // ---------- dashboard ----------
  const filtered = () => (S.broker === 'all' ? S.txns : S.txns.filter((t) => t.broker === S.broker));
  function draw() {
    window.dispatchEvent(new Event('mp:pf-user')); // the watchlist shows the account's list
    if (!root) return;
    const body = $('#pfBody', root);
    const fh = $('#pfBrokerFilter', root);
    root.classList.toggle('signed-out', !S.user);
    const hello = $('#pfHello', root); if (hello) { if (S.user) { if (!hello.dataset.u || hello.dataset.u !== S.user.id) { hello.dataset.u = S.user.id; hello.textContent = greeting(firstName()); } } else { hello.textContent = ''; hello.dataset.u = ''; } }
    if (!S.user) { fh.innerHTML = ''; body.innerHTML = `<div class="pf-locked"><span class="brand-mark" aria-hidden="true"><i></i><i></i><i></i></span><h3>Sign in to see your portfolio</h3><p class="muted">Your holdings, profit and loss and transaction history are private to your account.</p><button class="pf-btn" data-act="signin">Sign in or create account</button></div>`; return; }
    const brokersUsed = [...new Set([...(S.profile.brokers || []), ...S.txns.map((t) => t.broker)])];
    if (S.broker !== 'all' && !brokersUsed.includes(S.broker)) S.broker = 'all';
    brokerPicker(fh, { value: S.broker, all: true, mine: true, onChange: (id) => { S.broker = id; draw(); } });

    const tx = filtered(); const Q = quotes();
    if (!S.txns.length) { body.innerHTML = setupCard(); return; }
    if (!tx.length) { body.innerHTML = `<div class="pf-locked"><h3>No transactions yet</h3><p class="muted">Upload a client statement or add your deposits and trades one by one.</p><div class="pf-row center"><button class="pf-btn" data-act="import">Upload statement</button><button class="pill-btn" data-act="add">Add manually</button></div></div>`; return; }
    loadExtras();
    const ent = entitled(tx); const txAll = [...tx, ...ent.txns]; // plus bonus shares and dividends from the corporate calendar
    const c = C.compute(txAll, Q, { feeFor: (b, v) => feeEst(b, v).total });
    const ser = C.series(txAll, Q, hist()); const nasi = X.nasi && ser.length ? C.inIndex(ser, 0, X.nasi) : null; ser.forEach((p, i) => { p.nasi = nasi ? nasi.vals[i] : null; });
    const asOf = S.data?.sections?.equities?.asOf;
    const alloc = allocation(c); const before = $$('.pf-big, .pf-mid', body).map(MPRoll.shown);

    body.innerHTML = `${setupCard()}
      <div class="pf-grid top">
        <div class="pf-card hero">
          <p class="kicker">Portfolio value</p>
          <div class="pf-big">${money(c.marketValue)}</div>
          <p class="pf-gain ${cls(c.unrealised)}">${c.holdings.length ? `${money(c.unrealised, { sign: true })} <span>(${pctTxt(c.openPct)})</span> <em class="muted">on shares held</em>` : '<em class="muted">No shares held</em>'}</p>
          <p class="muted small">Invested ${money(c.invested)}${c.exitFees > 0 ? ` · after ≈${money(c.exitFees, { cur: false })} selling fees ${money(c.marketValue - c.exitFees - c.invested, { sign: true, cur: false })}` : ''}</p>${asOf ? `<p class="muted tiny">Prices as of ${esc(asOf)}</p>` : ''}
        </div>
        <div class="pf-card today cashcard"><p class="kicker">Trading space</p><div class="pf-mid">${money(c.cash)}</div>
          <p class="muted small">${c.cashBy.length > 1 ? c.cashBy.map((x) => `${esc(C.brokerById(x.broker).name)} ${money(x.cash, { cur: false })}`).join(' · ') : 'Free cash at the broker'}</p>${tx.some((t) => C.DIRECT_CASH.has(t.broker)) ? '<p class="muted tiny">Ziidi pays to and from M-PESA, so it holds no cash here.</p>' : ''}</div>
        <div class="pf-card today"><p class="kicker">Today's gain</p><div class="pf-mid ${cls(c.today)}">${money(c.today, { sign: true })}</div><p class="${cls(c.today)} small">${c.holdings.length ? `(${pctTxt(c.todayPct)})` : 'No open positions'}</p></div>
      </div>

      <div class="pf-grid mid">
        <div class="pf-card chart"><div class="pf-card-h"><h4>Portfolio performance</h4><div class="pf-legend"><span class="l1">Account value</span><span class="l2">Invested in shares</span>${nasi ? '<span class="l3">Same money in the NASI</span>' : ''}</div></div>
          <div class="pf-chart">${chart(ser)}</div>
          <div class="seg pf-ranges">${['1M', '3M', '6M', '1Y', 'ALL'].map((r) => `<button data-act="range" data-v="${r}" class="${S.range === r ? 'on' : ''}">${r === 'ALL' ? 'All' : r}</button>`).join('')}</div>
        </div>
        <div class="pf-card alloc"><div class="pf-card-h"><h4>Asset allocation</h4><div class="seg small">${[['stock', 'Stocks'], ['sector', 'Sectors'], ['broker', 'Brokers']].map(([k, t]) => `<button data-act="alloc" data-v="${k}" class="${S.alloc === k ? 'on' : ''}">${t}</button>`).join('')}</div></div>${donut(alloc)}</div>
      </div>

      <div class="pf-card"><div class="pf-card-h"><h4>Performance by period</h4></div>${periodTable(ser)}</div>

      <div class="pf-card"><div class="pf-card-h"><h4>Against the market</h4></div>${versusTable(ser)}${saferTable(ser)}</div>

      <div class="pf-card"><div class="pf-card-h"><h4>Holdings</h4><span class="muted small">${c.holdings.length} open position${c.holdings.length === 1 ? '' : 's'}</span></div>${holdingsTable(c, ent.rows)}</div>

      <div class="pf-card"><div class="pf-card-h"><h4>Dividends and bonus shares</h4>${divSum(ent.rows)}</div>${dividendTable(ent.rows)}</div>

      <div class="pf-card"><div class="pf-card-h"><h4>Realised profit &amp; loss</h4><span class="small ${cls(c.realisedTotal)}">${money(c.realisedTotal, { sign: true })} from ${c.realised.length} sale${c.realised.length === 1 ? '' : 's'}</span></div>${realisedTable(c)}</div>

      <div class="pf-grid two">
        <div class="pf-card"><div class="pf-card-h"><h4>Cash &amp; costs</h4></div>${cashBlock(c)}</div>
        <div class="pf-card"><div class="pf-card-h"><h4>Where the gain came from</h4></div>${bridge(c)}</div>
      </div>

      <div class="pf-card"><div class="pf-card-h"><h4>Trading costs by broker</h4></div>${costsTable(tx)}</div>

      ${c.warnings.length ? `<div class="pf-card warnbox">${c.warnings.map((w) => `<p class="pf-warn">${esc(w)}</p>`).join('')}</div>` : ''}

      <div class="pf-card"><div class="pf-card-h"><h4>Transactions</h4><div class="pf-row"><select class="select" id="pfKind" aria-label="Filter by type"><option value="all">All types</option>${C.KINDS.map((k) => `<option value="${k}" ${S.txKind === k ? 'selected' : ''}>${KIND_LABEL[k]}</option>`).join('')}</select><button class="pill-btn" data-act="export">Export CSV</button></div></div>${txTable(tx)}</div>`;
    $$('.pf-big, .pf-mid', body).forEach((x, i) => { const t = x.textContent; x.textContent = before[i] || ''; MPRoll(x, t, { from: before[i] || '' }); });
    wireLogos(body);
    $('#pfKind', body)?.addEventListener('change', (e) => { S.txKind = e.target.value; draw(); });
    wireChart(body.querySelector('.pf-chart'), ser);
    body.querySelectorAll('.pf-card').forEach((x, i) => { x.style.setProperty('--i', i); });
  }

  function allocation(c) {
    const items = new Map();
    for (const hh of c.holdings) {
      const k = S.alloc === 'sector' ? (hh.sec || 'Other') : S.alloc === 'broker' ? null : hh.symbol;
      if (S.alloc === 'broker') { const tx = withExtras(filtered()); for (const b of hh.brokers) { const q = C.compute(tx.filter((t) => t.broker === b), quotes()).holdings.find((x) => x.symbol === hh.symbol); if (q) items.set(b, (items.get(b) || 0) + q.value); } }
      else items.set(k, (items.get(k) || 0) + hh.value);
    }
    if (S.alloc === 'broker') { for (const b of new Set(filtered().map((t) => t.broker))) { const cb = C.compute(filtered().filter((t) => t.broker === b)).cash; if (cb > 0.5) items.set(b, (items.get(b) || 0) + cb); } }
    else if (c.cash > 0.5) items.set('Cash', c.cash);
    const total = [...items.values()].reduce((a, b) => a + b, 0);
    return [...items.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ k, label: S.alloc === 'broker' ? C.brokerById(k).name : C.usTicker(k), v, p: total ? v / total * 100 : 0 }));
  }
  const PAL = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `var(--c${n})`); const REST = 'var(--c-rest)';
  function donut(items) {
    if (!items.length) return '<div class="empty">Nothing to show</div>';
    const R = 54, L = 2 * Math.PI * R; let off = 0;
    const N = PAL.length; const top = items.slice(0, N); if (items.length > N) top.push({ label: 'Other', v: items.slice(N).reduce((a, b) => a + b.v, 0), p: items.slice(N).reduce((a, b) => a + b.p, 0) });
    const colour = (it, i) => (it.label === 'Cash' || i >= N ? REST : PAL[i]);
    const arcs = top.map((it, i) => { const len = (it.p / 100) * L; const s = `<circle r="${R}" cx="70" cy="70" fill="none" stroke="${colour(it, i)}" stroke-width="22" stroke-dasharray="${Math.max(0, len - 1.5).toFixed(2)} ${L.toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" style="--d:${i * 80}ms"><title>${esc(it.label)} ${it.p.toFixed(1)}%</title></circle>`; off += len; return s; }).join('');
    return `<div class="pf-donut"><svg viewBox="0 0 140 140" role="img" aria-label="Allocation chart"><g transform="rotate(-90 70 70)">${arcs}</g></svg>
      <ul>${top.map((it, i) => `<li><i style="background:${colour(it, i)}"></i><span>${esc(it.label)}</span><b>${it.p.toFixed(1)}%</b></li>`).join('')}</ul></div>`;
  }

  function rangeSlice(ser) {
    if (S.range === 'ALL' || !ser.length) return ser;
    const days = { '1M': 31, '3M': 92, '6M': 183, '1Y': 366 }[S.range];
    const from = new Date(Date.parse(ser.at(-1).date) - days * 864e5).toISOString().slice(0, 10);
    const s = ser.filter((p) => p.date >= from); return s.length > 1 ? s : ser.slice(-2);
  }
  function chart(full) {
    const ser = rangeSlice(full);
    if (ser.length < 2) return '<div class="empty">Add more history to see the chart.</div>';
    const W = 760, H = 260, Lp = 56, Rp = 12, T = 14, B = 28;
    const vals = ser.flatMap((p) => (isNum(p.nasi) ? [p.value, p.invested, p.nasi] : [p.value, p.invested])); let lo = Math.min(...vals), hi = Math.max(...vals); const pad = (hi - lo) * 0.08 || Math.abs(hi) * 0.1 || 1; const floor0 = Math.min(...vals) >= 0; lo -= pad; hi += pad; if ((lo > 0 && lo < (hi - lo) * 0.25) || (lo < 0 && floor0)) lo = 0;
    const x = (i) => Lp + (i / (ser.length - 1)) * (W - Lp - Rp); const y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
    const line = (k) => ser.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p[k]).toFixed(1)}`).join('');
    const up = ser.at(-1).value >= ser[0].value; const col = up ? 'var(--up)' : 'var(--down)';
    const ticks = 4; let grid = '';
    for (let i = 0; i <= ticks; i++) { const v = lo + (i / ticks) * (hi - lo); grid += `<line x1="${Lp}" x2="${W - Rp}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text x="${Lp - 8}" y="${(y(v) + 4).toFixed(1)}" text-anchor="end">${S.hide ? '•••' : kfmt(v)}</text>`; }
    const nx = Math.min(6, ser.length - 1); let xt = '';
    for (let i = 0; i <= nx; i++) { const j = Math.round((i / nx) * (ser.length - 1)); const d = ser[j].date; xt += `<text x="${x(j).toFixed(1)}" y="${H - 8}" text-anchor="${i === 0 ? 'start' : i === nx ? 'end' : 'middle'}">${+d.slice(8, 10)} ${MONTHS[+d.slice(5, 7) - 1]}${S.range === 'ALL' || S.range === '1Y' ? " '" + d.slice(2, 4) : ''}</text>`; }
    return `<svg class="pf-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Portfolio value over time">
      <defs><linearGradient id="pfg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".16"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>
      <g class="grid">${grid}</g><g class="xt">${xt}</g>
      <path d="${line('value')}L${x(ser.length - 1)},${H - B}L${Lp},${H - B}Z" fill="url(#pfg)" class="area"/>
      <path d="${line('invested')}" class="contrib"/>${isNum(ser[0].nasi) ? `<path d="${line('nasi')}" class="nasi"/>` : ''}
      <path d="${line('value')}" class="val" stroke="${col}"/>
      <circle cx="${x(ser.length - 1)}" cy="${y(ser.at(-1).value)}" r="4" fill="${col}" class="end"/>
      <g class="hover" style="display:none"><line y1="${T}" y2="${H - B}"/><circle r="5"/></g>
    </svg><div class="pf-tip" hidden></div>`;
  }
  const kfmt = (v) => { const a = Math.abs(v); return a >= 1e6 ? (v / 1e6).toFixed(1) + 'M' : a >= 1e3 ? (v / 1e3).toFixed(a >= 1e4 ? 0 : 1) + 'k' : v.toFixed(0); };
  function wireChart(box, full) {
    const svg = box?.querySelector('svg'); if (!svg) return; if (window.MPMotion?.recent(2500)) window.MPMotion.draw(svg); const ser = rangeSlice(full); const tip = box.querySelector('.pf-tip'); const g = svg.querySelector('.hover');
    const W = 760, H = 260, Lp = 56, Rp = 12, T = 14, B = 28;
    const vals = ser.flatMap((p) => (isNum(p.nasi) ? [p.value, p.invested, p.nasi] : [p.value, p.invested])); let lo = Math.min(...vals), hi = Math.max(...vals); const pad = (hi - lo) * 0.08 || Math.abs(hi) * 0.1 || 1; const floor0 = Math.min(...vals) >= 0; lo -= pad; hi += pad; if ((lo > 0 && lo < (hi - lo) * 0.25) || (lo < 0 && floor0)) lo = 0;
    const move = (ev) => {
      const r = svg.getBoundingClientRect(); const px = ((ev.touches?.[0]?.clientX ?? ev.clientX) - r.left) / r.width * W;
      const i = Math.max(0, Math.min(ser.length - 1, Math.round((px - Lp) / (W - Lp - Rp) * (ser.length - 1)))); const p = ser[i];
      const cx = Lp + (i / (ser.length - 1)) * (W - Lp - Rp); const cy = T + (1 - (p.value - lo) / (hi - lo)) * (H - T - B);
      g.style.display = ''; g.querySelector('line').setAttribute('x1', cx); g.querySelector('line').setAttribute('x2', cx); g.querySelector('circle').setAttribute('cx', cx); g.querySelector('circle').setAttribute('cy', cy);
      const gain = p.value - p.contrib;
      tip.hidden = false; tip.innerHTML = `<span class="muted">${dShort(p.date)}</span><b>${money(p.value)}</b><span class="muted">Shares ${money(p.shares, { cur: false })} · cash ${money(p.cash, { cur: false })}</span><span class="${cls(gain)}">${money(gain, { sign: true })} profit to date</span>${isNum(p.nasi) ? `<span class="muted">In the NASI ${money(p.nasi)}</span>` : ''}`;
      const left = (cx / W) * r.width; tip.style.left = `${Math.min(Math.max(left, 70), r.width - 70)}px`; tip.style.top = `${(cy / H) * r.height}px`;
    };
    svg.addEventListener('mousemove', move); svg.addEventListener('touchmove', move, { passive: true });
    svg.addEventListener('mouseleave', () => { g.style.display = 'none'; tip.hidden = true; });
  }

  function periodTable(ser) {
    const rows = C.periods(ser); if (!rows.length) return '<div class="empty">No history yet.</div>';
    const L = { '1M': '1 month', '3M': '3 months', '6M': '6 months', YTD: 'This year', '1Y': '1 year', ALL: 'All time' };
    return `<div class="table-wrap"><table class="data pf-t pf-periods"><thead><tr><th class="l">Period</th><th class="hide-sm">Start value</th><th class="hide-sm">Money in</th><th class="hide-sm">Money out</th><th class="hide-sm">End value</th><th>Profit</th><th>Return</th></tr></thead><tbody>
      ${rows.map((r) => r.available ? `<tr><td class="l"><b>${L[r.label]}</b><small class="muted">from ${dShort(r.from)}</small></td><td class="hide-sm">${money(r.start, { cur: false })}</td><td class="hide-sm">${money(r.inflow, { cur: false })}</td><td class="hide-sm">${money(-r.outflow, { cur: false })}</td><td class="hide-sm">${money(r.end, { cur: false })}</td><td class="${cls(r.profit)}">${money(r.profit, { sign: true, cur: false })}</td><td><span class="pct-pill ${cls(r.pct)}">${pctTxt(r.pct)}</span></td></tr>`
        : `<tr><td class="l"><b>${L[r.label]}</b><small class="muted">account is younger</small></td><td class="hide-sm">—</td><td class="hide-sm">—</td><td class="hide-sm">—</td><td class="hide-sm">—</td><td>—</td><td>—</td></tr>`).join('')}
    </tbody></table></div>`;
  }
  /* Both columns are money-weighted (XIRR), so the size and the day of every deposit and withdrawal count, on both sides alike. */
  function versusTable(ser) {
    if (!X.nasi) return '<div class="empty">Loading the NASI…</div>';
    const rows = C.versus(ser, X.nasi).filter((r) => isNum(r.you) && isNum(r.index)); if (!rows.length) return '<div class="empty">Not enough history to compare yet.</div>';
    const L = { '1M': '1 month', '3M': '3 months', '6M': '6 months', YTD: 'This year', '1Y': '1 year', ALL: 'All time' }; const pp = (x) => `${x > 0.004 ? '+' : x < -0.004 ? '−' : ''}${Math.abs(x).toFixed(2)}`;
    return `<p class="muted small pf-lead">What the same deposits and withdrawals, on the same days, would have made in the NASI. Returns are money-weighted (XIRR). Yours include fees and dividends; the NASI counts prices only.</p><div class="table-wrap"><table class="data pf-t"><thead><tr><th class="l">Period</th><th>You</th><th>NASI</th><th title="Your return minus the NASI's, in percentage points">Ahead by</th><th class="hide-sm">Your profit</th><th class="hide-sm">Profit in the NASI</th></tr></thead><tbody>${rows.map((r) => `<tr><td class="l"><b>${L[r.label]}</b><small class="muted">${r.yearly ? 'per year, ' : ''}from ${dShort(r.from)}</small></td><td class="${cls(r.you)}">${pctTxt(r.you)}</td><td class="${cls(r.index)}">${pctTxt(r.index)}</td><td><b>${pp(r.you - r.index)}</b> <small class="muted hide-sm">points</small></td><td class="hide-sm ${cls(r.profit)}">${money(r.profit, { sign: true, cur: false })}</td><td class="hide-sm ${cls(r.indexProfit)}">${money(r.indexProfit, { sign: true, cur: false })}</td></tr>`).join('')}</tbody></table></div>`;
  }
  // the same money left in safer places over the same time: T-bills after tax, prices in the shops, dollars
  function saferTable(ser) {
    const by = [['91-day T-bill', X.bill], ['Prices (inflation)', X.cpi], ['US dollars', X.fx && new Map(X.fx)]].filter(([, m]) => m?.size).map(([n, m]) => [n, C.versus(ser, m)]); if (!by.length) return '';
    const rows = by[0][1].filter((r) => (r.label === '1Y' || r.label === 'ALL' || r.label === 'YTD') && isNum(r.you) && isNum(r.index)); if (!rows.length) return '';
    const L = { YTD: 'This year', '1Y': '1 year', ALL: 'All time' }; const at = (list, r) => list.find((x) => x.label === r.label)?.index; const last = rows.at(-1); const bill = by[0][0] === '91-day T-bill' ? last.index : null;
    const say = isNum(bill) ? `<p>${last.you - bill > 0.005 ? 'Your account has beaten' : last.you - bill < -0.005 ? 'Your account has trailed' : 'Your account has matched'} 91-day T-bills${Math.abs(last.you - bill) > 0.005 ? ` by ${Math.abs(last.you - bill).toFixed(2)} points${last.yearly ? ' a year' : ''}` : ''} since ${dShort(last.from)}.</p>` : '';
    return `<h4 class="pf-safer">Did you beat a T-bill?</h4>${say}<div class="table-wrap"><table class="data pf-t"><thead><tr><th class="l">Period</th><th>You</th>${by.map(([n]) => `<th>${n}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr><td class="l"><b>${L[r.label]}</b><small class="muted">${r.yearly ? 'per year, ' : ''}from ${dShort(r.from)}</small></td><td class="${cls(r.you)}">${pctTxt(r.you)}</td>${by.map(([, l]) => `<td>${isNum(at(l, r)) ? pctTxt(at(l, r)) : '—'}</td>`).join('')}</tr>`).join('')}</tbody></table></div><p class="muted small">The same deposits and withdrawals on the same days. T-bills: the average rate of each week's auction, less 15% tax, rolled over every 91 days. Prices: the yearly inflation rate of each month, spread over its days. Dollars: held as cash at the Central Bank's rate.</p>`;
  }
  const divPaid = (r) => r.k === 'dividend' && r.state !== 'due' && isNum(r.net);
  function divSum(rows) {
    const got = rows.filter(divPaid).reduce((a, r) => a + r.net, 0); const due = rows.filter((r) => r.k === 'dividend' && r.state === 'due' && isNum(r.net)).reduce((a, r) => a + r.net, 0);
    return got || due ? `<span class="muted small">${[got ? `${money(got)} paid` : '', due ? `${money(due)} on the way` : ''].filter(Boolean).join(', ')}</span>` : '';
  }
  function dividendTable(rows) {
    if (!X.actions && !rows.length) return '<div class="empty">Loading the corporate calendar…</div>';
    if (!rows.length) return '<div class="empty">None of your shares was held on a books closure day since November 2021.</div>';
    const st = { received: '<b>Received</b><small class="muted">as you recorded</small>', paid: 'Paid<small class="muted">worked out</small>', due: 'On the way' };
    return `<p class="muted small pf-lead">Worked out from the shares you held when the books closed, after 5% withholding tax. Record what you actually received and that figure is used instead.</p><div class="table-wrap"><table class="data pf-t"><thead><tr><th class="l">Stock</th><th class="hide-sm">Shares</th><th class="hide-sm">Per share</th><th class="hide-sm">Books closed</th><th data-tx-default="desc">Payment</th><th>You get</th><th class="l">Status</th><th class="nosort"></th></tr></thead><tbody>${rows.map((r) => {
      const div = r.k === 'dividend'; const when = r.date || r.pay || r.books || '';
      return `<tr><td class="l" data-sort="${esc(r.s)}"><div class="pf-stock">${stockBadge(r.s)}<span><b>${esc(r.s)}</b><small class="muted">${esc(div ? (r.type ? `${r.type} dividend` : 'Dividend') : `${r.k === 'bonus' ? 'Bonus issue' : 'Share split'} ${r.ratio.replace(':', ' for ')}`)}</small></span></div></td><td class="hide-sm">${isNum(r.qty) ? nq(r.qty) : '—'}</td><td class="hide-sm">${isNum(r.per) ? `${r.cur === 'KES' ? '' : `${r.cur} `}${n2(r.per, Math.abs(r.per * 100 - Math.round(r.per * 100)) > 1e-6 ? 3 : 2)}` : '—'}</td><td class="hide-sm" data-sort="${r.books || ''}">${r.books ? dShort(r.books) : '—'}</td><td data-sort="${when}">${r.pay ? dShort(r.pay) : '<span class="muted">Date not given</span>'}</td><td>${div ? (isNum(r.net) ? money(r.net, { cur: false }) : '—') : `${nq(r.add)} shares`}</td><td class="l">${st[r.state]}</td><td>${div && r.state === 'paid' ? `<button class="pf-link" data-act="recdiv" data-s="${esc(r.s)}" data-b="${esc(r.broker)}" data-d="${when}" data-n="${r.net}">Record</button>` : ''}</td></tr>`;
    }).join('')}</tbody></table></div>`;
  }
  function holdingsTable(c, ent = []) {
    const Q = quotes();
    if (!c.holdings.length) return `<div class="empty">No shares held right now${c.cash > 0.5 ? `. Cash at the broker: ${money(c.cash)}` : ''}.</div>`;
    const tot = c.marketValue + Math.max(0, c.cash);
    // total return of the shares held now: price gain plus the dividends since the first of them was bought
    const withDiv = (hh) => { const d = ent.filter((r) => r.s === hh.symbol && divPaid(r) && r.date >= hh.first).reduce((a, r) => a + r.net, 0); return d > 0 && hh.cost ? `<small class="muted pf-tr">with dividends ${pctTxt((hh.upl + d) / hh.cost * 100)}</small>` : ''; };
    return `<div class="table-wrap"><table class="data pf-t"><thead><tr><th class="l">Stock</th><th>Shares</th><th class="hide-sm">Avg cost</th><th class="hide-sm" title="Price you need to sell at to get back everything you paid, after selling fees">Break-even</th><th>Price</th><th>Invested</th><th>Current value</th><th>Gain</th><th class="hide-sm">Today</th><th class="hide-sm">Weight</th></tr></thead><tbody>
      ${c.holdings.map((hh) => `<tr><td class="l"><div class="pf-stock">${stockBadge(hh.symbol)}<span><b>${esc(C.usTicker(hh.symbol))}</b><small class="muted">${esc(Q.get(hh.symbol)?.n && C.isUS(hh.symbol) ? Q.get(hh.symbol).n : hh.name)}${hh.brokers.length ? ' · ' + hh.brokers.map((b) => esc(C.brokerById(b).name)).join(', ') : ''}</small>${hh.priceSrc !== 'live' ? `<small class="warn-t">${/\s/.test(hh.symbol) ? `<button class="pf-link" data-act="link" data-name="${esc(hh.symbol)}">Link ticker</button>` : ''} Price: ${esc(hh.priceSrc)}</small>` : ''}</span></div></td>
        <td>${nq(hh.qty)}</td><td class="hide-sm">${S.hide ? '•••' : n2(hh.avg)}</td><td class="hide-sm">${S.hide ? '•••' : isNum(hh.breakEven) ? `${n2(hh.breakEven)}<br><small class="${hh.toBreakEven > 0 ? 'down' : 'up'}">${hh.toBreakEven > 0 ? `needs +${hh.toBreakEven.toFixed(2)}%` : 'in profit'}</small>` : '—'}</td><td>${n2(hh.price)}${Q.get(hh.symbol)?.usd ? `<br><small class="muted">USD ${n2(Q.get(hh.symbol).usd)}</small>` : ''}</td><td>${money(hh.cost, { cur: false })}</td><td>${money(hh.value, { cur: false })}</td>
        <td><span class="${cls(hh.upl)}">${money(hh.upl, { sign: true, cur: false })}</span><br><span class="pct-pill ${cls(hh.uplPct)}">${pctTxt(hh.uplPct)}</span>${withDiv(hh)}</td>
        <td class="hide-sm ${cls(hh.day)}">${isNum(hh.dayPct) ? pctTxt(hh.dayPct) : '—'}</td><td class="hide-sm">${tot ? (hh.value / tot * 100).toFixed(1) + '%' : '—'}</td></tr>`).join('')}
      </tbody><tfoot><tr><td class="l"><b>Total</b></td><td></td><td class="hide-sm"></td><td class="hide-sm"></td><td></td><td><b>${money(c.invested, { cur: false })}</b></td><td><b>${money(c.marketValue, { cur: false })}</b></td><td><b class="${cls(c.unrealised)}">${money(c.unrealised, { sign: true, cur: false })}</b><br><span class="pct-pill ${cls(c.openPct)}">${pctTxt(c.openPct)}</span></td><td class="hide-sm ${cls(c.today)}">${money(c.today, { sign: true, cur: false })}</td><td class="hide-sm"></td></tr></tfoot></table></div>`;
  }
  function realisedTable(c) {
    if (!c.realised.length) return '<div class="empty">No sales yet.</div>';
    const by = new Map();
    for (const r of c.realised) { const g = by.get(r.symbol) || { symbol: r.symbol, name: r.name, qty: 0, proceeds: 0, cost: 0, pl: 0, fees: 0, rows: [] }; g.qty += r.qty; g.proceeds += r.proceeds; g.cost += r.cost; g.pl += r.pl; g.fees += r.fees; g.rows.push(r); by.set(r.symbol, g); }
    const groups = [...by.values()].sort((a, b) => b.pl - a.pl);
    return `<div class="table-wrap"><table class="data pf-t pf-real"><thead><tr><th class="l">Stock</th><th>Shares sold</th><th class="hide-sm">Sell fees</th><th>Net proceeds</th><th>Cost</th><th>Profit / loss</th></tr></thead><tbody>
      ${groups.map((g) => `<tr class="grp" data-sym="${esc(g.symbol)}"><td class="l"><button class="pf-exp" data-act="rl" aria-label="Show each sale">▸</button><div class="pf-stock">${stockBadge(g.symbol)}<span><b>${esc(g.symbol)}</b><small class="muted">${g.rows.length} sale${g.rows.length > 1 ? 's' : ''}</small></span></div></td><td>${nq(g.qty)}</td><td class="hide-sm">${money(g.fees, { cur: false })}</td><td>${money(g.proceeds, { cur: false })}</td><td>${money(g.cost, { cur: false })}</td><td><span class="${cls(g.pl)}">${money(g.pl, { sign: true, cur: false })}</span><br><span class="pct-pill ${cls(g.pl)}">${pctTxt(g.cost ? g.pl / g.cost * 100 : null)}</span></td></tr>
        ${g.rows.map((r) => `<tr class="sub" data-parent="${esc(g.symbol)}" hidden><td class="l"><span class="muted small">${dShort(r.date)} · ${esc(C.brokerById(r.broker).name)}${isNum(r.held) ? ` · held ${r.held} d` : ''}</span></td><td>${nq(r.qty)} @ ${n2(r.price)}</td><td class="hide-sm">${money(r.fees, { cur: false })}</td><td>${money(r.proceeds, { cur: false })}</td><td>${money(r.cost, { cur: false })}</td><td class="${cls(r.pl)}">${money(r.pl, { sign: true, cur: false })} <small>(${pctTxt(r.plPct)})</small></td></tr>`).join('')}`).join('')}
      </tbody><tfoot><tr><td class="l"><b>Total</b></td><td></td><td class="hide-sm"><b>${money(c.realised.reduce((a, r) => a + r.fees, 0), { cur: false })}</b></td><td><b>${money(c.realised.reduce((a, r) => a + r.proceeds, 0), { cur: false })}</b></td><td><b>${money(c.realised.reduce((a, r) => a + r.cost, 0), { cur: false })}</b></td><td><b class="${cls(c.realisedTotal)}">${money(c.realisedTotal, { sign: true, cur: false })}</b></td></tr></tfoot></table></div>`;
  }
  function cashBlock(c) {
    const row = (l, v, k = '', note = '') => `<div class="pf-line"><span>${l}${note ? `<small class="muted">${note}</small>` : ''}</span><b class="${k}">${v}</b></div>`;
    const turn = c.bought + c.sold;
    return `<div class="pf-lines">
      ${row('Deposits', money(c.deposits))}${row('Withdrawals', money(-(c.withdrawals - c.divOut)))}
      ${row('Bought (gross)', money(c.bought), '', 'shares × price')}${row('Sold (gross)', money(c.sold))}
      ${row('Trading fees', money(-c.fees.trading), 'down', turn ? `${(c.fees.trading / turn * 100).toFixed(2)}% of KES ${n2(turn)} traded` : '')}
      ${row('Other charges', money(-c.fees.other), 'down', 'account maintenance, withdrawal charges')}
      ${c.dividends ? row('Dividends', money(c.dividends), 'up', c.divOut > 0.004 ? 'paid to your bank or M-PESA, not to the broker' : '') : ''}${c.income ? row('Other income', money(c.income), 'up', 'e.g. referral credits') : ''}
      ${row('<b>Cash at broker</b>', `<b>${money(c.cash)}</b>`)}</div>`;
  }
  function bridge(c) {
    const items = [['Share price moves', c.priceGain], ['Trading fees', -c.fees.trading], ['Dividends', c.dividends], ['Other income', c.income], ['Other charges', -c.fees.other]].filter(([, v]) => Math.abs(v) > 0.004);
    const max = Math.max(1, ...items.map(([, v]) => Math.abs(v)));
    return `<div class="pf-bridge">${items.map(([l, v]) => `<div class="pf-br"><span>${l}</span><div class="trk"><i class="${v >= 0 ? 'pos' : 'neg'}" style="--w:${(Math.abs(v) / max * 100).toFixed(1)}%"></i></div><b class="${cls(v)}">${money(v, { sign: true, cur: false })}</b></div>`).join('')}
      <div class="pf-br total"><span>All-time gain</span><div></div><b class="${cls(c.gain)}">${money(c.gain, { sign: true })}</b></div></div>`;
  }
  function costsTable(tx) {
    const by = new Map();
    for (const t of tx) { if (t.kind !== 'buy' && t.kind !== 'sell') continue; const g = by.get(t.broker) || { n: 0, val: 0, fees: 0, small: 0, smallFees: 0, smallVal: 0 }; const v = +t.qty * +t.price; g.n++; g.val += v; g.fees += +t.fees || 0; if (v < 1000) { g.small++; g.smallFees += +t.fees || 0; g.smallVal += v; } by.set(t.broker, g); }
    const ids = [...new Set([...by.keys(), ...(S.profile.brokers || [])])];
    if (!ids.length) return '<div class="empty">No trades yet.</div>';
    const F = fits();
    const rows = ids.map((id) => {
      const g = by.get(id) || { n: 0, val: 0, fees: 0, small: 0 }; const e = feeEst(id, 10000); const e1 = feeEst(id, 1000);
      const fit = F[id]; const rate = e.basis === 'fitted' && fit?.ok ? `${fit.pct.toFixed(2)}% + KES ${n2(fit.fixed)}` : isNum(C.feeSchedule(id, customFees()).allIn) ? `${e.pct.toFixed(2)}% flat` : `${(e.brokerage / 100).toFixed(2)}% + levies`;
      const smallTxt = g.small ? `<small class="warn-t">${g.small} trade${g.small > 1 ? 's' : ''} under KES 1,000 paid ${(g.smallFees / g.smallVal * 100).toFixed(1)}% on average</small>` : '';
      return `<tr><td class="l"><span class="pf-bname">${logo(id, 18)}${esc(C.brokerById(id).name)}</span>${smallTxt}</td><td class="hide-sm">${g.n}</td><td class="hide-sm">${money(g.val, { cur: false })}</td><td>${money(g.fees, { cur: false })}</td><td>${g.val ? (g.fees / g.val * 100).toFixed(2) + '%' : '—'}</td>
        <td class="l"><b>${rate}</b> <button class="pf-link" data-act="feerate" data-id="${esc(id)}" aria-label="Edit ${esc(C.brokerById(id).name)} rate">Edit</button><small class="muted" title="${esc(e.src || '')}">${BASIS[e.basis] || ''} · KES 1,000 trade ≈ ${n2(e1.total)} · round trip on 10,000 ≈ ${n2(2 * e.total)}</small></td></tr>`;
    }).join('');
    return `<div class="table-wrap"><table class="data pf-t"><thead><tr><th class="l">Broker</th><th class="hide-sm">Trades</th><th class="hide-sm">Traded</th><th>Fees paid</th><th>Effective rate</th><th class="l">Rate used for estimates</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }
  function feeRateModal(id) {
    const cur = customFees()[id] || {}; const sch = C.FEE_SCHEDULES[id]; const fit = fits()[id];
    const m = modal(`<h3>${esc(C.brokerById(id).name)} charges</h3>
      <p class="muted small">${esc((fit && fit.ok ? fit.src + ' ' : '') + (sch ? sch.src : 'This broker publishes no retail rate, so the regulatory maximum is used.'))}</p>
      <form class="pf-form" novalidate><div class="pf-grid2">
        <label class="pf-f"><span>Brokerage commission (%), levies are added on top</span><input class="input" name="b" type="number" min="0" max="5" step="0.01" value="${isNum(cur.brokerage) ? cur.brokerage : ''}" placeholder="e.g. 1.20"></label>
        <label class="pf-f"><span>…or one flat all-in rate (%)</span><input class="input" name="a" type="number" min="0" max="5" step="0.01" value="${isNum(cur.allIn) ? cur.allIn : ''}" placeholder="e.g. 1.00"></label>
      </div><p class="muted tiny">Every NSE trade also pays levies of ${C.levies(C.isoToday()).total.toFixed(2)}% (NSE 0.12, CMA 0.12, CDSC ${C.levies(C.isoToday()).parts['CDSC levy'].toFixed(2)}, investor funds 0.02; CDSC rises to 0.12% on 1 Jan 2027) and KES 2 stamp duty per KES 10,000. Leave both empty to go back to the default. This only changes estimates (new manual trades, selling costs); fees you already recorded stay as they are.</p>
      <div class="pf-row end"><button class="pf-btn" type="submit">Save</button></div></form>`);
    m.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault(); const f = e.target; const b = f.b.value === '' ? null : +f.b.value, a = f.a.value === '' ? null : +f.a.value;
      const all = { ...customFees() }; if (isNum(a)) all[id] = { allIn: a }; else if (isNum(b)) all[id] = { brokerage: b }; else delete all[id];
      S.profile.aliases = { ...(S.profile.aliases || {}), __fees: all };
      try { await S.store.saveProfile(S.profile); } catch (x) { toast(friendly(x)); } closeModal(); draw();
    });
  }
  function txTable(tx) {
    const list = C.sortTx(tx).reverse().filter((t) => S.txKind === 'all' || t.kind === S.txKind);
    if (!list.length) return '<div class="empty">No transactions of this type.</div>';
    return `<div class="table-wrap tall"><table class="data pf-t"><thead><tr><th class="l">Date</th><th class="l">Type</th><th class="l">Stock / detail</th><th class="hide-sm">Shares</th><th class="hide-sm">Price</th><th class="hide-sm">Fees</th><th>Amount</th><th class="l hide-sm">Broker</th><th></th></tr></thead><tbody>
      ${list.map((t) => { const sg = C.cashEffect(t); return `<tr><td class="l">${dShort(t.date)}</td><td class="l"><span class="pf-kind k-${t.kind}">${KIND_LABEL[t.kind]}</span></td><td class="l">${t.symbol ? `<b>${esc(C.usTicker(t.symbol))}</b> ` : ''}<span class="muted small">${esc(t.note || (t.symbol && t.name !== t.symbol ? t.name : ''))}</span></td><td class="hide-sm">${t.qty ? nq(t.qty) : ''}</td><td class="hide-sm">${t.price ? n2(t.price) : ''}</td><td class="hide-sm">${t.fees ? n2(t.fees) : ''}</td><td class="${sg >= 0 ? 'up' : 'down'}">${money(sg, { sign: true, cur: false })}</td><td class="l hide-sm"><span class="pf-bname">${logo(t.broker, 18)}${esc(C.brokerById(t.broker).name)}</span></td><td class="pf-acts"><button class="pf-edit" data-act="edit" data-id="${esc(t.id)}" aria-label="Edit transaction" title="Edit"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4"/></svg></button><button class="pf-del" data-act="del" data-id="${esc(t.id)}" aria-label="Delete transaction" title="Delete">×</button></td></tr>`; }).join('')}
      </tbody></table></div>`;
  }

  // ---------- entry points ----------
  document.addEventListener('click', (e) => { const a = e.target.closest('a[href="#portfolio"],[data-open-portfolio]'); if (a) { e.preventDefault(); openPortfolio(); } });
  window.addEventListener('popstate', (e) => { if (e.state?.mpov) return; if (location.hash === '#portfolio') openPortfolio(); else if (S.open) closePortfolio(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && S.open && !modalEl && !document.querySelector('.pf-dd.open')) closePortfolio(); });
  // Used by alerts.js, which shows its settings inside this signed-in view
  window.MPPortfolio = { state: S, modal, closeModal, toast, ensureStore, open: openPortfolio };
  let badLink = C.linkProblem(location.hash, location.search); if (badLink) history.replaceState(null, '', `${location.pathname}#portfolio`); // the reason is shown on the sign-in screen
  const fromEmail = /[?&]pf=1/.test(location.search) || /access_token=|type=recovery|error_description=/.test(location.hash);
  if (location.hash === '#portfolio' || fromEmail) openPortfolio();
})();
