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
    // the terminal carries the app console only; the kernel log goes to its
    // own file (kernelLog() in the browser console shows it)
    '-chardev', 'stdio,id=c0,signal=off',
    '-chardev', 'file,id=klog,path=/kernel.log',
    '-serial', 'chardev:klog',
    '-device', 'virtio-serial-pci',
    '-device', 'virtconsole,chardev=c0',
    '-device', 'isa-debug-exit',
    '-fsdev', 'local,id=fs0,path=/pack/rootfs,security_model=none',
    '-device', 'virtio-9p-pci,fsdev=fs0,mount_tag=fs1',
    '-kernel', '/pack/kernel.bin',
    // guest IP 192.168.127.10, gateway + DNS = the in-browser stack
    '-append', 'virtio_console.klog=0 posix_tty.console=hvc0 ' +
      (networkEnabled ? 'netdev.ip=192.168.127.10/24:192.168.127.1:192.168.127.1 ' : '') +
      '-- ' + cmd,
  ];
  // ?trace=<pattern>: QEMU trace events, written to /trace.log
  for (const t of params.getAll('trace')) Module['arguments'].push('-trace', t, '-D', '/trace.log');
  // ?pause=1: start QEMU stopped (-S), for attaching a debugger
  if (params.get('pause') === '1') Module['arguments'].push('-S');
  console.log('[QEMU ARGS]', Module['arguments']);

  window.kernelLog = () => {
    try { return new TextDecoder().decode(Module["FS"].readFile("/kernel.log")); } catch (e) { return ''; }
  };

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
    if (window.lilliputPersist) window.lilliputPersist.save(); // keep what the agent wrote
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

      // The guest runs as uid 1000 (kernel config). On KVM/native QEMU the 9P
      // share belongs to the host user (1000) too. Emscripten's MEMFS has no
      // owners and reports uid 0 for every file, so Claude Code's temp-dir
      // ownership check ("owned by uid 0, expected 1000") failed in the tab.
      // Report the guest user as the owner of its own root filesystem, exactly
      // as on the native host. Nothing else changes: the check itself still runs.
      const stat = FS.stat;
      FS.stat = function (path, dontFollow) {
        const a = stat.call(this, path, dontFollow);
        if (typeof path === 'string' && path.startsWith('/pack/rootfs')) { a.uid = 1000; a.gid = 1000; }
        return a;
      };
      // QEMU's 9P server sets file modes with chmod("/proc/self/fd/N") (its
      // race-free fchmodat). On Linux that path is a magic link to the open
      // file. Emscripten's /proc/self/fd/N is a stub node with no setattr, so
      // FS.chmod threw errno 63 (EPERM): the guest saw EPERM for every mkdir
      // and fchmod (Claude Code: "EPERM ... mkdir '/tmp/claude-1000'").
      // Resolve the fd to its file, as the Linux kernel does.
      const chmod = FS.chmod;
      FS.chmod = function (path, mode, dontFollow) {
        const fd = typeof path === 'string' && /^\/proc\/self\/fd\/(\d+)$/.exec(path);
        if (fd) {
          const stream = FS.getStreamChecked(+fd[1]);
          return chmod.call(this, stream.node, mode, dontFollow);
        }
        return chmod.call(this, path, mode, dontFollow);
      };
      FS.mkdirTree('/pack/rootfs/work'); // workspace for user files (persisted)

      // Persistence (persist.js): put back what the agents saved before.
      if (window.lilliputPersist) {
        if (params.get('reset') === '1') await window.lilliputPersist.reset();
        window.__agent.restored = await window.lilliputPersist.restore(FS);
        window.lilliputPersist.start();
      }
      window.__agent.status = 'booting';
      window.__agent.tBoot = performance.now();
      Module['removeRunDependency']('agents-rootfs');
    })().catch((e) => {
      window.__agent.status = 'load-error: ' + e.message;
      console.error(e);
    });
  });
})();
