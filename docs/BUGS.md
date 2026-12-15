> Dev notes from the bring-up (2026-12-14). Paths like `~/browserLinux/...` and `~/uk-src/...` refer to the original dev machine; in this repo the launcher is `scripts/unicodex`, the kernel patches are in `kernel/patches/` and the config is `kernel/config/unicodex.config`.

# Codex on Unikraft elfloader: what was broken, in simple words

Date: 2026-12-14. Codex v0.174.0, Unikraft 0.21.0 (Ijiraq), elfloader, QEMU/KVM.

## How to run it now

```sh
cd ~/browserLinux/run-app-elfloader
./run-codex-net.sh
```

Codex starts (about 10 seconds), is already signed in, and answers prompts.
The script now uses the fast kernel without syscall tracing (`build-virtconsole-nostrace`).
To use the tracing kernel instead: `KERNEL=$HOME/uk-src/elfloader/workdir/build-virtconsole/elfloader_qemu-x86_64 ./run-codex-net.sh`.
Kernel command line splits on spaces, so `codex exec` prompts passed as arguments can't contain spaces.

---

## Bugs we FIXED

### 1. The VM had no network card
**What happened:** Codex tried to reach the internet and every attempt failed with "No route to host".
**Why:** The QEMU command never gave the VM a network card. It's like a computer with no network cable plugged in.
**Fix:** `run-codex-net.sh` adds a virtual network card (`-netdev user` + `virtio-net-pci`).

### 2. The kernel couldn't be told its IP address
**What happened:** Even with a network card, the VM had no address, so it still couldn't talk to anything.
**Why:** The kernel option that reads `netdev.ip=...` from the boot command line (`CONFIG_LIBUKNETDEV_EINFO_LIBPARAM`) was switched off, and the network stack has no DHCP (automatic address) turned on either.
**Fix:** We turned that option on in `~/uk-src/elfloader/workdir/virtconsole.config` and rebuilt. The script now passes `netdev.ip=10.0.2.15/24:10.0.2.2:10.0.2.3`.
Backups: `virtconsole.config.pre-net.bak`, `build-virtconsole/elfloader_qemu-x86_64.pre-net.bak`.

### 3. The DNS server address was written wrong
**What happened:** Codex couldn't turn names like `api.github.com` into IP addresses.
**Why:** `/etc/resolv.conf` said `nameserver 10.2.3`. That's a typo: the address only has 3 numbers, but an IP address needs 4.
**Fix:** We changed it to `nameserver 10.0.2.3` (QEMU's built-in DNS server). Backups end in `.bak`.

### 4. No trusted certificates in the filesystem
**What happened:** It wasn't failing yet, but secure (HTTPS) connections would have failed, because Codex couldn't check whether a server is real.
**Why:** The rootfs had no `/etc/ssl/certs/ca-certificates.crt`.
**Fix:** We copied the host's certificate bundle into the rootfs.

**Result:** In a test boot, DNS worked, TCP connected and the TLS handshake with GitHub finished.

### 5b. Codex froze at "Working (0s)" after you sent a prompt (the big one)
**What happened:** You type a prompt, press Enter, and the screen freezes at "Working (0s)". The timer doesn't even move, and the CPU goes to 100%. Startup was also very slow for the same reason.
**Why:** Codex has threads that "sleep a little, then check again". They sleep with `clock_nanosleep(CLOCK_MONOTONIC, ...)`. Unikraft only really sleeps for `CLOCK_REALTIME`. For every other clock it just says "done!" right away without sleeping. So the "sleep a little" loop becomes a loop that never stops. Unikraft's scheduler is cooperative: a thread only gives up the CPU when it blocks. This loop never blocks, so the screen thread and the network thread never get to run. In the tracing kernel we counted about 78,000 of these fake sleeps in 80 seconds.
`codex exec` (no animated screen) still worked, which is how we narrowed it down.
**Fix:** `unikraft/lib/posix-time/time.c`: `clock_nanosleep` now really sleeps for `CLOCK_MONOTONIC`/`CLOCK_BOOTTIME`/`CLOCK_REALTIME`, handles absolute deadlines (`TIMER_ABSTIME`), and returns an error for unknown clocks instead of a fake "success". Rebuilt `build-virtconsole-nostrace` with `UK_CONFIG=workdir/virtconsole-nostrace.config`. Old kernel: `elfloader_qemu-x86_64.pre-nanosleep.bak`. The change is not committed yet.
**Result:** The prompt gets an answer in about 5 seconds ("Hello from a Unikraft unikernel!"). The CPU drops to 0% when idle.
**Upstream:** Still broken on `unikraft/unikraft` staging. Open PR **unikraft/unikraft#1973** (by danbugs) fixes the same stub, so this is *not* a new PR. Codex is a good real-world test case to mention on that PR.

### 5e. Typing worked but Enter didn't send the prompt
**What happened:** In a normal terminal (Konsole), you type a prompt and press Enter, and nothing is sent.
**Why:** Codex puts the terminal in "raw mode" (it turns off `ICRNL`, `ECHO` and `OPOST`), so it gets keys exactly as typed. Unikraft's console ignored that request (`TCSETS` was a stub that only printed "settings stubbed"). It kept turning Enter (`\r`) into newline (`\n`), and Codex reads `\n` as Ctrl-J, which means "add a new line", not "send". Our test harness sent Enter in the kitty format, so it didn't hit this.
**Fix:** `unikraft/lib/ukfile-console/console.c`: the console now keeps real terminal settings. `TCSETS`/`TCSETS2` save them and `TCGETS`/`TCGETS2` return them. `\r`→`\n` only happens when `ICRNL` is on, echo only when `ECHO` is on, and `\n`→`\r\n` only when `OPOST|ONLCR` is on. Old kernel: `elfloader_qemu-x86_64.pre-termios.bak`. Not committed yet.
**Upstream:** Still broken on staging. Open PR **#1978** (danbugs) adds per-file termios and fixes `ECHO`, but it still turns `\r` into `\n` on every terminal read without checking `ICRNL`. So this part is **new**. It's best sent as a review comment on #1978 or as a small follow-up PR.

### 5f. Window size is always 80x24 (open)
`TIOCGWINSZ` always answers 80 columns by 24 rows, so Codex draws a small screen in a big terminal. A virtio console can't report the host window size by itself. A fix would need a boot parameter or the virtio-console resize feature.

### 5g. Running several copies at once
All VMs share one rootfs and one `/root/.codex`, so their databases and locks clash. Run one at a time. The launcher now also adds `--no-daemon` by default.

### 5c. Plugin sync starved the screen at startup
**What happened:** On the first boots, Codex downloaded its plugin catalog. This hogged the CPU and the screen stopped updating.
**Fix (workaround):** Turned off `plugins` and `remote_plugin` in `/root/.codex/config.toml` inside the rootfs (backup `config.toml.bak`). This was probably mostly bug 5b too. It can likely be turned back on now.

### 5d. Enter key didn't work in the test terminal
**Why:** Codex asks the terminal for the "kitty keyboard protocol" and then expects Enter as `ESC[13u`. Our test harness didn't send that. This isn't a Unikraft bug, and real terminals are fine.

---

## Bugs still OPEN (Codex works around them for now)

### 5. Debug syscall log gets mixed into the Codex screen
**What you see:** Lines like `mmap(...) = ...` mixed into the Codex screen, which makes it messy.
**Why:** The kernel is built with syscall tracing (`CONFIG_LIBSYSCALL_SHIM_STRACE=y`), and the kernel sends its messages to *every* console, including the one Codex draws on. This was already happening before our changes.
**Fix idea:** Turn strace off for normal use, or make kernel messages go only to the serial log.

### 6. `inotify` is missing (watching files for changes)
**What you see:** Nothing visible; Codex just doesn't notice file changes on its own.
**Why:** Unikraft doesn't have `inotify_init1` yet. It answers "Function not implemented".
**Upstream:** No issue or PR for this exists yet. It's a real feature (several days of work), not a small fix.

### 7. Codex's sandbox can't start (Linux namespaces)
**What you see:** Nothing visible yet. When Codex tries to run shell commands in a sandbox, that will probably fail.
**Why:** Codex asks for `clone()` with "new namespace" flags (`CLONE_NEWCGROUP` and others). Unikraft has no namespaces, so it answers "Operation not supported". A unikernel only ever runs one app, so namespaces don't really fit it.
**Fix idea:** Run Codex with its sandbox turned off (for example `--sandbox danger-full-access`). The VM itself already acts as the sandbox.

### 8. `brk` is not implemented
**What you see:** Nothing. The memory allocator (jemalloc) falls back to `mmap`.
**Why:** Unikraft doesn't implement `brk` on purpose. This is harmless.

### 9. Leftover temp folder warning
**What you see:** `WARNING: failed to clean up stale arg0 temp dirs: Directory not empty` at startup.
**Why:** An earlier run left files in `/root/.codex/tmp/arg0-linux/`, and deleting a folder that still has files in it fails. This is harmless. You can delete that folder in the rootfs.

### 10. Logging in (DONE)
Logged in with Device Code on 2026-12-14. `/root/.codex/auth.json` now exists in the rootfs. Device-code sign-in first had to be switched on in ChatGPT → Settings → Security.

---

## Upstream PR (new, nobody has sent it yet)

**Repo:** `unikraft/lib-lwip`. **Bug:** when the kernel reads `netdev.ip=<ip>/<bits>`, the length check is off by one (`>` instead of `>=`). An IP string that is too long can then write 1 byte past the end of a 16-byte buffer on the stack. The two error messages also print the wrong values: one prints memory that was never filled in, the other prints the IP instead of the mask.

- We checked: the bug is still on `origin/staging`, and there is no open or closed PR or issue about it.
- The fix is ready as local commit `551e6d1` on branch `fix/cidr-parse-bounds` in `~/uk-src/elfloader/workdir/libs/lwip` (the temporary worktree was deleted, but the branch is safe). It has a DCO sign-off and has **not been pushed**.
- Bugs 6 and 7 have no upstream issue either. Bug 6 could become a feature PR to `unikraft/unikraft`, but it's a big job.

---

## Which Codex binary runs in the VM (checked 2026-12-14 19:41)

- **Now: the official, unmodified OpenAI binary.** `rootfs-codex-e04/codex` is the musl binary from the `@openai/codex` npm package (codex-cli 0.174.0, sha256 `3ad531ae…44c1f`). It boots, takes input and answers prompts on the fixed kernel.
- **Before: a custom build.** It was built from `~/browserLinux/codex-unikraftex` (branch `exp/uk-sqlite-combat`). That build had commit 8021112 (vendored OpenSSL, build-only) and an **uncommitted `state/src/sqlite.rs` change** that forced SQLite DELETE journal mode instead of WAL. It's kept as `rootfs-codex-e04/codex.custom-sqlite-patch`. That patch turned out not to be needed.
- All the fixes needed are in Unikraft (kernel), not in Codex.

### OPEN: the official binary can't create its databases on a fresh install (checked 19:47)
On a fresh `/root/.codex`, official Codex fails with "failed to migrate state DB ... cannot rollback - no transaction is active".
**Why:** SQLite's WAL mode maps the `state_5.sqlite-shm` file with `mmap(..., MAP_SHARED)` and write access. Unikraft refuses writable shared file mappings (`lib/vfscore/vma_file.c` returns -ENOTSUP → EOPNOTSUPP).
It only works today because the existing databases were created in DELETE mode by the custom build (`sqlite.rs` patch).
**Planned fix:** let `vma_file.c` allow writable `MAP_SHARED` file mappings (one process, so no sharing problem) and write the data back to the file on `munmap`. Not started.
