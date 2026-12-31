// Procedural pose layers on top of a sampled clip (PLAN.md S2): sitting, hands in the lap, and the
// head turning toward someone. They work on any Biped-named skeleton (Rocketbox: "Bip01 L Thigh"…)
// by aiming bones at targets in the avatar's display frame (y up, metres, facing +z), so no bone
// axes need to be known: forward kinematics gives each bone's origin and its child's, and a bone is
// turned (in world space, then expressed in its parent's frame) so the child lands on the target.

import { addedOver, shapeWeights, smiling, spoken } from './face-shapes.js';
import { computeSkinMatrices, computeWorld, computeWorldUnder, skinOf } from './splat-format.js';

// ---------------------------------------------------------------- small maths
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const qconj = (q) => [-q[0], -q[1], -q[2], q[3]];
const qrot = (q, v) => { const r = qmul(qmul(q, [v[0], v[1], v[2], 0]), qconj(q)); return [r[0], r[1], r[2]]; };
const qnorm = (q) => { const l = Math.hypot(...q) || 1; return q.map((v) => v / l); };
const qaxis = (axis, a) => { const s = Math.sin(a / 2); return [axis[0] * s, axis[1] * s, axis[2] * s, Math.cos(a / 2)]; };
/** Shortest rotation taking unit a to unit b, scaled by weight w (0..1). */
function qfromto(a, b, w = 1) {
  const c = dot(a, b);
  if (c > 0.999999) return [0, 0, 0, 1];
  let ax = cross(a, b);
  if (len(ax) < 1e-6) ax = Math.abs(a[0]) < 0.9 ? cross(a, [1, 0, 0]) : cross(a, [0, 1, 0]);
  return qaxis(norm(ax), Math.acos(Math.max(-1, Math.min(1, c))) * w);
}
/** Rotation (quaternion) of a column-major 4×4 at offset o, with scale removed. */
function qfromMat(m, o = 0) {
  const c0 = norm([m[o], m[o + 1], m[o + 2]]), c1 = norm([m[o + 4], m[o + 5], m[o + 6]]), c2 = norm([m[o + 8], m[o + 9], m[o + 10]]);
  const [r00, r10, r20] = c0, [r01, r11, r21] = c1, [r02, r12, r22] = c2;
  const tr = r00 + r11 + r22;
  let q;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; q = [(r21 - r12) / s, (r02 - r20) / s, (r10 - r01) / s, 0.25 * s]; }
  else if (r00 > r11 && r00 > r22) { const s = Math.sqrt(1 + r00 - r11 - r22) * 2; q = [0.25 * s, (r01 + r10) / s, (r02 + r20) / s, (r21 - r12) / s]; }
  else if (r11 > r22) { const s = Math.sqrt(1 + r11 - r00 - r22) * 2; q = [(r01 + r10) / s, 0.25 * s, (r12 + r21) / s, (r02 - r20) / s]; }
  else { const s = Math.sqrt(1 + r22 - r00 - r11) * 2; q = [(r02 + r20) / s, (r12 + r21) / s, 0.25 * s, (r10 - r01) / s]; }
  return qnorm(q);
}
function inv3(m) {   // inverse of the 3×3 part of a column-major 4×4
  const [a, d, g, , b, e, h, , c, f, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), Cc = d * h - e * g, det = a * A + b * B + c * Cc || 1;
  return [A / det, B / det, Cc / det, -(b * i - c * h) / det, (a * i - c * g) / det, -(a * h - b * g) / det, (b * f - c * e) / det, -(a * f - c * d) / det, (a * e - b * d) / det];
}
function invert4(a) {   // affine 4×4 inverse (column-major)
  const R = inv3(a), t = [a[12], a[13], a[14]];
  const o = apply3(R, t);
  return [R[0], R[1], R[2], 0, R[3], R[4], R[5], 0, R[6], R[7], R[8], 0, -o[0], -o[1], -o[2], 1];
}
const apply3 = (r, v) => [r[0] * v[0] + r[3] * v[1] + r[6] * v[2], r[1] * v[0] + r[4] * v[1] + r[7] * v[2], r[2] * v[0] + r[5] * v[1] + r[8] * v[2]];

// ---------------------------------------------------------------- the rig
/** One side's face bones moved by the expression values v(name): { bone: [side (+ the avatar's left), up, forward] mm }. S 'Left' (sg 1) or 'Right' (-1). */
export function faceNudges(v, S, sg) {
  const blink = v(`eyeBlink${S}`), wide = v(`eyeWide${S}`), squint = v(`eyeSquint${S}`), outerUp = v(`browOuterUp${S}`), innerUp = v('browInnerUp'), down = v(`browDown${S}`);
  const smile = v(`mouthSmile${S}`), frown = v(`mouthFrown${S}`), stretch = v(`mouthStretch${S}`), pucker = v('mouthPucker'), funnel = v('mouthFunnel');
  return {
    // (Dave, 4 Dec: blinks. Straight down, 8 mm, the upper lid sank into the eyeball and the eye still
    // looked open; down and forward, over the eyeball's curve, it closes, slivers left at the corners)
    lidTop: [0, -11 * blink + 2 * wide - 1.5 * squint, 6 * blink], lidBottom: [0, 3 * blink + 2 * squint, 1 * blink],
    browIn: [-sg * 1.5 * down, 6 * innerUp - 4 * down, 0], browOut: [0, 5 * outerUp + 1.5 * innerUp - 2.5 * down, 0],
    corner: [sg * (5.5 * smile + 3 * stretch - 6 * pucker - 3 * funnel), 7 * smile - 4 * frown, -2.5 * smile + 3 * pucker],
    mouthBottom: [sg * (3 * smile + 2 * stretch - 3 * pucker), 3 * smile - 2 * frown, 2 * pucker],
    cheek: [sg * 2.5 * v('cheekPuff'), 3 * v(`cheekSquint${S}`) + 1.5 * smile, 1.5 * v('cheekPuff')]
  };
}

/**
 * What the bones still do beside Rocketbox's face shapes (js/face-shapes.js): their pucker only pushes the lips forward, so the corners are drawn in
 * here; and their smile is spread so evenly that the corners hardly show: these lift them on.
 */
export function besideShapes(v, S, sg) {
  const smile = smiling(v, S), pucker = v('mouthPucker'), funnel = v('mouthFunnel');
  return { corner: [sg * (3 * smile - 5.5 * pucker - 2.5 * funnel), 3.5 * smile, -1.5 * smile], mouthBottom: [sg * -3 * pucker, 0, 0] };
}

export class Rig {
  constructor(av) {
    this.av = av;
    const bones = av.mesh.skeleton.bones;
    const find = (suffix) => bones.findIndex((b) => b.name.endsWith(suffix));
    this.b = {};
    for (const s of ['L', 'R']) {
      for (const part of ['Thigh', 'Calf', 'Foot', 'Toe0', 'UpperArm', 'Forearm', 'Hand']) this.b[`${s}${part}`] = find(`${s} ${part}`);
    }
    this.b.pelvis = find('Pelvis'); this.b.neck = find('Neck'); this.b.head = find('Head');
    this.b.spine2 = find('Spine2'); this.b.jaw = find('MJaw');
    this.clav = ['L Clavicle', 'R Clavicle'].map(find).filter((i) => i >= 0);
    this.root = bones.findIndex((b) => b.parent < 0);
    const M = av.mesh.modelMat;
    this.M = M; this.Minv3 = inv3(M);
    this.Mq = qfromMat(M);
    this.rootParentInv3 = inv3(bones[this.root].rootParentWorld);
    this.lookAngle = 0; this.lookDir = null;
    this.torso = this.#measureTorso();
    // the face: its forward, sideways and up directions, and the eyes' place, in the head bone's own
    // frame, from the bind pose (where the figure faces +z, y up)
    if (this.b.head >= 0) {
      const qb = qmul(this.Mq, qconj(qfromMat(bones[this.b.head].boneInverse)));   // the head's bind rotation, display frame
      const inv = qconj(qb);
      this.face = { fwd: qrot(inv, [0, 0, 1]), side: qrot(inv, [1, 0, 0]), eyes: qrot(inv, [0, 0.085, 0.085]) };
    }
    this.restAnkle = this.#restAnkle();
  }

  /** Ankle height at rest (display frame): the feet's own height above the floor. */
  #restAnkle() {
    const q = this.av.pose.quat.slice(), p = this.av.pose.pos.slice(), sc = this.av.pose.scl.slice();
    const bones = this.av.mesh.skeleton.bones;
    bones.forEach((b, i) => { this.av.pose.quat.set(b.restQuat, i * 4); this.av.pose.pos.set(b.restPos, i * 3); this.av.pose.scl.set(b.restScale, i * 3); });
    const W = this.fk();
    const h = Math.min(this.at(W, this.b.LFoot)[1], this.at(W, this.b.RFoot)[1]);
    this.av.pose.quat.set(q); this.av.pose.pos.set(p); this.av.pose.scl.set(sc);
    return h;
  }

  /**
   * The torso as an elliptic cylinder in the bind pose (display frame): centre line from the pelvis
   * to the neck, half-width and half-depth from the vertices skinned mostly to the pelvis and spine.
   */
  #measureTorso() {
    const m = this.av.mesh, M = this.M, bones = m.skeleton.bones;
    const spineSet = new Set(['Pelvis', 'Spine', 'Spine1', 'Spine2'].map((n) => bones.findIndex((b) => b.name.endsWith(` ${n}`) || b.name.endsWith(n))).filter((i) => i >= 0));
    // bind positions of the pelvis and neck joints: the inverse bind matrices' inverses
    const jointBind = (i) => {
      const B = bones[i].boneInverse, R = inv3(B), t = [B[12], B[13], B[14]];
      const o = apply3(R, t).map((v) => -v);
      return [0, 1, 2].map((r) => M[r] * o[0] + M[4 + r] * o[1] + M[8 + r] * o[2] + M[12 + r]);
    };
    const lo = jointBind(this.b.pelvis), hi = jointBind(this.b.neck);
    const xs = [], zs = [];
    for (let v = 0; v < m.V; v++) {
      const w = m.weights[v], bi = m.boneIdx[v];
      let best = 0, bb = -1;
      for (let k = 0; k < 4; k++) { const wk = (w >> (8 * k)) & 255; if (wk > best) { best = wk; bb = (bi >> (8 * k)) & 255; } }
      if (!spineSet.has(bb)) continue;
      const p = [m.position[3 * v], m.position[3 * v + 1], m.position[3 * v + 2]];
      const d = [0, 1, 2].map((r) => M[r] * p[0] + M[4 + r] * p[1] + M[8 + r] * p[2] + M[12 + r]);
      if (d[1] < lo[1] || d[1] > hi[1]) continue;
      const f = (d[1] - lo[1]) / (hi[1] - lo[1] || 1);
      xs.push(Math.abs(d[0] - (lo[0] + (hi[0] - lo[0]) * f))); zs.push(d[2] - (lo[2] + (hi[2] - lo[2]) * f));
    }
    xs.sort((a, b) => a - b); zs.sort((a, b) => a - b);
    const pct = (a, q) => a[Math.min(a.length - 1, Math.floor(a.length * q))] ?? 0.15;
    return { lo, hi, a: pct(xs, 0.92), front: pct(zs, 0.97), back: -pct(zs, 0.03) };
  }

  /**
   * If a posed point (display frame) is inside the torso (plus a margin), the nearest posed point on
   * its surface (out from the centre line at that height, in the bind pose); otherwise null.
   */
  #pushOut(S, Sinv, p, margin) {
    const M = this.M, Minv = this.Minv3;
    const a = [0, 1, 2].map((r) => Sinv[r] * p[0] + Sinv[4 + r] * p[1] + Sinv[8 + r] * p[2] + Sinv[12 + r]);   // armature bind
    const q = [0, 1, 2].map((r) => M[r] * a[0] + M[4 + r] * a[1] + M[8 + r] * a[2] + M[12 + r]);              // display bind
    const T = this.torso;
    if (q[1] < T.lo[1] - 0.05 || q[1] > T.hi[1]) return null;
    const f = (q[1] - T.lo[1]) / (T.hi[1] - T.lo[1] || 1);
    const cx = T.lo[0] + (T.hi[0] - T.lo[0]) * f, cz = T.lo[2] + (T.hi[2] - T.lo[2]) * f;
    let dx = q[0] - cx, dz = q[2] - cz;
    const A = T.a + margin, Bz = (dz >= 0 ? T.front : T.back) + margin;
    const e = (dx / A) ** 2 + (dz / Bz) ** 2;
    if (e >= 1) return null;
    if (e < 1e-6) { dx = 1e-3; dz = 0; }
    const k = 1.05 / Math.sqrt(Math.max(e, 1e-6));
    const qo = [cx + dx * k, q[1], cz + dz * k];
    // back to posed display: armature = M⁻¹ (q − t); posed = S · armature
    const t = [qo[0] - M[12], qo[1] - M[13], qo[2] - M[14]], ao = apply3(Minv, t);
    return [0, 1, 2].map((r) => S[r] * ao[0] + S[4 + r] * ao[1] + S[8 + r] * ao[2] + S[12 + r]);
  }

  /**
   * Keep each arm out of the torso (Dave, 1 Dec: a hand ran through a walker's body): if the elbow is
   * inside, aim the upper arm at the nearest point outside; then, if the middle of the forearm or the
   * hand is inside, aim the forearm likewise.
   */
  armClearance(margin = 0.03) {
    const b = this.b, sp = b.spine2 >= 0 ? b.spine2 : b.pelvis;
    for (const s of ['L', 'R']) {
      for (let iter = 0; iter < 3; iter++) {
        let W = this.fk();
        let S = this.#skinAt(sp), Sinv = invert4(S);
        const el = this.at(W, b[`${s}Forearm`]), out = this.#pushOut(S, Sinv, el, margin);
        if (out) { this.aim(W, b[`${s}UpperArm`], b[`${s}Forearm`], out); W = this.fk(); S = this.#skinAt(sp); Sinv = invert4(S); }
        const e2 = this.at(W, b[`${s}Forearm`]), ha = this.at(W, b[`${s}Hand`]);
        const outH = this.#pushOut(S, Sinv, ha, margin) || this.#pushOut(S, Sinv, mul(add(e2, ha), 0.5), margin);
        if (outH) {
          // the hand to its pushed-out point (or the forearm's middle pushed out, extended to the hand's length)
          const L = len(sub(ha, e2)), dir = norm(sub(outH, e2));
          this.aim(W, b[`${s}Forearm`], b[`${s}Hand`], add(e2, mul(dir, L)));
        }
        if (!out && !outH) break;
      }
    }
  }

  /**
   * Turn bone i (the chest or the neck) by qDisp (display frame) with the arms kept as they hung (Dave,
   * 6 Dec: moving his head standing still moved his arms, like a zombie; the Biped clavicles hang from
   * the neck, so a head turn swung both arms): the clavicles turned back by as much. Returns the new W.
   */
  #turnKeepArms(W, i, qDisp) {
    this.turn(W, i, qDisp);
    W = this.fk();
    if (!this.clav.length) return W;
    const back = qconj(qDisp);
    for (const c of this.clav) this.turn(W, c, back);   // (siblings: neither moves the other)
    return this.fk();
  }

  /** Open the jaw by an angle (radians), about the head's sideways axis (it follows the look turn). */
  jaw(angle) {
    if (this.b.jaw < 0 || !angle) return;
    const W = this.fk();
    const side = this.face ? norm(qrot(this.headRot(W), this.face.side)) : [Math.cos(this.lookAngle), 0, -Math.sin(this.lookAngle)];
    this.turn(W, this.b.jaw, qaxis(side, angle));
  }

  /**
   * A live face (PLAN.md stage F; js/face-drive.js): q, the head's rotation from rest in the body's
   * frame ([x, y, z, w]; +x the avatar's left, +y up, +z forward), shared 40/60 between neck and head;
   * v(name), the expression values 0-1 (MediaPipe / ARKit blendshape names, "Left" = the person's and
   * so the avatar's own left). The Rocketbox face bones are moved a few millimetres in the head's
   * frame (eyelids, brows, mouth corners, lips, cheeks), the jaw and the eyes turned. own: { w, add }, further movement for each
   * expression, mm [outward, up, forward] by bone, and how strongly each is made.
   */
  expression(q, v, own = null) {
    const b = this.b;
    if (b.head < 0 || !this.face) return;
    let W = this.fk();
    if (q) {
      const ang = 2 * Math.acos(Math.max(-1, Math.min(1, q[3])));
      if (ang > 1e-4) {
        const axis = norm([q[0], q[1], q[2]]), a = ang > Math.PI ? ang - 2 * Math.PI : ang;
        if (b.neck >= 0) W = this.#turnKeepArms(W, b.neck, qaxis(axis, a * 0.4));
        this.turn(W, b.head, qaxis(axis, a * 0.6)); W = this.fk();
      }
    }
    const Hq = this.headRot(W), fwd = norm(qrot(Hq, this.face.fwd)), side = norm(qrot(Hq, this.face.side)), up = cross(fwd, side);
    const mm = 0.001, F = this.faceBones ||= this.#findFaceBones();
    const nudge = (i, s, u, f) => {      // side (+ the avatar's left), up, forward, in millimetres
      if (i < 0 || (!s && !u && !f)) return;
      const d = [0, 1, 2].map((k) => (side[k] * s + up[k] * u + fwd[k] * f) * mm);
      const p = this.av.mesh.skeleton.bones[i].parent; if (p < 0) return;
      const l = apply3(inv3(W.subarray(p * 16, p * 16 + 16)), apply3(this.Minv3, d)), o = i * 3, P = this.av.pose.pos;
      P[o] += l[0]; P[o + 1] += l[1]; P[o + 2] += l[2];
    };
    // (with Rocketbox's face shapes, js/face-shapes.js, the brows, cheeks and lips are theirs as far as they are made, near the camera; the lids, eyes, jaw and tongue stay here)
    const rich = (this.av.richFace ?? this.av.constructor.richFaces) && this.av.faceState && this.av.shapes ? this.av.shapeK ?? 0 : 0, less = 1 - rich; let add = own?.add, beside = v;
    if (rich) { const said = this.av.faceState.said ?? null; this.av.faceW = shapeWeights(v, said); if (said) beside = spoken(v, said); if (own) { const A = (own.over?.shapes === this.av.shapes && own.over.add === add ? own.over : (own.over = { shapes: this.av.shapes, add, l: addedOver(this.av.shapes, own, faceNudges, besideShapes, F) })).l; add = add.map((e, i) => Object.fromEntries(Object.keys(e).map((k) => [k, e[k].map((x, c) => x * less + (A[i][k]?.[c] ?? 0) * rich)]))); } }
    for (const [S, sg] of [['Left', 1], ['Right', -1]]) {
      const X = S[0];
      // (an avatar with its own expressions measured, js/face-creases.js: as far as the person's face goes, over what these values make of it)
      const N = faceNudges(v, S, sg); if (rich) for (const k in N) if (!/^lid/.test(k)) N[k] = N[k].map((x) => x * less);
      if (rich) { const B = besideShapes(beside, S, sg); for (const k in B) N[k] = N[k].map((x, c) => x + rich * B[k][c]); }
      const ow = own && (own.sides?.[sg > 0 ? 0 : 1] ?? own.w); if (own) add.forEach((e, i) => { if (ow[i]) for (const k in e) N[k] = N[k].map((x, c) => x + (c ? 1 : sg) * ow[i] * e[k][c]); });
      for (const k in N) nudge(F[X + k], ...N[k]);
      // the eyes: up/down about the head's side axis, in/out about its up axis (+ toward the avatar's left)
      const eye = F[`${X}eye`];
      if (eye >= 0) {
        const yaw = 0.35 * (sg > 0 ? v('eyeLookOutLeft') - v('eyeLookInLeft') : v('eyeLookInRight') - v('eyeLookOutRight'));
        const pitch = 0.3 * (v(`eyeLookDown${S}`) - v(`eyeLookUp${S}`));
        this.turn(W, eye, qmul(qaxis(up, yaw), qaxis(side, pitch)));
      }
    }
    const upperUp = (v('mouthUpperUpLeft') + v('mouthUpperUpRight')) / 2, lowerDown = (v('mouthLowerDownLeft') + v('mouthLowerDownRight')) / 2;
    nudge(F.upperLip, 0, less * 3 * upperUp, less * (3.5 * v('mouthPucker') + 2.5 * v('mouthFunnel') - 2 * v('mouthRollUpper')));
    nudge(F.bottomLip, 0, less * -3.5 * lowerDown, less * (3 * v('mouthPucker') + 2.5 * v('mouthFunnel') - 2 * v('mouthRollLower')));
    nudge(F.browMid, 0, less * (4 * v('browInnerUp') - 2.5 * (v('browDownLeft') + v('browDownRight')) / 2) + (own ? add.reduce((s, e, i) => s + (e.browIn ? own.w[i] * e.browIn[1] : 0), 0) : 0), 0);
    // the jaw last (it carries the lower lip, the lower mouth corners and the tongue)
    const jaw = 0.32 * Math.max(0, v('jawOpen') + rich * (beside('jawOpen') - v('jawOpen')) - 0.6 * v('mouthClose')), jawSide = 0.08 * (v('jawLeft') - v('jawRight'));
    if (b.jaw >= 0 && (jaw || jawSide)) this.turn(W, b.jaw, qmul(qaxis(up, jawSide), qaxis(side, jaw)));
    // the tongue (from the voice): tip up toward the ridge behind the teeth (t, d, n, l), out between
    // the teeth (th), back and up (k, g, r)
    const tUp = v('tongueUp'), tOut = v('tongueOut'), tBack = v('tongueBack');
    if (F.tongue >= 0 && (tUp || tOut || tBack)) {
      W = this.fk();
      // (the bone pivots near the middle of the tongue: tilt the tip up, and lift it; measured, 3 Dec)
      this.turn(W, F.tongue, qaxis(side, 0.35 * tUp - 0.1 * tBack));
      W = this.fk();
      // (th: the tip out between the teeth, just short of the lips: 15 mm on; it had stayed 10 mm
      // behind the lower lip at 7; Dave, 3 Dec)
      nudge(F.tongue, 0, 7 * tUp + 4 * tBack + 4 * tOut, 15 * tOut - 4 * tBack + 1.5 * tUp);
    }
  }

  #findFaceBones() {
    const bones = this.av.mesh.skeleton.bones, find = (suffix) => bones.findIndex((b) => b.name.endsWith(suffix));
    const F = { upperLip: find('MUpperLip'), bottomLip: find('MBottomLip'), browMid: find('MMiddleEyebrow'), tongue: find('MTongue') };
    for (const X of ['L', 'R']) {
      Object.assign(F, {
        [`${X}lidTop`]: find(`${X}EyeBlinkTop`), [`${X}lidBottom`]: find(`${X}EyeBlinkBottom`), [`${X}browIn`]: find(`${X}InnerEyebrow`),
        [`${X}browOut`]: find(`${X}OuterEyebrow`), [`${X}corner`]: find(`${X}MouthCorner`), [`${X}mouthBottom`]: find(`${X}MouthBottom`),
        [`${X}cheek`]: find(`${X}Cheek`), [`${X}eye`]: find(` ${X}Eye`)
      });
    }
    return F;
  }

  /** Lower (or raise) the body so the lowest ankle is at its rest height over the floor. */
  groundOffset(off) { if (off) this.shift([0, -off, 0]); }
  /** Where every bone is now (the skin's matrices are left as they were: skin()). */
  fk() { return computeWorld(this.av.mesh.skeleton, this.av.pose, this.av.scratch); }
  /** The same when only bone i has been turned since the last fk(). */
  fkUnder(i) { return computeWorldUnder(this.av.mesh.skeleton, this.av.pose, this.av.scratch, i); }
  /** The same, with av.skin brought up to date. */
  skin() { computeSkinMatrices(this.av.mesh, this.av.pose, this.av.skin, this.av.scratch); return this.av.scratch.world; }
  /** One bone's skin matrix now, after fk(). */
  #skinAt(i) { skinOf(this.av.mesh, i, this.av.skin, this.av.scratch); return this.av.skin.slice(i * 16, i * 16 + 16); }
  /** Bone origin in the display frame. */
  at(W, i) {
    const p = [W[i * 16 + 12], W[i * 16 + 13], W[i * 16 + 14]], M = this.M;
    return [0, 1, 2].map((r) => M[r] * p[0] + M[4 + r] * p[1] + M[8 + r] * p[2] + M[12 + r]);
  }
  /** Turn bone i by a rotation given in the display frame (applied in world space). */
  turn(W, i, qDisp) {
    const qArm = qmul(qmul(qconj(this.Mq), qDisp), this.Mq);           // display → armature frame
    const bones = this.av.mesh.skeleton.bones, p = bones[i].parent;
    const P = p < 0 ? qfromMat(bones[i].rootParentWorld) : qfromMat(W, p * 16);
    const q = this.av.pose.quat, o = i * 4;
    const local = [q[o], q[o + 1], q[o + 2], q[o + 3]];
    const n = qnorm(qmul(qmul(qmul(qconj(P), qArm), P), local));
    q[o] = n[0]; q[o + 1] = n[1]; q[o + 2] = n[2]; q[o + 3] = n[3];
  }
  /** Aim bone i so that its child c points at target (display frame), with weight w. */
  aim(W, i, c, target, w = 1) {
    if (i < 0 || c < 0) return;
    const o = this.at(W, i), d0 = norm(sub(this.at(W, c), o)), d1 = norm(sub(target, o));
    this.turn(W, i, qfromto(d0, d1, w));
  }
  /** Move the whole body by a display-frame offset (through the root bone's translation). */
  shift(d) {
    const a = apply3(this.Minv3, d), l = apply3(this.rootParentInv3, a), p = this.av.pose.pos, o = this.root * 3;
    p[o] += l[0]; p[o + 1] += l[1]; p[o + 2] += l[2];
  }

  /** Sit on a seat whose top is at height h (display frame: the avatar stands at the origin facing +z). */
  sit(h, lap = 1, front = 0.2) {
    const b = this.b;
    let W = this.fk();
    // hips down onto the seat, as far back as the thighs allow with the knees just past the seat's
    // front edge (Dave: on the sofa the legs went into it); never behind the back of a chair seat
    const hip = mul(add(this.at(W, b.LThigh), this.at(W, b.RThigh)), 0.5);
    const thigh = 0.5 * (len(sub(this.at(W, b.LCalf), this.at(W, b.LThigh))) + len(sub(this.at(W, b.RCalf), this.at(W, b.RThigh))));
    const hipZ = Math.max(-0.07, front + 0.1 - thigh * 0.98);
    this.shift([-hip[0] * 0.5, h + 0.09 - hip[1], hipZ - hip[2]]);
    W = this.fk();
    // thighs forward, nearly level and slightly apart; shins down to the floor; feet flat
    for (const s of ['L', 'R']) {
      const o = this.at(W, b[`${s}Thigh`]), L = len(sub(this.at(W, b[`${s}Calf`]), o));
      const side = Math.sign(o[0]) || (s === 'L' ? 1 : -1);
      this.aim(W, b[`${s}Thigh`], b[`${s}Calf`], add(o, mul(norm([side * 0.12, -0.06, 1]), L)));
    }
    W = this.fk();
    for (const s of ['L', 'R']) {
      const k = this.at(W, b[`${s}Calf`]), L = len(sub(this.at(W, b[`${s}Foot`]), k));
      this.aim(W, b[`${s}Calf`], b[`${s}Foot`], add(k, mul(norm([0, -1, 0.12]), L)));
    }
    W = this.fk();
    for (const s of ['L', 'R']) {
      if (b[`${s}Toe0`] < 0) continue;
      const a = this.at(W, b[`${s}Foot`]), L = len(sub(this.at(W, b[`${s}Toe0`]), a));
      this.aim(W, b[`${s}Foot`], b[`${s}Toe0`], add(a, mul(norm([0, -0.45, 1]), L)));
    }
    if (lap > 0) this.handsInLap(lap);
  }

  /**
   * Seated (or part way): both ankles to z = tz (forward +) where they stand on the floor, the knees
   * bending to suit, the feet kept flat (the feet staying put while the chair and body move; stepping
   * them back or forward).
   */
  feetTo(tz, w = 1) {
    const b = this.b;
    let W = this.fk();
    for (const s of ['L', 'R']) {
      if (b[`${s}Thigh`] < 0 || b[`${s}Calf`] < 0 || b[`${s}Foot`] < 0) continue;
      const S = this.at(W, b[`${s}Thigh`]), K = this.at(W, b[`${s}Calf`]), A = this.at(W, b[`${s}Foot`]);
      const L1 = len(sub(K, S)), L2 = len(sub(A, K));
      if (Math.abs(A[2] - tz) < 1e-4) continue;
      let T = [A[0], A[1], A[2] + (tz - A[2]) * w], d = sub(T, S), D = len(d);
      if (D > (L1 + L2) * 0.995) { T = add(S, mul(norm(d), (L1 + L2) * 0.995)); d = sub(T, S); D = len(d); }
      const u = norm(d), pole = [0, 0.3, 1], pu = pole[0] * u[0] + pole[1] * u[1] + pole[2] * u[2];
      const bend = norm(sub(pole, mul(u, pu)));
      const a = (L1 * L1 - L2 * L2 + D * D) / (2 * D), h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
      this.aim(W, b[`${s}Thigh`], b[`${s}Calf`], add(add(S, mul(u, a)), mul(bend, h)));
      W = this.fk();
      const K2 = this.at(W, b[`${s}Calf`]);
      this.aim(W, b[`${s}Calf`], b[`${s}Foot`], add(K2, mul(norm(sub(T, K2)), L2)));
      W = this.fk();
      if (b[`${s}Toe0`] >= 0) {
        const a2 = this.at(W, b[`${s}Foot`]), L3 = len(sub(this.at(W, b[`${s}Toe0`]), a2));
        this.aim(W, b[`${s}Foot`], b[`${s}Toe0`], add(a2, mul(norm([0, -0.45, 1]), L3)));
        W = this.fk();
      }
    }
  }

  /** The legs as they are now, for legsBack. */
  legsNow(W = this.fk()) {
    const b = this.b, o = {};
    for (const s of ['L', 'R']) { const i = ['Thigh', 'Calf', 'Foot'].map((n) => b[`${s}${n}`]); if (i.every((k) => k >= 0)) o[s] = { i, q: i.map((k) => qmul(this.Mq, qfromMat(W, k * 16))), p: i.map((k) => this.at(W, k)) }; }
    return o;
  }
  /**
   * The legs put back as they were (legsNow), after a lean of the back: these skeletons hang the thighs from the lowest bone of the
   * spine, so that a lean there took the feet along, through the floor (Dave, 23 Dec: "When people lean, head on their hand, the
   * feet remain on the floor"). The hips shift a little with the lean; the knees take that up.
   */
  legsBack(o) {
    for (const s of ['L', 'R']) {
      const g = o?.[s]; if (!g) continue; const [t, c, f] = g.i, [S0, K0, A1] = g.p, A0 = g.to ?? A1;   // (to: the ankle put there instead)
      const put = (k, bone) => { const W = this.fk(), q = qmul(this.Mq, qfromMat(W, bone * 16)); this.turn(W, bone, qmul(g.q[k], qconj(q))); };
      put(0, t); put(1, c);
      let W = this.fk(); const S = this.at(W, t), L1 = len(sub(K0, S0)), L2 = len(sub(A1, K0)); let d = sub(A0, S), D = len(d);
      if (D > (L1 + L2) * 0.995) D = (L1 + L2) * 0.995;
      const u = norm(d), k = sub(K0, S), bend = norm(sub(k, mul(u, dot(k, u)))), a = (L1 * L1 - L2 * L2 + D * D) / (2 * D), h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
      this.aim(W, t, c, add(add(S, mul(u, a)), mul(bend, h))); this.aim(this.fk(), c, f, A0); put(2, f);
    }
  }

  /**
   * Knees no further apart than people have them when they bend down: each leg swung about the line from its hip to its ankle, so that
   * the feet and hips stay where they are. The man filmed picking something up squats with his knees flung three quarters of a metre
   * apart, and a skirt is then stretched wide over them (Dave, 24 Dec: "when bending down few people spread their knees as far as a
   * metre. A more realistic figure would be 30cm"). apart: from the middle of one knee to the middle of the other (m), eased into from
   * `from`; legs nearly straight (walking) are left as they are.
   */
  kneesIn(apart = 0.3, from = 0.22) {
    const b = this.b; let W = this.fk(); if (['L', 'R'].some((s) => b[`${s}Thigh`] < 0 || b[`${s}Calf`] < 0 || b[`${s}Foot`] < 0)) return;
    const l = sub(this.at(W, b.LThigh), this.at(W, b.RThigh)), left = norm([l[0], 0, l[2]]), ahead = [-left[2], 0, left[0]];
    // each knee: on a circle about the line from hip to ankle, `a` round it from straight ahead (outwards positive)
    const legs = ['L', 'R'].map((s) => {
      const S = this.at(W, b[`${s}Thigh`]), K = this.at(W, b[`${s}Calf`]), u = norm(sub(this.at(W, b[`${s}Foot`]), S)), k = sub(K, S), c = mul(u, dot(k, u)), h = sub(k, c), way = s === 'L' ? 1 : -1;
      const f = norm(sub(ahead, mul(u, dot(ahead, u)))), g = [f[1] * u[2] - f[2] * u[1], f[2] * u[0] - f[0] * u[2], f[0] * u[1] - f[1] * u[0]], out = mul(g, Math.sign(dot(g, left)) * way), r = len(h), e = Math.max(0, Math.min(1, (r - 0.06) / 0.12));
      return { s, u, way, a: Math.atan2(dot(h, out), dot(h, f)), e: e * e * (3 - 2 * e), sign: Math.sign(dot(g, left)) * way, x: (a) => way * (dot(S, left) + dot(c, left) + r * (Math.cos(a) * dot(f, left) + Math.sin(a) * dot(out, left))) };
    });
    const wide = (q) => legs.reduce((t, g) => t + g.x(g.a > 0 ? g.a * q : g.a), 0), now = wide(1); if (now <= from) return;
    const want = from + (apart - from) * Math.tanh((now - from) / (apart - from)); let lo = 0, hi = 1; for (let n = 0; n < 14; n++) { const q = (lo + hi) / 2; if (wide(q) > want) hi = q; else lo = q; }
    for (const g of legs) {
      const turn = g.a > 0 ? g.a * (hi - 1) * g.e * g.sign : 0; if (Math.abs(turn) < 1e-4) continue;
      const foot = b[`${g.s}Foot`], q0 = qmul(this.Mq, qfromMat(W, foot * 16));
      this.turn(W, b[`${g.s}Thigh`], qaxis(g.u, -turn)); W = this.fk();
      this.turn(W, foot, qmul(q0, qconj(qmul(this.Mq, qfromMat(W, foot * 16))))); W = this.fk();
    }
  }

  /**
   * Standing: each ankle toward a point (display frame) with the foot turned to a heading, with weight w
   * (turning on the spot: js/avatar.js). targets { L, R }: { p: [x, y, z], yaw (0 = +z), toeUp (radians,
   * the toes lifted: pivoting on the heel) }. The knee bends the way the foot points.
   */
  legsTo(targets, w = 1) {
    if (w <= 0) return;
    const b = this.b;
    let W = this.fk();
    for (const s of ['L', 'R']) {
      const t = targets[s];
      if (!t || b[`${s}Thigh`] < 0 || b[`${s}Calf`] < 0 || b[`${s}Foot`] < 0) continue;
      const S = this.at(W, b[`${s}Thigh`]), K = this.at(W, b[`${s}Calf`]), A = this.at(W, b[`${s}Foot`]);
      const L1 = len(sub(K, S)), L2 = len(sub(A, K));
      let T = add(A, mul(sub(t.p, A), w)), d = sub(T, S), D = len(d);
      if (D > (L1 + L2) * 0.995) { T = add(S, mul(norm(d), (L1 + L2) * 0.995)); d = sub(T, S); D = len(d); }
      const pole = norm([Math.sin(t.yaw) * w, 0, 1 - w + Math.cos(t.yaw) * w]);
      const u = norm(d), bend = norm(sub(pole, mul(u, dot(pole, u))));
      const a = (L1 * L1 - L2 * L2 + D * D) / (2 * D), h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
      this.aim(W, b[`${s}Thigh`], b[`${s}Calf`], add(add(S, mul(u, a)), mul(bend, h)));
      W = this.fk();
      const K2 = this.at(W, b[`${s}Calf`]);
      this.aim(W, b[`${s}Calf`], b[`${s}Foot`], add(K2, mul(norm(sub(T, K2)), L2)));
      W = this.fk();
      if (b[`${s}Toe0`] >= 0) {
        const a2 = this.at(W, b[`${s}Foot`]), v = sub(this.at(W, b[`${s}Toe0`]), a2), L3 = len(v) || 1e-6;
        const cy = Math.atan2(v[0], v[2]), ny = cy + Math.atan2(Math.sin(t.yaw - cy), Math.cos(t.yaw - cy)) * w;
        const pitch = Math.asin(Math.max(-1, Math.min(1, v[1] / L3))) + (t.toeUp || 0) * w, hz = Math.cos(pitch);
        this.aim(W, b[`${s}Foot`], b[`${s}Toe0`], add(a2, mul([Math.sin(ny) * hz, Math.sin(pitch), Math.cos(ny) * hz], L3)));
        W = this.fk();
      }
    }
  }

  /**
   * A wave of the right hand, with weight w (Dave, 6 Dec: a tap on someone): the upper arm out to the
   * side and a little up and forward, the forearm up, swaying from the elbow (phase: radians).
   */
  wave(w, phase) {
    const b = this.b;
    if (w <= 0 || b.RUpperArm < 0 || b.RForearm < 0 || b.RHand < 0) return;
    let W = this.fk();
    const S = this.at(W, b.RUpperArm), E = this.at(W, b.RForearm), H = this.at(W, b.RHand);
    const L1 = len(sub(E, S)), L2 = len(sub(H, E)), side = Math.sign(S[0]) || -1;
    this.aim(W, b.RUpperArm, b.RForearm, add(S, mul(norm([side * 0.8, -0.05, 0.45]), L1)), w);
    W = this.fk();
    const E2 = this.at(W, b.RForearm), a = 0.38 * Math.sin(phase);
    this.aim(W, b.RForearm, b.RHand, add(E2, mul(norm([side * (0.12 + Math.sin(a)), Math.cos(a), 0.2]), L2)), w);
  }

  /**
   * Close a hand (L or R) round something held, with weight w: the four fingers curled at each joint about
   * the line of the knuckles, the thumb in over them (Dave, 14 Dec: the taper's foot "should be hidden in the
   * avatar's hand"). The curl's way is the one that brings the fingertips toward the palm, found from the
   * thumb, which sits on the palm's side.
   */
  grip(s, w = 1) {
    if (w <= 0) return;
    const bones = this.av.mesh.skeleton.bones;
    const F = (this.fingers ||= {})[s] ??= (() => {
      const find = (n) => bones.findIndex((b) => b.name.endsWith(`${s} ${n}`));
      return { f: [1, 2, 3, 4].map((n) => [`Finger${n}`, `Finger${n}1`, `Finger${n}2`].map(find)), t: ['Finger0', 'Finger01', 'Finger02'].map(find), h: this.b[`${s}Hand`] };
    })();
    if (F.h < 0 || F.f.some((c) => c[0] < 0)) return;
    let W = this.fk();
    const k1 = this.at(W, F.f[0][0]), k4 = this.at(W, F.f[3][0]), h = this.at(W, F.h), mid = this.at(W, F.f[1][0]);
    let ax = norm(sub(k1, k4));
    // the palm's side: the thumb's base is off the line of the hand toward it
    const along = norm(sub(mid, h)), th = F.t[0] >= 0 ? sub(this.at(W, F.t[0]), h) : null;
    if (th) {
      const n = [along[1] * ax[2] - along[2] * ax[1], along[2] * ax[0] - along[0] * ax[2], along[0] * ax[1] - along[1] * ax[0]];
      const palm = th[0] * n[0] + th[1] * n[1] + th[2] * n[2];   // (a curl about ax by +a moves the tips along -n)
      if (palm > 0) ax = mul(ax, -1);
    }
    const curl = [1.15, 1.5, 0.95];
    for (let j = 0; j < 3; j++) {
      for (const c of F.f) if (c[j] >= 0) this.turn(W, c[j], qaxis(ax, curl[j] * w));
      W = this.fk();
    }
    // the thumb: in across the fingers, a little
    if (F.t[1] >= 0) { this.turn(W, F.t[1], qaxis(ax, 0.5 * w)); W = this.fk(); }
    if (F.t[2] >= 0) this.turn(W, F.t[2], qaxis(ax, 0.6 * w));
  }

  /** Half a finger's thickness (m; f 0: the thumb's), from its bones to its skin, measured on the figure's mesh about its last two bones; base: about the middle of its first, which is fleshier. */
  fingerThick(s, f, base = false) {
    const key = `${s}${f}${base}`, had = (this.thicks ||= {})[key]; if (had) return had; const c = this.fingerChain(s, f), m = this.av.mesh, B = m.skeleton.bones, out = []; if (!c) return 0.009;
    const at = (i) => { const M = B[i].boneInverse; return apply3(inv3(M), [M[12], M[13], M[14]]).map((v) => -v); }, O = c.bones.map(at), u = [norm(sub(O[2], O[1])), norm(sub(O[2], O[1]))], real = len(sub(this.at(this.fk(), c.bones[2]), this.at(this.fk(), c.bones[1]))) / (len(sub(O[2], O[1])) || 1);
    for (let v = 0; v < m.V; v++) { let b = 0, bb = -1; for (let k = 0; k < 4; k++) { const w = (m.weights[v] >>> (8 * k)) & 255; if (w > b) { b = w; bb = (m.boneIdx[v] >>> (8 * k)) & 255; } } if (base) { if (bb !== c.bones[0]) continue; const L = sub(O[1], O[0]), l = len(L), d = mul(L, 1 / l), q = sub([m.position[3 * v], m.position[3 * v + 1], m.position[3 * v + 2]], O[0]), a = dot(q, d); if (a > 0.3 * l && a < 0.8 * l) out.push(len(sub(q, mul(d, a))) * real); continue; }
      const j = bb === c.bones[1] ? 0 : bb === c.bones[2] ? 1 : -1; if (j < 0) continue; const p = sub([m.position[3 * v], m.position[3 * v + 1], m.position[3 * v + 2]], O[j + 1]); out.push(len(sub(p, mul(u[j], dot(p, u[j])))) * real); }
    out.sort((a, b) => a - b); return (this.thicks[key] = Math.max(0.006, Math.min(0.016, out[Math.floor(out.length * 0.92)] ?? 0.009)));
  }
  /**
   * Where a bar of radius r lies in a hand whose fingers go round it, from the wrist: { a: along the hand, p: out from its bones on the palm's side } (m). In the crook of the
   * fingers, bent half forward at the knuckles, so that there is finger enough beyond it to go round: measured on the figure's own hand.
   */
  barSeat(s, r) {
    const key = `${s}${r}`, had = (this.seats ||= {})[key]; if (had) return had;
    const W = this.fk(), A = this.handAxes(s, W), H = this.at(W, this.b[`${s}Hand`]); if (!A) return null;
    const C = [1, 2, 3, 4].map((f) => this.fingerChain(s, f)); if (C.some((c) => !c)) return null;
    let a = 0, p = 0, l = 0; for (const c of C) { const K = sub(this.at(W, c.bones[0]), H); a += dot(K, A.along) / 4; p += dot(K, A.palm) / 4; l += len(sub(this.at(W, c.bones[1]), this.at(W, c.bones[0]))) / 4; }
    const R = r + (this.fingerThick(s, 1, true) + this.fingerThick(s, 2, true)) / 2, bend = 0.95, on = l - 0.013; return (this.seats[key] = { a: a + Math.cos(bend) * on - Math.sin(bend) * R, p: p + Math.sin(bend) * on + Math.cos(bend) * R });
  }
  /**
   * The four fingers wrapped round a bar (a handle) of radius r through P along `axis`, touching it and never in it: each of a finger's bones lies along the round of the bar,
   * from joint to joint (Dave, 29 Dec: "all of the 4 fingers should wrap around the handle without disappearing fully or partly into the handle"). w: how far closed, from as they are.
   */
  wrapBar(s, P, axis, r, w = 1) {
    if (w <= 0) return; let W = this.fk(); const A = this.handAxes(s, W), X = this.holdAxis(s, W); if (!A || !X) return; const N = X.axis, k = dot(axis, N); if (Math.abs(k) < 0.3) return;
    for (let f = 1; f <= 4; f++) {
      const c = this.fingerChain(s, f); if (!c) continue; const J = this.at(W, c.bones[0]), J1 = this.at(W, c.bones[1]), J2 = this.at(W, c.bones[2]), T = this.fingerTip(s, f, W), L = [len(sub(J1, J)), len(sub(J2, J1))], R = r / Math.abs(k) + this.fingerThick(s, f), R0 = r / Math.abs(k) + this.fingerThick(s, f, true);
      // (in the finger's own plane, square to the hand: x along the hand, y out of the palm; the bar crosses it at C)
      const C = add(P, mul(axis, dot(sub(J, P), N) / k)), v = sub(C, J), c2 = [dot(v, A.along), dot(v, A.palm)]; let q = [0, 0];
      for (let j = 0; j < 3; j++) {
        const d = [c2[0] - q[0], c2[1] - q[1]], D = Math.hypot(...d), t = Math.atan2(d[1], d[0]) - Math.asin(Math.min(1, (j ? R : R0) / Math.max(D, 1e-6))), u = [Math.cos(t), Math.sin(t)], to = add(mul(A.along, u[0]), mul(A.palm, u[1]));
        if (j < 2) q = [q[0] + u[0] * L[j], q[1] + u[1] * L[j]];
        const from = norm(j === 0 ? sub(J1, J) : j === 1 ? sub(J2, J1) : sub(T, J2)); (this.wrapTo ||= [])[j] = { from, to };
      }
      // (each bone turned from the way it points now, as the ones before it have left it, to the way it should)
      for (let j = 0; j < 3; j++) { const o = this.at(W, c.bones[j]), e = j === 2 ? this.fingerTip(s, f, W) : this.at(W, c.bones[j + 1]), now = norm(sub(e, o)), to = w >= 1 ? this.wrapTo[j].to : norm(add(mul(this.wrapTo[j].from, 1 - w), mul(this.wrapTo[j].to, w))); this.turn(W, c.bones[j], qfromto(now, to, 1)); W = this.fkUnder(c.bones[j]); }
    }
  }

  /** How thick a hand is from its bones to its palm: { heel, knuckles } (m), measured on the figure's own. */
  palmThick(s) {
    const had = (this.palms ||= {})[s]; if (had) return had; const m = this.av.mesh, B = m.skeleton.bones, h = this.b[`${s}Hand`], find = (n) => B.findIndex((b) => b.name.endsWith(`${s} ${n}`));
    const at = (i) => { const M = B[i].boneInverse; return apply3(inv3(M), [M[12], M[13], M[14]]).map((v) => -v); }, H = at(h), along = sub(at(find('Finger2')), H), l = len(along), u = mul(along, 1 / l), across = sub(at(find('Finger1')), at(find('Finger4'))); let p = norm(cross(u, across)); if (dot(sub(at(find('Finger0')), H), p) < 0) p = mul(p, -1);
    const heel = [], knuckles = []; for (let v = 0; v < m.V; v++) {
      let b = 0, bb = -1; for (let k = 0; k < 4; k++) { const w = (m.weights[v] >>> (8 * k)) & 255; if (w > b) { b = w; bb = (m.boneIdx[v] >>> (8 * k)) & 255; } } if (bb !== h) continue;
      const q = sub([m.position[3 * v], m.position[3 * v + 1], m.position[3 * v + 2]], H), a = dot(q, u) / l, d = dot(q, p); if (d > 0) (a > 0.1 && a < 0.5 ? heel : a > 0.65 && a < 1.1 ? knuckles : []).push(d);
    }
    const most = (a, or) => (a.length ? Math.max(0.008, Math.min(0.04, a.sort((x, y) => x - y)[Math.floor(a.length * 0.85)])) : or); return (this.palms[s] = { heel: most(heel, 0.024), knuckles: most(knuckles, 0.016), l });
  }

  /** A hand laid on its own side's thigh where it is nearest, palm down on what is there, its heel, its knuckles and each finger; top(x, z): how high that is (m, the figure's own frame), or null. */
  handOnLap(s, top, w = 1) {
    let W = this.fk(); const b = this.b, H = this.at(W, b[`${s}Thigh`]), v = sub(this.at(W, b[`${s}Calf`]), H), A = this.handAxes(s, W); if (!A || w <= 0) return;
    const GIVE = 0.003, l = Math.hypot(v[0], v[2]), u = [v[0] / l, 0, v[2] / l], out = [u[2], 0, -u[0]], T = this.palmThick(s), P = add(this.at(W, b[`${s}Hand`]), mul(A.along, 0.06)), q = sub(P, H);   // (GIVE: flesh and cloth give a little)
    const c = add(add(H, mul(u, Math.max(0.35, Math.min(0.72, dot(q, u) / l)) * l)), mul(out, Math.max(-0.04, Math.min(0.04, dot(q, out)))));
    let along = norm([A.along[0], 0, A.along[2]]); if (dot(along, u) < 0.75) along = norm(add(along, mul(u, 0.8)));   // (toward the knee, more than across)
    const side = [along[2], 0, -along[0]], on = (a, x) => top(c[0] + along[0] * a + side[0] * x, c[2] + along[2] * a + side[2] * x), high = (a) => { const y = [-0.02, 0, 0.02].map((x) => on(a, x)).filter((n) => n != null); return y.length ? (Math.max(...y) + y.reduce((n, k) => n + k, 0) / y.length) / 2 : null; };
    const back = 0.06 - T.l * 0.3, fore = T.l * 0.9 - 0.06, y0 = high(-back), y1 = high(fore), ym = high((fore - back) / 2); if (y0 == null || y1 == null) return;
    // (the line of its bones over the two; higher if the lap rises between them. Tilted to the side as the lap is)
    const h0 = y0 + T.heel - GIVE, h1 = y1 + T.knuckles - GIVE, slope = Math.max(-0.6, Math.min(0.6, (h1 - h0) / (back + fore))), lift = ym == null ? 0 : Math.max(0, ym + (T.heel + T.knuckles) / 2 - GIVE - 0.004 - (h0 + h1) / 2);
    const l0 = on(0, -0.03), l1 = on(0, 0.03), roll = l0 == null || l1 == null ? 0 : Math.max(-0.35, Math.min(0.35, (l1 - l0) / 0.06)), dir = norm([along[0], slope, along[2]]), palm = norm(mul(cross(dir, norm([side[0], roll, side[2]])), 1)), down = palm[1] < 0 ? palm : mul(palm, -1);
    const wrist = [c[0] - along[0] * 0.06, h0 + lift - slope * (0.06 - back), c[2] - along[2] * 0.06]; this.shiftHand(s, mul(sub(wrist, this.at(W, b[`${s}Hand`])), w)); this.orientHand(s, dir, down, w);
    for (let f = 0; f < 5; f++) {
      const g = this.fingerChain(s, f); if (!g) continue; W = this.fk(); const r = this.fingerThick(s, f);
      for (let j = 0; j < 3; j++) {
        const o = this.at(W, g.bones[j]), e = j === 2 ? this.fingerTip(s, f, W) : this.at(W, g.bones[j + 1]), L = len(sub(e, o)), d = norm(sub(e, o)), y = top(e[0], e[2]), k = y == null ? -0.2 : Math.max(-0.7, Math.min(0.5, (y + r - GIVE - o[1]) / L)), flat = norm([d[0], 0, d[2]]);
        this.turn(W, g.bones[j], qfromto(d, [flat[0] * Math.sqrt(1 - k * k), k, flat[2] * Math.sqrt(1 - k * k)], w)); W = this.fkUnder(g.bones[j]);
      }
    }
  }

  /** The thumb beside a flat hand, in its plane: it would stand out from the palm into what the hand is pressed to. After openHand. */
  flatThumb(s, w = 1) {
    const c = this.fingerChain(s, 0); if (!c || w <= 0) return; let W = this.fk(); const A = this.handAxes(s, W); if (!A) return;
    for (let j = 0; j < 3; j++) { const o = this.at(W, c.bones[j]), e = j === 2 ? this.fingerTip(s, 0, W) : this.at(W, c.bones[j + 1]), d = norm(sub(e, o)), over = dot(d, A.palm); if (over > -0.1) { this.turn(W, c.bones[j], qfromto(d, norm(sub(d, mul(A.palm, over + 0.1))), w)); W = this.fkUnder(c.bones[j]); } }
  }

  /** The thumb round the same bar the other way, above the first finger, touching the bar and never in it. After wrapBar. */
  thumbRound(s, P, axis, r, w = 1) {
    const c = this.fingerChain(s, 0), i1 = this.fingerChain(s, 1); if (!c || !i1 || w <= 0) return; let W = this.fk(); const A = this.handAxes(s, W), X = this.holdAxis(s, W); if (!A || !X) return; const N = X.axis, k = dot(axis, N); if (Math.abs(k) < 0.3) return;
    const R = r + this.fingerThick(s, 0), high = dot(sub(this.at(W, i1.bones[1]), P), N) + this.fingerThick(s, 1) + this.fingerThick(s, 0);
    for (let j = 0; j < 3; j++) {
      const o = this.at(W, c.bones[j]), e = j === 2 ? this.fingerTip(s, 0, W) : this.at(W, c.bones[j + 1]), L = len(sub(e, o)), h = dot(sub(o, P), N), up = Math.max(-0.6, Math.min(0.6, (high - h) / L)), v = sub(add(P, mul(axis, h / k)), o), d = [dot(v, A.along), dot(v, A.palm)], D = Math.hypot(...d);
      const t = Math.atan2(d[1], d[0]) + Math.asin(Math.min(1, R / Math.max(D, 1e-6))), flat = Math.sqrt(1 - up * up), to = add(add(mul(A.along, Math.cos(t) * flat), mul(A.palm, Math.sin(t) * flat)), mul(N, up));
      this.turn(W, c.bones[j], qfromto(norm(sub(e, o)), to, w)); W = this.fkUnder(c.bones[j]);
    }
  }

  /** The thumb of a closed hand laid over the first finger's knuckle, from above: as one holds a mug by its handle (Dave, 26 Dec: "the thumb should be curled around their knuckles"). After grip. */
  thumbOver(s, w = 1) {
    const bones = this.av.mesh.skeleton.bones, J = (this.thumbJoints ||= {})[s] ??= ['Finger0', 'Finger01', 'Finger02', 'Finger11', 'Finger12'].map((n) => bones.findIndex((b) => b.name.endsWith(`${s} ${n}`)));
    if (w <= 0 || J.some((i) => i < 0)) return;
    const h = this.holdAxis(s); if (!h) return; const up = (P, d) => add(P, mul(h.axis, d));
    let W = this.fk(); const k = this.at(W, J[3]), m = mul(add(k, this.at(W, J[4])), 0.5);
    this.aim(W, J[0], J[1], up(m, 0.03), w * 0.6); W = this.fk();
    this.aim(W, J[1], J[2], up(m, 0.016), w); W = this.fk();
    // (the last joint has no bone after it: turned as far as the one before it still lacks to the knuckle)
    const a = this.at(W, J[1]), b = this.at(W, J[2]), d = norm(sub(b, a)), to = norm(sub(up(k, 0.004), b)); this.turn(W, J[2], qfromto(d, to, 0.8 * w));
  }

  /** A hand's fingers put as the figure was made, nearly straight, whatever a recording had them doing: where grip and spread begin in the pose tool. */
  openHand(s, w = 1) { const B = this.av.mesh.skeleton.bones, q = this.av.pose.quat; for (const i of (this.fingerBones ||= {})[s] ??= B.flatMap((b, i) => (b.name.includes(`${s} Finger`) ? [i] : []))) { if (w >= 1) { q.set(B[i].restQuat, i * 4); continue; } const a = q.subarray(i * 4, i * 4 + 4), r = B[i].restQuat, k = a[0] * r[0] + a[1] * r[1] + a[2] * r[2] + a[3] * r[3] < 0 ? -w : w, m = [0, 1, 2, 3].map((j) => a[j] * (1 - w) + r[j] * k), l = Math.hypot(...m); a.set(m.map((v) => v / l)); } }
  /** The fingers of a hand spread, deg degrees from each to the next, the middle one staying (as the pose tool's "spread the fingers"). After grip. */
  spread(s, deg) {
    if (!deg) return; const B = this.av.mesh.skeleton.bones, find = (n) => B.findIndex((b) => b.name.endsWith(`${s} ${n}`));
    const F = (this.fanBones ||= {})[s] ??= [1, 2, 3, 4].map((f) => [find(`Finger${f}`), find(`Finger${f}1`)]); if (F.some((f) => f[0] < 0 || f[1] < 0)) return;
    const W = this.fk(), k = sub(this.at(W, F[0][0]), this.at(W, F[3][0]));
    F.forEach(([i, j], f) => { const by = deg * (1 - f), n = cross(sub(this.at(W, j), this.at(W, i)), k); if (by && Math.hypot(...n) > 1e-9) this.turn(W, i, qaxis(norm(n), by * Math.PI / 180)); });
  }
  /**
   * The hand (L or R) as it was, found from its bones: along (wrist to the middle knuckle) and palm (the way the palm
   * faces: off the line of the knuckles, toward the thumb's side), both in the display frame.
   */
  handAxes(s, W = this.fk()) {
    const bones = this.av.mesh.skeleton.bones, find = (n) => bones.findIndex((b) => b.name.endsWith(`${s} ${n}`));
    const K = (this.knuckles ||= {})[s] ??= { i: find('Finger1'), m: find('Finger2'), p: find('Finger4'), t: find('Finger0') };
    const h = this.b[`${s}Hand`];
    if (h < 0 || K.i < 0 || K.m < 0 || K.p < 0) return null;
    const H = this.at(W, h), along = norm(sub(this.at(W, K.m), H)), across = norm(sub(this.at(W, K.i), this.at(W, K.p)));
    let palm = norm(cross(along, across));
    if (K.t >= 0 && dot(sub(this.at(W, K.t), H), palm) < 0) palm = mul(palm, -1);
    return { along, palm };
  }
  /** What a fist holds (as the pose tool has it): grip, the hollow of the fist, and axis, the line of it out of the thumb's side. */
  holdAxis(s, W = this.fk()) {
    const A = this.handAxes(s, W); if (!A) return null;
    const H = this.at(W, this.b[`${s}Hand`]), t = this.knuckles[s].t, y = norm(cross(A.palm, A.along));
    return { grip: add(add(H, mul(A.along, 0.078)), mul(A.palm, 0.022)), axis: t >= 0 && dot(sub(this.at(W, t), H), y) < 0 ? mul(y, -1) : y };
  }
  /** A hand moved by d (display frame), its elbow kept on the side it is and the hand turned as it was. */
  shiftHand(s, d) {
    const b = this.b; if (b[`${s}UpperArm`] < 0 || b[`${s}Hand`] < 0) return;
    let W = this.fk(); const A = this.handAxes(s, W), S = this.at(W, b[`${s}UpperArm`]), E = this.at(W, b[`${s}Forearm`]), H = this.at(W, b[`${s}Hand`]);
    const L1 = len(sub(E, S)), L2 = len(sub(H, E)), v = sub(add(H, d), S), D = Math.min(len(v), (L1 + L2) * 0.99), u = norm(v), e = sub(E, S);
    const bend = norm(sub(e, mul(u, dot(e, u)))), a = (L1 * L1 - L2 * L2 + D * D) / (2 * D), h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
    this.aim(W, b[`${s}UpperArm`], b[`${s}Forearm`], add(add(S, mul(u, a)), mul(bend, h))); W = this.fk();
    this.aim(W, b[`${s}Forearm`], b[`${s}Hand`], add(S, mul(u, D)));
    if (A) this.orientHand(s, A.along, A.palm);
  }
  /**
   * Turn a hand at the wrist so it points along `along` with its palm facing `palm` (display frame), with weight w
   * (Dave, 14 Dec, holding the taper: "The normal pointing out from the centre of the palm should point horizontally
   * to the left, and the hand swivels down around the horizontal axis in the wrist").
   */
  orientHand(s, along, palm, w = 1) {
    const h = this.b[`${s}Hand`]; if (h < 0 || w <= 0) return;
    let W = this.fk(); const A = this.handAxes(s, W); if (!A) return;
    const q1 = qfromto(A.along, norm(along), 1), p1 = qrot(q1, A.palm);
    const pa = norm(sub(palm, mul(norm(along), dot(palm, norm(along))))), pb = norm(sub(p1, mul(norm(along), dot(p1, norm(along)))));
    const q = qmul(qfromto(pb, pa, 1), q1);
    // (weighted: the same turn, its angle scaled)
    const ang = 2 * Math.acos(Math.max(-1, Math.min(1, q[3]))), sn = Math.sqrt(Math.max(1e-12, 1 - q[3] * q[3]));
    this.turn(W, h, ang > 1e-5 ? qaxis([q[0] / sn, q[1] / sn, q[2] / sn], ang * w) : [0, 0, 0, 1]);
  }

  /** Turn the upper body about the vertical by a (radians; + brings the right shoulder forward), and lean it on by b. */
  twist(a, b = 0) {
    const bn = this.b, s1 = this.av.mesh.skeleton.bones.findIndex((x) => x.name.endsWith('Spine1')), s2 = bn.spine2;
    if (s2 < 0) return;
    let W = this.fk();
    if (s1 >= 0) { this.turn(W, s1, qaxis([0, 1, 0], a * 0.45)); W = this.fk(); }
    this.turn(W, s2, qaxis([0, 1, 0], s1 >= 0 ? a * 0.55 : a));
    if (b) this.lean(b);
  }

  /**
   * A finger's chain (L or R; f 0 the thumb, 1 the first finger … 4 the little finger): its three bones, base first, and
   * where its tip is in the last bone's own frame. The skeleton has no bones at the tips: the tip is measured on the
   * mesh, in the bind pose, as the middle of the vertices furthest out along the last bone (those it moves most).
   */
  fingerChain(s, f) {
    const C = ((this.chains ||= {})[s] ||= {});
    if (C[f] !== undefined) return C[f];
    const m = this.av.mesh, bones = m.skeleton.bones, find = (n) => bones.findIndex((b) => b.name.endsWith(`${s} ${n}`));
    const chain = [`Finger${f}`, `Finger${f}1`, `Finger${f}2`].map(find);
    if (chain.some((i) => i < 0)) return (C[f] = null);
    const jointBind = (i) => { const B = bones[i].boneInverse; return apply3(inv3(B), [B[12], B[13], B[14]]).map((v) => -v); };
    const last = chain[2], o = jointBind(last), u = norm(sub(o, jointBind(chain[1])));
    const pts = [];
    for (let v = 0; v < m.V; v++) {
      const w = m.weights[v], bi = m.boneIdx[v];
      let best = 0, bb = -1;
      for (let k = 0; k < 4; k++) { const wk = (w >> (8 * k)) & 255; if (wk > best) { best = wk; bb = (bi >> (8 * k)) & 255; } }
      if (bb !== last) continue;
      const p = [m.position[3 * v], m.position[3 * v + 1], m.position[3 * v + 2]];
      pts.push([dot(sub(p, o), u), p]);
    }
    if (!pts.length) return (C[f] = null);
    pts.sort((a, b) => b[0] - a[0]);
    const top = pts.slice(0, Math.max(1, Math.ceil(pts.length * 0.08)));
    const tip = top.reduce((a, [, p]) => add(a, mul(p, 1 / top.length)), [0, 0, 0]);
    const B = bones[last].boneInverse, local = add(apply3([B[0], B[1], B[2], B[4], B[5], B[6], B[8], B[9], B[10]], tip), [B[12], B[13], B[14]]);
    return (C[f] = { bones: chain, local });
  }
  /** Where a fingertip (or the thumb's: f 0) is, in the display frame. */
  fingerTip(s, f, W = this.fk()) {
    const c = this.fingerChain(s, f); if (!c) return null;
    const i = c.bones[2], l = c.local, o = i * 16;
    const a = [0, 1, 2].map((r) => W[o + r] * l[0] + W[o + 4 + r] * l[1] + W[o + 8 + r] * l[2] + W[o + 12 + r]);
    const M = this.M;
    return [0, 1, 2].map((r) => M[r] * a[0] + M[4 + r] * a[1] + M[8 + r] * a[2] + M[12 + r]);
  }
  /**
   * Bring a fingertip (f 0: the thumb's) to a point (display frame), with weight w: each joint of the finger turned in
   * turn, tip-most first, toward the point (cyclic coordinate descent), a few rounds. The thumb's base turns most
   * (it swings across the palm), a finger's base and middle joints most (they curl).
   */
  fingerTo(s, f, target, w = 1, rounds = 8) {
    const c = this.fingerChain(s, f); if (!c || w <= 0) return;
    const share = f === 0 ? [1, 0.8, 0.6] : [0.9, 1, 0.7];
    let W = this.fk();
    for (let r = 0; r < rounds; r++) {
      for (let j = 2; j >= 0; j--) {
        const tip = this.fingerTip(s, f, W), o = this.at(W, c.bones[j]);
        const a = sub(tip, o), b = sub(target, o);
        if (len(a) < 1e-5 || len(b) < 1e-5) continue;
        this.turn(W, c.bones[j], qfromto(norm(a), norm(b), share[j] * w));
        W = this.fkUnder(c.bones[j]);
      }
      if (len(sub(this.fingerTip(s, f, W), target)) < 0.002) break;
    }
  }
  /**
   * The thumb's tip pressed onto something held in the closed hand, just beyond the first finger's last joint (Dave,
   * 15 Dec, holding the taper: "the fingers curl around the shaft, and the thumb pressed down on it, just above the 1st
   * joint from the tip of the first finger"). axis: the held thing's direction out of the top of the fist (display
   * frame) and a point on its axis (at); beyond: how far past that joint along it (m); out: how far the middle of the
   * thumb's tip is from the axis (m: the thing's radius and the pad's half thickness, ~8 mm; less for a firmer press),
   * on the side the joint is. Call after grip.
   */
  thumbOnFinger(s, at, axis, beyond = 0.015, out = 0.014, w = 1) {
    const ix = this.fingerChain(s, 1); if (!ix || w <= 0) return;
    const W = this.fk(), dip = this.at(W, ix.bones[2]), u = norm(axis);
    const rel = sub(dip, at), h = dot(rel, u), side = norm(sub(rel, mul(u, h)));
    this.fingerTo(s, 0, add(add(at, mul(u, h + beyond)), mul(side, out)), w);
  }
  /**
   * A pinch: the tips of the thumb and the first finger brought together round something `size` across (m; 0: tip to
   * tip), with weight w, at the point between where they are now (the first finger curled a little toward it first).
   * Returns that point (display frame), where a pinched thing goes.
   */
  pinch(s, size = 0, w = 1) {
    const ix = this.fingerChain(s, 1), th = this.fingerChain(s, 0); if (!ix || !th || w <= 0) return null;
    let W = this.fk();
    const pad = 0.008;                                   // (a tip's half thickness: the tips' middles are inside the fingers)
    // (the meeting point moved each round to the middle of where the tips got to: a point both can reach)
    let P = null, d = null;
    for (let k = 0; k < 6; k++) {
      const I = this.fingerTip(s, 1, W), T = this.fingerTip(s, 0, W);
      P = add(mul(I, 0.5), mul(T, 0.5)); d = len(sub(T, I)) > 1e-4 ? norm(sub(T, I)) : d || [1, 0, 0];
      const h = size / 2 + pad;
      this.fingerTo(s, 1, sub(P, mul(d, h)), w, 4); W = this.fk();
      this.fingerTo(s, 0, add(P, mul(d, h)), w, 6); W = this.fk();
    }
    return add(mul(this.fingerTip(s, 1, W), 0.5), mul(this.fingerTip(s, 0, W), 0.5));
  }

  /** Bend the whole back forward by a (radians), shared among its three bones, the head kept up by most of it (a long reach
   * over a table, seated: a chess move to the far ranks); s: the hand reaching, its shoulder led forward too, the head and
   * the hand kept turned as they were. */
  /** (to: [x, z], a unit vector: leaning that way, not straight ahead; js/ascript/passing.js) */
  bend(a, s = null, to = [0, 1]) {
    if (!a) return; const B = this.av.mesh.skeleton.bones, hand = s && this.handAxes(s);
    for (const n of ['Spine', 'Spine1', 'Spine2']) { const i = B.findIndex((x) => x.name.endsWith(n)); if (i >= 0) this.turn(this.fk(), i, qaxis([to[1], 0, -to[0]], a / 3)); }
    const t = s ? (s === 'R' ? 0.6 : -0.6) * a * (to[0] ? Math.max(-0.3, Math.min(1.3, to[1] + (s === 'R' ? 1 : -1) * to[0])) : 1) : 0; if (t) this.twist(t);
    if (this.b.head >= 0) { this.turn(this.fk(), this.b.head, qaxis([to[1], 0, -to[0]], -a * 0.6)); if (t) this.turn(this.fk(), this.b.head, qaxis([0, 1, 0], -t * 0.8)); }
    if (hand) this.orientHand(s, hand.along, hand.palm);
  }
  /** Between the last joints of the thumb and first finger: where a chess piece is held (as the pose tool has it). */
  pinchAt(s, W = this.fk()) {
    const P = (this.pinchBones ||= {})[s] ??= ['Finger02', 'Finger12'].map((n) => this.av.mesh.skeleton.bones.findIndex((b) => b.name.endsWith(`${s} ${n}`)));
    return P[0] < 0 || P[1] < 0 ? null : mul(add(this.at(W, P[0]), this.at(W, P[1])), 0.5);
  }
  /** The head turned from wherever it is so that the face is toward P (display frame), w of the way, the neck taking two fifths; 65 degrees at most. */
  faceTo(P, w = 1) {
    if (w <= 0) return; const b = this.b, W = this.fk(), f = this.faceDir(W), d = norm(sub(P, this.facePoint(W))), a = Math.acos(Math.max(-1, Math.min(1, dot(f, d)))), k = w * Math.min(1, 1.13 / Math.max(a, 1e-3));
    if (b.neck >= 0) this.turn(W, b.neck, qfromto(f, d, k * 0.4)); const W2 = this.fk(), f2 = this.faceDir(W2);
    this.turn(W2, b.head, qfromto(f2, norm(add(mul(f, 1 - k), mul(d, k))), 1));
  }
  /**
   * How the arm holds something by its handle with the wrist nearly straight (Dave, 28 Dec: "the angle of the hand relative to the wrist looks wrong. My own hands can only
   * rotate plus or minus 40 degrees"): the wrist at T, the hand pointing along A, its palm facing M. The elbow can swing round the line from the shoulder to the wrist: of all the
   * ways it can go, the one that leaves the wrist and the forearm's turn (90 degrees either way at the very most) the least to do, the elbow where a shoulder lets it go
   * (not up behind the back), and hanging where nothing else matters. { pole (that way), f (the forearm), off (what the wrist bends, radians; more than any where the arm does not reach), roll }.
   */
  armFor(s, T, A, M, W = this.fk()) {
    const b = this.b, S = this.at(W, b[`${s}UpperArm`]), E = this.at(W, b[`${s}Forearm`]), H = this.at(W, b[`${s}Hand`]), L1 = len(sub(E, S)), L2 = len(sub(H, E)), side = s === 'R' ? -1 : 1;
    const d = sub(T, S), D0 = len(d), D = Math.max(Math.abs(L1 - L2) + 0.01, Math.min(D0, (L1 + L2) * 0.97)), u = norm(d), a = (L1 * L1 - L2 * L2 + D * D) / (2 * D), h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
    const hang = [side * 0.7, -1, -0.2], x = norm(sub(hang, mul(u, dot(hang, u)))), y = cross(u, x), over = (v, m) => Math.max(0, v - m) ** 2;
    // (and clear of what the body keeps out of: people by them, a table; the hand itself is where it must be)
    const near = (E1) => { if (!this.solids?.length) return 0; let sum = 0; for (const [P, Q, u] of [[S, E1, 0.5], [S, E1, 0.75], [S, E1, 1], [E1, T, 0.25], [E1, T, 0.5], [E1, T, 0.75]]) { const p = add(P, mul(sub(Q, P), u)); let most = -1; for (const f of this.solids) most = Math.max(most, f(p)); sum += Math.max(0, most + 0.055) ** 2; } return 60 * sum; };
    const way = (t) => {
      const pole = add(mul(x, Math.cos(t)), mul(y, Math.sin(t))), e = mul(add(mul(u, a), mul(pole, h)), 1 / L1), f = norm(sub(mul(u, D), mul(e, L1))), off = Math.acos(Math.max(-1, Math.min(1, dot(f, A))));
      // (the forearm's turn: from the palm facing in, as the elbow bends, to where it faces with the wrist straightened)
      const n = cross(e, f), q = qfromto(A, f, 1), P = qrot(q, M), l = len(n), roll = l < 0.05 ? 0 : -side * Math.atan2(dot(cross(mul(n, side / l), P), f), dot(mul(n, side / l), P));
      const cost = 0.3 * off * off + 4 * over(off, 0.5) + 0.05 * roll * roll + 1.5 * over(Math.abs(roll), 1) + 8 * over(-e[2], 0.15 + 0.6 * Math.max(0, -e[1])) + 4 * over(-side * e[0], 0.15) + 0.25 * (1 - Math.cos(t)) + near(add(S, mul(e, L1)));
      return { pole, f, off: off + Math.max(0, D0 - D) * 8, roll, cost };
    };
    let best = null, at = 0; for (let k = -11; k <= 12; k++) { const o = way((k * Math.PI) / 12); if (!best || o.cost < best.cost) { best = o; at = (k * Math.PI) / 12; } }
    for (let w = Math.PI / 24; w > 0.01; w /= 2) for (const t of [at - w, at + w]) { const o = way(t); if (o.cost < best.cost) { best = o; at = t; } }
    return best;
  }
  /** A hand on its way past the edge of a table goes over it: raised by as much as it and the forearm are in, eased; k: how much of that, on: is it on its way (else no more than what is left of it). */
  overEdge(s, dt = 1 / 60, k = 1, on = true) {
    const b = this.b, st = ((this.handUp ||= {})[s] ||= { h: 0 }), W = this.fk(), E = this.at(W, b[`${s}Forearm`]), H = this.at(W, b[`${s}Hand`]), tip = add(H, mul(sub(H, E), 0.4)); if (!this.solids?.length) return;
    const deep = (h) => { let most = -1; for (const t of [0.5, 0.75, 1]) for (const f of this.solids) most = Math.max(most, f(add(add(E, mul(sub(H, E), t)), [0, h * t, 0]))); for (const f of this.solids) most = Math.max(most, f(add(tip, [0, h, 0]))); return most + 0.035; };
    let want = 0; while (on && want < 0.2 && deep(want) > 0) want += 0.02; if (want >= 0.2) want = 0;   // (well below the top already: it stays under)
    st.h += Math.max(-dt * 0.5, Math.min(dt * 0.9, want - st.h)); if (st.h * k > 0.003) this.shiftHand(s, [0, st.h * k, 0]);
  }
  /** The elbow swung about the line from the shoulder to the hand, no more than it takes, so that the arm is clear of the solids; the hand stays as it is. Eased from frame to frame. */
  clearElbow(s, dt = 1 / 60) {
    const b = this.b, st = ((this.elbowOff ||= {})[s] ||= { a: 0 }), W = this.fk(), S = this.at(W, b[`${s}UpperArm`]), E = this.at(W, b[`${s}Forearm`]), H = this.at(W, b[`${s}Hand`]), u = norm(sub(H, S)), out = sub(E, S), k = dot(out, u), r = sub(out, mul(u, k)), y = cross(u, r);
    const put = (a) => add(add(S, mul(u, k)), add(mul(r, Math.cos(a)), mul(y, Math.sin(a)))), deep = (a) => { const e = put(a); let most = -1; for (const [P, Q, t] of [[S, e, 0.6], [S, e, 0.8], [S, e, 1], [e, H, 0.2], [e, H, 0.4], [e, H, 0.6], [e, H, 0.8]]) for (const f of this.solids) most = Math.max(most, f(add(P, mul(sub(Q, P), t)))); return most + 0.04; };
    let want = 0; if (this.solids?.length && len(r) > 0.02) { let least = Infinity; for (let i = 0; i <= 14; i++) for (const a of i ? [i * 0.15, -i * 0.15] : [0]) { const c = 20 * Math.max(0, deep(a)) + 0.1 * Math.abs(a) + 0.05 * Math.abs(a - st.a); if (c < least) { least = c; want = a; } } }
    st.a += Math.max(-dt * 7, Math.min(dt * 7, want - st.a)); if (Math.abs(st.a) < 0.01) return;
    const A = this.handAxes(s, W), q = qfromto(norm(out), norm(sub(put(st.a), S)), 1); this.turn(W, b[`${s}UpperArm`], q); const W2 = this.fk(); this.aim(W2, b[`${s}Forearm`], b[`${s}Hand`], H); this.orientHand(s, A.along, A.palm);
  }
  /** The forearm turned by a (radians) about its own length, the hand staying as it is: a share of the hand's turn, so that the sleeve twists along it and not all at the wrist. */
  turnForearm(s, a) {
    if (!a) return; const b = this.b, W = this.fk(), A = this.handAxes(s, W), f = norm(sub(this.at(W, b[`${s}Hand`]), this.at(W, b[`${s}Forearm`])));
    this.turn(W, b[`${s}Forearm`], qaxis(f, (s === 'R' ? 1 : -1) * a)); this.orientHand(s, A.along, A.palm);
  }
  /** The knees, the hips and a little the back bent, all together, as far as the wrist needs to be off by no more than `most` (at most 28 cm down; the feet stay). T, A, M: as armFor takes them. Dave,
   *  28 Dec: "The avatar probably needs to bend at the knees as well as the waist to pour comfortably". */
  stoopFor(s, { T, A, M }, most = 0.5, w = 1) {
    if (w <= 0 || this.armFor(s, T, A, M).off <= most) return 0;
    const legs = this.legsNow(), P = this.av.pose, q0 = P.quat.slice(), p0 = P.pos.slice(), b = this.b, o = s === 'R' ? 'L' : 'R', U = b[`${o}UpperArm`], F = b[`${o}Forearm`], G = b[`${o}Hand`], W0 = this.fk(), up = sub(this.at(W0, F), this.at(W0, U)), fore = sub(this.at(W0, G), this.at(W0, F));
    const go = (k) => { P.quat.set(q0); P.pos.set(p0); this.shift([0, -0.28 * k, -0.12 * k]); if (b.pelvis >= 0) this.turn(this.fk(), b.pelvis, qaxis([1, 0, 0], 0.32 * k)); this.bend(0.16 * k, s); return this.armFor(s, T, A, M).off; };
    let lo = 0, hi = 1; if (go(1) < most) for (let n = 0; n < 7; n++) { const k = (lo + hi) / 2; if (go(k) > most) lo = k; else hi = k; }
    else { let best = Infinity; for (let n = 0; n <= 8; n++) { const v = go(n / 8); if (v < best - 0.01) { best = v; hi = n / 8; } } }
    go(hi * w); this.legsBack(legs);
    this.aim(this.fk(), U, F, add(this.at(this.fk(), U), up)); this.aim(this.fk(), F, G, add(this.at(this.fk(), F), fore));   // (the other arm goes on hanging)
    return hi * w;
  }
  /** The back bent as far on as it takes for hand s, a wrist, to come to P (display frame): what it lacks, made up a little at a time (a jug held under a low tap). */
  /** Points all over the back, chest, neck and head, clothes and hair of the figure's own too, one in every 5 cm: [vertex, ...]. */
  #trunkPoints() {
    const m = this.av.mesh; if (this.trunkOf === m) return this.trunk; const B = m.skeleton.bones, is = B.map((b) => /Spine|Neck|Head$|Clavicle/.test(b.name)), seen = new Map();
    for (let v = 0; v < m.V; v++) {
      let w = 0, bb = -1; for (let k = 0; k < 4; k++) { const q = (m.weights[v] >>> (8 * k)) & 255; if (q > w) { w = q; bb = (m.boneIdx[v] >>> (8 * k)) & 255; } }
      if (is[bb]) { const c = [0, 1, 2].map((k) => Math.round(m.position[3 * v + k] / 0.05)).join(); if (!seen.has(c)) seen.set(c, v); }
    }
    this.trunkOf = m; return (this.trunk = [...seen.values()]);
  }
  /** How far the body from the waist up is into what it must keep out of (m; less than 0: clear by that): `solids`, a list of (p) => how far a point (display frame) is into one (Dave, 29 Dec: "In
   *  general when moving people's bodies must not brush through solid objects"). */
  trunkIn(solids = this.solids) {
    if (!solids?.length) return -1; const m = this.av.mesh, pts = this.#trunkPoints(), K = (this.skin(), this.av.skin); let most = -1;
    for (const v of pts) {
      const p = [0, 0, 0]; for (let k = 0; k < 4; k++) { const w = ((m.weights[v] >>> (8 * k)) & 255) / 255; if (!w) continue; const j = ((m.boneIdx[v] >>> (8 * k)) & 255) * 16; for (let r = 0; r < 3; r++) p[r] += w * (K[j + r] * m.position[3 * v] + K[j + 4 + r] * m.position[3 * v + 1] + K[j + 8 + r] * m.position[3 * v + 2] + K[j + 12 + r]); }
      for (const f of solids) { const d = f(p); if (d > most) most = d; }
    }
    return most;
  }
  /** One step of a lean, move(u) (u: how much of it, 0 to 1), as much of it as keeps the body KEEP clear of the solids and does not leave short() greater; was it all? */
  #leanStep(move, short = null, KEEP = 0.015) {
    if (!this.solids?.length) { move(1); return true; }
    const q = this.av.pose.quat, p = this.av.pose.pos, q0 = q.slice(), p0 = p.slice(), back = () => { q.set(q0); p.set(p0); }, s0 = short?.(), in0 = Math.max(-KEEP, this.trunkIn()), fits = () => this.trunkIn() <= in0 && (!short || short() < s0);
    move(1); if (fits()) return true; let a = 0, b = 1; for (let i = 0; i < 6; i++) { const u = (a + b) / 2; back(); move(u); if (fits()) a = u; else b = u; }
    back(); if (a) move(a); return false;
  }
  bendToHand(s, P, more = 0, max = 1, aside = false) {
    const legs = this.legsNow(), b = this.b, o = s === 'R' ? 'L' : 'R', U = b[`${o}UpperArm`], F = b[`${o}Forearm`], G = b[`${o}Hand`], W0 = this.fk(), up = sub(this.at(W0, F), this.at(W0, U)), fore = sub(this.at(W0, G), this.at(W0, F));
    for (let a = 0, i = 0; i < 24 && a < max; i++) {
      const W = this.fk(), S = this.at(W, b[`${s}UpperArm`]), E = this.at(W, b[`${s}Forearm`]), H = this.at(W, b[`${s}Hand`]), short = len(sub(P, S)) - 0.95 * (len(sub(E, S)) + len(sub(H, E)));
      if (short < 0.001) break; const d = Math.min(0.15, short / 0.6, max - a), q = aside ? Math.hypot(P[0] - S[0], P[2] - S[2]) : 0, to = q ? [(P[0] - S[0]) / q, (P[2] - S[2]) / q] : undefined;
      if (!this.#leanStep((u) => { if (to) this.hinge(d * 0.55 * u, to); this.bend((to ? d * 0.45 : d) * u, s, to); }, () => len(sub(P, this.at(this.fk(), b[`${s}UpperArm`]))))) break; a += d;   // (over a table: from the hips as much as in the back, as one leans, not curled over it)
    }
    if (more) this.#leanStep((u) => this.bend(more * u, s));   // (more: so much further, the elbow giving)
    this.legsBack(legs);                                   // (the feet stay where they stand: the thighs hang from the spine, and went back with its bend)
    // (the other arm goes on hanging as it was: the turn of the back swings it out behind)
    this.aim(this.fk(), U, F, add(this.at(this.fk(), U), up)); this.aim(this.fk(), F, G, add(this.at(this.fk(), F), fore));
  }
  /** The hips tipped by a (radians) toward `to` ([x, z]), the head kept up by some of it; the legs are for the caller to put back (legsNow, legsBack). */
  hinge(a, to = [0, 1]) {
    const b = this.b; if (!a || b.pelvis < 0) return; this.turn(this.fk(), b.pelvis, qaxis([to[1], 0, -to[0]], a)); if (b.head >= 0) this.turn(this.fk(), b.head, qaxis([to[1], 0, -to[0]], -a * 0.6));
  }
  /** The same for both hands at one thing (a jug turned on a table): straight on toward P, the middle of it, neither shoulder led, until each wrist comes to its place in `at` { L: [p, w], R: [p, w] }
   *  (w: how much it counts), `max` radians at most, and `least` at the least; how far. */
  bendBoth(at, P, max = 1, least = 0) {
    const legs = this.legsNow(), b = this.b; let a = 0;
    for (let i = 0; i < 24 && a < max - 1e-4; i++) {
      const W = this.fk(); let short = 0, mid = [0, 0, 0];
      for (const s of ['L', 'R']) { const S = this.at(W, b[`${s}UpperArm`]), E = this.at(W, b[`${s}Forearm`]), H = this.at(W, b[`${s}Hand`]); mid = add(mid, mul(S, 0.5)); if (at[s]) short = Math.max(short, at[s][1] * (len(sub(at[s][0], S)) - 0.95 * (len(sub(E, S)) + len(sub(H, E))))); }
      if (short < 0.001 && a >= least - 1e-3) break; const d = Math.min(0.1, Math.max(short / 0.6, least - a), max - a), q = Math.hypot(P[0] - mid[0], P[2] - mid[2]) || 1, to = [(P[0] - mid[0]) / q, (P[2] - mid[2]) / q]; const far = () => { const V = this.fk(); return Math.max(...['L', 'R'].filter((s) => at[s]?.[1] > 0.5).map((s) => len(sub(at[s][0], this.at(V, b[`${s}UpperArm`])))), 0); }; if (!this.#leanStep((u) => { this.hinge(d * 0.55 * u, to); this.bend(d * 0.45 * u, null, to); }, short > 0.001 ? far : null)) break; a += d;
    }
    this.legsBack(legs); return a;
  }
  /** How far the back must bend for hand s, as posed now, to bring its pinch to P (up to max, radians). The pose is left bent. */
  bendToReach(s, P, max = 0.85) {
    const b = this.b, step = 0.05; let a = 0;
    for (;;) {
      const W = this.fk(), S = this.at(W, b[`${s}UpperArm`]), E = this.at(W, b[`${s}Forearm`]), H = this.at(W, b[`${s}Hand`]), p = this.pinchAt(s, W);
      if (!p || a >= max || len(sub(add(H, sub(P, p)), S)) <= 0.96 * (len(sub(E, S)) + len(sub(H, E)))) return a;
      this.bend(step, s); a += step;
    }
  }

  /** Lean the upper body forward by a (radians) at the chest (getting up from a seat, sitting down). */
  lean(a) {
    const b = this.b, bone = b.spine2 >= 0 ? b.spine2 : b.pelvis;
    if (!a || bone < 0) return;
    this.turn(this.fk(), bone, qaxis([1, 0, 0], a));
  }

  /**
   * Hands to points (display frame), with weight w: targets { L, R } (either may be missing). Two-bone
   * reach: the elbow out and down from the shoulder-hand line, the hand short of out of reach.
   */
  handsAt(targets, w = 1, poles = null) {
    if (w <= 0) return;
    const b = this.b;
    let W = this.fk();
    for (const s of ['L', 'R']) {
      const T0 = targets[s];
      if (!T0 || b[`${s}UpperArm`] < 0 || b[`${s}Hand`] < 0) continue;
      const S = this.at(W, b[`${s}UpperArm`]), E = this.at(W, b[`${s}Forearm`]), H = this.at(W, b[`${s}Hand`]);
      const L1 = len(sub(E, S)), L2 = len(sub(H, E)), side = Math.sign(S[0]) || 1;
      let d = sub(T0, S), D = len(d);
      const T = D > (L1 + L2) * 0.97 ? add(S, mul(norm(d), (L1 + L2) * 0.97)) : T0;
      d = sub(T, S); D = Math.max(1e-4, len(d));
      const u = norm(d), pole = poles?.[s] ?? [side * 0.7, -1, -0.2], pu = pole[0] * u[0] + pole[1] * u[1] + pole[2] * u[2];
      const bend = norm(sub(pole, mul(u, pu)));
      const a = (L1 * L1 - L2 * L2 + D * D) / (2 * D), h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
      this.aim(W, b[`${s}UpperArm`], b[`${s}Forearm`], add(add(S, mul(u, a)), mul(bend, h)), w);
      W = this.fk();
      const E2 = this.at(W, b[`${s}Forearm`]);
      this.aim(W, b[`${s}Forearm`], b[`${s}Hand`], add(E2, mul(norm(sub(T, E2)), L2)), w);
      W = this.fk();
    }
  }

  /**
   * Seated at a table (display frame: its near edge at z = edge, its top at y = top): keep the forearms
   * and hands out of the table top (Dave, 4 Dec: gesturing hands went into it). A hand whose forearm
   * would pass through the top is lifted onto it when the elbow is above the top, else dropped below it.
   * Eased in and out per hand, and the choice of above or below kept while it lasts (Dave, 4 Dec: seated
   * gestures jumped, as if frames were missing: each frame had decided afresh, snapping the hand to a
   * fixed height the moment it touched the top and flicking between above and below); the hand keeps
   * following the gesture across and forward, only its height is changed.
   */
  clearTable(edge, top, w = 1, dt = 1 / 60) {
    const b = this.b, lo = top - 0.07, hi = top + 0.03, st = (this.tableClear ||= { L: { a: 0, up: true }, R: { a: 0, up: true } });
    const W = this.fk(), want = {};
    for (const s of ['L', 'R']) {
      const c = st[s];
      if (b[`${s}Forearm`] < 0 || b[`${s}Hand`] < 0 || w <= 0) { c.a = 0; continue; }
      const E = this.at(W, b[`${s}Forearm`]), H = this.at(W, b[`${s}Hand`]), tip = add(H, mul(norm(sub(H, E)), 0.09));
      // does elbow -> wrist -> fingertips cross the slab of the top (beyond its edge)? (a margin round
      // it once clearing, so that it does not let go and catch again on the slab's edge)
      const m = c.a > 0 ? 0.02 : 0;
      let hit = false;
      for (let i = 0; i <= 8 && !hit; i++) {
        const u = i / 8, p = i <= 4 ? add(E, mul(sub(H, E), u * 2)) : add(H, mul(sub(tip, H), (u - 0.5) * 2));
        hit = p[2] > edge - 0.03 - m && p[1] > lo - m && p[1] < hi + m;
      }
      if (hit && c.a < 0.02) c.up = E[1] > top - 0.03;          // chosen as it starts, kept while it lasts
      // in over ~0.25 s and out over ~0.35 s, smoothstepped; the hand lifted (or dropped) only as far as
      // it has to, and not pushed forward (Dave, 4 Dec: a 0.1 s linear ramp to a fixed 9 cm over the top
      // and 13 cm forward onto it moved the hand 5 cm in one frame: the jump)
      c.a = Math.max(0, Math.min(1, c.a + (hit ? 4 : -3) * dt));
      const k = c.a * c.a * (3 - 2 * c.a);
      if (k > 0) want[s] = { p: [H[0], c.up ? Math.max(H[1], top + 0.06) : Math.min(H[1], lo - 0.08), H[2]], a: k };
    }
    for (const s of Object.keys(want)) this.handsAt({ [s]: want[s].p }, want[s].a * w);
  }

  /** Upper arms down and a little forward, forearms along the thighs: hands resting in the lap. */
  handsInLap(w) {
    const b = this.b;
    let W = this.fk();
    for (const s of ['L', 'R']) {
      const sh = this.at(W, b[`${s}UpperArm`]), L = len(sub(this.at(W, b[`${s}Forearm`]), sh));
      this.aim(W, b[`${s}UpperArm`], b[`${s}Forearm`], add(sh, mul(norm([0, -1, 0.35]), L)), w);
    }
    W = this.fk();
    for (const s of ['L', 'R']) {
      const el = this.at(W, b[`${s}Forearm`]), L = len(sub(this.at(W, b[`${s}Hand`]), el));
      const side = Math.sign(el[0]) || 1;
      this.aim(W, b[`${s}Forearm`], b[`${s}Hand`], add(el, mul(norm([-side * 0.35, -0.25, 1]), L)), w);
    }
  }

  /** The head's posed rotation (display frame). */
  headRot(W) { return qmul(this.Mq, qfromMat(W, this.b.head * 16)); }
  /** Where the eyes are (display frame), and which way the face points. */
  facePoint(W) { const q = this.headRot(W); return add(this.at(W, this.b.head), qrot(q, this.face.eyes)); }
  faceDir(W) { return qrot(this.headRot(W), this.face.fwd); }
  /** The head tilted toward its own left by a (radians), the neck taking two fifths of it; the arms stay. */
  tilt(a) {
    let W = this.fk(); const f = this.faceDir(W), b = this.b; if (b.neck >= 0) W = this.#turnKeepArms(W, b.neck, qaxis(f, -a * 0.4));
    this.turn(W, b.head, qaxis(f, -a * (b.neck >= 0 ? 0.6 : 1)));
  }
  /** The way to the head's own left, square to the way it faces. */
  leftDir(W) { const f = this.faceDir(W), l = qrot(this.headRot(W), this.face.side); return norm(sub(l, mul(f, dot(l, f)))); }

  /**
   * Look at a point (display frame; Dave: listeners should look at the speaker's face, not chest):
   * aim the face itself (not just a yaw) at it, the spine, neck and head sharing the turn, eased; at
   * most ±70° to the side and 35° up or down from straight ahead.
   */
  look(target, dt, rate = 4, maxYaw = 1.22) {
    const b = this.b;
    if (b.head < 0 || !this.face) return;
    let W = this.fk();
    let want = norm(sub(target, this.facePoint(W)));
    let yaw = Math.atan2(want[0], want[2]), pitch = Math.asin(Math.max(-1, Math.min(1, want[1])));
    yaw = Math.max(-maxYaw, Math.min(maxYaw, yaw)); pitch = Math.max(-0.6, Math.min(0.6, pitch));
    want = [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)];
    const cur = this.lookDir || this.faceDir(W);
    this.lookDir = norm(add(cur, mul(sub(want, cur), Math.min(1, dt * rate))));
    for (const [bone, share] of [[b.spine2, 0.2], [b.neck, 0.45], [b.head, 1]]) {
      if (bone < 0) continue;
      const q = qfromto(norm(this.faceDir(W)), this.lookDir, share);
      if (bone === b.head) { this.turn(W, bone, q); W = this.fk(); } else W = this.#turnKeepArms(W, bone, q);
    }
    this.lookAngle = Math.atan2(this.lookDir[0], this.lookDir[2]);
  }
}
