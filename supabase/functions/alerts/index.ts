// Market alerts. Two callers:
//   pg_cron, every 5 minutes (header x-cron-secret): reads the published snapshot, sends what is new.
//   a signed-in browser (Bearer token): {"action":"config"} for the push key, {"action":"test"} for a test alert.
// The rules are in rules.js; send.ts does the sending; this file does the reading and remembering.
import { absolute, alertsFor, eat, isHeld, retryDue, updateMemory } from './rules.js';
import { type Alert, db, get, getState, sendEmail, sendPush, setState, SITE, vapid } from './send.ts';

const ORIGINS = ['https://ericmkmarkets.github.io', 'https://nse-market-site.pages.dev'];
const TESTS_EACH = 10;      // test alerts per person in 24 hours
const TESTS_ALL = 40;       // and for everyone together: each one can use up a Gmail message

/** Send, then write down what really happened, one channel at a time so that a crash loses as little as possible. */
async function deliver(userId: string, toPhone: Alert[], toEmail: Alert[]) {
  const save = async (keys: string[], values: Record<string, string>) => {
    const { error } = await db.from('alert_log').update(values).eq('user_id', userId).in('key', keys);
    if (error) throw error;
  };
  let phone: Record<string, string> = {}; let email = 'off';
  if (toPhone.length) {
    phone = await sendPush(userId, toPhone);
    for (const result of new Set(Object.values(phone))) await save(Object.keys(phone).filter((k) => phone[k] === result), { push_result: result });
  }
  if (toEmail.length) { email = await sendEmail(userId, toEmail); await save(toEmail.map((a) => a.key), { email_result: email }); }
  return { push_result: Object.values(phone)[0] || 'off', email_result: email };
}

/** Alerts whose phone message or email failed earlier: only the failed part is tried again. */
// deno-lint-ignore no-explicit-any
async function retry(p: any, now: number) {
  if (isHeld(p.alerts, now)) return 0;
  const { data, error } = await db.from('alert_log').select('key,kind,title,body,url,sent_at,tries,push_result,email_result')
    .eq('user_id', p.user_id).not('kind', 'in', '(test,health)').gte('sent_at', new Date(now - 864e5).toISOString());
  if (error) throw error;
  const phone: Alert[] = []; const email: Alert[] = [];
  for (const row of data || []) {
    const due = retryDue(row, { push: p.alert_push, email: p.alert_email }, now);
    if (!due.push && !due.email) continue;
    // Counting the try first also stops two overlapping runs from both sending it
    const { data: mine } = await db.from('alert_log').update({ tries: row.tries + 1 }).eq('user_id', p.user_id).eq('key', row.key).eq('tries', row.tries).select('key');
    if (!mine?.length) continue;
    if (due.push) phone.push(row); if (due.email) email.push(row);
  }
  if (phone.length || email.length) await deliver(p.user_id, phone, email);
  return new Set([...phone, ...email].map((a) => a.key)).size;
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

  // Headlines per company, collected by the site build (scripts/stock-news.mjs)
  let news = {};
  try { news = (await (await get(`${SITE}data/stock-news.json?t=${now}`)).json()).items || {}; } catch (e) { notes.push(`news: ${(e as Error).message}`); }

  let sent = 0; let retried = 0;
  for (const p of people || []) {
    try { retried += await retry(p, now); } catch (e) { notes.push(`retry: ${(e as Error).message}`); }
    try {
      const list = alertsFor({ settings: p.alerts, watch: p.watch, since: p.alerts_since, snap, mem, news, now }) as Alert[];
      if (!list.length) continue;
      // Claim first: only rows that did not exist come back, so overlapping runs cannot send twice
      const { data: claimed, error: e } = await db.from('alert_log')
        .upsert(list.map((a) => ({ user_id: p.user_id, key: a.key, kind: a.kind, title: a.title, body: a.body, url: absolute(a.url, SITE), ...(p.alert_push ? {} : { push_result: 'off' }), ...(p.alert_email ? {} : { email_result: 'off' }) })), { onConflict: 'user_id,key', ignoreDuplicates: true }).select('key');
      if (e) throw e;
      const isNew = new Set((claimed || []).map((x) => x.key)); const todo = list.filter((a) => isNew.has(a.key));
      if (!todo.length) continue;
      await deliver(p.user_id, p.alert_push ? todo : [], p.alert_email ? todo : []);
      sent += todo.length;
    } catch (e) { notes.push(`person: ${(e as Error).message}`); }
  }
  if (eat(now).min < 5) await db.from('alert_log').delete().neq('kind', 'target').lt('sent_at', new Date(now - 90 * 864e5).toISOString());
  const out = { at: new Date(now).toISOString(), snapshot: snap.generatedAt, people: people?.length || 0, sent, retried, notes };
  await setState('last_run', out);
  return out;
}

async function test(userId: string) {
  const { data: last } = await db.from('alert_log').select('sent_at').eq('user_id', userId).eq('kind', 'test').order('sent_at', { ascending: false }).limit(1).maybeSingle();
  if (last && Date.now() - Date.parse(last.sent_at) < 30000) return { error: 'Wait half a minute before sending another test.' };
  const { data: s } = await db.from('notification_settings').select('alert_push, alert_email').eq('user_id', userId).maybeSingle();
  if (!s?.alert_push && !s?.alert_email) return { error: 'Turn on phone or email first.' };
  const a = { key: `test:${Date.now()}`, kind: 'test', title: 'Test alert from Market Pulse', body: 'Alerts are working. Real ones look like this.', url: './?alerts=1' };
  const { error } = await db.from('alert_log').insert({ user_id: userId, ...a, url: absolute(a.url, SITE) });
  if (error) throw error;
  // Counted after the row is in, so that several requests at once cannot slip past the limit
  const day = new Date(Date.now() - 864e5).toISOString();
  const count = async (mine: boolean) => {
    let q = db.from('alert_log').select('key', { count: 'exact', head: true }).eq('kind', 'test').gte('sent_at', day);
    if (mine) q = q.eq('user_id', userId);
    const { count: n, error: e } = await q; if (e) throw e;
    return n ?? 0;
  };
  const [own, all] = await Promise.all([count(true), count(false)]);
  if (own > TESTS_EACH || all > TESTS_ALL) {
    await db.from('alert_log').delete().eq('user_id', userId).eq('key', a.key);
    return { error: own > TESTS_EACH ? `That is ${TESTS_EACH} test alerts in 24 hours, the limit. Try again tomorrow.` : 'Too many test alerts were sent today. Try again tomorrow.' };
  }
  return await deliver(userId, s.alert_push ? [a] : [], s.alert_email ? [a] : []);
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
