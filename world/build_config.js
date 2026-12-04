#!/usr/bin/env node
// Writes world/config.json for the metroidvania-room-kit generator.
// Six districts stacked bottom-to-top: the rat climbs out of a slowly flooding city.
'use strict';
const fs = require('fs'), path = require('path');
const e = (name, hp, weight, extra = {}) => ({ name, hp, weight, contact: 1, shellShards: Math.max(1, Math.round(hp / 10)), rosaries: [hp >= 30 ? Math.round(hp / 8) : 0, hp >= 60 ? 2 : 0, 0], ...extra });

const cfg = {
  name: 'Rat City: a rat climbing out of a slowly flooding city (6 districts, ~200 rooms)',
  seed: 1,
  start: 'veins',
  // jump, walk, swim, climb and all melee are base verbs, not gate abilities, so they are not listed here
  startAbilities: [],
  note: 'Abilities that open gates, in order: dash (dash/run) -> walljump -> doublejump -> grapple. Bow and spell are combat finds (gates:false). Every name is original.',
  tuning: { loopsPerRoom: 0.215, pickupShare: 0.32, lockLoopShare: 0.4 },
  zones: [
    {
      id: 'veins', name: 'The Brick Veins', glyph: 'v', tier: 0, rooms: 30, env: 'WetBrick',
      biome: { preset: 'cavern', solidFrac: 0.62, islandsPer1000Tiles: 0.35 },
      links: ['overflow', 'pump'], requires: [],
      roomTileQuantiles: { width: [40, 57, 80, 110, 150, 200, 250], height: [16, 20, 24, 30, 51, 60, 84] },
      grants: [{ ability: 'dash', via: 'shrine', name: 'the Scurry Shrine' }],
      darkShare: 0.25, hazards: { SPIKES: 1 }, flood: 0.55, maxWaterDepth: 3, climbKinds: { wall: 'pipe', hang: 'chain' },
      roster: [e('Drain Roach', 10, 4), e('Gutter Leech', 14, 2, { habitat: 'water' }), e('Sewer Centipede', 22, 3), e('Drain Bat', 12, 2, { habitat: 'air' }), e('Snapjaw Crayfish', 30, 1)],
      boss: { name: 'Old Pale, the Sewer Gator', hp: 450, contact: 1, phases: 2 },
    },
    {
      id: 'overflow', name: 'The Overflow Works', glyph: 'o', tier: 1, rooms: 34, env: 'FloodMetal',
      biome: { preset: 'waterworks', solidFrac: 0.6, islandsPer1000Tiles: 0.2 },
      links: ['veins', 'pump', 'line'], requires: ['dash'], direction: 'right',
      grants: [{ ability: 'walljump', via: 'pickup', name: 'the Burr Claws' }, { ability: 'bow', via: 'npc', name: 'Old Needle the fletcher', gates: false }],
      darkShare: 0.2, hazards: { SPIKES: 2, ZAP: 1 }, flood: 0.85, maxWaterDepth: 6, climbKinds: { wall: 'pipe', hang: 'chain' },
      roster: [e('Weir Frog', 24, 3), e('Mitten Crab', 36, 3), e('Marsh Dragonfly', 20, 2, { habitat: 'air' }), e('Pike Fry', 28, 2, { habitat: 'water' }), e('Water Snake', 45, 1)],
      boss: { name: 'The Heron of the Weir', hp: 700, contact: 2, phases: 2 },
    },
    {
      id: 'pump', name: 'The Deep Pump', glyph: 'p', tier: 2, rooms: 28, env: 'RustIron',
      biome: { preset: 'dream', solidFrac: 0.58 },
      links: ['overflow', 'veins', 'line'], requires: ['walljump'], direction: 'top',
      roomTileQuantiles: { width: [29, 36, 45, 57, 80, 100, 150], height: [28, 45, 60, 84, 110, 112, 112] },
      maxCells: [3, 4], dirWeights: { left: 300, right: 300, top: 420, bot: 300 },
      grants: [{ ability: 'doublejump', via: 'boss' }],
      darkShare: 0.45, hazards: { SPIKES: 2, STEAM: 2 }, flood: 0.4, maxWaterDepth: 8, climbKinds: { wall: 'pipe', hang: 'chain' }, climbDensity: 1.4,
      roster: [e('Pipe Spider', 34, 3), e('Soot Bat', 28, 3, { habitat: 'air' }), e('Rust Shrew', 48, 2), e('Pump Viper', 70, 1)],
      boss: { name: 'Coil, the Pump Serpent', hp: 950, contact: 2, phases: 3 },
    },
    {
      id: 'line', name: 'The Drowned Line', glyph: 'l', tier: 3, rooms: 37, env: 'WetTile',
      biome: { preset: 'undercroft', solidFrac: 0.6, islandsPer1000Tiles: 0.25 },
      links: ['pump', 'overflow', 'walls'], requires: ['doublejump'], direction: 'top',
      roomTileQuantiles: { width: [57, 100, 120, 160, 209, 250, 250], height: [16, 20, 24, 28, 40, 56, 84] },
      dirWeights: { left: 600, right: 600, top: 130, bot: 110 },
      grants: [{ ability: 'grapple', via: 'npc', name: 'Auntie Orb the weaver' }, { ability: 'spell', via: 'shrine', name: 'the Drowned Candle Shrine', gates: false }],
      darkShare: 0.4, hazards: { SPIKES: 2, ZAP: 2 }, flood: 0.6, maxWaterDepth: 4, climbKinds: { wall: 'conduit', hang: 'cable' },
      roster: [e('Rail Centipede', 45, 3), e('Wire Spider', 40, 3), e('Blind Catfish', 50, 2, { habitat: 'water' }), e('Stray Kitten', 60, 2), e('Tunnel Mink', 75, 1)],
      boss: { name: 'Slick, the Platform Mink', hp: 1100, contact: 2, phases: 3 },
    },
    {
      id: 'walls', name: 'The Walls Between', glyph: 'w', tier: 4, rooms: 36, env: 'OldWood',
      biome: { preset: 'maze', solidFrac: 0.5, islandsPer1000Tiles: 1.2 },
      links: ['line', 'pump', 'gardens'], requires: ['grapple'], direction: 'top',
      roomTileQuantiles: { width: [29, 36, 45, 70, 100, 150, 200], height: [16, 18, 22, 28, 51, 84, 112] },
      darkShare: 0.35, hazards: { SPIKES: 3, ZAP: 1 }, flood: 0.08, maxWaterDepth: 1, climbKinds: { wall: 'lath', hang: 'wire' }, climbDensity: 1.2,
      roster: [e('House Centipede', 50, 3), e('Wolf Spider', 60, 3), e('Cellar Snake', 85, 2), e('Wall Weasel', 95, 1), e('Alley Cat', 120, 1)],
      boss: { name: 'Duchess, the House Cat', hp: 1300, contact: 2, phases: 3 },
    },
    {
      id: 'gardens', name: 'The High Gardens', glyph: 'g', tier: 5, rooms: 30, env: 'RoofGarden',
      biome: { preset: 'summit', solidFrac: 0.55, islandsPer1000Tiles: 0.45 },
      links: ['walls'], requires: ['grapple'], direction: 'top',
      roomTileQuantiles: { width: [57, 80, 100, 150, 200, 250, 250], height: [22, 28, 40, 56, 84, 98, 112] },
      darkShare: 0.05, hazards: { SPIKES: 2, PIT: 1 }, flood: 0.1, maxWaterDepth: 2, climbKinds: { wall: 'vine', hang: 'rope' }, climbDensity: 1.2,
      roster: [e('Garden Wasp', 45, 3, { habitat: 'air' }), e('Rook', 70, 3, { habitat: 'air' }), e('Magpie', 60, 2, { habitat: 'air' }), e('Garden Adder', 95, 2), e('Kestrel', 110, 1, { habitat: 'air' }), e('Roof Cat', 150, 1)],
      boss: { name: 'The Night Regent, Great Owl', hp: 1600, contact: 2, phases: 3 },
    },
  ],
  tokenGate: {
    zone: 'gardens', from: ['veins', 'overflow', 'pump', 'line', 'walls'], tokenName: 'Seed',
    note: 'Each lower district hides one Seed at a Seed Shrine. Planting all five at the Trellis Gate grows the Great Vine into the High Gardens.',
  },
};
fs.writeFileSync(path.join(__dirname, 'config.json'), JSON.stringify(cfg, null, 1));
console.log('wrote world/config.json:', cfg.zones.map(z => `${z.id} ${z.rooms}`).join(', '), '=', cfg.zones.reduce((s, z) => s + z.rooms, 0), 'grid rooms');
