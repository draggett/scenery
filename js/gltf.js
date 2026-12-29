// Minimal glTF 2.0 loader (.glb and .gltf with external or data: buffers and images) for static
// scenes. No framework. Returns flat primitives with world matrices, materials with decoded images,
// and the OMI_spawn_point / OMI_seat nodes (PLAN.md, scene file).
//
// Supported: node hierarchy (matrix or TRS), triangles (mode 4, indexed or not), POSITION, NORMAL
// (computed if missing), TEXCOORD_0, COLOR_0 (vec3/vec4, float or normalised ints), interleaved views,
// baseColorFactor/Texture, emissiveFactor, alphaMode MASK/BLEND (blend drawn as mask for now),
// doubleSided, KHR_materials_emissive_strength. Not yet: skins, morph targets, sparse accessors,
// other texture slots (normal, occlusion, metallic-roughness), KHR_texture_transform, Draco/meshopt.

import { composeTRS, multiply, identity } from './mat4.js';

const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
const TYPED = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
const NORM = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };

export async function loadGltf(url, onProgress = () => {}) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const buf = await res.arrayBuffer();
  const base = new URL(url, location.href);
  let doc, glbBin = null;
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) === 0x46546C67) {            // 'glTF'
    let o = 12;
    while (o < buf.byteLength) {
      const len = dv.getUint32(o, true), type = dv.getUint32(o + 4, true);
      if (type === 0x4E4F534A) doc = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, o + 8, len)));
      else if (type === 0x004E4942) glbBin = buf.slice(o + 8, o + 8 + len);
      o += 8 + len;
    }
  } else {
    doc = JSON.parse(new TextDecoder().decode(buf));
  }
  const buffers = await Promise.all((doc.buffers || []).map(async (b, i) => {
    if (b.uri === undefined) return glbBin;
    onProgress(`buffer ${i + 1}/${doc.buffers.length}`);
    const r = await fetch(new URL(b.uri, base)); if (!r.ok) throw new Error(`${b.uri}: HTTP ${r.status}`);
    return r.arrayBuffer();
  }));

  const viewBytes = (vi) => { const v = doc.bufferViews[vi]; return new Uint8Array(buffers[v.buffer], v.byteOffset || 0, v.byteLength); };

  function accessor(ai, asFloat = true) {
    const a = doc.accessors[ai], nc = COMPONENTS[a.type], T = TYPED[a.componentType];
    const out = asFloat ? new Float32Array(a.count * nc) : new Uint32Array(a.count * nc);
    if (a.bufferView === undefined) return out;            // all zeros (sparse not supported)
    const v = doc.bufferViews[a.bufferView];
    const stride = v.byteStride || nc * T.BYTES_PER_ELEMENT;
    const start = (v.byteOffset || 0) + (a.byteOffset || 0);
    const data = new DataView(buffers[v.buffer]);
    const scale = a.normalized ? 1 / NORM[a.componentType] : 1;
    const get = {
      5120: (o) => data.getInt8(o), 5121: (o) => data.getUint8(o), 5122: (o) => data.getInt16(o, true),
      5123: (o) => data.getUint16(o, true), 5125: (o) => data.getUint32(o, true), 5126: (o) => data.getFloat32(o, true)
    }[a.componentType];
    if (a.componentType === 5126 && stride === nc * 4 && start % 4 === 0 && asFloat) {
      out.set(new Float32Array(buffers[v.buffer], start, a.count * nc));
      return out;
    }
    for (let i = 0; i < a.count; i++) {
      for (let c = 0; c < nc; c++) {
        const x = get(start + i * stride + c * T.BYTES_PER_ELEMENT);
        out[i * nc + c] = a.normalized ? Math.max(-1, x * scale) : x;
      }
    }
    return out;
  }

  // images → ImageBitmap (decoded off the main thread), shared by textures
  const images = await Promise.all((doc.images || []).map(async (im, i) => {
    onProgress(`image ${i + 1}/${doc.images.length}`);
    let blob;
    if (im.bufferView !== undefined) blob = new Blob([viewBytes(im.bufferView)], { type: im.mimeType });
    else { const r = await fetch(new URL(im.uri, base)); if (!r.ok) throw new Error(`${im.uri}: HTTP ${r.status}`); blob = await r.blob(); }
    return createImageBitmap(blob, { colorSpaceConversion: 'none' });
  }));
  const texImage = (ti) => (ti === undefined ? null : images[doc.textures[ti].source] || null);
  const texSampler = (ti) => {
    const s = ti === undefined ? null : doc.samplers?.[doc.textures[ti].sampler];
    const wrap = (w) => (w === 33071 ? 'clamp-to-edge' : w === 33648 ? 'mirror-repeat' : 'repeat');
    return { wrapS: wrap(s?.wrapS), wrapT: wrap(s?.wrapT), nearest: s?.magFilter === 9728 };
  };

  const materials = (doc.materials || []).map((m) => {
    const pbr = m.pbrMetallicRoughness || {};
    const em = m.emissiveFactor || [0, 0, 0], k = m.extensions?.KHR_materials_emissive_strength?.emissiveStrength ?? 1;
    return {
      name: m.name || '',
      baseColor: pbr.baseColorFactor || [1, 1, 1, 1],
      image: texImage(pbr.baseColorTexture?.index),
      sampler: texSampler(pbr.baseColorTexture?.index),
      emissive: em.map((x) => x * k),
      emissiveImage: texImage(m.emissiveTexture?.index),
      alphaMode: m.alphaMode || 'OPAQUE',
      alphaCutoff: m.alphaMode === 'MASK' ? (m.alphaCutoff ?? 0.5) : m.alphaMode === 'BLEND' ? 0.5 : 0,
      doubleSided: !!m.doubleSided
    };
  });
  materials.push({ name: 'default', baseColor: [0.8, 0.8, 0.8, 1], image: null, sampler: texSampler(), emissive: [0, 0, 0], alphaMode: 'OPAQUE', alphaCutoff: 0, doubleSided: false });
  const defaultMat = materials.length - 1;

  const meshCache = new Map();
  function meshPrims(mi) {
    if (meshCache.has(mi)) return meshCache.get(mi);
    const list = [];
    for (const p of doc.meshes[mi].primitives) {
      if ((p.mode ?? 4) !== 4) continue;                  // triangles only
      const pos = accessor(p.attributes.POSITION);
      const n = pos.length / 3;
      const indices = p.indices !== undefined ? accessor(p.indices, false) : Uint32Array.from({ length: n }, (_, i) => i);
      const normal = p.attributes.NORMAL !== undefined ? accessor(p.attributes.NORMAL) : computeNormals(pos, indices);
      const uv = p.attributes.TEXCOORD_0 !== undefined ? accessor(p.attributes.TEXCOORD_0) : null;
      let colour = null;
      if (p.attributes.COLOR_0 !== undefined) {
        const c = accessor(p.attributes.COLOR_0), nc = c.length / n;
        colour = nc === 4 ? c : new Float32Array(n * 4).map((_, i) => (i % 4 === 3 ? 1 : c[(i >> 2) * 3 + (i % 4)]));
      }
      list.push({ position: pos, normal, uv, colour, indices, material: p.material ?? defaultMat, vertexCount: n });
    }
    meshCache.set(mi, list);
    return list;
  }

  const primitives = [], spawns = [], seats = [];
  const visit = (ni, parent) => {
    const node = doc.nodes[ni];
    const local = node.matrix ? Float32Array.from(node.matrix)
      : composeTRS(node.translation || [0, 0, 0], node.rotation || [0, 0, 0, 1], node.scale || [1, 1, 1]);
    const world = multiply(parent, local);
    if (node.mesh !== undefined) for (const p of meshPrims(node.mesh)) primitives.push({ ...p, matrix: world });
    const ext = node.extensions || {};
    if (ext.OMI_spawn_point) spawns.push({ name: node.name || '', matrix: world, ...ext.OMI_spawn_point });
    if (ext.OMI_seat) seats.push({ name: node.name || '', matrix: world, ...ext.OMI_seat });
    for (const c of node.children || []) visit(c, world);
  };
  const scene = doc.scenes?.[doc.scene ?? 0];
  for (const ni of scene ? scene.nodes : doc.nodes.map((_, i) => i)) visit(ni, identity());

  let triangles = 0;
  for (const p of primitives) triangles += p.indices.length / 3;
  return { primitives, materials, spawns, seats, triangles, asset: doc.asset || {} };
}

function computeNormals(pos, idx) {
  const n = new Float32Array(pos.length);
  for (let t = 0; t < idx.length; t += 3) {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const k of [a, b, c]) { n[k] += nx; n[k + 1] += ny; n[k + 2] += nz; }
  }
  for (let i = 0; i < n.length; i += 3) {
    const l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1; n[i] /= l; n[i + 1] /= l; n[i + 2] /= l;
  }
  return n;
}
