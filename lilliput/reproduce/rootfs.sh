#!/usr/bin/env bash
# Assemble the guest root filesystem: the official, unmodified Claude Code and
# Codex binaries from npm, the glibc Claude Code needs, CA certificates, /etc.
# No logins are ever put here.
# Output: out/rootfs/
. "$(dirname "$0")/common.sh"
need npm tar zstd sha256sum curl
FS=$OUT/rootfs
DL=$OUT/downloads
mkdir -p "$DL"
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT

say "Claude Code $CLAUDE_VERSION ($CLAUDE_NPM)"
( cd "$TMP" && npm pack -s "$CLAUDE_NPM@$CLAUDE_VERSION" >/dev/null && mkdir c && tar xzf ./*.tgz -C c && rm ./*.tgz )
check_sha "$TMP/c/package/claude" "$CLAUDE_SHA256"

say "Codex $CODEX_VERSION ($CODEX_NPM, linux-x64 musl build)"
( cd "$TMP" && npm pack -s "$CODEX_NPM@$CODEX_VERSION-linux-x64" >/dev/null && mkdir x && tar xzf ./*.tgz -C x && rm ./*.tgz )
CODEX_BIN=$(find "$TMP/x/package" -type f -name codex -path '*x86_64-unknown-linux-musl*' | head -1)
[ -n "$CODEX_BIN" ] || die "codex musl binary not found in the npm package"
check_sha "$CODEX_BIN" "$CODEX_SHA256"

say "glibc for Claude Code ($GLIBC_PKG)"
if [ ! -f "$DL/$GLIBC_PKG" ]; then
	if [ -f "/var/cache/pacman/pkg/$GLIBC_PKG" ]; then cp "/var/cache/pacman/pkg/$GLIBC_PKG" "$DL/"
	else curl -fL --retry 3 -o "$DL/$GLIBC_PKG" "$GLIBC_URL"; fi
fi
check_sha "$DL/$GLIBC_PKG" "$GLIBC_SHA256"
mkdir -p "$TMP/g"
tar --zstd -xf "$DL/$GLIBC_PKG" -C "$TMP/g" usr/lib/libc.so.6 usr/lib/libm.so.6 usr/lib/libdl.so.2 \
	usr/lib/libpthread.so.0 usr/lib/librt.so.1 usr/lib/ld-linux-x86-64.so.2

say "assembling $FS"
rm -rf "$FS"
mkdir -p "$FS"/{dev,proc,tmp,root/.claude,root/.codex,usr/lib,lib64,etc/ssl/certs}
install -m755 "$TMP/c/package/claude" "$FS/claude"
install -m755 "$CODEX_BIN" "$FS/codex"
install -m755 "$TMP"/g/usr/lib/{libc.so.6,libm.so.6,libdl.so.2,libpthread.so.0,librt.so.1} "$FS/usr/lib/"
install -m755 "$TMP/g/usr/lib/ld-linux-x86-64.so.2" "$FS/lib64/"
ln -s usr/lib "$FS/lib"
cp "$REPRO"/rootfs-skel/etc/* "$FS/etc/" 2>/dev/null || true
for ca in /etc/ssl/certs/ca-certificates.crt /etc/pki/tls/certs/ca-bundle.crt /etc/ssl/cert.pem; do
	[ -f "$ca" ] && { cp -L "$ca" "$FS/etc/ssl/certs/ca-certificates.crt"; cp -L "$ca" "$FS/etc/ssl/cert.pem"; break; }
done
[ -f "$FS/etc/ssl/certs/ca-certificates.crt" ] || die "no CA bundle found on this host"
say "rootfs ready: $FS ($(du -sh "$FS" | cut -f1))"
