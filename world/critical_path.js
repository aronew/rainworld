#!/usr/bin/env node
// Critical path check: replays the progression on the room graph, room by room.
// For every step it walks the shortest unlocked route from where the rat is to the room that holds the next
// gain, then checks that the whole world is reachable at the end. Exits non-zero on any soft lock.
'use strict';
const fs = require('fs'), path = require('path');
const world = JSON.parse(fs.readFileSync(process.argv[2] || path.join(__dirname, 'world_terrain.json'), 'utf8'));
const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
const rooms = new Map(world.rooms.map(r => [r.id, r])); const zname = Object.fromEntries(cfg.zones.map(z => [z.id, z.name]));
const have = new Set(cfg.startAbilities || []);
const pathTo = (from, to) => { const prev = new Map([[from, null]]); const q = [from]; for (let i = 0; i < q.length; i++) { const r = rooms.get(q[i]); if (r.id === to) break; for (const g of r.gates) if (!prev.has(g.to) && (!g.lock || g.lock.every(a => have.has(a)))) { prev.set(g.to, r.id); q.push(g.to); } } if (!prev.has(to)) return null; const p = []; for (let c = to; c; c = prev.get(c)) p.push(c); return p.reverse(); };
const reach = from => { const seen = new Set([from]); const q = [from]; for (let i = 0; i < q.length; i++) for (const g of rooms.get(q[i]).gates) if (!seen.has(g.to) && (!g.lock || g.lock.every(a => have.has(a)))) { seen.add(g.to); q.push(g.to); } return seen; };
let at = world.rooms.find(r => r.role === 'start').id, ok = true, total = 0; const legs = [];
const zonesOf = p => { const z = []; for (const id of p) { const n = zname[rooms.get(id).zone]; if (z[z.length - 1] !== n) z.push(n); } return z.join(' -> '); };
const targets = world.progression.map(s => ({ room: s.in, gain: s.gain, how: s.collect ? 'Seed shrine' : s.defeat ? 'defeat ' + s.defeat : `${s.via} ${s.from || ''}`.trim(), gates: s.gates !== false }));
const finalBoss = world.zones.find(z => z.id === cfg.tokenGate.zone).boss; targets.push({ room: finalBoss.room, gain: 'ending', how: 'defeat ' + finalBoss.name, gates: true });
for (const t of targets) {
  const before = reach(at).size; const p = pathTo(at, t.room);
  if (!p) { console.log(`SOFT LOCK: cannot reach ${t.room} (${t.gain}) from ${at} with {${[...have].join(', ')}}`); ok = false; break; }
  total += p.length - 1; legs.push({ step: legs.length + 1, from: at, to: t.room, rooms: p.length - 1, via: zonesOf(p), gain: t.gain, how: t.how, gates: t.gates, reachableBefore: before, path: p });
  have.add(t.gain); at = t.room;
}
const all = reach(world.rooms.find(r => r.role === 'start').id);
for (const L of legs) console.log(`${String(L.step).padStart(2)}. ${L.from} -> ${L.to}  (${L.rooms} rooms; ${L.via})  ${L.how} -> ${L.gain}${L.gates ? '' : ' [combat only]'}  [${L.reachableBefore} rooms open before]`);
console.log(`critical path: ${total} room transitions; ${all.size}/${world.rooms.length} rooms reachable at the end; ${ok && all.size === world.rooms.length ? 'NO SOFT LOCKS' : 'FAILED'}`);
fs.writeFileSync(path.join(__dirname, 'critical_path.json'), JSON.stringify({ legs, total, reachable: all.size, rooms: world.rooms.length }, null, 1));
if (!ok || all.size !== world.rooms.length) process.exit(2);
