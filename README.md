# Market Pulse — live NSE & global markets site

A static website (no server, no laptop needed) that shows:

- **NSE equities**: every counter's live price and % change, top movers, a searchable/sortable table with 60-day trend lines, and a sector heatmap
- **NSE indices & breadth**: NASI, NSE 20/25/10 (end of day from Refinitiv) and an intraday breadth line that builds through the session
- **Sectors**: equal-weighted sector performance
- **Global markets, oil & commodities, crypto**: from the sheet's `Global_*`, `Mkt_Commodities` and `Mkt_Crypto` tabs when they exist, otherwise from free public feeds (Yahoo Finance, CoinGecko)
- **Macro & FX**: CBK rates, inflation and KES exchange rates

Every page shows the time of its latest data (EAT) and each section shows its own "as of" time and source.

## How it works

```
Google Sheet "Live NSE Data v1"  ──┐
Yahoo Finance / CoinGecko (backup) ┼─► GitHub Action (every 5 min in NSE hours,
                                   │    every 15 min otherwise) runs
                                   │    scripts/fetch-data.mjs → site/data/latest.json
                                   └─► GitHub Pages serves site/ to any phone or PC
```

- The sheet ID is stored as a repository **secret**, so it never appears in the public code or website. Only the tabs listed in `scripts/fetch-data.mjs` and `sources.json` are published.
- The page re-checks for a new snapshot every minute and animates any change.
- If a source fails, the last good copy of that section is kept and marked "Stale copy".

## One-time setup (5 minutes)

1. **Add the secret**: repo **Settings → Secrets and variables → Actions → New repository secret**. Name `SHEET_ID`, value = the long ID in the sheet's URL (between `/d/` and `/edit`).
2. **Turn on Pages**: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. **First run**: **Actions → Build data and deploy site → Run workflow**. After ~1 minute the site is live at `https://ericmkmarkets.github.io/nse-market-site/`.

On a phone, open the link and choose "Add to Home Screen" to get an app-style icon.

## Changing things

- Tab names for global/commodities/crypto: edit `sources.json` (`sheetTabs`).
- Backup symbols (Yahoo/CoinGecko): edit `sources.json` (`fallback`).
- Blank 7-day, 30-day, year-to-date and 12-month changes, coins the sheet could not refresh, and the TPEx and BSE 50 closes are filled in by `scripts/gaps.mjs`.
- Look: `DESIGN.md` explains the colours, fonts, photographs and motion. The values are the variables at the top of `site/assets/css/style.css`; movement is in `site/assets/js/motion.js`. Menu entries, their group and photograph are in `SECTIONS` in `site/assets/js/app.js`.

## Notes and limits

- GitHub runs scheduled jobs on a best-effort basis; at busy times a run can be 5-15 minutes late.
- NSE index levels come from Refinitiv at end of day; fundamentals (market cap, P/E, yield) update when the laptop Refinitiv bridge runs.
- Yahoo Finance data is delayed and unofficial; CoinGecko data is shown with attribution as its free plan requires.
- Nothing on the site is investment advice.

## Local test

```
node test/mock-run.mjs /tmp/mock.json   # offline parser test against a simulated sheet
```

## Live feed and news (added Dec 2026)

GitHub's scheduler can run 30-40 minutes late, so the page can also read NSE prices straight from the sheet:

1. In the sheet: Extensions > Apps Script > **+ > Script**, name it `SiteFeed`, paste `apps-script/SiteFeed.gs`, save. Keep every other file (RefBridge.gs keeps its doPost; SiteFeed only adds doGet).
2. Deploy > **New deployment** > type *Web app*, execute as *Me*, access *Anyone* > Deploy > authorise. Copy the web app URL (ends in `/exec`).
3. Repo Settings > Secrets and variables > Actions > New secret `FEED_URL` = that URL. Run the workflow once.

The page then refreshes NSE prices every 30 s. `SiteFeed` only exposes Dashboard status, Raw_Tables ticker prices, Sectors, CBK macro and NSE_Indices; never Portfolio or Watchlist.

News: `data/news.json` is rebuilt by the Action every 5 hours from the feeds listed in `SiteFeed.gs`. The Refresh button asks the Apps Script feed for newer stories (when `FEED_URL` is set).

World map outlines: `node tools/build-world-map.mjs` (see the header for the npm packages) regenerates `site/assets/data/world.json`; countries and stocks live in `sources.json` → `world`.

## Historical prices (added Dec 2026)

The **Historical prices** section shows daily closes, change % and volume for every NSE counter from 4 Jan 2010, with a multi-select filter by industry and stock, a date range, daily/weekly/monthly frequency, and downloads as CSV, Excel (Prices, Summary and About sheets) or PDF. Downloads are sorted by symbol, then date (oldest first).

- Data: the sheet's `Hist_Price`, `Hist_Volume` and `Hist_ChangePct` tabs (LSEG Refinitiv backfill from 2010, then the sheet's daily archive). `scripts/history.mjs` turns them into `site/data/history/index.json` plus one `<SYMBOL>.json` per counter; they are re-read only when the sheet has a new day, otherwise copied from the live site. `HISTORY_FORCE=1` forces a rebuild.
- The page loads a stock's file only when it is selected. The Excel and PDF libraries (SheetJS, jsPDF) load from their CDNs only when those buttons are pressed. PDFs are capped at 20,000 rows (use weekly or monthly for long ranges).

## Risk, screener and performance (added Dec 2026)

`site/assets/js/metrics.js` holds the arithmetic (weekly closes from `data/history/levels.json`, dividends from
`company-actions.json`, NASI and the 91-day T-bill rate), `risk.js` the Risk and Screener sections and the
Performance view of the stock table. Test: `node test/metrics-test.mjs`.

## Turnover, watchlist and explanations (added Dec 2026)

- `scripts/turnover.mjs` writes `data/history/turnover.json`; `site/assets/js/activity.js` draws it under Indices.
  Foreign flows are typed into `scripts/data/foreign-flows.json` from the CMA's quarterly Soundness Report (out about a
  month after each quarter); the build log warns when a quarter is late.
- `site/assets/js/watch.js`: the watchlist and its notes, in `localStorage` when signed out and in the profile's
  `aliases.__watch` when signed in.
- `site/assets/js/explain.js`: the small "i" beside measures. Add a term to `TERMS`; it is matched on the visible label.

## Yearly results on the company page (added Dec 2026)

- A stock's popup shows the last three financial years and its full page five: revenue, profit after tax, earnings per
  share, return on equity, total equity and a link to each report. Code: `site/assets/js/results.js`.
- The figures are typed in by hand in `site/assets/data/financials.json`, one line per year: `[year, revenue, profit,
  earnings per share, total equity]`, plus the opening equity when the report restated it. `null` means not given.
  `unit` is what the money figures are counted in (1000 = thousands). Each figure was looked up in that year's report and
  compared with the prior-year column of the next one.
- To add a year: read the group columns (profit for the whole group, total equity with minority interests; banks print
  those on a separate line, so add them), add the line, and run `node test/results-test.mjs`. It fails when profit and
  earnings per share no longer point to a similar number of shares, the usual sign of a wrong unit or column.
- Most companies report between February and April (December year ends) and in July to October (March and June year ends).
- No ratio here uses the share price; valuation is a later step.

## Data overview popup (added Dec 2026)

Right-click (mouse), press and hold (touch) or Enter (keyboard) on any price opens its chart, highs and lows, key
figures and past values; "Full screen" expands it inside the site. Shift + right-click keeps the browser's menu.
- Page: `site/assets/js/overview.js` + `overview.css`. An element opens the popup when it has `data-ov="<ref>"`
  (list of refs at the top of the file); `app.js` writes them with `ov(ref)`.
- Data: NSE stocks use `site/data/history/`; everything else `site/data/assets/`, built by `scripts/assets.mjs`
  twice a day from the sheet (`Mkt_History`, `Global_Index_History`, `Hist_Macro`, `Hist_World`, `Hist_CBK_FX`,
  `Hist_NSE_Index`), then Yahoo and the CBK API for what is missing. Every run merges into the published files.
  `ASSETS_FORCE=1` forces a rebuild.
- Sectors have their own page in the popup (`site/assets/js/sectors.js`): summary, comparison chart and tables, by
  period and by year. It reads `site/data/history/levels.json`, split-adjusted prices of all stocks in one small file
  (`scripts/levels.mjs`). Averages are equal amounts held from the start of the period.
- Sheet store: `apps-script/HistoryStore.gs` fills the last three tabs. Setup: Extensions > Apps Script > + > Script,
  name it `HistoryStore`, paste the file, save, choose `historyInstall`, Run. The site works without it.

## Personal portfolio (added Dec 2026)

"My portfolio" (top bar and menu) opens a private view: sign in or create an account, then
upload a broker client statement (AIB-AXYS CSV, or the Market Pulse template for any other
broker such as Ziidi) or enter deposits, buys, sells, dividends, fees and withdrawals by hand.
It shows overall value, all-time and today's gain, invested vs current value, holdings with
P/L in KES and %, realised P/L per sale, fees, allocation and a value-over-time chart.

- Code: `site/assets/js/pf-core.js` (parsing + average-cost maths, tested by
  `node test/portfolio-test.mjs`), `site/assets/js/portfolio.js` (UI), `site/assets/css/portfolio.css`.
- Accounts: Supabase, see `supabase/README.md` for the one-time setup. Without it the page
  runs in "this device only" mode.
- Ziidi Trader has no statement to download, so its My Trades screen is read from screenshots:
  `site/assets/js/shot.js` finds the words on the device with Tesseract (`site/assets/vendor/ocr/`, 7 MB, loaded only
  when a picture is chosen; Apache 2.0) and `site/assets/js/shot-core.js` turns them into trades. The screen shows no
  year: it follows from the order of the list, the date of the picture and the market price of the day. Every line is
  shown for checking first. A trade gets the same reference each time, so overlapping screenshots add nothing twice.
  Test: `node test/shot-test.mjs` (made-up trades).
- US shares (Hisa, PandaPanda) are stored as `US:AAPL`, in shillings, with the dollar price and the rate in the note
  (`USD 260 × 129.5`). `scripts/us.mjs` writes their prices to `data/us.json` (Yahoo, two years, about 100 names; add
  one to `US_LIST`). In the template CSV put `USD` in `currency` and the rate paid in `rate`; without a rate the Central
  Bank's for that day is used. A US share split has to be entered by editing the shares and the price of the old buys.
- Never commit a real client statement or screenshot: the test uses the made-up `test/fixtures/sample-axys-statement.csv`.

## Refresh timer (added Dec 2026)

GitHub drops most scheduled runs when it is busy (gaps of up to 3 hours were seen overnight), so a
free Cloudflare Worker (`workers/refresh-timer/`) starts the deploy workflow on a steady clock:
every 5 minutes 09:00–15:59 EAT on weekdays, every 15 minutes otherwise. Timer runs pass
`source=timer` and skip the Cloudflare deploy steps. The GitHub schedule stays on as a backup.

The workflow deploys the Worker itself once these are in place:

1. **GitHub token for the timer.** GitHub > Settings > Developer settings > Fine-grained tokens >
   Generate new token. Repository access: only `nse-market-site`. Permissions: **Actions: Read and
   write** (nothing else). Expiry: up to 1 year (set a reminder). Copy it.
2. Repo > Settings > Secrets and variables > Actions > New repository secret:
   `GH_DISPATCH_TOKEN` = the token.
3. **Cloudflare token permission.** The existing `CLOUDFLARE_API_TOKEN` must also allow
   *Account > Workers Scripts > Edit* (Cloudflare > My Profile > API Tokens > edit the token,
   add that permission, or make a new token with *Cloudflare Pages: Edit* + *Workers Scripts:
   Edit* and replace the secret).
4. Actions > Build data and deploy site > Run workflow. The run's annotations say
   "Refresh timer: Worker nse-market-refresh deployed" (or what is missing).

Check: Cloudflare > Workers & Pages > nse-market-refresh > Settings > Triggers shows three cron
triggers, and the Actions list fills with `workflow_dispatch` runs every 5–15 minutes.

## Fixed income and CBK macro (added Dec 2026)

`scripts/cbk.mjs` reads the Central Bank of Kenya's statistics tables (T-bill auctions, Treasury
bond auctions, CBR, inflation, commercial bank rates, remittances, quarterly GDP, trade) through
the public endpoint the CBK site itself uses. The CBK *pages* answer cloud servers with a firewall
challenge (HTTP 307), which is why the old home-page scrape failed on every build; the endpoint
does not. The site shows them in the **Fixed income** section (T-bills, yield curve, bond
auctions) and **Macro & FX** (grouped cards with history).

Bond auctions: `scripts/auctions.mjs` reads CBK's two notice lists (prospectuses, table 16333;
results, table 16337) from the same endpoint, then the PDF behind each new row (`pdftotext`; a
runner installs it only when a new PDF appears). It covers primary, switch, tap and buyback sales
since January 2025. Parsed notices are committed in `scripts/data/bond-docs.json` and carried
forward in `site/data/bond-docs.json`. The list is `sections.fixedIncome.auctions` in
`latest.json`; each `id` (`type:bonds:settlement month`) stays the same from announcement to
result. Rebuild the committed set with `node scripts/auctions.mjs --seed`; test the parsers with
`node test/auctions-test.mjs`. Accepted amounts are at cost, as in CBK's result notices.

Calculator, coming auctions and coupon dates: `site/assets/js/bond-core.js` (arithmetic, no page access) and
`fixed-tools.js` (page). `scripts/bond-list.mjs` puts every running bond, its coupon and maturity into
`sections.fixedIncome.list`; `--seed` rebuilds `scripts/data/bonds.json`. Infrastructure bonds that repay early
are listed by hand in `PARTS` there, from their prospectuses. `node test/bond-core-test.mjs` holds the
arithmetic to CBK's published auction prices.

Bond trades: `scripts/bond-trades.mjs` reads CBK's table of exchange-traded bonds (36025, one row per
trade, published a few days late) and keeps the last 10 trading days as one line per bond, with yields
weighted by face value, in `sections.fixedIncome.trades`. The yield curve uses bonds with at least
KES 10 m of trades. Test: `node test/bond-trades-test.mjs`.

Backup and FX list: `apps-script/CbkFeeds.gs` writes the same data into the sheet (tabs
`CBK_TBills`, `CBK_Bonds`, `CBK_CBR`, `CBK_Inflation`, `CBK_BankRates`, `CBK_Remittances`,
`CBK_GDP`, `CBK_Trade`, `CBK_FX`) from Google's servers every 6 hours. The build reads `CBK_FX`
(all CBK indicative rates) always, and the other tabs only if its own CBK request fails.
Setup: Extensions > Apps Script > + > Script, name it `CbkFeeds`, paste the file, save, choose
`cbkInstallTrigger` and press Run once (allow access).

## Tables and logos

`site/assets/js/tables.js` makes every `table.data` sortable (click a header: dates oldest first,
names A–Z, numbers largest first; click again to reverse) and collapses tables longer than 10
rows behind a "Show all" button. `site/assets/js/logos.js` maps NSE tickers to company websites
for logos (initials when there is none); fix a company there.

## Price history store

The long price history lives in its own Google Sheet, "Market Pulse - Price History" (owner ericmk.markets), one worksheet per
data type, with a Catalogue worksheet that names the source of every series. Its script is `apps-script/HistoryVault.gs`: it updates
the sheet after each market close and serves it to the build as JSON (`scripts/vault.mjs`).

- Repo secret `HISTORY_URL` = the script's web app address (ends in `/exec`). Without it the build uses the live sheet, Yahoo and CBK.
- `sources.json` > `"hideHistoryFrom": ["Refinitiv"]` takes every imported Refinitiv value off the site at the next build.

## Trade archive

`apps-script/TapeArchive.gs` runs in the live sheet's script project, at about 22:00 EAT. It copies each finished month of the
trade-by-trade tab to a spreadsheet of its own and compares the two; `test/tape-archive-test.mjs` tests it. It removes nothing
from the live tab until the owner has allowed it once (`tapeAllowClearing`), and then only checked months that ended 45 days ago.

## Without a connection

`site/sw.js` always asks the network first. When there is no connection it answers with the last saved page and prices, and the page
says so. History files and accounts are not saved. Raise the number in `SHELL` if what is saved has to be thrown away.
