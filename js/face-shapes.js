// Rocketbox's own face shapes on our figures (Dave, 30 Dec: "My next priority is for the work planned on richer faces"; notes/richer-faces.md).
// The face bones move the skin a few millimetres and can't make a cheek swell, a lip roll in or a nose wrinkle. Microsoft's figures come with
// shapes that do, by the names the camera's face finder uses (data/face-shapes/, made by py/blender/face_shapes.py). They move the head's
// points before the bones do; the jaw, the eyes and their lids stay with the bones (js/pose-tools.js Rig.expression). Near the camera only.
import { headTriangles } from './head-anchors.js';

const DIR = 'data/face-shapes/';
/** The figures whose heads have shapes: every head we have is one of these (av.headFrom, av.base or av.body). */
export const SHAPED = new Set(['business_female_01', 'business_male_01', 'business_male_04', 'business_male_07', 'female_adult_01', 'female_adult_04', 'female_adult_05', 'female_adult_09',
  'male_adult_03', 'male_adult_04', 'male_adult_08', 'male_adult_12', 'medical_female_01', 'medical_male_01', 'sports_female_01', 'sports_male_01']);
export const headOf = (av) => av.headFrom ?? av.base ?? av.body;

export function decodeShapes(buf) {
  const d = new DataView(buf); if (d.getUint32(0, true) !== 0x50485346 || d.getUint32(4, true) !== 1) throw new Error('not a face shapes file');
  const N = d.getUint32(8, true), S = d.getUint32(12, true), names = [], four = (o) => (o + 3) & ~3; let o = 16;
  for (let i = 0; i < S; i++) { const n = d.getUint16(o, true); names.push(new TextDecoder().decode(new Uint8Array(buf, o + 2, n))); o += 2 + n; }
  o = four(o); const uv = new Float32Array(buf, o, 2 * N); o += 8 * N; const at = new Float32Array(buf, o, 3 * N); o += 12 * N; const count = new Uint32Array(buf, o, S); o += 4 * S;
  const shapes = names.map((name, i) => { const n = count[i], points = new Uint16Array(buf, o, n); o = four(o + 2 * n); const move = new Int16Array(buf, o, 3 * n); o = four(o + 6 * n); return { name, points, move }; });
  return { N, uv, at, shapes };
}
const files = new Map();
/** The shapes of a head, or null: fetched once. */
export const loadShapes = (id) => { if (!SHAPED.has(id)) return Promise.resolve(null); if (!files.has(id)) files.set(id, fetch(`${DIR}${id}.shapes.bin`).then(async (r) => { if (!r.ok) throw new Error(`${r.status} face shapes of ${id}`); return decodeShapes(await r.arrayBuffer()); }).catch((e) => { console.warn(e.message); return null; })); return files.get(id); };

/**
 * The mouth's shapes for the sounds of speech (Rocketbox's AA_VI_01 ... 14, their jaw taken out: py/blender/face_shapes.py), in the order sent. The
 * jaw and the tongue are the bones', moved by the values the voice gives them (js/speech-mouth.js).
 */
export const SAID = ['PP', 'FF', 'TH', 'DD', 'KK', 'CH', 'SS', 'nn', 'RR', 'aa', 'E', 'I', 'O', 'U'];
// what the voice makes of the lips by the camera's names, for the bones and for older pages: these shapes do it instead, but for what WITH leaves
const LIPS = /^mouth(Pucker|Funnel|Roll|Press|Stretch|UpperUp|Smile)/;
// (Rocketbox's oo hardly rounds the lips: some of the pucker, whose corners the bones draw in)
const WITH = { mouthPucker: [[13, 0.9], [12, 0.3], [8, 0.25]], mouthFunnel: [[13, 0.2], [12, 0.1]] };
// its consonants are drawn with the jaw all but shut, where the voice's values open it a little to show the bones' tongue: so much less (of jawOpen). An f's lip had not met the teeth
const LESS_JAW = [0, 0.12, 0.1, 0, 0.18, 0.14, 0.12, 0.1, 0.16, 0, 0.12, 0, 0, 0.1];
/** The values v(name) with a voice's shapes made beside them: the lips' are left to those. */
export const spoken = (v, said) => (n) => { if (n === 'jawOpen') return Math.max(0, said.reduce((x, s, i) => x - s * LESS_JAW[i], v(n))); if (!LIPS.test(n)) return v(n); let x = 0; const l = WITH[n.replace(/(Left|Right)$/, '')]; if (l) for (const [s, k] of l) x += k * said[s]; return Math.min(1, x); };

/** How far one side smiles: with its dimples (see below). */
export const smiling = (v, S) => Math.max(0, Math.min(1, v(`mouthSmile${S}`) + v(`mouthDimple${S}`)));
/**
 * How far each shape is made, from the live values v(name) 0-1. The finder says little of the cheeks, which rise with a smile; brows and
 * smiles are made a little more than drawn, as the bones' were. The lips' shapes were each drawn alone: rolled in, pressed and pursed all at once
 * they crumple, so rolling goes no further than 0.6, and together they make no more than about one whole shape. A cheek
 * raised by a whole smile and by itself too folded over under the eye (16 heads measured), so the more the smile the less it adds.
 * The finder also takes a smile for pressed lips with dimples (Dave's photos: pressed 0.5, dimples 0.2, smile 0.1; his frown pressed 0.45 without
 * dimples), so dimples count toward the smile, and take from the pressing.
 */
export function shapeWeights(v, said = null) {
  const w = {}, set = (n, x) => { if (x > 0.004) w[n] = x; }; if (said) { SAID.forEach((n, i) => set('say' + n, Math.min(1, said[i]))); v = spoken(v, said); }
  const clip = (x, m = 1) => Math.max(0, Math.min(m, x));
  const roll = [clip(v('mouthRollLower'), 0.6), clip(v('mouthRollUpper'), 0.6)], shrug = [clip(v('mouthShrugLower')), clip(v('mouthShrugUpper'))], pucker = clip(v('mouthPucker')), funnel = clip(v('mouthFunnel')), pressed = (S) => clip(v(`mouthPress${S}`)) * (1 - 0.8 * clip(4 * v(`mouthDimple${S}`))), press = Math.max(pressed('Left'), pressed('Right'));
  const lips = Math.max(...roll) + Math.max(...shrug) + pucker + funnel + press, k = lips > 1.1 ? 1.1 / lips : 1;
  set('mouthRollLower', roll[0] * k); set('mouthRollUpper', roll[1] * k); set('mouthShrugLower', shrug[0] * k); set('mouthShrugUpper', shrug[1] * k); set('mouthPucker', pucker * k); set('mouthFunnel', funnel * k);
  set('mouthLeft', clip(v('mouthLeft'))); set('mouthRight', clip(v('mouthRight'))); set('cheekPuff', clip(v('cheekPuff'))); set('browInnerUp', clip(v('browInnerUp')));
  for (const S of ['Left', 'Right']) {
    const smile = smiling(v, S), pursed = Math.max(pucker, funnel) * k;
    set(`mouthSmile${S}`, 1.25 * smile * (1 - 0.6 * pursed)); set(`cheekSquint${S}`, clip(v(`cheekSquint${S}`) + 0.4 * smile, 1 - 0.6 * smile)); set(`mouthPress${S}`, pressed(S) * k);
    set(`browDown${S}`, 1.1 * clip(v(`browDown${S}`))); set(`browOuterUp${S}`, 1.2 * clip(v(`browOuterUp${S}`)));
    for (const n of ['mouthDimple', 'mouthFrown', 'mouthLowerDown', 'mouthStretch', 'mouthUpperUp']) set(n + S, clip(v(n + S)));
    set(`noseSneer${S}`, 0.85 * clip(v(`noseSneer${S}`)));
  }
  return w;
}

const oct = (x, y, z) => { const s = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1; x /= s; y /= s; if (z < 0) { const a = (1 - Math.abs(y)) * (x < 0 ? -1 : 1), b = (1 - Math.abs(x)) * (y < 0 ? -1 : 1); x = a; y = b; } return ((Math.round(x * 32767) & 0xffff) | (Math.round(y * 32767) << 16)) >>> 0; };
const unoct = (u, o) => { let x = ((u << 16) >> 16) / 32767, y = (u >> 16) / 32767; const z = 1 - Math.abs(x) - Math.abs(y); if (z < 0) { const a = (1 - Math.abs(y)) * (x < 0 ? -1 : 1), b = (1 - Math.abs(x)) * (y < 0 ? -1 : 1); x = a; y = b; } const l = Math.hypot(x, y, z) || 1; o[0] = x / l; o[1] = y / l; o[2] = z / l; return o; };

/** Which of a mesh's points each shape moves: matched by their place in the head's picture, which reshaping, dressing and another body leave as it was. */
export function fitShapes(mesh, data) {
  const U = mesh.uv, P = mesh.position, seen = new Set(), head = [], G = 256, cells = new Map(), key = (u, v) => Math.floor(u * G) * 4096 + Math.floor(v * G);
  const tris = headTriangles(mesh), use = (i) => { const v = mesh.index[i]; if (!seen.has(v)) { seen.add(v); head.push(v); } };
  for (const t of tris) for (let c = 0; c < 3; c++) use(t + c);
  for (const m of mesh.materials) if (m.flags & 2) for (let i = m.first; i < m.first + m.count; i++) use(i);   // (a fringe's or a beard's hairs go with the skin they grow from)
  for (let i = 0; i < data.N; i++) { const k = key(data.uv[2 * i], data.uv[2 * i + 1]); (cells.get(k) ?? cells.set(k, []).get(k)).push(i); }
  const to = Array.from({ length: data.N }, () => []); let found = 0;
  for (const v of head) {   // (the same place may be used twice, both eyes say: then the nearer in space)
    const u = U[2 * v], w = U[2 * v + 1]; let best = -1, far = Infinity;
    for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (const i of cells.get(key(u + a / G, w + b / G)) ?? []) { if (Math.abs(data.uv[2 * i] - u) > 3e-5 || Math.abs(data.uv[2 * i + 1] - w) > 3e-5) continue; const d = Math.hypot(...[0, 1, 2].map((c) => data.at[3 * i + c] - P[3 * v + c])); if (d < far) { far = d; best = i; } }
    if (best >= 0) to[best].push(v);
  }
  // (some points are there twice, on the neck's rim and where two cards of hair lie back to back: one of the two is enough)
  const place = (i) => [data.at[3 * i], data.at[3 * i + 1], data.at[3 * i + 2]].map((x) => Math.round(x * 1e4)).join(), got = new Set(to.flatMap((l, i) => (l.length ? [place(i)] : [])));
  for (let i = 0; i < data.N; i++) if (got.has(place(i))) found++;
  return { to, found, tris };
}

/** A head's shapes, on one figure: its points and normals as a face makes them. */
export class FaceShapes {
  constructor(mesh, data) {
    this.mesh = mesh; const { to, found, tris } = fitShapes(mesh, data); this.found = found / data.N;
    const P = mesh.position, spot = new Map(), at = new Int32Array(P.length / 3).fill(-1), nodes = [];   // (points at one place are one node: a seam in the picture is none in the skin)
    for (const t of tris) for (let c = 0; c < 3; c++) { const v = mesh.index[t + c]; if (at[v] >= 0) continue; const k = [0, 1, 2].map((a) => Math.round(P[3 * v + a] * 2e4)).join(); let n = spot.get(k); if (n === undefined) { n = nodes.length; spot.set(k, n); nodes.push([]); } at[v] = n; nodes[n].push(v); }
    const moved = new Uint8Array(nodes.length); to.forEach((l) => l.forEach((v) => { moved[at[v]] = 1; }));
    const near = new Uint8Array(nodes.length), tri = (t) => [0, 1, 2].map((c) => at[mesh.index[t + c]]);
    for (const t of tris) { const n = tri(t); if (n.some((i) => moved[i])) n.forEach((i) => { near[i] = 1; }); }
    // (numbered afresh, only those that count: the triangles that touch a point whose light can change)
    const id = new Map(), use = (i) => id.get(i) ?? (id.set(i, id.size), id.size - 1); nodes.forEach((_, i) => { if (near[i]) use(i); }); this.lit = id.size;   // (those lit afresh; the hairs, after them, are only moved)
    to.forEach((l) => l.forEach((v) => { if (at[v] < 0) { at[v] = nodes.length; nodes.push([v]); use(at[v]); } }));
    this.tri = Uint32Array.from(tris.flatMap((t) => { const n = tri(t); return n.some((i) => near[i]) ? n.map(use) : []; })); this.nodes = [...id.keys()].map((i) => nodes[i]);
    this.shapes = new Map(data.shapes.map((s) => { const m = new Map(); s.points.forEach((p, j) => to[p].forEach((v) => m.set(id.get(at[v]), [s.move[3 * j] * 1e-6, s.move[3 * j + 1] * 1e-6, s.move[3 * j + 2] * 1e-6]))); return [s.name, { node: Uint32Array.from(m.keys()), move: Float32Array.from([...m.values()].flat()) }]; }));
    const M = this.nodes.length; this.d = new Float32Array(3 * M); this.x0 = new Float32Array(3 * M); this.x = new Float32Array(3 * M); this.n0 = new Float32Array(3 * M); this.n1 = new Float32Array(3 * M); this.scale = new Float32Array(M).fill(1);
    let lo = Infinity, hi = 0; for (const l of this.nodes) for (const v of l) { lo = Math.min(lo, v); hi = Math.max(hi, v); } this.range = [lo, hi + 1];
    this.sum = '';
  }
  #normals(X, N) {
    N.fill(0); const T = this.tri;
    for (let t = 0; t < T.length; t += 3) {
      const a = 3 * T[t], b = 3 * T[t + 1], c = 3 * T[t + 2], ex = X[b] - X[a], ey = X[b + 1] - X[a + 1], ez = X[b + 2] - X[a + 2], fx = X[c] - X[a], fy = X[c + 1] - X[a + 1], fz = X[c + 2] - X[a + 2];
      const x = ey * fz - ez * fy, y = ez * fx - ex * fz, z = ex * fy - ey * fx; N[a] += x; N[a + 1] += y; N[a + 2] += z; N[b] += x; N[b + 1] += y; N[b + 2] += z; N[c] += x; N[c + 1] += y; N[c + 2] += z;
    }
    for (let i = 0; i < N.length; i += 3) { const l = Math.hypot(N[i], N[i + 1], N[i + 2]) || 1; N[i] /= l; N[i + 1] /= l; N[i + 2] /= l; }
  }
  /** The head as it is at rest: the figure's points P, or as reshaped to someone's face, or under a hat; its normals N (as in the mesh). */
  rest(P, N) {
    if (this.P === P && this.N === N) return; this.P = P; this.N = N; this.pos = Float32Array.from(P); this.nrm = Uint32Array.from(N); this.whole = true; this.sum = '';
    this.nodes.forEach((l, i) => { for (let c = 0; c < 3; c++) this.x0[3 * i + c] = P[3 * l[0] + c]; });
    this.#normals(this.x0, this.n0); let s = 0; this.own = this.nodes.map((l) => l.map((v) => unoct(N[v], [0, 0, 0])));
    this.own.forEach((l, i) => { for (const n of l) s += Math.sign(n[0] * this.n0[3 * i] + n[1] * this.n0[3 * i + 1] + n[2] * this.n0[3 * i + 2]); }); this.way = s < 0 ? -1 : 1;
    // (a face made larger or smaller here moves as much further or less far here)
    const R = this.mesh.position; this.scale.fill(1);
    if (P !== R) { const a = new Float32Array(this.nodes.length), b = new Float32Array(this.nodes.length), T = this.tri, L = (Q, i, j) => Math.hypot(...[0, 1, 2].map((c) => Q[3 * this.nodes[i][0] + c] - Q[3 * this.nodes[j][0] + c])); for (let t = 0; t < T.length; t += 3) for (const [i, j] of [[T[t], T[t + 1]], [T[t + 1], T[t + 2]], [T[t + 2], T[t]]]) { const p = L(P, i, j), r = L(R, i, j); a[i] += p; a[j] += p; b[i] += r; b[j] += r; } for (let i = 0; i < a.length; i++) if (b[i]) this.scale[i] = Math.max(0.75, Math.min(1.33, a[i] / b[i])); }
  }
  /** Made as far as the weights w say (shapeWeights), k of it: this.pos and this.nrm changed. -> false if they were so already. */
  make(w, k = 1) {
    const list = k > 0.004 ? Object.entries(w).filter(([n]) => this.shapes.has(n)) : [], sum = list.map(([n, x]) => n + Math.round(x * k * 250)).join(); if (sum === this.sum) return false; this.sum = sum;
    const D = this.d.fill(0); for (const [n, x] of list) { const s = this.shapes.get(n), y = x * k; for (let i = 0; i < s.node.length; i++) { const o = 3 * s.node[i]; D[o] += y * s.move[3 * i]; D[o + 1] += y * s.move[3 * i + 1]; D[o + 2] += y * s.move[3 * i + 2]; } }
    const X = this.x, M = this.nodes.length; for (let i = 0; i < M; i++) for (let c = 0; c < 3; c++) { D[3 * i + c] *= this.scale[i]; X[3 * i + c] = this.x0[3 * i + c] + D[3 * i + c]; }
    this.#normals(X, this.n1); const { P, pos, nrm, n0, n1, way } = this;
    for (let i = 0; i < M; i++) {
      const o = 3 * i, l = this.nodes[i], own = this.own[i], dx = way * (n1[o] - n0[o]), dy = way * (n1[o + 1] - n0[o + 1]), dz = way * (n1[o + 2] - n0[o + 2]), turned = i < this.lit && dx * dx + dy * dy + dz * dz > 1e-8;
      for (let j = 0; j < l.length; j++) { const v = l[j]; pos[3 * v] = P[3 * v] + D[o]; pos[3 * v + 1] = P[3 * v + 1] + D[o + 1]; pos[3 * v + 2] = P[3 * v + 2] + D[o + 2]; nrm[v] = turned ? oct(own[j][0] + dx, own[j][1] + dy, own[j][2] + dz) : this.N[v]; }
    }
    return true;
  }
  /**
   * What a face bone would have to move to do as the weights w do to the skin it carries, best fitted: [x, y, z] metres in the mesh's space.
   * (One's own measured movement is added over what the face makes by itself: js/face-creases.js.)
   */
  asBone(bone, w) {
    const c = (this.carried ??= new Map()); if (!c.has(bone)) c.set(bone, this.nodes.map(([v]) => { let s = 0; for (let j = 0; j < 4; j++) if (((this.mesh.boneIdx[v] >>> (8 * j)) & 255) === bone) s += ((this.mesh.weights[v] >>> (8 * j)) & 255) / 255; return s; }));
    const h = c.get(bone), n = h.reduce((s, x) => s + x * x, 0), o = [0, 0, 0]; if (!n) return o;
    for (const [name, x] of Object.entries(w)) { const s = this.shapes.get(name); s?.node.forEach((i, j) => { for (let a = 0; a < 3; a++) o[a] += (h[i] * x * s.move[3 * j + a]) / n; }); }
    return o;
  }
}
/**
 * One's own measured movement (av.ownFace.add: js/face-creases.js) is what was wanted less what the bones make of the same values; the shapes make
 * more of it by themselves, so less is to be added. made(v, S, sg): the bones' own, beside: what they still do with the
 * shapes (js/pose-tools.js faceNudges, besideShapes), F: the bones by name.
 */
export function addedOver(shapes, own, made, beside, F) {
  return own.add.map((add, e) => {
    const vals = own.values(e), w = shapeWeights(vals), rig = made(vals, 'Left', 1), still = beside(vals, 'Left', 1), o = {};
    for (const k in add) {
      const b = F['L' + k], m = !/^lid/.test(k) && b >= 0 ? shapes.asBone(b, w).map((x) => x * 1000) : null;   // (the mesh stands z up, facing -y)
      o[k] = m ? add[k].map((x, c) => { const s = Math.sign(x), has = [m[0], m[2], -m[1]][c] + (still[k]?.[c] ?? 0); return s * Math.max(0, s * (x + rig[k][c] - has)); }) : add[k];
    }
    return o;
  });
}
/** An avatar's shapes: fetched when first wanted; av.shapes is null until then, and for good if its head has none. */
export function wantShapes(av) {
  const mesh = av.mesh; if (av.shapesOf === mesh) return; av.shapesOf = mesh; av.shapes = null;
  loadShapes(headOf(av)).then((d) => { if (!d || av.mesh !== mesh) return; const s = new FaceShapes(mesh, d); if (s.found < 0.8) { console.warn(`face shapes: ${av.body} matches only ${Math.round(100 * s.found)} %`); return; } av.shapes = s; });
}
