# Lilliput: secure networking and OAuth feasibility (17 Dec 2026)

> **Repo paths.** Written against the development tree. In this repo, the bridge is `reproduce/web/net/dist/{stack.js,stack-worker.js}` (built from qemu-wasm `examples/networking/htdocs`), the page is `reproduce/web/`, and the Isolated Web App test is `research/iwa-spike/`. Line numbers refer to the upstream qemu-wasm sources and to container2wasm `da372f2`.

This was read-only research at first. No kernel, emulator, proxy, rootfs or auth configuration was changed. No credentials were read.
Labels: **VERIFIED** means checked in source or by a live probe today. **DOC** means quoted from official docs. **INFERRED** means reasoned from source and still needs a test. **UNKNOWN** means not checked.

---

## 0. Bottom line (updated 17 Dec 2026, evening, after the Isolated Web App test)

1. **Ordinary browser tab: both agents' sign-in and inference are impossible under the constraints.** Two independent blockers cause this, and each is enough on its own:
   - **Transport.** A normal web page has no API that sends raw TCP. Fetch makes the *browser* do the TLS, so an unmodified native TLS client in the guest can only get out through one of two routes:
     - TLS termination in the page (MITM). That is forbidden, and the provider terms forbid intermediating tokens.
     - A relay server. That is a tunnel.
   - **Provider CORS (VERIFIED).** These endpoints reject a localhost origin with `Disallowed CORS origin`, and working around CORS is itself forbidden:
     - Codex: `chatgpt.com/backend-api/codex/responses`.
     - Claude: `platform.claude.com/v1/oauth/token` and `api.anthropic.com/api/oauth/profile`.
2. **Isolated Web App + Direct Sockets: tested (§6, `research/iwa-spike/`).**
   - Raw TCP from a browser-only app works. Real TLS ClientHellos to `api.anthropic.com`, `platform.claude.com`, `chatgpt.com` and `auth.openai.com` all got real ServerHellos. TLS stays end to end and CORS does not apply. **Both blockers are removed.**
   - Chrome allows `TCPServerSocket` only on ports **≥ 32768**. **Codex's** registered callback, `localhost:1455`, therefore cannot be received. **Codex sign-in stays impossible even there.**
   - **Claude Code's** callback is an OS-assigned port on `127.0.0.1` (observed). In the guest, lwIP ephemeral ports are 49152–65535, so the app *can* bind the same number. **Claude Code sign-in works this way.** Built on 18 Dec; what was verified is in [LIMITATIONS §2.1](LIMITATIONS.md): [`oauth-app/`](../oauth-app/).
   - IWAs are officially limited to managed ChromeOS and development partners, plus a developer-mode flag on desktop. Whether that counts as "browser-accessible" is a judgment call, and the docs say so openly.

---

## 1. Root cause analysis

### 1.1 Where TLS terminates (VERIFIED in source)

Upstream `ktock/container2wasm@da372f2`, `extras/c2w-net-proxy/main.go`. The bytes on disk match `site-network/c2w-net-proxy.wasm.gzip` (`cmp` identical to the qemu-wasm example build).

| Line | What happens |
|---|---|
| 36, 446-452 | A gVisor (gvisor-tap-vsock) netstack. The proxy listens **only** on `192.168.127.253:80` and `:443` (`GatewayVirtualIPs`). |
| 391-436 | At each start it generates a self-signed **CA** (`IsCA: true`, P-256, 1 year, no name constraints). The private key lives in the proxy's wasm memory. The CA cert goes to `-certfd`. |
| 38-80, 82-118 | `CONNECT host:443` → returns `200` → hijacks the connection → `generateCert(host)` mints a leaf for *any* hostname, signed by that CA → `ServeTLS` inside the tunnel. **Guest TLS ends here.** |
| 70-72, 466-468 | `TLSNextProto` is empty, so the inner server is HTTP/1.1 only. |
| 207-341 | `doHttpRoundTrip`: the decrypted request (method, all headers including `Authorization`, the body) is turned into JSON and passed to JS through `http_send` / `http_writebody`. |

**Why it generates certificates:** Fetch accepts a URL, headers and a body. It does not accept TLS records. To turn an HTTPS request from the guest into a Fetch call, the proxy has to decrypt it.

**What the proxy, and so the page's JS heap, can see:** the full plaintext of every HTTPS exchange. That includes OAuth authorization codes, PKCE verifiers, access tokens, refresh tokens, `Authorization: Bearer` headers, prompts and code.

**Effect on the CLIs' security guarantees:** both CLIs expect that only the real provider can read their TLS traffic. The proxy CA also has no name constraints, so trusting it lets the page impersonate any host.

**Current page behaviour (VERIFIED):** `site-network/index.html:336` receives the CA in a callback (`(cert) => {...}`) and throws it away. It is never written into the guest trust store. That is why N12-B fails with `x509: certificate signed by unknown authority`. That failure is the **correct, secure outcome**, not a bug to fix.

### 1.2 Browser-side behaviour of the bridge (VERIFIED in `htdocs/stack.js`; the deployed `site-network/dist/stack.js` bundle has the same `arrayBuffer()` calls)

| Location | Behaviour | Consequence |
|---|---|---|
| `stack.js:384` | `mode:"cors"`, `credentials:"omit"` | The browser enforces the destination's CORS policy. The guest's requests carry the page's `Origin`. |
| `stack.js:385-387` | The guest `User-Agent` is deleted | The CLIs' User-Agent never reaches the provider. Fetch also strips other forbidden headers (Cookie, Host, Connection and so on). |
| `stack.js:408-424` | The request body is buffered until EOF | Fine for JSON POSTs. Rules out request-side streaming. |
| `stack.js:428` | `resp.arrayBuffer()` | **The whole response body is buffered** before anything reaches the guest. |
| `stack.js:440-456` | `connObj.response` (status and headers) is set only *after* `arrayBuffer()` resolves | **Even the status line is delayed** until the body is complete. An SSE stream delivers nothing until the server closes it. |
| `stack.js:476-491` | When `!resp.ok`, the body is never read and stays `Uint8Array(0)` | **Error bodies for 4xx/5xx are dropped.** OAuth `invalid_grant`, 401 and 429 JSON bodies never reach the CLI. |
| `stack.js:432-438` | `content-length` is rewritten and `content-encoding` removed | Needed because Fetch decompresses. Correct only after full buffering. |
| default `redirect:"follow"` | Redirects are followed inside the browser | The guest never sees a 3xx. |
| `main.go:150-175` | Headers are joined/split as `map[string]string` | Repeated headers such as `Set-Cookie` collapse. JS cannot read `Set-Cookie` anyway. |

### 1.3 The OAuth callback cannot cross the boundary (INFERRED from flow, VERIFIED strings)

- **Codex** (strings in the 0.174.0 binary): issuer `https://auth.openai.com`, client `app_EMoamEEZ73f0CkXaXp7hrann`, `/auth/callback`, port `1455`. The docs say the default callback is `localhost:1455` (DOC).
- **Claude Code** (strings in 2.1.346): `claude.com/cai/oauth/authorize`, token `https://platform.claude.com/v1/oauth/token`, `code_challenge_method` (PKCE), `/oauth/callback`, `platform.claude.com/oauth/code/callback`. That last one is the manual code-paste fallback, which is forbidden. Claude Code also contains `/oauth/device_authorization` (forbidden).

The redirect to `http://localhost:PORT/...` happens in the **host browser**. The CLI listens on loopback **inside the guest's lwIP**. Nothing on the host listens on that port, so the navigation fails. Nothing in an ordinary page can accept that navigation, unless the page itself is served from that exact origin (§5.3).

---

## 2. Browser transports

| API | Arbitrary TCP bytes? | Who runs TLS | Needs a server you operate? | Use for native TLS clients |
|---|---|---|---|---|
| Fetch / XHR / EventSource | No (HTTP semantics only) | The browser | No | Only through MITM (forbidden) and subject to CORS |
| Service Worker | No. It intercepts only requests from its own origin's pages | n/a | No | Useful only for catching navigations to its *own* origin (§5.3) |
| WebSocket | No. Framed protocol to a WS server | The browser (wss) | **Yes**, a WS→TCP relay (websockify/Wisp-style) | End-to-end guest TLS through the relay. The relay is a tunnel. |
| WebTransport | No. HTTP/3 sessions to a WT server | The browser (QUIC) | **Yes**, an HTTP/3 relay | Same as WebSocket |
| WebRTC DataChannel | No. SCTP over DTLS to a peer | The browser (DTLS) | **Yes**, a peer/relay (plus STUN/TURN) | Same as WebSocket |
| **Direct Sockets** (`TCPSocket`, `UDPSocket`, `TCPServerSocket`) | **Yes** | **The guest** (end to end) | No | **IWA only** (DOC: "restricted to Isolated Web Apps") |
| WASM networking (WASI sockets, Emscripten sockets) | Only on top of one of the APIs above | n/a | Same as the API underneath | Adds nothing new in a browser |

**Conclusion A:** in a normal tab, end-to-end TLS is possible **only** with an external relay (WS/WT/WebRTC). That relay is a tunnel, which the constraints exclude. Without a relay, every option terminates TLS in the page. **End-to-end TLS with no relay and no IWA cannot be done.** This is a fact about the web platform, not about this implementation.

---

## 3. CORS evidence (VERIFIED today with credential-free `OPTIONS` preflights, `Origin: http://localhost:8103`)

| Endpoint (from the binary's strings) | Purpose | Result |
|---|---|---|
| `POST auth.openai.com/oauth/token` | Codex code→token exchange and refresh | **200, `ACAO: *`** |
| `POST chatgpt.com/backend-api/codex/responses` | Codex ChatGPT-plan inference | **400 `Disallowed CORS origin`**. With `Origin: https://chatgpt.com` it returns 200, so the endpoint uses an allowlist. |
| `GET chatgpt.com/backend-api/wham/usage` | Codex usage | **400** (no ACAO) |
| `POST api.openai.com/v1/responses` | API-key inference (excluded by the constraints) | 200, `*` |
| `POST platform.claude.com/v1/oauth/token` | Claude code→token exchange and refresh | **400 `Disallowed CORS origin`**, also when `anthropic-dangerous-direct-browser-access` is present |
| `GET api.anthropic.com/api/oauth/profile` | Claude post-login profile | **400**, also with that header |
| `POST api.anthropic.com/v1/messages` with Claude Code's headers (`authorization, anthropic-beta, anthropic-version, content-type, x-app`) | Inference | **400** |
| The same, plus `anthropic-dangerous-direct-browser-access` | Inference | **200, `*`** |

Notes on this table:
- **N12-C was partly misleading.** `/v1/messages` *does* allow browsers, but only when the request opts in with `anthropic-dangerous-direct-browser-access`. That header is sent by the Anthropic SDK in browser mode (`dangerouslyAllowBrowser`). Claude Code running under Bun almost certainly does not send it (INFERRED; the string is in the binary as part of the bundled SDK). Adding it in the proxy would change the official client's requests.
- This does not unblock login either way, because the token and profile endpoints reject the origin outright.
- **Codex token exchange is open, but subscription inference is blocked.**

---

## 4. Provider policy (DOC)

**Anthropic** (`code.claude.com/docs/en/legal-and-compliance`):
- OAuth is "intended exclusively for purchasers of Claude Free, Pro, Max, Ultra, Team, and Enterprise subscription plans".
- It does **not** prevent "an end user from signing in to the unmodified Claude Code binary with their own Claude subscription". The goal (your own subscription, official binary) is allowed.
- "developers may not collect, store, or intermediate Claude.ai credentials or session tokens". Any MITM or relay that *sees plaintext* intermediates tokens and conflicts with this.
- An end-to-end TLS relay sees only ciphertext. In policy terms that is weaker interference, but it is still a tunnel under the assignment.
- Headless use is documented only through `claude setup-token` / `CLAUDE_CODE_OAUTH_TOKEN`, which is token copying and forbidden here.
- Nothing documents a browser-hosted execution environment for Claude Code. **UNKNOWN / unsupported.**

**OpenAI** (`developers.openai.com/codex/auth`, which redirects to `learn.chatgpt.com/docs/auth`):
- The default callback is `localhost:1455`.
- For remote or headless use the docs recommend **device code** (forbidden), **copying `auth.json`** (forbidden), or **SSH `-L 1455` forwarding** (a tunnel, forbidden).
- `cli_auth_credentials_store = file | keyring | auto | ephemeral` (summary-sourced; verify the exact wording).
- No documented browser-hosted integration. The Codex app-server exposes a "Sign in with ChatGPT" flow to IDE hosts, but it uses the same loopback redirect and the same `chatgpt.com/backend-api` inference. It does not avoid either blocker (INFERRED; the strings `CODEX_APP_SERVER_CHATGPT_BASE_URL` and `chatgpt.com/oauth/codex/client.json` are present).

Technical feasibility and policy separate as follows. Both blockers are policy-backed, not bugs: browser CORS is a security mechanism, and the endpoint allowlists are provider decisions. No engineering inside the page can legitimately remove them.

---

## 5. Architecture feasibility matrix

✔ = meets the constraint · ✘ = violates it · ? = unverified · ⚠ = requires approval

| # | Architecture | Browser-only | Unmodified CLI | End-to-end TLS | Browser security | Official OAuth | Provider policy | Streaming | Persistence | Extra infra |
|---|---|---|---|---|---|---|---|---|---|---|
| A | **Current**: c2w MITM proxy + Fetch | ✔ | ✔ | ✘ (proxy CA must be trusted) | ✔ (CORS enforced) | ✘ (callback, Claude token CORS) | ✘ (intermediates tokens) | ✘ today, fixable (§7) | separate (§8) | none |
| B | A plus the proxy CA injected into the guest | ✔ | ✔ | ✘ **forbidden** | ✔ | ✘ CORS still blocks Claude token and Codex inference | ✘ | fixable | — | none |
| C | WebSocket/WebTransport → TCP relay (Wisp/websockify), guest does its own TLS | ✘ (needs a server) | ✔ | ✔ | ✔ | callback still unsolved (§5.3) | ✔-ish (ciphertext only) | ✔ | — | **relay server = tunnel** ⚠ |
| D | **IWA + Direct Sockets** (measured: TLS egress ✔; listener only on ports ≥ 32768, so Codex ✘ and Claude ✔ in principle) (`TCPSocket` for egress, `UDPSocket`/DoH for DNS, `TCPServerSocket` on 127.0.0.1:1455 / Claude's port for the callback) | ✔ (no server) but an *installed* IWA, not a tab | ✔ | ✔ | ✔ (sanctioned high-trust API) | ✔ (real loopback redirect, PKCE, consent in the real browser) | ✔ (end-user, own subscription, official binary) | ✔ (raw bytes) | ✔ (IWA origin storage) | none; IWA install via dev-mode flag/policy ⚠ |
| E | Ordinary tab + browser extension or native messaging | ✘ (native messaging = companion) | — | — | — | — | — | — | — | ✘ |
| F | API keys / device code / `setup-token` / copied `auth.json` | ✔ | ✔ | n/a | ✔ | ✘ **forbidden** | ✔ | — | — | — |

### 5.1 Codex
- **Ordinary tab: INFEASIBLE.** The authorize navigation works. The token exchange is CORS-open but only reachable through MITM (B, forbidden). Inference at `chatgpt.com/backend-api/codex/responses` is **CORS-blocked (VERIFIED)**. Codex 0.174 also contains `responses_websocket(s)`; Fetch cannot carry WebSocket upgrades at all (INFERRED: if that feature is on, even MITM fails).
- **IWA (D): blocked (MEASURED).** End-to-end TLS works, but Chrome lets `TCPServerSocket` bind only ports ≥ 32768. Codex's registered redirect is `localhost:1455`, so the callback cannot be received.

### 5.2 Claude Code
- **Ordinary tab: INFEASIBLE.** The token exchange `platform.claude.com/v1/oauth/token` and the profile call are **CORS-blocked (VERIFIED)**. `/v1/messages` passes only with a header the CLI does not send. Policy forbids intermediating tokens.
- **IWA (D): technically feasible (MEASURED: TLS egress; port range fits).** Claude listens on an OS-assigned port. In the guest that is 49152–65535 (lwIP), which the IWA may bind on the host. Not built; whether Anthropic's server redirects to the loopback port (rather than the paste-code page) can only be proven with a real sign-in.
- Policy: compatible. The user signs in to the unmodified binary with their own subscription, and no third party sees tokens.

### 5.3 The loopback callback without IWA (for completeness)
A Service Worker registered on the origin `http://localhost:1455` would catch the redirect navigation, even with no server running (offline handling), and could pass the code into the guest. Limits:
- It works only for a fixed port (Codex, not Claude).
- It requires the app itself to be served from `localhost:1455`.
- The code would then need a guest-side relay from the NIC IP to 127.0.0.1.
- It solves only the callback. Blockers 1 and 2 remain.

**Not worth building for the deadline.**

---

## 6. IWA / Direct Sockets: measured results

Code and full results: `research/iwa-spike/` (Chrome 158, Arch Linux, developer-mode IWA, throwaway profile, no credentials).

| Test | Result |
|---|---|
| App context | `crossOriginIsolated: true`; `TCPSocket`, `TCPServerSocket` and `UDPSocket` exposed |
| Raw TCP `example.com:80` + hand-written HTTP | PASS, `HTTP/1.1 200 OK` |
| Real ClientHello to api.anthropic.com, platform.claude.com, chatgpt.com, auth.openai.com (443) | PASS ×4, real ServerHello (0x16/0x02) |
| `TCPServerSocket` on 127.0.0.1:1455 | FAIL, `InvalidAccessError: Access to the requested host or port is blocked.` |
| Bind probe | ports 1455, 8080 and 32767 blocked; 32768, 40000 and auto OK, on 127.0.0.1, ::1, ::, 0.0.0.0 → **rule: ≥ 32768** |
| Callback relay: IWA listener → `TCPSocket` → real Claude Code listener (curl as client) | PASS: Claude's own `400 Invalid state parameter` came back through the relay. With an ordinary tab as client: connections accepted, but no bytes in 15 s (OPEN) |
| Claude Code 2.1.346 `auth login` (throwaway HOME, browser-open neutered) | listens on `127.0.0.1:<OS-assigned port>`; `/callback` → 400 on a bogus code, other paths → 404. Authorize URL is an opaque server-side handle (`?<45 chars>`) |

Documentation: Direct Sockets is "restricted to Isolated Web Apps". The initial IWA release targets "Chrome Enterprise administered ChromeOS devices and select development partners", with a dev-mode flag for development.

---

## 7. Streaming (verified buffering layers, plus one inferred layer; NOT fixed)

Path: `Response.body` → `stack.js` (main thread) → SAB/`Atomics` → `stack-worker.js` → Go `doHttpRoundTrip` → `net/http` server → gVisor TCP → virtio-net → lwIP → CLI.

| Layer | Buffers? | Evidence |
|---|---|---|
| JS: `resp.arrayBuffer()` | **Yes, the full body** | VERIFIED `stack.js:428` |
| JS: status and headers published after the body | **Yes** | VERIFIED `stack.js:440-456` |
| JS: error bodies dropped | n/a (data loss) | VERIFIED `stack.js:476-491` |
| Worker ↔ Go: `http_isreadable` poll every 10 ms, then 4 KiB `http_readbody` chunks | No (adds latency only) | VERIFIED `main.go:271-325` |
| Go: `handleHTTP` → `io.Copy(w, resp.Body)` without `http.Flusher` | **Probably yes**: `net/http`'s response bufio holds small writes until the buffer fills or the handler returns | INFERRED `main.go:343-354` |
| Proxy wasm: the tunnel's TLS server | No | — |

**Fix (our own code, not the CLIs):**
- Read `resp.body.getReader()` incrementally.
- Publish headers when the response arrives.
- Forward error bodies.
- In Go, flush after each chunk: wrap the copy and call `w.(http.Flusher).Flush()`.

This matters only for paths C/D if they reuse the bridge. Under D the guest owns TLS and the Fetch bridge is bypassed entirely.

**Credential-free experiment S1 (plain HTTP, no provider):**
1. Run a host SSE fixture on `localhost:8790/sse`. It sends `Access-Control-Allow-Origin: *` and emits `data: <ms timestamp>\n\n` every 500 ms for 10 s, then closes.
2. In the guest: `httpprobe` (or a small variant that timestamps each `recv`) sends `GET http://localhost:8790/sse` in absolute form through `192.168.127.253:80`.
3. Predicted on the current bridge: first byte at about 10 s, then everything at once. With the JS fix only: chunks arrive in roughly 4 KiB groups or at close (the Go bufio layer). With JS and Go fixes: about 500 ms cadence. Each result confirms or rules out one layer.

---

## 8. Persistence (IMPLEMENTED 17 Dec 2026: `reproduce/web/persist.js`)

Before: `agents-loader.js` rebuilt the guest filesystem in Emscripten MEMFS on every load, so nothing survived a refresh.

The QEMU-wasm build has no IDBFS, and rebuilding it is not needed. `persist.js` does what IDBFS does:
- **Restore:** before boot, the guest's `/root` (both agents' config and, once signed in, their credential files) and `/work` are restored from this origin's IndexedDB.
- **Save:** while the VM runs, changed files are written back every 5 s, when the tab is hidden, and when QEMU exits.
- **Erase:** "Forget saved data" (or `?reset=1`) deletes everything.
- **Evidence:** run 1 of `claude -p hi` wrote its session; after a page reload, run 2 restored it (`[persist] restored 14 entries`) and added its own session next to it.

| Option | Verdict |
|---|---|
| JS IDBFS-equivalent (shipped) | Works with the existing build; whole-file granularity; a file captured mid-write is replaced by the next save |
| Emscripten IDBFS | Needs a QEMU-wasm relink (`-lidbfs.js`) |
| OPFS (WasmFS / sync access handles) or a virtio-blk image in OPFS | Better integrity; needs a QEMU-wasm rebuild or a block backend: future work |

Security: storage is per origin and is not encrypted against same-origin script. Serve Lilliput from its own origin with no third-party scripts. `navigator.storage.persist()` is requested to reduce eviction.

---

## 9. Outcome (what was done with this research)

- Shipped: persistence (§8); in-tab fixes so Claude Code reaches its login check (`/proc/self/fd` chmod, file ownership, Emscripten `symlinkat`); documentation of every limit (`docs/LIMITATIONS.md`).
- Built on 18 Dec, after this study: the IWA path for Claude Code (§6). See [`oauth-app/`](../oauth-app/).
- Not done: streaming fix (§7). It only matters once the guest can reach the model APIs.

---

## 10. Credential-free experiments

| ID | Question | Method | Pass criterion |
|---|---|---|---|
| **E1** ⚠ | Can a dev-mode IWA on this Arch Chrome open a raw TCP socket? | Minimal IWA (manifest with `direct-sockets`): `new TCPSocket('example.com', 443)`, write a TLS ClientHello, read the ServerHello. Then bind `new TCPServerSocket('127.0.0.1', {localPort: 1455})` and open `http://localhost:1455/x` in a tab. | Bytes come back. The listener accepts the navigation. |
| E2 | Does unmodified `tlsprobe` pass with **normal** verification over Direct Sockets? | E1's IWA hosting the existing page, with the c2w TCP path dialing through `TCPSocket` and no MITM | `[PASS] HTTPS request` against the real certificate |
| E3 | What redirect URI and port does each CLI use? | In native QEMU, run `codex login` / `claude` `/login`. **Stop at the printed URL; do not open or consent.** Record only the `redirect_uri` and whether the port is fixed. | URL captured; no tokens created |
| S1 | Where does streaming buffer? | §7 | Per-layer timing |
| P1 | Does IDBFS persistence survive a refresh? | Write `/root/.codex/probe.txt`, `syncfs`, reload, read it back | File present after reload |
| C1 | Re-check CORS on any further endpoint E3 reveals | `curl -X OPTIONS` as in §3 | Documented |

---

## Sources
- Proxy: https://github.com/ktock/container2wasm/blob/da372f28342f73be1857e1ab5f67eae56280b021/extras/c2w-net-proxy/main.go
- Bridge: `browser/qemu-wasm-src/examples/networking/htdocs/{stack.js,stack-worker.js}`; loader: `browser/runtime/site-network/{index.html,agents-loader.js}`
- Direct Sockets: https://developer.chrome.com/docs/iwa/direct-sockets ; IWA: https://developer.chrome.com/docs/iwa/introduction
- Claude Code: https://code.claude.com/docs/en/legal-and-compliance ; https://code.claude.com/docs/en/authentication
- Codex: https://developers.openai.com/codex/auth (→ https://learn.chatgpt.com/docs/auth)
- OAuth for native apps (loopback redirect): RFC 8252 §7.3; PKCE: RFC 7636
