// Loads the kernel, firmware and the agents' rootfs into the Emscripten
// filesystem before QEMU starts, and builds QEMU's command line from the URL.
//
//   index.html?cmd=/claude%20--version&mem=1G
//   index.html?cmd=/codex%20--version
//
// Without ?cmd= nothing loads: index.html shows the agent picker instead.
//
// No backend: every file is fetched as a static asset from this origin and
// the whole VM runs inside this tab.
var Module = typeof Module !== 'undefined' ? Module : {};
// Surface QEMU's stderr and aborts in the browser console.
Module['printErr'] = function (msg) { console.error('[QEMU STDERR]', msg); };
Module['onAbort'] = function (reason) { console.error('[QEMU ABORT]', reason); };
(function () {
  const params = new URLSearchParams(location.search);
  const cmd = (params.get('cmd') || '').trim();
  const mem = params.get('mem') || '1G';
  // ?net=browser: virtio-net to the in-browser stack (web/net/README.md).
  // QEMU's WebSocket to localhost:9999 never leaves the tab: Mock Service
  // Worker intercepts it and hands it to c2w-net-proxy.
  const networkEnabled = params.get('net') === 'browser';
  if (networkEnabled) Module['websocket'] = { url: 'http://localhost:9999/' };
  if (!cmd) { window.__agent = { status: 'idle' }; return; }

  window.__agent = { cmd, mem, status: 'loading', loadedMiB: 0, exit: null, t0: performance.now() };

  Module['arguments'] = [
    '-m', mem,
    '-accel', 'tcg,tb-size=500',
    '-cpu', 'max',
    '-L', '/pack/',
    '-bios', '/pack/bios-256k.bin',
    '-nodefaults', '-display', 'none', '-monitor', 'none',
    // romfile= : QEMU-wasm ships no efi-virtio.rom for the NIC
    ...(networkEnabled
      ? ['-netdev', 'socket,id=vmnic,connect=localhost:8888',
         '-device', 'virtio-net-pci,netdev=vmnic,romfile=']
      : ['-nic', 'none']),
    // kernel log and the app console share the terminal
    '-chardev', 'stdio,id=c0,mux=on,signal=off',
    '-serial', 'chardev:c0',
    '-device', 'virtio-serial-pci',
    '-device', 'virtconsole,chardev=c0',
    '-device', 'isa-debug-exit',
    '-fsdev', 'local,id=fs0,path=/pack/rootfs,security_model=none',
    '-device', 'virtio-9p-pci,fsdev=fs0,mount_tag=fs1',
    '-kernel', '/pack/kernel.bin',
    // guest IP 192.168.127.10, gateway + DNS = the in-browser stack
    '-append', 'posix_tty.console=hvc0 ' +
      (networkEnabled ? 'netdev.ip=192.168.127.10/24:192.168.127.1:192.168.127.1 ' : '') +
      '-- ' + cmd,
  ];
  // ?pause=1: start QEMU stopped (-S), for attaching a debugger
  if (params.get('pause') === '1') Module['arguments'].push('-S');
  console.log('[QEMU ARGS]', Module['arguments']);

  Module['onExit'] = function (code) {
    window.__agent.exit = code;
    window.__agent.status = 'exited';
    window.__agent.seconds = (performance.now() - window.__agent.t0) / 1000;
    console.log('QEMU_EXIT=' + code);
  };

  // This Emscripten build keeps its runtime alive (noExitRuntime), so onExit
  // never fires; quit() is always called when QEMU exits (isa-debug-exit).
  // With QEMU on a worker thread, main() on this thread returns at once and
  // Emscripten reports that as an implicit exit from callMain: ignore it.
  Module['quit'] = function (code, toThrow) {
    if (/callMain/.test(new Error().stack || '')) throw toThrow;
    if (window.__agent.status !== 'exited') Module['onExit'](code);
    try { Module['PThread'] && Module['PThread'].terminateAllThreads(); } catch (e) {}
    throw toThrow;
  };

  Module['preRun'] = Module['preRun'] || [];
  Module['preRun'].push(function () {
    if (Module['ENVIRONMENT_IS_PTHREAD']) return;
    Module['addRunDependency']('agents-rootfs');
    (async () => {
      const FS = Module['FS'];
      const m = await (await fetch('manifest.json')).json();
      for (const d of m.dirs) FS.mkdirTree('/' + d);
      let loaded = 0;
      for (const f of m.files) {
        const buf = new Uint8Array(await (await fetch(f.p)).arrayBuffer());
        if (buf.length !== f.s) throw new Error(f.p + ': got ' + buf.length + ' of ' + f.s + ' bytes');
        FS.writeFile('/' + f.p, buf, { canOwn: true });
        FS.chmod('/' + f.p, f.x ? 0o755 : 0o644);
        loaded += f.s;
        window.__agent.loadedMiB = Math.round(loaded / 1048576);
      }
      for (const l of m.links) FS.symlink(l.t, '/' + l.p);
      window.__agent.status = 'booting';
      window.__agent.tBoot = performance.now();
      Module['removeRunDependency']('agents-rootfs');
    })().catch((e) => {
      window.__agent.status = 'load-error: ' + e.message;
      console.error(e);
    });
  });
})();
