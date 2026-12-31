---
title: "A store per board: the server writes any page, open or not"
status: current
date: 2026-12-22
area: Sync
replaces: [2026-11-02-commands-name-their-board]
replaced_by: []
covers: [app/src/core/board-store.ts, app/src/server/boards.ts, bin/draw]
verified: f396b9e
sources: [designs/2026-12-22-ipad-notebooks.md]
---
## Problem

One board was open at a time. A Claude session got 409 whenever the owner looked at another board, and the iPad could not sync a page it did not show.

## Options

- Keep one store and refuse closed boards: safe, but agents stop when the owner turns a page.
- One process per board: isolated, but 150 pages is 150 processes.
- One process, a store per board, picked per request. (picked)

## Choice

`x-canvas-project` names a page by path or id. The server runs the request on that page's store (`AsyncLocalStorage`), loaded on first use. Sockets name the page they show and get only its changes. An unknown name is 404, never a write elsewhere. `current` is only the page a tab showed last: the default for a session's first command. A broken or locked file fails its own page, also at the start.

## When to switch

Two server processes, or boards past the memory of one: move the stores to a database.
