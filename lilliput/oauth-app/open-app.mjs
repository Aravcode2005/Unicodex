// Opens Lilliput in the Chrome started by lilliput.sh. usage: node open-app.mjs <cdp-port> <app-origin> <cmd>
// It only opens the window: it never reads the sign-in page, the code or the token.
const [port, origin, cmd] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const v = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
const ws = new WebSocket(v.webSocketDebuggerUrl);
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
let n = 1; const pend = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); pend.get(m.id)?.(m); pend.delete(m.id); };
const send = (method, params = {}, sessionId) => new Promise((r) => { const id = n++; pend.set(id, r); ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })); });
const url = origin + '/index.html?' + new URLSearchParams({ net: 'browser', cmd }).toString().replace(/\+/g, '%20');
for (let i = 0; i < 40; i++) { // Chrome needs a few seconds to install the app
  const t = await send('Target.createTarget', { url, newWindow: true });
  if (t.result) {
    const a = await send('Target.attachToTarget', { targetId: t.result.targetId, flatten: true });
    await sleep(2500);
    const ok = (await send('Runtime.evaluate', { expression: '!!window.__agent' }, a.result.sessionId)).result?.result?.value;
    if (ok) { console.log('Lilliput is open. Boot takes a moment.'); process.exit(0); }
    await send('Target.closeTarget', { targetId: t.result.targetId });
  }
  await sleep(1500);
}
console.error('The app did not open; see ~/.local/share/lilliput/chrome.log'); process.exit(1);
