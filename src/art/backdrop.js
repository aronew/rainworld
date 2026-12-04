// Parallax depth behind a room. The sewers get painted arcades; the upper city uses the district strips.
import { THREE, canvasTexture, loadTexture } from '../render/renderer.js';
import { VIEW_W, VIEW_H, VIEW_TW, VIEW_TH, TILE } from '../config.js';
import { hash2, fbm, hex, mix3, clamp, rng } from '../util.js';

const css = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const cache = new Map();

function skyCanvas(B) { const c = document.createElement('canvas'); c.width = 8; c.height = 360; const g = c.getContext('2d'); const gr = g.createLinearGradient(0, 0, 0, 360); const s = B.sky.map(hex);
  gr.addColorStop(0, css(s[0])); gr.addColorStop(0.55, css(s[1])); gr.addColorStop(1, css(s[2])); g.fillStyle = gr; g.fillRect(0, 0, 8, 360); return c; }

// A wall of arches receding into fog. depth 0 = far, 1 = near.
function arcadeCanvas(B, depth, seed, machine) {
  const W = 1280, H = 720, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'); const R = rng(seed);
  const fog = hex(B.fog), dark = hex(B.void), wall = mix3(mix3(hex(B.brick[1]), fog, 0.72 - depth * 0.25), dark, 0.25 + depth * 0.2), open = mix3(fog, dark, 0.15 + depth * 0.55), rim = mix3(wall, [255, 255, 255], 0.06);
  const id = g.createImageData(W, H), d = id.data;
  const span = depth ? 320 : 213.3334, pier = depth ? 46 : 30, floors = depth ? [[90, 330], [450, 690]] : [[40, 200], [250, 410], [460, 620]];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = (y * W + x) * 4; let col = null, a = 255;
    const u = ((x % span) + span) % span, cxp = span / 2, hw = (span - pier) / 2; let inArch = false, edge = 9;
    for (const [top, bot] of floors) { if (y < top || y > bot) continue; const r = hw, cy = top + r; const dx = Math.abs(u - cxp);
      if (dx < hw) { if (y >= cy) { inArch = true; edge = hw - dx; } else { const dd = Math.sqrt(dx * dx + (cy - y) * (cy - y)); if (dd < r) { inArch = true; edge = r - dd; } } } }
    if (inArch) { if (depth === 0) { col = open; const band = fbm(x / 160, y / 60, seed + 3, 3); col = mix3(col, fog, band * 0.5); if (edge < 5) col = mix3(col, dark, 0.35); } else { a = 0; col = [0, 0, 0]; if (edge < 6) { a = 255; col = mix3(rim, dark, edge < 2 ? 0.1 : 0.45); } } }
    else { const course = Math.floor(y / (depth ? 10 : 7)), bw = depth ? 22 : 15, bx = Math.floor((x + (course & 1) * bw / 2) / bw); const h = hash2(bx, course, seed + 5); let m = 0.86 + h * 0.24; if (y % (depth ? 10 : 7) === 0 || ((x + (course & 1) * bw / 2) % bw) < 1) m *= 0.8;
      const st = fbm(x / 14, y / 190, seed + 7, 2); if (st > 0.58) m *= 1 - (st - 0.58) * 1.1; const dmp = fbm(x / 120, y / 120, seed + 8, 3); m *= 0.82 + dmp * 0.34; col = [wall[0] * m, wall[1] * m, wall[2] * m];
      for (const [top, bot] of floors) { if (y > bot && y < bot + 10) col = mix3(col, dark, 0.45); if (y > bot + 10 && y < bot + 14) col = mix3(col, rim, 0.5); } }
    d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = a; }
  g.putImageData(id, 0, 0);
  // pipes and (for the pump) big machine silhouettes
  const pc = mix3(mix3(hex(B.metal[2]), fog, 0.5 - depth * 0.2), dark, 0.35);
  const n = depth ? 5 : 8; for (let i = 0; i < n; i++) { const hz = R() < 0.55, th = (depth ? 10 : 6) + ((R() * (depth ? 16 : 8)) | 0); g.fillStyle = css(pc);
    if (hz) { const y = (R() * H) | 0; g.fillRect(0, y, W, th); g.fillStyle = css(mix3(pc, [255, 255, 255], 0.1)); g.fillRect(0, y + 1, W, 1); g.fillStyle = css(mix3(pc, dark, 0.5)); g.fillRect(0, y + th - 2, W, 2); for (let x = (R() * 200) | 0; x < W; x += 160 + ((R() * 120) | 0)) { g.fillStyle = css(mix3(pc, dark, 0.3)); g.fillRect(x, y - 2, 7, th + 4); } }
    else { const x = (R() * W) | 0; g.fillRect(x, 0, th, H); g.fillStyle = css(mix3(pc, [255, 255, 255], 0.1)); g.fillRect(x + 1, 0, 1, H); g.fillStyle = css(mix3(pc, dark, 0.5)); g.fillRect(x + th - 2, 0, 2, H); for (let y = (R() * 200) | 0; y < H; y += 150 + ((R() * 120) | 0)) { g.fillStyle = css(mix3(pc, dark, 0.3)); g.fillRect(x - 2, y, th + 4, 7); } } }
  if (machine) { for (let i = 0; i < (depth ? 2 : 3); i++) { const x = (R() * W) | 0, r = (depth ? 120 : 70) + R() * 60, y = 200 + R() * 320; g.strokeStyle = css(mix3(pc, dark, 0.2)); g.lineWidth = depth ? 14 : 8; g.beginPath(); g.arc(x, y, r, 0, 6.3); g.stroke(); g.lineWidth = depth ? 6 : 4; for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3 + i; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); g.stroke(); } g.fillStyle = css(mix3(pc, dark, 0.1)); g.beginPath(); g.arc(x, y, r * 0.22, 0, 6.3); g.fill(); } }
  return c;
}

function layerMesh(tex, order, hTiles, wTiles) { tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.ClampToEdgeWrapping; tex.needsUpdate = true;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false })); m.renderOrder = order; m.frustumCulled = false; m.userData = { hTiles, wTiles }; return m; }

export class Backdrop {
  constructor(scene, room, B, zoneId) { this.scene = scene; this.room = room; this.B = B; this.layers = []; this.zone = zoneId; this.ready = this._build(); }
  async _build() {
    const B = this.B, add = (tex, order, p, hTiles, wTiles, anchor, py) => { const m = layerMesh(tex, order, hTiles, wTiles); this.scene.add(m); this.layers.push({ m, p, py: py ?? p * 0.6, hTiles, wTiles, anchor }); return m; };
    const key = n => this.zone + ':' + n; const get = (n, f) => { if (!cache.has(key(n))) cache.set(key(n), canvasTexture(f())); return cache.get(key(n)).clone(); };
    const sky = get('sky', () => skyCanvas(B)); const sm = add(sky, 0, 0, VIEW_TH + 1, VIEW_TW + 1, 0, 0); sm.material.map.magFilter = THREE.LinearFilter; this.sky = sm;
    if (B.bg.startsWith('district:')) { const d = B.bg.slice(9), base = `assets/districts/${d}/`;
      let [far, mid, near] = await Promise.all(['background_far', 'background_mid', 'background_near'].map(n => loadTexture(base + n + '.png')));
      if (B.bgGrade) { const G = B.bgGrade; [far, mid, near] = [far, mid, near].map((t, i) => { const k = this.zone + ':' + d + i; if (!cache.has(k)) { const im = t.image, c = document.createElement('canvas'); c.width = im.width; c.height = im.height; const g = c.getContext('2d'); if (G.flip) { g.translate(c.width, 0); g.scale(-1, 1); } g.drawImage(im, 0, 0); g.setTransform(1, 0, 0, 1, 0, 0);
            g.globalCompositeOperation = 'color'; g.globalAlpha = G.amount; g.fillStyle = css(hex(G.tint)); g.fillRect(0, 0, c.width, c.height); g.globalAlpha = 1; g.globalCompositeOperation = 'multiply'; g.fillStyle = css(hex(G.mul || 0xffffff)); g.fillRect(0, 0, c.width, c.height);
            g.globalCompositeOperation = 'destination-in'; if (G.flip) { g.translate(c.width, 0); g.scale(-1, 1); } g.drawImage(im, 0, 0); cache.set(k, canvasTexture(c)); } return cache.get(k); }); }
      const mk = (t, order, p, scale, anchor, py) => { const tt = t.clone(); tt.wrapS = THREE.MirroredRepeatWrapping; const w = t.image.width * scale / TILE, h = t.image.height * scale / TILE; const m = add(tt, order, p, h, w, anchor, py); m.material.map.wrapS = THREE.MirroredRepeatWrapping; return m; };
      mk(far, 1, 0.06, 2, 0.5, 0.03); mk(mid, 2, 0.16, 2, 0.34, 0.08); mk(near, 3, 0.3, 2, 0.14, 0.16);
      // the near silhouettes: wreckage between the camera and the room, anchored to the room's floor and sliding faster than the world
      loadTexture(base + 'foreground_overlay.png').then(t => { if (!this.layers.length) return; const tt = t.clone(); tt.wrapS = THREE.MirroredRepeatWrapping; tt.needsUpdate = true; const w = t.image.width / TILE, h = t.image.height / TILE; const m = layerMesh(tt, 38, h, w); m.material.color.setRGB(0.5, 0.55, 0.6); this.scene.add(m); this.layers.push({ m, p: 1.3, py: 0, hTiles: h, wTiles: w, anchor: 0, front: true }); });
    } else { const machine = B.bg === 'machine';
      add(get('far', () => arcadeCanvas(B, 0, 11, machine)), 1, 0.1, VIEW_TH, VIEW_TW, 0.5, 0.05); add(get('mid', () => arcadeCanvas(B, 1, 23, machine)), 2, 0.28, VIEW_TH, VIEW_TW, 0.5, 0.14); }
    // fog sheet between the depth and the play space
    const fc = document.createElement('canvas'); fc.width = 8; fc.height = 128; const fg = fc.getContext('2d'), gr = fg.createLinearGradient(0, 0, 0, 128), f = hex(B.fog); gr.addColorStop(0, css(f, 0.1)); gr.addColorStop(0.6, css(f, 0.3)); gr.addColorStop(1, css(f, 0.62)); fg.fillStyle = gr; fg.fillRect(0, 0, 8, 128);
    const ft = canvasTexture(fc); ft.magFilter = THREE.LinearFilter; add(ft, 5, 0, VIEW_TH + 1, VIEW_TW + 1, 0, 0);
  }
  update(camX, camY) { const room = this.room;
    for (const L of this.layers) { const m = L.m; if (L.p === 0 && L.py === 0) { m.scale.set(L.wTiles, L.hTiles, 1); m.position.set(camX, camY, 0); continue; }
      if (L.front) { m.scale.set(VIEW_TW + 1, L.hTiles, 1); const t = m.material.map; t.repeat.x = (VIEW_TW + 1) / L.wTiles; t.offset.x = (camX * L.p) / L.wTiles - t.repeat.x / 2; const bottom = camY - VIEW_TH / 2; m.position.set(camX, bottom + L.hTiles / 2 - 2.6 - Math.max(0, bottom) * 1.3, 0); m.visible = bottom < 5; continue; }
      // the mesh rides the camera; the texture slides underneath it for horizontal parallax
      m.scale.set(VIEW_TW + 1, L.hTiles, 1); const t = m.material.map; t.repeat.x = (VIEW_TW + 1) / L.wTiles; t.offset.x = (camX * L.p) / L.wTiles - t.repeat.x / 2;
      const span = Math.max(0, room.h - VIEW_TH), tY = span > 0 ? clamp((camY - VIEW_TH / 2) / span, 0, 1) : 0.5; // 0 at the room's floor, 1 at its top
      const slack = (L.hTiles - VIEW_TH); const yoff = L.hTiles >= VIEW_TH ? (0.5 - tY) * slack * 0.9 : (L.anchor - 0.5) * (VIEW_TH - L.hTiles) + (0.5 - tY) * VIEW_TH * L.py * 2;
      m.position.set(camX, camY + yoff, 0); } }
  dispose() { for (const L of this.layers) { this.scene.remove(L.m); L.m.geometry.dispose(); L.m.material.map.dispose(); L.m.material.dispose(); } this.layers.length = 0; }
}
