// Site plan → renderable park (PLAN.md section 3, format scenery-site/1). No framework.
//
// buildSite(site) returns the same shape as loadGltf (primitives, spawns, seats, triangles) plus
// what the renderer needs for the procedural parts:
//   - a material map: the regions rasterised with Canvas 2D at 0.1 m per pixel, in precedence
//     order (lawn < bed < path < gravel < footprint), channels R = bed soil, G = paving,
//     B = gravel (black = lawn); the ground shader blends the surfaces by these weights;
//   - the ground: one large flat quad (procedural material 1, shaded from the map);
//   - hedges swept along their polylines (procedural material 2, leafy shading), with a small
//     deterministic surface displacement;
//   - benches (boxes, with two seats each), spawn points;
//   - trees and flowers: not drawn yet (next steps); trees are already checked for clearance.
// Everything is deterministic: the same site.json gives the same park.

import { composeTRS, identity } from './mat4.js';
import { buildTree, leafTexture, SPECIES, rng } from './trees.js';
import { flowerAtlas, plantBed } from './flowers.js';
import { buildBuilding, footprint, MATERIALS, TWO_SIDED } from './buildings.js';
import { Nav } from './nav.js';
import { multiply } from './mat4.js';

const RES = 0.1;                 // metres per material-map pixel
const MARGIN = 2;                // map margin beyond the bounds (paths run past the gates)
const DEG = Math.PI / 180;

// ---------------------------------------------------------------- shapes
export function outline(r, segs = 72) {
  if (r.polygon) return r.polygon;
  if (r.circle) {
    const [cx, cz, rad] = r.circle;
    return Array.from({ length: segs }, (_, i) => { const a = (2 * Math.PI * i) / segs; return [cx + rad * Math.cos(a), cz + rad * Math.sin(a)]; });
  }
  if (r.ellipse) {
    const [cx, cz, rx, rz, rot = 0] = r.ellipse, c = Math.cos(rot * DEG), s = Math.sin(rot * DEG);
    return Array.from({ length: segs }, (_, i) => {
      const a = (2 * Math.PI * i) / segs, x = rx * Math.cos(a), z = rz * Math.sin(a);
      return [cx + c * x - s * z, cz + s * x + c * z];
    });
  }
  return null;
}

/** Catmull-Rom through the points (uniform), `per` samples per segment. */
export function smooth(pts, per = 10) {
  if (pts.length < 3) return pts.map((p) => [...p]);
  const closed = pts[0][0] === pts.at(-1)[0] && pts[0][1] === pts.at(-1)[1];
  const P = (i) => {
    if (closed) { const n = pts.length - 1; return pts[((i % n) + n) % n]; }
    return pts[Math.max(0, Math.min(pts.length - 1, i))];
  };
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    for (let k = 0; k < per; k++) {
      const t = k / per, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map((c) => 0.5 * (2 * p1[c] + (-p0[c] + p2[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3)));
    }
  }
  out.push([...pts.at(-1)]);
  return out;
}

// ---------------------------------------------------------------- deterministic noise (JS side)
function hash3(x, y, z) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const f = (t) => t * t * (3 - 2 * t), u = f(x - xi), v = f(y - yi), w = f(z - zi);
  const L = (a, b, t) => a + (b - a) * t;
  const c = (dx, dy, dz) => hash3(xi + dx, yi + dy, zi + dz);
  return L(L(L(c(0, 0, 0), c(1, 0, 0), u), L(c(0, 1, 0), c(1, 1, 0), u), v),
    L(L(c(0, 0, 1), c(1, 0, 1), u), L(c(0, 1, 1), c(1, 1, 1), u), v), w);
}

// ---------------------------------------------------------------- material map
const PRECEDENCE = { lawn: 0, bed: 1, path: 2, paving: 2, gravel: 3, footprint: 4 };
const SURFACE_RGB = { soil: '#ff0000', paving: '#00ff00', gravel: '#0000ff', lawn: '#000000' };

export function rasterise(site) {
  const [[bx0, bz0], [bx1, bz1]] = site.bounds;
  const x0 = bx0 - MARGIN, z0 = bz0 - MARGIN, w = bx1 - bx0 + 2 * MARGIN, h = bz1 - bz0 + 2 * MARGIN;
  const W = Math.round(w / RES), H = Math.round(h / RES);
  const canvas = new OffscreenCanvas(W, H);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  ctx.setTransform(1 / RES, 0, 0, 1 / RES, -x0 / RES, -z0 / RES);   // world metres → pixels
  // (a region with "over": true is drawn over all the others: a lawn or bed set into paving, the castle)
  const rank = (r) => (r.over ? 10 : 0) + (PRECEDENCE[r.type] ?? 0);
  const regions = (site.regions || []).map((r, i) => ({ r, i })).sort((a, b) => rank(a.r) - rank(b.r) || a.i - b.i);
  const fillShape = (pts) => { ctx.beginPath(); pts.forEach(([x, z], k) => (k ? ctx.lineTo(x, z) : ctx.moveTo(x, z))); ctx.closePath(); ctx.fill(); };
  for (const { r } of regions) {
    if (r.type === 'lawn') { ctx.fillStyle = SURFACE_RGB.lawn; fillShape(outline(r)); continue; }
    if (r.type === 'bed') { ctx.fillStyle = SURFACE_RGB.soil; fillShape(outline(r)); continue; }
    if (r.type === 'gravel') { ctx.fillStyle = SURFACE_RGB.gravel; fillShape(outline(r)); continue; }
    if (r.type === 'paving') { ctx.fillStyle = SURFACE_RGB.paving; fillShape(outline(r)); continue; }   // a paved area (the dance floor)
    if (r.type === 'path') {
      ctx.strokeStyle = SURFACE_RGB[r.surface] || SURFACE_RGB.paving;
      ctx.lineWidth = r.width || 2; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      ctx.beginPath();
      if (r.circle) ctx.arc(r.circle[0], r.circle[1], r.circle[2], 0, 2 * Math.PI);
      else smooth(r.line).forEach(([x, z], k) => (k ? ctx.lineTo(x, z) : ctx.moveTo(x, z)));
      ctx.stroke();
      continue;
    }
    if (r.type === 'footprint') {
      const pts = outline(r);
      if (r.surround) {                 // gravel ring: the outline stroked at twice the width
        ctx.strokeStyle = SURFACE_RGB[r.surround.surface] || SURFACE_RGB.gravel; ctx.lineWidth = 2 * r.surround.width; ctx.lineJoin = 'round';
        ctx.beginPath(); pts.forEach(([x, z], k) => (k ? ctx.lineTo(x, z) : ctx.moveTo(x, z))); ctx.closePath(); ctx.stroke();
        ctx.fillStyle = SURFACE_RGB[r.surround.surface] || SURFACE_RGB.gravel; fillShape(pts);
      }
      ctx.fillStyle = SURFACE_RGB.paving; fillShape(pts);
    }
  }
  const pixels = ctx.getImageData(0, 0, W, H).data;
  const sample = (x, z) => {
    const px = Math.floor((x - x0) / RES), pz = Math.floor((z - z0) / RES);
    if (px < 0 || pz < 0 || px >= W || pz >= H) return [0, 0, 0];
    const o = (pz * W + px) * 4; return [pixels[o] / 255, pixels[o + 1] / 255, pixels[o + 2] / 255];
  };
  return { canvas, rect: [x0, z0, w, h], sample, worn: worn(site, W, H, x0, z0) };
}
/**
 * Where feet have worn the ground (Dave, 30 Dec: "enhanced to show well worn paths"): regions of type "worn" ({ line: [[x, z], …], width in m, wear 0 to 1 }) as a
 * canvas of the map's size, white in the middle of a way and fading out to its edges; null where a site has none. The map's alpha carries it.
 */
function worn(site, W, H, x0, z0) {
  const ways = (site.regions || []).filter((r) => r.type === 'worn'); if (!ways.length) return null;
  const canvas = new OffscreenCanvas(W, H), ctx = canvas.getContext('2d', { willReadFrequently: true }), N = 10;
  ctx.setTransform(1 / RES, 0, 0, 1 / RES, -x0 / RES, -z0 / RES); ctx.lineJoin = ctx.lineCap = 'round'; ctx.globalCompositeOperation = 'lighten';
  for (let k = 0; k < N; k++) for (const r of ways) {      // (the widest and faintest first; two ways that meet are no more worn than one)
    const v = Math.round(255 * (r.wear ?? 1) * (k + 1) / N); ctx.strokeStyle = `rgb(${v},${v},${v})`; ctx.lineWidth = (r.width ?? 2.4) * (1 - k / N);
    ctx.beginPath(); smooth(r.line).forEach(([x, z], i) => (i ? ctx.lineTo(x, z) : ctx.moveTo(x, z))); ctx.stroke();
  }
  return canvas;
}

// ---------------------------------------------------------------- geometry helpers
class Mesh {
  constructor() { this.p = []; this.n = []; this.c = []; this.i = []; }
  vert(p, n, c) { this.p.push(...p); this.n.push(...n); this.c.push(c[0], c[1], c[2], 1); return this.p.length / 3 - 1; }
  /** Axis-aligned box in local coordinates, transformed by m (rotation + translation). */
  box(lo, hi, c, m) {
    const [x0, y0, z0] = lo, [x1, y1, z1] = hi;
    const F = [
      [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]], [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1]],
      [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0]], [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0]],
      [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0]], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0]]
    ];
    for (const [a, b, cc, d, n] of F) {
      const nw = [m[0] * n[0] + m[4] * n[1] + m[8] * n[2], m[1] * n[0] + m[5] * n[1] + m[9] * n[2], m[2] * n[0] + m[6] * n[1] + m[10] * n[2]];
      const k = [a, b, cc, d].map((v) => this.vert(xf(m, v), nw, c));
      this.i.push(k[0], k[1], k[2], k[0], k[2], k[3]);
    }
  }
  primitive(extra) {
    return {
      position: new Float32Array(this.p), normal: new Float32Array(this.n), uv: null, colour: new Float32Array(this.c),
      indices: new Uint32Array(this.i), vertexCount: this.p.length / 3, matrix: identity(), ...extra
    };
  }
}
const xf = (m, v) => [0, 1, 2].map((r) => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r]);
const xfDir = (m, v) => [0, 1, 2].map((r) => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2]);
const norm3 = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const srgb = (h) => [1, 3, 5].map((i) => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const matYaw = (x, z, yawDeg, y = 0) => composeTRS([x, y, z], [0, Math.sin(yawDeg * DEG / 2), 0, Math.cos(yawDeg * DEG / 2)], [1, 1, 1]);
const yawToward = (from, to) => Math.atan2(to[0] - from[0], to[1] - from[1]) / DEG;

const plain = (extra = {}) => ({ baseColor: [1, 1, 1, 1], image: null, sampler: { wrapS: 'repeat', wrapT: 'repeat' }, emissive: [0, 0, 0], alphaCutoff: 0, doubleSided: false, ...extra });

/** Accumulates tree meshes (js/trees.js Geo) transformed into world space. */
class Merged {
  constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; this.i = []; }
  add(geo, m) {
    const base = this.p.length / 3;
    for (let k = 0; k < geo.p.length; k += 3) {
      const v = [geo.p[k], geo.p[k + 1], geo.p[k + 2]], n = [geo.n[k], geo.n[k + 1], geo.n[k + 2]];
      this.p.push(...xf(m, v));
      this.n.push(m[0] * n[0] + m[4] * n[1] + m[8] * n[2], m[1] * n[0] + m[5] * n[1] + m[9] * n[2], m[2] * n[0] + m[6] * n[1] + m[10] * n[2]);
    }
    for (const x of geo.uv) this.uv.push(x);
    for (const x of geo.c) this.c.push(x);
    for (const x of geo.i) this.i.push(x + base);
  }
  primitive(extra) {
    return {
      position: new Float32Array(this.p), normal: new Float32Array(this.n), uv: new Float32Array(this.uv), colour: new Float32Array(this.c),
      indices: new Uint32Array(this.i), vertexCount: this.p.length / 3, matrix: identity(), ...extra
    };
  }
}

// ---------------------------------------------------------------- hedges
const HEDGE_COLOUR = { yew: '#1f3a1a', box: '#33521f', laurel: '#2d5a22', privet: '#3a5f25', beech: '#4a6a2a' };

function hedgeProfile(w, h, style) {
  // (s across, y up) from the right foot over the top to the left foot
  const pts = [];
  if (style === 'clipped') {
    const r = Math.min(0.15, w / 4);
    pts.push([w / 2, 0], [w / 2, h * 0.5], [w / 2, h - r]);
    for (let k = 1; k <= 3; k++) { const a = (k / 4) * (Math.PI / 2); pts.push([w / 2 - r + r * Math.cos(a), h - r + r * Math.sin(a)]); }
    pts.push([w / 2 - r, h], [0, h], [-(w / 2 - r), h]);
    for (let k = 3; k >= 1; k--) { const a = (k / 4) * (Math.PI / 2); pts.push([-(w / 2 - r + r * Math.cos(a)), h - r + r * Math.sin(a)]); }
    pts.push([-w / 2, h - r], [-w / 2, h * 0.5], [-w / 2, 0]);
  } else {
    const h0 = h * 0.4;
    pts.push([w / 2 * 0.9, 0], [w / 2, h0 * 0.5]);
    for (let k = 0; k <= 12; k++) { const t = (k / 12) * Math.PI; pts.push([(w / 2) * Math.cos(t), h0 + (h - h0) * Math.pow(Math.sin(t), 0.7)]); }
    pts.push([-w / 2, h0 * 0.5], [-w / 2 * 0.9, 0]);
  }
  return pts;
}

function buildHedge(mesh, hg, seed) {
  const w = hg.width ?? 1, h = hg.height ?? 1.5, style = hg.style || 'clipped';
  const line = style === 'clipped' ? hg.line : smooth(hg.line, 6);
  // resample every ~0.25 m so the displacement has vertices to move
  const pts = [];
  for (let i = 0; i < line.length - 1; i++) {
    const [ax, az] = line[i], [bx, bz] = line[i + 1], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.25));
    for (let k = 0; k < n; k++) pts.push([ax + (bx - ax) * (k / n), az + (bz - az) * (k / n), k === 0 ? i : -1]);
  }
  pts.push([...line.at(-1), line.length - 1]);
  const prof = hedgeProfile(w, h, style);
  // profile normals (2-D, from neighbours)
  const pn = prof.map((p, j) => {
    const a = prof[Math.max(0, j - 1)], b = prof[Math.min(prof.length - 1, j + 1)];
    const ds = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(ds, dy) || 1;
    return [dy / l, -ds / l];      // outward (s, y)
  });
  const col = srgb(HEDGE_COLOUR[hg.species] || HEDGE_COLOUR.privet);
  const amp = style === 'clipped' ? 0.035 : 0.1;
  const rings = [];
  pts.forEach(([x, z], i) => {
    const prev = pts[Math.max(0, i - 1)], next = pts[Math.min(pts.length - 1, i + 1)];
    let tx = next[0] - prev[0], tz = next[1] - prev[1]; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    // miter: side vector perpendicular to the averaged tangent, scaled at corners
    let sx = -tz, sz = tx, miter = 1;
    if (i > 0 && i < pts.length - 1) {
      const ax = x - prev[0], az = z - prev[1], al = Math.hypot(ax, az) || 1;
      const cosHalf = (-az / al) * sx + (ax / al) * sz;
      miter = 1 / Math.max(0.5, Math.abs(cosHalf));
    }
    rings.push(prof.map(([s, y], j) => {
      const nx = sx * pn[j][0], nz = sz * pn[j][0], ny = pn[j][1];
      const px = x + sx * s * miter, pz = z + sz * s * miter;
      const endFade = Math.min(1, i / 3, (pts.length - 1 - i) / 3);
      const d = y < 0.02 ? 0 : endFade * amp * (noise3(px * 2.2 + seed, y * 2.2, pz * 2.2) * 0.7 + noise3(px * 6 + seed, y * 6, pz * 6) * 0.3 - 0.5) * 2;
      const shade = 0.85 + 0.3 * noise3(px * 0.7, y * 0.7, pz * 0.7 + seed);
      return mesh.vert([px + nx * d, y + ny * d, pz + nz * d], [nx, ny, nz], col.map((v) => v * shade));
    }));
  });
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < prof.length - 1; j++) {
      const a = rings[i][j], b = rings[i][j + 1], c = rings[i + 1][j + 1], d = rings[i + 1][j];
      mesh.i.push(a, d, c, a, c, b);
    }
  }
  // end caps: a fan from the profile's centre, wound to face outward
  for (const ri of [0, rings.length - 1]) {
    const A = pts[ri === 0 ? 0 : ri - 1], B = pts[ri === 0 ? 1 : ri];
    let tx = B[0] - A[0], tz = B[1] - A[1]; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    const sx = -tz, sz = tx, out = ri === 0 ? [-tx, 0, -tz] : [tx, 0, tz];
    const [x, z] = pts[ri];
    const ctr = mesh.vert([x, h * 0.5, z], out, col);
    const cap = prof.map(([s2, y]) => mesh.vert([x + sx * s2, y, z + sz * s2], out, col));
    const P = (k) => mesh.p.slice(3 * k, 3 * k + 3);
    for (let j = 0; j < cap.length; j++) {          // all the way round, the base edge included
      const j1 = (j + 1) % cap.length;
      const p0 = P(ctr), p1 = P(cap[j]), p2 = P(cap[j1]);
      const u = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], v = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      if (n[0] * out[0] + n[2] * out[2] >= 0) mesh.i.push(ctr, cap[j], cap[j1]); else mesh.i.push(ctr, cap[j1], cap[j]);
    }
  }
  return pts.length;
}

// ---------------------------------------------------------------- benches
const WOOD = srgb('#7a5434'), IRON = srgb('#26282b');
/**
 * A dance floor (Dave, 4 Dec: a group of dancers in the park): a paved circle (a 'paving' region in
 * site.json) ringed by short iron bollards, with gaps where paths come in (o.gaps: compass yaws, degrees).
 * Returns the bollards' places [x, z] (for the walkable map).
 */
function danceBollards(o) {
  const n = o.bollards ?? 12, r = o.radius + 0.25, gaps = (o.gaps || []).map((g) => g * DEG), out = [];
  for (let k = 0; k < n; k++) {
    const a = (2 * Math.PI * (k + 0.5)) / n;                   // a compass yaw: 0 toward +z, 90° toward +x
    if (gaps.some((g) => Math.abs(Math.atan2(Math.sin(a - g), Math.cos(a - g))) < 0.32)) continue;
    out.push([o.at[0] + r * Math.sin(a), o.at[1] + r * Math.cos(a)]);
  }
  return out;
}
function buildDanceFloor(mesh, o) {
  for (const [x, z] of danceBollards(o)) {
    const m = matYaw(x, z, 0);
    mesh.box([-0.07, 0, -0.07], [0.07, 0.62, 0.07], IRON, m);
    mesh.box([-0.1, 0.62, -0.1], [0.1, 0.68, 0.1], IRON, m);
  }
}

function buildBench(mesh, m) {
  // local frame: the sitter faces +z; seat 1.6 m wide, 0.45 m high, back toward -z
  for (const sx of [-0.7, 0.7]) {
    mesh.box([sx - 0.03, 0, -0.25], [sx + 0.03, 0.42, -0.19], IRON, m);
    mesh.box([sx - 0.03, 0, 0.13], [sx + 0.03, 0.62, 0.19], IRON, m);   // front leg, carried up as the arm rest's support
    mesh.box([sx - 0.03, 0.42, -0.25], [sx + 0.03, 0.86, -0.2], IRON, m);
    mesh.box([sx - 0.035, 0.62, -0.22], [sx + 0.035, 0.66, 0.22], IRON, m);   // arm rest
  }
  for (let k = 0; k < 4; k++) mesh.box([-0.8, 0.42, -0.2 + k * 0.1], [0.8, 0.45, -0.12 + k * 0.1], WOOD, m);
  // (the back's slats bolted on behind the uprights, clear of them: they had shared the uprights' back face, and
  // the two flickered seen from behind; Dave, 13 Dec)
  for (let k = 0; k < 3; k++) mesh.box([-0.8, 0.5 + k * 0.12, -0.285], [0.8, 0.59 + k * 0.12, -0.255], WOOD, m);
  // two seats (OMI_seat-like, in the bench frame)
  return [-0.4, 0.4].map((x) => ({ back: [x, 0.45, -0.2], knee: [x, 0.45, 0.2], foot: [x, 0, 0.35], angle: Math.PI / 2, offset: x, solid: { x: -x, hw: 0.8, front: 0.2, back: -0.285, top: 0.86, thick: 0.085 } }));
}

const roomName = (id) => ({ cafe: 'café', wc: 'WC', meeting: 'meeting room', sitting: 'sitting area', bedroom2: 'second bedroom', living: 'living room' }[id] || id);

// ---------------------------------------------------------------- doors
const matYawRad = (o, yaw) => composeTRS(o, [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)], [1, 1, 1]);
/**
 * A building's primitive lit as indoors, for views that leave its rooms out: [the part in its outside doorways (frame, reveals,
 * threshold) or outside its walls (a sign), always drawn; the rest, marked inside]. Either may be missing.
 */
export function splitInside(prim, b) {
  const P = prim.position, I = prim.indices, out = [], ins = [], e = 0.02;
  const zones = b.openings.filter((o) => o.zone).map((o) => [0, 1, 2].map((k) => [Math.min(o.zone[0][k], o.zone[1][k]), Math.max(o.zone[0][k], o.zone[1][k])]));
  const outside = (i) => P[i * 3] < -e || P[i * 3] > b.W + e || P[i * 3 + 2] < -e || P[i * 3 + 2] > b.D + e;
  const within = (z, i) => z.every(([lo, hi], k) => P[i * 3 + k] >= lo && P[i * 3 + k] <= hi);
  for (let t = 0; t < I.length; t += 3) {
    const v = [I[t], I[t + 1], I[t + 2]];
    (v.some(outside) || zones.some((z) => v.every((i) => within(z, i))) ? out : ins).push(...v);
  }
  return [...(out.length ? [{ ...prim, indices: new Uint32Array(out) }] : []), ...(ins.length ? [{ ...prim, indices: new Uint32Array(ins), inside: b.id }] : [])];
}
/** The dark behind an outside door, drawn only in views that leave its rooms out (Dave, 22 Dec: "instead just show a shadowed area"). */
export function darkDoorway(op) {
  return { position: new Float32Array(op.back.flat()), normal: new Float32Array(12).fill(0).map((_, i) => (i % 3 === 1 ? 1 : 0)), uv: new Float32Array(8), colour: new Float32Array(16).fill(1),
    indices: new Uint32Array([0, 1, 2, 0, 2, 3]), vertexCount: 4, matrix: identity(), group: op.storey > 0 ? 'upper' : 'scene', part: 'dark', dark: op, noShadow: true, unlit: true,
    materialData: plain({ baseColor: [0.016, 0.013, 0.011, 1], doubleSided: true }), procId: 0 };
}
export function doorMatrix(d) { return multiply(d.M, matYawRad(d.hinge, d.a0 + d.angle)); }

/** Doors: toggle the nearest within reach of a walker; swing them over time. */
export function doorController(doors) {
  return {
    list: doors,
    /** Toggle the door nearest to a walker at pos (feet) facing yaw (or the one looked at); returns it, or null. */
    toggle(pos, yaw, gaze = null) {
      const best = this.nearest(pos, yaw, gaze);
      if (best) best.open = !best.open;
      return best;
    },
    /**
     * The door a walker at pos (feet) facing yaw can reach: within 3 m, roughly ahead. With gaze
     * ({ eye, dir }: the view's eye and direction), the door within reach nearest the line of sight
     * (Dave, 3 Dec: with the cottage's front door and the hall door both open, E had to guess).
     */
    nearest(pos, yaw, gaze = null) {
      if (gaze) {
        let best = null, ba = Infinity;
        for (const d of doors) {
          const dist = Math.hypot(d.world[0] - pos[0], d.world[2] - pos[2]);
          if (Math.abs(d.world[1] - pos[1]) > 1.2 || dist > 3.0) continue;
          const v = [d.world[0] - gaze.eye[0], d.world[1] + 1.1 - gaze.eye[1], d.world[2] - gaze.eye[2]], l = Math.hypot(...v) || 1;
          const a = Math.acos(Math.max(-1, Math.min(1, (v[0] * gaze.dir[0] + v[1] * gaze.dir[1] + v[2] * gaze.dir[2]) / l)));
          if (a > (dist < 0.8 ? 1.4 : 0.8) || a >= ba) continue;
          ba = a; best = d;
        }
        return best;
      }
      let best = null, bd = 3.0;
      const fx = Math.sin(yaw), fz = Math.cos(yaw);
      for (const d of doors) {
        const dx = d.world[0] - pos[0], dz = d.world[2] - pos[2], dist = Math.hypot(dx, dz);
        if (Math.abs(d.world[1] - pos[1]) > 1.2 || dist > bd) continue;
        const facing = (dx * fx + dz * fz) / (dist || 1);
        if (dist > 0.8 && facing < 0.35) continue;
        bd = dist; best = d;
      }
      return best;
    },
    /** Advance the swings; returns [{ id, matrix }] for doors that moved. */
    update(dt) {
      const out = [];
      for (const d of doors) {
        const target = d.open ? d.tOpen : 0;
        if (Math.abs(d.angle - target) < 1e-4) continue;
        const step = 2.6 * dt;
        d.angle += Math.max(-step, Math.min(step, target - d.angle));
        out.push({ id: d.id, matrix: doorMatrix(d) });
      }
      return out;
    }
  };
}

// ---------------------------------------------------------------- sun
export function sunDirection(sun = {}) {
  const az = (sun.azimuth ?? 180) * DEG, el = (sun.elevation ?? 45) * DEG;
  // compass azimuth from north (−z) clockwise (east = +x); returns the direction toward the sun
  return [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)];
}

// ---------------------------------------------------------------- build
export async function buildSite(site, opts = {}) {
  if (site.format !== 'scenery-site/1') throw new Error(`site format ${site.format}`);
  // buildings: their footprints, with gravel surrounds, join the regions before rasterising
  const buildingSpecs = (site.objects || []).filter((o) => o.type === 'building');
  const footprints = buildingSpecs.map((o) => ({ id: `${o.id}-plot`, type: 'footprint', polygon: footprint(o), surround: o.surround ?? { surface: 'gravel', width: 2 } }));
  const map = rasterise({ ...site, regions: [...(site.regions || []), ...footprints] });
  const image = await createImageBitmap(map.canvas, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const [mx0, mz0, mw, mh] = map.rect;

  const primitives = [];
  // ground: a 2 km quad; uv not used (the shader maps world xz into the material map). With a backdrop
  // round the scene (opts.groundMargin, metres) it stops that far beyond the bounds, and the
  // panorama's own streets show past its edge
  const G = 1000, gm = opts.groundMargin;
  const [gx0, gz0, gx1, gz1] = gm == null ? [-G, -G, G, G] : [site.bounds[0][0] - gm, site.bounds[0][1] - gm, site.bounds[1][0] + gm, site.bounds[1][1] + gm];
  primitives.push({
    position: new Float32Array([gx0, 0, gz0, gx0, 0, gz1, gx1, 0, gz1, gx1, 0, gz0]), normal: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
    uv: null, colour: null, indices: new Uint32Array([0, 1, 2, 0, 2, 3]), vertexCount: 4, matrix: identity(),
    materialData: plain({ image, linear: true, sampler: { wrapS: 'clamp-to-edge', wrapT: 'clamp-to-edge' } }),
    procId: 1, params: [mx0, mz0, 1 / mw, 1 / mh], noShadow: true
  });
  if (gm != null) {
    // round the park, street out to the horizon (asphalt grey, 12 cm down: the park's edge a kerb)
    const y = -0.12;
    primitives.push({
      position: new Float32Array([-G, y, -G, -G, y, G, G, y, G, G, y, -G]), normal: new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]),
      uv: null, colour: null, indices: new Uint32Array([0, 1, 2, 0, 2, 3]), vertexCount: 4, matrix: identity(),
      materialData: plain({ baseColor: [0.16, 0.16, 0.17, 1] }), procId: 8, part: 'street', noShadow: true
    });
  }

  const hedges = new Mesh();
  (site.hedges || []).forEach((hg, i) => buildHedge(hedges, hg, 17 * (i + 1)));
  if (hedges.i.length) primitives.push(hedges.primitive({ materialData: plain(), procId: 2 }));

  const furniture = new Mesh(), seats = [], dropped = [], trees = [], danceFloors = [];
  for (const o of site.objects || []) {
    const yaw = o.faceToward ? yawToward(o.at, o.faceToward) : (o.yaw ?? 0);
    if (o.type === 'bench') {
      const m = matYaw(o.at[0], o.at[1], yaw);
      for (const s of buildBench(furniture, m)) {
        // a bench's seat frame: its own position along the bench, facing as the bench faces
        const sm = multiply(m, composeTRS([s.back[0], 0, 0], [0, 0, 0, 1], [1, 1, 1]));
        seats.push({ name: `${o.id}/${s.offset < 0 ? 'left' : 'right'}`, group: o.id, label: `park: ${o.id}`, matrix: sm, back: [0, s.back[1], s.back[2]], knee: [0, s.knee[1], s.knee[2]], foot: [0, 0, s.foot[2]], angle: s.angle, solid: s.solid });
      }
    } else if (o.type === 'dancefloor') {
      buildDanceFloor(furniture, o);
      danceFloors.push({ id: o.id, label: o.label || o.id, at: [o.at[0], 0, o.at[1]], radius: o.radius, gaps: o.gaps || [] });
    } else if (o.type === 'tree') {
      const [r, g, b] = map.sample(o.at[0], o.at[1]);
      if (g > 0.5 || b > 0.5) { dropped.push(`${o.id} (trunk on a path or gravel)`); continue; }
      trees.push(o);
    }
  }
  if (furniture.i.length) primitives.push(furniture.primitive({ materialData: plain() }));

  // flower beds: crossed plant cards from one atlas, one primitive for all beds
  const flowers = new Merged();
  let plants = 0;
  for (const r of site.regions || []) {
    if (r.type !== 'bed' || !r.flowers?.length) continue;
    plants += plantBed(outline(r), r.flowers[0], r.seed ?? 1, map.sample, flowers);
  }
  if (flowers.i.length) {
    const image = await createImageBitmap(flowerAtlas(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    primitives.push(flowers.primitive({
      materialData: plain({ image, alphaCutoff: 0.5, doubleSided: true, sampler: { wrapS: 'clamp-to-edge', wrapT: 'clamp-to-edge' } }),
      procId: 3, part: 'flowers', group: 'scene'
    }));
  }

  // trees: one bark and one foliage primitive per species, in world coordinates
  const bySpecies = {};
  let cards = 0;
  for (const o of trees) {
    if (!SPECIES[o.species]) { dropped.push(`${o.id} (unknown species ${o.species})`); continue; }
    const t = buildTree(o.species, o.height ?? 10, o.seed ?? 1);
    cards += t.cards;
    const m = matYaw(o.at[0], o.at[1], rng((o.seed ?? 1) + 99)() * 360);
    const g = bySpecies[o.species] ||= { bark: new Merged(), leaves: new Merged() };
    g.bark.add(t.bark, m); g.leaves.add(t.leaves, m);
  }
  for (const [sp, g] of Object.entries(bySpecies)) {
    primitives.push(g.bark.primitive({ materialData: plain(), procId: 4, group: 'scene' }));
    const image = await createImageBitmap(leafTexture(sp), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    primitives.push(g.leaves.primitive({
      materialData: plain({ image, alphaCutoff: 0.5, doubleSided: true, sampler: { wrapS: 'clamp-to-edge', wrapT: 'clamp-to-edge' } }),
      procId: 3, group: 'scene'
    }));
  }

  // buildings
  const nav = new Nav(), doors = [], roomLights = [], places = [], builtList = [], mirrors = [], openings = [], screens = [];
  const lightRanges = [];   // per building: { zone, ranges: { scene: [first, count], upper: [...] } }
  for (const o of buildingSpecs) {
    const b = buildBuilding(o);
    // its lamps, ground storey first, then the upper ones; each group of primitives tests only its own
    const ranges = {};
    for (const grp of ['scene', 'upper']) {
      const first = roomLights.length;
      for (const l of b.lamps) {
        if (!l.box || (grp === 'scene') !== (l.storey === 0)) continue;
        roomLights.push({ pos: xf(b.M, l.pos), range: l.range ?? 6, colour: l.colour || [1.0, 0.84, 0.62], intensity: l.intensity,
          box: l.box, frame: [b.M[12], b.M[14], Math.cos(b.yaw), Math.sin(b.yaw)] });
      }
      ranges[grp] = [first, roomLights.length - first];
    }
    ranges.roof = ranges.upper;
    lightRanges.push({ at: [b.M[12], b.M[14]], c: Math.cos(b.yaw), s: Math.sin(b.yaw), W: b.W, D: b.D, ranges });
    // mirrors (Dave, 2 Dec: the one over the café's basin showed nothing): a quad just in front of the
    // chrome, drawn from a reflection view (scene-player.html updateMirror; mesh-gpu.js procId 9)
    for (const m of b.mirrors) {
      const c = xf(b.M, m.c), n = norm3(xfDir(b.M, m.n)), u = norm3(xfDir(b.M, m.u)), v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
      const [hu, hv] = m.half, id = `${b.id}/mirror${mirrors.length}`;
      const P = (a, bb) => [c[0] + u[0] * a + v[0] * bb, c[1] + u[1] * a + v[1] * bb, c[2] + u[2] * a + v[2] * bb];
      const q = [P(-hu, -hv), P(hu, -hv), P(hu, hv), P(-hu, hv)];
      // wound to face n
      const e1 = q[1].map((x, k) => x - q[0][k]), e2 = q[2].map((x, k) => x - q[0][k]), fn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const idx = fn[0] * n[0] + fn[1] * n[1] + fn[2] * n[2] > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
      primitives.push({ id, position: new Float32Array(q.flat()), normal: new Float32Array([...n, ...n, ...n, ...n]), uv: new Float32Array([0, 1, 1, 1, 1, 0, 0, 0]),
        colour: null, indices: new Uint32Array(idx), vertexCount: 4, matrix: identity(), materialData: plain(), procId: 9, part: 'mirror', noShadow: true,
        group: m.storey > 0 ? 'upper' : 'scene' });
      mirrors.push({ id, c, n, u, v, half: m.half, building: b.id, storey: m.storey, floor: xf(b.M, [0, m.floor, 0])[1] });
    }
    // wall displays people can share their screens on (js/wall-screen.js, py/screens.py): the glass, as js/buildings.js makes it
    (buildingSpecs.find((q) => q.id === b.id)?.storeys || []).forEach((st, s) => (st.furniture || []).forEach((f) => {
      const r = f.type === 'screen' && f.share === true && b.rooms.find((q) => q.storey === s && f.at[0] >= q.rect[0] && f.at[0] <= q.rect[2] && f.at[1] >= q.rect[1] && f.at[1] <= q.rect[3]); if (!r) return;
      const w = f.w ?? 1.8, a = (f.yaw ?? 0) * Math.PI / 180, D = (d) => norm3(xfDir(b.M, d)), n = D([Math.sin(a), 0, Math.cos(a)]);
      screens.push({ id: `${b.id}/${s}/screen`, c: xf(b.M, [f.at[0], r.y + 1 + w * 0.28125, f.at[1]]), n, u: D([Math.cos(a), 0, -Math.sin(a)]), v: [0, 1, 0], half: [w / 2 - 0.03, w * 0.28125 - 0.03], room: roomName(r.id), building: b.label, storey: s });
    }));
    for (const g of b.builder.groups.values()) {
      if (!g.i.length) continue;
      const m = MATERIALS[g.mat] || MATERIALS.furniture;
      const prim = {
        position: new Float32Array(g.p), normal: new Float32Array(g.n), uv: new Float32Array(g.uv), colour: new Float32Array(g.c),
        indices: new Uint32Array(g.i), vertexCount: g.p.length / 3, matrix: b.M, group: g.group
      };
      if (m.glass) Object.assign(prim, { materialData: plain({ baseColor: [0.6, 0.7, 0.75, 0.25], doubleSided: true, alphaCutoff: 0.001 }), procId: 6, noShadow: true });
      else Object.assign(prim, { materialData: plain({ doubleSided: TWO_SIDED.has(g.mat), emissive: m.emissive || [0, 0, 0] }), procId: 5, params: [m.pattern, m.indoor ? 0.45 : 0, ...(g.mat === 'ceiling' ? ranges.scene : ranges[g.group])] });
      primitives.push(...(prim.params?.[1] > 0 ? splitInside(prim, b) : [prim]));
    }
    for (const d of b.doors) {
      const g = d.leaf.groups.values().next().value;
      d.M = b.M; d.world = xf(b.M, d.centre);
      primitives.push({
        id: d.id, position: new Float32Array(g.p), normal: new Float32Array(g.n), uv: new Float32Array(g.uv), colour: new Float32Array(g.c),
        indices: new Uint32Array(g.i), vertexCount: g.p.length / 3, matrix: doorMatrix(d), group: d.group,
        materialData: plain(), procId: 5, params: [0, 0.45, ...ranges[d.group]]
      });
      doors.push(d);
    }
    for (const st of b.seats) {
      const m = multiply(b.M, matYawRad(st.frame.o, st.frame.yaw));
      const seat = { name: st.name, group: st.group, label: st.label, matrix: m, back: st.back, knee: st.knee, foot: st.foot, angle: Math.PI / 2, table: st.table, solid: st.solid };
      if (st.chair) {
        // the chair as its own draw, moved along the seat's back-front line (js/seating.js)
        const g = st.chair.groups.values().next().value;
        seat.chair = { id: `${st.name}/chair`, offset: 0 };
        primitives.push({
          id: seat.chair.id, position: new Float32Array(g.p), normal: new Float32Array(g.n), uv: new Float32Array(g.uv), colour: new Float32Array(g.c),
          indices: new Uint32Array(g.i), vertexCount: g.p.length / 3, matrix: m, group: st.chairGroup,
          materialData: plain(), procId: 5, params: [0, 0.45, ...ranges[st.chairGroup]]
        });
      }
      seats.push(seat);
    }
    builtList.push(b);
    // its windows and outside doors in the world (whether the outside shows from within)
    for (const o of b.openings) {
      const pts = o.pts.map((q) => xf(b.M, q));
      const op = { building: b.id, back: o.back?.map((q) => xf(b.M, q)), storey: o.storey, door: o.door, pts, c: [0, 1, 2].map((k) => (pts[0][k] + pts[2][k]) / 2) };
      openings.push(op); if (o.door) primitives.push(darkDoorway(op));
    }
    const bdoors = b.doors;
    nav.addZone({ at: [b.M[12], b.M[14]], yaw: b.yaw, size: [b.W, b.D], blockers: b.nav.blockers, surfaces: b.nav.surfaces, yTop: b.yTop,
      dynamic: () => bdoors.filter((d) => Math.abs(d.angle) < 0.5).map((d) => d.closedBox) });
  }

  // outdoor obstacles and paths for the walker (Dave: follow the paths; stop at benches, beds,
  // hedges, trees and buildings)
  for (const o of trees) {
    const sp = SPECIES[o.species]; if (!sp) continue;
    nav.circles.push({ x: o.at[0], z: o.at[1], r: sp.radius * (o.height ?? 10) * 1.3 + 0.05 });
  }
  for (const hg of site.hedges || []) {
    const line = (hg.style || 'clipped') === 'clipped' ? hg.line : smooth(hg.line, 6);
    for (let i = 0; i < line.length - 1; i++) nav.capsules.push({ a: line[i], b: line[i + 1], r: (hg.width ?? 1) / 2 });
  }
  for (const o of site.objects || []) {
    if (o.type === 'dancefloor') for (const p of danceBollards(o)) nav.capsules.push({ a: p, b: p, r: 0.12 });
    if (o.type !== 'bench') continue;
    const yaw = o.faceToward ? yawToward(o.at, o.faceToward) : (o.yaw ?? 0), m = matYaw(o.at[0], o.at[1], yaw);
    const a = xf(m, [-0.8, 0, -0.03]), b = xf(m, [0.8, 0, -0.03]);
    nav.capsules.push({ a: [a[0], a[2]], b: [b[0], b[2]], r: 0.3 });
  }
  for (const r of site.regions || []) {
    if (r.type === 'bed') {
      const pts = outline(r);
      nav.polys.push({ pts, bbox: [Math.min(...pts.map((p) => p[0])), Math.min(...pts.map((p) => p[1])), Math.max(...pts.map((p) => p[0])), Math.max(...pts.map((p) => p[1]))] });
    }
    if (r.type === 'path') {
      const pts = r.circle ? Array.from({ length: 97 }, (_, i) => { const a = (2 * Math.PI * i) / 96; return [r.circle[0] + r.circle[2] * Math.cos(a), r.circle[1] + r.circle[2] * Math.sin(a)]; }) : smooth(r.line, 10);
      nav.paths.push({ id: r.id, pts, width: r.width ?? 2 });
    }
  }

  // places to go to (Dave: switch easily between the park, the café, the meeting room…): every room,
  // standing at a free spot near its middle, facing the middle
  for (const b of builtList) {
    const c = Math.cos(b.yaw), sn = Math.sin(b.yaw), toW = (lx, lz) => [b.M[12] + c * lx + sn * lz, b.M[14] - sn * lx + c * lz];
    for (const r of b.rooms) {
      const [x0, z0, x1, z1] = r.rect, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
      let best = null;
      for (let lx = x0 + 0.6; lx <= x1 - 0.6; lx += 0.3) {
        for (let lz = z0 + 0.6; lz <= z1 - 0.6; lz += 0.3) {
          const [wx, wz] = toW(lx, lz), d = Math.hypot(lx - cx, lz - cz);
          if (best && d >= best.d) continue;
          if (nav.isFree(wx, r.y, wz, 0.45)) best = { d, lx, lz, wx, wz };
        }
      }
      if (!best) continue;
      const [mx, mz] = toW(cx, cz);
      const yaw = best.d > 0.3 ? Math.atan2(mx - best.wx, mz - best.wz) : Math.atan2(c * 0 + sn * 1, c * 1);
      const nice = roomName(r.id);
      places.push({ group: b.label, label: `${nice}${b.storeys > 1 ? (r.storey ? ' (upstairs)' : ' (downstairs)') : ''}`, pos: [best.wx, r.y, best.wz], yaw, storey: r.storey, building: b.id });
    }
  }

  const spawns = (site.spawns || []).map((s) => ({ name: s.id, title: s.id, matrix: matYaw(s.at[0], s.at[1], s.yaw ?? 0) }));
  let triangles = 0;
  for (const p of primitives) triangles += p.indices.length / 3;
  return {
    primitives, materials: [], spawns, seats, danceFloors, triangles, trees, dropped, leafCards: cards, plants,
    nav, doors: doorController(doors), buildings: buildingSpecs.length, roomLights, places, mirrors, openings, screens,
    /** The building a world point is inside (its footprint, between the ground and the top of its walls), as { id, storey }, or null. */
    buildingAt(p) {
      for (const b of builtList) {
        const c = Math.cos(b.yaw), sn = Math.sin(b.yaw), dx = p[0] - b.M[12], dz = p[2] - b.M[14];
        const lx = c * dx - sn * dz, lz = sn * dx + c * dz;
        if (lx < 0 || lz < 0 || lx > b.W || lz > b.D || p[1] < 0 || p[1] > b.yTop) continue;
        const ys = b.rooms.map((r) => r.y).filter((y) => y <= p[1] + 0.05);
        return { id: b.id, storey: ys.length ? b.rooms.find((r) => r.y === Math.max(...ys)).storey : 0 };
      }
      return null;
    },
    /** The room at a world position (feet): { name, building, storey }, or null outside (Dave: show room names). */
    roomAt(p) {
      for (const b of builtList) {
        const c = Math.cos(b.yaw), sn = Math.sin(b.yaw), dx = p[0] - b.M[12], dz = p[2] - b.M[14];
        const lx = c * dx - sn * dz, lz = sn * dx + c * dz;
        if (lx < 0 || lz < 0 || lx > b.W || lz > b.D) continue;
        for (const r of b.rooms) {
          if (Math.abs(p[1] - r.y) > 1.2) continue;
          const [x0, z0, x1, z1] = r.rect;
          if (lx >= x0 && lx <= x1 && lz >= z0 && lz <= z1) return { name: roomName(r.id), building: b.label, storey: r.storey };
        }
      }
      return null;
    },
    /** Indoors at a world position (feet): { indoor: ambient factor, lights: [first, count] }, or null outdoors. */
    lightsAt(p) {
      for (const L of lightRanges) {
        const dx = p[0] - L.at[0], dz = p[2] - L.at[1], lx = L.c * dx - L.s * dz, lz = L.s * dx + L.c * dz;
        if (lx < 0 || lz < 0 || lx > L.W || lz > L.D || p[1] < 0.05) continue;
        return { indoor: 0.45, lights: p[1] > 2.0 ? L.ranges.upper : L.ranges.scene };
      }
      return null;
    },
    materialMap: { rect: map.rect, width: map.canvas.width, height: map.canvas.height },
    sunDirection: sunDirection(site.sun), sky: site.sky || {},
    bounds: [[site.bounds[0][0], 0, site.bounds[0][1]], [site.bounds[1][0], 30, site.bounds[1][1]]]
  };
}
