// node js/bake-cache.test.mjs: a baked picture kept and had back (23 Dec: putBake named what had moved to js/pixels.js, and nothing was kept)
let made = 0; globalThis.createImageBitmap = async (im) => ({ n: ++made, width: im.width });
const stores = {}, later = (r, v) => { queueMicrotask(() => { r.result = v; r.onsuccess?.(); }); return r; };
const store = (n) => { const m = (stores[n] ||= new Map()); return { get: (k) => later({}, m.get(k)), put: (v, k) => later({}, m.set(k, v) && k), getAllKeys: () => later({}, [...m.keys()]), getAll: () => later({}, [...m.values()]), delete: (k) => later({}, m.delete(k)) }; };
globalThis.indexedDB = { open: () => later({}, { transaction: () => ({ objectStore: store }) }) };
const { putBake, getBake, bitmapOf } = await import('./bake-cache.js');
let bad = 0; const ok = (c, t) => { if (!c) { bad++; console.log('FAILED:', t); } };
const im = { width: 4, height: 1, data: new Uint8ClampedArray(16) };
await putBake('k', { 1: await bitmapOf(im) });
ok(stores.bakes?.get('k')?.[1] === im, 'its pixels are kept');
ok((await getBake('k'))?.[1]?.width === 4, 'and had back');
await putBake('x', { 1: { width: 4 } }); ok(!stores.bakes.has('x'), 'a picture whose pixels are not known is not kept');
console.log(`${3 - bad} of 3 checks pass`); process.exit(bad ? 1 : 0);
