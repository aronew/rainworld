// A room: collision grid decoded from the world file, plus the state of its seals, breakables and lever gates.
import { unrle } from './util.js';
export const AIR = 0, SOLID = 1, SPIKE = 2, ANCHOR = 3, SEAL = 4, BREAK = 5, LEVERGATE = 6, PLAT = 7, KDOOR = 8;
export const VPOLE = 1, HPOLE = 2;
const CH = { '#': SOLID, 'x': SPIKE, 'o': ANCHOR, 'S': SEAL, 'b': BREAK, '|': LEVERGATE, '=': PLAT, 'K': KDOOR };

export class Room {
  constructor(id, data, world, save) {
    this.id = id; this.data = data; this.world = world; this.zone = data.zone; this.w = data.w; this.h = data.h;
    const W = this.w, H = this.h; this.grid = new Uint8Array(W * H);
    data.rows.forEach((enc, r) => { const row = unrle(enc), y = H - 1 - r; for (let x = 0; x < W; x++) this.grid[y * W + x] = CH[row[x]] || AIR; });
    this.base = this.grid.slice();                       // the grid as authored (art is painted from this)
    this.water = new Uint8Array(W * H); this.pools = data.water || [];
    for (const p of this.pools) for (const [y, x0, x1] of p.rows) for (let x = x0; x <= x1; x++) this.water[y * W + x] = 1;
    this.noSlide = new Set(); for (const [x, y0, y1, s] of data.noSlide || []) for (let y = y0; y <= y1; y++) this.noSlide.add((y * W + x) * 2 + (s > 0 ? 1 : 0));
    // poles: vertical ones are climbed, horizontal ones are walked along like a wire (and dropped through)
    this.feat = new Uint8Array(W * H); for (const [x, y0, y1] of data.vp || []) for (let y = y0; y <= y1; y++) this.feat[y * W + x] |= VPOLE; for (const [y, x0, x1] of data.hp || []) for (let x = x0; x <= x1; x++) this.feat[y * W + x] |= HPOLE;
    this.back = null; if (data.back) { this.back = new Uint8Array(W * H); data.back.forEach((enc, r) => { const row = unrle(enc), y = H - 1 - r; for (let x = 0; x < W; x++) if (row[x] === '.') this.back[y * W + x] = 1; }); }
    this.climbs = [...(data.climbs || []), ...(data.vp || []).map(([x, y0, y1]) => ({ x, y0, y1, type: 'hang', pole: true }))]; this.gates = data.gates || []; this.objects = data.objects;
    this.pipes = data.pipes || []; this.dens = data.dens || []; this.kind = data.kind || 'room'; this.level = data.level || 0;
    this.anchors = []; for (let k = 0; k < W * H; k++) if (this.grid[k] === ANCHOR) this.anchors.push({ x: (k % W) + 0.5, y: ((k / W) | 0) + 0.5 });
    for (const o of this.objects) if (o.k === 'hook' && !this.anchors.some(a => Math.abs(a.x - o.x - 0.5) < 1 && Math.abs(a.y - o.y - 0.5) < 1)) this.anchors.push({ x: o.x + 0.5, y: o.y + 0.5 });
    this.groups = this._groups(save);
  }
  // connected groups of seal / breakable / lever-gate cells, each tied to the gate or object that opens it
  _groups(save) {
    const W = this.w, H = this.h, seen = new Uint8Array(W * H), out = [];
    const nearestGate = (cx, cy, pred) => { let best = null, bd = 1e9; for (const g of this.gates) { if (!pred(g)) continue; const d = Math.abs(g.x - cx) + Math.abs(g.y - cy); if (d < bd) { bd = d; best = g; } } return best; };
    for (let k0 = 0; k0 < W * H; k0++) { const t = this.grid[k0]; if (seen[k0] || (t !== SEAL && t !== BREAK && t !== LEVERGATE && t !== KDOOR)) continue;
      const cells = [], q = [k0]; seen[k0] = 1; let sx = 0, sy = 0;
      for (let i = 0; i < q.length; i++) { const k = q[i], x = k % W, y = (k / W) | 0; cells.push(k); sx += x; sy += y; for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; const n = ny * W + nx; if (!seen[n] && this.grid[n] === t) { seen[n] = 1; q.push(n); } } }
      const cx = sx / cells.length, cy = sy / cells.length; const g = { type: t, cells, cx: cx + 0.5, cy: cy + 0.5, open: false, t: 0, hits: 0 };
      if (t === KDOOR) g.key = 'kdoor:' + this.id;
      else if (t === SEAL) { g.gate = nearestGate(cx, cy, x => x.lock && x.lock.length); g.need = g.gate ? g.gate.lock : []; g.key = 'seal:' + this.id + ':' + (g.gate ? g.gate.id : out.length); }
      else if (t === LEVERGATE) { g.gate = nearestGate(cx, cy, x => x.object && x.object.kind === 'lever'); g.key = 'lever:' + (g.gate ? [this.id, g.gate.to].sort().join('|') : this.id + out.length); }
      else { const o = this.objects.find(o => o.k === 'brk' && Math.abs(o.x - cx) < 4 && Math.abs(o.y - cy) < 4); g.maxHits = (o && o.hits) || 1; const gg = o && o.gate ? this.gates.find(x => x.id === o.gate) : null; g.key = gg ? 'brk:' + [this.id, gg.to].sort().join('|') : 'brk:' + this.id + ':' + Math.round(cx) + ',' + Math.round(cy); }
      if (t !== KDOOR && save && save.flags.has(g.key)) this.openGroup(g, true);
      out.push(g); }
    return out;
  }
  openGroup(g, instant) { if (g.open) return; g.open = true; g.t = instant ? 1 : 0; for (const k of g.cells) this.grid[k] = AIR; }
  cell(x, y) { const W = this.w, H = this.h; x = x < 0 ? 0 : x >= W ? W - 1 : x; y = y < 0 ? 0 : y >= H ? H - 1 : y; return this.grid[y * W + x]; }
  solid(x, y) { const c = this.cell(x, y); return c === SOLID || c === SEAL || c === BREAK || c === LEVERGATE || c === KDOOR; }
  // a surface that holds from above only: the top of a ledge tile, or a wire strung through this row
  oneWay(cx, top) { const W = this.w; if (cx < 0 || cx >= W || top < 1 || top >= this.h) return false; return this.grid[(top - 1) * W + cx] === PLAT || (this.feat[top * W + cx] & HPOLE) !== 0; }
  wireAt(cx, cy) { return cx >= 0 && cy >= 0 && cx < this.w && cy < this.h && (this.feat[cy * this.w + cx] & HPOLE) !== 0; }
  baseSolid(x, y) { const W = this.w, H = this.h; if (x < 0 || y < 0 || x >= W || y >= H) { x = x < 0 ? 0 : x >= W ? W - 1 : x; y = y < 0 ? 0 : y >= H ? H - 1 : y; } return this.base[y * W + x] === SOLID; }
  inWater(x, y) { const xi = Math.floor(x), yi = Math.floor(y); return xi >= 0 && yi >= 0 && xi < this.w && yi < this.h && this.water[yi * this.w + xi] === 1; }
  // y of the water surface above a point (top of the highest contiguous water cell), or null
  surfaceAbove(x, y) { let xi = Math.floor(x), yi = Math.floor(y); if (!this.inWater(xi, yi)) return null; while (yi + 1 < this.h && this.water[(yi + 1) * this.w + xi]) yi++; return yi + 1 - 0.18; }
  waterDepthAt(x, y) { let xi = Math.floor(x), yi = Math.floor(y), d = 0; while (yi >= 0 && this.inWater(xi, yi)) { d++; yi--; } return d; }
  slideable(cx, cy, side) { return !this.noSlide.has((cy * this.w + cx) * 2 + (side > 0 ? 1 : 0)); }
  climbAt(x, y) { for (const c of this.climbs) if (Math.abs(x - (c.x + 0.5)) < 0.55 && y >= c.y0 - (c.pole ? 1.0 : 0.3) && y <= c.y1 + 1.1) return c; return null; }
  // the pipe whose mouth the box is in, if the stick is pushed down its throat
  pipeAt(x0, y0, x1, y1, ax, ay) { for (const p of this.pipes) { if (!((p.d[0] && ax === p.d[0]) || (p.d[1] && ay === p.d[1]))) continue; const ox = Math.min(x1, p.x + 1) - Math.max(x0, p.x), oy = Math.min(y1, p.y + 1) - Math.max(y0, p.y); if (p.d[0] ? (oy >= 0.35 && ox > -0.3) : (ox >= 0.35 && oy > -0.3)) return p; } return null; }   // squarely in line with the throat, at its lip or inside
  // tile centres along a pipe, from its mouth outward
  pipePath(p) { const out = []; if (p.k === 'exit') { for (let i = 0; i <= p.n; i++) out.push([p.x + p.d[0] * i + 0.5, p.y + p.d[1] * i + 0.5]); return out; } const a = p.path ? p : this.pipes[p.other], f = a.path; for (let i = 0; i < f.length; i += 2) out.push([f[i] + 0.5, f[i + 1] + 0.5]); return p.path ? out : out.reverse(); }
  gateAtExit(x, y) { // which gate the player left through, given a position outside the room
    const dir = x < 0 ? 'left' : x >= this.w ? 'right' : y < 0 ? 'bot' : y >= this.h ? 'top' : null; if (!dir) return null;
    let best = null, bd = 1e9; for (const g of this.gates) { if (g.dir !== dir) continue; const d = dir === 'left' || dir === 'right' ? Math.abs(g.y - y) : Math.abs(g.x - x); if (d < bd) { bd = d; best = g; } } return best;
  }
  spawnAt(gate) { // where the rat appears when entering through a gate
    const W = this.w, H = this.h;
    if (gate.dir === 'left') return { x: 1.2, y: this._floor(1, gate.y), face: 1 };
    if (gate.dir === 'right') return { x: W - 1.2, y: this._floor(W - 2, gate.y), face: -1 };
    if (gate.dir === 'top') return { x: gate.x + 0.5, y: H - 2.2, face: 1, vy: -4 };
    if (gate.dir === 'bot') { // carried up out of the hole onto a lip: the nearest one on each side, the rat picks by the direction held
      const lips = {}; let first = 0; for (let d = 0; d < 8; d++) for (const s of [-1, 1]) { if (lips[s]) continue; const x = gate.x + s * (2 + d); for (let y = 1; y < Math.min(H - 2, 12); y++) if (this.solid(x, y - 1) && !this.solid(x, y) && !this.solid(x, y + 1)) { lips[s] = { x: x + 0.5, y, d }; first = first || s; break; } }
      if (first) return { x: lips[first].x, y: lips[first].y, face: first, pop: true, px: gate.x + 0.5, lips };
      return { x: gate.x + 0.5, y: 2, face: 1, vy: 22 }; }
    return { x: gate.x + 0.5, y: this._floor(gate.x, gate.y), face: 1 };
  }
  _floor(x, y) { y = Math.max(1, Math.min(this.h - 2, Math.round(y))); while (y > 0 && !this.solid(x, y - 1)) y--; while (y < this.h - 1 && this.solid(x, y)) y++; return y; }
}
