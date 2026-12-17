// Drives the callback-relay experiment over the DevTools protocol.
// Usage: node run-relay.mjs <cdp-port> <isolated-app-origin> <claude-callback-port>
// 1. Opens relay.html in the IWA, which listens on a high port and relays to Claude.
// 2. Opens an ORDINARY tab at http://localhost:<relay-port>/callback?code=TEST_NOT_A_REAL_CODE&state=bogus,
//    playing the provider's redirect. The state is deliberately wrong, so Claude
//    Code must reject it; no sign-in can happen.
// 3. Prints what the tab shows and what the relay carried.
const [port, appOrigin, target] = process.argv.slice(2);
const v = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
const ws = new WebSocket(v.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0; const pend = new Map();
ws.onmessage = (e) => { const m = JSON.parse(e.data); if (pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
const send = (method, params = {}, sessionId) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function open(url) {
  const { result: { targetId } } = await send('Target.createTarget', { url });
  const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
  return sessionId;
}
const ev = async (s, expression) => (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, s)).result?.result?.value;

// Stand-in for the user clicking "Allow" on Chrome's local-network prompt.
for (const name of ['local-network-access', 'local-network', 'loopback-network']) {
  const r = await send('Browser.setPermission', { origin: appOrigin, permission: { name }, setting: 'granted' });
  console.log('grant', name, r.error ? 'error: ' + r.error.message : 'ok');
}
const app = await open(`${appOrigin}/relay.html?target=${target}`);
let relay;
for (let i = 0; i < 40; i++) { relay = await ev(app, 'window.__relay'); if (relay?.listenPort || relay?.error) break; await sleep(250); }
console.log('relay up:', JSON.stringify(relay));
let tabSaw = null;
if (process.env.NOTAB) {
  // External client mode: something else (e.g. curl) hits the relay port meanwhile.
  await sleep(Number(process.env.NOTAB) * 1000);
} else {
  const tab = await open(`http://localhost:${relay.listenPort}/callback?code=TEST_NOT_A_REAL_CODE&state=bogus`);
  await sleep(15000);
  tabSaw = await ev(tab, 'location.href + " | " + document.body.innerText.slice(0, 300)');
}
relay = await ev(app, 'window.__relay');
console.log(JSON.stringify({ ordinaryTabSaw: tabSaw, relay }, null, 2));
ws.close();
