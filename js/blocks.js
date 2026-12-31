/**
 * Pictures as blocks that both kinds of graphics chip can use (Dave, 31 Dec: "Yes, try it with the face as its own texture"): a trial.
 *
 * ASTC (Apple's chips, phones) and BC7 (PCs) both take 16 bytes for each 4 x 4 pixels, and each has a kind of block that says the same thing: two
 * colours and, for each pixel, how far it is from the one to the other. Files made here hold only the ASTC of that kind, so a chip that reads ASTC gets
 * them as they are, and for one that reads BC7 a compute shader writes each block again (TO_BC7) with nothing searched for and no picture unpacked.
 *   opaque:       RGB,  16 steps from the one colour to the other
 *   see-through:  RGBA,  8 steps
 * The ends are kept in 192 steps, which is what fits. A figure's skin mask is kept the other way round (1 = not skin), so that clothes are opaque and have
 * the 16 steps: `turned`.
 *
 * A file: 'SBLK', width and height (u16), sizes (u8), flags (u8: 1 turned), 6 bytes to spare, then every size's blocks from 1 x 1 to the largest: with a
 * quarter of a file the picture can be shown at half its size, and the rest goes to the chip row by row as it comes, never all in the page (fetchBlocks; Dave,
 * 31 Dec: "Yes, add it"; most: only the sizes up to this one). Beside each is a .br, the same packed with Brotli, which the server sends and the browser unpacks (tools/pack-brotli.mjs).
 */
export const ASTC = 'texture-compression-astc', BC = 'texture-compression-bc';
const HEAD = 16;

// ---- numbers in 192 steps, as ASTC keeps them: six bits and a third of a byte's worth (0, 1 or 2), five of those together in eight bits
const UNQ = new Uint8Array(192), NEAR = new Uint8Array(256), SHOWN = new Uint8Array(256);
for (let q = 0; q < 192; q++) {
  const t = q >> 6, m = q & 63, a = m & 1 ? 511 : 0, f = m >> 5 & 1, B = (m >> 1 & 31) << 4 | f, T = (t * 5 + B) ^ a;
  UNQ[q] = (a & 128) | (T >> 2);
}
for (let v = 0; v < 256; v++) { let b = 1e9; for (let q = 0; q < 192; q++) { const e = Math.abs(UNQ[q] - v); if (e < b) { b = e; NEAR[v] = q; } } SHOWN[v] = UNQ[NEAR[v]]; }
/** Eight bits -> five numbers 0..2. */
export function trits(T) {
  let C, t0, t1, t2, t3, t4;
  if ((T >> 2 & 7) === 7) { C = (T >> 5 & 7) << 2 | (T & 3); t4 = t3 = 2; } else { C = T & 31; if ((T >> 5 & 3) === 3) { t4 = 2; t3 = T >> 7; } else { t4 = T >> 7; t3 = T >> 5 & 3; } }
  if ((C & 3) === 3) { t2 = 2; t1 = C >> 4; t0 = (C >> 3 & 1) << 1 | (C >> 2 & 1 & ~(C >> 3)); } else if ((C >> 2 & 3) === 3) { t2 = 2; t1 = 2; t0 = C & 3; } else { t2 = C >> 4; t1 = C >> 2 & 3; t0 = (C >> 1 & 1) << 1 | (C & 1 & ~(C >> 1)); }
  return [t0, t1, t2, t3, t4];
}
const TOGETHER = new Int16Array(243).fill(-1);
for (let T = 0; T < 256; T++) { const t = trits(T), k = t[0] + 3 * (t[1] + 3 * (t[2] + 3 * (t[3] + 3 * t[4]))); if (TOGETHER[k] < 0) TOGETHER[k] = T; }
const W16 = Array.from({ length: 16 }, (_, v) => { const w = v << 2 | v >> 2; return w > 32 ? w + 1 : w; }), W8 = Array.from({ length: 8 }, (_, v) => { const w = v << 3 | v; return w > 32 ? w + 1 : w; });

const put = (out, o, at, n, v) => { for (let k = 0; k < n; k++) if (v >> k & 1) out[o + (at + k >> 3)] |= 1 << (at + k & 7); };
const get = (b, o, at, n) => { let v = 0; for (let k = 0; k < n; k++) v |= (b[o + (at + k >> 3)] >> (at + k & 7) & 1) << k; return v; };

/** ends: 6 or 8 numbers in 192 steps (r0 r1 g0 g1 b0 b1 [a0 a1]); steps: 16 of 0..15, or of 0..7 with an alpha. */
function write(out, o, ends, steps) {
  const alpha = ends.length === 8, bits = alpha ? 3 : 4;
  put(out, o, 0, 11, alpha ? 0x53 : 0x242); put(out, o, 13, 4, alpha ? 12 : 8);
  let at = 17;
  for (let i = 0; i < ends.length; i += 5) {
    let k = 0; for (let j = 4; j >= 0; j--) k = 3 * k + ((ends[i + j] ?? 0) >> 6);
    const T = TOGETHER[k], n = Math.min(5, ends.length - i), part = [[0, 2], [2, 2], [4, 1], [5, 2], [7, 1]];
    for (let j = 0; j < n; j++) { put(out, o, at, 6, ends[i + j] & 63); at += 6; put(out, o, at, part[j][1], T >> part[j][0]); at += part[j][1]; }
  }
  for (let i = 0; i < 16; i++) for (let k = 0; k < bits; k++) if (steps[i] >> k & 1) { const b = 127 - (i * bits + k); out[o + (b >> 3)] |= 1 << (b & 7); }
}
/** One of our blocks read again: { alpha, ends (0..255), steps }. (For the tests; the shader does the same.) */
export function read(b, o = 0) {
  const alpha = get(b, o, 13, 4) === 12, n = alpha ? 8 : 6, bits = alpha ? 3 : 4, ends = [], part = [[0, 2], [2, 2], [4, 1], [5, 2], [7, 1]]; let at = 17;
  for (let i = 0; i < n; i += 5) { const m = []; let T = 0; for (let j = 0; j < Math.min(5, n - i); j++) { m.push(get(b, o, at, 6)); at += 6; T |= get(b, o, at, part[j][1]) << part[j][0]; at += part[j][1]; } const t = trits(T); m.forEach((x, j) => ends.push(UNQ[t[j] << 6 | x])); }
  const steps = Array.from({ length: 16 }, (_, i) => { let v = 0; for (let k = 0; k < bits; k++) { const q = 127 - (i * bits + k); v |= (b[o + (q >> 3)] >> (q & 7) & 1) << k; } return v; });
  return { alpha, ends, steps };
}
/** ... and its 16 pixels as a chip shows them. */
export function unpack(b, o = 0) {
  const { alpha, ends, steps } = read(b, o), out = new Uint8Array(64);
  for (let i = 0; i < 16; i++) { const w = (alpha ? W8 : W16)[steps[i]]; for (let c = 0; c < 4; c++) out[4 * i + c] = c === 3 && !alpha ? 255 : ((ends[2 * c] * 257 * (64 - w) + ends[2 * c + 1] * 257 * w + 32) >> 6) >> 8; }
  return out;
}

const P = new Float64Array(64), E0 = new Float64Array(4), E1 = new Float64Array(4), Q = new Int32Array(8), S = new Uint8Array(16), BQ = new Int32Array(8), BS = new Uint8Array(16);
/** Sixteen pixels (in P) as a block. Colours as they are stored, which is about how the eye judges them. */
function pack(out, o) {
  let clear = false; for (let i = 0; i < 16; i++) if (P[4 * i + 3] < 251) clear = true;
  const n = clear ? 4 : 3, W = clear ? W8 : W16, top = W.length - 1, m = [0, 0, 0, 0];
  for (let i = 0; i < 16; i++) for (let c = 0; c < n; c++) m[c] += P[4 * i + c] / 16;
  // the direction in which the colours differ most
  const C = new Float64Array(16); for (let i = 0; i < 16; i++) for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) C[4 * a + b] += (P[4 * i + a] - m[a]) * (P[4 * i + b] - m[b]);
  let v = [C[0] + 1e-3, C[5] + 1e-3, C[10] + 1e-3, n > 3 ? C[15] : 0]; { let big = 0; for (let a = 1; a < n; a++) if (C[5 * a] > C[5 * big]) big = a; for (let a = 0; a < n; a++) v[a] = C[4 * big + a] + 1e-6; }
  for (let k = 0; k < 8; k++) { const u = [0, 0, 0, 0]; for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) u[a] += C[4 * a + b] * v[b]; const l = Math.hypot(...u); if (l < 1e-9) break; v = u.map((x) => x / l); }
  { const l = Math.hypot(...v) || 1; v = v.map((x) => x / l); }
  let lo = 1e9, hi = -1e9; for (let i = 0; i < 16; i++) { let t = 0; for (let c = 0; c < n; c++) t += (P[4 * i + c] - m[c]) * v[c]; lo = Math.min(lo, t); hi = Math.max(hi, t); }
  for (let c = 0; c < n; c++) { E0[c] = m[c] + lo * v[c]; E1[c] = m[c] + hi * v[c]; }
  let best = Infinity;
  for (let round = 0; round < 4; round++) {
    const a = [0, 0, 0, 0], d = [0, 0, 0, 0]; let len = 0;
    for (let c = 0; c < n; c++) { const x = Math.max(0, Math.min(255, Math.round(E0[c]))), y = Math.max(0, Math.min(255, Math.round(E1[c]))); Q[2 * c] = NEAR[x]; Q[2 * c + 1] = NEAR[y]; a[c] = SHOWN[x]; d[c] = SHOWN[y] - a[c]; len += d[c] * d[c]; }
    let err = 0;
    for (let i = 0; i < 16; i++) {
      let t = 0; for (let c = 0; c < n; c++) t += (P[4 * i + c] - a[c]) * d[c];
      const s0 = len ? Math.max(0, Math.min(top, Math.round(t / len * top))) : 0; let e = Infinity;
      for (let s = Math.max(0, s0 - 1); s <= Math.min(top, s0 + 1); s++) { let q = 0; for (let c = 0; c < n; c++) { const z = a[c] + d[c] * W[s] / 64 - P[4 * i + c]; q += z * z; } if (q < e) { e = q; S[i] = s; } }
      err += e;
    }
    if (err < best) { best = err; BQ.set(Q); BS.set(S); } else if (round) break;
    // the two ends that would suit these steps best
    let aa = 0, ab = 0, bb = 0; const ax = [0, 0, 0, 0], bx = [0, 0, 0, 0];
    for (let i = 0; i < 16; i++) { const w = W[S[i]] / 64, u = 1 - w; aa += u * u; ab += u * w; bb += w * w; for (let c = 0; c < n; c++) { ax[c] += u * P[4 * i + c]; bx[c] += w * P[4 * i + c]; } }
    const det = aa * bb - ab * ab; if (Math.abs(det) < 1e-6) break;
    for (let c = 0; c < n; c++) { E0[c] = (ax[c] * bb - bx[c] * ab) / det; E1[c] = (bx[c] * aa - ax[c] * ab) / det; }
  }
  // (ASTC reads the ends otherwise where the first is the lighter: they are put the right way round)
  let s0 = 0, s1 = 0; for (let c = 0; c < 3; c++) { s0 += UNQ[BQ[2 * c]]; s1 += UNQ[BQ[2 * c + 1]]; }
  const swap = s1 < s0, ends = []; for (let c = 0; c < n; c++) ends.push(BQ[2 * c + (swap ? 1 : 0)], BQ[2 * c + (swap ? 0 : 1)]);
  write(out, o, ends, swap ? BS.map((x) => top - x) : BS);
}

const LIN = Float32Array.from({ length: 256 }, (_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const enc = (x) => 255 * (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055);
const size = (w, h) => Math.ceil(w / 4) * Math.ceil(h / 4) * 16;
/** A whole picture { width, height, data: RGBA } as a file's bytes, its smaller copies averaged in light as the renderer's are. */
export function packPicture({ width: w, height: h, data }, { turned = false } = {}) {
  if (w % 4 || h % 4) throw new Error(`${w} x ${h}: not whole blocks`);
  const levels = Math.floor(Math.log2(Math.max(w, h))) + 1; let total = HEAD; for (let k = 0; k < levels; k++) total += size(Math.max(1, w >> k), Math.max(1, h >> k));
  const out = new Uint8Array(total), dv = new DataView(out.buffer); out.set([0x53, 0x42, 0x4c, 0x4b]); dv.setUint16(4, w, true); dv.setUint16(6, h, true); out[8] = levels; out[9] = turned ? 1 : 0;
  let L = new Float32Array(4 * w * h), end = total;
  for (let i = 0; i < L.length; i += 4) { L[i] = LIN[data[i]]; L[i + 1] = LIN[data[i + 1]]; L[i + 2] = LIN[data[i + 2]]; L[i + 3] = turned ? 255 - data[i + 3] : data[i + 3]; }
  for (let k = 0; k < levels; k++) {
    let at = end -= size(w, h);
    const T = new Float32Array(L.length); for (let i = 0; i < L.length; i += 4) { T[i] = enc(L[i]); T[i + 1] = enc(L[i + 1]); T[i + 2] = enc(L[i + 2]); T[i + 3] = L[i + 3]; }
    for (let y = 0; y < h; y += 4) for (let x = 0; x < w; x += 4) {
      for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) { const o = 4 * (Math.min(h - 1, y + j) * w + Math.min(w - 1, x + i)); for (let c = 0; c < 4; c++) P[4 * (4 * j + i) + c] = T[o + c]; }
      pack(out, at); at += 16;
    }
    if (k === levels - 1) break;
    const a = Math.max(1, w >> 1), b = Math.max(1, h >> 1), N = new Float32Array(4 * a * b), dx = w > 1 ? 1 : 0, dy = h > 1 ? 1 : 0;
    for (let y = 0; y < b; y++) for (let x = 0; x < a; x++) for (let c = 0; c < 4; c++) { const o = (X, Y) => L[4 * (Y * w + X) + c], X = dx ? 2 * x : x, Y = dy ? 2 * y : y; N[4 * (y * a + x) + c] = (o(X, Y) + o(X + dx, Y) + o(X, Y + dy) + o(X + dx, Y + dy)) / 4; }
    L = N; w = a; h = b;
  }
  return out;
}

/** Stands where an ImageBitmap would, as Packed does (js/packed.js). levels: the largest first; one whose data is null is still to come (finish). */
export class Blocks {
  /** bytes: a whole file, or its start as far as the second largest size (then `finish` is needed). */
  constructor(bytes, most = Infinity) {
    const { width, height, turned, sizes, total } = plan(bytes, most); Object.assign(this, { width, height, turned });
    this.levels = sizes.map(({ w, h, at, n }) => ({ w, h, data: at + n <= bytes.length ? bytes.subarray(at, at + n) : null }));
    if (bytes.length !== total && (this.levels.slice(1).some((l) => !l.data) || bytes.length > total)) throw new Error(`blocks: ${bytes.length} bytes, not ${total}`);
    /** Gets the largest size: put(first row of blocks, how many, bytes) for each few rows as they come. */
    this.finish = null;
  }
  close() { this.levels = []; }
}
/** What a file holds, from its first 16 bytes. */
function plan(b, most = Infinity) {
  if (b[0] !== 0x53 || b[1] !== 0x42 || b[2] !== 0x4c || b[3] !== 0x4b) throw new Error('not a file of blocks');
  const dv = new DataView(b.buffer, b.byteOffset), width = dv.getUint16(4, true), height = dv.getUint16(6, true), sizes = []; let total = HEAD;
  for (let k = 0; k < b[8]; k++) { const w = Math.max(1, width >> k), h = Math.max(1, height >> k), n = size(w, h); sizes.push({ w, h, n }); total += n; }
  let at = total; for (const s of sizes) s.at = at -= s.n;
  while (sizes.length > 1 && Math.max(sizes[0].w, sizes[0].h) > most) total -= sizes.shift().n;   // (only as large as is wanted)
  return { width: sizes[0].w, height: sizes[0].h, turned: !!(b[9] & 1), sizes, total };
}
const ROWS = 32;   // (rows of blocks sent on together)
/** A file of blocks, as soon as all but its largest size is here; the rest is left waiting on the line until a texture asks for it (finish), and asked for afresh by another. */
export async function fetchBlocks(url, { most = Infinity } = {}) {
  const open = async () => {
    const r = await fetch(url); if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    const from = r.body.getReader(); let kept = [], n = 0;
    /** Exactly this many bytes. */
    const take = async (want) => {
      while (n < want) { const { done, value } = await from.read(); if (done) throw new Error(`${url}: cut short`); kept.push(value); n += value.length; }
      const out = new Uint8Array(want); let at = 0;
      while (at < want) { const c = kept[0], k = Math.min(c.length, want - at); out.set(c.subarray(0, k), at); at += k; if (k === c.length) kept.shift(); else kept[0] = c.subarray(k); }
      n -= want; return out;
    };
    take.enough = () => { from.cancel().catch(() => {}); }; return take;
  };
  let take = await open(); const head = await take(HEAD), { sizes, total } = plan(head, most), cut = most < Infinity && Math.max(new DataView(head.buffer).getUint16(4, true), new DataView(head.buffer).getUint16(6, true)) > most, first = !cut && sizes.length > 1 ? sizes[0].at : total, start = new Uint8Array(first);
  start.set(head); start.set(await take(first - HEAD), HEAD); const q = new Blocks(start, most); if (first === total) { if (cut) take.enough(); return q; }   // (most: no size larger than this, the rest not waited for)
  // (not asked for soon: read all the same, or the pages' few lines to a server could all be waiting on each other)
  let held = null; const soon = setTimeout(() => { held = take(sizes[0].n); take = null; held.catch(() => {}); }, 300);
  q.finish = async (put) => {
    clearTimeout(soon); let get = take; take = null;
    if (held) { const all = await held, was = { at: 0 }; held = null; get = async (n) => all.subarray(was.at, was.at += n); }
    if (!get) { get = await open(); await get(first); }
    const across = 16 * Math.ceil(sizes[0].w / 4), down = Math.ceil(sizes[0].h / 4);
    for (let y = 0; y < down; y += ROWS) { const rows = Math.min(ROWS, down - y); put(y, rows, await get(rows * across)); }
  };
  return q;
}

/** Our blocks -> BC7's (its mode 6: RGBA ends of 7 bits and one more shared, 16 steps). */
export const TO_BC7 = /* wgsl */`
struct Size { across: u32, down: u32, row: u32, spare: u32 };   // row: u32s from one row of blocks to the next, as the copy wants them
@group(0) @binding(0) var<uniform> Z: Size;
@group(0) @binding(1) var<storage, read> src: array<vec4u>;
@group(0) @binding(2) var<storage, read_write> dst: array<u32>;
var<private> B: vec4u;
var<private> O: vec4u;
fn bits(at: u32, n: u32) -> u32 { let k = at >> 5u; let s = at & 31u; var v = B[k] >> s; if (s + n > 32u) { v |= B[k + 1u] << (32u - s); } return v & ((1u << n) - 1u); }
fn put(at: u32, n: u32, v: u32) { let k = at >> 5u; let s = at & 31u; O[k] |= v << s; if (s + n > 32u) { O[k + 1u] |= v >> (32u - s); } }
fn trit(T: u32, i: u32) -> u32 {
  var C: u32; var t3: u32; var t4: u32;
  if (((T >> 2u) & 7u) == 7u) { C = (((T >> 5u) & 7u) << 2u) | (T & 3u); t3 = 2u; t4 = 2u; }
  else { C = T & 31u; if (((T >> 5u) & 3u) == 3u) { t4 = 2u; t3 = T >> 7u; } else { t4 = T >> 7u; t3 = (T >> 5u) & 3u; } }
  if (i == 3u) { return t3; } if (i == 4u) { return t4; }
  let c3 = (C >> 3u) & 1u; let c1 = (C >> 1u) & 1u;
  var t: vec3u;
  if ((C & 3u) == 3u) { t = vec3u((c3 << 1u) | ((C >> 2u) & 1u & ~c3), C >> 4u, 2u); }
  else if (((C >> 2u) & 3u) == 3u) { t = vec3u(C & 3u, 2u, 2u); }
  else { t = vec3u((c1 << 1u) | (C & 1u & ~c1), (C >> 2u) & 3u, C >> 4u); }
  return t[i];
}
fn whole(t: u32, m: u32) -> u32 { let a = select(0u, 511u, (m & 1u) == 1u); let T = (t * 5u + ((((m >> 1u) & 31u) << 4u) | (m >> 5u))) ^ a; return (a & 128u) | (T >> 2u); }
@compute @workgroup_size(8, 8) fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= Z.across || id.y >= Z.down) { return; }
  B = src[id.y * Z.across + id.x]; O = vec4u(0u);
  let clear = bits(13u, 4u) == 12u;
  // the ends: five numbers to 38 bits, their thirds shared out among them (2, 2, 1, 2 and 1 bits)
  var e: array<u32, 8>; e[6] = 255u; e[7] = 255u;
  var m: array<u32, 8>; var T0 = 0u; var T1 = 0u;
  m[0] = bits(17u, 6u); m[1] = bits(25u, 6u); m[2] = bits(33u, 6u); m[3] = bits(40u, 6u); m[4] = bits(48u, 6u); m[5] = bits(55u, 6u);
  T0 = bits(23u, 2u) | (bits(31u, 2u) << 2u) | (bits(39u, 1u) << 4u) | (bits(46u, 2u) << 5u) | (bits(54u, 1u) << 7u); T1 = bits(61u, 2u);
  if (clear) { m[6] = bits(63u, 6u); m[7] = bits(71u, 6u); T1 |= (bits(69u, 2u) << 2u) | (bits(77u, 1u) << 4u); }
  for (var i = 0u; i < select(6u, 8u, clear); i++) { e[i] = whole(trit(select(T1, T0, i < 5u), i % 5u), m[i]); }
  // the steps, which ASTC keeps back to front from the other end
  let r = vec4u(reverseBits(B.w), reverseBits(B.z), reverseBits(B.y), reverseBits(B.x));
  var s: array<u32, 16>; let to16 = array<u32, 8>(0u, 2u, 4u, 6u, 9u, 11u, 13u, 15u);
  if (clear) { B = r; for (var i = 0u; i < 16u; i++) { s[i] = to16[bits(3u * i, 3u)]; } }
  else { for (var i = 0u; i < 16u; i++) { s[i] = (r[i >> 3u] >> (4u * (i & 7u))) & 15u; } }
  // BC7 leaves out the first pixel's highest bit, which must be 0
  if (s[0] > 7u) { for (var i = 0u; i < 16u; i++) { s[i] = 15u - s[i]; } for (var c = 0u; c < 8u; c += 2u) { let x = e[c]; e[c] = e[c + 1u]; e[c + 1u] = x; } }
  put(6u, 1u, 1u);
  for (var k = 0u; k < 2u; k++) {
    let odd = (e[k] & 1u) + (e[2u + k] & 1u) + (e[4u + k] & 1u) + (e[6u + k] & 1u);
    let p = select(select(0u, 1u, odd > 2u), 1u, !clear || e[6u + k] == 255u) * select(1u, 0u, clear && e[6u + k] == 0u);
    // (an opaque block's ends must be odd: an even one goes down at the one end and up at the other, or all would come out a shade lighter)
    let down = select(0u, 1u, k == 0u && !clear);
    for (var c = 0u; c < 4u; c++) { let v = e[2u * c + k]; put(7u + 14u * c + 7u * k, 7u, (v >> 1u) - select(0u, down, (v & 1u) == 0u && v > 0u)); }
    put(63u + k, 1u, p);
  }
  put(65u, 3u, s[0]); for (var i = 1u; i < 16u; i++) { put(64u + 4u * i, 4u, s[i]); }
  let o = id.y * Z.row + 4u * id.x; dst[o] = O.x; dst[o + 1u] = O.y; dst[o + 2u] = O.z; dst[o + 3u] = O.w;
}`;

const pipes = new WeakMap();
/** Rows of blocks into a texture: as they are, or through the shader. */
function send(device, tex, bc, l, mipLevel, y, rows, data) {
  const a = Math.ceil(l.w / 4), at = { texture: tex, mipLevel, origin: [0, 4 * y, 0] }, area = [4 * a, 4 * rows];
  if (!bc) { device.queue.writeTexture(at, data, { bytesPerRow: 16 * a, rowsPerImage: rows }, area); return; }
  if (!pipes.has(device)) pipes.set(device, device.createComputePipeline({ layout: 'auto', compute: { module: device.createShaderModule({ code: TO_BC7 }), entryPoint: 'main' } }));
  const pipe = pipes.get(device), enc = device.createCommandEncoder(), buffer = (size, usage) => device.createBuffer({ size, usage }), row = Math.ceil(16 * a / 256) * 256;   // (a copy from a buffer wants its rows 256 bytes apart: 16 blocks)
  const all = [buffer(16, GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST), buffer(data.length, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST), buffer(row * rows, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC)];
  device.queue.writeBuffer(all[0], 0, new Uint32Array([a, rows, row / 4, 0])); device.queue.writeBuffer(all[1], 0, data);
  const pass = enc.beginComputePass(); pass.setPipeline(pipe); pass.setBindGroup(0, device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: all.map((b, binding) => ({ binding, resource: { buffer: b } })) }));
  pass.dispatchWorkgroups(Math.ceil(a / 8), Math.ceil(rows / 8)); pass.end();
  enc.copyBufferToTexture({ buffer: all[2], bytesPerRow: row, rowsPerImage: rows }, at, area);
  device.queue.submit([enc.finish()]); for (const b of all) b.destroy();   // (freed once the chip is done with them)
}
/**
 * A picture of blocks as a texture: ASTC as it is, or BC7 by the shader (want: 'bc' to try that where both can be read). null: the chip reads neither.
 * While its largest size is still coming, `from` is 1: look at it with blocksView, and again when `whole` (a Promise: true, or false if it never came) says so.
 */
export function blocksTexture(device, q, srgb = true, want = null) {
  const bc = device.features.has(BC) && (want === 'bc' || !device.features.has(ASTC)); if (!bc && !device.features.has(ASTC)) return null;
  const tex = device.createTexture({ size: [q.width, q.height], format: (bc ? 'bc7-rgba-unorm' : 'astc-4x4-unorm') + (srgb ? '-srgb' : ''), mipLevelCount: q.levels.length, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  q.levels.forEach((l, k) => { if (l.data) send(device, tex, bc, l, k, 0, Math.ceil(l.h / 4), l.data); });
  tex.from = q.levels[0].data ? 0 : 1; tex.whole = null; if (!tex.from) return tex;
  let gone = false; const largest = q.levels[0], destroy = tex.destroy.bind(tex); tex.destroy = () => { gone = true; destroy(); };
  const put = (y, rows, data) => { if (gone) throw new Error('not wanted any more'); send(device, tex, bc, largest, 0, y, rows, data); };
  // (once more if the line broke; after that it stays at half its size)
  tex.whole = q.finish(put).catch((e) => { if (gone) throw e; return q.finish(put); }).then(() => { tex.from = 0; return !gone; }, (e) => { if (!gone) console.warn('blocks:', e.message); return false; });
  return tex;
}
/** What there is of a texture so far. */
export const blocksView = (tex) => tex.createView({ baseMipLevel: tex.from ?? 0 });
