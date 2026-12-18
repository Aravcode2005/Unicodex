# Reproduce everything from public sources. See README.md.
#   make            kernel + rootfs
#   make test       end-to-end tests (KVM and browser-like)
#   make qemu-wasm  QEMU compiled to WebAssembly (docker, long)
#   make browser    the static website (needs kernel, rootfs, qemu-wasm)
#   make serve      serve the website on http://localhost:8099 (agent picker)
#   make test-browser  the same 5 checks in a real Chrome tab (needs make serve + headless Chrome)
#   make oauth-app  Claude Code with official sign-in in the tab (needs browser, go, node)
#   make clean      delete out/
.PHONY: all kernel rootfs qemu-wasm browser oauth-app test test-browser serve clean
all: kernel rootfs
kernel:    ; reproduce/kernel.sh
rootfs:    ; reproduce/rootfs.sh
qemu-wasm: ; reproduce/qemu-wasm.sh
browser:   ; reproduce/browser.sh
oauth-app: ; oauth-app/build.sh
test:      ; reproduce/test.sh
test-browser: ; reproduce/web/e2e-browser.sh
serve:     ; python3 reproduce/web/serve.py 8099 out/browser
clean:     ; rm -rf out
