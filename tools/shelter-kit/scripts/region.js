// Generate one region: room graph (corridor rooms, loops, shelter leaves, gate rooms), room sizes in screens,
// a 2D map layout with exit sides, water, danger type, dens, spawns and lineage dens.
// node scripts/region.js --profile startOutskirts [--rooms 50] [--seed 1] [--prefix AB] --out region.json [--png map.png]
'use strict';
const fs = require('fs');
const { mulberry32, png, args } = require('./lib.js');
const M = require('../data/measured.json');
const A = args(process.argv.slice(2));
const profName = A.profile || 'startOutskirts';
const P = M.profiles[profName];
if (!P) { console.error('unknown profile ' + profName + '; one of: ' + Object.keys(M.profiles).join(', ')); process.exit(1); }
const seed = +(A.seed || 1), R = mulberry32(seed);
const V = +(A.rooms || P.rooms), sc = V / P.rooms;
const nS = A.shelters != null ? +A.shelters : Math.max(1, Math.round(P.shelters * sc));
const nG = A.gates != null ? +A.gates : Math.max(1, Math.round(P.gates * sc));
const nL = A.loops != null ? +A.loops : Math.round(P.loops * sc);
const N = V - nS - nG;
const prefix = (A.prefix || 'RG').toUpperCase();
const pick = (arr) => arr[Math.floor(R() * arr.length)];
const wpick = (obj) => { const e = Object.entries(obj).filter(([, w]) => w > 0); const t = e.reduce((s, [, w]) => s + w, 0); let r = R() * t; for (const [k, w] of e) { if ((r -= w) <= 0) return k; } return e[e.length - 1][0]; };
const q = (a, p) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };

// ---------- graph helpers ----------
function bfs(adj, src) { const d = new Array(adj.length).fill(-1); d[src] = 0; const qq = [src]; for (let h = 0; h < qq.length; h++) { const c = qq[h]; for (const n of adj[c]) if (d[n] < 0) { d[n] = d[c] + 1; qq.push(n); } } return d; }
function diameter(adj) { let m = 0; for (let i = 0; i < adj.length; i++) for (const v of bfs(adj, i)) m = Math.max(m, v); return m; }

// ---------- 1-4. graph: backbone + side branches + loops + gate leaves + shelter leaves ----------
// Built many times with different backbone lengths and shelter spreads; the build closest to the measured
// diameter and hops-to-shelter wins.
const wantDiam = Math.max(4, Math.round(P.diameter * Math.pow(sc, 0.8)));
function build(Lb, spreadK, rr) {
  const pk = a => a[Math.floor(rr() * a.length)];
  const adj = []; const add = () => { adj.push([]); return adj.length - 1; }; const link = (a, b) => { adj[a].push(b); adj[b].push(a); };
  for (let i = 0; i < Lb; i++) { add(); if (i) link(i - 1, i); }
  while (adj.length < N) {
    let len = 1; while (rr() < 0.45 && len < 4) len++; len = Math.min(len, N - adj.length);
    const roots = []; for (let i = 0; i < adj.length; i++) if (adj[i].length < 3) roots.push(i);
    let prev = pk(roots); for (let k = 0; k < len; k++) { const c = add(); link(prev, c); prev = c; }
  }
  // loops: endpoints prefer dead ends, graph distance 3..9
  let made = 0;
  for (let t = 0; made < nL && t < 600; t++) {
    const ends = adj.map((a, i) => [i, a.length === 1 ? 4 : a.length === 2 ? 1 : a.length === 3 ? 0.3 : 0]);
    const tot = ends.reduce((s, e) => s + e[1], 0); let r = rr() * tot, u = 0; for (const e of ends) if ((r -= e[1]) <= 0) { u = e[0]; break; }
    const d = bfs(adj, u); const c = ends.filter(([v, w]) => v !== u && w > 0 && d[v] >= 3 && d[v] <= 9 && !adj[u].includes(v));
    if (!c.length) continue; const t2 = c.reduce((s, e) => s + e[1], 0); let r2 = rr() * t2, v = c[0][0]; for (const e of c) if ((r2 -= e[1]) <= 0) { v = e[0]; break; }
    link(u, v); made++;
  }
  const kinds = new Array(N).fill('room');
  // gates: far from the centre and from each other, dead ends first
  const ecc = adj.map((_, i) => Math.max(...bfs(adj, i))); const center = ecc.indexOf(Math.min(...ecc)); const dc = bfs(adj, center);
  const gateAt = [];
  for (let g = 0; g < nG; g++) {
    const dg = gateAt.map(a => bfs(adj, a));
    const cand = []; for (let i = 0; i < N; i++) if (adj[i].length < 4 && !gateAt.includes(i)) cand.push([i, dc[i] * 2 + (dg.length ? Math.min(12, ...dg.map(d => d[i])) * 1.5 : 0) + (adj[i].length === 1 ? 3 : 0) + rr()]);
    cand.sort((a, b) => b[1] - a[1]); gateAt.push(pk(cand.slice(0, 3))[0]);
  }
  for (const a of gateAt) { const id = add(); kinds.push('gate'); link(a, id); }
  // shelters: greedy cover, picking among the top spreadK candidates (bigger = patchier coverage)
  const shelterAt = [];
  for (let s = 0; s < nS; s++) {
    const ds = shelterAt.map(a => bfs(adj, a)); const cur = i => ds.length ? Math.min(...ds.map(d => d[i])) + 1 : 50;
    const cand = [];
    for (let c = 0; c < N; c++) { if (adj[c].length >= 4 || shelterAt.includes(c)) continue; const d = bfs(adj, c); let gain = 0; for (let i = 0; i < adj.length; i++) gain += Math.max(0, cur(i) - (d[i] + 1)); cand.push([c, gain + (adj[c].length === 1 ? 2 : 0) + rr()]); }
    cand.sort((a, b) => b[1] - a[1]); shelterAt.push(pk(cand.slice(0, spreadK))[0]);
  }
  for (const a of shelterAt) { const id = add(); kinds.push('shelter'); link(a, id); }
  const sh = kinds.map((k, i) => k === 'shelter' ? i : -1).filter(i => i >= 0).map(i => bfs(adj, i));
  const hops = kinds.map((k, i) => k === 'shelter' ? null : Math.min(...sh.map(d => d[i]))).filter(v => v != null);
  const mean = hops.reduce((s, v) => s + v, 0) / hops.length;
  return { adj, kinds, center, diam: diameter(adj), mean };
}
let best = null;
const LbMin = Math.max(2, Math.round(N * 0.15)), LbMax = Math.max(LbMin, Math.round(N * 0.85));
for (let k = 0; k < 90; k++) {
  const Lb = LbMin + Math.floor((LbMax - LbMin) * ((k * 7) % 90) / 89), spreadK = [1, 2, 3, 4, 6, 9, 14, 22, N][k % 9];
  const g = build(Lb, spreadK, mulberry32(seed * 7919 + k));
  const score = Math.abs(g.diam - wantDiam) / wantDiam + 1.5 * Math.abs(g.mean - P.hopsToShelter.mean) / P.hopsToShelter.mean;
  if (!best || score < best.score) best = { ...g, score };
}
const adj = best.adj, center = best.center;
const nodes = best.kinds.map(kind => ({ kind }));

// ---------- 5. names, sizes (shape table re-weighted so mean screens/room matches the profile) ----------
const pad = n => String(n).padStart(2, '0'); let ni = 0, si = 0, gi = 0;
nodes.forEach((n, i) => { n.id = n.kind === 'room' ? `${prefix}_${pad(++ni)}` : n.kind === 'shelter' ? `${prefix}_S${pad(++si)}` : `GATE_${prefix}_${++gi}`; n.i = i; });
const shapes = {}; for (const [k, v] of Object.entries(M.roomSizes)) if (k[0] !== '_') { const [a, b] = k.split('x').map(Number); const key = a <= b ? `${a}x${b}` : `${b}x${a}`; shapes[key] = (shapes[key] || 0) + v.rooms; }
const scr = k => k.split('x').reduce((a, b) => a * b, 1);
const wantMean = Math.max(1, (P.screensTotal - P.shelters - P.gates) / Math.max(1, P.rooms - P.shelters - P.gates));
let lo = -4, hi = 4; for (let it = 0; it < 40; it++) { const lam = (lo + hi) / 2; let s = 0, t = 0; for (const [k, w] of Object.entries(shapes)) { const ww = w * Math.exp(lam * scr(k)); s += ww * scr(k); t += ww; } if (s / t < wantMean) lo = lam; else hi = lam; }
const shapeW = Object.fromEntries(Object.entries(shapes).map(([k, w]) => [k, w * Math.exp(lo * scr(k))]));
const pv = (P.verticalRooms + 1) / (P.verticalRooms + P.horizontalRooms + 2);
const tiles = (nx, ny) => [nx === 1 ? 48 : 51 * nx + 2, ny === 1 ? 35 : 39 * ny - 3];
for (const n of nodes) {
  let nx = 1, ny = 1;
  if (n.kind === 'room') { const [a, b] = wpick(shapeW).split('x').map(Number); if (a !== b && R() < pv) { nx = a; ny = b; } else { nx = b; ny = a; } }
  n.screens = [nx, ny]; [n.w, n.h] = tiles(nx, ny);
}
// ---------- 6. hops to shelter ----------
const sd = nodes.filter(n => n.kind === 'shelter').map(n => bfs(adj, n.i));
nodes.forEach(n => n.hopsToShelter = Math.min(...sd.map(d => d[n.i])));

// ---------- 7. map layout: BFS placement with side weights, then exit sides from geometry ----------
const SIDEW = { left: M.exitSides.left, right: M.exitSides.right, bottom: M.exitSides.bottom, top: M.exitSides.top };
const place = {}; const rects = [];
const overlap = (r) => rects.some(o => r.x < o.x + o.w + 6 && o.x < r.x + r.w + 6 && r.y < o.y + o.h + 6 && o.y < r.y + r.h + 6);
place[center] = { x: 0, y: 0, w: nodes[center].w, h: nodes[center].h }; rects.push(place[center]);
const order = [center]; const seen = new Set([center]);
for (let h = 0; h < order.length; h++) {
  const a = order[h], ra = place[a];
  for (const b of adj[a]) {
    if (seen.has(b)) continue; seen.add(b); order.push(b);
    const nb = nodes[b]; let done = null;
    const sides = []; const pool = { ...SIDEW }; while (Object.keys(pool).length) { const s = wpick(pool); sides.push(s); delete pool[s]; }
    for (let gap = 10; gap < 400 && !done; gap += 14) for (const s of sides) {
      const off = (R() - 0.5) * 0.8;
      let x, y;
      if (s === 'left') { x = ra.x - gap - nb.w; y = ra.y + ra.h / 2 - nb.h / 2 + off * ra.h; }
      else if (s === 'right') { x = ra.x + ra.w + gap; y = ra.y + ra.h / 2 - nb.h / 2 + off * ra.h; }
      else if (s === 'top') { y = ra.y - gap - nb.h; x = ra.x + ra.w / 2 - nb.w / 2 + off * ra.w; } // map y grows downward
      else { y = ra.y + ra.h + gap; x = ra.x + ra.w / 2 - nb.w / 2 + off * ra.w; }
      const r = { x: Math.round(x), y: Math.round(y), w: nb.w, h: nb.h }; if (!overlap(r)) { done = r; break; }
    }
    place[b] = done || { x: ra.x, y: ra.y + 2000 + b * 60, w: nb.w, h: nb.h }; rects.push(place[b]);
  }
}
const sideOf = (a, b) => { const ra = place[a], rb = place[b]; const dx = (rb.x + rb.w / 2) - (ra.x + ra.w / 2), dy = (rb.y + rb.h / 2) - (ra.y + ra.h / 2); return Math.abs(dx) / ra.w >= Math.abs(dy) / ra.h ? (dx < 0 ? 'left' : 'right') : (dy < 0 ? 'top' : 'bottom'); };

// ---------- 8. water, danger, dens, spawns, lineages ----------
const PRED = new Set(['stalker', 'eliteStalker', 'apexStalker', 'aerialHunter', 'ambushHunter', 'apexSwimmer', 'armoredCrawler']);
const SWARM = new Set(['swarmSwimmer', 'swarmCrawler']);
const hopKey = h => h >= 6 ? 'hop6plus' : 'hop' + Math.max(1, h);
const hopF = n => M.spawning.byHopsFromShelter[hopKey(n.hopsToShelter)].spawnsPerRoom; const meanHop = nodes.filter(n => n.kind === "room").reduce((s, n, _, a) => s + hopF(n) / a.length, 0);
const denRoomShare = P.roomsWithDenPct / 100, densIfAny = P.densPerRoom / Math.max(0.05, denRoomShare);
const roleShare = P.spawnRoleShare; const predRoles = {}, preyRoles = {}; for (const [k, v] of Object.entries(roleShare)) (PRED.has(k) ? predRoles : preyRoles)[k] = v;
for (const n of nodes) {
  n.exits = adj[n.i].map(b => ({ to: nodes[b].id, side: sideOf(n.i, b) }));
  if (n.kind === 'gate') { const ra = place[n.i], rb = place[adj[n.i][0]]; n.exits[0].side = (rb.x + rb.w / 2) < (ra.x + ra.w / 2) ? 'left' : 'right'; } // gate rooms are horizontal corridors
  if (n.kind === 'gate') n.exits.push({ to: 'OUTSIDE', side: { left: 'right', right: 'left', top: 'bottom', bottom: 'top' }[n.exits[0].side] }); // world.js binds this to the neighbour region's gate
  n.map = place[n.i];
  if (n.kind !== 'room') { n.water = -1; n.danger = n.kind === 'shelter' ? 'None' : 'Rain'; n.dens = []; continue; }
  n.water = R() * 100 < P.waterRoomsPct ? Math.max(0.05, Math.min(0.9, (P.waterDepthOfHeight || 0.3) * (0.6 + 0.8 * R()))) : -1;
  n.danger = wpick(P.dangerShare);
  const hk = hopKey(n.hopsToShelter), hs = M.spawning.byHopsFromShelter[hk];
  let dens = 0; if (R() < Math.min(0.98, denRoomShare * hs.spawnsPerRoom / meanHop)) { dens = 1; while (dens < 3 + 2 * n.screens[0] * n.screens[1] && R() < 1 - 1 / Math.max(1, densIfAny)) dens++; }
  n.dens = [];
  for (let d = 0; d < dens; d++) {
    const role = (Object.keys(predRoles).length && R() < hs.predatorShare) ? wpick(predRoles) : (Object.keys(preyRoles).length ? wpick(preyRoles) : wpick(roleShare));
    const count = SWARM.has(role) ? 2 + Math.floor(R() * R() * 9) : (role === 'passiveFauna' && R() < 0.3 ? 2 + Math.floor(R() * 3) : 1);
    n.dens.push({ den: d, role, count });
  }
}
// lineage dens: convert some predator dens into escalation chains
const LADDER = { stalker: ['passiveFauna', 'stalker', 'eliteStalker', 'apexStalker'], armoredCrawler: ['passiveFauna', 'armoredCrawler', 'eliteStalker'], aerialHunter: ['stalker', 'aerialHunter', 'eliteStalker'], eliteStalker: ['stalker', 'eliteStalker', 'apexStalker'] };
const nLin = Math.round(P.lineages * sc); let linMade = 0;
const denPool = nodes.filter(n => n.kind === 'room').flatMap(n => n.dens.map(d => [n, d])).filter(([, d]) => LADDER[d.role]);
while (linMade < nLin && denPool.length) {
  const [n, d] = denPool.splice(Math.floor(R() * denPool.length), 1)[0]; const lad = LADDER[d.role];
  const start = Math.max(0, lad.indexOf(d.role) - 1); const len = Math.min(lad.length - start, 2 + Math.floor(R() * 3));
  const chain = []; if (R() < M.spawning.lineages.startsEmptyShare) chain.push({ role: 'none', advance: +(0.1 + R() * 0.4).toFixed(2) });
  for (let k = 0; k < len; k++) chain.push({ role: lad[start + k], advance: k === len - 1 ? 0 : +(0.1 + R() * 0.4).toFixed(2) });
  d.lineage = chain; delete d.count; d.role = 'lineage'; linMade++;
}
// tags
const roomsOnly = nodes.filter(n => n.kind === 'room');
for (let k = 0; k < Math.round(P.swarmRooms * sc); k++) pick(roomsOnly).swarm = true;
for (let k = 0; k < Math.round(P.outposts * sc); k++) { const c = roomsOnly.filter(n => n.hopsToShelter >= 2); if (c.length) pick(c).outpost = true; }

// ---------- 9. report vs measured ----------
const nonShelter = nodes.filter(n => n.kind !== 'shelter').map(n => n.hopsToShelter);
const E = adj.reduce((s, a) => s + a.length, 0) / 2;
const degHist = {}; nodes.filter(n => n.kind === 'room').forEach(n => degHist[adj[n.i].length] = (degHist[adj[n.i].length] || 0) + 1);
const got = { rooms: nodes.length, edges: E, loops: E - nodes.length + 1, shelters: nS, gates: nG, hopsToShelter: { mean: +(nonShelter.reduce((s, v) => s + v, 0) / nonShelter.length).toFixed(2), p90: q(nonShelter, .9), max: Math.max(...nonShelter) }, diameter: diameter(adj), roomDegreeHist: degHist, dens: nodes.reduce((s, n) => s + n.dens.length, 0), lineages: linMade, screens: nodes.reduce((s, n) => s + n.screens[0] * n.screens[1], 0) };
const want = { rooms: Math.round(P.rooms * sc), loops: nL, shelters: nS, gates: nG, hopsToShelter: P.hopsToShelter, diameter: Math.round(P.diameter * Math.pow(sc, 0.8)), dens: Math.round(P.densPerRoom * N), screens: Math.round(P.screensTotal * sc) };
const out = { profile: profName, seed, prefix, rooms: Object.fromEntries(nodes.map(n => [n.id, { kind: n.kind, screens: n.screens, w: n.w, h: n.h, exits: n.exits, hopsToShelter: n.hopsToShelter, water: n.water, danger: n.danger, dens: n.dens, swarm: !!n.swarm, outpost: !!n.outpost, map: n.map }])), report: { got, want } };
fs.writeFileSync(A.out || 'region.json', JSON.stringify(out, null, 1));
console.log('profile', profName, 'seed', seed); console.log('got ', JSON.stringify(got)); console.log('want', JSON.stringify(want));

// ---------- 10. map PNG ----------
if (A.png) {
  const s = +(A.scale || 4); const xs = Object.values(place); const x0 = Math.min(...xs.map(r => r.x)) - 20, y0 = Math.min(...xs.map(r => r.y)) - 20, x1 = Math.max(...xs.map(r => r.x + r.w)) + 20, y1 = Math.max(...xs.map(r => r.y + r.h)) + 20;
  const W = Math.ceil((x1 - x0) / s), H = Math.ceil((y1 - y0) / s); const img = Buffer.alloc(W * H * 3, 0); for (let i = 0; i < W * H; i++) { img[i * 3] = 18; img[i * 3 + 1] = 20; img[i * 3 + 2] = 26; }
  const set = (x, y, c) => { if (x < 0 || y < 0 || x >= W || y >= H) return; const k = (y * W + x) * 3; img[k] = c[0]; img[k + 1] = c[1]; img[k + 2] = c[2]; };
  const line = (ax, ay, bx, by, c) => { const n = Math.max(Math.abs(bx - ax), Math.abs(by - ay), 1); for (let t = 0; t <= n; t++) set(Math.round(ax + (bx - ax) * t / n), Math.round(ay + (by - ay) * t / n), c); };
  const ctr = i => [Math.round((place[i].x + place[i].w / 2 - x0) / s), Math.round((place[i].y + place[i].h / 2 - y0) / s)];
  for (let a = 0; a < adj.length; a++) for (const b of adj[a]) if (a < b) { const [ax, ay] = ctr(a), [bx, by] = ctr(b); line(ax, ay, bx, by, [120, 130, 150]); }
  for (const n of nodes) { const r = place[n.i]; const c = n.kind === 'shelter' ? [240, 220, 120] : n.kind === 'gate' ? [220, 80, 70] : n.water >= 0 ? [70, 120, 190] : [150, 150, 160]; const rx = Math.round((r.x - x0) / s), ry = Math.round((r.y - y0) / s), rw = Math.max(2, Math.round(r.w / s)), rh = Math.max(2, Math.round(r.h / s)); for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) set(rx + x, ry + y, (x === 0 || y === 0 || x === rw - 1 || y === rh - 1) ? [230, 230, 235] : c); }
  fs.writeFileSync(A.png, png(W, H, img)); console.log('map', A.png, W + 'x' + H);
}
