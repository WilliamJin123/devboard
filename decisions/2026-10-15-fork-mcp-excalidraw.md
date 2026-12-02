---
title: "Fork mcp_excalidraw into app/, history kept, upstream as a remote"
status: current
date: 2026-10-15
area: Runtime
replaces: []
replaced_by: []
covers: [app/src/server.ts, install.sh]
verified: b73c19f
sources: [commit 8125761, commit 9382725]
---
## Problem

An iPad canvas the owner and Claude Code sessions draw on together, kept on disk.

## Options

- The npm release (2.1.2): no disk persistence.
- Fork from source with local commits; upstream remote `yctimlin` for merges. (picked)

## Choice

`app/` is the fork (MIT, upstream notice kept) at 8084a1c plus local commits: boards on disk, library in IndexedDB, project picker, and everything since. Our code outside `app/` is PolyForm Strict. Excalidraw's own element model (version, versionNonce) is the data model.

## When to switch

Not recorded.
