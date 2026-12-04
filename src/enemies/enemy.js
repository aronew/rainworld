// The rat's predators. One base class with shared physics and hit reactions, and an archetype per way of moving.
import { Rig, smoothChain } from './rig.js';
import { ramp } from './pix.js';
import * as Art from './art.js';
import { ORDER } from '../roomview.js';
import { clamp, hash2, approach } from '../util.js';
import { TILE } from '../config.js';

const G = 50, EYE = 0xffe070, RED = 0xff5a3c;
const artCache = new Map(); const art = (key, f) => { if (!artCache.has(key)) artCache.set(key, f()); return artCache.get(key); };
const dimR = (R, k) => R.map(c => c.map(v => v * k));

export class Enemy {
  constructor(stage, spec, x, y, o = {}) { this.stage = stage; this.game = stage.game; this.room = this.game.room; this.spec = spec; this.name = spec.name; this.x = x; this.y = y; this.vx = 0; this.vy = 0; this.hw = spec.hw || 0.4; this.h = spec.h || 0.5;
    this.maxHp = this.hp = o.hp || spec.hp || 10; this.face = hash2(x, y, 3) < 0.5 ? -1 : 1; this.state = 'idle'; this.t = 0; this.tState = 0; this.flash = 0; this.dead = false; this.remove = false; this.contact = spec.contact ?? 1; this.mass = spec.mass || 1; this.home = { x, y }; this.stun = 0; this.onGround = false; this.hitWall = 0; this.aggro = false; this.seed = hash2(x * 7, y * 13, 1); this.pool = o.pool || null; this.boss = false; this.hitsRecent = 0;
    this.rig = new Rig(this.game, ORDER.ENEMY); this.build(); }
  build() { }
  get P() { return this.game.player; }
  get box() { return { x0: this.x - this.hw, y0: this.y, x1: this.x + this.hw, y1: this.y + this.h }; }
  hurtBoxes() { return [this.box]; }           // where the rat's blade connects
  hitBoxes() { return [this.box]; }            // where touching hurts the rat
  go(s) { this.state = s; this.tState = 0; }
  dxP() { return this.P.x - this.x; } dyP() { return this.P.y + 0.4 - (this.y + this.h / 2); } distP() { return Math.hypot(this.dxP(), this.dyP()); }
  los() { const r = this.room, x0 = this.x, y0 = this.y + this.h * 0.6, dx = this.P.x - x0, dy = this.P.y + 0.4 - y0, n = Math.ceil(Math.hypot(dx, dy) * 2); for (let i = 1; i < n; i++) if (r.solid(Math.floor(x0 + dx * i / n), Math.floor(y0 + dy * i / n))) return false; return true; }
  sees(range, vert = 4) { return !this.P.dead && !(this.stage.tQuiet > 0) && Math.abs(this.dxP()) < range && Math.abs(this.dyP()) < vert && this.los(); }
  move(dt, grav = true) { const r = this.room; if (grav) { this.vy -= G * dt; if (this.vy < -26) this.vy = -26; } this.hitWall = 0;
    let nx = this.x + this.vx * dt; const y0 = Math.floor(this.y + 0.05), y1 = Math.floor(this.y + this.h - 0.05);
    if (this.vx > 0) { const cx = Math.floor(nx + this.hw); for (let cy = y0; cy <= y1; cy++) if (r.solid(cx, cy)) { nx = cx - this.hw - 0.001; this.hitWall = 1; break; } } else if (this.vx < 0) { const cx = Math.floor(nx - this.hw); for (let cy = y0; cy <= y1; cy++) if (r.solid(cx, cy)) { nx = cx + 1 + this.hw + 0.001; this.hitWall = -1; break; } }
    this.x = clamp(nx, this.hw + 0.3, r.w - this.hw - 0.3); let ny = this.y + this.vy * dt; const x0 = Math.floor(this.x - this.hw + 0.05), x1 = Math.floor(this.x + this.hw - 0.05); this.onGround = false;
    if (this.vy <= 0) { const cy = Math.floor(ny); for (let cx = x0; cx <= x1; cx++) if (r.solid(cx, cy)) { ny = cy + 1; this.vy = 0; this.onGround = true; break; } } else { const cy = Math.floor(ny + this.h); for (let cx = x0; cx <= x1; cx++) if (r.solid(cx, cy)) { ny = cy - this.h - 0.001; this.vy = 0; break; } }
    this.y = ny; if (this.y < -4) { this.remove = true; } }
  edge(dir) { const r = this.room, fx = Math.floor(this.x + dir * (this.hw + 0.35)); return !r.solid(fx, Math.floor(this.y - 0.5)) || r.cell(fx, Math.floor(this.y + 0.1)) === 2 || r.cell(fx, Math.floor(this.y - 0.5)) === 2; }
  wallAhead(dir) { const r = this.room, fx = Math.floor(this.x + dir * (this.hw + 0.25)); return r.solid(fx, Math.floor(this.y + 0.2)) || r.solid(fx, Math.floor(this.y + this.h - 0.1)); }
  update(dt) { this.t += dt; this.tState += dt; this.flash = Math.max(0, this.flash - dt * 9); this.rig.uFlash.value = this.flash > 0.35 ? 1 : this.flash * 2; this.hitsRecent = Math.max(0, this.hitsRecent - dt * 0.9);
    if (this.dead) { this.dying(dt); return; } if (this.stun > 0) { this.stun -= dt; this.stunned(dt); } else this.think(dt);
    if (this.contact && !this.P.dead) { const p = this.P, pb = { x0: p.x - 0.34, y0: p.y + 0.06, x1: p.x + 0.34, y1: p.y + 0.95 }; for (const b of this.hitBoxes()) if (b.x0 < pb.x1 && b.x1 > pb.x0 && b.y0 < pb.y1 && b.y1 > pb.y0) { if (p.hurt(this.contact, (b.x0 + b.x1) / 2)) this.onHitPlayer(); break; } }
    this.draw(dt); }
  stunned(dt) { this.vx = approach(this.vx, 0, 30 * dt); this.move(dt, this.spec.fly ? false : true); if (this.spec.fly) { this.vy = approach(this.vy, 0, 30 * dt); this.y += this.vy * dt; } }
  onHitPlayer() { }
  think(dt) { } draw(dt) { }
  damage(dmg, dir, info = {}) { if (this.dead) return false; this.hp -= dmg; this.flash = 1; this.hitsRecent += 1; this.aggro = true; const kb = (info.kb || 5) / this.mass; if (!this.spec.rooted) { this.vx = dir * kb; if (info.up) this.vy = Math.max(this.vy, kb * 0.8); else if (!this.spec.fly && this.onGround && this.mass < 3) this.vy = Math.max(this.vy, 3); else if (this.spec.fly) this.vy += (info.down ? -1 : 0.4) * kb * 0.5; }
    this.stun = Math.max(this.stun, (info.heavy ? 0.32 : 0.16) / Math.max(1, this.mass * 0.6)); this.onDamage(info); if (this.hp <= 0) this.die(dir); return true; }
  onDamage() { }
  die(dir = 1) { this.dead = true; this.tState = 0; this.contact = 0; this.vx = dir * 6 / Math.max(1, this.mass * 0.5); this.vy = 7; this.stage.onKill(this, dir); }
  dying(dt) { this.vx = approach(this.vx, 0, 10 * dt); this.move(dt, true); this.rig.uAlpha.value = clamp(1 - (this.tState - 0.25) / 0.35, 0, 1); this.rig.uFlash.value = this.tState < 0.12 ? 1 : 0; this.spin = (this.spin || 0) + dt * 9 * Math.sign(this.vx || 1); this.draw(dt); if (this.tState > 0.6) this.remove = true; }
  dispose() { this.rig.dispose(); }
}

// ---------- small animals drawn from a frame strip ----------
class Critter extends Enemy {
  build() { const s = this.spec; this.sheet = art(s.key, s.art); this.part = this.rig.add({ canvas: this.sheet.canvas, fw: this.sheet.fw, fh: this.sheet.fh, px: this.sheet.fw / 2, py: s.py != null ? Math.round(s.py * Art.ZOOM) : this.sheet.fh - 1 }); this.hw *= 1.45; this.h *= 1.45; this.anim = 'walk'; this.af = 0; this.rot = 0; if (s.eye) this.glow = this.rig.eye(s.eye, 0.3, 0.7); }
  frame(name, fps = 10) { const a = this.sheet.anims[name] || this.sheet.anims.walk || this.sheet.anims.fly || this.sheet.anims.swim || [0]; if (name !== this.anim) { this.anim = name; this.af = 0; } return a[Math.floor(this.af * fps) % a.length]; }
  put(name, fps, dt, oy = 0) { const f = this.frame(name, fps); this.af += dt; this.part.set(this.x, this.y + oy, this.dead ? (this.spin || 0) : this.rot, this.face, f); if (this.glow) this.glow.position.set(this.x + this.face * this.hw * 0.7, this.y + this.h * 0.6, 0); }
}
// floor walker: patrol, optional charge or snap when the rat comes close
class Walker extends Critter {
  think(dt) { const s = this.spec, d = this.dxP(), near = this.sees(s.sight || 6, 2.2);
    if (this.state === 'idle' || this.state === 'walk') { let sp = s.speed; if (near && s.chase) { this.face = d > 0 ? 1 : -1; sp = s.chase; }
      if (this.onGround && (this.wallAhead(this.face) || this.edge(this.face))) { if (near && s.chase) sp = 0; else this.face = -this.face; }
      this.vx = approach(this.vx, this.face * sp, 30 * dt); this.move(dt);
      if (s.attack && near && Math.abs(d) < s.attack.range && this.onGround && this.tState > (s.attack.cool || 0.9)) { this.face = d > 0 ? 1 : -1; this.go('windup'); this.game.audio.play('enemyAlert', { vol: 0.5 }); }
      if (s.hop && near && this.onGround && this.tState > 1.0 && Math.abs(d) < s.hop.range) { this.face = d > 0 ? 1 : -1; this.go('crouch'); } }
    else if (this.state === 'windup') { this.vx = approach(this.vx, -this.face * 0.6, 20 * dt); this.move(dt); this.rig.uFlashCol.value.set(1, 0.85, 0.7); if (Math.floor(this.tState * 16) % 2) this.flash = Math.max(this.flash, 0.22); if (this.tState > s.attack.wind) { this.go('lunge'); this.vx = this.face * s.attack.speed; if (s.attack.jump) this.vy = s.attack.jump; this.game.audio.play(s.attack.snd || 'enemyAttack', { vol: 0.6 }); } }
    else if (this.state === 'lunge') { this.move(dt); if (this.tState > s.attack.time || this.hitWall || (this.onGround && this.edge(this.face))) { if (this.edge(this.face) && this.onGround) this.vx = 0; this.go('recover'); } }
    else if (this.state === 'recover') { this.vx = approach(this.vx, 0, 26 * dt); this.move(dt); if (this.tState > (s.attack ? s.attack.rest || 0.5 : 0.5)) this.go('walk'); }
    else if (this.state === 'crouch') { this.vx = approach(this.vx, 0, 30 * dt); this.move(dt); if (this.tState > 0.38) { this.go('air'); this.vx = this.face * clamp(Math.abs(d) * 1.5, 4, s.hop.vx); this.vy = s.hop.vy; this.game.audio.play('enemyAttack', { vol: 0.5, rate: 1.3 }); } }
    else if (this.state === 'air') { this.move(dt); if (this.onGround && this.tState > 0.1) { this.vx = 0; this.go('recover'); } }
    else this.go('walk'); }
  draw(dt) { const st = this.state, atk = st === 'windup' || st === 'lunge' || st === 'crouch' || st === 'air'; this.rot = st === 'air' ? clamp(this.vy * 0.03, -0.5, 0.5) : 0; if (Math.abs(this.vx) < 0.2 && !atk) this.af -= dt; this.put(atk ? 'attack' : 'walk', atk ? 8 : 6 + Math.abs(this.vx) * 3, dt); }
}
// spiders that wait on a thread under the ceiling and drop
class Dropper extends Walker {
  build() { super.build(); const r = this.room; let cy = Math.floor(this.y) + 1; while (cy < r.h - 1 && !r.solid(Math.floor(this.x), cy) && cy - this.y < 9) cy++; if (r.solid(Math.floor(this.x), cy) && cy - this.y > 3) { this.ceil = cy; this.y = cy - 1.2 - this.seed * 1.5; this.state = 'hang'; this.thread = this.stage.line(0xb8c0c8, 0.55); } }
  think(dt) { if (this.state === 'hang') { this.y += Math.sin(this.t * 1.7 + this.seed * 6) * 0.004; if (Math.abs(this.dxP()) < 2.2 && this.dyP() < 0 && this.dyP() > -10 && this.los() || this.aggro) { this.go('fall'); this.game.audio.play('enemyAlert', { vol: 0.5, rate: 1.4 }); } return; }
    if (this.state === 'fall') { this.move(dt); if (this.onGround) { this.go('recover'); if (this.thread) { this.stage.unline(this.thread); this.thread = null; } } return; } super.think(dt); }
  draw(dt) { if (this.thread) this.stage.setLine(this.thread, this.x, this.ceil, this.x, this.y + this.h * 0.7); if (this.state === 'hang' || this.state === 'fall') { this.rot = Math.PI; this.put('walk', this.state === 'fall' ? 12 : 1.5, dt, this.h); this.rot = 0; } else super.draw(dt); }
  dispose() { if (this.thread) this.stage.unline(this.thread); super.dispose(); }
}
class Hopper extends Critter {
  think(dt) { const d = this.dxP(), near = this.sees(9, 5);
    if (this.state === 'idle') { this.vx = approach(this.vx, 0, 30 * dt); this.move(dt); if (near) this.face = d > 0 ? 1 : -1; if (this.onGround && this.tState > (near ? 0.55 + this.seed * 0.5 : 1.6 + this.seed * 2)) { if (!near && hash2(this.t * 10, 1, 2) < 0.5) this.face = -this.face; this.go('crouch'); if (near && hash2(this.t * 7, 3, 4) < 0.4) this.game.audio.play('croak', { vol: 0.5 }); } }
    else if (this.state === 'crouch') { this.move(dt); if (this.tState > 0.3) { this.go('air'); const far = near ? clamp(Math.abs(d) * 1.25, 3.5, 9) : 3; this.vx = this.face * far; this.vy = near ? 13.5 : 8; } }
    else if (this.state === 'air') { this.move(dt); if (this.hitWall) this.vx = -this.hitWall * 2; if (this.onGround && this.tState > 0.08) this.go('idle'); } }
  draw(dt) { this.rot = this.state === 'air' ? clamp(this.vy * 0.035, -0.6, 0.6) : 0; this.put(this.state === 'air' ? 'leap' : this.state === 'crouch' ? 'crouch' : (Math.sin(this.t * 2 + this.seed * 9) > 0.86 ? 'croak' : 'idle'), 2, dt); }
}
class Flyer extends Critter {
  build() { super.build(); this.spec.fly = true; const r = this.room; if (this.spec.hang) { let cy = Math.floor(this.y); while (cy < r.h - 1 && !r.solid(Math.floor(this.x), cy + 1) && cy - this.y < 10) cy++; if (r.solid(Math.floor(this.x), cy + 1)) { this.y = cy + 1 - this.h - 0.05; this.home.y = this.y - 2.5; this.state = 'hang'; } } this.wob = this.seed * 9; }
  fly(tx, ty, sp, dt, acc = 14) { const dx = tx - this.x, dy = ty - (this.y + this.h / 2), d = Math.hypot(dx, dy) || 1; this.vx = approach(this.vx, dx / d * sp, acc * dt); this.vy = approach(this.vy, dy / d * sp, acc * dt); this.glide(dt); }
  glide(dt) { const r = this.room; let nx = this.x + this.vx * dt, ny = this.y + this.vy * dt; if (r.solid(Math.floor(nx + Math.sign(this.vx) * this.hw), Math.floor(this.y + this.h / 2))) { this.vx = -this.vx * 0.5; nx = this.x; this.hitWall = 1; } if (r.solid(Math.floor(nx), Math.floor(ny + (this.vy > 0 ? this.h : 0)))) { this.vy = -this.vy * 0.5; ny = this.y; this.hitWall = 1; } if (r.inWater(nx, ny)) { this.vy = Math.abs(this.vy) + 2; ny = this.y; } this.x = clamp(nx, 1, r.w - 1); this.y = clamp(ny, 0.5, r.h - 1); }
  think(dt) { const s = this.spec, d = this.dxP(), sees = this.sees(s.sight || 10, 8); this.hitWall = 0;
    if (this.state === 'hang') { if ((this.distP() < 6.5 && this.los()) || this.aggro) { this.go('approach'); this.aggro = true; this.game.audio.play('flap', { vol: 0.5 }); } return; }
    if (this.state === 'idle') { const a = this.t * 0.8 + this.wob; this.fly(this.home.x + Math.cos(a) * 2.2, this.home.y + Math.sin(a * 1.7) * 0.9, s.speed * 0.5, dt, 6); if (sees || this.aggro) { this.go('approach'); this.aggro = true; } if (Math.abs(this.vx) > 0.3) this.face = this.vx > 0 ? 1 : -1; }
    else if (this.state === 'approach') { const side = (this.seed > 0.5 ? 1 : -1) * (Math.sin(this.t * 0.7 + this.wob) > -0.3 ? 1 : -1); const tx = this.P.x - side * (s.standoff || 3.4) + Math.sin(this.t * 3 + this.wob) * 0.8, ty = this.P.y + (s.height || 2.6) + Math.cos(this.t * 2.3 + this.wob) * 0.6; this.fly(tx, ty, s.speed, dt); this.face = d > 0 ? 1 : -1;
      if (this.tState > (s.cool || 1.1) && this.distP() < (s.strike || 6) && this.los()) this.go('windup'); if (this.distP() > 18) { this.go('idle'); this.aggro = false; } }
    else if (this.state === 'windup') { this.vx = approach(this.vx, -this.face * 1.5, 16 * dt); this.vy = approach(this.vy, 1.4, 16 * dt); this.glide(dt); if (Math.floor(this.tState * 16) % 2) this.flash = Math.max(this.flash, 0.2); this.rig.uFlashCol.value.set(1, 0.85, 0.7); if (this.tState > (s.wind || 0.34)) { const dx = this.P.x - this.x, dy = this.P.y + 0.35 - (this.y + this.h / 2), dd = Math.hypot(dx, dy) || 1; this.vx = dx / dd * s.dash; this.vy = dy / dd * s.dash; this.go('swoop'); this.game.audio.play(s.snd || 'flap', { vol: 0.6, rate: 1.2 }); } }
    else if (this.state === 'swoop') { this.glide(dt); if (this.tState > (s.dashTime || 0.5) || this.hitWall) this.go('rise'); }
    else if (this.state === 'rise') { this.fly(this.x - this.face * 2, this.P.y + (s.height || 2.6) + 1.5, s.speed, dt, 22); if (this.tState > 0.5) this.go('approach'); } }
  draw(dt) { this.rot = this.state === 'swoop' ? clamp(Math.atan2(this.vy, Math.abs(this.vx)) * 0.7, -0.9, 0.9) : clamp(this.vx * 0.03, -0.2, 0.2) * this.face; this.put(this.state === 'hang' ? 'hang' : 'fly', this.spec.fps || 14, dt, 0); }
}
class Swimmer extends Critter {
  build() { super.build(); this.spec.fly = true; const r = this.room; this.pool = this.game.view.poolAt(this.x, this.y) || this.game.view.pools.find(p => p.contains(this.x)) || null; if (this.pool) { this.y = Math.min(this.y, this.pool.top - 0.8); } this.depthY = this.y; }
  inPool(x, y) { return this.room.inWater(x, y) && this.room.inWater(x, y + this.h * 0.5); }
  think(dt) { const s = this.spec, p = this.P, pin = p.mode === 'swim' || this.room.inWater(p.x, p.y + 0.2); const d = this.dxP();
    if (this.state === 'leap') { this.vy -= G * dt; this.x += this.vx * dt; this.y += this.vy * dt; if (this.vy < 0 && this.room.inWater(this.x, this.y)) { this.go('idle'); if (this.pool) this.pool.splash(this.x, -1.2, 0.7); this.game.audio.play('splash', { vol: 0.4 }); } if (this.room.solid(Math.floor(this.x), Math.floor(this.y))) { this.vx = -this.vx; this.x += this.vx * dt * 2; } return; }
    let tx = this.x + this.face * 2, ty = this.depthY, sp = s.speed; const chase = pin && Math.abs(d) < 12 && Math.abs(this.dyP()) < 5;
    if (chase) { tx = p.x; ty = p.y + 0.2; sp = s.chase; this.face = d > 0 ? 1 : -1; }
    else if (s.leap && this.pool && this.tState > 1.6 && Math.abs(d) < 5 && this.dyP() > 0.3 && this.dyP() < 4.5 && Math.abs(this.y - (this.pool.top - 0.6)) < 1.2) { this.go('leap'); this.face = d > 0 ? 1 : -1; this.vx = clamp(d * 1.9, -9, 9); this.vy = 11 + this.dyP() * 2.2; this.pool.splash(this.x, 1.4, 0.6); this.game.audio.play('splashOut', { vol: 0.5 }); return; }
    const dx = tx - this.x, dy = ty - this.y, dd = Math.hypot(dx, dy) || 1; this.vx = approach(this.vx, dx / dd * sp, 12 * dt); this.vy = approach(this.vy, dy / dd * sp * 0.7, 10 * dt);
    const nx = this.x + this.vx * dt, ny = this.y + this.vy * dt; if (this.inPool(nx + this.face * this.hw, this.y)) this.x = nx; else { this.vx = 0; if (!chase) this.face = -this.face; } if (this.inPool(this.x, ny) && (!this.pool || ny < this.pool.top - 0.45 - this.h)) this.y = ny; else this.vy = 0; }
  draw(dt) { this.rot = this.state === 'leap' ? clamp(Math.atan2(this.vy, Math.abs(this.vx)), -1.2, 1.2) : clamp(this.vy * 0.08, -0.4, 0.4); const chase = Math.abs(this.vx) > this.spec.speed + 0.3 || this.state === 'leap'; this.put(chase && this.sheet.anims.attack ? 'attack' : 'swim', 6 + Math.abs(this.vx) * 2, dt, this.h / 2); }
  hurtBoxes() { return [{ x0: this.x - this.hw, y0: this.y, x1: this.x + this.hw, y1: this.y + this.h + 0.2 }]; }
}

// ---------- long bodies: centipedes and snakes ----------
class Chain extends Enemy {
  build() {
    const s = this.spec, R = s.R, key = s.key, rPx = this.rPx = s.r * TILE; this.n = s.len; this.sp = s.spacing; this.nodes = []; for (let i = 0; i < this.n; i++) this.nodes.push({ x: this.x - this.face * i * this.sp, y: this.y + s.r });
    // the body is one tube repainted each frame (rig Ribbon); the head is a baked sheet of tilts and expressions
    this.skin = art(key + 'skin', () => s.centi ? Art.centiSkin(s, s.spacing * TILE) : Art.snakeSkin(s, rPx));
    const head = art(key + 'head', () => s.centi ? Art.centiHead(rPx, R, s.seg.legCol) : Art.snakeHead(rPx * 1.25, s, s.eyeC));
    const len = this.n * this.sp * TILE, legPad = s.centi ? rPx * 2.2 * (s.seg.legK || 1) : 0, W = Math.ceil(len + rPx * 4 + legPad * 2 + 16), H = Math.min(W, Math.ceil(len * 0.5 + rPx * 6 + legPad + 80));
    this.pBody = this.rig.ribbon(W, H, 0); this.head = this.rig.add(head, 1); if (!s.centi) this.glow = this.rig.eye(s.eye || EYE, 0.07 * Math.sqrt(rPx / 5), 0.55); this.headOff = 0; this.rear = 0; this.slither = this.seed * 6;
  }
  follow() { const N = this.nodes, r = this.room; for (let i = 1; i < this.n; i++) { const a = N[i - 1], b = N[i]; let dx = b.x - a.x, dy = b.y - a.y; const d = Math.hypot(dx, dy) || 1; b.x = a.x + dx / d * this.sp; b.y = a.y + dy / d * this.sp; // rest on the floor
      if (!this.spec.fly) { b.y -= 0.05; const fy = Math.floor(b.y - this.spec.r); if (r.solid(Math.floor(b.x), fy)) b.y = fy + 1 + this.spec.r; } } }
  hurtBoxes() { const r = this.spec.r + 0.25, out = []; const n = this.spec.centi ? this.n : Math.min(this.n, 7); for (let i = 0; i < n; i += 2) { const p = this.nodes[i]; out.push({ x0: p.x - r - 0.3, y0: p.y - r, x1: p.x + r + 0.3, y1: p.y + r + 0.2 }); } return out; }
  hitBoxes() { const r = this.spec.r * 0.8, out = []; const n = this.spec.centi ? this.n : 3; for (let i = 0; i < n; i += (this.spec.centi ? 2 : 1)) { const p = this.nodes[i]; out.push({ x0: p.x - r, y0: p.y - r, x1: p.x + r, y1: p.y + r }); } return out; }
  place(dt) {
    const N = this.nodes, s = this.spec, f = this.face, n = this.n, rPx = this.rPx, rb = this.pBody, skin = this.skin; N[0].x = this.x + f * this.headOff; N[0].y = this.y + s.r + this.rear; this.follow();
    let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const p of N) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
    rb.begin((x0 + x1) / 2, Math.min((y0 + y1) / 2, y0 + rb.h / TILE / 2 - s.r - 0.3)); const mv = Math.min(1, Math.abs(this.vx) / 1.2); this.slither += Math.abs(this.vx) * dt * (s.centi ? 7 : 4.5);
    if (s.centi) {
      // plated body with a pair of legs per plate, stepping in a wave that runs down the animal
      const legL = rPx * 1.7 * (s.seg.legK || 1), near = s.seg.legCol, far = near.map(v => v * 0.5), high = (s.seg.legK || 1) > 1.5, pts = [];
      const leg = (p, a, c, back) => { const hx = rb.px(p.x), hy = rb.py(p.y) - rPx * 0.25, fy = rb.py(p.y) - rPx + Math.max(0, Math.sin(a)) * legL * 0.3, sx = (Math.cos(a) * 0.55 + (back ? 0.2 : 0)) * legL * f - f * legL * 0.15, kx = hx + sx * 0.45, ky = hy + legL * (high ? 0.62 : 0.2); rb.line(hx, hy, kx, ky, c); rb.line(kx, ky, hx + sx, fy, c); if (high) rb.put(kx, ky, near.map(v => v * 0.75), 253); };
      for (let i = 1; i < n; i++) leg(N[i], this.slither - i * 0.85 + Math.PI, far, true);
      for (let i = 0; i < n; i++) { const p = N[i], tail = i > n - 3 ? 1 - (i - (n - 3)) * 0.2 : 1; pts.push([rb.px(p.x), rb.py(p.y) - rPx * 0.12 + Math.sin(this.slither * 0.5 - i * 0.6) * 0.5 * mv, rPx * 0.9 * tail]); }
      const T = N[n - 1], tx = rb.px(T.x), ty = rb.py(T.y); for (const [dy, c] of [[0.5, far], [0.1, near]]) rb.line(tx, ty, tx - f * legL * 1.5, ty + legL * dy - rPx * 0.3, c);
      rb.tube(smoothChain(pts, 2), skin.R, { down: f, pat: skin.pat, s0: s.spacing * TILE * 0.5 });
      for (let i = 1; i < n; i++) leg(N[i], this.slither - i * 0.85, near, false);
    } else {
      // a slow wave travels down the body as it moves; the neck is narrower than the head, the tail runs to a point
      const calm = this.state === 'idle' || this.state === 'retract' ? 1 : 0.35, pts = [];
      for (let i = 0; i < n; i++) { const p = N[i], u = i / (n - 1), env = Math.min(1, Math.max(0, (i - 1) / 3)) * (1 - 0.45 * u), wave = (0.5 + 0.5 * Math.sin(this.slither - i * 0.95)) * rPx * 1.05 * env * (0.22 + 0.78 * mv) * calm;
        const taper = s.taper ? Math.max(0.24, 1 - Math.max(0, u - 0.45) * 1.5) : 1, neck = i === 0 ? 0.8 : i === 1 ? 0.84 : i === 2 ? 0.93 : 1; pts.push([rb.px(p.x), rb.py(p.y) + wave, Math.max(1.2, rPx * taper * neck)]); }
      rb.tube(smoothChain(pts, 2), skin.R, { down: f, pat: skin.pat });
    }
    rb.end(skin.ink);
    const open = this.state === 'strike' || this.state === 'hold' || this.state === 'volley' || this.state === 'spit' || this.state === 'windup' && this.tState > 0.3, ha = this.dead ? 0 : Math.atan2(N[0].y - N[1].y, (N[0].x - N[1].x) * f) * 0.6;
    if (s.centi) this.head.set(N[0].x, N[0].y - s.r * 0.12, ha, f, Math.floor(this.t * 3 + this.seed * 5) & 1);
    else { const T = Art.SNAKE_TILTS, hf = (open ? 1 : Math.sin(this.t * 2.3 + this.seed * 9) > 0.8 ? 2 : 0) * T.length + clamp(Math.round((ha - T[0]) / 0.25), 0, T.length - 1); this.head.set(N[0].x, N[0].y, 0, f, hf);
      const e = this.head.point(this.head.src.eyes[hf][0], this.head.src.eyes[hf][1]); this.glow.position.set(e[0], e[1], 0); this.glow.visible = !this.dead; }
  }
  dying(dt) { this.vx = approach(this.vx, 0, 10 * dt); this.move(dt, true); this.rig.uAlpha.value = clamp(1 - (this.tState - 0.3) / 0.4, 0, 1); this.rig.uFlash.value = this.tState < 0.12 ? 1 : 0; for (const n of this.nodes) { n.y -= dt * 2; } this.place(dt); if (this.tState > 0.7) this.remove = true; }
  draw(dt) { this.place(dt); }
}
class Centipede extends Chain {
  think(dt) { const s = this.spec; let sp = s.speed; if (s.burst) sp = (Math.sin(this.t * 2.2 + this.seed * 6) > -0.2) ? s.burst : 0.4; if (this.onGround && (this.wallAhead(this.face) || this.edge(this.face))) { this.face = -this.face; this.vx = 0; } this.vx = approach(this.vx, this.face * sp, 24 * dt); this.move(dt); }
}
class Snake extends Chain {
  think(dt) { const s = this.spec, d = this.dxP(), sees = this.sees(s.sight || 8, 2.6);
    if (this.state === 'idle') { if (this.onGround && (this.wallAhead(this.face) || this.edge(this.face))) { this.face = -this.face; this.vx = 0; } this.vx = approach(this.vx, this.face * s.speed, 16 * dt); this.move(dt); this.rear = approach(this.rear, 0, 2 * dt); this.headOff = approach(this.headOff, 0, 8 * dt);
      if (sees && this.tState > 0.7) { this.face = d > 0 ? 1 : -1; if (Math.abs(d) < s.reach + 0.6) { this.go('windup'); this.game.audio.play('hiss', { vol: 0.6 }); } else if (s.spit && Math.abs(d) < 11 && this.tState > 1.6) { this.go('spit'); this.game.audio.play('hiss', { vol: 0.5, rate: 1.3 }); } else this.vx = approach(this.vx, this.face * s.speed * 1.6, 30 * dt); } }
    else if (this.state === 'windup') { this.vx = approach(this.vx, 0, 30 * dt); this.move(dt); this.rear = approach(this.rear, 0.9, 5 * dt); this.headOff = approach(this.headOff, -0.7, 5 * dt); this.rig.uFlashCol.value.set(1, 0.85, 0.7); if (this.tState > 0.3 && Math.floor(this.tState * 18) % 2) this.flash = Math.max(this.flash, 0.22); if (this.tState > s.wind) { this.go('strike'); this.game.audio.play('bite', { vol: 0.7 }); } }
    else if (this.state === 'strike') { this.headOff = approach(this.headOff, s.reach, 34 * dt); this.rear = approach(this.rear, 0.25, 9 * dt); this.move(dt); if (this.headOff >= s.reach || this.room.solid(Math.floor(this.x + this.face * (this.headOff + 0.4)), Math.floor(this.y + 0.5))) this.go('hold'); }
    else if (this.state === 'hold') { this.move(dt); if (this.tState > 0.22) this.go('retract'); }
    else if (this.state === 'retract') { this.headOff = approach(this.headOff, 0, 6 * dt); this.rear = approach(this.rear, 0, 3 * dt); this.move(dt); if (this.tState > 0.75) this.go('idle'); }
    else if (this.state === 'spit') { this.vx = approach(this.vx, 0, 30 * dt); this.move(dt); this.rear = approach(this.rear, 1.1, 5 * dt); if (this.tState > 0.5 && !this.spat) { this.spat = true; const dx = this.P.x - this.x, T = clamp(Math.abs(dx) / 9, 0.45, 1.1); this.stage.enemyShot({ x: this.x + this.face * 0.5, y: this.y + 1.2, vx: dx / T, vy: (this.P.y - this.y - 0.8) / T + 0.5 * 26 * T, grav: 26, color: 0x9be06a, r: 0.22 }); this.game.audio.play('enemyAttack', { vol: 0.5, rate: 1.5 }); } if (this.tState > 0.9) { this.spat = false; this.go('idle'); } } }
  hitBoxes() { const p = this.nodes[0], r = this.spec.r; const out = [{ x0: p.x - r, y0: p.y - r, x1: p.x + r, y1: p.y + r }]; if (this.state === 'strike' || this.state === 'hold') { const a = Math.min(this.x, p.x), b = Math.max(this.x, p.x); out.push({ x0: a, y0: p.y - r, x1: b, y1: p.y + r }); } return out; }
}

// ---------- cats, minks and weasels ----------
class Stalker extends Enemy {
  build() {
    const s = this.spec, k = s.scale, key = s.key;
    // sizes as the hitbox has always used them; the art derives its own (slightly leggier) proportions from the same spec
    this.L = 44 * k * (s.long || 1); this.br = 8.5 * k * (s.slim || 1); this.legL = 15 * k * (s.shortLeg || 1); this.hs = 8.5 * k * (s.headK || 1);
    const S = this.S = art(key + 'S', () => Art.stalkerSpec(s)), body = art(key + 'b', () => Art.stalkerBody(S)), head = art(key + 'h', () => Art.stalkerHead(S)), R = s.R;
    // tail: a verlet chain, repainted every frame as one shaded, outlined tube (see Ribbon)
    this.tailN = s.tailN || 9; this.tailSeg = (s.tailSeg || 3.2) * k; this.tailR = (s.tailR || 2.6) * k * (1 + S.fluff * 0.6); this.tail = [];
    for (let i = 0; i < this.tailN; i++) this.tail.push({ x: this.x, y: this.y + 1, px: this.x, py: this.y + 1 });
    const span = Math.ceil(this.tailN * this.tailSeg + this.tailR + 6) * 2; this.pTail = this.rig.ribbon(span, span, -5);
    this.tailRamps = { R, dark: [R[0].map(v => v * 0.72), R[0], R[1], R[2]], tip: s.tailTip || null, ink: Art.inkOf(R) };
    this.pBody = this.rig.add(body, 0); this.pHead = this.rig.add(head, 3);
    this.glow = this.rig.eye(s.eye || EYE, 0.085 * Math.sqrt(k), 0.6); this.glow2 = this.rig.eye(s.eye || EYE, 0.2 * Math.sqrt(k), 0.07);
    this.hw = this.L / TILE / 2 * 0.8; this.h = (this.legL + this.br * 1.6) / TILE; this.stride = 0; this.headA = 0; this.snarl = 0; this.airA = 0;
  }
  think(dt) { const s = this.spec, p = this.P, d = this.dxP(), ad = Math.abs(d), sees = this.sees(s.sight || 13, 6);
    switch (this.state) {
      case 'idle': { if (this.onGround && (this.wallAhead(this.face) || this.edge(this.face))) this.face = -this.face; this.vx = approach(this.vx, this.face * s.walk, 12 * dt); this.move(dt); if (sees || this.aggro) { this.aggro = true; this.go('notice'); this.face = d > 0 ? 1 : -1; this.game.audio.play(s.cry || 'meow', { vol: 0.6 }); } break; }
      case 'notice': { this.vx = approach(this.vx, 0, 30 * dt); this.move(dt); if (this.tState > 0.42) this.go('chase'); break; }
      case 'chase': { this.face = d > 0 ? 1 : -1; const blocked = this.onGround && (this.wallAhead(this.face) || this.edge(this.face)); const want = ad < s.swipeRange * 0.7 ? 0 : s.run; this.vx = approach(this.vx, blocked ? 0 : this.face * want, 26 * dt); this.move(dt);
        if (this.onGround && this.tState > (s.cool || 0.5)) { if (ad < s.swipeRange && Math.abs(this.dyP()) < 1.6) this.go('swipeWind'); else if ((ad < s.pounceRange && (ad > s.swipeRange + 1 || Math.abs(this.dyP()) > 1.5 || blocked)) && this.dyP() < 6 && this.los()) this.go('crouch'); }
        if (this.distP() > 26) { this.aggro = false; this.go('idle'); } if (this.hitsRecent > 2.6 && this.onGround) { this.hitsRecent = 0; this.go('hop'); this.vx = -this.face * 9; this.vy = 9; } break; }
      case 'crouch': { this.vx = approach(this.vx, 0, 40 * dt); this.move(dt); this.face = d > 0 ? 1 : -1; this.rig.uFlashCol.value.set(1, 0.9, 0.75); if (this.tState > s.wind * 0.5 && Math.floor(this.tState * 16) % 2) this.flash = Math.max(this.flash, 0.16); if (this.tState > s.wind) { const T = clamp(ad / 14, 0.34, 0.62), dy = p.y - this.y; this.vx = clamp(d / T, -15, 15); this.vy = clamp(dy / T + 0.5 * G * T, 7, 22); this.go('pounce'); this.game.audio.play('enemyAttack', { vol: 0.7, rate: 0.8 }); } break; }
      case 'pounce': { this.move(dt); if (this.hitWall) this.vx = 0; if (this.onGround && this.tState > 0.1) { this.go('recover'); this.vx *= 0.3; this.game.renderer.shake = Math.max(this.game.renderer.shake, 0.12 * s.scale); } break; }
      case 'swipeWind': { this.vx = approach(this.vx, -this.face * 1.5, 30 * dt); this.move(dt); this.rig.uFlashCol.value.set(1, 0.9, 0.75); if (Math.floor(this.tState * 18) % 2) this.flash = Math.max(this.flash, 0.16); if (this.tState > 0.24) { this.go('swipe'); this.vx = this.face * 7; this.game.audio.play('swingBig', { vol: 0.6, rate: 0.9 }); } break; }
      case 'swipe': { this.vx = approach(this.vx, 0, 26 * dt); this.move(dt); if (this.tState > 0.2) this.go('recover'); break; }
      case 'hop': { this.move(dt); if (this.onGround && this.tState > 0.1) this.go('chase'); break; }
      case 'recover': { this.vx = approach(this.vx, 0, 22 * dt); this.move(dt); if (this.tState > (s.rest || 0.55)) this.go('chase'); break; }
      default: this.go('idle'); } }
  hitBoxes() { const out = [{ x0: this.x - this.hw * 0.8, y0: this.y + 0.1, x1: this.x + this.hw * 0.8, y1: this.y + this.h * 0.9 }]; if (this.state === 'swipe') out.push({ x0: this.face > 0 ? this.x : this.x - this.spec.swipeRange - 0.4, y0: this.y, x1: this.face > 0 ? this.x + this.spec.swipeRange + 0.4 : this.x, y1: this.y + this.h + 0.5 }); return out; }
  hurtBoxes() { return [{ x0: this.x - this.hw - 0.35, y0: this.y, x1: this.x + this.hw + 0.35, y1: this.y + this.h + 0.3 }]; }
  stunned(dt) { super.stunned(dt); }
  draw(dt) {
    const s = this.spec, f = this.face, k = 1 / TILE, st = this.state, B = this.pBody.src, A = B.anims, air = !this.onGround, sp = Math.abs(this.vx), run = sp > s.walk + 1;
    // pick the body frame: the art is a hand-animated sheet, the feet advance exactly one stride per cycle
    this.stride += sp * dt * TILE / (run ? B.strideRun : B.strideWalk); let fr, rot = 0;
    const cyc = (a, n = A[a][1]) => A[a][0] + ((Math.floor(this.stride * n) % n) + n) % n;
    if (this.dead) { fr = A.air[0] + 3; rot = (this.spin || 0) * 0.5; }
    else if (air) { this.airA = approach(this.airA, clamp(Math.atan2(this.vy, sp + 3), -0.7, 0.7), 6 * dt); fr = A.air[0] + clamp(Math.round((0.6 - this.airA) / 0.3), 0, 4); }
    else { this.airA = 0;
      if (st === 'crouch') fr = this.tState < 0.06 ? A.half[0] : A.crouch[0] + (this.tState > s.wind * 0.4 ? Math.floor(this.t * 11) & 1 : 0);
      else if (st === 'swipeWind') fr = A.swipe[0];
      else if (st === 'swipe') fr = A.swipe[0] + (this.tState < 0.09 ? 1 : 2);
      else if (st === 'notice') fr = A.notice[0];
      else if (st === 'recover' && this.tState < 0.28) fr = A.half[0];
      else if (sp > 0.35) fr = run ? cyc('run') : cyc('walk');
      else fr = A.stand[0]; }
    this.pBody.set(this.x, this.y, rot, f, fr);
    // head: tracks the rat in five baked tilts, snarls when it means it
    const hp = this.pBody.point(B.head[fr][0], B.head[fr][1]); let look = 0; if (this.aggro && !this.dead) look = clamp(Math.atan2(this.P.y + 0.4 - hp[1], Math.abs(this.P.x - hp[0]) + 0.5), -0.6, 0.6); this.headA = approach(this.headA, look + this.airA * 0.6, 5 * dt);
    this.snarl = (st === 'pounce' || st === 'swipe' || st === 'swipeWind' || (st === 'crouch' && this.tState > s.wind * 0.6) || st === 'notice' || st === 'dash' || st === 'dashWind' || st === 'yowl') ? 1 : 0;
    const hf = this.snarl * Art.TILTS.length + clamp(Math.round((this.headA + 0.5) / 0.25), 0, 4), H = this.pHead.src; this.pHead.set(hp[0], hp[1], rot, f, hf);
    const e = this.pHead.point(H.eyes[hf][0], H.eyes[hf][1]); this.glow.position.set(e[0], e[1], 0); this.glow2.position.set(e[0], e[1], 0); this.glow.visible = this.glow2.visible = !this.dead;
    // tail: a trailing chain with a lazy curl, lashing when about to spring
    const T = this.tail, seg = this.tailSeg * k, tp = this.pBody.point(B.tail[fr][0], B.tail[fr][1]); let ax = tp[0], ay = tp[1]; const lash = st === 'crouch' || st === 'swipeWind' ? Math.sin(this.t * 22) * 0.9 : Math.sin(this.t * 2.1 + this.seed * 5) * 0.35;
    for (let i = 0; i < this.tailN; i++) { const n = T[i]; const vx = (n.x - n.px) * 0.9, vy = (n.y - n.py) * 0.9; n.px = n.x; n.py = n.y; const curl = (s.tailUp ?? 0.9) * (i / this.tailN) * 1.4 + lash * (i / this.tailN); n.x += vx - f * 0.012 + Math.cos(Math.PI / 2 + f * (Math.PI / 2 - curl * 0.9)) * 0.004; n.y += vy + (curl - 0.55) * 0.012;
      let dx = n.x - ax, dy = n.y - ay; const dd = Math.hypot(dx, dy) || 1; n.x = ax + dx / dd * seg; n.y = ay + dy / dd * seg; if (this.room.solid(Math.floor(n.x), Math.floor(n.y - 0.08))) n.y = Math.floor(n.y - 0.08) + 1.08; ax = n.x; ay = n.y; }
    const rb = this.pTail.begin(tp[0], tp[1]), TR = this.tailRamps, N = this.tailN, taper = s.tailTaper ?? 0.45, S = this.S, total = N * this.tailSeg, bushy = S.must || S.fluff;
    const pts = [[rb.px(tp[0] + f * 3 * k), rb.py(tp[1]), this.tailR], [rb.px(tp[0]), rb.py(tp[1]), this.tailR]]; for (let i = 0; i < N; i++) { const u = (i + 1) / N; pts.push([rb.px(T[i].x), rb.py(T[i].y), Math.max(1.3, this.tailR * (bushy ? (0.8 + 0.5 * Math.sin(Math.min(1, u * 1.6) * Math.PI * 0.62)) * (u > 0.82 ? 1 - (u - 0.82) * 3 : 1) : 1 - u * taper))]); }
    const ring = S.pattern === 'tabby' ? Math.max(5, 5.5 * s.scale) : 0, tipFrom = total * (s.tailTipK ?? (S.pattern === 'tabby' ? 0.86 : 0.8));
    rb.tube(smoothChain(pts, 3), TR.R, { flip: f, s0: -3, pat: (sd, v) => (TR.tip && sd > tipFrom ? TR.tip : ring && (sd > tipFrom || (sd % ring) > ring * 0.62) ? TR.dark : null) }); rb.end(TR.ink);
  }
}

// ---------- birds ----------
class Bird extends Enemy {
  build() { const s = this.spec, R = s.R, k = s.scale; this.spec.fly = true; const key = s.key; this.Lb = 30 * k; this.wl = 30 * k * (s.wingK || 1);
    const far = dimR(R, 0.6); this.pWingF = this.rig.add(art(key + 'wf', () => Art.wing(this.wl, far, s.tip && s.tip.map(v => v * 0.6))), -3); this.pTail = this.rig.add(art(key + 'tl', () => Art.tailFan(16 * k, R, s.tailTip)), -2); this.pBody = this.rig.add(art(key + 'b', () => Art.birdBody(this.Lb, R, s.kind, s.belly)), 0);
    this.pHead = this.rig.add(art(key + 'h', () => Art.birdHead(6.2 * k * (s.headK || 1), R, s.kind, s.beak, s.eyeRGB)), 1); this.pWing = this.rig.add(art(key + 'w', () => Art.wing(this.wl, R, s.tip)), 2); this.glow = this.rig.eye(s.eye || EYE, 0.22 * k, 0.9);
    this.hw = 0.55 * k; this.h = 0.75 * k; this.flap = this.seed * 6; this.pitch = 0; this.perched = this.room.solid(Math.floor(this.x), Math.floor(this.y - 0.6)) && !s.noPerch; if (!this.perched) { this.home.y = this.y; } this.state = this.perched ? 'perch' : 'idle'; this.orb = this.seed * 6; }
  glide(dt) { const r = this.room; let nx = this.x + this.vx * dt, ny = this.y + this.vy * dt; this.hitWall = 0; if (r.solid(Math.floor(nx + Math.sign(this.vx) * this.hw), Math.floor(this.y + this.h / 2))) { nx = this.x; this.vx *= -0.4; this.hitWall = 1; } if (r.solid(Math.floor(nx), Math.floor(ny + (this.vy > 0 ? this.h : 0)))) { ny = this.y; this.hitGround = this.vy < 0; this.vy *= -0.3; this.hitWall = 1; } else this.hitGround = false; if (r.inWater(nx, ny + 0.2)) { ny = this.y; this.vy = 3; } this.x = clamp(nx, 1, r.w - 1); this.y = clamp(ny, 0.3, r.h - 1); }
  steer(tx, ty, sp, dt, acc = 16) { const dx = tx - this.x, dy = ty - this.y, d = Math.hypot(dx, dy) || 1; this.vx = approach(this.vx, dx / d * sp, acc * dt); this.vy = approach(this.vy, dy / d * sp, acc * dt); this.glide(dt); }
  think(dt) { const s = this.spec, p = this.P, d = this.dxP(), sees = this.sees(s.sight || 14, 10);
    switch (this.state) {
      case 'perch': { if (sees && this.distP() < (s.wake || 9) || this.aggro) { this.aggro = true; this.go('rise'); this.vy = 7; this.game.audio.play('flap', { vol: 0.7 }); } this.face = d > 0 ? 1 : -1; break; }
      case 'idle': { this.orb += dt * 0.5; this.steer(this.home.x + Math.cos(this.orb) * 4, this.home.y + Math.sin(this.orb * 2) * 1.2, s.speed * 0.6, dt, 8); if (Math.abs(this.vx) > 0.4) this.face = this.vx > 0 ? 1 : -1; if (sees || this.aggro) { this.aggro = true; this.go('circle'); this.game.audio.play(s.cry || 'screech', { vol: 0.5 }); } break; }
      case 'rise': { this.steer(this.x + this.face * 1, p.y + s.height, s.speed, dt, 26); if (this.tState > 0.6) this.go('circle'); break; }
      case 'circle': { this.orb += dt * (s.orbit || 1.1); const tx = p.x + Math.cos(this.orb) * (s.radius || 5.5), ty = p.y + s.height + Math.sin(this.orb * 1.7) * 0.8; this.steer(tx, ty, s.speed, dt); if (Math.abs(this.vx) > 0.5) this.face = this.vx > 0 ? 1 : -1;
        if (this.tState > (s.cool || 1.6) && this.los() && this.distP() < 12 && (!s.stoop || Math.abs(d) < 2.2)) { this.go('windup'); this.face = d > 0 ? 1 : -1; this.game.audio.play(s.cry || 'screech', { vol: 0.7, rate: 1.1 }); } if (this.distP() > 30) { this.aggro = false; this.go('idle'); this.home.x = this.x; this.home.y = this.y; } break; }
      case 'windup': { this.vx = approach(this.vx, s.stoop ? 0 : -this.face * 2, 20 * dt); this.vy = approach(this.vy, s.stoop ? 0.5 : 2.4, 20 * dt); this.glide(dt); this.face = d > 0 ? 1 : -1; this.rig.uFlashCol.value.set(1, 0.9, 0.75); if (Math.floor(this.tState * 16) % 2) this.flash = Math.max(this.flash, 0.18); if (this.tState > s.wind) { const dx = p.x - this.x, dy = p.y + 0.3 - this.y, dd = Math.hypot(dx, dy) || 1; this.vx = dx / dd * s.dive; this.vy = dy / dd * s.dive; this.go('dive'); this.game.audio.play('swingBig', { vol: 0.6, rate: 0.7 }); } break; }
      case 'dive': { this.glide(dt); if (this.hitGround && s.stoop) { this.go('stuck'); this.vx = 0; this.vy = 0; this.game.renderer.shake = Math.max(this.game.renderer.shake, 0.25); this.game.audio.play('land', { vol: 0.9 }); this.stage.burst(this.x, this.y, 8, 0x9a9488); } else if (this.tState > (s.diveTime || 0.6) || this.hitWall) this.go('climb'); break; }
      case 'stuck': { if (this.tState > 0.85) { this.go('climb'); this.vy = 6; } break; }
      case 'climb': { this.steer(this.x + this.face * 3, p.y + s.height + 1, s.speed * 1.2, dt, 30); if (this.tState > 0.7) this.go('circle'); break; } } }
  hurtBoxes() { return [{ x0: this.x - this.hw - 0.45, y0: this.y - 0.2, x1: this.x + this.hw + 0.45, y1: this.y + this.h + 0.35 }]; }
  draw(dt) { const s = this.spec, f = this.face, k = 1 / TILE, st = this.state, kk = s.scale; const perched = st === 'perch' || st === 'stuck'; const div = st === 'dive';
    const rate = perched ? 0 : div ? 0 : st === 'windup' ? 15 : (st === 'rise' || st === 'climb' ? 12 : 7.5 / Math.sqrt(kk)); this.flap += dt * rate; const fl = perched ? -1.25 : div ? 1.05 : Math.sin(this.flap) * 0.95 + 0.1;
    const wantP = div ? clamp(Math.atan2(this.vy, Math.abs(this.vx)), -1.3, 0.3) : perched ? 0.45 : clamp(this.vy * 0.04, -0.3, 0.35); this.pitch = approach(this.pitch, this.dead ? (this.spin || 0) : wantP, 9 * dt);
    const cx = this.x, cy = this.y + this.h * 0.5 + (perched ? 0 : Math.sin(this.flap) * -1.2 * k), c = Math.cos(this.pitch), sn = Math.sin(this.pitch); const at = (lx, ly) => [cx + f * (lx * c - ly * sn) * k * kk, cy + (lx * sn + ly * c) * k * kk];
    this.pBody.set(cx, cy, this.pitch, f, 0); const sh = at(3, 4), tl = at(-11, -1), hd = at(13, 6);
    this.pTail.set(tl[0], tl[1], this.pitch + (perched ? -0.5 : 0.05), f, 0); this.pWingF.set(sh[0], sh[1], this.pitch + Math.PI * 0.5 + fl * 1.05 + 0.25, f, 0, 1, 1); this.pWing.set(sh[0], sh[1], this.pitch + Math.PI * 0.5 + fl * 1.05 - 0.15, f, 0, 1, 1);
    let look = this.aggro && !this.dead ? clamp(Math.atan2(this.P.y - hd[1], Math.abs(this.P.x - hd[0]) + 0.5), -0.9, 0.5) : 0; this.pHead.set(hd[0], hd[1], div ? this.pitch : look * 0.7, f, st === 'windup' || st === 'dive' ? 1 : 0);
    const e = this.pHead.point(this.pHead.src.eye[0], this.pHead.src.eye[1]); this.glow.position.set(e[0], e[1], 0); this.glow.visible = !this.dead; }
  dying(dt) { this.vy -= G * dt; this.x += this.vx * dt; this.y += this.vy * dt; this.spin = (this.spin || 0) + dt * 7; this.rig.uAlpha.value = clamp(1 - (this.tState - 0.35) / 0.4, 0, 1); this.rig.uFlash.value = this.tState < 0.12 ? 1 : 0; this.draw(dt); if (this.tState > 0.75 || this.room.solid(Math.floor(this.x), Math.floor(this.y))) this.remove = true; }
}

// ---------- the roster ----------
const C = Art.CRITTERS;
const cat = (key, scale, R, o = {}) => ({ cls: Stalker, key, scale, R, head: 'cat', walk: 1.6, run: 7.2, swipeRange: 2.0 * scale, pounceRange: 9, wind: 0.5, mass: 2.4 * scale, tailUp: 1.0, ...o });
const mustelid = (key, scale, R, o = {}) => ({ cls: Stalker, key, scale, R, head: 'mink', long: 1.25, slim: 0.72, shortLeg: 0.62, headK: 0.85, walk: 2.2, run: 9, swipeRange: 1.7, pounceRange: 7.5, wind: 0.36, rest: 0.4, cool: 0.35, mass: 1.6, tailUp: 0.25, tailR: 3.4, tailTaper: 0.2, tailN: 7, cry: 'hiss', ...o });
export const ROSTER = {
  'Drain Roach': { cls: Walker, key: 'roach', art: () => C.roach(ramp(0x2a1a14, 0x5a3622, 0x8a5a34, 0xb88a54)), hw: 0.3, h: 0.34, speed: 1.9, chase: 4.6, sight: 5, mass: 0.6 },
  'Gutter Leech': { cls: Swimmer, key: 'leech', art: () => C.leech(ramp(0x1c0f14, 0x4a1f2a, 0x7a3440, 0xa85a5e)), hw: 0.4, h: 0.3, speed: 1.2, chase: 3.4, mass: 0.6 },
  'Sewer Centipede': { cls: Centipede, key: 'scenti', centi: true, R: ramp(0x2c120e, 0x6a2c1c, 0xa8502c, 0xd88a4a), len: 11, spacing: 0.3, r: 0.17, seg: { legs: true, plate: true, legCol: [200, 150, 90] }, speed: 2.6, hw: 0.3, h: 0.4, mass: 1.2 },
  'Drain Bat': { cls: Flyer, key: 'dbat', art: () => C.bat(ramp(0x1c1a22, 0x3c3644, 0x5e5666, 0x8a8290)), hw: 0.4, h: 0.5, py: 20, hang: true, speed: 4.6, dash: 11, eye: RED, mass: 0.7 },
  'Snapjaw Crayfish': { cls: Walker, key: 'cray', art: () => C.crayfish(ramp(0x2a0f0c, 0x6a2418, 0xa8442a, 0xd87a4a)), hw: 0.5, h: 0.5, speed: 1.3, sight: 5, attack: { range: 3.2, wind: 0.42, speed: 9.5, time: 0.24, rest: 0.6, snd: 'bite' }, mass: 1.6 },
  'Weir Frog': { cls: Hopper, key: 'frog', art: () => C.frog(ramp(0x1c2a14, 0x3a5a24, 0x5c8a34, 0x9ab85a)), hw: 0.36, h: 0.5, mass: 0.9 },
  'Mitten Crab': { cls: Walker, key: 'crab', art: () => C.crab(ramp(0x241c12, 0x4e4224, 0x7c6c3a, 0xb0a060)), hw: 0.48, h: 0.55, speed: 1.5, sight: 4, attack: { range: 2.0, wind: 0.36, speed: 7, time: 0.16, rest: 0.55, snd: 'bite' }, mass: 2 },
  'Marsh Dragonfly': { cls: Flyer, key: 'dfly', art: () => C.dragonfly(ramp(0x0e2a2c, 0x1c5a5e, 0x2e9090, 0x6ad0c4)), hw: 0.45, h: 0.4, py: 13, speed: 6.5, dash: 14, wind: 0.28, dashTime: 0.36, standoff: 4.5, height: 1.8, fps: 24, mass: 0.6 },
  'Pike Fry': { cls: Swimmer, key: 'pike', art: () => C.fish(ramp(0x12241a, 0x2c5236, 0x52824a, 0x9ab46a), 30, 1), hw: 0.5, h: 0.4, speed: 1.8, chase: 5.2, leap: true, mass: 1 },
  'Water Snake': { cls: Snake, key: 'wsnake', R: ramp(0x18220e, 0x3a4a1c, 0x62742c, 0x98a84c), len: 16, spacing: 0.24, r: 0.16, taper: true, seg: { belly: [[190, 190, 120], [220, 220, 160]], band: [30, 40, 16] }, speed: 1.9, reach: 3.0, wind: 0.55, hw: 0.3, h: 0.4, mass: 1.4 },
  'Pipe Spider': { cls: Dropper, key: 'pspider', art: () => C.spider(Object.assign(ramp(0x0e0c12, 0x26222c, 0x443e4c, 0x6a6474), { mark: [230, 60, 50] }), 1), hw: 0.4, h: 0.5, speed: 2.2, chase: 3.4, sight: 7, hop: { range: 5, vx: 8, vy: 10 }, eye: RED, mass: 1 },
  'Soot Bat': { cls: Flyer, key: 'sbat', art: () => C.bat(ramp(0x0a0a0e, 0x1c1a22, 0x34303c, 0x565060)), hw: 0.4, h: 0.5, py: 20, hang: true, speed: 5.6, dash: 13.5, cool: 0.8, eye: RED, mass: 0.7 },
  'Rust Shrew': { cls: Walker, key: 'shrew', art: () => C.shrew(ramp(0x2a140c, 0x6a3418, 0xa85a2a, 0xd89a5a)), hw: 0.45, h: 0.45, speed: 2.4, chase: 4.4, sight: 8, attack: { range: 5.5, wind: 0.34, speed: 12, time: 0.42, rest: 0.5, cool: 0.7 }, eye: RED, mass: 1.2 },
  'Pump Viper': { cls: Snake, key: 'viper', R: ramp(0x241008, 0x5c2a12, 0x9a4e1e, 0xd88a3a), len: 18, spacing: 0.25, r: 0.18, taper: true, pattern: 'diamond', seg: { belly: [[220, 190, 130], [240, 220, 170]], band: [40, 16, 8] }, speed: 1.7, reach: 3.4, wind: 0.5, spit: true, hw: 0.3, h: 0.45, mass: 1.6, eye: 0x9be06a },
  'Rail Centipede': { cls: Centipede, key: 'rcenti', centi: true, R: ramp(0x0e1620, 0x24384a, 0x426278, 0x7aa0b0), len: 14, spacing: 0.3, r: 0.18, seg: { legs: true, plate: true, legCol: [200, 180, 120] }, speed: 3.6, hw: 0.3, h: 0.42, mass: 1.4 },
  'Wire Spider': { cls: Dropper, key: 'wspider', art: () => C.spider(ramp(0x2a2620, 0x5e5648, 0x928874, 0xc8c0a8), 1.05), hw: 0.42, h: 0.52, speed: 2.4, chase: 3.8, sight: 8, hop: { range: 6, vx: 9.5, vy: 11.5 }, mass: 1 },
  'Blind Catfish': { cls: Swimmer, key: 'catfish', art: () => C.fish(Object.assign(ramp(0x2a2a30, 0x5a5a62, 0x8e8e94, 0xc8c8c8), { whisk: true }), 42, 1.25), hw: 0.7, h: 0.5, speed: 1.4, chase: 4.6, mass: 2 },
  'Stray Kitten': cat('kitten', 0.72, ramp(0x2a2a30, 0x55555e, 0x84848c, 0xb4b4b8), { stripes: 7, belly: [[170, 170, 172], [214, 214, 214]], headK: 1.2, run: 6.4, pounceRange: 7, wind: 0.55, mass: 1.5 }),
  'Tunnel Mink': mustelid('mink', 1.0, ramp(0x140c0a, 0x30201a, 0x52382c, 0x7c5a46), { belly: [[110, 84, 66], [150, 120, 96]] }),
  'House Centipede': { cls: Centipede, key: 'hcenti', centi: true, R: ramp(0x3a3018, 0x7a6a3a, 0xb8a868, 0xe0d8a0), len: 10, spacing: 0.28, r: 0.15, seg: { legs: true, plate: true, legCol: [230, 220, 170], legK: 2.3, stripe: [70, 56, 30] }, speed: 3, burst: 7.5, hw: 0.3, h: 0.4, mass: 1 },
  'Wolf Spider': { cls: Walker, key: 'wolf', art: () => C.spider(ramp(0x1c140e, 0x45321f, 0x755a3a, 0xa88c60), 1.3), hw: 0.52, h: 0.6, speed: 2.6, chase: 5.6, sight: 9, hop: { range: 4.5, vx: 9, vy: 9.5 }, eye: EYE, mass: 1.5 },
  'Cellar Snake': { cls: Snake, key: 'csnake', R: ramp(0x0e0e10, 0x26262a, 0x44444a, 0x707078), len: 20, spacing: 0.25, r: 0.19, taper: true, pattern: 'rings', seg: { belly: [[214, 180, 60], [240, 214, 110]], band: [214, 180, 60] }, speed: 2.1, reach: 3.8, wind: 0.46, hw: 0.3, h: 0.45, mass: 1.8 },
  'Wall Weasel': mustelid('weasel', 0.92, ramp(0x3a2412, 0x7a4e26, 0xb07a3e, 0xd8a868), { belly: [[232, 222, 196], [248, 244, 232]], run: 10, wind: 0.3 }),
  'Alley Cat': cat('alley', 1.0, ramp(0x4a2410, 0x8e4a1c, 0xc8782c, 0xeaa854), { stripes: 6, belly: [[236, 210, 170], [248, 236, 214]] }),
  'Garden Wasp': { cls: Flyer, key: 'wasp', art: () => C.wasp(ramp(0x221c14, 0x6a5020, 0xc89a30, 0xf0d060)), hw: 0.32, h: 0.4, py: 14, speed: 7.5, dash: 15, wind: 0.24, dashTime: 0.3, cool: 0.7, standoff: 3, height: 2, fps: 26, mass: 0.5 },
  'Rook': { cls: Bird, key: 'rook', kind: 'crow', scale: 1.0, R: ramp(0x08080c, 0x1a1a22, 0x30303c, 0x50505e), beak: [150, 150, 150], speed: 6.5, dive: 14, height: 4.6, wind: 0.42, mass: 1.4 },
  'Magpie': { cls: Bird, key: 'magpie', kind: 'magpie', scale: 0.9, R: ramp(0x0a0a10, 0x1c1c28, 0x34344a, 0x5a5a78), belly: [[220, 220, 224], [246, 246, 246]], tip: [60, 110, 190], tailTip: [40, 90, 120], beak: [40, 40, 44], speed: 7.5, dive: 15, height: 3.6, wind: 0.34, cool: 1.1, radius: 4.5, orbit: 1.6, mass: 1.2 },
  'Garden Adder': { cls: Snake, key: 'adder', R: ramp(0x1a1a1c, 0x48484a, 0x7a7a72, 0xb0ae9c), len: 17, spacing: 0.24, r: 0.17, taper: true, pattern: 'zigzag', seg: { belly: [[150, 150, 140], [190, 190, 176]], band: [16, 16, 18] }, speed: 2.2, reach: 3.6, wind: 0.4, hw: 0.3, h: 0.42, mass: 1.6, eye: RED },
  'Kestrel': { cls: Bird, key: 'kestrel', kind: 'raptor', scale: 1.05, R: ramp(0x3a1c10, 0x7a4220, 0xb06c38, 0xdca468), belly: [[232, 214, 180], [246, 236, 214]], tip: [40, 30, 30], tailTip: [30, 26, 26], beak: [230, 190, 60], speed: 7, dive: 23, height: 7, wind: 0.6, stoop: true, cool: 1.4, radius: 2.5, noPerch: true, mass: 1.6, eye: 0xffd040 },
  'Roof Cat': cat('roof', 1.16, ramp(0x08080a, 0x18181c, 0x2c2c32, 0x48484e), { belly: [[220, 220, 220], [246, 246, 246]], run: 8, pounceRange: 10.5, wind: 0.42, eye: 0x9cff7a, eyeRGB: [156, 255, 122] }),
};
// The rat grew, and so did everything that hunts it: cats and birds tower over it, snakes run long.
for (const s of Object.values(ROSTER)) { if (s.cls === Stalker) { s.scale *= 1.7; s.swipeRange *= 1.5; } else if (s.cls === Bird) s.scale *= 1.6; else if (s.r) { s.r *= 1.4; s.spacing *= 1.4; if (s.reach) s.reach *= 1.3; } }
export function spawnEnemy(stage, name, x, y, o = {}) { const spec = ROSTER[name]; if (!spec) return null; const e = new spec.cls(stage, { ...spec, name }, x, y, o); return e; }
export { Stalker, Bird, Chain, Snake, Critter, Flyer, art };
