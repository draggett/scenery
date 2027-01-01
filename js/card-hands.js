// A hand of cards held as people hold them, and one card at a time picked out or put in (Dave, 31 Dec: "you hold the cards with your
// right hand, fingers slightly splayed ... in front of you and slightly to the right, the cards pinned between your thumb and your four fingers.
// You use your left hand to pick out a card with first finger and thumb, and likewise to insert a card in to the set you are holding"; and "your
// fingers must not brush through the cards, or through each other"). Each figure's grips are worked out once, on its own hands, from how thick
// its fingers are, and kept as they are in the hand's own frame; the arm then brings the hand to where the card is.
// Points are in the display frame (the figure at the origin, x to its left, y up, z forward).

export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a) => Math.hypot(...a), norm = (a) => mul(a, 1 / (len(a) || 1));
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mix = (c, a, b, d) => add(add(mul(c[0], a), mul(c[1], b)), mul(c[2], d));
const quat = (u, a) => { const s = Math.sin(a / 2); return [u[0] * s, u[1] * s, u[2] * s, Math.cos(a / 2)]; };

/** The hand's own frame: its wrist and three ways: along, out of the palm, and toward the thumb. */
export function handFrame(rig, s, W = rig.fk()) {
  const { along, palm } = rig.handAxes(s, W), P = norm(sub(palm, mul(along, dot(palm, along)))), side = mul(cross(P, along), s === 'L' ? 1 : -1);
  return { at: rig.at(W, rig.b[`${s}Hand`]), ax: [along, P, side] };
}
export const into = (F, p) => { const d = sub(p, F.at); return F.ax.map((a) => dot(a, d)); }, out = (F, v) => add(F.at, mix(F.ax, ...v));
/** A finger (1 to 4) bent at its three joints by `a` (radians), toward the palm, about the line across the hand. */
export function curl(rig, s, f, a, yaw = 0) {
  const c = rig.fingerChain(s, f); if (!c) return;
  const F = handFrame(rig, s), ax = mul(F.ax[2], s === 'L' ? -1 : 1);                  // (about it, a turn takes along toward the palm)
  if (yaw) rig.turn(rig.fk(), c.bones[0], quat(F.ax[1], yaw * (s === 'L' ? 1 : -1)));  // (yaw: toward the thumb)
  for (let j = 0; j < 3; j++) if (a[j]) rig.turn(rig.fk(), c.bones[j], quat(ax, a[j]));
}
/** The rods of a hand: { f, j, a, b, r }, a finger's three each (f 0 the thumb). */
export function rods(rig, s, W = rig.fk(), only = [0, 1, 2, 3, 4]) {
  const R = []; for (const f of only) { const c = rig.fingerChain(s, f); if (!c) continue; const P = [...c.bones.map((i) => rig.at(W, i)), rig.fingerTip(s, f, W)], r = rig.fingerThick(s, f);
    P[3] = add(P[3], mul(norm(sub(P[2], P[3])), Math.min(r, len(sub(P[2], P[3]))))); for (let j = 0; j < 3; j++) R.push({ f, j, a: P[j], b: P[j + 1], r: j ? r : Math.min(rig.fingerThick(s, f, true), r * 1.35) }); }
  return R;
}
/** The fingers of a hand as they are, to be put back so on any arm. */
export const fingersNow = (rig, s) => { const B = rig.av.mesh.skeleton.bones, q = rig.av.pose.quat; return B.flatMap((b, i) => (b.name.includes(`${s} Finger`) ? [[i, [...q.slice(i * 4, i * 4 + 4)]]] : [])); };
export function setFingers(rig, A, B = null, u = 0, w = 1) {
  const q = rig.av.pose.quat; A.forEach(([i, a], k) => { let v = a; const step = (x, y, t) => { const s = x[0] * y[0] + x[1] * y[1] + x[2] * y[2] + x[3] * y[3] < 0 ? -1 : 1, m = x.map((c, n) => c * (1 - t) + s * y[n] * t), l = Math.hypot(...m); return m.map((c) => c / l); };
    if (B && u) v = step(v, B[k][1], u); if (w < 1) v = step([...q.slice(i * 4, i * 4 + 4)], v, w); q.set(v, i * 4); });
}
/** An arm brought so that the hand's own frame is F (its wrist and ways), its fingers left as they are; pole: which way the elbow goes. */
export function putHand(rig, s, F, pole, w = 1) { rig.handsAt({ [s]: F.at }, w, { [s]: pole }); rig.orientHand(s, F.ax[0], F.ax[1], w); }

// ---- the cards, as the hands meet them. In the fan's own frame: x to the holder's right, u up, n toward them, from the point the cards turn about.
export const FAN = { w: 0.027, r0: 0.022, r1: 0.103, thick: 0.0006, apart: 0.00096, turn: 0.125, lean: Math.PI / 2 - 0.5 };
/** Card i of n in the fan: a, how far it is turned (to the right, radians), and n, how far forward it lies. */
export const inFan = (i, n) => ({ a: (i - (n - 1) / 2) * FAN.turn, n: FAN.apart * (i - n / 2) });
/** How far a rod is from a card (m; below 0: into it), both in the fan's frame; up: how far the card is raised out of the fan. */
export function gap(p, q, r, c, up = 0) {
  let best = 1; const sn = Math.sin(c.a), cs = Math.cos(c.a);
  for (let k = 0; k <= 8; k++) {
    const x = p[0] + (q[0] - p[0]) * k / 8, u = p[1] + (q[1] - p[1]) * k / 8, n = p[2] + (q[2] - p[2]) * k / 8, s = x * sn + u * cs, t = x * cs - u * sn;
    best = Math.min(best, Math.hypot(Math.max(FAN.r0 + up - s, 0, s - FAN.r1 - up), Math.max(Math.abs(t) - FAN.w, 0), Math.max(Math.abs(n - c.n) - FAN.thick / 2, 0)) - r);
  }
  return best;
}
const least = (go, lo, hi, n = 12) => { for (; n > 0; n--) { const m = (lo + hi) / 2; if (go(m)) lo = m; else hi = m; } return lo; };   // (the furthest that still will)
const kept = (rig, s, f) => { const c = rig.fingerChain(s, f), q = rig.av.pose.quat, was = c.bones.map((i) => [...q.slice(i * 4, i * 4 + 4)]); return () => c.bones.forEach((i, j) => q.set(was[j], i * 4)); };
/** The thumb's tip brought against a plane (display frame: a point on it, its way out toward the thumb), near P: as near as it comes without going in. */
function thumbOn(rig, s, P, n) {
  const r = rig.fingerThick(s, 0), back = kept(rig, s, 0);
  const clear = (d) => { back(); rig.fingerTo(s, 0, add(P, mul(n, r + d)), 1, 12); return Math.min(...rods(rig, s, rig.fk(), [0]).filter((o) => o.j === 2).flatMap((o) => [o.a, o.b].map((v) => dot(sub(v, P), n) - o.r))); };
  const d = -least((v) => clear(-v) > 0.0003, -0.006, 0.02); clear(d); return d;
}
export const HOLD = { th: 0.433, ps: -0.681, ro: -0.167, x: 0.0633, u: -0.0481, n: 0.03, spread: 4.6, tx: 0.011, tu: 0.0389 };   // (found by search, on a woman's hand and a man's: every finger wholly behind the cards, the wrist nearly straight)
/** The holding hand (the right) shaped round the fan: its four fingers behind the cards, spread a little, each bent till it lies against them, and the thumb on their faces. { fingers, F: the hand in the fan's frame, bend }. */
export function holdShape(rig, s = 'R', p = HOLD, most = 11) {
  rig.openHand(s); rig.spread(s, p.spread);
  const al = [-Math.sin(p.th) * Math.cos(p.ps), Math.cos(p.th) * Math.cos(p.ps), Math.sin(p.ps)], p0 = norm(sub([0, 0, 1], mul(al, al[2]))), s0 = mul(cross(p0, al), -1), pm = add(mul(p0, Math.cos(p.ro)), mul(s0, Math.sin(p.ro)));
  const F = { at: [p.x, p.u, p.n], ax: [al, pm, mul(cross(pm, al), -1)] }, H = handFrame(rig, s), G = (v) => out(F, into(H, v)), G1 = (v) => out(H, into(F, v)), back = -FAN.apart * most / 2 - FAN.thick / 2, bend = [];
  for (const f of [1, 2, 3, 4]) {
    const was = kept(rig, s, f), clear = (v) => { was(); curl(rig, s, f, [v, v * 0.9, v * 0.5]); return Math.min(...rods(rig, s, rig.fk(), [f]).flatMap((o) => [o.a, o.b].map((q) => back - G(q)[2] - o.r))) > 0.0003; };
    const v = least(clear, -0.25, 1.3); clear(v); bend.push(v);
  }
  const face = FAN.apart * (most / 2 - 1) + FAN.thick / 2, P = G1([p.tx, p.tu, face]), slack = thumbOn(rig, s, P, norm(sub(G1([p.tx, p.tu, face + 1]), P)));
  return { fingers: fingersNow(rig, s), F, bend, slack, G };
}
export const PINCH = { i: [0.463, 1.2, 0.498], yaw: -0.007, o: 0.881, phi: 1.692, sig: 1.574 };
/**
 * The other hand (the left) with thumb and first finger closed on a card, the rest curled out of the way: { closed, open: its fingers so and let go, c, n, a: in the hand's
 * frame, where the card is held, the way from the first finger to the thumb, and the way the card goes on from there }.
 */
export function pinchShape(rig, s = 'L', p = PINCH) {
  rig.openHand(s); for (const f of [2, 3, 4]) curl(rig, s, f, [p.o * (0.75 + 0.12 * f), p.o * 1.35, p.o * 0.8]);
  const rest = fingersNow(rig, s); curl(rig, s, 1, p.i, p.yaw);
  const H = handFrame(rig, s), n = norm([-Math.sin(p.phi), Math.cos(p.phi), p.sig]), N = mix(H.ax, ...n), I = rods(rig, s, rig.fk(), [1])[2], P = add(I.b, mul(N, I.r + 0.0003)); thumbOn(rig, s, add(P, mul(N, FAN.thick)), N);
  const closed = fingersNow(rig, s), c = into(H, add(P, mul(N, FAN.thick / 2))), a = norm(sub([1, 0, 0], mul(n, n[0]))); setFingers(rig, rest); curl(rig, s, 1, [p.i[0] * 0.55, p.i[1] * 0.8, p.i[2]], p.yaw); const open = fingersNow(rig, s);
  return { closed, open, c, n, a };
}
/** Where the hand's own frame is when what it pinches is at P, the first finger to the thumb goes N's way, and the card goes on A's way (display frame). */
export function handAt(shape, P, N, A, s = 'L') {
  // (the hand's three ways are a left-handed set on the left hand: a cross product in them is the other way round)
  const hd = s === 'L' ? -1 : 1, a = norm(sub(A, mul(N, dot(A, N)))), own = [shape.a, shape.n, mul(cross(shape.a, shape.n), hd)], now = [a, N, cross(a, N)], turn = (v) => mix(now, ...own.map((o) => dot(o, v)));
  const ax = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(turn); return { ax, at: sub(P, mix(ax, ...shape.c)) };
}

/**
 * How the left hand takes a card (found by search, so that no finger is in any card, the table, the packs or the other hand, whichever card of the fan it is and wherever the pack
 * lies, and the wrist bends as little as may be): e, v: how far in from its left edge and down from its top it is held; up: how far a card is pushed up out of the fan to be taken;
 * d0 and k: which way the fingers point on it there (down from straight across, radians; less as the fan turns); pack, pile: the same for a card on the table (del), and how far it is tipped up
 * (tilt) by its corner to get a finger under it, by: which way (0 its left edge, a quarter turn its top one).
 */
export const TAKE = { e: 0.007, v: 0.006, up: 0.023, d0: -0.482, k: 0.614, pack: { del: 0.875, tilt: 0.865, by: 1.204 }, pile: { del: -0.811, tilt: 1.1, by: 1.02 }, back: 0.05 };
const ease = (u) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
/** The hand on a card: P its middle, R its right, T its top, N the way it faces (display frame); del: which way the fingers point on it; back: how far off they still are, above it and the way they came, thumb on one side of it and finger on the other. */
export function onCard(shape, card, del, back = 0) {
  const A = add(mul(card.R, Math.cos(del)), mul(card.T, -Math.sin(del))), P = add(add(card.P, mul(card.R, TAKE.e - FAN.w)), mul(card.T, (FAN.r1 - FAN.r0) / 2 - TAKE.v)); return handAt(shape, add(P, add(mul(A, -back), mul(card.T, back))), card.N, A);
}
/** This figure's two grips, worked out the first time. */
export function grips(av) {
  if (av.cardGrips?.mesh === av.mesh) return av.cardGrips; const q = av.pose.quat, was = q.slice(), hold = holdShape(av.rig, 'R'); q.set(was); const pinch = pinchShape(av.rig, 'L'); q.set(was); return (av.cardGrips = { mesh: av.mesh, hold: { fingers: hold.fingers, F: hold.F }, pinch });
}
/** From where the hand lies, back from under the table's edge, up beside the body and over it, to `to`; f: 0 to 1. round: by way of a place outside and above it (the left hand: not through the right one). */
function wayUp(H, to, y, edge, side, f, round = side > 0) {
  const way = [H, [H[0] + side * 0.06, y - 0.09, edge - 0.18], [H[0] + side * 0.07, y + 0.05, edge - 0.17], [side * Math.max(0.2, side * to[0] + 0.12), y + 0.13, Math.min(edge - 0.1, to[2])], ...(round ? [[to[0] + side * 0.1, to[1] + 0.09, to[2] - 0.04]] : []), to], n = way.length - 1, x = ease(f) * n, i = Math.min(n - 1, Math.floor(x)), v = x - i;
  return [0, 1, 2].map((k) => { const [a, b, c, d] = [way[i - 1] ?? way[i], way[i], way[i + 1], way[i + 2] ?? way[i + 1]].map((q) => q[k]); return b + 0.5 * v * (c - a + v * (2 * a - 5 * b + 4 * c - d + v * (3 * (b - c) + d - a))); });
}
const placed = (rig, s, F, f, top, edge) => (f >= 1 ? F.at : wayUp(rig.at(rig.fk(), rig.b[`${s}Hand`]), F.at, top, edge, s === 'L' ? 1 : -1, f));
/** One hand to where its frame is F, its wrist at `at`, f of the way up from the lap; its fingers A (or, w: so far, B). */
function bring(rig, s, F, at, f, A, B = null, w = 0) {
  // (the fingers up as they go past the table's edge, then as they are to be)
  const side = s === 'L' ? 1 : -1, k = Math.max(0, Math.min(1, f * 3.4 - 0.15)), n = ease((f - 0.5) / 0.45), A1 = norm(add(mul([-side * 0.2, 1, 0.1], 1 - n), mul(F.ax[0], n))), M0 = add(mul([-side * 0.5, 0, -1], 1 - n), mul(F.ax[1], n)), M1 = norm(sub(M0, mul(A1, dot(M0, A1)))), g = rig.armFor(s, at, A1, M1), hang = [side * 0.45, -1, -0.25];
  rig.handsAt({ [s]: at }, 1, { [s]: norm(add(mul(norm(hang), 1 - n), mul(g.pole, n))) }); rig.orientHand(s, A1, M1, k); rig.turnForearm(s, g.roll * 0.5 * n); setFingers(rig, A, B, w, k);
}
/**
 * Someone at cards, each frame: the fan held in the right hand (av.fan: Q, the point its cards turn about, and top, the table's height, in the world) and the left at a card (av.pick; js/avatar.js pickCard).
 * local: a point of the world into the display frame.
 */
export function cardArms(av, seated, dt, local) {
  const r = av.rig, f = av.fan, p = av.pick, now = performance.now(), G = p || (f && (f.u || seated)) ? grips(av) : null; if (!G) return; let right = null, left = null;
  if (f) {
    f.u = Math.max(0, Math.min(1, f.u + (seated && now - f.on < 300 && !av.action?.seated ? 1 : -1) * dt / 1.3));
    if (f.u) { const Q = local(f.P), l = FAN.lean, w = (v) => [-v[0], v[1] * Math.sin(l) + v[2] * Math.cos(l), v[1] * Math.cos(l) - v[2] * Math.sin(l)], h = G.hold.F, F = { at: add(Q, w(h.at)), ax: h.ax.map(w) }; right = [F, placed(r, 'R', F, f.u, f.top - av.pos[1], Q[2] - 0.05), f.u, G.hold.fingers]; }
  }
  if (p) {
    p.t = now / 1000 - p.t0;
    if (p.t >= p.total || !seated || av.action?.seated) { p.over = true; av.pick = null; } else {
      const c = p.at(p.t), O = local([0, 0, 0]), way = (v) => sub(local(v), O), F = onCard(G.pinch, { P: local(c.P), R: way(c.R), T: way(c.T), N: way(c.N) }, c.del, c.back), u = Math.min(1, p.t / p.up, (p.total - p.t) / p.down);
      left = [F, placed(r, 'L', F, u, p.top - av.pos[1], local(p.edge)[2]), u, G.pinch.closed, G.pinch.open, c.open];
    }
  }
  if (left) r.bendToHand('L', left[1], 0, 0.6);                          // (leaning on toward the pack as far as the arm is short of it, the held cards staying where they are)
  if (right) bring(r, 'R', ...right); if (left) bring(r, 'L', ...left);
}
