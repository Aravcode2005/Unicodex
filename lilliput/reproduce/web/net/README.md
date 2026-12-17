# In-browser network stack (vendored)

These files let the guest reach the network from inside the tab with no host
daemon. They are copied, unchanged, from the qemu-wasm networking example at
`QEMU_WASM_REV` (see `../../versions.env`):

| file | where it comes from |
|---|---|
| `dist/stack.js`, `dist/stack-worker.js` | `examples/networking/htdocs`, built with `npx webpack` |
| `mockServiceWorker.js` | Mock Service Worker 2.7.0 (`npx msw init`), intercepts QEMU's WebSocket |
| `c2w-net-proxy.wasm.gzip` | container2wasm v0.5.0 release `c2w-net-proxy.wasm`, gzipped |

`SHA256SUMS` pins the exact bytes. The page turns the stack on with
`?net=browser`: QEMU then gets a `virtio-net-pci` NIC (`-netdev socket`),
otherwise it boots with `-nic none` as before. The stack only speaks HTTP(S)
through the browser's Fetch API, so CORS rules apply.
