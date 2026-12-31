---
title: "Per-element merge: version, then lower versionNonce, with a copy per page in IndexedDB"
covers: [app/src/server/elements.ts, app/frontend/src/useScene.ts, app/frontend/src/store.ts]
verified: 1a291f8
---
## In one line

Each element carries `version` and `versionNonce`. Mac and tabs keep, per element, the higher version, then the lower nonce. A tab pushes only elements whose stamp differs from what the Mac last confirmed.

## The pattern

Last-writer-wins register per element, with a random tie-break; the scene is a map of these registers. It is Excalidraw's own reconcile rule, not a CRDT for text. Reference: [Excalidraw, multiplayer reconcile](https://blog.excalidraw.com/building-excalidraw-p2p-collaboration-feature/).

## How it works here

1. **Stamp.** `stamp(el)` = `version:versionNonce`. The tab keeps `acked`: per element id, the stamp the Mac last confirmed. While an edit waits, it stays the stamp that edit was made from, also when a pull shows that the Mac has a newer one.
2. **Pending.** An element whose stamp differs from its ack is pending. Edits debounce, then `POST /api/elements/push` sends only pending elements, deletes included (`isDeleted`). `seen` goes with them: per element, the acked stamp and those of pushes that got no answer (kept on the device under `sent`).
3. **Files first.** Image files the Mac lacks go up first, one request per file, so no element points at a missing file.
4. **Merge on the Mac.** Per element: same stamp → applied, no change. Higher version, or same version and lower nonce → stored. Else → rejected, and the Mac's copy goes back in `rejected`; both go to `conflicts.jsonl`. A shape the Mac lacks may be one it deleted: `.tree/deleted.jsonl` keeps the stamp of each deleted shape for 90 days. The same stamp or an older one is not stored and goes back in `rejected` as deleted; the device drops it; a copy stays in `conflicts.jsonl`. A newer one brings the shape back, and so does one the device names in `fresh`: it goes up for the first time with an old stamp, from a file he opened or as a label a tab wrote again. They go to `conflicts.jsonl` too when the push wins over a stamp that is not in its `seen`: an edit this device never saw. An app that sends no `seen` gets no such line. When nothing changed, the file is not written.
5. **Server writes.** An agent's `PUT` or `add` that changes a shape a device wrote last (`source`) puts that shape in `conflicts.jsonl`; arrows that only follow a moved shape do not count. A shape made again under a deleted id gets a version above the deleted one. Agent edits raise `version` and take `freshNonce()`, so the tie-break stays fair between Mac and tabs. A size the tab only works out (a shape made to fit an agent's label) takes the highest nonce, so it loses the tie to a real edit. The label a tab writes takes it too. By that nonce a tab tells its own work from the owner's: `isWork`.
6. **Fan-out.** Changed elements go to every tab as `elements_merged`; a tab runs `mergeRemote` on them. A socket names the page it shows and gets only its changes. Deletes by a tab go out as the deleted element, an agent's as `element_deleted` or `canvas_cleared`. Work is worth more than a delete: an unsent edit of the owner stays on the screen and in the copy, and its push brings the shape back. Shapes with nothing unsent go.
7. **Ack.** The answer's `applied` list sets acks; `rejected` merges in. The replica is saved.
8. **Replica.** IndexedDB `page:<id>` = elements + acks + `rev`, the Mac's number for that scene. Every page has one, opened or not ([library on the device](../decisions/2026-12-22-library-on-the-device.md)), so a page opens from it with no network. `navigator.storage.persist()` asks the browser not to evict it.
9. **Reconnect.** The Mac's scene is the remote side; the replica's unsent work the local side; Excalidraw's `reconcileElements` merges them. Pending ones push. An edit that loses here goes up all the same: the Mac refuses it, and so keeps it in `conflicts.jsonl`. A page off the screen keeps its unsent edit through a pull; only its push can lose.
10. **Triggers.** Hidden tab or `pagehide`: save and push now, no debounce (iPad Safari suspends hidden tabs). A refused push goes again after 3 s, then twice as long each time, up to 30 s, and the save mark says "Not saved to the Mac". `online` or tab return: reconnect the WebSocket, then push. `offline`: close the socket.
11. **Signed out.** The door answers 401 and the app shows its own sign-in ([passkey door](../decisions/2026-12-22-passkey-door.md)). The service worker serves `/` from its cache first, so the app opens with no Mac and no session.

## Edge cases

- **Same push twice.** Same stamp: listed as applied, nothing changes. Deleted in between: it stays deleted.
- **A Mac back from its backup.** Its store has another id ([library on the device](../decisions/2026-12-22-library-on-the-device.md)). Each shape here gets the ack `?`: pending, and kept like the owner's own work until the Mac has it, also when an agent made it.
- **Unknown page.** A push names its page by id; an id the Mac does not know is 404, never a write elsewhere. Edits stay in the page's copy. A page in the trash comes back with the edits, and with the notebook it was deleted in. On the screen too: a load that finds the page gone pushes the unsent work, then loads again.
- **A page the Mac refuses.** It waits 10 s and goes again; the other pages do not wait for it. A push over 5 MB goes in parts, as the Mac takes 10 MB at once.
- **A sync that stops half way.** One request with no answer ends the run. It goes again after 10 s, also with nothing to send, and fetches only what is still missing.
- **Label of a beaten shape.** The tab's shape lost: its label text is not taken, since the label may say something else now. The tab expands the label again from the Mac's shape and pushes both.
- **Page turned mid-push, or before it was level.** The answer is dropped: its acks belong to the page before. The page left behind syncs from its copy.
- **Pen down.** The shape under the pen stays the object Excalidraw draws on, so a change by an agent does not cut the stroke.
- **Agent full overwrite.** `elements_synced`: the tab reloads the whole scene, then merges pending edits.
- **Clock-free.** No timestamps decide a winner; a skewed iPad clock is harmless.

## Used by

<!-- used-by: made by record.mjs --write; do not edit -->
- [Offline first: IndexedDB replica per board, per-element merge by version](../decisions/2026-10-23-offline-first-element-merge.md)
<!-- /used-by -->
