# Switch on report emails (about 5 minutes, once)

In the "Live NSE Data v1" sheet: Extensions > Apps Script.

1. **New file.** Files > + > Script, name it `MailRelay`, delete what is in it and paste all of `MailRelay.gs`.
   Check that `PAIR_CODE` near the top holds a real code, not `PASTE-PAIRING-CODE`.
2. **RefBridge.gs.** Find `function doPost(e) {` and add this as the first line inside it:

       var mp = mpRoute_(e); if (mp) return mp;

3. **NSE_Market_PDF_Report.gs.** Replace the whole file with the version supplied with these instructions.
4. **Save** (Ctrl+S), then **Deploy > Manage deployments**. Select the web app whose address ends the same way as the
   website's live feed, click the pencil, set Version to **New version**, and click **Deploy**. Do not make a new deployment:
   that would change the address.
5. In `MailRelay.gs`, choose `mpSetup` in the function box and click **Run**. The log should say
   `CONNECTED. Subscriptions and on-demand reports are live.` If it says something else, it also says what to do.

If the daily report's triggers and the web app belong to different Google accounts, share the Drive folder "NSE Market Reports"
(Editor) with the web app's account. Otherwise `mpSetup` says that on-demand reports are off.

Test: on the website open My portfolio > Generate report.

If the website is ever unreachable, the daily report still goes to the fixed addresses in `PDF_REPORT_CFG.RECIPIENTS`.
An address that has chosen a setting on the website follows that setting instead of the fixed list.
