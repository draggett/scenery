// Swirling skirts for dancers (a prototype, 4 Dec; Dave: "how to model the physics of swirling skirts
// cheaply"). Three ways, all drawing the same procedural skirt mesh (96 x 22 vertices):
//
//   verlet      the strand hair's guide physics (js/hair-sim.js HairSim: Verlet steps at 120 Hz, shape
//               pull toward the rest pose, follow-the-leader lengths with the dynamic velocity fix,
//               colliders in the bones' frames), on a ring of 24 chains of 8 points hanging from the
//               waist (192 points, 144 free), plus ring constraints between neighbouring chains: never
//               further apart than the cloth between them (a circle skirt's pattern), so spinning flares
//               it out to that cone and no further; never closer than a third of their rest spacing.
//               Capsules on the thighs and shins and an ellipsoid on the hips keep it off the body.
//   springs     "spring bones": 8 chains of 4 points, stiffer, no ring constraints, the same capsules;
//               the mesh is the same smooth interpolation, so only the sim is cheaper.
//   procedural  no particles: the cone's angle follows the hips' spin (tan a = w^2 r / g, eased), its
//               twist trails the spin, plus a little noise; no collisions, so legs can pass through it.
//
// All three hold the waist to the pelvis; the hip line is held too in the procedural flare, and in the
// sims pulled hard to its place but free, so a thigh swinging forward pushes it. The legs' colliders are
// as thick as the figure's own legs (measured), and the drawn mesh is pushed out of them too (Dave, 5 Dec:
// the legs showed through, worst in the Charleston's kicks; docs/skirt-physics.md). The mesh between the chains is Catmull-Rom (round the ring, down the chains), and the
// cloth a circle skirt has in hand where it hangs (its pattern's circumference less the ring's) is shown
// as flutes, whose depth comes from that excess and goes as the skirt flares out.
//
// Positions are simulated in world space; the mesh is handed to the renderer (js/mesh-gpu.js setCloth)
// in the avatar's rest space, skinned to the pelvis, so it is drawn and shadowed with the avatar.

import { HairSim } from './hair-sim.js';
import { SheetSim } from './cloth-sheet.js';
import { multiply, invert } from './mat4.js';
import { encodeOctNormal } from './splat-format.js';

export const SKIRT_MODES = {
  verlet: { label: 'Verlet chains (hair sim)', N: 24, P: 8, subU: 4, subV: 3, ring: true, collide: true, sim: { stiffRoot: 0.02, stiffTip: 0.0005, damping: 0.99, maxMove: 0.06, friction: 0.1 }, iters: 3 },
  // (one sheet of cloth, js/cloth-sheet.js: fine: its points to each chain of the drawn cloth's pattern, round and down)
  sheet: { label: 'a sheet of cloth', N: 24, P: 8, subU: 4, subV: 4, fine: 2, theta: 2 },
  springs: { label: 'spring bones', N: 8, P: 4, subU: 12, subV: 7, ring: false, collide: true, sim: { stiffRoot: 0.08, stiffTip: 0.01, damping: 0.985, maxMove: 0.06, friction: 0.1 }, iters: 2 },
  procedural: { label: 'procedural flare', N: 24, P: 8, subU: 4, subV: 3, procedural: true },
};
/** The pattern: how much the hem's circumference grows per metre down from the hips (rad): a full
 *  circle skirt 2 pi, a half circle pi. */
export const SKIRT_KINDS = { circle: { label: 'circle skirt', theta: 2 * Math.PI }, half: { label: 'half-circle skirt', theta: Math.PI } };

const FLUTES = 12;           // folds round the hem where the cloth hangs in hand
const HIP_STIFF = 0.35;      // the hip ring's pull to its place on the pelvis, per 1/120 s step
const MARGIN = 0.02;         // the cloth's clearance over the colliders (m)

/**
 * A seat the cloth keeps out of (Dave, 16 Dec, of the lord sitting down: "his cloak fell through the chair. We need to ensure
 * that clothes flow around chairs rather than through them"): an avatar's `seats`, any number, each
 *   { pos: [x, y, z] on the floor, yaw (0 faces +z), h: the seat's top, front, back: its edges along the way it faces, hw: half its
 *     width, top: how high its back goes (none: 0), thick: the back's thickness }, metres, pos and yaw in the world.
 * The seat is solid down to the floor, so that cloth lies on it or hangs past its edges and never swings in under it. While someone
 * sits there the back counts as far deeper than it is: cloth pressed into it comes out to the front or round the side, not behind.
 */
const SEAT_PACE = 0.01;      // the most a point of cloth by a seat moves in a step besides what the hips do (m, 1/120 s)
const PUSH = 0.55;           // hung by rule: how much of a leg's swing the cloth follows (the rest it gives)
const SETTLED = new Map();   // how each outfit's cloth hangs at rest (Skirt.hang); one dyed (js/fabric.js) as the one it is like
const STANCE = 0.1;          // how far the hips tilt back standing (rise in front to run; measured on the medieval figures: 3 cm from back to front)
const SLIDE = 0.005;         // how far cloth left on a seat slides toward its front in a step (m)
function seatFrames(seats, M, j) {   // M: the pelvis's matrix, j: its joint in rest space
  const Mp = { 12: M[0] * j[0] + M[4] * j[1] + M[8] * j[2] + M[12], 13: M[1] * j[0] + M[5] * j[1] + M[9] * j[2] + M[13], 14: M[2] * j[0] + M[6] * j[1] + M[10] * j[2] + M[14] };
  return seats.map((S) => {
    const c = Math.cos(S.yaw), s = Math.sin(S.yaw), dx = Mp[12] - S.pos[0], dz = Mp[14] - S.pos[2], px = c * dx - s * dz, pz = s * dx + c * dz, face = S.back + (S.thick ?? 0.04);
    const sat = Math.abs(px) < S.hw + 0.1 && pz > S.back && pz < S.front + 0.1 && Mp[13] - S.pos[1] < S.h + 0.35;
    // (a narrow bench: the hips reach over its back edge; the cloth gathered under them lies level out to there, where folded down over
    // the edge and up again it twitched)
    return { S, c, s, face, back: sat && !S.top ? Math.min(S.back, pz - 0.21) : S.back, sat, off: !sat && Math.abs(px) < S.hw + 0.15 && pz > S.front && pz < S.front + 0.6, before: Math.abs(px) < S.hw + 0.15 && pz > face - 0.05 && pz < S.front + 0.6 };
  });
}
/** The point p[k..k+2] out of the seats, m from them. Given where it was a step ago (was), it goes out by the side it came from:
 *  by the nearest, cloth hanging before a seat was snatched up onto it as its wearer's hips came over it, fell off and was snatched up
 *  again (Dave, 16 Dec: "When the lady sits down, the skirt flaps madly in a way that is very unnatural"). -> whether it was in one. */
function wayOut(up, ahead, left, right, aft, was, wx, wy, wz, y1, z1, hw, z0) {   // -> 0 up, 1 forward, 2 left, 3 right, 4 back: the nearest of the sides it was beyond, else the nearest
  const e = 0.002;
  if (was) {
    let w = -1, d = Infinity;
    if (wy > y1 - e && up < d) { w = 0; d = up; } if (wz > z1 - e && ahead < d) { w = 1; d = ahead; } if (wx > hw - e && left < d) { w = 2; d = left; }
    if (wx < e - hw && right < d) { w = 3; d = right; } if (wz < z0 + e && aft < d) w = 4;
    if (w >= 0) return w;
  }
  let w = 0, d = up; if (ahead < d) { w = 1; d = ahead; } if (left < d) { w = 2; d = left; } if (right < d) { w = 3; d = right; } if (aft < d) w = 4;
  return w;
}
const EDGE = 0.03;           // how round a seat's edges are to the cloth sheet (m, at its clearance; Dave, 25 Dec: "treat the edges as smooth to avoid sudden changes in surface normals")
/** round: its edges' radius (m; none: square). Cloth going over an edge is then turned from up to forward by degrees, where it changed all at once. No more than three times
 *  the clearance, so that the seat's own square edge stays inside. */
/** How far in a seat (its box, not its back) a point is, m; 0: outside it. */
export function seatDepth(p, k, seats) {
  let far = 0;
  for (const { S, c, s, back, before } of seats) {
    const dx = p[k] - S.pos[0], dz = p[k + 2] - S.pos[2], x = c * dx - s * dz, z = s * dx + c * dz, d = Math.min(S.h - p[k + 1] + S.pos[1], S.front - z, S.hw - Math.abs(x), before ? Infinity : z - back); if (d > far) far = d;
  }
  return far;
}
export function seatPush(p, k, seats, m, was = null, round = 0) {
  let hit = false; const rd = Math.min(round, 3 * m);
  for (const { S, c, s, face, back, before } of seats) {
    const dx = p[k] - S.pos[0], dz = p[k + 2] - S.pos[2]; let y = p[k + 1] - S.pos[1], x = c * dx - s * dz, z = s * dx + c * dz, in_ = false;
    const hw = S.hw + m, front = S.front + m, rear = back - m, top = S.h + m; if (Math.abs(x) >= hw || z >= front || z < S.back - 0.5) continue;
    if (!(y < top && z > rear) && !(S.top && y < S.top + m && z < face + m && z > (before ? S.back - 0.45 : rear))) continue;   // (clear of it, as most are)
    let wx = x, wy = y, wz = z; if (was) { const ex = was[k] - S.pos[0], ez = was[k + 2] - S.pos[2]; wx = c * ex - s * ez; wy = was[k + 1] - S.pos[1]; wz = s * ex + c * ez; }
    if (S.top && y < S.top + m && z < face + m && z > (before ? S.back - 0.45 : rear)) {   // the back
      const up = before ? Infinity : S.top + m - y, aft = before ? Infinity : z - rear, w = wayOut(up, face + m - z, hw - x, hw + x, aft, was, wx, wy, wz, S.top + m, face + m, hw, rear);
      if (w === 0) y = S.top + m; else if (w === 1) z = face + m; else if (w === 2) x = hw; else if (w === 3) x = -hw; else z = rear; in_ = true;
    }
    if (y < top && z > rear && z < front && Math.abs(x) < hw) {                              // the seat
      const e = Math.min(rd, 0.45 * (front - rear)), open = !before && !S.top;               // (its back edge too, where it has no back and may be left that way)
      let ox = 0, oy = 0, oz = 0, out = 1;                                                    // (how far past the middle of the edge's round it is, each way)
      if (e > 0) {
        ox = x > hw - e ? x - hw + e : x < e - hw ? x + hw - e : 0; oy = Math.max(0, y - top + e); oz = z > front - e ? z - front + e : open && z < rear + e ? z - rear - e : 0;
        if ((ox !== 0) + (oy > 0) + (oz !== 0) > 1) {
          out = Math.hypot(ox, oy, oz) / e;                                                   // (by its middle there is no telling which way is out: by the side it came from, below)
          if (out < 1 && out > 0.5) { const f = 1 / out - 1; x += ox * f; y += oy * f; z += oz * f; hit = true; p[k] = S.pos[0] + c * x + s * z; p[k + 1] = S.pos[1] + y; p[k + 2] = S.pos[2] - s * x + c * z; }
          else if (out >= 1 && in_) { p[k] = S.pos[0] + c * x + s * z; p[k + 1] = S.pos[1] + y; p[k + 2] = S.pos[2] - s * x + c * z; hit = true; }
          if (out > 0.5) continue;
        }
      }
      const w = wayOut(top - y, front - z, hw - x, hw + x, before ? Infinity : z - rear, was, wx, wy, wz, top, front, hw, rear);
      if (w === 0) y = top; else if (w === 1) z = front; else if (w === 2) x = hw; else if (w === 3) x = -hw; else z = rear; in_ = true;
      if (e > 0) {   // (come out on a face, and near its edge: down onto the round)
        ox = x > hw - e ? x - hw + e : x < e - hw ? x + hw - e : 0; oy = Math.max(0, y - top + e); oz = z > front - e ? z - front + e : open && z < rear + e ? z - rear - e : 0;
        const l = Math.hypot(ox, oy, oz); if (l > e) { const f = e / l - 1; x += ox * f; y += oy * f; z += oz * f; }
      }
    }
    if (in_) { hit = true; p[k] = S.pos[0] + c * x + s * z; p[k + 1] = S.pos[1] + y; p[k + 2] = S.pos[2] - s * x + c * z; }
  }
  return hit;
}

const HAND_IN = 0.09;
/**
 * The way ([x, y, z], m) the points ([x, y, z, how thick the hand is there] each) must go together to lie outside the drawn cloth (g: R rows of U
 * points round, three numbers each): out by its nearest facet, the deepest first, a few times over; null when none is in it, or they are further in than HAND_IN.
 */
let AWAY = new Uint8Array(0);
export function offCloth(g, U, R, pts) {
  // (which way round its facets are: at the second row, outward is away from its middle)
  let mx = 0, mz = 0; for (let u = 0; u < U; u++) { mx += g[3 * (U + u)] / U; mz += g[3 * (U + u) + 2] / U; }
  let turn = 0; for (let u = 0; u < U; u++) { const a = 3 * (U + u), b = 3 * (U + (u + 1) % U); turn += (g[a] - mx) * (g[b + 2] - mz) - (g[a + 2] - mz) * (g[b] - mx); } const sign = turn > 0 ? 1 : -1;
  const lo = [0, 1, 2].map((k) => Math.min(...pts.map((p) => p[k])) - HAND_IN), hi = [0, 1, 2].map((k) => Math.max(...pts.map((p) => p[k])) + HAND_IN), F = [];
  const facet = (a, b, c) => {
    const e = [g[b] - g[a], g[b + 1] - g[a + 1], g[b + 2] - g[a + 2]], f = [g[c] - g[a], g[c + 1] - g[a + 1], g[c + 2] - g[a + 2]], n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]], l = Math.hypot(...n); if (l < 1e-9) return;
    F.push({ a: [g[a], g[a + 1], g[a + 2]], e, f, l: Math.sqrt(Math.max(e[0] * e[0] + e[1] * e[1] + e[2] * e[2], f[0] * f[0] + f[1] * f[1] + f[2] * f[2])), n: n.map((v) => sign * v / l), ee: e[0] * e[0] + e[1] * e[1] + e[2] * e[2], ff: f[0] * f[0] + f[1] * f[1] + f[2] * f[2], ef: e[0] * f[0] + e[1] * f[1] + e[2] * f[2] });
  };
  // (each point once: which sides of the hand's box it is beyond; a cell with all four corners beyond the same one is clear of it)
  const n = U * R, B = AWAY.length < n ? (AWAY = new Uint8Array(n)) : AWAY, [l0, l1, l2] = lo, [h0, h1, h2] = hi;
  for (let i = 0, o = 0; i < n; i++, o += 3) { const x = g[o], y = g[o + 1], z = g[o + 2]; B[i] = (x < l0 ? 1 : x > h0 ? 2 : 0) | (y < l1 ? 4 : y > h1 ? 8 : 0) | (z < l2 ? 16 : z > h2 ? 32 : 0); }
  for (let r = 0; r < R - 1; r++) for (let u = 0; u < U; u++) {
    const i = r * U + u, j = r * U + (u + 1 === U ? 0 : u + 1); if (B[i] & B[j] & B[i + U] & B[j + U]) continue;
    const a = 3 * i, b = 3 * j, c = a + 3 * U, d = b + 3 * U; facet(a, b, c); facet(b, d, c);
  }
  const go = [0, 0, 0]; let any = false;
  for (let it = 0; it < 4; it++) {
    let most = 1e-3, way = null;
    for (const p of pts) {
      let near = HAND_IN, by = null;
      for (const T of F) {
        const x = p[0] + go[0] - T.a[0], y = p[1] + go[1] - T.a[1], z = p[2] + go[2] - T.a[2], q = T.l + Math.abs(near); if (x > q || x < -q || y > q || y < -q || z > q || z < -q) continue; const h = x * T.n[0] + y * T.n[1] + z * T.n[2]; if (Math.abs(h) >= Math.abs(near)) continue;
        const pe = x * T.e[0] + y * T.e[1] + z * T.e[2], pf = x * T.f[0] + y * T.f[1] + z * T.f[2], den = T.ee * T.ff - T.ef * T.ef, v = (T.ff * pe - T.ef * pf) / den, w = (T.ee * pf - T.ef * pe) / den;
        if (v > -0.05 && w > -0.05 && v + w < 1.05) { near = h; by = T; }
      }
      if (by && p[3] - near > most) { most = p[3] - near; way = by.n; }
    }
    if (!way) break; any = true; for (let k = 0; k < 3; k++) go[k] += most * way[k];
  }
  return any && Math.hypot(...go) <= HAND_IN ? go : null;
}

/** Bones and measurements of a Rocketbox body for a skirt (rest space: metres, z up). */
const FITS = new WeakMap();   // (a body measured once: the double a stride is worked out on has its wearer's)
function fitBody(mesh, N, o = {}) {
  const key = `${N} ${o.length} ${o.ease} ${o.close} ${o.hang} ${o.snug}`; let M = FITS.get(mesh); if (!M) FITS.set(mesh, M = {});
  return (M[key] ??= measure(mesh, N, o));
}
function measure(mesh, N, { length = 0.6, ease = MARGIN + 0.005, close = false, hang = 0, snug = false } = {}) {   // hang: the waist ring this far above the Spine joint (the alewife's, under her belt)
    // ease: the hip ring's clearance over the body
  const bones = mesh.skeleton.bones, bi = (re) => bones.findIndex((b) => re.test(b.name));
  const J = (b) => { const W = invert(bones[b].boneInverse); return [W[12], W[13], W[14]]; };
  const b = { pelvis: bi(/ Pelvis$/), spine: bi(/ Spine$/), lthigh: bi(/ L Thigh$/), lcalf: bi(/ L Calf$/), lfoot: bi(/ L Foot$/), rthigh: bi(/ R Thigh$/), rcalf: bi(/ R Calf$/), rfoot: bi(/ R Foot$/), lhand: bi(/ L Hand$/), rhand: bi(/ R Hand$/), ltoe: bi(/ L Toe0$/), rtoe: bi(/ R Toe0$/) };
  if (Object.values(b).some((i) => i < 0)) throw new Error('skirt: not a Rocketbox (Bip01) skeleton');
  const zw = J(b.spine)[2] + hang, zh = J(b.pelvis)[2] - 0.06;
  // the body's middle front to back at the hips, then per chain the furthest skin out in its direction,
  // in a band round the waist and round the widest part of the hips
  // (the body's own vertices only: an outfit's garments come after them, and the skirt had fitted itself outside the
  // lady's surcoat hem, which is meant to lie over it; the fit page, Dave 11 Dec)
  // (and as they were before any outfit's moves: js/avatar.js applyGarments, the lady's body tucked in under her gown)
  const P = mesh.fitPosition ?? mesh.position, BV = mesh.baseV ?? mesh.V; let y0 = Infinity, y1 = -Infinity;
  for (let v = 0; v < BV; v++) { const z = P[3 * v + 2]; if (Math.abs(z - zh) < 0.04 && Math.abs(P[3 * v]) < 0.3) { y0 = Math.min(y0, P[3 * v + 1]); y1 = Math.max(y1, P[3 * v + 1]); } }
  const cy = (y0 + y1) / 2;
  const band = (zLo, zHi, tol = 0.15) => {
    const r = new Float64Array(N);
    for (let v = 0; v < BV; v++) {
      const x = P[3 * v], y = P[3 * v + 1] - cy, z = P[3 * v + 2];
      if (z < zLo || z > zHi || Math.abs(x) > 0.3) continue;
      const a = Math.atan2(y, x), rr = Math.hypot(x, y);
      for (let g = 0; g < N; g++) { const ph = (2 * Math.PI * g) / N, d = Math.abs(Math.atan2(Math.sin(a - ph), Math.cos(a - ph))); if (d < Math.PI / N + tol) r[g] = Math.max(r[g], rr * Math.cos(d)); }
    }
    return Array.from(r, (x, g) => Math.max(x, (r[(g + N - 1) % N] + r[(g + 1) % N]) / 2 - 0.01));   // no dips between bins
  };
  // the legs' thickness (Dave, 5 Dec: the legs showed through): per segment, the furthest skin of the
  // bone's own vertices from its axis, over the upper and the lower half (a frustum round them all)
  const dom = (v) => { let bw = -1, bb = 0; for (let k = 0; k < 4; k++) { const w = (mesh.weights[v] >> (8 * k)) & 255; if (w > bw) { bw = w; bb = (mesh.boneIdx[v] >> (8 * k)) & 255; } } return bb; };
  const legs = {};
  for (const [key, bone, end, t0, fall] of [['thigh', 'thigh', 'calf', 0.12, [0.1, 0.075]], ['calf', 'calf', 'foot', 0, [0.075, 0.05]]]) for (const sd of ['l', 'r']) {
    const A0 = J(b[`${sd}${bone}`]), B = J(b[`${sd}${end}`]), A = A0.map((v, i) => v + (B[i] - v) * t0), e = B.map((v, i) => v - A[i]), L2 = e[0] ** 2 + e[1] ** 2 + e[2] ** 2, r = [0, 0], all = [[], []];
    for (let v = 0; v < BV; v++) {
      if (dom(v) !== b[`${sd}${bone}`]) continue;
      const q = [P[3 * v] - A[0], P[3 * v + 1] - A[1], P[3 * v + 2] - A[2]], t = (q[0] * e[0] + q[1] * e[1] + q[2] * e[2]) / L2;
      if (t < 0 || t > 0.92) continue;
      const d = Math.hypot(q[0] - t * e[0], q[1] - t * e[1], q[2] - t * e[2]); if (d < 0.2) { r[t < 0.5 ? 0 : 1] = Math.max(r[t < 0.5 ? 0 : 1], d); all[t < 0.5 ? 0 : 1].push(d); }
    }
    // (close: a short tunic lies on the thighs, and their thickest direction, the seat's, had held it 6 cm off them all round,
    // a ledge under the hips: the groom's, Dave 23 Dec. As thick as most of the skin there is, then; off for the other skirts)
    if (close) for (const h of [0, 1]) if (all[h].length) { const q = all[h].sort((m, n) => m - n); r[h] = q[Math.floor(0.6 * (q.length - 1))]; }
    legs[`${sd}${key}`] = { a: A, b: B, ra: r[0] || fall[0], rb: r[1] || fall[1] };
  }
  const hips = snug ? figure(mesh, P, BV, b, J, dom, legs, cy, zh - 0.12, zw + 0.02) : null;
  // the waist: how much of the skin there follows the spine rather than the pelvis (Sports_Female_01: 0.77),
  // so the skirt's top moves with the body under it and can fit close (Dave, 5 Dec: tighter to the waist)
  let ws = 0, wn = 0;
  for (let v = 0; v < BV; v++) {
    if (Math.abs(P[3 * v + 2] - zw) > 0.012 || Math.abs(P[3 * v]) > 0.2) continue;
    let sp = 0, all = 0;
    for (let k = 0; k < 4; k++) { const w = (mesh.weights[v] >> (8 * k)) & 255, bb = (mesh.boneIdx[v] >> (8 * k)) & 255; all += w; if (bb === b.spine) sp += w; }
    if (all) { ws += sp / all; wn++; }
  }
  // the waist ring: where the body was cut for it (js/avatar.js cutAtWaist: the monk's and the nun's habits, joined
  // to the body under the belt, Dave 13 Dec), 2 mm out from the cut's ring; else round the skin there, 7 mm out
  let rw = band(zw - 0.02, zw + 0.015, 0.04).map((r) => r + 0.007);
  if (mesh.waistCut && Math.abs(mesh.waistCut.z - zw) < 1e-4) {
    const R = mesh.waistCut.ring, r = new Float64Array(N);
    for (let k = 0; k < R.length; k += 2) {
      const x = R[k], y = R[k + 1] - cy, a = Math.atan2(y, x), rr = Math.hypot(x, y);
      for (let g = 0; g < N; g++) { const ph = (2 * Math.PI * g) / N, d = Math.abs(Math.atan2(Math.sin(a - ph), Math.cos(a - ph))); if (d < Math.PI / N + 0.04) r[g] = Math.max(r[g], rr * Math.cos(d)); }
    }
    // (a column between two points of the cut's ring, as the sheet's finer ones fall: as far out as those either side of it; left at nothing it drew the waist in to the middle)
    const n = r.map((x, g) => { if (x) return x; let a = 1, b = 1; while (a < N && !r[(g + N - a) % N]) a++; while (b < N && !r[(g + b) % N]) b++; return (r[(g + N - a) % N] * b + r[(g + b) % N] * a) / (a + b); });
    rw = Array.from(n, (x) => x + 0.002);
  }
  return { b, J, zw, zh, cy, legs, hips, spineShare: wn ? ws / wn : 0, rw, rh: band(zh - 0.05, zw - 0.03).map((r) => r + ease), at: (z) => band(z - 0.02, z + 0.02).map((r) => r + ease), length };
}

/**
 * The figure under the cloth sheet, truer than by its furthest skin from each bone (Dave, 25 Dec: "an alternative to the cone that is more faithful to the female body,
 * whilst remaining cheap to process"). A thigh's bone does not run through the middle of the thigh: a tube round it, wide enough for the seat behind, stood 3 to 5 cm off the
 * hips at the sides. So each tube is set round the middle of the flesh, by cutting the skin across at eight places, and is as cheap as before. legs: changed to these.
 * -> the hips and seat, in place of an ellipsoid: { cy, z0, dz, rows, A, r }, how far out the skin is from the upright line through (0, cy), at each height and each of A
 * ways round (from her left by her back), where it goes with the pelvis; nought where it goes with a thigh.
 */
function figure(mesh, P, BV, b, J, dom, legs, cy, z0, z1) {
  const I = mesh.fitIndex ?? mesh.index, own = new Uint8Array(BV), torso = new Float32Array(BV), LT = 1, RT = 2, LC = 3, RC = 4, HIP = 5, of = new Map([[b.lthigh, LT], [b.rthigh, RT], [b.lcalf, LC], [b.rcalf, RC], [b.pelvis, HIP], [b.spine, HIP]]);
  for (let v = 0; v < BV; v++) { own[v] = of.get(dom(v)) ?? 0; let w = 0, all = 0; for (let k = 0; k < 4; k++) { const q = (mesh.weights[v] >> (8 * k)) & 255, o = of.get((mesh.boneIdx[v] >> (8 * k)) & 255); all += q; if (o === HIP) w += q; } torso[v] = all ? w / all : 0; }
  // the skin's triangles that are any of these parts', and their cuts by a plane (n . p = d): f(p, q, the pelvis's share at each)
  const tris = []; for (let t = 0; t + 2 < I.length; t += 3) if (I[t] < BV && I[t + 1] < BV && I[t + 2] < BV && own[I[t]] && own[I[t + 1]] && own[I[t + 2]]) tris.push(t);
  const cut = (n, d, only, f) => {
    for (const t of tris) {
      const v = [I[t], I[t + 1], I[t + 2]]; if (only && !v.some((q) => own[q] === only)) continue;
      const h = v.map((q) => P[3 * q] * n[0] + P[3 * q + 1] * n[1] + P[3 * q + 2] * n[2] - d); if ((h[0] > 0) === (h[1] > 0) && (h[1] > 0) === (h[2] > 0)) continue;
      const E = []; for (let k = 0; k < 3; k++) { const m = (k + 1) % 3; if ((h[k] > 0) !== (h[m] > 0)) { const u = h[k] / (h[k] - h[m]); E.push([0, 1, 2].map((a) => P[3 * v[k] + a] * (1 - u) + P[3 * v[m] + a] * u), torso[v[k]] * (1 - u) + torso[v[m]] * u); } }
      f(E[0], E[2], E[1], E[3]);
    }
  };
  for (const [s, th, ca] of [['l', LT, LC], ['r', RT, RC]]) for (const [key, who] of [['thigh', th], ['calf', ca]]) {
    const L = legs[`${s}${key}`], e = L.b.map((v, k) => v - L.a[k]), l = Math.hypot(...e), n = e.map((v) => v / l), o = Math.abs(n[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0];
    const dt = o[0] * n[0] + o[1] * n[1], u = o.map((v, k) => v - dt * n[k]), ul = Math.hypot(...u); for (let k = 0; k < 3; k++) u[k] /= ul; const w = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
    const rows = []; for (let i = 0; i < 8; i++) {
      const t = (key === 'thigh' ? 0.1 : 0.02) + 0.8 * i / 7, c = L.a.map((v, k) => v + e[k] * t), pts = [];
      cut(n, n[0] * c[0] + n[1] * c[1] + n[2] * c[2], who, (p) => { const q = p.map((v, k) => v - c[k]), x = q[0] * u[0] + q[1] * u[1] + q[2] * u[2], y = q[0] * w[0] + q[1] * w[1] + q[2] * w[2]; if (Math.hypot(x, y) < 0.2) pts.push([x, y]); });
      const X = pts.map((p) => p[0]), Y = pts.map((p) => p[1]); if (pts.length < 8) continue;
      const mx = (Math.min(...X) + Math.max(...X)) / 2, my = (Math.min(...Y) + Math.max(...Y)) / 2, far = pts.map((p) => Math.hypot(p[0] - mx, p[1] - my)).sort((p, q) => p - q);
      rows.push([t, mx, my, far[Math.floor(0.9 * (far.length - 1))]]);
    }
    if (rows.length < 4) continue;
    // (a straight line through each along the leg; and as thick as nine in ten of the cuts are)
    const N = rows.length, mt = rows.reduce((q, p) => q + p[0], 0) / N, vt = rows.reduce((q, p) => q + (p[0] - mt) ** 2, 0), line = (k) => { const m = rows.reduce((q, p) => q + p[k], 0) / N, g = rows.reduce((q, p) => q + (p[0] - mt) * (p[k] - m), 0) / vt; return [m - g * mt, m - g * mt + g]; };
    const X = line(1), Y = line(2), R = line(3), over = Math.max(0, ...rows.map((p) => p[3] - R[0] - (R[1] - R[0]) * p[0])); const put = (p, k) => p.map((v, a) => v + X[k] * u[a] + Y[k] * w[a]);
    legs[`${s}${key}`] = { a: put(L.a, 0), b: put(L.b, 1), ra: R[0] + over, rb: Math.max(0.03, R[1] + over) };
  }
  const A = 48, dz = 0.015, rows = Math.ceil((z1 - z0) / dz) + 1, r = new Float32Array(A * rows);
  for (let i = 0; i < rows; i++) cut([0, 0, 1], z0 + i * dz, 0, (p, q, wp, wq) => {
    const n = 1 + Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 0.004);
    for (let k = 0; k <= n; k++) { const t = k / n; if (wp * (1 - t) + wq * t < 0.45) continue; const x = p[0] * (1 - t) + q[0] * t, y = p[1] * (1 - t) + q[1] * t - cy, g = ((Math.round(Math.atan2(y, x) / (2 * Math.PI) * A) % A) + A) % A, d = Math.hypot(x, y); if (d < 0.35 && d > r[i * A + g]) r[i * A + g] = d; }
  });
  return { cy, z0, dz, rows, A, r };
}

/** The bones' frames part of the way (u) from standing straight on these hips to F, each limb turned, not blended: from standing to a deep squat a thigh turns so far that its matrix, blended, shrinks to nothing on the way. */
function bending(F, J, u) {
  const quat = (M) => {
    const l = Math.hypot(M[0], M[1], M[2]), m = (r, c) => M[4 * c + r] / l, t = m(0, 0) + m(1, 1) + m(2, 2);
    if (t > 0) { const s = 2 * Math.sqrt(t + 1); return [(m(2, 1) - m(1, 2)) / s, (m(0, 2) - m(2, 0)) / s, (m(1, 0) - m(0, 1)) / s, s / 4]; }
    const i = m(0, 0) > m(1, 1) && m(0, 0) > m(2, 2) ? 0 : m(1, 1) > m(2, 2) ? 1 : 2, j = (i + 1) % 3, k = (i + 2) % 3, s = 2 * Math.sqrt(Math.max(1e-12, 1 + m(i, i) - m(j, j) - m(k, k))), q = [0, 0, 0, (m(k, j) - m(j, k)) / s]; q[i] = s / 4; q[j] = (m(j, i) + m(i, j)) / s; q[k] = (m(k, i) + m(i, k)) / s; return q;
  };
  const at = (M, p) => [0, 1, 2].map((a) => M[a] * p[0] + M[4 + a] * p[1] + M[8 + a] * p[2] + M[12 + a]), h = quat(F.head), G = { ...F };
  // turned from the hips' way to its own, with its joint p at q
  const turned = (M, p, q) => {
    const b = quat(M); let d = h.reduce((s, v, i) => s + v * b[i], 0); if (d < 0) { d = -d; for (let i = 0; i < 4; i++) b[i] = -b[i]; }
    const w = Math.acos(Math.min(1, d)), s = Math.sin(w), f = s < 1e-4 ? [1 - u, u] : [Math.sin((1 - u) * w) / s, Math.sin(u * w) / s], [x, y, z, r] = h.map((v, i) => f[0] * v + f[1] * b[i]), l = Math.hypot(M[0], M[1], M[2]);
    const O = Float64Array.of(1 - 2 * (y * y + z * z), 2 * (x * y + z * r), 2 * (x * z - y * r), 0, 2 * (x * y - z * r), 1 - 2 * (x * x + z * z), 2 * (y * z + x * r), 0, 2 * (x * z + y * r), 2 * (y * z - x * r), 1 - 2 * (x * x + y * y), 0, 0, 0, 0, 1).map((v, i) => (i < 12 ? v * l : v)), o = at(O, p); for (let a = 0; a < 3; a++) O[12 + a] = q[a] - o[a]; return O;
  };
  for (const s of ['l', 'r']) {
    G[`${s}thigh`] = turned(F[`${s}thigh`], J[`${s}thigh`], at(F.head, J[`${s}thigh`])); G[`${s}calf`] = turned(F[`${s}calf`], J[`${s}calf`], at(G[`${s}thigh`], J[`${s}calf`]));
    if (F[`${s}foot`]) G[`${s}foot`] = turned(F[`${s}foot`], J[`${s}foot`], at(G[`${s}calf`], J[`${s}foot`]));
    G[`${s}hand`] = F.head;   // (out of the way)
  }
  return G;
}

/** The shoes, for the sheet: from the ankle to the toes, turning with the foot (in a deep bend a gown to the ground lies over them, and they came through it). */
function shoes({ b, J }) {
  return ['l', 'r'].filter((s) => b[`${s}toe`] >= 0).map((s) => { const a = J(b[`${s}foot`]), t = J(b[`${s}toe`]); return { shape: 'frustum', shoe: true, frame: `${s}foot`, a: [a[0], a[1], 0.05], b: [t[0] + (t[0] - a[0]) * 0.3, t[1] - 0.04, 0.035], ra: 0.045 + MARGIN, rb: 0.04 + MARGIN }; });
}

/** Colliders in rest space, in the bones' frames (as js/hair-sim.js resolve). */
function bodyColliders(fit, feet = false) {
  const { b, J, zh, cy, rh } = fit, m = MARGIN, lerp = (p, q, t) => p.map((x, i) => x + (q[i] - x) * t);
  const out = [];
  for (const s of ['l', 'r']) {
    // (each as thick as the figure's own leg, measured, plus the cloth's clearance)
    const T = fit.legs[`${s}thigh`], C = fit.legs[`${s}calf`];
    out.push({ shape: 'frustum', thigh: true, frame: `${s}thigh`, a: T.a, b: T.b, ra: T.ra + m, rb: T.rb + m });
    out.push({ shape: 'frustum', frame: `${s}calf`, a: C.a, b: lerp(C.a, C.b, 0.9), ra: C.ra + m, rb: C.rb + m });
  }
  const rx = Math.max(...rh) - 0.02;
  // the hands (they rest on the hips in some clips, and went through)
  for (const s of ['l', 'r']) { const h = J(b[`${s}hand`]), sx = s === 'l' ? 1 : -1; out.push({ shape: 'ellipsoid', frame: `${s}hand`, centre: [h[0] + sx * 0.05, h[1], h[2]], radii: [0.075, 0.06, 0.06] }); }
  // the heels, for a gown to the floor (feet: the medieval lady's; her shoe's heel showed through the hem behind her,
  // Dave 11 Dec): round each heel, behind the ankle, in the calf's frame (the sims have no foot frame; the ankle
  // bends little walking). Off for the other skirts, so the park's dancers are as they were.
  if (feet) for (const s of ['l', 'r']) { const a = J(b[`${s}foot`]); out.push({ shape: 'ellipsoid', frame: `${s}calf`, centre: [a[0], a[1] + 0.025, Math.max(0.045, a[2] - 0.03)], radii: [0.06, 0.075, 0.065] }); }
  // between the legs (world space, moved each step: SkirtSim.legGap): the cloth spans the gap instead of
  // wrapping each leg like trousers
  out.push({ shape: 'frustum', frame: 'world', gap: 0, a: [0, 0, 0], b: [0, -1, 0], ra: 0.01, rb: 0.01 });
  out.push({ shape: 'frustum', frame: 'world', gap: 1, a: [0, 0, 0], b: [0, -1, 0], ra: 0.01, rb: 0.01 });
  // the hips and seat
  if (fit.hips) out.push({ shape: 'figure', frame: 'head', centre: [0, cy, fit.hips.z0 + fit.hips.dz * (fit.hips.rows - 1) / 2], hips: { ...fit.hips, r: fit.hips.r.map((v) => (v ? v + m : 0)) } });
  else out.push({ shape: 'ellipsoid', frame: 'head', centre: [0, cy, zh - 0.03], radii: [rx, rx * 0.75, 0.09] });
  return out;
}

/**
 * Before the legs, never behind them (Dave, 24 Dec, of the alewife bending down: "first by revealing the woman's legs and then by leaving the
 * skirt and apron in a bad state all messed up"). Pushed out of a leg the nearest way, the front of a skirt came out behind a knee that
 * rose quickly, and stayed there. So each part of the legs, and the gap between them, has a front, its bone's own (up, for a raised thigh),
 * and cloth of the skirt's front that is in it or behind it goes to that side.
 * limbs: each its parts from the hip down, { a: its upper end, e: from there to its lower, l2: that squared, u: its front, square to it (unit), or null,
 * ra, rb, flat: no further out than this (the gap is as wide as the knees are apart, not as deep), w: 0-1, how far forward it is }. x at k: moved by at most `most`. -> whether it was.
 */
const BEHIND = 0.6;          // how far behind a leg its front's cloth is still fetched back from (m)
const SLANT = 0.8, SLANTED = Math.hypot(1, SLANT), SPAN = 0.25;   // (SPAN: as far from the leg's side as that, m)
const ORDER = 0.012;   // (neighbouring chains of the front, no nearer across than this, m)
const FETCH = 0.03;          // how fast (m, per 1/120 s step)
export function before(x, k, limbs, most, down = 0) {
  let did = false; limbs.judged = 0;   // (judged: the limbs, a bit each, that this rule had something to say about; the others' own colliders do it)
  for (let n = 0; n < limbs.length; n++) {
    const caps = limbs[n];
    // (by the part of the limb it is nearest: what hangs before the shins is not behind a thigh raised above it)
    let C = null, S = 0, near = Infinity;
    for (const c of caps) {
      const { a, e, l2 } = c, t = ((x[k] - a[0]) * e[0] + (x[k + 1] - a[1]) * e[1] + (x[k + 2] - a[2]) * e[2]) / l2, s = Math.max(0, Math.min(1, t));
      const d = Math.hypot(x[k] - a[0] - s * e[0], x[k + 1] - a[1] - s * e[1], x[k + 2] - a[2] - s * e[2]) - Math.min(c.flat, c.ra + s * (c.rb - c.ra)); if (d < near) { near = d; C = c; S = t; }
    }
    // (down: how far down the cloth from the hips the point is. What is past the knee hangs before the shin: under a raised thigh is
    // where it belongs, and fetched over the thigh from there the hem climbed into the lap)
    if (C === caps[0] && caps[1] && S > 0 && down * down > C.l2) {
      const { a, e, u } = C; let f = 0; if (u) for (let n = 0; n < 3; n++) f += (x[k + n] - a[n] - S * e[n]) * u[n];
      if (f < 0) { C = caps[1]; S = ((x[k] - C.a[0]) * C.e[0] + (x[k + 1] - C.a[1]) * C.e[1] + (x[k + 2] - C.a[2]) * C.e[2]) / C.l2; }
    }
    // (over the end of the knee: out from the joint)
    if (caps[1] && caps[0].u && ((C === caps[0] && S > 1) || (C === caps[1] && S < 0))) {
      const j = caps[1].a, r = Math.min(C.flat, caps[1].ra), q = [x[k] - j[0], x[k + 1] - j[1], x[k + 2] - j[2]], l = Math.hypot(...q); limbs.judged |= 1 << n;
      if (l < r && l > 1e-6) { const m = Math.min(r - l, most) / l; x[k] += q[0] * m; x[k + 1] += q[1] * m; x[k + 2] += q[2] * m; did = true; }
      continue;
    }
    if (!C || S < 0 || S > 1 || !C.u) continue;
    limbs.judged |= 1 << n;
    const { a, e, u, ra, rb } = C, r = ra + S * (rb - ra), qx = x[k] - a[0] - S * e[0], qy = x[k + 1] - a[1] - S * e[1], qz = x[k + 2] - a[2] - S * e[2], f = qx * u[0] + qy * u[1] + qz * u[2]; if (f > r || f < -BEHIND) continue;
    // (beside a leg that is forward, cloth goes slanting back from it, SLANT to 1, and does not cling round it like trousers)
    const side = Math.sqrt(Math.max(0, qx * qx + qy * qy + qz * qz - f * f)), w = C.w; if (side >= r + SPAN * w) continue;
    const round = side < r ? Math.sqrt(r * r - side * side) : f, slant = side > r * SLANT / SLANTED ? r * SLANTED - SLANT * side : round;
    const up = Math.min(C.flat, round + Math.max(0, slant - round) * w) - f; if (up <= 0) continue;
    const m = Math.min(up, most); x[k] += u[0] * m; x[k + 1] += u[1] * m; x[k + 2] += u[2] * m; did = true;
  }
  return did;
}
/** A bone's own front (its matrix M; the front is -y in the rest pose), square to the line from a to b. */
function frontOf(M, a, b) {
  const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l2 = e[0] ** 2 + e[1] ** 2 + e[2] ** 2, v = [-M[4], -M[5], -M[6]], d = (v[0] * e[0] + v[1] * e[1] + v[2] * e[2]) / l2;
  const u = v.map((q, i) => q - d * e[i]), l = Math.hypot(...u) || 1; return u.map((q) => q / l);
}

/**
 * A body's triangles (its index) less the legs that a gown to the ground covers: they push the cloth out as before, and can never be
 * seen through it (Dave, 24 Dec: "Her knee should always be hidden when it pushes the skirt out", "limit rendering of the legs to the
 * ankles and feet"). From below the hips to a hand's breadth above the ankle. null: nothing to leave out.
 */
const CUT = 0.08;
export function underGown(mesh) {
  const bones = mesh.skeleton.bones, at = (re) => { const i = bones.findIndex((b) => re.test(b.name)); return i < 0 ? null : invert(bones[i].boneInverse)[14]; };
  const hip = at(/ Pelvis$/), ankle = at(/ L Foot$/); if (hip === null || ankle === null) return null;
  const leg = bones.map((b) => /^Bip01 [LR] (Thigh|Calf)$/.test(b.name)), top = hip - 0.08, low = ankle + CUT, P = mesh.fitPosition ?? mesh.position, BV = mesh.baseV ?? mesh.V, I = mesh.index.slice();
  const in_ = (v) => { if (v >= BV || P[3 * v + 2] > top || P[3 * v + 2] < low) return false; let w = 0; for (let k = 0; k < 32; k += 8) if (leg[(mesh.boneIdx[v] >> k) & 255]) w += (mesh.weights[v] >> k) & 255; return w > 127; };
  let n = 0; for (let t = 0; t < I.length; t += 3) if (in_(I[t]) && in_(I[t + 1]) && in_(I[t + 2])) { I[t + 1] = I[t + 2] = I[t]; n++; }
  return n ? I : null;
}

/** How the skirt's picture lies on the cloth: its top's height, and how far down the cloth (m) a height v (0-1) in it is (its first row of cells, waist to hips, is longer). */
export function skirtPattern(mesh, { length = 0.6, close = false, hang = 0, ease } = {}) {
  const f = fitBody(mesh, 24, { length, close, hang, ...(ease !== undefined && { ease }) }), P = 8, s1 = Math.hypot(f.zw - f.zh, Math.max(...f.rh) - Math.max(...f.rw)), seg = (length - s1) / (P - 2);
  return { top: f.zw, down: (v) => { const r = v * (P - 1); return r < 1 ? r * s1 : s1 + (r - 1) * seg; } };
}

/** Rest chains (rest space): G chains x P points x 4 (xyz, t), and per row the pattern's circumference. */
// flareSide: the flare at the sides, blending to flare at the front and back (the nun's habit widens more across
// than front to back, her pictures and TripoSG's shape of her, Dave 13 Dec: "Yes, reshape them"); off unless given
function restChains(fit, N, P, theta, flare = 0.17, flareSide) {   // flare: ~10 degrees out from the hips at rest
  const { zw, zh, cy, rw, rh, length } = fit, rest = new Float32Array(N * P * 4);
  const s1 = Math.hypot(zw - zh, Math.max(...rh) - Math.max(...rw)), seg = (length - s1) / (P - 2);
  for (let g = 0; g < N; g++) {
    const ph = (2 * Math.PI * g) / N, c = Math.cos(ph), s = Math.sin(ph);
    const put = (i, r, z) => rest.set([r * c, cy + r * s, z, i / (P - 1)], 4 * (g * P + i));
    put(0, rw[g], zw); put(1, rh[g], zh);
    const fl = flareSide === undefined ? flare : flare + (flareSide - flare) * c * c;
    for (let i = 2; i < P; i++) { const d = (i - 1) * seg; put(i, rh[g] + d * Math.sin(fl), zh - d * Math.cos(fl)); }
  }
  // the pattern: the waist and hip rings as fitted, then growing by theta per metre of cloth below the hips
  const ring = (i) => { let L = 0; for (let g = 0; g < N; g++) { const a = 4 * (g * P + i), q = 4 * (((g + 1) % N) * P + i); L += Math.hypot(rest[q] - rest[a], rest[q + 1] - rest[a + 1]); } return L; };
  const C = Float64Array.from({ length: P }, (_, i) => (i < 2 ? ring(i) : ring(1) + theta * (i - 1) * seg));
  return { rest, C, seg };
}

/** The Verlet skirt: HairSim's steps with ring constraints between the chains and a floor. */
class SkirtSim extends HairSim {
  constructor(rest, N, P, opts, colliders, ringMax, ringMin) {
    super(rest, N, P, opts, colliders);
    this.skip.fill(0);   // (the held rows never collide; the free ones always do)
    this.ringMax = ringMax; this.ringMin = ringMin; this.dAll = new Float32Array(N * P * 3);
    this.gaps = this.colliders.filter((C) => C.gap !== undefined); this.joints = opts.joints;
    this.front = Uint8Array.from({ length: N }, (_, g) => (rest[4 * (g * P + 1) + 1] < (opts.cy ?? 0) - 0.03 ? 1 : 0));   // chains on the front half (rest space: the front is -y)
    this.ring = opts.ring; this.collideOn = opts.collide; this.iters = opts.iters || 2; this.floorY = -Infinity; this.seatY = -Infinity;
  }
  /** The colliders between the legs: crotch to the knees' middle, on to the ankles' middle, as wide as
   *  the gap between the legs there (less the legs' own radii). */
  legGap(F) {
    const J = this.joints, at = (M, p) => [0, 1, 2].map((a) => M[a] * p[0] + M[4 + a] * p[1] + M[8 + a] * p[2] + M[12 + a]);
    const hipL = at(F.lthigh, J.lthigh), hipR = at(F.rthigh, J.rthigh), kL = at(F.lcalf, J.lcalf), kR = at(F.rcalf, J.rcalf), aL = at(F.lcalf, J.lfoot), aR = at(F.rcalf, J.rfoot);
    const mid = (p, q) => p.map((x, i) => (x + q[i]) / 2), dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    const crotch = mid(hipL, hipR); crotch[1] -= 0.1;
    const rk = Math.max(0.01, dist(kL, kR) / 2 - 0.05 + MARGIN), ra = Math.max(0.01, dist(aL, aR) / 2 - 0.035 + MARGIN);
    const [g0, g1] = this.gaps;
    g0.a = crotch; g0.b = mid(kL, kR); g0.ra = 0.03; g0.rb = rk;
    g1.a = g0.b; g1.b = mid(aL, aR); g1.ra = rk; g1.rb = ra;
  }
  /** The legs and the gap between them, each with its front (before, above); a shin that lies along the ground has none. */
  fronts(F, more = 0) {   // more: so much thicker than the colliders are (m)
    const w = (M, p) => [0, 1, 2].map((a) => M[a] * p[0] + M[4 + a] * p[1] + M[8 + a] * p[2] + M[12 + a]), U = {}, limbs = { l: [], r: [], gap: [] };
    const part = (C, a, b, u) => { const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; return { a, e, l2: Math.max(1e-6, e[0] ** 2 + e[1] ** 2 + e[2] ** 2), u: u && u[1] > -0.85 ? u : null, ra: C.ra + more, rb: C.rb + more, flat: C.gap === undefined ? Infinity : 0.08 + more, w: 0 }; };
    for (const C of this.colliders) if (C.shape === 'frustum' && C.frame !== 'world') { const M = F[C.frame], a = w(M, C.a), b = w(M, C.b); limbs[C.frame[0]].push(part(C, a, b, U[C.frame] = frontOf(M, a, b))); }
    // (how far a knee or an ankle is before where it is at rest, by the hips)
    const H = F.head, fl = Math.hypot(H[4], H[6]) || 1, fwd = [-H[4] / fl, -H[6] / fl];
    for (const s of ['l', 'r']) { const by = (j) => { const p = w(F[`${s}calf`], this.joints[j]), q = w(H, this.joints[j]); return Math.max(0, Math.min(1, ((p[0] - q[0]) * fwd[0] + (p[2] - q[2]) * fwd[1] - 0.05) / 0.15)); }, k = by(`${s}calf`); limbs[s][0].w = k; limbs[s][1].w = Math.max(k, by(`${s}foot`)); }
    this.gaps.forEach((C, n) => {
      const l = U[n ? 'lcalf' : 'lthigh'], r = U[n ? 'rcalf' : 'rthigh'], q = part(C, C.a, C.b, null); let u = l.map((v, i) => v + r[i]);
      const d = (u[0] * q.e[0] + u[1] * q.e[1] + u[2] * q.e[2]) / q.l2; u = u.map((v, i) => v - d * q.e[i]); const m = Math.hypot(...u); if (m > 0.3 && u[1] / m > -0.85) q.u = u.map((v) => v / m); limbs.gap.push(q);
    });
    return [limbs.l, limbs.r, limbs.gap];
  }
  /** Each collider's bounding sphere in world space this step (cx, cy, cz, r^2), so a point far from it
   *  skips the transform into its frame (most pairs: the sim 0.67 -> 0.27 ms a frame for one skirt, M2). */
  bounds(F) {
    const C = this.colliders, B = (this.B ??= new Float64Array(4 * C.length));
    C.forEach((c, i) => {
      const M = c.frame === 'world' ? null : F[c.frame] || F.head;
      let p, r;
      if (c.shape === 'ellipsoid') { p = c.centre; r = Math.max(...c.radii); }
      else { p = [0, 1, 2].map((a) => (c.a[a] + c.b[a]) / 2); r = Math.hypot(c.b[0] - c.a[0], c.b[1] - c.a[1], c.b[2] - c.a[2]) / 2 + Math.max(c.ra, c.rb); }
      if (M) p = [0, 1, 2].map((a) => M[a] * p[0] + M[4 + a] * p[1] + M[8 + a] * p[2] + M[12 + a]);
      B[4 * i] = p[0]; B[4 * i + 1] = p[1]; B[4 * i + 2] = p[2]; B[4 * i + 3] = (r + 0.01) ** 2;
    });
  }
  /** As HairSim.collide, for the colliders whose bounding sphere holds the point. */
  collide(k, F, friction = 0) {
    const g = Math.floor(k / (4 * this.P)), ahead = this.ahead && !this.seated && this.front[g], X = this.x, a0 = X[k], a1 = X[k + 1], a2 = X[k + 2], held = ahead && before(this.x, k, this.ahead, FETCH, ((k / 4) % this.P - 1) * this.len[2]);
    // (moved, not thrown; and what way it had along the leg it keeps, so that it slides off: stopped dead, a hem once folded into the lap stayed there)
    if (held) {
      const d = [X[k] - a0, X[k + 1] - a1, X[k + 2] - a2], xp = this.xp, v = [a0 - xp[k], a1 - xp[k + 1], a2 - xp[k + 2]], s = (v[0] * d[0] + v[1] * d[1] + v[2] * d[2]) / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2 || 1);
      for (let a = 0; a < 3; a++) xp[k + a] = X[k + a] - (v[a] - s * d[a]);
    }
    const x = this.x, B = this.B, all = this.colliders, keep = this.colliders;
    let near = null;
    for (let c = 0; c < all.length; c++) { const dx = x[k] - B[4 * c], dy = x[k + 1] - B[4 * c + 1], dz = x[k + 2] - B[4 * c + 2]; if (dx * dx + dy * dy + dz * dz < B[4 * c + 3]) (near ??= []).push(all[c]); }
    if (near && this.bent > 0) near = near.filter((C) => !/hand/.test(C.frame));   // (bending, a hand reaching past the knees had hooked the cloth and carried it off)
    if (near && ahead) near = near.filter((C) => C.shape !== 'frustum' || !(this.ahead.judged & (C.gap !== undefined ? 4 : C.frame[0] === 'l' ? 1 : 2)));   // (the nearest way out of a leg may be the wrong one)
    if (!near?.length) return 0;
    // seated: a front chain inside a thigh goes over it, not under (the thighs rise through the hanging
    // cloth as she sits, and pushed out the nearest way it ended under them, the lap bare)
    if (this.seated && this.front[Math.floor(k / (4 * this.P))]) {
      for (const C of near) if (C.thigh && this.lap(k, C, F)) near = near.filter((c) => c !== C);
      if (!near.length) return 0;
    }
    // (the skip flags are all 0 for a skirt, so they hold for any subset)
    this.colliders = near;
    try { return super.collide(k, F, friction); } finally { this.colliders = keep; }
  }
  /** Seated: each front chain laid along the top of its thigh, out to the knee (pulled there a little
   *  each step), and free past it. Without this the cloth stayed bunched at the thighs' roots. */
  lapPull(F) {
    const J = this.joints, { G: N, P, x, rest } = this, at = (M, p) => [0, 1, 2].map((a) => M[a] * p[0] + M[4 + a] * p[1] + M[8 + a] * p[2] + M[12 + a]);
    const leg = (s) => { const h = at(F[`${s}thigh`], J[`${s}thigh`]), k = at(F[`${s}calf`], J[`${s}calf`]), e = [k[0] - h[0], k[1] - h[1], k[2] - h[2]], L = Math.hypot(...e); return { e: e.map((v) => v / L), L }; };
    const Lg = leg('l'), Rg = leg('r'), seg = this.len[2];
    // (not on a seat, bending or squatting: the more, the more a thigh is raised, from 30 to 50 degrees; nothing as someone walks)
    const bent = (l) => Math.max(0, Math.min(1, (l.e[1] + 0.86) / 0.2)) * (-l.e[0] * F.head[4] - l.e[2] * F.head[6] > 0 ? 1 : 0), free = !this.seated, bl = free ? bent(Lg) : 1, br = free ? bent(Rg) : 1;
    if (free) { this.bent = Math.max(bl, br); if (!this.bent) return; }
    for (let g = 0; g < N; g++) {
      if (!this.front[g]) continue;
      const rx = rest[4 * (g * P + 1)], wl = Math.min(1, Math.max(0, 0.5 + rx / 0.06));   // +x: her left
      const e = [0, 1, 2].map((a) => wl * Lg.e[a] + (1 - wl) * Rg.e[a]), L = wl * Lg.L + (1 - wl) * Rg.L;
      if (!free && e[1] < -0.7) continue;   // thighs still mostly down
      const pull = free ? 0.2 * (wl * bl + (1 - wl) * br) : 0.2; if (!pull) continue;
      const h = 4 * (g * P + 1);
      for (let i = 2; i < P; i++) {
        const d = (i - 1) * seg, k = 4 * (g * P + i);
        // (bending: what is past the knee hangs down from it, less firmly)
        if (free && d > L) { for (let a = 0; a < 3; a++) x[k + a] += 0.4 * pull * (x[h + a] + e[a] * L - (a === 1 ? d - L : 0) - x[k + a]); continue; }
        if (d > L - 0.03) { if (free) continue; break; }
        for (let a = 0; a < 3; a++) x[k + a] += pull * (x[h + a] + e[a] * d + (a === 1 ? 0.03 : 0) - x[k + a]);
      }
    }
  }
  /** Point k inside thigh C (seated): put it on the thigh's upper side. -> whether it was inside. */
  lap(k, C, F) {
    const M = F[C.frame], x = this.x, w = (p) => [0, 1, 2].map((a) => M[a] * p[0] + M[4 + a] * p[1] + M[8 + a] * p[2] + M[12 + a]);
    const A = w(C.a), Bv = w(C.b), e = [Bv[0] - A[0], Bv[1] - A[1], Bv[2] - A[2]], L2 = e[0] * e[0] + e[1] * e[1] + e[2] * e[2];
    const s = Math.max(0, Math.min(1, ((x[k] - A[0]) * e[0] + (x[k + 1] - A[1]) * e[1] + (x[k + 2] - A[2]) * e[2]) / L2)), r = C.ra + s * (C.rb - C.ra);
    const q = [A[0] + s * e[0], A[1] + s * e[1], A[2] + s * e[2]], d = [x[k] - q[0], x[k + 1] - q[1], x[k + 2] - q[2]];
    if (d[0] * d[0] + d[1] * d[1] + d[2] * d[2] >= r * r) return false;
    const u = [-e[0] * e[1] / L2, 1 - e[1] * e[1] / L2, -e[2] * e[1] / L2], ul = Math.hypot(...u);   // up, square to the thigh
    if (ul < 0.5) return false;   // the thigh more upright than across: as usual
    const along = d[0] * u[0] + d[1] * u[1] + d[2] * u[2];   // keep its sideways offset, lift it onto the top
    const side = [d[0] - along * u[0] / (ul * ul), d[1] - along * u[1] / (ul * ul), d[2] - along * u[2] / (ul * ul)], sl = Math.hypot(...side);
    const h = Math.sqrt(Math.max(0, r * r - sl * sl)) / ul;
    for (let a = 0; a < 3; a++) { x[k + a] = q[a] + side[a] + u[a] * h; this.xp[k + a] = x[k + a]; }
    return true;
  }
  /**
   * How its wearer has moved in this step, for `damp` (per second): the middle of the hip ring (x, z, and by dx, dy, dz) and the turn w
   * about the vertical. The cloth's speed is damped towards that, not towards rest: it calms the cloth without its trailing behind a
   * walk, as if in thick air, or resisting a spin.
   */
  #carried(F) {
    const { G: N, P, target } = this, M = F.head, c = [0, 0, 0]; for (let g = 0; g < N; g++) for (let a = 0; a < 3; a++) c[a] += target[4 * (g * P + 1) + a] / N;
    const yaw = Math.atan2(-M[2], M[0]), was = this.carry; this.carry = [...c, yaw];
    if (!was || Math.hypot(c[0] - was[0], c[1] - was[1], c[2] - was[2]) > 0.1) return null;   // (put somewhere else)
    const w = yaw - was[3]; return { x: was[0], z: was[2], dx: c[0] - was[0], dy: c[1] - was[1], dz: c[2] - was[2], w: Math.atan2(Math.sin(w), Math.cos(w)) };
  }
  step(F) {
    this.x0.set(this.x);
    const { G: N, P, rest, x, xp, target, len, dAll: d, ringMax, ringMin } = this, o = this.o, gdt = o.gravity * o.dt * o.dt, mm = o.maxMove;
    for (let k = 0; k < N * P; k++) { const M = k % P ? F.head : F.waist, rx = rest[4 * k], ry = rest[4 * k + 1], rz = rest[4 * k + 2]; target[4 * k] = M[0] * rx + M[4] * ry + M[8] * rz + M[12]; target[4 * k + 1] = M[1] * rx + M[5] * ry + M[9] * rz + M[13]; target[4 * k + 2] = M[2] * rx + M[6] * ry + M[10] * rz + M[14]; }
    // (cloth hangs straight down from the hips however they tilt; its shape held to them, it swung out and back as someone bent; Dave, 24 Dec:
    // "The skirt fabric tries to be as vertical as possible, but is pushed out in front by the knees")
    if (this.damp && !this.seated) {
      const M = F.head, n = Math.hypot(M[4], M[6]) || 1, bx = M[4] / n, bz = M[6] / n;   // (her back, level; her left is back x up)
      for (let g = 0; g < N; g++) { const h = g * P + 1; for (let i = 2; i < P; i++) { const k = h + i - 1, dx = rest[4 * k] - rest[4 * h], dy = rest[4 * k + 1] - rest[4 * h + 1]; target[4 * k] = target[4 * h] - dx * bz + dy * bx; target[4 * k + 1] = target[4 * h + 1] + rest[4 * k + 2] - rest[4 * h + 2]; target[4 * k + 2] = target[4 * h + 2] + dx * bx + dy * bz; } }
    }
    // (by a seat, the cloth comes to rest as its wearer does: pressed between the legs and the seat it twitched on)
    // (the hips of someone seated sway up to 0.2 m/s as they talk: that is still; sitting down and getting up go at 0.5 and more)
    const hp = this.hip, seats = this.seats ? seatFrames(this.seats, F.head, this.hipJ) : null, sat = !!seats?.some((q) => q.sat);
    const go = seats && hp ? Math.hypot(F.head[12] - hp[0], F.head[13] - hp[1], F.head[14] - hp[2]) / o.dt : 1, stir = Math.max(0, Math.min(1, sat ? (go - 0.25) / 0.25 : go / 0.15)), c0 = this.calm ?? 1;
    this.calm = seats ? c0 + (stir - c0) * (stir > c0 ? 0.2 : 0.02) : 1;
    const damping = o.damping - 0.15 * (1 - this.calm);
    const go1 = this.damp ? this.#carried(F) : null, drag = go1 ? 1 - Math.exp(-this.damp * o.dt) : 0;
    for (let g = 0; g < N; g++) for (let i = 0; i < P; i++) {
      const k = 4 * (g * P + i);
      if (go1 && i) {                                  // (what it moves besides its wearer dies away: xp moved, so the next speed is the less)
        const rx = x[k] - go1.x, rz = x[k + 2] - go1.z, c = [go1.dx + go1.w * rz, go1.dy, go1.dz - go1.w * rx];
        for (let a = 0; a < 3; a++) xp[k + a] += drag * (x[k + a] - xp[k + a] - c[a]);
      }
      if (i < 1) { for (let a = 0; a < 3; a++) { xp[k + a] = x[k + a]; x[k + a] = target[k + a]; } continue; }
      // (the hip ring: pulled hard to its place on the pelvis, but free, so a thigh swinging forward pushes it
      // instead of passing through it; Dave, 5 Dec: "the dancer's legs should not show through the skirt")
      const t = i / (P - 1), stiff = i === 1 ? HIP_STIFF : o.stiffRoot * (1 - t) ** 2 + o.stiffTip;
      for (let a = 0; a < 3; a++) {
        let v = (x[k + a] - xp[k + a]) * damping + (a === 1 ? gdt : 0);
        v = Math.max(-mm, Math.min(mm, v));
        xp[k + a] = x[k + a]; x[k + a] += v + stiff * (target[k + a] - x[k + a] - v);
      }
    }
    if (this.gaps.length && this.joints) this.legGap(F);
    this.bent = 0; if ((this.seated || this.damp) && this.joints) this.lapPull(F);
    this.ahead = this.damp && this.gaps.length && this.joints ? this.fronts(F) : null;   // (the medieval clothes: the park's dancers are as they were)
    this.bounds(F);
    d.fill(0);
    for (let it = 0; it < this.iters; it++) {
      // ring: neighbouring chains no further apart than the cloth between them, nor closer than a third
      // of their rest spacing (both points move)
      if (this.ring) for (let i = 1; i < P; i++) for (let g = 0; g < N; g++) {
        const a = 4 * (g * P + i), b = 4 * (((g + 1) % N) * P + i);
        const dx = x[b] - x[a], dy = x[b + 1] - x[a + 1], dz = x[b + 2] - x[a + 2], l = Math.hypot(dx, dy, dz) || 1e-9;
        const want = l > ringMax[i] ? ringMax[i] : l < ringMin[i] ? ringMin[i] : l; if (want === l) continue;
        const s = (0.5 * (l - want)) / l;
        x[a] += dx * s; x[a + 1] += dy * s; x[a + 2] += dz * s; x[b] -= dx * s; x[b + 1] -= dy * s; x[b + 2] -= dz * s;
      }
      // the front's chains in their order from side to side: crossed, in a squat, two of them stayed so, a pleat pinched inside out down the apron
      if (this.ahead) for (let g = 0; g < N; g++) {
        const h = (g + 1) % N, M = F.head; if (!this.front[g] || !this.front[h]) continue;
        for (let i = 2; i < P; i++) {
          const a = 4 * (g * P + i), b = 4 * (h * P + i), was = rest[b] - rest[a]; if (Math.abs(was) < 0.03) continue;
          const s = Math.sign(was), by = s * ((x[b] - x[a]) * M[0] + (x[b + 1] - x[a + 1]) * M[1] + (x[b + 2] - x[a + 2]) * M[2]), m = 0.5 * s * (ORDER - by); if (by >= ORDER) continue;
          for (let c = 0; c < 3; c++) { x[a + c] -= m * M[c]; x[b + c] += m * M[c]; }
        }
      }
      for (let g = 0; g < N; g++) {
        const base = g * P;
        if (this.collideOn) for (let i = 1; i < P; i++) this.collide(4 * (base + i), F, it === 0 ? o.friction : 0);
        for (let i = 1; i < P; i++) {
          const k = 4 * (base + i);
          if (x[k + 1] < this.floorY) { x[k + 1] = this.floorY; xp[k + 1] = x[k + 1]; }
          // seated: the chair's seat under the thighs (a plane, within 32 cm of the pelvis across; F.head is the
          // pelvis: M, which it was, went with the waist frame, 5 Dec, and seated dancers' skirts stopped)
          if (x[k + 1] < this.seatY && Math.hypot(x[k] - F.head[12], x[k + 2] - F.head[14]) < 0.32) { x[k + 1] = this.seatY; xp[k + 1] = x[k + 1]; }
          if (seats) seatPush(x, k, seats, this.seatGap, this.x0);
          // follow the leader: exact length from the point above (recording the correction)
          const kp = k - 4, dx = x[k] - x[kp], dy = x[k + 1] - x[kp + 1], dz = x[k + 2] - x[kp + 2], l = Math.hypot(dx, dy, dz) || 1e-9, s = len[base + i] / l;
          const nx = x[kp] + dx * s, ny = x[kp + 1] + dy * s, nz = x[kp + 2] + dz * s;
          d[3 * k / 4] += nx - x[k]; d[3 * k / 4 + 1] += ny - x[k + 1]; d[3 * k / 4 + 2] += nz - x[k + 2];
          x[k] = nx; x[k + 1] = ny; x[k + 2] = nz;
        }
      }
    }
    // out of the seats whatever the lengths say (cloth sat on is folded), and at rest on them
    const held = seats && (this.held ??= new Uint8Array(N * P)).fill(0);
    if (seats) for (let g = 0; g < N; g++) for (let i = 1; i < P; i++) { const k = 4 * (g * P + i); if (seatPush(x, k, seats, this.seatGap, this.x0)) { held[g * P + i] = 1; for (let a = 0; a < 3; a++) xp[k + a] = x[k + a]; d.fill(0, 3 * k / 4, 3 * k / 4 + 3); if (i + 1 < P) d.fill(0, 3 * k / 4 + 3, 3 * k / 4 + 6);
      // (stood up: what still lies on the seat slides off its front after its wearer; it had stayed there, hitched up)
      for (const { S, c, s, off } of seats) if (off && x[k + 1] > S.pos[1] + S.h) { x[k] += SLIDE * s; x[k + 2] += SLIDE * c; xp[k] = x[k] - SLIDE * s; xp[k + 2] = x[k + 2] - SLIDE * c; } } }
    // (and no faster than cloth goes: the thighs lifting it, or a seat moved into it, else throw it in a step or two)
    const hip = F.head, was = this.hip, gone = was ? Math.hypot(hip[12] - was[0], hip[13] - was[1], hip[14] - was[2]) : 0, pace = SEAT_PACE + gone; this.hip = [hip[12], hip[13], hip[14]];
    // (its wearer sitting still, what lies on the seat stays put, and the rest settles slowly: pressed between the two it was pushed to and fro)
    const rest0 = sat ? gone + SEAT_PACE * (0.05 + 0.95 * this.calm) : pace, rest1 = sat ? gone + SEAT_PACE * (0.15 + 0.85 * this.calm) : pace;
    if (seats) for (let g = 0; g < N; g++) for (let i = 1; i < P; i++) {
      const k = 4 * (g * P + i), far = held[g * P + i] ? rest0 : rest1; if (i < 2 && far === pace) continue;
      const x0 = this.x0, dx = x[k] - x0[k], dy = x[k + 1] - x0[k + 1], dz = x[k + 2] - x0[k + 2], l2 = dx * dx + dy * dy + dz * dz; if (l2 <= far * far) continue;
      const f = far / Math.sqrt(l2); x[k] = x0[k] + dx * f; x[k + 1] = x0[k + 1] + dy * f; x[k + 2] = x0[k + 2] + dz * f;
    }
    // dynamic FTL: a point's velocity loses ftlDamping x the next point's correction
    // (not once its wearer sits still: over the lap and the seat's edge the lengths are corrected at every step for good, and that, made
    // speed, kept the hem fluttering; Dave, 16 Dec: "The skirt bottoms should not flutter when seated. What's causing that?")
    const ftl = sat ? o.ftlDamping * this.calm : o.ftlDamping;
    for (let g = 0; g < N; g++) for (let i = 1; i < P - 1; i++) { const k = 4 * (g * P + i), q = 3 * (g * P + i + 1); for (let a = 0; a < 3; a++) xp[k + a] += ftl * d[q + a]; }
    this.steps++;
  }
}

/** The procedural skirt: a cone whose angle follows the hips' spin. Same interface as the sims. */
class ProceduralSkirt {
  constructor(rest, N, P, theta, seg) {
    this.rest = rest; this.G = N; this.P = P; this.x = new Float32Array(rest.length); this.seg = seg;
    this.aMax = Math.min(1.45, Math.asin(Math.min(1, theta / (2 * Math.PI))) + 0.0001);
    this.alpha = 0.17; this.w = 0; this.yaw = null; this.t = 0; this.vel = [0, 0]; this.prev = null; this.floorY = -Infinity;
  }
  update(dt, F) {
    const M = F.head, { rest, x, G: N, P } = this; if (!(dt > 0)) dt = 1 / 60;
    this.t += dt;
    const yaw = Math.atan2(M[2], M[0]);   // the rest x axis's heading
    if (this.yaw !== null) { let dy = yaw - this.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); this.w += (dy / dt - this.w) * (1 - Math.exp(-dt / 0.08)); }
    this.yaw = yaw;
    const c = [M[12], M[13], M[14]];
    if (this.prev) for (let a = 0; a < 2; a++) this.vel[a] += ((c[a * 2] - this.prev[a * 2]) / dt - this.vel[a]) * (1 - Math.exp(-dt / 0.15));
    this.prev = c;
    // the cone's steady angle for this spin (a conical pendulum: tan a = w^2 r / g), eased toward
    let a = this.alpha; const L = this.seg * (P - 2);
    for (let k = 0; k < 3; k++) a = Math.min(this.aMax, Math.atan((this.w * this.w * (0.2 + 0.5 * L * Math.sin(a))) / 9.81));
    a = Math.max(0.17, a);
    this.alpha += (a - this.alpha) * (1 - Math.exp(-dt / (a > this.alpha ? 0.25 : 0.5)));
    const tw = -Math.sign(this.w) * Math.min(0.6, Math.abs(this.w) * 0.06);   // the hem trails the spin
    for (let g = 0; g < N; g++) {
      for (let i = 0; i < 2; i++) { const M = i ? F.head : F.waist, k = 4 * (g * P + i), rx = rest[k], ry = rest[k + 1], rz = rest[k + 2]; x[k] = M[0] * rx + M[4] * ry + M[8] * rz + M[12]; x[k + 1] = M[1] * rx + M[5] * ry + M[9] * rz + M[13]; x[k + 2] = M[2] * rx + M[6] * ry + M[10] * rz + M[14]; }
      const h = 4 * (g * P + 1), ox = x[h] - M[12], oz = x[h + 2] - M[14], ol = Math.hypot(ox, oz) || 1;
      for (let i = 2; i < P; i++) {
        const k = 4 * (g * P + i), u = (i - 1) / (P - 1), ag = this.alpha + 0.04 * Math.sin(1.7 * this.t + 2.3 * g + i), b = tw * u;
        const rx = (ox * Math.cos(b) - oz * Math.sin(b)) / ol, rz = (ox * Math.sin(b) + oz * Math.cos(b)) / ol, d = (i - 1) * this.seg;
        x[k] = x[h] + d * (rx * Math.sin(ag) - 0.06 * this.vel[0] * u);
        x[k + 1] = Math.max(this.floorY, x[h + 1] - d * Math.cos(ag));
        x[k + 2] = x[h + 2] + d * (rz * Math.sin(ag) - 0.06 * this.vel[1] * u);
      }
    }
  }
}

/** Periodic (around the ring) or clamped (down the chain) Catmull-Rom of one coordinate. */
const cr = (p0, p1, p2, p3, t) => { const t2 = t * t, t3 = t2 * t; return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3); };

/**
 * One skirt on one avatar. rig.update(dt) each frame after the avatar's pose (av.skin) is set;
 * renderer.updateCloth is called with the new mesh. opts: { mode, kind, colour, length }.
 */
export class Skirt {
  // damp: how fast its swing beside its wearer dies away (per second, 0: only the mode's own; Dave, 16 Dec: "The skirts seem too
  // lively, moving more than expected. Could we introduce a damping factor to reduce their response?"): 6 for the castle's heavy cloth
  // flare (rad) and stiff (times the mode's pull to that shape): a stiff wool coat holds a bell (the lord's, Dave 11 Dec)
  constructor(renderer, av, gpu, { mode = 'verlet', kind = 'circle', colour = [0.45, 0.04, 0.05], length = 0.6, image = null, flare = 0.17, flareSide, stiff = 1, flutes = 1, ease, damp = 0, outward = false, feet = false, panels = null, close = false, texV = 1, hang = 0 } = {}) {
    this.opts = arguments[3];
    const M = SKIRT_MODES[mode], { N, P } = M, theta = SKIRT_KINDS[kind].theta;
    this.r = renderer; this.av = av; this.gpu = gpu; this.mode = mode; this.cfg = M; this.N = N; this.P = P;
    const fit = fitBody(av.mesh, N, { length, close, hang, snug: !!M.fine, ...(ease !== undefined && { ease }) }); this.fit = fit;
    const { rest, C, seg } = restChains(fit, N, P, theta, flare, flareSide); this.rest = rest; this.C = C;
    const sinc = Math.sin(Math.PI / N) / (Math.PI / N);
    const ringMax = Float32Array.from(C, (c) => (c / N) * sinc), ringMin = new Float32Array(P);
    for (let i = 0; i < P; i++) { const a = 4 * i, b = 4 * (P + i); ringMin[i] = 0.33 * Math.hypot(rest[b] - rest[a], rest[b + 1] - rest[a + 1], rest[b + 2] - rest[a + 2]); }
    this.sim = M.procedural ? new ProceduralSkirt(rest, N, P, theta, seg)
      : M.fine ? this.#sheet(M, { length, close, hang, ease, flare, flareSide, theta: Math.min(theta, M.theta), feet })
      : new SkirtSim(rest, N, P, { ...M.sim, stiffRoot: M.sim.stiffRoot * stiff, stiffTip: M.sim.stiffTip * stiff, ring: M.ring, collide: M.collide, iters: M.iters, cy: fit.cy, joints: Object.fromEntries(['lthigh', 'rthigh', 'lcalf', 'rcalf', 'lfoot', 'rfoot'].map((k) => [k, fit.J(fit.b[k])])) }, bodyColliders(fit, feet), ringMax, ringMin);
    this.sim.damp = damp;
    // the render mesh: U columns round (+1 for the seam), R rows down
    const U = N * M.subU, R = (P - 1) * M.subV + 1, V = (U + 1) * R; this.U = U; this.R = R;
    this.grid = new Float64Array(3 * U * R); this.rowP = new Float64Array(3 * U * P);
    this.position = new Float32Array(3 * V); this.normal = new Uint32Array(V);
    const uv = new Float32Array(2 * V), idx = [];
    for (let r = 0; r < R; r++) for (let u = 0; u <= U; u++) uv.set([u / U, (texV < 1 ? 0.002 + 0.994 * r / (R - 1) : r / (R - 1)) * texV], 2 * (r * (U + 1) + u));
    for (let r = 0; r + 1 < R; r++) for (let u = 0; u < U; u++) { const a = r * (U + 1) + u, b = a + 1, c = a + U + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
    // the pattern's circumference per render row (linear between the chain rows)
    this.Crow = Float64Array.from({ length: R }, (_, r) => { const f = r / M.subV, i = Math.min(P - 2, Math.floor(f)); return C[i] + (C[i + 1] - C[i]) * (f - i); });
    this.flutePhase = Math.random() * 2 * Math.PI; this.fluteK = flutes;
    // (outward: the normals turned to face out of the skirt; as computed they face in, so the sun never lit its outside
    // and a gown showed at about a quarter of its picture's brightness: the lady's, Dave 11 Dec. Set by the medieval
    // outfits; the dancers' skirts keep the old look until Dave says)
    this.nSign = outward ? -1 : 1;   // (flutes: the folds' depth, times; a heavy gown's are shallower, the lady's, Dave 11 Dec)
    // panels (the monk's scapular, Dave 13 Dec: "The scapular is separate from the skirt"): strips hanging outside the
    // skirt, riding on it so they move as it does and never cut into the legs. Each { u: its middle round the ring
    // (0.75 the front, 0.25 the back), width (m), to: how far down (0..1 of the rows), off: [at the waist, the hips,
    // the hem] (m out from the skirt) }; drawn with the skirt's texture at the texels under them
    this.panels = (panels || []).map((pn) => ({ ...pn, rows: Math.max(2, Math.round((R - 1) * (pn.to ?? 1)) + 1), K: pn.own ? 33 : 9 }));
    // (own: the alewife's apron, 23 Dec: its picture its own, across and down the texture below texV, the skirt's part of it; its width may
    // change on the way down as off does: [at the waist, the hips, the hem])
    const pwid = (pn, r) => { const w = pn.width; if (!Array.isArray(w)) return w; const f = r / M.subV; return f <= 1 ? w[0] + (w[1] - w[0]) * f : w[1] + (w[2] - w[1]) * Math.min(1, (r - M.subV) / Math.max(1, R - 1 - M.subV)); };
    this.pwid = pwid;
    let nv = V; const allUV = [uv];
    for (const pn of this.panels) {
      pn.v0 = nv; const puv = new Float32Array(2 * pn.rows * pn.K);
      for (let r = 0; r < pn.rows; r++) for (let k = 0; k < pn.K; k++) { const o = 2 * (r * pn.K + k); if (pn.own) { puv[o] = 0.003 + 0.994 * (1 - k / (pn.K - 1)); puv[o + 1] = texV + (1 - texV) * (0.006 + 0.988 * r / (pn.rows - 1)); continue; } puv[o] = (pn.u + (k / (pn.K - 1) - 0.5) * pn.width / this.Crow[r] + 1) % 1; puv[o + 1] = r / (R - 1); }
      for (let r = 0; r + 1 < pn.rows; r++) for (let k = 0; k + 1 < pn.K; k++) { const a = nv + r * pn.K + k, b = a + 1, c = a + pn.K, d = c + 1; idx.push(a, c, b, b, c, d); }
      pn.uv = puv; allUV.push(puv); nv += pn.rows * pn.K;
    }
    // (an apron is the skirt's front where it lies: the cells always beneath it are left out, so that no fold of the skirt comes through
    // it, as if it were painted on; Dave, 24 Dec. Its width over the cloth's full length round is the least it ever covers)
    for (const pn of this.panels) if (pn.own) for (let r = 0; r + 2 < pn.rows; r++) for (let u = 0; u < U; u++) {
      const under = (c, q) => { const d = Math.abs(((c / U - pn.u + 1.5) % 1) - 0.5); return d < 0.5 * pwid(pn, q) / this.Crow[q] - 0.5 / U; };
      if ([[u, r], [u + 1, r], [u, r + 1], [u + 1, r + 1]].every(([c, q]) => under(c, q))) idx.fill(0, 6 * (r * U + u), 6 * (r * U + u) + 6);
    }
    if (this.panels.length) {
      const pos2 = new Float32Array(3 * nv); pos2.set(this.position); this.position = pos2;
      const nrm2 = new Uint32Array(nv); this.normal = nrm2;
    }
    const uvAll = new Float32Array(2 * nv); let off = 0; for (const a of allUV) { uvAll.set(a, off); off += a.length; }
    renderer.setCloth(gpu, { position: this.position, normal: this.normal, uv: uvAll, boneIdx: new Uint32Array(nv).fill(fit.b.pelvis), weights: new Uint32Array(nv).fill(255), index: Uint32Array.from(idx) }, colour, image);
    this.ms = 0; this.msN = 0; this.msAvg = 0; this.simMs = 0; this.simAvg = 0;
  }
  remove() { this.gone = true; this.r.setCloth(this.gpu, null); }
  /** The sheet: finer than the drawn cloth's pattern by M.fine each way, on the same body. */
  #sheet(M, { length, close, hang, ease, flare, flareSide, theta, feet }) {
    const f = M.fine, G = f * M.N, P = f * (M.P - 1) + 1, fit = fitBody(this.av.mesh, G, { length, close, hang, snug: true, ...(ease !== undefined && { ease }) }), c = restChains(fit, G, M.P, theta, flare, flareSide), rest = new Float32Array(4 * G * P), wide = new Float64Array(P);
    for (let i = 0; i < P; i++) {
      const j = Math.min(M.P - 2, Math.floor(i / f)), t = i / f - j; wide[i] = c.C[j] * (1 - t) + c.C[j + 1] * t;
      for (let g = 0; g < G; g++) for (let a = 0; a < 4; a++) { const o = 4 * (g * M.P + j) + a; rest[4 * (g * P + i) + a] = c.rest[o] * (1 - t) + c.rest[o + 4] * t; }
    }
    // from the waist to the hips by her own figure, not straight as a cone (Dave, 24 Dec: "using a cone for the top of the skirt distorts the hem line. How about switching to
    // ... something more faithful to the woman's form?"): each row as far out as she is there and the cloth's ease, within a little of straight
    for (let i = 1; i < f; i++) {
      const r = fit.at(rest[4 * i + 2]), s = r.map((v, g) => (r[(g + G - 1) % G] + 2 * v + r[(g + 1) % G]) / 4); let L = 0;
      for (let g = 0; g < G; g++) { const o = 4 * (g * P + i), x = rest[o], y = rest[o + 1] - fit.cy, was = Math.hypot(x, y), k = Math.max(was - 0.02, Math.min(was + 0.04, s[g])) / was; rest[o] = x * k; rest[o + 1] = fit.cy + y * k; }
      for (let g = 0; g < G; g++) { const a = 4 * (g * P + i), b = 4 * (((g + 1) % G) * P + i); L += Math.hypot(rest[b] - rest[a], rest[b + 1] - rest[a + 1]); } wide[i] = L;
    }
    // and its hem level as she stands, the hips tilted back a little (STANCE): cut longer before and shorter behind, as a tailor does
    const long = Array.from({ length: G }, (_, g) => { const h = 4 * (g * P + f), l = rest[h + 2] - rest[h + 4 * (P - 1 - f) + 2]; return 1 - STANCE * (rest[h + 1] - fit.cy) / l; });
    for (let g = 0; g < G; g++) for (let i = f + 1; i < P; i++) { const h = 4 * (g * P + f), o = 4 * (g * P + i); for (let a = 0; a < 3; a++) rest[o + a] = rest[h + a] + (rest[o + a] - rest[h + a]) * long[g]; }
    const joints = Object.fromEntries(['lthigh', 'rthigh', 'lcalf', 'rcalf', 'lfoot', 'rfoot'].map((k) => [k, fit.J(fit.b[k])]));
    return new SheetSim(rest, G, P, f, wide, { joints, seatFrames, seatPush, long, edge: EDGE }, [...bodyColliders(fit, feet), ...(this.cfg.fine && feet ? shoes(fit) : [])]);
  }

  /** The bones' world matrices this frame. */
  frames() {
    const W = this.av.matrix, sk = this.av.skin, b = this.fit.b, M = (i) => multiply(W, sk.subarray(16 * i, 16 * i + 16));
    const head = M(b.pelvis), sp = M(b.spine), a = this.fit.spineShare;
    // the waist ring's frame: the pelvis's and the spine's blended as the skin there is (linear blend skinning)
    const waist = head.map((v, i) => v * (1 - a) + sp[i] * a);
    return { head, waist, lthigh: M(b.lthigh), lcalf: M(b.lcalf), rthigh: M(b.rthigh), rcalf: M(b.rcalf), lhand: M(b.lhand), rhand: M(b.rhand), ...(this.cfg.fine && { lfoot: M(b.lfoot), rfoot: M(b.rfoot) }) };
  }

  /** Its wearer turned or put elsewhere within one frame (a clip starting over): the cloth goes with them as it hangs, and is not flung after them. */
  #jump(F) {
    const K = this.sim, A = K.F?.head, M = F.head; if (!A || !K.x) return;
    const j = this.hipJ ??= this.fit.J(this.fit.b.pelvis), at = (m, a) => m[a] * j[0] + m[4 + a] * j[1] + m[8 + a] * j[2] + m[12 + a], yaw = (m) => Math.atan2(-m[2], m[0]);
    const p = [0, 1, 2].map((a) => at(A, a)), q = [0, 1, 2].map((a) => at(M, a)), w = yaw(M) - yaw(A), turn = Math.atan2(Math.sin(w), Math.cos(w));
    if (Math.abs(turn) < 0.6 && Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) < 0.25) return;
    const c = Math.cos(turn), s = Math.sin(turn);
    for (const x of [K.x, K.xp]) for (let k = 0; k < x.length; k += 4) { const dx = x[k] - p[0], dz = x[k + 2] - p[2]; x[k] = q[0] + c * dx + s * dz; x[k + 1] += q[1] - p[1]; x[k + 2] = q[2] - s * dx + c * dz; }
    K.F = F; K.carry = null;
  }
  /** Its wearer's legs somewhere else within one frame, or first seen bent (a clip starting over, half way down): it bends down first, unseen, from standing, so that the cloth goes over the knees. */
  #afresh(F, dt) {
    const K = this.sim; if (!K.reset || !K.joints || this.av.seat) { this.kneesWas = null; return; }
    const T = invert(F.head), knees = ['l', 'r'].map((s) => { const M = F[`${s}calf`], q = K.joints[`${s}calf`], w = [0, 1, 2].map((a) => M[a] * q[0] + M[4 + a] * q[1] + M[8 + a] * q[2] + M[12 + a]); return [0, 1, 2].map((a) => T[a] * w[0] + T[4 + a] * w[1] + T[8 + a] * w[2] + T[12 + a]); }), was = this.kneesWas; this.kneesWas = knees;
    const off = (p, q) => Math.max(...p.map((v, i) => Math.hypot(v[0] - q[i][0], v[1] - q[i][1], v[2] - q[i][2]))), rest = [K.joints.lcalf, K.joints.rcalf];
    if (was && K.F ? off(knees, was) < Math.max(0.15, 5 * dt) : off(knees, rest) < 0.2) return;
    const on = this.cfg.fine ? (u) => bending(F, K.joints, u) : (u) => { const G = {}; for (const k of Object.keys(F)) { G[k] = Float64Array.from(F[k]); if (/thigh|calf|hand/.test(k)) for (let n = 0; n < 16; n++) G[k][n] += (F.head[n] - G[k][n]) * (1 - u); } return G; };
    // (with the feet where they are now, the hips coming down: from standing with the hips already low the feet were under the floor and the cloth on it, and the
    // calves came up through the back of the skirt, which then lay over the lap and the hand there; Dave, 25 Dec: "the hands dip inside the apron and the skirt flutters")
    const foot = (G) => Math.min(...['l', 'r'].map((s) => { const M = G[`${s}calf`], q = K.joints[`${s}foot`]; return M[1] * q[0] + M[5] * q[1] + M[9] * q[2] + M[13]; })), low = foot(F);
    const stood = (u) => { const G = on(u), up = Math.max(0, low - foot(G)); if (up > 0) for (const k of Object.keys(G)) { G[k] = Float64Array.from(G[k]); G[k][13] += up; } return G; };
    K.unseen = true;   // (a hand on its way to a knee hooked the skirt, and wore it over the arm; Dave, 25 Dec: "the hands dip inside the apron")
    K.reset(stood(0)); K.carry = null; for (let n = 1; n <= 100; n++) { const u = Math.min(1, n / 70); K.step(stood(u * u * (3 - 2 * u))); } K.xp.set(K.x); K.F = F; K.unseen = false;
  }
  /** The cloth carried along as it hangs, after a time when it was not worked out. */
  #carry(F) {
    const K = this.sim, A = K.F?.head; if (!A || !K.x) return;
    const T = multiply(F.head, invert(A));
    for (const x of [K.x, K.xp]) for (let k = 0; k < x.length; k += 4) { const a = x[k], b = x[k + 1], c = x[k + 2]; x[k] = T[0] * a + T[4] * b + T[8] * c + T[12]; x[k + 1] = T[1] * a + T[5] * b + T[9] * c + T[13]; x[k + 2] = T[2] * a + T[6] * b + T[10] * c + T[14]; }
    K.F = F; K.carry = null; K.hip = null;
  }
  /** How this cloth hangs on someone standing straight, on the hips (rest space): let fall once for each outfit, then kept. */
  #settled(F) {
    const o = this.av.outfit?.skirt, key = o?.like ?? o ?? this; let S = SETTLED.get(key); if (S?.length === this.sim.x.length && !S.on) return S;
    // (the sheet's a sixth at a time: all at once it was a hitch of 80 ms)
    const K0 = this.cfg.fine ? S?.length === this.sim.x.length ? S.on : null : null, steps = this.cfg.fine ? 40 : 240;
    const K = this.sim, had = { x: K.x, xp: K.xp, x0: K.x0, F: K.F, acc: K.acc, seats: K.seats, hip: K.hip, calm: K.calm, seated: K.seated, carry: K.carry, floorY: K.floorY };
    const G = Object.fromEntries(Object.keys(F).map((k) => [k, F.head]));       // (its legs as at rest, straight down)
    Object.assign(K, { x: K.x.slice(), xp: K.xp.slice(), x0: K.x0.slice(), seats: null, seated: false, floorY: -Infinity, carry: null }); K.reset(G);
    if (K0) { K.x.set(K0.x); K.xp.set(K0.xp); }
    for (let n = 0; n < steps; n++) K.step(G);
    const n = (K0?.n ?? 0) + steps, on = n < 240 ? { x: K.x.slice(), xp: K.xp.slice(), n } : null;
    const T = invert(F.head), x = K.x; S = new Float32Array(x.length);
    for (let k = 0; k < x.length; k += 4) for (let a = 0; a < 3; a++) S[k + a] = T[a] * x[k] + T[4 + a] * x[k + 1] + T[8 + a] * x[k + 2] + T[12 + a];
    S.on = on; Object.assign(K, had); SETTLED.set(key, S); return S;
  }
  /**
   * Hung by rule, for someone far off (js/crowd.js): as it settles on the hips, each chain pushed out as far as either leg goes its
   * way at that height, eased; the drawn cloth kept off the legs as ever. No steps, no rings, no seats: a third of the work.
   */
  hang(dt) {
    this.av.clothOn = this; const F = this.frames(), K = this.sim, fine = this.cfg.fine, rest = fine ? K.rest : this.rest, N = fine ? K.G : this.N, P = fine ? K.P : this.P, hr = K.hipRow ?? 1, M = F.head, hung = K.x && K.xp && this.#settled(F), { fit } = this;
    if (this.played) this.#resume(F);
    if (!K.x || !K.xp) return this.update(dt);                       // (the procedural kind is cheap already)
    this.sim.floorY = this.av.pos[1] + 0.01; this.seatF = null; this.hipWas = this.gridWas = null;
    const first = !K.F; if (first) K.reset(F); else this.#carry(F);
    const at = (m, p) => [0, 1, 2].map((a) => m[a] * p[0] + m[4 + a] * p[1] + m[8 + a] * p[2] + m[12 + a]);
    // how far each knee and ankle is from where it is at rest, and at what height it is then
    const legs = ['l', 'r'].map((s) => { const kn = fit.J(fit.b[`${s}calf`]), an = K.joints[`${s}foot`], d = (m, p) => { const a = at(m, p), b = at(M, p); return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }; return { zk: kn[2], za: an[2], k: d(F[`${s}calf`], kn), a: d(F[`${s}calf`], an) }; });
    const ease = first ? 1 : 1 - Math.exp(-dt * 12), bl = Math.hypot(M[4], M[6]) || 1, bx = M[4] / bl, bz = M[6] / bl; let hq;
    for (let g = 0; g < N; g++) {
      const h = 4 * (g * P + hr), cx = rest[h], cy = rest[h + 1] - fit.cy, l = Math.hypot(cx, cy) || 1;
      const o = [0, 1, 2].map((a) => (M[a] * cx + M[4 + a] * cy) / l);    // outward, in the world
      for (let i = 0; i < P; i++) {
        const k = 4 * (g * P + i), q = at(i ? M : F.waist, i ? [hung[k], hung[k + 1], hung[k + 2]] : [rest[k], rest[k + 1], rest[k + 2]]);
        // (the sheet: straight down from the hips however they tilt, as when it is worked out)
        if (fine && i === hr) hq = q; else if (fine && i > hr) { const dx = hung[k] - hung[h], dy = hung[k + 1] - hung[h + 1]; q[0] = hq[0] - dx * bz + dy * bx; q[1] = hq[1] + hung[k + 2] - hung[h + 2]; q[2] = hq[2] + dx * bx + dy * bz; }
        let out = 0;
        if (i > hr) for (const L of legs) {
          const z = rest[k + 2], z0 = rest[h + 2], u = Math.max(0, Math.min(1, (z0 - z) / (z0 - L.zk))), v = Math.max(0, Math.min(1, (L.zk - z) / (L.zk - L.za)));
          let s = 0; for (let a = 0; a < 3; a++) s += o[a] * (L.k[a] * u * (1 - v) + L.a[a] * v);
          out = Math.max(out, s);
        }
        for (let a = 0; a < 3; a++) { const w = q[a] + o[a] * out * PUSH; K.x[k + a] += (w - K.x[k + a]) * (i ? ease : 1); }
        if (K.x[k + 1] < K.floorY) K.x[k + 1] = K.floorY;
      }
    }
    K.clear?.(F); K.xp.set(K.x); K.F = F;
    this.#mesh(F.head, F);
    this.r.updateCloth(this.gpu, this.position, this.normal);
  }
  /**
   * Walking, further off (js/crowd.js): one stride of this outfit, worked out once and played back in step with its wearer's feet (Dave, 24 Dec: "We should
   * aim to speed the skirt physics whilst keeping it looking natural"; hung by rule instead, shoes came through it in half the pictures). -> whether there
   * is one yet: until then it is made, a few ms at a time, and the skirt is hung.
   */
  stride() {
    const av = this.av, key = av.outfit?.skirt?.like ?? av.outfit?.skirt; if (!key || !av.clip2 || !this.sim.clear) return false;
    let S = STRIDES.get(key); const C = av.clip2; if (!S || (S.clip !== C && (S.clip.duration !== C.duration || S.clip.frames !== C.frames)) || S.size !== this.position.length) STRIDES.set(key, S = new Stride(this));
    if (!S.ready) { S.make(3); return false; }
    const D = S.clip.duration, f = ((((av.t ?? 0) % D) + D) % D) / D * S.n, i = Math.floor(f) % S.n, a = f - Math.floor(f), A = S.frames[i], B = S.frames[(i + 1) % S.n], k = av.k, Z = S.stand, p = this.position;
    for (let v = 0; v < p.length; v++) { const s = A.p[v] + (B.p[v] - A.p[v]) * a; p[v] = Z.p[v] + (s - Z.p[v]) * k; }
    this.played = k > 0.5 ? (a < 0.5 ? A : B) : Z; if (S.wide) av.onCloth = { L: S.wide.L && S.wide.L.map((x) => x * k), R: S.wide.R && S.wide.R.map((x) => x * k), at: performance.now() };
    this.r.updateCloth(this.gpu, p, this.played.n); return true;
  }
  /** Worked out again after a time played back: it goes on from there. */
  #resume(F) {
    const K = this.sim, S = this.played.x, M = F.head; this.played = null; if (!K.x) K.reset(F);
    for (let k = 0; k < S.length; k += 4) for (let a = 0; a < 3; a++) K.x[k + a] = M[a] * S[k] + M[4 + a] * S[k + 1] + M[8 + a] * S[k + 2] + M[12 + a];
    K.xp.set(K.x); K.F = F; K.carry = null; K.hip = null; this.hipWas = this.gridWas = null; this.simAt = performance.now();
  }
  update(dt) {
    const t0 = performance.now(), F = this.frames(); if (this.played) this.#resume(F);
    this.av.clothOn = this;                                 // (what their hands lie on, seated: js/lap.js)
    if (t0 - (this.simAt ?? t0) > 400 && !this.av.seats?.length) this.#carry(F);   // (left alone meanwhile, out of view or far off)
    this.simAt = t0;
    const S = this.av.seat, sw = S ? S.w ?? 1 : 0;
    this.sim.floorY = this.av.pos[1] + 0.01;
    this.sim.seatY = sw > 0.5 && S.h > 0 && !this.av.seats?.length ? this.av.pos[1] + S.h + 0.012 : -Infinity;
    this.sim.seated = sw > 0.02;   // (from the start of sitting down: the thighs rise through the cloth)
    const seats = this.av.seats?.length ? this.av.seats : null; this.sim.seats = seats; this.seatF = null;
    // (clear of it by about half a facet of the drawn cloth: folded over an edge, a facet cuts the corner by that much)
    this.seatGap = this.sim.seatGap = Math.max(0.012, 0.55 * this.fit.length / (this.R - 1));
    if (seats) {
      const M = F.head, j = this.sim.hipJ = this.hipJ ??= this.fit.J(this.fit.b.pelvis), p = [0, 1, 2].map((a) => M[a] * j[0] + M[4 + a] * j[1] + M[8 + a] * j[2] + M[12 + a]);
      this.seatF = seatFrames(seats, M, j);
      const was = this.hipWas; this.hipWas = p; this.drawPace = 2 * (this.seatF.some((q) => q.sat) ? 0.15 + 0.85 * (this.cfg.fine ? 1 - (this.sim.calm ?? 0) : this.sim.calm ?? 1) : 1) * Math.min(dt, 0.1) + (was ? Math.hypot(p[0] - was[0], p[1] - was[1], p[2] - was[2]) : 0);
      // (put somewhere else at once, or seen first when sitting already: hung afresh there, and let fall; come to a seat on foot: the cloth goes on as it was)
      const sat = this.seatF.some((q) => q.sat);
      // (but not one who was put before it in that same picture, as the others see someone sit down whose last steps they missed: the cloth stayed where it was, her legs out of it
      // for as long as she sat; 1 Jan)
      const A = !was && this.sim.F?.head, leapt = A ? Math.hypot(...[0, 1, 2].map((a) => A[a] * j[0] + A[4 + a] * j[1] + A[8 + a] * j[2] + A[12 + a] - p[a])) > 0.2 : false;
      if (!was && this.sim.F && !sat && !leapt) this.gridWas = Float64Array.from(this.grid);
      else if (this.sim.reset && (!was || Math.hypot(p[0] - was[0], p[1] - was[1], p[2] - was[2]) > 0.2)) {
        this.gridWas = null; const K = sat ? 200 : 0;
        // (sitting already: it sits down first, unseen: from standing before the seat, its legs under it, so that the cloth goes over
        // the thighs as they come up; put there at once they went through it, and the lap was bare)
        const ahead = [F.lcalf, F.rcalf].map((M, n) => { const q = this.fit.J(this.fit.b[n ? 'rcalf' : 'lcalf']); return [M[0] * q[0] + M[4] * q[1] + M[8] * q[2] + M[12] - p[0], M[2] * q[0] + M[6] * q[1] + M[10] * q[2] + M[14] - p[2]]; }), ax = ahead[0][0] + ahead[1][0], az = ahead[0][1] + ahead[1][1], al = Math.hypot(ax, az) || 1;
        const on = (u) => { const G = {}, v = 1 - u, f = 0.3 * v / al; for (const key of Object.keys(F)) { const M = Float64Array.from(F[key]); if (/thigh|calf|hand/.test(key)) for (let n = 0; n < 16; n++) M[n] += (F.head[n] - M[n]) * v; M[12] += ax * f; M[13] += 0.36 * v; M[14] += az * f; G[key] = M; } return G; };
        // (the sheet, standing right before a seat: hung clear of it, and brought back to it, not hung through it)
        const by = this.cfg.fine && !sat ? seats.map((q) => [p[0] - q.pos[0], p[2] - q.pos[2]]).map((d) => [...d, Math.hypot(...d)]).filter((d) => d[2] < 0.9).sort((a, b) => a[2] - b[2])[0] : null;
        const aside = by ? (v) => { const G = {}, l = by[2] || 1; for (const key of Object.keys(F)) { const M = Float64Array.from(F[key]); M[12] += 0.7 * v * by[0] / l; M[14] += 0.7 * v * by[1] / l; G[key] = M; } return G; } : null;
        this.sim.reset(K ? on(0) : aside ? aside(1) : F); if (aside) for (let n = 0; n <= 120; n++) this.sim.step(aside(Math.min(1, 1.25 - n / 96)));
        for (let n = 1; n <= K; n++) { const u = n / K; this.sim.step(on(u * u * (3 - 2 * u))); }
        for (let n = 0; n < 90; n++) this.sim.step(F);
        this.sim.F = F;
      }
      // (the sheet: a seat holds it only while the hips are over it. Someone standing right before one, or getting up, has the feet in under its edge, and cloth
      // kept out before them left the monk's boots bare behind his hem)
      // (round while its wearer moves on it; at rest it goes square again in half a second, for cloth lies still on a flat seat, and slid and twitched on a round one)
      { const v = was ? Math.hypot(p[0] - was[0], p[1] - was[1], p[2] - was[2]) / Math.max(dt, 1e-3) : 0, k = this.edgeK ?? 1; this.edgeK = v > 0.12 || !sat ? Math.min(1, k + 6 * dt) : Math.max(0, k - 2 * dt); this.sim.edge = (this.sim.edgeMax ?? 0) * this.edgeK; if (this.cfg.fine) this.sim.calm = sat ? 1 - this.edgeK : 0; /* (the strands work out their own, and theirs is the other way about: 1 as its wearer moves) */ this.sim.rising = !!sat && (this.sim.rising || (!!was && p[1] - was[1] > 0.1 * dt)) && v > 0.02; }
      this.onAt = sat ? (this.onAt ?? 0) + dt : 0;
      if (!sat && this.satAt === 0) this.sim.easy = 0.5;   // (just up: no point of it goes faster than by a seat, for so long)
      if (sat) { this.satAt = 0; this.sim.homing = 0; } else if (this.satAt !== undefined) this.satAt += dt;
      if (this.cfg.fine && !sat) this.sim.seats = this.seatF = null;
    } else { this.hipWas = this.gridWas = null; this.satAt = undefined; }
    if (this.sim.damp && !seats) { this.#jump(F); this.#afresh(F, dt); }
    this.sim.update(Math.min(dt, 0.1), F); if (this.satAt > 0 && this.satAt < 1.2) this.sim.rose?.(F, dt); this.sim.mend?.(F, dt);
    const t1 = performance.now();
    this.#mesh(F.head, F);   // (the waist row on F.waist)
    // (where the drawn cloth is, before a seat holds it: put out of the seat from there by degrees as its wearer comes over it. With nothing to go from it was put out
    // at once, the corner of the hem flung half a metre back in one picture, and stayed there as a spike until its wearer rose; 25 Dec)
    if (this.cfg.fine && seats && !this.seatF) (this.gridWas ??= new Float64Array(this.grid.length)).set(this.grid);
    if (this.cfg.fine) this.#handsOn(dt);
    this.r.updateCloth(this.gpu, this.position, this.normal);
    const t2 = performance.now();
    this.ms += t2 - t0; this.simMs += t1 - t0; this.lastSim = t1 - t0;
    if (++this.msN >= 30) { this.msAvg = this.ms / this.msN; this.simAvg = this.simMs / this.msN; this.ms = this.simMs = 0; this.msN = 0; }
  }

  /**
   * Hands resting on a lap lie on the cloth (Dave, 25 Dec: "when sitting her hands appear below the surface of the apron, almost as if she has her hands
   * in pockets"): the clips rest them on bare thighs, and the cloth takes no notice of them there, or they would knead it up. Which way each has to go
   * (m), for the wearer's next pose (js/avatar.js update). A hand further under than HAND_IN is not resting there (it hangs beside the seat).
   * On their feet, the arms are carried wide of the skirt (Dave, 25 Dec: "When the woman with gown and apron is walking her left hand brushes through her
   * skirt"): as far to the side as the swing needs at its worst, all through it, not in and out at each step; let in again once it has not been needed for 1.5 s.
   */
  #handsOn(dt) {
    const av = this.av, r = av.rig, B = av.mesh.skeleton.bones, W = av.scratch.world, c = Math.cos(av.yaw), s = Math.sin(av.yaw), out = av.onCloth ??= { L: null, R: null, at: 0 };
    out.at = performance.now(); this.clock = (this.clock ?? 0) + dt;
    // (one hand every third picture: they are eased there)
    const turn = this.handTurn = ((this.handTurn ?? -1) + 1) % 6; if (turn % 3 === 0) { const side = turn ? 'R' : 'L';
      const bones = ((this.handB ??= {})[side] ??= B.map((b, i) => i).filter((i) => new RegExp(` ${side} (Hand|Finger\\d+)$`).test(B[i].name))), was = av.clothUp?.[side] ?? [0, 0, 0]; if (!bones.length) return;
      const pts = bones.map((i) => { const p = r.at(W, i).map((v, k) => v - was[k]); return [av.pos[0] + c * p[0] + s * p[2], av.pos[1] + p[1], av.pos[2] - s * p[0] + c * p[2], / Hand$/.test(B[i].name) ? 0.026 : 0.014]; });
      const w = offCloth(this.grid, this.U, this.R, pts); let to = w && [c * w[0] - s * w[2], w[1], s * w[0] + c * w[2]];   // (as its wearer faces)
      const H = (this.wide ??= {})[side] ??= { by: 0, t: 0 }, now = this.clock;
      if (this.sim.bent || av.seat) H.by = 0;
      else { const need = to ? Math.hypot(...to) + 0.012 : 0; if (need > H.by - 0.006) { H.by = Math.max(H.by, need); H.t = now; } else if (now - H.t > 1.5) H.by = Math.max(need, H.by - 0.06 * dt * 6); to = H.by > 0 ? [side === 'L' ? H.by : -H.by, 0, 0] : null; }
      out[side] = av.seat && av.restK > 0.5 ? null : to;     // (at rest there it is laid on the cloth already: js/lap.js)
    }
  }

  /**
   * Whether the legs left out (underGown) might be missed: the hem is nowhere above where they are cut, and goes round it. Swung up in a spin, it showed two feet with nothing
   * above them (Dave, 25 Dec: "the woman with gown and apron has her feet and calfs separated from her body as she spins"). Drawn whole then, and for a moment after.
   */
  #legsSeen(F) {
    const g = this.grid, U = this.U, o = 3 * U * (this.R - 1), now = performance.now(); let top = -Infinity; for (let u = 0; u < U; u++) top = Math.max(top, g[o + 3 * u + 1]);
    for (const s of ['l', 'r']) {
      const M = F[`${s}calf`], j = (this.cuts ??= {})[s] ??= this.fit.J(this.av.mesh.skeleton.bones.findIndex((b) => b.name === `Bip01 ${s.toUpperCase()} Foot`)), q = [j[0], j[1], j[2] + CUT + 0.01], x = M[0] * q[0] + M[4] * q[1] + M[8] * q[2] + M[12], y = M[1] * q[0] + M[5] * q[1] + M[9] * q[2] + M[13], z = M[2] * q[0] + M[6] * q[1] + M[10] * q[2] + M[14];
      let within = false; for (let u = 0, v = U - 1; u < U; v = u++) { const a = o + 3 * u, b = o + 3 * v; if ((g[a + 2] > z) !== (g[b + 2] > z) && x < (g[b] - g[a]) * (z - g[a + 2]) / (g[b + 2] - g[a + 2]) + g[a]) within = !within; }
      // (a foot a little out of it, or its edge a little up, as in walking, shows nothing amiss)
      if (!within) for (let u = 0; u < U && !within; u++) { const a = o + 3 * u; within = Math.hypot(g[a] - x, g[a + 2] - z) < 0.06; }
      if (top > y + 0.03 || !within) this.seenAt = now;
    }
    this.legsShow = now - (this.seenAt ?? -Infinity) < 300;
  }

  /** Mesh vertices inside a leg (its real size plus 8 mm) pushed out of it, the nearest way. */
  #legPush(F) {
    const at = (M, p) => [0, 1, 2].map((a) => M[a] * p[0] + M[4 + a] * p[1] + M[8 + a] * p[2] + M[12 + a]);
    const caps = [];
    for (const s of ['l', 'r']) for (const k of ['thigh', 'calf']) { const L = this.fit.legs[`${s}${k}`], M = F[`${s}${k}`]; caps.push([at(M, L.a), at(M, L.b), L.ra + 0.008, L.rb + 0.008]); }
    const g = this.grid, U = this.U, R = this.R; let n = 0;
    // (the skirt's front goes before a leg, as its points do: between two of them a knee came through)
    if (this.sim.ahead && !this.sim.seated) {
      const L = this.sim.fronts(F, 0.012 - MARGIN), sU = this.cfg.subU, K = this.sim;
      for (let u = 0; u < U; u++) { const c = Math.floor(u / sU); if (K.front[c] && K.front[(c + 1) % this.N]) for (let r = this.cfg.subV + 1; r < R; r++) if (before(g, 3 * (r * U + u), L, 1, (r / this.cfg.subV - 1) * K.len[2])) n++; }
    }
    for (const [A, B, ra, rb] of caps) {
      const ex = B[0] - A[0], ey = B[1] - A[1], ez = B[2] - A[2], L2 = ex * ex + ey * ey + ez * ez, cx = (A[0] + B[0]) / 2, cy = (A[1] + B[1]) / 2, cz = (A[2] + B[2]) / 2, rr = (Math.sqrt(L2) / 2 + ra) ** 2;
      for (let o = 3 * U; o < 3 * U * R; o += 3) {
        const px = g[o], py = g[o + 1], pz = g[o + 2], mx = px - cx, my = py - cy, mz = pz - cz;
        if (mx * mx + my * my + mz * mz > rr) continue;
        const s = Math.max(0, Math.min(1, ((px - A[0]) * ex + (py - A[1]) * ey + (pz - A[2]) * ez) / L2)), r = ra + s * (rb - ra);
        const dx = px - A[0] - s * ex, dy = py - A[1] - s * ey, dz = pz - A[2] - s * ez, d2 = dx * dx + dy * dy + dz * dz;
        if (d2 >= r * r || d2 < 1e-12) continue;
        const k = r / Math.sqrt(d2); g[o] = A[0] + s * ex + dx * k; g[o + 1] = A[1] + s * ey + dy * k; g[o + 2] = A[2] + s * ez + dz * k; n++;
      }
    }
    this.pushed = n;
  }

  /** The drawn cloth out of the seats: its points, then the facets between them (a facet folded over an edge cuts the corner:
   *  where the middle of one of its sides is in the seat, both its ends go out by as much). -> whether any was in. */
  /** Up from a seat: the drawn cloth goes back to the worked-out one in a third of a second, not in one picture (it had stood off it by up to 20 cm, held out of the seat). */
  #letGo() {
    const g = this.grid, d = this.offBy, t = this.satAt; if (!this.cfg.fine || !d || d.length !== g.length || !(t > 0) || t > 0.33) { this.offBy = null; return false; }
    const u = t / 0.33, f = 1 - u * u * (3 - 2 * u); for (let k = 0; k < g.length; k++) g[k] += f * d[k]; return true;
  }
  get edge() { return this.cfg.fine ? this.sim.edge ?? 0 : 0; }
  #seatPush() {
    const g = this.grid, U = this.U, R = this.R, T = [0, 0, 0], W = [0, 0, 0], was = this.gridWas, raw = this.cfg.fine ? (this.rawG ??= new Float64Array(g.length)) : null; let any = false; if (raw) { raw.set(g); this.offBy ??= new Float64Array(g.length); }
    // (no faster than cloth goes: from over the edge to under it in one picture is a snap)
    const far = this.drawPace * (this.cfg.fine ? Math.min(1, 0.25 + (this.onAt ?? 1) / 0.2) : 1), calmly = () => {
      if (was) for (let o = 3 * U; o < g.length; o += 3) { const dx = g[o] - was[o], dy = g[o + 1] - was[o + 1], dz = g[o + 2] - was[o + 2], l2 = dx * dx + dy * dy + dz * dz; if (l2 > far * far) { const f = far / Math.sqrt(l2); g[o] = was[o] + dx * f; g[o + 1] = was[o + 1] + dy * f; g[o + 2] = was[o + 2] + dz * f; } }
    };
    calmly();
    // which sides of each seat's box, and of its back's, a point is beyond (m from them): beyond one of each, it is clear of the seat, and
    // so is a line between two points beyond the same ones. Nearly all are, and only the rest are looked at further
    const seats = this.seatF, NS = seats.length, sides = (this.sides ??= []);
    const beyond = (q, B, from, to, m) => {
      const { S, c, s, face, back, before } = q, X = S.pos[0], Y = S.pos[1], Z = S.pos[2], hw = S.hw + m, top = S.h + m, front = S.front + m, rear = back - m, high = S.top ? S.top + m : -Infinity, ahead = face + m, aft = before ? S.back - 0.45 : rear;
      for (let k = from, o = 3 * from; k < to; k++, o += 3) {
        const dx = g[o] - X, dz = g[o + 2] - Z, x = c * dx - s * dz, y = g[o + 1] - Y, z = s * dx + c * dz;
        B[k] = (x >= hw ? 33 : 0) | (x <= -hw ? 66 : 0) | (y >= top ? 4 : 0) | (z >= front ? 8 : 0) | (z <= rear ? 16 : 0) | (y >= high ? 128 : 0) | (z >= ahead ? 256 : 0) | (z <= aft ? 512 : 0);
      }
    };
    for (let n = 0; n < NS; n++) beyond(seats[n], sides[n] ??= new Uint16Array(U * R), 0, U * R, this.seatGap);
    // The sheet's own points go round a seat by themselves: the drawn ones come out of it on the side those are, or not at all while those are still well in it (out by
    // the nearest side from where they were drawn, some came out before a stool as the cloth went behind it, stayed there, and stood out from her knee as a spike)
    // (settled on it, those a little in it come out too, the nearest way: that is never far)
    const side = raw ?? was, DEEP_IN = 0.03 + 0.06 * Math.max(0, Math.min(1, ((this.onAt ?? 0) - 0.4) / 0.4)), sunk = raw ? (this.sunk ??= new Uint8Array(U * R)) : null; if (sunk) for (let k = U; k < U * R; k++) sunk[k] = seatDepth(raw, 3 * k, seats) > DEEP_IN ? 1 : 0;
    for (let k = U; k < U * R; k++) {
      if (sunk?.[k]) continue; let clear = true; for (let n = 0; n < NS; n++) { const w = sides[n][k]; if (!(w & 31) || !(w & 992)) clear = false; }
      if (!clear && seatPush(g, 3 * k, seats, this.seatGap, side, this.edge)) { any = true; for (let n = 0; n < NS; n++) beyond(seats[n], sides[n], k, k + 1, 0.007); }
    }
    const keep = () => { (this.gridWas ??= new Float64Array(g.length)).set(g); };
    if (!any) { keep(); this.offBy = null; return false; }
    // (the facets' sides; after the first look, only those with an end that has moved since)
    const moves = (this.moves ??= new Int8Array(U * R)).fill(-1); let it = 0;
    const mid = (i, j) => {
      if ((moves[i] < it - 1 && moves[j] < it - 1) || (sunk && (sunk[i] || sunk[j]))) return false;
      const a = 3 * i, b = 3 * j;
      let moved = false;
      for (const f of [0.5, 0.25, 0.75]) {
        for (let k = 0; k < 3; k++) T[k] = g[a + k] * (1 - f) + g[b + k] * f;
        const x = T[0], y = T[1], z = T[2]; if (side) for (let k = 0; k < 3; k++) W[k] = side[a + k] * (1 - f) + side[b + k] * f;
        if (!seatPush(T, 0, this.seatF, 0.007, side ? W : null, this.edge)) continue;
        const d = [T[0] - x, T[1] - y, T[2] - z]; for (let k = 0; k < 3; k++) { if (a >= 3 * U) g[a + k] += d[k]; g[b + k] += d[k]; } moved = true;
      }
      if (moved) { moves[i] = moves[j] = it; for (let n = 0; n < NS; n++) { beyond(seats[n], sides[n], i, i + 1, 0.007); beyond(seats[n], sides[n], j, j + 1, 0.007); } }
      return moved;
    };
    for (; it < 4; it++) {
      let n = 0;
      for (let q = 0; q < NS; q++) {
        const B = sides[q];
        for (let r = 1; r < R; r++) for (let u = 0; u < U; u++) {
          const o = r * U + u, e = r * U + (u + 1 === U ? 0 : u + 1); let w = B[o - U] & B[o];
          if ((!(w & 31) || !(w & 992)) && mid(o - U, o)) n++;
          w = B[o] & B[e]; if ((!(w & 31) || !(w & 992)) && mid(o, e)) n++;
          w = B[e - U] & B[o]; if ((!(w & 31) || !(w & 992)) && mid(e - U, o)) n++;   // (down, round, and the side the two facets share)
        }
      }
      if (!n) break;
    }
    calmly(); keep(); if (raw) for (let k = 0; k < g.length; k++) this.offBy[k] = g[k] - raw[k]; return true;   // (again: a facet put out of the seat had flicked its corners)
  }

  #mesh(Mp, F) {
    const { U, R, grid, cfg } = this, x = this.sim.x, f = cfg.fine ?? 1, N = f * this.N, P = f * (this.P - 1) + 1, sU = cfg.subU / f, sV = cfg.subV / f, rest = f > 1 ? this.sim.rest : this.rest, rowP = (this.rowP.length === 3 * U * P ? this.rowP : (this.rowP = new Float64Array(3 * U * P)));
    // the chain points; the held rows from this frame's pelvis exactly (the sim's may be a step behind)
    const Q = (this.Q ??= new Float64Array(3 * N * P));
    for (let g = 0; g < N; g++) for (let i = 0; i < P; i++) {
      const k = 4 * (g * P + i), q = 3 * (i * N + g);
      if (i >= 1) { Q[q] = x[k]; Q[q + 1] = x[k + 1]; Q[q + 2] = x[k + 2]; continue; }
      const Mw = F.waist;
      for (let a = 0; a < 3; a++) Q[q + a] = Mw[a] * rest[k] + Mw[4 + a] * rest[k + 1] + Mw[8 + a] * rest[k + 2] + Mw[12 + a];
    }
    // round each chain row (periodic Catmull-Rom)
    for (let i = 0; i < P; i++) for (let g = 0; g < N; g++) {
      const q0 = 3 * (i * N + (g + N - 1) % N), q1 = 3 * (i * N + g), q2 = 3 * (i * N + (g + 1) % N), q3 = 3 * (i * N + (g + 2) % N);
      for (let s = 0; s < sU; s++) { const t = s / sU, o = 3 * (i * U + g * sU + s); rowP[o] = cr(Q[q0], Q[q1], Q[q2], Q[q3], t); rowP[o + 1] = cr(Q[q0 + 1], Q[q1 + 1], Q[q2 + 1], Q[q3 + 1], t); rowP[o + 2] = cr(Q[q0 + 2], Q[q1 + 2], Q[q2 + 2], Q[q3 + 2], t); }
    }
    // down each column (clamped ends)
    for (let r = 0; r < R; r++) {
      const f = r / sV, i = Math.min(P - 2, Math.floor(f)), t = f - i, i0 = Math.max(0, i - 1), i3 = Math.min(P - 1, i + 2);
      const o = 3 * r * U, p0 = 3 * i0 * U, p1 = 3 * i * U, p2 = p1 + 3 * U, p3 = 3 * i3 * U;
      if (t === 0) for (let u = 0; u < 3 * U; u++) grid[o + u] = rowP[p1 + u];
      else for (let u = 0; u < 3 * U; u++) grid[o + u] = cr(rowP[p0 + u], rowP[p1 + u], rowP[p2 + u], rowP[p3 + u], t);
    }
    // normals (central differences round and down), into nb
    const nb = (this.nb ??= new Float64Array(3 * U * R));
    const normals = () => {
      for (let r = 0; r < R; r++) {
        const rp = Math.min(R - 1, r + 1) * U, rm = Math.max(0, r - 1) * U;
        for (let u = 0; u < U; u++) {
          const up = 3 * (r * U + (u + 1 === U ? 0 : u + 1)), um = 3 * (r * U + (u === 0 ? U - 1 : u - 1)), dp = 3 * (rp + u), dm = 3 * (rm + u), o = 3 * (r * U + u);
          const ax = grid[up] - grid[um], ay = grid[up + 1] - grid[um + 1], az = grid[up + 2] - grid[um + 2], bx = grid[dp] - grid[dm], by = grid[dp + 1] - grid[dm + 1], bz = grid[dp + 2] - grid[dm + 2];
          const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, l = 1 / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
          nb[o] = nx * l; nb[o + 1] = ny * l; nb[o + 2] = nz * l;
        }
      }
    };
    normals();
    // flutes: the cloth in hand on each row (pattern less ring), out along the surface's normal
    const wave = (this.wave ??= Float64Array.from({ length: U }, (_, u) => 0.5 + 0.5 * Math.sin(FLUTES * 2 * Math.PI * u / U + this.flutePhase)));
    let any = false;
    for (let r = 2; r < R; r++) {
      let A = 0; for (let u = 0; u < U; u++) { const p = 3 * (r * U + u), q = 3 * (r * U + (u + 1 === U ? 0 : u + 1)), dx = grid[q] - grid[p], dy = grid[q + 1] - grid[p + 1], dz = grid[q + 2] - grid[p + 2]; A += Math.sqrt(dx * dx + dy * dy + dz * dz); }
      const E = Math.max(0, this.Crow[r] - A), rad = A / (2 * Math.PI), amp = Math.min(0.05, Math.sqrt((2 * rad * E) / Math.PI) / FLUTES) * Math.min(1, (r - sV) / sV) * this.fluteK * (1 - (this.sim.whirl ?? 0));   // (not in a spin: on cloth already folded they came out through one another, in rags)
      if (!(amp > 0)) continue;
      any = true;
      for (let u = 0; u < U; u++) { const w = amp * wave[u], o = 3 * (r * U + u); grid[o] += nb[o] * w; grid[o + 1] += nb[o + 1] * w; grid[o + 2] += nb[o + 2] * w; }
    }
    // the drawn surface out of the legs: between two chains it is a smooth curve that a leg lying between
    // them cut through (the chains' own points stay outside; the Charleston's kicks showed the legs)
    this.#legPush(F);
    const sat = this.seatF ? this.#seatPush() : this.#letGo();
    if (this.opts.feet && F) this.#legsSeen(F);
    if (any || this.pushed || sat) normals();
    // into rest space (the pelvis's frame); the seam column repeats the first
    const Mi = invert(Mp), pos = this.position;
    for (let r = 0; r < R; r++) for (let u = 0; u <= U; u++) {
      const uu = u === U ? 0 : u, o = 3 * (r * U + uu), v = r * (U + 1) + u, px = grid[o], py = grid[o + 1], pz = grid[o + 2];
      pos[3 * v] = Mi[0] * px + Mi[4] * py + Mi[8] * pz + Mi[12]; pos[3 * v + 1] = Mi[1] * px + Mi[5] * py + Mi[9] * pz + Mi[13]; pos[3 * v + 2] = Mi[2] * px + Mi[6] * py + Mi[10] * pz + Mi[14];
      const n0 = this.nSign * nb[o], n1 = this.nSign * nb[o + 1], n2 = this.nSign * nb[o + 2];
      this.normal[v] = encodeOctNormal(Mi[0] * n0 + Mi[4] * n1 + Mi[8] * n2, Mi[1] * n0 + Mi[5] * n1 + Mi[9] * n2, Mi[2] * n0 + Mi[6] * n1 + Mi[10] * n2);   // (a rigid inverse: still unit length)
    }
    // the panels: across each row, the skirt's surface at their columns (its width over the row's length round),
    // out along its outward normal by their standoff, which runs from the waist's to the hips' to the hem's
    const sV2 = this.cfg.subV, PT = [0, 0, 0], most = this.panels.reduce((m, pn) => Math.max(m, pn.rows), 0), round = (this.round ??= new Float64Array(R));
    for (let r = 0; r < most; r++) { let A = 0; for (let p = 3 * r * U, end = p + 3 * U, q = end - 3; p < end; q = p, p += 3) { const dx = grid[p] - grid[q], dy = grid[p + 1] - grid[q + 1], dz = grid[p + 2] - grid[q + 2]; A += Math.sqrt(dx * dx + dy * dy + dz * dz); } round[r] = A; }
    for (const pn of this.panels) {
      for (let r = 0; r < pn.rows; r++) {
        const wide = this.pwid(pn, r) / round[r];
        // (the skirt ends at the apron's edge, wherever that is now: gathered, there is more of it beneath than what is always left out, and it came through along the folds)
        if (pn.own && r + 1 < pn.rows) {
          const all = Math.min(1, (pn.rows - 2 - r) / 6), sink = all < 1 ? 0.01 : 0;   // (less and less over its last rows, for the skirt goes on below it; and drawn in a little there)
          const half = 0.5 * wide - 0.35 / U;
          for (let u = 0; u <= U; u++) {
            const d = ((u / U - pn.u + 1.5) % 1) - 0.5; if (Math.abs(d) >= half) continue;
            const ux = ((pn.u + d + ((d < 0 ? -half : half) - d) * all + 1) % 1) * U, a = Math.floor(ux) % U, t = ux - Math.floor(ux), e = 3 * (r * (U + 1) + u), p = 3 * (r * U + a), q = 3 * (r * U + (a + 1) % U);
            const gx = grid[p] * (1 - t) + grid[q] * t + sink * nb[p], gy = grid[p + 1] * (1 - t) + grid[q + 1] * t + sink * nb[p + 1], gz = grid[p + 2] * (1 - t) + grid[q + 2] * t + sink * nb[p + 2];
            pos[e] = Mi[0] * gx + Mi[4] * gy + Mi[8] * gz + Mi[12]; pos[e + 1] = Mi[1] * gx + Mi[5] * gy + Mi[9] * gz + Mi[13]; pos[e + 2] = Mi[2] * gx + Mi[6] * gy + Mi[10] * gz + Mi[14];
          }
        }
        const f = r / sV2, o3 = pn.off, d = f <= 1 ? o3[0] + (o3[1] - o3[0]) * f : o3[1] + (o3[2] - o3[1]) * Math.min(1, (r - sV2) / Math.max(1, R - 1 - sV2));
        for (let k = 0; k < pn.K; k++) {
          const uf = (pn.u + (k / (pn.K - 1) - 0.5) * wide + 1) % 1, ux = uf * U, u0 = Math.floor(ux) % U, u1 = (u0 + 1) % U, t = ux - Math.floor(ux);
          const a0 = 3 * (r * U + u0), a1 = 3 * (r * U + u1), v = pn.v0 + r * pn.K + k;
          // (outward: the computed normals face in)
          const nx = -(nb[a0] * (1 - t) + nb[a1] * t), ny = -(nb[a0 + 1] * (1 - t) + nb[a1 + 1] * t), nz = -(nb[a0 + 2] * (1 - t) + nb[a1 + 2] * t);
          let px = grid[a0] * (1 - t) + grid[a1] * t + nx * d, py = grid[a0 + 1] * (1 - t) + grid[a1 + 1] * t + ny * d, pz = grid[a0 + 2] * (1 - t) + grid[a1 + 2] * t + nz * d;
          if (this.seatF) { PT[0] = px; PT[1] = py; PT[2] = pz; seatPush(PT, 0, this.seatF, this.seatGap + 0.004); px = PT[0]; py = PT[1]; pz = PT[2]; }
          pos[3 * v] = Mi[0] * px + Mi[4] * py + Mi[8] * pz + Mi[12]; pos[3 * v + 1] = Mi[1] * px + Mi[5] * py + Mi[9] * pz + Mi[13]; pos[3 * v + 2] = Mi[2] * px + Mi[6] * py + Mi[10] * pz + Mi[14];
          this.normal[v] = encodeOctNormal(Mi[0] * nx + Mi[4] * ny + Mi[8] * nz, Mi[1] * nx + Mi[5] * ny + Mi[9] * nz, Mi[2] * nx + Mi[6] * ny + Mi[10] * nz);
        }
      }
    }
  }
}

let strideAt = 0;
const STRIDES = new Map();   // each outfit's skirt over one stride (Skirt.stride)
/** One stride, worked out by the sheet on a double of its wearer who stands, then walks: after a stride and a half, 30 pictures a second of the next. */
class Stride {
  constructor(sk) {
    const w = sk.av, av = this.av = new w.constructor(w.body, w.mesh, []);
    Object.assign(av, { outfit: w.outfit, clip: w.clip, map: w.map, foot: w.foot, clip2: w.clip2, map2: w.map2, foot2: w.foot2, k: 0, kTarget: 0 });
    this.clip = w.clip2; this.size = sk.position.length; this.n = Math.max(8, Math.round(this.clip.duration * 30)); this.per = 2; this.dt = this.clip.duration / this.n / this.per;
    this.sk = new Skirt({ setCloth() {}, updateCloth() {} }, av, {}, sk.opts); this.at = 0; this.frames = []; this.ready = false;
  }
  #keep() {
    const S = this.sk, x = S.sim.x, T = invert(S.frames().head), y = new Float32Array(x.length);
    for (let k = 0; k < x.length; k += 4) for (let a = 0; a < 3; a++) y[k + a] = T[a] * x[k] + T[4 + a] * x[k + 1] + T[8 + a] * x[k + 2] + T[12 + a];
    return { p: S.position.slice(), n: S.normal.slice(), x: y };
  }
  make(ms) {
    const t0 = performance.now(); if (t0 - strideAt < 12) return;     // (one of them at a time, once a picture, however many wait)
    const { av, sk, dt, per, n } = this, STAND = 40, WARM = Math.round(1.5 * n) * per;
    while (performance.now() - t0 < ms && !this.ready) {
      const q = this.at++, walk = q - STAND;
      if (walk >= 0) { av.k = av.kTarget = Math.min(1, walk / 20); av.pos = [0, 0, 0.8 * walk * dt]; }
      av.update(walk * dt, dt); sk.update(dt);
      if (walk === -1) this.stand = this.#keep();
      if (walk >= WARM && (walk - WARM) % per === 0) { this.frames[((walk / per) % n)] = this.#keep(); if (walk - WARM === (n - 1) * per) { this.ready = true; this.wide = av.onCloth && { L: av.onCloth.L, R: av.onCloth.R }; this.av = this.sk = null; } }
    }
    this.took = (this.took ?? 0) + performance.now() - t0; strideAt = performance.now();
  }
}

/**
 * A test (scene player, Avatar panel): n dancers of one body in a ring, each with a skirt, playing a
 * clip and, with spin, twirling (a turn a second for 2 s in every 5, each a little out of step).
 */
const DANCERS = ['dancer_red', 'dancer_blue', 'dancer_gold'];
export const SKIRT_COLOURS = [[0.45, 0.03, 0.04], [0.04, 0.12, 0.35], [0.5, 0.35, 0.03], [0.05, 0.25, 0.08], [0.3, 0.05, 0.3], [0.6, 0.6, 0.58]];
export class SkirtTest {
  constructor(renderer, Avatar) { this.r = renderer; this.Avatar = Avatar; this.items = []; this.spin = true; this.t = 0; }
  async start({ body = null, n = 1, mode = 'verlet', kind = null, clip = 'style_wigglehips', at = [0, 0, 0], yaw = 0, spin = true, length = null } = {}) {
    this.stop(); this.spin = spin;
    const items = [];
    for (let k = 0; k < n; k++) {
      const av = await this.Avatar.load(body || DANCERS[k % DANCERS.length]);
      try { await av.setClip(clip); } catch (e) { console.warn('skirt test: clip', clip, e.message); await av.setClip('style_neutral'); }
      const a = (2 * Math.PI * k) / n, rad = n > 1 ? 1.4 : 0;
      av.pos = [at[0] + rad * Math.sin(a + yaw), at[1], at[2] + rad * Math.cos(a + yaw)]; av.yaw = yaw + (n > 1 ? a : 0); av.t0 = performance.now() / 1000 - k * 0.37;
      av.update(0, 1 / 60);
      const gpu = this.r.addAvatar(av), sk = av.outfit?.skirt;
      if (gpu.skirt) { gpu.skirt.remove(); gpu.skirt = null; }   // (a dancer's own, made by the renderer: this test's instead, in the chosen mode)
      const skirt = new Skirt(this.r, av, gpu, { mode, kind: kind || sk?.kind || 'circle', colour: sk?.colour || SKIRT_COLOURS[k % SKIRT_COLOURS.length], length: length || sk?.length || 0.6 });
      items.push({ av, gpu, skirt, phase: k * 0.7, w: 0 });
    }
    this.items = items; this.t = 0;
    return items.length;
  }
  stop() { for (const it of this.items) { it.skirt.remove(); this.r.removeAvatar(it.gpu); } this.items = []; }
  /** The twirl's turn rate (rad/s) at time t: up over 0.4 s, a turn a second for 2 s, down, still. */
  static twirl(t) { const c = ((t % 5) + 5) % 5, W = 2 * Math.PI, ease = (u) => u * u * (3 - 2 * u); return c < 0.4 ? W * ease(c / 0.4) : c < 2.4 ? W : c < 2.8 ? W * (1 - ease((c - 2.4) / 0.4)) : 0; }
  update(now, dt, lightsAt = null) {
    this.t += dt;
    for (const it of this.items) {
      const av = it.av;
      if (this.spin) { it.w = SkirtTest.twirl(this.t + it.phase); av.yaw += it.w * dt; }
      av.update(now / 1000 - av.t0, dt);
      const L = lightsAt ? lightsAt(av.pos) : null;
      this.r.updateAvatar(it.gpu, L ? L.indoor : 0, L ? L.lights : [0, 0]);
      it.skirt.update(dt);
    }
  }
  /** Timing (docs/skirt-physics.md): `frames` frames of 1/60 s run straight through after `warm`, the
   *  dancers posed, twirling, as in update. -> ms a frame for all the skirts: sim alone, and sim + mesh + upload. */
  benchmark(frames = 300, warm = 120) {
    const dt = 1 / 60; let t = performance.now(), sim = 0, all = 0;
    for (let i = 0; i < warm + frames; i++) {
      t += dt * 1000; this.t += dt;
      for (const it of this.items) {
        const av = it.av; if (this.spin) { it.w = SkirtTest.twirl(this.t + it.phase); av.yaw += it.w * dt; }
        av.update(t / 1000 - av.t0, dt); this.r.updateAvatar(it.gpu, 0, [0, 0]);
        const a = performance.now(); it.skirt.update(dt); const b = performance.now();
        if (i >= warm) { all += b - a; sim += it.skirt.lastSim; }
      }
    }
    return { n: this.items.length, mode: this.items[0]?.skirt.mode, simMs: +(sim / frames).toFixed(3), totalMs: +(all / frames).toFixed(3) };
  }
  /** Per frame, ms on the CPU over the last 30 frames: all skirts (sim + mesh + upload), and the sim alone. */
  stats() { let all = 0, sim = 0; for (const it of this.items) { all += it.skirt.msAvg; sim += it.skirt.simAvg; } return { n: this.items.length, ms: all, simMs: sim }; }
}
