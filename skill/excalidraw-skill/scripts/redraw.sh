#!/usr/bin/env bash
# redraw.sh <page.py> <board>: runs a page script and puts its parts on the board, then saves <page>.excalidraw and <page>.png beside it.
# Stops when somebody drew on the board or changed its words since the last save. --force skips that check: take a snapshot first.
set -euo pipefail
page="${1:?page.py}"; export DRAW_BOARD="${2:?board}"; base="${page%.py}"; T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
PYTHONDONTWRITEBYTECODE=1 python3 "$page" > "$T/new.json"
draw export --out "$T/now.excalidraw" >/dev/null
[ "${3:-}" = --force ] || python3 - "$T/now.excalidraw" "$base.excalidraw" <<'P'
import json, os, sys
def parts(f): return {e['id']: e.get('text') for e in json.load(open(f))['elements'] if not e.get('isDeleted')} if os.path.exists(f) else {}
now, last = map(parts, sys.argv[1:])
if now != last: sys.exit(f'somebody changed this board: {[k for k in now.keys() | last.keys() if now.get(k, 0) != last.get(k, 0)][:8]}. Keep their marks, or --force')
P
draw clear --yes >/dev/null; draw add "$T/new.json" >/dev/null
draw export --out "$base.excalidraw" >/dev/null; draw screenshot --out "$base.png" >/dev/null; draw describe | sed -n '2p;4p'
python3 "$(dirname "$(realpath "$0")")/check_page.py" "$base.excalidraw" || true
