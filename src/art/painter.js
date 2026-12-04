// Procedural pixel-art painter. Turns a room's collision grid into three layers of 512 px chunks:
//   back  - the wall behind the play space (weathered, tinted, broken open onto the parallax depth)
//   main  - the solid terrain: capped ledges, coursed brick or district material, falling into a dark core
//   front - moss, drips and overhangs that sit in front of the rat
import { TILE, CHUNK } from '../config.js';
import { hash2, vnoise, fbm, clamp, hex, mix3, smooth } from '../util.js';
import { SOLID } from '../room.js';

const S = 4;                                  // distance field cell, px
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map(v => (v + 0.5) / 16);
const pal = (arr, t) => hex(arr[Math.min(arr.length - 1, Math.floor(t * arr.length))]);
const BAY8 = [0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38, 60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25, 15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21];
// a soft field quantised to the ramp with ordered dither at the steps: reads as worn pigment, not camouflage
const sorted = new Map(), lumOf = h => (h >> 16 & 255) * 0.3 + (h >> 8 & 255) * 0.59 + (h & 255) * 0.11;
const palD = (arr0, t, x, y) => { let arr = sorted.get(arr0); if (!arr) { arr = [...arr0].sort((p, q) => lumOf(p) - lumOf(q)); sorted.set(arr0, arr); } const n = arr.length, v = Math.max(0, Math.min(0.999, 0.5 + (t - 0.5) * 0.7)) * (n - 1), i = Math.floor(v), f = v - i; return hex(arr[Math.min(n - 1, i + ((f > (BAY8[(y & 7) * 8 + (x & 7)] + 0.5) / 64) ? 1 : 0))]); };

export class RoomPainter {
  constructor(room, biome, decor) {
    this.arches = (decor && decor.arches) || [];
    this.room = room; this.B = biome; this.W = room.w; this.H = room.h; this.seed = (room.id.length * 7919 + room.w * 31 + room.h * 17) | 0;
    this.pw = this.W * TILE; this.ph = this.H * TILE; this.fw = Math.ceil(this.pw / S) + 2; this.fh = Math.ceil(this.ph / S) + 2;
    this._field();
  }
  // solid test in pixel space (py down from the room's top). Outside the room counts as solid rock, except through gate mouths.
  solidPx(px, py) { const x = Math.floor(px / TILE), y = this.H - 1 - Math.floor(py / TILE); return this.room.baseSolid(x, y); }
  solidCell(c, r) { return this.room.baseSolid(c, this.H - 1 - r); }
  _field() { // two chamfer transforms: dIn = px to nearest air (inside rock), dOut = px to nearest rock (in air)
    const fw = this.fw, fh = this.fh, n = fw * fh, BIG = 30000; const dIn = new Int16Array(n), dOut = new Int16Array(n);
    for (let j = 0; j < fh; j++) for (let i = 0; i < fw; i++) { const s = this.solidPx((i - 1) * S + S / 2, (j - 1) * S + S / 2); dIn[j * fw + i] = s ? BIG : 0; dOut[j * fw + i] = s ? 0 : BIG; }
    for (const d of [dIn, dOut]) {
      for (let j = 0; j < fh; j++) for (let i = 0; i < fw; i++) { const k = j * fw + i; let v = d[k]; if (i > 0) v = Math.min(v, d[k - 1] + 3); if (j > 0) { v = Math.min(v, d[k - fw] + 3); if (i > 0) v = Math.min(v, d[k - fw - 1] + 4); if (i < fw - 1) v = Math.min(v, d[k - fw + 1] + 4); } d[k] = v; }
      for (let j = fh - 1; j >= 0; j--) for (let i = fw - 1; i >= 0; i--) { const k = j * fw + i; let v = d[k]; if (i < fw - 1) v = Math.min(v, d[k + 1] + 3); if (j < fh - 1) { v = Math.min(v, d[k + fw] + 3); if (i < fw - 1) v = Math.min(v, d[k + fw + 1] + 4); if (i > 0) v = Math.min(v, d[k + fw - 1] + 4); } d[k] = v; }
    }
    this.dIn = dIn; this.dOut = dOut;
  }
  distIn(px, py) { const i = clamp(Math.floor(px / S) + 1, 0, this.fw - 1), j = clamp(Math.floor(py / S) + 1, 0, this.fh - 1); return this.dIn[j * this.fw + i] * S / 3; }
  distOut(px, py) { const i = clamp(Math.floor(px / S) + 1, 0, this.fw - 1), j = clamp(Math.floor(py / S) + 1, 0, this.fh - 1); return this.dOut[j * this.fw + i] * S / 3; }

  // ---------- materials: each returns [r,g,b] for a world pixel ----------
  brick(wx, wy, sd) {
    const B = this.B, course = Math.floor(wy / 8), off = (course & 1) * 8, bx = Math.floor((wx + off) / 16), ix = (wx + off) & 15, iy = wy & 7;
    const pn = fbm(bx / 7 + sd, course / 4.5, this.seed + 3, 3), plaster = pn > 0.63;
    if (plaster) { // a skin of plaster that has not fallen off yet: flat, speckled, with a lip of shadow where it ends
      const below = fbm(Math.floor((wx + (((course + 1) & 1) * 8)) / 16) / 7 + sd, (course + 1) / 4.5, this.seed + 3, 3) > 0.63;
      let c = palD(B.plaster, fbm(wx / 26, wy / 18, this.seed + 9, 2), wx, wy); const sp = hash2(wx, wy, this.seed); let m = 1 + (sp < 0.08 ? -0.07 : sp > 0.94 ? 0.05 : 0); if (!below && iy >= 6) m *= 0.62; if (hash2(wx >> 1, wy >> 3, 5) < 0.02) m *= 0.8;
      return [c[0] * m, c[1] * m, c[2] * m];
    }
    const mortar = hex(B.mortar); if (ix === 0 || iy === 0) { const m = 0.9 + hash2(wx, wy, 2) * 0.25; return [mortar[0] * m, mortar[1] * m, mortar[2] * m]; }
    const h = hash2(bx, course, this.seed + 1), h2 = hash2(bx, course, this.seed + 2);
    if (h2 < 0.035) return [mortar[0] * 0.55, mortar[1] * 0.55, mortar[2] * 0.6];   // a missing brick
    let c = pal(B.brick, h); let m = 0.9 + h2 * 0.2; if (iy === 1) m *= 1.12; else if (iy === 7) m *= 0.84; if (ix === 15) m *= 0.88; else if (ix === 1) m *= 1.05;
    const sp = hash2(wx, wy, this.seed + 4); if (sp < 0.07) m *= 0.88; else if (sp > 0.95) m *= 1.1;
    const damp = fbm(wx / 50, wy / 90, this.seed + 6, 2); if (damp > 0.6) m *= 1 - (damp - 0.6) * 0.9; // dark wet streaks
    return [c[0] * m, c[1] * m, c[2] * m];
  }
  concrete(wx, wy, sd) {
    const B = this.B; const hole = this.patch(wx, wy, sd, 11, 120, 90, 0.235); if (hole) { const c = this.brick(wx, wy, sd + 5); return [c[0] * hole, c[1] * hole, c[2] * hole]; }
    const PX = 96, PY = 48, prow = Math.floor(wy / PY), ix = (((wx + (prow & 1) * 48 + (sd ? 20 : 0)) % PX) + PX) % PX, iy = (((wy + (sd ? 16 : 0)) % PY) + PY) % PY; let c = palD(B.plaster, fbm(wx / 60, wy / 44, this.seed + 12, 2), wx, wy); let m = 1;
    const jn = fbm(wx / 150, prow * 3.7, this.seed + 16, 2); if ((ix === 0 || iy === 0) && jn > 0.46) m *= 0.84; else if ((ix === 1 || iy === 1) && jn > 0.46) m *= 1.04;
    if ((ix === 14 || ix === 82) && (iy === 11 || iy === 37)) m *= 0.55; if ((ix === 15 || ix === 83) && (iy === 11 || iy === 37)) m *= 0.8; // form-tie holes
    const streak = fbm(wx / 9, wy / 140, this.seed + 13, 2); if (streak > 0.62) m *= 1 - (streak - 0.62) * 1.3;
    const sp = hash2(wx, wy, this.seed + 14); if (sp < 0.09) m *= 0.92; else if (sp > 0.95) m *= 1.06;
    const rust = fbm(wx / 30, wy / 60, this.seed + 15, 3); if (rust > 0.68) { const r = hex(B.metal[3]), t = Math.min(0.55, (rust - 0.68) * 3); c = mix3(c, r, t); }
    return [c[0] * m, c[1] * m, c[2] * m];
  }
  iron(wx, wy, sd) {
    const B = this.B, n = fbm(wx / 110 + sd, wy / 100, this.seed + 21, 3); if (n > 0.69) return this.brick(wx, wy, sd + 2);
    const PX = 48, PY = 32, row = Math.floor(wy / PY), ox = (row & 1) * 24, ix = (((wx + ox) % PX) + PX) % PX, iy = ((wy % PY) + PY) % PY;
    let c = mix3(hex(B.plaster[1]), hex(B.cap[0]), fbm(wx / 34, wy / 28, this.seed + 22, 3)); let m = 0.98; const run = fbm(wx / 7, wy / 120, this.seed + 25, 2); if (run > 0.6) { c = mix3(c, hex(B.metal[1]), Math.min(0.6, (run - 0.6) * 2.4)); m *= 0.9; }
    const rust = fbm(wx / 22, wy / 26, this.seed + 23, 3); if (rust > 0.6) c = mix3(c, hex(B.metal[3]), Math.min(0.75, (rust - 0.6) * 3.2));
    if (ix === 0 || iy === 0) m *= 0.55; else if (ix === 1 || iy === 1) m *= 1.18; else if (ix === PX - 1 || iy === PY - 1) m *= 0.8;
    const rx = ix < 24 ? ix : PX - ix, ry = iy < 16 ? iy : PY - iy; if (rx >= 4 && rx <= 5 && ry >= 4 && ry <= 5) m *= (rx === 4 && ry === 4) ? 1.6 : 0.6; // rivets
    const sp = hash2(wx, wy, this.seed + 24); if (sp < 0.1) m *= 0.9; else if (sp > 0.95) m *= 1.12;
    return [c[0] * m, c[1] * m, c[2] * m];
  }
  tile(wx, wy, sd) {
    // glazed station tile: calm fields, a teal dado stripe every dozen courses, bare screed where sheets of it have let go
    const B = this.B; const hole = this.patch(wx, wy, sd, 31, 130, 90, 0.19, 8, 8);
    if (hole) { const edge = hole < 1 ? 0 : -1; const c = palD(B.cap, fbm(wx / 30, wy / 30, this.seed + 32, 2), wx, wy); let m = 0.74 + hash2(wx, wy, 33) * 0.08; if (edge > -0.012) m *= 0.7; const tr = fbm(wx / 7, wy / 60, this.seed + 38, 2); if (tr > 0.66) m *= 0.84; return [c[0] * m, c[1] * m, c[2] * m]; }
    const ix = wx & 7, iy = wy & 7, tx = wx >> 3, ty = wy >> 3; let c = palD(B.plaster, fbm(tx / 14, ty / 10, this.seed + 34, 2), tx, ty); let m = 0.97 + hash2(tx, ty, 35) * 0.05;
    const bandRow = Math.floor((ty + (sd ? 5 : 0)) / 12), band = (((ty + (sd ? 5 : 0)) % 12) + 12) % 12, bandOn = fbm(wx / 260 + sd, bandRow * 7.7, this.seed + 30, 2) > 0.44; if (!bandOn) {} else if (band === 3) { c = mix3(c, [44, 124, 122], 0.8); m *= 0.92; } else if (band === 2 || band === 4) c = mix3(c, [44, 124, 122], 0.12);
    const chip = hash2(tx, ty, 37), gone = fbm(tx / 5, ty / 4, this.seed + 29, 2); if (gone > 0.7 && chip < 0.55) { m *= 0.7; } else if (chip > 0.985) m *= 1.06;
    if (ix === 0 || iy === 0) m *= 0.74; else if (ix === 1 || iy === 1) m *= 1.07; else if (ix === 7 && iy === 7) m *= 0.92;
    const grime = fbm(wx / 70, wy / 44, this.seed + 36, 3); m *= 1 - Math.floor(Math.max(0, grime - 0.52) * 10) * 0.035; const run = fbm(wx / 6, wy / 110, this.seed + 39, 2); if (run > 0.68) m *= 1 - (run - 0.68) * 1.1;
    c = mix3(c, hex(B.moss[1]), Math.max(0, grime - 0.66) * 0.8);
    return [c[0] * m, c[1] * m, c[2] * m];
  }
  lath(wx, wy, sd) {
    // inside the walls: lime plaster keyed onto split lath, timber studs where it has come away, brick at the party walls
    const B = this.B; const hole = this.patch(wx, wy, sd, 41, 120, 90, 0.2); if (hole) { const c = this.brick(wx, wy, sd + 3); return [c[0] * hole, c[1] * hole, c[2] * hole]; } const n2 = fbm((Math.floor(wx / 8) * 8) / 64 + sd, (Math.floor(wy / 7) * 7) / 46, this.seed + 40, 3), lip = 0.655 - n2;
    if (lip > 0) { let c = palD(B.plaster, fbm(wx / 80, wy / 50, this.seed + 42, 2), wx, wy); let m = 1; const sp = hash2(wx, wy, 43); if (sp < 0.06) m *= 0.94; else if (sp > 0.96) m *= 1.04;
      const cr = fbm(wx / 5, wy / 70, this.seed + 44, 2); if (cr > 0.76) m *= 0.78; const st = fbm(wx / 9, wy / 130, this.seed + 48, 2); if (st > 0.64) m *= 1 - (st - 0.64) * 0.9;
                                            // the broken lip of the plaster
      return [c[0] * m, c[1] * m, c[2] * m]; }
    const sx = ((wx % 112) + 112) % 112; if (sx < 11) { let c = hex(B.cap[1]); let m = sx === 0 ? 0.55 : sx === 1 ? 1.15 : sx === 10 ? 0.6 : 0.78 + vnoise(sx * 1.7, wy / 22, this.seed + 49) * 0.22; if (hash2(sx, wy >> 5, 50) < 0.012) m *= 0.5; return [c[0] * m, c[1] * m, c[2] * m]; }
    const iy = ((wy % 7) + 7) % 7, row = Math.floor(wy / 7); let c = palD(B.cap, hash2(row, Math.floor((wx + row * 37) / 90), this.seed + 45), 0, 0); let m = 0.7 + hash2(row, 0, 46) * 0.12;
    if (iy === 6) return [c[0] * 0.2, c[1] * 0.18, c[2] * 0.2]; if (iy === 0) m *= 1.14; if (iy === 5) m *= 0.8; const grain = vnoise(wx / 14, row * 3.3, this.seed + 47); m *= 0.9 + grain * 0.2;
    if ((((wx + row * 37) % 90) + 90) % 90 === 0) m *= 0.55;
    return [c[0] * m, c[1] * m, c[2] * m];
  }
  roof(wx, wy, sd) {
    const B = this.B; const hole = this.patch(wx, wy, sd, 51, 110, 80, 0.225); if (hole) { const c = this.brick(wx, wy, sd + 4); return [c[0] * hole, c[1] * hole, c[2] * hole]; }
    let c = palD(B.plaster, fbm(wx / 70, wy / 48, this.seed + 52, 2), wx, wy); let m = 1; const rrow = Math.floor((wy + (sd ? 20 : 0)) / 64), iy = (((wy + (sd ? 20 : 0)) % 64) + 64) % 64; if (iy < 2 && fbm(wx / 180 + sd, rrow * 5.3, this.seed + 55, 2) > 0.5) m *= iy === 0 ? 0.82 : 1.05;
    const streak = fbm(wx / 8, wy / 120, this.seed + 53, 2); if (streak > 0.6) m *= 1 - (streak - 0.6) * 1.2; const sp = hash2(wx, wy, 54); if (sp < 0.1) m *= 0.92; else if (sp > 0.95) m *= 1.07;
    return [c[0] * m, c[1] * m, c[2] * m];
  }
  // Is this pixel inside a patch where the facing has come away? The mask is sampled per brick so its edge follows the courses,
  // and the top two rows under the surviving facing are shadowed so the facing reads as having thickness. Returns 0 (no) or a shade.
  patch(wx, wy, sd, so, fx, fy, thr, gw = 16, gh = 8) { const cy = Math.floor(wy / gh), ox = gw === 16 ? (cy & 1) * 8 : 0, cx = Math.floor((wx + ox) / gw); const f = (X, Y) => fbm((X * gw + gw / 2) / fx + sd, (Y * gh + gh / 2) / fy, this.seed + so, 3) < thr;
    if (!f(cx, cy)) return 0; const iy = wy - cy * gh; if (iy < 3 && !f(cx, cy - 1)) return iy < 2 ? 0.5 : 0.75; return 1; }
  mat(wx, wy, sd) { return this[this.B.mat](wx, wy, sd); }

  // signed distance (px) to the nearest arch opening; negative inside. Also returns which ring stone the pixel falls on.
  archAt(px, py) { let best = null; const wy = this.ph - py;
    for (const a of this.arches) { const x0 = a.x0 * TILE, x1 = a.x1 * TILE, y0 = a.y0 * TILE, r = (x1 - x0) / 2, cx = (x0 + x1) / 2, cy = y0 + a.h * TILE - r; if (px < x0 - 16 || px > x1 + 16 || wy < y0 || wy > y0 + a.h * TILE + 16) continue;
      let d, seg, joint, nx, ny; if (wy <= cy) { d = Math.abs(px - cx) - r; const k = Math.floor((wy - y0) / 11); seg = k; joint = ((wy - y0) % 11) < 1; nx = px < cx ? -1 : 1; ny = 0; }
      else { const dx = px - cx, dy = wy - cy, L = Math.hypot(dx, dy); d = L - r; const ang = Math.atan2(dy, dx), arc = ang * r; seg = 1000 + Math.floor(arc / 11); joint = (((arc % 11) + 11) % 11) < 1; nx = dx / (L || 1); ny = -dy / (L || 1); }
      if (!best || d < best.d) best = { d, seg, joint, i: a.x0 * 131 + a.y0, nx, ny }; }
    return best; }

  // ---------- chunks ----------
  paintChunk(cx, cy) {
    const B = this.B, N = CHUNK * TILE, x0 = cx * N, y0 = cy * N; const mk = () => { const c = document.createElement('canvas'); c.width = N; c.height = N; return c; };
    const cMain = mk(), cBack = mk(), cFront = mk(); const gM = cMain.getContext('2d'), gB = cBack.getContext('2d'), gF = cFront.getContext('2d');
    const iM = gM.createImageData(N, N), iB = gB.createImageData(N, N), iF = gF.createImageData(N, N); const dM = iM.data, dB = iB.data, dF = iF.data;
    const voidC = hex(B.void).map(v => v * 2.4 + 5), tint = hex(B.back.tint), capD = hex(B.capDark); let anyM = false, anyB = false, anyF = false;
    for (let y = 0; y < N; y++) { const py = y0 + y; if (py >= this.ph + 96) break; const r = Math.floor(py / TILE), ly = py - r * TILE;
      for (let x = 0; x < N; x++) { const px = x0 + x; const c = Math.floor(px / TILE), lx = px - c * TILE; const o = (y * N + x) * 4;
        if (this.solidCell(c, r)) {
          const up = !this.solidCell(c, r - 1), dn = !this.solidCell(c, r + 1), lf = !this.solidCell(c - 1, r), rt = !this.solidCell(c + 1, r);
          const d = this.distIn(px, py); let col;
          const capH = 7 + ((hash2(c >> 1, r, this.seed + 60) * 3) | 0);
          if (up && ly < capH) { // ledge cap: a worn stone or concrete lip
            const jn = hash2(Math.floor(px / 8), r, this.seed + 61) < 0.2 && (px & 7) === 0;
            col = pal(B.cap, fbm(px / 22, r * 5.1, this.seed + 62, 2)); let m = ly === 0 ? 1.2 : ly === 1 ? 1.08 : ly >= capH - 1 ? 0.55 : 0.94 + hash2(px, py, 63) * 0.1; if (jn && ly > 0) m *= 0.6;
            if ((lf && lx === 0) || (rt && lx === 31)) m *= 0.7;
            const mossy = fbm(px / 46, r * 3.3, this.seed + 64, 3); if (mossy > 0.5 && ly < 1 + ((mossy - 0.5) * 16 | 0) && hash2(px, py, 65) < 0.85) { col = pal(B.moss, hash2(px >> 1, py, 66)); m = ly === 0 ? 1.1 : 0.95; }
            col = [col[0] * m, col[1] * m, col[2] * m];
          } else {
            col = this.mat(px, py, 0); let m = 1;
            if (up && ly < capH + 5) m *= 0.62 + (ly - capH) * 0.07;             // shadow under the cap
            if (lf && lx < 2) m *= lx === 0 ? 0.5 : 1.12; if (rt && lx > 29) m *= lx === 31 ? 0.5 : 0.85;
            if (dn && ly > 27) m *= ly === 31 ? 0.4 : 0.62 + (31 - ly) * 0.09;
            // fall into the dark core: bricks stay readable for a few tiles, then dither out to the void
            const edge = 150 + (fbm(px / 90, py / 90, this.seed + 67, 2) - 0.5) * 36; const f = d < 26 ? 1 : d > edge + 70 ? 0 : 1 - smooth(26, edge + 70, d) * 0.9;
            const core = B.core ?? 1; const dith = BAYER[(py & 3) * 4 + (px & 3)]; const q = Math.floor(f * 7 + dith) / 7; m *= (1 - 0.8 * core) + 0.8 * core * q;
            col = [col[0] * m, col[1] * m, col[2] * m];
            if (d > edge + 30) { const t = smooth(edge + 30, edge + 80, d) * core; col = mix3(col, voidC, t > dith ? core : t * 0.6); }
          }
          dM[o] = col[0]; dM[o + 1] = col[1]; dM[o + 2] = col[2]; dM[o + 3] = 255; anyM = true;
          // overhanging growth under ledges and on cap edges goes on the front layer
        } else {
          // ----- back wall -----
          const dOut = this.distOut(px, py); const course = Math.floor(py / 8), bcx = Math.floor((px + (course & 1) * 8) / 16) * 16 + 8, bcy = course * 8 + 4;
          const reach = (118 + (fbm(bcx / 170, bcy / 150, this.seed + 70, 3) - 0.5) * 230) * (B.reach || 1);   // how far the back wall still stands from the rock
          const dB2 = this.distOut(bcx - (course & 1) * 8, bcy);
          const ar = this.archAt(px, py);
          if (ar && ar.d < 0) { if (ar.d > -7 && (ar.nx < -0.2 || ar.ny < -0.3)) { let col = mix3(hex(B.brick[1]), tint, 0.4); const m = 0.2 + (-ar.d / 7) * 0.14; dB[o] = col[0] * m; dB[o + 1] = col[1] * m; dB[o + 2] = col[2] * m; dB[o + 3] = 255; anyB = true; } }
          else if (ar && ar.d < 13) { // the ring of cut stone around an arch
            let col = pal(B.cap, hash2(ar.seg, ar.i, this.seed + 80)); col = mix3(col, tint, B.back.mix * 0.5); let m = B.back.dark * (1.0 + hash2(ar.seg, ar.i, 81) * 0.3); if (ar.joint) m *= 0.55; if (ar.d < 1.2) m *= 1.25; if (ar.d > 11) m *= 0.55; if (hash2(px, py, 82) < 0.08) m *= 0.85;
            dB[o] = col[0] * m; dB[o + 1] = col[1] * m; dB[o + 2] = col[2] * m; dB[o + 3] = 255; anyB = true; }
          else if (dB2 < reach) {
            let col = this.mat(px, py, 40); const lum = (col[0] + col[1] + col[2]) / 3; col = mix3(col, [lum, lum, lum], 0.25); col = mix3(col, tint, B.back.mix);
            let m = B.back.dark; if (dOut < 30) m *= 0.5 + dOut * 0.0167;                 // contact shadow against the rock
            const fade = smooth(reach * 0.45, reach, dB2); m *= 1 - fade * 0.35; if (reach - dB2 < 5) m *= 0.88;       // ragged dark lip where the wall is broken through
            dB[o] = col[0] * m; dB[o + 1] = col[1] * m; dB[o + 2] = col[2] * m; dB[o + 3] = 255; anyB = true;
          }
          // ----- front growth: moss tufts on ledges, strands and roots under overhangs -----
          const below = this.solidCell(c, r + 1), above = this.solidCell(c, r - 1);
          if (below && ly >= 27) { const mossy = fbm(px / 46, (r + 1) * 3.3, this.seed + 64, 3); const hgt = mossy > 0.5 ? ((hash2(px, r, this.seed + 71) * (mossy - 0.42) * 26) | 0) : 0; if (31 - ly < hgt) { const cM = pal(B.moss, hash2(px, py, 72)); const m = 0.85 + hash2(px, py, 73) * 0.3; dF[o] = cM[0] * m; dF[o + 1] = cM[1] * m; dF[o + 2] = cM[2] * m; dF[o + 3] = 255; anyF = true; } }
          if (above) { const hang = fbm(px / 38, (r - 1) * 2.7, this.seed + 74, 3); if (hang > 0.5) { const len = (hash2(px >> 1, r, this.seed + 75) < 0.4 ? hash2(px >> 1, r, this.seed + 76) * (hang - 0.45) * 190 : 0) | 0; if (ly < len && ((px & 1) === 0 || ly < 3)) { const cM = pal(B.moss, hash2(px >> 1, r, 77) * 0.99); const m = 0.7 + (ly / Math.max(1, len)) * 0.4; dF[o] = cM[0] * m; dF[o + 1] = cM[1] * m; dF[o + 2] = cM[2] * m; dF[o + 3] = 255; anyF = true; } } }
        }
      } }
    if (anyM) gM.putImageData(iM, 0, 0); if (anyB) gB.putImageData(iB, 0, 0); if (anyF) gF.putImageData(iF, 0, 0);
    return { main: anyM ? cMain : null, back: anyB ? cBack : null, front: anyF ? cFront : null, gM, gB, gF, cMain, cBack, cFront };
  }
}
