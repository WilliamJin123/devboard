---
title: "The canvas menu, the way back, guides"
covers:
  - app/frontend/src/CanvasMenu.tsx c64f7d0daa81db6fe033592f4f0544d78a07dd5d
  - app/frontend/src/Lost.tsx 9c68472ff63b8e5904d62376d09eb0b024584850
  - app/frontend/src/Zoom.tsx 265ffcb44bafe6139eafddc5638e05faf67dd1c8
  - app/frontend/src/guides.ts b2f7dcb6c1f2cac3967c559759a34650108ab5ac
  - app/frontend/src/icons.ts ab63d2c3912c5b4f5d4c9a752b29a7187939411e
  - app/frontend/src/notebook.css 253889db175700509bc39f65404e7d9aa86dbfbe
---

Changes 3, 4 and 9 of the controls plan of 12-26.

## Precedent

tldraw's long-press menu: high rows, order and the rest folded. FigJam's place for the way back, tldraw's words. FigJam's lines when edges meet. The look is the page menu's.

## States

| State | Next | Motion |
|---|---|---|
| Hold or right click: menu beside the point; on a phone under it | a row, a fold, outside, Esc, a shown key | `.menu`: 170 ms in, 110 ms out |
| Fold, beside the menu; on a phone over it, with Back | row, back | the same |
| Page or window turns under the menu | closed | 110 ms |
| All content out of sight: Back to content, 10 px over the pager | tap, a touch elsewhere | 170 ms in, 110 ms out |
| Tap on it: glides to the whole page | a touch, the wheel or a key stops it | 280 ms |
| Guides in the zoom menu: a tick, the menu stays | | 150 ms |

Reduce Motion: fades only, the page jumps. Instant on purpose: the lines of the guides (they follow the hand).

## Checks

`menu.spec` and `lost.spec` in Chromium, and the same acts in WebKitGTK, at 1180 x 820, 820 x 1180 and 390 x 844. No real iPad.
