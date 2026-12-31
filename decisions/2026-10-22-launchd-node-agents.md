---
title: "Four launchd agents, each `node agent.mjs <mode>`"
status: current
date: 2026-10-22
area: Runtime
replaces: []
replaced_by: []
covers: [agent.mjs, install.sh]
verified: dc17247
sources: [commit a43d4c5]
---
## Problem

The canvas and the tunnel must be up at login and restart on exit, reading files in ~/Documents; backup and push run on a timer.

## Options

- Bash scripts under launchd: macOS privacy (TCC) blocks launchd's bash from ~/Documents.
- Node as the program: launchd's node may read ~/Documents. (picked)

## Choice

`install.sh` writes `dev.williamjin.*` agents: canvas (127.0.0.1:3100 for this Mac, 127.0.0.1:3102 for the tunnel, `RunAtLoad` + `KeepAlive`), tunnel (cloudflared), backup (nightly 03:30), push (hourly). All run `node agent.mjs canvas|tunnel|backup|push`. The canvas serves every page; `./current` names the one a tab showed last.

## When to switch

Not recorded.
