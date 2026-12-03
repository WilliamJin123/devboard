# devboard architecture

An iPad canvas the owner and Claude Code sessions draw on together, at draw.wrenautomation.com.

- **Canvas:** a fork of mcp_excalidraw in `app/`: Express + WebSocket server on 127.0.0.1:3100, Excalidraw page, boards on disk.
- **Agents:** the `draw` CLI (`bin/draw`) and the skill `excalidraw-skill` call its REST API. Notes go back to sessions over SSE.
- **Host:** three launchd agents on the Mac: canvas, Cloudflare tunnel, nightly board backup.

Each card in `decisions/` is one hard-to-change choice (an ADR). This page is the Q&A index; each answer links the current card.

<!-- sets: architecture-record-questions architecture-record-realtime-ui -->

## Runtime

- **AQ-1 Topology** One Node process on the Mac behind a Cloudflare tunnel; the page runs on the iPad as a PWA [launchd](decisions/2026-10-22-launchd-node-agents.md), [tunnel](decisions/2026-10-22-tunnel-behind-access.md).
- **AQ-2 Ownership and dependencies** Owns boards, media, notes and the `draw` CLI. Upstream mcp_excalidraw is a git remote; merges come by hand [fork](decisions/2026-10-15-fork-mcp-excalidraw.md).
- **AQ-3 Invariants** A command never writes to a board other than the one it names [pins](decisions/2026-11-02-commands-name-their-board.md). No agent read shows a Scratch frame [scratch](decisions/2026-10-22-scratch-areas-server-hidden.md). A retried push changes nothing [merge](decisions/2026-10-23-offline-first-element-merge.md).
- **AQ-4 Durable execution** N/A: no jobs. Each write is one request.
- **AQ-5 Queues and claims** N/A. The one queue is ffmpeg: one transcode at a time [media](decisions/2026-11-02-content-addressed-media.md).
- **AQ-6 Ordering and mutual exclusion** Single writer: Node runs one request at a time, so the board check and the write are one atomic step [pins](decisions/2026-11-02-commands-name-their-board.md). Concurrent edits [merge per element](how-it-works/per-element-merge.md) by `version`, then `versionNonce` [merge](decisions/2026-10-23-offline-first-element-merge.md).
- **AQ-7 Leases and dead-worker recovery** launchd restarts the canvas on exit [launchd](decisions/2026-10-22-launchd-node-agents.md). One `draw watch` per session name, held by a pid file [notes](decisions/2026-10-22-notes-to-sessions-sse.md).
- **AQ-8 Dead letters** N/A. Unsent tab edits wait in an IndexedDB outbox until they go up [merge](decisions/2026-10-23-offline-first-element-merge.md).
- **AQ-9 Idempotent retries** Per-element merge: a re-sent element with the same version and nonce is a no-op [merge](decisions/2026-10-23-offline-first-element-merge.md). Media are [named by content hash](how-it-works/content-addressed-media.md) [media](decisions/2026-11-02-content-addressed-media.md).

## Data

- **AQ-10 Store of record** `projects/<board>/canvas-state-v1.json`, written atomically per change; media in `projects/.media/` [boards](decisions/2026-10-22-boards-in-own-private-repo.md). Tabs keep replicas in IndexedDB [merge](decisions/2026-10-23-offline-first-element-merge.md).
- **AQ-11 Tenant isolation** N/A: one owner. Boards are separate files; a command names its board [pins](decisions/2026-11-02-commands-name-their-board.md).
- **AQ-12 Format changes** The state file has `schemaVersion`; elements keep Excalidraw's own shape [fork](decisions/2026-10-15-fork-mcp-excalidraw.md).
- **AQ-20 Partitioning** By board: one state file each [boards](decisions/2026-10-22-boards-in-own-private-repo.md). Media by content hash [media](decisions/2026-11-02-content-addressed-media.md).

## Outside

- **AQ-13 Outside services** Cloudflare (tunnel, Access) [tunnel](decisions/2026-10-22-tunnel-behind-access.md); GitHub for the board backup [boards](decisions/2026-10-22-boards-in-own-private-repo.md). ffmpeg runs local [media](decisions/2026-11-02-content-addressed-media.md).
- **AQ-14 Caps** One transcode at a time; media ≤720 px [media](decisions/2026-11-02-content-addressed-media.md). No request caps: Access lets in one person [tunnel](decisions/2026-10-22-tunnel-behind-access.md).
- **AQ-15 Secrets** `tunnel.token`, gitignored. No app login: Access holds the door [tunnel](decisions/2026-10-22-tunnel-behind-access.md).
- **AQ-16 Human approval** N/A: agents draw freely; Scratch frames keep the owner's rough work from them [scratch](decisions/2026-10-22-scratch-areas-server-hidden.md).

## Run and change

- **AQ-17 Release** No CI. `npm run build` in `app/`, then `./install.sh` restarts the agents. `npm run gates` and `npm test` in `app/` are the checks [launchd](decisions/2026-10-22-launchd-node-agents.md).
- **AQ-18 Settings** `./current` names the open board; `pins/` holds each session's board [pins](decisions/2026-11-02-commands-name-their-board.md). Agent env in the plists [launchd](decisions/2026-10-22-launchd-node-agents.md).
- **AQ-19 Observability** Logs in `~/Library/Logs/excalidraw-canvas*.log` and `devboard-backup.log`; `/health` and `/api/sync/status` [launchd](decisions/2026-10-22-launchd-node-agents.md).

## Realtime

- **RQ-1 Source and format** Excalidraw elements as JSON; each change carries only the changed elements [merge](decisions/2026-10-23-offline-first-element-merge.md).
- **RQ-2 Transport** Tabs open a WebSocket to the server (deflate over 1 KB); the server fans out each change. Agents use REST through `bin/draw` [merge](decisions/2026-10-23-offline-first-element-merge.md).
- **RQ-3 Viewer** Excalidraw in a browser page, installed on the iPad as a PWA; vite-plugin-pwa caches the code [merge](decisions/2026-10-23-offline-first-element-merge.md).
- **RQ-4 Idle cost** N/A: nothing streams; a message goes only when an element changes.
- **RQ-5 Lag** A board switch draws the local replica first, then pulls only changed elements [switch](decisions/2026-11-02-switch-replica-then-delta.md). Videos play only on screen [media](decisions/2026-11-02-content-addressed-media.md).
- **RQ-6 Input back** The owner's edits come from the tab (header `x-devboard-tab`); agents' come over REST [scratch](decisions/2026-10-22-scratch-areas-server-hidden.md). Notes go to sessions over SSE [notes](decisions/2026-10-22-notes-to-sessions-sse.md).
- **RQ-7 Who may connect** Only requests with the Access JWT reach the Mac; the server binds 127.0.0.1 [tunnel](decisions/2026-10-22-tunnel-behind-access.md).
- **RQ-8 Viewer crash** No effect on the board: the server holds it. Unsent edits wait in IndexedDB [merge](decisions/2026-10-23-offline-first-element-merge.md).
- **RQ-9 Attention** N/A on the iPad. A note prints one line in the session's Monitor; the VS Code extension can press Enter [notes](decisions/2026-10-22-notes-to-sessions-sse.md).

## How it works

The mechanisms the cards name, explained step by step.

<!-- notes: made by record.mjs --write; do not edit -->

- [Content-addressed media: sha256 of the encoded mp4 names it; a source-hash alias skips re-encodes](how-it-works/content-addressed-media.md): An upload streams to disk while hashed. ffmpeg encodes it with fixed flags; the output's sha256 names the file. A board element links `/media/<sha>.mp4`; the bytes stay out of the scene.
- [Per-element merge: version, then lower versionNonce, with a replica per board in IndexedDB](how-it-works/per-element-merge.md): Each element carries `version` and `versionNonce`. Mac and tabs keep, per element, the higher version, then the lower nonce. A tab pushes only elements whose stamp differs from what the Mac last confirmed.

<!-- /notes -->

## Timeline

<!-- timeline: made by record.mjs --write; do not edit -->

Every choice as problem → card: [TIMELINE.md](TIMELINE.md).

<!-- /timeline -->
