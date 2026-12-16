# Reproduce everything from public sources. See README.md.
#   make            kernel + rootfs
#   make test       end-to-end tests (KVM and browser-like)
#   make qemu-wasm  QEMU compiled to WebAssembly (docker, long)
#   make browser    the static website (needs kernel, rootfs, qemu-wasm)
#   make serve      serve the website on http://localhost:8099
#   make clean      delete out/
.PHONY: all kernel rootfs qemu-wasm browser test serve clean
all: kernel rootfs
kernel:    ; reproduce/kernel.sh
rootfs:    ; reproduce/rootfs.sh
qemu-wasm: ; reproduce/qemu-wasm.sh
browser:   ; reproduce/browser.sh
test:      ; reproduce/test.sh
serve:     ; python3 reproduce/web/serve.py 8099 out/browser
clean:     ; rm -rf out
