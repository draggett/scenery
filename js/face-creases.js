// Your own expressions on your avatar (Dave, 22 Dec: "I want to enhance the fidelity of the real-time resemblance to my face and
// expression"; saved textures, blended by the live face, not picked one at a time). From photos of the face relaxed and making
// four expressions (expressions.html): what each changes in the skin (creases that come, lines that go), as one small picture
// laid out by the face's key points, so that it fits any figure, and how far the brows, mouth corners, cheeks and lower
// lids move. On a figure: one texture, a channel for each expression, added in the shader by how strongly the live face
// makes each, and near the camera only (js/mesh-gpu.js D.crease; js/pose-tools.js takes the movement).
import { bitmapOf } from './pixels.js';
import { tps, inside, OVAL, EYES, MOUTH_IN } from './face-texture.js';
import { BS, BS_FIRST, BS_MORE } from './face-drive.js';
import { anchorPoint } from './head-anchors.js';
import { graphOf } from './head-warp.js';
import { faceNudges } from './pose-tools.js';

export const EXPR = ['smile', 'browsup', 'frown', 'screwed'];
const TW = 400, TH = 500;                                      // one expression's picture; the face 0.72 of its width
const LIN = new Float32Array(256).map((_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const at = (bs, n) => bs[BS.indexOf(n)] || 0, two = (bs, k) => (at(bs, k + 'Left') + at(bs, k + 'Right')) / 2;
/** How strongly each expression is made, from the live values (js/face-drive.js BS order, relative to the resting face). */
const strengths = (bs) => [two(bs, 'mouthSmile'), (at(bs, 'browInnerUp') + two(bs, 'browOuterUp')) / 2, two(bs, 'browDown'), Math.max(two(bs, 'eyeSquint'), two(bs, 'cheekSquint'))];

// ---- how the head moved between two photos
const STEADY = [127, 356, 234, 454, 93, 323, 132, 361, 197, 195, 5, 4, 133, 362, 33, 263];   // the temples, by the ears, the nose, the eyes' corners: hardly moved by the face
const rot = (r) => { const a = Math.hypot(r[0], r[1], r[2]) || 1e-9, x = r[0] / a, y = r[1] / a, z = r[2] / a, c = Math.cos(a), s = Math.sin(a), t = 1 - c; return [t * x * x + c, t * x * y - s * z, t * x * z + s * y, t * x * y + s * z, t * y * y + c, t * y * z - s * x]; };
/**
 * A photo's points lm with the head's own movement since the photo base taken out: the turn, size and place that best lay
 * base's points, as a solid, on lm's steady ones in the picture (damped least squares; the finder's depths of lm itself are not
 * used: with a tipped head they read as 3-4 mm of moving brows). -> { to: [[x, y]] in base's frame, pitch (radians) }
 */
export function headFit(lm, base) {
  const U = Math.hypot(base[263][0] - base[33][0], base[263][1] - base[33][1]), m = [0, 1, 2].map((c) => STEADY.reduce((s, i) => s + base[i][c], 0) / STEADY.length);
  const B = base.map((p) => p.map((v, c) => (v - m[c]) / U)), T = lm.map((p) => [(p[0] - m[0]) / U, (p[1] - m[1]) / U]);
  const proj = (q, e, R = rot(q), s = Math.exp(q[3])) => [s * (R[0] * e[0] + R[1] * e[1] + R[2] * e[2]) + q[4], s * (R[3] * e[0] + R[4] * e[1] + R[5] * e[2]) + q[5]];
  const cost = (q) => STEADY.reduce((s, i) => { const p = proj(q, B[i]); return s + Math.log(1 + ((T[i][0] - p[0]) ** 2 + (T[i][1] - p[1]) ** 2) / 4e-4); }, 0);
  let q = [1e-4, 1e-4, 1e-4, 0, 0, 0], c0 = cost(q), damp = 1e-2;
  for (let it = 0; it < 60; it++) {
    const A = Array.from({ length: 6 }, () => new Array(7).fill(0));
    for (const i of STEADY) {
      const p = proj(q, B[i]), J = q.map((_, k) => { const n = q.slice(); n[k] += 1e-4; const u = proj(n, B[i]); return [(u[0] - p[0]) / 1e-4, (u[1] - p[1]) / 1e-4]; }), e = [T[i][0] - p[0], T[i][1] - p[1]], w = 1 / (4e-4 + e[0] ** 2 + e[1] ** 2);
      for (const c of [0, 1]) for (let a = 0; a < 6; a++) { for (let b = 0; b < 6; b++) A[a][b] += w * J[a][c] * J[b][c]; A[a][6] += w * J[a][c] * e[c]; }
    }
    for (let a = 0; a < 6; a++) A[a][a] *= 1 + damp;
    for (let a = 0; a < 6; a++) { const f = A[a][a]; for (let b = a; b < 7; b++) A[a][b] /= f; for (let r = 0; r < 6; r++) if (r !== a) { const g = A[r][a]; for (let b = a; b < 7; b++) A[r][b] -= g * A[a][b]; } }
    const n = q.map((v, a) => v + A[a][6]), c1 = cost(n); if (c1 < c0) { q = n; c0 = c1; damp /= 3; } else damp *= 5;
  }
  const s = Math.exp(q[3]);
  return { to: base.map((X, i) => { const p = proj(q, B[i]); return [X[0] + ((T[i][0] - p[0]) * U) / s, X[1] + ((T[i][1] - p[1]) * U) / s]; }), pitch: q[0] };
}

// ---- what an expression changes in the skin
const box = (f, W, H, r) => {                                   // mean over (2r + 1)², running sums
  const t = new Float32Array(W * H), u = new Float32Array(W * H);
  for (let y = 0; y < H; y++) { let v = 0, n = 0; for (let x = -r; x < W; x++) { if (x + r < W) { v += f[y * W + x + r]; n++; } if (x - r - 1 >= 0) { v -= f[y * W + x - r - 1]; n--; } if (x >= 0) t[y * W + x] = v / n; } }
  for (let x = 0; x < W; x++) { let v = 0, n = 0; for (let y = -r; y < H; y++) { if (y + r < H) { v += t[(y + r) * W + x]; n++; } if (y - r - 1 >= 0) { v -= t[(y - r - 1) * W + x]; n--; } if (y >= 0) u[y * W + x] = v / n; } }
  return u;
};
/**
 * The photo p laid out as the relaxed one, base (its points brought onto base's): { W, H, colour, diff: how much lighter or darker
 * (log) its fine detail is than base's, place(i): a key point there }. Photos: { data: ImageData of a crop, crop: [x0, y0, …], lm }.
 */
export function laidOut(p, base) {
  const W = TW, H = TH, B = base.lm, w = Math.hypot(B[454][0] - B[234][0], B[454][1] - B[234][1]), s = (0.72 * W) / w, ox = B[6][0] - W / 2 / s, oy = B[6][1] - (0.42 * H) / s;
  const ids = B.map((_, i) => i).filter((i) => i < 468 && i % 3 === 0), warp = tps(ids.map((i) => [B[i][0], B[i][1]]), ids.map((i) => [p.lm[i][0], p.lm[i][1]])), G = 8, gw = Math.ceil(W / G) + 2, grid = [];
  for (let y = 0; y <= Math.ceil(H / G) + 1; y++) for (let x = 0; x < gw; x++) grid.push(warp([ox + (x * G) / s, oy + (y * G) / s]));
  const colour = new ImageData(W, H), La = new Float32Array(W * H), Lb = new Float32Array(W * H);
  const px = (q, x, y, c) => { const D = q.data, X = Math.max(0, Math.min(D.width - 1.01, x - q.crop[0])), Y = Math.max(0, Math.min(D.height - 1.01, y - q.crop[1])), i = X | 0, j = Y | 0, a = X - i, b = Y - j, o = 4 * (j * D.width + i) + c, r = 4 * D.width; return (D.data[o] * (1 - a) + D.data[o + 4] * a) * (1 - b) + (D.data[o + r] * (1 - a) + D.data[o + r + 4] * a) * b; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (x / G) | 0, j = (y / G) | 0, a = x / G - i, b = y / G - j, k = j * gw + i, o = y * W + x, q = [0, 1].map((c) => (grid[k][c] * (1 - a) + grid[k + 1][c] * a) * (1 - b) + (grid[k + gw][c] * (1 - a) + grid[k + gw + 1][c] * a) * b);
    for (let c = 0; c < 3; c++) colour.data[4 * o + c] = px(p, q[0], q[1], c); colour.data[4 * o + 3] = 255;
    La[o] = LIN[colour.data[4 * o + 1]]; Lb[o] = LIN[Math.round(px(base, ox + x / s, oy + y / s, 1))];
  }
  const fine = (f) => { const a = box(f, W, H, 1), b = box(box(f, W, H, 12), W, H, 12); return a.map((v, i) => Math.log(Math.max(1e-3, v) / Math.max(1e-3, b[i]))); };
  const A = fine(La), R = fine(Lb), place = (i) => [(B[i][0] - ox) * s, (B[i][1] - oy) * s];
  return { W, H, colour, diff: A.map((v, i) => v - R[i]), place };
}
const along = (f, W, H, rx, ry) => { const o = new Float32Array(W * H), n = (2 * rx + 1) * (2 * ry + 1); for (let y = ry; y < H - ry; y++) for (let x = rx; x < W - rx; x++) { let v = 0; for (let q = -ry; q <= ry; q++) for (let p = -rx; p <= rx; p++) v += f[(y + q) * W + x + p]; o[y * W + x] = v / n; } return o; };
const NOSTRILS = [98, 97, 2, 326, 327, 294, 278, 1, 48, 64], ramp = (v, a, b) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
/** The key points' outline ends low on a high forehead (Dave's lines, brows raised, were at and above it): this one goes half as far again up from the brows, a little narrower, clear of the hair at the sides. */
const RISE = 0.55, raised = (place) => { const b = [105, 334].map(place), y0 = (b[0][1] + b[1][1]) / 2, top = place(10)[1], x0 = place(10)[0]; return (i) => { const p = place(i), u = Math.max(0, (y0 - p[1]) / (y0 - top)); return [x0 + (p[0] - x0) * (1 - 0.14 * Math.min(1, u) * RISE / 0.55), p[1] - u * RISE * (y0 - top)]; }; };
/** How far a place on the face counts, 0-1: inside the outline, off the eyes, the mouth and the nostrils (which move, and are not skin). -> (x, y, more: kept further off the eyes, pixels) */
export function skinAt(place) {
  const shape = (l) => l.map(place), oval = OVAL.map(raised(place)), eyes = EYES.map(shape), rest = [shape(MOUTH_IN), shape(NOSTRILS)];
  return (x, y, more = 0) => { const e = inside(oval, x, y); if (e < 8) return 0; let k = ramp(e, 8, 26); for (const h of eyes) k *= ramp(-inside(h, x, y), 5 + more, 11 + more); for (const h of rest) k *= ramp(-inside(h, x, y), 4, 10); return k; };
}
/**
 * Where each expression may change the skin: a photo of raised brows often smiles a little too. Smile: from under the eyes down, and
 * the corners of the eyes; brows up: the forehead; frown: between and just above the brows; screwed up: round the eyes and the nose's bridge.
 */
function zones(place) {
  const P = (i) => place(i), fw = P(454)[0] - P(234)[0], brow = [70, 63, 105, 66, 107, 9, 336, 296, 334, 293, 300].map(P), top = [251, 284, 332, 297, 338, 10, 109, 67, 103, 54, 21].map(raised(place));
  const fore = [...brow, ...top], mid = P(9), eyes = EYES.map((e) => e.map(P)), under = (P(230)[1] + P(450)[1]) / 2, browR = [70, 63, 105, 66, 107, 55, 65, 52, 53, 46].map(P), browL = [300, 293, 334, 296, 336, 285, 295, 282, 283, 276].map(P);
  const eyeD = (x, y) => Math.max(...eyes.map((e) => inside(e, x, y)));
  const hairs = (x, y) => 1 - 0.65 * Math.max(ramp(inside(browR, x, y), -4, 3), ramp(inside(browL, x, y), -4, 3));   // (the brows' hairs, never quite in register)
  const nose = [168, 351, 420, 279, 294, 2, 64, 49, 198, 122].map(P), oval = OVAL.map(P);   // (the nose and the face's edge turn from the light as the head moves: not lines of a smile)
  return (x, y) => {
    const h = hairs(x, y), d = -eyeD(x, y), side = Math.abs(x - mid[0]) / fw, between = 1 - ramp(Math.hypot((x - mid[0]) / 0.15, (y - mid[1] + 0.04 * fw) / 0.2) / fw, 0.6, 1);
    return [
      (1 - ramp(inside(nose, x, y), -5, 3)) * Math.max(ramp(y, under - 6, under + 12) * ramp(inside(oval, x, y), 0.06 * fw, 0.16 * fw), ramp(side, 0.3, 0.36) * ramp(-d, -0.2 * fw, -0.1 * fw) * ramp(y, mid[1] - 4, mid[1] + 10)),
      Math.max(ramp(inside(fore, x, y), -4, 10), between) * h,   // (and between the brows: a frown's lines go as they rise)
      h * between,
      h * ramp(-d, -0.17 * fw, -0.08 * fw) * ramp(y, mid[1] - 4, mid[1] + 14)
    ];
  };
}

// ---- the pack: what is kept in the browser, and goes to the others with a shared face
const relative = (b, rest) => BS.map((n) => { const z = /^eyeLook/.test(n) ? 0 : rest[n] || 0; return Math.max(0, Math.min(1, ((b[n] || 0) - z) / Math.max(0.2, 1 - z))); });   // (as js/face-drive.js FaceDriver)
/**
 * photos: { relaxed, smile, browsup, frown, screwed } ({ data, crop, lm, scores (the tracker's values, by name) }), others: more relaxed photos (tests).
 * -> { jpg: the four pictures in one, lm: the relaxed key points in one of them (x10), bs: each expression's values (x100; [] if it is missing
 * or was hardly made), mv: how far things move, mm x10 }.
 */
export async function packExpressions(photos, others = []) {
  const base = photos.relaxed; if (!base) return null;
  const c = new OffscreenCanvas(2 * TW, 2 * TH), g = c.getContext('2d'), bs = [], pic = {}; g.fillStyle = 'rgb(128,128,128)'; g.fillRect(0, 0, 2 * TW, 2 * TH);
  let place = null, zone = null, skin = null;
  for (let e = 0; e < 4; e++) {
    const p = photos[EXPR[e]], b = p && relative(p.scores, base.scores); if (!b || strengths(b)[e] < 0.06) { bs.push([]); continue; }
    bs.push(b.map((v) => Math.round(v * 100)));
    const L = laidOut(p, base); if (!place) { place = L.place; zone = zones(place); skin = skinAt(place); }
    const im = new ImageData(TW, TH), D = along(L.diff, TW, TH, ...[[1, 1], [4, 0], [0, 3], [1, 1]][e]);   // (forehead lines run across, those between the brows up and down: smoothed that way, the camera's noise goes and they stay)
    for (let y = 0; y < TH; y++) for (let x = 0; x < TW; x++) {
      const o = y * TW + x, d = D[o], k = Math.abs(d) < 0.025 ? 0 : skin(x, y, e === 3 ? 5 : 0), v = k ? Math.sign(d) * (Math.abs(d) - 0.025) * k * zone(x, y)[e] : 0;   // (under 2.5 %: the camera's noise)
      im.data[4 * o] = im.data[4 * o + 1] = im.data[4 * o + 2] = 128 + 255 * Math.max(-0.5, Math.min(0.5, v)); im.data[4 * o + 3] = 255;
    }
    g.putImageData(im, (e & 1) * TW, (e >> 1) * TH); pic[EXPR[e]] = p;
  }
  if (!place) return null;
  // how far things move, against the relaxed photo with the head tipped most alike (even after headFit, 0.1 rad reads as 2 mm at the brows)
  const plain = [base, ...others.filter((o) => { const r = relative(o.scores, base.scores); return Math.max(...strengths(r), at(r, 'jawOpen')) < 0.35; })], tip = (p) => Math.atan2(p.lm[10][2] - p.lm[152][2], p.lm[152][1] - p.lm[10][1]);
  const moved = (name) => {
    const p = pic[name]; if (!p) return () => [0, 0];
    const b = plain.reduce((a, q) => (Math.abs(tip(q) - tip(p)) < Math.abs(tip(a) - tip(p)) ? q : a)).lm, to = headFit(p.lm, b).to, k = 90 / Math.hypot(b[263][0] - b[33][0], b[263][1] - b[33][1]), r = Math.atan2(b[263][1] - b[33][1], b[263][0] - b[33][0]);
    // both sides together, each [outward, up] mm (the camera's left is the person's right)
    return (right, left) => [...right.map((i) => [i, -1]), ...left.map((i) => [i, 1])].reduce((s, [i, sg], _, l) => { const dx = to[i][0] - b[i][0], dy = to[i][1] - b[i][1]; return [s[0] + (sg * (dx * Math.cos(r) + dy * Math.sin(r)) * k) / l.length, s[1] + ((dx * Math.sin(r) - dy * Math.cos(r)) * k) / l.length]; }, [0, 0]);
  };
  const S = moved('smile'), Up = moved('browsup'), Sc = moved('screwed'), corner = S([61], [291]);
  const mv = [corner[0], corner[1], S([50, 205], [280, 425])[1], Up([107, 66], [336, 296])[1], Up([105, 63], [334, 293])[1], Sc([50, 205], [280, 425])[1], Sc([145], [374])[1]].map((v) => Math.round(10 * Math.max(-2, Math.min(12, v))));
  const blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 }), jpg = await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(blob); });
  const more = bs.map((b) => b.slice(BS_FIRST));   // (apart, so servers and pages from before 31 Dec still take the rest)
  return { jpg, more, lm: base.lm.slice(0, 468).flatMap((_, i) => place(i).map((v) => Math.round(v * 10))), bs: bs.map((b) => b.slice(0, BS_FIRST)), mv };
}
/** A pack as expected (kept here, or from someone else)? */
export function isPack(p) {
  const nums = (a, n, m) => Array.isArray(a) && a.length === n && a.every((v) => Number.isInteger(v) && Math.abs(v) <= m);
  return !!p && typeof p.jpg === 'string' && p.jpg.startsWith('data:image/jpeg;base64,') && p.jpg.length < 300000 && nums(p.lm, 936, 20000) && Array.isArray(p.bs) && p.bs.length === 4 && p.bs.every((b) => nums(b, 0, 0) || nums(b, BS_FIRST, 100)) && (p.more === undefined || (Array.isArray(p.more) && p.more.length === 4 && p.more.every((b) => nums(b, 0, 0) || nums(b, BS_MORE, 100)))) && nums(p.mv, 7, 120);
}
const KEY = 'scenery.expressions';
export function keptPack() { try { const p = JSON.parse(localStorage.getItem(KEY) || 'null'); return isPack(p) ? p : null; } catch { return null; } }
export function keepPack(p) { if (p) localStorage.setItem(KEY, JSON.stringify(p)); else localStorage.removeItem(KEY); }

// ---- on a figure
/**
 * The pack on an avatar: av.creases { map: ImageBitmap for its head's texture coordinates, slot: the head's material } and av.ownFace, its
 * strengths and movement; before renderer.addAvatar. anchors: the figure's (data/head-anchors.json). pack null: taken off.
 */
export async function wearExpressions(av, anchors, pack) {
  av.creases = av.ownFace = null; if (!pack || !anchors) return;
  const mesh = av.mesh, slot = mesh.materials.findIndex((m) => /head/i.test(m.name) && !(m.flags & 2)); if (slot < 0) return;
  const bmp = await createImageBitmap(await (await fetch(pack.jpg)).blob()), c = new OffscreenCanvas(2 * TW, 2 * TH), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
  const D = g.getImageData(0, 0, 2 * TW, 2 * TH).data, lm = (i) => [pack.lm[2 * i] / 10, pack.lm[2 * i + 1] / 10], P = mesh.position, U = mesh.uv, mat = mesh.materials[slot];
  // each vertex's place in the pictures: the flat view that best lays the figure's key points on the photo's, then what that leaves
  const from = [], to = []; anchors.forEach((a, i) => { if (!a || i >= 468 || OVAL.includes(i) || (a[4] || 0) > 4) return; from.push(anchorPoint(mesh, P, { t: a[0], u: a[1], v: a[2] })); to.push(lm(i)); });
  if (from.length < 40) return;
  const mean = [0, 1, 2].map((k) => from.reduce((s, p) => s + p[k], 0) / from.length), rows = from.map((p) => [...p.map((v, k) => (v - mean[k]) * 10), 1]), M = Array.from({ length: 4 }, () => new Array(6).fill(0));
  rows.forEach((r, j) => { for (let a = 0; a < 4; a++) { for (let b = 0; b < 4; b++) M[a][b] += r[a] * r[b]; M[a][4] += r[a] * to[j][0]; M[a][5] += r[a] * to[j][1]; } });
  for (let a = 0; a < 4; a++) M[a][a] += 1e-9;
  for (let a = 0; a < 4; a++) { const f = M[a][a]; for (let b = a; b < 6; b++) M[a][b] /= f; for (let r = 0; r < 4; r++) if (r !== a) { const h = M[r][a]; for (let b = a; b < 6; b++) M[r][b] -= h * M[a][b]; } }
  const flat = (p) => { const r = [...p.map((v, k) => (v - mean[k]) * 10), 1]; return [4, 5].map((k) => r.reduce((s, v, a) => s + v * M[a][k], 0)); };
  // what the flat view leaves, from the points near by: those that disagree with their neighbours left out (a few sit badly on some
  // figures' foreheads, and bent the lines there), and none carried on beyond the last points
  const a0 = from.map(flat), left = a0.map((p, j) => [to[j][0] - p[0], to[j][1] - p[1]]), mid = (l) => l.sort((x, y) => x - y)[l.length >> 1];
  const good = a0.map((p, j) => j).filter((j) => { const near = a0.map((q, k) => [Math.hypot(q[0] - a0[j][0], q[1] - a0[j][1]), k]).sort((x, y) => x[0] - y[0]).slice(1, 10).map((x) => x[1]); return Math.hypot(...[0, 1].map((c) => left[j][c] - mid(near.map((k) => left[k][c])))) < 9; });
  const fix = (p) => { let n = 0, x = 0, y = 0; for (const j of good) { const d2 = (a0[j][0] - p[0]) ** 2 + (a0[j][1] - p[1]) ** 2, w = Math.exp(-d2 / 300) + 1e-3 / (1 + (d2 / 900) ** 2); n += w; x += w * left[j][0]; y += w * left[j][1]; } return [p[0] + x / n, p[1] + y / n]; };
  const seen = new Map();
  const where = (v) => { let q = seen.get(v); if (!q) { const p = flat([P[3 * v], P[3 * v + 1], P[3 * v + 2]]); q = p[0] < -20 || p[1] < -20 || p[0] > TW + 20 || p[1] > TH + 20 ? [-1e4, 0] : fix(p); seen.set(v, q); } return q; };
  const own = av.skinPixels?.[slot], browY = (lm(105)[1] + lm(334)[1]) / 2 - 12, isSkin = (u, w) => (own ? own.data[4 * (Math.min(own.height - 1, (w * own.height) | 0) * own.width + Math.min(own.width - 1, (u * own.width) | 0)) + 3] / 255 : 1);   // (no creases on the figure's own painted hair)
  const S = 1024, out = new ImageData(S, S); out.data.fill(128);
  const graph = graphOf(mesh), inner = (v) => graph && graph.nodeOf[v] >= 0 && graph.inner[graph.nodeOf[v]], bone = mesh.skeleton.bones.map((b) => / [LR]Eye$|Tongue/.test(b.name)), main = (v) => { let bw = -1, bb = 0; for (let k = 0; k < 4; k++) { const w = (mesh.weights[v] >> (8 * k)) & 255; if (w > bw) { bw = w; bb = (mesh.boneIdx[v] >> (8 * k)) & 255; } } return bone[bb]; };
  const turn = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]), nose = anchors[4] || anchors[1], faces = nose ? Math.sign(turn(...[0, 1, 2].map((k) => where(mesh.index[nose[0] + k])))) : 0;   // (which way round a triangle facing us runs)
  const get = (x, y, e) => { x += (e & 1) * TW; y += (e >> 1) * TH; const i = x | 0, j = y | 0, a = x - i, b = y - j, o = 4 * (j * 2 * TW + i), r = 8 * TW; return (D[o] * (1 - a) + D[o + 4] * a) * (1 - b) + (D[o + r] * (1 - a) + D[o + r + 4] * a) * b; };
  for (let t = mat.first; t < mat.first + mat.count; t += 3) {
    const v = [mesh.index[t], mesh.index[t + 1], mesh.index[t + 2]]; if (v.every(inner) || v.some(main)) continue;
    const q = v.map(where); if (q.some((p) => p[0] < -1e3) || (faces && turn(...q) * faces <= 0)) continue;
    const u = v.map((i) => [U[2 * i] * S, U[2 * i + 1] * S]), den = (u[1][1] - u[2][1]) * (u[0][0] - u[2][0]) + (u[2][0] - u[1][0]) * (u[0][1] - u[2][1]); if (Math.abs(den) < 1e-9) continue;
    const x0 = Math.max(0, Math.floor(Math.min(u[0][0], u[1][0], u[2][0]))), x1 = Math.min(S - 1, Math.ceil(Math.max(u[0][0], u[1][0], u[2][0]))), y0 = Math.max(0, Math.floor(Math.min(u[0][1], u[1][1], u[2][1]))), y1 = Math.min(S - 1, Math.ceil(Math.max(u[0][1], u[1][1], u[2][1])));
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const X = x + 0.5, Y = y + 0.5, a = ((u[1][1] - u[2][1]) * (X - u[2][0]) + (u[2][0] - u[1][0]) * (Y - u[2][1])) / den, b = ((u[2][1] - u[0][1]) * (X - u[2][0]) + (u[0][0] - u[2][0]) * (Y - u[2][1])) / den, d = 1 - a - b; if (a < -0.02 || b < -0.02 || d < -0.02) continue;
      const px = a * q[0][0] + b * q[1][0] + d * q[2][0], py = a * q[0][1] + b * q[1][1] + d * q[2][1]; if (px < 1 || py < 1 || px > TW - 2 || py > TH - 2) continue;
      const o = 4 * (y * S + x); const k = py < browY ? isSkin(X / S, Y / S) : 1; for (let e = 0; e < 4; e++) out.data[o + e] = Math.round(128 + k * (get(px, py, e) - 128));
    }
  }
  av.creases = { slot, map: await bitmapOf(out), pixels: out };
  // the movement still wanted over what the rig makes of the photo's own values (js/pose-tools.js), at full strength
  const vals = pack.bs.map((b, e) => (b.length ? BS.map((_, i) => ((i < BS_FIRST ? b[i] : pack.more?.[e]?.[i - BS_FIRST]) || 0) / 100) : [])), made = vals.map((b) => (b.length ? strengths(b) : null)), n = (e) => (k) => (vals[e].length ? at(vals[e], k) : 0), mv = pack.mv.map((v, i) => v / 10 / [0.65, 0.65, 0.18, 0.75, 0.65, 0.18, 1][i]);   // (a bone carries that much of the skin at these places, the head the rest: much the same on all the figures)
  const rig = [0, 1, 2, 3].map((e) => faceNudges(n(e), 'Left', 1)), more = (want, has) => Math.max(0, want - has);   // (never less than the rig's own)
  // (Dave, 22 Dec: "The mouth is okay, but I can't see any changes elsewhere in the face": beside his photos the eyes did not open with the brows,
  // and a frown hardly showed. The upper lids go with the brows, 0.3 of their rise as in his photos. A frown's fall of the brows is too small to
  // measure (the resting face has its lines too), so that is set by eye, a little more than life)
  // (short: kept before the last ten values were, so what the photos had of them is not known: js/avatar.js then leaves the live ones out as far as
  // these expressions are made, or a smile's dimples would count twice)
  av.ownFace = { made, vals, values: n, short: !pack.more, add: [
    { corner: [more(mv[0], rig[0].corner[0]), more(mv[1], rig[0].corner[1]), 0], cheek: [0, more(Math.min(8, mv[2]), rig[0].cheek[1]), 0], mouthBottom: [0.5 * more(mv[0], rig[0].corner[0]), 0.4 * more(mv[1], rig[0].corner[1]), 0], lidBottom: [0, 0.8, 0] },
    { browIn: [0, more(mv[3], rig[1].browIn[1]), 0], browOut: [0, more(mv[4], rig[1].browOut[1]), 0], lidTop: [0, Math.min(3.5, 0.03 * Math.max(0, pack.mv[3])), 0] },
    { browIn: [-2.5, -3.5, 0], browOut: [0, -1.5, 0], lidTop: [0, -1.2, 0], lidBottom: [0, 0.8, 0] },
    { cheek: [0, more(Math.min(8, mv[5]), rig[3].cheek[1]), 0], lidBottom: [0, more(Math.min(3, mv[6]), rig[3].lidBottom[1]), 0], browIn: [-1, -1.5, 0] }] };
}
/**
 * How strongly the live face makes each of the four, 0-1 of how it was photographed: the mix of the four photos' own values that comes nearest
 * to the live ones. (Each by itself had a trace of a smile in a frown count as half a smile; and a least value to be whole kept a smile
 * the camera hardly notices, 0.1 for Dave, under half made.)
 */
export function exprWeights(own, bs) {
  const s = strengths(bs), A = own.made, w = [0, 0, 0, 0];
  for (let k = 0; k < 15; k++) for (let e = 0; e < 4; e++) if (A[e]) {
    let up = 0, n = 1e-6; for (let d = 0; d < 4; d++) { let left = s[d]; for (let f = 0; f < 4; f++) if (f !== e && A[f]) left -= w[f] * A[f][d]; up += left * A[e][d]; n += A[e][d] ** 2; }
    w[e] = Math.max(0, Math.min(1, up / n));
  }
  return w.map((v) => Math.max(0, Math.min(1, (v - 0.06) / 0.74)));   // (the photos are of faces made as far as they go: whole at 0.8 of that, and the camera's unrest at rest left out)
}
