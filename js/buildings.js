// Procedural buildings from a spec in site.json (PLAN.md S0q; Dave, 1 Dec: several storeys,
// staircases, working doors, furniture, fixtures and fittings). No framework, deterministic.
//
// A building is a rectangle W × D placed at `at` with `yaw`; its local frame has x along the width,
// z along the depth, y up, origin at the corner (0, 0, 0). Storey s has its floor at
// y = GROUND + s · STOREY. Each storey lists rectangular rooms; from those come
//   - exterior walls (brick or render outside, plaster inside) with windows centred on each room's
//     stretch of façade, and exterior doors where a door lies on the boundary;
//   - interior partitions along room edges that are not on the boundary, cut by doors;
//   - floor finishes per room (boards, tiles, carpet), slabs with stair holes, ceilings;
// plus a straight staircase per storey with handrails, railings round the hole above it, a gable
// roof with overhangs (and a chimney), and furniture from a small procedural library.
//
// Output: primitives grouped by material and by visibility group ('scene' for the ground storey,
// 'upper' for the others, 'roof'), one primitive per door leaf (its matrix changes as it swings),
// seats, and a navigation zone (blockers, walkable surfaces, stair ramps) for js/nav.js.

import { composeTRS, multiply } from './mat4.js';
import { rng } from './trees.js';

const GROUND0 = 0.15, STOREY0 = 3.0;
export const GROUND = GROUND0;  // ground-floor level above the outside ground (spec.ground)
export const STOREY = STOREY0;  // floor to floor (spec.storeyHeight)
const SLAB = 0.2;               // upper floor slab thickness
const WALL0 = 0.25, SKIN0 = 0.12; // exterior wall (spec.walls.thickness), of which the outer skin
const PART = 0.1;               // partition thickness
const DOOR_H = 2.1, SILL = 0.9, HEAD = 2.2, SILL_UP = 0.012;
const DEG = Math.PI / 180;

// material → how the renderer shades it (procId 5: patterned, params [pattern, indoor ambient])
export const MATERIALS = {
  brick: { pattern: 1, indoor: 0 }, render: { pattern: 5, indoor: 0 }, roof: { pattern: 2, indoor: 0 },
  stone: { pattern: 5, indoor: 0 }, trim: { pattern: 0, indoor: 0 }, soffit: { pattern: 0, indoor: 0 },
  plaster: { pattern: 5, indoor: 1 }, ceiling: { pattern: 5, indoor: 1 }, wood: { pattern: 3, indoor: 1 }, tiles: { pattern: 4, indoor: 1 },
  carpet: { pattern: 6, indoor: 1 }, ashlar: { pattern: 7, indoor: 1 }, furniture: { pattern: 0, indoor: 1 }, fabric: { pattern: 6, indoor: 1 },
  lamp: { pattern: 0, indoor: 1, emissive: [1.4, 1.15, 0.8] }, glass: { glass: true },
  fire: { pattern: 9, indoor: 1 }, embers: { pattern: 10, indoor: 1 },   // (flames and glowing embers: js/mesh-gpu.js, animated)
  smoke: { pattern: 11, indoor: 1, blend: true }                           // (soft, see-through: blended, drawn last)
};
export const TWO_SIDED = new Set(['roof', 'soffit', 'fire', 'smoke']);

const hex = (h) => [1, 3, 5].map((i) => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const C = Object.fromEntries(Object.entries({
  white: '#f2f0ea', offwhite: '#e8e2d6', cream: '#efe6cf', black: '#1c1c1e', steel: '#9aa0a6', chrome: '#c9cdd2',
  oak: '#a7774a', walnut: '#5e3f2a', pine: '#c9a27a', painted: '#e9e4da', sage: '#8fa38a', navy: '#2e3f5c',
  teal: '#2f6f73', mustard: '#c9962e', terracotta: '#b5654a', leaf: '#3d7a3a', linen: '#e9e1cf', duvet: '#cfd9e6',
  rust: '#8c4a32', grey: '#7a7d80', darkgrey: '#3c3f42', screen: '#0d0f12', board: '#f7f7f4', rugred: '#8a3a32',
  rugblue: '#3a4f7a', book1: '#a23b2a', book2: '#2e5c8a', book3: '#c9a227', book4: '#3f7a4a', book5: '#5b4a7a', copper: '#b87333'
}).map(([k, v]) => [k, hex(v)]));

// ---------------------------------------------------------------- geometry builder
class Builder {
  constructor() { this.groups = new Map(); this.group = 'scene'; }
  arr(mat) {
    const key = `${this.group}|${mat}`;
    if (!this.groups.has(key)) this.groups.set(key, { group: this.group, mat, p: [], n: [], uv: [], c: [], i: [] });
    return this.groups.get(key);
  }
  /** Quad a b c d (counter-clockwise seen from the front), uv per corner. */
  quad(mat, a, b, c, d, col, uv = [[0, 0], [1, 0], [1, 1], [0, 1]]) {
    const g = this.arr(mat);
    const n = norm(cross(sub(b, a), sub(d, a)));
    const base = g.p.length / 3;
    [a, b, c, d].forEach((p, k) => { g.p.push(...p); g.n.push(...n); g.uv.push(...uv[k]); g.c.push(col[0], col[1], col[2], 1); });
    g.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  tri(mat, a, b, c, col, uv) {
    const g = this.arr(mat);
    const n = norm(cross(sub(b, a), sub(c, a)));
    const base = g.p.length / 3;
    [a, b, c].forEach((p, k) => { g.p.push(...p); g.n.push(...n); g.uv.push(...uv[k]); g.c.push(col[0], col[1], col[2], 1); });
    g.i.push(base, base + 1, base + 2);
  }
  /** Box lo..hi in a frame (origin o, yaw about y; none = building frame); uv planar, in metres. */
  box(mat, lo, hi, col, fr = null, faces = 'xXyYzZ') {
    const T = fr ? frameFn(fr) : (p) => p;
    const [x0, y0, z0] = lo, [x1, y1, z1] = hi;
    const P = (x, y, z) => T([x, y, z]);
    const F = {
      x: [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], 'zy'], X: [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], 'zy'],
      y: [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], 'xz'], Y: [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], 'xz'],
      z: [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], 'xy'], Z: [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], 'xy']
    };
    for (const f of faces) {
      const [a, b, c, d, ax] = F[f];
      const uv = [a, b, c, d].map((p) => { const k = { x: 0, y: 1, z: 2 }; return [p[k[ax[0]]], p[k[ax[1]]]]; });
      this.quad(mat, P(...a), P(...b), P(...c), P(...d), col, uv);
    }
  }
  /** A sheet over the lines us by vs (metres): at(u, v) its points, col(u, v) their colours, uv(u, v) metres on the picture; facing `out`. */
  sheet(mat, us, vs, at, col, uv, out) {
    const g = this.arr(mat), base = g.p.length / 3, n = us.length, e = 0.004;
    for (const v of vs) for (const u of us) {
      const p = at(u, v); let k = norm(cross(sub(at(u + e, v), at(u - e, v)), sub(at(u, v + e), at(u, v - e)))); if (k[0] * out[0] + k[1] * out[1] + k[2] * out[2] < 0) k = mul(k, -1);
      g.p.push(...p); g.n.push(...k); g.uv.push(...uv(u, v)); g.c.push(...col(u, v), 1);
    }
    const f = cross(sub(at(us[1], vs[0]), at(us[0], vs[0])), sub(at(us[0], vs[1]), at(us[0], vs[0]))), way = f[0] * out[0] + f[1] * out[1] + f[2] * out[2] > 0;
    for (let j = 0; j + 1 < vs.length; j++) for (let i = 0; i + 1 < n; i++) { const a = base + j * n + i, b = a + 1, c = b + n, d = a + n; g.i.push(...(way ? [a, b, c, a, c, d] : [a, c, b, a, d, c])); }
  }
  /** A square-section beam from p0 to p1 (building frame), w wide and h high. */
  beam(mat, p0, p1, w, h, col) {
    const ax = norm(sub(p1, p0));
    let side = cross(ax, [0, 1, 0]); if (Math.hypot(...side) < 1e-6) side = [1, 0, 0]; side = norm(side);
    const up = norm(cross(side, ax));
    const L = Math.hypot(...sub(p1, p0));
    const cnr = (u, s, v) => add(add(add(p0, mul(ax, u)), mul(side, s)), mul(up, v));
    const a = [-w / 2, w / 2], b = [-h / 2, h / 2];
    const q = (p, r, s, t) => this.quad(mat, p, r, s, t, col, [[0, 0], [L, 0], [L, w], [0, w]]);
    q(cnr(0, a[0], b[1]), cnr(0, a[1], b[1]), cnr(L, a[1], b[1]), cnr(L, a[0], b[1]));   // top
    q(cnr(0, a[1], b[0]), cnr(0, a[0], b[0]), cnr(L, a[0], b[0]), cnr(L, a[1], b[0]));   // bottom
    q(cnr(0, a[1], b[1]), cnr(0, a[1], b[0]), cnr(L, a[1], b[0]), cnr(L, a[1], b[1]));   // side +
    q(cnr(0, a[0], b[0]), cnr(0, a[0], b[1]), cnr(L, a[0], b[1]), cnr(L, a[0], b[0]));   // side −
    q(cnr(0, a[0], b[0]), cnr(0, a[1], b[0]), cnr(0, a[1], b[1]), cnr(0, a[0], b[1]));   // start
    q(cnr(L, a[1], b[0]), cnr(L, a[0], b[0]), cnr(L, a[0], b[1]), cnr(L, a[1], b[1]));   // end
  }
  /** Prism (cylinder) of radius r, y0..y1, centre (cx, cz) in the frame. */
  cyl(mat, cx, cz, r, y0, y1, col, fr = null, sides = 12) {
    const T = fr ? frameFn(fr) : (p) => p;
    for (let k = 0; k < sides; k++) {
      const a0 = (2 * Math.PI * k) / sides, a1 = (2 * Math.PI * (k + 1)) / sides;
      const p0 = [cx + r * Math.cos(a0), cz + r * Math.sin(a0)], p1 = [cx + r * Math.cos(a1), cz + r * Math.sin(a1)];
      this.quad(mat, T([p1[0], y0, p1[1]]), T([p0[0], y0, p0[1]]), T([p0[0], y1, p0[1]]), T([p1[0], y1, p1[1]]), col, [[0, 0], [1, 0], [1, 1], [0, 1]]);
      this.tri(mat, T([cx, y1, cz]), T([p1[0], y1, p1[1]]), T([p0[0], y1, p0[1]]), col, [[0, 0], [1, 0], [0, 1]]);
    }
  }
  /** Upright prism over a convex polygon pts ([x, z], building frame), y0..y1: sides and top. */
  prism(mat, pts, y0, y1, col) {
    let a = 0; for (let k = 0; k < pts.length; k++) { const p = pts[k], q = pts[(k + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; }
    const P = a > 0 ? pts : pts.slice().reverse();           // (the order cyl uses: from +x towards +z)
    for (let k = 0; k < P.length; k++) { const p0 = P[k], p1 = P[(k + 1) % P.length], L = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
      this.quad(mat, [p1[0], y0, p1[1]], [p0[0], y0, p0[1]], [p0[0], y1, p0[1]], [p1[0], y1, p1[1]], col, [[0, y0], [L, y0], [L, y1], [0, y1]]); }
    for (let k = 1; k < P.length - 1; k++) this.tri(mat, [P[0][0], y1, P[0][1]], [P[k + 1][0], y1, P[k + 1][1]], [P[k][0], y1, P[k][1]], col, [P[0], P[k + 1], P[k]]);
  }
}
/**
 * How a floor has been used (a room's `used`; Dave, 30 Dec: "make the paths and alehouse floor look dirty and used"): (x, z) → [grease, tread, ale], each 0 to 1, in the building's metres.
 * { ways: [{ line, width, wear }], grease: [{ at, size: [w, d], much }], ale: [{ at, r }] }: where feet go, the dark patches round tables and casks (each fading out over 0.9 m), and what was spilt.
 */
export function marksOf({ ways = [], grease = [], ale = [] }) {
  const soft = (u) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
  return (x, z) => {
    let g = 0, t = 0, a = 0;
    for (const m of grease) { const [w, d] = m.size || [0, 0]; g = Math.max(g, (m.much ?? 1) * soft(1 - Math.hypot(Math.max(0, Math.abs(x - m.at[0]) - w / 2), Math.max(0, Math.abs(z - m.at[1]) - d / 2)) / 0.9)); }
    for (const w of ways) for (let k = 0; k + 1 < w.line.length; k++) {
      const [p, q] = [w.line[k], w.line[k + 1]], dx = q[0] - p[0], dz = q[1] - p[1], u = Math.max(0, Math.min(1, ((x - p[0]) * dx + (z - p[1]) * dz) / (dx * dx + dz * dz || 1)));
      t = Math.max(t, (w.wear ?? 1) * soft(1.5 * (1 - Math.hypot(x - p[0] - u * dx, z - p[1] - u * dz) / ((w.width ?? 1.4) / 2 + 0.35))));
    }
    for (const s of ale) a = Math.max(a, soft(1.2 * (1 - Math.hypot(x - s.at[0], z - s.at[1]) / (s.r ?? 0.5))));
    return [g, t, a];
  };
}
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/** Item frame → building frame: origin o (on the floor), yaw (radians) about y. */
function frameFn({ o, yaw = 0 }) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return ([x, y, z]) => [o[0] + c * x + s * z, o[1] + y, o[2] - s * x + c * z];
}

// ---------------------------------------------------------------- walls with openings
/** Split [u0,u1]×[v0,v1] into rectangles around holes [a, b, c, d] (u range, v range). */
function cells(u0, u1, v0, v1, holes) {
  const us = [...new Set([u0, u1, ...holes.flatMap((h) => [h[0], h[1]])])].filter((u) => u >= u0 && u <= u1).sort((a, b) => a - b);
  const vs = [...new Set([v0, v1, ...holes.flatMap((h) => [h[2], h[3]])])].filter((v) => v >= v0 && v <= v1).sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < us.length - 1; i++) {
    for (let j = 0; j < vs.length - 1; j++) {
      const mu = 0.5 * (us[i] + us[i + 1]), mv = 0.5 * (vs[j] + vs[j + 1]);
      if (holes.some((h) => h[0] < mu && mu < h[1] && h[2] < mv && mv < h[3])) continue;
      out.push([us[i], us[i + 1], vs[j], vs[j + 1]]);
    }
  }
  // merge vertical neighbours in the same column to keep the box count down
  return out;
}

/** Rectangle minus one or more holes → rectangles (x0, z0, x1, z1). */
function subtract(rect, holes) {
  let parts = [rect];
  for (const h of holes) {
    const next = [];
    for (const r of parts) {
      const [x0, z0, x1, z1] = r;
      if (h[2] <= x0 || h[0] >= x1 || h[3] <= z0 || h[1] >= z1) { next.push(r); continue; }
      const hx0 = Math.max(x0, h[0]), hx1 = Math.min(x1, h[2]), hz0 = Math.max(z0, h[1]), hz1 = Math.min(z1, h[3]);
      if (hz0 > z0) next.push([x0, z0, x1, hz0]);
      if (hz1 < z1) next.push([x0, hz1, x1, z1]);
      if (hx0 > x0) next.push([x0, hz0, hx0, hz1]);
      if (hx1 < x1) next.push([hx1, hz0, x1, hz1]);
    }
    parts = next;
  }
  return parts.filter((r) => r[2] - r[0] > 1e-3 && r[3] - r[1] > 1e-3);
}

// ---------------------------------------------------------------- the building
export function buildBuilding(spec) {
  const [W, D] = spec.size;
  // a building inside a masonry shell made elsewhere (the castle's, modelled in Blender; stage 4 of
  // docs/castle-plan.md): its walls as thick as the shell's, which draws their outside, so only their
  // inner lining is drawn here (the whole thickness still blocks the walker); no roof of its own. Taller
  // storeys and a different floor level may be set for any building. Without these, as before.
  const shell = !!spec.shell;
  const GROUND = spec.ground ?? GROUND0, STOREY = spec.storeyHeight ?? STOREY0;
  const WALL = spec.walls?.thickness ?? WALL0, SKIN = WALL - (WALL0 - SKIN0);
  const innerMat = spec.walls?.insideMaterial || 'plaster';
  const R = rng(spec.seed ?? 1);
  const B = new Builder();
  const nav = { blockers: [], surfaces: [] };
  const seats = [], doors = [], lamps = [], mirrors = [], openings = [], fires = [], lofts = [];   // (openings: windows and outside doors)
  const storeys = spec.storeys || [];
  const n = storeys.length;
  const yOf = (s) => GROUND + s * STOREY;
  const yTop = yOf(n);
  const outerMat = spec.walls?.material || 'brick';
  const outerCol = hex(spec.walls?.colour || '#9c5a3c');
  const plasterCol = hex(spec.walls?.inside || '#efe9df');
  const eps = 0.05;
  const onBoundary = (x, z) => x < eps || x > W - eps || z < eps || z > D - eps;
  const block = (lo, hi) => nav.blockers.push({ min: lo, max: hi });

  // stairs: one flight per storey that has one, from that storey up to the next
  const flights = storeys.map((st, s) => {
    if (!st.stairs) return null;
    // risers and going may be set per flight (a tight cottage hall wants a steeper one)
    const f = st.stairs, steps = f.steps ?? Math.round(STOREY / 0.1875), going = f.going ?? 0.27, run = steps * going, w = f.width ?? 0.95;
    const dir = { '+x': [1, 0], '-x': [-1, 0], '+z': [0, 1], '-z': [0, -1] }[f.dir];
    const [sx, sz] = f.at, ex = sx + dir[0] * run, ez = sz + dir[1] * run;
    const perp = [-dir[1], dir[0]];
    const rect = [Math.min(sx, ex) - (dir[0] ? 0 : w / 2), Math.min(sz, ez) - (dir[1] ? 0 : w / 2), Math.max(sx, ex) + (dir[0] ? 0 : w / 2), Math.max(sz, ez) + (dir[1] ? 0 : w / 2)];
    // winders (f.winders: { side: 'left' | 'right' }): the foot turns a quarter in a w x w square, its
    // first riser facing that side, its second at 45 degrees, the third the flight's first square one;
    // the top stays where it was (Dave, 3 Dec: the cottage's stairs to face its front door)
    const wnd = f.winders ? { sg: f.winders.side === 'left' ? 1 : -1, sW: 2 * going } : null;
    if (wnd) { const lo = Math.min(0, wnd.sW - w); rect[0] = Math.min(rect[0], sx + dir[0] * lo - (dir[0] ? 0 : w / 2)); rect[1] = Math.min(rect[1], sz + dir[1] * lo - (dir[1] ? 0 : w / 2)); rect[2] = Math.max(rect[2], sx + dir[0] * lo + (dir[0] ? 0 : w / 2)); rect[3] = Math.max(rect[3], sz + dir[1] * lo + (dir[1] ? 0 : w / 2)); }
    return { s, f, steps, going, run, w, dir, perp, start: [sx, sz], end: [ex, ez], rect, rise: STOREY / steps, wnd };
  });

  for (let s = 0; s < n; s++) {
    const st = storeys[s], y0 = yOf(s), y1 = s === n - 1 ? yTop : yOf(s + 1);
    B.group = s === 0 ? 'scene' : 'upper';
    const rooms = st.rooms || [];
    const doorSpecs = st.doors || [];
    const holeBelow = flights[s - 1] || null;            // the flight arriving at this storey

    // ---- slab / ground floor
    if (s === 0) {
      // 2 cm inside the outer walls: flush, its sides z-fought with the walls' bottom 15 cm (Dave: flicker)
      B.box('stone', [0.02, 0, 0.02], [W - 0.02, GROUND, D - 0.02], hex('#b9b2a6'));
      nav.surfaces.push({ rect: [0, 0, W, D], y: GROUND });
    } else {
      const holes = holeBelow ? [holeBelow.rect] : [];
      for (const r of subtract([WALL, WALL, W - WALL, D - WALL], holes)) {
        B.box('ceiling', [r[0], y0 - SLAB, r[1]], [r[2], y0, r[3]], plasterCol);   // seen from below: lit by the storey below
      }
      for (const r of subtract([0, 0, W, D], holes)) nav.surfaces.push({ rect: r, y: y0 });
    }
    // ---- floor finishes
    for (const room of rooms) {
      const [x0, z0, x1, z1] = room.rect;
      const fm = room.floor || 'wood';
      const col = hex(room.floorColour || { wood: '#a7774a', tiles: '#d9d4ca', carpet: '#7d6a5a' }[fm] || '#a7774a');
      const holes = s > 0 && holeBelow ? [holeBelow.rect] : [];
      for (const r of subtract([Math.max(x0, WALL), Math.max(z0, WALL), Math.min(x1, W - WALL), Math.min(z1, D - WALL)], holes)) {
        if (room.used) {                                    // (its marks at every 25 cm, for the renderer to break up: js/mesh-gpu.js used)
          const mark = marksOf(room.used), cuts = (a, b) => { const n = Math.ceil((b - a) / 0.25); return Array.from({ length: n + 1 }, (_, k) => a + (b - a) * k / n); };
          B.sheet(`${fm}~`, cuts(r[0], r[2]), cuts(r[1], r[3]), (x, z) => [x, y0 + 0.004, z], mark, (x, z) => [x, z], [0, 1, 0]);
          continue;
        }
        B.quad(fm, [r[0], y0 + 0.004, r[3]], [r[2], y0 + 0.004, r[3]], [r[2], y0 + 0.004, r[1]], [r[0], y0 + 0.004, r[1]], col,
          [[r[0], r[3]], [r[2], r[3]], [r[2], r[1]], [r[0], r[1]]]);
      }
    }

    // ---- exterior walls: four sides; x-sides (z = 0, z = D) run the full width
    const sides = [
      { axis: 'z', at: 0, out: -1, span: [0, W] }, { axis: 'z', at: D, out: 1, span: [0, W] },
      { axis: 'x', at: 0, out: -1, span: [0, D] }, { axis: 'x', at: W, out: 1, span: [0, D] }
    ];
    const vBase = s === 0 ? -y0 : 0;   // the ground storey's walls start at the outside ground
    for (const sd of sides) {
      const len = sd.span[1];
      const holes = [];
      // exterior doors on this side
      for (const d of doorSpecs) {
        const [dx, dz] = d.at;
        const on = sd.axis === 'z' ? Math.abs(dz - sd.at) < eps : Math.abs(dx - sd.at) < eps;
        if (!on) continue;
        const u = sd.axis === 'z' ? dx : dz, w = d.width ?? 0.95;
        holes.push([u - w / 2, u + w / 2, 0, DOOR_H]);
      }
      // wall-mounted furniture on this façade (pictures, screens, shelves, cabinets…): windows keep clear
      const blocked = [];
      for (const f of st.furniture || []) {
        const hw = WALL_ITEMS[f.type]?.(f);
        if (hw === undefined) continue;
        const dist = sd.axis === 'z' ? Math.abs(f.at[1] - sd.at) : Math.abs(f.at[0] - sd.at);
        if (dist > 0.75) continue;
        const u = sd.axis === 'z' ? f.at[0] : f.at[1];
        blocked.push([u - hw - 0.15, u + hw + 0.15]);
      }
      // windows: centred on each room's stretch of this façade
      if (st.windows !== false && !shell) {
        for (const room of rooms) {
          const [x0, z0, x1, z1] = room.rect;
          const touches = sd.axis === 'z' ? Math.abs((sd.at === 0 ? z0 : z1) - sd.at) < eps : Math.abs((sd.at === 0 ? x0 : x1) - sd.at) < eps;
          if (!touches || room.windows === false) continue;
          const a = sd.axis === 'z' ? x0 : z0, b = sd.axis === 'z' ? x1 : z1;
          const lo = Math.max(a, WALL) + 0.35, hi = Math.min(b, len - WALL) - 0.35;
          if (hi - lo < 0.6) continue;
          const ww = room.windowWidth ?? Math.min(1.4, (hi - lo));
          const count = Math.max(1, Math.floor((hi - lo + 0.6) / (ww + 1.1)));
          const sill = room.sill ?? SILL, head = room.head ?? HEAD;
          // free stretches of [lo, hi] once wall-mounted items are taken out
          let free = [[lo, hi]];
          for (const [a2, b2] of blocked) free = free.flatMap(([p, q]) => (b2 <= p || a2 >= q ? [[p, q]] : [[p, a2], [b2, q]].filter(([x, y]) => y - x > 1e-3)));
          for (let k = 0; k < count; k++) {
            let c = lo + (hi - lo) * (k + 0.5) / count;
            // slide to the nearest free stretch wide enough, or leave this window out
            let best = null;
            for (const [p, q] of free) {
              if (q - p < ww) continue;
              const cc = Math.min(q - ww / 2, Math.max(p + ww / 2, c));
              if (!best || Math.abs(cc - c) < Math.abs(best - c)) best = cc;
            }
            if (best === null) continue;
            c = best;
            const h = [c - ww / 2, c + ww / 2, sill, head];
            if (holes.some((o) => o[0] < h[1] + 0.25 && h[0] - 0.25 < o[1])) continue;
            holes.push(h);
          }
        }
      }
      // the two skins as boxes per cell
      const v1 = y1 - y0;
      for (const skin of ['outer', 'inner']) {
        const d0 = skin === 'outer' ? 0 : SKIN, d1 = skin === 'outer' ? SKIN : WALL;
        // ends: x-sides full length for the outer skin; inner skins and x-walls stop at the corners
        let span;
        if (sd.axis === 'z') span = skin === 'outer' ? [0, W] : [SKIN, W - SKIN];
        else span = skin === 'outer' ? [SKIN, D - SKIN] : [WALL, D - WALL];
        const mat = skin === 'outer' ? outerMat : innerMat, col = skin === 'outer' ? outerCol : plasterCol;
        for (const [u0, u1, a, b] of cells(span[0], span[1], vBase, v1, holes.map((h) => [h[0], h[1], h[2], h[3]]))) {
          const ya = y0 + a, yb = y0 + b;
          let lo, hi;
          if (sd.axis === 'z') {
            const z0 = sd.out < 0 ? d0 : D - d1, z1 = sd.out < 0 ? d1 : D - d0;
            lo = [u0, ya, z0]; hi = [u1, yb, z1];
          } else {
            const x0 = sd.out < 0 ? d0 : W - d1, x1 = sd.out < 0 ? d1 : W - d0;
            lo = [x0, ya, u0]; hi = [x1, yb, u1];
          }
          if (!(shell && skin === 'outer')) B.box(mat, lo, hi, col);
          block(lo, hi);
        }
      }
      // windows: frame, mullion, glass, sills; doors: frames (leaves below)
      for (const h of holes) {
        const isDoor = h[2] === 0;
        const at = (u, v, d) => (sd.axis === 'z' ? [u, y0 + v, sd.out < 0 ? d : D - d] : [sd.out < 0 ? d : W - d, y0 + v, u]);
        // the opening, for telling whether the outside shows from within (scene-player.html outdoorsSeen)
        openings.push({ storey: s, door: isDoor, pts: [at(h[0], h[2], WALL / 2), at(h[1], h[2], WALL / 2), at(h[1], h[3], WALL / 2), at(h[0], h[3], WALL / 2)],
          // (a doorway: its passage through the wall, and a panel just behind its shut leaf, a little larger, for views that leave the rooms out)
          ...(isDoor ? { zone: [at(h[0] - 0.35, -0.3, -0.5), at(h[1] + 0.35, h[3] + 0.35, WALL + 0.05)], back: [at(h[0] - 0.3, -0.05, WALL + 0.15), at(h[1] + 0.3, -0.05, WALL + 0.15), at(h[1] + 0.3, h[3] + 0.3, WALL + 0.15), at(h[0] - 0.3, h[3] + 0.3, WALL + 0.15)] } : {}) });
        const bx = (u0, u1, v0, v1, d0, d1, mat, col) => {
          const a = at(u0, v0, d0), b = at(u1, v1, d1);
          B.box(mat, [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])], [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])], col);
        };
        const t = 0.05, mid = WALL * 0.45;
        if (!isDoor) {
          // sills stand a little proud of the opening's foot (level with it, the two had flickered; Dave, 3 Dec)
          bx(h[0], h[1], h[2] - 0.05, h[2] + SILL_UP, -0.06, SKIN, 'stone', hex('#cfc8bb'));                 // outside sill
          bx(h[0] - 0.03, h[1] + 0.03, h[2] - 0.02, h[2] + SILL_UP, SKIN, WALL + 0.04, 'wood', C.painted);    // inside sill
          bx(h[0], h[1], h[2], h[2] + t, mid - 0.03, mid + 0.03, 'trim', C.white);
          bx(h[0], h[1], h[3] - t, h[3], mid - 0.03, mid + 0.03, 'trim', C.white);
          bx(h[0], h[0] + t, h[2], h[3], mid - 0.03, mid + 0.03, 'trim', C.white);
          bx(h[1] - t, h[1], h[2], h[3], mid - 0.03, mid + 0.03, 'trim', C.white);
          const um = 0.5 * (h[0] + h[1]);
          bx(um - 0.025, um + 0.025, h[2], h[3], mid - 0.025, mid + 0.025, 'trim', C.white);
          const tr = h[2] + 0.62 * (h[3] - h[2]);
          bx(h[0], h[1], tr - 0.02, tr + 0.02, mid - 0.025, mid + 0.025, 'trim', C.white);       // transom
          bx(h[0] + t, h[1] - t, h[2] + t, h[3] - t, mid - 0.004, mid + 0.004, 'glass', [0.6, 0.7, 0.75]);
        } else {
          // the door's frame (inside): kept 2 mm clear of the opening's reveal and head, with which its inner
          // faces had been level and flickered (Dave, 9 Dec: "The gray door frame looks wrong and has a
          // flickering inner edge"); spec.architrave: a surface for it (the castle's oak) in place of white trim
          // (the park's buildings, without one, as they were)
          const am = spec.architrave || 'trim', e = spec.architrave ? 0.002 : 0, fw = spec.architrave ? 0.08 : 0.07, fd = spec.architrave ? 0.03 : 0.015;
          bx(h[0] - fw, h[0] - e, 0, DOOR_H + fw, WALL - 0.02, WALL + fd, am, C.white);
          bx(h[1] + e, h[1] + fw, 0, DOOR_H + fw, WALL - 0.02, WALL + fd, am, C.white);
          bx(h[0] - e, h[1] + e, DOOR_H + e, DOOR_H + fw, WALL - 0.02, WALL + fd, am, C.white);
          if (s === 0 && spec.steps) {
            // an old step (Dave, 30 Dec): hollowed by feet in the middle, its front edge rubbed round, paler where they tread; spec.steps: { material, stones }, the world's picture for it
            // and single stones in it ([u0, v0, u1, v1], parts of the picture): the step is one, the passage through the wall a slab of each of the rest
            const u0 = h[0] - 0.1, u1 = h[1] + 0.1, um = (u0 + u1) / 2, w = (u1 - u0) / 2, m = `${spec.steps.material}^`, [s0, ...slabs] = spec.steps.stones, on = (q, a, b) => [q[0] + a * (q[2] - q[0]), q[1] + b * (q[3] - q[1])], tread = (u) => Math.exp(-(((u - um) / (0.5 * w)) ** 2));
            const top = (u, d) => { const f = Math.max(0, -d / 0.45), nose = Math.max(0, (f - 0.88) / 0.12); return -0.028 * tread(u) * (0.35 + 0.65 * f) - 0.014 * nose * nose; };
            const us = Array.from({ length: 15 }, (_, k) => u0 + (u1 - u0) * k / 14), tone = (u) => { const k = 0.8 + 0.4 * tread(u); return [k, k, k]; };
            const o = at(um, 0, 0), dir = (p) => { const q = sub(p, o); return q; };
            B.sheet(m, us, [-0.45, -0.436, -0.42, -0.39, -0.3, -0.15, 0], (u, d) => at(u, top(u, d), d), tone, (u, d) => on(s0, (u - u0) / (u1 - u0), 1 + d / 0.45), [0, 1, 0]);
            B.sheet(m, us, [0, 0.5, 1], (u, v) => at(u, -GROUND + v * (GROUND + top(u, -0.45)), -0.45), (u) => mul(tone(u), 0.9), (u, v) => on(s0, (u - u0) / (u1 - u0), 0.4 * v), dir(at(um, 0, -1)));
            for (const [u, sg] of [[u0, -1], [u1, 1]]) B.sheet(m, [-0.45, -0.436, -0.42, -0.2, 0], [0, 1], (d, v) => at(u, -GROUND + v * (GROUND + top(u, d)), d), () => [0.75, 0.75, 0.75], (d, v) => on(s0, 0.3 + 0.3 * d, 0.4 * v), dir(at(um + sg, 0, 0)));
            const N = Math.max(1, Math.round((WALL + 0.03) / 0.5)), dd = (WALL + 0.03) / N;
            for (let k = 0; k < N; k++) { const q = slabs[k % slabs.length], d0 = -0.02 + k * dd; B.sheet(m, us.map((u) => Math.min(h[1], Math.max(h[0], u))), [d0, d0 + dd], (u, d) => at(u, SILL_UP, d), tone, (u, d) => on(q, (u - h[0]) / (h[1] - h[0]), (d - d0) / dd), [0, 1, 0]); }
            B.sheet(m, [h[0], h[1]], [-0.05, SILL_UP], (u, v) => at(u, v, -0.02), () => [0.8, 0.8, 0.8], (u, v) => on(s0, (u - u0) / (u1 - u0), 0.5 + v), dir(at(um, 0, -1)));
          } else if (s === 0) bx(h[0] - 0.1, h[1] + 0.1, -GROUND, 0.0, -0.45, 0.0, 'stone', hex('#a9a297'));   // door step
          if (!(s === 0 && spec.steps)) bx(h[0], h[1], -0.02, SILL_UP, -0.02, WALL + 0.01, 'stone', hex('#bdb6aa'));                     // threshold, over the wall's foot and the slab
        }
      }
    }

    // ---- interior partitions along shared room edges
    const lines = new Map();
    for (const room of rooms) {
      const [x0, z0, x1, z1] = room.rect;
      for (const [axis, at, a, b] of [['z', z0, x0, x1], ['z', z1, x0, x1], ['x', x0, z0, z1], ['x', x1, z0, z1]]) {
        if ((axis === 'z' && (at < eps || at > D - eps)) || (axis === 'x' && (at < eps || at > W - eps))) continue;
        const key = `${axis}:${at.toFixed(3)}`;
        if (!lines.has(key)) lines.set(key, { axis, at, spans: [] });
        lines.get(key).spans.push([a, b]);
      }
    }
    const partitionLines = [];
    const ceil = s === n - 1 ? yTop - 0.15 : y1 - SLAB;
    for (const ln of lines.values()) {
      const sp = ln.spans.sort((p, q) => p[0] - q[0]);
      const merged = [];
      for (const [a, b] of sp) { if (merged.length && a <= merged.at(-1)[1] + 1e-6) merged.at(-1)[1] = Math.max(merged.at(-1)[1], b); else merged.push([a, b]); }
      const len = ln.axis === 'z' ? W : D;
      for (const [a0, b0] of merged) {
        const a = Math.max(a0, WALL), b = Math.min(b0, len - WALL);
        if (b - a < 0.05) continue;
        partitionLines.push({ axis: ln.axis, at: ln.at, a, b });
        const holes = [];
        for (const d of doorSpecs) {
          const [dx, dz] = d.at;
          const on = ln.axis === 'z' ? Math.abs(dz - ln.at) < eps && dx > a && dx < b : Math.abs(dx - ln.at) < eps && dz > a && dz < b;
          if (!on) continue;
          let u = ln.axis === 'z' ? dx : dz;
          const w = d.width ?? 0.85;
          // keep the doorway clear of the wall it meets (Dave: the cottage kitchen door ran 15 cm into
          // the outside wall, too narrow to get through): at least 8 cm from either end
          const lo = a + 0.08 + w / 2, hi = b - 0.08 - w / 2;
          if (hi >= lo && (u < lo || u > hi)) { u = Math.min(hi, Math.max(lo, u)); d.at = ln.axis === 'z' ? [u, dz] : [dx, u]; }
          holes.push([u - w / 2, u + w / 2, 0, d.leaf === false ? Math.min(ceil - y0, d.height ?? 2.3) : DOOR_H]);
        }
        for (const [u0, u1, va, vb] of cells(a, b, 0, ceil - y0, holes)) {
          const lo = ln.axis === 'z' ? [u0, y0 + va, ln.at - PART / 2] : [ln.at - PART / 2, y0 + va, u0];
          const hi = ln.axis === 'z' ? [u1, y0 + vb, ln.at + PART / 2] : [ln.at + PART / 2, y0 + vb, u1];
          B.box(innerMat, lo, hi, plasterCol);
          block(lo, hi);
        }
        for (const h of holes) {                         // architraves on both faces
          for (const sgn of [-1, 1]) {
            const d0 = ln.at + sgn * (PART / 2), d1 = ln.at + sgn * (PART / 2 + 0.015);
            const z = (u0, u1, v0, v1) => {
              const lo = ln.axis === 'z' ? [u0, y0 + v0, Math.min(d0, d1)] : [Math.min(d0, d1), y0 + v0, u0];
              const hi = ln.axis === 'z' ? [u1, y0 + v1, Math.max(d0, d1)] : [Math.max(d0, d1), y0 + v1, u1];
              B.box(spec.architrave || 'trim', lo, hi, C.white);     // (spec.architrave: a surface instead, the castle's oak)
            };
            const e = spec.architrave ? 0.002 : 0;     // (clear of the reveal, as the outside doors' frames; the park as it was)
            z(h[0] - 0.06, h[0] - e, 0, h[3] + 0.06); z(h[1] + e, h[1] + 0.06, 0, h[3] + 0.06); z(h[0] - e, h[1] + e, h[3] + e, h[3] + 0.06);
          }
        }
      }
    }

    // ---- door leaves (exterior and interior): one primitive each, hinged
    for (const d of doorSpecs) {
      if (d.leaf === false) continue;
      const [dx, dz] = d.at, w = d.width ?? (onBoundary(dx, dz) ? 0.95 : 0.85);
      const exterior = onBoundary(dx, dz);
      // a door in a wall running along x (z = const) or along z (x = const)
      const alongX = exterior ? (dz < eps || dz > D - eps) : [...lines.values()].some((l) => l.axis === 'z' && Math.abs(l.at - dz) < eps);
      const u = alongX ? [1, 0] : [0, 1];               // along the wall
      const nrm = alongX ? [0, 1] : [1, 0];             // across it
      const hingeSign = d.hinge === 'right' ? 1 : -1;
      const hinge = [dx + u[0] * hingeSign * w / 2, dz + u[1] * hingeSign * w / 2];
      const toLatch = [-u[0] * hingeSign, -u[1] * hingeSign];
      // the door line: exterior doors sit at the inner face of the wall; partitions at their centre
      let line = 0;
      if (exterior) line = (dz < eps || dx < eps) ? WALL - 0.03 : -(WALL - 0.03);
      const hp = [hinge[0] + nrm[0] * line, y0, hinge[1] + nrm[1] * line];
      const a0 = Math.atan2(-toLatch[1], toLatch[0]);    // yaw that turns +x toward the latch
      // swing toward the inside (exterior) or toward d.swing (+1: +normal side)
      let into = d.swing ?? 1;
      if (exterior) into = (dz < eps || dx < eps) ? 1 : -1;
      const dirAt = (t) => [Math.cos(a0 + t), -Math.sin(a0 + t)];
      const tOpen = (dirAt(1.4)[0] * nrm[0] + dirAt(1.4)[1] * nrm[1]) * into > 0 ? 1.45 : -1.45;
      const leaf = new Builder();
      const lw = w - 0.03, col = hex(d.colour || (exterior ? (spec.doorColour || '#2e4f3e') : '#f2efe8'));
      // spec.doorMaterial (outside doors): one slab whose picture (a world surface) is the whole leaf,
      // panels, hinges and all; uv 0..1 across and down the leaf (the picture's top at its top), untinted
      // (and inside too, with spec.doorMaterialInside: the castle's pantry door, Dave 9 Dec)
      const doorMat = (exterior || spec.doorMaterialInside) && spec.doorMaterial;
      leaf.box(doorMat || 'furniture', [0.015, 0.0, -0.022], [lw, 2.06, 0.022], doorMat ? [1, 1, 1] : col);
      if (doorMat) { const uv = leaf.arr(doorMat).uv; for (let k = 0; k < uv.length; k += 2) { uv[k] = (uv[k] - 0.015) / (lw - 0.015); uv[k + 1] = 1 - uv[k + 1] / 2.06; } }
      // panels and handles
      for (const sg of doorMat ? [] : [-1, 1]) {
        leaf.box('furniture', [0.12, 1.15, sg * 0.022], [lw - 0.1, 1.9, sg * 0.03], col.map((v) => v * 0.9));
        leaf.box('furniture', [0.12, 0.15, sg * 0.022], [lw - 0.1, 1.0, sg * 0.03], col.map((v) => v * 0.9));
        leaf.box('furniture', [lw - 0.12, 0.98, sg * 0.03], [lw - 0.06, 1.02, sg * 0.075], exterior ? C.copper : C.chrome);
      }
      const door = {
        id: `${spec.id}/door${doors.length}`, storey: s, hinge: hp, a0, open: d.open ?? !exterior, angle: (d.open ?? !exterior) ? tOpen : 0,
        tOpen, width: w, centre: [dx, y0, dz], leaf,
        closedBox: alongX ? { min: [dx - w / 2, y0, dz + line - 0.05], max: [dx + w / 2, y0 + DOOR_H, dz + line + 0.05] }
          : { min: [dx + line - 0.05, y0, dz - w / 2], max: [dx + line + 0.05, y0 + DOOR_H, dz + w / 2] },
        group: B.group
      };
      doors.push(door);
    }

    // ---- stairs from this storey up
    const fl = flights[s];
    if (fl) {
      const { dir, perp, start, steps, going, rise, w, wnd } = fl;
      const at = (sAlong, t, y = 0) => [start[0] + dir[0] * sAlong + perp[0] * t, y, start[1] + dir[1] * sAlong + perp[1] * t];   // flight frame: along, across (+perp is 'left'), height
      for (let i = wnd ? 2 : 0; i < steps; i++) {
        const a = add([start[0], 0, start[1]], mul([dir[0], 0, dir[1]], i * going)), b = add([start[0], 0, start[1]], mul([dir[0], 0, dir[1]], (i + 1) * going));
        const p0 = add(a, mul([perp[0], 0, perp[1]], -w / 2)), p1 = add(b, mul([perp[0], 0, perp[1]], w / 2));
        const lo = [Math.min(p0[0], p1[0]), y0, Math.min(p0[2], p1[2])], hi = [Math.max(p0[0], p1[0]), y0 + (i + 1) * rise, Math.max(p0[2], p1[2])];
        B.box('wood', lo, hi, hex('#9a6b43'));
        nav.blockers.push({ min: [lo[0], lo[1], lo[2]], max: [hi[0], Math.max(lo[1] + 0.01, hi[1] - 0.4), hi[2]], stair: true });
      }
      if (wnd) {
        // the two winders: triangles from the inner corner P (where the newel stands) across the square
        const { sg, sW } = wnd, sA = sW - w, xz = (q) => [q[0], q[2]];
        const P = at(sW, sg * w / 2), A = at(sA, sg * w / 2), Bq = at(sA, -sg * w / 2), Cq = at(sW, -sg * w / 2);
        B.prism('wood', [P, A, Bq].map(xz), y0, y0 + rise, hex('#9a6b43'));
        B.prism('wood', [P, Bq, Cq].map(xz), y0, y0 + 2 * rise, hex('#9a6b43'));
        const e0 = at(sA, sg * w / 2), e1 = at(sW, -sg * w / 2);
        const ent = at(sA + w * 0.55, sg * w * 0.25);   // (stairs joined on the first winder, from the side it faces)
        const r0 = at(sW, -w / 2), r1 = at(fl.run, w / 2);
        // the flight's ramp; its foot (where a click on the stairs from above leads) in front of the
        // first winder, on the side it faces
        const main = { from: xz(at(sW, 0)), dir, run: fl.run - sW, y0: y0 + 2 * rise, y1: y0 + STOREY, entry: xz(ent), foot: xz(at(sA + w / 2, sg * (w / 2 + 0.45))), floor: y0, via: xz(at(sW + 0.1, 0)) };
        // underfoot across the turn: its own short ramp, part of the flight (a click on it is a click on
        // the flight: taken alone, its top had fallen in the wall; Dave, 3 Dec)
        nav.surfaces.push({ rect: [Math.min(e0[0], e1[0]), Math.min(e0[2], e1[2]), Math.max(e0[0], e1[0]), Math.max(e0[2], e1[2])], y: y0,
          ramp: { from: xz(at(0, sg * w / 2)), dir: [-perp[0] * sg, -perp[1] * sg], run: w, y0, y1: y0 + 2 * rise, flight: main } });
        nav.surfaces.push({ rect: [Math.min(r0[0], r1[0]), Math.min(r0[2], r1[2]), Math.max(r0[0], r1[0]), Math.max(r0[2], r1[2])], y: y0, ramp: main });
      } else nav.surfaces.push({ rect: fl.rect, y: y0, ramp: { from: start, dir, run: fl.run, y0, y1: y0 + STOREY } });
      // handrails on the sides named in the spec (left/right of someone walking up); the rail follows the
      // nosings' line, the balusters stand on the treads and stop under it (they had run through it, half
      // a riser above it; Dave, 3 Dec); beside winders the rail starts at a newel on their inner corner
      const railY = (sAlong) => y0 + (sAlong / fl.run) * STOREY + 0.95, RH = 0.05;
      for (const side of fl.f.rails || ['left']) {
        const sg = side === 'left' ? 1 : -1, t = sg * (w / 2 - 0.04), s0 = wnd && wnd.sg === sg ? wnd.sW : 0;
        const pa = at(s0, t), pb = at(fl.run, t);
        B.beam('furniture', [pa[0], railY(s0), pa[2]], [pb[0], railY(fl.run), pb[2]], RH, RH, C.walnut);
        if (s0) { const n = at(s0, sg * w / 2 - sg * 0.045); B.box('furniture', [n[0] - 0.045, y0, n[2] - 0.045], [n[0] + 0.045, railY(s0) + 0.12, n[2] + 0.045], C.walnut); }
        for (let k = s0 ? 2 : 0; k <= steps; k += 2) {
          const sk = Math.min(k, steps - 0.5) * going + going * 0.5, q = at(sk, t), yb = y0 + Math.min(k + 1, steps) * rise, yt = railY(sk) - RH / 2;
          if (yt > yb + 0.05) B.box('furniture', [q[0] - 0.02, yb, q[2] - 0.02], [q[0] + 0.02, yt, q[2] + 0.02], C.white);
        }
      }
    }
    // ---- railings round the hole of the flight arriving here (not on its top edge, not along walls)
    if (holeBelow) {
      const [hx0, hz0, hx1, hz1] = holeBelow.rect;
      const edges = [
        { a: [hx0, hz0], b: [hx1, hz0], axis: 'z', at: hz0 }, { a: [hx0, hz1], b: [hx1, hz1], axis: 'z', at: hz1 },
        { a: [hx0, hz0], b: [hx0, hz1], axis: 'x', at: hx0 }, { a: [hx1, hz0], b: [hx1, hz1], axis: 'x', at: hx1 }
      ];
      const nearWall = (e) => {
        const L = e.axis === 'z' ? D : W;
        if (e.at < WALL + 0.15 || e.at > L - WALL - 0.15) return true;
        return partitionLines.some((p) => p.axis === e.axis && Math.abs(p.at - e.at) < 0.2);
      };
      const top = holeBelow.end;
      for (const e of edges) {
        const mid = [(e.a[0] + e.b[0]) / 2, (e.a[1] + e.b[1]) / 2];
        const isTop = e.axis === (holeBelow.dir[0] ? 'x' : 'z') && Math.abs((e.axis === 'x' ? mid[0] - top[0] : mid[1] - top[1])) < 0.05;
        if (isTop || nearWall(e)) continue;
        const pa = [e.a[0], y0, e.a[1]], pb = [e.b[0], y0, e.b[1]];
        B.beam('furniture', add(pa, [0, 0.98, 0]), add(pb, [0, 0.98, 0]), 0.06, 0.05, C.walnut);
        B.beam('furniture', add(pa, [0, 0.1, 0]), add(pb, [0, 0.1, 0]), 0.04, 0.04, C.white);
        const L = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]), k = Math.max(2, Math.round(L / 0.12));
        for (let i = 0; i <= k; i++) {
          const q = [e.a[0] + (e.b[0] - e.a[0]) * i / k, e.a[1] + (e.b[1] - e.a[1]) * i / k];
          const big = i === 0 || i === k;
          const r = big ? 0.045 : 0.015;
          B.box('furniture', [q[0] - r, y0, q[1] - r], [q[0] + r, y0 + (big ? 1.05 : 0.98), q[1] + r], C.white);
        }
        block([Math.min(e.a[0], e.b[0]) - 0.05, y0, Math.min(e.a[1], e.b[1]) - 0.05], [Math.max(e.a[0], e.b[0]) + 0.05, y0 + 1.0, Math.max(e.a[1], e.b[1]) + 0.05]);
      }
    }

    // ---- furniture, fixtures and fittings
    const ceilingY = ceil;
    const counts = new Map();
    for (const f of st.furniture || []) {
      const fn = FURNITURE[f.type];
      if (!fn) { console.warn('unknown furniture', f.type); continue; }
      const fr = { o: [f.at[0], y0, f.at[1]], yaw: (f.yaw ?? 0) * DEG };
      const out = fn(B, f, fr, { R, ceiling: ceilingY - y0, floorY: y0 }) || {};
      if (out.block) {
        const [hw, hd, h] = out.block, T = frameFn(fr);
        const cs = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([x, z]) => T([x, 0, z]));
        block([Math.min(...cs.map((c) => c[0])), y0, Math.min(...cs.map((c) => c[2]))], [Math.max(...cs.map((c) => c[0])), y0 + h, Math.max(...cs.map((c) => c[2]))]);
      }
      for (const [lx0, lz0, lx1, lz1, h] of out.blocks || []) {        // (more, off the middle: the altar's gradine)
        const T = frameFn(fr), cs = [[lx0, lz0], [lx1, lz0], [lx1, lz1], [lx0, lz1]].map(([x, z]) => T([x, 0, z]));
        block([Math.min(...cs.map((c) => c[0])), y0, Math.min(...cs.map((c) => c[2]))], [Math.max(...cs.map((c) => c[0])), y0 + h, Math.max(...cs.map((c) => c[2]))]);
      }
      // a raised floor within the room and the stair up to it (the hall's gallery, packages/minstrels-gallery): what blocks, by height, and what carries the feet
      if (out.boxes || out.floors || out.loft) {
        const T = frameFn(fr), rect = ([x0, z0, x1, z1]) => { const a = T([x0, 0, z0]), b = T([x1, 0, z1]); return [Math.min(a[0], b[0]), Math.min(a[2], b[2]), Math.max(a[0], b[0]), Math.max(a[2], b[2])]; };
        for (const [lo, hi, stair] of out.boxes || []) { const q = rect([lo[0], lo[2], hi[0], hi[2]]); nav.blockers.push({ min: [q[0], y0 + lo[1], q[1]], max: [q[2], y0 + hi[1], q[3]], ...(stair ? { stair: true } : {}) }); }
        for (const fl of out.floors || []) {
          const sf = { rect: rect(fl.rect), y: y0 + fl.y };
          if (fl.ramp) { const a = T([fl.ramp.from[0], 0, fl.ramp.from[1]]), b = T([fl.ramp.to[0], 0, fl.ramp.to[1]]), run = Math.hypot(b[0] - a[0], b[2] - a[2]); sf.ramp = { from: [a[0], a[2]], dir: [(b[0] - a[0]) / run, (b[2] - a[2]) / run], run, y0: y0 + fl.ramp.y0, y1: y0 + fl.ramp.y1 }; }
          nav.surfaces.push(sf);
        }
        if (out.loft) { const L = out.loft, p = T([L.stand[0], L.y, L.stand[1]]), t = rect([L.tap[0][0], L.tap[0][2], L.tap[1][0], L.tap[1][2]]); lofts.push({ id: L.name, storey: s, rect: rect(L.rect), y: y0 + L.y, stand: p, yaw: fr.yaw, tap: [[t[0], y0 + L.tap[0][1], t[1]], [t[2], y0 + L.tap[1][1], t[3]]] }); }
      }
      // seats, grouped by the item they belong to (a table and its chairs), labelled by room
      const room = rooms.find((r) => f.at[0] > r.rect[0] && f.at[0] < r.rect[2] && f.at[1] > r.rect[1] && f.at[1] < r.rect[3]);
      const group = `${spec.id}/${s}/${f.type}@${f.at.join(',')}`;
      const kind = { cafeSet: 'table', diningSet: 'dining table', meetingTable: 'meeting table' }[f.type] || f.label || f.type;
      const nKey = `${s}/${room?.id}/${f.type}`; counts.set(nKey, (counts.get(nKey) || 0) + 1);
      const label = `${spec.label || spec.id}: ${room ? room.id : 'storey ' + s}, ${kind}${f.type === 'cafeSet' ? ' ' + counts.get(nKey) : ''}`;
      for (const st2 of out.seats || []) {
        seats.push({ name: `${spec.id}/${f.type}${seats.length}`, group, label, storey: s,
          frame: { o: add(fr.o, frameFn({ o: [0, 0, 0], yaw: fr.yaw })([st2.at[0], st2.y || 0, st2.at[1]])), yaw: fr.yaw + (st2.yaw || 0) },
          back: [0, st2.h, -0.2], knee: [0, st2.h, st2.front ?? 0.2], foot: [0, 0, (st2.front ?? 0.2) + 0.15],
          chair: st2.chair || null, chairGroup: st2.chairGroup, table: st2.table ?? null, solid: st2.solid });
      }
      for (const dd of out.doors || []) doors.push({ ...dd, id: `${spec.id}/door${doors.length}`, storey: s, group: B.group });   // (the stalls' half door)
      for (const l of out.lamps || []) lamps.push({ ...l, pos: frameFn(fr)(l.pos), storey: s });
      if (out.lamp) lamps.push({ ...out.lamp, pos: frameFn(fr)(out.lamp.pos), storey: s });
      if (out.fire) fires.push({ pos: frameFn(fr)(out.fire), storey: s });
      if (out.mirror) {
        const T = frameFn(fr), R0 = frameFn({ o: [0, 0, 0], yaw: fr.yaw });
        mirrors.push({ c: T(out.mirror.c), n: R0(out.mirror.n), u: R0(out.mirror.u), half: out.mirror.half, storey: s, floor: y0 });
      }
    }
    // ---- room lights: each lamp lights the room it stands in (walls and floors stop it); rooms
    // without a lamp get a flush ceiling fitting
    for (const room of rooms) {
      const [x0, z0, x1, z1] = room.rect;
      const inRoom = (p) => p[0] > x0 && p[0] < x1 && p[2] > z0 && p[2] < z1;
      if (!lamps.some((l) => l.storey === s && inRoom(l.pos)) && room.light !== false) {
        const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, area = (x1 - x0) * (z1 - z0);
        B.cyl('furniture', cx, cz, 0.22, ceilingY - 0.02, ceilingY, C.white, null, 16);
        B.cyl('lamp', cx, cz, 0.2, ceilingY - 0.07, ceilingY - 0.02, hex('#fff4e0'), null, 16);
        lamps.push({ pos: [cx, ceilingY - 0.3, cz], intensity: 1.6 + area / 12, range: Math.max(5, Math.hypot(x1 - x0, z1 - z0) * 0.8), storey: s });
      }
      for (const l of lamps) if (l.storey === s && inRoom(l.pos) && !l.box) l.box = [[x0, y0 + (l.over ?? -0.05), z0], [x1, ceilingY + 0.05, z1]];
    }
  }

  // ---- top ceiling, roof, gables, chimney
  B.group = 'roof';
  // (spec.ceiling: { material, colour }: the castle hall's timber ceiling)
  B.box(spec.ceiling?.material || 'plaster', [WALL, yTop - 0.15, WALL], [W - WALL, yTop, D - WALL], spec.ceiling?.colour ? hex(spec.ceiling.colour) : plasterCol);
  if (spec.ceiling?.vault) ribVault(B, spec.ceiling.vault, W, D, WALL, yOf(n - 1), yTop - 0.3, innerMat, plasterCol, block);
  if (!shell) {
    const roof = spec.roof || {};
    const pitch = (roof.pitch ?? 35) * DEG, o = roof.overhang ?? 0.35;
    const roofCol = hex(roof.colour || '#6f3b2c');
    const ridgeX = (roof.ridge || 'x') === 'x';
    const span = ridgeX ? D : W, len = ridgeX ? W : D;
    const hR = (span / 2) * Math.tan(pitch), drop = o * Math.tan(pitch);
    const P = (u, v, y) => (ridgeX ? [u, y, v] : [v, y, u]);   // u along the ridge, v across
    const slopeLen = Math.hypot(span / 2 + o, hR + drop);
    for (const side of [0, 1]) {
      const vEave = side === 0 ? -o : span + o, vRidge = span / 2;
      const a = P(-o, vEave, yTop - drop), b = P(len + o, vEave, yTop - drop), c = P(len + o, vRidge, yTop + hR), d = P(-o, vRidge, yTop + hR);
      const uv = [[-o, 0], [len + o, 0], [len + o, slopeLen], [-o, slopeLen]];
      const flip = (side === 0) !== ridgeX;          // keep the tiles facing outward
      if (!flip) B.quad('roof', a, b, c, d, roofCol, uv); else B.quad('roof', b, a, d, c, roofCol, [uv[1], uv[0], uv[3], uv[2]]);
      const down = [0, -0.08, 0];
      if (!flip) B.quad('soffit', add(b, down), add(a, down), add(d, down), add(c, down), C.white);
      else B.quad('soffit', add(a, down), add(b, down), add(c, down), add(d, down), C.white);
    }
    B.beam('roof', P(-o, span / 2, yTop + hR + 0.03), P(len + o, span / 2, yTop + hR + 0.03), 0.22, 0.1, roofCol.map((v) => v * 0.8));
    for (const end of [0, len]) {                       // gables: outer skin and plaster inside
      const out = end === 0 ? -1 : 1;
      for (const [d, mat, col] of [[0, outerMat, outerCol], [SKIN, 'plaster', plasterCol]]) {
        const u = end === 0 ? d : len - d;
        const t0 = P(u, 0, yTop), t1 = P(u, span, yTop), t2 = P(u, span / 2, yTop + hR);
        const uvs = [[0, 0], [span, 0], [span / 2, hR]];
        // both windings: the outer one faces out, the inner (plaster) one faces in
        B.tri(mat, t0, t2, t1, col, [uvs[0], uvs[2], uvs[1]]); B.tri(mat, t0, t1, t2, col, uvs);
      }
    }
    if (roof.chimney) {
      const cu = roof.chimney.at ?? 0.9, cv = span / 2 + 0.3;
      const lo = P(cu - 0.35, cv - 0.3, yTop), hi = P(cu + 0.35, cv + 0.3, yTop + hR + 1.0);
      B.box(outerMat, [Math.min(lo[0], hi[0]), lo[1], Math.min(lo[2], hi[2])], [Math.max(lo[0], hi[0]), hi[1], Math.max(lo[2], hi[2])], outerCol);
      for (const k of [-0.15, 0.15]) {
        const c = P(cu + k, cv, 0);
        B.cyl('roof', c[0], c[2], 0.08, yTop + hR + 1.0, yTop + hR + 1.3, hex('#8a4a32'));
      }
    }

  }

  // ---- placement
  const yaw = (spec.yaw ?? 0) * DEG;
  const M = multiply(composeTRS([spec.at[0], 0, spec.at[1]], [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)], [1, 1, 1]), composeTRS([-W / 2, 0, -D / 2], [0, 0, 0, 1], [1, 1, 1]));
  const roomList = storeys.flatMap((st, s) => (st.rooms || []).map((r) => ({ id: r.id, rect: r.rect, storey: s, y: yOf(s), high: lofts.reduce((h, l) => (l.storey === s && l.rect[0] < r.rect[2] && l.rect[2] > r.rect[0] && l.rect[1] < r.rect[3] && l.rect[3] > r.rect[1] ? Math.max(h, l.y - yOf(s)) : h), 0) })));   // (high: a gallery's floor within it)
  return { id: spec.id, label: spec.label || spec.id, W, D, M, yaw, builder: B, doors, seats, nav, lamps, mirrors, storeys: n, yTop, rooms: roomList, openings, fires, lofts };
}

/** World footprint corners of a building spec (for the site plan's footprint region). */
export function footprint(spec) {
  const [W, D] = spec.size, yaw = (spec.yaw ?? 0) * DEG, c = Math.cos(yaw), s = Math.sin(yaw);
  return [[-W / 2, -D / 2], [W / 2, -D / 2], [W / 2, D / 2], [-W / 2, D / 2]].map(([x, z]) => [spec.at[0] + c * x + s * z, spec.at[1] - s * x + c * z]);
}

// ---------------------------------------------------------------- furniture, fixtures, fittings
// items that hang on or stand against a wall high enough to clash with a window: half widths
const WALL_ITEMS = {
  picture: (f) => (f.w ?? 0.7) / 2, screen: (f) => (f.w ?? 1.8) / 2, whiteboard: (f) => (f.w ?? 1.8) / 2,
  menuBoard: (f) => (f.w ?? 1.6) / 2, bookshelf: (f) => (f.w ?? 1.0) / 2, wardrobe: (f) => (f.w ?? 1.2) / 2,
  kitchenRun: (f) => (f.length ?? 3.0) / 2, fridge: () => 0.3, bath: (f) => (f.length ?? 1.7) / 2, basin: () => 0.3,
  coatHooks: (f) => (f.w ?? 0.9) / 2, fireplace: () => 0.85, tv: () => 0.8,
  hearth: (f) => (f.w ?? 2.4) / 2 + 0.6, tapestry: (f) => (f.w ?? 4) / 2, banner: (f) => (f.w ?? 1.2) / 2, sconce: () => 0.15,
  crockShelf: (f) => (f.w ?? 2.0) / 2
};
// Each item is built in its own frame: origin on the floor at `at`, front toward +z, rotated by
// `yaw`. It returns { block: [half width, half depth, height] } for the walk navigation, and seats.
// A chair is its own part, built in the seat's frame (Dave, 3 Dec: pushed back to stand up, tucked in
// again, seen alike by everyone): the site draws it with its own matrix. `table`: how far ahead of
// the seat point the table's edge is (hands on it to sit down and get up), if the chair is at one.
// A seat's `solid` is what it is part of, for clothes to go round (js/seating.js solids): in the seat's frame, x: its middle
// to the side of the seat point, hw: half its width, front, back: its edges, top: how high its back goes (0: none), thick: the back's.
const chairAt = (B, fr, x, z, yawOff, col = C.oak, seatCol = null, table = null) => {
  const ch = new Builder();
  ch.box('furniture', [-0.22, 0.43, -0.22], [0.22, 0.47, 0.22], seatCol || col);
  ch.box('furniture', [-0.22, 0.47, -0.24], [0.22, 0.92, -0.2], col);
  for (const sx of [-0.19, 0.19]) for (const sz of [-0.19, 0.19]) ch.box('furniture', [sx - 0.02, 0, sz - 0.02], [sx + 0.02, 0.43, sz + 0.02], col);
  return { at: [x, z], yaw: yawOff, h: 0.47, front: 0.22, solid: { hw: 0.22, front: 0.22, back: -0.24, top: 0.92, thick: 0.04 }, chair: ch, chairGroup: B.group, table };
};
const legsTable = (B, fr, w, d, h, col, top = 0.04) => {
  B.box('furniture', [-w / 2, h - top, -d / 2], [w / 2, h, d / 2], col, fr);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.box('furniture', [sx * (w / 2 - 0.06) - 0.03, 0, sz * (d / 2 - 0.06) - 0.03], [sx * (w / 2 - 0.06) + 0.03, h - top, sz * (d / 2 - 0.06) + 0.03], col.map((v) => v * 0.85), fr);
};
const BOOKS = [C.book1, C.book2, C.book3, C.book4, C.book5, C.rust, C.navy];
const IRON = hex('#2b2826'), CANDLE_LIGHT = [1.0, 0.72, 0.42];
/** A picture shown whole on a quad facing +z (x0..x1, y0..y1, z): uv 0..1, the picture's top at the top
 * (the surfaces path flips v: packages/buildings), inset a hair so the repeat's far edge does not bleed. */
// (crop: the share of the picture left off each side: the tapestry picture has a white margin, which
// showed as a grey fringe round it; Dave, 9 Dec: "The grey fringe around the tapestry looks wrong")
function wholePicture(B, mat, fr, x0, x1, y0, y1, z, crop = 0.002) {
  const T = frameFn(fr), i = crop, j = Array.isArray(crop) ? crop[1] : crop, k = Array.isArray(crop) ? crop[0] : crop;
  B.quad(mat, T([x0, y0, z]), T([x1, y0, z]), T([x1, y1, z]), T([x0, y1, z]), [1, 1, 1], [[k, j], [1 - k, j], [1 - k, 1 - j], [k, 1 - j]]);
}
/**
 * A rib vault (Dave, 9 Dec: "Chapels typically have stone vaulting in the ceilings"; the castle chapel,
 * after scenes/castle/source/altar-in-chapel.jpeg): the room's length in `bays`, each a quadripartite
 * vault of pointed arches, its webs in the walls' lining, springing at `spring` over the floor y0 and
 * rising to `crown`: in each bay, with a and b the distances from its middle across its length and its
 * width (0 there, 1 at its edges), the web's height is that of the pointed arch at min(a, b), so the groins
 * run straight from corner to corner. Ribs of dressed stone on the groins, across between the bays and
 * along the walls, a boss where the diagonals meet, and between the bays a shaft down the wall to the
 * floor, with a moulded base and a capital where the ribs spring.
 */
function ribVault(B, v, W, D, WALL, y0, crown, mat, col, block) {
  const n = v.bays ?? 4, sy = y0 + (v.spring ?? 4.5), rise = crown - sy, rho = v.point ?? 1.3;
  const x0 = WALL, x1 = W - WALL, z0 = WALL, z1 = D - WALL, bl = (x1 - x0) / n, hw = (z1 - z0) / 2, zc = (z0 + z1) / 2;
  const top = Math.sqrt(2 * rho - 1);
  const f = (r) => Math.sqrt(Math.max(0, rho * rho - (Math.min(1, r) + rho - 1) ** 2)) / top;   // 1 at the crown, 0 at the springing
  const stone = hex(v.rib || '#d8cfbd');
  const at = (xc, a, b) => [xc + a * bl / 2, sy + rise * f(Math.min(Math.abs(a), Math.abs(b))), zc + b * hw];
  const G = 16;
  for (let k = 0; k < n; k++) {
    const xc = x0 + (k + 0.5) * bl;
    // the webs: a G x G grid over the bay, each cell cut along the groin's direction in its quarter
    const P = (i, j) => at(xc, -1 + 2 * i / G, -1 + 2 * j / G);
    const uv = (p) => {
      const a = (p[0] - xc) / (bl / 2), b = (p[2] - zc) / hw, dy = crown - p[1];
      return Math.abs(b) > Math.abs(a) ? [p[2] / 3, (p[0] + Math.sign(a) * dy) / 3] : [(p[0]) / 3, (p[2] + Math.sign(b) * dy) / 3];
    };
    const tri = (a, b, c) => {
      const nrm = cross(sub(b, a), sub(c, a));
      if (nrm[1] > 0) [b, c] = [c, b];                     // seen from below
      B.tri(mat, a, b, c, col, [uv(a), uv(b), uv(c)]);
    };
    for (let i = 0; i < G; i++) for (let j = 0; j < G; j++) {
      const a = P(i, j), b = P(i + 1, j), c = P(i + 1, j + 1), d = P(i, j + 1);
      const same = (i < G / 2) === (j < G / 2);             // the groin a = b or a = -b
      if (same) { tri(a, b, c); tri(a, c, d); } else { tri(a, b, d); tri(b, c, d); }
    }
    // diagonal ribs, corner to boss
    const rib = (pts, w, h) => { for (let q = 0; q + 1 < pts.length; q++) B.beam('dressed', add(pts[q], [0, -h / 2 + 0.03, 0]), add(pts[q + 1], [0, -h / 2 + 0.03, 0]), w, h, stone); };
    for (const [sa, sb] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const pts = []; for (let q = 0; q <= 14; q++) { const t = 1 - q / 14; pts.push(at(xc, sa * t, sb * t)); }
      rib(pts, 0.2, 0.2);
    }
    // the wall ribs along the side walls
    for (const sb of [-1, 1]) { const pts = []; for (let q = 0; q <= 16; q++) pts.push(add(at(xc, -1 + 2 * q / 16, sb), [0, 0, -sb * 0.07])); rib(pts, 0.14, 0.16); }
    // the boss
    B.box('dressed', [xc - 0.2, crown - 0.24, zc - 0.2], [xc + 0.2, crown - 0.02, zc + 0.2], stone.map((c) => c * 0.92));
    B.cyl('furniture', xc, zc, 0.13, crown - 0.27, crown - 0.24, hex('#b8913a'), null, 10);
  }
  // transverse ribs between the bays and against the end walls, and the shafts that carry them
  for (let k = 0; k <= n; k++) {
    const x = x0 + k * bl, end = k === 0 || k === n, xr = x + (k === 0 ? 0.1 : k === n ? -0.1 : 0);
    const pts = []; for (let q = 0; q <= 24; q++) { const b = -1 + 2 * q / 24; pts.push([xr, sy + rise * f(Math.abs(b)) - 0.13, zc + b * hw]); }
    for (let q = 0; q + 1 < pts.length; q++) B.beam('dressed', pts[q], pts[q + 1], end ? 0.2 : 0.34, 0.26, stone);
    for (const z of [z0, z1]) {
      const zs = z + (z === z0 ? 0.04 : -0.04), xs = xr + (k === 0 ? 0.08 : k === n ? -0.08 : 0), r = end ? 0.13 : 0.18;
      // (as prisms: their stone mapped in metres; a cylinder stretches it once up each side)
      const ring = (rr) => Array.from({ length: 12 }, (_, q) => [xs + rr * Math.cos(q * Math.PI / 6), zs + rr * Math.sin(q * Math.PI / 6)]);
      B.prism('dressed', ring(r + 0.08), y0, y0 + 0.32, stone);                                // the base
      B.prism('dressed', ring(r + 0.05), y0 + 0.32, y0 + 0.4, stone);
      B.prism('dressed', ring(r), y0 + 0.4, sy - 0.35, stone);                                 // the shaft
      B.prism('dressed', ring(r + 0.04), sy - 0.42, sy - 0.35, stone);                         // necking
      B.box('dressed', [xs - r - 0.12, sy - 0.35, zs - r - 0.12], [xs + r + 0.12, sy - 0.05, zs + r + 0.12], stone);   // the capital
      B.box('dressed', [xs - r - 0.16, sy - 0.05, zs - r - 0.16], [xs + r + 0.16, sy + 0.04, zs + r + 0.16], stone);  // its abacus
      block([xs - r - 0.08, y0, zs - r - 0.08], [xs + r + 0.08, y0 + 2, zs + r + 0.08]);
    }
  }
}
/** A candle (cream, height h) standing at (x, y, z) in the frame, with its flame (two crossed quads). */
function candle(B, fr, x, y, z, h, holder = null) {
  if (holder) { B.cyl('furniture', x, z, 0.05, y, y + 0.02, holder, fr, 8); B.cyl('furniture', x, z, 0.012, y + 0.02, y + 0.08, holder, fr, 6); y += 0.08; }
  B.cyl('furniture', x, z, 0.022, y, y + h, hex('#efe6cf'), fr, 8);
  flame(B, fr, x, y + h - 0.005, z, 0.03, 0.09);
}
/** A flame: two crossed vertical quads, uv 0..1 (x across, y up), half width hw and height h. */
function flame(B, fr, x, y, z, hw, h) {
  const T = frameFn(fr);
  for (const [dx, dz] of [[1, 0], [0, 1]]) {
    B.quad('fire', T([x - dx * hw, y, z - dz * hw]), T([x + dx * hw, y, z + dz * hw]), T([x + dx * hw, y + h, z + dz * hw]), T([x - dx * hw, y + h, z - dz * hw]), [1, 1, 1], [[0, 0], [1, 0], [1, 1], [0, 1]]);
  }
}
/** A trestle table w long (x) and d deep: an oak top on two trestles and a stretcher. */
function trestle(B, fr, w, d, lit = false) {
  // (lit: its top in squares, for the light of the candles on it)
  if (lit) { const n = Math.round(w / 0.2), m = 5; for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) B.box('oak*', [-w / 2 + w * i / n, 0.71, -d / 2 + d * j / m], [-w / 2 + w * (i + 1) / n, 0.78, -d / 2 + d * (j + 1) / m], [1, 1, 1], fr, 'Yy' + (i ? '' : 'x') + (i < n - 1 ? '' : 'X') + (j ? '' : 'z') + (j < m - 1 ? '' : 'Z')); }
  else B.box('oak', [-w / 2, 0.71, -d / 2], [w / 2, 0.78, d / 2], C.white, fr);
  for (const sx of [-1, 1]) {
    const x = sx * (w / 2 - 0.45);
    B.box('oak', [x - 0.04, 0.08, -d * 0.28], [x + 0.04, 0.71, d * 0.28], C.white, fr);
    B.box('oak', [x - 0.06, 0, -d / 2 + 0.05], [x + 0.06, 0.09, d / 2 - 0.05], C.white, fr);
    B.box('oak', [x - 0.06, 0.64, -d / 2 + 0.08], [x + 0.06, 0.71, d / 2 - 0.08], C.white, fr);
  }
  B.box('oak', [-w / 2 + 0.4, 0.3, -0.04], [w / 2 - 0.4, 0.38, 0.04], C.white, fr);
}
/**
 * Candlelight laid into what has been built since `since` (candlelight.from(B)): each corner's colour raised by the candles near
 * it, [x, y, z, strength] in the building's frame. It costs nothing to draw, where every lamp costs each pixel of its room
 * (about 0.3 ms a frame in the castle's hall on an M2, 26 Dec). Only for tinted materials ('oak*') and plain ones.
 */
function candlelight(B, since, candles, reach = 2.2) {
  for (const [key, g] of B.groups) {
    if (!/furniture|fabric|\*$/.test(g.mat)) continue;
    for (let i = since.get(key) || 0; i < g.p.length / 3; i++) {
      const p = [g.p[i * 3], g.p[i * 3 + 1], g.p[i * 3 + 2]]; let t = 0;
      for (const [x, y, z, k] of candles) {
        const d = [x - p[0], y - p[1], z - p[2]], r2 = d[0] ** 2 + d[1] ** 2 + d[2] ** 2; if (r2 > reach * reach) continue;
        const nl = Math.max(0, (d[0] * g.n[i * 3] + d[1] * g.n[i * 3 + 1] + d[2] * g.n[i * 3 + 2]) / Math.sqrt(r2 + 1e-6)) * 0.9 + 0.1, w = 1 - (r2 / reach ** 2) ** 2;
        t += k * nl * w * w / (r2 + 0.12);
      }
      for (let c = 0; c < 3; c++) g.c[i * 4 + c] *= 1 + t * CANDLE_LIGHT[c] ** 1.4;
    }
  }
}
candlelight.from = (B) => new Map([...B.groups].map(([k, g]) => [k, g.p.length / 3]));
/** A turned piece (a plate, a mug) of the outline prof, [radius, height] from the bottom up and round, at (x, y, z), smoothly shaded. */
function turned(B, fr, x, y, z, prof, col, sides = 12, mat = 'furniture') {
  const T = frameFn(fr), g = B.arr(mat), o = T([0, 0, 0]);
  for (let i = 0; i + 1 < prof.length; i++) {
    const [r0, y0] = prof[i], [r1, y1] = prof[i + 1], l = Math.hypot(r1 - r0, y1 - y0) || 1, nr = (y1 - y0) / l, ny = -(r1 - r0) / l, b = g.p.length / 3;
    for (let k = 0; k <= sides; k++) {
      const a = (2 * Math.PI * k) / sides, c = Math.cos(a), s = Math.sin(a), n = sub(T([c * nr, ny, s * nr]), o);
      for (const [r, h] of [[r0, y0], [r1, y1]]) { g.p.push(...T([x + r * c, y + h, z + r * s])); g.n.push(...n); g.uv.push(k / sides, h); g.c.push(...col, 1); }
      if (k < sides) { const q = b + k * 2; g.i.push(q, q + 1, q + 2, q + 2, q + 1, q + 3); }
    }
  }
}
/**
 * A trestle table laid for a meal (Dave, 26 Dec: "We could likewise add plates, mugs and candles to the hall tables similar to
 * the picture"): at most places a pewter plate or a wooden trencher and a mug, and down the middle jugs, candles, bowls and
 * loaves. The same each time: its own random numbers, from where the table stands.
 */
function layTable(B, f, fr, w, d, sides) {
  const R = rng(Math.round(f.at[0] * 131 + f.at[1] * 977)), top = 0.78, pewter = hex('#8e877b'), wood = hex('#8a6238'), clay = [C.terracotta, hex('#7c4a30'), hex('#9a7b52')];
  const plate = [[0, 0.004], [0.07, 0.004], [0.115, 0.018], [0.118, 0.021], [0.11, 0.02], [0.07, 0.009], [0, 0.009]];
  const mug = (r, h) => [[r * 0.95, 0], [r, h * 0.15], [r * 0.9, h * 0.6], [r, h], [r * 0.86, h], [r * 0.8, h * 0.35], [0, h * 0.35]];
  const n = Math.max(1, Math.floor((w - 0.4) / 0.62)), T = frameFn(fr), candles = [];
  for (const sd of sides) for (let k = 0; k < n; k++) {
    const x = -(w - 0.4) / 2 + (w - 0.4) * (k + 0.5) / n + 0.05 * (R() - 0.5), z = sd * (d / 2 - 0.16);
    if (R() < 0.75) turned(B, fr, x, top, z, plate, R() < 0.7 ? pewter : wood, 16);
    if (R() < 0.8) {
      const mx = x + 0.19 * (R() < 0.8 ? -sd : sd), mz = sd * (d / 2 - 0.24 - 0.05 * R()), r = 0.038 + 0.008 * R(), h = 0.1 + 0.03 * R(), col = R() < 0.5 ? pewter : clay[Math.floor(R() * 3)], a = R() * 6.3, c = Math.cos(a), s = Math.sin(a);
      turned(B, fr, mx, top, mz, mug(r, h), col, 10);
      const e = (q, y) => T([mx + c * q, top + y, mz + s * q]);                    // (its handle)
      B.beam('furniture', e(r * 0.9, h * 0.82), e(r + 0.03, h * 0.7), 0.012, 0.01, col); B.beam('furniture', e(r + 0.03, h * 0.74), e(r + 0.03, h * 0.3), 0.012, 0.01, col); B.beam('furniture', e(r + 0.03, h * 0.32), e(r * 0.9, h * 0.22), 0.012, 0.01, col);
    }
  }
  const m = Math.max(3, Math.round(w / 0.75));
  for (let k = 0; k < m; k++) {
    const x = -w / 2 + w * (k + 0.5) / m + 0.12 * (R() - 0.5), z = 0.1 * (R() - 0.5), u = R();
    if (k % 3 === 1) { turned(B, fr, x, top, z, [[0.06, 0], [0.055, 0.015], [0.015, 0.03], [0.014, 0.12], [0.034, 0.135], [0.034, 0.145], [0, 0.145]], pewter, 10); const h = 0.14 + 0.08 * R(); candle(B, fr, x, top + 0.14, z, h); candles.push([...T([x, top + 0.2 + h, z]), 0.75]); }
    else if (u < 0.45) { const h = 0.22 + 0.05 * R(), col = u < 0.2 ? pewter : clay[Math.floor(R() * 3)]; turned(B, fr, x, top, z, [[0.05, 0], [0.085, h * 0.3], [0.08, h * 0.5], [0.042, h * 0.8], [0.052, h], [0.04, h], [0.032, h * 0.8], [0, h * 0.7]], col, 12);
      const e = (q, y) => T([x + q, top + y, z]); B.beam('furniture', e(0.045, h * 0.9), e(0.105, h * 0.78), 0.018, 0.014, col); B.beam('furniture', e(0.105, h * 0.81), e(0.078, h * 0.42), 0.018, 0.014, col); }
    else if (u < 0.75) turned(B, fr, x, top, z, [[0.05, 0], [0.11, 0.05], [0.125, 0.075], [0.115, 0.075], [0.09, 0.035], [0, 0.025]], wood, 14);
    else { turned(B, fr, x, top, z, [[0.13, 0], [0.13, 0.012], [0, 0.012]], wood, 14); turned(B, fr, x, top + 0.012, z, [[0.08, 0], [0.1, 0.025], [0.085, 0.055], [0.045, 0.075], [0, 0.08]], hex('#a8703a'), 12); }   // (a loaf on its board)
  }
  return candles;
}
/** A three-legged stool at (x, z), its seat h high, turned by a (the chess package's stool, in building boxes). */
function threeLegStool(B, fr, x, z, h, a) {
  B.cyl('oak', x, z, 0.17, h - 0.04, h, C.white, fr, 14);
  for (let k = 0; k < 3; k++) { const t = a + (2 * Math.PI * k) / 3, lx = x + 0.12 * Math.cos(t), lz = z + 0.12 * Math.sin(t); B.box('oak', [lx - 0.018, 0, lz - 0.018], [lx + 0.018, h - 0.04, lz + 0.018], C.white, fr); }
}
/** A plank bench w long at z, seat 0.46 high. */
function bench(B, fr, w, z) {
  B.box('oak', [-w / 2, 0.4, z - 0.17], [w / 2, 0.46, z + 0.17], C.white, fr);
  for (const sx of [-1, 1]) B.box('oak', [sx * (w / 2 - 0.3) - 0.04, 0, z - 0.15], [sx * (w / 2 - 0.3) + 0.04, 0.4, z + 0.15], C.white, fr);
}
const benchSeats = (w, z, yaw, table = null) => {
  const n = Math.max(1, Math.floor(w / 0.62)), out = [];
  for (let k = 0; k < n; k++) { const x = -w / 2 + w * (k + 0.5) / n; out.push({ at: [x, z], yaw, h: 0.46, front: 0.17, table, solid: { x: -x * Math.cos(yaw), hw: w / 2, front: 0.17, back: -0.17, top: 0 } }); }
  return out;
};
/** A log from p0 to p1 (building frame), radius r: an eight-sided prism, its underside charred. */
function log(B, P, p0, p1, r, bark, char) {
  const a = P(...p0), b = P(...p1), ax = norm(sub(b, a));
  let s1 = norm(cross(ax, [0, 1, 0])); const s2 = norm(cross(s1, ax));
  const ring = (c) => Array.from({ length: 8 }, (_, k) => { const t = (k / 8) * 2 * Math.PI; return add(c, add(mul(s1, Math.cos(t) * r), mul(s2, Math.sin(t) * r))); });
  const A = ring(a), Bq = ring(b);
  for (let k = 0; k < 8; k++) {
    const k1 = (k + 1) % 8, low = Math.sin(((k + 0.5) / 8) * 2 * Math.PI) < -0.2;
    B.quad('furniture', A[k], A[k1], Bq[k1], Bq[k], low ? char : bark);
  }
  for (const [c, R, flip] of [[a, A, true], [b, Bq, false]]) for (let k = 0; k < 8; k++) {
    const k1 = (k + 1) % 8;
    if (flip) B.tri('furniture', c, R[k1], R[k], hex('#6b4a2c'), [[0, 0], [1, 0], [0, 1]]); else B.tri('furniture', c, R[k], R[k1], hex('#6b4a2c'), [[0, 0], [1, 0], [0, 1]]);
  }
}
/** A great hearth against the wall (back at z 0, facing +z): dressed-stone jambs and lintel under a
 * dressed-stone hood, tapering up to a chimney breast that runs to the ceiling; a sooty firebox, a raised hearthstone,
 * andirons, logs, glowing embers and flames, and a lamp that flickers with the fire. */
function medievalHearth(B, f, fr, ceiling) {
  const w = f.w ?? 2.4, oh = f.h ?? 1.7, dep = f.d ?? 1.0, jw = 0.45, hood = Math.min(ceiling, f.hood ?? ceiling), lh = 0.38;
  const W2 = w / 2 + jw, soot = hex('#1d1a18'), sootish = hex('#3a3430');
  // jambs and lintel (dressed stone), a moulded shelf over the lintel
  for (const sx of [-1, 1]) B.box('dressed', [sx > 0 ? w / 2 : -W2, 0, 0], [sx > 0 ? W2 : -w / 2, oh, dep], C.white, fr);
  B.box('dressed', [-W2, oh, 0], [W2, oh + lh, dep], C.white, fr);
  B.box('dressed', [-W2 - 0.08, oh + lh, -0.0], [W2 + 0.08, oh + lh + 0.12, dep + 0.1], C.white, fr);
  // the hood: steps in from the shelf to a chimney breast that runs up to the ceiling
  const y1 = oh + lh + 0.12, y2 = Math.min(hood, y1 + 1.6);
  const T = frameFn(fr), wTop = W2 - 0.45, dTop = dep * 0.55;
  const P = (x, y, z) => T([x, y, z]);
  const rs = 'dressed';
  B.quad(rs, P(-W2, y1, dep), P(W2, y1, dep), P(wTop, y2, dTop), P(-wTop, y2, dTop), C.white, [[-W2, y1], [W2, y1], [wTop, y2], [-wTop, y2]]);
  B.quad(rs, P(-W2, y1, 0), P(-W2, y1, dep), P(-wTop, y2, dTop), P(-wTop, y2, 0), C.white, [[0, y1], [dep, y1], [dTop, y2], [0, y2]]);
  B.quad(rs, P(W2, y1, dep), P(W2, y1, 0), P(wTop, y2, 0), P(wTop, y2, dTop), C.white, [[dep, y1], [0, y1], [0, y2], [dTop, y2]]);
  if (hood > y2) B.box(rs, [-wTop, y2, 0], [wTop, hood, dTop], C.white, fr, 'xXZ');
  // the firebox: sooty back, sides and throat; the hearthstone, raised a little and running forward
  B.box('furniture', [-w / 2, 0, 0], [w / 2, oh, 0.02], soot, fr, 'Z');
  for (const sx of [-1, 1]) B.box('furniture', [sx * w / 2 - 0.01, 0, 0], [sx * w / 2 + 0.01, oh, dep], sootish, fr, sx > 0 ? 'x' : 'X');
  B.box('furniture', [-w / 2, oh - 0.01, 0], [w / 2, oh + 0.01, dep], soot, fr, 'y');
  B.box('dressed', [-W2 - 0.2, 0, 0], [W2 + 0.2, 0.08, dep + 0.9], C.white, fr);
  // andirons, logs across them, embers beneath, flames over
  const fy = 0.08;
  // andirons: an iron bar from the back to an upright at the front, on small feet
  for (const sx of [-0.42, 0.42]) {
    const x = sx * w / 2;
    B.beam('furniture', P(x, fy + 0.12, 0.15), P(x, fy + 0.16, dep - 0.18), 0.035, 0.035, IRON);
    B.cyl('furniture', x, dep - 0.18, 0.025, fy, fy + 0.42, IRON, fr, 6);
    B.cyl('furniture', x, dep - 0.18, 0.04, fy + 0.42, fy + 0.47, IRON, fr, 8);
    for (const z of [0.15, dep - 0.18]) B.box('furniture', [x - 0.06, fy, z - 0.02], [x + 0.06, fy + 0.12, z + 0.02], IRON, fr);
  }
  // logs: charred, each a rounded prism of eight sides along its length, lying across the andirons
  const bark = hex('#2a1f17'), char = hex('#140f0c');
  const logs = [[-0.1, 0.2, 0.3, 0.1, 0.15], [0.05, 0.22, 0.6, 0.09, -0.12], [0.0, 0.36, 0.45, 0.085, 0.05], [-0.35, 0.1, 0.75, 0.07, 0.4]];
  for (const [x, y, z, r, a] of logs) log(B, P, [x - 0.7, fy + y, z - a], [x + 0.7, fy + y + 0.03, z + a], r, bark, char);
  const ew = w / 2 - 0.15;
  B.quad('embers', P(-ew, fy + 0.02, dep - 0.1), P(ew, fy + 0.02, dep - 0.1), P(ew, fy + 0.02, 0.1), P(-ew, fy + 0.02, 0.1), C.white, [[-ew, dep - 0.1], [ew, dep - 0.1], [ew, 0.1], [-ew, 0.1]]);
  for (const [x, z, hw, h] of [[-0.45, 0.45, 0.32, 0.75], [0.05, 0.55, 0.38, 0.95], [0.5, 0.45, 0.3, 0.7], [-0.15, 0.3, 0.3, 0.65], [0.3, 0.7, 0.25, 0.55]]) flame(B, fr, x, fy + 0.25, z, hw, h);
  // smoke (Dave, 9 Dec: "Add a crackling fire sound and some smoke"): wisps curling up from the fire into
  // the throat under the lintel and up the chimney (crossed quads). uv x: whole numbers pick the strength
  // (0 the wisps; 1 fainter), the fraction across
  const sq = (x0, x1, y0, y1, z0, z1, k) => B.quad('smoke', P(x0, y0, z0), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z0), C.white, [[k, 0], [k + 1, 0], [k + 1, 1], [k, 1]]);
  sq(-w / 2 + 0.2, w / 2 - 0.2, fy + 0.7, oh + 0.3, dep * 0.45, dep * 0.45, 0);
  sq(-0.15, 0.15, fy + 0.7, oh + 0.3, 0.12, dep - 0.1, 0);
  return {
    fire: [0, fy + 0.5, dep * 0.5],
    block: [W2 + 0.2, dep + 0.9, oh],
    lamp: { pos: [0, fy + 0.7, dep + 0.6], intensity: f.intensity ?? 9, range: f.range ?? 16, colour: [1.0, 0.52, 0.22], flicker: 1 }
  };
}

/** The furniture by type (tools/check-activity.mjs --places asks each its size and seats). */
export const FURNITURE = {
  table: (B, f, fr) => { const w = f.w ?? 1.6, d = f.d ?? 0.9; legsTable(B, fr, w, d, 0.75, f.colour ? hex(f.colour) : C.oak); return { block: [w / 2, d / 2, 0.75] }; },
  diningSet: (B, f, fr) => {
    const w = f.w ?? 1.6, d = f.d ?? 0.9; legsTable(B, fr, w, d, 0.75, C.oak);
    const seats = [];
    const per = Math.max(1, Math.round(w / 0.7));
    for (let k = 0; k < per; k++) {
      const x = -w / 2 + w * (k + 0.5) / per;
      seats.push(chairAt(B, fr, x, -d / 2 - 0.3, 0, C.walnut, C.sage, 0.3), chairAt(B, fr, x, d / 2 + 0.3, Math.PI, C.walnut, C.sage, 0.3));
    }
    return { block: [w / 2, d / 2, 0.75], seats };
  },
  meetingTable: (B, f, fr) => {
    const w = f.w ?? 4, d = f.d ?? 1.3; legsTable(B, fr, w, d, 0.74, C.walnut, 0.05);
    const seats = [];
    const per = Math.max(1, Math.round(w / 0.85));
    for (let k = 0; k < per; k++) {
      const x = -w / 2 + w * (k + 0.5) / per;
      seats.push(chairAt(B, fr, x, -d / 2 - 0.35, 0, C.darkgrey, C.navy, 0.35), chairAt(B, fr, x, d / 2 + 0.35, Math.PI, C.darkgrey, C.navy, 0.35));
    }
    seats.push(chairAt(B, fr, -w / 2 - 0.4, 0, Math.PI / 2, C.darkgrey, C.navy, 0.4), chairAt(B, fr, w / 2 + 0.4, 0, -Math.PI / 2, C.darkgrey, C.navy, 0.4));
    return { block: [w / 2, d / 2, 0.74], seats };
  },
  chair: (B, f, fr) => ({ seats: [chairAt(B, fr, 0, 0, 0, f.colour ? hex(f.colour) : C.oak)] }),
  stool: (B, f, fr) => { B.cyl('furniture', 0, 0, 0.18, 0.72, 0.76, C.walnut, fr); B.cyl('furniture', 0, 0, 0.025, 0, 0.72, C.steel, fr, 6); B.cyl('furniture', 0, 0, 0.2, 0, 0.02, C.steel, fr); return { seats: [{ at: [0, 0], yaw: 0, h: 0.76, front: 0.18, solid: { hw: 0.18, front: 0.18, back: -0.18, top: 0 } }] }; },
  cafeSet: (B, f, fr, { R }) => {
    B.cyl('furniture', 0, 0, 0.38, 0.72, 0.75, C.white, fr, 16);
    B.cyl('furniture', 0, 0, 0.03, 0.05, 0.72, C.black, fr, 6);
    B.cyl('furniture', 0, 0, 0.25, 0, 0.05, C.black, fr, 12);
    const k = f.chairs ?? 3, seats = [], a0 = R() * Math.PI;
    for (let i = 0; i < k; i++) {
      const a = a0 + (2 * Math.PI * i) / k;
      seats.push(chairAt(B, fr, Math.sin(a) * 0.62, Math.cos(a) * 0.62, a + Math.PI, C.black, C.teal, 0.24));
    }
    // a cup or two
    for (let i = 0; i < 1 + (R() < 0.5); i++) B.cyl('furniture', (R() - 0.5) * 0.3, (R() - 0.5) * 0.3, 0.045, 0.75, 0.84, C.white, fr, 8);
    return { block: [0.4, 0.4, 0.75], seats };
  },
  sofa: (B, f, fr) => {
    const w = f.w ?? 2.0, col = f.colour ? hex(f.colour) : C.sage;
    B.box('fabric', [-w / 2, 0.1, -0.45], [w / 2, 0.42, 0.45], col, fr);
    B.box('fabric', [-w / 2, 0.42, -0.45], [w / 2, 0.85, -0.22], col, fr);
    for (const sx of [-1, 1]) B.box('fabric', [sx > 0 ? w / 2 - 0.18 : -w / 2, 0.42, -0.45], [sx > 0 ? w / 2 : -w / 2 + 0.18, 0.62, 0.45], col, fr);
    const nc = Math.max(2, Math.round((w - 0.36) / 0.6));
    for (let k = 0; k < nc; k++) { const a = -w / 2 + 0.18 + (w - 0.36) * k / nc; B.box('fabric', [a + 0.01, 0.42, -0.22], [a + (w - 0.36) / nc - 0.01, 0.5, 0.43], col.map((v) => v * 1.1), fr); }
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.box('furniture', [sx * (w / 2 - 0.05) - 0.02, 0, sz * 0.4 - 0.02], [sx * (w / 2 - 0.05) + 0.02, 0.1, sz * 0.4 + 0.02], C.walnut, fr);
    const seats = [];
    // the cushions reach z 0.43, so a sitter's front edge is 0.38 ahead of the seat point
    for (let k = 0; k < nc; k++) { const x = -w / 2 + 0.18 + (w - 0.36) * (k + 0.5) / nc; seats.push({ at: [x, 0.05], yaw: 0, h: 0.5, front: 0.38, solid: { x: -x, hw: w / 2, front: 0.38, back: -0.5, top: 0.85, thick: 0.23 } }); }
    return { block: [w / 2, 0.45, 0.85], seats };
  },
  armchair: (B, f, fr) => {
    const col = f.colour ? hex(f.colour) : C.mustard;
    B.box('fabric', [-0.42, 0.1, -0.42], [0.42, 0.42, 0.42], col, fr);
    B.box('fabric', [-0.42, 0.42, -0.42], [0.42, 0.95, -0.22], col, fr);
    for (const sx of [-1, 1]) B.box('fabric', [sx > 0 ? 0.26 : -0.42, 0.42, -0.42], [sx > 0 ? 0.42 : -0.26, 0.64, 0.42], col, fr);
    B.box('fabric', [-0.26, 0.42, -0.22], [0.26, 0.5, 0.4], col.map((v) => v * 1.1), fr);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.box('furniture', [sx * 0.37 - 0.02, 0, sz * 0.37 - 0.02], [sx * 0.37 + 0.02, 0.1, sz * 0.37 + 0.02], C.walnut, fr);
    return { block: [0.42, 0.42, 0.95], seats: [{ at: [0, 0.05], yaw: 0, h: 0.5, front: 0.37, solid: { hw: 0.42, front: 0.37, back: -0.47, top: 0.95, thick: 0.2 } }] };
  },
  coffeeTable: (B, f, fr) => { legsTable(B, fr, f.w ?? 1.0, f.d ?? 0.55, 0.42, C.walnut, 0.04); B.box('furniture', [-0.2, 0.42, -0.1], [0.05, 0.46, 0.12], C.book2, fr); return { block: [(f.w ?? 1.0) / 2, (f.d ?? 0.55) / 2, 0.42] }; },
  bed: (B, f, fr) => {
    const w = f.w ?? 1.5, l = 2.05;
    B.box('furniture', [-w / 2 - 0.04, 0, -l / 2], [w / 2 + 0.04, 0.3, l / 2], C.oak, fr);             // base
    B.box('furniture', [-w / 2 - 0.04, 0, -l / 2 - 0.04], [w / 2 + 0.04, 1.05, -l / 2 + 0.02], C.oak, fr); // headboard
    B.box('fabric', [-w / 2, 0.3, -l / 2 + 0.03], [w / 2, 0.52, l / 2 - 0.02], C.white, fr);             // mattress
    B.box('fabric', [-w / 2 - 0.02, 0.48, -l / 2 + 0.6], [w / 2 + 0.02, 0.58, l / 2], f.colour ? hex(f.colour) : C.duvet, fr);
    const np = w > 1.2 ? 2 : 1;
    for (let k = 0; k < np; k++) { const a = -w / 2 + 0.08 + (w - 0.16) * k / np; B.box('fabric', [a + 0.02, 0.52, -l / 2 + 0.08], [a + (w - 0.16) / np - 0.02, 0.66, -l / 2 + 0.5], C.linen, fr); }
    return { block: [w / 2 + 0.04, l / 2, 0.6], seats: [{ at: [0, 0.7], yaw: Math.PI / 2, h: 0.52, solid: { x: 0.7, hw: l / 2, front: w / 2 + 0.04, back: -w / 2 - 0.04, top: 0 } }] };
  },
  bedside: (B, f, fr) => {
    B.box('furniture', [-0.22, 0, -0.2], [0.22, 0.55, 0.2], C.oak, fr);
    B.box('furniture', [-0.18, 0.3, 0.2], [0.18, 0.31, 0.205], C.walnut, fr);
    B.cyl('furniture', 0.05, -0.02, 0.06, 0.55, 0.85, C.cream, fr, 8);
    B.cyl('lamp', 0.05, -0.02, 0.13, 0.85, 1.02, C.linen, fr, 10);
    return { block: [0.22, 0.2, 0.55], lamp: { pos: [0.05, 0.92, -0.02], intensity: 0.6, range: 3 } };
  },
  wardrobe: (B, f, fr) => {
    const w = f.w ?? 1.2;
    B.box('furniture', [-w / 2, 0, -0.3], [w / 2, 2.0, 0.3], f.colour ? hex(f.colour) : C.painted, fr);
    B.box('furniture', [-0.005, 0.05, 0.3], [0.005, 1.95, 0.305], C.grey, fr);
    for (const sx of [-0.05, 0.05]) B.box('furniture', [sx - 0.008, 0.95, 0.3], [sx + 0.008, 1.2, 0.33], C.chrome, fr);
    return { block: [w / 2, 0.3, 2.0] };
  },
  drawers: (B, f, fr) => {
    const w = f.w ?? 0.9;
    B.box('furniture', [-w / 2, 0, -0.23], [w / 2, 0.82, 0.23], C.oak, fr);
    for (let k = 0; k < 4; k++) { const y = 0.08 + k * 0.19; B.box('furniture', [-w / 2 + 0.03, y, 0.23], [w / 2 - 0.03, y + 0.16, 0.24], C.oak.map((v) => v * 1.08), fr); B.box('furniture', [-0.08, y + 0.07, 0.24], [0.08, y + 0.09, 0.26], C.chrome, fr); }
    return { block: [w / 2, 0.23, 0.82] };
  },
  bookshelf: (B, f, fr, { R }) => {
    const w = f.w ?? 1.0, h = f.h ?? 1.9, col = f.colour ? hex(f.colour) : C.painted;
    B.box('furniture', [-w / 2, 0, -0.16], [-w / 2 + 0.02, h, 0.16], col, fr); B.box('furniture', [w / 2 - 0.02, 0, -0.16], [w / 2, h, 0.16], col, fr);
    B.box('furniture', [-w / 2, 0, -0.16], [w / 2, h, -0.15], col.map((v) => v * 0.9), fr);
    const shelves = Math.round(h / 0.38);
    for (let k = 0; k <= shelves; k++) {
      const y = Math.min(h - 0.02, k * h / shelves);
      B.box('furniture', [-w / 2, y, -0.16], [w / 2, y + 0.02, 0.16], col, fr);
      if (k === shelves) continue;
      let x = -w / 2 + 0.04;
      while (x < w / 2 - 0.08) {
        const bw = 0.025 + 0.03 * R(), bh = 0.2 + 0.12 * R();
        if (R() < 0.12) { x += 0.08; continue; }
        B.box('furniture', [x, y + 0.02, -0.13], [x + bw, y + 0.02 + bh, 0.1 + 0.04 * R()], BOOKS[Math.floor(R() * BOOKS.length)], fr);
        x += bw + 0.003;
      }
    }
    return { block: [w / 2, 0.16, h] };
  },
  desk: (B, f, fr) => {
    const w = f.w ?? 1.2; legsTable(B, fr, w, 0.6, 0.74, C.oak);
    B.box('furniture', [-0.2, 0.74, -0.25], [0.2, 0.75, -0.02], C.darkgrey, fr);          // laptop base
    B.box('furniture', [-0.2, 0.75, -0.26], [0.2, 0.99, -0.25], C.screen, fr);
    B.cyl('furniture', w / 2 - 0.15, -0.15, 0.05, 0.74, 1.15, C.black, fr, 6);
    return { block: [w / 2, 0.3, 0.74], seats: [chairAt(B, fr, 0, 0.55, Math.PI, C.black, C.navy)] };
  },
  kitchenRun: (B, f, fr) => {
    const L = f.length ?? 3.0, top = hex(f.worktop || '#3b3b3b'), cab = hex(f.colour || '#5f7a74');
    B.box('furniture', [-L / 2, 0.1, -0.3], [L / 2, 0.88, 0.28], cab, fr);
    B.box('furniture', [-L / 2, 0, -0.3], [L / 2, 0.1, 0.22], C.darkgrey, fr);                 // plinth
    B.box('furniture', [-L / 2, 0.88, -0.3], [L / 2, 0.92, 0.3], top, fr);                    // worktop
    const nd = Math.round(L / 0.6);
    for (let k = 0; k < nd; k++) {
      const a = -L / 2 + L * k / nd, b = -L / 2 + L * (k + 1) / nd;
      B.box('furniture', [a + 0.005, 0.12, 0.28], [b - 0.005, 0.86, 0.29], cab.map((v) => v * 1.06), fr);
      B.box('furniture', [(a + b) / 2 - 0.1, 0.78, 0.29], [(a + b) / 2 + 0.1, 0.8, 0.31], C.chrome, fr);
      B.box('furniture', [a + 0.005, 1.45, -0.3], [b - 0.005, 2.15, 0.05], cab.map((v) => v * 1.12), fr);   // wall cabinets
    }
    // sink with tap, hob, splashback, oven front
    const sx = f.sink ?? -L / 4, hx = f.hob ?? L / 4;
    B.box('furniture', [sx - 0.3, 0.921, -0.2], [sx + 0.3, 0.925, 0.2], C.chrome, fr);
    B.box('furniture', [sx - 0.25, 0.9, -0.16], [sx + 0.25, 0.926, 0.16], C.darkgrey, fr);
    B.cyl('furniture', sx, -0.24, 0.015, 0.92, 1.2, C.chrome, fr, 6); B.box('furniture', [sx - 0.015, 1.18, -0.24], [sx + 0.015, 1.2, -0.08], C.chrome, fr);
    B.box('furniture', [hx - 0.3, 0.92, -0.25], [hx + 0.3, 0.93, 0.25], C.black, fr);
    for (const [dx, dz] of [[-0.14, -0.12], [0.14, -0.12], [-0.14, 0.12], [0.14, 0.12]]) B.cyl('furniture', hx + dx, dz, 0.08, 0.93, 0.935, C.darkgrey, fr, 12);
    B.box('furniture', [hx - 0.3, 0.15, 0.29], [hx + 0.3, 0.75, 0.3], C.black, fr);
    B.box('tiles', [-L / 2, 0.92, -0.3], [L / 2, 1.45, -0.29], C.white, fr);
    B.box('furniture', [hx - 0.3, 1.45, -0.3], [hx + 0.3, 1.6, 0.1], C.steel, fr);              // cooker hood
    return { block: [L / 2, 0.3, 0.92] };
  },
  fridge: (B, f, fr) => { B.box('furniture', [-0.3, 0, -0.32], [0.3, 1.85, 0.32], C.white, fr); B.box('furniture', [-0.3, 1.2, 0.32], [0.3, 1.21, 0.325], C.grey, fr); B.box('furniture', [0.22, 0.9, 0.32], [0.24, 1.5, 0.36], C.chrome, fr); return { block: [0.3, 0.32, 1.85] }; },
  island: (B, f, fr) => { const w = f.w ?? 1.6; B.box('furniture', [-w / 2, 0, -0.4], [w / 2, 0.88, 0.4], hex('#5f7a74'), fr); B.box('furniture', [-w / 2 - 0.05, 0.88, -0.45], [w / 2 + 0.05, 0.92, 0.45], C.oak, fr); return { block: [w / 2, 0.45, 0.92] }; },
  cafeCounter: (B, f, fr) => {
    const L = f.length ?? 3.0;
    B.box('furniture', [-L / 2, 0, -0.35], [L / 2, 1.0, 0.35], C.walnut, fr);
    B.box('furniture', [-L / 2 - 0.03, 1.0, -0.38], [L / 2 + 0.03, 1.05, 0.38], C.oak, fr);
    // glass display case on the customer side, cakes inside
    B.box('furniture', [-L / 2 + 0.1, 1.05, -0.3], [-L / 2 + 1.1, 1.06, 0.3], C.white, fr);
    B.box('glass', [-L / 2 + 0.1, 1.06, 0.28], [-L / 2 + 1.1, 1.4, 0.3], [0.7, 0.8, 0.85], fr);
    B.box('glass', [-L / 2 + 0.1, 1.4, -0.3], [-L / 2 + 1.1, 1.41, 0.3], [0.7, 0.8, 0.85], fr);
    for (let k = 0; k < 4; k++) B.cyl('furniture', -L / 2 + 0.25 + k * 0.24, 0.05, 0.09, 1.06, 1.14, [[0.6, 0.3, 0.15], [0.9, 0.8, 0.5], [0.4, 0.2, 0.1], [0.9, 0.5, 0.6]][k], fr, 10);
    // coffee machine, grinder, till
    B.box('furniture', [0.2, 1.05, -0.32], [0.85, 1.5, 0.05], C.chrome, fr);
    B.box('furniture', [0.25, 1.15, 0.05], [0.8, 1.17, 0.15], C.black, fr);
    B.cyl('furniture', 1.05, -0.15, 0.08, 1.05, 1.5, C.black, fr, 10);
    B.box('furniture', [L / 2 - 0.45, 1.05, -0.1], [L / 2 - 0.1, 1.25, 0.2], C.darkgrey, fr);
    // back shelf with cups behind the counter
    B.box('furniture', [-L / 2, 1.5, -1.0], [L / 2, 1.53, -0.72], C.oak, fr);
    for (let k = 0; k < 10; k++) B.cyl('furniture', -L / 2 + 0.15 + k * (L - 0.3) / 9, -0.86, 0.045, 1.53, 1.62, C.white, fr, 8);
    return { block: [L / 2, 0.38, 1.05] };
  },
  menuBoard: (B, f, fr) => {
    const w = f.w ?? 1.6;
    B.box('furniture', [-w / 2, 1.75, -0.03], [w / 2, 2.45, 0.0], C.walnut, fr);
    B.box('furniture', [-w / 2 + 0.05, 1.8, 0.0], [w / 2 - 0.05, 2.4, 0.005], C.black, fr);
    for (let k = 0; k < 6; k++) B.box('furniture', [-w / 2 + 0.15, 2.3 - k * 0.09, 0.005], [-w / 2 + 0.15 + 0.4 + (k % 3) * 0.15, 2.32 - k * 0.09, 0.008], C.white, fr);
  },
  toilet: (B, f, fr) => {
    B.box('furniture', [-0.18, 0, -0.35], [0.18, 0.4, 0.2], C.white, fr);
    B.box('furniture', [-0.2, 0.4, -0.3], [0.2, 0.43, 0.25], C.white, fr);
    B.box('furniture', [-0.22, 0.4, -0.38], [0.22, 0.85, -0.24], C.white, fr);
    B.box('furniture', [0.02, 0.85, -0.33], [0.08, 0.87, -0.29], C.chrome, fr);
    return { block: [0.22, 0.38, 0.85], seats: [{ at: [0, 0], yaw: 0, h: 0.43, solid: { hw: 0.2, front: 0.25, back: -0.38, top: 0.85, thick: 0.14 } }] };
  },
  basin: (B, f, fr) => {
    B.box('furniture', [-0.08, 0, -0.25], [0.08, 0.8, -0.1], C.white, fr);
    B.box('furniture', [-0.28, 0.75, -0.25], [0.28, 0.88, 0.2], C.white, fr);
    B.box('furniture', [-0.22, 0.86, -0.18], [0.22, 0.881, 0.14], C.chrome.map((v) => v * 0.8), fr);
    B.cyl('furniture', 0, -0.21, 0.015, 0.88, 1.02, C.chrome, fr, 6);
    B.box('furniture', [-0.3, 1.15, -0.26], [0.3, 1.8, -0.24], C.chrome, fr);   // mirror (its glass: site.js, a reflection)
    return { block: [0.28, 0.25, 0.88], mirror: { c: [0, 1.475, -0.2385], n: [0, 0, 1], u: [1, 0, 0], half: [0.29, 0.315] } };
  },
  bath: (B, f, fr) => {
    const L = f.length ?? 1.7;
    B.box('furniture', [-L / 2, 0, -0.37], [L / 2, 0.55, -0.3], C.white, fr); B.box('furniture', [-L / 2, 0, 0.3], [L / 2, 0.55, 0.37], C.white, fr);
    B.box('furniture', [-L / 2, 0, -0.37], [-L / 2 + 0.07, 0.55, 0.37], C.white, fr); B.box('furniture', [L / 2 - 0.07, 0, -0.37], [L / 2, 0.55, 0.37], C.white, fr);
    B.box('furniture', [-L / 2 + 0.07, 0, -0.3], [L / 2 - 0.07, 0.12, 0.3], C.white.map((v) => v * 0.92), fr);
    B.cyl('furniture', L / 2 - 0.15, -0.3, 0.02, 0.55, 0.75, C.chrome, fr, 6);
    B.box('tiles', [-L / 2, 0.55, -0.38], [L / 2, 1.8, -0.37], C.white, fr);
    return { block: [L / 2, 0.37, 0.55] };
  },
  towelRail: (B, f, fr) => { for (const y of [0.5, 0.75, 1.0]) B.box('furniture', [-0.25, y, -0.06], [0.25, y + 0.02, -0.04], C.chrome, fr); B.box('fabric', [-0.2, 0.62, -0.045], [0.2, 1.0, -0.03], C.duvet, fr); },
  radiator: (B, f, fr) => { const w = f.w ?? 1.0; for (let x = -w / 2; x < w / 2; x += 0.06) B.box('furniture', [x, 0.15, -0.08], [x + 0.045, 0.75, -0.02], C.white, fr); B.box('furniture', [-w / 2, 0.15, -0.07], [w / 2, 0.75, -0.06], C.white, fr); },
  picture: (B, f, fr, { R }) => {
    const w = f.w ?? 0.7, h = f.h ?? 0.5, y = f.y ?? 1.55;
    B.box('furniture', [-w / 2, y - h / 2, -0.03], [w / 2, y + h / 2, -0.005], C.walnut, fr);
    const cols = [[0.55, 0.7, 0.85], [0.3, 0.5, 0.25], [0.8, 0.6, 0.3], [0.7, 0.3, 0.25]];
    B.box('furniture', [-w / 2 + 0.05, y - h / 2 + 0.05, -0.005], [w / 2 - 0.05, y, 0.0], cols[Math.floor(R() * 4)], fr);
    B.box('furniture', [-w / 2 + 0.05, y, -0.005], [w / 2 - 0.05, y + h / 2 - 0.05, 0.0], cols[Math.floor(R() * 4)], fr);
  },
  screen: (B, f, fr) => { const w = f.w ?? 1.8; B.box('furniture', [-w / 2, 1.0, -0.05], [w / 2, 1.0 + w * 0.5625, 0.0], C.black, fr); B.box('furniture', [-w / 2 + 0.03, 1.03, 0.0], [w / 2 - 0.03, 0.97 + w * 0.5625, 0.002], C.screen, fr); },
  whiteboard: (B, f, fr) => { const w = f.w ?? 1.8; B.box('furniture', [-w / 2, 0.9, -0.03], [w / 2, 2.0, 0.0], C.chrome, fr); B.box('furniture', [-w / 2 + 0.03, 0.93, 0.0], [w / 2 - 0.03, 1.97, 0.003], C.board, fr); B.box('furniture', [-w / 2, 0.88, -0.03], [w / 2, 0.9, 0.06], C.chrome, fr); },
  tv: (B, f, fr) => {
    B.box('furniture', [-0.8, 0, -0.22], [0.8, 0.5, 0.22], C.walnut, fr);
    B.box('furniture', [-0.1, 0.5, -0.1], [0.1, 0.55, 0.05], C.black, fr);
    B.box('furniture', [-0.62, 0.55, -0.05], [0.62, 1.27, -0.01], C.black, fr);
    B.box('furniture', [-0.6, 0.57, -0.01], [0.6, 1.25, -0.005], C.screen, fr);
    return { block: [0.8, 0.22, 0.5] };
  },
  plant: (B, f, fr, { R }) => {
    const h = f.h ?? 1.1;
    B.cyl('furniture', 0, 0, 0.17, 0, 0.32, C.terracotta, fr, 10);
    B.cyl('furniture', 0, 0, 0.15, 0.3, 0.31, hex('#3b2a1e'), fr, 10);
    for (let k = 0; k < 7; k++) {
      const a = R() * 2 * Math.PI, r = 0.05 + 0.12 * R(), s = 0.12 + 0.1 * R(), y = 0.35 + (h - 0.45) * R();
      B.box('furniture', [Math.cos(a) * r - s, y, Math.sin(a) * r - s], [Math.cos(a) * r + s, y + s * 1.3, Math.sin(a) * r + s], C.leaf.map((v) => v * (0.8 + 0.4 * R())), fr);
    }
    return { block: [0.18, 0.18, h] };
  },
  rug: (B, f, fr) => {
    if (f.surface) {   // the world's own rug picture, whole and cut out (its fringe of tufts on the floor)
      const w = f.w ?? 3.0, d = f.d ?? w / 1.49, T = frameFn(fr), i = 0.002, y = 0.012;
      B.quad(f.surface, T([-w / 2, y, d / 2]), T([w / 2, y, d / 2]), T([w / 2, y, -d / 2]), T([-w / 2, y, -d / 2]), [1, 1, 1], [[i, i], [1 - i, i], [1 - i, 1 - i], [i, 1 - i]]);
      return;
    } const w = f.w ?? 2.0, d = f.d ?? 1.4; B.box('carpet', [-w / 2, 0, -d / 2], [w / 2, 0.012, d / 2], f.colour ? hex(f.colour) : C.rugred, fr, 'Y'); B.box('carpet', [-w / 2 + 0.12, 0.012, -d / 2 + 0.12], [w / 2 - 0.12, 0.014, d / 2 - 0.12], (f.colour ? hex(f.colour) : C.rugred).map((v) => v * 1.4), fr, 'Y'); },
  pendant: (B, f, fr, { ceiling }) => {
    const drop = f.drop ?? 0.75;
    B.cyl('furniture', 0, 0, 0.006, ceiling - drop, ceiling, C.black, fr, 4);
    B.cyl('furniture', 0, 0, 0.06, ceiling - 0.03, ceiling, C.white, fr, 8);
    B.cyl('lamp', 0, 0, f.r ?? 0.2, ceiling - drop - 0.18, ceiling - drop, hex(f.colour || '#f3e3c3'), fr, 14);
    return { lamp: { pos: [0, ceiling - drop - 0.2, 0], intensity: f.intensity ?? 2.0, range: 6 } };
  },
  floorLamp: (B, f, fr) => { B.cyl('furniture', 0, 0, 0.16, 0, 0.03, C.black, fr, 10); B.cyl('furniture', 0, 0, 0.012, 0.03, 1.45, C.black, fr, 6); B.cyl('lamp', 0, 0, 0.2, 1.4, 1.7, C.linen, fr, 12); return { block: [0.16, 0.16, 1.7], lamp: { pos: [0, 1.5, 0], intensity: 1.3, range: 4.5 } }; },
  coatHooks: (B, f, fr) => {
    const w = f.w ?? 0.9;
    B.box('furniture', [-w / 2, 1.6, -0.02], [w / 2, 1.7, 0.0], C.oak, fr);
    for (let k = 0; k < 4; k++) { const x = -w / 2 + 0.12 + k * (w - 0.24) / 3; B.box('furniture', [x - 0.01, 1.62, 0.0], [x + 0.01, 1.66, 0.08], C.copper, fr); }
    B.box('fabric', [-w / 2 + 0.05, 0.95, 0.0], [-w / 2 + 0.35, 1.62, 0.12], C.navy, fr);
  },
  console: (B, f, fr) => { legsTable(B, fr, f.w ?? 1.0, 0.35, 0.8, C.walnut); B.cyl('furniture', 0.3, 0, 0.07, 0.8, 1.05, C.teal, fr, 10); return { block: [(f.w ?? 1.0) / 2, 0.18, 0.8] }; },
  curtains: (B, f, fr) => {
    const w = f.w ?? 1.4, top = f.top ?? 2.35, col = f.colour ? hex(f.colour) : C.sage;
    B.box('furniture', [-w / 2 - 0.2, top, -0.08], [w / 2 + 0.2, top + 0.025, -0.055], C.walnut, fr);
    for (const sx of [-1, 1]) {
      for (let k = 0; k < 4; k++) {
        const x = sx * (w / 2 + 0.05 - k * 0.06);
        B.box('fabric', [x - 0.03, f.bottom ?? 0.85, -0.07 + (k % 2) * 0.025], [x + 0.03, top, -0.045 + (k % 2) * 0.025], col.map((v) => v * (0.9 + 0.1 * (k % 2))), fr);
      }
    }
  },
  // ---- medieval (the castle, Dave 9 Dec: "furniture, carpets, wall fittings and the candelabra suited to
  // medieval times"; "a medieval fireplace for the hall with flickering firelight"). Their materials are
  // the world's surfaces where it has them (oak, dressed stone, the rubble wall, rug, tapestry, banner),
  // plain colours elsewhere; iron is a plain dark metal; candle and fire flames are animated
  // (js/mesh-gpu.js patterns 9 and 10) and their lamps flicker.
  hearth: (B, f, fr, { ceiling }) => medievalHearth(B, f, fr, ceiling),
  trestleTable: (B, f, fr) => { const w = f.w ?? 3, d = f.d ?? 0.95; trestle(B, fr, w, d); return { block: [w / 2, d / 2, 0.78] }; },
  bench: (B, f, fr) => {
    const w = f.w ?? 2.4; bench(B, fr, w, 0);
    return { block: [w / 2, 0.17, 0.46], seats: benchSeats(w, 0, 0) };
  },
  feastTable: (B, f, fr) => {
    // a trestle table with a bench along each side, its sitters facing it
    const w = f.w ?? 6, d = f.d ?? 0.95, off = d / 2 + 0.42;
    const since = candlelight.from(B);
    trestle(B, fr, w, d, f.laid);
    const seats = [];
    if (f.benches !== 'one') { bench(B, fr, w - 0.4, -off); seats.push(...benchSeats(w - 0.4, -off, 0, 0.25)); }
    bench(B, fr, w - 0.4, off); seats.push(...benchSeats(w - 0.4, off, Math.PI, 0.25));
    if (f.laid) candlelight(B, since, layTable(B, f, fr, w, d, f.laid === 'far' ? [-1] : f.benches === 'one' ? [1] : [-1, 1]));
    return { block: [w / 2, off + 0.17, 0.78], seats };
  },
  highChair: (B, f, fr) => {
    // a lord's chair: tall panelled back, arms, a box seat
    const o = 'oak', col = C.white;
    B.box(o, [-0.34, 0, -0.3], [0.34, 0.48, 0.3], col, fr);
    B.box(o, [-0.36, 0, -0.36], [0.36, 1.75, -0.28], col, fr);
    B.box(o, [-0.3, 1.75, -0.36], [0.3, 1.86, -0.28], col, fr);
    for (const sx of [-1, 1]) {
      B.box(o, [sx * 0.34 - 0.04, 0, -0.3], [sx * 0.34 + 0.04, 0.78, -0.26], col, fr);
      B.box(o, [sx * 0.34 - 0.04, 0.48, 0.22], [sx * 0.34 + 0.04, 0.74, 0.3], col, fr);
      B.box(o, [sx * 0.34 - 0.05, 0.74, -0.32], [sx * 0.34 + 0.05, 0.79, 0.32], col, fr);
    }
    B.box('fabric', [-0.28, 0.48, -0.26], [0.28, 0.53, 0.26], hex('#6e2228'), fr);
    return { block: [0.38, 0.36, 1.86], seats: [{ at: [0, 0.02], yaw: 0, h: 0.53, front: 0.28, solid: { hw: 0.36, front: 0.28, back: -0.38, top: 1.75, thick: 0.08 } }] };
  },
  chest: (B, f, fr) => {
    const w = f.w ?? 1.2, d = 0.58, h = 0.6;
    B.box('oak', [-w / 2, 0.04, -d / 2], [w / 2, h, d / 2], C.white, fr);
    B.box('oak', [-w / 2 - 0.02, h, -d / 2 - 0.02], [w / 2 + 0.02, h + 0.08, d / 2 + 0.02], C.white, fr);
    for (const x of [-w / 2 + 0.12, 0, w / 2 - 0.12]) B.box('furniture', [x - 0.035, 0.04, -d / 2 - 0.025], [x + 0.035, h + 0.09, d / 2 + 0.025], IRON, fr);
    B.box('furniture', [-0.07, h - 0.2, d / 2 + 0.02], [0.07, h - 0.04, d / 2 + 0.035], IRON, fr);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) B.box('oak', [sx * (w / 2 - 0.06) - 0.05, 0, sz * (d / 2 - 0.05) - 0.05], [sx * (w / 2 - 0.06) + 0.05, 0.05, sz * (d / 2 - 0.05) + 0.05], C.white, fr);
    return { block: [w / 2 + 0.03, d / 2 + 0.03, h + 0.1], seats: f.seat ? [{ at: [0, 0.05], yaw: 0, h: h + 0.08, front: 0.29, solid: { hw: w / 2 + 0.02, front: d / 2 - 0.03, back: -d / 2 - 0.07, top: 0 } }] : [] };
  },
  // ------------------------------------------------ the alehouse (Dave, 20 Dec: "start on the alehouse"; docs/chess-activity-plan.md)
  aleTable: (B, f, fr, { R }) => {
    // a small table for two on a central post and cross feet (as the chess package's own), a three-legged stool each
    // side along x (or z: `along`), a jug and a cup or two on it (bare: none, where an activity sets out jugs and cups that can be taken: 28 Dec)
    const w = f.w ?? 0.7, d = f.d ?? 0.7, h = 0.74, dark = hex('#5a3c24'), off = (f.along === 'z' ? d : w) / 2 + 0.17;
    B.box('oak', [-w / 2, h - 0.04, -d / 2], [w / 2, h, d / 2], C.white, fr);
    B.box('furniture', [-0.05, 0.05, -0.05], [0.05, h - 0.04, 0.05], dark, fr);
    B.box('furniture', [-w / 2 + 0.06, 0, -0.04], [w / 2 - 0.06, 0.06, 0.04], dark, fr); B.box('furniture', [-0.04, 0, -d / 2 + 0.06], [0.04, 0.06, d / 2 - 0.06], dark, fr);
    if (!f.bare) B.cyl('furniture', 0.12 * (R() - 0.5), 0.1 * (R() - 0.5), 0.055, h, h + 0.2, C.terracotta, fr, 10);
    if (!f.bare) for (let i = 0; i < 1 + (R() < 0.6); i++) B.cyl('furniture', (i ? 0.2 : -0.2) + 0.04 * R(), 0.12 * (R() - 0.5), 0.04, h, h + 0.1, hex('#8a6a48'), fr, 8);
    const seats = [];
    for (const sd of [-1, 1]) {
      const [x, z] = f.along === 'z' ? [0, sd * off] : [sd * off, 0];
      threeLegStool(B, fr, x, z, 0.45, R() * 2);
      seats.push({ at: [x, z], yaw: f.along === 'z' ? (sd > 0 ? Math.PI : 0) : (sd > 0 ? -Math.PI / 2 : Math.PI / 2), h: 0.45, front: 0.16, solid: { hw: 0.17, front: 0.17, back: -0.17, top: 0 } });
    }
    return { block: f.along === 'z' ? [w / 2, off + 0.17, h] : [off + 0.17, d / 2, h], seats };
  },
  casks: (B, f, fr, { R }) => {
    // casks of ale on end on a low stillage, iron hoops, a wooden tap in each (back against a wall, front +z). bench: so high (m), instead: a sturdy bench of thick
    // planks on square legs, the taps at a height to fill a jug standing (Dave, 26 Dec: "put the barrels on a sturdy bench so she doesn't need to bend as far")
    const n = f.n ?? 4, r = 0.3, gap = 0.08, w = n * (2 * r + gap), hoop = IRON, h0 = f.bench ?? 0.14, up = h0 - 0.14;
    if (f.bench) {
      const D = r + 0.05, a = w / 2 - 0.08, legs = Math.max(2, Math.ceil(w / 1.4) + 1);
      B.box('oak', [-w / 2 - 0.04, h0 - 0.08, -D], [w / 2 + 0.04, h0, D], C.white, fr);
      for (const z of [-D + 0.1, D - 0.12]) { B.box('furniture', [-a, h0 - 0.18, z - 0.03], [a, h0 - 0.08, z + 0.03], hex('#5a3c24'), fr); B.box('furniture', [-a, 0.12, z - 0.025], [a, 0.2, z + 0.025], hex('#5a3c24'), fr); }
      for (let k = 0; k < legs; k++) { const x = -a + (2 * a * k) / (legs - 1); for (const z of [-D + 0.1, D - 0.12]) B.box('furniture', [x - 0.055, 0, z - 0.055], [x + 0.055, h0 - 0.08, z + 0.055], hex('#6b4a2e'), fr); B.box('furniture', [x - 0.035, 0.2, -D + 0.1], [x + 0.035, 0.28, D - 0.12], hex('#5a3c24'), fr); }
    } else B.box('oak', [-w / 2, 0, -r - 0.05], [w / 2, 0.14, r + 0.05], C.white, fr);
    for (let k = 0; k < n; k++) {
      const x = -w / 2 + r + gap / 2 + k * (2 * r + gap), H = 0.95 + 0.06 * R(), y0 = 0.14 + up;
      B.cyl('oak', x, 0, r * 0.9, y0, 0.3 + up, C.white, fr, 14); B.cyl('oak', x, 0, r, 0.3 + up, y0 + H - 0.16, C.white, fr, 14); B.cyl('oak', x, 0, r * 0.9, y0 + H - 0.16, y0 + H, C.white, fr, 14);
      for (const y of [0.26, 0.5, 0.14 + H - 0.36, 0.14 + H - 0.12]) B.cyl('furniture', x, 0, r * (y < 0.3 || y > H - 0.1 ? 0.93 : 1.02), y + up, y + up + 0.03, hoop, fr, 14);
      B.box('oak', [x - r * 0.88, y0 + H - 0.005, -r * 0.88], [x + r * 0.88, y0 + H + 0.005, r * 0.88], hex('#9a7a58'), fr);
      B.box('furniture', [x - 0.02, 0.36 + up, r - 0.01], [x + 0.02, 0.4 + up, r + 0.09], hex('#6b4a2e'), fr);
    }
    return { block: [w / 2, r + 0.05, 1.1 + up] };
  },
  aleBoard: (B, f, fr, { R }) => {
    // the serving board: a plank counter on trestle ends, jugs and cups along it (bare: none, as aleTable)
    const w = f.w ?? 2.4, d = 0.55, h = 0.95;
    B.box('oak', [-w / 2, h - 0.05, -d / 2], [w / 2, h, d / 2], C.white, fr);
    B.box('oak', [-w / 2 + 0.05, 0.08, -d / 2 + 0.03], [w / 2 - 0.05, h - 0.05, -d / 2 + 0.06], C.white, fr);
    for (const sx of [-1, 1]) B.box('oak', [sx * (w / 2 - 0.12) - 0.05, 0, -d / 2 + 0.02], [sx * (w / 2 - 0.12) + 0.05, h - 0.05, d / 2 - 0.02], C.white, fr);
    B.box('oak', [-w / 2 + 0.1, 0.12, -d / 2 + 0.05], [w / 2 - 0.1, 0.16, d / 2 - 0.05], C.white, fr);
    if (!f.bare) for (let x = -w / 2 + 0.2; x < w / 2 - 0.2; x += 0.22 + 0.12 * R()) {
      const jug = R() < 0.4; B.cyl('furniture', x, 0.1 * (R() - 0.5), jug ? 0.065 : 0.045, h, h + (jug ? 0.24 : 0.11), jug ? [C.terracotta, hex('#d9cdb4')][Math.floor(R() * 2)] : hex('#8a6a48'), fr, 10);
    }
    return { block: [w / 2, d / 2, h] };
  },
  chequerSign: (B, f, fr) => {
    // the alehouse's sign, outside by its door: an iron bracket out from the wall (at x = -0.75 in its own frame) and a
    // board of chequers hanging from it, seen from either side along the wall ("the Chequers")
    const y = 3.1, iron = IRON, light = hex('#e8dcc0'), dark = hex('#2f4a2a'), n = 4, S = 0.13, x0 = -0.3, y0 = y - 0.12 - n * S;
    B.box('furniture', [-0.75, y - 0.02, -0.02], [0.22, y + 0.02, 0.02], iron, fr);
    B.box('furniture', [-0.75, y - 0.55, -0.015], [-0.71, y, 0.015], iron, fr);
    for (const x of [x0 + 0.04, x0 + n * S - 0.04]) B.box('furniture', [x - 0.006, y - 0.12, -0.006], [x + 0.006, y, 0.006], iron, fr);
    B.box('oak', [x0 - 0.03, y0 - 0.03, -0.02], [x0 + n * S + 0.03, y - 0.09, 0.02], hex('#6b4a2e'), fr);
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) B.box('furniture', [x0 + i * S, y0 + j * S, -0.024], [x0 + (i + 1) * S, y0 + (j + 1) * S, 0.024], (i + j) % 2 ? light : dark, fr);
    return {};
  },
  altar: (B, f, fr) => {
    // a stone table altar (Dave, 9 Dec: "There should be a stone altar"; after
    // scenes/castle/source/altar-in-chapel.jpeg): a moulded slab on two carved piers, a frieze of panels
    // between them, a fair linen cloth with a red and gold border hanging over the ends; behind it, against
    // the wall `back` metres back, a stone gradine with a painted triptych under gilded gables, a brass
    // crucifix and two tall candlesticks on the slab and an open book on a stand (the frame faces +z)
    const w = f.w ?? 2.2, d = 0.95, h = 1.0, back = f.back ?? 1.45, st = hex('#d6cdb9'), st2 = hex('#c9bfa9'), brass = hex('#b8913a');
    // piers: plinth, shaft with a sunk panel, capital
    for (const sx of [-1, 1]) {
      const x = sx * (w / 2 - 0.3);
      B.box('dressed', [x - 0.24, 0, -0.3], [x + 0.24, 0.16, 0.3], st, fr);
      B.box('dressed', [x - 0.2, 0.16, -0.26], [x + 0.2, 0.22, 0.26], st, fr);
      B.box('dressed', [x - 0.17, 0.22, -0.22], [x + 0.17, h - 0.3, 0.22], st, fr);
      B.box('dressed', [x - 0.11, 0.3, 0.215], [x + 0.11, h - 0.38, 0.225], st2, fr);          // a sunk panel
      B.box('dressed', [x - 0.21, h - 0.3, -0.26], [x + 0.21, h - 0.22, 0.26], st, fr);
    }
    // the frieze under the slab, carved in four panels
    B.box('dressed', [-w / 2 + 0.1, h - 0.36, -0.3], [w / 2 - 0.1, h - 0.14, 0.32], st, fr);
    for (let k = 0; k < 4; k++) { const x = -w / 2 + 0.25 + (k + 0.5) * (w - 0.5) / 4; B.box('dressed', [x - 0.17, h - 0.33, 0.318], [x + 0.17, h - 0.17, 0.33], st2, fr); }
    // the slab, its edge moulded
    B.box('dressed', [-w / 2, h - 0.14, -d / 2], [w / 2, h - 0.06, d / 2], st, fr);
    B.box('dressed', [-w / 2 - 0.04, h - 0.06, -d / 2 - 0.04], [w / 2 + 0.04, h, d / 2 + 0.04], st, fr);
    // the linen: over the top and down the ends, a border
    const lin = hex('#efe8da'), red = hex('#7a1f2b'), gold = hex('#c9a24a');
    B.box('fabric', [-w / 2 - 0.05, h, -d / 2 + 0.02], [w / 2 + 0.05, h + 0.012, d / 2 + 0.06], lin, fr);
    for (const sx of [-1, 1]) {
      B.box('fabric', [sx * (w / 2 + 0.05) - 0.006, h - 0.75, -d / 2 + 0.02], [sx * (w / 2 + 0.05) + 0.006, h + 0.012, d / 2 + 0.06], lin, fr);
      B.box('fabric', [sx * (w / 2 + 0.05) - 0.009, h - 0.75, -d / 2 + 0.02], [sx * (w / 2 + 0.05) + 0.009, h - 0.65, d / 2 + 0.06], red, fr);
      B.box('fabric', [sx * (w / 2 + 0.05) - 0.01, h - 0.65, -d / 2 + 0.02], [sx * (w / 2 + 0.05) + 0.01, h - 0.63, d / 2 + 0.06], gold, fr);
    }
    B.box('fabric', [-w / 2 - 0.05, h - 0.1, d / 2 + 0.06], [w / 2 + 0.05, h + 0.012, d / 2 + 0.072], lin, fr);
    B.box('fabric', [-w / 2 - 0.05, h - 0.12, d / 2 + 0.06], [w / 2 + 0.05, h - 0.1, d / 2 + 0.074], gold, fr);
    // the gradine against the wall, and the triptych on it
    const gz0 = -back, gz1 = -back + 0.5, gh = 1.25;
    B.box('dressed', [-w / 2 - 0.1, 0, gz0], [w / 2 + 0.1, gh - 0.06, gz1], st, fr);
    B.box('dressed', [-w / 2 - 0.14, gh - 0.06, gz0], [w / 2 + 0.14, gh, gz1 + 0.04], st, fr);
    // the triptych (Dave, 9 Dec: "replace the triptych with the one on source/tryptich.jpeg"): the world's
    // "triptych" picture cut into its parts, the centre a shallow case on a painted predella, the wings
    // hinged to it and standing open towards the room (pixel rects of the 1344 x 756 picture)
    const oak = hex('#5a3d26'), PW = 1344, PH = 756, sc = f.triptychScale ?? 0.00168, tz = gz0 + 0.14, open = (f.wingsOpen ?? 28) * DEG;
    const part = (q, r0, r1, r2, r3, rect) => {      // a quad showing a rect [x0, y0, x1, y1] of the picture
      const [x0, y0p, x1, y1p] = rect, u0 = x0 / PW, u1 = x1 / PW, v0 = 1 - y1p / PH, v1 = 1 - y0p / PH;
      B.quad(q, r0, r1, r2, r3, [1, 1, 1], [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
    };
    const Tf = frameFn(fr), pic = f.triptych || 'triptych';
    const PRE = [390, 640, 955, 728], CEN = [405, 38, 940, 640], LW = [75, 57, 405, 650], RW = [940, 57, 1268, 650];
    const pw = (PRE[2] - PRE[0]) * sc, ph = (PRE[3] - PRE[1]) * sc, cw = (CEN[2] - CEN[0]) * sc, ch = (CEN[3] - CEN[1]) * sc;
    B.box('oak', [-pw / 2, gh, tz - 0.12], [pw / 2, gh + ph, tz - 0.005], oak, fr);                      // the predella
    part(pic, Tf([-pw / 2, gh, tz]), Tf([pw / 2, gh, tz]), Tf([pw / 2, gh + ph, tz]), Tf([-pw / 2, gh + ph, tz]), PRE);
    const cy0 = gh + ph;
    B.box('oak', [-cw / 2, cy0, tz - 0.1], [cw / 2, cy0 + ch, tz - 0.005], oak, fr);                     // the centre's case
    part(pic, Tf([-cw / 2, cy0, tz]), Tf([cw / 2, cy0, tz]), Tf([cw / 2, cy0 + ch, tz]), Tf([-cw / 2, cy0 + ch, tz]), CEN);
    for (const [side, R_] of [[-1, LW], [1, RW]]) {
      const ww = (R_[2] - R_[0]) * sc, wh = (R_[3] - R_[1]) * sc, wy0 = cy0 + (R_[1] - CEN[1]) * sc;
      const hx = side * cw / 2, ox = hx + side * ww * Math.cos(open), oz = tz + ww * Math.sin(open);
      const inner = [hx, tz], outer = [ox, oz], L = side < 0 ? [outer, inner] : [inner, outer];
      part(pic, Tf([L[0][0], wy0, L[0][1]]), Tf([L[1][0], wy0, L[1][1]]), Tf([L[1][0], wy0 + wh, L[1][1]]), Tf([L[0][0], wy0 + wh, L[0][1]]), R_);
      // the wing's board behind its painting, and its edges
      const bx = -side * Math.sin(open) * 0.035, bz = -Math.cos(open) * 0.035;
      const back = (p) => [p[0] + bx, p[1], p[2] + bz];
      const a0 = [L[0][0], wy0, L[0][1]], a1 = [L[1][0], wy0, L[1][1]], a2 = [L[1][0], wy0 + wh, L[1][1]], a3 = [L[0][0], wy0 + wh, L[0][1]];
      B.quad('oak', Tf(back(a1)), Tf(back(a0)), Tf(back(a3)), Tf(back(a2)), oak, [[0, 0], [ww, 0], [ww, wh], [0, wh]]);
      for (const [p, q] of [[a0, a1], [a2, a3], [a1, a2], [a3, a0]]) B.quad('oak', Tf(q), Tf(p), Tf(back(p)), Tf(back(q)), oak, [[0, 0], [0.05, 0], [0.05, 0.05], [0, 0.05]]);
    }
    for (const [p, q] of [[[-cw / 2, cy0 + ch], [cw / 2, cy0 + ch]]]) B.box('oak', [p[0] - 0.02, p[1], tz - 0.1], [q[0] + 0.02, p[1] + 0.025, tz + 0.01], oak, fr);   // the cornice's top
    // on the slab: a crucifix on a stepped foot, candlesticks, a book on a stand, a chalice
    const top = h + 0.012;
    B.cyl('furniture', 0, -0.2, 0.1, top, top + 0.03, brass, fr, 10); B.cyl('furniture', 0, -0.2, 0.06, top + 0.03, top + 0.07, brass, fr, 10);
    B.box('furniture', [-0.018, top + 0.07, -0.218], [0.018, top + 0.68, -0.182], brass, fr);
    B.box('furniture', [-0.17, top + 0.48, -0.218], [0.17, top + 0.515, -0.182], brass, fr);
    B.box('furniture', [-0.035, top + 0.42, -0.185], [0.035, top + 0.55, -0.175], hex('#9a7a3a'), fr);
    for (const sx of [-1, 1]) {
      const x = sx * (w / 2 - 0.22);
      B.cyl('furniture', x, -0.15, 0.09, top, top + 0.03, brass, fr, 10);
      B.cyl('furniture', x, -0.15, 0.02, top + 0.03, top + 0.42, brass, fr, 8);
      B.cyl('furniture', x, -0.15, 0.04, top + 0.2, top + 0.23, brass, fr, 8);
      B.cyl('furniture', x, -0.15, 0.055, top + 0.42, top + 0.45, brass, fr, 10);
      candle(B, fr, x, top + 0.45, -0.15, 0.24);
    }
    const T = frameFn(fr), bk = (x, y, z) => T([0.42 + x, top + y, 0.05 + z]);
    B.box('oak', [0.27, top, -0.08], [0.57, top + 0.06, 0.12], oak, fr);
    for (const sx of [-1, 1]) {                                                                 // the open book's two pages, tilted
      const xa = sx > 0 ? 0 : -0.15, xb = sx > 0 ? 0.15 : 0;
      B.quad('fabric', bk(xa, 0.1, 0.06), bk(xb, 0.1, 0.06), bk(xb, 0.2, -0.08), bk(xa, 0.2, -0.08), hex('#e8dcc0'));
      B.quad('fabric', bk(xb, 0.095, 0.06), bk(xa, 0.095, 0.06), bk(xa, 0.195, -0.08), bk(xb, 0.195, -0.08), hex('#5a2a1e'));
    }
    B.cyl('furniture', -0.5, 0.1, 0.05, top, top + 0.015, brass, fr, 10); B.cyl('furniture', -0.5, 0.1, 0.012, top + 0.015, top + 0.11, brass, fr, 6);
    B.cyl('furniture', -0.5, 0.1, 0.045, top + 0.11, top + 0.17, brass, fr, 10);
    return { block: [w / 2 + 0.12, d / 2 + 0.1, h + 0.7], blocks: [[-w / 2 - 0.15, gz0, w / 2 + 0.15, gz1 + 0.05, gh]], lamp: { pos: [0, 1.75, 0.2], intensity: f.intensity ?? 1.4, range: 7, colour: CANDLE_LIGHT, flicker: 0.45 } };
  },
  lectern: (B, f, fr) => {
    B.box('oak', [-0.25, 0, -0.25], [0.25, 0.06, 0.25], C.white, fr);
    B.box('oak', [-0.07, 0.06, -0.07], [0.07, 1.05, 0.07], C.white, fr);
    const T = frameFn(fr), a = T([-0.3, 1.0, -0.22]), b = T([0.3, 1.0, -0.22]), c = T([0.3, 1.22, 0.2]), d = T([-0.3, 1.22, 0.2]);
    B.quad('oak', a, b, c, d, C.white, [[0, 0], [0.6, 0], [0.6, 0.47], [0, 0.47]]);
    B.quad('oak', b, a, d, c, C.white, [[0, 0], [0.6, 0], [0.6, 0.47], [0, 0.47]]);
    B.box('fabric', [-0.24, 1.13, -0.04], [0.24, 1.17, 0.12], hex('#e8dcc0'), fr);     // an open book
    return { block: [0.3, 0.25, 1.2] };
  },
  candelabra: (B, f, fr) => {
    // a standing iron candelabrum: three feet, a stem, a ring of candles
    const h = f.h ?? 1.5, n = f.candles ?? 5;
    for (let k = 0; k < 3; k++) { const a = k * 2.094; B.beam('furniture', frameFn(fr)([0, 0.25, 0]), frameFn(fr)([Math.cos(a) * 0.3, 0.0, Math.sin(a) * 0.3]), 0.04, 0.04, IRON); }
    B.cyl('furniture', 0, 0, 0.025, 0.2, h, IRON, fr, 6);
    B.cyl('furniture', 0, 0, 0.06, h - 0.02, h + 0.02, IRON, fr, 8);
    for (let k = 0; k < n; k++) {
      const a = k * 2 * Math.PI / n, x = Math.cos(a) * 0.28, z = Math.sin(a) * 0.28;
      B.beam('furniture', frameFn(fr)([0, h, 0]), frameFn(fr)([x, h + 0.04, z]), 0.025, 0.025, IRON);
      B.cyl('furniture', x, z, 0.05, h + 0.02, h + 0.05, IRON, fr, 8);
      candle(B, fr, x, h + 0.05, z, 0.22 + 0.06 * ((k * 7) % 3) / 2);
    }
    return { block: [0.3, 0.3, h + 0.3], lamp: { pos: [0, h + 0.35, 0], intensity: f.intensity ?? 1.6, range: f.range ?? 8, colour: CANDLE_LIGHT, flicker: 0.35 } };
  },
  sconce: (B, f, fr) => {
    // an iron wall bracket with a candle (on the wall, facing out along +z)
    const y = f.y ?? 2.3;
    B.box('furniture', [-0.06, y - 0.2, 0], [0.06, y + 0.12, 0.02], IRON, fr);
    B.beam('furniture', frameFn(fr)([0, y - 0.15, 0.02]), frameFn(fr)([0, y, 0.22]), 0.03, 0.03, IRON);
    B.cyl('furniture', 0, 0.22, 0.07, y, y + 0.03, IRON, fr, 8);
    candle(B, fr, 0, y + 0.03, 0.22, 0.25);
    return { lamp: { pos: [0, y + 0.45, 0.45], intensity: f.intensity ?? 0.9, range: f.range ?? 6, colour: CANDLE_LIGHT, flicker: 0.45 } };
  },
  chandelier: (B, f, fr, { ceiling }) => {
    // an iron ring of candles hung on four chains
    const drop = f.drop ?? 2.5, r = f.r ?? 0.9, n = f.candles ?? 10, y = ceiling - drop;
    B.cyl('furniture', 0, 0, 0.08, ceiling - 0.05, ceiling, IRON, fr, 8);
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + 0.4; B.beam('furniture', frameFn(fr)([0, ceiling - 0.05, 0]), frameFn(fr)([Math.cos(a) * r, y + 0.06, Math.sin(a) * r]), 0.018, 0.018, IRON); }
    for (let k = 0; k < 24; k++) {
      const a0 = k * 2 * Math.PI / 24, a1 = (k + 1) * 2 * Math.PI / 24;
      B.beam('furniture', frameFn(fr)([Math.cos(a0) * r, y, Math.sin(a0) * r]), frameFn(fr)([Math.cos(a1) * r, y, Math.sin(a1) * r]), 0.05, 0.06, IRON);
    }
    for (let k = 0; k < n; k++) { const a = (k + 0.5) * 2 * Math.PI / n; candle(B, fr, Math.cos(a) * r, y + 0.03, Math.sin(a) * r, 0.2 + 0.05 * (k % 3)); }
    return { lamp: { pos: [0, y + 0.3, 0], intensity: f.intensity ?? 3.2, range: f.range ?? 13, colour: CANDLE_LIGHT, flicker: 0.3 } };
  },
  lancet: (B, f, fr) => {
    // a lancet window of stained glass (Dave, 9 Dec, the chapel: "Yes, add the window"; after
    // altar-in-chapel.jpeg): the glass (the world's "stained-glass" picture, cropped to its glass by
    // `crop` [u0, v0, u1, v1], lit from behind) under a pointed head of two arcs of radius `point` x its
    // width (1: equilateral), in a splayed reveal of dressed stone with a moulded return to the wall, over
    // a sloping sill (back on the wall, facing +z; the wall is not cut: the reveal stands out from it, as
    // deep as a window set in its thickness would look)
    const gw = f.w ?? 1.0, a = gw / 2, y0 = f.y ?? 3.4, hs = f.h ?? 3.6, top = y0 + hs, r = (f.point ?? 1) * gw;
    const cx = r - a, ys = top - Math.sqrt(r * r - cx * cx);            // (the left arc's centre at x = cx, the right's at -cx)
    const sp = f.splay ?? 0.32, dz = f.depth ?? 0.22, st = hex('#d6cdb9'), T = frameFn(fr), cr = f.crop || [0, 0, 1, 1];
    const arch = (x) => (Math.abs(x) >= a ? ys : ys + Math.sqrt(Math.max(0, r * r - (Math.abs(x) + cx) ** 2)));
    // the glass, in strips under the arch
    const N = 16, uv = (x, y) => [cr[0] + (cr[2] - cr[0]) * (x + a) / gw, cr[1] + (cr[3] - cr[1]) * (y - y0) / hs];
    for (let i = 0; i < N; i++) {
      const xa = -a + gw * i / N, xb = -a + gw * (i + 1) / N, ya = arch(xa), yb = arch(xb);
      B.quad(f.surface || 'stained-glass', T([xa, y0, 0.02]), T([xb, y0, 0.02]), T([xb, yb, 0.02]), T([xa, ya, 0.02]), [1, 1, 1], [uv(xa, y0), uv(xb, y0), uv(xb, yb), uv(xa, ya)]);
    }
    // the outline, up one jamb, round the head and down the other: each point with where it lies at a
    // distance d out from the glass (on the arcs, along their radius; at the apex, where the two arcs
    // d out meet: so the stone runs on over the top with no gap; Dave, 9 Dec)
    const tA = Math.acos(-cx / r), M = 12, pts = [];
    pts.push((d) => [-a - d, y0]); pts.push((d) => [-a - d, ys]);
    for (let k = 1; k < M; k++) { const t = Math.PI - (Math.PI - tA) * k / M; pts.push((d) => [cx + (r + d) * Math.cos(t), ys + (r + d) * Math.sin(t)]); }
    pts.push((d) => [0, ys + Math.sqrt((r + d) ** 2 - cx * cx)]);
    for (let k = M - 1; k >= 1; k--) { const t = Math.PI - (Math.PI - tA) * k / M; pts.push((d) => [-(cx + (r + d) * Math.cos(t)), ys + (r + d) * Math.sin(t)]); }
    pts.push((d) => [a + d, ys]); pts.push((d) => [a + d, y0]);
    const face = (p, q, r_, s_, col) => {                             // a quad wound to face the room (+z)
      const n = cross(sub(q, p), sub(s_, p)), U = (v) => [v[0] + v[1], v[2] * 2];
      if (n[2] >= 0) B.quad('dressed', T(p), T(q), T(r_), T(s_), col, [U(p), U(q), U(r_), U(s_)]);
      else B.quad('dressed', T(q), T(p), T(s_), T(r_), col, [U(q), U(p), U(s_), U(r_)]);
    };
    for (let k = 0; k + 1 < pts.length; k++) {
      const P0 = pts[k], P1 = pts[k + 1], at = (P, d, z) => [...P(d), z];
      face(at(P0, 0, 0.02), at(P1, 0, 0.02), at(P1, sp, dz), at(P0, sp, dz), st.map((c) => c * 0.94));       // the splay
      face(at(P0, sp, dz), at(P1, sp, dz), at(P1, sp + 0.14, 0), at(P0, sp + 0.14, 0), st);                 // the moulded return to the wall
    }
    // the sill: sloping down from the glass into the room, a lip, then back to the wall
    const sx = a + sp + 0.14;
    face([-a, y0, 0.02], [a, y0, 0.02], [a + sp, y0 - 0.16, dz + 0.06], [-a - sp, y0 - 0.16, dz + 0.06], st);
    B.box('dressed', [-sx, y0 - 0.3, 0], [sx, y0 - 0.16, dz + 0.1], st, fr);
    // and a little coloured daylight into the chapel
    return f.light === false ? {} : { lamp: { pos: [0, y0 + hs * 0.45, 1.6], intensity: f.intensity ?? 0.8, range: f.range ?? 9, colour: [0.78, 0.8, 1.0] } };
  },
  mural: (B, f, fr) => {
    // a faded wall painting (Dave, 9 Dec: "Add faded wall paintings to the chapel walls"): the world's
    // picture `surface` (a decal: its alpha is what paint survives) flat on the wall (back on it, facing +z)
    const w = f.w ?? 3.1, h = f.h ?? 3.8, y = f.y ?? 0.5;
    wholePicture(B, f.surface || 'mural-1', fr, -w / 2, w / 2, y, y + h, 0.012, 0.001);
  },
  tapestry: (B, f, fr) => {
    // a woven hanging (the world's "tapestry" picture, whole), on an iron rod (back on the wall, facing +z)
    const w = f.w ?? 4, h = f.h ?? w / 1.5, y = f.y ?? 2.2;
    wholePicture(B, f.surface || 'tapestry', fr, -w / 2, w / 2, y, y + h, 0.04, f.crop ?? [0.016, 0.024]);   // (its white margin: 15 px of 1248 x 832, and a little more)
    B.beam('furniture', frameFn(fr)([-w / 2 - 0.12, y + h + 0.04, 0.06]), frameFn(fr)([w / 2 + 0.12, y + h + 0.04, 0.06]), 0.035, 0.035, IRON);
    for (const sx of [-1, 1]) B.box('furniture', [sx * (w / 2 + 0.05) - 0.03, y + h - 0.02, 0], [sx * (w / 2 + 0.05) + 0.03, y + h + 0.08, 0.07], IRON, fr);
  },
  banner: (B, f, fr) => {
    const w = f.w ?? 1.2, h = f.h ?? w * 1.5, y = f.y ?? 3.0;
    wholePicture(B, f.surface || 'banner', fr, -w / 2, w / 2, y, y + h, 0.08);
    B.beam('furniture', frameFn(fr)([-w / 2 - 0.15, y + h + 0.03, 0.1]), frameFn(fr)([w / 2 + 0.15, y + h + 0.03, 0.1]), 0.04, 0.04, IRON);
    for (const sx of [-1, 1]) B.cyl('furniture', sx * (w / 2 + 0.17), 0.1, 0.045, y + h - 0.02, y + h + 0.08, C.mustard, fr, 8);
  },
  crockShelf: (B, f, fr, { R }) => {
    // oak shelves of crocks, jugs and bowls, sacks beneath (the kitchens and the pantry)
    const w = f.w ?? 2.0, h = 1.9;
    for (const sx of [-1, 1]) B.box('oak', [sx * w / 2 - 0.04, 0, -0.2], [sx * w / 2 + 0.04, h, 0.2], C.white, fr);
    for (const y of [0.5, 1.05, 1.6]) {
      B.box('oak', [-w / 2, y, -0.2], [w / 2, y + 0.04, 0.2], C.white, fr);
      let x = -w / 2 + 0.12;
      while (x < w / 2 - 0.12) {
        const r = 0.06 + 0.06 * R(), hh = 0.12 + 0.2 * R(), col = [C.terracotta, hex('#d9cdb4'), hex('#6d5a46'), hex('#8a7f6a')][Math.floor(R() * 4)];
        B.cyl('furniture', x + r, -0.02, r, y + 0.04, y + 0.04 + hh, col, fr, 10);
        x += 2 * r + 0.04 + 0.1 * R();
      }
    }
    for (let k = 0; k < 3; k++) { const x = -w / 2 + 0.35 + k * (w - 0.7) / 2; B.cyl('fabric', x, 0, 0.2, 0, 0.42, hex('#b8a47e'), fr, 9); B.cyl('fabric', x, 0, 0.12, 0.42, 0.5, hex('#a8946e'), fr, 9); }
    return { block: [w / 2 + 0.04, 0.2, h] };
  },
  stalls: (B, f, fr, { ceiling }) => {
    // a row of standing stalls against a wall, and a loose box at the +x end (the castle's stables; Dave, 13 Dec:
    // "go ahead with 8 horses"): oak partitions between them, high at the back and lower at the front, ending in
    // posts up to the loft's floor; along the back wall a boarded manger and a sloping hay rack over it; straw on
    // the floor. Back against the wall at z = -d/2, open toward +z. `n` stalls `stall` wide, the box `box` wide.
    const n = f.n ?? 7, sw = f.stall ?? 1.6, bw = f.box ?? 0, d = f.d ?? 3.0, w = n * sw + bw, top = ceiling ?? 3.2;
    const zb = -d / 2, zf = d / 2, blocks = [], doors = [];
    const part = (x, zEnd = zf) => {
      // boards from the wall, 1.6 m high there, down to 1.3 at the post; a capping rail; the post to the loft
      const L = zEnd - zb;
      for (let k = 0; k < 6; k++) {
        const z0 = zb + L * k / 6, z1 = zb + L * (k + 1) / 6, h = 1.6 - 0.3 * (k + 0.5) / 6;
        B.box('oak', [x - 0.03, 0.05, z0], [x + 0.03, h, z1], C.white, fr);
      }
      B.beam('furniture', frameFn(fr)([x, 1.62, zb]), frameFn(fr)([x, 1.32, zEnd]), 0.08, 0.06, hex('#6b4a2e'));
      B.box('oak', [x - 0.07, 0, zEnd - 0.14], [x + 0.07, top, zEnd], C.white, fr);
      blocks.push([x - 0.07, zb, x + 0.07, zEnd, 1.6]);
    };
    const xs = []; for (let k = 0; k <= n; k++) xs.push(-w / 2 + k * sw);
    for (const x of xs) part(x);
    if (bw) {
      // the loose box: its far side, and a front of boards with a half door (open) toward the stalls' end
      part(w / 2);
      const xa = -w / 2 + n * sw, door = 1.3;
      for (const [a, b] of [[xa + 0.07, w / 2 - door - 0.1]]) {
        B.box('oak', [a, 0.05, zf - 0.1], [b, 1.35, zf - 0.04], C.white, fr);
        B.beam('furniture', frameFn(fr)([a, 1.38, zf - 0.07]), frameFn(fr)([b, 1.38, zf - 0.07]), 0.07, 0.06, hex('#6b4a2e'));
        blocks.push([a, zf - 0.1, b, zf - 0.04, 1.4]);
      }
      // the half door: a door of the building's, hinged at the end of the boards, shutting across the gap to the
      // box's far side and opening out into the aisle; tapped, it opens and shuts as the others do (Dave, 13 Dec:
      // "Tapping on a stable bay door should work like any other door")
      const hx = w / 2 - door - 0.1, lz = zf - 0.07, dw = door + 0.03, T = frameFn(fr), R0 = frameFn({ o: [0, 0, 0], yaw: fr.yaw });
      const leaf = new Builder();
      leaf.box('oak', [0.01, 0.15, -0.03], [dw - 0.04, 1.3, 0.03], C.white);
      for (const y of [0.35, 1.05]) leaf.box('oak', [0.03, y, -0.04], [dw - 0.25, y + 0.05, 0.04], IRON);
      const u = R0([1, 0, 0]), v = R0([0, 0, 1]), a0 = Math.atan2(-u[2], u[0]);
      let tOpen = Math.atan2(-v[2], v[0]) - a0; tOpen = Math.atan2(Math.sin(tOpen), Math.cos(tOpen)) * 0.97;
      const cs = [[hx, lz - 0.05], [hx + dw, lz - 0.05], [hx + dw, lz + 0.05], [hx, lz + 0.05]].map(([x, z]) => T([x, 0, z]));
      const y0 = fr.o[1];
      doors.push({
        hinge: T([hx, 0, lz]), a0, open: true, angle: tOpen, tOpen, width: dw, height: 1.3, uvTile: true,
        centre: T([hx + dw / 2, 0, lz]), leaf,
        closedBox: { min: [Math.min(...cs.map((c) => c[0])), y0, Math.min(...cs.map((c) => c[2]))], max: [Math.max(...cs.map((c) => c[0])), y0 + 1.3, Math.max(...cs.map((c) => c[2]))] }
      });
    }
    // the manger along the back wall: a boarded trough 0.9 m up, on oak legs
    const mz = zb + 0.5;
    B.box('oak', [-w / 2, 0.85, zb], [w / 2, 0.9, mz], C.white, fr);
    B.box('oak', [-w / 2, 0.9, mz - 0.05], [w / 2, 1.15, mz], C.white, fr);
    for (const x of xs.slice(0, -1).map((x) => x + sw / 2).concat(bw ? [w / 2 - bw / 2] : [])) {
      B.box('oak', [x - 0.05, 0, mz - 0.1], [x + 0.05, 0.85, mz], C.white, fr);
      B.box('hay', [x - sw / 2 + 0.12, 0.9, zb + 0.05], [x + sw / 2 - 0.12, 0.98, mz - 0.06], hex('#c8b890'), fr);   // (oats and chaff)
    }
    blocks.push([-w / 2, zb, w / 2, mz, 1.15]);
    // the hay rack over it: a rail on the wall, another out over the manger, staves between, hay in it
    const rb = [zb + 0.04, 1.35], rf = [zb + 0.55, 2.05];
    B.beam('furniture', frameFn(fr)([-w / 2, rb[1], rb[0]]), frameFn(fr)([w / 2, rb[1], rb[0]]), 0.06, 0.06, hex('#6b4a2e'));
    B.beam('furniture', frameFn(fr)([-w / 2, rf[1], rf[0]]), frameFn(fr)([w / 2, rf[1], rf[0]]), 0.07, 0.07, hex('#6b4a2e'));
    for (let x = -w / 2 + 0.08; x < w / 2; x += 0.14) B.beam('furniture', frameFn(fr)([x, rb[1], rb[0]]), frameFn(fr)([x, rf[1], rf[0]]), 0.025, 0.025, hex('#5a3d25'));
    // (the hay in it: one mass heaped against the wall behind the staves, its face sloping with them and its top
    // uneven, in strips 0.2 m wide; it had been loose blocks that read as little bales)
    const T = frameFn(fr), hz = (k) => 2.0 + 0.07 * Math.sin(k * 1.7) + 0.05 * Math.sin(k * 4.3 + 1);
    const face = (y) => rb[0] + (rf[0] - rb[0]) * (y - rb[1]) / (rf[1] - rb[1]) - 0.03;   // (just behind the staves)
    const ns = Math.round(w / 0.2);
    for (let k = 0; k < ns; k++) {
      const xa = -w / 2 + w * k / ns, xb = -w / 2 + w * (k + 1) / ns, ya = hz(k), yb = hz(k + 1), y0 = rb[1] + 0.02;
      const zw = zb + 0.02;
      B.quad('hay', T([xa, y0, face(y0)]), T([xb, y0, face(y0)]), T([xb, yb, face(yb)]), T([xa, ya, face(ya)]), C.white, [[xa, y0], [xb, y0], [xb, yb], [xa, ya]]);
      B.quad('hay', T([xa, ya, face(ya)]), T([xb, yb, face(yb)]), T([xb, yb + 0.03, zw]), T([xa, ya + 0.03, zw]), C.white, [[xa, 0], [xb, 0], [xb, 0.5], [xa, 0.5]]);
    }
    for (const [xe, sgn] of [[-w / 2, -1], [w / 2, 1]]) {
      const y0 = rb[1] + 0.02, yt = hz(sgn < 0 ? 0 : ns), pts = [[y0, face(y0)], [yt, face(yt)], [yt + 0.03, zb + 0.02], [y0, zb + 0.02]].map(([y, z]) => T([xe, y, z]));
      if (sgn < 0) B.quad('hay', pts[0], pts[1], pts[2], pts[3], C.white, [[0, 0], [0, 0.5], [0.5, 0.5], [0.5, 0]]);
      else B.quad('hay', pts[3], pts[2], pts[1], pts[0], C.white, [[0, 0], [0, 0.5], [0.5, 0.5], [0.5, 0]]);
    }
    // bedding on the floor, each stall and the box: dirty straw and dung (Dave's picture, 14 Dec: "a tile we could use
    // for the floor of the stable bays which features dirty straw and horse dung"; `bedding` in the site's surfaces),
    // and the gutter along their fronts
    const bed = f.bedding ?? 'bedding';
    for (let k = 0; k < n; k++) B.box(bed, [xs[k] + 0.04, -0.035, zb + 0.5], [xs[k + 1] - 0.04, 0.015, zf - 0.2], C.white, fr);   // (its top 1.5 cm over the floor one stands on: Dave, 18 Dec)
    if (bw) B.box(bed, [w / 2 - bw + 0.08, -0.035, zb + 0.5], [w / 2 - 0.08, 0.015, zf - 0.15], C.white, fr);
    B.box('stone', [-w / 2, 0.0, zf + 0.15], [w / 2, 0.012, zf + 0.4], hex('#5e5850'), fr);
    return { blocks, doors };
  },
  saddleRack: (B, f, fr) => {
    // the tack room's wall: oak pegs, a saddle on each, bridles and halters on hooks over them (on the wall,
    // facing +z)
    const n = f.n ?? 4, w = f.w ?? n * 0.8, leather = hex('#5c3720'), dark = hex('#3e2414');
    for (let k = 0; k < n; k++) {
      const x = -w / 2 + w * (k + 0.5) / n, y = 1.05 + (k % 2) * 0.55;
      B.beam('furniture', frameFn(fr)([x, y, 0]), frameFn(fr)([x, y, 0.5]), 0.08, 0.08, hex('#6b4a2e'));
      // the saddle: its seat over the peg, the skirts down either side, a stirrup on its leather
      B.box('fabric', [x - 0.2, y + 0.04, 0.04], [x + 0.2, y + 0.14, 0.52], leather, fr);
      B.box('fabric', [x - 0.16, y + 0.14, 0.04], [x + 0.16, y + 0.24, 0.14], leather, fr);
      B.box('fabric', [x - 0.12, y + 0.14, 0.44], [x + 0.12, y + 0.2, 0.52], leather, fr);
      for (const sx of [-1, 1]) {
        B.box('fabric', [x + sx * 0.22 - 0.02, y - 0.3, 0.12], [x + sx * 0.22 + 0.02, y + 0.1, 0.46], dark, fr);
        B.box('furniture', [x + sx * 0.25 - 0.01, y - 0.62, 0.28], [x + sx * 0.25 + 0.01, y - 0.3, 0.3], dark, fr);
        B.box('furniture', [x + sx * 0.25 - 0.06, y - 0.66, 0.24], [x + sx * 0.25 + 0.06, y - 0.62, 0.34], IRON, fr);
      }
      // a bridle on a hook above: the headpiece and reins hanging in a loop
      const yh = 2.35;
      B.box('furniture', [x - 0.02, yh - 0.02, 0], [x + 0.02, yh + 0.02, 0.1], IRON, fr);
      B.box('fabric', [x - 0.1, yh - 0.55, 0.07], [x - 0.08, yh, 0.09], dark, fr);
      B.box('fabric', [x + 0.08, yh - 0.55, 0.07], [x + 0.1, yh, 0.09], dark, fr);
      B.box('fabric', [x - 0.1, yh - 0.57, 0.07], [x + 0.1, yh - 0.55, 0.09], dark, fr);
      B.box('furniture', [x - 0.07, yh - 0.6, 0.06], [x + 0.07, yh - 0.56, 0.1], IRON, fr);
    }
    return { blocks: [[-w / 2, 0, w / 2, 0.55, 1.8]] };
  },
  fireplace: (B, f, fr) => {
    B.box('stone', [-0.75, 0, -0.35], [0.75, 1.1, 0.0], hex('#d8d0c2'), fr);
    B.box('furniture', [-0.4, 0.05, -0.3], [0.4, 0.75, 0.005], C.black, fr);
    B.box('stone', [-0.85, 1.1, -0.38], [0.85, 1.16, 0.06], hex('#cfc6b6'), fr);
    B.box('stone', [-0.8, 0, 0.0], [0.8, 0.04, 0.45], hex('#6b6560'), fr);
    for (const x of [-0.5, 0.2, 0.55]) B.cyl('furniture', x, -0.2, 0.05, 1.16, 1.36, [C.copper, C.teal, C.white][Math.abs(Math.round(x * 10)) % 3], fr, 8);
    return { block: [0.85, 0.4, 1.16] };
  }
};

/** Furniture from a package (packages/minstrels-gallery): addFurniture({ type: (B, f, fr, { R, ceiling, floorY }) → { block?, seats?, … } }), as those in FURNITURE; and what they are made with. */
export const addFurniture = (types) => { Object.assign(FURNITURE, types); };
export const KIT = { frameFn, candle, IRON, LIGHT: CANDLE_LIGHT, benchSeats, candlelight };
