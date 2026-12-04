// Terrain from the kit's dual-grid atlas, shaded and dressed. One 512 px canvas per chunk and layer.
// The atlas gives the silhouette and its rim; this adds what makes it a place: masonry that only shows where lamplight reaches it,
// moss and roots under every overhang, mounds, ferns and reeds on the ground, creepers down the walls, cables slung between ceilings.
import { TILE, CHUNK } from '../config.js';
import { hash2, fbm, hashStr, rng, hex } from '../util.js';

const css = (c, m = 1) => `rgb(${Math.min(255, c[0] * m) | 0},${Math.min(255, c[1] * m) | 0},${Math.min(255, c[2] * m) | 0})`;
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const LAMP_R = 8.5 * TILE;

// The kit's hand-drawn floating islands, fitted to a thin slab n tiles wide: mossy rim on top, ragged roots underneath.
const slabCache = new Map();
function slabArt(kit, n) { const key = kit.zone + ':' + n; if (slabCache.has(key)) return slabCache.get(key); const im = kit.plat[n <= 5 ? 0 : n <= 9 ? 1 : 2], sw = im.width - 16, sh = im.height - 16, w = n * TILE + 8, h = Math.ceil(sh * w / sw);
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(im, 8, 8, sw, sh, 0, 0, w, h);
  const d = g.getImageData(0, 0, w, h), a = d.data; for (let k = 3; k < a.length; k += 4) a[k] = a[k] >= 120 ? 255 : 0; g.putImageData(d, 0, 0); slabCache.set(key, c); return c; }

export class TilePainter {
  constructor(room, B, kit, decor) { this.room = room; this.B = B; this.kit = kit; this.W = room.w; this.H = room.h; this.seed = hashStr(room.id) & 0xffff;
    this.lamps = ((decor && decor.lamps) || []).map(l => ({ px: l.x * TILE, py: (this.H - (l.y - 0.25)) * TILE })); this.lampC = hex(B.lamp); this._slabs(); this._cables(); }
  // r counts rows down from the room's top; outside the room is rock except through gate mouths
  solid(c, r) { return this.room.baseSolid(c, this.H - 1 - r); }
  // rock that the tile atlas draws: everything except the thin floating slabs, which get island art instead
  rock(c, r) { return this.solid(c, r) && !(c >= 0 && r >= 0 && c < this.W && r < this.H && this.slab[r * this.W + c]); }
  _slabs() { const W = this.W, H = this.H; this.slab = new Uint8Array(W * H); this.slabs = [];
    for (let r = 2; r < H - 2; r++) for (let c = 1; c < W - 1; c++) { if (!this.solid(c, r) || this.solid(c - 1, r)) continue; let n = 0, ok = true; while (c + n < W && this.solid(c + n, r)) { if (this.solid(c + n, r - 1) || this.solid(c + n, r + 1)) ok = false; n++; }
      if (ok && n >= 3 && n <= 15 && c + n < W - 1) { this.slabs.push({ c, r, n, flip: hash2(c, r, this.seed + 20) < 0.5 }); for (let k = 0; k < n; k++) this.slab[r * W + c + k] = 1; } c += n; } }
  // cables slung between two points of ceiling, sagging through clear air
  _cables() { const W = this.W, H = this.H, R = rng(this.seed + 60), out = this.cables = [], tries = Math.floor(W * H / 110);
    for (let i = 0; i < tries && out.length < W * H / 700; i++) { const c = 2 + (R() * (W - 4) | 0), r = 2 + (R() * (H - 6) | 0); if (this.solid(c, r) || !this.solid(c, r - 1)) continue; const span = 4 + (R() * 10 | 0), c2 = c + span; if (c2 >= W - 2) continue;
      let r2 = -1; for (const dr of [0, -1, 1, -2, 2]) if (!this.solid(c2, r + dr) && this.solid(c2, r + dr - 1)) { r2 = r + dr; break; } if (r2 < 0) continue; const sag = 0.7 + R() * Math.min(3, span * 0.3);
      let clear = true; for (let k = 1; k < span * 2 && clear; k++) { const t = k / (span * 2), x = c + span * t, y = r + (r2 - r) * t + sag * 4 * t * (1 - t); if (this.solid(Math.floor(x + 0.5), Math.floor(y)) || this.solid(Math.floor(x + 0.5), Math.floor(y + 0.4))) clear = false; }
      if (!clear || out.some(o => Math.abs(o.c - c) < 3 && Math.abs(o.r - r) < 2)) continue; out.push({ c, r, c2, r2, sag, thick: R() < 0.35 ? 3 : 2, drips: R() < 0.6 }); } }
  // is the lamp's light on this piece of rock, or is other rock in the way?
  _los(l, c, r) { const lx = l.px / TILE, ly = l.py / TILE, tx = c + 0.5, ty = r + 0.5, dx = tx - lx, dy = ty - ly, dist = Math.hypot(dx, dy), n = Math.ceil(dist * 2.5);
    for (let i = 1; i < n; i++) { const t = i / n, x = lx + dx * t, y = ly + dy * t; if (Math.hypot(tx - x, ty - y) < 1.7) break; if (this.rock(Math.floor(x), Math.floor(y))) return false; } return true; }
  // how much a point of wall would give back if light fell on it: courses of brick, big blocks, or poured faces with seams
  _albedo(wx, wy, zone, stain) { const sd = this.seed;
    if (zone < 0.45) { const row = wy >> 3, off = (row & 1) * 10, u = (wx + off) % 20; if ((wy & 7) === 0 || u === 0) return 0.04; const h = hash2((wx + off) / 20 | 0, row, sd + 41); return h < 0.06 ? 0.1 : 0.45 + 0.55 * h; }
    if (zone < 0.62) { const row = wy >> 4, off = (row & 1) * 16, u = (wx + off) & 31; if ((wy & 15) === 0 || u === 0) return 0.04; return 0.4 + 0.5 * hash2((wx + off) >> 5, row, sd + 42); }
    if ((wy & 63) === 0 || (wx % 96 === 0 && hash2(wx / 96 | 0, wy >> 6, sd + 44) < 0.5)) return 0.08; return 0.22 + 0.45 * stain; }
  // the per-pixel pass over the dark body of the rock (the atlas rim is left as drawn)
  _shade(g, c0, r0) { const N = CHUNK * TILE, id = g.getImageData(0, 0, N, N), d = id.data, S = this.B.sil, ink = S.ink, rim = S.rim, LC = this.lampC, inkMax = Math.max(ink[0], ink[1], ink[2]) + 26;
    const X0 = c0 * TILE, Y0 = r0 * TILE, lamps = this.lamps.filter(l => l.px > X0 - LAMP_R && l.px < X0 + N + LAMP_R && l.py > Y0 - LAMP_R && l.py < Y0 + N + LAMP_R), open = [];
    for (let r = r0; r < r0 + CHUNK; r++) for (let c = c0; c < c0 + CHUNK; c++) { if (!this.rock(c, r)) continue; open.length = 0; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if ((dx || dy) && !this.rock(c + dx, r + dy)) open.push(dx, dy);
      const zone = fbm((c + 0.5) * TILE / 260, (r + 0.5) * TILE / 200, this.seed + 40, 2), st = zone >= 0.62 ? [0, 1, 2, 3].map(q => fbm((c * TILE + (q & 1) * 16 + 8) / 40, (r * TILE + (q >> 1) * 16 + 8) / 70, this.seed + 43, 3)) : null;
      const lit = open.length ? lamps.filter(l => Math.hypot(l.px - (c + 0.5) * TILE, l.py - (r + 0.5) * TILE) < LAMP_R + 40 && this._los(l, c, r)) : [];
      for (let py = 0; py < TILE; py++) for (let px = 0; px < TILE; px++) { const o = (((r - r0) * TILE + py) * N + (c - c0) * TILE + px) * 4; if (d[o + 3] < 255 || d[o] > inkMax || d[o + 1] > inkMax || d[o + 2] > inkMax) continue;
        let dd = 70; for (let k = 0; k < open.length; k += 2) { const dx = open[k], dy = open[k + 1], ex = dx > 0 ? (dx - 1) * TILE + (TILE - px) : dx < 0 ? (-dx - 1) * TILE + px + 1 : 0, ey = dy > 0 ? (dy - 1) * TILE + (TILE - py) : dy < 0 ? (-dy - 1) * TILE + py + 1 : 0, e = Math.hypot(ex, ey); if (e < dd) dd = e; }
        const wx = c * TILE + px, wy = r * TILE + py, b = this._albedo(wx, wy, zone, st ? st[(px >> 4) + (py >> 4) * 2] : 0), amb = (0.07 + 0.2 * Math.exp(-dd / 10)) * b; let R = ink[0] + (rim[0] - ink[0]) * amb, G = ink[1] + (rim[1] - ink[1]) * amb, Bl = ink[2] + (rim[2] - ink[2]) * amb;
        for (const l of lit) { const dl = Math.hypot(l.px - wx, l.py - wy); if (dl >= LAMP_R) continue; const f = 1 - dl / LAMP_R, k = f * f * Math.exp(-dd / 22) * (0.25 + 0.75 * b) * 0.6; R += LC[0] * k; G += LC[1] * k * 0.92; Bl += LC[2] * k * 0.8; }
        d[o] = R > 255 ? 255 : R; d[o + 1] = G > 255 ? 255 : G; d[o + 2] = Bl > 255 ? 255 : Bl; } }
    g.putImageData(id, 0, 0); }
  paintChunk(cx, cy) { const N = CHUNK * TILE, c0 = cx * CHUNK, r0 = cy * CHUNK, tiles = this.kit.tiles, S = this.B.sil, sd = this.seed; let main = null, back = null, front = null, gM, gB, gF;
    const mk = () => { const c = document.createElement('canvas'); c.width = N; c.height = N; return c; };
    const F = () => { if (!front) { front = mk(); gF = front.getContext('2d'); } return gF; }, Bk = () => { if (!back) { back = mk(); gB = back.getContext('2d'); } return gB; };
    const INK = css(S.strand), RIM = css(S.rim, 0.85), RIMD = css(S.rim, 0.55);
    // --- terrain: one tile per grid corner, chosen by which of the four cells around it are rock
    for (let vy = r0; vy <= r0 + CHUNK; vy++) for (let vx = c0; vx <= c0 + CHUNK; vx++) { const m = (this.rock(vx - 1, vy - 1) ? 1 : 0) | (this.rock(vx, vy - 1) ? 2 : 0) | (this.rock(vx - 1, vy) ? 4 : 0) | (this.rock(vx, vy) ? 8 : 0); if (!m) continue;
      if (!main) { main = mk(); gM = main.getContext('2d', { willReadFrequently: true }); gM.imageSmoothingEnabled = false; } gM.drawImage(tiles[m], (vx - c0) * TILE - TILE / 2, (vy - r0) * TILE - TILE / 2); }
    if (main) this._shade(gM, c0, r0);
    for (const sl of this.slabs) { if (sl.c + sl.n + 1 < c0 || sl.c - 1 > c0 + CHUNK || sl.r + 3 < r0 || sl.r - 1 > r0 + CHUNK) continue; const art = slabArt(this.kit, sl.n), x = (sl.c - c0) * TILE - 4, y = (sl.r - r0) * TILE - 2; if (!main) { main = mk(); gM = main.getContext('2d'); gM.imageSmoothingEnabled = false; }
      if (sl.flip) { gM.save(); gM.translate(x + art.width, y); gM.scale(-1, 1); gM.drawImage(art, 0, 0); gM.restore(); } else gM.drawImage(art, x, y); }
    // --- cables, behind everything that moves
    for (const cb of this.cables) { if (cb.c2 + 1 < c0 || cb.c - 1 > c0 + CHUNK || Math.max(cb.r, cb.r2) + cb.sag + 2 < r0 || Math.min(cb.r, cb.r2) - 1 > r0 + CHUNK) continue; const g = Bk(); g.fillStyle = INK;
      const x0 = (cb.c + 0.5 - c0) * TILE, y0 = (cb.r - r0) * TILE - 2, x1 = (cb.c2 + 0.5 - c0) * TILE, y1 = (cb.r2 - r0) * TILE - 2, n = Math.ceil(x1 - x0);
      for (let i = 0; i <= n; i++) { const t = i / n, x = x0 + i, y = y0 + (y1 - y0) * t + cb.sag * TILE * 4 * t * (1 - t); g.fillRect(x | 0, y | 0, 1, cb.thick); if (cb.drips) { const wx = (cb.c * TILE + i); if (hash2(wx, cb.r, sd + 61) < 0.035) g.fillRect(x | 0, y | 0, 1, 4 + (hash2(wx, cb.r, sd + 62) * 16 | 0)); } }
      g.fillRect((x0 | 0) - 1, y0 - 1, 3, 5); g.fillRect((x1 | 0) - 1, y1 - 1, 3, 5); }
    // --- growth and dressing. Cells a little outside the chunk are visited too, so things that overhang the seam are drawn on both sides of it.
    for (let r = r0 - 5; r < r0 + CHUNK + 3; r++) for (let c = c0 - 2; c < c0 + CHUNK + 2; c++) { if (this.solid(c, r)) continue; const X = (c - c0) * TILE, Y = (r - r0) * TILE;
      // undersides: moss gathers in clumps, each a solid ragged tooth, with a few roots running on past it
      if (this.rock(c, r - 1)) { let room = 0; while (room < 5 && !this.solid(c, r + room)) room++; const maxLen = room * TILE - 12, g = F(); g.fillStyle = INK;
        for (let px = 0; px < TILE; px++) { const wx = c * TILE + px, n = fbm(wx / 46, r * 2.7, sd + 2, 3), k = Math.max(0, n - 0.47) * 3.4, h = hash2(wx, r, sd + 1);
          const edge = fbm(wx / 5, r * 9.1, sd + 5, 2), fuzz = 1 + (edge * 4 | 0); g.fillRect(X + px, Y - 3, 1, 3 + fuzz);
          if (k <= 0) continue; const body = Math.min(maxLen, (k * 40 * (0.35 + 0.9 * edge)) | 0); if (body > 2) g.fillRect(X + px, Y, 1, body);
          if (h < 0.05 * Math.min(1, k * 2)) { const len = Math.min(maxLen, body + 8 + (hash2(wx, r, sd + 4) ** 2 * 120 * Math.min(1, k * 1.5) | 0)); g.fillRect(X + px, Y, 1, len); if (len > 30) g.fillRect(X + px - 1, Y + len - 4 - (len * 0.2 | 0), 3, 3); } }
        // now and then a broken pipe or a bracket instead of moss
        const hp = hash2(c, r, sd + 70); if (hp < 0.035 && maxLen > 30) { const len = 8 + (hash2(c, r, sd + 71) * 22 | 0), x = X + 8 + (hash2(c, r, sd + 72) * 12 | 0); g.fillRect(x, Y - 2, 6, len); g.fillRect(x - 2, Y + len - 6, 10, 3); g.fillRect(x - 1, Y + 3, 8, 2); g.fillStyle = RIMD; g.fillRect(x + 1, Y, 1, len - 6); } }
      // ground
      if (this.solid(c, r + 1)) { const gy = Y + TILE, onSlab = !this.rock(c, r + 1);
        for (let px = 0; px < TILE; px++) { const wx = c * TILE + px, n = fbm(wx / 70, r * 3.3, sd + 6, 3), h = hash2(wx, r, sd + 7);
          // low mounds of moss break the ruled line of the floor
          if (!onSlab) { const m = fbm(wx / 26, r * 4.7, sd + 13, 3); if (m > 0.52) { const hgt = Math.min(6, 1 + ((m - 0.52) * 30 | 0)), g = F(); g.fillStyle = RIMD; g.fillRect(X + px, gy - hgt, 1, hgt); g.fillStyle = RIM; g.fillRect(X + px, gy - hgt, 1, 1); } }
          if (n > 0.47 && h < 0.3) { const g = F(), t = 1 + (hash2(wx, r, sd + 8) * 3.2 | 0); g.fillStyle = css(S.rim, 0.72 + hash2(wx, r, sd + 9) * 0.4); g.fillRect(X + px, gy - t - 1, 1, t + 1); }
          const s = fbm(wx / 95, r * 5.1, sd + 10, 2); if (s > 0.6 && h > 0.8) { const g = Bk(), tall = 5 + (hash2(wx, r, sd + 11) ** 1.6 * (s - 0.5) * 150 | 0), lean = hash2(wx, r, sd + 12) < 0.5 ? -1 : 1, hh = Math.min(tall, TILE * 2 - 6);
            for (let k = 0; k < hh; k++) { const ox = k > hh * 0.6 ? lean : 0; g.fillStyle = css(S.accent, 0.42 + 0.58 * (k / hh)); g.fillRect(X + px + ox, gy - 2 - k, 1, 1); } if (hh > 9) { g.fillStyle = css(S.accent, 0.9); g.fillRect(X + px + lean, gy - 2 - (hh * 0.55 | 0), 2, 1); g.fillRect(X + px - lean, gy - 2 - (hh * 0.8 | 0), 2, 1); } } }
        // plants: ferns, reed beds and scrub, as dark shapes with their tips catching the fog light
        const hv = hash2(c, r, sd + 50), dens = fbm(c / 9, r / 6, sd + 51, 2); let head = 0; while (head < 4 && !this.solid(c, r - head)) head++;
        if (hv < 0.1 + Math.max(0, dens - 0.45) * 0.9 && head >= 2) { const kind = hash2(c, r, sd + 52), nearFront = hash2(c, r, sd + 53) < 0.22, g = nearFront ? F() : Bk(), bx = X + 6 + (hash2(c, r, sd + 54) * 20 | 0), cap = (head * TILE - 8) * (nearFront ? 0.4 : 1);
          if (kind < 0.45) { const blades = 5 + (hash2(c, r, sd + 55) * 5 | 0); for (let i = 0; i < blades; i++) { const a = -1.25 + 2.5 * (i + hash2(c + i, r, sd + 56) * 0.8) / blades, len = Math.min(cap, 12 + hash2(c, r + i, sd + 57) * 26), steps = Math.ceil(len);
              for (let k = 0; k < steps; k++) { const t = k / steps, x = bx + Math.sin(a) * len * t * (0.5 + 0.7 * t), y = gy - len * Math.cos(a * 0.6) * (t - 0.42 * t * t); g.fillStyle = t > 0.72 ? RIMD : INK; g.fillRect(x | 0, y | 0, t < 0.4 ? 2 : 1, 1); if (k % 3 === 0 && t > 0.2 && t < 0.9) g.fillRect((x | 0) + (a > 0 ? -1 : 1), (y | 0) - 1, 1, 2); } } }
          else if (kind < 0.8) { const stems = 3 + (hash2(c, r, sd + 58) * 5 | 0); for (let i = 0; i < stems; i++) { const x = bx - 8 + (hash2(c + i * 3, r, sd + 59) * 18 | 0), len = Math.min(cap, 10 + hash2(c, r + i * 2, sd + 63) * 34) | 0, lean = hash2(c + i, r + 1, sd + 64) < 0.5 ? -1 : 1; g.fillStyle = INK; g.fillRect(x, gy - (len * 0.6 | 0), 1, len * 0.6 | 0); g.fillRect(x + lean, gy - len, 1, len * 0.42 | 0); g.fillStyle = i % 3 ? INK : css(S.accent, 0.7); g.fillRect(x + lean - 1, gy - len - 3, 2, 4); } }
          else { const w = 14 + (hash2(c, r, sd + 65) * 16 | 0), hh = Math.min(cap, 8 + hash2(c, r, sd + 66) * 12); for (let x = 0; x < w; x++) { const t = x / (w - 1), top = Math.sin(t * Math.PI) ** 0.6 * hh * (0.7 + 0.5 * hash2(c * 31 + (x >> 1), r, sd + 67)) | 0; if (top < 1) continue; g.fillStyle = INK; g.fillRect(bx - w / 2 + x | 0, gy - top, 1, top); if (hash2(c * 31 + x, r, sd + 68) < 0.3) { g.fillStyle = RIMD; g.fillRect(bx - w / 2 + x | 0, gy - top, 1, 1); } } } }
        // rebar and broken pipe standing out of the floor
        if (hash2(c, r, sd + 73) < 0.03 && head >= 2) { const g = Bk(), x = X + 4 + (hash2(c, r, sd + 74) * 22 | 0), n = 2 + (hash2(c, r, sd + 75) * 2 | 0); g.fillStyle = INK; for (let i = 0; i < n; i++) { const len = 8 + (hash2(c + i, r, sd + 76) * 18 | 0), lean = (hash2(c, r + i, sd + 77) - 0.5) * 0.9; for (let k = 0; k < len; k++) g.fillRect(x + i * 4 + (lean * k * (k > len * 0.6 ? 1.8 : 0.6)) | 0, gy - k, 1, 1); } } }
      // walls: creepers, tufts of moss and the odd brick standing proud
      for (const side of [-1, 1]) { if (!this.rock(c + side, r)) continue; const wxp = side < 0 ? X : X + TILE - 1, g0 = F();
        for (let py = 0; py < TILE; py++) { const wy = r * TILE + py, m = fbm(c * 3.1 + side, wy / 24, sd + 80, 3); if (m > 0.54) { const w = Math.min(4, 1 + ((m - 0.54) * 22 | 0)); g0.fillStyle = INK; g0.fillRect(side < 0 ? wxp : wxp - w + 1, Y + py, w, 1); } }
        if (hash2(c, r, sd + 81 + side) < 0.07) { const y = Y + 4 + (hash2(c, r, sd + 82) * 20 | 0); g0.fillStyle = INK; g0.fillRect(side < 0 ? wxp : wxp - 2, y, 3, 5); }
        if (hash2(c, r, sd + 83 + side) < 0.09 && this.rock(c + side, r + 1)) { const g = Bk(); let len = 0; while (len < 4 && this.rock(c + side, r + len) && !this.solid(c, r + len)) len++; const L = len * TILE - 6 - (hash2(c, r, sd + 84) * 14 | 0);
          for (let k = 0; k < L; k++) { const x = (side < 0 ? wxp + 2 : wxp - 2) + Math.round(Math.sin(k / 7 + c) * 1.5); g.fillStyle = INK; g.fillRect(x, Y + k, 1, 1); if (k % 5 === 2) { g.fillStyle = k % 10 === 2 ? RIMD : INK; g.fillRect(x + (k % 10 === 2 ? 1 : -2), Y + k - 1, 2, 2); } } } } }
    return { main, back, front }; }
}
