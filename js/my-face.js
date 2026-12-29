// Your captured face, as the scene player and the face tool (face-tool.html) both use it: the three photos as kept in this
// browser, your skin's colour from them, and the photos painted onto a figure's head. One copy, so that what the tool shows
// is what the game does (21 Dec).
import { bakeFace3d, dressedHead, naturalSkin } from './face-bake3.js';
import { pointsInPictures } from './face-tracker.js';
import { warpToFace } from './head-warp.js';
import { marksFor } from './head-marks.js';
import { fixesFor } from './face-fixes.js';

export const srgbLin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
/** The skin's colour from texel samples (linear RGB): the mean of the lighter ones, between the 65th and
 *  92nd percentile of brightness (Dave, 4 Dec: in poor light the shaded texels made the tone too dark;
 *  the very brightest are shine). */
export function lightSkin(px) {
  if (px.length < 20) return null;
  const s = px.slice().sort((a, b) => a[0] + a[1] + a[2] - (b[0] + b[1] + b[2])), lo = Math.floor(s.length * 0.65), hi = Math.max(lo + 1, Math.floor(s.length * 0.92));
  const sum = [0, 0, 0]; for (let i = lo; i < hi; i++) for (let c = 0; c < 3; c++) sum[c] += s[i][c];
  return sum.map((x) => x / (hi - lo));
}
/** Texel samples of the skin in kept face photos (face-on and turned each way: turning, the shaded side
 *  of the face comes into the light), on the cheeks, under the eyes and the forehead. */
export function skinFromPhotos(views) {
  const px = [];
  for (const v of views || []) {
    if (!v?.pixels || !v.lm) continue;
    for (const i of [50, 280, 151, 205, 425, 9, 117, 346]) {
      const cx = Math.round(v.lm[i][0] - v.crop[0]), cy = Math.round(v.lm[i][1] - v.crop[1]);
      for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) {
        const x = cx + dx, y = cy + dy; if (x < 0 || y < 0 || x >= v.pixels.width || y >= v.pixels.height) continue;
        const o = (y * v.pixels.width + x) * 4; px.push([0, 1, 2].map((c) => srgbLin(v.pixels.data[o + c] / 255)));
      }
    }
  }
  return lightSkin(px);
}
/** The skin tone to show: settings { measured, light, warm, sat } (measured: linear RGB from the camera, or null for the body's own), ref the body's own. */
export function skinTone(skin, ref) {
  // the measured colour as a natural skin tone of the same lightness (Dave, 3 Dec: lit by his monitor,
  // the camera saw his skin blue; js/face-bake3.js naturalSkin)
  let c = [...(skin.measured ? naturalSkin(skin.measured) : ref)];
  const lum = (c[0] + c[1] + c[2]) / 3;
  c = c.map((x) => lum + (x - lum) * (1 + 0.8 * skin.sat));                 // richer / paler
  // warmer is pinker, not yellower (Dave, 4 Dec): more red, less green, blue nearly kept
  c = [c[0] * (1 + 0.16 * skin.warm), c[1] * (1 - 0.09 * skin.warm), c[2] * (1 - 0.02 * skin.warm)];
  const k = Math.pow(2, skin.light * 1.2);                                    // lighter / darker
  return c.map((x) => Math.max(0.002, x * k));
}
/** The camera's focal length (pixels) for a face cm away, the outer eye corners taken as 9 cm apart (js/face-3d.js), or null. */
export function focalAt(views, cm) { if (!(cm > 0) || !views?.[0]?.lm) return null; const L = views[0].lm; return (cm / 100) * Math.hypot(L[263][0] - L[33][0], L[263][1] - L[33][1]) / 0.09; }
/** A kept face shape (478 x 3 integers, 0.1 mm) as points, or null. */
export const unpackX = (a) => (Array.isArray(a) && a.length === 478 * 3 ? Array.from({ length: 478 }, (_, i) => [a[3 * i] / 1e4, a[3 * i + 1] / 1e4, a[3 * i + 2] / 1e4]) : null);
/**
 * A capture saved as a file (the face tool's "Save capture": one .json with the pictures in it; or a saved folder's capture.json with its three
 * pictures), as this browser keeps one: { views: three { jpg, crop, W, H, lm, f, still }, fixes }. Throws, in words for the page, if it is not one.
 */
export async function captureFromFiles(files) {
  const j = files.find((f) => /\.json$/i.test(f.name)); if (!j) throw new Error('choose the .json file');
  let rec; try { rec = JSON.parse(await j.text()); } catch { throw new Error('that file is not a face capture'); }
  const num = (a, n) => Array.isArray(a) && a.length >= n && a.slice(0, n).every(Number.isFinite), ok = (v) => v && num(v.crop, 2) && num(v.frame, 2) && v.frame.every((x) => x > 0 && x < 20000) && Array.isArray(v.landmarks) && v.landmarks.length === 478 && v.landmarks.every((q) => num(q, 3));
  if (Array.isArray(rec?.views) && rec.views.some((v) => v?.name === 'relaxed')) throw new Error('those are photos of your expressions: open them on the expressions page');
  if (!Array.isArray(rec?.views) || rec.views.length !== 3 || !rec.views.every(ok)) throw new Error('that file is not a face capture');
  const views = await Promise.all(rec.views.map(async (v) => {
    let jpg = typeof v.png === 'string' && v.png.startsWith('data:image/') ? v.png : null;
    const pic = jpg ? await (await fetch(jpg)).blob() : files.find((f) => f.name === v.image); if (!pic) throw new Error(`choose ${v.image || 'its pictures'} too`);
    const bmp = await createImageBitmap(pic).catch(() => { throw new Error('a picture in it could not be read'); });
    if (!jpg?.startsWith('data:image/jpeg')) {             // (as small as a capture made here)
      const c = new OffscreenCanvas(bmp.width, bmp.height); c.getContext('2d').drawImage(bmp, 0, 0); const b = await c.convertToBlob({ type: 'image/jpeg', quality: 0.9 });
      jpg = await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); });
    }
    return { jpg, crop: v.crop.slice(0, 2), W: v.frame[0], H: v.frame[1], lm: v.landmarks.flatMap((q) => q.slice(0, 3).map(Math.round)), f: +v.f > 0 ? +v.f : null, still: v.still ? 1 : 0 };
  }));
  return { views, fixes: rec.fixes };
}
/**
 * A capture's points found again in its own pictures (js/face-tracker.js pointsInPictures), each view changed in place: { pixels
 * or canvas, crop, lm (the frame's pixels) } -> { lm, still: 1 }. -> how far they had been off, in pixels, for each view; or null
 * (not every face found: nothing changed). Throws if the face finder cannot be loaded.
 */
export async function pointsFromPhotos(views) {
  const found = await pointsInPictures(views.map((v) => v.pixels || v.canvas)); if (!found.every(Boolean)) return null;
  return views.map((v, k) => {
    const lm = found[k].map((p) => [p[0] + v.crop[0], p[1] + v.crop[1], p[2]]), mid = (a) => { const s = lm.slice(0, 468).map((p, i) => p[a] - v.lm[i][a]).sort((x, y) => x - y); return s[s.length >> 1]; };
    const off = Math.hypot(mid(0), mid(1)); v.lm = lm; v.still = 1; return off;
  });
}
export async function photos3FromStore(views) {
  if (!Array.isArray(views) || views.length !== 3) return null;
  return Promise.all(views.map(async (v) => {
    const bmp = await createImageBitmap(await (await fetch(v.jpg)).blob());
    const c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
    const lm = Array.from({ length: 478 }, (_, i) => [v.lm[3 * i], v.lm[3 * i + 1], v.lm[3 * i + 2]]);
    return { pixels: g.getImageData(0, 0, bmp.width, bmp.height), crop: v.crop, W: v.W, H: v.H, lm, jpg: v.jpg, f: +v.f > 0 ? +v.f : null, still: v.still ? 1 : 0 };
  }));
}
/**
 * The three photos painted onto a figure's head texture. d, an: its measurements (data/head-landmarks.json, head-anchors.json);
 * rec: the face in 3D (js/face-3d.js); tint: the skin tint; the figure's hand marks and the capture's patches are used unless opts.marks, opts.fixes say otherwise. -> bakeFace3d's result, or null.
 */
export async function paintFace(av, d, an, rec, views3, tint, opts = {}) {
  const Q = warpToFace(av.mesh, an.anchors, rec.X, 1, { boost: { nose: 1, lips: 1 } });   // (the photos through the head as measured: the paint stays on the surface as it is shaped)
  if (!Q) return null;
  const hi = av.mesh.materials.findIndex((m) => /head/i.test(m.name) && !(m.flags & 2));
  return bakeFace3d(av, d, an.anchors, Q, rec, views3, tint, { marks: await marksFor(av), fixes: fixesFor(views3), ...(av.base === 'sports_male_01' || av.skinRef[1] < 0.15 ? { lipLine: true } : {}), ...(av.headBare ? dressedHead(av.headBare, av.skinPixels[hi], av.outfit?.beard) : {}), ...opts });
}
