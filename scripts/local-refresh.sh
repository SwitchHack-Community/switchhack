#!/bin/sh
# Local scheduler for browser-gated refresh steps (Reddit, GBAtemp HTML, art).
# Uses the logged-in Chrome profile in .cache/chrome. Safe to run from launchd/cron.
set -eu
cd "$(dirname "$0")/.."

LOCK_DIR="${TMPDIR:-/tmp}/switchhack-refresh.lock"
if ! mkdir "$LOCK_DIR" 2>/dev/null; then
  echo "local-refresh: already running"
  exit 0
fi
trap 'rmdir "$LOCK_DIR"' EXIT

sync_for_publish() {
  # Reject existing edits and unpublished commits before generating any data.
  if [ "$(git branch --show-current)" != main ]; then
    echo "local-refresh: publishing requires main" >&2
    exit 1
  fi
  changes=$(git status --porcelain --untracked-files=normal)
  if [ -n "$changes" ]; then
    echo "local-refresh: publishing requires a clean checkout" >&2
    exit 1
  fi
  git pull --ff-only origin main
  head=$(git rev-parse HEAD)
  remote=$(git rev-parse FETCH_HEAD)
  if [ "$head" != "$remote" ]; then
    echo "local-refresh: refusing to push unrelated local commits" >&2
    exit 1
  fi
}

if [ "${PUSH:-0}" = "1" ]; then
  sync_for_publish
fi

node scripts/refresh/all.mjs

# Optional publishing. Set PUSH=1 in the scheduler environment to commit only
# generated data and project assets, then push to main.
if [ "${PUSH:-0}" = "1" ]; then
  if [ "$(git branch --show-current)" != main ] || [ "$(git rev-parse HEAD)" != "$head" ]; then
    echo "local-refresh: checkout changed during refresh" >&2
    exit 1
  fi
  git diff --cached --quiet
  set -- data assets/projects assets/rooms
  changes=$(git status --porcelain -- "$@")
  if [ -n "$changes" ]; then
    git add -- "$@"
    git commit --only -m "chore: refresh SwitchHack data $(date -u +%Y-%m-%dT%H:%MZ)" -- "$@"
    git push origin HEAD:main
  fi
fi
