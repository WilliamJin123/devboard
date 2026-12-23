---
title: "Remote access: Cloudflare tunnel behind Cloudflare Access"
status: replaced
date: 2026-10-22
area: Trust
replaces: []
replaced_by: [2026-12-22-passkey-door]
covers: [agent.mjs, install.sh]
verified: b73c19f
sources: [install.sh header, commit 8820cbf]
---
## Problem

The iPad reaches the Mac's canvas from anywhere; nobody else may.

## Options

Not recorded.

## Choice

`draw.wrenautomation.com` → Cloudflare tunnel `wren-canvas` → 127.0.0.1:3100; no port opens. An Access app lets in the owner by emailed code, and the tunnel route requires its Access JWT (`originRequest.access`), so a request without one never reaches the Mac. The service worker serves pages network first so Access sees each open.

## When to switch

Not recorded.
