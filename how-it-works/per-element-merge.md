---
title: "Per-element merge: version, then lower versionNonce, with a replica per board in IndexedDB"
covers: [app/src/server/elements.ts, app/frontend/src/App.tsx, app/frontend/src/store.ts]
verified: 3be38e0
---
## In one line

Each element carries `version` and `versionNonce`. Mac and tabs keep, per element, the higher version, then the lower nonce. A tab pushes only elements whose stamp differs from what the Mac last confirmed.

## The pattern

Last-writer-wins register per element, with a random tie-break; the scene is a map of these registers. It is Excalidraw's own reconcile rule, not a CRDT for text. Reference: [Excalidraw, multiplayer reconcile](https://blog.excalidraw.com/building-excalidraw-p2p-collaboration-feature/).

## How it works here

1. **Stamp.** `stamp(el)` = `version:versionNonce`. The tab keeps `acked`: per element id, the stamp the Mac last confirmed.
2. **Pending.** An element whose stamp differs from its ack is pending. Edits debounce, then `POST /api/elements/push` sends only pending elements, deletes included (`isDeleted`).
3. **Files first.** Image files the Mac lacks go up first, one request per file, so no element points at a missing file.
4. **Merge on the Mac.** Per element: same stamp → applied, no change. Higher version, or same version and lower nonce → stored. Else → rejected, and the Mac's copy goes back in `rejected`.
5. **Server writes.** Agent edits raise `version` and take `freshNonce()`, so the tie-break stays fair between Mac and tabs.
6. **Fan-out.** Changed elements go to every tab as `elements_merged`; a tab runs `mergeRemote` on them. Deletes go out as the deleted element.
7. **Ack.** The answer's `applied` list sets acks; `rejected` merges in. The replica is saved.
8. **Replica.** IndexedDB `replica:<board>` = elements + acks. The board opens from it with no network. `navigator.storage.persist()` asks the browser not to evict it.
9. **Reconnect.** The Mac's scene is the remote side; the replica's pending elements the local side; Excalidraw's `reconcileElements` merges them. Pending ones push.
10. **Triggers.** Hidden tab or `pagehide`: save and push now, no debounce (iPad Safari suspends hidden tabs). `online` or tab return: reconnect the WebSocket, then push. `offline`: close the socket.
11. **Expired login.** A failed socket probes `/api/sync/status` with `redirect: 'manual'`. A redirect means Cloudflare Access expired: the status shows "Signed out · Sign in" (reload). The service worker serves `/` network first (`directoryIndex: null`), so a fresh open reaches Access's login page.

## Edge cases

- **Same push twice.** Same stamp: listed as applied, nothing changes.
- **409.** The Mac has another board open. Edits stay in this board's replica; no retry into the wrong board.
- **Board moved mid-push.** The answer is dropped: its acks belong to the old board.
- **Agent full overwrite.** `elements_synced`: the tab reloads the whole scene, then merges pending edits.
- **Clock-free.** No timestamps decide a winner; a skewed iPad clock is harmless.

## Used by

<!-- used-by: made by record.mjs --write; do not edit -->
- [Offline first: IndexedDB replica per board, per-element merge by version](../decisions/2026-10-23-offline-first-element-merge.md)
<!-- /used-by -->
