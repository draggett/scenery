// The ready-made figures (js/figure-blocks.js, tools/figure-blocks.mjs): node js/figure-blocks.test.mjs
import { readFileSync } from 'node:fs';
import { brotliDecompressSync } from 'node:zlib';
import { pack, unpack } from './figure-blocks.js';
import { Blocks, packPicture } from './blocks.js';
import { WHO, outOfDate } from '../tools/figure-blocks.mjs';
let bad = 0; const ok = (c, what) => { if (!c) { bad++; console.log('FAILED', what); } };

const v = { a: 1, none: undefined, s: 'é', m: { p: new Float32Array([1.5, -2]), b: new Uint8Array([1, 2, 3]), i: new Uint32Array([4e9]), l: [null, { r: new Float32Array(0) }] } }, b = pack(v), w = unpack(b.buffer);
ok(w.a === 1 && w.s === 'é' && !('none' in w) && w.m.p instanceof Float32Array && w.m.p[1] === -2 && String(w.m.b) === '1,2,3' && w.m.i[0] === 4e9 && w.m.l[0] === null && w.m.l[1].r.length === 0, 'packed and unpacked');
{ const f = packPicture({ width: 64, height: 32, data: Uint8ClampedArray.from({ length: 8192 }, (_, i) => (i * 7919) % 251) }), q = new Blocks(f), n = q.levels[0].data.length, h = new Blocks(f.subarray(0, f.length - n), 32); ok(h.width === 32 && h.height === 16 && h.levels.every((l, i) => l.data && Buffer.from(l.data).equals(Buffer.from(q.levels[i + 1].data))), 'only the sizes up to 32'); }
const old = outOfDate(); ok(!old.length, `node tools/figure-blocks.mjs: made from other files than are here now: ${old}`);
for (const who of WHO) {
  const open = (f) => { const z = brotliDecompressSync(readFileSync(new URL(`../data/blocks/figures/${who}/${f}.br`, import.meta.url))); return z.buffer.slice(z.byteOffset, z.byteOffset + z.length); }, d = unpack(open('shape.bin'));
  ok(d.mesh.position.length === 3 * d.mesh.V && d.mesh.index.every((i) => i < d.mesh.V) && d.slots.length >= d.mesh.materials.length, `${who}: its shape`);
  for (const f of new Set([...d.slots.filter((s) => typeof s === 'string'), ...(d.skirt ? ['skirt.blocks'] : [])])) { const q = new Blocks(new Uint8Array(open(f))); ok(q.levels[0].data && !(q.width % 4) && q.turned === (f !== 'skirt.blocks' && !(d.mesh.materials[d.slots.indexOf(f)].flags & 2)), `${who}: ${f}`); }
}
console.log(bad ? `${bad} failed` : 'figure-blocks: ok'); process.exit(bad ? 1 : 0);
