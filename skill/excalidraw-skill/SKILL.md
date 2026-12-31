---
name: excalidraw-skill
description: Excalidraw canvas toolkit for creating, editing, and refining diagrams on a live canvas. Use when an agent needs to (1) draw or lay out diagrams, (2) iteratively refine them by describing the scene and screenshotting its own work, (3) export/import .excalidraw files or PNG/SVG images, (4) save/restore canvas snapshots, (5) convert Mermaid to Excalidraw, or (6) perform element-level CRUD, alignment, distribution, grouping, duplication, and locking. Primary interface is the bundled CLI (draw <command>) which auto-starts the canvas server; MCP tools and a REST API are equivalent alternatives.
---

# Excalidraw Skill

## Step 0: Pick an Interface

Three interfaces drive the same live canvas. Pick the first one that applies:

1. **MCP tools** — if `excalidraw/*` tools (e.g. `batch_create_elements`) are in your tool list, prefer them: results land directly in your context, and screenshots come back as images without touching disk.
2. **CLI** (default when no MCP tools are present):
   ```bash
   draw <command>
   ```
   `draw` runs this repo's own build (`app/dist/bin.js`) against the launchd canvas.
3. **REST API** (last resort, e.g. from application code): HTTP endpoints on `http://127.0.0.1:3100` — see `references/cheatsheet.md` for payloads.

### This Mac's setup

- The setup is called **Devboard**: repo `~/.config/devboard` (public code, WilliamJin123/devboard; his pages are in a private repo of their own). `devboard` and `draw` are the same CLI.

- Canvas runs under launchd at `http://127.0.0.1:3100`, saved to disk per project. Never `draw start`; if `draw status` fails, run `~/.config/devboard/install.sh`.
- Pages: a board is a page in a notebook, named `<notebook>/<page>` (`draw project` lists them). Each session works on one page: its first `draw` command takes the page William had open last; `draw project open <path>` changes it (made if new, his screen stays put); `--board <path>` names one for a single command. You can draw on any page, whatever he looks at. Turn his screen only when he asks: `draw project show <path>`. A page keeps its old names after a move. `draw project rm <path>` puts one in Deleted.
- Videos: `draw video <file.mp4> [x y] [--width 240] [--id <id>]` stores the mp4 once (deduped by bytes) and places it; it plays on screen only.
- Icons: `draw icon <name> <x> <y>` places a library item (brand logos: YouTube, LinkedIn, X, TikTok, Gmail, Stripe, Cal.com, Instantly...; system design: Kafka, Postgres, Redis, load balancer, queue...; sticky notes, stick figures, wireframe parts). `draw icon --list` for names; matching is case-insensitive, then substring. Same library he has in the iPad's Library panel.
- William draws on his iPad at **https://devboard.williamjin.dev** (his passkey; `draw invite` lets a new device in). Tell him that URL, never localhost. It works with the Mac asleep and sends what he drew later.
- His strokes are `freedraw` elements: `describe` lists them, but read them with `screenshot`. Handwritten labels are read from the screenshot; confirm any you're unsure of.
- Pair loop: `describe` + `screenshot` → add or tidy → `screenshot` to check. Don't delete or move his strokes unless he asks; `snapshot save` before a big rework.
- Save finished diagrams with `export --out <repo>/designs/<name>.excalidraw`.
- Notes from the canvas: William selects shapes, taps **Send to Claude**, and types or speaks a note. The SessionStart hook (`bin/session-hook`) tells each session to listen as `cc-<first 8 of its session id>`: run `draw watch --once --name cc-<id>` with Bash in the background, act on the note when it exits, then start it again. His "To" picker lists every live session by its name; ones not listening are greyed out. Outside that hook, `draw watch --name <name>` in the **Monitor** tool (timeout_ms 1800000, re-arm on expiry) also works.
- Each note is one line: `[canvas note <id>] project <p>, marked area | N shape(s) at x y wxh: "<text>". Look: <command>`. A marked area is a box William dragged over the canvas. Run the Look command (`draw screenshot --area x,y,w,h`, `--ids ...` or `draw describe`), read the image, then do what the note asks. The scene is saved before the note goes out. `project` names the page it came from: draw there.
- Scratch areas: a frame named `Scratch…` holds William's rough work. You never see what is inside it (reads, search, screenshots and notes all skip it). Do not draw inside it, and do not move or delete it (the server refuses). A clear or a replace keeps it.
- A restarted watch with the same name gets the notes it missed. A new name gets the notes no one heard: those to it, and those to all from the last day. `--all` replays the last 200.

Screenshots and image exports render headless inside the canvas server, so you never need a browser tab to check your own work. Only mermaid conversion and viewport control need an open tab (CLI exits with code 4 when it's missing; ask William to open the iPad page).

### CLI Quick Reference

Results are JSON on stdout — except `describe` (plain text) and raw-content output when `--out` is omitted (`export` scene JSON, `screenshot --format svg`). Diagnostics on stderr. Exit codes: 0 ok, 1 error, 2 usage, 3 canvas unreachable, 4 browser tab required (only `mermaid` and `screenshot --renderer browser`).

| Task | Command |
|------|---------|
| Start / stop / inspect server | `start`, `stop`, `status` |
| Create elements (batch) | `add elements.json` or `echo '[...]' \| add` or `add --one '{...}'` |
| Multi-op patch in one call | `apply patch.json` — `{"create":[...],"update":[{"id":"a","set":{...}}],"delete":[...]}` |
| Read one / query many | `get <id>`, `query [--type t] [--bbox x0,y0,x1,y1] [--filter k=v] [--filter-json '{...}']` |
| Update / delete | `update <id> --set '{...}'`, `delete <id> [...]` |
| Understand the scene | `describe` (plain-text summary: ids, positions, labels, connections) |
| See the scene | `screenshot [--out f.png]` (PNG without `--out` → temp file path in JSON; SVG without `--out` → raw SVG) |
| Layout operations | `arrange align\|distribute\|group\|ungroup\|lock\|unlock\|duplicate --ids a,b,c [--to left\|horizontal\|...]` |
| Scene files | `export [--out scene.excalidraw]`, `import [scene.excalidraw|-] [--replace]` — a `.excalidraw.md` out path writes Obsidian's format (see File I/O) |
| Mermaid → canvas | `mermaid [diagram.mmd|-]` (or stdin) |
| Snapshots | `snapshot save\|list\|restore <name>` |
| Share link | `share` (encrypted upload → excalidraw.com URL) |
| Wipe canvas | `clear --yes` |
| Install / upgrade this skill | `install-skill --dir <skills-root>` (agent chooses project/global root) |

### Element Format (CLI and MCP)

The CLI and MCP tools accept the same agent-friendly format and normalize it automatically:

- **Labels**: put `"text": "My Label"` on any shape — converted to Excalidraw's bound-label format for you.
- **Bold and links in a text**: `"customData": {"look": {"bold": [[4, 8]], "links": [[14, 18, "https://..."]]}}`, each as [from, to) in its `originalText`. They stay on their words when you change `text`. A written-out address is a link by itself; `#page=<page id>` links to a page. For a shape's label, set it on the bound text element.
- **Lists**: lines that start with `• `, `1. `, `☐ ` or `☑ `, four spaces for each level.
- **Arrow binding**: `"startElementId": "a"` / `"endElementId": "b"` — arrows auto-route to element edges.
- **fontFamily**: pass a string name (`"helvetica"`, `"cascadia"`, `"excalifont"`, ...) or string number `"1"`–`"8"`.
- **points**: both `[[x,y], ...]` tuples and `[{"x":..,"y":..}]` objects are accepted.
- **Patch updates**: in `apply`, update entries can use either direct fields (`{"id":"a","x":120}`) or a `set` object (`{"id":"a","set":{"x":120}}`). Do not mix both forms in one update entry.

**Raw REST is stricter**: labels must be `"label": {"text": "..."}`, bindings must be `"start": {"id": "..."}` / `"end": {"id": "..."}`. Only worry about this when POSTing to the API directly.

---

## Coordinate System

The canvas uses a 2D coordinate grid: **(0, 0) is the origin**, **x increases rightward**, **y increases downward**. Plan your layout before writing any JSON.

**General spacing guidelines:**
- Main path left to right in one row: who asks, the way in, services, stores
- 120px or more between shapes, 200px where the arrow has a label; 80–120px between rows
- A `shape` sizes itself. A plain rectangle needs `max(160, labelCharCount * 12)` by 60px (80px for two lines)
- Background/zone padding: 50px on all sides around contained elements

**The look (William, 2026-12-22): Hello Interview's diagrams.** One ink, thin lines, no fills, wide gaps. Leave out `strokeColor`, `strokeWidth`, `backgroundColor`, `fontFamily` and `fontSize`: what you leave out becomes the house style. Never coloured boxes, never a colour per layer. One `strokeColor` may mark the one thing the diagram is about.

**A page about a whole system** (architecture, a pipeline, a job): read `references/system-design-boards.md` first and draw it with `scripts/board.py`. It holds the order of the page, how to show triggers, gates, conditions and settings, and the words.

**Say what each part is.** Give `shape` in place of `type`; it sizes itself to its label:

| Group | `shape` |
|---|---|
| Clients | `user` `users` `agent` `phone` `tablet` `laptop` `desktop` `window` `browser` `tabs` `terminal` `tv` `sensor` `camera` |
| Compute | `service` `servers` `api` `function` `worker` `job` `model` `server` `container` `cluster` `chip` `payment` `monitor` |
| Network | `gateway` `balancer` `cloud` `internet` `cdn` `router` `firewall` `antenna` `limiter` `webhook` `socket` |
| Storage | `database` `replicas` `shards` `cache` `search` `vectors` `bucket` `archive` `disk` `warehouse` `notebook` `table` `entity` |
| Messaging | `queue` `stream` `topic` `message` `event` `bell` `chat` |
| Files | `document` `ghost` `file` `files` `folder` `code` `video` `image` `audio` `chart` `repo` |
| Flow | `step` `start` `decision` `circle` `hexagon` `data` `stage` `report` `triangle` `retry` `clock` |
| Security | `lock` `key` `shield` `gate` `auth` |
| Things | `pin` `car` `cart` `parcel` `ticket` `calendar` `coin` `heart` |
| Notes and groups | `zone` `area` `lane` `badge` `sticky` `speech` `brace` `check` `cross` `flag` |

`draw shapes` (MCP: `read_diagram_guide`) says when to use each one. Pick the shape that looks like the thing: `archive` for cold storage, `tabs` for a browser with tabs, `agent` for an AI agent. A `zone`, `area` or `lane` goes first, with its width and height.

- `{"shape": "bucket", "id": "s3", "x": 700, "y": 100, "text": "Photos"}`. One id is the whole shape: bind arrows to it, move, relabel or delete it by that id. To change its kind, add it again with the same id.
- Write a store's fields beside it as plain text (`Photos`, then `- photoId (PK)` lines). Notes are plain text, not boxes.
- `"strokeStyle": "dashed"` on an arrow means an event or background work.

---

## Layout Anti-Patterns (Critical for Complex Diagrams)

These are the most common mistakes that produce unreadable diagrams. Avoid all of them.

### 1. An area around other shapes is a `zone`

A plain rectangle puts its label in the middle, on top of what you place inside it. A `zone` puts it in the top left corner:
```json
{"shape": "zone", "id": "mac", "x": 50, "y": 50, "width": 800, "height": 400, "text": "On this Mac"}
```
Make it 40px larger than its contents on each side, 60px at the top.

### 2. Avoid cross-zone arrows in complex diagrams

An arrow from an element in one layout zone to an element in a distant zone will draw a long diagonal line crossing through everything in between. In a multi-zone infra diagram this produces an unreadable tangle of spaghetti.

**Design rule:** Keep arrows within the same zone or tier. To show cross-zone relationships, use annotation text or separate the zones so their edges are adjacent (no elements between them), and route the arrow along the edge.

If you must connect across zones, use an elbowed arrow that travels along the perimeter — never through the middle of another zone.

### 3. Use arrow labels sparingly

Arrow labels are placed at the midpoint of the arrow. On short arrows, they overlap the shapes at both ends. On crowded diagrams, they collide with nearby elements.

- Only add an arrow label when the relationship name is genuinely essential (e.g., protocol, port number, data direction).
- If you're adding a label to every arrow, reconsider — it usually adds visual noise, not clarity.
- Keep arrow labels to ≤ 12 characters. Prefer omitting them entirely on dense diagrams.

---

## Quality: Why It Matters (and How to Check)

Excalidraw diagrams are visual communication. If text is cut off, elements overlap, or arrows cross through unrelated shapes, the diagram becomes confusing and unprofessional — it defeats the whole purpose of drawing it. So after every batch of elements, verify before adding more.

### Quality Checklist

After each `add` / `apply` / `batch_create_elements`, take a screenshot and check:

1. **Text truncation** — Is all label text fully visible? Truncated text means the shape is too small. Increase `width` and/or `height`.
2. **Overlap** — Do any shapes share the same space? Background zones must fully contain children with padding.
3. **Arrow crossing** — Do arrows cut through unrelated elements? If yes, route them around using curved or elbowed arrows (see Arrow Routing below).
4. **Arrow-label overlap** — Arrow labels sit at the midpoint. If they overlap a shape, shorten the label or adjust the arrow path.
5. **Spacing** — At least 40px gap between elements. Cramped layouts are hard to read.
6. **Readability** — Font size ≥ 16 for body text, ≥ 20 for titles.
7. **Zone label** — In the middle of the area? It is a plain rectangle; add it again as a `zone`.

If you find any issue: **stop, fix it, re-screenshot, then continue.** Say "I see [issue], fixing it" rather than glossing over problems. Only proceed once all checks pass.

---

## Workflow: Drawing a New Diagram

### Mermaid vs. Direct Creation — Which to Use?

**Use `mermaid` / `create_from_mermaid`** when: the user already has a Mermaid diagram, or the structure maps cleanly to a flowchart/sequence/ER diagram with standard Mermaid syntax. It's fast and handles conversion automatically, though you get less control over exact layout.

**Create elements directly** when: you need precise layout control, the diagram type doesn't map to Mermaid well (e.g., custom architecture, annotated cloud diagrams), or you want elements positioned in a specific coordinate grid.

### Steps (CLI shown; MCP tools are 1:1 — see cheatsheet)

1. Plan your coordinate grid — map out tiers and x-positions before writing JSON. (MCP mode: `read_diagram_guide` says the same as this file.)
2. Optional fresh start: `draw clear --yes`
3. Create shapes and arrows in one call. Custom `id` fields (e.g. `"id": "auth-svc"`) make later updates easy:
   ```bash
   draw add - <<'EOF'
   [
     {"id": "app", "shape": "phone", "x": 0, "y": 40, "text": "iPhone"},
     {"id": "gw", "shape": "gateway", "x": 300, "y": 0, "text": "API gateway"},
     {"id": "files", "shape": "service", "x": 680, "y": 75, "text": "File service"},
     {"id": "db", "shape": "database", "x": 1060, "y": -40, "text": "File rows"},
     {"id": "s3", "shape": "bucket", "x": 1060, "y": 180, "text": "Files"},
     {"type": "arrow", "x": 0, "y": 0, "startElementId": "app", "endElementId": "gw"},
     {"type": "arrow", "x": 0, "y": 0, "startElementId": "gw", "endElementId": "files"},
     {"type": "arrow", "x": 0, "y": 0, "startElementId": "files", "endElementId": "db", "text": "status"},
     {"type": "arrow", "x": 0, "y": 0, "startElementId": "files", "endElementId": "s3", "text": "signed URL"}
   ]
   EOF
   ```
   (The `-` positional is optional — with no file argument, `add` reads stdin.)
4. `screenshot` → view the file → run the Quality Checklist → fix issues before the next batch.

---

## Arrow Routing — Avoid Overlaps

Straight arrows can cross through elements in complex diagrams. Use curved or elbowed arrows when needed:

**Curved arrows** (smooth arc over obstacles), bound at both ends:
```json
{
  "type": "arrow", "x": 0, "y": 0, "startElementId": "app", "endElementId": "s3",
  "points": [[0, 0], [650, -120], [0, 0]]
}
```
With x and y at 0, the middle point `[650, -120]` is a place on the canvas; the ends snap to the shapes. Three or more points bend on their own.

**Elbowed arrows** (right-angle / L-shaped routing):
```json
{
  "type": "arrow", "x": 100, "y": 100,
  "points": [[0, 0], [0, -50], [200, -50], [200, 0]],
  "elbowed": true
}
```

**When to use which:**
- Fan-out (one source → many targets): curved arrows with waypoints spread to avoid overlapping
- Cross-lane (connecting to side panels): elbowed arrows that go up, then across, then down
- Long horizontal connections: curved arrows with a slight vertical offset

**Rule:** If an arrow would pass through an unrelated shape, add a waypoint to route around it.

---

## Workflow: Iterative Refinement

Pairing `describe` with `screenshot` is what makes this skill powerful.

- **`describe`** (`describe_scene` in MCP) → structured text: element IDs, types, positions, labels, connections. Use it to know *what's on the canvas* before making programmatic updates (find IDs, understand bounding boxes).
- **`screenshot`** (`get_canvas_screenshot` in MCP) → PNG rendered headless from the canonical canvas state with Excalidraw's own renderer (no browser tab needed, a few ms). Use it for *visual quality verification* — it shows exactly what the diagram looks like, including truncation, overlap, and arrow routing. The CLI prints the saved file path as JSON; read/view that file. `--scale 2` for legibility on dense diagrams, `--ids a,b`, `--frame <id>` or `--area x,y,w,h` (scene box, clipped) to zoom in on a part, `--dark` for dark mode.

**Feedback loop:**
```
add elements
  → screenshot → view → "text truncated on auth-svc"
  → update auth-svc --set '{"width": 220}' → screenshot → "overlap between auth-svc and rate-limiter"
  → update rate-limiter --set '{"x": 520}' → screenshot → "all checks pass"
  → proceed
```

## Workflow: Refine an Existing Diagram

1. `describe` to understand current state — note element IDs and positions.
2. Identify elements by `id` or label text (not by x/y coordinates — they change).
3. `update <id> --set '{...}'` to resize/recolor/move; `delete <id>` to remove; or bundle everything in one `apply` patch. **Bound arrows re-route automatically when you move or resize their endpoints** — no need to delete and recreate them.
4. `screenshot` to confirm the change looks right.
5. If updates fail: check the ID exists with `get <id>`; unlock with `arrange unlock --ids <id>` if locked.

## Workflow: Mermaid Conversion

```bash
echo 'graph TD
  A[Client] --> B[API]
  B --> C[(DB)]' | draw mermaid
```
Requires an open browser tab (conversion runs in the frontend; exit code 4 tells you to open the canvas URL). Afterwards `screenshot` to verify layout. If the auto-layout is poor (nodes crowded, edges crossing), find problem elements with `describe` and reposition them with `update`.

## Workflow: File I/O

- Export scene: `export --out diagram.excalidraw` (no `--out` → JSON to stdout)
- Import scene: `import diagram.excalidraw` (append) or `import diagram.excalidraw --replace`
- Image: `screenshot --out diagram.png` / `screenshot --format svg --out diagram.svg` (headless; SVGs embed their fonts)
- Offline: `render diagram.excalidraw --out diagram.png` renders a saved file without the canvas server (CI-friendly, same flags as `screenshot`)
- Share link: `share` — encrypts the scene and returns a shareable excalidraw.com URL

This is how diagrams live in a repo: commit the `.excalidraw` file, and re-`import` + edit + `export` it when the architecture changes.

### Obsidian vaults: use `.excalidraw.md`

Check the destination before writing: if any ancestor directory contains `.obsidian/`, it is an Obsidian vault. A raw `.excalidraw` file there opens in the Excalidraw plugin only in **compatibility mode** ("Convert to new format" warning), gets no block references or vault-wide search, and default Obsidian Sync skips non-`.md` files. Give the export a `.excalidraw.md` extension and the CLI writes the plugin's native format automatically:

```bash
draw export --out "$VAULT/diagrams/system-map.excalidraw.md"   # .md → Obsidian format (or force with --format obsidian)
draw import "$VAULT/diagrams/system-map.excalidraw.md" --replace  # reads both plain and compressed Drawing blocks
```

Round-trips are safe: text-element block references follow the plugin's own id rules, so re-importing, editing, and re-exporting the same file keeps links from other notes intact.

## Workflow: Snapshots

1. `snapshot save <name>` before risky changes.
2. Make changes, evaluate with `describe` / `screenshot`.
3. `snapshot restore <name>` to roll back if needed. `snapshot list` shows what's saved.

## Workflow: Duplication

`arrange duplicate --ids a,b --offset 40,40` (default offset 20,20). Useful for repeated patterns or copying layouts.

## Error Recovery

- **Exit code 3 (canvas unreachable)?** Auto-start is disabled (`EXCALIDRAW_NO_AUTOSTART=1`) or a non-loopback `EXPRESS_SERVER_URL` is set. Run `start` explicitly or fix the env.
- **Exit code 4 (browser required)?** Only `mermaid` and `screenshot --renderer browser` need an open tab. Open `http://127.0.0.1:3000` in a browser and retry, or drop `--renderer browser` — screenshots and image exports render headless.
- **Elements not appearing?** Check `describe` — they may be off-screen. In MCP mode, use `set_viewport` with `scrollToContent: true`, or `scrollToElementIds` plus optional `viewportZoomFactor` to focus on a specific subgraph; in a browser, press the zoom-to-fit button.
- **Arrow not connecting?** Verify element IDs with `get <id>`. Make sure `startElementId`/`endElementId` match existing element IDs.
- **Canvas in a bad state?** `snapshot save` first, then `clear --yes` and rebuild. Or `snapshot restore` to go back.
- **Element won't update?** It may be locked — `arrange unlock --ids <id>` first.
- **Duplicate text elements / element count doubling?** The frontend auto-sync timer periodically writes the full Excalidraw scene back to the server. Excalidraw internally generates a bound text element for every shape with a label; clearing and re-sending elements can re-inject cached bound texts. Clean up: `query --type text` to find elements with a `containerId`, `delete` the unwanted ones, wait a few seconds for auto-sync to settle. 

---

## References

- `references/system-design-boards.md`: the rules for a page that shows a whole system. `scripts/board.py`: its parts as functions, with a check for overlaps.
- `references/cheatsheet.md`: full CLI reference, the 26 MCP tools, REST API endpoints + payload shapes, and the short design guide.
