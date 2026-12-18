#!/usr/bin/env bash
# Headless test Chrome for ui-test.mjs: low priority, capped memory and CPU, own
# profile on disk. usage: test-chrome.sh start|stop
D=$HOME/.cache/lilliput-test; U=lilliput-test-chrome
systemctl --user stop $U.scope 2>/dev/null
[ "$1" = start ] || exit 0
rm -rf "$D/profile"; mkdir -p "$D/profile"
setsid systemd-run --user --scope -q --unit=$U -p MemoryMax=5G -p CPUQuota=500% -p CPUWeight=20 nice -n 15 \
 google-chrome-stable --headless=new --window-size=1280,900 --user-data-dir="$D/profile" --remote-debugging-port=9561 --no-first-run --no-default-browser-check --password-store=basic \
 --enable-features=IsolatedWebApps,IsolatedWebAppDevMode --install-isolated-web-app-from-file="$(cd "$(dirname "$0")/../.." && pwd)/out/oauth-app/lilliput.swbn" about:blank > "$D/chrome.log" 2>&1 < /dev/null &
