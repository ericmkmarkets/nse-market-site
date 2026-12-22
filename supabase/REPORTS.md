# Report emails (daily and on demand)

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
