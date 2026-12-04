// Set dressing, planned from the collision grid with fixed rules so every room is furnished the same way each visit:
// arches that open the back wall onto the depth, lamps, pipe runs, drains over pools, ceiling grates with light shafts, chains, rails, rubble.
import { hash2, hashStr, rng } from '../util.js';

export function planDecor(room, B) {
  const W = room.w, H = room.h, seed = hashStr(room.id), R = rng(seed ^ 0x9e37);
  const S = (x, y) => room.baseSolid(x, y), air = (x, y) => x >= 0 && y >= 0 && x < W && y < H && !S(x, y);
  const clearUp = (x, y, max = 16) => { let c = 0; while (c < max && air(x, y + c)) c++; return c; };
  const out = { arches: [], lamps: [], pipes: [], drains: [], grates: [], chains: [], rails: [], rubble: [], vpipes: [] };
  // floor runs: [y, x0, x1] where the cell is air (or water) with rock beneath
  const runs = []; for (let y = 1; y < H - 1; y++) { let x = 1; while (x < W - 1) { if (air(x, y) && S(x, y - 1)) { let x1 = x; while (x1 + 1 < W - 1 && air(x1 + 1, y) && S(x1 + 1, y - 1)) x1++; runs.push([y, x, x1]); x = x1 + 1; } else x++; } }
  const ceils = []; for (let y = 2; y < H - 1; y++) { let x = 1; while (x < W - 1) { if (air(x, y) && S(x, y + 1)) { let x1 = x; while (x1 + 1 < W - 1 && air(x1 + 1, y) && S(x1 + 1, y + 1)) x1++; ceils.push([y, x, x1]); x = x1 + 1; } else x++; } }
  const inArch = (x, y, pad = 0) => out.arches.some(a => x >= a.x0 - pad && x <= a.x1 + pad && y >= a.y0 - pad && y <= a.y0 + a.h + pad);
  const gateNear = (x, y, d) => room.gates.some(g => Math.abs(g.x - x) < d && Math.abs(g.y - y) < d);
  // ---- arches ----
  for (const [y, x0, x1] of runs) { const len = x1 - x0 + 1; if (len < 6) continue; let x = x0 + ((R() * 3) | 0);
    while (x + 5 <= x1 + 1) { const w = Math.min(x1 - x + 1, 5 + ((R() * 5) | 0)); let mc = 99; for (let i = x; i < x + w; i++) mc = Math.min(mc, clearUp(i, y)); const r = w / 2;
      if (mc >= 5 && R() < 0.8) { const h = Math.min(mc - 0.6, r + 1.5 + R() * 3.5); if (h >= r + 0.8 && !inArch(x - 2, y, 0) && !inArch(x + w + 1, y + h, 0) && !out.arches.some(a => x < a.x1 + 3 && x + w > a.x0 - 2 && y < a.y0 + a.h + 1 && y + h > a.y0 - 1)) out.arches.push({ x0: x, x1: x + w, y0: y, h, r, cx: x + r }); x += w + 3 + ((R() * 7) | 0); } else x += 2; } }
  // ---- drains pouring into pools ----
  for (const p of room.pools) { const span = p.x1 - p.x0 + 1; if (span < 4) continue; const n = span > 16 ? 2 : 1; for (let i = 0; i < n; i++) { const x = p.x0 + 1 + ((R() * (span - 2)) | 0); const top = p.top + 1; const c = clearUp(x, top); if (c < 4 || inArch(x + 0.5, top + 2.5, 1.2) || R() < 0.25) continue; out.drains.push({ x: x + 0.5, y: top + Math.min(3.2, c - 1.5), fall: 0, pool: p }); } }
  // ---- lamps ----
  const lampOK = (x, y, sp) => !out.lamps.some(l => Math.hypot(l.x - x, l.y - y) < sp) && !out.drains.some(d => Math.hypot(d.x - x, d.y - y) < 4);
  const spacing = room.data.dark ? 24 : 13;
  const bench = room.objects.find(o => o.k === 'bench'); if (bench) { for (const dx of [2.5, -2.5, 4.5, -4.5, 0.5]) { const lx = bench.x + dx, c = clearUp(Math.floor(lx), bench.y); if (c >= 4 && !inArch(lx, bench.y + 3.4, 0.8)) { out.lamps.push({ x: lx, y: bench.y + Math.min(3.6, c - 1.2), warm: 1 }); break; } } }
  for (const [y, x0, x1] of runs) { if (x1 - x0 < 3) continue; for (let x = x0 + 1; x < x1; x += 2) { const c = clearUp(x, y); if (c < 5) continue; const ly = y + Math.min(4.2, c - 1.6), lx = x + 0.5; if (inArch(lx, ly, 0.6) || !lampOK(lx, ly, spacing) || hash2(x, y, seed) < 0.35) continue; out.lamps.push({ x: lx, y: ly, warm: 1 }); } }
  // ---- ceiling grates with light shafts (street drains), and hanging chains ----
  for (const [y, x0, x1] of ceils) { const len = x1 - x0 + 1; if (len >= 4 && y > H * 0.35) { const gx = x0 + 1 + ((R() * Math.max(1, len - 3)) | 0); let drop = 0; while (air(gx, y - drop) && drop < 22) drop++; if (drop >= 6 && R() < 0.5 && !out.grates.some(g => Math.abs(g.x - gx) < 14)) out.grates.push({ x: gx, y: y + 1, w: Math.min(3, len - 1), drop }); }
    for (let x = x0; x <= x1; x++) if (hash2(x, y, seed + 5) < 0.07 && !room.climbs.some(c => Math.abs(c.x - x) < 2)) { let drop = 0; while (air(x, y - drop) && drop < 8) drop++; if (drop >= 3) out.chains.push({ x: x + 0.5, y: y + 1, len: 1 + hash2(x, y, seed + 6) * Math.min(4, drop - 2), hook: hash2(x, y, seed + 7) < 0.4 }); } }
  // ---- pipe runs under ceilings, and risers on the back wall ----
  for (const [y, x0, x1] of ceils) { const len = x1 - x0 + 1; if (len < 7 || R() < 0.45) continue; let ok = true; for (let x = x0; x <= x1; x++) if (!air(x, y - 1)) ok = false; if (!ok) continue; out.pipes.push({ x0, x1: x1 + 1, y: y + 0.42 - (R() < 0.5 ? 0.5 : 0), th: R() < 0.5 ? 14 : 20 }); }
  for (let i = 0; i < Math.ceil(W / 18); i++) { const x = 2 + ((R() * (W - 4)) | 0), y = 2 + ((R() * (H - 4)) | 0); if (!air(x, y)) continue; let y0 = y, y1 = y; while (air(x, y0 - 1)) y0--; while (air(x, y1 + 1)) y1++; if (y1 - y0 >= 5 && !inArch(x, y, 1) && !out.vpipes.some(p => Math.abs(p.x - x) < 5)) out.vpipes.push({ x: x + 0.5, y0, y1: y1 + 1, th: 10 + ((R() * 3) | 0) * 4 }); }
  // ---- rails along ledges and rubble in corners ----
  for (const [y, x0, x1] of runs) { const len = x1 - x0 + 1; const dropL = air(x0 - 1, y) && air(x0 - 1, y - 1) && air(x0 - 1, y - 2), dropR = air(x1 + 1, y) && air(x1 + 1, y - 1) && air(x1 + 1, y - 2);
    if (len >= 5 && (dropL || dropR) && R() < 0.4 && clearUp(x0 + 1, y) >= 3) { const a = dropL ? x0 : x0 + 1, b = dropR ? x1 + 1 : x1; if (b - a >= 3) out.rails.push({ x0: a, x1: Math.min(b, a + 3 + ((R() * 6) | 0)), y }); }
    if (S(x0 - 1, y) && R() < 0.35 && len >= 3) out.rubble.push({ x: x0, y, flip: 0, s: R() }); if (S(x1 + 1, y) && R() < 0.35 && len >= 3) out.rubble.push({ x: x1 + 1, y, flip: 1, s: R() }); }
  return out;
}
