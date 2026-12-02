---
title: "Boards in their own private git repo, committed and pushed nightly"
status: current
date: 2026-10-22
area: Data
replaces: []
replaced_by: []
covers: [agent.mjs]
verified: b73c19f
sources: [commit fd9d203]
---
## Problem

The code repo went public; boards hold private work and must be backed up.

## Options

Not recorded.

## Choice

`projects/` is gitignored here and is its own private repo (`devboard-boards`). The nightly backup parses every `canvas-state-v1.json` first (a broken board stops it), then `git add -A`, commits `boards: <day>` and pushes. Media under `projects/.media/` ride along.

## When to switch

Not recorded.
