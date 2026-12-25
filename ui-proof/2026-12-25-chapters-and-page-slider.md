---
title: "Chapters, moving pages, and a page slider"
covers:
  - app/frontend/src/App.tsx 19ac745d084e1abd9c34f08aae6b29841e04ad59
  - app/frontend/src/Bar.tsx ce51e963f2689b15f536cae10badfb344b2819a7
  - app/frontend/src/Book.tsx 80562f8fc40bf7e83e85931ea1823b1eb01346cd
  - app/frontend/src/Deleted.tsx 6a7f604fded822ecc499a47601bb86103ea8310c
  - app/frontend/src/Library.tsx 71207110a9f6faf9d28a34298cc10c5d84bfbb11
  - app/frontend/src/NewName.tsx 755b72aeac6672709401109be14daebdc47cc849
  - app/frontend/src/NodeMenu.tsx d644e5f3180777e140290a69a731dbdf6ef9c98a
  - app/frontend/src/Outline.tsx 2758e454a5182bec082a753b2fb36e400a793731
  - app/frontend/src/Pager.tsx bd149ed0f70db796cd3c12f3c7fb95a98d75f288
  - app/frontend/src/Side.tsx 2141ab58ca4849f2c3c2b9d37633aa2005b8987f
  - app/frontend/src/Tile.tsx 914a457c746d6683fc69df44009ae6fced29dde3
  - app/frontend/src/Toasts.tsx 1b6e7203546413c6454b6db2e38fb3962c2ea7c1
  - app/frontend/src/Turn.tsx d8508f44ceca19e441e1e88673d7a471355c0c8d
  - app/frontend/src/aboveKeyboard.ts 3f41798a2b6df5eacdd699429f9fbdc9e7b2e98c
  - app/frontend/src/board.ts 245cfc22eab2852027cacfdd2279498715b35d8b
  - app/frontend/src/folds.ts 5a0e11c006c08997a9d33ea52f70120edf14e5ac
  - app/frontend/src/icons.ts 4cf3e710759423b3b0d8e24b6cf47af43e9744b9
  - app/frontend/src/look.css e7544eca58fb8816a71524c94a32ed1154cae1cd
  - app/frontend/src/motion.ts 432abee845d677763a94a71c97e6a51a3c886551
  - app/frontend/src/names.ts a8075f028839a845bc3c8d947b0fe6197d92cd5c
  - app/frontend/src/naming.tsx eeea3ad6febf6d9e4b855b0a97d0740b992a157d
  - app/frontend/src/notebook.css 5d3f4f69cf00aaeef383edd8c92c203d40e188f7
  - app/frontend/src/pages.ts cc6add3039509c09f0a375f2abb5ecc179f3dc6f
  - app/frontend/src/shelf-drag.tsx 1cbdc6572e07fba2ab65d5158d885698a17ee51c
  - app/frontend/src/toast.ts 0ffbbd802bdb4d006b89f1f1cff168b635add7df
  - app/frontend/src/useScene.ts 4e74f659f22f943e5a9113bf9c7a21ffbc2d8963
---

## Precedent

Covers and the page strip: Goodnotes and Notability. Contents: Goodnotes outlines and Apple Books. The page slider: Apple Books and Kindle. Moving things: iPad Files and Notion.

## Ranking

A shelf: the cover or thumbnail, the name, then the count or date. Contents: the chapter, its pages, then the number. The slider: the page number while it moves. Everything else is a menu.

## States

Shots: `~/Pictures/ui-proof/devboard/chapters/<set>-<width>-<look>-<state>.png`, WebKit with touch. Sets: `tour` (a normal library), `more` (the rarer states), `worst`. 390 and 820 light, 1180 dark.

| State | Next | Motion | Shot |
|---|---|---|---|
| The library, a notebook, a chapter | any shelf | fades with a 4 px blur | `tour-*-01-top`, `-02-book`, `more-*-09-chapter`, `-10-subchapter` |
| Contents | a page, or folded | the switch fades; a fold slides 240 ms | `tour-*-03-contents` |
| Arrange by, Select | a new order with Undo; picking | the menu's own | `tour-*-04-menu` |
| Several picked | moved, deleted, done | the bar rises, leaves the same way | `tour-*-05-select`, `-06-move` |
| Held for a drag | dropped, or back with Escape | the copy follows 1:1; the others slide 240 ms | `shelf.spec` |
| Held still over a closed one | it opens after 700 ms | the shelf's own change | `shelf.spec` |
| Moved | Undo, or Open | toast, 220 ms | `more-*-14-moved-toast`, `-15-toast-open` |
| Strip, pictures and contents | a page | rises; the two views cross-fade | `tour-*-09-strip`, `-12-strip-contents` |
| Slider in hand | the page opens on the lift | 1:1 | `tour-*-10-slide` |
| Jumped | back to the old page | the way back fades in, its place is kept | `tour-*-11-slid` |
| New page, new chapter: name it | named, or left as it is | the field rises 170 ms, leaves the same way | `tour-*-13-new`, `more-*-07-new-chapter` |
| Empty notebook, empty chapter | New page | fades | `more-*-06-empty-book`, `-08-empty-chapter` |
| Found, not found, Starred, nothing starred | cleared | fades | `more-*-01` to `-05` |
| Narrow (390) | wide | none: a resize | `*-390-*` |

## Worst case

`ui-rig.mjs worst`: long names, unbroken names, one-letter names, chapters 4 deep, a long notebook. Shot at 390 light and 1180 dark.

On an empty page, New page answers "This page is still empty" and makes nothing: as designed.

## Checks

box-fit: read by eye, all 97 shots on contact sheets and the tightest at full size. No overlap and nothing cut off by accident. The name field was measured above the keyboard in the iPad simulator, upright and turned.

tells: 19 FAIL, no fixes, each a false alarm or older than this work:

- `look.css` 75, 76, 80, 81: Excalidraw's own colour variables, set to our palette. 121 (two): the colour wheel, which shows every hue. 148: a mask, never seen.
- `look.css` 28: the page itself never scrolls; each sticky part is in a scroller of its own.
- `look.css` 33, `notebook.css` 135: a dimmed button also has the `disabled` attribute and no pointer cursor.
- `notebook.css` 44, 160: a hairline shadow and the scrim, the same in both looks.
- `notebook.css` 118, 163: popups that only exist once a script opens them.
- `notebook.css` 148, 419, 420, 422: `100vw` on a page with no scrollbar.
- `notebook.css` 376: the field for a sign-in code, which is in capitals.

Browser specs: colors, finger, palm, shapes, shelf (new, 12 tests), snap, text and write pass in Chromium and WebKit; the finger drag runs in Chromium only. Node: MCP, local bind, render, state, durable state, boards, shapes, handwriting, the door (API, page, move), offline in both browsers. Lint, types, file size and build are clean. `scene-reload` fails 21 of 21, and the same 21 on the live build from before this work (WA-1579).

Motion: each new one sampled per frame in WebKit. Opacity, blur and transform only, under 300 ms, ease-out; leaves the way it came; Reduce Motion keeps the fade and drops the move and the blur. The side padding of the library eases when the keyboard comes: a layout change on purpose, seldom. Approve.

## Review

A fresh reader of the shots made 15 points. Fixed: the "First page" button, the name field under the tools at 820, a card over the strip, the pile of an empty chapter, long paths, thumbnails in Select, Starred and Deleted on a phone. Kept: indents, wrapped names, the width of the contents, chapter numbers.

A fresh reader of the code found 13 faults, all fixed. The worst: a press in a menu could start a drag; an arrangement made offline could pull back a page moved elsewhere; a restored chapter could land too deep.

## Not checked

No real iPad or finger has tried this; the simulator did the keyboard. The finger drag is not tested in WebKit.
