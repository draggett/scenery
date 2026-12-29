// node js/dress.test.mjs: another's head on a mannequin (js/dress.js putHead), and the clothes' templates and fabrics (js/fabric.js)
import { existsSync, readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { decodeMeshFile } from './avatar.js';
import { putHead } from './dress.js';
import { FABRICS, PARTS } from './fabric.js';
import { WARDROBE, canDress, outfitsFor, wornBy } from './wardrobe.js';
import { headTriangles } from './head-anchors.js';
globalThis.ImageData ??= class { constructor(d, w, h) { if (typeof d === 'number') { h = w; w = d; d = new Uint8ClampedArray(4 * w * h); } this.data = d; this.width = w; this.height = h; } };
globalThis.createImageBitmap ??= async (im) => ({ width: im.width, height: im.height });
let n = 0, bad = 0; const t = (what, ok, got) => { n++; if (!ok) { bad++; console.log('FAIL', what, got ?? ''); } };

const DIRS = ['../data/bodies/', '../../../../../head/data/bodies/', '../../head/data/bodies/'].map((p) => new URL(p, import.meta.url));
const mesh = (b) => { const d = DIRS.find((q) => existsSync(new URL(`${b}.mesh.bin`, q))); if (!d) return null; const u = readFileSync(new URL(`${b}.mesh.bin`, d)); return decodeMeshFile(u.buffer.slice(u.byteOffset, u.byteOffset + u.length)); };
const S = 128, plain = (r, g, b) => { const im = new ImageData(S, S); for (let i = 0; i < S * S; i++) im.data.set([r, g, b, 255], 4 * i); return im; };
const figure = (b, rgb) => { const m = mesh(b); return m && { body: b, mesh: m, images: m.materials.map(() => ({})), skinPixels: m.materials.map(() => plain(...rgb)), skinRef: {} }; };
const key = (P, v) => [0, 1, 2].map((k) => Math.round(P[3 * v + k] * 2e4)).join();
/** Open edges (one triangle's only) of a material, by where their ends are, that near the line round the neck. */
function open(m, mi, line, reach) {
  const NA = line.length, off = (v) => { const u = (Math.atan2(P[3 * v], -(P[3 * v + 1] - 0.004)) / (2 * Math.PI)) * NA + 2 * NA, i = Math.floor(u), f = u - i; return P[3 * v + 2] - line[i % NA] * (1 - f) - line[(i + 1) % NA] * f; };
  const E = new Map(), M = m.materials[mi], P = m.position;
  for (let i = M.first; i < M.first + M.count; i += 3) { const v = [0, 1, 2].map((k) => m.index[i + k]), q = v.map((x) => key(P, x)); if (new Set(q).size < 3) continue; for (let k = 0; k < 3; k++) { const a = q[k], b = q[(k + 1) % 3], e = a < b ? `${a}|${b}` : `${b}|${a}`; const g = E.get(e); if (g) g[1]++; else E.set(e, [v[k], 1]); } }
  return [...E.values()].filter(([v, c]) => c === 1 && Math.abs(off(v)) < reach && Math.hypot(P[3 * v], P[3 * v + 1]) > 0.035).map(([v]) => [P[3 * v], P[3 * v + 1], P[3 * v + 2], off(v)].map((x) => +x.toFixed(4)));
}

const pairs = [['sports_male_01', ['business_male_01', 'male_adult_08', 'male_adult_12', 'medical_male_01']], ['sports_female_01', ['business_female_01', 'female_adult_05', 'female_adult_09', 'medical_female_01']]];
let tried = 0;
for (const [base, heads] of pairs) for (const h of heads) {
  const av = figure(base, [200, 160, 140]), donor = figure(h, [120, 80, 60]); if (!av || !donor) { console.log(`(${h} on ${base}: not here, left out)`); continue; } tried++;
  const A = av.mesh, D = donor.mesh, name = `${h} on ${base}`, hi = A.materials.findIndex((m) => /head/i.test(m.name) && !(m.flags & 2)), hd = D.materials.find((m) => /head/i.test(m.name) && !(m.flags & 2));
  const r = await putHead(av, donor), m = av.mesh, M = m.materials[hi], line = [...r.line];
  t(`${name}: whole numbers of triangles, within the vertices`, m.index.length % 3 === 0 && m.index.every((v) => v < m.V) && m.position.length === 3 * m.V && m.uv.length === 2 * m.V && m.weights.length === m.V);
  t(`${name}: nothing lost its place`, m.position.every(Number.isFinite));
  t(`${name}: materials follow one another`, m.materials.every((q, i) => q.first === (i ? m.materials[i - 1].first + m.materials[i - 1].count : 0)) && m.materials.length === av.images.length);
  const gaps = open(m, hi, line, 0.004); t(`${name}: the join is closed`, !gaps.length, gaps.slice(0, 6));
  t(`${name}: the neck's girth changes little`, r.grow.every((g) => Math.abs(g) < 0.03), Math.max(...r.grow.map(Math.abs)));
  let same = 0, count = 0; for (let i = 0; i < hd.count; i += 3) { const a = m.index[M.first + i], b = m.index[M.first + i + 1]; if (a === b) continue; count++; if (key(m.position, a) === key(D.position, D.index[hd.first + i])) same++; }
  t(`${name}: the head's triangles in their own order (a captured face finds them so)`, count > 0.6 * (hd.count / 3) && same === count, [same, count]);
  t(`${name}: where they begin`, av.headShift === M.first - hd.first && av.base === h);
  t(`${name}: counted as the head`, headTriangles(m).length > 0.6 * (hd.count / 3), headTriangles(m).length);
  const o = av.skinPixels[hi].data; let off = 0; for (let i = 0; i < S * S; i++) off = Math.max(off, Math.abs(o[4 * i] - 120)); t(`${name}: the neck in the head's own tone`, off <= 90 && r.tone.every((q, k) => Math.abs(q - [121 / 201, 81 / 161, 61 / 141][k]) < 0.02), [off, r.tone]);
}
t('some heads to try', tried > 0);
// a modern figure's clothes on another (24 Dec): its own hair gone with its head, the join closed
for (const [base, h] of [['female_adult_01', 'medical_female_01'], ['business_female_01', 'female_adult_01'], ['male_adult_04', 'business_male_01'], ['male_adult_12', 'male_adult_08']]) {
  const av = figure(base, [200, 160, 140]), donor = figure(h, [120, 80, 60]); if (!av || !donor) continue;
  const A = av.mesh, cards = donor.mesh.materials.filter((q) => q.flags & 2).length, r = await putHead(av, donor, { collar: null }), m = av.mesh, hi = m.materials.findIndex((q) => /head/i.test(q.name) && !(q.flags & 2)), M = m.materials[hi], hb = m.skeleton.bones.findIndex((b) => / Head$/.test(b.name));
  t(`${h} in ${base}'s: only the hair of ${h}`, m.materials.filter((q) => q.flags & 2).length === cards && av.images.length === m.materials.length);
  let left = 0; for (let i = M.first; i < M.first + M.count; i += 3) { const q = [0, 1, 2].map((k) => m.index[i + k]); if (new Set(q).size === 3 && q.every((v) => v < A.V && (m.boneIdx[v] & 255) === hb && (m.weights[v] & 255) > 240 && Math.hypot(m.position[3 * v], m.position[3 * v + 1]) > 0.09)) left++; }
  t(`${h} in ${base}'s: nothing of the old head left`, !left, left);
  const gaps = open(m, hi, [...r.line], 0.004); t(`${h} in ${base}'s: the join is closed`, !gaps.length, gaps.slice(0, 6));
}

/** A PNG's green channel (8 bits, RGB, not interlaced). */
function green(f) {
  const b = readFileSync(new URL(f, import.meta.url)), W = b.readUInt32BE(16), H = b.readUInt32BE(20), type = b[25], C = type === 2 ? 3 : 4, z = []; let p = 8;
  while (p < b.length) { const l = b.readUInt32BE(p); if (b.toString('latin1', p + 4, p + 8) === 'IDAT') z.push(b.subarray(p + 8, p + 8 + l)); p += l + 12; }
  const d = inflateSync(Buffer.concat(z)), L = W * C, out = new Uint8Array(W * H); let prev = new Uint8Array(L);
  for (let y = 0; y < H; y++) {
    const f0 = d[y * (L + 1)], row = new Uint8Array(d.subarray(y * (L + 1) + 1, (y + 1) * (L + 1)));
    for (let i = 0; i < L; i++) { const a = i >= C ? row[i - C] : 0, u = prev[i], c = i >= C ? prev[i - C] : 0; const q = a + u - c, pa = Math.abs(q - a), pb = Math.abs(q - u), pc = Math.abs(q - c); row[i] += [0, a, u, (a + u) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? u : c][f0]; }
    for (let x = 0; x < W; x++) out[y * W + x] = row[x * C + 1]; prev = row;
  }
  return { W, H, out };
}
for (const [f, W, H] of [['groom-body', 2048, 2048], ['groom-skirt', 1024, 512], ['alewife-body', 2048, 2048], ['alewife-skirt', 2048, 1024], ['guard-skirt', 1024, 512], ['lutenist-skirt', 1024, 512], ['drummer-skirt', 1024, 512], ['flutist-skirt', 1024, 512], ...['rider', 'monk', 'lord', 'lady', 'nun', 'guard', 'lutenist', 'drummer', 'flutist', 'miniskirt'].map((q) => [`${q}-body`, 2048, 2048]), ...['monk', 'lord', 'lady', 'nun'].map((q) => [`${q}-head`, 2048, 2048]), ...Object.keys(WARDROBE).filter((q) => WARDROBE[q].modern).map((q) => [`${q}-body`, 1024, 1024])]) {
  const g = green(`../data/templates/${f}.png`), parts = new Set(g.out);
  t(`${f}: its size`, g.W === W && g.H === H, [g.W, g.H]);
  t(`${f}: only parts there are`, [...parts].every((q) => q % 20 === 0 && (q === 0 || Object.values(PARTS).includes(q / 20))) && parts.has(20), [...parts]);
}
for (const [k, F] of Object.entries(FABRICS)) {
  let ok = true; for (let i = 0; i < 4000; i++) { const [l, m] = F.at((i % 88) + 0.37 * (i % 7), -40 + i * 0.05, 88); if (!(l > 0.3 && l < 1.6 && m >= 0 && m <= 1)) ok = false; }
  t(`${k}: neither black nor glaring`, ok);
  t(`${k}: meets itself at the back`, [3, 20, 61].every((y) => { const a = F.at(-44 + 1e-4, y, 88), b = F.at(44 - 1e-4, y, 88); return Math.abs(a[1] - b[1]) < 0.5; }));
}
// the wardrobe (js/wardrobe.js): what someone says they wear, checked
t('a man is offered the men\'s clothes only', outfitsFor('male_adult_08').filter(([, o]) => !o.modern).map(([k]) => k).join() === 'groom,rider,lord,monk,guard,drummer,lutenist');
t('a woman the women\'s', outfitsFor('female_adult_01').filter(([, o]) => !o.modern).map(([k]) => k).join() === 'alewife,flutist,lady,nun,miniskirt');
t('the modern clothes too, each with its own cut', outfitsFor('male_adult_08').filter(([, o]) => o.modern).length === 8 && outfitsFor('female_adult_01').filter(([, o]) => o.modern).length === 6);
t('the medieval figures are as they come', !canDress('monk') && !outfitsFor('lady').length && wornBy('monk', { outfit: 'groom' }) === null);
t('the wrong cut, or none there is, is left off', [['male_adult_08', { outfit: 'lady' }], ['male_adult_08', { outfit: 'constructor' }], ['nobody', { outfit: 'groom' }], ['male_adult_08', null], ['male_adult_08', { outfit: 5 }]].every(([b, w]) => wornBy(b, w) === null));
t('fabrics and colours checked', JSON.stringify(wornBy('male_adult_08', { outfit: 'groom', x: 1, cloths: { cloth: { fabric: 'check', colour: '#AA3311', colour2: '#ffffff' }, second: { fabric: 'wool', colour: '#112233', colour2: '#ffffff' }, leather: { fabric: 'toString', colour: '#112233' }, skin: { fabric: 'wool', colour: '#112233' } } }))
  === JSON.stringify({ outfit: 'groom', cloths: { cloth: { fabric: 'check', colour: '#aa3311', colour2: '#ffffff' }, second: { fabric: 'wool', colour: '#112233' } } }));
t('every row is a part there is', Object.values(WARDROBE).every((o) => Object.keys(o.rows).every((k) => PARTS[k])));

console.log(`${n - bad} of ${n} checks pass`); if (bad) process.exit(1);
