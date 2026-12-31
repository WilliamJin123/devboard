---
title: "Boards in their own private git repo, pushed every hour"
status: current
date: 2026-10-22
area: Data
replaces: []
replaced_by: []
covers: [agent.mjs]
verified: 1a291f8
sources: [commit fd9d203]
---
## Problem

The code repo went public; boards hold private work and must be backed up.

## Options

Not recorded.

## Choice

`projects/` is gitignored here and is its own private repo (`devboard-boards`). The nightly backup parses every `canvas-state-v1.json` first and leaves a broken page out: git keeps its last good version, the log names it, and the job ends with an error. Then `git add -A`, commits what [page history](2026-12-22-page-history-in-git.md) has not committed yet as `boards: <day>`, and pushes every version GitHub lacks. `npm run test:restore` clones it and reads every page back (2026-12-29: 30 pages, all bytes equal). Media under `projects/.media/` ride along with each page version; a video still coming in (`.tmp-*`) does not.

Since 2026-12-29 `agent.mjs push` also runs every hour. It only pushes what page history committed, so it never cuts a version mid-edit. Loss of page edits if the Mac dies: about 1 hour 20 minutes at most (20 minutes to a version, 1 hour to a push). The iPad fills that gap: a restored Mac makes a new `store-id`, and [the device](2026-12-22-library-on-the-device.md) then sends all it has.

## When to switch

Not recorded.
