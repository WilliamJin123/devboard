# System-design boards: the look, and how to say things on them

For a page that shows a whole system: its parts, triggers, rules, routes, code and choices. The rules marked (W) are William's, 2026-12-25, on the page of a backup system.

## Where the look comes from

It has three layers. Use all three and each page comes out the same.

| Layer | What it holds | Where |
|---|---|---|
| Ink | one ink `#212B36`, 1px lines, no fills, Comic Shanns 20px. Measured from the SVG files of Hello Interview's diagrams. The server gives it to every element that names no style | `app/src/core/shapes.ts`, `shape-elements.ts` |
| Shapes | about 100 drawn shapes: a bucket looks like a bucket. `draw shapes` lists them | `app/src/core/shapes-systems.ts`, `shapes-general.ts` |
| Layout and words | this file, and the functions that place them | `scripts/board.py` |

Draw a page from a script, not by hand: it can be redrawn after each change, and it lives in the repo of the system it shows.

```python
import sys; from pathlib import Path
sys.path.insert(0, str(Path.home() / '.agents/skills/excalidraw-skill/scripts'))
from board import arrow, clock, done, dot, entity, flow, head, line, shape, table, text
```

`done()` prints the elements. It stops when words run over words or over the edge of a box, and when two parts share an id. It cannot see arrows: look at a screenshot for those.

A redraw clears the page. First check that nobody drew on it: compare the ids there now with the ids of your last draw, and save a snapshot.

## Order of a page

1. What it must do, what must hold, how to read the page.
2. The whole system, one picture.
3. How one thing moves through it, a row of steps for each case.
4. API and routes. 5. Code. 6. Patterns. 7. Settings. 8. Key decisions, with what was not picked and why. 9. What happens when a part fails.

Each fact is on the page once. A row that says what the picture already says goes away.

## The main picture

- **A trigger is a clock (W).** Everything that starts by itself gets a `clock` with its time under it: `every 15 min`. A check inside a job that is due once a day gets a small clock in its row, and one line that says it is no job of its own.
- **Open the main job (W).** Never one box with the name of the job. Show its steps in order, a row each, in three columns: `PRE`, `DO`, `AFTER`.
- **A check that decides is a `gate` (W).** Its conditions stand between the posts, numbered. Say what a "no" does, who calls it, and if there is another way.
- **An entity stands beside the part that holds it (W),** never in a list of its own at the top.
- **Link the health check (W).** Show what it reads, how often, when it alerts and where the alert goes.
- **Draw each way back, and where the bytes come from.** A file that returns from a store has an arrow from that store.
- **Say why a strange part exists (W),** beside it: a link that stays, a file that only looks like a queue.
- **Call a thing what it is.** A `queue` is only for work that is lost when the queue is lost. A list of wishes, a cache of state and a config file have other shapes.
- One number in a black dot (`badge`) for a pattern, at the place that uses it. The list of patterns is further down.

## Words

- **Pseudocode first, English where it is clearer (W).** `if free_gb < $floor_gb=50: cull` says more than "when the disk is short". "Correct the record where it differs" says more than ten lines of code.
- **Show what can be set (W).** `$name=5` is a setting, with its value now. A bare number is fixed in the code. Say so once, at the top. All settings are in one table: name, now, range, what it does. The fixed numbers are in a second one: where, and why.
- A condition is something a program can check. "Soon", "big" and "when needed" are not.
- Explain a term from the operating system in one line, beside its first use.
- Labels on arrows: a verb or what moves, at most 3 words.

## Layout

- Read from left to right: who asks, the job, the record, the stores. What steers the job is above it. The life of one file is a row under it.
- At least 120px between two parts, 200px where the arrow has a label.
- An arrow never crosses words or a box. Bend it (`via=`), or move the words. Arrows bind to the row of the step they belong to, not to the whole job.
- A label never sits on the edge of a zone. Move the bend until it does not.
- Text beside a part: 18px. In a part: 20px. Notes under a title: 16px.
