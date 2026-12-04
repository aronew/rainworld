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
      let c = pal(B.plaster, fbm(wx / 26, wy / 18, this.seed + 9, 2)); const sp = hash2(wx, wy, this.seed); let m = 1 + (sp < 0.08 ? -0.07 : sp > 0.94 ? 0.05 : 0); if (!below && iy >= 6) m *= 0.62; if (hash2(wx >> 1, wy >> 3, 5) < 0.02) m *= 0.8;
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
    const B = this.B, n = fbm(wx / 120 + sd, wy / 90, this.seed + 11, 3); if (n < 0.36) return this.brick(wx, wy, sd + 5);
    const PX = 64, PY = 40, ix = ((wx % PX) + PX) % PX, iy = ((wy % PY) + PY) % PY; let c = pal(B.plaster, fbm(wx / 40, wy / 30, this.seed + 12, 2)); let m = 1;
    if (ix === 0 || iy === 0) m *= 0.72; else if (ix === 1 || iy === 1) m *= 1.06;
    if ((ix === 10 || ix === 54) && (iy === 9 || iy === 31)) m *= 0.5; if ((ix === 11 || ix === 55) && (iy === 9 || iy === 31)) m *= 0.75; // form-tie holes
    const streak = fbm(wx / 9, wy / 140, this.seed + 13, 2); if (streak > 0.62) m *= 1 - (streak - 0.62) * 1.3;
    const sp = hash2(wx, wy, this.seed + 14); if (sp < 0.09) m *= 0.92; else if (sp > 0.95) m *= 1.06;
    const rust = fbm(wx / 30, wy / 60, this.seed + 15, 3); if (rust > 0.68) { const r = hex(B.metal[3]), t = Math.min(0.55, (rust - 0.68) * 3); c = mix3(c, r, t); }
    return [c[0] * m, c[1] * m, c[2] * m];
  }
  iron(wx, wy, sd) {
    const B = this.B, n = fbm(wx / 110 + sd, wy / 100, this.seed + 21, 3); if (n > 0.56) return this.brick(wx, wy, sd + 2);
    const PX = 48, PY = 32, row = Math.floor(wy / PY), ox = (row & 1) * 24, ix = (((wx + ox) % PX) + PX) % PX, iy = ((wy % PY) + PY) % PY;
    let c = mix3(hex(B.metal[2]), hex(B.metal[0]), fbm(wx / 34, wy / 28, this.seed + 22, 3)); let m = 0.82;
    const rust = fbm(wx / 22, wy / 26, this.seed + 23, 3); if (rust > 0.55) c = mix3(c, hex(B.metal[3]), Math.min(0.7, (rust - 0.55) * 2.6));
    if (ix === 0 || iy === 0) m *= 0.55; else if (ix === 1 || iy === 1) m *= 1.18; else if (ix === PX - 1 || iy === PY - 1) m *= 0.8;
    const rx = ix < 24 ? ix : PX - ix, ry = iy < 16 ? iy : PY - iy; if (rx >= 4 && rx <= 5 && ry >= 4 && ry <= 5) m *= (rx === 4 && ry === 4) ? 1.6 : 0.6; // rivets
    const sp = hash2(wx, wy, this.seed + 24); if (sp < 0.1) m *= 0.9; else if (sp > 0.95) m *= 1.12;
    return [c[0] * m, c[1] * m, c[2] * m];
  }
  tile(wx, wy, sd) {
    // glazed station tile: calm fields, a teal dado stripe every dozen courses, bare screed where sheets of it have let go
    const B = this.B, n = fbm(wx / 130 + sd, wy / 90, this.seed + 31, 3), edge = n - 0.33;
    if (edge < 0) { const c = pal(B.cap, fbm(wx / 30, wy / 30, this.seed + 32, 2)); let m = 0.74 + hash2(wx, wy, 33) * 0.08; if (edge > -0.012) m *= 0.7; const tr = fbm(wx / 7, wy / 60, this.seed + 38, 2); if (tr > 0.66) m *= 0.84; return [c[0] * m, c[1] * m, c[2] * m]; }
    const ix = wx & 7, iy = wy & 7, tx = wx >> 3, ty = wy >> 3; let c = pal(B.plaster, fbm(tx / 9, ty / 7, this.seed + 34, 2) * 0.7 + hash2(tx, ty, this.seed + 34) * 0.3); let m = 1.0 + hash2(tx, ty, 35) * 0.04;
    const band = ((ty % 12) + 12) % 12; if (band === 3) c = mix3(c, [58, 132, 128], 0.62); else if (band === 2 || band === 4) c = mix3(c, [58, 132, 128], 0.1);
    const chip = hash2(tx, ty, 37); if (chip < 0.035) { m *= 0.72; } else if (chip > 0.975) m *= 1.07;
    if (ix === 0 || iy === 0) m *= 0.74; else if (ix === 1 || iy === 1) m *= 1.07; else if (ix === 7 && iy === 7) m *= 0.92;
    const grime = fbm(wx / 70, wy / 44, this.seed + 36, 3); m *= 1 - Math.max(0, grime - 0.5) * 0.8; const run = fbm(wx / 6, wy / 110, this.seed + 39, 2); if (run > 0.68) m *= 1 - (run - 0.68) * 1.1;
    c = mix3(c, hex(B.moss[1]), Math.max(0, grime - 0.66) * 0.8);
    return [c[0] * m, c[1] * m, c[2] * m];
  }
  lath(wx, wy, sd) {
    const B = this.B, n = fbm(wx / 100 + sd, wy / 80, this.seed + 41, 3); if (n < 0.33) return this.brick(wx, wy, sd + 3);
    if (n > 0.56) { let c = pal(B.plaster, fbm(wx / 30, wy / 24, this.seed + 42, 2)); let m = 1; const sp = hash2(wx, wy, 43); if (sp < 0.08) m *= 0.92; const cr = fbm(wx / 6, wy / 50, this.seed + 44, 2); if (cr > 0.74) m *= 0.7; return [c[0] * m, c[1] * m, c[2] * m]; }
    const iy = ((wy % 6) + 6) % 6, row = Math.floor(wy / 6); let c = pal(B.cap, hash2(row, Math.floor((wx + row * 37) / 90), this.seed + 45)); let m = 0.8 + hash2(row, 0, 46) * 0.15;
    if (iy >= 4) return [14, 10, 10]; if (iy === 0) m *= 1.15; if (iy === 3) m *= 0.8; const grain = vnoise(wx / 14, row * 3.3, this.seed + 47); m *= 0.9 + grain * 0.2;
    if ((((wx + row * 37) % 90) + 90) % 90 === 0) m *= 0.5;
    return [c[0] * m, c[1] * m, c[2] * m];
  }
  roof(wx, wy, sd) {
    const B = this.B, n = fbm(wx / 110 + sd, wy / 80, this.seed + 51, 3); if (n < 0.4) return this.brick(wx, wy, sd + 4);
    let c = pal(B.plaster, fbm(wx / 44, wy / 30, this.seed + 52, 2)); let m = 1; const iy = ((wy % 48) + 48) % 48; if (iy === 0) m *= 0.7; else if (iy === 1) m *= 1.08;
    const streak = fbm(wx / 8, wy / 120, this.seed + 53, 2); if (streak > 0.6) m *= 1 - (streak - 0.6) * 1.2; const sp = hash2(wx, wy, 54); if (sp < 0.1) m *= 0.92; else if (sp > 0.95) m *= 1.07;
    return [c[0] * m, c[1] * m, c[2] * m];
  }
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
    const voidC = hex(B.void), tint = hex(B.back.tint), capD = hex(B.capDark); let anyM = false, anyB = false, anyF = false;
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
            const edge = 150 + (fbm(px / 90, py / 90, this.seed + 67, 2) - 0.5) * 120; const f = d < 26 ? 1 : d > edge + 70 ? 0 : 1 - smooth(26, edge + 70, d) * 0.9;
            const dith = BAYER[(py & 3) * 4 + (px & 3)]; const q = Math.floor(f * 7 + dith) / 7; m *= 0.2 + 0.8 * q;
            col = [col[0] * m, col[1] * m, col[2] * m];
            if (d > edge + 30) { const t = smooth(edge + 30, edge + 80, d); col = mix3(col, voidC, t > dith ? 1 : t * 0.6); }
          }
          dM[o] = col[0]; dM[o + 1] = col[1]; dM[o + 2] = col[2]; dM[o + 3] = 255; anyM = true;
          // overhanging growth under ledges and on cap edges goes on the front layer
        } else {
          // ----- back wall -----
          const dOut = this.distOut(px, py); const course = Math.floor(py / 8), bcx = Math.floor((px + (course & 1) * 8) / 16) * 16 + 8, bcy = course * 8 + 4;
          const reach = 118 + (fbm(bcx / 170, bcy / 150, this.seed + 70, 3) - 0.5) * 230;   // how far the back wall still stands from the rock
          const dB2 = this.distOut(bcx - (course & 1) * 8, bcy);
          const ar = this.archAt(px, py);
          if (ar && ar.d < 0) { if (ar.d > -7 && (ar.nx < -0.2 || ar.ny < -0.3)) { let col = mix3(hex(B.brick[1]), tint, 0.4); const m = 0.2 + (-ar.d / 7) * 0.14; dB[o] = col[0] * m; dB[o + 1] = col[1] * m; dB[o + 2] = col[2] * m; dB[o + 3] = 255; anyB = true; } }
          else if (ar && ar.d < 13) { // the ring of cut stone around an arch
            let col = pal(B.cap, hash2(ar.seg, ar.i, this.seed + 80)); col = mix3(col, tint, B.back.mix * 0.5); let m = B.back.dark * (1.0 + hash2(ar.seg, ar.i, 81) * 0.3); if (ar.joint) m *= 0.55; if (ar.d < 1.2) m *= 1.25; if (ar.d > 11) m *= 0.55; if (hash2(px, py, 82) < 0.08) m *= 0.85;
            dB[o] = col[0] * m; dB[o + 1] = col[1] * m; dB[o + 2] = col[2] * m; dB[o + 3] = 255; anyB = true; }
          else if (dB2 < reach) {
            let col = this.mat(px, py, 40); const lum = (col[0] + col[1] + col[2]) / 3; col = mix3(col, [lum, lum, lum], 0.25); col = mix3(col, tint, B.back.mix);
            let m = B.back.dark; if (dOut < 30) m *= 0.5 + dOut * 0.0167;                 // contact shadow against the rock
            const fade = smooth(reach * 0.45, reach, dB2); m *= 1 - fade * 0.35; if (reach - dB2 < 5) m *= 0.6;       // ragged dark lip where the wall is broken through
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
