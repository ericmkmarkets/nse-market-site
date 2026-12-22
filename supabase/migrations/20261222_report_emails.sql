-- Report e-mails: who gets the daily e-mail, every report sent, and the link to the Apps Script mail relay.
-- Safe to run again.

-- One settings row per account, shared by report e-mails and market alerts.
create table if not exists public.notification_settings (
  user_id      uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  daily_report text check (daily_report in ('off', 'market', 'portfolio')),   -- null = never chosen, off = unsubscribed
  unsub_token  uuid not null default gen_random_uuid() unique,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
alter table public.notification_settings enable row level security;
drop policy if exists "own notification settings" on public.notification_settings;
create policy "own notification settings" on public.notification_settings
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
revoke all on public.notification_settings from anon, authenticated;
-- the unsubscribe token can be read by its owner but never chosen by them
grant select on public.notification_settings to authenticated;
grant insert (user_id, daily_report, updated_at), update (user_id, daily_report, updated_at) on public.notification_settings to authenticated;
grant all on public.notification_settings to service_role;

-- Every report that was asked for or sent (daily = automatic e-mail, manual = "Generate now").
create table if not exists public.report_deliveries (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  kind         text not null check (kind in ('daily', 'manual')),
  scope        text not null check (scope in ('market', 'portfolio')),
  status       text not null default 'queued' check (status in ('queued', 'building', 'sent', 'failed')),
  report_date  date not null,
  files        text[] not null default '{}',   -- paths in the private storage bucket "reports"
  error        text,
  created_at   timestamptz not null default now(),
  started_at   timestamptz,
  finished_at  timestamptz
);
create index if not exists report_deliveries_user on public.report_deliveries (user_id, created_at desc);
-- one daily e-mail per person per day, and one on-demand report in progress per person
create unique index if not exists report_deliveries_daily on public.report_deliveries (user_id, report_date) where kind = 'daily';
create unique index if not exists report_deliveries_active on public.report_deliveries (user_id) where kind = 'manual' and status in ('queued', 'building');
alter table public.report_deliveries enable row level security;
drop policy if exists "read own reports" on public.report_deliveries;
create policy "read own reports" on public.report_deliveries for select to authenticated using ((select auth.uid()) = user_id);
revoke all on public.report_deliveries from anon, authenticated;
grant select on public.report_deliveries to authenticated;
grant all on public.report_deliveries to service_role;

-- Address and secret of the Apps Script relay. No policies: only edge functions (service role) can read it.
create table if not exists public.mail_relay (
  id           integer primary key default 1 check (id = 1),
  url          text,
  secret       text,
  pair_hash    text,          -- sha-256 of a one-time pairing code
  pair_expires timestamptz,
  paired_at    timestamptz
);
insert into public.mail_relay (id) values (1) on conflict do nothing;
alter table public.mail_relay enable row level security;
revoke all on public.mail_relay from anon, authenticated;
grant all on public.mail_relay to service_role;

-- Private bucket for finished on-demand reports: files live under <user id>/ and only that user can open them.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('reports', 'reports', false, 20971520, array['application/pdf']) on conflict (id) do nothing;
drop policy if exists "read own report files" on storage.objects;
create policy "read own report files" on storage.objects for select to authenticated
  using (bucket_id = 'reports' and (storage.foldername(name))[1] = (select auth.uid())::text);
