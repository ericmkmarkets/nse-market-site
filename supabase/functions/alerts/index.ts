// Market alerts. Two callers:
//   pg_cron, every 5 minutes (header x-cron-secret): reads the published snapshot, sends what is new.
//   a signed-in browser (Bearer token): {"action":"config"} for the push key, {"action":"test"} for a test alert.
// The rules are in rules.js; this file only does the reading, remembering and sending.
import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import webpush from 'npm:web-push@3.6.7';
import { relay } from '../_shared/relay.ts';
import { absolute, alertsFor, cleanSettings, eat, emailFor, isQuiet, mergeNews, NEWS_WORDS, newsUrl, parseRss, updateMemory } from './rules.js';

const SITE = 'https://ericmkmarkets.github.io/nse-market-site/';
const ORIGINS = ['https://ericmkmarkets.github.io', 'https://nse-market-site.pages.dev'];
const PUSH_HOST = /^https:\/\/([a-z0-9-]+\.)*(fcm\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)\//;
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });

type Alert = { key: string; kind: string; title: string; body: string; url?: string };
type Sub = { id: string; user_id: string; endpoint: string; p256dh: string; auth: string };

async function getState(key: string) {
  const { data, error } = await db.from('alert_state').select('value').eq('key', key).maybeSingle();
  if (error) throw error;
  return data?.value ?? null;
}
async function setState(key: string, value: unknown) {
  const { error } = await db.from('alert_state').upsert({ key, value, updated_at: new Date().toISOString() });
  if (error) throw error;
}

/** The push signing key is made here on first use and never leaves the database. */
async function vapid() {
  let k = await getState('vapid');
  if (!k) {
    const fresh = webpush.generateVAPIDKeys();
    await db.from('alert_state').upsert({ key: 'vapid', value: fresh }, { onConflict: 'key', ignoreDuplicates: true });
    k = await getState('vapid');
  }
  return k as { publicKey: string; privateKey: string };
}

async function get(url: string, ms = 12000) {
  const r = await fetch(url, { signal: AbortSignal.timeout(ms), headers: { 'user-agent': 'Mozilla/5.0 (compatible; MarketPulse alerts)' } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r;
}

async function push(sub: Sub, a: Alert, keys: { publicKey: string; privateKey: string }): Promise<string> {
  if (!PUSH_HOST.test(sub.endpoint)) return 'unsupported';
  try {
    const req = webpush.generateRequestDetails(
      { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
      JSON.stringify({ title: a.title.slice(0, 160), body: a.body.slice(0, 300), url: absolute(a.url, SITE), tag: a.key.slice(0, 120) }),
      { TTL: 12 * 3600, urgency: 'high', vapidDetails: { subject: SITE, publicKey: keys.publicKey, privateKey: keys.privateKey } },
    );
    const r = await fetch(req.endpoint, { method: 'POST', headers: req.headers as Record<string, string>, body: req.body, redirect: 'manual', signal: AbortSignal.timeout(10000) });
    await r.body?.cancel();
    if (r.status === 404 || r.status === 410) { await db.from('push_subscriptions').delete().eq('id', sub.id); return 'expired'; }
    if (!r.ok) return `error ${r.status}`;
    await db.from('push_subscriptions').update({ last_ok_at: new Date().toISOString() }).eq('id', sub.id);
    return 'sent';
  } catch (e) { return `error ${String((e as Error).message).slice(0, 80)}`; }
}

/** Phone and email for one person. More than four alerts at once become one summary on the phone. */
async function deliver(userId: string, list: Alert[], ch: { push: boolean; email: boolean }) {
  let pushResult = 'off'; let emailResult = 'off';
  if (ch.push) {
    const { data: subs } = await db.from('push_subscriptions').select('*').eq('user_id', userId);
    if (!subs?.length) pushResult = 'no device';
    else {
      const keys = await vapid();
      const msgs = list.length <= 4 ? list : [{ key: `many:${list[0].key}`, kind: 'many', title: `${list.length} market alerts`, body: list.slice(0, 5).map((a) => a.title).join('; '), url: './?alerts=1' }];
      const res: string[] = [];
      for (const m of msgs) res.push(...await Promise.all((subs as Sub[]).map((s) => push(s, m, keys))));
      pushResult = res.includes('sent') ? 'sent' : res[0];
    }
  }
  if (ch.email) {
    try {
      const { data } = await db.auth.admin.getUserById(userId);
      const to = data.user?.email_confirmed_at ? data.user.email : null;
      if (!to) emailResult = 'no confirmed address';
      else {
        const mail = { to, ...emailFor(list, SITE) };
        let r = await relay(db, 'mail.send', mail);
        if (!r.ok && r.error !== 'not_connected') r = await relay(db, 'mail.send', mail);
        emailResult = r.ok ? 'sent' : `error ${String(r.error).slice(0, 120)}`;
      }
    } catch (e) { emailResult = `error ${String((e as Error).message).slice(0, 120)}`; }
  }
  return { push_result: pushResult, email_result: emailResult };
}

async function check() {
  const now = Date.now();
  const snap = await (await get(`${SITE}data/latest.json?t=${now}`)).json();
  const before = (await getState('memory')) || {};
  const mem = updateMemory(before, snap, now);
  if (JSON.stringify(mem) !== JSON.stringify(before)) await setState('memory', mem);

  const { data: people, error } = await db.from('notification_settings').select('user_id, alert_push, alert_email, alerts, watch, alerts_since').or('alert_push.eq.true,alert_email.eq.true');
  if (error) throw error;
  const notes: string[] = [];

  // Headlines for the followed stocks, at most every 25 minutes, none at night
  const N = (await getState('news')) || { at: 0, items: {} };
  const wanted = [...new Set((people || []).filter((p) => cleanSettings(p.alerts).news).flatMap((p) => p.watch || []))].filter((s) => NEWS_WORDS[s as keyof typeof NEWS_WORDS]) as string[];
  if (wanted.length && now - N.at > 25 * 60e3 && !isQuiet(now)) {
    const items: Record<string, unknown[]> = {};
    for (let i = 0; i < wanted.length; i += 6) {
      await Promise.all(wanted.slice(i, i + 6).map(async (s) => {
        let got: unknown[] = [];
        try { got = parseRss(await (await get(newsUrl(s))).text()); } catch (e) { notes.push(`news ${s}: ${(e as Error).message}`); }
        items[s] = mergeNews(N.items[s], s, got as never[], now);
      }));
    }
    N.at = now; N.items = items; await setState('news', N);
  }

  let sent = 0;
  for (const p of people || []) {
    try {
      const list = alertsFor({ settings: p.alerts, watch: p.watch, since: p.alerts_since, snap, mem, news: N.items, now }) as Alert[];
      if (!list.length) continue;
      // Claim first: only rows that did not exist come back, so overlapping runs cannot send twice
      const { data: claimed, error: e } = await db.from('alert_log')
        .upsert(list.map((a) => ({ user_id: p.user_id, key: a.key, kind: a.kind, title: a.title, body: a.body, url: absolute(a.url, SITE) })), { onConflict: 'user_id,key', ignoreDuplicates: true }).select('key');
      if (e) throw e;
      const isNew = new Set((claimed || []).map((x) => x.key)); const todo = list.filter((a) => isNew.has(a.key));
      if (!todo.length) continue;
      const r = await deliver(p.user_id, todo, { push: p.alert_push, email: p.alert_email });
      await db.from('alert_log').update(r).eq('user_id', p.user_id).in('key', todo.map((a) => a.key));
      sent += todo.length;
    } catch (e) { notes.push(`person: ${(e as Error).message}`); }
  }
  if (eat(now).min < 5) await db.from('alert_log').delete().lt('sent_at', new Date(now - 90 * 864e5).toISOString());
  const out = { at: new Date(now).toISOString(), snapshot: snap.generatedAt, people: people?.length || 0, sent, notes };
  await setState('last_run', out);
  return out;
}

async function test(userId: string) {
  const { data: last } = await db.from('alert_log').select('sent_at').eq('user_id', userId).eq('kind', 'test').order('sent_at', { ascending: false }).limit(1).maybeSingle();
  if (last && Date.now() - Date.parse(last.sent_at) < 30000) return { error: 'Wait half a minute before sending another test.' };
  const { data: s } = await db.from('notification_settings').select('alert_push, alert_email').eq('user_id', userId).maybeSingle();
  if (!s?.alert_push && !s?.alert_email) return { error: 'Turn on phone or email first.' };
  const a = { key: `test:${Date.now()}`, kind: 'test', title: 'Test alert from Market Pulse', body: 'Alerts are working. Real ones look like this.', url: './?alerts=1' };
  await db.from('alert_log').insert({ user_id: userId, ...a, url: absolute(a.url, SITE) });
  const r = await deliver(userId, [a], { push: s.alert_push, email: s.alert_email });
  await db.from('alert_log').update(r).eq('user_id', userId).eq('key', a.key);
  return r;
}

Deno.serve(async (req) => {
  const origin = req.headers.get('origin') || '';
  const cors = { 'access-control-allow-origin': ORIGINS.includes(origin) ? origin : ORIGINS[0], 'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info', vary: 'origin' };
  const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'content-type': 'application/json' } });
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'POST only' }, 405);
  try {
    const cron = req.headers.get('x-cron-secret');
    if (cron) {
      const want = (await getState('cron'))?.secret;
      if (!want || cron !== want) return reply({ error: 'forbidden' }, 403);
      return reply(await check());
    }
    const jwt = (req.headers.get('authorization') || '').replace(/^Bearer /i, '');
    const { data: { user } } = await db.auth.getUser(jwt);
    if (!user) return reply({ error: 'Sign in first.' }, 401);
    const { action } = await req.json().catch(() => ({}));
    if (action === 'config') return reply({ publicKey: (await vapid()).publicKey });
    if (action === 'test') return reply(await test(user.id));
    return reply({ error: 'unknown action' }, 400);
  } catch (e) { console.error(e); return reply({ error: 'Something went wrong on the alerts server.' }, 500); }
});
