#!/usr/bin/env bash
# One-command install on a Debian or Ubuntu host: sudo ./install.sh
# Private data lives in /projects/nomos-private: reused when it is there, created from nothing when it is not.
# The UI answers only on this machine. To open it to a network, on the first install:
#   sudo NOMOS_BIND=<address of this host> NOMOS_ADMIN_ALLOW_FROM=<your network> ./install.sh
set -euo pipefail
[ "$(id -u)" = 0 ] || { echo "run as root: sudo ./install.sh" >&2; exit 1; }
repo=$(cd "$(dirname "$0")" && pwd)
data=${NOMOS_DATA:-/projects/nomos-private}
if running=$(docker inspect -f '{{.Config.Image}}' nomos 2>/dev/null) && [[ $running != nomos-server:* ]]; then
  echo "unknown container named nomos (running $running); nothing changed" >&2
  exit 1
fi
if grep -q '"image"' "$data/state/state.json" 2>/dev/null && [ ! -f "$data/state/local-install" ] && docker inspect nomos >/dev/null 2>&1; then
  echo "this host is managed by the pipeline; nothing changed" >&2
  exit 1
fi

bind=${NOMOS_BIND:-127.0.0.1}
# Behind a loopback port the server only sees the Docker gateway, so the allow list is open there and nowhere else.
if [ "$bind" = 127.0.0.1 ]; then
  admin=${NOMOS_ADMIN_ALLOW_FROM:-0.0.0.0/0}
else
  admin=${NOMOS_ADMIN_ALLOW_FROM:?set NOMOS_ADMIN_ALLOW_FROM to the network that may use the UI}
fi
NOMOS_DATA=$data "$repo/deploy/prod/install-host.sh" "$repo" nomos-server "$bind" "$admin" -

cd "$repo"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
commit=$(git rev-parse HEAD)
build="v$(date +%Y.%m).000001"
# Built in the same Node as the server image, from a clean copy of the commit: nothing is written into this checkout.
mkdir "$work/src"
git archive HEAD | tar -x -C "$work/src"
docker run --rm -v "$work:/work" -w /work/src node:26-bookworm-slim sh -ec \
  'npm ci --no-audit --no-fund; npm run build; node scripts/release.ts build --build-id "$1" --repository-commit "$2" --out /work/release' sh "$build" "$commit"
node -e 'import("./deploy/prod/build-image.ts").then((m) => m.buildImage(process.argv[1], "nomos-local:latest"))' "$work/release"

# shellcheck source=/dev/null
. "$data/server.conf"
# The same transaction the pipeline runs: database backup, readiness check, previous image back on failure.
# The order stays where the last deploy left it, so a pipeline that takes over later is never refused.
order=$(node -p 'try { JSON.parse(require("fs").readFileSync(process.argv[1])).order || 1 } catch { 1 }' "$data/state/state.json")
node deploy/prod/deploy.ts deploy --image nomos-local:latest --order "$order" --root "$ROOT" --private "$PRIVATE" \
  --bind "$BIND" --admin-allow-from "$ADMIN_ALLOW_FROM" --allowed-hosts "${ALLOWED_HOSTS:-}" --tunnel "${TUNNEL:-off}"
touch "$data/state/local-install"

echo
echo "NOMOS is running: http://$BIND:8800"
