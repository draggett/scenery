// Your head's shape on the Rocketbox head (PLAN.md stage P, step 3; Dave, 3 Dec: image the Rocketbox
// head from the same angles as your face, match features, and fit the one to the other).
//
// Front view first. Per body, once (data/head-landmarks.json, made by tools in the page): the head
// rendered face-on, MediaPipe's landmarks found on the render, each key landmark pinned to the mesh
// vertex under it, and the render's landmark positions in a normalised frame. For a person: their
// landmarks from the camera in the same frame. The differences, times a strength, are displacements
// at those vertices; a smooth 3D warp (polyharmonic spline, r, plus an affine part) spreads them over
// the head, fading out toward the neck so the join to the body stays; eyeballs move rigidly.
//
// Normalised frame: centred between the outer eye corners (33, 263), scaled by their distance,
// levelled on the line between them; x to the image's right (the person's left), y down.

/** The key landmarks: face outline, brows, eyes, nose, lips, cheeks (MediaPipe Face Mesh indices). */
export const KEY = [
  10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136,
  172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109,
  70, 105, 107, 336, 334, 300,
  33, 133, 159, 145, 362, 263, 386, 374,
  1, 4, 6, 168, 197, 5, 98, 327, 2,
  61, 291, 0, 17, 13, 14, 78, 308,
  50, 280, 205, 425
];

/**
 * The points whose depth the turned views measure well: along the middle of the face (nose, lips,
 * chin, brows, forehead) and the cheeks and eyelids; not the outline, which is on the silhouette when
 * turned (unmoved outline points read up to 3 mm of depth change in the calibration, 3 Dec). Depth is
 * taken relative to the eye corners (DEPTH_REF), which cancels shifts of the whole view.
 */
export const DEPTH = [1, 4, 2, 5, 98, 327, 197, 6, 168, 152, 0, 17, 61, 291, 50, 280, 205, 425, 70, 105, 107, 336, 334, 300, 10];
// not used to steer the warp: the inner lips (with the mouth closed they nearly meet, and on the
// head they are pinned to lip and mouth-interior vertices: small differences pulled the lips apart;
// Dave's first try, 3 Dec); the mouth's shape comes from the outer contour (0, 17, 61, 291)
const SKIP = new Set([13, 14, 78, 308]);
// each eye's corners and lids: the eyeball moves as the surface between them does (person's left = the avatar's L)
const EYE_PTS = { 'Bip01 LEye': [263, 362, 386, 374], 'Bip01 REye': [33, 133, 159, 145] };
const DEPTH_REF = [33, 133, 362, 263];

/** Landmarks (MediaPipe, normalised image coordinates) and the image's aspect -> KEY points in the normalised frame. */
export function normalise(L, aspect) {
  const P = (i) => [L[i].x * aspect, L[i].y];
  const a = P(33), b = P(263), c = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const dx = b[0] - a[0], dy = b[1] - a[1], s = Math.hypot(dx, dy) || 1, co = dx / s, si = dy / s;
  return KEY.map((i) => { const p = P(i), x = p[0] - c[0], y = p[1] - c[1]; return [(co * x + si * y) / s, (-si * x + co * y) / s]; });
}

/**
 * A turned view (side profile, ~30 degrees): KEY points centred on the bridge of the nose (168),
 * scaled by its distance to the chin (152) and levelled on that line, which barely change as the head
 * turns (the eye-corner distance does). x to the image's right, y down.
 */
export function normaliseSide(L, aspect) {
  const P = (i) => [L[i].x * aspect, L[i].y];
  const c = P(168), b = P(152), dx = b[0] - c[0], dy = b[1] - c[1], s = Math.hypot(dx, dy) || 1;
  const co = dy / s, si = -dx / s;        // rotate so that bridge -> chin points straight down
  return KEY.map((i) => { const p = P(i), x = p[0] - c[0], y = p[1] - c[1]; return [(co * x + si * y) / s, (-si * x + co * y) / s]; });
}

/**
 * Depth of each KEY point from two turned views, in the side views' own units (bridge to chin):
 * x_left = x cos(yL) + z sin(yL) and x_right = x cos(yR) + z sin(yR), so z = (xL - xR) / (sin yL - sin yR)
 * for x the same in both. Each subject (the render, you) with its own turns: they need not match.
 */
export function sideDepth(L, R, yL, yR) {
  const den = Math.sin(yL) - Math.sin(yR) || 1;
  return KEY.map((_, k) => (L[k] && R[k] ? (L[k][0] - R[k][0]) / den : null));
}

/** The head's yaw and pitch from landmarks (radians; 0, 0 is face-on), to take only frontal frames. */
export function facing(L, aspect) {
  const P = (i) => [L[i].x * aspect, -L[i].y, -L[i].z * aspect];
  const a = P(33), b = P(263), chin = P(152), top = P(10);
  const X = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], Y = [top[0] - chin[0], top[1] - chin[1], top[2] - chin[2]];
  const F = [X[1] * Y[2] - X[2] * Y[1], X[2] * Y[0] - X[0] * Y[2], X[0] * Y[1] - X[1] * Y[0]], l = Math.hypot(...F) || 1;
  return { yaw: Math.atan2(F[0] / l, F[2] / l), pitch: Math.asin(Math.max(-1, Math.min(1, F[1] / l))) };
}

// ---- the warp
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
function solve(A, B) {   // A n×n, B n×m: Gaussian elimination with partial pivoting
  const n = A.length, m = B[0].length, M = A.map((r, i) => [...r, ...B[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c] || 1e-12;
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / d; if (f) for (let k = c; k < n + m; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => r.slice(n).map((x) => x / (M[i][i] || 1e-12)));
}
/** A 3D spline through points c with displacements d: returns f(p) -> displacement. */
export function spline(c, d, smooth = 0) {
  const K = c.length, n = K + 4;
  const A = Array.from({ length: n }, () => new Array(n).fill(0)), B = Array.from({ length: n }, () => [0, 0, 0]);
  for (let i = 0; i < K; i++) {
    for (let j = 0; j < K; j++) A[i][j] = dist(c[i], c[j]) + (i === j ? smooth : 0);
    A[i][K] = A[K][i] = 1; for (let k = 0; k < 3; k++) A[i][K + 1 + k] = A[K + 1 + k][i] = c[i][k];
    B[i] = d[i];
  }
  const W = solve(A, B);
  return (p) => {
    const out = [W[K][0], W[K][1], W[K][2]];
    for (let k = 0; k < 3; k++) for (let a = 0; a < 3; a++) out[a] += W[K + 1 + k][a] * p[k];
    for (let i = 0; i < K; i++) { const r = dist(p, c[i]); for (let a = 0; a < 3; a++) out[a] += W[i][a] * r; }
    return out;
  };
}

/**
 * A warped copy of a body's vertex positions. mesh: the body (avatar.js decodeMeshFile); data: its
 * entry in head-landmarks.json; mine: my normalised KEY points; strength: how far toward them.
 * Positions are in the mesh's own (armature) frame; data.axes gives that frame's image-right and
 * image-down directions and data.scale its eye-corner distance.
 */
export function warpHead(mesh, data, mine, strength = 1, side = null) {
  const bones = mesh.skeleton.bones, headish = bones.map((b) => /Head|Jaw|Eye|Brow|Lip|Mouth|Cheek|Nose|Tongue|Blink/.test(b.name));
  const eyes = bones.map((b) => / [LR]Eye$/.test(b.name));
  const P = mesh.position, c = [], d = [];
  const [ax, ay] = data.axes, s = data.scale;
  // landmarks pinned to the same vertex (the inner lips, say) are merged, their moves averaged: two
  // controls at one point made the system singular and the head blew up
  // depth from the two turned views (side.L, side.R: my points; data.side: the render's): a point
  // standing further out shifts sideways more as the head turns, oppositely for the two turns, so
  // depth difference = (shift difference, left view - right view) / (2 sin turn); in the side views'
  // own scale (bridge to chin), turned into metres by the render's bridge-to-chin distance
  const S = data.side, az = S?.az, depthOK = side?.L && side?.R && side.yL !== undefined && S?.z;
  const zMine = depthOK ? sideDepth(side.L, side.R, side.yL, side.yR) : null;
  const rawDepth = (k) => (zMine?.[k] == null || S.z[k] == null ? null : S.sign * (zMine[k] - S.z[k]) * S.vscale);
  let depthRef = 0;
  if (depthOK) { const r = DEPTH_REF.map((i) => rawDepth(KEY.indexOf(i))).filter((x) => x !== null); depthRef = r.length ? r.reduce((a, b) => a + b, 0) / r.length : 0; }
  const byVertex = new Map();
  data.vertex.forEach((v, k) => {
    if (v < 0 || !mine[k] || SKIP.has(KEY[k])) return;
    // the outline (the first 36 KEY points) counts for less: MediaPipe places it differently on a real
    // face and on a rendered one, and doubled that swelled the jaw and cheeks (Dave, 3 Dec); and no
    // landmark moves more than 6 mm
    const ow = k < 36 ? 0.6 : 1;
    let du = (mine[k][0] - data.render[k][0]) * strength * s * ow, dv = (mine[k][1] - data.render[k][1]) * strength * s * ow;
    const dl = Math.hypot(du, dv); if (dl > 0.006) { du *= 0.006 / dl; dv *= 0.006 / dl; }
    let dz = 0;
    if (depthOK && DEPTH.includes(KEY[k])) {
      const r = rawDepth(k);
      if (r !== null) dz = Math.max(-0.006, Math.min(0.006, (r - depthRef) * strength * (S.gain || 1)));   // at most 6 mm either way
    }
    const e = byVertex.get(v) || { n: 0, d: [0, 0, 0] };
    for (let a = 0; a < 3; a++) e.d[a] += ax[a] * du + ay[a] * dv + (az ? az[a] * dz : 0);
    e.n++; byVertex.set(v, e);
  });
  for (const [v, e] of byVertex) {
    const p = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]];
    if (c.some((q) => dist(p, q) < 0.002 * s / 0.085)) continue;        // also nearly coincident points
    c.push(p); d.push(e.d.map((x) => x / e.n));
  }
  if (c.length < 8) return null;
  const f = spline(c, d, 0.002 * s), out = Float32Array.from(P);
  const dom = (v) => { let bw = -1, bb = 0; for (let k = 0; k < 4; k++) { const w = (mesh.weights[v] >> (8 * k)) & 255; if (w > bw) { bw = w; bb = (mesh.boneIdx[v] >> (8 * k)) & 255; } } return bb; };
  // fade: full on the head, none below the chin by data.fade (armature units, along image-down)
  const chin = data.chin, fade = data.fade;
  const eyeShift = new Map();
  for (let v = 0; v < mesh.V; v++) {
    const b = dom(v);
    if (!headish[b]) continue;
    const p = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]];
    const below = ((p[0] - chin[0]) * ay[0] + (p[1] - chin[1]) * ay[1] + (p[2] - chin[2]) * ay[2]);
    const w = Math.max(0, Math.min(1, 1 - below / fade));
    if (!w) continue;
    let dp;
    if (eyes[b]) {
      // eyeballs: rigid, moved as the surface of their eye opening is (the warp at the mean of the
      // eye's corner and lid vertices), so lids and eyeball stay together; at the eye's centre deep in
      // the head the warp differed from the lids and showed white above the iris (Dave, 3 Dec)
      if (!eyeShift.has(b)) {
        const vs = (EYE_PTS[bones[b].name] || []).map((i) => data.vertex[KEY.indexOf(i)]).filter((x) => x >= 0);
        const m = vs.length ? [0, 1, 2].map((a) => vs.reduce((t, x) => t + P[x * 3 + a], 0) / vs.length) : p;
        eyeShift.set(b, f(m));
      }
      dp = eyeShift.get(b);
    } else dp = f(p);
    for (let a = 0; a < 3; a++) out[v * 3 + a] += dp[a] * w;
  }
  return out;
}
