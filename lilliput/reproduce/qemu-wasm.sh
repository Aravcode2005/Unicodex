#!/usr/bin/env bash
# Build QEMU (x86_64 system emulator) to WebAssembly with Emscripten, following
# the upstream ktock/qemu-wasm README, at the revision in versions.env.
# Needs docker (set DOCKER="sudo docker" if your user is not in the docker group).
# Takes a long time (about an hour the first time).
# Output: out/qemu-wasm/{out.js,qemu-system-x86_64.wasm,qemu-system-x86_64.worker.js,pc-bios/}
. "$(dirname "$0")/common.sh"
DOCKER=${DOCKER:-docker}
need git
SRC=$OUT/src/qemu-wasm
DST=$OUT/qemu-wasm
NAME=scogo-qemu-wasm-build

say "fetching qemu-wasm into $SRC"
mkdir -p "$OUT/src"
fetch "$QEMU_WASM_REPO" "$QEMU_WASM_REV" "$SRC"
git -C "$SRC" apply "$REPRO"/patches/qemu-wasm/*.patch

say "building the Emscripten toolchain image (docker)"
$DOCKER build -t $NAME - < "$SRC/Dockerfile"
$DOCKER rm -f $NAME >/dev/null 2>&1 || true
$DOCKER run --rm -d --name $NAME -v "$SRC":/qemu/:ro $NAME >/dev/null
trap '$DOCKER rm -f $NAME >/dev/null 2>&1 || true' EXIT

say "configuring and compiling qemu-system-x86_64 for wasm32"
# Flags exactly as in the upstream README (x86_64 guest).
EXTRA_CFLAGS="-O3 -g -Wno-error=unused-command-line-argument -matomics -mbulk-memory -DNDEBUG -DG_DISABLE_ASSERT -D_GNU_SOURCE -sASYNCIFY=1 -pthread -sPROXY_TO_PTHREAD=1 -sFORCE_FILESYSTEM -sALLOW_TABLE_GROWTH -sTOTAL_MEMORY=2300MB -sWASM_BIGINT -sMALLOC=mimalloc --js-library=/build/node_modules/xterm-pty/emscripten-pty.js -sEXPORT_ES6=1 -sASYNCIFY_IMPORTS=ffi_call_js"
$DOCKER exec $NAME emconfigure /qemu/configure --static --target-list=x86_64-softmmu --cpu=wasm32 --cross-prefix= \
	--without-default-features --enable-system --with-coroutine=fiber --enable-virtfs \
	--extra-cflags="$EXTRA_CFLAGS" --extra-cxxflags="$EXTRA_CFLAGS" \
	--extra-ldflags="-sEXPORTED_RUNTIME_METHODS=getTempRet0,setTempRet0,addFunction,removeFunction,TTY,FS"
$DOCKER exec $NAME emmake make -j"$(nproc)" qemu-system-x86_64

say "copying the build out"
rm -rf "$DST"; mkdir -p "$DST/pc-bios"
$DOCKER cp $NAME:/build/qemu-system-x86_64 "$DST/out.js"
for f in qemu-system-x86_64.wasm qemu-system-x86_64.worker.js; do $DOCKER cp $NAME:/build/$f "$DST/"; done
for f in bios-256k.bin kvmvapic.bin linuxboot_dma.bin multiboot.bin multiboot_dma.bin vgabios-stdvga.bin; do
	cp "$SRC/pc-bios/$f" "$DST/pc-bios/"
done
say "qemu-wasm: $DST"
