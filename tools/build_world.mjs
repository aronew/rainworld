#!/usr/bin/env node
// Builds the world with the shelter-cycle kit (tools/shelter-kit) and packs it into the file the game loads (data/world.json).
//   node tools/build_world.mjs            regenerate everything from world/shelter.config.json + world/config.json
//   node tools/validate.cjs               then prove every room with the real rat; the poles it adds land in world/repairs.json
//   node tools/build_world.mjs            and are built into the world on the next run
// The city is six regions joined by karma gates. Every room is one or more whole screens, every connection is a pipe,
// shelters are one-exit leaf rooms, creatures live in dens, and the storm cycle decides how each room turns deadly.
import fs from 'node:fs'; import path from 'node:path'; import cp from 'node:child_process'; import { fileURLToPath } from 'node:url'; import { createRequire } from 'node:module';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const kit = path.join(root, 'tools/shelter-kit/scripts'), tmp = path.join(root, 'world/.shelter');
const cfg = JSON.parse(fs.readFileSync(path.join(root, 'world/shelter.config.json'), 'utf8'));
const zcfg = JSON.parse(fs.readFileSync(path.join(root, 'world/config.json'), 'utf8'));
const zc = Object.fromEntries(zcfg.zones.map(z => [z.id, z]));
const rle = s => { let o = '', i = 0; while (i < s.length) { let j = i; while (j < s.length && s[j] === s[i]) j++; o += (j - i > 1 ? (j - i) : '') + s[i]; i = j; } return o; };
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const hash = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const run = (script, args) => cp.execFileSync('node', [path.join(kit, script), ...args], { stdio: ['ignore', 'pipe', 'inherit'] }).toString();

// ---------- 1. the kit: region graph, then every room's tiles ----------
fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
fs.writeFileSync(path.join(tmp, 'config.json'), JSON.stringify({ seed: cfg.seed, start: cfg.start, regions: cfg.regions.map(r => ({ prefix: r.prefix, name: r.name, profile: r.profile, rooms: r.rooms })), links: cfg.links, requirements: cfg.requirements }));
console.log(run('world.js', ['--config', path.join(tmp, 'config.json'), '--dir', tmp]).split('\n').filter(l => /got|<->/.test(l)).join('\n'));
// rooms are generated in-process so that one the kit's own movement check rejects can be rolled again with another seed
process.argv.push('--jumpUp', String(cfg.jumpUp), '--jumpAcross', String(cfg.jumpAcross));
const { genRoom } = createRequire(import.meta.url)(path.join(kit, 'room.js')), MEAS = JSON.parse(fs.readFileSync(path.join(kit, '../data/measured.json'), 'utf8')), rerolled = [];
for (const r of cfg.regions) { const RG = JSON.parse(fs.readFileSync(path.join(tmp, r.prefix + '.json'), 'utf8')), P = MEAS.profiles[RG.profile], dir = path.join(tmp, r.prefix + '_rooms'); fs.mkdirSync(dir, { recursive: true });
  Object.keys(RG.rooms).forEach((id, n) => { const seed0 = (RG.seed * 131 + n * 977 + 17) >>> 0; let g = null; for (let k = 0; k < 40; k++) { g = genRoom(id, RG.rooms[id], P, (seed0 + k * 7919) >>> 0); if (g.meta.reachable) { if (k) rerolled.push(id); break; } }
    if (!g.meta.reachable) console.log('kit could not make', id, 'reachable:', g.meta.unreached.join(' '));
    const m = g.meta; fs.writeFileSync(path.join(dir, id + '.json'), JSON.stringify({ ...m, exits: m.exits.map(({ tiles, ...e }) => e), terrain: Buffer.from(g.T).toString('base64'), features: Buffer.from(new Uint8Array(g.F.buffer)).toString('base64') })); }); }
if (rerolled.length) console.log('rolled again for the kit\'s movement check:', rerolled.join(' '));
const REPAIRS = fs.existsSync(path.join(root, 'world/repairs.json')) ? JSON.parse(fs.readFileSync(path.join(root, 'world/repairs.json'), 'utf8')) : {};
const KW = JSON.parse(fs.readFileSync(path.join(tmp, 'world.json'), 'utf8'));

// ---------- 2. who lives where: the kit's spawn roles played by each district's own animals ----------
// slots: weak (fodder), mid, strong, apex, air, airStrong, water, waterStrong, trap (waits to drop or lunge)
const CAST = {
  veins: { weak: 'Drain Roach', mid: 'Sewer Centipede', strong: 'Snapjaw Crayfish', apex: 'Snapjaw Crayfish', air: 'Drain Bat', airStrong: 'Drain Bat', water: 'Gutter Leech', waterStrong: 'Gutter Leech', trap: 'Drain Bat' },
  overflow: { weak: 'Weir Frog', mid: 'Mitten Crab', strong: 'Water Snake', apex: 'Water Snake', air: 'Marsh Dragonfly', airStrong: 'Marsh Dragonfly', water: 'Pike Fry', waterStrong: 'Pike Fry', trap: 'Mitten Crab' },
  pump: { weak: 'Rust Shrew', mid: 'Pipe Spider', strong: 'Pump Viper', apex: 'Pump Viper', air: 'Soot Bat', airStrong: 'Soot Bat', water: 'Rust Shrew', waterStrong: 'Pump Viper', trap: 'Pipe Spider' },
  line: { weak: 'Wire Spider', mid: 'Rail Centipede', strong: 'Stray Kitten', apex: 'Tunnel Mink', air: 'Wire Spider', airStrong: 'Stray Kitten', water: 'Blind Catfish', waterStrong: 'Blind Catfish', trap: 'Wire Spider' },
  walls: { weak: 'House Centipede', mid: 'Wolf Spider', strong: 'Wall Weasel', apex: 'Alley Cat', air: 'Wolf Spider', airStrong: 'Wall Weasel', water: 'Cellar Snake', waterStrong: 'Cellar Snake', trap: 'Cellar Snake' },
  gardens: { weak: 'Garden Wasp', mid: 'Garden Adder', strong: 'Magpie', apex: 'Roof Cat', air: 'Rook', airStrong: 'Kestrel', water: 'Garden Adder', waterStrong: 'Garden Adder', trap: 'Garden Adder' },
};
const SLOT = { stalker: 'mid', eliteStalker: 'strong', apexStalker: 'apex', aerialHunter: 'airStrong', ambushHunter: 'strong', armoredCrawler: 'strong', ambushTrap: 'trap', swarmSwimmer: 'water', swarmCrawler: 'weak', apexSwimmer: 'waterStrong', territorialFlyer: 'air', neutralFaction: 'weak', passiveFauna: 'weak' };
const habitat = {}; for (const z of zcfg.zones) for (const e of z.roster) habitat[e.name] = e.habitat || 'ground';

// ---------- 3. rooms ----------
const AIR = 0, SOLID = 1, SLOPE = 2, PLATFORM = 3, MOUTH = 4, VPOLE = 1, HPOLE = 2, PIPE = 4, BACKWALL = 32;
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const out = { name: 'Rat City', seed: cfg.seed, start: null, tokenGate: zcfg.tokenGate, cycle: { min: 400, max: 800, warn: 60, shake: 12 },
  zones: cfg.regions.map(r => { const z = zc[r.zone]; return { id: z.id, prefix: r.prefix, name: z.name, tier: z.tier, requires: z.requires, grants: [], boss: null, roster: z.roster.map(e => ({ name: e.name, hp: e.hp, habitat: e.habitat || 'ground', contact: e.contact })), climbKinds: z.climbKinds, flood: z.flood }; }), rooms: {}, links: [], gates: KW.gates };
const zoneOf = Object.fromEntries(cfg.regions.map(r => [r.prefix, r.zone])), work = {};
let nPipes = 0, nShort = 0, nDen = 0, softGates = 0, nFixed = 0;
for (const reg of cfg.regions) {
  const RG = JSON.parse(fs.readFileSync(path.join(tmp, reg.prefix + '.json'), 'utf8')), zone = reg.zone;
  for (const [id, spec] of Object.entries(RG.rooms)) {
    const rj = JSON.parse(fs.readFileSync(path.join(tmp, reg.prefix + '_rooms', id + '.json'), 'utf8')), W = rj.w, H = rj.h, T = Buffer.from(rj.terrain, 'base64'), Fb = Buffer.from(rj.features, 'base64');
    const I = (x, y) => y * W + x, FX = new Uint8Array(W * H), F = k => Fb.readUInt16LE(k * 2) | FX[k], inb = (x, y) => x >= 0 && y >= 0 && x < W && y < H;
    { const fix = REPAIRS[id]; if (fix) { for (const [x, y0, y1] of fix.vp) for (let y = y0; y <= y1; y++) FX[I(x, y)] |= VPOLE; for (const [y, x0, x1] of fix.hp) for (let x = x0; x <= x1; x++) FX[I(x, y)] |= HPOLE; nFixed++; } }
    const denAt = new Set(rj.dens.map(d => I(...d.mouth)));
    const G = []; for (let y = 0; y < H; y++) { const row = []; for (let x = 0; x < W; x++) { const t = T[I(x, y)]; row.push(t === SOLID || t === SLOPE ? '#' : t === PLATFORM ? '=' : t === MOUTH && denAt.has(I(x, y)) ? '#' : ' '); } G.push(row); }
    const open = (x, y) => inb(x, y) && G[y][x] !== '#';
    // poles as runs
    const vp = [], hp = []; for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) if (F(I(x, y)) & VPOLE && open(x, y)) { let y1 = y; while (y1 + 1 < H && F(I(x, y1 + 1)) & VPOLE && open(x, y1 + 1)) y1++; vp.push([x, y, y1]); y = y1; }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (F(I(x, y)) & HPOLE && open(x, y) && !(F(I(x, y)) & VPOLE)) { let x1 = x; while (x1 + 1 < W && F(I(x1 + 1, y)) & HPOLE && open(x1 + 1, y) && !(F(I(x1 + 1, y)) & VPOLE)) x1++; hp.push([y, x, x1]); x = x1; }
    // pipes: room exits (mouth -> border, straight) and in-room shortcuts (mouth -> mouth through the rock)
    const pipes = [];
    for (const e of rj.exits) { const d = [Math.sign(e.border[0] - e.mouth[0]), Math.sign(e.border[1] - e.mouth[1])], outer = e.to.includes(':'); pipes.push({ k: 'exit', x: e.mouth[0], y: e.mouth[1], d, n: e.pipeLength, to: outer ? e.to.split(':')[1] : e.to, side: e.side, ...(outer ? { outer: true } : {}) }); nPipes++; }
    for (const s of rj.shortcuts) { const a = I(...s.a), b = I(...s.b), prev = new Map([[a, a]]), q = [a]; for (let h = 0; h < q.length && !prev.has(b); h++) { const c = q[h], x = c % W, y = (c / W) | 0; for (const [dx, dy] of N4) { const n = I(x + dx, y + dy); if (!inb(x + dx, y + dy) || prev.has(n) || !(F(n) & PIPE)) continue; prev.set(n, c); q.push(n); } }
      if (!prev.has(b)) continue; const p = []; for (let c = b; c !== a; c = prev.get(c)) p.push([c % W, (c / W) | 0]); p.push(s.a); p.reverse(); if (p.length < 3) continue;
      const k0 = pipes.length; pipes.push({ k: 'short', x: p[0][0], y: p[0][1], d: [p[1][0] - p[0][0], p[1][1] - p[0][1]], other: k0 + 1, path: p.flat() }, { k: 'short', x: p[p.length - 1][0], y: p[p.length - 1][1], d: [p[p.length - 2][0] - p[p.length - 1][0], p[p.length - 2][1] - p[p.length - 1][1]], other: k0 }); nShort++; }
    // dens: a burrow in the rock face; whatever lives there comes out of the open tile in front of it
    const dens = []; for (const d of rj.dens) { const [mx, my] = d.mouth; let dir = [Math.sign(d.end[0] - mx), Math.sign(d.end[1] - my)]; let front = null; for (const [dx, dy] of [[-dir[0], -dir[1]], ...N4]) if ((dx || dy) && open(mx + dx, my + dy) && T[I(mx + dx, my + dy)] !== MOUTH) { front = [mx + dx, my + dy]; dir = [-dx, -dy]; break; } if (!front) continue; dens.push({ i: d.den, x: mx, y: my, d: dir, fx: front[0], fy: front[1], spawn: d.spawn }); nDen++; }
    // water: every open tile under the water row, grouped into pools
    const pools = []; if (rj.water > 0) { const seen = new Uint8Array(W * H); for (let y0 = 0; y0 < rj.water; y0++) for (let x0 = 0; x0 < W; x0++) { if (seen[I(x0, y0)] || !open(x0, y0)) continue; const q = [I(x0, y0)]; seen[q[0]] = 1; const cells = []; for (let h = 0; h < q.length; h++) { const c = q[h], x = c % W, y = (c / W) | 0; cells.push([x, y]); for (const [dx, dy] of N4) { const nx = x + dx, ny = y + dy; if (ny >= rj.water || !open(nx, ny) || seen[I(nx, ny)]) continue; seen[I(nx, ny)] = 1; q.push(I(nx, ny)); } }
      if (cells.length < 2) continue; const rows = []; const by = new Map(); for (const [x, y] of cells) (by.get(y) || by.set(y, []).get(y)).push(x); for (const [y, xs] of by) { xs.sort((a, b) => a - b); let a = xs[0], p = a; for (let i = 1; i <= xs.length; i++) { if (xs[i] === p + 1) { p = xs[i]; continue; } rows.push([y, a, p]); a = p = xs[i]; } }
      const ys = cells.map(c => c[1]), xs = cells.map(c => c[0]); pools.push({ rows, top: Math.max(...ys), y0: Math.min(...ys), x0: Math.min(...xs), x1: Math.max(...xs) }); } }
    const room = { zone, kind: rj.kind, role: rj.kind === 'shelter' ? 'shelter' : rj.kind === 'gate' ? 'gate' : 'room', w: W, h: H, danger: (rj.danger || 'Rain').replace('(default)', ''), hops: spec.hopsToShelter, rect: { x: spec.map.x, y: spec.map.y, w: spec.map.w, h: spec.map.h }, level: rj.water > 0 ? rj.water : 0,
      rows: null, back: null, vp, hp, pipes, dens, water: pools, objects: [], gates: [], climbs: [], noSlide: [] };
    if (rj.kind === 'shelter') { room.bench = true; room.objects.push({ k: 'bench', x: rj.sleepSpot[0], y: rj.sleepSpot[1] }); }
    if (rj.kind === 'gate') { // the karma door: whichever of the two door lines stands between the district and the way out of it
      const cy = Math.floor(H / 2), y0 = cy - 4, y1 = cy + 4, inner = pipes.find(p => !p.outer), outer = pipes.find(p => p.outer), g = spec.gate;
      const side = (p, wall) => { const seen = new Set([I(p.x, p.y)]), q = [[p.x, p.y]]; for (let h = 0; h < q.length; h++) { const [x, y] = q[h]; for (const [dx, dy] of N4) { const nx = x + dx, ny = y + dy; if (!open(nx, ny) || nx === wall || seen.has(I(nx, ny))) continue; seen.add(I(nx, ny)); q.push([nx, ny]); } } return seen; };
      let door = null; for (const dx of (outer.x < W / 2 ? rj.doors : [...rj.doors].reverse())) { if (!side(inner, dx).has(I(outer.x, outer.y))) { door = dx; break; } }
      room.gate = { to: zoneOf[g.toRegion], pair: g.pair, req: g.requirementLeavingHere, y0, y1, door, frame: rj.doors.find(d => d !== door), out: door == null ? 0 : Math.sign(outer.x - door) || 1 };
      if (door != null) for (let y = y0; y <= y1; y++) G[y][door] = 'K'; else softGates++; }
    room.rows = []; room.back = []; for (let y = H - 1; y >= 0; y--) { room.rows.push(rle(G[y].join(''))); let s = ''; for (let x = 0; x < W; x++) s += F(I(x, y)) & BACKWALL ? '.' : ' '; room.back.push(rle(s)); }
    out.rooms[id] = room; work[id] = { G, open, W, H, I, T, level: room.level, reg: reg.prefix, spec };
  }
}
// pair the pipes: an exit lands at the mouth of the pipe that leads back
for (const [id, r] of Object.entries(out.rooms)) for (const p of r.pipes) { if (p.k !== 'exit') continue; const B = out.rooms[p.to]; if (!B) throw new Error(`${id}: exit to missing room ${p.to}`); const back = B.pipes.filter(q => q.k === 'exit' && q.to === id); if (back.length !== 1) throw new Error(`${id} -> ${p.to}: ${back.length} return pipes`); if (id < p.to) out.links.push({ a: id, b: p.to, gate: !!p.outer }); }

// ---------- 4. things placed by hand rules: shrines, seeds, traders, caches, creatures ----------
// a spot: open dry floor with rock under five tiles and three tiles of headroom, away from every pipe mouth
function spots(id) { const w = work[id], r = out.rooms[id], res = []; const rock = (x, y) => w.G[y] && w.G[y][x] === '#';
  for (let y = 2; y < w.H - 4; y++) for (let x = 4; x < w.W - 4; x++) { if (y < w.level) continue; let ok = true; for (let dx = -2; dx <= 2 && ok; dx++) { if (!rock(x + dx, y - 1)) ok = false; for (let dy = 0; dy < 3 && ok; dy++) if (w.G[y + dy][x + dx] !== ' ') ok = false; } if (!ok) continue;
    let dm = 1e9; for (const p of r.pipes) dm = Math.min(dm, Math.abs(p.x - x) + Math.abs(p.y - y)); for (const d of r.dens) dm = Math.min(dm, Math.abs(d.x - x) + Math.abs(d.y - y) + 2); if (dm < 7) continue; res.push({ x, y, dm }); }
  return res.sort((a, b) => b.dm - a.dm); }
const adj = {}; for (const l of out.links) { (adj[l.a] = adj[l.a] || []).push(l.b); (adj[l.b] = adj[l.b] || []).push(l.a); }
const dist = from => { const d = { [from]: 0 }, q = [from]; for (let h = 0; h < q.length; h++) for (const n of adj[q[h]] || []) if (d[n] == null) { d[n] = d[q[h]] + 1; q.push(n); } return d; };
const startShelter = Object.keys(out.rooms).filter(id => out.rooms[id].kind === 'shelter' && work[id].reg === cfg.start).sort()[0]; out.start = startShelter;
const D0 = dist(startShelter), used = new Set();
const GRANT_NAMES = { doublejump: { via: 'shrine', name: 'the Coil Shrine' } };
const place = (id, o, minGap = 0) => { const r = out.rooms[id]; const s = spots(id).find(s => !r.objects.some(q => q.x != null && Math.abs(q.x - s.x) < minGap + 6 && Math.abs(q.y - s.y) < 4)); if (!s) return false; r.objects.push({ ...o, x: s.x, y: s.y }); return true; };
for (const reg of cfg.regions) { const zone = reg.zone, z = zc[zone], oz = out.zones.find(q => q.id === zone), R = rng(hash('place' + zone + cfg.seed));
  const ids = Object.keys(out.rooms).filter(id => work[id].reg === reg.prefix && out.rooms[id].kind === 'room'), deep = [...ids].sort((a, b) => (D0[b] - D0[a]) || (a < b ? -1 : 1)), leafFirst = [...deep].sort((a, b) => ((adj[a].length === 1 ? 0 : 1) - (adj[b].length === 1 ? 0 : 1)) || (D0[b] - D0[a]));
  const take = (list, o, role) => { for (const id of list) { if (used.has(id)) continue; if (place(id, o)) { used.add(id); out.rooms[id].role = role; return id; } } return null; };
  // the district's gifts sit deep, each in its own quiet room
  for (const g0 of [].concat(z.grants || [])) { const g = typeof g0 === 'string' ? { ability: g0 } : { ...g0 }; if (g.via === 'boss' || !g.via) Object.assign(g, GRANT_NAMES[g.ability] || { via: 'shrine', name: 'a shrine' });
    const id = take(g.gates === false ? deep.slice(Math.floor(deep.length * 0.25)) : leafFirst, { k: 'grant', ability: g.ability, via: g.via, name: g.name }, 'shrine'); if (!id) throw new Error('no room for ' + g.ability); oz.grants.push({ ability: g.ability, via: g.via, room: id, name: g.name, gates: g.gates !== false }); }
  if (zcfg.tokenGate.from.includes(zone)) { const id = take(deep.slice(Math.floor(deep.length * 0.15)), { k: 'token', token: 'token:' + zone }, 'shrine'); if (!id) throw new Error('no room for the seed of ' + zone); oz.token = id; }
  // a trader beside a shelter, and caches tucked into the corners of a third of the rooms
  const nearShelter = ids.filter(id => out.rooms[id].hops === 1 && !used.has(id)).sort(); if (nearShelter.length) { const id = take(nearShelter, { k: 'npc' }, 'shop'); if (id) oz.shop = id; }
  for (const id of ids) { if (R() < 0.38) place(id, { k: R() < 0.3 ? 'cache' : 'item' }, 4); }
  // creatures, den by den
  const C = CAST[zone];
  for (const id of ids) { const r = out.rooms[id], quiet = used.has(id); let n = 0;
    const cast = (role, wet) => { if (!role || role === 'none') return null; let name = C[SLOT[role] || 'weak']; if (habitat[name] === 'water' && !wet) name = C.weak; return name; };
    for (const d of r.dens) { if (!d.spawn) continue; const wet = r.water.some(p => p.x1 - p.x0 >= 5 && p.top - p.y0 >= 1);
      if (d.spawn.role === 'lineage') { const line = d.spawn.lineage.map(s => ({ name: cast(s.role, wet), advance: s.advance })); if (line.every(s => !s.name)) continue; d.line = line; }
      else { const name = cast(d.spawn.role, wet); if (!name) continue; d.name = name; d.count = Math.max(1, Math.min(/swarm/.test(d.spawn.role) ? 3 : 2, d.spawn.count || 1)); }
      if (quiet) { delete d.line; delete d.name; } n++; delete d.spawn; }
  }
}
// trim what the game does not read, then write
for (const r of Object.values(out.rooms)) for (const d of r.dens) delete d.spawn;
const stats = { rooms: Object.keys(out.rooms).length, screens: Object.values(work).reduce((s, w) => s + w.spec.screens[0] * w.spec.screens[1], 0), exits: nPipes, shortcuts: nShort, dens: nDen, softGates, roomsWithAddedPoles: nFixed, shelters: Object.values(out.rooms).filter(r => r.kind === 'shelter').length };
fs.writeFileSync(path.join(root, 'data/world.json'), JSON.stringify(out));
console.log(JSON.stringify(stats), `start ${out.start}; data/world.json ${(fs.statSync(path.join(root, 'data/world.json')).size / 1024).toFixed(0)} KB`);
for (const z of out.zones) console.log(z.id.padEnd(9), 'grants', z.grants.map(g => `${g.ability}@${g.room}`).join(' ') || '-', '| seed', z.token || '-', '| trader', z.shop || '-');
