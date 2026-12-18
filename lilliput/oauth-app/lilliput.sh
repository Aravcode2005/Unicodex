#!/usr/bin/env bash
# Lilliput as an Isolated Web App, in its own Chrome profile (kept on disk, so a
# sign-in survives restarts). One VM at a time.
#   ./lilliput.sh login    official Claude Code OAuth sign-in (you click and approve)
#   ./lilliput.sh status   claude auth status
#   ./lilliput.sh claude   interactive Claude Code
#   ./lilliput.sh ask "…"  one prompt, with the Bash and Write tools allowed
#   ./lilliput.sh shell    interactive bash
#   ./lilliput.sh stop     close this Chrome
set -e
cd "$(dirname "$0")"
PORT=9556
B=${OUT:-$PWD/../out}/oauth-app
[ -f "$B/lilliput.swbn" ] || { echo "build it first: make oauth-app"; exit 1; }
APP=$(cat "$B/origin.txt")
# Chrome does not update an installed app from the command line, so every build
# has its own profile. After a rebuild, sign in again.
D=$HOME/.local/share/lilliput; P=$D/chrome-$(cat "$B/version.txt")
[ -d "$P" ] || [ "$1" = stop ] || echo "new build: starting with a fresh profile, not signed in"
H="/lilliput-helper --env SHELL=/bin/bash"
case "$1" in
  login)  CMD="/lilliput-helper --env SHELL=/bin/bash -- /claude auth login" ;;
  status) CMD="$H -- /claude auth status" ;;
  claude) CMD="$H -- /claude" ;;
  ask)    CMD="$H -- /claude -p \"$2\" --allowedTools Bash,Write,Read --strict-mcp-config" ;; # skip the account's connectors: slow here
  shell)  CMD="$H -- /bin/bash --norc -i" ;;
  stop)   ;;
  *) sed -n 2,10p "$0"; exit 2 ;;
esac
# only Chrome processes started by this script
pkill -f -- "--user-data-dir=$D/chrome-" || true
for _ in $(seq 20); do pgrep -f -- "--user-data-dir=$D/chrome-" >/dev/null || break; sleep .5; done
[ "$1" = stop ] && exit 0
mkdir -p "$P"; chmod 700 "$D" "$P"
# --password-store=basic: a locked KDE wallet otherwise stalls Chrome's requests
setsid google-chrome-stable --user-data-dir="$P" --remote-debugging-port=$PORT --no-first-run \
  --no-default-browser-check --password-store=basic \
  --enable-features=IsolatedWebApps,IsolatedWebAppDevMode \
  --install-isolated-web-app-from-file="$B/lilliput.swbn" about:blank \
  > "$D/chrome.log" 2>&1 < /dev/null &
for _ in $(seq 60); do curl -s -o /dev/null "http://127.0.0.1:$PORT/json/version" && break; sleep .5; done
exec node open-app.mjs $PORT "$APP" "$CMD"
