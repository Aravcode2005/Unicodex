#!/usr/bin/env bash
# Build the Unicodex kernel: Unikraft app-elfloader + the patches in kernel/patches.
# Output: build/kernel/elfloader_qemu-x86_64 (~1 MB)
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
WORK=${WORK:-$ROOT/build/src}
OUT=$ROOT/build/kernel

# Pinned upstream revisions this work was tested on.
ELFLOADER_REPO=https://github.com/unikraft/app-elfloader.git   ELFLOADER_REV=0cd7a2b
UNIKRAFT_REPO=https://github.com/unikraft/unikraft.git          UNIKRAFT_REV=6b43e325
LIBELF_REPO=https://github.com/unikraft/lib-libelf.git          LIBELF_REV=c03d4ce
LWIP_REPO=https://github.com/unikraft/lib-lwip.git              LWIP_REV=f2fb6e0

fetch() { # repo rev dir
    [ -d "$3/.git" ] || git clone -q "$1" "$3"
    git -C "$3" fetch -q origin
    git -C "$3" checkout -q --detach "$2"
}
patch_in() { # dir patchdir
    git -C "$1" -c user.name=unicodex -c user.email=unicodex@localhost am -q --3way "$2"/*.patch
}

APP=$WORK/app-elfloader
echo "==> fetching sources into $WORK"
mkdir -p "$WORK"
fetch $ELFLOADER_REPO $ELFLOADER_REV "$APP"
mkdir -p "$APP"/workdir/libs
fetch $UNIKRAFT_REPO  $UNIKRAFT_REV  "$APP"/workdir/unikraft
fetch $LIBELF_REPO    $LIBELF_REV    "$APP"/workdir/libs/libelf
fetch $LWIP_REPO      $LWIP_REV      "$APP"/workdir/libs/lwip

echo "==> applying Unicodex patches"
patch_in "$APP"/workdir/unikraft  "$ROOT"/kernel/patches/unikraft
patch_in "$APP"/workdir/libs/lwip "$ROOT"/kernel/patches/lib-lwip

echo "==> building"
cd "$APP"
cp "$ROOT"/kernel/config/unicodex.config workdir/unicodex.config
# Pass UK_CONFIG on every make call, or make regenerates a default config.
make -j"$(nproc)" UK_BUILD="$APP"/workdir/build UK_CONFIG="$APP"/workdir/unicodex.config

mkdir -p "$OUT"
cp "$APP"/workdir/build/elfloader_qemu-x86_64 "$OUT"/
echo "==> kernel: $OUT/elfloader_qemu-x86_64 ($(du -h "$OUT"/elfloader_qemu-x86_64 | cut -f1))"
