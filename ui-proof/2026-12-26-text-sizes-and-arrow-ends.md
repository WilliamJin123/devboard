---
title: "Text sizes and arrow ends"
covers:
  - app/frontend/src/App.tsx 99c0cdf4ec65f784803166760eab5f9312f6d780
  - app/frontend/src/SelectionBar.tsx 76f675bb03264a5a6ba61105a929ef706f00b5d5
  - app/frontend/src/StrokeWidth.tsx 3cd3a5374c298557e48b9a936c800a5e11af72d6
  - app/frontend/src/ArrowEnds.tsx 2b402862ee63af90499b47ee5a2793ec0500b125
  - app/frontend/src/Slide.tsx 1b5d5b904478b811c61323db6d28268e3bf0420b
  - app/frontend/src/TextSize.tsx 780b990c2224aae93f45608b1b66f6c7828c91d7
  - app/frontend/src/edits.ts 4ef45b919f58c7060a7ba9abf1debe57c4d24d0b
  - app/frontend/src/icons.ts ad8175f9633e247bd1126db688fb797842da13fd
  - app/frontend/src/letters.ts 7e5e4a9acced1ba43f4d6622bc81e8206b2b998b
  - app/frontend/src/tune.ts 7c32dce3656185cf1c42d4075461fbf40fbfb7b1
  - app/frontend/src/useCanvas.ts b007c958b13aea910852292e2cfe4924573e2817
  - app/frontend/src/ends.ts fcbbfbcb75828da8ac56772a77380981bf280bd7
  - app/frontend/src/keys.ts bf36b85da9b22eb638a5ac30b931aeb60ef50477
  - app/frontend/src/look.css 5239d8075c7a32909b00c5b944ddbda6739230c7
  - app/frontend/src/notebook.css 710cbc41a82bd8b0b410b8e89f67924c888697a5
  - app/frontend/src/utils/scene.ts 1c62ac872133a17f5c14328b919de977ee0723ce
---

William, 12-26: text font changes "better and easier to do more", "preset sizes like title subheading", more ends for arrows, "make sure your change slots into the existing UI cleanly". WA-1888, WA-1889.

## Precedent

Google Docs and Notion: text styles by name. Figma and Lucidchart: an arrow's ends as pictures, one list for each side. The panel, its tints and its tiles are the ones the line width had.

## Ranking

Text: the style, the exact size, then font and colour. Arrows: the pair, which side, its end, then the line.

## States

Shots: `~/Pictures/ui-proof/devboard/text-and-arrows/<name>-<look>-<phone|side|ipad>.png`, WebKit, both looks: 390 x 844, 844 x 390, 1180 x 820.

| State | Next | Motion | Shot |
|---|---|---|---|
| Words picked, panel open | a style, a size | the pick tints 150 ms; the words follow the slider 1:1 | `text-one` |
| The size on the bar opens a menu | a style, a typed size | the menu's own | `text-menu` |
| Words of two sizes: "Mixed" | one size | none: text in place | `text-mixed`, `text-mixedbar` |
| Arrow picked, its end | another end, a swap | the pick tints 150 ms | `arrow-one` |
| Its start | the end | the pictures turn round at once: used often | `arrow-start` |
| Arrows that differ: "Mixed", nothing marked | the same ends | none | `arrow-mixed` |
| Sideways phone: the panel sits under the toolbar, the bar hides | closed | as before | `*-side` |
| Phone: the panel scrolls, the pager is hidden | closed | the pager fades | `*-phone` |

## Worst case

Size 300, the most one may type: `text-most`. The box holds it, the slider stands at its end (96), `+` is off. The longest style name, "Subheading", fits at 390 wide. The longest ends (`zero or many` both sides) fit their tiles.

## Transitions

Sampled per frame in WebKit: background and colour only on the tiles; no jump.

## Checks

box-fit: read by eye, nothing overlaps. tells: 21 FAIL, 20 before; the new one is `100vw` on the phone's panel, on a page with no scrollbar: false alarm. The rest are judged in `2026-12-25-chapters-and-page-slider.md`.

Node: MCP, local bind, render, state, durable state, boards, shapes, handwriting, the door (API, page, old), offline in both browsers: pass. Browser specs in Chromium and WebKit: colors, finger, palm, shapes, shelf, snap, text, write, ends: pass (the finger drag runs in Chromium only). After the last edit, a wider size button and its place, only finger, text and ends ran again. Gates and build: clean.

`+` and `-` now go one point at a time; they went to the next of 11 fixed sizes. Four `finger` tests expected the old jump and now expect this one. The same spec caught a size button under 44 px; fixed. With everything run at once, load 92, three node checks and one shelf test failed; alone they pass.

## Review

A Sonnet reader with no view of mine made seven points.

- Fixed: "–" for things that differ, now "Mixed"; Start and End were hard to tell apart; the space over them; styles that wrapped unevenly; the bar over the words lay on the sideways panel.
- Kept: the phone's bar has two rows, so each button stays thumb size. The size menu takes the keyboard only with a mouse, so on a touch screen no keyboard covers the page.

## Notes

- An arrow with no ends got an arrowhead in the saved `.excalidraw` file and the share link (`expand-elements.ts`). Older than this work; fixed, with a test.
- After a mouse click in the panel, Chrome sent ⌘Z to the button, not the page. Fixed in `keys.ts`; also older.
- No real iPad has shown it yet.
