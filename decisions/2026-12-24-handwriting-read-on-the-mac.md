---
title: "Handwriting to text: Apple's own reader, on the Mac"
status: current
date: 2026-12-24
area: Drawing
replaces: []
replaced_by: []
covers: [app/native/read-ink.m, app/src/server/handwriting.ts, app/frontend/src/Write.tsx, app/frontend/src/inBox.ts]
verified: 09f1963
sources: [ui-proof/2026-12-24-write-to-text.md]
---
## Problem

The iPad turns Pencil writing into text only in native text fields (Scribble). A web page gets the strokes and no reader.

## Options

Compared on 27 lines of real notes:

- Vision (macOS, public): reads a picture of the ink, so it loses the order of the strokes. More wrong words.
- TrOCR small in the page: works offline, 63 MB, but invents words that are not there.
- A cloud model: probably reads best, but his notes would leave the Mac. Not tried.
- `CHRecognizer` (CoreHandwriting, the engine behind Scribble): reads the strokes. (picked)

## Choice

The page keeps ordinary ink until the pen rests 900 ms, sorts it into lines (`inkLines.ts`) and sends the points. `read-ink`, a small program of its own, answers in about 50 ms a line. It is a private framework, so it runs apart from the server: a crash or a hang costs one answer. No answer: the ink stays. One undo brings the ink back.

Text is the one tool for it (2026-12-26; there was a second button, Write text). A Pencil stroke writes, a Pencil tap opens a text box, and in open words the Pencil writes at the caret (`inBox.ts`). The iPad's own Scribble is kept out of open words: two readers would type the same ink twice.

Cost: it needs the Mac, and a macOS update can take the engine away. Then the Pencil with Text only opens boxes, as a finger does, and Scribble works in them. English only. Messy writing reads wrong.

## When to switch

Apple removes the class, or he wants it with the Mac away: then a small stroke model in the page, or a native shell with PencilKit.
