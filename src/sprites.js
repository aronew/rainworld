// Sprite sheets: horizontal strips of fixed-size frames. AnimSprite plays the rat; FxPool plays one-shot effects.
import { THREE, loadTexture, quad } from './render/renderer.js';
import { TILE } from './config.js';

export class Sheet {
  constructor(tex, fw, fh, frames) { this.tex = tex; this.fw = fw; this.fh = fh; this.frames = frames; }
  static async load(url, fw, fh, frames) { const tex = await loadTexture(url); if (!frames) frames = Math.round(tex.image.width / fw); return new Sheet(tex, fw, fh, frames); }
  // a private texture view so each sprite can show its own frame
  view() { const t = this.tex.clone(); t.needsUpdate = true; t.repeat.set(1 / this.frames, 1); return t; }
}
export function parseSheetName(url) { const m = /_(\d+)x(\d+)_(\d+)f\.png$/.exec(url); return m ? { fw: +m[1], fh: +m[2], frames: +m[3] } : null; }
export async function loadSheet(url) { const p = parseSheetName(url); return Sheet.load(url, p.fw, p.fh, p.frames); }

export class AnimSprite {
  constructor(order) { this.mesh = quad(null, 128, 96, order); this.sheet = null; this.views = new Map(); this.frame = 0; this.t = 0; this.name = ''; this.done = false; this.def = null; this.speed = 1; this.k = 1; }
  set(name, def, sheet, restart = false) {
    if (this.name === name && !restart) return; this.name = name; this.def = def; this.sheet = sheet; this.frame = 0; this.t = 0; this.done = false;
    let v = this.views.get(name); if (!v) { v = sheet.view(); this.views.set(name, v); } if (!this.mesh.material.map) this.mesh.material.needsUpdate = true; this.mesh.material.map = v; this.mesh.scale.set(sheet.fw / TILE * this.k, sheet.fh / TILE * this.k, 1); this._uv();
  }
  _uv() { const v = this.mesh.material.map; if (v) v.offset.x = this.frame / this.sheet.frames; }
  update(dt) { if (!this.def || this.done) return; this.t += dt * 1000 * this.speed; let guard = 0;
    while (this.t >= this.def.ms[this.frame] && guard++ < 8) { this.t -= this.def.ms[this.frame]; if (this.frame + 1 >= this.def.frames) { if (this.def.loop) this.frame = 0; else { this.done = true; this.t = 0; break; } } else this.frame++; }
    this._uv(); }
  setFrame(f) { this.frame = Math.max(0, Math.min(this.def.frames - 1, f)); this.t = 0; this._uv(); }
}

// One-shot / looping strip effects, pooled.
export class FxPool {
  constructor(scene, order) { this.scene = scene; this.order = order; this.live = []; this.sheets = new Map(); }
  async preload(urls) { await Promise.all(urls.map(async u => { if (!this.sheets.has(u)) this.sheets.set(u, await loadSheet(u)); })); }
  spawn(url, x, y, opt = {}) {
    const sh = this.sheets.get(url); if (!sh) return null; const m = quad(sh.view(), sh.fw, sh.fh, opt.order ?? this.order, { additive: opt.additive, opacity: opt.opacity });
    const s = (opt.scale ?? 1); m.scale.set(sh.fw / TILE * s * (opt.flip ? -1 : 1), sh.fh / TILE * s, 1); m.position.set(x, y, 0); if (opt.rot) m.rotation.z = opt.rot;
    const fx = { m, sh, t: 0, ms: opt.ms ?? 50, loop: !!opt.loop, follow: opt.follow || null, ox: opt.ox || 0, oy: opt.oy || 0, vx: opt.vx || 0, vy: opt.vy || 0, life: opt.life ?? Infinity, dead: false };
    (opt.scene || this.scene).add(m); fx.scene = opt.scene || this.scene; this.live.push(fx); return fx;
  }
  update(dt) { for (const fx of this.live) { fx.t += dt * 1000; fx.life -= dt; let f = Math.floor(fx.t / fx.ms); if (f >= fx.sh.frames) { if (fx.loop) f %= fx.sh.frames; else fx.dead = true; } if (fx.life <= 0) fx.dead = true;
      if (!fx.dead) { fx.m.material.map.offset.x = f / fx.sh.frames; if (fx.follow) fx.m.position.set(fx.follow.x + fx.ox, fx.follow.y + fx.oy, 0); else { fx.m.position.x += fx.vx * dt; fx.m.position.y += fx.vy * dt; } } }
    for (let i = this.live.length - 1; i >= 0; i--) if (this.live[i].dead) { const fx = this.live[i]; fx.scene.remove(fx.m); fx.m.material.map.dispose(); fx.m.material.dispose(); this.live.splice(i, 1); } }
  clear() { for (const fx of this.live) fx.dead = true; this.update(0); }
}
