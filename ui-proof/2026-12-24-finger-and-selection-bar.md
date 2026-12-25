---
title: Fingers on the page, and a bar over the selection
covers:
  - app/frontend/src/App.tsx 2ce535793302d1b0d3257d6718148db44febcf55
  - app/frontend/src/SelectionBar.tsx 4c53524c4d0197e5ed2347dedab21d0a8bb7c939
  - app/frontend/src/ShapeLabel.tsx b973bdaff0756c14470886f00300935451ea4fc2
  - app/frontend/src/Tools.tsx cb7ab956ee3db5b44b7a426d7aa0411e6101a2bc
  - app/frontend/src/Touch.tsx 6ca3b535992c3343ced6dcf04bbafcabe49dda1f
  - app/frontend/src/fitShape.ts 2166d896c937accbad252871256ec1755b172ae8
  - app/frontend/src/hand.ts 3cf75fee3c691ad839e70509a4f679330e5e6f95
  - app/frontend/src/icons.ts f63ff6612940a400a8932c936aee5998e369d119
  - app/frontend/src/ink.ts 23c6250ddde0466e58970c6139de282294e4a2d4
  - app/frontend/src/letters.ts faafcff3fc07eab6195b6ebca29e8b2d06af37d7
  - app/frontend/src/look.css 18536d33b9b448e53c3ddba332e4fb05f42e8a7d
  - app/frontend/src/notebook.css a130f5958a63436f9ce9dba80cedf8ae86f4cc97
  - app/frontend/src/pinch.ts 6732cb3d166c924aee32155e8572b5ac6d11ffed
  - app/frontend/src/place.ts d765fa4703206291cabbf77171237ce85eaeb629
  - app/frontend/src/reach.ts a60bd99ee762c7a45f75395925e664ec40f65b59
  - app/frontend/src/shapes.ts 5004fe7556b06f1d16b06ef44df0bdc85bd571c7
  - app/frontend/src/tune.ts b35cfddae3ac89272178da28eaaa33baca242496
  - app/frontend/src/useCanvas.ts 9fad56ea78dda050433ae363c5b9f6a1fd50525b
  - app/frontend/src/utils/fonts.ts e5c8ec83ca4f0a6765703b15c754e90d679ae40e
---

## Precedent

GoodNotes and Freeform: the Pencil writes, a finger picks and moves, two fingers move and zoom the page, a two-finger tap undoes. The bar over a selection: Freeform, FigJam and Notes (font, size, copy, bin).

## Ranking

The bar: the font, the size, then copy, then the bin in red. A shape with no words shows copy and the bin only.

## States

Shots: `~/Pictures/ui-proof/devboard/finger-bar/<state>-<width>.png`, WebKit with an iPad's touch. 1180 and 320 light, 820 dark.

| State | Next | Motion | Shot |
|---|---|---|---|
| A shape picked: copy, bin | moved, copied, deleted, let go | fades up 4 px, 150 ms | `shape-*` |
| Words picked: fonts, size, copy, bin | another font or size | the words change at once: each press must answer | `text-*`, `label-*` |
| Words being typed: fonts, size | done, the Pencil writes | same as above | `typing-*` |
| A line or an arrow: the bar sits nearer, it has no turn handle | as a shape | same | `line-*` |
| No room above: the bar goes below | as a shape | instant: it belongs to the selection's place | `top-1180`, `tall-820-dark` |
| No room above or below: low on the page, over the pager | as a shape | instant | `tall-*` |
| Under 412 px wide, words picked: two rows, each button 44 px | as words picked | same | `text-320`, `label-320` |
| While a thing is drawn, moved, sized or turned | the bar comes back | hidden at once: it must not cover the work | the spec |
| Two fingers on the page | glide, still | follows the fingers 1:1, then slows for about 0.3 s. Reduced motion: no glide | the spec |

## Worst case

320 px wide (Slide Over), a selection higher than the screen, a selection under the top bars, big words in a small box (the box grows down), several fonts and sizes at once (no font marked, a dash for the size).

## Checks

box-fit: the script that took the shots measures the bar; it lies inside the page in every shot. tells: no new hit. Specs: `app/tests/browser/finger.spec.mjs`, 18 tests, in Chromium and WebKit.

They caught a shape that stopped short of the finger: Excalidraw keeps the first move of each frame and drops the last.


They also caught a stale tool: after a finger drew a shape, another tool picked on the bar still showed the pen. The tool in hand now lives in one place (`hand.ts`).

Passed as well: lint, types, file size, palm, text, shapes, colors, snap, MCP, local bind, render, state, boards, durable state, offline in both browsers, the door (api, page, move).

## Review

A fresh reader of the code found 11 faults. All are fixed; numbers 1 to 5, 7, 9 and 10 have a test.

1. Two quick taps far apart, or of two fingers, counted as a double tap.
2. The first of two fingers left a line, an empty text or an erase behind.
3. A copy left its frame; a deleted frame took what was locked with it.
4. Bigger words in two boxes lost one arrow's move; a plain box left its arrows behind.
5. A tap inside an opened group picked the whole group.
6. A finger went through an image to what lies under it.
7. The Pencil put a page back that two fingers had moved on purpose; a cancelled palm did not.
8. Two of three fingers left on the glass did nothing.
9. The bar lay on top of a shape that fills the page: now low, near the thumb.
10. At 320 px the buttons were 33 px wide.
11. The bar sat too near a line's handles.

## Not checked

No real iPad, finger or Pencil has tried this: the touches are made up. `scene-reload.spec.mjs` was not run (WA-1579).
