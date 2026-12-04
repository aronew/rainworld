// node tools/bestiary.cjs out.png room x y "Name A|Name B|..." [spacing] [frames] [bossName]
// Spawns creatures in a row under flat bright light so their art can be judged.
const { chromium } = require('playwright');
(async () => { const [out, room, x, y, names, spacing = '5', frames = '20', boss = ''] = process.argv.slice(2);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); const p = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  p.on('console', m => { if (m.type() === 'error') console.log('[error]', m.text().slice(0, 300)); }); p.on('pageerror', e => console.log('[pageerror]', e.message, (e.stack || '').split('\n').slice(0, 3).join(' | ')));
  await p.goto(`http://localhost:8080/?new&skip&room=${room}&x=${x}&y=${y}&abil=dash,walljump,doublejump,grapple,bow,spell`); await p.waitForFunction(() => window.__game && window.__game.frames > 2, null, { timeout: 90000 });
  const r = await p.evaluate(async ([names, spacing, frames, boss, x, y]) => { const g = window.__game; g.frame = () => {}; for (const e of g.stage.enemies) e.remove = true; g.stage.arena = null; const list = names ? names.split('|') : []; const out = [];
    const mod = await import('/src/enemies/bosses.js'); list.forEach((n, i) => { const ex = +x + (i - (list.length - 1) / 2) * +spacing; const e = g.stage.addEnemy(n, ex, +y + (/Bat|fly|Wasp|Rook|Magpie|Kestrel/.test(n) ? 3 : 0), {}); out.push(n + (e ? '' : ' MISSING')); if (e) e.sight = 0; });
    if (boss) { const e = mod.spawnBoss(g.stage, boss, +x + 6, +y, 999); g.stage.enemies.push(e); }
    for (let i = 0; i < +frames; i++) { g.player.tInv = 1; g.advance(1 / 60); } g.renderer.ambient.setRGB(0.62, 0.62, 0.62); g.stage.hud.hidden = true; g.renderer.render(0, g.view.waterMats); return out.join(', '); }, [names, spacing, frames, boss, x, y]);
  console.log(r); await p.screenshot({ path: out }); await b.close(); })();
