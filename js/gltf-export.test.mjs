// The glTF a figure is saved as (js/gltf-export.js): read back by glTF's own rules, every vertex is where the game puts it, at rest and in movement.
//   node js/gltf-export.test.mjs
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { applyGarments, Avatar, cutAtWaist, decodeMeshFile, OUTFITS } from './avatar.js';
import { hungSkirt, writeGlb } from './gltf-export.js';
import { composeTRS, multiply } from './mat4.js';
import { bindClip, computeSkinMatrices, createPose, createSkinScratch, decodeAnimFile, resetPose, sampleClip } from './splat-format.js';

const root = new URL('..', import.meta.url), bytes = (f) => { const b = readFileSync(new URL(f, root)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const N = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }, T = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };

function read(glb) {
  const dv = new DataView(glb.buffer, glb.byteOffset, glb.length); assert.equal(dv.getUint32(0, true), 0x46546c67); assert.equal(dv.getUint32(8, true), glb.length);
  const jl = dv.getUint32(12, true), json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jl))), bin = glb.slice(20 + jl + 8); assert.equal(jl % 4, 0); assert.equal(bin.length, json.buffers[0].byteLength);
  const get = (i) => { const a = json.accessors[i], v = json.bufferViews[a.bufferView], C = T[a.componentType], n = N[a.type] * a.count; assert.equal(v.byteOffset % 4, 0); assert.ok(n * C.BYTES_PER_ELEMENT <= v.byteLength); const q = new C(bin.buffer, v.byteOffset, n); return a.normalized ? Float32Array.from(q, (x) => Math.max(-1, x / (C === Int16Array ? 32767 : 255))) : q; };
  return { json, get };
}
/** What a glTF reader must refuse, or a validator complains of. */
function rules({ json, get }) {
  const parents = new Map(); json.nodes.forEach((n, i) => n.children?.forEach((c) => { assert.ok(!parents.has(c), 'one parent each'); parents.set(c, i); }));
  for (const n of json.nodes) if (n.rotation) assert.ok(Math.abs(Math.hypot(...n.rotation) - 1) < 1e-5, 'a unit turn');
  for (const m of json.meshes) for (const p of m.primitives) {
    const A = p.attributes, count = json.accessors[A.POSITION].count, idx = get(p.indices), w = get(A.WEIGHTS_0), j = get(A.JOINTS_0), nr = get(A.NORMAL), pos = get(A.POSITION);
    for (const a of Object.values(A)) assert.equal(json.accessors[a].count, count); assert.equal(idx.length % 3, 0); for (const i of idx) assert.ok(i < count); for (const x of pos) assert.ok(Number.isFinite(x));
    for (let v = 0; v < count; v++) {
      let s = 0; for (let k = 0; k < 4; k++) { s += w[4 * v + k]; assert.ok(j[4 * v + k] < json.skins[0].joints.length); if (!w[4 * v + k]) assert.equal(j[4 * v + k], 0); } assert.ok(Math.abs(s - 1) < 1e-5, 'weights add up to 1');
      assert.ok(Math.abs(Math.hypot(nr[3 * v], nr[3 * v + 1], nr[3 * v + 2]) - 1) < 1e-4, 'unit normals');
    }
    assert.ok(p.material < json.materials.length);
    let against = 0; for (let t = 0; t < idx.length; t += 3) { const [a, b, c] = [3 * idx[t], 3 * idx[t + 1], 3 * idx[t + 2]], e = [0, 1, 2].map((k) => pos[b + k] - pos[a + k]), f = [0, 1, 2].map((k) => pos[c + k] - pos[a + k]); if ([0, 1, 2].reduce((q, k) => q + (e[(k + 1) % 3] * f[(k + 2) % 3] - e[(k + 2) % 3] * f[(k + 1) % 3]) * (nr[a + k] + nr[b + k] + nr[c + k]), 0) < -1e-7) against++; } assert.equal(against, 0, 'each triangle faces as its normals do');
  }
  for (const a of json.animations ?? []) {
    const seen = new Set(); for (const c of a.channels) { const k = `${c.target.node} ${c.target.path}`; assert.ok(!seen.has(k)); seen.add(k); }
    for (const s of a.samplers) { const t = get(s.input); assert.equal(json.accessors[s.input].min[0], 0); for (let i = 1; i < t.length; i++) assert.ok(t[i] > t[i - 1], 'times go up'); assert.equal(json.accessors[s.output].count, t.length); }
  }
  return parents;
}
/** Where a mesh's vertices are by glTF's rules at time t of an animation (null: at rest). */
function place(G, parents, mesh, anim, t) {
  const { json, get } = G, now = json.nodes.map((n) => ({ t: n.translation ?? [0, 0, 0], q: n.rotation ?? [0, 0, 0, 1], s: n.scale ?? [1, 1, 1] }));
  if (anim) for (const c of anim.channels) {
    const s = anim.samplers[c.sampler], T = get(s.input), V = get(s.output), n = V.length / T.length; let i = 0; while (i < T.length - 2 && T[i + 1] <= t) i++; const f = (t - T[i]) / (T[i + 1] - T[i]);
    let v = Array.from({ length: n }, (_, k) => V[n * i + k] + (V[n * (i + 1) + k] - V[n * i + k]) * f); if (n === 4) { const l = Math.hypot(...v); v = v.map((x) => x / l); }
    now[c.target.node][{ rotation: 'q', translation: 't', scale: 's' }[c.target.path]] = v;
  }
  const W = [], world = (i) => (W[i] ??= parents.has(i) ? multiply(world(parents.get(i)), composeTRS(now[i].t, now[i].q, now[i].s)) : composeTRS(now[i].t, now[i].q, now[i].s));
  const S = json.skins[0], I = get(S.inverseBindMatrices), M = S.joints.map((n, k) => multiply(world(n), I.subarray(16 * k, 16 * k + 16))), A = json.meshes[mesh].primitives[0].attributes;
  return skinned(get(A.POSITION), (v, k) => [get.j[4 * v + k], get.w[4 * v + k]], M, get.j = get(A.JOINTS_0), get.w = get(A.WEIGHTS_0));
}
function skinned(P, at, M) {
  const o = new Float32Array(P.length);
  for (let v = 0; v < P.length / 3; v++) for (let k = 0; k < 4; k++) { const [b, w] = at(v, k); if (w) for (let r = 0; r < 3; r++) o[3 * v + r] += w * (M[b][r] * P[3 * v] + M[b][4 + r] * P[3 * v + 1] + M[b][8 + r] * P[3 * v + 2] + M[b][12 + r]); }
  return o;
}
const most = (a, b) => a.reduce((m, x, i) => Math.max(m, Math.abs(x - b[i])), 0);
const whole = (m, position = m.position) => ({ part: 'Figure', position, normal: m.normal, uv: m.uv, boneIdx: m.boneIdx, weights: m.weights, index: m.index, material: 0 });
const lift = (f) => decodeAnimFile(bytes(f));

for (const [body, files] of [['sports_male_01', ['data/clips/m_walk_neutral.anim.bin', 'data/clips/m_crouch_in.anim.bin', 'data/clips/library/m_idle_drunk_01.anim.bin']], ['sports_female_01', ['data/clips/f_cmu_bend_pickup.anim.bin']]]) {
  const m = decodeMeshFile(bytes(`data/bodies/${body}.mesh.bin`)), clips = files.map((f) => ({ name: f, clip: lift(f) }));
  const G = read(writeGlb({ name: body, mesh: m, surfaces: [whole(m)], materials: [{ name: 'x' }], clips })), parents = rules(G); assert.equal(G.json.animations.length, files.length);
  const pose = createPose(m.skeleton), skin = new Float32Array(16 * m.skeleton.bones.length), scratch = createSkinScratch(m.skeleton.bones.length);
  const game = () => { computeSkinMatrices(m, pose, skin, scratch); const M = m.skeleton.bones.map((_, i) => skin.subarray(16 * i, 16 * i + 16)); return skinned(m.position, (v, k) => [(m.boneIdx[v] >> (8 * k)) & 255, ((m.weights[v] >> (8 * k)) & 255) / 255], M); };
  resetPose(m.skeleton, pose); assert.ok(most(place(G, parents, 0, null), game()) < 1e-3, 'at rest');
  clips.forEach(({ name, clip }, c) => {
    for (const u of [0, 0.31, 0.77]) { const t = u * clip.duration; resetPose(m.skeleton, pose); sampleClip(clip, bindClip(clip, m.skeleton), t, pose); const d = most(place(G, parents, 0, G.json.animations[c], t), game()); assert.ok(d < 2e-3, `${name} at ${t}: ${d} m off`); }
  });
  // the hips lower by foot
  const g = read(writeGlb({ name: body, mesh: m, surfaces: [whole(m)], materials: [{ name: 'x' }], clips: [{ name: 'a', clip: clips[0].clip, foot: 0.1 }] })), a = place(G, parents, 0, G.json.animations[0], 0.5), b = place(g, rules(g), 0, g.json.animations[0], 0.5);
  for (let v = 0; v < a.length; v += 300) { assert.ok(Math.abs(a[v + 1] - b[v + 1] - 0.1) < 1e-4); assert.ok(Math.abs(a[v] - b[v]) < 1e-4); }
  console.log(body, 'as in the game, at rest and moving');
}
// skirts: hung at rest, clear of the floor, tied to hips and legs only
for (const [name, body] of [['groom', 'sports_male_01'], ['alewife', 'sports_female_01'], ['nun', 'sports_female_01']]) {
  const o = OUTFITS[name], garments = JSON.parse(readFileSync(new URL(o.garments, root))); let m = decodeMeshFile(bytes(`data/bodies/${body}.mesh.bin`)); const bi = m.materials.findIndex((q) => /body/i.test(q.name)); m = applyGarments(m, garments, bi, o.sheer); if (o.skirt.attach) m = cutAtWaist(m, bi, o.skirt.hang);
  const av = new Avatar(name, m, []); av.outfit = o; const s = hungSkirt(av), G = read(writeGlb({ name, mesh: m, surfaces: [whole(m), { part: 'Skirt', ...s, material: 0 }], materials: [{ name: 'x' }] })), P = place(G, rules(G), 1, null);
  let low = Infinity, high = -Infinity; for (let i = 1; i < P.length; i += 3) { low = Math.min(low, P[i]); high = Math.max(high, P[i]); } console.log(name, `skirt from ${low.toFixed(2)} to ${high.toFixed(2)} m`); assert.ok(low > -0.01 && high > 0.8 && high < 1.3 && high - low > 0.8 * o.skirt.length);
}
