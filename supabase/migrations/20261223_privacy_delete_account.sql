-- 23 Dec 2026: privacy and least-privilege fixes from the site review.
-- 1. People can delete their own account. Deleting the auth user removes every row that references it
--    (pf_profiles, pf_transactions, notification_settings, push_subscriptions, alert_log, report_deliveries
--    all use "references auth.users (id) on delete cascade").
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'not signed in' using errcode = '42501'; end if;
  delete from auth.users where id = uid;
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;

-- 1b. Report PDFs in the private "reports" bucket are not rows that cascade. The site removes the person's own
--     files through the storage API just before calling delete_my_account(), so they need delete on their own folder.
drop policy if exists "delete own report files" on storage.objects;
create policy "delete own report files" on storage.objects for delete to authenticated
  using (bucket_id = 'reports' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- 2. Signed-in users only need to read and write their own portfolio rows (row-level security already
--    limits which rows). Drop the default extra table rights.
revoke truncate, references, trigger on public.pf_profiles, public.pf_transactions from authenticated;

-- 3. rls_auto_enable() is Supabase's event-trigger helper that switches row-level security on for new tables.
--    The database calls it itself, so nobody needs EXECUTE on it.
do $$ begin
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'rls_auto_enable') then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end $$;
