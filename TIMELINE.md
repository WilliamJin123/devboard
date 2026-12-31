# devboard timeline

<!-- timeline: made by record.mjs --write; do not edit -->

Each choice as problem → card, oldest first, by area. Indented: a later card that replaces or extends the one above. The why and the options are in each card; the front page is [ARCHITECTURE.md](ARCHITECTURE.md).

## Data

- **2026-10-22** The code repo went public; boards hold private work and must be backed up.
  → [Boards in their own private git repo, pushed every hour](decisions/2026-10-22-boards-in-own-private-repo.md)
- **2026-11-02** An mp4 plays on a board, stored once, and opening a board downloads no video.
  → [Videos: content-addressed media store, linked from an embeddable](decisions/2026-11-02-content-addressed-media.md)
- **2026-12-22** The owner wants to see and restore earlier versions of a page. The nightly backup kept one a day.
  → [Page history: a git commit per page after 3 quiet minutes](decisions/2026-12-22-page-history-in-git.md)

## Drawing

- **2026-12-24** The iPad turns Pencil writing into text only in native text fields (Scribble). A web page gets the strokes and no reader.
  → [Handwriting to text: Apple's own reader, on the Mac](decisions/2026-12-24-handwriting-read-on-the-mac.md)
- **2026-12-30** He wants bullets, numbers, checkboxes, levels, bold words and links in the words on a page. Excalidraw's text is one string with one look.
  → [Lists, bold and links: Excalidraw's own text, with the look beside the words](decisions/2026-12-30-lists-are-plain-letters.md)

## Notebooks

- **2026-12-24** He wants chapters and subchapters in a notebook, pages and notebooks he can move, and everything in the order it was made. Nested notebooks existed, but looked like books inside a book.
  → [Chapters are nested notebooks; the shelf keeps one order that he sets](decisions/2026-12-24-chapters-are-nested-notebooks.md)

## Notes

- **2026-10-22** The owner sends a note from the iPad (text, selection, a marked box) to one running Claude Code session.
  → [SSE note stream: a JSONL log, one listener per Claude session](decisions/2026-10-22-notes-to-sessions-sse.md)
- **2026-10-22** Rough work on the board must not steer an agent.
  → [Scratch areas: the server hides them from every agent read](decisions/2026-10-22-scratch-areas-server-hidden.md)

## Runtime

- **2026-10-15** An iPad canvas the owner and Claude Code sessions draw on together, kept on disk.
  → [Fork mcp_excalidraw into app/, history kept, upstream as a remote](decisions/2026-10-15-fork-mcp-excalidraw.md)
- **2026-10-22** The canvas and the tunnel must be up at login and restart on exit, reading files in ~/Documents; backup and push run on a timer.
  → [Four launchd agents, each `node agent.mjs <mode>`](decisions/2026-10-22-launchd-node-agents.md)

## Sync

- **2026-10-23** The iPad loses the network and the canvas must keep working; a reconnect must not lose or duplicate edits.
  → [Offline first: IndexedDB replica per board, per-element merge by version](decisions/2026-10-23-offline-first-element-merge.md)
- **2026-11-02** One board is open at a time. An agent wrote to whichever was open; the owner switched mid-job and six films landed on the wrong board.
  → [Board pins: every command names its board; closed boards refused](decisions/2026-11-02-commands-name-their-board.md) (replaced)
  - **2026-12-22** replaces: One board was open at a time. A Claude session got 409 whenever the owner looked at another board, and the iPad could not sync a page it did not show.
    → [A store per board: the server writes any page, open or not](decisions/2026-12-22-store-per-board.md)
- **2026-11-02** A switch sent the whole board (2.5 MB): 2–3 s on the iPad.
  → [Board switch: draw the local replica, then pull only changed elements](decisions/2026-11-02-switch-replica-then-delta.md) (replaced)
  - **2026-12-22** replaces: Only boards opened before worked offline, and make, rename, move and delete needed the Mac. The owner wants the iPad to be whole with the Mac asleep.
    → [Every page on the device; page actions wait in an outbox](decisions/2026-12-22-library-on-the-device.md)

## Trust

- **2026-10-22** The iPad reaches the Mac's canvas from anywhere; nobody else may.
  → [Remote access: Cloudflare tunnel behind Cloudflare Access](decisions/2026-10-22-tunnel-behind-access.md) (replaced)
  - **2026-12-22** replaces: Access asks again after a month at most. Its login page is on another domain, which a home screen app cannot come back from: the iPad showed a blank screen.
    → [Own door: passkeys on a second port, a session for a year](decisions/2026-12-22-passkey-door.md)

<!-- /timeline -->
