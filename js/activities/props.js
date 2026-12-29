// Props for activities (notes/castle-activities.md): small meshes an activity draws and moves by id, made the way
// js/buildings.js makes furniture (boxes, prisms, crossed flame quads), shaded as the buildings' furniture is
// (js/mesh-gpu.js procId 5: a pattern, the indoor ambient, and the room's lights).

import { composeTRS, multiply, identity } from '../mat4.js';

const srgb = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
/** '#rrggbb' → linear [r, g, b]. */
export const hex = (h) => [1, 3, 5].map((i) => srgb(parseInt(h.slice(i, i + 2), 16) / 255));

/** Shading patterns of js/mesh-gpu.js (as js/buildings.js MATERIALS). */
export const PATTERN = { plain: 0, wood: 3, stone: 5, fabric: 6, fire: 9, embers: 10 };

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };

/** A mesh being made, in its own frame (y up). */
export class Mesh {
  constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; this.i = []; }
  quad(a, b, c, d, col, uv = [[0, 0], [1, 0], [1, 1], [0, 1]]) {
    const n = norm(cross(sub(b, a), sub(d, a))), base = this.p.length / 3;
    [a, b, c, d].forEach((p, k) => { this.p.push(...p); this.n.push(...n); this.uv.push(...uv[k]); this.c.push(col[0], col[1], col[2], 1); });
    this.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
    return this;
  }
  tri(a, b, c, col) {
    const n = norm(cross(sub(b, a), sub(c, a))), base = this.p.length / 3;
    [a, b, c].forEach((p) => { this.p.push(...p); this.n.push(...n); this.uv.push(0, 0); this.c.push(col[0], col[1], col[2], 1); });
    this.i.push(base, base + 1, base + 2);
    return this;
  }
  /** A box lo..hi (uv in metres). */
  box(lo, hi, col) {
    const [x0, y0, z0] = lo, [x1, y1, z1] = hi;
    const F = [
      [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]],
      [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]],
      [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]
    ];
    for (const f of F) this.quad(...f, col, f.map((p, k) => [[0, 0], [1, 0], [1, 1], [0, 1]][k].map((u, j) => u * Math.max(0.05, j ? Math.abs(y1 - y0) : Math.max(Math.abs(x1 - x0), Math.abs(z1 - z0))))));
    return this;
  }
  /** An upright prism (cylinder) of radius r round (cx, cz), y0..y1, with a top. */
  cyl(cx, cz, r, y0, y1, col, sides = 10) {
    for (let k = 0; k < sides; k++) {
      const a0 = (2 * Math.PI * k) / sides, a1 = (2 * Math.PI * (k + 1)) / sides;
      const p0 = [cx + r * Math.cos(a0), cz + r * Math.sin(a0)], p1 = [cx + r * Math.cos(a1), cz + r * Math.sin(a1)];
      this.quad([p1[0], y0, p1[1]], [p0[0], y0, p0[1]], [p0[0], y1, p0[1]], [p1[0], y1, p1[1]], col);
      this.tri([cx, y1, cz], [p1[0], y1, p1[1]], [p0[0], y1, p0[1]], col);
    }
    return this;
  }
  /** The uv of every vertex so far from its x and z (a picture lying flat, tile metres across). */
  flatUV(tile = 1) { for (let v = 0; v < this.p.length / 3; v++) { this.uv[v * 2] = this.p[v * 3] / tile; this.uv[v * 2 + 1] = this.p[v * 3 + 2] / tile; } return this; }
  /** A flame: two crossed upright quads (uv 0..1, x across, y up), half width hw, height h, its foot at (x, y, z). */
  flame(x, y, z, hw, h) {
    for (const [dx, dz] of [[1, 0], [0, 1]]) this.quad([x - dx * hw, y, z - dz * hw], [x + dx * hw, y, z + dz * hw], [x + dx * hw, y + h, z + dz * hw], [x - dx * hw, y + h, z - dz * hw], [1, 1, 1]);
    return this;
  }
}

/**
 * A primitive for renderer.setScene's extra list. id: 'act:<activity>:<name>' (moved by renderer.setDrawMatrix);
 * pattern: PATTERN's; lights: [first, count] of the room's lights (model.lightsAt(pos).lights), or null outdoors.
 */
export function primitive(id, mesh, { matrix = identity(), pattern = 0, lights = null, twoSided = false, image = null } = {}) {
  return {
    id, position: new Float32Array(mesh.p), normal: new Float32Array(mesh.n), uv: new Float32Array(mesh.uv), colour: new Float32Array(mesh.c),
    indices: new Uint32Array(mesh.i), vertexCount: mesh.p.length / 3, matrix, group: 'scene', part: 'activity',
    materialData: { baseColor: [1, 1, 1, 1], image, sampler: { wrapS: 'repeat', wrapT: 'repeat' }, emissive: [0, 0, 0], alphaCutoff: 0, doubleSided: twoSided },
    procId: 5, params: [pattern, lights ? 0.45 : 0, ...(lights || [0, 0])], noShadow: pattern === PATTERN.fire
  };
}

/** A placement: at (world), turned yaw (radians) about y, scaled s ([x, y, z] or a number). */
export const place = (at, yaw = 0, s = 1) => composeTRS(at, [0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)], Array.isArray(s) ? s : [s, s, s]);
/** A placement from a frame: origin o, axes x, y, z (unit, at right angles: the mesh's own x, y, z go there). */
export const frame = (o, x, y, z) => new Float32Array([...x, 0, ...y, 0, ...z, 0, ...o, 1]);
/**
 * A prop held in a hand (ctx.hand(): { pos, yaw }), upright but for a tilt (radians) forward, its own y up: the
 * mesh's point at y = grip in the hand. Its frame: { m (the matrix), at (a point along it, by its own y) }.
 */
export function held(H, tilt = 0, grip = 0) {
  const f = [Math.sin(H.yaw), 0, Math.cos(H.yaw)], x = [Math.cos(H.yaw), 0, -Math.sin(H.yaw)];
  const y = [f[0] * Math.sin(tilt), Math.cos(tilt), f[2] * Math.sin(tilt)];
  const z = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  const o = H.pos.map((v, k) => v - y[k] * grip);
  return { m: frame(o, x, y, z), at: (h) => o.map((v, k) => v + y[k] * h), x, y, z, f };
}
/** A prop held in a fist as the hand turns it (ctx.hand(): { pos, axis, fwd }): its own y along the fist's line; as held(). */
export function inFist(H, grip = 0) {
  const y = H.axis, d = H.fwd[0] * y[0] + H.fwd[1] * y[1] + H.fwd[2] * y[2], f = H.fwd.map((v, k) => v - d * y[k]), l = Math.hypot(...f) || 1, x = f.map((v) => v / l);
  const z = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]], o = H.pos.map((v, k) => v - y[k] * grip);
  return { m: frame(o, x, y, z), at: (h) => o.map((v, k) => v + y[k] * h), x, y, z };
}
/**
 * A prop held in a fist as the pose tool holds one whose axis is its z (THINGS in pose-tool.html, hold 'fist', axis 'z'): its z along
 * the fist's line, its y along the hand turned `roll` degrees about that line, its x across. H: ctx.hand() ({ pos, axis, along }).
 */
export function inHold(H, roll = 0) {
  const y = H.axis, a = H.along || H.fwd, c = Math.cos((roll * Math.PI) / 180), s = Math.sin((roll * Math.PI) / 180);
  const cr = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], d = y[0] * a[0] + y[1] * a[1] + y[2] * a[2];
  const ya = cr(y, a), X = a.map((v, k) => v * c + ya[k] * s + y[k] * d * (1 - c)), Z = cr(X, y);
  return { m: frame(H.pos, Z, X, y), at: (p) => H.pos.map((v, k) => v + Z[k] * p[0] + X[k] * p[1] + y[k] * p[2]) };
}
/** Hidden: far below the world (renderer.setDrawMatrix has no visibility of its own). */
export const HIDDEN = composeTRS([0, -1000, 0], [0, 0, 0, 1], [0.001, 0.001, 0.001]);
export { multiply };
