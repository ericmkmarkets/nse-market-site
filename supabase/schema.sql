-- Market Pulse: personal portfolio tables.
-- Run once in Supabase: Dashboard > SQL Editor > New query > paste this file > Run.
-- Row Level Security makes every row visible and editable only by the signed-in user who owns it,
-- so the public "anon" key in the website cannot read anyone else's data.

create table if not exists public.pf_profiles (
  user_id      uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  brokers      text[] not null default '{}',
  aliases      jsonb  not null default '{}'::jsonb,   -- company name -> ticker overrides
  updated_at   timestamptz not null default now()
);

create table if not exists public.pf_transactions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  broker      text not null,
  trade_date  date not null,
  kind        text not null check (kind in ('deposit','withdrawal','buy','sell','fee','income','dividend')),
  symbol      text,
  name        text,
  quantity    numeric(18,4),
  price       numeric(18,4),
  amount      numeric(18,2) not null check (amount >= 0),  -- cash moved: buy = total paid, sell = net received
  fees        numeric(18,2) not null default 0,
  ref         text,                                       -- broker voucher/ref, used to skip duplicates on re-import
  note        text,
  source      text not null default 'manual',             -- manual | statement
  seq         integer not null default 0,
  created_at  timestamptz not null default now(),
  constraint pf_tx_unique_ref unique (user_id, broker, kind, ref)
);
create index if not exists pf_tx_user_date on public.pf_transactions (user_id, trade_date);

alter table public.pf_profiles     enable row level security;
alter table public.pf_transactions enable row level security;

drop policy if exists "own profile" on public.pf_profiles;
create policy "own profile" on public.pf_profiles
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "own transactions" on public.pf_transactions;
create policy "own transactions" on public.pf_transactions
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Nobody who is signed out can touch these tables.
revoke all on public.pf_profiles, public.pf_transactions from anon;
grant select, insert, update, delete on public.pf_profiles, public.pf_transactions to authenticated;
