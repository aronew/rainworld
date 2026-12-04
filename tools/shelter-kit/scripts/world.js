// Build a whole world: a region graph joined by karma gates, one region.js run per region, gate rooms bound in
// pairs, per-side karma requirements, and a reachability report (how many clean cycles each region needs).
//   node scripts/world.js --config sample/world-config.json --dir world/ [--rooms 1]
// config: { seed, start: "AA", regions: [{ prefix: "AA", profile: "startOutskirts", rooms: 40, name: "..." }, ...],
//           links: [["AA","BB"], ...] (optional; generated when missing), requirements: {"AA>BB": 3, ...} (optional) }
'use strict';
const fs = require('fs'), path = require('path'), cp = require('child_process');
const { mulberry32, args } = require('./lib.js');
const M = require('../data/measured.json');
const A = args(process.argv.slice(2));
const C = JSON.parse(fs.readFileSync(A.config, 'utf8'));
const dir = A.dir || 'world'; fs.mkdirSync(dir, { recursive: true });
const R = mulberry32(C.seed || 1);
const wpick = obj => { const e = Object.entries(obj); const t = e.reduce((s, [, w]) => s + w, 0); let r = R() * t; for (const [k, w] of e) if ((r -= w) <= 0) return k; return e[e.length - 1][0]; };
const regs = C.regions.map(r => r.prefix); const start = C.start || regs[0];

// ---- 1. region graph (tree + extra links up to the measured gates-per-region mix) ----
let links = C.links;
if (!links) {
  links = []; const deg = Object.fromEntries(regs.map(r => [r, 0])); const want = Object.fromEntries(regs.map(r => [r, +wpick(M.gates.gatesPerRegionHist)]));
  const order = [start, ...regs.filter(r => r !== start).sort(() => R() - 0.5)];
  for (let i = 1; i < order.length; i++) { const cand = order.slice(0, i).filter(r => deg[r] < want[r]); const p = (cand.length ? cand : order.slice(0, i))[Math.floor(R() * (cand.length || i))]; links.push([p, order[i]]); deg[p]++; deg[order[i]]++; }
  for (let t = 0; t < 200; t++) { const a = regs[Math.floor(R() * regs.length)], b = regs[Math.floor(R() * regs.length)]; if (a === b || deg[a] >= want[a] || deg[b] >= want[b] || links.some(([x, y]) => (x === a && y === b) || (x === b && y === a))) continue; links.push([a, b]); deg[a]++; deg[b]++; }
}
// ---- 2. per-side karma requirements: sampled from the measured histogram; start region keeps one easy way out ----
const req = {}; for (const [a, b] of links) for (const [x, y] of [[a, b], [b, a]]) { const k = `${x}>${y}`; req[k] = C.requirements && C.requirements[k] != null ? C.requirements[k] : +wpick(M.gates.requirementHist); }
const outs = links.filter(([a, b]) => a === start || b === start).map(([a, b]) => a === start ? `${a}>${b}` : `${b}>${a}`);
if (outs.length && !outs.some(k => req[k] <= 2) && !(C.requirements)) req[outs[0]] = 1 + Math.floor(R() * 2);
// ---- 3. regions ----
const gatesOf = Object.fromEntries(regs.map(r => [r, links.filter(l => l.includes(r))]));
const region = {};
for (const rc of C.regions) {
  const file = path.join(dir, rc.prefix + '.json');
  const argv = [path.join(__dirname, 'region.js'), '--profile', rc.profile, '--prefix', rc.prefix, '--seed', String((C.seed || 1) * 100 + regs.indexOf(rc.prefix)), '--gates', String(gatesOf[rc.prefix].length), '--out', file, '--png', path.join(dir, rc.prefix + '_map.png')];
  if (rc.rooms) argv.push('--rooms', String(rc.rooms));
  const out = cp.execFileSync(process.execPath, argv, { encoding: 'utf8' }); console.log(rc.prefix, rc.profile, out.split('\n').find(l => l.startsWith('got')));
  region[rc.prefix] = JSON.parse(fs.readFileSync(file, 'utf8'));
}
// ---- 4. bind gate rooms in pairs ----
const used = Object.fromEntries(regs.map(r => [r, 0])); const gates = [];
for (const [a, b] of links) {
  const ga = Object.keys(region[a].rooms).filter(id => region[a].rooms[id].kind === 'gate')[used[a]++], gb = Object.keys(region[b].rooms).filter(id => region[b].rooms[id].kind === 'gate')[used[b]++];
  const ra = region[a].rooms[ga], rb = region[b].rooms[gb];
  ra.exits.find(e => e.to === 'OUTSIDE').to = `${b}:${gb}`; rb.exits.find(e => e.to === 'OUTSIDE').to = `${a}:${ga}`;
  ra.gate = { toRegion: b, pair: gb, requirementLeavingHere: req[`${a}>${b}`], requirementComingBack: req[`${b}>${a}`] };
  rb.gate = { toRegion: a, pair: ga, requirementLeavingHere: req[`${b}>${a}`], requirementComingBack: req[`${a}>${b}`] };
  gates.push({ a, b, gateA: ga, gateB: gb, aToB: req[`${a}>${b}`], bToA: req[`${b}>${a}`] });
}
for (const r of regs) fs.writeFileSync(path.join(dir, r + '.json'), JSON.stringify(region[r], null, 1));
// ---- 5. reachability: the karma needed to reach each region = smallest possible "highest gate on the way" ----
const need = { [start]: 1 }; const back = {};
const relax = (src, dst, from) => { let changed = true; while (changed) { changed = false; for (const [a, b] of links) for (const [x, y] of [[a, b], [b, a]]) { if (src[x] == null) continue; const v = Math.max(src[x], req[`${x}>${y}`]); if (src[y] == null || v < src[y]) { src[y] = v; changed = true; } } } };
relax(need);
for (const r of regs) { const d = { [r]: 1 }; relax(d); back[r] = d[start]; }
const table = regs.map(r => ({ region: r, profile: C.regions.find(x => x.prefix === r).profile, karmaToReach: need[r], cleanCyclesFromStart: need[r] - 1, karmaToReturnToStart: back[r], gates: gatesOf[r].length }));
const world = { seed: C.seed, start, regions: C.regions, gates, table, rule: M.gates.rule };
fs.writeFileSync(path.join(dir, 'world.json'), JSON.stringify(world, null, 1));
console.log('\nregion profile               karmaToReach  returnToStart  gates'); for (const t of table) console.log(t.region.padEnd(7), t.profile.padEnd(22), String(t.karmaToReach).padStart(6), String(t.karmaToReturnToStart).padStart(13), String(t.gates).padStart(7));
console.log('\ngates (requirement going a>b / b>a):'); for (const g of gates) console.log(`  ${g.a} <-> ${g.b}   ${g.aToB} / ${g.bToA}${g.aToB === g.bToA ? '  (symmetric)' : ''}`);
const sym = gates.filter(g => g.aToB === g.bToA).length / gates.length; console.log(`symmetric share ${sym.toFixed(2)} (measured ${M.gates.symmetricShare})`);
// ---- 6. optional: generate every room of every region ----
if (A.rooms) for (const r of regs) { const out = cp.execFileSync(process.execPath, [path.join(__dirname, 'room.js'), '--region', path.join(dir, r + '.json'), '--all', '--dir', path.join(dir, r + '_rooms'), ...(A.png ? ['--png', '1'] : [])], { encoding: 'utf8' }); console.log(r, out.split('\n').filter(l => /^got|not fully/.test(l)).join(' | ').slice(0, 220)); }
