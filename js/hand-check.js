// Where the hands go through each other, or through the sleeves, in a pose (Dave, 22 Dec: "The monks hands aren't quite
// right as they sometimes brush through one another or the monk's sleeves"): for the pose tool's "check". The hands are
// rounded rods, their thickness measured on the figure's own mesh: four through the palm, from the wrist to each
// knuckle, and three to a finger. A forearm is its own surface, sleeve and all, as it is skinned in that pose: how far
// out it is from the line of the bone, by the way along it and round it. So it goes for a bare arm and for a wide sleeve.
// Points are in the display frame (metres).

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a) => Math.hypot(a[0], a[1], a[2]), norm = (a) => mul(a, 1 / (len(a) || 1));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const clamp = (v) => Math.max(0, Math.min(1, v));
const SIDE = { R: 'right', L: 'left' }, SIDES = ['R', 'L'];
const NAMES = ['thumb', 'index finger', 'middle finger', 'ring finger', 'little finger'];
/** How far in counts (m): fingers pressed together give a little, cloth more. */
export const GIVE = { hand: 0.005, sleeve: 0.01 };

/** How near two line segments come. */
export function segSeg(p1, q1, p2, q2) {
  const d1 = sub(q1, p1), d2 = sub(q2, p2), r = sub(p1, p2), a = dot(d1, d1), e = dot(d2, d2), f = dot(d2, r);
  let s, t;
  if (a < 1e-12 && e < 1e-12) return len(r);
  if (a < 1e-12) { s = 0; t = clamp(f / e); }
  else {
    const c = dot(d1, r);
    if (e < 1e-12) { t = 0; s = clamp(-c / a); }
    else {
      const b = dot(d1, d2), den = a * e - b * b;
      s = den > 1e-12 ? clamp((b * f - c * e) / den) : 0; t = (b * s + f) / e;
      if (t < 0) { t = 0; s = clamp(-c / a); } else if (t > 1) { t = 1; s = clamp((b - c) / a); }
    }
  }
  return len(sub(add(p1, mul(d1, s)), add(p2, mul(d2, t))));
}
const toSeg = (p, a, b) => { const ab = sub(b, a), u = clamp(dot(sub(p, a), ab) / (dot(ab, ab) || 1)); return len(sub(p, add(a, mul(ab, u)))); };

const STEP = 0.025, ROUND = 16;                          // (the forearm's surface: each 2.5 cm along, 16 ways round)
/** A forearm's surface from its points: { depth(p): how far inside it p is (m; below 0, outside), or -Infinity past its ends }. */
export function surface(E, H, pts) {
  const u = norm(sub(H, E)), x = norm(cross(Math.abs(u[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], u)), y = cross(u, x);
  const put = (p) => { const d = sub(p, E), a = dot(d, u), X = dot(d, x), Y = dot(d, y); return { a, r: Math.hypot(X, Y), k: (Math.round((Math.atan2(Y, X) / (2 * Math.PI)) * ROUND) + ROUND) % ROUND }; };
  const rows = new Map(); let end = 0;
  for (const p of pts) { const q = put(p); if (q.a < 0) continue; end = Math.max(end, q.a); const i = Math.floor(q.a / STEP), R = rows.get(i) ?? rows.set(i, new Float32Array(ROUND)).get(i); R[q.k] = Math.max(R[q.k], q.r); }
  for (const R of rows.values()) {                       // (no point that way round: between its neighbours', if they are near)
    const was = [...R];
    for (let k = 0; k < ROUND; k++) if (!was[k]) {
      let a = 1, b = 1; while (a < 5 && !was[(k - a + ROUND) % ROUND]) a++; while (b < 5 && !was[(k + b) % ROUND]) b++;
      if (a + b <= 5) R[k] = (was[(k - a + ROUND) % ROUND] * b + was[(k + b) % ROUND] * a) / (a + b);   // (a wider gap is open: a cuff cut on the slant)
    }
  }
  return { end, depth(p) { const q = put(p); if (q.a < 0 || q.a > end) return -Infinity; const R = rows.get(Math.floor(q.a / STEP)); return R?.[q.k] ? R[q.k] - q.r : -Infinity; } };
}

/** The hands of an avatar checked in the pose it is in: (W) → [{ key, what, depth }], W from its rig.fk(). */
export function handsCheck(av) {
  const m = av.mesh, B = m.skeleton.bones, rig = av.rig, find = (s, n) => B.findIndex((b) => b.name.endsWith(`${s} ${n}`));
  const main = (v) => { let best = 0, bb = -1; for (let k = 0; k < 4; k++) { const w = (m.weights[v] >>> (8 * k)) & 255; if (w > best) { best = w; bb = (m.boneIdx[v] >>> (8 * k)) & 255; } } return bb; };
  const own = new Map(); for (let v = 0; v < m.V; v++) { const b = main(v); (own.get(b) ?? own.set(b, []).get(b)).push(v); }
  const at0 = (i) => { const M = B[i].boneInverse, t = [M[12], M[13], M[14]]; return [0, 1, 2].map((r) => -(M[r * 4] * t[0] + M[r * 4 + 1] * t[1] + M[r * 4 + 2] * t[2]) / (M[r * 4] ** 2 + M[r * 4 + 1] ** 2 + M[r * 4 + 2] ** 2)); };   // (a joint as the mesh was made)
  const pos0 = (v) => [m.position[3 * v], m.position[3 * v + 1], m.position[3 * v + 2]];
  const mid = (a, f = 0.5) => a.sort((x, y) => x - y)[Math.floor(a.length * f)];
  const skinned = (v) => {
    const p = pos0(v), o = [0, 0, 0], S = av.skin;
    for (let k = 0; k < 4; k++) { const w = ((m.weights[v] >>> (8 * k)) & 255) / 255; if (!w) continue; const j = ((m.boneIdx[v] >>> (8 * k)) & 255) * 16; for (let r = 0; r < 3; r++) o[r] += w * (S[j + r] * p[0] + S[j + 4 + r] * p[1] + S[j + 8 + r] * p[2] + S[j + 12 + r]); }
    return o;                                            // (the skin's matrices go to the display frame)
  };
  const hands = {};
  for (const s of SIDES) {
    const h = find(s, 'Hand'), fore = find(s, 'Forearm'), chains = [0, 1, 2, 3, 4].map((f) => [`Finger${f}`, `Finger${f}1`, `Finger${f}2`].map((n) => find(s, n)));
    if (h < 0 || fore < 0 || chains.some((c) => c.some((i) => i < 0))) continue;
    const H0 = at0(h), E0 = at0(fore), K0 = chains.map((c) => at0(c[0]));
    // (the palm: the bones run nearer the back of the hand, so its rods are moved to the middle of its thickness)
    let n = norm(cross(sub(K0[2], H0), sub(K0[1], K0[4]))); if (dot(sub(K0[0], H0), n) < 0) n = mul(n, -1);
    const deep = (own.get(h) ?? []).map(pos0).filter((p) => { const u = dot(sub(p, H0), sub(K0[2], H0)) / dot(sub(K0[2], H0), sub(K0[2], H0)); return u > 0.3 && u < 0.95; }).map((p) => dot(sub(p, H0), n));
    const front = mid([...deep], 0.8) ?? 0.013, back = mid([...deep], 0.2) ?? -0.013, palm = (front - back) / 2, off = (front + back) / 2;
    const thick = chains.map((c, f) => mid([0, 1].flatMap((j) => (own.get(c[j]) ?? []).map((v) => toSeg(pos0(v), at0(c[j]), at0(c[j + 1]))))) ?? (f ? 0.008 : 0.01));
    const arm = B.map((b, i) => i).filter((i) => i === fore || new RegExp(`${s} Fore`).test(B[i].name)).flatMap((i) => own.get(i) ?? []);
    const r0 = (v) => toSeg(pos0(v), E0, H0), L = len(sub(H0, E0)), cuff = arm.filter((v) => dot(sub(pos0(v), E0), sub(H0, E0)) / L > L - 0.06);
    const loose = (mid(cuff.map(r0), 0.8) ?? 0) > 0.05;
    hands[s] = { h, fore, chains, palm, off, thick, arm, loose, cuff: loose ? cuff.filter((v) => r0(v) > 0.04) : [], rest: 0 };
  }
  const word = (s) => (hands[s].loose ? `the ${SIDE[s]} sleeve` : `the ${SIDE[s]} forearm`);
  /** A hand's rods: { n: 'palm' or its finger, a, b, r }. */
  const rods = (s, W) => {
    const D = hands[s], H = rig.at(W, D.h), out = [], o = mul(rig.handAxes(s, W)?.palm ?? [0, 0, 0], D.off);
    for (let f = 0; f < 5; f++) {
      const J = [...D.chains[f].map((i) => rig.at(W, i)), rig.fingerTip(s, f, W)]; if (f) out.push({ n: 'hand', a: add(H, o), b: add(J[0], o), r: D.palm });
      for (let j = 0; j < 3; j++) { const b = j === 2 ? add(J[3], mul(norm(sub(J[2], J[3])), Math.min(D.thick[f], len(sub(J[2], J[3]))))) : J[j + 1]; out.push({ n: f || j ? NAMES[f] : 'hand', a: J[j], b, r: D.thick[f] }); }   // (a rod's round end is a finger's tip)
    }
    return out;
  };
  /** How far a hand is through its own wide sleeve. */
  const through = (s, R) => { let d = 0; for (const v of hands[s].cuff) { const p = skinned(v); for (const r of R) if (r.n === 'hand') d = Math.max(d, r.r - toSeg(p, r.a, r.b)); } return d; };
  const calm = () => { const W = rig.skin(); for (const s of SIDES) if (hands[s]?.cuff.length) hands[s].rest = through(s, rods(s, W)); };
  let ready = false;
  const check = (W) => {
    if (!hands.R || !hands.L) return [];
    if (!ready) {                                        // (first, with the wrists straight: a hand lies against its cuff a little then too)
      ready = true; const q = av.pose.quat, was = q.slice(); for (const s of SIDES) { const i = hands[s].h, r = B[i].restQuat ?? null; if (r) q.set(r, i * 4); } calm(); q.set(was); W = rig.fk();
    }
    const out = [], R = { R: rods('R', W), L: rods('L', W) }, worst = new Map();
    const tell = (key, what, depth) => { const f = worst.get(key); if (!f || depth > f.depth) worst.set(key, { key, what, depth }); };
    const box = (P) => { const lo = [9, 9, 9], hi = [-9, -9, -9]; for (const p of P) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p[k]); hi[k] = Math.max(hi[k], p[k]); } return { lo, hi }; };
    const near = (a, b, by) => [0, 1, 2].every((k) => a.lo[k] < b.hi[k] + by && b.lo[k] < a.hi[k] + by), ends = (s) => box(R[s].flatMap((r) => [r.a, r.b]));
    const HB = { R: ends('R'), L: ends('L') };
    if (near(HB.R, HB.L, 0.04)) for (const a of R.R) for (const b of R.L) {
      const d = a.r + b.r - segSeg(a.a, a.b, b.a, b.b); if (d > GIVE.hand) tell(`${a.n}|${b.n}`, `the right ${a.n} into the left ${b.n}`, d);
    }
    // the forearms, each against the other hand and the other's sleeve
    const F = {}, P = {}; for (const s of SIDES) { const E = rig.at(W, hands[s].fore), H = rig.at(W, hands[s].h); F[s] = box([E, H]); }
    for (const s of SIDES) {
      const o = s === 'R' ? 'L' : 'R'; if (!near(F[s], HB[o], 0.2)) continue;
      P[s] ??= hands[s].arm.map(skinned); const S = surface(rig.at(W, hands[s].fore), rig.at(W, hands[s].h), P[s]), give = hands[s].loose ? GIVE.sleeve : GIVE.hand;
      for (const r of R[o]) for (let i = 0; i <= 4; i++) { const d = S.depth(add(r.a, mul(sub(r.b, r.a), i / 4))) + r.r; if (d > give) tell(`${o} hand|${s} arm`, `the ${SIDE[o]} ${r.n} into ${word(s)}`, d); }
      P[o] ??= hands[o].arm.map(skinned); const every = Math.max(1, Math.floor(P[o].length / 500));
      for (let i = 0; i < P[o].length; i += every) { const d = S.depth(P[o][i]); if (d > give) tell('arms', `${word(o)} into ${word(s)}`, d); }
    }
    for (const s of SIDES) if (hands[s].cuff.length) { const d = through(s, R[s]) - hands[s].rest; if (d > GIVE.hand) tell(`${s} cuff`, `the ${SIDE[s]} hand through its own sleeve`, d); }
    out.push(...worst.values()); return out;
  };
  check.hands = hands; check.skinned = skinned; check.rods = rods;
  return check;
}
