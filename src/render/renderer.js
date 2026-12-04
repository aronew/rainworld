// Three.js pixel renderer. The world is drawn at 1280x720 into render targets:
//   scene (albedo) -> water pass (refraction + mirrored reflection) -> x lightmap + glow -> bloom -> grade to screen.
import * as THREE from 'three';
import { VIEW_W, VIEW_H, VIEW_TW, VIEW_TH, TILE } from '../config.js';

export const LAYER_WATER = 1;
const FSQ_VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
    this.gl.autoClear = false; this.gl.outputColorSpace = THREE.LinearSRGBColorSpace; this.gl.setPixelRatio(1);
    this.world = new THREE.Scene(); this.lights = new THREE.Scene(); this.glow = new THREE.Scene(); this.ui = new THREE.Scene();
    this.cam = new THREE.OrthographicCamera(-VIEW_TW / 2, VIEW_TW / 2, VIEW_TH / 2, -VIEW_TH / 2, -100, 100); this.cam.layers.enable(0);
    this.uiCam = new THREE.OrthographicCamera(0, VIEW_W, VIEW_H, 0, -10, 10);
    const rt = (w, h, filter) => new THREE.WebGLRenderTarget(w, h, { minFilter: filter, magFilter: filter, depthBuffer: false, type: THREE.UnsignedByteType, colorSpace: THREE.LinearSRGBColorSpace });
    this.rtA = rt(VIEW_W, VIEW_H, THREE.NearestFilter); this.rtB = rt(VIEW_W, VIEW_H, THREE.NearestFilter); this.rtC = rt(VIEW_W, VIEW_H, THREE.LinearFilter);
    this.rtLight = rt(VIEW_W / 2, VIEW_H / 2, THREE.LinearFilter); this.rtGlow = rt(VIEW_W, VIEW_H, THREE.LinearFilter);
    this.rtBl1 = rt(VIEW_W / 2, VIEW_H / 2, THREE.LinearFilter); this.rtBl2 = rt(VIEW_W / 4, VIEW_H / 4, THREE.LinearFilter); this.rtBl3 = rt(VIEW_W / 4, VIEW_H / 4, THREE.LinearFilter);
    this.rtBl4 = rt(VIEW_W / 8, VIEW_H / 8, THREE.LinearFilter); this.rtBl5 = rt(VIEW_W / 8, VIEW_H / 8, THREE.LinearFilter);
    this.ambient = new THREE.Color(0x8890a0); this.time = 0; this.shake = 0; this.flash = 0; this.flashColor = new THREE.Color(1, 1, 1);
    this.fsScene = new THREE.Scene(); this.fsCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.fsQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null); this.fsQuad.frustumCulled = false; this.fsScene.add(this.fsQuad);
    const sm = (fs, uniforms) => new THREE.ShaderMaterial({ vertexShader: FSQ_VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false });
    this.mCopy = sm(`uniform sampler2D t; varying vec2 vUv; void main(){ gl_FragColor = texture2D(t, vUv); }`, { t: { value: null } });
    this.mComp = sm(`uniform sampler2D tScene, tLight, tGlow; uniform float uDark; varying vec2 vUv;
      float B2(vec2 a){ a = floor(a); return fract(a.x / 2.0 + a.y * a.y * 0.75); } float B4(vec2 a){ return B2(0.5 * a) * 0.25 + B2(a); }
      void main(){ vec3 s = texture2D(tScene, vUv).rgb; vec3 l = texture2D(tLight, vUv).rgb; vec3 g = texture2D(tGlow, vUv).rgb;
        vec3 L = l * 1.7; L = min(L, vec3(1.0)) + max(L - 1.0, vec3(0.0)) * 0.42; vec2 dc = floor(gl_FragCoord.xy * 0.5); L = floor(L * 18.0 + B4(dc)) / 18.0; vec3 c = s * L + g; gl_FragColor = vec4(c, 1.0); }`, { tScene: { value: null }, tLight: { value: null }, tGlow: { value: null }, uDark: { value: 0 } });
    this.mBright = sm(`uniform sampler2D t, tGlow; varying vec2 vUv; void main(){ vec3 c = texture2D(t, vUv).rgb; float l = max(c.r, max(c.g, c.b)); vec3 b = c * smoothstep(0.62, 1.0, l); gl_FragColor = vec4(b + texture2D(tGlow, vUv).rgb * 0.9, 1.0); }`, { t: { value: null }, tGlow: { value: null } });
    this.mBlur = sm(`uniform sampler2D t; uniform vec2 d; varying vec2 vUv; void main(){ vec3 c = texture2D(t, vUv).rgb * 0.227; c += (texture2D(t, vUv + d * 1.385).rgb + texture2D(t, vUv - d * 1.385).rgb) * 0.316; c += (texture2D(t, vUv + d * 3.231).rgb + texture2D(t, vUv - d * 3.231).rgb) * 0.0703; gl_FragColor = vec4(c, 1.0); }`, { t: { value: null }, d: { value: new THREE.Vector2() } });
    this.mFinal = sm(`uniform sampler2D t, tB1, tB2; uniform vec2 uRes, uOut; uniform float uTime, uSat, uContrast, uFlash, uFade; uniform vec3 uLift, uGain, uFlashColor;
      varying vec2 vUv;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main(){
        // sharp-bilinear: crisp pixels at any window scale
        vec2 px = vUv * uRes; vec2 scale = max(floor(uOut / uRes), vec2(1.0)); vec2 f = fract(px); vec2 r = clamp(f * scale, 0.0, 0.5) + clamp((f - 1.0) * scale + 0.5, 0.0, 0.5);
        vec3 c = texture2D(t, (floor(px) + r) / uRes).rgb;
        vec3 bloom = texture2D(tB1, vUv).rgb * 0.55 + texture2D(tB2, vUv).rgb * 0.75; c += bloom * 0.4;
        c = c * uGain + uLift; float l = dot(c, vec3(0.299, 0.587, 0.114)); c = mix(vec3(l), c, uSat); c = (c - 0.5) * uContrast + 0.5;
        c = c / (1.0 + max(vec3(0.0), c - 0.85) * 0.6);                       // soft shoulder
        vec2 q = vUv - 0.5; float v = smoothstep(0.92, 0.32, length(q * vec2(1.0, 0.82))); c *= mix(0.7, 1.0, v);
        c += (hash(floor(px) + uTime * 60.0) - 0.5) * 0.022;
        c = mix(c, uFlashColor, uFlash); c *= uFade;
        gl_FragColor = vec4(pow(max(c, 0.0), vec3(1.0 / 1.0)), 1.0); }`,
      { t: { value: null }, tB1: { value: null }, tB2: { value: null }, uRes: { value: new THREE.Vector2(VIEW_W, VIEW_H) }, uOut: { value: new THREE.Vector2(VIEW_W, VIEW_H) }, uTime: { value: 0 }, uSat: { value: 1 }, uContrast: { value: 1 }, uLift: { value: new THREE.Vector3() }, uGain: { value: new THREE.Vector3(1, 1, 1) }, uFlash: { value: 0 }, uFlashColor: { value: new THREE.Color(1, 1, 1) }, uFade: { value: 1 } });
    this.fade = 1; this.camX = 0; this.camY = 0;
    this.resize(); window.addEventListener('resize', () => this.resize());
  }
  resize() {
    const ww = window.innerWidth, wh = window.innerHeight; let s = Math.min(ww / VIEW_W, wh / VIEW_H); if (s >= 1) s = Math.floor(s * 2) / 2; const cw = Math.round(VIEW_W * s), ch = Math.round(VIEW_H * s);
    const dpr = Math.min(window.devicePixelRatio || 1, 2); this.canvas.style.width = cw + 'px'; this.canvas.style.height = ch + 'px'; this.outW = Math.round(cw * dpr); this.outH = Math.round(ch * dpr); this.gl.setSize(this.outW, this.outH, false);
  }
  setGrade(g) { const u = this.mFinal.uniforms; u.uSat.value = g.sat; u.uContrast.value = g.contrast; u.uLift.value.set(...g.lift); u.uGain.value.set(...g.gain); }
  setCamera(x, y) { // snap to the pixel grid so sprites never shimmer
    let sx = 0, sy = 0; if (this.shake > 0.001) { sx = (Math.random() - 0.5) * this.shake; sy = (Math.random() - 0.5) * this.shake; }
    this.camX = Math.round((x + sx) * TILE) / TILE; this.camY = Math.round((y + sy) * TILE) / TILE; this.cam.position.set(this.camX, this.camY, 10); this.cam.updateMatrixWorld();
  }
  pass(mat, target) { this.fsQuad.material = mat; this.gl.setRenderTarget(target); this.gl.render(this.fsScene, this.fsCam); }
  render(dt, waterMats) {
    const gl = this.gl; this.time += dt; this.shake *= Math.pow(0.0015, dt); this.flash = Math.max(0, this.flash - dt * 5);
    // 1. world without water
    this.cam.layers.set(0); gl.setRenderTarget(this.rtA); gl.setClearColor(0x05070a, 1); gl.clear(); gl.render(this.world, this.cam);
    // 2. water over a copy, sampling the first target for refraction and reflection
    this.mCopy.uniforms.t.value = this.rtA.texture; this.pass(this.mCopy, this.rtB);
    for (const m of waterMats) { m.uniforms.tScene.value = this.rtA.texture; m.uniforms.uTime.value = this.time; m.uniforms.uCam.value.set(this.camX, this.camY); }
    this.cam.layers.set(LAYER_WATER); gl.setRenderTarget(this.rtB); gl.render(this.world, this.cam); this.cam.layers.set(0);
    // 3. lightmap and glow
    gl.setRenderTarget(this.rtLight); gl.setClearColor(this.ambient, 1); gl.clear(); gl.render(this.lights, this.cam);
    gl.setRenderTarget(this.rtGlow); gl.setClearColor(0x000000, 1); gl.clear(); gl.render(this.glow, this.cam);
    // 4. composite + bloom
    const c = this.mComp.uniforms; c.tScene.value = this.rtB.texture; c.tLight.value = this.rtLight.texture; c.tGlow.value = this.rtGlow.texture; this.pass(this.mComp, this.rtC);
    gl.setRenderTarget(this.rtC); gl.render(this.ui, this.uiCam);
    this.mBright.uniforms.t.value = this.rtC.texture; this.mBright.uniforms.tGlow.value = this.rtGlow.texture; this.pass(this.mBright, this.rtBl1);
    const blur = (src, dst, dx, dy) => { this.mBlur.uniforms.t.value = src.texture; this.mBlur.uniforms.d.value.set(dx, dy); this.pass(this.mBlur, dst); };
    blur(this.rtBl1, this.rtBl2, 2 / VIEW_W, 0); blur(this.rtBl2, this.rtBl3, 0, 4 / VIEW_H); blur(this.rtBl3, this.rtBl4, 8 / VIEW_W, 0); blur(this.rtBl4, this.rtBl5, 0, 8 / VIEW_H);
    // 5. final
    const u = this.mFinal.uniforms; u.t.value = this.rtC.texture; u.tB1.value = this.rtBl3.texture; u.tB2.value = this.rtBl5.texture; u.uOut.value.set(this.outW, this.outH); u.uTime.value = this.time; u.uFlash.value = this.flash; u.uFlashColor.value.copy(this.flashColor); u.uFade.value = this.fade;
    gl.setRenderTarget(null); gl.setViewport(0, 0, this.outW, this.outH); this.fsQuad.material = this.mFinal; gl.render(this.fsScene, this.fsCam);
  }
}

// ---------- small mesh helpers ----------
const texLoader = new THREE.TextureLoader();
const texCache = new Map();
export function loadTexture(url) { if (texCache.has(url)) return texCache.get(url); const p = new Promise((res, rej) => texLoader.load(url, t => { t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.colorSpace = THREE.LinearSRGBColorSpace; res(t); }, undefined, () => rej(new Error('missing texture ' + url)))); texCache.set(url, p); return p; }
export function canvasTexture(canvas) { const t = new THREE.CanvasTexture(canvas); t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.colorSpace = THREE.LinearSRGBColorSpace; return t; }
const unitGeo = new THREE.PlaneGeometry(1, 1);
// A textured quad sized in pixels, with its origin at (ox, oy) px from the bottom-left of the image.
export function quad(tex, wPx, hPx, order, opts = {}) {
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthTest: false, depthWrite: false, blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending, color: opts.color ?? 0xffffff, opacity: opts.opacity ?? 1 });
  const m = new THREE.Mesh(unitGeo, mat); m.scale.set(wPx / TILE, hPx / TILE, 1); m.renderOrder = order; m.frustumCulled = false; return m;
}
let glowTex = null;
export function radialTexture() { if (glowTex) return glowTex; const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.62)'); gr.addColorStop(0.55, 'rgba(255,255,255,0.2)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); glowTex = new THREE.CanvasTexture(c); glowTex.colorSpace = THREE.LinearSRGBColorSpace; return glowTex; }
export function lightSprite(color, radiusTiles, intensity = 1) { const m = new THREE.Mesh(unitGeo, new THREE.MeshBasicMaterial({ map: radialTexture(), transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, color })); m.material.color.multiplyScalar(intensity); m.scale.set(radiusTiles * 2, radiusTiles * 2, 1); m.frustumCulled = false; return m; }
export { THREE };
