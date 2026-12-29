// Hats any figure can wear (Dave, 23 Dec: "a representative variety of hats, both modern and medieval"): pieces of their own
// (data/hats, made by py/hats.py), sized here to each head (its own shape, or yours if you captured it) and carried by the head
// bone alone, as the skull is, so nothing can part as the head moves.
//
// What is inside the hat, hair, a coif or a kerchief, is drawn in to fit under it, as a hat presses it flat; what comes out below the
// opening is left as it is. (Not cut away: the figure's mesh keeps its own points, so its face, hair colour and captured face work as
// before, and taking the hat off is putting the points back.) Strand hair grows only below the opening (js/hair-head.js, cap).

import { headFrame } from './hair-colour.js';
import { encodeOctNormal } from './splat-format.js';

/** The hats: what the panel calls them; tilt: how much lower the opening is behind than in front (degrees); at: its height in front,
 *  in brow-to-top-of-forehead units above the brow; tall: its height, to how wide it is (1: as in its pictures). */
export const HATS = {
  none: { label: 'none' },
  'straw-hat': { set: 'medieval', label: 'straw hat', tilt: 9, at: 1.25 },
  'felt-hat': { set: 'medieval', label: 'felt hat, turned-up brim', tilt: 21, at: 1.8 },
  'kettle-hat': { set: 'medieval', label: 'kettle hat', tilt: 6, at: 1.1 },
  'flat-cap': { set: 'modern', label: 'flat cap', tilt: 16, at: 1.5 },
  'baseball-cap': { set: 'modern', label: 'baseball cap', tilt: 16, at: 1.4 },
  beanie: { set: 'modern', label: 'beanie', tilt: 17, at: 0.35, tall: 0.88 },
  'bobble-hat': { set: 'modern', label: 'bobble hat', tilt: 17, at: 0.35, tall: 0.92 },
};
/** Figures whose own hat leaves no room for another. */
export const NO_HAT = new Set(['lord']);
const HEADISH = /Head|Jaw|Eye|Brow|Lip|Mouth|Cheek|Nose|Blink|Tongue/;
const SKIN = 0.965, HAIR = 0.985, EASE = 0.005;   // (how much of the way to the hat's inside the skull and the hair may come; room for hair, m)

const loaded = new Map();
/** A hat's shape and picture. -> { position, normal, uv, index, room, image } */
export function loadHat(name) {
  if (!loaded.has(name)) loaded.set(name, (async () => {
    const [g, image] = await Promise.all([fetch(`data/hats/${name}.json`).then((r) => { if (!r.ok) throw new Error(`hat ${name}: ${r.status}`); return r.json(); }),
      fetch(`data/hats/${name}.jpg`).then((r) => r.blob()).then((b) => createImageBitmap(b))]);
    return { ...g, position: Float32Array.from(g.position, (x) => x * g.scale), uv: Float32Array.from(g.uv, (x) => x * 1e-4), index: Uint32Array.from(g.index), roomR: Float32Array.from(g.room.r, (x) => x * g.scale), image };
  })().catch((e) => { loaded.delete(name); throw e; }));
  return loaded.get(name);
}

/** How far the hat's inside is from the middle of its opening, towards (x, y, z) in the hat's own frame. */
export function roomTo(hat, x, y, z) {
  const { round, up } = hat.room, from = hat.room.from_, el = Math.atan2(y, Math.hypot(x, z)) * 180 / Math.PI, th = Math.atan2(z, x) / (2 * Math.PI);
  const a = Math.max(0, Math.min(up - 1, (el - from) / (90 - from) * (up - 1))), b = (th - Math.floor(th)) * round, i = Math.min(up - 2, Math.floor(a)), j = Math.floor(b) % round, u = a - i, v = b - Math.floor(b), R = hat.roomR, k = (j + 1) % round;
  return (R[i * round + j] * (1 - v) + R[i * round + k] * v) * (1 - u) + (R[(i + 1) * round + j] * (1 - v) + R[(i + 1) * round + k] * v) * u;
}

/**
 * The hat on avatar av's head. anchors: its landmarks; P: the rest-space positions to fit to (yours if reshaped).
 * -> { position, normal, uv, boneIdx, weights, index, worn: every point's position with what is in the hat drawn in, above(p): height over
 *      the opening at a rest-space place (m), size: [across, up, front to back] } or null.
 */
export function fitHat(av, anchors, P, name, hat) {
  const st = HATS[name], mesh = av.mesh, F = anchors && headFrame(mesh, anchors, P); if (!st || !hat || !F) return null;
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };
  // the hat's axes on the figure: across to its left, up (the rest pose's upright, leaned back by the tilt), forward
  const e = (k) => F.brow.map((x, i) => x + (i === k ? 1 : 0)), fw0 = [0, 1, 2].map((k) => F.z(e(k))), z0 = [0, 0, 1], X = norm(cross(z0, norm(fw0)).map((x) => -x)), sg = dot(X, [0, 1, 2].map((k) => F.x(e(k)))) < 0 ? -1 : 1;
  const ax = X.map((x) => x * sg), f0 = norm([0, 1, 2].map((k) => fw0[k] - z0[k] * dot(fw0, z0))), t = st.tilt * Math.PI / 180;
  const fw = f0.map((x, k) => x * Math.cos(t) + z0[k] * Math.sin(t)), up = z0.map((x, k) => x * Math.cos(t) - f0[k] * Math.sin(t));
  let O = F.brow.map((x, k) => x + F.up[k] * F.D * st.at);
  const loc = (v) => { const d = [P[3 * v] - O[0], P[3 * v + 1] - O[1], P[3 * v + 2] - O[2]]; return [dot(d, ax), dot(d, up), dot(d, fw)]; };
  // the head's own points: the skull (no cards, no garments, no ears) and everything else the head carries
  const bones = mesh.skeleton.bones, head = bones.findIndex((b) => / Head$/.test(b.name)); if (head < 0) return null;
  const isHead = bones.map((b) => HEADISH.test(b.name)), carried = (v) => { let s = 0; for (let j = 0; j < 4; j++) if (isHead[(mesh.boneIdx[v] >>> (8 * j)) & 255]) s += (mesh.weights[v] >>> (8 * j)) & 255; return s > 100; };
  const card = new Uint8Array(mesh.V); for (const m of mesh.materials) if (m.flags & 2) for (let i = m.first; i < m.first + m.count; i++) card[mesh.index[i]] = 1;
  const skin = new Uint8Array(mesh.V); for (const m of mesh.materials) if (/head/i.test(m.name) && !(m.flags & 2)) for (let i = m.first; i < m.first + m.count; i++) skin[mesh.index[i]] = 1;
  const base = mesh.baseV ?? mesh.V, all = [], skull = [];
  const ear = (v) => { const p = [P[3 * v], P[3 * v + 1], P[3 * v + 2]], u = F.u(p); return Math.abs(F.x(p)) > 0.86 && u > -2.4 && u < 0.3 && F.z(p) < -0.95; };
  for (let v = 0; v < mesh.V; v++) if (carried(v)) { all.push(v); if (skin[v] && !card[v] && (v < base || v >= (mesh.garmentEnd ?? mesh.V)) && !ear(v)) skull.push(v); }
  // its size and middle at the opening, from the skull there (across and front to back), with a little room for hair
  let x0 = 9, x1 = -9, zMin = 9, zMax = -9;
  for (const v of skull) { const [x, h, z] = loc(v); if (h < -0.008 || h > 0.022) continue; x0 = Math.min(x0, x); x1 = Math.max(x1, x); zMin = Math.min(zMin, z); zMax = Math.max(zMax, z); }
  // (no head is bigger than this for its eyes: a ponytail or a parting that stands up is hair, whatever it is made of)
  const most = [0.93 * F.iod, 1.16 * F.iod], xm = (x0 + x1) / 2; x0 = Math.max(x0, xm - most[0]); x1 = Math.min(x1, xm + most[0]); zMin = Math.max(zMin, zMax - 2 * most[1]);
  if (x1 - x0 < 0.08 || zMax - zMin < 0.08) return null;
  O = O.map((o, k) => o + ax[k] * (x0 + x1) / 2 + fw[k] * (zMin + zMax) / 2);
  const wide = (roomTo(hat, 1, 0, 0) + roomTo(hat, -1, 0, 0)) / 2, deep = (roomTo(hat, 0, 0, 1) + roomTo(hat, 0, 0, -1)) / 2;
  const S = [((x1 - x0) / 2 + EASE) / wide, 0, ((zMax - zMin) / 2 + EASE) / deep]; S[1] = Math.sqrt(S[0] * S[2]) * (st.tall ?? 1);
  const inHat = (q) => [q[0] / S[0], q[1] / S[1], q[2] / S[2]];
  // larger, till the whole skull above the opening is inside it
  const S0 = S.slice(), hair = (q) => Math.hypot(q[0] / most[0], q[1] / (1.25 * F.iod), q[2] / most[1]) > 1.12;
  for (let k = 0; k < 40 && S[0] < 1.12 * S0[0]; k++) {
    let side = 0, top = 0;
    for (const v of skull) { const q = loc(v); if (q[1] < 0.004 || hair(q)) continue; const p = inHat(q), r = Math.hypot(...p) / (SKIN * roomTo(hat, ...p)); if (p[1] > 1.2 * Math.hypot(p[0], p[2])) top = Math.max(top, r); else side = Math.max(side, r); }
    if (side <= 1 && top <= 1) break;
    if (side > 1) { S[0] *= Math.min(1.02, side); S[2] *= Math.min(1.02, side); } if (top > 1) S[1] *= Math.min(1.03, top);
  }
  // what the head carries, drawn in under the hat; just below the opening it may stand out a little more the lower it is
  const worn = Float32Array.from(P); let moved = 0;
  for (const v of all) {
    const q = loc(v), h = q[1]; if (h < -0.03) continue;
    const p = inHat([q[0], Math.max(0, h), q[2]]), r = Math.hypot(...p); if (r < 1e-6) continue;
    const lim = HAIR * roomTo(hat, ...p) + (h < 0 ? -h * 0.5 / S[0] : 0); if (r <= lim) continue;
    const s = lim / r, w = [q[0] * s, h > 0 ? h * s : h, q[2] * s]; moved++;
    for (let k = 0; k < 3; k++) worn[3 * v + k] = O[k] + ax[k] * w[0] + up[k] * w[1] + fw[k] * w[2];
  }
  const n = hat.position.length / 3, position = new Float32Array(3 * n), normal = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const a = [0, 1, 2].map((k) => hat.position[3 * i + k] * S[k]), b = [0, 1, 2].map((k) => hat.normal[3 * i + k] / S[k]);
    for (let k = 0; k < 3; k++) position[3 * i + k] = O[k] + ax[k] * a[0] + up[k] * a[1] + fw[k] * a[2];
    normal[i] = encodeOctNormal(...norm([0, 1, 2].map((k) => ax[k] * b[0] + up[k] * b[1] + fw[k] * b[2])));
  }
  return { position, normal, uv: hat.uv, index: hat.index, boneIdx: new Uint32Array(n).fill(head), weights: new Uint32Array(n).fill(255), worn, moved, size: S,
    above: (p) => dot([p[0] - O[0], p[1] - O[1], p[2] - O[2]], up) };
}
