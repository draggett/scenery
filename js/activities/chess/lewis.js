// The Lewis-style set (Dave, 20 Dec): figures after the 12th-century Lewis chessmen, as Gemini pictured them, their
// shapes made by TripoSG and baked by py/lewis_set.py into lewis-mesh.js, painted by lewis-atlas.jpg (greyscale, so
// the side's colour tints it: bone, or stained red or black).
//   lewisMesh(type, side, palette) → Mesh (metres, foot at y = 0, front toward +z), as pieces.js's pieceMesh
//   LEWIS_ATLAS: the picture, loaded before this module is ready (null where there is no page, as in the tests);
//   lewisAtlas(side): the picture for a side (the dark side's with its contrast raised)
//   lewisHeight(type): how tall each piece stands
import { Mesh, hex } from '../props.js';
import { PALETTES } from './pieces.js';
import { LEWIS } from './lewis-mesh.js';

const b64 = (s, T) => { const b = typeof atob === 'function' ? Uint8Array.from(atob(s), (c) => c.charCodeAt(0)) : new Uint8Array(Buffer.from(s, 'base64')); return new T(b.buffer, b.byteOffset, b.byteLength / T.BYTES_PER_ELEMENT); };

export const LEWIS_ATLAS = typeof Image === 'undefined' || typeof document === 'undefined' || !document.createElement ? null : await new Promise((ok) => {
  const im = new Image(); im.onload = () => ok(im); im.onerror = () => ok(null); im.src = new URL('./lewis-atlas.jpg', import.meta.url).href;
});

/** The dark side's own copy of the picture, its contrast raised (Dave, 20 Dec: "The pieces for the black side are hard to
 *  make out … make them a little lighter in colour with a slightly stronger contrast across their texture"): the carving's
 *  hollows darker against the raised parts, so a stained piece still reads. Null where there is no page. */
export const LEWIS_ATLAS_DARK = (() => {
  if (!LEWIS_ATLAS) return null;
  const c = document.createElement('canvas'); c.width = LEWIS_ATLAS.naturalWidth; c.height = LEWIS_ATLAS.naturalHeight;
  const g = c.getContext('2d'); g.drawImage(LEWIS_ATLAS, 0, 0);
  const im = g.getImageData(0, 0, c.width, c.height), d = im.data, lut = new Uint8ClampedArray(256);
  for (let v = 0; v < 256; v++) lut[v] = Math.round(255 * Math.min(1, Math.max(0, (v / 255 - 0.62) * 1.7 + 0.78)));
  for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = lut[d[i]];
  g.putImageData(im, 0, 0);
  return c;
})();
/** The picture for a side. */
export const lewisAtlas = (side) => (side === 'b' ? LEWIS_ATLAS_DARK : LEWIS_ATLAS);

export const lewisHeight = (type) => LEWIS[type]?.h ?? 0.04;

const cache = new Map();
export function lewisMesh(type, side, palette = 'red') {
  const key = `${type}${side}${palette}`;
  if (cache.has(key)) return cache.get(key);
  const L = LEWIS[type], m = new Mesh();
  const p = b64(L.p, Int16Array), n = b64(L.n, Int8Array), uv = b64(L.uv, Uint16Array), idx = b64(L.i, Uint16Array);
  // the side's colour over the bone: the light side a little warmer than the picture; the dark side stained, a fifth of
  // the bone kept through the stain so it is lighter, and read by its own higher-contrast picture (lewisAtlas)
  const P = PALETTES[palette] || PALETTES.red, c = hex(P[side]), bone = hex(P.w);
  const col = side === 'w' ? c.map((x) => Math.min(1, x * 1.12)) : c.map((x, i) => Math.min(1, (x * 0.8 + bone[i] * 0.2) * 1.3));
  for (let v = 0; v < p.length / 3; v++) {
    m.p.push(p[v * 3] * L.q, p[v * 3 + 1] * L.q, p[v * 3 + 2] * L.q);
    m.n.push(n[v * 3] / 127, n[v * 3 + 1] / 127, n[v * 3 + 2] / 127);
    m.uv.push(uv[v * 2] / 65535, uv[v * 2 + 1] / 65535);
    m.c.push(col[0], col[1], col[2], 1);
  }
  for (const i of idx) m.i.push(i);
  cache.set(key, m);
  return m;
}
