# Market Pulse design

A market page for one reader at a time, on a laptop or a phone. Side menu, one section on screen, tab-shaped cards. Charcoal, cream and one orange, with photographs of Nairobi and of the things being traded.

Values live in `site/assets/css/style.css` (top of the file). Use the variable, never the raw colour.

## Colour

| Role | Variable | Dark (default) | Light |
|---|---|---|---|
| Page | `--bg` | #0E0E0F | #FCFAF6 |
| Panels | `--panel`, `--panel-2` | #17171A, #1D1D21 | #F6F1E8, #F3EDE2 |
| Lines | `--line` | #2E2D31 | #DDD2BF |
| Text, quiet text | `--text`, `--muted` | #F3EDE2, #9F978B | #17171A, #6A6359 |
| The one main button | `--accent` with `--on-accent` text | #FF6B1A | #D9520B |
| Selected tab, switch or filter | `--sel` with a `--sel-line` outline | #36353A, #6E6A64 | #FFFFFF, #8C8474 |
| Links and orange text | `--accent-text` | #FF7F38 | #B8430A |
| Rising, falling | `--up`, `--down` | #3FB68B, #EE6A62 | #17704A, #B8322A |

- Green and red mean up and down in price, nothing else. Interest rates, yields and inflation keep the text colour: a higher rate is not good news. The small trend lines are neutral too, because they cover weeks and the figure beside them only the day.
- Solid orange marks the single thing to press next (`.pf-btn`, `.pill-btn.main`), at most one in view per window or form. What is already chosen takes the quiet `.on` style; the open page in the menu has an orange edge and icon.
- The state of the market is always in words ("Closed" on phones, "NSE closed" on laptops) beside its dot. Closed is a grey ring, never red.
- The menu stays charcoal in both themes.
- Board blocks: `orange` (NASI), `cream` (breadth), `brass` (shilling), `photo` (world markets). All carry a photograph; on the first three it shows through the colour on the right, behind dark ink.
- Heat map: four steps each way, split at 1%, 3% and 5% (`--hu1` to `--hu4`, `--hd1` to `--hd4`). Unchanged is neutral grey, suspended is black. The PDF uses the light set. Suspended counters come from the S in the "Trading status" column of the NSE price list (`suspendedNow` in `scripts/pricelist.mjs`).
- Charts use `--c1` to `--c8` in that order. Both sets were checked for colour-blind separation; run the check again before changing one.

## Type

| Use | Face | Variable |
|---|---|---|
| Headline, page titles, board and portfolio figures | Playfair Display 600 | `--display` |
| Titles inside a page, news headlines, popup titles | Libre Baskerville 700 | `--title` |
| Menu, buttons, reading text | Lora | `--text-face` |
| Tables, quote rows, popups, portfolio cards, charts | Roboto | `--ui` |

Playfair has thin strokes that break up below about 20 px, so it is kept for large sizes; Libre Baskerville is sturdier and takes the small titles. Playfair needs `font-variant-numeric: lining-nums`, or its figures drop below the line.

## Photographs

Files are in `site/assets/img/photos` (Pexels, stored with the site) at 1600, 800 and 400 px. Every section names one in `SECTIONS` (`img`). It sits behind the title and fades into the page. Text on a photograph must keep 4.5:1 contrast, 3:1 for titles, in both themes and on phones.

## Shape and spacing

Every quote, rate or index has its own card (`.card` in `.cards`), read top to bottom: name, value, change, trend, small print. A click or a tap on any figure opens its details (as do right-click and press and hold). A price that is more than one trading day behind the others says so on a brass label. Nothing sits beside the name on a laptop, so long names never squeeze. The menu carries no figures.

Cards 14 px radius, controls 6 px, board blocks 12 px with a tab on the top left. Shadows only on things that float (popups, menus). Page width 1200 px.

Company documents (`.doc`) are cards of three across, grouped under the company: icon in a tinted square, title, period, date, line, Download. On phones each becomes a row with the icon on the left and the download arrow on the right. The month calendar marks kinds of event by shape as well as colour (square, dot, ring) and turns into a list by day below 820 px.

## Loading

A page that waits for its file shows its own outline (`site/assets/js/skel.js`), not the word Loading. Give a new section a shape there that matches what it draws.

## Addresses

`#section` opens a page and `#equities/SCOM` opens a share's popup over the stocks page (`overview.js`). Alerts and the Copy link button use the second form. Close and Back return to the page below.

## Motion

`site/assets/js/motion.js`. Blocks rise into place the first time they are scrolled to, lines draw left to right, bars grow from zero, the popup grows out of the item pressed and its full-screen view opens outwards; on phones it slides up. A data refresh never replays anything. Everything is off when the device asks for reduced motion.
