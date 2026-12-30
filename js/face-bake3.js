// Your face's texture from your three capture photos, through the warped head (PLAN.md stage P, the
// review of 3 Dec, step D).
//
// Step B solved where each photo's camera was (the head's pose in each view) and step C warped the
// head onto your landmarks, after a similarity that brought them onto the head. So for each texel of
// the head texture: its point on the warped head, taken back through that similarity into the frame
// of your capture, is projected into each photo with that photo's camera, and the photo's colour there
// is the face's colour. A small per-photo correction (a thin-plate spline from where the landmarks
// project to where MediaPipe found them, evaluated at the vertices) takes up what the warp and the
// solve left over (MediaPipe's noise, ~1 mm).
//
// Each photo counts by how squarely it sees the surface, and only where the surface is not hidden in
// that view (a depth buffer per photo); the face-on photo a little more. Left as the avatar's own: the
// eye openings, the inside of the mouth (inner surfaces of the warp; in a photo with the mouth open, the
// opening), eyeballs and tongue; outside the face's outline in a photo, it does not count.
//
// Colour: the photos are matched to the face-on one where they overlap (gain per channel), and the
// whole to the skin the avatar shows (its texture times the tint for your skin tone) on the texels
// where the avatar's skin is plain skin; your skin tone itself is mapped to a natural one (naturalSkin:
// Dave's face was lit by his monitor, a blue cast, 3 Dec). The avatar's own brows and beard are erased
// to skin first (face-texture.js eraseHair).

import { bitmapOf, plainSkin } from './pixels.js';
import { eraseHair, inside, tps, OVAL, EYES, MOUTH_IN } from './face-texture.js';
import { applyMarks } from './head-marks.js';
import { applyFixes } from './face-fixes.js';
import { KEY } from './head-shape.js';
import { anchorPoint } from './head-anchors.js';
import { usable } from './face-3d.js';

/**
 * A measured skin colour (linear RGB, from a camera, under any light) as a natural skin texture colour:
 * the lightness mapped into the Rocketbox skin textures' range (a webcam exposes a face brighter than
 * those textures are: their skin's luminance runs 0.16-0.29, Dave's photo 0.38; kept as measured, the
 * tint went to x1.4-2.4 and the neck's unmasked texels showed orange beside it), and the balance of
 * red, green and blue taken from those textures at that lightness (darker skin redder: red/green from
 * ~2.1 at luminance 0.16 to ~1.7 at 0.29; blue/green from ~0.42 to ~0.56), extended a little beyond.
 */
export function naturalSkin(c) {
  const Ym = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2], Y = Math.max(0.06, Math.min(0.32, 0.12 + (Ym - 0.05) * 0.5));
  // a little pinker than the textures' own balance (Dave, 3 Dec: "lacks warmth and should be pinker")
  const rg = Math.max(1.6, Math.min(2.5, 2.35 - (Y - 0.16) * 3.1)), bg = Math.max(0.38, Math.min(0.8, 0.46 + Math.max(0, Y - 0.16) * 1.9));   // pale skin: red/green ~1.96, blue/green ~0.70 at 0.285 (the textures' cream was ~1.7 / 0.56; 0.76 looked lilac)
  const g = Y / (0.2126 * rg + 0.7152 + 0.0722 * bg);
  return [rg * g, g, bg * g];
}

/**
 * A head texture dressed from pictures (js/avatar.js OUTFITS headTexture: a wimple, a collar, a tonsure painted in), for a
 * face picture to go on: bare, the figure's own head texture with its skin mask (any size), dressed, the one worn (its mask 0
 * wherever it was painted, face and all). -> { base: the worn one with its skin's mask back, keep: 1 where it is cloth }.
 */
export function dressedHead(bare, dressed, beard = false) {
  const W = dressed.width, H = dressed.height, sx = bare.width / W, sy = bare.height / H, B = bare.data, D = dressed.data;
  const base = new ImageData(new Uint8ClampedArray(D), W, H), keep = new Uint8Array(W * H), at = (x, y) => 4 * ((y * sy | 0) * bare.width + (x * sx | 0));
  // (beard: a figure whose painting is all his own, a beard and the colour of his hair (the rider, 23 Dec): on a captured face the beard
  // goes, for the skin under it is the person's own; the hair above keeps its colour; nothing there is cloth)
  if (beard) {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const o = 4 * (y * W + x), b = at(x, y), u = x / W, v = y / H, hair = v < 0.46 && !(v > 0.34 && u > 0.29 && u < 0.71);
      if (!hair) for (let c = 0; c < 3; c++) base.data[o + c] = B[b + c];
      base.data[o + 3] = B[b + 3];
    }
    return { base, keep };
  }
  // the shift of the skin's tone from the one to the other (the nun's and monk's faces were painted a little lighter)
  const r = [[], [], []];
  for (let y = 0; y < H; y += 8) for (let x = 0; x < W; x += 8) { const o = 4 * (y * W + x), b = at(x, y); if (B[b + 3] < 220 || D[o + 3] >= 128) continue; for (let c = 0; c < 3; c++) r[c].push(Math.log((D[o + c] + 8) / (B[b + c] + 8))); }
  const med = r.map((a) => (a.length ? a.sort((p, q) => p - q)[a.length >> 1] : 0));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = y * W + x, o = 4 * k, b = at(x, y); if (D[o + 3] > 0) continue;
    if (D[o] === B[b] && D[o + 1] === B[b + 1] && D[o + 2] === B[b + 2]) { base.data[o + 3] = B[b + 3]; continue; }
    const R = D[o], G = D[o + 1], L = D[o + 2], skinlike = R > 110 && R > 1.12 * G && G > 1.02 * L;
    const same = [0, 1, 2].every((c) => Math.abs(Math.log((D[o + c] + 8) / (B[b + c] + 8)) - med[c]) < 0.3);
    if (same) base.data[o + 3] = B[b + 3]; else if (skinlike) base.data[o + 3] = 255; else keep[k] = 1;   // (the eyes' rims, brows and lips as the bare head has them)
  }
  // (specks of it left out: strays of hair at the temples, not clothes)
  const seen = new Uint8Array(W * H), least = (W * H) / 1500;
  for (let i = 0; i < keep.length; i++) {
    if (!keep[i] || seen[i]) continue;
    const st = [i]; seen[i] = 1;
    for (let n = 0; n < st.length; n++) { const p = st[n], x = p % W; for (const q of [x ? p - 1 : -1, x < W - 1 ? p + 1 : -1, p - W, p + W]) if (q >= 0 && q < keep.length && keep[q] && !seen[q]) { seen[q] = 1; st.push(q); } }
    if (st.length < least) for (const p of st) keep[p] = 0;
  }
  return { base, keep };
}
// the lips' outline, round from one corner
const LIP_LINE = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146];

const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const enc = (c) => 255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.max(0, c) ** (1 / 2.4) - 0.055);
const LIN = new Float32Array(256).map((_, i) => lin(i));

/**
 * The head texture with the face baked in from three photos. av: the Avatar; data: its body's entry
 * in head-landmarks.json (the face-on frame for erasing the avatar's facial hair); anchors: its
 * step A anchors; Q: the head warped at full likeness (warpToFace, strength 1) with Q.info.sim;
 * rec: the step B solve ({ poses: [{ R, t }], f }); photos: per view { pixels: ImageData of a crop,
 * crop: [x0, y0], W, H (the full frame), lm: [[x, y, z]] in the full frame }; tint: the skin tint (per
 * channel) the avatar is shown with; opts.marks: its hand marks (js/head-marks.js); opts.fixes: the capture's patches
 * of bad colouring put right (js/face-fixes.js). Returns { [material index]: ImageBitmap }, or null.
 */
export async function bakeFace3d(av, data, anchors, Q, rec, photos, tint = null, opts = {}) {
  opts = { lid: 0.5, shade: 1, detail: 1.5, ...opts };
  const ms = { t0: performance.now() }, mark = (k) => { ms[k] = Math.round(performance.now() - ms.t0); };
  const mesh = av.mesh, mi = mesh.materials.findIndex((m, i) => /head/i.test(m.name) && !(m.flags & 2) && av.skinPixels?.[i]);
  const sim = Q?.info?.sim;
  if (mi < 0 || !sim || !rec?.poses || photos?.length !== rec.poses.length) return null;
  const base0 = opts.base || av.skinPixels[mi], W = base0.width, H = base0.height, base = new ImageData(new Uint8ClampedArray(base0.data), W, H);
  const P = mesh.position, U = mesh.uv, mat = mesh.materials[mi];
  const tris = [];
  for (let t = mat.first; t < mat.first + mat.count; t += 3) tris.push([mesh.index[t], mesh.index[t + 1], mesh.index[t + 2]]);
  const verts = [...new Set(tris.flat())];

  // the avatar's own brows and beard, erased to skin (in its face-on frame, as face-texture.js does)
  {
    const [ax, ay] = data.axes, s = data.scale, az = data.side?.az || [ay[1] * ax[2] - ay[2] * ax[1], ay[2] * ax[0] - ay[0] * ax[2], ay[0] * ax[1] - ay[1] * ax[0]];
    // each landmark's vertex: the nearest corner of its step A anchor (the old nearest-vertex data put one
    // brow high on the forehead, and erasing it there left a dark patch; Dave, 3 Dec)
    const vOf = (i) => { const an = anchors[i]; if (!an) return data.vertex[KEY.indexOf(i)] ?? -1; const b = [1 - an[1] - an[2], an[1], an[2]], k = b.indexOf(Math.max(...b)); return mesh.index[an[0] + k]; };
    const e1 = vOf(33), e2 = vOf(263);
    const c0 = [0, 1, 2].map((a) => (P[e1 * 3 + a] + P[e2 * 3 + a]) / 2);
    const ortho = (v) => { const d = [P[v * 3] - c0[0], P[v * 3 + 1] - c0[1], P[v * 3 + 2] - c0[2]]; return [(d[0] * ax[0] + d[1] * ax[1] + d[2] * ax[2]) / s, (d[0] * ay[0] + d[1] * ay[1] + d[2] * ay[2]) / s]; };
    const depth = (v) => (P[v * 3] - c0[0]) * az[0] + (P[v * 3 + 1] - c0[1]) * az[1] + (P[v * 3 + 2] - c0[2]) * az[2];
    const lipLine = opts.lipLine && LIP_LINE.every((i) => anchors[i]) ? LIP_LINE.map((i) => { const q = anchorPoint(mesh, P, { t: anchors[i][0], u: anchors[i][1], v: anchors[i][2] }).map((x, k) => x - c0[k]); return [ax, ay].map((e) => (q[0] * e[0] + q[1] * e[1] + q[2] * e[2]) / s); }) : null;
    eraseHair(base, tris, new Map(verts.map((v) => [v, ortho(v)])), U, W, H, ortho, vOf, depth, lipLine);
  }

  // what was marked by hand on this texture (js/head-marks.js; Dave, 21 Dec), over what the code made of it
  if (opts.marks) { const kept = applyMarks(base, base0, opts.marks); if (kept) opts.keep = opts.keep ? opts.keep.map((v, i) => v || kept[i]) : kept; }
  mark('erase');
  // each vertex in the capture's frame: X = R' (q - mb) / s + ma; its outward normal there
  const { R, s, ma, mb } = sim;
  const toX = (q) => { const d = [(q[0] - mb[0]) / s, (q[1] - mb[1]) / s, (q[2] - mb[2]) / s]; return [R[0] * d[0] + R[3] * d[1] + R[6] * d[2] + ma[0], R[1] * d[0] + R[4] * d[1] + R[7] * d[2] + ma[1], R[2] * d[0] + R[5] * d[1] + R[8] * d[2] + ma[2]]; };
  const Xv = new Map(verts.map((v) => [v, toX([Q[v * 3], Q[v * 3 + 1], Q[v * 3 + 2]])]));
  const Nv = new Map(verts.map((v) => [v, [0, 0, 0]]));
  for (const [a, b, c] of tris) {
    const A = Xv.get(a), B = Xv.get(b), C = Xv.get(c), e = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], g = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    const n = [e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]];
    for (const v of [a, b, c]) { const t = Nv.get(v); t[0] += n[0]; t[1] += n[1]; t[2] += n[2]; }
  }
  // outward: away from a point inside the head (the face's centroid pushed back along the face-on view)
  const cen = [0, 1, 2].map((k) => verts.reduce((t, v) => t + Xv.get(v)[k], 0) / verts.length);
  for (const v of verts) {
    const n = Nv.get(v), x = Xv.get(v), l = Math.hypot(...n) || 1;
    const sg = (x[0] - cen[0]) * n[0] + (x[1] - cen[1]) * n[1] + (x[2] - cen[2]) * n[2] < 0 ? -1 : 1;
    for (let k = 0; k < 3; k++) n[k] = (sg * n[k]) / l;
  }

  const bones = mesh.skeleton.bones, skipBone = bones.map((b) => / [LR]Eye$|Tongue/.test(b.name));
  const dom = (v) => { let bw = -1, bb = 0; for (let k = 0; k < 4; k++) { const w = (mesh.weights[v] >> (8 * k)) & 255; if (w > bw) { bw = w; bb = (mesh.boneIdx[v] >> (8 * k)) & 255; } } return bb; };
  const g = mesh.__warpGraph, innerV = (v) => !!(g && g.nodeOf[v] >= 0 && g.inner[g.nodeOf[v]]);
  const use = usable(photos.map((p) => ({ lm: p.lm, W: p.W, H: p.H })));
  const area = (poly) => Math.abs(poly.reduce((t, p, i) => { const q = poly[(i + 1) % poly.length]; return t + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;

  // per view: projection of each vertex, facing, the correction, a depth buffer, the outline, eyes, mouth
  const V = photos.map((ph, k) => {
    const { R: Rk, t: tk } = rec.poses[k], f = rec.f, cx = ph.W / 2 - ph.crop[0], cy = ph.H / 2 - ph.crop[1];
    const cam = (x) => [Rk[0] * x[0] + Rk[1] * x[1] + Rk[2] * x[2] + tk[0], Rk[3] * x[0] + Rk[4] * x[1] + Rk[5] * x[2] + tk[1], Rk[6] * x[0] + Rk[7] * x[1] + Rk[8] * x[2] + tk[2]];
    const proj = (p) => [(f * p[0]) / p[2] + cx, (f * p[1]) / p[2] + cy];
    const lm = ph.lm.map((p) => [p[0] - ph.crop[0], p[1] - ph.crop[1]]);
    const pv = new Map(), face = new Map();
    for (const v of verts) {
      const p = cam(Xv.get(v)), n = Nv.get(v), l = Math.hypot(...p);
      const nc = [Rk[0] * n[0] + Rk[1] * n[1] + Rk[2] * n[2], Rk[3] * n[0] + Rk[4] * n[1] + Rk[5] * n[2], Rk[6] * n[0] + Rk[7] * n[1] + Rk[8] * n[2]];
      pv.set(v, { uv: proj(p), z: p[2] }); face.set(v, -(nc[0] * p[0] + nc[1] * p[1] + nc[2] * p[2]) / l);
    }
    // the correction: landmarks as projected -> as found, on reliable points
    const src = [], dst = [];
    anchors.forEach((a, i) => {
      if (!a || i >= 468 || !use[k][i] || OVAL.includes(i) || (a[4] || 0) > 4 || i % 2) return;   // every other one: ~150 points
      const p = proj(cam(toX(anchorPoint(mesh, Q, { t: a[0], u: a[1], v: a[2] }))));
      if (src.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 2)) return;
      src.push(p); dst.push(lm[i]);
    });
    const faceW = Math.hypot(lm[454][0] - lm[234][0], lm[454][1] - lm[234][1]), cap = faceW * 0.04;
    const fix = src.length >= 20 ? tps(src, dst) : null, corr = new Map();
    let resid = 0;
    for (let j = 0; j < src.length; j++) resid += Math.hypot(src[j][0] - dst[j][0], src[j][1] - dst[j][1]);
    for (const v of verts) {
      const u = pv.get(v).uv; let c = [0, 0];
      if (fix) { const q = fix(u); c = [q[0] - u[0], q[1] - u[1]]; const l = Math.hypot(...c); if (l > cap) c = c.map((x) => (x * cap) / l); }
      corr.set(v, c);
    }
    // depth buffer at half the crop's resolution
    const IW = ph.pixels.width, IH = ph.pixels.height, ZW = Math.ceil(IW / 2), ZH = Math.ceil(IH / 2), zb = new Float32Array(ZW * ZH).fill(Infinity);
    for (const [a, b, c] of tris) {
      const A = pv.get(a), B = pv.get(b), C = pv.get(c);
      const pa = [A.uv[0] / 2, A.uv[1] / 2], pb = [B.uv[0] / 2, B.uv[1] / 2], pc = [C.uv[0] / 2, C.uv[1] / 2];
      const den = (pb[1] - pc[1]) * (pa[0] - pc[0]) + (pc[0] - pb[0]) * (pa[1] - pc[1]); if (Math.abs(den) < 1e-9) continue;
      const x0 = Math.max(0, Math.floor(Math.min(pa[0], pb[0], pc[0]))), x1 = Math.min(ZW - 1, Math.ceil(Math.max(pa[0], pb[0], pc[0])));
      const y0 = Math.max(0, Math.floor(Math.min(pa[1], pb[1], pc[1]))), y1 = Math.min(ZH - 1, Math.ceil(Math.max(pa[1], pb[1], pc[1])));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const l1 = ((pb[1] - pc[1]) * (x - pc[0]) + (pc[0] - pb[0]) * (y - pc[1])) / den, l2 = ((pc[1] - pa[1]) * (x - pc[0]) + (pa[0] - pc[0]) * (y - pc[1])) / den, l3 = 1 - l1 - l2;
        if (l1 < 0 || l2 < 0 || l3 < 0) continue;
        const z = l1 * A.z + l2 * B.z + l3 * C.z, o = y * ZW + x; if (z < zb[o]) zb[o] = z;
      }
    }
    const eyes = EYES.map((e) => e.map((i) => lm[i])), mouth = MOUTH_IN.map((i) => lm[i]);
    // up the forehead, from the brows to the top of the face's outline (10): the photo fades out over
    // the upper two thirds (a line across the forehead where it had stopped at the outline; Dave, 3 Dec)
    const brow = [0, 1].map((a) => (lm[105][a] + lm[334][a]) / 2), top = lm[10], upv = [top[0] - brow[0], top[1] - brow[1]], up2 = upv[0] ** 2 + upv[1] ** 2 || 1;
    // with your hairline known (opts.hairline: its height above the brows in brows-to-10 units), the
    // photos count fully to a little below it and fade out at it, and the outline is raised to it
    const hl = opts.hairline > 1 ? opts.hairline - 0.06 : 1, f0 = hl > 1 ? hl - 0.35 : 0.3;   // (ending just below the cards' roots, where the hair colour begins)
    const fore = (x, y) => { const u = ((x - brow[0]) * upv[0] + (y - brow[1]) * upv[1]) / up2; const t = Math.max(0, Math.min(1, (hl - u) / (hl - f0))); return t * t * (3 - 2 * t); };
    const oval = OVAL.map((i) => { const p = lm[i], u = ((p[0] - brow[0]) * upv[0] + (p[1] - brow[1]) * upv[1]) / up2; return u > 0 ? [p[0] + upv[0] * u * (hl - 1), p[1] + upv[1] * u * (hl - 1)] : p; });
    // the photo's own weight at each of its pixels (inside the outline, up the forehead, away from the
    // eye openings and an open mouth), once per photo at half its resolution, looked up per texel (Dave,
    // 4 Dec: the face picture took ~9 s to apply; measuring the distance to ~90 outline edges per texel
    // and view was 4 of the bake's 4.4 s)
    const mouthOpen = area(mouth) > faceW * faceW * 0.004, feather = faceW * 0.12, MW = Math.ceil(IW / 2), MH = Math.ceil(IH / 2), mask = new Float32Array(MW * MH);
    const eyeBox = eyes.map((e) => { const xs = e.map((p) => p[0]), ys = e.map((p) => p[1]), r = feather * opts.lid * 1.2; return [Math.min(...xs) - r, Math.min(...ys) - r, Math.max(...xs) + r, Math.max(...ys) + r]; });
    const mouthR = feather * 0.083 * 1.2, mouthBox = (() => { const xs = mouth.map((p) => p[0]), ys = mouth.map((p) => p[1]); return [Math.min(...xs) - mouthR, Math.min(...ys) - mouthR, Math.max(...xs) + mouthR, Math.max(...ys) + mouthR]; })();
    for (let my = 0; my < MH; my++) for (let mx = 0; mx < MW; mx++) {
      const x = mx * 2 + 0.5, y = my * 2 + 0.5;
      let w = fore(x, y); if (w <= 0) continue;
      w *= Math.max(0, Math.min(1, inside(oval, x, y) / feather)); if (w <= 0) continue;
      for (let e = 0; e < 2; e++) { const b = eyeBox[e]; if (x < b[0] || y < b[1] || x > b[2] || y > b[3]) continue; const t = Math.max(0, Math.min(1, -inside(eyes[e], x, y) / (feather * opts.lid) - 0.15)); w *= t * t * (3 - 2 * t); }
      if (mouthOpen && x >= mouthBox[0] && y >= mouthBox[1] && x <= mouthBox[2] && y <= mouthBox[3]) w *= Math.max(0, Math.min(1, -inside(mouth, x, y) / (feather * 0.083) + 0.2));
      mask[my * MW + mx] = w;
    }
    const maskAt = (x, y) => {                                // bilinear in the half-resolution map
      const fx = Math.max(0, Math.min(MW - 1.001, (x - 0.5) / 2)), fy = Math.max(0, Math.min(MH - 1.001, (y - 0.5) / 2)), x0 = fx | 0, y0 = fy | 0, ax = fx - x0, ay = fy - y0, o = y0 * MW + x0;
      return (mask[o] * (1 - ax) + mask[o + 1] * ax) * (1 - ay) + (mask[o + MW] * (1 - ax) + mask[o + MW + 1] * ax) * ay;
    };
    return { k, cam, proj, pv, face, corr, zb, ZW, ZH, img: ph.pixels, maskAt, feather, resid: src.length ? resid / src.length : 0, pts: src.length, eps: 0.004 };
  });

  mark('views');
  // per texel: the views' colours and weights
  const nV = V.length, painted = [];                       // [offset, weight, [linear colour per view], [weights]]
  const col = [0, 0, 0];
  const sample = (img, x, y, o) => {
    const IW = img.width, IH = img.height, px = img.data;
    x = Math.max(0, Math.min(IW - 1.001, x)); y = Math.max(0, Math.min(IH - 1.001, y));
    const x0 = x | 0, y0 = y | 0, fx = x - x0, fy = y - y0, i = (y0 * IW + x0) * 4, j = i + IW * 4;
    for (let c = 0; c < 3; c++) o[c] = (LIN[px[i + c]] * (1 - fx) + LIN[px[i + 4 + c]] * fx) * (1 - fy) + (LIN[px[j + c]] * (1 - fx) + LIN[px[j + 4 + c]] * fx) * fy;
  };
  // (how far a place is between the eyes' outer corners, 1, or outside them, 0: where the figure's own shading is wanted, below)
  const e1 = rec.X?.[33], e2 = rec.X?.[263], el = e1 && e2 ? Math.hypot(e2[0] - e1[0], e2[1] - e1[1], e2[2] - e1[2]) : 0;
  const crease = opts.lines === false || !rec.X ? () => 0 : creaseMap(rec.X, el), fold = opts.lines === false || !rec.X ? () => 0 : creaseMap(rec.X, el, FOLDS);
  const inner = (p) => (el ? 1 - Math.max(0, Math.min(1, (Math.abs([0, 1, 2].reduce((t, k) => t + (p[k] - (e1[k] + e2[k]) / 2) * (e2[k] - e1[k]), 0)) / (el * el) - 0.52) / 0.1)) : 1);
  for (const [a, b, c] of tris) {
    if (skipBone[dom(a)] || skipBone[dom(b)] || skipBone[dom(c)]) continue;
    if (innerV(a) && innerV(b) && innerV(c)) continue;     // the mouth's inside
    const ua = [U[a * 2] * W, U[a * 2 + 1] * H], ub = [U[b * 2] * W, U[b * 2 + 1] * H], uc = [U[c * 2] * W, U[c * 2 + 1] * H];
    const den = (ub[1] - uc[1]) * (ua[0] - uc[0]) + (uc[0] - ub[0]) * (ua[1] - uc[1]); if (Math.abs(den) < 1e-9) continue;
    const xa = Xv.get(a), xb = Xv.get(b), xc = Xv.get(c);
    const F = V.map((vw) => [vw.face.get(a), vw.face.get(b), vw.face.get(c)]);
    if (F.every((fs) => Math.max(...fs) < 0.15)) continue;
    const Cc = V.map((vw) => [vw.corr.get(a), vw.corr.get(b), vw.corr.get(c)]);
    const x0 = Math.max(0, Math.floor(Math.min(ua[0], ub[0], uc[0]))), x1 = Math.min(W - 1, Math.ceil(Math.max(ua[0], ub[0], uc[0])));
    const y0 = Math.max(0, Math.floor(Math.min(ua[1], ub[1], uc[1]))), y1 = Math.min(H - 1, Math.ceil(Math.max(ua[1], ub[1], uc[1])));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      if (opts.keep?.[y * W + x]) continue;                  // cloth painted into the head's texture (a wimple)
      const X = x + 0.5, Y = y + 0.5;
      const l1 = ((ub[1] - uc[1]) * (X - uc[0]) + (uc[0] - ub[0]) * (Y - uc[1])) / den, l2 = ((uc[1] - ua[1]) * (X - uc[0]) + (ua[0] - uc[0]) * (Y - uc[1])) / den, l3 = 1 - l1 - l2;
      if (l1 < -0.02 || l2 < -0.02 || l3 < -0.02) continue;
      const p = [l1 * xa[0] + l2 * xb[0] + l3 * xc[0], l1 * xa[1] + l2 * xb[1] + l3 * xc[1], l1 * xa[2] + l2 * xb[2] + l3 * xc[2]];
      const cs = [], ws = [];
      for (let k = 0; k < nV; k++) {
        const vw = V[k], fk = l1 * F[k][0] + l2 * F[k][1] + l3 * F[k][2];
        let w = Math.max(0, Math.min(1, (fk - 0.15) / 0.45)); w *= w;
        if (k === 0) w *= 1.5;
        if (w <= 0) { cs.push(null); ws.push(0); continue; }
        const pc = vw.cam(p), uv = vw.proj(pc), co = Cc[k];
        // off the photo's crop: nothing from it (the side photos had been painted onto the back of the
        // head: a band with a gap; Dave, 3 Dec)
        if (uv[0] < 0 || uv[1] < 0 || uv[0] >= vw.img.width || uv[1] >= vw.img.height) { cs.push(null); ws.push(0); continue; }
        const ix = uv[0] + l1 * co[0][0] + l2 * co[1][0] + l3 * co[2][0], iy = uv[1] + l1 * co[0][1] + l2 * co[1][1] + l3 * co[2][1];
        const zx = Math.min(vw.ZW - 1, Math.max(0, (uv[0] / 2) | 0)), zy = Math.min(vw.ZH - 1, Math.max(0, (uv[1] / 2) | 0));
        if (pc[2] > vw.zb[zy * vw.ZW + zx] + vw.eps) { cs.push(null); ws.push(0); continue; }   // hidden in this view
        w *= vw.maskAt(ix, iy);
        if (w <= 0) { cs.push(null); ws.push(0); continue; }
        sample(vw.img, ix, iy, col); cs.push([col[0], col[1], col[2]]); ws.push(w);
      }
      // only the part of the head the face-on camera sees (facing it, not hidden): the side photos add
      // colour there, never behind it
      { const v0 = V[0], f0 = l1 * F[0][0] + l2 * F[0][1] + l3 * F[0][2], pc0 = v0.cam(p), uv0 = v0.proj(pc0);
        const zx = Math.min(v0.ZW - 1, Math.max(0, (uv0[0] / 2) | 0)), zy = Math.min(v0.ZH - 1, Math.max(0, (uv0[1] / 2) | 0));
        const seen = f0 > 0 && pc0[2] <= v0.zb[zy * v0.ZW + zx] + v0.eps ? Math.min(1, f0 / 0.1) : 0;
        if (!seen) continue;
        for (let k = 1; k < nV; k++) ws[k] *= seen; }
      const sw = ws.reduce((t, w) => t + w, 0);
      if (sw <= 0) continue;
      // coverage: the best view's weight (a sum saturated early and cut the forehead's fade short; 3 Dec)
      painted.push([(y * W + x) * 4, Math.min(1, Math.max(ws[0] / 1.5, ...ws.slice(1))), cs, ws, inner(p), crease(p), fold(p)]);
    }
  }
  mark('texels');
  if (!painted.length) return null;
  // the views matched to the face-on one where both see the surface well
  const vg = V.map((vw, k) => {
    if (!k) return [1, 1, 1];
    const a = [0, 0, 0], b = [0, 0, 0]; let n = 0;
    for (const [, , cs, ws] of painted) if (ws[0] > 0.45 && ws[k] > 0.3) { for (let c = 0; c < 3; c++) { a[c] += cs[0][c]; b[c] += cs[k][c]; } n++; }
    return n > 100 ? [0, 1, 2].map((c) => Math.max(0.5, Math.min(2, a[c] / Math.max(1e-6, b[c])))) : [1, 1, 1];
  });
  // per texel, the view that shows it lightest leads (Dave, 4 Dec: in poor light a shadow in one view,
  // averaged with the others, left blotches "like scars from burns"; turning the head lights the
  // other side): each view's weight times (its lightness / the lightest's)^6, among views that see
  // the texel fairly well (a weak view at the fringe does not take over)
  // each view's own broad light taken out first, at ~1/12 of the face's width, to the face's one mean colour (Dave, 21 Dec:
  // "The texture is blotchy on the avatar's right cheek with what appears to be brown and pale areas"): with one gain for a
  // whole view, the tone stepped wherever the lead passed from one photo to another
  const even = opts.even === false ? null : evenViews(painted, vg, W, H);
  const LP = opts.lightPow ?? 6, mean = even ? even.mean : 1;
  const share = opts.inspect ? new Float32Array(painted.length * nV) : null, shine = opts.inspect ? new Uint8Array(painted.length) : null;   // (for face-tool.html: each photo's share of a texel; where glare was taken down)
  const blend = painted.map(([o, w, cs, ws0, mid, lw, fw], j) => {
    // (where a face creases, lightest by each view's broad light, not texel by texel: that wiped the dark lines out; 21 Dec)
    const wm = Math.max(...ws0), broad = (k) => (even ? 1 / Math.max(1e-3, lumOf3(even[k][3 * j], even[k][3 * j + 1], even[k][3 * j + 2])) * mean : 0);
    const Ls = ws0.map((x, k) => (!x ? 0 : even && lw === 1 ? broad(k) : (even ? broad(k) * lw : 0) + (even ? 1 - lw : 1) * (0.2126 * cs[k][0] * vg[k][0] + 0.7152 * cs[k][1] * vg[k][1] + 0.0722 * cs[k][2] * vg[k][2])));
    const Lmax = Math.max(1e-6, ...Ls.filter((_, k) => ws0[k] > 0.25 * wm));
    const ws = ws0.map((x, k) => (x ? (x * Math.min(1, Ls[k] / Lmax) ** LP) ** (1 + 2 * lw) : 0));   // (and one photo leads there: two a pixel apart blur a line)
    const sw = Math.max(1e-9, ws.reduce((t, x) => t + x, 0)), cc = [0, 0, 0];
    if (share) for (let k = 0; k < nV; k++) share[j * nV + k] = ws[k] / sw;
    for (let k = 0; k < nV; k++) if (ws[k]) for (let c = 0; c < 3; c++) cc[c] += (ws[k] * cs[k][c] * vg[k][c] * (even ? even[k][3 * j + c] : 1)) / sw;
    return [o, w, cc, mid, lw, fw];
  });
  if (opts.even !== false && opts.soften !== false) softenPatches(blend, W, H);
  mark('even');
  // and to the skin the avatar shows, region by region: the photos' own lighting (Dave's forehead was
  // darker in them than the avatar's evenly lit forehead: one gain for the whole face left a band where
  // the photos end) is replaced by the avatar's. The ratio of the avatar's tinted plain skin to the
  // photos' colour, each blurred (normalised, ~1/12 of the face's width), multiplies the photos: their
  // detail stays, their broad light goes; at the edge the two meet without a step.
  const tn = tint || [1, 1, 1];
  let bx0 = W, by0 = H, bx1 = 0, by1 = 0;
  for (const [o] of blend) { const x = (o >> 2) % W, y = ((o >> 2) / W) | 0; if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
  const R0 = Math.max(4, Math.round((bx1 - bx0) / 24));
  bx0 = Math.max(0, bx0 - 6 * R0); by0 = Math.max(0, by0 - 6 * R0); bx1 = Math.min(W - 1, bx1 + 6 * R0); by1 = Math.min(H - 1, by1 + 6 * R0);
  const BW = bx1 - bx0 + 1, BH = by1 - by0 + 1, NB = BW * BH;
  const pf = new Float32Array(NB * 4), af = new Float32Array(NB * 4);       // photo, avatar: r, g, b (weighted), weight
  // glare and deep shadow in the photos are left out of their local brightness (a glare patch on
  // Dave's forehead darkened the skin round it: a dark arc, 3 Dec)
  const plum = (cc) => 0.2126 * cc[0] + 0.7152 * cc[1] + 0.0722 * cc[2];
  const pl = blend.filter(([, w]) => w > 0.6).map(([, , cc]) => plum(cc)).sort((a2, b2) => a2 - b2), pMed = pl.length ? pl[pl.length >> 1] : 0;
  for (const [o, w, cc] of blend) {
    const L = plum(cc);
    if (pMed && (L > 1.3 * pMed || L < 0.55 * pMed)) continue;
    const x = (o >> 2) % W - bx0, y = (((o >> 2) / W) | 0) - by0, i = (y * BW + x) * 4, ww = w > 0.3 ? w : 0;
    pf[i] += cc[0] * ww; pf[i + 1] += cc[1] * ww; pf[i + 2] += cc[2] * ww; pf[i + 3] += ww;
  }
  // the avatar's plain skin, without its shaded parts (its texture darkens the eye sockets, and the
  // renderer shades them again: the face came out too dark above the eyes, Dave, 3 Dec)
  const lumOf = (o) => 0.2126 * LIN[base.data[o]] + 0.7152 * LIN[base.data[o + 1]] + 0.0722 * LIN[base.data[o + 2]];
  const ls = [];
  for (let y = 0; y < BH; y += 2) for (let x = 0; x < BW; x += 2) { const o = ((y + by0) * W + (x + bx0)) * 4; if (plainSkin(base.data[o + 3], 219)) ls.push(lumOf(o)); }
  ls.sort((a2, b2) => a2 - b2);
  const lumMed = ls.length ? ls[ls.length >> 1] : 0;
  for (let y = 0; y < BH; y++) for (let x = 0; x < BW; x++) {
    const o = ((y + by0) * W + (x + bx0)) * 4, a = base.data[o + 3];
    if (!plainSkin(a, 219) || lumOf(o) < 0.85 * lumMed) continue;     // plain, unshaded skin only
    const i = (y * BW + x) * 4;
    af[i] = LIN[base.data[o]] * tn[0]; af[i + 1] = LIN[base.data[o + 1]] * tn[1]; af[i + 2] = LIN[base.data[o + 2]] * tn[2]; af[i + 3] = 1;
  }
  const blur = (f, R0) => {                                  // box blur, twice each way (about a Gaussian)
    const t = new Float32Array(NB * 4);
    for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; y < BH; y++) {                         // across
        const acc = [0, 0, 0, 0];
        for (let x = -R0; x < BW + R0; x++) {
          const xi = x + R0; if (xi < BW) for (let c = 0; c < 4; c++) acc[c] += f[(y * BW + xi) * 4 + c];
          const xo = x - R0 - 1; if (xo >= 0) for (let c = 0; c < 4; c++) acc[c] -= f[(y * BW + xo) * 4 + c];
          if (x >= 0 && x < BW) for (let c = 0; c < 4; c++) t[(y * BW + x) * 4 + c] = acc[c];
        }
      }
      for (let x = 0; x < BW; x++) {                         // down
        const acc = [0, 0, 0, 0];
        for (let y = -R0; y < BH + R0; y++) {
          const yi = y + R0; if (yi < BH) for (let c = 0; c < 4; c++) acc[c] += t[(yi * BW + x) * 4 + c];
          const yo = y - R0 - 1; if (yo >= 0) for (let c = 0; c < 4; c++) acc[c] -= t[(yo * BW + x) * 4 + c];
          if (y >= 0 && y < BH) for (let c = 0; c < 4; c++) f[(y * BW + x) * 4 + c] = acc[c];
        }
      }
    }
  };
  // the overall gain first (where the blurred fields have little weight it is what is left)
  const A = [0, 0, 0], B = [0, 0, 0];
  let n = 0;
  for (const [o, w, cc] of blend) {
    if (w < 0.6 || !plainSkin(base.data[o + 3], 219)) continue;
    for (let c = 0; c < 3; c++) { A[c] += LIN[base.data[o + c]] * tn[c]; B[c] += cc[c]; }
    n++;
  }
  // (as low as dark skin needs: man: denim jacket's has about a tenth of a pale photo's green and blue; held at 0.3, the
  // face came out purple on him, and pale on woman: trouser suit; 21 Dec)
  const gain = n > 200 ? [0, 1, 2].map((c) => Math.max(0.01, Math.min(16, A[c] / Math.max(1e-6, B[c])))) : [1, 1, 1];
  // the photos' shading taken out at ~1/12 of the face; the avatar's tone taken at ~1/4 (its broad
  // tone only, not its eye sockets' shading)
  blur(pf, R0); blur(af, 3 * R0);
  const local = (o) => {
    const x = (o >> 2) % W - bx0, y = (((o >> 2) / W) | 0) - by0, i = (y * BW + x) * 4, wp = pf[i + 3], wa = af[i + 3];
    if (wp < 1e-3 || wa < 1e-3) return gain;
    const k = Math.min(1, Math.min(wp, wa) / (R0 * R0));   // little support: lean on the overall gain
    return [0, 1, 2].map((c) => { const r = (af[i + c] / wa) / Math.max(1e-6, pf[i + c] / wp); return Math.exp(Math.log(Math.max(Math.min(0.3, 0.4 * gain[c]), Math.min(Math.max(3, 2.5 * gain[c]), r))) * k + Math.log(gain[c]) * (1 - k)); });
  };
  mark('match');
  const out = new ImageData(new Uint8ClampedArray(base.data), W, H), d = out.data;
  // each texel's two parts kept (the avatar's skin, the photo's), so that another skin tone needs no
  // new bake (retintFace: Dave, 4 Dec, adjusting the skin tone took ~18 s, 15 of them this bake)
  const nB = blend.length, parts = { tn: tn.slice(), idx: new Int32Array(nB), B: new Float32Array(3 * nB), Q: new Float32Array(3 * nB), A: new Uint8Array(nB) };
  let pi = 0;
  for (let [o, w0, cc, mid, , fw] of blend) {
    const notSkin = 1 - base.data[o + 3] / 255, w = w0 + (1 - w0) * notSkin * Math.min(1, w0 * 3);   // the avatar's own features give way
    // the shader shows a texel as its colour times (1 + (tint - 1) x mask); the mask is kept and the
    // photo's share divided by that factor, so a part-faded texel shows exactly photo x w + tinted skin
    // x (1 - w) (clearing the mask in proportion tinted both halves halfway: a line across the forehead
    // where the photo fades out; Dave, 3 Dec)
    const gl = local(o), a = base.data[o + 3] / 255;
    // the photo's fine detail (finer than its blurred brightness: brows, creases, the edges of the lips
    // and nostrils) strengthened, in brightness only (Dave, 4 Dec: "boost the texture details a little")
    // (the folds beside the mouth, wide and soft, more: they came out at half what the photo shows; 21 Dec)
    if (opts.detail !== 1 || fw) {
      const x = (o >> 2) % W - bx0, y = (((o >> 2) / W) | 0) - by0, i = (y * BW + x) * 4, wp = pf[i + 3];
      if (wp > 1e-3) { const m = plum([pf[i] / wp, pf[i + 1] / wp, pf[i + 2] / wp]), r = Math.max(0.4, Math.min(2, plum(cc) / Math.max(1e-6, m))); const k = r ** (opts.detail - 1 + (opts.fold ?? 0.9) * fw); cc = cc.map((x2) => x2 * k); }
    }
    // what glare is left: no brighter than 1.2 x the skin's tone there
    { const x = (o >> 2) % W - bx0, y = (((o >> 2) / W) | 0) - by0, i = (y * BW + x) * 4, wa = af[i + 3];
      if (wa > 1e-3) {
        const tl = plum([af[i] / wa, af[i + 1] / wa, af[i + 2] / wa]), Lc = plum([cc[0] * gl[0], cc[1] * gl[1], cc[2] * gl[2]]);
        if (Lc > 1.2 * tl) { const k = (1.2 * tl) / Lc; cc = cc.map((x2) => x2 * k); }
        // (and in the skin's own hue: glare is the lamp's white, which the match to the skin had turned orange; 21 Dec)
        if (shine && Lc > 1.08 * tl) shine[pi] = 1;
        if (Lc > 1.08 * tl) { const g = Math.min(1, (Lc / tl - 1.08) / 0.2), f = Math.min(1.2, Lc / tl); cc = cc.map((x2, c) => x2 * (1 - g) + (g * f * af[i + c]) / wa / Math.max(1e-6, gl[c])); }
        // in the fringe, where the photos fade out, nothing darker than 0.8 x the skin (the hairline's
        // shadow or hair had left a dark rim at the top of the forehead)
        else if (w0 < 0.9 && Lc < 0.8 * tl) { const k = (0.8 * tl) / Math.max(1e-6, Lc); cc = cc.map((x2) => x2 * k); }
        // the avatar's own shading (its texture darker than its plain skin round it: eye sockets, lid
        // creases, lash lines, nostrils, the corners of the mouth) kept over the photo: your colour and
        // detail, its light (Dave, 4 Dec: with both lights taken out the face looked flat, the eyes staring); between the eyes'
        // outer corners only: further out it was his sideburns' brown, "the brown stain in front of the ears" (Dave, 21 Dec)
        if (opts.shade > 0) { const ta = plum([LIN[base.data[o]] * tn[0], LIN[base.data[o + 1]] * tn[1], LIN[base.data[o + 2]] * tn[2]]), r = Math.max(0.3, Math.min(1, ta / Math.max(1e-6, tl))); if (r < 1 && mid > 0) cc = cc.map((x2) => x2 * r ** (opts.shade * mid)); } } }
    parts.idx[pi] = o; parts.A[pi] = base.data[o + 3];
    for (let c = 0; c < 3; c++) {
      const T = 1 + (tn[c] - 1) * a, Bc = LIN[d[o + c]] * (1 - w), Qc = cc[c] * gl[c] * w;
      parts.B[3 * pi + c] = Bc; parts.Q[3 * pi + c] = Qc;
      d[o + c] = Math.min(255, Math.round(enc(Bc + Qc / T)));
    }
    pi++;
  }
  // the patches put right by hand, last (js/face-fixes.js), with each texel's place on the face in the capture's frame
  let pos = null; const ff = opts.marks?.fix, cf = opts.fixes, leave = opts.keep ? (i) => opts.keep[i] : null, plain = opts.inspect ? { image: new Uint8ClampedArray(d), B: parts.B.slice(), Q: parts.Q.slice(), A: parts.A.slice() } : null;
  if (cf?.length || opts.inspect) {
    pos = new Float32Array(3 * W * H).fill(NaN);
    for (const [a, b, c] of tris) {
      if (skipBone[dom(a)] || skipBone[dom(b)] || skipBone[dom(c)] || (innerV(a) && innerV(b) && innerV(c))) continue;
      const ua = [U[a * 2] * W, U[a * 2 + 1] * H], ub = [U[b * 2] * W, U[b * 2 + 1] * H], uc = [U[c * 2] * W, U[c * 2 + 1] * H], den = (ub[1] - uc[1]) * (ua[0] - uc[0]) + (uc[0] - ub[0]) * (ua[1] - uc[1]); if (Math.abs(den) < 1e-9) continue;
      const xa = Xv.get(a), xb = Xv.get(b), xc = Xv.get(c), x0 = Math.max(0, Math.floor(Math.min(ua[0], ub[0], uc[0]))), x1 = Math.min(W - 1, Math.ceil(Math.max(ua[0], ub[0], uc[0]))), y0 = Math.max(0, Math.floor(Math.min(ua[1], ub[1], uc[1]))), y1 = Math.min(H - 1, Math.ceil(Math.max(ua[1], ub[1], uc[1])));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const X = x + 0.5, Y = y + 0.5, l1 = ((ub[1] - uc[1]) * (X - uc[0]) + (uc[0] - ub[0]) * (Y - uc[1])) / den, l2 = ((uc[1] - ua[1]) * (X - uc[0]) + (ua[0] - uc[0]) * (Y - uc[1])) / den, l3 = 1 - l1 - l2;
        if (l1 < -0.02 || l2 < -0.02 || l3 < -0.02) continue;
        const o = 3 * (y * W + x); for (let k = 0; k < 3; k++) pos[o + k] = l1 * xa[k] + l2 * xb[k] + l3 * xc[k];
      }
    }
  }
  if (ff?.length || cf?.length) applyFixes(out, parts, tn, ff, cf, pos, leave);
  mark('out');
  const bmp = await bitmapOf(out);
  const res = { [mi]: bmp };
  const wmap = new Float32Array(W * H); for (const [o, w] of blend) wmap[o >> 2] = w;   // for inspection
  Object.defineProperty(res, 'info', { value: { ms, erased: base, wmap, parts, texels: painted.length, gain, viewGain: vg, resid: V.map((v) => +v.resid.toFixed(2)), pts: V.map((v) => v.pts), image: out } });
  // (for the tool: where each vertex falls in each photo's crop, how far off and how squarely seen)
  if (opts.inspect) Object.assign(res.info, { pos, plain, tn: tn.slice(), leave, share, shine, nV, keep: opts.keep || null, before: base0, inPhoto: V.map((v) => ({ uv: new Map(verts.map((i) => { const p = v.pv.get(i).uv, c = v.corr.get(i); return [i, [p[0] + c[0], p[1] + c[1]]]; })), z: new Map(verts.map((i) => [i, v.pv.get(i).z])), face: v.face })) });
  return res;
}

/**
 * Blurred colour fields over the painted texels, on a coarse grid (cells a quarter of the blur's radius) read back between
 * its cells: quick on a 2048 texture. each(add): calls add(texel's byte offset, r, g, b, weight). -> (offset, out) => the
 * weight there (0-1, the share of the blur's window), the mean colour in out.
 */
function blurField(box, W, R, each) {
  const q = Math.max(1, Math.floor(R / 4)), r = Math.max(1, Math.round(R / q)), w = Math.ceil(box.w / q) + 2, h = Math.ceil(box.h / q) + 2, F = [0, 1, 2, 3].map(() => new Float64Array(w * h));
  each((o, a, b, c, u) => { const i = (((((o >> 2) / W | 0) - box.y) / q | 0) + 1) * w + ((((o >> 2) % W) - box.x) / q | 0) + 1; F[0][i] += a * u; F[1][i] += b * u; F[2][i] += c * u; F[3][i] += u; });
  const t = new Float64Array(w * h);                          // (a box blur by running sums, twice each way)
  for (const f of F) for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < h; y++) { let a = 0; for (let x = -r; x < w; x++) { if (x + r < w) a += f[y * w + x + r]; if (x - r - 1 >= 0) a -= f[y * w + x - r - 1]; if (x >= 0) t[y * w + x] = a; } }
    for (let x = 0; x < w; x++) { let a = 0; for (let y = -r; y < h; y++) { if (y + r < h) a += t[(y + r) * w + x]; if (y - r - 1 >= 0) a -= t[(y - r - 1) * w + x]; if (y >= 0) f[y * w + x] = a; } }
  }
  const full = (2 * r + 1) ** 4 * q * q;
  return (o, out) => {
    const gx = ((o >> 2) % W - box.x + 0.5) / q + 0.5, gy = (((o >> 2) / W | 0) - box.y + 0.5) / q + 0.5, x = Math.min(w - 2, gx | 0), y = Math.min(h - 2, gy | 0), fx = gx - x, fy = gy - y, i = y * w + x;
    const m = (f) => (f[i] * (1 - fx) + f[i + 1] * fx) * (1 - fy) + (f[i + w] * (1 - fx) + f[i + w + 1] * fx) * fy, u = m(F[3]);
    for (let c = 0; c < 3; c++) out[c] = u > 1e-9 ? m(F[c]) / u : 0;
    return u / full;
  };
}
const texelBox = (list, W, H) => {
  let x0 = W, y0 = H, x1 = 0, y1 = 0;
  for (const [o] of list) { const x = (o >> 2) % W, y = ((o >> 2) / W) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
};
const lumOf3 = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/**
 * The photos' faint patches of light and shade on plain skin (between ~1/50 and ~1/12 of the face's width) mostly taken out,
 * in each colour: up to about 15% lighter or darker than round them. Stronger ones are features (brows, lips, creases) and
 * stay, as does everything finer. The detail boost had made scars of them. (Dave, 21 Dec)
 */
function softenPatches(blend, W, H) {
  const box = texelBox(blend, W, H), each = (add) => { for (const [o, u, cc] of blend) add(o, cc[0], cc[1], cc[2], u); };
  const A = blurField(box, W, Math.max(4, Math.round(box.w / 24)), each), B = blurField(box, W, Math.max(1, Math.round(box.w / 100)), each), a = [0, 0, 0], b = [0, 0, 0], q = [0, 0, 0];
  for (const t of blend) {
    if (!(A(t[0], a) > 1e-6) || !(B(t[0], b) > 1e-6)) continue;
    for (let c = 0; c < 3; c++) q[c] = Math.log(Math.max(1e-6, a[c]) / Math.max(1e-6, b[c]));
    const k = 0.85 * Math.max(0, Math.min(1, (0.4 - Math.abs(lumOf3(...q))) / 0.22)) * (1 - (t[4] || 0));
    if (k > 0) t[2] = t[2].map((v, c) => v * Math.exp(k * Math.max(-0.3, Math.min(0.3, q[c]))));
  }
}

// Where a face creases with age, along the landmarks: [how far to either side, in eye widths (33 to 263, about 9 cm)], points.
const FOLDS = [
  [0.075, 129, 203, 206, 216, 212], [0.075, 358, 423, 426, 436, 432],                       // from the nose past the corners of the mouth
  [0.05, 61, 43, 106], [0.05, 291, 273, 335],                                               // down from them
];
const CREASES = [
  ...FOLDS,
  [0.085, 226, 31, 228, 229, 230, 231, 232, 233, 244], [0.085, 446, 261, 448, 449, 450, 451, 452, 453, 464],   // under the eyes
  [0.06, 130, 226, 35], [0.06, 359, 446, 265],                                              // beside them
  [0.09, 9, 8, 168], [0.06, 107, 55], [0.06, 336, 285],                                     // between the brows
  [0.12, 104, 69, 108, 151, 337, 299, 333],                                                 // across the forehead
];
/** How far a place on the face (the capture's frame) is where faces crease: 1 there, 0 well away. X: the 478 points; el: the eyes' width. */
function creaseMap(X, el, where = CREASES) {
  const segs = where.flatMap(([r, ...ids]) => ids.slice(1).map((b, i) => { const p = X[ids[i]], q = X[b], d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]]; return { p, d, l: d[0] ** 2 + d[1] ** 2 + d[2] ** 2 || 1e-12, r: r * el }; }));
  return (x) => {
    let best = 0;
    for (const { p, d, l, r } of segs) {
      const a = x[0] - p[0], b = x[1] - p[1], c = x[2] - p[2], t = Math.max(0, Math.min(1, (a * d[0] + b * d[1] + c * d[2]) / l)), e = Math.sqrt((a - t * d[0]) ** 2 + (b - t * d[1]) ** 2 + (c - t * d[2]) ** 2) / r;
      const u = Math.max(0, Math.min(1, (1.5 - e) / 0.8)), v = u * u * (3 - 2 * u); if (v > best) best = v;
    }
    return best;
  };
}

/** Per view, per painted texel, what takes the view's broad light out: the face's mean colour over the view's own local one. */
function evenViews(painted, vg, W, H) {
  // the face's mean colour: of the face-on view's well-seen texels
  const M = [0, 0, 0]; let n = 0;
  for (const [, , cs, ws] of painted) if (ws[0] > 0.45) { for (let c = 0; c < 3; c++) M[c] += cs[0][c]; n++; }
  if (n < 200) return null;
  for (let c = 0; c < 3; c++) M[c] /= n;
  const box = texelBox(painted, W, H), ML = lumOf3(...M), R = Math.max(4, Math.round(box.w / 24)), m = [0, 0, 0];
  const all = vg.map((g, k) => {
    const out = new Float32Array(painted.length * 3).fill(1);
    const F = blurField(box, W, R, (add) => {
      for (const [o, , cs, ws] of painted) {
        if (!(ws[k] > 0)) continue;
        const a = cs[k][0] * g[0], b = cs[k][1] * g[1], c = cs[k][2] * g[2], L = lumOf3(a, b, c) / ML;
        const u = ws[k] * Math.max(0, Math.min(1, (L - 0.3) / 0.2, (1.7 - L) / 0.3));   // (glare, brows and nostrils out of the local mean, by degrees)
        if (u > 0) add(o, a, b, c, u);
      }
    });
    painted.forEach(([o, , , ws], j) => {
      if (!(ws[k] > 0)) return;
      const t = Math.min(1, F(o, m) / 0.05);
      if (t > 0) for (let c = 0; c < 3; c++) out[3 * j + c] = Math.max(0.33, Math.min(3, M[c] / Math.max(1e-6, m[c]))) ** t;
    });
    return out;
  });
  all.mean = ML; return all;
}

/**
 * The face bake for another skin tone without baking again: the photo's part follows the tint (it was
 * matched to the avatar's tinted skin: the local gain scales with it), and is divided by what the
 * shader multiplies the texel by (1 + (tint - 1) x mask). image: the bake's ImageData; parts: its
 * info.parts; tint: the new one. -> a new ImageData.
 */
export function retintFace(image, parts, tint) {
  const out = new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), d = out.data, { idx, B, Q, A, tn } = parts;
  const k = [0, 1, 2].map((c) => tint[c] / Math.max(1e-6, tn[c]));
  for (let i = 0; i < idx.length; i++) {
    const o = idx[i], a = A[i] / 255;
    for (let c = 0; c < 3; c++) d[o + c] = Math.min(255, Math.round(enc(B[3 * i + c] + (Q[3 * i + c] * k[c]) / (1 + (tint[c] - 1) * a))));
  }
  return out;
}

/**
 * The texels of a finished head texture that are still the face bake's own (not painted over since:
 * the scalp, the hair), as a mask over parts.idx. final: the finished texture made from faceImage.
 */
export function faceMask(final, faceImage, parts) {
  const f = final.data, g = faceImage.data, { idx } = parts, m = new Uint8Array(idx.length);
  for (let i = 0; i < idx.length; i++) { const o = idx[i]; m[i] = f[o] === g[o] && f[o + 1] === g[o + 1] && f[o + 2] === g[o + 2] ? 1 : 0; }
  return m;
}
/** A finished head texture with its face (mask: faceMask) re-tinted for another skin tone, the rest kept
 *  (Dave, 4 Dec: the scalp and hair repainted only once the sliders rest). -> a new ImageData. */
export function retintOver(final, parts, mask, tint) {
  const out = new ImageData(new Uint8ClampedArray(final.data), final.width, final.height), d = out.data, { idx, B, Q, A, tn } = parts;
  const k = [0, 1, 2].map((c) => tint[c] / Math.max(1e-6, tn[c]));
  for (let i = 0; i < idx.length; i++) {
    if (!mask[i]) continue;
    const o = idx[i], a = A[i] / 255;
    for (let c = 0; c < 3; c++) d[o + c] = Math.min(255, Math.round(enc(B[3 * i + c] + (Q[3 * i + c] * k[c]) / (1 + (tint[c] - 1) * a))));
  }
  return out;
}
