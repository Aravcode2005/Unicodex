// Lilliput persistence: keeps the guest's /root (agent configuration and, once
// signed in, the agents' own credential files) and /work (user files) across
// browser refreshes, in this origin's IndexedDB.
//
// It does what Emscripten's IDBFS does. This QEMU-wasm build was linked without
// IDBFS, and rebuilding it is not needed for this:
//   1. restore(): before QEMU boots, copy saved files from IndexedDB into the
//      in-memory filesystem (MEMFS) that QEMU's 9P server shares with the guest.
//   2. start(): while the VM runs, every few seconds walk those directories and
//      write changed files back to IndexedDB (and delete removed ones). It also
//      saves when the tab is hidden and when QEMU exits.
//
// Security notes (also in docs/LIMITATIONS.md):
//   - Data stays in this browser profile, scoped to this origin. Nothing leaves it.
//   - IndexedDB is not encrypted against other code running on the same origin,
//     so serve Lilliput from its own origin with no third-party scripts.
//   - "Forget saved data" (or ?reset=1) deletes everything, including logins.
//   - A file the guest is writing at the moment of a save can be captured
//     half-written; the next save (5 s later) replaces it.
(function () {
  const DB_NAME = 'lilliput-persist', STORE = 'files', DB_VERSION = 1;
  const ROOTS = ['/pack/rootfs/root', '/pack/rootfs/work'];
  const MAX_FILE = 256 * 1024 * 1024; // skip anything bigger (not expected under /root)
  const INTERVAL_MS = 5000;

  const state = { restored: 0, saved: 0, deleted: 0, saves: 0, lastSave: null, persisted: null, error: null };
  let FS = null, known = new Map(), saving = null, timer = null;

  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  function readAll(db) {
    return new Promise((resolve, reject) => {
      const out = [];
      const t = db.transaction(STORE, 'readonly');
      const cur = t.objectStore(STORE).openCursor();
      cur.onsuccess = () => {
        const c = cur.result;
        if (c) { out.push([c.key, c.value]); c.continue(); }
      };
      t.oncomplete = () => resolve(out);
      t.onerror = () => reject(t.error);
    });
  }

  function writeBatch(db, puts, dels) {
    return new Promise((resolve, reject) => {
      const t = db.transaction(STORE, 'readwrite');
      const s = t.objectStore(STORE);
      for (const [k, v] of puts) s.put(v, k);
      for (const k of dels) s.delete(k);
      t.oncomplete = resolve;
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error);
    });
  }

  const ms = (d) => (d instanceof Date ? d.getTime() : Number(d));

  // path -> { type, mode, mtime, size, target? } for everything under the roots
  function walk() {
    const out = new Map();
    const visit = (p) => {
      let st;
      try { st = FS.lstat(p); } catch (e) { return; }
      const base = { mode: st.mode, mtime: ms(st.mtime), size: st.size };
      if (FS.isDir(st.mode)) {
        out.set(p, { type: 'dir', ...base, size: 0 });
        for (const name of FS.readdir(p)) if (name !== '.' && name !== '..') visit(p + '/' + name);
      } else if (FS.isLink(st.mode)) {
        out.set(p, { type: 'link', ...base, target: FS.readlink(p) });
      } else if (FS.isFile(st.mode)) {
        out.set(p, { type: 'file', ...base });
      }
    };
    for (const r of ROOTS) visit(r);
    return out;
  }

  const sig = (e) => `${e.type}|${e.mode}|${e.size}|${e.mtime}|${e.target || ''}`;

  async function restore(fs) {
    FS = fs;
    try {
      if (navigator.storage && navigator.storage.persist) state.persisted = await navigator.storage.persist();
    } catch (e) { /* best effort */ }
    const db = await openDB();
    const entries = (await readAll(db)).sort((a, b) => a[0].length - b[0].length);
    for (const [p, v] of entries) {
      try {
        if (v.type === 'dir') {
          FS.mkdirTree(p);
          FS.chmod(p, v.mode & 0o7777);
        } else {
          FS.mkdirTree(p.slice(0, p.lastIndexOf('/')));
          try { FS.unlink(p); } catch (e) { /* not there yet */ }
          if (v.type === 'link') FS.symlink(v.target, p);
          else {
            FS.writeFile(p, v.data);
            FS.chmod(p, v.mode & 0o7777);
            FS.utime(p, v.mtime, v.mtime);
          }
        }
        state.restored++;
      } catch (e) {
        console.warn('[persist] could not restore', p, e);
      }
    }
    db.close();
    known = new Map([...walk()].map(([p, e]) => [p, sig(e)]));
    console.log(`[persist] restored ${state.restored} entries from IndexedDB`);
    return state.restored;
  }

  async function save() {
    if (!FS) return;
    if (saving) return saving;
    saving = (async () => {
      const cur = walk();
      const puts = [], dels = [];
      for (const [p, e] of cur) {
        if (known.get(p) === sig(e)) continue;
        if (e.type === 'file') {
          if (e.size > MAX_FILE) continue;
          puts.push([p, { ...e, data: FS.readFile(p) }]);
        } else puts.push([p, e]);
      }
      for (const p of known.keys()) if (!cur.has(p)) dels.push(p);
      if (puts.length || dels.length) {
        const db = await openDB();
        await writeBatch(db, puts, dels);
        db.close();
        state.saved += puts.length;
        state.deleted += dels.length;
      }
      known = new Map([...cur].map(([p, e]) => [p, sig(e)]));
      state.saves++;
      state.lastSave = new Date().toISOString();
    })().catch((e) => { state.error = String(e); console.error('[persist] save failed', e); })
      .finally(() => { saving = null; });
    return saving;
  }

  function start() {
    if (timer) return;
    timer = setInterval(save, INTERVAL_MS);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') save(); });
    window.addEventListener('pagehide', () => { save(); });
  }

  function reset() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.deleteDatabase(DB_NAME);
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
      req.onblocked = () => resolve(false);
    });
  }

  // Read-only listing for the page and for tests: which paths are saved.
  async function list() {
    const db = await openDB();
    const all = await readAll(db);
    db.close();
    return all.map(([p, v]) => ({ path: p, type: v.type, size: v.size }));
  }

  // Read one saved file as text (for tests and the page; not used for secrets).
  async function readText(path) {
    const db = await openDB();
    const v = await new Promise((resolve, reject) => {
      const r = db.transaction(STORE, 'readonly').objectStore(STORE).get(path);
      r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
    });
    db.close();
    return v && v.data ? new TextDecoder().decode(v.data) : null;
  }

  window.lilliputPersist = { restore, save, start, reset, list, readText, state, ROOTS };
})();
