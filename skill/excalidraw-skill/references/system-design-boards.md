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

One script for each page. `scripts/redraw.sh <page.py> <board>` draws it and saves the `.excalidraw` and `.png` beside the script. It stops when somebody drew on the page since the last save. `draw snapshot save <name>` first, when much will change.

## Split it into 2 or 3 pages (W)

A chapter (a notebook) for each system, and few pages. A page for each part is too many: William turned down 7 for a project of about 10 code files.

1. **Main diagram.** What it must do, what must hold, the entities by name with one line each, the whole system in one picture. Each part shows only its promise: `can_leave(file) -> yes or why not`, or one PRE and one AFTER. No DO, no numbered patterns, no tables.
2. **The hard parts, opened.** A zoom-in only for a part that is a problem of its own, with several conditions or a design somebody could do another way (in Uber: geohash, matching a driver). Mostly 1 to 3. The simple parts get one row of steps each. The patterns are at the end, since their dots are here. After them comes the **edge case breakdown** (W): `edges()` puts the answer right under each question. The page tells what the system does, it is no quiz: no "try it yourself", no answers on another page.
3. **Tables,** to look things up: API and routes, code, settings, key decisions with what was not picked and why, what happens when a part fails.

A small system: 2 and 3 are one page. A zoom-in gets its own page only when page 2 is too long to read.

The test for the main diagram: rebuild the inside of a part, and this page does not change. Name a part by what it does ("The backup run"), and put the name in the code beside it.

Each fact is on one page only, except a promise, which is on the main diagram and at its zoom-in. A row that says what the picture already says goes away.

## The pictures

- **A trigger is a clock (W).** Everything that starts by itself gets a `clock` with its time under it: `every 15 min`. A check inside a job that is due once a day gets a small clock in its row, and one line that says it is no job of its own.
- **Open the main job (W).** Never one box with the name of the job. Show its steps in order, a row each: `PRE` and `AFTER`. `DO` goes to the zoom-in.
- **A check that decides is a `gate` (W).** Keep it a small icon that the arrows run through, never a big box: `gate()` in `board.py`. The conditions are plain text under its name: one line on the main diagram, all of them with numbers at the zoom-in. Say what a "no" does, who calls it, and if there is another way.
- **An entity box with its fields stands beside the part that uses it (W),** on page 2. The main diagram lists only the names, so nobody has to search for them.
- **Link the health check (W).** Show what it reads, how often, when it alerts and where the alert goes.
- **Draw each way back, and where the bytes come from.** A file that returns from a store has an arrow from that store.
- **Say why a strange part exists (W),** beside it: a link that stays, a file that only looks like a queue.
- **Call a thing what it is.** A `queue` is only for work that is lost when the queue is lost. A list of wishes, a cache of state and a config file have other shapes.
- One number in a black dot (`badge`) for a pattern, at the place that uses it. On page 2 only, with the list of patterns at its end.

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
