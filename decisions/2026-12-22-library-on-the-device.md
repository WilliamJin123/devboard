---
title: "Every page on the device; page actions wait in an outbox"
status: current
date: 2026-12-22
area: Sync
replaces: [2026-11-02-switch-replica-then-delta]
replaced_by: []
covers: [app/frontend/src/device.ts, app/frontend/src/pages.ts, app/src/server/tree.ts]
verified: c3b0840
sources: [designs/2026-12-22-ipad-notebooks.md]
---
## Problem

Only boards opened before worked offline, and make, rename, move and delete needed the Mac. The owner wants the iPad to be whole with the Mac asleep.

## Options

- Extend the per-element merge: stable page ids, an outbox of page actions, a pull of every changed page. (picked)
- Yjs with Hocuspocus: the standard, but Excalidraw elements stay last-writer-wins maps, so the result is the same, and every agent write path is rewritten.
- Automerge: the best history, slow on long pen strokes, the same rewrite.
- Cloudflare Durable Objects: live with the Mac asleep, but a second record beside the files agents read.

Priorities: never lose an edit > works with no Mac > agents keep plain files > less code.

## Choice

A page has an id made on the device that made it (`page.json`). An action (create, rename, move, order, star, paper, cover, delete) applies on the device at once and goes to `POST /api/tree/ops` with an op id; the server skips one it has. On connect: actions first, then per page the unsent elements up and the changed ones down, the page on screen first. A delete waits for the page's own edits. A page deleted elsewhere and edited here comes back, with its notebook when that was deleted.

The Mac's store has an id, in `store-id` beside `projects/`, so it is not in the backup. The replies the device pulls from carry it, and the device keeps the one it is level with. Another id means a Mac back from its backup: every shape here counts as unsent, the pages the Mac lacks are made, all of it goes up, and no copy is dropped until then. The device keeps the new id only after that, so a round cut off halfway starts again. Page actions name the store they are meant for; another one refuses them (409), and they run after the missing pages are made. A device with no id yet takes the first one as it is.

The app opens from its cache, so no error page of the Mac or the tunnel can show in its place.

## When to switch

Two people edit one page at once: Yjs.
