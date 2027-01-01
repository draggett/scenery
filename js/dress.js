/**
 * One figure's head on another's dressed body (notes/clothing-tool-plan.md, stage 1; Dave, 24 Dec: "Please start").
 *
 * Rocketbox's modern figures are sculpted in their clothes, so clothes go on a mannequin (a sports figure, as the groom's are) and the
 * chosen figure's head goes on its neck. All the men share one skeleton and one layout of the head's texture, and so do all the women,
 * so: both necks are cut along one line just above the chosen figure's collar; the mannequin's neck is drawn to the other's girth at
 * the line; a strip joins the two; and one picture serves both, the mannequin's neck in it brought to the other's skin tone.
 */
import { Avatar, eachTexel } from './avatar.js';
import { bitmapOf, sourceOf, plainSkin } from './pixels.js';
import { invert } from './mat4.js';
import { wear } from './fabric.js';
import { dressedHead } from './face-bake3.js';

const NA = 72;                                                 // (the line round the neck, a height every 5 degrees)
let CENTRE = 0.004, HZ = 1.587;                                // (the neck's middle, front to back, and the head bone's height, set in putHead; rest space: metres, z up, the front at -y)
const angleOf = (x, y) => Math.atan2(x, -(y - CENTRE));
/** A value kept every 5 degrees, at angle a. */
const at = (T, a) => { const u = ((a / (2 * Math.PI)) * NA + 2 * NA) % NA, i = Math.floor(u), f = u - i; return T[i] * (1 - f) + T[(i + 1) % NA] * f; };
const ease = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t); };
const headOf = (mesh) => mesh.materials.findIndex((m) => /head/i.test(m.name) && !(m.flags & 2));

/** The heights of a head's lower edge round the neck (its rim), the highest near each angle. */
function rimHeights(mesh, mi) {
  const P = mesh.position, M = mesh.materials[mi], key = (v) => `${Math.round(P[3 * v] * 2e4)},${Math.round(P[3 * v + 1] * 2e4)},${Math.round(P[3 * v + 2] * 2e4)}`, edges = new Map();
  for (let t = M.first; t < M.first + M.count; t += 3) for (let k = 0; k < 3; k++) {
    const a = mesh.index[t + k], b = mesh.index[t + (k + 1) % 3], ka = key(a), kb = key(b); if (ka === kb) continue;
    const e = ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`, q = edges.get(e); if (q) q[2]++; else edges.set(e, [a, b, 1]);
  }
  const z = new Float32Array(NA).fill(-1);
  for (const [a, b, n] of edges.values()) if (n === 1) for (let s = 0; s <= 8; s++) {
    const p = [0, 1, 2].map((k) => P[3 * a + k] + (P[3 * b + k] - P[3 * a + k]) * s / 8), r = Math.hypot(p[0], p[1] - CENTRE);
    if (p[2] > HZ + 0.033 || r < 0.025) continue;                    // (the mouth's and the eyes' edges)
    const i = Math.round((angleOf(p[0], p[1]) / (2 * Math.PI)) * NA + NA) % NA; z[i] = Math.max(z[i], p[2]);
  }
  for (let n = 0; n < NA && z.some((q) => q < 0); n++) { const q = z.slice(); for (let i = 0; i < NA; i++) if (z[i] < 0) q[i] = Math.max(z[(i + 1) % NA], z[(i + NA - 1) % NA]); z.set(q); }
  return z;
}

/**
 * The triangles of a material on one side of the line (above: +1, below: -1), those it crosses split there.
 * add: where new vertices go. Returns { kept: per triangle, its indices or null where taken away, extra, loop: the line's new vertices }.
 */
function cutAt(mesh, from, count, f, side, add) {
  const kept = [], extra = [], edge = new Map(), loop = [];
  const cross = (a, b) => {
    const key = a < b ? a * 1e6 + b : b * 1e6 + a; if (edge.has(key)) return edge.get(key);
    const fa = f(a), t = fa / (fa - f(b)), v = add.base + add.pos.length / 3, near = t < 0.5 ? a : b;
    for (let k = 0; k < 3; k++) add.pos.push(mesh.position[3 * a + k] + (mesh.position[3 * b + k] - mesh.position[3 * a + k]) * t);
    for (let k = 0; k < 2; k++) add.uv.push(mesh.uv[2 * a + k] + (mesh.uv[2 * b + k] - mesh.uv[2 * a + k]) * t);
    add.nrm.push(mesh.normal[near]); add.bi.push(mesh.boneIdx[near]); add.w.push(mesh.weights[near]);
    edge.set(key, v); loop.push(v); return v;
  };
  for (let o = from; o < from + count; o += 3) {
    const t = [mesh.index[o], mesh.index[o + 1], mesh.index[o + 2]], on = t.map((v) => f(v) * side > 0), n = on.filter(Boolean).length;
    if (n === 3) { kept.push(t); continue; }
    kept.push(null); if (!n) continue;
    const odd = on.findIndex((q) => (n === 1 ? q : !q)), a = t[odd], b = t[(odd + 1) % 3], c = t[(odd + 2) % 3], ab = cross(a, b), ac = cross(a, c);
    if (n === 1) extra.push(a, ab, ac); else extra.push(ab, b, c, ab, c, ac);
  }
  return { kept, extra, loop };
}

/**
 * The head of donor (an Avatar) on av (a dressed Avatar, its mannequin's head still on it): av changed in place.
 * collar: how far under the line clothes painted on the mannequin's own neck begin (m: the lord's shirt and fur, the lady's neckline are part of
 * the head's picture), or null for none; painted: whatever is painted below there is cloth (the nun's linen, near enough to skin in colour). Returns what it did, for the tests and the trial page.
 */
export async function putHead(av, donor, { collar = 0, painted = false } = {}) {
  // (one of the modern figures' clothes: its own hair's cards go with its head)
  if (!av.outfit) {
    const on = av.mesh.materials.map((m) => !(m.flags & 2)), left = (l) => l?.filter((_, i) => on[i]);
    av.mesh = { ...av.mesh, materials: left(av.mesh.materials) }; av.images = left(av.images); av.skinPixels = left(av.skinPixels); av.cardPixels = [];
  }
  const A = av.mesh, D = donor.mesh, ha = headOf(A), hd = headOf(D), HA = A.materials[ha], HD = D.materials[hd];
  const hb = invert(A.skeleton.bones.find((b) => / Head$/.test(b.name)).boneInverse); HZ = hb[14]; CENTRE = hb[13] + 0.012;
  const ra = rimHeights({ ...A, index: av.headIndex ?? A.index }, ha);
  // (its hair that is in its head's own mesh, a ponytail reaching down past the line, goes as well: what moves with the head alone, well behind the neck)
  if (!av.outfit) {
    const hb = A.skeleton.bones.findIndex((b) => / Head$/.test(b.name)), tail = (v) => { let w = 0; for (let k = 0; k < 4; k++) if (((A.boneIdx[v] >>> (8 * k)) & 255) === hb) w += (A.weights[v] >>> (8 * k)) & 255; return w > 240 && A.position[3 * v + 1] > CENTRE + 0.085; };
    A.index = A.index.slice(); for (let i = HA.first; i < HA.first + HA.count; i += 3) if ([0, 1, 2].every((k) => tail(A.index[i + k]))) A.index[i + 1] = A.index[i + 2] = A.index[i];
  }
  // --- the line: 1 cm above the collar the head came out of, and at least 4 cm above the mannequin's own rim, evened out
  const rd = rimHeights(D, hd); let line = new Float32Array(NA);
  const high_ = !av.outfit && ra[NA >> 1] > HZ - 0.02;
  // (the mannequin's own head back on, bald for a hairstyle: it reaches down to its chest, and the lord's shirt and fur painted there had gone with it; at the throat, as the others; 26 Dec)
  const bare_ = /^sports_/.test(donor.body);
  // (a high collar's own neck may end above that, at the back: 2 cm above its end, to have room to ease the neck out to the collar)
  const want = line.map((_, i) => Math.max(rd[i] + 0.01, Math.min(ra[i], HZ - 0.052) + 0.04, high_ ? Math.min(ra[i] + 0.02, HZ + 0.012) : -9, bare_ ? HZ - 0.055 : -9)); line.set(want);
  for (let n = 0; n < 12; n++) { const q = line.slice(); for (let i = 0; i < NA; i++) q[i] = Math.max(want[i], 0.5 * line[i] + 0.25 * (line[(i + 1) % NA] + line[(i + NA - 1) % NA])); line = q; }
  const heights = (P) => (v) => P[3 * v + 2] - at(line, angleOf(P[3 * v], P[3 * v + 1]));

  // --- both cut there: new vertices after the mannequin's, then the donor's, then those of the two cuts
  const add = { base: A.V, pos: [], uv: [], nrm: [], bi: [], w: [] };
  const low = cutAt(A, HA.first, HA.count, heights(A.position), -1, add);
  const nLow = add.pos.length / 3, off = A.V + nLow, up = { base: D.V, pos: [], uv: [], nrm: [], bi: [], w: [] };
  // (hair hanging clear of the neck, a ponytail in the head's own mesh, moves with the head's bone alone: all of it stays)
  const headBone = D.skeleton.bones.findIndex((b) => / Head$/.test(b.name)), hd_ = heights(D.position);
  const hangs = (v) => { let w = 0; for (let k = 0; k < 4; k++) if (((D.boneIdx[v] >> (8 * k)) & 255) === headBone) w += (D.weights[v] >>> (8 * k)) & 255; return w > 240 && Math.hypot(D.position[3 * v], D.position[3 * v + 1] - CENTRE) > 0.075; };
  const high = cutAt(D, HD.first, HD.count, (v) => (hd_(v) < 0.001 && hangs(v) ? 0.001 : hd_(v)), 1, up);

  // (the donor's bones, by name)
  const names = A.skeleton.bones.map((b) => b.name), map = D.skeleton.bones.map((b) => Math.max(0, names.indexOf(b.name)));
  const bones = (b) => (map[b & 255] | (map[(b >> 8) & 255] << 8) | (map[(b >> 16) & 255] << 16) | (map[(b >>> 24) & 255] << 24)) >>> 0;
  const V = off + D.V + up.pos.length / 3, join = (T, k, a, b, c, d, fn = (x) => x) => { const B = new T(k * V); B.set(a); B.set(b, k * A.V); B.set(c.map(fn), k * off); B.set(d.map(fn), k * (off + D.V)); return B; };
  const position = join(Float32Array, 3, A.position, add.pos, D.position, up.pos), uv = join(Float32Array, 2, A.uv, add.uv, D.uv, up.uv);
  const normal = join(Uint32Array, 1, A.normal, add.nrm, D.normal, up.nrm), weights = join(Uint32Array, 1, A.weights, add.w, D.weights, up.w), boneIdx = join(Uint32Array, 1, A.boneIdx, add.bi, D.boneIdx, up.bi, bones);

  // --- the two edges round the neck, by angle, one point where a texture seam has several
  const ring = (vs) => {
    const q = vs.map((v) => ({ v, a: angleOf(position[3 * v], position[3 * v + 1]), r: Math.hypot(position[3 * v], position[3 * v + 1] - CENTRE) })).filter((p) => p.r > 0.025).sort((p, s) => p.a - s.a);
    const o = []; for (const p of q) if (!o.length || p.a - o[o.length - 1].a > 1e-4 || Math.abs(p.r - o[o.length - 1].r) > 2e-3) o.push({ ...p, all: [p.v] }); else o[o.length - 1].all.push(p.v); return o;
  };
  const lo = ring(low.loop), hi = ring(high.loop.map((v) => v + off));
  const radius = (R) => { const T = new Float32Array(NA); for (let i = 0; i < NA; i++) { let a = (i / NA) * 2 * Math.PI; if (a > Math.PI) a -= 2 * Math.PI; let j = R.findIndex((p) => p.a >= a); const q = R[(j < 0 ? 0 : j)], p = R[(j <= 0 ? R.length : j) - 1], pa = j <= 0 ? p.a - 2 * Math.PI : p.a, qa = j < 0 ? q.a : q.a, aa = j < 0 ? a - 2 * Math.PI : a, t = Math.min(1, Math.max(0, (aa - pa) / Math.max(1e-6, qa - pa))); T[i] = p.r + (q.r - p.r) * t; } return T; };
  const rLo = radius(lo), rHi = radius(hi), grow = rLo.map((r, i) => rHi[i] - r);
  // --- the mannequin's neck to the donor's girth at the line, easing to nothing at its own rim, which the clothes are joined to
  for (const v of new Set([...low.kept.flatMap((t) => t ?? []), ...low.extra])) {
    const x = position[3 * v], y = position[3 * v + 1] - CENTRE, z = position[3 * v + 2], a = angleOf(x, y + CENTRE), r = Math.hypot(x, y); if (r < 0.025) continue;
    const zl = at(line, a), zr = Math.min(at(ra, a), HZ - 0.057) + 0.004, k = ease(1 - (zl - z) / Math.max(0.03, zl - zr)); if (k <= 0) continue;
    const s = 1 + (at(grow, a) * k) / r; position[3 * v] = x * s; position[3 * v + 1] = CENTRE + y * s;
  }
  // --- the strip: from each edge's points to the other's, by angle; at the line both take the donor's bones and lighting, so nothing parts or shows
  const strip = [], uvOf = (v, w) => Math.abs(uv[2 * v] - uv[2 * w]), best = (p, w) => p.all.reduce((a, b) => (uvOf(b, w) < uvOf(a, w) ? b : a));
  for (const p of lo) { const h = hi.reduce((a, b) => (Math.abs(b.a - p.a) < Math.abs(a.a - p.a) ? b : a)); for (const v of p.all) { boneIdx[v] = boneIdx[h.v]; weights[v] = weights[h.v]; normal[v] = normal[h.v]; } }
  for (let i = 0, j = 0; i < lo.length || j < hi.length;) {
    const l0 = lo[i % lo.length], h0 = hi[j % hi.length], l1 = lo[(i + 1) % lo.length], h1 = hi[(j + 1) % hi.length];
    const la = i + 1 >= lo.length ? l1.a + 2 * Math.PI : l1.a, ha_ = j + 1 >= hi.length ? h1.a + 2 * Math.PI : h1.a;
    if (j >= hi.length || (i < lo.length && la < ha_)) { const h = h0.v; strip.push(best(l0, h), best(l1, h), h); i++; } else { const l = l0.v; strip.push(l, best(h1, l), best(h0, l)); j++; }
  }

  // --- the index: the head's material holds the donor's triangles first, in their order (a captured face finds them by number), those below the line
  // drawn to a point; then its cut edge, the strip, and the mannequin's neck. The donor's hair cards in a material of their own at the end
  const headTris = high.kept.flatMap((t) => (t ? t.map((v) => v + off) : [off, off, off]));
  headTris.push(...high.extra.map((v) => v + off), ...strip, ...low.kept.flatMap((t) => t ?? []), ...low.extra);
  const cards = D.materials.map((m, i) => i).filter((i) => D.materials[i].flags & 2), lots = [], materials = []; let first = 0;
  A.materials.forEach((m, i) => { const t = i === ha ? headTris : A.index.subarray(m.first, m.first + m.count); lots.push(t); materials.push({ ...m, first, count: t.length }); first += t.length; });
  for (const c of cards) { const m = D.materials[c], t = D.index.subarray(m.first, m.first + m.count).map((v) => v + off); lots.push(t); materials.push({ ...m, first, count: t.length }); first += t.length; }
  const index = new Uint32Array(first); lots.forEach((t, i) => index.set(t, materials[i].first));

  // --- one picture for the whole head: the donor's, with the mannequin's neck below the line in the donor's tone
  const base = av.headBare ?? av.skinPixels[ha], own = donor.skinPixels[hd], W = own.width, H = own.height, under = base.width === W && base.height === H ? base : await resized(base, W, H);
  const neckCloth = new Uint8Array(W * H), worn = av.skinPixels[ha], cloth = av.headBare && collar !== null ? painted ? new Uint8Array(worn.width * worn.height).fill(1) : dressedHead(av.headBare, worn, av.outfit?.beard).keep : null, wornAt = (i) => Math.floor(((i / W | 0) * worn.height) / H) * worn.width + Math.floor(((i % W) * worn.width) / W);
  const out = new ImageData(new Uint8ClampedArray(own.data), W, H), o = out.data, u = av.outfit ? under.data : new Uint8ClampedArray(under.data), HF = new Float32Array(W * H).fill(-9), LF = new Float32Array(W * H).fill(-9);
  const fAt = (x, y, z) => z - at(line, angleOf(x, y)), neck = (vs, P) => vs.every((v) => P[3 * v + 2] < HZ + 0.093);
  eachTexel(D, hd, W, H, (vs) => neck(vs, D.position) && !vs.some(hangs), (k, x, y, z) => { const f = fAt(x, y, z); if (f > -0.002) HF[k >> 2] = Math.max(HF[k >> 2], f); });
  if (!av.outfit) eachTexel(D, hd, W, H, (vs) => vs.some(hangs), (k) => { HF[k >> 2] = 1; });   // (the new head's own hair, hanging behind: left alone)
  const nape = new Float32Array(W * H);
  eachTexel(A, ha, W, H, (vs) => neck(vs, A.position), (k, x, y, z) => { nape[k >> 2] = ease((y - CENTRE) / 0.03); const f = fAt(x, y, z); if (f <= 0.03 && LF[k >> 2] < -8) LF[k >> 2] = f - 1; });   // (stored less 1: -9 is nothing there)
  // (the tone: donor to mannequin, where both show skin just above the line, in 24 columns across the picture, then evened out)
  const NC = 24, cols = Array.from({ length: NC }, () => [[], [], []]), all = [[], [], []];
  for (let i = 0; i < W * H; i++) if (HF[i] > 0.006 && HF[i] < 0.045 && o[4 * i + 3] > 170 && plainSkin(u[4 * i + 3], 235)) { const c = Math.floor(((i % W) / W) * NC); for (let k = 0; k < 3; k++) { const q = (o[4 * i + k] + 1) / (u[4 * i + k] + 1); cols[c][k].push(q); all[k].push(q); } }
  const lum = (i) => 0.3 * o[4 * i] + 0.59 * o[4 * i + 1] + 0.11 * o[4 * i + 2], lq = [];
  for (let i = 0; i < W * H; i += 5) if (HF[i] > 0.006 && plainSkin(o[4 * i + 3], 235)) lq.push(lum(i));
  const med = (q) => { q.sort((x, y) => x - y); return q[q.length >> 1]; }, tone = all.map((q) => (q.length ? med(q) : 1)), skinLum = lq.length ? med(lq) : 160;
  let G = cols.map((c) => c.map((q, k) => (q.length > 60 ? Math.min(1.3 * tone[k], Math.max(0.7 * tone[k], med(q))) : tone[k])));
  for (let n = 0; n < 3; n++) G = G.map((g, i) => g.map((q, k) => 0.5 * q + 0.25 * ((G[i - 1] ?? G[NC - 1])[k] + (G[i + 1] ?? G[0])[k])));
  // (a modern figure's own hair, painted down its nape: skin instead)
  if (!av.outfit) {
    const sk = [0, 1, 2].map((k) => { const q = []; for (let i = 0; i < W * H; i += 5) if (HF[i] > 0.006 && plainSkin(o[4 * i + 3], 235)) q.push(o[4 * i + k]); return (q.length ? med(q) : 160) / tone[k]; }), sl = 0.3 * sk[0] + 0.59 * sk[1] + 0.11 * sk[2];
    for (let i = 0; i < W * H; i++) if (HF[i] > -8 || LF[i] > -8) { const l = 0.3 * u[4 * i] + 0.59 * u[4 * i + 1] + 0.11 * u[4 * i + 2], m = Math.max(nape[i], 1 - ease((l / sl - 0.5) / 0.3)); if (m) { for (let k = 0; k < 3; k++) u[4 * i + k] += (0.85 * sk[k] - u[4 * i + k]) * m; } u[4 * i + 3] = 255; }   // (all of it open to the skin tone: in the collar's shadow it had stayed its own orange beside a pale face; Dave, 26 Dec)
  }
  for (let i = 0; i < W * H; i++) {
    const below = LF[i] > -8, f = HF[i] > -8 ? HF[i] : below ? LF[i] + 1 : null; if (f === null) continue;
    if (cloth && below && HF[i] < -8 && f < -collar) { const w = wornAt(i); if (cloth[w] && !worn.data[4 * w + 3]) { for (let k = 0; k < 3; k++) o[4 * i + k] = worn.data[4 * w + k]; o[4 * i + 3] = 0; neckCloth[i] = 1; continue; } }
    // (over the last 3 cm of the donor's own neck, past the collar's shadow on it, which the skin mask leaves out; hair, far darker than skin, stays)
    const mix = HF[i] > -8 ? (1 - ease((HF[i] - 0.006) / 0.026)) * ease((lum(i) / skinLum - 0.3) / 0.2) * (av.outfit ? 1 : ease((o[4 * i + 3] / 255 - 0.3) / 0.4)) : 1; if (!mix) continue;
    const x = ((i % W) / W) * NC - 0.5, c = Math.floor(x), s = x - c, far = ease(-f / 0.08), g0 = G[(c + NC) % NC], g1 = G[(c + 1) % NC];
    for (let k = 0; k < 3; k++) { const g = (g0[k] * (1 - s) + g1[k] * s) * (1 - far) + tone[k] * far; o[4 * i + k] = o[4 * i + k] * (1 - mix) + u[4 * i + k] * g * mix; }
    o[4 * i + 3] = o[4 * i + 3] * (1 - mix) + u[4 * i + 3] * mix;
  }

  const images = av.images.slice(), pix = av.skinPixels.slice(), cp = [];
  images[ha] = await bitmapOf(out); pix[ha] = out;
  for (const c of cards) { images.push(donor.images[c]); pix.push(donor.skinPixels[c]); cp[images.length - 1] = donor.cardPixels?.[c]; }
  av.mesh = { ...A, __warpGraph: undefined, ...(donor.bald && { baldUV: D.baldUV, baldSeam: (D.baldSeam ?? []).map((v) => v + off), donorMask: D.donorMask, donorGain: D.donorGain }), garmentEnd: A.V, V, I: index.length, position, normal, uv, boneIdx, weights, index, materials, ...(A.fitPosition && { fitPosition: (() => { const F = position.slice(); F.set(A.fitPosition); return F; })() }) };
  av.images = images; av.skinPixels = pix; av.cardPixels = cp; av.skinRef = donor.skinRef; av.headBare = undefined; av.neckCloth = neckCloth;   // (nothing painted on this head but the collar)
  av.headFrom = av.base = donor.body; av.bald = donor.bald; av.headShift = materials[ha].first - HD.first;   // (whose head it is: its landmarks and anchors)
  return { line, tone, skin: [0, 1, 2].map((k) => { const q = []; for (let i = 0; i < W * H; i += 5) if (HF[i] > 0.006 && plainSkin(own.data[4 * i + 3], 235)) q.push(own.data[4 * i + k]); return q.length ? med(q) : 170; }), grow, rings: [lo.length, hi.length], strip: strip.length / 3 };
}

/**
 * A figure's clothes' picture at half the size: a quarter of the memory, its pixels let go too (only the head's are painted on). Averaged from its pixels,
 * colour and mask apart, where they are known: a resized bitmap has its colours darkened by its mask in Safari.
 */
export const halfClothes = (av) => halfPicture(av, (m) => /body/i.test(m.name), 'half');
/** The head's too, for one only ever drawn (an activity's own figures on an iPad): no face is painted on it afterwards. */
export const halfHead = (av) => halfPicture(av, (m) => /head/i.test(m.name) && !(m.flags & 2), 'head');
/** The head as it is drawn at half the size, after all painting: the painted one if there is one (a visitor's, on an iPad: Dave, 1 Jan). Nothing can be painted on it again. */
export async function halfFace(av) {
  const i = av.mesh.materials.findIndex((m) => /head/i.test(m.name) && !(m.flags & 2)), own = av.ownImages?.[i];
  if (!((own ?? av.images[i])?.width >= 2048) || own?.crop) return av; if (!own) return halfHead(av);   // (never under 1024: most figures' heads are that already, the dressed ones' twice)
  av.ownImages = { ...av.ownImages, [i]: await halved(own) }; return av;   // (a new list: the old one may still be on its way to this browser's store)
}
async function halved(was) {
  const s = sourceOf(was); if (!s) return createImageBitmap(was, { resizeWidth: was.width >> 1, resizeHeight: was.height >> 1, resizeQuality: 'high', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const W = s.width >> 1, H = s.height >> 1, o = new ImageData(W, H), a = s.data, d = o.data;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = 4 * (2 * y * s.width + 2 * x), j = i + 4 * s.width, k = 4 * (y * W + x); for (let c = 0; c < 4; c++) d[k + c] = (a[i + c] + a[i + 4 + c] + a[j + c] + a[j + 4 + c] + 2) >> 2; }
  return bitmapOf(o);
}
async function halfPicture(av, which, name) {
  const mi = av.mesh.materials.findIndex(which), was = av.images[mi]; if (!was || was.width < 1024) return av;
  const px = av.skinPixels?.[mi], im = await halved(was);
  av.images = av.images.map((x) => (x === was ? im : x)); if (px) av.skinPixels = av.skinPixels.map((x) => (x === px ? null : x)); av.cacheKey = `${av.cacheKey || av.body}~${name}`;   // (a sheer part shares it)
  return av;
}

async function resized(img, W, H) {
  const c = new OffscreenCanvas(W, H), x = c.getContext('2d', { willReadFrequently: true }), bm = async (q) => createImageBitmap(q, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const solid = new ImageData(new Uint8ClampedArray(img.data), img.width, img.height), mask = new ImageData(img.width, img.height);
  for (let i = 0; i < img.data.length; i += 4) { solid.data[i + 3] = 255; mask.data[i] = img.data[i + 3]; mask.data[i + 3] = 255; }   // (colour and mask apart, or the canvas loses the colour where the mask is 0)
  x.drawImage(await bm(solid), 0, 0, W, H); const a = x.getImageData(0, 0, W, H); x.drawImage(await bm(mask), 0, 0, W, H); const m = x.getImageData(0, 0, W, H).data;
  for (let i = 0; i < m.length; i += 4) a.data[i + 3] = m[i]; return a;
}

/**
 * A dressed figure (template: an OUTFITS name) with another's head (null: its own); without: garment parts left off with a new head (the groom's
 * coif, made to his own skull); cloths: fabrics and colours (js/fabric.js wear).
 */
export async function dress(template, head, { without = [], cloths = null, collar, painted, bald = false } = {}) {
  const [av, donor] = await Promise.all([Avatar.load(template, { without: head ? without : [], bald: !head && bald }), head ? Avatar.load(head, { bald }) : null]);
  if (donor) { av.report = await putHead(av, donor, { collar, painted }); av.cacheKey = `${template}+${head}${donor.bald ? '#bald' : ''}+${without.join()}`; }
  return wear(av, template, cloths, av.report?.skin);
}
