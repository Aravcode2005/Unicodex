# Milestone, 17 Dec 2026: TCP connectivity from inside the browser tab

The unikernel now opens a **TCP connection from inside a browser tab**. There
is no host daemon, no tunnel and no backend VM. The guest's `connect()` goes
through the virtio-net card to the in-browser network stack and finishes the
TCP handshake there.

```
[NET] Starting network probe
[PASS] Socket created: fd=3
[NET] Connecting to 192.168.127.1:80
[PASS] TCP connection established!
[PASS] Network probe completed
```

![netprobe in the tab](../assets/screenshots/tcp-gateway.png)

| Probe (Chrome 158, 17 Dec ~14:20 IST) | Result |
|---|---|
| `netprobe 192.168.127.1 80` (gateway) | ✅ PASS, 3 of 3 runs |
| `netprobe 1.1.1.1 443` | ✅ PASS (handshake with the in-tab stack, not with 1.1.1.1 itself) |
| `netprobe 10.255.255.1 12345` | ⚠️ tab hung, no output. Navigating away recovered it. Under investigation |

Probe: [`tools/netprobe/netprobe.c`](../tools/netprobe/netprobe.c), run with
`index.html?net=browser&cmd=/netprobe%20<IP>%20<PORT>`.

## The path a packet takes

```
guest (Unikraft lwIP, 192.168.127.10)
  → virtio-net-pci            (QEMU-wasm, -netdev socket)
  → QEMU's WebSocket          (intercepted in the page by Mock Service Worker)
  → c2w-net-proxy.wasm        (gVisor TCP/IP stack in a worker, gateway 192.168.127.1)
  → browser Fetch API         (HTTP(S) only, CORS applies)
```

## What changed to get here

All the changes are in `reproduce/web/agents-loader.js`:

1. **The kernel's IP comes from the command line.** With `?net=browser` the
   kernel gets `netdev.ip=192.168.127.10/24:192.168.127.1:192.168.127.1`.
   Without it, lwIP has no address and `connect()` can't leave the guest.
2. **`romfile=` on `virtio-net-pci`.** QEMU-wasm doesn't ship the
   `efi-virtio.rom` option ROM, and without this flag the device won't come up.
3. **Debug hooks:** `?pause=1` starts QEMU paused (`-S`), and the console now
   shows the QEMU argument list, QEMU's stderr and `onAbort` messages.

Full design: [`SYSTEM-DESIGN.md`](SYSTEM-DESIGN.md).

## Scope (stated honestly)

- This proves a **TCP handshake from guest to the in-browser stack**. The
  stack only sends traffic out through the browser's Fetch API, so the
  outside world is reachable **only over HTTP(S), and only where CORS allows**.
  Raw TCP to arbitrary internet hosts is not possible from a tab.
- Next: DNS plus an HTTPS request from the guest, then the agents' own API
  calls (`api.anthropic.com`, `chatgpt.com`) and how CORS affects them.
