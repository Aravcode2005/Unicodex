// Drives the spike through the Chrome DevTools Protocol (Node 24 built-in WebSocket).
// Usage: node run-spike.mjs <cdp-port> <isolated-app-origin>
// 1. Opens the installed IWA (it starts its tests on load).
// 2. Once its 127.0.0.1:1455 listener is up, opens an ORDINARY tab at
//    http://localhost:1455/auth/callback?code=TEST_NOT_A_REAL_CODE&state=spike
//    to play the provider's OAuth redirect. No real code or token exists.
// 3. Prints the IWA's results and the text the ordinary tab ended up showing.

const [port, appOrigin] = process.argv.slice(2);
const version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
const ws = new WebSocket(version.webSocketDebuggerUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });

let nextId = 1;
const pending = new Map();
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { res, rej } = pending.get(msg.id);
    pending.delete(msg.id);
    msg.error ? rej(new Error(JSON.stringify(msg.error))) : res(msg.result);
  }
};
const send = (method, params = {}, sessionId) => new Promise((res, rej) => {
  const id = nextId++;
  pending.set(id, { res, rej });
  ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function openTab(url) {
  const { targetId } = await send('Target.createTarget', { url });
  const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
  return sessionId;
}
async function evaluate(sessionId, expression) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, sessionId);
  return r.result.value;
}
async function waitFor(sessionId, expression, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { if (await evaluate(sessionId, expression)) return true; } catch {}
    await sleep(250);
  }
  return false;
}

const app = await openTab(appOrigin + '/');
const listening = await waitFor(app, 'window.__listening === true || window.__done === true', 20000);
console.log('listener up:', listening);

let tabText = null;
if (listening) {
  const tab = await openTab('http://localhost:1455/auth/callback?code=TEST_NOT_A_REAL_CODE&state=spike');
  await sleep(3000);
  tabText = await evaluate(tab, 'location.href + " | " + document.body.innerText').catch((e) => 'eval failed: ' + e);
}

await waitFor(app, 'window.__done === true', 60000);
const results = await evaluate(app, 'window.__results');
console.log(JSON.stringify({ results, ordinaryTabSaw: tabText }, null, 2));
ws.close();
