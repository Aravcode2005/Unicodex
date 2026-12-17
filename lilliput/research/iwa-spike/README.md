# IWA + Direct Sockets spike (17 Dec 2026, ~16:50–17:05 IST)

**Question:** can a browser-only Isolated Web App give the Lilliput guest:
- (a) raw TCP to the providers, so the guest's own TLS runs end to end with no proxy and no CORS, and
- (b) a loopback listener that receives the OAuth redirect?

No credentials were used anywhere. The Chrome profile was a throwaway in the scratchpad, separate from your normal Chrome.

## Files (read them in this order)

| File | What it is |
|---|---|
| `app/.well-known/manifest.webmanifest` | IWA manifest. The `permissions_policy` entries `direct-sockets` and `cross-origin-isolated` are what unlock the API. |
| `app/index.html`, `app/main.js` | The tests. `main.js` is commented test by test. |
| `make-clienthello.py` | Builds a real TLS ClientHello with Python's `ssl` and in-memory BIOs (no network). Output goes to `app/clienthellos.json`. |
| `serve.py` | Static server on 127.0.0.1:8471 for Chrome's developer-mode "install from URL". |
| `run-spike.mjs` | Drives Chrome over the DevTools protocol: opens the app, then an ordinary tab at `http://localhost:1455/auth/callback?code=TEST…`. |
| `probe-bind.mjs` | Finds which ports `TCPServerSocket` may bind. |
| `result-run1.json.txt` | Raw output of run 1. |

## How to reproduce

```bash
cd research/iwa-spike
python3 -I serve.py app &
google-chrome-stable --user-data-dir=/tmp/iwa-profile --remote-debugging-port=9555 \
  --no-first-run --enable-features=IsolatedWebApps,IsolatedWebAppDevMode \
  --install-isolated-web-app-from-url=http://127.0.0.1:8471 about:blank &
# app id: grep -rhoa "isolated-app://[a-z0-9]*" /tmp/iwa-profile/Default | sort -u
node run-spike.mjs 9555 isolated-app://<id>
node probe-bind.mjs 9555
```

## Results

Environment: Chrome 158.0.8127.107, Arch Linux, Wayland. The app context had `crossOriginIsolated: true` and exposed `TCPSocket`, `TCPServerSocket` and `UDPSocket`.

| Test | Result |
|---|---|
| Raw TCP to `example.com:80`, hand-written `HEAD /` | **PASS**, `HTTP/1.1 200 OK` (448 ms) |
| Real ClientHello → `api.anthropic.com:443` | **PASS**, ServerHello (0x16 / 0x02) |
| Real ClientHello → `platform.claude.com:443` | **PASS**, ServerHello |
| Real ClientHello → `chatgpt.com:443` | **PASS**, ServerHello |
| Real ClientHello → `auth.openai.com:443` | **PASS**, ServerHello |
| `TCPServerSocket('127.0.0.1', {localPort: 1455})` | **FAIL**, `InvalidAccessError: Access to the requested host or port is blocked.` |
| Bind probe | Ports 1455, 8080 and 32767 are **blocked**. Ports 32768, 40000 and auto are **OK**, on 127.0.0.1, ::1, :: and 0.0.0.0. **Rule (measured): local port ≥ 32768.** |

What this shows:
- Egress works from a browser-only app with no relay. The browser does not terminate TLS: the provider's real TLS server answered bytes we sent.
- A guest TLS client (Codex's rustls/OpenSSL, Claude Code's BoringSSL) could therefore verify the real certificates end to end.
- CORS does not apply. No `Origin` header is sent and no preflight happens.

## Callback ports of the two CLIs

| | Callback | Fits an IWA listener (≥ 32768)? |
|---|---|---|
| **Codex 0.174** | Fixed `localhost:1455/auth/callback` (binary strings and OpenAI docs) | **No.** 1455 is below 32768 and is the registered redirect. → **Codex sign-in is blocked even with an IWA.** |
| **Claude Code 2.1.346** | `127.0.0.1:<OS-assigned port>/callback`. Observed in a throwaway HOME with the browser-open command neutered: 38735, 45003, 42345, 33625. `/callback` with a bogus code and wrong state returned 400; other paths returned 404. | **Yes.** Inside the guest, lwIP assigns ephemeral ports from **49152–65535** (`liblwip/.../src/core/tcp.c:124`, `TCP_LOCAL_PORT_RANGE_START 0xc000`). The IWA can always bind the same number on the host. |

Note: Claude 2.1.346's authorize URL is `claude.ai/oauth/authorize?<45-char opaque handle>`. The redirect URI is held server-side, so it cannot be read from the URL. The CLI also prints `Paste code here if prompted`, a manual fallback we must not use. It is INFERRED that the automatic loopback redirect is used when the listener is reachable; only a real consent would prove it, and that needs a real account.

## Updated feasibility

| | Ordinary tab | IWA + Direct Sockets |
|---|---|---|
| End-to-end TLS egress | ✘ | **✔ VERIFIED** |
| CORS | ✘ blocks both | **✔ not applicable (VERIFIED: no Fetch involved)** |
| Codex OAuth callback | ✘ | **✘ port 1455 < 32768** |
| Claude OAuth callback | ✘ | **✔ plausible** (port range verified; full flow not yet run) |

## Work still needed for Claude Code (not done)

1. **Egress:** replace the c2w Fetch/MITM proxy with a forwarder. A guest TCP SYN to any IP:port goes to `new TCPSocket(ip, port)`, then bytes are piped both ways. This needs changes in our own c2w-net-proxy fork (gvisor-tap-vsock TCP forwarder with a wasm import for the dial) and in the JS worker.
2. **DNS:** answer the guest's queries through `UDPSocket` to a public resolver. Alternatively, give the guest a resolver that forwards.
3. **Inbound callback:**
   - The IWA binds the host's 127.0.0.1:<port>.
   - It connects into the guest through the gVisor stack.
   - Claude listens on the guest's *127.0.0.1*, which packets arriving on the NIC cannot reach. A small relay of our own inside the guest is needed. It would listen on 192.168.127.10:<fixed>, read the target port from a one-line preamble, connect to 127.0.0.1:<port> and pipe.
   - It also needs Unikraft multiprocess to run the relay next to the CLI.
4. **Open URL:** set `BROWSER` to a tiny helper that prints the URL with a marker. The page catches it, calls `window.open()`, and binds the listener on the port it observes.
5. **Packaging:** move the whole Lilliput page into the IWA (COOP/COEP is already required for SharedArrayBuffer, so that part fits).

Rough estimate: 1–2 days. Steps 1 and 3 carry the risk.

## Constraint check
- Browser-only: yes (no server, no native code).
- But the app must be **installed with a developer flag**. Officially, IWAs target managed ChromeOS and partners.
- Present this as a validated research path, not as the submitted architecture, unless Arav decides otherwise.

## Experiment 2: callback relay into the real Claude Code listener (17 Dec 2026, ~19:30 IST)

**Question:** can the IWA carry the OAuth redirect into Claude Code's own callback listener? No credentials: the code is fake and the state is deliberately wrong, so Claude must reject it.

**Setup:**
- `relay.html` / `relay.js`: the IWA listens on an auto-assigned high port and pipes every connection to `127.0.0.1:<Claude's port>`.
- Claude Code 2.1.346 (`auth login`, throwaway HOME, browser-open neutered) supplies the real listener.
- Driver: `run-relay.mjs`. Manifest 0.0.3 adds the `local-network-access`, `local-network` and `loopback-network` policies. The permission was granted over DevTools, standing in for the user's "Allow".

| Client | Result |
|---|---|
| `curl http://127.0.0.1:<relay>/callback?code=TEST_NOT_A_REAL_CODE&state=bogus` | **PASS.** The relay carried `GET /callback?...` (125 B) to Claude and brought back `HTTP/1.1 400 Bad Request` / `Invalid state parameter` (174 B), the same answer as calling Claude directly (`result-relay-curl.json.txt`). |
| Without the local-network permission | The onward `TCPSocket` to 127.0.0.1 failed: `InvalidAccessError: Access to local network is blocked.` |
| An **ordinary Chrome tab** navigating to the relay port | **OPEN.** The tab's connections were accepted and relayed onward (`conns: 2`), but no request bytes arrived within 15 s and the tab stayed on `about:blank`. Cause not found (guess: Chrome holds the navigation for a local-network check). |

**Meaning for Lilliput:**
- The loopback hop to `127.0.0.1` exists only in this simulation. In Lilliput, Claude runs inside the page's own guest, so the relay would hand bytes to the in-page network stack instead of dialing loopback.
- The tab→IWA-listener step is the real flow's first hop, and it is still unproven.
