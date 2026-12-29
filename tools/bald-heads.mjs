// Bald heads for the Rocketbox bodies (PLAN.md stage H; Dave, 3 Dec: "her head integrates a mesh sculpted
// to her hair volume ... fit the hairless GNM head to her face, then use the GNM head as a guide for the
// reduced number of triangles for the Rocketbox head ... offline").
//
//   node tools/bald-heads.mjs            -> data/bald-heads.json
//
// For each body: GNM's head (data/gnm/gnm_head.bin, Google's GNM Head v3, Apache 2.0, read only)
// is fitted to the body's face: its landmark vertices (data/gnm/face-correspondence.json) onto the
// body's MediaPipe landmarks as exact surface points (data/head-anchors.json, step A), alternating a
// similarity transform and GNM's identity coefficients (40, in SD units, a ridge). The fitted GNM skin
// is hairless; every vertex of the body's head (the head material, welded) standing more than 3 mm
// outside it is moved onto it (1 mm out). Saved: per body the moved vertices and their offsets (rest
// frame, 0.1 mm), and the fit's error.
//
// decodeHead and identityShape are from the head project, js/head-format.js and ../head/js/texture-bake.js.

import { readFileSync, writeFileSync } from 'node:fs';
import { decodeMeshFile } from '../js/avatar.js';
import { graphOf } from '../js/head-warp.js';
import { anchorPoint } from '../js/head-anchors.js';
import { headFrame } from '../js/hair-colour.js';

const HEAD = new URL('../', import.meta.url).pathname;
const DTYPES = { float32: Float32Array, uint32: Uint32Array, int8: Int8Array, uint8: Uint8Array, uint16: Uint16Array, int32: Int32Array };
function decodeHead(buf) {                                   // (from the head project, js/head-format.js)
  const u8 = new Uint8Array(buf), dv = new DataView(buf), n = dv.getUint32(8, true);
  const { meta, sections } = JSON.parse(new TextDecoder().decode(u8.subarray(12, 12 + n))), sec = {};
  for (const s of sections) { const C = DTYPES[s.dtype]; sec[s.name] = { shape: s.shape, data: new C(buf, s.offset, s.byteLength / C.BYTES_PER_ELEMENT) }; }
  return { meta, sec };
}
function identityShape(head, beta) {                         // (from the head project, js/texture-bake.js)
  const { meta, sec } = head, S = Float64Array.from(sec.template.data);
  for (const b of meta.blocks.identity) {
    const vs = sec[`identity.${b.name}.verts`].data, B = sec[`identity.${b.name}.basis`].data, sc = sec[`identity.${b.name}.scale`].data, n = b.numVertices;
    for (let c = 0; c < b.count; c++) {
      const w = (beta[b.start + c] || 0) * sc[c]; if (!w) continue;
      for (let i = 0; i < n; i++) { const e = (c * n + i) * 3, v = 3 * vs[i]; S[v] += w * B[e]; S[v + 1] += w * B[e + 1]; S[v + 2] += w * B[e + 2]; }
    }
  }
  return S;
}
const buf = (p) => { const b = readFileSync(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };

// ---- small linear algebra
function solveSym(A, b, n) {                                 // Cholesky
  const L = new Float64Array(n * n);
  for (let i = 0; i < n; i++) for (let j = 0; j <= i; j++) {
    let s = A[i * n + j]; for (let k = 0; k < j; k++) s -= L[i * n + k] * L[j * n + k];
    L[i * n + j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / L[j * n + j];
  }
  const y = new Float64Array(n); for (let i = 0; i < n; i++) { let s = b[i]; for (let k = 0; k < i; k++) s -= L[i * n + k] * y[k]; y[i] = s / L[i * n + i]; }
  const x = new Float64Array(n); for (let i = n - 1; i >= 0; i--) { let s = y[i]; for (let k = i + 1; k < n; k++) s -= L[k * n + i] * x[k]; x[i] = s / L[i * n + i]; }
  return x;
}
/** Similarity (s, R, t) taking points A onto B (Horn's quaternion). */
function similarity(A, B) {
  const n = A.length, ma = [0, 1, 2].map((c) => A.reduce((s, p) => s + p[c], 0) / n), mb = [0, 1, 2].map((c) => B.reduce((s, p) => s + p[c], 0) / n);
  const S = new Float64Array(9); let va = 0;
  for (let i = 0; i < n; i++) { const a = [0, 1, 2].map((c) => A[i][c] - ma[c]), b = [0, 1, 2].map((c) => B[i][c] - mb[c]); for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) S[r * 3 + c] += a[r] * b[c]; va += a[0] ** 2 + a[1] ** 2 + a[2] ** 2; }
  const [Sxx, Sxy, Sxz, Syx, Syy, Syz, Szx, Szy, Szz] = S;
  const N = [Sxx + Syy + Szz, Syz - Szy, Szx - Sxz, Sxy - Syx, Syz - Szy, Sxx - Syy - Szz, Sxy + Syx, Szx + Sxz, Szx - Sxz, Sxy + Syx, -Sxx + Syy - Szz, Syz + Szy, Sxy - Syx, Szx + Sxz, Syz + Szy, -Sxx - Syy + Szz];
  const sh = N.reduce((s, x) => s + Math.abs(x), 0) + 1e-12; let q = [1, 0, 0, 0];
  for (let it = 0; it < 200; it++) { const nq = [0, 1, 2, 3].map((r) => N.slice(r * 4, r * 4 + 4).reduce((s, x, c) => s + x * q[c], 0) + sh * q[r]), l = Math.hypot(...nq); q = nq.map((x) => x / l); }
  const [w, x, y, z] = q;
  const R = [1 - 2 * (y * y + z * z), 2 * (x * y - w * z), 2 * (x * z + w * y), 2 * (x * y + w * z), 1 - 2 * (x * x + z * z), 2 * (y * z - w * x), 2 * (x * z - w * y), 2 * (y * z + w * x), 1 - 2 * (x * x + y * y)];
  let tr = 0; for (let i = 0; i < n; i++) { const a = [0, 1, 2].map((c) => A[i][c] - ma[c]), b = [0, 1, 2].map((c) => B[i][c] - mb[c]); tr += (R[0] * a[0] + R[1] * a[1] + R[2] * a[2]) * b[0] + (R[3] * a[0] + R[4] * a[1] + R[5] * a[2]) * b[1] + (R[6] * a[0] + R[7] * a[1] + R[8] * a[2]) * b[2]; }
  const s = tr / va, t = [0, 1, 2].map((k) => mb[k] - s * (R[k * 3] * ma[0] + R[k * 3 + 1] * ma[1] + R[k * 3 + 2] * ma[2]));
  return { s, R, t, apply: (p) => [0, 1, 2].map((k) => s * (R[k * 3] * p[0] + R[k * 3 + 1] * p[1] + R[k * 3 + 2] * p[2]) + t[k]), inv: (p) => { const d = [p[0] - t[0], p[1] - t[1], p[2] - t[2]]; return [0, 1, 2].map((k) => (R[k] * d[0] + R[3 + k] * d[1] + R[6 + k] * d[2]) / s); } };
}

// ---- GNM
const gnm = decodeHead(buf(HEAD + 'data/gnm/gnm_head.bin')), corr = JSON.parse(readFileSync(HEAD + 'data/gnm/face-correspondence.json', 'utf8'));
const GV = gnm.meta.numVertices, blk = gnm.meta.blocks.identity.find((b) => b.name === 'head'), K = Math.min(120, blk.count);
const T0 = identityShape(gnm, []);
// each component's displacement (for the landmark vertices only)
// rows of the correspondence: MediaPipe landmark corr.landmarks[r] lies at GNM vertex corr.vertices[r]
const lmIdx = [...corr.landmarks.keys()].filter((r) => corr.vertices[r] != null);
const basis = [];
for (let k = 0; k < K; k++) { const beta = []; beta[blk.start + k] = 1; const S = identityShape(gnm, beta); basis.push(lmIdx.map((i) => { const v = corr.vertices[i]; return [S[3 * v] - T0[3 * v], S[3 * v + 1] - T0[3 * v + 1], S[3 * v + 2] - T0[3 * v + 2]]; })); }
const skinG = gnm.meta.vertexGroupNames.indexOf('skin_exterior'), vg = gnm.sec.vertex_groups.data, gtri = gnm.sec.triangles.data;
const skinTris = []; for (let t = 0; t < gtri.length; t += 3) if ([0, 1, 2].every((j) => vg[skinG * GV + gtri[t + j]] > 127)) skinTris.push(t);

// ---- per body
const NAPE = -3.0;                                          // (head frame u: below it, the neck)
const PAINT = JSON.parse(readFileSync(new URL('../data/hair-paint.json', import.meta.url), 'utf8')).bodies;
const anchors = JSON.parse(readFileSync(new URL('../data/head-anchors.json', import.meta.url), 'utf8')).bodies;
const out = { about: 'Bald heads (tools/bald-heads.mjs): per body, the head material triangles of the hair region to drop (removed: offsets within the material) and a new scalp over the hairless GNM head fitted to the face: pos (x 1e5, rest frame), nrm (octahedral 2 x snorm16), uv (one neck texel), bone (head), tris (indices into the new vertices)', bodies: {} };
// the rigid landmarks (skull-fixed: not lips, eyes, jaw) carry the fit; all face landmarks, half weight, guide the shape
const rigid = new Set(corr.rigid.map((x, r) => (x ? r : -1)).filter((r) => r >= 0));   // rows
for (const body of Object.keys(anchors)) {
  const mesh = decodeMeshFile(buf(HEAD + `data/bodies/${body}.mesh.bin`)), P = mesh.position, an = anchors[body].anchors;
  const use = lmIdx.map((r, j) => [corr.landmarks[r], j, r]).filter(([i]) => an[i] && (an[i][4] ?? 0) < 6);
  const Y = use.map(([i]) => anchorPoint(mesh, P, { t: an[i][0], u: an[i][1], v: an[i][2] }));
  const wt = use.map(([, , r]) => (rigid.has(r) ? 1 : 0.4));
  let c = new Float64Array(K), sim = null;
  const gnmAt = (j) => { const v = corr.vertices[lmIdx[j]], p = [T0[3 * v], T0[3 * v + 1], T0[3 * v + 2]]; for (let k = 0; k < K; k++) if (c[k]) for (let a = 0; a < 3; a++) p[a] += c[k] * basis[k][j][a]; return p; };
  for (let it = 0; it < 12; it++) {
    sim = similarity(use.map(([, j]) => gnmAt(j)), Y);
    // identity: residual in GNM's frame, weighted ridge (sigma 2 mm against SD-unit coefficients)
    const AtA = new Float64Array(K * K), Atb = new Float64Array(K), lam = (0.0015 / sim.s) ** 2;   // MAP: coefficients ~ N(0, 1), landmark noise 1.5 mm
    use.forEach(([, j], q) => {
      const r = sim.inv(Y[q]), g = gnmAt(j), w = wt[q];
      const res = [r[0] - g[0], r[1] - g[1], r[2] - g[2]];
      for (let a = 0; a < 3; a++) for (let k = 0; k < K; k++) { const bk = basis[k][j][a]; Atb[k] += w * bk * (res[a] + 0); for (let l = 0; l < K; l++) AtA[k * K + l] += w * bk * basis[l][j][a]; }
    });
    // solve for the change in c (the residual already has the current c in it)
    for (let k = 0; k < K; k++) { AtA[k * K + k] += lam; Atb[k] -= lam * c[k]; }
    const dc = solveSym(AtA, Atb, K); for (let k = 0; k < K; k++) c[k] = Math.max(-3, Math.min(3, c[k] + dc[k]));
  }
  sim = similarity(use.map(([, j]) => gnmAt(j)), Y);
  const fit = Math.sqrt(use.reduce((s, [, j], q) => { const p = sim.apply(gnmAt(j)); return s + (p[0] - Y[q][0]) ** 2 + (p[1] - Y[q][1]) ** 2 + (p[2] - Y[q][2]) ** 2; }, 0) / use.length);
  // the fitted GNM skin in the body's rest frame
  const beta = []; for (let k = 0; k < K; k++) beta[blk.start + k] = c[k];
  const S = identityShape(gnm, beta), W = new Float64Array(3 * GV);
  for (let v = 0; v < GV; v++) { const p = sim.apply([S[3 * v], S[3 * v + 1], S[3 * v + 2]]); W[3 * v] = p[0]; W[3 * v + 1] = p[1]; W[3 * v + 2] = p[2]; }
  // triangles with normals, a coarse grid for nearest-point queries
  const TR = skinTris.map((t) => { const a = gtri[t], b = gtri[t + 1], d = gtri[t + 2], A = [W[3 * a], W[3 * a + 1], W[3 * a + 2]], B = [W[3 * b], W[3 * b + 1], W[3 * b + 2]], C = [W[3 * d], W[3 * d + 1], W[3 * d + 2]];
    const e1 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], e2 = [C[0] - A[0], C[1] - A[1], C[2] - A[2]], n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], l = Math.hypot(...n) || 1;
    return { A, B, C, n: n.map((x) => x / l), cx: (A[0] + B[0] + C[0]) / 3, cy: (A[1] + B[1] + C[1]) / 3, cz: (A[2] + B[2] + C[2]) / 3 }; });
  // GNM's normals point out of its head (its triangle order); check with the centroid
  const cen = [0, 1, 2].map((k) => TR.reduce((s, t) => s + [t.cx, t.cy, t.cz][k], 0) / TR.length);
  const outSign = TR.reduce((s, t) => s + Math.sign((t.cx - cen[0]) * t.n[0] + (t.cy - cen[1]) * t.n[1] + (t.cz - cen[2]) * t.n[2]), 0) >= 0 ? 1 : -1;
  const G = 0.02, grid = new Map(), key = (x, y, z) => `${Math.floor(x / G)},${Math.floor(y / G)},${Math.floor(z / G)}`;
  TR.forEach((t, i) => { const k = key(t.cx, t.cy, t.cz); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); });
  const closest = (p) => {                                   // nearest point on the skin, and the signed distance (+ outside)
    let best = null, bd = Infinity; const gx = Math.floor(p[0] / G), gy = Math.floor(p[1] / G), gz = Math.floor(p[2] / G);
    for (let r = 1; r <= 4 && !best; r++) for (let x = gx - r; x <= gx + r; x++) for (let y = gy - r; y <= gy + r; y++) for (let z = gz - r; z <= gz + r; z++) for (const i of grid.get(`${x},${y},${z}`) || []) {
      const q = nearestOnTri(p, TR[i]), d = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); if (d < bd) { bd = d; best = { q, i }; }
    }
    if (!best) return null;
    const t = TR[best.i], s = ((p[0] - best.q[0]) * t.n[0] + (p[1] - best.q[1]) * t.n[1] + (p[2] - best.q[2]) * t.n[2]) * outSign;
    return { q: best.q, n: t.n.map((x) => x * outSign), d: s >= 0 ? bd : -bd };
  };
  const g = graphOf(mesh), vOf = new Int32Array(g.N).fill(-1);
  for (let v = 0; v < mesh.V; v++) { const n = g.nodeOf[v]; if (n >= 0 && vOf[n] < 0) vOf[n] = v; }
  // ids for the head material's vertices: the graph's welded nodes, and further ids (welded by position)
  // for vertices the graph leaves out (some lie on the hole's edge)
  const extra = new Map(), xv = [];
  const idOf = (v) => { const k = `${Math.round(P[3 * v] * 1e5)},${Math.round(P[3 * v + 1] * 1e5)},${Math.round(P[3 * v + 2] * 1e5)}`; if (!extra.has(k)) { extra.set(k, xv.length); xv.push(v); } return extra.get(k); };
  const press = new Map();                                    // welded id -> displacement (the neck's hair pressed on)
  const F = headFrame(mesh, an, P), atX = (n) => { const v = xv[n], d = press.get(n); return d ? [P[3 * v] + d[0], P[3 * v + 1] + d[1], P[3 * v + 2] + d[2]] : [P[3 * v], P[3 * v + 1], P[3 * v + 2]]; }, at = (n) => { const v = vOf[n]; return [P[3 * v], P[3 * v + 1], P[3 * v + 2]]; };
  // ---- the hair region to rebuild: not the face's core (eyes, nose, mouth, cheeks, to mid-forehead),
  // not the ears (unless something stands well off them), and either in the cap (above the forehead's
  // hairline, the back of the head down to the nape, the sides above the ears) or standing more than
  // 4 mm outside the fitted hairless skin (hair down the sides of the face)
  const faceCore = (p) => { const u = F.u(p), x = Math.abs(F.x(p)), z = F.z(p); return z > -0.6 && x < 0.78 && u < 1.0 - Math.max(0, x - 0.5) * 2.2; };   // (lower at the temples: the hairline's corners, where the kept skin had left a dent)
  const isEar = (p) => { const u = F.u(p), x = Math.abs(F.x(p)), z = F.z(p); return x > 0.84 && u > -2.6 && u < 0.4 && z < -0.9; };
  const cap = (p) => { const u = F.u(p), x = Math.abs(F.x(p)), z = F.z(p); return u > 1.5 || (z < -1.1 && u > NAPE) || (x > 0.72 && u > 0.1 && z < -0.55) || !faceCore(p) && x > 0.55 && u > 0.3; };
  const hm = mesh.materials.findIndex((mt) => /head/i.test(mt.name) && !(mt.flags & 2)), HM = mesh.materials[hm];
  // ---- the texture's say (Dave, 3 Dec: "use the texture plus shape to pick the hair"): each vertex's
  // paint, its distance from the face's own skin colour (data/hair-paint.json, made in the page by
  // js/hair-colour.js from the same textures); the bar from the cheeks' own spread
  const rgb = PAINT[body] || [];
  const headVerts = new Set(); for (let t = HM.first; t < HM.first + HM.count; t += 3) for (let k = 0; k < 3; k++) headVerts.add(mesh.index[t + k]);
  const feat = (c) => { const s2 = c[0] + c[1] + c[2] + 1e-6; return [c[0] / s2, c[1] / s2, s2 / 765]; };
  const cheeks = [], crown = [];
  for (const v of headVerts) { if (!rgb[v]) continue; const p = [P[3 * v], P[3 * v + 1], P[3 * v + 2]], u = F.u(p), x = Math.abs(F.x(p)), z = F.z(p); if (z > -0.5 && x > 0.25 && x < 0.6 && u > -2.4 && u < -1.0) cheeks.push(feat(rgb[v])); if (u > 2) crown.push(feat(rgb[v])); }
  const md = (a, k) => { const b = a.map((q) => q[k]).sort((x, y) => x - y); return b[b.length >> 1]; };
  const sk = [0, 1, 2].map((k) => md(cheeks, k));
  const paint = []; for (const v of headVerts) if (rgb[v]) { const f = feat(rgb[v]); paint[v] = Math.hypot((f[0] - sk[0]) * 10, (f[1] - sk[1]) * 10, Math.log((f[2] + 0.02) / (sk[2] + 0.02)) * 1.0); }
  if (process.env.DBG) console.error(body, 'cheek', sk.map((x) => x.toFixed(3)).join(' '), 'crown', [0, 1, 2].map((k) => md(crown, k).toFixed(3)).join(' '));
  const cd = []; for (const v of headVerts) { if (!rgb[v]) continue; const p = [P[3 * v], P[3 * v + 1], P[3 * v + 2]], u = F.u(p), x = Math.abs(F.x(p)), z = F.z(p); if (z > -0.5 && x > 0.25 && x < 0.6 && u > -2.4 && u < -1.0) cd.push(paint[v]); }
  cd.sort((a, b) => a - b);
  const T = cheeks.length > 20 ? Math.max(0.6, cd[cd.length >> 1] * 2.5) : Infinity;   // (from the median: the sample's upper end has eyes and brows in it)
  const hd = new Map(); for (const v of headVerts) { if (!(paint[v] >= 0)) continue; const id = idOf(v), e = hd.get(id) || [0, 0]; e[0] += paint[v]; e[1]++; hd.set(id, e); }
  const texHair = (id) => { const e = hd.get(id); return e ? e[0] / e[1] > T : false; };
  for (const v of headVerts) { const id = idOf(v); if (!hd.has(id)) hd.set(id, [0, 0]); }
  // ---- which welded positions go: every vertex of the head material (also those the neck's bones
  // carry, which the warp's graph leaves out: hair hanging down the neck had stayed as a flap)
  const remX = new Uint8Array(xv.length + 16);
  // below the nape the hair hanging down the neck is the neck's own surface (nothing is modelled under
  // it): pressed onto the fitted head's neck rather than cut out (a cut down to the collar had left the
  // refill hanging in points; Dave, 3 Dec)
  let nTex = 0;
  for (const id of hd.keys()) {
    const v = xv[id], p = atX(id), h0 = closest(p), h = h0 && Math.abs(h0.d) < 0.03 ? h0 : null, out = h ? h.d : 0, n = g.nodeOf[v];
    if (n >= 0 && g.piece[n] !== g.skin && g.inner[n]) continue;          // (eyes, teeth, inner mouth)
    if (faceCore(p) && !(Math.abs(F.x(p)) > 0.6 && F.u(p) > -0.6 && out > 0.004)) continue;
    const th = texHair(id);
    if (isEar(p) && out < 0.008) continue;
    // shape alone (the cap, or well outside the skull), or painted hair standing off the skin
    // (painted hair where the GNM head does not reach, down the back of the neck: hair hanging there)
    if (F.u(p) < NAPE) {
      // (hanging well clear of the neck, or beyond the fitted head's reach: a ponytail, cut; Dave, 3 Dec:
      // "a strange block behind her head" on female_adult_01, the ponytail's solid core under its cards)
      if (!faceCore(p) && F.z(p) < -0.5 && (!h0 || h0.d > 0.02)) { remX[id] = 1; continue; }
      if (F.z(p) < -0.5 && h0 && h0.d > 0.002) { const t = Math.min(1, (h0.d - 0.002) / 0.004), k = (h0.d - 0.001) * t; press.set(id, h0.n.map((x) => -x * k)); }
      continue;
    }
    const beyond = !h && th && F.z(p) < -0.6;
    if (cap(p) || out > 0.004 || (th && out > 0.0015) || beyond) { remX[id] = 1; if (th && !cap(p) && out <= 0.004) nTex++; }
  }
  if (process.env.DBG) { const cs = [], ns = []; for (const id of hd.keys()) { const p = atX(id), e = hd.get(id), d = e[0] / e[1]; if (F.u(p) > 2) cs.push(d); else if (F.u(p) < -1 && F.u(p) > -3 && F.z(p) > -0.3 && Math.abs(F.x(p)) < 0.6) ns.push(d); } cs.sort((a, b) => a - b); ns.sort((a, b) => a - b); const q = (a, f) => (a[Math.floor(a.length * f)] || 0).toFixed(2); console.error(body, 'crown d', q(cs, 0.05), q(cs, 0.2), q(cs, 0.5), 'cheeks d', q(ns, 0.5), q(ns, 0.95), 'T', T.toFixed(2)); }
  if (process.env.DBG3 === body) {
    // connected pieces of the head material (welded), with how far out of the GNM head they stand
    const par = new Int32Array(xv.length).map((_, i) => i), f = (i) => { while (par[i] !== i) i = par[i] = par[par[i]]; return i; };
    for (let t = HM.first; t < HM.first + HM.count; t += 3) { const a = f(idOf(mesh.index[t])), b = f(idOf(mesh.index[t + 1])), c = f(idOf(mesh.index[t + 2])); par[b] = a; par[f(c)] = a; }
    const comp = new Map(); for (const id of hd.keys()) { const r = f(id); (comp.get(r) || comp.set(r, []).get(r)).push(id); }
    for (const [r, ids] of [...comp].sort((x, y) => y[1].length - x[1].length)) { const o = ids.map((id) => { const h0 = closest(atX(id)); return h0 ? h0.d * 1000 : 999; }).sort((a, b) => a - b); const p = atX(ids[0]); console.error('piece', ids.length, 'out mm p10/50/90', o[Math.floor(o.length * 0.1)].toFixed(0), o[o.length >> 1].toFixed(0), o[Math.floor(o.length * 0.9)].toFixed(0), 'removed', ids.filter((i) => remX[i]).length, 'pressed', ids.filter((i) => press.has(i)).length, 'u', F.u(p).toFixed(1), 'z', F.z(p).toFixed(1)); }
  }
  if (process.env.DBG2 === body) { const rows = []; for (const id of hd.keys()) { const p = atX(id), u = F.u(p), z = F.z(p), x = F.x(p); if (z < -0.8 && u < -1.5) { const h0 = closest(p), e = hd.get(id); rows.push([u.toFixed(1), z.toFixed(2), x.toFixed(2), h0 ? (h0.d * 1000).toFixed(1) : 'none', (e[1] ? e[0] / e[1] : -1).toFixed(2), remX[id], g.nodeOf[xv[id]] >= 0 ? 'g' : '-'].join(' ')); } } rows.sort(); console.error(rows.length, 'T', T.toFixed(2)); console.error(rows.filter((_, i) => i % 4 === 0).join('\n')); }
  if (process.env.DBG) console.error(body, 'skin T', T.toFixed(3), 'texture-only removals', nTex);
  const removed = [], keptHalf = [], remHalf = new Set(), hkey = (a, b) => a * 65536 + b;
  for (let t = HM.first; t < HM.first + HM.count; t += 3) {
    const ns = [0, 1, 2].map((k) => idOf(mesh.index[t + k])), gone = ns.some((id) => remX[id]);
    if (gone) removed.push(t - HM.first);
    if (ns[0] === ns[1] || ns[1] === ns[2] || ns[2] === ns[0]) continue;
    for (let k = 0; k < 3; k++) { const a = ns[k], b = ns[(k + 1) % 3]; if (gone) remHalf.add(hkey(a, b)); else keptHalf.push([a, b]); }
  }
  // ---- the hole's boundary: directed edges of kept triangles whose twin belongs to a removed triangle.
  // Each boundary vertex has as many edges in as out, so following unused edges always closes a loop,
  // also through a vertex the hole touches twice (an undirected walk had stopped there, leaving open
  // chains: business_female_01's hole came out as fragments, one filled inside out)
  const outE = new Map();
  for (const [a, b] of keptHalf) if (remHalf.has(hkey(b, a))) (outE.get(a) || outE.set(a, []).get(a)).push(b);
  const loops = [];
  if (process.env.DBG) { const inn = new Map(); let ne = 0; for (const [a, os] of outE) for (const b of os) { inn.set(b, (inn.get(b) || 0) + 1); ne++; } let bad = 0; for (const [a, os] of outE) if ((inn.get(a) || 0) !== os.length) bad++; for (const b of inn.keys()) if (!outE.has(b)) bad++; let unp = 0; for (const [a, b] of keptHalf) if (!remHalf.has(hkey(b, a))) { let tw = keptHalf.length; } console.error('edges', ne, 'unbalanced', bad, 'remHalf', remHalf.size, 'kept', keptHalf.length); }
  // where the hole meets an open edge of the mesh (a vertex with more edges out than in), the walk is a
  // path rather than a loop: walked first, from its start, and closed straight across
  const indeg = new Map(); for (const os of outE.values()) for (const b of os) indeg.set(b, (indeg.get(b) || 0) + 1);
  const starts = [...outE.keys()].sort((a, b) => (outE.get(b).length - (indeg.get(b) || 0)) - (outE.get(a).length - (indeg.get(a) || 0)));
  for (const s0 of starts) {
    while (outE.get(s0).length) {
      const loop = [s0]; let cur = outE.get(s0).pop();
      while (cur !== s0) { loop.push(cur); const o = outE.get(cur); if (!o || !o.length) break; cur = o.pop(); }
      if (loop.length > 2) loops.push(loop);
    }
  }
  loops.sort((x, y) => y.length - x.length);
  const remN = remX.reduce((s, x) => s + x, 0);
  // ---- fill each hole: a cap of new triangles over the fitted skull
  const e1 = anchorPoint(mesh, P, { t: an[234][0], u: an[234][1], v: an[234][2] }), e2 = anchorPoint(mesh, P, { t: an[454][0], u: an[454][1], v: an[454][2] });
  const fwv = (() => { const o = F.brow; return [0, 1, 2].map((k) => { const q = [o[0], o[1], o[2]]; q[k] += 1; return F.z(q) * F.iod; }); })();
  const centre = [0, 1, 2].map((k) => (e1[k] + e2[k]) / 2 - fwv[k] * 0.02 + F.up[k] * 0.015);
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const skullR = (dir) => {                                  // the fitted skin's nearest hit along dir from the centre (the
    // outermost had taken the far side of the neck for rays down its back: a curtain down to the collar)
    let best = Infinity;
    for (const t of TR) {
      const e1 = sub(t.B, t.A), e2 = sub(t.C, t.A), h = cross(dir, e2), a = dot(e1, h); if (Math.abs(a) < 1e-12) continue;
      const f = 1 / a, s = sub(centre, t.A), u = f * dot(s, h); if (u < 0 || u > 1) continue;
      const q = cross(s, e1), v = f * dot(dir, q); if (v < 0 || u + v > 1) continue;
      const tt = f * dot(e2, q); if (tt > 0.02 && tt < best) best = tt;
    }
    return best === Infinity ? 0 : best;
  };
  // the kept head's winding (outward normals): checked on its triangles against the centre
  let wsum = 0;
  for (let t = HM.first; t < HM.first + HM.count; t += 30) { const [a, b, c] = [0, 1, 2].map((k) => [P[3 * mesh.index[t + k]], P[3 * mesh.index[t + k] + 1], P[3 * mesh.index[t + k] + 2]]); wsum += Math.sign(dot(cross(sub(b, a), sub(c, a)), sub(a, centre))); }
  const outward = wsum >= 0;
  const newPos = [], newTris = [], dup = new Map(), report = [], keepN = new Map();
  const headBone = mesh.skeleton.bones.findIndex((bb) => / Head$/.test(bb.name));
  const fill = (loop, budget) => {
    const B3 = loop.map(atX), Bd = B3.map((p) => norm(sub(p, centre))), Br = B3.map((p) => Math.hypot(...sub(p, centre)));
    const pole = norm(Bd.reduce((s, d) => [s[0] + d[0], s[1] + d[1], s[2] + d[2]], [0, 0, 0]).map((x) => x));
    // the cap lies on the side of the loop away from the face: for the big loop, toward the crown and back
    const awayFromFace = norm(sub(norm(F.up), fwv.map((x) => x * 0.8)));
    const P0 = loop.length > 40 ? awayFromFace : pole;
    const ax = norm(cross(P0, Math.abs(P0[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0])), ay = cross(P0, ax);
    const to2 = (d) => { const a = Math.acos(Math.max(-1, Math.min(1, dot(d, P0)))), x = dot(d, ax), y = dot(d, ay), l = Math.hypot(x, y) || 1; return [a * x / l, a * y / l]; };
    const to3 = (q) => { const a = Math.hypot(q[0], q[1]); if (a < 1e-9) return P0; const c = Math.cos(a), s = Math.sin(a); return norm([0, 1, 2].map((k) => P0[k] * c + (ax[k] * q[0] + ay[k] * q[1]) / a * s)); };
    const poly = Bd.map(to2);
    let area = 0; for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; area += p[0] * q[1] - q[0] * p[1]; } area = Math.abs(area) / 2;
    const inside = (x, y) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; } return c; };
    const segD = (x, y) => { let d = Infinity; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [ax2, ay2] = poly[j], ex = poly[i][0] - ax2, ey = poly[i][1] - ay2, t = Math.max(0, Math.min(1, ((x - ax2) * ex + (y - ay2) * ey) / (ex * ex + ey * ey || 1))); d = Math.min(d, Math.hypot(x - ax2 - t * ex, y - ay2 - t * ey)); } return d; };
    if (process.env.DBG) { let wn = 0; for (let i = 0; i < poly.length; i++) { const p = poly[i], q = poly[(i + 1) % poly.length]; wn += Math.atan2(p[0] * q[1] - p[1] * q[0], p[0] * q[0] + p[1] * q[1]); } const rr = poly.map((p) => Math.hypot(...p)); console.error(loop.length, "area", area.toFixed(3), "wind", (wn / 2 / Math.PI).toFixed(2), "r", Math.min(...rr).toFixed(2), Math.max(...rr).toFixed(2), "dupes", loop.length - new Set(loop).size); }
    const nIn = Math.max(0, budget), h = Math.sqrt((2 * area) / (Math.sqrt(3) * Math.max(1, nIn)));
    // a hexagonal grid inside the loop, clear of it by most of a spacing
    let lo = [Infinity, Infinity], hi = [-Infinity, -Infinity]; for (const p of poly) { lo = [Math.min(lo[0], p[0]), Math.min(lo[1], p[1])]; hi = [Math.max(hi[0], p[0]), Math.max(hi[1], p[1])]; }
    const pts = poly.map((p) => p.slice()), interior = [];
    for (let j = 0, y = lo[1]; y <= hi[1]; y += h * Math.sqrt(3) / 2, j++) for (let x = lo[0] + (j % 2 ? h / 2 : 0); x <= hi[0]; x += h) if (inside(x, y) && segD(x, y) > 0.6 * h) { interior.push(pts.length); pts.push([x, y]); }
    // Delaunay (Bowyer-Watson), triangles kept inside the loop
    const segs = poly.map((_, i) => [i, (i + 1) % poly.length]);
    const small = loop.length < 40;                           // small holes: ear clipping, always closed, no new points inside
    if (small) pts.length = poly.length, interior.length = 0;
    const tris = small ? earClip(poly) : recover(pts, delaunay(pts), segs).filter(([a, b, c]) => { const cx = (pts[a][0] + pts[b][0] + pts[c][0]) / 3, cy = (pts[a][1] + pts[b][1] + pts[c][1]) / 3; return inside(cx, cy); });
    const have = new Set(); for (const [a, b, c] of tris) for (const [x, y] of [[a, b], [b, c], [c, a]]) have.add(x < y ? x * 65536 + y : y * 65536 + x);
    // a boundary edge still missing (where the flat map folds): a triangle to a vertex both ends share
    const nb = new Map(); const link = (x, y) => (nb.get(x) || nb.set(x, new Set()).get(x)).add(y);
    for (const [a, b, c] of tris) { link(a, b); link(b, a); link(b, c); link(c, b); link(c, a); link(a, c); }
    let missing = 0, patched = 0;
    for (let i = 0; i < loop.length; i++) {
      const a = i, b = (i + 1) % loop.length; if (have.has(a < b ? a * 65536 + b : b * 65536 + a)) continue;
      missing++;
      const common = [...(nb.get(a) || [])].filter((c) => nb.get(b)?.has(c));
      if (!common.length) continue;
      const ar = (c) => Math.abs((pts[b][0] - pts[a][0]) * (pts[c][1] - pts[a][1]) - (pts[b][1] - pts[a][1]) * (pts[c][0] - pts[a][0]));
      const c = common.sort((x, y) => ar(x) - ar(y))[0]; tris.push([a, b, c]); patched++;
    }
    // 3D: the skull's radius along each new point's direction, plus the boundary's own offset from it, fading inward
    const Boff = Bd.map((d, i) => Br[i] - skullR(d));
    const ids = pts.map((q, i) => {
      if (i < loop.length) {                                // a copy of the boundary vertex (its own UV for the cap)
        const n = loop[i]; if (!dup.has(n)) { dup.set(n, newPos.length); keepN.set(newPos.length, mesh.normal[xv[n]]); newPos.push(B3[i]); } return dup.get(n);
      }
      const d = to3(q); let wsum2 = 0, osum = 0, dmin = Infinity;
      for (let k = 0; k < poly.length; k++) { const dd = Math.hypot(q[0] - poly[k][0], q[1] - poly[k][1]); dmin = Math.min(dmin, dd); const w = 1 / (dd * dd + 1e-6); wsum2 += w; osum += w * Boff[k]; }
      // (where the ray misses the GNM head, below its neck: the hole's own edge, by distance)
      const sR = skullR(d); let r;
      if (sR > 0) r = sR + (osum / wsum2) * Math.exp(-((dmin / 0.18) ** 2));
      else { let a2 = 0, w2 = 0; for (let k = 0; k < poly.length; k++) { const dd = Math.hypot(q[0] - poly[k][0], q[1] - poly[k][1]), w = 1 / (dd * dd + 1e-6); a2 += w * Br[k]; w2 += w; } r = a2 / w2; }
      newPos.push([0, 1, 2].map((k) => centre[k] + d[k] * r)); return newPos.length - 1;
    });
    // one orientation for the whole patch: the flat layout keeps orientation, so each triangle is first
    // put in the same 2D winding, then all are flipped together if most face inward (thin triangles had
    // been flipped one by one: a dark line of reversed normals down the back of the head)
    const ccw = tris.map(([a, b, c]) => ((pts[b][0] - pts[a][0]) * (pts[c][1] - pts[a][1]) - (pts[c][0] - pts[a][0]) * (pts[b][1] - pts[a][1]) >= 0 ? [a, b, c] : [a, c, b]));
    let vote = 0;
    for (const [a, b, c] of ccw) { const A = newPos[ids[a]], Bp = newPos[ids[b]], C = newPos[ids[c]]; vote += Math.sign(dot(cross(sub(Bp, A), sub(C, A)), sub(A, centre))); }
    const flip = (vote >= 0) !== outward;
    for (const [a, b, c] of ccw) newTris.push(flip ? [ids[a], ids[c], ids[b]] : [ids[a], ids[b], ids[c]]);
    report.push({ loop: loop.length, interior: interior.length, tris: tris.length, missingEdges: missing, patched });
  };
  if (loops.length) fill(loops[0], remN - loops[0].length);
  for (const L of loops.slice(1)) if (L.length >= 3) fill(L, Math.round(L.length / 2));
  // vertex normals of the new vertices (from the new triangles), packed as the mesh's (octahedral, 2 x snorm16)
  // (from the cap's own triangles, now one orientation; the boundary's copies keep the kept vertex's
  // normal, so the shading runs on across the seam: radial normals there had left an edge at the temples)
  const nn = newPos.map(() => [0, 0, 0]);
  for (const [a, b, c] of newTris) { const n = cross(sub(newPos[b], newPos[a]), sub(newPos[c], newPos[a])); for (const v of [a, b, c]) for (let k = 0; k < 3; k++) nn[v][k] += n[k]; }
  if (!outward) for (const n of nn) for (let k = 0; k < 3; k++) n[k] = -n[k];
  for (let i = 0; i < nn.length; i++) { const n = nn[i]; if (dot(n, sub(newPos[i], centre)) < 0 || !Math.hypot(...n)) nn[i] = sub(newPos[i], centre); }
  // the kept vertices along the seam (all copies at each position): their triangles are painted as the cap
  const moved = []; for (const v of headVerts) { const d = press.get(idOf(v)); if (d) moved.push(v, ...d.map((x) => Math.round(x * 1e5))); }
  const loopIds = new Set(loops.flat()), seam = [];
  for (let t = HM.first; t < HM.first + HM.count; t += 3) for (let k = 0; k < 3; k++) { const v = mesh.index[t + k]; if (loopIds.has(idOf(v)) && !seam.includes(v)) seam.push(v); }
  const oct = (n) => { let [x, y, z] = norm(n); const l1 = Math.abs(x) + Math.abs(y) + Math.abs(z); x /= l1; y /= l1; z /= l1; if (z < 0) { const ox = x, oy = y; x = (1 - Math.abs(oy)) * (ox >= 0 ? 1 : -1); y = (1 - Math.abs(ox)) * (oy >= 0 ? 1 : -1); } const q = (t) => (Math.round(Math.max(-1, Math.min(1, t)) * 32767) & 0xffff) >>> 0; return (q(x) | (q(y) << 16)) >>> 0; };
  // the UV for the cap: a plain-skin texel of the neck (front, below the jaw)
  let uv = [0.5, 0.9], bestU = Infinity;
  for (let n = 0; n < g.N; n++) { if (g.piece[n] !== g.skin) continue; const p = at(n), u = F.u(p), z = F.z(p); if (z > -0.5 && u < -3.6 && u > -4.6 && Math.abs(F.x(p)) < 0.3) { const d = Math.abs(u + 4.1); const v = vOf[n], uu = mesh.uv[2 * v], vv = mesh.uv[2 * v + 1]; if (d < bestU && uu > 0.06 && uu < 0.94 && vv > 0.06 && vv < 0.94) { bestU = d; uv = [uu, vv]; } } }   // (the texel clear of the texture's edges)
  out.bodies[body] = {
    fitMm: +(fit * 1000).toFixed(2), scale: +sim.s.toFixed(4), removedVertices: remN, newVertices: newPos.length, loops: report,
    removed,                                                 // head-material triangles (offsets in it) to drop
    pos: newPos.flatMap((p) => p.map((x) => Math.round(x * 1e5))), nrm: nn.map((n, i) => (keepN.has(i) ? keepN.get(i) : oct(n))), uv, bone: headBone, tris: newTris.flat(), seam, moved,
  };
  console.log(`${body}: fit ${(fit * 1000).toFixed(2)} mm, scale ${sim.s.toFixed(3)}; hair region ${remN} vertices, ${removed.length} triangles removed; scalp ${newPos.length} new vertices, ${newTris.length} triangles; loops ${JSON.stringify(report)}`);
}
writeFileSync(new URL('../data/bald-heads.json', import.meta.url), JSON.stringify(out));

function nearestOnTri(p, t) {                                // closest point on triangle (Ericson)
  const { A: a, B: b, C: c } = t, sub = (u, v) => [u[0] - v[0], u[1] - v[1], u[2] - v[2]], dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a), d1 = dot(ab, ap), d2 = dot(ac, ap); if (d1 <= 0 && d2 <= 0) return a;
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp); if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2; if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return [a[0] + v * ab[0], a[1] + v * ab[1], a[2] + v * ab[2]]; }
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp); if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6; if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return [a[0] + w * ac[0], a[1] + w * ac[1], a[2] + w * ac[2]]; }
  const va = d3 * d6 - d5 * d4; if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); return [b[0] + w * (c[0] - b[0]), b[1] + w * (c[1] - b[1]), b[2] + w * (c[2] - b[2])]; }
  const den = 1 / (va + vb + vc), v = vb * den, w = vc * den; return [a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w];
}

/** Delaunay triangulation (Bowyer-Watson) of 2D points: [[a, b, c]]. */
function delaunay(pts) {
  let lo = [Infinity, Infinity], hi = [-Infinity, -Infinity]; for (const p of pts) { lo = [Math.min(lo[0], p[0]), Math.min(lo[1], p[1])]; hi = [Math.max(hi[0], p[0]), Math.max(hi[1], p[1])]; }
  const d = Math.max(hi[0] - lo[0], hi[1] - lo[1]) * 20, cx = (lo[0] + hi[0]) / 2, cy = (lo[1] + hi[1]) / 2, n = pts.length;
  const P = pts.concat([[cx - d, cy - d], [cx + d, cy - d], [cx, cy + d]]);
  const circ = (a, b, c) => { const [ax, ay] = P[a], [bx, by] = P[b], [qx, qy] = P[c], D = 2 * (ax * (by - qy) + bx * (qy - ay) + qx * (ay - by)); const ux = ((ax * ax + ay * ay) * (by - qy) + (bx * bx + by * by) * (qy - ay) + (qx * qx + qy * qy) * (ay - by)) / D, uy = ((ax * ax + ay * ay) * (qx - bx) + (bx * bx + by * by) * (ax - qx) + (qx * qx + qy * qy) * (bx - ax)) / D; return [ux, uy, (ax - ux) ** 2 + (ay - uy) ** 2]; };
  let tris = [[n, n + 1, n + 2, ...circ(n, n + 1, n + 2)]];
  for (let i = 0; i < n; i++) {
    const [x, y] = P[i], bad = [], keep = [];
    for (const t of tris) ((x - t[3]) ** 2 + (y - t[4]) ** 2 < t[5] ? bad : keep).push(t);
    const edges = new Map();
    for (const t of bad) for (const [a, b] of [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]]) { const k = a < b ? `${a},${b}` : `${b},${a}`; edges.set(k, edges.has(k) ? null : [a, b]); }
    tris = keep;
    for (const e of edges.values()) if (e) tris.push([e[0], e[1], i, ...circ(e[0], e[1], i)]);
  }
  return tris.filter((t) => t[0] < n && t[1] < n && t[2] < n).map((t) => [t[0], t[1], t[2]]);
}

// boundary edges into a Delaunay triangulation by flipping the edges that cross them (Sloan)
function recover(pts, tris, segs) {
  const orient = (a, b, c) => (pts[b][0] - pts[a][0]) * (pts[c][1] - pts[a][1]) - (pts[b][1] - pts[a][1]) * (pts[c][0] - pts[a][0]);
  const crosses = (a, b, p, q) => p !== a && p !== b && q !== a && q !== b && orient(a, b, p) * orient(a, b, q) < 0 && orient(p, q, a) * orient(p, q, b) < 0;
  const T = tris.map((t) => t.slice());
  const has = (a, b) => T.some((t) => t.includes(a) && t.includes(b));
  for (const [a, b] of segs) {
    for (let guard = 0; guard < 400 && !has(a, b); guard++) {
      let done = false;
      const edges = new Map();
      T.forEach((t, i) => { for (let k = 0; k < 3; k++) { const p = t[k], q = t[(k + 1) % 3], key = p < q ? `${p},${q}` : `${q},${p}`; (edges.get(key) || edges.set(key, []).get(key)).push(i); } });
      for (const [key, ts] of edges) {
        if (ts.length !== 2) continue;
        const [p, q] = key.split(',').map(Number); if (!crosses(a, b, p, q)) continue;
        const r = T[ts[0]].find((x) => x !== p && x !== q), s = T[ts[1]].find((x) => x !== p && x !== q);
        if (!(orient(r, s, p) * orient(r, s, q) < 0 && orient(p, q, r) * orient(p, q, s) < 0)) continue;   // not convex
        T[ts[0]] = [r, s, p]; T[ts[1]] = [s, r, q]; done = true; break;
      }
      if (!done) break;
    }
  }
  return T;
}

// a simple polygon into triangles (ear clipping); an ear that would hold another vertex is skipped
function earClip(poly) {
  const n = poly.length, idx = [...Array(n).keys()], out = [];
  let area = 0; for (let i = 0; i < n; i++) { const p = poly[i], q = poly[(i + 1) % n]; area += p[0] * q[1] - q[0] * p[1]; }
  const sgn = area >= 0 ? 1 : -1, cr = (a, b, c) => ((poly[b][0] - poly[a][0]) * (poly[c][1] - poly[a][1]) - (poly[b][1] - poly[a][1]) * (poly[c][0] - poly[a][0])) * sgn;
  const inTri = (p, a, b, c) => cr(a, b, p) > 0 && cr(b, c, p) > 0 && cr(c, a, p) > 0;
  let guard = 0;
  while (idx.length > 3 && guard++ < 10000) {
    let best = -1, bestQ = -Infinity;
    for (let i = 0; i < idx.length; i++) {
      const a = idx[(i + idx.length - 1) % idx.length], b = idx[i], c = idx[(i + 1) % idx.length];
      if (cr(a, b, c) <= 0) continue;
      if (idx.some((p) => p !== a && p !== b && p !== c && inTri(p, a, b, c))) continue;
      const q = cr(a, b, c) / (Math.hypot(poly[a][0] - poly[c][0], poly[a][1] - poly[c][1]) ** 2 + 1e-12);   // fattest ear first
      if (q > bestQ) { bestQ = q; best = i; }
    }
    if (best < 0) best = 0;                                  // (a folded outline: cut anyway, keeping it closed)
    const a = idx[(best + idx.length - 1) % idx.length], b = idx[best], c = idx[(best + 1) % idx.length];
    out.push([a, b, c]); idx.splice(best, 1);
  }
  if (idx.length === 3) out.push(idx.slice());
  return out;
}
