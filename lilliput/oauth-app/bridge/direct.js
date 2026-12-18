// Direct Sockets side of the Lilliput OAuth spike.
//
// Outbound: the guest's CONNECT host:443 becomes a TCPSocket here. The page
// copies bytes and never sees plaintext: the TLS session is the agent's own.
// Inbound: a TCPServerSocket on 127.0.0.1:<port> receives the OAuth redirect
// from the user's browser and hands it to the proxy, which carries it into
// the guest (helper on :7000 -> agent's loopback listener on the same port).
// Port 0 is a scan: it asks the guest helper which loopback ports listen.

const log = (...a) => console.log('[direct]', ...a);
const conns = new Map();   // id -> conn
const pending = [];        // inbound {id, port} waiting for in_accept
let nextId = 1;

function newConn(kind, port) {
  const c = { id: nextId++, kind, port, state: 0, rx: [], rxLen: 0, rxTotal: 0, txTotal: 0, t0: Date.now(), events: [], eof: false, writer: null, sock: null, tx: Promise.resolve(), out: [] };
  conns.set(c.id, c);
  return c;
}

async function readLoop(c, readable) {
  const reader = readable.getReader(); c.reader = reader;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value && value.byteLength) { c.rx.push(value); c.rxLen += value.byteLength; c.rxTotal += value.byteLength; if (c.kind === 'in') c.events.push((Date.now() - c.t0) + 'ms rx ' + value.byteLength + ' ' + new TextDecoder().decode(value.subarray(0, 40)).replace(/[?\r\n].*/s, '')); }
    }
  } catch (e) { log('read end', c.id, String(e)); }
  c.eof = true; c.events.push((Date.now() - c.t0) + 'ms peer-eof');
}

async function attach(c, sock) {
  c.sock = sock;
  const o = await sock.opened;
  c.writer = o.writable.getWriter();
  c.state = 1;
  readLoop(c, o.readable);
}

function close(c) {
  if (!c || c.closed) return;
  c.closed = true; c.events.push((Date.now() - c.t0) + 'ms close');
  if (c.kind === 'scan') {
    const text = new TextDecoder().decode(concat(c.out));
    c.resolve?.(text);
  }
  (async () => {
    try { await c.tx; await c.writer?.close(); } catch (e) {}   // FIN after all queued bytes
    try { await c.reader?.cancel(); } catch (e) {}
    try { c.reader?.releaseLock(); c.writer?.releaseLock(); } catch (e) {}
    try { await c.sock?.close(); } catch (e) {}
  })();
  if (c.kind !== 'in') setTimeout(() => conns.delete(c.id), 30000);
}

function concat(chunks) {
  let n = 0; for (const b of chunks) n += b.byteLength;
  const out = new Uint8Array(n); let o = 0;
  for (const b of chunks) { out.set(b, o); o += b.byteLength; }
  return out;
}

// --- called from stack.js connect() for each worker request -------------
export const TYPES = new Set(['tcp_open', 'tcp_state', 'tcp_send', 'tcp_recv', 'tcp_close', 'in_accept']);

export function handle(req, streamStatus, streamLen, streamData) {
  streamLen[0] = 0;
  switch (req.type) {
    case 'tcp_open': {
      if (req.port !== 443) { streamStatus[0] = -1; return; }
      const c = newConn('out', req.port);
      log('open', c.id, req.host + ':' + req.port);
      try {
        attach(c, new TCPSocket(req.host, req.port, { noDelay: true })).catch((e) => { log('open failed', req.host, String(e)); c.state = 2; });
      } catch (e) { log('open threw', String(e)); c.state = 2; }
      streamStatus[0] = c.id;
      return;
    }
    case 'tcp_state': {
      const c = conns.get(req.id);
      streamStatus[0] = c ? (c.closed ? 2 : c.state) : 2;
      return;
    }
    case 'tcp_send': {
      const c = conns.get(req.id);
      if (!c || c.closed) { streamStatus[0] = -1; return; }
      if (c.kind === 'scan') { c.out.push(req.data); streamStatus[0] = 0; return; }
      c.txTotal += req.data.byteLength; if (c.kind === 'in') c.events.push((Date.now() - c.t0) + 'ms tx ' + req.data.byteLength);
      c.tx = c.tx.then(() => c.writer.write(req.data)).catch((e) => log('write failed', c.id, String(e)));
      streamStatus[0] = 0;
      return;
    }
    case 'tcp_recv': {
      const c = conns.get(req.id);
      if (!c) { streamStatus[0] = 1; return; }
      let n = 0; const cap = Math.min(req.len, streamData.byteLength);
      while (c.rx.length && n < cap) {
        const b = c.rx[0], take = Math.min(b.byteLength, cap - n);
        streamData.set(b.subarray(0, take), n); n += take;
        if (take === b.byteLength) c.rx.shift(); else c.rx[0] = b.subarray(take);
      }
      c.rxLen -= n;
      streamLen[0] = n;
      // eof only once everything queued has been handed over
      streamStatus[0] = (n === 0 && (c.eof || c.closed) && c.kind !== 'scan') ? 1 : 0;
      return;
    }
    case 'tcp_close': {
      close(conns.get(req.id));
      streamStatus[0] = 0;
      return;
    }
    case 'in_accept': {
      const p = pending.shift();
      if (!p) { streamStatus[0] = -1; return; }
      streamStatus[0] = p.id; streamLen[0] = p.port;
      return;
    }
  }
}

// --- page API ------------------------------------------------------------
const listeners = new Map(); // port -> TCPServerSocket

export async function listen(port) {
  if (listeners.has(port)) return true;
  try {
    const server = new TCPServerSocket('127.0.0.1', { localPort: port });
    const { readable } = await server.opened;
    listeners.set(port, server);
    log('listening on 127.0.0.1:' + port);
    (async () => {
      const r = readable.getReader();
      for (;;) {
        const { value: sock, done } = await r.read();
        if (done) break;
        const c = newConn('in', port);
        // one connection per accept, all served at the same time: Chrome
        // opens spare (preconnect) sockets that may never carry a request
        attach(c, sock).then(() => { pending.push({ id: c.id, port }); log('accepted', c.id, 'on', port); })
          .catch((e) => log('accept failed', String(e)));
      }
    })();
    return true;
  } catch (e) { log('listen', port, 'failed', String(e)); return false; }
}

export function scan(timeoutMs = 10000) {
  const c = newConn('scan', 0);
  c.state = 1;
  return new Promise((resolve) => {
    c.resolve = resolve;
    pending.push({ id: c.id, port: 0 });
    setTimeout(() => { if (!c.closed) close(c); }, timeoutMs);
  });
}

export function stats() {
  return { conns: [...conns.values()].map((c) => ({ id: c.id, kind: c.kind, port: c.port, state: c.state, closed: !!c.closed, eof: c.eof, rxLen: c.rxLen, rx: c.rxTotal, tx: c.txTotal, ev: c.events })), listening: [...listeners.keys()] };
}
