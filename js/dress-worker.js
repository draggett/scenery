/**
 * Making a figure (js/avatar.js, and js/dress.js for its clothes) away from the page's own thread: 0.3 to 1.2 s of painting, for which the picture stood
 * still whenever someone came in (24 Dec; ready-made figures too, 26 Dec). Asked by js/wardrobe.js figure(): { id, template, head, opts, keep } -> { id, ... }
 * or { id, error }. keep: mine, kept in this browser as it was finished, so that the same again is not made again (Dave, 26 Dec: "The scene player seems to
 * take a long time to load the avatar, even when it is the same as the last time the page was loaded"). It is made again when any file it was made from has changed.
 */
const plain = self.fetch.bind(self), base = new URL('../', self.location.href), read = new Map();
// (the modules' addresses are the page's; what has been read is noted, with its version)
self.fetch = async (u, o) => {
  const r = await plain(typeof u === 'string' ? new URL(u, base) : u, o);
  if (typeof u === 'string' && !o?.method && r.ok) read.set(u, versionOf(r));
  return r;
};
const versionOf = (r) => /[0-9a-f]{20}/.exec(r.headers.get('etag') || '')?.[0] || r.headers.get('last-modified') || '?';
const CODE = ['js/avatar.js', 'js/dress.js', 'js/fabric.js', 'js/wardrobe.js', 'js/pixels.js', 'js/face-bake3.js', 'js/dress-worker.js'];
const FIELDS = ['mesh', 'cardPixels', 'skinRef', 'bald', 'base', 'headFrom', 'headShift', 'cacheKey', 'headBare'];
const ready = Promise.all([import('./dress.js'), import('./avatar.js'), import('./pixels.js'), import('./bake-cache.js')]);

/** Everything of a figure that can be sent or kept: its pictures as how they were made (js/pixels.js), each once. */
function packed(av, P) {
  const d = { pixels: av.skinPixels, colour: av.outfit?.skirt?.colour, made: av.images.map((x) => (x ? P.madeOf(x) : null)), skirtMade: av.skirtImage ? P.madeOf(av.skirtImage) : null };
  for (const k of FIELDS) if (av[k] !== undefined) d[k] = av[k];
  return d;
}
const whole = (d) => d.made.every((m, i) => m || !d.mesh.materials[i]?.texture) && (d.skirtMade || !d.hasSkirt);

async function make({ template, head, opts, keep }) {
  const [{ dress, halfClothes, halfHead }, { Avatar }, P, K] = await ready, key = keep ? JSON.stringify([template, head, opts]) : null, code = key ? await K.filesVersion(CODE) : '';
  if (key) {
    const was = await K.getKept('figures', key);
    if (was?.code === code && (await Promise.all(was.read.map(([u, v]) => plain(new URL(u, base), { method: 'HEAD', cache: 'no-cache' }).then((r) => r.ok && versionOf(r) === v, () => false)))).every(Boolean)) {
      for (const [u, v] of was.read) read.set(u, v);
      const d = was.figure, done = new Map(), again = (m) => { if (m && !done.has(m)) done.set(m, P.remake(m)); return m ? done.get(m) : null; };
      d.images = await Promise.all(d.made.map(again)); d.skirtImage = await again(d.skirtMade) ?? undefined; d.kept = true;
      return d;
    }
  }
  const av = head || opts.cloths ? await dress(template, head, opts) : await Avatar.load(template, { bald: opts.bald });
  if (opts.half) await halfClothes(av);
  if (opts.drawn) { await halfHead(av); av.skinPixels = av.cardPixels = []; av.headBare = undefined; }   // (only to be drawn: nothing to paint on)
  const d = packed(av, P); d.hasSkirt = !!av.skirtImage;
  // (copied into the store before the pictures are handed over below)
  if (key && whole(d)) await K.putKept('figures', key, { figure: d, code, read: [...read] }, true);
  return { ...d, images: av.images, skirtImage: av.skirtImage };
}
// (one at a time: four minstrels at once took the page from 0.75 to 2.6 GB, and iPadOS ended it; Dave, 30 Dec: "the page reloaded itself on the iPad")
let turn = Promise.resolve();
self.onmessage = ({ data }) => { turn = turn.then(() => answer(data)); };
async function answer({ id, ...ask }) {
  try {
    const d = await make(ask), P = (await ready)[2];
    // the pixels each picture was made from go along (the renderer uses them: js/pixels.js); its own are handed over, what the caches here keep is copied
    const src = d.images.map((x) => (x ? P.sourceOf(x) : null)), { made, skirtMade, hasSkirt, ...rest } = d;
    const own = new Set(); for (const x of [...d.images, d.skirtImage, ...src, ...d.pixels ?? []]) if (x && !P.isShared(x) && (x.data || x instanceof ImageBitmap)) own.add(x.data ? x.data.buffer : x);
    self.postMessage({ id, ...rest, src }, [...own]);
  } catch (e) { self.postMessage({ id, error: String(e?.message ?? e) }); }
}
