/**
 * Our own figures that are only ever drawn (an activity's or a world's: the monk at chess, the minstrels, the guests in the alehouse; the park's walkers, dancers and
 * people on its benches), finished beforehand:
 * their shape, and their pictures as blocks for the graphics chip (js/blocks.js). Nothing is painted, dressed or halved when they come, and they take a quarter
 * of the memory (Dave, 31 Dec: "The iPad looks fine, start on the castle's figures"). Made by tools/figure-blocks.mjs, for the looks and bodies named there:
 *   data/blocks/figures/index.json        { figures: { name: { wear, from: { file: its sum } } } }
 *   data/blocks/figures/<name>/shape.bin  everything but the pictures (pack, below), <material>.blocks and skirt.blocks
 * Kept only as Brotli (.br): a browser that doesn't take it (Safari over plain http) is told there is none, and the figure is made as it used to be.
 */
import { Avatar, OUTFITS } from './avatar.js';
import { ASTC, BC, fetchBlocks, packPicture } from './blocks.js';
import { SMALL_CHIP, sourceOf } from './pixels.js';

const DIR = 'data/blocks/figures/', KINDS = { Float32Array, Uint32Array, Uint16Array, Int32Array, Uint8Array };
/** Plain values with typed arrays among them -> bytes: how long the JSON is (u32), the JSON (an array as { $: [kind, where, how many] }), the arrays. */
export function pack(value) {
  const parts = []; let at = 0;
  const text = JSON.stringify(value, (k, v) => { if (!ArrayBuffer.isView(v)) return v; if (!KINDS[v.constructor.name]) throw new Error(`${k}: ${v.constructor.name}`); const q = { $: [v.constructor.name, at, v.length] }; parts.push([at, new Uint8Array(v.buffer, v.byteOffset, v.byteLength)]); at += (v.byteLength + 3) & ~3; return q; });
  const json = new TextEncoder().encode(text), start = (4 + json.length + 3) & ~3, out = new Uint8Array(start + at);
  new DataView(out.buffer).setUint32(0, json.length, true); out.set(json, 4); for (const [o, b] of parts) out.set(b, start + o);
  return out;
}
export function unpack(buffer) {
  const n = new DataView(buffer).getUint32(0, true), start = (4 + n + 3) & ~3;
  return JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, n)), (_, v) => (v?.$ ? new KINDS[v.$[0]](buffer.slice(start + v.$[1], start + v.$[1] + v.$[2] * KINDS[v.$[0]].BYTES_PER_ELEMENT)) : v));
}

const FIELDS = ['body', 'skinRef', 'base', 'headFrom', 'headShift', 'bald', 'cacheKey'];
/** A finished figure (js/wardrobe.js) as its files: { name: bytes }. */
export function filesOf(av) {
  const out = {}, slots = [], of = new Map(), pixels = (im) => { const s = sourceOf(im); if (s) return s; const x = new OffscreenCanvas(im.width, im.height).getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0); return x.getImageData(0, 0, im.width, im.height); };
  av.images.forEach((im, i) => {
    if (!im) return void (slots[i] = null);
    // (hair cards are see-through by their alpha, not marked where they are skin; as blocks they look the same, seen near: 31 Dec)
    if (!of.has(im)) { of.set(im, `${i}.blocks`); out[`${i}.blocks`] = packPicture(pixels(im), { turned: !(av.mesh.materials[i].flags & 2) }); }
    slots[i] = of.get(im);
  });
  if (av.skirtImage) out['skirt.blocks'] = packPicture(pixels(av.skirtImage));
  const d = { mesh: av.mesh, slots, skirt: !!av.skirtImage, colour: av.outfit?.skirt?.colour ?? null }; for (const k of FIELDS) if (av[k] !== undefined) d[k] = av[k];
  out['shape.bin'] = pack(d); return out;
}

let list = null, none = false; const coming = new Map(), OFF = /[?&]blocks=0\b/.test(globalThis.location?.search ?? ''), SMALL = SMALL_CHIP || /[?&]small\b/.test(globalThis.location?.search ?? '');
/** What a figure is made of, shared by those who ask for it at about the same time (a crowd has several of each), then let go: the renderer keeps its textures. */
function parts(name) {
  let c = coming.get(name);
  if (!c) {
    const dir = `${DIR}${name}/`, get = (f, most) => fetchBlocks(dir + f, { most }).then((q) => Object.assign(q, { close() {} }));   // (not closed by one while another is still to be drawn)
    c = { made: (async () => {
      const r = await fetch(`${dir}shape.bin`); if (!r.ok) { none = true; return null; }   // (a browser that doesn't take Brotli: none of them)
      const d = unpack(await r.arrayBuffer()), files = [...new Set(d.slots.filter(Boolean))], got = await Promise.all(files.map((f) => get(f, SMALL ? 1024 : Infinity)));
      return { d, images: d.slots.map((s) => (s ? got[files.indexOf(s)] : null)), skirt: d.skirt ? await get('skirt.blocks') : undefined };
    })() };
    coming.set(name, c); c.made.catch(() => coming.delete(name));
  }
  clearTimeout(c.rest); c.rest = setTimeout(() => { if (coming.get(name) === c) coming.delete(name); }, 10000); c.rest.unref?.();
  return c.made;
}
/**
 * The figure of a look (js/looks.js) or a body (js/avatar.js BODIES), or null: not made, or not to be had here (then the caller makes it; ?blocks=0: never).
 * On an iPad the pictures of skin and clothes are 1024 at most. Nothing can be painted on it.
 */
export async function blockFigure(name, device) {
  if (none || OFF || !(device.features.has(ASTC) || device.features.has(BC))) return null;
  try {
    const all = await (list ??= fetch(`${DIR}index.json`).then((r) => (r.ok ? r.json() : { figures: {} }))); if (none || !Object.hasOwn(all.figures, name)) return null;
    const p = await parts(name); if (!p) return null; const { d, images, skirt } = p;
    const O = OUTFITS[d.body], av = new Avatar(O?.base ?? d.body, d.mesh, images.slice()); for (const k of FIELDS) if (d[k] !== undefined) av[k] = d[k];
    av.skinPixels = av.cardPixels = []; av.skirtImage = skirt; av.cacheKey = `${d.cacheKey ?? d.body}~blocks${SMALL ? '-small' : ''}`;
    if (O) av.outfit = O.skirt && String(d.colour) !== String(O.skirt.colour) ? { ...O, skirt: { ...O.skirt, colour: d.colour, like: O.skirt } } : O;
    return av;
  } catch (e) { console.warn(`${name}, ready-made:`, e.message); return null; }
}
/** One of BODIES as it comes, only to be drawn: ready-made if it can be, else made here. */
export const drawnBody = async (body, device) => (await blockFigure(body, device)) ?? Avatar.load(body);
