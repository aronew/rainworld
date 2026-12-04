// Sprite rigs: a creature is a handful of pixel parts placed, rotated and mirrored every frame.
import { THREE, canvasTexture, lightSprite } from '../render/renderer.js';
import { TILE } from '../config.js';

const VS = `varying vec2 vUv; uniform vec4 uUV; void main(){ vUv = uv * uUV.zw + uUV.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FS = `uniform sampler2D map; uniform float uFlash, uAlpha; uniform vec3 uTint, uFlashCol; varying vec2 vUv; void main(){ vec4 c = texture2D(map, vUv); if (c.a < 0.5) discard; vec3 k = c.rgb; float l = dot(k, vec3(0.3, 0.59, 0.11)), hi = max(k.r, max(k.g, k.b)); k = mix(vec3(l), k, 0.62) * mix(0.62, 1.0, smoothstep(0.72, 0.95, hi)); gl_FragColor = vec4(mix(k * uTint, uFlashCol, uFlash), c.a * uAlpha); }`;
const texOf = new WeakMap();
const tex = canvas => { let t = texOf.get(canvas); if (!t) { t = canvasTexture(canvas); texOf.set(canvas, t); } return t; };

export class Part {
  // src: { canvas, px, py, fw?, fh?, cols? } - frames run left to right and wrap into rows when the sheet has several
  constructor(rig, src, order, tint) {
    const fw = src.fw || src.canvas.width, fh = src.fh || src.canvas.height; this.cols = src.cols || Math.round(src.canvas.width / fw); this.rows = Math.max(1, Math.round(src.canvas.height / fh)); this.n = src.n || this.cols * this.rows; this.src = src;
    const geo = new THREE.PlaneGeometry(fw / TILE, fh / TILE); geo.translate((fw / 2 - src.px) / TILE, -(fh / 2 - src.py) / TILE, 0);
    this.uv = new THREE.Vector4(0, 1 - 1 / this.rows, 1 / this.cols, 1 / this.rows); this.tint = { value: tint ? new THREE.Vector3(...tint) : rig.uTint.value };
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, transparent: true, depthTest: false, depthWrite: false, uniforms: { map: { value: tex(src.canvas) }, uUV: { value: this.uv }, uFlash: rig.uFlash, uAlpha: rig.uAlpha, uTint: this.tint, uFlashCol: rig.uFlashCol } }));
    this.mesh.renderOrder = order; this.mesh.frustumCulled = false; rig.group.add(this.mesh);
  }
  set(x, y, rot = 0, face = 1, frame = 0, sx = 1, sy = 1) {
    const m = this.mesh; m.position.set(Math.round(x * TILE) / TILE, Math.round(y * TILE) / TILE, 0); m.rotation.z = face > 0 ? rot : -rot; m.scale.set(face * sx, sy, 1);
    frame = ((frame % this.n) + this.n) % this.n; this.uv.x = (frame % this.cols) / this.cols; this.uv.y = 1 - (Math.floor(frame / this.cols) + 1) / this.rows;
  }
  // world position of a pixel of the part (px from the left, py from the top), for eye glows and muzzles
  point(px, py) { const m = this.mesh, lx = (px - this.src.px) / TILE * m.scale.x, ly = -(py - this.src.py) / TILE * m.scale.y, c = Math.cos(m.rotation.z), s = Math.sin(m.rotation.z); return [m.position.x + lx * c - ly * s, m.position.y + lx * s + ly * c]; }
}
// A small canvas repainted every frame, for bodies that bend (tails, necks, snakes): the chain is rasterised as one tube,
// lit from the top-left, quantised into the ramp and outlined, so it never breaks into beads or rotated-sprite jaggies.
const LX = -0.5 / 1.0, LY = 0.64, LZ = 0.58;
export class Ribbon {
  constructor(rig, w, h, order) {
    this.w = w; this.h = h; this.d = new Uint8Array(w * h * 4); this.D = new Float32Array(w * h); this.tex = new THREE.DataTexture(this.d, w, h); this.tex.magFilter = this.tex.minFilter = THREE.NearestFilter; this.tex.generateMipmaps = false;
    const geo = new THREE.PlaneGeometry(w / TILE, h / TILE); geo.translate(w / 2 / TILE, h / 2 / TILE, 0);
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, transparent: true, depthTest: false, depthWrite: false, uniforms: { map: { value: this.tex }, uUV: { value: new THREE.Vector4(0, 0, 1, 1) }, uFlash: rig.uFlash, uAlpha: rig.uAlpha, uTint: rig.uTint, uFlashCol: rig.uFlashCol } }));
    this.mesh.renderOrder = order; this.mesh.frustumCulled = false; rig.group.add(this.mesh); this.x0 = 0; this.y0 = 0;
  }
  // start a frame with the canvas centred on world point (cx, cy)
  begin(cx, cy) { this.d.fill(0); this.D.fill(9); this.x0 = Math.round(cx * TILE) - (this.w >> 1); this.y0 = Math.round(cy * TILE) - (this.h >> 1); this.mesh.position.set(this.x0 / TILE, this.y0 / TILE, 0); return this; }
  // a: 255 solid (gets outlined by end), 253 a fine detail that stays un-outlined (thin legs, feelers)
  put(x, y, c, a = 255) { x = Math.floor(x); y = Math.floor(y); if (x < 0 || y < 0 || x >= this.w || y >= this.h) return; const o = (y * this.w + x) * 4; this.d[o] = c[0]; this.d[o + 1] = c[1]; this.d[o + 2] = c[2]; this.d[o + 3] = a; }
  line(x0, y0, x1, y1, c, a = 253) { x0 = Math.floor(x0); y0 = Math.floor(y0); x1 = Math.floor(x1); y1 = Math.floor(y1); const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let e = dx - dy, k = 0;
    for (; ;) { this.put(x0, y0, c, a); if ((x0 === x1 && y0 === y1) || k++ > 600) break; const e2 = 2 * e; if (e2 > -dy) { e -= dy; x0 += sx; } if (e2 < dx) { e += dx; y0 += sy; } } return this; }
  // world tiles -> canvas pixels
  px(x) { return x * TILE - this.x0; } py(y) { return y * TILE - this.y0; }
  // pts: [[x, y, r], ...] in canvas pixels (y up). R: the ramp. o: pat(s, v, i) -> ramp override (s: pixels along the chain,
  // v: -1..1 across it, positive on the right of the direction of travel when flip is 1; with down: face, positive is the
  // underside wherever the body lies flat and the facing side where it rears up), lo/hi light range, s0 start of s
  tube(pts, R, o = {}) {
    const { w, h, d, D } = this, lo = o.lo ?? -0.04, hi = o.hi ?? 0.95, flip = o.flip || 1; let s0 = o.s0 || 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay, ar] = pts[i], [bx, by, br] = pts[i + 1], dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1e-6, len = Math.sqrt(l2), rm = Math.max(ar, br) + 1;
      const X0 = Math.max(0, Math.floor(Math.min(ax, bx) - rm)), X1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx) + rm)), Y0 = Math.max(0, Math.floor(Math.min(ay, by) - rm)), Y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by) + rm));
      for (let y = Y0; y <= Y1; y++) for (let x = X0; x <= X1; x++) {
        const qx = x + 0.5 - ax, qy = y + 0.5 - ay; let t = (qx * dx + qy * dy) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t; const r = ar + (br - ar) * t, ex = qx - dx * t, ey = qy - dy * t, d2 = ex * ex + ey * ey; if (d2 > r * r) continue;
        const nd = Math.sqrt(d2) / r, j = y * w + x; if (nd >= D[j]) continue; D[j] = nd;
        const lum = (ex * LX + ey * LY) / r + Math.sqrt(1 - nd * nd) * LZ; let C = R;
        if (o.pat) { const side = (dx * ey - dy * ex) * (o.down ? (Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 1 : -1) : o.down) : flip); C = o.pat(s0 + t * len, side < 0 ? -nd : nd, i) || R; }
        const n = C.length, c = C[Math.max(0, Math.min(n - 1, Math.floor((lum - lo) / (hi - lo) * n)))], q = j * 4; d[q] = c[0]; d[q + 1] = c[1]; d[q + 2] = c[2]; d[q + 3] = 255;
      }
      s0 += len;
    }
    return this;
  }
  tri(ax, ay, bx, by, cx, cy, c, a = 255) { const x0 = Math.floor(Math.min(ax, bx, cx)), x1 = Math.ceil(Math.max(ax, bx, cx)), y0 = Math.floor(Math.min(ay, by, cy)), y1 = Math.ceil(Math.max(ay, by, cy)), sg = (px, py, qx, qy, rx, ry) => (px - rx) * (qy - ry) - (qx - rx) * (py - ry);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const d1 = sg(x + 0.5, y + 0.5, ax, ay, bx, by), d2 = sg(x + 0.5, y + 0.5, bx, by, cx, cy), d3 = sg(x + 0.5, y + 0.5, cx, cy, ax, ay); if (!((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0))) this.put(x, y, c, a); } return this; }
  // outline everything painted so far and hand the frame to the GPU
  end(ink) {
    const { w, h, d } = this;
    if (ink) for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const q = (y * w + x) * 4; if (d[q + 3]) continue; if ((x > 0 && d[q - 1] === 255) || (x < w - 1 && d[q + 7] === 255) || (y > 0 && d[q - w * 4 + 3] === 255) || (y < h - 1 && d[q + w * 4 + 3] === 255)) { d[q] = ink[0]; d[q + 1] = ink[1]; d[q + 2] = ink[2]; d[q + 3] = 254; } }
    this.tex.needsUpdate = true;
  }
}
// Catmull-Rom through chain nodes [[x, y, r], ...] with `sub` points per span, so a few simulated links draw as a smooth curve
export function smoothChain(pts, sub = 3) {
  const out = [], n = pts.length;
  for (let i = 0; i < n - 1; i++) { const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(n - 1, i + 2)];
    for (let k = 0; k < sub; k++) { const t = k / sub, t2 = t * t, t3 = t2 * t, f = j => 0.5 * (2 * p1[j] + (p2[j] - p0[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * t3); out.push([f(0), f(1), p1[2] + (p2[2] - p1[2]) * t]); } }
  out.push(pts[n - 1]); return out;
}
export class Rig {
  constructor(game, order) { this.game = game; this.order = order; this.group = new THREE.Group(); game.renderer.world.add(this.group); this.uFlash = { value: 0 }; this.uAlpha = { value: 1 }; this.uTint = { value: new THREE.Vector3(1, 1, 1) }; this.uFlashCol = { value: new THREE.Vector3(1, 1, 1) }; this.glows = []; }
  add(src, dz = 0, tint) { return new Part(this, src, this.order + dz * 0.01, tint); }
  ribbon(w, h, dz = 0) { return new Ribbon(this, w, h, this.order + dz * 0.01); }
  eye(color, r = 0.28, k = 0.9) { const l = lightSprite(color, r, k); this.game.renderer.glow.add(l); this.glows.push(l); return l; }
  dispose() { this.game.renderer.world.remove(this.group); this.group.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) { const m = o.material.uniforms && o.material.uniforms.map.value; if (m && m.isDataTexture) m.dispose(); o.material.dispose(); } }); for (const g of this.glows) { this.game.renderer.glow.remove(g); g.material.dispose(); } }
}
