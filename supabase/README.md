# Portfolio accounts (Supabase) — one-time setup

The "My portfolio" page keeps each person's transactions in a free Supabase project
(Postgres + email/password sign-in). Row Level Security in `schema.sql` means a signed-in
user can only read and change their own rows; signed-out visitors can read nothing.
Statement files are parsed in the browser and are never uploaded.

Until these steps are done, the page still works in "this device only" mode (data stays in
that browser's local storage).

1. **Create the project.** Sign up at https://supabase.com (free plan) → *New project*.
   Pick a region close to Kenya (e.g. *West EU* or *Central EU*), set a database password, wait ~2 min.
2. **Create the tables.** *SQL Editor* → *New query* → paste all of `supabase/schema.sql` → *Run*.
   You should see "Success. No rows returned".
3. **Allow the website to sign people in.** *Authentication* → *URL Configuration*:
   - Site URL: `https://ericmkmarkets.github.io/nse-market-site/`
   - Redirect URLs → *Add URL*: `https://ericmkmarkets.github.io/nse-market-site/**`
     and, for the Cloudflare copy, `https://nse-market-site.pages.dev/**`
   (If the site URL changes later, update both.)
4. **Copy the two public values.** *Project Settings* → *API* (or *API Keys*):
   - Project URL, like `https://abcdefghijk.supabase.co`
   - the **anon / publishable** key (starts `eyJ…` or `sb_publishable_…`).
   Never use the `service_role` / secret key on the website.
5. **Give them to the site.** GitHub repo → *Settings* → *Secrets and variables* → *Actions* →
   *Variables* tab → *New repository variable*: `SUPABASE_URL` and `SUPABASE_ANON_KEY`
   (secrets with the same names also work).
6. Run the *Build data and deploy site* workflow once (Actions tab → *Run workflow*), or wait
   for the next scheduled run. The run's "Data snapshot" notice says `accounts on`.

Notes
- Email confirmation is on by default: new users get a link and must open it before signing in.
  Supabase's built-in mailer only sends a few emails per hour; for more users add your own SMTP
  under *Authentication* → *Emails*.
- Free projects pause after about a week with no activity; un-pause from the dashboard.
- To delete a user and all their data: *Authentication* → *Users* → delete (rows cascade).

## Market alerts (phone and email)

- `migrations/20261222_alerts_tables.sql` then `migrations/20261222_alerts_settings_cron.sql` create the tables
  and the five-minute job (`market-alerts`, pg_cron). They need `notification_settings` from the report emails.
- `functions/alerts` is the checker. It is deployed with JWT checking off because it checks callers itself:
  the job sends a secret kept in `alert_state`, browsers send their sign-in token.
- Deploy it by pointing a one-line function at a commit, so what runs is exactly what is in this repository:
  `import 'https://raw.githubusercontent.com/ericmkmarkets/nse-market-site/<commit>/supabase/functions/alerts/index.ts';`
- The push signing key is made on first use and stays in `alert_state`. Deleting it silently breaks every
  registered phone until each one switches Phone off and on again.
- Is it running? `select * from alert_state where key = 'last_run'`. Rules are tested by `node test/alerts-test.mjs`.
- An alert that fails to send is tried again, only on the channel that failed, for about five hours
  (`tries`, `push_result` and `email_result` in `alert_log`). Test alerts are limited to 10 a person and 40 in total a day.
- `functions/watchdog` runs from its own job (`site-watchdog`, every 10 minutes) and tells the owner's phone, or email if the
  phone cannot be reached, when prices, the site's updates, the alerts or the daily report stop on a trading day, and when they
  are back. `migrations/20261223_alerts_watchdog.sql` creates the job and says how to set the owner. Deploy it like `alerts`.
  It also speaks up when the daily backup (`BACKUP.md`) is more than two and a half days old.
  Its last look is `select * from alert_state where key = 'health'`. It runs on Supabase, so it cannot report Supabase itself being down.
  Rules are tested by `node test/watchdog-test.mjs`.
