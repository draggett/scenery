// How someone sits at a table while they wait, and one finger put to something on it (Dave, 22 Dec, of the chess players:
// "When waiting to make a move, consider a stochastic choice of hands on lap, chin on left hand, and elbows on the table";
// "On resign, tip the king over with one finger."). The chin on a hand and the elbows on the table gave way to two poses of
// Dave's own, made in the pose tool (23 Dec: "please use these as inspiration"): "head on hand", the head tilted onto the curled
// left hand, and "interlinked hands", the hands clasped before the chest. Worked out on whichever body it is, from the table's edge and top, in
// three parts: the back bent as far as it takes (bendFor), the arms as they are to be (solve), and the way there: from the
// lap back past the table's edge (over), so that no arm goes up through the table. js/avatar.js (waitPose, fingerTo) blends them.
// Points are in the display frame (the figure at the origin, x to its left, y up, z forward).

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const len = (a) => Math.hypot(...a), norm = (a) => mul(a, 1 / (len(a) || 1)), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const SIDE = { L: 1, R: -1 }, ELBOW = 0.038, IN = 0.035;   // (m: the elbow's joint over the table; how far in from the edge it rests)

/** The lengths and joints of an arm, as posed. */
function arm(rig, s, W = rig.fk()) {
  const b = rig.b, S = rig.at(W, b[`${s}UpperArm`]), E = rig.at(W, b[`${s}Forearm`]), H = rig.at(W, b[`${s}Hand`]);
  return { S, E, H, L1: len(sub(E, S)), L2: len(sub(H, E)) };
}
/** An arm put with its elbow at E and its wrist toward H. */
function putArm(rig, s, E, H) {
  const b = rig.b;
  rig.aim(rig.fk(), b[`${s}UpperArm`], b[`${s}Forearm`], E);
  rig.aim(rig.fk(), b[`${s}Forearm`], b[`${s}Hand`], H);
}
const about = (a) => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)];
const toLeft = (a) => [0, 0, -Math.sin(a / 2), Math.cos(a / 2)];
/** Leaning on a table, by a (radians; or { a, side }: side, over to the left as well, the head following under half of it), k of the way: from the hips more than the back, the head kept up by most of it, and the
 * shoulders let forward and down (bent in the back alone, the shoulders hardly come down, and it takes a hunch to get an elbow there). */
export function leanOn(rig, by, k = 1) {
  if (k <= 0) return; const { a, side = 0 } = typeof by === 'number' ? { a: by } : by;
  const B = rig.av.mesh.skeleton.bones, J = (rig.leanBones ??= ['Spine', 'Spine1', 'Spine2', 'L Clavicle', 'R Clavicle'].map((n) => B.findIndex((x) => x.name.endsWith(n))));
  [0.7, 0.15, 0.15].forEach((w, i) => { if (J[i] >= 0) rig.turn(rig.fk(), J[i], about(a * w * k)); });
  if (rig.b.head >= 0) rig.turn(rig.fk(), rig.b.head, about(-a * 0.6 * k));
  if (side) { [0.5, 0.25, 0.25].forEach((w, i) => { if (J[i] >= 0) rig.turn(rig.fk(), J[i], toLeft(side * w * k)); }); if (rig.b.head >= 0) rig.turn(rig.fk(), rig.b.head, toLeft(-side * 0.6 * k)); }
  for (const [s, c] of [['L', J[3]], ['R', J[4]]]) if (c >= 0) { const W = rig.fk(), i = rig.b[`${s}UpperArm`]; rig.aim(W, c, i, add(rig.at(W, i), [0, -0.03 * k, 0.03 * k])); }
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** How big its hands are, beside the figure Dave posed (wrist to the middle finger's knuckle). */
const HAND = 0.0956;
function handSize(rig) {
  if (rig.handK) return rig.handK; const B = rig.av.mesh.skeleton.bones, W = rig.fk(), i = B.findIndex((b) => b.name.endsWith('L Finger2'));
  return (rig.handK = i < 0 ? 1 : len(sub(rig.at(W, i), rig.at(W, rig.b.LHand))) / HAND);
}

// "head on hand" (Dave, 23 Dec: "The head should rest on the knuckles on side of the jaw, not on the chin"), in the head's own frame (left, up,
// forward, from between the eyes): into: the way the knuckles press; the hand along and its palm, turned down and back, no further round than a wrist goes; from: where the
// knuckles come from, clear of any face, to be brought up to the jaw
const JAW = { from: [0.105, -0.115, -0.045], into: [-0.824, 0.566, 0], along: [-0.868, 0.35, -0.352], palm: [0.077, -0.607, -0.791], grip: 1, tilt: 0.157 };
const PRESS = 0.005, USUAL = 0.052;                       // (m: how far the knuckles press in; how far they come on the figure Dave posed)
/** The head tilted onto the left hand, k of the way: the further, the narrower the face (Dave, 23 Dec: "as her head is narrower than a
 * man the curled fist didn't reach the side of her face. She needs a more pronounced head tilt to compensate"). */
export function tiltHead(rig, k = 1) { if (k > 0) rig.tilt((JAW.tilt + Math.max(0, (rig.jawIn ?? USUAL) - USUAL) / 0.1) * k); }
/** A corner of the mesh as posed, and the bone that has most of it. */
function skinned(m, S, v) { const p = [0, 0, 0]; for (let k = 0; k < 4; k++) { const w = ((m.weights[v] >>> (8 * k)) & 255) / 255, j = ((m.boneIdx[v] >>> (8 * k)) & 255) * 16; if (w) for (let r = 0; r < 3; r++) p[r] += w * (S[j + r] * m.position[3 * v] + S[j + 4 + r] * m.position[3 * v + 1] + S[j + 8 + r] * m.position[3 * v + 2] + S[j + 12 + r]); } return p; }
const mainBone = (m, v) => { let best = 0, b = -1; for (let k = 0; k < 4; k++) { const w = (m.weights[v] >>> (8 * k)) & 255; if (w > best) { best = w; b = (m.boneIdx[v] >>> (8 * k)) & 255; } } return b; };
/** How far the left sleeve stands out from the forearm, at its widest (m): about 0.06 on a shirt, twice that and more on a habit or a gown. */
function sleeveOut(rig) {
  const { mesh: m, skin: S } = rig.av, W = rig.skin(), { E, H } = arm(rig, 'L', W), d = norm(sub(H, E)); let far = 0;
  for (let v = 0; v < m.V; v++) if (mainBone(m, v) === rig.b.LForearm) { const p = sub(skinned(m, S, v), E); far = Math.max(far, len(sub(p, mul(d, dot(p, d))))); }
  return far;
}
/** How much nearer the knuckles must come to press on this jaw (m), measured on the figure's own surface, as posed. */
function jawGap(rig) {
  const W = rig.skin(), { mesh: m, skin: S } = rig.av, B = m.skeleton.bones, f = rig.faceDir(W), l = rig.leftDir(W), u = cross(f, l), F = rig.facePoint(W);
  const at = (v) => { const d = sub(skinned(m, S, v), F); return [dot(d, l), dot(d, u), dot(d, f)]; };
  const main = (v) => mainBone(m, v);
  const fist = B.map((b) => / L (Hand|Finger[1-4])/.test(b.name)), heads = new Set([rig.b.head]), hand = [], face = [], seen = new Uint8Array(m.V);
  B.forEach((b, i) => { if (heads.has(b.parent)) heads.add(i); });
  for (let v = 0; v < m.V; v++) if (fist[main(v)]) hand.push(at(v));
  // (the face's own skin: not the neck or the hair, nor a hat or a veil)
  for (const M of m.materials) if (/_head$/.test(M.name || '')) for (let k = M.first; k < M.first + M.count; k++) { const v = m.index[k]; if (seen[v]) continue; seen[v] = 1; if (!heads.has(main(v))) continue; const p = at(v); if (p[0] > 0.02 && p[1] < 0.02 && p[1] > -0.16) face.push(p); }
  // (looked at along the way they press, by the centimetre: the foremost of the knuckles against the nearest of the face about there; the 12 nearest)
  const n = JAW.into, t = cross(n, [0, 0, 1]), key = (p, x = 0, y = 0) => `${Math.round(dot(p, t) * 100) + x},${Math.round(p[2] * 100) + y}`, H = new Map(), G = new Map();
  for (const h of hand) { const k = key(h); H.set(k, Math.max(H.get(k) ?? -9, dot(h, n))); }
  for (const p of face) for (let x = -1; x < 2; x++) for (let y = -1; y < 2; y++) { const k = key(p, x, y); G.set(k, Math.min(G.get(k) ?? 9, dot(p, n))); }
  const D = [...H].map(([k, h]) => (G.get(k) ?? 9) - h).filter((d) => d < 1).sort((a, b) => a - b).slice(0, 12);
  return D.length < 12 ? 0 : D.reduce((a, d) => a + d, 0) / D.length + PRESS;
}
function cheek(rig, W) {
  const f = rig.faceDir(W), l = rig.leftDir(W), u = cross(f, l), out = (v) => add(add(mul(l, v[0]), mul(u, v[1])), mul(f, v[2])), K = handSize(rig), a = norm(JAW.along), p = norm(JAW.palm);
  // (the wrist from the knuckles: the hand's length back, and a little of the first joints')
  const wrist = sub(add(JAW.from, mul(JAW.into, rig.jawIn ?? USUAL)), add(mul(a, (HAND + 0.008) * K), mul(p, 0.018 * K)));
  return { H: add(rig.facePoint(W), out(wrist)), along: out(a), palm: out(p) };
}
/** Where the left elbow rests on the table with the wrist at H: as far as the upper arm from the shoulder, the forearm from the
 * wrist, the outer of the two such places. null where there is none on the table; near: the nearest to it. */
function elbowUnder(rig, H, T, W, near = false) {
  const { S, L1, L2 } = arm(rig, 'L', W), y = T.top + ELBOW, r1 = Math.sqrt(Math.max(0, L1 * L1 - (S[1] - y) ** 2)), r2 = Math.sqrt(Math.max(0, L2 * L2 - (H[1] - y) ** 2));
  const dx = H[0] - S[0], dz = H[2] - S[2], d = Math.hypot(dx, dz) || 1e-6, a = (r1 * r1 - r2 * r2 + d * d) / (2 * d), hh = r1 * r1 - a * a, out = S[1] - y > L1 || H[1] - y > L2 || H[1] < y;
  if (!near && (out || hh < 0)) return null;
  const h = Math.sqrt(Math.max(0, hh)), P = [1, -1].map((g) => [S[0] + (dx * a + g * dz * h) / d, y, S[2] + (dz * a - g * dx * h) / d]), E = P[0][0] > P[1][0] ? P[0] : P[1];
  return near || E[2] >= T.edge + IN ? E : null;
}

// "interlinked hands": each wrist about the point between the two, and the way each hand lies: as Dave set it, but for a few
// millimetres, by which the fingers go between each other and hardly into each other (js/hand-check.js)
const CLASP = {
  up: 0.123, back: -0.08,                               // (m: that point over the table's top, and short of its edge)
  L: { at: [0.075, 0.009, -0.008], along: [-0.495, 0.105, 0.863], palm: [-0.865, -0.157, -0.477], grip: 0.336, spread: 17.8 },
  R: { at: [-0.075, -0.009, 0.008], along: [0.355, 0.196, 0.914], palm: [0.925, -0.217, -0.313], grip: 0.452, spread: 16.4 }
};
/** The hands clasped, or on the way there as in his clip: inn 0 to 1: brought together from beside each other, the fingers straight and
 * spread, those of one before the gaps of the other; curl 0 to 1: then the fingers closed. */
export function clasp(rig, T, inn = 1, curl = 1) {
  const K = handSize(rig), mid = [0, T.top + CLASP.up, T.edge + CLASP.back];
  for (const s of ['L', 'R']) {
    const c = CLASP[s];
    rig.handsAt({ [s]: add(add(mid, mul(c.at, K)), [SIDE[s] * (1 - inn) * 0.05, 0, 0]) }); rig.orientHand(s, norm(c.along), norm(c.palm));
    rig.openHand(s); rig.grip(s, c.grip * curl); rig.spread(s, c.spread);
  }
}

/** Is an elbow at E clear of what is on the table (T.wide: how far that reaches to each side of its middle, T.x, and toward the table's edge)? Beside
 * its near corner, and back by the edge (Dave, 23 Dec: "their elbows must be back at the edge of the table to avoid brushing pieces on
 * the board. I suggest placing the elbow close to the edge and just outside the corner of the board"). */
const ASIDE = 0.05, BACK = 0.035;                       // (m: the elbow's joint from the board's side; how much further in than IN it may be)
const aside = (E, T, more = 0, sleeve = 0) => E[0] >= T.x + T.wide + ASIDE + Math.max(0, Math.min(0.06, (sleeve - 0.08) * 0.8)) &&   // (a wide sleeve hangs over the board from there: further out)
  E[2] <= T.edge + IN + BACK + more;
/** How far the back must bend (radians, or as leanOn has it) for a waiting pose; the pose is left as it was. look: (rig) → the head turned as it will be. */
export function bendFor(rig, name, T, save, look = null) {
  if (name === 'lap') return 0; if (name === 'clasp') return 0.12;
  const back = save(), bend = (a) => { back(); leanOn(rig, a); look?.(); tiltHead(rig); }; let best = null;
  // (its jaw measured against its knuckles, the first time)
  const P = rig.av.mesh.position, first = rig.jawOf !== P; if (first) { rig.jawOf = P; rig.jawIn = USUAL; rig.sleeve = sleeveOut(rig); }
  // (the least over to the side that has the elbow where it should be; failing that, a little further in, but still beside the board)
  for (const more of [0, 0.03, 0.06]) for (let side = 0; side <= 0.56 && !best; side += 0.04) for (let a = 0.08; a <= 0.6 && !best; a += 0.04) {
    bend({ a, side }); const W = rig.fk(), E = elbowUnder(rig, cheek(rig, W).H, T, W); if (E && aside(E, T, more, rig.sleeve)) best = { a, side, E };
  }
  if (first && best !== null) { bend(best); solve(rig, name, T); rig.jawIn = Math.max(0, Math.min(0.09, USUAL + jawGap(rig))); back(); return bendFor(rig, name, T, save, look); }
  if (first) rig.jawOf = null;
  back(); return best;                                  // (null: this body can't, at this table)
}
/** The elbow kept where it was put down, at E, as the head turns to look about: the body sways over it by what that takes, a step
 * nearer each frame (k < 1, on its way there: four). sway: { a, side }, kept from frame to frame. */
export function plant(rig, E, T, sway, k = 1) {
  const q = rig.av.pose.quat, p = rig.av.pose.pos, q0 = q.slice(), p0 = p.slice(), B = rig.av.mesh.skeleton.bones, j = (rig.swayBone ??= B.findIndex((b) => b.name.endsWith('Spine')));
  const put = (a, side) => { q.set(q0); p.set(p0); rig.turn(rig.fk(), j, about(a)); rig.turn(rig.fk(), j, toLeft(side)); }, D = 0.01, most = 0.2, lim = (v) => Math.max(-most, Math.min(most, v));
  const off = (a, side) => { put(a, side); const W = rig.fk(), e = elbowUnder(rig, cheek(rig, W).H, T, W, true); return [e[0] - E[0], e[2] - E[2]]; };
  for (let i = 0; i < (k < 1 ? 4 : 1); i++) {
    const o = off(sway.a, sway.side), x = off(sway.a + D, sway.side), y = off(sway.a, sway.side + D), a = (x[0] - o[0]) / D, b = (y[0] - o[0]) / D, c = (x[1] - o[1]) / D, d = (y[1] - o[1]) / D;
    // (least squares, damped: near where the arm is straight a little sway takes the elbow far)
    const M = 0.002, A = a * a + c * c + M, C = a * b + c * d, F = b * b + d * d + M, u = -(a * o[0] + c * o[1]), v = -(b * o[0] + d * o[1]), n = A * F - C * C, step = (s) => Math.max(-0.03, Math.min(0.03, s * 0.8));
    sway.a = lim(sway.a + step((u * F - v * C) / n)); sway.side = lim(sway.side + step((A * v - C * u) / n));
  }
  put(sway.a * k, sway.side * k);
}
/** Half the turn of a hand, about the forearm, taken by the forearm, as the two bones in it do (all of it at the wrist wrings the cuff). */
function rollArm(rig, s, palm) {
  const b = rig.b, i = b[`${s}Hand`], h = rig.av.mesh.skeleton.bones[i]; rig.av.pose.quat.set(h.restQuat, i * 4);
  const W = rig.fk(), A = arm(rig, s, W), d = norm(sub(A.H, A.E)), flat = (v) => norm(sub(v, mul(d, dot(v, d)))), p = flat(rig.handAxes(s, W).palm), q = flat(palm);
  const a = Math.atan2(dot(cross(p, q), d), dot(p, q)); rig.armRoll = a; rig.turn(W, b[`${s}Forearm`], [d[0] * Math.sin(a / 4), d[1] * Math.sin(a / 4), d[2] * Math.sin(a / 4), Math.cos(a / 4)]);
}
/** The arms as the waiting pose has them, the back bent and the head turned already. Hands not on the table stay as they are. */
export function solve(rig, name, T) {
  if (name === 'head') {
    const W = rig.fk(), c = cheek(rig, W); putArm(rig, 'L', elbowUnder(rig, c.H, T, W, true), c.H);
    rollArm(rig, 'L', c.palm); rig.orientHand('L', c.along, c.palm); rig.openHand('L'); rig.grip('L', JAW.grip);
  } else if (name === 'clasp') clasp(rig, T);
}
/** On the way: first the hands back from under the table, beside the body; then (up) before the chest, short of its edge and
 * higher than its top. */
export function over(rig, T, hands, up) {
  for (const s of hands) {
    const { S } = arm(rig, s);
    rig.handsAt({ [s]: up ? [S[0] * 0.95, T.top + 0.12, T.edge - 0.07] : [S[0] + SIDE[s] * 0.03, T.top - 0.1, T.edge - 0.13] });
    rig.orientHand(s, up ? [-SIDE[s] * 0.35, 1, 0.3] : [-SIDE[s] * 0.7, 0.1, 0.45], up ? [-SIDE[s] * 0.5, 0, -1] : [0, -1, 0]);   // (the fingers clear of the edge too)
  }
}
/** The elbow let hang below the line from the shoulder to the hand, and out a little, but not into a table whose top is at `top`. */
function hang(rig, s, top) {
  const { S, H, L1, L2 } = arm(rig, s), v = sub(H, S), l = len(v), u = mul(v, 1 / (l || 1)), d = Math.min(l, (L1 + L2) * 0.999), a = (L1 * L1 - L2 * L2 + d * d) / (2 * d), r = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  const flat = (w) => norm(sub(w, mul(u, dot(w, u)))), C = add(S, mul(u, a)); let E = null;
  for (let out = 0.35; out <= 3; out += 0.15) { E = add(C, mul(flat([SIDE[s] * out, -1, 0]), r)); if (E[1] > top + 0.06) break; }
  putArm(rig, s, E, H);
}
/** A hand pointing with its first finger, that finger's tip at P; toward: the way it points; top: the table's, for the elbow to hang above it (else it is as the reach leaves it). */
export function point(rig, s, P, toward, top = null) {
  const { S } = arm(rig, s);
  rig.handsAt({ [s]: add(P, mul(norm(sub(S, P)), 0.17)) }); if (top !== null) hang(rig, s, top);
  const u = norm(toward); rig.orientHand(s, u, [-SIDE[s] * 0.35, -1, 0]);
  const c = rig.fingerChain(s, 1), q = rig.av.pose.quat, was = c && c.bones.map((i) => q.slice(i * 4, i * 4 + 4));
  rig.grip(s, 0.75);
  if (c) c.bones.forEach((i, k) => q.set(was[k], i * 4));
  for (let k = 0; k < 2; k++) { const tip = rig.fingerTip(s, 1); if (tip) rig.shiftHand(s, sub(P, tip)); }
}
/** How far the back must bend for that finger to reach every point of Ps. */
export function bendToPoint(rig, s, Ps, save) {
  const back = save(); let a = 0;
  for (; a < 0.95; a += 0.05) {
    back(); rig.bend(a, s); const { S, L1, L2 } = arm(rig, s);
    if (Ps.every((P) => len(sub(P, S)) < (L1 + L2) * 0.94 + 0.13)) break;
  }
  back(); return a;
}
export { arm, dot };
