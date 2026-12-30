---
title: "Lists: plain letters in Excalidraw's own text"
status: current
date: 2026-12-30
area: Drawing
replaces: []
replaced_by: []
covers: [app/frontend/src/lists.ts, app/frontend/src/listing.ts, app/frontend/src/ListMenu.tsx, app/scripts/build-check-font.py]
verified: d8ee0db
sources: []
---
## Problem

He wants bullets, numbers, checkboxes and levels in the words on a page. Excalidraw's text is one string with one look.

## Options

- A document block with its own editor: bold, links and hanging indents too. It is a second kind of text to sync, search, draw on the server and write in with the Pencil. Not approved.
- The marks as letters in the string: `• `, `1. `, `☐ `, and four spaces for each level. (picked)

## Choice

`lists.ts` holds the rules and touches no page: a text and what is marked in it go in, and come back changed. `listing.ts` puts them on the canvas: keys, the list menu, a tap on a checkbox. Sync, history, search, agents and pictures needed no change for the marks themselves.

None of the canvas's fonts has ☐ and ☑. `Checks.ttf` has the two, with one width, so a tick moves no words. The page adds it to each family (`look.css`), the server to each picture (`fonts.ts`).

Cost: the second line of a long item starts under its mark. No bold and no links.

## When to switch

He often wants bold, links or long items in a text: then the document block, for those texts only.
