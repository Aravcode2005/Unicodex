# Lilliput against the Scogo.AI challenge brief

The brief is "Browser-Native AI Coding Environment" (Karan Singh, Scogo.AI; submission closes 18 Dec 2026 22:00 IST). Each line below is quoted from it and checked against what Lilliput does. ✅ met · 🟡 partly met · ⛔ not met, with the reason · ➖ not applicable.

## Functional requirements

| Requirement (brief) | Status | Evidence / reason |
|---|:-:|---|
| "Build a functional proof of concept **using Unikernel**" | ✅ | Unikraft 0.21 (Ijiraq) with app-elfloader, a 1.1 MB kernel. No Linux kernel or distro. |
| "...run Claude Code and OpenAI Codex **entirely within a browser-based Linux environment**" | ✅ | QEMU compiled to WebAssembly in the tab runs the kernel. Linux ABI compatibility comes from Unikraft. Nothing executes on a server: the page is static files. |
| "Create a custom Linux image with Claude Code and Codex CLI pre-installed" | ✅ | `reproduce/rootfs.sh`. Official npm binaries, sha256-pinned. |
| "Both CLI tools must be ready to use immediately upon launching the environment" | ✅ | The picker boots either agent directly. In the tab, `claude --version`, `claude mcp list`, `claude -p` (to its auth check), `codex --version` and `codex login status` all pass. |
| "Enable seamless authentication using their official OAuth login flows" | ⛔ | Impossible from a standard tab: TLS cannot be end to end without a proxy or relay, and provider CORS blocks the endpoints ([LIMITATIONS §1.1](LIMITATIONS.md)). Codex is also impossible in an Isolated Web App (§1.2). Claude Code is feasible via an Isolated Web App, which was measured but not built (§2.1). |
| "Upon successful authentication in the browser, the respective CLI should automatically become authenticated" | ⛔ | Depends on the line above. The mechanism exists for the IWA path: the loopback callback is forwarded into the guest, and port compatibility was measured. |
| "Both AI coding agents must be functional after authentication" | ⛔ | Depends on sign-in. For a development test outside the browser (QEMU/KVM on the laptop), official Codex completed a full agent turn on this kernel. That test used a temporary device-code login, which is not part of the submission. It was not repeated in the tab. |
| "Authentication, configuration and user data should persist across browser refreshes" | ✅ | `reproduce/web/persist.js`: `/root` (config, and credential files once they exist) and `/work` are kept in IndexedDB. Verified: a session written in one page load was restored in the next. Persisting a *real* login is untested because no sign-in is possible. |

## Technical constraints

| Constraint (brief) | Kept? | How |
|---|:-:|---|
| No device-code authentication | ✅ | Not used. Codex's documented headless fallbacks (device code, copying `auth.json`, SSH `-L 1455`) were rejected. |
| No manual copying and pasting of codes or tokens | ✅ | Not used. Claude Code's "Paste code here" fallback is noted and avoided. |
| No API-key authentication | ✅ | Not used, even though `api.openai.com` allows browser CORS. |
| No Tailscale, Ngrok, VPNs or similar tunnelling | ✅ | No relay. The WebSocket/WebTransport relay route was rejected for this reason. |
| No native desktop applications or companion software | ✅ | Only a static file server (any static host works). The Isolated Web App is web code in Chrome; it is presented as research, not as the submission. |
| No backend VMs or containers for CLI execution | ✅ | The VM runs in the tab's WebAssembly. |
| No modifications to the official CLIs | ✅ | Binaries are byte-identical to npm (sha256 in `reproduce/versions.env`). All fixes are in the kernel, the emulator's JS glue and the page. |
| No bypassing or weakening security mechanisms | ✅ | The in-browser TLS-terminating proxy's CA is **not** trusted by the guest. No CORS workarounds. Claude Code's temp-dir ownership check still runs; the browser filesystem now reports the correct owner, as the native host does. |

## Expected deliverables

| Deliverable | Status | Where |
|---|:-:|---|
| A working browser-accessible PoC | ✅ (within the limits above) | `make browser && make serve`; `reproduce/web/` |
| Complete source code and setup instructions | ✅ | This repo: `lilliput/README.md`, `Makefile`, `reproduce/` (pinned inputs, patches) |
| Architecture and technical documentation | ✅ | `docs/SYSTEM-DESIGN.md`, `docs/NET-AUTH-FEASIBILITY.md`, milestone notes |
| A short demonstration video | — | Recorded separately for the submission |
| Documentation of technical challenges and unresolved limitations | ✅ | `docs/LIMITATIONS.md`; README "Status" and "The bug that only lived in the browser" |

## Summary

Lilliput meets the environment, pre-installation, no-backend, persistence and all eight constraints. The three authentication requirements are not met. Under the stated constraints they cannot be met from a standard browser tab, and the evidence is documented. The one technology that could lift the transport limit was tested: it works for Claude Code in principle and is blocked for Codex by Chrome's port rule. The brief accepts "well-researched partial implementations demonstrating genuine architectural challenges"; this is that.
