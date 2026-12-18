// Packs a site folder into a signed web bundle (Isolated Web App).
// usage: node bundle.mjs <site-dir> <out-dir>
// The app's origin is derived from signing-key.pem, which is created on first use
// and must never be committed.
import fs from 'fs'; import path from 'path'; import crypto from 'crypto';
import { BundleBuilder } from 'wbn';
import { IntegrityBlockSigner, NodeCryptoSigningStrategy, WebBundleId } from 'wbn-sign';
const OUT = path.resolve(process.argv[3]), KEY = path.join(OUT, 'signing-key.pem');
const SITE = path.resolve(process.argv[2]);
const SKIP = new Set(['pack/rootfs/codex', 'mockServiceWorker.js']);
if (!fs.existsSync(KEY)) fs.writeFileSync(KEY, crypto.generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
const key = crypto.createPrivateKey(fs.readFileSync(KEY));
const id = new WebBundleId(key);
const origin = id.serializeWithIsolatedWebAppOrigin(); // isolated-app://<id>/
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.wasm': 'application/wasm' };
const b = new BundleBuilder();
let total = 0;
function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name), rel = path.relative(SITE, full).split(path.sep).join('/');
    if (SKIP.has(rel)) continue;
    const st = fs.statSync(full); if (st.isDirectory()) { walk(full); continue; }
    let body = fs.readFileSync(full);
    if (rel === 'manifest.json') { const m = JSON.parse(body); m.files = m.files.filter((f) => f.p !== 'pack/rootfs/codex'); body = Buffer.from(JSON.stringify(m)); }
    // a new version per build (minutes since 2026), so Chrome takes it as an update
    if (rel === '.well-known/manifest.webmanifest') { const m = JSON.parse(body); m.version = `1.0.${Math.floor((Date.now() - Date.UTC(2026, 0, 1)) / 60000)}`; body = Buffer.from(JSON.stringify(m)); console.log('version', m.version); fs.writeFileSync(path.join(OUT, 'version.txt'), m.version); }
    total += body.length;
    b.addExchange(origin + rel, 200, { 'content-type': types[path.extname(rel)] || 'application/octet-stream' }, body);
    if (rel === 'index.html') b.addExchange(origin, 200, { 'content-type': 'text/html' }, body);
  }
}
walk(SITE);
console.log('files total', (total / 1048576).toFixed(0), 'MiB');
const bundle = b.createBundle();
const { signedWebBundle } = await new IntegrityBlockSigner(bundle, id.serialize(), [new NodeCryptoSigningStrategy(key)], true).sign();
fs.writeFileSync(path.join(OUT, 'lilliput.swbn'), signedWebBundle);
fs.writeFileSync(path.join(OUT, 'origin.txt'), origin.replace(/\/$/, ''));
console.log('origin', origin, 'bundle', (signedWebBundle.length / 1048576).toFixed(0), 'MiB');
