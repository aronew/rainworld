#!/usr/bin/env node
// Packs world/world_terrain.json into the compact file the game loads (data/world.json).
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const W = JSON.parse(fs.readFileSync(path.join(root, 'world/world_terrain.json'), 'utf8'));
const cfg = JSON.parse(fs.readFileSync(path.join(root, 'world/config.json'), 'utf8'));
const zc = Object.fromEntries(cfg.zones.map(z => [z.id, z]));
const rle = s => { let o = '', i = 0; while (i < s.length) { let j = i; while (j < s.length && s[j] === s[i]) j++; o += (j - i > 1 ? (j - i) : '') + s[i]; i = j; } return o; };
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const hash = s => { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; };
const out = { name: 'Rat City', seed: W.seed, start: W.rooms.find(r => r.role === 'start').id, tokenGate: cfg.tokenGate, progression: W.progression,
  zones: W.zones.map(z => ({ id: z.id, name: z.name, tier: z.tier, requires: z.requires, grants: z.grants, boss: z.boss, roster: zc[z.id].roster.map(e => ({ name: e.name, hp: e.hp, habitat: e.habitat || 'ground', contact: e.contact })), climbKinds: zc[z.id].climbKinds, flood: zc[z.id].flood })), rooms: {} };
// Hand edits on top of the generated terrain. The grapple gaps were cut 15-16 wide, which a running double jump with an air dash clears
// (about 19.4 tiles of reach, measured in game); each is widened to 22 by cutting back the near bank, with a second hook over the new span.
//   clear: [x0, x1, y0, y1] rock removed   spikes: [x0, x1, y] pit floor   hooks: [x, y] added   rmark: respawn marker moved   (y up from the bottom)
const EDITS = {
  line_20: { gate: 'right1', width: 22, clear: [[220, 225, 2, 5]], spikes: [[220, 225, 1]], hooks: [[227, 11]], rmark: [217, 7] },
  line_25: { gate: 'right1', width: 22, clear: [[128, 134, 28, 31]], spikes: [[128, 134, 27]], hooks: [[135, 37]], rmark: [125, 33] },
  walls_26: { gate: 'left1', width: 22, clear: [[21, 26, 3, 7]], spikes: [[21, 26, 2]], hooks: [[20, 13]], rmark: [28, 9] },
};
for (const r of W.rooms) { const E = EDITS[r.id]; if (!E) continue; const t = r.terrain, G = t.rows.map(s => s.split('')), put = (x, y, c) => { G[t.h - 1 - y][x] = c; };
  for (const [x0, x1, y0, y1] of E.clear) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) put(x, y, ' ');
  for (const [x0, x1, y] of E.spikes) for (let x = x0; x <= x1; x++) put(x, y, 'x');
  const L = t.locks.find(l => l.gate === E.gate && l.kind === 'gap'); L.width = E.width; L.anchors = [L.anchor, ...E.hooks];
  for (const [x, y] of E.hooks) { put(x, y, 'o'); t.objects.push({ k: 'hook', x, y }); }
  const m = t.objects.find(o => o.k === 'rmark' && Math.abs(o.x - L.anchor[0]) < 16 && Math.abs(o.y - L.anchor[1]) < 8); if (m) [m.x, m.y] = E.rmark;
  t.rows = G.map(a => a.join('')); }
let moved = 0, swapped = 0;
for (const r of W.rooms) {
  const t = r.terrain, R = rng(hash(r.id)); const roster = zc[r.zone].roster, hab = Object.fromEntries(roster.map(e => [e.name, e.habitat || 'ground']));
  const land = roster.filter(e => !e.habitat), pools = (t.water || []).filter(p => p.x1 - p.x0 >= 5);
  const objects = [];
  for (const o of t.objects) {
    if (o.k === 'cam' || o.k === 'rtrig') continue;
    if (o.k === 'enemy') {
      const h = hab[o.name];
      if (h === 'water') { if (pools.length) { const p = pools[Math.floor(R() * pools.length)]; o.x = p.x0 + 1 + Math.floor(R() * Math.max(1, p.x1 - p.x0 - 1)); o.y = p.top; o.mode = 'water'; moved++; } else { const e = land[Math.floor(R() * land.length)]; o.name = e.name; o.hp = e.hp; swapped++; } }
      else if (h === 'air') o.mode = 'air'; else o.mode = 'floor';
    }
    objects.push(o);
  }
  out.rooms[r.id] = { zone: r.zone, role: r.role, rect: r.rect, w: t.w, h: t.h, dark: r.dark, bench: r.bench, type: t.type, have: t.have, rows: t.rows.map(rle),
    gates: r.gates.map(g => ({ id: g.id, dir: g.dir, to: g.to, entry: g.entry, lock: g.lock, object: g.object, x: t.gates[g.id].x, y: t.gates[g.id].y })),
    locks: t.locks, noSlide: t.surfaces.noSlide, objects, water: t.water || [], climbs: t.climbs || [], hazards: t.hazards, waves: r.waves, boss: r.boss, token: r.token, grant: r.grant, beats: t.beats };
}
out.links = W.links.map(l => ({ a: l.a, b: l.b, lock: l.lock, kind: l.kind }));
fs.writeFileSync(path.join(root, 'data/world.json'), JSON.stringify(out));
console.log(`data/world.json: ${Object.keys(out.rooms).length} rooms, ${(fs.statSync(path.join(root, 'data/world.json')).size / 1024).toFixed(0)} KB; water enemies moved into pools ${moved}, swapped for land enemies ${swapped}`);
