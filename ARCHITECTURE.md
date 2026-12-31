# devboard architecture

An iPad canvas the owner and Claude Code sessions draw on together, at devboard.williamjin.dev. A notebook is a folder; its boards are pages.

- **Canvas:** a fork of mcp_excalidraw in `app/`: Express + WebSocket server on 127.0.0.1:3100, Excalidraw page, boards on disk.
- **Agents:** the `draw` CLI (`bin/draw`) and the skill `excalidraw-skill` call its REST API. Notes go back to sessions over SSE.
- **iPad:** a home screen app that holds every page and works with the Mac asleep.
- **Host:** four launchd agents on the Mac: canvas, Cloudflare tunnel, hourly board push, nightly board backup.

Each card in `decisions/` is one hard-to-change choice (an ADR). This page is the Q&A index; each answer links the current card.

<!-- sets: architecture-record-questions architecture-record-realtime-ui -->

## Runtime

- **AQ-1 Topology** One Node process on the Mac behind a Cloudflare tunnel; the page runs on the iPad as a PWA [launchd](decisions/2026-10-22-launchd-node-agents.md), [door](decisions/2026-12-22-passkey-door.md).
- **AQ-2 Ownership and dependencies** Owns boards, media, notes and the `draw` CLI. Upstream mcp_excalidraw is a git remote; merges come by hand [fork](decisions/2026-10-15-fork-mcp-excalidraw.md).
- **AQ-3 Invariants** A command never writes to a board other than the one it names [stores](decisions/2026-12-22-store-per-board.md). An agent sees that a Scratch frame is there, never what is in it [scratch](decisions/2026-10-22-scratch-areas-server-hidden.md). A retried push changes nothing [merge](decisions/2026-10-23-offline-first-element-merge.md).
- **AQ-4 Durable execution** N/A: no jobs. Each write is one request.
- **AQ-5 Queues and claims** N/A. Two lines in memory: one transcode at a time [media](decisions/2026-11-02-content-addressed-media.md), and one git at a time [history](decisions/2026-12-22-page-history-in-git.md).
- **AQ-6 Ordering and mutual exclusion** Single writer: Node runs one request at a time, on the store of the page it names [stores](decisions/2026-12-22-store-per-board.md). Concurrent edits [merge per element](how-it-works/per-element-merge.md) by `version`, then `versionNonce` [merge](decisions/2026-10-23-offline-first-element-merge.md).
- **AQ-7 Leases and dead-worker recovery** launchd restarts the canvas on exit [launchd](decisions/2026-10-22-launchd-node-agents.md). One `draw watch` per session name, held by a pid file [notes](decisions/2026-10-22-notes-to-sessions-sse.md).
- **AQ-8 Dead letters** N/A. Unsent edits and page actions are in IndexedDB until they go up; an action is there before it is sent [library](decisions/2026-12-22-library-on-the-device.md). An edit that lost a merge is kept in `conflicts.jsonl`, the tab's or the Mac's, unless the winning device had seen it. So is a shape of the owner that an agent's write replaced.
- **AQ-9 Idempotent retries** Per-element merge: a re-sent element with the same version and nonce is a no-op [merge](decisions/2026-10-23-offline-first-element-merge.md). A page action has an op id; the server skips one it has [library](decisions/2026-12-22-library-on-the-device.md). A list of them is on disk (`.tree/begun.json`) before it runs, and the next start finishes one a crash cut short. Media are [named by content hash](how-it-works/content-addressed-media.md) [media](decisions/2026-11-02-content-addressed-media.md).

## Data

- **AQ-10 Store of record** `projects/<board>/canvas-state-v1.json`, written atomically per change; media in `projects/.media/` [boards](decisions/2026-10-22-boards-in-own-private-repo.md). Names, order and paper: `page.json` beside it. A chapter is a notebook in a notebook, up to 4 deep [chapters](decisions/2026-12-24-chapters-are-nested-notebooks.md). Versions: git commits per page [history](decisions/2026-12-22-page-history-in-git.md). Devices keep a copy of every page, and give it back to a Mac restored from the backup [library](decisions/2026-12-22-library-on-the-device.md).
- **AQ-11 Tenant isolation** N/A: one owner. Boards are separate files; a command names its board [stores](decisions/2026-12-22-store-per-board.md).
- **AQ-12 Format changes** The state file has `schemaVersion`; elements keep Excalidraw's own shape [fork](decisions/2026-10-15-fork-mcp-excalidraw.md). Lists are letters in the text; bold and links stand beside it in `customData.look` [lists](decisions/2026-12-30-lists-are-plain-letters.md).
- **AQ-20 Partitioning** By board: one state file each [boards](decisions/2026-10-22-boards-in-own-private-repo.md). Media by content hash [media](decisions/2026-11-02-content-addressed-media.md).

## Outside

- **AQ-13 Outside services** Cloudflare (tunnel, DNS) [door](decisions/2026-12-22-passkey-door.md); GitHub for the board backup [boards](decisions/2026-10-22-boards-in-own-private-repo.md). ffmpeg runs local [media](decisions/2026-11-02-content-addressed-media.md). Handwriting is read on this Mac by a private macOS framework, in its own process [handwriting](decisions/2026-12-24-handwriting-read-on-the-mac.md).
- **AQ-14 Caps** One transcode at a time; media ≤720 px [media](decisions/2026-11-02-content-addressed-media.md). Sign-in: 20 tries a minute per address [door](decisions/2026-12-22-passkey-door.md).
- **AQ-15 Secrets** `tunnel.token`, gitignored. Passkeys and session hashes in `auth.json` (0600, gitignored) [door](decisions/2026-12-22-passkey-door.md).
- **AQ-16 Human approval** N/A: agents draw freely; Scratch frames keep the owner's rough work from them [scratch](decisions/2026-10-22-scratch-areas-server-hidden.md).

## Run and change

- **AQ-17 Release** By hand: `npm run build` in `app/`, then `./install.sh` restarts the agents. The checks are `npm run gates`, `npm test`, `npm run test:door` and `npm run test:offline` in `app/`; CI runs them on each push, without WebKit and the handwriting reader [launchd](decisions/2026-10-22-launchd-node-agents.md).
- **AQ-18 Settings** `./current` names the page a tab showed last; when that one does not load, the start writes the newest that does; `pins/` holds each session's board [stores](decisions/2026-12-22-store-per-board.md). Agent env in the plists [launchd](decisions/2026-10-22-launchd-node-agents.md).
- **AQ-19 Observability** Logs in `~/Library/Logs/excalidraw-canvas*.log` and `devboard-backup.log`; `/health` and `/api/sync/status` [launchd](decisions/2026-10-22-launchd-node-agents.md).

## Realtime

- **RQ-1 Source and format** Excalidraw elements as JSON; each change carries only the changed elements [merge](decisions/2026-10-23-offline-first-element-merge.md).
- **RQ-2 Transport** Tabs open a WebSocket to the server (deflate over 1 KB); the server fans out each change. Agents use REST through `bin/draw` [merge](decisions/2026-10-23-offline-first-element-merge.md).
- **RQ-3 Viewer** Excalidraw in a browser page, installed on the iPad as a PWA; it opens from its cache, never from the network [library](decisions/2026-12-22-library-on-the-device.md).
- **RQ-4 Idle cost** N/A: nothing streams; a message goes only when an element changes.
- **RQ-5 Lag** A page opens from the device; changed elements come after [library](decisions/2026-12-22-library-on-the-device.md). Videos play only on screen [media](decisions/2026-11-02-content-addressed-media.md).
- **RQ-6 Input back** The owner's edits come from the tab (header `x-devboard-tab`); agents' come over REST [scratch](decisions/2026-10-22-scratch-areas-server-hidden.md). Notes go to sessions over SSE [notes](decisions/2026-10-22-notes-to-sessions-sse.md).
- **RQ-7 Who may connect** A signed-in device, by its session cookie, on the tunnel's port; this Mac on the other [door](decisions/2026-12-22-passkey-door.md).
- **RQ-8 Viewer crash** No effect on the board: the server holds it. Unsent edits wait in IndexedDB [merge](decisions/2026-10-23-offline-first-element-merge.md).
- **RQ-9 Attention** N/A on the iPad. A note prints one line in the session's Monitor; the VS Code extension can press Enter [notes](decisions/2026-10-22-notes-to-sessions-sse.md).

## How it works

The mechanisms the cards name, explained step by step.

<!-- notes: made by record.mjs --write; do not edit -->

- [Content-addressed media: sha256 of the encoded mp4 names it; a source-hash alias skips re-encodes](how-it-works/content-addressed-media.md): An upload streams to disk while hashed. ffmpeg encodes it with fixed flags; the output's sha256 names the file. A board element links `/media/<sha>.mp4`; the bytes stay out of the scene.
- [Per-element merge: version, then lower versionNonce, with a copy per page in IndexedDB](how-it-works/per-element-merge.md): Each element carries `version` and `versionNonce`. Mac and tabs keep, per element, the higher version, then the lower nonce. A tab pushes only elements whose stamp differs from what the Mac last confirmed.

<!-- /notes -->

## Timeline

<!-- timeline: made by record.mjs --write; do not edit -->

Every choice as problem → card: [TIMELINE.md](TIMELINE.md).

### Sync

- 2026-11-02 [Board pins: every command names its board; closed boards refused](decisions/2026-11-02-commands-name-their-board.md) → 2026-12-22 [A store per board: the server writes any page, open or not](decisions/2026-12-22-store-per-board.md) (current)
- 2026-11-02 [Board switch: draw the local replica, then pull only changed elements](decisions/2026-11-02-switch-replica-then-delta.md) → 2026-12-22 [Every page on the device; page actions wait in an outbox](decisions/2026-12-22-library-on-the-device.md) (current)

### Trust

- 2026-10-22 [Remote access: Cloudflare tunnel behind Cloudflare Access](decisions/2026-10-22-tunnel-behind-access.md) → 2026-12-22 [Own door: passkeys on a second port, a session for a year](decisions/2026-12-22-passkey-door.md) (current)

<!-- /timeline -->
