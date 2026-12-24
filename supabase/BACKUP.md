# Weekly backup of accounts and portfolios

Supabase's free plan keeps no backups, so the site makes its own, at no cost.

- **When:** Sunday 06:20 EAT. After a failure it tries again every morning.
- **Where:** the Google Drive folder "Market Pulse backups (private)", in the account that runs the web app. The last 8 copies are kept.
  Nothing is saved if that folder is shared with anyone.
- **What:** accounts (name, email address), brokers and settings, every transaction, watchlists and alert choices.
- **Not in it:** passwords, phone alert registrations, alert and email history, report PDFs and the site's own secrets.
- **How:** pg_cron job `weekly-backup` > `functions/backup` > `backup.save` in `apps-script/MailRelay.gs`, which reads the saved file back
  so that its fingerprint can be compared. Nothing personal passes through GitHub.
- **If it stops:** the watchdog sends the owner a phone message once the last copy is more than nine days old.
  To look yourself: `select value from alert_state where key = 'backup'`.

## Restore

Each copy is one `.sql` file that restores itself.

1. Open the newest good copy in Google Drive, or an older one if the mistake was already in the newest. Copy all of its text.
2. Supabase > SQL Editor > New query > paste > Run.
3. The result compares the number of rows in the backup with the number now in the database.

As it stands the file only puts back rows that are missing, so it cannot damage anything newer. Two switches near its top do more:

| Switch | Use it when |
| --- | --- |
| `mp.undo_edits` = `yes` | Rows still exist but were changed by mistake. Every row in the backup goes back to how it was that day. |
| `mp.bring_back_accounts` = `yes` | Accounts themselves are gone, for example in a new Supabase project. |

`bring_back_accounts` also recreates people who chose to delete their account after that day. Delete them again straight afterwards.
People whose account was recreated choose a new password with "Forgot password?", and turn phone alerts on again on each phone.

**New Supabase project:** first follow `README.md` (tables, site addresses, keys) and run the files in `migrations/`, then restore with
`mp.bring_back_accounts` set to `yes`. Do this before anyone signs up there: an email address that already has a new account keeps
that one, and the old account's rows are skipped.

## Keep in step

- A new table or column with people's data: a column is picked up by itself; a table must be added to `backup_data()` and to `TABLES` in
  `functions/backup/file.js`.
- The privacy notice (`site/assets/js/portfolio.js`) promises that deleted accounts leave every backup within three months:
  8 weekly copies, then 30 days in Drive's bin.
- `node test/backup-test.mjs` tests the file. With `PGURL` set to an empty scratch database it also loses data and restores it.
