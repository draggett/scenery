// The hairless GNM head (data/gnm/gnm_head.bin, Apache 2.0) fitted to a Rocketbox head's face (its
// step A anchors), as a shared module for the bald-clone tools. Moved here from tools/bald-heads.mjs
// (3 Dec): a similarity alternated with the first 120 identity components, MAP with 1.5 mm landmark
// noise; rigid landmarks (skull-fixed) at full weight, the rest at 0.4.
import { existsSync, readFileSync } from 'node:fs';
import { anchorPoint } from '../js/head-anchors.js';

export const HEAD = new URL('../', import.meta.url).pathname;
/** A body's mesh file: here (tools/body_export.py) or next door. */
export const bodyFile = (body) => { const here = new URL(`../data/bodies/${body}.mesh.bin`, import.meta.url).pathname; return existsSync(here) ? here : HEAD + `data/bodies/${body}.mesh.bin`; };
const DTYPES = { float32: Float32Array, uint32: Uint32Array, int8: Int8Array, uint8: Uint8Array, uint16: Uint16Array, int32: Int32Array };
export const buf = (p) => { const b = readFileSync(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };

function decodeHead(b) {                                     // (from the head project, js/head-format.js)
  const u8 = new Uint8Array(b), dv = new DataView(b), n = dv.getUint32(8, true);
  const { meta, sections } = JSON.parse(new TextDecoder().decode(u8.subarray(12, 12 + n))), sec = {};
  for (const s of sections) { const C = DTYPES[s.dtype]; sec[s.name] = { shape: s.shape, data: new C(b, s.offset, s.byteLength / C.BYTES_PER_ELEMENT) }; }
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
export function similarity(A, B) {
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
export function nearestOnTri(p, t) {                         // closest point on triangle (Ericson)
  const { A: a, B: b, C: c } = t, sub = (u, v) => [u[0] - v[0], u[1] - v[1], u[2] - v[2]], dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a), d1 = dot(ab, ap), d2 = dot(ac, ap); if (d1 <= 0 && d2 <= 0) return a;
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp); if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2; if (vc <= 0 && d1 >= 0 && d3 <= 0) { const v = d1 / (d1 - d3); return [a[0] + v * ab[0], a[1] + v * ab[1], a[2] + v * ab[2]]; }
  const cp = sub(p, c), d5 = dot(ab, cp), d6 = dot(ac, cp); if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6; if (vb <= 0 && d2 >= 0 && d6 <= 0) { const w = d2 / (d2 - d6); return [a[0] + w * ac[0], a[1] + w * ac[1], a[2] + w * ac[2]]; }
  const va = d3 * d6 - d5 * d4; if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / ((d4 - d3) + (d5 - d6)); return [b[0] + w * (c[0] - b[0]), b[1] + w * (c[1] - b[1]), b[2] + w * (c[2] - b[2])]; }
  const den = 1 / (va + vb + vc), v = vb * den, w = vc * den; return [a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w];
}

/** GNM's data, its identity basis at the face landmarks and its outer skin triangles. */
export function loadGNM() {
  const gnm = decodeHead(buf(HEAD + 'data/gnm/gnm_head.bin')), corr = JSON.parse(readFileSync(HEAD + 'data/gnm/face-correspondence.json', 'utf8'));
  const GV = gnm.meta.numVertices, blk = gnm.meta.blocks.identity.find((b) => b.name === 'head'), K = Math.min(120, blk.count);
  const T0 = identityShape(gnm, []);
  const lmIdx = [...corr.landmarks.keys()].filter((r) => corr.vertices[r] != null);
  const basis = [];
  for (let k = 0; k < K; k++) { const beta = []; beta[blk.start + k] = 1; const S = identityShape(gnm, beta); basis.push(lmIdx.map((i) => { const v = corr.vertices[i]; return [S[3 * v] - T0[3 * v], S[3 * v + 1] - T0[3 * v + 1], S[3 * v + 2] - T0[3 * v + 2]]; })); }
  const skinG = gnm.meta.vertexGroupNames.indexOf('skin_exterior'), vg = gnm.sec.vertex_groups.data, gtri = gnm.sec.triangles.data;
  const skinTris = []; for (let t = 0; t < gtri.length; t += 3) if ([0, 1, 2].every((j) => vg[skinG * GV + gtri[t + j]] > 127)) skinTris.push(t);
  const rigid = new Set(corr.rigid.map((x, r) => (x ? r : -1)).filter((r) => r >= 0));
  return { gnm, corr, GV, blk, K, T0, lmIdx, basis, skinTris, gtri, rigid };
}

/**
 * GNM fitted to a mesh's face: { sim, fitMm, W (the fitted skin's vertices in the mesh's rest frame),
 * TR (skin triangles: A, B, C, n outward, v [GNM vertex ids]), closest(p) -> { q, i, d (signed, +
 * outside), bary } }.
 */
export function fitGNM(G, mesh, an, P = mesh.position) {
  const { gnm, corr, GV, blk, K, T0, lmIdx, basis, skinTris, gtri, rigid } = G;
  const use = lmIdx.map((r, j) => [corr.landmarks[r], j, r]).filter(([i]) => an[i] && (an[i][4] ?? 0) < 6);
  const Y = use.map(([i]) => anchorPoint(mesh, P, { t: an[i][0], u: an[i][1], v: an[i][2] }));
  const wt = use.map(([, , r]) => (rigid.has(r) ? 1 : 0.4));
  const c = new Float64Array(K); let sim = null;
  const gnmAt = (j) => { const v = corr.vertices[lmIdx[j]], p = [T0[3 * v], T0[3 * v + 1], T0[3 * v + 2]]; for (let k = 0; k < K; k++) if (c[k]) for (let a = 0; a < 3; a++) p[a] += c[k] * basis[k][j][a]; return p; };
  for (let it = 0; it < 12; it++) {
    sim = similarity(use.map(([, j]) => gnmAt(j)), Y);
    const AtA = new Float64Array(K * K), Atb = new Float64Array(K), lam = (0.0015 / sim.s) ** 2;
    use.forEach(([, j], q) => {
      const r = sim.inv(Y[q]), g = gnmAt(j), w = wt[q], res = [r[0] - g[0], r[1] - g[1], r[2] - g[2]];
      for (let a = 0; a < 3; a++) for (let k = 0; k < K; k++) { const bk = basis[k][j][a]; Atb[k] += w * bk * res[a]; for (let l = 0; l < K; l++) AtA[k * K + l] += w * bk * basis[l][j][a]; }
    });
    for (let k = 0; k < K; k++) { AtA[k * K + k] += lam; Atb[k] -= lam * c[k]; }
    const dc = solveSym(AtA, Atb, K); for (let k = 0; k < K; k++) c[k] = Math.max(-3, Math.min(3, c[k] + dc[k]));
  }
  sim = similarity(use.map(([, j]) => gnmAt(j)), Y);
  const fitMm = 1000 * Math.sqrt(use.reduce((s, [, j], q) => { const p = sim.apply(gnmAt(j)); return s + (p[0] - Y[q][0]) ** 2 + (p[1] - Y[q][1]) ** 2 + (p[2] - Y[q][2]) ** 2; }, 0) / use.length);
  const beta = []; for (let k = 0; k < K; k++) beta[blk.start + k] = c[k];
  const S = identityShape(gnm, beta), W = new Float64Array(3 * GV);
  for (let v = 0; v < GV; v++) { const p = sim.apply([S[3 * v], S[3 * v + 1], S[3 * v + 2]]); W[3 * v] = p[0]; W[3 * v + 1] = p[1]; W[3 * v + 2] = p[2]; }
  const at = (v) => [W[3 * v], W[3 * v + 1], W[3 * v + 2]];
  let TR = skinTris.map((t) => { const v = [gtri[t], gtri[t + 1], gtri[t + 2]], [A, B, C] = v.map(at);
    const e1 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], e2 = [C[0] - A[0], C[1] - A[1], C[2] - A[2]], n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], l = Math.hypot(...n) || 1;
    return { A, B, C, v, n: n.map((x) => x / l), cx: (A[0] + B[0] + C[0]) / 3, cy: (A[1] + B[1] + C[1]) / 3, cz: (A[2] + B[2] + C[2]) / 3 }; });
  const cen = [0, 1, 2].map((k) => TR.reduce((s, t) => s + [t.cx, t.cy, t.cz][k], 0) / TR.length);
  const outSign = TR.reduce((s, t) => s + Math.sign((t.cx - cen[0]) * t.n[0] + (t.cy - cen[1]) * t.n[1] + (t.cz - cen[2]) * t.n[2]), 0) >= 0 ? 1 : -1;
  TR = TR.map((t) => ({ ...t, n: t.n.map((x) => x * outSign) }));
  const Gs = 0.02, grid = new Map();
  TR.forEach((t, i) => { const k = `${Math.floor(t.cx / Gs)},${Math.floor(t.cy / Gs)},${Math.floor(t.cz / Gs)}`; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); });
  const closest = (p) => {
    let best = null, bd = Infinity; const gx = Math.floor(p[0] / Gs), gy = Math.floor(p[1] / Gs), gz = Math.floor(p[2] / Gs);
    for (let r = 1; r <= 6 && !best; r++) for (let x = gx - r; x <= gx + r; x++) for (let y = gy - r; y <= gy + r; y++) for (let z = gz - r; z <= gz + r; z++) for (const i of grid.get(`${x},${y},${z}`) || []) {
      const q = nearestOnTri(p, TR[i]), d = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); if (d < bd) { bd = d; best = { q, i }; }
    }
    if (!best) return null;
    const t = TR[best.i], s = (p[0] - best.q[0]) * t.n[0] + (p[1] - best.q[1]) * t.n[1] + (p[2] - best.q[2]) * t.n[2];
    // barycentric of q in the triangle
    const v0 = [t.B[0] - t.A[0], t.B[1] - t.A[1], t.B[2] - t.A[2]], v1 = [t.C[0] - t.A[0], t.C[1] - t.A[1], t.C[2] - t.A[2]], v2 = [best.q[0] - t.A[0], best.q[1] - t.A[1], best.q[2] - t.A[2]];
    const d00 = v0[0] * v0[0] + v0[1] * v0[1] + v0[2] * v0[2], d01 = v0[0] * v1[0] + v0[1] * v1[1] + v0[2] * v1[2], d11 = v1[0] * v1[0] + v1[1] * v1[1] + v1[2] * v1[2], d20 = v2[0] * v0[0] + v2[1] * v0[1] + v2[2] * v0[2], d21 = v2[0] * v1[0] + v2[1] * v1[1] + v2[2] * v1[2];
    const den = d00 * d11 - d01 * d01 || 1e-12, bv = (d11 * d20 - d01 * d21) / den, bw = (d00 * d21 - d01 * d20) / den;
    return { q: best.q, i: best.i, d: s >= 0 ? bd : -bd, bary: [1 - bv - bw, bv, bw] };
  };
  return { sim, fitMm, W, TR, closest };
}
