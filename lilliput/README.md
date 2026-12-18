<div align="center">

<img src="assets/banner.svg" alt="Lilliput" width="100%"/>

<h3>The official Claude Code and OpenAI Codex CLIs, on a 1 MB unikernel, running inside a browser tab.</h3>

<p>Gulliver washed up on Lilliput and six-inch people tied him down.<br/>
Here a <b>1.1 MB kernel</b> carries <b>two agents that weigh 600 MB together</b>.</p>

[![Kernel](https://img.shields.io/badge/kernel-1.1_MB-FBBC05?style=for-the-badge&labelColor=f1f3f4)](#-the-numbers)
[![Claude Code](https://img.shields.io/badge/claude--code-2.1.346_·_unmodified-4285F4?style=for-the-badge&labelColor=f1f3f4)](#-what-goes-in)
[![Codex](https://img.shields.io/badge/codex--cli-0.174.0_·_unmodified-EA4335?style=for-the-badge&labelColor=f1f3f4)](#-what-goes-in)
[![Tests](https://img.shields.io/badge/end--to--end-10%2F10_passing-34A853?style=for-the-badge&labelColor=f1f3f4)](#-proof-make-test)
[![In a tab](https://img.shields.io/badge/real_Chrome_tab-5%2F5_correct-34A853?style=for-the-badge&labelColor=f1f3f4)](#-proof-in-a-real-chrome-tab)
[![Persistence](https://img.shields.io/badge/survives_refresh-IndexedDB-4285F4?style=for-the-badge&labelColor=f1f3f4)](#-final-state-18-dec-2026)
[![Sign-in](https://img.shields.io/badge/official_OAuth-Claude_Code,_in_the_tab-34A853?style=for-the-badge&labelColor=f1f3f4)](oauth-app/)

<b>
<a href="#-milestone-both-agents-in-a-browser-tab">Screenshots</a> &nbsp;·&nbsp;
<a href="#-thirty-second-version">Quickstart</a> &nbsp;·&nbsp;
<a href="#-how-it-fits-together">How it works</a> &nbsp;·&nbsp;
<a href="#-what-goes-in">Inputs</a> &nbsp;·&nbsp;
<a href="#-proof-make-test">Tests</a> &nbsp;·&nbsp;
<a href="#-the-bug-that-only-lived-in-the-browser">The POPCNT bug</a> &nbsp;·&nbsp;
<a href="#-status--honest-limits">Status</a>
</b>

</div>

<img src="../assets/divider.svg" width="100%" alt=""/>

## 🏁 Final state (18 Dec 2026)

> [!IMPORTANT]
> **What works:** the official, unmodified Claude Code and Codex boot on a 1.1 MB Unikraft kernel inside QEMU-WebAssembly in a normal Chrome tab. They answer commands and reach their own sign-in checks. Their `/root` and your `/work` **survive a browser refresh** (IndexedDB). Nothing runs on a server.
>
> **Official sign-in:** Claude Code's own browser OAuth flow completes inside the tab when Lilliput is installed as a Chrome **Isolated Web App**. Its TLS stays end to end, and there is no API key, device code, pasted code, tunnel or backend. → **[oauth-app](oauth-app/)**
>
> **What cannot work, and why:** the same sign-in from an *ordinary website* (no raw TCP, and the providers' endpoints refuse browser origins), and Codex sign-in in either form (its redirect is fixed to port 1455; Chrome allows apps only ports from 32768).
>
> 📄 **[Limitations](docs/LIMITATIONS.md)** · **[Networking & OAuth feasibility study](docs/NET-AUTH-FEASIBILITY.md)** · **[Checked against the brief](docs/REQUIREMENTS-CHECK.md)** · **[Isolated Web App test](research/iwa-spike/)**

<p align="center">
  <img src="assets/screenshots/claude-p-hi.png" alt="claude -p hi in the browser tab: Not logged in · Please run /login" width="92%"/>
  <br/><sub><code>claude -p hi</code> in the tab now gets as far as it can without a sign-in: <code>Not logged in · Please run /login</code>.</sub>
</p>

<table>
<tr>
<td width="50%" align="center"><img src="assets/screenshots/oauth-signin.png" alt="claude auth login in the tab, with an Open sign-in page button"/><br/><sub><b>Official sign-in.</b> The button appears once the callback port is bound.</sub></td>
<td width="50%" align="center"><img src="assets/screenshots/shell-typing.png" alt="An interactive bash session typed into the tab"/><br/><sub><b>Interactive shell.</b> Echo, editing, history and Ctrl-C, typed into the tab.</sub></td>
</tr>
</table>

**Fixed on the last day** (all in our own code, none in the CLIs):

1. **EPERM on every `mkdir`/`fchmod` in the tab.** QEMU's 9P server sets modes with `chmod("/proc/self/fd/N")`. Emscripten's `/proc/self/fd/N` is a stub with no `setattr`, so `FS.chmod` threw errno 63 (EPERM). The loader now resolves the fd to its file, as Linux does.
2. **"Temp directory owned by uid 0, expected 1000".** The browser's in-memory filesystem has no owners and says uid 0. The loader reports the guest user as owner of its own rootfs, as the native host does. Claude Code's check still runs.
3. **Emulator crash on any guest `symlink()`.** Emscripten's generated `___syscall_symlinkat` skipped the pointer-to-string conversion. Fixed post-build by [`reproduce/web/fix-out-js.py`](reproduce/web/fix-out-js.py).
4. **Typing in the tab.** Two bugs. The first key froze QEMU, because `xterm-pty` blocked on a non-blocking terminal (fixed by the same script). Then typed text stayed invisible until Enter, because the kernel's console kept claiming more input was waiting ([patch 0030](reproduce/patches/unikraft)). Now a key shows up in **5 ms** (median, measured in the tab; worst of 26 keys 11 ms).
5. **Claude Code's Bash and Write tools.** Eight kernel fixes: the parent's TLS for `vfork` children, a race in `mmap`, socket flags, `/proc/self/fd/N/<path>`, window size and Ctrl-C ([patches 0022–0029](reproduce/patches/unikraft)).
6. **Persistence.** [`reproduce/web/persist.js`](reproduce/web/persist.js) restores `/root` and `/work` from IndexedDB before boot and saves changes every 5 s, when the tab is hidden, and at exit. "Forget saved data" (or `?reset=1`) wipes it.

## 🎉 Milestone: TCP from inside the browser tab

> [!NOTE]
> **17 Dec 2026, afternoon.** The unikernel opened a **TCP connection from inside the tab**. With `?net=browser` the guest gets a virtio-net card and the IP `192.168.127.10`. A small probe ([`tools/netprobe`](tools/netprobe/)) calls `socket()` and `connect()`, and the handshake finishes on the in-browser network stack (c2w-net-proxy in a worker, behind Mock Service Worker). There's still no server, relay or tunnel. Write-up: [`docs/MILESTONE-2026-12-17-tcp.md`](docs/MILESTONE-2026-12-17-tcp.md).

<table>
<tr>
<td width="50%" align="center"><img src="assets/screenshots/tcp-gateway.png" alt="netprobe 192.168.127.1 80: TCP connection established inside the browser tab"/><br/><sub><code>netprobe 192.168.127.1 80</code> → <code>[PASS] TCP connection established!</code></sub></td>
<td width="50%" align="center"><img src="assets/screenshots/tcp-1111-443.png" alt="netprobe 1.1.1.1 443: TCP connection established inside the browser tab"/><br/><sub><code>netprobe 1.1.1.1 443</code> → handshake with the in-tab stack</sub></td>
</tr>
</table>

How every piece fits together, from the static files to the guest's syscalls and packets: [**System design (LLD)**](docs/SYSTEM-DESIGN.md).

## 🎉 Milestone: both agents in a browser tab

> [!NOTE]
> **17 Dec 2026.** The official, unmodified **Claude Code 2.1.346** and **Codex 0.174.0** boot on the Unikraft kernel inside **QEMU compiled to WebAssembly**, inside a normal **Chrome tab**. Nothing runs on a server: the page is static files, and the whole VM lives in the tab.

<p align="center">
  <img src="assets/screenshots/picker.png" alt="The Lilliput page: pick Claude Code or Codex and a command" width="92%"/>
  <br/><sub><b>Open the page, pick an agent.</b> Each button boots a fresh VM in the tab with that command.</sub>
</p>

<table>
<tr>
<td width="50%" align="center"><img src="assets/screenshots/claude-version.png" alt="Claude Code prints 2.1.346 (Claude Code) inside the browser tab"/><br/><sub><b>Claude Code</b> · <code>claude --version</code> → <code>2.1.346 (Claude Code)</code></sub></td>
<td width="50%" align="center"><img src="assets/screenshots/codex-version.png" alt="Codex prints codex-cli 0.174.0 inside the browser tab"/><br/><sub><b>Codex</b> · <code>codex --version</code> → <code>codex-cli 0.174.0</code></sub></td>
</tr>
<tr>
<td width="50%" align="center"><img src="assets/screenshots/claude-mcp.png" alt="claude mcp list: No MCP servers configured"/><br/><sub><code>claude mcp list</code> → <code>No MCP servers configured</code></sub></td>
<td width="50%" align="center"><img src="assets/screenshots/codex-login.png" alt="codex login status: Not logged in"/><br/><sub><code>codex login status</code> → <code>Not logged in</code> (no login is baked in, on purpose)</sub></td>
</tr>
</table>

What had to happen for this: the [**POPCNT fix**](#-the-bug-that-only-lived-in-the-browser) in QEMU-wasm (Claude Code died at startup in the tab without it), and a page that lets you **choose the agent** instead of always booting Claude.

<img src="../assets/divider.svg" width="100%" alt=""/>

## 🔵 What is this?

[Unicodex](../README.md) put the official Codex CLI on a [Unikraft](https://unikraft.org) unikernel. **Lilliput is the next step:**

- 🧠 **Both agents, one kernel.** The same kernel image boots the official **Claude Code** (a 305 MB Bun binary, fixed-address, glibc) *and* the official **Codex** (a 292 MB static Rust binary). Neither binary is patched. They come from npm and are sha256-checked.
- 🌐 **Built for the browser.** QEMU is compiled to WebAssembly, and the kernel and root filesystem load into the tab's memory. There is no server-side VM: the page *is* the computer.
- ♻️ **Reproducible from zero.** One `make` fetches every input from public sources at a pinned commit or checksum, applies our patches and builds the result. One `make test` proves it works.

No Linux kernel. No distro. No container. Just a kernel, a loader and the agent.

<img src="../assets/divider.svg" width="100%" alt=""/>

## 🟡 Thirty-second version

```sh
git clone https://github.com/Aravcode2005/Unicodex && cd Unicodex/lilliput

make            # kernel + rootfs                         ~10 min
make test       # boot both agents, 10 checks             ~2 min
make qemu-wasm  # QEMU → WebAssembly (docker)             ~1 h
make browser    # assemble the static site in out/browser
make serve      # → http://localhost:8099/   pick Claude Code or Codex

make oauth-app                 # the Isolated Web App, for the official sign-in
oauth-app/lilliput.sh login    # → click "Open sign-in page", approve
```

Direct links skip the picker: `index.html?cmd=/claude%20--version`, `index.html?cmd=/codex%20login%20status`, or any command line, e.g. `?cmd=/claude%20doctor&mem=2G`.

> [!TIP]
> **You need:** x86-64 Linux · `git` `gcc` `make` `python3` `npm` `curl` `tar` `zstd` · `qemu-system-x86_64` (KVM makes tests fast) · `docker` for `make qemu-wasm` only (`DOCKER="sudo docker" make qemu-wasm` if your user is not in the docker group).

Already have a QEMU-wasm build? Skip the hour: `QEMU_WASM_DIR=/path/to/it make browser`. The folder needs `out.js`, `qemu-system-x86_64.wasm`, `qemu-system-x86_64.worker.js` and `pc-bios/*.bin`.

Everything lands in `out/`. `make clean` deletes it.

<img src="../assets/divider.svg" width="100%" alt=""/>

## 🔴 The numbers

<div align="center">

| | |
|:--|:--|
| 🧠 &nbsp;**Kernel image** | **1,112,592 bytes**, one image for both agents |
| 🔵 &nbsp;**Claude Code** | `@anthropic-ai/claude-code-linux-x64@2.1.346` · **305,488,744 bytes** · sha256 `b76dfbed…` |
| 🔴 &nbsp;**Codex** | `@openai/codex@0.174.0` musl build · **292,071,096 bytes** · sha256 `3ad531ae…` |
| 📦 &nbsp;**Whole root filesystem** | **574 MB**: two binaries, six glibc libraries, CA certs and five files in `/etc` |
| 🩹 &nbsp;**Patches on upstream** | **30** Unikraft + **7** app-elfloader + **3** QEMU-wasm (build fix + POPCNT fix + 9P errno) |
| ✅ &nbsp;**End-to-end checks** | **10 / 10** on KVM and in browser-like emulation · **5 / 5** in a real Chrome tab |
| 🌐 &nbsp;**In the tab** | ~**575 MiB** downloaded once per run · `codex --version` **~31 s** · `claude --version` **~56 s** |

</div>

<img src="../assets/divider.svg" width="100%" alt=""/>

## 🟢 How it fits together

```text
 ┌──────────────────────── browser tab ─────────────────────────┐
 │  index.html + xterm.js        ← your terminal                │
 │        │                                                     │
 │  QEMU (x86_64) compiled to WebAssembly, running in a worker  │
 │        │  boots                                              │
 │  ┌─────▼──────────── Unikraft kernel · 1.1 MB ────────────┐  │
 │  │  app-elfloader: loads a Linux ELF, answers its syscalls│  │
 │  │        │  9P filesystem (the rootfs lives in tab RAM)  │  │
 │  │  ┌─────▼──────┐   ┌────────────┐                       │  │
 │  │  │ /claude    │ or│ /codex     │  official, unmodified │  │
 │  │  └────────────┘   └────────────┘                       │  │
 │  └────────────────────────────────────────────────────────┘  │
 └──────────────────────────────────────────────────────────────┘
```

With no command in the URL the page shows the **agent picker**. With one (`?cmd=/codex%20--version`) it boots straight away. It fetches `manifest.json`, copies the kernel and every rootfs file into the WebAssembly filesystem, and starts QEMU with the same flags the tests use. The local server (`reproduce/web/serve.py`) sends the `COOP`/`COEP` headers that WebAssembly threads need.

<img src="../assets/divider.svg" width="100%" alt=""/>

## 🔵 What goes in

Every input is pinned in **[`reproduce/versions.env`](reproduce/versions.env)**: full commit IDs for git, exact versions and sha256 for downloads. Change a version there and nowhere else.

| Step | Script | Built from | Out |
|:--|:--|:--|:--|
| 🧠 kernel | [`kernel.sh`](reproduce/kernel.sh) | `unikraft` + `app-elfloader` + `lib-libelf` + `lib-lwip` at pinned commits, our [patches](reproduce/patches), [`kernel.config`](reproduce/configs/kernel.config) | `out/kernel/kernel.bin` |
| 📦 rootfs | [`rootfs.sh`](reproduce/rootfs.sh) | both agents from npm, glibc 2.44 from the Arch archive, [`rootfs-skel/`](reproduce/rootfs-skel) | `out/rootfs/` |
| ⚙️ qemu-wasm | [`qemu-wasm.sh`](reproduce/qemu-wasm.sh) | [ktock/qemu-wasm](https://github.com/ktock/qemu-wasm) at a pinned commit + [our 2 patches](reproduce/patches/qemu-wasm), built in its own Emscripten Dockerfile | `out/qemu-wasm/` |
| 🌐 browser | [`browser.sh`](reproduce/browser.sh) | all of the above + [`web/`](reproduce/web) + xterm 5.3.0 / xterm-pty 0.10.1 from npm (no CDN) | `out/browser/` |
| ✅ test | [`test.sh`](reproduce/test.sh) | `out/kernel` + `out/rootfs` | PASS/FAIL table |
| 🖥️ test-browser | [`web/e2e-browser.sh`](reproduce/web/e2e-browser.sh) | the served site + headless Chrome | PASS/FAIL + a screenshot per check |

> [!IMPORTANT]
> The rootfs holds **no logins**. `claude -p hi` is *expected* to answer `Not logged in`. That proves the agent booted, parsed its config and reached its auth check. Never bake a `~/.claude` or `~/.codex/auth.json` into a page you publish.

<img src="../assets/divider.svg" width="100%" alt=""/>

## 🔴 What the kernel had to learn

Each agent leans on parts of Linux that Unikraft didn't implement, or got wrong. The patches in [`reproduce/patches/`](reproduce/patches) are plain `git format-patch` files: read them, or send them upstream.

| | Who needed it | Fix | Upstream |
|:-:|:--|:--|:--|
| ⏰ | Claude (JavaScriptCore GC) | signals wake threads blocked in `futex` / `sigsuspend` / `pause` | [unikraft#2039](https://github.com/unikraft/unikraft/pull/2039) |
| 📍 | Claude (fixed-address ELF) | configurable kernel image base + loading `ET_EXEC` binaries | [#2034](https://github.com/unikraft/unikraft/pull/2034) · [app-elfloader#109](https://github.com/unikraft/app-elfloader/pull/109) |
| 🔁 | Claude (Bun event loop) | `epoll_pwait` with a signal mask | [#2037](https://github.com/unikraft/unikraft/pull/2037) |
| 📥 | Claude (stdin) | `preadv2` / `pwritev2` with offset −1 | [#2041](https://github.com/unikraft/unikraft/pull/2041) |
| 🌐 | Claude (glibc DNS) | `sendmmsg` / `recvmmsg` | [#2040](https://github.com/unikraft/unikraft/pull/2040) |
| 🔗 | Claude | `/proc/self/exe` and `/proc/self/fd/N` without a procfs | [#2042](https://github.com/unikraft/unikraft/pull/2042) |
| 📚 | both | an 8 MiB application stack for `execve` | [#2036](https://github.com/unikraft/unikraft/pull/2036) |
| 🖨️ | both | console writes don't fail when the virtio ring is full | [#2035](https://github.com/unikraft/unikraft/pull/2035) |
| 🧵 | Codex | threads that exit themselves clean up safely | [#2031](https://github.com/unikraft/unikraft/pull/2031) |
| 📂 | Codex (SQLite) | 9P fid leaks on create and lookup | [#2032](https://github.com/unikraft/unikraft/pull/2032) |
| 🔌 | both | release file mappings and cwd before unmount (shutdown crash) | [#2033](https://github.com/unikraft/unikraft/pull/2033) |
| ⌨️ | both (TUI) | `TCGETS2` / `TCSETS*2`, stateful termios | [#2024](https://github.com/unikraft/unikraft/pull/2024) |
| 🔎 | Codex (PATH search) | `execve` of a missing file returns `ENOENT` | [app-elfloader#108](https://github.com/unikraft/app-elfloader/pull/108) |
| 🛠️ | the build | GCC 15 / C23 typed VMA handlers | [#2014](https://github.com/unikraft/unikraft/pull/2014) |

The full story of each Codex bug is in [`../docs/BUGS.md`](../docs/BUGS.md).

<img src="../assets/divider.svg" width="100%" alt=""/>

## 🟢 Proof: `make test`

Each check boots a **fresh copy** of the rootfs and passes only if the exact expected text appears. Every check runs twice: once on KVM, and once in **browser-like** mode, which uses software emulation, 1 GiB of RAM and no network, the same way QEMU runs inside a tab.

```text
==> end-to-end tests (all)
  PASS  kvm      /claude --version          15s  exit clean
  PASS  kvm      /claude -p hi              12s  exit clean
  PASS  kvm      /claude mcp list           11s  exit clean
  PASS  kvm      /codex --version            6s  exit clean
  PASS  kvm      /codex login status         5s  exit clean
  PASS  browser  /claude --version          18s  exit clean
  PASS  browser  /claude -p hi              21s  exit clean
  PASS  browser  /claude mcp list           14s  exit clean
  PASS  browser  /codex --version            7s  exit clean
  PASS  browser  /codex login status         6s  exit clean

==> 10 passed, 0 failed
```

`exit clean` means the VM shut itself down after the agent exited, with no kernel crash. Now and then a run ends `exit dirty (known 9P fid leak at unmount)` instead: the agent's output is still correct, and the leak is the last open shutdown bug.

<img src="../assets/divider.svg" width="100%" alt=""/>

## 🟢 Proof: in a real Chrome tab

`make test` uses native QEMU in software mode to *imitate* the browser. [`reproduce/web/e2e-browser.sh`](reproduce/web/e2e-browser.sh) (`make test-browser`) runs the **same five checks in real tabs**: headless Chrome opens the page with `?cmd=…`, the WebAssembly QEMU boots the VM, and the check passes only if the expected text appears **and** the VM powers itself off cleanly (exit code 83).

```text
PASS  /codex login status   42.3 s   Not logged in                       exit dirty (9P fid leak)
PASS  /codex --version      50.7 s   codex-cli 0.174.0                   exit dirty (9P fid leak)
PASS  /claude --version     69.2 s   2.1.346 (Claude Code)               clean power-off
PASS  /claude mcp list      81.6 s   No MCP servers configured.          exit dirty (9P fid leak)
PASS  /claude -p hi        110.4 s   Not logged in · Please run /login   clean power-off

5 / 5 correct output · 2 / 5 clean power-off · persistence restored 0 → 8 → 10 → 10 → 17 entries across the runs
```

<sub>17 Dec 2026, evening, with the 21-patch kernel · Chrome 158 headless · 1 GiB guest · first run started with <code>?reset=1</code> · times include downloading ~575 MiB from localhost.</sub>

"exit dirty" is the known Unikraft 9P fid leak at unmount (`uk_list_empty(&fid_mgmt->fid_active_list)`). It happens **after** the agent has printed its answer. Since `mkdir` works in the tab, Codex creates its temp dirs, and the leak now shows on most Codex runs. Upstream fixes: unikraft #2032/#2033.

> [!NOTE]
> **The red check from the morning is fixed.** `claude -p hi` stopped at `EPERM ... mkdir '/tmp/claude-1000'`. The cause was not errno translation but Emscripten's `/proc/self/fd` stub (see *Final state* above).

<img src="../assets/divider.svg" width="100%" alt=""/>

## 🔴 The bug that only lived in the browser

Same kernel, same rootfs, same flags. Native QEMU: `claude --version` passes in 10 s. In the tab: **`panic: abort() called`**, right after `getcwd()`, with no system call in between.

1. **Narrowing it.** The syscall-tracing kernel showed Claude Code's runtime (Bun, built on JavaScriptCore) aborting by itself, so the cause had to be a CPU instruction giving a different answer under WebAssembly.
2. **The suspect.** At startup JavaScriptCore checks that the page size is a power of two: `popcount(sysconf(_SC_PAGESIZE)) == 1`. That compiles to the x86 **`POPCNT`** instruction.
3. **The proof.** A 20-line test binary, `/pgtest`, run in the tab: `popcnt(4096)` came back **4** or **11** instead of **1**.
4. **The cause.** In qemu-wasm's TCG backend (`tcg/wasm32/tcg-target.c.inc`) the `ctpop` ops were emitted with `args[1], args[2]` instead of `args[0], args[1]`, so the result went to the wrong register. The 32-bit form also forgot to widen its result to 64 bits.
5. **The fix.** Three lines: [`reproduce/patches/qemu-wasm/0002-tcg-wasm32-fix-ctpop-operands.patch`](reproduce/patches/qemu-wasm/0002-tcg-wasm32-fix-ctpop-operands.patch). The same bug is tracked upstream in [ktock/qemu-wasm#52](https://github.com/ktock/qemu-wasm/issues/52) (reported by someone else); this patch is the fix we run. After the rebuild Claude Code prints its version and lists its MCP servers in the tab.

Codex never hit it because its Rust runtime doesn't run that check, which is why Codex worked in the tab a day earlier.

<img src="../assets/divider.svg" width="100%" alt=""/>

## 🟡 Status · honest limits

| | Area | State |
|:-:|:--|:--|
| ✅ | **Both agents boot** | `--version`, `mcp list`, `login status`, and `-p` up to its auth check, on KVM and in software emulation |
| ✅ | **Reproducible** | kernel and rootfs rebuilt from public sources reach 10 / 10 |
| ✅ | **Both agents in a real tab** | all five checks print the right output, including `claude -p hi` → `Not logged in`. **5 / 5** ([details](#-proof-in-a-real-chrome-tab)) |
| ✅ | **Survives a refresh** | `/root` (agent config; credentials once they exist) and `/work` are kept in IndexedDB ([`persist.js`](reproduce/web/persist.js)) |
| 🟡 | **Clean shutdown** | some runs end with the 9P fid leak *after* correct output: 3 / 5 tab runs with the 21-patch kernel, 1 / 20 native runs with the current one (patch 0026 fixes one cause) |
| ✅ | **Pick your agent** | the page opens on a picker (Claude Code or Codex); `?cmd=` links still boot directly |
| 🟡 | **Clean qemu-wasm rebuild** | the published WebAssembly build was made incrementally with the POPCNT fix. A from-scratch `make qemu-wasm` with both patches hasn't been rerun yet |
| ✅ | **Interactive shell in the tab** | bash with echo, editing, history and Ctrl-C, typed into a real tab, 5 ms per key ([test](oauth-app/test/ui-test.mjs)) |
| 🟡 | **Claude Code's full-screen TUI** | renders and takes typing on KVM; not yet verified in the tab |
| ✅ | **Claude Code working in the tab** | signed in with a real account, it ran a bash loop with its Bash tool, saved the result with its Write tool and answered, in one 7-minute run |
| 🟡 | **External programs from bash** | no `fork()`, so bash can't start `ls` and friends: builtins only |
| ✅ | **TCP in the tab** | with `?net=browser` the guest gets virtio-net and `192.168.127.10`. `netprobe` completes a TCP `connect()` to the in-browser stack. [Details](docs/MILESTONE-2026-12-17-tcp.md) |
| 🟡 | **Internet from the tab** | plain HTTP works through the Fetch bridge. HTTPS from the guest fails certificate checks **by design**: the bridge would have to decrypt it ([why](docs/NET-AUTH-FEASIBILITY.md)) |
| ✅ | **Claude Code sign-in** | official OAuth with a real account, in the tab: the redirect comes back by itself, with no code to paste. Runs as an [Isolated Web App](oauth-app/) (needs a Chrome developer flag or enterprise policy). [What was verified](docs/LIMITATIONS.md#21-claude-code-sign-in-through-an-isolated-web-app-built) |
| ⛔ | **Sign-in on a plain website · Codex sign-in** | impossible under the constraints: no raw TCP and provider CORS; Codex also by Chrome's port rule. [Limitations](docs/LIMITATIONS.md) |
| 🟡 | **Streaming** | the plain website's Fetch bridge buffers whole responses. The app doesn't use it: its connections are raw TCP |
| ⛔ | **Agent sandboxes** | both agents' sandboxes want Linux namespaces. A unikernel has none. The VM, and the tab around it, *is* the sandbox |

<img src="../assets/divider.svg" width="100%" alt=""/>

## 🔵 Layout

```text
lilliput/
├── Makefile                 ▶ make · make test · make qemu-wasm · make browser · make serve · make oauth-app
├── reproduce/
│   ├── versions.env         📌 every pinned commit, version and sha256
│   ├── common.sh            🔧 shared helpers (fetch at a commit, apply patches, check sha256)
│   ├── kernel.sh            🧠 build the kernel
│   ├── rootfs.sh            📦 assemble the guest filesystem
│   ├── qemu-wasm.sh         ⚙️  QEMU → WebAssembly in docker
│   ├── browser.sh           🌐 assemble the static site
│   ├── test.sh              ✅ the 10 end-to-end checks
│   ├── patches/             🩹 unikraft (30) · app-elfloader (7) · qemu-wasm (3)
│   ├── configs/             ⚙️  kernel.config
│   ├── rootfs-skel/         📁 /etc for the guest
│   └── web/                 🖥️  index.html (picker + terminal), agents-loader.js, persist.js
│                                (refresh-proof /root and /work), fix-out-js.py, serve.py,
│                                browser-run.mjs (headless-Chrome driver), e2e-browser.sh
│                            net/: the in-browser network stack (?net=browser)
├── oauth-app/              🔐 Isolated Web App: official Claude Code sign-in, shell, launcher, tests
├── tools/netprobe/          🔌 TCP check for the guest (socket + connect)
├── research/iwa-spike/      🧪 Chrome Direct Sockets test (raw TLS to the providers, port rule)
├── docs/                    📝 SYSTEM-DESIGN.md (end-to-end LLD) · LIMITATIONS.md ·
│                                NET-AUTH-FEASIBILITY.md · REQUIREMENTS-CHECK.md · milestones
├── assets/screenshots/      📸 the in-tab runs shown above
└── out/                     🏗️  everything built (git-ignored)
```

<div align="center">
<br/>

<sub>Lilliput is part of <a href="../README.md">Unicodex</a> and shares its <a href="../LICENSE">BSD-3-Clause</a> licence. It is an independent project and is not affiliated with Anthropic, OpenAI or the Unikraft project. Claude Code and Codex are downloaded from their official npm packages under their own licences; they are not redistributed here.</sub>

### Built by [Arav](https://github.com/Aravcode2005) &nbsp;🔵🔴🟡🟢

<sub><code>two giants · one tiny kernel · zero Linux</code></sub>

</div>
