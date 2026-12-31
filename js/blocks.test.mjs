import { packPicture, Blocks, unpack, trits } from './blocks.js';
let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.log('FAIL', m); } };
const seen = new Set(Array.from({ length: 256 }, (_, T) => trits(T).join(''))); ok(seen.size === 243, `all 243 sets of five thirds, not ${seen.size}`);
// a smooth picture with a mask: what comes back is close, at every size
const w = 64, h = 32, data = new Uint8ClampedArray(4 * w * h);
for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data.set([40 + 3 * x, 90 + 2 * y, 200 - 2 * x, x < 30 ? 0 : 255], 4 * (y * w + x));
for (const turned of [false, true]) {
  const b = new Blocks(packPicture({ width: w, height: h, data }, { turned })); ok(b.levels.length === 7 && b.turned === turned && b.levels[6].data.length === 16, 'its sizes, down to 1 x 1');
  let worst = 0, wa = 0; for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const p = unpack(b.levels[0].data, 16 * ((y >> 2) * (w >> 2) + (x >> 2))), i = 4 * (4 * (y & 3) + (x & 3)), o = 4 * (y * w + x); for (let c = 0; c < 3; c++) worst = Math.max(worst, Math.abs(p[i + c] - data[o + c])); wa = Math.max(wa, Math.abs((turned ? 255 - p[i + 3] : p[i + 3]) - data[o + 3])); }
  ok(worst <= 16 && wa <= 24, `close to the picture (colour ${worst}, mask ${wa})`);
}
try { packPicture({ width: 6, height: 4, data: new Uint8ClampedArray(96) }); ok(false, 'refuses what is not whole blocks'); } catch { /* right */ }
// a face of its own: only what differs, with a rim round it on whole blocks
globalThis.ImageData ??= class { constructor(a, b, c) { if (typeof a === 'number') { this.width = a; this.height = b; this.data = new Uint8ClampedArray(4 * a * b); } else { this.data = a; this.width = b; this.height = c; } } };
{ const { cropOwn } = await import('./face-crop.js'), W = 128, base = new ImageData(W, W), own = new ImageData(W, W); own.data[4 * (50 * W + 61)] = 9; own.data[4 * (70 * W + 40)] = 7;
  const c = cropOwn(own, base), [x, y, a, b] = c.rect.map((v) => v * W); ok([x, y, a, b].every((v) => v % 4 === 0) && x <= 24 && y <= 34 && x + a >= 78 && y + b >= 87 && c.im.width === a && c.im.data[4 * ((50 - y) * a + 61 - x)] === 9, `the part that differs (${[x, y, a, b]})`);
  ok(cropOwn(base, base) === null, 'nothing where nothing differs'); }
// by a slow line: shown at half its size before the largest has come, the rest row by row; asked for a second time, or late, the same
{ const { fetchBlocks } = await import('./blocks.js'), http = await import('node:http'), W = 256, im = { width: W, height: W, data: Uint8ClampedArray.from({ length: 4 * W * W }, (_, i) => (i * 7919) % 251) }, bytes = packPicture(im), big = new Blocks(bytes).levels[0].data; let sent = 0, asked = 0;
  const s = http.createServer(async (q, r) => { asked++; r.writeHead(200); for (let i = 0; i < bytes.length; i += 9001) { r.write(bytes.subarray(i, i + 9001)); sent = Math.min(bytes.length, i + 9001); await new Promise((z) => setTimeout(z, 8)); } r.end(); }).listen(0); await new Promise((r) => s.once('listening', r));
  const url = `http://127.0.0.1:${s.address().port}/x`, whole = async (q) => { const out = new Uint8Array(big.length); let rows = 0, k = 0; await q.finish((y, n, d) => { if (y !== rows) bad++; rows += n; k++; out.set(d, y * 16 * W / 4); }); return k > 1 && Buffer.from(out).equals(Buffer.from(big)); };
  const q = await fetchBlocks(url); ok(sent < bytes.length / 2 && q.levels[0].data === null && q.levels[1].data.length === 16 * 32 * 32, `half its size after ${sent} of ${bytes.length} bytes`);
  ok(await whole(q), 'the rest row by row'); ok(await whole(q) && asked === 2, 'again: fetched again');
  const late = await fetchBlocks(url); await new Promise((r) => setTimeout(r, 700)); ok(await whole(late) && asked === 3, 'asked for late: read meanwhile'); s.close(); }
{ const { packable, same } = await import('../tools/pack-brotli.mjs'), old = packable(new URL('../', import.meta.url).pathname).filter((f) => !same(f)); ok(!old.length, `node tools/pack-brotli.mjs: not as the pictures are: ${old}`); }
console.log(bad ? `${bad} failed` : 'blocks: ok'); process.exit(bad ? 1 : 0);
