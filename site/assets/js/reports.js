/* Market Pulse: report e-mails in the portfolio view.
   "Daily email" = the automatic report after each trading day (subscribe, change, unsubscribe).
   "Generate report" = one report, right now, whether or not you subscribe.
   Both offer the market report alone or with a personal portfolio overview.
   The choice is stored in notification_settings; the "reports" server function does the rest. */
(() => {
  'use strict';
  const P = () => window.MPPortfolio;
  const CFG = window.MP_CONFIG || {};
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const NOT_ON = 'Report emails are not switched on for this site yet.';
  const POLL_MS = 4000; const GIVE_UP_MS = 15 * 60_000;
  let daily = null;            // null = not loaded or never chosen, else 'off' | 'market' | 'portfolio'
  let job = null;              // on-demand report being built: { id, started }
  let timer = null;

  const user = () => P()?.state.user;
  const cloud = () => P()?.state.store?.kind === 'cloud';
  const sb = () => P().state.store.sb;
  const root = () => document.getElementById('pf');
  const time = (iso) => new Date(iso).toLocaleString('en-GB', { timeZone: 'Africa/Nairobi', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

  async function call(body, jwt) {
    let r; let j = {};
    try {
      r = await fetch(`${CFG.supabaseUrl}/functions/v1/reports`, { method: 'POST', headers: { 'content-type': 'application/json', apikey: CFG.supabaseKey, ...(jwt ? { authorization: `Bearer ${jwt}` } : {}) }, body: JSON.stringify(body) });
      j = await r.json();
    } catch { throw new Error('No connection to the server. Check your internet.'); }
    if (!r.ok) throw new Error(j.error === 'not_connected' ? NOT_ON : j.error || 'Something went wrong. Please try again.');
    return j;
  }

  // ---------- header buttons ----------
  function buttons() {
    const bar = root()?.querySelector('.pf-actions'); if (!bar) return;
    if (!bar.querySelector('[data-rp]')) {
      const after = bar.querySelector('[data-act="import"]');
      after.insertAdjacentHTML('afterend', '<button class="pill-btn" data-rp="daily"></button><button class="pill-btn" data-rp="now">Generate report</button>');
      bar.addEventListener('click', (e) => { const k = e.target.closest('[data-rp]')?.dataset.rp; if (k === 'daily') dailyModal(); if (k === 'now') nowModal(); });
    }
    bar.querySelector('[data-rp="daily"]').textContent = daily && daily !== 'off' ? 'Daily email: on' : 'Daily email';
  }
  window.addEventListener('mp:pf-ready', async () => {
    daily = null; stop(); buttons(); if (!cloud()) return;
    const uid = user().id;
    const { data } = await sb().from('notification_settings').select('daily_report').eq('user_id', uid).maybeSingle();
    if (user()?.id !== uid) return;
    daily = data?.daily_report || null; buttons();
    // pick up a report that was still being built when the page was left
    const { data: open } = await sb().from('report_deliveries').select('id,created_at').eq('kind', 'manual').in('status', ['queued', 'building']).gte('created_at', new Date(Date.now() - GIVE_UP_MS).toISOString()).limit(1);
    if (open?.[0] && !job && user()?.id === uid) follow(open[0]);
  });

  // ---------- shared pieces ----------
  const choice = (picked) => `<fieldset class="rp-pick"><legend>What should it include?</legend>
      <label><input type="radio" name="scope" value="market" ${picked !== 'portfolio' ? 'checked' : ''}><span><b>Market report only</b><small>Indices, movers, heatmap, sectors, global markets</small></span></label>
      <label><input type="radio" name="scope" value="portfolio" ${picked === 'portfolio' ? 'checked' : ''}><span><b>Market report and my portfolio</b><small>Adds a private overview of your value, holdings and gains</small></span></label></fieldset>
      <p class="muted tiny rp-note" hidden>Your holdings will be in the email. It is sent from the Market Pulse mailbox, so a copy stays in that mailbox's Sent folder.</p>`;
  function wireChoice(m) {
    const sync = () => { m.querySelector('.rp-note').hidden = m.querySelector('[name=scope]:checked').value !== 'portfolio'; };
    m.querySelectorAll('[name=scope]').forEach((r) => r.addEventListener('change', sync)); sync();
  }
  function needAccount(title) {
    P().modal(`<h3>${title}</h3><p class="muted">Reports are sent to your account's email address, so they need an online account. You are using this device only.</p>`);
  }

  // ---------- daily e-mail ----------
  function dailyModal() {
    if (!cloud()) return needAccount('Daily email');
    const on = daily === 'market' || daily === 'portfolio';
    const m = P().modal(`<h3>Daily email</h3><p class="muted small">Sent automatically after the market closes, on trading days only, to <b>${esc(user().email)}</b>.</p>
      <p class="rp-state ${on ? 'on' : ''}">${on ? `Subscribed: ${daily === 'portfolio' ? 'market report and my portfolio' : 'market report only'}` : daily === 'off' ? 'Unsubscribed' : 'Not subscribed'}</p>
      <form>${choice(daily)}<p class="pf-err" role="alert"></p>
      <div class="pf-row end">${on ? '<button type="button" class="pill-btn" data-off>Unsubscribe</button>' : ''}<button class="pf-btn" type="submit">${on ? 'Save change' : 'Subscribe'}</button></div></form>`);
    wireChoice(m);
    const save = async (v, btn, msg) => {
      const er = m.querySelector('.pf-err'); er.textContent = ''; btn.disabled = true;
      const { error } = await sb().from('notification_settings').upsert({ user_id: user().id, daily_report: v, updated_at: new Date().toISOString() });
      if (error) { btn.disabled = false; er.textContent = 'Could not save your choice. Please try again.'; console.error(error); return; }
      daily = v; buttons(); P().closeModal(); P().toast(msg);
    };
    m.querySelector('form').addEventListener('submit', (e) => { e.preventDefault(); save(m.querySelector('[name=scope]:checked').value, e.target.querySelector('[type=submit]'), on ? 'Daily email updated' : 'Subscribed to the daily email'); });
    m.querySelector('[data-off]')?.addEventListener('click', (e) => save('off', e.target, 'Unsubscribed from the daily email'));
  }

  // ---------- on-demand report ----------
  function nowModal() {
    if (!cloud()) return needAccount('Generate a report now');
    const m = P().modal(`<h3>Generate a report now</h3><p class="muted small">One report with the latest prices, emailed to <b>${esc(user().email)}</b> and ready to download here. It does not change your daily email.</p>
      <form>${choice('market')}<p class="pf-err" role="alert"></p><div class="pf-row end"><button class="pf-btn" type="submit">Generate report</button></div></form>
      <div class="rp-job" role="status" aria-live="polite"></div><div class="rp-list"></div>`, { cls: 'rp-now' });
    wireChoice(m);
    m.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault(); const er = m.querySelector('.pf-err'); er.className = 'pf-err'; er.textContent = ''; const btn = e.target.querySelector('[type=submit]'); btn.disabled = true;
      try {
        const { data } = await sb().auth.getSession();
        const { report } = await call({ action: 'request', scope: m.querySelector('[name=scope]:checked').value }, data.session?.access_token);
        follow(report);
      } catch (x) { er.textContent = x.message; }
      paint();
    });
    m.querySelector('.rp-list').addEventListener('click', (e) => { const b = e.target.closest('[data-file]'); if (b) download(b); });
    paint(); recent();
  }
  // Redraws the open dialog, if it is open.
  function paint() {
    const m = root()?.querySelector('.rp-now'); if (!m) return;
    m.querySelector('[type=submit]').disabled = !!job;
    m.querySelector('.rp-job').innerHTML = job ? '<p class="rp-busy"><i aria-hidden="true"></i>Building your report. This usually takes one to three minutes; you can close this window.</p>' : '';
  }
  function stop() { clearInterval(timer); timer = null; job = null; }
  function follow(report) {
    stop(); job = { id: report.id, started: Date.parse(report.created_at) }; const uid = user().id; paint();
    const check = async () => {
      if (!job || user()?.id !== uid) return stop();
      const { data } = await sb().from('report_deliveries').select('status,error').eq('id', job.id).maybeSingle();
      const late = Date.now() - job.started > GIVE_UP_MS;
      if (!job || (data?.status !== 'sent' && data?.status !== 'failed' && !late)) return;
      const ok = data?.status === 'sent'; stop(); paint();
      const msg = ok ? 'Your report is ready and in your inbox' : data?.error || 'The report took too long. Please try again.';
      const er = root()?.querySelector('.rp-now .pf-err');
      if (er) { er.className = `pf-err ${ok ? 'ok' : ''}`; er.textContent = msg; recent(); } else P().toast(msg);
    };
    timer = setInterval(() => check().catch((e) => console.warn(e)), POLL_MS);
  }
  async function recent() {
    const { data } = await sb().from('report_deliveries').select('id,scope,created_at,files').eq('kind', 'manual').eq('status', 'sent').neq('files', '{}').order('created_at', { ascending: false }).limit(5);
    const box = root()?.querySelector('.rp-now .rp-list'); if (!box) return;
    box.innerHTML = data?.length ? `<h4>Recent reports</h4><p class="muted tiny">Kept for 7 days</p>${data.map((r) => `<div class="rp-row"><span>${esc(time(r.created_at))}</span><span>${r.files.map((f) => `<button type="button" class="pf-link" data-file="${esc(f)}" data-day="${esc(r.created_at.slice(0, 10))}">${/portfolio\.pdf$/.test(f) ? 'My portfolio' : 'Market report'}</button>`).join('')}</span></div>`).join('')}` : '';
  }
  async function download(b) {
    const name = `${/portfolio\.pdf$/.test(b.dataset.file) ? 'Portfolio_Overview' : 'NSE_Market_Pulse'}_${b.dataset.day}.pdf`;
    const { data, error } = await sb().storage.from('reports').createSignedUrl(b.dataset.file, 60, { download: name });
    if (error) return P().toast('That file is no longer available.');
    const a = document.createElement('a'); a.href = data.signedUrl; a.download = name; document.body.append(a); a.click(); a.remove();
  }

  // ---------- "Unsubscribe" link in the e-mail: works without signing in ----------
  // Opening the link only asks; mail scanners that open links therefore can't unsubscribe anyone.
  async function unsubscribePage(token) {
    const u = new URL(location.href); u.searchParams.delete('unsubscribe'); history.replaceState(null, '', u);
    const wrap = document.createElement('div'); wrap.className = 'pf-modal-wrap show rp-unsub';
    wrap.innerHTML = '<div class="pf-modal" role="dialog" aria-modal="true" aria-label="Daily email"><h3>Daily email</h3><p class="muted" role="status">Checking your subscription…</p><div class="pf-row end"><button class="pill-btn" data-x>Close</button><button class="pf-btn" data-go hidden>Unsubscribe</button></div></div>';
    document.body.append(wrap); const msg = wrap.querySelector('[role=status]'); const go = wrap.querySelector('[data-go]'); const x = wrap.querySelector('[data-x]');
    x.addEventListener('click', () => wrap.remove()); wrap.addEventListener('keydown', (e) => { if (e.key === 'Escape') wrap.remove(); }); x.focus();
    const say = (t) => { msg.textContent = t; };
    try { const r = await call({ action: 'unsubscribe', token }); go.hidden = !r.subscribed; say(r.subscribed ? 'Stop the daily Market Pulse email? You can subscribe again at any time from My portfolio.' : 'You are not subscribed to the daily email, so there is nothing to do.'); if (r.subscribed) go.focus(); } catch (e) { say(e.message); }
    go.addEventListener('click', async () => { go.disabled = true; try { await call({ action: 'unsubscribe', token, confirm: true }); go.hidden = true; say('Done. You will not get the daily email any more.'); if (daily) { daily = 'off'; buttons(); } } catch (e) { go.disabled = false; say(e.message); } });
  }
  const token = new URLSearchParams(location.search).get('unsubscribe');
  if (token && CFG.supabaseUrl) unsubscribePage(token);
})();
