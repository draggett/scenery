// Copied unchanged (apart from this note) from ../js/splat-format.js on 1 Dec 2026 (the splat avatar
// project next door; spec in docs/formats.md): skeleton, clip decoding, pose sampling, forward kinematics
// and skin matrices, shared by the splat dancer and the Rocketbox mesh bodies.

// Binary formats for skinned Gaussian splat avatars and their animation clips.
// No dependencies, so it runs in the browser and in Node. All values little-endian.
//
// ── Splat file (.splat.bin) ─────────────────────────────────────────────────────────────
//   char[4] 'SPLT', u32 version (1), u32 N (splats), u32 B (bones)
//   f32 sigmaU, f32 sigmaN       splat widths in bind-space units: Σ = σu²(I − nnᵀ) + σn²nnᵀ
//   f32[16] modelMat             bind/world → display frame (axis alignment, scale to 1.75 m,
//                                feet on y = 0, centred), column-major
//   B × bone record (172 bytes):
//     i32 parent (−1: root)      index into the bone list
//     f32[3] restPos, f32[4] restQuat (x,y,z,w), f32[3] restScale     local rest TRS
//     f32[16] boneInverse        inverse bind matrix
//     f32[16] rootParentWorld    world matrix of a root bone's non-bone parent (identity otherwise)
//   B × (u16 byteLength, utf8 name), padded to 4 bytes
//   f32[N×3] position            bind space
//   u32[N]   normal              octahedral, 2 × snorm16 (x low, y high), bind space
//   u32[N]   colour              RGBA8 (R lowest byte)
//   u32[N]   bones               4 × u8 bone indices (B ≤ 256)
//   u32[N]   weights             4 × unorm8, summing to 255
// Skinning: S_k = modelMat · world_k · boneInverse_k; p' = Σ w_k S_k p; L = Σ w_k S_k (3×3);
// Σ' = L Σ Lᵀ = σu² L Lᵀ + (σn² − σu²)(Ln)(Ln)ᵀ.
//
// ── Animation file (.anim.bin) ──────────────────────────────────────────────────────────
//   char[4] 'ANIM', u32 version (1), u32 B, u32 F (frames ≥ 2), f32 duration (s)
//   u32 nRot, u32 nPos, u32 nScl  number of bones with animated rotation / position / scale
//   B × (u16 byteLength, utf8 name), padded to 4 bytes
//   u16[nRot] rotBones, u16[nPos] posBones, u16[nScl] sclBones, padded to 4 bytes
//   i16[F×nRot×4] rotations       snorm16 local quaternions (x,y,z,w), sign-continuous in time
//   f32[F×nPos×3] positions       local
//   f32[F×nScl×3] scales          local
// Frames are spaced uniformly over [0, duration], first and last included; the clip loops.
// Channels not listed keep the skeleton's rest values.

const SPLAT_MAGIC = 'SPLT';
const ANIM_MAGIC = 'ANIM';
const BONE_RECORD_BYTES = 172;

// ── small helpers ─────────────────────────────────────────────────────────────────────────

class Writer {
  constructor(size = 1 << 20) { this.buf = new ArrayBuffer(size); this.dv = new DataView(this.buf); this.o = 0; }
  ensure(n) {
    if (this.o + n <= this.buf.byteLength) return;
    let size = this.buf.byteLength * 2;
    while (size < this.o + n) size *= 2;
    const nb = new ArrayBuffer(size);
    new Uint8Array(nb).set(new Uint8Array(this.buf, 0, this.o));
    this.buf = nb; this.dv = new DataView(nb);
  }
  magic(s) { this.ensure(4); for (let i = 0; i < 4; i++) this.dv.setUint8(this.o++, s.charCodeAt(i)); }
  u8(v) { this.ensure(1); this.dv.setUint8(this.o, v); this.o += 1; }
  u16(v) { this.ensure(2); this.dv.setUint16(this.o, v, true); this.o += 2; }
  i16(v) { this.ensure(2); this.dv.setInt16(this.o, v, true); this.o += 2; }
  u32(v) { this.ensure(4); this.dv.setUint32(this.o, v >>> 0, true); this.o += 4; }
  i32(v) { this.ensure(4); this.dv.setInt32(this.o, v, true); this.o += 4; }
  f32(v) { this.ensure(4); this.dv.setFloat32(this.o, v, true); this.o += 4; }
  f32s(a, n = a.length) { for (let i = 0; i < n; i++) this.f32(a[i]); }
  bytes(u8) { this.ensure(u8.length); new Uint8Array(this.buf, this.o, u8.length).set(u8); this.o += u8.length; }
  pad4() { while (this.o & 3) this.u8(0); }
  names(list) {
    const enc = new TextEncoder();
    for (const s of list) { const b = enc.encode(s || ''); this.u16(b.length); this.bytes(b); }
    this.pad4();
  }
  result() { return this.buf.slice(0, this.o); }
}

class Reader {
  constructor(buf) { this.buf = buf; this.dv = new DataView(buf); this.o = 0; }
  magic() { let s = ''; for (let i = 0; i < 4; i++) s += String.fromCharCode(this.dv.getUint8(this.o++)); return s; }
  u16() { const v = this.dv.getUint16(this.o, true); this.o += 2; return v; }
  u32() { const v = this.dv.getUint32(this.o, true); this.o += 4; return v; }
  i32() { const v = this.dv.getInt32(this.o, true); this.o += 4; return v; }
  f32() { const v = this.dv.getFloat32(this.o, true); this.o += 4; return v; }
  f32s(n) { const a = new Float32Array(n); for (let i = 0; i < n; i++) a[i] = this.f32(); return a; }
  pad4() { this.o = (this.o + 3) & ~3; }
  names(n) {
    const dec = new TextDecoder(); const out = [];
    for (let i = 0; i < n; i++) { const len = this.u16(); out.push(dec.decode(new Uint8Array(this.buf, this.o, len))); this.o += len; }
    this.pad4();
    return out;
  }
  // Typed-array view (copied, so the source buffer's alignment never matters).
  take(Type, n) { const bytes = n * Type.BYTES_PER_ELEMENT; const a = new Type(this.buf.slice(this.o, this.o + bytes)); this.o += bytes; return a; }
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const snorm16 = (v) => Math.floor((v > 1 ? 1 : v < -1 ? -1 : v) * 32767 + 0.5);   // (as Math.round, in a third of the time)

// Octahedral normal encoding into 2 × snorm16 (matches WGSL unpack2x16snorm).
export function encodeOctNormal(x, y, z) {
  const l1 = Math.abs(x) + Math.abs(y) + Math.abs(z) || 1;
  let u = x / l1, v = y / l1;
  if (z < 0) {
    const ou = u, ov = v;
    u = (1 - Math.abs(ov)) * (ou >= 0 ? 1 : -1);
    v = (1 - Math.abs(ou)) * (ov >= 0 ? 1 : -1);
  }
  return ((snorm16(u) & 0xffff) | ((snorm16(v) & 0xffff) << 16)) >>> 0;
}

export function decodeOctNormal(p) {
  const u = Math.max(-1, ((p << 16) >> 16) / 32767), v = Math.max(-1, (p >> 16) / 32767);
  let x = u, y = v; const z = 1 - Math.abs(u) - Math.abs(v);
  if (z < 0) { x = (1 - Math.abs(v)) * (u >= 0 ? 1 : -1); y = (1 - Math.abs(u)) * (v >= 0 ? 1 : -1); }
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

// ── splat file ────────────────────────────────────────────────────────────────────────────

/**
 * splats: { count, sigmaU, sigmaN, modelMat[16], position Float32[N*3], normal Float32[N*3],
 *           color Float32[N*3] (0..1), boneIndex ArrayLike[N*4], boneWeight Float32[N*4] }
 * skeleton: { bones: [{ name, parent, restPos[3], restQuat[4], restScale[3],
 *                       boneInverse[16], rootParentWorld[16] }] }
 */
export function encodeSplatFile(splats, skeleton) {
  const N = splats.count, B = skeleton.bones.length;
  if (B > 256) throw new Error(`${B} bones: the format allows 256`);
  const w = new Writer(256 + B * 256 + N * 28);
  w.magic(SPLAT_MAGIC); w.u32(1); w.u32(N); w.u32(B);
  w.f32(splats.sigmaU); w.f32(splats.sigmaN);
  w.f32s(splats.modelMat, 16);
  for (const b of skeleton.bones) {
    w.i32(b.parent);
    w.f32s(b.restPos, 3); w.f32s(b.restQuat, 4); w.f32s(b.restScale, 3);
    w.f32s(b.boneInverse, 16); w.f32s(b.rootParentWorld, 16);
  }
  w.names(skeleton.bones.map((b) => b.name));
  w.f32s(splats.position, N * 3);
  const P = splats.normal;
  for (let i = 0; i < N; i++) w.u32(encodeOctNormal(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]));
  const C = splats.color;
  for (let i = 0; i < N; i++) {
    const r = Math.round(clamp(C[i * 3], 0, 1) * 255), g = Math.round(clamp(C[i * 3 + 1], 0, 1) * 255);
    const bl = Math.round(clamp(C[i * 3 + 2], 0, 1) * 255);
    w.u32(r | (g << 8) | (bl << 16) | (255 << 24));
  }
  const BI = splats.boneIndex, BW = splats.boneWeight;
  for (let i = 0; i < N; i++) {
    w.u32(BI[i * 4] | (BI[i * 4 + 1] << 8) | (BI[i * 4 + 2] << 16) | (BI[i * 4 + 3] << 24));
  }
  for (let i = 0; i < N; i++) {
    // Quantise to unorm8 with the sum exactly 255 (the rounding error goes to the largest weight).
    const q = [0, 0, 0, 0]; let sum = 0, big = 0;
    for (let k = 0; k < 4; k++) {
      q[k] = Math.round(clamp(BW[i * 4 + k], 0, 1) * 255); sum += q[k];
      if (BW[i * 4 + k] > BW[i * 4 + big]) big = k;
    }
    q[big] = clamp(q[big] + 255 - sum, 0, 255);
    w.u32(q[0] | (q[1] << 8) | (q[2] << 16) | (q[3] << 24));
  }
  return w.result();
}

export function decodeSplatFile(buf) {
  const r = new Reader(buf);
  if (r.magic() !== SPLAT_MAGIC) throw new Error('not a splat file');
  const version = r.u32();
  if (version !== 1) throw new Error(`splat file version ${version} not supported`);
  const N = r.u32(), B = r.u32();
  const sigmaU = r.f32(), sigmaN = r.f32();
  const modelMat = r.f32s(16);
  const bones = [];
  for (let i = 0; i < B; i++) {
    bones.push({
      parent: r.i32(), restPos: r.f32s(3), restQuat: r.f32s(4), restScale: r.f32s(3),
      boneInverse: r.f32s(16), rootParentWorld: r.f32s(16)
    });
  }
  r.names(B).forEach((n, i) => { bones[i].name = n; });
  const position = r.take(Float32Array, N * 3);
  const normal = r.take(Uint32Array, N);
  const color = r.take(Uint32Array, N);
  const boneIndex = r.take(Uint32Array, N);
  const boneWeight = r.take(Uint32Array, N);
  return { count: N, sigmaU, sigmaN, modelMat, position, normal, color, boneIndex, boneWeight, skeleton: makeSkeleton(bones) };
}

// ── animation file ────────────────────────────────────────────────────────────────────────

/**
 * clip: { duration, boneNames[B], frames F, rot Float32[F*B*4], pos Float32[F*B*3], scl Float32[F*B*3] }
 *   (all bones, every frame) plus rest: { pos[B*3], quat[B*4], scl[B*3] } to find unchanging channels.
 */
export function encodeAnimFile(clip, rest, eps = 1e-5) {
  const B = clip.boneNames.length, F = clip.frames;
  if (F < 2) throw new Error('a clip needs at least 2 frames');
  const moves = (arr, ref, stride, b) => {
    for (let f = 0; f < F; f++) {
      for (let c = 0; c < stride; c++) {
        if (Math.abs(arr[(f * B + b) * stride + c] - ref[b * stride + c]) > eps) return true;
      }
    }
    return false;
  };
  // A rotation also counts as unchanged if it is the rest quaternion with the sign flipped.
  const rotMoves = (b) => {
    for (let f = 0; f < F; f++) {
      let dot = 0;
      for (let c = 0; c < 4; c++) dot += clip.rot[(f * B + b) * 4 + c] * rest.quat[b * 4 + c];
      if (1 - Math.abs(dot) > eps) return true;
    }
    return false;
  };
  const rotBones = [], posBones = [], sclBones = [];
  for (let b = 0; b < B; b++) {
    if (rotMoves(b)) rotBones.push(b);
    if (moves(clip.pos, rest.pos, 3, b)) posBones.push(b);
    if (moves(clip.scl, rest.scl, 3, b)) sclBones.push(b);
  }

  const w = new Writer(64 + B * 32 + F * (rotBones.length * 8 + (posBones.length + sclBones.length) * 12));
  w.magic(ANIM_MAGIC); w.u32(1); w.u32(B); w.u32(F); w.f32(clip.duration);
  w.u32(rotBones.length); w.u32(posBones.length); w.u32(sclBones.length);
  w.names(clip.boneNames);
  for (const b of rotBones) w.u16(b);
  for (const b of posBones) w.u16(b);
  for (const b of sclBones) w.u16(b);
  w.pad4();
  const prev = new Float32Array(B * 4);
  for (let f = 0; f < F; f++) {
    for (const b of rotBones) {
      const o = (f * B + b) * 4;
      let x = clip.rot[o], y = clip.rot[o + 1], z = clip.rot[o + 2], q = clip.rot[o + 3];
      const l = Math.hypot(x, y, z, q) || 1; x /= l; y /= l; z /= l; q /= l;
      // Keep consecutive frames in the same hemisphere so interpolation takes the short way.
      if (f > 0 && x * prev[b * 4] + y * prev[b * 4 + 1] + z * prev[b * 4 + 2] + q * prev[b * 4 + 3] < 0) {
        x = -x; y = -y; z = -z; q = -q;
      }
      prev[b * 4] = x; prev[b * 4 + 1] = y; prev[b * 4 + 2] = z; prev[b * 4 + 3] = q;
      w.i16(snorm16(x)); w.i16(snorm16(y)); w.i16(snorm16(z)); w.i16(snorm16(q));
    }
  }
  w.pad4();
  for (let f = 0; f < F; f++) for (const b of posBones) w.f32s(clip.pos.subarray((f * B + b) * 3, (f * B + b) * 3 + 3));
  for (let f = 0; f < F; f++) for (const b of sclBones) w.f32s(clip.scl.subarray((f * B + b) * 3, (f * B + b) * 3 + 3));
  return w.result();
}

export function decodeAnimFile(buf) {
  const r = new Reader(buf);
  if (r.magic() !== ANIM_MAGIC) throw new Error('not an animation file');
  const version = r.u32();
  if (version !== 1) throw new Error(`animation file version ${version} not supported`);
  const B = r.u32(), F = r.u32(), duration = r.f32();
  const nRot = r.u32(), nPos = r.u32(), nScl = r.u32();
  const boneNames = r.names(B);
  const rotBones = r.take(Uint16Array, nRot), posBones = r.take(Uint16Array, nPos), sclBones = r.take(Uint16Array, nScl);
  r.pad4();
  const rotQ = r.take(Int16Array, F * nRot * 4);
  r.pad4();
  const pos = r.take(Float32Array, F * nPos * 3);
  const scl = r.take(Float32Array, F * nScl * 3);
  const rot = new Float32Array(rotQ.length);
  for (let i = 0; i < rotQ.length; i++) rot[i] = Math.max(-1, rotQ[i] / 32767);
  return { boneCount: B, frames: F, duration, boneNames, rotBones, posBones, sclBones, rot, pos, scl };
}

// ── skeleton, sampling and forward kinematics ─────────────────────────────────────────────

function makeSkeleton(bones) {
  // Parents before children, whatever order the file lists them in.
  const order = [], seen = new Uint8Array(bones.length);
  const visit = (i) => {
    if (seen[i]) return;
    seen[i] = 1;
    if (bones[i].parent >= 0) visit(bones[i].parent);
    order.push(i);
  };
  bones.forEach((_, i) => visit(i));
  return { bones, order };
}

/** Local TRS buffers for a skeleton, initialised to the rest pose. */
export function createPose(skeleton) {
  const B = skeleton.bones.length;
  const pose = { pos: new Float32Array(B * 3), quat: new Float32Array(B * 4), scl: new Float32Array(B * 3) };
  resetPose(skeleton, pose);
  return pose;
}

export function resetPose(skeleton, pose) {
  let r = skeleton.rest;                                   // (the rest pose laid out once: copied whole)
  if (!r) { r = skeleton.rest = { pos: [], quat: [], scl: [] }; for (const b of skeleton.bones) { r.pos.push(...b.restPos); r.quat.push(...b.restQuat); r.scl.push(...b.restScale); } for (const k in r) r[k] = Float32Array.from(r[k]); }
  pose.pos.set(r.pos); pose.quat.set(r.quat); pose.scl.set(r.scl);
}

/** Map the clip's bones onto the skeleton by name; returns clip bone index → skeleton index (−1 if absent). */
export function bindClip(clip, skeleton) {
  const byName = new Map(skeleton.bones.map((b, i) => [b.name, i]));
  return clip.boneNames.map((n) => (byName.has(n) ? byName.get(n) : -1));
}

/** Write the clip's pose at time t (seconds, looping) into pose; channels not in the clip are left alone. */
export function sampleClip(clip, map, t, pose) {
  const F = clip.frames;
  const u = ((t % clip.duration) + clip.duration) % clip.duration;
  const f = (u / clip.duration) * (F - 1);
  const i0 = Math.min(F - 2, Math.floor(f)), a = f - i0, i1 = i0 + 1;
  const R = clip.rotBones.length, P = clip.posBones.length, S = clip.sclBones.length;
  for (let j = 0; j < R; j++) {
    const b = map[clip.rotBones[j]]; if (b < 0) continue;
    const o0 = (i0 * R + j) * 4, o1 = (i1 * R + j) * 4;
    let x = 0, y = 0, z = 0, w = 0;
    // nlerp: frames are sign-continuous and closely spaced.
    x = clip.rot[o0] + (clip.rot[o1] - clip.rot[o0]) * a;
    y = clip.rot[o0 + 1] + (clip.rot[o1 + 1] - clip.rot[o0 + 1]) * a;
    z = clip.rot[o0 + 2] + (clip.rot[o1 + 2] - clip.rot[o0 + 2]) * a;
    w = clip.rot[o0 + 3] + (clip.rot[o1 + 3] - clip.rot[o0 + 3]) * a;
    const l = Math.hypot(x, y, z, w) || 1;
    pose.quat[b * 4] = x / l; pose.quat[b * 4 + 1] = y / l; pose.quat[b * 4 + 2] = z / l; pose.quat[b * 4 + 3] = w / l;
  }
  const lerp3 = (src, n, list, dst) => {
    for (let j = 0; j < n; j++) {
      const b = map[list[j]]; if (b < 0) continue;
      const o0 = (i0 * n + j) * 3, o1 = (i1 * n + j) * 3;
      for (let c = 0; c < 3; c++) dst[b * 3 + c] = src[o0 + c] + (src[o1 + c] - src[o0 + c]) * a;
    }
  };
  lerp3(clip.pos, P, clip.posBones, pose.pos);
  lerp3(clip.scl, S, clip.sclBones, pose.scl);
}

/** Cross-fade: dst ← (1−k)·dst + k·src per channel (quaternions by nlerp on the near hemisphere). */
export function mixPose(dst, src, k) {
  const a = 1 - k;
  for (let i = 0; i < dst.pos.length; i++) {
    dst.pos[i] = a * dst.pos[i] + k * src.pos[i];
    dst.scl[i] = a * dst.scl[i] + k * src.scl[i];
  }
  const q = dst.quat, s = src.quat;
  for (let o = 0; o < q.length; o += 4) {
    const sign = q[o] * s[o] + q[o + 1] * s[o + 1] + q[o + 2] * s[o + 2] + q[o + 3] * s[o + 3] < 0 ? -k : k;
    const x = a * q[o] + sign * s[o], y = a * q[o + 1] + sign * s[o + 1];
    const z = a * q[o + 2] + sign * s[o + 2], w = a * q[o + 3] + sign * s[o + 3];
    const l = Math.hypot(x, y, z, w) || 1;
    q[o] = x / l; q[o + 1] = y / l; q[o + 2] = z / l; q[o + 3] = w / l;
  }
}

/** out[oo] = a[ao] · b[bo], column-major 4×4 whose last rows are 0 0 0 1, as every bone's is. */
function mulAffine(out, oo, a, ao, b, bo) {
  const a0 = a[ao], a1 = a[ao + 1], a2 = a[ao + 2], a4 = a[ao + 4], a5 = a[ao + 5], a6 = a[ao + 6], a8 = a[ao + 8], a9 = a[ao + 9], a10 = a[ao + 10];
  for (let c = 0; c < 12; c += 4) {
    const x = b[bo + c], y = b[bo + c + 1], z = b[bo + c + 2];
    out[oo + c] = a0 * x + a4 * y + a8 * z; out[oo + c + 1] = a1 * x + a5 * y + a9 * z; out[oo + c + 2] = a2 * x + a6 * y + a10 * z; out[oo + c + 3] = 0;
  }
  const x = b[bo + 12], y = b[bo + 13], z = b[bo + 14];
  out[oo + 12] = a0 * x + a4 * y + a8 * z + a[ao + 12]; out[oo + 13] = a1 * x + a5 * y + a9 * z + a[ao + 13]; out[oo + 14] = a2 * x + a6 * y + a10 * z + a[ao + 14]; out[oo + 15] = 1;
}

/**
 * Each bone's matrix in the armature's space (scratch.world), only those worked out again that have been moved, or hang from one
 * that has, since the last time. The layers over a clip (js/pose-tools.js) turn a bone or two and ask where things are now, up to
 * thirty times a frame: all eighty bones' matrices, and the skin's too, were made afresh each time (24 Dec).
 */
export function computeWorld(skeleton, pose, scratch, order = skeleton.order) {
  const { bones } = skeleton, { world, local, was, moved } = scratch, P = pose.pos, Q = pose.quat, S = pose.scl;
  for (let n = 0; n < order.length; n++) {
    const i = order[n], par = bones[i].parent, p = i * 3, q = i * 4, w = i * 10;
    const x = Q[q], y = Q[q + 1], z = Q[q + 2], v = Q[q + 3], sx = S[p], sy = S[p + 1], sz = S[p + 2], px = P[p], py = P[p + 1], pz = P[p + 2];
    if (!(par >= 0 && moved[par]) && was[w] === x && was[w + 1] === y && was[w + 2] === z && was[w + 3] === v && was[w + 4] === px && was[w + 5] === py && was[w + 6] === pz && was[w + 7] === sx && was[w + 8] === sy && was[w + 9] === sz) { moved[i] = 0; continue; }
    moved[i] = 1; was[w] = x; was[w + 1] = y; was[w + 2] = z; was[w + 3] = v; was[w + 4] = px; was[w + 5] = py; was[w + 6] = pz; was[w + 7] = sx; was[w + 8] = sy; was[w + 9] = sz;
    const x2 = x + x, y2 = y + y, z2 = z + z, xx = x * x2, xy = x * y2, xz = x * z2, yy = y * y2, yz = y * z2, zz = z * z2, wx = v * x2, wy = v * y2, wz = v * z2;
    local[0] = (1 - (yy + zz)) * sx; local[1] = (xy + wz) * sx; local[2] = (xz - wy) * sx;
    local[4] = (xy - wz) * sy; local[5] = (1 - (xx + zz)) * sy; local[6] = (yz + wx) * sy;
    local[8] = (xz + wy) * sz; local[9] = (yz - wx) * sz; local[10] = (1 - (xx + yy)) * sz;
    local[12] = px; local[13] = py; local[14] = pz;
    if (par >= 0) mulAffine(world, i * 16, world, par * 16, local, 0); else mulAffine(world, i * 16, bones[i].rootParentWorld, 0, local, 0);
  }
  return world;
}

/** The same after bone i alone was turned: it and those under it, the rest of scratch.world being as computeWorld left it. */
export function computeWorldUnder(skeleton, pose, scratch, i) {
  const under = (skeleton.under ??= []), list = (under[i] ??= skeleton.order.filter((k) => { while (k >= 0 && k !== i) k = skeleton.bones[k].parent; return k === i; }));
  scratch.moved.fill(0); return computeWorld(skeleton, pose, scratch, list);
}

/** Bone i's skin matrix from its place in the world: modelMat · world_i · boneInverse_i. */
export function skinOf(splatFile, i, skin, scratch) {
  mulAffine(scratch.tmp, 0, splatFile.modelMat, 0, scratch.world, i * 16);
  mulAffine(skin, i * 16, scratch.tmp, 0, splatFile.skeleton.bones[i].boneInverse, 0);
}

/**
 * Forward kinematics: skin[k] = modelMat · world_k · boneInverse_k (column-major, 16 floats per bone).
 * scratch: createSkinScratch's, one for each figure (it remembers the pose it was last given).
 */
export function computeSkinMatrices(splatFile, pose, skin, scratch) {
  computeWorld(splatFile.skeleton, pose, scratch);
  for (let i = 0; i < splatFile.skeleton.bones.length; i++) skinOf(splatFile, i, skin, scratch);
}

export function createSkinScratch(B) {
  return { world: new Float32Array(B * 16), local: new Float32Array(16), tmp: new Float32Array(16), was: new Float32Array(B * 10).fill(NaN), moved: new Uint8Array(B) };
}
