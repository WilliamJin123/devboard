---
title: "Boards in their own private git repo, committed and pushed nightly"
status: current
date: 2026-10-22
area: Data
replaces: []
replaced_by: []
covers: [agent.mjs]
verified: c385f25
sources: [commit fd9d203]
---
## Problem

The code repo went public; boards hold private work and must be backed up.

## Options

Not recorded.

## Choice

`projects/` is gitignored here and is its own private repo (`devboard-boards`). The nightly backup parses every `canvas-state-v1.json` first (a broken board stops it), then `git add -A`, commits what [page history](2026-12-22-page-history-in-git.md) has not committed yet as `boards: <day>`, and pushes every version GitHub lacks. `npm run test:restore` clones it and reads every page back (2026-12-29: 30 pages, all bytes equal). Media under `projects/.media/` ride along.

## When to switch

Not recorded.
