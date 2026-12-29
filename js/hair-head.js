// Strand hair on Rocketbox heads (PLAN.md stage H; Dave, 3 Dec: "work on the strand based approach with
// hair physics from the previous demos ... the trade offs used for near, mid, far and low").
//
// ../head's hair (js/strand-hair.js, copied) grooms guides on GNM's head and blends render strands from
// them on the GPU; its physics (js/hair-sim.js) moves the guides with the head. Here a Rocketbox head is
// presented to it as a GNM head:
// - the shape: the head material's vertices (welded across texture seams, js/head-warp.js graphOf), in a
//   GNM-like frame: metres, x across, y up, z forward (face +z), the earlobes at y 0.25 and the head's
//   middle at z 0, as GNM's (the styles' heights and the scalp's lower edge are set in GNM's numbers);
// - vertex groups: skin_exterior (the outer skin), face_region (forward-facing skin below the hairline:
//   yours if measured, else the avatar's own, where its hair cards start), ears;
// - joints neck and head (by each vertex's main bone), and the torso (the upper spine) for the shoulders.
// Each avatar with strand hair has a small host (device, buffers) in place of ../head's head renderer:
// its joints' matrices (bind = the GNM-like frame -> world) are written each frame from the avatar's
// skinning matrices. The renderer (js/mesh-gpu.js) runs the hair's compute and draws it in each view.

import { Hair, STYLES, HAIR_LOD, paintWeights, hairRegion, PART_END_Z } from './strand-hair.js';
import { graphOf } from './head-warp.js';
import { headFrame } from './hair-colour.js';
import { invert, multiply } from './mat4.js';

export { STYLES as HAIR_STYLES, HAIR_LOD };
const HEADISH = /Head|Jaw|Eye|Brow|Lip|Mouth|Cheek|Nose|Blink|Tongue/;

/**
 * The head as ../head's hair expects it. av: the Avatar; anchors: its step A anchors; P: the vertex
 * positions to use (warped, or the rest pose); hairline: yours (brows-to-10 units) or null.
 * -> { head, R, c, o, T, Ti } (T: rest -> bind, Ti: bind -> rest, 4 x 4 column-major).
 */
export function hairHead(av, anchors, P = av.mesh.position, hairline = null, cap = null) {   // cap(p): under a hat there, where no strands grow (js/hats.js)
  const m = av.mesh, g = graphOf(m), F = headFrame(m, anchors, P);
  if (!F) return null;
  // node -> one of its vertices, at positions P
  const vOf = new Int32Array(g.N).fill(-1);
  for (let v = 0; v < m.V; v++) { const n = g.nodeOf[v]; if (n >= 0 && vOf[n] < 0) vOf[n] = v; }
  const pos = (n) => { const v = vOf[n]; return [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]; };
  // axes: up (chin to forehead), forward (out of the face), across = up x forward (right-handed)
  const o = F.brow, unit = (k) => { const e = [0, 0, 0]; e[k] = 1; return [o[0] + e[0], o[1] + e[1], o[2] + e[2]]; };
  const up = F.up, fw = [0, 1, 2].map((k) => F.z(unit(k)) * F.iod);
  const X = [up[1] * fw[2] - up[2] * fw[1], up[2] * fw[0] - up[0] * fw[2], up[0] * fw[1] - up[1] * fw[0]];
  const R = [X, up, fw];
  const rel = (p) => [p[0] - o[0], p[1] - o[1], p[2] - o[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  // the ears (what sticks out furthest sideways at ear height) and the earlobes' height; the head's middle front to back at eye level
  const isEar = (p) => { const x = Math.abs(F.x(p)), u = F.u(p), z = F.z(p); return x > 0.86 && u > -2.4 && u < 0.3 && z < -0.95; };
  let lobe = Infinity, zf = -Infinity, zb = Infinity;
  for (let n = 0; n < g.N; n++) {
    if (g.piece[n] !== g.skin) continue;
    const p = pos(n), d = rel(p);
    if (isEar(p)) lobe = Math.min(lobe, dot(d, up));
    if (Math.abs(dot(d, up)) < 0.02) { zf = Math.max(zf, dot(d, fw)); zb = Math.min(zb, dot(d, fw)); }
  }
  if (!Number.isFinite(lobe)) lobe = -0.06;
  const c = [0, 0.25 - lobe, -(zf + zb) / 2];
  const toBind = (p) => { const d = rel(p); return [dot(d, X) + c[0], dot(d, up) + c[1], dot(d, fw) + c[2]]; };
  // the hairline: yours, else the avatar's own (its hair cards' lowest point near the middle of the front)
  let hl = hairline;
  if (!(hl > 0)) {
    const ci = m.materials.findIndex((mt) => mt.flags & 2);
    if (ci >= 0) { const cm = m.materials[ci]; let lo = Infinity; for (let t = cm.first; t < cm.first + cm.count; t++) { const v = m.index[t], p = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]; if (Math.abs(F.x(p)) < 0.3 && F.z(p) > -1.2 && F.u(p) > 0.5) lo = Math.min(lo, F.u(p)); } hl = Number.isFinite(lo) ? lo : 1.6; }
    else hl = 1.6;
  }
  // the GNM-style head
  const V = g.N, S = new Float32Array(V * 3), groups = new Uint8Array(3 * V), sw = new Float32Array(2 * V);
  const bones = m.skeleton.bones;
  const dom = (v) => { let bw = -1, bb = 0; for (let k = 0; k < 4; k++) { const w = (m.weights[v] >> (8 * k)) & 255; if (w > bw) { bw = w; bb = (m.boneIdx[v] >> (8 * k)) & 255; } } return bb; };
  for (let n = 0; n < V; n++) {
    const p = pos(n), q = toBind(p); S.set(q, 3 * n);
    const skin = g.piece[n] === g.skin && !g.inner[n];
    if (skin) groups[n] = 255;
    if (skin && F.z(p) > -0.75 && F.u(p) < hl) groups[V + n] = 255;   // the face: no hair
    if (isEar(p)) groups[2 * V + n] = 255;
    const headBone = HEADISH.test(bones[dom(vOf[n])].name);
    sw[(headBone ? 1 : 0) * V + n] = 1;
  }
  const tri = [];
  for (const t of g.tris) { const a = g.nodeOf[m.index[t]], b = g.nodeOf[m.index[t + 1]], d = g.nodeOf[m.index[t + 2]]; if (a !== b && b !== d && a !== d && g.piece[a] === g.skin) tri.push(a, b, d); }
  // the hairline's height in the bind frame (the strand hair's box in front of the face reaches up to it)
  const faceTop = hl * F.D + c[1];
  // a finer mesh (Dave, 3 Dec: "far fewer strands" than the full-body demo): the guides' roots are
  // the scalp's vertices, and a Rocketbox scalp has only ~100 (GNM's several thousand), so a style's 256
  // guides came out as ~95 and each moved a wide patch of strands as one. Each triangle split in four
  // (the old vertices first, so their numbers stay) until the scalp has 600 at least
  const scalpN = (sd) => { let k = 0; for (let n = 0; n < sd.V; n++) if (sd.groups[n] > 127 && sd.groups[sd.V + n] <= 127 && sd.S[3 * n + 1] > 0.245) k++; return k; };
  let sd = { V, S, groups, sw, tri };
  for (let pass = 0; pass < 3 && scalpN(sd) < 600; pass++) sd = subdivide(sd);
  // the face on the finer mesh by each vertex's own place (below the hairline, forward of the temples),
  // not carried down from the coarse corners: on a head with a few large triangles over the forehead
  // (man: tweed jacket) the hairline came out jagged, a tongue of hair down the forehead; Dave, 4 Dec
  const zFace = c[2] - 0.75 * F.iod;
  for (let n = 0; n < sd.V; n++) if (sd.groups[n] > 127) sd.groups[sd.V + n] = sd.S[3 * n + 1] < faceTop && sd.S[3 * n + 2] > zFace ? 255 : 0;
  if (cap) for (let n = 0; n < sd.V; n++) { const q = [0, 1, 2].map((k) => sd.S[3 * n + k] - c[k]); if (cap([0, 1, 2].map((k) => o[k] + R[0][k] * q[0] + R[1][k] * q[1] + R[2][k] * q[2]))) sd.groups[sd.V + n] = 255; }
  const head = {
    S: sd.S, faceTop, zFace, male: /(^|_)male_/.test(av.headFrom ?? (av.body || '')), mids: sd.mids || [],
    meta: { numVertices: sd.V, vertexGroupNames: ['skin_exterior', 'face_region', 'ears'], jointNames: ['neck', 'head'] },
    sec: { triangles: { data: Uint32Array.from(sd.tri) }, vertex_groups: { data: sd.groups }, skinning_weights: { data: sd.sw }, template: { data: sd.S } },
  };
  // T: rest -> bind (x' = R (x - o) + c), Ti: bind -> rest
  const T = new Float32Array(16), Ti = new Float32Array(16);
  for (let r = 0; r < 3; r++) for (let k = 0; k < 3; k++) { T[k * 4 + r] = R[r][k]; Ti[r * 4 + k] = R[r][k]; }
  for (let r = 0; r < 3; r++) T[12 + r] = c[r] - dot(R[r], o);
  for (let k = 0; k < 3; k++) Ti[12 + k] = o[k] - (R[0][k] * c[0] + R[1][k] * c[1] + R[2][k] * c[2]);
  T[15] = Ti[15] = 1;
  head.bodyCollider = bodyCollider(av, P, T);
  return { head, T, Ti, hairline: hl };
}

/**
 * The avatar's shoulders, upper back and chest, clothes and all, as a collider for the hair (as ../head's body demo; Dave, 3 Dec: long hair
 * should drape over the shoulders, not go into the neck or body): a signed distance grid that moves with the upper spine (frame 'torso'), in the
 * hair's frame (T: rest -> bind), from 40 cm below the earlobes up. Cached on the avatar per positions.
 * A solid, not a surface (Dave, 26 Dec: "the strands for long hair often fall into the avatar's clothes rather than along the surface of the
 * clothes"): of the nearest triangle alone, a strand between a coat and the skin under it was outside the skin and so left there, and one more
 * than 1 cm in was let be. Solid is what a ball of 1 cm rolled in from the sides cannot reach, so layers, linings and the gap at a neckline are
 * one. And as the figure stands, not as it was made, its arms out: the shoulders come down some 2 cm with the arms.
 */
function bodyCollider(av, P, T, step = 0.006) {
  const key = `${P === av.mesh.position ? 'rest' : 'own'}:${P.length}:${Array.from(T.slice(12, 15), (x) => x.toFixed(4)).join(',')}`;
  if (av._hairBody?.key === key) return av._hairBody.c;
  const m = av.mesh, bones = m.skeleton.bones, ti = bones.findIndex((b) => / Spine2$/.test(b.name)), hi = bones.findIndex((b) => / Head$/.test(b.name));
  // each bone's matrix, rest -> the hair's frame carried by the upper spine
  const own = av.clip && ti >= 0, back = own ? multiply(T, invert(av.skin.subarray(16 * ti, 16 * ti + 16))) : T, B = bones.map((_, b) => (own ? multiply(back, av.skin.subarray(16 * b, 16 * b + 16)) : T));
  const Q = new Float32Array(3 * m.V), head = new Uint8Array(m.V), LOW = 0.25 - 0.4, TOP = 0.23, cell = 0.006, pad = 4, R = 0.01;
  for (let v = 0; v < m.V; v++) {
    const x = P[3 * v], y = P[3 * v + 1], z = P[3 * v + 2]; let hw = 0;
    for (let k = 0; k < 4; k++) { const w = ((m.weights[v] >>> (8 * k)) & 255) / 255, b = (m.boneIdx[v] >>> (8 * k)) & 255; if (!w) continue; const M = B[b]; for (let r = 0; r < 3; r++) Q[3 * v + r] += w * (M[r] * x + M[4 + r] * y + M[8 + r] * z + M[12 + r]); if (b === hi) hw += w; }
    head[v] = hw > 0.5 ? 1 : 0;
  }
  // points on the triangles between those heights, every 6 mm
  const pts = [], ofHead = []; let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const mt of m.materials) {
    if (mt.flags & 2) continue;   // hair cards and lashes
    for (let k = mt.first; k < mt.first + mt.count; k += 3) {
      const a = m.index[k], b = m.index[k + 1], c = m.index[k + 2], ya = Q[3 * a + 1], yb = Q[3 * b + 1], yc = Q[3 * c + 1];
      if (a === b || b === c || Math.max(ya, yb, yc) < LOW || Math.min(ya, yb, yc) > TOP) continue;
      const d = (u, v) => Math.hypot(Q[3 * u] - Q[3 * v], Q[3 * u + 1] - Q[3 * v + 1], Q[3 * u + 2] - Q[3 * v + 2]), S = Math.max(1, Math.ceil(Math.max(d(a, b), d(b, c), d(a, c)) / step)), h = head[a] + head[b] + head[c] > 1 ? 1 : 0;
      for (let i = 0; i <= S; i++) for (let j = 0; i + j <= S; j++) {
        const u = i / S, v = j / S, w = 1 - u - v, y = u * ya + v * yb + w * yc; if (y < LOW || y > TOP) continue;
        const x = u * Q[3 * a] + v * Q[3 * b] + w * Q[3 * c], z = u * Q[3 * a + 2] + v * Q[3 * b + 2] + w * Q[3 * c + 2];
        if (Math.abs(x) > 0.34 || Math.abs(z) > 0.3) continue;   // (no hair reaches there: a hand on a hip, a sleeve's hanging end)
        pts.push(x, y, z); ofHead.push(h); if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z;
      }
    }
  }
  const N = ofHead.length; if (!N) { av._hairBody = { key, c: null }; return null; }
  const origin = [x0 - pad * cell, LOW, z0 - pad * cell], nx = Math.ceil((x1 - x0) / cell) + 2 * pad + 1, ny = Math.ceil((TOP - LOW) / cell) + 1, nz = Math.ceil((z1 - z0) / cell) + 2 * pad + 1, n = nx * ny * nz;
  // how far each cell near the surface is from it (to 2.5 cells), and whether that surface is the head's
  const far = 2.5 * cell, dist = new Float32Array(n).fill(far), isHead = new Uint8Array(n), RR = 2;
  for (let p = 0; p < N; p++) {
    const X = (pts[3 * p] - origin[0]) / cell, Y = (pts[3 * p + 1] - origin[1]) / cell, Z = (pts[3 * p + 2] - origin[2]) / cell, i0 = Math.round(X), j0 = Math.round(Y), k0 = Math.round(Z);
    for (let k = Math.max(0, k0 - RR); k <= Math.min(nz - 1, k0 + RR); k++) for (let j = Math.max(0, j0 - RR); j <= Math.min(ny - 1, j0 + RR); j++) for (let i = Math.max(0, i0 - RR); i <= Math.min(nx - 1, i0 + RR); i++) {
      const o = i + nx * (j + ny * k), d = cell * Math.sqrt((i - X) ** 2 + (j - Y) ** 2 + (k - Z) ** 2); if (d < dist[o]) { dist[o] = d; isHead[o] = ofHead[p]; }
    }
  }
  // the open air: from the box's sides, wherever the ball fits
  const air = new Uint8Array(n), st = new Int32Array(n); let top = 0;
  const see = (o) => { if (!air[o] && dist[o] > R) { air[o] = 1; st[top++] = o; } };
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) if (!i || !k || i === nx - 1 || k === nz - 1) see(i + nx * (j + ny * k));
  while (top) { const o = st[--top], i = o % nx, j = ((o / nx) | 0) % ny, k = (o / (nx * ny)) | 0; if (i) see(o - 1); if (i < nx - 1) see(o + 1); if (j) see(o - nx); if (j < ny - 1) see(o + nx); if (k) see(o - nx * ny); if (k < nz - 1) see(o + nx * ny); }
  // from each other cell the nearest one of the air (swept to and fro, its place handed on), and with it how deep the cell is under the ball's surface
  const site = new Int32Array(n).fill(-1), px = new Int16Array(n), py = new Int16Array(n), pz = new Int16Array(n);
  for (let k = 0, o = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, o++) { px[o] = i; py[o] = j; pz[o] = k; if (air[o]) site[o] = o; }
  const solid = []; for (let o = 0; o < n; o++) if (!air[o]) solid.push(o);
  const d2 = (o, s) => { const a = px[o] - px[s], b = py[o] - py[s], c = pz[o] - pz[s]; return a * a + b * b + c * c; }, best = new Int32Array(n).fill(1 << 30);
  const ask = (o, q) => { const s = site[q]; if (s >= 0 && s !== site[o]) { const d = d2(o, s); if (d < best[o]) { best[o] = d; site[o] = s; } } };
  for (let pass = 0; pass < 2; pass++) {
    for (let q = 0; q < solid.length; q++) { const o = solid[q]; if (px[o]) ask(o, o - 1); if (py[o]) ask(o, o - nx); if (pz[o]) ask(o, o - nx * ny); if (px[o] < nx - 1) ask(o, o + 1); }
    for (let q = solid.length - 1; q >= 0; q--) { const o = solid[q]; if (px[o] < nx - 1) ask(o, o + 1); if (py[o] < ny - 1) ask(o, o + nx); if (pz[o] < nz - 1) ask(o, o + nx * ny); if (px[o]) ask(o, o - 1); }
  }
  const sd = new Float32Array(n);
  for (let k = 0, o = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, o++) { if (air[o]) sd[o] = dist[o]; else if (site[o] >= 0) { sd[o] = Math.min(dist[site[o]], R + cell) - cell * Math.sqrt(d2(o, site[o])); if (isHead[site[o]] || (dist[o] < far && isHead[o])) isHead[o] = 1; } else sd[o] = 1; }
  // evened a little, and its slope the way out; none at the box's ends and by the head, which turns by itself and has its own grid
  const data = new Float32Array(4 * n), at = (i, j, k) => sd[Math.max(0, Math.min(nx - 1, i)) + nx * (Math.max(0, Math.min(ny - 1, j)) + ny * Math.max(0, Math.min(nz - 1, k)))];
  for (let k = 0, o = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++, o++) {
    const c = sd[o]; if (c > 0.9) { data[4 * o + 3] = 1; continue; }
    const xa = at(i - 1, j, k), xb = at(i + 1, j, k), ya = at(i, j - 1, k), yb = at(i, j + 1, k), za = at(i, j, k - 1), zb = at(i, j, k + 1);
    data[4 * o + 3] = 0.4 * c + 0.1 * (xa + xb + ya + yb + za + zb);
    const gx = xb - xa, gy = yb - ya, gz = zb - za, l = Math.hypot(gx, gy, gz); if (l < 1e-6 || j < 2 || j > ny - 3 || isHead[o]) continue;
    data[4 * o] = gx / l; data[4 * o + 1] = gy / l; data[4 * o + 2] = gz / l;
  }
  const c = { shape: 'sdf', frame: 'torso', origin, cell, dims: [nx, ny, nz], data, margin: 0.004 };
  av._hairBody = { key, c };
  return c;
}

/**
 * One step of midpoint subdivision: each triangle into four; a new vertex at each edge's middle, its
 * groups set where both ends are in them (any end for the face, so the hairline does not creep down)
 * and its skinning weights the ends' mean. The old vertices keep their numbers.
 */
function subdivide({ V, S, groups, sw, tri }) {
  const mid = new Map(), add = [];
  const edge = (a, b) => { const k = a < b ? a * 1e7 + b : b * 1e7 + a; let m = mid.get(k); if (m === undefined) { m = V + add.length; mid.set(k, m); add.push([a, b]); } return m; };
  const t2 = [];
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t], b = tri[t + 1], c = tri[t + 2], ab = edge(a, b), bc = edge(b, c), ca = edge(c, a);
    t2.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
  }
  const V2 = V + add.length, S2 = new Float32Array(3 * V2), g2 = new Uint8Array(3 * V2), w2 = new Float32Array(2 * V2);
  S2.set(S);
  for (let k = 0; k < 3; k++) g2.set(groups.subarray(k * V, (k + 1) * V), k * V2);
  for (let k = 0; k < 2; k++) w2.set(sw.subarray(k * V, (k + 1) * V), k * V2);
  add.forEach(([a, b], i) => {
    const n = V + i;
    for (let q = 0; q < 3; q++) S2[3 * n + q] = (S[3 * a + q] + S[3 * b + q]) / 2;
    g2[n] = groups[a] > 127 && groups[b] > 127 ? 255 : 0;                               // skin
    g2[V2 + n] = groups[V + a] > 127 || groups[V + b] > 127 ? 255 : 0;                  // face
    g2[2 * V2 + n] = groups[2 * V + a] > 127 && groups[2 * V + b] > 127 ? 255 : 0;      // ears
    for (let k = 0; k < 2; k++) w2[k * V2 + n] = (sw[k * V + a] + sw[k * V + b]) / 2;
  });
  return { V: V2, S: S2, groups: g2, sw: w2, tri: t2, mids: [...(arguments[0].mids || []), mid] };
}

/**
 * Where strand hair grows, on the head texture (0..1 per texel): ../head's scalp weights at the head's
 * vertices (welded), spread over the head material's triangles. The scalp there is painted in the hair
 * colour (as ../head's drape), so far fewer strands are needed (js/hair-colour.js recolourHair, cover).
 */
export function drapeCover(av, anchors, P, hairline, W, H) {
  const hh = hairHead(av, anchors, P, hairline); if (!hh) return null;
  const hw = paintWeights(hh.head), m = av.mesh, g = graphOf(m), U = m.uv, out = new Float32Array(W * H);
  // the hairline's margin (metres, > 0 in the hair) and the nape's ramp per vertex: the margin is
  // interpolated over each triangle and cut at 0 (a 2 mm soft edge), so the paint's edge follows the
  // hairline's curve straight through the triangles (Dave, 4 Dec: the cover's edge stepped along them)
  const RG = hairRegion(hh.head), mg = RG.margin, HS = hh.head.S, EDGE = 0.002;
  const nape = Float32Array.from({ length: hh.head.meta.numVertices }, (_, v) => (RG.earSide[v] ? 1 : Math.min(1, Math.max(0, (HS[3 * v + 1] - 0.225) / 0.015))));
  // the weight at a point of a head triangle (nodes, barycentrics), down through the finer mesh the
  // strands root on (each triangle split in four, up to three times; Dave, 4 Dec: painted on the coarse
  // triangles, a hairline triangle whose corners were all in the hair's region was painted whole where
  // its finer parts had no roots: a patch with straight edges on the forehead)
  const mids = hh.head.mids, ek = (a, b) => (a < b ? a * 1e7 + b : b * 1e7 + a);
  const fine = (A, B, C, p, q, r, w = hw) => {
    for (const mid of mids) {
      const ab = mid.get(ek(A, B)), bc = mid.get(ek(B, C)), ca = mid.get(ek(C, A));
      if (ab === undefined || bc === undefined || ca === undefined) break;
      if (p >= 0.5) { B = ab; C = ca; p = 2 * p - 1; q *= 2; r *= 2; }
      else if (q >= 0.5) { A = ab; C = bc; p *= 2; q = 2 * q - 1; r *= 2; }
      else if (r >= 0.5) { A = ca; B = bc; p *= 2; q *= 2; r = 2 * r - 1; }
      else { const x = p + q - r, y = q + r - p, z = p + r - q; A = ab; B = bc; C = ca; p = x; q = y; r = z; }
    }
    return p * (w[A] || 0) + q * (w[B] || 0) + r * (w[C] || 0);
  };
  const coverAt = (A, B, C, p, q, r) => { const f = fine(A, B, C, p, q, r, mg); return f <= -EDGE / 2 ? 0 : Math.min(1, 0.5 + f / EDGE) * Math.min(1, 1.5 * fine(A, B, C, p, q, r, nape)); };
  const hi = m.materials.findIndex((mt) => /head/i.test(mt.name) && !(mt.flags & 2)), mt = m.materials[hi];
  // each texel the least of what the triangles mapped onto it want (Dave, 4 Dec: a wedge of hair paint down
  // man: tweed jacket's forehead, from a scalp triangle mapped onto the same texels as a forehead one that
  // had a corner at the hairline, so the old check, triangles with no hair at all, let it through)
  const lo = new Float32Array(W * H).fill(2);
  for (let t = mt.first; t < mt.first + mt.count; t += 3) {
    const a = m.index[t], b = m.index[t + 1], c = m.index[t + 2];
    if (g.nodeOf[a] < 0 || g.nodeOf[b] < 0 || g.nodeOf[c] < 0) continue;
    const ua = [U[a * 2] * W, U[a * 2 + 1] * H], ub = [U[b * 2] * W, U[b * 2 + 1] * H], uc = [U[c * 2] * W, U[c * 2 + 1] * H];
    const den = (ub[1] - uc[1]) * (ua[0] - uc[0]) + (uc[0] - ub[0]) * (ua[1] - uc[1]); if (Math.abs(den) < 1e-9) continue;
    const x0 = Math.max(0, Math.floor(Math.min(ua[0], ub[0], uc[0]))), x1 = Math.min(W - 1, Math.ceil(Math.max(ua[0], ub[0], uc[0])));
    const y0 = Math.max(0, Math.floor(Math.min(ua[1], ub[1], uc[1]))), y1 = Math.min(H - 1, Math.ceil(Math.max(ua[1], ub[1], uc[1])));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const X = x + 0.5, Y = y + 0.5, l1 = ((ub[1] - uc[1]) * (X - uc[0]) + (uc[0] - ub[0]) * (Y - uc[1])) / den, l2 = ((uc[1] - ua[1]) * (X - uc[0]) + (ua[0] - uc[0]) * (Y - uc[1])) / den, l3 = 1 - l1 - l2;
      if (l1 < -0.02 || l2 < -0.02 || l3 < -0.02) continue;
      const c1 = Math.max(0, l1), c2 = Math.max(0, l2), c3 = Math.max(0, l3), cs = c1 + c2 + c3;
      lo[y * W + x] = Math.min(lo[y * W + x], Math.max(0, coverAt(g.nodeOf[a], g.nodeOf[b], g.nodeOf[c], c1 / cs, c2 / cs, c3 / cs)));
    }
  }
  for (let i = 0; i < W * H; i++) out[i] = lo[i] > 1 ? 0 : lo[i];
  // carried out past the texture islands' edges into the texels no triangle uses, 6 texels (the
  // texture's filtering and mipmaps pulled in the unpainted skin beyond them: pale wedges in the hair
  // along the seams, at the forehead's corners; Dave, 4 Dec)
  for (let pass = 0; pass < 6; pass++) {
    const prev = Float32Array.from(out);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x; if (lo[i] <= 1) continue;
      let m = prev[i];
      if (x > 0) m = Math.max(m, prev[i - 1]); if (x < W - 1) m = Math.max(m, prev[i + 1]);
      if (y > 0) m = Math.max(m, prev[i - W]); if (y < H - 1) m = Math.max(m, prev[i + W]);
      out[i] = m;
    }
  }
  // texels of triangles with no hair at all (the face) stay unpainted: some of the head's triangles share
  // texture with others (Dave, 4 Dec: a patch of hair paint on the forehead, from a hairline triangle
  // mapped onto the same texels), to just past their edges (inside only, faint lines of paint
  // were left along them); along the hairline the face's side of the shared edge wins
  for (let t = mt.first; t < mt.first + mt.count; t += 3) {
    const a = m.index[t], b = m.index[t + 1], c = m.index[t + 2], na = g.nodeOf[a], nb = g.nodeOf[b], nc = g.nodeOf[c];
    if (na < 0 || nb < 0 || nc < 0 || na === nb || nb === nc || na === nc || mg[na] > 0 || mg[nb] > 0 || mg[nc] > 0) continue;
    const ua = [U[a * 2] * W, U[a * 2 + 1] * H], ub = [U[b * 2] * W, U[b * 2 + 1] * H], uc = [U[c * 2] * W, U[c * 2 + 1] * H];
    const den = (ub[1] - uc[1]) * (ua[0] - uc[0]) + (uc[0] - ub[0]) * (ua[1] - uc[1]); if (Math.abs(den) < 1e-9) continue;
    const x0 = Math.max(0, Math.floor(Math.min(ua[0], ub[0], uc[0]))), x1 = Math.min(W - 1, Math.ceil(Math.max(ua[0], ub[0], uc[0])));
    const y0 = Math.max(0, Math.floor(Math.min(ua[1], ub[1], uc[1]))), y1 = Math.min(H - 1, Math.ceil(Math.max(ua[1], ub[1], uc[1])));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const X = x + 0.5, Y = y + 0.5, l1 = ((ub[1] - uc[1]) * (X - uc[0]) + (uc[0] - ub[0]) * (Y - uc[1])) / den, l2 = ((uc[1] - ua[1]) * (X - uc[0]) + (ua[0] - uc[0]) * (Y - uc[1])) / den, l3 = 1 - l1 - l2;
      if (!(l1 > -0.03 && l2 > -0.03 && l3 > -0.03 && out[y * W + x] > 0)) continue;
      // (only below the hairline's curve there: cleared whole, a large triangle at the forehead's corner
      // reaching past the curve left a wedge of skin in the hair; Dave, 4 Dec)
      const c1 = Math.max(0, l1), c2 = Math.max(0, l2), c3 = Math.max(0, l3), cs = c1 + c2 + c3;
      if (fine(na, nb, nc, c1 / cs, c2 / cs, c3 / cs, mg) < 0) out[y * W + x] = 0;
    }
  }
  // the ears (Dave, 4 Dec: hair paint in the ear's bowl): -1, never painted, also not by colour in
  // js/hair-colour.js recolourHair (the bowl's painted shadow passed as hair there)
  for (let t = mt.first; t < mt.first + mt.count; t += 3) {
    const a = m.index[t], b = m.index[t + 1], c = m.index[t + 2], wa = hw[g.nodeOf[a]] ?? 0, wb = hw[g.nodeOf[b]] ?? 0, wc = hw[g.nodeOf[c]] ?? 0;
    if (wa >= 0 && wb >= 0 && wc >= 0) continue;
    const ua = [U[a * 2] * W, U[a * 2 + 1] * H], ub = [U[b * 2] * W, U[b * 2 + 1] * H], uc = [U[c * 2] * W, U[c * 2 + 1] * H];
    const den = (ub[1] - uc[1]) * (ua[0] - uc[0]) + (uc[0] - ub[0]) * (ua[1] - uc[1]); if (Math.abs(den) < 1e-9) continue;
    const x0 = Math.max(0, Math.floor(Math.min(ua[0], ub[0], uc[0]))), x1 = Math.min(W - 1, Math.ceil(Math.max(ua[0], ub[0], uc[0])));
    const y0 = Math.max(0, Math.floor(Math.min(ua[1], ub[1], uc[1]))), y1 = Math.min(H - 1, Math.ceil(Math.max(ua[1], ub[1], uc[1])));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const X = x + 0.5, Y = y + 0.5, l1 = ((ub[1] - uc[1]) * (X - uc[0]) + (uc[0] - ub[0]) * (Y - uc[1])) / den, l2 = ((uc[1] - ua[1]) * (X - uc[0]) + (ua[0] - uc[0]) * (Y - uc[1])) / den, l3 = 1 - l1 - l2;
      if (l1 < -0.02 || l2 < -0.02 || l3 < -0.02) continue;
      // (on the finer mesh, as the paint: on the coarse corners a triangle from the ear up onto the scalp
      // kept a third of itself bare, a patch above and behind the ear; Dave, 4 Dec)
      const c1 = Math.max(0, l1), c2 = Math.max(0, l2), c3 = Math.max(0, l3), cs = c1 + c2 + c3;
      if (fine(g.nodeOf[a], g.nodeOf[b], g.nodeOf[c], c1 / cs, c2 / cs, c3 / cs) < -0.5 && out[y * W + x] < 0.05) out[y * W + x] = -1;
    }
  }
  // a bald clone's rebuilt scalp takes its colour from one spot (mesh.baldUV): under strand hair, the
  // hair's colour too (it had shown as a pale strip along the parting)
  if (m.baldUV) { const cx = m.baldUV[0] * W, cy = m.baldUV[1] * H, R = 6; for (let y = Math.max(0, Math.floor(cy - R)); y <= Math.min(H - 1, Math.ceil(cy + R)); y++) for (let x = Math.max(0, Math.floor(cx - R)); x <= Math.min(W - 1, Math.ceil(cx + R)); x++) if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= R) out[y * W + x] = 1; }
  return out;
}

/**
 * Streaks for the hair-coloured scalp under the strands (Dave, 3 Dec: "a texture on the scalp with the
 * same direction as the strands would make the hair look thicker"): per texel a brightness factor
 * (about 0.55-1.2, 1 elsewhere), fine stripes running the way the style combs the hair there (as the
 * groom: away from the parting, down and back, swept back at the front; to the tie for a ponytail),
 * each direction carried from the head's surface into the texture through its triangle's UV mapping.
 */
export function drapeStreaks(av, anchors, P, hairline, W, H, styleName) {
  const st = STYLES[styleName]; if (!st) return null;
  const hh = hairHead(av, anchors, P, hairline); if (!hh) return null;
  const head = hh.head, S = head.S, V = head.meta.numVertices, tri = head.sec.triangles.data, hw = paintWeights(head);
  const m = av.mesh, g = graphOf(m), U = m.uv;
  // normals at the (welded) head vertices
  const N = new Float32Array(3 * V);
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t], b = tri[t + 1], c = tri[t + 2], e1 = [0, 1, 2].map((k) => S[3 * b + k] - S[3 * a + k]), e2 = [0, 1, 2].map((k) => S[3 * c + k] - S[3 * a + k]);
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    for (const v of [a, b, c]) for (let k = 0; k < 3; k++) N[3 * v + k] += n[k];
  }
  // the ponytail's tie: the back of the scalp at its height on the midline
  let tie = null;
  if (st.tie) { let bz = Infinity; for (let v = 0; v < V; v++) if (hw[v] > 0.3 && Math.abs(S[3 * v]) < 0.02 && Math.abs(S[3 * v + 1] - st.tie.y) < 0.02 && S[3 * v + 2] < bz) bz = S[3 * v + 2]; if (Number.isFinite(bz)) tie = [0, st.tie.y, bz]; }
  const partX = st.partX ?? 0;
  const flow = (v) => {
    const p = [S[3 * v], S[3 * v + 1], S[3 * v + 2]], nl = Math.hypot(N[3 * v], N[3 * v + 1], N[3 * v + 2]) || 1, n = [N[3 * v] / nl, N[3 * v + 1] / nl, N[3 * v + 2] / nl];
    let c0;
    if (tie) c0 = [tie[0] - p[0], tie[1] - p[1], tie[2] - p[2]];
    else {
      const side = p[2] < PART_END_Z ? 0 : p[0] >= partX ? 1 : -1;
      c0 = st.comb ? st.comb(p, side || Math.sign(p[0]) * 0.3) : side ? [side * 0.55, -0.8, -0.3] : [Math.sign(p[0]) * 0.15, -0.9, -0.35];
      if (!st.comb && p[2] > 0) c0[2] -= 1.2 * Math.min(1, p[2] / 0.06);
    }
    const dn = c0[0] * n[0] + c0[1] * n[1] + c0[2] * n[2], f = [c0[0] - dn * n[0], c0[1] - dn * n[1], c0[2] - dn * n[2]], fl = Math.hypot(...f) || 1;
    return f.map((x) => x / fl);
  };
  const out = new Float32Array(W * H).fill(1);
  // value noise along a line (the stripes across the flow, and a slow change along it)
  const hash = (i) => { let x = (i | 0) * 374761393; x = (x ^ (x >>> 13)) * 1274126177; return ((x ^ (x >>> 16)) >>> 0) / 4294967296; };
  const noise = (x) => { const i = Math.floor(x), f = x - i, s = f * f * (3 - 2 * f); return hash(i) * (1 - s) + hash(i + 1) * s; };
  const hi = m.materials.findIndex((mt) => /head/i.test(mt.name) && !(mt.flags & 2)), mt = m.materials[hi];
  for (let t = mt.first; t < mt.first + mt.count; t += 3) {
    const ids = [m.index[t], m.index[t + 1], m.index[t + 2]], nodes = ids.map((v) => g.nodeOf[v]);
    if (nodes.some((n) => n < 0)) continue;
    const w = nodes.map((n) => hw[n] || 0); if (w[0] < 0.05 && w[1] < 0.05 && w[2] < 0.05) continue;
    const q = nodes.map((n) => [S[3 * n], S[3 * n + 1], S[3 * n + 2]]), uv = ids.map((v) => [U[v * 2] * W, U[v * 2 + 1] * H]);
    // a 3D direction on the triangle -> its direction in the texture (least squares on the two edges)
    const E1 = [0, 1, 2].map((k) => q[1][k] - q[0][k]), E2 = [0, 1, 2].map((k) => q[2][k] - q[0][k]);
    const a11 = E1[0] * E1[0] + E1[1] * E1[1] + E1[2] * E1[2], a12 = E1[0] * E2[0] + E1[1] * E2[1] + E1[2] * E2[2], a22 = E2[0] * E2[0] + E2[1] * E2[1] + E2[2] * E2[2], det = a11 * a22 - a12 * a12;
    if (Math.abs(det) < 1e-14) continue;
    const toUV = (f) => { const b1 = f[0] * E1[0] + f[1] * E1[1] + f[2] * E1[2], b2 = f[0] * E2[0] + f[1] * E2[1] + f[2] * E2[2], al = (a22 * b1 - a12 * b2) / det, be = (a11 * b2 - a12 * b1) / det; const d = [al * (uv[1][0] - uv[0][0]) + be * (uv[2][0] - uv[0][0]), al * (uv[1][1] - uv[0][1]) + be * (uv[2][1] - uv[0][1])], l = Math.hypot(...d) || 1; return [d[0] / l, d[1] / l]; };
    const dirs = nodes.map((n) => toUV(flow(n)));
    const ua = uv[0], ub = uv[1], uc = uv[2], den = (ub[1] - uc[1]) * (ua[0] - uc[0]) + (uc[0] - ub[0]) * (ua[1] - uc[1]); if (Math.abs(den) < 1e-9) continue;
    const x0 = Math.max(0, Math.floor(Math.min(ua[0], ub[0], uc[0]))), x1 = Math.min(W - 1, Math.ceil(Math.max(ua[0], ub[0], uc[0])));
    const y0 = Math.max(0, Math.floor(Math.min(ua[1], ub[1], uc[1]))), y1 = Math.min(H - 1, Math.ceil(Math.max(ua[1], ub[1], uc[1])));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const X = x + 0.5, Y = y + 0.5, l1 = ((ub[1] - uc[1]) * (X - uc[0]) + (uc[0] - ub[0]) * (Y - uc[1])) / den, l2 = ((uc[1] - ua[1]) * (X - uc[0]) + (ua[0] - uc[0]) * (Y - uc[1])) / den, l3 = 1 - l1 - l2;
      if (l1 < -0.02 || l2 < -0.02 || l3 < -0.02) continue;
      let dx = l1 * dirs[0][0] + l2 * dirs[1][0] + l3 * dirs[2][0], dy = l1 * dirs[0][1] + l2 * dirs[1][1] + l3 * dirs[2][1]; const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
      const across = X * -dy + Y * dx, along = X * dx + Y * dy;
      // fine strands (about 2.5 texels apart) in clumps (about 9), each strand's shade changing slowly along it
      const sN = noise(across / 2.5), cN = noise(across / 9 + 17.3), lN = noise(along / 40 + across * 0.37);
      const v = 0.55 + 0.65 * (0.5 * sN + 0.3 * cN + 0.2 * lN), k = Math.max(0, Math.min(1, 1.5 * (l1 * w[0] + l2 * w[1] + l3 * w[2])));
      out[y * W + x] = 1 + (v - 1) * k;
    }
  }
  return out;
}

/** A small stand-in for ../head's renderer, per avatar: the device, its formats, a joints buffer. */
class Host {
  constructor(renderer, viewBuf) {
    this.device = renderer.device; this.format = renderer.format; this.sampleCount = renderer.samples;
    this.viewBuf = viewBuf;
    this.frameBuf = this.device.createBuffer({ size: 4 * 64 + 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.frame = new Float32Array(4 * 16 + 4);
    for (let j = 0; j < 4; j++) this.frame.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], 16 * j);
    new Uint32Array(this.frame.buffer).set([0, 2], 64);
    this.bufs = [];
  }
  storage(data) {
    const b = this.device.createBuffer({ size: Math.max(16, Math.ceil(data.byteLength / 16) * 16), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });   // (COPY_SRC: read back in checks)
    this.device.queue.writeBuffer(b, 0, data); this.bufs.push(b); return b;
  }
  setHairDrape() {}            // the scalp under the hair is coloured by js/hair-colour.js
  setExpressionFreeze() {}
  destroy() { this.frameBuf.destroy(); }
}

/**
 * The strand hair of the avatars that have it. renderer: the MeshRenderer (it calls prepare, compute
 * and draw); add(av, gpu, style, colour, opts) gives an avatar strand hair (its cards are then hidden).
 * Level of detail by distance (as ../head: near, mid, far; low = far without physics, for weak
 * devices), and beyond `cards` metres the avatar's own hair cards instead.
 */
export class StrandHair {
  constructor(renderer) {
    this.r = renderer; const d = renderer.device;
    this.viewBuf = d.createBuffer({ size: 144, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.items = []; this.low = false; this.force = null;
    // level of detail as ../head's body demo (Dave, 3 Dec): by the head's height on the screen (device
    // pixels: near from 400, mid from 100, far below; the head under strands is bald, so no cards to
    // fall back on), and one or more levels lower while the frame rate stays under 25 fps (1.5 s),
    // back up once it holds 50 (5 s, doubled each time a step up soon fails, at most 80 s); low (far
    // without physics) only that way, or always with "light strand hair"
    this.px = { near: 400, mid: 100 }; this.headM = 0.24;
    // (the demo's 25 / 50 fps: a lone figure reaches 50 easily, the whole park often does not, so after one
    // slow moment the hair stayed thinned; here down under 20 fps for 2 s, back up at 30)
    this.fps = { low: 20, high: 30, downS: 2, upS: 5, failS: 10, maxUpS: 80 };
    this.rate = { t: [], since: 0, kind: null, lastUp: -1e9, drop: 0, upWait: 5, fps: NaN };
    renderer.extras = renderer.extras || []; renderer.extras.push(this);
  }
  /** The frame rate's say (as ../head lodRate): how many levels to drop below the size's. */
  #rate(now) {
    const r = this.rate, t = r.t, F = this.fps, prev = t.length ? t[t.length - 1] : null;
    if (document.hidden || (prev != null && now - prev > 250)) { t.length = 0; r.since = now; }   // paused or stalled: start over
    t.push(now); while (t.length > 2 && now - t[0] > 1000) t.shift();
    if (now - t[0] < 900 || !this.items.length) return;
    r.fps = 1000 * (t.length - 1) / (now - t[0]);
    const room = 3;   // near -> low at most
    const kind = r.fps < F.low && r.drop < room ? 'slow' : r.fps >= F.high && r.drop > 0 ? 'fast' : null;
    if (kind !== r.kind) { r.kind = kind; r.since = now; return; }
    const held = (now - r.since) / 1000;
    if (kind === 'slow' && held >= F.downS) { r.drop++; if (now - r.lastUp < F.failS * 1000) r.upWait = Math.min(F.maxUpS, r.upWait * 2); }
    else if (kind === 'fast' && held >= r.upWait) { r.drop--; r.lastUp = now; }
    else return;
    t.length = 0; r.kind = null;
  }

  /** Strand hair for avatar av (drawn with renderer handle gpu). style: a STYLES key; colour: linear RGB. */
  add(av, gpu, styleName, colour, { anchors, positions = null, hairline = null, cap = null } = {}) {
    this.remove(av);
    const st = STYLES[styleName]; if (!st || !anchors) return null;
    const hh = hairHead(av, anchors, positions || av.mesh.position, hairline, cap); if (!hh) return null;
    const host = new Host(this.r, this.viewBuf), hair = new Hair(host);
    this.rate.drop = 0; this.rate.upWait = this.fps.upS;   // a new style starts at full detail
    const style = { ...st, colour: colour || st.colour };
    const info = hair.setStyle(hh.head, null, style, 1);
    const bones = av.mesh.skeleton.bones, bi = (re) => bones.findIndex((b) => re.test(b.name));
    const item = { av, gpu, hair, host, hh, info, b: { head: bi(/ Head$/), neck: bi(/ Neck$/), torso: bi(/ Spine2$/) }, lod: null };
    this.items.push(item);
    return info;
  }
  remove(av) {
    const i = this.items.findIndex((x) => x.av === av); if (i < 0) return;
    const it = this.items[i]; it.host.destroy(); this.items.splice(i, 1);   // (the cards' visibility is the page's: a bald head keeps them hidden)
  }
  setColour(av, c) { const it = this.items.find((x) => x.av === av); if (it) it.hair.setColour(c); }

  /** Each frame: the joints' matrices, the physics, the level of detail. eye: the camera; pxPerM: device
   *  pixels per metre at 1 m (the view's height / (2 tan(fov / 2))). */
  update(dt, eye, pxPerM = 1000) {
    this.#rate(performance.now());
    const LEVELS = ['near', 'mid', 'far', 'low'];
    for (const it of this.items) {
      const av = it.av, W = av.matrix, sk = av.skin, M = (b) => multiply(multiply(W, sk.subarray(16 * b, 16 * b + 16)), it.hh.Ti);
      const head = M(it.b.head), neck = it.b.neck >= 0 ? M(it.b.neck) : head, torso = it.b.torso >= 0 ? M(it.b.torso) : neck;
      it.host.frame.set(neck, 0); it.host.frame.set(head, 16);
      this.r.device.queue.writeBuffer(it.host.frameBuf, 0, it.host.frame);
      it.hair.torso = torso;
      // level of detail by the head's size on the screen, then the frame rate
      const d = Math.max(0.05, Math.hypot(head[12] - eye[0], head[13] - eye[1], head[14] - eye[2])), px = pxPerM * this.headM / d;
      const bySize = px >= this.px.near ? 'near' : px >= this.px.mid ? 'mid' : 'far';
      // (this.force: a level set by the page, e.g. near in the lobby, where you look at your own hair: Dave,
      // 4 Dec, it was mid there on his MacBook, the head 320 px, under near's 400)
      const level = this.low ? 'low' : this.force || LEVELS[Math.min(3, LEVELS.indexOf(bySize) + this.rate.drop)];
      it.px = px;
      if (level !== it.lod) { it.lod = level; if (level !== 'cards') it.hair.setLod(level); it.hair.on = level !== 'cards'; }
      if (it.hair.on) { const skin = new Float32Array(32); skin.set(neck, 0); skin.set(head, 16); it.hair.update(dt, skin); }
    }
  }

  // ---- called by the renderer
  /** Before a view's render: its camera; pxScale: a pixel's size in m per unit of clip w. */
  prepare(viewProj, eye, pxScale) {
    // the scene's projection is GL-style (depth -1..1; js/mesh-gpu.js maps it to WebGPU's 0..1 in its
    // shaders): mapped here for the hair's (unmapped, the hair behind the head drew over the face)
    const u = new Float32Array(36); u.set(viewProj, 0); for (let c = 0; c < 4; c++) u[c * 4 + 2] = 0.5 * (u[c * 4 + 2] + u[c * 4 + 3]);
    u.set([eye[0], eye[1], eye[2], 1], 16);
    this.r.device.queue.writeBuffer(this.viewBuf, 0, u);
    for (const it of this.items) if (it.hair.on) it.hair.setPixelScale(pxScale);
  }
  /** Once a frame (the main view), before the render pass: physics and render points. */
  compute(enc) { for (const it of this.items) it.hair.encodeCompute(enc); }
  /** In the render pass. hideMain: skip avatars hidden in this view (you, seen from inside). */
  draw(pass, isMain) { for (const it of this.items) { if ((isMain && it.gpu?.hideMain) || it.gpu?.outOfView) continue; it.hair.draw(pass); } }
}
