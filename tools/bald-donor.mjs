// Bald clones from donors (Dave, 3 Dec: "if the ears are covered we need to replace them with ears from
// heads whose ears are not covered, likewise for the neck ... using the same sex models"; plan and
// donors in docs/bald-donors.md). Per figure: its own face is kept (and its ears, where uncovered);
// everything else on the head (scalp, back and sides, ears where covered, the neck down to where the
// head meets the body) comes from a same-sex donor that shows it uncovered: man: waistcoat
// (business_male_04, bald) for men, woman: scrubs (medical_female_01, her bald clone from
// data/bald-heads.json) for women. The donor's part is carried onto the figure through GNM fitted to
// both faces (each donor point moves with the difference between the two fitted GNM heads at its
// nearest GNM point), its edges snapped onto the kept face's edge, the ears' and the body's neck ring
// (the change eased into it over a couple of centimetres), and stitched there with a strip of
// triangles. Output data/bald-donor.json, applied by js/avatar.js applyBald.
//
// node tools/bald-donor.mjs [body ...]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { decodeMeshFile, applyBald } from '../js/avatar.js';
import { headFrame } from '../js/hair-colour.js';
import { anchorPoint } from '../js/head-anchors.js';
import { HEAD, buf, loadGNM, fitGNM, nearestOnTri, bodyFile } from './gnm-fit.mjs';

const DONOR = { M: 'business_male_04', F: 'medical_female_01' };
// (no woman is bald: woman: scrubs is made first from the men's donor, keeping her own face, jaw, ears and
// neck, the scalp the waistcoat man's fitted to her skull; that clone, with its skin, is then the women's
// donor; Dave, 3 Dec: ears and neck from the same sex)
// (and the sports figures, which our own are made on, 26 Dec: ears and neck bare, so only the scalp is another's)
const STAGE1 = { medical_female_01: 'business_male_04', sports_female_01: 'business_male_04', sports_male_01: 'business_male_04' };
const STAGE1_NECK = -3.0;                                  // (head frame u: below it, all round, her own neck kept)
// (and in front of each ear down to the jaw: her ears and jaw one piece with her face on both meshes, so
// the two edges pair)
const earLink = (F, p) => { const u = F.u(p), x = Math.abs(F.x(p)), z = F.z(p); return x > 0.68 && z > -1.15 && z < -0.6 && u > -3.2 && u < -0.6; };
const KEEP_EARS = new Set(['sports_female_01', 'sports_male_01', 'medical_female_01', 'business_male_04']);
const CHIN = -3.5;                                         // head frame u: below it, the neck
const keyOf = (p) => `${Math.round(p[0] * 1e4)},${Math.round(p[1] * 1e4)},${Math.round(p[2] * 1e4)}`;   // (a point, welded to 0.1 mm)
const sexOf = (b) => (/female/.test(b) ? 'F' : 'M');

const anchors = JSON.parse(readFileSync(new URL('../data/head-anchors.json', import.meta.url), 'utf8')).bodies;
const baldOld = JSON.parse(readFileSync(new URL('../data/bald-heads.json', import.meta.url), 'utf8')).bodies;
const outPath = new URL('../data/bald-donor.json', import.meta.url);
const out = existsSync(outPath) ? JSON.parse(readFileSync(outPath, 'utf8')) : { bodies: {} };
out.about = 'Bald clones from same-sex donors (tools/bald-donor.mjs; docs/bald-donors.md): per body, removed (head material triangles dropped: offsets within the material, made degenerate), and new vertices pos (x 1e5, rest frame), nrm (octahedral 2 x snorm16, from the new surface), nrmT (pairs: a figure vertex along the stitch, its new normal), uv (one neck texel), uvs (the donor\'s own UVs x 1e4: the Rocketbox heads share one layout), coreTex (the figure\'s face core: its own texels), shave (painted beard there: the donor\'s), reUV (triples: a kept figure vertex outside the core, its donor UV x 1e4), bones/weights (4 x 8 bits each), tris (>= 0: a new vertex; < 0: the body\'s own vertex -(i + 1)), seam (the kept vertices along the stitches)';

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len = (a) => Math.hypot(a[0], a[1], a[2]), norm = (a) => { const l = len(a) || 1; return a.map((x) => x / l); };

const G = loadGNM();
function loadBody(body, bald = false) {
  let mesh = decodeMeshFile(buf(bodyFile(body)));
  if (bald) mesh = applyBald(mesh, baldOld[body]);
  return mesh;
}
const headMat = (m) => m.materials.find((x) => /head/i.test(x.name) && !(x.flags & 2));
const bodyMat = (m) => m.materials.find((x) => /body/i.test(x.name));
/** Welded ids by position for a mesh's vertices. */
function welder(m, q = 1e5) {   // (q: 1e4 for a clone as donor, welded as its seams were checked: to 0.1 mm)
  const P = m.position, ids = new Map(), rep = [];
  const idOf = (v) => { const k = `${Math.round(P[3 * v] * q)},${Math.round(P[3 * v + 1] * q)},${Math.round(P[3 * v + 2] * q)}`; if (!ids.has(k)) { ids.set(k, rep.length); rep.push(v); } return ids.get(k); };
  return { idOf, rep, at: (id) => [P[3 * rep[id]], P[3 * rep[id] + 1], P[3 * rep[id] + 2]] };
}
/** The face's core, the ears and the inside of the head, in a head frame (js/hair-colour.js headFrame). */
// the jaw (Dave, 3 Dec: "preserve the jaw shape for the front and side views, as that part of the head
// is not affected by the presence of hair"): in front of the ears, below the cheekbones, down to the
// chin's level; men only for now (a woman's bob can hang over it)
// a woman's: only the front of the neck below the chin (her hair can hang over the jaw's sides; never over this)
const isJawF = (F, p) => F.u(p) < CHIN && F.z(p) > -0.6;   // (its back edge in line with the face's: a step there, at her jaw's angle, had left a flap under woman: blazer and jeans' ear; Dave, 3 Dec)
const isJaw = (F, p) => { const u = F.u(p), z = F.z(p); return u < -1.0 && z > -0.85; };   // (and the front of the neck below it, down to the body: a man's is never covered; Dave, 3 Dec: the jaw kept from below too)
// painted beards replaced with the donor's plain skin (Dave, 3 Dec; sculpted beards to revisit)
const SHAVE = new Set(['male_adult_04', 'medical_male_01']);   // (the hoodie's beard; the scrubs' goatee)
const isBeard = (F, p) => { const u = F.u(p), x = Math.abs(F.x(p)), z = F.z(p); if (x < 0.36 && u < -2.0 && u > -2.65) return false; return z > -0.85 && (u < -1.7 || (x > 0.4 && u < -1.0)); };   // (not the lips)   // (down the front of the neck too)
// painted sideburns (every man: hair in front of the ears on the kept jaw) the same way
const isSideburn = (F, p) => { const u = F.u(p), x = Math.abs(F.x(p)), z = F.z(p); return z > -0.85 && x > 0.62 && u > -2.0 && u < 0.6; };
const faceCore = (F, p) => { const u = F.u(p), x = Math.abs(F.x(p)), z = F.z(p); return z > -0.6 && x < 0.78 && u < 1.0 - Math.max(0, x - 0.5) * 2.2 && u > CHIN; };   // (the front of the neck goes too: one ring round the face, one round the neck)
const isEar = (F, p) => { const u = F.u(p), x = Math.abs(F.x(p)), z = F.z(p); return x > 0.82 && u > -2.7 && u < 0.5 && z < -0.85 && z > -2.1; };   // (bounded behind: a piece of the back of the head had been kept as an island)
// the ear box's upper part (above u -0.6): only what stands off the skull (the ear's rim) and is not painted
// as hair; a woman's hair sculpted over and behind her ear, 10-14 mm out, had been kept with the ear and
// stood out as fins on her bald clone, and the plain scalp there is the donor's on both sides; anywhere in
// the box, nothing painted as hair (woman: scrubs' hair over her nape, loose points there; Dave, 3 Dec)
const earSeed = (F, fit, p, hairy) => { if (!isEar(F, p) || hairy) return false; if (F.u(p) < -0.6) return true; const h = fit.closest(p); return !!(h && h.d > 0.004); };
// each head vertex's paint (data/hair-paint.json) against the cheeks' skin: hair where it is far off
// (the measure and its bar copied from tools/bald-heads.mjs)
const PAINT = JSON.parse(readFileSync(new URL('../data/hair-paint.json', import.meta.url), 'utf8')).bodies;
function hairPainted(body, mesh, F) {
  const rgb = PAINT[body] || [], P = mesh.position, out = new Set(), feat = (c) => { const s2 = c[0] + c[1] + c[2] + 1e-6; return [c[0] / s2, c[1] / s2, s2 / 765]; };
  const cheek = (v) => { const p = [P[3 * v], P[3 * v + 1], P[3 * v + 2]], u = F.u(p), x = Math.abs(F.x(p)), z = F.z(p); return z > -0.5 && x > 0.25 && x < 0.6 && u > -2.4 && u < -1.0; };
  const cheeks = []; rgb.forEach((c, v) => { if (c && cheek(v)) cheeks.push(feat(c)); }); if (cheeks.length < 20) return out;
  const md = (a) => { const b = a.slice().sort((x, y) => x - y); return b[b.length >> 1]; }, sk = [0, 1, 2].map((k) => md(cheeks.map((q) => q[k])));
  const dist = (c) => { const f = feat(c); return Math.hypot((f[0] - sk[0]) * 10, (f[1] - sk[1]) * 10, Math.log((f[2] + 0.02) / (sk[2] + 0.02))); };
  const cd = []; rgb.forEach((c, v) => { if (c && cheek(v)) cd.push(dist(c)); }); const T = Math.max(0.6, md(cd) * 2.5);
  rgb.forEach((c, v) => { if (c && dist(c) > T) out.add(v); });
  return out;
}
/** Directed boundary loops (welded ids) of a set of triangles: edges whose twin is not in the set. */
function loopsOf(tris, idOf, other = null) {
  const inSet = new Set(), outE = new Map();
  for (const t of tris) for (let k = 0; k < 3; k++) inSet.add(`${idOf(t[k])},${idOf(t[(k + 1) % 3])}`);
  for (const t of tris) for (let k = 0; k < 3; k++) {
    const a = idOf(t[k]), b = idOf(t[(k + 1) % 3]); if (a === b || inSet.has(`${b},${a}`)) continue;
    if (other && !other.has(`${b},${a}`)) { if (process.env.OFF && other.has(`${a},${b}`)) loopsOf.mis = (loopsOf.mis || 0) + 1; continue; }                 // (only where the twin is on the other side)
    (outE.get(a) || outE.set(a, []).get(a)).push(b);
  }
  const indeg = new Map(); for (const os of outE.values()) for (const b of os) indeg.set(b, (indeg.get(b) || 0) + 1);
  const starts = [...outE.keys()].sort((a, b) => (outE.get(b).length - (indeg.get(b) || 0)) - (outE.get(a).length - (indeg.get(a) || 0)));
  const loops = [];
  for (const s0 of starts) while (outE.get(s0).length) {
    const loop = [s0]; let cur = outE.get(s0).pop();
    while (cur !== s0) { loop.push(cur); const o = outE.get(cur); if (!o || !o.length) break; cur = o.pop(); }
    if (loop.length > 2) loops.push(loop);
  }
  return loops;
}
const halfEdges = (tris, idOf) => { const s = new Set(); for (const t of tris) for (let k = 0; k < 3; k++) s.add(`${idOf(t[k])},${idOf(t[(k + 1) % 3])}`); return s; };
/** Newell normal and centroid of a closed polyline. */
function loopFrame(pts) {
  const c = [0, 1, 2].map((k) => pts.reduce((s, p) => s + p[k], 0) / pts.length), n = [0, 0, 0];
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; n[0] += (a[1] - b[1]) * (a[2] + b[2]); n[1] += (a[2] - b[2]) * (a[0] + b[0]); n[2] += (a[0] - b[0]) * (a[1] + b[1]); }
  return { c, n: norm(n) };
}
/**
 * Tidy a split of triangles into kept and dropped: kept pieces (welded edge-connected) without a seed
 * triangle (face core, ear) go, and dropped pieces but the largest come back, so the kept face and ears
 * meet the dropped part along a few clean loops (no islands, no holes).
 */
function tidy(tris, keep, seed, idOf) {   // (again until nothing changes: under the chin the inside test comes in a checkerboard, and one pass turns it over into holes)
  for (let pass = 0; pass < 6; pass++) { const next = tidy1(tris, keep, seed, idOf); if (next.every((k, i) => k === keep[i])) return next; keep = next; }
  return keep;
}
function tidy1(tris, keep, seed, idOf) {
  const n = tris.length, par = Int32Array.from({ length: n }, (_, i) => i), find = (i) => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
  const byEdge = new Map();
  tris.forEach((t, i) => { for (let k = 0; k < 3; k++) { const a = idOf(t[k]), b = idOf(t[(k + 1) % 3]), key = a < b ? `${a},${b}` : `${b},${a}`; const j = byEdge.get(key); if (j === undefined) byEdge.set(key, [i]); else j.push(i); } });
  for (const js of byEdge.values()) for (let q = 1; q < js.length; q++) if (keep[js[0]] === keep[js[q]]) par[find(js[q])] = find(js[0]);
  const seeded = new Set(), size = new Map(), touches = new Set();
  for (const js of byEdge.values()) for (let q = 1; q < js.length; q++) if (keep[js[0]] !== keep[js[q]]) { touches.add(find(js[0])); touches.add(find(js[q])); }
  const kSize = new Map(); tris.forEach((_, i) => { if (keep[i]) { const r = find(i); kSize.set(r, (kSize.get(r) || 0) + 1); } });
  tris.forEach((_, i) => { const r = find(i); if (keep[i] && seed[i] && kSize.get(r) >= 12) seeded.add(r); if (!keep[i]) size.set(r, (size.get(r) || 0) + 1); });   // (a few seeded triangles on their own, the chin's staircase at CHIN, go)
  let big = -1, bs = -1; for (const [r, c] of size) if (c > bs) { bs = c; big = r; }
  // (a piece meeting nothing of the other side, a shell of its own such as the mouth's inside, stays as it is)
  const res = keep.map((k, i) => { const r = find(i); if (!touches.has(r)) return k; return k ? seeded.has(r) : r !== big; });
  // pinches: a vertex the kept side's boundary passes through twice splits one seam into several loops
  // (the chin's staircase at CHIN); every triangle round such a vertex is kept, until there are none
  const byVert = new Map(); tris.forEach((t, i) => { for (const v of t) { const id = idOf(v), l = byVert.get(id); if (l) l.push(i); else byVert.set(id, [i]); } });
  for (let round = 0; round < 20; round++) {
    const out = new Map();
    for (const js of byEdge.values()) { const kj = js.filter((j) => res[j]); if (kj.length !== 1 || js.length < 2) continue; const t = tris[kj[0]];
      for (let k = 0; k < 3; k++) { const a = idOf(t[k]), b = idOf(t[(k + 1) % 3]); if (js.every((j) => tris[j].some((v) => idOf(v) === a) && tris[j].some((v) => idOf(v) === b))) out.set(a, (out.get(a) || 0) + 1); } }
    let grew = 0; for (const [v, c] of out) if (c > 1) for (const j of byVert.get(v)) if (!res[j]) { res[j] = true; grew++; }
    if (!grew) break;
  }
  return res;
}
/** Teeth off a kept set (above the brows, or anywhere): a kept triangle with two edges on the set's border goes, rounds
 * until none (the face's top edge then runs smooth: Dave, 3 Dec, "loose vertices on the forehead", the
 * tips of such teeth poking into the new scalp). keep is changed in place. */
function deTooth(tris, keep, idOf, above) {
  const byEdge = new Map(), ek = (a, b) => (a < b ? a + ',' + b : b + ',' + a), W3 = tris.map((t) => t.map(idOf));
  W3.forEach((w, i) => { for (let k = 0; k < 3; k++) { const e = ek(w[k], w[(k + 1) % 3]); (byEdge.get(e) || byEdge.set(e, []).get(e)).push(i); } });
  let n = 0;
  for (let round = 0; round < 6; round++) { const go = [];
    tris.forEach((t, i) => { if (!keep[i] || !above(i)) return; let b = 0; for (let k = 0; k < 3; k++) { const ns = byEdge.get(ek(W3[i][k], W3[i][(k + 1) % 3])); if (ns.some((j) => j !== i) && !ns.some((j) => j !== i && keep[j])) b++; } if (b >= 2) go.push(i); });
    if (!go.length) break; for (const i of go) keep[i] = false; n += go.length; }
  return n;
}
const nearestOnSeg = (p, a, b) => { const ab = sub(b, a), t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / (dot(ab, ab) || 1e-12))); return add(a, ab.map((x) => x * t)); };

const targets = (process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(anchors)).sort((a, b) => (STAGE1[b] ? 1 : 0) - (STAGE1[a] ? 1 : 0));
const donors = {};
for (const body of targets) {
  const sex = sexOf(body), stage1 = !!STAGE1[body], dName = STAGE1[body] || DONOR[sex];
  // ---- the donor (once per sex): mesh, frame, GNM fit, its part (all but the face, the inside, and,
  // for figures keeping their own ears, its ears)
  if (!donors[dName]) {
    if (sexOf(dName) === 'F' && !out.bodies[dName]?.pos) throw new Error(`${dName}'s own clone first (the women's donor)`);
    const m0 = loadBody(dName), origHead = headMat(m0).count, m = sexOf(dName) === 'F' ? applyBald(m0, out.bodies[dName]) : m0, an = anchors[dName].anchors, F = headFrame(m, an, m.position), fit = fitGNM(G, m, an);
    donors[dName] = { m, an, F, fit, W: welder(m), origHead, origVerts: m0.position.length / 3 };
    if (process.env.OFF && m !== m0) { const W = donors[dName].W, H = headMat(m), E = new Map(); const pt = (v) => [m.position[3 * v], m.position[3 * v + 1], m.position[3 * v + 2]];
      for (let t = H.first; t < H.first + H.count; t += 3) for (let k = 0; k < 3; k++) { const a = W.idOf(m.index[t + k]), b = W.idOf(m.index[t + (k + 1) % 3]); if (a === b) continue; const e = a < b ? a + ',' + b : b + ',' + a; const r = E.get(e) || E.set(e, { n: 0, v: m.index[t + k], w: m.index[t + (k + 1) % 3] }).get(e); r.n++; }
      const op = [...E.values()].filter((r) => r.n === 1); console.log(dName, 'clone open edges', op.length, JSON.stringify(op.slice(0, 60).map((r) => { const p = pt(r.v); return [+F.u(p).toFixed(2), +F.x(p).toFixed(2), +F.z(p).toFixed(2), r.v >= m0.position.length / 3 ? 'n' : 'o', r.w >= m0.position.length / 3 ? 'n' : 'o']; }))); }
  }
  const D = donors[dName];
  const mT = loadBody(body), anT = anchors[body].anchors, PT = mT.position, FT = headFrame(mT, anT, PT), fitT = fitGNM(G, mT, anT), WT = welder(mT);
  const keepEars = KEEP_EARS.has(body);
  // ---- the figure: which head triangles stay (centroid in the face's core, inside the head, or an
  // uncovered ear)
  const HT = headMat(mT), trisT = [];
  for (let t = HT.first; t < HT.first + HT.count; t += 3) trisT.push([mT.index[t], mT.index[t + 1], mT.index[t + 2]]);
  const centT = (t) => [0, 1, 2].map((k) => (PT[3 * t[0] + k] + PT[3 * t[1] + k] + PT[3 * t[2] + k]) / 3);
  // (the face's core above the brows stops where the figure's surface stands off the fitted GNM head: a
  // modelled fringe or hairline is hair volume, and kept it had stood out of the new scalp as a flap;
  // Dave, 3 Dec: man: scrubs)
  const offSkull = (t) => { const c = centT(t); if (FT.u(c) < 0.3) return false; const h = fitT.closest(c); return !!(h && h.d > 0.004); };
  const hairT = hairPainted(body, mT, FT);
  const jawToo = sex === 'M' || stage1, seedT = trisT.map((t) => { const c = centT(t); return (faceCore(FT, c) && !offSkull(t)) || (jawToo ? isJaw(FT, c) : isJawF(FT, c)) || (keepEars && (sex === 'M' && body !== 'sports_male_01' ? isEar(FT, c) : earSeed(FT, fitT, c, t.filter((v) => hairT.has(v)).length >= 2))) || (stage1 && (FT.u(c) < STAGE1_NECK || earLink(FT, c))); });
  // (inside the head: the mouth's and eyes' insides, below the brows and within |x| 0.55: a woman's skull
  // under her hair volume, at the temples, had fought the new scalp; above them the figure's own scalp
  // under its hair lies as deep as the donor's lands, and kept it had fought it in a sawtooth; Dave, 3 Dec)
  const keptT = tidy(trisT, trisT.map((t, i) => { if (seedT[i]) return true; const c = centT(t); if (FT.u(c) > 0.5 || FT.u(c) < CHIN || FT.z(c) < -1.2 || Math.abs(FT.x(c)) > 0.55) return false; const h = fitT.closest(c); return !!(h && h.d < -0.008); }), seedT, WT.idOf);
  // (her neck's cut too: woman: scrubs' teeth along it, loose points at the back of her neck; Dave, 3 Dec)
  if (sex === 'F') { const n = deTooth(trisT, keptT, WT.idOf, () => true); if (process.env.OFF) console.log(body, 'teeth off the face', n); }
  // ---- a woman's kept forehead above the brows pressed onto the fitted head where it stands off it: its
  // top row lies on her hair's volume, loose points along the hairline (Dave, 3 Dec); every copy of a
  // point moved alike, recorded for js/avatar.js applyBald (moved)
  const movedT = [], NAPE_D = 0.020;
  if (sex === 'F') { const byKey = new Map(); for (let v = 0; v < PT.length / 3; v++) { const k = keyOf([PT[3 * v], PT[3 * v + 1], PT[3 * v + 2]]); (byKey.get(k) || byKey.set(k, []).get(k)).push(v); }
    const keptV = new Set(); trisT.forEach((t, i) => { if (keptT[i]) for (const v of t) keptV.add(v); });
    const done = new Set(), sm = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
    for (const v of keptV) { const p = [PT[3 * v], PT[3 * v + 1], PT[3 * v + 2]], k = keyOf(p); if (done.has(k)) continue; done.add(k);
      const u = FT.u(p); if (u < 0.3 || FT.z(p) < -0.85) continue; const h = fitT.closest(p); if (!h || Math.abs(h.d) < 0.0015) continue;   // (and raised where it lies inside it: the stitch 4 mm in at the midline, below the lifted scalp)
      const w = sm((u - 0.3) / 0.4), n = fitT.TR[h.i].n, dv = n.map((x) => Math.round(-x * (h.d - Math.sign(h.d) * 0.0015) * w * 1e5) / 1e5);   // (as recorded: applied otherwise, a point and its stitch copy fell 0.01 mm apart, unwelded)
      for (const r of byKey.get(k)) { for (let a = 0; a < 3; a++) PT[3 * r + a] += dv[a]; movedT.push(r, ...dv.map((x) => Math.round(x * 1e5))); } }
    // (woman: scrubs, built from the man's donor: her own neck's top row at the back stood 35 mm off her
    // fitted head, on her hair, where the rows below it stand 17 to 22: pressed back to 20 mm, a bump at
    // the nape's foot otherwise; Dave, 3 Dec)
    if (stage1) { const done2 = new Set(), byKey2 = new Map(); for (let v = 0; v < PT.length / 3; v++) { const k = keyOf([PT[3 * v], PT[3 * v + 1], PT[3 * v + 2]]); (byKey2.get(k) || byKey2.set(k, []).get(k)).push(v); }
      const P0 = PT.slice(); for (const v of keptV) { const p = [P0[3 * v], P0[3 * v + 1], P0[3 * v + 2]], k = keyOf(p); if (done2.has(k)) continue; done2.add(k);
      const u = FT.u(p), x = FT.x(p); if (FT.z(p) > -1.1 || u < -4.4 || u > -2.6 || Math.abs(x) > 0.65 || isEar(FT, p)) continue; const h = fitT.closest(p); if (!h || h.d < NAPE_D) continue;
      const w = sm((u + 4.4) / 0.5) * sm((0.65 - Math.abs(x)) / 0.2), n = fitT.TR[h.i].n, dv = n.map((q) => Math.round(-q * (h.d - NAPE_D) * w * 1e5) / 1e5); if (!w) continue;
      for (const r of byKey2.get(k)) { for (let a = 0; a < 3; a++) PT[3 * r + a] += dv[a]; movedT.push(r, ...dv.map((q) => Math.round(q * 1e5))); } } }
    if (process.env.OFF) console.log(body, 'forehead pressed', movedT.length / 4); }
  // ---- the donor's part, and where its points go on this figure
  const mD = D.m, PD = mD.position, HD = headMat(mD), FD = D.F;
  const allD = [], seedD = [], keepD = [], seenD = new Set();
  for (let t = HD.first; t < HD.first + HD.count; t += 3) {
    const tri = [mD.index[t], mD.index[t + 1], mD.index[t + 2]]; if (tri[0] === tri[1] || tri[1] === tri[2] || tri[0] === tri[2]) continue;
    { const k3 = tri.slice().sort((a, b) => a - b).join(','); if (seenD.has(k3)) continue; seenD.add(k3); }   // (a clone as donor: its two-sided pairs' second copies left out)
    if (D.origHead) { const w = tri.map((v) => D.W.idOf(v)); if (w[0] === w[1] || w[1] === w[2] || w[0] === w[2]) continue; }   // (and its stitch's triangles flat where two corners met at one point: their edges, one each way, had hidden the boundary under them)
    const added = t >= HD.first + (D.origHead || HD.count);   // (a clone as donor: its own new scalp and stitch, never its face)
    const c = [0, 1, 2].map((k) => (PD[3 * tri[0] + k] + PD[3 * tri[1] + k] + PD[3 * tri[2] + k]) / 3), h = D.fit.closest(c), sd = !added && (faceCore(FD, c) || (jawToo ? isJaw(FD, c) : isJawF(FD, c)) || (stage1 && (FD.u(c) < STAGE1_NECK || earLink(FD, c))) || (keepEars && (sex === 'M' ? isEar(FD, c) : earSeed(FD, D.fit, c, false))));
    allD.push(tri); seedD.push(sd); keepD.push(sd || (!added && FD.u(c) <= 0.5 && FD.u(c) >= CHIN && FD.z(c) >= -1.2 && Math.abs(FD.x(c)) <= 0.55 && !!(h && h.d < -0.008)));   // (the mouth's and eyes' insides: at the front)
  }
  // (a clone as donor: its stitch's triangles wound by geometry, some against their neighbours; made
  // consistent from its own original triangles outward, so its edges read as edges)
  if (D.origHead && D.origHead !== HD.count) {
    const byE = new Map(), ek = (a, b) => (a < b ? a + ',' + b : b + ',' + a), W3 = allD.map((t) => t.map((v) => D.W.idOf(v)));
    W3.forEach((w, i) => { for (let k = 0; k < 3; k++) { const e = ek(w[k], w[(k + 1) % 3]); (byE.get(e) || byE.set(e, []).get(e)).push(i); } });
    const done = new Uint8Array(allD.length);
    for (let s0 = 0; s0 < allD.length; s0++) { if (done[s0]) continue; done[s0] = 1; const q = [s0];
      while (q.length) { const i = q.pop(), w = W3[i]; for (let k = 0; k < 3; k++) { const a = w[k], b = w[(k + 1) % 3], ns = byE.get(ek(a, b)); if (ns.length !== 2) continue; const j = ns[0] === i ? ns[1] : ns[0]; if (done[j]) continue; done[j] = 1;
        const v = W3[j]; let same = false; for (let m = 0; m < 3; m++) if (v[m] === a && v[(m + 1) % 3] === b) same = true; if (same) { allD[j] = [allD[j][0], allD[j][2], allD[j][1]]; W3[j] = [v[0], v[2], v[1]]; } q.push(j); } } }
  }
  const notPart = tidy(allD, keepD, seedD, D.W.idOf);
  if (sex === 'F') { deTooth(allD, notPart, D.W.idOf, () => true); const inv = notPart.map((k) => !k); deTooth(allD, inv, D.W.idOf, () => true); inv.forEach((k, i) => { notPart[i] = !k; }); }   // (both sides of the donor's cut: the part's own teeth too)
  const partD = allD.filter((_, i) => !notPart[i]);
  if (process.env.OFF && process.env.WATCHD) { const W = new Set(process.env.WATCHD.split(',').map(Number).map((v) => D.W.idOf(v)));
    allD.forEach((t, i) => { const w = t.map((v) => D.W.idOf(v)); if (!w.some((x) => W.has(x))) return; const c = [0, 1, 2].map((k) => (PD[3 * t[0] + k] + PD[3 * t[1] + k] + PD[3 * t[2] + k]) / 3);
      console.log('   D', i, 'raw', t.join(' '), 'part', !notPart[i], 'seed', seedD[i], 'keep0', keepD[i], 'u', FD.u(c).toFixed(2), 'x', FD.x(c).toFixed(2), 'z', FD.z(c).toFixed(2), 'on', w.filter((x) => W.has(x)).length, 'reps', w.map((x) => D.W.rep[x]).join(' ')); }); }
  const idD = D.W.idOf, newOf = new Map(), newIdx = new Map(), newPos = [], newSrc = [];   // (newOf: welded id -> a new vertex, for the loops; newIdx: donor vertex -> its new vertex, UV seams kept)
  const moveD = (p) => { const h = D.fit.closest(p); if (!h) return p; const t = D.fit.TR[h.i], dv = [0, 0, 0];
    for (let j = 0; j < 3; j++) { const g = t.v[j]; for (let k = 0; k < 3; k++) dv[k] += h.bary[j] * (fitT.W[3 * g + k] - D.fit.W[3 * g + k]); }
    return add(p, dv); };
  for (const t of partD) for (const v of t) { if (newIdx.has(v)) continue; const id = idD(v); if (!newOf.has(id)) newOf.set(id, newPos.length); newIdx.set(v, newPos.length); newPos.push(moveD([PD[3 * v], PD[3 * v + 1], PD[3 * v + 2]])); newSrc.push(v); }
  // (a donor ear carried across whole, by its mean shift, eased to the point-by-point one towards the edges
  // of the ear's box: the GNM head's ears are rough, and point by point the pinna's folds turned over; likewise
  // the snap below)
  const earsD = keepEars ? [] : [1, -1].map((sgn) => { const ear = []; newPos.forEach((_, i) => { const q = [PD[3 * newSrc[i]], PD[3 * newSrc[i] + 1], PD[3 * newSrc[i] + 2]]; if (isEar(FD, q) && Math.sign(FD.x(q)) === sgn) { const u = FD.u(q), x = Math.abs(FD.x(q)), z = FD.z(q), m = Math.min(u + 2.7, 0.5 - u, -0.85 - z, z + 2.1); ear.push([i, Math.max(0, Math.min(1, m / 0.15))]); } }); return ear; }).filter((e) => e.length >= 10);
  const rigidEars = (before) => { for (const ear of earsD) { const mean = [0, 1, 2].map((k) => ear.reduce((s, [i]) => s + newPos[i][k] - before[i][k], 0) / ear.length); for (const [i, w] of ear) newPos[i] = newPos[i].map((x, k) => x * (1 - w) + (before[i][k] + mean[k]) * w); } };
  rigidEars(newSrc.map((v) => [PD[3 * v], PD[3 * v + 1], PD[3 * v + 2]]));
  const flipsNow = (tag) => { if (!process.env.OFF) return; const dec = (u) => { const x0 = ((u & 0xffff) << 16 >> 16) / 32767, y0 = ((u >>> 16) << 16 >> 16) / 32767; let n = [x0, y0, 1 - Math.abs(x0) - Math.abs(y0)]; if (n[2] < 0) n = [(1 - Math.abs(y0)) * (x0 >= 0 ? 1 : -1), (1 - Math.abs(x0)) * (y0 >= 0 ? 1 : -1), n[2]]; return norm(n); };
    let c = 0; for (const t of partD) { const q = t.map((v) => newIdx.get(v)), r = norm(q.reduce((a, i) => add(a, dec(mD.normal[newSrc[i]])), [0, 0, 0])), n0 = cross(sub(newPos[q[1]], newPos[q[0]]), sub(newPos[q[2]], newPos[q[0]])); if (len(n0) > 1e-10 && dot(norm(n0), r) < 0.1) c++; } console.log(body, 'flips at', tag, c); };
  flipsNow('moved');
  // ---- a woman's head above the ears (Dave, 4 Dec, woman: leather jacket: "an unnatural flesh ridge above
  // the ears"): the donor's points move by the difference of two fitted GNM heads, and round the ears the
  // GNM's surface is rough, so its bumps were stamped onto the scalp just above them (pressing onto the
  // fitted head kept them: they are its own). There the move itself is smoothed over the neighbours, not
  // the shape: the donor's own surface carried across by an even shift. The pinna (moved whole) and the
  // part's edge (the stitch) are held.
  if (sex === 'F' && !stage1 && !process.env.NO_SIDE_SMOOTH) {
    const sm = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
    const edge = new Set(loopsOf(partD, idD).flat()), nb = new Map(), copies = new Map(), pinna = new Map();
    for (const ear of earsD) for (const [i, w] of ear) pinna.set(i, w);
    for (const t of partD) { const ids = t.map(idD); for (const a of ids) for (const b of ids) if (a !== b) (nb.get(a) || nb.set(a, new Set()).get(a)).add(b); }
    for (const [v, i] of newIdx) { const id = idD(v); (copies.get(id) || copies.set(id, []).get(id)).push(i); }
    const src = (i) => [PD[3 * newSrc[i]], PD[3 * newSrc[i] + 1], PD[3 * newSrc[i] + 2]];
    const dv = new Map(); for (const [id, i] of newOf) dv.set(id, sub(newPos[i], src(i)));
    const wt = new Map();
    for (const [id, i] of newOf) {
      if (edge.has(id)) continue;
      const p = newPos[i], u = FT.u(p), x = Math.abs(FT.x(p)), z = FT.z(p);
      const w = sm((x - 0.45) / 0.2) * sm((u + 0.9) / 0.3) * sm((1.8 - u) / 0.5) * sm((z + 2.3) / 0.3) * sm((-0.3 - z) / 0.3) * (1 - (pinna.get(i) || 0) * sm((-1.0 - u) / 0.3))   // (the pinna held below its upper third: its top too had stood in a fold);
      if (w > 0) wt.set(id, w);
    }
    for (let it = 0; it < 40; it++) {
      const next = new Map();
      for (const [id, w] of wt) { const ns = nb.get(id); if (!ns?.size) continue; const c = [0, 0, 0]; for (const n of ns) { const d = dv.get(n); for (let k = 0; k < 3; k++) c[k] += d[k] / ns.size; } const d0 = dv.get(id); next.set(id, d0.map((x, k) => x + w * 0.6 * (c[k] - x))); }
      for (const [id, d] of next) dv.set(id, d);
    }
    for (const id of wt.keys()) { const d = dv.get(id); for (const i of copies.get(id)) newPos[i] = add(src(i), d); }
    if (process.env.OFF) console.log(body, 'shift above the ears smoothed', wt.size);
  }
  // ---- edges: the figure's (kept face and ears against the dropped part; the neck ring it shares with
  // the body) and the donor part's
  const keptTris = trisT.filter((_, i) => keptT[i]), dropTris = trisT.filter((_, i) => !keptT[i]);
  // the neck ring: head vertices at the body's vertices, in order round the neck
  const BT = bodyMat(mT), bodyKeys = new Set(); for (let t = BT.first; t < BT.first + BT.count; t++) bodyKeys.add(WT.idOf(mT.index[t]));
  // (where the kept part reaches the body, as a man's front of the neck does, the body counts as kept: one
  // loop runs round the dropped part, along the face's edge and the back of the neck ring)
  const merged = keptTris.some((t) => t.some((v) => bodyKeys.has(WT.idOf(v))));
  const bodyTris = []; if (merged) for (let t = BT.first; t < BT.first + BT.count; t += 3) bodyTris.push([mT.index[t], mT.index[t + 1], mT.index[t + 2]]);
  const loopsT = loopsOf(merged ? keptTris.concat(bodyTris) : keptTris, WT.idOf, halfEdges(dropTris, WT.idOf));
  // (the dropped part's own open edges that lie on the body)
  const ringLoopT = loopsOf(dropTris, WT.idOf).filter((l) => l.filter((id) => bodyKeys.has(id)).length > l.length / 2).sort((a, b) => b.length - a.length)[0] || [];
  const BDm = bodyMat(mD), bodyKeysD = new Set(); for (let t = BDm.first; t < BDm.first + BDm.count; t++) bodyKeysD.add(idD(mD.index[t]));
  const ringD = [...newOf.keys()].filter((id) => bodyKeysD.has(id));
  const order = (ids, at, nRef = null) => { const pts = ids.map(at), f = loopFrame(pts), n = nRef || norm(sub(pts[0], f.c)), ax = norm(cross(n, [1, 0, 0])), ay = cross(n, ax);
    return ids.map((id, i) => [id, Math.atan2(dot(sub(pts[i], f.c), ay), dot(sub(pts[i], f.c), ax))]).sort((a, b) => a[1] - b[1]).map((x) => x[0]); };
  // the neck's axis: from the ring's centre up to the head (the ring lies roughly across it)
  const atT = (id) => WT.at(id), atN = (id) => newPos[newOf.get(id)];
  const loopsDraw = loopsOf(partD, idD);
  const ringSetD = new Set(ringD);
  // donor loops: the part's boundary; the neck loop is the one through its ring
  const pairs = [];
  const tLoops = loopsT.map((l) => ({ ids: l, pts: l.map(atT), kind: 'kept' }));
  if (process.env.OFF) { const hi = []; trisT.forEach((t, i) => { if (!keptT[i]) return; const c = centT(t); if (FT.u(c) > 0.6 || (Math.abs(FT.x(c)) > 0.6 && FT.z(c) < -0.6 && !isEar(FT, c))) hi.push([+FT.u(c).toFixed(2), +FT.x(c).toFixed(2), +FT.z(c).toFixed(2), seedT[i] ? 's' : '-']); }); console.log(body, 'kept high/side', hi.length, JSON.stringify(hi.slice(0, 40))); }
  if (process.env.OFF) { console.log(body, 'twin same direction', loopsOf.mis || 0); loopsOf.mis = 0; }
  if (process.env.OFF) for (const l of tLoops) if (l.ids.length < 10) { const ids = new Set(l.ids);
    trisT.forEach((t, i) => { const vs = t.map((v) => WT.idOf(v)); if (!vs.some((v) => ids.has(v))) return; const c = centT(t);
      console.log('   tri', i, 'kept', keptT[i], 'seed', seedT[i], 'u', FT.u(c).toFixed(2), 'x', FT.x(c).toFixed(2), 'z', FT.z(c).toFixed(2), 'onLoop', vs.filter((v) => ids.has(v)).length, 'raw', t.join(' '), 'ids', vs.join(' ')); }); }
  if (process.env.OFF) for (const l of tLoops) { const c = loopFrame(l.pts).c; console.log(body, 'figure loop', l.ids.length, 'at u', FT.u(c).toFixed(2), 'x', FT.x(c).toFixed(2), 'z', FT.z(c).toFixed(2)); }
  if (!merged && ringLoopT.length > 2) tLoops.push({ ids: ringLoopT, pts: ringLoopT.map(atT), kind: 'neck' });
  const dLoops = loopsDraw.map((l) => ({ ids: l, pts: l.map(atN), neck: l.filter((id) => ringSetD.has(id)).length > l.length / 2 }));
  if (process.env.OFF) for (const l of dLoops) if (l.ids.length < 45 && !l.neck) { const PDp = (id) => D.W.at(id), rv = (id) => D.W.rep[id];
    console.log(body, 'donor loop', l.ids.length, l.ids.map((id) => { const p = PDp(id); return `${rv(id)}${rv(id) >= (D.origVerts || 1e9) ? '+' : ''}(${FD.u(p).toFixed(2)},${FD.x(p).toFixed(2)},${FD.z(p).toFixed(2)})`; }).join(' ')); }
  if (process.env.OFF) for (let i = 0; i < dLoops.length; i++) for (let j = i + 1; j < dLoops.length; j++) { const A = new Set(dLoops[i].ids), sh = dLoops[j].ids.filter((id) => A.has(id)); if (sh.length) console.log(body, 'donor loops', dLoops[i].ids.length, dLoops[j].ids.length, 'share', sh.join(' ')); }
  if (process.env.OFF) for (const l of dLoops) { const c = loopFrame(l.pts).c; console.log(body, 'donor loop', l.ids.length, 'at u', FT.u(c).toFixed(2), 'x', FT.x(c).toFixed(2), 'z', FT.z(c).toFixed(2)); }
  // pair each figure loop with the nearest donor loop of its kind (by centroid)
  const used = new Set();
  for (const tl of tLoops.sort((a, b) => b.ids.length - a.ids.length)) {
    const ct = loopFrame(tl.pts).c; let best = -1, bd = Infinity;
    dLoops.forEach((dl, i) => { if (used.has(i) || dl.ids.length < 3 || (!merged && (tl.kind === 'neck') !== dl.neck)) return; const d = len(sub(loopFrame(dl.pts).c, ct)); if (d < bd) { bd = d; best = i; } });
    if (best >= 0 && bd < 0.06) { used.add(best); pairs.push({ t: tl, d: dLoops[best], gap: bd }); }
  }
  // ---- the neck first: the donor's neck stretched (or squeezed) along its length so its ring lands on
  // the figure's, each point by the ring's change at its angle round the neck, ramped from nothing at the
  // jaw (u = U0) to all of it at the ring
  let neckPair = pairs.find((p) => p.t.kind === 'neck'), tpR = neckPair?.t.pts, dpR = neckPair?.d.pts;
  if (!neckPair && merged) {                               // (the ring's back: the merged loops' points on the body)
    const big = pairs.find((p) => p.t.ids.some((id) => bodyKeys.has(id)));
    if (big) { tpR = big.t.ids.filter((id) => bodyKeys.has(id)).map(atT); dpR = big.d.ids.filter((id) => ringSetD.has(id)).map(atN); if (tpR.length > 2 && dpR.length > 2) neckPair = big; }
  }
  if (neckPair) {
    const U0 = -2.5, tp = tpR, dpts = dpR;
    const cx = tp.reduce((s, p) => s + FT.x(p), 0) / tp.length, cz = tp.reduce((s, p) => s + FT.z(p), 0) / tp.length;
    const ang = (p) => Math.atan2(FT.x(p) - cx, FT.z(p) - cz);
    const ringAt = (pts) => { const a = pts.map((p) => [ang(p), p]).sort((x, y) => x[0] - y[0]);
      return (t) => { let i = a.findIndex((x) => x[0] >= t); if (i < 0) i = a.length; const A = a[(i - 1 + a.length) % a.length], B = a[i % a.length];
        let span = B[0] - A[0], off = t - A[0]; if (span <= 0) span += 2 * Math.PI; if (off < 0) off += 2 * Math.PI; const w = Math.min(1, off / (span || 1));
        return [0, 1, 2].map((k) => A[1][k] * (1 - w) + B[1][k] * w); }; };
    const rT = ringAt(tp), rD = ringAt(dpts);
    for (let i = 0; i < newPos.length; i++) {
      const p = newPos[i], u = FT.u(p); if (u >= U0) continue;
      const t = ang(p), q = rD(t), uq = FT.u(q), w0 = Math.max(0, Math.min(1, (U0 - u) / (U0 - uq || 1e-6))), w = w0;
      newPos[i] = add(p, sub(rT(t), q).map((x) => x * w));
    }
    for (const pr of pairs) pr.d.pts = pr.d.ids.map(atN);
  }
  flipsNow('neck');
  // ---- snap the donor loops onto the figure's, eased into the part (Shepard weights, 2 cm falloff)
  const anchorsSnap = [], stitchAt = new Map();            // [pos, displacement]; stitchAt: new index -> its place on the figure's loop
  const preKey = new Map(); newPos.forEach((p, i) => { const k = keyOf(p); (preKey.get(k) || preKey.set(k, []).get(k)).push(i); });
  // each donor loop the figure's way round from the point nearest its start, its points placed along the
  // figure's loop in order (each at its nearest point's arc position, never going back): the two then lie
  // on one line, and the stitch between them has nothing to fold (Dave, 3 Dec: sharp edges, a gash)
  const arcOf = (pts) => { const a = [0]; for (let i = 1; i <= pts.length; i++) a.push(a[i - 1] + len(sub(pts[i % pts.length], pts[i - 1]))); return a.map((x) => x / a[a.length - 1]); };
  for (const pr of pairs) {
    const { t, d } = pr, tp = t.pts;
    const at = arcOf(tp), L = tp.length;
    const proj = (p) => { let best = 0, bd = Infinity; for (let i = 0; i < L; i++) { const a = tp[i], b = tp[(i + 1) % L], ab = sub(b, a), f = Math.max(0, Math.min(1, dot(sub(p, a), ab) / (dot(ab, ab) || 1e-12))), q = add(a, ab.map((x) => x * f)), dd = len(sub(q, p)); if (dd < bd) { bd = dd; best = at[i] + f * (at[i + 1] - at[i]); } } return best; };
    const pointAt = (s) => { s = Math.max(0, Math.min(1, s)); let i = 0; while (i < L - 1 && at[i + 1] < s) i++; const f = (s - at[i]) / ((at[i + 1] - at[i]) || 1); const a = tp[i], b = tp[(i + 1) % L]; return add(a, sub(b, a).map((x) => x * f)); };
    // (which way round, and where to start: tried both ways and from every point, the placing that moves
    // the donor's points least; a Newell normal is no guide for a loop round the back of the head)
    const raw = new Map(d.ids.map((id) => [id, proj(atN(id))]));
    const place = (ids) => { const par = []; let dd = 0;
      ids.forEach((id, k) => { let sp = raw.get(id); if (k === 0) { if (sp > 0.5) sp = 0; } else { if (sp < par[k - 1] - 0.5) sp = 1; sp = Math.max(par[k - 1], Math.min(1, sp)); } par.push(sp); dd += len(sub(pointAt(sp), atN(id))); });
      return { par, dd }; };
    let best = null;
    for (const dir of [d.ids, d.ids.slice().reverse()]) {
      // start candidates: the few donor points nearest the figure's start
      const cand = dir.map((id, i) => [len(sub(atN(id), tp[0])), i]).sort((a, b) => a[0] - b[0]).slice(0, 4);
      for (const [, s0] of cand) { const ids = dir.slice(s0).concat(dir.slice(0, s0)), r = place(ids); if (!best || r.dd < best.dd) best = { ids, ...r }; }
    }
    const ids = best.ids, par = best.par;
    // (spread evenly where several pile up on one spot)
    for (let k = 0; k < par.length;) { let e = k; while (e + 1 < par.length && par[e + 1] - par[k] < 1e-6) e++; if (e > k) { const hi = e + 1 < par.length ? par[e + 1] : 1; for (let q = k; q <= e; q++) par[q] = par[k] + ((hi - par[k]) * (q - k)) / (e - k + 1); } k = e + 1; }
    d.ordIds = ids; d.par = par;
    ids.forEach((id, k) => { const p = atN(id), q = pointAt(par[k]); for (const i of preKey.get(keyOf(p)) || []) stitchAt.set(i, q); anchorsSnap.push([p, sub(q, p), t.kind === 'neck' || ringSetD.has(id) ? 0.07 : FT.u(q) < CHIN ? 0.05 : stage1 && FT.z(q) < -1.2 && FT.u(q) < -2.0 ? 0.06 : 0.02]); });   // (woman: scrubs' own nape: the man's head stepped out to it a centimetre in, a ledge across every woman's neck; Dave, 3 Dec)
  }
  const snapMm = anchorsSnap.length ? Math.max(...anchorsSnap.map((a) => len(a[1]))) * 1000 : 0;
  const moved = newPos.map((p) => {
    // each loop's snap eased out with its own reach; the loops' together by inverse distance
    let ws = 0, dv = [0, 0, 0];
    for (const [q, d, sig] of anchorsSnap) { const dd = len(sub(p, q)), w = Math.exp(-((dd / sig) ** 2)) / (dd * dd + 1e-6); ws += w; for (let k = 0; k < 3; k++) dv[k] += w * d[k]; }
    if (!ws) return p;
    // (normalised over the loops' points, then faded by how near the nearest reach is)
    let reach = 0; for (const [q, , sig] of anchorsSnap) reach = Math.max(reach, Math.exp(-((len(sub(p, q)) / sig) ** 2)));
    return add(p, dv.map((x) => (x / ws) * reach));
  });
  { const before = newPos.map((p) => p.slice()); for (let i = 0; i < newPos.length; i++) newPos[i] = moved[i]; rigidEars(before); }
  // (the stitch's own points exactly where they were placed on the figure's loop: the blend of the snaps
  // had left them a little off, out of order where neighbours' snaps differ, and the stitch folded there, a
  // slit down a neck; Dave, 3 Dec)
  // (copies of one welded donor point, its UV seams', all go where any one of them was pinned; Taubin and the
  // flip rounds below keep them together: a clone as donor has many, and apart they had left cracks)
  const groups = new Map(); newSrc.forEach((v, i) => { const k = idD(v); (groups.get(k) || groups.set(k, []).get(k)).push(i); });
  for (const [i, q] of stitchAt) for (const j of groups.get(idD(newSrc[i])) || [i]) newPos[j] = q.slice();
  flipsNow('snap');
  // ---- the donor's surface near the stitches relaxed (Taubin smoothing, the loops held): a snap pulls
  // the edge over and the row inside it can fold back over the figure's (Dave, 3 Dec: "sharp linear
  // edges in regions of the head that should be smooth")
  {
    const nbr = newPos.map(() => new Set()); for (const t of partD) { const q = t.map((v) => newIdx.get(v)); for (let k = 0; k < 3; k++) { nbr[q[k]].add(q[(k + 1) % 3]); nbr[q[(k + 1) % 3]].add(q[k]); } }
    const pinKeys = new Set(pairs.flatMap(({ d }) => d.ids.map((id) => keyOf(atN(id)))));
    const earD = (i) => isEar(FD, [PD[3 * newSrc[i]], PD[3 * newSrc[i] + 1], PD[3 * newSrc[i] + 2]]);   // (a donor ear's folds are its own: never relaxed)
    const band = []; newPos.forEach((p, i) => { if (pinKeys.has(keyOf(p)) || earD(i)) return; let dm = Infinity; for (const [q] of anchorsSnap) dm = Math.min(dm, len(sub(p, q))); const R = stage1 && FT.z(p) < -1.1 && FT.u(p) < -1.8 ? 0.06 : 0.035; if (dm < R) band.push([i, Math.min(1, (R - dm) / 0.015)]); });   // (woman: scrubs' nape wider: the man's head steps out to her neck there, a scalloped ledge; Dave, 3 Dec)
    const step = (lam) => { const nxt = band.map(([i, w]) => { const ns = [...nbr[i]]; if (!ns.length) return newPos[i]; const c = [0, 1, 2].map((k) => ns.reduce((s, j) => s + newPos[j][k], 0) / ns.length); return newPos[i].map((x, k) => x + lam * w * (c[k] - x)); }); band.forEach(([i], j) => { newPos[i] = nxt[j]; }); };
    // (copies of one welded point move together: same position before, same after)
    for (let it = 0; it < (stage1 ? 30 : 12); it++) { step(0.5); step(-0.53); for (const g of groups.values()) if (g.length > 1) { const c = [0, 1, 2].map((k) => g.reduce((s, i) => s + newPos[i][k], 0) / g.length); for (const i of g) newPos[i] = c.slice(); } }
    // then any donor triangle still turned over (against the donor's own surface there) has its free
    // corners pulled to their neighbours' mean, spreading a ring wider each round, until none is
    const dec = (u) => { const x0 = ((u & 0xffff) << 16 >> 16) / 32767, y0 = ((u >>> 16) << 16 >> 16) / 32767; let n = [x0, y0, 1 - Math.abs(x0) - Math.abs(y0)]; if (n[2] < 0) n = [(1 - Math.abs(y0)) * (x0 >= 0 ? 1 : -1), (1 - Math.abs(x0)) * (y0 >= 0 ? 1 : -1), n[2]]; return norm(n); };
    const triN = partD.map((t) => t.map((v) => newIdx.get(v))), refN = triN.map((q) => norm(q.reduce((a, i) => add(a, dec(mD.normal[newSrc[i]])), [0, 0, 0])));
    const flipped = () => triN.filter((q, k) => { const n0 = cross(sub(newPos[q[1]], newPos[q[0]]), sub(newPos[q[2]], newPos[q[0]])); return len(n0) > 1e-10 && dot(norm(n0), refN[k]) < 0.1; });
    let fl = flipped(), rounds = 0; const flipped0 = fl.length;
    while (fl.length && rounds < 80) {
      const free = new Set(); for (const q of fl) for (const i of q) if ((!process.env.NOPIN && rounds > 40) || !pinKeys.has(keyOf(newPos[i]))) { free.add(i); if (rounds > 20) for (const j of nbr[i]) if (!pinKeys.has(keyOf(newPos[j]))) free.add(j); }   // (late on, a corner on the stitch too: the stitch then has a little width there)
      const nxt = new Map(); for (const i of free) { const ns = [...nbr[i]]; if (ns.length) nxt.set(i, [0, 1, 2].map((k) => ns.reduce((s, j) => s + newPos[j][k], 0) / ns.length)); }
      for (const [i, p] of nxt) newPos[i] = p;
      for (const g of groups.values()) if (g.length > 1) { const c = [0, 1, 2].map((k) => g.reduce((s, i) => s + newPos[i][k], 0) / g.length); for (const i of g) newPos[i] = c.slice(); }
      fl = flipped(); rounds++;
    }
    // (a woman's back of the neck faired: her donor's own seam there, its neck meeting the man's skull, is
    // squeezed by the move onto a shorter neck into a ledge across the back of her head; Dave, 3 Dec, a
    // convex bump on the back of the neck)
    if (sex === 'F') { const sm = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
      const fair = []; newPos.forEach((p, i) => { if (pinKeys.has(keyOf(p)) || earD(i)) return; const u = FT.u(p), z = FT.z(p); const w = sm((-0.9 - z) / 0.3) * sm((u + 4.6) / 0.5) * sm((-2.4 - u) / 0.5); if (w > 0) fair.push([i, w]); });
      for (let it = 0; it < 25; it++) { const nxt = fair.map(([i, w]) => { const ns = [...nbr[i]]; if (!ns.length) return newPos[i]; const c = [0, 1, 2].map((k) => ns.reduce((s, j) => s + newPos[j][k], 0) / ns.length); return newPos[i].map((x, k) => x + 0.5 * w * (c[k] - x)); });
        fair.forEach(([i], j) => { newPos[i] = nxt[j]; }); for (const g of groups.values()) if (g.length > 1) { const c = [0, 1, 2].map((k) => g.reduce((s, i) => s + newPos[i][k], 0) / g.length); for (const i of g) newPos[i] = c.slice(); } } }
    var flipInfo = `${flipped0} turned over, ${fl.length} left after ${rounds} rounds`;
    if (process.env.OFF && fl.length) console.log(body, 'flipped at', JSON.stringify(fl.map((q) => { const c = [0, 1, 2].map((k) => (newPos[q[0]][k] + newPos[q[1]][k] + newPos[q[2]][k]) / 3); return [+FT.u(c).toFixed(2), +FT.x(c).toFixed(2), +FT.z(c).toFixed(2), q.filter((i) => pinKeys.has(keyOf(newPos[i]))).length]; })));
  }
  // ---- a woman's new scalp lifted to her fitted head where it lies inside it (the GNM head's crown is
  // fuller than the donor's: a forehead that curved back too soon, a skull flattened above an ear; Dave,
  // 3 Dec), from nothing at the stitches to all of it 3 cm off, above the ears' middle, the ears left be
  if (sex === 'F') { let nL = 0; const sm = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };
    const lift = newPos.map((p, i) => { if (isEar(FD, [PD[3 * newSrc[i]], PD[3 * newSrc[i] + 1], PD[3 * newSrc[i] + 2]])) return null; const wu = sm((FT.u(p) + 0.6) / 0.6); if (!wu) return null;
      // (on the forehead the kept face is pressed onto the GNM too, so all of it, but for the stitch's own
      // points: faded there, the donor's first row had stayed 4 mm in, a crease along the stitch, its
      // light a band across the forehead's top; Dave, 3 Dec)
      const fore = FT.z(p) > -0.85 && FT.u(p) > 0.3; if (fore && stitchAt.has(i)) return null;
      let dm = Infinity; if (!fore) for (const [q] of anchorsSnap) dm = Math.min(dm, len(sub(p, q))); const w = wu * (fore ? 1 : sm((dm - 0.004) / 0.026)); if (!w) return null;
      const h = fitT.closest(p); if (!h || h.d > -0.0015) return null; return fitT.TR[h.i].n.map((x) => x * (-h.d - 0.0015) * w); });
    lift.forEach((dv, i) => { if (dv) { newPos[i] = add(newPos[i], dv); nL++; } });
    if (process.env.OFF) console.log(body, 'scalp lifted', nL); }
  // (every copy of a pinned point back on its pin after the smoothing: one copy of a man's-ear point
  // behind woman: scrubs' left ear had been smoothed 8 mm off its pinned twin, a fin; Dave, 3 Dec)
  if (sex === 'F') for (const [i, q] of stitchAt) for (const j of groups.get(idD(newSrc[i])) || [i]) newPos[j] = q.slice();
  // (a woman's donor points whose triangles stand on edge to her head, more than 60 degrees off it, let
  // down to their neighbours' mean height over it: behind woman: scrubs' right earlobe one stood 5 mm
  // proud beside the stitch, two triangles on edge, a fin; Dave, 3 Dec)
  if (sex === 'F') { const triN = partD.map((t) => t.map((v) => newIdx.get(v))), nb = new Map(), pinned = new Set(); for (const i of stitchAt.keys()) for (const j of groups.get(idD(newSrc[i])) || [i]) pinned.add(j);
    for (const q of triN) for (let k = 0; k < 3; k++) { const a = q[k]; (nb.get(a) || nb.set(a, new Set()).get(a)).add(q[(k + 1) % 3]).add(q[(k + 2) % 3]); }
    let nF = 0; for (let it = 0; it < 3; it++) { const bad = new Set(); for (const q of triN) { const P = q.map((i) => newPos[i]), n = cross(sub(P[1], P[0]), sub(P[2], P[0])); if (len(n) < 1e-12) continue; const c = [0, 1, 2].map((k) => (P[0][k] + P[1][k] + P[2][k]) / 3), h = fitT.closest(c); if (h && Math.abs(dot(norm(n), fitT.TR[h.i].n)) < 0.5) for (const i of q) if (!pinned.has(i)) bad.add(i); }
      for (const i of bad) { const h = fitT.closest(newPos[i]); if (!h) continue; const ns = [...(nb.get(i) || [])].filter((j) => !bad.has(j)); if (!ns.length) continue; const md = ns.reduce((s0, j) => s0 + fitT.closest(newPos[j]).d, 0) / ns.length; if (h.d - md < 0.002) continue;
        const dv = fitT.TR[h.i].n.map((x) => -x * (h.d - md)); for (const j of groups.get(idD(newSrc[i])) || [i]) newPos[j] = add(newPos[j], dv); nF++; } }
    if (process.env.OFF) console.log(body, 'fins let down', nF); }
  for (const pr of pairs) pr.d.pts = pr.d.ids.map(atN);
  if (process.env.PROF && D.origVerts) { const m = D.m, H = headMat(m), seen = new Set(), rows = []; for (let t = H.first; t < H.first + H.count; t++) { const v = m.index[t]; if (seen.has(v)) continue; seen.add(v); const p = [m.position[3 * v], m.position[3 * v + 1], m.position[3 * v + 2]]; if (Math.abs(FD.x(p)) > 0.12 || FD.z(p) > -1.0 || FD.u(p) < -6 || FD.u(p) > -1) continue; rows.push([+FD.u(p).toFixed(2), +FD.z(p).toFixed(3), v >= D.origVerts ? 'm' : 'h']); } rows.sort((a, b) => b[0] - a[0]); console.log(body, 'clone profile', JSON.stringify(rows)); }
  if (process.env.PROF) { const rows = []; newPos.forEach((p, i) => { const x = FT.x(p), u = FT.u(p); if (Math.abs(x) > 0.12 || FT.z(p) > -1.0 || u < -6 || u > -1) return; rows.push([+u.toFixed(2), +FT.z(p).toFixed(3), newSrc[i] >= (D.origVerts || 1e9) ? 'm' : 'h', +(PD[3 * newSrc[i] + 1]).toFixed(3)]); }); rows.sort((a, b) => b[0] - a[0]); console.log(body, 'profile', JSON.stringify(rows)); }
  if (process.env.NAPE) { const rows = []; newPos.forEach((p, i) => { const u = FT.u(p), x = FT.x(p), z = FT.z(p); if (Math.abs(x) > 0.25 || z > -1.0 || u < -4.2 || u > -2.2) return; const h = fitT.closest(p), o = [PD[3 * newSrc[i]], PD[3 * newSrc[i] + 1], PD[3 * newSrc[i] + 2]], hd = D.fit.closest(o);
    rows.push([+u.toFixed(2), +(h.d * 1000).toFixed(1), +(hd.d * 1000).toFixed(1), newSrc[i] >= (D.origVerts || 1e9) ? 'man' : 'her', +z.toFixed(2)]); }); rows.sort((a, b) => b[0] - a[0]); console.log(body, 'nape', JSON.stringify(rows)); }
  if (process.env.NAPE) { const rows = [], seen = new Set(); trisT.forEach((t, ti) => { if (!keptT[ti]) return; for (const v of t) { const p = [PT[3 * v], PT[3 * v + 1], PT[3 * v + 2]], k = keyOf(p); if (seen.has(k)) continue; seen.add(k); const u = FT.u(p), x = FT.x(p), z = FT.z(p); if (Math.abs(x) > 0.25 || z > -1.0 || u < -5 || u > -2.2) continue; const h = fitT.closest(p); rows.push([+u.toFixed(2), +(h.d * 1000).toFixed(1), +z.toFixed(2)]); } }); rows.sort((a, b) => b[0] - a[0]); console.log(body, 'nape kept', JSON.stringify(rows)); }
  // ---- stitch each pair: both loops the same way round, from their nearest points, by arc length
  const partN = partD.map((t) => t.map((v) => ({ n: newIdx.get(v) }))), cornerSkin = new Map();   // (the donor part by new index; split at the figure's corners below)
  const zip = [], zipOf = [];                               // [A, B, C] with A/B/C = { t: vertexIndex } or { n: newIndex }; zipOf: its pair
  for (const [pi, { t, d }] of pairs.entries()) { const z0 = zip.length;
    const tp = t.pts, ti = t.ids.map((id) => ({ t: WT.rep[id] })), di = d.ordIds.map((id) => ({ n: newOf.get(id) })), at2 = arcOf(tp), ad = d.par.slice(), nT = tp.length;
    // (each figure corner with no donor point on it: the donor's boundary triangle across it split there,
    // a new donor point on the corner; its edge then follows the figure's loop and the stitch is flat: a
    // corner left between donor points far apart had made a fin across a neck; Dave, 3 Dec: a slit)
    if (!process.env.NOSPLIT) for (let i = 0; i < nT; i++) { const a = at2[i]; if (ad.some((x) => Math.abs(x - a) < 1e-4)) continue;
      let j = -1; for (let q = 0; q < ad.length; q++) { const lo = ad[q], hi = q + 1 < ad.length ? ad[q + 1] : 1 + ad[0]; if ((a > lo && a < hi) || (a + 1 > lo && a + 1 < hi)) { j = q; break; } } if (j < 0) continue;
      const A = di[j].n, B = di[(j + 1) % di.length].n, kA = keyOf(newPos[A]), kB = keyOf(newPos[B]);
      let ti2 = -1, ke = -1; for (let q = 0; q < partN.length && ti2 < 0; q++) { const tr = partN[q]; for (let k = 0; k < 3; k++) { const x = keyOf(newPos[tr[k].n]), y = keyOf(newPos[tr[(k + 1) % 3].n]); if ((x === kA && y === kB) || (x === kB && y === kA)) { ti2 = q; ke = k; break; } } }
      if (ti2 < 0) continue;
      const tr = partN[ti2], P0 = newPos[tr[ke].n], P1 = newPos[tr[(ke + 1) % 3].n], f = len(sub(tp[i], P0)) / (len(sub(tp[i], P0)) + len(sub(tp[i], P1)) || 1), src = newSrc[f < 0.5 ? tr[ke].n : tr[(ke + 1) % 3].n];
      { const C = newPos[tr[(ke + 2) % 3].n], n0 = cross(sub(P1, P0), sub(C, P0)), h1 = cross(sub(tp[i], P0), sub(C, P0)), h2 = cross(sub(P1, tp[i]), sub(C, tp[i]));   // (a split whose halves would face against the triangle: a corner far to its side; left as it was)
        if (dot(h1, n0) <= 0.05 * dot(n0, n0) || dot(h2, n0) <= 0.05 * dot(n0, n0)) continue;
        // (and halves that face the head's way, by the fitted head: behind woman: scrubs' left ear a half
        // stood across the skin, a fin; Dave, 3 Dec)
        if (sex === 'F') { const g = fitT.TR[fitT.closest(tp[i]).i].n; if (dot(norm(h1), g) < 0.2 || dot(norm(h2), g) < 0.2) continue; } }
      const N = newPos.length; newPos.push(tp[i].slice()); newSrc.push(src); cornerSkin.set(keyOf(tp[i]), ti[i].t);
      partN.splice(ti2, 1, [tr[ke], { n: N }, tr[(ke + 2) % 3]], [{ n: N }, tr[(ke + 1) % 3], tr[(ke + 2) % 3]]);
      di.splice(j + 1, 0, { n: N }); ad.splice(j + 1, 0, a < ad[j] ? a + 1 : a); }
    ad.push(1); const nDl = di.length;
    let i = 0, j = 0;
    while (i < nT || j < nDl) {
      const ni = (i + 1) % nT, nj = (j + 1) % nDl;
      if (j >= nDl || (i < nT && at2[i + 1] <= ad[j + 1])) { zip.push([ti[i % nT], ti[ni], di[j % nDl]]); i++; }
      else { zip.push([ti[i % nT], di[nj], di[j % nDl]]); j++; }
    }
    while (zipOf.length < zip.length) zipOf.push(pi);
  }
  // (a figure loop left unpaired that is a single missing triangle: filled)
  for (const tl of tLoops) if (tl.ids.length === 3 && !pairs.some((p) => p.t === tl)) { zip.push(tl.ids.map((id) => ({ t: WT.rep[id] }))); zipOf.push(-1 - zip.length); }
  // ---- orientation: the donor's own triangles keep its winding; each stitch triangle takes the way
  // its neighbours face (the donor's normals at its new vertices)
  const decodeOct = (u) => { const x0 = ((u & 0xffff) << 16 >> 16) / 32767, y0 = ((u >>> 16) << 16 >> 16) / 32767; let n = [x0, y0, 1 - Math.abs(x0) - Math.abs(y0)]; if (n[2] < 0) n = [(1 - Math.abs(y0)) * (x0 >= 0 ? 1 : -1), (1 - Math.abs(x0)) * (y0 >= 0 ? 1 : -1), n[2]]; return norm(n); };
  const posOf = (r) => (r.t !== undefined ? [PT[3 * r.t], PT[3 * r.t + 1], PT[3 * r.t + 2]] : newPos[r.n]);
  const nrmOf = (r) => decodeOct(r.t !== undefined ? mT.normal[r.t] : mD.normal[newSrc[r.n]]);
  const outTris = partN, nPart = partN.length;
  // (by the winding of a neighbour that shares an edge, the kept face's, the body's or the donor part's:
  // its normals were no guide on a long sliver, and one turned inward was culled, a slit down a neck;
  // Dave, 3 Dec)
  const dirT = new Set(), dirD = new Set();
  for (const t of keptTris.concat(bodyTris)) for (let k = 0; k < 3; k++) dirT.add(WT.idOf(t[k]) + '>' + WT.idOf(t[(k + 1) % 3]));
  for (const t of outTris) { const K = t.map((r) => keyOf(newPos[r.n])); for (let k = 0; k < 3; k++) dirD.add(K[k] + '>' + K[(k + 1) % 3]); }
  const idR = (r) => (r.t !== undefined ? 'T' + WT.idOf(r.t) : 'D' + keyOf(newPos[r.n]));
  // (one way for a whole stitch, its triangles as the zip made them agreeing with each other: by vote of
  // the edges they share with their neighbours, which must run the other way, else of their normals)
  const vote = new Map();
  zip.forEach((z, zi) => {
    const P = z.map(posOf); let v = 0;
    for (let k = 0; k < 3; k++) { const A = z[k], B = z[(k + 1) % 3]; if ((A.t !== undefined) !== (B.t !== undefined)) continue; const set = A.t !== undefined ? dirT : dirD, a = idR(A).slice(1), b = idR(B).slice(1); if (set.has(a + '>' + b)) v -= 10; if (set.has(b + '>' + a)) v += 10; }
    const n = cross(sub(P[1], P[0]), sub(P[2], P[0])), ref = norm(add(add(nrmOf(z[0]), nrmOf(z[1])), nrmOf(z[2]))); v += Math.sign(dot(n, ref)) * Math.min(1, len(n) * 1e5);
    vote.set(zipOf[zi], (vote.get(zipOf[zi]) || 0) + v); });
  if (process.env.OFF) console.log(body, 'stitch votes', JSON.stringify([...vote].map(([k, v]) => [k, Math.round(v)])));
  // (each triangle then by the surface either side as it now lies, the kept face's and the moved donor's
  // normals: the source meshes' own normals no longer fit a donor stretched onto a figure; a sliver too
  // thin to say, by its stitch's vote)
  const pre = new Map(); const addPre = (P) => { const n = cross(sub(P[1], P[0]), sub(P[2], P[0])); for (const p of P) { const k = keyOf(p), o = pre.get(k); if (o) { o[0] += n[0]; o[1] += n[1]; o[2] += n[2]; } else pre.set(k, n.slice()); } };
  for (const t of keptTris.concat(bodyTris)) addPre(t.map((v) => [PT[3 * v], PT[3 * v + 1], PT[3 * v + 2]]));
  for (const t of outTris) addPre(t.map(posOf));
  zip.forEach((z, zi) => { if (z[0].t !== undefined && z[1].t !== undefined && z[0].t === z[1].t) return;
    const P = z.map(posOf), n = cross(sub(P[1], P[0]), sub(P[2], P[0])), e = Math.max(...[0, 1, 2].map((k) => len(sub(P[k], P[(k + 1) % 3])))), ref = P.reduce((a, p) => add(a, norm(pre.get(keyOf(p)) || [0, 0, 0])), [0, 0, 0]);
    const keep = len(n) / (e * e) > 0.02 && len(ref) > 0.5 ? dot(n, ref) >= 0 : vote.get(zipOf[zi]) >= 0;
    if (process.env.OFF) { const c = [0, 1, 2].map((k) => (P[0][k] + P[1][k] + P[2][k]) / 3); if (FT.u(c) < -4.3 && FT.u(c) > -6.2 && FT.z(c) > -1.0 && Math.abs(FT.x(c)) > 0.3) console.log('  st', FT.x(c) > 0 ? '+' : '-', FT.u(c).toFixed(2), FT.x(c).toFixed(2), FT.z(c).toFixed(2), 'shape', (len(n) / (e * e)).toFixed(3), 'e', (e * 1000).toFixed(1), 'geo', dot(n, ref) >= 0, 'vote', vote.get(zipOf[zi]) >= 0, 'refLen', len(ref).toFixed(2), z.map((r) => (r.t !== undefined ? 'T' : 'D')).join('')); }
    outTris.push(keep ? z : [z[0], z[2], z[1]]);
    // (a corner triangle, where the figure's loop bends between two donor points, faces whichever way
    // the bend turns: two-sided, so it fills the corner from either side; its two windings cancel in the
    // normals)
    if (len(n) / (e * e) > 0.01) outTris.push(keep ? [z[0], z[2], z[1]] : z); });
  if (process.env.OFF) { console.log(body, 'winding', JSON.stringify(globalThis.__wc)); globalThis.__wc = {}; }
  // ---- normals from the new surface (Dave, 3 Dec: light patches above the ears; the donor's own normals
  // carry its creases, and the stitch met the face with two sets): area-weighted over the kept face's,
  // the part's and the stitch's triangles, welded by position; the figure's vertices along the stitch
  // get them too (nrmT)
  // (loose points: a vertex standing off its neighbours' mean, along their plane's normal, by more than a
  // share of its edges; Dave, 3 Dec: "loose vertices on the forehead")
  const loose = () => { const nb = new Map(), at = new Map(), kind = new Map();
    const all = keptTris.map((t) => [t.map((v) => ({ t: v })), 'kept']).concat(outTris.map((t, i) => [t, i < nPart ? 'donor' : 'stitch']));
    for (const [t, kd] of all) { const P = t.map(posOf), K = P.map(keyOf); for (let k = 0; k < 3; k++) { at.set(K[k], P[k]); if (!kind.has(K[k]) || kd === 'stitch') kind.set(K[k], t[k].t !== undefined ? 'fig' : kd); const s0 = nb.get(K[k]) || nb.set(K[k], new Set()).get(K[k]); s0.add(K[(k + 1) % 3]); s0.add(K[(k + 2) % 3]); } }
    const out = []; for (const [k, ns] of nb) { if (ns.size < 3) continue; const p = at.get(k), q = [...ns].map((x) => at.get(x)), m = [0, 1, 2].map((a) => q.reduce((s, r) => s + r[a], 0) / q.length), e = q.reduce((s, r) => s + len(sub(r, p)), 0) / q.length;
      const d = len(sub(p, m)) / (e || 1); if (d > 0.45 && (process.env.LOOSEU ? FT.u(p) > +process.env.LOOSEU : FT.u(p) > -4.5)) out.push([+d.toFixed(2), kind.get(k), +FT.u(p).toFixed(2), +FT.x(p).toFixed(2), +FT.z(p).toFixed(2), +(e * 1000).toFixed(1), ns.size]); }
    return out.sort((a, b) => b[0] - a[0]); };
  if (process.env.OFF) { const L = loose(); console.log(body, 'loose', L.length, JSON.stringify(L.slice(0, 25))); }
  if (process.env.LOOSEAT) { const [U, X, Z] = process.env.LOOSEAT.split(',').map(Number), pAt = (r) => (r.t !== undefined ? [PT[3 * r.t], PT[3 * r.t + 1], PT[3 * r.t + 2]] : newPos[r.n]);
    const all = keptTris.map((t) => [t.map((v) => ({ t: v })), 'kept']).concat(outTris.map((t, i) => [t, i < nPart ? 'donor' : 'stitch']));
    for (const [t, kind] of all) { const P = t.map(pAt); if (!P.some((p) => Math.abs(FT.u(p) - U) < 0.02 && Math.abs(FT.x(p) - X) < 0.02 && Math.abs(FT.z(p) - Z) < 0.02)) continue;
      const n = cross(sub(P[1], P[0]), sub(P[2], P[0])), c = [0, 1, 2].map((k) => (P[0][k] + P[1][k] + P[2][k]) / 3), h = fitT.closest(c); const a = len(n) > 1e-12 ? Math.round(Math.acos(Math.max(-1, Math.min(1, dot(norm(n), fitT.TR[h.i].n)))) * 180 / Math.PI) : -1;
      console.log(body, 'at', kind, 'tilt', a, t.map((r, k) => (r.t !== undefined ? 't' + r.t : 'n' + r.n) + '(' + [FT.u(P[k]), FT.x(P[k]), FT.z(P[k])].map((q) => q.toFixed(3)).join(',') + ' d' + (fitT.closest(P[k]).d * 1000).toFixed(1) + ')').join(' ')); } }
  // (Dave, 3 Dec: a loose vertex is one without triangles all round it, free to leave the skull's surface:
  // each vertex's triangles must close into a fan, every edge out of it shared by two of them)
  const openFans = () => { const seen = new Set(), fan = new Map(), at = new Map(), kind = new Map();
    const BTr = []; for (let t = BT.first; t < BT.first + BT.count; t += 3) BTr.push([0, 1, 2].map((k) => ({ t: mT.index[t + k] })));
    const all = keptTris.map((t) => [t.map((v) => ({ t: v })), 'kept']).concat(outTris.map((t, i) => [t, i < nPart ? 'donor' : 'stitch']), BTr.map((t) => [t, 'body']));
    for (const [t, kd] of all) { const K = t.map((r) => keyOf(posOf(r))); if (K[0] === K[1] || K[1] === K[2] || K[0] === K[2]) continue; const sk = K.slice().sort().join('|'); if (seen.has(sk)) continue; seen.add(sk);
      for (let k = 0; k < 3; k++) { at.set(K[k], posOf(t[k])); if (!kind.has(K[k]) || kd === 'stitch') kind.set(K[k], t[k].t !== undefined && kd !== 'body' ? 'fig' : kd); const f = fan.get(K[k]) || fan.set(K[k], new Map()).get(K[k]); for (const o of [K[(k + 1) % 3], K[(k + 2) % 3]]) f.set(o, (f.get(o) || 0) + 1); } }
    const out = []; for (const [k, f] of fan) { const bad = [...f.values()].filter((c) => c !== 2).length; if (!bad) continue; const p = at.get(k); if (FT.u(p) < -4.5) continue; out.push([kind.get(k), +FT.u(p).toFixed(2), +FT.x(p).toFixed(2), +FT.z(p).toFixed(2), bad, f.size]); }
    return out; };
  if (process.env.OFF) { const O = openFans(), by = {}; for (const r of O) by[r[0]] = (by[r[0]] || 0) + 1; console.log(body, 'open fans', O.length, JSON.stringify(by), JSON.stringify(O.filter((r) => !(Math.abs(r[2]) > 0.15 && Math.abs(r[2]) < 0.6 && r[1] > -1.9 && r[1] < -0.2 && r[3] > -0.4)).slice(0, 30))); }
  const acc = new Map();
  const addTri = (a, b, c) => { const n = cross(sub(b, a), sub(c, a)); for (const p of [a, b, c]) { const k = keyOf(p), o = acc.get(k); if (o) { o[0] += n[0]; o[1] += n[1]; o[2] += n[2]; } else acc.set(k, n.slice()); } };
  for (const t of keptTris) addTri(...t.map((v) => [PT[3 * v], PT[3 * v + 1], PT[3 * v + 2]]));
  for (const t of outTris) addTri(...t.map(posOf));
  // (across the join, normals made one: the stitch's two sides lie a fraction of a millimetre apart, its
  // strip triangles have next to no area, and each side had kept a normal of its own, up to 36 degrees
  // apart; then smoothed over a band either side, where the face's edge bends to meet the scalp; Dave,
  // 3 Dec: the joins lack smoothing across them)
  {
    const P = new Map(), nb = new Map(); const link = (a, b) => { const ka = keyOf(a), kb = keyOf(b); if (ka === kb) return; P.set(ka, a); P.set(kb, b); (nb.get(ka) || nb.set(ka, new Set()).get(ka)).add(kb); (nb.get(kb) || nb.set(kb, new Set()).get(kb)).add(ka); };
    const tri3 = keptTris.map((t) => t.map((v) => [PT[3 * v], PT[3 * v + 1], PT[3 * v + 2]])).concat(outTris.map((t) => t.map(posOf)));
    for (const t of tri3) for (let k = 0; k < 3; k++) link(t[k], t[(k + 1) % 3]);
    const par = new Map(), find = (k) => { while (par.has(k) && par.get(k) !== k) k = par.get(k); return k; };
    for (const t of outTris.slice(nPart).map((t) => t.map(posOf))) for (let k = 0; k < 3; k++) { const a = t[k], b = t[(k + 1) % 3]; if (len(sub(a, b)) < 0.003) { const ra = find(keyOf(a)), rb = find(keyOf(b)); if (ra !== rb) par.set(ra, rb); } }
    const grp = new Map(); for (const k of acc.keys()) { const r = find(k); const g = grp.get(r) || [0, 0, 0]; const n = acc.get(k); grp.set(r, [g[0] + n[0], g[1] + n[1], g[2] + n[2]]); }
    for (const k of acc.keys()) acc.set(k, grp.get(find(k)).slice());
    const seamP = pairs.flatMap(({ t }) => t.pts), band = new Map();
    for (const [k, p] of P) { if (!acc.has(k)) continue; let dm = Infinity; for (const q of seamP) dm = Math.min(dm, len(sub(p, q))); if (dm < 0.03) band.set(k, 0.5 * Math.min(1, (0.03 - dm) / 0.015)); }
    for (let it = 0; it < 4; it++) { const nx = new Map(); for (const [k, w] of band) { const n = norm(acc.get(k)), m = [0, 0, 0]; for (const j of nb.get(k) || []) { const q = acc.get(j); if (q) { const u = norm(q); m[0] += u[0]; m[1] += u[1]; m[2] += u[2]; } } if (len(m) < 1e-9) continue; const mm = norm(m); nx.set(k, n.map((x, i) => x * (1 - w) + mm[i] * w)); } for (const [k, n] of nx) acc.set(k, n); }
  }
  // (a woman's forehead and scalp, lying on her fitted head: its normals, the GNM's, averaged over a
  // centimetre; the donor's scalp rows lie 2.5 to 5 cm apart and normals from its faces leant 7 to 13
  // degrees off the skull's, a kink in the light along a row, a band across the forehead's top; Dave, 3 Dec)
  if (sex === 'F') { const sm = (x) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); }, O = [[0, 0, 0], [0.005, 0, 0], [-0.005, 0, 0], [0, 0.005, 0], [0, -0.005, 0], [0, 0, 0.005], [0, 0, -0.005]];
    const pts = new Map(); for (const t of keptTris) for (const v of t) pts.set(keyOf([PT[3 * v], PT[3 * v + 1], PT[3 * v + 2]]), [PT[3 * v], PT[3 * v + 1], PT[3 * v + 2]]); for (const p of newPos) pts.set(keyOf(p), p);
    for (const [k, p] of pts) { const n0 = acc.get(k); if (!n0 || isEar(FT, p)) continue; const w0 = sm((FT.u(p) - 0.3) / 0.4); if (!w0) continue; const h = fitT.closest(p); if (!h) continue; const w = w0 * (1 - sm((Math.abs(h.d) - 0.002) / 0.003)); if (!w) continue;
      const g = [0, 0, 0]; for (const o of O) { const hh = fitT.closest(add(p, o)); if (hh) { const n = fitT.TR[hh.i].n; g[0] += n[0]; g[1] += n[1]; g[2] += n[2]; } }
      const a = norm(n0), b = norm(g); acc.set(k, a.map((x, i) => x * (1 - w) + b[i] * w)); } }
  const encOct = (n) => { n = norm(n); const l = Math.abs(n[0]) + Math.abs(n[1]) + Math.abs(n[2]); let x = n[0] / l, y = n[1] / l; if (n[2] < 0) { const ox = x; x = (1 - Math.abs(y)) * (ox >= 0 ? 1 : -1); y = (1 - Math.abs(ox)) * (y >= 0 ? 1 : -1); }
    return ((Math.round(x * 32767) & 0xffff) | ((Math.round(y * 32767) & 0xffff) << 16)) >>> 0; };
  const touched = new Set(); for (const t of outTris) for (const r of t) if (r.t !== undefined) touched.add(keyOf(posOf(r)));
  const nrmT = []; for (const v of new Set(keptTris.flat())) { const p = [PT[3 * v], PT[3 * v + 1], PT[3 * v + 2]], k = keyOf(p); nrmT.push(v, encOct(acc.get(k))); }   // (every kept vertex: the figure's own normals had faceted the forehead near the stitch)
  // ---- the stitch's figure-side corners as copies (same place, bones and normal) with the UV of their
  // donor neighbour: the stitch then reads one stretch of texture, not a smear from the figure's UV
  // island (an ear, the face) across to the donor's (Dave, 3 Dec: light patches, a gash down a neck)
  const nD = newPos.length, dupOf = new Map(), dupT = [], dupUV = [];
  for (const t of outTris) {
    const pn = t.find((r) => r.n !== undefined && r.n < nD); if (!pn || !t.some((r) => r.t !== undefined)) continue;
    for (let k = 0; k < 3; k++) { const r = t[k]; if (r.t === undefined) continue;
      let d = dupOf.get(r.t); if (d === undefined) { d = newPos.length; dupOf.set(r.t, d); dupT.push(r.t); dupUV.push(newSrc[pn.n]); newPos.push([PT[3 * r.t], PT[3 * r.t + 1], PT[3 * r.t + 2]]); }
      t[k] = { n: d }; }
  }
  const nrmNew = newPos.map((p) => encOct(acc.get(keyOf(p))));
  // (dev: behind the ears, points standing off the GNM by more than their neighbours)
  if (process.env.SPIKE) { const rows = [], seen = new Set(); const one = (p, kind) => { const k = keyOf(p); if (seen.has(k)) return; seen.add(k); const u = FT.u(p), x = FT.x(p), z = FT.z(p); if (u < -2.6 || u > -0.3 || Math.abs(x) < 0.5 || z > -0.5 || z < -1.5) return; const h = fitT.closest(p); if (h) rows.push([+(h.d * 1000).toFixed(1), kind, +u.toFixed(2), +x.toFixed(2), +z.toFixed(2)]); };
    for (const t of keptTris) for (const v of t) one([PT[3 * v], PT[3 * v + 1], PT[3 * v + 2]], 'fig'); newPos.forEach((p, i) => one(p, i < nD ? 'donor' : 'dup'));
    rows.sort((a, b) => b[0] - a[0]); console.log(body, 'behind ears', JSON.stringify(rows.slice(0, 20)));
    const tr = []; const pAt = (r) => (r.t !== undefined ? [PT[3 * r.t], PT[3 * r.t + 1], PT[3 * r.t + 2]] : newPos[r.n]);
    const all = keptTris.map((t) => [t.map((v) => ({ t: v })), 'kept']).concat(outTris.map((t, i) => [t, i < nPart ? 'donor' : 'stitch']));
    for (const [t, kind] of all) { const P = t.map(pAt), c = [0, 1, 2].map((k) => (P[0][k] + P[1][k] + P[2][k]) / 3); const u = FT.u(c), x = FT.x(c), z = FT.z(c); if (u < -1.8 || u > -0.2 || Math.abs(x) < 0.7 || z > -0.6 || z < -1.4) continue;
      const n = cross(sub(P[1], P[0]), sub(P[2], P[0])); if (len(n) < 1e-10) continue; const h = fitT.closest(c); const a = Math.round(Math.acos(Math.max(-1, Math.min(1, dot(norm(n), fitT.TR[h.i].n)))) * 180 / Math.PI);
      const e = Math.max(...[0, 1, 2].map((k) => len(sub(P[k], P[(k + 1) % 3])))); tr.push([a, kind, +u.toFixed(2), +x.toFixed(2), +z.toFixed(2), +(e * 1000).toFixed(1), +(len(n) / e * 1000).toFixed(2), +(h.d * 1000).toFixed(1), t.map((r) => r.t !== undefined ? 't' + r.t : 'n' + r.n).join(' ')]); }
    tr.sort((a, b) => b[0] - a[0]); console.log(body, 'ear tris', JSON.stringify(tr.slice(0, 14)));
    if (process.env.SPIKEN) for (const id of process.env.SPIKEN.split(',').map(Number)) { const p = newPos[id], h = fitT.closest(p), src = [PD[3 * newSrc[id]], PD[3 * newSrc[id] + 1], PD[3 * newSrc[id] + 2]];
      console.log(body, 'n' + id, 'src', newSrc[id], 'id', idD(newSrc[id]), 'grp', JSON.stringify(groups.get(idD(newSrc[id]))), 'u x z', +FT.u(p).toFixed(2), +FT.x(p).toFixed(2), +FT.z(p).toFixed(2), 'd', +(h.d * 1000).toFixed(1), 'pin', stitchAt.has(id), 'ear(src)', isEar(FD, src), 'src u x z', +FD.u(src).toFixed(2), +FD.x(src).toFixed(2), +FD.z(src).toFixed(2)); } }
  // (dev: the forehead from the brows up, a column at x: distance off the GNM in mm and the normal's tilt from it)
  if (process.env.FORE) { const X = +process.env.FORE, rows = [], seen = new Set();
    const one = (p, kind) => { const k = keyOf(p); if (seen.has(k)) return; seen.add(k); const u = FT.u(p), x = FT.x(p), z = FT.z(p); if (Math.abs(x - X) > 0.06 || z < -0.6 || u < 0.3 || u > 2.2) return; const h = fitT.closest(p); if (!h) return; const n = norm(acc.get(k) || [0, 0, 1]);
      rows.push([+u.toFixed(2), kind, +(h.d * 1000).toFixed(1), Math.round(Math.acos(Math.max(-1, Math.min(1, dot(n, fitT.TR[h.i].n)))) * 180 / Math.PI)]); };
    for (const t of keptTris) for (const v of t) one([PT[3 * v], PT[3 * v + 1], PT[3 * v + 2]], 'fig');
    newPos.forEach((p, i) => one(p, i < nD ? 'donor' : 'dup')); rows.sort((a, b) => a[0] - b[0]); console.log(body, 'forehead at x', X, JSON.stringify(rows)); }
  if (process.env.OFF) { const rows = []; const seen = new Set();
    const chk = (p, kind) => { const k = keyOf(p); if (seen.has(k)) return; seen.add(k); if (FT.u(p) < 0.15) return; const h = fitT.closest(p); if (h && Math.abs(h.d) > 0.002) rows.push([+(h.d * 1000).toFixed(1), kind, +FT.u(p).toFixed(2), +FT.x(p).toFixed(2), +FT.z(p).toFixed(2)]); };
    for (const t of keptTris) for (const v of t) chk([PT[3 * v], PT[3 * v + 1], PT[3 * v + 2]], 'kept');
    newPos.forEach((p, i) => chk(p, i < nD ? 'donor' : 'dup'));
    { const tilt = []; const one = (P, kind) => { const c = [0, 1, 2].map((k) => (P[0][k] + P[1][k] + P[2][k]) / 3); if (FT.u(c) < 0.15) return; const h = fitT.closest(c); if (!h) return; const n = cross(sub(P[1], P[0]), sub(P[2], P[0])); if (len(n) < 1e-9) return; const a = Math.acos(Math.max(-1, Math.min(1, dot(norm(n), fitT.TR[h.i].n)))) * 180 / Math.PI; if (a > (+process.env.TILT || 35)) tilt.push([Math.round(a), kind, +FT.u(c).toFixed(2), +FT.x(c).toFixed(2), +FT.z(c).toFixed(2), +(len(n) * 5e5).toFixed(1)]); };
      for (const t of keptTris) one(t.map((v) => [PT[3 * v], PT[3 * v + 1], PT[3 * v + 2]]), 'kept');
      outTris.forEach((t, i) => one(t.map((r) => (r.t !== undefined ? [PT[3 * r.t], PT[3 * r.t + 1], PT[3 * r.t + 2]] : newPos[r.n])), i < nPart ? 'donor' : 'stitch'));
      { const jump = []; const nAt = (p) => norm(acc.get(keyOf(p)) || [0, 0, 1]); const pAt = (r) => (r.t !== undefined ? [PT[3 * r.t], PT[3 * r.t + 1], PT[3 * r.t + 2]] : newPos[r.n]);
        const all = keptTris.map((t) => [t.map((v) => ({ t: v })), 'kept']).concat(outTris.map((t, i) => [t, i < nPart ? 'donor' : 'stitch']));
        for (const [t, kind] of all) for (let k = 0; k < 3; k++) { const a = pAt(t[k]), b = pAt(t[(k + 1) % 3]); const c = [0, 1, 2].map((q) => (a[q] + b[q]) / 2); if (FT.u(c) < 0.15 || isEar(FT, c)) continue; const ang = Math.acos(Math.max(-1, Math.min(1, dot(nAt(a), nAt(b))))) * 180 / Math.PI; if (ang > (+process.env.JUMP || 25) && (!process.env.JUMP || (FT.u(c) < 2.2 && FT.z(c) > -0.6))) jump.push([Math.round(ang), kind, +FT.u(c).toFixed(2), +FT.x(c).toFixed(2), +FT.z(c).toFixed(2), +(len(sub(a, b)) * 1000).toFixed(1)]); }
        jump.sort((x, y) => y[0] - x[0]); console.log(body, 'normal jumps', jump.length, JSON.stringify(jump.slice(0, 15))); }
      { const bad = []; outTris.forEach((t, i) => { const P = t.map(posOf), n = cross(sub(P[1], P[0]), sub(P[2], P[0])); if (len(n) < 1e-12) return; const r = P.reduce((a, p) => add(a, norm(acc.get(keyOf(p)) || [0, 0, 0])), [0, 0, 0]); if (dot(norm(n), norm(r)) < 0) { const c = [0, 1, 2].map((k) => (P[0][k] + P[1][k] + P[2][k]) / 3); bad.push([i < nPart ? 'donor' : 'stitch', +FT.u(c).toFixed(2), +FT.x(c).toFixed(2), +FT.z(c).toFixed(2), +(len(n) * 5e5).toFixed(2), +(Math.max(...[0, 1, 2].map((k) => len(sub(P[k], P[(k + 1) % 3])))) * 1000).toFixed(1)]); } });
        console.log(body, 'inward', bad.length, JSON.stringify(bad.slice(0, 20))); }
      { const E = new Map(); const pAt = (r) => (r.t !== undefined ? [PT[3 * r.t], PT[3 * r.t + 1], PT[3 * r.t + 2]] : newPos[r.n]);
        const all = keptTris.map((t) => t.map((v) => ({ t: v }))).concat(outTris).concat(bodyTris.length ? bodyTris.map((t) => t.map((v) => ({ t: v }))) : (() => { const B = bodyMat(mT), o = []; for (let q = B.first; q < B.first + B.count; q += 3) o.push([0, 1, 2].map((k) => ({ t: mT.index[q + k] }))); return o; })());
        for (const t of all) { const P = t.map(pAt); for (let k = 0; k < 3; k++) { const a = keyOf(P[k]), b = keyOf(P[(k + 1) % 3]); if (a === b) continue; const e = a < b ? a + '|' + b : b + '|' + a; const o = E.get(e) || { n: 0, p: [P[k], P[(k + 1) % 3]] }; o.n++; E.set(e, o); } }
        const open = [...E.values()].filter((o) => o.n === 1).map((o) => { const c = [0, 1, 2].map((k) => (o.p[0][k] + o.p[1][k]) / 2); return [+FT.u(c).toFixed(2), +FT.x(c).toFixed(2), +FT.z(c).toFixed(2), +(len(sub(o.p[0], o.p[1])) * 1000).toFixed(1)]; }).filter((r) => r[0] > -9 && r[0] < -2.5 && r[2] > -1.2);
        console.log(body, 'open edges front neck', open.length, JSON.stringify(open.slice(0, 30))); }
      { const B = bodyMat(mT), ringU = Math.max(...ringLoopT.map((id) => FT.u(WT.at(id))).concat(merged ? [...bodyKeys].map((id) => FT.u(WT.at(id))) : [-99]));
        const above = []; for (let q = B.first; q < B.first + B.count; q += 3) { const c = [0, 1, 2].map((k) => (PT[3 * mT.index[q]  + k] + PT[3 * mT.index[q + 1] + k] + PT[3 * mT.index[q + 2] + k]) / 3); if (FT.u(c) > -9) above.push([+FT.u(c).toFixed(2), +FT.x(c).toFixed(2), +FT.z(c).toFixed(2)]); }
        console.log(body, 'body tris above u -9:', above.length, 'ring max u', ringU.toFixed(2), JSON.stringify(above.sort((a, b) => b[0] - a[0]).slice(0, 12)), 'body mat', B.name || '', mT.materials.map((m) => m.name).join(',')); }
      { const B = bodyMat(mT), near = new Map(); for (let q = B.first; q < B.first + B.count; q++) { const v = mT.index[q], p = [PT[3 * v], PT[3 * v + 1], PT[3 * v + 2]]; if (FT.u(p) < -4.2 && FT.u(p) > -5.8 && FT.x(p) < -0.3 && FT.x(p) > -0.65 && FT.z(p) > -1.1) near.set(v, [+FT.u(p).toFixed(2), +FT.x(p).toFixed(2), +FT.z(p).toFixed(2), bodyKeys.has(WT.idOf(v)) ? 'ring' : '']); }
        console.log(body, 'body verts near slit', JSON.stringify([...near.values()])); }
      { const badN = []; for (const [k, n] of acc) { const l = len(n); if (!(l > 1e-12)) badN.push(k); } console.log(body, 'bad normals', badN.length, badN.slice(0, 5).join(' '));
        const nn = []; for (let i = 0; i < nrmT.length; i += 2) { const v = nrmT[i], n = decodeOct(nrmT[i + 1]); const p = [PT[3 * v], PT[3 * v + 1], PT[3 * v + 2]]; if (FT.u(p) < -4 && FT.u(p) > -7.5 && FT.x(p) < -0.1 && FT.x(p) > -0.6 && FT.z(p) > -1) { const o = decodeOct(mT.normal[v]); nn.push([+FT.u(p).toFixed(2), +FT.x(p).toFixed(2), +FT.z(p).toFixed(2), Math.round(Math.acos(Math.max(-1, Math.min(1, dot(n, o)))) * 180 / Math.PI)]); } }
        nn.sort((a, b) => b[3] - a[3]); console.log(body, 'kept normals vs own (front neck, his right)', JSON.stringify(nn.slice(0, 10))); }
      { const E = new Map(); const H0 = headMat(mT), B0 = bodyMat(mT);
        for (const M of [H0, B0]) for (let q = M.first; q < M.first + M.count; q += 3) { const P = [0, 1, 2].map((k) => { const v = mT.index[q + k]; return [PT[3 * v], PT[3 * v + 1], PT[3 * v + 2]]; }); for (let k = 0; k < 3; k++) { const a = keyOf(P[k]), b = keyOf(P[(k + 1) % 3]); if (a === b) continue; const e = a < b ? a + '|' + b : b + '|' + a; const o = E.get(e) || { n: 0, p: [P[k], P[(k + 1) % 3]] }; o.n++; E.set(e, o); } }
        const open = [...E.values()].filter((o) => o.n === 1).map((o) => { const c = [0, 1, 2].map((k) => (o.p[0][k] + o.p[1][k]) / 2); return [+FT.u(c).toFixed(2), +FT.x(c).toFixed(2), +FT.z(c).toFixed(2), +(len(sub(o.p[0], o.p[1])) * 1000).toFixed(1)]; }).filter((r) => r[0] > -8 && r[0] < -3 && r[2] > -1.2);
        console.log(body, 'ORIGINAL open edges front neck', open.length, JSON.stringify(open.slice(0, 20))); }
      { const rows = []; const pAt = (r) => (r.t !== undefined ? [PT[3 * r.t], PT[3 * r.t + 1], PT[3 * r.t + 2]] : newPos[r.n]);
        const all = keptTris.map((t) => [t.map((v) => ({ t: v })), 'kept']).concat(outTris.map((t, i) => [t, i < nPart ? 'donor' : 'stitch']));
        for (const [t, kind] of all) { const P = t.map(pAt), c = [0, 1, 2].map((k) => (P[0][k] + P[1][k] + P[2][k]) / 3); if (!(FT.u(c) < -4.5 && FT.u(c) > -7.6 && FT.x(c) < -0.15 && FT.x(c) > -0.65 && FT.z(c) > -1.05)) continue;
          const n = cross(sub(P[1], P[0]), sub(P[2], P[0])); if (len(n) < 1e-12) continue; const vn = P.reduce((a, p) => add(a, norm(acc.get(keyOf(p)) || [0, 0, 0])), [0, 0, 0]);
          const e = Math.max(...[0, 1, 2].map((k) => len(sub(P[k], P[(k + 1) % 3])))); rows.push([Math.round(Math.acos(Math.max(-1, Math.min(1, dot(norm(n), norm(vn))))) * 180 / Math.PI), kind, +FT.u(c).toFixed(2), +FT.x(c).toFixed(2), +FT.z(c).toFixed(2), +(e * 1000).toFixed(1), +(len(n) / (e * e)).toFixed(3), t.map((r) => (r.t !== undefined ? 'T' : r.n < nD ? 'D' : 'd')).join('')]); }
        { const tp = pairs[0].t.pts, segD = (q) => { let m = Infinity; for (let i = 0; i < tp.length; i++) { const a = tp[i], b = tp[(i + 1) % tp.length]; m = Math.min(m, len(sub(nearestOnSeg(q, a, b), q))); } return m; };
          const off = []; for (const [t, kind] of all) { if (kind !== 'stitch') continue; for (const r of t) if (r.n !== undefined && r.n < nD) { const q = newPos[r.n], d = segD(q); if (d > 0.001 && FT.u(q) < -4 && FT.z(q) > -1.05) off.push([+(d * 1000).toFixed(1), +FT.u(q).toFixed(2), +FT.x(q).toFixed(2), +FT.z(q).toFixed(2), r.n, stitchAt.has(r.n)]); } }
          off.sort((a, b) => b[0] - a[0]); console.log(body, 'donor stitch pts off loop', off.length, JSON.stringify(off.slice(0, 8)), 'loop pts', tp.length, 'pairs', pairs.length); }
        rows.sort((a, b) => b[0] - a[0]); console.log(body, 'patch', JSON.stringify(rows.slice(0, 14))); }
      tilt.sort((a, b) => b[0] - a[0]); console.log(body, 'tilted', tilt.length, JSON.stringify(tilt.slice(0, 20))); }
    rows.sort((a, b) => Math.abs(b[0]) - Math.abs(a[0])); console.log(body, 'off-skull', rows.length, JSON.stringify(rows.slice(0, 25))); }
  // ---- the figure's kept vertices outside its face's core read the donor's skin: each takes the donor's UV
  // at the matching point (through the two fitted GNM heads: the same GNM point, as far off it, then the
  // donor's nearest surface). The clone's head texture is then the donor's clean skin everywhere but the
  // face's core, one texture with no hair, sideburns or stubble in it (Dave, 3 Dec: sideburn marks, hair
  // colour behind an eye, patches on the neck)
  // (its own as well: a man's front of the neck, never covered, below the GNM head's reach, unless a beard
  // is painted there; and a kept ear's rim, too intricate to map)
  const coreSet = new Set([...new Set(keptTris.flat())].filter((v) => { const p = [PT[3 * v], PT[3 * v + 1], PT[3 * v + 2]], x = Math.abs(FT.x(p)), u = FT.u(p), z = FT.z(p);
    if (faceCore(FT, p) && x < 0.55 && u < 0.35 && z > -0.6) return true;
    if ((sex === 'M' || stage1) && !SHAVE.has(body) && u < CHIN + 0.3 && (z > -0.85 || body === 'sports_female_01')) return true;   // (the women's donor too: her front of the neck; the sports woman's bare neck and shoulders all round: a dancer's had a pale patch, 26 Dec; his nape has hair on it)
    if ((keepEars || stage1) && isEar(FT, p))   // (and her ears' rims only: the scalp round them, in her ear box, has her hair painted on it) { const h = fitT.closest(p); return !!(h && h.d > 0.003); }
    return false; }));
  const shaveSet = new Set(sex === 'M' ? [...new Set(keptTris.flat())].filter((v) => { const p = [PT[3 * v], PT[3 * v + 1], PT[3 * v + 2]]; return SHAVE.has(body) && isBeard(FT, p); }) : []);
  const dTris = allD.map((t) => ({ v: t, A: [PD[3 * t[0]], PD[3 * t[0] + 1], PD[3 * t[0] + 2]], B: [PD[3 * t[1]], PD[3 * t[1] + 1], PD[3 * t[1] + 2]], C: [PD[3 * t[2]], PD[3 * t[2] + 1], PD[3 * t[2] + 2]] }));
  const dGrid = new Map(), GS = 0.02; dTris.forEach((t, i) => { for (const P of [t.A, t.B, t.C]) { const k = P.map((x) => Math.floor(x / GS)).join(','); (dGrid.get(k) || dGrid.set(k, new Set()).get(k)).add(i); } });
  const baryUV = (t, n) => { const v0 = sub(t.B, t.A), v1 = sub(t.C, t.A), v2 = sub(n, t.A), d00 = dot(v0, v0), d01 = dot(v0, v1), d11 = dot(v1, v1), d20 = dot(v2, v0), d21 = dot(v2, v1), den = d00 * d11 - d01 * d01 || 1e-12;
    const b1 = (d11 * d20 - d01 * d21) / den, b2 = (d00 * d21 - d01 * d20) / den, b0 = 1 - b1 - b2;
    return [0, 1].map((k) => b0 * mD.uv[2 * t.v[0] + k] + b1 * mD.uv[2 * t.v[1] + k] + b2 * mD.uv[2 * t.v[2] + k]); };
  // (of the donor's triangles at the spot, within a millimetre of the nearest, the one whose UV is
  // nearest this vertex's own: along a UV seam each copy of a vertex keeps to its own side)
  const donorUV = (q, own) => {
    const c = q.map((x) => Math.floor(x / GS)), hits = [];
    for (let r = 1; r <= 4 && !hits.length; r++) for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) for (let dz = -r; dz <= r; dz++) for (const i of dGrid.get(`${c[0] + dx},${c[1] + dy},${c[2] + dz}`) || []) {
      const t = dTris[i], n = nearestOnTri(q, t); hits.push([len(sub(n, q)), t, n]); }
    if (!hits.length) return null;
    const dmin = Math.min(...hits.map((h) => h[0]));
    let best = null, bu = Infinity; for (const [d, t, n] of hits) { if (d > dmin + 0.001) continue; const uv = baryUV(t, n), e = Math.hypot(uv[0] - own[0], uv[1] - own[1]); if (e < bu) { bu = e; best = uv; } }
    return best;
  };
  const reUV = [];
  for (const v of new Set(keptTris.flat())) {
    if (coreSet.has(v)) continue;
    const p = [PT[3 * v], PT[3 * v + 1], PT[3 * v + 2]], h = fitT.closest(p); if (!h || (h.d < -0.004 && FT.u(p) > CHIN)) continue;   // (the inside, the mouth's: as it is; below the chin the GNM head has no inside, and its neck kept its own UVs beside donor ones: a line down it; Dave, 3 Dec)
    const g = D.fit.TR[h.i].v, qd = [0, 1, 2].map((k) => g.reduce((s, gi, j) => s + h.bary[j] * D.fit.W[3 * gi + k], 0)), nD = D.fit.TR[h.i].n;
    const uv2 = donorUV(add(qd, nD.map((x) => x * h.d)), [mT.uv[2 * v], mT.uv[2 * v + 1]]); if (uv2 && Math.hypot(uv2[0] - mT.uv[2 * v], uv2[1] - mT.uv[2 * v + 1]) < 0.1) reUV.push(v, Math.round(uv2[0] * 1e4), Math.round(uv2[1] * 1e4));
    if (process.env.OFF && uv2 && FT.u(p) < CHIN + 0.8) (globalThis.__neckJ ||= []).push([+Math.hypot(uv2[0] - mT.uv[2 * v], uv2[1] - mT.uv[2 * v + 1]).toFixed(3), +FT.u(p).toFixed(2), +FT.x(p).toFixed(2), +FT.z(p).toFixed(2), +(h.d * 1000).toFixed(0)]);
  }
  if (process.env.OFF) { const j = (globalThis.__neckJ || []).sort((a, b) => b[0] - a[0]); console.log(body, 'neck uv jumps', j.length, JSON.stringify(j.slice(0, 12)), 'inside-kept', [...new Set(keptTris.flat())].filter((v) => { const p = [PT[3 * v], PT[3 * v + 1], PT[3 * v + 2]]; if (coreSet.has(v) || FT.u(p) > CHIN + 0.8) return false; const h = fitT.closest(p); return !h || h.d < -0.004; }).length); globalThis.__neckJ = []; }
  // (the donor UVs smoothed over the kept mesh, each pulled half towards its neighbours' mean, the face's
  // core holding its own: neighbours mapped a little apart had made angular patches)
  { const ru = new Map(); for (let i = 0; i < reUV.length; i += 3) ru.set(reUV[i], [reUV[i + 1] / 1e4, reUV[i + 2] / 1e4]);
    const nb = new Map(); for (const t of keptTris) for (let k = 0; k < 3; k++) { const a = t[k], b = t[(k + 1) % 3]; (nb.get(a) || nb.set(a, new Set()).get(a)).add(b); (nb.get(b) || nb.set(b, new Set()).get(b)).add(a); }
    const uvAt = (v) => ru.get(v) || [mT.uv[2 * v], mT.uv[2 * v + 1]], target = new Map([...ru].map(([v, u]) => [v, u.slice()]));
    for (let it = 0; it < 8; it++) { const nx = new Map(); for (const [v, t0] of target) { const ns = [...(nb.get(v) || [])].map(uvAt).filter((u) => Math.hypot(u[0] - t0[0], u[1] - t0[1]) < 0.05); if (!ns.length) continue; const m = [0, 1].map((k) => ns.reduce((s, u) => s + u[k], 0) / ns.length); nx.set(v, [0, 1].map((k) => 0.5 * t0[k] + 0.5 * m[k])); } for (const [v, u] of nx) ru.set(v, u); }
    reUV.length = 0; for (const [v, u] of ru) reUV.push(v, Math.round(u[0] * 1e4), Math.round(u[1] * 1e4)); }
  // ---- bones by name, one plain neck texel for the UV, normals the donor's
  const nameT = new Map(mT.skeleton.bones.map((b, i) => [b.name, i]));
  const mapB = mD.skeleton.bones.map((b) => nameT.get(b.name) ?? nameT.get('Bip01 Head'));
  const bones = newSrc.map((v) => { const p = mD.boneIdx[v]; let o = 0; for (let k = 0; k < 4; k++) o |= (mapB[(p >> (8 * k)) & 255] & 255) << (8 * k); return o >>> 0; }).concat(dupT.map((v) => mT.boneIdx[v] >>> 0));
  const weights = newSrc.map((v) => mD.weights[v] >>> 0).concat(dupT.map((v) => mT.weights[v] >>> 0));
  // (the donor's points along each stitch skinned as their figure partners are: with the donor's own
  // weights the two sides of the stitch moved apart as the neck turned, a slit down it; Dave, 3 Dec: a
  // thin gash on the neck)
  { const skinFrom = new Map();   // key -> [figure vertex a, figure vertex b, fraction]: the point lies on that edge of the figure's loop
    for (const { t, d } of pairs) { const at2 = arcOf(t.pts), L = t.ids.length; d.ordIds.forEach((id, k) => { const s0 = d.par[k]; let q = 0; while (q < L - 1 && at2[q + 1] < s0) q++; const f = Math.max(0, Math.min(1, (s0 - at2[q]) / ((at2[q + 1] - at2[q]) || 1)));
      skinFrom.set(keyOf(newPos[newOf.get(id)]), [WT.rep[t.ids[q]], WT.rep[t.ids[(q + 1) % L]], f]); }); }
    // (the two ends' bones and weights blended, the four largest kept: a point part way along an edge then
    // moves with it, no crack opening as the neck turns)
    const blend = (a, b, f) => { const w = new Map(); for (const [v, g] of [[a, 1 - f], [b, f]]) for (let k = 0; k < 4; k++) { const bi = (mT.boneIdx[v] >>> (8 * k)) & 255, wt = ((mT.weights[v] >>> (8 * k)) & 255) * g; if (wt > 0) w.set(bi, (w.get(bi) || 0) + wt); }
      const top = [...w].sort((x, y) => y[1] - x[1]).slice(0, 4), sum = top.reduce((s1, x) => s1 + x[1], 0) || 1; let bo = 0, wo = 0, acc8 = 0;
      top.forEach(([bi, wt], k) => { let q8 = k === top.length - 1 ? 255 - acc8 : Math.round((wt / sum) * 255); acc8 += q8; bo |= bi << (8 * k); wo |= q8 << (8 * k); }); return [bo >>> 0, wo >>> 0]; };
    for (let i = 0; i < nD; i++) { const sf = skinFrom.get(keyOf(newPos[i])); if (sf) { const [bo, wo] = blend(...sf); bones[i] = bo; weights[i] = wo; } const cv = cornerSkin.get(keyOf(newPos[i])); if (cv !== undefined) { bones[i] = mT.boneIdx[cv] >>> 0; weights[i] = mT.weights[cv] >>> 0; } } }   // (a corner's new point: its figure vertex's)
  let uv = [0.5, 0.9], bestU = Infinity;
  for (const t of keptTris) for (const v of t) { const p = [PT[3 * v], PT[3 * v + 1], PT[3 * v + 2]], u = FT.u(p), uu = mT.uv[2 * v], vv = mT.uv[2 * v + 1]; if (FT.z(p) > -0.5 && u < -3.6 && u > -4.6 && Math.abs(FT.x(p)) < 0.3 && uu > 0.06 && uu < 0.94 && vv > 0.06 && vv < 0.94) { const d = Math.abs(u + 4.1); if (d < bestU) { bestU = d; uv = [uu, vv]; } } }
  if (bestU === Infinity) for (const v of ringLoopT.map((id) => WT.rep[id])) { uv = [mT.uv[2 * v], mT.uv[2 * v + 1]]; break; }
  const removed = []; trisT.forEach((_, i) => { if (!keptT[i]) removed.push(i * 3); });
  const seam = [...new Set(pairs.flatMap(({ t }) => t.ids.map((id) => WT.rep[id])))];
  if (process.env.BONES) { const bn = (b, w) => { const o = []; for (let q = 0; q < 4; q++) { const wt = (w >>> (8 * q)) & 255; if (wt) o.push(mT.skeleton.bones[(b >>> (8 * q)) & 255].name.replace('Bip01 ', '') + ':' + wt); } return o.join(' '); }, seenB = new Set(), rowsB = [];
    for (const t of keptTris) for (const v of t) { const p = [PT[3 * v], PT[3 * v + 1], PT[3 * v + 2]]; if (FT.u(p) < 0.3 || FT.z(p) < -0.6 || Math.abs(FT.x(p)) > 0.4) continue; const s0 = 'fig ' + bn(mT.boneIdx[v], mT.weights[v]); if (!seenB.has(s0)) { seenB.add(s0); rowsB.push([+FT.u(p).toFixed(2), s0]); } }
    newPos.forEach((p, i) => { if (FT.u(p) < 0.3 || FT.z(p) < -0.6 || Math.abs(FT.x(p)) > 0.4 || FT.u(p) > 2.2) return; const s0 = (i < nD ? 'donor ' : 'dup ') + bn(bones[i], weights[i]); if (!seenB.has(s0)) { seenB.add(s0); rowsB.push([+FT.u(p).toFixed(2), s0]); } });
    console.log(body, 'forehead bones', JSON.stringify(rowsB.sort((a, b) => a[0] - b[0]))); }
  out.bodies[body] = {
    ...(/^sports/.test(body) ? { bare: true } : {}),   // (its neck and shoulders are bare: js/avatar.js donorSkin)
    donor: dName, fitMm: +fitT.fitMm.toFixed(2), donorFitMm: +D.fit.fitMm.toFixed(2), keptEars: keepEars,
    removedTris: removed.length, newVertices: newPos.length, stitches: pairs.map(({ t, d, gap }) => ({ kind: t.kind, figure: t.ids.length, donor: d.ids.length, gapMm: +(gap * 1000).toFixed(1) })), snapMm: +snapMm.toFixed(1),
    coreTex: [...coreSet], shave: [...shaveSet], reUV, removed, uvs: newSrc.concat(dupUV).flatMap((v) => [Math.round(mD.uv[2 * v] * 1e4), Math.round(mD.uv[2 * v + 1] * 1e4)]), pos: newPos.flatMap((p) => p.map((x) => Math.round(x * 1e5))), nrm: nrmNew, nrmT, uv, bones, weights,
    tris: outTris.flat().map((r) => (r.t !== undefined ? -(r.t + 1) : r.n)), seam, moved: movedT,
  };
  // (cracks: edges used once in the new head and body that were not open in the figure as it came)
  { const E = new Map(), keyE = (a, b) => (a < b ? a + '|' + b : b + '|' + a), P2 = (r) => keyOf(posOf(r));
    const all = keptTris.map((t) => t.map((v) => ({ t: v }))).concat(outTris), BTr = []; for (let t = BT.first; t < BT.first + BT.count; t += 3) BTr.push([0, 1, 2].map((k) => ({ t: mT.index[t + k] })));
    for (const t of all.concat(BTr)) for (let k = 0; k < 3; k++) { const e = keyE(P2(t[k]), P2(t[(k + 1) % 3])); E.set(e, (E.get(e) || 0) + 1); }
    const E0 = new Map(); for (const t of trisT.map((t) => t.map((v) => ({ t: v }))).concat(BTr)) for (let k = 0; k < 3; k++) { const e = keyE(P2(t[k]), P2(t[(k + 1) % 3])); E0.set(e, (E0.get(e) || 0) + 1); }
    const open = [...E].filter(([e, c]) => c === 1 && E0.get(e) !== 1).map(([e]) => e);
    out.bodies[body].cracks = open.length;
    if (process.env.OFF) { const was = [...E].filter(([e, c]) => c === 1 && E0.get(e) === 1).map(([e]) => e.split('|')[0].split(',').map(Number).map((x) => x / 1e4)); console.log(body, 'open as it came, still open', was.length, JSON.stringify(was.slice(0, 30).map((p) => [+FT.u(p).toFixed(2), +FT.x(p).toFixed(2), +FT.z(p).toFixed(2)]))); }
    if (process.env.OFF && open.length) { const src = new Map(); const tag = (arr, name) => arr.forEach((t) => { for (let k = 0; k < 3; k++) { const e = keyE(P2(t[k]), P2(t[(k + 1) % 3])); if (open.includes(e)) src.set(e, name + (t[k].t !== undefined ? 't' : 'n') + (t[(k + 1) % 3].t !== undefined ? 't' : 'n')); } });
      tag(keptTris.map((t) => t.map((v) => ({ t: v }))), 'kept'); tag(outTris, 'out'); tag(BTr, 'body'); console.log(body, 'crack sources', JSON.stringify([...src.values()].reduce((m, v) => (m[v] = (m[v] || 0) + 1, m), {}))); }
    if (process.env.OFF && open.length) console.log(body, 'cracks at', JSON.stringify(open.slice(0, 40).map((e) => { const p = e.split('|')[0].split(',').map(Number).map((x) => x / 1e4); return [+FT.u(p).toFixed(2), +FT.x(p).toFixed(2), +FT.z(p).toFixed(2)]; })));
    // (creases: Dave, 3 Dec, "look for sharp linear edges in regions of the head that should be smooth":
    // edges whose two triangles meet at more than 35 degrees, away from the eyes, nose, mouth and ears)
    const tE = new Map(); for (const t of all) { const q = t.map(posOf), n0 = cross(sub(q[1], q[0]), sub(q[2], q[0])); if (len(n0) < 1e-9) continue; { const e = Math.max(len(sub(q[1], q[0])), len(sub(q[2], q[1])), len(sub(q[0], q[2]))); if (len(n0) / e < 0.001) continue; } const n = norm(n0), kind = t.every((r) => r.t !== undefined) ? 'K' : t.every((r) => r.n !== undefined && r.n < nD) ? 'D' : 'Z'; for (let k = 0; k < 3; k++) { const e = keyE(keyOf(q[k]), keyOf(q[(k + 1) % 3])); (tE.get(e) || tE.set(e, []).get(e)).push([n, q[k], q[(k + 1) % 3], kind]); } }
    // (only creases the clone made: not in the figure as it came, nor in the donor where its part came from)
    const creaseSet = (tris, P) => { const m = new Map(), K3 = (v) => keyOf([P[3 * v], P[3 * v + 1], P[3 * v + 2]]); for (const t of tris) { const q = t.map((v) => [P[3 * v], P[3 * v + 1], P[3 * v + 2]]), n = norm(cross(sub(q[1], q[0]), sub(q[2], q[0]))); for (let k = 0; k < 3; k++) { const e = keyE(K3(t[k]), K3(t[(k + 1) % 3])); (m.get(e) || m.set(e, []).get(e)).push(n); } }
      const o = new Set(); for (const [e, l] of m) if (l.length === 2 && dot(l[0], l[1]) < Math.cos(30 * Math.PI / 180)) o.add(e); return o; };
    const creT = creaseSet(trisT, PT), creD = creaseSet(allD, PD), srcKey = new Map(); newSrc.forEach((v, i) => srcKey.set(keyOf(newPos[i]), keyOf([PD[3 * v], PD[3 * v + 1], PD[3 * v + 2]])));
    const creases = [];
    for (const [e, l] of tE) { if (l.length !== 2) continue; const c = dot(l[0][0], l[1][0]); if (c > Math.cos(35 * Math.PI / 180) || c < -0.9999) continue;   // (exactly back to back: a two-sided corner's pair)
      if (creT.has(e)) continue; { const [k1, k2] = e.split('|'), d1 = srcKey.get(k1), d2 = srcKey.get(k2); if (d1 && d2 && creD.has(keyE(d1, d2))) continue; }
      const m = [0, 1, 2].map((k) => (l[0][1][k] + l[0][2][k]) / 2), u = FT.u(m), x = Math.abs(FT.x(m)), z = FT.z(m);
      if ((z > -0.7 && x < 0.62 && u > -3.0 && u < 0.6) || (x > 0.75 && z < -0.6 && z > -1.9 && u > -3.0 && u < 0.8)) continue;   // (the face's features; the ears)
      creases.push([Math.round(Math.acos(Math.max(-1, Math.min(1, c))) * 180 / Math.PI), u, x, z, l[0][3] + l[1][3]]); }
    out.bodies[body].creases = creases.length;
    if (process.env.DBG && creases.length) console.log('  creases', creases.sort((a, b) => b[0] - a[0]).slice(0, 10).map(([a, u, x, z, kk]) => `${kk} ${a}deg u ${u.toFixed(2)} x ${x.toFixed(2)} z ${z.toFixed(2)}`).join('; '));
    if (process.env.DBG && open.length) console.log('  cracks', open.slice(0, 8).map((e) => e.split('|')[0].split(',').map((x) => +x / 1e4)).map((p) => `u ${FT.u(p).toFixed(2)} x ${FT.x(p).toFixed(2)} z ${FT.z(p).toFixed(2)}`).join('; '));
  }
  const o = out.bodies[body];
  console.log(`${body} <- ${dName}: fit ${o.fitMm}/${o.donorFitMm} mm; ${removed.length} triangles dropped, ${newPos.length} donor vertices, ${outTris.length} triangles; loops figure ${tLoops.map((l) => l.kind + ':' + l.ids.length).join(' ')} donor ${dLoops.map((l) => (l.neck ? 'neck:' : '') + l.ids.length).join(' ')}; stitched ${JSON.stringify(o.stitches)}; snap up to ${o.snapMm} mm; cracks ${o.cracks}; creases ${o.creases}; flips ${flipInfo}`);
}
writeFileSync(outPath, JSON.stringify(out));
