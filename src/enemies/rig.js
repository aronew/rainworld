// Sprite rigs: a creature is a handful of pixel parts placed, rotated and mirrored every frame.
import { THREE, canvasTexture, lightSprite } from '../render/renderer.js';
import { TILE } from '../config.js';

const VS = `varying vec2 vUv; uniform vec4 uUV; void main(){ vUv = uv * uUV.zw + uUV.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FS = `uniform sampler2D map; uniform float uFlash, uAlpha; uniform vec3 uTint, uFlashCol; varying vec2 vUv; void main(){ vec4 c = texture2D(map, vUv); if (c.a < 0.5) discard; gl_FragColor = vec4(mix(c.rgb * uTint, uFlashCol, uFlash), c.a * uAlpha); }`;
const texOf = new WeakMap();
const tex = canvas => { let t = texOf.get(canvas); if (!t) { t = canvasTexture(canvas); texOf.set(canvas, t); } return t; };

export class Part {
  constructor(rig, src, order, tint) { const fw = src.fw || src.canvas.width, fh = src.fh || src.canvas.height; this.n = Math.round(src.canvas.width / fw); this.src = src;
    const geo = new THREE.PlaneGeometry(fw / TILE, fh / TILE); geo.translate((fw / 2 - src.px) / TILE, -(fh / 2 - src.py) / TILE, 0);
    this.uv = new THREE.Vector4(0, 0, 1 / this.n, 1); this.tint = { value: tint ? new THREE.Vector3(...tint) : rig.uTint.value };
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, transparent: true, depthTest: false, depthWrite: false, uniforms: { map: { value: tex(src.canvas) }, uUV: { value: this.uv }, uFlash: rig.uFlash, uAlpha: rig.uAlpha, uTint: this.tint, uFlashCol: rig.uFlashCol } }));
    this.mesh.renderOrder = order; this.mesh.frustumCulled = false; rig.group.add(this.mesh); }
  set(x, y, rot = 0, face = 1, frame = 0, sx = 1, sy = 1) { const m = this.mesh; m.position.set(Math.round(x * TILE) / TILE, Math.round(y * TILE) / TILE, 0); m.rotation.z = face > 0 ? rot : -rot; m.scale.set(face * sx, sy, 1); this.uv.x = (frame % this.n) / this.n; }
  // world position of a pixel of the part (px from the left, py from the top), for eye glows and muzzles
  point(px, py) { const m = this.mesh, lx = (px - this.src.px) / TILE * m.scale.x, ly = -(py - this.src.py) / TILE * m.scale.y, c = Math.cos(m.rotation.z), s = Math.sin(m.rotation.z); return [m.position.x + lx * c - ly * s, m.position.y + lx * s + ly * c]; }
}
export class Rig {
  constructor(game, order) { this.game = game; this.order = order; this.group = new THREE.Group(); game.renderer.world.add(this.group); this.uFlash = { value: 0 }; this.uAlpha = { value: 1 }; this.uTint = { value: new THREE.Vector3(1, 1, 1) }; this.uFlashCol = { value: new THREE.Vector3(1, 1, 1) }; this.glows = []; }
  add(src, dz = 0, tint) { return new Part(this, src, this.order + dz * 0.01, tint); }
  eye(color, r = 0.28, k = 0.9) { const l = lightSprite(color, r, k); this.game.renderer.glow.add(l); this.glows.push(l); return l; }
  dispose() { this.game.renderer.world.remove(this.group); this.group.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); }); for (const g of this.glows) { this.game.renderer.glow.remove(g); g.material.dispose(); } }
}
