# Official Claude Code sign-in, inside the browser tab

The normal Lilliput page is a website, and a website can't open TCP connections. This folder packages the same VM as a Chrome **Isolated Web App** (IWA), which can. Claude Code runs unmodified in the tab, does its own TLS, and completes its own browser OAuth flow.

No API key, device code, pasted code, tunnel, relay server or backend VM.

## Run it

```sh
make && make qemu-wasm && make browser   # once, see ../README.md
make oauth-app                           # needs go, node, gcc · ~10 s
oauth-app/lilliput.sh login              # opens Chrome; click "Open sign-in page", approve
oauth-app/lilliput.sh status             # claude auth status, after the sign-in
oauth-app/lilliput.sh claude             # interactive Claude Code
oauth-app/lilliput.sh ask "your prompt"  # one prompt, with Bash, Write and Read allowed
oauth-app/lilliput.sh shell              # interactive bash
oauth-app/lilliput.sh stop
```

The launcher uses its own Chrome profile in `~/.local/share/lilliput`, so your normal browser is untouched and the sign-in survives restarts. After a rebuild it starts with a fresh profile, so sign in again. Run one VM at a time: each needs about 3 GB of RAM. The sign-in link takes one to two minutes to appear, because the CPU is emulated.

## How the sign-in travels

```text
 OUT  Claude Code ── CONNECT host:443 ──► in-tab proxy ──► TCPSocket ──► claude.ai / api.anthropic.com
                     (Claude Code's own TLS, end to end; the proxy copies bytes it cannot read)

 IN   claude.ai redirect ──► 127.0.0.1:<port> ──► TCPServerSocket in the app ──► in-tab network stack
                          ──► /lilliput-helper in the guest ──► Claude Code's own listener
```

1. Claude Code listens on a random loopback port in the guest and asks the system browser (`$BROWSER`) to open its sign-in link, which redirects to `http://localhost:<port>/callback`. In the guest that browser is `/lilliput-open`, which hands the link to the page.
2. The app binds the **same** port on the host's `127.0.0.1`. Only then does the button appear, so a redirect can't get lost.
3. You sign in on claude.ai in an ordinary tab. The redirect is copied byte for byte to Claude Code, which checks `state` and exchanges the code itself.

| File | What it does |
|---|---|
| `app/` | the page: terminal, sign-in button (`oauth.js`), Trusted Types policy (`tt.js`) |
| `bridge/direct.js` | Direct Sockets: outgoing `TCPSocket`, incoming `TCPServerSocket` |
| `proxy/main.go` | fork of container2wasm's `c2w-net-proxy`: `CONNECT` is a raw byte pipe, plus the inbound path |
| `helper/lilliput-helper.c` | runs in the guest: starts the agent, acts as its `$BROWSER`, relays the callback |
| `bundle.mjs` | signs the app with a key made on your machine (`out/oauth-app/signing-key.pem`, never commit it) |
| `test/` | types into the real tab in headless Chrome and takes screenshots |

## Limits

- **Claude Code prints a second link, for when no browser opens.** It ends on a page with a code to paste, which this project doesn't rely on. Clicking it in the terminal opens the automatic link instead; copying it by hand does not.
- **It is not a plain website.** Chrome installs Isolated Web Apps through enterprise policy or a developer flag. `lilliput.sh` uses the flag, on its own profile.
- **Codex can't sign in this way.** Its redirect is fixed to port 1455, and Chrome lets an app listen only on ports from 32768.
- **Programs outside bash don't start from bash.** The unikernel has no `fork()`, so `ls` answers `fork: Operation not supported`. Bash builtins, loops, arithmetic and redirects work. Claude Code's own Bash and Write tools work, signed in, in the tab.
- **Slow.** Everything runs on an emulated CPU: a short signed-in prompt takes minutes.
- The bundle contains the official Claude Code binary. Build it yourself; don't redistribute it.

## Keyboard input: two bugs worth knowing

1. **The first key froze QEMU.** `xterm-pty` waits for input even on a non-blocking terminal, and this libc's `readv()` calls `read()` until its buffer is full. So QEMU read one key, then waited for 4095 more. Fixed in [`fix-out-js.py`](../reproduce/web/fix-out-js.py).
2. **Typed text stayed invisible until Enter.** The kernel's console still said "input ready" after the last key was read. GNU readline checks that before it redraws, so it kept waiting for more. Fixed in [patch 0030](../reproduce/patches/unikraft): a key now shows up in 5 ms (median).

```sh
oauth-app/test/test-chrome.sh start
node oauth-app/test/ui-test.mjs 9561 /tmp bash 35   # echo, backspace, arrows, history, Ctrl-C
node oauth-app/test/ui-test.mjs 9561 /tmp latency 30    # ms from key to screen
oauth-app/test/test-chrome.sh stop
```

## Credits

`bridge/` (except `direct.js`) and `proxy/` are modified copies of the networking example in [ktock/qemu-wasm](https://github.com/ktock/qemu-wasm) and of `c2w-net-proxy` from [container2wasm](https://github.com/container2wasm/container2wasm), both by ktock and under the Apache License 2.0.
