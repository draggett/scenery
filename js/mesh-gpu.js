// WebGPU renderer for static scene meshes (PLAN.md S0). No framework.
//
// One render pass per frame: 4× MSAA colour + depth24plus (the depth buffer is where splats will be
// depth-tested from S0b/S1 on), resolved into the canvas. Shading: base colour (texture × factor ×
// vertex colour), hemisphere ambient (sky/ground), one directional sun, up to 4 point lights with a
// windowed inverse-square falloff, emissive; ACES-style tone curve, sRGB encoded in the shader
// (the canvas format is not an -srgb one). Alpha MASK by discard; BLEND is drawn as MASK for now.
// GPU time comes from timestamp queries when the adapter has them.
import { prune } from './shader-prune.js';
import { sourceOf, SMALL_CHIP } from './pixels.js';
import { Skirt, underGown } from './skirt.js';
import { cardNormals } from './hair-colour.js';
import { wantShapes } from './face-shapes.js';
import { FEATURE as ASTC, Packed, packedTexture } from './packed.js';
import { Blocks, blocksTexture, blocksView, BC } from './blocks.js';
import { viewOf, drawn, keepFresh } from './fresh-views.js';   // (Safari: a view kept too long fills its graphics process)

const FRAME_BYTES = 608;
const AVATAR_SHADOW = 1024;
// (half as fine on an iPad or iPhone: 50 MB less for its browser, which is stopped if it takes too much; Dave, 30 Dec: the iPad stops drawing after a while)
export { SMALL_CHIP };
const SHADOW_SIZE = SMALL_CHIP ? 2048 : 4096;
const MAX_ROOM_LIGHTS = 128, ROOM_UNROLL = 10;
// figures whose hair cards lie on hair painted on the head's own mesh, in the same colours: lit as it is, in their own colour too, not only recoloured
// (a ponytail with a solid core: Dave, 27 Dec: "the hair cards appear to be different brightness from the underlying mesh")
// (whose head it is, whatever clothes are under it: the maid's too, 29 Dec)
const LIT_AS_HEAD = new Set(['female_adult_01']);
const DRAW_STRIDE = 256;   // per-draw uniform slot (dynamic offset alignment)
const SAMPLES = 4;
const CREASE = [2.2, 2.6, 4, 3, 2.2, 2.2], CREASE_TOP = 5;   // each expression's creases (js/face-creases.js EXPR), times what the camera saw (it softens fine lines, and the pale lit skin here shows less of them; a frown's are partly in the resting face): by eye, beside the photos
/** An avatar's creases as the shader takes them (D.crease): for the half of the face with the lower u, then the other, and where the halves meet; near: 0-1, by how close it is. */
function creasesOf(av, near) {
  const own = av.ownFace, [L, R] = own.sides ?? [own.w, own.w], byte = (w, e) => Math.round(255 * Math.min(1, (w[e] * near * CREASE[e]) / CREASE_TOP)), four = (a, b, c, d) => (a | (b << 8) | (c << 16) | (d << 24)) >>> 0;
  const [lo, hi] = av.creases.leftHigh ? [R, L] : [L, R]; if (![...lo, ...hi].some((v) => v > 0)) return null;
  const all = (w) => four(byte(w, 0), byte(w, 1), byte(w, 2), byte(w, 3)), [u, v] = av.creases.split;
  return [all(lo), all(hi), four(byte(lo, 4), byte(lo, 5), byte(hi, 4), byte(hi, 5)), (Math.max(1, Math.round(65535 * u)) | (Math.round(65535 * v) << 16)) >>> 0];
}
// scene parts by material (for the scene profiler): ground, hedges, leaves, bark, buildings, glass
const PART_OF_PROC = { 1: 'ground', 13: 'ground', 2: 'hedges', 3: 'leaves', 4: 'bark', 5: 'buildings', 6: 'glass' };
const SKY_DIV = 3;   // the sky and clouds are drawn at 1/3 width and height, then scaled up

const NOISE_N = 512;
/** The shader's hash2 (in 32-bit floats, as there) at whole points from -256 to 255, wrapped: r, g, b, a = (x, y), (x+1, y), (x, y+1), (x+1, y+1). */
function noiseTable() {
  const N = NOISE_N, F = Math.fround, h = new Uint8Array(N * N), out = new Uint8Array(N * N * 4);
  const fr = (v) => F(v - Math.floor(v)), c1 = F(123.34), c2 = F(456.21), c3 = F(45.32);
  for (let y = 0; y < N; y++) {
    const qy = fr(F((y < N / 2 ? y : y - N) * c2));
    for (let x = 0; x < N; x++) {
      const qx = fr(F((x < N / 2 ? x : x - N) * c1));
      const d = F(F(qx * F(qx + c3)) + F(qy * F(qy + c3)));
      h[y * N + x] = Math.round(255 * fr(F(F(qx + d) * F(qy + d))));
    }
  }
  for (let y = 0, k = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const x1 = (x + 1) % N, y1 = ((y + 1) % N) * N;
    out[k++] = h[y * N + x]; out[k++] = h[y * N + x1]; out[k++] = h[y1 + x]; out[k++] = h[y1 + x1];
  }
  return out;
}

const FBM_N = 2048, HASH3_N = [512, 64, 128];   // (long in x: the rain's streaks run along the walls at 5 a metre)
/** The shader's hash3 at whole points within half of HASH3_N of the origin, wrapped: one byte each, x fastest (noise3T). */
function hash3Table() {
  const [NX, NY, NZ] = HASH3_N, F = Math.fround, out = new Uint8Array(NX * NY * NZ), fr = (v) => F(v - Math.floor(v));
  const axis = (N, c) => Float32Array.from({ length: N }, (_, i) => fr(F((i < N / 2 ? i : i - N) * F(c)))), X = axis(NX, 0.1031), Y = axis(NY, 0.103), Z = axis(NZ, 0.0973), c = F(33.33);
  for (let z = 0, k = 0; z < NZ; z++) for (let y = 0; y < NY; y++) for (let x = 0; x < NX; x++) {
    const a = X[x], b = Y[y], e = Z[z], d = F(F(F(a * F(b + c)) + F(b * F(a + c))) + F(e * F(e + c)));
    out[k++] = Math.round(255 * fr(F(F(F(a + d) + F(b + d)) * F(e + d))));
  }
  return out;
}
const NOISE2 = /* wgsl */`fn noise2(p: vec2f) -> f32 {
  // (from the table: working out four hashes for each of a few dozen calls a pixel was most of the castle's frame
  // outdoors; Dave, 22 Dec. The same values as hash2 within 256 cells of the origin, the table repeated beyond)
  let i = floor(p); let f = p - i; let u = f * f * (3.0 - 2.0 * f);
  let h = textureLoad(noiseTab, vec2i(i) & vec2i(511), 0);
  let e = mix(h.xz, h.yw, u.x);
  return mix(e.x, e.y, u.y);
}
fn fbm2(p: vec2f) -> f32 {
  var s = 0.0; var a = 0.5; var q = p;
  for (var i = 0; i < 5; i++) { s += a * noise2(q); q = q * 2.03 + vec2f(17.1, 3.7); a *= 0.5; }
  return s;
}
`;
// fbm2 drawn once into a texture (fbmTab): q from -64 to 64 each way, FBM_N texels
const FBM_SHADER = /* wgsl */`
@group(0) @binding(0) var noiseTab: texture_2d<f32>;
${NOISE2}
@vertex fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f { return vec4f(vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0, 0.0, 1.0); }
@fragment fn fs(@builtin(position) pos: vec4f) -> @location(0) vec4f { return vec4f(fbm2(pos.xy / ${FBM_N}.0 * 128.0 - 64.0), 0.0, 0.0, 1.0); }
`;

const SHADER = /* wgsl */`
struct Frame {
  viewProj: mat4x4f,
  camPos: vec4f,
  sunDir: vec4f,        // xyz: direction the light travels; w: intensity
  sunCol: vec4f,
  sky: vec4f,
  ground: vec4f,
  pointPos: array<vec4f, 4>,   // w: range
  pointCol: array<vec4f, 4>,   // w: intensity
  misc: vec4f,          // x: point count, y: exposure, z: time (s)
  invViewProj: mat4x4f,
  zenith: vec4f,        // sky colour overhead (radiance)
  horizon: vec4f,       // sky colour at the horizon; also the haze colour
  cloud: vec4f,         // x: coverage 0..1, y: seed, z: 1 if the sky is drawn
  fog: vec4f,           // x: haze density per metre, y: smog 0..1 (polluted city air)
  lightViewProj: mat4x4f,   // world → shadow map (x, y in [-1, 1], z in [0, 1])
  shadow: vec4f,        // x: 1 if shadows are on, y: shadow-map texel size (1/size), z: room lights in use, w: 1 if they are on
  lightViewProj2: mat4x4f,  // the avatars' own shadow map (redrawn every frame, small area)
  shadow2: vec4f,       // x: 1 if on, y: texel size
  backdrop: vec4f,      // a panorama round the scene: x 1 if on, y yaw of its middle (rad), z v at the horizon, w v per radian of elevation
  backdrop2: vec4f,     // its own haze colour (display, 0-1) and how far to shift that toward the scene's horizon
};
// a lamp in a building: lights only fragments inside its room's box (in the building's frame)
struct RoomLight { pos: vec4f, col: vec4f, bmin: vec4f, bmax: vec4f, frame: vec4f };
struct Draw {
  model: mat4x4f,
  normalMat: mat4x4f,
  baseColor: vec4f,
  emissive: vec4f,      // w: alpha cutoff
  flags: vec4u,         // x: has texture, y: double-sided, z: unlit, w: procedural material (1 ground, 2 hedge)
  params: vec4f,        // ground: material map rect (x0, z0, 1/width, 1/depth)
  eye: vec4f,           // an avatar's head: eye colour (linear rgb) and 1 / the iris's own mean luminance (0: its own)
  eyeDisc: vec4f,       // the iris in the head texture: centre uv, radius (both eyes share it on a Rocketbox head); w: a sheer garment's opacity
  crease: vec4u,        // an avatar's own creases (js/face-creases.js): how strongly each expression shows on either half of the face, packed (creasesOf); 0: none
  face: vec4f,          // where its own face lies on the shared head picture (corner and size, in uv; size 0: none; js/face-crop.js)
};
@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var shadowMap: texture_depth_2d;
@group(0) @binding(2) var shadowSamp: sampler_comparison;
@group(0) @binding(3) var<uniform> roomLights: array<RoomLight, ${MAX_ROOM_LIGHTS}>;
@group(0) @binding(4) var avatarShadowMap: texture_depth_2d;
@group(0) @binding(5) var backdropTex: texture_2d<f32>;
@group(0) @binding(6) var backdropSamp: sampler;
// a world's surface textures (setSurfaces: cobbles, meadow…), one layer each, tiled in metres
@group(0) @binding(7) var surfTex: texture_2d_array<f32>;
@group(0) @binding(8) var surfSamp: sampler;
// hash2 at each whole point, worked out once (noiseTable): a cell's four corners in one texel
@group(0) @binding(9) var noiseTab: texture_2d<f32>;
// fbm2 and hash3 worked out once (bakeNoise), for the terrain and the weathered masonry
@group(0) @binding(10) var fbmTab: texture_2d<f32>;
@group(0) @binding(11) var hash3Tab: texture_3d<f32>;
@group(2) @binding(0) var<storage, read> skin: array<mat4x4f>;
// a baked clip (crowd fillers): the skin matrices of two neighbouring frames, blended; live avatars b0 = b1 = 0, w = 0
struct Anim { b0: u32, b1: u32, w: f32, pad: f32 };
@group(2) @binding(1) var<uniform> anim: Anim;
fn skinAt(i: u32) -> mat4x4f { return skin[anim.b0 + i] * (1.0 - anim.w) + skin[anim.b1 + i] * anim.w; }
@group(1) @binding(0) var<uniform> D: Draw;
@group(1) @binding(1) var tex: texture_2d<f32>;
@group(1) @binding(2) var samp: sampler;
@group(1) @binding(3) var creaseTex: texture_2d<f32>;
@group(1) @binding(4) var faceTex: texture_2d<f32>;

struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
  @location(3) col: vec4f,
};

@vertex
fn vs(@location(0) p: vec3f, @location(1) n: vec3f, @location(2) uv: vec2f, @location(3) c: vec4f) -> VOut {
  var o: VOut;
  let w = D.model * vec4f(p, 1.0);
  var clip = F.viewProj * w;
  clip.z = 0.5 * (clip.z + clip.w);           // GL clip depth [-1, 1] → WebGPU [0, 1]
  o.pos = clip;
  o.world = w.xyz;
  o.normal = (D.normalMat * vec4f(n, 0.0)).xyz;
  o.uv = uv;
  o.col = c;
  return o;
}

fn octDecode(p: u32) -> vec3f {
  let e = unpack2x16snorm(p);
  var n = vec3f(e.x, e.y, 1.0 - abs(e.x) - abs(e.y));
  if (n.z < 0.0) {
    let s = select(vec2f(-1.0), vec2f(1.0), n.xy >= vec2f(0.0));
    n = vec3f((vec2f(1.0) - abs(n.yx)) * s, n.z);
  }
  return normalize(n);
}
fn skinMatrix(bi: u32, bw: u32) -> mat4x4f {
  let w = unpack4x8unorm(bw);
  var m = mat4x4f(vec4f(0.0), vec4f(0.0), vec4f(0.0), vec4f(0.0));
  for (var k = 0u; k < 4u; k++) { if (w[k] > 0.0) { m += skinAt((bi >> (8u * k)) & 0xFFu) * w[k]; } }
  return m;
}
// avatars: linear blend skinning (skin matrices take bind space to the display frame), then placement
@vertex
fn vsSkinned(@location(0) p: vec3f, @location(1) n: u32, @location(2) uv: vec2f, @location(3) bi: u32, @location(4) bw: u32) -> VOut {
  var o: VOut;
  let m = skinMatrix(bi, bw);
  let w = D.model * (m * vec4f(p, 1.0));
  var clip = F.viewProj * w;
  clip.z = 0.5 * (clip.z + clip.w);
  o.pos = clip;
  o.world = w.xyz;
  o.normal = (D.normalMat * (m * vec4f(octDecode(n), 0.0))).xyz;
  o.uv = uv;
  o.col = vec4f(1.0);
  return o;
}

fn pcf(map: texture_depth_2d, M: mat4x4f, texel: f32, pos: vec3f) -> f32 {
  let lp = M * vec4f(pos, 1.0);
  let uv = lp.xy * vec2f(0.5, -0.5) + 0.5;
  if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0)) || lp.z > 1.0) { return 1.0; }
  let t = texel * 1.5;
  var s = textureSampleCompareLevel(map, shadowSamp, uv, lp.z);
  s += textureSampleCompareLevel(map, shadowSamp, uv + vec2f(t, t), lp.z);
  s += textureSampleCompareLevel(map, shadowSamp, uv + vec2f(-t, t), lp.z);
  s += textureSampleCompareLevel(map, shadowSamp, uv + vec2f(t, -t), lp.z);
  s += textureSampleCompareLevel(map, shadowSamp, uv + vec2f(-t, -t), lp.z);
  return s / 5.0;
}

// sun visibility from the shadow map: 5 bilinear PCF taps, normal-offset bias
fn sunShadow(world: vec3f, n: vec3f, foliage: bool) -> f32 {
  var av = 1.0;
  if (F.shadow2.x > 0.0) { av = pcf(avatarShadowMap, F.lightViewProj2, F.shadow2.y, world + n * 0.02); }
  if (F.shadow.x == 0.0) { return av; }
  let off = select(0.04, 0.12, foliage);
  let lp = F.lightViewProj * vec4f(world + n * off - F.sunDir.xyz * select(0.0, 0.1, foliage), 1.0);
  let uv = lp.xy * vec2f(0.5, -0.5) + 0.5;
  if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0)) || lp.z > 1.0) { return av; }
  let t = F.shadow.y * 1.5;
  var s = textureSampleCompareLevel(shadowMap, shadowSamp, uv, lp.z);
  s += textureSampleCompareLevel(shadowMap, shadowSamp, uv + vec2f(t, t), lp.z);
  s += textureSampleCompareLevel(shadowMap, shadowSamp, uv + vec2f(-t, t), lp.z);
  s += textureSampleCompareLevel(shadowMap, shadowSamp, uv + vec2f(t, -t), lp.z);
  s += textureSampleCompareLevel(shadowMap, shadowSamp, uv + vec2f(-t, -t), lp.z);
  return min(s / 5.0, av);
}

fn roomLight(i: u32, world: vec3f, N: vec3f) -> vec3f {
  let L = &roomLights[i];
  let p = L.pos; let d = p.xyz - world;
  let r2 = dot(d, d);
  let q = min(r2 / (p.w * p.w), 1.0);
  let win = 1.0 - q * q;
  let nl = max(0.0, dot(N, d * inverseSqrt(max(r2, 1e-6))) * 0.85 + 0.15);
  // (candles and fires flicker, Dave, 9 Dec: bmax.w, worked out once a frame for each light, #flicker below; it was
  // worked out for every light at every pixel, a quarter of the chapel's frame: 22 Dec)
  let c = L.col;
  return c.rgb * (L.bmax.w * c.w * nl * win * win / (r2 + 0.6));
}
// a room's lights follow each other and share its box (bmin.w: how many, from i on): a pixel outside the box passes them
// all by at once (every pixel in the castle had tested all 32: 22 Dec). Adds theirs to acc; returns the next room's first.
fn roomOf(i: u32, last: u32, world: vec3f, N: vec3f, acc: ptr<function, vec3f>) -> u32 {
  let L = &roomLights[i];
  let fr = L.frame; let lo = L.bmin; let hi = L.bmax.xyz;
  let n = min(u32(lo.w), last - i);
  let dx = world.x - fr.x; let dz = world.z - fr.y;
  let lx = fr.z * dx - fr.w * dz; let lz = fr.w * dx + fr.z * dz;
  let m = 0.16;
  if (lx < lo.x - m || lx > hi.x + m || lz < lo.z - m || lz > hi.z + m || world.y < lo.y || world.y > hi.y) { return i + max(n, 1u); }
  var a = vec3f(0.0);
${Array.from({ length: ROOM_UNROLL }, (_, k) => `  if (n > ${k}u) { a += roomLight(i + ${k}u, world, N); }`).join('\n')}
  if (n > ${ROOM_UNROLL}u) { for (var k = ${ROOM_UNROLL}u; k < n; k++) { a += roomLight(i + k, world, N); } }
  *acc += a;
  return i + max(n, 1u);
}
// the lights tested are the draw's own range (its building and storey): params.z first, params.w count
// (rooms and lights written out, not loops: going round the loops cost more than the lights themselves did, 22 Dec)
fn roomLighting(world: vec3f, N: vec3f) -> vec3f {
  var acc = vec3f(0.0);
  if (F.shadow.w == 0.0) { return acc; }
  var i = u32(D.params.z);
  let last = min(i + u32(D.params.w), u32(F.shadow.z));
  if (i < last) { i = roomOf(i, last, world, N, &acc); }
  if (i < last) { i = roomOf(i, last, world, N, &acc); }
  if (i < last) { i = roomOf(i, last, world, N, &acc); }
  if (i < last) { while (i < last) { i = roomOf(i, last, world, N, &acc); } }
  return acc;
}

fn aces(x: vec3f) -> vec3f {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), vec3f(0.0), vec3f(1.0));
}
fn toSrgb(c: vec3f) -> vec3f {
  return select(1.055 * pow(c, vec3f(1.0 / 2.4)) - 0.055, c * 12.92, c <= vec3f(0.0031308));
}

// ---- procedural surfaces (value noise; high frequencies fade with the pixel footprint)
fn hash2(p: vec2f) -> f32 {
  var q = fract(p * vec2f(123.34, 456.21));
  q += dot(q, q + 45.32);
  return fract(q.x * q.y);
}
fn hash3(p: vec3f) -> f32 {
  var q = fract(p * vec3f(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yxz + 33.33);
  return fract((q.x + q.y) * q.z);
}
${NOISE2}fn noise3(p: vec3f) -> f32 {
  let i = floor(p); let f = fract(p); let u = f * f * (3.0 - 2.0 * f);
  let a = mix(mix(hash3(i), hash3(i + vec3f(1, 0, 0)), u.x), mix(hash3(i + vec3f(0, 1, 0)), hash3(i + vec3f(1, 1, 0)), u.x), u.y);
  let b = mix(mix(hash3(i + vec3f(0, 0, 1)), hash3(i + vec3f(1, 0, 1)), u.x), mix(hash3(i + vec3f(0, 1, 1)), hash3(i + vec3f(1, 1, 1)), u.x), u.y);
  return mix(a, b, u.z);
}
// detail noise at frequency f, faded to 0.5 when a pixel covers more than ~half a period (and not
// computed at all once faded: Dave, 1 Dec, the ground was a third of the GPU's frame)
fn detail(p: vec2f, f: f32, fw: f32) -> f32 {
  let k = clamp(fw * f * 2.0 - 0.5, 0.0, 1.0);
  if (k >= 1.0) { return 0.5; }
  return mix(noise2(p * f), 0.5, k);
}
// fbm2 with level of detail: p is the world position times f0 (the first octave's frequency per
// metre); octaves finer than a pixel (fw metres) fade to their mean and are skipped
fn fbm2L(p: vec2f, f0: f32, fw: f32) -> f32 {
  var s = 0.0; var a = 0.5; var q = p; var f = f0;
  for (var i = 0; i < 5; i++) {
    let k = clamp(fw * f * 2.0 - 0.5, 0.0, 1.0);
    if (k >= 1.0) { s += a * 0.5 * (2.0 - pow(0.5, f32(4 - i))) ; break; }
    s += a * mix(noise2(q), 0.5, k);
    q = q * 2.03 + vec2f(17.1, 3.7); a *= 0.5; f *= 2.03;
  }
  return s;
}

// fbm2L by one look at the baked fbm2 (22 Dec: it took ten to twenty-five noises a pixel of the castle's ground), its mips
// fading what is finer than a pixel; mirrored beyond 64 units of q from the origin
fn fbmT(q: vec2f, f0: f32, fw: f32) -> f32 {
  let u = (q + 64.0) / 128.0;
  let m = 1.0 - abs(1.0 - (u - 2.0 * floor(u * 0.5)));
  return textureSampleLevel(fbmTab, surfSamp, m, log2(max(fw * f0 * ${FBM_N / 128}.0, 1.0))).r;
}
// noise3 by one filtered look at the baked hash3 (the same near the origin, repeated beyond the table)
fn noise3T(p: vec3f) -> f32 {
  let i = floor(p); let f = p - i;
  return textureSampleLevel(hash3Tab, surfSamp, (i + f * f * (3.0 - 2.0 * f) + 0.5) / vec3f(${HASH3_N.map((n) => n + '.0').join(', ')}), 0.0).r;
}

fn grass(p: vec2f, fw: f32) -> vec3f {
  let patches = fbm2L(p * 0.07, 0.07, fw);
  var c = mix(vec3f(0.05, 0.12, 0.02), vec3f(0.11, 0.19, 0.035), patches);
  c *= 0.82 + 0.36 * detail(p, 1.7, fw);
  c *= 0.85 + 0.3 * detail(p, 9.0, fw);
  c *= 0.85 + 0.3 * detail(p + 7.3, 31.0, fw);
  // mowing stripes, 1.5 m wide along x
  let stripe = select(0.94, 1.06, fract(p.y / 3.0) < 0.5);
  return c * mix(stripe, 1.0, clamp(fw * 2.0, 0.0, 1.0));
}
fn soil(p: vec2f, fw: f32) -> vec3f {
  var c = vec3f(0.07, 0.04, 0.022) * (0.75 + 0.5 * fbm2L(p * 3.0, 3.0, fw));
  c *= 0.8 + 0.4 * detail(p, 23.0, fw);
  return c;
}
fn paving(p: vec2f, fw: f32) -> vec3f {
  // 0.6 × 0.45 m slabs in stretcher bond, joints 8 mm
  var q = p / vec2f(0.6, 0.45);
  let row = floor(q.y);
  q.x += 0.5 * (row - 2.0 * floor(row / 2.0));
  let cell = floor(q);
  let f = fract(q);
  let tone = 0.85 + 0.25 * hash2(cell);
  var c = vec3f(0.20, 0.19, 0.175) * tone * (0.9 + 0.2 * detail(p, 14.0, fw));
  let e = min(min(f.x, 1.0 - f.x) * 0.6, min(f.y, 1.0 - f.y) * 0.45);
  let j = 1.0 - smoothstep(0.004, 0.004 + fw, e);
  return mix(c, c * 0.45, j * (1.0 - clamp(fw * 40.0 - 0.5, 0.0, 1.0)));
}
fn gravel(p: vec2f, fw: f32) -> vec3f {
  var c = vec3f(0.22, 0.19, 0.15) * (0.9 + 0.2 * fbm2L(p * 1.3, 1.3, fw));
  c *= 0.75 + 0.5 * detail(p, 45.0, fw);
  c *= 0.85 + 0.3 * detail(p + 3.1, 17.0, fw);
  return c;
}
fn ground(world: vec3f) -> vec3f {
  let p = world.xz;
  let fw = max(length(dpdx(p)), length(dpdy(p)));
  // ragged edges: offset the map lookup by a few cm of noise
  // (only where a pixel is smaller than the raggedness)
  var jit = vec2f(0.0);
  if (fw < 0.06) { jit = (vec2f(noise2(p * 3.1), noise2(p * 3.1 + 11.0)) - 0.5) * 0.06 * (1.0 - fw / 0.06); }
  let uv = (p + jit - D.params.xy) * D.params.zw;
  var w = vec3f(0.0);
  if (all(uv >= vec2f(0.0)) && all(uv <= vec2f(1.0))) { w = textureSampleLevel(tex, samp, uv, 0.0).rgb; }
  let lawn = max(0.0, 1.0 - w.r - w.g - w.b);
  var c = vec3f(0.0);
  if (lawn > 0.003) { c += grass(p, fw) * lawn; }
  if (w.r > 0.003) { c += soil(p, fw) * w.r; }
  if (w.g > 0.003) { c += paving(p, fw) * w.g; }
  if (w.b > 0.003) { c += gravel(p, fw) * w.b; }
  return c;
}
// mountain terrain (procId 13; packages/mountain-terrain): alpine meadow, conifer forest below the tree
// line, rock where it is steep and snow high up, chosen by height (y = 0 is the castle's courtyards,
// 2,450 m up) and slope; the material map's paving, gravel and soil over it where the site paints them
// D.baseColor (unused otherwise by the terrain): x the paving's surface layer + 1 (0: the procedural
// slabs), y its tile (m); z the meadow's layer + 1, w its tile. surfTex is sampled with explicit
// gradients (taken here, where control flow is uniform)
fn surf(layer: f32, p: vec2f, tile: f32, gx: vec2f, gy: vec2f) -> vec3f {
  return textureSampleGrad(surfTex, surfSamp, p / tile, i32(layer) - 1, gx / tile, gy / tile).rgb;
}
// hex tiling (Dave, 8 Dec: the meadow's tile seams showed from the wall): the plane cut into hexagonal
// cells about half a tile across, each showing the picture at its own random offset and flip, blended
// over the cells' edges (weights sharpened, so mostly one at a time); there is no grid of seams to see
fn hexOne(layer: f32, uv: vec2f, dx: vec2f, dy: vec2f, v: vec2f) -> vec3f {
  let o = vec2f(hash2(v), hash2(v + vec2f(31.7, 11.3)));
  let m = vec2f(select(1.0, -1.0, hash2(v + vec2f(5.1, 2.9)) > 0.5), select(1.0, -1.0, hash2(v + vec2f(8.3, 17.9)) > 0.5));
  return textureSampleGrad(surfTex, surfSamp, uv * m + o * 7.0, i32(layer) - 1, dx * m, dy * m).rgb;
}
fn surfHex(layer: f32, p: vec2f, tile: f32, gx: vec2f, gy: vec2f) -> vec3f {
  let uv = p / tile; let dx = gx / tile; let dy = gy / tile;
  let q = uv * 2.0;
  let sk = vec2f(q.x, -0.57735027 * q.x + 1.15470054 * q.y);
  let base = floor(sk); let f = fract(sk); let z = 1.0 - f.x - f.y;
  let s = step(0.0, -z); let s2 = 2.0 * s - 1.0;
  var w = max(vec3f(-z * s2, s - f.y * s2, s - f.x * s2), vec3f(0.0));
  w = w * w * w * w; w /= max(w.x + w.y + w.z, 1e-5);
  // (a cell with next to no weight here is not read: mostly one of the three counts)
  w = select(w, vec3f(0.0), w < vec3f(0.01)); w /= w.x + w.y + w.z;
  var c = vec3f(0.0);
  if (w.x > 0.0) { c += hexOne(layer, uv, dx, dy, base + vec2f(s, s)) * w.x; }
  if (w.y > 0.0) { c += hexOne(layer, uv, dx, dy, base + vec2f(s, 1.0 - s)) * w.y; }
  if (w.z > 0.0) { c += hexOne(layer, uv, dx, dy, base + vec2f(1.0 - s, s)) * w.z; }
  return c;
}
// rock faces (Dave, 9 Dec: the steep terrain read as a grey fog): his rock-face picture projected three
// ways (triplanar, each plane hex tiled), two scales (the larger turned and 6 times larger, taking over
// with distance); D.eye: [layer + 1, tile]
fn rockTri(w: vec3f, n: vec3f, tile: f32, wx: vec3f, wy: vec3f) -> vec3f {
  var b = pow(abs(n), vec3f(4.0)); b /= (b.x + b.y + b.z);
  let L = D.eye.x;
  var c = vec3f(0.0);
  if (b.x > 0.02) { c += b.x * surfHex(L, w.zy, tile, wx.zy, wy.zy); }
  if (b.y > 0.02) { c += b.y * surfHex(L, w.xz, tile, wx.xz, wy.xz); }
  if (b.z > 0.02) { c += b.z * surfHex(L, w.xy, tile, wx.xy, wy.xy); }
  return c / max(b.x * step(0.02, b.x) + b.y * step(0.02, b.y) + b.z * step(0.02, b.z), 1e-3);
}
// (hidden: the panorama covers it here, terrainFade; nothing is worked out)
fn terrainFade(world: vec3f) -> f32 {
  let d = world - F.camPos.xyz; let dist = length(d);
  return smoothstep(250.0, 400.0, dist) * smoothstep(-0.16, -0.06, d.y / max(dist, 1e-3));
}
fn terrainCol(world: vec3f, n: vec3f, hidden: bool) -> vec3f {
  let p = world.xz;
  let gx = dpdx(p); let gy = dpdy(p);
  let wgx = dpdx(world); let wgy = dpdy(world);
  let fw = max(length(gx), length(gy));
  if (hidden) { return vec3f(0.0); }
  let h = world.y;
  // the site's own surfaces (courtyards, paths) first: where they cover the ground wholly, the meadow, forest,
  // rock and snow below are not worked out at all (they had been, for every courtyard pixel, and thrown away; 13 Dec)
  let uv = (p - D.params.xy) * D.params.zw;
  let onSite = all(uv >= vec2f(0.0)) && all(uv <= vec2f(1.0)) && abs(h) < 0.5;
  var w = vec3f(0.0); var trod = 0.0;
  if (onSite) { let m = textureSampleLevel(tex, samp, uv, 0.0); w = m.rgb; trod = 1.0 - m.a; }
  let rest = select(1.0, max(0.0, 1.0 - w.r - w.g - w.b), onSite);
  var c = vec3f(0.0);
  if (rest > 0.003) {
  let slope = 1.0 - clamp(n.y, 0.0, 1.0);
  let big = fbmT(p * 0.004, 0.004, fw);
  let mid = fbmT(p * 0.025 + 3.0, 0.025, fw);
  // alpine meadow: greens, with drier, browner patches, and thinner turf higher up
  c = mix(vec3f(0.06, 0.095, 0.026), vec3f(0.115, 0.13, 0.045), big);
  c = mix(c, vec3f(0.12, 0.1, 0.055), smoothstep(0.5, 0.75, mid) * 0.7);
  c = mix(c, c * vec3f(1.05, 0.9, 0.8), smoothstep(0.0, 350.0, h));
  c *= 0.8 + 0.4 * detail(p, 0.9, fw);
  c *= 0.85 + 0.3 * detail(p + 5.0, 6.0, fw);
  c *= 0.85 + 0.3 * detail(p + 7.3, 31.0, fw);
  if (D.baseColor.z > 0.5) {
    // near by, the meadow's own picture (rocks and alpine grass), the procedural colour further off
    // (two scales, the larger turned 37 degrees, mixed by noise, so the picture's repeat does not show
    // as a grid; from a few cm per pixel the procedural colour alone)
    // (Dave, 8 Dec: from the wall the meadow looked low resolution, the picture faded to the plain
    // procedural colour a few metres off, through a grey haze where its rocks averaged out). Now: hex
    // tiled (no seams), a second scale 5 times larger taking over with distance, carried much further;
    // and the picture as detail over the procedural colour (divided by its own average, the top mip), so
    // its rocks and grass add texture while the colour of slope, dry patches and height stays
    let near = 1.0 - smoothstep(0.08, 0.6, fw);
    if (near > 0.0) {
      let R = mat2x2f(0.8, 0.6, -0.6, 0.8);
      let L = i32(D.baseColor.z) - 1;
      let avg = max(textureSampleLevel(surfTex, surfSamp, vec2f(0.5), L, 10.0).rgb, vec3f(0.02));
      let m = clamp(smoothstep(0.01, 0.06, fw) + 0.35 * (noise2(p * 0.06 + 3.0) - 0.5), 0.0, 1.0);
      var a = vec3f(0.0); var b = vec3f(0.0);            // (each scale only where it shows)
      if (m < 1.0) { a = surfHex(D.baseColor.z, p, D.baseColor.w, gx, gy); }
      if (m > 0.0) { b = surfHex(D.baseColor.z, R * p + vec2f(13.0, 7.0), D.baseColor.w * 5.0, R * gx, R * gy); }
      let det = mix(vec3f(1.0), mix(a, b, m) / avg, 0.75 - 0.3 * m);     // (softer further off: the rocks read as white speckle)
      c = c * mix(vec3f(1.0), mix(det, vec3f(dot(det, vec3f(0.333))), 0.3), near * (1.0 - smoothstep(60.0, 160.0, abs(h))));
    }
  }
  // conifer forest in patches below the tree line (about 300 m below the castle)
  let line = smoothstep(-200.0, -330.0, h + 140.0 * (big - 0.5));
  // (forest, scree and rock, and snow are each worked out only where they show: 22 Dec)
  if (line > 0.0) {
    let patchy = smoothstep(0.4, 0.55, fbmT(p * 0.011 + 5.0, 0.011, fw));
    let forest = line * patchy * (1.0 - smoothstep(0.5, 0.72, slope));
    let crowns = vec3f(0.022, 0.04, 0.024) * (0.55 + 0.9 * detail(p, 0.3, fw));
    c = mix(c, crowns, forest);
  }
  // scree below the rock, then rock where it is steep (grey-brown, faintly bedded)
  let sc = smoothstep(0.22, 0.34, slope + 0.15 * (mid - 0.5)) * 0.6;
  let rk = smoothstep(0.3, 0.46, slope + 0.14 * (big - 0.5));
  if (sc + rk > 0.0) {
  var rock = mix(vec3f(0.1, 0.095, 0.09), vec3f(0.17, 0.155, 0.14), fbmT(p * 0.03, 0.03, fw));
  let bed = noise2(vec2f(h * 0.12 + 4.0 * noise2(p * 0.015), 0.5));
  rock *= 0.85 + 0.25 * bed * (1.0 - clamp(fw * 0.2, 0.0, 1.0));
  var scree = vec3f(0.17, 0.16, 0.15) * (0.75 + 0.5 * detail(p, 1.3, fw));
  if (D.eye.x > 0.5) {
    // the picture as detail over the procedural colour (divided by its own average, the top mip), the
    // finer scale giving way to the coarser by distance (fw3: metres per pixel on the face); the scree
    // (Dave, 9 Dec: it was the pale grey "fog" on the slopes) the same broken rock, darker and with the
    // meadow showing between, in patches
    let fw3 = max(length(wgx), length(wgy));
    let R = mat3x3f(0.8, 0.0, 0.6, 0.0, 1.0, 0.0, -0.6, 0.0, 0.8);
    let m = smoothstep(0.004, 0.03, fw3 / D.eye.y);
    var a = vec3f(0.0); var b = vec3f(0.0);
    if (m < 1.0) { a = rockTri(world, n, D.eye.y, wgx, wgy); }
    if (m > 0.0) { b = rockTri(R * world + vec3f(11.0, 5.0, 3.0), R * n, D.eye.y * 6.0, R * wgx, R * wgy); }
    let avg = max(textureSampleLevel(surfTex, surfSamp, vec2f(0.5), i32(D.eye.x) - 1, 10.0).rgb, vec3f(0.02));
    let det = mix(a, b, m) / avg;
    // and at large scale, which the picture's mips lose from 100 m off: strata, dark water streaks down
    // the faces, patchy tone (the terrain's faces are smooth, with no ledges to cast shadows of their own)
    let strata = noise2(vec2f(h * 0.09 + 3.0 * noise2(p * 0.01), 1.7));
    // (streaks always straight down: across the face by whichever of x and z runs along it)
    let fx = abs(n.x) / max(abs(n.x) + abs(n.z), 1e-3);
    let sx = noise2(vec2f(world.z * 0.15, h * 0.006 + 3.0));
    let sz = noise2(vec2f(world.x * 0.15, h * 0.006 + 9.0));
    let streak = smoothstep(0.6, 0.85, mix(sz, sx, fx)) * 0.75;
    let tone = fbmT(p * 0.02 + 7.0, 0.02, fw);
    rock = rock * det * (0.55 + 0.6 * tone) * (0.75 + 0.45 * strata) * (1.0 - 0.45 * streak);
    let gaps = smoothstep(0.35, 0.7, fbmT(p * 0.08 + 13.0, 0.08, fw));
    scree = mix(vec3f(0.12, 0.112, 0.1) * det, c, 0.55 * gaps);
  } else {
    rock *= 0.8 + 0.4 * detail(p + 2.0, 2.5, fw);
  }
  c = mix(c, scree, sc);
  c = mix(c, rock, rk);
  }
  // snow high up, except on the steepest faces
  let sn = smoothstep(380.0, 470.0, h + 220.0 * (big - 0.5) + 60.0 * (mid - 0.5)) * (1.0 - smoothstep(0.5, 0.75, slope));
  if (sn > 0.0) { c = mix(c, vec3f(0.78, 0.81, 0.86) * (0.9 + 0.1 * detail(p, 0.5, fw)), sn); }
  }
  // the site's own surfaces over it, as on the park's ground
  if (onSite) {
    var s = c * rest;
    if (w.r > 0.003) { s += soil(p, fw) * w.r; }
    if (w.g > 0.003) {
      var pv = vec3f(0.0);
      if (D.baseColor.x <= 0.5) { pv = paving(p, fw); } else {
        pv = surf(D.baseColor.x, p, D.baseColor.y, gx, gy);
        // used and unkempt (Dave, 8 Dec): dirt packed into the joints everywhere, and patches of it
        // trodden over the stones here and there, with a few damp, darker stains
        let lum = dot(pv, vec3f(0.2126, 0.7152, 0.0722));
        // (a worn way: its edges wander; in the middle feet keep the stones clean of loose dirt)
        let way = clamp(trod * 1.25 + 0.7 * (fbmT(p * 0.45 + 31.0, 0.45, fw) - 0.5) * smoothstep(0.0, 0.2, trod), 0.0, 1.0);
        let core = smoothstep(0.4, 0.85, way);
        let patches = smoothstep(0.35, 0.62, fbmT(p * 0.25 + 9.0, 0.25, fw)) * (0.75 + 0.25 * detail(p + 1.7, 3.0, fw)) * (1.0 - 0.85 * core);
        let joints = 1.0 - smoothstep(0.06, 0.3, lum);
        let d = clamp(patches * 0.55 + joints * (0.4 + 0.45 * patches), 0.0, 0.8);
        let dirt = vec3f(0.15, 0.11, 0.07) * (0.7 + 0.5 * detail(p, 9.0, fw)) * (0.85 + 0.3 * fbmT(p * 1.1, 1.1, fw));
        pv = mix(pv, dirt, d);
        pv *= 1.0 - 0.3 * smoothstep(0.6, 0.8, fbmT(p * 0.09 + 21.0, 0.09, fw));
        // a well worn way (Dave, 30 Dec: "I see that we already have dirt on the cobbles, but could be enhanced to show well worn paths"): the stones
        // rubbed smooth and paler by feet, the joints between them trodden full; mud and grass where the feet thin out
        if (way > 0.0) {
          let flat = surf(D.baseColor.x, p, D.baseColor.y, gx + vec2f(0.12, 0.0), gy + vec2f(0.0, 0.12));
          let seam = 1.0 - smoothstep(0.4, 0.85, lum / max(dot(flat, vec3f(0.2126, 0.7152, 0.0722)), 0.01));   // (between the stones, by the picture)
          let rubbed = mix(pv, flat, 0.25) * vec3f(1.5, 1.42, 1.28);
          let filled = mix(rubbed, vec3f(0.2, 0.16, 0.11) * (0.75 + 0.5 * detail(p, 7.0, fw)), seam * 0.7);
          pv = mix(pv, filled, core);
          let edge = smoothstep(0.03, 0.25, way) * (1.0 - smoothstep(0.35, 0.75, way));
          if (edge > 0.0) {
            let mud = edge * smoothstep(0.28, 0.52, fbmT(p * 0.9 + 17.0, 0.9, fw));
            pv = mix(pv, vec3f(0.085, 0.06, 0.038) * (0.75 + 0.5 * detail(p, 11.0, fw)), mud * (0.42 + 0.5 * seam));
            let tuft = edge * smoothstep(0.38, 0.56, fbmT(p * 1.3 + 41.0, 1.3, fw)) * clamp(seam * 1.1 + 0.9 * (detail(p + 3.0, 5.0, fw) - 0.55), 0.0, 1.0);
            pv = mix(pv, vec3f(0.075, 0.1, 0.035) * (0.6 + 0.8 * detail(p, 40.0, fw)), tuft * 0.8);
          }
        }
      }
      s += pv * w.g;
    }
    if (w.b > 0.003) { s += gravel(p, fw) * w.b; }
    c = s;
  }
  return c;
}
// building surfaces (procId 5): uv in metres; pattern 1 brick, 2 roof tiles, 3 floorboards,
// 4 ceramic tiles, 5 plaster/render, 6 carpet/fabric, 7 ashlar (coursed stone), 0 plain
fn joint(e: f32, w: f32, fw: f32) -> f32 { return 1.0 - smoothstep(w, w + fw, e); }
// A wall outdoors for centuries (Dave, 30 Dec: "make exterior stone work look old and weathered"): t the wall's picture here, m the same blurred over
// about a stone, w the place, n which way it faces, fw a pixel's size (m), high where its rain runs start (m), wet 0 where no rain comes. Worked out here from the noise there is: no picture of its own.
fn aged(t: vec3f, m: vec3f, w: vec3f, n: vec3f, fw: f32, high: f32, wet: f32) -> vec3f {
  let lum = dot(t, vec3f(0.2126, 0.7152, 0.0722)) / max(dot(m, vec3f(0.2126, 0.7152, 0.0722)), 0.01);
  let joint = 1.0 - smoothstep(0.35, 0.8, lum);
  let along = w.x * n.z - w.z * n.x;                       // (metres along the wall)
  let upward = smoothstep(0.55, 0.9, n.y); let side = 1.0 - upward;
  // the stones greyer and duller than when cut, each a little its own shade; the joints washed out and dark
  let grey = dot(t, vec3f(0.3, 0.55, 0.15));
  var c = mix(t, vec3f(grey) * vec3f(1.02, 1.0, 0.95), 0.4) * 0.74;
  c *= 0.68 + 0.64 * noise3T(vec3f(along * 2.3, w.y * 4.2, 1.5));
  c *= 0.8 + 0.4 * noise3T(w * 0.16 + 3.0);
  c *= 1.0 - 0.5 * joint;
  // (each thing below only where it can show: a look at the noise for every pixel of a wall adds up)
  // rain: dark runs from the top down, each its own width and length, and paler washed stone between them
  var streak = 0.0;
  if (side * wet > 0.0) {
    let slow = noise3T(vec3f(along * 0.65, w.y * 0.3, 27.0));
    let u = along + 0.25 * slow;
    let run = noise3T(vec3f(u * 1.5, 0.5, 21.0)) * 0.5 + noise3T(vec3f(u * 7.3, w.y * 0.16, 23.0)) * 0.5;
    let down = clamp((high - w.y) / (1.0 + 7.5 * slow), 0.0, 1.0);
    streak = smoothstep(0.46, 0.68, run) * (1.0 - smoothstep(0.15, 1.0, down)) * side;
    c = mix(c, c * vec3f(0.36, 0.36, 0.34), streak * 0.8);
    c *= 1.0 + 0.28 * smoothstep(0.5, 0.3, run) * (1.0 - 0.7 * down) * side * (1.0 - joint);
  }
  // damp risen from the ground, uneven along its top, green with algae low down, and mud splashed up by the rain
  var damp = 0.0;
  if (side > 0.0 && w.y < 3.4) {
    let top = 0.35 + 3.0 * noise3T(vec3f(along * 0.42, 0.5, 33.0)) * noise3T(vec3f(along * 1.9, 0.5, 35.0));
    damp = (1.0 - smoothstep(top * 0.45, top, w.y)) * side;
    c = mix(c, c * vec3f(0.5, 0.54, 0.42), damp);
    if (w.y < 0.6) { c = mix(c, vec3f(0.12, 0.09, 0.06) * (0.6 + 0.6 * lum), 0.55 * side * (1.0 - smoothstep(0.05, 0.4, w.y + 0.3 * (noise3T(w * 3.0) - 0.5)))); }
  }
  // moss in the joints and on what faces up, in patches; more where it is damp
  let broad = noise3T(w * 0.55 + 41.0) * 0.65 + 0.16 * damp + 0.1 * upward * wet - 0.05 * n.z - 0.12 * (1.0 - wet);   // (north is -z: more on the shaded sides)
  if (broad > 0.15) {
    let moss = clamp(smoothstep(0.5, 0.68, broad + noise3T(w * 2.6 + 43.0) * 0.35) * (0.12 + 0.8 * joint + 0.35 * upward), 0.0, 0.85);
    c = mix(c, vec3f(0.07, 0.08, 0.03) * (0.5 + 0.8 * lum), moss);
  }
  // lichen: crusts of all sizes, crowded here and absent there, pale grey and orange-yellow, on the dry faces of the stones
  let dry = (1.0 - joint) * (1.0 - damp) * (1.0 - 0.8 * streak) * (1.0 - smoothstep(0.03, 0.12, fw)) * wet;
  if (dry > 0.02) {
    let here = noise3T(w * 0.6 + 53.0);                    // (high: the pale kind; low: the gold)
    let few = smoothstep(0.35, 0.75, here); let gild = smoothstep(0.5, 0.22, here);
    if (max(few, gild) > 0.05) {
      var crust = noise3T(w * 6.1 + 51.0) * 0.5 + noise3T(w * 17.0 + 52.0) * 0.5;
      if (fw < 0.02) { crust += 0.16 * (noise3T(w * 47.0) - 0.5); }
      c = mix(c, vec3f(0.42, 0.43, 0.37) * (0.7 + 0.3 * lum), smoothstep(0.0, 0.07, crust - mix(0.85, 0.56, few)) * dry * 0.7);
      c = mix(c, vec3f(0.36, 0.23, 0.07) * (0.5 + 0.5 * lum), smoothstep(0.0, 0.07, crust - mix(0.95, 0.62, gild)) * dry * 0.6);
    }
  }
  return c;
}
// A floor much used indoors (Dave, 30 Dec: "make the paths and alehouse floor look dirty and used"): k its marks here (js/buildings.js marksOf): x grease, y tread, z ale.
fn used(t: vec3f, m: vec3f, w: vec3f, k: vec3f) -> vec3f {
  let lum = dot(t, vec3f(0.2126, 0.7152, 0.0722)) / max(dot(m, vec3f(0.2126, 0.7152, 0.0722)), 0.01);
  let joint = 1.0 - smoothstep(0.4, 0.85, lum);
  let slow = noise3T(vec3f(w.x * 0.9, 1.5, w.z * 0.9)); let mid = noise3T(vec3f(w.x * 3.7, 4.5, w.z * 3.7)); let fine = noise3T(vec3f(w.x * 17.0, 7.5, w.z * 17.0));
  let rag = (slow - 0.5) * 0.7 + (mid - 0.5) * 0.45 + (fine - 0.5) * 0.2;
  // grime in the joints everywhere, and in dull patches over the stones
  var c = mix(t, vec3f(0.07, 0.05, 0.033) * (0.6 + 0.8 * fine), joint * 0.65);
  let dull = smoothstep(0.3, 0.7, slow * 0.6 + mid * 0.4);
  c = mix(c * 0.74, vec3f(0.085, 0.062, 0.04) * (0.5 + 0.5 * lum) * (0.75 + 0.5 * fine), 0.2 + 0.4 * dull);
  // where feet go: the stones rubbed smooth and paler, the earth they bring trodden into the joints
  let trod = smoothstep(0.25, 0.75, k.y + rag * 0.6 * smoothstep(0.0, 0.2, k.y));
  c = mix(c, mix(mix(t, m, 0.35) * vec3f(1.75, 1.6, 1.36), vec3f(0.2, 0.15, 0.095) * (0.7 + 0.6 * fine), joint * 0.75), trod * 0.9);
  // grease and soot, black-brown, thickest in the joints, ragged at its edge
  let grease = smoothstep(0.3, 0.85, k.x + rag * smoothstep(0.0, 0.15, k.x));
  c = mix(c, c * vec3f(0.3, 0.25, 0.2) + vec3f(0.004, 0.003, 0.002), grease * (0.8 + 0.2 * joint));
  // ale: dark and brown while it is wet, with a line where its edge has dried, and splashes about it
  let pool = k.z + rag * 0.9 * smoothstep(0.0, 0.1, k.z);
  let wet = smoothstep(0.48, 0.53, pool);
  c = mix(c, c * vec3f(0.42, 0.31, 0.19), wet * 0.85);
  c = mix(c, vec3f(0.05, 0.03, 0.014), 0.5 * smoothstep(0.42, 0.48, pool) * (1.0 - wet));
  return c;
}
fn pattern(kind: u32, uv: vec2f, col: vec3f, world: vec3f) -> vec3f {
  let fw = max(length(dpdx(uv)), length(dpdy(uv)));
  let far = clamp(fw * 30.0 - 0.5, 0.0, 1.0);          // patterns fade out where they would alias
  if (kind == 8u) {
    // weathered masonry (Dave, 8 Dec: the castle walls worn and old), over the wall's own picture:
    // blotchy discolouring, grime streaked down by the rain, damp and moss toward the ground
    let w = world;
    let blotch = noise3T(w * 0.12) * 0.6 + noise3T(w * 0.45 + 7.0) * 0.4;
    var c = col * (0.72 + 0.45 * blotch);
    let h = w.x * 0.9 + w.z * 0.9;
    let streak = smoothstep(0.55, 0.85, noise3T(vec3f(h * 1.6, w.y * 0.06, h * 0.3)) * 0.7 + noise3T(vec3f(h * 5.0, w.y * 0.12, 3.0)) * 0.3);
    c *= 1.0 - 0.45 * streak;
    let damp = 1.0 - smoothstep(0.0, 1.8 + 1.2 * noise3T(w * 0.3 + 2.0), w.y);
    c *= 1.0 - 0.35 * damp;
    let moss = smoothstep(0.5, 0.7, noise3T(w * 0.35 + 11.0)) * (1.0 - smoothstep(0.5, 3.5, w.y)) + smoothstep(0.72, 0.85, noise3T(w * 0.5 + 4.0)) * 0.5;
    c = mix(c, c * vec3f(0.55, 0.72, 0.38), clamp(moss, 0.0, 0.85));
    return c;
  }
  if (kind == 1u) {
    var q = uv / vec2f(0.225, 0.075);
    let row = floor(q.y);
    q.x += 0.5 * (row - 2.0 * floor(row / 2.0));
    let cell = floor(q); let f = fract(q);
    let e = min(min(f.x, 1.0 - f.x) * 0.225, min(f.y, 1.0 - f.y) * 0.075);
    let c = col * (0.8 + 0.35 * hash2(cell)) * (0.9 + 0.2 * noise2(uv * 40.0));
    return mix(c, mix(vec3f(0.42, 0.40, 0.37), c, far), joint(e, 0.005, fw) * (1.0 - far));
  }
  if (kind == 7u) {
    // ashlar (the castle's rooms): coursed stone, about 0.3 m courses, each stone its own grey-brown
    var q = uv / vec2f(0.62, 0.31);
    let row = floor(q.y);
    q.x += 0.37 * (row - 2.0 * floor(row / 2.0)) + 0.21 * hash2(vec2f(row, 7.0));
    let cell = floor(q); let f = fract(q);
    let e = min(min(f.x, 1.0 - f.x) * 0.62, min(f.y, 1.0 - f.y) * 0.31);
    let h = hash2(cell);
    let c = col * mix(vec3f(0.82, 0.8, 0.78), vec3f(1.15, 1.05, 0.92), h) * (0.85 + 0.3 * noise2(uv * 9.0)) * (0.9 + 0.2 * noise2(uv * 37.0));
    return mix(c, mix(col * 0.45, c, far), joint(e, 0.012, fw) * (1.0 - far));
  }
  if (kind == 2u) {
    var q = uv / vec2f(0.27, 0.19);
    let row = floor(q.y);
    q.x += 0.5 * (row - 2.0 * floor(row / 2.0));
    let cell = floor(q); let f = fract(q);
    let c = col * (0.8 + 0.3 * hash2(cell)) * (0.75 + 0.25 * f.y);
    let e = min(f.x, 1.0 - f.x) * 0.27;
    return mix(c, c * 0.35, max(joint(e, 0.004, fw), joint(f.y * 0.19, 0.008, fw)) * (1.0 - far));
  }
  if (kind == 3u) {
    var q = uv / vec2f(1.2, 0.14);
    let row = floor(q.y);
    q.x += hash2(vec2f(row, 3.0));
    let cell = floor(q); let f = fract(q);
    let grain = 0.92 + 0.08 * sin(uv.y * 160.0 + noise2(uv * vec2f(2.0, 30.0)) * 6.0);
    let c = col * (0.8 + 0.3 * hash2(cell)) * mix(grain, 1.0, far);
    let e = min(min(f.x, 1.0 - f.x) * 1.2, min(f.y, 1.0 - f.y) * 0.14);
    return mix(c, c * 0.55, joint(e, 0.0015, fw) * (1.0 - far));
  }
  if (kind == 4u) {
    let q = uv / 0.3; let f = fract(q);
    let c = col * (0.95 + 0.08 * hash2(floor(q)));
    let e = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)) * 0.3;
    return mix(c, c * 0.7, joint(e, 0.002, fw) * (1.0 - far));
  }
  if (kind == 5u) { return col * (0.95 + 0.07 * noise3(world * 3.0) + 0.03 * mix(noise2(uv * 25.0), 0.5, far)); }
  if (kind == 6u) { return col * (0.88 + 0.16 * mix(noise2(uv * 60.0), 0.5, far)); }
  return col;
}

// bark: uv.x round the branch (0..1), uv.y metres along it; pat 1 fissured, 0.5 birch, 2 cherry
fn bark(uv: vec2f, col: vec3f, pat: f32) -> vec3f {
  let a = uv.x * 6.2831853;
  let ca = cos(a); let sa = sin(a);
  if (pat < 0.8) {
    var c = col * (0.92 + 0.08 * noise3(vec3f(ca * 3.0, sa * 3.0, uv.y * 3.0)));
    let lent = smoothstep(0.66, 0.74, noise3(vec3f(ca * 1.6, sa * 1.6, uv.y * 16.0)));
    let blotch = smoothstep(0.6, 0.75, noise3(vec3f(ca * 1.1, sa * 1.1, uv.y * 2.2) + 4.0)) * smoothstep(3.0, 0.5, uv.y);
    return mix(c, vec3f(0.03, 0.028, 0.025), max(lent, blotch));
  }
  if (pat > 1.5) {
    let band = smoothstep(0.55, 0.8, noise3(vec3f(ca * 2.0, sa * 2.0, uv.y * 9.0)));
    return col * (0.8 + 0.25 * noise3(vec3f(ca * 4.0, sa * 4.0, uv.y * 4.0))) * (1.0 - 0.45 * band) + vec3f(0.03, 0.025, 0.02) * band;
  }
  let ridge = smoothstep(0.3, 0.7, noise3(vec3f(ca * 2.5, sa * 2.5, uv.y * 1.1)));
  return col * (0.4 + 0.75 * ridge) * (0.85 + 0.3 * noise3(vec3f(ca * 9.0, sa * 9.0, uv.y * 5.0)));
}
fn leafy(world: vec3f, base: vec3f) -> vec3f {
  let n = noise3(world * 9.0) * 0.6 + noise3(world * 27.0) * 0.4;
  let gaps = smoothstep(0.25, 0.05, noise3(world * 14.0 + 5.0));      // dark holes between leaves
  return base * (0.65 + 0.7 * n) * (1.0 - 0.6 * gaps);
}

// the city panorama round the scene (setBackdrop): its texture coordinates for a view direction, and
// its colour there (display colour, haze shifted toward the scene's horizon; alpha 0 in its sky and
// more than ~4 degrees below the horizon)
// smog (setSmog): a brownish grey as bright as the horizon, and how thick it is per metre
fn smogCol() -> vec3f { let l = dot(F.horizon.rgb, vec3f(0.2126, 0.7152, 0.0722)); return vec3f(l) * vec3f(1.0, 0.86, 0.64) * 0.92; }
fn hazeCol() -> vec3f { return mix(F.horizon.rgb, smogCol(), F.fog.y); }
fn hazeDensity() -> f32 { return F.fog.x + 0.035 * pow(F.fog.y, 1.5); }
fn backdropUV(dir: vec3f) -> vec2f {
  let el = asin(clamp(dir.y, -1.0, 1.0));
  return vec2f(0.5 + (atan2(dir.x, dir.z) - F.backdrop.y) / 6.2831853, F.backdrop.z - el * F.backdrop.w);
}
fn backdropAt(dir: vec3f, uv: vec2f, gx: vec2f, gy: vec2f) -> vec4f {
  if (uv.y <= 0.0 || uv.y >= 1.0) { return vec4f(0.0); }
  let el = asin(clamp(dir.y, -1.0, 1.0));
  let b = textureSampleGrad(backdropTex, backdropSamp, uv, gx, gy);
  let sceneHaze = toSrgb(aces(F.horizon.rgb * F.misc.y));
  let w = F.backdrop2.w * (1.0 - smoothstep(0.0, 0.26, el));
  var col = clamp(b.rgb + (sceneHaze - F.backdrop2.rgb) * w, vec3f(0.0), vec3f(1.0));
  // the city a kilometre or so off, through the smog
  col = mix(col, toSrgb(aces(smogCol() * F.misc.y)), clamp(F.fog.y * 1.1, 0.0, 0.92));
  // only the skyline and the buildings' lower floors: further down, the photo's own streets were shot
  // from ~30 m up and would look giant
  // (a whole panorama, backdrop.x 2: all of it, down to the nadir, behind whatever terrain is drawn)
  return vec4f(col, select(b.a * smoothstep(-0.075, -0.055, el), b.a, F.backdrop.x > 1.5));
}
@fragment
fn fs(v: VOut, @builtin(front_facing) front: bool) -> @location(0) vec4f {
  if (D.flags.w == 9u) {
    // mirror glass: its reflection, rendered for this same screen (a view the size of this one)
    let r = textureSampleLevel(tex, samp, v.pos.xy / vec2f(textureDimensions(tex)), 0.0).rgb;
    return vec4f(r * 0.94 + vec3f(0.012, 0.014, 0.016), 1.0);
  }
  var base = D.baseColor * v.col;
  var eyeGlow = vec3f(0.0);   // an eye colour's own light (a channel past 1: the red eyes)
  var smokeA = -1.0;          // smoke's own coverage (pattern 11), in place of the cut-out's
  if (D.flags.w == 12u) {
    // tortoiseshell (glasses' frames): dark brown with amber patches, streaked along the frame
    let m = noise2(v.uv * vec2f(1.0, 3.0)) * 0.65 + noise2(v.uv * vec2f(2.7, 8.0)) * 0.35;
    base = vec4f(mix(vec3f(0.035, 0.012, 0.004), vec3f(0.42, 0.19, 0.05), smoothstep(0.45, 0.75, m)), 1.0);
  }
  if (D.flags.w == 1u) {
    base = vec4f(ground(v.world), 1.0);
  } else if (D.flags.w == 13u) {
    base = vec4f(terrainCol(v.world, normalize(v.normal), F.backdrop.x > 1.5 && terrainFade(v.world) >= 1.0), 1.0);
  } else if (D.flags.w == 2u) {
    base = vec4f(leafy(v.world, base.rgb), 1.0);
  } else if (D.flags.w == 4u) {
    base = vec4f(bark(v.uv, base.rgb, base.a), 1.0);
  } else if (D.flags.w == 5u && u32(D.params.x) == 11u) {
    // smoke (Dave, 9 Dec): wisps rising and curling, drifting side to side, thinning as they climb; lit like
    // anything else (the fire's own light warms them); see-through by alpha to coverage. uv x: the whole
    // number picks the strength (0 wisps in the firebox, 1 a faint haze up the hood), the fraction across
    let t = F.misc.z;
    let k = floor(v.uv.x); let ux = v.uv.x - k; let y = v.uv.y;
    let seed = hash2(floor(v.world.xz * 5.0));
    let toCam = normalize(F.camPos.xyz - v.world);
    let side = smoothstep(0.1, 0.5, abs(dot(normalize(v.normal), toCam)));
    // wisps: a noise rising with time, its x warped by a slower noise so the wisps curl and lean
    let rise = y * 1.6 - t * 0.35;
    let warp = noise2(vec2f(ux * 1.3 + seed * 5.0, rise * 0.7)) - 0.5;
    let q = vec2f((ux + 0.45 * warp) * 3.2 + seed * 7.0, rise);
    let n = noise2(q * 1.2) * 0.55 + noise2(q * 2.7 + vec2f(5.0, 2.0)) * 0.3 + noise2(q * 6.1 + 9.0) * 0.15;
    let edge = smoothstep(0.0, 0.3, ux) * smoothstep(1.0, 0.7, ux);       // clear of the quad's sides
    let fade = smoothstep(0.0, 0.2, y) * (1.0 - smoothstep(0.55, 1.0, y));  // and of its foot and head
    smokeA = smoothstep(0.45, 0.85, n) * edge * fade * side * select(0.5, 0.25, k > 0.5);
    if (smokeA < 0.004) { discard; }
    base = vec4f(vec3f(0.55, 0.52, 0.5) * (0.8 + 0.4 * n), 1.0);
  } else if (D.flags.w == 5u && (u32(D.params.x) == 9u || u32(D.params.x) == 10u)) {
    // fire (Dave, 9 Dec: "a medieval fireplace for the hall with flickering firelight"); its own light, unlit
    let t = F.misc.z;
    if (u32(D.params.x) == 9u) {
      // a flame on a quad, uv 0..1 (x across, y up): a tongue narrowing upward, its height and edges licked
      // by noise rising through it, ragged at the tip, white-yellow at the root, orange, then red; faded
      // where the quad is seen edge-on (two crossed quads make a flame from every side)
      let seed = hash2(floor(v.world.xz * 7.0) + floor(v.world.y * 3.0));
      let toCam = normalize(F.camPos.xyz - v.world);
      let side = smoothstep(0.12, 0.45, abs(dot(normalize(v.normal), toCam)));
      let tall = 0.75 + 0.25 * sin(t * (5.0 + 3.0 * seed) + seed * 40.0) + 0.15 * (noise2(vec2f(t * 6.0, seed * 50.0)) - 0.5);
      let y = v.uv.y / max(tall, 0.3); var x = v.uv.x - 0.5;
      x += 0.16 * y * (noise2(vec2f(y * 2.5 - t * 3.0, seed * 17.0)) - 0.5) * 2.0;
      let n = noise2(vec2f(v.uv.x * 5.0 + seed * 9.0, y * 3.5 - t * 5.0)) * 0.55 + noise2(vec2f(v.uv.x * 11.0, y * 8.0 - t * 8.0)) * 0.45;
      let width = 0.44 * pow(max(1.0 - y, 0.0), 0.9) * (0.45 + 0.9 * n) * smoothstep(0.0, 0.1, y);
      let m = (1.0 - smoothstep(width * 0.45, width, abs(x))) * side;
      if (m < 0.35) { discard; }
      let heat = clamp((1.0 - y * 1.25) * (1.0 - abs(x) / max(width, 1e-3) * 0.8), 0.0, 1.0);
      let col = mix(mix(vec3f(0.55, 0.06, 0.01), vec3f(1.0, 0.38, 0.05), smoothstep(0.05, 0.45, heat)), vec3f(1.0, 0.82, 0.42), smoothstep(0.55, 0.95, heat));
      eyeGlow = col * (1.6 + 1.4 * n) * (0.8 + 0.2 * m);
      base = vec4f(0.0, 0.0, 0.0, 1.0);
    } else {
      // embers: charred wood and ash, glowing in patches that brighten and fade
      // (fine cracks of glow in grey-black ash, brighter toward the middle under the logs)
      let p = v.world.xz * 14.0;
      let g = noise2(p + vec2f(0.0, t * 0.5)) * 0.5 + noise2(p * 2.7 - vec2f(t * 0.35, 0.0)) * 0.3 + noise2(p * 0.35) * 0.2;
      let cell = abs(noise2(p * 1.6 + 5.0) - 0.5) * 2.0;
      let glow = smoothstep(0.55, 0.85, g) * smoothstep(0.35, 0.0, cell) * (0.7 + 0.3 * sin(t * 2.3 + g * 11.0));
      eyeGlow = mix(vec3f(0.7, 0.1, 0.01), vec3f(1.0, 0.45, 0.08), glow) * glow * 2.0;
      base = vec4f(mix(vec3f(0.02, 0.018, 0.017), vec3f(0.11, 0.105, 0.1), smoothstep(0.3, 0.7, noise2(p * 0.8 + 3.0))), 1.0);
    }
  } else if (D.flags.w == 5u) {
    let kind = u32(D.params.x);
    base = vec4f(pattern(kind & 31u, v.uv, base.rgb, v.world), 1.0);
    if ((kind & 31u) == 8u) {
      // the battlements old too (Dave, 8 Dec): moss and grime where rain lies (tops: merlons, parapets,
      // the walk) and in patches round the wall-walk's height, darker in the joints of the picture
      let w = v.world; let up = smoothstep(0.55, 0.9, normalize(v.normal).y) * mix(0.35, 1.0, smoothstep(8.25, 8.6, w.y));   // (the walk itself trodden: less)
      let band = smoothstep(7.4, 8.2, w.y) * (1.0 - smoothstep(9.4, 10.4, w.y));
      if (up + band > 0.0) {                               // (most of a wall has neither)
      let mz = smoothstep(0.42, 0.66, noise3T(w * 0.9 + 5.0) * 0.7 + noise3T(w * 3.1 + 1.0) * 0.3);
      let moss = clamp(up * (0.25 + 0.6 * mz) + band * 0.55 * mz, 0.0, 0.8);
      var c = base.rgb * (1.0 - 0.3 * (up + band) * smoothstep(0.35, 0.75, noise3T(w * 1.7 + 9.0)));
      c = mix(c, c * vec3f(0.5, 0.7, 0.32), moss);
      base = vec4f(c, 1.0);
      }
    }
    // a surface with its own picture (the castle's flagstones, timber, doors): uv already in tiles
    if (D.flags.x != 0u) {
      let ta = textureSample(tex, samp, v.uv);
      // a cut-out picture (the rug's fringe of loose tufts, Dave 9 Dec): its plain background left out
      if ((kind & 64u) != 0u && ta.a < 0.5) { discard; }
      // a painting on a wall, faded and flaked (the castle chapel's, Dave 9 Dec: "Add faded wall
      // paintings"): its alpha lets the limewash under it show through (drawn blended, last)
      if ((kind & 128u) != 0u) { smokeA = ta.a; if (smokeA < 0.004) { discard; } }
      var t = ta.rgb;
      if ((kind & 32u) != 0u) {
        // the repeat broken up (Dave, 8 Dec: the wall's plaster showed strong diagonal repeats): a
        // second look at the same picture, mirrored, scaled and shifted, so its stones stay level,
        // chosen in patches by a slow noise; the two meet over a short blend
        let uv2 = vec2f(0.31 - v.uv.x * 0.87, 0.57 + v.uv.y * 0.87);
        let t2 = textureSample(tex, samp, uv2).rgb;
        let m = smoothstep(0.42, 0.58, noise2(v.uv * 0.45 + vec2f(3.1, 7.7)));
        t = mix(t, t2, m);
      }
      if ((kind & 256u) != 0u) {
        t = aged(t, textureSampleBias(tex, samp, v.uv, 4.5).rgb, v.world, normalize(v.normal), max(length(dpdx(v.world)), length(dpdy(v.world))), D.params.z, 1.0 - D.params.w);
      }
      if ((kind & 512u) != 0u) {
        base = vec4f(1.0);
        t = used(t, textureSampleBias(tex, samp, v.uv, 4.5).rgb, v.world, v.col.rgb);
      }
      base = vec4f(base.rgb * t, 1.0);
    }
  } else if (D.flags.x != 0u) {
    var t = textureSample(tex, samp, v.uv);
    if (D.flags.w == 7u && D.emissive.w == 0.0) {
      if (D.flags.x == 2u) { t.a = 1.0 - t.a; }   // (kept the other way round: js/blocks.js)
      // its own face over the shared head's, fading into it over the rim, where the two are the same
      if (D.face.z > 0.0) {
        let q = (v.uv - D.face.xy) / D.face.zw; let own = textureSample(faceTex, samp, q);
        let rim = min(q, 1.0 - q) * vec2f(textureDimensions(faceTex));
        t = mix(t, own, clamp(min(rim.x, rim.y) / 8.0, 0.0, 1.0));
      }
      // an avatar's own skin tone: alpha holds the skin mask (avatar.js skinTextures), baseColor the tint
      base = vec4f(mix(t.rgb, t.rgb * D.baseColor.rgb, t.a), 1.0);
      // the creases of the expression it is making, each channel lighter or darker about 0.5
      if (D.crease.w != 0u) {
        // (either side of the face's middle its own strengths; under the eyes the second and third channels are two other expressions')
        let line = unpack2x16unorm(D.crease.w); let k = smoothstep(line.x - 0.02, line.x + 0.02, v.uv.x);
        let s = mix(unpack4x8unorm(D.crease.x), unpack4x8unorm(D.crease.y), k); let two = unpack4x8unorm(D.crease.z); let u = mix(two.xy, two.zw, k);
        base = vec4f(base.rgb * exp(${CREASE_TOP}.0 * dot(textureSample(creaseTex, samp, v.uv) - 128.0 / 255.0, select(s, vec4f(s.x, u, s.w), v.uv.y > line.y))), 1.0);
      }
      // your eye colour (Dave, 4 Dec): the iris takes it, keeping its own light and dark (pupil and
      // ring stay dark); the white round it and the skin beyond the disc untouched
      if (D.eye.w > 0.0) {
        let k = 1.0 - smoothstep(0.9, 1.1, distance(v.uv, D.eyeDisc.xy) / D.eyeDisc.z);
        if (k > 0.0) {
          let L = dot(t.rgb, vec3f(0.2126, 0.7152, 0.0722)) * D.eye.w;
          let ki = k * (1.0 - smoothstep(2.2, 3.5, L));
          base = vec4f(mix(base.rgb, min(D.eye.rgb, vec3f(1.0)) * L, ki), 1.0);
          eyeGlow = max(D.eye.rgb - vec3f(1.0), vec3f(0.0)) * L * ki;
        }
      }
    } else { base *= t; }
  }
  // alpha-tested materials: a sharpened alpha for alpha-to-coverage (foliage), else a plain cut
  var outA = 1.0;
  if (D.emissive.w > 0.0) {
    outA = clamp((base.a - D.emissive.w) / max(fwidth(base.a), 1e-4) + 0.5, 0.0, 1.0);
    if (outA < 0.01) { discard; }
  }
  if (smokeA >= 0.0) { outA = smokeA; }
  if (D.flags.w == 7u && D.eyeDisc.w > 0.0) { outA = D.eyeDisc.w; }   // a sheer garment (the lady's veil): its opacity, blended
  var N = normalize(v.normal);
  if (!front && D.flags.y != 0u && D.flags.w != 3u) { N = -N; }
  var light: vec3f;
  if (D.flags.z != 0u) {
    light = vec3f(1.0);
  } else {
    light = mix(F.ground.rgb, F.sky.rgb, 0.5 + 0.5 * N.y);
    // hair cards: light scatters through hair, so the same ambient whichever way a card faces (cards
    // facing sideways or down took the ground's light and read as a dark band; Dave, 3 Dec)
    if (D.flags.w == 10u) { light = mix(F.ground.rgb, F.sky.rgb, 0.55); }   // (0.75: the cards came out bluer than the painted hair)
    if ((D.flags.w == 5u || D.flags.w == 7u || D.flags.w == 10u || D.flags.w == 11u || D.flags.w == 12u) && D.params.y > 0.0) {
      // indoors: much less sky, a little fill, and the room's own lamps
      light = light * D.params.y + mix(vec3f(0.16, 0.15, 0.14), vec3f(0.06, 0.055, 0.05), F.shadow.w) + roomLighting(v.world, N);
    }
    var ndl = dot(N, -F.sunDir.xyz);
    var sh = 0.0;
    // (ten looks at the shadow maps: only where the sun could fall, 26 Dec; hair and leaves take light from behind too)
    if (D.flags.w == 3u || D.flags.w == 10u || ndl * F.sunDir.w > 0.0) { sh = sunShadow(v.world, normalize(v.normal), D.flags.w == 3u); }
    if (D.flags.w == 3u) { ndl = ndl * 0.55 + 0.45; }      // foliage: light wraps round and through the leaves
    // hair cards: light wraps round and through them too, and their shadows on each other are soft (dark
    // cards across the top of the head, under a light hair colour; Dave, 3 Dec)
    if (D.flags.w == 10u) { ndl = ndl * 0.4 + 0.6; sh = mix(1.0, sh, 0.2); }
    light += F.sunCol.rgb * (F.sunDir.w * max(0.0, ndl) * sh);
    let np = u32(F.misc.x);
    for (var i = 0u; i < np; i++) {
      let d = F.pointPos[i].xyz - v.world;
      let r2 = dot(d, d);
      let q = r2 / (F.pointPos[i].w * F.pointPos[i].w);
      let win = clamp(1.0 - q * q, 0.0, 1.0);
      let nl = max(0.0, dot(N, d * inverseSqrt(max(r2, 1e-6))));
      light += F.pointCol[i].rgb * (F.pointCol[i].w * nl * win * win / (r2 + 1.0));
    }
  }
  var c = base.rgb * light + D.emissive.rgb + eyeGlow;
  if (D.flags.w == 6u) {
    // glass: dark tint plus a sky reflection that grows at grazing angles (alpha-to-coverage)
    let V = normalize(F.camPos.xyz - v.world);
    let fres = pow(1.0 - abs(dot(N, V)), 3.0);
    c = mix(vec3f(0.04, 0.055, 0.06), F.horizon.rgb * 0.9 + F.sunCol.rgb * 0.05, 0.3 + 0.6 * fres);
    outA = clamp(0.22 + 0.6 * fres, 0.0, 0.9);
  }
  if (D.flags.w == 11u) {
    // a spectacle lens (js/glasses.js): its tint over what shows through (alpha-to-coverage: the eyes
    // behind it), plus the sky's reflection, stronger at grazing angles and for mirrored lenses
    let V = normalize(F.camPos.xyz - v.world);
    let fres = pow(1.0 - abs(dot(N, V)), 4.0);
    var op = D.baseColor.a;
    if (D.eye.x > 0.5) { op *= smoothstep(0.15, 0.85, v.uv.y); }          // gradient: dark at the top, clear below
    // what the lens reflects: the sky above the horizon, the ground below it, along the reflected view
    let R = reflect(-V, N);
    let refl = (mix(F.ground.rgb * 0.6, mix(F.horizon.rgb, F.sky.rgb, smoothstep(0.0, 0.6, R.y)), smoothstep(-0.12, 0.08, R.y)) + F.sunCol.rgb * 0.05) * D.eyeDisc.rgb;
    let r = clamp(D.params.x + (0.04 + 0.6 * fres) * (1.0 - 0.7 * op), 0.0, 1.0);   // (dark lenses: less sky, or they read blue-grey)
    c = mix(D.baseColor.rgb * light * 0.25, refl, r);
    outA = clamp(op + (1.0 - op) * (0.06 + 0.7 * fres + D.params.x), 0.0, 0.97);
  }
  if (F.fog.x > 0.0 || F.fog.y > 0.0) {
    let d = distance(F.camPos.xyz, v.world);
    // haze is air near the ground: looking steeply down (a drone's view) goes through less of it
    let steep = abs(F.camPos.y - v.world.y) / max(d, 1e-3);
    c = mix(c, hazeCol(), (1.0 - exp(-d * hazeDensity())) * (1.0 - 0.8 * steep));
  }
  var outc = toSrgb(aces(c * F.misc.y));
  if ((D.flags.w == 8u || D.flags.w == 13u) && F.backdrop.x > 0.5) {
    // the street round the park, with a city backdrop: from ~50 m off it shows the panorama in that
    // direction (the sky pass only fills where nothing is drawn, so the street hid its lower floors).
    // The mountain terrain likewise, from ~0.7 km off: the panorama is the far mountains (it was taken
    // from high up too), the terrain only what is near
    let dir = normalize(v.world - F.camPos.xyz);
    let uvb = backdropUV(dir);
    var gx = dpdx(uvb); var gy = dpdy(uvb);
    gx.x -= round(gx.x); gy.x -= round(gy.x);
    let b = backdropAt(dir, uvb, gx, gy);
    let dist = distance(F.camPos.xyz, v.world);
    // (the mountain terrain, Dave 9 Dec: "in some directions the mountain slopes appear to be covered in a
    // semi-transparent green fog": over 0.7-1.5 km the terrain and the panorama's own mountains were half
    // and half, the panorama's peaks ghosting through smooth green slopes. Now the terrain is only the
    // near ground, gone into the panorama over a short band from 250 m, where it is seen near or above the
    // horizon; well below it (looking down into the gorges and the valley) the terrain stays, since the
    // panorama there is its own foreground, at the wrong scale: it had made the slopes a pale haze)
    let fade = select(smoothstep(40.0, 80.0, dist), terrainFade(v.world), D.flags.w == 13u);
    outc = mix(outc, b.rgb, b.a * fade);
  }
  return vec4f(outc, outA);
}

// ---- sky: drawn after the meshes where the depth buffer is still clear
struct SOut { @builtin(position) pos: vec4f, @location(0) ndc: vec2f };
@vertex
fn vsSky(@builtin(vertex_index) i: u32) -> SOut {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0;
  var o: SOut; o.pos = vec4f(p, 1.0, 1.0); o.ndc = p; return o;
}
fn fbm4(p: vec2f) -> f32 {
  var s = 0.0; var a = 0.5; var q = p;
  for (var i = 0; i < 4; i++) { s += a * noise2(q); q = q * 2.03 + vec2f(17.1, 3.7); a *= 0.5; }
  return s / 0.9375 * 0.97;
}
fn cloudDensity(uv: vec2f, cover: f32) -> f32 {
  // cumulus: a warped low-frequency shape, its edges eroded by finer billows, sharply thresholded
  let warp = vec2f(noise2(uv * 1.3 + 3.0), noise2(uv * 1.3 + 9.0)) - 0.5;
  let shape = fbm4(uv + warp * 0.6);
  let q = uv * 4.3 + 7.0;
  let billow = abs(noise2(q) * 2.0 - 1.0) * 0.6 + abs(noise2(q * 2.1) * 2.0 - 1.0) * 0.4;
  let v = shape + 0.16 * (billow - 0.5);
  // 0 outside, rising to 1 toward the middle of a cloud (used as its height, so tops are domed)
  return clamp((v - (1.0 - cover)) / 0.22, 0.0, 1.0);
}
@fragment
fn fsSkyLow(v: SOut) -> @location(0) vec4f {
  let far = F.invViewProj * vec4f(v.ndc, 1.0, 1.0);
  let dir = normalize(far.xyz / far.w - F.camPos.xyz);
  // reuse: all but one pixel in D.flags.y (2: a checkerboard; 4: one of each 2 x 2 block) take last
  // frame's sky in the same direction, unless that direction was off screen then
  let K = D.flags.y;
  if (D.flags.z == 1u && K > 1u) {
    let px = vec2u(v.pos.xy);
    var idx = (px.x + px.y) & 1u;
    if (K >= 4u) { idx = (px.x & 1u) + 2u * (px.y & 1u); }
    if ((idx + D.flags.x) % K != 0u) {
      let clip = D.model * vec4f(F.camPos.xyz + dir * 10000.0, 1.0);
      if (clip.w > 0.0) {
        let q = clip.xy / clip.w;
        let uvp = vec2f(0.5 + 0.5 * q.x, 0.5 - 0.5 * q.y);
        let m = 1.0 / vec2f(textureDimensions(tex));
        if (all(uvp > m) && all(uvp < 1.0 - m)) { return textureSampleLevel(tex, samp, uvp, 0.0); }
      }
    }
  }
  let toSun = -F.sunDir.xyz;
  let up = max(dir.y, 0.0);
  var c = mix(F.horizon.rgb, F.zenith.rgb, pow(up, 0.55));
  if (dir.y < 0.0) { c = F.horizon.rgb * 0.92; }
  let mu = max(dot(dir, toSun), 0.0);
  c += F.sunCol.rgb * (pow(mu, 12.0) * 0.25 + pow(mu, 2.0) * 0.06);
  // smog: the sky goes brownish grey, most toward the horizon
  c = mix(c, smogCol(), F.fog.y * (0.72 + 0.26 * (1.0 - pow(up, 0.4))));
  if (dir.y > 0.01 && F.cloud.x > 0.0) {
    // cumulus in a slab 1300–2200 m up: each column's top is domed by the 2-D cloud shape, so a
    // cloud has height; marched front to back, lighter toward its top, darker at its flat base,
    // darker again where more cloud lies toward the sun
    let base = 1300.0; let thick = 650.0;
    let t0 = (base - F.camPos.y) / dir.y;
    let t1 = (base + thick - F.camPos.y) / dir.y;
    let N = 16;
    let dt = (t1 - t0) / f32(N);
    let wind = vec2f(1.0, 0.35) * F.misc.z * 4.0;
    let off = vec2f(F.cloud.y * 13.7, F.cloud.y * 7.1);
    let sunXZ = normalize(toSun.xz + vec2f(1e-4));
    let bright = F.sunDir.w * 0.5 + 0.32;
    var T = 1.0;
    var acc = vec3f(0.0);
    let jitter = hash2(v.pos.xy);      // per-pixel offset against banding; blurred when scaled up
    for (var i = 0; i < N; i++) {
      let t = t0 + (f32(i) + jitter) * dt;
      let pos = F.camPos.xyz + dir * t;
      let uv = (pos.xz + wind) / 4000.0 + off;
      let d = cloudDensity(uv, F.cloud.x);
      if (d < 0.01) { continue; }
      let top = base + thick * d;
      let h = max(0.0, (pos.y - base) / (top - base));
      if (h > 1.0) { continue; }
      let dens = smoothstep(0.0, 0.2, d) * smoothstep(1.0, 0.8, h);
      let alpha = 1.0 - exp(-dens * dt * 0.03);
      // lighter toward the top, and on the side facing the sun (the dome's slope there)
      let side = clamp(0.5 + 0.5 * dot(normalize(pos.xz - F.camPos.xz + vec2f(1e-3)), -sunXZ) * (1.0 - h), 0.0, 1.0);
      let shade = mix(0.25, 1.0, pow(h, 0.7)) * (0.85 + 0.15 * side);
      let col = mix(vec3f(0.34, 0.37, 0.45), vec3f(1.0, 0.99, 0.96), shade) * bright;
      acc += T * alpha * col;
      T *= 1.0 - alpha;
      if (T < 0.03) { break; }
    }
    let fade = smoothstep(0.01, 0.12, dir.y);
    let a2 = (1.0 - T) * fade;
    c = c * (1.0 - a2) + acc * fade + F.sunCol.rgb * pow(mu, 6.0) * 0.2 * a2;
    c = mix(c, smogCol(), F.fog.y * 0.6 * a2);         // (the clouds through the smog)
  }
  return vec4f(c, 1.0);
}

// full resolution: the low-resolution sky (gradient + clouds, in tex) plus a sharp sun disc
@fragment
fn fsSky(v: SOut) -> @location(0) vec4f {
  let far = F.invViewProj * vec4f(v.ndc, 1.0, 1.0);
  let dir = normalize(far.xyz / far.w - F.camPos.xyz);
  let mu = max(dot(dir, -F.sunDir.xyz), 0.0);
  // a 4-tap tent blur over the low-resolution texels hides the ray-march's jitter
  let uv = vec2f(0.5 + 0.5 * v.ndc.x, 0.5 - 0.5 * v.ndc.y);
  let px = 1.0 / vec2f(textureDimensions(tex));
  var c = vec3f(0.0);
  if (F.backdrop.x < 1.5) { c = 0.25 * (textureSampleLevel(tex, samp, uv + px * vec2f(-0.75, -0.75), 0.0).rgb + textureSampleLevel(tex, samp, uv + px * vec2f(0.75, -0.75), 0.0).rgb
    + textureSampleLevel(tex, samp, uv + px * vec2f(-0.75, 0.75), 0.0).rgb + textureSampleLevel(tex, samp, uv + px * vec2f(0.75, 0.75), 0.0).rgb); }
  if (mu > 0.9995) { c = mix(c, F.sunCol.rgb * 6.0, smoothstep(0.9995, 0.99975, mu)); }
  var outc = toSrgb(aces(c * F.misc.y));
  // the panorama, by direction, over the sky (texture gradients taken outside any branch; u's jump
  // where atan2 wraps taken out)
  let uvb = backdropUV(dir);
  var gx = dpdx(uvb); var gy = dpdy(uvb);
  gx.x -= round(gx.x); gy.x -= round(gy.x);
  if (F.backdrop.x > 0.5) {
    let b = backdropAt(dir, uvb, gx, gy);
    outc = mix(outc, b.rgb, b.a);
  }
  return vec4f(outc, 1.0);
}
`;

// depth-only pass into the shadow map; alpha-tested materials (leaves) cut out their holes
const SHADOW_SHADER = /* wgsl */`
struct Draw { model: mat4x4f, normalMat: mat4x4f, baseColor: vec4f, emissive: vec4f, flags: vec4u, params: vec4f };
@group(0) @binding(0) var<uniform> LVP: mat4x4f;
@group(1) @binding(0) var<uniform> D: Draw;
@group(1) @binding(1) var tex: texture_2d<f32>;
@group(1) @binding(2) var samp: sampler;
struct V { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@location(0) p: vec3f, @location(2) uv: vec2f) -> V {
  var o: V; o.pos = LVP * (D.model * vec4f(p, 1.0)); o.uv = uv; return o;
}
@group(2) @binding(0) var<storage, read> skin: array<mat4x4f>;
// a baked clip (crowd fillers): the skin matrices of two neighbouring frames, blended; live avatars b0 = b1 = 0, w = 0
struct Anim { b0: u32, b1: u32, w: f32, pad: f32 };
@group(2) @binding(1) var<uniform> anim: Anim;
fn skinAt(i: u32) -> mat4x4f { return skin[anim.b0 + i] * (1.0 - anim.w) + skin[anim.b1 + i] * anim.w; }
@vertex fn vsSkinned(@location(0) p: vec3f, @location(2) uv: vec2f, @location(3) bi: u32, @location(4) bw: u32) -> V {
  let w = unpack4x8unorm(bw);
  var m = mat4x4f(vec4f(0.0), vec4f(0.0), vec4f(0.0), vec4f(0.0));
  for (var k = 0u; k < 4u; k++) { if (w[k] > 0.0) { m += skinAt((bi >> (8u * k)) & 0xFFu) * w[k]; } }
  var o: V; o.pos = LVP * (D.model * (m * vec4f(p, 1.0))); o.uv = uv; return o;
}
@fragment fn fs(v: V) {
  if (D.emissive.w > 0.0) {
    if (textureSampleLevel(tex, samp, v.uv, 1.0).a < D.emissive.w) { discard; }
  }
}
`;

const MIP_SHADER = /* wgsl */`
@group(0) @binding(0) var src: texture_2d<f32>;
@group(0) @binding(1) var samp: sampler;
struct V { @builtin(position) pos: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> V {
  let p = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  var o: V; o.pos = vec4f(p * 2.0 - 1.0, 0.0, 1.0); o.uv = vec2f(p.x, 1.0 - p.y); return o;
}
@fragment fn fs(v: V) -> @location(0) vec4f { return textureSample(src, samp, v.uv); }
`;

/** For finding what stops a browser's graphics: ?less=time,sight,shadows leaves these out (the chip's own timings, the check of whose names are behind a wall, the shadows). */
const LESS = new Set((new URLSearchParams(globalThis.location?.search ?? '').get('less') || '').split(',').filter(Boolean));

export class MeshRenderer {
  static async create(canvas) {
    if (!navigator.gpu) throw new Error('WebGPU is not available in this browser');
    keepFresh();
    const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
    if (!adapter) throw new Error('no WebGPU adapter');
    const features = adapter.features.has('timestamp-query') && !LESS.has('time') ? ['timestamp-query'] : []; for (const f of [ASTC, BC]) if (adapter.features.has(f)) features.push(f);
    const device = await adapter.requestDevice({ requiredFeatures: features });
    const r = new MeshRenderer(canvas, device); r.adapterInfo = adapter.info || null; return r;
  }

  constructor(canvas, device) {
    this.canvas = canvas;
    this.device = device;
    this.context = canvas.getContext('webgpu');
    this.format = navigator.gpu.getPreferredCanvasFormat();
    this.context.configure({ device, format: this.format, alphaMode: 'opaque' });
    this.clearColor = { r: 0.6, g: 0.7, b: 0.85, a: 1 };
    this.lost = null; this.noShadows = LESS.has('shadows'); this.less = [...LESS].join(' ');
    device.lost.then((info) => { this.lost = info; this.lostAt = performance.now(); this.#whichEnd(); });
    device.addEventListener?.('uncapturederror', (e) => { this.wrong = `${e.error?.constructor?.name || 'error'}: ${String(e.error?.message || '').slice(0, 160)}`; });
    this.draws = [];
    this.gpuMs = null;

    this.frameBuf = device.createBuffer({ size: FRAME_BYTES, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.frameData = new Float32Array(FRAME_BYTES / 4);

    const module = device.createShaderModule({ code: SHADER });
    // one shader for each kind of surface (D.flags.w), the rest of it left out: Safari paid at every pixel for what a shader might do,
    // not what it did: 97 ms a frame in the park for what takes 9 with only the parts used, and it stops a page whose frames take too long
    // (Dave, 24 Dec: "safari shows a black background rather than rendering the castle"). Made when first drawn.
    this.modules = new Map();
    const moduleOf = (kind, solid, samples) => {
      const crisp = samples === 1, k = kind + (solid ? 's' : crisp ? 'c' : '');
      if (!this.modules.has(k)) this.modules.set(k, device.createShaderModule({ label: 'surface ' + k, code: shaderOf(kind, solid, crisp) }));
      return this.modules.get(k);
    };
    this.frameLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: {} },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth' } },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'comparison' } },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, buffer: {} },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'depth' } },
        { binding: 5, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 6, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
        { binding: 7, visibility: GPUShaderStage.FRAGMENT, texture: { viewDimension: '2d-array' } },
        { binding: 8, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
        { binding: 9, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 10, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 11, visibility: GPUShaderStage.FRAGMENT, texture: { viewDimension: '3d' } }
      ]
    });
    this.skinLayout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } }, { binding: 1, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } }] });
    this.drawLayout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: {} },
        { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: {} },
        { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: {} },
        { binding: 4, visibility: GPUShaderStage.FRAGMENT, texture: {} }
      ]
    });
    const layout = device.createPipelineLayout({ bindGroupLayouts: [this.frameLayout, this.drawLayout] });
    const vbuf = (loc, fmt, stride) => ({ arrayStride: stride, attributes: [{ shaderLocation: loc, offset: 0, format: fmt }] });
    // (blended: see-through by its alpha over what is already drawn, writing no depth: the hearths' smoke,
    // drawn after everything else; Dave, 9 Dec)
    const pipeline = (kind, cullMode, alphaToCoverage = false, samples = SAMPLES, blended = false, solid = false) => ({
      layout,
      vertex: { module: moduleOf(kind, solid, samples), entryPoint: 'vs', buffers: [vbuf(0, 'float32x3', 12), vbuf(1, 'float32x3', 12), vbuf(2, 'float32x2', 8), vbuf(3, 'float32x4', 16)] },
      fragment: { module: moduleOf(kind, solid, samples), entryPoint: 'fs', targets: [blended ? { format: this.format, blend: { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } } } : { format: this.format }] },
      primitive: { topology: 'triangle-list', cullMode, frontFace: 'ccw' },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: !blended, depthCompare: 'less' },
      multisample: { count: samples, alphaToCoverageEnabled: alphaToCoverage && samples > 1 }
    });
    // the sky: clouds ray-marched at 1/SKY_DIV resolution into skyTex, then composited
    this.skyLowPipeline = device.createRenderPipeline({
      layout,                                           // group 1: the previous frame's sky (see fsSkyLow)
      vertex: { module, entryPoint: 'vsSky' },
      fragment: { module, entryPoint: 'fsSkyLow', targets: [{ format: 'rgba16float' }] },
      primitive: { topology: 'triangle-list' }
    });
    this.skySampler = device.createSampler({ minFilter: 'linear', magFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
    // clouds reused across frames (Dave, 1 Dec: the sky was ~3 ms of GPU a frame): each frame only one
    // in SKY_REUSE low-resolution pixels is marched afresh; the others are fetched from the previous
    // frame's sky where the same direction was (clouds are far enough away that only the direction
    // matters), so turning does not smear them. Uniform (Draw-shaped): model = previous view-projection,
    // flags = (frame, SKY_REUSE, previous valid, 0).
    this.skyPrevBuf = device.createBuffer({ size: 256, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.skyReuse = 4; this.skyFrame = 0; this.skyIdx = 0; this.prevVP = null;
    const skyPipeline = (samples = SAMPLES) => ({
      layout,
      vertex: { module, entryPoint: 'vsSky' },
      fragment: { module, entryPoint: 'fsSky', targets: [{ format: this.format }] },
      primitive: { topology: 'triangle-list' },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'less-equal' },
      multisample: { count: samples }
    });
    // avatars: skinned on the GPU (position, octahedral normal, uv, 4 bone indices, 4 weights)
    const skinnedLayout = device.createPipelineLayout({ bindGroupLayouts: [this.frameLayout, this.drawLayout, this.skinLayout] });
    const avatarBuffers = [vbuf(0, 'float32x3', 12), vbuf(1, 'uint32', 4), vbuf(2, 'float32x2', 8), vbuf(3, 'uint32', 4), vbuf(4, 'uint32', 4)];
    // (blended: a sheer garment, the lady's veil, over what is drawn, writing no depth, after the sky; Dave 11 Dec:
    // "slightly translucent"; alpha to coverage had shown it as a sparse dithered mesh)
    const skinnedPipeline = (kind, a2c, samples = SAMPLES, blended = false, solid = false) => ({
      layout: skinnedLayout,
      vertex: { module: moduleOf(kind, solid, samples), entryPoint: 'vsSkinned', buffers: avatarBuffers },
      fragment: { module: moduleOf(kind, solid, samples), entryPoint: 'fs', targets: [blended ? { format: this.format, blend: { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: { srcFactor: 'zero', dstFactor: 'one' } } } : { format: this.format }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: !blended, depthCompare: 'less' },
      multisample: { count: samples, alphaToCoverageEnabled: a2c && samples > 1 }
    });
    // the same pipelines for another MSAA sample count (the scene profiler's "no MSAA" row; later a
    // quality setting): built when first asked for
    this.samples = SAMPLES;
    this.pipeSets = new Map();
    // flip: for a view seen in a mirror (the reflection turns the winding round, so front faces are culled)
    // a view's pipelines, each made when first wanted: P(form, kind) (kind: D.flags.w, kindOf below)
    this.pipes = (n, flip = false) => {
      const key = `${n}${flip ? 'f' : ''}`; if (this.pipeSets.has(key)) return this.pipeSets.get(key);
      const side = flip ? 'front' : 'back', made = new Map(), forms = {
        cullSolid: (k) => pipeline(k, side, false, n, false, true), twoSidedSolid: (k) => pipeline(k, 'none', false, n, false, true), cull: (k) => pipeline(k, side, false, n), twoSided: (k) => pipeline(k, 'none', false, n),
        foliage: (k) => pipeline(k, 'none', true, n), blend: (k) => pipeline(k, 'none', false, n, true), sky: () => skyPipeline(n), avatarSolid: (k) => skinnedPipeline(k, false, n, false, true), avatar: (k) => skinnedPipeline(k, false, n),
        avatarA2C: (k) => (n === 1 && k === 11 ? skinnedPipeline(k, false, n, true) : skinnedPipeline(k, true, n)),   // (a lens with one sample: blended)
        avatarBlend: (k) => skinnedPipeline(k, false, n, true),
      };
      const P = (form, kind = '') => { const k = form + kind; let p = made.get(k); if (!p) made.set(k, p = device.createRenderPipeline(forms[form](kind))); return p; };
      P.ready = async (form, kind = '') => { const k = form + kind; if (made.has(k)) return; const p = await device.createRenderPipelineAsync(forms[form](kind)); if (!made.has(k)) made.set(k, p); };
      this.pipeSets.set(key, P); return P;
    };
    this.late = (d) => d.blend || (d.kind === 6 && this.samples === 1);   // blended, after everything else (window glass too, with no samples to see through it by)
    this.formOf = (d) => { const so = d.solid && !this.noSolid; return this.late(d) ? 'blend' : d.a2c ? 'foliage' : d.twoSided ? (so ? 'twoSidedSolid' : 'twoSided') : so ? 'cullSolid' : 'cull'; };
    this.avatars = [];
    // shadow map: rendered once when the scene or the sun changes (the scene is static); a single texel until a world casts shadows (67 MB; Dave, 25 Dec)
    this.shadowTex = device.createTexture({ size: [1, 1], format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
    this.shadowSampler = device.createSampler({ compare: 'less', minFilter: 'linear', magFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });
    this.lightBuf = device.createBuffer({ size: 64, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.roomLightBuf = device.createBuffer({ size: MAX_ROOM_LIGHTS * 80, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const shadowModule = device.createShaderModule({ code: SHADOW_SHADER });
    this.lightLayout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX, buffer: {} }] });
    this.shadowPipeline = device.createRenderPipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [this.lightLayout, this.drawLayout] }),
      vertex: { module: shadowModule, entryPoint: 'vs', buffers: [vbuf(0, 'float32x3', 12), { arrayStride: 12, attributes: [] }, vbuf(2, 'float32x2', 8)] },
      fragment: { module: shadowModule, entryPoint: 'fs', targets: [] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 2.5 }
    });
    this.lightBindGroup = device.createBindGroup({ layout: this.lightLayout, entries: [{ binding: 0, resource: { buffer: this.lightBuf } }] });
    // the avatars' shadow map, redrawn every frame over a small box round them
    this.avatarShadowTex = device.createTexture({ size: [AVATAR_SHADOW, AVATAR_SHADOW], format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
    this.lightBuf2 = device.createBuffer({ size: 64, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.lightBindGroup2 = device.createBindGroup({ layout: this.lightLayout, entries: [{ binding: 0, resource: { buffer: this.lightBuf2 } }] });
    this.avatarShadowPipeline = device.createRenderPipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [this.lightLayout, this.drawLayout, this.skinLayout] }),
      vertex: { module: shadowModule, entryPoint: 'vsSkinned', buffers: [vbuf(0, 'float32x3', 12), { arrayStride: 4, attributes: [] }, vbuf(2, 'float32x2', 8), vbuf(3, 'uint32', 4), vbuf(4, 'uint32', 4)] },
      fragment: { module: shadowModule, entryPoint: 'fs', targets: [] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less', depthBias: 2, depthBiasSlopeScale: 2.0 }
    });
    this.backdropTex = device.createTexture({ size: [1, 1], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    this.backdropSampler = device.createSampler({ minFilter: 'linear', magFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat', addressModeV: 'clamp-to-edge', maxAnisotropy: 4 });
    this.surfTex = device.createTexture({ size: [1, 1, 1], format: 'rgba8unorm-srgb', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    this.surfSampler = device.createSampler({ minFilter: 'linear', magFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'repeat', addressModeV: 'repeat', addressModeW: 'repeat', maxAnisotropy: 8 });
    this.noiseTex = device.createTexture({ size: [NOISE_N, NOISE_N], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    device.queue.writeTexture({ texture: this.noiseTex }, noiseTable(), { bytesPerRow: NOISE_N * 4 }, [NOISE_N, NOISE_N]);
    this.fbmTex = device.createTexture({ size: [1, 1], format: 'r8unorm', usage: GPUTextureUsage.TEXTURE_BINDING });   // (until a scene needs them: bakeNoise)
    this.hash3Tex = device.createTexture({ size: [1, 1, 1], dimension: '3d', format: 'r8unorm', usage: GPUTextureUsage.TEXTURE_BINDING });
    this.#frameGroup();
    this.shadowDirty = false;
    this.frameData[123] = 1;     // room lights on

    const mipModule = device.createShaderModule({ code: MIP_SHADER });
    this.mipPipelines = {};
    for (const format of ['rgba8unorm-srgb', 'rgba8unorm', 'r8unorm']) {
      this.mipPipelines[format] = device.createRenderPipeline({
        layout: 'auto',
        vertex: { module: mipModule, entryPoint: 'vs' },
        fragment: { module: mipModule, entryPoint: 'fs', targets: [{ format }] },
        primitive: { topology: 'triangle-list' }
      });
    }
    this.linearSampler = device.createSampler({ minFilter: 'linear', magFilter: 'linear' });

    this.white = device.createTexture({ size: [1, 1], format: 'rgba8unorm-srgb', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    device.queue.writeTexture({ texture: this.white }, new Uint8Array([255, 255, 255, 255]), {}, [1, 1]);

    if (device.features.has('timestamp-query')) {
      // timestamps in pairs: 0-1 sky + main pass (gpuMs, as before), 2-3 avatar shadow pass, 4-5 sky pass
      this.querySet = device.createQuerySet({ type: 'timestamp', count: 6 });
      this.queryBuf = device.createBuffer({ size: 48, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC });
      this.queryRead = device.createBuffer({ size: 48, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
      this.queryBusy = false;
    }
  }

  /** One of the next frames' GPU ms, told to fn: by timestamps, or where the browser has none (Safari) by how long the work just sent takes to be done, waits and all. */
  askGpuMs(fn) {
    if (this.querySet) { this.gpuAsk = fn; return; }
    if (this.gpuWaits) return;
    this.gpuWaits = true; const t = performance.now(); this.device.queue.onSubmittedWorkDone().then(() => { this.gpuWaits = false; fn(performance.now() - t); }, () => { this.gpuWaits = false; });
  }

  /** A frame with nothing in it, only the background's colour: how fast the browser and the display can go. (With no frame sent at all, some browsers stop asking for them.) */
  renderEmpty() {
    const enc = this.device.createCommandEncoder(); enc.beginRenderPass({ colorAttachments: [{ view: this.context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: this.clearColor }] }).end();
    this.device.queue.submit([enc.finish()]);
  }

  /** Called once a frame, before anything is drawn: whether the chip has two frames still to finish, when another would only wait behind them. */
  behind() {
    if (this.unfinished >= 2 && performance.now() - this.askedAt < 2000) return true;    // (not for ever, should an answer be lost)
    this.unfinished = Math.min(2, (this.unfinished || 0) + 1); this.askedAt = performance.now();
    return false;
  }
  /**
   * After the graphics ended: did the browser's graphics process end (then it gives this page no more, and leaves a com.apple.WebKit.GPU file), or did it only
   * take this page's device away, as Safari does when a piece of work comes back with an error it calls non-fatal (Queue.mm)? Told by asking for another device.
   */
  async #whichEnd() {
    this.after = 'no answer about another';
    try { const a = await navigator.gpu.requestAdapter(), d = await a?.requestDevice(); if (!d) { this.after = 'no other given'; return; } let gone = false; d.lost.then(() => { gone = true; }); await d.queue.onSubmittedWorkDone(); this.after = gone ? 'another given but lost too' : 'another given'; d.destroy(); } catch (e) { this.after = `no other given (${String(e?.message || e).slice(0, 60)})`; }
  }
  /** How long the chip has owed an answer, s (0: none owed). Many seconds: its part of the browser has stopped, which not every browser tells (device.lost). */
  get quiet() { return this.waitsSince ? (performance.now() - this.waitsSince) / 1000 : 0; }
  /** Called once a frame, after everything is drawn. */
  sent() {
    drawn();
    const t = performance.now(); this.waitsSince ??= t; (this.owed ??= []).push(t); if (this.owed.length > 60) this.owed.shift();
    const done = () => { this.unfinished = Math.max(0, this.unfinished - 1); this.waitsSince = this.unfinished ? performance.now() : null; };
    this.device.queue.onSubmittedWorkDone().then(() => { const now = performance.now(), i = this.owed.indexOf(t); if (i >= 0) this.owed.splice(0, i + 1); this.answers = [...(this.answers ?? []).filter((a) => now - a[0] < 30000 && a[1] > now - t), [now, now - t]]; done(); }, done);
  }
  /** For the page's note of how it stopped (js/last-visit.js), s: how long the oldest frame not yet done had been with the chip when its graphics ended (or now), and the
   *  slowest frame of the last half minute. Safari 27 ends its graphics by design when a piece of work isn't done 3 s after it is sent (WebKit bug 333642, mended 1 Dec). */
  get waits() { const now = this.lostAt ?? performance.now(); return { owed: this.owed?.length ? Math.max(0, now - this.owed[0]) / 1000 : 0, slowest: Math.max(0, ...(this.answers ?? []).filter((a) => now - a[0] < 30000).map((a) => a[1])) / 1000 }; }

  /**
   * How many times as long a pixel takes with four samples as with one: about 1, but in Safari 27 on a Mac 4 to 8, as it runs the whole
   * shader for each sample (24 Dec), which made a frame of the castle 75 ms where one sample takes 16. Measured, not told by the browser's name.
   */
  async samplesCost() {
    const dev = this.device, W = 512, module = dev.createShaderModule({ code: `struct V { @builtin(position) p: vec4f, @location(0) uv: vec2f };
      @vertex fn vs(@builtin(vertex_index) i: u32) -> V { let t = vec2f(f32((i << 1u) & 2u), f32(i & 2u)); var o: V; o.p = vec4f(t * 2.0 - 1.0, 0.5, 1.0); o.uv = t; return o; }
      @fragment fn fs(v: V) -> @location(0) vec4f { var s = 0.0; var q = v.uv * 9.0; for (var i = 0; i < 120; i++) { q = fract(q * vec2f(1.234, 4.562) + 0.31); s += q.x * q.y; } return vec4f(s / 120.0); }` });
    const target = (count) => dev.createTexture({ size: [W, W], format: this.format, sampleCount: count, usage: GPUTextureUsage.RENDER_ATTACHMENT }), one = target(1), four = target(4);
    const pipe = (count) => dev.createRenderPipeline({ layout: 'auto', vertex: { module, entryPoint: 'vs' }, fragment: { module, entryPoint: 'fs', targets: [{ format: this.format }] }, multisample: { count } });
    const run = async (p, n, times) => {
      const t = performance.now(), e = dev.createCommandEncoder();   // (all in one, so that sending them hardly counts)
      for (let k = 0; k < times; k++) { const q = e.beginRenderPass({ colorAttachments: [n === 1 ? { view: one.createView(), loadOp: 'clear', storeOp: 'store' } : { view: four.createView(), resolveTarget: one.createView(), loadOp: 'clear', storeOp: 'discard' }] }); q.setPipeline(p); q.draw(3); q.end(); }
      dev.queue.submit([e.finish()]); await dev.queue.onSubmittedWorkDone(); return performance.now() - t;
    };
    const p1 = pipe(1), p4 = pipe(4), a = [], b = [];
    await run(p1, 1, 2); await run(p4, 4, 2);
    for (let i = 0; i < 3; i++) { a.push(await run(p1, 1, 20)); b.push(await run(p4, 4, 20)); }
    one.destroy(); four.destroy();
    return Math.min(...b) / Math.max(0.1, Math.min(...a));
  }

  /** MSAA samples (4 or 1): switches pipelines and render targets. */
  setSamples(n) {
    if (n === this.samples) return;
    this.pipes(n);
    this.samples = n;
    const w = this.canvas.width, h = this.canvas.height; this.depthTex = null; this.resize(w, h);
  }

  resize(width, height) {
    width = Math.max(1, Math.floor(width)); height = Math.max(1, Math.floor(height));
    if (this.canvas.width === width && this.canvas.height === height && this.depthTex) return;
    this.canvas.width = width; this.canvas.height = height;
    this.main ??= { color: () => viewOf(this.context.getCurrentTexture()), main: true };
    this.#targets(this.main, width, height);
    this.depthTex = this.main.depthTex;
  }

  /**
   * Another view of the scene (Dave, 2 Dec: a self-view window, and mirrors): into a canvas of its own
   * (canvas given) or into a texture (for a mirror's reflection, sampled by its glass). Render it with
   * render(cam, { view }). Each view keeps its own depth, multisample and sky targets.
   */
  createView(canvas = null, w = 256, h = 256) {
    const v = { canvas, mirrors: [] };
    if (canvas) {
      v.context = canvas.getContext('webgpu');
      v.context.configure({ device: this.device, format: this.format, alphaMode: 'opaque' });
      v.color = () => viewOf(v.context.getCurrentTexture());
    } else v.color = () => viewOf(v.colorTex);
    this.resizeView(v, w, h);
    return v;
  }
  resizeView(v, w, h) {
    w = Math.max(1, Math.floor(w)); h = Math.max(1, Math.floor(h));
    if (v.w === w && v.h === h && v.samples === this.samples && v.depthTex) return;
    if (v.canvas) { v.canvas.width = w; v.canvas.height = h; }
    else {
      v.colorTex?.destroy();
      v.colorTex = this.device.createTexture({ size: [w, h], format: this.format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
      for (const id of v.mirrors) this.#bindMirror(id, v);
    }
    this.#targets(v, w, h);
  }
  destroyView(v) { [v.depthTex, v.msaaTex, v.colorTex, ...(v.skyTexes || [])].forEach((t) => t?.destroy()); }
  /** The glass of mirror draw `id` shows view v's image (a reflection rendered with render(cam, { view: v, mirrored: true })). */
  setMirrorView(id, v) { if (!v.mirrors.includes(id)) v.mirrors.push(id); this.#bindMirror(id, v); }
  #bindMirror(id, v) {
    const d = this.draws[this.drawIds.get(id)]; if (!d) return;
    d.bindGroup = this.device.createBindGroup({ layout: this.drawLayout, entries: [{ binding: 0, resource: { buffer: this.drawBuf, offset: d.slot * DRAW_STRIDE, size: 256 } }, { binding: 1, resource: v.colorTex.createView() }, { binding: 2, resource: this.mirrorSampler ||= this.device.createSampler({ minFilter: 'linear', magFilter: 'linear' }) }, { binding: 3, resource: this.white.createView() }, { binding: 4, resource: this.white.createView() }] });
  }
  #targets(v, width, height) {
    v.w = width; v.h = height; v.samples = this.samples;
    v.depthTex?.destroy(); v.msaaTex?.destroy();
    v.depthTex = this.device.createTexture({ size: [width, height], format: 'depth24plus', sampleCount: this.samples, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
    v.msaaTex = this.samples > 1 ? this.device.createTexture({ size: [width, height], format: this.format, sampleCount: this.samples, usage: GPUTextureUsage.RENDER_ATTACHMENT }) : null;
    v.skyTexes?.forEach((t) => t.destroy());
    v.skyTexes = [0, 1].map(() => this.device.createTexture({ size: [Math.ceil(width / SKY_DIV), Math.ceil(height / SKY_DIV)], format: 'rgba16float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING }));
    // to composite sky i; and to march sky i with the other one as the previous frame's
    v.skyBindGroups = v.skyTexes.map((t) => this.device.createBindGroup({
      layout: this.drawLayout,
      entries: [{ binding: 0, resource: { buffer: this.frameBuf, size: 256 } }, { binding: 1, resource: t.createView() }, { binding: 2, resource: this.skySampler }, { binding: 3, resource: this.white.createView() }, { binding: 4, resource: this.white.createView() }]
    }));
    v.skyPrevGroups = v.skyTexes.map((t, i) => this.device.createBindGroup({
      layout: this.drawLayout,
      entries: [{ binding: 0, resource: { buffer: this.skyPrevBuf } }, { binding: 1, resource: viewOf(v.skyTexes[1 - i]) }, { binding: 2, resource: this.skySampler }, { binding: 3, resource: viewOf(this.white) }, { binding: 4, resource: viewOf(this.white) }]
    }));
    v.prevVP = null; v.skyIdx = 0;
  }

  #texture(image, linear = false) {
    if (image instanceof Packed) return packedTexture(this.device, [image], !linear);
    if (image instanceof Blocks) return blocksTexture(this.device, image, !linear, image.as ?? this.blocksAs) ?? this.white;
    // (a greyscale JPEG straight from an <img> comes out scrambled in Safari's engine: the white chessmen on an iPad, Dave 23 Dec; by a canvas it is right)
    if (typeof HTMLImageElement !== 'undefined' && image instanceof HTMLImageElement) { const c = document.createElement('canvas'); c.width = image.naturalWidth; c.height = image.naturalHeight; c.getContext('2d').drawImage(image, 0, 0); image = c; }
    const device = this.device, format = linear ? 'rgba8unorm' : 'rgba8unorm-srgb', mipPipeline = this.mipPipelines[format];
    const levels = Math.floor(Math.log2(Math.max(image.width, image.height))) + 1;
    const tex = device.createTexture({
      size: [image.width, image.height], format, mipLevelCount: levels,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT
    });
    const raw = sourceOf(image);                         // (its own pixels, where there are: Safari would darken them by their alpha; js/pixels.js)
    if (raw) device.queue.writeTexture({ texture: tex }, raw.data, { bytesPerRow: raw.width * 4 }, [raw.width, raw.height]);
    else device.queue.copyExternalImageToTexture({ source: image }, { texture: tex }, [image.width, image.height]);
    this.#mips(tex, levels, mipPipeline);
    return tex;
  }
  /** A picture that changes (a shared screen: js/wall-screen.js), put into the texture it had if it is the same size: { tex, W, H }. */
  livePicture(source, W, H, was = null) {
    const levels = Math.floor(Math.log2(Math.max(W, H))) + 1;
    if (was && (was.W !== W || was.H !== H)) { was.tex.destroy(); was = null; }
    const pic = was || { W, H, tex: this.device.createTexture({ size: [W, H], format: 'rgba8unorm', mipLevelCount: levels, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT }) };
    this.device.queue.copyExternalImageToTexture({ source }, { texture: pic.tex }, [W, H]); this.#mips(pic.tex, levels, this.mipPipelines.rgba8unorm);
    return pic;
  }
  /** Fill a texture's smaller levels, each from the one before. */
  #mips(tex, levels, mipPipeline) {
    const device = this.device, enc = device.createCommandEncoder();
    for (let l = 1; l < levels; l++) {
      const bg = device.createBindGroup({
        layout: mipPipeline.getBindGroupLayout(0),
        entries: [{ binding: 0, resource: tex.createView({ baseMipLevel: l - 1, mipLevelCount: 1 }) }, { binding: 1, resource: this.linearSampler }]
      });
      const pass = enc.beginRenderPass({ colorAttachments: [{ view: tex.createView({ baseMipLevel: l, mipLevelCount: 1 }), loadOp: 'clear', storeOp: 'store' }] });
      pass.setPipeline(mipPipeline); pass.setBindGroup(0, bg); pass.draw(3); pass.end();
    }
    device.queue.submit([enc.finish()]);
  }
  /** The slow noises worked out once, for a scene with mountain terrain or weathered masonry (fbmT, noise3T): 5.6 and 4 MB. */
  #bakeNoise() {
    if (this.noiseBaked) return;
    this.noiseBaked = true;
    const device = this.device, levels = Math.log2(FBM_N) + 1, module = device.createShaderModule({ code: FBM_SHADER });
    this.fbmTex = device.createTexture({ size: [FBM_N, FBM_N], format: 'r8unorm', mipLevelCount: levels, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT });
    const pipe = device.createRenderPipeline({ layout: 'auto', vertex: { module, entryPoint: 'vs' }, fragment: { module, entryPoint: 'fs', targets: [{ format: 'r8unorm' }] }, primitive: { topology: 'triangle-list' } });
    const enc = device.createCommandEncoder(), pass = enc.beginRenderPass({ colorAttachments: [{ view: this.fbmTex.createView({ baseMipLevel: 0, mipLevelCount: 1 }), loadOp: 'clear', storeOp: 'store' }] });
    pass.setPipeline(pipe); pass.setBindGroup(0, device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: this.noiseTex.createView() }] })); pass.draw(3); pass.end();
    device.queue.submit([enc.finish()]);
    this.#mips(this.fbmTex, levels, this.mipPipelines.r8unorm);
    this.hash3Tex = device.createTexture({ size: HASH3_N, dimension: '3d', format: 'r8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    device.queue.writeTexture({ texture: this.hash3Tex }, hash3Table(), { bytesPerRow: HASH3_N[0], rowsPerImage: HASH3_N[1] }, HASH3_N);
    this.#frameGroup();
  }

  /** Replace the scene: model from loadGltf (js/gltf.js). Extra primitives (markers) may be added. */
  setScene(model, extra = []) {
    const device = this.device;
    this.clearScene();
    const texCache = new Map(), sampCache = new Map();
    const texFor = (img, linear) => { if (!img) return this.white; if (!texCache.has(img)) texCache.set(img, this.#texture(img, linear)); return texCache.get(img); };
    const sampFor = (s) => {
      const key = `${s.wrapS}/${s.wrapT}/${s.nearest}`;
      if (!sampCache.has(key)) {
        sampCache.set(key, device.createSampler({
          addressModeU: s.wrapS, addressModeV: s.wrapT, magFilter: s.nearest ? 'nearest' : 'linear',
          minFilter: 'linear', mipmapFilter: 'linear', maxAnisotropy: 8
        }));
      }
      return sampCache.get(key);
    };
    const prims = [...model.primitives.map((p) => ({ ...p, group: p.group || 'scene' })), ...extra];
    const materials = model.materials;
    if (prims.some((p) => p.procId === 13 || (p.procId === 5 && ((p.params?.[0] & 31) === 8 || p.params?.[0] & 768)))) this.#bakeNoise();
    this.drawBuf = device.createBuffer({ size: Math.max(1, prims.length) * DRAW_STRIDE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const vertexBuf = (data, usage = GPUBufferUsage.VERTEX) => {
      const b = device.createBuffer({ size: Math.max(16, Math.ceil(data.byteLength / 4) * 4), usage: usage | GPUBufferUsage.COPY_DST });
      device.queue.writeBuffer(b, 0, data);
      return b;
    };
    prims.forEach((p, i) => {
      const m = p.materialData || materials[p.material];
      const n = p.vertexCount;
      const u = new ArrayBuffer(DRAW_STRIDE), f = new Float32Array(u), w = new Uint32Array(u);
      f.set(p.matrix, 0);
      f.set(normalMatrix(p.matrix), 16);
      f.set(m.baseColor, 32);
      f.set(m.emissive, 36); f[39] = m.alphaCutoff;
      w[40] = m.image ? 1 : 0; w[41] = m.doubleSided ? 1 : 0; w[42] = p.unlit ? 1 : 0; w[43] = p.procId || 0;
      if (p.params) f.set(p.params, 44);
      if (p.params2) f.set(p.params2, 48);     // (a second four: the mountain terrain's rock surface, in eye's place)
      device.queue.writeBuffer(this.drawBuf, i * DRAW_STRIDE, u);
      const buffers = [
        vertexBuf(p.position), vertexBuf(p.normal),
        vertexBuf(p.uv || new Float32Array(n * 2)),
        vertexBuf(p.colour || new Float32Array(n * 4).fill(1))
      ];
      const index = vertexBuf(p.indices, GPUBufferUsage.INDEX);
      const own = texFor(m.image, m.linear), drawBuf = this.drawBuf, bind = () => device.createBindGroup({
        layout: this.drawLayout,
        entries: [
          { binding: 0, resource: { buffer: drawBuf, offset: i * DRAW_STRIDE, size: 256 } },
          { binding: 1, resource: blocksView(own) },
          { binding: 2, resource: sampFor(m.sampler) },
          { binding: 3, resource: this.white.createView() }, { binding: 4, resource: this.white.createView() }
        ]
      });
      this.draws.push({ slot: i, buffers, index, count: p.indices.length, bindGroup: bind(), twoSided: m.doubleSided, noShadow: !!p.noShadow, a2c: m.doubleSided && m.alphaCutoff > 0, blend: !!p.blend, solid: solidDraw(p, m), kind: kindOf(p), group: p.group || 'scene', proc: p.procId || 0, part: p.part || PART_OF_PROC[p.procId || 0] || 'other',
        inside: p.inside || null, dark: p.dark || null, box: boxOf(p.position), ball: null });
      this.draws[i].ball = ballOf(this.draws[i].box, p.matrix); const d = this.draws[i], first = d.bindGroup; own.whole?.then((ok) => { if (ok && d.bindGroup === first) d.bindGroup = bind(); });   // (its finest size has come: js/blocks.js)
    });
    this.textures = [...texCache.values()];
    this.visible = { scene: true, markers: true, upper: true, roof: true };
    this.drawIds = new Map(prims.map((p, i) => [p.id, i]).filter(([id]) => id));
    this.shadowDirty = true;
  }

  /**
   * The scene's pipelines made before its first picture, in the background (onStep(made, of) as they come). In Safari each takes over a
   * second the first time, one after another, and a picture asked for meanwhile froze the page until all were done (Dave, 24 Dec: "safari
   * shows a black background"); it keeps them for the next visit. Other browsers make them side by side in a moment.
   */
  async prepare(onStep = null) {
    const P = this.pipes(this.samples), want = [...new Map([['sky'], ...this.draws.map((d) => [this.formOf(d), d.kind]), ['avatarSolid', 7], ['avatarA2C', 10]].map((x) => [x.join(), x])).values()];
    const all = want.length, one = (x) => P.ready(...x).catch((e) => console.warn(`pipeline ${x.join(' ')}: ${e.message}`)).then(() => onStep?.(++n, all));
    let n = 0; this.preparing = true; onStep?.(0, all);
    // (a browser slow at the first is asked for the others in turn, since Safari answers only when it has done all it was asked for)
    const t = performance.now(); await one(want.shift());
    if (performance.now() - t > 400) for (const x of want) await one(x); else await Promise.all(want.map(one));
    this.preparing = false;
  }

  /** Move a primitive given an id (door leaves): its model and normal matrices. */
  setDrawMatrix(id, m) {
    const i = this.drawIds?.get(id);
    if (i === undefined) return;
    const f = new Float32Array(32);
    f.set(m, 0); f.set(normalMatrix(m), 16);
    this.device.queue.writeBuffer(this.drawBuf, i * DRAW_STRIDE, f);
    const d = this.draws[i]; if (d) d.ball = ballOf(d.box, m);
    this.shadowDirty = true;
  }

  clearScene() {
    for (const d of this.draws) { d.buffers.forEach((b) => b.destroy()); d.index.destroy(); }
    this.draws = [];
    this.textures?.forEach((t) => t.destroy()); this.textures = [];
    this.drawBuf?.destroy(); this.drawBuf = null;
  }

  /** lights: { sun: {direction, colour, intensity}, sky, ground, points: [{position, colour, intensity, range}] } */
  setLights(lights = {}, exposure = 1) {
    this.lights = lights; this.exposure = exposure;
    const f = this.frameData, sm = this.smog || 0;
    const sun = lights.sun || { direction: [-0.3, -1, -0.2], colour: [1, 1, 1], intensity: 1 };
    const d = sun.direction, l = Math.hypot(...d) || 1;
    f.set([d[0] / l, d[1] / l, d[2] / l, sun.intensity ?? 1], 20);
    // smog dims the sun and turns it yellower
    const dim = [1, 0.9, 0.7].map((k) => 1 - sm * (1 - 0.55 * k));
    f.set([...(sun.colour || [1, 1, 1]).map((x, i) => x * dim[i]), 0], 24);
    f.set([...(lights.sky || [0.6, 0.65, 0.7]), 0], 28);
    f.set([...(lights.ground || [0.3, 0.28, 0.25]), 0], 32);
    const pts = (lights.points || []).slice(0, 4);
    pts.forEach((p, i) => {
      f.set([...p.position, p.range ?? 5], 36 + i * 4);
      f.set([...(p.colour || [1, 1, 1]), p.intensity ?? 1], 52 + i * 4);
    });
    f[68] = pts.length; f[69] = exposure;
  }

  /**
   * Shadows from the sun over a box of the world ([[x0, y0, z0], [x1, y1, z1]]), or null for none.
   * Uses the sun direction from setLights; call after it.
   */
  setShadow(box) {
    const f = this.frameData;
    if (!box) { f[120] = 0; return; }
    const lvp = this.#sunMatrix(box);
    f.set(lvp, 104);
    f[120] = 1; f[121] = 1 / SHADOW_SIZE;
    if (this.shadowTex.width !== SHADOW_SIZE) {
      this.shadowTex.destroy(); this.shadowTex = this.device.createTexture({ size: [SHADOW_SIZE, SHADOW_SIZE], format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING });
      this.#frameGroup();
    }
    this.device.queue.writeBuffer(this.lightBuf, 0, lvp);
    this.shadowDirty = true;
  }

  /** Orthographic sun view fitted round a box, z in [0, 1]. */
  #sunMatrix(box) {
    const f = this.frameData;
    const d = [f[20], f[21], f[22]];                       // direction the light travels
    const ctr = [0, 1, 2].map((i) => 0.5 * (box[0][i] + box[1][i]));
    const eye = [ctr[0] - d[0] * 500, ctr[1] - d[1] * 500, ctr[2] - d[2] * 500];
    const up = Math.abs(d[1]) > 0.99 ? [0, 0, 1] : [0, 1, 0];
    const view = lookAtM(eye, ctr, up);
    let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (let k = 0; k < 8; k++) {
      const p = [box[k & 1][0], box[(k >> 1) & 1][1], box[(k >> 2) & 1][2]];
      const q = [0, 1, 2].map((r) => view[r] * p[0] + view[4 + r] * p[1] + view[8 + r] * p[2] + view[12 + r]);
      lo = lo.map((v, i) => Math.min(v, q[i])); hi = hi.map((v, i) => Math.max(v, q[i]));
    }
    // orthographic, z into [0, 1] (WebGPU): near = -hi.z, far = -lo.z (view looks down -z)
    const [l, r, b, t] = [lo[0], hi[0], lo[1], hi[1]], n = -hi[2] - 5, fa = -lo[2] + 5;
    const P = new Float32Array(16);
    P[0] = 2 / (r - l); P[5] = 2 / (t - b); P[10] = -1 / (fa - n); P[15] = 1;
    P[12] = -(r + l) / (r - l); P[13] = -(t + b) / (t - b); P[14] = -n / (fa - n);
    return mul(P, view);
  }

  // ---- avatars
  /** Add a skinned avatar (js/avatar.js); returns a handle for updateAvatar / removeAvatar. */
  addAvatar(av) {
    const device = this.device, m = av.mesh;
    const mk = (arr, usage) => { const b = device.createBuffer({ size: (arr.byteLength + 3) & ~3, usage: usage | GPUBufferUsage.COPY_DST }); device.queue.writeBuffer(b, 0, arr); return b; };
    // vertex buffers and textures are the same for every avatar wearing this body: shared, counted
    // (a crowd of 50 was ~17 MB of textures per walker, one copy each)
    this.bodyCache ??= new Map();
    const bodyKey = av.cacheKey || av.body;   // (a bald clone has its own mesh)
    let shared = this.bodyCache.get(bodyKey);
    if (!shared) {
      shared = {
        refs: 0,
        buffers: [m.position, m.normal, m.uv, m.boneIdx, m.weights].map((a) => mk(a, GPUBufferUsage.VERTEX)),
        index: mk(m.index, GPUBufferUsage.INDEX), under: ((I) => I && mk(I, GPUBufferUsage.INDEX))(av.outfit?.skirt?.feet ? underGown(m) : null),   // (under: under a gown to the ground)
        textures: m.materials.map(() => null)   // (made below, when one is drawn with it)
      };
      this.bodyCache.set(bodyKey, shared);
    }
    shared.refs++;
    // a reshaped head (js/head-shape.js): its own vertex positions, the rest shared
    const ownPos = av.ownPositions ? mk(av.ownPositions, GPUBufferUsage.VERTEX) : null;
    // recoloured hair cards: the scalp's normals, lit as the painted hair beside them (js/hair-colour.js)
    const cardsOwn = LIT_AS_HEAD.has(av.headFrom ?? av.base ?? av.body) || m.materials.some((mt, i) => (mt.flags & 2) && av.ownImages?.[i]), cn = cardsOwn ? cardNormals(m) : null, ownNrm = cn ? mk(cn, GPUBufferUsage.VERTEX) : null;
    const h = {
      shared, buffers: [ownPos || shared.buffers[0], ownNrm || shared.buffers[1], ...shared.buffers.slice(2)], index: shared.index, ownPos, ownNrm,
      skinBuf: device.createBuffer({ size: m.skeleton.bones.length * 64, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }),
      drawBuf: device.createBuffer({ size: m.materials.length * DRAW_STRIDE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }),
      textures: [], draws: [], av, nrm: cn ?? m.normal
    };
    h.animBuf = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    h.skinBG = device.createBindGroup({ layout: this.skinLayout, entries: [{ binding: 0, resource: { buffer: h.skinBuf } }, { binding: 1, resource: { buffer: h.animBuf } }] });
    const sampler = device.createSampler({ minFilter: 'linear', magFilter: 'linear', mipmapFilter: 'linear', maxAnisotropy: 8 });
    const creases = av.creases ? this.#texture(av.creases.map, true) : null; if (creases) (h.ownTex ||= []).push(creases);   // (its own expressions' creases: js/face-creases.js)
    m.materials.forEach((mt, i) => {
      // a texture of its own for this avatar (a face picture baked in: js/face-texture.js), or the body's
      // (a part of it, over the body's: { crop, rect }, js/face-crop.js)
      const mine = av.ownImages?.[i], own = mine ? this.#texture(mine.crop ?? mine) : null, face = mine?.crop ? own : null;
      if (own) (h.ownTex ||= []).push(own);
      // (the body's own picture only if it shows: under a painted head it never does, and was 22 MB on the chip for each; 1 Jan. A sheer material shares its source's)
      const img = (!face && own) || (shared.textures[i] ??= av.images[i] ? shared.textures[av.images.findIndex((x, j) => x === av.images[i] && shared.textures[j])] ?? this.#texture(av.images[i]) : null);
      const tex = img || this.white;
      const a2c = !!(mt.flags & 2);
      const bind = () => device.createBindGroup({
        layout: this.drawLayout,
        entries: [{ binding: 0, resource: { buffer: h.drawBuf, offset: i * DRAW_STRIDE, size: 256 } }, { binding: 1, resource: blocksView(tex) }, { binding: 2, resource: sampler }, { binding: 3, resource: (av.creases?.slot === i ? creases : this.white).createView() }, { binding: 4, resource: (face || this.white).createView() }]
      });
      h.draws.push({
        first: mt.first, count: mt.count, a2c, asScalp: a2c && !!ownNrm, sheer: mt.sheer || 0, slot: i, skin: !a2c && /head/i.test(mt.name),
        bindGroup: bind(),
        hasTex: !!img, turned: !(own && !face) && !!av.images[i]?.turned, face: face && mine.rect
      });
      const d = h.draws.at(-1); tex.whole?.then((ok) => { if (ok && this.avatars.includes(h)) d.bindGroup = bind(); });   // (its finest size has come: js/blocks.js)
    });
    this.avatars.push(h);
    // a dancer's skirt (js/skirt.js), simulated each frame in updateAvatar
    if (av.outfit?.skirt) { const k = av.outfit.skirt; h.skirt = new Skirt(this, av, h, { mode: av.skirtMode || k.mode || (k.damp && this.gowns) || 'verlet', kind: k.kind, length: k.length, colour: k.colour, image: av.skirtImage, flare: k.flare, flareSide: k.flareSide, stiff: k.stiff, flutes: k.flutes, ease: k.ease, damp: k.damp, outward: k.outward, close: k.close, feet: k.feet, panels: k.panels, texV: k.texV, hang: k.hang }); }
    this.updateAvatar(h, 0);
    return h;
  }

  /**
   * Crowd fillers (Dave, 1 Dec: cheap avatars for crowds): a clip baked once into skin matrices
   * (frames x bones mat4, js/avatar.js bake()), kept on the GPU and shared by every avatar playing it.
   * key: e.g. body/clip. Returns the table.
   */
  bakedClip(key, baked) {
    this.bakedClips ??= new Map();
    let t = this.bakedClips.get(key);
    if (!t && baked) {
      const buf = this.device.createBuffer({ size: baked.frames.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
      this.device.queue.writeBuffer(buf, 0, baked.frames);
      t = { buf, n: baked.n, bones: baked.bones, duration: baked.duration };
      this.bakedClips.set(key, t);
    }
    return t;
  }

  /** Play a baked clip on this avatar (null: back to its own skin matrices, uploaded each frame). */
  setAvatarBaked(h, table) {
    h.baked = table;
    h.skinBG = this.device.createBindGroup({ layout: this.skinLayout, entries: [{ binding: 0, resource: { buffer: table ? table.buf : h.skinBuf } }, { binding: 1, resource: { buffer: h.animBuf } }] });
    if (!table) this.device.queue.writeBuffer(h.animBuf, 0, new Uint32Array([0, 0, 0, 0]));
  }

  /**
   * Which of these points in the world (x, y, z each; at most SIGHT) show in the next main view, not behind anything drawn there:
   * cb(Uint8Array, 1: in sight), a frame or two later. false if the last question is still open.
   */
  askSight(points, cb) { if (LESS.has('sight')) return true; if (this.sightBusy || this.sightAsk) return false; this.sightAsk = { points, cb }; return true; }
  #sightPass(enc, vp, V) {
    const { points, cb } = this.sightAsk, n = Math.min(SIGHT, points.length / 3), dev = this.device; this.sightAsk = null;
    const S = (this.sightGPU ??= { ask: dev.createBuffer({ size: 16 * SIGHT, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST }), out: dev.createBuffer({ size: 4 * SIGHT, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC }), read: dev.createBuffer({ size: 4 * SIGHT, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }) });
    if (!S.pipe || S.samples !== V.samples) {
      S.samples = V.samples;
      S.pipe = dev.createComputePipeline({ layout: 'auto', compute: { entryPoint: 'main', module: dev.createShaderModule({ code: `
        @group(0) @binding(0) var depth: ${V.samples > 1 ? 'texture_depth_multisampled_2d' : 'texture_depth_2d'};
        @group(0) @binding(1) var<storage, read> ask: array<vec4f>;      // the pixel, the point's depth, 1 if on the screen
        @group(0) @binding(2) var<storage, read_write> seen: array<u32>;
        @compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3u) {
          if (id.x >= arrayLength(&ask)) { return; }
          let a = ask[id.x];
          seen[id.x] = select(0u, 1u, a.w > 0.5 && textureLoad(depth, vec2i(a.xy), 0) >= a.z);
        }` }) } });
    }
    const a = new Float32Array(4 * SIGHT), w = V.depthTex.width, h = V.depthTex.height;
    for (let i = 0; i < n; i++) {
      const [x, y, z] = [points[3 * i], points[3 * i + 1], points[3 * i + 2]], c = [0, 1, 2, 3].map((r) => vp[r] * x + vp[4 + r] * y + vp[8 + r] * z + vp[12 + r]);
      const u = c[0] / c[3], v = c[1] / c[3];
      if (c[3] > 0.05 && Math.abs(u) < 1 && Math.abs(v) < 1) a.set([Math.floor((u * 0.5 + 0.5) * w), Math.floor((0.5 - v * 0.5) * h), (c[2] / c[3]) * 0.5 + 0.5, 1], 4 * i);   // (depth 0..1, as the shaders map it)
    }
    dev.queue.writeBuffer(S.ask, 0, a);
    const cp = enc.beginComputePass(); cp.setPipeline(S.pipe);
    cp.setBindGroup(0, dev.createBindGroup({ layout: S.pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: viewOf(V.depthTex) }, { binding: 1, resource: { buffer: S.ask } }, { binding: 2, resource: { buffer: S.out } }] }));
    cp.dispatchWorkgroups(Math.ceil(n / 64)); cp.end();
    enc.copyBufferToBuffer(S.out, 0, S.read, 0, 4 * SIGHT);
    this.sightBusy = true;
    return () => S.read.mapAsync(GPUMapMode.READ).then(() => { const r = Uint8Array.from(new Uint32Array(S.read.getMappedRange()).subarray(0, n)); S.read.unmap(); this.sightBusy = false; cb(r); }).catch(() => { this.sightBusy = false; });
  }

  /** Other skin matrices for this avatar in the views drawn next (until updateAvatar). */
  setSkin(h, skin) { if (!h.baked) this.device.queue.writeBuffer(h.skinBuf, 0, skin); }

  /** The time (s) into its baked clip: 16 bytes a frame instead of the skin matrices. */
  setAvatarTime(h, t) {
    const b = h.baked; if (!b) return;
    const u = ((((t % b.duration) + b.duration) % b.duration) / b.duration) * b.n;
    const f0 = Math.floor(u) % b.n, f1 = (f0 + 1) % b.n, a = new ArrayBuffer(16);
    new Uint32Array(a, 0, 2).set([f0 * b.bones, f1 * b.bones]); new Float32Array(a, 8, 1)[0] = u - Math.floor(u);
    this.device.queue.writeBuffer(h.animBuf, 0, a);
  }

  /**
   * The head's points as its face shapes move them (js/face-shapes.js), in buffers of its own, near the camera only: whole to 3 m, gone at 5 m (av.shapeK,
   * which the bones, js/pose-tools.js, make up for). off: back to the figure's own.
   */
  #faceShapes(h, off = false) {
    const av = h.av, m = av.mesh, q = this.device.queue, rest = () => { h.buffers[0] = h.hat?.worn || h.ownPos || h.shared.buffers[0]; h.buffers[1] = h.ownNrm || h.shared.buffers[1]; h.shaped = false; };
    if (!off && !h.baked && av.faceState) wantShapes(av);   // (a live face; blinks alone need none)
    const s = off || h.baked ? null : av.shapes, near = !s ? 0 : this.eye ? Math.max(0, Math.min(1, (5 - Math.hypot(av.pos[0] - this.eye[0], av.pos[1] + 1.6 - this.eye[1], av.pos[2] - this.eye[2])) / 2)) : 1, k = av.shapeK ?? 0;
    av.shapeK = near;   // (the bones' share follows in the next frame's pose)
    if (!s || !k || !av.faceW || (!h.shaped && !Object.keys(av.faceW).length)) { if (h.shaped) rest(); return; }
    const P = h.hat?.points ?? av.ownPositions ?? m.position, N = h.nrm;
    if (!h.facePos) { [h.facePos, h.faceNrm] = [P, N].map((a) => this.device.createBuffer({ size: (a.byteLength + 3) & ~3, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST })); s.whole = true; }
    s.rest(P, N); const made = s.make(av.faceW, k), [a, b] = s.range;
    if (s.whole) { q.writeBuffer(h.facePos, 0, s.pos); q.writeBuffer(h.faceNrm, 0, s.nrm); s.whole = false; }
    else if (made) { q.writeBuffer(h.facePos, 12 * a, s.pos, 3 * a, 3 * (b - a)); q.writeBuffer(h.faceNrm, 4 * a, s.nrm, a, b - a); }
    h.buffers[0] = h.facePos; h.buffers[1] = h.faceNrm; h.shaped = true;
  }

  /**
   * Upload the avatar's skin matrices and placement; indoor: ambient factor (0 outdoors). cloth (js/crowd.js): 'sim', its skirt
   * simulated; 'hang', hung by rule; 'stride', a stride of it played back; 'as it is', left to ride on the hips.
   */
  updateAvatar(h, indoor = 0, lights = [0, 0], cloth = 'sim') {
    const device = this.device, M = h.av.matrix;
    if (h.skirt) {   // its pose is this frame's (a baked clip's is on the GPU only: no skirt then)
      const now = performance.now() / 1000, dt = h.skirtT ? now - h.skirtT : 1 / 60;
      if (h.baked) h.cloth.hidden = true;
      else if (cloth !== 'sim') { h.cloth.hidden = false; if (cloth === 'stride' ? !h.skirt.stride() && dt > 0.075 : cloth === 'hang') { h.skirtT = now; h.skirt.hang(Math.min(dt, 0.25)); } }
      else if (dt > 0.002) { h.cloth.hidden = false; h.skirtT = now; h.skirt.update(Math.min(dt, 0.1)); }
      h.index = (!h.baked && !(cloth !== 'stride' && h.skirt.legsShow) && h.shared.under) || h.shared.index;   // (its gown not drawn, or swung up off them: the legs whole)
    }
    if (!h.baked) device.queue.writeBuffer(h.skinBuf, 0, h.av.skin);
    if (h.av.richFace ?? h.av.constructor.richFaces) this.#faceShapes(h); else if (h.shaped) this.#faceShapes(h, true);
    // its creases, as strongly as its face is made up, and only near the camera: whole to 2.5 m, gone (and not looked up) at 5 m
    const own = h.av.creases && h.av.ownFace?.w, near = own && this.eye ? Math.max(0, Math.min(1, (5 - Math.hypot(h.av.pos[0] - this.eye[0], h.av.pos[1] + 1.6 - this.eye[1], h.av.pos[2] - this.eye[2])) / 2.5)) : 1;
    const crease = own && near > 0 ? creasesOf(h.av, near) : null;
    for (const d of h.draws) {
      const u = new ArrayBuffer(DRAW_STRIDE), f = new Float32Array(u), w = new Uint32Array(u);
      f.set(M, 0); f.set(normalMatrix(M), 16);
      // (the skin's tone is not the hair's: Dave, 25 Dec: "Changing the skin tone also changes the hair colour, both the base and the cards")
      f.set(h.tint && !(d.a2c && h.av.skinRef) ? [...h.tint, 1] : [1, 1, 1, 1], 32); f.set([0, 0, 0, d.a2c ? 0.5 : 0], 36);
      // (the head's skin, a closed surface, keeps its normal on its back faces: they show only where a sliver
      // is folded over by the face shape, and lit from inside they were dark cracks across man: tweed
      // jacket's bald forehead, the bald clone's stitch; Dave, 4 Dec)
      w[40] = d.hasTex ? (d.turned ? 2 : 1) : 0; if (d.face) f.set(d.face, 60); w[41] = d.skin || d.asScalp ? 0 : 1; w[42] = 0; w[43] = d.a2c && !d.asScalp ? 10 : 7;   // 10: hair cards (lit through, soft self-shadow)
      f.set([0, indoor, lights[0], lights[1]], 44);
      if (h.eye && d.slot === h.eye.slot) { f.set([...h.eye.colour, h.eye.gain], 48); f.set([...h.eye.disc, 0], 52); }
      if (crease && d.slot === h.av.creases.slot) w.set(crease, 56);
      if (d.sheer) f[55] = d.sheer;   // (eyeDisc.w: a sheer garment's opacity, drawn blended)
      device.queue.writeBuffer(h.drawBuf, d.slot * DRAW_STRIDE, u);
    }
    h.lastIndoor = indoor; h.lastLights = lights;
    if (h.cloth) {   // plain lit colour (kind 7, no texture), normals flipped on the back faces
      const u = new ArrayBuffer(DRAW_STRIDE), f = new Float32Array(u), w = new Uint32Array(u);
      f.set(M, 0); f.set(normalMatrix(M), 16); f.set([...h.cloth.colour, 1], 32);
      w[40] = h.cloth.tex ? (h.cloth.turned ? 2 : 1) : 0; w[41] = 1; w[42] = 0; w[43] = 7; f.set([0, indoor, lights[0], lights[1]], 44);
      device.queue.writeBuffer(h.cloth.drawBuf, 0, u);
    }
    if (h.hat) {
      const u = new ArrayBuffer(DRAW_STRIDE), f = new Float32Array(u), w = new Uint32Array(u);
      f.set(M, 0); f.set(normalMatrix(M), 16); f.set([1, 1, 1, 1], 32); w[40] = 1; w[41] = 1; w[43] = 7; f.set([0, indoor, lights[0], lights[1]], 44);
      device.queue.writeBuffer(h.hat.drawBuf, 0, u);
    }
    if (h.acc) {
      const lk = h.acc.look, ln = lk.lens || {};
      for (const d of h.acc.draws) {
        const u = new ArrayBuffer(DRAW_STRIDE), f = new Float32Array(u), w = new Uint32Array(u);
        f.set(M, 0); f.set(normalMatrix(M), 16);
        // frame: plain lit colour (7, no texture); lens: kind 11 (tint and opacity, a sky reflection)
        f.set(d.lens ? [...(ln.tint || [1, 1, 1]), ln.opacity ?? 0] : [...(lk.frame || [0.03, 0.03, 0.03]), 1], 32);
        w[40] = 0; w[41] = 1; w[42] = 0; w[43] = d.lens ? 11 : lk.tortoise ? 12 : 7;
        f.set([d.lens ? ln.mirror ?? 0 : 0, indoor, lights[0], lights[1]], 44);
        // (lenses: eye.x 1 for a gradient, darker at the top; eyeDisc.rgb a mirror coating's colour)
        if (d.lens) { f.set([ln.gradient ? 1 : 0, 0, 0, 0], 48); f.set([...(ln.mirrorTint || [1, 1, 1]), 0], 52); }
        device.queue.writeBuffer(h.acc.drawBuf, d.slot * DRAW_STRIDE, u);
      }
    }
  }

  /**
   * Something worn on the avatar (glasses: js/glasses.js): its own small mesh (rest space, skinned with
   * the avatar's matrices), drawn with it in every view and its frame in the avatars' shadow map.
   * acc: { position, normal, uv, boneIdx, weights, index, parts: [{ first, count, kind: 'frame' | 'lens' }] }
   * or null to take it off; look: { frame: rgb, lens: { tint, opacity, mirror } }.
   */
  setAccessory(h, acc, look = {}) {
    if (h.acc) { h.acc.buffers.forEach((b) => b.destroy()); h.acc.index.destroy(); h.acc.drawBuf.destroy(); h.acc = null; }
    if (!acc) return;
    const device = this.device;
    const mk = (arr, usage) => { const b = device.createBuffer({ size: (arr.byteLength + 3) & ~3, usage: usage | GPUBufferUsage.COPY_DST }); device.queue.writeBuffer(b, 0, arr); return b; };
    const drawBuf = device.createBuffer({ size: acc.parts.length * DRAW_STRIDE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.accSampler ??= device.createSampler({ minFilter: 'linear', magFilter: 'linear' });
    const draws = acc.parts.map((pt, i) => ({
      first: pt.first, count: pt.count, slot: i, lens: pt.kind === 'lens',
      bindGroup: device.createBindGroup({ layout: this.drawLayout, entries: [{ binding: 0, resource: { buffer: drawBuf, offset: i * DRAW_STRIDE, size: 256 } }, { binding: 1, resource: this.white.createView() }, { binding: 2, resource: this.accSampler }, { binding: 3, resource: this.white.createView() }, { binding: 4, resource: this.white.createView() }] }),
    }));
    h.acc = { buffers: [acc.position, acc.normal, acc.uv, acc.boneIdx, acc.weights].map((a) => mk(a, GPUBufferUsage.VERTEX)), index: mk(acc.index, GPUBufferUsage.INDEX), drawBuf, draws, look };
    this.updateAvatar(h, h.lastIndoor || 0, h.lastLights || [0, 0]);
  }

  /**
   * Cloth worn by the avatar (a skirt, js/skirt.js): a mesh in rest space, skinned with the avatar's
   * matrices like an accessory, whose positions and normals the page rewrites each frame (updateCloth).
   * cloth: { position: Float32Array(3V), normal: Uint32Array(V) (octahedral), uv, boneIdx, weights,
   * index } or null to take it off; colour: linear RGB.
   */
  setCloth(h, cloth, colour = [0.5, 0.1, 0.1], image = null) {
    if (h.cloth) { h.cloth.buffers.forEach((b) => b.destroy()); h.cloth.index.destroy(); h.cloth.drawBuf.destroy(); h.cloth.tex?.destroy(); h.cloth = null; }
    if (!cloth) return;
    const device = this.device;
    const mk = (arr, usage) => { const b = device.createBuffer({ size: (arr.byteLength + 3) & ~3, usage: usage | GPUBufferUsage.COPY_DST }); device.queue.writeBuffer(b, 0, arr); return b; };
    const drawBuf = device.createBuffer({ size: DRAW_STRIDE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.accSampler ??= device.createSampler({ minFilter: 'linear', magFilter: 'linear' });
    // (its own picture, if the outfit has one: the lord's purse and dagger painted on his skirt, Dave 11 Dec)
    const tex = image ? this.#texture(image) : null;
    const bind = () => device.createBindGroup({ layout: this.drawLayout, entries: [{ binding: 0, resource: { buffer: drawBuf, offset: 0, size: 256 } }, { binding: 1, resource: blocksView(tex || this.white) }, { binding: 2, resource: this.accSampler }, { binding: 3, resource: this.white.createView() }, { binding: 4, resource: this.white.createView() }] });
    h.cloth = { buffers: [cloth.position, cloth.normal, cloth.uv, cloth.boneIdx, cloth.weights].map((a) => mk(a, GPUBufferUsage.VERTEX)), index: mk(cloth.index, GPUBufferUsage.INDEX), count: cloth.index.length, drawBuf, bindGroup: bind(), colour: tex ? [1, 1, 1] : colour, tex, turned: !!image?.turned };
    const c = h.cloth; tex?.whole?.then((ok) => { if (ok && h.cloth === c) c.bindGroup = bind(); });
    this.updateAvatar(h, h.lastIndoor || 0, h.lastLights || [0, 0]);
  }
  /** New positions (rest space, Float32Array 3V) and normals (Uint32Array V) for the avatar's cloth. */
  updateCloth(h, position, normal) {
    if (!h.cloth) return;
    this.device.queue.writeBuffer(h.cloth.buffers[0], 0, position);
    this.device.queue.writeBuffer(h.cloth.buffers[1], 0, normal);
  }

  /**
   * A hat (js/hats.js fitHat), skinned like an accessory, with its own picture; what is under it is drawn in: hat.worn is every point's
   * position so. null: taken off, the points back where they were.
   */
  setHat(h, hat, image = null) {
    if (h.hat) { h.hat.buffers.forEach((b) => b.destroy()); h.hat.index.destroy(); h.hat.drawBuf.destroy(); h.hat.worn.destroy(); h.hat = null; h.buffers[0] = h.ownPos || h.shared.buffers[0]; }
    if (!hat) return;
    const device = this.device, mk = (arr, usage) => { const b = device.createBuffer({ size: (arr.byteLength + 3) & ~3, usage: usage | GPUBufferUsage.COPY_DST }); device.queue.writeBuffer(b, 0, arr); return b; };
    const drawBuf = device.createBuffer({ size: DRAW_STRIDE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.hatSampler ??= device.createSampler({ minFilter: 'linear', magFilter: 'linear', mipmapFilter: 'linear', maxAnisotropy: 8 });
    const T = (this.hatTextures ??= new Map()), tex = T.get(image) ?? T.set(image, this.#texture(image)).get(image);   // (one for all who wear it)
    const bindGroup = device.createBindGroup({ layout: this.drawLayout, entries: [{ binding: 0, resource: { buffer: drawBuf, offset: 0, size: 256 } }, { binding: 1, resource: tex.createView() }, { binding: 2, resource: this.hatSampler }, { binding: 3, resource: this.white.createView() }, { binding: 4, resource: this.white.createView() }] });
    h.hat = { buffers: [hat.position, hat.normal, hat.uv, hat.boneIdx, hat.weights].map((a) => mk(a, GPUBufferUsage.VERTEX)), index: mk(hat.index, GPUBufferUsage.INDEX), count: hat.index.length, drawBuf, bindGroup, worn: mk(hat.worn, GPUBufferUsage.VERTEX), points: hat.worn };
    h.buffers[0] = h.hat.worn;
    this.updateAvatar(h, h.lastIndoor || 0, h.lastLights || [0, 0]);
  }

  removeAvatar(h) {
    this.avatars = this.avatars.filter((x) => x !== h);
    this.setAccessory(h, null); this.setCloth(h, null); this.setHat(h, null);
    h.skinBuf.destroy(); h.drawBuf.destroy(); h.animBuf.destroy(); h.ownPos?.destroy(); h.ownNrm?.destroy(); h.facePos?.destroy(); h.faceNrm?.destroy(); h.ownTex?.forEach((t) => t.destroy());
    if (--h.shared.refs <= 0) {
      h.shared.buffers.forEach((b) => b.destroy()); h.shared.index.destroy(); h.shared.under?.destroy(); h.shared.textures.forEach((t) => t?.destroy());
      for (const [k, v] of this.bodyCache) if (v === h.shared) this.bodyCache.delete(k);
    }
    if (!this.avatars.length) this.frameData[140] = 0;
  }

  /** Lamps in buildings: [{ pos, range, colour, intensity, box: [[x0,y0,z0],[x1,y1,z1]] (building frame), frame: [ox, oz, cos, sin] }]. */
  setRoomLights(list = []) {
    const n = Math.min(MAX_ROOM_LIGHTS, list.length), f = new Float32Array(Math.max(1, n) * 20);
    list.slice(0, n).forEach((l, i) => {
      f.set([...l.pos, l.range], i * 20);
      f.set([...l.colour, l.intensity], i * 20 + 4);
      let k = 1; while (i + k < n && [0, 1].every((e) => list[i + k].box[e].every((v, c) => v === l.box[e][c])) && list[i + k].frame.every((v, c) => v === l.frame[c])) k++;
      f.set([...l.box[0], k], i * 20 + 8);                 // (w: how many lights from here on are in this same room)
      f.set([...l.box[1], 1], i * 20 + 12);                // (w: how bright it is just now, #flicker)
      f.set(l.frame, i * 20 + 16);
    });
    this.device.queue.writeBuffer(this.roomLightBuf, 0, f);
    this.frameData[122] = n;
    this.lightData = f; this.flickering = list.slice(0, n).map((l, i) => [i, l.flicker || 0]).filter((e) => e[1] > 0);   // (candles, a fire)
  }
  /** Candles and fires flicker (Dave, 9 Dec): a few incommensurate wobbles and a faster jitter, each light its own. */
  #flicker(time) {
    if (!this.flickering?.length || !this.frameData[123]) return;
    const f = this.lightData, r = (n) => { const v = Math.sin(n * 127.1) * 43758.5453; return v - Math.floor(v); };
    for (const [i, amount] of this.flickering) {
      const t = time + i * 3.7, j = Math.floor(t * 9), u = t * 9 - j, s = u * u * (3 - 2 * u);
      const jit = r(j + i * 57) * (1 - s) + r(j + 1 + i * 57) * s;
      f[i * 20 + 15] = 1 + 0.22 * amount * (0.5 * Math.sin(t * 7.3) + 0.3 * Math.sin(t * 13.1 + 1.3) + 0.2 * Math.sin(t * 23.7 + 0.4) + 0.25 * (jit - 0.5));
    }
    this.device.queue.writeBuffer(this.roomLightBuf, 0, f);
  }
  set roomLightsOn(on) { this.frameData[123] = on ? 1 : 0; }

  /** sky: { zenith, horizon, clouds (coverage), seed, haze (density per metre) } or null for none. */
  #frameGroup() {
    this.frameBindGroup = this.device.createBindGroup({
      layout: this.frameLayout,
      entries: [
        { binding: 0, resource: { buffer: this.frameBuf } },
        { binding: 1, resource: this.shadowTex.createView() },
        { binding: 2, resource: this.shadowSampler },
        { binding: 3, resource: { buffer: this.roomLightBuf } },
        { binding: 4, resource: this.avatarShadowTex.createView() },
        { binding: 5, resource: this.backdropTex.createView() },
        { binding: 6, resource: this.backdropSampler },
        { binding: 7, resource: this.surfTex.createView({ dimension: '2d-array' }) },
        { binding: 8, resource: this.surfSampler },
        { binding: 9, resource: this.noiseTex.createView() },
        { binding: 10, resource: this.fbmTex.createView() },
        { binding: 11, resource: this.hash3Tex.createView() }
      ]
    });
  }

  /**
   * A panorama wrapped round the scene beyond everything (Dave, 1 Dec: a city round the park), drawn
   * with the sky wherever nothing else is; its own sky cut out (py/make_backdrop.py), so the scene's
   * sky and clouds show behind it. image: ImageBitmap (equirectangular, 360 degrees across);
   * b: { yaw (deg, where its middle column faces; 0 = +z), horizonRow, degPerPixel (default
   * 360 / width), haze: its haze colour [r, g, b] 0-255, hazeShift 0-1, whole: true to keep it all,
   * sky and all, down to the nadir (the castle's mountain panorama; the city's is cut 4 degrees below
   * its horizon) }. null removes it.
   */
  setBackdrop(image, b) {
    const f = this.frameData;
    if (!image) { f.set([0, 0, 0, 0, 0, 0, 0, 0], 144); return; }
    this.backdropTex.destroy();
    this.backdropTex = this.#texture(image, true);     // stored as display colour (composited after tone mapping)
    this.#frameGroup();
    const W = image.width, H = image.height, dpp = b.degPerPixel ?? 360 / W;
    f.set([b.whole ? 2 : 1, ((b.yaw ?? 0) * Math.PI) / 180, (b.horizonRow ?? H / 2) / H, 180 / Math.PI / dpp / H], 144);
    const hz = b.haze || [255, 255, 255];
    f.set([hz[0] / 255, hz[1] / 255, hz[2] / 255, b.hazeShift ?? 0.8], 148);
  }

  /**
   * A world's surface textures (scene site.json "surfaces"), shared by its draws: the terrain takes its
   * paving and meadow from them. images: ImageBitmaps, all the same size; [] for none.
   */
  setSurfaces(images) {
    const device = this.device;
    this.surfTex.destroy();
    if (!images?.length) {
      this.surfTex = device.createTexture({ size: [1, 1, 1], format: 'rgba8unorm-srgb', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
      this.#frameGroup(); return;
    }
    if (images.every((x) => x instanceof Packed)) { this.surfTex = packedTexture(device, images); this.#frameGroup(); return; }
    const W = images[0].width, H = images[0].height, n = images.length, format = 'rgba8unorm-srgb', mipPipeline = this.mipPipelines[format];
    const levels = Math.floor(Math.log2(Math.max(W, H))) + 1;
    const tex = device.createTexture({ size: [W, H, n], format, mipLevelCount: levels, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT });
    const enc = device.createCommandEncoder();
    images.forEach((img, k) => device.queue.copyExternalImageToTexture({ source: img }, { texture: tex, origin: [0, 0, k] }, [W, H]));
    for (let k = 0; k < n; k++) {
      for (let l = 1; l < levels; l++) {
        const view = (m) => tex.createView({ dimension: '2d', baseMipLevel: m, mipLevelCount: 1, baseArrayLayer: k, arrayLayerCount: 1 });
        const bg = device.createBindGroup({ layout: mipPipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: view(l - 1) }, { binding: 1, resource: this.linearSampler }] });
        const pass = enc.beginRenderPass({ colorAttachments: [{ view: view(l), loadOp: 'clear', storeOp: 'store' }] });
        pass.setPipeline(mipPipeline); pass.setBindGroup(0, bg); pass.draw(3); pass.end();
      }
    }
    device.queue.submit([enc.finish()]);
    this.surfTex = tex;
    this.#frameGroup();
  }

  /** Smog, 0 (clean air) to 1 (a bad day in a polluted city): haze over distance, a brownish sky, a dimmer sun. */
  setSmog(s) {
    this.smog = Math.max(0, Math.min(1, s || 0));
    this.frameData[101] = this.smog;
    if (this.lights) this.setLights(this.lights, this.exposure);
  }

  setSky(sky) {
    const f = this.frameData;
    this.skyOn = !!sky;
    f.set([...(sky?.zenith || [0, 0, 0]), 0], 88);
    f.set([...(sky?.horizon || [0, 0, 0]), 0], 92);
    f.set([sky?.clouds ?? 0, sky?.seed ?? 0, sky ? 1 : 0, 0], 96);
    f.set([sky?.haze ?? 0, this.smog || 0, 0, 0], 100);
  }

  /**
   * opts.view: another view (createView), else the main canvas; opts.mirrored: a reflection (front
   * faces culled, mirror glass not drawn). Avatars with hideMain (your own, in first person) are drawn
   * only in other views.
   */
  render(cam, opts = {}) {
    if (this.lost || !this.depthTex || this.preparing) return;
    const V = opts.view || this.main;
    if (V !== this.main && V.samples !== this.samples) this.resizeView(V, V.w, V.h);
    if (V === this.main) this.eye = [cam.eye[0], cam.eye[1], cam.eye[2]];
    const device = this.device, f = this.frameData;
    const P = this.pipes(this.samples, !!opts.mirrored);
    const shadowWas = f[120];
    if (this.noShadows) f[120] = 0;
    f.set(mul(cam.proj, cam.view), 0);
    f.set([...cam.eye, 1], 16);
    f[70] = performance.now() / 1000;
    if (V === this.main) this.#flicker(f[70]);
    f.set(invert4(f.subarray(0, 16)), 72);
    device.queue.writeBuffer(this.frameBuf, 0, f);
    // extras (strand hair, js/hair-head.js): this view's camera; a pixel's size in m per unit of clip w
    for (const x of this.extras || []) x.prepare(f.subarray(0, 16), cam.eye, 2 / ((V.h || this.depthTex.height) * cam.proj[5]));

    // left out of this view: what is beyond its sides, a building's rooms that can't be seen (opts.hidden, by id) with the
    // things and people in them (opts.hiddenAt, by place; opts.dark: their open doorways), and things of no size (put away)
    const planes = this.noCull ? null : sidePlanes(f.subarray(0, 16)), hid = opts.hidden?.size ? opts.hidden : null;
    const skip = (d) => {
      if (d.dark) return !opts.dark?.has(d.dark);            // (the dark behind an outside door, by its opening)
      if (hid && (d.inside ? hid.has(d.inside) : d.part === 'activity' && opts.hiddenAt(d.ball))) return true;
      return !!planes && (d.ball[3] < 1e-4 || !inPlanes(planes, ...d.ball));
    };
    for (const h of this.avatars) {
      h.unseen = !!hid && opts.hiddenAt(h.av.pos);
      h.outOfView = h.unseen || (!!planes && !inPlanes(planes, h.av.pos[0], h.av.pos[1] + 1, h.av.pos[2], 2.6));   // (its shadow may still fall in view)
    }
    const stats = V === this.main ? (this.drawStats = { draws: 0, tris: 0, avatars: 0 }) : null;

    const enc = device.createCommandEncoder();
    if (V === this.main) for (const x of this.extras || []) x.compute(enc);   // once a frame: hair physics and render points
    const timing = this.querySet && !this.queryBusy && V === this.main;
    let shadowTimed = false;
    if (this.shadowDirty && f[120]) {
      const sp = enc.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: viewOf(this.shadowTex), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' } });
      sp.setPipeline(this.shadowPipeline);
      sp.setBindGroup(0, this.lightBindGroup);
      for (const d of this.draws) {
        if (d.group === 'markers' || d.noShadow || d.dark) continue;
        sp.setBindGroup(1, d.bindGroup);
        sp.setVertexBuffer(0, d.buffers[0]); sp.setVertexBuffer(1, d.buffers[1]); sp.setVertexBuffer(2, d.buffers[2]);
        sp.setIndexBuffer(d.index, 'uint32');
        sp.drawIndexed(d.count);
      }
      sp.end();
      this.shadowDirty = false;
    }
    if (this.avatars.some((h) => !h.unseen && Math.hypot(h.av.pos[0] - cam.eye[0], h.av.pos[2] - cam.eye[2]) < 30) && f[120]) {
      // the avatars' own shadow map: a box round them all, redrawn each frame
      let lo = [Infinity, 0, Infinity], hi = [-Infinity, 2.3, -Infinity];
      // only the avatars near the camera (a sharp map over a small box); far ones go without
      const near = this.avatars.filter((h) => !h.unseen && Math.hypot(h.av.pos[0] - cam.eye[0], h.av.pos[2] - cam.eye[2]) < 30);
      for (const h of near) { const p = h.av.pos; lo = [Math.min(lo[0], p[0] - 1.2), Math.min(lo[1], p[1]), Math.min(lo[2], p[2] - 1.2)]; hi = [Math.max(hi[0], p[0] + 1.2), Math.max(hi[1], p[1] + 2.3), Math.max(hi[2], p[2] + 1.2)]; }
      const lvp2 = this.#sunMatrix([lo, hi]);
      device.queue.writeBuffer(this.lightBuf2, 0, lvp2);
      f.set(lvp2, 124); f[140] = 1; f[141] = 1 / AVATAR_SHADOW;
      device.queue.writeBuffer(this.frameBuf, 124 * 4, f.subarray(124, 144));
      const ap = enc.beginRenderPass({ colorAttachments: [], depthStencilAttachment: { view: viewOf(this.avatarShadowTex), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' },
        ...(timing ? { timestampWrites: { querySet: this.querySet, beginningOfPassWriteIndex: 2, endOfPassWriteIndex: 3 } } : {}) });
      shadowTimed = true;
      ap.setPipeline(this.avatarShadowPipeline);
      ap.setBindGroup(0, this.lightBindGroup2);
      for (const h of near) {
        ap.setBindGroup(2, h.skinBG);
        h.buffers.forEach((b, i) => ap.setVertexBuffer(i, b));
        ap.setIndexBuffer(h.index, 'uint32');
        for (const d of h.draws) { if (d.a2c && h.hideCards) continue; ap.setBindGroup(1, d.bindGroup); ap.drawIndexed(d.count, 1, d.first); }   // hidden cards cast no shadow either (a dark streak down a bald scalp)
        if (h.acc) {   // glasses: the frame's shadow (the lenses cast none)
          h.acc.buffers.forEach((b, i) => ap.setVertexBuffer(i, b)); ap.setIndexBuffer(h.acc.index, 'uint32');
          for (const d of h.acc.draws) { if (d.lens) continue; ap.setBindGroup(1, d.bindGroup); ap.drawIndexed(d.count, 1, d.first); }
        }
        if (h.cloth && !h.cloth.hidden) {   // a simulated skirt (js/skirt.js)
          h.cloth.buffers.forEach((b, i) => ap.setVertexBuffer(i, b)); ap.setIndexBuffer(h.cloth.index, 'uint32');
          ap.setBindGroup(1, h.cloth.bindGroup); ap.drawIndexed(h.cloth.count);
        }
        if (h.hat) {
          h.hat.buffers.forEach((b, i) => ap.setVertexBuffer(i, b)); ap.setIndexBuffer(h.hat.index, 'uint32');
          ap.setBindGroup(1, h.hat.bindGroup); ap.drawIndexed(h.hat.count);
        }
      }
      ap.end();
    } else f[140] = 0;
    let skyNow = V.skyIdx;
    const sky = this.skyOn && !this.noSky && !opts.noSky;
    // a whole panorama (the castle's) covers the sky with its own sky and clouds: the clouds are not marched
    // under it, where they were never seen (Dave, 13 Dec: "For the clouds, can't we just use the wrap around image?")
    const skyHidden = f[144] > 1.5;
    if (sky && !skyHidden) {
      skyNow = V.skyIdx = 1 - V.skyIdx;
      const u = new ArrayBuffer(192), uf = new Float32Array(u), uw = new Uint32Array(u);
      if (V.prevVP) uf.set(V.prevVP, 0);
      // (each view its own count: with the self view's inset drawn too, a shared one stepped by 2 between
      // the main view's frames, so half its columns were never marched again: stripes; Dave, 5 Dec)
      V.skyFrame = ((V.skyFrame ?? 0) + 1) >>> 0;
      uw[40] = V.skyFrame; uw[41] = this.skyReuse; uw[42] = V.prevVP && this.skyReuse > 1 ? 1 : 0;
      device.queue.writeBuffer(this.skyPrevBuf, 0, u);
      const sp = enc.beginRenderPass({
        colorAttachments: [{ view: viewOf(V.skyTexes[skyNow]), loadOp: 'clear', clearValue: { r: 0, g: 0, b: 0, a: 1 }, storeOp: 'store' }],
        ...(timing ? { timestampWrites: { querySet: this.querySet, beginningOfPassWriteIndex: 0 } } : {})
      });
      sp.setPipeline(this.skyLowPipeline); sp.setBindGroup(0, this.frameBindGroup); sp.setBindGroup(1, V.skyPrevGroups[skyNow]); sp.draw(3); sp.end();
      V.prevVP = f.slice(0, 16);
    } else V.prevVP = null;
    // the depth is kept only for a frame that asks who is in sight (askSight, below): written out each time, it is some 8 MB a frame on an iPad (Dave, 1 Jan)
    const keep = V === this.main && this.sightAsk;
    const pass = enc.beginRenderPass({
      colorAttachments: [V.msaaTex ? {
        view: viewOf(V.msaaTex), resolveTarget: V.color(),
        clearValue: this.clearColor, loadOp: 'clear', storeOp: 'discard'
      } : { view: V.color(), clearValue: this.clearColor, loadOp: 'clear', storeOp: 'store' }],
      depthStencilAttachment: { view: viewOf(V.depthTex), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: keep ? 'store' : 'discard' },
      ...(timing ? { timestampWrites: sky && !skyHidden ? { querySet: this.querySet, endOfPassWriteIndex: 1 } : { querySet: this.querySet, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1 } } : {})
    });
    pass.setBindGroup(0, this.frameBindGroup);
    let current = null;
    // what is near first: most chips work out a surface's colour before something drawn later hides it. In the great hall 3.4 surfaces were worked
    // out for every pixel seen, the castle's outer walls the first of them, though none showed (Dave's Chromebook, 26 Dec; Apple's chips look
    // ahead, so it never showed on a Mac). Near: by its far side, so a room's walls come after what stands in the room, and before what is outside.
    // (by the nearest metre, else as listed: two faces in one place keep their order)
    const seen = this.draws.filter((d) => !(!this.visible[d.group] || this.skipParts?.has(d.part) || opts.skipParts?.has(d.part)
      || (V !== this.main && d.part === 'mirror')               // (mirror glass only in the main view: its image is a reflection made for that view's screen)
      || this.late(d) || skip(d)));                             // (blended: after everything else, below)
    if (!this.noSort) { for (const d of seen) d.reach = Math.round(Math.hypot(d.ball[0] - cam.eye[0], d.ball[1] - cam.eye[1], d.ball[2] - cam.eye[2]) + d.ball[3]); seen.sort((a, b) => a.reach - b.reach); }
    for (const d of seen) {
      if (stats) { stats.draws++; stats.tris += d.count / 3; }
      const p = P(this.formOf(d), d.kind);
      if (p !== current) { pass.setPipeline(p); current = p; }
      pass.setBindGroup(1, d.bindGroup);
      d.buffers.forEach((b, i) => pass.setVertexBuffer(i, b));
      pass.setIndexBuffer(d.index, 'uint32');
      pass.drawIndexed(d.count);
    }
    const body = P(this.noSolid ? 'avatar' : 'avatarSolid', 7);   // (skin and clothes: no holes; hair cards, lenses: P('avatarA2C'))
    for (const h of this.avatarsHidden ? [] : this.avatars) {
      if ((h.hideMain && V === this.main) || h.outOfView) continue;
      if (stats) stats.avatars++;
      pass.setBindGroup(2, h.skinBG);
      h.buffers.forEach((b, i) => pass.setVertexBuffer(i, b));
      pass.setIndexBuffer(h.index, 'uint32');
      for (const d of h.draws) {
        if (d.a2c && h.hideCards) continue;                  // strand hair in place of the hair cards (and lashes)
        if (d.sheer) continue;                               // (sheer garments: blended, below)
        pass.setPipeline(d.a2c ? P('avatarA2C', d.asScalp ? 7 : 10) : body);
        pass.setBindGroup(1, d.bindGroup);
        pass.drawIndexed(d.count, 1, d.first);
      }
      if (h.acc && Math.hypot(h.av.pos[0] - cam.eye[0], h.av.pos[2] - cam.eye[2]) < 30) {   // glasses (not beyond 30 m: under a pixel): frame, then lenses (alpha-to-coverage)
        h.acc.buffers.forEach((b, i) => pass.setVertexBuffer(i, b)); pass.setIndexBuffer(h.acc.index, 'uint32');
        for (const d of h.acc.draws) { pass.setPipeline(d.lens ? P('avatarA2C', 11) : h.acc.look.tortoise ? P('avatarSolid', 12) : body); pass.setBindGroup(1, d.bindGroup); pass.drawIndexed(d.count, 1, d.first); }
      }
      if (h.cloth && !h.cloth.hidden) {   // a simulated skirt (js/skirt.js): two-sided, plain lit colour
        h.cloth.buffers.forEach((b, i) => pass.setVertexBuffer(i, b)); pass.setIndexBuffer(h.cloth.index, 'uint32');
        pass.setPipeline(body); pass.setBindGroup(1, h.cloth.bindGroup); pass.drawIndexed(h.cloth.count);
      }
      if (h.hat) {
        h.hat.buffers.forEach((b, i) => pass.setVertexBuffer(i, b)); pass.setIndexBuffer(h.hat.index, 'uint32');
        pass.setPipeline(body); pass.setBindGroup(1, h.hat.bindGroup); pass.drawIndexed(h.hat.count);
      }
    }
    if (this.extras?.length) { for (const x of this.extras) x.draw(pass, V === this.main); pass.setBindGroup(0, this.frameBindGroup); }   // (their own group 0)
    if (sky) {
      pass.setPipeline(P('sky'));
      pass.setBindGroup(1, V.skyBindGroups[skyNow]);
      pass.draw(3);
    }
    for (const h of this.avatarsHidden ? [] : this.avatars) {   // sheer garments (the lady's veil): blended over all that
      if ((h.hideMain && V === this.main) || h.outOfView) continue;
      const sh = h.draws.filter((d) => d.sheer); if (!sh.length) continue;
      pass.setPipeline(P('avatarBlend', 7)); pass.setBindGroup(0, this.frameBindGroup); pass.setBindGroup(2, h.skinBG);
      h.buffers.forEach((b, i) => pass.setVertexBuffer(i, b)); pass.setIndexBuffer(h.index, 'uint32');
      for (const d of sh) { pass.setBindGroup(1, d.bindGroup); pass.drawIndexed(d.count, 1, d.first); }
    }
    for (const d of this.draws) {                          // see-through, blended (the hearths' smoke): last
      if (!this.late(d) || skip(d) || !this.visible[d.group] || this.skipParts?.has(d.part) || opts.skipParts?.has(d.part)) continue;
      pass.setPipeline(P('blend', d.kind)); pass.setBindGroup(0, this.frameBindGroup); pass.setBindGroup(1, d.bindGroup);
      d.buffers.forEach((b, i) => pass.setVertexBuffer(i, b));
      pass.setIndexBuffer(d.index, 'uint32');
      pass.drawIndexed(d.count);
    }
    for (const x of this.extras || []) x.drawLast?.(pass, V === this.main);   // (see-through too: js/portal.js)
    pass.end();
    const sight = keep ? this.#sightPass(enc, f, V) : null;
    if (timing) {
      enc.resolveQuerySet(this.querySet, 0, 6, this.queryBuf, 0);
      enc.copyBufferToBuffer(this.queryBuf, 0, this.queryRead, 0, 48);
    }
    device.queue.submit([enc.finish()]);
    sight?.();
    f[120] = shadowWas;
    if (timing) {
      this.queryBusy = true;
      this.queryRead.mapAsync(GPUMapMode.READ).then(() => {
        const t = new BigUint64Array(this.queryRead.getMappedRange());
        const ms = Number(t[1] - t[0]) / 1e6, shadow = shadowTimed ? Number(t[3] - t[2]) / 1e6 : 0;
        this.queryRead.unmap();
        if (ms > 0 && ms < 1000) {
          this.gpuMs = this.gpuMs === null ? ms : 0.9 * this.gpuMs + 0.1 * ms;
          // for the profiler: per-frame samples (main = sky + scene pass; avatar shadow pass)
          this.gpuAsk?.(ms + (shadow > 0 && shadow < 1000 ? shadow : 0)); this.gpuAsk = null;
          if (this.gpuSamples) this.gpuSamples.push({ main: ms, shadow: shadow > 0 && shadow < 1000 ? shadow : 0 });
        }
        this.queryBusy = false;
      }).catch(() => { this.queryBusy = false; });
    }
  }
}

// What a view leaves out (Dave, 22 Dec: "skipping interiors and anything out of view"): each draw's ball [x, y, z, r] in the
// world against the view's four side planes.
function boxOf(p) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < p.length; i += 3) for (let k = 0; k < 3; k++) { const v = p[i + k]; if (v < lo[k]) lo[k] = v; if (v > hi[k]) hi[k] = v; }
  return p.length ? [lo, hi] : [[0, 0, 0], [0, 0, 0]];
}
function ballOf([lo, hi], m) {
  const c = [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2), h = [0, 1, 2].map((k) => (hi[k] - lo[k]) / 2);
  const w = [0, 1, 2].map((r) => m[r] * c[0] + m[4 + r] * c[1] + m[8 + r] * c[2] + m[12 + r]);
  // (its box's half-sizes in the world, then the ball round that)
  const e = [0, 1, 2].map((r) => Math.abs(m[r]) * h[0] + Math.abs(m[4 + r]) * h[1] + Math.abs(m[8 + r]) * h[2]);
  return [...w, Math.hypot(...e), ...e];                   // (and the box's half-sizes: js/activity-preview.js)
}
/** Which shader a primitive needs: its kind of surface (D.flags.w), flames, embers and smoke apart from the walls (both kind 5). */
function kindOf(p) { return p.procId === 5 && [9, 10, 11].includes(p.params?.[0] | 0) ? '5f' : p.procId || 0; }
/** The shader for one kind of surface: what only the others do is taken out (js/shader-prune.js). */
function shaderOf(kind, solid, crisp = false) {
  let c = SHADER.replaceAll('D.flags.w', `${parseInt(kind, 10)}u`);
  if (kind === 5) c = c.replace(/\(?u32\(D\.params\.x\) == (9|10)u \|\| u32\(D\.params\.x\) == 10u\)/, 'false').replaceAll('u32(D.params.x) == 11u', 'false');
  // the same without any discard, for surfaces that never have a hole (solidDraw): a shader that may discard keeps the GPU from
  // passing over what something nearer hides, so rooms were shaded several layers deep (22 Dec)
  c = prune(c, ['vs', 'vsSkinned', 'fs']);
  // (one sample a pixel: a leaf's or a hair card's edge is there or not, with no samples to share it among)
  if (crisp && kind !== 6) c = c.replace('if (outA < 0.01) { discard; }', 'if (outA < 0.5) { discard; }');
  return solid ? c.replaceAll('discard;', '') : c;
}
/** Whether a primitive is drawn without any hole in it: no cut-out picture, flame, smoke, fringe or painting (the shader's discards). */
function solidDraw(p, m) {
  if (m.alphaCutoff > 0 || p.blend) return false;
  const kind = p.procId === 5 ? p.params?.[0] | 0 : 0;
  return !(kind === 9 || kind === 11 || kind & 64 || kind & 128);
}
const SIGHT = 1024;   // points askSight takes at once
export function sidePlanes(vp) {
  return [[0, 1], [0, -1], [1, 1], [1, -1]].map(([row, sg]) => {
    const q = [0, 1, 2, 3].map((c) => vp[c * 4 + 3] + sg * vp[c * 4 + row]), l = Math.hypot(q[0], q[1], q[2]) || 1;
    return q.map((v) => v / l);
  });
}
export const inPlanes = (P, x, y, z, r) => { for (const q of P) if (q[0] * x + q[1] * y + q[2] * z + q[3] < -r) return false; return true; };

function lookAtM(eye, target, up) {
  let zx = eye[0] - target[0], zy = eye[1] - target[1], zz = eye[2] - target[2];
  let l = Math.hypot(zx, zy, zz); zx /= l; zy /= l; zz /= l;
  let xx = up[1] * zz - up[2] * zy, xy = up[2] * zx - up[0] * zz, xz = up[0] * zy - up[1] * zx;
  l = Math.hypot(xx, xy, xz); xx /= l; xy /= l; xz /= l;
  const yx = zy * xz - zz * xy, yy = zz * xx - zx * xz, yz = zx * xy - zy * xx;
  return new Float32Array([xx, yx, zx, 0, xy, yy, zy, 0, xz, yz, zz, 0,
    -(xx * eye[0] + xy * eye[1] + xz * eye[2]), -(yx * eye[0] + yy * eye[1] + yz * eye[2]), -(zx * eye[0] + zy * eye[1] + zz * eye[2]), 1]);
}

function invert4(a) {
  const m = new Float32Array(16), inv = [];
  for (let i = 0; i < 16; i++) inv[i] = a[i];
  // Gauss-Jordan on a 4×4 (column-major in, column-major out)
  const M = [0, 1, 2, 3].map((r) => [0, 1, 2, 3].map((c) => inv[c * 4 + r]).concat([0, 1, 2, 3].map((c) => (c === r ? 1 : 0))));
  for (let c = 0; c < 4; c++) {
    let piv = c; for (let r = c + 1; r < 4; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    [M[c], M[piv]] = [M[piv], M[c]];
    const d = M[c][c] || 1e-12; for (let k = 0; k < 8; k++) M[c][k] /= d;
    for (let r = 0; r < 4; r++) if (r !== c) { const t = M[r][c]; for (let k = 0; k < 8; k++) M[r][k] -= t * M[c][k]; }
  }
  for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) m[c * 4 + r] = M[r][4 + c];
  return m;
}

function mul(a, b) {
  const r = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let i = 0; i < 4; i++) {
    r[c * 4 + i] = a[i] * b[c * 4] + a[4 + i] * b[c * 4 + 1] + a[8 + i] * b[c * 4 + 2] + a[12 + i] * b[c * 4 + 3];
  }
  return r;
}

/** Inverse transpose of the upper 3×3, as a mat4. */
function normalMatrix(m) {
  const a = m[0], b = m[4], c = m[8], d = m[1], e = m[5], f = m[9], g = m[2], h = m[6], i = m[10];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C || 1;
  // (M^-1)^T = cofactor matrix / det; element (row, col) goes to col*4 + row
  const r = new Float32Array(16);
  r[0] = A / det; r[4] = B / det; r[8] = C / det;
  r[1] = -(b * i - c * h) / det; r[5] = (a * i - c * g) / det; r[9] = -(a * h - b * g) / det;
  r[2] = (b * f - c * e) / det; r[6] = -(a * f - c * d) / det; r[10] = (a * e - b * d) / det;
  r[15] = 1;
  return r;
}
