// RAT CITY: the rat layer. Runs inside terrain.js after a room's rock is final and before it is furnished.
// The rat swims and climbs from the first minute, so water and climbables are placed strategically:
//   * Flood water fills basins (pits and sumps below the lowest way out), deeper in the lower districts.
//     Spike pits and lock zones stay dry, so a dash gap can never be swum across.
//   * Climbables (wall pipes, hanging chains, vines, cables) are only kept if every ability lock in the
//     room is still closed without its key, even to a player who already owns every earlier ability.
// Every lock is re-proven with swim + climb in the movement search (see the `rat` branch in terrain.js search()).
'use strict';
const AIR = 0, SOLID = 1, SPIKE = 2, ANCHOR = 3, SEAL = 4, BREAK = 5, LEVERGATE = 6;

// minimax flood: spill[c] = the lowest water level at which cell c drains out of the room
function spillLevels(g) {
  const W = g.W, H = g.H, spill = new Int16Array(W * H).fill(32767), open = k => g.c[k] === AIR || g.c[k] === ANCHOR || g.c[k] === SPIKE;
  const buckets = Array.from({ length: H + 1 }, () => []);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const k = y * W + x; if (open(k) && (x === 0 || x === W - 1 || y === 0 || y === H - 1)) { spill[k] = y; buckets[y].push(k); } }
  for (let lv = 0; lv <= H; lv++) { const b = buckets[lv]; for (let i = 0; i < b.length; i++) { const k = b[i]; if (spill[k] !== lv) continue; const x = k % W, y = (k / W) | 0;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; const n = ny * W + nx; if (!open(n)) continue; const s = Math.max(lv, ny); if (s < spill[n]) { spill[n] = s; buckets[s].push(n); } } } }
  return spill;
}

function components(mask, W, H) {
  const id = new Int32Array(W * H).fill(-1), comps = [];
  for (let k0 = 0; k0 < W * H; k0++) { if (!mask[k0] || id[k0] >= 0) continue; const c = { cells: [], minY: 1e9, maxY: -1, minX: 1e9, maxX: -1 }; const q = [k0]; id[k0] = comps.length;
    for (let i = 0; i < q.length; i++) { const k = q[i], x = k % W, y = (k / W) | 0; c.cells.push(k); c.minY = Math.min(c.minY, y); c.maxY = Math.max(c.maxY, y); c.minX = Math.min(c.minX, x); c.maxX = Math.max(c.maxX, x);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; const n = ny * W + nx; if (mask[n] && id[n] < 0) { id[n] = comps.length; q.push(n); } } }
    comps.push(c); }
  return comps;
}

// opt: { flood (0..1), maxDepth, climbKinds: { wall, hang }, R (rng), validate(B) -> problems[], lockLeaks(B) -> gate ids, gain(B) -> Set of reachable stand keys }
function ratLayer(room, B, opt) {
  const g = B.g, W = g.W, H = g.H, R = opt.R; const ri = (a, b) => a + Math.floor(R() * (b - a + 1));
  const rat = B.rat = { water: new Uint8Array(W * H), climbs: [], pools: [] };
  const log = { poolsTried: 0, poolsDropped: 0, climbsTried: 0, climbsRejectedByLock: 0 };
  // ---------- water ----------
  if (opt.flood > 0 && room.role !== 'start' || opt.flood > 0.3) {
    const spill = spillLevels(g); const under = new Uint8Array(W * H);
    for (let k = 0; k < W * H; k++) if (g.c[k] !== SOLID && g.c[k] !== SEAL && g.c[k] !== BREAK && g.c[k] !== LEVERGATE && spill[k] < 32767 && ((k / W) | 0) < spill[k]) under[k] = 1;
    for (const basin of components(under, W, H)) {
      const S = spill[basin.cells[0]], depth = S - basin.minY; if (depth < 1) continue;
      if (basin.cells.some(k => g.c[k] === SPIKE || g.prot[k])) continue;            // hazard pits and lock zones stay dry
      if (R() > 0.35 + opt.flood * 0.65) continue;                                    // not every basin holds water
      const d = Math.min(opt.maxDepth, Math.max(1, Math.round(depth * opt.flood * (0.55 + 0.45 * R())))); const Lw = basin.minY + d;
      const m = new Uint8Array(W * H); for (const k of basin.cells) if (((k / W) | 0) < Lw) m[k] = 1;
      for (const pool of components(m, W, H)) {
        const top = pool.maxY; const surf = pool.cells.filter(k => ((k / W) | 0) === top); if (surf.length < 3 || pool.cells.length < 4) continue;
        if (surf.some(k => g.get(k % W, top + 1) === SOLID) && surf.every(k => g.get(k % W, top + 1) === SOLID)) continue; // no air above: skip a fully roofed pocket
        log.poolsTried++; for (const k of pool.cells) rat.water[k] = 1; pool.top = top; rat.pools.push(pool);
      }
    }
    // keep the room playable for the abilities the player arrives with: drop pools until every open gate still connects
    let probs = opt.validate(B); while (probs.length && rat.pools.length) { rat.pools.sort((a, b) => a.cells.length - b.cells.length); const p = rat.pools.pop(); for (const k of p.cells) rat.water[k] = 0; log.poolsDropped++; probs = opt.validate(B); }
    // water must not open a lock either (e.g. swimming under a wall): drop pools until no lock leaks
    let leaks = opt.lockLeaks(B); while (leaks.length && rat.pools.length) { const p = rat.pools.pop(); for (const k of p.cells) rat.water[k] = 0; log.poolsDropped++; leaks = opt.lockLeaks(B); }
  }
  // ---------- climbables ----------
  const solid = (x, y) => { const v = g.get(x, y); return v === SOLID || v === SEAL; }, free = (x, y) => { const v = g.get(x, y); return v === AIR; };
  const nearProt = (x, y0, y1) => { for (let xx = Math.max(0, x - 5); xx <= Math.min(W - 1, x + 5); xx++) for (let y = Math.max(0, y0 - 3); y <= Math.min(H - 1, y1 + 3); y++) if (g.prot[y * W + xx]) return true; return false; };
  const cands = [];
  for (let x = 1; x < W - 1; x++) for (const s of [-1, 1]) {            // wall pipes: a face 6+ tall with a floor at its foot and a ledge on top
    let y0 = -1; for (let y = 1; y <= H - 1; y++) { const f = y < H - 1 && solid(x, y) && free(x + s, y); if (f && y0 < 0) y0 = y; if (!f && y0 >= 0) { const y1 = y - 1; const cx = x + s;
        if (y1 - y0 + 1 >= 6 && y1 - y0 + 1 <= 26 && free(x, y1 + 1) && free(x, y1 + 2) && free(cx, y1 + 1) && free(cx, y1 + 2) && (solid(cx, y0 - 1) || rat.water[(y0 - 1) * W + cx] || rat.water[y0 * W + cx]) && !nearProt(cx, y0, y1 + 1)) cands.push({ kind: opt.climbKinds.wall, type: 'wall', x: cx, y0, y1: y1 + 1, side: -s });
        y0 = -1; } } }
  for (let x = 2; x < W - 2; x++) for (let yc = 8; yc < H; yc++) {     // hanging lines: an air column 8+ tall under a ceiling
    if (!(solid(x, yc) && free(x, yc - 1))) continue; let yb = yc - 1; while (yb > 0 && free(x, yb - 1)) yb--; const len = yc - yb;
    if (len < 8 || len > 30 || !solid(x, yb - 1)) continue; const y0 = yb + ri(2, 3), y1 = yc - 1; if (y1 - y0 < 5 || nearProt(x, y0, y1)) continue;
    if (!free(x - 1, y0) || !free(x + 1, y0)) continue; cands.push({ kind: opt.climbKinds.hang, type: 'hang', x, y0, y1 });
  }
  // sample candidates spread across the room, then keep the ones that add rat-only reach without opening any lock
  for (let i = cands.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [cands[i], cands[j]] = [cands[j], cands[i]]; }
  const picked = []; for (const c of cands) { if (picked.length >= 14) break; if (picked.every(p => Math.abs(p.x - c.x) >= 7 || Math.abs((p.y0 + p.y1) - (c.y0 + c.y1)) / 2 >= 12)) picked.push(c); }
  const budget = Math.max(1, Math.min(6, Math.round((W * H) / 1800 * (opt.climbDensity ?? 1)))); let comfort = Math.max(1, Math.round(budget / 2));
  let base = opt.gain(B);
  const scored = picked.map(c => { rat.climbs.push(c); const s = opt.gain(B); rat.climbs.pop(); let n = 0; for (const k of s) if (!base.has(k) && k >= W && g.c[k - W] === SOLID && !rat.water[k]) n++; return { c, n }; }).sort((a, b) => b.n - a.n);
  for (const sc of scored) {
    if (rat.climbs.length >= budget) break; if (sc.n === 0 && comfort-- <= 0) continue;
    log.climbsTried++; rat.climbs.push(sc.c);
    if (opt.lockLeaks(B).length || opt.validate(B).length) { rat.climbs.pop(); log.climbsRejectedByLock++; continue; }
    const now = opt.gain(B); const fresh = []; for (const k of now) if (!base.has(k) && g.c[k - W] === SOLID && !rat.water[k]) fresh.push(k);
    sc.c.opens = fresh.length; if (fresh.length >= 3) { let best = fresh[0], bd = -1; for (const k of fresh) { const d = Math.abs(k % W - sc.c.x) + Math.abs(((k / W) | 0) - sc.c.y0); if (d > bd) { bd = d; best = k; } } sc.c.cache = [best % W, (best / W) | 0]; }
    base = now;
  }
  rat.log = log; return rat;
}

// run-length rows for the room file: [y, x0, x1]
function poolRows(pool, W) { const rows = new Map(); for (const k of pool.cells) { const y = (k / W) | 0, x = k % W; if (!rows.has(y)) rows.set(y, []); rows.get(y).push(x); } const out = []; for (const [y, xs] of [...rows].sort((a, b) => a[0] - b[0])) { xs.sort((a, b) => a - b); let s = xs[0], p = xs[0]; for (let i = 1; i <= xs.length; i++) { if (xs[i] !== p + 1) { out.push([y, s, p]); s = xs[i]; } p = xs[i]; } } return out; }
module.exports = { ratLayer, poolRows };
