// The sign-up check against bots: silent until a key is set, one fresh token per request, and it never blocks a person when Cloudflare is down.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const src = readFileSync(new URL('../site/assets/js/human.js', import.meta.url), 'utf8');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
function page({ key = 'K', down = false } = {}) {
  const w = { MP_CONFIG: { turnstileKey: key } }; const log = { scripts: [], resets: 0, removed: 0, opt: null };
  const document = { createElement: () => ({}), documentElement: { dataset: { theme: 'dark' } }, head: { append(s) { log.scripts.push(s.src); setTimeout(() => {
    if (down) return s.onerror(); w.turnstile = { render: (host, opt) => { log.opt = opt; return 'W'; }, reset: () => { log.resets++; }, remove: () => { log.removed++; } }; s.onload(); }, 1); } } };
  new Function('window', 'document', src)(w, document); return { H: w.MPHuman, log };
}
const host = { isConnected: true };

let p = page({ key: '' }); p.H.start(host); assert.equal(await p.H.token(), undefined); assert.deepEqual(p.log.scripts, [], 'nothing is loaded from Cloudflare without a key');

p = page(); p.H.start(host); const early = p.H.token(1000); await wait(10);
assert.deepEqual(p.log.scripts, ['https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit']);
assert.equal(p.log.opt.sitekey, 'K'); assert.equal(p.log.opt.appearance, 'interaction-only'); p.log.opt.callback('one');
assert.equal(await early, 'one', 'a request made early waits for the check');
const second = p.H.token(1000); assert.equal(p.log.resets, 1, 'a token works once, so a new one is asked for'); p.log.opt.callback('two'); assert.equal(await second, 'two');

p.log.opt.callback('three'); p.log.opt['expired-callback'](); const after = p.H.token(20); assert.equal(await after, undefined, 'an expired token is not sent');
p.H.start(host); await wait(5); assert.equal(p.log.removed, 1, 'opening the window again starts afresh'); assert.equal(p.log.scripts.length, 1);

p = page({ down: true }); p.H.start(host); assert.equal(await p.H.token(1000), undefined, 'Cloudflare down: carry on, the server decides');
p = page(); p.H.start(host); assert.equal(await p.H.token(15), undefined, 'no answer: carry on');

// every request the server checks carries a token, and the page may load the check
const pf = readFileSync(new URL('../site/assets/js/portfolio.js', import.meta.url), 'utf8');
for (const call of ['signInWithPassword(', 'auth.signUp(', 'auth.resend(', 'resetPasswordForEmail(']) assert.match(pf.split(call)[1].slice(0, 220), /captchaToken/, call);
const html = readFileSync(new URL('../site/index.html', import.meta.url), 'utf8');
for (const d of ['script-src', 'frame-src']) assert.match(new RegExp(`${d} [^;]*`).exec(html)?.[0] || '', /https:\/\/challenges\.cloudflare\.com/, d);
// longer passwords for new accounts and new passwords only: people with a shorter one can still sign in
assert.match(pf, /MIN_PASSWORD = 10/); assert.match(pf, /pw\.length < \(tab === 'up' \? MIN_PASSWORD : 1\)/); assert.doesNotMatch(pf, /minlength="8"|at least 8/);
console.log('human: ok');
