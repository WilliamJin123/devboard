---
title: "Videos: content-addressed media store, linked from an embeddable"
status: current
date: 2026-11-02
area: Data
replaces: []
replaced_by: []
covers: [app/src/server/media.ts]
verified: b73c19f
sources: [designs/2026-11-02-media.md]
---
## Problem

An mp4 plays on a board, stored once, and opening a board downloads no video.

## Options

- Content-addressed store; the element is a link. (picked)
- Poster image plus a link: no play on the canvas.
- Excalidraw files map as base64: +33 %, every video on every load and broadcast.
- An outside host (YouTube, S3): bytes leave the Mac.

## Choice

`projects/.media/<sha256>.mp4` ([content-addressed media](../how-it-works/content-addressed-media.md)): ffmpeg to H.264, ≤720 px, CRF 26, `+faststart`, bitexact; the output hash names it; a source hash alias skips a re-encode. Poster = last frame. One transcode at a time. Served with Range and `immutable`, 1 year. The element is `embeddable` with `link: /media/<sha>.mp4`; it plays only while on screen, computed from Excalidraw's scroll and zoom. Priorities: no load cost > one copy > build cost.

## When to switch

Not recorded.
