// Rain: two sheets of falling streaks (one behind the walls, one in front of everything) and the splashes where it lands.
import { THREE, loadTexture } from './render/renderer.js';
import { VIEW_TW, VIEW_TH, TILE } from './config.js';
import { FX } from './assets.js';

const cache = new Map();
const sheet = url => { if (!cache.has(url)) cache.set(url, loadTexture(url).then(t => { t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t; })); return cache.get(url); };
export const preloadRain = () => Promise.all(['assets/rain/RainFar_256x256_16f.png', 'assets/rain/RainNear_256x256_16f.png'].map(sheet));
const VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const FS = `uniform sampler2D map; uniform float frame, frames, opacity; uniform vec2 rep, off; uniform vec3 tint; varying vec2 vUv;
void main(){ vec2 uv = fract(vUv * rep + off); uv.x = (clamp(uv.x, 0.002, 0.998) + frame) / frames; vec4 c = texture2D(map, uv); gl_FragColor = vec4(tint, min(1.0, c.a * opacity * 3.2)); }`;

export class Rain {
  constructor(game, group, room, B) { this.game = game; this.room = room; this.B = B; this.k = B.rain || 0; this.layers = []; this.acc = 0; this.t = 0; if (this.k <= 0) return;
    const add = (url, order, scale, opacity, par, fps, tint) => sheet(url).then(t => { if (this.dead) return; const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, transparent: true, depthTest: false, depthWrite: false,
        uniforms: { map: { value: t }, frame: { value: 0 }, frames: { value: 16 }, opacity: { value: opacity }, rep: { value: new THREE.Vector2() }, off: { value: new THREE.Vector2() }, tint: { value: new THREE.Color(tint) } } }));
      m.renderOrder = order; m.frustumCulled = false; m.scale.set(VIEW_TW + 1, VIEW_TH + 1, 1); const size = 256 * scale / TILE; m.material.uniforms.rep.value.set((VIEW_TW + 1) / size, (VIEW_TH + 1) / size); group.add(m); this.layers.push({ m, size, par, fps }); });
    // on lit fog, rain reads as dark streaks
    const S = B.sil, tone = (a, b, t) => new THREE.Color().setRGB((a[0] + (b[0] - a[0]) * t) / 255, (a[1] + (b[1] - a[1]) * t) / 255, (a[2] + (b[2] - a[2]) * t) / 255);
    add('assets/rain/RainFar_256x256_16f.png', 5, 1, Math.min(1, 0.5 + this.k * 0.5), 0.5, 14, tone(S.fog, S.atmo, 0.9));            // seen through the arches and broken walls
    if (this.k >= 0.5) add('assets/rain/RainNear_256x256_16f.png', 7, 1.6, 0.5 + this.k * 0.2, 1.0, 18, tone(S.atmo, S.ink, 0.25));   // heavier streaks, still behind the silhouettes so the black masses stay clean
  }
  update(dt, camX, camY) { if (this.k <= 0) return; this.t += dt; for (const L of this.layers) { const u = L.m.material.uniforms; u.frame.value = Math.floor(this.t * L.fps) % 16; u.off.value.set((camX * L.par) / L.size, (camY * L.par) / L.size); L.m.position.set(camX, camY, 0); }
    if (this.k < 0.5) return; const room = this.room, g = this.game; this.acc += dt * this.k * 55; const top = Math.min(room.h - 1, Math.floor(camY + VIEW_TH / 2));
    while (this.acc > 1) { this.acc -= 1; const x = camX + (Math.random() - 0.5) * VIEW_TW; const cx = Math.floor(x); if (cx < 1 || cx >= room.w - 1 || room.solid(cx, top)) continue;
      for (let y = top; y > Math.max(0, top - VIEW_TH - 2); y--) { if (room.inWater(cx, y)) { const pool = g.view.poolAt(x, y); if (pool) { g.fx.spawn(FX.rainWater, x, pool.top + 0.2, { ms: 55 }); if (Math.random() < 0.3) pool.splash(x, -0.12, 0.2); } break; }
        if (room.solid(cx, y - 1)) { g.fx.spawn(FX.rainHit, x, y + 0.3, { ms: 50 }); break; } } } }
  dispose() { this.dead = true; for (const L of this.layers) { L.m.parent && L.m.parent.remove(L.m); L.m.geometry.dispose(); L.m.material.dispose(); } this.layers.length = 0; }
}
