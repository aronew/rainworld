#!/usr/bin/env node
// Room terrain generator. Builds each room of a generated world.json the way the reference game builds a
// room (reference/room-construction.md), with numbers from data/construction.json, data/terrain.json and
// data/movement.json:
//  1. Frame: a block of rock the size of the room, cut into one-screen "beats".
//  2. Gates first: 4-tile mouths sitting on flat aprons. An ability lock is cut into the apron as geometry.
//  3. Route: a tree of beats that links the gates. Each beat is carved as a cave whose floor walks in
//     measured ground runs with steps inside the jump the player has here. Beat rows are joined by shafts
//     with wall ledges spaced by the measured platform step. Extra beats branch off as reward pockets.
//  4. Surfaces are flagged, not shaped: no-slide on most short walls, tall walls left climbable, roofs on
//     ceilings, no-clamber on lock ledges. A lock wall is climbable only when wall-jump is the key.
//  5. Hazards each get one respawn trigger and marker; rewards go off the route; benches and NPCs on it.
//  6. One camera-lock box per beat, clamped so the view stays in the room; pinned in arenas.
// Every lock is proven by a movement search that respects no-slide walls: the locked gate must be
// reachable with the ability and unreachable without it. Original output only: no reference room is copied.
// Usage: node terrain.js --world world.json [--config config.json] [--out world_terrain.json]
//                        [--room <id>] [--ascii] [--seed N] [--quiet] [--report] [--debug ability,...]
'use strict';
const fs = require('fs'), path = require('path');
const DATA = path.join(__dirname, '..', 'data');
const { ratLayer, poolRows } = require('./ratlayer.js'); // RAT CITY PATCH
const argv = process.argv.slice(2); const arg = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : (argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : true); };
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
let R = Math.random;
const ri = (a, b) => a + Math.floor(R() * (b - a + 1));
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const hashStr = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
// sample an integer from a measured histogram {"2":{pct},"3-4":{pct},"40+":{pct}} clipped to [lo,hi]
function sampleHist(h, lo, hi) {
  const ents = Object.entries(h).map(([k, v]) => { const m = /^(\d+)(?:-(\d+)|\+)?$/.exec(k); const a = +m[1], b = m[2] ? +m[2] : (k.endsWith('+') ? a + 10 : a); return [Math.max(a, lo), Math.min(b, hi), v.pct * Math.max(0, Math.min(b, hi) - Math.max(a, lo) + 1) / (b - a + 1)]; }).filter(e => e[0] <= e[1] && e[2] > 0);
  if (!ents.length) return lo; let t = ents.reduce((s, e) => s + e[2], 0) * R(); for (const e of ents) { t -= e[2]; if (t <= 0) return ri(e[0], e[1]); } return ri(ents[0][0], ents[0][1]);
}
// sample from measured quantiles {p10,p25,med,p75,p90} (piecewise-linear inverse CDF), clipped to [lo,hi]
function sampleQ(q, lo, hi) {
  const P = [[0, q.p10], [0.1, q.p10], [0.25, q.p25], [0.5, q.med], [0.75, q.p75], [0.9, q.p90], [1, q.p90 + (q.p90 - q.p75)]]; const u = R();
  for (let i = 1; i < P.length; i++) if (u <= P[i][0]) { const [u0, v0] = P[i - 1], [u1, v1] = P[i]; return clamp(v0 + (v1 - v0) * (u - u0) / ((u1 - u0) || 1), lo, hi); }
  return hi;
}

// ---------- measured inputs ----------
const MOVE = JSON.parse(fs.readFileSync(path.join(DATA, 'movement.json'), 'utf8'));
const GEO = JSON.parse(fs.readFileSync(path.join(DATA, 'terrain.json'), 'utf8'));
const CON = JSON.parse(fs.readFileSync(path.join(DATA, 'construction.json'), 'utf8'));
const BIOMES = JSON.parse(fs.readFileSync(path.join(DATA, 'biome_presets.json'), 'utf8')).presets;
const ENV_TO_BIOME = { Dust: 'cavern', Bone: 'cavern', Grass: 'fields', Sand: 'fields', FlowerField: 'fields', ShallowWater: 'marsh', Moss: 'marsh', RunningWater: 'marsh', Metal: 'foundry', WetMetal: 'foundry', ThinMetal: 'foundry', Wood: 'thicket', WetWood: 'thicket', Bell: 'citadel', Silk: 'dream', PeakPuff: 'summit', NoEffect: 'cavern' };
const RULE = MOVE.envelope.designRules; // singleJumpRiseMax 5, doubleJumpRiseMax 10, plainGapMax 7, dashGapMax 10
const VIEW = CON.view.assumed;           // one screen in tiles (about 30.6 x 17.2)
const BEAT_W = 32, BEAT_H_MIN = 16;       // a beat is about one screen of play space

// Movement envelope in tiles for an ability set. Base numbers are the decoded hero's jump (5.86 -> 5 usable)
// and run-jump distance (7.5 -> 7 usable); each ability widens one axis.
function envelope(ab) {
  const e = { ab, jump: RULE.singleJumpRiseMax, gap: RULE.plainGapMax, wall: ab.has('walljump'), grapple: ab.has('grapple'), glide: ab.has('glide'), superjump: ab.has('superjump') };
  if (ab.has('doublejump')) { e.jump = RULE.doubleJumpRiseMax; e.gap += 3; }
  if (ab.has('dash')) e.gap += RULE.dashGapMax - RULE.plainGapMax;
  return e;
}
// Which obstacle proves an ability. Returns null when the ability has no geometric signature in this
// context (the gate then gets an object seal that opens on the ability). With noSlide (the default) a lock
// wall can be flagged no-slide, so wall-jump in the current set no longer rules out a rise or climb lock.
function obstacleFor(a, have, side, opt = {}) {
  const ns = opt.noSlide !== false;
  const w = envelope(new Set([...have, a])), wo = envelope(new Set([...have].filter(x => x !== a)));
  if (side === 'top') {
    if (a === 'doublejump' && !wo.superjump && (ns || !wo.wall)) return { kind: 'rise', lo: wo.jump + 1, hi: w.jump };
    if (a === 'walljump' && !wo.superjump) return { kind: 'climb', lo: Math.max(12, wo.jump + 2), hi: 22 };
    if (a === 'superjump' && (ns || !wo.wall)) return { kind: 'climb', lo: Math.max(14, wo.jump + 2), hi: 24 };
    if (a === 'grapple' && !wo.superjump && (ns || !wo.wall)) return { kind: 'anchorRise', lo: wo.jump + 2, hi: wo.jump + 7 };
    return null;
  }
  if (side === 'bot' || side === 'door') return null;
  if (a === 'dash' && w.gap > wo.gap && !wo.grapple && !wo.glide) return { kind: 'gap', lo: wo.gap + 1, hi: w.gap };
  if (a === 'doublejump' && !wo.superjump && (ns || !wo.wall)) return { kind: 'rise', lo: wo.jump + 1, hi: w.jump };
  if (a === 'walljump' && !wo.superjump) return { kind: 'rise', lo: Math.max(12, wo.jump + 2), hi: 18 };
  if (a === 'superjump' && (ns || !wo.wall)) return { kind: 'rise', lo: Math.max(14, wo.jump + 2), hi: 22 };
  if (a === 'grapple' && !wo.glide) return { kind: 'gap', lo: Math.max(wo.gap + 2, 12), hi: Math.max(wo.gap + 4, 15), anchor: true };
  if (a === 'glide' && !wo.grapple) return { kind: 'gap', lo: wo.gap + 2, hi: wo.gap + 8, drop: 4 };
  return null;
}

// ---------- grid ----------
// c: cell type. ns: no-slide flag on a solid cell (the player cannot cling to its faces). prot: cells of a
// lock zone, mouth or hole that later steps must not change. y runs up from the bottom row.
const AIR = 0, SOLID = 1, SPIKE = 2, ANCHOR = 3, SEAL = 4, BREAK = 5, LEVERGATE = 6;
function Grid(W, H) { this.W = W; this.H = H; this.c = new Uint8Array(W * H).fill(SOLID); this.ns = new Uint8Array(W * H); this.prot = new Uint8Array(W * H); this.marks = []; }
Grid.prototype.get = function (x, y) { return x < 0 || y < 0 || x >= this.W || y >= this.H ? SOLID : this.c[y * this.W + x]; };
Grid.prototype.set = function (x, y, v, force) { if (x >= 0 && y >= 0 && x < this.W && y < this.H && (force || !this.prot[y * this.W + x])) this.c[y * this.W + x] = v; };
Grid.prototype.fill = function (x0, y0, x1, y1, v, force) { for (let y = Math.max(0, y0); y <= Math.min(this.H - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(this.W - 1, x1); x++) if (force || !this.prot[y * this.W + x]) this.c[y * this.W + x] = v; };
Grid.prototype.protect = function (x0, y0, x1, y1, ns) { for (let y = Math.max(0, y0); y <= Math.min(this.H - 1, y1); y++) for (let x = Math.max(0, x0); x <= Math.min(this.W - 1, x1); x++) { const k = y * this.W + x; this.prot[k] = 1; if (ns !== undefined) this.ns[k] = ns; } };

// room archetype, classified the way data/construction.json classifies the reference rooms
function roomType(room, W, H) {
  const n = room.gates.length, side = room.gates.every(g => g.dir === 'left' || g.dir === 'right');
  if (room.role === 'boss') return 'boss'; if (room.role === 'arena') return 'arena';
  if (room.bench && n <= 2) return 'bench room';
  if (n === 1) return 'dead end';
  if (H > W * 1.2) return 'shaft';
  if (n >= 4) return 'hub';
  if (side && W >= 2.5 * H) return 'corridor';
  return 'chamber';
}
const hitsRoll = () => (R() < 0.93 ? 1 : 3); // measured: 93% of breakables break in one hit, most others in three

function buildRoom(room, opt) {
  const W = room.tiles[0], H = room.tiles[1], bio = opt.biome, have = opt.have, E = envelope(have), J = E.jump;
  const g = new Grid(W, H); const t = ri(bio.border[0], bio.border[1]);
  const type = roomType(room, W, H), fight = type === 'boss' || type === 'arena';
  const rw = room.rect ? room.rect.w : 1, rh = room.rect ? room.rect.h : 1;
  // ---- 1. frame: rock cut into one-screen beats ----
  const nx = Math.max(1, Math.round((W - 2 * t) / BEAT_W)); let ny = Math.max(1, Math.floor((H - 2 * t) / BEAT_H_MIN));
  const cb = []; for (let k = 0; k <= nx; k++) cb.push(t + Math.round(k * (W - 2 * t) / nx));
  const rb = []; for (let k = 0; k <= ny; k++) rb.push(t + Math.round(k * (H - 2 * t) / ny));
  if (fight && ny >= 2) { rb.splice(1, 1); ny--; } // the fight floor gets a double-height row
  const colOf = x => { for (let i = 0; i < nx; i++) if (x < cb[i + 1]) return i; return nx - 1; };
  const rowOf = y => { for (let j = 0; j < ny; j++) if (y < rb[j + 1]) return j; return ny - 1; };
  const RW = []; for (let j = 0; j < ny; j++) { const lo = j === 0 ? t : rb[j] + 2, cmax = j === ny - 1 ? H - t - 1 : rb[j + 1] - 2; let hiF = fight ? lo : lo + clamp(Math.round((cmax - lo) * 0.3), 1, 8); hiF = Math.max(lo, Math.min(hiF, cmax - 6)); RW.push({ lo, hiF, cmax }); }
  const key = (i, j) => i + ',' + j;
  const gateInfo = {}, locks = [], zones = [], hazards = [], noClamber = [], breaks = [], anchors = [];
  const pins = RW.map(() => []), pinC = RW.map(() => []), resv = RW.map(() => []);
  const req = [];
  const overlaps = (a, b) => a.x0 <= b.x1 && b.x0 <= a.x1 && a.y0 <= b.y1 && b.y0 <= a.y1;
  const reserveRows = (x0, x1, y0, y1) => { for (let j = 0; j < ny; j++) if (y1 >= (j ? rb[j] : 0) && y0 <= (j === ny - 1 ? H : rb[j + 1])) resv[j].push([x0, x1]); };
  const inResv = (j, x0, x1) => resv[j].some(([a, b]) => x1 >= a && x0 <= b);
  const hazType = () => { const hz = room.hazards || []; return hz.length ? hz[ri(0, hz.length - 1)].type : 'SPIKES'; };

  // ---- 2. gates: plan mouths, aprons and lock zones before anything is carved ----
  function planSide(gt, a, forced) {
    const dir = gt.dir, s = dir === 'left' ? 1 : -1, edge = dir === 'left' ? 0 : W - 1;
    const X = k => edge + s * k, XR = (k0, k1) => [Math.min(X(k0), X(k1)), Math.max(X(k0), X(k1))];
    const prefY = gt.cell ? (gt.cell[1] + 0.35) * H / rh : H * sampleQ(CON.gates.sideGateHeightFrac, 0.05, 0.9);
    const pref = rowOf(Math.round(prefY)); const rows = [...Array(ny).keys()].sort((p, q) => Math.abs(p - pref) - Math.abs(q - pref));
    const L = a ? { gate: gt.id, ability: a, kind: 'seal' } : null; const ob = a && !forced ? obstacleFor(a, have, 'side') : null;
    const maxA = Math.max(4, Math.floor((W - 2 * t) * 0.3));
    const tryRow = (j, kind) => {
      const { lo, hiF, cmax } = RW[j]; let p = null;
      if (kind === 'gap') {
        const gw = ri(ob.lo, ob.hi), drop = ob.drop || 0, Z = t + 3 + gw + 6, fy = clamp(ri(lo + 2, hiF + 2), lo, cmax - 10 - drop);
        const pitBot = Math.max(j ? rb[j] : 1, fy - 5); if (fy - pitBot < 2 || Z + 8 >= W - 2 * t) return null;
        const [x0, x1] = XR(0, Z - 1); p = { kind, fy, gw, drop, Z, pitBot, land: fy + drop, anchor: !!ob.anchor, rect: { x0, x1, y0: pitBot - 1, y1: fy + drop + 8 } };
      } else if (kind === 'rise') {
        const rise = ri(ob.lo, ob.hi), len = ri(5, 8), Z = t + len + 12, fb = lo, fy = fb + rise;
        if (fy + 8 > H - t - 1 || Z + 8 >= W - 2 * t) return null;
        const [x0, x1] = XR(0, Z - 1); p = { kind, fy, fb, rise, len, Z, land: fb, rect: { x0, x1, y0: fb - 1, y1: fy + 8 } };
      } else {
        const fy = ri(lo, hiF), ap = Math.round(sampleQ(CON.gates.apronTiles, 4, maxA)), Z = t + ap; const [x0, x1] = XR(0, Z - 1);
        p = { kind: 'open', fy, Z, land: fy, apron: ap, rect: { x0, x1, y0: fy - 1, y1: fy + 6 } };
      }
      if (zones.some(z => overlaps(z, p.rect))) return null; p.row = j; return p;
    };
    let plan = null;
    if (ob) for (const j of rows) if ((plan = tryRow(j, ob.kind))) break;
    if (!plan) for (const j of rows) if ((plan = tryRow(j, 'open'))) break;
    if (!plan) { // same side and row taken: stack this gate on a shelf one jump above the other gate's apron
      const base = Object.values(gateInfo).find(o => o.dir === dir && o.plan.kind === 'open' && !o.shelf);
      if (base) { base.shelf = true; const fy = base.fy + 5, [x0, x1] = XR(0, t + 4); plan = { kind: 'shelf', base, fy, Z: t + 5, land: base.fy, row: base.row, rect: { x0, x1, y0: fy - 1, y1: fy + 6 } }; }
      else { const j = pref, fy = ri(RW[j].lo, RW[j].hiF), [x0, x1] = XR(0, t + 5); plan = { kind: 'open', fy, Z: t + 6, land: fy, apron: 6, row: j, rect: { x0, x1, y0: fy - 1, y1: fy + 6 } }; }
    }
    zones.push(plan.rect); const j = plan.row;
    const gi = gateInfo[gt.id] = { dir, s, edge, row: j, fy: plan.fy, y: plan.fy + 1, x: X(t), edgeX: edge, plan, X, XR, stacked: plan.kind === 'shelf' };
    if (plan.kind === 'shelf') { pinC[j].push([...XR(t, t + 9), plan.fy + 6]); }
    else { pins[j].push([...XR(t, plan.Z + 3), plan.land]); pinC[j].push([...XR(t, plan.Z + 3), plan.land + 6]); }
    reserveRows(...XR(0, plan.Z + 4), plan.rect.y0, plan.rect.y1);
    req.push([colOf(X(t)), j]);
    if (L) { if (plan.kind === 'gap') { L.kind = 'gap'; L.width = plan.gw; if (plan.drop) L.drop = plan.drop; } else if (plan.kind === 'rise') { L.kind = 'rise'; L.rise = plan.rise; } locks.push(L); gi.lock = L; }
  }
  function pickX(j, xc, half) {
    for (let k = 0; k < 40; k++) { const c = clamp(Math.round(xc + (k ? ri(-14, 14) : 0)), t + half + 2, W - t - half - 3); if (!inResv(j, c - half - 1, c + half)) return c; }
    return clamp(Math.round(xc), t + half + 2, W - t - half - 3);
  }
  function planTop(gt, a, forced) {
    const j = ny - 1, { lo, hiF } = RW[j]; const gx = pickX(j, gt.cell ? (gt.cell[0] + 0.5) * W / rw : W * (0.3 + 0.4 * R()), 4);
    const L = a ? { gate: gt.id, ability: a, kind: 'seal' } : null; const ob = a && !forced ? obstacleFor(a, have, 'top') : null;
    let plan = null;
    if (ob && ob.kind === 'climb') { const maxRise = H - 1 - lo; if (maxRise >= ob.lo) { const rise = ri(ob.lo, Math.min(ob.hi, maxRise)); plan = { kind: 'climb', fyT: H - 1 - rise, rise }; } }
    else if (ob) { const rise = ri(ob.lo, ob.hi), yl = H - 2 - rise; if (yl >= lo) plan = { kind: ob.kind, fyT: Math.min(ri(lo, hiF), yl), rise, yl }; }
    const rect = p => ({ x0: gx - 4, x1: gx + 3, y0: p.fyT, y1: H - 1 });
    if (plan && zones.some(z => overlaps(z, rect(plan)))) plan = null;
    if (!plan) plan = { kind: 'open', fyT: ri(lo, hiF) };
    zones.push(rect(plan)); pins[j].push([gx - 6, gx + 5, plan.fyT]); reserveRows(gx - 7, gx + 6, plan.fyT, H - 1); req.push([colOf(gx), j]);
    const gi = gateInfo[gt.id] = { dir: 'top', row: j, x: gx, y: H - 1, sx: gx - 2, sw: 4, fyT: plan.fyT, plan };
    if (L) { if (plan.kind !== 'open') { L.kind = plan.kind; L.rise = plan.rise; } locks.push(L); gi.lock = L; }
  }
  function planBot(gt, a) {
    const gx = pickX(0, gt.cell ? (gt.cell[0] + 0.5) * W / rw : W * (0.3 + 0.4 * R()), 3); const fb = clamp(t + ri(0, 2), RW[0].lo, RW[0].hiF);
    zones.push({ x0: gx - 3, x1: gx + 2, y0: 0, y1: fb }); pins[0].push([gx - 6, gx + 5, fb]); resv[0].push([gx - 7, gx + 6]); req.push([colOf(gx), 0]);
    const gi = gateInfo[gt.id] = { dir: 'bot', row: 0, x: gx, y: 0, sx: gx - 2, sw: 4, fb };
    if (a) { const L = { gate: gt.id, ability: a, kind: 'seal' }; locks.push(L); gi.lock = L; }
  }
  const order = [...room.gates].sort((p, q) => (q.lock && q.lock.length ? 1 : 0) - (p.lock && p.lock.length ? 1 : 0));
  for (const gt of order) {
    const a = gt.lock && gt.lock.length ? gt.lock[gt.lock.length - 1] : null, forced = !!(opt.forceSeal && opt.forceSeal.has(gt.id));
    if (gt.dir === 'left' || gt.dir === 'right') planSide(gt, a, forced);
    else if (gt.dir === 'top') planTop(gt, a, forced);
    else if (gt.dir === 'bot') planBot(gt, a);
    else { gateInfo[gt.id] = { dir: 'door', pending: true }; if (a) { const L = { gate: gt.id, ability: a, kind: 'seal' }; locks.push(L); gateInfo[gt.id].lock = L; } }
  }

  // ---- 3. route: a tree of beats linking the gate beats, then pocket beats off it ----
  const open = new Set(), vlinks = new Map(), hpockets = [], pocketBeats = new Set();
  if (fight) for (let i = 0; i < nx; i++) req.push([i, 0]);
  if (type === 'hub' && nx * ny > 2) req.unshift([Math.floor(nx / 2), Math.floor(ny / 2)]);
  if (!req.length) req.push([0, 0]);
  open.add(key(...req[0]));
  const addPath = (ti, tj) => { // cheapest beat path from the open set to (ti,tj); vertical steps cost more
    const N = nx * ny, d = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1), done = new Uint8Array(N);
    for (const k of open) { const [i, j] = k.split(',').map(Number); d[j * nx + i] = 0; }
    for (;;) { let u = -1; for (let k = 0; k < N; k++) if (!done[k] && d[k] < Infinity && (u < 0 || d[k] < d[u])) u = k; if (u < 0) break; done[u] = 1; const ui = u % nx, uj = (u / nx) | 0; if (ui === ti && uj === tj) break;
      for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const vi = ui + di, vj = uj + dj; if (vi < 0 || vj < 0 || vi >= nx || vj >= ny) continue; const v = vj * nx + vi, w = (dj ? 1.4 : 1) + R() * 0.6; if (d[u] + w < d[v]) { d[v] = d[u] + w; prev[v] = u; } } }
    let v = tj * nx + ti; while (prev[v] >= 0) { const u = prev[v]; const vi = v % nx, vj = (v / nx) | 0, ui = u % nx, uj = (u / nx) | 0; open.add(key(vi, vj)); open.add(key(ui, uj)); if (vi === ui) vlinks.set(key(vi, Math.min(vj, uj)), { i: vi, j: Math.min(vj, uj) }); v = u; }
    open.add(key(ti, tj));
  };
  for (const [ti, tj] of req.slice(1)) if (!open.has(key(ti, tj))) addPath(ti, tj);
  if (type === 'dead end' && nx * ny > 1) { // the far end of a dead end is the reward chamber
    const [gi0, gj0] = req[0]; let best = null; for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const dd = Math.abs(i - gi0) + Math.abs(j - gj0) * 1.2; if (!best || dd > best[2]) best = [i, j, dd]; }
    if (!open.has(key(best[0], best[1]))) { addPath(best[0], best[1]); pocketBeats.add(key(best[0], best[1])); }
  }
  const airWant = clamp(1 - bio.solidFrac + (R() - 0.5) * 0.16, 0.12, 0.65);
  const want = clamp(Math.round(nx * ny * airWant / 0.55), open.size, nx * ny);
  for (let guard = 0; open.size < want && guard < 400; guard++) {
    const cand = []; for (const k of open) { const [i, j] = k.split(',').map(Number); for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const vi = i + di, vj = j + dj; if (vi < 0 || vj < 0 || vi >= nx || vj >= ny || open.has(key(vi, vj))) continue; cand.push([i, j, vi, vj, dj ? 0.6 : 1]); } }
    if (!cand.length) break; let tw = cand.reduce((s, c) => s + c[4], 0) * R(), c = cand[0]; for (const e of cand) { tw -= e[4]; if (tw <= 0) { c = e; break; } }
    const [i, j, vi, vj] = c; open.add(key(vi, vj)); pocketBeats.add(key(vi, vj));
    if (vi === i) vlinks.set(key(i, Math.min(j, vj)), { i, j: Math.min(j, vj), pocket: true }); else hpockets.push({ x: cb[Math.max(i, vi)], j });
  }
  // shafts between beat rows: plan their columns now so both floors get pinned flat around the hole
  for (const v of vlinks.values()) {
    const { i, j } = v, sw = 6, a = cb[i] + 3, b = cb[i + 1] - 4 - sw; let sx = null;
    for (let k = 0; k < 30 && sx === null; k++) { const c = ri(a, Math.max(a, b)); if (!inResv(j, c - 3, c + sw + 2) && !inResv(j + 1, c - 3, c + sw + 2)) sx = c; }
    if (sx === null) sx = ri(a, Math.max(a, b));
    v.sx = sx; v.sw = sw; v.fl = ri(RW[j].lo, RW[j].hiF); v.fu = ri(RW[j + 1].lo, RW[j + 1].hiF);
    pins[j].push([sx - 2, sx + sw + 1, v.fl]); pins[j + 1].push([sx - 3, sx + sw + 2, v.fu]);
    resv[j].push([sx - 3, sx + sw + 2]); resv[j + 1].push([sx - 3, sx + sw + 2]);
  }

  // ---- 4. carve each row of open beats as a cave: floor walk + ceiling, both from measured runs ----
  const F = [], C = [], segs = [];
  for (let j = 0; j < ny; j++) {
    const f = new Int16Array(W).fill(-1), c = new Int16Array(W).fill(-1); F.push(f); C.push(c);
    for (let i = 0; i < nx;) {
      if (!open.has(key(i, j))) { i++; continue; } let i2 = i; while (i2 + 1 < nx && open.has(key(i2 + 1, j))) i2++;
      const X0 = i === 0 ? t : cb[i] + ri(1, 3), X1 = i2 === nx - 1 ? W - t - 1 : cb[i2 + 1] - 1 - ri(1, 3);
      profile(j, X0, X1, f, c); segs.push({ j, i0: i, i1: i2, X0, X1 }); i = i2 + 1;
    }
  }
  function profile(j, X0, X1, f, c) {
    const { lo, hiF, cmax } = RW[j]; const pinned = new Uint8Array(W);
    let y = ri(lo, hiF), run = 0;
    for (let x = X0; x <= X1; x++) { if (run-- <= 0 && X1 - x >= 2) { run = sampleHist(GEO.groundSegments, 2, 30); if (!fight) { const d = R() < 0.6 ? ri(1, 2) : ri(3, Math.max(3, Math.min(J, hiF - lo))); y = clamp(y + (R() < 0.5 ? -d : d), lo, hiF); } } f[x] = y; }
    for (const [a, b, v] of pins[j]) for (let x = Math.max(a, X0); x <= Math.min(b, X1); x++) { f[x] = v; pinned[x] = 1; }
    for (let pass = 0; pass < 3; pass++) { // every step stays inside the jump the player has here
      for (let x = X0 + 1; x <= X1; x++) if (!pinned[x]) f[x] = clamp(f[x], f[x - 1] - J, f[x - 1] + J);
      for (let x = X1 - 1; x >= X0; x--) if (!pinned[x]) f[x] = clamp(f[x], f[x + 1] - J, f[x + 1] + J);
    }
    let h = 0; run = 0;
    for (let x = X0; x <= X1; x++) {
      if (run-- <= 0 && (X1 - x >= 2 || x === X0)) { run = sampleHist(GEO.groundSegments, 3, 30); h = sampleHist(GEO.headroom, 5, Math.max(5, cmax - lo)); }
      let cc = Math.min(cmax, f[x] + (fight ? cmax : h)); for (const [a, b, v] of pinC[j]) if (x >= a && x <= b) cc = Math.max(cc, Math.min(cmax, v));
      if (cc < f[x] + 5) cc = Math.min(cmax, f[x] + 5); c[x] = cc; if (c[x] - f[x] < 4) f[x] = c[x] - 4;
      g.fill(x, f[x] + 1, x, c[x], AIR);
    }
  }
  // ladder of 2-wide ledges up a shaft [sx, sx+sw): side ledges alternate walls, the last one sits in the
  // middle so the final hop clears the rim. Steps come from the measured platform-step histogram, clipped.
  function ladder(sx, sw, y0, yTop, maxStep, maxY, endCentral = true) {
    const out = []; let y = y0, side = R() < 0.5 ? 0 : 1, n = 0; const cx = sx + Math.floor(sw / 2) - 1;
    while (yTop - y > maxStep && n++ < 60) {
      // steps of 4+ keep head room under the ledge above; the middle ledge is one tile thick for the same reason
      y = Math.min(y + sampleHist(GEO.platformStep, 4, Math.max(4, maxStep)), yTop - 2, maxY === undefined ? 1e9 : maxY);
      const last = yTop - y <= maxStep, central = last && endCentral, x0 = central ? cx : (side ? sx + sw - 2 : sx), th = central || R() < 0.6 ? 1 : 2;
      g.fill(x0, y - th + 1, x0 + 1, y, SOLID); out.push([x0, y, 2, th]); side ^= 1;
    }
    return out;
  }
  const ledges = [];
  for (const v of vlinks.values()) {
    g.fill(v.sx, v.fl + 1, v.sx + v.sw - 1, v.fu, AIR);
    ledges.push(...ladder(v.sx, v.sw, v.fl, v.fu, J));
    if (v.pocket && R() < 0.35) { g.fill(v.sx, v.fu, v.sx + v.sw - 1, v.fu, BREAK); breaks.push({ x: v.sx + v.sw / 2, y: v.fu, hits: hitsRoll(), floor: true }); }
  }

  // ---- 5. cut the gates: mouths, aprons and lock zones (protected from later steps) ----
  const maxCeil = (x0, x1, j) => { let m = -1; for (let x = x0; x <= x1; x++) m = Math.max(m, C[j][x]); return m; };
  for (const id in gateInfo) {
    const gi = gateInfo[id]; if (gi.dir !== 'left' && gi.dir !== 'right') continue;
    const p = gi.plan, { XR } = gi, X = gi.X, fy = p.fy, abl = gi.lock ? gi.lock.ability : null;
    if (p.kind === 'gap') {
      const [x0, x1] = XR(0, p.Z - 1), top = Math.max(p.rect.y1, maxCeil(x0, x1, gi.row) + 1);
      g.fill(x0, p.pitBot - 1, x1, top, SOLID, true);
      const [m0, m1] = XR(0, t - 1); g.fill(m0, fy + 1, m1, fy + 4, AIR, true);
      const [s0, s1] = XR(t, t + 2); g.fill(s0, fy + 1, s1, fy + 7, AIR, true);
      const [q0, q1] = XR(t + 3, t + 2 + p.gw); g.fill(q0, p.pitBot + 1, q1, fy + 7, AIR, true); g.fill(q0, p.pitBot, q1, p.pitBot, SPIKE, true);
      const [l0, l1] = XR(t + 3 + p.gw, p.Z - 1); g.fill(l0, p.land + 1, l1, p.land + 7, AIR, true);
      g.protect(x0, p.pitBot - 1, x1, top, 1);
      if (p.anchor) { const ax = Math.round((q0 + q1) / 2), ay = fy + 6; g.set(ax, ay, ANCHOR, true); anchors.push([ax, ay]); gi.lock.anchor = [ax, ay]; }
      hazards.push({ type: 'SPIKES', box: [q0, p.pitBot, q1, fy + 1], marker: [X(t + 3 + p.gw + 2), p.land + 2], lock: id });
    } else if (p.kind === 'rise') {
      const [x0, x1] = XR(0, p.Z - 1), top = Math.max(p.rect.y1, maxCeil(x0, x1, gi.row) + 1);
      g.fill(x0, p.fb - 1, x1, top, SOLID, true);
      const [m0, m1] = XR(0, t - 1); g.fill(m0, fy + 1, m1, fy + 4, AIR, true);
      const [e0, e1] = XR(t, t + p.len - 1); g.fill(e0, fy + 1, e1, fy + 6, AIR, true);
      const [b0, b1] = XR(t + p.len, p.Z - 1); g.fill(b0, p.fb + 1, b1, fy + 7, AIR, true);
      g.protect(x0, p.fb - 1, x1, top, 1);
      const wx = X(t + p.len - 1); if (abl === 'walljump') for (let y = p.fb + 1; y <= fy; y++) g.ns[y * W + wx] = 0; // the one wall meant to be climbed
      noClamber.push([wx - 1, fy - 2, wx + 1, fy + 1]);
    } else if (p.kind === 'shelf') {
      const b = p.base; const [e0, e1] = XR(t, t + 4); g.fill(e0, b.fy + 5, e1, fy, SOLID, true); g.fill(e0, fy + 1, e1, fy + 5, AIR, true);
      const [m0, m1] = XR(0, t - 1); g.fill(m0, fy + 1, m1, fy + 4, AIR, true); g.protect(m0, fy, m1, fy + 4);
    } else {
      const [m0, m1] = XR(0, t - 1); g.fill(m0, fy + 1, m1, fy + 4, AIR, true); g.fill(m0, fy, m1, fy, SOLID, true); g.protect(m0, fy, m1, fy + 4);
      const [a0, a1] = XR(t, p.Z - 1); g.fill(a0, fy + 1, a1, fy + 4, AIR); // keep the apron walkable even where the cave ceiling dipped
    }
  }
  for (const id in gateInfo) {
    const gi = gateInfo[id];
    if (gi.dir === 'top') {
      const p = gi.plan, gx = gi.x, fT = p.fyT, abl = gi.lock ? gi.lock.ability : null;
      if (p.kind === 'climb') { // sheer shaft: walls from 4 tiles above the floor to the exit, nothing to stand on inside
        g.fill(gx - 3, fT + 4, gx + 2, H - 1, SOLID, true); g.fill(gx - 2, fT + 1, gx + 1, H - 1, AIR, true); g.fill(gx - 3, fT + 1, gx + 2, fT + 3, AIR, true); g.fill(gx - 3, fT, gx + 2, fT, SOLID, true);
        g.protect(gx - 3, fT, gx + 2, H - 1, abl === 'walljump' ? 0 : 1);
      } else if (p.kind === 'rise' || p.kind === 'anchorRise') { // enclosed shaft: ledges up to a last ledge `rise` below the exit
        g.fill(gx - 4, fT + 4, gx + 3, H - 1, SOLID, true); g.fill(gx - 3, fT + 1, gx + 2, H - t - 1, AIR, true); g.fill(gx - 4, fT + 1, gx + 3, fT + 3, AIR, true); g.fill(gx - 4, fT, gx + 3, fT, SOLID, true); g.fill(gx - 2, H - t, gx + 1, H - 1, AIR, true);
        if (p.yl > fT) { ledges.push(...ladder(gx - 3, 6, fT, p.yl, J, undefined, false)); g.fill(gx - 1, p.yl, gx, p.yl, SOLID, true); ledges.push([gx - 1, p.yl, 2, 1]); noClamber.push([gx - 2, p.yl - 2, gx + 1, p.yl + 1]); }
        g.protect(gx - 4, fT, gx + 3, H - 1, 1); // after the ladder: protected cells refuse ordinary fills
        if (p.kind === 'anchorRise') { g.set(gx, H - 2, ANCHOR, true); anchors.push([gx, H - 2]); gi.lock.anchor = [gx, H - 2]; }
      } else {
        g.fill(gx - 3, fT + 1, gx + 2, H - t - 1, AIR); g.fill(gx - 2, H - t, gx + 1, H - 1, AIR, true); g.protect(gx - 2, H - t, gx + 1, H - 1);
        ledges.push(...ladder(gx - 3, 6, fT, H - 2, J, H - t - 3));
      }
    } else if (gi.dir === 'bot') { g.fill(gi.x - 2, 0, gi.x + 1, gi.fb, AIR, true); g.protect(gi.x - 2, 0, gi.x + 1, gi.fb); }
  }
  // doors sit on a flat stretch of floor in an open beat
  for (const id in gateInfo) {
    const gi = gateInfo[id]; if (gi.dir !== 'door') continue; let spot = null;
    for (let k = 0; k < 200 && !spot; k++) { const sg = segs[ri(0, segs.length - 1)]; const x = ri(sg.X0 + 4, Math.max(sg.X0 + 4, sg.X1 - 4)); const f = F[sg.j]; if (f[x] < 0 || inResv(sg.j, x - 4, x + 4)) continue; let ok = true; for (let d = -2; d <= 2; d++) if (f[x + d] !== f[x]) ok = false; if (ok) spot = [x, f[x], sg.j]; }
    if (!spot) { const sg = segs[0]; const x = Math.round((sg.X0 + sg.X1) / 2); spot = [x, F[sg.j][x], sg.j]; }
    const [x, f, j] = spot; g.fill(x - 3, f, x + 3, f, SOLID, true); g.fill(x - 3, f + 1, x + 3, f + 6, AIR, true); g.protect(x - 3, f, x + 3, f + 4);
    Object.assign(gi, { pending: false, x, y: f + 1, row: j }); resv[j].push([x - 4, x + 4]); g.marks.push(['D', x, f + 1]);
  }

  // ---- 6. hazards on the route: one pit per world hazard, each with a respawn marker just before it ----
  const nHaz = (room.hazards || []).length; let placedHaz = 0;
  for (let k = 0, tries = 0; !fight && k < nHaz && tries < 60 * nHaz; tries++) {
    const sg = segs[ri(0, segs.length - 1)], f = F[sg.j]; const gw = sampleHist(GEO.pitGaps, 2, Math.max(2, E.gap - 1));
    const px = ri(sg.X0 + 3, Math.max(sg.X0 + 3, sg.X1 - 3 - gw)); if (px + gw + 2 > sg.X1 || inResv(sg.j, px - 4, px + gw + 3)) continue;
    const fl = f[px - 1], fr = f[px + gw]; if (Math.abs(fl - fr) > Math.min(J, 3) || f[px - 2] !== fl || f[px + gw + 1] !== fr) continue;
    let top = 0, ok = true; for (let x = px; x < px + gw; x++) { top = Math.max(top, f[x]); if (C[sg.j][x] < Math.max(fl, fr) + 5) ok = false; } if (!ok) continue;
    const bot = Math.min(fl, fr) - ri(2, 4); if (bot < 2) continue;
    for (let x = px; x < px + gw && ok; x++) for (let y = bot - 1; y <= f[x]; y++) if (g.get(x, y) !== SOLID || g.prot[y * W + x]) ok = false; if (!ok) continue;
    for (let x = px; x < px + gw; x++) { g.fill(x, bot + 1, x, f[x], AIR); g.set(x, bot, SPIKE); }
    const left = R() < 0.5, mx = left ? px - ri(2, 3) : px + gw - 1 + ri(2, 3);
    hazards.push({ type: hazType(), box: [px, bot, px + gw - 1, Math.max(fl, fr) + 1], marker: [mx, (left ? fl : fr) + 2] }); resv[sg.j].push([px - 3, px + gw + 2]); k++; placedHaz++;
  }
  // hazards that found no pit become spike strips on high ceilings, out of reach of any jump the player has here
  for (let tries = 0; placedHaz < nHaz && tries < 40 * nHaz; tries++) {
    const sg = segs[ri(0, segs.length - 1)], f = F[sg.j], c = C[sg.j]; const w = sampleHist(GEO.pitGaps, 2, 8); const x0 = ri(sg.X0 + 1, Math.max(sg.X0 + 1, sg.X1 - w)); if (x0 + w - 1 > sg.X1) continue;
    let ok = true; for (let x = x0; x < x0 + w && ok; x++) { const k = (c[x] + 1) * W + x; if (c[x] - f[x] < J + 4 || g.get(x, c[x] + 1) !== SOLID || g.get(x, c[x]) !== AIR || g.prot[k]) ok = false; } if (!ok) continue;
    let lo = 1e9, hi = -1; for (let x = x0; x < x0 + w; x++) { g.set(x, c[x] + 1, SPIKE); lo = Math.min(lo, c[x]); hi = Math.max(hi, c[x] + 1); }
    const mx = x0 + (w >> 1); hazards.push({ type: hazType(), box: [x0, lo, x0 + w - 1, hi], marker: [mx, f[mx] + 2], ceiling: true }); placedHaz++;
  }
  // ---- 7. floating islands and the pocket walls ----
  const islandWant = Math.round(bio.islandsPer1000Tiles * W * H / 1000 * (fight ? 0.4 : 1)); let islands = 0;
  for (let tries = 0; islands < islandWant && tries < islandWant * 40 + 20; tries++) {
    if (!segs.length) break; const sg = segs[ri(0, segs.length - 1)], f = F[sg.j], c = C[sg.j]; const iw = sampleHist(GEO.islands.width, 2, 9); const x0 = ri(sg.X0 + 3, Math.max(sg.X0 + 3, sg.X1 - 3 - iw));
    if (x0 + iw + 3 > sg.X1 || inResv(sg.j, x0 - 2, x0 + iw + 2)) continue;
    let fmax = 0, cmin = 1e9; for (let x = x0 - 1; x <= x0 + iw; x++) { fmax = Math.max(fmax, f[x]); cmin = Math.min(cmin, c[x]); }
    const y = fmax + sampleHist(GEO.platformStep, 3, J), th = R() < 0.55 ? 2 : 1; if (y + 4 > cmin) continue;
    let clear = true; for (let x = x0 - 2; x <= x0 + iw + 1 && clear; x++) for (let yy = y - th - 1; yy <= y + 3; yy++) if (g.get(x, yy) !== AIR) { clear = false; break; }
    if (!clear) continue; g.fill(x0, y - th + 1, x0 + iw - 1, y, SOLID); ledges.push([x0, y, iw, th, 'island']); islands++;
  }
  for (const hp of hpockets) { // a breakable wall where a pocket beat joins the route (measured: rewards often sit behind one)
    if (R() >= 0.35 || inResv(hp.j, hp.x - 2, hp.x + 2)) continue; const f = F[hp.j], c = C[hp.j]; if (f[hp.x] < 0 || c[hp.x] - f[hp.x] > 10) continue;
    g.fill(hp.x, f[hp.x] + 1, hp.x, c[hp.x], BREAK); breaks.push({ x: hp.x, y: f[hp.x] + 1, hits: hitsRoll() });
  }

  // ---- 8. seals (locks with no geometric proof) and object gates (breakable walls, lever gates) ----
  const mouthCells = gi => gi.dir === 'left' || gi.dir === 'right' ? [...gi.XR(0, t - 1).slice(0, 1), gi.fy + 1, gi.XR(0, t - 1)[1], gi.fy + 4] : gi.dir === 'top' ? [gi.x - 2, H - t, gi.x + 1, H - t + 1] : gi.dir === 'bot' ? [gi.x - 2, Math.max(0, gi.fb - 1), gi.x + 1, gi.fb] : [gi.x, gi.y, gi.x, gi.y + 1];
  for (const L of locks) if (L.kind === 'seal') { const gi = gateInfo[L.gate]; const [x0, y0, x1, y1] = mouthCells(gi); g.fill(x0, y0, x1, y1, SEAL, true); L.sealed = true; L.at = [gi.x, gi.y]; }
  for (const gt of room.gates) { if (!gt.object) continue; const gi = gateInfo[gt.id]; const [x0, y0, x1, y1] = mouthCells(gi); g.fill(x0, y0, x1, y1, gt.object.kind === 'breakable' ? BREAK : LEVERGATE, true); if (gt.object.kind === 'breakable') breaks.push({ x: (x0 + x1) / 2, y: y0, hits: gt.object.hits || hitsRoll(), gate: gt.id }); }

  // ---- 9. surfaces: no-slide walls, climbable walls, roofs ----
  const isOpen = v => v === AIR || v === ANCHOR || v === SPIKE;
  const pTall = sampleQ(CON.terrain.tallWallNonSliderShare, 0, 1), pShort = clamp(sampleQ(CON.terrain.wallFaceNonSliderShare, 0, 1) * 1.15, 0, 1);
  for (let x = 0; x < W; x++) for (const s of [-1, 1]) {
    const xn = x + s; if (xn < 0 || xn >= W) continue; let y0 = -1;
    for (let y = 0; y <= H; y++) {
      const on = y < H && g.c[y * W + x] === SOLID && isOpen(g.c[y * W + xn]);
      if (on && y0 < 0) y0 = y;
      if (!on && y0 >= 0) { const h = y - y0; let pr = false; for (let yy = y0; yy < y; yy++) if (g.prot[yy * W + x]) pr = true;
        if (!pr) { const p = h >= 12 ? pTall : pShort; for (let a = y0; a < y;) { const b = Math.min(y, a + (h <= 8 ? h : ri(4, 8))); const v = R() < p ? 1 : 0; for (let yy = a; yy < b; yy++) g.ns[yy * W + x] = v; a = b; } } y0 = -1; }
    }
  }
  const pRoof = sampleQ(CON.terrain.ceilingRoofShare, 0, 1); const roof = []; for (let y = 1; y < H; y++) { let x0 = -1; for (let x = 0; x <= W; x++) { const on = x < W && g.c[y * W + x] === SOLID && isOpen(g.c[(y - 1) * W + x]); if (on && x0 < 0) x0 = x; if (!on && x0 >= 0) { roof.push([x0, x - 1, y, R() < pRoof ? 1 : 0]); x0 = -1; } } }
  return { g, t, type, nx, ny, cb, rb, open, vlinks, pocketBeats, segs, F, C, gateInfo, locks, islands, ledges, hazards, noClamber, breaks, anchors, roof };
}

// ---------- movement search ----------
function search(room, B, ab, openSeals) {
  const { g, gateInfo } = B, W = g.W, H = g.H, E = envelope(ab);
  const solid = (x, y) => { const v = g.get(x, y); return v === SOLID || (v === SEAL && !openSeals); };
  const free = (x, y) => { const v = g.get(x, y); return v === AIR || v === ANCHOR || v === BREAK || v === LEVERGATE || (v === SEAL && openSeals); };
  const stand = (x, y) => y >= 1 && solid(x, y - 1) && free(x, y) && free(x, y + 1);
  const cols = []; for (let x = 0; x < W; x++) { cols[x] = []; for (let y = 1; y < H - 1; y++) if (stand(x, y)) cols[x].push(y); }
  // RAT CITY PATCH: the rat swims and climbs. Deep water has no footing: the rat floats at the surface (a float node)
  // and can only hop a short way out. A climbable is a column of hang nodes the rat can grab, climb and leap from.
  const rat = B.rat || null, nflag = new Uint8Array(W * H), DJ = ab.has('doublejump');
  if (rat) {
    const wat = (x, y) => y >= 0 && y < H && rat.water[y * W + x] === 1;
    for (let x = 0; x < W; x++) { cols[x] = cols[x].filter(y => !(wat(x, y) && wat(x, y + 1))); for (let y = 1; y < H - 1; y++) if (wat(x, y) && !wat(x, y + 1) && wat(x, y - 1) && free(x, y + 1)) { if (!cols[x].includes(y)) cols[x].push(y); nflag[y * W + x] = 1; } }
    for (const c of rat.climbs) for (let y = c.y0; y <= c.y1; y++) if (free(c.x, y) && !nflag[y * W + c.x] && !wat(c.x, y)) { if (!cols[c.x].includes(y)) { cols[c.x].push(y); nflag[y * W + c.x] = 2; } }
  }
  const targets = {}; for (const id in gateInfo) { const gi = gateInfo[id]; if (gi.dir === 'top') { for (let x = gi.sx; x < gi.sx + gi.sw; x++) cols[x].push(H - 1); targets[id] = (x, y) => y === H - 1 && x >= gi.sx && x < gi.sx + gi.sw; } else if (gi.dir === 'bot') { for (let x = gi.sx; x < gi.sx + gi.sw; x++) cols[x].push(0); targets[id] = (x, y) => y === 0 && x >= gi.sx && x < gi.sx + gi.sw; } else if (gi.dir === 'door') targets[id] = (x, y) => Math.abs(x - gi.x) <= 1 && y === gi.y; else targets[id] = (x, y) => x === gi.edgeX && y === gi.y; }
  const arc = (x1, y1, x2, y2, apex) => {
    const xm = x1 + (x2 - x1) * (y2 >= y1 ? 0.75 : 0.3), pts = [[x1, y1, xm, apex], [xm, apex, x2, y2]];
    for (const [ax, ay, bx, by] of pts) { const n = Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay))) * 2 + 1; for (let i = 0; i <= n; i++) { const px = Math.round(ax + (bx - ax) * i / n), py = Math.round(ay + (by - ay) * i / n); if (py >= H - 1 && y2 === H - 1) continue; if (!free(px, py) || (py + 1 < H && !free(px, py + 1) && !(px === x2 && py === y2 && y2 >= H - 2))) return false; } }
    return true;
  };
  // wall faces the player can cling to: runs of solid cells beside open space that are NOT flagged no-slide
  const faces = []; if (E.wall) for (let x = 1; x < W - 1; x++) for (const s of [-1, 1]) { let y0 = -1; for (let y = 0; y <= H; y++) { const f = y < H && solid(x, y) && free(x + s, y) && !g.ns[y * W + x]; if (f && y0 < 0) y0 = y; if (!f && y0 >= 0) { if (y - y0 >= 3) faces.push([x, s, y0, y - 1]); y0 = -1; } } }
  const anchors = []; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (g.get(x, y) === ANCHOR) anchors.push([x, y]);
  const key = (x, y) => y * W + x; const seen = new Set(); const q = []; const par = new Int32Array(W * H);
  const push = (x, y, from) => { const k = key(x, y); if (!seen.has(k)) { seen.add(k); par[k] = from; q.push([x, y]); } };
  const neighbours = (x, y, boost) => {
    const nf = nflag[y * W + x]; const GAP = nf === 1 ? 2 + (DJ ? 3 : 0) : nf === 2 ? Math.min(E.gap, 4 + (DJ ? 3 : 0)) : E.gap; // RAT CITY PATCH: weak leaps from water (1) and from a climbable (2)
    const out = []; const jump = nf ? 2 + (DJ ? 5 : 0) : E.jump + (boost || 0); const RX = Math.ceil(GAP + (E.glide ? 16 : 0) + 6);
    if (y === H - 1) { for (let yy = H - 2; yy >= 1; yy--) if (stand(x, yy)) { out.push([x, yy]); break; } else if (!free(x, yy)) break; return out; }
    for (let x2 = Math.max(0, x - RX); x2 <= Math.min(W - 1, x + RX); x2++) for (const y2 of cols[x2]) {
      if (y2 === 0 && y === 0) continue; const dx = Math.abs(x2 - x), dy = y2 - y; if (dy > jump) continue;
      let reach = dy >= 0 ? (dy <= jump * 0.6 ? GAP : GAP * 0.7) : GAP + (-dy) * 0.6;
      if (E.glide && dy <= 0) reach += 2.75 * (E.jump * 0.5 + Math.min(-dy, 8));
      if (dx > reach) continue; if (dx <= 1 && Math.abs(dy) <= 1) { out.push([x2, y2]); continue; }
      const apex = dy >= 0 ? Math.min(y + jump + 1, y2 + 1) : y + Math.min(2, jump);
      if (arc(x, y, x2, y2, apex)) out.push([x2, y2]);
    }
    if (E.wall) for (const [wx, s, y0, y1] of faces) { const fx = wx + s; if (Math.abs(x - fx) > E.gap * 0.6 || (x - wx) * s <= 0 || y < y0 - E.jump || y > y1 + 1) continue; for (let x2 = Math.min(fx, wx) - 6; x2 <= Math.max(fx, wx) + 6; x2++) { if (x2 < 0 || x2 >= W) continue; for (const y2 of cols[x2]) if (y2 > y && y2 <= y1 + 4 && (x2 === wx ? y2 === y1 + 1 : (x2 - wx) * s > 0 && Math.abs(x2 - fx) <= E.gap * 0.6)) out.push([x2, y2]); } }
    if (E.superjump) for (let x2 = x - 2; x2 <= x + 2; x2++) if (x2 >= 0 && x2 < W) for (const y2 of cols[x2]) if (y2 > y && y2 - y <= 30) { let c = true; for (let yy = y; yy <= y2 + 1 && c; yy++) if (!free(x, Math.min(yy, H - 1)) && !(yy >= y2)) c = false; if (c) out.push([x2, y2]); }
    if (E.grapple) for (const [ax, ay] of anchors) { if (ay <= y || Math.hypot(ax - x, ay - y) > 13) continue; for (let x2 = ax - 13; x2 <= ax + 13; x2++) { if (x2 < 0 || x2 >= W) continue; for (const y2 of cols[x2]) if (y2 <= ay + 1 && Math.hypot(ax - x2, ay - y2) <= 13 && (x2 - ax) * (x - ax) <= 0) out.push([x2, y2]); } }
    return out;
  };
  return function reach(fromGate) {
    seen.clear(); q.length = 0; const gi = gateInfo[fromGate]; let boost = 0;
    if (gi.dir === 'top') push(gi.x, H - 1, -1); else if (gi.dir === 'bot') { push(gi.x, 0, -1); boost = 4; } else if (gi.dir === 'door') push(gi.x, gi.y, -1); else push(gi.edgeX, gi.y, -1);
    for (let qi = 0; qi < q.length; qi++) { const [x, y] = q[qi]; const from = key(x, y); for (const [x2, y2] of neighbours(x, y, y === 0 ? boost : 0)) push(x2, y2, from); }
    const hit = { _at: {} }; for (const id in targets) { hit[id] = false; for (const k of seen) { const x = k % W, y = Math.floor(k / W); if (targets[id](x, y)) { hit[id] = true; hit._at[id] = k; break; } } }
    hit._seen = seen; hit._par = par; return hit;
  };
}

function validate(room, B, have) {
  const locked = room.gates.filter(g => g.lock && g.lock.length), open = room.gates.filter(g => !g.lock || !g.lock.length);
  const problems = [];
  const S = search(room, B, new Set([...have]), false);
  const src = open.length ? open : locked;
  for (const a of src) { const h = S(a.id); for (const b of open) if (b.id !== a.id && !h[b.id] && b.dir !== 'bot' && a.dir !== 'top' || (b.dir === 'bot' && b.id !== a.id && !h[b.id])) problems.push(`${a.id} cannot reach ${b.id}`); }
  for (const L of B.locks) {
    const gt = room.gates.find(g => g.id === L.gate); const a = L.ability; const from = open.find(g => g.dir !== 'top') || open[0]; if (!from) continue;
    const withA = search(room, B, new Set([...have, a]), true)(from.id)[gt.id];
    const without = search(room, B, new Set([...have].filter(x => x !== a)), false)(from.id)[gt.id];
    if (!withA) problems.push(`${gt.id} (${a} ${L.kind}) unreachable even with ${a}`);
    if (without) problems.push(`${gt.id} (${a} ${L.kind}) reachable without ${a}`);
    L.proven = withA && !without;
  }
  return problems;
}

// ---------- furnish: route, content placement, camera boxes, measurements ----------
function line(x0, y0, x1, y1, cb) { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1); for (let i = 0; i <= n; i++) cb(Math.round(x0 + (x1 - x0) * i / n), Math.round(y0 + (y1 - y0) * i / n)); }
function furnish(room, B, have) {
  const { g, gateInfo } = B, W = g.W, H = g.H; const objs = [];
  const passable = room.gates.filter(x => !(x.lock && x.lock.length));
  const src = passable.find(x => gateInfo[x.id].dir !== 'top') || passable[0] || room.gates[0];
  const hit = search(room, B, have, false)(src.id); const seen = hit._seen, par = hit._par;
  // route = movement path from the first gate to every other passable gate
  const route = new Set(), routePts = [];
  for (const gt of passable) { if (gt.id === src.id || hit._at[gt.id] === undefined) continue; const pts = []; for (let k = hit._at[gt.id]; k >= 0; k = par[k]) { pts.push([k % W, Math.floor(k / W)]); if (par[k] === k) break; } pts.reverse(); routePts.push(pts); for (let i = 1; i < pts.length; i++) line(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], (x, y) => route.add(y * W + x)); }
  if (!route.size) { const gi = gateInfo[src.id]; route.add(Math.min(H - 1, gi.y) * W + Math.min(W - 1, gi.x)); }
  // open-space distance from the route (as measured on the reference rooms)
  const dist = new Int32Array(W * H).fill(-1), qq = []; for (const k of route) { dist[k] = 0; qq.push(k); }
  const openCell = k => { const v = g.c[k]; return v !== SOLID && v !== SEAL; };
  for (let qi = 0; qi < qq.length; qi++) { const k = qq[qi], x = k % W, y = (k / W) | 0; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; const n = ny * W + nx; if (dist[n] < 0 && openCell(n)) { dist[n] = dist[k] + 1; qq.push(n); } } }
  const stands = []; for (const k of seen) { const x = k % W, y = Math.floor(k / W); if (y > 0 && y < H - 1 && g.c[(y - 1) * W + x] === SOLID && !(B.rat && B.rat.water[k])) stands.push([x, y, dist[k] < 0 ? 999 : dist[k]]); }
  const used = []; const far = (x, y) => used.every(([ux, uy]) => Math.abs(ux - x) + Math.abs(uy - y) >= 6);
  const gateXs = Object.values(gateInfo).map(gi => [gi.x, gi.y]);
  const notAtGate = (x, y) => gateXs.every(([gx, gy]) => Math.abs(gx - x) + Math.abs(gy - y) > 8);
  const flat = (x, y) => [-2, -1, 1, 2].every(d => g.get(x + d, y - 1) === SOLID && g.get(x + d, y) === AIR);
  const pickOnRoute = () => { const c = stands.filter(([x, y, d]) => d <= 1 && flat(x, y) && notAtGate(x, y) && far(x, y)); const c2 = c.length ? c : stands.filter(([x, y, d]) => d <= 2 && far(x, y)); const p = (c2.length ? c2 : stands)[ri(0, Math.max(0, (c2.length ? c2 : stands).length - 1))]; if (p) used.push(p); return p; };
  const pickAt = (q, needFlat) => { const want = sampleQ(q, 0, 400); let c = stands.filter(([x, y]) => far(x, y) && notAtGate(x, y) && (!needFlat || flat(x, y))); if (!c.length) c = stands.filter(([x, y]) => far(x, y)); if (!c.length) return null; let best = null, bd = 1e9; for (const s of c) { const d = Math.abs(s[2] - want) + R() * 2; if (d < bd) { bd = d; best = s; } } used.push(best); return best; };
  const DQ = passable.length >= 2 ? CON.content.detourFromRoute : { ...CON.content.detourFromRoute, pickup: CON.content.distanceFromNearestGate.pickup };
  const pickPocket = () => { const c = stands.filter(([x, y]) => far(x, y) && notAtGate(x, y)).sort((a, b) => b[2] - a[2]); const top = c.slice(0, Math.max(1, Math.ceil(c.length * 0.12))); const p = top[ri(0, top.length - 1)] || stands[0]; if (p) used.push(p); return p; };
  const put = (k, p, extra) => { if (p) objs.push({ k, x: p[0], y: p[1], d: p[2], ...extra }); };
  for (const id in gateInfo) { const gi = gateInfo[id]; objs.push({ k: 'gate', id, dir: gi.dir, x: gi.x, y: gi.y }); }
  const arenaSeg = B.segs.find(s => s.j === 0) || B.segs[0];
  if (room.boss || room.waves) { const ax = arenaSeg ? Math.round((arenaSeg.X0 + arenaSeg.X1) / 2) : W >> 1; const c = stands.filter(([x]) => Math.abs(x - ax) < 10).sort((a, b) => Math.abs(a[0] - ax) - Math.abs(b[0] - ax))[0]; if (room.boss) put('boss', c, { name: room.boss.name, hp: room.boss.hp }); if (room.waves) put('arena', c, { waves: room.waves.length || room.waves }); if (c) used.push(c); }
  if (room.bench) put('bench', pickAt(DQ.bench, true));
  if (room.role === 'shop') put('npc', pickOnRoute(), { shop: true }); else if (room.npc) put('npc', pickAt(DQ.npc, true));
  if (room.pickup) put('item', pickAt(DQ.pickup));
  if (room.token) put('token', pickAt(DQ.pickup), { token: room.token });
  if (room.grant && room.grant.via !== 'boss') put('grant', room.grant.via === 'npc' ? pickAt(DQ.npc, true) : room.grant.via === 'shrine' ? pickPocket() : pickAt(DQ.pickup), { ability: room.grant.ability, via: room.grant.via, name: room.grant.name });
  if (room.lever) { const p = pickAt(DQ.lever); put('lever', p, { opens: (room.gates.find(gt => gt.object && gt.object.kind === 'lever' && gt.object.opensFrom === room.id) || {}).id }); if (p) g.marks.push(['L', p[0], p[1]]); }
  // enemies: measured height above floor (51% on floor, 11% 2-4, 21% 5-10, 16% 11+), half near the route
  const EH = CON.content.enemyHeightHist, bands = [[0, 0, EH['on floor (0–1)']], [2, 4, EH['2–4']], [5, 10, EH['5–10']], [11, 16, EH['11+']]];
  for (const e of (room.boss ? [] : room.enemies || [])) {
    let u = R() * bands.reduce((s, b) => s + b[2], 0), band = bands[0]; for (const b of bands) { u -= b[2]; if (u <= 0) { band = b; break; } }
    let placed = null;
    for (let k = 0; k < 20 && !placed; k++) {
      const pool = R() < 0.5 ? stands.filter(s => s[2] <= 2) : stands; const s = pool[ri(0, Math.max(0, pool.length - 1))]; if (!s) break;
      const h = band[1] ? ri(band[0], band[1]) : 0; let ok = true; for (let y = s[1]; y <= s[1] + h + 1; y++) if (g.get(s[0], y) !== AIR) ok = false;
      if (ok && far(s[0], s[1] + h)) placed = [s[0], s[1] + h, s[2], h];
    }
    if (placed) { used.push(placed); objs.push({ k: 'enemy', name: e.name, hp: e.hp, x: placed[0], y: placed[1], up: placed[3], mode: placed[3] >= 2 ? 'air' : 'floor', d: placed[2] }); }
  }
  // hazards: one respawn trigger linked to one marker each
  for (const hz of B.hazards) { const m = objs.length; objs.push({ k: 'rmark', x: hz.marker[0], y: hz.marker[1] }); objs.push({ k: 'hazard', h: hz.type, b: hz.box }); objs.push({ k: 'rtrig', b: [hz.box[0] - 1, hz.box[1], hz.box[2] + 1, hz.box[3] + 2], m }); }
  for (const [x, y] of B.anchors) objs.push({ k: 'hook', x, y });
  for (const b of B.breaks) objs.push({ k: 'brk', x: b.x, y: b.y, hits: b.hits, ...(b.gate ? { gate: b.gate } : {}) });
  for (const b of B.noClamber) objs.push({ k: 'noclamber', b });
  // camera: one box per open beat; clamp an axis only where the room (or open space) ends on that side
  const hw = VIEW.w / 2, hh = VIEW.h / 2, cams = [];
  const lockedUp = new Set(Object.values(gateInfo).filter(gi => gi.dir === 'top' && gi.lock).map(gi => gi.x));
  const fixArena = (B.type === 'boss' || B.type === 'arena') && arenaSeg;
  for (const k of B.open) {
    const [i, j] = k.split(',').map(Number); if (fixArena && j === 0 && i > arenaSeg.i0) continue;
    let x0 = i === 0 ? 0 : B.cb[i], x1 = i === B.nx - 1 ? W - 1 : B.cb[i + 1] - 1; const y0 = j === 0 ? 0 : B.rb[j], y1 = j === B.ny - 1 ? H - 1 : B.rb[j + 1] - 1;
    if (fixArena && j === 0) x1 = arenaSeg.i1 === B.nx - 1 ? W - 1 : B.cb[arenaSeg.i1 + 1] - 1;
    let ax0 = 1e9, ay0 = 1e9, ax1 = -1, ay1 = -1; for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (openCell(y * W + x)) { ax0 = Math.min(ax0, x); ax1 = Math.max(ax1, x); ay0 = Math.min(ay0, y); ay1 = Math.max(ay1, y); }
    if (ax1 < 0) continue;
    const L = !(i > 0 && B.open.has((i - 1) + ',' + j)) || (fixArena && j === 0), Rt = !(i < B.nx - 1 && B.open.has((i + 1) + ',' + j)) || (fixArena && j === 0);
    const down = j > 0 && B.vlinks.has(i + ',' + (j - 1)), up = B.vlinks.has(i + ',' + j);
    const cx = v => clamp(v, hw, Math.max(hw, W - hw)), cy = v => clamp(v, hh, Math.max(hh, H - hh)); const r1 = v => Math.round(v * 10) / 10;
    let cam = [L ? cx(ax0 - 1 + hw) : null, !down ? cy(ay0 - 1 + hh) : null, Rt ? cx(ax1 + 2 - hw) : null, !up ? cy(ay1 + 2 - hh) : null];
    if (cam[0] !== null && cam[2] !== null && cam[0] > cam[2]) cam[0] = cam[2] = cx((ax0 + ax1 + 1) / 2);
    if (cam[1] !== null && cam[3] !== null && cam[1] > cam[3]) cam[1] = cam[3] = cy((ay0 + ay1 + 1) / 2);
    if (fixArena && j === 0 && ax1 - ax0 + 1 <= VIEW.w * 1.3) { const c = [cx((ax0 + ax1 + 1) / 2), cy(ay0 - 1 + hh)]; cam = [c[0], c[1], c[0], c[1]]; }
    const pit = B.hazards.some(hz => hz.box[0] >= x0 && hz.box[0] <= x1 && hz.box[1] >= y0 && hz.box[1] <= y1);
    const box = { k: 'cam', b: [Math.max(0, ax0 - 1), Math.max(0, ay0 - 1), Math.min(W - 1, ax1 + 1), Math.min(H - 1, ay1 + 1)], cam: cam.map(v => v === null ? null : r1(v)) };
    if (down || pit) box.nd = 1; if (up && [...lockedUp].some(x => x >= x0 && x <= x1)) box.nu = 1;
    cams.push(box);
  }
  for (const v of B.vlinks.values()) { const c = clamp(v.sx + v.sw / 2, hw, Math.max(hw, W - hw)); cams.push({ k: 'cam', b: [v.sx - 1, v.fl, v.sx + v.sw, v.fu + 2], cam: [Math.round(c * 10) / 10, null, Math.round(c * 10) / 10, null], nd: 1 }); }
  objs.push(...cams);
  // measurements to compare with data/construction.json
  let solid = 0; for (const v of g.c) if (v === SOLID) solid++;
  let wallN = 0, wallNs = 0, tallN = 0, tallNs = 0;
  for (let x = 0; x < W; x++) for (const s of [-1, 1]) { const xn = x + s; if (xn < 0 || xn >= W) continue; let y0 = -1; for (let y = 0; y <= H; y++) { const on = y < H && g.c[y * W + x] === SOLID && openCell(y * W + xn) && g.c[y * W + xn] !== BREAK; if (on && y0 < 0) y0 = y; if (!on && y0 >= 0) { const h = y - y0; let n = 0; for (let yy = y0; yy < y; yy++) n += g.ns[yy * W + x]; wallN += h; wallNs += n; if (h >= 12) { tallN += h; tallNs += n; } y0 = -1; } } }
  const roofLen = B.roof.reduce((s, r) => s + r[1] - r[0] + 1, 0), roofOn = B.roof.reduce((s, r) => s + (r[3] ? r[1] - r[0] + 1 : 0), 0);
  const aprons = Object.values(gateInfo).filter(gi => (gi.dir === 'left' || gi.dir === 'right')).map(gi => { let n = 0; for (let k = t0(gi); k < W; k++) { const x = gi.X(k); if (x < 0 || x >= W || g.get(x, gi.fy) !== SOLID || g.get(x, gi.fy + 1) !== AIR) break; n++; } return n; });
  function t0(gi) { return gi.X ? B.t : 0; }
  const screens = W * H / (VIEW.w * VIEW.h);
  const dOf = k => { const o = objs.find(o => o.k === k); return o ? o.d : undefined; };
  const metrics = { type: B.type, screens: +screens.toFixed(2), beats: [B.nx, B.ny], openBeats: B.open.size, solidFrac: +(solid / (W * H)).toFixed(3), islandsPer1000Tiles: +(1000 * B.islands / (W * H)).toFixed(2),
    aprons, cameraBoxes: cams.length, cameraPerScreen: +(cams.length / screens).toFixed(2), noSlideWallShare: wallN ? +(wallNs / wallN).toFixed(2) : null, noSlideTallWallShare: tallN ? +(tallNs / tallN).toFixed(2) : null,
    roofShare: roofLen ? +(roofOn / roofLen).toFixed(2) : null, respawnMarkers: B.hazards.length, enemiesPerScreen: +(objs.filter(o => o.k === 'enemy').length / screens).toFixed(2),
    gates: room.gates.length, routeDistance: room.gates.length < 2 ? {} : Object.fromEntries(['bench', 'npc', 'item', 'token', 'lever'].map(k => [k, dOf(k)]).filter(e => e[1] !== undefined)) };
  return { objects: objs, route: routePts.map(p => p.map(([x, y]) => [x, y])), metrics };
}

function surfaces(B) {
  const { g } = B, W = g.W, H = g.H; const noSlide = [], climbable = [];
  for (let x = 0; x < W; x++) for (const s of [-1, 1]) { const xn = x + s; if (xn < 0 || xn >= W) continue; let y0 = -1, v0 = 0;
    for (let y = 0; y <= H; y++) { const on = y < H && g.c[y * W + x] === SOLID && (g.c[y * W + xn] === AIR || g.c[y * W + xn] === ANCHOR || g.c[y * W + xn] === SPIKE); const v = on ? g.ns[y * W + x] : -1;
      if (y0 >= 0 && v !== v0) { (v0 ? noSlide : climbable).push([x, y0, y - 1, s]); y0 = -1; } if (on && y0 < 0) { y0 = y; v0 = v; } } }
  return { noSlide, climbable: climbable.filter(f => f[2] - f[1] >= 2), roof: B.roof.filter(r => r[3]).map(r => [r[0], r[1], r[2]]), noClamber: B.noClamber };
}
function render(B) {
  const { g } = B; const rows = [];
  const mk = {}; for (const [c, x, y] of g.marks) mk[y * g.W + x] = c;
  for (const id in B.gateInfo) { const gi = B.gateInfo[id]; if (gi.dir === 'left' || gi.dir === 'right') mk[gi.y * g.W + gi.edgeX] = gi.dir === 'left' ? '<' : '>'; else if (gi.dir === 'top') mk[(g.H - 1) * g.W + gi.x] = '^'; else if (gi.dir === 'bot') mk[gi.x] = 'v'; }
  for (let y = g.H - 1; y >= 0; y--) { let s = ''; for (let x = 0; x < g.W; x++) { const k = y * g.W + x; const v = g.c[k]; s += mk[k] || (v === SOLID ? '#' : v === SPIKE ? 'x' : v === ANCHOR ? 'o' : v === SEAL ? 'S' : v === BREAK ? 'b' : v === LEVERGATE ? '|' : ' '); } rows.push(s); }
  return rows;
}

// ability set when each room first becomes reachable (replays the world's progression)
function abilityTimeline(world, start) {
  const adj = {}; for (const l of world.links) { (adj[l.a] = adj[l.a] || []).push(l); (adj[l.b] = adj[l.b] || []).push(l); }
  const have = new Set(start), at = {}; const steps = [...world.progression];
  const flood = () => { const s = [world.rooms.find(r => r.role === 'start').id], seen = new Set(s); while (s.length) { const r = s.pop(); if (!at[r]) at[r] = new Set(have); for (const l of adj[r] || []) { const o = l.a === r ? l.b : l.a; if (!seen.has(o) && (!l.lock || l.lock.every(a => have.has(a)))) { seen.add(o); s.push(o); } } } };
  flood(); for (const st of steps) { have.add(st.gain); flood(); }
  return at;
}

const med = a => { const s = a.filter(v => v !== undefined && v !== null && !Number.isNaN(v)).sort((p, q) => p - q); return s.length ? s[Math.floor(s.length / 2)] : null; };
function report(world) {
  const T = world.rooms.map(r => r.terrain).filter(Boolean), M = T.map(t => t.metrics);
  const typeN = {}; for (const m of M) typeN[m.type] = (typeN[m.type] || 0) + 1;
  const pct = (k, f) => { const n = M.filter(m => m.routeDistance[k] !== undefined).length; return n ? +(100 * M.filter(m => m.routeDistance[k] !== undefined && f(m.routeDistance[k])).length / n).toFixed(0) : null; };
  const rows = [
    ['solid fraction (median)', med(M.map(m => m.solidFrac)), GEO.perRoom.solidFrac[3]],
    ['side-gate apron tiles (median)', med(M.flatMap(m => m.aprons)), CON.gates.apronTiles.med],
    ['camera boxes per screen (median)', med(M.map(m => m.cameraPerScreen)), CON.camera.locksPerScreen.med],
    ['no-slide share of wall faces (median)', med(M.map(m => m.noSlideWallShare)), CON.terrain.wallFaceNonSliderShare.med],
    ['no-slide share of walls 12+ tall (median)', med(M.map(m => m.noSlideTallWallShare)), CON.terrain.tallWallNonSliderShare.med],
    ['roof share of ceilings (median)', med(M.map(m => m.roofShare)), CON.terrain.ceilingRoofShare.med],
    ['respawn markers per room (median) [1]', med(M.map(m => m.respawnMarkers)), CON.hazards.respawnMarkersPerRoom.med],
    ['enemies per screen (median) [1]', med(M.map(m => m.enemiesPerScreen)), CON.content.enemiesPerScreen.med],
    ['item pickup distance from route (median)', med(M.map(m => m.routeDistance.item)), CON.content.detourFromRoute.pickup.med],
    ['item pickups 8+ tiles off route (%)', pct('item', d => d >= 8), CON.content.detourFromRoute.pickup.tuckedAway8plusPct],
    ['bench distance from route (median)', med(M.map(m => m.routeDistance.bench)), CON.content.detourFromRoute.bench.med],
    ['NPC distance from route (median)', med(M.map(m => m.routeDistance.npc)), CON.content.detourFromRoute.npc.med],
    ['lever distance from route (median)', med(M.map(m => m.routeDistance.lever)), CON.content.detourFromRoute.lever.med],
  ];
  console.log('\nconstruction report: generated rooms vs the reference (data/construction.json)');
  console.log('room types: ' + Object.entries(typeN).map(([k, v]) => `${k} ${v}`).join(', '));
  for (const [k, a, b] of rows) console.log(`  ${k.padEnd(44)} ${String(a).padStart(6)}   reference ${b}`);
  console.log('  [1] counts come from the world file (generate.js hazards and enemies per room); terrain.js places them where the carved space allows (about 95% of hazards and enemies in the 20-seed test).');
  console.log('  Distances need two gates; in this kit item pickups go to dead ends, so they are measured from the gate instead.');
}

function main() {
  const wp = arg('world'); if (!wp) { console.error('usage: node terrain.js --world world.json [--config config.json] [--out out.json] [--room id] [--ascii] [--seed N] [--quiet] [--report] [--debug ability,...]'); process.exit(1); }
  const world = JSON.parse(fs.readFileSync(wp, 'utf8')); const cfg = arg('config') ? JSON.parse(fs.readFileSync(arg('config'), 'utf8')) : null;
  const zcfg = {}; if (cfg) for (const z of cfg.zones) zcfg[z.id] = z;
  const at = abilityTimeline(world, (cfg && cfg.startAbilities) || []);
  const seed0 = Number(arg('seed', world.seed || 1));
  const only = arg('room'); const quiet = arg('quiet'); let ok = 0, proven = 0, lockN = 0, seals = 0; const fails = [];
  const ratStats = { pools: 0, climbs: 0, rejected: 0, dropped: 0, caches: 0 }, priorLeaks = []; let resealed = 0; // RAT CITY PATCH
  for (const room of world.rooms) {
    if (only && room.id !== only) continue;
    const z = zcfg[room.zone] || {}; const bname = (typeof z.biome === 'string' && z.biome) || (z.biome && z.biome.preset) || ENV_TO_BIOME[room.env] || 'cavern'; // RAT CITY PATCH: biome.preset
    const biome = { ...BIOMES[bname], ...(typeof z.biome === 'object' ? z.biome : {}) };
    const have = at[room.id] || new Set(world.finalAbilities);
    let best = null, probs = null, bestSeed = 0;
    for (let a = 0; a < 40; a++) {
      const sd = hashStr(room.id) ^ (seed0 * 7919 + a * 104729); R = rng(sd);
      const B = buildRoom(room, { biome, have }); const p = validate(room, B, have);
      if (!best || p.length < probs.length) { best = B; probs = p; bestSeed = sd; } if (!p.length) break;
    }
    const leaky = best.locks.filter(L => !L.proven && L.kind !== 'seal').map(L => L.gate);
    if (leaky.length) { R = rng(bestSeed); const B = buildRoom(room, { biome, have, forceSeal: new Set(leaky) }); const p = validate(room, B, have); if (p.length <= probs.length) { best = B; probs = p; } }
    // RAT CITY PATCH: a lock must also hold against a player who comes back owning every ability that is earned before its key.
    const CHAIN = world.progression.filter(s => s.gates !== false && !String(s.gain).startsWith('token:')).map(s => s.gain);
    const prior = a => { const i = CHAIN.indexOf(a); return i < 0 ? [] : CHAIN.slice(0, i); };
    const lockLeaks = B => { const out = []; const open = room.gates.filter(g => !g.lock || !g.lock.length); const from = open.find(g => g.dir !== 'top') || open[0]; if (!from) return out;
      for (const L of B.locks) { if (L.kind === 'seal') continue; const gt = room.gates.find(g => g.id === L.gate); const without = search(room, B, new Set([...have, ...prior(L.ability)].filter(x => x !== L.ability)), false)(from.id)[gt.id]; const withA = search(room, B, new Set([...have, L.ability]), true)(from.id)[gt.id]; if (without || !withA) out.push(L.gate); } return out; };
    { const lk = lockLeaks(best); if (lk.length) { const fs2 = new Set([...leaky, ...lk]); let done = false;
        for (let a2 = 0; a2 < 60 && !done; a2++) { const sd2 = hashStr(room.id) ^ (seed0 * 7919 + a2 * 104729) ^ 0x9e3779b1; R = rng(sd2); const B = buildRoom(room, { biome, have, forceSeal: fs2 }); const p = validate(room, B, have); if (!p.length && !lockLeaks(B).length) { best = B; probs = p; bestSeed = sd2; resealed += lk.length; done = true; } }
        if (!done) priorLeaks.push(room.id + ':' + lk.join(',')); } }
    if (z.id) { R = rng(bestSeed ^ 0x2545f491); const gainOf = B => { const src = room.gates.filter(x => !(x.lock && x.lock.length)); const s0 = src.find(x => x.dir !== 'top') || src[0] || room.gates[0]; return new Set(search(room, B, have, false)(s0.id)._seen); };
      const rat = ratLayer(room, best, { flood: z.flood ?? 0.3, maxDepth: z.maxWaterDepth ?? 5, climbKinds: z.climbKinds || { wall: 'pipe', hang: 'chain' }, climbDensity: z.climbDensity, R: () => R(), validate: B => validate(room, B, have), lockLeaks, gain: gainOf });
      probs = validate(room, best, have); const lk = lockLeaks(best); if (lk.length) probs.push('rat layer leaves lock open: ' + lk.join(','));
      ratStats.pools += rat.pools.length; ratStats.climbs += rat.climbs.length; ratStats.rejected += rat.log.climbsRejectedByLock; ratStats.dropped += rat.log.poolsDropped; ratStats.caches += rat.climbs.filter(c => c.cache).length; }
    R = rng(bestSeed ^ 0x5bd1e995); const fur = furnish(room, best, have);
    room.terrain = { biome: bname, type: best.type, w: best.g.W, h: best.g.H, border: best.t, have: [...have], beats: { cols: best.cb, rows: best.rb, open: [...best.open] },
      gates: Object.fromEntries(Object.entries(best.gateInfo).map(([k, v]) => [k, { dir: v.dir, x: v.x, y: v.y }])), locks: best.locks, metrics: fur.metrics, problems: probs,
      rows: render(best), surfaces: surfaces(best), hazards: best.hazards, objects: fur.objects, route: fur.route };
    if (best.rat) { room.terrain.water = best.rat.pools.map(p => ({ top: p.top, x0: p.minX, x1: p.maxX, y0: p.minY, rows: poolRows(p, best.g.W) })); room.terrain.climbs = best.rat.climbs.map(c => ({ kind: c.kind, type: c.type, x: c.x, y0: c.y0, y1: c.y1, side: c.side || 0, opens: c.opens || 0 }));
      for (const c of best.rat.climbs) if (c.cache) room.terrain.objects.push({ k: 'cache', x: c.cache[0], y: c.cache[1], via: 'climb' }); }
    room.look = { biome: bname, ...biome.look, dark: room.dark };
    if (!probs.length) ok++; else fails.push(room.id + ': ' + probs.join('; '));
    for (const L of best.locks) { lockN++; if (L.proven) proven++; if (L.kind === 'seal') seals++; }
    if (arg('debug') && only) { const ab = new Set([...have, ...String(arg('debug')).split(',').filter(x => x && x !== 'true')]); const from = room.gates.find(g => !g.lock && g.dir !== 'top'); const hit = search(room, best, ab, true)(from.id); console.log('debug from', from.id, 'abilities', [...ab].join(','), JSON.stringify(Object.fromEntries(Object.entries(hit).filter(([k]) => k[0] !== '_')))); const rows = room.terrain.rows.map(r => r.split('')); for (const k of hit._seen) { const x = k % best.g.W, y = Math.floor(k / best.g.W); const r = best.g.H - 1 - y; if (rows[r] && rows[r][x] === ' ') rows[r][x] = '.'; } room.terrain.rows = rows.map(r => r.join('')); }
    if (arg('ascii') && (only || !quiet)) {
      console.log(`\n${room.id} [${room.role} / ${best.type}] ${best.g.W}x${best.g.H} beats ${best.nx}x${best.ny} biome=${bname} have={${[...have].join(',')}} ${JSON.stringify(fur.metrics)}`);
      for (const L of best.locks) console.log(`  lock ${L.gate}: ${L.ability} as ${L.kind}${L.width ? ' width ' + L.width : ''}${L.rise ? ' rise ' + L.rise : ''} proven=${L.proven}`);
      if (probs.length) console.log('  problems:', probs.join('; '));
      const rows = room.terrain.rows.map(r => r.split('')); const sym = { bench: 'B', npc: 'N', item: 'I', token: 'T', grant: 'G', enemy: 'E', rmark: 'R', boss: 'K', arena: 'A' };
      if (best.rat) { for (let k = 0; k < best.g.W * best.g.H; k++) if (best.rat.water[k]) { const x = k % best.g.W, y = (k / best.g.W) | 0; if (rows[best.g.H - 1 - y][x] === ' ') rows[best.g.H - 1 - y][x] = '~'; } for (const c of best.rat.climbs) for (let y = c.y0; y <= c.y1; y++) if (rows[best.g.H - 1 - y][c.x] === ' ' || rows[best.g.H - 1 - y][c.x] === '~') rows[best.g.H - 1 - y][c.x] = c.type === 'wall' ? '!' : ':'; }
      for (const o of room.terrain.objects) if ((sym[o.k] || o.k === 'cache') && rows[best.g.H - 1 - o.y] && rows[best.g.H - 1 - o.y][o.x] === ' ') rows[best.g.H - 1 - o.y][o.x] = sym[o.k] || 'C';
      console.log(rows.map(r => r.join('')).join('\n'));
    }
  }
  const o = arg('out'); if (o && o !== true) fs.writeFileSync(o, JSON.stringify(world, null, 1));
  if (!quiet || fails.length) { console.log(`terrain: ${ok}/${only ? 1 : world.rooms.length} rooms valid; locks proven ${proven}/${lockN} (${seals} as object seals)`); if (fails.length) console.log(fails.slice(0, 12).join('\n')); }
  if (!quiet) console.log(`rat layer: ${ratStats.pools} water pools (${ratStats.dropped} dropped to keep routes and locks intact), ${ratStats.climbs} climbables kept (${ratStats.rejected} rejected because they would open a lock), ${ratStats.caches} rat-only caches; ${resealed} locks turned into seals because an earlier ability could pass them${priorLeaks.length ? '; STILL LEAKING: ' + priorLeaks.join(' ') : ''}`);
  if (arg('report') && !only) report(world);
  if (fails.length) process.exitCode = 3;
}
if (require.main === module) main();
module.exports = { envelope, obstacleFor, buildRoom, validate, furnish, search, report };
