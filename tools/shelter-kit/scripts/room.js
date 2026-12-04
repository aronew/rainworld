// Generate room tile grids for a region made by region.js (or one room from flags).
//   node scripts/room.js --region region.json --room RG_04 --out RG_04.json --png RG_04.png
//   node scripts/room.js --region region.json --all --dir rooms/ [--png 1]       (every room + summary vs profile)
//   node scripts/room.js --profile darkWarrens --screens 2x1 --exits left,right,top --png test.png
// Movement assumptions (not measured, change to your character): --jumpUp 4 --jumpAcross 5 (tiles)
'use strict';
const fs = require('fs'), path = require('path');
const { mulberry32, fbm, png, args } = require('./lib.js');
const M = require('../data/measured.json');
const A = args(process.argv.slice(2));
// terrain codes and feature bits (this kit's own format, see reference/room-format.md)
const AIR = 0, SOLID = 1, SLOPE = 2, PLATFORM = 3, MOUTH = 4;
const VPOLE = 1, HPOLE = 2, PIPE = 4, EXIT = 8, DEN = 16, BACKWALL = 32;
const JUP = +(A.jumpUp || 4), JX = +(A.jumpAcross || 5);
const lerpQ = (u, pts) => { for (let i = 1; i < pts.length; i++) if (u <= pts[i][0]) { const [a, va] = pts[i - 1], [b, vb] = pts[i]; return va + (vb - va) * (u - a) / (b - a); } return pts[pts.length - 1][1]; };

function genRoom(id, spec, P, seed) {
  const R = mulberry32(seed); const W = spec.w, H = spec.h, N = W * H;
  const T = new Uint8Array(N).fill(SOLID), F = new Uint16Array(N);
  const I = (x, y) => y * W + x, inb = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
  const prot = new Uint8Array(N); // carved route: never refilled
  const keep = new Uint8Array(N); // exit pipe tiles: never carved
  const meta = { id, kind: spec.kind, w: W, h: H, screens: spec.screens, exits: [], dens: [], shortcuts: [], water: -1, danger: spec.danger };
  const openAt = (x, y) => inb(x, y) && (T[I(x, y)] === AIR || T[I(x, y)] === PLATFORM || T[I(x, y)] === SLOPE);
  const carveDisk = (cx, cy, r, protect) => { for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) if (x >= 2 && y >= 2 && x < W - 2 && y < H - 2 && !keep[I(x, y)] && (x - cx) ** 2 + (y - cy) ** 2 <= r * r + 0.5) { T[I(x, y)] = AIR; if (protect) prot[I(x, y)] = 1; } };
  // ---- exits: pipes from the border straight inward, mouth at the inner end ----
  const bySide = {}; spec.exits.forEach((e, k) => (bySide[e.side] = bySide[e.side] || []).push(k));
  const pipeQ = [[0, 1], [0.1, 1], [0.5, P.pipeToExitP50 || 3], [0.9, P.pipeToExitP90 || 14], [1, (P.pipeToExitP90 || 14) * 1.5]];
  const anchors = [];
  for (const [side, ks] of Object.entries(bySide)) {
    const len = side === 'left' || side === 'right' ? H : W; const lo = 5, hi = len - 6;
    let pos = []; for (let t = 0; t < 50 && pos.length < ks.length; t++) { const p = lo + Math.floor(R() * (hi - lo)); if (pos.every(o => Math.abs(o - p) >= 7)) pos.push(p); }
    while (pos.length < ks.length) pos.push(lo + Math.floor(R() * (hi - lo)));
    pos.sort((a, b) => a - b);
    ks.forEach((k, j) => {
      const maxL = Math.max(1, Math.floor((side === 'left' || side === 'right' ? W : H) / 3));
      const L = Math.max(1, Math.min(maxL, Math.round(lerpQ(R(), pipeQ))));
      const p = pos[j]; const step = { left: [1, 0], right: [-1, 0], bottom: [0, 1], top: [0, -1] }[side];
      const bx = side === 'left' ? 0 : side === 'right' ? W - 1 : p, by = side === 'bottom' ? 0 : side === 'top' ? H - 1 : p;
      const tiles = []; for (let s = 0; s < L; s++) tiles.push([bx + step[0] * s, by + step[1] * s]);
      const mouth = [bx + step[0] * L, by + step[1] * L]; const inner = [mouth[0] + step[0], mouth[1] + step[1]];
      meta.exits.push({ to: spec.exits[k].to, side, border: [bx, by], mouth, pipeLength: L, tiles }); for (const [tx, ty] of tiles) keep[I(tx, ty)] = 1; keep[I(...mouth)] = 1;
      anchors.push({ x: inner[0], y: inner[1], r: 1.5 });
    });
  }
  // ---- special rooms ----
  if (spec.kind === 'shelter' || spec.kind === 'gate') {
    const cx = Math.floor(W / 2), cy = Math.floor(H / 2);
    if (spec.kind === 'shelter') { for (let y = cy - 4; y <= cy + 4; y++) for (let x = cx - 9; x <= cx + 9; x++) T[I(x, y)] = AIR; meta.sleepSpot = [cx, cy - 4]; }
    else { for (let y = cy - 4; y <= cy + 4; y++) for (let x = 3; x < W - 3; x++) T[I(x, y)] = AIR; meta.doors = [cx - 7, cx + 7]; }
    for (const a of anchors) { // straight tunnel from each exit to the chamber
      let x = a.x, y = a.y; for (let s = 0; s < 200 && !(Math.abs(x - cx) <= 8 && Math.abs(y - cy) <= 3); s++) { carveDisk(x, y, 1.2, true); if (Math.abs(x - cx) > 8) x += Math.sign(cx - x); else y += Math.sign(cy - y); }
    }
  } else {
    // ---- route: chamber centres per screen + exits, joined by a minimum spanning tree of winding tunnels ----
    const [nx, ny] = spec.screens; const sw = W / nx, sh = H / ny;
    for (let a = 0; a < nx; a++) for (let b = 0; b < ny; b++) { const k = 1 + (R() < 0.5 ? 1 : 0); for (let c = 0; c < k; c++) anchors.push({ x: Math.floor(a * sw + sw * (0.2 + 0.6 * R())), y: Math.floor(b * sh + sh * (0.2 + 0.6 * R())), r: 2.5 + R() * (P.openDepthP50 || 5) }); }
    const inMST = [0], rest = anchors.map((_, i) => i).slice(1), edges = [];
    while (rest.length) { let bd = 1e9, bi = 0, bj = 0; for (const i of inMST) for (let j = 0; j < rest.length; j++) { const d = Math.hypot(anchors[i].x - anchors[rest[j]].x, anchors[i].y - anchors[rest[j]].y); if (d < bd) { bd = d; bi = i; bj = j; } } edges.push([bi, rest[bj]]); inMST.push(rest[bj]); rest.splice(bj, 1); }
    const ns = seed % 100000;
    for (const [a, b] of edges) {
      let x = anchors[a].x, y = anchors[a].y; const tx = anchors[b].x, ty = anchors[b].y; let guard = 0;
      while ((Math.abs(x - tx) > 0 || Math.abs(y - ty) > 0) && guard++ < 4000) {
        carveDisk(x, y, 1 + R() * 1.2, true);
        const dx = Math.sign(tx - x), dy = Math.sign(ty - y); const wob = fbm(x, y, 9, ns + 7) - 0.5;
        if (dx && (!dy || R() < 0.5 + wob)) x += dx; else if (dy) y += dy; else x += dx;
      }
      carveDisk(tx, ty, 1.2, true);
    }
    for (const a of anchors) carveDisk(a.x, a.y, a.r, true);
    // ---- caverns: noise threshold chosen so the solid share lands on the profile ----
    const target = (P.tilesPct.solid || 55) / 100; const noise = new Float32Array(N);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) noise[I(x, y)] = fbm(x, y * 1.25, 14 + (P.openDepthP50 || 5) * 1.5, ns + 1, 4);
    const base = T.slice();
    const apply = th => { T.set(base); for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) if (noise[I(x, y)] > th && !keep[I(x, y)]) T[I(x, y)] = AIR; };
    const solidShare = () => { let s = 0; for (let k = 0; k < N; k++) s += T[k] === SOLID ? 1 : 0; return s / N; };
    const keepConnected = () => { const seen = new Uint8Array(N); const st = []; for (let k = 0; k < N; k++) if (prot[k] && T[k] === AIR) { seen[k] = 1; st.push(k); } while (st.length) { const c = st.pop(); const x = c % W, y = (c / W) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = I(x + dx, y + dy); if (inb(x + dx, y + dy) && !seen[n] && T[n] === AIR) { seen[n] = 1; st.push(n); } } } for (let k = 0; k < N; k++) if (T[k] === AIR && !seen[k]) T[k] = SOLID; };
    let lo = 0, hi = 1; for (let it = 0; it < 18; it++) { const th = (lo + hi) / 2; apply(th); keepConnected(); if (solidShare() > target) hi = th; else lo = th; }
    apply((lo + hi) / 2); keepConnected();
    // smoothing (cellular automaton, carved route protected)
    for (let pass = 0; pass < 2; pass++) { const c = T.slice(); for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) { const k = I(x, y); if (prot[k] || keep[k]) continue; let s = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) s += c[I(x + dx, y + dy)] === SOLID ? 1 : 0; if (s >= 6) T[k] = SOLID; else if (s <= 2) T[k] = AIR; } }
    keepConnected();
  }
  // ---- stamp exit pipes after carving ----
  for (const e of meta.exits) { for (const [x, y] of e.tiles) { T[I(x, y)] = SOLID; F[I(x, y)] |= PIPE; } F[I(...e.border)] |= EXIT; T[I(...e.mouth)] = MOUTH; }
  // ---- water ----
  if (spec.water >= 0 && spec.kind === 'room') { meta.water = Math.round(spec.water * H); }
  if (spec.kind === 'room') {
    const nOpen = () => { let s = 0; for (let k = 0; k < N; k++) if (T[k] !== SOLID && T[k] !== MOUTH) s++; return s; };
    const isWall = (x, y) => inb(x, y) && T[I(x, y)] === SOLID && !F[I(x, y)];
    // ---- slopes: stair corners (solid, air above, air on one side, solid on the other) ----
    let slopes = Math.round(N * (P.tilesPct.slope || 0.3) / 100);
    for (let k = 0; k < N * 4 && slopes > 0; k++) { const x = 3 + Math.floor(R() * (W - 6)), y = 3 + Math.floor(R() * (H - 6)); if (!isWall(x, y) || prot[I(x, y)] && false) continue; if (T[I(x, y + 1)] !== AIR || !isWall(x, y - 1)) continue; const l = T[I(x - 1, y)] === AIR, r = T[I(x + 1, y)] === AIR; if (l === r) continue; const other = l ? x + 1 : x - 1; if (!isWall(other, y)) continue; T[I(x, y)] = SLOPE; slopes--; }
    // ---- platforms: short one-way ledges inside tall open spans ----
    let plat = Math.round(N * (P.tilesPct.platform || 0.2) / 100);
    for (let k = 0; k < N * 2 && plat > 0; k++) { const x = 3 + Math.floor(R() * (W - 6)), y = 4 + Math.floor(R() * (H - 8)); let below = 0; while (y - below - 1 >= 0 && T[I(x, y - below - 1)] === AIR) below++; let above = 0; while (y + above + 1 < H && T[I(x, y + above + 1)] === AIR) above++; if (T[I(x, y)] !== AIR || below < JUP || above < 3) continue; const L = 2 + Math.floor(R() * 5); let ok = true; for (let i = 0; i < L; i++) if (!openAt(x + i, y) || T[I(x + i, y)] !== AIR) ok = false; if (!ok) continue; for (let i = 0; i < L; i++) T[I(x + i, y)] = PLATFORM; plat -= L; }
    // ---- poles: vertical poles in shafts taller than a jump; horizontal poles over wide gaps ----
    const open0 = nOpen(); let poles = Math.round(0.85 * open0 * (P.polesPer100Open || 4) / 100); const vShare = P.vertPoleShare == null ? 0.6 : P.vertPoleShare;
    const vRunQ = [[0, 1], [0.1, M.poles.vRun[0]], [0.5, M.poles.vRun[1]], [0.9, M.poles.vRun[2]], [1, M.poles.vRun[2] * 1.6]], hRunQ = [[0, 1], [0.1, M.poles.hRun[0]], [0.5, M.poles.hRun[1]], [0.9, M.poles.hRun[2]], [1, M.poles.hRun[2] * 1.6]];
    for (let k = 0; k < N * 2 && poles > 0; k++) {
      const x = 3 + Math.floor(R() * (W - 6)), y = 3 + Math.floor(R() * (H - 6)); if (T[I(x, y)] !== AIR || F[I(x, y)] & (VPOLE | HPOLE)) continue;
      if (R() < vShare) { if (!(T[I(x, y - 1)] === SOLID || T[I(x, y - 1)] === PLATFORM)) continue; const L = Math.round(lerpQ(R(), vRunQ)); let n = 0; for (let i = 0; i < L && y + i < H - 2 && T[I(x, y + i)] === AIR; i++) { F[I(x, y + i)] |= VPOLE; n++; } poles -= n; }
      else { let floorGap = 0; while (y - floorGap - 1 > 0 && T[I(x, y - floorGap - 1)] === AIR) floorGap++; if (floorGap < 2) continue; const L = Math.round(lerpQ(R(), hRunQ)); let n = 0; for (let i = 0; i < L && x + i < W - 2 && T[I(x + i, y)] === AIR; i++) { F[I(x + i, y)] |= HPOLE; n++; } poles -= n; }
    }
    // ---- dens: mouth in a wall face next to open floor, 1-3 tiles of pipe into the rock ----
    const denQ = [[0, 1], [0.1, M.spawning.denPipeLength_p10_p50_p90[0]], [0.5, M.spawning.denPipeLength_p10_p50_p90[1]], [0.9, M.spawning.denPipeLength_p10_p50_p90[2]], [1, 4]];
    const faces = []; for (let y = 3; y < H - 3; y++) for (let x = 3; x < W - 3; x++) { if (!isWall(x, y)) continue; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (T[I(x + dx, y + dy)] === AIR) faces.push([x, y, -dx, -dy]); }
    for (const d of spec.dens || []) {
      for (let t = 0; t < 60; t++) { const [x, y, dx, dy] = faces[Math.floor(R() * faces.length)] || []; if (x == null) break; const L = Math.max(1, Math.round(lerpQ(R(), denQ))); const tl = []; let ok = true; for (let s = 1; s <= L; s++) { const px = x + dx * s, py = y + dy * s; if (!isWall(px, py)) { ok = false; break; } tl.push([px, py]); } if (!ok || !isWall(x, y)) continue; T[I(x, y)] = MOUTH; tl.forEach(([px, py]) => F[I(px, py)] |= PIPE); const [ex, ey] = tl[tl.length - 1]; F[I(ex, ey)] |= DEN; meta.dens.push({ den: d.den, mouth: [x, y], end: [ex, ey], spawn: d }); break; }
    }
    // ---- in-room shortcuts: pipe through solid rock between two wall faces 9-37 tiles apart ----
    const meanScr = P.screensTotal / P.rooms, lam = (P.inRoomShortcutsPerRoom || 0.5) * spec.screens[0] * spec.screens[1] / meanScr; let want = 0; for (let L = Math.exp(-lam), p = R(); p > L; p *= R()) want++;
    for (let s = 0; s < want; s++) {
      for (let t = 0; t < 30; t++) {
        const a = faces[Math.floor(R() * faces.length)], b = faces[Math.floor(R() * faces.length)]; if (!a || !b) break; const d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (d < 9 || d > 37 || !isWall(a[0], a[1]) || !isWall(b[0], b[1])) continue;
        const prev = new Int32Array(N).fill(-1); const st = [I(a[0], a[1])]; prev[st[0]] = st[0]; const goal = I(b[0], b[1]); let found = false;
        for (let h = 0; h < st.length && !found; h++) { const c = st[h]; const x = c % W, y = (c / W) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (nx < 1 || ny < 1 || nx >= W - 1 || ny >= H - 1) continue; const n = I(nx, ny); if (prev[n] >= 0) continue; if (n === goal) { prev[n] = c; found = true; break; } if (!isWall(nx, ny)) continue; prev[n] = c; st.push(n); } }
        if (!found) continue; const tl = []; for (let c = goal; c !== st[0]; c = prev[c]) tl.push(c); tl.push(st[0]); if (tl.length > 45) continue;
        tl.forEach(c => F[c] |= PIPE); T[tl[0]] = MOUTH; T[tl[tl.length - 1]] = MOUTH; meta.shortcuts.push({ a: [a[0], a[1]], b: [b[0], b[1]], length: tl.length - 2 }); break;
      }
    }
    // ---- background wall behind open space ----
    const bw = (P.wallBehindPctOfOpen || 20) / 100; for (let k = 0; k < N; k++) if (T[k] === AIR && fbm(k % W, (k / W) | 0, 10, (seed + 99) % 100000, 3) < bw + 0.15 * (bw - 0.5)) F[k] |= BACKWALL;
  }
  // ---- movement check + repair ----
  const res = reach(T, F, W, H, meta);
  for (let it = 0; it < 40 && res.unreached.length; it++) { repair(T, F, W, H, meta, res, R, it); Object.assign(res, reach(T, F, W, H, meta)); }
  meta.reachable = res.unreached.length === 0; meta.unreached = res.unreached;
  return { T, F, meta };
}

// Movement graph over open tiles: walk on support, fall (with drift), climb poles and 1-wide shafts, swim, jump
// inside a JUP x JX box (column above start must be clear, then the row), pipes join their two mouths.
function reach(T, F, W, H, meta) {
  const N = W * H, I = (x, y) => y * W + x, inb = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
  const pass = (x, y) => inb(x, y) && T[I(x, y)] !== SOLID && T[I(x, y)] !== SLOPE;
  const wet = (x, y) => meta.water >= 0 && y < meta.water;
  const sup = (x, y) => { if (!inb(x, y - 1)) return true; const b = T[I(x, y - 1)]; return b === SOLID || b === SLOPE || b === PLATFORM || b === MOUTH || (F[I(x, y)] & (VPOLE | HPOLE)) || wet(x, y) || wet(x, y - 1); };
  const seen = new Uint8Array(N); const st = [];
  const mouths = meta.exits.map(e => e.mouth); if (!mouths.length) return { seen, unreached: [] };
  const push = (x, y) => { if (!pass(x, y)) return; const k = I(x, y); if (!seen[k]) { seen[k] = 1; st.push(k); } };
  push(...mouths[0]);
  const scLink = new Map(); for (const s of meta.shortcuts) { scLink.set(I(...s.a), s.b); scLink.set(I(...s.b), s.a); }
  while (st.length) {
    const c = st.pop(); const x = c % W, y = (c / W) | 0;
    if (scLink.has(c)) push(...scLink.get(c));
    if (T[c] === MOUTH) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) push(x + dx, y + dy);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (inb(nx, ny) && T[I(nx, ny)] === MOUTH) push(nx, ny); }
    if (wet(x, y)) { for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) push(x + dx, y + dy); continue; }
    if (!sup(x, y)) { if (inb(x, y + 1) && F[I(x, y + 1)] & (VPOLE | HPOLE)) push(x, y + 1); push(x, y - 1); if (pass(x, y - 1)) { push(x - 1, y - 1); push(x + 1, y - 1); } if (!pass(x, y - 1)) { push(x - 1, y); push(x + 1, y); } continue; }
    push(x - 1, y); push(x + 1, y); push(x, y - 1);
    if (F[c] & VPOLE || (inb(x, y + 1) && F[I(x, y + 1)] & VPOLE)) push(x, y + 1);
    if (!pass(x - 1, y) && !pass(x + 1, y)) push(x, y + 1); // 1-wide shaft: climb
    for (let dy = 1; dy <= JUP; dy++) { if (!pass(x, y + dy)) break; for (const sx of [-1, 1]) for (let dx = 0; dx <= JX; dx++) { if (!pass(x + sx * dx, y + dy)) break; push(x + sx * dx, y + dy); } }
  }
  const unreached = []; meta.exits.forEach((e, i) => { if (!seen[I(...e.mouth)]) unreached.push('exit:' + e.to); });
  meta.dens.forEach(d => { if (!seen[I(...d.mouth)]) unreached.push('den:' + d.den); });
  return { seen, unreached };
}
// Repair: open-space path from the reached set to an unreached mouth; poles on rises taller than a jump and over
// gaps wider than a jump, then try again.
function repair(T, F, W, H, meta, res, R, it) {
  const N = W * H, I = (x, y) => y * W + x;
  const tgt = res.unreached[it % res.unreached.length]; let goal;
  if (tgt.startsWith('exit:')) goal = meta.exits.find(e => 'exit:' + e.to === tgt).mouth; else goal = meta.dens.find(d => 'den:' + d.den === tgt).mouth;
  // Dijkstra over (tile, axis) with a turn penalty so the path is a few straight runs
  const g = I(...goal); const INF = 1e9; const D = new Float64Array(N * 2).fill(INF), PV = new Int32Array(N * 2).fill(-1);
  const buckets = []; const pushB = (c, st) => { (buckets[c] = buckets[c] || []).push(st); };
  for (let k = 0; k < N; k++) if (res.seen[k]) for (const ax of [0, 1]) { D[k * 2 + ax] = 0; PV[k * 2 + ax] = k * 2 + ax; pushB(0, k * 2 + ax); }
  let found = false, end = -1;
  for (let c = 0; c < buckets.length + 1 && !found && c < 100000; c++) { const bk = buckets[c]; if (!bk) continue; for (let i = 0; i < bk.length; i++) { const st = bk[i]; if (D[st] !== c) continue; const k = st >> 1, ax = st & 1; if (k === g) { found = true; end = st; break; } const x = k % W, y = (k / W) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (nx < 1 || ny < 1 || nx >= W - 1 || ny >= H - 1) continue; const n = I(nx, ny); if ((T[n] === SOLID || T[n] === SLOPE) && n !== g) continue; const nax = dx ? 0 : 1; const ns = n * 2 + nax; const nc = c + 1 + (nax !== ax ? 4 : 0); if (nc < D[ns]) { D[ns] = nc; PV[ns] = st; pushB(nc, ns); } } } }
  const prev = new Int32Array(N).fill(-1); if (found) { let st = end; while (PV[st] !== st) { prev[st >> 1] = PV[st] >> 1; st = PV[st]; } prev[st >> 1] = st >> 1; }
  if (!found) { // dig a 2-high tunnel straight to the goal from the nearest reached tile
    let best = -1, bd = 1e9; for (let k = 0; k < N; k++) if (res.seen[k]) { const d = Math.abs(k % W - goal[0]) + Math.abs(((k / W) | 0) - goal[1]); if (d < bd) { bd = d; best = k; } }
    let x = best % W, y = (best / W) | 0; while (x !== goal[0] || y !== goal[1]) { if (x !== goal[0]) x += Math.sign(goal[0] - x); else y += Math.sign(goal[1] - y); for (const yy of [y, y + 1]) if (yy < H - 1 && T[I(x, yy)] === SOLID && !F[I(x, yy)] && !(x === goal[0] && yy === goal[1])) T[I(x, yy)] = AIR; if (y !== goal[1] || x !== goal[0]) F[I(x, y)] |= VPOLE; }
    return;
  }
  const pathT = [g]; for (let c = g; prev[c] !== c; c = prev[c]) pathT.push(prev[c]); pathT.reverse();
  const air = c => T[c] === AIR || T[c] === PLATFORM; const below = c => c - W >= 0 && (T[c - W] === SOLID || T[c - W] === SLOPE || T[c - W] === PLATFORM || T[c - W] === MOUTH);
  for (let i = 0; i + 1 < pathT.length; i++) { const p = pathT[i], c = pathT[i + 1]; if (Math.abs(p - c) === W) { if (air(p)) F[p] |= VPOLE; if (air(c)) F[c] |= VPOLE; } else { if (air(p) && !below(p) && !(F[p] & VPOLE)) F[p] |= HPOLE; if (air(c) && !below(c) && !(F[c] & VPOLE)) F[c] |= HPOLE; } }
}

function metrics(T, F, W, H, meta) {
  const N = W * H; let solid = 0, slope = 0, plat = 0, open = 0, vp = 0, hp = 0;
  for (let k = 0; k < N; k++) { const t = T[k]; if (t === SOLID) solid++; else if (t === SLOPE) slope++; else if (t === PLATFORM) plat++; if (t !== SOLID && t !== MOUTH) open++; if (F[k] & VPOLE) vp++; if (F[k] & HPOLE) hp++; }
  return { solidPct: +(100 * solid / N).toFixed(1), slopePct: +(100 * slope / N).toFixed(2), platformPct: +(100 * plat / N).toFixed(2), polesPer100Open: +(100 * (vp + hp) / Math.max(1, open)).toFixed(2), exits: meta.exits.length, pipeLengths: meta.exits.map(e => e.pipeLength), dens: meta.dens.length, shortcuts: meta.shortcuts.length, reachable: meta.reachable };
}

function render(T, F, W, H, meta, px = 4) {
  const img = Buffer.alloc(W * px * H * px * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = y * W + x, t = T[k], f = F[k]; let c = t === SOLID ? [38, 42, 52] : t === SLOPE ? [80, 86, 100] : t === PLATFORM ? [150, 110, 70] : t === MOUTH ? [245, 210, 80] : (f & BACKWALL ? [150, 156, 166] : [196, 202, 210]);
    if (t === SOLID && f & PIPE) c = [120, 90, 50]; if (f & EXIT) c = [230, 70, 60]; if (f & DEN) c = [170, 90, 200];
    if (meta.water >= 0 && y < meta.water && t !== SOLID) c = [c[0] * 0.5 + 20, c[1] * 0.6 + 50, c[2] * 0.6 + 100];
    for (let yy = 0; yy < px; yy++) for (let xx = 0; xx < px; xx++) {
      const X = x * px + xx, Y = (H - 1 - y) * px + yy; let cc = c;
      if (f & VPOLE && (xx === (px >> 1) || xx === (px >> 1) - 1)) cc = [250, 250, 250]; if (f & HPOLE && (yy === (px >> 1) || yy === (px >> 1) - 1)) cc = [250, 250, 250];
      const o = (Y * W * px + X) * 3; img[o] = cc[0]; img[o + 1] = cc[1]; img[o + 2] = cc[2];
    }
  }
  return png(W * px, H * px, img);
}
function save(file, g) { const m = g.meta; fs.writeFileSync(file, JSON.stringify({ ...m, exits: m.exits.map(({ tiles, ...e }) => e), terrain: Buffer.from(g.T).toString('base64'), features: Buffer.from(new Uint8Array(g.F.buffer)).toString('base64'), encoding: 'terrain: Uint8 per tile, features: Uint16 LE per tile, row-major, row 0 = bottom' })); }

if (require.main === module) {
  let region = A.region ? JSON.parse(fs.readFileSync(A.region, 'utf8')) : null;
  if (!region) { // single test room from flags
    const [nx, ny] = (A.screens || '1x1').split('x').map(Number); const exits = (A.exits || 'left,right').split(',').map((s, i) => ({ to: 'X' + i, side: s }));
    region = { profile: A.profile || 'startOutskirts', seed: +(A.seed || 1), rooms: { TEST: { kind: A.kind || 'room', screens: [nx, ny], w: nx === 1 ? 48 : 51 * nx + 2, h: ny === 1 ? 35 : 39 * ny - 3, exits, water: A.water != null ? +A.water : -1, danger: 'Rain', dens: Array.from({ length: +(A.dens || 2) }, (_, i) => ({ den: i, role: 'stalker', count: 1 })) } } };
    A.room = 'TEST';
  }
  const P = M.profiles[region.profile]; const ids = A.all ? Object.keys(region.rooms) : [A.room || Object.keys(region.rooms)[0]];
  if (A.dir) fs.mkdirSync(A.dir, { recursive: true });
  const rows = [];
  ids.forEach((id, n) => {
    const spec = region.rooms[id]; const g = genRoom(id, spec, P, (region.seed * 131 + n * 977 + 17) >>> 0); const m = metrics(g.T, g.F, spec.w, spec.h, g.meta); rows.push({ id, kind: spec.kind, ...m });
    if (A.all) { save(path.join(A.dir, id + '.json'), g); if (A.png) fs.writeFileSync(path.join(A.dir, id + '.png'), render(g.T, g.F, spec.w, spec.h, g.meta, +(A.px || 4))); }
    else { if (A.out) save(A.out, g); if (A.png) fs.writeFileSync(A.png, render(g.T, g.F, spec.w, spec.h, g.meta, +(A.px || 6))); console.log(id, JSON.stringify(m)); if (g.meta.unreached.length) console.log('unreached', g.meta.unreached); }
  });
  if (A.all) {
    const rs = rows.filter(r => r.kind === 'room'); const avg = k => +(rs.reduce((s, r) => s + r[k], 0) / rs.length).toFixed(2); const allPipes = rows.flatMap(r => r.pipeLengths).sort((a, b) => a - b);
    const got = { rooms: rows.length, reachableRooms: rows.filter(r => r.reachable).length, solidPct: avg('solidPct'), slopePct: avg('slopePct'), platformPct: avg('platformPct'), polesPer100Open: avg('polesPer100Open'), pipeToExitP50: allPipes[allPipes.length >> 1], dens: rows.reduce((s, r) => s + r.dens, 0), inRoomShortcutsPerRoom: +(rows.reduce((s, r) => s + r.shortcuts, 0) / rs.length).toFixed(2) };
    const want = { solidPct: P.tilesPct.solid, slopePct: P.tilesPct.slope, platformPct: P.tilesPct.platform, polesPer100Open: P.polesPer100Open, pipeToExitP50: P.pipeToExitP50, inRoomShortcutsPerRoom: P.inRoomShortcutsPerRoom };
    fs.writeFileSync(path.join(A.dir, '_summary.json'), JSON.stringify({ got, want, rooms: rows }, null, 1));
    console.log('got ', JSON.stringify(got)); console.log('want', JSON.stringify(want));
    const bad = rows.filter(r => !r.reachable); if (bad.length) console.log('not fully reachable:', bad.map(r => r.id).join(' '));
  }
}
module.exports = { genRoom, reach, metrics, render, AIR, SOLID, SLOPE, PLATFORM, MOUTH, VPOLE, HPOLE, PIPE, EXIT, DEN, BACKWALL };
