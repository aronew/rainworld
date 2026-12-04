// Runs inside the game page (see validate.cjs). Proves every room with the real rat: no abilities, real physics.
// From every exit mouth it must be possible to reach every other exit mouth and everything placed in the room, from everything
// placed in the room (the nest the rat wakes at, above all) every exit, and no resting place the rat can get to may be a trap.
// States are places the rat can rest (a floor tile, a tile of pole, a tile of water); edges are found by playing
// short scripted inputs through Player.update and seeing where the rat ends up. Where a route is missing the
// room is repaired the way the kit repairs it, with poles along an open path, and proved again.
async (ids) => {
  const g = window.__game; g.frame = () => { }; g.renderer.render = () => { }; const VP = Object.getPrototypeOf(g.view); VP.ensure = () => { }; VP._ahead = () => { };
  g.audio.play = () => { }; g.audio.setAmbience = () => { }; g.audio.setMusic = () => { }; g.fx.spawn = () => { }; g.stage.banner = () => { }; g.stage.populate = () => { };
  const p = g.player, I = g.input, DT = 1 / 120, K = 1.5, LOW = 0.9, out = [];
  let ev = null; g.enterPipe = q => { ev = q; return true; };
  const keys = ['left', 'right', 'up', 'down', 'jump'];
  const step = v => { for (const k of keys) I.virtual[k] = !!v[k]; I.update(); p.update(DT); I.endFrame(); };

  for (const id of ids) {
    const data = g.world.rooms[id], added = { vp: [], hp: [] }, log = []; let result = null;
    for (let iter = 0; iter < 12; iter++) {
      g.enterRoom(id, null, { x: 5, y: 5 }); g.pipeRun = null; p.hidden = false; const r = g.room, W = r.w, H = r.h, N = W * H;
      for (const grp of r.groups) r.openGroup(grp, true);
      const solid = (x, y) => r.solid(x, y), wet = (x, y) => x >= 0 && y >= 0 && x < W && y < H && r.water[y * W + x] === 1;
      const sup = (x, y) => solid(x, y - 1) || r.oneWay(x, y);
      const fits = (x, y) => !p.blocked(x + 0.5, y + 0.001, LOW);
      // ---- states ----
      const G = 0, P = 1, S = 2, key = (k, x, y) => k * N + y * W + x, edges = new Map(), mouthsFrom = new Map(), done = new Set(), queue = [];
      const link = (a, b) => { if (a === b || b == null) return; let s = edges.get(a); if (!s) edges.set(a, s = new Set()); s.add(b); if (!done.has(b)) { done.add(b); queue.push(b); } };
      const hitMouth = (a, q) => { let s = mouthsFrom.get(a); if (!s) mouthsFrom.set(a, s = new Set()); s.add(r.pipes.indexOf(q)); };
      // where the rat has come to rest, as a state key (or null while it is still moving)
      const poleOf = () => p.climb && p.climb.pole ? key(P, p.climb.x, Math.max(p.climb.y0 - 1, Math.min(p.climb.y1, Math.round(p.y)))) : null;
      const groundCell = () => { const y = Math.round(p.y); let x = Math.floor(p.x); if (!sup(x, y)) { const l = Math.floor(p.x - 0.4), rr = Math.floor(p.x + 0.4); x = sup(l, y) ? l : sup(rr, y) ? rr : x; } return fits(x, y) && sup(x, y) ? key(G, x, y) : null; };
      const settle = () => p.mode === 'climb' ? poleOf() : p.mode === 'swim' ? (wet(Math.floor(p.x), Math.floor(p.y + 0.45)) ? key(S, Math.floor(p.x), Math.floor(p.y + 0.45)) : null) : (p.mode === 'normal' && p.grounded ? groundCell() : null);
      // play a script from a state: script(t) -> held keys; ends at the first rest after leaving the start, or a pipe
      const play = (from, init, script, maxT = 3.2, minT = 0.1) => { init(); ev = null; let air = false; const n = Math.round(maxT / DT);
        for (let i = 0; i < n; i++) { const t = i * DT; step(script(t)); if (ev) { hitMouth(from, ev); if (ev.k === 'short') link(from, arrive(r.pipes[ev.other])); return; }
          if (p.y < -1) return; if (!p.grounded || p.mode !== 'normal') air = true; if (t < minT) continue; const s = settle(); if (s != null && (s !== from || air) && (p.mode !== 'normal' || air || Math.abs(p.x - Math.floor(p.x) - 0.5) < 0.2)) { link(from, s); return; } }
        const s = settle(); if (s != null) link(from, s); };
      const arrivals = new Map(); function arrive(q) { const i = r.pipes.indexOf(q); if (arrivals.has(i)) return arrivals.get(i); arrivals.set(i, null); p.reset(q.x + 0.5, q.y + 0.02, -q.d[0] || 1); p.vx = -q.d[0] * 4.5; p.vy = q.d[1] < 0 ? 8.5 : q.d[1] > 0 ? -1 : 0; p.tPipe = 0.45; let s = null;
        for (let k = 0; k < 480 && s == null; k++) { step({}); if (k > 12) s = settle(); } arrivals.set(i, s); if (s != null && !done.has(s)) { done.add(s); queue.push(s); } return s; }
      const H0 = { }, L = { left: 1 }, Rr = { right: 1 };
      const expand = a => { const k = Math.floor(a / N), c = a % N, x = c % W, y = (c / W) | 0;
        // standing in a mouth counts as reaching it whichever way it points (the stick is one tap away)
        for (const q of r.pipes) if (x >= q.x - 1 && x <= q.x + 1 && y >= q.y - 1 && y <= q.y + 1 && (k !== G || (Math.abs(x - q.x) + Math.abs(y - q.y) <= 1))) { const dx = q.x - x, dy = q.y - y; if ((dx === 0 && dy === 0) || (dx === q.d[0] && dy === q.d[1])) { hitMouth(a, q); if (q.k === 'short') link(a, arrive(r.pipes[q.other])); } }
        if (k === G) { const init = () => { p.reset(x + 0.5, y + 0.001, 1); p.grounded = true; };
          for (const d of [L, Rr]) { play(a, init, t => d, 2.6, 0.02); play(a, init, t => ({ ...d, up: 1 }), 2.6, 0.02); play(a, init, t => t < 0.22 ? d : H0, 2.6, 0.02);
            for (const hold of [9, 0.13, 0.05]) for (const up of [0, 1]) play(a, init, t => ({ ...d, jump: t < hold, up }));
            for (const delay of [0.14, 0.26]) play(a, init, t => ({ jump: 1, up: 1, ...(t > delay ? d : H0) }));
            play(a, init, t => ({ jump: t < 0.3, ...(t < 0.25 ? d : (d === L ? Rr : L)) })); }
          play(a, init, t => ({ jump: 1, up: 1 })); play(a, init, t => ({ jump: t < 0.1, up: 1 }));
          if (r.oneWay(x, y) && !solid(x, y - 1)) for (const d of [H0, L, Rr]) play(a, init, t => ({ down: t < 0.2, jump: t > 0.05 && t < 0.2, ...(t > 0.25 ? d : H0) }));
          if (wet(x, y)) link(a, key(S, x, y)); }
        else if (k === P) { const c0 = r.climbs.find(q => q.pole && q.x === x && y >= q.y0 - 1 && y <= q.y1); if (!c0) return; const init = () => { p.reset(x + 0.5, y, 1); p.mode = 'climb'; p.climb = c0; };
          for (const ny of [y - 1, y + 1]) if (ny >= c0.y0 - 1 && ny <= c0.y1 && !p.blocked(x + 0.5, ny, LOW)) link(a, key(P, x, ny));
          if (y === c0.y0 - 1 || sup(x, y)) { if (sup(x, y) && fits(x, y)) link(a, key(G, x, y)); }
          for (const d of [L, Rr]) { play(a, init, t => d, 2.6, 0.3); play(a, init, t => ({ ...d, up: 1 }), 2.6, 0.3); for (const hold of [9, 0.1]) for (const up of [0, 1, 2]) play(a, init, t => ({ ...d, jump: t < hold, up: up === 2 || (up && t > 0.3) }), 3.2, 0.3); }
          play(a, init, t => ({ jump: t < 0.5, up: t > 0.3 }), 3.2, 0.3); play(a, init, t => ({ down: 1, jump: t < 0.1 }), 3.2, 0.3); play(a, init, t => ({ down: 1 }), 3.2, 0.3); }
        else { for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (wet(x + dx, y + dy) && fits(x + dx, y + dy)) link(a, key(S, x + dx, y + dy));
          if (sup(x, y) && !wet(x, y + 1)) link(a, key(G, x, y));
          if (!wet(x, y + 1) && !solid(x, y + 1)) { const surf = r.surfaceAbove(x + 0.5, y + 0.3); if (surf == null) return; const init = () => { p.reset(x + 0.5, surf - 0.62 * K, 1); p.mode = 'swim'; p.crawl = true; p.hh = LOW; };
            for (const d of [L, Rr]) { play(a, init, t => d, 2.0, 0.25); for (const up of [0, 1]) play(a, init, t => ({ ...d, up, jump: t > 0.08 }), 3.2, 0.25); play(a, init, t => ({ up: 1, jump: t > 0.08, ...(t > 0.3 ? d : H0) }), 3.2, 0.25); }
            play(a, init, t => ({ up: 1, jump: t > 0.08 }), 3.2, 0.25); } } };
      const exits = r.pipes.filter(q => q.k === 'exit'), starts = exits.map(q => arrive(q));
      const targets = r.objects.filter(o => ['bench', 'grant', 'token', 'npc', 'item', 'cache'].includes(o.k));
      const at = o => { for (const dx of [0, 1, -1]) if (sup(o.x + dx, o.y) && fits(o.x + dx, o.y)) return key(G, o.x + dx, o.y); return null; }, objAt = targets.map(at);
      for (const s0 of objAt) if (s0 != null && !done.has(s0)) { done.add(s0); queue.push(s0); }
      let nExp = 0; for (let h = 0; h < queue.length && h < 9000; h++) { expand(queue[h]); nExp = h + 1; }
      const closure = s0 => { const seen = new Set(), st = []; if (s0 != null) { seen.add(s0); st.push(s0); } while (st.length) { const a = st.pop(); for (const b of edges.get(a) || []) if (!seen.has(b)) { seen.add(b); st.push(b); } } const got = new Set(), cells = new Set(); for (const a of seen) { for (const m of mouthsFrom.get(a) || []) got.add(m); cells.add(a % N); } return { seen, got, cells }; };
      // ---- what each exit can get to ----
      const fails = [];
      exits.forEach((q, i) => { const { got, cells } = closure(starts[i]);
        exits.forEach((b, j) => { if (j !== i && !got.has(r.pipes.indexOf(b))) fails.push({ from: i, cells, goal: [b.x, b.y], what: 'exit ' + b.to }); });
        for (const o of targets) { let ok = false; for (let dx = -1; dx <= 1 && !ok; dx++) for (let dy = -1; dy <= 1 && !ok; dy++) if (cells.has((o.y + dy) * W + o.x + dx)) ok = true; if (!ok) fails.push({ from: i, cells, goal: [o.x, o.y], what: o.k }); }
        if (starts[i] == null) fails.push({ from: i, cells, goal: null, what: 'no arrival' }); });
      // the way back out: from each thing placed in the room, every exit
      targets.forEach((o, k) => { if (objAt[k] == null) return; const { got, cells } = closure(objAt[k]); exits.forEach(b => { if (!got.has(r.pipes.indexOf(b))) fails.push({ name: o.k, cells, goal: [b.x, b.y], what: 'exit ' + b.to }); }); });
      // traps: a resting place the rat can get to and never leave
      if (!fails.length && exits.length) { const rev = new Map(); for (const [a, bs] of edges) for (const b of bs) { let s2 = rev.get(b); if (!s2) rev.set(b, s2 = []); s2.push(a); } const ok = new Set(), st = []; for (const a of mouthsFrom.keys()) { ok.add(a); st.push(a); } while (st.length) { const b = st.pop(); for (const a of rev.get(b) || []) if (!ok.has(a)) { ok.add(a); st.push(a); } }
        const reach = new Set(); for (const s0 of [...starts, ...objAt]) for (const a of closure(s0).seen) reach.add(a);
        for (let h = 0; h < nExp; h++) { const a = queue[h]; if (ok.has(a) || !reach.has(a)) continue; const c = a % N, { cells } = closure(a); let best = exits[0], bd = 1e9; for (const b of exits) { const d = Math.abs(b.x - c % W) + Math.abs(b.y - ((c / W) | 0)); if (d < bd) { bd = d; best = b; } } fails.push({ name: 'trap@' + (c % W) + ',' + ((c / W) | 0), cells, goal: [best.x, best.y], what: 'exit ' + best.to }); break; } }
      result = { id, iter, states: done.size, fails: fails.map(f => `${f.name || exits[f.from].to}>${f.what}`), added, log }; log.push(done.size + ' states; starts ' + starts.map(s => s == null ? 'null' : [Math.floor(s / N), s % N % W, (s % N / W) | 0].join('/')).join(' ') + '; ' + fails.map(f => `${f.name || exits[f.from].to}>${f.what}(${f.cells.size})`).join(' '));
      if (fails.length) { const f = fails[0], rows = []; for (let y = H - 1; y >= 0; y--) { let line = ''; for (let x = 0; x < W; x++) { const c = y * W + x; line += r.pipes.some(q => q.x === x && q.y === y) ? 'O' : solid(x, y) ? '#' : f.cells.has(c) ? (r.feat[c] & 1 ? '!' : '+') : r.feat[c] & 1 ? '|' : r.feat[c] & 2 ? '-' : r.grid[c] === 7 ? '=' : wet(x, y) ? '~' : ' '; } rows.push(String(y).padStart(3) + line); } result.map = rows.join('\n'); }
      if (!fails.length || iter === 11) break;
      // ---- repair: an open path from what the first failing exit reaches to its goal, hung with poles ----
      const f = fails.find(q => q.goal && q.cells.size) || fails[0]; if (!f.goal || !f.cells.size) break;
      const prev = new Int32Array(N).fill(-2), q = []; for (const c of f.cells) { prev[c] = -1; q.push(c); } const goal = f.goal[1] * W + f.goal[0]; let found = -1;
      for (let h = 0; h < q.length && found < 0; h++) { const c = q[h], x = c % W, y = (c / W) | 0; for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0], [0, -1]]) { const nx = x + dx, ny = y + dy; if (nx < 1 || ny < 1 || nx >= W - 1 || ny >= H - 1 || solid(nx, ny)) continue; const n = ny * W + nx; if (prev[n] !== -2) continue; prev[n] = c; q.push(n); if (Math.abs(nx - f.goal[0]) + Math.abs(ny - f.goal[1]) <= (n === goal ? 0 : 1) && (n === goal || solid(f.goal[0], f.goal[1]))) { found = n; break; } if (n === goal) { found = n; break; } } }
      if (found < 0) break; const path = []; for (let c = found; c !== -1; c = prev[c]) path.push(c); path.reverse();
      let n = 0; for (let i = 0; i + 1 < path.length; i++) { const a = path[i], b = path[i + 1], ax = a % W, ay = (a / W) | 0, bx = b % W, by = (b / W) | 0;
        if (ax === bx) { for (const yy of [ay, by]) if (!(r.feat[yy * W + ax] & 1)) { added.vp.push([ax, yy, yy]); data.vp.push([ax, yy, yy]); r.feat[yy * W + ax] |= 1; n++; } }
        else for (const c of [[ax, ay], [bx, by]]) if (!sup(c[0], c[1]) && !(r.feat[c[1] * W + c[0]] & 3) && !wet(c[0], c[1])) { added.hp.push([c[1], c[0], c[0]]); data.hp.push([c[1], c[0], c[0]]); r.feat[c[1] * W + c[0]] |= 2; n++; } }
      if (!n) { // the path is already furnished and still fails: plant a pole up the last column anyway
        break; }
      // merge the single tiles of pole into runs so the next pass climbs them as one
      { const F = new Uint8Array(N); for (const [x, y0, y1] of data.vp) for (let y = y0; y <= y1; y++) F[y * W + x] |= 1; for (const [y, x0, x1] of data.hp) for (let x = x0; x <= x1; x++) F[y * W + x] |= 2;
        const vp = [], hp = []; for (let x = 0; x < W; x++) for (let y = 0; y < H; y++) if (F[y * W + x] & 1) { let y1 = y; while (y1 + 1 < H && F[(y1 + 1) * W + x] & 1) y1++; vp.push([x, y, y1]); y = y1; }
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if ((F[y * W + x] & 3) === 2) { let x1 = x; while (x1 + 1 < W && (F[y * W + x1 + 1] & 3) === 2) x1++; hp.push([y, x, x1]); x = x1; } data.vp = vp; data.hp = hp; }
    }
    out.push(result);
  }
  return out;
}
