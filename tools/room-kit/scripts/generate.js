#!/usr/bin/env node
// Metroidvania world generator: zones -> rooms on a cell grid -> gates -> loops -> ability locks
// -> benches/shops/arenas/pickups -> enemies/hazards -> validation. Defaults are calibrated
// against the measured room graph of a shipped hand-authored game (see ../data/README.md).
// Usage: node generate.js --config ../sample/config.json [--seed 7] [--out world.json] [--quiet]
// zones[].grants: an ability name (granted by the zone's boss, or by `grantVia`), or a list of
// abilities / { ability, via: 'boss'|'shrine'|'pickup'|'npc', name, gates } to grant several, each its own way.
// gates: false marks a combat ability (a spell, a bow): it is found and recorded but never locks a link.
'use strict';
const fs = require('fs'), path = require('path');

// ---------- defaults (measured; see data/encounters.json, data/room_graph.json) ----------
const DEFAULTS = {
  cellTiles: [50, 28],                       // one grid cell = 50x28 tiles (about one screen)
  roomTileQuantiles: { width: [29, 40, 57, 100, 150, 209, 300], height: [16, 22, 30, 51, 98, 150, 160] },
  maxCells: [5, 4],
  dirWeights: { left: 547, right: 503, top: 163, bot: 157 }, // directed exits by side
  doorShare: 0.047,                          // exits that are doors into interiors
  loopsPerRoom: 0.207,                       // cyclomatic number / rooms
  lockLoopShare: 0.35,                       // share of loop links locked behind a later ability
  benchMaxDist: 3,                           // measured: 75% of rooms <=2 links from a bench, 99.8% <=4
  shopShare: 0.046, arenaShare: 0.088, pickupShare: 0.275, npcShare: 0.419, darkShare: 0.434,
  wavesHistogram: { 1: 14, 2: 5, 3: 9, 4: 9, 5: 8, 6: 5, 7: 4, 8: 1 },
  enemyRoomShare: 0.689, enemyQuantiles: [1, 1, 2, 5, 10, 16, 24],     // per non-empty room
  hazardRoomShare: 0.679, hazardQuantiles: [1, 1, 2, 6, 15, 32, 48],
  hazardDamage: { SPIKES: 1, LAVA: 2, STEAM: 2, ZAP: 1, COAL_SPIKES: 1, ACID: 1, PIT: 1 },
  cameraLockPerCell: 2.5,
  // object locks on unlocked loop links (measured: lever gates in 7.8% of rooms, breakable shortcut walls in 9.2%;
  // breakables take 1 hit (31) or 3 hits (56) of 90)
  leverLoopShare: 0.35, breakableLoopShare: 0.35, breakableHits: { 1: 31, 3: 56 },
  attempts: 40,
};

// ---------- utils ----------
const argv = process.argv.slice(2); const arg = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true); };
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
let R = Math.random;
const pick = a => a[Math.floor(R() * a.length)];
const wpick = (items, w) => { const tot = items.reduce((s, x) => s + w(x), 0); let r = R() * tot; for (const x of items) { r -= w(x); if (r <= 0) return x; } return items[items.length - 1]; };
// sample from 7-point quantile table [min,p10,p25,p50,p75,p90,max]
const QP = [0, .1, .25, .5, .75, .9, 1];
const sampleQ = q => { const u = R(); for (let i = 1; i < QP.length; i++) if (u <= QP[i]) { const f = (u - QP[i - 1]) / (QP[i] - QP[i - 1]); return q[i - 1] + f * (q[i] - q[i - 1]); } return q[q.length - 1]; };
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const OPP = { left: 'right', right: 'left', top: 'bot', bot: 'top', door: 'door' };
const DV = { left: [-1, 0], right: [1, 0], top: [0, -1], bot: [0, 1] };

function build(cfg, T) {
  const zones = cfg.zones; const zById = new Map(zones.map(z => [z.id, z]));
  const grid = new Map(); const rooms = []; const links = [];
  const key = (x, y) => x + ',' + y;
  const free = (x, y, w, h) => { for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) if (grid.has(key(x + i, y + j))) return false; return true; };
  // RAT CITY PATCH: a zone may override roomTileQuantiles / maxCells / dirWeights so each district has its own room shapes
  const sizeCells = (zone) => {
    const Q = (zone && zone.roomTileQuantiles) || T.roomTileQuantiles, MC = (zone && zone.maxCells) || T.maxCells;
    const wt = Math.round(sampleQ(Q.width)), ht = Math.round(sampleQ(Q.height));
    return { wt, ht, w: Math.max(1, Math.min(MC[0], Math.round(wt / T.cellTiles[0]))), h: Math.max(1, Math.min(MC[1], Math.round(ht / T.cellTiles[1]))) };
  };
  const place = (zone, x, y, s) => {
    const r = { id: `${zone.id}_${String(zone._n++).padStart(2, '0')}`, zone: zone.id, x, y, w: s.w, h: s.h, tiles: [Math.max(s.wt, s.w * T.cellTiles[0] - 10), Math.max(s.ht, s.h * T.cellTiles[1] - 6)], gates: [], role: 'room' };
    for (let i = 0; i < s.w; i++) for (let j = 0; j < s.h; j++) grid.set(key(x + i, y + j), r);
    rooms.push(r); zone._rooms.push(r); return r;
  };
  // shared-edge cells between two rooms on side `dir` of a
  const sharedEdge = (a, dir) => {
    const out = []; const [dx, dy] = DV[dir];
    for (let i = 0; i < a.w; i++) for (let j = 0; j < a.h; j++) {
      const cx = a.x + i, cy = a.y + j; const nx = cx + dx, ny = cy + dy;
      if (nx >= a.x && nx < a.x + a.w && ny >= a.y && ny < a.y + a.h) continue;
      const b = grid.get(key(nx, ny)); if (b) out.push({ cx, cy, b });
    }
    return out;
  };
  const connect = (a, b, dir, cell, kind) => {
    if (a.gates.some(g => g.to === b.id)) return null;
    const ga = { id: dir + (a.gates.filter(g => g.dir === dir).length + 1), dir, to: b.id, cell };
    const od = OPP[dir]; const gb = { id: od + (b.gates.filter(g => g.dir === od).length + 1), dir: od, to: a.id, cell: dir === 'door' ? null : [cell[0] + DV[dir][0], cell[1] + DV[dir][1]] };
    ga.entry = gb.id; gb.entry = ga.id; a.gates.push(ga); b.gates.push(gb);
    const L = { a: a.id, b: b.id, dir, kind, lock: null, ga, gb }; links.push(L); return L;
  };
  // try to grow a new room off `from` toward `dir`
  const grow = (zone, from, dir) => {
    const s = sizeCells(zone); const [dx, dy] = DV[dir];
    for (let t = 0; t < 6; t++) {
      let x, y;
      if (dir === 'right') { x = from.x + from.w; y = from.y + Math.floor(R() * from.h) - Math.floor(R() * s.h); }
      else if (dir === 'left') { x = from.x - s.w; y = from.y + Math.floor(R() * from.h) - Math.floor(R() * s.h); }
      else if (dir === 'bot') { y = from.y + from.h; x = from.x + Math.floor(R() * from.w) - Math.floor(R() * s.w); }
      else { y = from.y - s.h; x = from.x + Math.floor(R() * from.w) - Math.floor(R() * s.w); }
      if (!free(x, y, s.w, s.h)) { if (s.w > 1) s.w--; else if (s.h > 1) s.h--; continue; }
      const r = place(zone, x, y, s);
      const edge = sharedEdge(from, dir).filter(e => e.b === r); if (!edge.length) { continue; }
      connect(from, r, dir, (() => { const e = pick(edge); return [e.cx, e.cy]; })(), 'tree');
      return r;
    }
    return null;
  };
  const dirs = Object.keys(T.dirWeights);
  // ---- zone order: BFS over declared zone links from start ----
  const order = []; const seenZ = new Set([cfg.start]); const qz = [cfg.start];
  while (qz.length) { const z = qz.shift(); order.push(z); for (const n of (zById.get(z).links || [])) if (!seenZ.has(n)) { seenZ.add(n); qz.push(n); } }
  for (const z of zones) { z._n = 1; z._rooms = []; if (!seenZ.has(z.id)) throw new Error(`zone ${z.id} is not reachable through zone links from ${cfg.start}`); }
  const zoneParent = new Map();
  for (const zid of order) {
    const zone = zById.get(zid); let first;
    if (zid === cfg.start) { first = place(zone, 0, 0, { w: 2, h: 1, wt: 90, ht: 24 }); first.role = 'start'; }
    else {
      // anchor in an already-placed linked zone
      const parents = (zone.links || []).concat(zones.filter(z => (z.links || []).includes(zid)).map(z => z.id)).filter(p => zById.get(p)._rooms.length);
      const parent = zById.get(parents[0]); zoneParent.set(zid, parent.id);
      for (let t = 0; t < 200 && !first; t++) { const from = pick(parent._rooms); first = grow(zone, from, wpick(dirs, d => T.dirWeights[d] * (d === (zone.direction || d) ? 6 : 1))); }
      if (!first) throw new Error('could not attach zone ' + zid);
      links[links.length - 1].kind = 'zone'; first.role = 'entry';
    }
    zone._entry = first;
    let guard = 0;
    while (zone._rooms.length < zone.rooms && guard++ < zone.rooms * 60) {
      // prefer rooms with few gates -> chains with branches (measured degree mode is 2)
      const from = wpick(zone._rooms, r => 1 / (1 + r.gates.length * r.gates.length));
      grow(zone, from, wpick(dirs, d => (zone.dirWeights || T.dirWeights)[d] * (zone.direction && d === zone.direction ? 2 : 1)));
    }
  }
  // ---- loops: connect adjacent, unconnected rooms (same zone, or linked zones) ----
  const zoneLinked = (a, b) => a === b || (zById.get(a).links || []).includes(b) || (zById.get(b).links || []).includes(a);
  const cand = [];
  for (const a of rooms) for (const d of dirs) for (const e of sharedEdge(a, d)) if (e.b.id > a.id && zoneLinked(a.zone, e.b.zone)) cand.push({ a, b: e.b, d, cell: [e.cx, e.cy] });
  shuffle(cand); const want = Math.round(rooms.length * T.loopsPerRoom); let added = 0;
  for (const c of cand) { if (added >= want) break; if (c.a.gates.length >= 6 || c.b.gates.length >= 6) continue; if (connect(c.a, c.b, c.d, c.cell, c.a.zone === c.b.zone ? 'loop' : 'zone-loop')) added++; }
  // ---- doors: interiors hanging off rooms (off-grid) ----
  const nDoors = Math.round(rooms.length * T.doorShare / 2);
  for (let i = 0; i < nDoors; i++) { const host = pick(rooms.filter(r => r.role === 'room')); const zone = zById.get(host.zone); const r = { id: `${zone.id}_${String(zone._n++).padStart(2, '0')}`, zone: zone.id, x: null, y: null, w: 1, h: 1, tiles: [40, 22], gates: [], role: 'interior' }; rooms.push(r); zone._rooms.push(r); connect(host, r, 'door', null, 'door'); }
  return { rooms, links, order, zoneParent };
}

function annotate(cfg, T, W) {
  const zById = new Map(cfg.zones.map(z => [z.id, z])); const rById = new Map(W.rooms.map(r => [r.id, r]));
  const adj = r => r.gates.map(g => rById.get(g.to));
  const bfs = (srcs, ok = () => true) => { const d = new Map(srcs.map(s => [s.id, 0])); const q = [...srcs]; while (q.length) { const x = q.shift(); for (const g of x.gates) { const y = rById.get(g.to); if (!d.has(y.id) && ok(x, g, y)) { d.set(y.id, d.get(x.id) + 1); q.push(y); } } } return d; };
  // boss room: farthest same-zone room from the zone entry, prefer big
  for (const z of cfg.zones) {
    const d = bfs([z._entry], (x, g, y) => y.zone === z.id);
    const c = z._rooms.filter(r => r.role === 'room' && r.x !== null).sort((a, b) => (d.get(b.id) + (b.w * b.h > 1 ? 1 : 0)) - (d.get(a.id) + (a.w * a.h > 1 ? 1 : 0)));
    if (z.boss && c.length) { c[0].role = 'boss'; c[0].boss = z.boss; z._boss = c[0]; }
  }
  // ability grants (measured: of 15 reference grants, 8 come from shrine rooms, 3 from pickups or set pieces,
  // 2 from NPCs and 1 from a boss; most zones grant nothing). A grant room is a far, preferably dead-end room.
  const VIA = ['boss', 'shrine', 'pickup', 'npc'];
  for (const z of cfg.zones) {
    const list = z.grants == null ? [] : Array.isArray(z.grants) ? z.grants : [z.grants];
    z._grants = list.map(g => { const o = typeof g === 'string' ? { ability: g, via: z.grantVia || 'boss', gates: true } : { via: z.grantVia || 'boss', gates: true, ...g }; o.gates = o.gates !== false; if (!o.ability) throw new Error('zone ' + z.id + ': grant without ability'); if (!VIA.includes(o.via)) throw new Error('zone ' + z.id + ': grant via must be one of ' + VIA.join(', ')); if (o.via === 'boss' && !z._boss) o.via = 'shrine'; return o; });
    if (z._grants.filter(g => g.via === 'boss').length > 1) throw new Error('zone ' + z.id + ': only one grant can come from the boss');
    const d = bfs([z._entry], (x, g, y) => y.zone === z.id);
    for (const g of z._grants) {
      if (g.via === 'boss') { g.room = z._boss; continue; }
      const c = z._rooms.filter(r => r.role === 'room' && r.x !== null && !r.grant).map(r => ({ r, s: (d.get(r.id) ?? 0) + (r.gates.length === 1 ? 2 : 0) + R() })).sort((a, b) => b.s - a.s);
      if (!c.length) throw new Error('zone ' + z.id + ': no free room for the ' + g.ability + ' grant');
      const r = c[0].r; r.grant = { ability: g.ability, via: g.via, name: g.name || null, gates: g.gates }; g.room = r;
      if (g.via === 'shrine') r.role = 'shrine'; else if (g.via === 'pickup') r.pickup = true; else r.grantNpc = true;
    }
  }
  // ability locks: links entering a zone carry that zone's `requires`; some loops locked behind later abilities
  const grantTier = new Map(); for (const z of cfg.zones) for (const g of z._grants) if (g.gates) grantTier.set(g.ability, z.tier || 0);
  const combatOnly = new Set(cfg.zones.flatMap(z => z._grants.filter(g => !g.gates).map(g => g.ability)));
  for (const z of cfg.zones) for (const a of z.requires || []) if (combatOnly.has(a)) throw new Error('zone ' + z.id + ' requires ' + a + ', which is granted with gates: false');
  for (const L of W.links) {
    const za = zById.get(rById.get(L.a).zone), zb = zById.get(rById.get(L.b).zone);
    if (L.kind === 'zone' || L.kind === 'zone-loop') { const req = [...new Set([...(za.requires || []), ...(zb.requires || [])])]; const deeper = (za.tier || 0) >= (zb.tier || 0) ? za : zb; L.lock = (deeper.requires || []).length ? deeper.requires.slice() : null; if (L.kind === 'zone-loop' && !L.lock && req.length) L.lock = req; }
    else if (L.kind === 'loop' && R() < T.lockLoopShare) {
      const later = [...grantTier].filter(([ab, t]) => t > (za.tier || 0)).map(([ab]) => ab);
      if (later.length) { L.lock = [pick(later)]; L.shortcut = true; }
    }
    L.ga.lock = L.lock; L.gb.lock = L.lock;
  }
  // multi-token gate (measured: one late gate needs 5 shrine flags, one per region): every link entering
  // cfg.tokenGate.zone also needs one token from a shrine room in each zone of cfg.tokenGate.from
  const shrines = [];
  if (cfg.tokenGate) {
    const tg = cfg.tokenGate; const need = [];
    for (const zid of tg.from) { const z = zById.get(zid); if (!z) throw new Error('tokenGate.from: unknown zone ' + zid); const c = z._rooms.filter(r => r.role === 'room' && r.x !== null && r.gates.length <= 2 && !r.grant); const r = c.length ? pick(c) : pick(z._rooms.filter(r => r.role === 'room' && !r.grant)); /* RAT CITY PATCH: a Seed shrine never shares a room with an ability grant */ const tok = 'token:' + zid; r.token = tok; r.role = 'shrine'; shrines.push(r); need.push(tok); }
    for (const L of W.links) { const za = rById.get(L.a).zone, zb = rById.get(L.b).zone; if ((za === tg.zone) !== (zb === tg.zone)) { L.lock = [...(L.lock || []), ...need]; L.ga.lock = L.lock; L.gb.lock = L.lock; L.tokenGate = true; } }
  }
  for (const L of shuffle(W.links.filter(L => L.kind === 'loop' && !L.lock))) { const u = R(); if (u < T.leverLoopShare) L.object = { kind: 'lever' }; else if (u < T.leverLoopShare + T.breakableLoopShare) L.object = { kind: 'breakable', hits: Number(wpick(Object.keys(T.breakableHits), k => T.breakableHits[k])) }; if (L.object) { L.shortcut = true; L.ga.object = L.object; L.gb.object = L.object; } }
  // progression simulation
  const start = W.rooms.find(r => r.role === 'start'); const have = new Set(cfg.startAbilities || []); const steps = [];
  let reach;
  for (let it = 0; it < 50; it++) {
    reach = bfs([start], (x, g) => !g.lock || g.lock.every(a => have.has(a)));
    let gained = false;
    for (const r of shrines) if (!have.has(r.token) && reach.has(r.id)) { have.add(r.token); steps.push({ step: steps.length + 1, collect: r.token, in: r.id, gain: r.token, reachableRooms: reach.size }); gained = true; }
    for (const z of cfg.zones) for (const g of z._grants) if (!have.has(g.ability) && reach.has(g.room.id)) { have.add(g.ability); steps.push(g.via === 'boss' ? { step: steps.length + 1, defeat: z.boss.name, in: g.room.id, gain: g.ability, via: 'boss', gates: g.gates, reachableRooms: reach.size } : { step: steps.length + 1, via: g.via, from: g.name || null, in: g.room.id, gain: g.ability, gates: g.gates, reachableRooms: reach.size }); gained = true; }
    if (!gained) break;
  }
  const unreachable = W.rooms.filter(r => !reach.has(r.id)).map(r => r.id);
  const dS = bfs([start]); for (const L of W.links) if (L.object && L.object.kind === 'lever') { const far = (dS.get(L.a) || 0) >= (dS.get(L.b) || 0) ? L.a : L.b; L.object = { kind: 'lever', opensFrom: far }; L.ga.object = L.object; L.gb.object = L.object; }
  // benches: greedy cover so every reachable room is <= benchMaxDist links from a bench
  const benches = new Set([start.id]);
  for (const z of cfg.zones) if (z._boss) { const pre = adj(z._boss).find(r => r.zone === z.id && r.role === 'room'); if (pre) benches.add(pre.id); }
  for (let g = 0; g < W.rooms.length; g++) {
    const d = bfs([...benches].map(id => rById.get(id)));
    const unc = W.rooms.filter(r => !(d.get(r.id) <= T.benchMaxDist)); if (!unc.length) break;
    let best = null, bc = -1;
    for (const c of W.rooms) { if (c.role !== 'room' && c.role !== 'entry') continue; const dd = bfs([c]); const cov = unc.filter(u => dd.get(u.id) <= T.benchMaxDist).length; if (cov > bc) { bc = cov; best = c; } }
    if (!best || bc <= 0) break; benches.add(best.id);
  }
  for (const id of benches) rById.get(id).bench = true;
  // roles
  const deg = r => r.gates.length;
  for (const z of cfg.zones) {
    const pool = () => z._rooms.filter(r => r.role === 'room' && !r.bench && !r.grant);
    const nShop = z.rooms >= 10 ? Math.max(1, Math.round(z.rooms * T.shopShare)) : 0;
    for (let i = 0; i < nShop; i++) { const c = pool().filter(r => deg(r) >= 2); if (c.length) pick(c).role = 'shop'; }
    const nArena = Math.round(z.rooms * T.arenaShare);
    for (let i = 0; i < nArena; i++) { const c = pool().filter(r => r.w * r.h >= 2); if (!c.length) break; const r = pick(c); r.role = 'arena'; r.waves = Number(wpick(Object.keys(T.wavesHistogram), k => T.wavesHistogram[k])); }
    const dead = shuffle(pool().filter(r => deg(r) === 1)); const nPick = Math.round(z.rooms * T.pickupShare);
    for (let i = 0; i < nPick && i < dead.length; i++) dead[i].pickup = true;
    for (const r of z._rooms) { r.dark = R() < (z.darkShare ?? T.darkShare); r.npc = !!r.grantNpc || R() < T.npcShare * 0.5; r.lever = r.gates.some(g => g.object && g.object.kind === 'lever' && g.object.opensFrom === r.id); r.breakable = r.gates.some(g => g.object && g.object.kind === 'breakable'); }
  }
  // population
  for (const r of W.rooms) {
    const z = zById.get(r.zone); r.env = z.env; r.enemies = []; r.hazards = [];
    const roster = z.roster || []; const dens = z.density ?? 1;
    const spawn = n => { for (let i = 0; i < n; i++) { const e = wpick(roster, x => x.weight || 1); r.enemies.push({ name: e.name, hp: e.hp, shellShards: e.shellShards || 0, rosaries: e.rosaries || [0, 0, 0], contact: e.contact ?? 1 }); } };
    if (roster.length && r.role === 'arena') { r.waveList = []; for (let w = 0; w < r.waves; w++) { const n = 1 + Math.floor(R() * 3) + Math.floor(w / 3); const before = r.enemies.length; spawn(n); r.waveList.push(r.enemies.slice(before).map(e => e.name)); } }
    else if (roster.length && !['start', 'shop', 'boss', 'interior'].includes(r.role) && !r.bench && R() < T.enemyRoomShare) spawn(Math.max(1, Math.round(sampleQ(T.enemyQuantiles) * dens * Math.min(1, (r.w * r.h) / 3))));
    if (r.role !== 'start' && r.role !== 'shop' && !r.bench && R() < T.hazardRoomShare) {
      const types = Object.entries(z.hazards || { SPIKES: 1 });
      const n = Math.max(1, Math.round(sampleQ(T.hazardQuantiles) * Math.min(1, (r.w * r.h) / 4)));
      for (let i = 0; i < n; i++) { const t = wpick(types, x => x[1])[0]; r.hazards.push({ type: t, damage: T.hazardDamage[t] ?? 1 }); }
    }
    r.hazardRespawns = r.hazards.length ? Math.max(1, Math.ceil(r.hazards.length / 2)) : 1;
    r.cameraLocks = r.x === null ? 0 : Math.round(r.w * r.h * T.cameraLockPerCell * (0.5 + R()));
  }
  return { start, steps, unreachable, abilities: [...have], benches: [...benches] };
}

function stats(W, T) {
  const roomsN = W.rooms.length; const degH = {}; for (const r of W.rooms) degH[r.gates.length] = (degH[r.gates.length] || 0) + 1;
  const comps = 1; const cyclo = W.links.length - roomsN + comps;
  const rById = new Map(W.rooms.map(r => [r.id, r])); const bench = W.rooms.filter(r => r.bench);
  const d = new Map(bench.map(b => [b.id, 0])); const q = [...bench]; while (q.length) { const x = q.shift(); for (const g of x.gates) if (!d.has(g.to)) { d.set(g.to, d.get(x.id) + 1); q.push(rById.get(g.to)); } }
  const bd = {}; for (const r of W.rooms) { const v = d.get(r.id) ?? 'none'; bd[v] = (bd[v] || 0) + 1; }
  const dirs = {}; for (const r of W.rooms) for (const g of r.gates) dirs[g.dir] = (dirs[g.dir] || 0) + 1;
  return { rooms: roomsN, links: W.links.length, loopsPerRoom: +(cyclo / roomsN).toFixed(3), target_loopsPerRoom: T.loopsPerRoom, deadEndShare: +((degH[1] || 0) / roomsN).toFixed(3), target_deadEndShare: 0.289, degreeHistogram: degH, exitDirections: dirs, benchDistance: bd, lockedLinks: W.links.filter(l => l.lock).length, shortcuts: W.links.filter(l => l.shortcut).length, leverGates: W.links.filter(l => l.object && l.object.kind === 'lever').length, breakableWalls: W.links.filter(l => l.object && l.object.kind === 'breakable').length, tokenGateLinks: W.links.filter(l => l.tokenGate).length };
}

function ascii(W, cfg) {
  const placed = W.rooms.filter(r => r.x !== null); if (!placed.length) return '';
  const minX = Math.min(...placed.map(r => r.x)), minY = Math.min(...placed.map(r => r.y)), maxX = Math.max(...placed.map(r => r.x + r.w)), maxY = Math.max(...placed.map(r => r.y + r.h));
  const CW = 4, CH = 2; const Wc = (maxX - minX) * CW + 1, Hc = (maxY - minY) * CH + 1;
  const cv = Array.from({ length: Hc }, () => Array(Wc).fill(' '));
  const zc = new Map(cfg.zones.map(z => [z.id, z.glyph || z.id[0].toLowerCase()]));
  const at = new Map(); for (const r of placed) for (let i = 0; i < r.w; i++) for (let j = 0; j < r.h; j++) at.set((r.x + i) + ',' + (r.y + j), r);
  const gateAt = (r, cx, cy, dir) => r.gates.find(g => g.dir === dir && g.cell && g.cell[0] === cx && g.cell[1] === cy);
  for (const r of placed) for (let i = 0; i < r.w; i++) for (let j = 0; j < r.h; j++) {
    const cx = r.x + i, cy = r.y + j, X = (cx - minX) * CW, Y = (cy - minY) * CH; const ch = zc.get(r.zone);
    for (let k = 1; k < CW; k++) cv[Y + 1][X + k] = ch;
    const L = at.get((cx - 1) + ',' + cy), U = at.get(cx + ',' + (cy - 1));
    // left wall
    if (L === r) cv[Y + 1][X] = ch; else { const g = gateAt(r, cx, cy, 'left'); cv[Y + 1][X] = g ? (g.lock ? '!' : ' ') : '|'; }
    // right edge of grid / neighbor without room
    const Rn = at.get((cx + 1) + ',' + cy); if (!Rn) cv[Y + 1][X + CW] = '|';
    else if (Rn !== r) { const g = gateAt(r, cx, cy, 'right'); cv[Y + 1][X + CW] = g ? (g.lock ? '!' : ' ') : '|'; }
    // top wall
    for (let k = 1; k < CW; k++) cv[Y][X + k] = U === r ? ch : '-';
    if (U !== r) { const g = gateAt(r, cx, cy, 'top'); if (g) cv[Y][X + 2] = g.lock ? '!' : ' '; }
    const D = at.get(cx + ',' + (cy + 1)); if (D !== r) { for (let k = 1; k < CW; k++) if (cv[Y + CH][X + k] === ' ') cv[Y + CH][X + k] = '-'; const g = gateAt(r, cx, cy, 'bot'); if (g) cv[Y + CH][X + 2] = g.lock ? '!' : ' '; }
    for (const [dx, dy] of [[0, 0], [CW, 0], [0, CH], [CW, CH]]) if (cv[Y + dy][X + dx] === ' ') cv[Y + dy][X + dx] = '+';
  }
  for (const r of placed) { const X = (r.x - minX) * CW + 2, Y = (r.y - minY) * CH + 1; const m = r.role === 'start' ? '@' : r.role === 'boss' ? 'X' : r.bench ? 'B' : r.role === 'shop' ? 'S' : r.role === 'arena' ? 'A' : r.grant && r.role !== 'boss' ? 'G' : r.role === 'shrine' ? 'T' : r.pickup ? '$' : r.gates.some(g => g.dir === 'door') ? 'D' : null; if (m) cv[Y][X] = m; }
  return cv.map(l => l.join('').replace(/\s+$/, '')).join('\n');
}

function main() {
  const cfgPath = arg('config'); if (!cfgPath) { console.error('usage: node generate.js --config <config.json> [--seed N] [--out world.json] [--quiet]'); process.exit(1); }
  const cfg = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
  const T = { ...DEFAULTS, ...(cfg.tuning || {}) };
  const seed0 = Number(arg('seed', cfg.seed ?? 1));
  let out = null, used = null, fails = [];
  for (let a = 0; a < T.attempts; a++) {
    const seed = seed0 + a * 7919; R = rng(seed);
    const C = JSON.parse(JSON.stringify(cfg));
    try {
      const W = build(C, T); const P = annotate(C, T, W);
      if (P.unreachable.length) { fails.push(`seed ${seed}: ${P.unreachable.length} unreachable`); continue; }
      const missing = C.zones.filter(z => z.rooms && z._rooms.length < z.rooms * 0.8).map(z => `${z.id} ${z._rooms.length}/${z.rooms}`);
      if (missing.length) { fails.push(`seed ${seed}: zones short of rooms ${missing.join(', ')}`); continue; }
      used = seed;
      out = {
        name: C.name, seed, cellTiles: T.cellTiles,
        progression: P.steps, finalAbilities: P.abilities,
        stats: stats(W, T),
        zones: C.zones.map(z => ({ id: z.id, name: z.name, tier: z.tier, env: z.env, rooms: z._rooms.length, entry: z._entry.id, boss: z._boss ? { room: z._boss.id, ...z.boss } : null, grants: z._grants.map(g => ({ ability: g.ability, via: g.via, room: g.room.id, name: g.name || null, gates: g.gates })), requires: z.requires || [] })),
        rooms: W.rooms.map(r => ({ id: r.id, zone: r.zone, role: r.role, rect: r.x === null ? null : { x: r.x, y: r.y, w: r.w, h: r.h }, tiles: r.tiles, env: r.env, dark: r.dark, bench: !!r.bench, pickup: !!r.pickup, npc: r.npc, lever: r.lever, breakable: !!r.breakable, token: r.token || null, grant: r.grant || null,
          gates: r.gates.map(g => ({ id: g.id, dir: g.dir, to: g.to, entry: g.entry, cell: g.cell && r.x !== null ? [g.cell[0] - r.x, r.h - 1 - (g.cell[1] - r.y)] : null, lock: g.lock || null, object: g.object || null })), enemies: r.enemies, waves: r.waveList || null, boss: r.boss || null, hazards: r.hazards, hazardRespawns: r.hazardRespawns, cameraLocks: r.cameraLocks })),
        links: W.links.map(l => ({ a: l.a, b: l.b, dir: l.dir, kind: l.kind, lock: l.lock, object: l.object || null, shortcut: !!l.shortcut, tokenGate: !!l.tokenGate })),
        ascii: ascii(W, C),
      };
      break;
    } catch (e) { fails.push(`seed ${seed}: ${e.message}`); }
  }
  if (!out) { console.error('no valid world after', T.attempts, 'attempts\n' + fails.slice(-8).join('\n')); process.exit(2); }
  const o = arg('out'); if (o && o !== true) fs.writeFileSync(o, JSON.stringify(out, null, 1));
  if (!arg('quiet')) {
    console.log(`${out.name}: seed ${used} (${fails.length} rejected attempts)`);
    console.log(out.ascii); console.log('\nlegend: @ start  X boss  B bench  S shop  A arena  $ pickup  D door  T token shrine  G ability grant  ! locked passage  letters = zone');
    console.log('\nprogression:'); for (const s of out.progression) console.log(s.collect ? `  ${s.step}. collect ${s.collect} at shrine ${s.in} (${s.reachableRooms} rooms reachable before)` : s.defeat ? `  ${s.step}. defeat ${s.defeat} in ${s.in} -> gain ${s.gain}${s.gates === false ? ' [combat, opens no gates]' : ''} (${s.reachableRooms} rooms reachable before)` : `  ${s.step}. ${s.via}${s.from ? ' ' + s.from : ''} in ${s.in} -> gain ${s.gain}${s.gates === false ? ' [combat, opens no gates]' : ''} (${s.reachableRooms} rooms reachable before)`);
    console.log('\nstats:', JSON.stringify(out.stats));
  }
}
if (require.main === module) main();
module.exports = { DEFAULTS };
