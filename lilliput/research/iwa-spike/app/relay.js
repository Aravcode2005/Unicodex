// Callback relay experiment (Claude Code). No credentials.
// Listens on a high loopback port (Chrome allows >= 32768) and pipes every
// accepted connection to 127.0.0.1:<target>, where the real, unmodified Claude
// Code login listener waits. In Lilliput the target would be the guest; here
// it is a Claude Code process on the same machine, started with a throwaway
// HOME. Proves: browser redirect -> IWA listener -> Claude's own /callback.
const logEl = document.getElementById('log');
const log = (m) => { logEl.textContent += m + '\n'; console.log('[relay] ' + m); };
const target = Number(new URLSearchParams(location.search).get('target'));
const info = { target, listenPort: null, conns: 0, up: 0, down: 0, requestLine: null, responseLine: null, error: null };
window.__relay = info;

function firstLine(bytes) { return new TextDecoder().decode(bytes).split('\r\n')[0]; }

async function pipe(readable, writable, dir) {
  const r = readable.getReader(), w = writable.getWriter();
  try {
    for (;;) {
      const { value, done } = await r.read();
      if (done) break;
      if (dir === 'up' && !info.requestLine) info.requestLine = firstLine(value);
      if (dir === 'down' && !info.responseLine) info.responseLine = firstLine(value);
      info[dir] += value.length;
      await w.write(value);
    }
  } catch (e) { /* peer closed */ }
  try { await w.close(); } catch (e) {}
}

async function handle(conn) {
  const c = await conn.opened;
  const up = new TCPSocket('127.0.0.1', target);
  const u = await up.opened;
  info.conns++;
  await Promise.all([pipe(c.readable, u.writable, 'up'), pipe(u.readable, c.writable, 'down')]);
}

(async () => {
  try {
    const server = new TCPServerSocket('127.0.0.1');
    const { readable, localPort } = await server.opened;
    info.listenPort = localPort;
    log(`listening on 127.0.0.1:${localPort}, relaying to 127.0.0.1:${target}`);
    const r = readable.getReader();
    for (;;) {
      const { value: conn, done } = await r.read();
      if (done) break;
      handle(conn).catch((e) => { info.error = String(e); log('relay error ' + e); });
    }
  } catch (e) { info.error = String(e); log('ERROR ' + e); }
})();
