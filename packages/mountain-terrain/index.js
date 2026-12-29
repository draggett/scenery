// Package "mountain-terrain" (scenery-package/1): the ground of a world in the mountains, from the
// site's "terrain" (stage 3 of notes/castle-plan.md; the castle's first own package). Taxonomy:
// nature.terrain.mountain.
//
// The height is made from a few hand-placed features, shaped after Dave's topographic map:
//   profile  [[z, y], ...]: the general fall from the peaks (north, -z) to the valley (south), eased;
//   noise    { scale, amp: [[z, amp], ...], octaves }: ridged noise, its amplitude by z (rugged peaks,
//            gentler slopes lower down);
//   gorges   [{ line, depth, width }]: V-shaped cuts along a line (the streams);
//   valleys  [{ line, y, width }]: flat floors (the river's);
//   rim      { from, y }: the ground rises toward y at the edge of the mesh, so it meets the panorama
//            near its horizon and no gap shows between them;
//   ledges   { step, amount, slope: [from, to], crag, cragScale, clear: [from, to] }: steep ground stepped
//            into ledges and risers and broken by crag noise (heightField);
//   plateau  { polygon, y, cliff, cliffHeight, below, blend }: flat at y inside (the castle's courtyards
//            and terraces, at y = 0, where walking, routes and figures need nothing new yet), falling
//            away outside as a crag (cliff metres down per metre out, for cliffHeight metres, then
//            `below` per metre) until it meets the ground, or rising to it over blend metres where the
//            ground is higher.
// The mesh is one height field on a grid that is fine near the castle and coarser further out
// (near.step metres within near.half, growing by `growth` per step out to `extent`), shaded by the
// renderer's procId 13 (meadow, forest, rock and snow by height and slope; the site's paving, gravel
// and soil inside the plateau). A parapet runs round the plateau's edge where it is open (parapet:
// { height, width, gaps: [[from, to] as fractions along the outline] }), and the walker is kept on the
// plateau by it. heightAt(x, z) is added to the model as groundAt, for what comes later (a trail down
// the mountain: nav, routes and figures off the flat).
import { plain, noise3, identity } from '../../js/site-kit.js';

const lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** A smooth curve through [[k, v], ...] (sorted by k): Catmull-Rom, flat beyond the ends. */
function curve(pts, k) {
  const n = pts.length;
  if (k <= pts[0][0]) return pts[0][1];
  if (k >= pts[n - 1][0]) return pts[n - 1][1];
  let i = 1; while (k > pts[i][0]) i++;
  const [k0, v0] = pts[i - 1], [k1, v1] = pts[i], t = (k - k0) / (k1 - k0), dk = k1 - k0;
  const slope = (a, b) => (pts[b][1] - pts[a][1]) / (pts[b][0] - pts[a][0]);
  const m0 = i - 2 >= 0 ? slope(i - 2, i) : slope(i - 1, i), m1 = i + 1 < n ? slope(i - 1, i + 1) : slope(i - 1, i);
  const t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * v0 + (t3 - 2 * t2 + t) * dk * m0 + (-2 * t3 + 3 * t2) * v1 + (t3 - t2) * dk * m1;
}

function segDist(x, z, a, b) {
  const dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz || 1;
  const t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (z - a[1]) * dz) / L));
  return Math.hypot(x - a[0] - t * dx, z - a[1] - t * dz);
}
const lineDist = (x, z, line) => { let d = Infinity; for (let i = 0; i < line.length - 1; i++) d = Math.min(d, segDist(x, z, line[i], line[i + 1])); return d; };

/** Signed distance to a polygon: negative inside. */
function polyDist(x, z, poly) {
  let inside = false, d = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    d = Math.min(d, segDist(x, z, poly[j], poly[i]));
  }
  return inside ? -d : d;
}

/** The terrain's height function from the site's "terrain", with ledges and crags on its steep ground. */
export function heightField(T) {
  const H = baseField(T), L = T.ledges;
  if (!L) return H;
  // ledges (Dave, 9 Dec: "Add ledges and crags to the terrain shape"; the steep faces were smooth, so
  // from the wall a sunlit face read as even, with nothing to catch the light): where the ground is
  // steep (its gradient from slope[0] to slope[1]), the height is pulled toward a staircase, a flat-ish
  // ledge and then a steep riser every `step` metres up (the step and its phase varying with place, so
  // the ledges wander and tilt rather than follow the contours), and broken by ridged crag noise
  // (`crag` metres, about `cragScale` across). Kept `clear` metres off the plateau (its lip and parapet).
  const seed = (T.seed ?? 1) + 101, e = 3;
  const vn = (x, z, f, k) => noise3(x * f, seed * 5.1 + k, z * f) * 2 - 1;
  const [s0, s1] = L.slope ?? [0.65, 1.25], step = L.step ?? 14, amt = L.amount ?? 0.75;
  const cragA = L.crag ?? 5, cragF = 1 / (L.cragScale ?? 22), clear = L.clear ?? [3, 12], P = T.plateau;
  return (x, z) => {
    const h = H(x, z);
    if (P && polyDist(x, z, P.polygon) < clear[0]) return h;
    const gx = (H(x + e, z) - H(x - e, z)) / (2 * e), gz = (H(x, z + e) - H(x, z - e)) / (2 * e);
    let w = sstep(s0, s1, Math.hypot(gx, gz));
    if (P) w *= sstep(clear[0], clear[1], polyDist(x, z, P.polygon));
    if (w <= 0) return h;
    // (not terraces: the ledges come in patches, jog up and down over tens of metres, tilt, and vary in
    // pitch; each a narrow shelf under a taller riser)
    const S = step * (0.5 + 1.0 * (0.5 + 0.5 * vn(x, z, 1 / 140, 1)));
    const ph = S * 2 * vn(x, z, 1 / 220, 2) + S * 0.7 * vn(x, z, 1 / 45, 6) + 0.12 * (x * 0.6 + z * 0.8) * vn(x, z, 1 / 400, 7);
    const t = (h + ph) / S, f = t - Math.floor(t);
    const terr = (Math.floor(t) + sstep(0.28, 0.85, f)) * S - ph;
    const patch = sstep(-0.25, 0.35, vn(x, z, 1 / 70, 5));
    const r = 1 - Math.abs(vn(x, z, cragF, 3)), r2 = 1 - Math.abs(vn(x, z, cragF * 2.7, 4));
    const crag = cragA * (r * r + 0.5 * r2 * r2 - 0.62);
    return h + w * (amt * patch * (terr - h) + crag);
  };
}

function baseField(T) {
  const seed = T.seed ?? 1, N = T.noise || {}, oct = N.octaves ?? 6, W = N.warp ?? 0;
  const vn = (x, z, f, k) => noise3(x * f, seed * 7.3 + k, z * f) * 2 - 1;      // value noise, -1..1
  const ridged = (x, z) => {
    let s = 0, a = 0.5, f = 1 / (N.scale ?? 400), norm = 0, prev = 1;
    for (let i = 0; i < oct; i++) {
      const r = 1 - Math.abs(vn(x, z, f, i * 13.1));
      const v = r * r * (i ? Math.min(1, prev * 1.6) : 1);     // finer ridges follow the coarser ones' crests
      s += a * v; norm += a; prev = v; a *= 0.5; f *= 2.03;
    }
    return s / norm - 0.3;
  };
  const P = T.plateau;
  return (x, z) => {
    // a little domain warp: no straight lines in the ridges or the gorges
    const wx = W ? x + W * vn(x, z, 1 / 900, 50) + 0.35 * W * vn(x, z, 1 / 300, 51) : x;
    const wz = W ? z + W * vn(x, z, 1 / 900, 60) + 0.35 * W * vn(x, z, 1 / 300, 61) : z;
    let h = T.profile ? curve(T.profile, z) : 0;
    if (N.amp) h += curve(N.amp, z) * ridged(wx, wz);
    for (const g of T.gorges || []) {
      const d = lineDist(wx, wz, g.line) / g.width;
      if (d < 1) h -= g.depth * (0.8 + 0.4 * noise3(x / 300, 3, z / 300)) * (1 - d) ** 1.4;
    }
    for (const v of T.valleys || []) {
      const d = lineDist(wx, wz, v.line);
      h = lerp(h, v.y + 6 * vn(x, z, 1 / 120, 70), 1 - sstep(v.width * 0.35, v.width, d));
    }
    if (T.rim) {
      const r = Math.max(Math.abs(x), Math.abs(z));
      h = lerp(h, Math.max(h, T.rim.y + 120 * ridged(x * 1.7, z * 1.7)), sstep(T.rim.from, T.extent ?? 2800, r));
    }
    if (P) {
      const d = polyDist(x, z, P.polygon), y = P.y ?? 0;
      if (d <= 0) return y;
      if (h >= y) return lerp(y, h, sstep(0, P.blend ?? 60, d));
      // a crag: falling cliff metres per metre (rounded at its lip, ragged) to the ground below
      const C = P.cliff ?? 1.3, D1 = (P.cliffHeight ?? 40) / C, dd = d + 6 * vn(x, z, 1 / 40, 81);
      const fall = C * Math.min(dd, D1) * sstep(0, 3, d) + (P.below ?? 0.6) * Math.max(0, dd - D1);
      const crag = y - fall - 0.15 * Math.min(d, 2) - 4 * sstep(1, 8, d) * vn(x, z, 1 / 7, 80);
      return Math.max(h, crag);
    }
    return h;
  };
}

/** Grid positions along one axis: fine within half, growing outward to extent. */
function axis(T) {
  const near = T.near || {}, step = near.step ?? 2, half = near.half ?? 110, g = T.growth ?? 1.055, E = T.extent ?? 2800;
  const out = [];
  for (let s = 0; s <= half; s += step) out.push(s);
  let s = out[out.length - 1], d = step;
  while (s < E) { d *= g; s = Math.min(E, s + d); out.push(s); }
  return [...out.slice(1).reverse().map((v) => -v), ...out];
}

function terrainMesh(T, H, ctx) {
  const xs = axis(T), zs = axis(T), nx = xs.length, nz = zs.length;
  const pos = new Float32Array(nx * nz * 3), nor = new Float32Array(nx * nz * 3);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = xs[i], z = zs[j], k = (j * nx + i) * 3;
    pos[k] = x; pos[k + 1] = H(x, z); pos[k + 2] = z;
  }
  // normals from the grid's own neighbours (so they match the facets at every spacing)
  const y = (i, j) => pos[(j * nx + i) * 3 + 1];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const i0 = Math.max(0, i - 1), i1 = Math.min(nx - 1, i + 1), j0 = Math.max(0, j - 1), j1 = Math.min(nz - 1, j + 1);
    const gx = (y(i1, j) - y(i0, j)) / (xs[i1] - xs[i0]), gz = (y(i, j1) - y(i, j0)) / (zs[j1] - zs[j0]);
    const l = Math.hypot(gx, 1, gz), k = (j * nx + i) * 3;
    nor[k] = -gx / l; nor[k + 1] = 1 / l; nor[k + 2] = -gz / l;
  }
  const idx = new Uint32Array((nx - 1) * (nz - 1) * 6);
  let q = 0;
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
    // split each cell along its flatter diagonal (the crag's edge stays crisp)
    if (Math.abs(y(i, j) - y(i + 1, j + 1)) <= Math.abs(y(i + 1, j) - y(i, j + 1))) { idx.set([a, c, d, a, d, b], q); }
    else { idx.set([a, c, b, b, c, d], q); }
    q += 6;
  }
  const [mx0, mz0, mw, mh] = ctx.map.rect;
  return {
    position: pos, normal: nor, uv: null, colour: null, indices: idx, vertexCount: nx * nz, matrix: identity(),
    // the world's surface textures for the paving and the meadow, if it names them (terrain.surfaces),
    // carried in baseColor: [paving layer + 1, tile, meadow layer + 1, tile] (js/mesh-gpu.js terrainCol)
    materialData: plain({ image: ctx.groundImage, linear: true, sampler: { wrapS: 'clamp-to-edge', wrapT: 'clamp-to-edge' }, baseColor: surfaceSlots(T, ctx) }),
    procId: 13, params: [mx0, mz0, 1 / mw, 1 / mh], params2: rockSlot(T, ctx), noShadow: true, part: 'ground'
  };
}

// the rock faces' picture (terrain.surfaces.rock), [layer + 1, tile, 0, 0] (js/mesh-gpu.js rockTri)
function rockSlot(T, ctx) {
  const s = T.surfaces?.rock && ctx.surfaces?.[T.surfaces.rock];
  return s ? [s.layer + 1, s.tile ?? 4, 0, 0] : [0, 1, 0, 0];
}

function surfaceSlots(T, ctx) {
  const slot = (name) => { const s = name && ctx.surfaces?.[name]; return s ? [s.layer + 1, s.tile ?? 2] : [0, 1]; };
  return [...slot(T.surfaces?.paving), ...slot(T.surfaces?.meadow)];
}

/** A low stone wall along the plateau's outline (but its gaps), as boxes per edge, and nav capsules. */
function parapet(T, ctx) {
  const P = T.plateau, W = P.parapet;
  if (!W) return null;
  const pts = P.polygon, n = pts.length, h = W.height ?? 1.0, w = W.width ?? 0.5, inset = W.inset ?? w / 2;
  // edges' lengths, for the gaps (fractions along the outline)
  const lens = pts.map((p, i) => Math.hypot(pts[(i + 1) % n][0] - p[0], pts[(i + 1) % n][1] - p[1]));
  const total = lens.reduce((a, b) => a + b, 0);
  const open = (t) => (W.gaps || []).some(([a, b]) => t >= a && t <= b);
  const p = [], nr = [], uv = [], ix = [];
  const quad = (v, nn, u) => { const b = p.length / 3; for (let k = 0; k < 4; k++) { p.push(...v[k]); nr.push(...nn); uv.push(...u[k]); } ix.push(b, b + 1, b + 2, b, b + 2, b + 3); };
  // the polygon's winding: inward normal from its signed area
  let area = 0; for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; area += a[0] * b[1] - b[0] * a[1]; }
  const sgn = area > 0 ? 1 : -1;
  let along = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n], L = lens[i];
    const steps = Math.max(1, Math.ceil(L / 1.0));
    for (let s = 0; s < steps; s++) {
      const t0 = s / steps, t1 = (s + 1) / steps;
      if (open((along + L * (t0 + t1) / 2) / total)) continue;
      const dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L;
      const nx = -dz * sgn, nz = dx * sgn;             // inward
      const P0 = [a[0] + (b[0] - a[0]) * t0 + nx * inset, a[1] + (b[1] - a[1]) * t0 + nz * inset];
      const P1 = [a[0] + (b[0] - a[0]) * t1 + nx * inset, a[1] + (b[1] - a[1]) * t1 + nz * inset];
      const o = [nx * w / 2, nz * w / 2];
      const inA = [P0[0] + o[0], P0[1] + o[1]], inB = [P1[0] + o[0], P1[1] + o[1]], outA = [P0[0] - o[0], P0[1] - o[1]], outB = [P1[0] - o[0], P1[1] - o[1]];
      const u0 = along + L * t0, u1 = along + L * t1, yb = -1.2;   // (down past the lip, against the crag)
      quad([[inA[0], yb, inA[1]], [inA[0], h, inA[1]], [inB[0], h, inB[1]], [inB[0], yb, inB[1]]], [nx, 0, nz], [[u0, yb], [u0, h], [u1, h], [u1, yb]]);
      quad([[outB[0], yb, outB[1]], [outB[0], h, outB[1]], [outA[0], h, outA[1]], [outA[0], yb, outA[1]]], [-nx, 0, -nz], [[u1, yb], [u1, h], [u0, h], [u0, yb]]);
      quad([[inA[0], h, inA[1]], [outA[0], h, outA[1]], [outB[0], h, outB[1]], [inB[0], h, inB[1]]], [0, 1, 0], [[u0, 0], [u0, w], [u1, w], [u1, 0]]);
      ctx.nav.capsules.push({ a: P0, b: P1, r: w / 2 });
    }
    along += L;
  }
  if (!ix.length) return null;
  // the winding of each quad faces its normal (two-sided off): fix by testing the first triangle
  return {
    position: new Float32Array(p), normal: new Float32Array(nr), uv: new Float32Array(uv), colour: null,
    indices: new Uint32Array(ix), vertexCount: p.length / 3, matrix: identity(),
    materialData: plain({ baseColor: [0.42, 0.4, 0.37, 1], doubleSided: true }), procId: 5, params: [1, 0, 0, 0]
  };
}

export const builders = {
  terrain: {
    build([T], ctx) {
      if (!T) return;
      const H = heightField(T);
      ctx.primitives.push(terrainMesh(T, H, ctx));
      const wall = parapet(T, ctx);
      if (wall) ctx.primitives.push(wall);
      ctx.model.groundAt = H;
    }
  }
};
