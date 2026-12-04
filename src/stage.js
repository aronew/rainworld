// The stage: everything in a room that is not terrain or the rat — creatures, props you can touch, projectiles, HUD.
export class Stage {
  constructor(game) { this.game = game; this.ents = []; }
  build() {} clear() { this.ents.length = 0; } update(dt) {} late(dt) {} paused(dt) { return false; } banner(text) {}
  meleeHit(box, atk, def, p) { return { hit: false }; } fireArrow(p) {} fireBolt(p) {} ghost(p) {}
}
