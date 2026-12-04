// Terrain from the kit's dual-grid atlas, plus the growth that hangs off it. One 512 px canvas per chunk and layer.
import { TILE, CHUNK } from '../config.js';
import { hash2, fbm, hashStr } from '../util.js';

const css = (c, m = 1) => `rgb(${Math.min(255, c[0] * m) | 0},${Math.min(255, c[1] * m) | 0},${Math.min(255, c[2] * m) | 0})`;

export class TilePainter {
  constructor(room, B, kit) { this.room = room; this.B = B; this.kit = kit; this.W = room.w; this.H = room.h; this.seed = hashStr(room.id) & 0xffff; }
  // r counts rows down from the room's top; outside the room is rock except through gate mouths
  solid(c, r) { return this.room.baseSolid(c, this.H - 1 - r); }
  paintChunk(cx, cy) { const N = CHUNK * TILE, c0 = cx * CHUNK, r0 = cy * CHUNK, tiles = this.kit.tiles, S = this.B.sil, sd = this.seed; let main = null, back = null, front = null, gM, gB, gF;
    const mk = () => { const c = document.createElement('canvas'); c.width = N; c.height = N; return c; };
    // --- terrain: one tile per grid corner, chosen by which of the four cells around it are rock
    for (let vy = r0; vy <= r0 + CHUNK; vy++) for (let vx = c0; vx <= c0 + CHUNK; vx++) { const m = (this.solid(vx - 1, vy - 1) ? 1 : 0) | (this.solid(vx, vy - 1) ? 2 : 0) | (this.solid(vx - 1, vy) ? 4 : 0) | (this.solid(vx, vy) ? 8 : 0); if (!m) continue;
      if (!main) { main = mk(); gM = main.getContext('2d'); gM.imageSmoothingEnabled = false; } gM.drawImage(tiles[m], (vx - c0) * TILE - TILE / 2, (vy - r0) * TILE - TILE / 2); }
    // --- growth: roots and moss hanging under every overhang (in front of the rat), sprouts on the ground (behind it)
    for (let r = r0; r < r0 + CHUNK; r++) for (let c = c0; c < c0 + CHUNK; c++) { if (this.solid(c, r)) continue; const X = (c - c0) * TILE, Y = (r - r0) * TILE;
      if (this.solid(c, r - 1)) { let room = 0; while (room < 5 && !this.solid(c, r + room)) room++; const maxLen = room * TILE - 12;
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
