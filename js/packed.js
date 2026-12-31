/**
 * Pictures packed for the graphics chip (tools/pack-pictures.py; Dave, 30 Dec: "Yes to trying packed pictures"). A JPEG must be unpacked before the chip can
 * draw from it: 4 bytes for every pixel. ASTC, which the chips of iPads, iPhones, Macs and most phones read as it is, takes 16 bytes for each 4 x 4 pixels, a
 * quarter; it is sent there as fetched, with its smaller copies made beforehand. A world that has them says so
 * (site.json "packed": true); they are used wherever the chip reads them (Dave, 30 Dec: "Yes, do that"); ?packed=0: the JPEGs.
 */
const asked = new URLSearchParams(globalThis.location?.search ?? '').get('packed');
export const PACKED = asked !== '0';
export const FEATURE = 'texture-compression-astc';

/** Stands where an ImageBitmap would: width, height, close(). levels: [{ w, h, data }], the largest first. */
export class Packed {
  constructor(bytes, { w, h, levels }) {
    this.width = w; this.height = h; this.levels = []; let at = 0;
    for (let k = 0; k < levels; k++) {
      const a = Math.max(1, w >> k), b = Math.max(1, h >> k), n = Math.ceil(a / 4) * Math.ceil(b / 4) * 16;
      this.levels.push({ w: a, h: b, data: bytes.subarray(at, at += n) });
    }
    if (at !== bytes.length) throw new Error(`packed picture: ${bytes.length} bytes, not ${at}`);
  }
  close() { this.levels = []; }
}
/** The pictures of one size as a texture, one layer each (srgb: colours as in a JPEG). */
export function packedTexture(device, pictures, srgb = true) {
  const [p] = pictures, tex = device.createTexture({ size: [p.width, p.height, pictures.length], format: srgb ? 'astc-4x4-unorm-srgb' : 'astc-4x4-unorm', mipLevelCount: p.levels.length, usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  pictures.forEach((q, z) => q.levels.forEach((l, mipLevel) => {
    const across = Math.ceil(l.w / 4), down = Math.ceil(l.h / 4);   // (whole blocks, though the smallest sizes fill only part of one)
    device.queue.writeTexture({ texture: tex, mipLevel, origin: [0, 0, z] }, l.data, { bytesPerRow: across * 16, rowsPerImage: down }, [across * 4, down * 4]);
  }));
  return tex;
}
/** Of a world's folder: name -> Promise of a Packed, or null where there is none, or it didn't come whole (then the JPEG does). */
export async function packedPictures(base) {
  try {
    const r = await fetch(new URL('packed/index.json', base)); if (!r.ok) return () => null; const index = await r.json();
    return async (name) => { const d = index[name]; if (!d) return null;
      try { const f = await fetch(new URL(`packed/${name}.astc`, base)); if (!f.ok) throw new Error(`HTTP ${f.status}`); return new Packed(new Uint8Array(await f.arrayBuffer()), d); } catch (e) { console.warn(`packed ${name}:`, e.message); return null; }
    };
  } catch { return () => null; }
}
