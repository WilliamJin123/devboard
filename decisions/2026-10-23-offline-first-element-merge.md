---
title: "Offline first: IndexedDB replica per board, per-element merge by version"
status: current
date: 2026-10-23
area: Sync
replaces: []
replaced_by: []
covers: [app/src/server/elements.ts, app/frontend/src/store.ts]
verified: b73c19f
sources: [commit 8820cbf]
---
## Problem

The iPad loses the network and the canvas must keep working; a reconnect must not lose or duplicate edits.

## Options

- Whole-scene save: last writer wins; a stale tab overwrites the board.
- Per-element merge with Excalidraw's rule, a replica in the browser, a service worker. (picked)

## Choice

Tabs push only changed elements to `/api/elements/push`. Per-element last-writer-wins ([per-element merge](../how-it-works/per-element-merge.md)): the higher `version` wins, then the lower `versionNonce` (Excalidraw's rule), so a retried push is a no-op. Server writes take a fresh nonce. Each board's replica in IndexedDB holds confirmed versions; the board opens from it with no network, and unsent edits go up on reconnect, `online` or tab return. Full scenes name their board. vite-plugin-pwa precaches the code.

## When to switch

Not recorded.
