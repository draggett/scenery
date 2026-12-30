/**
 * The wardrobe (notes/clothing-tool-plan.md, stage 3; Dave, 24 Dec: "the means to allow users to select from the wardrobe before entering
 * the scene"; "yes to changing the body"; "medieval then modern clothes"): which clothes there are, and what someone wears in a few words,
 * { outfit, cloths: { part: { fabric, colour, colour2 } } }, kept in the browser and sent to the others with their looks.
 */
import { Avatar, BODIES, OUTFITS } from './avatar.js';
import { dress, halfClothes } from './dress.js';
import { recordSource, sourceOf, spent, SMALL_CHIP } from './pixels.js';
import { FABRICS, PARTS } from './fabric.js';

/**
 * Each outfit: a figure of ours whose clothes they are (js/avatar.js OUTFITS); women: whose cut; without: what goes with that figure's own
 * head (its hat, hood or veil); collar, painted: js/dress.js putHead; rows: its parts that take a fabric and a colour, [label, a colour to begin with].
 */
export const WARDROBE = {
  groom: { label: 'tunic and hose', without: ['coif'], rows: { cloth: ['Tunic', '#4a6b8a'], second: ['Hose', '#6b5a48'], leather: ['Belt and shoes', '#4a3020'] } },
  rider: { label: 'long coat, cape and boots', without: ['hood'], rows: { cloth: ['Coat', '#3b4f3a'], linen: ['Cape', '#7a2f2f'], second: ['Hose', '#4a453f'], leather: ['Belt and boots', '#4a3020'] } },
  lord: { label: "a lord's gown and chain", without: ['hat'], collar: 0.02, painted: true, rows: { cloth: ['Gown', '#2f4a78'], second: ['Hose', '#3a3a40'], leather: ['Shoes', '#2a211c'] } },
  monk: { label: "a monk's habit", without: ['hair'], rows: { cloth: ['Habit', '#6b5540'], leather: ['Shoes', '#4a3020'] } },
  guard: { label: 'surcoat and quilted coat', without: [], rows: { cloth: ['Surcoat', '#2f4a78'], linen: ['Quilted coat', '#d8cdb4'], second: ['Hose', '#4a453f'], leather: ['Belt and boots', '#4a3020'] } },
  drummer: { label: 'tunic and hose in two colours', without: [], rows: { cloth: ['First colour', '#a8772b'], linen: ['Second colour', '#232d48'], leather: ['Belt and boots', '#4a3020'] } },
  lutenist: { label: 'knee-length tunic and cape', without: ['hood'], rows: { cloth: ['Tunic', '#8a4a24'], linen: ['Cape', '#33472f'], second: ['Hose', '#4a453f'], leather: ['Belt and boots', '#4a3020'] } },
  alewife: { label: 'gown and apron', women: true, without: ['kerchief'], rows: { cloth: ['Gown', '#7a3b4a'], linen: ['Apron', '#e6dfd0'], leather: ['Belt and shoes', '#4a3020'] } },
  flutist: { label: 'long gown and belt', women: true, without: ['plaits'], rows: { cloth: ['Gown', '#7a2422'], leather: ['Belt and shoes', '#4a3020'] } },
  lady: { label: "a lady's gown, ermine front", women: true, without: ['cauls', 'bun', 'circlet', 'veil'], rows: { cloth: ['Gown', '#6b2438'], second: ['Sleeves', '#b08a3c'], leather: ['Shoes', '#4a3020'] } },
  nun: { label: "a nun's habit", women: true, without: ['wimple', 'veil', 'scapular'], collar: 0.03, painted: true, rows: { cloth: ['Habit', '#5a5d63'], linen: ['Collar', '#e6e2d8'], leather: ['Belt and shoes', '#4a3020'] } },
  miniskirt: { label: 'jumper and miniskirt', set: 'modern', women: true, without: [], rows: { cloth: ['Jumper', '#a8443c'], second: ['Miniskirt', '#4a4a50'], linen: ['Tights', '#2a2a30'], leather: ['Boots', '#4a3020'] } }
};
// the modern figures' own clothes, on anyone else (24 Dec: "medieval then modern clothes"): [label, the coat or top, the trousers, what is under it, the shoes]
for (const [body, label, top, legs, under, shoes] of [
  ['business_male_01', 'suit and tie', ['Suit jacket', '#3a4256'], ['Trousers', '#3a4256'], ['Shirt', '#e8ecf2'], ['Shoes', '#2a211c']],
  ['business_male_04', 'waistcoat and shirt', ['Waistcoat', '#5a3a2a'], ['Trousers', '#3a3a40'], ['Shirt', '#e6e0d0'], ['Shoes', '#2a211c']],
  ['business_male_07', 'shirt, tie and jeans', ['Shirt', '#8fa8c8'], ['Jeans', '#3a5070'], null, ['Belt and shoes', '#4a3020']],
  ['male_adult_03', 'tweed jacket', ['Jacket', '#6a5a40'], ['Trousers', '#3a3a40'], ['Shirt', '#7a2f2f'], ['Shoes', '#2a211c']],
  ['male_adult_04', 'jacket, hood and T-shirt', ['Jacket', '#6a3a2a'], ['Trousers', '#7a6a50'], ['T-shirt', '#c04030'], ['Trainers', '#e0e0e0']],
  ['male_adult_08', 'shirt and jeans', ['Shirt', '#c86a5a'], ['Jeans', '#3a5070'], ['T-shirt', '#f0f0ee'], ['Shoes', '#2a211c']],
  ['male_adult_12', 'denim jacket and jeans', ['Jacket', '#4a5a40'], ['Jeans', '#3a5070'], ['T-shirt', '#e8e4d8'], ['Trainers', '#e0e0e0']],
  ['medical_male_01', "a doctor's coat", ['Coat', '#e8eaea'], ['Trousers', '#5a7a8a'], ['Shirt', '#5a7a8a'], ['Shoes', '#e0e0e0']],
  ['female_adult_01', 'shirt and jeans', ['Shirt', '#6a9ab8'], ['Jeans', '#3a5070'], null, ['Shoes', '#4a3020']],
  ['female_adult_04', 'leather jacket', ['Jacket', '#2a2a2e'], ['Trousers', '#4a4a40'], ['Top', '#c8b8a0'], ['Boots', '#2a211c']],
  ['female_adult_05', 'blazer and jeans', ['Blazer', '#3a5a6a'], ['Jeans', '#3a5070'], ['Top', '#f0ece0'], ['Belt and shoes', '#4a3020']],
  ['female_adult_09', 'long cardigan', ['Cardigan', '#7a4a5a'], ['Trousers', '#3a3a40'], ['Top', '#f0ece0'], ['Shoes', '#4a3020']],
  ['business_female_01', 'trouser suit', ['Jacket', '#3a4256'], ['Trousers', '#3a4256'], ['Blouse', '#e8ecf2'], ['Shoes', '#2a211c']],
  ['medical_female_01', "a doctor's coat", ['Coat', '#e8eaea'], ['Trousers', '#5a7a8a'], ['Top', '#5a7a8a'], ['Shoes', '#e0e0e0']]
]) WARDROBE[body] = { label, modern: true, women: /female/.test(body), without: [], collar: null, rows: { cloth: top, ...(under && { linen: under }), second: legs, leather: shoes } };
/** The named sets that clothes, hats and ready-made avatars belong to (Dave, 25 Dec: "split the choices into named sets, e.g. medieval, modern, roaring twenties, etc. where the set most
 * appropriate to this world is preloaded and the rest are loaded on demand"): [name, label]. A world names its own (scene.json world.wear), listed first. Only names are here: an
 * outfit's shape and pictures are fetched when it is first worn. An outfit is medieval unless it says otherwise (set). */
export const SETS = [['modern', 'Modern'], ['medieval', 'Medieval']];
export const setOf = (o) => o.set ?? (o.modern ? 'modern' : 'medieval');
/** The sets with this one first. */
export const setsFrom = (first) => [...SETS].sort((a, b) => (b[0] === first) - (a[0] === first));
const LABEL = Object.fromEntries(BODIES);
export const isWoman = (body) => /^woman/.test(LABEL[body] ?? '');
/** Whether a figure can be dressed: the modern ones; those made in their clothes (the medieval figures, the dancers) are as they are. */
export const canDress = (body) => !!LABEL[body] && !OUTFITS[body];
/** The outfits cut for this figure: [name, outfit] each. */
export const outfitsFor = (body) => (canDress(body) ? Object.entries(WARDROBE).filter(([, o]) => !!o.women === isWoman(body)) : []);

const hex = (c) => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c);
/** What someone says they wear, checked and with nothing else in it; null: this figure's own clothes. */
export function wornBy(body, w) {
  const O = w && Object.hasOwn(WARDROBE, w.outfit) ? WARDROBE[w.outfit] : null; if (!O || !canDress(body) || !!O.women !== isWoman(body)) return null;
  const cloths = {};
  for (const k of Object.keys(O.rows)) { const c = w.cloths?.[k]; if (c && Object.hasOwn(FABRICS, c.fabric) && hex(c.colour)) cloths[k] = { fabric: c.fabric, colour: c.colour.toLowerCase(), ...(FABRICS[c.fabric].two && hex(c.colour2) ? { colour2: c.colour2.toLowerCase() } : {}) }; }
  return { outfit: w.outfit, ...(Object.keys(cloths).length ? { cloths } : {}) };
}
/**
 * What one of our own figures in its own clothes (worn null) wears when its hair is chosen: the same clothes with its own head put back, bald for a
 * style, its hair open to a colour, and without what covers it (Dave, 26 Dec: "when I had selected the guard, changing the hairstyle to a pony tail
 * had no effect"). A colour alone only where nothing covers the hair. Else worn as it is.
 */
export function withHair(body, worn, { bald = false, colour = false } = {}) {
  const same = SISTERS[body], O = WARDROBE[same?.outfit ?? body], base = OUTFITS[body]?.base; if (worn || !base || !O || !(bald || (colour && !O.without.length))) return worn;
  return { ...(same ?? { outfit: body }), head: base };
}
/** Figures in another's clothes, dyed (py/recolour_outfit.py): what they wear, for a hairstyle of their own. */
const SISTERS = { harpist: { outfit: 'flutist', cloths: { cloth: { fabric: 'wool', colour: '#36585a' } } } };
let helper = null, asked = 0, resting = 0; const waiting = new Map();
/** The helper that dresses (js/dress-worker.js), or null where there is none; let go when idle for half a minute (on an iPad or iPhone 4 s), with the pictures it keeps. */
function dresser() {
  if (helper === null) {
    try {
      const w = helper = new Worker(new URL(`./dress-worker.js${SMALL_CHIP ? '?small' : ''}`, import.meta.url), { type: 'module' });
      w.onmessage = ({ data }) => { const q = waiting.get(data.id); waiting.delete(data.id); if (data.error) q?.no(new Error(data.error)); else q?.ok(data); clearTimeout(resting); if (!waiting.size) resting = setTimeout(() => { if (waiting.size || helper !== w) return; w.terminate(); helper = null; }, SMALL_CHIP ? 4000 : 30000); };
      w.onerror = () => { const l = [...waiting.values()]; waiting.clear(); helper = false; l.forEach((q) => q.no(new Error('no helper'))); };
    } catch { helper = false; }
  }
  return helper;
}
/** What the helper is asked for: a figure (as wornBy says it is dressed; worn null, as it comes). */
function request(body, worn, { bald = false, half = false, drawn = false } = {}) {
  const O = worn ? WARDROBE[worn.outfit] : null;
  return { template: worn?.outfit ?? body, head: worn ? worn.head ?? body : null, opts: { ...(O && { without: O.without, collar: O.collar, painted: O.painted, cloths: worn.cloths ?? null }), bald, half, ...(drawn && { drawn }) } };
}
const ask = (w, m) => new Promise((ok, no) => { const id = ++asked; waiting.set(id, { ok, no }); clearTimeout(resting); w.postMessage({ id, ...m }); });
let early = null;   // { key, made }: mine, begun before it was asked for
/** Begin on the figure that will most likely be asked for (request: what figure() gave to `kept` last time), while the world loads. */
export function begin(m) {
  if (!m || typeof m.template !== 'string' || early) return; const w = dresser(); if (!w) return;
  const made = ask(w, { ...m, keep: true }); made.catch(() => {}); early = { key: JSON.stringify(m), made };
}
/**
 * The figure (worn: from wornBy or withHair; null: as it comes), as an Avatar. bald: its bald clone, for strand hair; half: for the others in a
 * crowd, its clothes' picture at half the size (a quarter of the memory); drawn: its head's too, for one only drawn (drawnOnly). kept: mine: kept in this browser, and kept(request) is told what was asked, for begin().
 */
export async function figure(body, worn, { bald = false, half = false, drawn = false, kept = null } = {}) {
  const m = request(body, worn, { bald, half, drawn }), w = dresser();
  if (w) {
    try {
      const key = JSON.stringify(m), mine = kept && early?.key === key ? early.made : null; if (kept) early = null;
      const d = await (mine ?? ask(w, { ...m, keep: !!kept }));
      const outfit = OUTFITS[m.template], av = new Avatar(outfit?.base ?? m.template, d.mesh, d.images);
      d.images.forEach((im, i) => recordSource(im, d.src[i]));
      Object.assign(av, { body: m.template, skinRef: d.skinRef, skinPixels: d.pixels, cardPixels: d.cardPixels });
      for (const k of ['base', 'headFrom', 'headShift', 'bald', 'cacheKey', 'skirtImage', 'headBare']) if (d[k] !== undefined) av[k] = d[k];
      if (outfit) av.outfit = outfit.skirt && worn?.cloths?.cloth ? { ...outfit, skirt: { ...outfit.skirt, colour: d.colour, like: outfit.skirt } } : outfit;
      av.wasKept = !!d.kept; kept?.(m);
      return av;
    } catch (e) { console.warn('made without the helper:', e.message); }
  }
  const av = worn ? await dress(m.template, m.head, m.opts) : await Avatar.load(body, { bald });
  return half ? halfClothes(av) : av;
}
/** Its pictures' own pixels let go, once it is drawn from the graphics chip (2 or 3 copies of each, 16 MB for one of 2048 x 2048): for a figure whose face, hair and clothes stay as they are. */
export function drawnOnly(av) {
  const all = new Set([...av.images, ...av.images.map((x) => x && sourceOf(x)), ...av.skinPixels ?? [], ...av.cardPixels ?? [], av.headBare, av.skirtImage]);
  spent(...all); av.images = av.images.map(() => null); av.skinPixels = av.cardPixels = []; av.headBare = av.skirtImage = undefined;
}
export { FABRICS, PARTS };
