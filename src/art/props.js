// Hand-drawn-by-code pixel props. Every function returns a canvas; colors come from the district palette.
import { hash2, hex, mix3, fbm, rng } from '../util.js';
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, w | 0); c.height = Math.max(1, h | 0); return c; };
const css = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const sh = (c, m) => [Math.min(255, c[0] * m), Math.min(255, c[1] * m), Math.min(255, c[2] * m)];
const R = (g, c, x, y, w, h) => { g.fillStyle = css(c); g.fillRect(x | 0, y | 0, w | 0, h | 0); };
const IRON = [38, 36, 40], IRON_L = [86, 84, 90], IRON_D = [16, 15, 18];

// a round pipe seen side-on: `len` px long, `th` px thick; rust blooms and flange rings
function tube(g, x, y, len, th, B, seed, vertical) {
  const base = hex(B.metal[0]), dark = hex(B.metal[2]), lite = hex(B.metal[1]), rust = hex(B.metal[3]);
  for (let i = 0; i < len; i++) for (let j = 0; j < th; j++) { const t = j / (th - 1); let c = t < 0.12 ? sh(dark, 0.9) : t < 0.3 ? lite : t < 0.42 ? sh(lite, 1.18) : t < 0.7 ? base : t < 0.9 ? dark : sh(dark, 0.55);
    const n = fbm(i / 18 + seed, j / 6, seed, 3); if (n > 0.58) c = mix3(c, sh(rust, 0.6 + t * 0.3 > 0.8 ? 0.7 : 1 - t * 0.5), Math.min(0.75, (n - 0.58) * 4)); if (hash2(i, j, seed) < 0.05) c = sh(c, 0.85);
    const streak = fbm(i / 3 + seed, 0.5, seed + 2, 2); if (streak > 0.7 && t > 0.5) c = sh(c, 0.82);
    g.fillStyle = css(c); if (vertical) g.fillRect(x + j, y + i, 1, 1); else g.fillRect(x + i, y + j, 1, 1); }
}
function flange(g, x, y, th, B, vertical) { const d = hex(B.metal[2]), l = hex(B.metal[1]); const w = 6, e = 3;
  if (vertical) { R(g, d, x - e, y, th + e * 2, w); R(g, l, x - e, y, th + e * 2, 1); R(g, sh(d, 0.5), x - e, y + w - 1, th + e * 2, 1); for (let i = 1; i < th + e * 2 - 1; i += 4) R(g, sh(l, 1.2), x - e + i, y + 2, 1, 2); }
  else { R(g, d, x, y - e, w, th + e * 2); R(g, l, x, y - e, w, 1); R(g, l, x, y - e, 1, th + e * 2); R(g, sh(d, 0.5), x + w - 1, y - e, 1, th + e * 2); R(g, sh(d, 0.5), x, y + th + e - 1, w, 1); for (let i = 1; i < th + e * 2 - 1; i += 4) R(g, sh(l, 1.2), x + 2, y - e + i, 2, 1); } }
export function pipeH(lenPx, th, B, seed) { const c = mk(lenPx, th + 14), g = c.getContext('2d'); const r = rng(seed); tube(g, 0, 7, lenPx, th, B, seed, false);
  for (let x = 20 + ((r() * 60) | 0); x < lenPx - 10; x += 90 + ((r() * 110) | 0)) flange(g, x, 7, th, B, false);
  for (let x = 50 + ((r() * 40) | 0); x < lenPx - 10; x += 120 + ((r() * 60) | 0)) { R(g, IRON, x, 0, 3, th + 12); R(g, IRON_L, x, 0, 1, th + 12); R(g, IRON_D, x - 2, 0, 7, 2); } // hanger straps
  return c; }
export function pipeV(lenPx, th, B, seed) { const c = mk(th + 10, lenPx), g = c.getContext('2d'); const r = rng(seed); tube(g, 5, 0, lenPx, th, B, seed, true);
  for (let y = 14 + ((r() * 50) | 0); y < lenPx - 8; y += 80 + ((r() * 100) | 0)) flange(g, 5, y, th, B, true); return c; }

export function lamp(B) { const c = mk(26, 44), g = c.getContext('2d');
  R(g, IRON_D, 4, 0, 4, 6); R(g, IRON, 5, 1, 2, 4); R(g, IRON, 6, 4, 9, 2); R(g, IRON_L, 6, 4, 9, 1); R(g, IRON, 13, 6, 2, 9); R(g, IRON_L, 13, 6, 1, 9);    // wall plate, arm, drop
  R(g, IRON, 8, 15, 12, 3); R(g, IRON_L, 8, 15, 12, 1); R(g, IRON_D, 7, 17, 14, 2);                                                                              // cap
  const glow = [255, 214, 140], hot = [255, 246, 214]; R(g, glow, 10, 19, 8, 13); R(g, hot, 12, 21, 4, 9); R(g, sh(glow, 0.8), 10, 30, 8, 2);                    // glass
  for (const x of [9, 13, 18]) R(g, IRON, x, 19, 1, 14); R(g, IRON, 9, 25, 10, 1); R(g, IRON_D, 9, 33, 10, 2); R(g, IRON, 12, 35, 4, 2);                       // cage
  return c; }

export function chain(lenPx, heavy, hook, seed) { const w = heavy ? 10 : 6, c = mk(w + 8, lenPx + (hook ? 12 : 0)), g = c.getContext('2d'); const cx = (c.width / 2) | 0, col = heavy ? [112, 104, 96] : [70, 66, 66], d = sh(col, 0.5), l = sh(col, 1.35);
  const lh = heavy ? 8 : 6; for (let y = 0, i = 0; y < lenPx; y += lh - 2, i++) { if (i & 1) { R(g, col, cx - 1, y, 2, lh); R(g, l, cx - 1, y, 1, lh - 1); } else { const hw = heavy ? 3 : 2; R(g, d, cx - hw, y, hw * 2, lh); R(g, col, cx - hw, y, hw * 2, 1); R(g, col, cx - hw, y, 1, lh); R(g, col, cx + hw - 1, y, 1, lh); R(g, col, cx - hw, y + lh - 1, hw * 2, 1); g.clearRect(cx - hw + 1, y + 1, hw * 2 - 2, lh - 2); R(g, l, cx - hw, y + 1, 1, 2); } }
  if (hook) { const y = lenPx; R(g, col, cx - 1, y, 2, 5); R(g, col, cx - 4, y + 4, 8, 2); R(g, col, cx - 4, y + 4, 2, 6); R(g, col, cx - 4, y + 9, 6, 2); R(g, l, cx - 4, y + 4, 1, 5); }
  return c; }
// climbables: readable at a glance, brighter and thicker than the dressing
export function climbHang(kind, lenPx, B, seed) {
  if (kind === 'chain') { const c = chain(lenPx - 10, true, false, seed), g = c.getContext('2d'); const cx = (c.width / 2) | 0; R(g, [150, 138, 120], cx - 4, lenPx - 12, 8, 2); R(g, [150, 138, 120], cx - 4, lenPx - 12, 2, 8); R(g, [150, 138, 120], cx + 2, lenPx - 12, 2, 8); R(g, [96, 88, 78], cx - 4, lenPx - 5, 8, 2); return c; }
  const c = mk(16, lenPx), g = c.getContext('2d'), cx = 8;
  if (kind === 'rope') { const a = [176, 150, 104], b = [124, 100, 66]; for (let y = 0; y < lenPx; y++) { const k = (y >> 1) & 1; R(g, k ? a : b, cx - 2, y, 4, 1); R(g, sh(a, 1.15), cx - 2 + ((y >> 1) % 3), y, 1, 1); R(g, sh(b, 0.6), cx + 1, y, 1, 1); } for (let y = 26; y < lenPx - 8; y += 44) { R(g, a, cx - 4, y, 8, 5); R(g, b, cx - 4, y + 3, 8, 2); R(g, sh(a, 1.2), cx - 3, y, 5, 1); } R(g, b, cx - 3, lenPx - 6, 6, 3); for (let i = -3; i <= 3; i += 2) R(g, a, cx + i, lenPx - 3, 1, 3); }
  else if (kind === 'cable') { const a = [44, 46, 54], l = [98, 104, 118]; for (let y = 0; y < lenPx; y++) { R(g, a, cx - 2, y, 5, 1); R(g, l, cx - 1, y, 1, 1); R(g, [20, 20, 26], cx + 2, y, 1, 1); } for (let y = 20; y < lenPx - 6; y += 36) { R(g, [200, 170, 70], cx - 3, y, 7, 3); R(g, [120, 96, 40], cx - 3, y + 2, 7, 1); } R(g, [190, 96, 60], cx - 2, lenPx - 5, 5, 3); R(g, [240, 200, 120], cx - 1, lenPx - 2, 3, 2); }
  else { const a = [158, 150, 140], d = [80, 76, 72]; for (let y = 0; y < lenPx; y++) { R(g, (y % 6) < 3 ? a : d, cx - 1, y, 2, 1); R(g, (y % 6) < 3 ? d : a, cx + 1, y, 1, 1); } for (let y = 16; y < lenPx - 6; y += 30) { R(g, [214, 208, 196], cx - 3, y, 7, 4); R(g, [130, 126, 120], cx - 3, y + 3, 7, 1); } R(g, a, cx - 3, lenPx - 4, 7, 4); }
  return c; }
export function climbWall(kind, lenPx, side, B, seed) { // side: +1 the wall is on the right of the cell, -1 on the left; drawn hugging x = 0 (flip for the other side)
  const c = mk(24, lenPx), g = c.getContext('2d'); const r = rng(seed);
  if (kind === 'pipe') { tube(g, 4, 0, lenPx, 9, { ...B, metal: [0xa8683a, 0xd08a4c, 0x6a3c26, 0x4f8a70] }, seed, true); for (let y = 10; y < lenPx; y += 32) { R(g, IRON, 0, y, 16, 4); R(g, IRON_L, 0, y, 16, 1); R(g, IRON_D, 0, y + 3, 16, 1); R(g, IRON_L, 1, y + 1, 1, 1); R(g, IRON_L, 14, y + 1, 1, 1); } }
  else if (kind === 'conduit') { const a = [120, 126, 132], l = [176, 182, 188], d = [62, 66, 74]; for (let y = 0; y < lenPx; y++) { R(g, d, 3, y, 1, 1); R(g, l, 4, y, 2, 1); R(g, a, 6, y, 3, 1); R(g, d, 9, y, 2, 1); } for (let y = 12; y < lenPx; y += 48) { R(g, d, 0, y, 14, 10); R(g, a, 1, y + 1, 12, 8); R(g, l, 1, y + 1, 12, 1); R(g, d, 6, y + 4, 2, 2); } for (let y = 36; y < lenPx; y += 48) { R(g, d, 1, y, 12, 3); R(g, l, 1, y, 12, 1); } }
  else if (kind === 'lath') { const a = hex(B.cap[0]), l = hex(B.cap[2]), d = hex(B.capDark); R(g, sh(d, 1.2), 2, 0, 3, lenPx); R(g, sh(d, 1.2), 14, 0, 3, lenPx); R(g, a, 2, 0, 1, lenPx); R(g, a, 14, 0, 1, lenPx); for (let y = 5; y < lenPx; y += 10) { const o = (r() * 3) | 0; R(g, a, 0, y, 19 - o, 4); R(g, l, 0, y, 19 - o, 1); R(g, d, 0, y + 3, 19 - o, 1); R(g, IRON_D, 3, y + 1, 1, 1); R(g, IRON_D, 15, y + 1, 1, 1); } }
  else { const a = [92, 118, 54], d = [56, 76, 36], w = [96, 74, 50], l = [146, 176, 78]; let x = 6; for (let y = 0; y < lenPx; y++) { if (y % 5 === 0) x = Math.max(3, Math.min(10, x + ((r() * 3) | 0) - 1)); R(g, w, x, y, 3, 1); R(g, sh(w, 1.3), x, y, 1, 1); R(g, sh(w, 0.6), x + 2, y, 1, 1); if (r() < 0.2) { const s = r() < 0.5 ? -1 : 1, lx = x + (s > 0 ? 3 : -5); R(g, r() < 0.5 ? a : d, lx, y, 5, 3); R(g, l, lx + 1, y, 3, 1); R(g, d, lx + (s > 0 ? 4 : 0), y + 1, 1, 2); } } }
  return c; }

export function rail(lenPx) { const c = mk(lenPx, 30), g = c.getContext('2d'), a = [58, 46, 42], l = [104, 82, 66], d = [26, 22, 22]; R(g, a, 0, 2, lenPx, 3); R(g, l, 0, 2, lenPx, 1); R(g, d, 0, 4, lenPx, 1); R(g, a, 0, 15, lenPx, 2); R(g, l, 0, 15, lenPx, 1);
  for (let x = 1; x < lenPx - 2; x += 31) { R(g, a, x, 0, 3, 30); R(g, l, x, 0, 1, 30); R(g, d, x + 2, 3, 1, 27); R(g, a, x - 1, 0, 5, 2); } for (let x = 0; x < lenPx; x++) if (hash2(x, 3, lenPx) < 0.1) R(g, [124, 74, 44], x, 2 + (hash2(x, 5, 1) < 0.5 ? 0 : 13), 2, 2); return c; }
export function rubble(B, s) { const c = mk(44, 18), g = c.getContext('2d'); const r = rng((s * 9999) | 0); const n = 6 + ((r() * 6) | 0);
  for (let i = 0; i < n; i++) { const x = (r() * r() * 34) | 0, w = 6 + ((r() * 8) | 0), h = 4 + ((r() * 4) | 0), y = 18 - h - ((r() * Math.max(0, 9 - x / 3)) | 0); const col = r() < 0.7 ? hex(B.brick[(r() * B.brick.length) | 0]) : hex(B.cap[(r() * B.cap.length) | 0]); R(g, sh(col, 0.9), x, y, w, h); R(g, sh(col, 1.15), x, y, w, 1); R(g, sh(col, 0.55), x, y + h - 1, w, 1); R(g, sh(col, 0.7), x + w - 1, y, 1, h); }
  return c; }
export function grate(wPx) { const c = mk(wPx, 14), g = c.getContext('2d'); R(g, IRON_D, 0, 0, wPx, 14); R(g, IRON, 0, 10, wPx, 4); R(g, IRON_L, 0, 10, wPx, 1); for (let x = 3; x < wPx - 2; x += 8) { R(g, [190, 204, 210], x, 0, 5, 10); R(g, [120, 140, 150], x, 7, 5, 3); } R(g, IRON, 0, 0, 3, 14); R(g, IRON, wPx - 3, 0, 3, 14); return c; }
// a round culvert in the back wall with a ring of cut stone and iron bars
export function drain(B, seed) { const N = 76, c = mk(N, N), g = c.getContext('2d'), id = g.createImageData(N, N), d = id.data, cap = B.cap.map(hex), dk = hex(B.capDark), voidC = hex(B.void);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const dx = x - N / 2 + 0.5, dy = y - N / 2 + 0.5, r = Math.hypot(dx, dy), o = (y * N + x) * 4; let col = null;
    if (r < 26) { col = sh(voidC, 1 + Math.max(0, dy) / 60); if (r > 22) col = sh(dk, 0.5); if (((x + 2) % 9) < 2 && r < 25) col = dy < -6 ? IRON_L : IRON; if (Math.abs(dy + 6) < 1.5 && r < 25) col = IRON; }
    else if (r < 37) { const a = Math.atan2(dy, dx), seg = Math.floor((a + Math.PI) / (Math.PI * 2) * 14), fa = ((a + Math.PI) / (Math.PI * 2) * 14) % 1; col = cap[(hash2(seg, 1, seed) * cap.length) | 0]; let m = 0.85 + hash2(seg, 2, seed) * 0.25; if (fa < 0.08) m *= 0.55; if (r < 27.5) m *= 0.6; if (r > 35.5) m *= 0.6; if (dy < 0 && r > 33) m *= 1.2; if (hash2(x, y, seed) < 0.08) m *= 0.88; col = sh(col, m); }
    if (col) { d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = 255; } }
  g.putImageData(id, 0, 0); const moss = B.moss.map(hex); for (let x = 16; x < 60; x++) { const h = (hash2(x, 9, seed) * 9) | 0; if (hash2(x, 8, seed) < 0.6) for (let y = 0; y < h; y++) R(g, moss[(hash2(x, y, seed) * 4) | 0], x, 62 + y - Math.abs(x - 38) / 5, 1, 1); } return c; }
// falling water, tileable vertically; scrolled by the room view
export function fallStrip(B, w) { const h = 64, c = mk(w, h), g = c.getContext('2d'), id = g.createImageData(w, h), d = id.data, f = hex(B.water.foam), s = hex(B.water.shallow);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = (y * w + x) * 4, e = Math.min(x, w - 1 - x) / (w / 2); const n = hash2(x, 0, 7) * 0.6 + 0.4 * Math.sin((y / h) * Math.PI * 2 * (1 + (hash2(x, 1, 7) * 3 | 0)) + hash2(x, 2, 7) * 6.28) * 0.5 + 0.25; const col = mix3(s, f, Math.max(0, Math.min(1, n + 0.25))); d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2]; d[o + 3] = (0.45 + 0.5 * n) * (0.45 + 0.55 * e) * 255; }
  g.putImageData(id, 0, 0); return c; }
// a slanted shaft of light from a grate: additive, drawn in the glow scene
export function shaft(wPx, hPx, slant) { const c = mk(wPx + Math.abs(slant) + 40, hPx), g = c.getContext('2d'), id = g.createImageData(c.width, hPx), d = id.data;
  for (let y = 0; y < hPx; y++) { const t = y / hPx, spread = 6 + t * 26, cx = 20 + wPx / 2 + (slant > 0 ? slant * t : -slant * (1 - t) + slant * 0), half = wPx / 2 + spread; for (let x = 0; x < c.width; x++) { const dx = Math.abs(x - cx) / half; if (dx >= 1) continue; const o = (y * c.width + x) * 4, a = (1 - dx * dx) * (1 - t) * (0.75 + 0.25 * Math.sin(x * 0.9 - t * 3)) * (1 - Math.max(0, 0.06 - t) * 14); d[o] = 255; d[o + 1] = 255; d[o + 2] = 255; d[o + 3] = Math.max(0, a) * 255; } }
  g.putImageData(id, 0, 0); return c; }

// ---------- the shelter-kit furniture: climbing poles, wires to run along, ledges to drop through ----------
// Drawn like the terrain: near-black metal with one lit edge, so they read as silhouettes against the fog.
const silC = (B, k) => { const a = B.sil.ink, b = B.sil.rim; return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k]; };
export function pole(lenPx, B, seed) { const c = mk(12, lenPx), g = c.getContext('2d'), r = rng(seed), body = silC(B, 0.34), lit = silC(B, 1.0), dk = silC(B, 0.08);
  R(g, body, 4, 0, 4, lenPx); R(g, lit, 4, 0, 1, lenPx); R(g, dk, 7, 0, 1, lenPx);
  for (let y = 10 + ((r() * 14) | 0); y < lenPx - 8; y += 26 + ((r() * 20) | 0)) { R(g, body, 2, y, 8, 4); R(g, lit, 2, y, 8, 1); R(g, dk, 2, y + 3, 8, 1); }   // collars
  R(g, body, 2, 0, 8, 3); R(g, lit, 2, 0, 8, 1); R(g, body, 1, lenPx - 4, 10, 4); R(g, lit, 1, lenPx - 4, 10, 1); return c; }
export function wire(lenPx, B, seed) { const c = mk(lenPx, 12), g = c.getContext('2d'), r = rng(seed), body = silC(B, 0.34), lit = silC(B, 1.0), dk = silC(B, 0.08);
  R(g, body, 0, 0, lenPx, 4); R(g, lit, 0, 0, lenPx, 1); R(g, dk, 0, 3, lenPx, 1);
  for (let x = 12 + ((r() * 16) | 0); x < lenPx - 10; x += 34 + ((r() * 26) | 0)) { R(g, body, x, 0, 4, 7); R(g, lit, x, 0, 1, 6); if (r() < 0.5) R(g, dk, x + 1, 7, 1, 2 + ((r() * 3) | 0)); }   // clamps, the odd drip of rust
  R(g, body, 0, 0, 3, 8); R(g, lit, 0, 0, 1, 8); R(g, body, lenPx - 3, 0, 3, 8); return c; }
export function ledge(wPx, B, seed) { const c = mk(wPx, 14), g = c.getContext('2d'), r = rng(seed), body = silC(B, 0.26), lit = silC(B, 1.0), dk = silC(B, 0.06);
  R(g, body, 0, 0, wPx, 6); R(g, lit, 0, 0, wPx, 1); R(g, dk, 0, 5, wPx, 1); for (let x = 6 + ((r() * 8) | 0); x < wPx - 4; x += 14 + ((r() * 12) | 0)) R(g, dk, x, 1, 1, 4);   // plank seams
  for (const x of [2, wPx - 6]) { R(g, body, x, 6, 4, 8); R(g, lit, x, 6, 1, 8); } return c; }
