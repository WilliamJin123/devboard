---
title: "Own door: passkeys on a second port, a session for a year"
status: current
date: 2026-12-22
area: Trust
replaces: [2026-10-22-tunnel-behind-access]
replaced_by: []
covers: [app/src/server/door.ts, bin/door.mjs, agent.mjs]
verified: 09f85e1
sources: [designs/2026-12-22-ipad-notebooks.md]
---
## Problem

Access asks again after a month at most. Its login page is on another domain, which a home screen app cannot come back from: the iPad showed a blank screen.

## Options

- Tailscale: nothing public, but the VPN must stay on.
- Cloudflare Access with a long session: one month is its limit; the blank screen stays.
- Passkeys in our own server. (picked)

## Choice

`devboard.williamjin.dev` → tunnel → 127.0.0.1:3102, where every `/api`, `/media` and socket needs a session. 3100 stays for this Mac, by its local names only. The code trusts the port, never a header. `draw invite` prints a link and a QR code (50 bits, one use, 10 minutes); the device makes a passkey (`@simplewebauthn/server`) and gets a 256-bit token in a `__Host-` cookie for 365 days, renewed on use. The Mac keeps its hash. `draw devices rm` ends one session or removes one passkey. The page's code is public, so a lost session never blocks drawing: a card asks for Face ID.

## When to switch

A second person needs in: an identity provider.
