// The rat. Fixed-step platforming tuned to the envelope the world was cut for, plus climb, swim, dash, wall kick,
// double jump, grapple, and a melee set driven by the frame events in the animation manifest.
import { MOVE as M, RAT, TILE, NEEDLE } from './config.js';
import { AnimSprite } from './sprites.js';
import { SPIKE, BREAK } from './room.js';
import { clamp, approach } from './util.js';
import { ORDER } from './roomview.js';
import { lightSprite, THREE } from './render/renderer.js';
import { FX, PALETTES } from './assets.js';

const HW = RAT.hw, HH = RAT.h, K = RAT.k, EPS = 0.001, LOW = 0.9, PX = RAT.k / TILE, HANG_X = 12 * PX, HANG_Y = 40 * PX, CLIMB_X = 28 * PX, NOSE = 24 * PX;   // LOW: body height on all fours, which fits a one-tile tunnel
// melee boxes relative to the feet, facing right: [x0, y0, x1, y1], damage multiplier, knockback
const ATK = {
  Attack1: { box: [0.14, 0.0, 3.5, 1.96], mul: 1, kb: 5, lunge: 2.5 }, Attack2: { box: [0.0, 0.14, 3.78, 2.38], mul: 1, kb: 5, lunge: 3 }, Attack3: { box: [-0.28, -0.14, 4.34, 2.94], mul: 1.6, kb: 9, lunge: 5, stop: 0.09 },
  JumpAttack: { box: [0.0, -0.56, 3.64, 2.38], mul: 1, kb: 5 }, UpAttack: { box: [-1.68, 0.7, 1.68, 4.34], mul: 1, kb: 3, up: 1 }, DownAttack: { box: [-1.54, -3.22, 1.54, 0.7], mul: 1, kb: 2, down: 1 },
  HeavyAttack: { box: [-0.84, -0.28, 5.18, 3.5], mul: 2.6, kb: 14, lunge: 4, stop: 0.13 },
};

export class Player {
  constructor(game) {
    this.game = game; this.A = game.assets; this.man = this.A.manifest; this.spr = new AnimSprite(ORDER.PLAYER); this.slash = new AnimSprite(ORDER.FX); this.slash.k = K; this.slash.mesh.visible = false;
    game.renderer.world.add(this.spr.mesh); game.renderer.world.add(this.slash.mesh);
    this.light = lightSprite(0xd6dcea, 6.5, 0.2); this.light2 = lightSprite(0xfff0dc, 2.4, 0.06); game.renderer.lights.add(this.light2); game.renderer.lights.add(this.light);
    this.rope = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]), new THREE.LineBasicMaterial({ color: 0xd8cfae })); this.rope.renderOrder = ORDER.PLAYER - 1; this.rope.frustumCulled = false; this.rope.visible = false; game.renderer.world.add(this.rope);
    this.reset(0, 0, 1);
  }
  reset(x, y, face) { Object.assign(this, { ledge: null, tNoLedge: 0, rest: null, tIdle: 0, wox: 0, pose: null, tJumpA: 0, hh: HH, crawl: false, tDrop: 0, onThin: false, tPipe: 0, hidden: false, pop: null, tMantle: 0, tWet: 0, x, y, vx: 0, vy: 0, face, mode: 'normal', grounded: false, tCoyote: 0, tBuffer: 0, tHold: 0, usedDJ: false, airDashed: false, tDashCd: 0, tDash: 0, sprint: false, tWallLock: 0, wall: 0, tWallGrace: 0,
    atk: null, combo: 0, tCombo: 0, tAtkHeld: 0, tInv: 0, tNoClimb: 0, climb: null, swimT: 0, wasInWater: false, landT: 0, fallPeak: 0, anim: '', tAir: 0, grap: null, crouch: false, tHurt: 0, dead: false, lock: 0, shoot: null, cast: null, focus: 0, safe: { x, y }, tSafe: 0, stride: 0 }); }
  has(a) { return this.game.save.abilities.has(a); }
  get palette() { return PALETTES[Math.min(PALETTES.length - 1, this.game.save.needle || 0)]; }
  get cx() { return this.x; } get cy() { return this.y + this.hh / 2; }

  // ---------- collision ----------
  // A ledge whose top is only just above the feet is clambered onto rather than bounced off; a wet rat reaches further, so banks let it out of the water.
  _mantle(dir, reach) { const r = this.game.room, cx = Math.floor(this.x + dir * (HW + 0.12));
    for (let top = Math.floor(this.y) + 1; top <= this.y + reach; top++) { if (!r.solid(cx, top - 1) || r.solid(cx, top) || r.cell(cx, top) === SPIKE || r.cell(cx, top - 1) === SPIKE) continue; const nx = (dir > 0 ? cx : cx + 1) + dir * (HW + 0.04), ny = top + EPS;
      let low = this.crawl; if (this.blocked(nx, ny, low ? LOW : HH)) { if (low || this.blocked(nx, ny, LOW)) continue; low = true; } if (this.blocked(this.x, Math.max(this.y, top - 0.12), low ? LOW : this.hh)) continue; if (low) { this.crawl = true; this.hh = LOW; } this.mx = this.x - nx; this.my = this.y - ny; this.tMantle = 0.12; this.x = nx; this.y = ny; this.vx = dir * 1.5; this.vy = 0; this.tHold = 0; this.hopMin = 0; this.mode = 'normal'; this.grounded = true; this.usedDJ = false; this.airDashed = false; this.face = dir; this.landT = 0; this.game.audio.play('land', { vol: 0.3 }); return true; }
    return false; }
  blocked(x, y, hh = this.hh) { const r = this.game.room; for (let cy = Math.floor(y + 0.02); cy <= Math.floor(y + hh - 0.02); cy++) for (let cx = Math.floor(x - HW + 0.02); cx <= Math.floor(x + HW - 0.02); cx++) if (r.solid(cx, cy)) return true; return false; }
  moveX(dx) { const r = this.game.room; let nx = this.x + dx; this.wall = 0; const y0 = Math.floor(this.y + 0.02); let y1 = Math.floor(this.y + this.hh - 0.02);
    // walking into a gap only tall enough for a rat on all fours: drop to all fours and go in
    if (dx && !this.crawl && this.grounded && this.mode === 'normal') { const cx = Math.floor(nx + Math.sign(dx) * HW), yl = Math.floor(this.y + LOW - 0.02); let hi = false, lo = false; for (let cy = y0; cy <= y1; cy++) if (r.solid(cx, cy)) { if (cy > yl) hi = true; else lo = true; } if (hi && !lo) { this.crawl = true; this.hh = LOW; y1 = yl; } }
    if (dx > 0) { const cx = Math.floor(nx + HW); for (let cy = y0; cy <= y1; cy++) if (r.solid(cx, cy)) { nx = cx - HW - EPS; this.wall = 1; this.wallCell = [cx, cy]; break; } }
    else if (dx < 0) { const cx = Math.floor(nx - HW); for (let cy = y0; cy <= y1; cy++) if (r.solid(cx, cy)) { nx = cx + 1 + HW + EPS; this.wall = -1; this.wallCell = [cx, cy]; break; } }
    this.x = nx; if (this.wall) this.vx = 0; }
  moveY(dy) { const r = this.game.room; let ny = this.y + dy; const x0 = Math.floor(this.x - HW + 0.02), x1 = Math.floor(this.x + HW - 0.02); let landed = false; this.onThin = false;
    if (dy <= 0) { const cy = Math.floor(ny); for (let cx = x0; cx <= x1; cx++) if (r.solid(cx, cy)) { ny = cy + 1; landed = true; break; }
      // ledges and wires hold from above only
      if (!landed && this.tDrop <= 0) { const t = Math.floor(this.y + 1e-4); if (ny < t) for (let cx = x0; cx <= x1; cx++) if (r.oneWay(cx, t)) { ny = t; landed = true; this.onThin = true; break; } } }
    else { const cy = Math.floor(ny + this.hh); let hit = false; for (let cx = x0; cx <= x1; cx++) if (r.solid(cx, cy)) hit = true;
      if (hit) { // slip round a ceiling corner that only clips the head
        let fixed = false; for (const s of [0.12, -0.12, 0.26, -0.26]) { const sx0 = Math.floor(this.x + s - HW + 0.02), sx1 = Math.floor(this.x + s + HW - 0.02); let ok = true; for (let cx = sx0; cx <= sx1; cx++) if (r.solid(cx, cy)) ok = false; if (ok && !this.blocked(this.x + s, this.y)) { this.x += s; fixed = true; break; } }
        if (!fixed) { ny = cy - this.hh - EPS; this.vy = Math.min(this.vy, 0); this.tHold = 0; } } }
    this.y = ny; return landed; }
  touchingWall(dir) { const r = this.game.room, cx = Math.floor(this.x + dir * (HW + 0.08)); const cy = Math.floor(this.y + this.hh * 0.6); return r.solid(cx, cy) && r.solid(cx, Math.floor(this.y + 0.1)) ? [cx, cy] : null; }

  // ---------- per-step update ----------
  update(dt) {
    const g = this.game, I = g.input, room = g.room; if (this.dead) { this.spr.update(dt); this._place(); return; }
    this.tInv -= dt; this.tGrace = (this.tGrace || 0) - dt; this.tDashCd -= dt; this.tBuffer -= dt; this.tCoyote -= dt; this.tWallLock -= dt; this.tNoClimb -= dt; this.tCombo -= dt; this.tWallGrace -= dt; this.landT -= dt;
    const locked = this.lock > 0 || !!this.rest; if (this.lock > 0) this.lock -= dt; this.tNoLedge -= dt; this.dtLast = dt;
    let ax = locked ? 0 : I.axisX, ay = locked ? 0 : I.axisY; if (!locked && I.pressed('jump')) this.tBuffer = M.buffer;
    // arriving up through the floor: the rat is carried over onto the lip on the side being held (see Game.enterRoom)
    if (this.pop) { const q = this.pop; q.t += dt; if (ax && q.lips[ax] && q.need(q.lips[ax]) <= q.apex + 0.01) q.side = ax; const lip = q.lips[q.side];
      if ((this.grounded && q.t > 0.1) || q.t > 2.2 || this.mode !== 'normal' || (this.vy < 0 && this.y < lip.y - 1)) this.pop = null; else { ax = this.y > lip.y + 0.02 ? q.side : 0; ay = 0; this.tBuffer = 0; if (!ax) this.vx = 0; } }
    // water
    const surf = room.surfaceAbove(this.x, this.y + 0.25), sub = surf === null ? 0 : surf - this.y, depth = surf === null ? 0 : room.waterDepthAt(this.x, this.y + 0.25) + (surf - Math.floor(surf)) - 1;
    const inWater = sub > 0.12; this.tMantle -= dt; if (inWater || this.mode === 'swim') this.tWet = 0.8; else this.tWet -= dt; if (inWater !== this.wasInWater) { const pool = g.view.poolAt(this.x, this.y); if (pool && Math.abs(this.vy) > 3) { pool.splash(this.x, clamp(this.vy * 0.09, -1.6, 1.6), 0.7); g.fx.spawn(inWater ? FX.splashIn : FX.splashOut, this.x, pool.top + 0.72, { ms: 55 }); g.audio.play(inWater ? 'splash' : 'splashOut', { vol: clamp(Math.abs(this.vy) / 20, 0.2, 1) }); } this.wasInWater = inWater; }
    if (this.mode === 'hurt') { this.tHurt -= dt; if (this.tHurt <= 0) this.mode = 'normal'; }
    // posture: on all fours while swimming, while down is held on the ground, or wherever there is no room to stand
    this.tDrop -= dt; this.tPipe -= dt; { const want = this.mode === 'swim' || (this.grounded && ay < 0 && this.mode === 'normal') || (!this.crawl && this.blocked(this.x, this.y, HH) && !this.blocked(this.x, this.y, LOW)); if (want) this.crawl = true; else if (this.crawl && !this.blocked(this.x, this.y, HH)) this.crawl = false; this.hh = this.crawl ? LOW : HH; }
    // a pipe mouth: push the stick down its throat to go in
    if (!locked && this.tPipe <= 0 && (ax || ay) && (this.mode === 'normal' || this.mode === 'swim' || this.mode === 'climb')) { const pp = room.pipeAt(this.x - HW, this.y, this.x + HW, this.y + this.hh, ax, ay); if (pp && g.enterPipe(pp)) return; }
    if (this.mode === 'normal' && sub > 0.72 * K && surf !== null && !this.blocked(this.x, this.y) && (room.inWater(this.x, this.y - 0.3) || this.vy < 0 && sub > 0.9 * K)) { this.mode = 'swim'; this.atk = null; this.sprint = false; this.vy *= 0.35; this.swimDive = this.vy < -6 ? 0.25 : 0; }

    if (this.mode === 'dash') this._dash(dt);
    else if (this.mode === 'grapple') this._grapple(dt);
    else if (this.mode === 'climb') this._climb(dt, ax, ay);
    else if (this.mode === 'swim') this._swim(dt, ax, ay, surf, sub);
    else if (this.mode === 'ledge') this._ledge(dt, ax, ay);
    else this._normal(dt, ax, ay, inWater, sub, locked);

    if (!locked && this.mode !== 'hurt' && this.mode !== 'ledge') this._actions(dt, ax, ay);
    this._attackStep(dt);
    // spikes
    if (this.tInv <= 0 || true) { const r = room; let sp = false; for (let cy = Math.floor(this.y + 0.12); cy <= Math.floor(this.y + this.hh - 0.2); cy++) for (let cx = Math.floor(this.x - HW + 0.12); cx <= Math.floor(this.x + HW - 0.12); cx++) if (cx >= 0 && cy >= 0 && cx < r.w && cy < r.h && r.grid[cy * r.w + cx] === SPIKE) sp = true; if (sp) g.hazardHit(); }
    if (this.grounded && !inWater) { this.tSafe += dt; if (this.tSafe > 0.25 && room.solid(Math.floor(this.x - 0.8), Math.floor(this.y - 0.5)) && room.solid(Math.floor(this.x + 0.8), Math.floor(this.y - 0.5))) this.safe = { x: this.x, y: this.y, face: this.face }; } else this.tSafe = 0;
    this._animate(dt, ax, ay, inWater); this._place();
  }

  _normal(dt, ax, ay, inWater, sub, locked) { const g = this.game, I = g.input, room = g.room; const hurt = this.mode === 'hurt';
    const wade = inWater && this.grounded; const atkGround = this.atk && this.grounded && !this.atk.air; const busy = atkGround || this.shoot || this.cast || this.focus > 0;
    // run
    if (this.sprint && (!I.down('dash') || !this.has('dash') || ax !== this.face || (this.wall && this.grounded))) this.sprint = false;
    let top = (this.sprint ? M.run : M.walk) * (wade ? M.wadeSlow : 1); if (this.crawl) top = Math.min(top, M.walk * 0.82);
    let want = ax * top; if (busy) want = 0; if (hurt || this.tWallLock > 0) want = this.vx;
    const acc = this.grounded ? (ax !== 0 && !busy ? M.groundAccel : M.friction) : (ax !== 0 ? M.airAccel : 22);
    if (Math.abs(this.vx) > top + 0.5 && Math.sign(this.vx) === ax && !this.grounded) { /* keep momentum from a fling or kick while holding into it */ this.vx = approach(this.vx, want, 14 * dt); } else this.vx = approach(this.vx, want, acc * dt);
    if (ax !== 0 && !busy && !hurt && this.tWallLock <= 0) this.face = ax;
    // jump
    const canJump = !hurt && !busy;
    if (canJump && this.tBuffer > 0 && this.grounded && this.onThin && ay < 0) { this.tBuffer = 0; this.tDrop = 0.24; this.grounded = false; this.tCoyote = 0; this.crawl = false; }
    if (canJump && this.tBuffer > 0 && (this.grounded || this.tCoyote > 0)) { this.vy = M.jumpSpeed; this.tHold = 1; this.tBuffer = 0; this.tCoyote = 0; this.grounded = false; this.crouch = false; if (this.crawl && !this.blocked(this.x, this.y, HH)) { this.crawl = false; this.hh = HH; } g.fx.spawn(FX.dustJump, this.x, this.y + 0.28, { flip: this.face < 0 }); g.audio.play('jump'); this.djAnim = false; this.tJumpA = 0.09; }
    else if (canJump && this.tBuffer > 0 && !this.grounded && this.has('walljump') && (this.wallSlide || this.tWallGrace > 0)) { const d = this.wallDir; this.vx = -d * M.wallKickX; this.vy = M.wallKickY; this.face = -d; this.tWallLock = M.wallLock; this.tHold = 1; this.tBuffer = 0; this.tWallGrace = 0; this.usedDJ = false; this.airDashed = false; g.fx.spawn(FX.dustJump, this.x + d * 0.3, this.y + 0.4, { rot: d > 0 ? Math.PI / 2 : -Math.PI / 2 }); g.audio.play('jump', { rate: 1.15 }); this.djAnim = false; }
    else if (canJump && this.tBuffer > 0 && !this.grounded && this.has('doublejump') && !this.usedDJ) { this.vy = M.doubleJumpSpeed; this.tHold = 1; this.usedDJ = true; this.tBuffer = 0; this.djAnim = true; this.spr.set('DoubleJump', this.man.anims.DoubleJump, this.A.rat.DoubleJump, true); g.fx.spawn(FX.ring(this.palette), this.x, this.y + 0.1, { ms: 45, scale: 1.4 }); g.audio.play('djump'); }
    // one arc under gravity all the way: holding jump lightens the rise, letting go cuts it short, and the top of the arc hangs a moment
    { let grav = M.gravity; if (this.tHold > 0) { if (this.vy <= 0) this.tHold = 0; else if (I.down('jump') && !locked) grav = M.jumpGravity; else { this.tHold = 0; this.vy = Math.max(this.vy * 0.45, Math.min(this.vy, this.hopMin || 0)); } if (!this.tHold) this.hopMin = 0; }
      if (!this.grounded && Math.abs(this.vy) < M.hangSpeed) grav *= M.hangGravity; this.vy -= grav * dt; }
    // wall slide
    this.wallSlide = false; if (this.has('walljump') && !this.grounded && this.vy < 0 && !hurt) { for (const d of [1, -1]) { const w = this.touchingWall(d); if (w && (ax === d) && room.slideable(w[0], w[1], -d)) { this.wallSlide = true; this.wallDir = d; this.tWallGrace = 0.12; this.vy = Math.max(this.vy, -M.wallSlideSpeed); this.face = -d; this.usedDJ = false; this.airDashed = false; } } }
    if (this.vy < -M.maxFall) this.vy = -M.maxFall; if (inWater && !this.grounded) { this.vy = Math.max(this.vy, -9); }
    const wasG = this.grounded, vy0 = this.vy; this.moveX(this.vx * dt); let landed = this.moveY(this.vy * dt);
    if (!landed && !this.grounded && this.wall && ax === this.wall && this.vy < 7 && !hurt && !this.atk && this._mantle(this.wall, this.tWet > 0 ? 1.05 : 0.62)) landed = true;
    if (!landed && !this.grounded && this.wall && ax === this.wall && this.vy < 4 && !hurt && !busy && !this.atk && !inWater && this.tNoLedge <= 0 && this._ledgeGrab(this.wall)) return;
    if (landed) { if (!wasG) { this.landT = 0.16; if (vy0 < -9) { g.fx.spawn(FX.dustLand, this.x, this.y + 0.25); g.audio.play('land', { vol: clamp(-vy0 / 30, 0.25, 1) }); if (vy0 < -26) g.renderer.shake = Math.max(g.renderer.shake, 0.18); } } this.grounded = true; this.vy = 0; this.usedDJ = false; this.airDashed = false; this.tCoyote = M.coyote; this.djAnim = false; }
    else { if (wasG && this.vy <= 0) this.tCoyote = M.coyote; this.grounded = false; }
    if (this.grounded) { this.crouch = ay < 0 && ax === 0 && !busy; this.tAir = 0; } else { this.tAir += dt; this.crouch = false; }
    // a wire overhead: hold up to haul onto it
    if (!hurt && !busy && !this.grounded && ay > 0 && this.vy < 9 && this.tDrop <= 0) { const cx = Math.floor(this.x); for (let t = Math.floor(this.y) + 1; t <= this.y + 1.3; t++) if (room.wireAt(cx, t) && !this.blocked(this.x, t + EPS, LOW)) { this.mx = 0; this.my = this.y - t; this.tMantle = 0.12; this.y = t; this.vy = 0; this.vx *= 0.4; this.grounded = true; this.onThin = true; this.usedDJ = false; this.airDashed = false; this.tCoyote = M.coyote; if (this.blocked(this.x, this.y, HH)) { this.crawl = true; this.hh = LOW; } g.audio.play('grab'); break; } }
    // grab a climbable: press up (or hold up while falling past one)
    if (!hurt && !busy && this.tNoClimb <= 0 && ay > 0) { const c = room.climbAt(this.x, this.y + 0.45); if (c && this.y <= c.y1 + 0.25 && !(c.pole && this.grounded && this.y >= c.y1 + 0.2)) { this.mode = 'climb'; this.climb = c; this.vx = 0; this.vy = 0; this.x = this._climbX(c); this.usedDJ = false; this.airDashed = false; this.atk = null; this.sprint = false; g.audio.play('grab'); } }
  }
  // A lip too high to clamber onto but within reach of the forepaws: catch it and hang. The hang pose is drawn with its paws 12 px ahead of and
  // 40 px above the pivot, and the climb ends 28 px ahead and 40 px up, so the rat is held still for both and moved once at the end.
  _ledgeGrab(dir) { const r = this.game.room, cx = Math.floor(this.x + dir * (HW + 0.12)), wx = dir > 0 ? cx : cx + 1;
    for (let top = Math.ceil(this.y + HANG_Y - 0.4); top <= this.y + HANG_Y + 0.4; top++) { if (!r.solid(cx, top - 1) || r.solid(cx, top) || r.cell(cx, top) === SPIKE || r.cell(cx, top - 1) === SPIKE) continue;
      const hx = wx - dir * HANG_X, hy = top - HANG_Y, nx = wx + dir * (CLIMB_X - HANG_X), ny = top + EPS; if (this.blocked(nx, ny, LOW) || this.blocked(hx, hy, HH) || this.blocked(hx, hy - 0.6, HH) || r.oneWay(Math.floor(hx), Math.floor(hy + 0.6))) continue;
      this.mx = this.x - hx; this.my = this.y - hy; this.tMantle = 0.08; this.x = hx; this.y = hy; this.vx = 0; this.vy = 0; this.tHold = 0; this.hopMin = 0; this.mode = 'ledge'; this.ledge = { dir, top, nx, ny, t: 0, up: false }; this.face = dir; this.grounded = false; this.wallSlide = false; this.usedDJ = false; this.airDashed = false; this.sprint = false; this.crouch = false; this.wox = 0;
      this.spr.set('LedgeHang', this.man.anims.LedgeHang, this.A.rat.LedgeHang, true); this.game.audio.play('grab'); return true; }
    return false; }
  _ledge(dt, ax, ay) { const g = this.game, L = this.ledge, S = this.spr; this.vx = 0; this.vy = 0; this.grounded = false; L.t += dt;
    if (L.up) { if (S.name !== 'LedgeClimb' || S.done) { this.x = L.nx; this.y = L.ny; this.mode = 'normal'; this.ledge = null; this.grounded = true; this.tCoyote = M.coyote; this.landT = 0; this.tIdle = 0; if (this.blocked(this.x, this.y, HH)) { this.crawl = true; this.hh = LOW; } S.set('JumpLand', this.man.anims.JumpLand, this.A.rat.JumpLand, true); S.setFrame(2); } return; }
    const off = () => { this.mode = 'normal'; this.ledge = null; this.tNoLedge = 0.35; this.tBuffer = 0; };
    if (this.tBuffer > 0 && ax === -L.dir) { off(); this.vx = -L.dir * 6.5; this.vy = 10; this.face = -L.dir; this.tJumpA = 0.09; g.audio.play('jump', { rate: 1.1 }); return; }   // a short push off the wall
    if (L.t > 0.12 && (ay < 0 || ax === -L.dir)) { off(); this.vy = -1; return; }
    if (this.tBuffer > 0 || ay > 0 || (ax === L.dir && L.t > 0.1)) { if (this.blocked(L.nx, L.ny, LOW)) return; this.tBuffer = 0; L.up = true; S.set('LedgeClimb', this.man.anims.LedgeClimb, this.A.rat.LedgeClimb, true); g.audio.play('land', { vol: 0.25 }); } }
  _climbX(c) { if (c.type === 'hang') return c.x + 0.5; const right = this.game.room.baseSolid(c.x + 1, c.y0) || c.side > 0; return right ? c.x + 1 - HW - 0.02 : c.x + HW + 0.02; }
  _climb(dt, ax, ay) { const g = this.game, c = this.climb, I = g.input; this.grounded = false; this.vx = 0; this.vy = 0;
    const top = c.y1 + 0.22, bot = c.y0 - (c.pole ? 1.05 : 0.25); let ny = this.y + ay * M.climbSpeed * dt; if (ny > top) ny = top; this.climbMove = ny - this.y; if (!this.blocked(this.x, ny)) this.y = ny; else if (!this.blocked(this.x, ny, LOW)) { this.crawl = true; this.hh = LOW; this.y = ny; } else this.climbMove = 0;
    const tuck = (x, y) => { if (!this.blocked(x, y, HH)) return true; if (this.blocked(x, y, LOW)) return false; this.crawl = true; this.hh = LOW; return true; };   // fits there, on all fours if need be
    if (c.type === 'hang' ? ax !== 0 : (ax !== 0)) this.face = ax;
    if (this.y < bot || (ay < 0 && this.game.room.solid(Math.floor(this.x), Math.floor(this.y - 0.05)))) { this.mode = 'normal'; this.tNoClimb = 0.2; return; }
    if (this.tBuffer > 0) { this.tBuffer = 0; this.mode = 'normal'; this.tNoClimb = 0.28; if (ay < 0) { this.vy = -2; return; } this.vy = c.pole ? M.jumpSpeed * 0.95 : M.climbLeapY; this.vx = ax * M.climbLeapX; this.tHold = c.pole ? 1 : 0; this.djAnim = false; if (ax) this.face = ax; g.audio.play('jump', { rate: 1.1 }); return; }
    // step off sideways onto a ledge beside the top
    if (ax !== 0 && this.game.room.solid(Math.floor(this.x + ax * 0.75), Math.floor(this.y - 0.3)) && tuck(this.x + ax * 0.5, this.y)) { this.mode = 'normal'; this.tNoClimb = 0.25; this.x += ax * 0.4; this.vx = ax * 3; return; }
    if (ax !== 0 && c.pole) { const room = this.game.room, ry = Math.round(this.y), cx = Math.floor(this.x + ax * 0.75);
      // off the pole onto a wire or ledge strung beside it
      if (Math.abs(this.y - ry) < 0.3 && room.oneWay(cx, ry) && tuck(this.x + ax * 0.5, ry + EPS)) { this.mode = 'normal'; this.tNoClimb = 0.25; this.x += ax * 0.5; this.y = ry + EPS; this.vx = ax * 3; this.vy = 0; return; }
      // hand over hand to a pole in the next column
      this.tShimmy = (this.tShimmy || 0) + dt; if (this.tShimmy > 0.16) { const c2 = room.climbs.find(q => q.pole && q.x === c.x + ax && this.y >= q.y0 - 1.0 && this.y <= q.y1 + 0.22); if (c2 && tuck(c2.x + 0.5, this.y)) { this.climb = c2; this.x = c2.x + 0.5; this.tShimmy = 0; g.audio.play('grab', { vol: 0.5 }); } } } else this.tShimmy = 0; }
  _swim(dt, ax, ay, surf, sub) { const g = this.game, room = g.room, I = g.input; this.grounded = false; this.usedDJ = false; this.airDashed = false;
    if (surf === null || sub < 0.2) { this.mode = 'normal'; return; }
    const floatY = surf - 0.62 * K, diving = ay < 0 || this.swimDive > 0; this.swimDive -= dt; this.under = this.y < floatY - 0.3 * K;
    this.vx = approach(this.vx, ax * M.swimSpeed, 26 * dt); if (ax) this.face = ax;
    if (diving) this.vy = approach(this.vy, ay < 0 ? -M.swimSpeed : this.vy * 0.9, 30 * dt); else if (ay > 0 && this.under) this.vy = approach(this.vy, M.swimSpeed * 1.2, 34 * dt);
    else { const d = floatY - this.y; this.vy += (d * 46 - this.vy * 7) * dt; if (this.under) this.vy = Math.max(this.vy, Math.min(4.2, d * 5)); }
    if (this.tBuffer > 0 && this.y > floatY - 0.55 * K) { this.tBuffer = 0; this.mode = 'normal'; this.vy = M.swimHopY; this.tHold = 1; this.hopMin = M.swimHopMin;   /* a held jump leaves the water as high as a jump off the bank would go, so no pool is a trap */ this.djAnim = false; this.exitT = 0.3; const pool = g.view.poolAt(this.x, this.y); if (pool) { pool.splash(this.x, 1.3, 0.7); g.fx.spawn(FX.splashOut, this.x, pool.top + 0.72, { ms: 55 }); } g.audio.play('splashOut'); return; }
    this.moveX(this.vx * dt); if (this.wall && ax === this.wall && !this.under && this._mantle(this.wall, 1.3)) { const pool = g.view.poolAt(this.x - ax, this.y - 0.5); if (pool) pool.splash(this.x - ax * 0.6, 0.8, 0.6); g.audio.play('splashOut', { vol: 0.5 }); return; }
    const landed = this.moveY(this.vy * dt); if (landed && sub < 1.25 * K) { this.mode = 'normal'; this.grounded = true; this.vy = 0; } else if (landed) this.vy = 0;
    if (this.y > floatY) { this.y = Math.min(this.y, floatY + 0.08); }
    this.swimT += dt * (Math.abs(this.vx) + 1); if (this.swimT > 2.4) { this.swimT = 0; const pool = g.view.poolAt(this.x, this.y); if (pool && !this.under) pool.splash(this.x - this.face * 0.5, 0.35, 0.5); } }
  _dash(dt) { const g = this.game; this.tDash -= dt; this.vx = this.face * M.dashSpeed; this.vy = 0; this.moveX(this.vx * dt); if (this.tDash <= 0 || this.wall) { this.mode = 'normal'; this.vx = this.face * M.run; this.tDashCd = M.dashCooldown; this.sprint = g.input.down('dash'); } }
  _grapple(dt) { const g = this.game, a = this.grap; a.t += dt; const dx = a.x - this.x, dy = a.y - (this.y + 0.5), d = Math.hypot(dx, dy);
    if (a.t < 0.07) { this.vx *= 0.8; this.vy *= 0.8; this.moveX(this.vx * dt); this.moveY(this.vy * dt); return; }
    const sp = M.grappleSpeed; this.vx = dx / d * sp; this.vy = dy / d * sp; const px = this.x, py = this.y; this.moveX(this.vx * dt); this.moveY(this.vy * dt);
    const stuck = Math.hypot(this.x - px, this.y - py) < sp * dt * 0.3;
    if (d < 0.9 || stuck || a.t > 1.2) { this.mode = 'normal'; const fx = Math.abs(dx) > 0.6 ? Math.sign(dx) : this.face; this.vx = fx * M.grappleFlingX; this.vy = M.grappleFlingY; this.face = fx; this.usedDJ = false; this.airDashed = false; this.tHold = 0; this.djAnim = false; this.rope.visible = false; this.grap = null; g.audio.play('jump', { rate: 0.8 }); } }

  // ---------- buttons other than movement ----------
  _actions(dt, ax, ay) { const g = this.game, I = g.input, room = g.room; const free = this.mode === 'normal' && !this.atk && !this.shoot && !this.cast && this.focus <= 0;
    if (I.pressed('dash') && this.has('dash') && this.tDashCd <= 0 && (this.mode === 'normal') && !this.shoot && !this.cast && (this.grounded || !this.airDashed)) { if (ax) this.face = ax; this.mode = 'dash'; this.tDash = M.dashTime; this.atk = null; if (!this.grounded) this.airDashed = true; this.tInvDash = 0.1; g.fx.spawn(FX.dustDash, this.x - this.face * 0.6, this.y + 0.31, { flip: this.face < 0 }); g.audio.play('dash'); g.ghost(this); return; }
    if (I.pressed('grapple') && this.has('grapple') && (this.mode === 'normal' || this.mode === 'climb' || this.mode === 'swim')) { const a = this._findAnchor(ax, ay); if (a) { this.mode = 'grapple'; this.grap = { x: a.x, y: a.y, t: 0 }; this.atk = null; this.grounded = false; this.face = a.x >= this.x ? 1 : -1; this.spr.set('Grapple', this.man.anims.Grapple, this.A.rat.Grapple, true); g.audio.play('grapple'); return; } else g.audio.play('deny', { vol: 0.4 }); }
    // melee
    if (I.down('attack')) this.tAtkHeld += dt; else { if (this.atk && this.atk.name === 'HeavyAttack' && this.atk.holding) this.atk.holding = false; this.tAtkHeld = 0; }
    if (I.pressed('attack') && (this.mode === 'normal' || this.mode === 'climb') && !this.shoot && !this.cast) { if (this.mode === 'climb') { this.mode = 'normal'; this.tNoClimb = 0.3; } this.queueAtk = 0.18; }
    if (this.queueAtk > 0) { this.queueAtk -= dt; const a = this.atk; const canChain = !a || (a.chainFrom !== undefined && this.spr.frame >= a.chainFrom) || a.done;
      if (canChain && this.mode === 'normal') { let name; if (ay > 0) name = 'UpAttack'; else if (!this.grounded && ay < 0) name = 'DownAttack'; else if (!this.grounded) name = 'JumpAttack'; else { name = a && a.name === 'Attack1' && this.tCombo > 0 ? 'Attack2' : a && a.name === 'Attack2' && this.tCombo > 0 ? 'Attack3' : (this.lastAtk === 'Attack1' && this.tCombo > 0 && !a) ? 'Attack2' : (this.lastAtk === 'Attack2' && this.tCombo > 0 && !a) ? 'Attack3' : 'Attack1'; }
        this._startAtk(name); this.queueAtk = 0; } }
    if (free && this.grounded && this.tAtkHeld > 0.42 && I.down('attack')) { this._startAtk('HeavyAttack'); this.atk.holding = true; }
    this.spr.speed = this.shoot ? 1.9 : 1;
    // bow
    if (free && this.has('bow') && I.pressed('bow')) { this.shoot = { fired: new Set() }; this.spr.set('Bow', this.man.anims.Bow, this.A.rat.Bow, true); g.audio.play('draw'); }
    if (this.shoot) { const ev = this.man.events.Bow; const f = this.spr.frame; for (const pf of ev.projectile) if (f >= pf && !this.shoot.fired.has(pf)) { this.shoot.fired.add(pf); g.fireArrow(this); }
      if (!this.grounded) this.vy = Math.max(this.vy, -6);
      if (f >= ev.projectile[0] + 2 && !I.down('bow')) { this.shoot = null; } else if (this.spr.done) { if (I.down('bow')) { this.spr.done = false; this.spr.setFrame(ev.repeat_range[0]); this.shoot.fired.delete(ev.projectile[2]); } else this.shoot = null; } }
    // spell: tap to cast, hold still to mend
    if (free && this.has('spell')) { if (I.pressed('spell')) this.spellHeld = 0.0001; if (this.spellHeld > 0) { if (I.down('spell')) { this.spellHeld += dt; if (this.spellHeld > 0.28 && this.grounded && g.save.ember >= 3 && g.save.hp < g.save.maxHp) { this.focus = 0.0001; this.spellHeld = 0; this.spr.set('CastBig_Start', this.man.anims.CastBig_Start, this.A.rat.CastBig_Start, true); this.focusFx = g.fx.spawn(FX.aura(this.palette), this.x, this.y + 0.8, { loop: true, ms: 50, follow: this, oy: 0.75, scale: 1.3 }); g.audio.play('charge'); } }
        else { this.spellHeld = 0; if (g.save.ember >= 3) { g.save.ember -= 3; this.cast = { fired: false }; this.spr.set('Cast', this.man.anims.Cast, this.A.rat.Cast, true); } else g.audio.play('deny', { vol: 0.4 }); } } }
    if (this.cast) { if (!this.cast.fired && this.spr.frame >= this.man.events.Cast.projectile[0]) { this.cast.fired = true; g.fireBolt(this); } if (!this.grounded) this.vy = Math.max(this.vy, -3); if (this.spr.done) this.cast = null; }
    if (this.focus > 0) { this.focus += dt; if (!I.down('spell') || !this.grounded) { this._endFocus(false); } else if (this.focus > 1.05) { g.save.ember -= 3; g.save.hp = Math.min(g.save.maxHp, g.save.hp + 1); g.fx.spawn(FX.burst(this.palette), this.x, this.y + 0.7, { ms: 45, scale: 1.4 }); g.audio.play('heal'); g.renderer.flash = 0.12; this._endFocus(true); } }
  }
  _endFocus(ok) { this.focus = 0; if (this.focusFx) { this.focusFx.dead = true; this.focusFx = null; } this.cast = { fired: true }; this.spr.set('CastBig_End', this.man.anims.CastBig_End, this.A.rat.CastBig_End, true); }
  _findAnchor(ax, ay) { const room = this.game.room; let best = null, bs = 1e9; const px = this.x, py = this.y + 0.5;
    for (const a of room.anchors) { const dx = a.x - px, dy = a.y - py, d = Math.hypot(dx, dy); if (d > M.grappleRange || d < 1.2) continue; if (dy < -2.5) continue; const fwd = dx * (ax || this.face); let s = d - fwd * 0.6 - dy * 0.35; if (fwd < -1.5) s += 8;
      // line of sight
      let clear = true; const n = Math.ceil(d * 3); for (let i = 1; i < n - 1; i++) { const t = i / n; if (room.solid(Math.floor(px + dx * t), Math.floor(py + dy * t))) { clear = false; break; } } if (!clear) continue; if (s < bs) { bs = s; best = a; } }
    return best; }
  _startAtk(name) { const ev = this.man.events[name] || {}; this.atk = { name, hit: ev.hit || [1, 2], chainFrom: ev.chain_from, hold: ev.hold, air: !this.grounded, did: new Set(), swung: false, done: false }; this.lastAtk = name; this.tCombo = 0.7;
    this.spr.set(name, this.man.anims[name], this.A.rat[name], true); const sh = this.A.slash[this.palette][name]; if (sh) { this.slash.set(name, this.man.anims[name], sh, true); this.slash.mesh.visible = true; }
    const def = ATK[name]; if (def.lunge && this.grounded && name !== 'HeavyAttack') this.vx = this.face * def.lunge; }
  _attackStep(dt) { const a = this.atk; if (!a) { this.slash.mesh.visible = false; return; } const g = this.game, def = ATK[a.name];
    if (a.holding && this.spr.frame >= a.hold) { this.spr.setFrame(a.hold); this.spr.t = 0; a.charge = (a.charge || 0) + dt; if (!this.grounded) a.holding = false; }
    this.slash.setFrame(this.spr.frame);
    const f = this.spr.frame; if (f >= a.hit[0] && f <= a.hit[1]) { if (!a.swung) { a.swung = true; g.audio.play(a.name === 'HeavyAttack' || a.name === 'Attack3' ? 'swingBig' : 'swing', { rate: 0.94 + Math.random() * 0.12 }); if (def.lunge && this.grounded && a.name === 'HeavyAttack') this.vx = this.face * def.lunge * 1.6; }
      const b = def.box, x0 = this.face > 0 ? this.x + b[0] : this.x - b[2], x1 = this.face > 0 ? this.x + b[2] : this.x - b[0]; const res = g.meleeHit({ x0, y0: this.y + b[1], x1, y1: this.y + b[3] }, a, def, this);
      if (res.hit && !a.recoiled) { a.recoiled = true; if (def.down) { this.vy = M.pogo; this.usedDJ = false; this.airDashed = false; this.tHold = 0; } else if (def.up) { if (!this.grounded) this.vy = Math.min(this.vy, 2); } else this.vx -= this.face * (this.grounded ? 2.2 : 3.2); } }
    if (this.spr.done) { a.done = true; this.atk = null; this.slash.mesh.visible = false; }
    else if (a.air && this.grounded && a.name !== 'UpAttack') { this.atk = null; this.slash.mesh.visible = false; } }

  hurt(dmg, fromX, opts = {}) { const g = this.game; if (this.dead || this.hidden || ((this.tInv > 0 || this.tGrace > 0) && !opts.force) || (this.mode === 'dash' && !opts.force)) return false; g.save.hp -= dmg; this.tInv = M.invuln; this.atk = null; this.shoot = null; this.cast = null; if (this.focus > 0) this._endFocus(false); this.rope.visible = false; this.grap = null; this.sprint = false;
    g.hitstop = Math.max(g.hitstop, 0.13); g.renderer.shake = Math.max(g.renderer.shake, 0.5); g.renderer.flash = 0.22; g.renderer.flashColor.set(0x200808); g.audio.play('hurt');
    if (g.save.hp <= 0) { this.die(); return true; } const d = this.x >= fromX ? 1 : -1; this.mode = 'hurt'; this.tHurt = 0.28; this.vx = d * 9; this.vy = 11; this.grounded = false; this.face = -d; this.spr.set('HurtKnockback', this.man.anims.HurtKnockback, this.A.rat.HurtKnockback, true); return true; }
  die() { this.dead = true; this.mode = 'dead'; this.vx = 0; this.vy = 0; this.spr.set('Death', this.man.anims.Death, this.A.rat.Death, true); this.game.onDeath(); }

  // ---------- animation ----------
  _animate(dt, ax, ay, inWater) { const S = this.spr, an = this.man.anims, R = this.A.rat; const set = (n, restart) => S.set(n, an[n], R[n], restart); S.speed = 1; const pose = this.pose; this.pose = null; this.tJumpA -= dt;
    // lying down to sleep, and getting up again
    if (this.rest) { const q = this.rest; q.t += dt; if (!q.wake) { if (S.name !== 'LieDown' && S.name !== 'Sleep') set('LieDown', true); else if (S.name === 'LieDown' && S.done) set('Sleep'); S.update(dt); }
      else if (q.t < q.hold) { set('Sleep'); S.update(dt); } else { const k = 8 - Math.floor((q.t - q.hold) / 0.075); if (k < 0) { this.rest = null; this.tIdle = 0.56; set('ReachUp'); S.setFrame(0); } else { set('LieDown'); S.setFrame(k); } } return; }
    if (this.mode === 'ledge') { if (this.ledge.up) { S.speed = 1.45; } else set('LedgeHang'); S.update(dt); return; }
    if (this.atk || this.shoot || this.cast) { S.update(dt); return; }
    if (this.focus > 0) { if (S.name === 'CastBig_Start' && S.done) set('CastBig_Loop'); S.update(dt); return; }
    if (this.mode === 'hurt') { S.update(dt); return; }
    if (this.mode === 'dash') { set('Dash'); S.update(dt); return; }
    if (this.mode === 'grapple') { const ev = this.man.events.Grapple.pull_loop; S.update(dt); if (S.frame > ev[1] || S.done) { S.done = false; S.setFrame(ev[0]); } return; }
    if (this.mode === 'climb') { if (this.crawl) { set('Crouch'); S.setFrame(3); return; }   /* tucked under a low ceiling at the top of a pole */ set('Climb'); this.stride += Math.abs(this.climbMove || 0); S.setFrame(Math.floor(this.stride * 3.4) % 9); return; }
    if (this.mode === 'swim') { if (this.under && Math.abs(this.vy) > 1.5 && this.vy < 0) { if (S.name !== 'Dive') set('Dive', true); S.update(dt); if (S.done) S.setFrame(7); return; } if (Math.abs(this.vx) > 0.6) { set('Swim'); S.speed = 0.6 + Math.abs(this.vx) / M.swimSpeed * 0.6; } else set('TreadWater'); S.update(dt); return; }
    if (this.wallSlide) { set('WallSlide'); S.update(dt); return; }
    if (!this.grounded) { if (this.exitT > 0) { this.exitT -= dt; if (S.name !== 'WaterExit') set('WaterExit', true); S.update(dt); return; }
      if (this.djAnim && S.name === 'DoubleJump' && !S.done) { S.update(dt); return; } this.djAnim = false; const v = this.vy;   // the leap is posed by the arc itself: launch, stretch, tuck at the top, forepaws down
      if (this.tJumpA > 0 && v > 0) { set('JumpStart'); S.setFrame(3); } else if (v > 3.5) { set('JumpRise'); S.setFrame(v > 10 ? 0 : 1); } else if (v > -4.5) set('JumpApex'); else { set('JumpDrop'); S.setFrame(v > -14 ? 0 : 1); } return; }
    if (this.landT > 0 && Math.abs(this.vx) < 2) { set('JumpLand'); S.setFrame(this.landT > 0.11 ? 0 : this.landT > 0.05 ? 1 : 2); this.tIdle = 0; return; }
    if (this.crawl && Math.abs(this.vx) > 0.5 && !(this.wall && ax === this.wall)) { set('Dash'); S.speed = clamp(Math.abs(this.vx) / M.walk, 0.4, 1.2) * 0.7; S.update(dt); return; }
    if (this.crouch || this.crawl) { if (S.name !== 'Crouch') { set('Crouch', true); if (!this.crouch) S.setFrame(3); } S.update(dt); if (S.frame >= 3) S.setFrame(3); return; }
    const sp = Math.abs(this.vx), push = this.wall && ax === this.wall;
    if (sp < 0.4 || push) { const room = this.game.room;
      // pushed against a wall, the rat rears up and puts its forepaws on it
      if (push && room.solid(this.wallCell[0], Math.floor(this.y + 1.1)) && !this.blocked(this.x, this.y, 1.7)) { this.tIdle = 0; this.pose = 'wall'; if (pose !== 'wall') { const f = S.name === 'WallReturn' && !S.done ? 5 - S.frame : 0; set('WallRearUp', true); S.setFrame(f); } else if (S.name === 'WallRearUp' && S.done) set('WallStand'); S.update(dt); return; }
      if (pose === 'wall') { const f = S.name === 'WallStand' ? 0 : 5 - S.frame; set('WallReturn', true); S.setFrame(f); } if (S.name === 'WallReturn' && !S.done) { S.speed = 1.5; S.update(dt); return; }
      // holding up with nothing to climb: up on its toes, reaching
      if (ay > 0 && !ax && !this.blocked(this.x, this.y, 2.3)) { this.tIdle = 0; this.pose = 'reach'; if (pose !== 'reach') { const f = S.name === 'ReachReturn' && !S.done ? 7 - S.frame : 0; set('ReachUp', true); S.setFrame(f); } else if (S.name === 'ReachUp' && S.done) set('ReachHold'); S.speed = 1.6; S.update(dt); return; }
      if (pose === 'reach') { const f = S.name === 'ReachHold' ? 0 : 7 - S.frame; set('ReachReturn', true); S.setFrame(f); } if (S.name === 'ReachReturn' && !S.done) { S.speed = 1.8; S.update(dt); return; }
      // stopped: side on and ready for a moment, then it sits up and turns to look about
      this.tIdle += dt; if (this.tIdle < 0.55 || this.blocked(this.x, this.y, 1.55)) { set('JumpLand'); S.setFrame(2); return; } if (this.tIdle < 0.68) { set('ReachUp'); S.setFrame(0); return; }
      set('IdleFront'); S.update(dt); return; }
    this.tIdle = 0;
    if (this.sprint || sp > M.walk + 0.8) { set('Run'); S.speed = sp / M.run; } else { set('Walk'); S.speed = clamp(sp / M.walk, 0.4, 1.3) * 1.55; } S.update(dt);
    // footfalls
    const fi = S.frame; if (fi !== this.lastFoot && (S.name === 'Run' ? (fi === 2 || fi === 7) : (fi === 2 || fi === 8))) { this.game.audio.play(inWater ? 'wade' : 'step', { vol: S.name === 'Run' ? 0.5 : 0.32, rate: 0.9 + Math.random() * 0.25 }); if (inWater) { const pool = this.game.view.poolAt(this.x, this.y); if (pool) pool.splash(this.x, -0.5, 0.4); } } this.lastFoot = fi;
  }
  _place() { const m = this.spr.mesh, mk = this.tMantle > 0 ? this.tMantle / 0.12 : 0;
    // the body is longer than the collider: the drawn rat stops where its nose meets a wall while the collider closes the last of the distance
    { let want = 0; if ((this.mode === 'normal' || this.mode === 'hurt') && !this.wallSlide && this.tMantle <= 0 && !this.dead) { const r = this.game.room, f = this.face, row = Math.floor(this.y + 0.3), c0 = Math.floor(this.x); for (let i = 1; i <= 2; i++) { const cx = c0 + f * i; if (r.solid(cx, row)) { want = -f * Math.max(0, NOSE - Math.abs((f > 0 ? cx : cx + 1) - this.x)); break; } } }
      this.wox = this.mode === 'ledge' ? 0 : approach(this.wox, want, 14 * (this.dtLast || 0)); }
    const px = Math.round((this.x + this.wox + (mk ? this.mx * mk : 0)) * TILE) / TILE, py = Math.round((this.y + (mk ? this.my * mk : 0)) * TILE) / TILE; const f = this.face;
    let oy = (this.man.pivot[1] - this.man.frame[1] / 2) / TILE, ox = 0; if (this.mode === 'swim' && !this.under) { /* sheet waterline sits 20 px above the pivot */ } if (this.mode === 'climb' && this.climb && this.climb.type !== 'hang') ox = 0;
    m.position.set(px + ox, py + oy, 0); m.scale.x = Math.abs(m.scale.x) * (this.spr.name === 'IdleFront' ? 1 : f); m.visible = !this.hidden && !(this.tInv > 0 && !this.dead && Math.floor(this.tInv * 22) % 2 === 0 && this.mode !== 'hurt');
    const s = this.slash.mesh; if (s.visible) { s.position.set(px + f * 32 * K / TILE, py + 32 * K / TILE, 0); s.scale.x = Math.abs(s.scale.x) * f; }
    this.light.position.set(this.x, this.y + 0.7, 0); this.light2.position.set(this.x, this.y + 0.65, 0); { const k = this.game.view && this.game.view.dark ? 2.2 : 1; this.light.material.color.setRGB(0.86 * 0.14 * k, 0.86 * 0.14 * k, 0.86 * 0.14 * k); }
    // the rat keeps a floor of its own brightness whatever the room's light does to it, and a contact shadow pins it to the ground
    if (!this.rim) { this.rim = new THREE.Mesh(m.geometry, new THREE.MeshBasicMaterial({ transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, color: 0x161514 })); this.rim.frustumCulled = false; this.game.renderer.glow.add(this.rim);
      const c = document.createElement('canvas'); c.width = 28; c.height = 6; const g = c.getContext('2d'); g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(4, 2, 20, 2); g.fillRect(8, 1, 12, 4); g.fillStyle = 'rgba(0,0,0,0.28)'; g.fillRect(1, 2, 26, 2); const t = new THREE.CanvasTexture(c); t.magFilter = t.minFilter = THREE.NearestFilter; t.colorSpace = THREE.LinearSRGBColorSpace; t.generateMipmaps = false;
      this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(40 / TILE, 8 / TILE), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthTest: false, depthWrite: false })); this.shadow.renderOrder = ORDER.PLAYER - 2; this.shadow.frustumCulled = false; this.game.renderer.world.add(this.shadow); }
    { const r = this.rim; if (r.material.map !== m.material.map) { r.material.map = m.material.map; r.material.needsUpdate = true; } r.position.copy(m.position); r.scale.copy(m.scale); r.visible = m.visible && !!m.material.map; this.shadow.visible = this.grounded && this.mode !== 'swim' && !this.dead && !this.hidden; this.light.visible = this.light2.visible = !this.hidden; this.shadow.position.set(px, py + 1 / TILE, 0); }
    if (this.mode === 'grapple' && this.grap) { const t = clamp(this.grap.t / 0.07, 0, 1); const p = this.rope.geometry.attributes.position; p.setXYZ(0, this.x + f * 0.3, this.y + 0.6, 0); p.setXYZ(1, this.x + (this.grap.x - this.x) * t, this.y + 0.6 + (this.grap.y - this.y - 0.6) * t, 0); p.needsUpdate = true; this.rope.visible = true; } else this.rope.visible = false; }
}
