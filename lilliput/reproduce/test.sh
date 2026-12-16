#!/usr/bin/env bash
# End-to-end checks: boot the kernel in QEMU and run the official agents.
#   reproduce/test.sh            KVM (fast) + browser-like (software emulation, 1 GiB, no network)
#   reproduce/test.sh kvm        only KVM
#   reproduce/test.sh browser    only browser-like
# Each test boots a fresh copy of out/rootfs. A test passes when the expected
# text (an extended regex) appears; "exit" shows whether the VM then shut down cleanly (83).
. "$(dirname "$0")/common.sh"
need qemu-system-x86_64
MODE=${1:-all}
K=$OUT/kernel/kernel.bin
[ -f "$K" ] && [ -d "$OUT/rootfs" ] || die "build first: reproduce/kernel.sh && reproduce/rootfs.sh"
RUNS=$OUT/test-runs; rm -rf "$RUNS"; mkdir -p "$RUNS"
pass=0; fail=0

run() { # run MODE NAME EXPECT ARGS...
	local mode=$1 name=$2 expect=$3; shift 3
	local dir=$RUNS/$mode-$name accel net mem
	cp -a --link "$OUT/rootfs" "$dir" 2>/dev/null || cp -a "$OUT/rootfs" "$dir"
	if [ "$mode" = kvm ]; then accel="-enable-kvm -cpu host"; mem=2G
		net="-netdev user,id=n0 -device virtio-net-pci,netdev=n0"; local ip="netdev.ip=10.0.2.15/24:10.0.2.2:10.0.2.3"
	else accel="-accel tcg,tb-size=500 -cpu max"; mem=1G; net="-nic none"; local ip=""; fi
	local t0=$SECONDS rc=0
	# shellcheck disable=SC2086
	timeout 600 qemu-system-x86_64 -m $mem $accel -nodefaults -display none -monitor none \
		-serial file:"$dir.serial.log" -device isa-debug-exit \
		-chardev stdio,id=c0,signal=off -device virtio-serial-pci -device virtconsole,chardev=c0 $net \
		-fsdev local,security_model=none,id=fs0,path="$dir" -device virtio-9p-pci,fsdev=fs0,mount_tag=fs1 \
		-kernel "$K" -append "posix_tty.console=hvc0 $ip -- $*" </dev/null >"$dir.console.log" 2>&1 || rc=$?
	local exitmsg="exit $rc"; [ $rc = 83 ] && exitmsg="exit clean"
	grep -q "fid_active_list" "$dir.console.log" && exitmsg="exit dirty (known 9P fid leak at unmount)"
	if grep -aqE -- "$expect" "$dir.console.log"; then
		printf '  PASS  %-8s %-24s %4ss  %s\n' "$mode" "$*" $((SECONDS - t0)) "$exitmsg"; pass=$((pass + 1))
	else
		printf '  FAIL  %-8s %-24s %4ss  %s  (log: %s)\n' "$mode" "$*" $((SECONDS - t0)) "$exitmsg" "$dir.console.log"; fail=$((fail + 1))
	fi
}

suite() {
	run "$1" claude-version "$CLAUDE_VERSION \(Claude Code\)"         /claude --version
	run "$1" claude-p       "Not logged in"                         /claude -p hi
	run "$1" claude-mcp     "MCP.{0,8}servers.{0,8}configured"      /claude mcp list   # TUI puts cursor codes between words
	run "$1" codex-version  "codex-cli $CODEX_VERSION"              /codex --version
	run "$1" codex-login    "Not logged in"                         /codex login status
}

say "end-to-end tests ($MODE)"
if [ "$MODE" != browser ]; then
	if [ -w /dev/kvm ]; then suite kvm; else echo "  (no /dev/kvm: skipping KVM tests)"; fi
fi
[ "$MODE" != kvm ] && suite browser
say "$pass passed, $fail failed  (logs: $RUNS)"
[ $fail = 0 ]
