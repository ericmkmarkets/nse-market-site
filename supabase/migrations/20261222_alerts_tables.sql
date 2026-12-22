-- Market alerts: phone (web push) subscriptions, the alerts each person was sent, and the checker's memory.
-- Per-user choices live in public.notification_settings (shared with the report emails).

create table if not exists public.push_subscriptions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  endpoint    text not null unique check (length(endpoint) < 1000),
  p256dh      text not null check (length(p256dh) < 200),
  auth        text not null check (length(auth) < 100),
  device      text check (length(device) < 80),
  created_at  timestamptz not null default now(),
  last_ok_at  timestamptz
);
create index if not exists push_subscriptions_user on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
drop policy if exists "read own devices" on public.push_subscriptions;
create policy "read own devices" on public.push_subscriptions for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "remove own devices" on public.push_subscriptions;
create policy "remove own devices" on public.push_subscriptions for delete to authenticated using ((select auth.uid()) = user_id);
revoke all on public.push_subscriptions from anon, authenticated;
grant select, delete on public.push_subscriptions to authenticated;

-- Saving goes through a function so that a browser which changes hands moves to whoever is signed in now.
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_device text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); new_id uuid;
begin
  if uid is null then raise exception 'not signed in'; end if;
  if p_endpoint !~ '^https://([a-z0-9-]+\.)*(fcm\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)/' then
    raise exception 'unsupported push service';
  end if;
  if (select count(*) from public.push_subscriptions where user_id = uid and endpoint <> p_endpoint) >= 10 then
    raise exception 'too many devices, remove one first';
  end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, device)
  values (uid, p_endpoint, p_p256dh, p_auth, left(p_device, 79))
  on conflict (endpoint) do update set user_id = uid, p256dh = excluded.p256dh, auth = excluded.auth, device = excluded.device
  returning id into new_id;
  return new_id;
end $$;
revoke all on function public.save_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;

-- One row per alert per person. The primary key is what stops an alert being sent twice.
create table if not exists public.alert_log (
  user_id     uuid not null references auth.users (id) on delete cascade,
  key         text not null,
  kind        text not null,
  title       text not null,
  body        text not null default '',
  url         text,
  sent_at     timestamptz not null default now(),
  push_result  text,
  email_result text,
  primary key (user_id, key)
);
create index if not exists alert_log_recent on public.alert_log (user_id, sent_at desc);
alter table public.alert_log enable row level security;
drop policy if exists "read own alerts" on public.alert_log;
create policy "read own alerts" on public.alert_log for select to authenticated using ((select auth.uid()) = user_id);
revoke all on public.alert_log from anon, authenticated;
grant select on public.alert_log to authenticated;

-- Checker memory (last CBR date, opening prices, push signing key). Only the service role can read it.
create table if not exists public.alert_state (
  key         text primary key,
  value       jsonb not null,
  updated_at  timestamptz not null default now()
);
alter table public.alert_state enable row level security;
revoke all on public.alert_state from anon, authenticated;
insert into public.alert_state (key, value)
values ('cron', jsonb_build_object('secret', encode(extensions.gen_random_bytes(32), 'hex')))
on conflict (key) do nothing;
