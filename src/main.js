// Rat City — game loop, room flow, camera and the glue between the rat, the world and everything living in it.
import { Renderer } from './render/renderer.js';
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
    this.stage = new Stage(this);
    const start = qs.get('room') || this.save.bench.room; this.enterRoom(start, null, qs.get('x') ? { x: +qs.get('x'), y: +qs.get('y') } : (qs.get('room') ? null : this.save.bench));
    document.getElementById('boot')?.remove(); this.last = performance.now(); requestAnimationFrame(t => this.frame(t)); window.__game = this;
  }
  // ---------- save ----------
  newSave() { return { abilities: new Set(), tokens: new Set(), flags: new Set(), visited: new Set(), hp: 5, maxHp: 5, ember: 0, maxEmber: 9, needle: 0, shards: 0, bench: { room: this.world.start, x: null, y: null } }; }
  loadSave() { const s = this.newSave(); if (qs.has('new')) return s; try { const raw = JSON.parse(localStorage.getItem('ratcity.save') || 'null'); if (raw) { for (const k of ['abilities', 'tokens', 'flags', 'visited']) s[k] = new Set(raw[k]); for (const k of ['hp', 'maxHp', 'ember', 'maxEmber', 'needle', 'shards', 'bench']) if (raw[k] !== undefined) s[k] = raw[k]; } } catch (e) { } return s; }
  persist() { const s = this.save; try { localStorage.setItem('ratcity.save', JSON.stringify({ ...s, abilities: [...s.abilities], tokens: [...s.tokens], flags: [...s.flags], visited: [...s.visited] })); } catch (e) { } }
  owns(key) { return key.startsWith('token:') ? this.save.tokens.has(key) : this.save.abilities.has(key); }

  // ---------- rooms ----------
  enterRoom(id, entryGateId, at) {
    if (this.view) { this.stage.clear(); this.fx.clear(); this.view.dispose(); }
    const data = this.world.rooms[id]; this.room = new Room(id, data, this.world, this.save); this.view = new RoomView(this, this.room); this.save.visited.add(id);
    let sp; const gate = entryGateId ? this.room.gates.find(g => g.id === entryGateId) : null;
    if (at && at.x != null) sp = { x: at.x, y: at.y, face: 1 }; else if (gate) sp = this.room.spawnAt(gate); else { const b = this.room.objects.find(o => o.k === 'bench'); sp = b ? { x: b.x + 1.6, y: b.y, face: 1 } : this.room.spawnAt(this.room.gates[0]); }
    const p = this.player, keep = gate && (gate.dir === 'left' || gate.dir === 'right') ? { vx: p.vx, sprint: p.sprint } : null; p.reset(sp.x, sp.y, sp.face || 1); p.tGrace = 1.1; this.stage && (this.stage.tQuiet = 0.9); if (keep) Object.assign(p, keep); if (sp.vy) p.vy = sp.vy; if (sp.pop) { // up through the floor: launched just high enough to clear the lip on the side being held, then carried over onto it
      const want = Math.sign(this.input.axisX), side = sp.lips[want] ? want : sp.face, lip = sp.lips[side], need = l => { const T = (1.1 + l.d) / MOVE.walk + 0.14; return l.y + Math.max(1.3, 7.5 * T * T) + 0.25; };
      const apex = need(lip); p.x = sp.px; p.y = 0.6; p.vx = 0; p.vy = Math.sqrt(2 * MOVE.gravity * (apex - 0.6)); p.face = side; p.pop = { t: 0, side, lips: sp.lips, apex, need }; sp = { x: lip.x, y: lip.y, face: side }; }
    p.safe = { x: sp.x, y: sp.y, face: sp.face || 1 }; this.entry = { room: id, gate: entryGateId, at: sp };
    this.stage.build(); this.cam.x = p.x; this.cam.y = p.y + 1.5; this.cam.look = 0; this._clampCam(); this.renderer.setCamera(this.cam.x, this.cam.y); this.view.ensure(this.renderer.camX, this.renderer.camY, 99);
    const z = this.zones[this.room.zone], B = this.view.B; this.audio.setAmbience(this.room.zone, { rain: B.rain, drips: B.drips, water: Math.min(1, this.room.pools.length / 3), dark: !!data.dark }); this.audio.setMusic(data.role === 'boss' && !this.save.flags.has('boss:' + id) ? null : this.room.zone);
    if (this.lastZone !== this.room.zone) { this.lastZone = this.room.zone; this.stage.banner(z.name); }
  }
  transition(gate) { if (this.trans) return; this.trans = { phase: 'out', t: 0, gate }; }
  _transStep(dt) { const T = this.trans; T.t += dt; const D = 0.16;
    if (T.phase === 'out') { this.renderer.fade = 1 - clamp(T.t / D, 0, 1); if (T.t >= D) { if (T.respawn) T.respawn(); else this.enterRoom(T.gate.to, T.gate.entry); T.phase = 'in'; T.t = 0; } }
    else { this.renderer.fade = clamp(T.t / (D * 1.4), 0, 1); if (T.t >= D * 1.4) { this.renderer.fade = 1; this.trans = null; } } }

  // ---------- frame ----------
  frame(t) { const real = Math.max(0, Math.min(0.05, (t - this.last) / 1000)); this.last = t; this.advance(real); requestAnimationFrame(t => this.frame(t)); }
  advance(real) {
    if (this.hitstop > 0) { this.hitstop -= real; this.input.update(); this._late(0); } else { this.acc += real; let n = 0; while (this.acc >= STEP && n++ < 8) { this.acc -= STEP; this.input.update(); this.step(STEP); } if (n > 8) this.acc = 0; this._late(real); }
    this.input.endFrame(); this.renderer.render(real, this.view.waterMats); this.frames++; }
  step(dt) { this.time += dt; const p = this.player, r = this.room;
    if (this.trans) { this._transStep(dt); if (this.trans && this.trans.phase === 'out') return; }
    if (this.stage.paused(dt)) { this.fx.update(dt); return; }
    p.update(dt); this.stage.update(dt); this.fx.update(dt);
    // leaving through a gate
    if (!this.trans && !p.dead) { let g = null; if (p.x < 0.55) g = r.gateAtExit(-1, p.y + 0.4); else if (p.x > r.w - 0.55) g = r.gateAtExit(r.w, p.y + 0.4); else if (p.y < -0.3) g = r.gateAtExit(p.x, -1); else if (p.y > r.h - 0.95) g = r.gateAtExit(p.x, r.h);
      if (g) this.transition(g); else { p.x = clamp(p.x, 0.4, r.w - 0.4); if (p.y < -3) this.hazardHit(true); } } }
  _late(dt) { const p = this.player; if (dt > 0) { const c = this.cam; c.look += ((p.sprint ? 3.4 : 2.2) * p.face - c.look) * (1 - Math.exp(-dt * 2.2)); const ly = p.crouch ? -5 : (this.input.down('up') && p.grounded && p.mode === 'normal' && Math.abs(p.vx) < 0.1 ? 4 : 0); c.lookY += (ly - c.lookY) * (1 - Math.exp(-dt * 2.5));
      const tx = p.x + c.look, ty = p.y + 1.7 + c.lookY + clamp(p.vy * 0.07, -1.6, 0.5); const k = 1 - Math.exp(-dt * 7.5); c.x += (tx - c.x) * k; c.y += (ty - c.y) * (1 - Math.exp(-dt * (p.vy < -18 ? 14 : 6))); this._clampCam(); }
    this.renderer.setCamera(this.cam.x, this.cam.y); this.view.update(dt, this.renderer.camX, this.renderer.camY); this.stage.late(dt); }
  _clampCam() { const r = this.room, c = this.cam; c.x = r.w <= VIEW_TW ? r.w / 2 : clamp(c.x, VIEW_TW / 2, r.w - VIEW_TW / 2); c.y = r.h <= VIEW_TH ? r.h / 2 : clamp(c.y, VIEW_TH / 2, r.h - VIEW_TH / 2); }

  // ---------- things the rat does to the world ----------
  meleeHit(box, atk, def, p) { return this.stage.meleeHit(box, atk, def, p); }
  fireArrow(p) { this.stage.fireArrow(p); } fireBolt(p) { this.stage.fireBolt(p); }
  ghost(p) { this.stage.ghost(p); }
  hazardHit(pit) { const p = this.player; if (p.dead || this.trans) return; const dead = this.save.hp - 1 <= 0; p.hurt(1, p.x, { force: true }); if (dead) return; p.lock = 0.5; this.audio.play('respawn', { vol: 0.6 });
    this.trans = { phase: 'out', t: 0, respawn: () => { const s = p.safe; const inv = p.tInv; p.reset(s.x, s.y, s.face || 1); p.tInv = 1.2; p.safe = s; this.cam.x = p.x; this.cam.y = p.y + 1.5; this._clampCam(); } }; }
  onDeath() { this.audio.play('death'); this.audio.setMusic(null); this.hitstop = 0.25; setTimeout(() => { this.trans = { phase: 'out', t: -0.4, respawn: () => { const s = this.save; s.hp = s.maxHp; s.ember = 0; this.player.dead = false; this.lastZone = null; this.enterRoom(s.bench.room, null, s.bench.x != null ? s.bench : null); this.persist(); } }; }, 1900); }
}
new Game().boot().catch(e => { console.error(e); document.body.insertAdjacentHTML('beforeend', '<pre style="color:#f88;position:fixed;top:0;left:0;font:12px monospace;white-space:pre-wrap">' + (e.stack || e) + '</pre>'); });
