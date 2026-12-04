// The depth behind a room: a lit haze, then three fog-bound silhouette panels sliding at their own speeds, and a black foreground fringe.
import { THREE, canvasTexture } from '../render/renderer.js';
import { VIEW_TW, VIEW_TH, VIEW_H, TILE } from '../config.js';
import { hashStr, clamp } from '../util.js';
import { KITS } from './kit.js';

const css = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
const cache = new Map();
const tex = (key, make, smooth) => { if (!cache.has(key)) { const t = canvasTexture(make()); if (smooth) { t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearFilter; } cache.set(key, t); } const t = cache.get(key).clone(); t.needsUpdate = true; return t; };

function skyCanvas(S) { const c = document.createElement('canvas'); c.width = 8; c.height = 256; const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, css(S.sky[0])); gr.addColorStop(0.5, css(S.sky[1])); gr.addColorStop(1, css(S.sky[2])); g.fillStyle = gr; g.fillRect(0, 0, 8, 256); return c; }
function veilCanvas(S) { const c = document.createElement('canvas'); c.width = 8; c.height = 128; const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 128), f = S.fog;
  gr.addColorStop(0, css(f, 0)); gr.addColorStop(0.45, css(f, 0.05)); gr.addColorStop(1, css(f, S.veil)); g.fillStyle = gr; g.fillRect(0, 0, 8, 128); return c; }

// Depth panels are soft paintings stretched across the view. Cutting their alpha to a hard edge and stepping their tones gives them the same crisp grain as the foreground.
const PVS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const PFS = `uniform sampler2D map; uniform vec2 rep, off; uniform vec3 gain; uniform float steps; varying vec2 vUv;
void main(){ vec4 c = texture2D(map, vec2(vUv.x * rep.x + off.x, vUv.y)); float a = c.a < 0.2 ? 0.0 : c.a < 0.55 ? smoothstep(0.2, 0.26, c.a) * 0.5 : 0.5 + 0.5 * smoothstep(0.55, 0.62, c.a); if (a <= 0.0) discard;
  vec3 k = floor(c.rgb * steps + 0.5) / steps; gl_FragColor = vec4(k * gain, a); }`;
function panelMesh(t, order, gain) { const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ vertexShader: PVS, fragmentShader: PFS, transparent: true, depthTest: false, depthWrite: false,
    uniforms: { map: { value: t }, rep: { value: new THREE.Vector2(1, 1) }, off: { value: new THREE.Vector2() }, gain: { value: new THREE.Vector3(gain, gain, gain) }, steps: { value: 20 } } })); m.material.map = t; m.renderOrder = order; m.frustumCulled = false; return m; }
function plane(t, order) { const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthTest: false, depthWrite: false })); m.renderOrder = order; m.frustumCulled = false; return m; }

export class Backdrop {
  constructor(scene, room, B, zoneId) { this.scene = scene; this.room = room; this.B = B; this.layers = []; this.zone = zoneId; this._build(); this.ready = Promise.resolve(); }
  _build() { const S = this.B.sil, K = KITS[this.zone], z = this.zone, seed = hashStr(this.room.id);
    const full = (t, order) => { const m = plane(t, order); this.scene.add(m); this.layers.push({ m, full: true }); return m; };
    const panel = (name, order, p, scale, slide) => { const c = K[name], s = Math.max(scale, (VIEW_H + 48) / c.height), t = tex(z + ':' + name, () => c, true); t.wrapS = THREE.MirroredRepeatWrapping; const m = panelMesh(t, order, 0.93); this.scene.add(m);
      this.layers.push({ m, panel: true, p, wTiles: c.width * s / TILE, hTiles: c.height * s / TILE, ox: ((seed >> (order * 3)) & 255) / 255 * 2, slide }); return m; };
    full(tex(z + ':sky', () => skyCanvas(S), true), 0);
    panel('far', 1, 0.05, 2.4, 0.5); panel('mid', 2, 0.12, 2.4, 0.7); full(tex(z + ':veil', () => veilCanvas(S), true), 3); panel('near', 4, 0.24, 2.4, 0.9);
    // the fringe: growth from the room's ceiling and mounds at its floor, nearer than the play space and sliding faster than it
    const fringe = (name, top) => { const c = K[name], s = 1.5, t = tex(z + ':' + name, () => c, false); t.wrapS = THREE.MirroredRepeatWrapping; const m = plane(t, 38); this.scene.add(m); this.layers.push({ m, front: top ? 1 : -1, wTiles: c.width * s / TILE, hTiles: c.height * s / TILE, ox: (seed & 63) / 63 * 2 }); };
    fringe('frontTop', true); fringe('frontBottom', false); }
  update(camX, camY) { const room = this.room, span = Math.max(0, room.h - VIEW_TH), tY = span > 0 ? clamp((camY - VIEW_TH / 2) / span, 0, 1) : 0.5, W = VIEW_TW + 1;
    for (const L of this.layers) { const m = L.m; if (L.full) { m.scale.set(W, VIEW_TH + 1, 1); m.position.set(camX, camY, 0); continue; }
      // the mesh rides the camera; the texture slides underneath it
      const t = m.material.map; m.scale.set(W, L.hTiles, 1); t.repeat.x = W / L.wTiles;
      if (L.front) { const P = 1.25; t.offset.x = (camX * P) / L.wTiles + L.ox - t.repeat.x / 2;
        if (L.front > 0) { const top = camY + VIEW_TH / 2, edge = top + (room.h - top) * P; m.position.set(camX, edge - L.hTiles / 2 + 0.4, 0); m.visible = edge - L.hTiles < top; }
        else { const bot = camY - VIEW_TH / 2, edge = bot - bot * P; m.position.set(camX, edge + L.hTiles / 2 - 1.2, 0); m.visible = edge + L.hTiles > bot; } continue; }
      if (L.panel) { const u = m.material.uniforms; u.rep.value.x = W / L.wTiles; u.off.value.x = (camX * L.p) / L.wTiles + L.ox - u.rep.value.x / 2; } else t.offset.x = (camX * L.p) / L.wTiles + L.ox - t.repeat.x / 2; const slack = L.hTiles - VIEW_TH; m.position.set(camX, camY + (0.5 - tY) * slack * L.slide, 0); } }
  dispose() { for (const L of this.layers) { this.scene.remove(L.m); L.m.geometry.dispose(); L.m.material.map.dispose(); L.m.material.dispose(); } this.layers.length = 0; }
}
