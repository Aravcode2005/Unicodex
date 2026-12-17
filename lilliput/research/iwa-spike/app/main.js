// Lilliput Direct Sockets spike.
// Answers two questions, with no credentials:
//   1. Can this app open raw TCP to the internet (no Fetch, no CORS, no proxy)?
//      If a real TLS server answers our ClientHello with a ServerHello, then a
//      guest's own TLS client could run end to end over this socket.
//   2. Can this app listen on 127.0.0.1:1455 and receive an OAuth-style
//      loopback redirect from an ordinary browser tab?
// Results go to window.__results (read by run-spike.mjs) and to the page.

const logEl = document.getElementById('log');
const results = { env: {}, tests: [] };
window.__results = results;
window.__done = false;

function log(msg) {
  logEl.textContent += msg + '\n';
  console.log('[spike] ' + msg);
}

function hexToBytes(hex) {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16);
  return out;
}

function withTimeout(promise, ms, what) {
  return Promise.race([
    promise,
    new Promise((_, rej) => setTimeout(() => rej(new Error(what + ' timed out after ' + ms + ' ms')), ms)),
  ]);
}

// Read until at least `want` bytes have arrived (or the stream ends).
async function readAtLeast(reader, want) {
  let buf = new Uint8Array(0);
  while (buf.length < want) {
    const { value, done } = await reader.read();
    if (done) break;
    const next = new Uint8Array(buf.length + value.length);
    next.set(buf); next.set(value, buf.length);
    buf = next;
  }
  return buf;
}

async function record(name, fn) {
  const t0 = performance.now();
  try {
    const detail = await fn();
    results.tests.push({ name, pass: true, ms: Math.round(performance.now() - t0), detail });
    log('PASS ' + name + ' :: ' + JSON.stringify(detail));
  } catch (e) {
    results.tests.push({ name, pass: false, ms: Math.round(performance.now() - t0), error: String(e) });
    log('FAIL ' + name + ' :: ' + e);
  }
}

// Test 1: plain HTTP over a raw TCP socket. The browser's Fetch is not involved,
// so no Origin header is sent and no CORS check applies.
async function rawHttp(host) {
  const sock = new TCPSocket(host, 80);
  const { readable, writable, remoteAddress, remotePort } = await withTimeout(sock.opened, 10000, 'connect');
  const w = writable.getWriter();
  await w.write(new TextEncoder().encode(`HEAD / HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\n\r\n`));
  const r = readable.getReader();
  const bytes = await withTimeout(readAtLeast(r, 12), 10000, 'read');
  const statusLine = new TextDecoder().decode(bytes).split('\r\n')[0];
  await sock.close().catch(() => {});
  return { remoteAddress, remotePort, statusLine };
}

// Test 2: send a real TLS ClientHello (generated offline by make-clienthello.py)
// and check that the server replies with a TLS handshake record whose first
// message is ServerHello (record type 0x16, handshake type 0x02).
async function rawTlsHello(host, hex) {
  const sock = new TCPSocket(host, 443);
  const { readable, writable, remoteAddress } = await withTimeout(sock.opened, 10000, 'connect');
  const w = writable.getWriter();
  await w.write(hexToBytes(hex));
  const r = readable.getReader();
  const bytes = await withTimeout(readAtLeast(r, 6), 10000, 'read');
  await sock.close().catch(() => {});
  const recordType = bytes[0], version = (bytes[1] << 8) | bytes[2], hsType = bytes[5];
  const ok = recordType === 0x16 && hsType === 0x02;
  if (!ok) throw new Error('unexpected reply: ' + Array.from(bytes.slice(0, 8)).map(b => b.toString(16).padStart(2, '0')).join(' '));
  return { remoteAddress, tlsRecord: 'handshake(0x16)', recordVersion: '0x' + version.toString(16), firstMessage: 'ServerHello(0x02)' };
}

// Test 3: listen on 127.0.0.1:1455 (Codex's registered OAuth callback port),
// accept ONE connection, return a small HTML page, and report the request line.
// run-spike.mjs then opens http://localhost:1455/auth/callback?code=TEST... in
// an ordinary tab to play the provider's redirect. No real code is involved.
async function loopbackListener() {
  const server = new TCPServerSocket('127.0.0.1', { localPort: 1455 });
  const { readable, localAddress, localPort } = await withTimeout(server.opened, 5000, 'listen');
  log(`listening on ${localAddress}:${localPort}`);
  window.__listening = true;
  const conns = readable.getReader();
  const { value: conn } = await withTimeout(conns.read(), 60000, 'accept');
  const c = await conn.opened;
  const r = c.readable.getReader();
  const bytes = await withTimeout(readAtLeast(r, 16), 10000, 'read request');
  const requestLine = new TextDecoder().decode(bytes).split('\r\n')[0];
  const body = '<!doctype html><title>Lilliput</title><p>Callback reached the Lilliput app. You can close this tab.</p>';
  const w = c.writable.getWriter();
  await w.write(new TextEncoder().encode(
    `HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: ${body.length}\r\nConnection: close\r\n\r\n${body}`));
  await conn.close().catch(() => {});
  await server.close().catch(() => {});
  return { localAddress, localPort, requestLine };
}

async function main() {
  results.env = {
    userAgent: navigator.userAgent,
    crossOriginIsolated: self.crossOriginIsolated,
    origin: location.origin,
    hasTCPSocket: typeof TCPSocket !== 'undefined',
    hasTCPServerSocket: typeof TCPServerSocket !== 'undefined',
    hasUDPSocket: typeof UDPSocket !== 'undefined',
  };
  log('env ' + JSON.stringify(results.env));
  if (!results.env.hasTCPSocket) {
    log('Direct Sockets API not exposed in this context; stopping.');
    window.__done = true;
    return;
  }

  // Start the listener first so the harness can hit it while the other tests run.
  const listenerDone = record('loopback listener 127.0.0.1:1455 receives redirect', loopbackListener);

  await record('raw TCP + HTTP to example.com:80', () => rawHttp('example.com'));
  const hellos = await (await fetch('/clienthellos.json')).json();
  for (const h of hellos) {
    await record(`raw TLS ClientHello -> ServerHello from ${h.host}:443`, () => rawTlsHello(h.host, h.hex));
  }
  await listenerDone;
  window.__done = true;
  log('done');
}

main();
