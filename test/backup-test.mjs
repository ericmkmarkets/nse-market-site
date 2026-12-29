// Weekly backup: when a copy is due, the file that restores itself, and how the script keeps the copies.
// With PGURL set to an EMPTY scratch database it also loses data there and restores it. All data here is made up.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { backupFile, due } from '../supabase/functions/backup/file.js';

// when
const T = (s) => Date.parse(`${s}+03:00`); const iso = (s) => new Date(T(s)).toISOString();
assert.equal(due(T('2026-12-24T19:00'), undefined), true, 'never made');
assert.equal(due(T('2026-12-27T06:20'), iso('2026-12-24T19:00')), true, 'Sunday');
assert.equal(due(T('2026-12-28T06:20'), iso('2026-12-27T06:20')), false, 'Monday after a good Sunday');
assert.equal(due(T('2027-01-03T06:20'), iso('2026-12-27T06:20')), true);
assert.equal(due(T('2027-01-04T06:20'), iso('2026-12-27T06:20')), true, 'Sunday failed, so Monday tries');
assert.equal(due(T('2026-12-27T06:20'), iso('2026-12-27T05:00')), false, 'not twice in a day');

// the file
const [A, B] = ['aaaaaaaa-1111-4111-8111-111111111111', 'bbbbbbbb-1111-4111-8111-111111111111'];
const nasty = "O'Hara $$ $b$; drop table public.pf_transactions; -- \\ é 株";
const data = {
  users: JSON.stringify([{ id: A, email: 'a@example.com', raw_user_meta_data: { name: nasty } }, { id: B, email: 'b@example.com' }]),
  identities: '[]', pf_profiles: JSON.stringify([{ user_id: A, display_name: nasty }]), pf_transactions: '[{"id":"x","user_id":"y","amount":1234567890123456.78}]', notification_settings: '[]',
};
const { sql, rows } = backupFile(data, T('2026-12-27T06:20'), 'tag');
assert.deepEqual(rows, { users: 2, identities: 0, pf_profiles: 1, pf_transactions: 1, notification_settings: 0 });
assert.ok(sql.includes('1234567890123456.78'), 'amounts keep every digit');
assert.throws(() => backupFile({ ...data, users: '[]' }, 0), /no accounts/);
assert.throws(() => backupFile({ ...data, pf_profiles: undefined }, 0), /no pf_profiles/);
assert.throws(() => backupFile({ ...data, pf_profiles: JSON.stringify([{ user_id: A, display_name: '$btag$' }]) }, 0, 'tag'), /quote mark/);

// the script's side, with a pretend Google Drive
const props = {}; let files = []; let n = 0; let shared = false; let damage = false;
const file = (blob) => { const f = { id: ++n, blob, trashed: false, getId: () => f.id, getName: () => blob.name, getBlob: () => ({ getBytes: () => [...Buffer.from(damage ? 'x' : blob.text)] }), setTrashed: (v) => { f.trashed = v; } }; files.push(f); return f; };
const folder = { getId: () => 'F', isTrashed: () => false, getSharingAccess: () => (shared ? 'ANYONE_WITH_LINK' : 'PRIVATE'), getEditors: () => [], getViewers: () => [], createFile: file, getFiles: () => { const l = files.filter((f) => !f.trashed); return { hasNext: () => l.length > 0, next: () => l.shift() }; } };
let made = 0;
const env = {
  PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => { props[k] = v; } }) },
  DriveApp: { Access: { PRIVATE: 'PRIVATE' }, getFolderById: () => folder, createFolder: () => { made++; return folder; } },
  Utilities: { DigestAlgorithm: { SHA_256: 1 }, newBlob: (text, type, name) => ({ text, name }), computeDigest: (_, b) => [...createHash('sha256').update(Buffer.from(b)).digest()].map((x) => (x > 127 ? x - 256 : x)) },
};
const save = new Function(...Object.keys(env), `${readFileSync(new URL('../apps-script/MailRelay.gs', import.meta.url), 'utf8')}; return mpBackupSave_;`)(...Object.values(env));
const sha = (s) => createHash('sha256').update(s).digest('hex');
const put = (date, content = sql) => save({ name: `Market_Pulse_backup_${date}.sql`, content, sha: sha(content) });
const names = () => files.filter((f) => !f.trashed).map((f) => f.getName().slice(20, 30)).sort();
file({ name: 'my notes.txt', text: '' });
for (let i = 1; i <= 10; i++) { const r = put(`2027-01-${String(i).padStart(2, '0')}`); assert.equal(r.ok, true); assert.equal(r.sha, sha(sql)); assert.equal(r.kept, Math.min(i, 8)); }
assert.equal(made, 1); assert.equal(names().length, 9, '8 copies and the note that is not ours'); assert.ok(names().includes('2027-01-03') && !names().includes('2027-01-02'));
assert.equal(put('2027-01-10').kept, 8, 'the same day again replaces that copy'); assert.equal(names().filter((x) => x === '2027-01-10').length, 1);
const before = names(); damage = true; assert.equal(put('2027-01-11').ok, false); damage = false; assert.deepEqual(names(), before, 'a damaged copy never pushes a good one out');
shared = true; assert.throws(() => put('2027-01-12'), /shared/); shared = false; assert.deepEqual(names(), before);
assert.equal(save({ name: '../x.sql', content: 'x', sha: sha('x') }).ok, false);

// lose it, restore it
if (process.env.PGURL) {
  const run = (s) => execFileSync('psql', [process.env.PGURL, '-qAtX', '-v', 'ON_ERROR_STOP=1'], { input: s, encoding: 'utf8' }).trim();
  const src = (f) => readFileSync(new URL(`../supabase/${f}`, import.meta.url), 'utf8');
  run(`do $$ begin create role anon; create role authenticated; create role service_role; exception when duplicate_object then null; end $$;
    create schema auth; create schema cron; create function cron.schedule(text, text, text) returns bigint language sql as 'select 1::bigint';
    create function auth.uid() returns uuid language sql as 'select null::uuid';
    create table auth.users (instance_id uuid, id uuid primary key, aud varchar, role varchar, email varchar unique, encrypted_password varchar, email_confirmed_at timestamptz, confirmation_token varchar, recovery_token varchar,
      email_change varchar, email_change_token_new varchar, raw_app_meta_data jsonb, raw_user_meta_data jsonb, created_at timestamptz, updated_at timestamptz);
    create table auth.identities (id uuid primary key default gen_random_uuid(), user_id uuid not null references auth.users on delete cascade, provider_id text not null, provider text not null, identity_data jsonb not null,
      email text generated always as (lower(identity_data->>'email')) stored, created_at timestamptz, updated_at timestamptz, unique (provider_id, provider));`);
  run(src('schema.sql'));
  run(`create table public.notification_settings (user_id uuid primary key references auth.users on delete cascade, daily_report text, watch text[] not null default '{}', alerts jsonb not null default '{}', unsub_token uuid not null default gen_random_uuid() unique);`);
  run(src('migrations/20261224_weekly_backup.sql'));
  const lit = `$x$${nasty}$x$`;
  run([A, B].map((u, i) => `insert into auth.users (id, email, encrypted_password, email_confirmed_at, raw_user_meta_data) values ('${u}', 'u${i}@example.com', 'HASH', now(), jsonb_build_object('name', ${lit}::text));
    insert into auth.identities (user_id, provider_id, provider, identity_data) values ('${u}', '${u}', 'email', jsonb_build_object('email', 'u${i}@example.com'));
    insert into public.pf_profiles (user_id, display_name, brokers, aliases) values ('${u}', ${lit}, '{"A, B","C"}', '{"x":{"y":[1,2]}}');
    insert into public.notification_settings (user_id, watch) values ('${u}', '{SCOM,KCB}');
    insert into public.pf_transactions (user_id, broker, trade_date, kind, symbol, quantity, price, amount, ref, note) select '${u}', 'AXYS', date '2026-01-01' + g, 'buy', 'SCOM', 10.1234, 20.5, 1234567890123456.78, 'R' || g, ${lit} from generate_series(1, 30) g;`).join('\n'));
  // Everything except the password, which is not backed up
  const print = () => run(`select md5(string_agg(x, '|' order by x)) from (select (to_jsonb(u) - 'encrypted_password' - 'confirmation_token' - 'recovery_token' - 'email_change' - 'email_change_token_new')::text x from auth.users u
    union all select to_jsonb(t)::text from auth.identities t union all select to_jsonb(t)::text from public.pf_profiles t union all select to_jsonb(t)::text from public.pf_transactions t union all select to_jsonb(t)::text from public.notification_settings t) s;`);
  const good = print(); const copy = backupFile(JSON.parse(run('select public.backup_data();')), Date.now()).sql;
  assert.ok(!copy.includes('HASH'), 'no passwords in the file');
  const count = (t = 'public.pf_transactions') => Number(run(`select count(*) from ${t};`));
  run(copy); assert.equal(print(), good, 'restoring over good data changes nothing');
  run('delete from public.pf_transactions; delete from public.pf_profiles;'); assert.notEqual(print(), good);
  const out = run(copy); assert.equal(print(), good, 'lost rows come back exactly'); assert.match(out, /Transactions\|60\|60$/m);
  // edits: kept by default, undone when asked
  run(`update public.pf_transactions set amount = 1 where ref = 'R1';`); const edited = print(); run(copy); assert.equal(print(), edited);
  run(copy.replace("'mp.undo_edits', 'no'", "'mp.undo_edits', 'yes'")); assert.equal(print(), good);
  // imported again after the loss: no doubles, no error
  run(`delete from public.pf_transactions where ref = 'R2'; insert into public.pf_transactions (user_id, broker, trade_date, kind, amount, ref) values ('${A}', 'AXYS', '2026-01-03', 'buy', 5, 'R2');`);
  run(copy); assert.equal(count(), 60); run(`delete from public.pf_transactions where ref = 'R2';`); run(copy); assert.equal(print(), good);
  // a deleted account stays deleted unless asked for
  run(`delete from auth.users where id = '${B}';`); run(copy); assert.equal(count('auth.users'), 1); assert.equal(count(), 30);
  const all = copy.replace("'mp.bring_back_accounts', 'no'", "'mp.bring_back_accounts', 'yes'"); run('delete from auth.users;'); run(all); assert.equal(print(), good, 'a whole lost database comes back');
  assert.equal(run('select count(*) from auth.users where encrypted_password is null or recovery_token is null;'), '0');
  for (const r of ['anon', 'authenticated']) assert.equal(run(`select has_function_privilege('${r}', 'public.backup_data()', 'execute');`), 'f');
  console.log('backup: restored a scratch database');
}
console.log('backup: all checks passed');
