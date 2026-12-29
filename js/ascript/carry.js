// Things carried in the hand by whoever holds them, on every visitor's screen (Dave, 26 Dec: serving ale: "I agree with the 3 things to fix": what others carry is
// seen, pouring, drinking). A thing with "held": { "at": [x, y, z] } is held by that point of it, a handle, and kept upright before the one who has it. That someone
// has it is one shared entry, "<thing>.taken", so each page draws the same from it by the server's clock: { v: true } carried, { v: { use, at, secs } } poured from or
// filled. Whoever carries a thing with "sips" drinks from it now and then, at times made from the thing and the entry, so alike in every page.
//
// Someone who carries a thing that "stands" may set it down on a table by them: { v: { use: 'down', at (its foot), yaw, secs } }. It is in nobody's hand then: whoever takes it
// up next has it: { v: { use: 'up', at, yaw, secs } }, then carried.
//
//   doing(entry, now, held, id, left)  → { mode: 'carry' | 'pour' | 'fill' | 'sip', t (s into it), secs, at, n (which sip) }
//   held.set(av, doing, held)            has the avatar hold it so (js/avatar.js #hold);  thingAt(av, doing, held, floor) → its matrix
//   flowing(doing) → is ale running now

export const POUR = { secs: 3.8, from: 1.2, to: 2.8, tip: 50 }, DOWN = 2.1, UP = 2.05, FILL = { secs: 6.7, from: 1.9, to: 4.8 }, SIP = 3.4;
const ease = (u) => { const t = Math.max(0, Math.min(1, u)); return t * t * (3 - 2 * t); }, RAD = Math.PI / 180;
/** A number from 0 to 1 made from words, the same in every page. */
export function chance(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13; return (h >>> 0) / 4294967296; }

/** Turned on the table with both hands till its handle is where the right hand takes it easily (Dave, 29 Dec: "When the handle is not in a position for me to pick it up easily, I should
 *  use two hands to rotate the jug on the table until the handle is in a convenient position", "almost flat hands pressed against its middle on opposite sides as a series of quarter turns"): the hands go
 *  out to its sides, turn it by a quarter at most, come off and go back for the next, always across from each other, and the right hand goes on to the handle. */
/*  And as their own clip has it ("Sitting: moving jug", 29 Dec: "a clip showing how the woman rotates the jug and lifts it"): taken by whichever hand its handle is nearer, turned no more than brings it out at
 *  that side (her handle 110 degrees round from pointing at her left shoulder), not all the way to her; the other hand comes off its side then to lie on the table by it till it is lifted. */
export const TURN = { out: 1.1, stroke: 0.9, again: 0.5, over: 0.85, most: 92 * RAD, easy: 50 * RAD, side: 112 * RAD, to: 106 * RAD, right: 22 * RAD, left: 10 * RAD };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
/** Which hand takes a jug standing at `at`, turned by yaw, for whoever is at pos facing `face`, and how it is turned first, if at all (as turnFor): { hand, turn }. */
export function takeBy(at, yaw, pos, face) {
  const of = (hand, m) => {                                // (m: which way is out for that hand; o: how far its handle is out to that side from pointing at the shoulder)
    const sh = [pos[0] + 0.18 * m * Math.cos(face), pos[2] - 0.18 * m * Math.sin(face)], line = Math.atan2(at[0] - sh[0], at[2] - sh[1]), o = -m * wrap(yaw - line);
    return { hand, m, line, o, need: o > TURN.side ? o - TURN.to : o < -TURN.easy ? Infinity : 0 };
  };
  const R = of('R', -1), L = of('L', 1), H = L.need < R.need - 1e-6 ? L : R; if (!H.need || H.need === Infinity) return { hand: H.hand, turn: null };
  const r = (v) => +v.toFixed(3), from = H.line - H.m * H.o, to = H.line - H.m * TURN.to, n = strokes(to - from);
  return { hand: H.hand, turn: { from: r(from), to: r(to), line: r(H.line), secs: r(TURN.out + n * TURN.stroke + (n - 1) * TURN.again + TURN.over) } };
}
/** What turning a thing standing at `at`, turned by yaw, needs from whoever is at pos facing `face`: { from, to, line (the way from the right shoulder to it), secs }, or null: its handle is easily taken as it is. */
export function turnFor(at, yaw, pos, face) {
  const sh = [pos[0] - 0.18 * Math.cos(face), pos[2] + 0.18 * Math.sin(face)], line = Math.atan2(at[0] - sh[0], at[2] - sh[1]);
  let d = wrap(yaw - line); if (Math.abs(d) <= TURN.easy) return null; if (d < -165 * RAD) d += 2 * Math.PI;   // (d: how far its handle is from pointing at the shoulder, + to the right. Straight away: round by the right)
  const to = line + (d > 0 ? TURN.right : -TURN.left), n = strokes(line + d - to), r = (v) => +v.toFixed(3);
  return { from: r(line + d), to: r(to), line: r(line), secs: r(TURN.out + n * TURN.stroke + (n - 1) * TURN.again + TURN.over) };
}
const strokes = (a) => Math.max(1, Math.ceil(Math.abs(a) / TURN.most - 1e-3));
/** t s into turning it: { yaw (its turn), hands: { R, L } (each { a: the way from its middle to the hand, off: from straight out to that side, clear: how far off it, 0 to 1 }), on (0 to 1: the other hand at
 *  it), away (0 to 1: and come off it, to lie on the table beside it), over (0 to 1: the hand that takes it gone on to the handle) }. */
export function turning(T, t) {
  const D = T.to - T.from, n = strokes(D), each = D / n, step = TURN.stroke + TURN.again, s = t - TURN.out, k = Math.max(0, Math.min(n - 1, Math.floor(s / step))), q = s - k * step, u = ease(q / TURN.stroke), again = k < n - 1 ? ease((q - TURN.stroke) / TURN.again) : 0;
  // (where a hand is at the start of a stroke: half a stroke back from its side, but both clear of the handle)
  const start = (side, i) => { const at = side - each / 2, g = Math.atan(Math.tan(at - T.from - each * i)), room = 48 * RAD; return Math.abs(g) < room ? at - g + (g < 0 ? -1 : 1) * room : at; };   // (g: from the line of the handle, whichever hand is by it: both move round alike, so that they stay across from each other)
  const hand = (sign) => { const side = T.line + (sign * Math.PI) / 2, a0 = start(side, k) + each * u, a = again > 0 ? a0 + (start(side, k + 1) - a0) * again : a0; return { a, off: a - side, clear: Math.max(1 - ease(t / TURN.out), Math.sin(Math.PI * again)) }; };
  const left = T.secs - t;
  return { yaw: T.from + each * (k + u), hands: { R: hand(-1), L: hand(1) }, away: ease((TURN.over - left) / 0.6), on: ease(t / 0.8), over: ease((TURN.over - left) / TURN.over) };
}
/** How long taking it up is put off by, turned first (the open hand is before the handle already as it ends). */
export const putOff = (turn) => (turn ? turn.secs - 0.22 : 0);

/** The hand at the handle, taking hold and letting go (Dave, 29 Dec: "the fingers should be uncurled. the fingers are passed into the loop of the handle with the thumb on the outside of it, the
 *  fingers and thumb then close to grasp the handle. Letting go is that in reverse"): { e (0: open, a hand's length short of it; 1: its fingers through), g (0: open; 1: closed round it) }. */
export function grasp(d) {
  const take = (t) => ({ e: ease((t - 0.22) / 0.42), g: ease((t - 0.62) / 0.3) }), leave = (t) => ({ e: 1 - ease((t - 0.3) / 0.42), g: 1 - ease(t / 0.32) });
  if (d.mode === 'up') return take(d.t); if (d.mode === 'down') return leave(d.t - 1.1); if (d.mode === 'turn') return { e: 0, g: 0 };
  return d.mode === 'carry' && d.past >= 0 ? (d.next < 2.05 ? take(2.05 - d.next) : leave(d.past - 1)) : { e: 1, g: 1 };   // (a cup between sips: putDown)
}
/** When, taking it up, it leaves the table. */
export const LIFT = 0.94;

/** Which hand it is in, as its entry has it. */
export const handOf = (v) => (v?.hand === 'L' ? 'L' : 'R');
export function doing(v, since, now, held, id, left) { const d = doingSo(v, since, now, held, id, left); d.hand = handOf(v); if (v?.turn) d.turned = true; return d; }
/** What its holder is doing with it at `now` (ms). since: when they took it, or 0 for a figure who has always had it; left: is there anything in it to drink. */
function doingSo(v, since, now, held, id, left) {
  let t = (now - since) / 1000;
  if (v?.rise) { if (t < v.rise) return { mode: 'still', at: v.from?.at ?? v.at, yaw: v.turn?.from ?? v.from?.yaw ?? v.yaw }; t -= v.rise; }   // (getting up first, to reach it)
  if (v?.turn && t < v.turn.secs) return { mode: 'turn', t, at: v.from?.at ?? v.at, turn: v.turn, ...turning(v.turn, t), held: true };
  if (v?.turn) t -= putOff(v.turn);
  if (v?.use === 'down') return { mode: 'down', t, at: v.at, yaw: v.yaw, done: t >= v.secs, u: ease(t / 1.1), held: t < 1.8 };
  if (v?.use === 'pass') {   // (from one place on a table to another: js/ascript/passing.js)
    const air = v.from.yaw + wrap(v.yaw - v.from.yaw) / 2;   // (in the air it turns straight from the one to the other, the least it can in the hand)
    if (t < UP) return { mode: 'up', t, at: v.from.at, yaw: v.from.yaw, air, u: 1 - ease((t - LIFT) / 1.05), held: true };
    const s = t - UP; return { mode: 'down', t: s, at: v.at, yaw: v.yaw, air, done: t >= v.secs - (v.rise ?? 0) - putOff(v.turn), u: ease(s / 1.1), held: s < 1.8 };
  }
  if (v?.use === 'up' && t < v.secs - (v.rise ?? 0) - putOff(v.turn)) return { mode: 'up', t, at: v.at, yaw: v.yaw, u: 1 - ease((t - LIFT) / 1.05), held: true };   // (the hand to its handle, and up with it)
  if (v && typeof v === 'object' && v.use !== 'up' && t < v.secs) return { mode: v.use, t, secs: v.secs, at: v.at, floor: v.floor };
  if (held.sips) {
    // one sip in each stretch of time, somewhere in it; the first soon after taking it
    const P = Math.max(8, held.sips.every), n = Math.floor(t / P), at = (k) => k * P + (k === 0 && since ? 2.5 : chance(`${id}|${since}|${k}`) * (P - SIP - 1)), T = at(n);
    if (left && t >= T && t < T + SIP) return { mode: 'sip', t: t - T, secs: SIP, n };
    // (n: the last sip finished; past, next: s since it, and until the one after. Someone just come upon has had one long ago)
    const m = t >= T + SIP ? n : n - 1, past = m >= 0 ? t - at(m) - SIP : since ? -1 : 99;
    return { mode: 'carry', t, n: left ? m : -1, past, next: left ? at(m + 1) - t : 99 };
  }
  return { mode: 'carry', t };
}
export const flowing = (d) => (d.mode === 'pour' ? d.t > POUR.from && d.t < d.secs - 1 : d.mode === 'fill' ? d.t > FILL.from && d.t < FILL.to : false);
/** How far it is tipped (radians): its front (+z) down to pour, its near edge to the lips to drink. */
export const tipOf = (d) => (d.mode === 'pour' ? POUR.tip * RAD * ease((d.t - 0.5) / 0.75) * ease((d.secs - 0.25 - d.t) / 0.7) : d.mode === 'sip' ? -(38 * RAD) * ease((d.t - 0.75) / 0.8) * ease((2.75 - d.t) / 0.6) : 0);
/** A mug is held as a jug is, its handle toward the hand and the mug before it, and the hand swings across as it comes to the mouth, the elbow out to the side (Dave, 29 Dec: "Fix the wrist when lifting
 *  a mug to drink. The hand should grasp the handle on the mug in the same way as for the jug"): pointing straight ahead there, the wrist and the forearm had to turn further than one's can. */
const SWING = { low: 15 * RAD, mouth: 80 * RAD };
/** The way from its handle to its middle, in its own frame, for a mug (a cup with a handle of its own, "bar"); 0: held as it stands. */
export const handleWay = (held) => (held.sips && held.bar ? Math.atan2(-held.at[0], -held.at[2]) : 0);
/** How far the hand points across to the left. */
export const swingOf = (d, held) => (held.sips && held.bar ? SWING.low + (d.mode === 'sip' ? (SWING.mouth - SWING.low) * atMouth(d) : 0) : 0);
/** How far it is turned from its holder. */
export const heldTurn = (d, held) => swingOf(d, held) - handleWay(held);
const atMouth = (d) => ease(d.t / 0.85) * ease((d.secs - d.t) / 0.85), about = ([x, y, z], a) => { const c = Math.cos(a), s = Math.sin(a); return [c * x + s * z, y, -s * x + c * z]; };
/** Held under a tap: how high its foot is above the floor there, its lip just clear of the tap. */
export const underTap = (d, held, floor) => Math.max(floor + 0.005, d.at[1] - (held.pours?.from[1] ?? 0.2) - 0.035);

/** A cup between sips stands where it was taken from (Dave, 26 Dec: "People only hold the mug when they are about to drink and release it when they have sipped"): how far down
 *  it is put (0: in the hand, 1: standing), and whether the hand has hold of it. */
export const putDown = (d) => (d.mode === 'carry' && d.past >= 0 ? { u: ease(d.past / 1) * ease((d.next - 0.1) / 1), held: d.past < 1.72 || d.next < 2.05 } : { u: 0, held: true });

/** A jug carried by someone standing: the elbow by the side, drawn back a little, the forearm sloping down no more than the wrist can make up (28 Dec). */
const byTheSide = (rig, W, s = 'R') => { const [S, E, H] = [`${s}UpperArm`, `${s}Forearm`, `${s}Hand`].map((n) => rig.at(W, rig.b[n])), far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), u = far(S, E), f = far(E, H); return [s === 'L' ? Math.max(0.23, S[0] + 0.03) : Math.min(-0.23, S[0] - 0.03), S[1] - 0.95 * u - 0.5 * f - 0.02, S[2] - 0.3 * u + 0.86 * f + 0.075]; };
const tipped = ([x, y, z], a) => { const c = Math.cos(a), s = Math.sin(a); return [x, c * y - s * z, s * y + c * z]; };
const sub = (a, b) => a.map((v, i) => v - b[i]), add = (a, b) => a.map((v, i) => v + b[i]), mix = (a, b, u) => a.map((v, i) => v + (b[i] - v) * u);
/** A carried jug held clear of whoever and whatever is by (Dave, 29 Dec: "when moving people's bodies must not brush through solid objects"): drawn in before its holder, and lifted, no more than
 *  that takes, eased; back as it was once there is room. p: its handle, r round and h tall. */
function clearOf(av, p, g, r, h, X = 1) {
  const was = av.drawn && performance.now() - av.drawn.seen < 300 ? av.drawn : { u: 0, v: 0, seen: performance.now() }, dt = Math.min(0.1, (performance.now() - was.seen) / 1000), at = (u, v) => [p[0] + (-0.03 * X - p[0]) * u, p[1] + v, p[2] + Math.max(0, 0.24 - p[2]) * u];
  const deep = (q) => { const pts = []; for (let k = 0; k < 8; k++) for (const y of [0, h * 0.5, h]) pts.push([q[0] - g[0] + r * Math.cos(k * 0.785), q[1] - g[1] + y, q[2] - g[2] + r * Math.sin(k * 0.785)]); return av.into(pts) + 0.02; };
  let best = null, least = Infinity; for (let v = 0; v <= 0.3; v += 0.05) for (let u = 0; u <= 1; u += 0.125) { const c = u + 3 * v; if (c >= least) continue; const k = c + 40 * Math.max(0, deep(at(u, v))); if (k < least) { best = { u, v }; least = k; } }
  const go = (a, b) => a + Math.max(-dt * 2.5, Math.min(dt * 2.5, b - a)); av.drawn = { u: go(was.u, best.u), v: go(was.v, best.v), seen: performance.now() }; return at(av.drawn.u, av.drawn.v);
}
/** (rest: { at, u }: where its handle is as it stands on the table, in the world, and how far it is put down there.) Where the handle is to be, in the figure's own frame (x to its left, y up, z ahead), and its tip. */
export function handleAt(rig, av, d, held, rest = null) {
  const W = rig.fk(), head = rig.at(W, rig.b.head), tip = tipOf(d), g = held.at, swing = swingOf(d, held), K = d.hand === 'L' ? 'L' : 'R', X = K === 'L' ? -1 : 1; let watch = null;   // (X: -1 in the left hand, all of it the other way about)
  let p = av.seat && held.pours ? [-0.25, Math.max(1.02, head[1] - 0.42), 0.34] : av.seat ? [-0.2, Math.max(0.84, head[1] - 0.42), 0.4] : held.pours ? byTheSide(rig, W, K) : [-0.22, head[1] - 0.52, 0.34];   // (a jug at a table held clear over the mugs on it: Dave, 27 Dec: "the jug should not brush through any mugs"; standing, close by the side, the elbow bent: held out in front it looked pushed away; Dave, 26 Dec)
  if (X < 0 && (av.seat || !held.pours)) p[0] = -p[0];
  if (av.riseU > 0) p[2] += 0.2 * av.riseU;                 // (stepped forward off the bench: js/avatar.js STEP)
  if (held.pours && av.into) p = clearOf(av, p, g, held.round ?? 0.084, held.pours.from[1], X);
  if (d.mode === 'pour') {
    const dx = d.at[0] - av.pos[0], dz = d.at[2] - av.pos[2], c = Math.cos(av.yaw), s = Math.sin(av.yaw), P = [c * dx - s * dz, d.at[1] - av.pos[1] + 0.07, s * dx + c * dz], v = sub(held.pours.from, g);
    // (the handle at one height all through: brought over the cup upright, and its lip let down to it as it tips; with the lip there from the start its holder bowed low first, and came up again)
    P[1] += tipped(v, 0)[1] - tipped(v, POUR.tip * RAD)[1] - (tipped(v, 0)[1] - tipped(v, tip)[1]);
    const k = ease(d.t / 0.9) * ease((d.secs - d.t) / 0.8); p = mix(p, sub(P, tipped(v, tip)), k);
    watch = { at: P, w: k, more: 0 };                       // (leaning as far as the arm needs, so that the lip is over the cup; Dave, 26 Dec: "the jug must be above the mug")
  } else if (d.mode === 'fill') {
    // (in the hand all the while: Dave, 26 Dec: "it didn't show a hand holding the jug as it was brought to the tap and filled")
    const dx = d.at[0] - av.pos[0], dz = d.at[2] - av.pos[2], c = Math.cos(av.yaw), s = Math.sin(av.yaw);
    // (down first and then in under the tap; out from under it before up: its lip clear of the tap)
    const to = [c * dx - s * dz + g[0], underTap(d, held, d.floor ?? av.pos[1]) - av.pos[1] + g[1], s * dx + c * dz + g[2]], left = d.secs - d.t, over = ease((d.t - 0.75) / 0.9) * ease((left - 0.75) / 0.9), down = ease((d.t - 0.2) / 0.9) * ease((left - 0.2) / 0.9);
    p = [p[0] + (to[0] - p[0]) * over, p[1] + (to[1] - p[1]) * down, p[2] + (to[2] - 0.14 - p[2]) * down + 0.14 * over];
    watch = { at: add(p, sub(held.pours.from, g)), w: down, more: 0.08, end: to };   // (bent over it, with an eye on how full it is: Dave, 26 Dec: "the avatar should lean more and look at the jug as it fills")
  } else if (d.mode === 'sip') {
    const f = rig.faceDir(W), lips = add(rig.facePoint(W), [f[0] * 0.022, -0.07 + f[1] * 0.02, f[2] * 0.022]);
    p = mix(p, sub(lips, tipped(sub(held.sips.from, about(g, heldTurn(d, held))), tip)), atMouth(d));
  }
  if (d.mode === 'turn') {
    const c = Math.cos(av.yaw), s = Math.sin(av.yaw), way = (x, z) => [c * x - s * z, s * x + c * z], [jx, jz] = way(d.at[0] - av.pos[0], d.at[2] - av.pos[2]), y = d.at[1] - av.pos[1], r = held.round ?? 0.084, T = d.turn;
    const side = (h, sign) => {
      const out = r + 0.004 + (d.t < TURN.out ? 0.11 : 0.075) * h.clear, [x, z] = way(Math.sin(h.a), Math.cos(h.a)), f = T.line + h.off * 0.7, [ax, az] = way(Math.sin(f), Math.cos(f)), dip = 0.25, k = Math.cos(dip);
      return { p: [jx + x * out, y + (held.pours ? held.pours.from[1] / 2 : held.sips ? 0.055 : 0.1) + 0.05 * h.clear, jz + z * out], A: [ax * k, -Math.sin(dip), az * k], M: [sign * az, 0, -sign * ax] };   // (the hand along the arm, a little down, its palm to the jug)
    };
    const R = X > 0 ? side(d.hands.R, 1) : side(d.hands.L, -1), L = X > 0 ? side(d.hands.L, -1) : side(d.hands.R, 1), [gx, gz] = way(Math.sin(d.yaw), Math.cos(d.yaw)), G = [jx - gx * Math.hypot(g[0], g[2]), y + g[1], jz - gz * Math.hypot(g[0], g[2])], o = d.over, arc = Math.sin(Math.PI * o);
    const by = lies([jx, y, jz], X), u = d.away, turned = (a, b) => { const q = mix(a, b, u), l = Math.hypot(...q) || 1; return q.map((v) => v / l); };
    p = mix(R.p, G, o); p[2] -= 0.05 * arc; p[0] -= 0.05 * X * arc; p[1] += 0.03 * arc;
    return { p, tip: 0, bar: held.bar, reach: { t: through(g, d.yaw - handleWay(held) - av.yaw, X), e: 0, g: 0, k: o }, over: !!av.seat, lean: 0, watch: { at: [jx, y + 0.12, jz], w: ease(d.t / 0.8), more: 0, aside: true, end: G }, open: { A: R.A, M: R.M, k: 1 - o, both: 1 }, left: { A: turned(L.A, by.A), M: turned(L.M, by.M), p: mix(L.p, by.p, u), w: d.on } };
  }
  if (rest?.u > 0) {
    const dx = rest.at[0] - av.pos[0], dz = rest.at[2] - av.pos[2], c = Math.cos(av.yaw), s = Math.sin(av.yaw);
    const to = [c * dx - s * dz, rest.at[1] - av.pos[1], s * dx + c * dz];
    if (rest.bend && av.seat) { const over = ease(rest.u / 0.74), down = ease((rest.u - 0.7) / 0.3); p = [p[0] + (to[0] - p[0]) * over, p[1] + (to[1] - p[1]) * down, p[2] + (to[2] - p[2]) * over]; }   // (over the cups on the table, and then down: 29 Dec, set half way across)
    else p = mix(p, to, rest.u);
    if (rest.bend || rest.lean) watch = { at: [c * dx - s * dz, rest.at[1] - av.pos[1], s * dx + c * dz], w: rest.u, more: 0, aside: true, end: [c * dx - s * dz, rest.at[1] - av.pos[1], s * dx + c * dz] };   // (set down or taken up: leaning as far as the arm needs, eyes on it; a drinker at a table too: Dave, 29 Dec: "she needs to lean forward to grasp the mug and to set it down")
  }
  // (reach: the way through the loop of its handle, from the right or from this side of it, and how far the hand has gone in and closed)
  const ry = rest?.yaw ?? d.yaw, reach = (rest?.u > 0 || d.mode === 'turn') && ry !== undefined ? { t: through(g, ry - av.yaw, X), ...grasp(d) } : null;
  // (turned with both hands first: the other one lies on the table by it till it is up)
  let left = null; if (d.mode === 'up' && d.turned && d.at && watch && d.t < LIFT + 0.9) { const c = Math.cos(av.yaw), s = Math.sin(av.yaw), dx = d.at[0] - av.pos[0], dz = d.at[2] - av.pos[2]; left = { ...lies([c * dx - s * dz, d.at[1] - av.pos[1], s * dx + c * dz], X), w: 1 - ease((d.t - LIFT - 0.2) / 0.7) }; }
  // (over: on the way between the lap and a cup on the table, the hand goes over the table's edge, not up through it)
  return { p, tip, swing, bar: held.bar, reach, over: rest?.u >= 1 && !rest.bend && !!av.seat, watch, left, lean: rest?.u > 0 && !rest.bend && !av.seat ? Math.max(0, Math.min(0.45, (1.05 - p[1]) * 0.9)) : 0 };
}
/** The other hand on the table beside a thing standing at J (its foot, the figure's own frame), on its edge, its palm to it: where Dave's clip leaves it while she lifts the jug. */
const lies = (J, X) => ({ p: [J[0] + 0.15 * X, J[1] + 0.05, J[2] + 0.02], A: [-0.17 * X, -0.17, 0.97], M: [-0.985 * X, 0, -0.17] });
/** The way the fingers go through a handle, level, in the holder's own frame: square to the line from the thing's middle to it, leftward or ahead. a: how far the thing is turned from its holder. */
const through = (g, a, X = 1) => { const l = Math.hypot(g[0], g[2]) || 1, x = g[0] / l, z = g[2] / l, c = Math.cos(a), s = Math.sin(a), n = [c * x + s * z, -s * x + c * z], k = n[1] * X - n[0] >= 0 ? 1 : -1; return [n[1] * k, 0, -n[0] * k]; };
/** Where the handle is on its way between the hand (H) and where the thing stands (at), u of the way down: in the hand, but for the last of it, which makes up what the hand is
 *  short by (28 Dec: it went ahead of the hand by up to 8 cm, off its handle). */
export const onWay = (H, at, u) => mix(H, at, ease((u - 0.8) / 0.2));
/** Its matrix, its handle at `grip` (world), upright but for its tip, turned as its holder is. */
export function heldMatrix(grip, yaw, tip, g, own = 0) {   // (own: and how far it is turned from them)
  const c = Math.cos(yaw), s = Math.sin(yaw), turn = ([x, y, z]) => [c * x + s * z, y, -s * x + c * z], X = turn(tipped(about([1, 0, 0], own), tip)), Y = turn(tipped([0, 1, 0], tip)), Z = turn(tipped(about([0, 0, 1], own), tip)), o = grip.map((v, i) => v - X[i] * g[0] - Y[i] * g[1] - Z[i] * g[2]);
  return new Float32Array([...X, 0, ...Y, 0, ...Z, 0, ...o, 1]);
}
