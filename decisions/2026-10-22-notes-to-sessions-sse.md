---
title: "SSE note stream: a JSONL log, one listener per Claude session"
status: current
date: 2026-10-22
area: Notes
replaces: []
replaced_by: []
covers: [app/src/server/notes.ts, bin/draw, bin/session-hook]
verified: 09f85e1
sources: [commit 9333a06, commit aae9b9c, commit ce8394d]
---
## Problem

The owner sends a note from the iPad (text, selection, a marked box) to one running Claude Code session.

## Options

- Push into the session: no API for it.
- A log on the server; each session runs a listener that prints one line per note for its Monitor tool. (picked)

## Choice

`POST /api/notify` adds to `notes.jsonl` (the last 200) and streams on SSE `/api/events`. `draw watch` reconnects and resumes from the last note id (`Last-Event-ID` style). A SessionStart hook (`bin/session-hook`) tells each interactive session to run `draw watch --once` as `cc-<id8>`; a pid file keeps one watcher per name. `/api/sessions` reads Claude Code's session files, so the To picker greys out non-listeners. A VS Code extension can press Enter in the session's terminal.

## When to switch

Not recorded.
