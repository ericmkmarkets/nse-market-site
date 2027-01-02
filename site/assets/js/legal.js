/* Market Pulse: the privacy note. One text for the privacy page (footer) and the sign-in window (portfolio.js).
   It must say what the site does: change it in the same commit as the thing it describes. */
(() => {
  'use strict';
  window.MPLegal = { privacy: `<ul class="pf-privacy small">
      <li><b>What is stored:</b> your name, email address, the brokers you pick, your transactions, your watchlist with its notes, and your alert and report-email choices.</li>
      <li><b>Where:</b> in this site's Supabase database, in Ireland. Database rules stop other users from reading your rows. The site's owner can see the data while running the database, as any database owner can, and does not share or sell it.</li>
      <li><b>Statements you upload</b> are read in your browser. Only the transactions you confirm are saved; the file itself is never uploaded.</li>
      <li><b>Emails and phone alerts</b> are sent only if you switch them on, and you can switch them off at any time.</li>
      <li><b>“This device only”</b> mode keeps everything in this browser and sends nothing to the database.</li>
      <li><b>Check against bots:</b> Cloudflare looks at your browser and IP address as you sign in or create an account, only to tell people from bots.</li>
      <li><b>Your rights:</b> under Kenya's Data Protection Act, 2019 you may see your data, correct it, take a copy, object to its use or have it deleted. You can do all of this from the account menu.</li>
      <li><b>Leaving:</b> <i>Delete my account</i> in the account menu removes your account and everything saved with it, straight away. Export your transactions first if you want a copy.</li>
      <li><b>Backups:</b> up to once a day a copy of accounts, portfolios and settings is saved to the site owner's private Google Drive, in case the database is lost. It never contains passwords. Old copies are deleted, so a deleted account is gone from every backup within three months.</li>
      <li><b>Questions or requests:</b> write to <a href="mailto:ericmk.markets@gmail.com">ericmk.markets@gmail.com</a>.</li>
    </ul>
    <p class="muted tiny">There are no adverts or tracking cookies. Sign-in uses a session that ends when you close the tab. Not investment advice.</p>` };
})();
