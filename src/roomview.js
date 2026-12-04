// Everything you see of one room: painted terrain chunks, parallax depth, water, props and lights.
import { THREE, canvasTexture, quad, lightSprite, LAYER_WATER } from './render/renderer.js';
import { TilePainter } from './art/tilepainter.js';
import { KITS } from './art/kit.js';
import { BIOMES } from './art/palettes.js';
import { Backdrop } from './art/backdrop.js';
import { Rain } from './rain.js';
import { Pool } from './water.js';
import { TILE, CHUNK, VIEW_TW, VIEW_TH } from './config.js';
import { hash2, hashStr, rng, hex } from './util.js';
import { planDecor } from './art/decor.js';
import * as P from './art/props.js';
import { PLAT } from './room.js';

export const ORDER = { BACK: 10, BACKPROP: 12, MAIN: 14, PROP: 16, ENEMY: 20, PLAYER: 24, FX: 26, WATER: 30, FRONT: 34, FRONTFX: 36 };

export class RoomView {
  constructor(game, room) {
    this.game = game; this.room = room; this.R = game.renderer; this.B = BIOMES[room.zone]; this.decor = planDecor(room, this.B); this.painter = new TilePainter(room, this.B, KITS[room.zone], this.decor);
    this.group = new THREE.Group(); this.R.world.add(this.group); this.lightGroup = new THREE.Group(); this.R.lights.add(this.lightGroup); this.glowGroup = new THREE.Group(); this.R.glow.add(this.glowGroup);
    this.chunks = new Map(); this.nx = Math.ceil(room.w / CHUNK); this.ny = Math.ceil((room.h + 1) / CHUNK);
    this.backdrop = new Backdrop(this.group, room, this.B, room.zone); this.rain = new Rain(game, this.group, room, this.B);
    this.pools = room.pools.map(p => new Pool(this.group, p, this.B, ORDER.WATER)); this.waterMats = this.pools.map(p => p.mat);
    const dark = room.data.dark && room.data.role !== 'boss'; this.dark = !!dark; this.R.ambient.set(dark ? this.B.ambientDark : this.B.ambient); this.R.setGrade(this.B.grade);
    this.seed = hashStr(room.id); this.t = 0; this.falls = []; this.flicker = [];
    this._dress();
  }
  // place a canvas as a sprite; (x, y) is the anchor in tiles. ax/ay: 0 = left/bottom, 0.5 = centre, 1 = right/top
  sprite(canvas, x, y, order, ax = 0.5, ay = 0.5, opts = {}) { const tex = canvas.isTexture ? canvas : canvasTexture(canvas), w = (opts.w ?? tex.image.width), h = (opts.h ?? tex.image.height); const m = quad(tex, w, h, order, opts);
    m.position.set(Math.round((x + (0.5 - ax) * w / TILE) * TILE) / TILE + (w & 1 ? 0.5 / TILE : 0), Math.round((y + (0.5 - ay) * h / TILE) * TILE) / TILE + (h & 1 ? 0.5 / TILE : 0), 0); if (opts.flip) m.scale.x *= -1; if (opts.layer) m.layers.set(opts.layer); (opts.parent || this.group).add(m); return m; }
  light(x, y, color, radius, intensity, flicker = 0) { const l = lightSprite(color, radius, intensity); l.position.set(x, y, 0); this.lightGroup.add(l); if (flicker) this.flicker.push({ l, base: l.material.color.clone(), f: flicker, ph: Math.random() * 9 }); return l; }
  glowDot(x, y, color, radius, intensity) { const l = lightSprite(color, radius, intensity); l.position.set(x, y, 0); this.glowGroup.add(l); return l; }
  _dress() { const D = this.decor, B = this.B, room = this.room, sd = this.seed; const dim = [0.8, 0.8, 0.8];
    const tintBack = m => { m.material.color.setRGB(dim[0], dim[1], dim[2]); return m; };
    for (const p of D.vpipes) tintBack(this.sprite(P.pipeV((p.y1 - p.y0) * TILE, p.th, B, sd + p.x * 7), p.x, p.y0, ORDER.BACKPROP, 0.5, 0));
    for (const p of D.pipes) this.sprite(P.pipeH((p.x1 - p.x0) * TILE, p.th, B, sd + p.y * 13 + p.x0), p.x0, p.y, ORDER.BACKPROP + 1, 0, 0.5);
    for (const c of D.chains) tintBack(this.sprite(P.chain(c.len * TILE, false, c.hook, sd), c.x, c.y, ORDER.BACKPROP, 0.5, 1));
    for (const r of D.rails) tintBack(this.sprite(P.rail((r.x1 - r.x0) * TILE), r.x0, r.y, ORDER.BACKPROP + 1, 0, 0));
    for (const r of D.rubble) this.sprite(P.rubble(B, r.s), r.x, r.y, ORDER.PROP, r.flip ? 1 : 0, 0, { flip: r.flip });
    const lampC = P.lamp(B); for (const l of D.lamps) { this.sprite(lampC, l.x, l.y, ORDER.BACKPROP + 2, 0.5, 0.4); const by = l.y - 0.25; this.light(l.x, by - 0.4, B.lamp, 8.5, 0.22, 0.05); this.light(l.x, by, B.lamp, 3.0, 0.2, 0.08); this.glowDot(l.x, by, B.lamp, 0.55, 0.9); this.glowDot(l.x, by, B.lamp, 3.2, 0.22); }
    for (const g of D.grates) { this.sprite(P.grate(g.w * TILE), g.x, g.y - 0.02, ORDER.MAIN + 1, 0, 1).material.color.set(B.fog).multiplyScalar(1.6); const len = Math.min(g.drop + 2, 16), slant = ((hash2(g.x, g.y, sd) - 0.5) * 5) * TILE;
      const sm = this.sprite(P.shaft(g.w * TILE, len * TILE, slant), g.x + g.w / 2 + slant / TILE / 2, g.y, 0, 0.5, 1, { additive: true, parent: this.glowGroup }); sm.material.color.set(B.fog).multiplyScalar(0.55); sm.material.opacity = 0.5; this.light(g.x + g.w / 2 + slant / TILE * 0.4, g.y - len * 0.45, B.fog, Math.max(4, len * 0.55), 0.16); }
    const fallTex = canvasTexture(P.fallStrip(B, 14)); fallTex.wrapT = THREE.RepeatWrapping;
    for (const d of D.drains) { this.sprite(P.drain(B, sd + d.x), d.x, d.y, ORDER.BACKPROP + 1, 0.5, 0.5); const pool = this.pools.find(p => p.p === d.pool); const y0 = d.pool.top + 0.8, y1 = d.y - 0.55, h = (y1 - y0) * TILE; if (h < 8) continue;
      const t = fallTex.clone(); t.needsUpdate = true; t.repeat.set(1, h / 64); const m = this.sprite(t, d.x, y0, ORDER.BACKPROP + 3, 0.5, 0, { w: 14, h }); this.falls.push({ m, t, x: d.x, pool, acc: Math.random() }); this.light(d.x, y0 + 0.5, B.water.foam, 2.5, 0.1); }
    // climbables sit in front of the wall and catch the light
    for (const [y, x0, x1] of room.data.hp || []) this.sprite(P.wire((x1 - x0 + 1) * TILE, B, sd + y * 31 + x0), x0, y + 1 / TILE, ORDER.PROP, 0, 1);
    { const W = room.w; for (let y = 0; y < room.h; y++) for (let x = 0; x < W; x++) if (room.grid[y * W + x] === PLAT) { let x1 = x; while (x1 + 1 < W && room.grid[y * W + x1 + 1] === PLAT) x1++; this.sprite(P.ledge((x1 - x + 1) * TILE, B, sd + y * 17 + x), x, y + 1 + 1 / TILE, ORDER.PROP, 0, 1); x = x1; } }
    for (const c of room.climbs) { const len = (c.y1 - c.y0 + 1) * TILE; if (c.pole) { this.sprite(P.pole(len, B, sd + c.x * 5 + c.y0), c.x + 0.5, c.y0, ORDER.PROP, 0.5, 0); continue; } if (c.type === 'hang') this.sprite(P.climbHang(c.kind, len, B, sd + c.x), c.x + 0.5, c.y1 + 1, ORDER.PROP, 0.5, 1); else { const right = room.baseSolid(c.x + 1, c.y0) || c.side > 0; this.sprite(P.climbWall(c.kind, len, c.side, B, sd + c.x), right ? c.x + 1 : c.x, c.y0, ORDER.PROP, right ? 1 : 0, 0, { flip: right }); } }
  }
  poolAt(x, y) { for (const p of this.pools) if (p.contains(x) && y <= p.top + 1.2 && y >= p.p.y0 - 1) return p; return null; }
  _chunk(cx, cy) { const key = cx + cy * 1024; if (this.chunks.has(key)) return false; const c = this.painter.paintChunk(cx, cy), H = this.room.h, rec = { meshes: [] };
    const put = (canvas, order, layer) => { if (!canvas) return; const m = quad(canvasTexture(canvas), CHUNK * TILE, CHUNK * TILE, order); m.position.set(cx * CHUNK + CHUNK / 2, H - cy * CHUNK - CHUNK / 2, 0); if (layer) m.layers.set(layer); this.group.add(m); rec.meshes.push(m); };
    put(c.back, ORDER.BACK); put(c.main, ORDER.MAIN); put(c.front, ORDER.FRONT, LAYER_WATER); this.chunks.set(key, rec); return true; }
  // paint the chunks the camera can see; `budget` limits how many new ones per call
  ensure(camX, camY, budget = 1) { const H = this.room.h, x0 = Math.floor((camX - VIEW_TW / 2 - 2) / CHUNK), x1 = Math.floor((camX + VIEW_TW / 2 + 2) / CHUNK), y0 = Math.floor((H - (camY + VIEW_TH / 2 + 2)) / CHUNK), y1 = Math.floor((H - (camY - VIEW_TH / 2 - 2)) / CHUNK);
    for (let cy = Math.max(0, y0); cy <= Math.min(this.ny - 1, y1); cy++) for (let cx = Math.max(0, x0); cx <= Math.min(this.nx - 1, x1); cx++) if (this._chunk(cx, cy) && --budget <= 0) return; }
  // between the frames that need a chunk now, paint the rest of the room outward from the camera, so walking never waits on the painter
  _ahead(camX, camY) { if (this.allPainted || (this.tick = (this.tick | 0) + 1) % 5) return; const H = this.room.h; let best = null, bd = 1e9;
    for (let cy = 0; cy < this.ny; cy++) for (let cx = 0; cx < this.nx; cx++) { if (this.chunks.has(cx + cy * 1024)) continue; const d = Math.abs(cx * CHUNK + CHUNK / 2 - camX) + Math.abs(H - cy * CHUNK - CHUNK / 2 - camY) * 1.5; if (d < bd) { bd = d; best = [cx, cy]; } }
    if (best) this._chunk(best[0], best[1]); else this.allPainted = true; }
  update(dt, camX, camY) { this.t += dt; this.ensure(camX, camY, 1); this._ahead(camX, camY); this.backdrop.update(camX, camY); this.rain.update(dt, camX, camY); for (const p of this.pools) p.update(dt);
    for (const f of this.falls) { f.t.offset.y = (this.t * 2.6) % 1; f.acc += dt; if (f.acc > 0.09 && f.pool) { f.acc = 0; f.pool.splash(f.x + (Math.random() - 0.5) * 0.3, -0.5 - Math.random() * 0.5, 0.25); } }
    for (const f of this.flicker) { const k = 1 + Math.sin(this.t * 9 + f.ph) * f.f * 0.5 + (Math.random() - 0.5) * f.f; f.l.material.color.copy(f.base).multiplyScalar(k); } }
  dispose() { this.backdrop.dispose(); this.rain.dispose(); for (const p of this.pools) p.dispose(); for (const rec of this.chunks.values()) for (const m of rec.meshes) { m.material.map.dispose(); m.material.dispose(); }
    this.R.world.remove(this.group); this.R.lights.remove(this.lightGroup); this.R.glow.remove(this.glowGroup);
    for (const g of [this.group, this.lightGroup, this.glowGroup]) g.traverse(o => { if (o.material && o.material.dispose) o.material.dispose(); }); }
}
