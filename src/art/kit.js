// The silhouette biome kits: a dual-grid terrain atlas and finite fog-depth panels per district, prepared once at boot.
import { TILE } from '../config.js';
import { hash2 } from '../util.js';

export const KITS = {};
// atlas cell index for each corner mask (TL 1, TR 2, BL 4, BR 8), in the order the atlas was authored
const MASK_INDEX = { 4: 0, 10: 1, 13: 2, 12: 3, 9: 4, 14: 5, 15: 6, 7: 7, 2: 8, 3: 9, 11: 10, 5: 11, 0: 12, 8: 13, 6: 14, 1: 15 };
const img = url => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('missing ' + url)); i.src = url; });
const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const ctx = c => c.getContext('2d', { willReadFrequently: true });

// the opaque part of a panel, without its transparent margins, so mirrored repeats join without a gap
function crop(im) { const c = mk(im.width, im.height), g = ctx(c); g.drawImage(im, 0, 0); const a = g.getImageData(0, 0, c.width, c.height).data; let x0 = c.width, x1 = 0, y0 = c.height, y1 = 0;
  for (let y = 0; y < c.height; y += 2) for (let x = 0; x < c.width; x += 2) if (a[(y * c.width + x) * 4 + 3] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  const o = mk(x1 - x0 + 1, y1 - y0 + 1); o.getContext('2d').drawImage(c, -x0, -y0); return o; }
// push a panel back into the haze
function haze(c, col, amount) { const g = c.getContext('2d'); g.globalCompositeOperation = 'source-atop'; g.globalAlpha = amount; g.fillStyle = `rgb(${col[0]},${col[1]},${col[2]})`; g.fillRect(0, 0, c.width, c.height); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; return c; }
// the foreground plate holds two things: growth hanging from the top edge and mounds on the bottom edge. Split it so each can be pinned to its own edge.
function splitFront(im) { const W = im.width, H = im.height, src = mk(W, H), g = ctx(src); g.drawImage(im, 0, 0); const d = g.getImageData(0, 0, W, H), a = d.data, top = new Int16Array(W), bot = new Int16Array(W);
  for (let x = 0; x < W; x++) { let y = 0; while (y < H && a[(y * W + x) * 4 + 3] > 60) y++; top[x] = y; let b = 0; while (b < H && a[((H - 1 - b) * W + x) * 4 + 3] > 60) b++; bot[x] = b; }
  const mid = [...top.slice(W * 0.3 | 0, W * 0.7 | 0)].sort((p, q) => p - q), capT = Math.min(H * 0.55, mid[mid.length * 0.97 | 0] + 10) | 0, capB = (H * 0.42) | 0;
  const piece = (runs, cap, fromTop) => { const o = mk(W, cap), og = ctx(o), od = og.createImageData(W, cap), b = od.data;
    for (let x = 0; x < W; x++) { let n = runs[x]; if (n > cap * 0.94) n = cap * (0.3 + 0.5 * hash2(x >> 3, 7, 91)) | 0;   // columns that span the plate become ragged stubs
      for (let k = 0; k < n; k++) { const sy = fromTop ? k : H - 1 - k, dy = fromTop ? k : cap - 1 - k, s = (sy * W + x) * 4, t = (dy * W + x) * 4; b[t] = a[s]; b[t + 1] = a[s + 1]; b[t + 2] = a[s + 2]; b[t + 3] = 255; } }
    og.putImageData(od, 0, 0); return o; };
  return { top: piece(top, capT, true), bottom: piece(bot, capB, false) }; }

async function loadKit(z) { const base = `assets/kit/${z}/`; const [terrain, atmo, far, mid, near, front, p0, p1, p2] = await Promise.all(['terrain', 'atmosphere', 'far', 'mid', 'near', 'front', 'platform_short', 'platform_medium', 'platform_long'].map(n => img(base + n + '.png')));
  // terrain: each 256 px atlas cell becomes one 32 px tile with hard alpha
  const tiles = new Array(16).fill(null);
  for (const m in MASK_INDEX) { if (+m === 0) continue; const i = MASK_INDEX[m], c = mk(TILE, TILE), g = ctx(c); g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'; g.drawImage(terrain, (i & 3) * 256, (i >> 2) * 256, 256, 256, 0, 0, TILE, TILE);
    const d = g.getImageData(0, 0, TILE, TILE), a = d.data; for (let k = 3; k < a.length; k += 4) a[k] = a[k] >= 128 ? 255 : 0; g.putImageData(d, 0, 0); tiles[+m] = c; }
  const ag = ctx(mk(1, 1)); ag.drawImage(atmo, 0, atmo.height / 2, atmo.width, 1, 0, 0, 1, 1); const ad = ag.getImageData(0, 0, 1, 1).data, atmoC = [ad[0], ad[1], ad[2]];
  const fr = splitFront(front);
  KITS[z] = { zone: z, plat: [p0, p1, p2], tiles, far: crop(far), mid: crop(mid), near: haze(crop(near), atmoC, 0.3), frontTop: fr.top, frontBottom: fr.bottom, atmo: atmoC }; }

export async function loadKits(zones) { await Promise.all(zones.map(loadKit)); }
