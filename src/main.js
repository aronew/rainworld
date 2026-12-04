// Rat City — game loop, room flow, camera and the glue between the rat, the world and everything living in it.
import { Renderer, lightSprite } from './render/renderer.js';
import { Room } from './room.js';
import { RoomView, ORDER } from './roomview.js';
import { Input } from './input.js';
import { Audio } from './audio.js';
import { Player } from './player.js';
import { FxPool } from './sprites.js';
import { loadAssets, fxUrls, FX } from './assets.js';
import { loadKits } from './art/kit.js';
import { preloadRain } from './rain.js';
import { BIOMES } from './art/palettes.js';
import { VIEW_TW, VIEW_TH, RAT, MOVE } from './config.js';
import { clamp } from './util.js';
import { Stage } from './stage.js';

const qs = new URLSearchParams(location.search);
const STEP = 1 / 120;

class Game {
  async boot() {
    this.renderer = new Renderer(document.getElementById('game')); this.input = new Input(); this.audio = new Audio();
    const unlock = () => this.audio.unlock(); window.addEventListener('keydown', unlock); window.addEventListener('pointerdown', unlock);
    if (window.__packReady) await window.__packReady;   // a packed build swaps image URLs for blobs first
    [this.world, this.assets] = await Promise.all([fetch('data/world.json').then(r => r.json()), loadAssets(), loadKits(Object.keys(BIOMES)), preloadRain()]);
    this.zones = Object.fromEntries(this.world.zones.map(z => [z.id, z]));
    this.fx = new FxPool(this.renderer.world, ORDER.FX); await this.fx.preload(fxUrls());
    this.save = this.loadSave(); this.debug = qs.has('debug');
    if (qs.get('abil')) for (const a of qs.get('abil').split(',')) if (a.startsWith('token')) this.save.tokens.add(a); else this.save.abilities.add(a);
    this.player = new Player(this); this.cam = { x: 0, y: 0, look: 0, lookY: 0 }; this.hitstop = 0; this.acc = 0; this.time = 0; this.trans = null; this.frames = 0;
    this.stage = new Stage(this); this.dot = lightSprite(0xfff0c8, 0.55, 1.6); this.dot.visible = false; this.renderer.glow.add(this.dot); this.dotL = lightSprite(0xfff0c8, 3.2, 0.5); this.dotL.visible = false; this.renderer.lights.add(this.dotL);
    const start = qs.get('room') || this.save.bench.room; this.enterRoom(start, null, qs.get('x') ? { x: +qs.get('x'), y: +qs.get('y') } : (qs.get('room') ? null : this.save.bench));
    document.getElementById('boot')?.remove(); this.last = performance.now(); requestAnimationFrame(t => this.frame(t)); window.__game = this;
  }
  // ---------- save ----------
  newSave() { return { abilities: new Set(), tokens: new Set(), flags: new Set(), visited: new Set(), dead: new Set(), line: {}, hp: 5, maxHp: 5, ember: 0, maxEmber: 9, needle: 0, shards: 0, karma: 1, food: 0, cycle: 1, cycleT: 0, cycleLen: this.rollCycle(), bench: { room: this.world.start, x: null, y: null } }; }
  rollCycle() { const C = this.world.cycle; return Math.round(C.min + (C.max - C.min) * Math.random()); }
  loadSave() { const s = this.newSave(); if (qs.has('new')) return s; try { const raw = JSON.parse(localStorage.getItem('ratcity.save2') || 'null'); if (raw) { for (const k of ['abilities', 'tokens', 'flags', 'visited', 'dead']) s[k] = new Set(raw[k] || []); for (const k of ['hp', 'maxHp', 'ember', 'maxEmber', 'needle', 'shards', 'bench', 'rinds', 'karma', 'food', 'cycle', 'cycleT', 'cycleLen', 'line']) if (raw[k] !== undefined) s[k] = raw[k]; if (!this.world.rooms[s.bench.room]) s.bench = { room: this.world.start, x: null, y: null }; } } catch (e) { } return s; }
  persist() { const s = this.save; try { localStorage.setItem('ratcity.save2', JSON.stringify({ ...s, abilities: [...s.abilities], tokens: [...s.tokens], flags: [...s.flags], visited: [...s.visited], dead: [...s.dead] })); } catch (e) { } }
  owns(key) { return key.startsWith('token:') ? this.save.tokens.has(key) : this.save.abilities.has(key); }

  // ---------- rooms ----------
  enterRoom(id, entryGateId, at) {
    if (this.view) { this.stage.clear(); this.fx.clear(); this.view.dispose(); }
    const data = this.world.rooms[id]; this.room = new Room(id, data, this.world, this.save); this.view = new RoomView(this, this.room); this.save.visited.add(id);
    let sp; const from = entryGateId && entryGateId.from, pipe = from ? this.room.pipes.find(q => q.k === 'exit' && q.to === from) : null, gate = entryGateId && !from ? this.room.gates.find(g => g.id === entryGateId) : null; this.pipeRun = null;
    if (at && at.x != null) sp = { x: at.x, y: at.y, face: 1 }; else if (pipe) sp = { x: pipe.x + 0.5, y: pipe.y + 0.02, face: -pipe.d[0] || 1 }; else if (gate) sp = this.room.spawnAt(gate); else { const b = this.room.objects.find(o => o.k === 'bench'), q = this.room.pipes[0]; sp = b ? { x: b.x + 1.6, y: b.y, face: 1 } : q ? { x: q.x + 0.5, y: q.y + 0.02, face: 1 } : this.room.spawnAt(this.room.gates[0]); }
    const p = this.player, keep = gate && (gate.dir === 'left' || gate.dir === 'right') ? { vx: p.vx, sprint: p.sprint } : null; p.reset(sp.x, sp.y, sp.face || 1); p.tGrace = 1.1; this.stage && (this.stage.tQuiet = 0.9); if (keep) Object.assign(p, keep); if (sp.vy) p.vy = sp.vy; if (sp.pop) { // up through the floor: launched just high enough to clear the lip on the side being held, then carried over onto it
      const want = Math.sign(this.input.axisX), side = sp.lips[want] ? want : sp.face, lip = sp.lips[side], need = l => { const T = (1.1 + l.d) / MOVE.walk + 0.14; return l.y + Math.max(1.3, 7.5 * T * T) + 0.25; };
      const apex = need(lip); p.x = sp.px; p.y = 0.6; p.vx = 0; p.vy = Math.sqrt(2 * MOVE.gravity * (apex - 0.6)); p.face = side; p.pop = { t: 0, side, lips: sp.lips, apex, need }; sp = { x: lip.x, y: lip.y, face: side }; }
    p.safe = { x: sp.x, y: sp.y, face: sp.face || 1 }; this.entry = { room: id, gate: entryGateId, at: sp, mouth: pipe };
    if (pipe) { p.hidden = true; this.pipeRun = { path: this.room.pipePath(pipe).reverse(), s: 0, emerge: pipe, hold: sp }; }   // the rat is still in the pipe: it rides in from the wall and climbs out of the mouth
    this.stage.build(); this.cam.x = p.x; this.cam.y = p.y + 1.5; this.cam.look = 0; this._clampCam(); this.renderer.setCamera(this.cam.x, this.cam.y); this.view.ensure(this.renderer.camX, this.renderer.camY, 99);
    const z = this.zones[this.room.zone], B = this.view.B; this.audio.setAmbience(this.room.zone, { rain: B.rain, drips: B.drips, water: Math.min(1, this.room.pools.length / 3), dark: !!data.dark }); this.audio.setMusic(data.role === 'boss' && !this.save.flags.has('boss:' + id) ? null : this.room.zone);
    if (this.lastZone !== this.room.zone) { this.lastZone = this.room.zone; this.stage.banner(z.name); }
  }
  transition(gate) { if (this.trans) return; this.trans = { phase: 'out', t: 0, gate }; }
  _transStep(dt) { const T = this.trans; T.t += dt; const D = 0.16;
    if (T.phase === 'out') { this.renderer.fade = 1 - clamp(T.t / D, 0, 1); if (T.t >= D) { if (T.respawn) T.respawn(); else if (T.pipe) this.enterRoom(T.pipe.to, { from: T.pipe.from }); else this.enterRoom(T.gate.to, T.gate.entry); T.phase = 'in'; T.t = 0; } }
    else { this.renderer.fade = clamp(T.t / (D * 1.4), 0, 1); if (T.t >= D * 1.4) { this.renderer.fade = 1; this.trans = null; } } }

  // ---------- frame ----------
  frame(t) { const real = Math.max(0, Math.min(0.05, (t - this.last) / 1000)); this.last = t; this.advance(real); requestAnimationFrame(t => this.frame(t)); }
  advance(real) {
    if (this.hitstop > 0) { this.hitstop -= real; this.input.update(); this._late(0); } else { this.acc += real; let n = 0; while (this.acc >= STEP && n++ < 8) { this.acc -= STEP; this.input.update(); this.step(STEP); } if (n > 8) this.acc = 0; this._late(real); }
    this.input.endFrame(); this.renderer.render(real, this.view.waterMats); this.frames++; }
  step(dt) { this.time += dt; const p = this.player, r = this.room;
    if (this.trans) { this._transStep(dt); if (this.trans && this.trans.phase === 'out') return; }
    if (this.stage.paused(dt)) { this.fx.update(dt); return; }
    this._cycle(dt); if (this.sleepT > 0) { this.sleepT -= dt; if (this.sleepT <= 0 && !this.trans && !this.player.dead) this._sleepNow(); }
    if (this.pipeRun) { this._pipeStep(dt); this.fx.update(dt); return; }
    p.update(dt); this.stage.update(dt); this.fx.update(dt);
    // leaving through a gate
    if (!this.trans && !p.dead && !this.pipeRun) { let g = null; if (p.x < 0.55) g = r.gateAtExit(-1, p.y + 0.4); else if (p.x > r.w - 0.55) g = r.gateAtExit(r.w, p.y + 0.4); else if (p.y < -0.3) g = r.gateAtExit(p.x, -1); else if (p.y > r.h - 0.95) g = r.gateAtExit(p.x, r.h);
      if (g) this.transition(g); else { p.x = clamp(p.x, 0.4, r.w - 0.4); if (p.y < -3) this.hazardHit(true); } } }
  _late(dt) { const p = this.player; if (dt > 0) { const c = this.cam; c.look += ((p.sprint ? 3.4 : 2.2) * p.face - c.look) * (1 - Math.exp(-dt * 2.2)); const ly = p.crouch ? -5 : (this.input.down('up') && p.grounded && p.mode === 'normal' && Math.abs(p.vx) < 0.1 ? 4 : 0); c.lookY += (ly - c.lookY) * (1 - Math.exp(-dt * 2.5));
      const F = this.pipeRun && this.pipeRun.hold ? this.pipeRun.hold : p, tx = F.x + c.look, ty = F.y + 1.7 + c.lookY + clamp(p.vy * 0.07, -1.6, 0.5); const k = 1 - Math.exp(-dt * 7.5); c.x += (tx - c.x) * k; c.y += (ty - c.y) * (1 - Math.exp(-dt * (p.vy < -18 ? 14 : 6))); this._clampCam(); }
    this.renderer.setCamera(this.cam.x, this.cam.y); this.view.update(dt, this.renderer.camX, this.renderer.camY); this.stage.late(dt); }
  _clampCam() { const r = this.room, c = this.cam; c.x = r.w <= VIEW_TW ? r.w / 2 : clamp(c.x, VIEW_TW / 2, r.w - VIEW_TW / 2); c.y = r.h <= VIEW_TH ? r.h / 2 : clamp(c.y, VIEW_TH / 2, r.h - VIEW_TH / 2); }

  // ---------- pipes ----------
  // Every way between rooms, and the short cuts inside them, is a pipe: the rat goes in at one mouth and rides it to the other end.
  enterPipe(q) { const r = this.room, p = this.player; if (this.pipeRun || this.trans || p.dead) return false;
    if (q.outer && r.data.gate && r.data.gate.door == null && !(this.entry.mouth && this.entry.mouth.outer) && !this.stage.gateOk(r.data.gate)) { p.tPipe = 1.2; this.audio.play('deny', { vol: 0.5 }); this.stage.hud.showToast(this.stage.gateWhy(r.data.gate), 3.6); return false; }
    this.pipeRun = { path: r.pipePath(q), s: 0, to: q.k === 'exit' ? q.to : null, emerge: q.k === 'exit' ? null : r.pipes[q.other] };
    Object.assign(p, { hidden: true, vx: 0, vy: 0, mode: 'normal', atk: null, shoot: null, cast: null, sprint: false, grap: null }); p.rope.visible = false; p.slash.mesh.visible = false; p._place(); this.audio.play('grab', { vol: 0.7, rate: 0.7 }); this.stage.burst(q.x + 0.5, q.y + 0.5, 6, 0xd8d0b8, 3, { life: 0.35 }); return true; }
  _pipeStep(dt) { const R = this.pipeRun, p = this.player, n = R.path.length - 1; R.s += dt * 30; const k = Math.min(n, R.s), i = Math.min(n, Math.floor(k)), f = k - i, a = R.path[i], b = R.path[Math.min(n, i + 1)];
    const x = a[0] + (b[0] - a[0]) * f, y = a[1] + (b[1] - a[1]) * f; p.x = x; p.y = y - 0.5; this.dot.visible = this.dotL.visible = true; this.dot.position.set(x, y, 0); this.dotL.position.set(x, y, 0); p._place();
    if (R.s < n) return; this.dot.visible = this.dotL.visible = false;
    if (R.to) { this.pipeRun = null; this.trans = { phase: 'out', t: 0, pipe: { to: R.to, from: this.room.id } }; return; }
    const q = R.emerge; this.pipeRun = null; p.reset(q.x + 0.5, q.y + 0.02, -q.d[0] || p.face); p.vx = -q.d[0] * 4.5; p.vy = q.d[1] < 0 ? 8.5 : q.d[1] > 0 ? -1 : 0; p.tPipe = 0.45; p.tGrace = 1.1; this.stage.tQuiet = 0.9; p.safe = { x: p.x, y: p.y, face: p.face }; this.stage.burst(q.x + 0.5, q.y + 0.5, 6, 0xd8d0b8, 3, { life: 0.35 }); this.audio.play('land', { vol: 0.4 }); }

  // ---------- the storm cycle ----------
  // Each cycle is a dry spell of 400 to 800 seconds. The last minute is the warning, the last twelve seconds shake, and then the storm
  // comes down: any room that is not sheltered turns deadly. Sleeping in a shelter starts the next cycle.
  _cycle(dt) { const s = this.save, C = this.world.cycle, p = this.player; if (p.dead) return; s.cycleT += dt; const left = s.cycleLen - s.cycleT; this.left = left; this.warn = clamp(1 - left / C.warn, 0, 1);
    if (left < C.warn && !this.warned) { this.warned = true; this.stage.hud.showToast('THE AIR GOES HEAVY. THE STORM IS A MINUTE OFF.', 4); this.audio.play('deny', { vol: 0.3, rate: 0.5 }); }
    if (left < C.shake && left > 0) this.renderer.shake = Math.max(this.renderer.shake, 0.04 + 0.16 * (1 - left / C.shake) ** 2);
    if (left > 0) return; const safe = this.room.kind === 'shelter' || this.room.data.danger === 'None';
    if (!this.stormOn) { this.stormOn = true; this.stage.hud.showBanner('THE STORM', safe ? 'It breaks over the city. Stay under cover.' : 'Get under cover.', 3.2); this.renderer.flash = 0.5; this.renderer.flashColor.set(0xcfe0ff); }
    if (safe || this.trans || p.hidden) return; this.renderer.shake = Math.max(this.renderer.shake, 0.22); this.tStorm = (this.tStorm || 0) + dt; if (this.tStorm > 1.25) { this.tStorm = 0; this.renderer.flash = 0.25; this.renderer.flashColor.set(0xcfe0ff); p.hurt(1, p.x - p.face, { force: true }); } }
  newCycle() { const s = this.save; s.cycle++; s.cycleT = 0; s.cycleLen = this.rollCycle(); s.food = 0; s.dead.clear(); this.warned = false; this.stormOn = false; this.tStorm = 0; }
  // sleeping in a shelter: a fed rat wakes with more karma, a hungry one just wakes
  sleep() { if (this.trans || this.sleepT > 0) return; const p = this.player; this.audio.setMusic(null); p.rest = { t: 0 }; p.vx = 0; this.sleepT = 2.1; }   // the rat lies down first; the world keeps running while it does
  _sleepNow() { const s = this.save, fed = s.food >= 2;
    this.trans = { phase: 'out', t: -0.2, respawn: () => { if (fed) s.karma = Math.min(5, s.karma + 1); this.newCycle(); s.hp = s.maxHp; this.persist(); this.lastZone = this.room.zone; this.enterRoom(s.bench.room, null, s.bench); this.player.rest = { t: 0, wake: true, hold: 2.0 }; this.stage.hud.showBanner('CYCLE ' + s.cycle, fed ? 'You slept fed. Karma ' + s.karma + '.' : 'You slept hungry. Karma holds at ' + s.karma + '.', 4.2, true); } }; }

  // ---------- things the rat does to the world ----------
  meleeHit(box, atk, def, p) { return this.stage.meleeHit(box, atk, def, p); }
  fireArrow(p) { this.stage.fireArrow(p); } fireBolt(p) { this.stage.fireBolt(p); }
  ghost(p) { this.stage.ghost(p); }
  hazardHit(pit) { const p = this.player; if (p.dead || this.trans) return; const dead = this.save.hp - 1 <= 0; p.hurt(1, p.x, { force: true }); if (dead) return; p.lock = 0.5; this.audio.play('respawn', { vol: 0.6 });
    this.trans = { phase: 'out', t: 0, respawn: () => { const s = p.safe; const inv = p.tInv; p.reset(s.x, s.y, s.face || 1); p.tInv = 1.2; p.safe = s; this.cam.x = p.x; this.cam.y = p.y + 1.5; this._clampCam(); } }; }
  onDeath() { this.audio.play('death'); this.audio.setMusic(null); this.hitstop = 0.25; setTimeout(() => { this.trans = { phase: 'out', t: -0.4, respawn: () => { const s = this.save; s.hp = s.maxHp; s.ember = 0; s.karma = Math.max(1, s.karma - 1); this.newCycle(); this.player.dead = false; this.lastZone = this.world.rooms[s.bench.room].zone; this.enterRoom(s.bench.room, null, s.bench.x != null ? s.bench : null); this.persist(); this.stage.hud.showBanner('CYCLE ' + s.cycle, 'You wake in the last shelter. Karma ' + s.karma + '.', 4.2, true); } }; }, 1900); }
}
new Game().boot().catch(e => { console.error(e); document.body.insertAdjacentHTML('beforeend', '<pre style="color:#f88;position:fixed;top:0;left:0;font:12px monospace;white-space:pre-wrap">' + (e.stack || e) + '</pre>'); });
