// Preview sheets for tools/artsheet.html. Each returns [{label, canvas}].
import { ROSTER } from '/src/enemies/enemy.js';
import * as St from '/src/enemies/art_stalker.js';
import { ramp } from '/src/enemies/pix.js';
import * as Bd from '/src/enemies/art_bird.js';
const BOSS = {
  slick: { key: 'slick', scale: 1.7, R: ramp(0x0c0808, 0x241816, 0x443028, 0x6c5040), belly: [[120, 96, 76], [170, 140, 112]], head: 'mink', long: 1.25, slim: 0.72, shortLeg: 0.62, headK: 0.85 },
  duchess: { key: 'duchess', head: 'cat', scale: 2.5, R: ramp(0x2c2a30, 0x6a666e, 0xa8a4a8, 0xe6e2e0), stripes: 0, belly: [[240, 238, 236], [252, 252, 250]], eyeRGB: [122, 200, 255] },
};
BOSS.owl = { key: 'regent', kind: 'owl', scale: 2.4, R: ramp(0x1c1814, 0x4a3e30, 0x80705a, 0xc0b090), belly: [[200, 186, 160], [232, 222, 200]], tip: [30, 26, 22], tailTip: [30, 26, 22], beak: [60, 54, 40], eyeRGB: [255, 176, 48], wingK: 1.15, headK: 1.25 };
const stalkers = q => (q.get('names') || 'Stray Kitten|Tunnel Mink|Alley Cat|Wall Weasel|Roof Cat').split('|').map(n => [n, ROSTER[n] || BOSS[n]]);
// cut frame f out of a sheet {canvas, cols, fw, fh}
const cut = (sh, f) => { const cols = sh.cols || Math.round(sh.canvas.width / sh.fw), c = document.createElement('canvas'); c.width = sh.fw; c.height = sh.fh; c.getContext('2d').drawImage(sh.canvas, (f % cols) * sh.fw, Math.floor(f / cols) * sh.fh, sh.fw, sh.fh, 0, 0, sh.fw, sh.fh); return c; };
const grid = (cs, cols, pad = 0) => { const w = Math.max(...cs.map(c => c.width)), h = Math.max(...cs.map(c => c.height)), c = document.createElement('canvas'); c.width = (w + pad) * Math.min(cols, cs.length); c.height = (h + pad) * Math.ceil(cs.length / cols); const g = c.getContext('2d'); cs.forEach((s, i) => g.drawImage(s, (i % cols) * (w + pad), Math.floor(i / cols) * (h + pad))); return c; };
export const SHEETS = {
  bird(q) { const cols = +(q.get('cols') || 8); return (q.get('names') || 'Rook|Magpie|Kestrel').split('|').map(n => { const B = Bd.birdSpec(ROSTER[n] || BOSS[n]), b = Bd.birdBody(B), h = Bd.birdHead(B), out = [];
    for (let f = 0; f < b.n; f++) { const c = document.createElement('canvas'); c.width = b.fw + 10; c.height = b.fh; const g = c.getContext('2d'); g.drawImage(cut(b, f), 0, 0); const [hx, hy] = b.head[f]; const d0 = b.anims.dive[0], dive = f >= d0 && f < d0 + 6, ti = dive ? [5, 4, 3, 2, 1, 0][f - d0] : f >= b.anims.hover[0] && f < d0 ? 5 : 4; g.drawImage(cut(h, (dive ? 7 : 0) + ti), hx - h.px, hy - h.py); out.push(c); }
    return { label: n + ' ' + JSON.stringify(b.anims), canvas: grid(out, cols) }; }); },
  birdheads(q) { return (q.get('names') || 'Rook|Magpie|Kestrel|owl').split('|').map(n => { const B = Bd.birdSpec(ROSTER[n] || BOSS[n]), h = Bd.birdHead(B); return { label: n, canvas: grid(h.eyes.map((_, i) => cut(h, i)), 7) }; }); },
  heads(q) { return stalkers(q).map(([n, s]) => { const h = St.stalkerHead(St.stalkerSpec(s)); return { label: n, canvas: grid(h.eyes.map((_, i) => cut(h, i)), 5) }; }); },
  // every body frame with the head (level, calm or snarling for attack frames) composited where the rig would put it
  stalker(q) { const cols = +(q.get('cols') || 8); return stalkers(q).map(([n, s]) => { const S = St.stalkerSpec(s), b = St.stalkerBody(S), h = St.stalkerHead(S), out = [];
    for (let f = 0; f < b.n; f++) { const c = document.createElement('canvas'); c.width = b.fw + h.fw; c.height = b.fh + 10; const g = c.getContext('2d'); g.drawImage(cut(b, f), 0, 10); const [hx, hy] = b.head[f]; const air = f >= b.anims.air[0] && f < b.anims.air[0] + 5, ti = air ? 4 - (f - b.anims.air[0]) : 2; g.drawImage(cut(h, (f >= b.anims.crouch[0] ? 5 : 0) + ti), hx - h.px, hy - h.py + 10); g.fillStyle = '#f0f'; g.fillRect(b.tail[f][0], b.tail[f][1] + 10, 1, 1); out.push(c); }
    return { label: n + ' ' + JSON.stringify(b.anims), canvas: grid(out, cols) }; }); },
};
