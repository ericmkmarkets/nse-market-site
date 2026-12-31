// Daily backup of accounts and portfolios to the owner's private Google Drive, through apps-script/MailRelay.gs.
// Once alert_state 'backup_key' holds the owner's public key ({"publicKey": ...}), every copy is locked with it (lock.js).
// Called by its own pg_cron job (header x-cron-secret). body {"force":true} makes a copy now, whatever the day.
// The data is only ever sent to the paired script. It is never returned to the caller or logged.
import { db, getState, setState } from '../alerts/send.ts';
import { relay } from '../_shared/relay.ts';
import { eat } from '../alerts/rules.js';
import { backupFile, due } from './file.js';
import { keyName, lock } from './lock.js';

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const sha256 = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');

async function save(now: number) {
  const { data, error } = await db.rpc('backup_data');
  if (error) throw new Error(`the data could not be read: ${error.message}`);
  const { sql, rows } = backupFile(data, now);
  const publicKey = (await getState('backup_key'))?.publicKey;   // a wrong key stops the backup, and the watchdog says so
  const content = publicKey ? await lock(sql, publicKey) : sql;
  const sha = await sha256(content); const name = `Market_Pulse_backup_${eat(now).date}.sql${publicKey ? '.locked' : ''}`;
  const r = await relay(db, 'backup.save', { name, sha, content });
  if (!r.ok) throw new Error(r.error || 'Google Drive did not answer');
  if (r.sha !== sha) throw new Error('the file in Google Drive does not match what was sent');   // the script reads the saved file back
  return { at: new Date(now).toISOString(), file: name, bytes: new TextEncoder().encode(content).length, rows, kept: r.kept, locked: publicKey ? await keyName(publicKey) : false };
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return reply({ error: 'POST only' }, 405);
  let last = null; const now = Date.now();
  try {
    const want = (await getState('cron'))?.secret;
    if (!want || req.headers.get('x-cron-secret') !== want) return reply({ error: 'forbidden' }, 403);
    const body = await req.json().catch(() => ({}));
    last = await getState('backup');
    if (body.force !== true && !due(now, last?.at)) return reply({ skipped: 'not due', last: last?.at });
    const done = await save(now);
    await setState('backup', done);
    return reply(done);
  } catch (e) {
    const why = String((e as Error).message || e).slice(0, 200); console.error('backup:', why);
    await setState('backup', { ...last, failed_at: new Date(now).toISOString(), error: why }).catch(() => {});
    return reply({ error: why }, 500);
  }
});
