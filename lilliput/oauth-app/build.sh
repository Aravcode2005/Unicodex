#!/usr/bin/env bash
# Build Lilliput as an Isolated Web App (official Claude Code sign-in in the tab).
#   in:  out/browser (make browser)
#   out: out/oauth-app/lilliput.swbn, a signed web bundle for this machine.
# The bundle contains the official Claude Code binary: do not redistribute it.
HERE=$(cd "$(dirname "$0")" && pwd)
. "$HERE/../reproduce/common.sh"
need go node npm gcc python3 ldd
[ -f "$OUT/browser/manifest.json" ] || die "run make browser first"
W=$OUT/oauth-app; SITE=$W/site
rm -rf "$SITE"; mkdir -p "$W"
cp -a --link "$OUT/browser" "$SITE" 2>/dev/null || cp -a "$OUT/browser" "$SITE"
put() { mkdir -p "$(dirname "$2")"; cp --remove-destination "$1" "$2"; } # never write through a hard link

say "page"
for f in app.js oauth.js tt.js index.html agents-loader.js persist.js icon.png .well-known/manifest.webmanifest; do put "$HERE/app/$f" "$SITE/$f"; done
cp "$OUT/browser/out.js" "$W/out.js"; python3 "$REPRO/web/fix-out-js.py" "$W/out.js"; mv -f "$W/out.js" "$SITE/out.js"

say "network proxy (Go -> WebAssembly)"
( cd "$HERE/proxy" && GOOS=wasip1 GOARCH=wasm go build -o "$W/proxy.wasm" . )
gzip -9 -c "$W/proxy.wasm" > "$W/proxy.gz"; mv -f "$W/proxy.gz" "$SITE/c2w-net-proxy.wasm.gzip"

say "network bridge (Direct Sockets)"   # no devtool: it uses eval(), which the app's CSP forbids
rm -rf "$W/bridge"; cp -r "$HERE/bridge" "$W/bridge"
( cd "$W/bridge" && npm ci -s --no-audit --no-fund && npx webpack --devtool false --stats=errors-only )
for f in stack.js stack-worker.js; do put "$W/bridge/dist/$f" "$SITE/dist/$f"; done

say "guest: helper, bash"
FS=$SITE/pack/rootfs; rm -f "$FS"/{netprobe,codex}; mkdir -p "$FS/bin"
gcc -O2 -static-pie -s -o "$W/helper" "$HERE/helper/lilliput-helper.c"; put "$W/helper" "$FS/lilliput-helper"; put "$W/helper" "$FS/lilliput-open"   # the guest's $BROWSER
put /bin/bash "$FS/bin/bash"   # the host's bash and its libraries
for lib in $(ldd /bin/bash | awk '/=> \// {print $3}' | grep -vE 'libc\.so|ld-linux'); do put "$(readlink -f "$lib")" "$FS/usr/lib/$(basename "$lib")"; done

say "bundle"
python3 - "$SITE" <<'PY'
import json, os, sys
os.chdir(sys.argv[1]); files, dirs, links = [], [], []
for d, ds, fs in os.walk('pack'):
    for x in ds:
        p = os.path.join(d, x); (links if os.path.islink(p) else dirs).append(p)
    for x in fs:
        p = os.path.join(d, x)
        if os.path.islink(p): links.append(p)
        else: files.append({"p": p, "s": os.path.getsize(p), "x": os.access(p, os.X_OK)})
os.path.exists('manifest.json') and os.remove('manifest.json')
json.dump({"dirs": sorted(dirs), "files": files, "links": [{"p": p, "t": os.readlink(p)} for p in links]}, open('manifest.json', 'w'))
PY
mkdir -p "$W/bundler"; cp "$HERE"/{package.json,package-lock.json,bundle.mjs} "$W/bundler/"
( cd "$W/bundler" && npm ci -s --no-audit --no-fund && node bundle.mjs "$SITE" "$W" )
say "ready. Next: oauth-app/lilliput.sh login"
