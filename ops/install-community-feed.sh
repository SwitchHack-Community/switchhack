#!/bin/sh
# Run only installed code and never stage or push from the development checkout.
set -eu
umask 077
cd "$(dirname "$0")/.."
label=com.switchhack.community-feed
domain="gui/$(id -u)"
dir="$HOME/Library/Application Support/SwitchHack/community"
file="$HOME/Library/LaunchAgents/$label.plist"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
repo=SwitchHack-Community/switchhack
gh api "repos/$repo" --jq '.permissions.push' | grep -qx true
if ! gh api "repos/$repo/git/ref/heads/codex/community-feed" --silent 2>/dev/null; then
  sha=$(gh api "repos/$repo/git/ref/heads/main" --jq '.object.sha')
  gh api "repos/$repo/git/refs" -f ref=refs/heads/codex/community-feed -f sha="$sha" --silent
fi
mkdir -p "$dir/scripts/lib" "$dir/scripts/refresh" "$dir/data" "$dir/.cache" "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
if launchctl print "$domain/$label" >/dev/null 2>&1; then
  launchctl bootout "$domain/$label"
fi
install -m 600 scripts/community-feed.mjs "$dir/scripts/"
install -m 600 scripts/refresh/reddit.mjs scripts/refresh/gbatemp-rss.mjs "$dir/scripts/refresh/"
install -m 600 scripts/lib/forum-observations.mjs scripts/lib/play-signals.mjs scripts/lib/aliases.mjs scripts/lib/browser.mjs scripts/lib/reddit-browser.mjs scripts/lib/reddit-window.mjs scripts/lib/refresh-utils.mjs "$dir/scripts/lib/"
install -m 600 data/games.json data/projects.json "$dir/data/"
if [ ! -f "$dir/data/community-snapshot.json" ]; then
  install -m 600 data/community-snapshot.json "$dir/data/"
fi
if [ ! -L "$dir/.cache/chrome" ]; then
  ln -s "$PWD/.cache/chrome" "$dir/.cache/chrome"
fi
node --input-type=module - "$dir" "$file" "$label" "$(command -v node)" <<'JS'
import { writeFileSync } from "node:fs";
const [dir, file, Label, node] = process.argv.slice(2);
const log = process.env.HOME + "/Library/Logs/" + Label + ".log";
writeFileSync(file, JSON.stringify({
  Label, ProgramArguments: [node, dir + "/scripts/community-feed.mjs"],
  EnvironmentVariables: { PATH: "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin",
    GH_PROMPT_DISABLED: "1", USE_COMMUNITY_SNAPSHOT: "1", REDDIT_BACKGROUND: "1" },
  StartCalendarInterval: [{Minute:5},{Minute:35}],
  StandardOutPath: log, StandardErrorPath: log,
}), {mode: 0o600});
JS
plutil -convert xml1 "$file"
plutil -lint "$file"
launchctl bootstrap "$domain" "$file"
