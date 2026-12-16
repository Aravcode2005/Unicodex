// Drive headless Chrome over the DevTools protocol: open the runtime page
// with ?cmd=..., wait for QEMU to exit, print the terminal text.
//   node browser-run.mjs <cdp-port> <page-url> <timeout-s>
//   SHOT=out.png node browser-run.mjs ...   also saves a 1400x900 screenshot at the end
const [port, url, timeoutS = '1200'] = process.argv.slice(2);
const log = (...a) => console.error(`[${((Date.now() - t0) / 1000).toFixed(0)}s]`, ...a);
const t0 = Date.now();

// close stale runtime pages from earlier runs
for (const t of await (await fetch(`http://127.0.0.1:${port}/json/list`)).json())
  if (t.type === 'page' && t.url.startsWith(new URL(url).origin + '/')) await fetch(`http://127.0.0.1:${port}/json/close/${t.id}`);

const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
const ws = new WebSocket(version.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });

let id = 0, crashed = false;
const pending = new Map();
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return; }
  if (m.method === 'Runtime.consoleAPICalled')
    log('console.' + m.params.type + ':', m.params.args.map((a) => a.value ?? a.description).join(' ').slice(0, 400));
  else if (m.method === 'Runtime.exceptionThrown')
    log('EXCEPTION:', (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text).slice(0, 600));
  else if (m.method === 'Log.entryAdded')
    log('log.' + m.params.entry.level + ':', m.params.entry.text.slice(0, 400), m.params.entry.url || '');
  else if (m.method === 'Inspector.targetCrashed') { crashed = true; log('RENDERER CRASHED'); }
};
const send = (method, params = {}, sessionId, ms = 15000) =>
  new Promise((r) => {
    const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params, sessionId }));
    setTimeout(() => { if (pending.has(i)) { pending.delete(i); r({ timeout: true }); } }, ms);
  });

const { result: { targetId } } = await send('Target.createTarget', { url: 'about:blank' });
const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
for (const d of ['Runtime.enable', 'Log.enable', 'Inspector.enable', 'Page.enable']) await send(d, {}, sessionId);
await send('Emulation.setDeviceMetricsOverride', { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false }, sessionId);
await send('Page.navigate', { url }, sessionId);

const evalJs = async (expr) => {
  const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true }, sessionId);
  if (r.timeout) return { timeout: true };
  return r.result?.result?.value;
};

let last = '';
for (;;) {
  await new Promise((r) => setTimeout(r, 5000));
  if (crashed) break;
  const st = await evalJs('JSON.stringify(window.__agent || null)');
  let line;
  if (st && st.timeout) line = 'page main thread not responding';
  else { const s = st ? JSON.parse(st) : null; line = s ? `${s.status} loaded=${s.loadedMiB}MiB` : 'no state'; }
  if (line !== last) { log(line); last = line; }
  if (line.startsWith('exited') || line.startsWith('load-error') || line.startsWith('idle')) break;
  if (Date.now() - t0 > timeoutS * 1000) { log('TIMEOUT'); break; }
}
const st = crashed ? null : await evalJs('JSON.stringify(window.__agent)');
const s = st && !st.timeout ? JSON.parse(st) : {};
const text = crashed ? '' : await evalJs('window.terminalText ? window.terminalText() : ""');
console.log(typeof text === 'string' ? text : '(no terminal text)');
const vm = s.tBoot && s.seconds != null ? (s.seconds - (s.tBoot - s.t0) / 1000).toFixed(1) : '?';
console.log(`\n--- status=${s.status} exit=${s.exit} total=${s.seconds?.toFixed(1)}s vm=${vm}s crashed=${crashed}`);
if (process.env.SHOT && !crashed) {
  await new Promise((r) => setTimeout(r, 1000));
  // crop to the terminal's last line of output (the picker page is kept whole)
  const h = await evalJs(`(() => { const r = [...document.querySelectorAll('.xterm-rows > div')].filter((d) => d.textContent.trim());
    return r.length ? Math.ceil(r[r.length - 1].getBoundingClientRect().bottom) + 28 : 0; })()`);
  const clip = typeof h === 'number' && h > 0 ? { x: 0, y: 0, width: 1400, height: Math.min(900, Math.max(320, h)), scale: 1 } : undefined;
  const shot = await send('Page.captureScreenshot', { format: 'png', clip }, sessionId, 30000);
  if (shot.result) (await import('node:fs')).writeFileSync(process.env.SHOT, Buffer.from(shot.result.data, 'base64'));
}
await send('Target.closeTarget', { targetId });
ws.close();
process.exit(0);
