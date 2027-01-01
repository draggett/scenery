// The modern set, after the pattern of 1849 that everyone knows (Dave, 31 Dec: chess in the park's cafe, "only for modern chess"): boxwood and ebony, turned in code as the others are;
// the knight's head is a carved outline, thinned and rounded towards its edges. Sized for squares of 5 cm: a king of 8.5 cm.
//   stauntonMesh(type, side) -> Mesh (metres, its foot at y = 0, its front toward +z); stauntonHeight(type)
import { Mesh, hex } from '../props.js';
import { lathe } from './pieces.js';

const WOOD = { w: '#d8b67c', b: '#2b211c' }, TALL = { P: 0.045, N: 0.06, B: 0.066, R: 0.05, Q: 0.075, K: 0.085 };
export const stauntonHeight = (t) => TALL[t] ?? 0.05;
/** A curve through the points (Catmull-Rom), k steps between each two. */
const curve = (P, k = 4, round = false) => {
  const n = P.length, at = (i) => (round ? P[(i + n) % n] : P[Math.max(0, Math.min(n - 1, i))]), out = [];
  for (let i = 0; i < (round ? n : n - 1); i++) for (let j = 0; j < k; j++) { const t = j / k, [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)]; out.push(b.map((v, q) => v + 0.5 * t * (c[q] - a[q] + t * (2 * a[q] - 5 * v + 4 * c[q] - d[q] + t * (3 * (v - c[q]) + d[q] - a[q]))))); }
  if (!round) out.push(P[n - 1]); return out;
};
const ball = (r, y, from = -Math.PI / 2, n = 10) => Array.from({ length: n + 1 }, (_, i) => { const a = from + (Math.PI / 2 - from) * (i / n); return [Math.max(0, r * Math.cos(a)), y + r * Math.sin(a)]; });
/** The foot all of them stand on: a broad rim, a step and a swelling; r its radius. */
const foot = (r) => [[r, 0], [r, 0.0035], [r * 0.97, 0.005], [r * 0.9, 0.0056], [r * 0.9, 0.0066], [r * 0.86, 0.009], [r * 0.74, 0.0115], [r * 0.66, 0.0122], [r * 0.66, 0.0134]];
/** The stem, hollowed from the foot (radius a at y0) to b at y1, and the two rings of the collar over it (radius c). */
const stem = (a, y0, b, y1, c) => [...curve([[a, y0], [a * 0.72 + b * 0.28, y0 + (y1 - y0) * 0.25], [b * 1.04, y0 + (y1 - y0) * 0.65], [b, y1]], 4), [c, y1 + 0.0012], [c, y1 + 0.0024], [c * 0.72, y1 + 0.0032], [c * 0.78, y1 + 0.0042], [c * 0.6, y1 + 0.0052]];

// the knight's head from its side: [forward, up] (mm), round it once
const HEAD = [[-9.5, 14], [-11.5, 22], [-11.8, 32], [-9.6, 42], [-5.6, 50], [-1.6, 54.5], [0.4, 59.6], [2.6, 55.2], [5.4, 52], [9, 46.5], [13.6, 39.6], [15.2, 36], [14, 32.8], [11.2, 32], [8.2, 34.2], [4.2, 35], [3.2, 32], [6.4, 27], [9.2, 20.6], [9.6, 14]];
/** Triangles over a simple outline (ears cut off one by one). */
function cover(P) {
  const idx = P.map((_, i) => i), out = [], cr = (a, b, c) => (P[b][0] - P[a][0]) * (P[c][1] - P[a][1]) - (P[b][1] - P[a][1]) * (P[c][0] - P[a][0]);
  const area = P.reduce((s, p, i) => { const q = P[(i + 1) % P.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0); if (area < 0) idx.reverse();
  for (let guard = 0; idx.length > 3 && guard < 9999; guard++) {
    const n = idx.length; let cut = -1;
    for (let i = 0; i < n && cut < 0; i++) { const a = idx[(i + n - 1) % n], b = idx[i], c = idx[(i + 1) % n]; if (cr(a, b, c) <= 1e-12) continue; if (!idx.some((p) => p !== a && p !== b && p !== c && cr(a, b, p) >= 0 && cr(b, c, p) >= 0 && cr(c, a, p) >= 0)) cut = i; }
    if (cut < 0) cut = 0; const m = idx.length; out.push([idx[(cut + m - 1) % m], idx[cut], idx[(cut + 1) % m]]); idx.splice(cut, 1);
  }
  out.push(idx); return out;
}
function horse(m, col) {
  const P = curve(HEAD.map(([z, y]) => [z / 1000, y / 1000]), 3, true), n = P.length;
  // (outward along each point: the outline runs up its back, over, and down its front)
  const N = P.map((_, i) => { const a = P[(i + n - 1) % n], b = P[(i + 1) % n], d = [b[0] - a[0], b[1] - a[1]], l = Math.hypot(...d) || 1; return [-d[1] / l, d[0] / l]; });
  const half = (y) => 0.0092 - 0.0042 * Math.min(1, Math.max(0, (y - 0.016) / 0.036));                // (thick at the neck, thinner to the ears)
  const RINGS = [[0, 0], [0.0007, 0.42], [0.0018, 0.72], [0.0034, 0.92], [0.0044, 1]], base = m.p.length / 3;
  for (const s of [1, -1]) for (const [k, [inn, x]] of RINGS.entries()) for (let i = 0; i < n; i++) {
    const [z, y] = P[i], [nz, ny] = N[i], a = (k / (RINGS.length - 1)) * Math.PI / 2, tight = Math.min(1, (y - 0.0) / 0.03);
    m.p.push(s * x * half(y), y - ny * inn * tight, z - nz * inn * tight); m.n.push(s * Math.sin(a), ny * Math.cos(a), nz * Math.cos(a)); m.uv.push(z * 20, y * 20); m.c.push(...col, 1);
  }
  const R = RINGS.length, id = (side, k, i) => base + (side * R + k) * n + (i % n);
  for (const side of [0, 1]) {
    for (let k = 0; k + 1 < R; k++) for (let i = 0; i < n; i++) { const a = id(side, k, i), b = id(side, k, i + 1), c = id(side, k + 1, i), d = id(side, k + 1, i + 1); if (side) m.i.push(a, d, b, a, c, d); else m.i.push(a, b, d, a, d, c); }
    for (const [a, b, c] of cover(P)) { const t = [a, b, c].map((i) => id(side, R - 1, i)); m.i.push(...(side ? t : [t[0], t[2], t[1]])); }
  }
  // the eyes, and the mane's edge as a row of notches down its back
  for (const s of [-1, 1]) for (const [z, y, r] of [[0.0052, 0.0452, 0.0016]]) lump(m, [s * half(y) * 0.98, y, z], r, col);
  for (const s of [-1, 1]) for (let k = 0; k < 6; k++) { const y = 0.024 + k * 0.0052; lump(m, [s * half(y) * 0.9, y, -0.0075 + 0.0006 * k * k * 0.32], 0.0019, col); }
}
function lump(m, [x, y, z], r, col, n = 8) {
  const b = m.p.length / 3; for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) { const a = (i / n) * Math.PI, t = (j / n) * 2 * Math.PI, u = [Math.sin(a) * Math.cos(t), Math.cos(a), Math.sin(a) * Math.sin(t)]; m.p.push(x + r * u[0], y + r * u[1], z + r * u[2]); m.n.push(...u); m.uv.push(0, 0); m.c.push(...col, 1); }
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const a = b + i * (n + 1) + j; m.i.push(a, a + 1, a + n + 2, a, a + n + 2, a + n + 1); }
}
export function stauntonMesh(type, side) {
  const m = new Mesh(), col = hex(WOOD[side]);
  switch (type) {
    case 'P': return lathe(m, [...foot(0.0132), ...stem(0.0083, 0.0134, 0.0043, 0.0285, 0.0078), ...ball(0.0069, 0.0381, -0.95)], col);
    case 'R': {
      lathe(m, [...foot(0.0158), ...stem(0.0104, 0.0134, 0.0077, 0.0335, 0.0108), [0.0086, 0.0405], [0.0108, 0.0425], [0.0108, 0.0455], [0.0077, 0.0455], [0.0077, 0.0435], [0, 0.0435]], col);
      for (let k = 0; k < 6; k++) { const a0 = (k / 6) * 2 * Math.PI, n = 4, a = (j) => a0 + (j / n) * 0.72, at = (r, t, y) => [r * Math.cos(t), y, r * Math.sin(t)], y0 = 0.0455, y1 = TALL.R;   // (its battlements)
        for (let j = 0; j < n; j++) { const s = a(j), e = a(j + 1); m.quad(at(0.0108, e, y0), at(0.0108, s, y0), at(0.0108, s, y1), at(0.0108, e, y1), col); m.quad(at(0.0077, s, y0), at(0.0077, e, y0), at(0.0077, e, y1), at(0.0077, s, y1), col); m.quad(at(0.0077, s, y1), at(0.0077, e, y1), at(0.0108, e, y1), at(0.0108, s, y1), col); }
        for (const [t, f] of [[a(0), 0], [a(n), 1]]) { const q = [at(0.0077, t, y0), at(0.0108, t, y0), at(0.0108, t, y1), at(0.0077, t, y1)]; m.quad(...(f ? q.reverse() : q), col); } }
      return m;
    }
    case 'N': lathe(m, [...foot(0.0158), [0.0112, 0.0145], [0.0106, 0.016], [0, 0.016]], col); horse(m, col); return m;
    case 'B': {
      lathe(m, [...foot(0.0152), ...stem(0.0096, 0.0134, 0.0048, 0.039, 0.0092), ...curve([[0.0052, 0.0445], [0.0074, 0.0495], [0.0071, 0.0545], [0.0042, 0.0594], [0.0014, 0.0622]], 4), ...ball(0.0019, 0.0641, -0.8, 6)], col);
      const cut = hex(side === 'w' ? '#6d5230' : '#0b0807'); m.box([-0.0062, 0.0562, 0.0022], [0.0062, 0.0569, 0.0064], cut); return m;   // (the cut in the mitre, as a dark line)
    }
    case 'Q': {
      lathe(m, [...foot(0.017), ...stem(0.0108, 0.0134, 0.0054, 0.0465, 0.0104), ...curve([[0.0058, 0.052], [0.0066, 0.058], [0.0086, 0.0648], [0.0102, 0.0678]], 4), [0.0088, 0.0682], [0.0062, 0.0668], ...curve([[0.006, 0.0675], [0.004, 0.0704], [0.0018, 0.0716]], 3), ...ball(0.0021, 0.0731, -0.7, 6)], col);
      for (let k = 0; k < 9; k++) { const a = (k / 9) * 2 * Math.PI; lump(m, [0.0093 * Math.cos(a), 0.0684, 0.0093 * Math.sin(a)], 0.0018, col, 6); }
      return m;
    }
    case 'K': {
      lathe(m, [...foot(0.0176), ...stem(0.0114, 0.0134, 0.0058, 0.051, 0.011), ...curve([[0.0062, 0.0565], [0.0072, 0.063], [0.0094, 0.07]], 4), [0.0097, 0.0712], ...curve([[0.0085, 0.0722], [0.005, 0.0748], [0.0022, 0.0758]], 3), [0.0018, 0.0765], [0, 0.0765]], col);
      m.box([-0.0013, 0.0755, -0.0011], [0.0013, TALL.K, 0.0011], col); m.box([-0.0036, 0.0793, -0.0011], [0.0036, 0.0818, 0.0011], col); return m;
    }
  }
  return m;
}
