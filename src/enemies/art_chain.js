// Snakes and centipedes. Their bodies bend, so the rig repaints them every frame as a lit, outlined tube (rig.js Ribbon);
// this file supplies the heads (baked sheets of tilts x expressions) and the scale / plate patterns for the tube.
import { Pix, Form, sheetOf, mix, mul, inkOf, rampFrom, openNeck } from './pix.js';

const FANG = [240, 236, 222], TONGUE = [200, 52, 70], MOUTH = [150, 60, 74], MOUTH_D = [96, 30, 46];
// ---------------------------------------------------------------------------------------------------------------------
// SNAKES
// ramps and the dorsal pattern for a snake spec ({ R, seg: { belly: [c0, c1], band: c }, pattern, r })
export function snakeSkin(s, rPx) {
  const R = s.R, b = s.seg.belly, band = s.seg.band, pattern = s.pattern || 'bands', k = Math.max(1, rPx / 5.5);
  const belly = [mix(R[0], b[0], 0.5), mul(b[0], 0.82), b[0], b[1]], bellyDk = belly.map((c, i) => i ? belly[i - 1] : mul(c, 0.8));
  const bandR = pattern === 'rings' ? rampFrom(band) : [mul(band, 0.7), band, mix(band, R[1], 0.45), mix(band, R[2], 0.5)];
  const tri = x => Math.abs(((x % 1) + 1) % 1 - 0.5) * 2;   // 0..1..0
  let back;
  if (pattern === 'zigzag') back = (sd, v) => (Math.abs(v - (-0.52 + 0.5 * tri(sd / (10 * k)))) < 0.3 ? bandR : sd > 6 * k && v > 0.05 && v < 0.4 && ((sd / (5 * k)) % 1) < 0.4 ? bandR : null);
  else if (pattern === 'diamond') back = (sd, v) => { const p = 13 * k, d = tri(sd / p + 0.5), w = 0.95 * (1 - d); if (Math.abs(v + 0.42) < w) return Math.abs(v + 0.42) < w - 0.42 ? null : bandR; return v > 0.1 && v < 0.42 && tri(sd / p) < 0.22 ? bandR : null; };
  else if (pattern === 'rings') back = (sd, v) => ((sd % (15 * k)) < 3 * k ? bandR : null);
  else back = (sd, v) => { const p = 11 * k, m = sd % p; return v < 0.05 ? (m < (2.8 - 1.6 * Math.max(0, v + 0.5)) * k ? bandR : null) : ((m + p / 2) % p) < 2.2 * k && v < 0.4 ? bandR : null; };   // saddles on the back, blotches between them on the flank
  const scute = Math.max(3, Math.round(2.6 * k));
  return { R, belly, bandR, ink: inkOf(R), pat: (sd, v) => (v > 0.46 ? (v > 0.6 && (sd % scute) < 1 ? bellyDk : belly) : sd < 2 * k ? null : back(sd, v)) };
}

// head sheet: frames = pose (0 shut, 1 gaping, 2 shut with the tongue out) * TILTS.length + tilt
export const SNAKE_TILTS = [-0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75];
export function snakeHead(sz, s, eye = [255, 226, 120]) {
  const W = Math.ceil(sz * 5 + 12), H = Math.ceil(sz * 4.6 + 12), px = Math.round(W * 0.34), py = Math.round(H * 0.5), frames = [], eyes = [], skin = snakeSkin(s, sz / 1.25);
  for (let pose = 0; pose < 3; pose++) for (const tilt of SNAKE_TILTS) { const r = paintSnakeHead(sz, s, skin, eye, W, H, px, py, tilt, pose); frames.push(r.P); eyes.push(r.eye); }
  const sh = sheetOf(frames); return { canvas: sh.canvas, cols: sh.cols, fw: W, fh: H, px, py, eyes, n: frames.length };
}
function paintSnakeHead(s, spec, skin, eyeC, W, H, px, py, tilt, pose) {
  const R = spec.R, F = new Form(W, H), big = s > 11, open = pose === 1, gape = open ? 1 : 0;
  const top = F.mat(R), crown = F.mat(skin.bandR), jawM = F.mat(skin.belly), lip = F.mat([mix(R[1], skin.belly[1], 0.5), mix(R[2], skin.belly[2], 0.55), mix(R[3], skin.belly[3], 0.6)]), flesh = F.mat([MOUTH_D, MOUTH, mix(MOUTH, [255, 200, 200], 0.3)]);
  F.push(px, py, -tilt);
  const hx = 0.25 * s, hy = 0.22 * s;   // jaw hinge
  // neck stub hides the join with the body tube
  F.ball(-0.15 * s, 0, 0.82 * s, 0.82 * s, top, { pat: (u, v) => (v > 0.46 ? jawM : 0) });
  if (open) F.poly([[hx, hy - 0.1 * s], [hx + 1.9 * s, hy - 1.05 * s], [hx + 2.0 * s, hy + 0.2 * s], [hx + 1.7 * s, hy + 0.95 * s]], flesh, { z: -1, bevel: 2 });
  // lower jaw
  F.push(hx, hy, gape * 0.5);
  F.tube(0, 0.16 * s, 0.4 * s, 1.75 * s, 0.14 * s, 0.2 * s, jawM, { z: 0 });
  const loTeeth = [[1.55, -0.02], [1.2, -0.04], [0.85, -0.06]].map(p => F.pt(p[0] * s, p[1] * s));
  const tongueA = F.pt(1.2 * s, -0.05 * s), tongueB = F.pt(2.2 * s, -0.5 * s);
  F.pop();
  // skull and snout
  F.push(hx, hy, -gape * 0.55);
  F.ball(0.5 * s, -0.36 * s, 1.02 * s, 0.7 * s, top, { z: 0.3 * s });
  F.tube(0.8 * s, -0.4 * s, 0.62 * s, 1.95 * s, -0.2 * s, 0.34 * s, top, { z: 0.3 * s, k: 1, pat: (t, v) => (v > 0.35 ? lip : 0) });
  // crown marking and a dark stripe behind the eye
  F.ball(0.3 * s, -0.75 * s, 0.75 * s, 0.34 * s, crown, { paint: true, on: top, rot: 0.15 });
  F.tube(0.75 * s, -0.3 * s, 0.14 * s + 0.3, -0.1 * s, -0.02 * s, 0.2 * s + 0.3, crown, { paint: true, on: [top, lip] });
  const at = (x, y) => { const p = F.pt(x * s, y * s); return [Math.floor(p[0]), Math.floor(p[1])]; };
  const eyeAt = at(0.98, -0.5), nostril = at(2.08, -0.32), brow = [at(0.6, -0.82), at(1.42, -0.62)], lipA = at(0.1, -0.02), lipB = at(2.2, -0.04), tipT = at(2.3, 0.02);
  const fangs = [[1.85, 0.0], [1.6, 0.02]].map(p => F.pt(p[0] * s, p[1] * s)), upTeeth = [[1.3, 0.02], [1.0, 0.02], [0.7, 0.0]].map(p => F.pt(p[0] * s, p[1] * s)), fdir = F.rot + Math.PI / 2 + 0.25;
  F.pop(); F.pop();
  const P = F.render(); openNeck(P, px, py, s * 0.74);
  if (open) {
    const fl = Math.max(3, s * 0.62); for (const [fx, fy] of fangs) { P.line(fx, fy, fx + Math.cos(fdir) * fl, fy + Math.sin(fdir) * fl, FANG); if (big) P.line(fx + 1, fy, fx + 1 + Math.cos(fdir) * fl * 0.7, fy + Math.sin(fdir) * fl * 0.7, FANG); }
    for (const [x, y] of upTeeth) P.on(x, y + 1, FANG); for (const [x, y] of loTeeth) P.on(x, y - 1, FANG);
    P.line(tongueA[0], tongueA[1], tongueB[0], tongueB[1], TONGUE);
  } else {
    P.line(lipA[0], lipA[1], lipB[0], lipB[1], mix(R[0], [10, 8, 14], 0.4));
    if (pose === 2) { const ca = Math.cos(-tilt), sa = Math.sin(-tilt), L = s * 1.3, ex = tipT[0] + ca * L, ey = tipT[1] + sa * L; P.line(tipT[0], tipT[1], ex, ey, TONGUE); P.set(ex + ca * 1.5 - sa * 1.5, ey + sa * 1.5 + ca * 1.5, TONGUE); P.set(ex + ca * 1.5 + sa * 1.5, ey + sa * 1.5 - ca * 1.5, TONGUE); }
  }
  // eye under a heavy brow
  const [ex, ey] = eyeAt, lid = mul(R[0], 0.5), hi = mix(eyeC, [255, 255, 255], 0.5);
  if (big) { const r = Math.round(s * 0.17); P.disc(ex + 0.5, ey + 0.5, r + 1, lid); P.disc(ex + 0.5, ey + 0.5, r, eyeC); for (let j = -r; j <= r; j++) P.set(ex, ey + j, [12, 10, 14]); P.set(ex - 1, ey - 1, hi); P.line(brow[0][0], brow[0][1], brow[1][0], brow[1][1], lid, 2); }
  else { P.set(ex, ey, eyeC); P.set(ex + 1, ey, [12, 10, 14]); P.set(ex, ey + 1, mul(eyeC, 0.7)); P.set(ex + 1, ey + 1, [12, 10, 14]); P.set(ex - 1, ey, lid); P.set(ex + 2, ey + 1, lid); P.line(brow[0][0], brow[0][1], brow[1][0], brow[1][1], lid); }
  P.on(nostril[0], nostril[1], mul(R[0], 0.6));
  return { P, eye: [ex + 0.5, ey + 0.5] };
}

// ---------------------------------------------------------------------------------------------------------------------
// CENTIPEDES
// head: a round shield with long feelers and venom claws. Frames: 0, 1 (feelers sway)
export function centiHead(r, R, legCol) {
  const W = Math.ceil(r * 9 + 10), H = Math.ceil(r * 5 + 10), px = Math.round(W * 0.3), py = Math.round(H * 0.56), frames = [];
  for (let f = 0; f < 2; f++) {
    const F = new Form(W, H), shell = F.mat([R[0], R[1], mix(R[2], [230, 110, 50], 0.25), mix(R[3], [255, 170, 90], 0.3)]), claw = F.mat([mul(legCol, 0.5), mul(legCol, 0.8), legCol]);
    F.push(px, py);
    // venom claws: two curved fangs reaching forward under the head
    for (const [dx, z] of [[0.25, -1], [0, 0.5]]) { F.tube((0.2 + dx) * r, 0.7 * r, 0.42 * r, (1.2 + dx) * r, 1.15 * r, 0.3 * r, claw, { z }); F.tube((1.2 + dx) * r, 1.15 * r, 0.3 * r, (1.95 + dx) * r, 0.7 * r, 0.12 * r, claw, { z }); }
    F.ball(0.35 * r, 0, 1.3 * r, 1.02 * r, shell, { z: 1 });
    F.ball(1.1 * r, 0.2 * r, 0.6 * r, 0.6 * r, shell, { z: 1.2, k: 1 });
    const eyeAt = F.pt(1.05 * r, -0.25 * r), a0 = F.pt(1.2 * r, -0.55 * r), a1 = F.pt(1.4 * r, -0.2 * r); F.pop();
    const P = F.render(); openNeck(P, px, py, r * 0.9);
    // feelers: thin jointed whips, drawn without an outline
    const sway = f ? 1 : -1, dk = mul(legCol, 0.62);
    const whip = (p, a, curl, len, c) => { let [x, y] = p; for (let i = 0; i < len; i++) { const nx = x + Math.cos(a) * 1, ny = y + Math.sin(a) * 1; P.set(nx, ny, i % 4 === 3 ? mul(c, 0.7) : c); x = nx; y = ny; a += curl * (i / len); } };
    whip(a0, -0.75 - sway * 0.12, 0.09 + sway * 0.03, r * 4.2, legCol); whip(a1, -0.2 + sway * 0.1, 0.08 - sway * 0.03, r * 3.6, dk);
    P.set(eyeAt[0], eyeAt[1], [16, 10, 12]); P.set(eyeAt[0] + 1, eyeAt[1], [16, 10, 12]); P.set(eyeAt[0], eyeAt[1] - 1, [255, 120, 70]);
    frames.push(P);
  }
  const sh = sheetOf(frames); return { canvas: sh.canvas, cols: sh.cols, fw: W, fh: H, px, py, n: 2 };
}
// ramps for the plated body tube. pat(s, v): a dark seam between plates, a pale leading edge on each plate
export function centiSkin(s, period) {
  const R = s.R, seam = [mul(R[0], 0.6), R[0], R[0], R[1]], lead = [R[1], R[2], R[3], mix(R[3], [255, 255, 255], 0.3)], under = [mul(R[0], 0.7), R[0], R[1], R[1]];
  const stripe = s.seg.stripe ? [mul(s.seg.stripe, 0.6), mul(s.seg.stripe, 0.8), s.seg.stripe, s.seg.stripe] : null;
  return { R, ink: inkOf(R), pat: (sd, v) => { const m = ((sd % period) + period) % period; if (m > period - 1.2) return seam; if (v > 0.55) return under; if (stripe && Math.abs(v + 0.25) < 0.2) return stripe; if (m < 1.6 && v < 0.2) return lead; return null; } };
}
