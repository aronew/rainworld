// Cats, minks and weasels. The whole body (torso, neck, four two-jointed legs) is painted as one sprite per animation frame
// from a small skeleton, so it shades and outlines as a single hand-drawn animal; the head is a separate sheet of
// tilts x expressions (it tracks the rat) and the tail is a chain painted in layers (see tailParts).
import { Pix, Form, sheetOf, mix, mul, dim, darker, openNeck } from './pix.js';

const TAU = Math.PI * 2, WHISK = [226, 222, 206], FANG = [240, 236, 222], GUM = [122, 36, 44], MOUTH = [70, 18, 28];
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const ease = t => t * t * (3 - 2 * t);

// two-bone IK: joint between a (ax, ay) and target b; bend picks the side. Returns the joint and the (reach-clamped) end.
function ik(ax, ay, bx, by, l1, l2, bend) {
  const dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy) || 1e-6, dc = clamp(d, Math.abs(l1 - l2) + 0.05, l1 + l2 - 0.05);
  const a = (l1 * l1 - l2 * l2 + dc * dc) / (2 * dc), h = Math.sqrt(Math.max(0, l1 * l1 - a * a)), ux = dx / d, uy = dy / d;
  return { jx: ax + ux * a - uy * h * bend, jy: ay + uy * a + ux * h * bend, ex: ax + ux * dc, ey: ay + uy * dc };
}

// ---------------------------------------------------------------------------------------------------------------------
// proportions and palette for one animal. dims come from the spec exactly as the old rig used them (so hitboxes agree).
export function stalkerSpec(s) {
  const k = s.scale, must = s.head === 'mink', L0 = 44 * k * (s.long || 1), br0 = 8.5 * k * (s.slim || 1), legL = 15 * k * (s.shortLeg || 1), hs = 8.5 * k * (s.headK || 1);
  // cats are drawn a little shorter in the back and slimmer than the old capsule (longer legs showing), with the top of the
  // back at the same height, so the silhouette still fills the same hitbox
  const br = must ? br0 : br0 * 0.86, L = must ? L0 : L0 * 0.84, spineY = legL + 1.55 * br0 - br;
  const R = s.R, bellyC = s.belly || [R[2], R[3]];
  const pattern = s.pattern || (s.stripes ? 'tabby' : must ? (bellyC[0][0] > 180 ? 'weasel' : 'mink') : bellyC[0][0] - R[2][0] > 120 ? 'tuxedo' : 'solid');
  // the underside: a gentle step lighter than the coat, never a white band (unless the animal really is bibbed)
  const soft = pattern === 'tuxedo' || pattern === 'weasel' ? 0.9 : 0.6;
  const bellyR = [mix(R[0], bellyC[0], 0.35 * soft + 0.1), mix(R[1], bellyC[0], soft * 0.8), mix(R[2], bellyC[0], soft), mix(R[3], bellyC[1], soft)];
  return { k, must, L, br, legL, hs, spineY, R, bellyR, pattern, stripes: s.stripes || 0, eye: s.eyeRGB || [255, 214, 96], collar: s.collar, fluff: s.fluff || 0,
    nose: s.nose || (pattern === 'tuxedo' || must ? [26, 20, 24] : [150, 84, 86]), earIn: s.earIn || [mix(R[1], [150, 80, 84], 0.6), mix(R[2], [214, 140, 136], 0.75)] };
}

// ---------------------------------------------------------------------------------------------------------------------
// HEADS. Frames: expression (0 calm, 1 snarl) * TILTS.length + tilt index. Positive tilt looks up.
export const TILTS = [-0.5, -0.25, 0, 0.25, 0.5];
export function stalkerHead(S) {
  const s = S.hs, W = Math.ceil(s * 3.6 + 12), H = Math.ceil(s * 3.4 + 12), px = Math.round(W * 0.36), py = Math.round(H * 0.6), frames = [], eyes = [];
  for (let ex = 0; ex < 2; ex++) for (const tilt of TILTS) { const r = (S.must ? minkHead : catHead)(S, W, H, px, py, tilt, ex === 1); frames.push(r.P); eyes.push(r.eye); }
  const sh = sheetOf(frames); return { canvas: sh.canvas, cols: sh.cols, fw: W, fh: H, px, py, eyes, eye: eyes[2] };
}

function catHead(S, W, H, px, py, tilt, snarl) {
  const s = S.hs, R = S.R, F = new Form(W, H), big = s > 13, tux = S.pattern === 'tuxedo';
  const fur = F.mat(R), dark = F.mat(darker(R)), muzR = tux ? S.bellyR : [mix(R[1], S.bellyR[1], 0.5), mix(R[2], S.bellyR[2], 0.6), mix(R[3], S.bellyR[3], 0.7), S.bellyR[3]];
  const muz = F.mat(muzR), earFar = F.mat(dim(R, 0.62)), earIn = F.mat(S.earIn, { lo: 0.2, hi: 0.9 }), earInFar = F.mat(dim(S.earIn, 0.6), { flat: 0 });
  F.push(px, py, -tilt).push(0.4 * s, -0.2 * s);          // origin: centre of the skull
  const earBack = snarl ? -0.75 : 0;                        // ears flatten when it snarls
  // far ear, mostly hidden behind the skull
  F.push(0.32 * s, -0.62 * s, earBack * 0.8); F.poly([[-0.3 * s, 0.1 * s], [0.34 * s, 0.14 * s], [0.2 * s, -0.86 * s]], earFar, { z: -2 }); F.poly([[-0.08 * s, 0.05 * s], [0.24 * s, 0.08 * s], [0.17 * s, -0.5 * s]], earInFar, { z: -1.9 }); F.pop();
  // skull, cheek ruff, the slope down to the nose, muzzle and chin
  F.ball(-0.04 * s, 0, 0.96 * s, 0.9 * s, fur);
  F.ball(-0.16 * s, 0.4 * s, 0.72 * s, 0.5 * s, fur, { k: 1.2 });
  if (S.fluff) { F.ball(-0.3 * s, 0.62 * s, 0.5 * s, 0.4 * s, fur, { k: 1 }); F.poly([[-0.75 * s, 0.5 * s], [-0.2 * s, 0.7 * s], [-0.62 * s, 1.08 * s]], fur, { z: 0.2 * s, bevel: 2 }); F.poly([[-0.4 * s, 0.7 * s], [0.12 * s, 0.72 * s], [-0.2 * s, 1.14 * s]], fur, { z: 0.25 * s, bevel: 2 }); }
  F.tube(0.4 * s, -0.26 * s, 0.36 * s, 1.04 * s, 0.1 * s, 0.2 * s, fur, { z: 0.45 * s, k: 0.8 });
  const jaw = snarl ? 0.3 : 0;
  F.ball(0.66 * s, (0.56 + jaw) * s, 0.36 * s, 0.2 * s, muz, { z: 0.2 * s, rot: snarl ? 0.3 : 0.1 });
  F.ball(0.84 * s, 0.3 * s, 0.44 * s, 0.32 * s, muz, { z: 0.36 * s });
  // near ear: a tall triangle with a pink inner face
  F.push(-0.36 * s, -0.6 * s, earBack); F.poly([[-0.4 * s, 0.22 * s], [0.36 * s, -0.16 * s], [-0.1 * s, -0.98 * s]], fur, { z: 0.45 * s, bevel: 1.5 }); F.poly([[-0.14 * s, 0.02 * s], [0.24 * s, -0.16 * s], [-0.06 * s, -0.66 * s]], earIn, { z: 0.45 * s + 1.6 }); F.pop();
  // markings
  if (S.pattern === 'tabby') {
    F.tube(0.02 * s, -0.86 * s, 0.07 * s + 0.4, 0.34 * s, -0.42 * s, 0.4, dark, { paint: true, on: fur });
    F.tube(-0.3 * s, -0.8 * s, 0.07 * s + 0.4, 0.0 * s, -0.36 * s, 0.4, dark, { paint: true, on: fur });
    F.tube(0.2 * s, 0.1 * s, 0.4, -0.5 * s, 0.24 * s, 0.07 * s + 0.4, dark, { paint: true, on: fur });
    if (big) F.tube(0.1 * s, 0.34 * s, 0.5, -0.5 * s, 0.56 * s, 0.07 * s + 0.4, dark, { paint: true, on: fur });
  }
  const at = (x, y) => { const p = F.pt(x * s, y * s); return [Math.floor(p[0]), Math.floor(p[1])]; };
  const eyeAt = at(0.42, -0.12), noseAt = at(1.24, 0.14), lipA = at(1.16, 0.36), lipB = at(0.66, 0.52 + (snarl ? 0.04 : 0)), whA = at(0.98, 0.36), dirx = Math.cos(-tilt), diry = Math.sin(-tilt);
  const mouthPts = snarl ? [at(0.46, 0.52), at(1.14, 0.42), at(1.04, 0.74), at(0.54, 0.82)] : null, fangU = at(1.04, 0.46), fangL = at(0.9, 0.72), fangU2 = at(0.78, 0.5);
  F.pop().pop();
  const P = F.render(); openNeck(P, px, py, s * 0.6);
  // open mouth
  if (snarl) { const inside = new Pix(W, H); inside.poly(mouthPts, MOUTH); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (inside.get(x, y) && P.get(x, y)) P.set(x, y, y > mouthPts[0][1] + (big ? 2 : 1) ? GUM : MOUTH);
    const fl = big ? Math.round(s * 0.24) : 2; for (let i = 0; i < fl; i++) { P.set(fangU[0], fangU[1] + i, FANG); if (big && i < fl - 1) P.set(fangU[0] - 1, fangU[1] + i, FANG); if (i < fl - 1) P.set(fangL[0], fangL[1] - i, FANG); } if (big) for (let i = 0; i < fl - 2; i++) P.set(fangU2[0], fangU2[1] + i, FANG); }
  else P.line(lipA[0], lipA[1], lipB[0], lipB[1], mix(muzR[0], R[0], 0.5));
  // nose
  P.on(noseAt[0], noseAt[1], S.nose); if (big) { P.on(noseAt[0] - 1, noseAt[1], S.nose); P.on(noseAt[0], noseAt[1] + 1, mul(S.nose, 0.6)); P.on(noseAt[0] - 1, noseAt[1] - 1, mix(S.nose, [255, 255, 255], 0.25)); } else P.on(noseAt[0], noseAt[1] + 1, mul(S.nose, 0.55));
  catEye(P, eyeAt[0], eyeAt[1], s, S.eye, R, snarl);
  // whiskers: drawn last so they cross the outline
  const wl = s * (big ? 0.9 : 0.8); for (const [a, l] of big ? [[-0.42, 1], [-0.12, 1.05], [0.2, 0.95], [0.5, 0.75]] : [[-0.32, 1], [0.3, 0.8]]) { const ca = Math.cos(a - tilt), sa = Math.sin(a - tilt); P.line(whA[0], whA[1], whA[0] + ca * wl * l, whA[1] + sa * wl * l, WHISK); }
  if (big) for (const [dx, dy] of [[0, 0], [-2, 1], [-1, -2]]) P.on(whA[0] + dx, whA[1] + dy, mix(muzR[1], R[0], 0.4));
  return { P, eye: [eyeAt[0] + 0.5, eyeAt[1] + 0.5] };
}
// a slanted cat eye: dark lid above, bright iris, slit pupil. (ex, ey) is the pupil.
function catEye(P, ex, ey, s, iris, R, angry) {
  const lid = mul(R[0], 0.55), hi = mix(iris, [255, 255, 255], 0.55), lo = mul(iris, 0.72), pup = [14, 12, 16];
  if (s < 13) {
    // 3 x 2 iris with a slit pupil under a dark lid that runs down towards the nose
    for (let i = -2; i <= 1; i++) P.set(ex + i, ey - 1, lid);
    P.set(ex - 1, ey, iris); P.set(ex, ey, pup); P.set(ex + 1, ey, angry ? lid : hi); P.set(ex + 2, ey, lid);
    P.set(ex - 1, ey + 1, angry ? lid : lo); P.set(ex, ey + 1, angry ? lo : pup); P.set(ex + 1, ey + 1, angry ? lid : lo); P.set(ex + 2, ey + 1, lid);
    if (angry) { P.set(ex - 2, ey - 2, lid); P.set(ex + 2, ey, lid); } else if (s >= 9.5) P.set(ex - 2, ey, lid);
    return;
  }
  const rx = Math.round(s * 0.2), ry = Math.max(2, Math.round(s * 0.15));
  for (let j = -ry - 1; j <= ry + 1; j++) for (let i = -rx - 1; i <= rx + 1; i++) {
    const u = i / (rx + 0.5), v = (j + i * 0.22) / (ry + 0.5), d = u * u + v * v, x = ex + i, y = ey + j; if (d > 1.5) continue;
    const cut = angry && j < -ry + 1 + Math.max(0, i) * 0.6;   // the brow comes down over the eye
    if (d > 1 || cut) { if (v < 0.3 || cut || d < 1.25) P.set(x, y, lid); continue; }
    P.set(x, y, Math.abs(i) <= (rx > 4 ? 0.6 : 0.1) ? pup : v < -0.2 ? hi : v > 0.45 ? lo : iris);
  }
  P.set(ex - 1, ey - 1, [255, 255, 255]); if (rx > 4) P.set(ex - 2, ey - 1, [255, 255, 255]);
}

function minkHead(S, W, H, px, py, tilt, snarl) {
  const s = S.hs, R = S.R, F = new Form(W, H), big = s > 11;
  const fur = F.mat(R), chinR = S.bellyR, chin = F.mat(chinR), earR = F.mat(darker(R)), earFar = F.mat(dim(R, 0.6)), earIn = F.mat([mul(R[0], 0.8), mix(R[1], [150, 90, 90], 0.4)], { lo: 0.3 });
  F.push(px, py, -tilt).push(0.4 * s, -0.2 * s);
  const eb = snarl ? -0.5 : 0;
  F.ball(0.1 * s, -0.6 * s, 0.26 * s, 0.24 * s, earFar, { z: -2 });
  // a long flat wedge of a skull running into the snout
  F.ball(-0.05 * s, 0, 0.98 * s, 0.7 * s, fur);
  F.ball(-0.3 * s, 0.28 * s, 0.62 * s, 0.46 * s, fur, { k: 1 });
  F.tube(0.3 * s, 0.02 * s, 0.56 * s, 1.18 * s, 0.24 * s, 0.26 * s, fur, { z: 0.1 * s, k: 1 });
  const jaw = snarl ? 0.26 : 0;
  F.tube(0.2 * s, (0.38 + jaw * 0.4) * s, 0.3 * s, 1.02 * s, (0.46 + jaw) * s, 0.15 * s, chin, { z: 0.02 * s });
  if (S.pattern === 'weasel') F.ball(-0.1 * s, 0.52 * s, 0.6 * s, 0.3 * s, chin, { paint: true });
  // small round ear set low on the side of the head
  F.push(-0.42 * s, -0.44 * s, eb); F.ball(0, 0, 0.33 * s, 0.31 * s, earR, { z: 0.5 * s, hz: 1.2 }); F.ball(0.04 * s, 0.04 * s, 0.17 * s, 0.17 * s, earIn, { z: 0.5 * s + 1.2, hz: 0.1 }); F.pop();
  const at = (x, y) => { const p = F.pt(x * s, y * s); return [Math.floor(p[0]), Math.floor(p[1])]; };
  const eyeAt = at(0.5, -0.08), noseAt = at(1.38, 0.2), lipA = at(1.26, 0.38), lipB = at(0.5, 0.36), whA = at(1.0, 0.34);
  const mouthPts = snarl ? [at(0.3, 0.36), at(1.24, 0.38), at(1.1, 0.62), at(0.4, 0.6)] : null, fangU = at(1.1, 0.42), fangL = at(0.96, 0.6), teeth = [at(0.9, 0.42), at(0.74, 0.42), at(0.58, 0.42)];
  F.pop().pop();
  const P = F.render(); openNeck(P, px, py, s * 0.56);
  if (snarl) { const inside = new Pix(W, H); inside.poly(mouthPts, MOUTH); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (inside.get(x, y) && P.get(x, y)) P.set(x, y, MOUTH);
    const fl = big ? 3 : 2; for (let i = 0; i < fl; i++) { P.on(fangU[0], fangU[1] + i, FANG); if (i < fl - 1) P.on(fangL[0], fangL[1] - i, FANG); } for (const t of teeth) P.on(t[0], t[1], FANG); }
  else P.line(lipA[0], lipA[1], lipB[0], lipB[1], mix(chinR[0], R[0], 0.6));
  const nose = S.nose; P.on(noseAt[0], noseAt[1], nose); P.on(noseAt[0] - 1, noseAt[1], nose); P.on(noseAt[0], noseAt[1] + 1, mul(nose, 0.7)); if (big) { P.on(noseAt[0] - 1, noseAt[1] - 1, nose); P.on(noseAt[0], noseAt[1] - 1, mix(nose, [200, 200, 210], 0.3)); }
  // a bead of an eye: black with a hard glint, a paler rim below
  const [ex, ey] = eyeAt, blk = [10, 8, 12], rim = mix(R[3], [255, 255, 255], 0.1);
  if (big) { P.disc(ex + 0.5, ey + 0.5, s * 0.15, blk); P.set(ex - 1, ey - 1, S.eye); P.set(ex, ey - 1, mix(S.eye, [255, 255, 255], 0.6)); P.on(ex - 1, ey + Math.ceil(s * 0.15) + 1, rim); P.on(ex, ey + Math.ceil(s * 0.15) + 1, rim); }
  else { P.set(ex, ey, blk); P.set(ex + 1, ey, blk); P.set(ex, ey + 1, blk); P.set(ex + 1, ey + 1, blk); P.set(ex, ey, S.eye); P.on(ex - 1, ey + 2, rim); P.on(ex, ey + 2, rim); }
  if (snarl) { P.on(ex - 1, ey - 1 - (big ? 1 : 0), mul(R[0], 0.6)); P.on(ex, ey - 1 - (big ? 1 : 0), mul(R[0], 0.6)); P.on(ex + 1, ey - (big ? 1 : 0), mul(R[0], 0.6)); P.on(ex + 2, ey + (big ? 0 : 1), mul(R[0], 0.6)); }
  const wl = s * 0.85; for (const [a, l] of big ? [[-0.5, 0.9], [-0.15, 1], [0.25, 0.9], [0.6, 0.7]] : [[-0.25, 1], [0.35, 0.85]]) { const ca = Math.cos(a - tilt), sa = Math.sin(a - tilt); P.line(whA[0], whA[1], whA[0] + ca * wl * l, whA[1] + sa * wl * l, WHISK); }
  return { P, eye: [ex + (big ? 0 : 0.5), ey + (big ? 0 : 0.5)] };
}

// ---------------------------------------------------------------------------------------------------------------------
// BODIES. A pose is a spine (hip, shoulder, arch), a pitch, four paw targets and a neck; paintBody turns it into pixels.
// Body space: x forward, y up from the ground under the middle of the animal.
function frameGeom(S) {
  const W = Math.ceil(S.L + 2 * (1.75 * S.legL + S.br) + 10), top = Math.ceil(0.3 * S.L + (S.must ? 1.6 : 0.7) * S.br + 5), bot = Math.ceil(0.3 * S.L + 4), hs = S.spineY;
  return { W, H: Math.ceil(hs + S.br) + top + bot, ox: Math.round(W / 2), gy: Math.ceil(hs + S.br) + top, hs };
}
function stand(S) {
  const hs = S.spineY, l = S.legL;
  // mustelids carry the hips high, the shoulders low and the head out in front on a long neck
  if (S.must) return { hip: [-S.L / 2 + 0.3 * S.br, hs - 0.3 * S.br], sh: [S.L / 2 - 1.5 * S.br, hs - 0.35 * S.br], arch: 0.7 * S.br, pitch: 0, neck: [2.3 * S.br, 1.0 * S.br],
    feet: [{ x: -0.1 * l, y: 0, phi: 0.3 }, { x: 0.15 * l, y: 0 }, { x: 0.3 * l, y: 0, phi: 0.3 }, { x: -0.25 * l, y: 0 }] };
  return { hip: [-S.L / 2, hs], sh: [S.L / 2, hs - 0.04 * S.br], arch: -0.03 * S.br, pitch: 0, neck: [1.0 * S.br, 0.62 * S.br],
    feet: [{ x: -0.16 * l, y: 0, phi: 0.3 }, { x: 0.08 * l, y: 0 }, { x: -0.02 * l, y: 0, phi: 0.3 }, { x: -0.06 * l, y: 0 }] };
}
const withP = (p, o) => Object.assign(p, o);

function paintBody(S, G, pose) {
  const { L, br, legL, R, k } = S, { W, H, ox, gy, hs } = G, cP = Math.cos(pose.pitch), sP = Math.sin(pose.pitch), cyB = hs;
  // body space -> pixels (with the airborne pitch applied about the middle of the animal)
  const M = (x, y) => { const dx = x, dy = y - cyB; return [ox + dx * cP - dy * sP, gy - (cyB + dx * sP + dy * cP)]; };
  const rot = -pose.pitch;   // the same turn for ellipses, clockwise on screen
  const far = new Form(W, H), F = new Form(W, H);
  const mats = f => { const dk = f === far ? 0.62 : 1, r = dim(R, dk), b = dim(S.bellyR, dk); return { fur: f.mat(r), belly: f.mat(b), stripe: f.mat(darker(r)), sock: f.mat(S.pattern === 'tuxedo' ? b : r), pad: f.mat([mul(r[0], 0.7), r[0]], { flat: 1 }) }; };
  const mN = mats(F), mF = mats(far), tabby = S.pattern === 'tabby', per = Math.max(4, S.stripes || 6);
  const hip = pose.hip, sh = pose.sh, hlen = hs - 0.2 * br, flen = hs - 0.35 * br;

  const legs = (f, m, hindFoot, foreFoot, off) => {
    const z = f === far ? 0 : 0.62 * br, rMin = 1.05;
    // ---- hind leg: thigh, shank, metatarsus, paw ----
    { const J = [hip[0] + 0.62 * br + off, hip[1] - 0.2 * br], a = 0.5 * hlen, b = 0.5 * hlen, c = 0.36 * hlen, ft = hindFoot, phi = ft.phi ?? 0.3;
      let pawX = J[0] + ft.x, pawY = ft.y + (ft.abs ? 0 : 0), hockX = pawX - Math.sin(phi) * c, hockY = pawY + Math.cos(phi) * c;
      const s = ik(J[0], J[1], hockX, hockY, a, b, 1); pawX += s.ex - hockX; pawY += s.ey - hockY; hockX = s.ex; hockY = s.ey;
      const pJ = M(J[0], J[1]), pK = M(s.jx, s.jy), pH = M(hockX, hockY), pP = M(pawX, pawY + 0.12 * br), pr = Math.max(1.5, 0.19 * br);
      f.ball(...M(J[0] - 0.08 * br, J[1] - 0.12 * br), 0.8 * br, 0.86 * br, m.fur, { z: z - 0.25 * br, rot, k: f === far ? 0 : 1.5, pat: tabby ? (u, v) => (Math.abs(((u * 0.9 + v * v * 0.5 + 2) * 0.8 * br) % per - per / 2) < per * 0.17 && v < 0.55 && v > -0.75 ? m.stripe : 0) : null });
      f.tube(pJ[0], pJ[1], 0.56 * br, pK[0], pK[1], Math.max(rMin + 0.4, 0.33 * br), m.fur, { z, k: f === far ? 0 : 1 });
      f.tube(pK[0], pK[1], Math.max(rMin + 0.3, 0.29 * br), pH[0], pH[1], Math.max(rMin, 0.16 * br), m.fur, { z, pat: tabby ? (t, v) => (t > 0.3 && t < 0.48 || t > 0.66 && t < 0.8 ? m.stripe : 0) : null });
      f.tube(pH[0], pH[1], Math.max(rMin, 0.16 * br), pP[0], pP[1], Math.max(rMin, 0.15 * br), m.fur, { z, pat: (t, v) => (t > 0.6 ? m.sock : 0) });
      const ta = (ft.toe ?? 0) - pose.pitch * (ft.y > 0.5 ? 1 : 0), tx = Math.cos(ta), ty = -Math.sin(ta); f.ball(pP[0] + tx * pr * 0.9, pP[1] + ty * pr * 0.9 + 0.2, pr * 1.55, pr * 0.95, m.sock, { z: z + 0.3, rot: -ta, hz: pr * 0.7 }); }
    // ---- fore leg: upper arm, forearm, paw ----
    { const J = [sh[0] - 0.4 * br + off, sh[1] - 0.35 * br], a = 0.46 * flen, b = 0.62 * flen, ft = foreFoot;
      const s = ik(J[0], J[1], J[0] + ft.x, ft.y + 0.14 * br, a, b, -1), pJ = M(J[0], J[1]), pE = M(s.jx, s.jy), pW = M(s.ex, s.ey), pr = Math.max(1.5, 0.19 * br);
      f.ball(...M(J[0] + 0.05 * br, J[1] + 0.02 * br), 0.6 * br, 0.78 * br, m.fur, { z: z - 0.3 * br, rot, k: f === far ? 0 : 1.5 });
      f.tube(pJ[0], pJ[1], 0.44 * br, pE[0], pE[1], Math.max(rMin + 0.3, 0.3 * br), m.fur, { z, k: f === far ? 0 : 1 });
      f.tube(pE[0], pE[1], Math.max(rMin + 0.25, 0.27 * br), pW[0], pW[1], Math.max(rMin, 0.17 * br), m.fur, { z, pat: (t, v) => (S.pattern === 'tuxedo' && t > 0.86 ? m.sock : tabby && (t > 0.28 && t < 0.44 || t > 0.6 && t < 0.74) ? m.stripe : 0) });
      const ang = Math.atan2(pW[1] - pE[1], pW[0] - pE[0]), reach = ft.reach || 0, ta = reach ? -ang : (ft.toe ?? 0) - pose.pitch * (ft.y > 0.5 ? 1 : 0), tx = Math.cos(ta), ty = -Math.sin(ta);
      f.ball(pW[0] + tx * pr * 0.8, pW[1] + ty * pr * 0.8 + 0.3, pr * 1.5, pr * 0.95, m.sock, { z: z + 0.3, rot: -ta, hz: pr * 0.7 });
      if (ft.claws && f !== far) f.claw = [pW[0] + tx * pr * 2.2, pW[1] + ty * pr * 2.2, ta]; }
  };
  legs(far, mF, pose.feet[2], pose.feet[3], 0.3 * br);

  // ---- torso: a tube along the arched spine. The back line stays level while the belly tucks up towards the haunch ----
  const mk = S.must ? 0.36 : 0.5, mid = [hip[0] + (sh[0] - hip[0]) * mk, (hip[1] + sh[1]) / 2 + 2 * pose.arch], n = 7, pts = [];
  for (let i = 0; i <= n; i++) { const t = i / n, a = (1 - t) * (1 - t), b = 2 * t * (1 - t), c = t * t;
    const r = br * (S.must ? 1.0 - 0.2 * Math.pow(t, 1.4) - 0.05 * Math.sin(t * Math.PI) : 0.84 - 0.16 * Math.sin(Math.min(1, t * 1.7) * Math.PI) * (1 - t * 0.5) + 0.2 * t * t);
    pts.push([a * hip[0] + b * mid[0] + c * sh[0], a * hip[1] + b * mid[1] + c * sh[1] + (br - r) * (S.must ? 0.35 : 0.92), r]); }
  const bellyEdge = S.pattern === 'weasel' ? 0.34 : 0.5, zig = g => 0.07 * Math.sin(g * L * 0.8) + 0.05 * Math.sin(g * L * 0.31 + 1);
  for (let i = 0; i < n; i++) { const a = M(pts[i][0], pts[i][1]), b = M(pts[i + 1][0], pts[i + 1][1]);
    F.tube(a[0], a[1], pts[i][2], b[0], b[1], pts[i + 1][2], mN.fur, { pat: (t, v) => { const g = (i + t) / n;
      if (S.pattern === 'tuxedo') return g > 0.8 && v > 0.35 + (1 - g) * 3 ? mN.belly : 0; if (S.pattern === 'mink') return v > 0.62 + zig(g) ? mN.belly : 0;
      if (v > bellyEdge + zig(g)) return mN.belly;
      if (tabby && v < 0.34) { const sx = g * (L + br) + v * v * 2.2 * k + 1.5, id = Math.floor(sx / per), len = 0.95 + 0.4 * ((id * 7 + 3) % 5) / 4; if (Math.abs(sx % per - per / 2) < per * 0.21 * (1 - (v + 1) / len) + 0.2) return mN.stripe; } return 0; } }); }
  F.ball(...M(hip[0] - 0.04 * br, hip[1] - 0.02 * br), 0.98 * br, 0.98 * br, mN.fur, { rot, k: 1 });
  const chestPat = (u, v) => (S.pattern === 'tuxedo' ? (u > 0.05 && v > 0.1 - u * 0.9 && u * u + (v - 0.2) * (v - 0.2) < 0.75 ? mN.belly : 0) : S.pattern === 'mink' ? 0 : (v > (S.pattern === 'weasel' ? 0.1 : 0.42) - Math.max(0, u) * 0.8 ? mN.belly : 0));
  if (S.must) F.ball(...M(sh[0] - 0.1 * br, sh[1] - 0.06 * br), 0.84 * br, 0.86 * br, mN.fur, { rot, k: 1, pat: chestPat });
  else { F.ball(...M(sh[0] - 0.12 * br, sh[1] - 0.2 * br), 1.02 * br, 1.16 * br, mN.fur, { rot, k: 1, pat: chestPat });
    F.ball(...M(sh[0] - 0.42 * br, sh[1] + 0.52 * br + (pose.feet[1].y > 0.5 ? -0.08 : 0.06) * br), 0.5 * br, 0.56 * br, mN.fur, { rot, k: 1.4 });      // shoulder blade riding above the back line
    F.ball(...M(hip[0] + 0.3 * br, hip[1] + 0.42 * br), 0.62 * br, 0.6 * br, mN.fur, { rot, k: 1.4 }); }                                          // point of the hip
  // ---- neck up to the head anchor ----
  const hA = [sh[0] + pose.neck[0], sh[1] + pose.neck[1]], nb = M(sh[0] + 0.05 * br, sh[1] + 0.1 * br), nh = M(hA[0] + 0.05 * S.hs, hA[1] - 0.05 * S.hs), nr = S.must ? 0.74 * S.hs : Math.max(0.66 * S.hs, 0.62 * br);
  F.tube(nb[0], nb[1], (S.must ? 0.8 : 0.9) * br, nh[0], nh[1], nr, mN.fur, { k: 1.2, pat: (t, v) => (S.pattern === 'tuxedo' ? (v > 0.3 && t > 0.15 ? mN.belly : 0) : S.pattern === 'weasel' ? (v > 0.1 ? mN.belly : 0) : S.pattern === 'mink' ? (v > 0.5 && t > 0.55 ? mN.belly : 0) : v > 0.45 ? mN.belly : tabby && v < 0.3 && Math.abs(t - 0.55) < 0.12 ? mN.stripe : 0) });
  if (S.fluff) { const c = M(sh[0] + 0.5 * br, sh[1] - 0.5 * br); for (let i = 0; i < 4; i++) F.poly([[c[0] - (1.2 - i * 0.5) * 0.5 * br, c[1] + (i * 0.16 - 0.4) * br], [c[0] + (0.2 + i * 0.1) * br, c[1] + (i * 0.2 - 0.3) * br], [c[0] + (i * 0.14 - 0.1) * br, c[1] + (0.45 + i * 0.12) * br]], i % 2 ? mN.fur : mN.belly, { z: 0.8 * br + i, bevel: 2 }); }
  legs(F, mN, pose.feet[0], pose.feet[1], 0);
  if (S.collar) { const c0 = M(hA[0] - 0.42 * S.hs, hA[1] + 0.38 * S.hs), c1 = M(hA[0] + 0.3 * S.hs, hA[1] - 0.62 * S.hs), col = F.mat([mul(S.collar, 0.55), mul(S.collar, 0.8), S.collar]); F.tube(c0[0], c0[1], Math.max(1, 0.09 * S.hs), c1[0], c1[1], Math.max(1, 0.09 * S.hs), col, { paint: true }); F.collarAt = c1; }

  const P = far.render({ outline: true }); P.blit(F.render());
  if (S.collar && F.collarAt) { const [x, y] = F.collarAt, g = [236, 196, 84], r = Math.max(1.5, S.hs * 0.14); P.disc(x + 1, y + r + 1, r + 1, mix(S.R[0], [10, 8, 14], 0.6)); P.disc(x + 1, y + r + 1, r, g); P.set(x, y + r, [255, 240, 180]); }
  if (F.claw) { const [x, y, a] = F.claw; for (const d of [-0.5, 0, 0.5]) P.line(x, y + d * 2.4, x + Math.cos(a + d) * 2.6 * Math.max(1, k * 0.8), y + d * 2.4 - Math.sin(a + d) * 2.6 * Math.max(1, k * 0.8), FANG); }
  const head = M(hA[0], hA[1]), tail = M(hip[0] - 0.78 * br, hip[1] + 0.22 * br);
  return { P, head: [Math.round(head[0]), Math.round(head[1])], tail: [Math.round(tail[0]), Math.round(tail[1])] };
}

// ---- the animations ----
function walkPose(S, p) {
  const P = stand(S), l = S.legL, st = (S.must ? 1.25 : 1.05) * l, duty = 0.62;
  const foot = (ph, base, hind) => { ph = ((ph % 1) + 1) % 1; if (ph < duty) { const u = ph / duty; return { x: base + st * (0.5 - u), y: 0, phi: hind ? 0.12 + 0.55 * u : 0 }; } const u = (ph - duty) / (1 - duty); return { x: base + st * (ease(u) - 0.5), y: Math.sin(u * Math.PI) * l * 0.22, phi: hind ? 0.75 - 0.5 * u : 0, toe: -0.5 * Math.sin(u * Math.PI) }; };
  P.feet = [foot(p, -0.16 * l, 1), foot(p + 0.25, 0.06 * l, 0), foot(p + 0.5, -0.16 * l, 1), foot(p + 0.75, 0.06 * l, 0)];
  P.hip[1] += Math.cos(p * 2 * TAU) * 0.035 * l + 0.02 * l; P.sh[1] += Math.cos((p + 0.25) * 2 * TAU) * 0.035 * l;
  if (S.must) P.arch += Math.sin(p * 2 * TAU) * 0.1 * S.br;
  if (!S.must) P.neck = [1.1 * S.br, 0.5 * S.br]; P.neck[1] += Math.sin((p + 0.3) * 2 * TAU) * 0.04 * l; return P;
}
function runPose(S, p) {
  const P = stand(S), l = S.legL, st = (S.must ? 2.1 : 1.75) * l, duty = 0.36, g = Math.cos((p - 0.95) * TAU);   // g: +1 gathered, -1 stretched
  const foot = (ph, base, hind) => { ph = ((ph % 1) + 1) % 1; if (ph < duty) { const u = ph / duty; return { x: base + st * (0.5 - u), y: 0, phi: hind ? 0.1 + 0.9 * u : 0, toe: hind ? 0 : -0.3 * u }; } const u = (ph - duty) / (1 - duty); return { x: base + st * (ease(u) - 0.5), y: Math.sin(u * Math.PI) * l * (hind ? 0.42 : 0.5), phi: hind ? 1.0 - 0.7 * u : 0, toe: -0.9 * Math.sin(u * Math.PI) + (hind ? 0 : 0.5 * u) }; };
  const sq = (S.must ? 0.16 : 0.07) * S.L * (g + 0.3);
  P.hip[0] += sq; P.sh[0] -= sq * 0.6; P.arch = S.must ? S.br * (0.55 + 0.6 * g) : 0.2 * S.br * (g + 0.25); if (S.must) P.sh[0] += 0.5 * S.br * (1 - g) * 0.5;
  const lift = (0.5 - 0.5 * Math.cos((p - 0.42) * 2 * TAU)) * 0.12 * l; P.hip[1] += lift + (S.must ? 0.1 * l * g : 0.04 * l * g); P.sh[1] += lift - 0.05 * l * g;
  P.feet = [foot(p, 0.0, 1), foot(p + 0.5, 0.1 * l, 0), foot(p + 0.1, 0.0, 1), foot(p + 0.6, 0.1 * l, 0)];
  P.neck = S.must ? [2.3 * S.br, 0.7 * S.br - 0.25 * S.br * g] : [1.25 * S.br, 0.3 * S.br - 0.06 * S.br * g]; return P;
}
function airPose(S, pitch) {
  // rising: stretched out, forelegs reaching; falling: forelegs down to land, hind legs tucked
  const P = stand(S), l = S.legL, up = clamp(pitch / 0.5, -1, 1); P.pitch = pitch; P.arch = (S.must ? 0.25 : 0.05) * S.br - up * 0.12 * S.br; if (S.must) { P.sh[0] += 0.9 * S.br; P.sh[1] += 0.3 * S.br; P.hip[1] += 0.3 * S.br; }
  P.feet = [{ x: -1.1 * l - up * 0.25 * l, y: 0.5 * l - up * 0.1 * l, phi: 1.25 + up * 0.15, toe: -1.1 }, { x: 1.05 * l + up * 0.1 * l, y: 0.55 * l + up * 0.12 * l, reach: 1, claws: 1 },
    { x: -0.85 * l - up * 0.25 * l, y: 0.62 * l, phi: 1.15, toe: -1.0 }, { x: 0.8 * l, y: 0.75 * l + up * 0.1 * l, reach: 1 }];
  if (up < 0) { P.feet[0] = { x: -0.5 * l, y: 0.45 * l, phi: 0.9, toe: -0.6 }; P.feet[2] = { x: -0.3 * l, y: 0.55 * l, phi: 0.8, toe: -0.6 }; }
  P.neck = S.must ? [2.2 * S.br, 0.3 * S.br] : [1.25 * S.br, 0.28 * S.br]; return P;
}
function crouchPose(S, kq, wiggle = 0) {
  // kq 1: coiled to spring (chest down, rump up); 0.5: a half crouch used to land and recover
  const P = stand(S), l = S.legL; P.hip[1] -= 0.26 * l * kq; P.sh[1] -= 0.46 * l * kq; P.hip[0] += 0.1 * l * kq + wiggle; P.arch += (S.must ? -0.3 : 0.1) * S.br * kq;
  P.feet = [{ x: 0.1 * l * kq - 0.16 * l, y: 0, phi: 0.2 }, { x: 0.08 * l + 0.55 * l * kq, y: 0 }, { x: 0.28 * l * kq - 0.02 * l, y: 0, phi: 0.2 }, { x: -0.06 * l + 0.4 * l * kq, y: 0 }];
  P.neck = S.must ? [2.3 * S.br, (1.0 - 0.75 * kq) * S.br] : [1.15 * S.br, (0.6 - 0.5 * kq) * S.br]; return P;
}
function noticePose(S) { const P = stand(S), l = S.legL; P.sh[1] += 0.1 * l; P.hip[1] += 0.03 * l; P.feet[1] = { x: 0.32 * l, y: 0.36 * l, toe: -0.9 }; P.neck = S.must ? [1.3 * S.br, 2.2 * S.br] : [0.7 * S.br, 1.0 * S.br]; if (S.must) { P.sh[1] += 0.5 * l; P.sh[0] -= 0.3 * S.br; P.arch = 0.35 * S.br; } return P; }
function swipePose(S, f) {
  // 0 wind-up (paw drawn back and high), 1 strike (reaching, claws out), 2 follow-through
  const P = stand(S), l = S.legL; P.hip[1] -= 0.2 * l; P.hip[0] += 0.08 * l; P.feet[0] = { x: 0.1 * l, y: 0, phi: 0.15 }; P.feet[2] = { x: 0.26 * l, y: 0, phi: 0.15 };
  if (f === 0) { P.sh[1] += 0.12 * l; P.sh[0] -= 0.12 * l; P.feet[1] = { x: -0.2 * l, y: 1.0 * l, reach: 1, claws: 1 }; P.neck = S.must ? [1.6 * S.br, 1.5 * S.br] : [0.7 * S.br, 0.8 * S.br]; }
  else if (f === 1) { P.sh[1] -= 0.06 * l; P.sh[0] += 0.2 * l; P.feet[1] = { x: 1.15 * l, y: 0.82 * l, reach: 1, claws: 1 }; P.feet[3] = { x: 0.2 * l, y: 0 }; P.neck = S.must ? [2.3 * S.br, 0.5 * S.br] : [1.25 * S.br, 0.35 * S.br]; }
  else { P.sh[1] -= 0.14 * l; P.sh[0] += 0.14 * l; P.feet[1] = { x: 0.95 * l, y: 0.12 * l, reach: 1, claws: 1 }; P.feet[3] = { x: 0.2 * l, y: 0 }; P.neck = S.must ? [2.3 * S.br, 0.3 * S.br] : [1.2 * S.br, 0.25 * S.br]; }
  return P;
}

export const AIR_PITCH = [0.6, 0.3, 0, -0.3, -0.6];
// -> { canvas, cols, fw, fh, px, py, anims: {name: [first, count]}, head: [[x, y] per frame], tail: [...] }
export function stalkerBody(S) {
  const G = frameGeom(S), frames = [], head = [], tail = [], anims = {};
  const add = (name, poses) => { anims[name] = [frames.length, poses.length]; for (const p of poses) { const r = paintBody(S, G, p); frames.push(r.P); head.push(r.head); tail.push(r.tail); } };
  add('stand', [stand(S)]);
  add('walk', Array.from({ length: 8 }, (_, i) => walkPose(S, i / 8)));
  add('run', Array.from({ length: 8 }, (_, i) => runPose(S, i / 8)));
  add('air', AIR_PITCH.map(p => airPose(S, p)));
  add('crouch', [crouchPose(S, 1, -0.6), crouchPose(S, 1, 0.9)]);
  add('half', [crouchPose(S, 0.5)]);
  add('notice', [noticePose(S)]);
  add('swipe', [swipePose(S, 0), swipePose(S, 1), swipePose(S, 2)]);
  const sh = sheetOf(frames);
  const l = S.legL; return { canvas: sh.canvas, cols: sh.cols, fw: G.W, fh: G.H, px: G.ox, py: G.gy, anims, head, tail, n: frames.length, strideWalk: (S.must ? 1.25 : 1.05) * l / 0.62, strideRun: (S.must ? 2.1 : 1.75) * l / 0.36 };
}

// ---------------------------------------------------------------------------------------------------------------------
// TAILS (also used for necks and other chains): each link is drawn three times on separate layers - a dark disc, the coat
// and a lit crescent - so the chain reads as one outlined, shaded tube however it curls.
// C: a dark -> light ramp (shade, coat, light are taken from its upper three tones)
export function chainLink(r, C, ink) {
  const s = Math.ceil(r * 2 + 4), mk = (rr, c, dx = 0, dy = 0) => { const P = new Pix(s, s); P.disc(s / 2 + dx, s / 2 + dy, rr, c); return { canvas: P.canvas(), px: s / 2, py: s / 2 }; }, n = C.length;
  return { ink: mk(r + 1, ink), base: mk(r, C[n - 3]), mid: mk(Math.max(1, r * 0.8), C[n - 2], -r * 0.14, -r * 0.2), lit: mk(Math.max(0.75, r * 0.42), C[n - 1], -r * 0.3, -r * 0.42) };
}
