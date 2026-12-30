// Bitmaps with the pixels they were made from. A figure's picture has its skin's mask in alpha, 0 over the clothes, and Safari's engine (every browser
// on an iPad or iPhone) multiplies a bitmap's colours by its alpha for all that premultiplyAlpha: 'none' asks: the clothes came out black (Dave,
// 23 Dec, on a 9th generation iPad; gpu-check.html shows it). So the renderer (js/mesh-gpu.js) writes these pixels to the graphics card itself.
const SOURCE = new WeakMap();
/** An iPad or iPhone (any browser there: all have Apple's engine), whose browser is stopped if it holds too much (Dave, 30 Dec). A helper thread is told by its address (?small). */
export const SMALL_CHIP = typeof navigator !== 'undefined' && ((/Apple/.test(navigator.vendor || '') && navigator.maxTouchPoints > 1) || (typeof document === 'undefined' && /[?&]small\b/.test(globalThis.location?.search || '')));
/** A bitmap of an ImageData, its pixels remembered (not to be changed after). On an iPad or iPhone something of its size in its place: the renderer takes the pixels, and the
 *  bitmaps were second copies of every figure's pictures, 16 MB for one of 2048 x 2048, in the part of the browser that draws. */
export async function bitmapOf(im) {
  if (SMALL_CHIP) { const s = { width: im.width, height: im.height }; SOURCE.set(s, im); return s; }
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
/**
 * What is not needed again (bitmaps, canvases, pixels), its memory given back at once: left to the browser it waits for the next collection, and dressing
 * one figure left 390 MB so in Safari's engine (Dave's iPad, 30 Dec: 4 GB in all, its page stopped at 2.5 GB). Nothing else may still use it.
 */
export function spent(...all) {
  for (const x of all) {
    if (!x || SHARED.has(x)) continue;
    if (typeof x.close === 'function') x.close();
    else if (typeof x.getContext === 'function') x.width = x.height = 0;
    else { const b = (x.data ?? x).buffer; if (b?.byteLength && b.transfer) b.transfer(0); }
  }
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
