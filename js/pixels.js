// Bitmaps with the pixels they were made from. A figure's picture has its skin's mask in alpha, 0 over the clothes, and Safari's engine (every browser
// on an iPad or iPhone) multiplies a bitmap's colours by its alpha for all that premultiplyAlpha: 'none' asks: the clothes came out black (Dave,
// 23 Dec, on a 9th generation iPad; gpu-check.html shows it). So the renderer (js/mesh-gpu.js) writes these pixels to the graphics card itself.
const SOURCE = new WeakMap();
/** A bitmap of an ImageData, its pixels remembered (not to be changed after). */
export async function bitmapOf(im) {
  const b = await createImageBitmap(im, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  SOURCE.set(b, im);
  return b;
}
// How a picture was made, to make it again exactly (js/dress-worker.js keeps finished figures): from pixels, or from a file ({ im | url, opts }).
const MADE = new WeakMap(), SHARED = new WeakSet();
export const made = (b, how) => { if (b) MADE.set(b, how); return b; };
export const madeOf = (b) => (SOURCE.has(b) ? { im: SOURCE.get(b) } : MADE.get(b) ?? null);
export async function remake(how) {
  if (how.im && !how.opts) return bitmapOf(how.im);
  if (how.im) return made(await createImageBitmap(how.im), how);
  const r = await fetch(how.url); if (!r.ok) throw new Error(`${how.url}: HTTP ${r.status}`);
  return made(await createImageBitmap(await r.blob(), how.opts), how);
}
/** Pictures and pixels a cache holds: not to be handed over to another thread. */
export const share = (x) => { if (x) SHARED.add(x); return x; };
export const isShared = (x) => SHARED.has(x);
export const recordSource = (bitmap, im) => { if (bitmap && im) SOURCE.set(bitmap, im); };
export const sourceOf = (bitmap) => SOURCE.get(bitmap) || null;
/** The skin mask (a picture's alpha) where skin is in shadow or redder, the eyes' rims, nostrils, ears (js/avatar.js FEATURES): it takes the skin tone
 *  as all skin does, but is not plain skin: what measures a figure's skin, or tells its hair from it, leaves it out. */
export const SHADED = 254;
export const plainSkin = (a, over) => a > over && a !== SHADED;
