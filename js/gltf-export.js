/**
 * A figure saved as glTF 2.0 (one .glb file), for Blender and other tools (Dave, 30 Dec: "Yes, start on the glTF export"; docs in
 * docs/formats.md): its mesh with skeleton and pictures, clothes and hat, and any of its movements, each an animation. No extensions.
 *
 *   writeGlb({ name, mesh, clips, ... })    the file itself, from plain data (Node too)
 *   figureGlb(av, { clips, tint, hat })     a dressed Avatar as it is in the page: its pictures composed, its skirt hung
 *
 * What differs from the figure in the game: lengths are metres throughout (Rocketbox's bones are in centimetres under a scale of 0.01);
 * the simulated skirt is hung once and follows the hips and legs; strands of hair are left out.
 */
import { decodeOctNormal } from './splat-format.js';
import { cardNormals } from './hair-colour.js';
import { invert, multiply } from './mat4.js';
import { sourceOf } from './pixels.js';
import { Skirt, underGown } from './skirt.js';

const FLOAT = 5126, U32 = 5125, U16 = 5123, U8 = 5121, I16 = 5122;
const len3 = (m, o) => Math.hypot(m[o], m[o + 1], m[o + 2]);

/** A rigid matrix (with one scale for all) as { t, q, s }. */
export function decompose(m) {
  const s = len3(m, 0), r = [0, 1, 2].map((c) => [0, 1, 2].map((k) => m[4 * c + k] / s)), at = (row, col) => r[col][row], tr = at(0, 0) + at(1, 1) + at(2, 2); let q;
  if (tr > 0) { const k = 2 * Math.sqrt(1 + tr); q = [(at(2, 1) - at(1, 2)) / k, (at(0, 2) - at(2, 0)) / k, (at(1, 0) - at(0, 1)) / k, k / 4]; }
  else {
    const i = at(0, 0) > at(1, 1) && at(0, 0) > at(2, 2) ? 0 : at(1, 1) > at(2, 2) ? 1 : 2, j = (i + 1) % 3, l = (i + 2) % 3, k = 2 * Math.sqrt(1 + at(i, i) - at(j, j) - at(l, l));
    q = [0, 0, 0, (at(l, j) - at(j, l)) / k]; q[i] = k / 4; q[j] = (at(j, i) + at(i, j)) / k; q[l] = (at(l, i) + at(i, l)) / k;
  }
  const l = Math.hypot(...q); return { t: [m[12], m[13], m[14]], q: q.map((x) => x / l), s };
}
const turn = ([x, y, z, w], v) => { const c = [y * v[2] - z * v[1] + w * v[0], z * v[0] - x * v[2] + w * v[1], x * v[1] - y * v[0] + w * v[2]]; return [v[0] + 2 * (y * c[2] - z * c[1]), v[1] + 2 * (z * c[0] - x * c[2]), v[2] + 2 * (x * c[1] - y * c[0])]; };

/** The file being put together: its binary part, views and accessors. */
class Bin {
  constructor() { this.parts = []; this.size = 0; this.views = []; this.accessors = []; }
  view(a, target) {
    const b = new Uint8Array(a.buffer, a.byteOffset, a.byteLength), v = { buffer: 0, byteOffset: this.size, byteLength: b.length }; if (target) v.target = target;
    this.parts.push(b); this.size += b.length; const pad = -this.size & 3; if (pad) { this.parts.push(new Uint8Array(pad)); this.size += pad; }
    return this.views.push(v) - 1;
  }
  add(a, type, componentType, { normalized, target, range } = {}) {
    const n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type], acc = { bufferView: this.view(a, target), componentType, count: a.length / n, type }; if (normalized) acc.normalized = true;
    if (range) { acc.min = Array(n).fill(Infinity); acc.max = Array(n).fill(-Infinity); for (let i = 0; i < a.length; i++) { const c = i % n; if (a[i] < acc.min[c]) acc.min[c] = a[i]; if (a[i] > acc.max[c]) acc.max[c] = a[i]; } }
    return this.accessors.push(acc) - 1;
  }
}

/** Four bytes to a number, as four numbers. */
const bytes = (a) => { const o = new Uint8Array(4 * a.length); for (let i = 0; i < a.length; i++) for (let k = 0; k < 4; k++) o[4 * i + k] = (a[i] >> (8 * k)) & 255; return o; };
/** The weights as glTF wants them: adding up to 255 exactly, and no bone named where there is none. */
function joints(boneIdx, weights) {
  const j = bytes(boneIdx), w = bytes(weights);
  for (let o = 0; o < w.length; o += 4) {
    let sum = 0, big = 0; for (let k = 0; k < 4; k++) { sum += w[o + k]; if (w[o + k] > w[o + big]) big = k; }
    if (!sum) w[o] = 255; else if (sum !== 255) w[o + big] += 255 - sum;
    for (let k = 0; k < 4; k++) if (!w[o + k]) j[o + k] = 0;
    for (let k = 1; k < 4; k++) for (let i = 0; i < k; i++) if (w[o + k] && w[o + i] && j[o + k] === j[o + i]) { w[o + i] += w[o + k]; w[o + k] = 0; j[o + k] = 0; }   // (a bone named once only)
  }
  return { j, w };
}

/**
 * name; mesh: decodeMeshFile's (js/avatar.js), rest space; surfaces: [{ name, position, normal (octahedral), uv, boneIdx, weights, index, material }]: what is drawn,
 * those that share the same arrays sharing them in the file; materials: [{ name, image: index | null, colour (linear), alpha: 'MASK' | 'BLEND' | undefined, opacity, rough }];
 * images: [{ data: Uint8Array, type }]; clips: [{ name, clip: decodeAnimFile's, foot: how far it holds the feet too high (m), extras }]; copyright; extras.
 */
export function writeGlb({ name, mesh, surfaces, materials, images = [], clips = [], copyright, extras }) {
  const B = new Bin(), bones = mesh.skeleton.bones, scaleOf = (b) => len3(b.rootParentWorld, 0), root = bones.findIndex((b) => b.parent < 0), s = scaleOf(bones[root]);
  if (bones.some((b) => b.parent < 0 && b !== bones[root])) throw new Error('more than one root bone');
  // all in the display's space, y up, the feet at 0: the points turned, and what the first bone hangs from taken into it (Blender builds the
  // resting skeleton from the inverse matrices alone, and left the figure floating at its hips' height); the scale taken into the bones' lengths
  const top = decompose(multiply(mesh.modelMat, bones[root].rootParentWorld));
  const hung = (i, p) => (i === root ? turn(top.q, p.map((x) => x * s)).map((x, k) => x + top.t[k]) : p.map((x) => x * s)), turned = (i, q) => (i === root ? norm4(times4(top.q, q)) : q);
  const back = invert(mesh.modelMat), nodes = bones.map((b, i) => ({ name: b.name, translation: hung(i, [...b.restPos]), rotation: turned(i, norm4([...b.restQuat])) }));
  bones.forEach((b, i) => { const c = [...b.restScale]; if (c.some((x) => Math.abs(x - 1) > 1e-5)) nodes[i].scale = c; if (b.parent >= 0) (nodes[b.parent].children ??= []).push(i); });
  const inverse = new Float32Array(16 * bones.length);
  bones.forEach((b, i) => { const m = multiply(b.boneInverse, back); for (let k = 0; k < 16; k++) inverse[16 * i + k] = k % 4 === 3 ? (k === 15 ? 1 : 0) : m[k] * s; });
  const armature = nodes.push({ name: 'Armature', children: [root] }) - 1;

  const M = mesh.modelMat, upright = (P, place) => { const o = new Float32Array(P.length); for (let i = 0; i < P.length; i += 3) for (let k = 0; k < 3; k++) o[i + k] = M[k] * P[i] + M[4 + k] * P[i + 1] + M[8 + k] * P[i + 2] + place * M[12 + k]; return o; };
  const FACES = new Map(), faces = (n) => FACES.get(n) ?? FACES.set(n, {}).get(n);   // (a key of its own beside the array's)
  const done = new Map(), once = (a, f) => { if (!done.has(a)) done.set(a, f()); return done.get(a); };
  // (each triangle faced as its normals are: other tools turn a two-sided surface's normal by its winding, which hair cards and skirts here had the wrong way about)
  const faced = (u) => {
    const P = u.position, I = Uint32Array.from(u.index), v = [0, 1, 2], N = once(faces(u.normal), () => { const n = new Float32Array(3 * u.normal.length); for (let i = 0; i < u.normal.length; i++) n.set(decodeOctNormal(u.normal[i]), 3 * i); return n; });
    for (let t = 0; t < I.length; t += 3) {
      const [a, b, c] = [3 * I[t], 3 * I[t + 1], 3 * I[t + 2]], e = v.map((k) => P[b + k] - P[a + k]), f = v.map((k) => P[c + k] - P[a + k]), g = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
      if (v.reduce((q, k) => q + g[k] * (N[a + k] + N[b + k] + N[c + k]), 0) < 0) { const q = I[t + 1]; I[t + 1] = I[t + 2]; I[t + 2] = q; }
    }
    return I;
  };
  const meshes = [], drawn = [], groups = new Map(); for (const u of surfaces) { if (!u.index.length) continue; const k = u.part ?? u.name; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(u); }
  for (const [part, list] of groups) {
    meshes.push({ name: part, primitives: list.map((u) => {
      const w = once(u.weights, () => { const { j, w } = joints(u.boneIdx, u.weights); return [B.add(j, 'VEC4', U8, { target: 34962 }), B.add(w, 'VEC4', U8, { normalized: true, target: 34962 })]; });
      const index = faced(u);
      return { attributes: {
        POSITION: once(u.position, () => B.add(upright(u.position, 1), 'VEC3', FLOAT, { target: 34962, range: true })),
        NORMAL: once(u.normal, () => { const n = new Float32Array(3 * u.normal.length); for (let i = 0; i < u.normal.length; i++) n.set(decodeOctNormal(u.normal[i]), 3 * i); return B.add(upright(n, 0), 'VEC3', FLOAT, { target: 34962 }); }),
        TEXCOORD_0: once(u.uv, () => B.add(u.uv, 'VEC2', FLOAT, { target: 34962 })), JOINTS_0: w[0], WEIGHTS_0: w[1] },
      indices: u.position.length / 3 < 65535 ? B.add(Uint16Array.from(index), 'SCALAR', U16, { target: 34963 }) : B.add(Uint32Array.from(index), 'SCALAR', U32, { target: 34963 }), material: u.material };
    }) });
    drawn.push(nodes.push({ name: part, mesh: meshes.length - 1, skin: 0 }) - 1);
  }

  const animations = clips.map(({ name, clip, foot = 0, extras }) => {
    const F = clip.frames, times = B.add(Float32Array.from({ length: F }, (_, f) => clip.duration * f / (F - 1)), 'SCALAR', FLOAT, { range: true }), samplers = [], channels = [], byName = new Map(bones.map((b, i) => [b.name, i]));
    const put = (node, path, output) => { samplers.push({ input: times, output, interpolation: 'LINEAR' }); channels.push({ sampler: samplers.length - 1, target: { node, path } }); };
    const bone = (list, k) => byName.get(clip.boneNames[list[k]]);
    const R = clip.rotBones.length, P = clip.posBones.length, S = clip.sclBones.length;
    for (let k = 0; k < R; k++) {
      const b = bone(clip.rotBones, k); if (b === undefined) continue; const q = new Int16Array(4 * F); let was = null;
      for (let f = 0; f < F; f++) { const o = 4 * (f * R + k); let v = turned(b, norm4([clip.rot[o], clip.rot[o + 1], clip.rot[o + 2], clip.rot[o + 3]])); if (was && v.reduce((a, x, i) => a + x * was[i], 0) < 0) v = v.map((x) => -x); was = v; for (let c = 0; c < 4; c++) q[4 * f + c] = Math.round(v[c] * 32767); }
      put(b, 'rotation', B.add(q, 'VEC4', I16, { normalized: true }));
    }
    // (the feet set on the floor, as the game does: the hips lower by foot)
    const down = [0, -foot, 0]; let lowered = !foot;
    for (let k = 0; k < P; k++) {
      const b = bone(clip.posBones, k); if (b === undefined) continue; const p = new Float32Array(3 * F), d = b === root ? down : [0, 0, 0]; if (b === root) lowered = true;
      for (let f = 0; f < F; f++) { const o = 3 * (f * P + k), q = hung(b, [clip.pos[o], clip.pos[o + 1], clip.pos[o + 2]]); for (let c = 0; c < 3; c++) p[3 * f + c] = q[c] + d[c]; }
      put(b, 'translation', B.add(p, 'VEC3', FLOAT));
    }
    if (!lowered) { const p = new Float32Array(3 * F); for (let i = 0; i < p.length; i++) p[i] = nodes[root].translation[i % 3] + down[i % 3]; put(root, 'translation', B.add(p, 'VEC3', FLOAT)); }
    for (let k = 0; k < S; k++) {
      const b = bone(clip.sclBones, k); if (b === undefined) continue; const p = new Float32Array(3 * F); let plain = true;
      for (let f = 0; f < F; f++) for (let c = 0; c < 3; c++) { p[3 * f + c] = clip.scl[3 * (f * S + k) + c]; if (Math.abs(p[3 * f + c] - bones[b].restScale[c]) > 1e-4) plain = false; }
      if (!plain) put(b, 'scale', B.add(p, 'VEC3', FLOAT));
    }
    return { name, samplers, channels, ...(extras && { extras }) };
  }).filter((a) => a.channels.length);

  const pics = images.map((im) => ({ name: im.name, bufferView: B.view(im.data), mimeType: im.type }));
  const json = {
    asset: { version: '2.0', generator: 'scenery js/gltf-export.js', ...(copyright && { copyright }), ...(extras && { extras }) }, scene: 0, scenes: [{ name, nodes: [armature, ...drawn] }], nodes, meshes,
    skins: [{ name, joints: bones.map((_, i) => i), skeleton: armature, inverseBindMatrices: B.add(inverse, 'MAT4', FLOAT) }],
    materials: materials.map((m) => ({
      name: m.name, doubleSided: true, pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: m.rough ?? 0.85, baseColorFactor: [...(m.colour ?? [1, 1, 1]), m.opacity ?? 1], ...(m.image >= 0 && { baseColorTexture: { index: m.image } }) },
      ...(m.alpha && { alphaMode: m.alpha }), ...(m.alpha === 'MASK' && { alphaCutoff: 0.5 })
    })),
    ...(pics.length && { images: pics, samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 10497, wrapT: 10497 }], textures: pics.map((_, i) => ({ sampler: 0, source: i })) }), ...(animations.length && { animations }),
    accessors: B.accessors, bufferViews: B.views, buffers: [{ byteLength: B.size }]
  };
  const text = new TextEncoder().encode(JSON.stringify(json)), jl = (text.length + 3) & ~3, out = new Uint8Array(12 + 8 + jl + 8 + B.size), dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true); dv.setUint32(12, jl, true); dv.setUint32(16, 0x4e4f534a, true);
  out.fill(32, 20, 20 + jl); out.set(text, 20); let o = 20 + jl; dv.setUint32(o, B.size, true); dv.setUint32(o + 4, 0x004e4942, true); o += 8; for (const p of B.parts) { out.set(p, o); o += p.length; }
  return out;
}
const times4 = ([ax, ay, az, aw], [bx, by, bz, bw]) => [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];
const norm4 = (q) => { const l = Math.hypot(...q) || 1; return q.map((x) => x / l); };

const SOFT = 0.03;   // how softly cloth passes from one part of the body to the next (m)
/**
 * The outfit's skirt hung on the figure at rest and tied to the bones for tools without our cloth: each point with the skin
 * nearest it. null: none.
 */
export function hungSkirt(av, seconds = 1.5) {
  const k = av.outfit?.skirt; if (!k) return null;
  const two = new av.constructor(av.body, av.mesh, []); two.outfit = av.outfit; let cloth;
  const sk = new Skirt({ setCloth(_, c) { if (c) cloth = c; }, updateCloth() {} }, two, {}, { ...k, mode: k.damp ? 'sheet' : 'verlet' }); sk.flutePhase = 0;
  for (let t = 0; t < seconds; t += 1 / 60) { two.update(0, 1 / 60); sk.update(1 / 60); }
  // each point of cloth goes with the skin nearest it, softly: hips, thighs or shins, both legs' between them
  const m = av.mesh, bones = m.skeleton.bones, id = (n) => bones.findIndex((b) => b.name === `Bip01 ${n}`), to = [id('Pelvis'), id('L Thigh'), id('R Thigh'), id('L Calf'), id('R Calf')], P = cloth.position, n = P.length / 3, skin = [];
  const z0 = invert(bones[to[0]].boneInverse)[14] + 0.2, of = bones.map((b) => { const k = to.indexOf(bones.indexOf(b)); return k > 0 ? k : /^Bip01 ([LR]) (Foot|Toe)/.test(b.name) ? (b.name[6] === 'L' ? 3 : 4) : 0; }), arm = bones.map((b) => /Arm|Forearm|Hand|Finger|Clavicle/.test(b.name));
  for (let v = 0; v < (m.baseV ?? m.V); v++) {
    if (m.position[3 * v + 2] > z0) continue; const w = [0, 0, 0, 0, 0]; let no = false;
    for (let k = 0; k < 32; k += 8) { const a = (m.weights[v] >> k) & 255, b = (m.boneIdx[v] >> k) & 255; if (a && arm[b]) no = true; w[of[b]] += a / 255; } if (!no) skin.push([m.position[3 * v], m.position[3 * v + 1], m.position[3 * v + 2], w]);
  }
  const boneIdx = new Uint32Array(n), weights = new Uint32Array(n), d = new Float32Array(skin.length);
  for (let v = 0; v < n; v++) {
    let near = Infinity; const w = [0, 0, 0, 0, 0]; skin.forEach((q, i) => { d[i] = Math.hypot(q[0] - P[3 * v], q[1] - P[3 * v + 1], q[2] - P[3 * v + 2]); if (d[i] < near) near = d[i]; });
    skin.forEach((q, i) => { const e = (d[i] - near) / SOFT; if (e < 3) { const g = Math.exp(-0.5 * e * e); for (let k = 0; k < 5; k++) w[k] += g * q[3][k]; } });
    const four = w.map((x, k) => [to[k], x]).sort((a, b) => b[1] - a[1]).slice(0, 4), sum = four.reduce((a, q) => a + q[1], 0); let rest = 255;
    for (let i = 3; i >= 0; i--) { const q = i ? Math.round(255 * four[i][1] / sum) : rest; rest -= q; if (q) { boneIdx[v] |= four[i][0] << (8 * i); weights[v] |= q << (8 * i); } }
  }
  const index = []; for (let t = 0; t < cloth.index.length; t += 3) { const [a, b, c] = cloth.index.subarray(t, t + 3); if (a !== b && b !== c && a !== c) index.push(a, b, c); }   // (cells left out under an apron)
  return { position: P.slice(), normal: cloth.normal.slice(), uv: cloth.uv, boneIdx: boneIdx.map((x) => x >>> 0), weights: weights.map((x) => x >>> 0), index };
}

const L8 = Float32Array.from({ length: 256 }, (_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const to8 = (x) => Math.round(255 * Math.min(1, x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055));
/** A bitmap as a file's bytes; mask: its alpha is where the skin is (js/avatar.js), which takes the tint and is then dropped. */
async function picture(bitmap, name, { mask = false, tint = null } = {}) {
  const c = new OffscreenCanvas(bitmap.width, bitmap.height), x = c.getContext('2d', { willReadFrequently: true }), src = sourceOf(bitmap); let im;
  if (src) im = new ImageData(new Uint8ClampedArray(src.data), src.width, src.height); else { x.drawImage(bitmap, 0, 0); im = x.getImageData(0, 0, c.width, c.height); }
  const d = im.data; let holes = false;
  if (mask) for (let i = 0; i < d.length; i += 4) { const a = d[i + 3] / 255; if (tint && a) for (let k = 0; k < 3; k++) d[i + k] = to8(L8[d[i + k]] * (1 + (tint[k] - 1) * a)); d[i + 3] = 255; }
  else for (let i = 3; i < d.length && !holes; i += 4) holes = d[i] < 255;
  x.putImageData(im, 0, 0); const type = holes ? 'image/png' : 'image/jpeg';
  return { name, type, data: new Uint8Array(await (await c.convertToBlob({ type, quality: 0.92 })).arrayBuffer()) };
}

/**
 * A dressed figure as it stands in the page. clips: [{ name, clip, foot, extras }]; tint: its skin's (skinTint); hat: { fit (js/hats.js fitHat), image, name };
 * bald: its hair cards left out. -> { glb: Uint8Array, vertices, triangles }
 */
export async function figureGlb(av, { name = av.body, clips = [], tint = null, hat = null, bald = av.bald, copyright, extras } = {}) {
  const m = av.mesh, scalp = m.materials.some((q) => q.flags & 2) && cardNormals(m), position = hat?.fit?.worn ?? av.ownPositions ?? m.position, index = (av.outfit?.skirt?.feet && underGown(m)) || m.index, materials = [], images = [], surfaces = [], seen = new Map();
  const share = async (bitmap, label, o) => { const k = seen.get(bitmap); if (k !== undefined) return k; images.push(await picture(bitmap, label, o)); seen.set(bitmap, images.length - 1); return images.length - 1; };
  for (const [i, mt] of m.materials.entries()) {
    const cards = !!(mt.flags & 2);   // (hair cards lit as the scalp beneath them: by their own normals they are black slivers)
    if (cards && bald) continue; const bitmap = av.ownImages?.[i] ?? av.images[i];
    const tri = []; for (let t = mt.first; t < mt.first + mt.count; t += 3) { const [a, b, c] = [index[t], index[t + 1], index[t + 2]]; if (a !== b && b !== c && a !== c) tri.push(a, b, c); } if (!tri.length) continue;
    materials.push({ name: mt.name, image: bitmap ? await share(bitmap, mt.name, { mask: !cards, tint }) : -1, rough: 0.85, ...(cards ? { alpha: 'MASK' } : mt.sheer ? { alpha: 'BLEND', opacity: mt.sheer } : {}) });
    surfaces.push({ part: 'Figure', position, normal: (cards && scalp) || m.normal, uv: m.uv, boneIdx: m.boneIdx, weights: m.weights, index: tri, material: materials.length - 1 });
  }
  const skirt = hungSkirt(av);
  if (skirt) { materials.push({ name: 'skirt', image: av.skirtImage ? await share(av.skirtImage, 'skirt', { mask: true }) : -1, colour: av.skirtImage ? undefined : av.outfit.skirt.colour, rough: 0.9 }); surfaces.push({ part: 'Skirt', ...skirt, material: materials.length - 1 }); }
  if (hat?.fit) { materials.push({ name: hat.name ?? 'hat', image: await share(hat.image, hat.name ?? 'hat', { mask: true }), rough: 0.9 }); surfaces.push({ part: 'Hat', ...hat.fit, material: materials.length - 1 }); }
  return { glb: writeGlb({ name, mesh: m, surfaces, materials, images, clips, copyright, extras }), triangles: surfaces.reduce((a, u) => a + u.index.length / 3, 0) };
}
