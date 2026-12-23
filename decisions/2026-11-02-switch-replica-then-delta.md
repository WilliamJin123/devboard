---
title: "Board switch: draw the local replica, then pull only changed elements"
status: replaced
date: 2026-11-02
area: Sync
replaces: []
replaced_by: [2026-12-22-library-on-the-device]
covers: [app/src/server/projects.ts, app/frontend/src/store.ts]
verified: b73c19f
sources: [designs/2026-11-02-board-pins.md]
---
## Problem

A switch sent the whole board (2.5 MB): 2–3 s on the iPad.

## Options

Not recorded.

## Choice

On tap the tab draws the board's replica (memory LRU of 8, then IndexedDB), then `POST /api/projects/scene {name, have}` with the `version:nonce` stamps it holds; the reply carries every id and only changed elements. Images load by id from IndexedDB or `GET /api/files/:id` (immutable). The six newest boards preload. Pen points rounded to 0.01 px; gzip/brotli on JSON, deflate on WebSocket. Measured: 1.2–1.8 s → 25–170 ms to the final scene.

## When to switch

Not recorded.
