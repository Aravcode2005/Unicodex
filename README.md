<div align="center">

<img src="assets/banner.svg" alt="Unicodex" width="100%"/>

<h3>The official, unmodified OpenAI Codex CLI, booted straight on a unikernel.<br/>And now Claude Code too, inside a browser tab.</h3>

<p>No Linux kernel. No distro. No shell. No container.<br/>
Just a <b>~1 MB kernel</b>, <b>one ELF</b>, and an AI agent that writes code.</p>

[![Kernel](https://img.shields.io/badge/kernel-~1.0_MB-4285F4?style=for-the-badge&labelColor=f1f3f4)](#-the-numbers)
[![Codex](https://img.shields.io/badge/codex--cli-0.174.0_·_unmodified-EA4335?style=for-the-badge&labelColor=f1f3f4)](#-unmodified-means-unmodified)
[![Unikraft](https://img.shields.io/badge/unikraft-0.21_Ijiraq-FBBC05?style=for-the-badge&labelColor=f1f3f4)](https://unikraft.org)
[![QEMU/KVM](https://img.shields.io/badge/runs_on-QEMU_%2F_KVM-34A853?style=for-the-badge&labelColor=f1f3f4)](#-quickstart)
[![License](https://img.shields.io/badge/license-BSD--3-4285F4?style=for-the-badge&labelColor=f1f3f4)](LICENSE)

<b>
<a href="#-quickstart">Quickstart</a> &nbsp;·&nbsp;
<a href="#-how-it-works">How it works</a> &nbsp;·&nbsp;
<a href="#-the-bugs-we-killed">Bugs we killed</a> &nbsp;·&nbsp;
<a href="#-status--honest-limits">Status</a> &nbsp;·&nbsp;
<a href="#-roadmap">Roadmap</a>
</b>

<br/><br/>

<img src="assets/demo.svg" alt="Animated: Unicodex boots, Codex starts and answers a prompt" width="88%"/>

</div>

> [!TIP]
> ### 🏝️ Now in a browser tab: [**Lilliput**](lilliput/)
> The same kernel boots the official, unmodified **Claude Code** *and* **Codex** inside **QEMU compiled to WebAssembly**, in a normal Chrome tab, from static files only. There is no server-side VM.
> - **5 / 5** in-tab checks print the right output (`claude -p hi` reaches its own `Not logged in`).
> - The agents' settings and your files **survive a refresh** (IndexedDB).
> - **10 / 10** checks pass on KVM, and everything rebuilds from public sources with one `make`.
>
> **Official Claude Code sign-in works in the tab** when Lilliput runs as a Chrome Isolated Web App: Claude Code's own TLS and OAuth flow, with no API key, pasted code, tunnel or backend. **[→ oauth-app](lilliput/oauth-app/)** From a plain website it can't, and Codex can't in either form; the reasons are measured and explained in **[the limitations](lilliput/docs/LIMITATIONS.md)**. **[→ screenshots and how-to](lilliput/)**

<p align="center">
  <a href="lilliput/"><img src="lilliput/assets/screenshots/picker.png" alt="Lilliput: pick Claude Code or Codex, boot it in the tab" width="80%"/></a>
</p>
<table>
<tr>
<td width="50%" align="center"><img src="lilliput/assets/screenshots/claude-version.png" alt="Claude Code 2.1.346 in the browser tab"/><br/><sub><b>Claude Code</b> in the tab</sub></td>
<td width="50%" align="center"><img src="lilliput/assets/screenshots/codex-version.png" alt="Codex 0.174.0 in the browser tab"/><br/><sub><b>Codex</b> in the tab</sub></td>
</tr>
</table>

<img src="assets/divider.svg" width="100%" alt=""/>

## 🔵 What is this?

> [!NOTE]
> A coding agent is a **big, modern program**. Codex alone is a **292 MB** Rust binary with threads, async networking, TLS, SQLite, `epoll`, futexes and a full-screen raw-mode TUI. It normally runs on top of millions of lines of Linux kernel.

**Unicodex takes the Linux away.**

It boots Codex on [**Unikraft**](https://unikraft.org): a library operating system linked into a single-address-space image that does one thing, which is run this one app. The Codex binary comes straight from npm, byte for byte. Unikraft's `app-elfloader` loads it, and the kernel answers its Linux system calls by itself.

<p align="center"><img src="assets/stack.svg" alt="A normal Linux VM stack next to the two-layer Unicodex stack" width="100%"/></p>

You type a prompt and Codex answers. It reads your files and writes code back into the workspace.
**Inside the VM there is nothing but Codex.**

<img src="assets/divider.svg" width="100%" alt=""/>

## 🔴 The numbers

<p align="center"><img src="assets/stats.svg" alt="1.0 MB kernel · 1 binary userspace · ~5 s prompt to answer · 0 % idle CPU" width="100%"/></p>

<div align="center">

| | |
|:--|:--|
| 🧠 &nbsp;**Kernel image** | `elfloader_qemu-x86_64`: **1,046,800 bytes** |
| 📦 &nbsp;**Root filesystem** | **one binary** + a CA bundle + `passwd` · `hosts` · `resolv.conf` |
| 🔒 &nbsp;**Codex binary** | official `@openai/codex@0.174.0` musl build · sha256 `3ad531ae35b6619a…` |
| 🚀 &nbsp;**Boot → TUI ready** | **~10 s** (mostly mapping a 292 MB ELF over 9p) |
| 💬 &nbsp;**Prompt → answer** | **~5 s** |
| 🧵 &nbsp;**Busy-loop "sleeps" removed** | **~78,000 per 80 s → 0** &nbsp;([bug #1](#-1--the-sleep-that-never-slept)) |

</div>

<img src="assets/divider.svg" width="100%" alt=""/>

## 🟡 Quickstart

> [!TIP]
> **You need:** x86-64 Linux · `qemu-system-x86_64` · KVM (it falls back to TCG, slowly) · `npm` · a Unikraft toolchain (`gcc`, `make`, `flex`, `bison`)

```bash
git clone https://github.com/Aravcode2005/Unicodex && cd Unicodex
```

<table>
<tr>
<td width="50%" valign="top">

**① Kernel**: build it (pinned upstream + our patches)

```bash
./scripts/build-kernel.sh
```

…or grab the prebuilt one

```bash
mkdir -p build/kernel
gh release download v0.1.0 \
  -R Aravcode2005/Unicodex -D build/kernel
```

</td>
<td width="50%" valign="top">

**② Rootfs**: the *official* Codex binary from npm, untouched

```bash
./scripts/make-rootfs.sh
```

**③ Sign in** (once)

```bash
./scripts/unicodex login --device-auth
```

</td>
</tr>
<tr>
<td colspan="2">

**④ Boot it** 🚀

```bash
./scripts/unicodex                                         # full interactive TUI
./scripts/unicodex exec "write a prime checker in python"  # one-shot, JSON events
```

</td>
</tr>
</table>

<details>
<summary>🔍 <b>What <code>scripts/unicodex</code> actually runs</b></summary>
<br/>

```bash
qemu-system-x86_64 -m 2G -enable-kvm -cpu host -nodefaults -display none \
  -chardev stdio,id=appconsole,signal=off \
  -device virtio-serial-pci -device virtconsole,chardev=appconsole \   # your terminal ⇄ hvc0
  -netdev user,id=net0 -device virtio-net-pci,netdev=net0 \             # slirp NAT to the internet
  -fsdev local,security_model=none,id=fs0,path=build/rootfs \
  -device virtio-9p-pci,fsdev=fs0,mount_tag=fs1 \                       # rootfs over 9p
  -kernel build/kernel/elfloader_qemu-x86_64 \
  -append "netdev.ip=10.0.2.15/24:10.0.2.2:10.0.2.3 posix_tty.console=hvc0 -- /codex --no-daemon"
```

Kernel logs go to `build/kernel-serial.log`. Your terminal only ever shows Codex.

</details>

<img src="assets/divider.svg" width="100%" alt=""/>

## 🟢 How it works

<p align="center"><img src="assets/architecture.svg" alt="Architecture: host terminal, rootfs and network wired over virtio into the Unicodex VM; Unikraft libraries serve Codex's Linux syscalls" width="100%"/></p>

<table>
<tr>
<td align="center" width="25%"><h3>🔵</h3><b>Boot</b><br/><sub>QEMU loads the Unikraft image with <code>-kernel</code>. There's no bootloader, no initrd and no init.</sub></td>
<td align="center" width="25%"><h3>🔴</h3><b>Load</b><br/><sub><code>app-elfloader</code> maps the Codex ELF from the 9p rootfs, builds the stack and auxv, and jumps to its entry point.</sub></td>
<td align="center" width="25%"><h3>🟡</h3><b>Serve</b><br/><sub>Every <code>syscall</code> is caught by the shim and served by kernel libraries: <code>vfscore</code>, <code>lwIP</code>, <code>posix-*</code>.</sub></td>
<td align="center" width="25%"><h3>🟢</h3><b>Draw</b><br/><sub>Your terminal is a virtio-console. Codex switches it to raw mode and paints its TUI, like on a real TTY.</sub></td>
</tr>
</table>

<img src="assets/divider.svg" width="100%" alt=""/>

## 🔵 Unmodified means unmodified

```console
$ ./scripts/make-rootfs.sh
==> fetching @openai/codex@0.174.0 (linux-x64 musl build)
==> rootfs ready: build/rootfs
    codex sha256: 3ad531ae35b6619a…  (unmodified, straight from npm)
```

> [!IMPORTANT]
> Every fix lives on the **kernel** side. Codex is never patched, recompiled, preloaded or wrapped.
> If a Linux program misbehaved here, we treated it as a bug in the unikernel's Linux compatibility, and that's where we fixed it.

<img src="assets/divider.svg" width="100%" alt=""/>

## 🔴 The bugs we killed

Getting a real-world agent running here meant hunting down every place where Unikraft's Linux emulation was *almost* right.

<table>
<tr>
<td width="50%" valign="top">

### 🔵 1 · The sleep that never slept
<sub>`lib/posix-time` · [patch 0003](kernel/patches/unikraft/0003-posix-time-ukfile-console-real-clock_nanosleep-and-termios.patch)</sub>

😵 **Symptom:** you press Enter and the TUI freezes at `Working (0s)`. One core sits at 100 %.

🔎 **Cause:** `clock_nanosleep(CLOCK_MONOTONIC)` **returned 0 without sleeping**. Under a *cooperative* scheduler a thread that never blocks never yields, so the render and network threads starved. That was **~78,000 fake sleeps in 80 s**.

✅ **Fix:** really sleep on `REALTIME`/`MONOTONIC`/`BOOTTIME`, honour `TIMER_ABSTIME`, and return `-EINVAL` for unknown clocks. **Answers in ~5 s, 0 % CPU when idle.**

</td>
<td width="50%" valign="top">

### 🔴 2 · Enter wasn't Enter
<sub>`lib/ukfile-console` · [0002](kernel/patches/unikraft/0002-lib-ukfile-console-Add-Linux-TCGETS2-ioctl-support.patch) + [0003](kernel/patches/unikraft/0003-posix-time-ukfile-console-real-clock_nanosleep-and-termios.patch)</sub>

😵 **Symptom:** typing works, but Enter never sends the prompt.

🔎 **Cause:** Codex goes raw (`cfmakeraw`), but `TCSETS` was a stub, so the console kept turning `\r` into `\n`. Codex reads `\n` as **Ctrl-J**, which means "new line", not "send".

✅ **Fix:** the console keeps **real termios state**. `TCSETS`/`TCSETS2` store it, `TCGETS`/`TCGETS2` return it, and `ICRNL`, `ECHO` and `OPOST|ONLCR` apply only when they're set.

</td>
</tr>
<tr>
<td width="50%" valign="top">

### 🟡 3 · A 1-byte stack overflow
<sub>`lib-lwip` · [patch 0001](kernel/patches/lib-lwip/0001-init-Fix-out-of-bounds-write-when-parsing-netdev.ip-.patch)</sub>

🔎 The `netdev.ip=<ip>/<bits>` parser used `>` instead of `>=`, so an over-long address writes one byte past a 16-byte stack buffer. Two error paths also print uninitialised memory.

✅ Bounds fixed, and the right values get printed.

</td>
<td width="50%" valign="top">

### 🟢 4 · GCC 15 meets C23
<sub>`lib/ukvmem` · [patch 0001](kernel/patches/unikraft/0001-lib-ukvmem-Add-typed-deny-handlers-for-C23-compatibi.patch)</sub>

🔎 In C23, `void f()` means `void f(void)`, and that broke Unikraft's vmem deny handlers on modern compilers.

✅ Typed handlers. The kernel builds on current toolchains.

</td>
</tr>
</table>

<details>
<summary>🔧 <b>…and the plumbing that blocked every next step</b></summary>
<br/>

| Problem | Fix |
|---|---|
| The VM had no network card | `virtio-net` + slirp in the launcher |
| The kernel couldn't read its IP from the command line | enabled `CONFIG_LIBUKNETDEV_EINFO_LIBPARAM` |
| `resolv.conf` said `10.2.3` (three octets) | `nameserver 10.0.2.3` |
| No CA certificates, so TLS would fail | the host CA bundle goes into the rootfs |
| Codex's app-server daemon can't fork on a single-process kernel | `--no-daemon` by default |

</details>

📖 &nbsp;Full write-up, in plain words: **[`docs/BUGS.md`](docs/BUGS.md)** · experiment reports: **[`docs/experiments/`](docs/experiments)**

<img src="assets/divider.svg" width="100%" alt=""/>

## 🟡 Status · honest limits

| | Area | State |
|:-:|:--|:--|
| ✅ | **Boot** | official Codex binary on Unikraft under QEMU/KVM |
| ✅ | **TUI** | typing, Enter, raw mode, colours |
| ✅ | **Network** | DNS → TCP → TLS → OpenAI API, streaming answers |
| ✅ | **Agent work** | `codex exec` reads files and writes code into a workspace |
| 🟡 | **Fresh `~/.codex`** | SQLite **WAL** needs a *writable `MAP_SHARED`* mapping of the `-shm` file, and Unikraft's `vfscore` returns `ENOTSUP`. Today this works with state DBs in `DELETE` journal mode. A kernel fix in `vma_file.c` is next. |
| 🟡 | **Sign-in** | device-code login for now. A real browser OAuth flow is on the roadmap. |
| 🟡 | **Window size** | `TIOCGWINSZ` always answers 80×24 |
| ⛔ | **Codex sandbox** | needs Linux namespaces, which a unikernel doesn't have. The VM *is* the sandbox. |
| ⛔ | **`inotify`** | not implemented in Unikraft yet |

> [!NOTE]
> The VM stays up after Codex exits. Press <kbd>Ctrl</kbd>+<kbd>A</kbd> then <kbd>X</kbd>, or kill QEMU. Run one VM per rootfs, because concurrent VMs would fight over the same `/root/.codex`.

<img src="assets/divider.svg" width="100%" alt=""/>

## 🟢 Roadmap

- [x] Codex boots and answers on a unikernel
- [x] Real `clock_nanosleep`, stateful termios, `TCGETS2`
- [x] Networking: NIC, kernel-cmdline IP, DNS, TLS
- [x] Swap the custom build for the **official, unmodified** binary
- [ ] Writable `MAP_SHARED` file mappings, so SQLite WAL works on a fresh home
- [x] Multiprocess kernel: Codex spawns tools, signals process groups and completes a **full agent turn** with a clean shutdown (fixes below, sent upstream)
- [x] Real terminal size (`TIOCSWINSZ`), Ctrl-C and foreground process groups
- [x] Browser OAuth sign-in for Claude Code, no device code: in the tab, as an Isolated Web App · [oauth-app](lilliput/oauth-app/)
- [ ] Browser OAuth sign-in for Codex: blocked in Chrome by its fixed redirect port 1455
- [x] **Boot both agents in a browser tab** 🌐 (17 Dec 2026): QEMU-wasm + POPCNT fix, 5 / 5 checks in real Chrome, saved across refreshes, agent picker page · [Lilliput](lilliput/#-milestone-both-agents-in-a-browser-tab)
- [x] Interactive shell in the tab, and Claude Code's network path to its API (as an Isolated Web App)
- [ ] Claude Code's full-screen TUI in the tab (works on KVM)
- [ ] Claude Code on the same kernel: `--version`, `--help`, `mcp list`, `doctor`, `auth status` and `-p` (up to its real `Not logged in` check) all give the right output after 11 fixes (sent upstream below); some runs still crash at shutdown on a leaked 9P fid; sign-in and agent turns next

<img src="assets/divider.svg" width="100%" alt=""/>

## 🔵 Repository layout

```text
unicodex/
├── scripts/
│   ├── unicodex            ⚡ boot Codex (TUI, exec, login)
│   ├── build-kernel.sh     🔧 clone pinned Unikraft + app-elfloader, apply patches, build
│   └── make-rootfs.sh      📦 official codex from npm + certs + /etc
├── kernel/
│   ├── patches/unikraft/   🩹 clock_nanosleep, termios, TCGETS2, C23
│   ├── patches/lib-lwip/   🩹 netdev.ip CIDR overflow
│   └── config/             ⚙️  unicodex.config (virtio-console, 9p root, lwIP, no strace)
├── rootfs-skel/            📁 /etc + Codex config baked into the rootfs
├── tests/probes/           🔬 tiny C programs used to bisect termios / poll / threads
├── lilliput/               🌐 Claude Code + Codex, reproducible build, browser site
├── assets/                 🎨 the pretty pictures
└── docs/                   📖 BUGS.md + experiment reports
```

<details>
<summary>📌 <b>Pinned upstream revisions</b></summary>
<br/>

| Component | Repo | Revision |
|---|---|---|
| app-elfloader | `unikraft/app-elfloader` | `0cd7a2b` |
| Unikraft core | `unikraft/unikraft` | `6b43e325` (0.21 Ijiraq) |
| lib-libelf | `unikraft/lib-libelf` | `c03d4ce` |
| lib-lwip | `unikraft/lib-lwip` | `f2fb6e0` |
| Codex | `@openai/codex` (npm) | `0.174.0` |

</details>

<img src="assets/divider.svg" width="100%" alt=""/>

## 🔵 Upstream contributions

Every fix that turned out to be a genuine Unikraft bug goes back upstream as its own small, tested pull request. Before opening any, each one was checked against upstream code, open issues and open PRs; fixes that someone else had already proposed stay local.

| | Link | What it fixes | Status |
|:-:|:--|:--|:--|
| 🧵 | [unikraft#2031](https://github.com/unikraft/unikraft/pull/2031) | `uksched`: a thread exiting itself ran its cleanup after leaving the scheduler, so a cleanup that had to wait (closing a 9P file) tripped `t->sched` | in review |
| 📂 | [unikraft#2032](https://github.com/unikraft/unikraft/pull/2032) | `9pfs`: one fid leaked on every file create (SQLite journals leaked dozens per run) | in review |
| 🔌 | [unikraft#2033](https://github.com/unikraft/unikraft/pull/2033) | `vfscore`: release file mappings and the cwd before unmount; fixes [#1990](https://github.com/unikraft/unikraft/issues/1990), the shutdown crash after every ELF run | in review |
| 🔎 | [app-elfloader#108](https://github.com/unikraft/app-elfloader/pull/108) | `execve` of a missing binary returned `EINVAL` instead of `ENOENT`, breaking PATH searches | in review |
| 🛠️ | [unikraft#2014](https://github.com/unikraft/unikraft/pull/2014) | GCC 15 / C23 build: typed VMA deny handlers | in review |
| ⌨️ | [unikraft#2024](https://github.com/unikraft/unikraft/pull/2024) | Linux `TCGETS2` ioctl for the console | changes requested |
| 📍 | [unikraft#2034](https://github.com/unikraft/unikraft/pull/2034) | configurable KVM x86 kernel image base, so fixed-address (non-PIE) binaries like Claude Code fit below it | in review |
| 🖨️ | [unikraft#2035](https://github.com/unikraft/unikraft/pull/2035) | `virtio-console`: writes no longer fail when the TX ring is full (part b of [#1999](https://github.com/unikraft/unikraft/issues/1999)) | in review |
| 📚 | [unikraft#2036](https://github.com/unikraft/unikraft/pull/2036) | option for an 8 MiB `execve` stack for applications only | in review |
| 🔁 | [unikraft#2037](https://github.com/unikraft/unikraft/pull/2037) | `epoll_pwait` with a signal mask returned `ENOSYS`, making Bun's event loop spin | in review |
| ⏰ | [unikraft#2039](https://github.com/unikraft/unikraft/pull/2039) | signals wake threads blocked in `futex`/`sigsuspend`/`pause`; this deadlocked the JavaScriptCore GC and froze every Claude Code command | in review |
| 🌐 | [unikraft#2040](https://github.com/unikraft/unikraft/pull/2040) | `sendmmsg`/`recvmmsg`, which glibc's DNS resolver needs | in review |
| 📥 | [unikraft#2041](https://github.com/unikraft/unikraft/pull/2041) | `preadv2`/`pwritev2` with offset −1 and `RWF_NOWAIT` (Bun's stdin reads) | in review |
| 🔗 | [unikraft#2042](https://github.com/unikraft/unikraft/pull/2042) | `readlink` of `/proc/self/fd/N` and `/proc/self/exe` without a procfs (addresses issue #2022) | in review |
| 🧩 | [app-elfloader#109](https://github.com/unikraft/app-elfloader/pull/109) | load fixed-address `ET_EXEC` binaries, with a kernel-overlap check | in review |
| 🐞 | [unikraft#2022](https://github.com/unikraft/unikraft/issues/2022) | issue: `/proc/self/exe` is missing for ELF-loader binaries (fix proposed in #2042) | open |
| 🐞 | [openai/codex#67859](https://github.com/openai/codex/issues/67859) | issue: vendor OpenSSL for musl in `codex-http-client` | open |

Fixed locally, already covered upstream: `execve` stack allocation from threads and process groups ([#1976](https://github.com/unikraft/unikraft/pull/1976)), empty `argv` strings and `AT_EXECFN` ([app-elfloader#106](https://github.com/unikraft/app-elfloader/pull/106)), `clock_nanosleep` ([#1973](https://github.com/unikraft/unikraft/pull/1973)), console `TCSETS` state ([#1978](https://github.com/unikraft/unikraft/pull/1978)).

<img src="assets/divider.svg" width="100%" alt=""/>

## 🔴 Standing on shoulders

[**Unikraft**](https://github.com/unikraft/unikraft) and its [**app-elfloader**](https://github.com/unikraft/app-elfloader) did the heavy lifting of Linux binary compatibility. [**OpenAI Codex**](https://github.com/openai/codex) is the guest. Upstream PR [unikraft#1973](https://github.com/unikraft/unikraft/pull/1973) independently targets the same `clock_nanosleep` stub, and Codex is a great real-world test case for it.

<sub>Unicodex is [BSD-3-Clause](LICENSE), like Unikraft. It is an independent project and is not affiliated with OpenAI or the Unikraft project.</sub>

<div align="center">
<br/>

<img src="assets/divider.svg" width="60%" alt=""/>

### Built by [Arav](https://github.com/Aravcode2005) &nbsp;🔵🔴🟡🟢

**If this blew your mind a little, leave a ⭐**

<sub><code>one app · one kernel · zero Linux</code></sub>

</div>
