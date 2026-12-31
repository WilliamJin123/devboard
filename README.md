# devboard

An iPad canvas (Excalidraw fork) at devboard.williamjin.dev that the owner and Claude Code sessions draw on together. The `draw` CLI writes to it; notes from the iPad go to sessions.

- Install and the launchd agents: the header of `install.sh`.
- Why it is built this way: `ARCHITECTURE.md` (one card per hard-to-change choice in `decisions/`). A new hard-to-change choice gets a card in the same commit (skill `canon:architecture-record`); `git push` names stale cards.
- Restore on a new Mac: clone this repo, clone `devboard-boards` into `projects/`, run `./install.sh`. Not in the backup: `tunnel.token` (take it from the Cloudflare dashboard), passkeys (`draw invite` signs a device in again: still needed, type its code in the app that is on the iPad), the trash, thumbnails (a tab draws them again).
  - The iPad may stay online, but do not remove its app: it can hold the last copy of about the last 80 minutes. The new Mac has another `store-id`, so the iPad sends it every shape and page it has, and drops nothing until all of it is there. The newer version of each shape wins. Names and places of pages that the backup has stay as in the backup.
  - Backup put into `projects/` on the same Mac, or a whole-Mac backup (Time Machine)? Stop the canvas and delete `store-id` first, or the iPad takes the older boards for the newest and drops its own.
  - `npm run test:restore` in `app/` proves the backup: it restores into a throwaway folder and compares.
- The app: `app/` (the fork). Checks: `npm run gates`, `npm test` in `app/`.
