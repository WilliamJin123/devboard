---
title: The shape picker: twelve at hand, 102 in a panel with the icons, words on a shape (WA-1880)
covers:
  - app/frontend/src/App.tsx 90b577d168b6bae625c87c94d27cded35c3cbe24
  - app/frontend/src/PickTile.tsx 5296ed6564fb97c5195fa621af4ff602efcc8bb6
  - app/frontend/src/ShapeArt.tsx 45b1f36b46f618246bae022352baabdc89b2856a
  - app/frontend/src/ShapeLabel.tsx 304e4d7ba3f627b2f53dc8a9b0e75a260d93fa61
  - app/frontend/src/ShapePanel.tsx 716ab25d71b740651636148dd68e295740bd427a
  - app/frontend/src/Tools.tsx 8ef16188d963983e12521873d2806c1ecc84e335
  - app/frontend/src/Touch.tsx 6338d6b1047d9820e9721d28b6759152a153dcc6
  - app/frontend/src/hand.ts 8b8ab6a59326627eb19d49c3eb3828429ae37a69
  - app/frontend/src/icons.ts 6aac165d1ada8c1a890d0d0142fcd5ff8befad43
  - app/frontend/src/look.css ab6b18177b95f4e9dabfee46de05e6b1a8044ebe
  - app/frontend/src/notebook.css ba08db3cf8589fbeb355c3557db0724c5b511937
  - app/frontend/src/place.ts 11902dc506bc2b1679d423ffa32b349dbb7484e3
  - app/frontend/src/shapes.ts f647049dc727275a5ac6234f9ae52e130a4d0394
  - app/frontend/src/tune.ts 2588f50b081fa3af2474ce586faac843ed17585b
  - app/frontend/src/useCanvas.ts 6443ac6db5fe0b7590a9d4f690100bfa62d886a4
---

## Precedent

Freeform's shape menu (a grid under the button, then the whole library). FigJam and Google Drawings: shapes by group with one search, and a panel that stays open.

## Ranking

A tile: the picture, then its name. The panel: search, Shapes or Icons, the group, the tiles.

## States

Shots: `~/Pictures/ui-proof/devboard/shape-picker/<state>-<width>.png`. 1180 and 390 light, 820 and 1280 dark; 1180, 820 and 390 by touch.

| State | Next | Motion | Shot |
|---|---|---|---|
| Menu: four draw tools, twelve shapes | a tool, a shape placed, the panel | scale and blur from the button, 170 ms | `1-menu-*` |
| A shape placed, picked, in a free spot | drag, words, color, delete | instant: it shows where the tap is answered. A full view glides to the free spot, 280 ms | `2-placed-*` |
| Panel | placed (it stays open), search, icons, closed | from the right 240 ms; on a phone from below, the tools fade out | `3-panel-*`, `4-more-*` |
| Search over both lists | placed, no hit | instant: it follows the keys | `5-search-*` |
| No hit | search | instant | `6-none-*` |
| Icons | placed | background of the tab, 150 ms | `7-icons-*` |
| Typing the words | done | Excalidraw's own | `e1-*` |
| Words done: the shape grew down | color, drag | instant, in the frame the editor closes | `e2-*`, `e5-1180` |
| A tile being dragged | placed | follows the pointer | `e4-*` |

All 102 drawings: `shapes-all.png` (`node app/scripts/shape-sheet.mjs`).

## Worst case

A page with no free spot in sight (`2-placed-390`, `4-more-390`), a three-line name, a long single word that widens its shape, an arrow tied to a shape that grows, a pack that did not load (the spec's server has none).

## Checks

box-fit: read by eye in each shot; names cut at two lines on purpose. tells: 2 of the FAILs were new (loose colours), fixed; the rest are those of `2026-12-22-ipad-notebooks.md`. Specs: `app/tests/browser/shapes.spec.mjs`. It caught a white page in Chrome: an effect returned the promise of `scrollTo`.

## Review

Fresh-eye review, 12 rows. Fixed: a shape under the phone's page control, the missing ink ring, tiny marks on tiles, words on the database's lid, cut chips (they fade), the line tool's icon, numbered pack drawings (last in a search), and the desktop, warehouse, gateway, archive and stacked drawings. Pushed back: brand icons in dark (a tile shows what lands on the dark page), the bucket (it matches his diagram style), icons with their name twice (in the pack's art), rows from the last shape (the free spot nearest the middle keeps them in sight).

## Not checked

A real iPad: the Pencil on a tile, a double tap with a finger. Shots were taken in WebKit with touch.
