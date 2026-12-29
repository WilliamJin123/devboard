# devboard

An iPad canvas (Excalidraw fork) at devboard.williamjin.dev that the owner and Claude Code sessions draw on together. The `draw` CLI writes to it; notes from the iPad go to sessions.

- Install and the launchd agents: the header of `install.sh`.
- Why it is built this way: `ARCHITECTURE.md` (one card per hard-to-change choice in `decisions/`). A new hard-to-change choice gets a card in the same commit (skill `canon:architecture-record`); `git push` names stale cards.
- Restore on a new Mac: clone this repo, clone `devboard-boards` into `projects/`, run `./install.sh`. Not in the backup: `tunnel.token` (take it from the Cloudflare dashboard), passkeys (`draw invite` signs a device in again), the trash, thumbnails (a tab draws them again).
  - Keep the iPad offline until you have looked at the boards. On connect it takes the Mac's older version and drops its own newer copy; only edits it never sent go up.
  - `npm run test:restore` in `app/` proves the backup: it restores into a throwaway folder and compares.
- The app: `app/` (the fork). Checks: `npm run gates`, `npm test` in `app/`.
