// A visitor's head on an iPad: drawn at half its size once painted, never under 1024, what it was made from left alone. node js/half-face.test.mjs
import assert from 'node:assert/strict';
globalThis.ImageData ??= class { constructor(a, b, c) { if (typeof a === 'number') { this.width = a; this.height = b; this.data = new Uint8ClampedArray(a * b * 4); } else { this.data = a; this.width = b; this.height = c ?? a.length / 4 / b; } } };
globalThis.createImageBitmap = async (im) => ({ width: im.width, height: im.height });
const { halfFace } = await import('./dress.js'), { bitmapOf, sourceOf } = await import('./pixels.js');
const pic = async (n, v) => { const im = new ImageData(n, n); for (let i = 0; i < im.data.length; i += 4) im.data.set([v, (i / 4) % 2 ? 100 : 0, 0, 254], i); return bitmapOf(im); };
const figure = async (n) => ({ body: 'x', mesh: { materials: [{ name: 'm_head', flags: 0 }, { name: 'm_body', flags: 0 }, { name: 'm_head_hair', flags: 2 }] }, images: [await pic(n, 9), await pic(1024, 1), await pic(2048, 2)], skinPixels: [] });
let av = await figure(2048), was = av.images; await halfFace(av); assert.deepEqual(av.images.map((i) => i.width), [1024, 1024, 2048]); assert.equal(was[0].width, 2048); assert.equal(av.cacheKey, 'x~head');
assert.deepEqual([...sourceOf(av.images[0]).data.slice(0, 4)], [9, 50, 0, 254], 'averaged, its mask kept');
av = await figure(1024); await halfFace(av); assert.equal(av.images[0].width, 1024, 'never under 1024'); assert.equal(av.cacheKey, undefined);
av = await figure(2048); const own = (av.ownImages = { 0: await pic(2048, 7) }); await halfFace(av); assert.equal(av.ownImages[0].width, 1024); assert.equal(own[0].width, 2048, 'the kept one is whole'); assert.equal(sourceOf(av.ownImages[0]).data[0], 7); assert.equal(av.images[0].width, 2048);
av = await figure(1024); av.ownImages = { 0: await pic(1024, 7) }; await halfFace(av); assert.equal(av.ownImages[0].width, 1024);
console.log('half-face: ok');
