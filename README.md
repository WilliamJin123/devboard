# devboard

An iPad canvas (Excalidraw fork) at draw.wrenautomation.com that the owner and Claude Code sessions draw on together. The `draw` CLI writes to it; notes from the iPad go to sessions.

- Install and the launchd agents: the header of `install.sh`.
- Why it is built this way: `ARCHITECTURE.md` (one card per hard-to-change choice in `decisions/`). A new hard-to-change choice gets a card in the same commit (skill `canon:architecture-record`); `git push` names stale cards.
- The app: `app/` (the fork). Checks: `npm run gates`, `npm test` in `app/`.
