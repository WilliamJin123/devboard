---
title: "A writing pen: ink turns into text"
covers:
  - app/frontend/src/App.tsx e89212c460106a8425a02b8265ea012cfdb9030a
  - app/frontend/src/icons.ts a0cfd49da5fdd4a78780ca2fecb6a79c26a76753
  - app/frontend/src/ink.ts db16d3fb1bb1c303366072fa2c7b40b3bfe54283
  - app/frontend/src/inkLines.ts 0f6ae6b28917b94fccc05057ab8bad3612afa1fc
  - app/frontend/src/letters.ts bbaf16d4dae6d64ea1b0d2cc5c40f0e57300f130
  - app/frontend/src/look.css b56bc3e7694b7f8709942dd9eb7e61dc99eb5783
  - app/frontend/src/notebook.css e467b42b53feffcde1e136cd499429744a9a71b3
  - app/frontend/src/place.ts 40ed0190e3b142b6dd36cf74668649d67d7594e2
  - app/frontend/src/Snap.tsx 9c663afefdbdcf0fc314390d431aa735712990b9
  - app/frontend/src/Tools.tsx 760e7f98ce68a7ef8ed8a00f74d95c4a50995100
  - app/frontend/src/tune.ts 3bd48183046abe7bfb6d40e1c9bf94bad70bbcbd
  - app/frontend/src/Write.tsx bab79b16719f9fab00c5b817a98a044d005f70fc
---

## Precedent

Apple's Scribble pen, the one with the A in the tool palette of Notes: write, rest, and the ink becomes text in its place.

## Ranking

The page first: the ink, then the text. The tool is one button; a message shows only when something failed.

## States

Shots: `~/Pictures/ui-proof/devboard/write-text/<state>-<width>.png`, WebKit with an iPad's touch, real ink and the real reader. 1180, 1104, 390 and 320 light, 820 dark.

| State | Next | Motion | Shot |
|---|---|---|---|
| Not in hand | in hand | the button's tint, 150 ms | `rest-*` |
| Ink on the page, the pen still writes | the pen rests 900 ms | none: ink must follow the pen | `ink-*` |
| Ink becomes text | text | the ink fades and blurs 4 px over the text, 240 ms ease-out. The text is there at once: he reads it. Reduced motion: the fade only | `fade-*` |
| Text; he writes on beside or below it | one text, longer | same | `text-*` |
| The Mac did not answer: the ink stays | Try again, or the next rest of the pen | the toast's own, 220 ms | `failed-*` |
| No words found: the ink stays | write on | same | the spec |
| A lone dash, dot or underline: stays ink | write on | instant: nothing changes | the spec |
| The Mac is away, pen in hand | stays in hand | instant: a short break must not take it away | `away-in-hand-*` |
| The Mac is away, pen not in hand: dim | in hand when it is back | opacity, 150 ms | `away-*` |
| No reader (not a Mac, not an iPad): no button | | instant, at load | the spec of the other tools |

## Worst case

320 px wide with nine tools in a row; a line wider than the text it becomes; two places written in one go; a full shape that must grow.

## Checks

box-fit: the shot script measures the bar: no button overlaps, the bar lies inside the page at every width. Buttons: 44 px, 40 at 390, 33 at 320. tells: 19 FAIL, one on a new line (`notebook.css:326`, `100vw` in a width): false alarm, the page has no scrollbar and the lines beside it do the same.

Specs: `app/tests/browser/write.spec.mjs`, 9 tests, in Chromium and WebKit; the reader is played there. `check-handwriting.mjs` runs the real one. Passed as well: lint, types, file size, finger, palm, text, shapes, colors, snap in both browsers, MCP, local bind, render, state, boards, durable state, offline in both browsers, the door.

Motion review: one new animation, on opacity and blur only, under 300 ms, ease-out, and it blocks no input. Approve.

## Review

The first shots showed "Try again" on two lines at 390: fixed. A fresh reader of the code found 9 faults, all fixed: a reader compiled for another Mac stopped the server; words and ink went up late, so an agent's edit could win over them; a lone dash became "Z"; a late dot changed the order of the words; ink moved during a read was replaced from its old place; Try again forgot earlier ink; labels of arrows, turned and locked things; ink of a page he left was never read; the build could open Apple's installer.

## Not checked

No real iPad or Pencil has tried this. Messy writing reads wrong. `scene-reload.spec.mjs` was not run (WA-1579).
