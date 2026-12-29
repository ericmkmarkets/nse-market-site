-- 30 Dec 2026: limits, so that one account cannot fill the shared database. The largest account today has under 100 rows.
create or replace function public.pf_row_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from (select distinct user_id from added) a where (select count(*) from public.pf_transactions t where t.user_id = a.user_id) > 20000) then
    raise exception 'too many transactions' using errcode = '54000', hint = 'An account holds up to 20,000 transactions.';
  end if;
  return null;
end $$;
revoke all on function public.pf_row_limit() from public, anon, authenticated;
create or replace trigger pf_row_limit after insert on public.pf_transactions referencing new table as added for each statement execute function public.pf_row_limit();

alter table public.pf_transactions
  add constraint pf_tx_text_size check (length(broker) <= 100 and length(symbol) <= 200 and length(name) <= 300 and length(ref) <= 300 and length(note) <= 2000 and length(source) <= 40);
alter table public.pf_profiles
  add constraint pf_profile_size check (length(display_name) <= 200 and cardinality(brokers) <= 200 and length(aliases::text) <= 100000);
