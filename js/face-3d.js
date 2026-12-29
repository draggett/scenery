// Your face in 3D from three views (PLAN.md stage P, the review of 3 Dec, step B).
//
// MediaPipe's 478 landmarks in the face-on view and the two turned views (pixels of the full frame)
// are solved together for the landmarks' 3D positions, the head's pose in each view and the camera's
// focal length: a small bundle adjustment (Levenberg-Marquardt with the points eliminated per point,
// the Schur complement, so only the 13 pose and focal parameters are solved jointly; Huber weights
// against outliers). The face-on view fixes the frame and the scale (the camera at a nominal
// distance); the result is a shape, compared with an avatar's after a similarity alignment (step C).
//
// In a turned view MediaPipe also places the hidden part of the face (on the near half's surface, as
// found on the avatars in step A), so a turned view counts only for landmarks that can be seen in it:
// the half turned toward the camera (whose eye is the wider in that view) and the other out to its
// eye's outer corner. (Until 21 Dec the near half alone: Dave found the same point marked in the wrong
// place in the turned photos. Each half fitted by one turned view left its turn and depth free to
// trade: 34 degrees for 25, the far eye half an eye short; notes/face-tool.md.)
//
// Pure JS (no DOM): runs in the page and under node (for development captures).

const RIGHT_EYE = [33, 133], LEFT_EYE = [263, 362];

const rotY = (a) => [Math.cos(a), 0, Math.sin(a), 0, 1, 0, -Math.sin(a), 0, Math.cos(a)];
const mul3 = (A, B) => { const C = new Array(9); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) C[r * 3 + c] = A[r * 3] * B[c] + A[r * 3 + 1] * B[3 + c] + A[r * 3 + 2] * B[6 + c]; return C; };
const apply = (R, p) => [R[0] * p[0] + R[1] * p[1] + R[2] * p[2], R[3] * p[0] + R[4] * p[1] + R[5] * p[2], R[6] * p[0] + R[7] * p[1] + R[8] * p[2]];
/** Rotation matrix of a rotation vector (Rodrigues). */
function expRot(w) {
  const a = Math.hypot(...w); if (a < 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const [x, y, z] = w.map((v) => v / a), c = Math.cos(a), s = Math.sin(a), C = 1 - c;
  return [c + x * x * C, x * y * C - z * s, x * z * C + y * s, y * x * C + z * s, c + y * y * C, y * z * C - x * s, z * x * C - y * s, z * y * C + x * s, c + z * z * C];
}
/** Solve A x = b (n x n, row-major array), Gaussian elimination with partial pivoting. */
function solve(A, b, n) {
  const M = A.slice(), x = b.slice();
  for (let i = 0; i < n; i++) {
    let p = i; for (let r = i + 1; r < n; r++) if (Math.abs(M[r * n + i]) > Math.abs(M[p * n + i])) p = r;
    if (p !== i) { for (let c = 0; c < n; c++) [M[i * n + c], M[p * n + c]] = [M[p * n + c], M[i * n + c]]; [x[i], x[p]] = [x[p], x[i]]; }
    const d = M[i * n + i] || 1e-12;
    for (let r = i + 1; r < n; r++) { const f = M[r * n + i] / d; if (!f) continue; for (let c = i; c < n; c++) M[r * n + c] -= f * M[i * n + c]; x[r] -= f * x[i]; }
  }
  for (let i = n - 1; i >= 0; i--) { let s = x[i]; for (let c = i + 1; c < n; c++) s -= M[i * n + c] * x[c]; x[i] = s / (M[i * n + i] || 1e-12); }
  return x;
}
const inv3 = (m) => {
  const [a, b, c, d, e, f, g, h, i] = m, A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C || 1e-30;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
};

/** How far past the middle a turned view counts, in eye-corner distances (half of one: the far eye's outer corner). */
const MID = 0.52;
/** Raised when the solve changes: a shape kept from an older one is solved again from its photos (scene-player.html). */
export const SOLVE = 2;
/** Which landmarks a view may use: all face-on; turned, those of the half whose eye is the wider (+1 the person's left), and mid past the middle. */
export function usable(views, mid = MID) {
  const lat = (() => {           // lateral position in the face-on view, in eye-corner distances
    const L = views[0].lm, a = L[33], b = L[263], ax = [b[0] - a[0], b[1] - a[1]], l2 = ax[0] ** 2 + ax[1] ** 2, m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    return L.map((p) => ((p[0] - m[0]) * ax[0] + (p[1] - m[1]) * ax[1]) / l2);
  })();
  return views.map((v, k) => {
    if (!k) return v.lm.map(() => true);
    const w = (e) => Math.hypot(v.lm[e[0]][0] - v.lm[e[1]][0], v.lm[e[0]][1] - v.lm[e[1]][1]);
    const near = w(LEFT_EYE) > w(RIGHT_EYE) ? 1 : -1;
    return lat.map((x) => x * near > -mid);
  });
}

/**
 * views: [{ lm: [[x, y, z], ...] (pixels; z as MediaPipe gives it, times the frame width), W, H }]
 * (face-on first). opts: fov (the nominal camera's horizontal field of view, degrees), focal (or its
 * focal length, pixels; either is held fixed unless freeFocal), iod (nominal distance
 * between the outer eye corners, metres: sets the scale), huber (pixels), iters.
 * Returns { X: [[x, y, z]] (metres, the face-on camera's frame: x right, y down, z away), poses:
 * [{ R, t }], f, rms: per view (pixels), used: per view (count), iters }.
 */
export function reconstruct(views, { fov = 70, iod = 0.09, huber = 0.004, iters = 60, mid = MID, zw = 0.03, fPrior = 0.3, focal = null, freeFocal = false } = {}) {
  const K = views.length, N = views[0].lm.length, W = views[0].W, H = views[0].H, cx = W / 2, cy = H / 2;
  const use = usable(views, mid), hub = huber * W;
  // the focal length is held fixed (focal, pixels, or a nominal webcam's: fov degrees across): three
  // views hardly determine it (solved freely it drifted, to a 103-degree view on Dave's capture), and
  // on the stand-in heads 40% too long or too short changed the error by ~0.2 mm
  let f = focal || W / 2 / Math.tan((fov * Math.PI) / 360);
  const f0 = f;
  // initial points: face-on rays at the distance where the eye corners are iod apart, MediaPipe's z for depth
  const L0 = views[0].lm, iodPx = Math.hypot(L0[263][0] - L0[33][0], L0[263][1] - L0[33][1]), D = (f * iod) / iodPx;
  const t0 = [0, 0, D];
  let X = L0.map((p) => [((p[0] - cx) * D) / f, ((p[1] - cy) * D) / f, (p[2] * D) / f]);
  const poses = views.map(() => ({ R: [1, 0, 0, 0, 1, 0, 0, 0, 1], t: t0.slice() }));

  const project = (R, t, p) => { const q = apply(R, p); return [q[0] + t[0], q[1] + t[1], q[2] + t[2]]; };
  const cost = (k, R, t, fl, Xs) => {
    let s = 0;
    for (let i = 0; i < N; i++) {
      if (!use[k][i]) continue;
      const P = project(R, t, Xs[i]), u = (fl * P[0]) / P[2] + cx - views[k].lm[i][0], v = (fl * P[1]) / P[2] + cy - views[k].lm[i][1], r = Math.hypot(u, v);
      s += r < hub ? r * r : 2 * hub * r - hub * hub;
    }
    return s;
  };
  // turned views: try both turns, refine the pose alone (Gauss-Newton on 6 parameters), keep the better
  for (let k = 1; k < K; k++) {
    let best = null;
    for (const a of [0.55, -0.55]) {
      let R = rotY(a), t = t0.slice();
      for (let it = 0; it < 20; it++) {
        const A = new Array(36).fill(0), g = new Array(6).fill(0);
        for (let i = 0; i < N; i++) {
          if (!use[k][i]) continue;
          const q = apply(R, X[i]), P = [q[0] + t[0], q[1] + t[1], q[2] + t[2]], iz = 1 / P[2];
          const ru = views[k].lm[i][0] - ((f * P[0]) * iz + cx), rv = views[k].lm[i][1] - ((f * P[1]) * iz + cy);
          const du = [f * iz, 0, -f * P[0] * iz * iz], dv = [0, f * iz, -f * P[1] * iz * iz];
          const dw = [[0, q[2], -q[1]], [-q[2], 0, q[0]], [q[1], -q[0], 0]];      // dP/dw (rows: P components)
          const Ju = [0, 1, 2].map((c) => du[0] * dw[0][c] + du[1] * dw[1][c] + du[2] * dw[2][c]).concat(du);
          const Jv = [0, 1, 2].map((c) => dv[0] * dw[0][c] + dv[1] * dw[1][c] + dv[2] * dw[2][c]).concat(dv);
          for (let a2 = 0; a2 < 6; a2++) { g[a2] += Ju[a2] * ru + Jv[a2] * rv; for (let b2 = 0; b2 < 6; b2++) A[a2 * 6 + b2] += Ju[a2] * Ju[b2] + Jv[a2] * Jv[b2]; }
        }
        for (let a2 = 0; a2 < 6; a2++) A[a2 * 7] *= 1.001;
        const d = solve(A, g, 6);
        R = mul3(expRot(d.slice(0, 3)), R); t = [t[0] + d[3], t[1] + d[4], t[2] + d[5]];
      }
      const c = cost(k, R, t, f, X);
      if (!best || c < best.c) best = { R, t, c };
    }
    poses[k] = { R: best.R, t: best.t };
  }

  // the bundle adjustment: camera parameters [w1, t1, w2, t2, ..., f] (view 0 fixed), points eliminated
  const NC = 6 * (K - 1) + 1, FI = NC - 1;
  // MediaPipe's own depth in the face-on view (zw: its weight against a pixel of position) pins the
  // depth scale, which three views of a near-orthographic camera leave loose (a smaller turn and a
  // deeper face fit as well: the stand-in head was solved turned 22-28 degrees, not 31.5)
  const zObs = L0.map((p) => p[2]), zMean = zObs.reduce((a, b) => a + b, 0) / N;
  const zCost = (Xs, fl) => { const m = Xs.reduce((a, p) => a + p[2], 0) / N; let s = 0; for (let i = 0; i < N; i++) { const r = zObs[i] - zMean - (fl / D) * (Xs[i][2] - m); s += zw * r * r; } return s; };
  const total = () => views.reduce((s, _, k) => s + cost(k, poses[k].R, poses[k].t, f, X), 0) + ((f - f0) / (fPrior * f0)) ** 2 + zCost(X, f);
  let lambda = 1e-3, E = total(), it = 0;
  for (; it < iters; it++) {
    const Hcc = new Array(NC * NC).fill(0), gc = new Array(NC).fill(0);
    const Hpp = [], Hpc = [], gp = [];
    for (let i = 0; i < N; i++) { Hpp.push(new Array(9).fill(0)); Hpc.push(new Array(3 * NC).fill(0)); gp.push([0, 0, 0]); }
    for (let k = 0; k < K; k++) {
      const { R, t } = poses[k], c0 = 6 * (k - 1);
      for (let i = 0; i < N; i++) {
        if (!use[k][i]) continue;
        const q = apply(R, X[i]), P = [q[0] + t[0], q[1] + t[1], q[2] + t[2]], iz = 1 / P[2];
        const ru = views[k].lm[i][0] - ((f * P[0]) * iz + cx), rv = views[k].lm[i][1] - ((f * P[1]) * iz + cy), r = Math.hypot(ru, rv), w = r < hub ? 1 : hub / r;
        const du = [f * iz, 0, -f * P[0] * iz * iz], dv = [0, f * iz, -f * P[1] * iz * iz];
        // point Jacobian: d/dX = (du or dv) . R
        const JpU = [0, 1, 2].map((c) => du[0] * R[c] + du[1] * R[3 + c] + du[2] * R[6 + c]), JpV = [0, 1, 2].map((c) => dv[0] * R[c] + dv[1] * R[3 + c] + dv[2] * R[6 + c]);
        // camera Jacobian (sparse over the NC parameters)
        const JcU = new Map(), JcV = new Map();
        if (k > 0) {
          const dw = [[0, q[2], -q[1]], [-q[2], 0, q[0]], [q[1], -q[0], 0]];
          for (let c = 0; c < 3; c++) { JcU.set(c0 + c, du[0] * dw[0][c] + du[1] * dw[1][c] + du[2] * dw[2][c]); JcV.set(c0 + c, dv[0] * dw[0][c] + dv[1] * dw[1][c] + dv[2] * dw[2][c]); }
          for (let c = 0; c < 3; c++) { JcU.set(c0 + 3 + c, du[c]); JcV.set(c0 + 3 + c, dv[c]); }
        }
        JcU.set(FI, P[0] * iz); JcV.set(FI, P[1] * iz);
        const hp = Hpp[i], hc = Hpc[i], g = gp[i];
        for (let a = 0; a < 3; a++) {
          g[a] += w * (JpU[a] * ru + JpV[a] * rv);
          for (let b = 0; b < 3; b++) hp[a * 3 + b] += w * (JpU[a] * JpU[b] + JpV[a] * JpV[b]);
          for (const [c, j] of JcU) hc[a * NC + c] += w * JpU[a] * j;
          for (const [c, j] of JcV) hc[a * NC + c] += w * JpV[a] * j;
        }
        for (const [c, j] of JcU) { gc[c] += w * j * ru; for (const [c2, j2] of JcU) Hcc[c * NC + c2] += w * j * j2; }
        for (const [c, j] of JcV) { gc[c] += w * j * rv; for (const [c2, j2] of JcV) Hcc[c * NC + c2] += w * j * j2; }
      }
    }
    // the focal length's prior
    const sf = 1 / (fPrior * f0); Hcc[FI * NC + FI] += sf * sf; gc[FI] += -sf * sf * (f - f0);
    // the depth term (its mean taken as fixed within a step): r = zObs - zMean - (f / D) (z - m)
    { const m = X.reduce((a, p) => a + p[2], 0) / N;
      for (let i = 0; i < N; i++) {
        const r = zObs[i] - zMean - (f / D) * (X[i][2] - m), jz = -f / D, jf = -(X[i][2] - m) / D;
        Hpp[i][8] += zw * jz * jz; gp[i][2] += -zw * jz * r; Hpc[i][2 * NC + FI] += zw * jz * jf;
        Hcc[FI * NC + FI] += zw * jf * jf; gc[FI] += -zw * jf * r;
      } }
    // damped Schur complement
    const S = Hcc.slice(), b = gc.slice(), Hinv = [];
    for (let c = 0; c < NC; c++) S[c * NC + c] *= 1 + lambda;
    for (let i = 0; i < N; i++) {
      const hp = Hpp[i].slice(); for (let a = 0; a < 3; a++) hp[a * 4] = hp[a * 4] * (1 + lambda) + 1e-12;
      const Hi = inv3(hp); Hinv.push(Hi);
      const hc = Hpc[i], g = gp[i];
      // M = Hi * hc (3 x NC)
      const M = new Array(3 * NC);
      for (let a = 0; a < 3; a++) for (let c = 0; c < NC; c++) M[a * NC + c] = Hi[a * 3] * hc[c] + Hi[a * 3 + 1] * hc[NC + c] + Hi[a * 3 + 2] * hc[2 * NC + c];
      const Hg = apply(Hi, g);
      for (let c = 0; c < NC; c++) {
        b[c] -= hc[c] * Hg[0] + hc[NC + c] * Hg[1] + hc[2 * NC + c] * Hg[2];
        for (let c2 = 0; c2 < NC; c2++) S[c * NC + c2] -= hc[c] * M[c2] + hc[NC + c] * M[NC + c2] + hc[2 * NC + c] * M[2 * NC + c2];
      }
    }
    if (!freeFocal) { for (let c = 0; c < NC; c++) { S[FI * NC + c] = S[c * NC + FI] = 0; } S[FI * NC + FI] = 1; b[FI] = 0; }
    const dc = solve(S, b, NC);
    const dX = X.map((_, i) => { const hc = Hpc[i], g = gp[i], r = [0, 1, 2].map((a) => g[a] - hc.slice(a * NC, a * NC + NC).reduce((s, x, c) => s + x * dc[c], 0)); return apply(Hinv[i], r); });
    // try the step
    const old = { X, poses: poses.map((p) => ({ R: p.R, t: p.t })), f };
    X = X.map((p, i) => [p[0] + dX[i][0], p[1] + dX[i][1], p[2] + dX[i][2]]);
    for (let k = 1; k < K; k++) { const c0 = 6 * (k - 1); poses[k] = { R: mul3(expRot(dc.slice(c0, c0 + 3)), poses[k].R), t: [0, 1, 2].map((a) => poses[k].t[a] + dc[c0 + 3 + a]) }; }
    f += dc[FI];
    const E2 = total();
    if (E2 < E) { const done = (E - E2) / E < 1e-7; E = E2; lambda = Math.max(1e-7, lambda / 3); if (done) break; }
    else { X = old.X; old.poses.forEach((p, k) => { poses[k] = p; }); f = old.f; lambda *= 4; if (lambda > 1e6) break; }
  }
  const rms = views.map((v, k) => { let s = 0, n = 0; for (let i = 0; i < N; i++) { if (!use[k][i]) continue; const P = project(poses[k].R, poses[k].t, X[i]); s += ((f * P[0]) / P[2] + cx - v.lm[i][0]) ** 2 + ((f * P[1]) / P[2] + cy - v.lm[i][1]) ** 2; n++; } return Math.sqrt(s / n); });
  return { X, poses, f, rms, used: use.map((u) => u.filter(Boolean).length), iters: it };
}

/** Best similarity (scale, rotation, translation) taking points A onto B (weights w), Umeyama. Returns a function. */
export function similarity(A, B, w = null) {
  const n = A.length, W = w || A.map(() => 1), sw = W.reduce((s, x) => s + x, 0);
  const ma = [0, 1, 2].map((c) => A.reduce((s, p, i) => s + W[i] * p[c], 0) / sw), mb = [0, 1, 2].map((c) => B.reduce((s, p, i) => s + W[i] * p[c], 0) / sw);
  const C = new Array(9).fill(0); let va = 0;
  for (let i = 0; i < n; i++) {
    const a = [0, 1, 2].map((c) => A[i][c] - ma[c]), b = [0, 1, 2].map((c) => B[i][c] - mb[c]);
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) C[r * 3 + c] += W[i] * b[r] * a[c];
    va += W[i] * (a[0] ** 2 + a[1] ** 2 + a[2] ** 2);
  }
  // rotation from C by the quaternion method (Horn)
  const [Sxx, Sxy, Sxz, Syx, Syy, Syz, Szx, Szy, Szz] = [C[0], C[3], C[6], C[1], C[4], C[7], C[2], C[5], C[8]];
  const N4 = [Sxx + Syy + Szz, Syz - Szy, Szx - Sxz, Sxy - Syx, Syz - Szy, Sxx - Syy - Szz, Sxy + Syx, Szx + Sxz, Szx - Sxz, Sxy + Syx, -Sxx + Syy - Szz, Syz + Szy, Sxy - Syx, Szx + Sxz, Syz + Szy, -Sxx - Syy + Szz];
  let q = [1, 0, 0, 0];
  for (let it = 0; it < 100; it++) {           // power iteration on N4 + shift
    const sh = N4.reduce((s, x) => s + Math.abs(x), 0) + 1e-12;          // above every eigenvalue's size
    const nq = [0, 1, 2, 3].map((r) => N4.slice(r * 4, r * 4 + 4).reduce((s, x, c) => s + x * q[c], 0) + sh * q[r]), l = Math.hypot(...nq);
    q = nq.map((x) => x / l);
  }
  const [qw, qx, qy, qz] = q;
  const R = [1 - 2 * (qy * qy + qz * qz), 2 * (qx * qy - qw * qz), 2 * (qx * qz + qw * qy), 2 * (qx * qy + qw * qz), 1 - 2 * (qx * qx + qz * qz), 2 * (qy * qz - qw * qx), 2 * (qx * qz - qw * qy), 2 * (qy * qz + qw * qx), 1 - 2 * (qx * qx + qy * qy)];
  let tr = 0; for (let i = 0; i < n; i++) { const a = [0, 1, 2].map((c) => A[i][c] - ma[c]), b = [0, 1, 2].map((c) => B[i][c] - mb[c]), ra = apply(R, a); tr += W[i] * (ra[0] * b[0] + ra[1] * b[1] + ra[2] * b[2]); }
  const s = tr / va;
  const fn = (p) => { const r = apply(R, [p[0] - ma[0], p[1] - ma[1], p[2] - ma[2]]); return [s * r[0] + mb[0], s * r[1] + mb[1], s * r[2] + mb[2]]; };
  fn.scale = s; fn.R = R; fn.ma = ma; fn.mb = mb;
  return fn;
}
