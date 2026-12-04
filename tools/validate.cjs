#!/usr/bin/env node
// Proves rooms with the real rat in a headless browser and records the poles each room needed (world/repairs.json).
//   node tools/validate.cjs [roomId ...]      no ids = every room;   needs the dev server on :8080 (node tools/serve.mjs)
//   --jobs N  browsers in parallel (default 4)   --batch N  rooms per page (default 6)   --fresh  ignore earlier repairs
const { chromium } = require('playwright'); const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..'), argv = process.argv.slice(2), opt = k => { const i = argv.indexOf('--' + k); return i < 0 ? null : argv.splice(i, 2)[1]; };
const jobs = +(opt('jobs') || 4), batch = +(opt('batch') || 6), world = JSON.parse(fs.readFileSync(path.join(root, 'data/world.json'), 'utf8'));
const ids = argv.filter(a => !a.startsWith('--')).length ? argv.filter(a => !a.startsWith('--')) : Object.keys(world.rooms), src = fs.readFileSync(path.join(__dirname, 'validate_page.js'), 'utf8');
const file = path.join(root, 'world/repairs.json'), repairs = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {}; const bad = [], t0 = Date.now(); let nAdded = 0, nDone = 0;
const queue = []; for (let i = 0; i < ids.length; i += batch) queue.push(ids.slice(i, i + batch));
async function worker() { while (queue.length) { const part = queue.shift(); let b;
  try { b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }); const p = await b.newPage({ viewport: { width: 640, height: 360 } });
    p.on('pageerror', e => console.log('[pageerror]', part.join(','), e.message, (e.stack || '').split('\n').slice(1, 3).join(' | ')));
    await p.goto('http://localhost:8080/?new&skip&room=' + part[0]); await p.waitForFunction(() => window.__game && window.__game.frames > 2, null, { timeout: 120000 });
    const res = await p.evaluate(([s, list]) => (0, eval)('(' + s + ')')(list), [src, part]);
    for (const r of res) { nDone++; if (process.env.VLOG) { console.log(r.id, r.log.join('\n   ')); if (r.map) console.log(r.map); } if (r.added.vp.length || r.added.hp.length) { const e = repairs[r.id] = repairs[r.id] || { vp: [], hp: [] }; e.vp.push(...r.added.vp); e.hp.push(...r.added.hp); nAdded++; }
      if (r.fails.length) { bad.push(r); console.log('FAIL', r.id, 'after', r.iter, 'repairs:', [...new Set(r.fails)].slice(0, 6).join('  ')); } else if (r.iter) console.log('fixed', r.id, 'in', r.iter, 'passes (+' + r.added.vp.length + ' pole, +' + r.added.hp.length + ' wire tiles)'); }
  } catch (e) { console.log('[batch failed]', part.join(','), String(e.message).split('\n')[0]); for (const id of part) bad.push({ id, fails: ['crashed'] }); } finally { if (b) await b.close(); }
  console.log(`  ${nDone}/${ids.length} rooms, ${((Date.now() - t0) / 1000).toFixed(0)} s`); } }
(async () => { await Promise.all(Array.from({ length: jobs }, worker)); if (process.env.VDRY) process.exit(0); fs.writeFileSync(file, JSON.stringify(repairs));
  console.log(`${ids.length} rooms checked, ${nAdded} needed poles, ${bad.length} still failing${bad.length ? ': ' + bad.map(r => r.id).join(' ') : ''}`); fs.writeFileSync(path.join(root, 'world/.shelter/validate_fail.json'), JSON.stringify(bad)); process.exit(bad.length ? 1 : 0); })();
