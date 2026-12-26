---
title: "The pager shows the chapter and how far along"
covers:
  - app/frontend/src/Pager.tsx 8d9d1117442ad1c448baa472dc315db0cb734e2d
  - app/frontend/src/look.css 0c4c8abef85db4f00c98d2c98cb59ee06554bc26
  - app/frontend/src/notebook.css 36ce9ac66fc0c23eae68778d00cbbb3de29b9937
  - app/frontend/src/tune.ts 7424301af26b53ec71e20196887e5538fc636b9e
---

William, 12-26, on `‹ 14 / 16 ›`: "this doesn't seem adequate to represent chapters and progress".

## Precedent

YouTube's chapter bar: a piece per chapter, a gap between. Kindle: the chapter's name and the page count.

## Ranking

The page number, the chapter, how far along, then the arrows.

## States

Shots: `~/Pictures/ui-proof/devboard/pager/<set>-<width>-<look>-<n>.png`, WebKit. `real` is a copy of his notebooks.

| State | Next | Motion | Shot |
|---|---|---|---|
| In a chapter | another page | the fill slides 240 ms | `real-1180-dark-0`, `real-1180-dark-1`, `shelf-390-light-0` |
| Over a chapter's edge | the next piece fills | the name fades from a 2 px blur, 180 ms | sampled per frame |
| Before the first chapter: the notebook's name | a chapter | the same | read, not kept |
| No chapters: the count over one bar | another page | the fill slides | `shelf-390-light-1` |
| One page: no bar | a second page | the bar appears with the new page: instant, seldom | none |
| Last page: the arrow is a plus | a new page | the icon swaps, as before | `shelf-390-light-1` |
| Open: the strip above, gaps in its slider too | a page | as before | `real-1180-dark-strip`, `shelf-390-light-strip`, `many-1180-dark-strip`, `slider` |

## Worst case

40 chapters turned the bar into a row of crumbs. Over 16 (`PIECES` in `tune.ts`) it has three pieces: what is before, this chapter (24 px at least), what is after. `many-1180-dark-0`, `long-1180-dark-0`, `long-320-light-0`. The slider drops its gaps there too. A long name is cut at the count, as in the header; the strip shows it whole. 320 px wide: fits.

## Transitions

Turning over a chapter's edge, both ways, sampled per frame in WebKit: only `transform`, opacity and blur move, no jump, and the pager keeps its width, so the arrows stay under the finger. Reduce Motion keeps the fade. The three-piece bar was not sampled.

## Checks

box-fit: read by eye, nothing overlaps. tells: 20 FAIL, 19 before this change; the new one is `100vw` in `notebook.css`, on a page with no scrollbar: false alarm. The rest are judged in `2026-12-25-chapters-and-page-slider.md`.

`shelf.spec`: 13 tests in Chromium, 12 in WebKit (the finger drag runs in Chromium only), one new: name, fill and arrow place. Door page and offline (WebKit): pass. Gates and build: clean.

## Review

A Sonnet reader with no view of mine made six points on the first shots.

- Fixed: with many chapters this one shrank to a sliver; the slider turned to crumbs too; the slider's knob was too dark in the dark look; the empty track was too faint.
- Kept: the chapter name stays strong, as chapters were his complaint. The pill shows the open page while the slider moves, as the page opens on the lift.

## Notes

`shelf.spec`'s "goes in; Undo and Open" failed once: the test measured a tile that was still sliding. It now waits until the tile is still.

No real iPad has shown it yet.
