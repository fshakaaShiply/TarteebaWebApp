# shellcheck shell=bash
# Shared by scripts/deploy-web.sh and scripts/rollback-web.sh: which server, how to reach it, how a release goes live and
# how we know that it works. Sourced, never run. The caller sets REPO_DIR, KEEP_RELEASES (deploy) and reads TARGET.
#
# The server's addresses are not written here (DECISION P6-L10). They come from the target file of the API repository,
# infra/env/<target>.env (DEPLOY_HOST, DEPLOY_USER, WEB_HOST, optional WEB_ROOT; no secrets). Staging's may also come
# from the environment, production's only from its file. Always from the environment, both optional:
#   TARTEEBA_ENV_DIR   folder of the target files (default: ../TarteebaBackendApp/infra/env next to this repository)
#   DEPLOY_KEY         path of the ssh key, when it is not ssh's default one

die() { echo "error: $*" >&2; exit 1; }
warn() { echo "warning: $*" >&2; }

# The last KEY=value line of a dotenv file, without quotes. The file is read, never sourced.
env_value() { # KEY FILE
  sed -n "s/^[[:space:]]*\(export[[:space:]]\{1,\}\)\{0,1\}$1=//p" "$2" | tail -n 1 | tr -d '\r' \
    | sed -e 's/^"\([^"]*\)".*$/\1/' -e t -e "s/^'\([^']*\)'.*\$/\1/" -e t -e 's/[[:space:]]#.*$//' -e 's/[[:space:]]*$//'
}

# One address of the server. A DEPLOY_HOST left in the shell from staging must never send a production release there, so
# production reads its target file only, and for both targets we stop when the environment names something else.
target_value() { # KEY [default]
  local key="$1" from_env="${!1:-}" from_file="" value
  if [ -f "$TARGET_FILE" ]; then from_file="$(env_value "$key" "$TARGET_FILE")"; fi
  if [ "$TARGET" = production ]; then
    value="${from_file:-${2:-}}"
    [ -n "$value" ] || die "$key is not set in $TARGET_FILE. Production's addresses come from that file only, not from the environment."
  else
    value="${from_file:-${from_env:-${2:-}}}"
    [ -n "$value" ] || die "$key is not set for TARGET=$TARGET: no $TARGET_FILE with it, and not in the environment."
  fi
  if [ -n "$from_env" ] && [ "$from_env" != "$value" ]; then
    die "$key is '$from_env' in the environment but '$value' for TARGET=$TARGET (see $TARGET_FILE). Unset one of them."
  fi
  # These values end up in remote command lines.
  [[ "$value" =~ ^[A-Za-z0-9._:/@-]+$ && "$value" != -* ]] || die "$key has characters an address cannot have: $value"
  printf '%s' "$value"
}

load_target() {
  case "${TARGET:-}" in
    staging | production) ;;
    "") die "TARGET is not set. Use TARGET=staging or TARGET=production; there is no default server." ;;
    *) die "unknown TARGET '$TARGET' (staging or production)." ;;
  esac
  TARGET_FILE="${TARTEEBA_ENV_DIR:-$REPO_DIR/../TarteebaBackendApp/infra/env}/$TARGET.env"
  HOST="$(target_value DEPLOY_HOST)" || exit 1
  USER_="$(target_value DEPLOY_USER)" || exit 1
  SITE="$(target_value WEB_HOST)" || exit 1
  APP_ROOT="$(target_value WEB_ROOT /var/www/tarteeba/web)" || exit 1
  SSH_OPTS=(-o BatchMode=yes -o StrictHostKeyChecking=accept-new)
  if [ -n "${DEPLOY_KEY:-}" ]; then SSH_OPTS+=(-i "$DEPLOY_KEY"); fi
}

# Runs the script on stdin on the server, with positional arguments (checked by target_value or is_release_name).
remote() { ssh "${SSH_OPTS[@]}" "$USER_@$HOST" bash -s -- "$@"; }

is_release_name() { [[ "$1" =~ ^[0-9]{14}-[0-9a-f]{7,40}$ ]]; }

# Points `current` at a release and reloads PM2. Ends with an error when that release does not answer on the server itself.
activate_release() { # RELEASE
  remote "$APP_ROOT" "$1" <<'REMOTE'
set -Eeuo pipefail
APP_ROOT="$1"; RELEASE="$2"
[ -f "$APP_ROOT/releases/$RELEASE/server.js" ] || { echo "error: $APP_ROOT/releases/$RELEASE has no server.js" >&2; exit 1; }
ln -sfn "$APP_ROOT/releases/$RELEASE" "$APP_ROOT/current.tmp" && mv -Tf "$APP_ROOT/current.tmp" "$APP_ROOT/current"
cd "$APP_ROOT/current"
export WEB_ROOT="$APP_ROOT" # read by ecosystem.config.cjs
if pm2 describe tarteeba-web >/dev/null 2>&1; then
  pm2 reload ecosystem.config.cjs --update-env >/dev/null
else
  pm2 start ecosystem.config.cjs >/dev/null
fi
pm2 save >/dev/null
# The second address exists in this build only: PM2 could still be running another release, from another folder.
BUILD_FILE="_next/static/$(cat .next/BUILD_ID)/_buildManifest.js"
answers=no
for _ in $(seq 1 20); do
  if curl -fsS -o /dev/null http://127.0.0.1:3000/admin/login; then
    if curl -fs -o /dev/null "http://127.0.0.1:3000/$BUILD_FILE"; then answers=yes; break; fi
    answers=another
  fi
  sleep 1
done
case "$answers" in
  no) echo "error: the app does not answer on 127.0.0.1:3000 after the reload" >&2; exit 1 ;;
  another)
    echo "error: 127.0.0.1:3000 answers, but not with $RELEASE. If 'pm2 describe tarteeba-web' shows another 'exec cwd' than $APP_ROOT/current, run 'pm2 delete tarteeba-web' and try again." >&2
    exit 1 ;;
esac
sudo /usr/local/sbin/tarteeba-activate web
REMOTE
}

# The site from outside, through Cloudflare and nginx.
check_site() {
  local health code
  curl -fsS -o /dev/null -w 'admin login %{http_code}\n' "https://$SITE/admin/login" || return 1
  # The admin API proxy must reach the API: its health endpoint answers through /backend (200, or 503 while one of the
  # API's dependencies is down; either way the body comes from the API).
  health="$(curl -sS -H 'Accept: application/json' -w '\n%{http_code}' "https://$SITE/backend/api/v1/public/health" || true)"
  code="${health##*$'\n'}"
  if ! grep -q '"service":"tarteeba-api"' <<<"$health"; then
    echo "API proxy check failed: /backend/api/v1/public/health answered ${code:-nothing} without the API's health body." >&2
    return 1
  fi
  echo "api health through /backend proxy $code"
  if [ "$code" != "200" ]; then warn "the API reports a degraded dependency"; fi
}
