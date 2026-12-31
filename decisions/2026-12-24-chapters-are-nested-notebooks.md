---
title: "Chapters are nested notebooks; the shelf keeps one order that he sets"
status: current
date: 2026-12-24
area: Notebooks
replaces: []
replaced_by: []
covers: [app/src/server/boards.ts, app/src/server/tree.ts, app/frontend/src/board.ts]
verified: c3b0840
sources: [designs/2026-12-22-ipad-notebooks.md, ui-proof/2026-12-25-chapters-and-page-slider.md]
---
## Problem

He wants chapters and subchapters in a notebook, pages and notebooks he can move, and everything in the order it was made. Nested notebooks existed, but looked like books inside a book.

## Options

Chapters:

- A notebook inside a notebook is a chapter. Same folder, same id, same actions. (picked)
- A new kind beside page and notebook: every agent command, action and check learns a third kind for the same folder.
- Chapter marks on pages (a page starts a chapter): easy to page through, but a chapter could not be moved, coloured or nested, and agents would not see it in the path.

Order:

- One order per shelf, written on each page. "Arrange by" date or name writes that order once; a drag changes it after. (picked)
- A sort that stays on, as in Finder: a drag then does nothing, or silently turns the sort off.

Priorities: a page keeps its place > agents keep plain folders > less code.

## Choice

The top level holds notebooks. Below it a notebook is called a chapter. Four levels deep, and a page may go in the fourth. A new page or chapter goes last (a copy beside its original), so a shelf nobody touched is in the order it was made. `page.json` keeps `created`, made on the device, so it survives a move and an offline start. Pages from before 12-24 take the folder's own date.

Turning pages, the slider and page numbers run through the whole notebook, chapters included.

Cost: the pages of a notebook come before its chapters; a loose page cannot stand between two chapters.

## When to switch

He wants loose pages between chapters: one mixed order for both kinds.
