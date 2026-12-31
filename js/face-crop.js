/**
 * A figure's own face (or hair) as a small picture over the shared head's, not a whole head picture of its own (Dave, 31 Dec: "Yes, try it with the face
 * as its own texture"): the part of the head picture that differs, with a rim round it where the two are the same.
 */
export const RIM = 16;
/** own, base: ImageData of one size. -> { im, rect: [x, y, width, height] as shares of the whole }, or null where nothing differs (or nearly everything). */
export function cropOwn(own, base, most = 0.7) {
  const W = own.width, H = own.height, a = new Uint32Array(own.data.buffer, own.data.byteOffset, W * H), b = new Uint32Array(base.data.buffer, base.data.byteOffset, W * H);
  if (base.width !== W || base.height !== H) return null;
  let x0 = W, x1 = -1, y0 = H, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0, o = y * W; x < W; x++, o++) if (a[o] !== b[o]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
  if (x1 < 0) return null;
  x0 = Math.max(0, x0 - RIM) & ~3; y0 = Math.max(0, y0 - RIM) & ~3; x1 = Math.min(W, (x1 + RIM + 4) & ~3); y1 = Math.min(H, (y1 + RIM + 4) & ~3);
  const w = x1 - x0, h = y1 - y0; if (w * h > most * W * H) return null;
  const im = new ImageData(w, h), out = new Uint32Array(im.data.buffer); for (let y = 0; y < h; y++) out.set(a.subarray((y0 + y) * W + x0, (y0 + y) * W + x1), y * w);
  return { im, rect: [x0 / W, y0 / H, w / W, h / H] };
}
