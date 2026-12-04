// Terrain from the kit's dual-grid atlas, plus the growth that hangs off it. One 512 px canvas per chunk and layer.
import { TILE, CHUNK } from '../config.js';
import { hash2, fbm, hashStr } from '../util.js';

const css = (c, m = 1) => `rgb(${Math.min(255, c[0] * m) | 0},${Math.min(255, c[1] * m) | 0},${Math.min(255, c[2] * m) | 0})`;

// The kit's hand-drawn floating islands, fitted to a thin slab n tiles wide: mossy rim on top, ragged roots underneath.
const slabCache = new Map();
function slabArt(kit, n) { const key = kit.zone + ':' + n; if (slabCache.has(key)) return slabCache.get(key); const im = kit.plat[n <= 5 ? 0 : n <= 9 ? 1 : 2], sw = im.width - 16, sh = im.height - 16, w = n * TILE + 8, h = Math.ceil(sh * w / sw);
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(im, 8, 8, sw, sh, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h), a = d.data; for (let k = 3; k < a.length; k += 4) a[k] = a[k] >= 120 ? 255 : 0; g.putImageData(d, 0, 0); slabCache.set(key, c); return c; }

export class TilePainter {
  constructor(room, B, kit) { this.room = room; this.B = B; this.kit = kit; this.W = room.w; this.H = room.h; this.seed = hashStr(room.id) & 0xffff; this._slabs(); }
  // r counts rows down from the room's top; outside the room is rock except through gate mouths
  solid(c, r) { return this.room.baseSolid(c, this.H - 1 - r); }
  // rock that the tile atlas draws: everything except the thin floating slabs, which get island art instead
  rock(c, r) { return this.solid(c, r) && !(c >= 0 && r >= 0 && c < this.W && r < this.H && this.slab[r * this.W + c]); }
  _slabs() { const W = this.W, H = this.H; this.slab = new Uint8Array(W * H); this.slabs = [];
    for (let r = 2; r < H - 2; r++) for (let c = 1; c < W - 1; c++) { if (!this.solid(c, r) || this.solid(c - 1, r)) continue; let n = 0, ok = true; while (c + n < W && this.solid(c + n, r)) { if (this.solid(c + n, r - 1) || this.solid(c + n, r + 1)) ok = false; n++; }
      if (ok && n >= 3 && n <= 15 && c + n < W - 1) { this.slabs.push({ c, r, n, flip: hash2(c, r, this.seed + 20) < 0.5 }); for (let k = 0; k < n; k++) this.slab[r * W + c + k] = 1; } c += n; } }
  paintChunk(cx, cy) { const N = CHUNK * TILE, c0 = cx * CHUNK, r0 = cy * CHUNK, tiles = this.kit.tiles, S = this.B.sil, sd = this.seed; let main = null, back = null, front = null, gM, gB, gF;
    const mk = () => { const c = document.createElement('canvas'); c.width = N; c.height = N; return c; };
    // --- terrain: one tile per grid corner, chosen by which of the four cells around it are rock
    for (let vy = r0; vy <= r0 + CHUNK; vy++) for (let vx = c0; vx <= c0 + CHUNK; vx++) { const m = (this.rock(vx - 1, vy - 1) ? 1 : 0) | (this.rock(vx, vy - 1) ? 2 : 0) | (this.rock(vx - 1, vy) ? 4 : 0) | (this.rock(vx, vy) ? 8 : 0); if (!m) continue;
      if (!main) { main = mk(); gM = main.getContext('2d'); gM.imageSmoothingEnabled = false; } gM.drawImage(tiles[m], (vx - c0) * TILE - TILE / 2, (vy - r0) * TILE - TILE / 2); }
    for (const sl of this.slabs) { if (sl.c + sl.n + 1 < c0 || sl.c - 1 > c0 + CHUNK || sl.r + 3 < r0 || sl.r - 1 > r0 + CHUNK) continue; const art = slabArt(this.kit, sl.n), x = (sl.c - c0) * TILE - 4, y = (sl.r - r0) * TILE - 2; if (!main) { main = mk(); gM = main.getContext('2d'); gM.imageSmoothingEnabled = false; }
      if (sl.flip) { gM.save(); gM.translate(x + art.width, y); gM.scale(-1, 1); gM.drawImage(art, 0, 0); gM.restore(); } else gM.drawImage(art, x, y); }
    // --- growth: roots and moss hanging under every overhang (in front of the rat), sprouts on the ground (behind it)
    for (let r = r0; r < r0 + CHUNK; r++) for (let c = c0; c < c0 + CHUNK; c++) { if (this.solid(c, r)) continue; const X = (c - c0) * TILE, Y = (r - r0) * TILE;
      if (this.rock(c, r - 1)) { let room = 0; while (room < 5 && !this.solid(c, r + room)) room++; const maxLen = room * TILE - 12;
        // moss gathers in clumps: each one a solid ragged tooth, long in its middle, with a few roots running on past it
        for (let px = 0; px < TILE; px++) { const wx = c * TILE + px, n = fbm(wx / 46, r * 2.7, sd + 2, 3), k = Math.max(0, n - 0.47) * 3.4, h = hash2(wx, r, sd + 1); if (!front) { front = mk(); gF = front.getContext('2d'); }
          const edge = fbm(wx / 5, r * 9.1, sd + 5, 2), fuzz = 1 + (edge * 4 | 0); gF.fillStyle = css(S.strand); gF.fillRect(X + px, Y - 3, 1, 3 + fuzz);                       // a soft underside everywhere
          if (k <= 0) continue; const body = Math.min(maxLen, (k * 40 * (0.35 + 0.9 * edge)) | 0); if (body > 2) gF.fillRect(X + px, Y, 1, body);
          if (h < 0.05 * Math.min(1, k * 2)) { const len = Math.min(maxLen, body + 8 + (hash2(wx, r, sd + 4) ** 2 * 120 * Math.min(1, k * 1.5) | 0)); gF.fillRect(X + px, Y, 1, len); if (len > 30) gF.fillRect(X + px - 1, Y + len - 4 - (len * 0.2 | 0), 3, 3); } } }
      if (this.solid(c, r + 1)) { const gy = Y + TILE;   // ground line
        for (let px = 0; px < TILE; px++) { const wx = c * TILE + px, n = fbm(wx / 70, r * 3.3, sd + 6, 3), h = hash2(wx, r, sd + 7);
          if (n > 0.47 && h < 0.3) { if (!front) { front = mk(); gF = front.getContext('2d'); } const t = 1 + (hash2(wx, r, sd + 8) * 3.2 | 0); gF.fillStyle = css(S.rim, 0.72 + hash2(wx, r, sd + 9) * 0.4); gF.fillRect(X + px, gy - t - 1, 1, t + 1); }
          const s = fbm(wx / 95, r * 5.1, sd + 10, 2); if (s > 0.6 && h > 0.8) { if (!back) { back = mk(); gB = back.getContext('2d'); } const tall = 5 + (hash2(wx, r, sd + 11) ** 1.6 * (s - 0.5) * 150 | 0), lean = hash2(wx, r, sd + 12) < 0.5 ? -1 : 1; const hh = Math.min(tall, TILE * 2 - 6);
            for (let k = 0; k < hh; k++) { const ox = k > hh * 0.6 ? lean : 0; gB.fillStyle = css(S.accent, 0.42 + 0.58 * (k / hh)); gB.fillRect(X + px + ox, gy - 2 - k, 1, 1); } if (hh > 9) { gB.fillStyle = css(S.accent, 0.9); gB.fillRect(X + px + lean, gy - 2 - (hh * 0.55 | 0), 2, 1); gB.fillRect(X + px - lean, gy - 2 - (hh * 0.8 | 0), 2, 1); } } } } }
    return { main, back, front }; }
}
