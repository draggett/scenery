// Hair colour (PLAN.md stage H; Dave, 3 Dec: "let's work on the hair"; recolouring first).
//
// A Rocketbox head's hair is in two places: the hair cards (the alpha-tested "opacity" material,
// which also holds the eyelashes) and hair painted on the head texture's scalp. Both are recoloured
// to a chosen colour, keeping their light and dark detail: each texel becomes the colour times its
// brightness relative to the hair's median brightness (linear light). The eyelashes keep theirs: the
// texels of card triangles at the eyes are left out. On the head texture only the scalp is touched
// (above the brows, by the step A anchors), and there only what the skin mask does not call skin.

import { plainSkin } from './pixels.js';
import { anchorPoint } from './head-anchors.js';
import { decodeOctNormal, encodeOctNormal } from './splat-format.js';

/** The palette (linear RGB; as ../head/js/hair.js, plus white). null: the avatar's own. */
export const HAIR_COLOURS = [
  ['own', null], ['white', [0.5, 0.485, 0.46]], ['grey', [0.42, 0.40, 0.36]], ['blond', [0.55, 0.42, 0.24]],
  ['light brown', [0.22, 0.13, 0.065]], ['brunette', [0.07, 0.04, 0.02]], ['black', [0.012, 0.010, 0.009]], ['ginger', [0.45, 0.16, 0.05]],
];
/** A palette colour at a lightness (-1..1: a factor of 2^(1.2 x light)), or null for the avatar's own. */
export function hairTarget(name, light = 0) {
  const c = HAIR_COLOURS.find(([n]) => n === name)?.[1];
  return c ? c.map((x) => Math.min(1, x * 2 ** (1.2 * light))) : null;
}

const LIN = new Float32Array(256).map((_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const enc = (c) => Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.max(0, c) ** (1 / 2.4) - 0.055));
const lum = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
/** The relative brightness L as a factor on a target: light targets compress it (white hair from dark
 *  hair blew out: x the full range of a dark texture went past white; 3 Dec). */
const shade = (L, target) => { const t = lum(...target), g = t > 0.15 ? 0.5 : t > 0.05 ? 0.85 : 1; return Math.max(t > 0.15 ? 0.55 : t > 0.05 ? 0.3 : 0, L ** g); };   // and a floor: near-black texels stayed black spots in white hair (0.7 and 0.45 until 23 Dec: dark blotches all over man: jacket and hoodie's fair hair, the noise of nearly black paint)

/** What the hair's shades come to on the whole, x the chosen colour: the cards' and the painted hair's alike (the cards' alone were 0.9: a pale
 *  edge round man: jacket and hoodie's fair hair; Dave, 23 Dec: "ensure that the cards and base mesh have the same colour"). */
const MEAN = 0.9, RIM = 0.4;
/** How dark a skin is, 0 to 1 (1: as man: jacket and hoodie's). */
const deepSkin = (c) => Math.max(0, Math.min(1, (0.24 - lum(...c)) / 0.07));

/** Raster the given triangles into a mask (Uint8Array, 1 inside) for a W x H texture. */
function triMask(mesh, tris, W, H) {
  const M = new Uint8Array(W * H), U = mesh.uv;
  for (const [a, b, c] of tris) {
    const ua = [U[a * 2] * W, U[a * 2 + 1] * H], ub = [U[b * 2] * W, U[b * 2 + 1] * H], uc = [U[c * 2] * W, U[c * 2 + 1] * H];
    const den = (ub[1] - uc[1]) * (ua[0] - uc[0]) + (uc[0] - ub[0]) * (ua[1] - uc[1]); if (Math.abs(den) < 1e-9) continue;
    const x0 = Math.max(0, Math.floor(Math.min(ua[0], ub[0], uc[0])) - 1), x1 = Math.min(W - 1, Math.ceil(Math.max(ua[0], ub[0], uc[0])) + 1);
    const y0 = Math.max(0, Math.floor(Math.min(ua[1], ub[1], uc[1])) - 1), y1 = Math.min(H - 1, Math.ceil(Math.max(ua[1], ub[1], uc[1])) + 1);
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const X = x + 0.5, Y = y + 0.5, l1 = ((ub[1] - uc[1]) * (X - uc[0]) + (uc[0] - ub[0]) * (Y - uc[1])) / den, l2 = ((uc[1] - ua[1]) * (X - uc[0]) + (ua[0] - uc[0]) * (Y - uc[1])) / den;
      if (l1 >= -0.05 && l2 >= -0.05 && 1 - l1 - l2 >= -0.05) M[y * W + x] = 1;
    }
  }
  return M;
}

/**
 * Recolour an avatar's hair. av: the Avatar (its mesh, its masked pixels in av.skinPixels); anchors: its
 * step A anchors (for the brows and eyes); target: linear RGB; head: the head texture to recolour in
 * place (an ImageData copy, e.g. with a face baked in), or null to start from the avatar's own.
 * Returns { cards: [material index, ImageData], head: [material index, ImageData] } (either may be absent).
 */
export function recolourHair(av, anchors, target, head = null, opts = {}) {
  const mesh = av.mesh, P = mesh.position, out = {};
  if (!anchors) return out;
  const at = (i) => { const a = anchors[i]; return a ? anchorPoint(mesh, P, { t: a[0], u: a[1], v: a[2] }) : null; };
  const eyes = [[33, 133], [263, 362]].map(([i, j]) => { const p = at(i), q = at(j); return p && q ? [0, 1, 2].map((k) => (p[k] + q[k]) / 2) : null; }).filter(Boolean);
  // the hair cards: the material with flags & 2 that is not tiny (the eyelashes share it)
  const ci = mesh.materials.findIndex((m, i) => (m.flags & 2) && av.skinPixels?.[i] === undefined && m.count > 0);
  const cardImg = av.cardPixels?.[ci];
  if (ci >= 0 && cardImg && target && !opts.bald && !opts.shares) {   // (shares: only how much of the head's texels is hair is wanted, opts.wmap)
    const m = mesh.materials[ci], W = cardImg.width, H = cardImg.height, d = new Uint8ClampedArray(cardImg.data);
    const lashes = [];
    for (let t = m.first; t < m.first + m.count; t += 3) {
      const vs = [mesh.index[t], mesh.index[t + 1], mesh.index[t + 2]];
      if (vs.every((v) => eyes.some((e) => Math.hypot(P[v * 3] - e[0], P[v * 3 + 1] - e[1], P[v * 3 + 2] - e[2]) < 0.03))) lashes.push(vs);
    }
    const keep = triMask(mesh, lashes, W, H);
    const Ls = [];
    for (let i = 0; i < W * H; i += 3) if (d[i * 4 + 3] > 128 && !keep[i]) Ls.push(lum(LIN[d[i * 4]], LIN[d[i * 4 + 1]], LIN[d[i * 4 + 2]]));
    Ls.sort((a, b) => a - b);
    const ref = Ls.length ? Ls[Ls.length >> 1] : 0.05;
    // (each texel against its neighbourhood, as the painted hair below: a lock's nearly black root was a flat grey patch in white; 21 Dec)
    const near = new Float32Array(W * H), nw = new Float32Array(W * H);
    for (let i = 0; i < W * H; i++) if (d[i * 4 + 3] > 128 && !keep[i]) { near[i] = lum(LIN[d[i * 4]], LIN[d[i * 4 + 1]], LIN[d[i * 4 + 2]]); nw[i] = 1; }
    for (const f of [near, nw]) { const R = 12, t = new Float32Array(W * H);
      for (let y = 0; y < H; y++) { let acc = 0; for (let x = -R; x < W + R; x++) { if (x + R < W) acc += f[y * W + x + R]; if (x - R - 1 >= 0) acc -= f[y * W + x - R - 1]; if (x >= 0 && x < W) t[y * W + x] = acc; } }
      for (let x = 0; x < W; x++) { let acc = 0; for (let y = -R; y < H + R; y++) { if (y + R < H) acc += t[(y + R) * W + x]; if (y - R - 1 >= 0) acc -= t[(y - R - 1) * W + x]; if (y >= 0 && y < H) f[y * W + x] = acc; } } }
    const rel = (i) => { const L = lum(LIN[d[i * 4]], LIN[d[i * 4 + 1]], LIN[d[i * 4 + 2]]), m1 = Math.max(2e-4, nw[i] > 0.5 ? near[i] / nw[i] : L); return Math.min(1.6, ((L + 1e-3) / (m1 + 1e-3)) * (m1 / Math.max(1e-4, ref)) ** 0.15); };
    // the cards' shades averaged to the chosen colour, as the painted hair's are (a little darker, as the figures' own are:
    // js/mesh-gpu.js lights them as the scalp under them; x 0.68 while they were lit through: pale slabs on the shaded side
    // of man: business suit's head; Dave, 21 Dec)
    let ksum = 0, kn = 0;
    for (let i = 0; i < W * H; i += 3) if (d[i * 4 + 3] > 128 && !keep[i]) { ksum += shade(rel(i), target); kn++; }
    const norm = kn ? MEAN / (ksum / kn) : 1;
    for (let i = 0; i < W * H; i++) {
      if (!d[i * 4 + 3] || keep[i]) continue;
      const k = shade(rel(i), target) * norm;
      for (let c = 0; c < 3; c++) d[i * 4 + c] = enc(Math.min(1, target[c] * k));
    }
    out.cards = [ci, new ImageData(d, W, H)];
    out.ref = ref;
  }
  // the hair painted on the scalp: head-material texels under the hair cards (hairCover: within ~2 cm
  // of a card, at the cards' positions P, moved or not), whatever the skin mask says (this avatar's
  // orange-brown painted hair has the skin's hue: an orange band at the hairline, 3 Dec), and, on the
  // sides and scalp, texels whose colour is nearer the painted hair's than the skin's (sideburns no card
  // reaches stayed orange); recoloured texels leave the skin mask, so the tint does not land on them
  const hi = mesh.materials.findIndex((m, i) => /head/i.test(m.name) && !(m.flags & 2) && av.skinPixels?.[i]);
  // (with a cover given, figures with no hair cards too: man: shirt and tie's and denim jacket's scalps had
  // stayed skin-coloured under strand hair, every gap between strands a bare patch; Dave, 4 Dec)
  // (and those whose hair is only painted, in another colour: man: denim jacket's; Dave, 23 Dec: "yes, start on that")
  const paintedOnly = ci < 0 && !opts.cover && !!target && !opts.bald;
  if (hi >= 0 && (ci >= 0 || opts.cover || paintedOnly)) {
    const base = head || av.skinPixels[hi], W = base.width, H = base.height, d = head ? head.data : new Uint8ClampedArray(base.data);
    const cmap = opts.cover || hairCover(mesh, anchors, opts.positions || P, W, H);
    const own = av.skinPixels[hi].data, med = (a) => { a.sort((x, y) => x - y); return a[a.length >> 1]; };
    const hr = [[], [], []], sr = [[], [], []];
    for (let i = 0; i < W * H; i += 2) {
      if (cmap[i] > 0.9) for (let c = 0; c < 3; c++) hr[c].push(LIN[own[i * 4 + c]]);
      else if (plainSkin(own[i * 4 + 3], 240) && cmap[i] === 0) for (let c = 0; c < 3; c++) sr[c].push(LIN[own[i * 4 + c]]);
    }
    let hairC = hr[0].length ? hr.map(med) : null, skinC = sr[0].length ? sr.map(med) : null;
    // the sides and scalp of the head texture, by height and across (headFrame), per texel
    const F = headFrame(mesh, anchors), m = mesh.materials[hi], U = mesh.uv, zone = new Float32Array(W * H), earT = new Float32Array(W * H), may = new Uint8Array(W * H), chart = new Uint8Array(W * H), crown = new Uint8Array(W * H), earBox = new Uint8Array(W * H), core = new Uint8Array(W * H), neckT = new Uint8Array(W * H);
    const how = opts.shares || (target && !opts.bald && !opts.coverOnly) ? SHARED[av.headFrom ?? av.body] ?? {} : {}, fill = how.fill ?? 0, byPlace = fill ? new Float32Array(W * H).fill(-9) : null;
    // (from the forehead by the temple and over the ear to the nape, as she is painted: the height for how far back)
    const hairLine = (z) => { for (let k = 1; k < fill.length; k++) if (z >= fill[k][0]) { const [z0, u0] = fill[k - 1], [z1, u1] = fill[k]; return z >= z0 ? u0 : u1 + (u0 - u1) * (z - z1) / (z0 - z1); } return -30; };
    if (F) {
      // (and, with your hairline, at the front nothing below it: found by colour, the avatar's old painted
      // hair there had been recoloured again, a band under the cards; 3 Dec)
      const hl = opts.hairline, gate = (u, x, z) => { if (!hl || x > 0.9 || z < -0.7) return 1; const t = Math.min(1, Math.max(0, (u - (hl - 0.12)) / 0.15)); return t * t * (3 - 2 * t); };
      // everywhere but the face (the front between the outer eye corners, below the hairline): the back of
      // the head and the sideburns are painted hair with no card near (they had stayed ginger; Dave, 3 Dec);
      // colour then tells hair from skin (ears, neck)
      const zv = (v) => {
        const p = [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]], u = F.u(p), x = Math.abs(F.x(p)), z = F.z(p);
        // the face: everything facing forward below the hairline (temples and the sides of the cheeks too)
        const face = Math.min(1, Math.max(0, (z + 0.8) / 0.12)) * (u < 0.6 ? 1 : Math.min(1, Math.max(0, (1 - (u - 0.6) / 0.4))));
        // below the ears only the back of the head (the jaw and neck sides are skin)
        const low = u < -1.6 ? Math.min(1, Math.max(0, (-1.3 - z) / 0.2)) : 1;
        // the ears: what sticks out furthest sideways at ear height (their reddish rims fail the skin test)
        const ear = Math.min(1, Math.max(0, (x - 0.86) / 0.04)) * (u > -2.4 && u < 0.3 ? 1 : 0) * (z < -0.95 ? 1 : 0);   // tips at 0.95-0.97, backs ~0.88, lobes low
        // [hair zone (at the back down to the nape's hairline, colour decides; elsewhere not into the neck),
        //  ear, the face's core (its skin colour), the neck below the jaw (its skin colour, for a bald head)]
        return [u > (z < -1.3 ? -3.2 : -2.8) ? gate(u, x, z) * (1 - face) * low : 0, ear, x < 0.45 && u > -1.6 && u < 0.5 && z > -0.45 ? 1 : 0, u < -3.4 && u > -5.5 ? 1 : 0,
          // where dark hair may be followed to by its paint (below): not the brows, eyes, beard or low neck
          !(z > -0.5 && x < 0.72 && u < 0.6) && u > (z > -0.75 ? -2.6 : -4.2) ? 1 : 0,
          // the top and upper back of the head, hair on any head that has it
          z < -0.9 && u > 0.8 ? 1 : 0,
          // about an ear, however close it lies to the head
          u > -2.5 && u < -0.5 && z > -1.65 && z < -0.75 && x > 0.72 ? 1 : 0,
          // hair by its place alone (SHARED fill: how far above her hairline, and what hangs down behind the head)
fill ? u - hairLine(z) : 0];
      };
      for (let t = m.first; t < m.first + m.count; t += 3) {
        const a = mesh.index[t], b = mesh.index[t + 1], c = mesh.index[t + 2], A = zv(a), B = zv(b), C = zv(c), za = A[0], zb = B[0], zc = C[0];
        const cr = A[2] && B[2] && C[2], ee = A[1] || B[1] || C[1], nk = A[3] && B[3] && C[3];
        const ua = [U[a * 2] * W, U[a * 2 + 1] * H], ub = [U[b * 2] * W, U[b * 2 + 1] * H], uc = [U[c * 2] * W, U[c * 2 + 1] * H];
        const den = (ub[1] - uc[1]) * (ua[0] - uc[0]) + (uc[0] - ub[0]) * (ua[1] - uc[1]); if (Math.abs(den) < 1e-9) continue;
        const x0 = Math.max(0, Math.floor(Math.min(ua[0], ub[0], uc[0]))), x1 = Math.min(W - 1, Math.ceil(Math.max(ua[0], ub[0], uc[0])));
        const y0 = Math.max(0, Math.floor(Math.min(ua[1], ub[1], uc[1]))), y1 = Math.min(H - 1, Math.ceil(Math.max(ua[1], ub[1], uc[1])));
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
          const X = x + 0.5, Y = y + 0.5, l1 = ((ub[1] - uc[1]) * (X - uc[0]) + (uc[0] - ub[0]) * (Y - uc[1])) / den, l2 = ((uc[1] - ua[1]) * (X - uc[0]) + (ua[0] - uc[0]) * (Y - uc[1])) / den, l3 = 1 - l1 - l2;
          if (l1 < -0.02 || l2 < -0.02 || l3 < -0.02) continue;
          const o = y * W + x; chart[o] = 1;
          zone[o] = Math.max(zone[o], l1 * za + l2 * zb + l3 * zc);
          if (ee) earT[o] = Math.max(earT[o], l1 * A[1] + l2 * B[1] + l3 * C[1]);
          if (cr) core[o] = 1;
          if (A[5] && B[5] && C[5]) crown[o] = 1;
          if (l1 * A[6] + l2 * B[6] + l3 * C[6] > 0.5) earBox[o] = 1;
          if (nk) neckT[o] = 1;
          if (fill) byPlace[o] = l1 * A[7] + l2 * B[7] + l3 * C[7];
          if (l1 * A[4] + l2 * B[4] + l3 * C[4] > 0.5) may[o] = 1;
        }
      }
    }
    // hair: whatever is not close to the skin's own colour (Dave, 3 Dec: "not testing close enough to the
    // skin colour"): distance from the skin mostly by chromaticity (shaded skin is still skin), its scale
    // from how much the skin itself varies (the plain skin's own 90th percentile)
    // the skin's own colour from the face itself (cheeks, forehead): the mask, relaxed for the tint,
    // also takes stubble, which made brownish sideburns look like skin
    { const cs = [[], [], []]; for (let i = 0; i < W * H; i += 2) if (core[i] && plainSkin(own[i * 4 + 3], 240) && cmap[i] === 0) for (let c = 0; c < 3; c++) cs[c].push(LIN[own[i * 4 + c]]); if (cs[0].length > 200) skinC = cs.map(med); }
    // fair painted hair (the sports woman's ginger, 0.62 of her skin's brightness): told from skin by its hue, for it has far less blue (26 Dec)
    const blue = (c) => c[2] / (c[0] + c[1] + c[2] + 1e-6), fair = () => lum(...hairC) < 0.75 * lum(...skinC) && blue(hairC) < 0.7 * blue(skinC);
    if (paintedOnly) {
      const cs = [[], [], []]; for (let i = 0; i < W * H; i += 2) if (crown[i]) for (let c = 0; c < 3; c++) cs[c].push(LIN[own[i * 4 + c]]);
      hairC = cs[0].length > 200 ? cs.map(med) : null;
      if (!hairC || !skinC || lum(...hairC) > 0.3 * lum(...skinC) && !fair()) return out;   // (a bald head: nothing to colour)
    }
    const fe = (q) => { const sm = q[0] + q[1] + q[2] + 1e-6; return [q[0] / sm, q[1] / sm, Math.log(sm + 1e-3)]; };
    const sk = skinC ? fe(skinC) : null, dsk = (i) => { const a = fe([LIN[own[i * 4]], LIN[own[i * 4 + 1]], LIN[own[i * 4 + 2]]]); return Math.hypot((a[0] - sk[0]) * 10, (a[1] - sk[1]) * 10, (a[2] - sk[2]) * 0.3); };
    // (the search is already only scalp, sides and back, so the bar is low: from the face skin's own 30th
    // percentile, fully hair by its 60th; at its 90th, ginger hair close in colour to the skin passed as skin)
    let d0 = 0.1, d1 = 0.2;
    if (sk) { const ds = []; for (let i = 0; i < W * H; i += 3) if (core[i] && plainSkin(own[i * 4 + 3], 240) && cmap[i] === 0) ds.push(dsk(i)); ds.sort((a, b) => a - b); if (ds.length) { d0 = ds[Math.floor(ds.length * 0.3)]; d1 = Math.max(d0 + 0.05, ds[Math.floor(ds.length * 0.6)]); } }
    const hairish = (i) => (sk ? Math.max(0, Math.min(1, (dsk(i) - d0) / (d1 - d0))) : 1);
    // (the colour's say alone, everywhere: tools/bald-heads.mjs picks the hair to rebuild by it and shape)
    if (opts.paintMap) for (let i = 0; i < W * H; i++) opts.paintMap[i] = sk ? dsk(i) : -1;   // (raw distance from the skin colour)
    // the hair / skin decision smoothed over a few texels: inside hair, odd texels of skin-like colour
    // follow their neighbours (ginger patches had stayed across the back of the head; Dave, 3 Dec)
    const hsm = new Float32Array(W * H);
    if (hairC && skinC) {
      for (let i = 0; i < W * H; i++) if (zone[i] || cmap[i]) hsm[i] = hairish(i);
      const tmp = new Float32Array(W * H), R = 6;
      for (let pass = 0; pass < 2; pass++) {
        for (let y = 0; y < H; y++) { let acc = 0; for (let x = -R; x < W + R; x++) { if (x + R < W) acc += hsm[y * W + x + R]; if (x - R - 1 >= 0) acc -= hsm[y * W + x - R - 1]; if (x >= 0 && x < W) tmp[y * W + x] = acc / (2 * R + 1); } }
        for (let x = 0; x < W; x++) { let acc = 0; for (let y = -R; y < H + R; y++) { if (y + R < H) acc += tmp[(y + R) * W + x]; if (y - R - 1 >= 0) acc -= tmp[(y - R - 1) * W + x]; if (y >= 0 && y < H) hsm[y * W + x] = acc / (2 * R + 1); } }
      }
    }
    const hairishS = (i) => Math.max(hairish(i), Math.min(1, Math.max(0, (hsm[i] - 0.25) / 0.25)));
    // hair much darker than the skin (most figures'): told from it by brightness alone, and followed from the scalp out through its
    // own paint. (man: business suit in white: thick hair above and behind the ears passed for the ears, the sideburns and the
    // nape were outside the region above, all left brown, and the skin under the fringe went white; Dave, 21 Dec)
    let dark = null;
    if (F && hairC && skinC && target && !opts.bald && !opts.coverOnly && lum(...hairC) < 0.3 * lum(...skinC)) {
      const lh = Math.log(lum(...hairC)), ls = Math.log(lum(...skinC)), n = W * H, T = new Float32Array(n);
      const tone = (px, i) => { let s = 0, c = 0; const x = i % W, y = (i / W) | 0; for (let q = Math.max(0, y - 1); q <= Math.min(H - 1, y + 1); q++) for (let p = Math.max(0, x - 1); p <= Math.min(W - 1, x + 1); p++) { const o = 4 * (q * W + p); s += lum(LIN[px[o]], LIN[px[o + 1]], LIN[px[o + 2]]); c++; } return (ls - Math.log(Math.max(1e-4, s / c))) / (ls - lh); };
      for (let i = 0; i < n; i++) if (may[i] || cmap[i] > 0.2 || zone[i]) T[i] = head ? Math.min(tone(own, i), 1.8 * tone(d, i)) : tone(own, i);   // (your face painted in: hair only where it still is, or partly: sideburns half rubbed out)
      // (about the ears redness tells: the ear's hollows and shadows are red, 2 to 1 against green, the hair over it brown; + 7: nearly black hair has no hue to speak of)
      const R = Math.max(4, Math.round(W / 100)), ear = new Uint8Array(n);
      for (let i = 0; i < n; i++) if (earT[i] > 0.02) { const x = i % W, y = (i / W) | 0; for (const [p, q] of [[0, 0], [R, 0], [-R, 0], [0, R], [0, -R]]) if (x + p >= 0 && x + p < W && y + q >= 0 && y + q < H) ear[(y + q) * W + x + p] = 1; }
      // (less red on darker skin: the hollows of man: jacket and hoodie's ears had passed for hair; 23 Dec)
      const rg = (c) => (enc(c[0]) + 7) / (enc(c[1]) + 7), neutral = rg(skinC) - rg(hairC) > 0.25, red = neutral ? rg(skinC) + 0.02 : 1.95 - 0.23 * deepSkin(skinC);
      if (neutral) for (let i = 0; i < n; i++) if (earBox[i]) ear[i] = 1;   // (black hair and much redder skin, man: denim jacket, whose ears stick out less: told apart by it all about them)
      const brown = (i) => { if (!ear[i]) return 1; let r = 0, g = 0, c = 0; const x = i % W, y = (i / W) | 0; for (let q = Math.max(0, y - 3); q <= Math.min(H - 1, y + 3); q++) for (let p = Math.max(0, x - 3); p <= Math.min(W - 1, x + 3); p++) { const o = 4 * (q * W + p); c++; r += own[o]; g += own[o + 1]; } return Math.max(0, Math.min(1, (red - (r / c + 7) / (g / c + 7)) / 0.15)); };
      const share = (i) => Math.max(0, Math.min(1, (T[i] - 0.2) / 0.35)) * brown(i);
      dark = new Float32Array(n); const st = [], seen = new Uint8Array(n);
      for (let i = 0; i < n; i++) if (T[i] > 0.55 && (cmap[i] > 0.5 || (zone[i] > 0.6 && !earT[i]))) { seen[i] = 1; st.push(i); }
      for (let q = 0; q < st.length; q++) { const i = st[q], x = i % W; for (const j of [x ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < n && !seen[j] && T[j] > 0.2) { seen[j] = 1; if (T[j] > 0.55) st.push(j); else dark[j] = 1; } }
      // (its soft edge: a few texels on, as far as it is darker than skin)
      let edge = []; for (let i = 0; i < n; i++) { if (dark[i]) edge.push(i); if (seen[i]) dark[i] = share(i); }
      for (let k = 0; k < 5; k++) { const next = []; for (const i of edge) { const x = i % W; for (const j of [x ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W]) if (j >= 0 && j < n && !seen[j] && T[j] > 0.2) { seen[j] = 1; dark[j] = share(j); next.push(j); } } edge = next; }
      // (and the region's own colour test, for short sides lighter than the rest, man: shirt and trousers'; not what is as light as skin)
      for (let i = 0; i < n; i++) if (zone[i]) dark[i] = Math.max(dark[i], zone[i] * hairishS(i) * brown(i) * Math.max(0, Math.min(1, (T[i] - 0.08) / 0.17)));
      // (holes with hair all round them are hair: streaks and patches of a lighter brown; the ears join the face, and are none)
      const done = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        if (done[i] || dark[i] >= 0.6 || !zone[i]) continue;
        const hole = [i]; done[i] = 1; let open = false;
        for (let q = 0; q < hole.length; q++) { const j = hole[q], x = j % W; if (!zone[j] && !may[j]) open = true; for (const e of [x ? j - 1 : -1, x < W - 1 ? j + 1 : -1, j - W, j + W]) if (e >= 0 && e < n && !done[e] && dark[e] < 0.6) { done[e] = 1; hole.push(e); } }
        if (!open && !(neutral && hole.some((j) => earBox[j])) && hole.length < n / 250) for (const j of hole) dark[j] = 1;
      }
    }
    if (paintedOnly && !dark && hairC && skinC) {
      // (by the light of a few texels together: how far from the skin's share of blue to the hair's)
      const n = W * H, b0 = blue(skinC), b1 = blue(hairC), T = [0, 1, 2].map(() => new Float32Array(n)), R = Math.max(2, Math.round(W / 300)), t = new Float32Array(n);
      for (let c = 0; c < 3; c++) { const f = T[c]; for (let i = 0; i < n; i++) if (chart[i]) f[i] = LIN[own[i * 4 + c]];
        for (let y = 0; y < H; y++) { let acc = 0; for (let x = -R; x < W + R; x++) { if (x + R < W) acc += f[y * W + x + R]; if (x - R - 1 >= 0) acc -= f[y * W + x - R - 1]; if (x >= 0 && x < W) t[y * W + x] = acc; } }
        for (let x = 0; x < W; x++) { let acc = 0; for (let y = -R; y < H + R; y++) { if (y + R < H) acc += t[(y + R) * W + x]; if (y - R - 1 >= 0) acc -= t[(y - R - 1) * W + x]; if (y >= 0 && y < H) f[y * W + x] = acc; } } }
      dark = new Float32Array(n);
      for (let i = 0; i < n; i++) if (may[i] || zone[i]) { const q = Math.max(0, Math.min(1, ((b0 - blue([T[0][i], T[1][i], T[2][i]])) / (b0 - b1) - 0.3) / 0.35)); dark[i] = q * q * (3 - 2 * q) * (1 - earT[i]); }
      // (pale lights painted on the hair, islands in it, are hair)
      const done = new Uint8Array(n);
      for (let i = 0; i < n; i++) {
        if (done[i] || dark[i] >= 0.6 || !may[i]) continue;
        const hole = [i]; done[i] = 1; let open = false;
        for (let q = 0; q < hole.length; q++) { const j = hole[q], x = j % W; if (!may[j] || earT[j] > 0.02) open = true; for (const e of [x ? j - 1 : -1, x < W - 1 ? j + 1 : -1, j - W, j + W]) if (e >= 0 && e < n && !done[e] && dark[e] < 0.6) { done[e] = 1; hole.push(e); } }
        if (!open && hole.length < n / 250) for (const j of hole) dark[j] = 1;
      }
    }
    if (fill && dark && !opts.shares) for (let i = 0; i < W * H; i++) { const q = Math.max(0, Math.min(1, 0.5 + byPlace[i] / 0.12)); dark[i] = Math.max(dark[i], q * q * (3 - 2 * q) * (1 - earT[i])); }
    if (opts.shares && opts.wmap) {
      // (how much of each texel is hair, for the skin mask only: under the cards too, colour decides, for the skin shows there at the hairline. Along the
      // line from the face's skin to the hair of the back and sides, for a pale forehead is as far from the skin as fair hair is, but another way)
      const n = W * H, hc = [[], [], []]; if (F) for (let i = 0; i < n; i += 2) if (cmap[i] > 0.9 && zone[i] > 0.9) for (let c = 0; c < 3; c++) hc[c].push(LIN[own[i * 4 + c]]);
      const S = new Float32Array(n), to = hc[0].length > 200 ? fe(hc.map(med)) : hairC && fe(hairC); if (!to || !sk) return out;
      const wt = [10, 10, 1], v = to.map((x, k) => (x - sk[k]) * wt[k]), l2 = v[0] ** 2 + v[1] ** 2 + v[2] ** 2;
      const on = (i) => cmap[i] > 0.02 || zone[i] > 0.02 || dark?.[i];
      for (let i = 0; i < n; i++) if (on(i)) { const a = fe([LIN[own[i * 4]], LIN[own[i * 4 + 1]], LIN[own[i * 4 + 2]]]); S[i] = Math.max(0, Math.min(1, ((a[0] - sk[0]) * wt[0] * v[0] + (a[1] - sk[1]) * wt[1] * v[1] + (a[2] - sk[2]) * wt[2] * v[2]) / l2)); } else S[i] = 0;
      const R = Math.max(2, Math.round(W / (how.thin ? 60 : 400))), t = new Float32Array(n);
      for (let p = 0; p < 2; p++) {
        for (let y = 0; y < H; y++) { let acc = 0; for (let x = -R; x < W + R; x++) { if (x + R < W) acc += S[y * W + x + R]; if (x - R - 1 >= 0) acc -= S[y * W + x - R - 1]; if (x >= 0 && x < W) t[y * W + x] = acc / (2 * R + 1); } }
        for (let x = 0; x < W; x++) { let acc = 0; for (let y = -R; y < H + R; y++) { if (y + R < H) acc += t[(y + R) * W + x]; if (y - R - 1 >= 0) acc -= t[(y - R - 1) * W + x]; if (y >= 0 && y < H) S[y * W + x] = acc / (2 * R + 1); } }
      }
      for (let i = 0; i < n; i++) if (on(i)) { let q = Math.max(0, Math.min(1, how.thin ? (S[i] - 0.15) / 0.7 : (S[i] - 0.4) / 0.25)); opts.wmap[i] = q * q * (3 - 2 * q) * Math.min(1, Math.max(cmap[i], zone[i], dark?.[i] ?? 0) * (how.thin ? 1 : 3)) * (1 - earT[i]); }
      if (fill) for (let i = 0; i < n; i++) { const e = byPlace[i], q = Math.max(0, Math.min(1, 0.5 + (e - 0.12) / 0.12)); opts.wmap[i] = Math.max(q * q * (3 - 2 * q) * (1 - earT[i]), e > -0.4 ? opts.wmap[i] : 0); }
      return out;
    }
    const like = (i) => (zone[i] ? zone[i] * hairishS(i) : 0);
    const earOut = (i) => (cmap[i] < 0 ? 0 : 1 - earT[i]);   // the ears left alone (their reddish rims fail the skin test; cover < 0: js/hair-head.js drapeCover's ears)
    // (how much of each texel is hair: under the cards, all of it; elsewhere colour decides)
    const hsOf = (i) => (dark ? dark[i] : hairC && skinC ? hairishS(i) : 1), recol = !!dark;   // (grey hair, near the skin in brightness, as it was: man: tweed jacket)
    const wOf = (i) => (dark ? dark[i] : (opts.coverOnly ? Math.max(0, cmap[i]) : Math.max(cmap[i], zone[i] ? zone[i] * hsOf(i) : 0)) * (earOut ? earOut(i) : 1));
    const Ls = [];
    for (let i = 0; i < W * H; i += 2) if (recol ? dark[i] > 0.9 : cmap[i] > 0.9) Ls.push(lum(LIN[d[i * 4]], LIN[d[i * 4 + 1]], LIN[d[i * 4 + 2]]));
    Ls.sort((a2, b2) => a2 - b2);
    const ref = Ls.length ? Ls[Ls.length >> 1] : out.ref || 0.05;
    // each texel's brightness against its neighbourhood (the hair's strands), the neighbourhood's against
    // the whole gently (the darker back had been flattened to the floor; Dave, 3 Dec)
    const lm = new Float32Array(W * H), lw = new Float32Array(W * H); let rim = null;
    // (the hair of it only: beside the skin, the skin's brightness had come into it, and the hair's edge at the forehead, the ears
    // and the nape came out half as bright again as the rest; Dave, 23 Dec)
    if (recol) for (let i = 0; i < W * H; i++) { const w = wOf(i) ** 2; if (w > 0.01) { lm[i] = w * lum(LIN[d[i * 4]], LIN[d[i * 4 + 1]], LIN[d[i * 4 + 2]]); lw[i] = w; } }
    else for (let i = 0; i < W * H; i++) if (cmap[i] > 0.2 || zone[i] || dark?.[i]) { lm[i] = lum(LIN[d[i * 4]], LIN[d[i * 4 + 1]], LIN[d[i * 4 + 2]]); lw[i] = 1; }
    { const R = 12, blur1 = (f) => { const t = new Float32Array(W * H);
        for (let y = 0; y < H; y++) { let acc = 0; for (let x = -R; x < W + R; x++) { if (x + R < W) acc += f[y * W + x + R]; if (x - R - 1 >= 0) acc -= f[y * W + x - R - 1]; if (x >= 0 && x < W) t[y * W + x] = acc; } }
        for (let x = 0; x < W; x++) { let acc = 0; for (let y = -R; y < H + R; y++) { if (y + R < H) acc += t[(y + R) * W + x]; if (y - R - 1 >= 0) acc -= t[(y - R - 1) * W + x]; if (y >= 0 && y < H) f[y * W + x] = acc; } } };
      blur1(lm); blur1(lw);
      // the painted hair's edge by the skin lies under the overhang of the hair, in its shade, which these heads have painted dark: lit as
      // the skin beside it, fair hair had a white rim (Dave, 23 Dec). rim: 1 well inside the hair, less toward the skin
      if (recol) { const sk1 = new Float32Array(W * H), ha = new Float32Array(W * H); for (let i = 0; i < W * H; i++) if (chart[i]) { const w = Math.min(1, wOf(i)); ha[i] = w; sk1[i] = 1; } for (let q = 0; q < 4; q++) { blur1(ha); blur1(sk1); }
        const R0 = 0.9 + (RIM - 0.9) * deepSkin(skinC);   // (little of it on pale skin, where no rim shows and thin sideburns went brown)
        rim = new Float32Array(W * H); for (let i = 0; i < W * H; i++) { const q = sk1[i] > 0 ? Math.min(1, Math.max(0, (ha[i] / sk1[i] - 0.45) / 0.45)) : 1; rim[i] = R0 + (1 - R0) * q * q * (3 - 2 * q); } } }
    // the hair's shade (k: x the target colour) per texel from its own strands; bare scalp (skin-coloured)
    // recoloured as hair takes the average shade of the real hair round it, not its own brightness (as
    // the plain target, or brighter, it showed as a light band across the back of the head; Dave, 3 Dec)
    const N = W * H, wv = new Float32Array(N), kv = new Float32Array(N), hv = new Float32Array(N);
    let ks = 0, kn = 0;
    // bald (a chosen hair style starts from a bald head; Dave, 3 Dec): the hair, as found below, becomes
    // skin of the neck's colour (its median plain skin, the neck below the jaw), counted as skin by the
    // mask so the tint applies as on the neck
    if (opts.bald) {
      const ns = [[], [], []];
      for (let i = 0; i < N; i += 2) if (neckT[i] && plainSkin(own[i * 4 + 3], 240)) for (let c = 0; c < 3; c++) ns[c].push(own[i * 4 + c]);
      const neck = ns[0].length > 50 ? ns.map(med) : skinC ? skinC.map((x) => enc(x)) : [200, 160, 140];
      // and every texel of the head's moved vertices (its bald shape, data/bald-heads.json): hair volume
      // pulled in onto the skull, some of it down the sides of the face, must not keep its hair paint
      const force = new Float32Array(N);
      if (opts.movedVerts?.size) {
        for (let t = m.first; t < m.first + m.count; t += 3) {
          const a = mesh.index[t], b = mesh.index[t + 1], c = mesh.index[t + 2], fa = opts.movedVerts.has(a) ? 1 : 0, fb = opts.movedVerts.has(b) ? 1 : 0, fc = opts.movedVerts.has(c) ? 1 : 0;
          if (!fa && !fb && !fc) continue;
          const ua = [U[a * 2] * W, U[a * 2 + 1] * H], ub = [U[b * 2] * W, U[b * 2 + 1] * H], uc = [U[c * 2] * W, U[c * 2 + 1] * H];
          const den = (ub[1] - uc[1]) * (ua[0] - uc[0]) + (uc[0] - ub[0]) * (ua[1] - uc[1]); if (Math.abs(den) < 1e-9) continue;
          const x0 = Math.max(0, Math.floor(Math.min(ua[0], ub[0], uc[0]))), x1 = Math.min(W - 1, Math.ceil(Math.max(ua[0], ub[0], uc[0])));
          const y0 = Math.max(0, Math.floor(Math.min(ua[1], ub[1], uc[1]))), y1 = Math.min(H - 1, Math.ceil(Math.max(ua[1], ub[1], uc[1])));
          for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
            const X = x + 0.5, Y = y + 0.5, l1 = ((ub[1] - uc[1]) * (X - uc[0]) + (uc[0] - ub[0]) * (Y - uc[1])) / den, l2 = ((uc[1] - ua[1]) * (X - uc[0]) + (ua[0] - uc[0]) * (Y - uc[1])) / den, l3 = 1 - l1 - l2;
            if (l1 < -0.02 || l2 < -0.02 || l3 < -0.02) continue;
            force[y * W + x] = Math.max(force[y * W + x], l1 * fa + l2 * fb + l3 * fc);
          }
        }
      }
      // the bald clone's new scalp takes one texel (mesh.baldUV): that spot is the neck's colour whatever
      // was painted there (business_female_01's had stayed red); 3 Dec
      if (mesh.baldUV) { const cx = mesh.baldUV[0] * W, cy = mesh.baldUV[1] * H, R = 6; for (let y = Math.max(0, Math.floor(cy - R)); y <= Math.min(H - 1, Math.ceil(cy + R)); y++) for (let x = Math.max(0, Math.floor(cx - R)); x <= Math.min(W - 1, Math.ceil(cx + R)); x++) if (Math.hypot(x + 0.5 - cx, y + 0.5 - cy) <= R) force[y * W + x] = 1; }
      for (let i = 0; i < N; i++) {
        const hs = hairC && skinC ? hairishS(i) : 1, w = Math.min(1, Math.max(force[i], Math.max(cmap[i], zone[i] ? zone[i] * hs : 0) * (earOut ? earOut(i) : 1))) * (mesh.donorMask ? 0 : 1);   // (a donor clone: its texture already has the donor's plain skin wherever the hair was, js/avatar.js donorSkin)
        if (opts.wmap) opts.wmap[i] = w;
        if (w <= 0.01) continue;
        for (let c = 0; c < 3; c++) d[i * 4 + c] = Math.round(d[i * 4 + c] * (1 - w) + neck[c] * w);
        d[i * 4 + 3] = Math.round(d[i * 4 + 3] * (1 - w) + 255 * w);
      }
      out.neck = neck;
    }
    if (target && !opts.bald) for (let i = 0; i < N; i++) {
      // under the cards, all of it; elsewhere colour decides
      // (strand hair's scalp, opts.coverOnly: where its strands root and nowhere else; the figure's own
      // stubble by the sideburns, passing as hair by colour, had been painted a dark patch; Dave, 4 Dec)
      const hs = hsOf(i), w = wOf(i);
      if (opts.wmap) opts.wmap[i] = w;
      if (w <= 0.01) continue;
      const local = lw[i] > 1e-3 ? lm[i] / lw[i] : ref, L0 = lum(LIN[d[i * 4]], LIN[d[i * 4 + 1]], LIN[d[i * 4 + 2]]);
      // (the strand hair's scalp, coverOnly: flat, its detail from the streaks; the skin under it, the face
      // photo's at the forehead's corners, had shown through brighter: pale wedges; Dave, 4 Dec)
      const own1 = L0 / Math.max(1e-4, local), skinny = recol ? Math.max(0, Math.min(1, (own1 - 1.6) / 1.4)) : 0;   // (much brighter than the hair about it: skin showing, not a light lock)
      const k = opts.coverOnly ? 1 : shade(Math.min(1.35, (own1 * (1 - skinny) + skinny) * (local / Math.max(1e-4, ref)) ** 0.1), target);   // no brighter than the hair
      wv[i] = w; kv[i] = k; hv[i] = Math.min(1, hs);
      if (hs > 0.8 && w > 0.5) { ks += k; kn++; }
    }
    const kMean = kn ? ks / kn : 1, deep = target && target.map((x) => 1 + 0.6 * (1 - x / Math.max(...target)));   // (shaded hair is richer in its own colour, not greyer)
    if (target && !opts.bald) for (let i = 0; i < N; i++) {
      const w = wv[i]; if (!w) continue;
      const k = (kv[i] * hv[i] + kMean * (1 - hv[i])) / kMean * (opts.coverOnly ? 1 : MEAN), m1 = rim ? rim[i] : 1;   // averaged to the chosen colour, as the cards are
      const bare = (1 - w) * lum(LIN[d[i * 4]], LIN[d[i * 4 + 1]], LIN[d[i * 4 + 2]]);
      for (let c = 0; c < 3; c++) d[i * 4 + c] = enc(LIN[d[i * 4 + c]] * (1 - w) + Math.min(1, target[c] * k * (m1 < 1 ? m1 ** deep[c] : 1)) * w);
      // in the skin mask by as much of its light as comes from the skin (left in, a fair tone whitened a band at the hairline;
      // out from half hair on, a dark tone left it pale; Dave, 25 Dec)
      d[i * 4 + 3] = Math.round(d[i * 4 + 3] * Math.min(1, bare / Math.max(1e-4, lum(LIN[d[i * 4]], LIN[d[i * 4 + 1]], LIN[d[i * 4 + 2]]))));
    }
    out.head = [hi, head || new ImageData(d, W, H)];
    out.debug = { d0, skinC, hairC, dsk: sk ? dsk : null, zone, earT, dark, ratio: hairC && skinC ? lum(...hairC) / lum(...skinC) : null };
  }
  return out;
}

// (two heads whose hair and skin colour alone does not tell apart: fair hair of her skin's own hue, all of it hair but the forehead; thin grey hair the scalp shows through)
const SHARED = { female_adult_01: { fill: [[-0.3, 1.48], [-0.75, 0.6], [-1.1, -0.45], [-1.6, -1.9], [-2.1, -2.4]] }, male_adult_03: { thin: true } };
const SHARES = new Map();   // (how much of each texel of a head is hair, by the figure whose head it is: found once)
/**
 * A head's picture with its own painted hair out of the skin mask, so that another skin tone leaves it its colour: blond and brown are near
 * the skin's hue, and were taken for skin (Dave, 25 Dec: "Changing the skin tone also changes the hair colour ... Humans with dark skin tend
 * to have black hair"). head: a picture to change in place (a face baked in), or null for a copy of its own. -> [material index, ImageData], or null.
 */
export function hairOffSkin(av, anchors, head = null) {
  const mesh = av.mesh, hi = mesh.materials.findIndex((m, i) => /head/i.test(m.name) && !(m.flags & 2) && av.skinPixels?.[i]); if (hi < 0 || !anchors || av.bald || av.headBare) return null;   // (headBare: a dressed figure's head, its mask made as it is dressed: js/avatar.js)
  const own = av.skinPixels[hi], key = `${av.headFrom ?? av.body}|${own.width}`;
  if (!SHARES.has(key)) {
    const w = new Float32Array(own.width * own.height); recolourHair(av, anchors, [0.1, 0.1, 0.1], null, { wmap: w, shares: true });
    SHARES.set(key, w.some((v) => v > 0.05) ? Uint8Array.from(w, (v) => Math.round(255 * Math.min(1, v))) : null);
  }
  const S = SHARES.get(key); if (!S || (head && head.width !== own.width)) return null;
  const im = head ?? new ImageData(new Uint8ClampedArray(own.data), own.width, own.height), d = im.data;
  for (let i = 0; i < S.length; i++) if (S[i]) d[4 * i + 3] = Math.round(d[4 * i + 3] * Math.max(0, 1 - S[i] / 255));
  return [hi, im];
}

/**
 * Your hairline, from the face-on photo (Dave, 3 Dec: the face texture up to his hairline): going up
 * the face from the brows, where the photo's local graininess (hair strands) first rises to twice the
 * forehead's own, at three places across the forehead; the middle one. As a height above the brows in
 * units of the brows-to-forehead-top distance (landmark 10), so it maps onto any head. photo: { pixels
 * (a crop), crop: [x0, y0], lm: full-frame landmarks }. Returns { u, cut } (cut: no hairline below the
 * crop's top; u is then the top) or null.
 */
export function measureHairline(photo) {
  const img = photo?.pixels; if (!img || !photo.lm) return null;
  const W = img.width, H = img.height, px = img.data, L = photo.lm.map((p) => [p[0] - photo.crop[0], p[1] - photo.crop[1]]);
  const g = (x, y) => { const i = ((y | 0) * W + (x | 0)) * 4; return 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]; };
  const sd = (x, y) => { let s = 0, s2 = 0, n = 0; for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue; const v = g(X, Y); s += v; s2 += v * v; n++; } const m = s / n; return Math.sqrt(Math.max(0, s2 / n - m * m)); };
  const brow = [0, 1].map((k) => (L[105][k] + L[334][k]) / 2), top = L[10], chin = L[152];
  const up0 = [top[0] - chin[0], top[1] - chin[1]], ul = Math.hypot(...up0), up = up0.map((x) => x / ul), D = Math.hypot(top[0] - brow[0], top[1] - brow[1]);
  const ax0 = [L[263][0] - L[33][0], L[263][1] - L[33][1]], al = Math.hypot(...ax0), ax = ax0.map((x) => x / al);
  const found = [];
  let cut = 0;
  for (const off of [-0.25, 0, 0.25]) {
    const prof = [];
    for (let k = 0; ; k += 3) {
      const x = brow[0] + up[0] * k + ax[0] * off * al, y = brow[1] + up[1] * k + ax[1] * off * al;
      if (y < 4 || x < 4 || x >= W - 4) break;
      prof.push([k / D, sd(x, y)]);
    }
    const base = prof.filter(([u]) => u > 0.3 && u < 1.1).map(([, s]) => s).sort((a, b) => a - b);
    const ref = base.length ? Math.max(1, base[base.length >> 1]) : 1.5;
    let hl = null;
    for (let i = 0; i + 1 < prof.length; i++) if (prof[i][0] > 1.1 && prof[i][1] > 2 * ref && prof[i + 1][1] > 1.6 * ref) { hl = prof[i][0]; break; }
    if (hl == null && prof.length) { hl = prof[prof.length - 1][0]; cut++; }
    if (hl != null) found.push(hl);
  }
  if (!found.length) return null;
  found.sort((a, b) => a - b);
  return { u: +found[found.length >> 1].toFixed(3), cut: cut >= 2 };
}

/** Heights on a head: above the brows along the face's up, in units of the brows-to-landmark-10 height; and how far across, in eye-corner distances. */
export function headFrame(mesh, anchors, P = mesh.position) {
  const at = (i) => { const a = anchors[i]; return a ? anchorPoint(mesh, P, { t: a[0], u: a[1], v: a[2] }) : null; };
  const b1 = at(105), b2 = at(334), top = at(10), chin = at(152), e1 = at(33), e2 = at(263);
  if (!b1 || !b2 || !top || !chin || !e1 || !e2) return null;
  // up: chin to forehead top, square to the eyes' line (Dave, 4 Dec: man: denim jacket's forehead-top
  // landmark was pinned 1 cm off the middle, tilting the frame 3.5 degrees: a hairline and sideburns
  // higher on one side)
  const ax0 = [0, 1, 2].map((k) => e2[k] - e1[k]), iod = Math.hypot(...ax0), ax = ax0.map((x) => x / iod);
  const brow = [0, 1, 2].map((k) => (b1[k] + b2[k]) / 2), up1 = [0, 1, 2].map((k) => top[k] - chin[k]), ua = up1[0] * ax[0] + up1[1] * ax[1] + up1[2] * ax[2];
  const up0 = up1.map((x, k) => x - ua * ax[k]), ul = Math.hypot(...up0), up = up0.map((x) => x / ul);
  const D = (top[0] - brow[0]) * up[0] + (top[1] - brow[1]) * up[1] + (top[2] - brow[2]) * up[2];
  const fw0 = [ax[1] * up[2] - ax[2] * up[1], ax[2] * up[0] - ax[0] * up[2], ax[0] * up[1] - ax[1] * up[0]];
  const nose = at(1), sg = nose && ((nose[0] - brow[0]) * fw0[0] + (nose[1] - brow[1]) * fw0[1] + (nose[2] - brow[2]) * fw0[2]) < 0 ? -1 : 1, fw = fw0.map((x) => x * sg);
  const rel = (p) => [p[0] - brow[0], p[1] - brow[1], p[2] - brow[2]];
  return {
    u: (p) => { const d = rel(p); return (d[0] * up[0] + d[1] * up[1] + d[2] * up[2]) / D; },
    x: (p) => { const d = rel(p); return (d[0] * ax[0] + d[1] * ax[1] + d[2] * ax[2]) / iod; },
    z: (p) => { const d = rel(p); return (d[0] * fw[0] + d[1] * fw[1] + d[2] * fw[2]) / iod; },
    brow, up, D, iod,
  };
}

/**
 * The avatar's hairline moved up to yours (Dave, 3 Dec): the hair cards slide back over the scalp, each
 * vertex at the front turned about the head's side-to-side axis (through a point well inside the head)
 * so that the front hairline (the lowest card point near the middle) goes to yours and the crown stays;
 * in between, the hair is compressed (or, when yours is lower, stretched) evenly; the turn fades out
 * towards the temples. Returns per-vertex
 * offsets (Float32Array, V x 3, in the rest frame) or null.
 */
export function moveHairline(mesh, anchors, hairline) {
  if (!hairline || !anchors) return null;
  const F = headFrame(mesh, anchors); if (!F) return null;
  const ci = mesh.materials.findIndex((m) => m.flags & 2); if (ci < 0) return null;
  const R = mesh.position, pos = (v) => [R[v * 3], R[v * 3 + 1], R[v * 3 + 2]];
  const c = (p) => [F.x(p), F.u(p) * F.D / F.iod, F.z(p)];   // across, up, forward: all in eye-corner distances
  const centre = [0, 1.0 * F.D / F.iod, -0.9];               // ~9 cm behind the brows, at mid-forehead height
  const theta = (q) => Math.atan2(q[1] - centre[1], q[2] - centre[2]);   // 0 forward, pi/2 straight up
  const cm = mesh.materials[ci], cardV = new Set();
  for (let t = cm.first; t < cm.first + cm.count; t++) cardV.add(mesh.index[t]);
  const cv = [...cardV].map((v) => [v, c(pos(v))]).filter(([, q]) => q[1] > 0.3 * F.D / F.iod);   // not the eyelashes
  const mid = cv.filter(([, q]) => Math.abs(q[0]) < 0.3);
  if (!mid.length) return null;
  const t0 = Math.min(...mid.map(([, q]) => theta(q)));     // the lowest (most forward) card point
  // your hairline's angle: the head's skin at that height on the middle
  const hi = mesh.materials.findIndex((m) => /head/i.test(m.name) && !(m.flags & 2));
  const hm = mesh.materials[hi];
  let best = null;
  for (let t = hm.first; t < hm.first + hm.count; t++) {
    const q = c(pos(mesh.index[t])); if (Math.abs(q[0]) > 0.12) continue;
    const du = Math.abs(q[1] * F.iod / F.D - hairline); if (du > 0.25) continue;
    if (!best || q[2] > best[2]) best = q;
  }
  if (!best) return null;
  // the roots go a little below your hairline (into the skin), so hair meets forehead without a gap;
  // when yours is lower than the avatar's the cards are lengthened down to it (Dave, 3 Dec)
  const th = theta(best) - 0.04, tc = Math.PI / 2 + 0.15;
  if (Math.abs(th - t0) < 0.02) return null;
  const out = new Float32Array(mesh.V * 3);
  const upS = F.up, iod = F.iod;
  // the axes in space, recovered from the frame's functions
  const o = F.brow, axS = [0, 1, 2].map((k) => { const e = [0, 0, 0]; e[k] = 1; return F.x([o[0] + e[0], o[1] + e[1], o[2] + e[2]]) * iod; });
  const fwS = [0, 1, 2].map((k) => { const e = [0, 0, 0]; e[k] = 1; return F.z([o[0] + e[0], o[1] + e[1], o[2] + e[2]]) * iod; });
  let moved = 0;
  for (const [v, q] of cv) {
    const t = theta(q); if (t >= tc) continue;
    // the front only: fading out from the top of the head to the crown (moving the cards at the back
    // bared a band of scalp there; Dave, 3 Dec)
    const tN = t <= t0 ? th : th + ((t - t0) * (tc - th)) / (tc - t0), w = (1 - Math.min(1, Math.max(0, (Math.abs(q[0]) - 0.55) / 0.3))) * Math.min(1, Math.max(0, (q[2] + 1.3) / 0.4));
    const d = (tN - t) * w; if (Math.abs(d) < 1e-4) continue;
    // turn (up, forward) about the centre by d
    const a = q[1] - centre[1], b = q[2] - centre[2], cs = Math.cos(d), sn = Math.sin(d);
    const a2 = b * sn + a * cs, b2 = b * cs - a * sn;
    const du = (a2 - a) * iod, dz = (b2 - b) * iod;           // metres along up and forward
    for (let k = 0; k < 3; k++) out[v * 3 + k] = upS[k] * du + fwS[k] * dz;
    moved++;
  }
  out.moved = moved; out.from = t0; out.to = th;
  return out;
}

/** Hair coverage of the head texture (0..1 per texel): head texels within ~2 cm of a hair card (positions P), eyelashes left out. */
export function hairCover(mesh, anchors, P, W, H, hairline = null) {
  const at = (i) => { const a = anchors[i]; return a ? anchorPoint(mesh, mesh.position, { t: a[0], u: a[1], v: a[2] }) : null; };
  const eyes = [[33, 133], [263, 362]].map(([i, j]) => { const p = at(i), q = at(j); return p && q ? [0, 1, 2].map((k) => (p[k] + q[k]) / 2) : null; }).filter(Boolean);
  const ci = mesh.materials.findIndex((m) => m.flags & 2), hi = mesh.materials.findIndex((m) => /head/i.test(m.name) && !(m.flags & 2));
  const cmap = new Float32Array(W * H);
  if (ci < 0 || hi < 0) return cmap;
  const R = mesh.position, cm = mesh.materials[ci], cardV = new Set();
  for (let t = cm.first; t < cm.first + cm.count; t++) cardV.add(mesh.index[t]);
  const nearEye = (v) => eyes.some((e) => Math.hypot(R[v * 3] - e[0], R[v * 3 + 1] - e[1], R[v * 3 + 2] - e[2]) < 0.035);
  const G = 0.02, grid = new Map();
  for (const v of cardV) { if (nearEye(v)) continue; const k = `${Math.floor(P[v * 3] / G)},${Math.floor(P[v * 3 + 1] / G)},${Math.floor(P[v * 3 + 2] / G)}`; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(v); }
  const nearest = (p) => {
    let best = Infinity; const gx = Math.floor(p[0] / G), gy = Math.floor(p[1] / G), gz = Math.floor(p[2] / G);
    for (let x = gx - 1; x <= gx + 1; x++) for (let y = gy - 1; y <= gy + 1; y++) for (let z = gz - 1; z <= gz + 1; z++) for (const v of grid.get(`${x},${y},${z}`) || []) best = Math.min(best, Math.hypot(P[v * 3] - p[0], P[v * 3 + 1] - p[1], P[v * 3 + 2] - p[2]));
    return best;
  };
  const m = mesh.materials[hi], cover = new Map(), U = mesh.uv;
  // with a hairline: at the front, nothing below it, fading in just above (the painted hair under the
  // cards had shown as a light band below them; Dave, 3 Dec)
  const F = hairline ? headFrame(mesh, anchors) : null;
  // (the front only: the back of the head is lower than any hairline; a bare stripe had appeared there)
  const gate = (p) => { if (!F || Math.abs(F.x(p)) > 0.9 || F.z(p) < -0.7) return 1; const t = Math.min(1, Math.max(0, (F.u(p) - (hairline - 0.12)) / 0.15)); return t * t * (3 - 2 * t); };   // in by the cards' roots (a strip of pale scalp had shown among them)
  const cov = (v) => { if (!cover.has(v)) { const p = [R[v * 3], R[v * 3 + 1], R[v * 3 + 2]], dd = nearest(p); cover.set(v, Math.max(0, Math.min(1, (0.02 - dd) / 0.009)) * gate(p)); } return cover.get(v); };
  for (let t = m.first; t < m.first + m.count; t += 3) {
    const a = mesh.index[t], b = mesh.index[t + 1], c = mesh.index[t + 2], ca = cov(a), cb = cov(b), cc = cov(c);
    if (!ca && !cb && !cc) continue;
    const ua = [U[a * 2] * W, U[a * 2 + 1] * H], ub = [U[b * 2] * W, U[b * 2 + 1] * H], uc = [U[c * 2] * W, U[c * 2 + 1] * H];
    const den = (ub[1] - uc[1]) * (ua[0] - uc[0]) + (uc[0] - ub[0]) * (ua[1] - uc[1]); if (Math.abs(den) < 1e-9) continue;
    const x0 = Math.max(0, Math.floor(Math.min(ua[0], ub[0], uc[0]))), x1 = Math.min(W - 1, Math.ceil(Math.max(ua[0], ub[0], uc[0])));
    const y0 = Math.max(0, Math.floor(Math.min(ua[1], ub[1], uc[1]))), y1 = Math.min(H - 1, Math.ceil(Math.max(ua[1], ub[1], uc[1])));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const X = x + 0.5, Y = y + 0.5, l1 = ((ub[1] - uc[1]) * (X - uc[0]) + (uc[0] - ub[0]) * (Y - uc[1])) / den, l2 = ((uc[1] - ua[1]) * (X - uc[0]) + (ua[0] - uc[0]) * (Y - uc[1])) / den, l3 = 1 - l1 - l2;
      if (l1 < -0.02 || l2 < -0.02 || l3 < -0.02) continue;
      cmap[y * W + x] = Math.max(cmap[y * W + x], l1 * ca + l2 * cb + l3 * cc);
    }
  }
  return cmap;
}

/**
 * Where the moved hair no longer covers the scalp, the painted hair is repainted as skin (the median
 * plain skin of the forehead, counted as skin by the mask so the tint applies). img: the head texture
 * (ImageData, changed in place); before, after: hairCover maps.
 */
export function bareScalp(av, img, before, after) {
  const d = img.data, n = before.length;
  const cs = [[], [], []];
  for (let i = 0; i < n; i += 3) if (plainSkin(d[i * 4 + 3], 230) && before[i] === 0 && after[i] === 0) for (let c = 0; c < 3; c++) cs[c].push(d[i * 4 + c]);
  if (!cs[0].length) return;
  const med = cs.map((a) => { a.sort((x, y) => x - y); return a[a.length >> 1]; });
  for (let i = 0; i < n; i++) {
    const w = Math.max(0, before[i] - after[i]); if (w <= 0.01) continue;
    for (let c = 0; c < 3; c++) d[i * 4 + c] = Math.round(d[i * 4 + c] * (1 - w) + med[c] * w);
    d[i * 4 + 3] = Math.round(d[i * 4 + 3] * (1 - w) + 255 * w);
  }
}

/**
 * The mesh's normals (octahedral, as mesh.normal) with the hair cards' taken from the head under them, so that a recoloured
 * figure's locks are lit as the hair painted beside them (each the mean of the head's normals within ~2.5 cm, the nearest most).
 */
export function cardNormals(mesh) {
  if (mesh._cardNormals) return mesh._cardNormals;
  const cm = mesh.materials.find((m) => m.flags & 2), hm = mesh.materials.find((m) => /head/i.test(m.name) && !(m.flags & 2)); if (!cm || !hm) return null;
  const P = mesh.position, out = new Uint32Array(mesh.normal);
  const used = (m) => [...new Set(mesh.index.subarray(m.first, m.first + m.count))], H = used(hm).map((v) => [P[3 * v], P[3 * v + 1], P[3 * v + 2], ...decodeOctNormal(mesh.normal[v])]);
  for (const v of used(cm)) {
    let near = Infinity; const D = H.map((h) => { const q = Math.hypot(h[0] - P[3 * v], h[1] - P[3 * v + 1], h[2] - P[3 * v + 2]); if (q < near) near = q; return q; });
    const n = [0, 0, 0]; H.forEach((h, i) => { const w = Math.max(0, 1 - (D[i] - near) / 0.025); if (w) for (let c = 0; c < 3; c++) n[c] += w * h[3 + c]; });
    const l = Math.hypot(...n); if (l > 1e-3) out[v] = encodeOctNormal(n[0] / l, n[1] / l, n[2] / l);
  }
  return (mesh._cardNormals = out);
}
