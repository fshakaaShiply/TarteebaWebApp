#!/usr/bin/env bash
# Put an earlier release of the web app back (DECISION P6-L13): no build, no upload, only the swap and the PM2 reload.
#
#   scripts/rollback-web.sh TARGET=<staging|production> [RELEASE=<directory>|previous] [--yes]
#
# RELEASE is a directory under $WEB_ROOT/releases. Without it, or with "previous", it is the newest activated release
# older than the one that is live. Only releases that once passed their health checks (they have the file `.activated`)
# can be chosen. Production asks for the version to be typed; staging asks for "yes", which --yes answers.
#
# A release brings back the settings it was built with (.env.production is part of it). The database is not touched:
# the API goes back on its own (TarteebaBackendApp infra/scripts/rollback-api.sh).
# Where the server is: scripts/lib/web-target.sh.
set -Eeuo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=scripts/lib/web-target.sh
. "$REPO_DIR/scripts/lib/web-target.sh"

TARGET="${TARGET:-}"
RELEASE="${RELEASE:-previous}"
YES=0
for arg in "$@"; do
  case "$arg" in
    TARGET=*) TARGET="${arg#TARGET=}" ;;
    RELEASE=*) RELEASE="${arg#RELEASE=}" ;;
    --yes) YES=1 ;;
    *) die "unknown argument: $arg (usage: scripts/rollback-web.sh TARGET=<t> [RELEASE=<directory>|previous] [--yes])" ;;
  esac
done
load_target
[ "$RELEASE" = previous ] || is_release_name "$RELEASE" || die "RELEASE=$RELEASE is not a release directory name (<UTC time>-<commit>) or 'previous'."

# First line: the live release. Then every activated one, newest first: "<directory> <version> <UTC time>".
LIST="$(remote "$APP_ROOT" <<'REMOTE'
set -Eeuo pipefail
echo "$(basename "$(readlink -f "$1/current")")"
cd "$1/releases"
ls -1 | LC_ALL=C sort -r | while read -r dir; do
  if [ -f "$dir/.activated" ] && [ -f "$dir/server.js" ]; then echo "$dir $(head -n 1 "$dir/.activated")"; fi
done
REMOTE
)" || die "could not read the releases on $HOST."
LIVE="$(sed -n 1p <<<"$LIST")"
ACTIVATED="$(sed 1d <<<"$LIST")"
is_release_name "$LIVE" || die "$APP_ROOT/current does not point at a release ('$LIVE')."

CHOSEN=""
while read -r dir version at _; do
  if [ -z "$dir" ] || [ "$dir" = "$LIVE" ]; then continue; fi
  if [ "$RELEASE" = "$dir" ] || { [ "$RELEASE" = previous ] && [[ "$dir" < "$LIVE" ]]; }; then
    CHOSEN="$dir"; VERSION="$version"; SINCE="$at"
    break
  fi
done <<<"$ACTIVATED"
if [ -z "$CHOSEN" ]; then
  echo "activated releases on $HOST (live: $LIVE):" >&2
  echo "${ACTIVATED:-none}" >&2
  if [ "$RELEASE" = "$LIVE" ]; then die "$RELEASE is already live."; fi
  if [ "$RELEASE" = previous ]; then die "no activated release is older than $LIVE."; fi
  die "$RELEASE is not an activated release; only one that passed its checks can come back."
fi

echo "== $TARGET: from $LIVE back to $CHOSEN, version $VERSION, first live $SINCE"
if [ "$TARGET" = production ]; then
  printf 'Roll PRODUCTION back to %s? Type the version: ' "$VERSION" >&2
  read -r TYPED || TYPED=""
  [ "$TYPED" = "$VERSION" ] || die "'$TYPED' is not $VERSION. Nothing was changed."
elif [ "$YES" != 1 ]; then
  printf 'Roll %s back to %s? Type yes: ' "$TARGET" "$VERSION" >&2
  read -r TYPED || TYPED=""
  [ "$TYPED" = yes ] || die "Nothing was changed."
fi

echo "== activate"
activate_release "$CHOSEN" || die "$CHOSEN is current but does not answer. Choose another: TARGET=$TARGET RELEASE=<directory> scripts/rollback-web.sh"
echo "== check"
check_site || die "$CHOSEN is live but failed its check."
echo "live on $TARGET: $CHOSEN ($VERSION)"
