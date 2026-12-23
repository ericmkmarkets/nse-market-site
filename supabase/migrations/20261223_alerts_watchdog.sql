-- Retries of failed alerts, the time of the last daily report run, and the watchdog's own job.
-- Safe to run again. The owner is set by hand, once, because this repository is public:
--   insert into public.alert_state (key, value) values ('owner', jsonb_build_object('user_id', '<the owner''s user id>'));
alter table public.alert_log add column if not exists tries smallint not null default 1;
alter table public.mail_relay add column if not exists last_daily_at timestamptz;

select cron.schedule('site-watchdog', '4-59/10 * * * *', $job$
  select net.http_post(
    url := 'https://gxevlmvpeydjoxwcyxuk.supabase.co/functions/v1/watchdog',
    headers := jsonb_build_object('content-type', 'application/json', 'x-cron-secret', (select value->>'secret' from public.alert_state where key = 'cron')),
    body := '{}'::jsonb, timeout_milliseconds := 60000);
$job$);
