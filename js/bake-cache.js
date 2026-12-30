/**
 * Work kept between visits in this browser's IndexedDB (Dave, 4 Dec: "why it takes so long to load the
 * avatar when the page is entered": of 17 s, 4.5 went on the bald clone's donor skin and 10 on baking the
 * face picture and the scalp under the strand hair, the same work on every visit, for me and for each
 * person who joins).
 * - 'bakes': a figure's baked textures (scene-player.html's bakeOnto), keyed by all the bake depends on,
 *   and the face step's own texture (a new hair style then bakes the scalp only).
 * - 'skins': a bald clone's head texture with the donor's skin in it (js/avatar.js's donorSkin).
 * - 'figures': my own figure, dressed and finished (js/dress-worker.js).
 * Each key ends with the versions of the code and data that make it, so a deploy that changes
 * them makes it again. Only the most recently used few are kept.
 */
import { bitmapOf, recordSource, sourceOf } from './pixels.js';
const DB = 'scenery-kept', KEEP = { bakes: 24, skins: 12, figures: 4 };

const versions = new Map();
/** The versions of these files (relative to the page), joined: what is in them (the server's ETag), else when they were last changed. Once per page per list. */
export function filesVersion(files) {
  const k = files.join(',');
  if (!versions.has(k)) versions.set(k, Promise.all(files.map((f) => fetch(f, { method: 'HEAD', cache: 'no-cache' })
    .then((r) => /[0-9a-f]{20}/.exec(r.headers.get('etag') || '')?.[0] || r.headers.get('last-modified') || '?').catch(() => '?'))).then((v) => v.join('|')));
  return versions.get(k);
}

/** A short hash of a string (FNV-1a, 32 bits, as hex). */
export function hashText(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(16);
}

let dbp = null;
const db = () => (dbp ||= new Promise((res, rej) => {
  try { indexedDB.deleteDatabase?.('scenery-bakes'); } catch { /* */ }   // (what it was until 26 Dec: every use wrote the pictures again to note the time)
  const q = indexedDB.open(DB, 1);
  q.onupgradeneeded = () => { for (const s of [...Object.keys(KEEP), 'used']) if (!q.result.objectStoreNames.contains(s)) q.result.createObjectStore(s); };
  q.onsuccess = () => { q.result.onversionchange = () => q.result.close(); res(q.result); }; q.onerror = () => rej(q.error); q.onblocked = () => rej(new Error('blocked'));
}).catch(() => null));
const req = (r) => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const useOf = (store, key) => `${store}|${key}`;

/** What was kept under this key in this store (structured-cloned), or null. */
export async function getKept(store, key) {
  try {
    const d = await db(); if (!d) return null;
    const v = await req(d.transaction(store).objectStore(store).get(key));
    if (v === undefined) return null;
    d.transaction('used', 'readwrite').objectStore('used').put(Date.now(), useOf(store, key));
    return v;
  } catch (e) { console.warn('kept work', e); return null; }
}

/** Keep a value (anything IndexedDB can clone: ImageData, typed arrays, Blobs) under the key. copied: come back as soon as it is copied, before it is written. */
export async function putKept(store, key, value, copied = false) {
  try {
    const d = await db(); if (!d) return;
    const put = req(d.transaction(store, 'readwrite').objectStore(store).put(value, key));
    const rest = put.then(async () => {
      await req(d.transaction('used', 'readwrite').objectStore('used').put(Date.now(), useOf(store, key)));
      const keys = await req(d.transaction(store).objectStore(store).getAllKeys()); if (keys.length <= KEEP[store]) return;
      const u = d.transaction('used').objectStore('used'), used = await Promise.all(keys.map((k) => req(u.get(useOf(store, k)))));
      const old = keys.map((k, j) => [k, used[j] ?? 0]).sort((a, b) => a[1] - b[1]).slice(0, keys.length - KEEP[store]);
      for (const [k] of old) { d.transaction(store, 'readwrite').objectStore(store).delete(k); d.transaction('used', 'readwrite').objectStore('used').delete(useOf(store, k)); }
    });
    if (copied) rest.catch((e) => console.warn('kept work', e)); else await rest;
  } catch (e) { console.warn('kept work', e); }
}

// ---- baked textures: {material index: ImageBitmap}, kept as their raw pixels (their alpha is the skin
// tint's mask, with colour where it is 0: a canvas, premultiplying, would lose it)
const BAKE_FILES = ['js/face-texture.js', 'js/face-3d.js', 'js/head-warp.js', 'js/face-bake3.js', 'js/my-face.js', 'js/head-marks.js', 'js/face-fixes.js', 'js/hair-head.js', 'js/strand-hair.js', 'js/hair-colour.js', 'js/pixels.js',
  'js/head-shape.js', 'js/avatar.js', 'js/dress.js', 'js/fabric.js', 'js/bake-cache.js', 'data/head-landmarks.json', 'data/head-anchors.json', 'data/hair-paint.json',
  'data/bald-donor.json', 'data/bald-heads.json'];
export const bakeVersion = () => filesVersion(BAKE_FILES);
export { bitmapOf, recordSource, sourceOf };   // (js/pixels.js)

export async function getBake(key) {
  const v = await getKept('bakes', key); if (!v) return null;
  try {
    const out = {};
    for (const [i, im] of Object.entries(v)) out[i] = await bitmapOf(im);
    return out;
  } catch (e) { console.warn('kept bake', e); return null; }
}
/** Kept only if every image's pixels are known (else made again next time). */
export async function putBake(key, images) {
  if (!images) return;
  const raw = {};
  for (const [i, im] of Object.entries(images)) { if (!im) continue; const d = sourceOf(im); if (!d) return; raw[i] = d; }
  await putKept('bakes', key, raw);
}
