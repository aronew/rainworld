// Rain-cycle timer, karma progression and lineage escalation, using the measured rules.
//   node scripts/cycle.js timeline [--cycles 8] [--min 400] [--max 800] [--skew] [--mult 1] [--precycle 20] [--seed 1]
//   node scripts/cycle.js karma --success 0.7 [--protect 0.15] [--target 5] [--runs 20000]
//   node scripts/cycle.js lineage --region region.json [--kill 0.3] [--cycles 20]
'use strict';
const fs = require('fs');
const { mulberry32, args } = require('./lib.js');
const M = require('../data/measured.json');
const [mode = 'timeline', ...rest] = process.argv.slice(2); const A = args(rest);
const R = mulberry32(+(A.seed || 1)); const TPS = M.cycle.ticksPerSecond;
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const fmt = s => { s = Math.round(s); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

function rollCycle(o) {
  const [mn, mx] = [o.min ?? M.cycle.defaultLengthSeconds[0], o.max ?? M.cycle.defaultLengthSeconds[1]];
  const u = o.skew ? 0.35 + 0.65 * Math.pow(R(), 1.2) : R();
  const seconds = (mn + (mx - mn) * u) * (o.mult ?? 1);
  const pre = R() * 100 < (o.precycle ?? 0) ? (M.cycle.precycle.lengthTicks[0] + R() * (M.cycle.precycle.lengthTicks[1] - M.cycle.precycle.lengthTicks[0])) / TPS : 0;
  const ticks = Math.round(seconds * TPS);
  return { ticks, seconds, precycleSeconds: pre, warningAt: Math.max(0, seconds - M.cycle.warningSeconds), shakeAt: Math.max(0, seconds - M.cycle.screenShakeLastSeconds), startUpSeconds: M.cycle.startUpSeconds[0], sunsetAt: seconds * (M.cycle.dayNight.sunsetStartFractionOfCycle[0] + R() * (M.cycle.dayNight.sunsetStartFractionOfCycle[1] - M.cycle.dayNight.sunsetStartFractionOfCycle[0])) };
}

if (mode === 'timeline') {
  const o = { min: A.min != null ? +A.min : undefined, max: A.max != null ? +A.max : undefined, skew: !!A.skew, mult: A.mult != null ? +A.mult : 1, precycle: A.precycle != null ? +A.precycle : 0 };
  console.log('cycle  length   ticks   precycle  warning@  shake@   (times from the end of the start-up/precycle)');
  for (let c = 1; c <= +(A.cycles || 8); c++) { const r = rollCycle(o); console.log(String(c).padStart(5), fmt(r.seconds).padStart(8), String(r.ticks).padStart(7), (r.precycleSeconds ? fmt(r.precycleSeconds) : '-').padStart(9), fmt(r.warningAt).padStart(9), fmt(r.shakeAt).padStart(7)); }
  const many = Array.from({ length: 20000 }, () => rollCycle(o).seconds); console.log(`\nlength p10/p50/p90: ${fmt(q(many, .1))} / ${fmt(q(many, .5))} / ${fmt(q(many, .9))}`);
  console.log('phases: start-up (no rain, light settles) -> dry window -> warning (last 60 s: rumble, rain-approaching meter) -> shake (last 12 s) -> deadly rain: rooms flood or are swept by their danger type; only a shelter (enough food) saves the cycle.');
} else if (mode === 'karma') {
  // each cycle: success (shelter + food) -> karma+1 (cap 5); failure -> karma-1 unless protected (floor 1)
  const ps = +(A.success || 0.7), pp = +(A.protect || 0), target = +(A.target || 5), runs = +(A.runs || 20000);
  const res = []; for (let r = 0; r < runs; r++) { let k = 1, c = 0; while (k < target && c < 500) { c++; if (R() < ps) k = Math.min(5, k + 1); else if (R() >= pp) k = Math.max(1, k - 1); } res.push(c); }
  console.log(`cycles to reach karma ${target} from 1 (success ${ps}, protect ${pp}): p10 ${q(res, .1)}  p50 ${q(res, .5)}  p90 ${q(res, .9)}  mean ${(res.reduce((s, v) => s + v, 0) / runs).toFixed(1)}`);
  for (let t = 2; t <= 5; t++) { const rr = []; for (let r = 0; r < 4000; r++) { let k = 1, c = 0; while (k < t && c < 500) { c++; if (R() < ps) k = Math.min(5, k + 1); else if (R() >= pp) k = Math.max(1, k - 1); } rr.push(c); } console.log(`  gate requirement ${t}: median ${q(rr, .5)} cycles, p90 ${q(rr, .9)}`); }
} else if (mode === 'lineage') {
  const reg = JSON.parse(fs.readFileSync(A.region, 'utf8')); const kill = +(A.kill || 0.3), cycles = +(A.cycles || 20);
  const dens = []; for (const [id, r] of Object.entries(reg.rooms)) for (const d of r.dens || []) if (d.lineage) dens.push({ id, d });
  console.log(`${dens.length} lineage dens; player kills the den's creature with chance ${kill} per cycle; ${cycles} cycles, 2000 runs`);
  for (const { id, d } of dens) {
    const hist = new Array(d.lineage.length).fill(0);
    for (let r = 0; r < 2000; r++) { let s = 0; for (let c = 0; c < cycles; c++) { if ((d.lineage[s].role === 'none' || R() < kill) && R() < d.lineage[s].advance) s++; } hist[s]++; }
    console.log(id.padEnd(10), 'den', d.den, d.lineage.map((x, i) => `${x.role}(${x.advance}) ${(100 * hist[i] / 2000).toFixed(0)}%`).join(' -> '));
  }
} else console.log('modes: timeline | karma | lineage');
