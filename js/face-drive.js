// Live face for the avatars (PLAN.md stage F; Dave, 2 Dec: real-time head movements and facial
// expressions, the Rocketbox face rig first). From each camera frame's tracker result (js/face-tracker.js):
// the head's rotation relative to the user's resting pose, and the expression values that the rig
// uses (pose-tools.js Rig.expression), each relative to the resting face and smoothed. The same state
// goes over the network in a compact form (pack / unpack).
//
// Head rotation from landmarks, not MediaPipe's pose matrix, so the axes are known: in the camera
// image (not mirrored), the line from the right eye's outer corner (33) to the left's (263) points to
// the user's left, chin (152) to forehead (10) points up, and their cross product toward the camera.
// The avatar's own frame is the same (+x its left, +y up, +z forward), so a turn of the head to the
// user's left turns the avatar's head to its left.

import { SAID } from './face-shapes.js';

/** The blendshapes used, in the order sent. */
export const BS = [
  'eyeBlinkLeft', 'eyeBlinkRight', 'eyeWideLeft', 'eyeWideRight', 'eyeSquintLeft', 'eyeSquintRight',
  'eyeLookUpLeft', 'eyeLookUpRight', 'eyeLookDownLeft', 'eyeLookDownRight', 'eyeLookInLeft', 'eyeLookInRight',
  'eyeLookOutLeft', 'eyeLookOutRight', 'browInnerUp', 'browOuterUpLeft', 'browOuterUpRight', 'browDownLeft',
  'browDownRight', 'jawOpen', 'jawLeft', 'jawRight', 'mouthSmileLeft', 'mouthSmileRight', 'mouthFrownLeft',
  'mouthFrownRight', 'mouthStretchLeft', 'mouthStretchRight', 'mouthPucker', 'mouthFunnel', 'mouthUpperUpLeft',
  'mouthUpperUpRight', 'mouthLowerDownLeft', 'mouthLowerDownRight', 'mouthRollUpper', 'mouthRollLower',
  'mouthClose', 'cheekSquintLeft', 'cheekSquintRight', 'cheekPuff',
  // the tongue: not from the camera, from the voice (js/speech-mouth.js)
  'tongueUp', 'tongueOut', 'tongueBack',
  // for Rocketbox's face shapes (js/face-shapes.js; the bones make nothing of them). Added last (31 Dec), and sent and kept in a field of their own, so older pages, servers and kept faces still read the first 43
  'noseSneerLeft', 'noseSneerRight', 'mouthPressLeft', 'mouthPressRight', 'mouthDimpleLeft', 'mouthDimpleRight', 'mouthShrugLower', 'mouthShrugUpper', 'mouthLeft', 'mouthRight'
];
/**
 * How far the nose is wrinkled and the upper lip raised, as in disgust, 0-1, from the values by name (v). The camera's finder never tells: its noseSneer and
 * mouthUpperUp stay 0 (seen on figures making the face, 31 Dec). What it does say then is that the upper lip is pushed up (0.17 to 0.48, at most 0.1 in other
 * faces, 0.001 in Dave's eight photos) with the chin at rest; when the chin pushes it, the chin's own value is as high.
 */
export const disgust = (v) => Math.max(0, Math.min(1, 3.5 * (v('mouthShrugUpper') - 0.6 * v('mouthShrugLower') - 0.015)));
/** The values with that in its place: bs in BS order, changed. */
export function withDisgust(bs) {
  const x = disgust((n) => bs[IDX[n]] || 0); if (!x) return bs;
  for (const S of ['Left', 'Right']) { bs[IDX['noseSneer' + S]] = Math.max(bs[IDX['noseSneer' + S]], x); bs[IDX['mouthUpperUp' + S]] = Math.max(bs[IDX['mouthUpperUp' + S]], 0.7 * x); }
  bs[IDX.mouthShrugUpper] *= 1 - x; return bs;
}
/** How many values there were before those. */
export const BS_FIRST = 43, BS_MORE = BS.length - BS_FIRST;
const IDX = Object.fromEntries(BS.map((n, i) => [n, i]));
// not taken relative to the resting face (they are about where the eyes look, or are rare at rest)
const ABSOLUTE = new Set(['eyeLookUpLeft', 'eyeLookUpRight', 'eyeLookDownLeft', 'eyeLookDownRight', 'eyeLookInLeft', 'eyeLookInRight', 'eyeLookOutLeft', 'eyeLookOutRight']);

const v3 = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const nrm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** The head's frame from landmarks: columns left, up, forward (toward the camera). */
function headBasis(L, aspect) {
  const P = (i) => [L[i].x * aspect, -L[i].y, -L[i].z * aspect];
  const a = P(33), b = P(263), chin = P(152), top = P(10);
  const X = nrm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
  const F = nrm(v3(X, [top[0] - chin[0], top[1] - chin[1], top[2] - chin[2]]));
  const Y = v3(F, X);
  return [X, Y, F];
}
/** Rotation from basis N to basis C, expressed in N's own frame, as a quaternion [x, y, z, w]. */
function relQuat(N, C) {
  // R = N^T C (3×3, row r column c = N[r] · C[c])
  const R = [0, 1, 2].map((r) => [0, 1, 2].map((c) => N[r][0] * C[c][0] + N[r][1] * C[c][1] + N[r][2] * C[c][2]));
  const t = R[0][0] + R[1][1] + R[2][2];
  let q;
  if (t > 0) { const s = Math.sqrt(t + 1) * 2; q = [(R[2][1] - R[1][2]) / s, (R[0][2] - R[2][0]) / s, (R[1][0] - R[0][1]) / s, 0.25 * s]; }
  else if (R[0][0] > R[1][1] && R[0][0] > R[2][2]) { const s = Math.sqrt(1 + R[0][0] - R[1][1] - R[2][2]) * 2; q = [0.25 * s, (R[0][1] + R[1][0]) / s, (R[0][2] + R[2][0]) / s, (R[2][1] - R[1][2]) / s]; }
  else if (R[1][1] > R[2][2]) { const s = Math.sqrt(1 + R[1][1] - R[0][0] - R[2][2]) * 2; q = [(R[0][1] + R[1][0]) / s, 0.25 * s, (R[1][2] + R[2][1]) / s, (R[0][2] - R[2][0]) / s]; }
  else { const s = Math.sqrt(1 + R[2][2] - R[0][0] - R[1][1]) * 2; q = [(R[0][2] + R[2][0]) / s, (R[1][2] + R[2][1]) / s, 0.25 * s, (R[1][0] - R[0][1]) / s]; }
  const l = Math.hypot(...q) || 1; return q.map((x) => x / l);
}

/** One-euro filter over n channels (Casiez et al. 2012): smooth when still, quick when moving. */
class OneEuro {
  constructor(n, minCutoff = 1.2, beta = 0.6, dCutoff = 1) { Object.assign(this, { n, minCutoff, beta, dCutoff }); this.x = null; this.dx = new Float32Array(n); }
  filter(v, dt) {
    if (!this.x) { this.x = Float32Array.from(v); return this.x; }
    const a = (c) => 1 / (1 + 1 / (2 * Math.PI * c * dt));
    const ad = a(this.dCutoff);
    for (let i = 0; i < this.n; i++) {
      const d = (v[i] - this.x[i]) / dt;
      this.dx[i] += ad * (d - this.dx[i]);
      const ai = a(this.minCutoff + this.beta * Math.abs(this.dx[i]));
      this.x[i] += ai * (v[i] - this.x[i]);
    }
    return this.x;
  }
}

/**
 * Blinks of their own (as ../head's player): every 2-6 s, 70 ms down and 140 ms up. value(t), t in
 * seconds: 0 (open) to 1 (shut).
 */
export class Blinker {
  constructor() { this.at = -1; }
  value(t) {
    const ms = t * 1000;
    if (this.at < 0) this.at = ms + 500 + 5000 * Math.random();          // a random phase: not all in step
    if (ms > this.at + 400) this.at = ms + 2000 + 4000 * Math.random();
    const u = ms - this.at;
    return u < 0 ? 0 : u < 70 ? Math.sin((u / 70) * Math.PI / 2) : u < 210 ? 0.5 + 0.5 * Math.cos(((u - 70) / 140) * Math.PI) : 0;
  }
}

/**
 * How far to trust the eyes (from ../head/js/face-fit.js EyeQuality, 4 Dec). MediaPipe gives no
 * per-landmark confidence, and with glasses the screen's reflection throws the irises and lids about.
 * These disagree when that happens and agree on a clear view (each scaled so 1 is its limit): the two
 * eyes' gaze offsets differ; that difference jumps from frame to frame; an iris ring is not round; the
 * two irises differ in size; the two eyes report different blinks. The worst, smoothed over ~0.4 s,
 * with hysteresis, switches a weight that fades the camera's blinks and gaze out (the avatar then
 * blinks on its own) and back in more slowly.
 */
const EYES = [{ iris: 468, a: 33, b: 133, ring: [469, 470, 471, 472] }, { iris: 473, a: 362, b: 263, ring: [474, 475, 476, 477] }];
const EYE_LIMITS = { dlr: 0.08, jit: 0.02, ring: 0.15, rr: 0.3, blink: 0.4 };
function eyeFeatures(lm, aspect) {
  if (!lm || lm.length < 478) return null;
  const P = (i) => [lm[i].x * aspect, lm[i].y];
  return EYES.map((e) => {
    const [px, py] = P(e.iris), [ax, ay] = P(e.a), [bx, by] = P(e.b);
    const ux = bx - ax, uy = by - ay, L2 = ux * ux + uy * uy, mx = (ax + bx) / 2, my = (ay + by) / 2;
    const rs = e.ring.map((i) => { const [x, y] = P(i); return Math.hypot(x - px, y - py); });
    const r = rs.reduce((s, v) => s + v, 0) / 4, sd = Math.sqrt(rs.reduce((s, v) => s + (v - r) ** 2, 0) / 4);
    return { dx: ((px - mx) * ux + (py - my) * uy) / L2, dy: ((py - my) * ux - (px - mx) * uy) / L2, r, ring: sd / Math.max(r, 1e-9) };
  });
}
class EyeQuality {
  constructor() { this.reset(); }
  calibStart() { this.cal = { d: [0, 0], rr: 0, n: 0 }; }
  calibAdd(lm, aspect) {
    const f = eyeFeatures(lm, aspect); if (!f || !this.cal) return;
    const c = this.cal; c.d[0] += f[0].dx - f[1].dx; c.d[1] += f[0].dy - f[1].dy; c.rr += Math.log(f[0].r / f[1].r); c.n++;
    this.d0 = [c.d[0] / c.n, c.d[1] / c.n]; this.rr0 = c.rr / c.n;
  }
  reset() { this.ema = Object.fromEntries(Object.keys(EYE_LIMITS).map((k) => [k, 0])); this.prevDiff = null; this.n = 0; this.bad = false; this.t = 0; this.w = 1; this.score = 0; }
  update(lm, aspect, blink, dt) {
    const f = eyeFeatures(lm, aspect); if (!f) return this.w;
    const d0 = this.d0 || [0, 0], d = [f[0].dx - f[1].dx - d0[0], f[0].dy - f[1].dy - d0[1]];
    const x = {
      dlr: Math.hypot(d[0], d[1]),
      jit: this.prevDiff ? Math.hypot(d[0] - this.prevDiff[0], d[1] - this.prevDiff[1]) * (1 / 30) / dt : 0,
      ring: (f[0].ring + f[1].ring) / 2,
      rr: Math.abs(Math.log(f[0].r / f[1].r) - (this.rr0 || 0)),
      blink: Math.abs(blink[0] - blink[1]),
    };
    this.prevDiff = d;
    const a = this.n++ ? 1 - Math.exp(-dt / 0.4) : 1;
    let score = 0;
    for (const k in x) { this.ema[k] += a * (x[k] - this.ema[k]); score = Math.max(score, this.ema[k] / EYE_LIMITS[k]); }
    this.score = score;
    // hysteresis: bad after 0.4 s above 1, good again after 1 s below 0.6
    if (!this.bad) { this.t = score > 1 ? this.t + dt : 0; if (this.t > 0.4) { this.bad = true; this.t = 0; } }
    else { this.t = score < 0.6 ? this.t + dt : 0; if (this.t > 1.0) { this.bad = false; this.t = 0; } }
    const target = this.bad ? 0 : 1;
    this.w += (target - this.w) * (1 - Math.exp(-dt / (target < this.w ? 0.15 : 0.5)));
    return this.w;
  }
}
const BLINK_GAIN = 1.6;   // MediaPipe's eyeBlink, after the resting baseline, under-reports a full blink (../head: 1.8)
const EYE_IDX = BS.map((n, i) => (/^eye(Blink|Wide|Squint|Look)/.test(n) ? i : -1)).filter((i) => i >= 0);

/**
 * Tracker results in, face state out: { q: [x, y, z, w] head rotation (avatar frame), bs: Float32Array
 * in BS order, 0-1 }. calibrate() takes the next ~20 frames with a face as the resting pose and face.
 */
export class FaceDriver {
  constructor() { this.neutral = null; this.collect = null; this.filter = new OneEuro(4 + BS.length); this.state = null; this.lastT = 0; this.missing = 0; this.eyeQ = new EyeQuality(); this.blinker = new Blinker(); this.ew = 1; }

  calibrate(frames = 20) { this.collect = { n: frames, bases: [], bs: [] }; this.eyeQ.reset(); this.eyeQ.calibStart(); }

  /** The eyes in the state: the camera's (blinks with a gain) as far as the eyes are seen clearly, blinks of its own the rest. */
  #eyes(bs, t) {
    const ew = this.ew, auto = FaceDriver.liveEyes ? 0 : this.blinker.value(t);   // (liveEyes: none sent instead, and whoever draws me gives me some, js/avatar.js #withEyes)
    // (squeezing the eyes half shut looks like a bad view of them, and was lost just when made: with expressions of one's own, js/face-creases.js,
    // what the two eyes agree on stays)
    const both = this.keepSquint ? (1 - ew) * Math.min(bs[IDX.eyeSquintLeft], bs[IDX.eyeSquintRight]) : 0;
    for (const i of EYE_IDX) bs[i] *= ew;
    for (const i of [IDX.eyeSquintLeft, IDX.eyeSquintRight]) bs[i] += both;
    for (const i of [IDX.eyeBlinkLeft, IDX.eyeBlinkRight]) bs[i] = Math.min(1, bs[i] * BLINK_GAIN) + (1 - ew) * auto;
    return bs;
  }
  get calibrating() { return !!this.collect; }

  /** r: FaceTracker result or null; t: seconds. Returns the state (or null before calibration). */
  update(r, t) {
    const dt = Math.min(0.2, Math.max(1 / 120, t - (this.lastT || t - 1 / 30))); this.lastT = t;
    if (!r) {                                    // face lost: ease back to rest
      if (++this.missing > 15 && this.state) {
        this.ew = Math.max(0, this.ew - dt * 4);
        this.state.q = slerpTo(this.state.q, [0, 0, 0, 1], Math.min(1, dt * 2)); this.raw = (this.raw || this.state.bs).map((x) => x * (1 - Math.min(1, dt * 2)));
        this.state.bs = this.#eyes(Float32Array.from(this.raw), t);
      }
      return this.state;
    }
    this.missing = 0;
    const basis = headBasis(r.landmarks, r.aspect);
    const raw = new Float32Array(BS.length);
    for (const c of r.blendshapes || []) { const i = IDX[c.categoryName]; if (i !== undefined) raw[i] = c.score; }
    if (this.collect) {
      this.eyeQ.calibAdd(r.landmarks, r.aspect);
      this.collect.bases.push(basis); this.collect.bs.push(raw);
      if (this.collect.bases.length >= this.collect.n) {
        const k = this.collect.bases.length, mean = [0, 1, 2].map((c) => nrm([0, 1, 2].map((d) => this.collect.bases.reduce((s, B) => s + B[c][d], 0) / k)));
        const F = nrm(v3(mean[0], mean[1])), X = nrm(mean[0]);       // re-orthonormalise
        this.neutral = { basis: [X, v3(F, X), F], bs: BS.map((_, i) => this.collect.bs.reduce((s, b) => s + b[i], 0) / k) };
        this.collect = null; this.filter = new OneEuro(4 + BS.length);
      }
      return this.state;
    }
    if (!this.neutral) return null;
    let q = relQuat(this.neutral.basis, basis);
    if (this.state && q[0] * this.state.q[0] + q[1] * this.state.q[1] + q[2] * this.state.q[2] + q[3] * this.state.q[3] < 0) q = q.map((x) => -x);
    const v = new Float32Array(4 + BS.length); v.set(q);
    BS.forEach((n, i) => { const z = ABSOLUTE.has(n) ? 0 : this.neutral.bs[i]; v[4 + i] = Math.max(0, Math.min(1, (raw[i] - z) / Math.max(0.2, 1 - z))); });
    const f = this.filter.filter(v, dt);
    const ql = Math.hypot(f[0], f[1], f[2], f[3]) || 1;
    this.ew = this.eyeQ.update(r.landmarks, r.aspect, [v[4 + IDX.eyeBlinkLeft], v[4 + IDX.eyeBlinkRight]], dt);
    this.raw = withDisgust(Float32Array.from(f.subarray(4)));
    this.state = { q: [f[0] / ql, f[1] / ql, f[2] / ql, f[3] / ql], bs: this.#eyes(Float32Array.from(this.raw), t), ew: this.ew };
    return this.state;
  }
}
function slerpTo(a, b, k) { const q = a.map((x, i) => x + (b[i] - x) * k), l = Math.hypot(...q) || 1; return q.map((x) => x / l); }

/** Compact form for the network: head quaternion ×1000 then the BS values ×100, integers. */
export function packFace(s) { return s ? [...s.q.map((x) => Math.round(x * 1000)), ...Array.from(s.bs.slice(0, BS_FIRST), (x) => Math.round(x * 100))] : null; }
/** The values added later, likewise (the state's fx); undefined when all are 0. */
export function packMore(s) { const m = s ? Array.from(s.bs.slice(BS_FIRST), (x) => Math.round(x * 100)) : []; return m.some(Boolean) ? m : undefined; }
/** How far each of the mouth's shapes for speech is made (the state's vs; js/face-shapes.js SAID), when the voice moves the mouth; undefined when it is still. */
export function packSaid(s) { const m = s?.said ? Array.from(s.said, (x) => Math.round(x * 100)) : []; return m.some(Boolean) ? m : undefined; }
export function unpackFace(a, more, said) {
  if (!Array.isArray(a) || a.length !== 4 + BS_FIRST) return null;
  if (Array.isArray(more) && more.length === BS_MORE) a = a.concat(more);
  const q = a.slice(0, 4).map((x) => x / 1000), l = Math.hypot(...q) || 1;
  return { ...(Array.isArray(said) && said.length === SAID.length ? { said: Float32Array.from(said, (x) => Math.max(0, Math.min(1, x / 100 || 0))) } : {}), q: q.map((x) => x / l), bs: Float32Array.from(BS, (_, i) => Math.max(0, Math.min(1, (a[4 + i] || 0) / 100))) };
}
/** Ease a displayed face toward a received one (k per frame). */
export function easeFace(cur, target, k) {
  if (!target) return cur;
  if (!cur) return { q: [...target.q], bs: Float32Array.from(target.bs), ...(target.said ? { said: Float32Array.from(target.said) } : {}) };
  const a = cur.said, b = target.said, said = a || b ? { said: Float32Array.from(SAID, (_, i) => { const x = a?.[i] ?? 0; return x + ((b?.[i] ?? 0) - x) * k; }) } : {};   // (the voice's mouth shapes: from none, or to none)
  let t = target.q; if (cur.q[0] * t[0] + cur.q[1] * t[1] + cur.q[2] * t[2] + cur.q[3] * t[3] < 0) t = t.map((x) => -x);
  return { ...said, q: slerpTo(cur.q, t, k), bs: cur.bs.map((x, i) => x + (target.bs[i] - x) * k) };
}
/** With no live face any more (the camera turned off; between words, the voice-driven mouth): ease the
 *  displayed one back to rest, head straight and every value 0 (k per frame), then null, the avatar's own
 *  face (and blinks) again; it had jumped there in one frame. */
const REST = { q: [0, 0, 0, 1], bs: null };
export function relaxFace(cur, k) {
  if (!cur) return null;
  const to = { q: REST.q, bs: (REST.bs = REST.bs?.length === cur.bs.length ? REST.bs : new Float32Array(cur.bs.length)) };
  const f = easeFace(cur, to, k);
  return Math.abs(f.q[3]) > 0.99995 && f.bs.every((x) => x < 0.01) ? null : f;
}
export const faceValue = (s, name) => s.bs[IDX[name]] || s.more?.[name] || 0;   // (more: values the camera's list leaves out, by name: the face tool's)
