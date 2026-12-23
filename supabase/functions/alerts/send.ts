// Shared by the alerts and watchdog functions: the database client, the checker's memory, and sending to phone and email.
import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import webpush from 'npm:web-push@3.6.7';
import { relay } from '../_shared/relay.ts';
import { absolute, emailFor } from './rules.js';

export const SITE = 'https://ericmkmarkets.github.io/nse-market-site/';
const PUSH_HOST = /^https:\/\/([a-z0-9-]+\.)*(fcm\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)\//;
export const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });

export type Alert = { key: string; kind: string; title: string; body: string; url?: string };
type Sub = { id: string; user_id: string; endpoint: string; p256dh: string; auth: string };

export async function getState(key: string) {
  const { data, error } = await db.from('alert_state').select('value').eq('key', key).maybeSingle();
  if (error) throw error;
  return data?.value ?? null;
}
export async function setState(key: string, value: unknown) {
  const { error } = await db.from('alert_state').upsert({ key, value, updated_at: new Date().toISOString() });
  if (error) throw error;
}

/** The push signing key is made here on first use and never leaves the database. */
export async function vapid() {
  let k = await getState('vapid');
  if (!k) {
    const fresh = webpush.generateVAPIDKeys();
    await db.from('alert_state').upsert({ key: 'vapid', value: fresh }, { onConflict: 'key', ignoreDuplicates: true });
    k = await getState('vapid');
  }
  return k as { publicKey: string; privateKey: string };
}

export async function get(url: string, ms = 12000) {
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

/** Phone, for one person: what happened to each alert, by key. More than four at once become one summary. */
export async function sendPush(userId: string, list: Alert[]): Promise<Record<string, string>> {
  const all = (r: string) => Object.fromEntries(list.map((a) => [a.key, r]));
  try {
    const { data: subs, error } = await db.from('push_subscriptions').select('*').eq('user_id', userId);
    if (error) return all(`error ${error.message.slice(0, 80)}`);
    if (!subs?.length) return all('no device');
    const keys = await vapid();
    // One phone reached is enough. Otherwise an error wins over "expired", because an error is worth another try.
    const one = async (a: Alert) => {
      const res = await Promise.all((subs as Sub[]).map((s) => push(s, a, keys)));
      return res.find((r) => r === 'sent') || res.find((r) => r.startsWith('error')) || res[0];
    };
    if (list.length > 4) return all(await one({ key: `many:${list[0].key}`, kind: 'many', title: `${list.length} market alerts`, body: list.slice(0, 5).map((a) => a.title).join('; '), url: './?alerts=1' }));
    const out: Record<string, string> = {};
    for (const a of list) out[a.key] = await one(a);
    return out;
  } catch (e) { return all(`error ${String((e as Error).message).slice(0, 80)}`); }
}

/** Email, for one person: all alerts in one message. */
export async function sendEmail(userId: string, list: Alert[]): Promise<string> {
  try {
    const { data, error } = await db.auth.admin.getUserById(userId);
    if (error) return `error ${error.message.slice(0, 120)}`;
    const to = data.user?.email_confirmed_at ? data.user.email : null;
    if (!to) return 'no confirmed address';
    const r = await relay(db, 'mail.send', { to, ...emailFor(list, SITE) }, 60_000);
    if (r.ok) return 'sent';
    // After a time-out Gmail has usually sent it, so a second try would arrive twice
    return /tim(ed|e)[- ]?out/i.test(r.error || '') ? 'unconfirmed' : `error ${String(r.error).slice(0, 120)}`;
  } catch (e) { return `error ${String((e as Error).message).slice(0, 120)}`; }
}
