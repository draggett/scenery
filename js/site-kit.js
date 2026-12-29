// Shared helpers for building scenery from a site plan (the runtime's kit, not a package): shapes,
// deterministic noise, mesh builders, materials. Moved out of js/site.js (stage 1 of notes/castle-plan.md)
// so that the generator packages (packages/*/) and the core site builder use the same code.
import { composeTRS, identity, multiply } from './mat4.js';

export const DEG = Math.PI / 180;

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
export function hash3(x, y, z) {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
export function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const f = (t) => t * t * (3 - 2 * t), u = f(x - xi), v = f(y - yi), w = f(z - zi);
  const L = (a, b, t) => a + (b - a) * t;
  const c = (dx, dy, dz) => hash3(xi + dx, yi + dy, zi + dz);
  return L(L(L(c(0, 0, 0), c(1, 0, 0), u), L(c(0, 1, 0), c(1, 1, 0), u), v),
    L(L(c(0, 0, 1), c(1, 0, 1), u), L(c(0, 1, 1), c(1, 1, 1), u), v), w);
}

// ---------------------------------------------------------------- geometry helpers
export class Mesh {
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
export const xf = (m, v) => [0, 1, 2].map((r) => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r]);
export const xfDir = (m, v) => [0, 1, 2].map((r) => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2]);
export const norm3 = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
export const srgb = (h) => [1, 3, 5].map((i) => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
export const matYaw = (x, z, yawDeg, y = 0) => composeTRS([x, y, z], [0, Math.sin(yawDeg * DEG / 2), 0, Math.cos(yawDeg * DEG / 2)], [1, 1, 1]);
export const yawToward = (from, to) => Math.atan2(to[0] - from[0], to[1] - from[1]) / DEG;

export const plain = (extra = {}) => ({ baseColor: [1, 1, 1, 1], image: null, sampler: { wrapS: 'repeat', wrapT: 'repeat' }, emissive: [0, 0, 0], alphaCutoff: 0, doubleSided: false, ...extra });

/** Accumulates tree meshes (js/trees.js Geo) transformed into world space. */
export class Merged {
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

export const matYawRad = (o, yaw) => composeTRS(o, [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)], [1, 1, 1]);
export { multiply, identity, composeTRS };
