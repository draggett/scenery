// Stage H0/H1: hair. With physics (H1, js/hair-sim.js) the guides are simulated in world space each frame. A style is groomed onto the fitted GNM head as guide
// strands (CPU), and many render strands are blended from the guides on the GPU (camera-facing tapered
// ribbons, Kajiya-Kay shading), all following the head joint. The scalp under the hair is tinted in
// the hair colour (the "drape", in js/head-gpu.js) so far fewer strands are needed.
//
//   const hair = new Hair(renderer); renderer.hair = hair;
//   hair.setStyle(head, identity, STYLES.long)          // regroom when the style or the identity changes
//
// Guides: roots by farthest-point sampling over the scalp (so any prefix is an even spread: the level
// of detail of PLAN stage H), grown from the root along the style's combing direction, bent toward
// gravity step by step, and pushed out of the head surface (nearest skin vertex, along its normal) and
// out of a box in front of the face. Render strands: roots spread over the scalp by area, each a
// blend of its three nearest guides on the same side of the parting, plus its own root offset fading
// toward the tip. H1 replaces the rest guides by simulated ones (same buffer).

import { HairSim, resolve, buildSDF, rootInside, sampleSDF } from './hair-sim.js';

// Copied from ../head/js/hair.js (the full-body demo, 3 Dec) for the scene player's strand hair (PLAN.md
// stage H). Changes: the head is a Rocketbox head presented as ../head's GNM head by js/hair-head.js (its
// shape in a GNM-like frame, `head.S`, in place of GNM's identity shape; vertex groups and joints made
// from the Rocketbox mesh); the renderer is a small host per avatar (js/hair-head.js) in place of
// ../head's head renderer; the shoulders' collider follows the avatar's torso.
/** Shape of the head: the adapter's (js/hair-head.js) positions. */
const identityShape = (head) => head.S;
/** Per-vertex normals (area-weighted), as ../head/js/texture-bake.js vertexNormals. */
function vertexNormals(S, tri, V) {
  const N = new Float32Array(3 * V);
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t], b = tri[t + 1], c = tri[t + 2];
    const e1 = [S[3 * b] - S[3 * a], S[3 * b + 1] - S[3 * a + 1], S[3 * b + 2] - S[3 * a + 2]], e2 = [S[3 * c] - S[3 * a], S[3 * c + 1] - S[3 * a + 1], S[3 * c + 2] - S[3 * a + 2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    for (const v of [a, b, c]) { N[3 * v] += n[0]; N[3 * v + 1] += n[1]; N[3 * v + 2] += n[2]; }
  }
  for (let v = 0; v < V; v++) { const l = Math.hypot(N[3 * v], N[3 * v + 1], N[3 * v + 2]) || 1; N[3 * v] /= l; N[3 * v + 1] /= l; N[3 * v + 2] /= l; }
  return N;
}

// a fixed palette (linear rgb; Dave, 28 Nov: blond, brunette, black, ginger, grey; 29 Nov: light brown)
export const HAIR_COLOURS = [
  ['blond', [0.55, 0.42, 0.24]], ['light brown', [0.22, 0.13, 0.065]], ['brunette', [0.07, 0.04, 0.02]], ['black', [0.012, 0.010, 0.009]],
  ['ginger', [0.45, 0.16, 0.05]], ['grey', [0.42, 0.40, 0.36]],
];

const sstep = (a, b, x) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
const top = (p) => sstep(0.31, 0.35, p[1]), front = (p) => sstep(0.02, 0.07, p[2]);
const burn = (p) => (1 - top(p)) * sstep(-0.004, 0.016, p[2]);   // a sideburn or temple, in front of the ear

// the parting runs from the forehead back to the crown; behind it (z < PART_END_Z in GNM's frame) the hair
// falls without one (30 Nov, Dave: a gap down the back of the head at the nape)
export const PART_END_Z = -0.025;

// L1: hair level-of-detail settings: frac of the strands drawn (they are in random order), width multiplier,
// render points per guide segment (null: the style's), guide segments per render segment, the share of the
// style's root widening kept, and a minimum width on screen in pixels (opaque). Tuned 29 Nov against near
// rendered 8 x larger and averaged down (long hair, 4 x 4 block difference, 0-255): a minimum width of 1 px
// takes near from 11.8 to 4.3 at 150 px and from 27.8 to 4.3 at 60 px (thinner strands let the background
// through); mid 3.3 at 150 px; far 3.5 at 60 px. Every other guide point (far's stride 2) costs nothing at far sizes. Wider strands without the minimum were worse, and fading
// the widened strands (alpha to coverage) kept the gaps.
export const HAIR_LOD = {
  near: { frac: 1, width: 1, sub: null, stride: 1, root: 1, minPx: 1 },
  mid: { frac: 0.35, width: 1, sub: null, stride: 1, root: 1, minPx: 1.5 },   // the style's sub: curls at sub 1 were 5.1, at the style's 4, 3.7
  far: { frac: 0.1, width: 1, sub: 1, stride: 2, root: 1, minPx: 2 },
  // L3, for low-power devices (Dave, 30 Nov): far's strands without physics (the guides follow the head as groomed).
  // 3% of the strands drawn 6x wider was tried first: about as fast as far on the M2, but 2 fps against far's 60
  // on an old Samsung tablet (the soft edges' alpha-to-coverage on wide strips is the suspect)
  low: { frac: 0.1, width: 1, sub: 1, stride: 2, root: 1, minPx: 2, physics: false },
};
globalThis.__HAIR_LOD = HAIR_LOD;   // for tuning from the console (then hair.applyLod())

export const STYLES = {
  long: { label: 'straight, shoulder length', thick: { root: 3, len: 0.35, mid: 1.25 }, length: 0.30, guides: 256, ratio: 24, points: 16, droop: 0.32, volume: 0.006, width: 0.00055, jitter: 0.012, colour: [0.47, 0.41, 0.31] },
  bob: { label: 'bob, chin length', thick: { root: 3, len: 0.4, mid: 1.25 }, length: 0.15, guides: 256, ratio: 24, points: 14, droop: 0.24, volume: 0.005, width: 0.0005, jitter: 0.006, colour: [0.06, 0.035, 0.02] },
  crop: { label: 'short crop', thick: { root: 1.8, len: 0.6, mid: 1.1 }, length: 0.025, guides: 256, ratio: 32, points: 6, droop: 0.05, volume: 0.002, width: 0.0004, jitter: 0.001, colour: [0.02, 0.015, 0.012], sim: { stiffRoot: 0.6, stiffTip: 0.3 } },
  // men's styles (Dave, 28 Nov). Lengths and combing vary over the head: `top` rises from 0 at the
  // temples (y 0.31 m in GNM's frame) to 1 on the crown (0.35); `front` from 0 at the ears to 1 at the
  // forehead (z 0.02 -> 0.07)
  business: { label: 'business, side parting', gel: 0.8, hug: true, thick: { root: 2.2, len: 0.5, mid: 1.15 }, partX: 0.025, guides: 256, ratio: 28, points: 7, droop: 0.03, volume: 0.003, width: 0.00045, jitter: 0.0015, colour: [0.07, 0.04, 0.02],
    // (Dave, 4 Dec: hair in front of the ear, combed down, hung as a short curtain over each temple; a
    // business cut is combed back over the ear there, close and short: `burn` is 1 in front of the ear,
    // whose front is near z 0.006 in GNM's frame, fading out by the ear and by the temples' top)
    length: (p) => (0.015 + 0.04 * top(p)) * (1 - 0.4 * burn(p)),
    // on top: across, away from the parting, and a little back; the sides and back: down and back, flat;
    // in front of the ear: back over it
    comb: (p, side) => { const u = top(p), b = burn(p); return [side * (0.25 + 0.9 * u) * (1 - 0.6 * b), (-1.0 + 1.05 * u) * (1 - 0.6 * b), (-0.5 + 0.1 * u) * (1 - b) - 1.1 * b]; },
    sim: { stiffRoot: 0.5, stiffTip: 0.15 } },
  // waves and curls (29 Nov): offsets about a Catmull-Rom curve through the guides, `sub` render points
  // per guide segment; curly hair hangs shorter, so its guides are shorter than the hair
  wavy: { label: 'wavy, shoulder length', thick: { root: 3, len: 0.35, mid: 1.25 }, length: 0.27, guides: 256, ratio: 24, points: 14, sub: 3, droop: 0.3, volume: 0.009, width: 0.00055, jitter: 0.006, colour: [0.07, 0.04, 0.02],
    wave: { amp: 0.011, cyclesPerM: 14 }, sim: { stiffRoot: 0.12, stiffTip: 0.003 } },
  curly: { label: 'curly, ringlets', thick: { root: 2.5, len: 0.35, mid: 1.2 }, length: 0.17, guides: 256, ratio: 24, points: 12, sub: 4, droop: 0.22, volume: 0.016, width: 0.0005, jitter: 0.004, colour: [0.07, 0.04, 0.02],
    curl: { radius: 0.006, turnsPerM: 55 }, sim: { stiffRoot: 0.2, stiffTip: 0.01 } },
  // a ponytail (Dave, 30 Nov): combed back flat over the scalp (K points per guide, every guide the same
  // count so neighbours blend point for point) to a tie at the back of the head (the guide's point K, in
  // a disc of radius `r` about the tie), then hanging as a bundle; the sim holds everything up to the tie
  // (ignoreNeck: the shader's push out of the neck grid made stubs of the strands rooted at the nape, so the
  // strands skip it; the head grid still keeps them off the ears, and the guides collide with all in the sim)
  // (scene player, Dave 3 Dec: the tail stuck out too much and then looked thin; droop 0.22 -> 1.4: it bends
  // down out of the tie; a fuller bundle: tie radius 7.5 -> 12 mm, its band to match, spread 3.2 -> 3.5)
  // (Dave, 4 Dec, with a photo: the tie 0.292 -> 0.31, above the ears' tops, so the hair over the ear clears it)
  ponytail: { label: 'ponytail', ignoreNeck: true, tie: { y: 0.31, out: 0.008, r: 0.012, K: 9, length: 0.24, spread: 3.5, band: { R: 0.0135, a: 0.0045, b: 0.003 } }, thick: { root: 2, len: 0.4, mid: 1.3 }, guides: 256, ratio: 24, points: 22, sub: 2, droop: 1.4, volume: 0.0015, width: 0.0005, jitter: 0.003, colour: [0.07, 0.04, 0.02],
    sim: { stiffRoot: 0.05, stiffTip: 0.003 } },
  student: { label: 'student, messy', thick: { root: 2.5, len: 0.5, mid: 1.2 }, guides: 256, ratio: 28, points: 9, droop: 0.08, volume: 0.009, width: 0.0005, jitter: 0.012, colour: [0.07, 0.04, 0.02],
    length: (p) => (0.035 + 0.04 * top(p)) * (1 - 0.4 * front(p)),   // shorter at the front: the fringe ends at the brow
    // a fringe brushed forward to the brow; elsewhere down, out and back, tousled (large stray)
    comb: (p, side) => { const fr = front(p), u = top(p); return [side * (0.5 - 0.3 * fr), (-0.8 + 0.4 * u) * (1 - fr) - 0.35 * fr, -0.5 * (1 - fr) + 1.2 * fr]; },
    sim: { stiffRoot: 0.3, stiffTip: 0.03 } },
};

/** Per-vertex scalp weight (0..1): skin that is not face, ears or a named face region, above the nape;
 *  softened over the mesh. */
export function scalpWeights(head) {
  const { meta, sec } = head, V = meta.numVertices, T = sec.template.data;
  // inside the hair's region (Dave, 4 Dec: no roots in the ears, for guides and followers alike; roots
  // right up to its edges): full weight, but for a ramp at the nape, down to a little below the earlobes (y
  // 0.225-0.24 m in GNM's frame; Dave, 28 Nov: the lowest strands started at the bottom of the neck with
  // 0.215; at 0.245-0.265, smoothed, the skin behind the lower half of the ear was bare)
  const { region, earSide } = hairRegion(head);
  return Float32Array.from({ length: V }, (_, v) => (!region[v] ? 0 : earSide[v] ? 1 : Math.min(1, Math.max(0, (T[3 * v + 1] - 0.225) / 0.015))));
}
/** Scalp weights for painting the hair-coloured scalp into the avatar's own (coarse) head texture: the
 *  ear and its margin strongly negative, so the paint stops part way along a triangle from the scalp to the
 *  ear instead of running into the ear's bowl (Dave, 4 Dec). */
export function paintWeights(head) {
  const w = scalpWeights(head), { earZone } = hairRegion(head);
  for (let v = 0; v < w.length; v++) if (earZone[v]) w[v] = -3;
  return w;
}
/**
 * Where hair grows (Dave, 4 Dec): skin that is not face, and on each side of the head
 * - not on the ear or within EAR_MARGIN of it: the ear as its outline seen from the side (the convex
 *   hull of the ear's rim in z, y), so its bowl and the skin it covers are out too;
 * - over the ear (between its front and back): above its top;
 * - in front of it: a sideburn down to the ear's middle (men) or a little below its top (women);
 * - behind it: down to the nape (the weights' ramp, y 0.245-0.265).
 * -> { region, earSide }: per vertex 1 where hair may root; 1 where that is set by the ear (bordering it).
 */
export const EAR_MARGIN = 0.004;
const regionCache = new WeakMap();
export function hairRegion(head) {
  if (regionCache.has(head)) return regionCache.get(head);
  const { meta, sec } = head, V = meta.numVertices, vg = sec.vertex_groups.data, T = sec.template.data, tri = sec.triangles.data;
  const g = (n) => meta.vertexGroupNames.indexOf(n), skinG = g('skin_exterior');
  const { ear } = earMask(head);
  const face = new Uint8Array(V);
  meta.vertexGroupNames.forEach((n, k) => { if (n.endsWith('_region') || n === 'hockey_mask') for (let v = 0; v < V; v++) if (vg[k * V + v] > 127) face[v] = 1; });
  const nb = Array.from({ length: V }, () => []);
  for (let t = 0; t < tri.length; t += 3) for (let j = 0; j < 3; j++) nb[tri[t + j]].push(tri[t + (j + 1) % 3], tri[t + (j + 2) % 3]);
  // each side's ear: the largest connected patch of the ear mask (stray bits by the jaw left out), its outline
  const ears = [0, 1].map((side) => {
    const seen = new Uint8Array(V); let best = [];
    for (let v = 0; v < V; v++) {
      if (!ear[v] || seen[v] || (T[3 * v] >= 0) !== (side === 1)) continue;
      const comp = [v]; seen[v] = 1;
      for (let i = 0; i < comp.length; i++) for (const u of nb[comp[i]]) if (ear[u] && !seen[u]) { seen[u] = 1; comp.push(u); }
      if (comp.length > best.length) best = comp;
    }
    if (best.length < 8) return null;
    const pts = best.map((v) => [T[3 * v + 2], T[3 * v + 1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], hi = [];
    for (const p of pts) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); }
    for (const p of pts.slice().reverse()) { while (hi.length > 1 && cr(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop(); hi.push(p); }
    const hull = lo.slice(0, -1).concat(hi.slice(0, -1));   // counter-clockwise in (z, y)
    let top = -Infinity, bot = Infinity, z0 = Infinity, z1 = -Infinity, xo = 0, xi = Infinity;
    for (const v of best) { top = Math.max(top, T[3 * v + 1]); bot = Math.min(bot, T[3 * v + 1]); z0 = Math.min(z0, T[3 * v + 2]); z1 = Math.max(z1, T[3 * v + 2]); xo = Math.max(xo, Math.abs(T[3 * v])); xi = Math.min(xi, Math.abs(T[3 * v])); }
    return { hull, top, bot, z0, z1, xo, xi, xs: side ? 1 : -1 };
  });
  // how far outside the outline (z, y) is (<= 0 inside)
  const outside = (E, z, y) => { let d = -Infinity; const h = E.hull; for (let i = 0; i < h.length; i++) { const a = h[i], b = h[(i + 1) % h.length], ex = b[0] - a[0], ey = b[1] - a[1], l = Math.hypot(ex, ey) || 1; d = Math.max(d, ((z - a[0]) * ey - (y - a[1]) * ex) / l); } return d; };
  const region = new Uint8Array(V), earSide = new Uint8Array(V), earZone = Uint8Array.from(ear), male = head.male ?? true;
  // the side hairline (the face mask runs straight back from the forehead's hairline and took in the
  // temples and sideburns): from the forehead's corner (where the mask's top edge meets the side of the
  // head) down across the temple to the front of the ear's top, then a sideburn down to its foot
  const faceTop = head.faceTop ?? 0.31, corner = [0, 1].map((side) => {
    let zc = -Infinity;
    for (let v = 0; v < V; v++) { const x = T[3 * v]; if ((x >= 0) === (side === 1) && Math.abs(x) > 0.04 && !face[v] && vg[skinG * V + v] > 127 && Math.abs(T[3 * v + 1] - faceTop) < 0.008) zc = Math.max(zc, T[3 * v + 2]); }
    return zc;
  });
  // (Dave, 4 Dec, with a photo: the hairline runs down vertically a little in front of the ear, about 2 cm)
  const burnW = male ? 0.022 : 0.017, rise = 0.025, TEMPLE = 0.025;
  // the sideburns' foot: the same height on both sides (Dave, 4 Dec: uneven, and too long at the ear's
  // middle, each set by its own ear's outline), a little below the ears' mean top
  const tops = ears.filter(Boolean).map((E) => E.top), earTop = tops.length ? tops.reduce((a, b) => a + b, 0) / tops.length : 0.3;
  const foot = earTop - (male ? 0.016 : 0.012);
  // the hairline as a signed margin per vertex (metres; > 0 where hair grows), from a defined curve
  // symmetric left to right, not a yes or no per vertex (Dave, 4 Dec: "subdivide triangles so that the
  // male or female hairline matches the triangle boundaries"): the paint interpolates the margin over
  // each triangle and cuts at 0, so its edge runs straight through the triangle along the curve
  // (drapeCover), where a per-vertex yes/no left a staircase along the triangles' edges
  // - the forehead's line: the hairline's height (faceTop), on men a little higher towards the temples
  //   (their corners recede); the face is below it and forward of zFace (as the face group)
  // - in front of each ear: the side line (lineZ) and a guard off the middle of the face
  // - the cheek, the jaw below the ear and the ear itself (with its margin) never
  const zFace = head.zFace ?? -Infinity, recede = male ? 0.008 : 0;
  // the line the same on both sides (Dave, 4 Dec: "the hair line is symmetrical left to right"): each
  // ear's front, top and back and each side's forehead corner averaged over the two sides
  const both = ears.filter(Boolean), avg = (f) => both.reduce((t, E) => t + f(E), 0) / both.length;
  const corners = corner.filter(Number.isFinite), cornerZ = corners.length ? corners.reduce((a, b) => a + b, 0) / corners.length : NaN;
  const L = both.length && Number.isFinite(cornerZ) ? { z0: avg((E) => E.z0), z1: avg((E) => E.z1), top: avg((E) => E.top) } : null;
  // the sideburn up past the ear's top, then forward across the temple to the forehead's corner (the
  // corner at least TEMPLE ahead of the sideburn's front: the face mask's side runs straight up from the
  // ear, so its corner was found above the ear and the temples were left bare; Dave, 4 Dec, with a
  // ponytail: "there should not be hairless regions above and behind the ears")
  const lineZ = (y) => {
    const zc = Math.max(cornerZ, L.z1 + burnW + TEMPLE), bend = L.top + rise;
    if (y < bend) return L.z1 + burnW;
    const k = Math.min(1, (y - bend) / Math.max(1e-3, faceTop - bend));
    return L.z1 + burnW + Math.sqrt(k) * Math.max(0, zc - L.z1 - burnW);
  };
  const margin = new Float32Array(V);
  for (let v = 0; v < V; v++) {
    const x = T[3 * v], y = T[3 * v + 1], z = T[3 * v + 2], ax = Math.abs(x), side = x >= 0 ? 1 : 0, E = ears[side];
    const d = E && ax > 0.04 ? outside(E, z, y) : Infinity;
    if ((d < EAR_MARGIN || ear[v]) && vg[skinG * V + v] > 127) earZone[v] = 1;   // (before the face test: the bowl's front is in the face mask)
    const fTop = faceTop + recede * Math.min(1, ax / 0.05) ** 2;
    let f = Math.max(y - fTop, zFace - z);              // off the face
    if (L) {
      // (above the ears 3 cm off the middle will do: the head narrows there, and at 4.5 cm the temple's top,
      // where it meets the forehead's hairline, was left a bare notch; Dave, 4 Dec)
      const bend = L.top + rise, guard = 0.045 - 0.015 * Math.min(1, Math.max(0, (y - bend) / 0.01));
      f = Math.max(f, Math.min(ax - guard, y - foot, lineZ(y) - z));   // the sideburn and temple
      f = Math.min(f, Math.max(L.z0 - z, z - L.z1, y - L.top));   // below the ear: jaw and neck
      f = Math.min(f, Math.max(L.z1 - z, y - foot));              // below the sideburn's foot
      f = Math.min(f, Math.max(L.z1 + burnW - z, y - L.top));     // in front of the sideburn: the cheek
    }
    if (E && ax > 0.04) f = Math.min(f, d - EAR_MARGIN);
    if (ear[v]) f = Math.min(f, -0.001);
    margin[v] = f;   // (on every vertex, skin or not: the paint interpolates it over triangles)
    if (f <= 0 || vg[skinG * V + v] <= 127) continue;
    region[v] = 1;
    if (E && ax > 0.04 && d < 0.012 && y > 0.225) earSide[v] = 1;
  }
  const out = { region, earSide, earZone, ears, margin }; regionCache.set(head, out); return out;
}
/**
 * The ears: skin standing out from the skull (about 8-17 mm on a Rocketbox head) at ear height, by a
 * smooth fit of the head's half-width against height and depth on the skin round about (the 'ears'
 * group took in skull above and behind the ear too, and missed the lobe and the front rim, so hair
 * grew out of the ear and not above and behind it; Dave, 4 Dec); the bowl inside filled in.
 * -> { ear, near }: per vertex, 1 on the ear; 1 on the skin bordering it.
 */
const earCache = new WeakMap();
export function earMask(head) {
  if (earCache.has(head)) return earCache.get(head);
  const out = earMask0(head); earCache.set(head, out); return out;
}
function earMask0(head) {
  const { meta, sec } = head, V = meta.numVertices, vg = sec.vertex_groups.data, T = sec.template.data, tri = sec.triangles.data;
  const skinG = meta.vertexGroupNames.indexOf('skin_exterior'), skin = (v) => vg[skinG * V + v] > 127;
  const band = (y, z) => y > 0.21 && y < 0.31 && z > -0.08 && z < 0.035;
  // half-width squared ~ 1, y, y^2, z, z^2, yz (least squares, skin above the jaw, the ear's band and the face left out)
  const n = 6, A = Array.from({ length: n }, () => new Float64Array(n)), b = new Float64Array(n);
  for (let v = 0; v < V; v++) {
    const x = T[3 * v], y = T[3 * v + 1], z = T[3 * v + 2];
    if (!skin(v) || y < 0.2 || z > 0.05 || Math.abs(x) < 0.03 || band(y, z)) continue;
    const r = [1, y, y * y, z, z * z, y * z];
    for (let p = 0; p < n; p++) { b[p] += r[p] * x * x; for (let q = 0; q < n; q++) A[p][q] += r[p] * r[q]; }
  }
  for (let p = 0; p < n; p++) {
    let m = p; for (let r = p + 1; r < n; r++) if (Math.abs(A[r][p]) > Math.abs(A[m][p])) m = r;
    [A[p], A[m]] = [A[m], A[p]]; [b[p], b[m]] = [b[m], b[p]];
    if (Math.abs(A[p][p]) < 1e-18) return { ear: new Uint8Array(V), near: new Uint8Array(V) };
    for (let r = 0; r < n; r++) { if (r === p) continue; const f = A[r][p] / A[p][p]; for (let q = p; q < n; q++) A[r][q] -= f * A[p][q]; b[r] -= f * b[p]; }
  }
  const c = Array.from(b, (x, i) => x / A[i][i]);
  const half = (y, z) => Math.sqrt(Math.max(0, c[0] + c[1] * y + c[2] * y * y + c[3] * z + c[4] * z * z + c[5] * y * z));
  // normals, and the band's triangles (for the flap test)
  const N = new Float32Array(3 * V), bt = [];
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t], b2 = tri[t + 1], d = tri[t + 2];
    const e1 = [0, 1, 2].map((k) => T[3 * b2 + k] - T[3 * a + k]), e2 = [0, 1, 2].map((k) => T[3 * d + k] - T[3 * a + k]);
    const nn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    for (const v of [a, b2, d]) for (let k = 0; k < 3; k++) N[3 * v + k] += nn[k];
    if ([a, b2, d].some((v) => T[3 * v + 1] > 0.19 && T[3 * v + 1] < 0.32 && Math.abs(T[3 * v]) > 0.04)) bt.push(t);
  }
  // a flap (the ear, front and back): straight into the skin from here, out again within 2.5 cm
  const flap = (v) => {
    const o = [T[3 * v], T[3 * v + 1], T[3 * v + 2]], nl = Math.hypot(N[3 * v], N[3 * v + 1], N[3 * v + 2]) || 1, d = [-N[3 * v] / nl, -N[3 * v + 1] / nl, -N[3 * v + 2] / nl];
    for (const t of bt) {
      const a = tri[t], b2 = tri[t + 1], c2 = tri[t + 2]; if (a === v || b2 === v || c2 === v) continue;
      const A0 = [T[3 * a], T[3 * a + 1], T[3 * a + 2]], e1 = [T[3 * b2] - A0[0], T[3 * b2 + 1] - A0[1], T[3 * b2 + 2] - A0[2]], e2 = [T[3 * c2] - A0[0], T[3 * c2 + 1] - A0[1], T[3 * c2 + 2] - A0[2]];
      const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]], det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
      if (Math.abs(det) < 1e-12) continue;
      const s0 = [o[0] - A0[0], o[1] - A0[1], o[2] - A0[2]], u = (s0[0] * p[0] + s0[1] * p[1] + s0[2] * p[2]) / det; if (u < 0 || u > 1) continue;
      const q = [s0[1] * e1[2] - s0[2] * e1[1], s0[2] * e1[0] - s0[0] * e1[2], s0[0] * e1[1] - s0[1] * e1[0]], w = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det; if (w < 0 || u + w > 1) continue;
      const tt = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det; if (tt > 0.001 && tt < 0.025) return true;
    }
    return false;
  };
  const ear = new Uint8Array(V);
  for (let v = 0; v < V; v++) {
    const y = T[3 * v + 1], z = T[3 * v + 2]; if (!skin(v) || !band(y, z)) continue;
    const pr = Math.abs(T[3 * v]) - half(y, z);
    // (near the band's top the fit is weaker and the skull itself bulges past it: the flap test alone)
    if ((pr > 0.006 && y < 0.29) || (pr > -0.003 && flap(v))) ear[v] = 1;
  }
  // the bowl and the ear's root: fill vertices most of whose neighbours are ear
  const nb = Array.from({ length: V }, () => new Set());
  for (let t = 0; t < tri.length; t += 3) for (let j = 0; j < 3; j++) { nb[tri[t + j]].add(tri[t + (j + 1) % 3]); nb[tri[t + j]].add(tri[t + (j + 2) % 3]); }
  for (let r = 0; r < 3; r++) {
    const add = [];
    for (let v = 0; v < V; v++) if (!ear[v] && skin(v) && band(T[3 * v + 1], T[3 * v + 2]) && nb[v].size) { let k = 0; for (const u of nb[v]) k += ear[u]; if (k / nb[v].size > 0.6) add.push(v); }
    if (!add.length) break;
    for (const v of add) ear[v] = 1;
  }
  const near = new Uint8Array(V);
  for (let v = 0; v < V; v++) if (!ear[v]) for (const u of nb[v]) if (ear[u]) { near[v] = 1; break; }
  return { ear, near };
}

function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }

/**
 * Colliders for the physics (js/hair-sim.js), in bind space, from the fitted shape S (normals N):
 * - head and neck: signed-distance grids of the skin itself (5 mm cells), split by skinning weight
 *   into the part that follows the head joint and the part that follows the neck joint, each ignoring
 *   its cut edges (29 Nov: the skull, face and neck ellipsoids sat up to 2 cm inside the skin in
 *   places, so the bob sank into the forehead when the head tilted back);
 * - shoulders and torso: a wide flat ellipsoid through the trapezius where the mesh ends, fixed in the
 *   world (the body is not tracked: upright, facing the camera).
 */
export let NECK_CUT = 0.10;   // the neck grid covers the skin above this (m). At 0.155 (before the push faded at a cut)
// 10% of long hair's low guide points sat up to 12 mm inside the lower neck and back (Dave, 28 Nov:
// hair through the back, seen from below); at 0.10, none, with three tip points cycling by ~1 mm
export let NECK_NY_MIN = -0.1;   // and leaves out neck skin facing down more steeply than this (the rim's underside)
// below y 0.14 only the upward-facing top of the trapezius flare (normal y > FLARE_NY_MIN): at its outer
// rim the skin curls under itself, the grid's nearest vertex flips between the top and the underside
// from cell to cell, and a long-hair tip there cycled by ~1-2 mm every step
export let FLARE_NY_MIN = 0.7;   // 0.3 and 0.5 still cycled; at 0.7 settled (15 of 1454 low guide points up to 4.8 mm in, against 145 up to 11.6 mm with the old cut)
export const setFlareNyMin = (v) => { FLARE_NY_MIN = v; colliderCache.clear(); };
export const setNeckCut = (y) => { NECK_CUT = y; colliderCache.clear(); };
export const setNeckNyMin = (v) => { NECK_NY_MIN = v; colliderCache.clear(); };
const IDENTITY4 = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
const colliderCache = new Map();   // by identity shape: style changes reuse the grids
// B3m (1 Dec): on a body, the body's own shoulders, upper back and chest (a skin grid in GNM's bind frame,
// frame 'torso': moved by the body's upper spine, js/body.js torsoSurface) in place of the fixed shoulders
// ellipsoid, which sat at GNM's own trapezius (in the head-only demo) and on a body was nowhere near its
// shoulders: long hair fell through them
let BODY_COLLIDER = null;
export function setBodyCollider(surf) {
  BODY_COLLIDER = surf ? buildSDF(surf.points, surf.normals, surf.verts, surf.edge, { frame: 'torso', cell: 0.006, margin: 0.003 }) : null;
  return BODY_COLLIDER;
}
const bodyColliders = (base) => (BODY_COLLIDER ? [base[0], base[1], BODY_COLLIDER] : base);
export function hairColliders(head, S, N) {
  let h = 0; for (let i = 0; i < S.length; i += 7) h = (h * 31 + Math.round(S[i] * 1e5)) | 0;
  const key = `${S.length}:${h}`; if (colliderCache.has(key)) return colliderCache.get(key);
  const out = buildColliders(head, S, N); colliderCache.clear(); colliderCache.set(key, out); return out;
}
function buildColliders(head, S, N) {
  const { meta, sec } = head, V = meta.numVertices, vg = sec.vertex_groups.data, sw = sec.skinning_weights.data;
  const skinG = meta.vertexGroupNames.indexOf('skin_exterior'), nj = meta.jointNames.indexOf('neck');
  const headPart = [], neckPart = [];
  for (let v = 0; v < V; v++) if (vg[skinG * V + v] > 127) (sw[nj * V + v] >= 0.5 ? neckPart : headPart).push(v);
  const yr = (vs) => vs.reduce(([a, b], v) => [Math.min(a, S[3 * v + 1]), Math.max(b, S[3 * v + 1])], [Infinity, -Infinity]);
  const [hy0] = yr(headPart), [ny0, ny1] = yr(neckPart);
  const headSDF = buildSDF(S, N, headPart, new Set(headPart.filter((v) => S[3 * v + 1] < hy0 + 0.01)), { frame: 'head', cell: 0.005 });
  // the neck's lower flare (below y NECK_CUT, where GNM's mesh widens over the trapezius and curls back under
  // its rim) and any skin facing down are left to the shoulders ellipsoid: under the rim the normals
  // flip, and long hair resting there chattered and never settled
  const neckSDF = buildSDF(S, N, neckPart, new Set(neckPart.filter((v) => S[3 * v + 1] > ny1 - 0.01 || S[3 * v + 1] < NECK_CUT || N[3 * v + 1] < NECK_NY_MIN || (S[3 * v + 1] < 0.14 && N[3 * v + 1] < FLARE_NY_MIN))), { frame: 'neck', cell: 0.005 });
  let zc = 0, n = 0; for (const v of neckPart) if (Math.abs(S[3 * v + 1] - 0.15) < 0.004) { zc += S[3 * v + 2]; n++; } zc /= n || 1;
  // through the trapezius where GNM's mesh ends (x 12.8 cm, y 0.125 m) and down to y 0.08 at x 20 cm
  const shoulders = { shape: 'ellipsoid', frame: 'torso', centre: [0, ny0 - 0.033, zc - 0.01], radii: [0.22, 0.113, 0.11] };   // (scene player: carried by the avatar's torso, not fixed in the world)
  return [headSDF, neckSDF, shoulders];
}

const tailAxis = (n, droop) => { const a = [n[0], n[1] - droop, n[2]], l = Math.hypot(...a); return a.map((x) => x / l); };   // the tail's first step

/** A hair band's colour that stands out against hair colour c (linear rgb): red on dark hair, teal on
 *  ginger, navy on blond, light brown and grey. */
export function bandColour(c) {
  const L = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  if (L < 0.08) return [0.55, 0.03, 0.05];
  if (c[0] > 2.2 * c[1]) return [0.02, 0.22, 0.25];
  return [0.015, 0.025, 0.11];
}

/** A ponytail's tie on shape S: the back of the scalp at height y on the midline, `out` metres off it.
 *  { c: centre, n: outward (the tail's first direction), u, v: the disc across it (u along x) }. */
function tiePoint(S, N, scalp, T) {
  let best = -1, bd = Infinity;
  for (const v of scalp) { if (S[3 * v + 2] > -0.02) continue; const d = Math.abs(S[3 * v]) * 2 + Math.abs(S[3 * v + 1] - T.y); if (d < bd) { bd = d; best = v; } }
  const n = [N[3 * best], N[3 * best + 1], N[3 * best + 2]], c = [0, 1, 2].map((a) => S[3 * best + a] + n[a] * T.out);
  c[0] = 0; n[0] = 0; const nl = Math.hypot(...n); for (let a = 0; a < 3; a++) n[a] /= nl;
  const u = [1, 0, 0], v = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
  return { c, n, u, v };
}

/** Groom a style on shape S: { guides: Float32Array(G * P * 4) (bind space), strands: Float32Array(NS * 12), G, P, NS }. */
export function groom(head, identity, style, seed = 1) {
  const { meta, sec } = head, V = meta.numVertices, tri = sec.triangles.data, vg = sec.vertex_groups.data, rand = rng(seed);
  const S = identityShape(head, identity), N = vertexNormals(S, tri, V), hw = scalpWeights(head);
  const skinG = meta.vertexGroupNames.indexOf('skin_exterior');
  const scalp = []; for (let v = 0; v < V; v++) if (hw[v] > 0.6) scalp.push(v);
  // guide roots: farthest-point sampling
  const G = Math.min(style.guides, scalp.length), P = style.points, roots = [scalp[(rand() * scalp.length) | 0]];
  const dmin = new Float64Array(scalp.length).fill(Infinity);
  while (roots.length < G) {
    const r = roots[roots.length - 1]; let bi = 0, bd = -1;
    scalp.forEach((v, i) => { const d = (S[3 * v] - S[3 * r]) ** 2 + (S[3 * v + 1] - S[3 * r + 1]) ** 2 + (S[3 * v + 2] - S[3 * r + 2]) ** 2; if (d < dmin[i]) dmin[i] = d; if (dmin[i] > bd) { bd = dmin[i]; bi = i; } });
    roots.push(scalp[bi]);
  }
  // push p out of the head (nearest surface vertex, along its normal) and out of the face box
  const sv = new Float64Array(4);
  const push = (p, thick, hug = style.hug) => {
    // out of the skin to the strand's layer thickness, from the skin grids (the head's, then the neck's)
    for (const C of colliders) {
      if (C.shape !== 'sdf' || rootIn.has(C)) continue;
      sampleSDF(C, p[0], p[1], p[2], sv); const l = Math.hypot(sv[0], sv[1], sv[2]);
      if (sv[3] < thick && l > 0.02) for (let a = 0; a < 3; a++) p[a] += (thick - sv[3]) * sv[a] / l * Math.min(1, l);
      // a style that hugs the head (gelled, `hug`): pulled back in to its layer too, so a guide follows the
      // scalp's curve instead of running straight off it (straight guides rose 1-4 cm by their tips: spikes)
      else if (hug && C.frame === 'head' && sv[3] > thick && sv[3] < 0.05 && l > 0.3) for (let a = 0; a < 3; a++) p[a] -= (sv[3] - thick) * sv[a] / l;
    }
    // keep hair from crossing the front of the face (eyes, nose, mouth): in front of the cheeks (z >
    // 0.05) and below the hairline (y < 0.31), out sideways to |x| >= 0.055. The cheeks themselves are
    // kept clear by the surface push, so hair can fall close beside them (the face is 6-7 cm wide there)
    // (scene player: up to this head's own hairline, head.faceTop; GNM's sat at y 0.31)
    if (p[2] > 0.05 && p[1] < (head.faceTop ?? 0.31) && Math.abs(p[0]) < 0.055) p[0] = Math.sign(p[0] || 1) * 0.055;
    // and out of the physics' colliders at rest (bind space = the rest pose), so long hair lies on the
    // shoulders and the rest pose starts outside everything the simulation pushes against
    for (const C of colliders) { if (rootIn.has(C)) continue; const q = resolve(C, p[0], p[1], p[2]); if (q) { p[0] = q.x; p[1] = q.y; p[2] = q.z; } }
  };
  let rootIn = new Set();   // colliders this guide's root is inside: ignored for it (as in js/hair-sim.js)
  // (scene player: each avatar's own shoulders, back and chest, head.bodyCollider: js/hair-head.js)
  const base = hairColliders(head, S, N), colliders = head.bodyCollider ? [base[0], base[1], head.bodyCollider] : bodyColliders(base);
  // the ears (left, right), from the hair region's outlines: top, front (z1) and back (z0), centre z, outer x
  const ears = hairRegion(head).ears.map((E) => E && { top: E.top, z0: E.z0, z1: E.z1, zc: (E.z0 + E.z1) / 2, x: E.xs * E.xi, xi: E.xi });
  // a root in front of the ear and below its top: its hair goes straight up in front of the ear (W, above
  // its top; diagonally it cut across the ear), then back over it to the tie (only
  // these: roots behind the ear went up too and stood out from the head as a flap, Dave 4 Dec)
  const overEar = (p) => { const E = ears[p[0] >= 0 ? 1 : 0]; return !!E && p[1] < E.top + 0.012 && p[2] > E.z1 - 0.004; };
  // the ponytail's guide: K steps along the scalp toward its place in the tie, then the tail
  function growPonytail(r, gi) {
    const T = style.tie, K = T.K, root3 = [S[3 * r], S[3 * r + 1], S[3 * r + 2]], n = [N[3 * r], N[3 * r + 1], N[3 * r + 2]];
    // the guide's place in the tie: its root's direction from the tie, in the plane across the back of the head
    const d = root3.map((c, a) => c - tie.c[a]), du = d[0] * tie.u[0] + d[1] * tie.u[1] + d[2] * tie.u[2], dv = d[0] * tie.v[0] + d[1] * tie.v[1] + d[2] * tie.v[2];
    const ang = Math.atan2(dv, du), rr = T.r * (0.35 + 0.65 * Math.sqrt(rand()));
    const B = tie.c.map((c, a) => c + rr * (Math.cos(ang) * tie.u[a] + Math.sin(ang) * tie.v[a]));
    rootIn = new Set(colliders.filter((C) => rootInside(C, ...root3)));
    const H0 = colliders.find((C) => C.shape === 'sdf' && C.frame === 'head');
    const thick = 0.0025 + style.volume * (0.3 + 0.7 * rand());
    let p = root3.map((c, a) => c + n[a] * 0.0025);
    // roots beside or in front of an ear and below its top go up and over it (straight back, they crossed the
    // ear and the shader's push made stubs of them there): first toward a point above the ear
    const E = ears[root3[0] >= 0 ? 1 : 0];
    let W = overEar(root3) ? [E.x, E.top + 0.018, root3[2]] : null;
    guides.set([...p, 0], gi * P * 4);
    for (let i = 1; i <= K; i++) {
      if (W && (Math.hypot(W[0] - p[0], W[1] - p[1], W[2] - p[2]) < 0.008 || p[1] > W[1] - 0.004)) W = null;
      if (i < K) {   // toward B along the scalp (via W): the remaining path over the remaining steps (x1.1 for the curve)
        const aim = W || B; let dir = aim.map((c, a) => c - p[a]); const dl = Math.hypot(...dir); dir = dir.map((c) => c / (dl || 1));
        const rem = W ? dl + Math.hypot(B[0] - W[0], B[1] - W[1], B[2] - W[2]) : dl;
        if (H0 && !rootIn.has(H0)) {
          sampleSDF(H0, p[0], p[1], p[2], sv); const nl = Math.hypot(sv[0], sv[1], sv[2]);
          if (nl > 0.3 && sv[3] < 0.03) { const dn = (dir[0] * sv[0] + dir[1] * sv[1] + dir[2] * sv[2]) / nl; const t3 = dir.map((c, a) => c - dn * sv[a] / nl); const tl = Math.hypot(...t3); if (tl > 0.2) dir = t3.map((c) => c / tl); }
        }
        const step = Math.min(rem, 1.1 * rem / (K - i + 1));
        p = p.map((c, a) => c + dir[a] * step); push(p, thick * Math.min(1, i / 2), true);
      } else p = B.slice();
      guides.set([...p, i / (P - 1)], (gi * P + i) * 4);
    }
    // the tail: out of the tie backward, bending down under gravity, each guide its own length (+-15%); it
    // keeps its place in the bundle, gathered at the band and spreading out toward the tips
    const NT = P - 1 - K, seg = T.length / NT * (0.85 + 0.3 * rand());
    let c = tie.c.slice(), dir = tie.n.slice(); const off = B.map((x, a) => x - tie.c[a]);
    // its place across the bundle (along the tie's u and v), kept across the tail as it bends: v turned
    // with the tail (scene player, Dave 3 Dec: hanging down, the fan in the tie's fixed plane lay along
    // the tail and the bundle went flat, a thin rope)
    const ou = off[0] * tie.u[0] + off[1] * tie.u[1] + off[2] * tie.u[2], ov = off[0] * tie.v[0] + off[1] * tie.v[1] + off[2] * tie.v[2];
    for (let j = 1; j <= NT; j++) {
      dir = [dir[0], dir[1] - style.droop, dir[2]]; const l = Math.hypot(...dir); dir = dir.map((x) => x / l);
      c = c.map((x, a) => x + dir[a] * seg);
      const u = tie.u, w0 = [dir[1] * u[2] - dir[2] * u[1], dir[2] * u[0] - dir[0] * u[2], dir[0] * u[1] - dir[1] * u[0]], wl = Math.hypot(...w0) || 1, w = w0.map((x) => x / wl);
      const across = [0, 1, 2].map((a) => u[a] * ou + w[a] * ov);
      const t = j / NT, k = 0.55 + (T.spread ?? 0.8) * t ** 1.3, q = c.map((x, a) => x + across[a] * k);   // fans out away from the band (Dave, 30 Nov)
      push(q, 0.002, false);
      guides.set([...q, (K + j) / (P - 1)], (gi * P + K + j) * 4);
    }
  }
  const partX = style.partX ?? 0, partSide = (p) => (style.tie || p[2] < PART_END_Z ? 0 : p[0] >= partX ? 1 : -1), guides = new Float32Array(G * P * 4), gSide = new Int8Array(G), gOver = new Uint8Array(G);
  const tie = style.tie && tiePoint(S, N, scalp, style.tie), pin = tie ? new Uint8Array(G).fill(style.tie.K + 1) : null;
  roots.forEach((r, gi) => {
    if (tie) { gSide[gi] = 0; gOver[gi] = overEar([S[3 * r], S[3 * r + 1], S[3 * r + 2]]) ? 1 : 0; growPonytail(r, gi); return; }
    const n = [N[3 * r], N[3 * r + 1], N[3 * r + 2]], x = S[3 * r], root3 = [S[3 * r], S[3 * r + 1], S[3 * r + 2]], side = partSide(root3); gSide[gi] = side;
    // combing: away from a centre parting, down and back; along the scalp
    // behind the crown (no parting): down and back, a little outward
    const c0 = style.comb ? style.comb(root3, side || Math.sign(x) * 0.3) : side ? [side * 0.55, -0.8, -0.3] : [Math.sign(x) * 0.15, -0.9, -0.35];
    // (scene player: roots on the front of the head, on a high forehead's slope, swept back: along the
    // skin the default direction tipped forward there and the hair fell over the face)
    if (!style.comb && root3[2] > 0) c0[2] -= 1.2 * Math.min(1, root3[2] / 0.06);
    let f = [c0[0] + 0.25 * (rand() - 0.5), c0[1] + 0.3 * (rand() - 0.5), c0[2] + 0.4 * (rand() - 0.5)]; const fn = f[0] * n[0] + f[1] * n[1] + f[2] * n[2]; f = f.map((c, a) => c - fn * n[a]);
    let dir = f.map((c) => c / (Math.hypot(...f) || 1));
    const L = typeof style.length === 'function' ? style.length(root3) : style.length;
    const thick = 0.003 + style.volume * (0.3 + 0.7 * rand()), seg = L / (P - 1) * (0.85 + 0.3 * rand());   // each guide its own length (+-15%)
    rootIn = new Set(colliders.filter((C) => rootInside(C, S[3 * r], S[3 * r + 1], S[3 * r + 2])));
    let p = [S[3 * r] + n[0] * 0.0025, S[3 * r + 1] + n[1] * 0.0025, S[3 * r + 2] + n[2] * 0.0025];   // 2.5 mm out (1 mm flickered under the skin)
    for (let i = 0; i < P; i++) {
      if (i > 0) {
        dir = [dir[0], dir[1] - style.droop, dir[2]]; const l = Math.hypot(...dir); dir = dir.map((c) => c / l);
        if (style.hug) {   // walk along the scalp: drop the step's part along the skin normal here (the grid is only good within ~1 cm of the skin, and a straight 9 mm step left it)
          const H0 = colliders.find((C) => C.shape === 'sdf' && C.frame === 'head');
          if (H0 && !rootIn.has(H0)) {
            sampleSDF(H0, p[0], p[1], p[2], sv); const nl = Math.hypot(sv[0], sv[1], sv[2]);
            if (nl > 0.3 && sv[3] < 0.03) { const dn = (dir[0] * sv[0] + dir[1] * sv[1] + dir[2] * sv[2]) / nl; const t3 = dir.map((c, a) => c - dn * sv[a] / nl); const tl = Math.hypot(...t3); if (tl > 0.2) dir = t3.map((c) => c / tl); }
          }
        }
        const q = [p[0] + dir[0] * seg, p[1] + dir[1] * seg, p[2] + dir[2] * seg];
        push(q, thick * Math.min(1, i / 2));
        const dl = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) || 1;
        dir = [(q[0] - p[0]) / dl, (q[1] - p[1]) / dl, (q[2] - p[2]) / dl];
        p = [p[0] + dir[0] * seg, p[1] + dir[1] * seg, p[2] + dir[2] * seg];
      }
      guides.set([p[0], p[1], p[2], i / (P - 1)], (gi * P + i) * 4);
    }
  });
  // render strands: roots by area over scalp triangles, blended from the 3 nearest guide roots on
  // the same side of the parting
  const tris = [], cum = []; let area = 0;
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t], b = tri[t + 1], c = tri[t + 2]; if (hw[a] < 0.5 || hw[b] < 0.5 || hw[c] < 0.5) continue;
    const u = [0, 1, 2].map((k) => S[3 * b + k] - S[3 * a + k]), w = [0, 1, 2].map((k) => S[3 * c + k] - S[3 * a + k]);
    area += 0.5 * Math.hypot(u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]); tris.push(t); cum.push(area);
  }
  // (scene player: the style's full count of strands; a Rocketbox scalp is coarse and gives fewer guide roots)
  const NS = Math.max(G, style.guides) * style.ratio, strands = new Float32Array(NS * 12), masks = new Uint32Array(NS);
  for (let s = 0; s < NS; s++) {
    const pick = rand() * area; let lo = 0, hi = cum.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < pick) lo = m + 1; else hi = m; }
    const t = tris[lo]; let b1 = rand(), b2 = rand(); if (b1 + b2 > 1) { b1 = 1 - b1; b2 = 1 - b2; }
    const root = [0, 1, 2].map((k) => S[3 * tri[t] + k] * (1 - b1 - b2) + S[3 * tri[t + 1] + k] * b1 + S[3 * tri[t + 2] + k] * b2);
    const side = partSide(root); let over = tie && overEar(root) ? 1 : 0;
    if (tie && !gOver.includes(over)) over = 1 - over;
    const near = [];
    roots.forEach((r, gi) => {
      // never across the parting (a blend of a guide falling left and one falling right goes through the
      // face); behind the crown there is no parting, so those strands and guides mix with either side
      if (side && gSide[gi] && gSide[gi] !== side) return;
      if (tie && gOver[gi] !== over) return;   // ponytail: over the ear or straight back, never a blend of the two (it stood out as a flap)
      const d = (S[3 * r] - root[0]) ** 2 + (S[3 * r + 1] - root[1]) ** 2 + (S[3 * r + 2] - root[2]) ** 2;
      if (near.length < 3 || d < near[2][1]) { near.push([gi, d]); near.sort((a, b) => a[1] - b[1]); if (near.length > 3) near.pop(); }
    });
    while (near.length < 3) near.push(near[0]);
    const iw = near.map(([, d]) => 1 / (d + 1e-6)), sw = iw[0] + iw[1] + iw[2], w = iw.map((x) => x / sw);
    const blend = [0, 1, 2].map((k) => near.reduce((acc, [gi], j) => acc + w[j] * guides[gi * P * 4 + k], 0));
    strands.set([near[0][0], near[1][0], near[2][0], rand(), w[0], w[1], w[2], rand(), root[0] - blend[0], root[1] - blend[1], root[2] - blend[2], 0.85 + 0.3 * rand()], s * 12);
    let m = 0; colliders.forEach((C, c) => { if (rootInside(C, root[0], root[1], root[2]) || (style.ignoreNeck && C.frame === 'neck')) m |= 1 << c; }); masks[s] = m;   // colliders this strand's root is inside: ignored for it
  }
  // the hair mass (29 Nov): one wide ribbon per guide, after the strands, following its guide exactly
  // (weights 1, 0, 0; no offset, stray, wave or curl), drawn along the head a little inside the strands
  // not for guides rooted at the front (z > 5 cm, the forehead's hairline): their ribbons showed as dark
  // wedges over the forehead and a hard edge along the face
  const massG = !style.mass ? [] : roots.map((r, gi) => gi).filter((gi) => S[3 * roots[gi] + 2] <= 0.05);
  const NM = massG.length, all = new Float32Array((NS + NM) * 12), allMasks = new Uint32Array(NS + NM);
  all.set(strands); allMasks.set(masks);
  massG.forEach((gi, q) => {
    const r = roots[gi]; all.set([gi, gi, gi, rand(), 1, 0, 0, rand(), 0, 0, 0, 0.9 + 0.2 * rand()], (NS + q) * 12);
    let m = 0; colliders.forEach((C, c) => { if (rootInside(C, S[3 * r], S[3 * r + 1], S[3 * r + 2])) m |= 1 << c; }); allMasks[NS + q] = m;
  });
  // the head's centre (bind space), for the mass ribbons' "outward": the scalp's box centre, lowered a quarter
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const v of scalp) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], S[3 * v + a]); hi[a] = Math.max(hi[a], S[3 * v + a]); }
  const centre = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2 - 0.25 * (hi[1] - lo[1]), (lo[2] + hi[2]) / 2];
  return { guides, strands: all, masks: allMasks, G, P, NS, NM, centre, drape: hw, colliders, pin, tie: tie ? { ...tie, axis: tailAxis(tie.n, style.droop) } : null };
}

/**
 * CPU copy of the strand shader's blend (for checks): world positions of strand s's points from the
 * guides' world positions X (Float32Array G * P * 4) and the head matrix M (column-major), optionally
 * pushed out of the colliders as the shader does (frames { head, neck }). Returns Float64Array(P * 3).
 */
export function strandPoints(g, X, s, M, frames = null, style = {}) {
  const P = g.P, st = g.strands, o = 12 * s, out = new Float64Array(3 * P), jit = style.jitter ?? 0.008;
  for (let p = 0; p < P; p++) {
    const t = p / (P - 1), ang = 2 * Math.PI * st[o + 3], j = [Math.cos(ang) * jit * t * t, 0.35 * Math.sin(13 * st[o + 7]) * jit * t * t, Math.sin(ang) * jit * t * t];
    const lo = [0, 1, 2].map((a) => st[o + 8 + a] * (1 - 0.7 * t) + j[a]);
    for (let a = 0; a < 3; a++) {
      let q = 0; for (let k = 0; k < 3; k++) q += st[o + 4 + k] * X[(st[o + k] * P + p) * 4 + a];
      out[3 * p + a] = q + M[a] * lo[0] + M[4 + a] * lo[1] + M[8 + a] * lo[2];
    }
    if (frames) for (let c = 0; c < g.colliders.length; c++) {
      if ((g.masks[s] >> c) & 1) continue;
      const C = g.colliders[c], N = C.frame === 'world' ? null : frames[C.frame];
      let px = out[3 * p], py = out[3 * p + 1], pz = out[3 * p + 2];
      if (N) { const rx = px - N[12], ry = py - N[13], rz = pz - N[14], s2 = N[0] * N[0] + N[1] * N[1] + N[2] * N[2]; px = (N[0] * rx + N[1] * ry + N[2] * rz) / s2; py = (N[4] * rx + N[5] * ry + N[6] * rz) / s2; pz = (N[8] * rx + N[9] * ry + N[10] * rz) / s2; }
      const q = resolve(C, px, py, pz); if (!q) continue;
      let dx = q.x - px, dy = q.y - py, dz = q.z - pz;
      if (N) { const ex = N[0] * dx + N[4] * dy + N[8] * dz, ey = N[1] * dx + N[5] * dy + N[9] * dz, ez = N[2] * dx + N[6] * dy + N[10] * dz; dx = ex; dy = ey; dz = ez; }
      out[3 * p] += dx; out[3 * p + 1] += dy; out[3 * p + 2] += dz;
    }
  }
  return out;
}

const HAIR_COMPUTE_WGSL = /* wgsl */`
struct View { viewProj: mat4x4<f32>, eye: vec4<f32>, rest: array<vec4<f32>, 4> };
struct Frame { skin: array<mat4x4<f32>, 4>, nv: u32, nj: u32, pad0: u32, pad1: u32 };
struct Params { colour: vec4<f32>, P: u32, headJoint: u32, width: f32, jitter: f32, world: u32, nColl: u32, sub: u32, nStrands: u32, curl: vec4<f32>, shape: vec4<f32>, mass: vec4<f32>, thick: vec4<f32>, gel: vec4<f32>, torso: mat4x4<f32> };
// shape = (strand length m, head centre xyz in bind space); mass = (ribbon width m, inset m, shade, 0)
// curl = (curl radius m, curl turns per m, wave amplitude m, wave cycles per m); shape.x = strand length (m)
// colliders (as js/hair-sim.js): k = (kind 0 ellipsoid / 1 frustum, joint or -1 for the world); ellipsoid p0 = centre, p1 = radii;
// frustum p0 = (a, ra), p1 = (b, rb); in bind space, moved by that joint's matrix
// kind 2: a skin grid (signed distance): p0 = (origin, cell), p1 = (dims, margin), k.z = which texture
struct Coll { k: vec4<f32>, p0: vec4<f32>, p1: vec4<f32> };
@group(0) @binding(1) var<uniform> F: Frame;
@group(0) @binding(2) var<storage, read> guides: array<vec4<f32>>;   // [G][P]: xyz, t
@group(0) @binding(3) var<storage, read> strands: array<vec4<f32>>;  // 3 per strand: guide ids, weights + seed, root offset + shade
@group(0) @binding(4) var<uniform> H: Params;
@group(0) @binding(5) var<uniform> C: array<Coll, 4>;
@group(0) @binding(6) var<storage, read> masks: array<u32>;
@group(0) @binding(7) var sdf0: texture_3d<f32>;
@group(0) @binding(8) var sdf1: texture_3d<f32>;
@group(0) @binding(11) var sdf2: texture_3d<f32>;
@group(0) @binding(9) var sdfSamp: sampler;
@group(0) @binding(10) var<storage, read_write> pts: array<vec4<f32>>;   // render points [strand][point]: xyz
// a point of strand s in world space: the blend of its guides (bind space, through the head joint's
// matrix, at rest; or world space when simulated, H.world), plus its own offset and stray, which
// turn with the head
// H3: a blend of guides that are each outside the head can still cut through it: every strand point
// is pushed out of the colliders too (skipping those its root is inside)
fn pushOut(s: u32, xIn: vec3<f32>) -> vec3<f32> {
  var x = xIn; let m = masks[s];
  for (var c = 0u; c < H.nColl; c++) {
    if (((m >> c) & 1u) == 1u) { continue; }
    let cc = C[c]; var R = mat3x3<f32>(1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0); var t = vec3<f32>(0.0);
    if (cc.k.y >= 0.0) { let M = F.skin[u32(cc.k.y)]; R = mat3x3<f32>(M[0].xyz, M[1].xyz, M[2].xyz); t = M[3].xyz; }
    else if (cc.k.y < -1.5) { let M = H.torso; R = mat3x3<f32>(M[0].xyz, M[1].xyz, M[2].xyz); t = M[3].xyz; }   // B3m: the body's torso
    let l = transpose(R) * (x - t) / dot(R[0], R[0]); var q = l;   // (the inverse of a scaled rotation: on a body GNM is scaled about 1.05)
    if (cc.k.x > 1.5) {
      // texel centres at the grid points: uvw = (index + 0.5) / dims
      let uvw = ((l - cc.p0.xyz) / cc.p0.w + 0.5) / cc.p1.xyz;
      if (all(uvw > vec3<f32>(0.0)) && all(uvw < vec3<f32>(1.0))) {
        var g = textureSampleLevel(sdf0, sdfSamp, uvw, 0.0);
        if (cc.k.z > 1.5) { g = textureSampleLevel(sdf2, sdfSamp, uvw, 0.0); } else if (cc.k.z > 0.5) { g = textureSampleLevel(sdf1, sdfSamp, uvw, 0.0); }
        let nl = length(g.xyz);
        if (g.w < cc.p1.w && nl > 0.02) { q = l + g.xyz / nl * (cc.p1.w - g.w) * min(1.0, nl); }   // weaker where the normal fades (a cut)
      }
    } else if (cc.k.x < 0.5) {
      let u = (l - cc.p0.xyz) / cc.p1.xyz; let r = length(u);
      if (r < 1.0 && r > 1e-6) { q = cc.p0.xyz + u / r * cc.p1.xyz; }
    } else {
      let e = cc.p1.xyz - cc.p0.xyz; let sa = clamp(dot(l - cc.p0.xyz, e) / dot(e, e), 0.0, 1.0);
      let rr = mix(cc.p0.w, cc.p1.w, sa); let axisPt = cc.p0.xyz + sa * e; let d = l - axisPt; let dl = length(d);
      if (dl < rr && dl > 1e-6) { q = axisPt + d / dl * rr; }
    }
    x += R * (q - l);
  }
  return x;
}
// the blend of strand s's guides at guide point p, in world space
// gel lays the hair down: a point more than lift off the head (its skin grid, kind 2 with texture 0)
// is pulled toward that height, by gel x w
fn layDown(xIn: vec3<f32>, lift: f32, w: f32) -> vec3<f32> {
  var x = xIn;
  for (var c = 0u; c < H.nColl; c++) {
    let cc = C[c];
    if (cc.k.x < 1.5 || cc.k.z > 0.5) { continue; }
    var R = mat3x3<f32>(1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0); var t = vec3<f32>(0.0);
    if (cc.k.y >= 0.0) { let M = F.skin[u32(cc.k.y)]; R = mat3x3<f32>(M[0].xyz, M[1].xyz, M[2].xyz); t = M[3].xyz; }
    let l = transpose(R) * (x - t) / dot(R[0], R[0]);
    let uvw = ((l - cc.p0.xyz) / cc.p0.w + 0.5) / cc.p1.xyz;
    if (any(uvw <= vec3<f32>(0.0)) || any(uvw >= vec3<f32>(1.0))) { continue; }
    let g = textureSampleLevel(sdf0, sdfSamp, uvw, 0.0); let nl = length(g.xyz);
    if (nl < 0.3 || g.w <= lift || g.w > 0.03) { continue; }   // only near the head (not hair hanging below it)
    x -= R * (g.xyz / nl) * (g.w - lift) * w * min(1.0, nl);
  }
  return x;
}
// guide g's own point p, in world space (for clumping)
fn guideAt(g: u32, p: u32) -> vec3<f32> {
  let q = guides[g * H.P + p].xyz;
  if (H.world == 1u) { return q; }
  return (F.skin[H.headJoint] * vec4<f32>(q, 1.0)).xyz;
}
fn blendAt(s: u32, p: u32) -> vec3<f32> {
  let a = strands[3u * s]; let b = strands[3u * s + 1u];
  let q = b.x * guides[u32(a.x) * H.P + p].xyz + b.y * guides[u32(a.y) * H.P + p].xyz + b.z * guides[u32(a.z) * H.P + p].xyz;
  if (H.world == 1u) { return q; }
  return (F.skin[H.headJoint] * vec4<f32>(q, 1.0)).xyz;
}
// level of detail (L1): gel.y = guide segments per render segment (1 or 2), gel.z = strands computed (0 = all)
fn nSegs() -> u32 { let st = max(u32(H.gel.y), 1u); return ((H.P - 1u) * H.sub + st - 1u) / st; }
// render point i of strand s (H.sub render points per guide segment): a Catmull-Rom curve through the
// blended guide points, plus the strand's own offset and stray, plus waves or curls (offsets about the
// curve, phase shared by strands of the same first guide so curls form ringlets); then pushed out
fn pointAt(s: u32, i: u32) -> vec3<f32> {
  let a = strands[3u * s]; let b = strands[3u * s + 1u]; let c = strands[3u * s + 2u];
  let u = min(f32(i * max(u32(H.gel.y), 1u)) / f32(H.sub), f32(H.P - 1u)); let i1 = min(u32(floor(u)), H.P - 2u); let f = u - f32(i1);
  let P0 = blendAt(s, max(i1, 1u) - 1u); let P1 = blendAt(s, i1); let P2 = blendAt(s, i1 + 1u); let P3 = blendAt(s, min(i1 + 2u, H.P - 1u));
  let f2 = f * f; let f3 = f2 * f;
  var base = 0.5 * (2.0 * P1 + (P2 - P0) * f + (2.0 * P0 - 5.0 * P1 + 4.0 * P2 - P3) * f2 + (3.0 * P1 - P0 - 3.0 * P2 + P3) * f3);
  let t = u / f32(H.P - 1u);
  // gel (H.gel.x, 0-1): strands clump onto their nearest guide toward the tip (combed bundles), and
  // lose their stray and most of their root offset along the length
  let gel = H.gel.x;
  if (gel > 0.0 && s < H.nStrands) {
    let g0 = u32(a.x);
    let Q0 = guideAt(g0, max(i1, 1u) - 1u); let Q1 = guideAt(g0, i1); let Q2 = guideAt(g0, i1 + 1u); let Q3 = guideAt(g0, min(i1 + 2u, H.P - 1u));
    let own = 0.5 * (2.0 * Q1 + (Q2 - Q0) * f + (2.0 * Q0 - 5.0 * Q1 + 4.0 * Q2 - Q3) * f2 + (3.0 * Q1 - Q0 - 3.0 * Q2 + Q3) * f3);
    base = mix(base, own, 0.3 * gel * smoothstep(0.0, 0.5, t));   // light: strong clumps read as spikes
  }
  // each strand strays a little from the blend, more toward the tip (seeds in a.w and b.w)
  let ang = 6.2832 * a.w; let j = vec3<f32>(cos(ang), 0.35 * sin(13.0 * b.w), sin(ang)) * H.jitter * t * t * (1.0 - 0.9 * gel);
  let M = F.skin[H.headJoint];
  if (s >= H.nStrands) { return pushOut(s, base); }   // a mass ribbon: the guide's own curve
  // the root offset fades along the strand; a ponytail's (colour.w = its tie's t < 1) all gone at the tie, so
  // every strand goes into the band (Dave, 4 Dec: at 70% there, strands stuck up out of it)
  let fade = select(1.0 - mix(0.7, 0.9, gel) * t, max(0.0, 1.0 - t / max(H.colour.w, 0.05)), H.colour.w < 1.0);
  var x = base + (M * vec4<f32>(c.xyz * fade + j, 0.0)).xyz;
  if (H.curl.x > 0.0 || H.curl.z > 0.0) {
    let d = 0.5 * ((P2 - P0) + 2.0 * (2.0 * P0 - 5.0 * P1 + 4.0 * P2 - P3) * f + 3.0 * (3.0 * P1 - P0 - 3.0 * P2 + P3) * f2);
    let T = normalize(d + vec3<f32>(1e-7));
    var Nv = cross(T, M[0].xyz); if (length(Nv) < 0.2) { Nv = cross(T, M[1].xyz); }
    Nv = normalize(Nv); let Bv = cross(T, Nv);
    let phase = 6.2832 * fract(a.x * 0.618034) + 0.6 * b.w;
    let arc = t * H.shape.x; let env = smoothstep(0.0, 0.12, t);
    // curl: a helix about the strand; radius +-30% and tightness +-15% per strand (all alike looked like springs)
    let pc = 6.2832 * H.curl.y * (0.85 + 0.3 * fract(b.w * 5.3)) * arc + phase;
    x += H.curl.x * (0.7 + 0.6 * fract(a.w * 3.7)) * env * (cos(pc) * Nv + sin(pc) * Bv);
    // wave: a sine in one plane, nearly in step across neighbouring clumps (independent phases looked crimped)
    x += H.curl.z * env * sin(6.2832 * H.curl.w * arc + 1.2 * fract(a.x * 0.618034) + 0.3 * b.w) * Nv;
  }
  if (gel > 0.0) { x = layDown(x, 0.004 + 0.003 * t, 0.9 * gel * smoothstep(0.0, 0.3, t)); }
  return pushOut(s, x);
}
// H3+: each render point computed once (the strand shader read it 18 times over: three points per
// vertex, six vertices per point; curls made that 13.5 ms a frame)
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let nPts = nSegs() + 1u; let idx = gid.x;
  let nS = select(arrayLength(&strands) / 3u, u32(H.gel.z), H.gel.z > 0.0);
  if (idx >= nS * nPts) { return; }
  pts[idx] = vec4<f32>(pointAt(idx / nPts, idx % nPts), 0.0);
}
`;

const HAIR_WGSL = /* wgsl */`
struct View { viewProj: mat4x4<f32>, eye: vec4<f32>, rest: array<vec4<f32>, 4> };
struct Frame { skin: array<mat4x4<f32>, 4>, nv: u32, nj: u32, pad0: u32, pad1: u32 };
struct Params { colour: vec4<f32>, P: u32, headJoint: u32, width: f32, jitter: f32, world: u32, nColl: u32, sub: u32, nStrands: u32, curl: vec4<f32>, shape: vec4<f32>, mass: vec4<f32>, thick: vec4<f32>, gel: vec4<f32>, torso: mat4x4<f32> };
// shape = (strand length m, head centre xyz in bind space); mass = (ribbon width m, inset m, shade, 0)
// curl = (curl radius m, curl turns per m, wave amplitude m, wave cycles per m); shape.x = strand length (m)
// colliders (as js/hair-sim.js): k = (kind 0 ellipsoid / 1 frustum, joint or -1 for the world); ellipsoid p0 = centre, p1 = radii;
// frustum p0 = (a, ra), p1 = (b, rb); in bind space, moved by that joint's matrix
// kind 2: a skin grid (signed distance): p0 = (origin, cell), p1 = (dims, margin), k.z = which texture
struct Coll { k: vec4<f32>, p0: vec4<f32>, p1: vec4<f32> };
@group(0) @binding(0) var<uniform> U: View;
@group(0) @binding(3) var<storage, read> strands: array<vec4<f32>>;  // 3 per strand: guide ids, weights + seed, root offset + shade
@group(0) @binding(4) var<uniform> H: Params;
@group(0) @binding(10) var<storage, read> pts: array<vec4<f32>>;      // from the compute pass
struct VOut { @builtin(position) pos: vec4<f32>, @location(0) wp: vec3<f32>, @location(1) tan: vec3<f32>, @location(2) t: f32, @location(3) shade: f32, @location(4) edge: f32, @location(5) tipF: f32, @location(6) cov: f32 };
// level of detail (L1): gel.y = guide segments per render segment (1 or 2), gel.z = strands computed (0 = all)
fn nSegs() -> u32 { let st = max(u32(H.gel.y), 1u); return ((H.P - 1u) * H.sub + st - 1u) / st; }
@vertex fn vs(@builtin(vertex_index) vi: u32) -> VOut {
  let nSeg = nSegs(); let per = 6u * nSeg; let s = vi / per; let r = vi % per; let seg = r / 6u; let k = r % 6u;
  // two triangles per segment: (0 -) (0 +) (1 -) | (1 -) (0 +) (1 +)
  var p = seg; if (k == 2u || k == 3u || k == 5u) { p = seg + 1u; }
  var sgn = -1.0; if (k == 1u || k == 4u || k == 5u) { sgn = 1.0; }
  let o0 = s * (nSeg + 1u);
  let x = pts[o0 + p].xyz;
  let pa = pts[o0 + max(p, 1u) - 1u].xyz;
  let pb = pts[o0 + min(p + 1u, nSeg)].xyz;
  let T = normalize(pb - pa);
  let side = normalize(cross(T, normalize(U.eye.xyz - x)));
  let t = f32(p) / f32(nSeg);
  let tipEnd = 0.75 + 0.25 * fract(strands[3u * s].w * 7.31);   // ragged ends: strands stop between 75% and 100% of the length
  // thicker hair (Dave, 30 Nov): wider strips toward the root cover the scalp without more strands
  let rootW = 1.0 + (H.thick.x - 1.0) * (1.0 - smoothstep(0.0, max(H.thick.y, 1e-3), t));
  var w = H.width * H.thick.z * rootW * (1.0 - 0.75 * t) * strands[3u * s + 2u].w * select(0.0, 1.0, t <= tipEnd + 0.001);
  // L1: a minimum width on screen, |mass.w| pixels (gel.w = a pixel's size in m per unit of clip w): strands
  // thinner than a pixel let the background through and alias at a distance. mass.w < 0: the widened strip's
  // opacity falls by the widening (its coverage kept); > 0: opaque.
  var cov = 1.0;
  let mp = abs(H.mass.w);
  if (mp > 0.0 && w > 0.0) {
    let wmin = 0.5 * mp * H.gel.w * (U.viewProj * vec4<f32>(x, 1.0)).w;
    if (w < wmin) { if (H.mass.w < 0.0) { cov = w / wmin; } w = wmin; }
  }
  var o: VOut;
  o.wp = x + side * w * sgn;
  o.pos = U.viewProj * vec4<f32>(o.wp, 1.0);
  o.tan = T; o.t = t; o.shade = strands[3u * s + 1u].w; o.edge = sgn; o.tipF = t / tipEnd; o.cov = cov;
  return o;
}
@fragment fn fs(i: VOut) -> @location(0) vec4<f32> {
  // Kajiya-Kay: diffuse from sin(T, L), two highlights (white, shifted toward the root; tinted, toward the tip)
  let T = normalize(i.tan); let v = normalize(U.eye.xyz - i.wp);
  let L1 = normalize(vec3<f32>(0.55, 0.65, 0.75)); let L2 = normalize(vec3<f32>(-0.7, 0.2, 0.5));
  let base = 0.42 * (1.0 - 0.15 * H.gel.x) * H.colour.rgb * (0.75 + 0.5 * i.shade) * mix(0.45 + 0.1 * clamp(H.thick.x - 1.0, 0.0, 2.0), 1.0, smoothstep(0.0, 0.25, i.t))   // darker at the root (occlusion); less so for wide roots, which darken more area
    * mix(1.0, H.thick.w, i.edge * i.edge);   // a wide strip reads as a round bundle, darker at its edges
  var col = vec3<f32>(0.0);
  let lights = array<vec3<f32>, 2>(L1, L2); let cols = array<vec3<f32>, 2>(vec3<f32>(1.0, 0.96, 0.9) * 2.0, vec3<f32>(0.55, 0.62, 0.75) * 0.8);
  for (var k = 0; k < 2; k++) {
    let L = lights[k]; let tl = dot(T, L);
    col += cols[k] * base * mix(0.25, 1.0, sqrt(max(0.0, 1.0 - tl * tl)));
    let h = normalize(L + v);
    let t1 = dot(T, h) + 0.08; let t2 = dot(T, h) - 0.1;
    // highlights weaker and wider than at first (Dave, 28 Nov: too shiny)
    // the white highlight scales with the hair's brightness: on dark hair a fixed one showed as pale streaks
    let sh = min(1.0, 0.25 + 3.0 * dot(base, vec3<f32>(0.3, 0.6, 0.1)));
    // gel: a wet look, the white highlight sharper and stronger
    col += cols[k] * (mix(0.035, 0.11, H.gel.x) * sh * pow(sqrt(max(0.0, 1.0 - t1 * t1)), mix(40.0, 140.0, H.gel.x)) + 0.06 * base * pow(sqrt(max(0.0, 1.0 - t2 * t2)), 12.0));
  }
  col += base * 0.12;
  // soft edges (alpha-to-coverage with the 4x MSAA: alpha picks how many of a pixel's samples the strip
  // covers, no sorting): opacity falls off across the strip's outer part and toward the tip. Only on
  // strips more than ~1.5 px wide on screen: a thinner one is already softened by its sample coverage,
  // and its edge value at the pixel centre is extrapolated (it would vanish).
  let px = 2.0 / max(fwidth(i.edge), 1e-4);
  let across = mix(1.0, 1.0 - smoothstep(0.35, 1.0, abs(i.edge)), clamp((px - 1.5) / 2.0, 0.0, 1.0));
  let a = across * mix(1.0, 0.3, smoothstep(0.75, 1.0, i.tipF)) * i.cov;
  return vec4<f32>(pow(col / (1.0 + col * 0.15), vec3<f32>(1.0 / 2.2)), a);
}`;

/** Float32Array -> half floats (Uint16Array), for the rgba16float grid textures. */
function toHalf(f32) {
  const out = new Uint16Array(f32.length), fv = new Float32Array(1), iv = new Uint32Array(fv.buffer);
  for (let i = 0; i < f32.length; i++) {
    fv[0] = f32[i]; const x = iv[0], sign = (x >>> 16) & 0x8000; let e = ((x >>> 23) & 0xff) - 127 + 15, m = x & 0x7fffff;
    if (e <= 0) { out[i] = sign | (e < -10 ? 0 : ((m | 0x800000) >> (1 - e)) >> 13); continue; }
    if (e >= 31) { out[i] = sign | 0x7c00; continue; }
    out[i] = sign | ((e << 10) + ((m + 0x1000) >> 13));   // + : a rounding carry goes into the exponent
  }
  return out;
}

// the hair mass: a wide ribbon per guide, lying along the head (its side is across the guide and
// tangent to the head, from the head's centre), set in toward the head, shaded darker and plainly
const MASS_WGSL = /* wgsl */`
struct View { viewProj: mat4x4<f32>, eye: vec4<f32>, rest: array<vec4<f32>, 4> };
struct Frame { skin: array<mat4x4<f32>, 4>, nv: u32, nj: u32, pad0: u32, pad1: u32 };
struct Params { colour: vec4<f32>, P: u32, headJoint: u32, width: f32, jitter: f32, world: u32, nColl: u32, sub: u32, nStrands: u32, curl: vec4<f32>, shape: vec4<f32>, mass: vec4<f32>, thick: vec4<f32>, gel: vec4<f32>, torso: mat4x4<f32> };
@group(0) @binding(0) var<uniform> U: View;
@group(0) @binding(1) var<uniform> F: Frame;
@group(0) @binding(3) var<storage, read> strands: array<vec4<f32>>;
@group(0) @binding(4) var<uniform> H: Params;
@group(0) @binding(10) var<storage, read> pts: array<vec4<f32>>;
struct VOut { @builtin(position) pos: vec4<f32>, @location(0) n: vec3<f32>, @location(1) t: f32, @location(2) shade: f32 };
// level of detail (L1): gel.y = guide segments per render segment (1 or 2), gel.z = strands computed (0 = all)
fn nSegs() -> u32 { let st = max(u32(H.gel.y), 1u); return ((H.P - 1u) * H.sub + st - 1u) / st; }
@vertex fn vs(@builtin(vertex_index) vi: u32) -> VOut {
  let nSeg = nSegs(); let per = 6u * nSeg; let s = H.nStrands + vi / per; let r = vi % per; let seg = r / 6u; let k = r % 6u;
  var p = seg; if (k == 2u || k == 3u || k == 5u) { p = seg + 1u; }
  var sgn = -1.0; if (k == 1u || k == 4u || k == 5u) { sgn = 1.0; }
  let o0 = s * (nSeg + 1u);
  let x = pts[o0 + p].xyz; let T = normalize(pts[o0 + min(p + 1u, nSeg)].xyz - pts[o0 + max(p, 1u) - 1u].xyz);
  let c = (F.skin[H.headJoint] * vec4<f32>(H.shape.yzw, 1.0)).xyz;
  var out = x - c; out = normalize(out - dot(out, T) * T);                       // outward, across the guide
  let side = normalize(cross(T, out));
  let t = f32(p) / f32(nSeg);
  let w = H.mass.x * smoothstep(0.0, 0.2, t) * (1.0 - 0.45 * t) * select(0.0, 1.0, t <= 0.85);   // narrow at the root (the drape is there), short of the ragged tips
  var o: VOut;
  o.pos = U.viewProj * vec4<f32>(x - out * H.mass.y + side * w * sgn, 1.0);
  o.n = out; o.t = t; o.shade = strands[3u * s + 2u].w;
  return o;
}
@fragment fn fs(i: VOut, @builtin(front_facing) front: bool) -> @location(0) vec4<f32> {
  var n = normalize(i.n);
  let L1 = normalize(vec3<f32>(0.55, 0.65, 0.75)); let L2 = normalize(vec3<f32>(-0.7, 0.2, 0.5));
  let base = 0.42 * H.colour.rgb * H.mass.z * i.shade * mix(0.6, 1.0, smoothstep(0.0, 0.3, i.t));
  let col = base * (2.0 * max((dot(n, L1) + 0.5) / 1.5, 0.0) + 0.8 * max((dot(n, L2) + 0.5) / 1.5, 0.0) + 0.12);
  return vec4<f32>(pow(col / (1.0 + col * 0.15), vec3<f32>(1.0 / 2.2)), 1.0);
}`;

// the ponytail's band: a squashed torus about the tie (procedural, 6 x 32 x 12 vertices), carried by the head joint
const BAND_WGSL = /* wgsl */`
struct View { viewProj: mat4x4<f32>, eye: vec4<f32>, rest: array<vec4<f32>, 4> };
struct Frame { skin: array<mat4x4<f32>, 4>, nv: u32, nj: u32, pad0: u32, pad1: u32 };
struct Band { centre: vec4<f32>, axis: vec4<f32>, u: vec4<f32>, v: vec4<f32>, dims: vec4<f32>, colour: vec4<f32>, hair: vec4<f32> };   // dims: R, a (half width along the axis), b (radial), head joint
@group(0) @binding(0) var<uniform> U: View;
@group(0) @binding(1) var<uniform> F: Frame;
@group(0) @binding(2) var<uniform> B: Band;
struct VOut { @builtin(position) pos: vec4<f32>, @location(0) n: vec3<f32>, @location(1) wp: vec3<f32>, @location(2) @interpolate(flat) plug: f32 };
const NA = 32u; const NT = 12u;
@vertex fn vs(@builtin(vertex_index) vi: u32) -> VOut {
  let M = F.skin[u32(B.dims.w)];
  if (vi >= 6u * NA * NT) {   // the plug: a hair-coloured disc across the ring's hole, both faces (the hair inside, seen end on)
    let r = vi - 6u * NA * NT; let tri = r / 3u; let k3 = r % 3u;
    var ph = 0.0; var rr = 0.0;
    if (k3 == 1u) { ph = 6.2831853 * f32(tri % NA) / f32(NA); rr = 1.0; }
    if (k3 == 2u) { ph = 6.2831853 * f32(tri % NA + 1u) / f32(NA); rr = 1.0; }
    let side = select(-1.0, 1.0, tri < NA);
    let p = B.centre.xyz + rr * B.dims.x * (cos(ph) * B.u.xyz + side * sin(ph) * B.v.xyz) + side * 0.0005 * B.axis.xyz;
    let w = (M * vec4<f32>(p, 1.0)).xyz;
    var o: VOut; o.pos = U.viewProj * vec4<f32>(w, 1.0); o.n = normalize((M * vec4<f32>(side * B.axis.xyz, 0.0)).xyz); o.wp = w; o.plug = 1.0; return o;
  }
  let q = vi / 6u; let k = vi % 6u; var i = q / NT; var j = q % NT;
  if (k == 1u || k == 4u || k == 5u) { i = i + 1u; }
  if (k == 2u || k == 3u || k == 5u) { j = j + 1u; }
  let ph = 6.2831853 * f32(i) / f32(NA); let th = 6.2831853 * f32(j) / f32(NT);
  let rad = cos(ph) * B.u.xyz + sin(ph) * B.v.xyz;
  let p = B.centre.xyz + (B.dims.x + B.dims.z * cos(th)) * rad + B.dims.y * sin(th) * B.axis.xyz;
  let n = normalize(cos(th) / B.dims.z * rad + sin(th) / B.dims.y * B.axis.xyz);
  let w = (M * vec4<f32>(p, 1.0)).xyz;
  var o: VOut; o.pos = U.viewProj * vec4<f32>(w, 1.0); o.n = normalize((M * vec4<f32>(n, 0.0)).xyz); o.wp = w; o.plug = 0.0; return o;
}
@fragment fn fs(i: VOut) -> @location(0) vec4<f32> {
  let n = normalize(i.n); let V = normalize(U.eye.xyz - i.wp);
  let L1 = normalize(vec3<f32>(0.55, 0.65, 0.75)); let L2 = normalize(vec3<f32>(-0.7, 0.2, 0.5));
  let dif = 1.6 * max(dot(n, L1), 0.0) + 0.6 * max(dot(n, L2), 0.0) + 0.25;
  let spec = 0.25 * pow(max(dot(n, normalize(L1 + V)), 0.0), 24.0) * (1.0 - i.plug);   // a soft fabric sheen
  let col = mix(B.colour.rgb, 0.45 * B.hair.rgb, i.plug) * dif + vec3<f32>(spec);
  return vec4<f32>(pow(col / (1.0 + col * 0.15), vec3<f32>(1.0 / 2.2)), 1.0);
}`;

// the guide physics on the GPU (30 Nov; js/hair-sim.js step for step): one invocation per guide, its points
// in private arrays for all of this frame's substeps; writes the state (x, x_prev, x before the last step)
// and the display guides (between the last two steps). Colliders as the strands' push (C, sdf0/1), each
// in the head's or the neck's matrix, interpolated across the substeps like the CPU version.
const SIM_WGSL = /* wgsl */`
struct SimU { pH: mat4x4<f32>, cH: mat4x4<f32>, pN: mat4x4<f32>, cN: mat4x4<f32>, a: vec4<f32>, b: vec4<f32>, c: vec4<u32>, d: vec4<u32>, pT: mat4x4<f32>, cT: mat4x4<f32> };   // pT, cT: the body's torso (B3m; identity without a body)
// a = (damping, gravity dt^2, stiffRoot, stiffTip); b = (ftlDamping, maxMove, friction, display fraction)
// c = (G, P, substeps, reset); d = (head joint, neck joint, colliders, 0)
struct Coll { k: vec4<f32>, p0: vec4<f32>, p1: vec4<f32> };
@group(0) @binding(0) var<uniform> S: SimU;
@group(0) @binding(1) var<storage, read> rest: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read_write> state: array<vec4<f32>>;   // [x | x_prev | x0], G * P each
@group(0) @binding(3) var<storage, read> lens: array<f32>;
@group(0) @binding(4) var<storage, read> gpin: array<u32>;               // held points | skipped colliders << 8
@group(0) @binding(5) var<storage, read_write> outG: array<vec4<f32>>;
@group(0) @binding(6) var<uniform> C: array<Coll, 4>;
@group(0) @binding(7) var sdf0: texture_3d<f32>;
@group(0) @binding(8) var sdf1: texture_3d<f32>;
@group(0) @binding(11) var sdf2: texture_3d<f32>;
@group(0) @binding(9) var sdfSamp: sampler;
var<private> x: array<vec3<f32>, 32>;
var<private> xp: array<vec3<f32>, 32>;
var<private> x0: array<vec3<f32>, 32>;
var<private> dd: array<vec3<f32>, 32>;
var<private> Mh: mat4x4<f32>;
var<private> Mn: mat4x4<f32>;
var<private> Mt: mat4x4<f32>;
fn frameOf(j: f32) -> mat4x4<f32> {
  if (j < -1.5) { return Mt; }
  if (j < 0.0) { return mat4x4<f32>(1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0, 1.0); }
  if (u32(j) == S.d.y) { return Mn; }
  return Mh;
}
fn collide(i: u32, skip: u32, fr: f32) {
  for (var c = 0u; c < S.d.z; c++) {
    if (((skip >> c) & 1u) == 1u) { continue; }
    let cc = C[c]; let M = frameOf(cc.k.y);
    let R = mat3x3<f32>(M[0].xyz, M[1].xyz, M[2].xyz); let t = M[3].xyz;
    let l = transpose(R) * (x[i] - t) / dot(R[0], R[0]); var q = l; var hit = false;   // (scaled rotation: GNM on a body)
    if (cc.k.x > 1.5) {
      let uvw = ((l - cc.p0.xyz) / cc.p0.w + 0.5) / cc.p1.xyz;
      if (all(uvw > vec3<f32>(0.0)) && all(uvw < vec3<f32>(1.0))) {
        var g = textureSampleLevel(sdf0, sdfSamp, uvw, 0.0);
        if (cc.k.z > 1.5) { g = textureSampleLevel(sdf2, sdfSamp, uvw, 0.0); } else if (cc.k.z > 0.5) { g = textureSampleLevel(sdf1, sdfSamp, uvw, 0.0); }
        let nl = length(g.xyz);
        if (g.w < cc.p1.w && nl >= 0.02) { q = l + g.xyz / nl * (cc.p1.w - g.w) * min(1.0, nl); hit = true; }
      }
    } else if (cc.k.x < 0.5) {
      let u = (l - cc.p0.xyz) / cc.p1.xyz; let r = length(u);
      if (r < 1.0 && r > 1e-9) { q = cc.p0.xyz + u / r * cc.p1.xyz; hit = true; }
    } else {
      let e = cc.p1.xyz - cc.p0.xyz; let sa = clamp(dot(l - cc.p0.xyz, e) / dot(e, e), 0.0, 1.0);
      let rr = mix(cc.p0.w, cc.p1.w, sa); let ap = cc.p0.xyz + sa * e; let dv = l - ap; let dl = length(dv);
      if (dl < rr && dl > 1e-9) { q = ap + dv / dl * rr; hit = true; }
    }
    if (hit) { x[i] += R * (q - l); if (fr > 0.0) { xp[i] += fr * (x[i] - xp[i]); } }
  }
}
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let G = S.c.x; let P = S.c.y; let g = id.x; if (g >= G) { return; }
  let base = g * P; let N = G * P; let pn = max(2u, gpin[g] & 255u); let skip = gpin[g] >> 8u;
  if (S.c.w == 1u) {   // reset: every point at rest under the head matrix
    for (var i = 0u; i < P; i++) { let r = rest[base + i]; let w = vec4<f32>((S.cH * vec4<f32>(r.xyz, 1.0)).xyz, r.w); state[base + i] = w; state[N + base + i] = w; state[2u * N + base + i] = w; outG[base + i] = w; }
    return;
  }
  for (var i = 0u; i < P; i++) { x[i] = state[base + i].xyz; xp[i] = state[N + base + i].xyz; x0[i] = state[2u * N + base + i].xyz; }
  let n = S.c.z;
  for (var s = 1u; s <= n; s++) {
    let f = f32(s) / f32(n);
    Mh = S.pH + (S.cH - S.pH) * f; Mn = S.pN + (S.cN - S.pN) * f; Mt = S.pT + (S.cT - S.pT) * f;
    for (var i = 0u; i < P; i++) {
      x0[i] = x[i];
      let tg = (Mh * vec4<f32>(rest[base + i].xyz, 1.0)).xyz;
      if (i < pn) { xp[i] = x[i]; x[i] = tg; continue; }
      let t = f32(i - pn + 2u) / f32(P - pn + 1u); let stiff = S.a.z * (1.0 - t) * (1.0 - t) + S.a.w;
      var v = (x[i] - xp[i]) * S.a.x + vec3<f32>(0.0, S.a.y, 0.0); v = clamp(v, vec3<f32>(-S.b.y), vec3<f32>(S.b.y));
      xp[i] = x[i]; x[i] += v + stiff * (tg - x[i] - v);
    }
    for (var i = 0u; i < P; i++) { dd[i] = vec3<f32>(0.0); }
    let passes = select(1u, 2u, S.d.z > 0u);
    for (var ps = 0u; ps < passes; ps++) {
      if (S.d.z > 0u) { for (var i = pn; i < P; i++) { collide(i, skip, select(0.0, S.b.z, ps == 0u)); } }
      for (var i = pn - 1u; i < P; i++) {
        let dv = x[i] - x[i - 1u]; let l = max(length(dv), 1e-9); let nx = x[i - 1u] + dv * (lens[base + i] / l);
        dd[i] += nx - x[i]; x[i] = nx;
      }
    }
    for (var i = pn; i + 1u < P; i++) { xp[i] += S.b.x * dd[i + 1u]; }
  }
  for (var i = 0u; i < P; i++) {
    let w = rest[base + i].w;
    state[base + i] = vec4<f32>(x[i], w); state[N + base + i] = vec4<f32>(xp[i], w); state[2u * N + base + i] = vec4<f32>(x0[i], w);
    outG[base + i] = vec4<f32>(x0[i] + (x[i] - x0[i]) * S.b.w, w);
  }
}`;

export class Hair {
  constructor(renderer) {
    this.r = renderer; const d = renderer.device;
    // (one sample a pixel, js/mesh-gpu.js samplesCost: a strip's softness is scattered over the pixels in place of the samples)
    const mod = d.createShaderModule({ code: renderer.sampleCount > 1 ? HAIR_WGSL : HAIR_WGSL.replace('* i.cov;\n', '* i.cov;\n  if (a < fract(52.9829189 * fract(dot(i.pos.xy, vec2<f32>(0.06711056, 0.00583715))))) { discard; }\n') });
    this.cpipe = d.createComputePipeline({ layout: 'auto', compute: { module: d.createShaderModule({ code: HAIR_COMPUTE_WGSL }), entryPoint: 'main' } });
    const mm = d.createShaderModule({ code: MASS_WGSL });
    this.massPipe = d.createRenderPipeline({ layout: 'auto', vertex: { module: mm, entryPoint: 'vs' }, fragment: { module: mm, entryPoint: 'fs', targets: [{ format: renderer.format }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' }, multisample: { count: renderer.sampleCount },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' } });
    // two strip pipelines: soft edges (alpha-to-coverage, the default) and hard; one layout for both
    const hairDesc = (a2c) => ({ vertex: { module: mod, entryPoint: 'vs' }, fragment: { module: mod, entryPoint: 'fs', targets: [{ format: renderer.format }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' }, multisample: { count: renderer.sampleCount, alphaToCoverageEnabled: a2c && renderer.sampleCount > 1 },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' } });
    this.hairLayout = d.createPipelineLayout({ bindGroupLayouts: [d.createBindGroupLayout({ entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      { binding: 3, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      { binding: 4, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      { binding: 10, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } }] })] });
    this.pipeSoft = d.createRenderPipeline({ ...hairDesc(true), layout: this.hairLayout });
    this.pipeHard = d.createRenderPipeline({ ...hairDesc(false), layout: this.hairLayout });
    this.pipe = this.pipeSoft; this.soft = true;   // this.soft = false: the hard strips as before
    this.params = d.createBuffer({ size: 192, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.collBuf = d.createBuffer({ size: 4 * 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.sampler = d.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge', addressModeW: 'clamp-to-edge' });
    this.sdfTex = [0, 1, 2].map(() => d.createTexture({ size: [1, 1, 1], dimension: '3d', format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST }));
    const bm = d.createShaderModule({ code: BAND_WGSL });
    this.bandPipe = d.createRenderPipeline({ layout: 'auto', vertex: { module: bm, entryPoint: 'vs' }, fragment: { module: bm, entryPoint: 'fs', targets: [{ format: renderer.format }] },
      primitive: { topology: 'triangle-list', cullMode: 'back' }, multisample: { count: renderer.sampleCount },
      depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' } });
    this.simPipe = d.createComputePipeline({ layout: 'auto', compute: { module: d.createShaderModule({ code: SIM_WGSL }), entryPoint: 'main' } });
    this.simU = d.createBuffer({ size: 448, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.gpuPhysics = !/[?&]cpuhair=1/.test(globalThis.location?.search || '');   // the guide physics on the GPU (?cpuhair=1: js/hair-sim.js)
    this.bandBuf = d.createBuffer({ size: 112, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }); this.band = false;
    this.on = true; this.n = 0; this.physics = true; this.sim = null;
  }

  /** The ponytail's band (none for other styles): its torus about the tie, in the hair band colour for hair colour c. */
  writeBand(c) {
    const t = this.g?.tie, b = this.style?.tie?.band; this.band = !!(t && b); if (!this.band) return;
    const a = t.axis, u = [1, 0, 0], v = [a[1] * u[2] - a[2] * u[1], a[2] * u[0] - a[0] * u[2], a[0] * u[1] - a[1] * u[0]], vl = Math.hypot(...v), v1 = v.map((x) => x / vl);
    const u1 = [v1[1] * a[2] - v1[2] * a[1], v1[2] * a[0] - v1[0] * a[2], v1[0] * a[1] - v1[1] * a[0]];
    const c0 = t.c.map((x, k) => x + a[k] * 0.003);   // just past the tie, where the hair is gathered
    this.r.device.queue.writeBuffer(this.bandBuf, 0, new Float32Array([...c0, 0, ...a, 0, ...u1, 0, ...v1, 0, b.R, b.a, b.b, this.headJoint, ...bandColour(c), 1, ...c, 1]));
  }

  /** Groom `style` on the head with `identity`; returns timing and counts. */
  setStyle(head, identity, style, seed = 1) {
    const t0 = performance.now(), g = groom(head, identity, style, seed), d = this.r.device, ms = performance.now() - t0;
    this.g = g; this.style = style;
    this.guideBuf?.destroy(); this.strandBuf?.destroy(); this.maskBuf?.destroy();
    this.guideBuf = this.r.storage(g.guides); this.strandBuf = this.r.storage(g.strands); this.maskBuf = this.r.storage(g.masks);
    const cb = new Float32Array(48), jn = (fr) => (fr === 'world' ? -1 : fr === 'torso' ? -2 : head.meta.jointNames.indexOf(fr));
    let ti = 0;
    g.colliders.slice(0, 4).forEach((c, i) => {
      if (c.shape === 'sdf') {   // upload the grid as a 3D texture (half floats; normal xyz, distance w)
        const [nx, ny, nz] = c.dims, tex = d.createTexture({ size: [nx, ny, nz], dimension: '3d', format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
        d.queue.writeTexture({ texture: tex }, toHalf(c.data), { bytesPerRow: nx * 8, rowsPerImage: ny }, [nx, ny, nz]);
        this.sdfTex[ti]?.destroy(); this.sdfTex[ti] = tex;
        cb.set([2, jn(c.frame), ti, 0, ...c.origin, c.cell, ...c.dims, c.margin], 12 * i); ti++;
      } else cb.set(c.shape === 'ellipsoid' ? [0, jn(c.frame), 0, 0, ...c.centre, 0, ...c.radii, 0] : [1, jn(c.frame), 0, 0, ...c.a, c.ra, ...c.b, c.rb], 12 * i);
    });
    d.queue.writeBuffer(this.collBuf, 0, cb);
    this.sim = new HairSim(g.guides, g.G, g.P, { ...(style.sim || {}), ...(this.simOpts || {}), pin: g.pin }, g.colliders); this.simBase = { stiffRoot: this.sim.o.stiffRoot, stiffTip: this.sim.o.stiffTip }; this.neckJoint = head.meta.jointNames.indexOf('neck'); this.headJoint = head.meta.jointNames.indexOf('head');
    const pr = new ArrayBuffer(128), f = new Float32Array(pr), u = new Uint32Array(pr);
    f.set([...style.colour, this.tieT(style, g)], 0); u[4] = g.P; u[5] = head.meta.jointNames.indexOf('head'); f[6] = style.width; f[7] = style.jitter ?? 0.008; u[9] = this.pushOut === false ? 0 : Math.min(4, g.colliders.length);
    const sub = style.sub ?? 1; u[10] = sub; f.set([style.curl?.radius ?? 0, style.curl?.turnsPerM ?? 0, style.wave?.amp ?? 0, style.wave?.cyclesPerM ?? 0, typeof style.length === 'number' ? style.length : 0.06, ...g.centre], 12);
    u[11] = g.NS; const mo = style.massOpts || {}; f.set([mo.width ?? 0.014, mo.inset ?? 0.005, mo.shade ?? 0.7, 0], 20); f.set(this.thickParams(style), 24); this.gel ??= style.gel ?? 0; f[28] = this.gel;
    d.queue.writeBuffer(this.params, 0, pr);
    this.applyGelSim();
    // the GPU physics' buffers: rest guides, state (x, x_prev, x0), segment lengths, held points | skipped colliders
    this.restBuf?.destroy(); this.stateBuf?.destroy(); this.lenBuf?.destroy(); this.pinBuf?.destroy();
    const NC = g.colliders.length, gp = new Uint32Array(g.G);
    for (let q = 0; q < g.G; q++) { let m = 0; for (let c = 0; c < NC; c++) if (this.sim.skip[q * NC + c]) m |= 1 << c; gp[q] = (g.pin ? g.pin[q] : 2) | (m << 8); }
    this.restBuf = this.r.storage(g.guides); this.stateBuf = this.r.storage(new Float32Array(g.G * g.P * 12)); this.lenBuf = this.r.storage(this.sim.len); this.pinBuf = this.r.storage(gp);
    this.gs = null;   // reset on the next update
    this.nPts = (g.NS + g.NM) * ((g.P - 1) * sub + 1);
    this.ptsBuf?.destroy(); this.ptsBuf = d.createBuffer({ size: this.nPts * 16, usage: GPUBufferUsage.STORAGE });
    const B = (buffer) => ({ buffer });
    this.sbg = d.createBindGroup({ layout: this.simPipe.getBindGroupLayout(0), entries: [[0, B(this.simU)], [1, B(this.restBuf)], [2, B(this.stateBuf)], [3, B(this.lenBuf)], [4, B(this.pinBuf)], [5, B(this.guideBuf)], [6, B(this.collBuf)],
      [7, this.sdfTex[0].createView()], [8, this.sdfTex[1].createView()], [9, this.sampler], [11, this.sdfTex[2].createView()]].map(([binding, resource]) => ({ binding, resource })) });
    this.cbg = d.createBindGroup({ layout: this.cpipe.getBindGroupLayout(0), entries: [[1, B(this.r.frameBuf)], [2, B(this.guideBuf)], [3, B(this.strandBuf)], [4, B(this.params)], [5, B(this.collBuf)], [6, B(this.maskBuf)],
      [7, this.sdfTex[0].createView()], [8, this.sdfTex[1].createView()], [9, this.sampler], [10, B(this.ptsBuf)], [11, this.sdfTex[2].createView()]].map(([binding, resource]) => ({ binding, resource })) });
    this.bg = d.createBindGroup({ layout: this.pipe.getBindGroupLayout(0), entries: [[0, B(this.r.viewBuf)], [3, B(this.strandBuf)], [4, B(this.params)], [10, B(this.ptsBuf)]].map(([binding, resource]) => ({ binding, resource })) });
    this.n = g.NS * 6 * (g.P - 1) * sub; this.nMass = g.NM * 6 * (g.P - 1) * sub; this.world = -1;
    this.mbg = d.createBindGroup({ layout: this.massPipe.getBindGroupLayout(0), entries: [[0, B(this.r.viewBuf)], [1, B(this.r.frameBuf)], [3, B(this.strandBuf)], [4, B(this.params)], [10, B(this.ptsBuf)]].map(([binding, resource]) => ({ binding, resource })) });
    this.bandBg ??= d.createBindGroup({ layout: this.bandPipe.getBindGroupLayout(0), entries: [[0, B(this.r.viewBuf)], [1, B(this.r.frameBuf)], [2, B(this.bandBuf)]].map(([binding, resource]) => ({ binding, resource })) });
    this.writeBand(style.colour);
    this.r.setHairDrape(g.drape, style.colour); this.r.setExpressionFreeze(g.drape);   // expressions leave the scalp under the hair alone
    this.pxScale = null; this.applyLod();
    return { groomMs: Math.round(ms), guides: g.G, strands: g.NS, points: g.P, vertices: this.n };
  }

  /** L1, level of detail (Dave, 29 Nov): 'near' (the style as groomed), 'mid' or 'far'. The strands are in
   *  random order, so the first `frac` of them are an even subset; they are drawn `width` times wider, with
   *  one render point per guide point (`sub` 1) and, at `stride` 2, every other guide point. The guides
   *  are simulated as before. HAIR_LOD holds the settings (tunable from the console). */
  /** Each frame (and for an off-size render): a pixel's size in m per unit of clip w, 2 / (canvas height x projection[1][1]). */
  setPixelScale(v) { if (v !== this.pxScale && this.style) { this.pxScale = v; this.r.device.queue.writeBuffer(this.params, 124, new Float32Array([v])); } }
  setLod(level) { if (level === this.lod) return; this.lod = level; this.applyLod(); }
  applyLod() {
    if (!this.g) return;
    const g = this.g, st = this.style, L = { ...HAIR_LOD.near, ...(HAIR_LOD[this.lod] || {}) }, d = this.r.device;
    const sub = L.sub ?? st.sub ?? 1, stride = L.stride ?? 1, nSeg = Math.ceil((g.P - 1) * sub / stride);
    const ns = Math.max(1, Math.round(g.NS * (L.frac ?? 1)));
    d.queue.writeBuffer(this.params, 24, new Float32Array([st.width * (L.width ?? 1)]));
    d.queue.writeBuffer(this.params, 40, new Uint32Array([sub]));
    d.queue.writeBuffer(this.params, 116, new Float32Array([stride, g.NM ? 0 : ns]));
    d.queue.writeBuffer(this.params, 92, new Float32Array([L.minPx ?? 0]));
    const th = this.thickParams(st); th[0] = 1 + (th[0] - 1) * (L.root ?? 1); d.queue.writeBuffer(this.params, 96, new Float32Array(th));   // root: how much of the style's root widening is kept
    this.n = ns * 6 * nSeg; this.nMass = g.NM * 6 * nSeg;
    this.lodPhysics = L.physics !== false;
    this.lodInfo = { level: this.lod || 'near', strands: ns, segments: nSeg, widthMul: L.width ?? 1, physics: this.lodPhysics };
  }

  /** width profile for the strips: the style's `thick` ({ root, len, mid, edge }) scaled by this.thickness (0 = thin as before, 1 = the style's, 2 = double) */
  thickParams(style) {
    const t = style.thick || {}, k = this.thickness ?? 1;
    return [1 + ((t.root ?? 1) - 1) * k, t.len ?? 0.3, 1 + ((t.mid ?? 1) - 1) * k, 1 - (1 - (t.edge ?? 0.7)) * Math.min(1, k)];
  }
  /** gel 0-1: clumped strands, no stray, a wet highlight, and stiffer physics (gelled hair barely moves) */
  setGel(k) {
    this.gel = k; if (!this.style) return;
    this.r.device.queue.writeBuffer(this.params, 112, new Float32Array([k])); this.applyGelSim();
  }
  applyGelSim() {
    if (!this.sim || !this.simBase) return; const k = this.gel ?? 0, b = this.simBase;
    this.sim.o.stiffRoot = Math.max(b.stiffRoot, b.stiffRoot + (0.9 - b.stiffRoot) * k);
    this.sim.o.stiffTip = Math.max(b.stiffTip, b.stiffTip + (0.6 - b.stiffTip) * k);
  }
  setThickness(k) { this.thickness = k; if (this.style) this.applyLod(); }
  /** A ponytail's tie as t along the strand (its guides' point K), else 1 (Params colour.w). */
  tieT(style, g) { return style.tie ? style.tie.K / (g.P - 1) : 1; }
  setColour(c) { if (!this.style) return; this.style = { ...this.style, colour: c }; this.writeBand(c); this.r.device.queue.writeBuffer(this.params, 0, new Float32Array([...c, this.tieT(this.style, this.g)])); this.r.setHairDrape(this.g.drape, c); }

  /** Each frame: advance the guides (elapsed seconds; skin = the renderer's joint matrices) and upload them. */
  update(elapsed, skin) {
    if (!this.sim || !this.n) return;
    // B3m: the body's torso frame (set by the page from Body.torso each frame; identity without a body)
    const torso = this.torso ?? IDENTITY4; this.r.device.queue.writeBuffer(this.params, 128, torso);
    const world = this.physics && this.lodPhysics !== false ? 1 : 0;
    if (world !== this.world) { this.world = world; this.r.device.queue.writeBuffer(this.params, 32, new Uint32Array([world])); if (!world) { this.r.device.queue.writeBuffer(this.guideBuf, 0, this.g.guides); this.sim.M = null; this.gs = null; } }
    if (!world) return;
    if (this.comparing) return;   // comparePhysics has the GPU state
    if (this.gpuPhysics && this.g.P <= 32) { this.updateGpu(elapsed, skin); return; }   // the shader's arrays hold 32 points
    this.sim.update(Math.min(elapsed, 0.1), { head: skin.subarray(16 * this.headJoint, 16 * this.headJoint + 16), neck: skin.subarray(16 * this.neckJoint, 16 * this.neckJoint + 16), torso });
    this.r.device.queue.writeBuffer(this.guideBuf, 0, this.sim.display());   // between the last two physics steps
  }

  /** The GPU physics' bookkeeping (the substep count and the display fraction, as HairSim.update); the
   *  dispatch goes in encodeCompute, before the strands. */
  updateGpu(elapsed, skin) {
    const o = this.sim.o, cur = { head: skin.slice(16 * this.headJoint, 16 * this.headJoint + 16), neck: skin.slice(16 * this.neckJoint, 16 * this.neckJoint + 16), torso: Float32Array.from(this.torso ?? IDENTITY4) };
    let n = 0, reset = 0;
    if (!this.gs) { this.gs = { prev: cur, acc: 0 }; reset = 1; }
    else { const gs = this.gs; gs.acc = Math.min(gs.acc + Math.min(elapsed, 0.1), o.maxSteps * o.dt); n = Math.floor(gs.acc / o.dt); gs.acc -= n * o.dt; }
    const gs = this.gs, u = new ArrayBuffer(448), f = new Float32Array(u), w = new Uint32Array(u);
    f.set(gs.prev.head, 0); f.set(cur.head, 16); f.set(gs.prev.neck, 32); f.set(cur.neck, 48); f.set(gs.prev.torso ?? cur.torso, 80); f.set(cur.torso, 96);
    f.set([o.damping, o.gravity * o.dt * o.dt, o.stiffRoot, o.stiffTip, o.ftlDamping, o.maxMove, o.friction, gs.acc / o.dt], 64);
    w.set([this.g.G, this.g.P, n, reset, this.headJoint, this.neckJoint, this.g.colliders.length, 0], 72);
    this.r.device.queue.writeBuffer(this.simU, 0, u);
    if (n) gs.prev = cur;
    this.simPending = true;
  }

  /** Check (30 Nov): the GPU physics against js/hair-sim.js over a head motion. skins: per frame, the
   *  renderer's joint matrices (Float32Array, 16 per joint); dt: seconds per frame. Runs a fresh CPU sim
   *  and the GPU state side by side (the live physics restarts after); -> { maxMm, meanMm } over the guide points. */
  async comparePhysics(skins, dt = 1 / 60) {
    const d = this.r.device, cpu = new HairSim(this.g.guides, this.g.G, this.g.P, { ...this.sim.o, pin: this.g.pin }, this.g.colliders);
    const fr = (skin) => ({ head: skin.subarray(16 * this.headJoint, 16 * this.headJoint + 16), neck: skin.subarray(16 * this.neckJoint, 16 * this.neckJoint + 16), torso: this.torso ?? IDENTITY4 });
    this.comparing = true; this.simPending = false; this.gs = null; let maxMm = 0, sum = 0, cnt = 0, worstAt = -1, worst = null, gpuLast = null;
    try {
    const rb = d.createBuffer({ size: this.g.G * this.g.P * 16, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    for (let k = 0; k < skins.length; k++) {
      cpu.update(k ? dt : 0, fr(skins[k])); this.updateGpu(k ? dt : 0, skins[k]);
      const enc = d.createCommandEncoder(), p = enc.beginComputePass(); p.setPipeline(this.simPipe); p.setBindGroup(0, this.sbg); p.dispatchWorkgroups(Math.ceil(this.g.G / 64)); p.end(); this.simPending = false;
      if (k === skins.length - 1 || k % 30 === 29) {
        enc.copyBufferToBuffer(this.guideBuf, 0, rb, 0, rb.size); d.queue.submit([enc.finish()]);
        await rb.mapAsync(GPUMapMode.READ); const gpu = new Float32Array(rb.getMappedRange().slice(0)); rb.unmap(); gpuLast = gpu;
        const c = cpu.display();
        for (let i = 0; i < gpu.length; i += 4) { const e = Math.hypot(gpu[i] - c[i], gpu[i + 1] - c[i + 1], gpu[i + 2] - c[i + 2]) * 1000; sum += e; cnt++; if (e > maxMm) { maxMm = e; worstAt = k; worst = { guide: Math.floor(i / 4 / this.g.P), point: (i / 4) % this.g.P, cpu: [...c.slice(i, i + 3)], gpu: [...gpu.slice(i, i + 3)] }; } }
      } else d.queue.submit([enc.finish()]);
    }
      rb.destroy();
    } finally { this.comparing = false; this.gs = null; }
    return { maxMm: +maxMm.toFixed(3), meanMm: +(sum / cnt).toFixed(4), worstFrame: worstAt, frames: skins.length, worst, cpu, gpu: gpuLast };
  }

  /** The render points, once per frame, before the render pass (called by the renderer). */
  encodeCompute(enc, tsSim, tsPts) {   // returns 0 (nothing), 1 (render points) or 2 (physics step and render points)
    if (!this.on || !this.n) return 0;
    let ran = 1;
    if (this.simPending) {
      const s = enc.beginComputePass(tsSim ? { timestampWrites: tsSim } : undefined);
      s.setPipeline(this.simPipe); s.setBindGroup(0, this.sbg); s.dispatchWorkgroups(Math.ceil(this.g.G / 64)); s.end();
      this.simPending = false; ran = 2;
    }
    const p = enc.beginComputePass(tsPts ? { timestampWrites: tsPts } : undefined);
    p.setPipeline(this.cpipe); p.setBindGroup(0, this.cbg); p.dispatchWorkgroups(Math.ceil(this.nPts / 64)); p.end();
    return ran;
  }

  draw(pass) {
    if (!this.on || !this.n) return;
    if (this.nMass && this.massOn !== false) { pass.setPipeline(this.massPipe); pass.setBindGroup(0, this.mbg); pass.draw(this.nMass); }
    pass.setPipeline(this.soft === false ? this.pipeHard : this.pipeSoft); pass.setBindGroup(0, this.bg); pass.draw(this.n);
    if (this.band) { pass.setPipeline(this.bandPipe); pass.setBindGroup(0, this.bandBg); pass.draw(6 * 32 * 12 + 3 * 64); }
  }
}
