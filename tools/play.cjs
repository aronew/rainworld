// Scripted play test: node tools/play.cjs "<query>" '<json steps>' out_prefix
// steps: [{hold:["right","jump"], ms:400, shot:"name"}...]  — drives input.virtual and saves screenshots.
const { chromium } = require('playwright');
(async () => {
  const [query = '', stepsJson = '[]', prefix = 'shots/play'] = process.argv.slice(2); const steps = JSON.parse(stepsJson);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  p.on('console', m => { if (m.type() === 'error') console.log('[error]', m.text().slice(0, 500)); }); p.on('pageerror', e => console.log('[pageerror]', e.message, (e.stack || '').slice(0, 600)));
  await p.goto('http://localhost:8080/?' + query); await p.waitForFunction(() => window.__game && window.__game.frames > 3, null, { timeout: 90000 }).catch(() => console.log('boot timeout'));
  // deterministic stepping: take over the clock so slow software rendering does not change the physics
  await p.evaluate(() => { const g = window.__game; g.frame = () => {}; window.__run = (ms) => { const n = Math.round(ms / (1000 / 60)); for (let i = 0; i < n; i++) g.advance(1 / 60); }; });
  for (const s of steps) { await p.evaluate(s => { const g = window.__game; g.input.virtual = {}; for (const k of s.hold || []) g.input.virtual[k] = true; if (s.eval) eval(s.eval); window.__run(s.ms || 0); }, s);
    if (s.log) console.log(s.log, await p.evaluate(() => { const g = window.__game, q = g.player; return JSON.stringify({ room: g.room.id, x: +q.x.toFixed(2), y: +q.y.toFixed(2), vx: +q.vx.toFixed(1), vy: +q.vy.toFixed(1), mode: q.mode, g: q.grounded, anim: q.spr.name, f: q.spr.frame, hp: g.save.hp }); }));
    if (s.shot) { await p.evaluate(() => window.__game.advance(0)); await p.screenshot({ path: prefix + '_' + s.shot + '.png' }); } }
  await b.close();
})();
