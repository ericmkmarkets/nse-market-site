// Watchdog: tells the site's owner when prices, the update timer, the alerts, the daily report or the weekly backup stop on a trading day.
// Called by its own pg_cron job every 10 minutes (header x-cron-secret), apart from the alerts function so that it can watch that one.
//   body {"dry":true} reports what it sees and sends nothing; {"test":true} sends the owner one test message.
// The owner is alert_state 'owner' ({"user_id": ...}). The rules are in health.js.
import '../../../site/assets/js/nse-days.js';
import { type Alert, db, get, getState, sendEmail, sendPush, setState, SITE } from '../alerts/send.ts';
import { eat } from '../alerts/rules.js';
import { BACK, health } from './health.js';

const MAX_TRIES = 6;
// deno-lint-ignore no-explicit-any
const { holiday, expected } = (globalThis as any).MPDays as Record<'holiday' | 'expected', (key: string) => string | null>;
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function snapshot() {
  for (let i = 0; i < 3; i++) {
    try { return await (await get(`${SITE}data/latest.json?t=${Date.now()}`)).json(); } catch (e) { console.error('latest.json:', (e as Error).message); await wait(3000); }
  }
  return null;
}

/** Phone first; email only when no phone was reached. */
async function tell(owner: string, a: Alert) {
  const push_result = (await sendPush(owner, [a]))[a.key];
  return { push_result, email_result: push_result === 'sent' ? 'off' : await sendEmail(owner, [a]) };
}
const arrived = (r: { push_result?: string | null; email_result?: string | null }) => r.push_result === 'sent' || r.email_result === 'sent' || r.email_result === 'unconfirmed';

/** Send once per key; a message that did not arrive is tried again on later runs. */
async function once(owner: string, a: Alert) {
  const { data: row, error } = await db.from('alert_log').select('tries,push_result,email_result').eq('user_id', owner).eq('key', a.key).maybeSingle();
  if (error) throw error;
  if (row && (arrived(row) || row.tries >= MAX_TRIES)) return false;
  const w = row
    ? await db.from('alert_log').update({ tries: row.tries + 1 }).eq('user_id', owner).eq('key', a.key).eq('tries', row.tries).select('key')
    : await db.from('alert_log').upsert({ user_id: owner, key: a.key, kind: a.kind, title: a.title, body: a.body, url: SITE }, { onConflict: 'user_id,key', ignoreDuplicates: true }).select('key');
  if (w.error) throw w.error;
  if (!w.data?.length) return false;       // another run took it
  const r = await tell(owner, a);
  await db.from('alert_log').update(r).eq('user_id', owner).eq('key', a.key);
  return arrived(r);
}

async function run(dry: boolean) {
  const now = Date.now(); const date = eat(now).date;
  const read = async (q: PromiseLike<{ data: unknown; error: { message: string } | null }>) => { const { data, error } = await q; if (error) throw new Error(error.message); return data; };
  const [snap, lastRun, relayRow, daily, owner, before, backup] = await Promise.all([
    snapshot(), getState('last_run'),
    read(db.from('mail_relay').select('last_daily_at').eq('id', 1).maybeSingle()) as Promise<{ last_daily_at: string | null } | null>,
    read(db.from('report_deliveries').select('status').eq('kind', 'daily').eq('report_date', date)) as Promise<{ status: string }[]>,
    getState('owner'), getState('health'), getState('backup'),
  ]);
  const { part, problems } = health({ now, snap, holiday, expected, lastRun: lastRun?.at, lastDailyAt: relayRow?.last_daily_at, backup, daily });
  const out = { at: new Date(now).toISOString(), part, problems: problems.map((p) => p.title) };
  if (dry) return out;
  if (!owner?.user_id) throw new Error('no owner set');
  // A fault must show in two runs in a row, so that a single slow build or failed read alarms nobody
  const failing = new Set<string>(before?.failing || []);
  const sent: string[] = [];
  for (const p of problems) {
    if (failing.has(p.id) && await once(owner.user_id, { key: `health:${date}:${p.id}`, kind: 'health', title: p.title, body: p.body, url: './' })) sent.push(p.title);
  }
  for (const id of Object.keys(BACK) as (keyof typeof BACK)[]) {
    if (part[id] !== true) continue;
    const { data: told } = await db.from('alert_log').select('push_result,email_result').eq('user_id', owner.user_id).eq('key', `health:${date}:${id}`).maybeSingle();
    if (told && arrived(told) && await once(owner.user_id, { key: `health:${date}:${id}:back`, kind: 'health', title: BACK[id], body: 'No action is needed.', url: './' })) sent.push(BACK[id]);
  }
  await setState('health', { ...out, failing: problems.map((p) => p.id), sent });
  return { ...out, sent };
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply({ error: 'POST only' }, 405);
  try {
    const want = (await getState('cron'))?.secret;
    if (!want || req.headers.get('x-cron-secret') !== want) return reply({ error: 'forbidden' }, 403);
    const body = await req.json().catch(() => ({}));
    if (body.test === true) {
      const owner = (await getState('owner'))?.user_id; if (!owner) return reply({ error: 'no owner set' }, 500);
      return reply(await tell(owner, { key: `health:test:${Date.now()}`, kind: 'health', title: 'The site watch is on', body: 'You will get a message like this if prices, updates, alerts or the daily report stop on a trading day.', url: './' }));
    }
    return reply(await run(body.dry === true));
  } catch (e) { console.error(e); return reply({ error: 'watchdog failed' }, 500); }
});
