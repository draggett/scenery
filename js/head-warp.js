// The Rocketbox head warped to your face (PLAN.md stage P, the review of 3 Dec, step C).
//
// Inputs: the body's anchors (data/head-anchors.json, step A: where each of MediaPipe's 478
// landmarks lies on its head) and your landmarks in 3D (js/face-3d.js, step B). Your landmarks are
// brought onto the head by the similarity (scale, rotation, shift) that fits them best, on the
// reliable points (not the face's outline, whose landmarks follow the silhouette, nor those the views
// disagreed on); what is left is your shape's difference, d, at each anchor.
//
// The head then moves by a displacement field over its surface that meets d at the anchors (soft,
// weighted; alpha 1 meets them to ~1 mm, about MediaPipe's own noise: met to 0.4 mm, the nostrils'
// conflicting points folded the surface and showed the nostrils' insides, 3 Dec) and is otherwise as smooth as possible along the surface (bi-harmonic: the squared
// Laplacian of the displacement, on the head's vertices welded across texture seams), held at zero
// where the head meets the neck. Smoothness along the surface, not through space, keeps apart what
// is close in space but not on the surface (the upper and lower lips); the head's own detail (lip
// roll, eyelid creases) is kept, as only the smooth change is added to it. The pieces apart from the
// skin move rigidly: each eyeball with its eye opening, the teeth and tongue with the skin nearest
// them. Hair cards move with the scalp under them.

import { anchorPoint, headTriangles } from './head-anchors.js';
import { similarity } from './face-3d.js';

/** The face outline (its landmarks follow the silhouette) and the irises (on the eyeballs). */
const OVAL = new Set([10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109]);
const LIPS = new Set([61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146, 78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95]);
const LIDS = new Set([33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246, 263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466]);
// the nose: bridge, tip, wings and nostrils (MediaPipe's mesh)
const NOSE = new Set([1, 2, 4, 5, 6, 19, 20, 44, 45, 48, 49, 51, 59, 60, 64, 75, 79, 94, 97, 98, 99, 102, 115, 122, 125, 129, 131, 134, 141, 166, 168, 193, 195, 197, 198, 218, 219, 220, 235, 237, 238, 239, 240, 241, 242, 248, 250, 274, 275, 278, 279, 281, 289, 290, 294, 305, 309, 326, 327, 328, 331, 344, 351, 354, 358, 360, 370, 392, 417, 420, 438, 439, 440, 455, 456, 457, 458, 459, 460, 461, 462]);
/** MediaPipe's mesh is pulled toward an average face (a known change came out at ~0.48 of its size,
 *  3 Dec), most visibly in the nose and lips: their own shape (each landmark's difference from the
 *  feature's mean difference: width, projection, fullness, not where the feature sits) is scaled by
 *  these (Dave, 4 Dec: "boost the nose and lips a little"). Off: tried at nose 1.4, lips 1.3 on Dave's
 *  capture, his thin lips thinned to 5.5 mm (the avatar's 13.6) and the mouth's inside showed through in
 *  profile; the narrower nose showed more of the nostrils face-on, little else. To try again from the
 *  console: globalThis.__warpBoost = { nose, lips }, then reshape */
export const FEATURE_BOOST = { nose: 1, lips: 1 };
const EYE_RING = { L: [263, 362, 386, 374], R: [33, 133, 159, 145] };

/** The head's surface graph, once per mesh: welded nodes, their neighbours, pieces, the neck rim. */
export function graphOf(m) {
  if (m.__warpGraph) return m.__warpGraph;
  const tris = headTriangles(m), P = m.position, node = new Map(), nodes = [], nodeOf = new Int32Array(m.V).fill(-1);
  const keyOf = (v) => `${Math.round(P[v * 3] * 2e4)},${Math.round(P[v * 3 + 1] * 2e4)},${Math.round(P[v * 3 + 2] * 2e4)}`;
  for (const t of tris) for (let c = 0; c < 3; c++) {
    const v = m.index[t + c]; if (nodeOf[v] >= 0) continue;
    const k = keyOf(v); let n = node.get(k);
    if (n === undefined) { n = nodes.length; node.set(k, n); nodes.push([P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]); }
    nodeOf[v] = n;
  }
  const N = nodes.length, nb = Array.from({ length: N }, () => new Set()), edges = new Map();
  for (const t of tris) {
    const a = nodeOf[m.index[t]], b = nodeOf[m.index[t + 1]], c = nodeOf[m.index[t + 2]];
    for (const [x, y] of [[a, b], [b, c], [c, a]]) { if (x === y) continue; nb[x].add(y); nb[y].add(x); const k = x < y ? x * N + y : y * N + x; edges.set(k, (edges.get(k) || 0) + 1); }
  }
  // pieces (connected components): the largest is the skin
  const piece = new Int32Array(N).fill(-1); let np = 0;
  for (let s = 0; s < N; s++) {
    if (piece[s] >= 0) continue;
    const st = [s]; piece[s] = np;
    while (st.length) { const x = st.pop(); for (const y of nb[x]) if (piece[y] < 0) { piece[y] = np; st.push(y); } }
    np++;
  }
  const size = new Array(np).fill(0); for (let i = 0; i < N; i++) size[piece[i]]++;
  const skin = size.indexOf(Math.max(...size));
  // the rim: skin nodes on an open edge (used by one triangle) low on the head (the neck), held still
  const open = new Set(); for (const [k, n] of edges) if (n === 1) { open.add(Math.floor(k / N)); open.add(k % N); }
  const ys = nodes.map((p) => p[1]);
  const rim = new Uint8Array(N);
  // which way is up: from the chin to the top of the head in the rest pose is the model's y or z; use
  // the spread of open skin nodes: the neck rim is the open loop farthest from the face's centre
  const openSkin = [...open].filter((i) => piece[i] === skin);
  const centre = [0, 1, 2].map((c) => nodes.reduce((s, p) => s + p[c], 0) / N);
  if (openSkin.length) {
    const far = Math.max(...openSkin.map((i) => Math.hypot(nodes[i][0] - centre[0], nodes[i][1] - centre[1], nodes[i][2] - centre[2])));
    for (const i of openSkin) if (Math.hypot(nodes[i][0] - centre[0], nodes[i][1] - centre[1], nodes[i][2] - centre[2]) > far * 0.6) rim[i] = 1;
  }
  void ys;
  // inner surfaces (the mouth's inside, teeth, the nostrils' insides): a ray along the node's outward
  // normal meets the head again within 4 cm. They take the displacement of the outer skin nearest in
  // space, not along the surface (along the surface, the mouth's roof and the nostrils' insides moved
  // apart from the skin over them and showed through it: Dave's face on male_adult_08, 3 Dec)
  const nrm = nodes.map(() => [0, 0, 0]), T = [];
  for (const t of tris) {
    const a = nodeOf[m.index[t]], b = nodeOf[m.index[t + 1]], c = nodeOf[m.index[t + 2]];
    const A = nodes[a], e1 = [nodes[b][0] - A[0], nodes[b][1] - A[1], nodes[b][2] - A[2]], e2 = [nodes[c][0] - A[0], nodes[c][1] - A[1], nodes[c][2] - A[2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    for (const x of [a, b, c]) for (let k = 0; k < 3; k++) nrm[x][k] += n[k];
    T.push([A, e1, e2]);
  }
  const hits = (o, d, maxD) => {
    for (const [p, e1, e2] of T) {
      const h = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]], a = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2];
      if (Math.abs(a) < 1e-14) continue;
      const f = 1 / a, q = [o[0] - p[0], o[1] - p[1], o[2] - p[2]], u = f * (q[0] * h[0] + q[1] * h[1] + q[2] * h[2]); if (u < 0 || u > 1) continue;
      const r = [q[1] * e1[2] - q[2] * e1[1], q[2] * e1[0] - q[0] * e1[2], q[0] * e1[1] - q[1] * e1[0]], v = f * (d[0] * r[0] + d[1] * r[1] + d[2] * r[2]); if (v < 0 || u + v > 1) continue;
      const tt = f * (e2[0] * r[0] + e2[1] * r[1] + e2[2] * r[2]); if (tt > 0 && tt < maxD) return true;
    }
    return false;
  };
  const span = Math.max(...[0, 1, 2].map((c) => Math.max(...nodes.map((p) => p[c])) - Math.min(...nodes.map((p) => p[c]))));
  const inner = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    if (piece[i] !== skin) continue;
    const l = Math.hypot(...nrm[i]); if (!l) continue;
    const d = nrm[i].map((x) => x / l), o = [0, 1, 2].map((k) => nodes[i][k] + d[k] * span * 1e-4);
    if (hits(o, d, 0.04 * (span / 0.25))) inner[i] = 1;
  }
  m.__warpGraph = { tris, nodes, nodeOf, nb: nb.map((s) => [...s]), piece, skin, np, rim, N, inner };
  return m.__warpGraph;
}

/** Conjugate gradient for A x = b (A given as a function), Jacobi preconditioned. */
function cg(A, b, diag, x0, iters = 4000, tol = 1e-10) {
  const n = b.length, x = Float64Array.from(x0), r = new Float64Array(n), z = new Float64Array(n), p = new Float64Array(n), Ap = new Float64Array(n);
  A(x, Ap); for (let i = 0; i < n; i++) { r[i] = b[i] - Ap[i]; z[i] = r[i] / diag[i]; p[i] = z[i]; }
  let rz = 0, bb = 0; for (let i = 0; i < n; i++) { rz += r[i] * z[i]; bb += b[i] * b[i]; }
  if (bb === 0) return x;
  for (let it = 0; it < iters; it++) {
    A(p, Ap); let pAp = 0; for (let i = 0; i < n; i++) pAp += p[i] * Ap[i];
    const a = rz / pAp; let rr = 0;
    for (let i = 0; i < n; i++) { x[i] += a * p[i]; r[i] -= a * Ap[i]; rr += r[i] * r[i]; }
    if (rr < tol * tol * bb) break;
    let rz2 = 0; for (let i = 0; i < n; i++) { z[i] = r[i] / diag[i]; rz2 += r[i] * z[i]; }
    const beta = rz2 / rz; rz = rz2;
    for (let i = 0; i < n; i++) p[i] = z[i] + beta * p[i];
  }
  return x;
}

// Anchors set on the wrong part of the head (a turned view's ray that missed the jaw's edge and met the back of the head, or
// the ear): one of them drew the whole back of the skull forward, or the ear with it (Dave, 21 Dec: "fix the missing side/back
// of the monk when my face shape is applied"; "the ears seem wrong" on four of the women). Known by what they ask for: a
// move more than STRAY metres from the median of what their 10 nearest landmarks ask.
const STRAY = 0.01;
function strayAnchors(A, Y, span) {
  const n = Math.min(468, A.length), out = new Set(), far = STRAY * (span / 0.25), ask = A.map((a, i) => a && Y[i] && [0, 1, 2].map((c) => Y[i][c] - a[c]));
  const median = (a) => a.sort((p, q) => p - q)[a.length >> 1];
  for (let i = 0; i < n; i++) {
    if (!ask[i]) continue;
    const near = []; for (let j = 0; j < n; j++) if (j !== i && ask[j]) near.push([Math.hypot(Y[j][0] - Y[i][0], Y[j][1] - Y[i][1], Y[j][2] - Y[i][2]), j]);
    near.sort((p, q) => p[0] - q[0]).length = 10;
    if (Math.hypot(...[0, 1, 2].map((c) => ask[i][c] - median(near.map(([, j]) => ask[j][c])))) > far) out.add(i);
  }
  return out;
}

/**
 * The warped vertex positions (a copy of mesh.position), or null. mesh: the body (avatar.js);
 * anchors: its step A anchors ([t, u, v, view, spread mm] per landmark); target: your landmarks in
 * 3D (step B, any scale); strength: 0 the avatar's own face, 1 yours (the likeness slider).
 * Also returns, as .info: the alignment's fit (mm) and the asked and met displacements.
 */
export function warpToFace(mesh, anchors, target, strength = 1, { alpha = 1, boost = globalThis.__warpBoost || FEATURE_BOOST } = {}) {
  if (!anchors || !target || anchors.length !== target.length) return null;
  const g = graphOf(mesh), P = mesh.position, N = g.N;
  const A = anchors.map((a) => (a ? anchorPoint(mesh, P, { t: a[0], u: a[1], v: a[2] }) : null));
  // the alignment, on reliable points
  let fitIdx = A.map((a, i) => (a && i < 468 && !OVAL.has(i) && anchors[i][4] < 4 ? i : -1)).filter((i) => i >= 0);
  if (fitIdx.length < 50) return null;
  let sim = similarity(fitIdx.map((i) => target[i]), fitIdx.map((i) => A[i]));
  const size = [0, 1, 2].map((c) => g.nodes.reduce(([lo, hi], p) => [Math.min(lo, p[c]), Math.max(hi, p[c])], [Infinity, -Infinity])), stray = strayAnchors(A, target.map((p) => sim(p)), Math.max(...size.map(([lo, hi]) => hi - lo)));
  fitIdx = fitIdx.filter((i) => !stray.has(i)); if (fitIdx.length < 50) return null;
  sim = similarity(fitIdx.map((i) => target[i]), fitIdx.map((i) => A[i]));      // (again, without them)
  const Y = target.map((p) => sim(p));
  for (const [set, k] of [[NOSE, boost.nose], [LIPS, boost.lips]]) {
    if (!(k > 0) || k === 1) continue;
    const ids = [...set].filter((i) => A[i] && Y[i]); if (!ids.length) continue;
    const m = [0, 1, 2].map((c) => ids.reduce((t, i) => t + Y[i][c] - A[i][c], 0) / ids.length);
    for (const i of ids) Y[i] = [0, 1, 2].map((c) => A[i][c] + m[c] + (Y[i][c] - A[i][c] - m[c]) * k);
  }
  let fit = 0; for (const i of fitIdx) fit += (Y[i][0] - A[i][0]) ** 2 + (Y[i][1] - A[i][1]) ** 2 + (Y[i][2] - A[i][2]) ** 2;
  // constraints: anchor (on the skin) -> its three nodes and barycentrics, the wanted displacement, a weight
  const cons = [];
  anchors.forEach((a, i) => {
    if (!a || i >= 468 || stray.has(i)) return;
    const ns = [mesh.index[a[0]], mesh.index[a[0] + 1], mesh.index[a[0] + 2]].map((v) => g.nodeOf[v]);
    if (ns.some((n) => n < 0 || g.piece[n] !== g.skin)) return;
    const sp = a[4] || 0;
    let w = 1 / (1 + (sp / 2) ** 2);                       // views that disagreed count less
    if (OVAL.has(i)) w *= 0.3;                             // silhouette points
    if (LIPS.has(i) || LIDS.has(i)) w *= 3;                // the features that matter most
    cons.push({ ns, b: [1 - a[1] - a[2], a[1], a[2]], d: [0, 1, 2].map((c) => (Y[i][c] - A[i][c]) * strength), w, i });
  });
  // the system: (L'L + C'WC + big R) x = C'W d, per coordinate, on the skin's nodes
  const skin = [], idx = new Int32Array(N).fill(-1);
  for (let i = 0; i < N; i++) if (g.piece[i] === g.skin) { idx[i] = skin.length; skin.push(i); }
  const n = skin.length, deg = skin.map((i) => g.nb[i].length), nbs = skin.map((i) => g.nb[i].map((j) => idx[j]));
  // the anchors' scale: a weight per unit of the head's size (so the solution does not depend on units)
  const span = Math.max(...[0, 1, 2].map((c) => Math.max(...skin.map((i) => g.nodes[i][c])) - Math.min(...skin.map((i) => g.nodes[i][c]))));
  const big = 1e4;
  const Lx = new Float64Array(n);
  const mulA = (x, out) => {
    for (let k = 0; k < n; k++) { let s = 0; for (const j of nbs[k]) s += x[j]; Lx[k] = x[k] - s / deg[k]; }
    out.fill(0);
    for (let k = 0; k < n; k++) { const v = Lx[k]; out[k] += v; const q = v / deg[k]; for (const j of nbs[k]) out[j] -= q; }
    for (const c of cons) { const ks = c.ns.map((x2) => idx[x2]); const s = c.b[0] * x[ks[0]] + c.b[1] * x[ks[1]] + c.b[2] * x[ks[2]]; for (let t = 0; t < 3; t++) out[ks[t]] += alpha * c.w * c.b[t] * s; }
    for (let k = 0; k < n; k++) if (g.rim[skin[k]]) out[k] += big * x[k];
  };
  const diag = new Float64Array(n);
  for (let k = 0; k < n; k++) { diag[k] = 1 + nbs[k].reduce((s, j) => s + 1 / (deg[j] * deg[j]), 0) + (g.rim[skin[k]] ? big : 0); }
  for (const c of cons) c.ns.forEach((x2, t) => { diag[idx[x2]] += alpha * c.w * c.b[t] * c.b[t]; });
  const delta = [0, 1, 2].map((c) => {
    const rhs = new Float64Array(n);
    for (const k of cons) k.ns.forEach((x2, t) => { rhs[idx[x2]] += alpha * k.w * k.b[t] * k.d[c]; });
    return cg(mulA, rhs, diag, new Float64Array(n));
  });
  const surfD = (i) => (idx[i] >= 0 ? [delta[0][idx[i]], delta[1][idx[i]], delta[2][idx[i]]] : null);
  // inner surfaces: the mean of the 4 nearest outer skin nodes (in space)
  const outer = skin.filter((i) => !g.inner[i]), innerD = new Map();
  for (const i of skin) {
    if (!g.inner[i]) continue;
    const p = g.nodes[i], near = outer.map((j) => [Math.hypot(g.nodes[j][0] - p[0], g.nodes[j][1] - p[1], g.nodes[j][2] - p[2]), j]).sort((a, b) => a[0] - b[0]).slice(0, 4);
    const ws = near.map(([d]) => 1 / (d + 1e-4)), sw = ws.reduce((a, b) => a + b, 0);
    innerD.set(i, [0, 1, 2].map((a) => near.reduce((s, [, j], k) => s + ws[k] * surfD(j)[a], 0) / sw));
  }
  const nodeD = (i) => innerD.get(i) || surfD(i);
  // the other pieces: rigid, by the skin nearest them (eyeballs: their eye opening's anchors)
  const pieceD = new Array(g.np).fill(null);
  const eyeD = (ring) => { const ds = ring.map((i) => cons.find((c) => c.i === i)).filter(Boolean).map((c) => [0, 1, 2].map((a) => c.ns.reduce((s, x2, t) => s + c.b[t] * nodeD(x2)[a], 0))); return ds.length ? [0, 1, 2].map((a) => ds.reduce((s, d) => s + d[a], 0) / ds.length) : null; };
  const eyeCentre = (ring) => { const ps = ring.map((i) => A[i]).filter(Boolean); return [0, 1, 2].map((a) => ps.reduce((s, p) => s + p[a], 0) / ps.length); };
  const eyes = [['L', eyeCentre(EYE_RING.L), eyeD(EYE_RING.L)], ['R', eyeCentre(EYE_RING.R), eyeD(EYE_RING.R)]];
  for (let p = 0; p < g.np; p++) {
    if (p === g.skin) continue;
    const mem = []; for (let i = 0; i < N; i++) if (g.piece[i] === p) mem.push(i);
    const c = [0, 1, 2].map((a) => mem.reduce((s, i) => s + g.nodes[i][a], 0) / mem.length);
    // an eyeball: its centre within ~2 cm of an eye opening's centre
    const e = eyes.map(([, ec, d]) => [Math.hypot(c[0] - ec[0], c[1] - ec[1], c[2] - ec[2]), d]).sort((x, y) => x[0] - y[0])[0];
    if (e[1] && e[0] < 0.02 * (span / 0.25)) { pieceD[p] = e[1]; continue; }
    // otherwise: the mean of the 12 nearest skin nodes
    const near = skin.map((i) => [Math.hypot(g.nodes[i][0] - c[0], g.nodes[i][1] - c[1], g.nodes[i][2] - c[2]), i]).sort((x, y) => x[0] - y[0]).slice(0, 12);
    pieceD[p] = [0, 1, 2].map((a) => near.reduce((s, [, i]) => s + nodeD(i)[a], 0) / near.length);
  }
  // write the positions: head vertices by their node; hair cards by the nearest skin node (fading out over 3 cm)
  const out = Float32Array.from(P);
  for (let v = 0; v < mesh.V; v++) {
    const i = g.nodeOf[v]; if (i < 0) continue;
    const d = idx[i] >= 0 ? nodeD(i) : pieceD[g.piece[i]]; if (!d) continue;
    out[v * 3] += d[0]; out[v * 3 + 1] += d[1]; out[v * 3 + 2] += d[2];
  }
  const cards = new Uint8Array(mesh.V);
  for (const mt of mesh.materials) if (mt.flags & 2) for (let t = mt.first; t < mt.first + mt.count; t++) cards[mesh.index[t]] = 1;
  // (clothes on the head, a veil's or a hood's edge by the face, go with it as the cards do)
  if (mesh.baseV) {
    const headish = mesh.skeleton.bones.map((b) => /Head|Jaw|Eye|Brow|Lip|Mouth|Cheek|Nose/.test(b.name));
    for (let v = mesh.baseV; v < (mesh.garmentEnd ?? mesh.V); v++) { let w = 0; for (let k = 0; k < 4; k++) if (headish[(mesh.boneIdx[v] >> (8 * k)) & 255]) w += (mesh.weights[v] >> (8 * k)) & 255; if (w > 127) cards[v] = 1; }
  }
  const reach = 0.03 * (span / 0.25);
  for (let v = 0; v < mesh.V; v++) {
    if (!cards[v]) continue;
    const p = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]];
    let best = -1, bd = Infinity; for (const i of skin) { const dd = Math.hypot(g.nodes[i][0] - p[0], g.nodes[i][1] - p[1], g.nodes[i][2] - p[2]); if (dd < bd) { bd = dd; best = i; } }
    if (best < 0 || bd > reach) continue;
    const d = nodeD(best), f = 1 - bd / reach;
    out[v * 3] += d[0] * f; out[v * 3 + 1] += d[1] * f; out[v * 3 + 2] += d[2] * f;
  }
  // how well the anchors were met
  let asked = 0, met = 0;
  for (const c of cons) { const got = [0, 1, 2].map((a) => c.ns.reduce((s, x2, t) => s + c.b[t] * nodeD(x2)[a], 0)); asked += Math.hypot(...c.d); met += Math.hypot(got[0] - c.d[0], got[1] - c.d[1], got[2] - c.d[2]); }
  out.info = { sim: { R: sim.R, s: sim.scale, ma: sim.ma, mb: sim.mb }, fit: Math.sqrt(fit / fitIdx.length), asked: asked / cons.length, miss: met / cons.length, scale: sim.scale, anchors: cons.length, stray: [...stray], pieces: g.np, rim: g.rim.reduce((s, x) => s + x, 0), inner: g.inner.reduce((s, x) => s + x, 0) };
  return out;
}
