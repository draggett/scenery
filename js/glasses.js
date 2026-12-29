// Spectacles and dark glasses (PLAN.md stage G; Dave, 4 Dec: "various kinds of spectacles, including
// dark glasses ... styles for men and women"). Made here from a few numbers per style (nothing
// downloaded), fitted to each head from its landmarks (data/head-anchors.json, on the head's own
// positions: warped to your face shape if you have one), and skinned rigidly to the head bone, so the
// renderer draws them with the avatar (js/mesh-gpu.js setAccessory: shadows, mirror, self view).
//
// The head's frame (from the landmarks): x across (towards the subject's left), y up, z out of the face;
// everything below is in metres in that frame, then taken back to the mesh's rest space.

import { anchorPoint } from './head-anchors.js';
import { encodeOctNormal } from './splat-format.js';
import { headFrame } from './hair-colour.js';

/**
 * Styles. Lens outline: a superellipse |x/a|^n + |y/b|^n = 1 (n 2: an ellipse, larger: squarer; nTop for
 * the upper half), then lift (cat-eye: the outer upper corner swept up, m); or pts, a traced outline
 * ([xn, yn] round from the outer edge over the top, a smooth closed curve through them). dy: the lenses'
 * middles that far above the pupils' height (m; default 2 mm); bridgeY, bridge2: the bridge's and a
 * second straight bar's heights, as shares of b (bridge2 true: 0.88); both bars end on the rims. a, b: half width and height, rim: the frame's
 * half width in the lens's plane, depth: its half depth (m; all for an outer-eye-corner distance of
 * 9.2 cm, scaled with the head). brow: the rim's upper half that much thicker (browline). rims: 'full',
 * 'half' (top only, a nylon line below) or 'none' (rimless: the lens edge). wrap: one shield across both eyes, curved round the face (sports).
 * women: a style mostly worn by women (any style fits anyone); sun: a sunglasses shape (the lobby lists
 * them apart, and gives them dark lenses if clear ones were chosen).
 */
export const GLASSES_STYLES = {
  none: { label: 'none' },
  rect: { label: 'rectangular, metal', n: 4.5, a: 0.0255, b: 0.0165, rim: 0.0011 },
  round: { label: 'round, metal', n: 2, a: 0.0215, b: 0.0205, rim: 0.001 },
  oval: { label: 'small oval, metal', n: 2.4, a: 0.0225, b: 0.0145, rim: 0.0009 },
  halfrim: { label: 'half-rim, reading', n: 4, a: 0.025, b: 0.0145, rim: 0.0012, rims: 'half' },
  rimless: { label: 'rimless', n: 3, a: 0.025, b: 0.0165, rim: 0.0011, rims: 'none' },
  acetate: { label: 'bold, acetate', n: 5, a: 0.026, b: 0.019, rim: 0.0026, depth: 0.0019, bridgeLow: true },
  browline: { label: 'browline', n: 4, a: 0.0255, b: 0.018, rim: 0.0011, brow: 2.4 },
  cateye: { label: 'cat-eye', n: 3.2, a: 0.0265, b: 0.0175, rim: 0.0022, depth: 0.0016, lift: 0.01, bridgeLow: true, women: true },
  // (aviator: the outline traced from Dave's photograph of a classic gold one, outer edge first, then over
  // the top, the inner edge and the bottom; xn +1 outer, yn +1 top: an arched top highest towards the nose,
  // a tight inner top corner, the inner edge sweeping down and away from the nose, a broad flattish outer
  // edge, the lowest point just inside the middle; its middle 4 mm under the pupils)
  aviator: { label: 'aviator', sun: true, a: 0.0285, b: 0.024, dy: -0.004, rim: 0.001, bridgeY: 0.62, bridge2: 0.93,
    pts: [[0.98, 0.15], [0.93, 0.5], [0.74, 0.78], [0.38, 0.94], [-0.21, 0.98], [-0.67, 0.91], [-0.92, 0.75], [-0.99, 0.57], [-0.93, 0.15],
      [-0.77, -0.36], [-0.54, -0.71], [-0.21, -0.94], [0.08, -1], [0.44, -0.94], [0.74, -0.71], [0.91, -0.28]] },
  biground: { label: 'large round', sun: true, n: 2.1, a: 0.0285, b: 0.0275, rim: 0.0021, depth: 0.0016, bridgeLow: true, women: true },
  wrap: { label: 'sports wrap', sun: true, n: 3, a: 0.027, b: 0.02, rim: 0.0016, depth: 0.0014, wrap: true },
};
/** Frame colours (linear RGB; tortoiseshell: a mottled pattern of its own, js/mesh-gpu.js material 12). */
export const FRAME_COLOURS = {
  black: [0.02, 0.02, 0.022], tortoiseshell: [0.12, 0.05, 0.015], gold: [0.55, 0.38, 0.12], silver: [0.5, 0.5, 0.52],
  gunmetal: [0.12, 0.12, 0.13], red: [0.4, 0.02, 0.02], navy: [0.02, 0.04, 0.16], white: [0.75, 0.75, 0.72],
};
/** Lenses: tint (linear RGB), opacity (0 clear .. 1 black), mirror (the sky's reflection's share),
 *  gradient (darker at the top, clear at the bottom), mirrorTint (a mirror coating's colour). */
export const LENSES = {
  clear: { tint: [0.9, 0.95, 0.95], opacity: 0.0, mirror: 0.0 },
  'light tint': { tint: [0.35, 0.3, 0.25], opacity: 0.35, mirror: 0.02 },
  dark: { tint: [0.015, 0.016, 0.014], opacity: 0.95, mirror: 0.03 },
  'dark brown': { tint: [0.06, 0.03, 0.012], opacity: 0.93, mirror: 0.03 },
  'dark green': { tint: [0.02, 0.04, 0.02], opacity: 0.93, mirror: 0.03 },
  gradient: { tint: [0.03, 0.025, 0.02], opacity: 0.92, mirror: 0.03, gradient: true },
  'mirrored blue': { tint: [0.01, 0.01, 0.012], opacity: 0.97, mirror: 0.75, mirrorTint: [0.35, 0.6, 1.0] },
  'mirrored silver': { tint: [0.01, 0.01, 0.012], opacity: 0.97, mirror: 0.7, mirrorTint: [0.9, 0.9, 0.9] },
};

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => mul(a, 1 / (Math.hypot(a[0], a[1], a[2]) || 1));
const HEADISH = /Head|Jaw|Eye|Brow|Lip|Mouth|Cheek|Nose|Blink|Tongue/;

/**
 * The glasses for avatar av in style `styleName` (a GLASSES_STYLES key), fitted to its head.
 * anchors: its landmark anchors; P: the rest-space positions to fit to (yours if reshaped).
 * -> { position, normal, uv, boneIdx, weights, index, parts: [{ first, count, kind: 'frame' | 'lens' }], fit }
 *    or null (no such style, or the landmarks are missing).
 */
export function buildGlasses(av, anchors, P, styleName) {
  const st = GLASSES_STYLES[styleName];
  if (!st || !(st.n || st.pts) || !anchors) return null;
  const mesh = av.mesh;
  const at = (i) => { const a = anchors[i]; return a ? anchorPoint(mesh, P, { t: a[0], u: a[1], v: a[2] }) : null; };
  const L = {};
  for (const i of [33, 263, 133, 362, 468, 473, 168, 6, 1, 10, 152, 234, 454]) { L[i] = at(i); if (!L[i]) return null; }
  // the frame: across from the right eye's outer corner to the left's, up (made
  // square to across), forward out of the face (towards the nose tip)
  const ax = norm(sub(L[263], L[33]));
  // (up: the rest pose's upright, +z in a Rocketbox mesh (3ds Max: z up; the figure stands at z 0..1.74);
  // the chin-to-forehead line leans back with the forehead and tipped the arms up towards the ears)
  let up = [0, 0, 1]; up = norm(sub(up, mul(ax, dot(up, ax))));
  let fw = cross(ax, up);
  const mid = mul(add(L[33], L[263]), 0.5);
  if (dot(sub(L[1], mid), fw) < 0) fw = mul(fw, -1);
  // origin: between the pupils
  const O = mul(add(L[468], L[473]), 0.5);
  const loc = (p) => { const d = sub(p, O); return [dot(d, ax), dot(d, up), dot(d, fw)]; };
  const world = (q) => add(O, add(mul(ax, q[0]), add(mul(up, q[1]), mul(fw, q[2]))));
  // scale: the head's outer eye corners against an average 9.2 cm (Rocketbox heads are in metres)
  const k = Math.hypot(...sub(L[263], L[33])) / 0.092;
  const pupils = [loc(L[468]), loc(L[473])], px = (Math.abs(pupils[0][0]) + Math.abs(pupils[1][0])) / 2;
  const py = (pupils[0][1] + pupils[1][1]) / 2, eyeZ = Math.max(pupils[0][2], pupils[1][2]);
  const bridgeSkin = loc(L[168]);
  // the lenses: a little outside the pupils (frames' centres usually are), their middles a little
  // above; their inner edges at least a bridge's width apart
  const a = st.a * k, b = st.b * k, sc = Math.min(1.15, Math.max(0.9, k)), rim = st.rim * sc, depth = (st.depth ?? st.rim) * sc;
  let cx = px + 0.002 * k;
  const bridgeHalf = 0.0085 * k;
  if (!st.wrap && cx - a < bridgeHalf) cx = bridgeHalf + a;
  const cy = py + (st.dy ?? 0.002) * k;
  // the lens plane: 12 mm in front of the corneas (vertex distance), and in front of the nose's bridge
  // (thick rims a little further out)
  const z0 = Math.max(eyeZ + 0.012 * k, bridgeSkin[2] + 0.004 * k) + Math.max(0, depth - 0.001);
  // face form (5 degrees: the outer edges back) and pantoscopic tilt (8 degrees: the lower edges in);
  // a sports shield: curved round the face instead, its ends 3 cm back
  const ff = Math.tan((5 * Math.PI) / 180), pt = Math.tan((8 * Math.PI) / 180);
  const W = cx + a * 1.05, wrapK = (0.028 * k) / (W * W);
  const lensZ = st.wrap ? (x, y) => z0 + 0.004 * k - wrapK * x * x + pt * (y - cy) : (x, y) => z0 - ff * Math.max(0, Math.abs(x) - (cx - a)) + pt * (y - cy);

  // the head's skin beside the arms (to keep them clear of it): rest-space vertices on head bones
  const bones = mesh.skeleton.bones, headBone = bones.findIndex((bn) => / Head$/.test(bn.name));
  if (headBone < 0) return null;
  const dom = (v) => { let bw = -1, bb = 0; for (let j = 0; j < 4; j++) { const w = (mesh.weights[v] >> (8 * j)) & 255; if (w > bw) { bw = w; bb = (mesh.boneIdx[v] >> (8 * j)) & 255; } } return bb; };
  const isHead = new Uint8Array(bones.length); bones.forEach((bn, i) => { isHead[i] = HEADISH.test(bn.name) ? 1 : 0; });
  // (not the hair cards, nor the lashes: alpha-tested materials; a bald clone keeps their vertices)
  const card = new Uint8Array(mesh.V);
  for (const mt of mesh.materials) if (mt.flags & 2) for (let t = mt.first; t < mt.first + mt.count; t++) card[mesh.index[t]] = 1;
  // the ears (as js/hair-head.js: what sticks out furthest sideways at ear height, behind the face): the
  // top of each, where the arm passes over it
  const F = headFrame(mesh, anchors, P);
  if (!F) return null;
  const side = [], earPts = [[], []];
  for (let v = 0; v < mesh.V; v++) {
    if (card[v] || !isHead[dom(v)]) continue;
    const p = [P[3 * v], P[3 * v + 1], P[3 * v + 2]], q = loc(p);
    const ear = Math.abs(F.x(p)) > 0.86 && F.u(p) > -2.4 && F.u(p) < 0.3 && F.z(p) < -0.95;
    if (ear) { (earPts[q[0] < 0 ? 0 : 1]).push(q); continue; }
    if (q[1] > cy - 0.07 * k && q[1] < cy + 0.06 * k && q[2] < z0) side.push(q);
  }
  // the ears, by slicing the head (Dave, 4 Dec: "the bald heads should be helpful for measuring the ear
  // positions as they protrude outwards from the skull"): horizontal slices through its triangles (dense
  // even on a low-poly head), each side's outline as how far out it reaches against depth; an ear is
  // where that bulges more than 5 mm beyond a line from just in front of it (the face's edge by the
  // tragus, landmarks 234 / 454) to 6.5 cm behind. -> per side { top, front, back(y) } or null
  const lp = new Map(), lpos = (v) => { let q = lp.get(v); if (!q) { q = loc([P[3 * v], P[3 * v + 1], P[3 * v + 2]]); lp.set(v, q); } return q; };
  const tris = [];
  for (const mt of mesh.materials) {
    if (mt.flags & 2) continue;
    for (let t = mt.first; t < mt.first + mt.count; t += 3) { const a = mesh.index[t], b2 = mesh.index[t + 1], c = mesh.index[t + 2]; if (isHead[dom(a)] && isHead[dom(b2)] && isHead[dom(c)]) tris.push([lpos(a), lpos(b2), lpos(c)]); }
  }
  const slice = (y, sgn, z0s, z1s) => {
    const out = [];   // [z, x] where the triangles cross height y, on side sgn, z0s > z > z1s
    for (const T of tris) for (let e = 0; e < 3; e++) {
      const p0 = T[e], p1 = T[(e + 1) % 3];
      if ((p0[1] - y) * (p1[1] - y) > 0 || p0[1] === p1[1]) continue;
      const u = (y - p0[1]) / (p1[1] - p0[1]), x = (p0[0] + (p1[0] - p0[0]) * u) * sgn, z = p0[2] + (p1[2] - p0[2]) * u;
      if (x > 0 && z < z0s && z > z1s) out.push([z, x]);
    }
    return out;
  };
  const earOf = (sgn) => {
    const e = loc(sgn < 0 ? L[234] : L[454]), zf = e[2] + 0.008 * k, zb = e[2] - 0.065 * k;
    const rows = [];
    for (let y = e[1] - 0.02 * k; y < e[1] + 0.07 * k; y += 0.002 * k) {
      const pts = slice(y, sgn, zf + 0.004 * k, zb - 0.004 * k); if (pts.length < 4) continue;
      const near = (z0) => pts.reduce((m, [z, x]) => (Math.abs(z - z0) < 0.004 * k ? Math.max(m, x) : m), 0);
      const xf = near(zf), xb = near(zb); if (!xf || !xb) continue;
      let best = 0, f = null, bk = null;
      for (const [z, x] of pts) { const ref = xb + ((xf - xb) * (z - zb)) / (zf - zb), d = x - ref; if (d > best) best = d; if (d > 0.005 * k) { f = f === null ? z : Math.max(f, z); bk = bk === null ? z : Math.min(bk, z); } }
      rows.push({ y, bump: best, front: f, back: bk });
    }
    // the ear: the run of slices with a bump, up from the tragus' height; its top the highest of them
    const start = rows.findIndex((r) => r.y >= e[1] - 0.004 * k && r.bump > 0.005 * k);
    if (start < 0) return null;
    let i = start; while (i + 1 < rows.length && rows[i + 1].bump > 0.005 * k) i++;
    return { top: rows[i].y, rows: rows.filter((r) => r.front !== null) };
  };
  const ears = [earOf(-1), earOf(1)];
  // (both found: the same top for both, the lower: ears are level, and where they differed it was the
  // run of slices going on up into the skull's own curve on one side, 1.5 cm on female_adult_05, the arm
  // then stopping above the ear)
  if (ears[0] && ears[1]) ears[0].top = ears[1].top = Math.min(ears[0].top, ears[1].top);

  // how far out the skin reaches on one side (sgn) near height y and depth z
  const halfWidth = (sgn, y, z, r = 0.01 * k) => { let m = 0; for (const q of side) if (q[0] * sgn > 0 && Math.abs(q[1] - y) < r && Math.abs(q[2] - z) < r) m = Math.max(m, q[0] * sgn); return m; };

  // ---- geometry
  const pos = [], nrm = [], uv = [], idx = [], parts = [];
  const vert = (q, n, u = 0, w = 0) => { pos.push(world(q)); nrm.push(norm(add(mul(ax, n[0]), add(mul(up, n[1]), mul(fw, n[2]))))); uv.push([u, w]); return pos.length - 1; };
  const part = (kind, f) => { const first = idx.length; f(); if (idx.length > first) parts.push({ first, count: idx.length - first, kind }); };
  /** A tube along the points C (6 sides): its cross-section R(i) = [half width across, half depth]
   *  (or a number for both); open ends unless closed. uv: (along, round), for the tortoiseshell. */
  const tube = (C, R, closed = false) => {
    const S = 6, n = C.length, base = pos.length, rr = typeof R === 'number' ? () => [R, R] : R;
    let along = 0;
    for (let i = 0; i < n; i++) {
      const p = C[i], q0 = C[closed ? (i - 1 + n) % n : Math.max(0, i - 1)], q1 = C[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
      if (i) along += Math.hypot(...sub(p, C[i - 1]));
      const t = norm(sub(q1, q0));
      let n1 = norm(sub([0, 0, 1], mul(t, t[2]))); if (Math.abs(t[2]) > 0.9) n1 = norm(sub([0, 1, 0], mul(t, t[1])));
      const n2 = cross(t, n1), [rw, rd] = rr(i);
      for (let s = 0; s < S; s++) {
        const th = (2 * Math.PI * s) / S, c = Math.cos(th), sn = Math.sin(th);
        vert(add(p, add(mul(n1, c * rd), mul(n2, sn * rw))), norm(add(mul(n1, c / rd), mul(n2, sn / rw))), along * 60, s / S);
      }
    }
    const segs = closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const i0 = base + i * S, i1 = base + ((i + 1) % n) * S;
      for (let s = 0; s < S; s++) { const s1 = (s + 1) % S; idx.push(i0 + s, i1 + s, i1 + s1, i0 + s, i1 + s1, i0 + s1); }
    }
  };
  /** A lens's outline (sgn: which eye; for a shield, both): [{ p: [x, y, z], xn, yn }…], xn +1 at the
   *  outer edge, yn +1 at the top. */
  // (a traced outline: a closed Catmull-Rom curve through its points, resampled evenly along its length)
  const traced = st.pts && (() => {
    const P0 = st.pts, M = P0.length, dense = [];
    for (let i = 0; i < M; i++) {
      const p0 = P0[(i - 1 + M) % M], p1 = P0[i], p2 = P0[(i + 1) % M], p3 = P0[(i + 2) % M];
      for (let j = 0; j < 16; j++) {
        const t = j / 16, t2 = t * t, t3 = t2 * t;
        dense.push([0, 1].map((d) => 0.5 * (2 * p1[d] + (-p0[d] + p2[d]) * t + (2 * p0[d] - 5 * p1[d] + 4 * p2[d] - p3[d]) * t2 + (-p0[d] + 3 * p1[d] - 3 * p2[d] + p3[d]) * t3)));
      }
    }
    const len = [0]; for (let i = 1; i <= dense.length; i++) len.push(len[i - 1] + Math.hypot(...[0, 1].map((d) => dense[i % dense.length][d] - dense[i - 1][d])));
    return (u) => {   // u 0..1 round the outline
      const L0 = u * len[dense.length]; let i = 1; while (i < dense.length && len[i] < L0) i++;
      const f = (L0 - len[i - 1]) / (len[i] - len[i - 1] || 1), q0 = dense[i - 1], q1 = dense[i % dense.length];
      return [q0[0] + (q1[0] - q0[0]) * f, q0[1] + (q1[1] - q0[1]) * f];
    };
  })();
  const outline = (sgn, inset = 0, N = 64) => {
    const out = [];
    for (let i = 0; i < N; i++) {
      if (traced) {
        const [xn, yn] = traced(i / N), x = (a - inset) * xn, Y = cy + (b - inset) * yn, X = sgn * (cx + x);
        out.push({ p: [X, Y, lensZ(X, Y)], xn, yn }); continue;
      }
      const th = (2 * Math.PI * i) / N, c = Math.cos(th), s = Math.sin(th), n = s > 0 && st.nTop ? st.nTop : st.n;
      const xn = Math.sign(c) * Math.abs(c) ** (2 / n);
      let yn = Math.sign(s) * Math.abs(s) ** (2 / n);
      let X, Y;
      if (st.wrap) {
        // one shield: x across both eyes; a notch up over the nose
        X = (W - inset) * xn; Y = cy + (b * 1.1 - inset) * yn;
        if (yn < 0) Y += b * 0.95 * Math.exp(-((X / (0.013 * k)) ** 2)) * Math.min(1, -yn * 3);
      } else {
        const x = (a - inset) * xn; Y = cy + (b - inset) * yn;
        if (st.lift && yn > 0 && xn > 0) Y += st.lift * k * xn ** 3 * yn;                           // cat-eye: swept up
        X = sgn * (cx + x);
      }
      out.push({ p: [X, Y, lensZ(X, Y)], xn, yn });
    }
    return out;
  };
  const sides = st.wrap ? [1] : [-1, 1];
  const rimR = (O) => (i) => { const g = st.brow && O[i].yn > 0 ? 1 + (st.brow - 1) * Math.min(1, O[i].yn * 2.5) : 1; return [rim * g, depth * Math.max(1, g * 0.8)]; };
  // rims
  part('frame', () => {
    for (const sgn of sides) {
      const O = outline(sgn);
      const rims = st.rims || 'full';
      if (rims === 'full' && !st.wrap) tube(O.map((o) => o.p), rimR(O), true);
      else if (rims === 'none') tube(O.map((o) => o.p), 0.00035 * sc, true);           // rimless: the lens's edge
      else {
        // the top only (half-rim; the shield's brow), a fine nylon line below (half-rim)
        const top = O.filter((o) => o.yn > -0.12), start = O.findIndex((o, i) => o.yn > -0.12 && O[(i - 1 + O.length) % O.length].yn <= -0.12);
        const run = []; for (let i = 0; i < O.length; i++) { const o = O[(start + i) % O.length]; if (o.yn <= -0.12) break; run.push(o); }
        tube(run.map((o) => o.p), rimR(run));
        if (!st.wrap) tube(O.map((o) => o.p), 0.00025 * sc, true);
        void top;
      }
    }
  });
  // the bridge: an arch between the lenses' inner edges, over the nose's bridge (low and thick on
  // acetate frames, a keyhole); aviators a straight bar above it too. Each ends on the rims, where the
  // lens's inner edge is at its height (Dave: "the horizontal bars between the two lenses should stop at
  // the lenses")
  const O1 = outline(1);
  const innerX = (y, fb) => {
    let best = null;
    for (let i = 0; i < O1.length; i++) {
      const p = O1[i].p, q = O1[(i + 1) % O1.length].p;
      if ((p[1] - y) * (q[1] - y) > 0 || p[1] === q[1]) continue;
      const x = p[0] + ((q[0] - p[0]) * (y - p[1])) / (q[1] - p[1]);
      if (x < cx && (best === null || x < best)) best = x;
    }
    return best ?? fb;
  };
  part('frame', () => {
    if (st.wrap) return;
    const yb = cy + b * (st.bridgeY ?? (st.bridgeLow ? 0.2 : 0.45)), xi = innerX(yb, cx - a * 0.95), zb = Math.max(lensZ(xi, yb), bridgeSkin[2] + 0.003 * k), C = [];
    for (let i = 0; i <= 12; i++) { const u = i / 12, x = -xi + 2 * xi * u; C.push([x, yb + (st.bridgeLow ? 0.005 : 0.003) * k * Math.sin(Math.PI * u), zb + 0.001 * k * Math.sin(Math.PI * u)]); }
    tube(C, st.bridgeLow ? () => [rim * 0.8, depth] : rim * 0.9);
    if (st.bridge2) {
      const y2 = cy + b * (st.bridge2 === true ? 0.88 : st.bridge2), x2 = innerX(y2, cx - a * 0.55), C2 = [];
      for (let i = 0; i <= 12; i++) { const u = i / 12, x = -x2 + 2 * x2 * u; C2.push([x, y2, Math.max(lensZ(x2, y2), bridgeSkin[2] + 0.004 * k) + 0.0005 * k]); }
      tube(C2, rim * 0.85);
    }
  });
  // the arms: from a hinge at each lens's outer edge back to the ear, ending behind its upper part
  const fit = { k, z0, cx, cy, a, b, arms: [] };
  // where each arm ends: in the ear's upper part, 7 mm under its top, and only half way across it (Dave,
  // 4 Dec, from a photograph: "the arm runs to just below the top of the ear, behind the ear lobe and
  // hair"; then "still too far above the ear and only need to extend as far as the half way point
  // across the ear"; then "a little too low"), half way between the ear's front and back edges at that
  // height, the same depth both sides (their mean: one ear's edges were 1.7 cm forward of the other's).
  // No ear found: from the face's edge by the tragus (landmarks 234, 454) and an ear's usual
  // proportions, 9 mm above it, 3.5 cm behind it
  const hy = cy + b * 0.45;
  const ends = [-1, 1].map((sgn) => {
    const ear = loc(sgn < 0 ? L[234] : L[454]), E2 = ears[sgn < 0 ? 0 : 1];
    let ey = Math.min(hy, ear[1] + 0.009 * k), ez = ear[2] - 0.035 * k, earFront = null;
    if (E2) {
      ey = Math.min(hy, E2.top - 0.007 * k);
      const r = E2.rows.reduce((m, q) => (!m || Math.abs(q.y - ey) < Math.abs(m.y - ey) ? q : m), null);
      if (r && Math.abs(r.y - ey) < 0.006 * k) { ez = (r.front + r.back) / 2; earFront = r.front; }
    }
    return { ear, ey, ez, earFront };
  });
  if (ends[0].earFront !== null && ends[1].earFront !== null) ends[0].ez = ends[1].ez = (ends[0].ez + ends[1].ez) / 2;
  fit.ears = ears.map((x) => x && { top: x.top });
  part('frame', () => {
    for (const sgn of [-1, 1]) {
      const { ear, ey, ez, earFront } = ends[sgn < 0 ? 0 : 1];
      const hx = st.wrap ? W : cx + a + rim * 0.5, hz = lensZ(sgn * hx, hy) - 0.002 * k;
      // the arm starts at the lens's outer edge (a short endpiece, the hinge just behind it: Dave, 4 Dec,
      // "on real glasses the arms go back much closer to the lenses"; the frame's front had reached out
      // to the temples) and angles out as it goes back, each point 2 mm clear of the skin beside it (not
      // the ear's rim: it rests in the groove above the ear, at the side of the head there)
      const ex = hx + 0.003 * k, hz2 = hz - 0.003 * k, C = [[sgn * hx, hy, hz], [sgn * ex, hy, hz2]];
      const N = 12, xs = [], ps = [];
      for (let i = 1; i <= N; i++) {
        const u = i / N, y = hy + (ey - hy) * u, z = hz2 + (ez - hz2) * u;
        // (in front of the ear, 2 mm clear of the skin; behind its front edge, in the groove between ear
        // and head, so the ear hides it: 1 mm clear of the skull's side there, the innermost surface a
        // slice through the head at the arm's height crosses at that depth, the ear's own two surfaces
        // outside it; the tragus landmark's x had the arm sink into the scalp in front of the ear)
        const hw = halfWidth(sgn, y, z, 0.008 * k);
        const cut = slice(y, sgn, z + 0.006 * k, z - 0.006 * k).filter(([, x]) => x > Math.abs(ear[0]) * 0.6);
        const skull = cut.length ? Math.min(...cut.map(([, x]) => x)) : hw;
        // (behind the ear's front edge at the arm's height; in front of it, the skin's own side)
        const byEar = earFront !== null ? z < earFront - 0.002 * k : z < ear[2] + 0.004 * k, side0 = skull + (i === N ? -0.001 * k : rim + 0.001 * k);   // (the tip into the scalp: it showed through the ear)
        const clear = byEar ? side0 : hw + rim + 0.002 * k;
        xs.push(Math.max(ex, clear)); ps.push([y, z]);
      }
      // no kinks: the widest needed so far, eased (an arm is nearly straight)
      for (let i = 1; i < N - 2; i++) xs[i] = Math.max(xs[i], xs[i - 1] - 0.0015 * k);   // (not the tip: it goes in behind the ear)
      for (let i = N - 2; i >= 0; i--) xs[i] = Math.max(xs[i], xs[i + 1] - 0.004 * k * (1 + i / N));
      for (let i = 0; i < N; i++) C.push([sgn * xs[i], ps[i][0], ps[i][1]]);
      const xa = xs[N - 1];
      // acetate arms: flat and wider near the hinge
      const thick = Math.max(rim, depth) > 0.0015 * sc;
      tube(C, thick ? (i) => [Math.max(rim * 0.55, 0.0011 * sc), i < 5 ? depth * 1.3 : depth * 0.9] : rim * 1.05);
      fit.arms.push({ xw: xa, ey, ez, pts: C.map((q) => world(q)) });
    }
  });
  // lenses: fans inside the rims, bulging forward a little (a ~4 dioptre front curve); uv: (across,
  // up 0 at the bottom .. 1 at the top) for the gradient lenses
  part('lens', () => {
    for (const sgn of sides) {
      const O = outline(sgn, st.rims === 'none' ? 0 : rim * 0.4, 48);
      const ccx = st.wrap ? 0 : sgn * cx, ccy = st.wrap ? cy + b * 0.35 : cy, hb = st.wrap ? b * 1.1 : b;
      const bulge = (x, y) => 0.0012 * k * (1 - Math.min(1, ((x - ccx) / (st.wrap ? W : a)) ** 2 + ((y - ccy) / hb) ** 2));
      const v01 = (y) => Math.min(1, Math.max(0, (y - (cy - hb)) / (2 * hb)));
      const ci = vert([ccx, ccy, lensZ(ccx, ccy) + bulge(ccx, ccy)], [0, 0, 1], 0.5, v01(ccy));
      const first = pos.length;
      for (const { p } of O) vert([p[0], p[1], p[2] + bulge(p[0], p[1])], [st.wrap ? 2 * wrapK * p[0] : sgn * ff * 0.5, -pt * 0.5, 1], 0.5, v01(p[1]));
      for (let i = 0; i < O.length; i++) idx.push(ci, first + i, first + ((i + 1) % O.length));
    }
  });

  // ---- buffers (rest space; every vertex wholly on the head bone)
  const V = pos.length, position = new Float32Array(3 * V), normal = new Uint32Array(V), uvs = new Float32Array(2 * V);
  for (let i = 0; i < V; i++) { position.set(pos[i], 3 * i); normal[i] = encodeOctNormal(...nrm[i]); uvs.set(uv[i], 2 * i); }
  return {
    position, normal, uv: uvs, boneIdx: new Uint32Array(V).fill(headBone), weights: new Uint32Array(V).fill(255),
    index: Uint32Array.from(idx), parts, fit,
  };
}
