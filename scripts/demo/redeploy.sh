#!/bin/sh
set -eu
cd "$(dirname "$0")/../.."
branch=demo/kihodev
marker="$(git rev-parse --git-dir)/deployed-sha"
git fetch -q origin "$branch"
new=$(git rev-parse FETCH_HEAD)
[ "$(cat "$marker" 2>/dev/null)" = "$new" ] && exit 0
echo "$new" > "$marker"
echo "$(date '+%F %T') deploying $new"
git reset -q --hard "$new"
bun install --frozen-lockfile
bun run db:generate
NODE_ENV=production bun --env-file=.env run build
launchctl kickstart -k "gui/$(id -u)/dev.bloodyroar.demo.web"
launchctl kickstart -k "gui/$(id -u)/dev.bloodyroar.demo.worker"
echo "$(date '+%F %T') done"
