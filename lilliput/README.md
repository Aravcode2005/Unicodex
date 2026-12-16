<div align="center">

<img src="assets/banner.svg" alt="Lilliput" width="100%"/>

<h3>The official Claude Code and OpenAI Codex CLIs, on a 1 MB unikernel, headed for a browser tab.</h3>

<p>Gulliver washed up on Lilliput and six-inch people tied him down.<br/>
Here a <b>1.1 MB kernel</b> carries <b>two agents that weigh 600 MB together</b>.</p>

[![Kernel](https://img.shields.io/badge/kernel-1.1_MB-FBBC05?style=for-the-badge&labelColor=f1f3f4)](#-the-numbers)
[![Claude Code](https://img.shields.io/badge/claude--code-2.1.346_·_unmodified-4285F4?style=for-the-badge&labelColor=f1f3f4)](#-what-goes-in)
[![Codex](https://img.shields.io/badge/codex--cli-0.174.0_·_unmodified-EA4335?style=for-the-badge&labelColor=f1f3f4)](#-what-goes-in)
[![Tests](https://img.shields.io/badge/end--to--end-10%2F10_passing-34A853?style=for-the-badge&labelColor=f1f3f4)](#-proof-make-test)

<b>
<a href="#-thirty-second-version">Quickstart</a> &nbsp;·&nbsp;
<a href="#-how-it-fits-together">How it works</a> &nbsp;·&nbsp;
<a href="#-what-goes-in">Inputs</a> &nbsp;·&nbsp;
<a href="#-proof-make-test">Tests</a> &nbsp;·&nbsp;
<a href="#-status--honest-limits">Status</a>
</b>

</div>

<img src="../assets/divider.svg" width="100%" alt=""/>

## 🔵 What is this?

[Unicodex](../README.md) put the official Codex CLI on a [Unikraft](https://unikraft.org) unikernel. **Lilliput is the next step:**

- 🧠 **Both agents, one kernel.** The same kernel image boots the official **Claude Code** (a 305 MB Bun binary, fixed-address, glibc) *and* the official **Codex** (a 292 MB static Rust binary). Neither binary is patched. They come from npm and are sha256-checked.
- 🌐 **Built for the browser.** QEMU is compiled to WebAssembly, and the kernel and root filesystem load into the tab's memory. There is no server-side VM: the page *is* the computer.
- ♻️ **Reproducible from zero.** One `make` fetches every input from public sources at a pinned commit or checksum, applies our patches and builds the result. One `make test` proves it works.

No Linux kernel. No distro. No container. No shell. Just a kernel, a loader and the agent.

<img src="../assets/divider.svg" width="100%" alt=""/>

## 🟡 Thirty-second version

```sh
git clone https://github.com/Aravcode2005/Unicodex && cd Unicodex/lilliput

make            # kernel + rootfs                         ~10 min
make test       # boot both agents, 10 checks             ~2 min
make qemu-wasm  # QEMU → WebAssembly (docker)             ~1 h
make browser    # assemble the static site in out/browser
make serve      # → http://localhost:8099/index.html?cmd=/claude%20--version
```

> [!TIP]
> **You need:** x86-64 Linux · `git` `gcc` `make` `python3` `npm` `curl` `tar` `zstd` · `qemu-system-x86_64` (KVM makes tests fast) · `docker` for `make qemu-wasm` only (`DOCKER="sudo docker" make qemu-wasm` if your user is not in the docker group).

Already have a QEMU-wasm build? Skip the hour: `QEMU_WASM_DIR=/path/to/it make browser`. The folder needs `out.js`, `qemu-system-x86_64.wasm`, `qemu-system-x86_64.worker.js` and `pc-bios/*.bin`.

Everything lands in `out/`. `make clean` deletes it.

<img src="../assets/divider.svg" width="100%" alt=""/>

## 🔴 The numbers

<div align="center">

| | |
|:--|:--|
| 🧠 &nbsp;**Kernel image** | **1,108,496 bytes**, one image for both agents |
| 🔵 &nbsp;**Claude Code** | `@anthropic-ai/claude-code-linux-x64@2.1.346` · **305,488,744 bytes** · sha256 `b76dfbed…` |
| 🔴 &nbsp;**Codex** | `@openai/codex@0.174.0` musl build · **292,071,096 bytes** · sha256 `3ad531ae…` |
| 📦 &nbsp;**Whole root filesystem** | **574 MB**: two binaries, six glibc libraries, CA certs and five files in `/etc` |
| 🩹 &nbsp;**Patches on upstream** | **21** Unikraft + **7** app-elfloader + **1** QEMU-wasm build fix |
| ✅ &nbsp;**End-to-end checks** | **10 / 10** on KVM and in browser-like emulation |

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

The page reads the command from the URL (`?cmd=/codex%20--version`). It fetches `manifest.json`, copies the kernel and every rootfs file into the WebAssembly filesystem, and starts QEMU with the same flags the tests use. The local server (`reproduce/web/serve.py`) sends the `COOP`/`COEP` headers that WebAssembly threads need.

<img src="../assets/divider.svg" width="100%" alt=""/>

## 🔵 What goes in

Every input is pinned in **[`reproduce/versions.env`](reproduce/versions.env)**: full commit IDs for git, exact versions and sha256 for downloads. Change a version there and nowhere else.

| Step | Script | Built from | Out |
|:--|:--|:--|:--|
| 🧠 kernel | [`kernel.sh`](reproduce/kernel.sh) | `unikraft` + `app-elfloader` + `lib-libelf` + `lib-lwip` at pinned commits, our [patches](reproduce/patches), [`kernel.config`](reproduce/configs/kernel.config) | `out/kernel/kernel.bin` |
| 📦 rootfs | [`rootfs.sh`](reproduce/rootfs.sh) | both agents from npm, glibc 2.44 from the Arch archive, [`rootfs-skel/`](reproduce/rootfs-skel) | `out/rootfs/` |
| ⚙️ qemu-wasm | [`qemu-wasm.sh`](reproduce/qemu-wasm.sh) | [ktock/qemu-wasm](https://github.com/ktock/qemu-wasm) at a pinned commit, built in its own Emscripten Dockerfile | `out/qemu-wasm/` |
| 🌐 browser | [`browser.sh`](reproduce/browser.sh) | all of the above + [`web/`](reproduce/web) + xterm 5.3.0 / xterm-pty 0.10.1 from npm (no CDN) | `out/browser/` |
| ✅ test | [`test.sh`](reproduce/test.sh) | `out/kernel` + `out/rootfs` | PASS/FAIL table |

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
  PASS  kvm      /claude --version          14s  exit clean
  PASS  kvm      /claude -p hi              12s  exit clean
  PASS  kvm      /claude mcp list            9s  exit clean
  PASS  kvm      /codex --version            4s  exit clean
  PASS  kvm      /codex login status         6s  exit clean
  PASS  browser  /claude --version           9s  exit clean
  PASS  browser  /claude -p hi              16s  exit clean
  PASS  browser  /claude mcp list           13s  exit clean
  PASS  browser  /codex --version            8s  exit clean
  PASS  browser  /codex login status         7s  exit clean

==> 10 passed, 0 failed
```

`exit clean` means the VM shut itself down after the agent exited, with no kernel crash. Now and then a run ends `exit dirty (known 9P fid leak at unmount)` instead: the agent's output is still correct, and the leak is the last open shutdown bug.

<img src="../assets/divider.svg" width="100%" alt=""/>

## 🟡 Status · honest limits

| | Area | State |
|:-:|:--|:--|
| ✅ | **Both agents boot** | `--version`, `mcp list`, `login status`, and `-p` up to its auth check, on KVM and in software emulation |
| ✅ | **Reproducible** | kernel and rootfs rebuilt from public sources reach 10 / 10 |
| ✅ | **In a real tab** | QEMU-wasm boots a Unikraft kernel and runs a Linux ELF in Chrome |
| 🟡 | **Agents in a real tab** | the site builds and serves. Browser-like mode passes; running both agents end to end in a tab is the next milestone |
| 🟡 | **Network in the tab** | the page boots with no network card (`-nic none`). Browsers can't open raw sockets, so reaching the model APIs from a tab needs a relay; that design is still open |
| 🟡 | **Sign-in** | no logins are baked in, on purpose. Bringing your own token to the tab is still to design |
| ⛔ | **Agent sandboxes** | both agents' sandboxes want Linux namespaces. A unikernel has none. The VM, and the tab around it, *is* the sandbox |

<img src="../assets/divider.svg" width="100%" alt=""/>

## 🔵 Layout

```text
lilliput/
├── Makefile                 ▶ make · make test · make qemu-wasm · make browser · make serve
├── reproduce/
│   ├── versions.env         📌 every pinned commit, version and sha256
│   ├── common.sh            🔧 shared helpers (fetch at a commit, apply patches, check sha256)
│   ├── kernel.sh            🧠 build the kernel
│   ├── rootfs.sh            📦 assemble the guest filesystem
│   ├── qemu-wasm.sh         ⚙️  QEMU → WebAssembly in docker
│   ├── browser.sh           🌐 assemble the static site
│   ├── test.sh              ✅ the 10 end-to-end checks
│   ├── patches/             🩹 unikraft (21) · app-elfloader (7) · qemu-wasm (1)
│   ├── configs/             ⚙️  kernel.config
│   ├── rootfs-skel/         📁 /etc for the guest
│   └── web/                 🖥️  index.html, agents-loader.js, serve.py, browser-run.mjs
└── out/                     🏗️  everything built (git-ignored)
```

<div align="center">
<br/>

<sub>Lilliput is part of <a href="../README.md">Unicodex</a> and shares its <a href="../LICENSE">BSD-3-Clause</a> licence. It is an independent project and is not affiliated with Anthropic, OpenAI or the Unikraft project. Claude Code and Codex are downloaded from their official npm packages under their own licences; they are not redistributed here.</sub>

### Built by [Arav](https://github.com/Aravcode2005) &nbsp;🔵🔴🟡🟢

<sub><code>two giants · one tiny kernel · zero Linux</code></sub>

</div>
