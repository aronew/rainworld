#!/usr/bin/env node
// Tries many seeds and scores each generated graph: districts must stack bottom-to-top
// (the rat climbs toward higher ground) and the graph stats should sit near the reference targets.
'use strict';
const { execFileSync } = require('child_process'); const fs = require('fs'), path = require('path'), os = require('os');
const gen = path.join(__dirname, '..', 'tools', 'room-kit', 'scripts', 'generate.js'), cfg = path.join(__dirname, 'config.json');
const tmp = path.join(os.tmpdir(), 'ratcity_seed.json'); const N = Number(process.argv[2] || 120); const out = [];
const order = ['veins', 'overflow', 'pump', 'line', 'walls', 'gardens'];
for (let seed = 1; seed <= N; seed++) {
  try { execFileSync('node', [gen, '--config', cfg, '--seed', String(seed), '--out', tmp, '--quiet'], { stdio: 'pipe' }); } catch (e) { continue; }
  const w = JSON.parse(fs.readFileSync(tmp, 'utf8')); if (w.seed !== seed) continue; // only first-try seeds, so the seed is reproducible as given
  const cy = {}; for (const z of order) { const rs = w.rooms.filter(r => r.zone === z && r.rect); cy[z] = rs.reduce((s, r) => s + (r.rect.y + r.rect.h / 2) * r.rect.w * r.rect.h, 0) / rs.reduce((s, r) => s + r.rect.w * r.rect.h, 0); }
  let mono = 0; for (let i = 1; i < order.length; i++) if (cy[order[i]] < cy[order[i - 1]] - 0.5) mono++; // y grows downward: higher zone = smaller y
  const rise = cy.veins - cy.gardens; const s = w.stats;
  const xs = w.rooms.filter(r => r.rect).map(r => r.rect); const width = Math.max(...xs.map(r => r.x + r.w)) - Math.min(...xs.map(r => r.x)), height = Math.max(...xs.map(r => r.y + r.h)) - Math.min(...xs.map(r => r.y));
  const far = (s.benchDistance['4'] || 0) + (s.benchDistance['5'] || 0) + (s.benchDistance.none || 0);
  const grantsOk = w.zones.every(z => z.grants.every(g => g.room));
  const score = mono * 10 + rise * 0.4 - Math.abs(s.loopsPerRoom - 0.207) * 60 - Math.abs(s.deadEndShare - 0.289) * 40 - far * 3 - Math.max(0, w.rooms.length - 200) * 5 - Math.abs(width / height - 1.3) * 3;
  out.push({ seed, score: +score.toFixed(2), mono, rise: +rise.toFixed(1), rooms: w.rooms.length, loops: s.loopsPerRoom, dead: s.deadEndShare, locked: s.lockedLinks, shortcuts: s.shortcuts, lever: s.leverGates, brk: s.breakableWalls, tok: s.tokenGateLinks, wh: width + 'x' + height, grantsOk });
}
out.sort((a, b) => b.score - a.score); console.table(out.slice(0, 12));
