// Pixel-art painting tools for the creature art.
//   Pix  - a plain RGBA raster with hard-edged primitives (details, eyes, whiskers, outlines, compositing).
//   Form - a tiny sculpting canvas: balls, tubes and plates build a height field with a material per pixel; render() lights it
//          from the top-left and quantises the light into the material's ramp, so shading comes out as clean deliberate
//          clusters (no dither), with contact shadows where one form passes in front of another and a tinted outline.
export const ramp = (...hexes) => hexes.map(h => [(h >> 16) & 255, (h >> 8) & 255, h & 255]);
export const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
export const dim = (R, k) => R.map(c => mul(c, k));                       // a whole ramp darker (far-side limbs)
export const darker = R => [mul(R[0], 0.72), ...R.slice(0, -1)];          // a ramp shifted one step down (markings)
export const lighter = R => [...R.slice(1), mix(R[R.length - 1], [255, 255, 255], 0.35)];
export const rampOf = (lo, hi, n = 4) => Array.from({ length: n }, (_, i) => mix(lo, hi, i / (n - 1)));
const INK = [10, 8, 14];
export const inkOf = R => mix(R[0], INK, 0.62);                            // the tinted outline colour for a coat
export const rampFrom = (c, hi) => [mul(c, 0.45), mul(c, 0.7), c, hi || mix(c, [255, 255, 255], 0.3)];
// a head's outline is left open where the neck joins it, so head and body read as one animal
export function openNeck(P, px, py, r) {
  const src = P.d.slice(), al = (x, y) => (x < 0 || y < 0 || x >= P.w || y >= P.h) ? 0 : src[(y * P.w + x) * 4 + 3];
  for (let y = Math.floor(py - r); y <= py + r; y++) for (let x = Math.floor(px - r); x <= px + r; x++) { if (Math.hypot(x + 0.5 - px, y + 0.5 - py) > r || !al(x, y)) continue; if (!al(x - 1, y) || !al(x + 1, y) || !al(x, y - 1) || !al(x, y + 1)) P.clear(x, y); }
}

export class Pix {
  constructor(w, h) { this.w = w; this.h = h; this.d = new Uint8ClampedArray(w * h * 4); }
  set(x, y, c, a = 255) { x = Math.floor(x); y = Math.floor(y); if (x < 0 || y < 0 || x >= this.w || y >= this.h) return; const o = (y * this.w + x) * 4; this.d[o] = c[0]; this.d[o + 1] = c[1]; this.d[o + 2] = c[2]; this.d[o + 3] = a; }
  clear(x, y) { x = Math.floor(x); y = Math.floor(y); if (x < 0 || y < 0 || x >= this.w || y >= this.h) return; this.d[(y * this.w + x) * 4 + 3] = 0; }
  get(x, y) { x = Math.floor(x); y = Math.floor(y); if (x < 0 || y < 0 || x >= this.w || y >= this.h) return 0; return this.d[(y * this.w + x) * 4 + 3]; }
  col(x, y) { x = Math.floor(x); y = Math.floor(y); const o = (y * this.w + x) * 4; return [this.d[o], this.d[o + 1], this.d[o + 2]]; }
  // paint only where something is already drawn (markings that must stay inside the silhouette)
  on(x, y, c) { if (this.get(x, y)) this.set(x, y, c); }
  rect(x, y, w, h, c) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c); }
  line(x0, y0, x1, y1, c, th = 1) {
    x0 = Math.floor(x0); y0 = Math.floor(y0); x1 = Math.floor(x1); y1 = Math.floor(y1);
    const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let e = dx - dy, k = 0;
    for (; ;) {
      if (th <= 1) this.set(x0, y0, c); else this.rect(x0 - ((th - 1) >> 1), y0 - ((th - 1) >> 1), th, th, c);
      if ((x0 === x1 && y0 === y1) || k++ > 900) break;
      const e2 = 2 * e; if (e2 > -dy) { e -= dy; x0 += sx; } if (e2 < dx) { e += dx; y0 += sy; }
    }
  }
  tri(ax, ay, bx, by, cx, cy, c) { this.poly([[ax, ay], [bx, by], [cx, cy]], c); }
  poly(pts, c) {
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    for (let y = Math.floor(y0); y <= Math.ceil(y1); y++) for (let x = Math.floor(x0); x <= Math.ceil(x1); x++) if (inPoly(pts, x + 0.5, y + 0.5)) this.set(x, y, c);
  }
  disc(cx, cy, r, c) { for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) { const dx = x + 0.5 - cx, dy = y + 0.5 - cy; if (dx * dx + dy * dy <= r * r) this.set(x, y, c); } }
  blit(src, dx = 0, dy = 0) {
    for (let y = 0; y < src.h; y++) for (let x = 0; x < src.w; x++) { const o = (y * src.w + x) * 4; if (src.d[o + 3]) this.set(x + dx, y + dy, [src.d[o], src.d[o + 1], src.d[o + 2]], src.d[o + 3]); }
    return this;
  }
  // LEGACY (old art still uses these two until it is repainted)
  ell(cx, cy, rx, ry, R, o = {}) { const rot = o.rot || 0, cs = Math.cos(rot), sn = Math.sin(rot), m = Math.ceil(Math.max(rx, ry)) + 1; const n = R.length;
    for (let j = -m; j <= m; j++) for (let i = -m; i <= m; i++) { const u = (i * cs + j * sn) / rx, v = (-i * sn + j * cs) / ry, d = u * u + v * v; if (d > 1) continue;
      const l = 0.5 - (i / m) * 0.22 - (j / m) * 0.55 - d * 0.18; let c = R[Math.max(0, Math.min(n - 1, Math.floor(l * n)))];
      if (o.belly && v > 0.35) c = o.belly[Math.min(o.belly.length - 1, Math.floor((v - 0.35) * 3))]; this.set(cx + i, cy + j, c); } }
  limb(x0, y0, x1, y1, w0, w1, R) { const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0)) + 1; for (let i = 0; i <= n; i++) { const t = i / n, r = (w0 + (w1 - w0) * t) / 2; this.ell(Math.round(x0 + (x1 - x0) * t), Math.round(y0 + (y1 - y0) * t), Math.max(0.6, r), Math.max(0.6, r), R); } }
  // a one pixel contour around everything drawn so far
  outline(c = INK, a = 255) {
    const w = this.w, h = this.h, src = this.d.slice(); const al = (x, y) => (x < 0 || y < 0 || x >= w || y >= h) ? 0 : src[(y * w + x) * 4 + 3];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!al(x, y) && (al(x - 1, y) || al(x + 1, y) || al(x, y - 1) || al(x, y + 1))) this.set(x, y, c, a);
    return this;
  }
  mirrorX() { const w = this.w, h = this.h, o = new Pix(w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const s = (y * w + x) * 4, t = (y * w + (w - 1 - x)) * 4; o.d[t] = this.d[s]; o.d[t + 1] = this.d[s + 1]; o.d[t + 2] = this.d[s + 2]; o.d[t + 3] = this.d[s + 3]; } return o; }
  canvas() { const c = document.createElement('canvas'); c.width = this.w; c.height = this.h; const g = c.getContext('2d'); g.putImageData(new ImageData(this.d, this.w, this.h), 0, 0); return c; }
}
function inPoly(pts, x, y) { let inside = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inside = !inside; } return inside; }
function segDist(px, py, ax, ay, bx, by) { const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1; let t = ((px - ax) * dx + (py - ay) * dy) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t; return Math.hypot(px - ax - dx * t, py - ay - dy * t); }

// frames laid out in a grid (rows wrap so big creatures stay inside texture limits) -> { canvas, cols }
export function sheetOf(frames, maxW = 2048) {
  const w = frames[0].w, h = frames[0].h, cols = Math.max(1, Math.min(frames.length, Math.floor(maxW / w))), rows = Math.ceil(frames.length / cols);
  const c = document.createElement('canvas'); c.width = w * cols; c.height = h * rows; const g = c.getContext('2d');
  frames.forEach((f, i) => g.putImageData(new ImageData(f.d, w, h), (i % cols) * w, Math.floor(i / cols) * h));
  return { canvas: c, cols, fw: w, fh: h, n: frames.length };
}
export function strip(frames) { return sheetOf(frames, 1e9).canvas; }

const LIGHT = (() => { const v = [-0.5, -0.64, 0.58], n = Math.hypot(v[0], v[1], v[2]); return [v[0] / n, v[1] / n, v[2] / n]; })();

export class Form {
  constructor(w, h) { this.w = w; this.h = h; this.H = new Float32Array(w * h); this.M = new Uint8Array(w * h); this.mats = [null]; this.stack = []; this.tx = 0; this.ty = 0; this.cs = 1; this.sn = 0; this.rot = 0; }
  // a material: a dark -> light ramp. opts: lo/hi (light range mapped across the ramp), bias, flat (fixed tone index), ol (outline colour)
  mat(R, o = {}) { this.mats.push({ R, n: R.length, lo: o.lo ?? -0.04, hi: o.hi ?? 0.95, bias: o.bias || 0, flat: o.flat, ol: o.ol || mix(R[0], INK, 0.62) }); return this.mats.length - 1; }
  // local frames: everything drawn between push and pop is placed at (x, y) and turned by rot (clockwise on screen)
  push(x, y, rot = 0) { this.stack.push([this.tx, this.ty, this.cs, this.sn, this.rot]); const [X, Y] = this.pt(x, y); const r = this.rot + rot; this.tx = X; this.ty = Y; this.rot = r; this.cs = Math.cos(r); this.sn = Math.sin(r); return this; }
  pop() { [this.tx, this.ty, this.cs, this.sn, this.rot] = this.stack.pop(); return this; }
  pt(x, y) { return [this.tx + x * this.cs - y * this.sn, this.ty + x * this.sn + y * this.cs]; }
  _put(x, y, h, m, o) {
    const i = y * this.w + x, cur = this.M[i];
    if (o.on && !(Array.isArray(o.on) ? o.on.includes(cur) : o.on === cur)) return;
    if (o.paint) { if (cur) this.M[i] = m; return; }
    if (!cur) { if (o.inside) return; this.H[i] = h; this.M[i] = m; return; }
    if (o.under) return;
    const a = this.H[i];
    if (o.k) { const d = Math.max(0, 1 - Math.abs(a - h) / o.k); if (h >= a) this.M[i] = m; this.H[i] = Math.max(a, h) + o.k * 0.25 * d * d; return; }
    if (h > a) { this.H[i] = h; this.M[i] = m; }
  }
  // an ellipsoid. opts: rot, z (base height), hz (bulge, default the smaller radius), k (smooth blend into what is below),
  // pat(u, v) -> material override, under / inside / paint / on (see _put)
  ball(cx, cy, rx, ry, m, o = {}) {
    [cx, cy] = this.pt(cx, cy); const rot = this.rot + (o.rot || 0), cs = Math.cos(rot), sn = Math.sin(rot), R = Math.max(rx, ry) + 1, z = o.z || 0, hz = o.hz ?? Math.min(rx, ry);
    for (let y = Math.max(0, Math.floor(cy - R)); y <= Math.min(this.h - 1, Math.ceil(cy + R)); y++) for (let x = Math.max(0, Math.floor(cx - R)); x <= Math.min(this.w - 1, Math.ceil(cx + R)); x++) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy, u = (dx * cs + dy * sn) / rx, v = (-dx * sn + dy * cs) / ry, d = u * u + v * v; if (d > 1) continue;
      let mm = m; if (o.pat) { mm = o.pat(u, v) || m; } this._put(x, y, z + hz * Math.sqrt(1 - d), mm, o);
    }
    return this;
  }
  // a rounded, tapering limb. pat(t, v): t along the limb 0..1, v across it (-1 the left side when walking a -> b, i.e. the top of a limb drawn left to right)
  tube(x0, y0, r0, x1, y1, r1, m, o = {}) {
    [x0, y0] = this.pt(x0, y0); [x1, y1] = this.pt(x1, y1); const R = Math.max(r0, r1) + 1, z = o.z || 0, hz = o.hz ?? 1, dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy || 1e-6;
    for (let y = Math.max(0, Math.floor(Math.min(y0, y1) - R)); y <= Math.min(this.h - 1, Math.ceil(Math.max(y0, y1) + R)); y++) for (let x = Math.max(0, Math.floor(Math.min(x0, x1) - R)); x <= Math.min(this.w - 1, Math.ceil(Math.max(x0, x1) + R)); x++) {
      const px = x + 0.5 - x0, py = y + 0.5 - y0; let t = (px * dx + py * dy) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t; const r = r0 + (r1 - r0) * t, ex = px - dx * t, ey = py - dy * t, d2 = ex * ex + ey * ey; if (d2 > r * r) continue;
      let mm = m; if (o.pat) { const side = dx * py - dy * px; mm = o.pat(t, (side < 0 ? -1 : 1) * Math.sqrt(d2) / r) || m; } this._put(x, y, z + hz * Math.sqrt(r * r - d2), mm, o);
    }
    return this;
  }
  // a chain of tubes through points [[x, y, r], ...]
  curve(pts, m, o = {}) { for (let i = 0; i < pts.length - 1; i++) this.tube(pts[i][0], pts[i][1], pts[i][2], pts[i + 1][0], pts[i + 1][1], pts[i + 1][2], m, o); return this; }
  // a flat plate (ears, feathers, beaks, fins). opts: z, bevel (edge width that slopes away), slope [gx, gy] tilts the whole plate
  poly(pts, m, o = {}) {
    pts = pts.map(p => this.pt(p[0], p[1])); const z = o.z || 0, bev = o.bevel || 0, sl = o.slope; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const [x, y] of pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    for (let y = Math.max(0, Math.floor(y0)); y <= Math.min(this.h - 1, Math.ceil(y1)); y++) for (let x = Math.max(0, Math.floor(x0)); x <= Math.min(this.w - 1, Math.ceil(x1)); x++) {
      const px = x + 0.5, py = y + 0.5; if (!inPoly(pts, px, py)) continue; let h = z;
      if (bev) { let e = 1e9; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) e = Math.min(e, segDist(px, py, pts[i][0], pts[i][1], pts[j][0], pts[j][1])); h += Math.min(bev, e) * (o.rise ?? 1); }
      if (sl) h += (px - x0) * sl[0] + (py - y0) * sl[1]; this._put(x, y, h, m, o);
    }
    return this;
  }
  // re-material every drawn pixel for which f(x, y, material) returns a material
  repaint(f) { for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) { const i = y * this.w + x; if (this.M[i]) { const m = f(x, y, this.M[i]); if (m) this.M[i] = m; } } return this; }
  matAt(x, y) { x = Math.floor(x); y = Math.floor(y); return x < 0 || y < 0 || x >= this.w || y >= this.h ? 0 : this.M[y * this.w + x]; }
  // light the height field. opts: outline (default true), shadow (contact shadow strength), edge (silhouette drop), step (what counts as "in front of")
  render(o = {}) {
    const { w, h, H, M, mats } = this, T = new Int8Array(w * h), edge = o.edge ?? 1.5, step = o.step ?? 2.2, shadow = o.shadow ?? 0.34, crease = o.crease ?? 0.16;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, m = M[i]; if (!m) continue; const mt = mats[m]; if (mt.flat != null) { T[i] = mt.flat; continue; }
      const hc = H[i]; let occ = 0;
      const df = (inb, j, bit) => { if (!inb || !M[j]) return -edge; const v = H[j] - hc; if (v > step) { occ |= bit; return NaN; } return v < -edge ? -edge : v; };
      let l = df(x > 0, i - 1, 1), r = df(x < w - 1, i + 1, 4), u = df(y > 0, i - w, 2), d = df(y < h - 1, i + w, 8);
      if (l !== l) l = r === r ? -r : 0; if (r !== r) r = -l; if (u !== u) u = d === d ? -d : 0; if (d !== d) d = -u;
      const gx = (r - l) / 2, gy = (d - u) / 2, inv = 1 / Math.hypot(gx, gy, 1); let lum = (-gx * LIGHT[0] - gy * LIGHT[1] + LIGHT[2]) * inv;
      if (occ & 3) lum -= shadow; else if (occ) lum -= crease;
      const t = (lum + mt.bias - mt.lo) / (mt.hi - mt.lo); T[i] = Math.max(0, Math.min(mt.n - 1, Math.floor(t * mt.n)));
    }
    // tidy: a lone pixel of a tone inside one material joins its neighbours, so clusters stay deliberate
    for (let pass = 0; pass < 2; pass++) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x, m = M[i]; if (!m || mats[m].flat != null) continue; const t = T[i]; let same = 0, cnt = 0, sum = 0;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, y > 0 ? i - w : -1, y < h - 1 ? i + w : -1]) { if (j < 0 || M[j] !== m) continue; cnt++; sum += T[j]; if (T[j] === t) same++; }
      if (cnt >= 2 && same === 0) T[i] = Math.round(sum / cnt);
    }
    const P = new Pix(w, h); for (let i = 0; i < w * h; i++) { const m = M[i]; if (!m) continue; const c = mats[m].R[T[i]], q = i * 4; P.d[q] = c[0]; P.d[q + 1] = c[1]; P.d[q + 2] = c[2]; P.d[q + 3] = 255; }
    if (o.outline !== false) {
      const at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h) ? 0 : M[y * w + x];
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { if (M[y * w + x]) continue; const m = at(x, y + 1) || at(x + 1, y) || at(x - 1, y) || at(x, y - 1); if (m) P.set(x, y, o.outline && o.outline !== true ? o.outline : mats[m].ol); }
    }
    return P;
  }
}
