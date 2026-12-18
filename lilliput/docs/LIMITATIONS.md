# Lilliput: limitations and their causes

Status at submission, 18 Dec 2026. Every item says what the limit is, why it exists, how we know, and whether it can be fixed within the challenge's constraints. Labels: **Hard limit** means it cannot be done within the constraints. **Not done** means it is possible but out of time. **Known bug** means a defect in our code or its dependencies.

## 1. Hard limits (the constraints make them impossible)

### 1.1 Official sign-in and authenticated use cannot work from an ordinary website: both agents

- **What:** neither CLI can finish its official OAuth sign-in, and neither can reach the model, when the VM runs in a normal web page.
- **Why, transport:**
  - A web page has no API that opens a raw TCP connection to the internet.
  - The guest's network traffic can only leave through Fetch, and with Fetch the *browser* does the TLS.
  - An unmodified CLI does its own TLS, so its traffic can only get out in two ways:
    - Decrypted inside the page by a proxy that issues its own certificates. The page would see every token, which is forbidden ("no bypassing or weakening of security mechanisms"). Anthropic's terms also forbid intermediating Claude credentials.
    - Through a relay server. That is a tunnel.
- **Why, provider policy:** the endpoints each subscription flow needs reject requests from a browser origin. Checked with credential-free CORS preflights:
  - `chatgpt.com/backend-api/codex/responses` (Codex inference): `Disallowed CORS origin`.
  - `platform.claude.com/v1/oauth/token` and `api.anthropic.com/api/oauth/profile` (Claude sign-in): `Disallowed CORS origin`.
- **Evidence:** [`NET-AUTH-FEASIBILITY.md`](NET-AUTH-FEASIBILITY.md) §1–§4 (source references, preflight table, policy quotes).
- **Consequence:** the in-browser network stack is kept for plain HTTP and for connectivity tests. Its TLS-terminating mode is deliberately **not** trusted by the guest: the proxy's CA is never installed, so HTTPS from the guest fails certificate verification. That is the correct, secure outcome.

### 1.2 Codex sign-in is impossible even with Chrome's Isolated Web Apps

- **What:** the one browser technology with raw sockets (Direct Sockets, Isolated Web Apps only) still cannot receive Codex's sign-in redirect.
- **Why:** Codex's redirect URI is registered as `http://localhost:1455/auth/callback`. Chrome lets an Isolated Web App listen only on ports ≥ 32768.
- **Evidence:** `research/iwa-spike/` (`InvalidAccessError` on 1455; ports from 32768 up bind).

### 1.3 Agent sandboxes are not available

- Both agents' command sandboxes need Linux namespaces (bubblewrap, Landlock or seccomp). A unikernel has no namespaces. The VM, and the browser tab around it, is the isolation boundary.

## 2. Possible but not built (out of time)

### 2.1 Claude Code sign-in through an Isolated Web App: built

- **State:** built. Source, data path and instructions: [`oauth-app/`](../oauth-app/).
- **Verified on 18 Dec 2026 with a real account:** the sign-in link opened in an ordinary tab, the provider's redirect came back to `http://localhost:<port>/callback`, reached Claude Code's own listener in the guest, and Claude Code printed `Login successful.` No code was shown or pasted. The tab ended on Anthropic's "Sign in successful" page. An earlier sign-in on the same day was still valid after a fresh boot.
- **Condition:** the page must be installed as an Isolated Web App. Those are officially for managed devices and development partners; on desktop Chrome they need a developer flag. Whether that still counts as "browser-accessible" is a judgment call, and we say so openly.
- **The earlier open question is settled:** Claude Code 2.1.346 has two sign-in links. The one it *prints* ends on a paste-a-code page. The one it gives to the system browser (`$BROWSER`) has `redirect_uri=http://localhost:<port>/callback`. The app uses the second one.
- **The earlier "connections arrive but no bytes do" result** was not a Direct Sockets problem. Chrome was waiting for the desktop keyring; `--password-store=basic` on the app's own profile avoids it.
- **Speed:** the sign-in link takes one to two minutes or more to appear, and a short signed-in prompt took 7 to 9 minutes, because the CPU is emulated.

### 2.2 Streaming through the in-browser proxy

- The Fetch bridge waits for the whole response body (`resp.arrayBuffer()`), holds back the status line until then, and drops error bodies (4xx/5xx). The Go proxy probably buffers small writes too.
- It is fixable in our code, but it only matters once the guest can reach the model APIs (see 1.1).

### 2.3 Interactive use in the tab

- An interactive bash session works in the tab (echo, editing, history, Ctrl-C). Claude Code's full-screen TUI renders and takes typing on KVM; in the tab it has not been verified.
- **No `fork()`:** the unikernel has one address space. `vfork`/`posix_spawn` work, so Claude Code can start bash, but bash can't start external programs (`ls: fork: Operation not supported`). Builtins work.

### 2.4 From-scratch QEMU-wasm rebuild

- The published WebAssembly build was made incrementally (POPCNT fix and the 9P errno patch). A clean `make qemu-wasm` with all patches has not been rerun.
- The `symlinkat` fix is a post-build step (`reproduce/web/fix-out-js.py`) that `browser.sh` applies.

## 3. Persistence: what it does and does not guarantee

Implemented in `reproduce/web/persist.js`. The guest's `/root` and `/work` are kept in the origin's IndexedDB and restored before each boot.

- **Granularity:** whole files, saved every 5 s, when the tab is hidden, and at VM exit. A file being written at the instant of a save can be stored half-written. The next save replaces it. Closing the tab within 5 s of a write can lose that write.
- **Security:**
  - Data never leaves the browser profile.
  - IndexedDB is **not encrypted** against other scripts on the same origin. Serve Lilliput from its own origin with no third-party scripts.
  - Once a login exists, the agents' own credential files (`~/.claude/.credentials.json`, `~/.codex/auth.json`) would be stored there too, which is what "authentication persists across refresh" requires.
  - "Forget saved data" (`?reset=1`) deletes everything.
- **Quota/eviction:** `navigator.storage.persist()` is requested. If the browser refuses, storage can be evicted under disk pressure.

## 4. Known bugs

| Bug | Effect | State |
|---|---|---|
| 9P fid leak at unmount (Unikraft) | Occasionally a run ends "exit dirty" after correct output | Upstream fixes open (unikraft #2032/#2033); patch 0026 removes one more cause; still intermittent (1 of 20 test runs) |
| SQLite WAL needs writable `MAP_SHARED` mmap | Codex on a fresh home falls back or fails on its state DB under Unikraft | Kernel work not finished; documented in the Unicodex README |
| Codex "failed to clean up stale arg0 temp dirs" warning | A harmless warning when a previous run's temp dir was restored from persistence | Cosmetic |

## 5. What does work (for contrast)

- Both official, unmodified CLIs (Claude Code 2.1.346, Codex 0.174.0) boot on a 1.1 MB Unikraft kernel in QEMU compiled to WebAssembly, inside a normal Chrome tab, with no server-side execution.
- In the tab, both reach their own authentication checks (`Not logged in`). As an Isolated Web App, Claude Code completes its official sign-in.
- Configuration and user files persist across refreshes.
- Guest TCP/IP in the tab (virtio-net, lwIP, in-browser gVisor stack) with HTTP through Fetch.
- A reproducible build from public sources, plus 15 upstream Unikraft/elfloader PRs from this work.
