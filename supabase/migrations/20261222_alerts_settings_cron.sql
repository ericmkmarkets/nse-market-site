-- Alert choices on the shared settings table, and the five-minute check.
alter table public.notification_settings
  add column if not exists alert_push   boolean not null default false,
  add column if not exists alert_email  boolean not null default false,
  add column if not exists alerts       jsonb   not null default '{}'::jsonb check (pg_column_size(alerts) < 2000),
  add column if not exists watch        text[]  not null default '{}' check (cardinality(watch) <= 80),
  add column if not exists alerts_since timestamptz not null default now();
grant insert (alert_push, alert_email, alerts, watch), update (alert_push, alert_email, alerts, watch), select (alert_push, alert_email, alerts, watch, alerts_since)
  on public.notification_settings to authenticated;

-- News and rate announcements from before a change of choices are not sent
create or replace function public.touch_alerts_since() returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.alert_push, new.alert_email, new.alerts, new.watch) is distinct from (old.alert_push, old.alert_email, old.alerts, old.watch) then
    new.alerts_since := now();
  end if;
  return new;
end $$;
revoke all on function public.touch_alerts_since() from public, anon, authenticated;
drop trigger if exists touch_alerts_since on public.notification_settings;
create trigger touch_alerts_since before update on public.notification_settings for each row execute function public.touch_alerts_since();

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- The secret is read from alert_state at run time, so it appears in no file and no job definition
select cron.schedule('market-alerts', '2-59/5 * * * *', $job$
  select net.http_post(
    url := 'https://gxevlmvpeydjoxwcyxuk.supabase.co/functions/v1/alerts',
    headers := jsonb_build_object('content-type', 'application/json', 'x-cron-secret', (select value->>'secret' from public.alert_state where key = 'cron')),
    body := '{}'::jsonb, timeout_milliseconds := 60000);
$job$);
