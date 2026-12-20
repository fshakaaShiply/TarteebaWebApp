#!/usr/bin/env bash
# Deploy the web app (spec §23.4, §23.5): build the standalone bundle, upload a release, swap `current`, reload PM2.
#
#   TARGET=staging scripts/deploy-web.sh [--skip-ci-check] [git-ref]      git-ref: default HEAD
#   TARGET=production scripts/deploy-web.sh                               the tagged HEAD, nothing else
#
# TARGET may also be an argument (scripts/deploy-web.sh TARGET=staging). Where the server is: scripts/lib/web-target.sh.
#
# Before anything is built: the CI run of the commit must be green (needs `gh`; --skip-ci-check goes on without it and is
# noted in the release). Production also needs an annotated tag vX.Y.Z on HEAD, the same tag on origin, a clean working
# tree, and the tag typed at the prompt.
#
# The server's $WEB_ROOT/shared/.env.production provides the NEXT_PUBLIC_* values (inlined at build time) and what the
# server reads at request time: API_INTERNAL_URL, CSP_MODE, CSP_IMG_ORIGINS, SENTRY_DSN. Next copies the file into the
# standalone bundle, so a change there needs a deploy, and a rollback brings the values of its release back.
# For source maps in Sentry, export SENTRY_AUTH_TOKEN, SENTRY_ORG and SENTRY_PROJECT here, on the machine that builds;
# the token never goes into the server's file.
#
# A failure before the swap removes the new release again. A release arrives with a file `.unchecked`; once it passed the
# health checks it has `.activated` instead ("<tag or commit> <UTC time>"). scripts/rollback-web.sh only goes back to those.
set -Eeuo pipefail

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=scripts/lib/web-target.sh
. "$REPO_DIR/scripts/lib/web-target.sh"
KEEP_RELEASES=5

TARGET="${TARGET:-}"
REF=""
SKIP_CI_CHECK=0
for arg in "$@"; do
  case "$arg" in
    TARGET=*) TARGET="${arg#TARGET=}" ;;
    --skip-ci-check) SKIP_CI_CHECK=1 ;;
    -* | *=*) die "unknown argument: $arg" ;;
    *) [ -z "$REF" ] || die "more than one git ref: $REF and $arg"; REF="$arg" ;;
  esac
done
REF="${REF:-HEAD}"
load_target

git_() { git -C "$REPO_DIR" "$@"; }
COMMIT="$(git_ rev-parse --verify --quiet "$REF^{commit}")" || die "no commit '$REF' in this repository."
SHA="$(git_ rev-parse --short "$COMMIT")"
VERSION="$SHA"

# --- production: only a released version (DECISION P6-L11) ----------------------------------------------------------
# The newest annotated tag vX.Y.Z on HEAD.
release_tag() {
  local tag
  git_ tag --points-at HEAD --list 'v*' --sort=v:refname | while read -r tag; do
    if [[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] && [ "$(git_ cat-file -t "refs/tags/$tag")" = tag ]; then echo "$tag"; fi
  done | tail -n 1
}
if [ "$TARGET" = production ]; then
  [ "$COMMIT" = "$(git_ rev-parse HEAD)" ] || die "production deploys HEAD only; check out the tag first."
  VERSION="$(release_tag)"
  [ -n "$VERSION" ] || die "HEAD ($SHA) has no annotated tag vX.Y.Z (git tag -a v1.0.0 -m '...')."
  [ -z "$(git_ status --porcelain)" ] || die "the working tree is not clean; production deploys exactly what is tagged."
  ON_ORIGIN="$(git_ ls-remote origin "refs/tags/$VERSION" | cut -f 1)" || die "could not ask origin for tag $VERSION."
  [ -n "$ON_ORIGIN" ] || die "tag $VERSION is not on origin (git push origin $VERSION)."
  [ "$ON_ORIGIN" = "$(git_ rev-parse "refs/tags/$VERSION")" ] || die "tag $VERSION on origin is another one than here."
fi

# --- the CI run of this commit (DECISION P6-S38) --------------------------------------------------------------------
if [ "$SKIP_CI_CHECK" = 1 ]; then
  CI="skipped"
  warn "CI check skipped for $SHA (--skip-ci-check)"
else
  command -v gh >/dev/null || die "the GitHub CLI (gh) is needed to check the CI run of $SHA. Install it, or pass --skip-ci-check."
  CI="$(cd "$REPO_DIR" && gh run list --commit "$COMMIT" --workflow CI --limit 1 --json status,conclusion \
    --jq 'if length == 0 then "missing" elif .[0].status != "completed" then .[0].status else .[0].conclusion end')" \
    || die "gh could not read the CI runs of $SHA (gh auth status). Fix it, or pass --skip-ci-check."
  [ "$CI" = success ] || die "the latest CI run of $SHA is '$CI', not 'success'."
  echo "== CI of $SHA: success"
fi

RELEASE="$(date -u +%Y%m%d%H%M%S)-$SHA"
BUILD="$(mktemp -d)"
STATE=local # → uploading → live
cleanup() {
  local status=$?
  rm -rf "$BUILD"
  if [ "$STATE" = uploading ]; then
    echo "== failed before the release went live; removing $RELEASE from the server" >&2
    # Never the release `current` points at, should the connection have dropped right after the swap.
    remote "$APP_ROOT" "$RELEASE" <<'REMOTE' || warn "could not remove $APP_ROOT/releases/$RELEASE on $HOST"
set -Eeuo pipefail
if [ "$(readlink -f "$1/current" || true)" = "$(readlink -f "$1/releases/$2")" ]; then
  echo "warning: $2 is already current, so it stays. If the site is broken, run scripts/rollback-web.sh." >&2
else
  rm -rf -- "$1/releases/$2"
fi
REMOTE
  fi
  exit "$status"
}
trap cleanup EXIT

# --- the server's settings ------------------------------------------------------------------------------------------
echo "== $TARGET: release $RELEASE ($VERSION) to $USER_@$HOST for https://$SITE"
git_ archive "$COMMIT" | tar -x -C "$BUILD"
ENV_FILE="$BUILD/.env.production"
scp "${SSH_OPTS[@]}" -q "$USER_@$HOST:$APP_ROOT/shared/.env.production" "$ENV_FILE"

# How an http(s) origin starts. What the app itself refuses (apiOrigin, readImgOrigins in src/lib/server) must not pass here.
ORIGIN='^https?://(\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9*.-]+)(:[0-9]{1,5})?'
# A production server without a usable API origin refuses to start (src/instrumentation.ts): stop before uploading.
API_INTERNAL_URL="$(env_value API_INTERNAL_URL "$ENV_FILE")"
[ -n "$API_INTERNAL_URL" ] || die "API_INTERNAL_URL is missing from $APP_ROOT/shared/.env.production (the admin /backend proxy target)."
[[ "$API_INTERNAL_URL" =~ $ORIGIN/*$ ]] \
  || die "API_INTERNAL_URL in $APP_ROOT/shared/.env.production is not an http(s) origin without a path: $API_INTERNAL_URL. The app would not start with it; use http://127.0.0.1:8081."
# Through the public host every admin request reaches the API from this server's own address, so a lock-out or a rate
# limit would hit all staff at once (DECISION P6-S36).
API_HOST_PART="$(sed -E 's#^https?://(\[[^]]*\]|[^/:]*).*$#\1#' <<<"$API_INTERNAL_URL")"
case "$API_HOST_PART" in
  localhost | 127.* | '[::1]' | 10.* | 192.168.* | 172.1[6-9].* | 172.2[0-9].* | 172.3[01].* | '[fc'* | '[fd'*) ;;
  *) warn "API_INTERNAL_URL points at $API_HOST_PART, not a loopback or private address. Use the API's internal listener, http://127.0.0.1:8081." ;;
esac
# Enforced without it, the policy blocks the photos the API signs; entries that are no origin are left out of the policy
# (src/lib/server/csp.ts).
IMG_ORIGINS=0
NOT_ORIGINS=""
while read -r ENTRY; do
  if [ -z "$ENTRY" ]; then continue; fi
  if [[ "$ENTRY" =~ $ORIGIN(/.*)?$ ]]; then IMG_ORIGINS=$((IMG_ORIGINS + 1)); else NOT_ORIGINS="${NOT_ORIGINS:+$NOT_ORIGINS, }$ENTRY"; fi
done <<<"$(env_value CSP_IMG_ORIGINS "$ENV_FILE" | tr ',' '\n')"
PROBLEM=""
if [ "$IMG_ORIGINS" = 0 ]; then PROBLEM="CSP_IMG_ORIGINS is not set"; fi
if [ -n "$NOT_ORIGINS" ]; then PROBLEM="CSP_IMG_ORIGINS has entries that are not an http(s) origin ($NOT_ORIGINS)"; fi
if [ -n "$PROBLEM" ]; then
  PROBLEM="$PROBLEM in $APP_ROOT/shared/.env.production: the admin's photos would be blocked"
  if [ "$TARGET" = production ]; then die "$PROBLEM."; else warn "$PROBLEM (unless CSP_MODE=report-only)."; fi
fi
if [ -n "$(env_value SENTRY_AUTH_TOKEN "$ENV_FILE")" ]; then
  die "SENTRY_AUTH_TOKEN is in $APP_ROOT/shared/.env.production, which is copied into every release. Remove it there; export it on this machine instead."
fi

if [ "$TARGET" = production ]; then
  printf 'Deploy %s to PRODUCTION? Type the tag: ' "$VERSION" >&2
  read -r TYPED || TYPED=""
  [ "$TYPED" = "$VERSION" ] || die "'$TYPED' is not $VERSION. Nothing was deployed."
fi

# --- build ----------------------------------------------------------------------------------------------------------
echo "== build"
(
  cd "$BUILD"
  # Both servers run with NODE_ENV=production; this is what tells their error reports apart.
  export NEXT_PUBLIC_APP_ENV="$TARGET" SENTRY_RELEASE="$VERSION"
  pnpm install --frozen-lockfile --silent
  pnpm build
)
# Standalone output needs static assets and public/ copied next to server.js.
cp -r "$BUILD/.next/static" "$BUILD/.next/standalone/.next/static"
if [ -d "$BUILD/public" ]; then cp -r "$BUILD/public" "$BUILD/.next/standalone/public"; fi
cp "$BUILD/ecosystem.config.cjs" "$BUILD/.next/standalone/"
echo "$VERSION" > "$BUILD/.next/standalone/REVISION"
: > "$BUILD/.next/standalone/.unchecked"

echo "== upload"
STATE=uploading
remote "$APP_ROOT" "$RELEASE" <<<'mkdir -p "$1/releases/$2"'
rsync -az --delete --chmod=Du=rwx,Dgo=rx,Fu=rw,Fgo=r -e "ssh ${SSH_OPTS[*]}" "$BUILD/.next/standalone/" "$USER_@$HOST:$APP_ROOT/releases/$RELEASE/"
# The release of the script before this one has neither file; it is live, so mark it: the first deploy needs something to go
# back to. One of ours that is live and still `.unchecked` failed its checks and never gets the mark.
remote "$APP_ROOT" <<'REMOTE'
set -Eeuo pipefail
live="$(readlink -f "$1/current" || true)"
if [ -n "$live" ] && [ -f "$live/server.js" ] && [ ! -e "$live/.activated" ] && [ ! -e "$live/.unchecked" ]; then
  echo "$(head -n 1 "$live/REVISION" 2>/dev/null || echo unknown) $(date -u -r "$live" +%Y-%m-%dT%H:%M:%SZ)" > "$live/.activated"
fi
REMOTE

echo "== activate"
activate_release "$RELEASE"
STATE=live

echo "== check"
check_site || die "$RELEASE is live but failed its check. Fix it, or go back: TARGET=$TARGET scripts/rollback-web.sh"

# --- mark it, and drop old releases ---------------------------------------------------------------------------------
# Stay: `current`, the newest activated releases, and the newest ones of any kind (one may be uploading right now).
remote "$APP_ROOT" "$RELEASE" "$KEEP_RELEASES" "$VERSION" "$CI" <<'REMOTE'
set -Eeuo pipefail
APP_ROOT="$1"; RELEASE="$2"; KEEP="$3"; VERSION="$4"; CI="$5"
cd "$APP_ROOT/releases"
echo "$VERSION $(date -u +%Y-%m-%dT%H:%M:%SZ) ci=$CI" > "$RELEASE/.activated"
rm -f -- "$RELEASE/.unchecked"
newest() { ls -1 | LC_ALL=C sort -r; }
keep="$(
  basename "$(readlink -f "$APP_ROOT/current")"
  newest | sed -n "1,${KEEP}p"
  newest | while read -r dir; do if [ -f "$dir/.activated" ]; then echo "$dir"; fi; done | sed -n "1,${KEEP}p"
)"
newest | while read -r dir; do
  grep -qxF -- "$dir" <<<"$keep" || rm -rf -- "$APP_ROOT/releases/$dir"
done
REMOTE
echo "deployed $RELEASE ($VERSION) to $TARGET"
