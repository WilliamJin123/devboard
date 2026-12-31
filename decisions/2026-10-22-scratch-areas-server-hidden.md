---
title: "Scratch areas: the server hides them from every agent read"
status: current
date: 2026-10-22
area: Notes
replaces: []
replaced_by: []
covers: [app/src/server/scratch.ts]
verified: 1a291f8
sources: [commit 85eb3c4]
---
## Problem

Rough work on the board must not steer an agent.

## Options

Not recorded.

## Choice

A frame named "Scratch (Claude ignores)". The server drops its contents from every agent read, search, export and note, and an image that only scratch work uses. What was scratch when a snapshot was taken stays hidden in it, also after the frame is gone. Only the canvas tab (header `x-devboard-tab`) sees them. Agent clear, replace and sync keep them; an agent's snapshot restore also keeps what the owner took out of the frame since; agents cannot move or delete the frame.

## When to switch

Not recorded.
