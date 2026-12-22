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
| Selected item, main button | `--accent` with `--on-accent` text | #FF6B1A | #D9520B |
| Links and orange text | `--accent-text` | #FF7F38 | #B8430A |
| Rising, falling | `--up`, `--down` | #3FB68B, #EE6A62 | #17704A, #B8322A |

- Green and red mean up and down, nothing else.
- The menu stays charcoal in both themes.
- Board blocks: `orange` (NASI), `cream` (breadth), `brass` (shilling), `photo` (world markets). Dark ink on the first three, cream on photographs.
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

Cards 14 px radius, controls 6 px, board blocks 12 px with a tab on the top left. Shadows only on things that float (popups, menus). Page width 1200 px.

## Motion

`site/assets/js/motion.js`. Blocks rise into place the first time they are scrolled to, lines draw left to right, bars grow from zero, the popup grows out of the item pressed and its full-screen view opens outwards; on phones it slides up. A data refresh never replays anything. Everything is off when the device asks for reduced motion.
