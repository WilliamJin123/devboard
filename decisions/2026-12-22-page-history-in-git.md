---
title: "Page history: a git commit per page after 3 quiet minutes"
status: current
date: 2026-12-22
area: Data
replaces: []
replaced_by: []
covers: [app/src/server/history.ts]
verified: VERIFIED
sources: [designs/2026-12-22-ipad-notebooks.md]
---
## Problem

The owner wants to see and restore earlier versions of a page. The nightly backup kept one a day.

## Options

- A snapshot table: a second store to back up.
- A CRDT log: needs the sync core rewritten.
- The boards folder is a git repo already: commit it more often. (picked)

## Choice

A commit per page 3 minutes after its last edit, and every 20 minutes of steady work. The message carries `Page: <id>`, so a rename keeps the trail, and `By:` tab or agent. A restore writes the old elements as new edits: it syncs like any edit, and the page before it is a version too. The nightly push takes them off the Mac.

## When to switch

`git log` over a page passes 1 s, or the repo passes 1 GB: thin old versions.
