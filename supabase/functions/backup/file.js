// Turns the rows from backup_data() into one .sql file that restores itself when pasted into Supabase's SQL Editor.
// No network and no database, so node can test it.
const DAY = 864e5;
const q = (name) => `"${String(name).replaceAll('"', '""')}"`;

/** A copy is due on Sundays (Nairobi), and on any day once the last good one is a week old. */
export function due(now, lastAt) {
  const age = now - Date.parse(lastAt); if (!Number.isFinite(age)) return true;
  return age >= 7 * DAY || (age >= DAY && new Date(now + 3 * 36e5).getUTCDay() === 0);
}

const TABLES = [
  { key: 'users', table: 'auth.users', id: 'id', label: 'Accounts' },
  { key: 'identities', table: 'auth.identities', id: 'id', label: 'Sign-in methods' },
  { key: 'pf_profiles', table: 'public.pf_profiles', id: 'user_id', label: 'Profiles' },
  { key: 'pf_transactions', table: 'public.pf_transactions', id: 'id', label: 'Transactions' },
  { key: 'notification_settings', table: 'public.notification_settings', id: 'user_id', label: 'Alert and email settings' },
];
// Supabase's sign-in service needs these to be empty text, not null. An empty password means "use Forgot password".
const BLANK = ['encrypted_password', 'confirmation_token', 'recovery_token', 'email_change', 'email_change_token_new'];

function restore({ key, table, id }, rows) {
  if (!rows.length) return `-- ${table}: nothing in this backup`;
  const cols = [...new Set(rows.flatMap(Object.keys))];
  const from = `from mp_backup b, jsonb_populate_recordset(null::${table}, b.rows) r where b.name = '${key}'`;
  if (key === 'users') {
    return `insert into ${table} (${[...cols, ...BLANK].map(q).join(', ')})\nselect ${cols.map((c) => `r.${q(c)}`).join(', ')}, ${BLANK.map(() => "''").join(', ')} ${from}\n`
      + `  and current_setting('mp.bring_back_accounts') = 'yes'\non conflict do nothing;`;
  }
  const known = 'and exists (select 1 from auth.users u where u.id = r.user_id)';
  const list = `insert into ${table} as t (${cols.map(q).join(', ')})\nselect ${cols.map((c) => `r.${q(c)}`).join(', ')} ${from}\n  ${known}`;
  if (key === 'identities') return `${list}\non conflict do nothing;`;
  // A statement imported again after the loss has the same reference under a new id: keep that one.
  const twin = key === 'pf_transactions' ? `\n  and not exists (select 1 from ${table} x where x.id <> r.id and x.user_id = r.user_id and x.broker = r.broker and x.kind = r.kind and x.ref = r.ref)` : '';
  return `${list}${twin}\non conflict (${q(id)}) do update set ${cols.filter((c) => c !== id).map((c) => `${q(c)} = excluded.${q(c)}`).join(', ')}\n  where current_setting('mp.undo_edits') = 'yes';`;
}

/** @param {Record<string, string>} data JSON text per table @returns {{ sql: string, rows: Record<string, number> }} */
export function backupFile(data, now, tag = crypto.randomUUID().replaceAll('-', '')) {
  const parsed = {}; const rows = {};
  for (const { key } of TABLES) {
    const list = JSON.parse(data?.[key] ?? 'null');
    if (!Array.isArray(list)) throw new Error(`no ${key} in the backup data`);
    if (data[key].includes(`$b${tag}$`)) throw new Error('the quote mark appears in the data');   // names and notes are typed by users
    parsed[key] = list; rows[key] = list.length;
  }
  if (!rows.users) throw new Error('no accounts found, so nothing was saved');
  const sql = `-- Market Pulse: backup of accounts and portfolios, ${new Date(now).toISOString()}
-- ${TABLES.map((t) => `${t.label}: ${rows[t.key]}`).join('. ')}.
-- PRIVATE: people's names, email addresses and trades. Do not share this file or put it in the website's repository.
--
-- To restore: Supabase > SQL Editor > New query > paste this whole file > Run. It is safe to run twice.
-- As it stands it only puts back rows that are missing. Change 'no' to 'yes' below for more:
begin;
select set_config('mp.undo_edits', 'no', true);            -- yes: rows that still exist also go back to how they were in this backup
select set_config('mp.bring_back_accounts', 'no', true);   -- yes: also recreate missing accounts, INCLUDING people who chose to delete theirs.
                                                           --      They set a new password with "Forgot password?" on the website.
create temp table mp_backup (name text primary key, rows jsonb) on commit drop;
insert into mp_backup values
${TABLES.map(({ key }) => `('${key}', $b${tag}$${data[key]}$b${tag}$::jsonb)`).join(',\n')};

${TABLES.map((t) => restore(t, parsed[t.key])).join('\n\n')}

drop table if exists pg_temp.mp_result;
create temp table mp_result as
${TABLES.map((t, i) => `select ${i + 1} as n, '${t.label}' as what, ${rows[t.key]} as in_this_backup, (select count(*) from ${t.table} x join (select r->>'${t.id}' as id from mp_backup b, jsonb_array_elements(b.rows) r where b.name = '${t.key}') k on k.id = x.${q(t.id)}::text) as of_these_now_in_the_database`).join('\nunion all\n')};
commit;
select what, in_this_backup, of_these_now_in_the_database from mp_result order by n;
`;
  return { sql, rows };
}
