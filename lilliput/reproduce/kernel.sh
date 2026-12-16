#!/usr/bin/env bash
# Build the Unikraft kernel that runs Claude Code and Codex.
#   upstream sources at the revisions in versions.env + reproduce/patches/*
# Output: out/kernel/kernel.bin
. "$(dirname "$0")/common.sh"
need git make gcc
SRC=$OUT/src
APP=$SRC/app-elfloader

say "fetching kernel sources into $SRC"
mkdir -p "$SRC"
fetch "$ELFLOADER_REPO" "$ELFLOADER_REV" "$APP"
mkdir -p "$APP/workdir/libs"
fetch "$UNIKRAFT_REPO" "$UNIKRAFT_REV" "$APP/workdir/unikraft"
fetch "$LIBELF_REPO"   "$LIBELF_REV"   "$APP/workdir/libs/libelf"
fetch "$LWIP_REPO"     "$LWIP_REV"     "$APP/workdir/libs/lwip"

say "applying $(ls "$REPRO"/patches/unikraft | wc -l) Unikraft + $(ls "$REPRO"/patches/app-elfloader | wc -l) app-elfloader patches"
apply_patches "$APP/workdir/unikraft" "$REPRO/patches/unikraft"
apply_patches "$APP"                  "$REPRO/patches/app-elfloader"

say "building (a few minutes)"
cp "$REPRO/configs/kernel.config" "$APP/workdir/kernel.config"
# The Makefile finds its sources through $PWD, so build from inside the app.
# Pass UK_CONFIG on every call, or make falls back to a default config.
( cd "$APP" && make -j"$(nproc)" UK_BUILD="$APP/workdir/build" UK_CONFIG="$APP/workdir/kernel.config" )

mkdir -p "$OUT/kernel"
cp "$APP/workdir/build/elfloader_qemu-x86_64" "$OUT/kernel/kernel.bin"
say "kernel: $OUT/kernel/kernel.bin ($(du -h "$OUT/kernel/kernel.bin" | cut -f1))"
