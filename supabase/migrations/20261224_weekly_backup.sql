-- Weekly backup of accounts and portfolios (functions/backup). Safe to run again. See supabase/BACKUP.md.
-- Everything a person would miss, as text so that amounts keep every digit. Left out on purpose: passwords, sign-in
-- sessions, the phones' push keys and the site's own secrets.
create or replace function public.backup_data() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'users', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'instance_id', instance_id, 'aud', aud, 'role', role, 'email', email,
        'email_confirmed_at', email_confirmed_at, 'raw_app_meta_data', raw_app_meta_data, 'raw_user_meta_data', raw_user_meta_data,
        'created_at', created_at, 'updated_at', updated_at) order by id), '[]')::text from auth.users),
    'identities', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'user_id', user_id, 'provider_id', provider_id, 'provider', provider,
        'identity_data', identity_data, 'created_at', created_at, 'updated_at', updated_at) order by id), '[]')::text from auth.identities),
    'pf_profiles', (select coalesce(jsonb_agg(to_jsonb(t) order by user_id), '[]')::text from public.pf_profiles t),
    'pf_transactions', (select coalesce(jsonb_agg(to_jsonb(t) order by user_id, trade_date, seq, id), '[]')::text from public.pf_transactions t),
    'notification_settings', (select coalesce(jsonb_agg(to_jsonb(t) order by user_id), '[]')::text from public.notification_settings t));
$$;
revoke all on function public.backup_data() from public, anon, authenticated;
grant execute on function public.backup_data() to service_role;

-- Asked every morning at 06:20 EAT; the function makes a copy on Sundays, or as soon as it can after a missed one.
select cron.schedule('weekly-backup', '20 3 * * *', $job$
  select net.http_post(
    url := 'https://gxevlmvpeydjoxwcyxuk.supabase.co/functions/v1/backup',
    headers := jsonb_build_object('content-type', 'application/json', 'x-cron-secret', (select value->>'secret' from public.alert_state where key = 'cron')),
    body := '{}'::jsonb, timeout_milliseconds := 120000);
$job$);
