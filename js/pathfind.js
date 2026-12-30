// Click to walk (Dave, 1 Dec: click a place to walk to, avoiding walls, furniture and banisters
// inside buildings). A 0.25 m grid per walking level (the ground, with the buildings' ground floors;
// each upper storey), with the obstacles the walker meets (js/nav.js) marked as blocked after growing
// them by the walker's radius; staircases link the levels; A* finds a route, which is then
// straightened where the line of sight is clear. Closed doors are not obstacles here: the walker opens
// them on its way. Built once per scene (well under a second for the park).

const CELL = 0.2, CLEAR = 0.27;         // grid cell; clearance (walker radius 0.25 + 2 cm): a 0.75 m doorway keeps a free strip ≥ one cell
const STEP = 0.45, HEAD = 1.75;

export class Planner {
  #search = 0; #marks = []; #heap = new Heap();
  constructor(nav, bounds) {
    this.nav = nav;
    const [[bx0, , bz0], [bx1, , bz1]] = bounds;
    this.x0 = bx0 - 1; this.z0 = bz0 - 1;
    this.W = Math.ceil((bx1 - bx0 + 2) / CELL); this.H = Math.ceil((bz1 - bz0 + 2) / CELL);
    // levels: the ground (feet ≈ 0–0.15) and each upper floor height found in the buildings
    const ys = new Set();
    for (const z of nav.zones) for (const s of z.surfaces) if (!s.ramp && s.y > 1) ys.add(+s.y.toFixed(2));
    for (const l of nav.ledges || []) if (!l.ramp && l.y > 1) ys.add(+l.y.toFixed(2));          // (the castle's wall-walk)
    this.levels = [0.1, ...[...ys].sort((a, b) => a - b)];
    this.grids = this.levels.map((feet, L) => this.#build(feet, L));
    // the paths (ground level): cells well inside a path's edges, so a route on the paths stays on them
    this.onPath = new Uint8Array(this.N);
    for (const p of nav.paths) {
      const r = Math.max(0.3, p.width / 2 - 0.15);
      for (let k = 0; k < p.pts.length - 1; k++) {
        const a = p.pts[k], b = p.pts[k + 1];
        const i0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - r - this.x0) / CELL)), i1 = Math.min(this.W - 1, Math.floor((Math.max(a[0], b[0]) + r - this.x0) / CELL));
        const j0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - r - this.z0) / CELL)), j1 = Math.min(this.H - 1, Math.floor((Math.max(a[1], b[1]) + r - this.z0) / CELL));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const x = this.x0 + (i + 0.5) * CELL, z = this.z0 + (j + 0.5) * CELL;
          if (segDist(x, z, a, b) < r) this.onPath[j * this.W + i] = 1;
        }
      }
    }
    this.links = [];                    // [nodeA, nodeB, cost]: the stairs
    for (const z of nav.zones) {
      for (const s of z.surfaces) {
        if (!s.ramp) continue;
        const r = s.ramp, la = this.#levelOf(r.y0), lb = this.#levelOf(r.y1);
        if (la < 0 || lb < 0 || la === lb) continue;
        // join the flight on its first tread (low enough to step onto from the front or the side: a
        // cramped hall may leave no room to stand square at the foot)
        const bot = r.entry ? nav.toWorld(z, r.entry[0], r.entry[1]) : nav.toWorld(z, r.from[0] + r.dir[0] * 0.2, r.from[1] + r.dir[1] * 0.2);   // (winders: on the first, from the side it faces)
        const top = nav.toWorld(z, r.from[0] + r.dir[0] * (r.run + 0.45), r.from[1] + r.dir[1] * (r.run + 0.45));
        const a = this.#free(la, bot[0], bot[1]), b = this.#free(lb, top[0], top[1]);
        // winders: climb them before turning up the flight (straight from the first winder to the top
        // cut across the turn into the banister; Dave, 3 Dec)
        const via = r.via ? nav.toWorld(z, r.via[0], r.via[1]) : null;
        if (a !== null && b !== null) this.links.push([la * this.N + a, lb * this.N + b, r.run + 1, { bot, top, via }]);
      }
    }
    // outdoor stairs (raised ledges with a ramp, in world coordinates; `from` is the middle of the tread)
    for (const l of nav.ledges || []) {
      if (!l.ramp || l.spiral) continue;
      const r = l.ramp, la = this.#levelOf(r.y0), lb = this.#levelOf(r.y1);
      if (la < 0 || lb < 0 || la === lb) continue;
      const bot = [r.from[0] - r.dir[0] * 0.3, r.from[1] - r.dir[1] * 0.3], top = [r.from[0] + r.dir[0] * (r.run + 0.45), r.from[1] + r.dir[1] * (r.run + 0.45)];
      const a = this.#free(la, bot[0], bot[1]), b = this.#free(lb, top[0], top[1]);
      if (a !== null && b !== null) this.links.push([la * this.N + a, lb * this.N + b, r.run + 1, { bot, top }]);
    }
    // spiral stairs (the castle's towers, packages/castle-shell spiralStair): up by way of every tread
    for (const sp of nav.spirals || []) {
      const la = this.#levelOf(sp.y0), lb = this.#levelOf(sp.y1);
      if (la < 0 || lb < 0 || la === lb) continue;
      const a = this.#free(la, sp.bot[0], sp.bot[1]), b = this.#free(lb, sp.top[0], sp.top[1]);
      if (a !== null && b !== null) this.links.push([la * this.N + a, lb * this.N + b, sp.run, { bot: sp.bot, top: sp.top, via: sp.path, many: true }]);
      else console.warn('spiral stair not linked', sp.c, a, b);
    }
  }

  get N() { return this.W * this.H; }
  #levelOf(y) { let best = -1, bd = 0.6; this.levels.forEach((f, i) => { const d = Math.abs(f - y); if (d < bd) { bd = d; best = i; } }); return best; }
  cellOf(x, z) { const i = Math.floor((x - this.x0) / CELL), j = Math.floor((z - this.z0) / CELL); return i < 0 || j < 0 || i >= this.W || j >= this.H ? -1 : j * this.W + i; }
  centre(c) { return [this.x0 + (c % this.W + 0.5) * CELL, this.z0 + (Math.floor(c / this.W) + 0.5) * CELL]; }

  /** 1 = free, 0 = blocked or no floor, for one level. */
  #build(feet, L) {
    const nav = this.nav, W = this.W, H = this.H, g = new Uint8Array(W * H);
    const mark = (x0, z0, x1, z1, test) => {          // block cells in a world box for which test(x, z) is true
      const i0 = Math.max(0, Math.floor((x0 - this.x0) / CELL)), i1 = Math.min(W - 1, Math.floor((x1 - this.x0) / CELL));
      const j0 = Math.max(0, Math.floor((z0 - this.z0) / CELL)), j1 = Math.min(H - 1, Math.floor((z1 - this.z0) / CELL));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = this.x0 + (i + 0.5) * CELL, z = this.z0 + (j + 0.5) * CELL;
        if (test(x, z)) g[j * W + i] = 0;
      }
    };
    if (L === 0) {
      g.fill(1);
      for (const c of nav.circles) mark(c.x - c.r - CLEAR, c.z - c.r - CLEAR, c.x + c.r + CLEAR, c.z + c.r + CLEAR, (x, z) => Math.hypot(x - c.x, z - c.z) < c.r + CLEAR);
      for (const c of nav.capsules) {
        const r = c.r + CLEAR;
        mark(Math.min(c.a[0], c.b[0]) - r, Math.min(c.a[1], c.b[1]) - r, Math.max(c.a[0], c.b[0]) + r, Math.max(c.a[1], c.b[1]) + r, (x, z) => segDist(x, z, c.a, c.b) < r);
      }
      for (const p of nav.polys) {
        const [x0, z0, x1, z1] = p.bbox;
        mark(x0 - CLEAR, z0 - CLEAR, x1 + CLEAR, z1 + CLEAR, (x, z) => polyNear(x, z, p.pts, CLEAR));
      }
      // not where a raised ledge stands solid on the ground (a stair's flight or landing; a walk over a
      // gate is open beneath)
      for (const l of nav.ledges || []) {
        if (!l.ramp && !l.solid) continue;
        const [x0, z0, x1, z1] = l.bbox;
        mark(x0 - CLEAR, z0 - CLEAR, x1 + CLEAR, z1 + CLEAR, (x, z) => polyNear(x, z, l.pts, CLEAR) && nav.support(x, z, 100) > STEP);
      }
    } else {
      // raised ledges at this level (the wall-walk, a stair's landing)
      for (const l of nav.ledges || []) {
        const [x0, z0, x1, z1] = l.bbox;
        const i0 = Math.max(0, Math.floor((x0 - this.x0) / CELL)), i1 = Math.min(W - 1, Math.floor((x1 - this.x0) / CELL));
        const j0 = Math.max(0, Math.floor((z0 - this.z0) / CELL)), j1 = Math.min(H - 1, Math.floor((z1 - this.z0) / CELL));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const x = this.x0 + (i + 0.5) * CELL, z = this.z0 + (j + 0.5) * CELL;
          if (Math.abs(nav.support(x, z, feet + 0.05) - feet) < 0.06) g[j * W + i] = 1;
        }
      }
      // only where an upper floor is (not over stairwells)
      for (const zn of nav.zones) {
        const cs = [[0, 0], [zn.size[0], 0], [0, zn.size[1]], [zn.size[0], zn.size[1]]].map(([a, b]) => nav.toWorld(zn, a, b));
        const xs = cs.map((c) => c[0]), zs = cs.map((c) => c[1]);
        const i0 = Math.max(0, Math.floor((Math.min(...xs) - this.x0) / CELL)), i1 = Math.min(W - 1, Math.floor((Math.max(...xs) - this.x0) / CELL));
        const j0 = Math.max(0, Math.floor((Math.min(...zs) - this.z0) / CELL)), j1 = Math.min(H - 1, Math.floor((Math.max(...zs) - this.z0) / CELL));
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const x = this.x0 + (i + 0.5) * CELL, z = this.z0 + (j + 0.5) * CELL;
          if (Math.abs(nav.support(x, z, feet + 0.05) - feet) < 0.06) g[j * W + i] = 1;
        }
      }
    }
    // walls by height (js/nav.js walls: the wall-walk's merlons and parapets, a stair's sides) in this level's band
    for (const w of nav.walls || []) {
      if (w.y1 <= feet + STEP || w.y0 >= feet + HEAD) continue;
      const r = w.r + CLEAR;
      mark(Math.min(w.a[0], w.b[0]) - r, Math.min(w.a[1], w.b[1]) - r, Math.max(w.a[0], w.b[0]) + r, Math.max(w.a[1], w.b[1]) + r, (x, z) => segDist(x, z, w.a, w.b) < r);
    }
    // the buildings' blockers that reach this level's walking band
    for (const zn of nav.zones) {
      for (const b of zn.blockers) {
        if (b.max[1] <= feet + STEP || b.min[1] >= feet + HEAD) continue;
        const cs = [[b.min[0], b.min[2]], [b.max[0], b.min[2]], [b.min[0], b.max[2]], [b.max[0], b.max[2]]].map(([a, c]) => nav.toWorld(zn, a, c));
        const xs = cs.map((c) => c[0]), zs = cs.map((c) => c[1]);
        mark(Math.min(...xs) - CLEAR, Math.min(...zs) - CLEAR, Math.max(...xs) + CLEAR, Math.max(...zs) + CLEAR, (x, z) => {
          const dx = x - zn.at[0], dz = z - zn.at[1], lx = zn.c * dx - zn.s * dz, lz = zn.s * dx + zn.c * dz;   // (toLocal, with no list made for each cell)
          const cx = Math.max(b.min[0], Math.min(lx, b.max[0])), cz = Math.max(b.min[2], Math.min(lz, b.max[2]));
          return Math.hypot(lx - cx, lz - cz) < CLEAR;
        });
      }
    }
    return g;
  }

  /** The nearest free cell to (x, z) on level L, within 2 m; or null. */
  #free(L, x, z) {
    const g = this.grids[L], c0 = this.cellOf(x, z);
    if (c0 < 0) return null;
    if (g[c0]) return c0;
    const i0 = c0 % this.W, j0 = Math.floor(c0 / this.W);
    for (let r = 1; r <= 8; r++) {
      let best = null, bd = Infinity;
      for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
        if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
        const i = i0 + di, j = j0 + dj;
        if (i < 0 || j < 0 || i >= this.W || j >= this.H || !g[j * this.W + i]) continue;
        const d = di * di + dj * dj; if (d < bd) { bd = d; best = j * this.W + i; }
      }
      if (best !== null) return best;
    }
    return null;
  }

  levelAt(y) { return Math.max(0, this.#levelOf(y)); }

  /** Cells (node ids) blocked now by closed doors (Dave: through open doors, not closed ones). */
  #doorBlocks() {
    const out = new Set(), nav = this.nav;
    for (const zn of nav.zones) {
      if (!zn.dynamic) continue;
      for (const b of zn.dynamic()) {
        this.levels.forEach((feet, L) => {
          if (b.max[1] <= feet + STEP || b.min[1] >= feet + HEAD) return;
          const cs = [[b.min[0], b.min[2]], [b.max[0], b.min[2]], [b.min[0], b.max[2]], [b.max[0], b.max[2]]].map(([a, c]) => nav.toWorld(zn, a, c));
          const xs = cs.map((c) => c[0]), zs = cs.map((c) => c[1]);
          for (let x = Math.min(...xs) - CLEAR; x <= Math.max(...xs) + CLEAR; x += CELL / 2) {
            for (let z = Math.min(...zs) - CLEAR; z <= Math.max(...zs) + CLEAR; z += CELL / 2) {
              const [lx, lz] = nav.toLocal(zn, x, z);
              const cx = Math.max(b.min[0], Math.min(lx, b.max[0])), cz = Math.max(b.min[2], Math.min(lz, b.max[2]));
              if (Math.hypot(lx - cx, lz - cz) >= CLEAR * 0.8) continue;
              const c = this.cellOf(x, z); if (c >= 0) out.add(L * this.N + c);
            }
          }
        });
      }
    }
    return out;
  }

  /**
   * Route from (x, y, z) to (x, y, z): [{ x, z, level }…], or null. Closed doors block it unless
   * opts.throughDoors (used to tell "a closed door is in the way" from "no way at all").
   * opts.obstacles: what moves but is always in the way, [{ y, pts: [[x, z]…] }] in the world (Dave,
   * 4 Dec: people coming into the meeting room walked through the open door's leaf and the chairs);
   * not near the start or the end, so that nobody is shut in where they stand or kept from their chair.
   */
  route(from, to, opts = {}) {
    const doors = opts.throughDoors ? new Set() : this.#doorBlocks();
    const La = this.levelAt(from[1]), Lb = this.levelAt(to[1]);
    const a = this.#free(La, from[0], from[2]), b = this.#free(Lb, to[0], to[2]);
    if (a === null || b === null) return null;
    // the obstacles, for straightening the route (a line through free cells cut their corners); not by the start or end
    const polys = Object.assign([], { from, to });
    for (const ob of opts.obstacles || []) {
      // ob.r: how far round it to keep (a door's leaf is thin, and people brush past it: its full
      // clearance shut the doorway it stands in)
      const L = this.levelAt(ob.y + 0.1), r = ob.r ?? CLEAR * 0.85, xs = ob.pts.map((p) => p[0]), zs = ob.pts.map((p) => p[1]);
      polys.push({ L, r, pts: ob.pts });
      for (let x = Math.min(...xs) - r - CELL; x <= Math.max(...xs) + r + CELL; x += CELL / 2) {
        for (let z = Math.min(...zs) - r - CELL; z <= Math.max(...zs) + r + CELL; z += CELL / 2) {
          const c = this.cellOf(x, z);
          if (c < 0 || (L === La && c === a) || (L === Lb && c === b)) continue;
          const [cx, cz] = this.centre(c);
          // the cells round the start and the end stay open (the place to pull a chair out from may
          // be against the chair behind it)
          if ((L === La && Math.hypot(cx - from[0], cz - from[2]) < 0.4) || (L === Lb && Math.hypot(cx - to[0], cz - to[2]) < 0.3)) continue;
          if (polyNear(cx, cz, ob.pts, r)) doors.add(L * this.N + c);
        }
      }
    }
    const N = this.N, start = La * N + a, goal = Lb * N + b;
    // starting on a path (Dave): keep to the paths as long as possible; leaving them costs six times
    // as much, so the route leaves them only for the last stretch to a target off the paths
    const keepToPaths = La === 0 && this.onPath[a] && !opts.maxCost;    // (opts.maxCost: how far sound goes, not a walk)
    const offPath = keepToPaths ? 6 : 1;
    const [gx, gz] = this.centre(b);
    // the cost to each cell and the one before it, in arrays kept for the next search, which while somebody talks may be every two seconds
    const search = ++this.#search, heap = this.#heap; heap.n = 0;
    const at = (L) => (this.#marks[L] ??= { by: new Uint32Array(N), cost: new Float64Array(N), from: new Int32Array(N) });
    { const k = at(La); k.by[a] = search; k.cost[a] = 0; k.from[a] = -1; }
    const h = (n) => Math.hypot(this.x0 + ((n % N) % this.W + 0.5) * CELL - gx, this.z0 + (Math.floor((n % N) / this.W) + 0.5) * CELL - gz) + Math.abs(Math.floor(n / N) - Lb) * 3;
    heap.push(start, h(start));
    const linksFrom = new Map(), linkVia = new Map();
    // (a spiral's: every tread, in order up and the other way down)
    for (const [p, q, , m] of this.links) if (m.via) { linkVia.set(`${p}>${q}`, m.many ? m.via : [m.via]); linkVia.set(`${q}>${p}`, m.many ? [...m.via].reverse() : [m.via]); }
    for (const [p, q, c] of this.links) { if (!linksFrom.has(p)) linksFrom.set(p, []); if (!linksFrom.has(q)) linksFrom.set(q, []); linksFrom.get(p).push([q, c]); linksFrom.get(q).push([p, c]); }
    const D = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
    let found = false, pops = 0;
    while (heap.n) {
      const n = heap.pop();
      if (n === goal) { found = true; break; }
      if (++pops > 400000) break;
      const L = Math.floor(n / N), c = n % N, g = this.grids[L], i = c % this.W, j = Math.floor(c / this.W), gn = at(L).cost[c];
      if (opts.maxCost && gn > opts.maxCost) continue;
      const step = (m, cost) => {
        const t = gn + cost, k = at(Math.floor(m / N)), q = m % N;
        if (k.by[q] !== search || t < k.cost[q]) { k.by[q] = search; k.cost[q] = t; k.from[q] = n; heap.push(m, t + h(m)); }
      };
      for (const [di, dj, cost] of D) {
        const ii = i + di, jj = j + dj;
        if (ii < 0 || jj < 0 || ii >= this.W || jj >= this.H) continue;
        const cc = jj * this.W + ii;
        if (!g[cc] || doors.has(L * N + cc)) continue;
        if (di && dj && (!g[j * this.W + ii] || !g[jj * this.W + i])) continue;   // no corner cutting
        step(L * N + cc, cost * CELL * (L === 0 && !this.onPath[cc] ? offPath : 1));
      }
      for (const [m, cost] of linksFrom.get(n) || []) step(m, cost);
    }
    if (!found) return null;
    const nodes = [];
    for (let n = goal; n >= 0; n = at(Math.floor(n / N)).from[n % N]) nodes.push(n);
    nodes.reverse();
    // waypoints: keep level changes (the stairs) and straighten the rest by line of sight
    const pts = nodes.map((n) => { const [x, z] = this.centre(n % N); return { x, z, level: Math.floor(n / N) }; });
    // end exactly where asked if there is room to stand there; otherwise at the nearest spot that has
    const tc = this.cellOf(to[0], to[2]);
    if (tc >= 0 && this.grids[Lb][tc]) pts[pts.length - 1] = { x: to[0], z: to[2], level: Lb };
    // runs on one level, each straightened; between runs the walker climbs the stairs in a line
    const out = [];
    let r0 = 0;
    for (let k = 1; k <= pts.length; k++) {
      if (k < pts.length && pts[k].level === pts[r0].level) continue;
      const run = pts.slice(r0, k);
      // on the paths part of a route keeping to them, straighten only along them; the stretch after the
      // last point on a path (to a target off them) is straightened freely
      let lastOn = -1;
      if (keepToPaths && run[0].level === 0) run.forEach((q, n) => { const c = this.cellOf(q.x, q.z); if (c >= 0 && this.onPath[c]) lastOn = n; });
      let i = 0; out.push(run[0]);
      while (i < run.length - 1) {
        const onPaths = i < lastOn;
        let m = onPaths ? lastOn : run.length - 1;
        while (m > i + 1 && !this.#clear(run[i], run[m], onPaths, doors, polys)) m--;
        out.push(run[m]); i = m;
      }
      // across a link with a turn in it, by way of the turn
      const via = k < pts.length && linkVia.get(`${nodes[k - 1]}>${nodes[k]}`);
      if (via) for (const v of via) out.push({ x: v[0], z: v[1], level: pts[k - 1].level });
      r0 = k;
    }
    return out;
  }

  /** Straight from p to q free of obstacles (and, if onPaths, without leaving the paths)? */
  #clear(p, q, onPaths = false, doors = null, polys = null) {
    const g = this.grids[p.level], n = Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) / (CELL * 0.5)), base = p.level * this.N;
    const near = polys?.filter((o) => o.L === p.level);
    for (let s = 0; s <= n; s++) {
      const x = p.x + (q.x - p.x) * s / n, z = p.z + (q.z - p.z) * s / n, c = this.cellOf(x, z);
      if (c < 0 || !g[c] || (onPaths && !this.onPath[c]) || (doors && doors.has(base + c))) return false;
      if (s > 0 && s < n && near?.length && Math.hypot(x - polys.from[0], z - polys.from[2]) >= 0.4 && Math.hypot(x - polys.to[0], z - polys.to[2]) >= 0.3
        && near.some((o) => polyNear(x, z, o.pts, o.r))) return false;
    }
    return true;
  }
}

function segDist(px, pz, a, b) {
  const ux = b[0] - a[0], uz = b[1] - a[1], l2 = ux * ux + uz * uz || 1;
  const t = Math.max(0, Math.min(1, ((px - a[0]) * ux + (pz - a[1]) * uz) / l2));
  return Math.hypot(px - (a[0] + ux * t), pz - (a[1] + uz * t));
}
function polyNear(x, z, pts, r) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const p = pts[i], q = pts[j], xi = p[0], zi = p[1], xj = q[0], zj = q[1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  if (inside) return true;
  for (let i = 0; i < pts.length; i++) if (segDist(x, z, pts[i], pts[(i + 1) % pts.length]) < r) return true;
  return false;
}

class Heap {
  constructor() { this.k = new Int32Array(1 << 14); this.v = new Float64Array(1 << 14); this.n = 0; }
  push(key, val) {
    if (this.n === this.k.length) { const k = new Int32Array(2 * this.n), v = new Float64Array(2 * this.n); k.set(this.k); v.set(this.v); this.k = k; this.v = v; }
    const k = this.k, v = this.v; let i = this.n++;
    while (i > 0) { const p = (i - 1) >> 1; if (v[p] <= val) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop() {
    const k = this.k, v = this.v, top = k[0], n = --this.n, lk = k[n], lv = v[n]; let i = 0;
    for (;;) {
      let m = 2 * i + 1; if (m >= n) break;
      if (m + 1 < n && v[m + 1] < v[m]) m++;
      if (v[m] >= lv) break;
      k[i] = k[m]; v[i] = v[m]; i = m;
    }
    k[i] = lk; v[i] = lv;
    return top;
  }
}
