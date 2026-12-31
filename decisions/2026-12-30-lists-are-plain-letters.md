---
title: "Lists, bold and links: Excalidraw's own text, with the look beside the words"
status: current
date: 2026-12-30
area: Drawing
replaces: []
replaced_by: []
covers: [app/frontend/src/lists.ts, app/frontend/src/listing.ts, app/frontend/src/ListMenu.tsx, app/scripts/build-check-font.py, app/src/core/text-look.ts, app/scripts/text-look.mjs, app/frontend/src/looks.ts, app/frontend/src/LinkBox.tsx]
verified: 05987ac
sources: []
---
## Problem

He wants bullets, numbers, checkboxes, levels, bold words and links in the words on a page. Excalidraw's text is one string with one look.

## Options

- A document block with its own editor: bold, links and hanging indents too. It is a second kind of text to sync, search, draw on the server and write in with the Pencil. Not approved.
- The marks as letters in the string: `• `, `1. `, `☐ `, and four spaces for each level. Bold and links stand beside the string, as places in it, in `customData.look`. (picked)

## Choice

`lists.ts` holds the rules and touches no page: a text and what is marked in it go in, and come back changed. `listing.ts` puts them on the canvas: keys, the list menu, a tap on a checkbox. Sync, history, search, agents and pictures needed no change for the marks themselves.

None of the canvas's fonts has ☐ and ☑. `Checks.ttf` has the two, with one width, so a tick moves no words. The page adds it to each family (`look.css`), the server to each picture (`fonts.ts`).

`text-look.ts` holds the look: it keeps bold and links on their words when the words change, and draws them. `scripts/text-look.mjs` puts four calls to it into Excalidraw's own code, for the page and for the Mac's pictures: where a line is broken, measured, drawn, and written as SVG. A build fails when an Excalidraw update moves one of the four.

- Bold is the same letters with a thicker line, so it is as wide as plain. No line breaks elsewhere, no other font to load, and the words he types stay over the field's own letters.
- A long list item hangs: each line that goes on starts with U+2060, which has no width, and is drawn under the words. Agents never read that mark in `describe`, and it goes from what they write.
- Without any look a text takes Excalidraw's own path. 400 texts zoom at the same frame times with and without.

Cost: a list in open words shows without the hang, as a browser's field cannot have it. Right-to-left words show no bold and no links. An app other than this one shows the plain words.

## When to switch

He wants headings, tables or pictures inside a text, or many sizes in one: then a document block with its own editor, for those texts only.
