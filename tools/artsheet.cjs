// node tools/artsheet.cjs out.png <sheet> [scale=4] [extra query]  -> screenshot of tools/artsheet.html (creature art without booting the game)
const { chromium } = require('playwright');
(async () => { const [out, sheet, scale = '4', extra = ''] = process.argv.slice(2);
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
  p.on('console', m => { if (m.type() === 'error') console.log('[error]', m.text().slice(0, 900)); }); p.on('pageerror', e => console.log('[pageerror]', e.message, (e.stack || '').split('\n').slice(0, 4).join(' | ')));
  await p.goto(`http://localhost:8080/tools/artsheet.html?sheet=${sheet}&scale=${scale}&${extra}`); await p.waitForFunction(() => window.__done, null, { timeout: 60000 });
  await p.screenshot({ path: out, fullPage: true }); await b.close(); })();
