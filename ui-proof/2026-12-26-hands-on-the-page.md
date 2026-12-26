---
title: "Hands on the page: hold, arrows that tie, gather, a copy beside"
covers:
  - app/frontend/src/Tie.tsx 1adb64de8766f4cc98f066a8f39cb38e802820f2
  - app/frontend/src/Touch.tsx 700aeb556ff01fa1a8f9863d5bc60cd04929f608
  - app/frontend/src/place.ts 8aa9f95c4f8887438cd33584fee6bebf87307199
  - app/frontend/src/reach.ts dae2526c98300fab0e01affe127c424faffa74fb
  - app/frontend/src/bindings.ts 3521c1d789ac1e3cfb4fff8c202e9c9c36956794
---

## Precedent

tldraw: an arrow ties anywhere in a shape and its target lights up; a copy lands beside. FigJam on the iPad: with "Select objects", taps add and drop.

## States

| State | Next | Motion |
|---|---|---|
| A finger holds a thing: the menu, and all that was picked stays picked after the lift | a row acts on it | instant |
| Arrow in hand, down in a shape: the shape gets `--tint` in its own form | drag, lift | fades in 120 ms |
| Over a target: it gets the fill too | leaves it, lift | in 120 ms, out 100 ms |
| Lift: the ends sit 4 px outside the edges | the arrow follows the shapes | the fills fade 150 ms; the ends move at once, as the answer to the lift |
| Select in hand on the iPad: a tap adds or drops, paper lets go | drag, bar | instant: it answers the touch |
| Duplicate: the copy lies right, else below, left, above; with no room 24,24 off | again: a row | instant: it shows where the tap was answered |
| Mac: a click inside a clear box picks it, Shift adds or drops | as a filled one | instant |

Reduced motion: only the fill's fade, which stays.

## Worst case

Touching shapes (no room for an arrow: it stays as drawn, untied), an end put into the shape of the other end, turned and rounded shapes, 390 px wide.

## Checks

Specs: `hold`, `tie`, `gather` in `app/tests/browser`, 47 tests, in Chromium and WebKitGTK 2.52, at 1180, 820 and 390. A fresh user of the page found four faults; all are fixed and have a test.

## Not checked

No real iPad, finger or Pencil: the touches are made up.
