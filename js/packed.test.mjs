// node js/packed.test.mjs: the castle's packed pictures are whole, and made from the pictures its site.json names now
import { readFileSync } from 'node:fs'; import { createHash } from 'node:crypto'; import assert from 'node:assert';
import { Packed, packedTexture } from './packed.js';
globalThis.GPUTextureUsage = { TEXTURE_BINDING: 4, COPY_DST: 2 };
const dir = new URL('../scenes/castle/', import.meta.url), read = (f) => readFileSync(new URL(f, dir));
const index = JSON.parse(read('packed/index.json')), site = JSON.parse(read('site.json')); let n = 0;
for (const [name, d] of Object.entries(index)) {
  assert.equal(createHash('sha256').update(read(site.surfaces[name].image)).digest('hex').slice(0, 16), d.of, `${name}: its picture has changed: python3 tools/pack-pictures.py castle`);
  const p = new Packed(new Uint8Array(read(`packed/${name}.astc`)), d), last = p.levels.at(-1), wrote = [];
  assert.deepEqual([last.w, last.h, last.data.length], [1, 1, 16], name);
  const tex = packedTexture({ createTexture: (x) => x, queue: { writeTexture: (to, data, lay, size) => { assert.equal(data.length, lay.bytesPerRow * lay.rowsPerImage, name); assert(size[0] % 4 === 0 && size[1] % 4 === 0); wrote.push(to.mipLevel); } } }, [p]);
  assert.equal(wrote.length, d.levels); assert.equal(tex.format, 'astc-4x4-unorm-srgb'); n++;
}
assert(n > 10); assert.throws(() => new Packed(new Uint8Array(8), { w: 4, h: 4, levels: 1 }));
console.log(`${n} packed pictures whole and up to date`);
