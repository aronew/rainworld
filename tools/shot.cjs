// node tools/shot.cjs <out.png> "<query string>" [waitMs] [script]   (script runs in the page before the wait)
const { chromium } = require('playwright');
(async () => {
  const [out, query = '', wait = '1500', script = ''] = process.argv.slice(2);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const p = await b.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.log('[' + m.type() + ']', m.text().slice(0, 600)); }); p.on('pageerror', e => console.log('[pageerror]', e.message, (e.stack || '').slice(0, 800)));
  await p.goto('http://localhost:8080/?' + query); await p.waitForFunction(() => window.__game && window.__game.frames > 3, null, { timeout: 60000 }).catch(e => console.log('boot timeout'));
  if (script) { const r = await p.evaluate(script); if (r !== undefined) console.log(JSON.stringify(r)); }
  await p.waitForTimeout(+wait); await p.screenshot({ path: out }); await b.close();
})();
