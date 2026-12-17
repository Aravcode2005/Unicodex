# Lilliput: end-to-end system design (low-level)

> **Status, 17 Dec 2026.** Everything marked ✅ was run and checked. 🟡 means
> partly done. 📐 is a design that hasn't been built yet. Line references point
> into this repository.

Lilliput runs the **official, unmodified** Claude Code and OpenAI Codex CLIs
on a ~1 MB **Unikraft** unikernel. The unikernel runs inside **QEMU compiled to
WebAssembly**, inside an ordinary browser tab. The server only hosts static
files. Nothing executes on it.

---

## 1. Requirements and constraints

| # | Requirement | How the design meets it |
|---|---|---|
| R1 | Agents run unmodified (byte-for-byte npm builds) | The kernel speaks the Linux x86-64 syscall ABI. `app-elfloader` maps the ELF as is. Versions and sha256 are pinned in `reproduce/versions.env` |
| R2 | Runs entirely in the browser | x86 is emulated by QEMU TCG → wasm32. The kernel, firmware and rootfs are static files loaded into the tab's memory |
| R3 | No backend, relay or tunnel | Networking terminates in an in-tab TCP/IP stack (c2w-net-proxy) that reaches out only via `fetch()` |
| R4 | Reproducible from public sources | `make` builds kernel + rootfs, `make qemu-wasm` builds the emulator, `make browser` builds the site. Every input is pinned |
| R5 | Honest limits | Unsupported paths fail visibly (see §12) |

Browser constraints that shape everything:

- **No raw sockets.** The only way out is HTTP(S) through `fetch()`, subject to CORS.
- **SharedArrayBuffer needs cross-origin isolation**, so the server must send
  `COOP: same-origin` and `COEP: require-corp` (`reproduce/web/serve.py`).
- **wasm32 heap ≤ 4 GiB.** QEMU-wasm is built with a ~2.3 GB heap, and guest RAM (1–2 GiB) lives inside it.
- **No JIT to native.** TCG emits wasm, so the guest is ~10–50× slower than KVM.

---

## 2. Layer view

```mermaid
flowchart TB
  subgraph Host["Static host (any web server, COOP/COEP)"]
    files["index.html · agents-loader.js · out.js + qemu-system-x86_64.wasm<br/>dist/stack*.js · c2w-net-proxy.wasm.gzip · mockServiceWorker.js<br/>manifest.json · pack/ (bios, kernel.bin, rootfs/)"]
  end
  subgraph Tab["Browser tab (one origin)"]
    direction TB
    UI["Page UI<br/>picker · status pill · xterm.js"]
    LD["agents-loader.js<br/>URL → QEMU argv · manifest → MEMFS"]
    subgraph Emu["QEMU-wasm (Emscripten, pthreads)"]
      TCG["TCG x86-64 → wasm32"]
      DEV["virtio-9p · virtio-console · virtio-net · isa-debug-exit"]
    end
    subgraph Guest["Guest: Unikraft unikernel (kernel.bin)"]
      ELF["app-elfloader<br/>(maps the agent ELF)"]
      SYS["syscall_shim → posix-* · vfscore/9pfs · lwIP"]
      APP["claude (Bun/JSC, glibc) / codex (Rust, musl) / netprobe"]
    end
    subgraph Net["In-tab network stack"]
      MSW["Mock Service Worker<br/>intercepts QEMU's WebSocket"]
      ST["stack.js ⇄ stack-worker.js<br/>c2w-net-proxy.wasm (gVisor netstack, WASI)"]
    end
  end
  Internet["Internet (HTTP/HTTPS only, CORS)"]
  files -->|fetch| LD
  UI --- LD --> Emu
  TCG --> Guest
  APP --> SYS --> DEV
  DEV -->|9P| MEMFS[("Emscripten MEMFS<br/>/pack/rootfs")]
  DEV -->|console| UI
  DEV -->|Ethernet frames| MSW --> ST -->|fetch| Internet
```

---

## 3. Components

| Component | Source | Runs in | Responsibility |
|---|---|---|---|
| **Static server** | `reproduce/web/serve.py` (any server works) | host | Serves files with COOP/COEP/CORP and `no-store`. Executes nothing |
| **Page** | `reproduce/web/index.html` | main thread | Picker (no `?cmd=`) or runner. Status pill, xterm terminal, net badge, `window.terminalText()` for tests |
| **Loader** | `reproduce/web/agents-loader.js` | main thread, before QEMU `main()` | Parses the URL, builds QEMU argv, downloads `manifest.json` + every file into MEMFS, tracks `window.__agent` |
| **QEMU-wasm** | ktock/qemu-wasm @ `QEMU_WASM_REV` + 2 patches | Emscripten pthread workers (`PROXY_TO_PTHREAD`) | x86-64 system emulation with TCG → wasm. Default `pc` (i440fx) machine, SeaBIOS |
| **Terminal** | xterm 5.3.0 + xterm-pty 0.10.1 | main thread | Gives QEMU's `-chardev stdio` a PTY: keystrokes in, guest output out |
| **Unikraft kernel** | unikraft @ `UNIKRAFT_REV` + 21 patches, lib-lwip, lib-libelf | guest (ring 0, single address space) | Linux syscall ABI, VFS, 9P client, processes/threads, futex, signals, epoll, TCP/IP |
| **app-elfloader** | @ `ELFLOADER_REV` + 7 patches | guest | Loads static/dynamic ELF (PIE and ET_EXEC), sets up the stack and auxv, jumps to the entry point |
| **Rootfs** | `reproduce/rootfs.sh` | MEMFS, shared to the guest over 9P | `/claude`, `/codex`, glibc for Claude, `/etc` skeleton, CA bundle, `/netprobe` |
| **Net stack** | qemu-wasm `examples/networking` + container2wasm `c2w-net-proxy` v0.5.0 | page + dedicated worker + service worker | Ethernet ⇄ TCP/IP (gVisor) ⇄ HTTP(S) proxy ⇄ `fetch()` |
| **netprobe** | `tools/netprobe/netprobe.c` | guest | `socket()` + `connect()` check |

---

## 4. Browser execution model (threads)

```mermaid
flowchart LR
  subgraph Main["Main thread"]
    P[index.html + loader]
    X[xterm.js + PTY]
    S[stack.js<br/>WebSocket shim]
  end
  subgraph QW["QEMU pthread workers"]
    Q0[QEMU main loop<br/>PROXY_TO_PTHREAD]
    Qv[vCPU / TCG thread]
    Qio[I/O threads, 9P coroutines]
  end
  SW[Service worker<br/>mockServiceWorker.js]
  NW[stack-worker.js<br/>c2w-net-proxy.wasm on WASI]
  P -- Module.arguments, MEMFS --> Q0
  Q0 <-->|"PTY read/write"| X
  Q0 -- WebSocket to localhost:9999 --> SW
  SW -- intercepted socket events --> S
  S <-->|"SharedArrayBuffer rings (1 MiB proxy, to/from)"| NW
  NW -- fetch requests via postMessage --> S
```

- QEMU's `main()` runs on a pthread (`PROXY_TO_PTHREAD`). The main thread's
  `callMain` returns at once, and the loader's `Module.quit` hook ignores that
  "implicit exit" (`agents-loader.js`, `Module['quit']`).
- **All shared state is SharedArrayBuffer**, which is why COOP/COEP is mandatory.
- The network stack's `fetch()` calls are made on the **main thread** by
  `stack.js` on behalf of the worker. A long synchronous loop there would freeze
  the UI. That is a candidate cause of the hang in §12.

---

## 5. Contracts and data formats

### 5.1 URL parameters (the page's API)

| Param | Values | Effect |
|---|---|---|
| `cmd` | URL-encoded command line, starting with `/` | Absent → picker. Present → boot and run it. Becomes everything after `--` on the kernel command line |
| `mem` | `1G` (default), `2G` | QEMU `-m` |
| `net` | `browser` | Adds virtio-net + kernel IP config and starts the in-tab stack. Otherwise `-nic none` |
| `pause` | `1` | Appends `-S` (start paused) for debugging |

### 5.2 `manifest.json` (written by `reproduce/browser.sh`)

```json
{ "dirs":  ["pack/rootfs", "pack/rootfs/etc", "..."],
  "files": [{ "p": "pack/kernel.bin", "s": 1108496, "x": true }, "..."],
  "links": [{ "p": "pack/rootfs/lib", "t": "usr/lib" }] }
```

The loader creates the `dirs`, fetches each `files[i].p`, **rejects a size
mismatch** (`got N of S bytes`), writes it to MEMFS at `/` + `p`, sets the mode
from `x` (0755/0644), then creates the `links`. ~22 files, ~590 MiB, mostly the two agents.

### 5.3 QEMU command line (built by the loader)

```
-m <mem> -accel tcg,tb-size=500 -cpu max
-L /pack/ -bios /pack/bios-256k.bin -nodefaults -display none -monitor none
[net]  -netdev socket,id=vmnic,connect=localhost:8888
       -device virtio-net-pci,netdev=vmnic,romfile=        # no efi-virtio.rom in the pack
[else] -nic none
-chardev stdio,id=c0,mux=on,signal=off -serial chardev:c0
-device virtio-serial-pci -device virtconsole,chardev=c0
-device isa-debug-exit
-fsdev local,id=fs0,path=/pack/rootfs,security_model=none
-device virtio-9p-pci,fsdev=fs0,mount_tag=fs1
-kernel /pack/kernel.bin
-append "posix_tty.console=hvc0 [netdev.ip=192.168.127.10/24:192.168.127.1:192.168.127.1] -- <cmd>"
```

Emscripten turns the `-netdev socket` TCP connect into a WebSocket to
`Module.websocket.url` (`http://localhost:9999/`). That URL never reaches the
network: MSW intercepts it.

### 5.4 Kernel command line

`<uklibparams> -- <argv...>`:

| Param | Library | Meaning |
|---|---|---|
| `posix_tty.console=hvc0` | posix-tty | stdin/stdout/stderr go to the virtio console (not the serial port) |
| `netdev.ip=ADDR/MASK:GW:DNS` | uknetdev (`EINFO_LIBPARAM`) → lwIP | Static IPv4 for `en1`. lwIP prints `Set IPv4 address …` and `en1: Interface is up` |
| `-- /claude --version` | app-elfloader | Path of the ELF + argv |

### 5.5 Run state (`window.__agent`)

```mermaid
stateDiagram-v2
  [*] --> idle: no ?cmd
  [*] --> loading: ?cmd present
  loading --> booting: all manifest files in MEMFS
  loading --> load_error: fetch failed / size mismatch
  booting --> exited: Module.quit(code)
  exited --> [*]
```

Fields: `cmd, mem, status, loadedMiB, t0, tBoot, exit, seconds`. **Exit code 83**
means a clean guest shutdown through `isa-debug-exit`. The pill shows 🎉 when the code is 0 or 83.
Tests (`browser-run.mjs`) read `__agent` and `terminalText()` over CDP.

---

## 6. End-to-end sequences

### 6.1 Page load → boot → command → power-off ✅

```mermaid
sequenceDiagram
  autonumber
  participant U as User
  participant P as Page (main)
  participant L as Loader
  participant F as Static host
  participant Q as QEMU-wasm
  participant K as Unikraft
  participant A as Agent ELF
  U->>P: open index.html?cmd=/claude%20--version
  P->>L: agents-loader.js runs (before QEMU)
  L->>L: build Module.arguments from URL
  P->>F: import out.js, .wasm, worker.js, xterm
  Q->>L: preRun → addRunDependency('agents-rootfs')
  L->>F: GET manifest.json
  loop every file (~590 MiB)
    L->>F: GET pack/...
    L->>Q: FS.writeFile('/pack/...'), chmod
  end
  L->>Q: removeRunDependency → main()
  Q->>K: SeaBIOS → multiboot → kernel.bin
  K->>K: init libs, PCI probe, mount 9P tag fs1 at /
  K->>A: elfloader maps /claude, builds stack + auxv
  A->>K: Linux syscalls (openat, mmap, futex, clone, ...)
  K->>Q: virtio-console writes
  Q->>P: PTY → xterm
  A->>K: exit_group(0)
  K->>Q: isa-debug-exit
  Q->>L: Module.quit(83) → __agent.status = exited
```

### 6.2 A file syscall (e.g. `openat` + `read`) ✅

```
agent: openat("/root/.claude/settings.json")
  → syscall_shim (binary syscall entry) → vfscore (vnode lookup)
  → 9pfs → uk9p client → virtio-9p ring (guest memory)
  → QEMU hw/9pfs (coroutine) → fsdev "local" → Emscripten MEMFS /pack/rootfs/root/.claude/...
  ← Rlopen / Rread data back up the same path
```

MEMFS lives in the tab's memory. `persist.js` mirrors `/root` and `/work` to IndexedDB so they survive a reload (§11.1).

### 6.3 TCP connect from the guest ✅ (17 Dec 2026)

```mermaid
sequenceDiagram
  autonumber
  participant N as netprobe (guest)
  participant W as lwIP (Unikraft)
  participant V as virtio-net (QEMU)
  participant E as Emscripten socket→WS
  participant M as Mock Service Worker
  participant S as stack.js (main)
  participant G as c2w-net-proxy (gVisor, worker)
  N->>W: socket(AF_INET, SOCK_STREAM) → fd 3
  N->>W: connect(192.168.127.1:80)
  W->>V: Ethernet frame (ARP, then TCP SYN)
  V->>E: -netdev socket stream
  E->>M: WebSocket to localhost:9999
  M->>S: intercepted message
  S->>G: SharedArrayBuffer ring
  G-->>S: SYN-ACK frame
  S-->>M: send back
  M-->>E: WS message
  E-->>V: bytes
  V-->>W: RX frame
  W-->>N: connect() returns 0
  N->>W: close()
```

**Verified in Chrome 158** with `?net=browser&cmd=/netprobe%20192.168.127.1%2080`
(3 runs) and `…/netprobe%201.1.1.1%20443`. Both print `[PASS] TCP connection established!`.
Screenshots: `assets/screenshots/tcp-gateway.png`, `assets/screenshots/tcp-1111-443.png`.

Note: a handshake with `1.1.1.1:443` **does not mean a packet reached 1.1.1.1**.
gVisor's netstack in the tab accepts the connection itself, and real traffic
only leaves when the proxy turns an HTTP request into a `fetch()`.

### 6.4 HTTPS from the guest 📐 (next)

```mermaid
sequenceDiagram
  participant A as Agent (guest)
  participant P as c2w-net-proxy<br/>HTTP proxy 192.168.127.253:80
  participant B as fetch()
  participant API as api.anthropic.com / chatgpt.com
  A->>P: CONNECT api.anthropic.com:443 (HTTPS_PROXY)
  P-->>A: TLS with the proxy's own certificate (MITM)
  A->>P: HTTP request inside TLS
  P->>B: fetch(url, {method, headers, body})
  B->>API: real TLS from the browser
  API-->>B: response (only if CORS allows)
  B-->>P: Response
  P-->>A: HTTP response inside the guest TLS
```

What the guest needs (from the qemu-wasm networking example):

| Item | Value |
|---|---|
| Proxy | `HTTPS_PROXY=http://192.168.127.253:80` (and `HTTP_PROXY`) |
| Trust | The proxy CA (sent by the stack's `readyCallback(cert)`) must be in the guest's trust store: `SSL_CERT_FILE` for Codex/OpenSSL/rustls, `NODE_EXTRA_CA_CERTS` for Claude Code (Bun) |
| Delivery | Write the cert into MEMFS (for example `/pack/rootfs/etc/ssl/proxy.crt`) **before** `main()`, and pass the env through the elfloader config/cmdline |
| DNS | Name resolution must reach the stack (`192.168.127.1`), or the proxy resolves hostnames itself (CONNECT carries the name) |
| Blocker to check | CORS on the model APIs. If they refuse cross-origin `fetch()`, the browser-only design can't reach them, and that has to be written down plainly |

---

## 7. Guest internals

| Area | Detail |
|---|---|
| Boot | SeaBIOS → multiboot → Unikraft `plat/kvm` x86_64. The kernel image base is configurable and set to `0x20000000` (patch `unikraft/0009`) so that non-PIE agent ELFs at low addresses don't overlap the kernel |
| Loader | `app-elfloader`: PIE and ET_EXEC (patch `elfloader/0004`), empty argv/envp allowed (`0001`), real errno on open (`0002`), 8 MiB app stack for Claude (`0005`), `HOME=/root` (`0006`) |
| Syscalls | `syscall_shim` binary entry (Linux numbers). Optional strace with TID prefix (`0013/0014`) |
| Processes | `posix-process`: clone/threads, execve stack fixes (`0004`, `0011`), process groups/sessions (`0005`), exe path + `/proc/self/{exe,fd}` emulation (`0015`, `0016`, `0021`) |
| Sync/signals | `posix-futex` + signal wake-ups (`0019`), epoll sigmask (`0012`), uksched termination order (`0003`) |
| Files | `vfscore` + `9pfs` over virtio-9p, auto-mounted (`AUTOMOUNT_CI_9PFS_TAG="fs1"`) as `/`. Fid-leak fixes (`0006`), unmount order (`0007`), `preadv2/pwritev2` (`0020`) |
| Console | virtio-console as `hvc0`. termios + `TCGETS2/TCSETS*2` (`0002`, `0018`), no failed writes when TX is full (`0010`) |
| Network | `uknetdev` + `virtio-net` + `lib-lwip` (IPv4, TCP MSS 1460, UDP, sockets via `posix-socket`, `sendmmsg/recvmmsg` patch `0017`). Static IP from `netdev.ip=` |
| Time | `clock_nanosleep` and console termios state (`0008`, WIP) |

### Rootfs layout (as the guest sees `/`)

```
/claude                          Claude Code 2.1.346 (Bun, glibc, ~305 MB)
/codex                           Codex 0.174.0 (Rust, static musl, ~292 MB)
/netprobe                        TCP probe (static, 44 KB)
/lib64/ld-linux-x86-64.so.2      glibc 2.44 dynamic loader (Claude)
/usr/lib/{libc,libm,libdl,libpthread,librt}.so.*   /lib -> usr/lib
/etc/{passwd,group,hosts,resolv.conf,nsswitch.conf}
/etc/ssl/{cert.pem,certs/ca-certificates.crt}
/root/.claude  /root/.codex  /tmp  /dev  /proc
```

---

## 8. Network design details

| Address | Role |
|---|---|
| `192.168.127.10/24` | Guest (`en1`), set by `netdev.ip` |
| `192.168.127.1` | Gateway and DNS, the gVisor stack in the tab |
| `192.168.127.253:80` | HTTP(S) proxy inside c2w-net-proxy (from the upstream example) 📐 |
| `localhost:9999` (WS) | QEMU ⇄ stack transport. Intercepted by MSW, never sent |

Data path buffers: `stack.js` allocates a 1 MiB + 12 B `SharedArrayBuffer` for the
proxy channel plus to/from rings, polled from both sides. The worker runs the
Go/gVisor stack compiled to WASI (`--net-listenfd`, `--certfd=3`). Certificates
arrive on fd 3 and are handed to the page via `send_cert`.

Pinned artifacts: `reproduce/web/net/SHA256SUMS`.

---

## 9. Build and release pipeline

```mermaid
flowchart LR
  V[versions.env<br/>commits · npm versions · sha256] --> K[kernel.sh<br/>unikraft+elfloader+lwip<br/>+28 patches] --> KB[out/kernel/kernel.bin]
  V --> R[rootfs.sh<br/>npm agents + glibc + skel] --> RF[out/rootfs/]
  V --> QW[qemu-wasm.sh<br/>docker, emsdk, +2 patches] --> QO[out/qemu-wasm/]
  KB & RF & QO --> B[browser.sh<br/>+ xterm, net stack, netprobe<br/>+ manifest.json] --> SITE[out/browser/]
  SITE --> SV[serve.py :8099]
  KB & RF --> T1[test.sh<br/>KVM + TCG, 10 checks]
  SV --> T2[e2e-browser.sh<br/>headless Chrome, 5 checks]
```

| Target | Time | Needs |
|---|---|---|
| `make` (kernel + rootfs) | ~10 min | gcc, make, npm |
| `make qemu-wasm` | ~1 h | docker |
| `make browser` | ~1 min | the above, npm. netprobe is skipped without a static libc |
| `make test` | ~2 min | qemu-system-x86_64, KVM |
| `make test-browser` | ~5 min | Chrome with CDP on 9333 |

---

## 10. Test strategy

| Level | Tool | What it proves | Result |
|---|---|---|---|
| Native KVM | `reproduce/test.sh kvm` | kernel + rootfs run each agent command | 5/5 ✅ |
| Browser-like TCG | `reproduce/test.sh browser` | same, with `-accel tcg`, 1 GiB, no network | 5/5 ✅ |
| Real tab | `reproduce/web/e2e-browser.sh` | the whole stack in Chrome | 4/5 (`claude -p` EPERM) 🟡 |
| Real tab, network | `netprobe` via `?net=browser` | guest TCP connect through the in-tab stack | ✅ 17 Dec |
| 📐 next | `netprobe`-style HTTPS probe, then `claude -p` / `codex exec` with a token | end-to-end API reachability | — |

Measured times in the tab (Chrome 158): `codex --version` 31 s, `claude --version`
56 s, `netprobe` ~3 s (`__agent.seconds`, counted from loader start, files served from localhost).

---

## 11. Security model

- **The tab is the sandbox.** The guest is one address space with no user/kernel
  separation inside the unikernel. Isolation comes from the browser (wasm memory
  safety, same-origin policy). The agents' own sandboxes (bubblewrap/seatbelt)
  can't run: there are no Linux namespaces.
- **No secrets are baked in.** The rootfs has no logins (`Not logged in` checks).
- **Network egress** is only `fetch()` from the page origin, governed by CORS.
  The guest can't open arbitrary sockets to the internet.
- **No TLS MITM (decision, 17 Dec).** The in-tab proxy *can* terminate the guest's
  TLS with a CA generated in the tab, but the guest does **not** trust that CA, so
  HTTPS from the guest fails verification. Trusting it would expose every token to
  the page and break the "no weakening of security mechanisms" constraint. See
  [NET-AUTH-FEASIBILITY.md](NET-AUTH-FEASIBILITY.md).
- **Ownership presentation.** MEMFS has no owners (uid 0). The loader reports uid/gid
  1000, the guest user, for `/pack/rootfs`, as the native host's 9P share does.
- **COOP/COEP** isolate the page from other origins (a requirement, not a choice).

### 11.1 Persistence ✅ (17 Dec 2026)

| State | Where | Design |
|---|---|---|
| Agent config and credentials (`/root`), user files (`/work`) | MEMFS + **IndexedDB** (`lilliput-persist`) | `reproduce/web/persist.js`: restore before QEMU starts; save changed files every 5 s, on `visibilitychange`/`pagehide` and at VM exit; `?reset=1` / "Forget saved data" wipes. Not encrypted against same-origin script (serve from a dedicated origin). |
| Large binaries | HTTP cache | Cache Storage keyed by manifest sha, so a reload skips the 590 MiB download |

---

## 12. Known issues and failure modes

| Symptom | Where | Status / cause |
|---|---|---|
| `claude -p hi` → `EPERM mkdir /tmp/claude-1000` in the tab only | QEMU 9P on Emscripten | Errno not translated. Patch `qemu-wasm/0003` exists but isn't in the published wasm build yet |
| Tab stops responding after `netprobe 10.255.255.1 12345` | net stack / main thread | **Observed 17 Dec.** No output, and the screenshot tools timed out for >2 min. Navigating away recovers. Cause not found yet (suspect: the guest's SYN retries + stack polling on the main thread) |
| First load sometimes `TypeError: Failed to fetch` in the loader | page ↔ service worker | Seen once on 17 Dec. A reload fixed it. Suspected: the MSW service worker taking control mid-load (not confirmed) |
| Status pill shows `exit null` on the local dev page | dev loader | The local copy has the exit-code line commented out. The repo loader sets it |
| 9P `fid_active_list` assertion at unmount | Unikraft 9pfs | Known fid leak, partly fixed (`0006`). In the tab it ends 3 / 5 runs *after* correct output (more often for Codex, now that its temp dirs are created) |
| Codex fresh home: SQLite WAL needs writable `MAP_SHARED` | Unikraft vfscore | Not implemented |
| Guest output appears twice in the banner | console mux | Cosmetic. Suspected: serial and hvc0 share one muxed chardev |

---

## 13. Outcome and what would come next

Done: in-tab boot of both agents (5 / 5 checks print the right output), persistence, and the in-tab filesystem fixes (`/proc/self/fd` chmod, ownership, `symlinkat`).

Ruled out by research ([NET-AUTH-FEASIBILITY.md](NET-AUTH-FEASIBILITY.md), [LIMITATIONS.md](LIMITATIONS.md)): official sign-in and model access from a standard tab. Trusting the proxy CA (the earlier roadmap items 1–2) is **dropped**, because it decrypts the agents' tokens in the page.

If the work continued:
1. **Claude Code via an Isolated Web App + Direct Sockets.** Measured to work for TLS egress, and the callback port range fits (`research/iwa-spike/`). Build the TCP forwarder, DNS over `UDPSocket`, and the callback relay.
2. **Interactive TUI**: keep the VM running and route keyboard input through xterm-pty.
3. **9P fid leak** at unmount (upstream #2032/#2033) and SQLite WAL (`MAP_SHARED`).
4. **Fix the tab hang** (§12) and add a timeout to `netprobe`.
