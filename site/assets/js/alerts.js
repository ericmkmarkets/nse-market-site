/* Market Pulse: phone and email alerts. Choices are saved to the signed-in account
   (notification_settings), this phone or browser is registered for push (push_subscriptions),
   and the "alerts" server function checks the market every five minutes and sends them.
   Alerts keep arriving after the portfolio signs itself out. */
(() => {
  'use strict';
  const P = () => window.MPPortfolio;
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const DEF = { auction: true, cbr: true, tbill: false, news: true, quiet: true, targets: {}, price: { on: true, at: 8, rise: false, all: false }, oil: { on: true, at: 3, fall: false } };
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  let installEvt = null;

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch((e) => console.warn('service worker', e));
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; document.querySelectorAll('[data-al-install]').forEach((b) => (b.hidden = false)); });
  window.addEventListener('appinstalled', () => { installEvt = null; document.querySelectorAll('[data-al-install]').forEach((b) => (b.hidden = true)); });

  // ---------- opening: the alerts live in the account, so sign in first ----------
  let wanted = false;
  function open() {
    if (!P()) return;
    if (P().state.user) { P().open(); show(); return; }
    wanted = true; P().open();
  }
  window.addEventListener('mp:pf-ready', (e) => { if (wanted) { wanted = false; e.preventDefault(); show(); } });
  document.addEventListener('click', (e) => { if (e.target.closest('[data-open-alerts]')) { e.preventDefault(); open(); } });

  // ---------- this device ----------
  const b64 = (s) => Uint8Array.from(atob((s + '='.repeat((4 - (s.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  function deviceName() {
    const u = navigator.userAgent;
    const os = /Android/.test(u) ? 'Android phone' : ios ? 'iPhone or iPad' : /Windows/.test(u) ? 'Windows PC' : /Mac/.test(u) ? 'Mac' : 'Device';
    const br = /Edg\//.test(u) ? 'Edge' : /SamsungBrowser/.test(u) ? 'Samsung Internet' : /Firefox/.test(u) ? 'Firefox' : /Chrome\//.test(u) ? 'Chrome' : /Safari/.test(u) ? 'Safari' : 'browser';
    return `${os}, ${br}`;
  }
  const currentSub = async () => (supported ? (await navigator.serviceWorker.getRegistration())?.pushManager.getSubscription() ?? null : null);
  async function server(action) {
    const sb = P().state.store.sb;
    const { data, error } = await sb.functions.invoke('alerts', { body: { action } });
    if (error) throw new Error('The alerts server did not answer. Try again in a minute.');
    if (data?.error) throw new Error(data.error);
    return data;
  }
  async function registerDevice() {
    if (ios && !standalone) throw new Error('On an iPhone or iPad, first add this site to the Home Screen (Share, then Add to Home Screen), open it from there and turn this on.');
    if (!supported) throw new Error('This browser cannot receive phone alerts. Use Chrome, Edge, Firefox or Samsung Internet.');
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') throw new Error('Notifications are blocked for this site. Allow them in the browser\u2019s site settings, then try again.');
    const { publicKey } = await server('config');
    const reg = await navigator.serviceWorker.ready;
    const key = b64(publicKey); let sub = await reg.pushManager.getSubscription();
    if (sub) { const k = new Uint8Array(sub.options.applicationServerKey || []); if (k.length !== key.length || k.some((v, i) => v !== key[i])) { await sub.unsubscribe(); sub = null; } }
    sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
    const j = sub.toJSON();
    const { error } = await P().state.store.sb.rpc('save_push_subscription', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_device: deviceName() });
    if (error) throw error;
  }

  // ---------- data ----------
  async function load() {
    const { state } = P(); const sb = state.store.sb; const uid = state.user.id;
    const [s, d, l, hit, sub] = await Promise.all([
      sb.from('notification_settings').select('alert_push, alert_email, alerts, watch').eq('user_id', uid).maybeSingle(),
      sb.from('push_subscriptions').select('id, endpoint, device, created_at').order('created_at'),
      sb.from('alert_log').select('title, body, url, sent_at, push_result, email_result').order('sent_at', { ascending: false }).limit(15),
      sb.from('alert_log').select('key, sent_at').eq('kind', 'target'),
      currentSub().catch(() => null),
    ]);
    if (s.error) throw s.error;
    const a = s.data?.alerts || {};
    return { push: !!s.data?.alert_push, email: !!s.data?.alert_email, watch: s.data?.watch || [], a: { ...DEF, ...a, price: { ...DEF.price, ...a.price }, oil: { ...DEF.oil, ...a.oil } }, devices: d.data || [], log: l.data || [], hit: new Map((hit.data || []).map((x) => [x.key, x.sent_at])), here: sub?.endpoint || '' };
  }
  async function save(v) {
    const { state } = P();
    const { error } = await state.store.sb.from('notification_settings').upsert({ user_id: state.user.id, alert_push: v.push, alert_email: v.email, alerts: v.a, watch: v.watch }, { onConflict: 'user_id' });
    if (error) throw error;
    window.dispatchEvent(new CustomEvent('mp:alerts-saved', { detail: v.push || v.email }));
  }

  // ---------- the settings window ----------
  const when = (iso) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Africa/Nairobi', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const row = (id, title, sub, on, extra = '') => `<div class="al-row"><label class="al-main"><input type="checkbox" class="al-sw" role="switch" data-k="${id}" ${on ? 'checked' : ''}><span><b>${title}</b><small>${sub}</small></span></label>${extra}</div>`;
  const opts = (list, v) => list.map((x) => `<option value="${x}" ${+v === x ? 'selected' : ''}>${x}%</option>`).join('');

  async function show() {
    const pf = P(); const { state } = pf;
    if (state.store?.kind !== 'cloud') {
      pf.modal('<h3>Alerts need an account</h3><p class="muted">Alerts are sent from the server while this page is closed, so they need somewhere to save your choices. Sign out of device-only mode, create a free account, then turn them on here.</p>');
      return;
    }
    let v;
    try { v = await load(); } catch (e) { console.error(e); pf.toast('Could not load your alert settings. Try again.'); return; }
    const symbols = [...new Set([...(state.data?.sections?.equities?.rows || []).map((r) => r.s), ...v.watch])].sort();
    const held = window.PFCore ? window.PFCore.compute(state.txns).holdings.filter((h) => h.qty > 0).map((h) => h.symbol).filter((s) => symbols.includes(s)) : [];
    const listed = (window.MPWatch?.symbols() || []).filter((s) => symbols.includes(s));
    const name = (s) => window.MPLogos?.name?.(s) || '';

    const m = pf.modal(`
      <h3>Alerts</h3>
      <p class="muted small">Checked every five minutes. They keep coming after you sign out or close this page.</p>
      <h4 class="al-h">Send them to</h4>
      ${row('push', 'Phone', '<span data-al-dev></span>', v.push)}
      ${row('email', 'Email', esc(state.user.email || ''), v.email)}
      <button type="button" class="pill-btn" data-al-install ${installEvt ? '' : 'hidden'}>Install as an app</button>
      <h4 class="al-h">Stocks to follow</h4>
      <div class="al-chips" data-al-chips></div>
      <div class="al-add"><input class="input" list="alSyms" data-al-in placeholder="Ticker or company, e.g. SCOM" autocomplete="off" aria-label="Add a stock to follow"><datalist id="alSyms">${symbols.map((s) => `<option value="${esc(s)}">${esc(name(s))}</option>`).join('')}</datalist><button type="button" class="pill-btn" data-al-add>Add</button>${held.length ? '<button type="button" class="pill-btn" data-al-held>Add the stocks I hold</button>' : ''}${listed.length ? '<button type="button" class="pill-btn" data-al-listed>Add my watchlist</button>' : ''}</div>
      <h4 class="al-h">Target prices</h4>
      <p class="muted small">One alert when a stock reaches your price, whether it rises or falls to it.</p>
      <ul class="al-targets" data-al-targets></ul>
      <div class="al-add"><input class="input" list="alSyms" data-al-ts placeholder="Stock" autocomplete="off" aria-label="Stock for the target price"><input class="input" data-al-tp type="number" min="0" step="any" inputmode="decimal" placeholder="Price in KES" aria-label="Target price in KES"><button type="button" class="pill-btn" data-al-tadd>Add target</button></div>
      <h4 class="al-h">Tell me about</h4>
      ${row('price', 'Price falls near the 10% limit', 'Once at your level, and again at the limit', v.a.price.on, `<label class="al-opt">Falls of <select class="select" data-k="price.at">${opts([5, 6, 7, 8, 9], v.a.price.at)}</select> or more</label><label class="al-opt"><input type="checkbox" data-k="price.rise" ${v.a.price.rise ? 'checked' : ''}> Rises too</label><label class="al-opt"><input type="checkbox" data-k="price.all" ${v.a.price.all ? 'checked' : ''}> Every NSE stock, not only the ones I follow</label>`)}
      ${row('news', 'News on the stocks I follow', 'Headlines naming the company, checked about every half hour', v.a.news)}
      ${row('auction', 'CBK bond auctions', 'New primary, tap, switch and buyback offers, and their results', v.a.auction)}
      ${row('cbr', 'Central Bank Rate', 'When CBK publishes a decision, including a hold', v.a.cbr)}
      ${row('tbill', 'Weekly T-bill rates', '91, 182 and 364 days', v.a.tbill)}
      ${row('oil', 'Oil price rises', 'Brent crude, move on the day', v.a.oil.on, `<label class="al-opt">Rises of <select class="select" data-k="oil.at">${opts([2, 3, 4, 5, 7, 10], v.a.oil.at)}</select> or more</label><label class="al-opt"><input type="checkbox" data-k="oil.fall" ${v.a.oil.fall ? 'checked' : ''}> Falls too</label>`)}
      ${row('quiet', 'Quiet at night', 'Hold alerts from 22:00 to 06:00 Nairobi time', v.a.quiet)}
      <p class="pf-err" role="alert"></p>
      <div class="pf-row end"><button type="button" class="pill-btn" data-al-test>Save and send a test</button><button type="button" class="pf-btn" data-al-save>Save</button></div>
      <details class="al-log"><summary>Alerts sent to you (${v.log.length})</summary>${v.log.length ? `<ul>${v.log.map((x) => `<li><a href="${esc(/^https:\/\//.test(x.url || '') ? x.url : './')}" rel="noopener">${esc(x.title)}</a><small>${when(x.sent_at)}${x.body ? `. ${esc(x.body)}` : ''}</small></li>`).join('')}</ul>` : '<p class="muted small">None yet.</p>'}</details>
      <details class="al-log"><summary>Phones and browsers (<span data-al-n></span>)</summary><ul data-al-list></ul></details>`, { wide: true, cls: 'al' });

    const $ = (s) => m.querySelector(s); const err = $('.pf-err');
    const say = (t, ok) => { err.className = `pf-err${ok ? ' ok' : ''}`; err.textContent = t; if (t) err.scrollIntoView({ block: 'nearest' }); };
    const oops = (e) => { console.error(e); say(e?.message || 'Something went wrong. Try again.'); };
    const watch = new Set(v.watch);

    const drawChips = () => { $('[data-al-chips]').innerHTML = watch.size ? [...watch].sort().map((s) => `<button type="button" class="pill-btn on" data-rm="${esc(s)}" aria-label="Stop following ${esc(s)}" title="${esc(name(s))}">${esc(s)} <span aria-hidden="true">×</span></button>`).join('') : '<p class="muted small">None yet. Price and news alerts need at least one.</p>'; };
    const drawDevices = () => {
      const on = v.devices.some((d) => d.endpoint === v.here);
      $('[data-al-dev]').textContent = on ? `On for this device${v.devices.length > 1 ? ` and ${v.devices.length - 1} more` : ''}` : v.devices.length ? `On for ${v.devices.length} other device${v.devices.length > 1 ? 's' : ''}. Switch off and on to add this one.` : ios && !standalone ? 'Add this site to your Home Screen first, then open it from there' : 'This device will ask for permission';
      $('[data-al-n]').textContent = v.devices.length;
      $('[data-al-list]').innerHTML = v.devices.map((d) => `<li>${esc(d.device || 'Device')}${d.endpoint === v.here ? ' (this one)' : ''} <small>added ${when(d.created_at)}</small> <button type="button" class="pf-link" data-dev="${esc(d.id)}">Remove</button></li>`).join('') || '<li>None yet.</li>';
    };
    drawChips(); drawDevices();

    const find = (q) => symbols.find((x) => x === q.toUpperCase()) || symbols.find((x) => name(x).toLowerCase().includes(q.toLowerCase()));
    const add = () => {
      const i = $('[data-al-in]'); const q = i.value.trim(); if (!q) return;
      const s = find(q);
      if (!s) { say(`No NSE stock matches \u201c${q}\u201d.`); return; }
      watch.add(s); i.value = ''; say(''); drawChips();
    };
    $('[data-al-add]').addEventListener('click', add);
    $('[data-al-in]').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
    $('[data-al-held]')?.addEventListener('click', () => { held.forEach((s) => watch.add(s)); drawChips(); });
    $('[data-al-listed]')?.addEventListener('click', () => { listed.forEach((s) => watch.add(s)); drawChips(); });
    $('[data-al-chips]').addEventListener('click', (e) => { const b = e.target.closest('[data-rm]'); if (b) { watch.delete(b.dataset.rm); drawChips(); } });
    $('[data-al-install]').addEventListener('click', async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice; installEvt = null; $('[data-al-install]').hidden = true; });
    $('[data-al-list]').addEventListener('click', async (e) => {
      const id = e.target.closest('[data-dev]')?.dataset.dev; if (!id) return;
      const d = v.devices.find((x) => x.id === id);
      try {
        const { error } = await state.store.sb.from('push_subscriptions').delete().eq('id', id); if (error) throw error;
        if (d.endpoint === v.here) { await (await currentSub())?.unsubscribe(); v.here = ''; }
        v.devices = v.devices.filter((x) => x.id !== id); drawDevices();
      } catch (x) { oops(x); }
    });
    const targets = structuredClone(v.a.targets || {});
    const last = (s) => (state.data?.sections?.equities?.rows || []).find((r) => r.s === s)?.p;
    const kes = (x) => x.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const drawTargets = () => {
      const all = Object.entries(targets).flatMap(([s, t]) => ['up', 'down'].filter((d) => t[d]).map((d) => ({ s, d, ...t[d] }))).sort((a, b) => a.s.localeCompare(b.s));
      $('[data-al-targets]').innerHTML = all.map((t) => { const done = v.hit.get(`target:${t.s}:${t.d}:${t.at}:${t.set}`); const p = last(t.s); return `<li><span><b>${esc(t.s)}</b> ${t.d === 'up' ? 'rises to' : 'falls to'} KES ${kes(t.at)}<small>${done ? `Reached, alert sent ${when(done)}` : p ? `Now KES ${kes(p)}` : ''}</small></span><button type="button" class="pf-link" data-tr="${esc(t.s)}|${t.d}" aria-label="Remove the ${esc(t.s)} target">Remove</button></li>`; }).join('');
    };
    drawTargets();
    const addTarget = () => {
      const si = $('[data-al-ts]'); const pi = $('[data-al-tp]'); const s = si.value.trim() && find(si.value.trim()); const at = +pi.value;
      if (!s) return say('Choose an NSE stock for the target price.');
      if (!(at > 0)) return say('Enter the target price in KES.');
      const now = last(s);
      if (!now) return say(`There is no price for ${s} right now. Try again in a few minutes.`);
      if (at === now) return say(`${s} is already at KES ${kes(now)}.`);
      if (Object.keys(targets).length >= 40 && !targets[s]) return say('That is the most targets one account can hold. Remove one first.');
      targets[s] = { ...targets[s], [at > now ? 'up' : 'down']: { at, set: new Date().toISOString().slice(0, 19) } };
      si.value = pi.value = ''; say(''); drawTargets();
    };
    $('[data-al-tadd]').addEventListener('click', addTarget);
    [$('[data-al-ts]'), $('[data-al-tp]')].forEach((i) => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addTarget(); } }));
    $('[data-al-targets]').addEventListener('click', (e) => { const b = e.target.closest('[data-tr]'); if (!b) return; const [s, d] = b.dataset.tr.split('|'); delete targets[s][d]; if (!Object.keys(targets[s]).length) delete targets[s]; drawTargets(); });
    // Ask for permission straight from the tap: browsers refuse the question otherwise
    const push = $('[data-k="push"]');
    push.addEventListener('change', async () => {
      if (!push.checked) return;
      push.disabled = true; say('');
      try { await registerDevice(); const n = await load(); v.devices = n.devices; v.here = n.here; drawDevices(); say('This device is ready. Save to finish.', true); }
      catch (e) { if (!v.devices.length) push.checked = false; oops(e); }
      finally { push.disabled = false; }
    });

    const collect = () => {
      const on = (k) => $(`[data-k="${k}"]`).checked; const val = (k) => +$(`[data-k="${k}"]`).value;
      return { push: on('push'), email: on('email'), watch: [...watch].sort(), a: { auction: on('auction'), cbr: on('cbr'), tbill: on('tbill'), news: on('news'), quiet: on('quiet'), targets, price: { on: on('price'), at: val('price.at'), rise: on('price.rise'), all: on('price.all') }, oil: { on: on('oil'), at: val('oil.at'), fall: on('oil.fall') } } };
    };
    const busy = (b) => m.querySelectorAll('[data-al-save],[data-al-test]').forEach((x) => (x.disabled = b));
    $('[data-al-save]').addEventListener('click', async () => {
      busy(true); say('');
      try { const n = collect(); await save(n); pf.closeModal(); pf.toast(n.push || n.email ? 'Alerts saved' : 'Saved. Alerts are off until you choose phone or email'); }
      catch (e) { oops(e); } finally { busy(false); }
    });
    $('[data-al-test]').addEventListener('click', async () => {
      busy(true); say('Sending…', true);
      try {
        const n = collect(); if (!n.push && !n.email) throw new Error('Turn on phone or email first.');
        await save(n); const r = await server('test'); const out = []; let ok = true;
        if (n.push) { const s = r.push_result === 'sent'; ok &&= s; out.push(s ? 'Sent to your phone.' : r.push_result === 'no device' ? 'No phone is registered yet: switch Phone off and on.' : 'The phone alert did not go through: switch Phone off and on, then try again.'); }
        if (n.email) { const s = r.email_result === 'sent'; ok &&= s; out.push(s ? 'Sent to your email.' : /not_connected/.test(r.email_result) ? 'Email sending is not connected yet, so only phone alerts work for now.' : 'The email did not go through. Try again in a minute.'); }
        say(out.join(' '), ok);
      } catch (e) { oops(e); } finally { busy(false); }
    });
  }

  if (/[?&]alerts=1/.test(location.search)) window.addEventListener('load', () => setTimeout(open, 0));
})();
