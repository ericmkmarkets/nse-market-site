// Report e-mails. Three kinds of caller:
//   website, signed in : { action: 'request', scope }                     -> queue an on-demand report
//   website, signed out: { action: 'unsubscribe', token, confirm }        -> link in every daily e-mail
//   Apps Script relay  : pair | selftest | claim | portfolio | done       -> x-relay-secret header (pair: proven by calling the web app back)
// Deployed with verify_jwt off because of the last two; each action checks its own caller.
// deno-lint-ignore-file no-explicit-any
import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import * as pdfLib from 'npm:pdf-lib@1.17.1';
import fontkit from 'npm:@pdf-lib/fontkit@1.1.1';
import { encodeBase64 } from 'jsr:@std/encoding@1/base64';
import { overview, overviewHtml, overviewPdf } from './overview.js';
import '../../../site/assets/js/nse-days.js'; // globalThis.MPDays: public holidays
import { removeOrphans } from './orphans.js';
import { ask, relay } from '../_shared/relay.ts';

const SITE = 'https://ericmkmarkets.github.io/nse-market-site/';
const db: any = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } });
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info', 'access-control-allow-methods': 'POST, OPTIONS' };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json' } });
const sha = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const eat = (d = new Date()) => new Date(d.getTime() + 3 * 3600e3).toISOString();
const ago = (min: number) => new Date(Date.now() - min * 60e3).toISOString();
const must = ({ data, error }: any) => { if (error) throw new Error(error.message); return data; };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STALE_MIN = 15;       // a report still unfinished after this long has failed
const GAP_MIN = 5;          // pause between two on-demand reports
const PER_DAY = 6;          // on-demand reports per person in 24 hours
const ALL_PER_DAY = 20;     // and for everyone together, so that the shared Gmail allowance lasts

async function account(userId: string) {
  const { data } = await db.auth.admin.getUserById(userId);
  const u = data?.user; if (!u?.email || !u.email_confirmed_at) return null;
  return { email: u.email as string, name: String(u.user_metadata?.display_name || '') };
}
const expireStale = async () => must(await db.from('report_deliveries').update({ status: 'failed', error: 'The report took too long. Please try again.', finished_at: new Date().toISOString() }).eq('kind', 'manual').in('status', ['queued', 'building']).lt('created_at', ago(STALE_MIN)));

// ---------- website ----------
async function request(req: Request, body: any) {
  const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const { data } = await db.auth.getUser(jwt); const user = data?.user;
  if (!user) return json({ error: 'Please sign in again.' }, 401);
  if (!user.email_confirmed_at) return json({ error: 'Confirm your email address first.' }, 403);
  const scope = body.scope === 'portfolio' ? 'portfolio' : 'market';
  const r = must(await db.from('mail_relay').select('secret').eq('id', 1).maybeSingle());
  if (!r?.secret) return json({ error: 'not_connected' }, 503);
  await expireStale();
  const recent = must(await db.from('report_deliveries').select('created_at,status').eq('user_id', user.id).eq('kind', 'manual').gte('created_at', ago(1440)).order('created_at', { ascending: false }));
  const good = recent.filter((x: any) => x.status !== 'failed');
  if (good.some((x: any) => x.status !== 'sent')) return json({ error: 'A report is already being built for you.' }, 429);
  if (good[0] && good[0].created_at > ago(GAP_MIN)) return json({ error: `You just had a report. You can ask for another ${GAP_MIN} minutes after the last one.` }, 429);
  if (recent.length >= PER_DAY) return json({ error: `That is ${PER_DAY} reports in 24 hours, the limit. The next one is available tomorrow.` }, 429);
  const { count, error: countError } = await db.from('report_deliveries').select('id', { count: 'exact', head: true }).eq('kind', 'manual').gte('created_at', ago(1440));
  if (countError) throw new Error(countError.message);
  if ((count ?? 0) >= ALL_PER_DAY) return json({ error: 'The site has reached its limit of reports for today. Please try again tomorrow.' }, 429);
  const ins = await db.from('report_deliveries').insert({ user_id: user.id, kind: 'manual', scope, report_date: eat().slice(0, 10) }).select('id,status,scope,created_at').single();
  if (ins.error) return json({ error: ins.error.code === '23505' ? 'A report is already being built for you.' : 'Could not start the report.' }, 409);
  // Building takes a minute or two: answer now, let the page follow the row.
  (globalThis as any).EdgeRuntime.waitUntil((async () => {
    const out = await relay(db, 'report.run');
    if (out.ok || /timed out|timeout/i.test(out.error || '')) return;     // on a time-out Apps Script is usually still working
    console.error('report.run failed:', out.error);
    await db.from('report_deliveries').update({ status: 'failed', error: 'The report builder did not answer. Please try again later.', finished_at: new Date().toISOString() }).eq('id', ins.data.id).in('status', ['queued', 'building']);
  })());
  return json({ ok: true, report: ins.data });
}

async function unsubscribe(body: any) {
  if (!UUID.test(body.token || '')) return json({ error: 'This unsubscribe link is not valid.' }, 400);
  const row = must(await db.from('notification_settings').select('user_id,daily_report').eq('unsub_token', body.token).maybeSingle());
  if (!row) return json({ error: 'This unsubscribe link is not valid.' }, 404);
  if (body.confirm === true) must(await db.from('notification_settings').update({ daily_report: 'off', updated_at: new Date().toISOString() }).eq('unsub_token', body.token));
  return json({ ok: true, subscribed: body.confirm !== true && !!row.daily_report && row.daily_report !== 'off' });
}

// ---------- Apps Script relay ----------
async function pair(body: any) {
  const row = must(await db.from('mail_relay').select('*').eq('id', 1).single());
  if (row.secret) return json({ error: 'Already paired.' }, 403);
  if (typeof body.secret !== 'string' || body.secret.length < 32) return json({ error: 'secret too short' }, 400);
  // Anyone can call this, so the caller proves itself: the web app at the address stored here must hold the same secret.
  const t = await ask(row.url, body.secret, 'ping', {}, 30_000);
  if (!t.ok) return json({ error: t.error || 'refused' }, 403);
  must(await db.from('mail_relay').update({ secret: body.secret, pair_hash: null, pair_expires: null, paired_at: new Date().toISOString() }).eq('id', 1).is('secret', null));
  return json({ ok: true });
}

async function claim(body: any) {
  const kind = body.kind === 'daily' ? 'daily' : 'manual'; const today = eat().slice(0, 10); const now = new Date().toISOString();
  const suppress: string[] = []; const tokens = new Map<string, string>(); const people = new Map<string, any>();
  if (kind === 'daily') {
    // The script asks once per daily run, after the PDF is built. The watchdog function reads this to see that the run happened.
    const { error: noted } = await db.from('mail_relay').update({ last_daily_at: now }).eq('id', 1);
    if (noted) console.error('last_daily_at:', noted.message);
    const set = must(await db.from('notification_settings').select('user_id,daily_report,unsub_token').not('daily_report', 'is', null));
    for (const s of set) {
      const a = await account(s.user_id); if (!a) continue;
      suppress.push(a.email.toLowerCase());               // these addresses follow their own setting, not the script's fixed list
      if (s.daily_report === 'off') continue;
      people.set(s.user_id, a); tokens.set(s.user_id, s.unsub_token);
      const { error } = await db.from('report_deliveries').insert({ user_id: s.user_id, kind, scope: s.daily_report, report_date: today });
      if (error && error.code !== '23505') throw new Error(error.message);     // 23505: today's row is already there
    }
  } else await expireStale();
  // take everything waiting, plus daily e-mails an earlier run left unfinished
  let q = db.from('report_deliveries').select('id,user_id,scope,status,started_at').eq('kind', kind).in('status', kind === 'daily' ? ['queued', 'failed', 'building'] : ['queued']);
  if (kind === 'daily') q = q.eq('report_date', today).in('user_id', [...people.keys()]);
  const waiting = (kind === 'daily' && !people.size ? [] : must(await q)).filter((r: any) => r.status !== 'building' || Date.parse(r.started_at) < Date.now() - STALE_MIN * 60e3);
  const rows = [];
  for (const r of waiting) {      // the status check makes sure two runs never take the same report
    const got = must(await db.from('report_deliveries').update({ status: 'building', started_at: now, error: null }).eq('id', r.id).eq('status', r.status).select('id'));
    if (got.length) rows.push(r);
  }
  const items = [];
  for (const r of rows) {
    const a = people.get(r.user_id) || await account(r.user_id); if (!a) continue;
    const item: any = { id: r.id, email: a.email, name: a.name, scope: r.scope, unsubscribeUrl: tokens.has(r.user_id) ? `${SITE}?unsubscribe=${tokens.get(r.user_id)}` : '' };
    if (kind === 'manual') { const { data } = await db.storage.from('reports').createSignedUploadUrl(`${r.user_id}/${r.id}/market.pdf`, { upsert: true }); item.uploadUrl = data?.signedUrl || ''; }
    items.push(item);
  }
  if (kind === 'daily') {      // tidying up must never stop the daily e-mails
    try { await cleanup(); } catch (e) { console.error('cleanup:', (e as Error).message); }
    try { await removeOrphans(db); } catch (e) { console.error('orphans:', (e as Error).message); }
  }
  return json({ ok: true, items, suppress, manageUrl: `${SITE}#portfolio` });
}

// On-demand files are kept for 7 days. Files of deleted accounts go in removeOrphans (orphans.js).
async function cleanup() {
  const old = must(await db.from('report_deliveries').select('id,files').lt('created_at', ago(7 * 1440)).neq('files', '{}').limit(200));
  if (!old.length) return;
  const { error } = await db.storage.from('reports').remove(old.flatMap((x: any) => x.files));
  if (!error) await db.from('report_deliveries').update({ files: [] }).in('id', old.map((x: any) => x.id));
}

async function delivery(id: string) { return UUID.test(id || '') ? must(await db.from('report_deliveries').select('*').eq('id', id).maybeSingle()) : null; }

// Fonts and photograph for the portfolio PDF, from the website. A file that does not arrive is left out and overviewPdf uses a built-in font.
let look: Promise<any> | null = null;
async function loadLook() {
  const get = async (path: string) => {
    try { const r = await fetch(`${SITE}assets/report/${path}`, { signal: AbortSignal.timeout(8_000) }); return r.ok ? new Uint8Array(await r.arrayBuffer()) : null; } catch { return null; }
  };
  const [display, title, text, ui, uiBold, photo] = await Promise.all(['fonts/playfair-600.ttf', 'fonts/baskerville-700.ttf', 'fonts/lora-400.ttf', 'fonts/roboto-400.ttf', 'fonts/roboto-700.ttf', 'portfolio.jpg'].map(get));
  if (!display || !title || !text || !ui || !uiBold || !photo) look = null;      // try again on the next report
  return { fontkit, fonts: { display, title, text, ui, uiBold }, photo };
}

// One of the website's data files. Three tries: without the calendar or the US prices the figures would be wrong, so then there is no overview.
async function siteFile(name: string) {
  for (let i = 1; ; i++) {
    try { const r = await fetch(`${SITE}data/${name}?t=${Date.now()}`, { signal: AbortSignal.timeout(20_000) }); if (!r.ok) throw new Error(`HTTP ${r.status}`); return await r.json(); }
    catch (e) { if (i === 3) throw new Error(`${name}: ${(e as Error).message}`); await new Promise((ok) => setTimeout(ok, 1500 * i)); }
  }
}

async function portfolio(body: any) {
  const d = await delivery(body.id); if (!d || d.scope !== 'portfolio' || d.status !== 'building') return json({ error: 'no such report' }, 404);
  const tx: any[] = [];
  for (let from = 0; ; from += 1000) {
    const page = must(await db.from('pf_transactions').select('*').eq('user_id', d.user_id).order('trade_date').order('seq').order('id').range(from, from + 999));
    tx.push(...page); if (page.length < 1000) break;
  }
  const prof = must(await db.from('pf_profiles').select('display_name').eq('user_id', d.user_id).maybeSingle());
  const abroad = tx.some((t) => /^US:/.test(t.symbol || ''));
  const [latest, calendar, us] = await Promise.all([siteFile('latest.json'), tx.length ? siteFile('company-actions.json') : null, abroad ? siteFile('us.json') : null]);
  const trading = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay() % 6 !== 0 && !(globalThis as any).MPDays.holiday(day);
  const o = overview(tx, latest?.sections?.equities || {}, { actions: calendar?.rows || [], us, fxRows: latest?.sections?.macro?.cbkFx?.rows || [], today: eat().slice(0, 10), trading });
  const long = new Date(`${d.report_date}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const bytes = await overviewPdf(o, { name: prof?.display_name || '', date: long, generatedAt: `${eat().slice(0, 16).replace('T', ' ')} EAT` }, pdfLib, await (look ??= loadLook()));
  if (d.kind === 'manual') must(await db.storage.from('reports').upload(`${d.user_id}/${d.id}/portfolio.pdf`, bytes, { contentType: 'application/pdf', upsert: true }));
  return json({ ok: true, html: overviewHtml(o, SITE), pdf: encodeBase64(bytes) });
}

async function done(body: any) {
  const d = await delivery(body.id); if (!d) return json({ error: 'no such report' }, 404);
  const files = d.kind === 'manual' && body.ok ? [...(body.uploaded ? [`${d.user_id}/${d.id}/market.pdf`] : []), ...(d.scope === 'portfolio' && body.portfolio !== false ? [`${d.user_id}/${d.id}/portfolio.pdf`] : [])] : [];
  must(await db.from('report_deliveries').update({ status: body.ok ? 'sent' : 'failed', files, error: body.ok ? null : 'The report could not be built or sent. Please try again later.', finished_at: new Date().toISOString() }).eq('id', d.id));
  if (!body.ok) console.error(`report ${d.id} failed: ${String(body.error || '').slice(0, 300)}`);
  return json({ ok: true });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  try {
    const body = await req.json().catch(() => ({}));
    if (body.action === 'request') return await request(req, body);
    if (body.action === 'unsubscribe') return await unsubscribe(body);
    if (body.action === 'pair') return await pair(body);
    const { data: r } = await db.from('mail_relay').select('secret').eq('id', 1).maybeSingle();
    const given = req.headers.get('x-relay-secret') || '';
    if (!r?.secret || !given || (await sha(given)) !== (await sha(r.secret))) return json({ error: 'not allowed' }, 403);
    if (body.action === 'selftest') return json(await relay(db, 'ping', {}, 60_000));
    if (body.action === 'claim') return await claim(body);
    if (body.action === 'portfolio') return await portfolio(body);
    if (body.action === 'done') return await done(body);
    return json({ error: 'unknown action' }, 400);
  } catch (e) { console.error(e); return json({ error: 'Something went wrong on the server.' }, 500); }
});
