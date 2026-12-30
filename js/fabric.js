/**
 * Fabrics and colours on a figure's clothes (Dave, 24 Dec: "separate template meshes from particular choices of fabric and colours";
 * notes/clothing-tool-plan.md). A template (data/templates, py/cloth_template.py) says which part of the clothes each texel is and how its
 * folds and seams shade it; a fabric is a rule in centimetres on the cloth, so it is the same size on every garment; a colour or two finish it.
 */
import { eachTexel } from './avatar.js';
import { bitmapOf, made, sourceOf } from './pixels.js';
import { invert } from './mat4.js';
import { skirtPattern } from './skirt.js';

export const PARTS = { cloth: 1, second: 2, leather: 3, skin: 4, linen: 5, kept: 6 };   // (kept: gold, fur, a cross: as it comes in every fabric)
const COLLARS = new Set(['monk', 'lord', 'lady', 'nun']);   // (those whose collar is painted on the head's picture: a template for that too)
const TUBE = { miniskirt: PARTS.second };                      // (a skirt that goes with the thighs is still one piece round her: its pattern as the torso's)
const fract = (x) => x - Math.floor(x), tri = (x) => Math.abs(fract(x) * 2 - 1);
/** Smooth noise, about 0, a cell a unit wide; wrapped every n cells across. */
const hash = (i, j) => { let h = (i * 374761393 + j * 668265263) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967295 - 0.5; };
const noise = (x, y) => { const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, u = a * a * (3 - 2 * a), v = b * b * (3 - 2 * b); return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v; };
/** A repeat near p cm that goes a whole number of times into the round, c cm, so a pattern meets itself. */
const round = (p, c) => c / Math.max(1, Math.round(c / p));

/**
 * Each: { name, folds (how strongly the template's folds show), at(s, t, c) } with s cm round the body or limb (c the whole way round), t cm up it;
 * at returns [light or dark (1: the colour as chosen), how much of the second colour].
 */
export const FABRICS = {
  wool: { name: 'wool', folds: 1, at: (s, t) => [1 + 0.16 * noise(s * 2.2, t * 2.2) + 0.12 * noise(s * 7, t * 7) + 0.1 * noise(s * 0.4, t * 0.4), 0] },
  linen: { name: 'linen', folds: 1.25, at: (s, t) => [1.02 + 0.13 * noise(s * 9, t * 0.7) + 0.13 * noise(s * 0.7 + 40, t * 9) + 0.06 * noise(s * 9, t * 9), 0] },
  knit: { name: 'knitted', folds: 0.7, at: (s, t, c) => { const w = round(1.1, c), x = fract(s / w), y = t / 0.8 + (x < 0.5 ? x : 1 - x) * 1.3, rib = Math.sin(Math.PI * fract(x * 2)); return [0.76 + 0.2 * rib * (0.55 + 0.45 * tri(y)) + 0.12 * rib + 0.06 * noise(s * 6, t * 6), 0]; } },
  twill: { name: 'denim', folds: 1.1, at: (s, t) => { const d = tri((s + t) / 0.32); return [0.96 + 0.1 * noise(s * 0.8, t * 5) + 0.08 * noise(s * 6, t * 1.5), 0.2 * d * (0.7 + 1.1 * Math.max(0, noise(s * 5, t * 5) + 0.3))]; } },
  stripes: { name: 'striped', folds: 1, two: true, at: (s, t, c) => { const x = fract(s / round(4, c)); return [1 + 0.1 * noise(s * 6, t * 6), x > 0.36 && x < 0.64 ? 0.9 : 0]; } },
  check: { name: 'checked', folds: 1, two: true, at: (s, t, c) => { const p = round(6, c), a = fract(s / p) < 0.42 ? 0.5 : 0, b = fract(t / p) < 0.42 ? 0.5 : 0; return [1 + 0.1 * noise(s * 6, t * 6), a + b]; } },
  leather: { name: 'leather', folds: 1.15, at: (s, t) => { const q = Math.abs(noise(s * 4, t * 4)) + 0.6 * Math.abs(noise(s * 8 + 9, t * 8)); return [0.86 + 0.45 * Math.min(0.4, q) + 0.14 * noise(s * 0.6, t * 0.6), 0]; } }
};

const cache = new Map();
/** A template's picture: { W, H, shade, part }. */
async function templateOf(url) {
  if (!cache.has(url)) cache.set(url, (async () => {
    const r = await fetch(url); if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    const bm = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }), W = bm.width, H = bm.height;
    const x = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true }); x.drawImage(bm, 0, 0); const d = x.getImageData(0, 0, W, H).data, shade = new Uint8Array(W * H), part = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) { shade[i] = d[4 * i]; part[i] = Math.round(d[4 * i + 1] / 20); } return { W, H, shade, part };
  })());
  return cache.get(url);
}
const rgb = (h) => [1, 3, 5].map((i) => 0.82 * parseInt(h.slice(i, i + 2), 16));   // (as the figures' own pictures are darkened for the game's light: tools/build_groom.sh --gain)

/** One texel: the fabric's colour there times the fold's shade. */
function dye(d, k, shade, ch, s, t, c) {
  const [l, m] = ch.F.at(s, t, c), f = Math.max(0.1, 1 + (shade / 128 - 1) * ch.F.folds) * l;
  for (let j = 0; j < 3; j++) d[k + j] = (ch.a[j] * (1 - m) + ch.b[j] * m) * f;
}

const TORSO = 88, ARM = 33, LEG = 44;                           // (the way round, cm)
/**
 * The clothes of av (a dressed Avatar) in these fabrics: choices { cloth, second, leather, linen }, each { fabric, colour, colour2 } or absent, to
 * leave it as it comes. name: whose template. skin: the median colour (sRGB) its bare hands should have, or null. Before it is given to the renderer.
 */
export async function wear(av, name, choices, skin = null) {
  let T = await templateOf(`data/templates/${name}-body.png`), mi = av.mesh.materials.findIndex((m) => /body/i.test(m.name)), src = av.skinPixels[mi];
  const pick = {}; for (const [k, v] of Object.entries(choices ?? {})) if (v?.fabric && PARTS[k] && k !== 'skin' && k !== 'kept') pick[PARTS[k]] = { F: FABRICS[v.fabric], a: rgb(v.colour), b: rgb(v.colour2 ?? '#efe9dc') };
  if (src.width !== T.W || src.height !== T.H) throw new Error('the template and the body are of different sizes');
  if (av.plainLegs) {                                          // (no apron on the legs under it: js/avatar.js plainLegs)
    const on = av.plainLegs, q = []; for (let i = 0; i < on.length; i += 5) if (on[i] === 1 && T.part[i] === PARTS.cloth) q.push(T.shade[i]); q.sort((a, b) => a - b);
    T = { ...T, part: T.part.slice(), shade: T.shade.slice() }; for (let i = 0; i < on.length; i++) if (on[i] === 3) { if (T.part[i] === PARTS.cloth) T.part[i] = PARTS.leather; } else if (on[i] === 2 || (on[i] && T.part[i] !== PARTS.cloth && T.part[i] !== PARTS.leather)) { T.part[i] = PARTS.cloth; T.shade[i] = q[q.length >> 1] ?? T.shade[i]; }
  }
  const out = new ImageData(new Uint8ClampedArray(src.data), T.W, T.H), d = out.data, mesh = av.mesh, B = mesh.skeleton.bones;
  if (skin) {                                                  // (the bare hands: their own picture brought to the new head's tone, and open to the skin tone setting)
    // (its own skin, and the skin painted with the clothes, a wrist in a cuff, each by itself: they are of different tones)
    // (lent: a modern figure's hands, dark-backed and pale-palmed or tanned: on someone else, half of that)
    const lent = !av.outfit;
    for (const own of [true, false]) {
      const q = [[], [], []], is = (i) => T.part[i] === 4 && src.data[4 * i + 3] > 220 === own; for (let i = 0; i < T.part.length; i += 7) if (is(i)) for (let j = 0; j < 3; j++) q[j].push(d[4 * i + j]);
      if (q[0].length < 200) continue;
      const m = q.map((a) => { a.sort((x, y) => x - y); return Math.max(1, a[a.length >> 1]); }), g = m.map((q, j) => skin[j] / q); if (!own && Math.max(...g) > 3) continue;   // (not skin but the bare ground of the picture)
      for (let i = 0; i < T.part.length; i++) if (is(i)) { for (let j = 0; j < 3; j++) d[4 * i + j] = lent ? skin[j] * Math.min(1.35, Math.max(0.35, d[4 * i + j] / m[j]) ** 0.4) : d[4 * i + j] * g[j]; d[4 * i + 3] = 255; }
    }
  }
  if (Object.keys(pick).length) {
    const at = (n) => { const m = invert(B.find((b) => b.name === n).boneInverse); return [m[12], m[13], m[14]]; }, P = mesh.fitPosition ?? mesh.position;
    const limb = B.map((b) => { const m = / ([LR]) (UpperArm|Forearm|Hand|Finger|Thigh|Calf|Foot|Toe)/.exec(b.name); return m ? (/Arm|arm|Hand|Finger/.test(m[2]) ? 'arm' : 'leg') + m[1] : ''; });
    const dom = (v) => { let bw = -1, bb = 0; for (let k = 0; k < 4; k++) { const w = (mesh.weights[v] >>> (8 * k)) & 255; if (w > bw) { bw = w; bb = (mesh.boneIdx[v] >>> (8 * k)) & 255; } } return limb[bb]; };
    const mid = at('Bip01 Spine2'), frames = {};
    for (const S of 'LR') for (const [k, a, b, c] of [['arm', 'UpperArm Forearm', 'Hand', ARM], ['leg', 'Thigh Calf', 'Foot', LEG]]) {
      const [a0, a1] = a.split(' '), o = at(`Bip01 ${S} ${a0}`), j = at(`Bip01 ${S} ${a1}`), e = at(`Bip01 ${S} ${b}`), x = e.map((q, i) => q - o[i]), l = Math.hypot(...x); x.forEach((q, i) => { x[i] = q / l; });
      const f = [0, -1, 0], n = f[1] * x[1], u = f.map((q, i) => q - n * x[i]), ul = Math.hypot(...u); u.forEach((q, i) => { u[i] = q / ul; });
      const dj = x.reduce((q, c, i) => q + c * (j[i] - o[i]), 0);
      frames[k + S] = { o, x, u, l, dj, off: j.map((c, i) => c - o[i] - x[i] * dj),   // (off: how far the elbow or knee stands off the straight line)
         w: [x[1] * u[2] - x[2] * u[1], x[2] * u[0] - x[0] * u[2], x[0] * u[1] - x[1] * u[0]], c };
    }
    const done = new Uint8Array(T.W * T.H), put = (where, fr) => eachTexel(mesh, mi, T.W, T.H, where, (k, x, y, z) => {
      const i = k >> 2, ch = pick[T.part[i]]; if (!ch || done[i]) return; done[i] = 1;
      if (TUBE[name] === T.part[i]) x = Math.abs(x);          // (its picture is one half, seen again on the other side)
      if (!fr || TUBE[name] === T.part[i]) {                                               // (round the waist by angle; over the chest and shoulders straight up, as cloth is cut, not fanned out from the neck)
        const a = Math.atan2(x / 0.17, -(y - mid[1]) / 0.12), up = Math.min(1, Math.max(0, (z - mid[2] + 0.08) / 0.1)), q = x / 0.17, f = Math.abs(q) < 1 ? Math.asin(q) : Math.sign(q) * (Math.PI / 2 + Math.abs(q) - 1);
        const b = y < mid[1] ? f : Math.sign(x || 1) * Math.PI - f; dye(d, k, T.shade[i], ch, ((a * (1 - up) + b * up) / (2 * Math.PI)) * TORSO, z * 100, TORSO); return;
      }
      const h = (x - fr.o[0]) * fr.x[0] + (y - fr.o[1]) * fr.x[1] + (z - fr.o[2]) * fr.x[2], bend = Math.max(0, h < fr.dj ? h / fr.dj : (fr.l - h) / (fr.l - fr.dj));
      const p = [x, y, z].map((c, i) => c - fr.o[i] - fr.off[i] * bend), q = (v) => p[0] * v[0] + p[1] * v[1] + p[2] * v[2];
      dye(d, k, T.shade[i], ch, (Math.atan2(q(fr.w), q(fr.u)) / (2 * Math.PI)) * fr.c, -q(fr.x) * 100, fr.c);
    });
    const of = (vs) => { const a = vs.map(dom); return a[0] === a[1] || a[0] === a[2] ? a[0] : a[1] === a[2] ? a[1] : a[0]; };
    put((vs) => !of(vs), null); for (const k of Object.keys(frames)) put((vs) => of(vs) === k, frames[k]);
    // (texels past the islands' edges, which filtering reaches: the plain colour)
    for (let i = 0; i < done.length; i++) if (!done[i] && pick[T.part[i]]) dye(d, 4 * i, T.shade[i], pick[T.part[i]], 0, 0, TORSO);
    // (the collar painted on the neck, in the head's picture)
    const hi = mesh.materials.findIndex((m) => /head/i.test(m.name) && !(m.flags & 2)), hs = av.skinPixels[hi];
    if (COLLARS.has(name) && hs && (av.neckCloth || av.headBare)) {
      const C = await templateOf(`data/templates/${name}-head.png`), W = hs.width, H = hs.height, im = new ImageData(new Uint8ClampedArray(hs.data), W, H), e = im.data, seen = new Uint8Array(W * H);
      const paint = (i, s, t) => { const n = Math.floor(((i / W | 0) * C.H) / H) * C.W + Math.floor(((i % W) * C.W) / W), ch = pick[C.part[n]]; seen[i] = 1; if (ch) dye(e, 4 * i, C.shade[n], ch, s, t, TORSO); }, on = (i) => !seen[i] && (av.neckCloth ? av.neckCloth[i] : !hs.data[4 * i + 3]);
      eachTexel(mesh, hi, W, H, (vs) => vs.every((v) => mesh.position[3 * v + 2] < mid[2] + 0.35), (k, x, y, z) => { if (on(k >> 2)) paint(k >> 2, (Math.atan2(x / 0.17, -(y - mid[1]) / 0.12) / (2 * Math.PI)) * TORSO, z * 100); });
      for (let i = 0; i < W * H; i++) if (on(i)) paint(i, 0, 0);
      av.skinPixels = av.skinPixels.slice(); av.images = av.images.slice(); av.skinPixels[hi] = im; av.images[hi] = await bitmapOf(im);
    }
    if (av.skirtImage && av.outfit?.skirt) {                    // (the skirt goes on from the torso: the same way round, its front at u 0.75)
      const K = av.outfit.skirt, S = await templateOf(`data/templates/${name}-skirt.png`), x = new OffscreenCanvas(S.W, S.H).getContext('2d', { willReadFrequently: true }); x.drawImage(av.skirtImage, 0, 0, S.W, S.H);
      const im = x.getImageData(0, 0, S.W, S.H), e = im.data, { top, down } = skirtPattern(mesh, K), V = K.texV ?? 1;
      for (let j = 0; j < S.H; j++) { const v = (j + 0.5) / S.H, t = v < V ? (top - down(v / V)) * 100 : (top - ((v - V) / (1 - V)) * K.length * 0.7) * 100; for (let i = 0; i < S.W; i++) { const n = j * S.W + i, ch = pick[S.part[n]]; if (ch) dye(e, 4 * n, S.shade[n], ch, ((i + 0.5) / S.W - 0.75) * TORSO, t, TORSO); } }
      av.skirtImage = made(await createImageBitmap(im), { im, opts: true });
      if (pick[1]) av.outfit = { ...av.outfit, skirt: { ...K, like: K.like ?? K, colour: pick[1].a.map((c) => (c / 255) ** 2.2) } };
    }
  }
  // (with their own head on, the skin painted with the clothes stays open to the skin tone, as js/avatar.js openSkin drew it: the monk's, groom's and alewife's
  // hands had kept their own colour; Dave, 30 Dec. skinPixels still tells the painted from the bare)
  const open = skin ? null : sourceOf(av.images[mi]); let shown = out;
  if (open?.width === T.W && open.height === T.H) { shown = new ImageData(new Uint8ClampedArray(d), T.W, T.H); for (let i = 0; i < T.part.length; i++) if (T.part[i] === PARTS.skin) shown.data[4 * i + 3] = Math.max(d[4 * i + 3], open.data[4 * i + 3]); }
  av.skinPixels = av.skinPixels.slice(); av.images = av.images.slice(); av.skinPixels[mi] = out; av.images[mi] = await bitmapOf(shown);
  av.cacheKey = `${av.cacheKey ?? av.body}~${JSON.stringify(choices ?? {})}`;   // (a modern figure as it comes has no key of its own: all of them were one, and the second wore the first one's shape; 30 Dec)
  return av;
}
