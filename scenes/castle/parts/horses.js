// The castle's horses (Dave, 13 Dec: "Yes, into the game"; notes/gemini-prompts.md, "The horses"). Each coat is a
// mesh made by py/blender/horse_rig.py --game: the shape TripoSG made from Dave's pictures, painted from them, with
// Quaternius's horse skeleton (CC0) fitted inside it; and his animations baked there into skin matrices, frame by
// frame. A horse is drawn through the figures' own path in js/mesh-gpu.js (addAvatar), playing its clip as a baked
// table on the GPU, as the crowd's walkers do: no pose work on the CPU.
//
//   <coat>.horse.bin:  'HRSE', u32 version 1, V, I, B; then f32 position[3V] (the model frame: y up, the nose toward
//                      +z, the left side +x, standing on y = 0), u32 normal[V] (octahedral, 2 x snorm16), f32 uv[2V],
//                      u32 bone indices[V] (4 x u8), u32 weights[V] (4 x u8, summing to 255), u32 index[I]
//   <coat>.png:        its colours
//   <coat>-<clip>.clip.bin: 'HCLP', u32 version 1, n frames, B bones, f32 duration; f32 frames[n x B x 16]
//                      (column-major skin matrices: rest model frame to posed)
//
// A site lists them in `animals`: [{ kind: 'horse', coat, at: [x, z], yaw (degrees, 0: facing +z), clip, scale,
// tint: [r, g, b], phase (s) }].

import { composeTRS } from '../../../js/mat4.js';

const DIR = 'data/horses/';
const coats = new Map();

async function fetchBuf(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r.arrayBuffer();
}

function decodeHorse(buf) {
  const dv = new DataView(buf);
  if (String.fromCharCode(...new Uint8Array(buf, 0, 4)) !== 'HRSE') throw new Error('not a horse mesh');
  const [ver, V, I, B] = [4, 8, 12, 16].map((o) => dv.getUint32(o, true));
  if (ver !== 1) throw new Error(`horse mesh version ${ver}`);
  let o = 20;
  const take = (T, n) => { const a = new T(buf.slice(o, o + n * T.BYTES_PER_ELEMENT)); o += n * T.BYTES_PER_ELEMENT; return a; };
  const position = take(Float32Array, 3 * V), normal = take(Uint32Array, V), uv = take(Float32Array, 2 * V);
  const boneIdx = take(Uint32Array, V), weights = take(Uint32Array, V), index = take(Uint32Array, I);
  return { V, I, position, normal, uv, boneIdx, weights, index, skeleton: { bones: Array.from({ length: B }, () => ({})) },
    materials: [{ first: 0, count: I, flags: 0, name: 'horse' }] };
}

function decodeClip(buf) {
  const dv = new DataView(buf);
  if (String.fromCharCode(...new Uint8Array(buf, 0, 4)) !== 'HCLP') throw new Error('not a horse clip');
  const n = dv.getUint32(8, true), bones = dv.getUint32(12, true), duration = dv.getFloat32(16, true);
  return { frames: new Float32Array(buf.slice(20, 20 + n * bones * 64)), n, bones, duration };
}

/** A coat's mesh, picture and the clips asked for (loaded once, shared). */
function loadCoat(coat, clipNames) {
  let c = coats.get(coat);
  if (!c) {
    c = (async () => {
      const [mesh, img] = await Promise.all([
        fetchBuf(`${DIR}${coat}.horse.bin`).then(decodeHorse),
        fetch(`${DIR}${coat}.png`).then((r) => { if (!r.ok) throw new Error(`${DIR}${coat}.png: HTTP ${r.status}`); return r.blob(); })
          .then((b) => createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }))
      ]);
      return { mesh, images: [img], clips: new Map() };
    })();
    coats.set(coat, c);
  }
  return c.then(async (d) => {
    await Promise.all(clipNames.filter((k) => !d.clips.has(k)).map(async (k) => {
      d.clips.set(k, null);
      const [base, bend] = k.split('@'), c = decodeClip(await fetchBuf(`${DIR}${coat}-${base}.clip.bin`)), [turn, nod] = (bend || '').split(',').map(Number);
      d.clips.set(k, bend ? bendClip(d.mesh, c, turn || 0, nod || 0) : c);
    }));
    return d;
  });
}

/**
 * A clip with the neck turned sideways, the head most (`<clip>@<degrees>`, e.g. 'eating@-14': to the horse's right),
 * and nodded (`@<turn>,<nod>`: + brings the nose down and back toward the chest):
 * so that a horse eating brings its nose to the oats where they lie (Dave, 18 Dec: "The horse needs to move its head a
 * little closer to the pile of oats when eating"). The bend is about a vertical line through the base of the neck as it
 * is posed, each bone of the neck turned by its share: none where the neck leaves the body, all of it at the head and ears.
 */
function bendClip(mesh, clip, deg, nod = 0) {
  const B = clip.bones, P = mesh.position, share = new Float32Array(B), sum = Array.from({ length: B }, () => [0, 0, 0]);
  for (let v = 0; v < mesh.V; v++) for (let k = 0; k < 4; k++) {
    const b = (mesh.boneIdx[v] >> (8 * k)) & 255, w = ((mesh.weights[v] >> (8 * k)) & 255) / 255;
    if (w && b < B) { sum[b][0] += w; sum[b][1] += w * P[3 * v + 1]; sum[b][2] += w * P[3 * v + 2]; }
  }
  let base = -1, bestZ = Infinity, head = -1, headZ = -Infinity;
  for (let b = 0; b < B; b++) {
    if (!sum[b][0]) continue;
    const y = sum[b][1] / sum[b][0], z = sum[b][2] / sum[b][0];
    if (y < 1.3 || z < 0.45) continue;                     // (the neck and head: high up, ahead of the withers)
    share[b] = y > 1.78 ? 1 : Math.min(1, Math.max(0, (z - 0.5) / 0.4));
    if (z < bestZ) { bestZ = z; base = b; }                 // (the neck's root: its pivot is where that bone is posed)
    if (z > headZ && y < 1.78) { headZ = z; head = b; }      // (the head: how low it is in a frame says how much it bends)
  }
  const frames = new Float32Array(clip.frames), a = (deg * Math.PI) / 180, q = (nod * Math.PI) / 180;
  for (let f = 0; f < clip.n; f++) {
    const o = f * B * 16, M = (b) => o + b * 16;
    // the pivot: the root of the neck, (0, 1.45, 0.5) in the rest frame, where this frame poses it
    const m = M(Math.max(0, base)), px = clip.frames[m] * 0 + clip.frames[m + 4] * 1.45 + clip.frames[m + 8] * 0.5 + clip.frames[m + 12];
    const py = clip.frames[m + 1] * 0 + clip.frames[m + 5] * 1.45 + clip.frames[m + 9] * 0.5 + clip.frames[m + 13];
    const pz = clip.frames[m + 2] * 0 + clip.frames[m + 6] * 1.45 + clip.frames[m + 10] * 0.5 + clip.frames[m + 14];
    // (as much as the head is down: none with it up, between mouthfuls, all of it with its nose near the floor)
    const hm = M(Math.max(0, head)), hy = clip.frames[hm + 5] * 1.57 + clip.frames[hm + 9] * 1.01 + clip.frames[hm + 13];
    const down = Math.min(1, Math.max(0, (1.3 - hy) / 0.8));
    for (let b = 0; b < B; b++) {
      if (!share[b]) continue;
      const t = a * share[b] * down, c = Math.cos(t), s = Math.sin(t), u = q * share[b] * down, cu = Math.cos(u), su = Math.sin(u), j = M(b);
      for (let col = 0; col < 4; col++) {                   // (each column: nodded about the pivot's sideways line, then turned
        const w = col === 3 ? 1 : 0;                        // about its upright one; a point's w is 1)
        let x = frames[j + col * 4] - px * w, y = frames[j + col * 4 + 1] - py * w, z = frames[j + col * 4 + 2] - pz * w;
        [y, z] = [cu * y - su * z, su * y + cu * z];
        [x, z] = [c * x + s * z, -s * x + c * z];
        frames[j + col * 4] = x + px * w; frames[j + col * 4 + 1] = y + py * w; frames[j + col * 4 + 2] = z + pz * w;
      }
    }
  }
  return { ...clip, frames };
}

/** One horse: what renderer.addAvatar needs of a figure (mesh, images, skin, placement). */
class Horse {
  constructor(coat, d, spec) {
    this.body = `horse-${coat}`; this.cacheKey = this.body;
    this.mesh = d.mesh; this.images = d.images;
    const B = d.mesh.skeleton.bones.length;
    this.skin = new Float32Array(B * 16);
    for (let b = 0; b < B; b++) this.skin.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], b * 16);
    this.pos = [spec.at[0], spec.y ?? 0, spec.at[1]];
    this.yaw = ((spec.yaw ?? 0) * Math.PI) / 180;
    this.scale = spec.scale ?? 1;
    this.clipName = spec.clip || 'idle';
    this.phase = spec.phase ?? 0;
  }
  get matrix() { return composeTRS(this.pos, [0, Math.sin(this.yaw / 2), 0, Math.cos(this.yaw / 2)], [this.scale, this.scale, this.scale]); }
}

/**
 * The site's animals, added to the renderer. Returns { items, update(now s, lightsAt), remove() }.
 */
export async function placeAnimals(renderer, specs = []) {
  const items = [];
  const horses = specs.filter((s) => (s.kind || 'horse') === 'horse');
  const byCoat = new Map();
  for (const s of horses) { const c = s.coat || 'bay'; byCoat.set(c, [...(byCoat.get(c) || []), (s.clip || 'idle')]); }
  const data = new Map(await Promise.all([...byCoat].map(async ([c, ks]) => [c, await loadCoat(c, [...new Set(ks)])])));
  for (const s of horses) {
    const coat = s.coat || 'bay', d = data.get(coat), h = new Horse(coat, d, s);
    const gpu = renderer.addAvatar(h);
    if (s.tint) gpu.tint = s.tint;
    const table = renderer.bakedClip(`${h.body}/${h.clipName}`) || renderer.bakedClip(`${h.body}/${h.clipName}`, d.clips.get(h.clipName));
    if (table) renderer.setAvatarBaked(gpu, table);
    items.push({ h, gpu, spec: s });
  }
  return {
    items,
    update(now, lightsAt) {
      for (const it of items) {
        renderer.setAvatarTime(it.gpu, now + it.h.phase);
        const inside = lightsAt ? lightsAt(it.h.pos) : null;
        renderer.updateAvatar(it.gpu, inside ? inside.indoor : 0, inside ? inside.lights : [0, 0]);
      }
    },
    /** Horse i plays clip (a name, e.g. 'eating'; null: its own from the site), loading it first if need be
     * (the activities: js/activities/horses). Resolves once it plays. */
    async play(i, clip, { start = null } = {}) {
      const it = items[i]; if (!it) return;
      const name = clip || it.spec.clip || 'idle';
      it.want = name;
      // start: when the clip began, on this page's clock (ms): a page that joins late shows the same moment of it as the
      // others (js/ascript/package.js); otherwise the horse's own phase
      it.h.phase0 ??= it.h.phase;
      const phase = start != null ? -start / 1000 : it.h.phase0;
      if (it.h.clipName === name) { it.h.phase = phase; return; }
      const coat = it.spec.coat || 'bay', d = await loadCoat(coat, [name]);
      for (let k = 0; d.clips.get(name) === null && k < 100; k++) await new Promise((r) => setTimeout(r, 100));   // (another call is loading it)
      if (it.want !== name || !items.includes(it)) return;            // (asked for another meanwhile, or removed)
      const table = renderer.bakedClip(`${it.h.body}/${name}`) || renderer.bakedClip(`${it.h.body}/${name}`, d.clips.get(name));
      if (table) { renderer.setAvatarBaked(it.gpu, table); it.h.clipName = name; it.h.phase = phase; }
    },
    remove() { for (const it of items) renderer.removeAvatar(it.gpu); items.length = 0; }
  };
}

/** The part (js/world-parts.js): the site's animals, each on the floor under it, the stable's or the ground's (Dave, 18 Dec: "check if the horse's hoofs ... are
 *  on the surface of the stable bay floor"; given no y, they had stood at 0, 15 cm under the stables' floor). */
export default async function horses(settings, page) {
  let placed = null, gone = false;
  return {
    async ready() {
      const specs = (settings.animals ?? page.site()?.animals ?? []).map((s) => (s.y !== undefined ? s : { ...s, y: page.model()?.nav?.support(s.at[0], s.at[1], 1.5) ?? 0 }));
      const a = await placeAnimals(page.renderer, specs); if (gone) a.remove(); else placed = a;
    },
    animals: () => placed,
    update(now) { placed?.update(now / 1000, page.model()?.lightsAt); },
    remove() { gone = true; placed?.remove(); placed = null; }
  };
}
