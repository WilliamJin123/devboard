# devboard timeline

<!-- timeline: made by record.mjs --write; do not edit -->

Each choice as problem → card, oldest first, by area. Indented: a later card that replaces or extends the one above. The why and the options are in each card; the front page is [ARCHITECTURE.md](ARCHITECTURE.md).

## Data

- **2026-10-22** The code repo went public; boards hold private work and must be backed up.
  → [Boards in their own private git repo, committed and pushed nightly](decisions/2026-10-22-boards-in-own-private-repo.md)
- **2026-11-02** An mp4 plays on a board, stored once, and opening a board downloads no video.
  → [Videos: content-addressed media store, linked from an embeddable](decisions/2026-11-02-content-addressed-media.md)

## Notes

- **2026-10-22** The owner sends a note from the iPad (text, selection, a marked box) to one running Claude Code session.
  → [SSE note stream: a JSONL log, one listener per Claude session](decisions/2026-10-22-notes-to-sessions-sse.md)
- **2026-10-22** Rough work on the board must not steer an agent.
  → [Scratch areas: the server hides them from every agent read](decisions/2026-10-22-scratch-areas-server-hidden.md)

## Runtime

- **2026-10-15** An iPad canvas the owner and Claude Code sessions draw on together, kept on disk.
  → [Fork mcp_excalidraw into app/, history kept, upstream as a remote](decisions/2026-10-15-fork-mcp-excalidraw.md)
- **2026-10-22** The canvas, the tunnel and the backup must be up at login and restart on exit, reading files in ~/Documents.
  → [Three launchd agents, each `node agent.mjs <mode>`](decisions/2026-10-22-launchd-node-agents.md)

## Sync

- **2026-10-23** The iPad loses the network and the canvas must keep working; a reconnect must not lose or duplicate edits.
  → [Offline first: IndexedDB replica per board, per-element merge by version](decisions/2026-10-23-offline-first-element-merge.md)
- **2026-11-02** One board is open at a time. An agent wrote to whichever was open; the owner switched mid-job and six films landed on the wrong board.
  → [Board pins: every command names its board; closed boards refused](decisions/2026-11-02-commands-name-their-board.md)
- **2026-11-02** A switch sent the whole board (2.5 MB): 2–3 s on the iPad.
  → [Board switch: draw the local replica, then pull only changed elements](decisions/2026-11-02-switch-replica-then-delta.md)

## Trust

- **2026-10-22** The iPad reaches the Mac's canvas from anywhere; nobody else may.
  → [Remote access: Cloudflare tunnel behind Cloudflare Access](decisions/2026-10-22-tunnel-behind-access.md)

<!-- /timeline -->
