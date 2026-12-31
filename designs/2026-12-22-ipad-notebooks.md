# Devboard on the iPad: own address, passkey, full offline, notebooks (2026-12-22, WA-1867)

William picked: a passkey login that lasts a year; every board on the iPad, working with the Mac asleep; a notebook is a folder and its boards are pages. Address: `devboard.williamjin.dev`.

## Requirements

1. William can open Devboard from the iPad home screen and draw, at any time, with or without the Mac.
2. William can keep notebooks: make, turn, order, move and restore pages.
3. A Claude session can draw on any board while William is on another one.

Out of scope: a native app (adds builds and updates for Pencil squeeze only); other users; live cursors; text merge inside one text box (one owner, rare).

## Non-functional requirements

| Row | Number | Measured or guessed | Source |
|---|---|---|---|
| Load | 1 person, 1 to 3 tabs, 1 to 5 agents. Peak about 1 write/s per board (1.2 s debounce) | guessed | `AUTO_SYNC_DEBOUNCE_MS`, `pins/` |
| Latency | Page turn: drawn under 100 ms p50, 300 ms p99, from the device. A save: under 400 ms on the Mac | measured for the save: 306 ms on the largest board (4.6 MB) | node timing, 12-22; the page turn is the target of `switch-bench.mjs` |
| Cost ceiling | $0. Cloudflare Free (tunnel, DNS), GitHub Free private repo | measured | the account's plan |
| Durability | No confirmed edit lost. An unsent edit is lost only if the iPad itself is lost | guessed | design goal |
| Recovery | Device: 0 s (opens from its own copy). Mac disk loss: last nightly push, up to 24 h of boards | measured | `agent.mjs backup`, 03:30 |
| Growth | Today 17 boards, 17 MB JSON, 5 MB images, 16 MB video. In 12 months about 150 pages, 150 MB. First to break: the first sync of a new device: 20 pages take 4 to 7 s through the tunnel | guessed; the sync is measured | `du`; two live runs, 12-22 |
| Writers | One server process writes `projects/`. Clients write only through it. `git commit` writes `.git` | measured | `agent.mjs`, `lsof` |
| Readers | The nightly backup (reads all boards), `draw project` (lists folders) | measured | `agent.mjs`, `bin/draw` |
| Blast radius | Mac asleep: agents and sync wait; drawing does not. Tunnel down: the same. One broken board file: that board only | measured | "Stall test" below, `check-boards.mjs` |
| Alert | The page says "Offline", or "3 pages to send"; "Signed out" when the session ended. Backup job failure: launchd log | measured | `SaveState.tsx`, `check-offline.mjs` |

## Options: the sync core

| | How | For | Against |
|---|---|---|---|
| **A. Extend our per-element merge (pick)** | Each element keeps `version` and `versionNonce`; Excalidraw's own rule picks the winner. Add stable page ids, an outbox for page actions, a store per board | In use since October with no lost edit. Files stay plain JSON that agents read. The change is where edits go, not how they merge | Two edits to one element: one wins. The loser is kept in `conflicts.jsonl` |
| B. Yjs + y-indexeddb + Hocuspocus | A CRDT document per board | The standard framework; merges text; offline and history built in | Excalidraw elements would still be last-writer-wins maps, so the result is the same merge. Every agent write path is rewritten. Pen strokes grow the log |
| C. Automerge | A CRDT with full history per change | Best history | Slow on large documents of pen points; the same rewrite |
| D. Boards in a Cloudflare Durable Object | The cloud holds the record | Live with the Mac asleep, across devices | A second record to keep in step with the Mac, where the agents work |

Priorities: never lose an edit > works with no Mac > agents keep plain files > less code. A meets all four. Switch to B when two people edit one board at once.

## Design

Drawings, kept on the Devboard itself (notebook Architecture): [the parts](2026-12-22-devboard.png), [an edit's way to the Mac](2026-12-22-devboard-sync.png), [page history](2026-12-22-devboard-history.png). The `.excalidraw` files beside them are the sources.

```
iPad app (home screen)                      Cloudflare            Mac
┌──────────────────────────────┐                        ┌─────────────────────────────┐
│ shell: precached, opens first│   devboard.williamjin.dev │ door 127.0.0.1:3102: passkey│
│ IndexedDB                    │  ── tunnel ──────────▶ │ session on every request     │
│  tree, page:<id>, files      │                        │            │                 │
│  outbox: page actions        │  ◀── WebSocket ─────── │ one server: a store per board│
│  pending: elements ≠ ack     │                        │ projects/<notebook>/<page>/  │
└──────────────────────────────┘                        │            │                 │
                                                        │ git: page history, nightly   │
 agents: draw CLI ── 127.0.0.1:3100 (this Mac only) ──▶ │ push to a private repo       │
                                                        └─────────────────────────────┘
```

### 1. A store per board (serves: load, blast radius)

- `core/board-store.ts` holds one store per board: elements, files, snapshots, its folder lock. It loads on first use.
- `x-canvas-project` names the board (path or id). The server runs the request on that store. Refusals (409 "board is not open") end.
- Each socket names the page it shows. Edits go to the sockets on that page; every socket gets `page_changed {page, rev, by}`.
- `current` is now only "the page a tab showed last": the default board for a session's first command.
- `draw project open X` makes and pins a board. It no longer moves William's screen. `draw project show X` does.

### 2. Pages and notebooks (serves: durability)

- Each folder gets `page.json`: `{id, order, paper}`. The id is made once, on the device that made the page, and never changes. Names and places can.
- `order` is a fractional index (`fractional-indexing`, already a dependency), so a reorder writes one page.
- Old paths keep working for agents: a move writes `aliases.json` (old path → id).
- `POST /api/tree/ops` takes a list: create, rename, move, order, star, paper, delete, undelete. Each has an op id; the server skips one it has applied. A taken name gets the next free number.
- `order` changes a page's place in the notebook it names, and nothing if the page has left it. So a shelf arranged offline cannot pull back a page another device moved.
- Conflicts: the last action to reach the Mac wins. A page edited on the iPad and deleted on the Mac comes back with its edits.

### 3. Full offline (serves: latency, durability)

- On connect: send the outbox, get the tree, then for each page whose `rev` differs: push its pending elements, pull its delta. The page on screen goes first.
- Every page, image and thumbnail is kept on the device. Videos stream; offline they show their poster.
- A page opens from the device, always. The Mac's delta merges after.
- `navigator.storage.persist()`, and a home screen app is exempt from Safari's 7-day cleanup (webkit.org/tracking-prevention).

### 4. The door (serves: cost, blast radius)

- Two listeners, one app. `3100` is this Mac only, as today. `3102` is the tunnel's: every `/api`, `/media` and socket needs a session. The code trusts the port, never a header.
- The page's own code is public (it is a public repo). So an expired login still opens the app, from the device, and asks for Face ID over it. A blank screen has no path left.
- Passkeys: `@simplewebauthn/server` (MIT, 14.2). User verification required. Relying party `devboard.williamjin.dev`.
- A new device joins with a one-time code from the Mac: `draw invite` prints a link and a QR code. 50 bits, one use, 10 minutes by default, 5 tries.
- Session: a random 256-bit token in a `__Host-` cookie, `HttpOnly`, `Secure`, `SameSite=Strict`, 365 days, renewed daily on use. The Mac keeps only its hash, in `auth.json` (0600, gitignored). `draw devices` lists and removes them.
- `3100` answers only to its own host names, and its CORS rule drops from "any site" to local pages. Today any website open on the Mac could read the boards.

Options: Tailscale (nothing public, but the VPN must stay on); Cloudflare Access (one month at most, and its login page sits on another domain, which a home screen app cannot return from cleanly).

### 5. History (serves: durability, recovery)

- `projects/` is already a git repo. The server commits a page 3 minutes after its last edit, and at least every 20 minutes of steady work. No new store.
- The History sheet lists versions with a preview. Restore writes the old elements as new edits, so it syncs like any edit and can itself be undone from History.
- A merge that drops an edit writes the loser to `conflicts.jsonl`.

### 6. Notebook UI

Each part follows a named product. When a question comes up, look there first.

| Part | Follows | What we take |
|---|---|---|
| Library | Apple Books, Kindle | Recent on top, then books with covers; a tap opens the book on its pages |
| Notebook cover | Goodnotes, Notability | An outline with a light wash in one of 8 soft colours, the name below it. A chapter is a small pile of pages |
| Chapters, contents | Goodnotes outlines, Apple Books | Chapters indented under the notebook, their pages under them, each folds; a page number at the right |
| Page slider | Apple Books, Kindle | A slider under the strip; the page number and chapter show while it moves, the page opens on the lift, one tap goes back |
| Moving things | iPad Files, Notion | Hold and drag; a line shows the place, a tint shows "into"; held still over a closed one, it opens |
| Sidebar, menus, rename in place | Notion | One text edge, counts on the right, a menu per row |
| Chapter bar on the pager | YouTube's chapters, Kindle | A piece per chapter with a gap between; the name and the count over it |
| Page strip, page counter | Goodnotes, Apple Freeform | The count opens thumbnails; past the last page is a new one |
| Toolbar | Apple Freeform, Goodnotes | One floating row; at the thumb on a phone |
| History | Google Docs, Figma | Days, a line per version, who edited, the page as it was |
| Shapes | Hello Interview's diagrams | Real shapes for a queue, a cache, a database; thin lines, no coloured boxes |
| Text size | Google Docs, Notion | Styles by name, one tap each; a slider and a typed value for the rest |
| Arrow ends | Figma, Lucidchart | Both ends as pictures; six pairs in one tap; the crow's feet of a database diagram |

- **Cover flight**: the cover moves from its tile to the title, and back. Only the cover is lifted off the page, so a tap lands at any moment.
- **Shapes**: 17 drawn shapes in `core/shapes.ts`. An agent names one (`queue`, `cache`, ...), the iPad has them in the Icons panel under "Diagram shapes". One shape is one group: its lines follow when it is resized.
- **Text size**: Title 64, Heading 48, Subheading 36, Body 28, Small 20 (`TEXT_STYLES`), in the style panel and behind the size on the bar over the words. A style sets the size only; nothing remembers which style was picked. Moving the slider is one Undo step.
- **Arrow ends**: 15 ends for each side, a swap, six pairs. Excalidraw 0.18.1 draws three of the six crow's feet; `scripts/crow-feet.mjs` patches in the rest for the canvas and the Mac's pictures, under the names of its next version. Delete it at that upgrade.
- **Things that differ** say "Mixed", and no choice is marked.
- **Keys after a click**: a mouse click on a tool or in the panel gives the keyboard back to the page (`keys.ts`), so ⌘Z works at once.
- **Pager**, bottom centre: the chapter, `3 / 12`, and a bar with one piece per chapter, filled up to this page (12-26). Pages before the first chapter show the notebook's name. No chapters: the count over one bar. Over 16 chapters (`PIECES`): three pieces, what is before, this chapter, what is after. Its width is the same on every page, so the arrows never move under the finger. Tap it: the strip of pages opens above it. On the last page `›` is `+`.
- **Turn**: swipe along the pager, or from the left or right screen edge with one finger. One finger inside the page still pans. The page follows the finger; release commits by velocity.
- **Strip**: thumbnails in order, drag to reorder, `+` at the end, a menu per page (rename, move, duplicate, delete with undo). It opens on pictures; a switch shows the contents.
- **Chapters** (12-24): a notebook in a notebook, up to 4 deep. Pages, slider and numbers run through the whole notebook. A chapter shows the number of its first page. Card: `decisions/2026-12-24-chapters-are-nested-notebooks.md`.
- **Order**: a new page or chapter goes last, so a shelf starts in the order it was made. "Arrange by" date created, last edit or name writes a new order once, with Undo.
- **Drag**: one drag layer (`shelf-drag.tsx`) for tiles, contents, sidebar and strip. Alt and an arrow does the same from the keys. `@dnd-kit/sortable` stays out: it sorts one list, and here a thing goes between lists and into tiles.
- **A new page asks for its name** in a small field under the title. It is optional: 7 s, or the first stroke, and it goes. The keyboard opens in the same tap.
- **Above the keyboard**: while a name is typed, its list scrolls, or the strip rises, until the field is clear (`aboveKeyboard.ts`).
- **Paper**: plain, dots, lines, grid. Drawn by CSS behind a clear canvas, so it costs nothing per stroke. A new page takes the paper of the page before it.
- Each page keeps its own zoom and place on this device.

Field ranking (ST-36). Page tile: picture, name, "changed by Claude" mark, time. Notebook tile: pictures, name, page count. Pager: the page number, the chapter, how far along, then the arrows.

| State | Shows | Entered by | Next | Motion |
|---|---|---|---|---|
| First run, not joined | Sign-in card: Face ID, or a code | first open | joined | card rises 200 ms, blur clears |
| Joined, first sync | The last page, then the rest; the Library says "12 of 17 pages are on this iPad" | join | synced | count rolls |
| Synced | Nothing; a check in the header | sync ends | offline, saving | icon crossfade |
| Offline | "Offline"; with waiting pages, "2 pages to send" | Mac or network away | syncing | icon crossfade |
| Signed out | The page stays, editable; the header says "Signed out", a card asks for Face ID | 401 | synced | card rises, fades out |
| Turning | The next page follows the finger; a second turn carries on from where the sheet is | drag, arrows | page shown, or back | 1:1, then a 260 ms spring |
| A notebook opens | Its cover in the title, its pages | tap | library | the cover flies, 280 ms |
| Empty notebook | One button: First page | open | one page | tiles blur in |
| Look | Light, dark or as the device | switch | any | the page crossfades, 200 ms |
| Page not on this device | "This page is still on the Mac" and its thumbnail | offline, before first sync | shown | fade |
| Last page | `+` in place of `›` | turn | new page | icon crossfade |
| One page | `1 / 1` and `+` | open | two pages | count rolls |
| Many pages (150) | The strip scrolls to the open page | open strip | any | rises 200 ms |
| Long name | Two lines, then an ellipsis | rename | any | none: text wraps in place |
| Delete, move, add | The tile goes, the others close up; delete has a toast with Undo | menu, drag | undone or gone | shrinks 160 ms, the rest slide 240 ms |
| New page | A field for its name under the title | any New page | named, or left as the day | rises 170 ms, leaves the same way |
| Held for a drag | The tile dims, a small copy follows the finger; a line or a tint shows the place | hold 250 ms, or move the mouse 6 px | dropped, or back with Escape | copy 1:1; the others slide 240 ms |
| Held still over a closed one | It opens, or unfolds | 700 ms | drop inside | the shelf's own change |
| Moved | Toast with Undo and Open | drop, Move to | undone, or that shelf | toast 220 ms |
| Slider in hand | The page number beside it, the chapter over the strip; the strip runs along | drag | the page opens on the lift | 1:1 |
| Jumped | "Back to page 2" beside the slider | lift | that page, or gone at the next jump | fades, its place is kept |
| Contents | Chapters with their pages | the switch | a page, or folded | fade; a fold slides 240 ms |
| Several picked | Checks at the right of each name, the tiles stay; a bar with the count, Move and Delete. A page picked with its chapter goes with it | Select | done, moved or deleted: nothing stays picked | rises, leaves the same way |
| Action refused by the Mac | Toast names it, the tree goes back | sync | synced | tile moves back |
| Narrow (390) | Header icons only, Starred and Deleted too; the strip is full width | resize | wide | none: a resize |
| Style panel, words picked | Five styles, a slider, the size | the style button | a style or a size set | the pick tints, 150 ms; the words follow the slider 1:1 |
| Style panel, arrow picked | Six pairs, Start or End, 15 ends, line width | the style button | an end set | the pick tints; the ends turn round with the side at once: used often |
| Picked things differ | "Mixed" | pick several | all the same after a pick | none: text in place |
| Style panel on a phone | It scrolls; the pager is hidden. Sideways it sits under the toolbar and the bar over the words hides | open | closed | the pager fades |

## Values to tune

`frontend/src/tune.ts`: turn spring (260 ms), edge zone (24 px), commit velocity (0.11 px/ms), paper step (32), paper ink (14 %), strip tile (132 px), hold to open (`HOLD_MS` in `shelf-drag.tsx`, 700 ms), name field stays (`LEAVES_MS` in `NewName.tsx`, 7 s), room above the keyboard (`GAP` in `aboveKeyboard.ts`, 72 px), history quiet time (3 min), text styles and the sizes' ends (`TEXT_STYLES`, `TEXT_MIN`, `TEXT_SLIDE`, `TEXT_MAX`), session length (365 days).

## Failures run by hand

| Failure | What happens |
|---|---|
| The server dies in the middle of a write | The file is written beside the old one, flushed, then renamed. The tab gets no answer, keeps the edit pending and sends it again: a no-op if it had landed |
| A push or op runs twice | Same stamp or same op id: skipped |
| The Mac sleeps for an hour | The socket closes; the page says "Offline". Edits and page actions wait. On wake they go up in order |
| The Mac answers in 30 s | Requests time out at 10 s and stay pending. Drawing never waits for one |
| A Claude session and the iPad change one element | Higher version wins; the loser goes to `conflicts.jsonl` |
| The iPad's clock is wrong | No rule reads a clock, except the times shown in History |
| Two devices turn or reorder at once | Each has its own page. The last order to arrive wins |
| One device arranges offline, another moves a page away | The page stays where it was moved |
| A chapter is restored, but its notebook now sits too deep | It comes back at the top level, with all its pages |
| A stolen iPad | `draw devices rm`: its next request gets 401. Boards already on it stay on it |
| A broken board file | That board answers 500 with its name. The others work, and the nightly backup takes them |

## Stall test

Run 2026-12-22 on a throwaway server, WebKit at 1180 x 820, Mac load 45 to 77: `kill -STOP` on the server for 5 minutes, then `kill -CONT`. Steady state: a stroke and a page turn cost the same with the server frozen.

| What | Steady | Frozen |
|---|---|---|
| A stroke, first touch to last | 32 ms | 20 to 30 ms |
| A page turn, tap to the end of its motion | 599 to 609 ms | 604 to 605 ms |
| Make a page, name it, draw on it | not timed | 1.4 s, the typing included |
| Reload: app and page | not timed | 330 ms |

- After 5 s the state said "Saving"; after 5 minutes, "3 pages to send".
- After `CONT`, every edit was on the Mac in 1.9 s, once. No page doubled, no error in the page.
- Nothing hung. Agents were not run during the freeze; they wait on the same process.
- A page turn's motion ends at 600 ms, not 300. The page itself turns on the tap and takes the pen at once; a touch ends the motion.
- The real address as a new device (Chromium, 12-22): invite to the first page 2 to 3 s, every page 4 to 7 s more, ready for offline 2.4 s after that. An agent's edit reaches the device in 0.3 to 0.4 s, his edit the Mac in 1.6 to 2.6 s.
- A fault these runs found: `agent.mjs` made the folder `current` names at each start. After a move or a delete that name was old, so a restart left an empty notebook with it, and an agent's `show` of that name was refused. The lines are gone.
- The network cut: `check-offline.mjs` (WebKit and Chromium), with create, rename, delete and revive.

## Order of work

1. Store per board. 2. Tree, ids, ops, history. 3. Offline client. 4. Door and address. 5. Home screen app. 6. Notebook UI. 7. Sort the boards; draw the architecture board. 8. The old address: it offered the new one once its unsent edits were up. William moved on 12-24; the address, its tunnel route and its code were removed on 12-25. Old copies in a browser on this Mac still go up once (`check-door.mjs old`).
9. William, 12-22: "after everything is done, i want you to do a few more ui sweeps" with the state map in hand, and self-compact between rounds. Each round: walk every row of the state table and each transition, list the faults, fix them, prove again.
10. Then a talk with William: moving Devboard to a server, and how to design that system.
