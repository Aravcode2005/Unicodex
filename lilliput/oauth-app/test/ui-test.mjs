// Types into the real tab and takes screenshots. usage: node ui-test.mjs <cdp-port> <out-dir> <bash|latency|login> [seconds]
import fs from 'fs';
const [port, out, mode, secs = '100'] = process.argv.slice(2);
const APP = fs.readFileSync(new URL('../../out/oauth-app/origin.txt', import.meta.url), 'utf8').trim();
const cmd = mode !== 'login' ? '/lilliput-helper --env TERM=xterm-256color --proxy none -- /bin/bash --norc -i'
                            : '/lilliput-helper --scan-count 16384 --env SHELL=/bin/bash -- /claude auth login';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let v; for (let i = 0; i < 40 && !v; i++) { try { v = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); } catch { await sleep(500); } }
const ws = new WebSocket(v.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
let n = 1; const pend = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
const send = (method, params = {}, sessionId) => new Promise((r) => { const id = n++; pend.set(id, r); ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });
const url = APP + '/index.html?' + new URLSearchParams({ net: 'browser', cmd }).toString().replace(/\+/g, '%20');
let s, ok = false; const t0 = Date.now(), el = () => ((Date.now() - t0) / 1000).toFixed(0) + 's';
const ev = async (x) => (await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }, s)).result?.result?.value;
while (!ok && Date.now() - t0 < 60000) { // the app is available once Chrome has installed it
  const t = await send('Target.createTarget', { url, newWindow: true }); if (!t.result) { await sleep(1500); continue; } s = (await send('Target.attachToTarget', { targetId: t.result.targetId, flatten: true })).result.sessionId;
  await sleep(2500); ok = await ev('!!window.__agent'); if (!ok) await send('Target.closeTarget', { targetId: t.result.targetId });
}
console.log(mode, 'app open', ok, el());
let worst = 0; (async () => { for (;;) { const a = Date.now(); await send('Runtime.evaluate', { expression: '1' }, s); worst = Math.max(worst, Date.now() - a); await sleep(200); } })(); // main-thread stalls
const text = () => ev('window.terminalText ? terminalText() : ""');
const shot = async (name) => { const r = await send('Page.captureScreenshot', { format: 'png' }, s); if (r.result) fs.writeFileSync(`${out}/${mode}-${name}.png`, Buffer.from(r.result.data, 'base64')); };
const until = async (rx, sec) => { const e = Date.now() + sec * 1000; while (Date.now() < e) { if (rx.test((await text()) || '')) return true; if (/exited|error/.test(await ev('__agent.status'))) return false; await sleep(500); } return false; };
const K = { '\r': ['Enter', 13], '\x7f': ['Backspace', 8], '\x1b[A': ['ArrowUp', 38], '\x1b[D': ['ArrowLeft', 37] };
const key = async (c) => {
  if (c === '\x03') { for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: 'c', code: 'KeyC', windowsVirtualKeyCode: 67, modifiers: 2 }, s); }
  else if (K[c]) { const [k, w] = K[c]; await send('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code: k, windowsVirtualKeyCode: w, ...(c === '\r' ? { text: '\r' } : {}) }, s); await send('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code: k, windowsVirtualKeyCode: w }, s); }
  else await send('Input.dispatchKeyEvent', { type: 'char', text: c }, s);
  await sleep(60);
};
const type = async (str) => { for (const c of str.match(/\x1b\[.|[^]/g)) await key(c); };
if (mode === 'latency') { // time from a key to its echo on the screen, typed at ~8 keys/s
  console.log('prompt', await until(/bash-5\.3\$/, +secs), el()); await sleep(1500);
  await ev(`window.__k = []; window.__c = []; xterm.focus();
    xterm.onData(() => __k.push(performance.now())); xterm.onCursorMove(() => __c.push([performance.now(), xterm.buffer.active.cursorX])); 0`);
  for (const c of 'echo quick brown fox jumps') { await key(c); await sleep(140); }
  await sleep(2500); const { k, c } = JSON.parse(await ev('JSON.stringify({ k: __k, c: __c })'));
  const ms = k.map((t, i) => { const hit = c.find(([, x]) => x >= 11 + i); return hit ? Math.round(hit[0] - t) : 9999; }), o = [...ms].sort((a, b) => a - b); // the prompt is 10 wide
  console.log(`key to echo, ms: median ${o[o.length >> 1]}, p90 ${o[Math.floor(o.length * 0.9)]}, max ${o.at(-1)} (${ms.length} keys)\n${ms.join(' ')}`);
} else if (mode === 'bash') {
  console.log('prompt', await until(/bash-5\.3\$/, +secs), el());
  await ev('xterm.focus()');
  await type('echo helo\x7f\x7fllo from the tab\r'); await sleep(2500);
  await type('for i in 1 2 3; do echo "n=$i"; done\r'); await sleep(2500);
  await type('\x1b[A'); await sleep(1200); await type('\x03'); await sleep(1500);
  await type('echo abXc\x1b[D\x7f\r'); await sleep(2500); await shot('typing');
} else {
  (async () => { let l = ''; for (;;) { const t = ((await text()) || '').trim().split('\n').pop().slice(0, 100); if (t !== l) console.log(el(), '>', l = t); await sleep(1000); } })();
  console.log('link', await until(/oauth\/authorize/, +secs), el()); await sleep(1500); await shot('link');
  for (let i = 0; i < 60 && !(await ev('!!window.__oauth.ports.length')); i++) await sleep(1000);
  console.log('button', await ev('[...document.querySelectorAll("button")].filter(b => b.offsetParent || getComputedStyle(b.parentElement).position === "fixed" && !b.hidden).map(b => b.textContent).join("|")'), el()); await shot('ready');
  // a click on the printed link must open the automatic one (window.open is stubbed, nothing is opened)
  const at = await ev(`(() => { window.__opened = []; window.open = (u) => { __opened.push(u); return null; }; const b = xterm.buffer.active; let y = 0; while (!/oauth\\/authorize/.test(b.getLine(b.viewportY + y).translateToString())) y++; const r = document.querySelector('.xterm-screen').getBoundingClientRect(), c = xterm._core._renderService.dimensions.css.cell; return [r.left + 20 * c.width, r.top + (y + .5) * c.height]; })()`);
  for (const type of ['mouseMoved', 'mouseMoved', 'mousePressed', 'mouseReleased']) { await send('Input.dispatchMouseEvent', { type, x: at[0] + (type === 'mouseMoved' ? Math.random() * 4 : 0), y: at[1], button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 }, s); await sleep(300); }
  console.log('click on the printed link opens:', await ev(`__opened.map((u) => new URL(u).host + ' redirecting to ' + new URL(new URL(u).searchParams.get('redirect_uri') || 'http://none/').host).join() || 'nothing'`));
}
console.log('longest main-thread stall', worst, 'ms'); console.log(JSON.stringify(await ev('({a: __agent.status, exit: __agent.exit, size: xterm.cols + "x" + xterm.rows, o: window.__oauth})')));
console.log('---- terminal\n' + await text()); console.log('---- kernel log\n' + String(await ev("new TextDecoder().decode(Module.FS.readFile(\"/kernel.log\"))")).slice(-900));
process.exit(0);
