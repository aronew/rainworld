// A tiny pixel-art canvas: hard-edged primitives with ramp shading, then an outline pass. Used to paint every creature.
import { hash2 } from '../util.js';
export const ramp = (...hexes) => hexes.map(h => [(h >> 16) & 255, (h >> 8) & 255, h & 255]);
export class Pix {
  constructor(w, h) { this.w = w; this.h = h; this.d = new Uint8ClampedArray(w * h * 4); }
  set(x, y, c, a = 255) { x |= 0; y |= 0; if (x < 0 || y < 0 || x >= this.w || y >= this.h) return; const o = (y * this.w + x) * 4; this.d[o] = c[0]; this.d[o + 1] = c[1]; this.d[o + 2] = c[2]; this.d[o + 3] = a; }
  get(x, y) { if (x < 0 || y < 0 || x >= this.w || y >= this.h) return 0; return this.d[(y * this.w + x) * 4 + 3]; }
  rect(x, y, w, h, c) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, c); }
  // shaded ellipse: ramp is dark -> light; light comes from the top-left. opts: fur (speckle), belly (lighter underside colour), rot (radians)
  ell(cx, cy, rx, ry, R, o = {}) { const rot = o.rot || 0, cs = Math.cos(rot), sn = Math.sin(rot), m = Math.ceil(Math.max(rx, ry)) + 1; const n = R.length;
    for (let j = -m; j <= m; j++) for (let i = -m; i <= m; i++) { const u = (i * cs + j * sn) / rx, v = (-i * sn + j * cs) / ry, d = u * u + v * v; if (d > 1) continue;
      let l = 0.5 - (i / m) * 0.22 - (j / m) * 0.55 - d * 0.18; if (o.fur) l += (hash2(cx + i, cy + j, o.fur) - 0.5) * 0.3; let c = R[Math.max(0, Math.min(n - 1, Math.floor(l * n)))];
      if (o.belly && v > 0.35) c = o.belly[Math.min(o.belly.length - 1, Math.floor((v - 0.35) * 3 + (hash2(i, j, 3) < 0.3 ? 1 : 0)))]; this.set(cx + i, cy + j, c); } }
  line(x0, y0, x1, y1, c, th = 1) { x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1); const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let e = dx - dy, k = 0;
    for (; ;) { if (th <= 1) this.set(x0, y0, c); else this.rect(x0 - ((th - 1) >> 1), y0 - ((th - 1) >> 1), th, th, c); if ((x0 === x1 && y0 === y1) || k++ > 600) break; const e2 = 2 * e; if (e2 > -dy) { e -= dy; x0 += sx; } if (e2 < dx) { e += dx; y0 += sy; } } }
  // tapered limb from (x0,y0) to (x1,y1), thickness w0 -> w1
  limb(x0, y0, x1, y1, w0, w1, R) { const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0)) + 1; for (let i = 0; i <= n; i++) { const t = i / n, r = (w0 + (w1 - w0) * t) / 2; this.ell(Math.round(x0 + (x1 - x0) * t), Math.round(y0 + (y1 - y0) * t), Math.max(0.6, r), Math.max(0.6, r), R); } }
  tri(ax, ay, bx, by, cx, cy, c) { const x0 = Math.floor(Math.min(ax, bx, cx)), x1 = Math.ceil(Math.max(ax, bx, cx)), y0 = Math.floor(Math.min(ay, by, cy)), y1 = Math.ceil(Math.max(ay, by, cy)); const s = (px, py, qx, qy, rx, ry) => (px - rx) * (qy - ry) - (qx - rx) * (py - ry);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const d1 = s(x, y, ax, ay, bx, by), d2 = s(x, y, bx, by, cx, cy), d3 = s(x, y, cx, cy, ax, ay); if (!((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0))) this.set(x, y, c); } }
  outline(c = [14, 12, 16], a = 255) { const w = this.w, h = this.h, src = this.d.slice(); const al = (x, y) => (x < 0 || y < 0 || x >= w || y >= h) ? 0 : src[(y * w + x) * 4 + 3];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!al(x, y) && (al(x - 1, y) || al(x + 1, y) || al(x, y - 1) || al(x, y + 1))) this.set(x, y, c, a); return this; }
  mirrorX() { const w = this.w, h = this.h, o = new Pix(w, h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const s = (y * w + x) * 4, t = (y * w + (w - 1 - x)) * 4; o.d[t] = this.d[s]; o.d[t + 1] = this.d[s + 1]; o.d[t + 2] = this.d[s + 2]; o.d[t + 3] = this.d[s + 3]; } return o; }
  canvas() { const c = document.createElement('canvas'); c.width = this.w; c.height = this.h; const g = c.getContext('2d'); g.putImageData(new ImageData(this.d, this.w, this.h), 0, 0); return c; }
}
// several frames side by side -> one strip canvas
export function strip(frames) { const w = frames[0].w, h = frames[0].h, c = document.createElement('canvas'); c.width = w * frames.length; c.height = h; const g = c.getContext('2d'); frames.forEach((f, i) => g.putImageData(new ImageData(f.d, w, h), i * w, 0)); return c; }
