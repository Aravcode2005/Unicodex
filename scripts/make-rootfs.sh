#!/usr/bin/env bash
# Assemble the 9p root filesystem: the official, unmodified Codex musl binary
# from npm, a CA bundle, and a tiny /etc. Nothing else: no shell, no libc.
# Usage: scripts/make-rootfs.sh [codex-version]   (default: 0.174.0)
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
VERSION=${1:-0.174.0}
FS=${ROOTFS:-$ROOT/build/rootfs}
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT

echo "==> fetching @openai/codex@$VERSION (linux-x64 musl build)"
( cd "$TMP" && npm pack -s "@openai/codex@$VERSION-linux-x64" >/dev/null && tar xzf ./*.tgz )
BIN=$(find "$TMP"/package -type f -name codex -path '*x86_64-unknown-linux-musl*' | head -1)
[ -n "$BIN" ] || { echo "codex musl binary not found in package" >&2; exit 1; }

mkdir -p "$FS"/{etc/ssl/certs,root/.codex,dev,proc,tmp,workspace}
install -m755 "$BIN" "$FS"/codex
cp -n "$ROOT"/rootfs-skel/etc/* "$FS"/etc/
cp -n "$ROOT"/rootfs-skel/root/.codex/config.toml "$FS"/root/.codex/
for ca in /etc/ssl/certs/ca-certificates.crt /etc/pki/tls/certs/ca-bundle.crt; do
    [ -f "$ca" ] && { cp "$ca" "$FS"/etc/ssl/certs/ca-certificates.crt; break; }
done

echo "==> rootfs ready: $FS"
echo "    codex sha256: $(sha256sum "$FS"/codex | cut -c1-16)…  (unmodified, straight from npm)"
