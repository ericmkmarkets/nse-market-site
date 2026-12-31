/* Market Pulse: the check that a person, not a bot, is signing up (Cloudflare Turnstile). It stays out of sight unless Cloudflare
   has doubts. The key is public and names the site; the matching secret is typed into Supabase by the owner. No key: nothing loads.
   When the check cannot run, the request goes out without a token and the server decides. */
window.MPHuman = (() => {
  'use strict';
  const KEY = (window.MP_CONFIG || {}).turnstileKey || ''; // the owner's site key goes here once it exists
  const SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  let lib = null, id = null, ready = '', used = false, waiting = [];
  const give = (t) => { const w = waiting; waiting = []; if (w.length) { ready = ''; used = true; w.forEach((f) => f(t)); } else ready = t || ''; };
  const load = () => (lib ||= new Promise((res, rej) => { const s = document.createElement('script'); s.src = SRC; s.async = true; s.onload = res; s.onerror = () => { lib = null; rej(new Error('check not loaded')); }; document.head.append(s); }));
  function start(host) {
    if (!KEY || !host) return;
    if (id !== null) { try { window.turnstile.remove(id); } catch { /* its window is gone */ } id = null; } ready = ''; used = false;
    load().then(() => {
      if (!host.isConnected || id !== null) return;
      id = window.turnstile.render(host, { sitekey: KEY, appearance: 'interaction-only', size: 'flexible', theme: document.documentElement.dataset.theme === 'light' ? 'light' : 'dark', callback: give, 'expired-callback': () => { ready = ''; }, 'error-callback': () => { give(undefined); return true; } });
    }).catch(() => give(undefined));
  }
  /** A token for one request, or undefined when there is none within `ms`. Each token works once. */
  function token(ms = 20000) {
    if (!KEY) return Promise.resolve(undefined);
    if (ready) { const t = ready; ready = ''; used = true; return Promise.resolve(t); }
    if (used && id !== null) { used = false; try { window.turnstile.reset(id); } catch { /* the wait below ends it */ } }
    return new Promise((res) => { const done = (t) => { clearTimeout(timer); waiting = waiting.filter((f) => f !== done); res(t); }; const timer = setTimeout(() => done(undefined), ms); waiting.push(done); });
  }
  return { start, token };
})();
