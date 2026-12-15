<div align="center">

<img src="assets/banner.svg" alt="Unicodex" width="100%"/>

<br/>

**The official, unmodified OpenAI Codex CLI, booted straight on a unikernel.**<br/>
No Linux kernel. No distro. No shell. No container. Just a ~1 MB kernel, one ELF, and an AI agent that writes code.

<br/>

[![Kernel](https://img.shields.io/badge/kernel-~1.0_MB-5eead4?style=for-the-badge&labelColor=0b1020)](#-the-numbers)
[![Codex](https://img.shields.io/badge/codex--cli-0.174.0_·_unmodified-818cf8?style=for-the-badge&labelColor=0b1020)](#-unmodified-means-unmodified)
[![Unikraft](https://img.shields.io/badge/unikraft-0.21_Ijiraq-f472b6?style=for-the-badge&labelColor=0b1020)](https://unikraft.org)
[![QEMU/KVM](https://img.shields.io/badge/runs_on-QEMU_%2F_KVM-fbbf24?style=for-the-badge&labelColor=0b1020)](#-quickstart)

[Quickstart](#-quickstart) ·
[How it works](#-how-it-works) ·
[The bugs we killed](#-the-bugs-we-killed) ·
[Status](#-status--honest-limits) ·
[Roadmap](#-roadmap)

</div>

<br/>

## ✦ What is this?

A coding agent is a big, modern program: Codex alone is a **292 MB** Rust binary with threads, async networking, TLS, SQLite, `epoll`, futexes and a full-screen raw-mode TUI. It normally sits on top of millions of lines of Linux kernel.

**Unicodex takes the Linux away.**

It boots Codex on [Unikraft](https://unikraft.org): a library operating system linked into a single-address-space image that does one thing, which is run this one app. The Codex binary comes straight from npm, byte for byte. Unikraft's `app-elfloader` loads it, and the kernel answers its Linux system calls by itself.

```text
 ┌───────────────────────────── a normal VM ─────────────────────────────┐      ┌──────────── Unicodex ────────────┐
 │  codex  │  bash  │  systemd  │  coreutils  │  glibc  │  udev  │  ...  │      │              codex               │
 │───────────────────────────────────────────────────────────────────────│      │──────────────────────────────────│
 │               Linux kernel (~30M lines, ~10-15 MB image)              │      │  Unikraft + elfloader  (~1 MB)   │
 └───────────────────────────────────────────────────────────────────────┘      └──────────────────────────────────┘
```

You type a prompt and Codex answers. It reads your files and writes code back into the workspace. **Inside the VM there is nothing but Codex.**

<br/>

## ⚡ The numbers

<div align="center">

| | |
|:--|:--|
| 🧠 **Kernel image** | **~1.0 MB** (`elfloader_qemu-x86_64`, 1,046,800 bytes) |
| 📦 **Root filesystem** | **one binary** + a CA bundle + `passwd` / `hosts` / `resolv.conf` |
| 🔒 **Codex binary** | official `@openai/codex@0.174.0` musl build, sha256 `3ad531ae35b6619a…` |
| 🚀 **Boot → TUI ready** | **~10 s** (most of it is mapping a 292 MB ELF over 9p) |
| 💬 **Prompt → answer** | **~5 s** |
| 🧵 **Busy-loop sleeps removed** | **~78,000 per 80 s** → 0 (see [bug #1](#1--the-sleep-that-never-slept)) |
| 😴 **Idle CPU** | **0 %** (was 100 %) |

</div>

<br/>

## 🚀 Quickstart

> **Needs:** x86-64 Linux · `qemu-system-x86_64` · KVM (it falls back to TCG, slowly) · `npm` · a Unikraft build toolchain (`gcc`, `make`, `flex`, `bison`, …)

```bash
git clone https://github.com/Aravcode2005/Unicodex && cd Unicodex

# 1. Build the ~1 MB kernel (pinned upstream Unikraft + our patches)
./scripts/build-kernel.sh
#    …or grab the prebuilt one:
#    mkdir -p build/kernel && gh release download v0.1.0 -R Aravcode2005/Unicodex -D build/kernel

# 2. Assemble the rootfs: pulls the OFFICIAL codex binary from npm, untouched
./scripts/make-rootfs.sh            # or: ./scripts/make-rootfs.sh 0.174.0

# 3. Sign in (once)
./scripts/unicodex login --device-auth

# 4. Boot it 🚀
./scripts/unicodex                                   # full interactive TUI
./scripts/unicodex exec "write a prime checker in python"   # one-shot, JSON events
```

<details>
<summary><b>What <code>scripts/unicodex</code> actually runs</b></summary>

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

Kernel log goes to `build/kernel-serial.log`; your terminal only ever sees Codex.

</details>

<br/>

## 🧬 How it works

```mermaid
flowchart LR
    subgraph HOST["🖥️ Host (Linux)"]
        TERM["Your terminal<br/>raw mode, keys, colours"]
        DIR["build/rootfs/<br/>codex · certs · /root/.codex"]
        NET["QEMU slirp<br/>NAT + DNS 10.0.2.3"]
    end

    subgraph VM["⚡ Unicodex VM: one address space, one app"]
        direction TB
        CODEX["🤖 codex (official musl static-PIE)"]
        subgraph UK["Unikraft 0.21 + app-elfloader (~1 MB)"]
            direction LR
            ELF["ELF loader<br/>+ Linux syscall shim"]
            TTY["ukfile-console<br/>termios · TCGETS2"]
            TIME["posix-time<br/>real clock_nanosleep"]
            VFS["vfscore + 9pfs"]
            LWIP["lwIP TCP/IP"]
            SCHED["cooperative<br/>scheduler · futex · epoll"]
        end
        CODEX -- "Linux syscalls" --> ELF
    end

    TERM <-- "virtio-console (hvc0)" --> TTY
    DIR <-- "virtio-9p" --> VFS
    NET <-- "virtio-net" --> LWIP
    LWIP -. "HTTPS / TLS" .-> API(("☁️ OpenAI API"))
```

1. **QEMU** boots the Unikraft image directly with `-kernel`. There's no bootloader, no initrd and no init.
2. **app-elfloader** maps the Codex ELF from the 9p rootfs into the single address space, sets up the stack and auxv, and jumps to its entry point.
3. Every `syscall` instruction Codex executes is caught by Unikraft's **syscall shim** and served by kernel libraries: `vfscore` for files, `lwIP` for sockets, `posix-*` for threads, futexes, `epoll` and time.
4. Your terminal is wired to a **virtio-console**. Codex puts it in raw mode and draws its TUI, the same as on a real TTY.

<br/>

## 🔒 Unmodified means unmodified

```console
$ ./scripts/make-rootfs.sh
==> fetching @openai/codex@0.174.0 (linux-x64 musl build)
==> rootfs ready: build/rootfs
    codex sha256: 3ad531ae35b6619a…  (unmodified, straight from npm)
```

Every fix lives on the **kernel** side. Codex is never patched, recompiled, preloaded or wrapped. If a Linux program misbehaved here, we treated it as a bug in the unikernel's Linux compatibility, and that's where we fixed it.

<br/>

## 🐛 The bugs we killed

Getting a real-world agent running here meant hunting down every place where Unikraft's Linux emulation was *almost* right. These were the ones that mattered:

### 1 · The sleep that never slept
> **Symptom:** you press Enter and the TUI freezes at `Working (0s)`. The timer doesn't move and one core sits at 100 %.

Codex's runtime threads do *"sleep a bit, check again"* with `clock_nanosleep(CLOCK_MONOTONIC, …)`. Unikraft only actually slept for relative `CLOCK_REALTIME`. For every other clock it **returned 0 at once**. Under a **cooperative** scheduler a thread that never blocks never yields, so the render thread and the network thread starved. We counted **~78,000 fake sleeps in 80 seconds**.

**Fix** ([`0003`](kernel/patches/unikraft/0003-posix-time-ukfile-console-real-clock_nanosleep-and-termios.patch)): `clock_nanosleep` now really sleeps for `REALTIME` / `MONOTONIC` / `BOOTTIME`, honours `TIMER_ABSTIME` deadlines, and returns `-EINVAL` for unknown clocks instead of a fake "success". **Answers in ~5 s, 0 % CPU when idle.**

### 2 · Enter wasn't Enter
> **Symptom:** you can type, but Enter never sends the prompt.

Codex switches the terminal to raw mode (`cfmakeraw`: no `ICRNL`, no `ECHO`, no `OPOST`). Unikraft's console stubbed `TCSETS` and kept translating `\r` → `\n` anyway, and Codex reads `\n` as **Ctrl-J**, which means "new line", not "send".

**Fix** ([`0002`](kernel/patches/unikraft/0002-lib-ukfile-console-Add-Linux-TCGETS2-ioctl-support.patch) + [`0003`](kernel/patches/unikraft/0003-posix-time-ukfile-console-real-clock_nanosleep-and-termios.patch)): the console keeps **real termios state**. `TCSETS`/`TCSETS2` store it, `TCGETS`/`TCGETS2` return it, and `ICRNL`, `ECHO` and `OPOST|ONLCR` apply only when they're set.

### 3 · An off-by-one in the kernel's IP parser
While wiring up networking we found that the parser for `netdev.ip=<ip>/<bits>` used `>` where it needed `>=`. That's a **1-byte stack overflow** on an over-long address, and two error paths print uninitialised memory.

**Fix** ([`lib-lwip/0001`](kernel/patches/lib-lwip/0001-init-Fix-out-of-bounds-write-when-parsing-netdev.ip-.patch)).

### 4 · Building with GCC 15 / C23
Modern GCC defaults to C23, where `void f()` means `void f(void)`, and that broke Unikraft's vmem deny handlers.

**Fix** ([`0001`](kernel/patches/unikraft/0001-lib-ukvmem-Add-typed-deny-handlers-for-C23-compatibi.patch)): typed handlers.

### 5 · …and the plumbing
The VM had no NIC. The kernel option that reads its IP from the command line was off. `resolv.conf` had a 3-octet typo (`10.2.3`). There were no CA certificates. Codex's app-server daemon can't fork on a single-process kernel, so we run it with `--no-daemon`. Each of these is small, and each one completely blocked the next step.

📖 **The full write-up, in plain words:** [`docs/BUGS.md`](docs/BUGS.md) · experiment logs: [`docs/experiments/`](docs/experiments)

<br/>

## 📊 Status · honest limits

| | |
|:--|:--|
| ✅ Boots the official Codex binary on Unikraft under QEMU/KVM | |
| ✅ Interactive TUI: typing, Enter, raw mode, colours | |
| ✅ DNS → TCP → TLS → OpenAI API, streaming answers | |
| ✅ `codex exec`: reads files and writes code into a workspace | |
| 🟡 **Fresh `~/.codex`** | SQLite **WAL** needs a *writable `MAP_SHARED`* mapping of the `-shm` file, and Unikraft's `vfscore` returns `ENOTSUP`. Today this works with state DBs in `DELETE` journal mode. A kernel fix in `vma_file.c` is next. |
| 🟡 **Sign-in** | device-code login for now. A real browser OAuth flow is on the roadmap. |
| 🟡 **Window size** | `TIOCGWINSZ` always answers 80×24 |
| ⛔ **Codex sandbox** | needs Linux namespaces, which a unikernel doesn't have. The VM *is* the sandbox. |
| ⛔ `inotify` | not implemented in Unikraft yet |
| ℹ️ VM stays up after Codex exits | press <kbd>Ctrl</kbd>+<kbd>A</kbd> <kbd>X</kbd> or kill QEMU |
| ℹ️ One VM per rootfs | concurrent VMs would fight over the same `/root/.codex` |

<br/>

## 🗺️ Roadmap

- [x] Codex boots and answers on a unikernel
- [x] Real `clock_nanosleep`, stateful termios, TCGETS2
- [x] Networking: NIC, kernel-cmdline IP, DNS, TLS
- [x] Swap the custom build for the **official, unmodified** binary
- [ ] Writable `MAP_SHARED` file mappings, so SQLite WAL works on a fresh home
- [ ] Real terminal size (boot param / virtio-console resize)
- [ ] Browser OAuth sign-in, no device code
- [ ] **Run the whole thing in a browser tab** 🌐
- [ ] Claude Code on the same kernel

<br/>

## 🗂️ Repository layout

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
└── docs/                   📖 BUGS.md + experiment reports
```

<details>
<summary><b>Pinned upstream revisions</b></summary>

| Component | Repo | Revision |
|---|---|---|
| app-elfloader | `unikraft/app-elfloader` | `0cd7a2b` |
| Unikraft core | `unikraft/unikraft` | `6b43e325` (0.21 Ijiraq) |
| lib-libelf | `unikraft/lib-libelf` | `c03d4ce` |
| lib-lwip | `unikraft/lib-lwip` | `f2fb6e0` |
| Codex | `@openai/codex` (npm) | `0.174.0` |

</details>

<br/>

## 🙏 Standing on shoulders

[Unikraft](https://github.com/unikraft/unikraft) and its [app-elfloader](https://github.com/unikraft/app-elfloader) did the heavy lifting of Linux binary compatibility. [OpenAI Codex](https://github.com/openai/codex) is the guest. Upstream PR [unikraft#1973](https://github.com/unikraft/unikraft/pull/1973) independently targets the same `clock_nanosleep` stub, and Codex is a great real-world test case for it.

Unicodex is [BSD-3-Clause](LICENSE), like Unikraft. It is an independent project and is not affiliated with OpenAI or the Unikraft project.

<div align="center">
<br/>

**Built by [Arav](https://github.com/Aravcode2005)** · if this blew your mind a little, leave a ⭐

<sub>one app · one kernel · zero Linux</sub>

</div>
