/* Market Pulse: the privacy note and the terms of use (wording approved by the owner on 2 Jan 2027; change the date in it when it changes).
   The privacy note is one text for the privacy page (footer) and the sign-in window (portfolio.js).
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
    <p class="muted tiny">There are no adverts or tracking cookies. Sign-in uses a session that ends when you close the tab. Not investment advice.</p>`, terms: `<p>Market Pulse is a free website about the Nairobi market. By using it you agree to these terms.</p>
    <p><b>Information, not advice.</b> Prices, figures, rankings and alerts are for information and study. They are not investment advice or an offer to buy or sell, and they do not take account of your circumstances. Market Pulse is not a stockbroker, investment adviser or fund manager, and is not licensed by the Capital Markets Authority. Speak to a licensed adviser before you invest.</p>
    <p><b>Figures can be wrong or late.</b> They come from other sources, named at the foot of the page, and can be delayed, incomplete or mistaken. Check the price with your broker before you trade.</p>
    <p><b>Your portfolio.</b> Values, profits, fees and dividends are worked out from what you enter or upload. They are estimates. Your broker's statement and your CDSC account are the record of what you own.</p>
    <p><b>Your account.</b> You must be 18 or older to open one. Keep your password to yourself, and use only your own information. You can delete your account at any time from the account menu. An account used to harm the site or other people can be closed.</p>
    <p><b>Alerts and emails.</b> They can arrive late or not at all. Do not rely on them alone for a decision about money.</p>
    <p><b>Fair use.</b> You may read, share and quote the site for personal use and study. Do not copy its data in bulk, sell it, overload the site or try to get into other people's accounts. Market data and company documents belong to their owners.</p>
    <p><b>No guarantee.</b> The site is provided as it is. Parts of it may change, stop working or close. As far as Kenyan law allows, the site's owner is not responsible for losses that come from using the site or from being unable to use it.</p>
    <p><b>Your data.</b> <a href="#privacy" data-target="privacy">How your data is kept</a> explains what is stored, where, and your rights.</p>
    <p><b>Changes and law.</b> If these terms change, this page will show the new date. The laws of Kenya apply.</p>
    <p><b>Questions.</b> Write to <a href="mailto:ericmk.markets@gmail.com">ericmk.markets@gmail.com</a>.</p>
    <p>Last changed: 2 January 2027.</p>` };
})();
