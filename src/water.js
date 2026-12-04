// Flood water: one mesh per pool, drawn in a second pass that refracts and mirrors the finished scene.
// The surface is a row of springs, so the rat, enemies and falling drops all leave moving wakes.
import { THREE, LAYER_WATER } from './render/renderer.js';
import { VIEW_TW, VIEW_TH, TILE } from './config.js';
import { hex } from './util.js';

const VS = `varying vec2 vW; void main(){ vW = position.xy; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`;
const FS = `precision highp float;
uniform sampler2D tScene, tWave; uniform float uTime, uTop, uX0, uSpan, uN; uniform vec2 uCam, uView; uniform vec3 uShallow, uDeep, uFoam; varying vec2 vW;
float waveAt(float x){ float f = clamp((x - uX0) / uSpan, 0.0, 1.0) * (uN - 1.0); float i = floor(f); float a = texture2D(tWave, vec2((i + 0.5) / uN, 0.5)).r; float b = texture2D(tWave, vec2((min(i + 1.0, uN - 1.0) + 0.5) / uN, 0.5)).r; return mix(a, b, f - i); }
void main(){
  vec2 w = (floor(vW * ${TILE}.0) + 0.5) / ${TILE}.0;
  float amb = sin(w.x * 1.9 + uTime * 1.5) * 0.028 + sin(w.x * 4.7 - uTime * 2.2) * 0.014;
  float surf = uTop + waveAt(w.x) + amb; float d = surf - w.y; if (d < 0.0) discard;
  vec2 uv = (w - uCam) / uView + 0.5;
  float wob = (sin(w.y * 7.0 + uTime * 1.8 + w.x * 2.3) + sin(w.y * 13.0 - uTime * 2.6)) * 0.035 * smoothstep(0.0, 0.7, d);
  vec3 under = texture2D(tScene, uv + vec2(wob / uView.x, 0.0)).rgb;
  float k = 1.0 - exp(-d * 0.42);
  vec3 col = mix(under * mix(vec3(1.0), uShallow * 1.9, 0.6), uDeep, k * 0.86);
  // mirrored scene, strongest just under the surface
  float my = surf + d * 1.15; vec2 ruv = vec2(uv.x + sin(w.y * 16.0 + uTime * 3.2) * 0.0035 * (1.0 + d), (my - uCam.y) / uView.y + 0.5);
  vec3 refl = texture2D(tScene, clamp(ruv, 0.0, 1.0)).rgb; float fres = exp(-d * 1.05) * 0.46 * step(ruv.y, 1.0);
  col = mix(col, refl * mix(vec3(1.0), uShallow * 2.0, 0.35), fres);
  // light bands drifting down through the top of the pool
  float band = sin(w.x * 3.1 + w.y * 1.7 + uTime * 0.9) * sin(w.x * 1.3 - uTime * 0.6); col += uShallow * max(0.0, band - 0.72) * 0.9 * exp(-d * 0.8);
  // surface: a bright meniscus with a darker line beneath it
  float px = 1.0 / ${TILE}.0; if (d < px * 2.0) col = mix(col, uFoam, 0.82); else if (d < px * 3.0) col = mix(col, uFoam, 0.3); else if (d < px * 5.0) col *= 0.82;
  float sl = abs(dFdx(surf)) * ${TILE}.0; col = mix(col, uFoam, clamp(sl * 1.2 - 0.25, 0.0, 0.6) * step(d, px * 6.0));
  gl_FragColor = vec4(col, 1.0); }`;

export class Pool {
  constructor(scene, p, B, order) {
    this.p = p; this.x0 = p.x0; this.x1 = p.x1 + 1; this.top = p.top + 1 - 0.18; this.n = (p.x1 - p.x0 + 1) * 4 + 1; this.h = new Float32Array(this.n); this.v = new Float32Array(this.n);
    this.tex = new THREE.DataTexture(this.h, this.n, 1, THREE.RedFormat, THREE.FloatType); this.tex.magFilter = this.tex.minFilter = THREE.NearestFilter; this.tex.needsUpdate = true;
    const pos = [], idx = []; for (const [y, a, b] of p.rows) { const yt = y === p.top ? y + 1.6 : y + 1, k = pos.length / 3; pos.push(a, y, 0, b + 1, y, 0, b + 1, yt, 0, a, yt, 0); idx.push(k, k + 1, k + 2, k, k + 2, k + 3); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx);
    const c = h => new THREE.Color(h);
    this.mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, depthTest: false, depthWrite: false, extensions: { derivatives: true },
      uniforms: { tScene: { value: null }, tWave: { value: this.tex }, uTime: { value: 0 }, uTop: { value: this.top }, uX0: { value: this.x0 }, uSpan: { value: this.x1 - this.x0 }, uN: { value: this.n }, uCam: { value: new THREE.Vector2() }, uView: { value: new THREE.Vector2(VIEW_TW, VIEW_TH) }, uShallow: { value: c(B.water.shallow) }, uDeep: { value: c(B.water.deep) }, uFoam: { value: c(B.water.foam) } } });
    this.mesh = new THREE.Mesh(geo, this.mat); this.mesh.layers.set(LAYER_WATER); this.mesh.renderOrder = order; this.mesh.frustumCulled = false; scene.add(this.mesh); this.scene = scene; this.quiet = 0;
  }
  contains(x) { return x >= this.x0 && x <= this.x1; }
  heightAt(x) { const f = Math.max(0, Math.min(this.n - 1, (x - this.x0) * 4)); const i = Math.floor(f), j = Math.min(this.n - 1, i + 1); return this.top + this.h[i] + (this.h[j] - this.h[i]) * (f - i); }
  splash(x, power, width = 0.6) { const c = (x - this.x0) * 4, r = Math.max(1, width * 4); for (let i = Math.max(0, Math.floor(c - r)); i <= Math.min(this.n - 1, Math.ceil(c + r)); i++) { const t = 1 - Math.abs(i - c) / (r + 1); this.v[i] += power * t; } this.quiet = 0; }
  update(dt) { if (this.quiet > 4) return; const n = this.n, h = this.h, v = this.v, K = 110, D = 2.6, S = 900; let e = 0; const steps = 2, sdt = Math.min(dt, 1 / 30) / steps;
    for (let s = 0; s < steps; s++) { for (let i = 0; i < n; i++) { const l = h[i > 0 ? i - 1 : i], r = h[i < n - 1 ? i + 1 : i]; v[i] += (-K * h[i] + S * (l + r - 2 * h[i]) * 0.5 - D * v[i]) * sdt; }
      for (let i = 0; i < n; i++) { h[i] += v[i] * sdt; if (h[i] > 0.7) h[i] = 0.7; else if (h[i] < -0.7) h[i] = -0.7; e += Math.abs(v[i]) + Math.abs(h[i]); } }
    this.quiet = e < 0.01 ? this.quiet + dt : 0; this.tex.needsUpdate = true; }
  dispose() { this.scene.remove(this.mesh); this.mesh.geometry.dispose(); this.mat.dispose(); this.tex.dispose(); }
}
