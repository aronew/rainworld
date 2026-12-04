// node tools/pack.mjs — builds dist/: the game with its images packed into a few JSON files (path -> base64), for hosts that prefer few files.
// dist/index.html fetches the packs, turns each image into a blob: URL and redirects <img>.src to it; the game code is unchanged.
import { readFileSync, writeFileSync, mkdirSync, rmSync, readdirSync, statSync, cpSync } from 'node:fs';
import { join } from 'node:path';
const root = new URL('..', import.meta.url).pathname, dist = join(root, 'dist'); rmSync(dist, { recursive: true, force: true }); mkdirSync(join(dist, 'packs'), { recursive: true });
for (const d of ['src', 'vendor', 'data']) cpSync(join(root, d), join(dist, d), { recursive: true });
mkdirSync(join(dist, 'assets/rat'), { recursive: true }); cpSync(join(root, 'assets/rat/manifest.json'), join(dist, 'assets/rat/manifest.json'));
const files = []; const walk = d => { for (const f of readdirSync(join(root, d))) { const p = d + '/' + f; statSync(join(root, p)).isDirectory() ? walk(p) : p.endsWith('.png') && files.push(p); } }; walk('assets');
const packs = []; let cur = {}, size = 0; for (const p of files) { const b = readFileSync(join(root, p)).toString('base64'); if (size + b.length > 4.6e6 && size) { packs.push(cur); cur = {}; size = 0; } cur[p] = b; size += b.length; } packs.push(cur);
const names = packs.map((p, i) => { const n = `packs/images_${i + 1}.json`; writeFileSync(join(dist, n), '{\n' + Object.entries(p).map(([k, v]) => JSON.stringify(k) + ':' + JSON.stringify(v)).join(',\n') + '\n}\n'); return n; });
const loader = `<script>
window.__packReady = (async () => { const map = {}; await Promise.all(${JSON.stringify(names)}.map(async n => { const j = await (await fetch(n)).json(); for (const k in j) { const s = atob(j[k]), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); map[k] = URL.createObjectURL(new Blob([u], { type: 'image/png' })); } }));
  const d = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src'); Object.defineProperty(HTMLImageElement.prototype, 'src', { configurable: true, get: d.get, set(v) { d.set.call(this, map[String(v).replace(/^\\.\\//, '')] || v); } }); })();
</script>`;
writeFileSync(join(dist, 'index.html'), readFileSync(join(root, 'index.html'), 'utf8').replace('<script type="importmap">', loader + '\n<script type="importmap">'));
console.log('images', files.length, 'packs', names.length, packs.map(p => Object.keys(p).length).join('+'));
