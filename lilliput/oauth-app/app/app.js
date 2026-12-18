
      const params = new URLSearchParams(location.search);
      const cmd = (params.get('cmd') || '').trim();
      const go = (c) => {
        const q = new URLSearchParams({ cmd: c });
        const mem = document.getElementById('mem').value;
        if (mem !== '1G') q.set('mem', mem);
        location.href = 'index.html?' + q.toString().replace(/\+/g, '%20');
      };

      if (!cmd) {
        // ---------- picker ----------
        document.getElementById('picker').hidden = false;
        const info = document.getElementById('savedInfo');
        const showSaved = async () => {
          try { const l = await window.lilliputPersist.list(); info.textContent = l.length ? `💾 ${l.filter(e => e.type === 'file').length} saved files` : '💾 nothing saved yet'; }
          catch (e) { info.textContent = ''; }
        };
        showSaved();
        document.getElementById('forgetBtn').addEventListener('click', async () => {
          await window.lilliputPersist.reset(); showSaved();
        });
        document.querySelectorAll('.run').forEach((b) => b.addEventListener('click', () => go(b.dataset.cmd)));
        document.getElementById('customForm').addEventListener('submit', (e) => {
          e.preventDefault();
          let c = document.getElementById('customCmd').value.trim();
          if (!c) return;
          if (!c.startsWith('/')) c = '/' + c;
          go(c);
        });
      } else {
        // ---------- runner ----------
        document.getElementById('runner').style.display = 'flex';
        const shown = cmd.replace(/^\/lilliput-helper\b.*? -- /, ''); // the helper is plumbing: show what it runs
        const isCodex = /^\/?codex\b/.test(shown);
        document.getElementById('agentName').textContent = isCodex ? 'Codex' : /^\/?claude\b/.test(shown) ? 'Claude Code' : /^\/bin\/bash\b/.test(shown) ? 'Shell' : 'Custom';
        document.getElementById('agentDot').style.background = isCodex ? 'var(--codex)' : 'var(--claude)';
        document.getElementById('cmdText').textContent = shown.replace(/^\//, '');
        document.title = shown.replace(/^\//, '') + ' · Lilliput';

        if (params.get('net') === 'browser') document.getElementById('netBadge').style.display = 'inline-flex';

        const TOTAL_MIB = 590;
        const pill = document.getElementById('pill'), pillText = document.getElementById('pillText');
        const emo = pill.querySelector('.emo'), meter = document.getElementById('meter');
        const quip = document.getElementById('quip'), clock = document.getElementById('clock');
        const QUIPS = {
          loading: ['📦 carrying 600 MiB of agent up the hill, one byte at a time…', '🧺 packing the kernel into a tiny suitcase…',
                    '🐢 downloading at the speed of a very determined turtle…', '🏝️ shipping supplies to the island of Lilliput…'],
          booting: ['🧠 x86 instructions, translated to WebAssembly, live…', '🔧 the unikernel is answering Linux syscalls by itself…',
                    '🪄 no Linux was harmed in the making of this VM…', '🐜 one tiny kernel, one very big agent…',
                    '☕ software emulation: perfect time for a sip of tea…', '🎈 QEMU inside Wasm inside Chrome inside your laptop…'],
        };
        let lastPhase = '', qi = 0, cheered = false;
        const setQuip = (phase) => {
          const list = QUIPS[phase]; if (!list) { quip.style.opacity = 0; return; }
          quip.style.opacity = 0;
          setTimeout(() => { quip.textContent = list[qi++ % list.length]; quip.style.opacity = 1; }, 300);
        };
        const confetti = () => {
          const cols = ['#4285f4', '#ea4335', '#fbbc05', '#34a853'];
          for (let i = 0; i < 90; i++) {
            const c = document.createElement('i'); c.className = 'confetti';
            c.style.left = Math.random() * 100 + 'vw'; c.style.background = cols[i % 4];
            c.style.animationDuration = 1.8 + Math.random() * 1.6 + 's'; c.style.animationDelay = Math.random() * .4 + 's';
            document.body.appendChild(c); setTimeout(() => c.remove(), 4200);
          }
        };
        const show = (cls, e, text) => { pill.className = 'pill ' + cls; emo.textContent = e; pillText.textContent = text; };
        let tick = 0;
        setInterval(() => {
          const a = window.__agent || {};
          const secs = a.t0 ? (((a.status === 'exited' ? a.seconds * 1000 : performance.now() - a.t0)) / 1000) : 0;
          const t = secs.toFixed(0) + ' s';
          clock.textContent = '⏱ ' + t;
          const phase = String(a.status || '');
          if (phase !== lastPhase || (++tick % 12 === 0 && (phase === 'loading' || phase === 'booting'))) { setQuip(phase); lastPhase = phase; }
          if (phase === 'loading') {
            show('loading', '📦', `downloading ${a.loadedMiB} / ~${TOTAL_MIB} MiB`);
            meter.style.width = Math.min(100, (a.loadedMiB / TOTAL_MIB) * 100) + '%';
          } else if (phase === 'booting') {
            show('booting', '⚙️', `running in the VM · ${t}`); meter.style.width = '100%';
          } else if (phase === 'exited') {
            const ok = a.exit === 83 || a.exit === 0;
            show(ok ? 'ok' : 'bad', ok ? '🎉' : '😵', (ok ? 'done!' : 'exit ' + a.exit) + ` · ${a.seconds?.toFixed(1)} s`);
            meter.style.animation = 'none';
            if (ok && !cheered) { cheered = true; confetti(); }
          } else if (phase.startsWith('load-error')) {
            show('bad', '💥', phase);
          }
        }, 500);

        await import('./vendor/xterm.js');      // xterm@5.3.0, pinned
        await import('./vendor/xterm-pty.js');  // xterm-pty@0.10.1, the version qemu-wasm is built with
        const { default: initEmscriptenModule } = await import('./out.js');

        const xterm = new Terminal({
          cols: 120, rows: 40, scrollback: 5000, fontSize: 14, lineHeight: 1.15,
          fontFamily: '"JetBrains Mono", "Fira Code", ui-monospace, Menlo, Consolas, monospace',
          cursorBlink: true, cursorStyle: 'bar', allowTransparency: true,
          theme: {
            background: '#14162b', foreground: '#e8eaff', cursor: '#fbbc05', cursorAccent: '#14162b',
            selectionBackground: 'rgba(66,133,244,.35)',
            black: '#2a2e58', brightBlack: '#6b7099',
            red: '#ff6b5e', brightRed: '#ff8a80',  green: '#3ddc84', brightGreen: '#69f0ae',
            yellow: '#fbbc05', brightYellow: '#ffd54f', blue: '#6ea8ff', brightBlue: '#8ab4f8',
            magenta: '#d98cff', brightMagenta: '#e1a8ff', cyan: '#4dd0e1', brightCyan: '#84ffff',
            white: '#dfe3ff', brightWhite: '#ffffff',
          },
        });
        xterm.open(document.getElementById('terminal'));
        {
          const C = ['\x1b[38;2;66;133;244m', '\x1b[38;2;234;67;53m', '\x1b[38;2;251;188;5m', '\x1b[38;2;52;168;83m'];
          const word = 'L I L L I P U T'.split('').map((ch, i) => ch === ' ' ? ' ' : C[(i / 2) % 4] + ch).join('');
          xterm.write('\r\n  \x1b[1m' + word + '\x1b[0m   \x1b[38;2;107;112;153mtiny kernel · big agents\x1b[0m\r\n');
          xterm.write('  \x1b[38;2;107;112;153m' + '─'.repeat(52) + '\x1b[0m\r\n\r\n');
        }
        window.xterm = xterm;
        { // Fit the window, then tell the guest the real size so lines wrap where they should
          const box = document.getElementById('terminal');
          await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 50))); // cell size is known after layout
          const cell = xterm._core._renderService?.dimensions?.css?.cell || {};
          if (cell.width > 0 && cell.height > 0) xterm.resize(Math.max(80, Math.min(200, Math.floor((box.clientWidth - 14) / cell.width))), Math.max(24, Math.floor(box.clientHeight / cell.height)));
          const i = Module['arguments'].indexOf('-append') + 1;
          Module['arguments'][i] = Module['arguments'][i].replace('-- /lilliput-helper ', `-- /lilliput-helper --size ${xterm.cols}x${xterm.rows} `);
          xterm.focus();
        }

        const { master, slave } = openpty();
        xterm.loadAddon(master);

        Module.pty = slave;
        Module['mainScriptUrlOrBlob'] = location.origin + location.pathname.replace(/[^/]*$/, '') + 'out.js';
        if (params.get('net') === 'browser') {
    console.log('[NET] Initializing networking stack');

    const stackAddress = 'http://localhost:9999/';
    const stackWorkerFile =
        new URL('./dist/stack-worker.js', location.href).href;
    const stackImage =
        new URL('./c2w-net-proxy.wasm.gzip', location.href).href;

    Module['websocket'] = {
        url: stackAddress
    };

    await new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            reject(new Error('Networking initialization timed out'));
        }, 60000);

        Stack.Start(
            stackAddress,
            stackWorkerFile,
            stackImage,
            (cert) => {
                clearTimeout(timer);
                console.log('[NET] Networking worker ready');
                resolve();
            }
        );
    });
}

console.log('[QEMU] Starting emulator');
await initEmscriptenModule(Module);
        const oldPoll = Module['TTY'].stream_ops.poll;
        const pty = Module['pty'];
        Module['TTY'].stream_ops.poll = function (stream, timeout) {
          if (!pty.readable) return (pty.readable ? 1 : 0) | (pty.writable ? 4 : 0);
          return oldPoll.call(stream, timeout);
        };
      }

      // Plain-text view of the terminal, for automated checks
      window.terminalText = () => {
        if (!window.xterm) return '';
        const b = xterm.buffer.active, out = [];
        for (let i = 0; i < b.length; i++) out.push(b.getLine(i).translateToString(true));
        return out.join('\n').replace(/\n+$/, '');
      };
    