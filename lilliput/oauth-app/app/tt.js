// Isolated Web Apps enforce Trusted Types. This page's own scripts (xterm,
// Emscripten glue) assign strings to DOM sinks, so a pass-through default
// policy keeps them working. Spike only: it trusts this app's own code.
if (window.trustedTypes && !trustedTypes.defaultPolicy) {
  trustedTypes.createPolicy('default', { createHTML: (s) => s, createScript: (s) => s, createScriptURL: (s) => s });
}
