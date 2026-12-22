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

## Report emails (daily and on demand)

- `migrations/20261222_report_emails.sql` creates `notification_settings` (one row per account, shared with the
  alerts), `report_deliveries`, `mail_relay` and the private storage bucket `reports`.
- `functions/reports` queues reports, writes the portfolio overview and handles unsubscribe links. Deploy it with
  JWT checking off (it checks each caller itself) by pointing a one-line function at a commit:
  `import 'https://raw.githubusercontent.com/ericmkmarkets/nse-market-site/<commit>/supabase/functions/reports/index.ts';`
- Emails go out from the workbook's Gmail through `apps-script/MailRelay.gs`; see `apps-script/MAIL_RELAY_INSTALL.md`.
  Gmail allows roughly 100 recipients a day in total on a free account.
- Limits: one on-demand report every 5 minutes and 6 per day per person. Its PDFs are deleted after 7 days.
- `functions/reports/overview.js` repeats the maths of `site/assets/js/pf-core.js`. If one changes, change both:
  `node test/report-test.mjs` fails when they disagree.
