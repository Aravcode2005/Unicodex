#!/usr/bin/env bash
# Assemble the static website that runs the VM inside a browser tab.
# Inputs: out/kernel/kernel.bin, out/rootfs/, out/qemu-wasm/ (or QEMU_WASM_DIR=…
# pointing at an existing build with out.js, the .wasm, the .worker.js, pc-bios/)
# Output: out/browser/  — serve it with:  python3 reproduce/web/serve.py 8099 out/browser
. "$(dirname "$0")/common.sh"
need npm python3
QW=${QEMU_WASM_DIR:-$OUT/qemu-wasm}
SITE=$OUT/browser
[ -f "$OUT/kernel/kernel.bin" ] || die "run reproduce/kernel.sh first"
[ -d "$OUT/rootfs" ]            || die "run reproduce/rootfs.sh first"
[ -f "$QW/out.js" ]             || die "no QEMU-wasm build in $QW: run reproduce/qemu-wasm.sh or set QEMU_WASM_DIR"

say "assembling $SITE"
rm -rf "$SITE"; mkdir -p "$SITE/vendor" "$SITE/pack"
cp "$REPRO/web/index.html" "$REPRO/web/agents-loader.js" "$REPRO/web/persist.js" "$SITE/"
# in-browser network stack (used with ?net=browser), see web/net/README.md
cp -r "$REPRO/web/net/dist" "$REPRO/web/net/c2w-net-proxy.wasm.gzip" "$REPRO/web/net/mockServiceWorker.js" "$SITE/"
cp "$QW/out.js" "$QW/qemu-system-x86_64.wasm" "$QW/qemu-system-x86_64.worker.js" "$SITE/"
python3 "$REPRO/web/fix-out-js.py" "$SITE/out.js"   # Emscripten symlinkat bug, see the script
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
( cd "$TMP" && npm pack -s "xterm@$XTERM_VERSION" "xterm-pty@$XTERM_PTY_VERSION" >/dev/null \
	&& mkdir a b && tar xzf "xterm-$XTERM_VERSION.tgz" -C a && tar xzf "xterm-pty-$XTERM_PTY_VERSION.tgz" -C b )
cp "$TMP/a/package/lib/xterm.js" "$TMP/b/package/index.js" "$TMP/a/package/css/xterm.css" "$SITE/vendor/"
mv "$SITE/vendor/index.js" "$SITE/vendor/xterm-pty.js"
cp "$QW"/pc-bios/*.bin "$SITE/pack/"
cp "$OUT/kernel/kernel.bin" "$SITE/pack/kernel.bin"
cp -a --link "$OUT/rootfs" "$SITE/pack/rootfs" 2>/dev/null || cp -a "$OUT/rootfs" "$SITE/pack/rootfs"
# netprobe: TCP check for ?net=browser (tools/netprobe). Optional: needs a static libc.
if cc -static -O2 -o "$SITE/pack/rootfs/netprobe" "$REPRO/../tools/netprobe/netprobe.c" 2>/dev/null; then
	echo "    netprobe: built into pack/rootfs/netprobe"
else
	rm -f "$SITE/pack/rootfs/netprobe"; echo "    netprobe: skipped (no static C toolchain)"
fi

# manifest.json: what agents-loader.js fetches into the tab's filesystem
( cd "$SITE" && python3 - <<'PY'
import os, json
files, dirs, links = [], [], []
for d, ds, fs in os.walk('pack'):
    for x in ds:
        p = os.path.join(d, x)
        (links if os.path.islink(p) else dirs).append(p)
    for x in fs:
        p = os.path.join(d, x)
        if os.path.islink(p): links.append(p); continue
        files.append({"p": p, "s": os.path.getsize(p), "x": os.access(p, os.X_OK)})
json.dump({"dirs": sorted(dirs), "files": files,
           "links": [{"p": p, "t": os.readlink(p)} for p in links]}, open('manifest.json', 'w'))
print(f"    manifest: {len(files)} files, {sum(f['s'] for f in files) >> 20} MiB")
PY
)
say "site ready: $SITE"
echo "    serve:  python3 $REPRO/web/serve.py 8099 $SITE"
echo "    open:   http://localhost:8099/index.html?cmd=/claude%20--version"
