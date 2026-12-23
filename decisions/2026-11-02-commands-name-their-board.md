---
title: "Board pins: every command names its board; closed boards refused"
status: replaced
date: 2026-11-02
area: Sync
replaces: []
replaced_by: [2026-12-22-store-per-board]
covers: [bin/draw, app/src/server.ts]
verified: b73c19f
sources: [designs/2026-11-02-board-pins.md]
---
## Problem

One board is open at a time. An agent wrote to whichever was open; the owner switched mid-job and six films landed on the wrong board.

## Options

- A lock, no switch while a command runs: a job is many commands; the owner gets blocked.
- Check, then write: the switch can land between them.
- Commands name their board (`x-canvas-project`); the server refuses while another is open. (picked)
- Write to closed boards: never stops an agent; needs per-board stores in place of the one global store (~1000 lines).

## Choice

`bin/draw` picks the board: `--board`, `DRAW_BOARD`, the session's pin (`pins/<CLAUDE_CODE_SESSION_ID>`), else the open board, pinned on first use. `server.ts` checks the header before every `/api` route but projects, media and notes; Node runs one request at a time, so check and write are one step. A failed precondition: 409 Conflict with the fix. Priorities: never a write on the wrong board > owner never blocked > no agent effort.

## When to switch

If refusals get in the way: write to closed boards (option D).
