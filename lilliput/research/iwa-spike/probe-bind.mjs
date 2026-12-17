// Which addresses/ports may TCPServerSocket bind in this IWA? Usage: node probe-bind.mjs <cdp-port>
const port = process.argv[2];
const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
const app = targets.find(t => t.url.startsWith('isolated-app://') && (t.type === 'page' || t.type === 'app'));
const ws = new WebSocket(app.webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
const expr = `(async () => {
  const cases = [['127.0.0.1',1455],['127.0.0.1',8080],['127.0.0.1',32767],['127.0.0.1',32768],['127.0.0.1',40000],['127.0.0.1',undefined],['::1',40001],['::',40002],['0.0.0.0',40003]];
  const out = [];
  for (const [addr,p] of cases) {
    try {
      const s = new TCPServerSocket(addr, p === undefined ? {} : {localPort: p});
      const o = await s.opened; out.push(addr+':'+(p??'auto')+' -> OK bound '+o.localAddress+':'+o.localPort); await s.close();
    } catch (e) { out.push(addr+':'+(p??'auto')+' -> '+e.name+': '+e.message); }
  }
  return out;
})()`;
ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true } }));
ws.onmessage = ev => { const m = JSON.parse(ev.data); if (m.id === 1) { console.log((m.result.result.value || [JSON.stringify(m)]).join('\n')); ws.close(); } };
