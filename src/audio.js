// Rat City — audio. Everything is synthesized with the WebAudio API: no asset files, no dependencies.
//
//   one-shot voices ─┐
//   music voices ────┼─► sfx | music | ambience bus ─► master gain ─► compressor ─► destination
//   ambience beds ───┘            └─ per-bus send ─► shared convolution reverb ─┘
//
// Nothing here may throw into the game: every public method is guarded, and is a cheap no-op until unlock()
// has produced a running AudioContext.

const R = (a, b) => a + Math.random() * (b - a);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const num = (x, d) => (x != null && Number.isFinite(+x) ? +x : d);
const own = (o, k) => typeof k === 'string' && Object.hasOwn(o, k);
const mulberry = seed => () => {
  let t = (seed += 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// ---------- procedural buffers ----------
// Three seconds each of white, pink-ish (Kellet) and brown-ish (leaky integrator) noise.
// The tail is crossfaded into the head so the loops are seamless.
function makeNoise(c) {
  const sr = c.sampleRate, n = Math.floor(sr * 3), m = Math.floor(sr * 0.06), out = {};
  const [W, P, B] = ['w', 'p', 'b'].map(k => (out[k] = c.createBuffer(1, n, sr)).getChannelData(0));
  const put = (a, i, v) => { if (i < n) a[i] = v; else { const j = i - n, u = j / m; a[j] = a[j] * u + v * (1 - u); } };
  let b0 = 0, b1 = 0, b2 = 0, br = 0;
  for (let i = 0; i < n + m; i++) {
    const x = Math.random() * 2 - 1;
    b0 = 0.99765 * b0 + x * 0.099046; b1 = 0.963 * b1 + x * 0.2965164; b2 = 0.57 * b2 + x * 1.0526913;
    br = (br + 0.02 * x) / 1.02;
    put(W, i, x); put(P, i, (b0 + b1 + b2 + x * 0.1848) * 0.22); put(B, i, br * 3.5);
  }
  return out;
}
// Reverb impulse: 1.8 s of decaying noise that darkens as it fades (wet stone), a short pre-delay, a few early slaps.
function makeIR(c, secs = 1.8) {
  const sr = c.sampleRate, n = Math.floor(sr * secs), pre = Math.floor(sr * 0.012), buf = c.createBuffer(2, n, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch); let lp = 0;
    for (let i = pre; i < n; i++) {
      const x = (i - pre) / (n - pre), a = 0.6 * (1 - x) ** 3 + 0.05;          // one-pole low-pass that closes over time
      lp += a * (Math.random() * 2 - 1 - lp);
      d[i] = lp * Math.sqrt((2 - a) / a) * Math.exp(-6.2 * x) * (1 - x);
    }
    for (let k = 0; k < 7; k++) d[pre + Math.floor(Math.random() ** 2 * 0.09 * sr)] += R(-0.7, 0.7);
  }
  return buf;
}
function makeCurve() {                                                        // tanh soft-clip for crunchy impacts
  const a = new Float32Array(1024);
  for (let i = 0; i < 1024; i++) a[i] = Math.tanh((i / 511.5 - 1) * 2);
  return a;
}

// ---------- one-shot voice ----------
// A voice is a throwaway sub-graph: layers → [soft clip] → gain → [pan] → bus (+ reverb send). Every source gets a
// scheduled stop, and when the last one ends the whole graph is disconnected.
//   N(kind 'w'|'p'|'b', at, dur, vol, f0, f1, opts)   filtered noise burst, filter sweeps f0 → f1
//   T(wave, at, dur, vol, f0, f1, opts)               pitched tone, pitch sweeps f0 → f1            (f1 = 0: no sweep)
//   opts   a: attack s · h: hold 0..1 of the body · st: sweep time s · f2: third sweep point · am: [hz, depth, wave]
//          N only  q, type (filter, default band-pass)
//          T only  fm: [ratio, index, decay s] · vib: [hz, depth] · flt: [type, f0, f1, q, f2]
//   v.rv reverb send · v.drive soft-clip amount · v.vol trim.   `rate` scales every frequency up and every time down.
class Voice {
  constructor(au, t, k) {
    this.au = au; this.c = au.ctx; this.t = t; this.k = k;
    this.rv = 0.12; this.drive = 0; this.vol = 1; this.live = 0; this.end = t;
    this.in = this.c.createGain(); this.nodes = [this.in];
  }
  _run(src, t, dur, off) {
    if (off == null) src.start(t); else src.start(t, off);
    src.stop(t + dur + 0.02); this.live++; this.end = Math.max(this.end, t + dur); this.nodes.push(src);
    src.onended = () => { if (--this.live <= 0) this.free(); };
  }
  free() {
    for (const n of this.nodes) { try { n.disconnect(); } catch { /* already gone */ } }
    this.nodes.length = 0; this.onfree?.(); this.onfree = null;
  }
  _sweep(p, t, dur, f0, f1, o) {
    const k = this.k; p.setValueAtTime(f0 * k, t);
    if (f1 && f1 !== f0) p.exponentialRampToValueAtTime(f1 * k, t + Math.min(dur, o.st != null ? o.st / k : o.f2 ? dur * 0.5 : dur));
    if (o.f2) p.exponentialRampToValueAtTime(o.f2 * k, t + dur);
  }
  _mod(param, t, dur, hz, d0, d1 = d0, dec = dur, wave = 'sine') {            // LFO / FM operator into an AudioParam
    const m = this.c.createOscillator(), g = this.c.createGain(); m.type = wave; m.frequency.value = hz;
    g.gain.setValueAtTime(d0, t);
    if (d1 !== d0) g.gain.exponentialRampToValueAtTime(Math.max(d1, 1e-4), t + Math.min(dec, dur));
    m.connect(g).connect(param); this.nodes.push(g); this._run(m, t, dur);
  }
  _out(head, t, dur, vol, o) {                                                // attack / hold / exponential decay (+ AM roughness)
    const c = this.c, g = c.createGain(), a = Math.min((o.a ?? 0.003) / this.k, dur * 0.9), h = (o.h ?? 0) * (dur - a);
    vol = Math.max(vol, 1e-4);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + a);
    if (h > 0) g.gain.setValueAtTime(vol, t + a + h);
    g.gain.exponentialRampToValueAtTime(vol * 0.001, t + dur);
    head.connect(g); this.nodes.push(g);
    if (!o.am) return void g.connect(this.in);
    const ag = c.createGain(); ag.gain.value = 1 - o.am[1] / 2;
    this._mod(ag.gain, t, dur, o.am[0], o.am[1] / 2, undefined, undefined, o.am[2]);
    g.connect(ag).connect(this.in); this.nodes.push(ag);
  }
  N = (kind, at, dur, vol, f0, f1, o = {}) => {
    const c = this.c, t = this.t + at / this.k, buf = this.au._noise[kind], s = c.createBufferSource(), f = c.createBiquadFilter();
    dur /= this.k; s.buffer = buf; s.loop = true; f.type = o.type ?? 'bandpass'; f.Q.value = o.q ?? 0.8;
    this._sweep(f.frequency, t, dur, f0, f1, o);
    s.connect(f); this.nodes.push(f); this._out(f, t, dur, vol, o); this._run(s, t, dur, R(0, buf.duration - 0.1));
  };
  T = (wave, at, dur, vol, f0, f1, o = {}) => {
    const c = this.c, k = this.k, t = this.t + at / k, s = c.createOscillator(); let head = s;
    dur /= k; s.type = wave; this._sweep(s.frequency, t, dur, f0, f1, o);
    if (o.fm) this._mod(s.frequency, t, dur, f0 * k * o.fm[0], f0 * k * o.fm[1], f0 * k * o.fm[1] * 0.01, (o.fm[2] ?? dur) / k);
    if (o.vib) this._mod(s.frequency, t, dur, o.vib[0], f0 * k * o.vib[1]);
    if (o.flt) {
      const [type, a, b, q = 1, f2] = o.flt, f = c.createBiquadFilter(); f.type = type; f.Q.value = q;
      this._sweep(f.frequency, t, dur, a, b, { st: o.st, f2 }); s.connect(f); this.nodes.push(f); head = f;
    }
    this._out(head, t, dur, vol, o); this._run(s, t, dur);
  };
  finish(bus, vol, pan) {
    if (!this.live) return this.free();
    const c = this.c; let n = this.in;
    if (this.drive > 0) {
      const ws = c.createWaveShaper(), post = c.createGain(); ws.curve = this.au._curve; ws.oversample = '2x';
      n.gain.value = this.drive; post.gain.value = 0.85; n.connect(ws).connect(post); this.nodes.push(ws, post); n = post;
    }
    const out = c.createGain(); out.gain.value = vol * this.vol; n.connect(out); this.nodes.push(out); n = out;
    if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = pan; n.connect(p); this.nodes.push(p); n = p; }
    n.connect(bus.in);
    if (this.rv > 0) { const s = c.createGain(); s.gain.value = this.rv; n.connect(s).connect(bus.send); this.nodes.push(s); }
  }
}

// ---------- sound effects ----------
// Each sound sets its reverb send / drive / trim, then stacks layers. Values vary a little on every call.
const MINOR = new Set(['step', 'wade', 'text', 'drip', 'ui', 'flap', 'creak']);   // first to be dropped when polyphony runs high
const GAP = { text: 0.03, step: 0.04, wade: 0.04 };                               // min seconds between identical sounds (default 0.025)
const SFX = {
  // Movement — small, dry, close to the body
  step(N, T, v) {
    v.rv = 0.07; v.vol = 0.5;
    N('w', 0, 0.035, 0.6, R(1700, 2600), 800, { q: 1.4, a: 0.001 }); T('sine', 0, 0.05, 0.2, R(150, 200), 85, { a: 0.001 });
    N('p', 0.004, 0.03, 0.4, 900, 450, { a: 0.002 });
  },
  wade(N, T, v) {
    v.rv = 0.16; v.vol = 1.5;
    N('p', 0, 0.2, 0.9, R(450, 700), R(1500, 2200), { q: 1.1, a: 0.02 }); N('w', 0.03, 0.12, 0.12, 4500, 2500, { q: 0.7, a: 0.01 });
    const f = R(380, 520); T('sine', R(0.03, 0.07), 0.06, 0.16, f, f * 2);
  },
  jump(N, T, v) {
    v.rv = 0.08; v.vol = 1.25;
    N('p', 0, 0.16, 0.9, R(260, 330), R(850, 1050), { q: 1, a: 0.02 }); N('w', 0.01, 0.08, 0.07, 2500, 4000, { q: 1, a: 0.02 });
    T('sine', 0, 0.1, 0.2, 105, 190, { a: 0.012 });
  },
  djump(N, T, v) {
    v.rv = 0.3;
    N('w', 0, 0.22, 0.3, 800, 3400, { q: 0.8, a: 0.03 }); N('p', 0, 0.14, 0.6, 300, 900, { a: 0.02 }); const f = R(1850, 2150);
    T('sine', 0.015, 0.7, 0.07, f, 0, { fm: [2.76, 0.8, 0.15] }); T('sine', 0.015, 0.5, 0.035, f * 1.503, 0);
  },
  land(N, T, v) {
    v.rv = 0.1; v.vol = 0.8;
    T('sine', 0, 0.14, 0.8, R(120, 140), 50, { st: 0.07, a: 0.002 }); N('b', 0, 0.09, 0.8, 500, 150, { type: 'lowpass', a: 0.002 });
    N('p', 0.005, 0.07, 0.4, 1400, 600, { a: 0.002 });
  },
  dash(N, T, v) {
    v.rv = 0.15;
    N('w', 0, 0.26, 0.5, 500, R(3500, 4500), { q: 1.6, a: 0.05, st: 0.1, f2: 900 }); N('p', 0, 0.22, 0.8, 250, 1200, { q: 0.7, a: 0.04, f2: 300 });
    T('sine', 0, 0.14, 0.18, 95, 55, { a: 0.01 });
  },
  grab(N, T, v) {
    v.rv = 0.22;
    const f = R(2200, 2700); T('sine', 0, 0.09, 0.22, f, 0, { fm: [1.47, 2, 0.03], a: 0.001 }); T('sine', 0, 0.16, 0.08, f * 1.62, 0, { a: 0.001 });
    N('w', 0, 0.012, 0.3, 5000, 2500, { a: 0.001 }); T('sine', 0, 0.06, 0.35, 210, 110, { a: 0.002 });
  },
  splash(N, T, v) {
    v.rv = 0.3;
    N('w', 0, 0.09, 0.8, 3500, 500, { type: 'lowpass', a: 0.002 }); N('p', 0.01, 0.6, 1.3, 1000, 280, { q: 0.6, a: 0.03 });
    N('w', 0.04, 0.8, 0.2, 4500, 7000, { type: 'highpass', a: 0.09 }); T('sine', 0, 0.2, 0.7, 170, 55, { st: 0.1 });
    for (let i = 0; i < 4; i++) { const f = R(300, 700); T('sine', R(0.12, 0.55), 0.07, 0.12, f, f * 1.9); }
  },
  splashOut(N, T, v) {
    v.rv = 0.25; v.vol = 1.5;
    N('p', 0, 0.3, 1, 500, R(1700, 2300), { q: 0.8, a: 0.03 }); N('w', 0.03, 0.4, 0.13, 5000, 6500, { type: 'highpass', a: 0.05 });
    for (let i = 0; i < 3; i++) { const f = R(700, 1400); T('sine', R(0.1, 0.4), 0.06, 0.1, f, f * 1.6); }
  },
  grapple(N, T, v) {
    v.rv = 0.2; v.vol = 0.85;
    N('w', 0, 0.15, 0.5, 700, 5500, { q: 3, a: 0.08 }); N('p', 0, 0.15, 0.7, 300, 1500, { q: 1.5, a: 0.09 });
    N('w', 0.13, 0.03, 0.8, 4000, 2000, { type: 'highpass', a: 0.001 });
    T('sine', 0.13, 0.1, 0.25, R(2800, 3300), 0, { fm: [1.41, 2.5, 0.03], a: 0.001 }); T('triangle', 0.13, 0.06, 0.4, 400, 160, { a: 0.001 });
  },
  respawn(N, T, v) {
    v.rv = 0.45; v.vol = 1.6;
    N('p', 0, 1, 0.5, 400, 3200, { q: 1.5, a: 0.6 }); T('sine', 0, 1.1, 0.16, 196, 392, { a: 0.5, st: 0.7 });
    T('triangle', 0, 1.1, 0.08, 294, 588, { a: 0.55, st: 0.7 }); T('sine', 0.62, 1.2, 0.14, 784, 0, { fm: [3.5, 1, 0.2] });
    T('sine', 0.62, 0.9, 0.06, 1175.6, 0);
  },

  // Combat — bright transient on top, meat underneath, a little soft-clip crunch
  swing(N, T, v) {
    v.rv = 0.08; v.vol = 1.25;
    N('w', 0, 0.13, 0.7, R(1800, 2400), R(6000, 7500), { q: 2.5, a: 0.035, st: 0.06, f2: 3000 });
    N('w', 0.02, 0.08, 0.15, 8000, 5000, { type: 'highpass', a: 0.02 });
  },
  swingBig(N, T, v) {
    v.rv = 0.12;
    N('w', 0, 0.24, 0.8, 600, R(3200, 4000), { q: 1.8, a: 0.07, st: 0.11, f2: 1000 }); N('p', 0, 0.26, 1.1, 180, 700, { q: 0.8, a: 0.08, f2: 200 });
    N('w', 0.05, 0.1, 0.12, 7000, 4000, { type: 'highpass', a: 0.03 });
  },
  hit(N, T, v) {
    v.rv = 0.16; v.drive = 2.5;
    N('w', 0, 0.018, 1.2, 5500, 3500, { type: 'highpass', a: 0.0005 });       // bright crack
    T('triangle', 0, 0.045, 0.6, R(850, 1000), 280, { a: 0.0005 });           // knuckle knock
    T('sine', 0, 0.13, 0.7, R(200, 235), 58, { st: 0.06, a: 0.001 });         // meat: fast pitch drop
    N('p', 0.003, 0.1, 2.1, R(2000, 2500), 550, { q: 0.7, a: 0.001 });        // crunch, pushed into the soft clip
    N('w', 0.022, 0.05, 0.7, 3400, 1200, { q: 1, a: 0.001 });                 // second grain, a flam 20 ms later
    N('b', 0, 0.22, 0.35, 800, 140, { type: 'lowpass', a: 0.004 });           // dull tail
  },
  hitBig(N, T, v) {
    v.rv = 0.24; v.drive = 3.5;
    N('w', 0, 0.022, 1.2, 5000, 3000, { type: 'highpass', a: 0.0005 }); T('triangle', 0, 0.05, 0.7, 800, 200, { a: 0.0005 });
    T('sine', 0, 0.18, 0.9, 200, 48, { st: 0.07, a: 0.001 }); T('sine', 0, 0.45, 0.8, 85, 30, { st: 0.25, a: 0.002 });   // body + sub thump
    N('p', 0.003, 0.16, 2.6, 2200, 400, { q: 0.6, a: 0.001 }); N('w', 0.03, 0.08, 0.9, 3000, 900, { q: 0.9, a: 0.001 });
    N('b', 0, 0.4, 0.5, 700, 90, { type: 'lowpass', a: 0.004 });
  },
  kill(N, T, v) {
    v.rv = 0.25; v.drive = 2;
    N('p', 0, 0.14, 1.4, 2600, 380, { q: 0.7, a: 0.001 }); N('w', 0, 0.01, 0.7, 6000, 4000, { type: 'highpass', a: 0.0005 });
    T('sine', 0, 0.14, 0.8, 130, 48, { a: 0.001 }); T('sine', 0.04, 0.08, 0.5, R(240, 300), R(1000, 1300), { st: 0.05 });
    for (let i = 0; i < 3; i++) { const f = R(350, 800); T('sine', 0.09 + i * R(0.04, 0.07), 0.06, 0.14, f, f * 2); } N('b', 0.03, 0.35, 0.7, 1400, 250, { type: 'lowpass', a: 0.01 });
    N('w', 0.05, 0.3, 0.22, 3000, 6000, { q: 1, a: 0.04 });
  },
  clink(N, T, v) {
    v.rv = 0.3;
    const f = R(2700, 3400); N('w', 0, 0.015, 0.5, 7000, 3500, { type: 'highpass', a: 0.0005 });
    T('sine', 0, 0.3, 0.2, f, 0, { fm: [1.48, 2.2, 0.04], a: 0.001 }); T('sine', 0, 0.2, 0.12, f * 1.83, 0, { a: 0.001 });
    T('triangle', 0, 0.4, 0.06, f * 2.62, 0, { a: 0.001 }); T('sine', 0, 0.05, 0.25, 600, 300, { a: 0.001 });
  },
  hurt(N, T, v) {
    v.rv = 0.15; v.drive = 1.5;
    T('sine', 0, 0.16, 1, 160, 55, { st: 0.08, a: 0.001 }); N('b', 0, 0.12, 0.9, 600, 150, { type: 'lowpass', a: 0.002 });
    N('p', 0, 0.05, 0.8, 1500, 600, { a: 0.001 });
    T('sawtooth', 0.03, 0.16, 0.22, R(2700, 3100), R(4200, 4700), { st: 0.04, f2: 2400, a: 0.008, h: 0.3, flt: ['bandpass', 3600, 0, 1.5], vib: [38, 0.03] });
  },
  death(N, T, v) {
    v.rv = 0.5; v.drive = 1.5;
    T('sawtooth', 0, 0.6, 0.24, R(3600, 4000), 1100, { a: 0.01, h: 0.3, flt: ['bandpass', 3200, 1300, 1.5], vib: [22, 0.05] });
    T('sine', 0, 0.6, 0.1, 1900, 560, { a: 0.01, h: 0.3 }); T('sine', 0.18, 1.4, 1, 95, 28, { st: 0.6, a: 0.004 });
    N('b', 0.18, 1.3, 1, 500, 70, { type: 'lowpass', a: 0.006 }); N('p', 0.18, 0.25, 0.6, 1200, 300, { a: 0.002 });
  },
  heal(N, T, v) {
    v.rv = 0.5; v.vol = 1.2;
    [392, 493.9, 587.3, 784, 987.8].forEach((f, i) => T(i % 2 ? 'triangle' : 'sine', i * 0.07, 1.1 - i * 0.07, 0.11, f, f * 1.012, { a: 0.14, h: 0.2 }));
    N('w', 0.1, 0.9, 0.1, 5000, 9500, { q: 4, a: 0.4 }); T('sine', 0.42, 1, 0.1, 1568, 0, { fm: [3, 1, 0.2] });
  },
  charge(N, T, v) {
    v.rv = 0.2;
    T('sawtooth', 0, 1.1, 0.22, 65, 200, { a: 0.5, h: 0.5, flt: ['lowpass', 250, 2600, 2] });
    T('sine', 0, 1.1, 0.22, 130, 400, { a: 0.55, h: 0.5, vib: [11, 0.015] }); T('sine', 0.3, 0.8, 0.05, 780, 1600, { a: 0.5, h: 0.4 });
    N('p', 0, 1.1, 0.6, 350, 3800, { q: 2.5, a: 0.8, h: 0.3 });
  },
  draw(N, T, v) {
    v.rv = 0.1; v.vol = 2.5;
    T('sawtooth', 0, 0.34, 0.5, R(36, 46), R(90, 115), { a: 0.03, h: 0.6, flt: ['bandpass', R(1300, 1700), 2300, 5] });
    T('sawtooth', 0.02, 0.3, 0.25, 31, 77, { a: 0.03, h: 0.6, flt: ['bandpass', 700, 950, 4] }); N('p', 0, 0.3, 0.15, 900, 1600, { q: 2, a: 0.1 });
  },
  arrow(N, T, v) {
    v.rv = 0.15; v.vol = 0.82;
    T('triangle', 0, 0.3, 0.5, R(170, 195), 135, { fm: [2, 3, 0.06], a: 0.001 }); T('sine', 0, 0.12, 0.25, 520, 380, { fm: [1.5, 2, 0.03], a: 0.001 });
    N('w', 0, 0.02, 0.5, 3000, 1500, { a: 0.001 }); N('w', 0.01, 0.3, 0.5, 3200, 6800, { q: 7, a: 0.04 });
    N('p', 0.01, 0.22, 0.4, 900, 2500, { q: 1, a: 0.03 });
  },
  arrowHit(N, T, v) {
    v.rv = 0.15; v.vol = 0.75;
    T('sine', 0, 0.1, 0.9, 230, 85, { a: 0.001 }); T('triangle', 0, 0.06, 0.5, R(480, 560), 280, { a: 0.001 });
    N('p', 0, 0.03, 1, 2200, 900, { a: 0.001 }); T('sine', 0.01, 0.22, 0.1, R(150, 175), 0, { vib: [34, 0.08], a: 0.005 });
  },
  bolt(N, T, v) {
    v.rv = 0.35;
    N('w', 0, 0.3, 0.45, 1400, 5500, { q: 1.2, a: 0.01 }); N('p', 0, 0.12, 0.8, 600, 200, { type: 'lowpass', a: 0.002 });
    T('sine', 0, 0.32, 0.28, R(280, 330), 1500, { fm: [1.5, 1.8, 0.25], a: 0.005 }); T('triangle', 0, 0.26, 0.1, 620, 2900, { a: 0.01 });
    T('sine', 0.05, 0.55, 0.06, 2093, 0, { fm: [2.4, 0.8, 0.2], a: 0.05 });
  },
  boltHit(N, T, v) {
    v.rv = 0.35; v.drive = 1.5;
    N('w', 0, 0.32, 0.8, 6500, 400, { type: 'lowpass', a: 0.001 }); T('sine', 0, 0.24, 0.6, 520, 90, { fm: [0.5, 2, 0.15], a: 0.001 });
    T('sine', 0, 0.16, 0.7, 120, 48, { a: 0.001 }); T('sine', 0.01, 0.4, 0.1, R(2300, 2600), 1700, { fm: [3.1, 1.5, 0.2], a: 0.002 });
    N('w', 0.04, 0.35, 0.1, 7000, 9000, { q: 3, a: 0.03 });
  },
  deny(N, T, v) {
    v.rv = 0.05;
    T('sine', 0, 0.06, 0.5, 200, 140, { a: 0.002 }); N('b', 0, 0.03, 0.6, 700, 400, { type: 'lowpass', a: 0.001 });
    T('triangle', 0, 0.025, 0.1, 420, 300, { a: 0.001 });
  },
  pogo(N, T, v) {
    v.rv = 0.2; v.vol = 0.82;
    T('sine', 0, 0.1, 0.8, 180, 65, { a: 0.001 }); N('p', 0, 0.03, 0.8, 2500, 900, { a: 0.001 }); const f = R(560, 660);
    T('sine', 0, 0.3, 0.28, f, f * 1.6, { st: 0.09, fm: [2, 1.5, 0.08], a: 0.002 }); T('sine', 0, 0.2, 0.08, f * 2.76, f * 4.2, { st: 0.09, a: 0.002 });
  },

  // World — heavier, wetter, more room
  break(N, T, v) {
    v.rv = 0.3; v.drive = 2.5; v.vol = 0.8;
    N('w', 0, 0.02, 1, 4500, 2500, { type: 'highpass', a: 0.0005 }); N('p', 0, 0.4, 1.8, 1300, 220, { q: 0.6, a: 0.002 });
    T('sine', 0, 0.3, 1, 110, 38, { st: 0.15, a: 0.002 }); N('b', 0, 0.5, 0.8, 600, 100, { type: 'lowpass', a: 0.004 });
    for (let i = 0; i < 9; i++) {                                             // debris
      const d = R(0.05, 0.75), f = R(350, 2600);
      N('p', d, R(0.03, 0.07), R(0.3, 0.8) * (1 - d), f, f * 0.6, { q: 2, a: 0.001 });
      if (i % 3 === 0) T('triangle', d, 0.05, 0.25, f * 0.4, f * 0.25, { a: 0.001 });
    }
  },
  lever(N, T, v) {
    v.rv = 0.3; v.vol = 0.75;
    for (let i = 0; i < 5; i++) {                                             // ratchet
      N('w', i * 0.038, 0.02, 0.35, R(2200, 3000), 1500, { q: 2.5, a: 0.001 }); T('sine', i * 0.038, 0.025, 0.14, 950 + i * 40, 700, { a: 0.001 });
    }
    N('p', 0.21, 0.06, 1.2, 1500, 400, { a: 0.001 });
    T('sine', 0.21, 0.22, 1, 115, 50, { a: 0.001 }); T('sine', 0.21, 0.4, 0.22, R(300, 340), 0, { fm: [1.41, 2.5, 0.1], a: 0.001 });
    T('sine', 0.21, 0.25, 0.08, 812, 0, { a: 0.001 });
  },
  gateOpen(N, T, v) {
    v.rv = 0.35; v.drive = 1.5; v.vol = 0.8;
    T('sawtooth', 0, 1.1, 0.5, 22, 33, { a: 0.12, h: 0.75, flt: ['bandpass', 320, 240, 2] });
    N('b', 0, 1.1, 1, 420, 260, { type: 'lowpass', a: 0.15, h: 0.75, am: [27, 0.7, 'sawtooth'] });
    N('p', 0.05, 1, 0.6, 1700, 1200, { q: 3, a: 0.2, h: 0.6, am: [31, 0.8, 'square'] });
    T('sine', 0.1, 0.85, 0.04, R(1150, 1350), 1120, { a: 0.2, h: 0.5, vib: [5.5, 0.012] }); T('sine', 1.02, 0.3, 0.9, 90, 42, { a: 0.002 });
    N('p', 1.02, 0.08, 0.9, 900, 300, { a: 0.001 });
  },
  pickup(N, T, v) {
    v.rv = 0.3; v.vol = 1.6;
    const f = R(1500, 1640); T('sine', 0, 0.45, 0.2, f, 0, { fm: [3.01, 1.2, 0.07], a: 0.001 });
    T('sine', 0.05, 0.4, 0.12, f * 1.5, 0, { fm: [2, 0.5, 0.05], a: 0.001 }); N('w', 0, 0.01, 0.1, 7000, 5000, { a: 0.001 });
  },
  token(N, T, v) {
    v.rv = 0.5; v.vol = 1.3;
    [880, 1108.7, 1318.5].forEach((f, i) => {
      T('sine', i * 0.11, 1.1, 0.2, f, 0, { fm: [3.5, 1.4, 0.12], a: 0.001 }); T('sine', i * 0.11, 0.7, 0.06, f * 2.01, 0, { a: 0.001 });
    });
    N('w', 0.2, 0.9, 0.08, 6500, 9000, { q: 5, a: 0.2 }); T('sine', 0.33, 1.2, 0.05, 2637, 0, { vib: [6, 0.004], a: 0.15 });
  },
  ability(N, T, v) {
    v.rv = 0.6;
    [73.4, 146.8, 220, 293.7, 370, 440, 659.3].forEach((f, i) => {            // D major add9, staggered swell
      T(i < 2 ? 'sine' : 'triangle', i * 0.08, 2.7 - i * 0.08, i < 2 ? 0.15 : 0.11, f, 0, { a: 0.7 + i * 0.08, h: 0.45 });
    });
    for (const f of [146.8, 220.6]) T('sawtooth', 0, 2.7, 0.09, f, 0, { a: 1, h: 0.4, flt: ['lowpass', 300, 1800, 1, 500] });
    N('p', 0.2, 2.4, 0.3, 1500, 8000, { q: 2, a: 1.2, h: 0.2 });
    [[1.15, 1174.7], [1.4, 1760], [1.65, 2349.3]].forEach(([d, f]) => T('sine', d, 1.3, 0.1, f, 0, { fm: [3.5, 1.2, 0.15], a: 0.002 }));
  },
  bench(N, T, v) {
    v.rv = 0.45; v.vol = 0.85;
    [174.6, 220, 261.6, 329.6, 523.3].forEach((f, i) => T('triangle', i * 0.045, 1.9, 0.13, f, 0, { a: 0.12, h: 0.25, flt: ['lowpass', 1400, 600, 0.5] }));
    T('sine', 0, 1.8, 0.12, 87.3, 0, { a: 0.15, h: 0.3 });
  },
  door(N, T, v) {
    v.rv = 0.3; v.vol = 0.8;
    T('sawtooth', 0, 0.28, 0.4, R(38, 48), R(64, 76), { a: 0.03, h: 0.6, flt: ['bandpass', R(800, 1000), 1300, 4] });
    T('sine', 0.27, 0.2, 1, 125, 55, { a: 0.002 }); N('b', 0.27, 0.1, 0.9, 900, 300, { type: 'lowpass', a: 0.002 });
    N('w', 0.3, 0.02, 0.3, 3200, 2000, { q: 2, a: 0.001 });
  },
  drip(N, T, v) {
    v.rv = 0.5;
    const f = R(850, 1700);
    for (const [d, a] of [[0, 1], [0.19, 0.3], [0.38, 0.1]]) T('sine', d, 0.1, 0.5 * a, f * 1.3, f, { st: 0.012, f2: f * 1.7, a: 0.002 });
    N('w', 0, 0.01, 0.1, 5000, 3000, { a: 0.001 });
  },
  zap(N, T, v) {
    v.rv = 0.2; v.drive = 2; v.vol = 0.75;
    T('sawtooth', 0, 0.35, 0.3, R(92, 128), 0, { a: 0.002, h: 0.5, flt: ['highpass', 1800, 0, 1], am: [R(40, 70), 1, 'square'] });
    N('w', 0, 0.35, 0.4, 5000, 7000, { q: 1.5, a: 0.002, h: 0.4, am: [R(23, 37), 1, 'square'] });
    for (let i = 0; i < 7; i++) N('w', R(0, 0.32), 0.012, R(0.4, 1), R(3000, 8000), 0, { type: 'highpass', a: 0.0005 });
    T('sine', 0, 0.08, 0.4, 160, 60, { a: 0.001 });
  },
  steam(N, T, v) {
    v.rv = 0.25; v.vol = 0.85;
    N('w', 0, 0.7, 0.45, 4200, 6500, { type: 'highpass', a: 0.03, h: 0.6 }); N('w', 0, 0.65, 0.5, R(1700, 2100), 2700, { q: 3, a: 0.05, h: 0.5 });
    N('p', 0, 0.09, 0.8, 900, 300, { type: 'lowpass', a: 0.002 });
  },
  ui(N, T, v) {
    v.rv = 0.1;
    T('sine', 0, 0.08, 0.3, R(700, 760), 600, { fm: [1.6, 1.5, 0.02], a: 0.001 }); N('w', 0, 0.012, 0.15, 5000, 3000, { a: 0.001 });
  },
  uiBack(N, T, v) {
    v.rv = 0.1;
    T('sine', 0, 0.1, 0.3, R(460, 500), 330, { fm: [1.6, 1.5, 0.02], a: 0.001 }); N('p', 0, 0.02, 0.3, 2000, 1000, { a: 0.001 });
  },
  text(N, T, v) {
    v.rv = 0; v.vol = 2;
    N('p', 0, 0.014, 0.35, R(2200, 3200), 1800, { q: 2, a: 0.001 }); T('sine', 0, 0.02, 0.06, R(480, 640), 0, { a: 0.001 });
  },
  creak(N, T, v) {   // wall-cavity ambience only
    v.rv = 0.6; v.vol = 4;
    const d = R(0.4, 0.9); T('sawtooth', 0, d, 0.3, R(28, 46), R(48, 80), { a: 0.1, h: 0.5, flt: ['bandpass', R(450, 1100), 0, 6] });
    N('b', d * 0.8, 0.12, 0.3, 400, 150, { type: 'lowpass' });
  },

  // Creatures — throats are sawtooth pulse trains through formant band-passes; wings and lunges are shaped air
  enemyAlert(N, T, v) {
    v.rv = 0.2; v.vol = 2.5;
    const f = R(1700, 2300), n = 4 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i++) {
      T('sawtooth', i * 0.036, 0.03, 0.3, f * (1 + i * 0.07), f * 0.8, { a: 0.002, flt: ['bandpass', 2600, 0, 3] });
      N('w', i * 0.036, 0.012, 0.2, 4500, 3000, { q: 2, a: 0.001 });
    }
  },
  enemyAttack(N, T, v) {
    v.rv = 0.15; v.vol = 0.8;
    N('p', 0, 0.2, 1.2, 350, 2400, { q: 1.3, a: 0.08 }); N('w', 0, 0.18, 0.25, 1500, 5000, { q: 2, a: 0.09 });
    N('w', 0.15, 0.03, 0.8, 3500, 2000, { type: 'highpass', a: 0.001 }); T('sine', 0.15, 0.08, 0.6, 320, 110, { a: 0.001 });
  },
  bite(N, T, v) {
    v.rv = 0.12;
    N('w', 0, 0.02, 0.8, 3200, 1500, { q: 1, a: 0.0005 }); N('w', 0.014, 0.015, 0.5, 4200, 2500, { q: 1.5, a: 0.0005 });
    T('triangle', 0, 0.06, 0.5, R(650, 760), 240, { a: 0.001 }); T('sine', 0, 0.08, 0.6, 185, 85, { a: 0.001 });
  },
  flap(N, T, v) {
    v.rv = 0.12; v.vol = 0.65;
    N('p', 0, 0.13, 1.2, 400, 1200, { type: 'lowpass', a: 0.03 }); N('b', 0, 0.12, 0.7, 140, 260, { type: 'lowpass', a: 0.03 });
    N('w', 0.02, 0.08, 0.08, 2600, 1500, { q: 1, a: 0.02 });
  },
  hiss(N, T, v) {
    v.rv = 0.15;
    N('w', 0, 0.6, 0.5, R(5000, 6000), 4200, { q: 1.2, a: 0.05, h: 0.5, am: [R(28, 40), 0.25] });
    N('w', 0, 0.55, 0.25, 2600, 3100, { q: 4, a: 0.08, h: 0.4 }); N('w', 0, 0.6, 0.12, 8000, 0, { type: 'highpass', a: 0.04, h: 0.5 });
  },
  croak(N, T, v) {
    v.rv = 0.2; v.vol = 1.8;
    const f = R(52, 70);
    for (const [d, len] of [[0, 0.1], [0.13, 0.24]]) {                        // "rib-bit": two pulses, two formants
      T('sawtooth', d, len, 0.7, f, f * 1.25, { a: 0.01, h: 0.5, flt: ['bandpass', 560, 820, 4] });
      T('sawtooth', d, len, 0.3, f, f * 1.25, { a: 0.01, h: 0.5, flt: ['bandpass', 1300, 1700, 5] });
    }
  },
  screech(N, T, v) {
    v.rv = 0.35; v.vol = 1.8;
    const f = R(2900, 3400);
    T('sawtooth', 0, 0.55, 0.3, f, f * 1.12, { st: 0.06, f2: f * 0.62, a: 0.03, h: 0.45, vib: [27, 0.04], flt: ['bandpass', 3200, 2400, 1.2] });
    T('square', 0, 0.5, 0.06, f * 0.5, f * 0.56, { st: 0.06, f2: f * 0.31, a: 0.03, h: 0.4, flt: ['bandpass', 2000, 0, 1] });
    N('w', 0, 0.5, 0.25, 3600, 2600, { q: 2.5, a: 0.04, h: 0.4, am: [31, 0.6] });
  },
  meow(N, T, v) {
    v.rv = 0.25; v.vol = 2;
    const f = R(390, 460);
    T('sawtooth', 0, 0.5, 0.5, f, f * 1.7, { st: 0.14, f2: f * 0.8, a: 0.04, h: 0.5, vib: [9, 0.02], flt: ['bandpass', 1000, 2100, 3, 800] });
    T('sawtooth', 0, 0.5, 0.2, f, f * 1.7, { st: 0.14, f2: f * 0.8, a: 0.04, h: 0.5, flt: ['bandpass', 2900, 3400, 5, 2500], am: [43, 0.5, 'sawtooth'] });
    N('w', 0, 0.45, 0.08, 3000, 4500, { q: 2, a: 0.08, h: 0.4 });
  },
  bossRoar(N, T, v) {
    v.rv = 0.5; v.drive = 3;
    T('sawtooth', 0, 1.6, 0.6, 52, 78, { st: 0.35, f2: 40, a: 0.12, h: 0.55, fm: [0.5, 1.2, 1.6], flt: ['lowpass', 380, 1000, 2, 240], am: [R(24, 30), 0.7, 'sawtooth'] });
    T('sawtooth', 0, 1.6, 0.5, 104.7, 157, { st: 0.35, f2: 79, a: 0.15, h: 0.5, flt: ['bandpass', 650, 1100, 2, 420], am: [37, 0.8, 'sawtooth'] });
    N('b', 0, 1.6, 1, 500, 800, { type: 'lowpass', st: 0.4, f2: 220, a: 0.12, h: 0.5, am: [19, 0.5] });
    N('p', 0, 1.4, 1.1, 900, 1500, { q: 1, st: 0.35, f2: 500, a: 0.15, h: 0.5 }); T('sine', 0, 1.7, 0.35, 46, 34, { a: 0.1, h: 0.5 });
  },
  bossDown(N, T, v) {
    v.rv = 0.6; v.drive = 2;
    N('w', 0, 0.03, 1, 3000, 1500, { type: 'highpass', a: 0.001 }); T('sine', 0, 2.2, 1, 115, 26, { st: 1.1, a: 0.003 });
    N('b', 0, 2, 1, 500, 60, { type: 'lowpass', a: 0.005 }); N('p', 0, 0.5, 1.2, 1500, 250, { q: 0.6, a: 0.003 });
    T('sawtooth', 0.1, 2.4, 0.25, 440, 55, { a: 0.05, h: 0.2, fm: [0.5, 1, 2.4], flt: ['lowpass', 1800, 150, 2] });
    T('triangle', 0.1, 2.2, 0.1, 880, 110, { a: 0.05, h: 0.2, vib: [6, 0.02] });
  },
};

// ---------- ambience beds ----------
// nz(kind, vol, filterType, freq, q, [lfoHz, gainDepth 0..1, freqDepth 0..1])   looping filtered noise
// osc(wave, freq, vol, lowpass, [lfoHz, gainDepth])                             steady tone
const BEDS = {
  veins(nz) {                        // sewer room tone + distant rumble (drips are scheduled)
    nz('b', 0.5, 'lowpass', 170); nz('p', 0.1, 'bandpass', 420, 0.6, [0.05, 0.5, 0.3]);
    nz('b', 0.4, 'lowpass', 55, 1, [0.07, 0.9]); nz('b', 0.28, 'lowpass', 75, 1, [0.031, 1]);
  },
  overflow(nz) {                     // rushing water
    nz('p', 0.6, 'bandpass', 800, 0.5, [0.13, 0.25, 0.3]); nz('p', 0.2, 'bandpass', 1900, 1, [0.17, 0.5, 0.3]);
    nz('w', 0.05, 'highpass', 3500, 0.5, [0.21, 0.4]); nz('b', 0.5, 'lowpass', 240, 0.7, [0.09, 0.3]);
  },
  pump(nz, osc) {                    // deep machine hum + slow pump throb
    osc('sine', 55, 0.15); osc('sawtooth', 55.4, 0.07, 170); osc('sine', 110.3, 0.03, 0, [0.6, 0.6]);
    osc('sine', 38, 0.13, 0, [0.62, 1]); nz('b', 0.38, 'lowpass', 110, 1, [0.62, 0.85]); nz('p', 0.04, 'bandpass', 1800, 1, [0.62, 0.7]);
  },
  line(nz, osc) {                    // hollow tunnel wind + far train-like rumble
    nz('p', 0.4, 'bandpass', 310, 5, [0.08, 0.6, 0.25]); nz('p', 0.16, 'bandpass', 640, 7, [0.053, 0.8, 0.2]);
    nz('b', 0.5, 'lowpass', 65, 1, [0.03, 1]); nz('b', 0.3, 'lowpass', 95, 1, [0.047, 1]); osc('sawtooth', 41, 0.05, 120, [0.021, 1]);
  },
  walls(nz) {                        // muffled wind through wall cavities (creaks are scheduled)
    nz('b', 0.42, 'lowpass', 260); nz('p', 0.2, 'bandpass', 520, 6, [0.07, 0.8, 0.3]); nz('p', 0.1, 'bandpass', 1100, 9, [0.045, 0.9, 0.25]);
  },
  gardens(nz) {                      // open air: light rain and wind
    nz('w', 0.08, 'highpass', 5000, 0.5, [0.1, 0.2]); nz('p', 0.3, 'bandpass', 2400, 0.5, [0.07, 0.25]);
    nz('p', 0.3, 'bandpass', 480, 1, [0.06, 0.7, 0.4]); nz('b', 0.3, 'lowpass', 200, 0.7, [0.04, 0.6]);
  },
  _rain(nz) {                        // layer scaled by opts.rain
    nz('w', 0.14, 'highpass', 6000, 0.5, [0.09, 0.15]); nz('p', 0.4, 'bandpass', 3000, 0.4, [0.06, 0.2, 0.15]);
    nz('p', 0.15, 'bandpass', 900, 0.6, [0.11, 0.3]);
  },
  _water(nz) {                       // lapping, layer scaled by opts.water
    nz('p', 0.45, 'bandpass', 520, 1, [0.23, 0.8, 0.35]); nz('b', 0.4, 'lowpass', 300, 0.7, [0.31, 0.7]);
    nz('p', 0.12, 'bandpass', 1500, 1.5, [0.37, 0.9, 0.3]);
  },
};
// used for any of rain / drips / water the caller leaves undefined
const ZONE_DEFAULTS = {
  veins: { drips: 0.5 }, overflow: { water: 0.6, drips: 0.3 }, pump: { drips: 0.2 },
  line: { drips: 0.3 }, walls: { drips: 0.1 }, gardens: { rain: 0.7 },
};

// ---------- music ----------
// root: midi note · sc: scale · wave/cut: pad oscillator and filter · fm/dec: bell FM [ratio, index] and decay s
// step: sequencer step s · dens: chance of a note per step · oct: melody octave · pad: chord length s · chords: scale degrees
const MUSIC = {
  // D minor pentatonic, droplet bells
  veins: { root: 38, sc: [0, 2, 3, 7, 10], wave: 'triangle', cut: 600, fm: [3.5, 1.3], dec: 3.2, step: 0.9, dens: 0.22, oct: 2, pad: 10, chords: [0, 0, 3, 2, -1] },
  // E aeolian, short marimba
  overflow: { root: 40, sc: [0, 2, 3, 5, 7, 8, 10], wave: 'sawtooth', cut: 700, fm: [4, 0.8], dec: 1.5, step: 0.6, dens: 0.3, oct: 2, pad: 9, chords: [0, 5, 3, 0, 6] },
  // C# phrygian, struck metal
  pump: { root: 37, sc: [0, 1, 3, 5, 7, 8, 10], wave: 'sawtooth', cut: 420, fm: [1.41, 2.2], dec: 2.4, step: 1.0, dens: 0.18, oct: 2, pad: 12, chords: [0, 1, 0, 3] },
  // A hirajoshi, long glass tones
  line: { root: 33, sc: [0, 2, 3, 7, 8], wave: 'sine', cut: 900, fm: [2.76, 1.6], dec: 4.5, step: 1.2, dens: 0.2, oct: 3, pad: 12, chords: [0, 2, 0, 4] },
  // F lydian, music box
  walls: { root: 41, sc: [0, 2, 4, 6, 7, 9, 11], wave: 'triangle', cut: 850, fm: [5, 0.7], dec: 2.0, step: 0.75, dens: 0.3, oct: 2, pad: 9, chords: [0, 1, 4, 0, 5] },
  // G major pentatonic, harp
  gardens: { root: 43, sc: [0, 2, 4, 7, 9], wave: 'sawtooth', cut: 1100, fm: [1, 1.8], dec: 2.6, step: 0.8, dens: 0.36, oct: 2, pad: 10, chords: [0, 3, 2, 0, 4] },
  // D phrygian ostinato in 16ths at 100 bpm
  boss: { root: 38, sc: [0, 1, 3, 5, 7, 8, 10], step: 0.15, pat: [0, null, 0, 1, 0, null, 3, null, 0, null, 0, 1, 0, 4, 3, 1] },
};

export class Audio {
  constructor() {
    this.ctx = null; this._dead = false; this._muted = false; this._vol = { master: 0.9, music: 0.7, sfx: 0.9 };
    this._last = Object.create(null); this._live = 0; this._lastEnd = 0; this._later = [];
    this._amb = { zone: null, rain: 0, drips: 0, water: 0, dark: false }; this._ambDirty = false;
    this._bed = null; this._layers = null; this._dripAt = 0; this._creakAt = 0;
    this._mus = null; this._musDirty = false; this._trk = null;
  }

  // ---------- setup ----------
  unlock() {
    try {
      if (!this.ctx && !this._dead) this._init();
      const c = this.ctx;
      if (c && c.state !== 'running') c.resume?.()?.then?.(() => this._tick(), () => {});
    } catch { /* stay silent */ }
  }
  _init() {
    const AC = globalThis.AudioContext ?? globalThis.webkitAudioContext;
    if (!AC) { this._dead = true; return; }
    let c = null;
    try {
      c = new AC({ latencyHint: 'interactive' });
      const G = (v, to) => { const g = c.createGain(); g.gain.value = v; if (to) g.connect(to); return g; };
      const comp = this._comp = c.createDynamicsCompressor();
      comp.threshold.value = -15; comp.knee.value = 10; comp.ratio.value = 6; comp.attack.value = 0.004; comp.release.value = 0.2;
      comp.connect(c.destination);
      this._master = G(0, comp);
      const conv = c.createConvolver(); conv.buffer = makeIR(c); conv.connect(G(0.8, this._master));
      // each bus has its own reverb send that follows the bus volume, so turning a bus down also turns its reverb down
      const bus = () => { const g = G(0, this._master); return { in: g, gain: g, send: G(0, conv) }; };
      this._sfx = bus(); this._music = bus(); this._ambB = bus();
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 18000; lp.Q.value = 0.3;   // closes in 'dark' rooms
      lp.connect(this._ambB.gain); this._ambB.in = this._ambLP = lp;
      this._noise = makeNoise(c); this._curve = makeCurve(); this.ctx = c; this._applyVol();
      this._timer = globalThis.setInterval?.(() => this._tick(), 200);        // keeps beds and music going even if update() is not called
    } catch { this._dead = true; this.ctx = null; try { c?.close?.(); } catch { /* ignore */ } }
  }
  _applyVol() {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime, v = this._vol, set = (g, x) => g.gain.setTargetAtTime(x, t, 0.03);
    set(this._master, this._muted ? 0 : v.master);
    for (const [b, x] of [[this._sfx, v.sfx * 0.75], [this._music, v.music], [this._ambB, v.sfx * 0.34]]) { set(b.gain, x); set(b.send, x); }
  }
  get muted() { return this._muted; }
  set muted(m) { this._muted = !!m; try { this._applyVol(); } catch { /* ignore */ } }
  setVolume(master, music, sfx) {
    try {
      const v = this._vol;
      v.master = clamp(num(master, v.master), 0, 1); v.music = clamp(num(music, v.music), 0, 1); v.sfx = clamp(num(sfx, v.sfx), 0, 1);
      this._applyVol();
    } catch { /* ignore */ }
  }

  // ---------- one-shots ----------
  play(name, opts) {
    try {
      const c = this.ctx;
      if (!c || c.state !== 'running' || this._muted || !own(SFX, name)) return;
      const now = c.currentTime;
      if (now - (this._last[name] ?? -1) < (GAP[name] ?? 0.025) || this._live >= (MINOR.has(name) ? 12 : 28)) return;
      const vol = clamp(num(opts?.vol, 1), 0, 2); if (vol < 0.002) return;
      this._last[name] = now;
      this._emit(name, this._sfx, vol, clamp(num(opts?.rate, 1) || 1, 0.25, 4), clamp(num(opts?.pan, 0), -1, 1), true);
    } catch { /* audio must never break the game */ }
  }
  _emit(name, bus, vol, rate, pan, counted) {
    const v = new Voice(this, this.ctx.currentTime + 0.003, rate * R(0.965, 1.035));
    try { SFX[name](v.N, v.T, v); } finally {
      if (counted && v.live) {
        this._live++; this._lastEnd = Math.max(this._lastEnd, v.end);
        v.onfree = () => { this._live = Math.max(0, this._live - 1); };
      }
      v.finish(bus, vol, pan);
    }
  }

  // ---------- ambience ----------
  setAmbience(zoneId, opts) {
    try {
      const a = this._amb, d = (own(ZONE_DEFAULTS, zoneId) && ZONE_DEFAULTS[zoneId]) || {}, o = opts ?? {};
      const lvl = k => clamp(num(o[k], d[k] ?? 0), 0, 1);
      const n = { zone: own(BEDS, zoneId) && zoneId[0] !== '_' ? zoneId : null, rain: lvl('rain'), drips: lvl('drips'), water: lvl('water'), dark: !!o.dark };
      if (n.zone === a.zone && n.dark === a.dark && Math.abs(n.rain - a.rain) + Math.abs(n.drips - a.drips) + Math.abs(n.water - a.water) < 0.01) return;
      this._amb = n; this._ambDirty = true; this._tick();
    } catch { /* ignore */ }
  }
  _mkBed(id, t, level) {                                                      // looping noise / oscillator layers with slow LFOs
    const c = this.ctx, out = c.createGain(), nodes = [out], srcs = [];
    out.gain.value = 0; out.gain.setTargetAtTime(level, t, 0.45); out.connect(this._ambB.in);
    const lfo = (param, hz, depth) => {
      const o = c.createOscillator(), g = c.createGain(); o.frequency.value = hz * R(0.85, 1.15); g.gain.value = depth;
      o.connect(g).connect(param); o.start(t); srcs.push(o); nodes.push(g);
    };
    const tail = (head, vol, mod) => {
      const g = c.createGain(); g.gain.value = vol; if (mod) lfo(g.gain, mod[0], vol * mod[1]);
      head.connect(g).connect(out); nodes.push(g);
    };
    const nz = (kind, vol, type, f, q = 0.7, mod) => {
      const s = c.createBufferSource(), fl = c.createBiquadFilter(), b = this._noise[kind];
      s.buffer = b; s.loop = true; s.playbackRate.value = R(0.88, 1.12); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
      if (mod?.[2]) lfo(fl.frequency, mod[0] * 0.63, f * mod[2]);
      s.connect(fl); nodes.push(fl); tail(fl, vol, mod); s.start(t, R(0, b.duration - 0.1)); srcs.push(s);
    };
    const osc = (wave, f, vol, lowpass, mod) => {
      const s = c.createOscillator(); let head = s; s.type = wave; s.frequency.value = f;
      if (lowpass) { const fl = c.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = lowpass; s.connect(fl); nodes.push(fl); head = fl; }
      tail(head, vol, mod); s.start(t); srcs.push(s);
    };
    BEDS[id](nz, osc);
    const kill = at => {                                                      // stop on the audio clock, disconnect from _tick afterwards
      for (const s of srcs) { try { s.stop(at); } catch { /* ignore */ } }
      this._later.push([at + 0.1, () => { for (const n of nodes.concat(srcs)) n.disconnect(); }]);
    };
    return { id, out, kill };
  }
  _applyAmb(now) {
    this._ambDirty = false; const a = this._amb;
    this._layers ??= { rain: this._mkBed('_rain', now, 0), water: this._mkBed('_water', now, 0) };
    if ((this._bed?.id ?? null) !== a.zone) {                                 // crossfade zone beds over ~1.5 s
      const old = this._bed; if (old) { old.out.gain.setTargetAtTime(0, now, 0.45); old.kill(now + 2.4); }
      this._bed = a.zone ? this._mkBed(a.zone, now, 1) : null; this._creakAt = now + R(2, 6);
    }
    this._layers.rain.out.gain.setTargetAtTime(a.rain * 0.9, now, 0.45);
    this._layers.water.out.gain.setTargetAtTime(a.water * 0.8, now, 0.45);
    this._ambLP.frequency.setTargetAtTime(a.dark ? 2200 : 18000, now, 0.5);
  }

  // ---------- music ----------
  setMusic(id) {
    try {
      const m = own(MUSIC, id) ? id : null; if (m === this._mus) return;
      this._mus = m; this._musDirty = true; this._tick();
    } catch { /* ignore */ }
  }
  _applyMusic(now) {
    this._musDirty = false; const id = this._mus, c = this.ctx, old = this._trk;
    if ((old?.id ?? null) === id) return;
    if (old) {                                                                // ~2 s fade out; notes already ringing fade with it
      for (const g of [old.in, old.send]) g.gain.setTargetAtTime(0, now, 0.55);
      this._later.push([now + 3.2, () => { old.in.disconnect(); old.send.disconnect(); }]);
    }
    this._trk = null; if (!id) return;
    const cfg = MUSIC[id], mk = to => { const g = c.createGain(); g.gain.value = 0; g.gain.setTargetAtTime(1, now, 0.6); g.connect(to); return g; };
    let seed = 7; for (const ch of id) seed = (seed * 31 + ch.charCodeAt(0)) | 0;
    this._trk = {
      id, cfg, in: mk(this._music.in), send: mk(this._music.send), rng: mulberry(seed), next: now + 0.12,
      i: 0, deg: cfg.sc.length, ci: 0, ch: 0, sh: 0, padN: Math.max(1, Math.round((cfg.pad ?? 8) / cfg.step)),
    };
  }
  _musicStep(m, t) {
    const g = m.cfg, rnd = m.rng, n = g.sc.length, i = m.i++;
    const hz = d => 440 * 2 ** ((g.root + 12 * Math.floor(d / n) + g.sc[((d % n) + n) % n] - 69) / 12);   // scale degree → Hz
    const voice = (rv, pan, fn) => { const v = new Voice(this, t, 1); v.rv = rv; try { fn(v.N, v.T); } finally { v.finish(m, 1, pan); } };
    if (m.id === 'boss') {                                                    // tense low ostinato + heartbeat pulse + minor-second drone
      const s = i % 16, d = g.pat[s]; if (s === 0) m.sh = [0, 0, 0, 3, 0, 1, 0, -2][Math.floor(rnd() * 8)];
      if (d != null) voice(0.2, 0, (N, T) => {
        const f = hz(d + m.sh);
        T('sawtooth', 0, 0.3, s % 8 ? 0.13 : 0.18, f, 0, { a: 0.004, flt: ['lowpass', 1100, 170, 3] }); T('triangle', 0, 0.26, 0.1, f * 2, 0, { a: 0.004 });
      });
      if (s % 4 === 0) voice(0.12, 0, (N, T) => { T('sine', 0, 0.32, s ? 0.24 : 0.4, 96, 38, { st: 0.08, a: 0.002 }); N('b', 0, 0.1, 0.25, 320, 100, { type: 'lowpass' }); });
      else if (s % 2 === 0) voice(0.1, rnd() - 0.5, N => N('w', 0, 0.05, 0.035, 6500, 4000, { q: 2, a: 0.002 }));
      if (i % 32 === 0) voice(0.5, 0, (N, T) => {
        for (const [dd, vol] of [[n, 0.05], [n + 1, 0.03], [2 * n + 4, 0.02]]) T('sawtooth', 0, 6.4, vol, hz(dd), 0, { a: 2.2, h: 0.4, flt: ['lowpass', 400, 1300, 1, 500] });
        T('sine', 0, 6.4, 0.1, hz(0) * 0.5, 0, { a: 1.5, h: 0.5 });
      });
      return;
    }
    if (i % m.padN === 0) {                                                   // slow pad: bass + stacked scale thirds, two detuned oscillators each
      m.ci = (m.ci + 1 + (rnd() < 0.3 ? 1 : 0)) % g.chords.length; m.ch = i ? g.chords[m.ci] : 0;
      const len = g.pad * 1.45, flt = ['lowpass', g.cut * 0.5, g.cut, 0.5, g.cut * 0.6];
      voice(0.5, 0, (N, T) => {
        T('sine', 0, len, 0.11, hz(m.ch), 0, { a: len * 0.3, h: 0.3 });
        for (const d of [0, 2, 4]) for (const det of [-1, 1]) T(g.wave, rnd() * 0.5, len, 0.032, hz(m.ch + d + n) * (1 + det * 0.003), 0, { a: len * 0.35, h: 0.3, flt });
      });
    }
    if (rnd() < g.dens) {                                                     // soft bell / pluck on a seeded random walk through the scale
      m.deg += [-3, -2, -1, -1, 1, 1, 2, 3][Math.floor(rnd() * 8)];
      if (m.deg < 0) m.deg = -m.deg; if (m.deg > 2 * n) m.deg = 4 * n - m.deg;
      const f = hz(m.deg + n * g.oct), vel = 0.5 + rnd() * 0.5, echo = rnd() < 0.3;
      voice(0.6, rnd() * 1.2 - 0.6, (N, T) => {
        T('sine', rnd() * 0.04, g.dec, 0.1 * vel, f, 0, { a: 0.004, fm: [g.fm[0], g.fm[1] * vel, g.dec * 0.25] });
        N('p', 0, 0.03, 0.03 * vel, f * 2, f, { q: 2 });
        if (echo) T('sine', g.step * 0.5, g.dec * 0.8, 0.04 * vel, f * 2, 0, { a: 0.004, fm: [g.fm[0], g.fm[1] * 0.5, g.dec * 0.2] });
      });
    }
  }

  // ---------- driver ----------
  // Everything is scheduled on the audio clock, so dt is not needed and extra calls are harmless.
  update(_dt) { this._tick(); }
  _tick() {
    try {
      const c = this.ctx; if (!c || c.state !== 'running') return;
      const now = c.currentTime, a = this._amb, L = this._later;
      if (this._ambDirty) this._applyAmb(now);
      if (this._musDirty) this._applyMusic(now);
      for (let i = L.length - 1; i >= 0; i--) if (L[i][0] <= now) { const fn = L[i][1]; L.splice(i, 1); try { fn(); } catch { /* ignore */ } }
      if (this._live && now > this._lastEnd + 1) this._live = 0;              // safety net should an onended ever be lost
      if (a.drips > 0.01 && now >= this._dripAt) {                            // random drip plinks with echo, on the ambience bus
        if (this._dripAt > now - 1) this._emit('drip', this._ambB, R(0.15, 0.5), R(0.7, 1.45), R(-0.8, 0.8), false);
        this._dripAt = now + R(0.25, 1.7) / (0.2 + a.drips * 1.3);
      }
      if (a.zone === 'walls' && now >= this._creakAt) {                       // timber creaks inside the walls
        this._emit('creak', this._ambB, R(0.15, 0.4), R(0.8, 1.3), R(-0.7, 0.7), false); this._creakAt = now + R(3, 10);
      }
      const m = this._trk;                                                    // music sequencer with 0.45 s look-ahead
      if (m) { if (m.next < now) m.next = now + 0.05; while (m.next < now + 0.45) { this._musicStep(m, m.next); m.next += m.cfg.step; } }
    } catch { /* ignore */ }
  }
}
