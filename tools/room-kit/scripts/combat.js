#!/usr/bin/env node
// Hits-to-kill / HP calibration calculator using measured needle damage and damage-scaling tables.
//   node combat.js --hp 30 [--scaling 1,0.8,0.75,0.6,0.6 | none | early125 | flat80 | early140 | early150 | late70 | steep]
//   node combat.js --enemy "Bone Goomba Large"           (lookup in data/enemies.json)
//   node combat.js --target-hits 5 --level 1             (HP range that dies in exactly N hits at level L)
//   node combat.js --config ../sample/config.json         (roster audit for a generator config)
// Assumption (not verified in code): applied damage = round(needle * levelMult), hits = ceil(hp / applied).
'use strict';
const fs = require('fs'), path = require('path');
const NEEDLE = [5, 9, 13, 17, 21];                       // PlayerData.nailDamage by nailUpgrades 0..4 (decoded)
const SCALING_PRESETS = {                                 // most common HealthManager.damageScaling rows (enemy types using it)
  none: [1, 1, 1, 1, 1],                                  // 59
  early125: [1.25, 1, 1, 1, 1],                           // 25  (early enemies die faster at needle 1)
  flat80: [1, 0.8, 0.8, 0.8, 0.8],                        // 13  (keeps hits-to-kill from collapsing)
  early140: [1.4, 1.2, 1, 1, 1],                          // 11
  early150: [1.5, 1.2, 1, 1, 1],                          // 9
  late70: [1, 0.9, 0.9, 0.7, 0.7],                        // 8
  steep: [1, 0.8, 0.75, 0.6, 0.6],                        // e.g. large early-zone enemies
};
const argv = process.argv.slice(2); const arg = (k, d) => { const i = argv.indexOf('--' + k); return i < 0 ? d : argv[i + 1]; };
const applied = (lvl, sc) => Math.max(1, Math.round(NEEDLE[lvl] * sc[lvl]));
const hits = (hp, sc) => NEEDLE.map((_, l) => Math.ceil(hp / applied(l, sc)));
const parseSc = s => !s ? SCALING_PRESETS.none : SCALING_PRESETS[s] || s.split(',').map(Number);
const row = (name, hp, sc) => `${name.padEnd(28)} hp ${String(hp).padStart(5)}  hits @needle1..5: ${hits(hp, sc).map(h => String(h).padStart(3)).join(' ')}`;

if (arg('enemy')) {
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'enemies.json'), 'utf8'));
  const q = arg('enemy').toLowerCase(); const m = data.filter(e => e.name.toLowerCase().includes(q));
  if (!m.length) { console.error('no enemy matches', q); process.exit(1); }
  for (const e of m.slice(0, 20)) { const sc = e.damageScaling ? [1, 2, 3, 4, 5].map(i => e.damageScaling['Level' + i + 'Mult']) : SCALING_PRESETS.none; console.log(row(e.name, e.hp, sc), ` shards ${e.shellShards} rosaries s/m/l ${e.rosaries.small}/${e.rosaries.medium}/${e.rosaries.large} contact ${e.contactDamage ?? '-'} scaling ${sc.join(',')}`); }
} else if (arg('hp')) {
  console.log(row('custom', Number(arg('hp')), parseSc(arg('scaling'))));
} else if (arg('target-hits')) {
  const n = Number(arg('target-hits')), l = Number(arg('level', 1)) - 1, sc = parseSc(arg('scaling'));
  const d = applied(l, sc); console.log(`needle level ${l + 1}: applied damage ${d}; HP range for exactly ${n} hits = ${(n - 1) * d + 1}..${n * d}`);
} else if (arg('config')) {
  const cfg = JSON.parse(fs.readFileSync(arg('config'), 'utf8'));
  for (const z of cfg.zones) {
    console.log(`\n[${z.id}] tier ${z.tier ?? 0}  (player expected at needle level ~${Math.min(5, (z.tier ?? 0) + 1)})`);
    for (const e of z.roster || []) console.log('  ' + row(e.name, e.hp, parseSc(e.scaling)));
    if (z.boss) console.log('  ' + row('BOSS ' + z.boss.name, z.boss.hp, parseSc(z.boss.scaling || 'none')));
  }
  console.log('\nreference: regular enemies hp p25/median/p75 = 21/40/55; bosses 360..1800 (data/enemies.json)');
} else { console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(1, 7).join('\n')); }
