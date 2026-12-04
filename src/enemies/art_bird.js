// Birds: rook, magpie, kestrel and the great owl. Like the cats, the whole bird (tail, body, feet and both wings) is painted
// per animation frame - the flap is a real cycle of foreshortened wing shapes with layered flight feathers, not a rotating
// plank - and the head is a separate sheet of tilts so it can watch the rat.
import { Pix, Form, sheetOf, mix, mul, dim, darker, lighter, openNeck, rampFrom } from './pix.js';

const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const norm = (x, y) => { const l = Math.hypot(x, y) || 1; return [x / l, y / l]; };

export function birdSpec(s) {
  const k = s.scale, kind = s.kind, R = s.R, L = 30 * k, wl = 30 * k * (s.wingK || 1), hr = 6.2 * k * (s.headK || 1);
  const tailL = 16 * k * ({ magpie: 2.1, raptor: 1.45, owl: 0.95, crow: 1.15 }[kind] || 1), deep = kind === 'owl' ? 0.36 : kind === 'raptor' ? 0.28 : 0.27;
  const bellyR = s.belly ? [mix(R[0], s.belly[0], 0.45), mul(s.belly[0], 0.8), s.belly[0], s.belly[1]] : R;
  const tipR = s.tip ? [mul(s.tip, 0.55), mul(s.tip, 0.8), s.tip, mix(s.tip, [255, 255, 255], 0.25)] : darker(R);
  const tailTipR = s.tailTip ? [mul(s.tailTip, 0.55), mul(s.tailTip, 0.8), s.tailTip, mix(s.tailTip, [255, 255, 255], 0.2)] : darker(R);
  const headR = s.headR || (kind === 'raptor' ? [[52, 58, 70], [88, 98, 114], [134, 146, 162], [180, 190, 202]] : R);
  const half = Math.ceil(Math.max(wl * 1.08 + 0.2 * L, 0.6 * L + tailL) + 6);
  return { k, kind, R, L, wl, hr, tailL, deep, bellyR, tipR, tailTipR, headR, hasBelly: !!s.belly, beak: s.beak || [60, 56, 60], eye: s.eyeRGB || [255, 226, 120], W: half * 2, H: half * 2, ground: Math.round(12 * k) };
}

// one flight / tail feather: a rounded blade from a root along a direction
function feather(F, x, y, dx, dy, len, hw, m, o) {
  const px = -dy, py = dx;
  F.poly([[x - px * hw * 0.6, y - py * hw * 0.6], [x + dx * len * 0.75 - px * hw, y + dy * len * 0.75 - py * hw], [x + dx * len * 0.94 - px * hw * 0.55, y + dy * len * 0.94 - py * hw * 0.55], [x + dx * len, y + dy * len],
    [x + dx * len * 0.94 + px * hw * 0.55, y + dy * len * 0.94 + py * hw * 0.55], [x + dx * len * 0.75 + px * hw, y + dy * len * 0.75 + py * hw], [x + px * hw * 0.6, y + py * hw * 0.6]], m, o);
}

// a spread wing in the current local frame. (sx, sy) shoulder; e: elevation (+1 raised, -1 down); fold 0..1 draws the hand in.
function wing(F, B, sx, sy, e, fold, farSide) {
  const { wl, R, kind } = B, c = wl * (kind === 'owl' ? 0.6 : kind === 'raptor' ? 0.44 : 0.54), ee = e + 0.1, under = farSide ? ee < 0 : ee > 0, a = Math.abs(ee), dk = farSide ? 0.62 : 1;
  const big = c * 0.17 > 2.4, coat = dim(R, dk), under1 = B.hasBelly ? dim(B.bellyR, dk * 0.92) : dim(lighter(R), dk * 0.8);
  // materials: two alternating tones for the flight feathers (so each blade reads), tips, coverts
  const fl = under ? under1 : darker(coat), mk = (r, t) => F.mat(r, big ? {} : { flat: t });
  const mA = mk(fl, 1), mB = mk(fl, 2), mTipA = mk(dim(B.tipR, dk), 1), mTipB = mk(dim(B.tipR, dk), 2), mCov = F.mat(under ? under1 : coat), mCovB = mk(under ? under1 : coat, under ? 1 : 2), mArm = F.mat(under ? under1 : coat);
  const mWhite = F.mat(dim([[150, 150, 156], [196, 196, 200], [232, 232, 232], [250, 250, 250]], dk), big ? {} : { flat: 2 });
  // span runs up (or down) and back; the chord runs back along the body. Edge-on (a ~ 0) the wing collapses to a sliver.
  const spx = -(0.1 + 0.22 * a + 0.3 * fold) * wl, spy = -ee * wl * (0.96 - 0.3 * fold), sl = Math.hypot(spx, spy), su = norm(spx, spy), cd = norm(-1, 0.1 + (ee > 0 ? 0.16 : -0.1) * a + 0.25 * fold * (ee > 0 ? 1 : -1));
  const N = kind === 'owl' ? 11 : 9, hw = Math.max(1.3, c * 0.17), roots = [];
  for (let n = 0; n < N; n++) { const i = under ? n : N - 1 - n, t = i / (N - 1), w = Math.pow(t, 1.5) * 0.94 * (1 - 0.45 * fold), d = norm(cd[0] * (1 - w) + su[0] * w * 1.1, cd[1] * (1 - w) + su[1] * w * 1.1);
    const rx = sx + spx * (0.04 + 0.6 * t) + cd[0] * c * 0.04, ry = sy + spy * (0.04 + 0.6 * t) + cd[1] * c * 0.04, len = c * (0.92 + 0.14 * Math.sin(Math.PI * t)) * (0.55 + 0.45 * Math.min(1, a * 2.2 + 0.25)) + sl * 0.38 * w;
    const prim = t > 0.56, white = kind === 'magpie' && prim, m = white ? mWhite : prim && B.tipR ? (i % 2 ? mTipA : mTipB) : (i % 2 ? mA : mB);
    feather(F, rx, ry, d[0], d[1], len, hw, m, { z: n * 0.7, bevel: big ? 1 : 0 });
    if (white) feather(F, rx + d[0] * len * 0.78, ry + d[1] * len * 0.78, d[0], d[1], len * 0.24, hw * 0.9, i % 2 ? mTipA : mTipB, { z: n * 0.7 + 0.3 });
    else if (kind === 'raptor' && !under && !prim) feather(F, rx + d[0] * len * 0.72, ry + d[1] * len * 0.72, d[0], d[1], len * 0.28, hw * 0.9, i % 2 ? mTipA : mTipB, { z: n * 0.7 + 0.3 });
    else if ((kind === 'owl' || (kind === 'raptor' && under)) && len > 8) for (let b = 1; b < 4; b++) F.tube(rx + d[0] * len * b * 0.24 - d[1] * hw * 0.7, ry + d[1] * len * b * 0.24 + d[0] * hw * 0.7, 0.6, rx + d[0] * len * b * 0.24 + d[1] * hw * 0.7, ry + d[1] * len * b * 0.24 - d[0] * hw * 0.7, 0.6, i % 2 ? mTipA : mTipB, { paint: true, on: [mA, mB] });
    roots.push([rx, ry, d, len, t]); }
  // coverts: a second, shorter row of feathers over the roots, then the arm itself along the leading edge
  for (const [rx, ry, d, len, t] of roots) feather(F, rx - cd[0] * c * 0.05, ry - cd[1] * c * 0.05, d[0], d[1], len * (0.42 - 0.12 * t), hw * 1.05, (Math.round(t * (N - 1)) % 2) ? mCov : mCovB, { z: N * 0.7 + 1 + (1 - t), bevel: big ? 1 : 0 });
  const tipx = sx + spx * 0.66, tipy = sy + spy * 0.66;
  F.tube(sx, sy, Math.max(1.4, c * 0.2 * (0.5 + 0.5 * a)), tipx, tipy, Math.max(1, c * 0.1), mArm, { z: N * 0.7 + 3 });
  F.ball(sx, sy, Math.max(1.6, c * 0.24), Math.max(1.4, c * 0.2), mArm, { z: N * 0.7 + 3 });
  if (kind === 'magpie' && !under) F.tube(sx + spx * 0.1, sy + spy * 0.1, c * 0.2, sx + spx * 0.45, sy + spy * 0.45, c * 0.14, F.mat(dim(B.tipR, dk)), { z: N * 0.7 + 3.2 });
}

// wing closed against the flank: a long teardrop from the shoulder to past the rump, coverts over layered primaries
function foldedWing(F, B) {
  const { L, wl, R, kind } = B, big = L > 50, coat = F.mat(R), mA = F.mat(darker(R), big ? {} : { flat: 1 }), mB = F.mat(darker(R), big ? {} : { flat: 2 }), tA = F.mat(B.tipR, big ? {} : { flat: 1 }), tB = F.mat(B.tipR, big ? {} : { flat: 2 });
  const sx = 0.14 * L, sy = -0.1 * L, d = norm(-1, 0.2), z0 = 0.34 * L;
  for (let i = 0; i < 5; i++) { const t = i / 4; feather(F, sx - 0.2 * L - t * 0.1 * L, sy + 0.1 * L - t * 0.07 * L, d[0], d[1] + (0.5 - t) * 0.16, wl * (0.62 + 0.2 * t), Math.max(1.3, L * 0.055), kind === 'magpie' && i < 2 ? F.mat(rampFrom([232, 232, 232]), big ? {} : { flat: 2 }) : i % 2 ? tA : tB, { z: z0 + i * 0.6, bevel: big ? 1 : 0 }); }
  for (let i = 0; i < 4; i++) { const t = i / 3; feather(F, sx - 0.04 * L - t * 0.08 * L, sy + 0.12 * L - t * 0.1 * L, d[0], d[1] + (0.5 - t) * 0.2, wl * (0.42 + 0.1 * t), Math.max(1.5, L * 0.07), i % 2 ? mA : mB, { z: z0 + 4 + i * 0.6, bevel: big ? 1 : 0 }); }
  F.ball(sx - 0.1 * L, sy + 0.05 * L, 0.24 * L, 0.15 * L, coat, { z: z0 + 5, rot: 0.25 });
  if (kind === 'magpie') F.ball(sx - 0.08 * L, sy - 0.02 * L, 0.2 * L, 0.07 * L, F.mat(rampFrom([232, 232, 232])), { z: z0 + 6, rot: 0.2 });
}

// pose: { pitch, wing: e | null (folded), fold, farE, tail: fan 0..1, tailA, legs: 'tuck' | 'perch' | 'strike' | 'dangle' }
function paintBird(B, pose) {
  const { L, R, W, H, kind, k, deep } = B, cx = W / 2, cy = H / 2, far = new Form(W, H), F = new Form(W, H), Nw = new Form(W, H), big = L > 50;
  const body = F.mat(R), belly = F.mat(B.bellyR), bar = F.mat(darker(B.bellyR)), foot = F.mat(kind === 'raptor' || kind === 'owl' ? [[120, 96, 30], [196, 160, 50], [236, 204, 84]] : [[20, 18, 22], [44, 40, 46], [74, 70, 76]]), claw = F.mat([[14, 12, 16], [40, 36, 40]]);
  const sx = 0.12 * L, sy = -0.13 * L;
  if (pose.wing != null) { far.push(cx, cy, -pose.pitch); wing(far, B, sx + 0.06 * L, sy - 0.02 * L, pose.farE ?? pose.wing, pose.fold || 0, true); far.pop(); }
  F.push(cx, cy, -pose.pitch);
  // tail: a fan of long blades from the rump
  { const n = kind === 'magpie' ? 4 : 5, fan = pose.tail ?? 0.25, ta = pose.tailA || 0, tA = F.mat(darker(R), big ? {} : { flat: 1 }), tB = F.mat(darker(R), big ? {} : { flat: 2 }), tipM = F.mat(B.tailTipR, big ? {} : { flat: 2 }), pale = F.mat(B.bellyR, big ? {} : { flat: 3 });
    for (let i = 0; i < n; i++) { const t = n > 1 ? i / (n - 1) : 0.5, a = ta + (t - 0.5) * (0.22 + fan * 0.75), d = [-Math.cos(a), Math.sin(a)], len = B.tailL * (kind === 'magpie' ? 0.55 + 0.45 * Math.sin(Math.PI * (0.25 + t * 0.5)) : 1 - 0.12 * Math.abs(t - 0.5)), hw = Math.max(1.4, L * (kind === 'owl' ? 0.085 : 0.06)), rx = -0.4 * L, ry = 0.0 * L + (t - 0.5) * 0.1 * L;
      feather(F, rx, ry, d[0], d[1], len, hw, i % 2 ? tA : tB, { z: -6 + (n - i) * 0.6, bevel: big ? 1 : 0 });
      if (kind === 'raptor') { feather(F, rx + d[0] * len * 0.7, ry + d[1] * len * 0.7, d[0], d[1], len * 0.3, hw, tipM, { z: -6 + (n - i) * 0.6 + 0.2 }); feather(F, rx + d[0] * len * 0.9, ry + d[1] * len * 0.9, d[0], d[1], len * 0.1, hw * 0.9, pale, { z: -6 + (n - i) * 0.6 + 0.3 }); }
      else if (kind === 'owl') for (let b = 1; b < 4; b++) feather(F, rx + d[0] * len * (b * 0.26), ry + d[1] * len * (b * 0.26), d[0], d[1], len * 0.09, hw, tipM, { z: -6 + (n - i) * 0.6 + 0.2 });
      else feather(F, rx + d[0] * len * 0.62, ry + d[1] * len * 0.62, d[0], d[1], len * 0.38, hw, tipM, { z: -6 + (n - i) * 0.6 + 0.2 }); } }
  // feet
  const legR = Math.max(0.9, 0.035 * L), toes = (x, y, a, open) => { for (const da of open ? [-0.7, 0, 0.7, Math.PI] : [-0.3, 0.3]) { const l = L * (da === Math.PI ? 0.09 : 0.15); F.tube(x, y, legR, x + Math.cos(a + da) * l, y + Math.sin(a + da) * l, legR * 0.7, foot, { z: -3 }); if (open && L > 26) F.tube(x + Math.cos(a + da) * l, y + Math.sin(a + da) * l, legR * 0.7, x + Math.cos(a + da + 0.5) * l * 1.35, y + Math.sin(a + da + 0.5) * l * 1.35, 0.5, claw, { z: -3 }); } };
  if (pose.legs === 'strike') { for (const o of [0.06, 0]) { F.tube((-0.02 + o) * L, 0.16 * L, legR * 2, (0.2 + o) * L, 0.36 * L, legR * 1.2, B.hasBelly ? belly : body, { z: -2 }); F.tube((0.2 + o) * L, 0.36 * L, legR * 1.1, (0.32 + o) * L, 0.44 * L, legR, foot, { z: -2 }); toes((0.32 + o) * L, 0.44 * L, 0.5, true); } }
  else if (pose.legs === 'dangle') { for (const o of [0.07, 0]) { F.tube((-0.06 + o) * L, 0.16 * L, legR * 1.8, (-0.1 + o) * L, 0.34 * L, legR, B.hasBelly ? belly : body, { z: -2 }); F.tube((-0.1 + o) * L, 0.34 * L, legR, (-0.06 + o) * L, 0.42 * L, legR, foot, { z: -2 }); toes((-0.06 + o) * L, 0.42 * L, 1.0, false); } }
  else if (pose.legs !== 'perch') { F.tube(-0.2 * L, 0.2 * L, legR * 1.2, -0.36 * L, 0.22 * L, legR, foot, { z: -2 }); toes(-0.36 * L, 0.22 * L, Math.PI - 0.2, false); }
  const hip = F.pt(-0.1 * L, 0.15 * L);
  // body: back, deep breast, rump; pale underparts where the bird has them
  const under = (u, v) => (B.hasBelly && v > (kind === 'magpie' ? 0.12 : -0.05) - u * 0.25 ? (kind === 'owl' && Math.abs((v * deep * L * 1.3 + u * 2) % 4) < 1.1 ? bar : belly) : 0);
  F.tube(-0.16 * L, 0, 0.2 * L, -0.46 * L, 0.01 * L, 0.09 * L, body, { pat: (t, v) => (B.hasBelly && kind !== 'magpie' && v > 0.2 ? belly : 0) });
  F.ball(0, 0, 0.46 * L, deep * L, body, { rot: -0.12, pat: under });
  F.ball(0.18 * L, 0.03 * L, 0.3 * L, (deep - 0.01) * L, body, { k: 1, pat: (u, v) => (B.hasBelly && (kind === 'magpie' ? v > 0.2 && u < 0.5 : v > -0.3 + (kind === 'owl' ? 0 : 0.2)) ? (kind === 'owl' && Math.abs((v * deep * L + 1) % 4) < 1.1 ? bar : belly) : 0) });
  F.ball(0.34 * L, -0.1 * L, 0.2 * L, 0.2 * L, kind === 'raptor' ? body : body, { k: 1.5, pat: (u, v) => (B.hasBelly && kind !== 'magpie' && v > 0.25 ? belly : 0) });
  if (kind === 'raptor' && L > 20) for (const [x, y] of [[0.2, 0.1], [0.08, 0.14], [0.26, 0.17], [0.14, 0.2], [0.0, 0.19], [0.3, 0.06]]) F.ball(x * L, y * L, 0.75, 1.2, bar, { paint: true, on: belly, rot: 0.3 });
  if (pose.wing == null) foldedWing(F, B);
  const headAt = F.pt(0.43 * L, -0.2 * L); F.pop();
  if (pose.wing != null) { Nw.push(cx, cy, -pose.pitch); wing(Nw, B, sx, sy, pose.wing, pose.fold || 0, false); Nw.pop(); }
  const P = far.render(); P.blit(F.render());
  if (pose.legs === 'perch') { // legs straight down to the perch
    const gy = cy + B.ground, fc = kind === 'raptor' || kind === 'owl' ? [214, 180, 60] : [52, 48, 54], ink = mix(R[0], [10, 8, 14], 0.62), th = Math.max(1, Math.round(L * 0.045));
    for (const o of [Math.round(0.1 * L), 0]) { const x = Math.round(hip[0]) + o, y0 = Math.round(hip[1]) - 2; for (let y = y0; y < gy; y++) { for (let i = -1; i <= th; i++) if (!P.get(x + i, y)) P.set(x + i, y, i < 0 || i === th ? ink : fc); }
      for (let i = -th - 1; i <= th * 3 + 1; i++) { P.set(x + i, gy - 1, i < -th || i > th * 3 ? ink : fc); P.set(x + i, gy, ink); if (!P.get(x + i, gy - 2)) P.set(x + i, gy - 2, ink); } } }
  P.blit(Nw.render());
  return { P, head: [Math.round(headAt[0]), Math.round(headAt[1])] };
}

export const DIVE_PITCH = [0.3, 0, -0.3, -0.6, -0.9, -1.2];
// -> { canvas, cols, fw, fh, px, py, anims: {name: [first, count]}, head: [[x, y] per frame] }
export function birdBody(B) {
  const frames = [], head = [], anims = {}, add = (name, poses) => { anims[name] = [frames.length, poses.length]; for (const p of poses) { const r = paintBird(B, p); frames.push(r.P); head.push(r.head); } };
  const raptor = B.kind === 'raptor' || B.kind === 'owl';
  // the flap: a fast downstroke, then the wing draws in a little as it comes back up
  const beat = [[1.0, 0], [0.62, 0], [0.05, 0], [-0.55, 0], [-0.85, 0.1], [-0.4, 0.5], [0.2, 0.45], [0.75, 0.2]];
  add('fly', beat.map(([e, fold], i) => ({ pitch: 0.06 + 0.05 * Math.cos(i / 8 * 6.283), wing: e, fold, farE: beat[(i + 7) % 8][0], tail: 0.2, tailA: -0.04 * e, legs: 'tuck' })));
  add('hover', [[1.0, 0], [0.2, 0], [-0.6, 0.1], [0.3, 0.4]].map(([e, fold], i, a) => ({ pitch: 0.5, wing: e, fold, farE: a[(i + 3) % 4][0], tail: 1, tailA: 0.5, legs: raptor ? 'dangle' : 'tuck' })));
  add('dive', DIVE_PITCH.map(p => ({ pitch: p, wing: 0.22, fold: 1, farE: 0.3, tail: 0, legs: raptor ? 'strike' : 'tuck' })));
  add('perch', [{ pitch: 0.5, wing: null, tail: 0.05, tailA: 0.25, legs: 'perch' }]);
  add('stuck', [{ pitch: -0.1, wing: -0.5, fold: 0.5, farE: -0.35, tail: 0.6, tailA: -0.1, legs: 'perch' }]);
  const sh = sheetOf(frames); return { canvas: sh.canvas, cols: sh.cols, fw: B.W, fh: B.H, px: B.W / 2, py: B.H / 2, anims, head, n: frames.length };
}

// ---------------------------------------------------------------------------------------------------------------------
// HEADS: frames = beak (0 shut, 1 open) * HEAD_TILTS.length + tilt. Positive tilt looks up.
export const HEAD_TILTS = [-1.2, -0.9, -0.6, -0.3, 0, 0.3, 0.6];
export function birdHead(B) {
  const s = B.hr, W = Math.ceil(s * 6.4 + 12), H = W, px = Math.round(W / 2), py = Math.round(H / 2), frames = [], eyes = [];
  for (let open = 0; open < 2; open++) for (const tilt of HEAD_TILTS) { const r = (B.kind === 'owl' ? owlHead : beakHead)(B, W, H, px, py, tilt, open); frames.push(r.P); eyes.push(r.eye); }
  const sh = sheetOf(frames); return { canvas: sh.canvas, cols: sh.cols, fw: W, fh: H, px, py, eyes, n: frames.length };
}
function beakHead(B, W, H, px, py, tilt, open) {
  const s = B.hr, kind = B.kind, F = new Form(W, H), R = B.headR, big = s > 10, head = F.mat(R), bk = B.beak, beakR = [mul(bk, 0.5), mul(bk, 0.78), bk, mix(bk, [255, 255, 255], 0.35)], beak = F.mat(beakR), beakLo = F.mat([mul(bk, 0.4), mul(bk, 0.62), mul(bk, 0.82)]);
  const gape = open ? 0.38 : 0, mouth = F.mat([[90, 30, 40], [150, 60, 70]], { flat: 1 }), tipDk = F.mat([[20, 18, 22], [50, 46, 52], [84, 80, 88]]), throat = F.mat(B.hasBelly && kind !== 'magpie' ? B.bellyR : R);
  F.push(px, py, -tilt).push(0.3 * s, -0.25 * s);   // origin: centre of the skull; the pivot is the neck
  const bl = s * (kind === 'raptor' ? 0.95 : kind === 'magpie' ? 1.35 : 1.7), bh = s * (kind === 'raptor' ? 0.5 : kind === 'magpie' ? 0.4 : 0.48), bx = 0.72 * s, by = 0.1 * s;
  F.ball(-0.5 * s, 0.4 * s, 0.75 * s, 0.7 * s, head, { z: -1, pat: (u, v) => (v > 0.3 ? throat : 0) });                 // neck
  if (open) F.poly([[bx - 0.1 * s, by], [bx + bl * 0.5, by - bh * 0.2], [bx + bl * 0.5, by + bh * 0.6]], mouth, { z: -0.5 });
  // lower mandible
  F.push(bx - 0.2 * s, by + 0.12 * s, gape * 0.7); F.poly([[0, -0.02 * s], [bl * 0.92, 0.02 * s], [bl * 0.7, bh * 0.42], [0, bh * 0.5]], kind === 'raptor' ? tipDk : beakLo, { z: 0, bevel: 1 }); F.pop();
  F.ball(0, 0, s, 0.92 * s, head, { pat: (u, v) => (kind === 'raptor' && v > 0.45 && u > -0.3 ? throat : 0) });
  if (kind === 'raptor') F.tube(-0.3 * s, -0.5 * s, 0.4 * s, 0.7 * s, -0.42 * s, 0.3 * s, head, { z: 0.35 * s, k: 1 });   // flat crown and brow
  // upper mandible
  F.push(bx - 0.2 * s, by, -gape * 0.5);
  if (kind === 'raptor') { F.ball(0.3 * s, -0.05 * s, 0.34 * s, 0.3 * s, beak, { z: 0.5 * s });   // yellow cere, then the dark hook
    F.poly([[0.42 * s, -0.36 * s], [bl * 0.82, -0.2 * s], [bl * 1.04, 0.16 * s], [bl * 0.98, 0.5 * s], [bl * 0.78, 0.22 * s], [0.42 * s, 0.14 * s]], tipDk, { z: 0.5 * s + 0.5, bevel: 1 }); }
  else { F.poly([[0, -bh * 0.62], [bl * 0.55, -bh * 0.5], [bl * 0.9, -bh * 0.18], [bl, bh * 0.16], [bl * 0.86, bh * 0.14], [0, bh * 0.16]], beak, { z: 0.5 * s, bevel: 1.2 });
    if (kind === 'crow') F.ball(0.12 * s, -0.12 * s, 0.4 * s, 0.42 * s, F.mat(rampFrom(mix(bk, [200, 196, 190], 0.5))), { z: 0.5 * s + 1.4, hz: 1 }); }   // the rook's bare pale face
  const tipAt = F.pt(bl, bh * 0.1); F.pop();
  const at = (x, y) => { const p = F.pt(x * s, y * s); return [Math.floor(p[0]), Math.floor(p[1])]; }, eyeAt = at(0.3, -0.2), malar = [at(0.42, 0.05), at(0.3, 0.62)], brow = [at(-0.1, -0.5), at(0.7, -0.36)];
  F.pop().pop();
  const P = F.render(); openNeck(P, px, py, s * 0.62);
  const [ex, ey] = eyeAt, ec = B.eye, dkc = [12, 10, 14];
  if (kind === 'raptor') { P.line(malar[0][0], malar[0][1], malar[1][0], malar[1][1], mul(R[0], 0.5), big ? 2 : 1); P.line(brow[0][0], brow[0][1], brow[1][0], brow[1][1], mul(R[0], 0.55)); }
  if (big) { const r = Math.round(s * 0.19); P.disc(ex + 0.5, ey + 0.5, r + 1, dkc); P.disc(ex + 0.5, ey + 0.5, r, ec); P.disc(ex + 0.5, ey + 0.5, r * 0.55, dkc); P.set(ex - 1, ey - 1, [255, 255, 255]); }
  else { P.set(ex - 1, ey - 1, dkc); P.set(ex, ey - 1, dkc); P.set(ex + 1, ey - 1, dkc); P.set(ex - 1, ey, dkc); P.set(ex, ey, ec); P.set(ex + 1, ey, dkc); P.set(ex, ey + 1, dkc); if (kind === 'raptor') P.set(ex - 1, ey + 1, dkc); }
  return { P, eye: [ex + 0.5, ey + 0.5] };
}
// the owl looks out of the screen: a round facial disc, two great eyes, ear tufts
function owlHead(B, W, H, px, py, tilt, open) {
  const s = B.hr, R = B.R, F = new Form(W, H), head = F.mat(R), disc = F.mat([mix(R[1], B.bellyR[1], 0.5), mix(R[2], B.bellyR[2], 0.7), B.bellyR[2], B.bellyR[3]]), rim = F.mat(darker(R)), tuft = F.mat(darker(R)), white = F.mat(rampFrom([226, 222, 210])), bk = B.beak, beak = F.mat([mul(bk, 0.6), bk, mix(bk, [255, 255, 255], 0.4)]);
  F.push(px, py, -tilt * 0.6).push(0.3 * s, -0.25 * s);
  F.ball(-0.4 * s, 0.5 * s, 0.9 * s, 0.75 * s, head, { z: -1 });
  for (const [x, rot, far] of [[-0.62, -0.5, 0], [0.5, 0.25, 1]]) { F.push(x * s, -0.62 * s, rot); F.poly([[-0.3 * s, 0.2 * s], [0.3 * s, 0.2 * s], [0.1 * s, -0.75 * s], [-0.12 * s, -0.62 * s]], tuft, { z: far ? -0.5 : 0.5 * s, bevel: 1.5 }); F.pop(); }
  F.ball(0, 0, 1.05 * s, 0.98 * s, head);
  // facial disc: two pale dishes rimmed in dark, meeting over the beak
  for (const [x, w] of [[-0.14, 0.52], [0.52, 0.42]]) { F.ball(x * s, 0.04 * s, (w + 0.08) * s, 0.66 * s, rim, { z: 0.5 * s, hz: 2 }); F.ball(x * s, 0.06 * s, w * s, 0.58 * s, disc, { z: 0.5 * s + 1, hz: 2 }); }
  F.poly([[0.02 * s, -0.5 * s], [0.26 * s, -0.12 * s], [0.5 * s, -0.5 * s], [0.4 * s, -0.56 * s], [0.26 * s, -0.3 * s], [0.12 * s, -0.56 * s]], white, { z: 0.5 * s + 3 });       // pale brows
  F.ball(0.26 * s, 0.62 * s, 0.4 * s, 0.2 * s, white, { z: 0.5 * s + 1.5, hz: 1 });                                                                           // white bib
  F.poly([[0.16 * s, 0.1 * s], [0.38 * s, 0.1 * s], [0.3 * s, (open ? 0.42 : 0.5) * s], [0.22 * s, 0.36 * s]], beak, { z: 0.5 * s + 4, bevel: 1 });
  if (open) F.poly([[0.2 * s, 0.4 * s], [0.34 * s, 0.4 * s], [0.28 * s, 0.62 * s]], beak, { z: 0.5 * s + 3.5 });
  const at = (x, y) => { const p = F.pt(x * s, y * s); return [Math.floor(p[0]), Math.floor(p[1])]; }, e1 = at(-0.12, -0.04), e2 = at(0.54, -0.04);
  F.pop().pop();
  const P = F.render(); openNeck(P, px, py, s * 0.6);
  const ec = B.eye, dkc = [12, 10, 14];
  for (const [[ex, ey], r] of [[e1, s * 0.25], [e2, s * 0.2]]) { P.disc(ex + 0.5, ey + 0.5, r + 1, dkc); P.disc(ex + 0.5, ey + 0.5, r, ec); P.disc(ex + 0.5, ey + 0.2, r * 0.82, mix(ec, [255, 240, 160], 0.35)); P.disc(ex + 0.5, ey + 0.5, r * 0.5, dkc); P.set(ex - 1, ey - 1, [255, 255, 255]); if (r > 3) P.set(ex - 2, ey - 1, [255, 255, 255]);
    for (let i = -Math.ceil(r) - 1; i <= Math.ceil(r) + 1; i++) P.on(ex + i, ey - Math.ceil(r) - 1 + Math.max(0, i) * 0.3, dkc); }   // a heavy scowling lid
  return { P, eye: [e1[0] + 0.5, e1[1] + 0.5], eye2: [e2[0] + 0.5, e2[1] + 0.5] };
}
