/**
 * Posing by dragging the joints (pose-tool.html): the arithmetic, with nothing of the page in it.
 * Dave, 16 Dec: "The main way to design the poses will be to select joints and drag them in the camera plane … Pulling the
 * wrist alters the arm bend, and the up/down, fwd/back angles".
 *
 * Where several poses put the hand in the same place, the one is taken that changes least from the pose as the drag began
 * (not from the last frame: so the hand taken back brings the pose back), then the more natural: the elbow not above the
 * hand and the shoulder, the shoulder within what a shoulder does. What the user had set beyond that is left as it was.
 */
const R = Math.PI / 180;
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a) => Math.hypot(a[0], a[1], a[2]), norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v)), step = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
/** v turned about the unit axis n by a (radians). */
const spin = (v, n, a) => { const c = Math.cos(a), s = Math.sin(a), k = dot(n, v) * (1 - c), x = cross(n, v); return [v[0] * c + x[0] * s + n[0] * k, v[1] * c + x[1] * s + n[1] * k, v[2] * c + x[2] * s + n[2] * k]; };
const angle = (a, b, n) => Math.atan2(dot(cross(a, b), n), dot(a, b));
/** v carried by the shortest turn that takes the direction a to b. */
const carry = (v, a, b) => { const x = cross(a, b), l = len(x); return l < 1e-7 ? v : spin(v, mul(x, 1 / l), Math.atan2(l, dot(a, b))); };
const square = (v, n) => norm(sub(v, mul(n, dot(v, n))));

/** How far the arm goes on its own before the body helps it, as a part of its length. */
export const ALONE = 0.92;
/** The most an elbow bends (degrees). */
export const MOST = 150;

/** How far a pose of the upper arm (its direction d, the way the elbow bends b, in the shoulders' frame: x out from the body, y up, z forward) is beyond natural. */
function strain(d, b, bend, L1, T) {
  const back = Math.max(0, -d[2] - (0.35 + 0.45 * Math.max(0, -d[1])));                    // (an arm hanging goes further back than one raised)
  const across = Math.max(0, -d[0] - (0.25 + 0.5 * Math.max(0, d[2])));                    // (and across the body only in front of it)
  const ref = carry([0, 0, 1], [0, -1, 0], d), tw = -angle(ref, b, d) / R, axial = Math.max(0, tw - 85, -80 - tw) / 60 * Math.sin(bend);
  const high = Math.max(0, L1 * d[1] - Math.max(0, T[1]) - 0.04) / L1;                      // (the elbow above the shoulder and the hand both)
  return [back, across, axial, high];
}
/**
 * Where an elbow goes for a hand at T (from the shoulder, in arm's lengths; x out, y up, z forward, in the chest's frame): which
 * way it stands off the line from the shoulder to the hand, the longer the surer. Fitted to 17,800 moments of both arms in the
 * pose tool's library recordings, the men's (Rocketbox, MIT; 100STYLE, CC BY 4.0; CMU; others as data/clips/catalogue.json
 * says), each place in space counting alike. On recordings left out of the fit it is 15° off in the middle case, against 29°
 * for the least turn from an arm hanging.
 */
const ELBOW = [[0.265, -0.515, 0.06], [-0.383, -0.181, -1.776], [0.114, 0.077, 1.146], [0.633, -0.742, -0.623], [-0.154, 0.138, 0.898], [0.35, 0.722, 0.356], [-0.264, 0.62, 0.555], [1.068, -0.19, -0.811], [0.405, 0.294, 1], [0.179, 0.124, -0.366]];
export function elbowWay([x, y, z]) {
  const f = [1, x, y, z, x * x, y * y, z * z, x * y, x * z, y * z], e = [0, 1, 2].map((c) => f.reduce((q, v, i) => q + v * ELBOW[i][c], 0)), u = norm([x, y, z]);
  return sub(e, mul(u, dot(e, u)));
}
/**
 * The arm with its hand at T (from the shoulder, m, in the shoulders' frame with x out from the body), from the arm as the
 * drag began: from = { d, b, bend (radians) }. Returns { d, b, bend, stop }: stop says what kept it from getting there.
 */
export function reachArm(T, L1, L2, from) {
  const want = len(T), full = (L1 + L2) * 0.9995, least = Math.sqrt(L1 * L1 + L2 * L2 + 2 * L1 * L2 * Math.cos(MOST * R));
  const D = clamp(want, least, full), u = want > 1e-6 ? mul(T, 1 / want) : norm(add(mul(from.d, L1), mul(from.b, 0.01)));
  let stop = want > full + 0.002 ? 'straight' : want < least - 0.002 ? 'folded' : '';
  const bend = Math.acos(clamp((D * D - L1 * L1 - L2 * L2) / (2 * L1 * L2), -1, 1));
  // the arm as it was, bent so far, then turned whole by the shortest way so that its hand is towards T
  const hand = (d, b) => norm(add(mul(d, L1 + L2 * Math.cos(bend)), mul(b, L2 * Math.sin(bend))));
  const h0 = hand(from.d, from.b), far = Math.acos(clamp(dot(h0, u), -1, 1)) / R;
  let d = norm(carry(from.d, h0, u)), b = square(carry(from.b, h0, u), d);
  if (far > 120) {                                       // (nearly opposite, the shortest way is any way: by way of out and forward)
    const mid = norm([0.5, 0, 0.85]), e = square(spinOver(from.d, h0, mid, u), u), a = angle(square(d, u), e, u) * step(120, 165, far);
    d = norm(spin(d, u, a)); b = square(spin(b, u, a), d);
  }
  const s0 = strain(from.d, from.b, from.bend, L1, mul(h0, D)), P = [60, 60, 4, 6];
  // (near where it began, the elbow as it was; farther off, more and more where an elbow goes, but for what it was off from that)
  const L = L1 + L2, T0 = add(mul(from.d, L1 + L2 * Math.cos(from.bend)), mul(from.b, L2 * Math.sin(from.bend))), off = (K, n, w) => { const q = sub(K, mul(n, dot(K, n))); return len(q) > 1e-6 && len(w) > 1e-6 ? angle(norm(q), norm(w), n) : 0; };
  const way = elbowWay(mul(u, D / L)), sure = step(0.03, 0.3, len(sub(T, T0)) / L) * Math.min(1, len(way)), n0 = norm(T0), own = off(from.d, n0, elbowWay(mul(T0, 1 / L))) * Math.min(1, Math.sin(from.bend) / 0.5), goal = off(d, u, way) - own;
  const apart = (a) => 2 * (1 - Math.cos(a)) / (60 * R) ** 2;
  const cost = (a) => { const dd = spin(d, u, a), s = strain(dd, spin(b, u, a), bend, L1, T); return (1 - sure) * apart(a) + sure * apart(a - goal) + s.reduce((c, v, i) => c + P[i] * Math.max(0, v - s0[i]) ** 2, 0); };
  if (Math.sin(bend) > 0.02) {
    let best = 0, c = cost(0);
    if (c > 1e-5) {
      for (let g = 10; g <= 180; g += 10) for (const a of [g * R, -g * R]) { const v = cost(a); if (v < c - 1e-9) { c = v; best = a; } }
      for (let w = 5 * R; w > 0.05 * R; w /= 2) for (const a of [best - w, best + w]) { const v = cost(a); if (v < c) { c = v; best = a; } }
    }
    d = norm(spin(d, u, best)); b = square(spin(b, u, best), d);
  }
  // the shoulder's own end: the upper arm held there, the forearm toward the point
  const e = strain(d, b, bend, L1, T);
  if (e[0] > s0[0] + 0.03 || e[1] > s0[1] + 0.03) {
    const d1 = [...d]; if (e[0] > s0[0] + 0.03) d1[2] += e[0] - s0[0] - 0.03; if (e[1] > s0[1] + 0.03) d1[0] += e[1] - s0[1] - 0.03;
    const dn = norm(d1), f = norm(sub(mul(u, D), mul(dn, L1))), k = Math.min(MOST * R, Math.acos(clamp(dot(dn, f), -1, 1)));
    return { d: dn, b: k > 0.02 ? square(f, dn) : square(b, dn), bend: k, stop: stop || 'shoulder' };
  }
  return { d, b, bend, stop };
}
const spinOver = (v, a, m, b) => carry(carry(v, a, m), m, b);
/** The elbow brought as near as it goes to E (from the shoulder), the hand staying at H. Returns { d, b, bend } or null for a straight arm. */
export function swingElbow(E, H, L1, L2) {
  const D = clamp(len(H), Math.abs(L1 - L2) + 1e-3, L1 + L2 - 1e-5), u = norm(H), a = (L1 * L1 - L2 * L2 + D * D) / (2 * D), h = Math.sqrt(Math.max(0, L1 * L1 - a * a)), v = sub(E, mul(u, dot(E, u)));
  if (h < 0.012 || len(v) < 1e-4) return null;
  const K = add(mul(u, a), mul(norm(v), h)), d = norm(K), f = norm(sub(mul(u, D), K));
  return { d, b: square(f, d), bend: Math.acos(clamp(dot(d, f), -1, 1)) };
}
/** How hard the body is asked to bring the shoulder nearer: nothing while the arm does it alone, more and more as it straightens. */
export const call = (D, L) => Math.max(0, D - ALONE * L) + 25 * Math.max(0, D - 0.99 * L);
/**
 * The least change of the body's angles x (from x0, each costing c²) that does what is asked: res(x) is how far each thing
 * asked is from done, each times how much it matters (0: done). One step of Gauss and Newton, halved if it does not help; run
 * each frame from the last one's x, it settles. One at its end is held there, and the others do the rest. Nothing asked: back
 * to x0.
 */
export function settle(x, x0, dofs, res) {
  const n = x.length, lo = dofs.map((q, i) => Math.min(q.lo, x0[i])), hi = dofs.map((q, i) => Math.max(q.hi, x0[i]));
  const cost = (y, r) => r.reduce((s, v) => s + v * v, 0) + y.reduce((s, v, i) => s + (dofs[i].c * (v - x0[i])) ** 2, 0);
  const r0 = res(x), f0 = cost(x, r0); if (f0 < 1e-6) return x;
  // (the hips' height is tried downward: upward, the legs straight, nothing moves)
  const J = x.map((v, i) => { let h = dofs[i].h || 0.5; if (v + h > hi[i] || v + h < lo[i]) h = -h; const y = [...x]; y[i] += h; return res(y).map((q, j) => (q - r0[j]) / h); });
  const dotN = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0), G = J.map((a) => J.map((b) => dotN(a, b))), g = x.map((v, i) => -dotN(J[i], r0) - dofs[i].c ** 2 * (v - x0[i]));
  const fixed = x.map(() => null); let dx = x.map(() => 0);
  for (let round = 0; round <= n; round++) {
    const at = x.map((_, i) => i).filter((i) => fixed[i] === null); if (!at.length) { dx = fixed.slice(); break; }
    const A = at.map((i) => at.map((j) => G[i][j] + (i === j ? dofs[i].c ** 2 : 0))), q = at.map((i) => g[i] - x.reduce((s, _, j) => s + (fixed[j] !== null ? G[i][j] * fixed[j] : 0), 0)), d = solveSym(A, q);
    dx = x.map((_, i) => (fixed[i] !== null ? fixed[i] : d[at.indexOf(i)]));
    let hit = false; for (const i of at) if (x[i] + dx[i] > hi[i] + 1e-9 || x[i] + dx[i] < lo[i] - 1e-9) { fixed[i] = clamp(x[i] + dx[i], lo[i], hi[i]) - x[i]; hit = true; }
    if (!hit) break;
  }
  const big = Math.max(...dx.map(Math.abs)); let f = big > 15 ? 15 / big : 1;
  for (let i = 0; i < 4; i++, f /= 2) { const y = x.map((v, j) => clamp(v + dx[j] * f, lo[j], hi[j])); if (cost(y, res(y)) < f0) return y; }
  return x;
}
/** A d = q, A symmetric and positive. */
function solveSym(A, q) {
  const n = q.length, M = A.map((r, i) => [...r, q[i]]);
  for (let i = 0; i < n; i++) { let p = i; for (let k = i + 1; k < n; k++) if (Math.abs(M[k][i]) > Math.abs(M[p][i])) p = k; [M[i], M[p]] = [M[p], M[i]]; for (let k = 0; k < n; k++) if (k !== i) { const c = M[k][i] / M[i][i]; for (let j = i; j <= n; j++) M[k][j] -= c * M[i][j]; } }
  return M.map((r, i) => r[n] / r[i]);
}
/** The outline round points on the floor ([x, z] each), and how far p is outside it (0 within). */
export function outline(pts) {
  const P = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]), turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (Q) => { const H = []; for (const p of Q) { while (H.length > 1 && turn(H[H.length - 2], H[H.length - 1], p) <= 0) H.pop(); H.push(p); } H.pop(); return H; };
  return [...half(P), ...half(P.reverse())];
}
export function outside(p, H) {
  let inn = true, best = Infinity;
  H.forEach((a, i) => { const b = H[(i + 1) % H.length], e = [b[0] - a[0], b[1] - a[1]], v = [p[0] - a[0], p[1] - a[1]]; if (e[0] * v[1] - e[1] * v[0] < 0) inn = false; const t = clamp((v[0] * e[0] + v[1] * e[1]) / (e[0] ** 2 + e[1] ** 2 || 1), 0, 1); best = Math.min(best, Math.hypot(v[0] - t * e[0], v[1] - t * e[1])); });
  return inn ? 0 : best;
}
/**
 * Where the pointer's ray (from eye, along the unit v) has an arrow's tip: on the sphere of radius L about the arrow's foot o,
 * on the side of it away from the eye (far) or toward it; beside the sphere, its rim. Returns the arrow's direction. An arrow
 * that lay across the view (d0: how much of it pointed away from the eye, −1 to 1) goes round in that plane, and points toward
 * the eye or away only as the pointer comes well in toward its foot: nobody follows the rim exactly.
 */
export function tipAim(eye, v, o, L, far, d0) {
  const c = sub(o, eye), t = dot(c, v), m = sub(mul(v, t), c), d2 = dot(m, m);
  const s = d2 >= L * L ? norm(m) : norm(add(m, mul(v, (far ? 1 : -1) * Math.sqrt(L * L - d2)))); if (d0 === undefined) return s;
  const n = norm(c), ds = dot(s, n), r = Math.sqrt(Math.max(0, 1 - ds * ds)), r0 = Math.sqrt(Math.max(0, 1 - d0 * d0)); if (r < 1e-6) return s;
  const w = Math.max(1 - step(0.35, 0.65, r), 1 - step(0.6, 0.85, r0)), d = d0 + (ds - d0) * w;
  return norm(add(mul(norm(sub(s, mul(n, ds))), Math.sqrt(Math.max(0, 1 - d * d))), mul(n, d)));
}
/**
 * The angles x (degrees, each within lim) that bring the direction turn(x) onto want, the least changed from x0 (each costing
 * cost); last: where the last frame had them, also tried from. Where want is out of reach, the nearest there is.
 */
export function aimTurns(turn, want, x0, lim, cost, last = x0) {
  const n = x0.length, lo = lim.map((l, i) => Math.min(l[0], x0[i])), hi = lim.map((l, i) => Math.max(l[1], x0[i])), g = cost.map((c) => 1e-3 * (c / 90) ** 2);
  const F = (x) => { const e = sub(turn(x), want); return dot(e, e) + x.reduce((q, v, i) => q + g[i] * (v - x0[i]) ** 2, 0); };
  const from = (a) => {
    let x = a.map((v, i) => clamp(v, lo[i], hi[i])), f = F(x), lam = 1e-6;
    for (let r = 0; r < 60 && lam < 10; r++) {
      const d = turn(x), e = sub(want, d), J = x.map((v, i) => { const h = v + 0.1 > hi[i] ? -0.1 : 0.1, y = [...x]; y[i] += h; return mul(sub(turn(y), d), 1 / h); });
      const b = x.map((v, i) => dot(J[i], e) - g[i] * (v - x0[i])), free = x.map((v, i) => !((v >= hi[i] && b[i] > 0) || (v <= lo[i] && b[i] < 0)));
      const A = x.map((_, i) => x.map((_, j) => (i === j ? g[i] + lam + dot(J[i], J[i]) : free[i] && free[j] ? dot(J[i], J[j]) : 0))), q = b.map((v, i) => (free[i] ? v : 0));
      for (let i = 0; i < n; i++) { const k = A[i][i]; for (let j = 0; j < n; j++) A[i][j] /= k; q[i] /= k; for (let w = 0; w < n; w++) if (w !== i) { const c = A[w][i]; for (let j = 0; j < n; j++) A[w][j] -= c * A[i][j]; q[w] -= c * q[i]; } }
      const big = Math.max(...q.map(Math.abs)), c = big > 25 ? 25 / big : 1, y = x.map((v, i) => clamp(v + q[i] * c, lo[i], hi[i])), fy = F(y);
      if (fy < f) { const done = f - fy < 1e-12; x = y; f = fy; lam = Math.max(1e-8, lam / 4); if (done) break; } else lam *= 8;
    }
    return { x, f };
  };
  const a = from(x0), b = last === x0 ? a : from(last);
  return a.f < b.f - 1e-7 ? a.x : b.x;
}
/**
 * Two fingers on a touchpad and a mouse's wheel both come as wheel events. A wheel turns in notches, straight up and down; two
 * fingers move in small uneven steps, sideways too. Returns true (a touchpad), false (a wheel), or null: it does not show.
 */
export function isPad(e) {
  if (e.ctrlKey && e.deltaMode === 0 && Math.abs(e.deltaY) < 40 && e.deltaY % 1) return true;   // (pinched)
  if (e.deltaMode !== 0) return false;
  if (e.deltaX && e.deltaY) return true;
  const y = Math.abs(e.deltaY), n = Math.abs(e.wheelDeltaY ?? 0);
  if (!e.deltaX && n && n % 120 === 0 && n !== 3 * y) return false;
  if (!e.deltaX && y >= 100 && y % 50 === 0) return false;
  if (n && n === 3 * y && n % 120) return true;
  return null;
}
