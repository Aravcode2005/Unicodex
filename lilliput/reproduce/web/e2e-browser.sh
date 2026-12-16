#!/usr/bin/env bash
# The 5 end-to-end checks, in a REAL Chrome tab instead of native QEMU.
# Each check opens a fresh tab (a fresh VM), waits for the VM to power off,
# matches the terminal text and saves a screenshot.
#
#   make serve                                    # site on :8099 (other shell)
#   google-chrome --headless=new --disable-gpu --remote-debugging-port=9333 \
#                 --user-data-dir=/tmp/e2e-chrome about:blank &
#   reproduce/web/e2e-browser.sh                  # -> out/browser-tests/<date>/
#
#   ONLY=codex  CDP=9333  URL=http://localhost:8099/index.html  T=700   (overrides)
W="$(cd "$(dirname "$0")" && pwd)"
R=${R:-$W/../../out/browser-tests/$(date +%F)}; CDP=${CDP:-9333}; URL=${URL:-http://localhost:8099/index.html}
rm -rf "$R"; mkdir -p "$R"
tt() { # name expect cmd
  local name=$1 exp=$2 cmd=$3 enc t0=$SECONDS st r
  enc=$(python3 -c 'import sys,urllib.parse;print(urllib.parse.quote(sys.argv[1]))' "$cmd")
  SHOT="$R/$name.png" timeout ${T:-700} node "$W/browser-run.mjs" "$CDP" "$URL?cmd=$enc" $(( ${T:-700} - 60 )) \
    > "$R/$name.out" 2> "$R/$name.err"
  st=$(grep -o -- '--- status.*' "$R/$name.out")
  if grep -aqE -- "$exp" "$R/$name.out" && grep -q 'exit=83 ' "$R/$name.out"; then r=PASS; else r=FAIL; fi
  printf '%s  %-22s %5ss  %s\n' $r "$cmd" $((SECONDS-t0)) "$st" | tee -a "$R/summary.txt"
}
ONLY=${ONLY:-claude codex}
t() { case " $ONLY " in *" ${1%%-*} "*) tt "$@";; esac; }
t claude-version '[0-9.]+ \(Claude Code\)'        '/claude --version'
t claude-p       'Not logged in'                    '/claude -p hi'
t claude-mcp     'MCP.{0,8}servers.{0,8}configured' '/claude mcp list'
t codex-version  'codex-cli [0-9.]+'                '/codex --version'
t codex-login    'Not logged in'                    '/codex login status'
echo "results in $R"
