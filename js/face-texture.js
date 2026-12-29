// Your face's own texture on the Rocketbox head (PLAN.md stage P, step 4; Dave, 3 Dec: "I can't tell
// overall without the texture from my face").
//
// From the face-on frame of the shape capture: a picture of the face and its landmarks (pixels).
// For the head texture, every texel of a triangle facing forward is given the colour of the picture at
// the same place on the face: the head's vertices, seen face-on (an orthographic view along the head's
// forward axis, in the landmark frame of js/head-shape.js), are mapped into the picture by a 2D
// thin-plate spline through the key landmarks; the texels in between are interpolated. Weighted by
// how squarely the surface faces forward and by being inside the face's outline (soft edges into the
// tinted skin), and not where the eye openings or the mouth's inside are in the picture (the avatar
// keeps its own eyeballs and teeth). Painted texels lose their skin mask, so the tint does not apply
// to them. The picture never leaves the browser unless you choose to share it.

import { bitmapOf } from './pixels.js';
import { KEY } from './head-shape.js';

export const OVAL = KEY.slice(0, 36);                               // the face outline, in order round
export const EYES = [[33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7], [263, 466, 388, 387, 386, 385, 384, 398, 362, 382, 381, 380, 374, 373, 390, 249]];
export const MOUTH_IN = [78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308, 324, 318, 402, 317, 14, 87, 178, 88, 95];
const SKIP = new Set([13, 14, 78, 308]);

/** A 2D thin-plate spline from points a to points b: returns f([x, y]) -> [x, y]. */
export function tps(a, b) {
  const K = a.length, n = K + 3, U = (r2) => (r2 > 1e-12 ? r2 * Math.log(r2) * 0.5 : 0);
  const A = Array.from({ length: n }, () => new Array(n).fill(0)), B = Array.from({ length: n }, () => [0, 0]);
  for (let i = 0; i < K; i++) {
    for (let j = 0; j < K; j++) { const dx = a[i][0] - a[j][0], dy = a[i][1] - a[j][1]; A[i][j] = U(dx * dx + dy * dy) + (i === j ? 1e-6 : 0); }
    A[i][K] = A[K][i] = 1; A[i][K + 1] = A[K + 1][i] = a[i][0]; A[i][K + 2] = A[K + 2][i] = a[i][1];
    B[i] = [b[i][0], b[i][1]];
  }
  const M = A.map((r, i) => [...r, ...B[i]]);
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c] || 1e-12;
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / d; if (f) for (let k = c; k < n + 2; k++) M[r][k] -= f * M[c][k]; }
  }
  const W = M.map((r, i) => [r[n] / (M[i][i] || 1e-12), r[n + 1] / (M[i][i] || 1e-12)]);
  return ([x, y]) => {
    let u = W[K][0] + W[K + 1][0] * x + W[K + 2][0] * y, v = W[K][1] + W[K + 1][1] * x + W[K + 2][1] * y;
    for (let i = 0; i < K; i++) { const dx = x - a[i][0], dy = y - a[i][1], k = U(dx * dx + dy * dy); u += W[i][0] * k; v += W[i][1] * k; }
    return [u, v];
  };
}

/** Signed distance to a polygon (pixels; positive inside). */
export function inside(poly, x, y) {
  let c = false, d = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
    const ex = xj - xi, ey = yj - yi, t = Math.max(0, Math.min(1, ((x - xi) * ex + (y - yi) * ey) / (ex * ex + ey * ey || 1)));
    d = Math.min(d, Math.hypot(x - xi - t * ex, y - yi - t * ey));
  }
  return c ? d : -d;
}

/**
 * The head texture with the picture baked in. av: an Avatar (its mesh and skinPixels); data: its
 * body's entry in head-landmarks.json; photo: { pixels: ImageData, lm: [[x, y] x 478] in its pixels }.
 * Returns { [material index]: ImageBitmap }, or null.
 */
export async function bakeFace(av, data, photo, tint = null) {
  const mesh = av.mesh, mi = mesh.materials.findIndex((m, i) => /head/i.test(m.name) && !(m.flags & 2) && av.skinPixels?.[i]);
  if (mi < 0 || !photo?.pixels || !photo.lm?.length) return null;
  const base0 = av.skinPixels[mi], W = base0.width, H = base0.height, base = new ImageData(new Uint8ClampedArray(base0.data), W, H);
  const P = mesh.position, [ax, ay] = data.axes, s = data.scale, az = data.side?.az || [ay[1] * ax[2] - ay[2] * ax[1], ay[2] * ax[0] - ay[0] * ax[2], ay[0] * ax[1] - ay[1] * ax[0]];
  const vOf = (i) => data.vertex[KEY.indexOf(i)];
  const e1 = vOf(33), e2 = vOf(263);
  const c0 = [0, 1, 2].map((a) => (P[e1 * 3 + a] + P[e2 * 3 + a]) / 2);
  const ortho = (v) => { const d = [P[v * 3] - c0[0], P[v * 3 + 1] - c0[1], P[v * 3 + 2] - c0[2]]; return [(d[0] * ax[0] + d[1] * ax[1] + d[2] * ax[2]) / s, (d[0] * ay[0] + d[1] * ay[1] + d[2] * ay[2]) / s]; };
  // the spline: the key landmarks' vertices seen face-on -> those landmarks in the picture
  const src = [], dst = [];
  KEY.forEach((i, k) => {
    const v = data.vertex[k]; if (v < 0 || SKIP.has(i) || !photo.lm[i]) return;
    const o = ortho(v); if (src.some((q) => Math.hypot(q[0] - o[0], q[1] - o[1]) < 0.01)) return;
    src.push(o); dst.push(photo.lm[i]);
  });
  if (src.length < 12) return null;
  const f = tps(src, dst);
  const oval = OVAL.map((i) => photo.lm[i]), eyes = EYES.map((e) => e.map((i) => photo.lm[i])), mouth = MOUTH_IN.map((i) => photo.lm[i]);
  const faceW = Math.hypot(photo.lm[454][0] - photo.lm[234][0], photo.lm[454][1] - photo.lm[234][1]), feather = faceW * 0.06;
  const bones = mesh.skeleton.bones, skipBone = bones.map((b) => / [LR]Eye$|Tongue/.test(b.name));
  const dom = (v) => { let bw = -1, bb = 0; for (let k = 0; k < 4; k++) { const w = (mesh.weights[v] >> (8 * k)) & 255; if (w > bw) { bw = w; bb = (mesh.boneIdx[v] >> (8 * k)) & 255; } } return bb; };
  const img = photo.pixels, IW = img.width, IH = img.height, px = img.data;
  const sample = (x, y, o) => {          // bilinear
    x = Math.max(0, Math.min(IW - 1.001, x)); y = Math.max(0, Math.min(IH - 1.001, y));
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0;
    for (let c = 0; c < 3; c++) {
      const a = px[(y0 * IW + x0) * 4 + c], b = px[(y0 * IW + x0 + 1) * 4 + c], d = px[((y0 + 1) * IW + x0) * 4 + c], e = px[((y0 + 1) * IW + x0 + 1) * 4 + c];
      o[c] = (a * (1 - fx) + b * fx) * (1 - fy) + (d * (1 - fx) + e * fx) * fy;
    }
  };
  // the face-on position is linear in the 3D point, so it interpolates exactly across a triangle; the
  // spline into the picture is not (evaluating it only at the corners made jagged lips and notched
  // nostrils on Dave's first try, 3 Dec): it is evaluated per texel, from a fine grid
  const m = mesh.materials[mi], col = [0, 0, 0], U = mesh.uv;
  const tris = [];
  for (let t = m.first; t < m.first + m.count; t += 3) tris.push([mesh.index[t], mesh.index[t + 1], mesh.index[t + 2]]);
  const verts = [...new Set(tris.flat())], O = new Map(verts.map((v) => [v, ortho(v)]));
  let lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
  for (const o of O.values()) { lo = [Math.min(lo[0], o[0]), Math.min(lo[1], o[1])]; hi = [Math.max(hi[0], o[0]), Math.max(hi[1], o[1])]; }
  const G = 192, gx = new Float32Array((G + 1) * (G + 1)), gy = new Float32Array((G + 1) * (G + 1));
  for (let j = 0; j <= G; j++) for (let i = 0; i <= G; i++) { const q = f([lo[0] + ((hi[0] - lo[0]) * i) / G, lo[1] + ((hi[1] - lo[1]) * j) / G]); gx[j * (G + 1) + i] = q[0]; gy[j * (G + 1) + i] = q[1]; }
  const warp = (u, v) => {
    const fi = Math.max(0, Math.min(G - 1e-6, ((u - lo[0]) / (hi[0] - lo[0])) * G)), fj = Math.max(0, Math.min(G - 1e-6, ((v - lo[1]) / (hi[1] - lo[1])) * G));
    const i = fi | 0, j = fj | 0, a = fi - i, b = fj - j, k = j * (G + 1) + i;
    return [(gx[k] * (1 - a) + gx[k + 1] * a) * (1 - b) + (gx[k + G + 1] * (1 - a) + gx[k + G + 2] * a) * b,
      (gy[k] * (1 - a) + gy[k + 1] * a) * (1 - b) + (gy[k + G + 1] * (1 - a) + gy[k + G + 2] * a) * b];
  };
  // facing per vertex, from smoothed normals (per-triangle weights showed the triangles), pointing out
  // of the head (away from a point well inside it)
  const N = new Map(verts.map((v) => [v, [0, 0, 0]]));
  for (const [a, b, c] of tris) {
    const e = [P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2]], g = [P[c * 3] - P[a * 3], P[c * 3 + 1] - P[a * 3 + 1], P[c * 3 + 2] - P[a * 3 + 2]];
    const n = [e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]];
    for (const v of [a, b, c]) { const t = N.get(v); t[0] += n[0]; t[1] += n[1]; t[2] += n[2]; }
  }
  const inner = [0, 1, 2].map((k) => c0[k] - az[k] * 0.09 * (s / 0.085));
  const facing = new Map();
  for (const v of verts) {
    const n = N.get(v), l = Math.hypot(...n) || 1, out = (P[v * 3] - inner[0]) * n[0] + (P[v * 3 + 1] - inner[1]) * n[1] + (P[v * 3 + 2] - inner[2]) * n[2];
    const sg = out < 0 ? -1 : 1, fz = (sg * (n[0] * az[0] + n[1] * az[1] + n[2] * az[2])) / l;
    facing.set(v, Math.max(0, Math.min(1, (fz - 0.25) / 0.35)));
  }
  // the mouth's inside is left out only when the mouth is open in the picture
  const area = (poly) => Math.abs(poly.reduce((t, p, i) => { const q = poly[(i + 1) % poly.length]; return t + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
  const mouthOpen = area(mouth) > faceW * faceW * 0.004;
  // the inside of the mouth (teeth, gums, inner lips) is left as the avatar's own: vertices more than
  // 4 mm behind the front of the lips, between the mouth corners and between the lips' outer edges, face-on (the
  // picture had been painted onto them: Dave's third try, 3 Dec; nose to chin also caught the chin's
  // hollow, which then kept the avatar's stubble)
  const depth = (v) => (P[v * 3] - c0[0]) * az[0] + (P[v * 3 + 1] - c0[1]) * az[1] + (P[v * 3 + 2] - c0[2]) * az[2];
  const lipFront = (depth(vOf(0)) + depth(vOf(17))) / 2, mc = [vOf(61), vOf(291)].map(ortho), lu = ortho(vOf(0)), ll = ortho(vOf(17));
  const inMouth = (v) => {
    if (depth(v) > lipFront - 0.004 * (s / 0.085)) return false;
    const o = O.get(v) || ortho(v);
    return o[0] > Math.min(mc[0][0], mc[1][0]) - 0.01 && o[0] < Math.max(mc[0][0], mc[1][0]) + 0.01 && o[1] > Math.min(lu[1], ll[1]) - 0.03 && o[1] < Math.max(lu[1], ll[1]) + 0.03;
  };
  eraseHair(base, tris, O, U, W, H, ortho, vOf, depth);
  const out = new ImageData(new Uint8ClampedArray(base.data), W, H);
  const painted = [];                    // [texel offset, weight, r, g, b] (the picture's colour), applied at the end
  for (const [a, b, c] of tris) {
    if (skipBone[dom(a)] || skipBone[dom(b)] || skipBone[dom(c)]) continue;
    const ma = inMouth(a) ? 1 : 0, mb = inMouth(b) ? 1 : 0, mcn = inMouth(c) ? 1 : 0;   // per texel, not per triangle (whole
    // triangles at the mouth's corners were left out, showing the avatar's grey stubble)
    const fa = facing.get(a), fb = facing.get(b), fc = facing.get(c);
    if (!fa && !fb && !fc) continue;
    const ua = [U[a * 2] * W, U[a * 2 + 1] * H], ub = [U[b * 2] * W, U[b * 2 + 1] * H], uc = [U[c * 2] * W, U[c * 2 + 1] * H];
    const oa = O.get(a), ob = O.get(b), oc = O.get(c);
    const x0 = Math.max(0, Math.floor(Math.min(ua[0], ub[0], uc[0]))), x1 = Math.min(W - 1, Math.ceil(Math.max(ua[0], ub[0], uc[0])));
    const y0 = Math.max(0, Math.floor(Math.min(ua[1], ub[1], uc[1]))), y1 = Math.min(H - 1, Math.ceil(Math.max(ua[1], ub[1], uc[1])));
    const den = (ub[1] - uc[1]) * (ua[0] - uc[0]) + (uc[0] - ub[0]) * (ua[1] - uc[1]);
    if (Math.abs(den) < 1e-9) continue;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const X = x + 0.5, Y = y + 0.5;
      const l1 = ((ub[1] - uc[1]) * (X - uc[0]) + (uc[0] - ub[0]) * (Y - uc[1])) / den, l2 = ((uc[1] - ua[1]) * (X - uc[0]) + (ua[0] - uc[0]) * (Y - uc[1])) / den, l3 = 1 - l1 - l2;
      if (l1 < -0.02 || l2 < -0.02 || l3 < -0.02) continue;
      if (l1 * ma + l2 * mb + l3 * mcn > 0.9) continue;
      let w = l1 * fa + l2 * fb + l3 * fc;
      if (w <= 0) continue;
      const [ix, iy] = warp(l1 * oa[0] + l2 * ob[0] + l3 * oc[0], l1 * oa[1] + l2 * ob[1] + l3 * oc[1]);
      w *= Math.max(0, Math.min(1, inside(oval, ix, iy) / feather));
      if (w <= 0) continue;
      for (const eye of eyes) w *= Math.max(0, Math.min(1, -inside(eye, ix, iy) / (feather * 0.25) + 0.2));
      if (mouthOpen) w *= Math.max(0, Math.min(1, -inside(mouth, ix, iy) / (feather * 0.15) + 0.2));
      if (w <= 0) continue;
      sample(ix, iy, col);
      painted.push([(y * W + x) * 4, w, col[0], col[1], col[2]]);
    }
  }
  // colour: along the picture's soft edge, its colour against the avatar's skin there (tinted as it
  // will be shown) gives a gain per channel, so the picture runs into the skin without a seam
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const enc = (c) => 255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
  const sum = [0, 0, 0], ref = [0, 0, 0], tn = tint || [1, 1, 1];
  let n = 0;
  for (const [o, w, r, g, b] of painted) {
    if (w < 0.15 || w > 0.7) continue;
    const a = base.data[o + 3] / 255;                         // only where the avatar shows skin
    if (a < 0.5) continue;
    const pc = [r, g, b];
    for (let c = 0; c < 3; c++) { sum[c] += lin(pc[c]); ref[c] += lin(base.data[o + c]) * (1 + (tn[c] - 1) * a); }
    n++;
  }
  const gain = n > 50 ? [0, 1, 2].map((c) => Math.max(0.6, Math.min(1.7, ref[c] / Math.max(1e-4, sum[c])))) : [1, 1, 1];
  const d = out.data;
  // under the picture, where the avatar has features of its own (painted brows, lips, stubble: texels
  // its skin mask does not count as skin), the picture takes over fully, so none show through the
  // soft edge beside the picture's (a doubled, smeared brow over one eye on Dave's third try; fading
  // them to a plain skin colour showed that colour, untinted, as orange patches)
  for (const p of painted) { const notSkin = 1 - base.data[p[0] + 3] / 255, k = notSkin * Math.min(1, p[1] * 3); p[1] = p[1] + (1 - p[1]) * k; }
  for (const [o, w, r, g, b] of painted) {
    const pc = [r, g, b];
    for (let c = 0; c < 3; c++) d[o + c] = d[o + c] * (1 - w) + Math.min(255, enc(lin(pc[c]) * gain[c])) * w;
    d[o + 3] = d[o + 3] * (1 - w);                             // the picture's own colour: no tint on top
  }
  return { [mi]: await bitmapOf(out) };
}

/** Each texel of the triangles near(oa, ob, oc) lets through: fn(texel offset, its face-on position, f => a vertex value f there). */
function texels(tris, O, U, W, H, near, fn) {
  for (const [a, b, c] of tris) {
    const oa = O.get(a), ob = O.get(b), oc = O.get(c);
    if (!near(a, b, c, oa, ob, oc)) continue;
    const ua = [U[a * 2] * W, U[a * 2 + 1] * H], ub = [U[b * 2] * W, U[b * 2 + 1] * H], uc = [U[c * 2] * W, U[c * 2 + 1] * H];
    const den = (ub[1] - uc[1]) * (ua[0] - uc[0]) + (uc[0] - ub[0]) * (ua[1] - uc[1]);
    if (Math.abs(den) < 1e-9) continue;
    const x0 = Math.max(0, Math.floor(Math.min(ua[0], ub[0], uc[0]))), x1 = Math.min(W - 1, Math.ceil(Math.max(ua[0], ub[0], uc[0])));
    const y0 = Math.max(0, Math.floor(Math.min(ua[1], ub[1], uc[1]))), y1 = Math.min(H - 1, Math.ceil(Math.max(ua[1], ub[1], uc[1])));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const X = x + 0.5, Y = y + 0.5;
      const l1 = ((ub[1] - uc[1]) * (X - uc[0]) + (uc[0] - ub[0]) * (Y - uc[1])) / den, l2 = ((uc[1] - ua[1]) * (X - uc[0]) + (ua[0] - uc[0]) * (Y - uc[1])) / den, l3 = 1 - l1 - l2;
      if (l1 < -0.02 || l2 < -0.02 || l3 < -0.02) continue;
      fn((y * W + x) * 4, [l1 * oa[0] + l2 * ob[0] + l3 * oc[0], l1 * oa[1] + l2 * ob[1] + l3 * oc[1]], (f) => l1 * f(a) + l2 * f(b) + l3 * f(c));
    }
  }
}

/** Fill texels with a skin colour (k: offset -> 0..1) and count them as skin (mask alpha 255). */
function fillSkin(d, k, skin) {
  for (const [o, w] of k) {
    if (w <= 0) continue;
    for (let c = 0; c < 3; c++) d[o + c] = d[o + c] * (1 - w) + skin[c] * w;
    d[o + 3] = d[o + 3] * (1 - w) + 255 * w;
  }
}
const median = (v) => v.sort((p, q) => p - q)[v.length >> 1];

/**
 * The avatar's own facial hair, erased to its skin colour (Dave, 3 Dec: "erase the eyebrow texture to
 * the skin colour", "likewise for any signs of moustache and beard"), so only the picture's show; they
 * had shown beside the picture's, as a second, smeared brow over one eye. Erased texels count as skin
 * (mask alpha 255), so the tint applies to them as to the rest of the face (a fill without the mask
 * showed as untinted orange patches).
 * - Brows: the band round each brow's landmarks (outer, middle, inner), seen face-on, half as wide as
 *   the brow-to-eyelid gap, filled with the median skin of its surroundings.
 * - Moustache and beard: from just under the nose down past the chin onto the throat, across the jaw,
 *   on the front half of the head; the lips (and the mouth's inside, which lies behind them face-on)
 *   are kept. Filled with the median
 *   skin of the cheeks (between the eyes' and the nose's level). The lips are a box round them, or, given
 *   lipLine (their outline, face-on), just what is inside it: a full moustache down to the lip (the lord's).
 */
export function eraseHair(img, tris, O, U, W, H, ortho, vOf, depth, lipLine = null) {
  const d = img.data;
  for (const [ids, eye] of [[[70, 105, 107], 159], [[300, 334, 336], 386]]) {
    if (ids.some((i) => vOf(i) < 0) || vOf(eye) < 0) continue;
    const pts = ids.map((i) => ortho(vOf(i))), top = ortho(vOf(eye));
    const r = 0.5 * Math.hypot(pts[1][0] - top[0], pts[1][1] - top[1]);
    const ext = (a, b, e = 0.5) => { const l = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1; return [a[0] + ((a[0] - b[0]) / l) * r * e, a[1] + ((a[1] - b[1]) / l) * r * e]; };
    // (further at the outer end: the tail of a painted brow was left as a brown mark at the temple; Dave, 21 Dec)
    const line = [ext(pts[0], pts[1], 1.8), ...pts, ext(pts[2], pts[1])];
    const dist = ([x, y]) => {
      let m = Infinity;
      for (let i = 0; i + 1 < line.length; i++) {
        const [ax, ay] = line[i], ex = line[i + 1][0] - ax, ey = line[i + 1][1] - ay, t = Math.max(0, Math.min(1, ((x - ax) * ex + (y - ay) * ey) / (ex * ex + ey * ey || 1)));
        m = Math.min(m, Math.hypot(x - ax - t * ex, y - ay - t * ey));
      }
      return m / r;
    };
    const band = new Map();
    // the front of the head only (face-on, the back of the head lies over the brows too: it had been
    // painted with skin, a band with a gap across the back of the head; Dave, 3 Dec). 7 cm: at 3 the temples' triangles were
    // left out, and the brow's tail stayed on them (21 Dec)
    const bd = depth(vOf(ids[1])), front = (v) => depth(v) > bd - 0.07;
    texels(tris, O, U, W, H, (a, b, c, oa, ob, oc) => front(a) && front(b) && front(c) && Math.min(dist(oa), dist(ob), dist(oc)) < 4, (o, q) => band.set(o, dist(q)));
    const ring = [[], [], []];
    for (const [o, t] of band) if (t > 1.4 && t < 2.4 && d[o + 3] > 200) for (let c = 0; c < 3; c++) ring[c].push(d[o + c]);
    if (ring[0].length < 20) continue;
    fillSkin(d, [...band].map(([o, t]) => [o, Math.max(0, Math.min(1, (1.3 - t) / 0.4))]), ring.map(median));
  }
  // moustache and beard, in a frame down the face: t from the nose's base (0) to the chin (1), x across
  // in half jaw widths
  if ([2, 152, 234, 454, 0, 17, 61, 291, 33, 263].some((i) => vOf(i) < 0)) return;
  const nb = ortho(vOf(2)), ch = ortho(vOf(152)), L = Math.hypot(ch[0] - nb[0], ch[1] - nb[1]) || 1;
  const dn = [(ch[0] - nb[0]) / L, (ch[1] - nb[1]) / L], ac = [dn[1], -dn[0]];
  const jl = ortho(vOf(234)), jr = ortho(vOf(454)), mid = [(jl[0] + jr[0]) / 2, (jl[1] + jr[1]) / 2], half = Math.abs((jr[0] - jl[0]) * ac[0] + (jr[1] - jl[1]) * ac[1]) / 2 || 1;
  const frame = (q) => [((q[0] - nb[0]) * dn[0] + (q[1] - nb[1]) * dn[1]) / L, ((q[0] - mid[0]) * ac[0] + (q[1] - mid[1]) * ac[1]) / half];
  const lt = frame(ortho(vOf(0)))[0], lb = frame(ortho(vOf(17)))[0], cx = [61, 291].map((i) => frame(ortho(vOf(i)))[1]);
  const front = (depth(vOf(234)) + depth(vOf(454))) / 2;    // the jaw's sides: behind them is the back of the neck
  const fm = (v) => depth(v) > front - 0.01;
  const k = new Map(), cheek = [[], [], []], round = [];
  const eyeT = frame(ortho(vOf(33)))[0];
  const fr = (v) => depth(v) > front - 0.07;
  texels(tris, O, U, W, H, (a, b, c) => fr(a) || fr(b) || fr(c), (o, q, at) => {
    const [t, x] = frame(q);
    if (t > eyeT * 0.6 && t < -0.15 && Math.abs(x) < 0.7 && d[o + 3] > 200) for (let c = 0; c < 3; c++) cheek[c].push(d[o + c]);
    const lips = t > lt - 0.06 && t < lb + 0.06 && x > Math.min(...cx) - 0.02 && x < Math.max(...cx) + 0.02 && (!lipLine || inside(lipLine, q[0], q[1]) > -0.012);
    if (lips) return;
    const w = Math.min((t - 0.05) / 0.12, (1.9 - t) / 0.3, (1.05 - Math.abs(x)) / 0.15, (at(depth) - front + 0.012) / 0.03);   // (fading out behind the jaw: it had ended at whole triangles, a jagged light edge down a dark-skinned neck; 21 Dec)
    if (w > 0) k.set(o, Math.min(1, w));
    // (what is left of a painted beard or sideburn round that, under the jaw and up to the ear: below)
    const r = Math.min((t - 0.05) / 0.12, (1.9 - t) / 0.3, (1.4 - Math.abs(x)) / 0.15, (at(depth) - front + 0.06) / 0.04);
    if (r > 0 && w < 1) round.push([o, Math.min(1, r)]);
  });
  // (Dave, 21 Dec, the business man made bald: "Just above the avatar's left jaw, there is a brown blemish": his stubble
  // went on past where the fill ends. There, only what is darker than the cheeks, not cloth or hair, goes to skin)
  if (cheek[0].length >= 20) {
    const m = cheek.map((q) => median(q.slice())), lum = (r, g, b) => 0.3 * r + 0.59 * g + 0.11 * b, L0 = lum(...m);
    for (const [o, r] of round) {
      const l = lum(d[o], d[o + 1], d[o + 2]) / L0; if (d[o + 3] < 40 || l < 0.35) continue;
      const w = r * Math.max(0, Math.min(1, Math.max((0.9 - l) / 0.08, (245 - d[o + 3]) / 40)));
      if (w > (k.get(o) || 0)) k.set(o, w);
    }
  }
  if (cheek[0].length >= 20) fillSkin(d, k, cheek.map(median));
}

/** The face from a video frame: a crop round the face (with margin), its landmarks in the crop's pixels. */
export function grabFace(video, landmarks) {
  const VW = video.videoWidth, VH = video.videoHeight, xs = landmarks.map((p) => p.x * VW), ys = landmarks.map((p) => p.y * VH);
  const mx = (Math.max(...xs) - Math.min(...xs)) * 0.15, my = (Math.max(...ys) - Math.min(...ys)) * 0.15;
  const x0 = Math.max(0, Math.floor(Math.min(...xs) - mx)), y0 = Math.max(0, Math.floor(Math.min(...ys) - my));
  const x1 = Math.min(VW, Math.ceil(Math.max(...xs) + mx)), y1 = Math.min(VH, Math.ceil(Math.max(...ys) + my));
  const c = new OffscreenCanvas(x1 - x0, y1 - y0), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(video, x0, y0, x1 - x0, y1 - y0, 0, 0, x1 - x0, y1 - y0);
  return { canvas: c, pixels: g.getImageData(0, 0, x1 - x0, y1 - y0), lm: xs.map((x, i) => [+(x - x0).toFixed(1), +(ys[i] - y0).toFixed(1)]) };
}
