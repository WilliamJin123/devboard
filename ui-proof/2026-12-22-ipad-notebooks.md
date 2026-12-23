---
title: Notebooks on the iPad: library, page turn, strip, history, sign-in (WA-1867)
covers:
  - app/frontend/src/look.css 37d701014bfd27b0e4dcee4fc67da2286580eb14
  - app/frontend/src/notebook.css 1b0c093e9a5d761c38c15920b57d3f6f86d59ea1
  - app/frontend/src/motion.ts f3c79103e9a3a6deb1110aae4237722733145c79
  - app/frontend/src/later.ts 8686519c6e243f992f4cfe6b601d05e37684f5f5
  - app/frontend/src/Library.tsx d4f2dd4c218e2b7fa2b13ee1f5f1561d226d1c62
  - app/frontend/src/Turn.tsx ddd994443ad9c53dae806a0c257f1f691d69ee3c
  - app/frontend/src/turn-machine.ts 86df6e42d8f1c49048e1ee3ba4aa7071e75ba148
  - app/frontend/src/Pager.tsx 6347d656d1a84c45764e7a4d87848363b9da4ddd
  - app/frontend/src/Thumb.tsx dc3a74efb869728ad99cf82551f06a5526cff814
  - app/frontend/src/Book.tsx 9a0d6e11c89122582a0c5a466a18b0bf914224be
  - app/frontend/src/NodeMenu.tsx b27629afd531adc06f01b8ae008a9f5bf2fe7685
  - app/frontend/src/PageHistory.tsx 2eccc4fe2e12b43a3bd216af0c96a5e5117ab7ce
  - app/frontend/src/SignIn.tsx 4e25df23e9e5d5916cb894af966343cb06144870
  - app/frontend/src/SaveState.tsx 0c5ae153cd64e5ef78474760b41e6037ff590a60
  - app/frontend/src/Bar.tsx 84fa5e61f9f33eb8fd5b430a1f86de3d04d21c54
  - app/frontend/src/Tools.tsx 3fe7e2633d9dfd813daf73723d43a48ddb26a10d
  - app/frontend/src/Toasts.tsx f4a6c3e7f1fd034fc5ec59497a32df7ab14314d2
  - app/frontend/src/Cover.tsx e0b0f05b4fe4ae6e879978d686519851f45e954f
  - app/frontend/src/Colors.tsx 67bd0034bfc7b076fd2418f49dfa4b4359ce9b30
  - app/frontend/src/App.tsx a0e99bbee80b4b2f9292b2ca0e02f5409b5e9173
---

## Precedent

Per part, in `designs/2026-12-22-ipad-notebooks.md` (6): Apple Books and Kindle (library), Goodnotes and Freeform (covers, strip, toolbar), Notion (sidebar, menus; PT-3), Google Docs and Figma (history).

## States

Shots: `~/Pictures/ui-proof/devboard/ipad-notebooks/<set>-<state>-<look>-<width>.png`. Sets: `his` (a copy of the real boards), `worst`. Looks: light, dark. Widths: 1180, 820, 390.

| State | Shot |
|---|---|
| A page, its menu | `his-page-*`, `his-menu-*` |
| Naming a page or its notebook: one field alone in the bar | `his-naming-*`, `worst-naming-light-390` |
| A Slide Over window (320) | `worst-page-light-320`, `worst-library-light-320` |
| Pages still coming to a new device | `worst-getting-*` |
| The Hand tool (hidden on phones: a finger moves the page) | `his-hand-dark-1440` |
| Page strip | `his-strip-*` |
| Library, a notebook, an empty notebook | `his-library-*`, `his-book-*`, `worst-empty-*` |
| Deleted, a search with no hit | `his-trash-*`, `worst-find-*` |
| History, an older version | `his-history-*` |
| First sign-in, signed out | `door-join.png`, `door-signed-out.png` |
| The old address, all sent: it offers the new one | `door-moved.png` |

## Worst case

`node app/scripts/ui-rig.mjs worst` (datasets in `app/scripts/ui-fixtures.mjs`): 150 pages in a notebook, four levels deep, long and unbroken names, Japanese, Arabic, an emoji, one letter, a page far from the origin, an empty notebook. Shots: `worst-*`. Opening 150 pages: strip 77 to 99 ms, library 29 to 97 ms (was 551 and 561).

## Transitions

Played and filmed in WebKit: the cover flight in and out (`film-cover-flight-1180.png`, `-390.png`, five times slowed), a turn that overtakes a turn, delete and undo, light and dark, version to version. Interrupted at 0, 40, 160 and 240 ms: every tap lands. animation-review: Approve; 8 findings, all fixed (commit ab18d05).

## Checks

box-fit: 96 states, 10 findings, all false alarms (page names cut at two lines on purpose). tells: 24 FAIL, 4 WARN; fixed: contrast on red, loose shadow colours, title wrap. False alarms: Base UI enter and exit styles (62), the colour wheel (2a), the uppercase code field (67), Excalidraw's own theme tokens (48), `overflow: hidden` on a page that never scrolls (34).

## Review

Fresh-eye review, 15 rows. Fixed 12: narrow header, cover beside the title, "Deleted", the sync count only on the Library, "Signed out", one main button in an empty notebook, "Not found", the back arrow, History's name and edges, who edited, close on the right. Pushed back on 3: "this iPad" against "this computer" (two kinds of device), a code button on one card and a passkey button on the other (each offers what the card lacks), a time on tiles in Recent (the row is in time order). The opening card's "dot" is the pen stroke at its start.

## Not checked

A real iPad: Pencil, palm, Face ID, the home screen icon. Frame rate on the iPad.
