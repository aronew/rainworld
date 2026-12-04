// Keyboard + gamepad. Actions are polled: down(a), pressed(a) (this frame), released(a).
const MAP = {
  left: ['ArrowLeft', 'KeyA'], right: ['ArrowRight', 'KeyD'], up: ['ArrowUp', 'KeyW'], down: ['ArrowDown', 'KeyS'],
  jump: ['Space', 'KeyZ'], attack: ['KeyX', 'KeyJ'], dash: ['KeyC', 'ShiftLeft', 'KeyK'], grapple: ['KeyV', 'KeyL'],
  bow: ['KeyF', 'KeyU'], spell: ['KeyR', 'KeyI'], interact: ['KeyE', 'Enter'], map: ['KeyM', 'Tab'], pause: ['Escape', 'KeyP'],
};
const PAD = { jump: 0, attack: 2, dash: 7, grapple: 5, bow: 3, spell: 1, interact: 3, map: 8, pause: 9 };
export class Input {
  constructor(target = window) {
    this.keys = new Set(); this.now = {}; this.prev = {}; this.virtual = {};
    target.addEventListener('keydown', e => { if (Object.values(MAP).some(k => k.includes(e.code))) e.preventDefault(); this.keys.add(e.code); });
    target.addEventListener('keyup', e => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }
  update() {
    this.prev = this.now; const n = {}; const pad = (navigator.getGamepads && [...navigator.getGamepads()].find(p => p)) || null;
    for (const a in MAP) n[a] = MAP[a].some(k => this.keys.has(k)) || !!this.virtual[a];
    if (pad) { const ax = pad.axes[0] || 0, ay = pad.axes[1] || 0; n.left ||= ax < -0.4 || pad.buttons[14]?.pressed; n.right ||= ax > 0.4 || pad.buttons[15]?.pressed; n.up ||= ay < -0.5 || pad.buttons[12]?.pressed; n.down ||= ay > 0.5 || pad.buttons[13]?.pressed; for (const a in PAD) n[a] ||= !!pad.buttons[PAD[a]]?.pressed; }
    this.now = n; for (const a in n) if (n[a] && !this.prev[a]) (this.latch ||= {})[a] = true;   // presses latched for once-per-frame readers (the HUD)
  }
  uiPressed(a) { return !!(this.latch && this.latch[a]); }
  endFrame() { this.latch = null; }
  down(a) { return !!this.now[a]; }
  pressed(a) { return !!this.now[a] && !this.prev[a]; }
  released(a) { return !this.now[a] && !!this.prev[a]; }
  get axisX() { return (this.now.right ? 1 : 0) - (this.now.left ? 1 : 0); }
  get axisY() { return (this.now.up ? 1 : 0) - (this.now.down ? 1 : 0); }
}
