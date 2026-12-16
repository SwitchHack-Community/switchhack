#!/bin/sh
# Install a per-user timer with a self-contained copy of the dispatch script.
set -eu
cd "$(dirname "$0")/.."
label=com.switchhack.refresh-timer
domain="gui/$(id -u)"
dir="$HOME/Library/Application Support/SwitchHack"
file="$HOME/Library/LaunchAgents/$label.plist"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
command -v gh >/dev/null
gh api repos/SwitchHack-Community/switchhack --jq '.permissions.push' | grep -qx true
mkdir -p "$dir" "$HOME/Library/LaunchAgents" "$HOME/Library/Logs"
install -m 600 scripts/refresh-slot.mjs "$dir/refresh-slot.mjs"
node --input-type=module - "$dir" "$file" "$label" "$(command -v node)" <<'JS'
import { writeFileSync } from 'node:fs';
const [dir, file, Label, node] = process.argv.slice(2);
const log = process.env.HOME + "/Library/Logs/" + Label + ".log";
writeFileSync(file, JSON.stringify({
  Label, ProgramArguments: [node, dir + "/refresh-slot.mjs", "--dispatch"],
  EnvironmentVariables: { PATH: "/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin", GH_PROMPT_DISABLED: "1" },
  RunAtLoad: true, StartCalendarInterval: [{Minute:13},{Minute:43}],
  StartInterval: 300, StandardOutPath: log, StandardErrorPath: log,
}), { mode: 0o600 });
JS
plutil -convert xml1 "$file"
plutil -lint "$file"
if launchctl print "$domain/$label" >/dev/null 2>&1; then
  launchctl bootout "$domain/$label"
fi
launchctl bootstrap "$domain" "$file"
