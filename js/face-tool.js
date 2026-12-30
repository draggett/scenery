// The face tool's page (face-tool.html; Dave, 21 Dec): stage 1, looking. The figure is drawn by the game's renderer in its rest
// pose; stage 2, marking what is skin and what is hair (js/head-marks.js); the fitting and painting are the game's (js/my-face.js, js/head-warp.js, js/face-bake3.js with { inspect: true }).
// One selected spot (a triangle of the head and the place in it) is shown in the photos, on the head and in the texture.
import { bitmapOf } from './pixels.js';
import { MeshRenderer } from './mesh-gpu.js';
import { Avatar, BODIES, skinTint } from './avatar.js';
import { faces2 } from './face-pair.js';
import { BS } from './face-drive.js';
import { lookAt, multiply, perspective } from './mat4.js';
import { reconstruct, usable } from './face-3d.js';
import { warpToFace, graphOf } from './head-warp.js';
import { evenUp } from './face-even.js';
import { posedPositions, headTriangles } from './head-anchors.js';
import { recolourHair, measureHairline } from './hair-colour.js';
import { MARKS, forgetShared, isMarks, keepOwn, marksKey, ownMarks, pack, sharedMarks, unpack } from './head-marks.js';
import { applyFixes, fixesFor, isFixes, keepFixes } from './face-fixes.js';
import { keptPack, wearExpressions } from './face-creases.js';
import { focalAt, pointsFromPhotos, paintFace, photos3FromStore, skinFromPhotos, skinTone, srgbLin } from './my-face.js';

const $ = (id) => document.getElementById(id), store = (k) => localStorage.getItem('scenery.' + k), json = (k) => { try { return JSON.parse(store(k) || 'null'); } catch { return null; } };
const status = (t) => { $('status').textContent = t; };
const SRC = [[61, 220, 132], [74, 168, 255], [255, 157, 59]], NAMES = ['front', 'left', 'right'], OWN = '#ffb02e', FIT = '#35d0ff';
const enc = (c) => 255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.max(0, c) ** (1 / 2.4) - 0.055), LIN = new Float32Array(256).map((_, i) => srgbLin(i / 255));
const LOCAL = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);

const [landmarks, anchorData] = await Promise.all(['data/head-landmarks.json', 'data/head-anchors.json'].map((u) => fetch(u).then((r) => r.json()).then((d) => d.bodies)));
const renderer = await MeshRenderer.create($('gpu'));
renderer.noShadows = true; renderer.clearColor = { r: 0.13, g: 0.14, b: 0.17, a: 1 };

const pair = faces2({ renderer, $, load: () => Avatar.load(fig.av.body, { bald: $('hair').value === 'bald' }), wear: (av) => wearExpressions(av, fig.an.anchors, keptPack()), back: () => making() });   // the old and the new face side by side
let fig = null, cap = null, sel = null, key = null;                        // the figure (see loadFigure), the capture { views, rec, hl, tone }, the spot { t, l: [3] }
const view = { yaw: 0, pitch: 0.02, dist: 0.62 };

// ---- captures: this browser's last one, those saved on this machine (py/serve.py writes captures/), or files
// (a browser keeps them apart for each address: Dave, 21 Dec, captured his face in the game on the server and looked for it at localhost)
const mineName = () => (store('facePhoto3') ? `my last one, at ${location.host}` : `none captured at ${location.host} yet`);
$('capture').add(new Option(mineName(), 'mine'));
function showWhere() {
  $('where').hidden = !!store('facePhoto3');
  $('where').innerHTML = `No capture of your face at this address, <b>${location.host}</b>, yet. A browser keeps captures apart for each address, so one made in the game somewhere else does not show here. Either <a href="scene-player.html?scene=castle">capture it in the game here</a>, or open this tool where you made it (“Face tool” under Face shape in the game), press “Save capture” there, and “Open a file…” here.`;
}
showWhere();
// (captured again in the game in another tab: shown here at once)
let fresh = 0; addEventListener('storage', (e) => { if (e.key !== 'scenery.facePhoto3') return; clearTimeout(fresh); fresh = setTimeout(() => { $('capture').options[0].text = mineName(); showWhere(); if (store('facePhoto3')) { $('capture').value = 'mine'; chooseCapture('mine'); } }, 800); });
if (LOCAL) try {
  const t = await (await fetch('captures/')).text(), names = [...t.matchAll(/href="(\d{8}-\d{6})\/"/g)].map((m) => m[1]).sort().reverse();
  const other = await Promise.all(names.map((n) => n > '20261222' && fetch(`captures/${n}/relaxed.png`, { method: 'HEAD' }).then((r) => r.ok, () => false)));   // (photos of expressions, js/expressions.js, are kept there too)
  for (const n of names.filter((_, i) => !other[i])) $('capture').add(new Option(`saved ${n.slice(6, 8)}/${n.slice(4, 6)} ${n.slice(9, 11)}:${n.slice(11, 13)}:${n.slice(13)}`, n));
} catch { /* no list here */ }
async function pictureOf(blob) {
  const b = await createImageBitmap(blob), c = new OffscreenCanvas(b.width, b.height), g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(b, 0, 0); return g.getImageData(0, 0, b.width, b.height);
}
/** A saved capture's views (py/serve.py's capture.json, or one file with its pictures inside); blobOf(view) gives a picture. */
async function savedViews(rec, blobOf) {
  if (!Array.isArray(rec?.views) || rec.views.length !== 3) throw new Error('not a face capture');
  return Promise.all(rec.views.map(async (v) => ({ pixels: await pictureOf(await blobOf(v)), crop: v.crop.slice(0, 2), W: v.frame[0], H: v.frame[1], lm: v.landmarks, f: +v.f > 0 ? +v.f : null, still: v.still ? 1 : 0 })));
}
async function setCapture(views, fixes) {
  if (!views) { cap = null; return; }
  if (isFixes(fixes, 3) && !fixesFor(views).length) keepFixes(views, fixes);   // (patches put right, saved with it)
  // (captured before 21 Dec: the points are the live tracker's, off the pictures if the head moved: found again in them)
  let off = null, lost = false;
  if (!views.every((v) => v.still)) { status('Finding your face in the photos…'); try { off = await pointsFromPhotos(views); lost = !off; } catch (e) { console.warn('points in the photos', e); lost = true; } if (off) views[0].f = null; }
  const f = views[0].f || focalAt(views, +store('camDist') || 50);
  views.forEach((v) => { v.f = f; });
  cap = { views, rec: reconstruct(views.map((v) => ({ lm: v.lm, W: v.W, H: v.H })), { focal: f }), hl: measureHairline(views[0])?.u ?? null, tone: skinFromPhotos(views), mine: false, off, lost, fix: fixesFor(views) };
}
async function chooseCapture(name) {
  status('Reading the capture…');
  try {
    if (name === 'mine') { await setCapture(await photos3FromStore(json('facePhoto3'))); if (cap) cap.mine = true; }
    else { const r = await fetch(`captures/${name}/capture.json`); if (!r.ok) throw new Error(`no capture.json in ${name}`); await setCapture(await savedViews(await r.json(), async (v) => (await fetch(`captures/${name}/${v.image}`)).blob())); }
  } catch (e) { cap = null; status(''); showPhotos(); report(); await bake(); status(`That capture could not be read: ${e.message}`); return; }
  sel = key = null; showPhotos(); report(); await bake();
}
$('open').onclick = () => $('files').click();
$('keep').onclick = async () => {                              // the capture shown, as one file to open at another address
  if (!cap) return;
  const views = await Promise.all(cap.views.map(async (v, i) => {
    let png = v.jpg; if (!png) { const c = new OffscreenCanvas(v.pixels.width, v.pixels.height); c.getContext('2d').putImageData(v.pixels, 0, 0); const b = await c.convertToBlob({ type: 'image/png' }); png = await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); }); }
    return { name: NAMES[i], png, crop: v.crop, frame: [v.W, v.H], landmarks: v.lm, f: v.f, still: v.still ? 1 : 0 };
  }));
  const a = document.createElement('a'), t = new Date(), two = (n) => String(n).padStart(2, '0');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ views, ...(cap.fix.length ? { fixes: cap.fix } : {}) })], { type: 'application/json' })); a.download = `face-capture-${t.getFullYear()}${two(t.getMonth() + 1)}${two(t.getDate())}-${two(t.getHours())}${two(t.getMinutes())}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  status(`Downloaded: ${a.download}. It holds your photos: keep it to yourself.`);
};
$('files').onchange = async (e) => {
  const fs = [...e.target.files]; e.target.value = ''; if (!fs.length) return;
  try {
    const j = fs.find((f) => /\.json$/i.test(f.name)); if (!j) throw new Error('choose the .json file too');
    const rec = JSON.parse(await j.text());
    if (isMarks(rec)) { openMarks(rec); return; }
    const views = await savedViews(rec, async (v) => { if (v.png) return (await fetch(v.png)).blob(); const f = fs.find((x) => x.name === v.image); if (!f) throw new Error(`choose ${v.image} too`); return f; });
    await setCapture(views, rec.fixes); if (![...$('capture').options].some((o) => o.value === 'file')) $('capture').add(new Option('the file you opened', 'file')); $('capture').value = 'file';
    sel = key = null; showPhotos(); report(); await bake();
  } catch (err) { status(`That file could not be read: ${err.message}`); }
};

// ---- the figure
for (const [v, t] of BODIES) if (landmarks[v] || !/adult|business|medical/.test(v)) $('figure').add(new Option(t, v));
const landmarksOf = (av) => landmarks[av.headFrom ?? av.body] ?? landmarks[av.base];
const anchorsOf = (av) => { const own = !av.headFrom && anchorData[av.body], b = own || anchorData[av.base]; return own || !av.headShift ? b : { ...b, anchors: b.anchors.map((a) => a && [a[0] + av.headShift, ...a.slice(1)]) }; };
let job = 0, loads = 0;
async function loadFigure() {
  const mine = ++loads, body = $('figure').value; status('Loading the figure…');
  try {
    let av = await Avatar.load(body, { bald: $('hair').value === 'bald' });
    if (mine !== loads) return;
    av.pos = [0, 0, 0]; av.yaw = 0; av.update(0);
    $('hair').disabled = !!av.base;                            // (a dressed figure keeps its own hair)
    if (fig?.h) renderer.removeAvatar(fig.h);
    const m = av.mesh, hi = m.materials.findIndex((x) => /head/i.test(x.name) && !(x.flags & 2)), g = graphOf(m), rep = new Map();
    for (let v = 0; v < m.V; v++) { const n = g.nodeOf[v]; if (n >= 0 && g.piece[n] === g.skin && !g.inner[n] && !rep.has(n)) rep.set(n, v); }
    fig = { av, hi, an: anchorsOf(av), d: landmarksOf(av), tris: headTriangles(m).filter((t) => t >= m.materials[hi].first && t < m.materials[hi].first + m.materials[hi].count), points: [...rep.values()], P: Float32Array.from(m.position), Q: null, h: null, layers: {}, info: null,
      rest: { skin: Float32Array.from(av.skin), matrix: Float32Array.from(av.matrix), eyes: av.headWorld() } };   // (as it stands by itself: beside its new face, or making one, it is elsewhere)
    fig.edges = (() => { const e = new Set(), out = []; for (const t of fig.tris) { const n = [0, 1, 2].map((k) => g.nodeOf[m.index[t + k]]); if (!n.every((x) => rep.has(x))) continue; for (const [a, b] of [[0, 1], [1, 2], [2, 0]]) { const k = n[a] < n[b] ? `${n[a]},${n[b]}` : `${n[b]},${n[a]}`; if (!e.has(k)) { e.add(k); out.push([rep.get(n[a]), rep.get(n[b])]); } } } return out; })();
    sel = key = null;
    await loadMarks(fig);
    await wearExpressions(av, fig.an.anchors, keptPack()).catch((e) => console.warn('own expressions', e));
    await bake();
  } catch (e) { console.error(e); status(`${$('figure').selectedOptions[0].text}: could not be loaded here (${e.message})`); }
}
const posedAt = (pos) => posedPositions({ mesh: { ...fig.av.mesh, position: pos }, skin: fig.rest.skin, matrix: fig.rest.matrix });

const fitted = (f, c) => warpToFace(f.av.mesh, f.an.anchors, evenUp(c.rec.X, +$('even').value), c.mine ? (json('shape')?.strength ?? 1.2) / 1.2 : 1);
$('even').value = json('shape')?.even ?? 0;
/** Evened up (js/face-even.js): the head's shape only, the paint stays on it. One's own capture: kept, and the game uses it too. */
$('even').oninput = () => { const f = fig; if (!f?.Q || !cap || !f.posedP) return; f.Q = fitted(f, cap); f.posedQ = posedAt(f.Q); f.normalsQ = normalsOf(f.posedQ); $('morph').oninput(); fitInfo(); };
$('even').onchange = () => { const s = cap?.mine && json('shape'); if (s) localStorage.setItem('scenery.shape', JSON.stringify({ ...s, even: +$('even').value })); };
/** The fit and the paint, as the game does them, and the pictures of what they did. */
async function bake() {
  if (!fig) return;
  const mine = ++job, f = fig, { av, an, d, hi } = f, own = av.skinPixels[hi], c = cap, bald = $('hair').value === 'bald' && !av.base;
  f.Q = null; f.info = null; f.layers = { own };
  const skin = { measured: null, light: 0, warm: 0, sat: 0, ...(c && !c.mine ? { measured: c.tone } : json('skin') || {}) };
  f.target = skin.measured || skin.light || skin.warm || skin.sat ? skinTone(skin, av.skinRef) : null; f.tint = skinTint(av.skinRef, f.target);
  if (c) {
    status('Fitting the head to your face…'); await new Promise((r) => setTimeout(r, 30));
    f.Q = fitted(f, c);
    status('Painting your photos onto it…'); await new Promise((r) => setTimeout(r, 30)); f.stale = false;
    const res = await paintFace(av, d, an, c.rec, c.views, f.tint, { hairline: bald ? c.hl : null, detail: +store('faceDetail') || 1.5, inspect: true, marks: packed(f), fixes: c.fix });
    if (mine !== job) return;
    if (res) {
      f.info = res.info; f.layers.erased = res.info.erased;
      f.finish = () => {                                       // (again after a patch: js/face-fixes.js)
        f.layers.painted = f.info.image;
        if (bald) { const r = recolourHair(av, an.anchors, null, new ImageData(new Uint8ClampedArray(f.info.image.data), own.width, own.height), { bald: true, hairline: c.hl, movedVerts: av.mesh.baldSeam?.length ? new Set(av.mesh.baldSeam) : null }); if (r.head) f.layers.painted = r.head[1]; }
      };
      f.finish();
      f.layers.source = sourcePicture(f.info); f.layers.kind = kindPicture(f.info);
      f.texelAt = new Map(); f.info.parts.idx.forEach((o, j) => f.texelAt.set(o, j));
    }
  }
  f.posedP = posedAt(f.P); f.posedQ = f.Q ? posedAt(f.Q) : null; f.normals = normalsOf(f.posedP); f.normalsQ = f.posedQ && normalsOf(f.posedQ);
  const w = f.rest.eyes; f.centre = [w[0], w[1] - 0.02, w[2]];
  for (const o of $('layer').options) o.disabled = !f.layers[o.value];
  if ($('layer').selectedOptions[0].disabled) $('layer').value = f.layers.painted ? 'painted' : 'own'; else if (f.layers.painted && !f.asked) $('layer').value = 'painted';
  await showLayer(); showMarking(); report(); fitInfo(); showPhotos(); showSpot(); status(c ? '' : 'No capture here yet: capture your face in the game (in this browser), or open a saved one.');
}

// ---- marking: what each part of the head's texture is (js/head-marks.js), painted on the head or the texture
const brush = { tool: -1, uv: null, at: null };                // tool: -1 looking, 0 taking marks off, else the mark; uv, at: where it is, in the texture and on the head's picture
const radius = () => +$('size').value * fig.markW / 1024 / 2;  // (texels: the same size on the face whatever the texture's)
const BAD = 5, GOOD = 6, RED = [255, 60, 60];                  // the tools for bad colouring (js/face-fixes.js): brush the patch, then click the colour it should have
const packed = (f) => (f.marks.some((v) => v) || f.fix.length ? { figure: f.markKey, w: f.markW, h: f.markH, runs: pack(f.marks), ...(f.fix.length ? { fix: f.fix } : {}) } : null);
async function loadMarks(f) {
  const own = f.av.skinPixels[f.hi]; f.markKey = marksKey(f.av); f.markW = own.width; f.markH = own.height; f.undo = [];
  const mine = ownMarks(f.markKey), all = mine ? null : await sharedMarks(f.markKey), m = [mine, all].find((x) => x && x.w === f.markW && x.h === f.markH);
  f.marks = m ? unpack(m) : new Uint8Array(f.markW * f.markH); f.fix = m?.fix || []; f.bad = null; f.from = m ? (m === mine ? 'browser' : 'all') : '';
  // (the skin's usual brightness on this figure, for "only what is darker than skin")
  const d = own.data, l = []; for (let i = 0; i < d.length; i += 4 * 37) if (d[i + 3] >= 220) l.push(grey(d, i)); f.skinLight = l.length ? l.sort((a, b) => a - b)[l.length >> 1] : 160;
  markPicture(f);
}
/** The marks as a see-through picture, all of it or only the box [x0, y0, x1, y1]. */
function markPicture(f, box = [0, 0, f.markW - 1, f.markH - 1]) {
  const [x0, y0, x1, y1] = box, w = x1 - x0 + 1, h = y1 - y0 + 1, im = new ImageData(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const m = f.marks[(y + y0) * f.markW + x + x0]; if (m) { const o = 4 * (y * w + x), c = MARKS[m - 1].colour; im.data[o] = c[0]; im.data[o + 1] = c[1]; im.data[o + 2] = c[2]; im.data[o + 3] = 255; } }
  if (!f.markPic) f.markPic = new OffscreenCanvas(f.markW, f.markH);
  f.markPic.getContext('2d').putImageData(im, x0, y0);
}
/** A texture with the marks laid over it, for the head. */
function marked(im) {
  if (!$('showmarks').checked || !(fig.marks.some((v) => v) || fig.bad)) return im;
  const out = new ImageData(new Uint8ClampedArray(im.data), im.width, im.height), d = out.data; if (im.width !== fig.markW) return im;
  for (let i = 0; i < fig.marks.length; i++) { const m = fig.marks[i]; if (m) { const c = MARKS[m - 1].colour, o = 4 * i; for (let k = 0; k < 3; k++) d[o + k] = 0.5 * d[o + k] + 0.5 * c[k]; d[o + 3] = 0; } }
  for (const [u, v, r] of fig.bad || []) discs(u, v, r, (i) => { const o = 4 * i; if (!d[o + 3] && d[o] === RED[0]) return; for (let k = 0; k < 3; k++) d[o + k] = 0.5 * im.data[o + k] + 0.5 * RED[k]; d[o + 3] = 0; });
  return out;
}
function discs(u, v, r, put) { const W = fig.markW, H = fig.markH, X = u * W, Y = v * H, q = r * W; for (let y = Math.max(0, Math.floor(Y - q)); y <= Math.min(H - 1, Math.ceil(Y + q)); y++) for (let x = Math.max(0, Math.floor(X - q)); x <= Math.min(W - 1, Math.ceil(X + q)); x++) if (Math.hypot(x + 0.5 - X, y + 0.5 - Y) <= q) put(y * W + x); }
const snapshot = () => ({ runs: pack(fig.marks), fix: fig.fix, cap, capFix: cap?.fix });
let stroke = null;
function beginStroke() { stroke = { before: snapshot(), box: null, dots: [], rub: [], bad: fig.bad }; }
function dropStroke() { if (!stroke) return; fig.marks = unpack({ w: fig.markW, h: fig.markH, runs: stroke.before.runs }); fig.bad = stroke.bad; stroke = null; markPicture(fig); drawTexture(); }
function endStroke() {
  const f = fig, st = stroke; stroke = null; if (!st) return;
  if (brush.tool === BAD) { if (f.bad) brush.tool = GOOD; showLayer(); showMarking(); return; }
  if (st.rub.length) rubFixes(st.rub);
  f.undo.push(st.before); if (f.undo.length > 40) f.undo.shift();
  if (brush.tool || pack(f.marks).join() !== st.before.runs.join()) marksChanged(); else fixesChanged();
}

// ---- bad colouring (js/face-fixes.js): f.bad: the patch being marked, [[u, v, radius], ...] in the texture (0-1 of its width)
const texelOf = (u, v) => Math.min(fig.markH - 1, v * fig.markH | 0) * fig.markW + Math.min(fig.markW - 1, u * fig.markW | 0);
/** The place on the captured face at a spot of the texture, and how many metres a texel is there; or null. */
function placeOf(u, v) {
  const p = fig.info.pos, W = fig.markW, i = texelOf(u, v), at = (j) => (p[3 * j] === p[3 * j] ? [p[3 * j], p[3 * j + 1], p[3 * j + 2]] : null), c = at(i); if (!c) return null;
  const s = [1, -1, W, -W].flatMap((d) => { const q = at(i + 3 * d); return q ? [Math.hypot(q[0] - c[0], q[1] - c[1], q[2] - c[2]) / 3] : []; }).sort((a, b) => a - b);
  return s.length ? { at: c, m: s[s.length >> 1] } : null;
}
/** The patch marked takes the colour at u, v: kept with the capture if its colouring came mostly from the photos, else with the figure. */
function takeColour(u, v) {
  const f = fig, dabs = f.bad; if (!dabs || !f.info) return;
  const round = (l, k) => l.map((x) => Math.round(x * k) / k), good = placeOf(u, v), ps = dabs.map(([a, b]) => placeOf(a, b));
  // (the photos cover it, or all but: the side of the nose has gaps that no photo sees, on every figure; and the figure's own paint is neither dark nor hair there)
  const e = f.info.erased.data, near = (a, b, r) => { const q = 1.5 * r + 6 / f.markW; return Math.max(...[[0, 0], [q, 0], [-q, 0], [0, q], [0, -q]].map(([x, y]) => f.info.wmap[texelOf(a + x, b + y * f.markW / f.markH)] || 0)); };
  const photos = dabs.reduce((s, [a, b, r]) => { const i = texelOf(a, b); return s + (near(a, b, r) > 0.5 && e[4 * i + 3] >= 128 && grey(e, 4 * i) > 0.7 * f.skinLight ? 1 : 0); }, 0);
  const mine = photos > dabs.length / 2 && good && ps.some(Boolean);
  f.undo.push(snapshot()); if (f.undo.length > 40) f.undo.shift();
  if (mine) cap.fix = [...cap.fix, { at: dabs.flatMap(([, , r], i) => (ps[i] ? round([...ps[i].at, r * f.markW * ps[i].m], 1e5) : [])), good: round(good.at, 1e5) }].slice(-60);
  else f.fix = [...f.fix, { at: round(dabs.flat(), 1e5), good: round([u, v], 1e5) }].slice(-60);
  f.bad = null; brush.tool = BAD; brush.uv = brush.at = null; fixesChanged();
  status(mine ? 'Put right. It came with your photos, so it is kept with this capture, for every figure.' : 'Put right. It is the figure’s own paint, so it is kept with this figure’s marks.');
}
/** Take off the patches that these dabs touch. */
function rubFixes(rub) {
  const f = fig, H = f.markH / f.markW;
  f.fix = f.fix.filter((x) => { for (let k = 0; k < x.at.length; k += 3) if (rub.some(([u, v, r]) => Math.hypot(u - x.at[k], (v - x.at[k + 1]) * H) < r + x.at[k + 2] * 0.6)) return false; return true; });
  if (!cap?.fix.length || !f.info) return;
  const ps = rub.map(([u, v, r]) => { const p = placeOf(u, v); return p && [...p.at, r * f.markW * p.m]; }).filter(Boolean);
  cap.fix = cap.fix.filter((x) => { for (let k = 0; k < x.at.length; k += 4) if (ps.some((p) => Math.hypot(p[0] - x.at[k], p[1] - x.at[k + 1], p[2] - x.at[k + 2]) < p[3] + x.at[k + 3] * 0.6)) return false; return true; });
}
/** The patches kept, and shown at once: put onto the painted face as it was before any. */
function fixesChanged() {
  const f = fig, i = f.info, stale = f.stale;
  if (cap && !keepFixes(cap.views, cap.fix)) f.full = true; if (cap?.views) delete cap.views.fixes;
  if (i) { i.image.data.set(i.plain.image); i.parts.A.set(i.plain.A); i.parts.B.set(i.plain.B); i.parts.Q.set(i.plain.Q); applyFixes(i.image, i.parts, i.tn, f.fix, cap?.fix, i.pos, i.leave); f.finish(); }
  marksChanged(); f.stale = stale; showMarking();
}
function marksChanged() {
  const f = fig, m = packed(f), room = keepOwn(f.markKey, m ?? (f.from === 'all' ? { figure: f.markKey, w: f.markW, h: f.markH, runs: [0, f.markW * f.markH] } : null));   // (all of everybody's rubbed out: an empty map of one's own)
  f.from = 'browser'; f.stale = true; f.full = !room; showLayer(); showMarking();
}
/** A dab of the patch of bad colouring, and its mirror image; none where the last nearly was. */
function badDab(u, v) {
  const r = radius() / fig.markW, H = fig.markH / fig.markW, l = fig.bad || [], add = [];
  for (const c of $('both').checked && Math.abs(u - 0.5) > r / 4 ? [u, 1 - u] : [u]) if (l.length + add.length < 900 && !l.some((d) => Math.hypot(d[0] - c, (d[1] - v) * H) < 0.3 * r && d[2] >= 0.9 * r)) add.push([c, v, r]);
  if (add.length) fig.bad = [...l, ...add];
}
/** One dab at a place in the texture (0-1 across and down), and its mirror image. */
function dab(u, v) {
  if (brush.tool === BAD) { badDab(u, v); return; }
  if (!brush.tool) for (const c of $('both').checked ? [u, 1 - u] : [u]) stroke.rub.push([c, v, radius() / fig.markW]);
  const f = fig, W = f.markW, H = f.markH, r = radius(), own = f.av.skinPixels[f.hi].data, dark = $('darker').checked && brush.tool > 0;
  for (const c of $('both').checked && Math.abs(u - 0.5) * W > 0.5 ? [u, 1 - u] : [u]) {
    const X = c * W, Y = v * H, x0 = Math.max(0, Math.floor(X - r)), x1 = Math.min(W - 1, Math.ceil(X + r)), y0 = Math.max(0, Math.floor(Y - r)), y1 = Math.min(H - 1, Math.ceil(Y + r)); if (x1 < x0 || y1 < y0) continue;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { if ((x + 0.5 - X) ** 2 + (y + 0.5 - Y) ** 2 > r * r) continue; const i = y * W + x; if (dark && grey(own, 4 * i) > 0.9 * f.skinLight && own[4 * i + 3] >= 200) continue; f.marks[i] = brush.tool; }
    markPicture(f, [x0, y0, x1, y1]);
  }
}
function strokeTexture(a, b) {
  const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / Math.max(1, radius() * 0.4)));
  for (let i = 1; i <= n; i++) dab((a[0] + (b[0] - a[0]) * i / n) / fig.markW, (a[1] + (b[1] - a[1]) * i / n) / fig.markH);
  drawTexture();
}
/** Where the pointer is on the head: the place in the texture, on the head's picture, and how many of its pixels a texel takes. */
function headAt(e) {
  if (pair.on) return null;
  const m = fig.av.mesh, X = shownPosed(), p = inCanvas($('over'), e), h = find(p, (v) => project(X, v)); if (!h) return null;
  const vs = [0, 1, 2].map((i) => m.index[h.t + i]), u = vs.map((v) => [m.uv[2 * v], m.uv[2 * v + 1]]), q = vs.map((v) => project(X, v)), area = (a) => Math.abs((a[1][0] - a[0][0]) * (a[2][1] - a[0][1]) - (a[2][0] - a[0][0]) * (a[1][1] - a[0][1]));
  return { uv: [0, 1].map((c) => h.l.reduce((s, l, i) => s + l * u[i][c], 0)), at: p, scale: Math.sqrt(area(q) / Math.max(1e-12, area(u) * fig.markW * fig.markH)) };
}
function hover(e) { const h = headAt(e); brush.at = h; brush.uv = h && [h.uv]; drawTexture(); }
function strokeHead(a, b) {
  const n = Math.min(12, Math.max(1, Math.ceil(Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY) / 5)));
  for (let i = 1; i <= n; i++) { const h = headAt({ clientX: a.clientX + (b.clientX - a.clientX) * i / n, clientY: a.clientY + (b.clientY - a.clientY) * i / n }); brush.at = h; brush.uv = h && [h.uv]; if (h) { dab(...h.uv); stroke.dots.push(h); } }
  drawTexture();
}
/** On the head's picture: the brush's outline, and the stroke being painted (the head's own texture follows when it ends). */
function drawBrush(x, k) {
  if (brush.tool < 0) return;
  if (brush.tool === GOOD) { if (brush.at) { x.strokeStyle = '#fff'; x.lineWidth = 2 * k; x.beginPath(); x.arc(brush.at.at[0], brush.at.at[1], 6 * k, 0, 7); x.stroke(); } return; }
  const c = brush.tool === BAD ? RED : brush.tool ? MARKS[brush.tool - 1].colour : [255, 255, 255];
  if (stroke) { x.fillStyle = `rgba(${c},.5)`; x.beginPath(); for (const h of stroke.dots) { const r = radius() * h.scale; x.moveTo(h.at[0] + r, h.at[1]); x.arc(h.at[0], h.at[1], r, 0, 7); } x.fill(); }
  if (brush.at) { x.strokeStyle = '#fff'; x.lineWidth = 1.5 * k; x.beginPath(); x.arc(brush.at.at[0], brush.at.at[1], radius() * brush.at.scale, 0, 7); x.stroke(); }
}
const TOOLS = [[-1, 'Look', 'Click a spot to see where it comes from; drag the head to turn it.'], ...MARKS.map((m) => [m.id, m.name[0].toUpperCase() + m.name.slice(1), m.does[0].toUpperCase() + m.does.slice(1) + '.']), [BAD, 'Bad colour', 'Brush over a blemish: then click the colour it should have.'], [GOOD, 'Good colour', 'Now click good skin: the patch in red takes its colour. To mark more of the blemish first, press “Bad colour” again.'], [0, 'Take marks off', 'Rubs marks out: that part goes back to the game’s own guess, a patch to its own colour.']];
$('tools').innerHTML = TOOLS.map(([id, t]) => `<button data-tool="${id}" aria-pressed="${id === -1}">${id > 0 && id !== GOOD ? `<i class="sw" style="background:rgb(${id === BAD ? RED : MARKS[id - 1].colour})"></i>` : ''}${t}</button>`).join('');
$('tools').onclick = (e) => { const b = e.target.closest('[data-tool]'); if (!b || !fig?.marks) return; brush.tool = +b.dataset.tool; if (brush.tool !== BAD && brush.tool !== GOOD && fig.bad) { fig.bad = null; showLayer(); } brush.uv = brush.at = null; if (brush.tool > -1) { sel = key = null; showSpot(); showPhotos(); if (!$('showmarks').checked) { $('showmarks').checked = true; showLayer(); } } showMarking(); drawTexture(); };
function showMarking() {
  for (const b of $('tools').children) { const id = +b.dataset.tool; b.setAttribute('aria-pressed', String(id === brush.tool)); b.disabled = id === BAD ? !fig?.info : id === GOOD ? !fig?.bad : false; }
  $('over').style.cursor = $('tex').style.cursor = brush.tool > -1 ? 'crosshair' : ''; $('tex').style.touchAction = brush.tool > -1 ? 'none' : '';   // (a finger paints there, not scrolls)
  const f = fig, any = f?.marks && (f.marks.some((v) => v) || f.fix.length > 0), patches = cap?.fix?.length || 0;
  $('undo').disabled = !(f?.undo?.length || f?.bad); $('wipe').disabled = !any && !patches; $('share').disabled = !any; $('again').disabled = !cap || !f?.stale;
  const t = TOOLS.find((q) => q[0] === brush.tool)[2];
  $('hint').textContent = t + (brush.tool > -1 && brush.tool !== GOOD ? ' Paint on the head or the texture. To turn the head: right button, Shift, or two fingers.' : '')
    + (f?.full ? ' This browser has no room to keep the marks: save them.' : any ? (f.from === 'all' ? ' This figure’s marks are the ones everybody has.' : ' Your marks are kept in this browser, and its game uses them.') : '') + (patches ? ` ${patches} ${patches === 1 ? 'patch is' : 'patches are'} kept with this capture.` : '') + (f?.stale && cap ? ' Not yet used on the face below: press Repaint.' : '');
}
$('undo').onclick = () => {
  const f = fig; if (!f) return; if (f.bad) { f.bad = null; if (brush.tool === GOOD) brush.tool = BAD; showLayer(); showMarking(); return; }
  const r = f.undo.pop(); if (!r) return; const same = pack(f.marks).join() === r.runs.join(); f.marks = unpack({ w: f.markW, h: f.markH, runs: r.runs }); f.fix = r.fix; if (cap && r.cap === cap) cap.fix = r.capFix;
  markPicture(f); if (!same) f.stale = true; fixesChanged();
};
$('wipe').onclick = () => { const f = fig; if (!f?.marks) return; f.undo.push(snapshot()); const had = f.marks.some((v) => v); f.marks.fill(0); f.fix = []; f.bad = null; if (cap) cap.fix = []; markPicture(f); if (had) f.stale = true; fixesChanged(); };
$('again').onclick = async () => { brush.tool = -1; brush.uv = brush.at = null; await bake(); };
$('showmarks').onchange = () => showLayer();
$('share').onclick = async () => {
  const f = fig, m = packed(f); if (!m) return;
  if (LOCAL) {
    try { const r = await fetch('/dev/head-marks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(m) }); if (!r.ok) throw new Error(`${r.status} ${r.statusText}`); forgetShared(); status(`Saved: ${(await r.json()).saved}`); }
    catch (e) { status(`Could not be saved: ${e.message}`); }
    return;
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(m)], { type: 'application/json' })); a.download = `head-marks-${f.markKey}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); status(`Downloaded: ${a.download}`);
};
/** Marks from a file, onto the figure shown. */
function openMarks(m) {
  const f = fig; if (!f || m.w !== f.markW || m.h !== f.markH || (m.figure && m.figure !== f.markKey)) { status(`Those marks are for ${m.figure || 'another figure'}: choose it first.`); return; }
  const map = unpack(m); f.undo.push(snapshot()); f.marks = map; f.fix = m.fix || []; markPicture(f); f.stale = true; fixesChanged(); status('Marks opened.');
}

// ---- the texture's pictures
const grey = (d, o) => 0.3 * d[o] + 0.59 * d[o + 1] + 0.11 * d[o + 2];
/** Each painted texel in its photos' colours, mixed by their shares; the figure's own in grey; bright spots, toned down, in white. */
function sourcePicture(info) {
  const { data, width: W, height: H } = info.erased, out = new ImageData(W, H), q = out.data;
  for (let o = 0; o < q.length; o += 4) { q[o] = q[o + 1] = q[o + 2] = 0.55 * grey(data, o); }
  info.parts.idx.forEach((o, j) => {
    const w = info.wmap[o >> 2]; for (let c = 0; c < 3; c++) { let v = 0; for (let k = 0; k < info.nV; k++) v += info.share[j * info.nV + k] * SRC[k][c]; if (info.shine[j]) v = 0.4 * v + 150; q[o + c] = q[o + c] * (1 - w) + v * w; }
  });
  return out;
}
const KINDS = [['skin', [70, 190, 110]], ['partly skin', [255, 190, 60]], ['not skin: features, hair', [225, 80, 80]], ['hair erased to skin', [180, 110, 255]], ['cloth or hair, left alone', [120, 130, 150]]];
function kindOf(info, o) {
  const a = info.before.data, b = info.erased.data;
  if (info.keep?.[o >> 2]) return 4;
  if (Math.abs(a[o] - b[o]) + Math.abs(a[o + 1] - b[o + 1]) + Math.abs(a[o + 2] - b[o + 2]) > 6) return 3;
  return b[o + 3] >= 220 ? 0 : b[o + 3] >= 40 ? 1 : 2;
}
function kindPicture(info) {
  const { data, width: W, height: H } = info.before, out = new ImageData(W, H), q = out.data;
  for (let o = 0; o < q.length; o += 4) { const g = grey(data, o), c = KINDS[kindOf(info, o)][1]; for (let k = 0; k < 3; k++) q[o + k] = 0.5 * g + 0.5 * c[k]; }
  return out;
}
/** A texture as the game shows it: its skin (the alpha) in the skin tone. */
function asSeen(im, tint) {
  const out = new ImageData(new Uint8ClampedArray(im.data), im.width, im.height), d = out.data;
  for (let o = 0; o < d.length; o += 4) { const a = d[o + 3] / 255; if (tint && a) for (let c = 0; c < 3; c++) d[o + c] = enc(LIN[d[o + c]] * (1 + (tint[c] - 1) * a)); d[o + 3] = 255; }
  return out;
}
let texPic = null;                                             // the texture panel's picture, without the marks
async function showLayer() {
  const f = fig, name = $('layer').value, im = f?.layers[name]; if (!im) return;
  const flat = name === 'source' || name === 'kind', shown = flat ? (() => { const x = new ImageData(new Uint8ClampedArray(im.data), im.width, im.height); for (let o = 3; o < x.data.length; o += 4) x.data[o] = 255; return x; })() : asSeen(im, f.tint);
  texPic = new OffscreenCanvas(im.width, im.height); texPic.getContext('2d').putImageData(shown, 0, 0);
  // (its part that the face and ears use; the whole texture is mostly neck and scalp)
  drawTexture();
  $('key').innerHTML = name === 'source' ? [...NAMES.map((n, k) => [n + ' photo', SRC[k]]), ['the figure\'s own', [90, 90, 90]], ['bright spots, toned down', [235, 235, 235]]].map(([t, c]) => `<span><i class="sw" style="background:rgb(${c})"></i>${t}</span>`).join('')
    : name === 'kind' ? KINDS.map(([t, c]) => `<span><i class="sw" style="background:rgb(${c})"></i>${t}</span>`).join('') : '';
  const head = $('onhead').checked ? im : f.layers.painted || im, plain = head === im && flat;
  const bmp = await bitmapOf(marked(head));
  if (f !== fig) return;
  f.av.ownImages = { [f.hi]: bmp }; f.av.ownPositions = shapeAt(+$('morph').value);
  if (f.h) renderer.removeAvatar(f.h);
  f.h = renderer.addAvatar(f.av); f.h.tint = plain ? null : f.tint; f.h.hideCards = !!f.av.bald; making(); await pair.shown(f);
}
/** The four expressions, as photographed on expressions.html, made as far as the sliders say. */
function making() {
  if (pair.on) return;                                        // (both at once then: js/face-pair.js)
  const { av, h } = fig, own = av.ownFace; $('exprs').hidden = !own; if (!h || !own) return;
  const k = [...$('exprs').querySelectorAll('[type=range]')].map((x) => +x.value), bs = new Float32Array(BS.length); own.vals.forEach((b, e) => b.forEach((v, i) => { bs[i] = Math.min(1, bs[i] + v * k[e]); }));
  own.full ??= own.add; own.add = $('moves').checked ? own.full : own.full.map(() => ({}));
  av.faceState = k.some((v) => v) ? { q: null, bs } : { q: null, bs: new Float32Array(BS.length) }; av.update(0);
  if (!$('creases').checked) own.w = null;
  renderer.updateAvatar(h, 0);
}
$('exprs').oninput = () => { if (fig) making(); };
$('layer').onchange = () => { if (fig) fig.asked = true; showLayer(); }; $('onhead').onchange = () => showLayer();
/** The head part-way from the figure's own shape (0) to yours (1). */
function shapeAt(t) { const { P, Q } = fig; if (!Q || !t) return Float32Array.from(P); const o = new Float32Array(P.length); for (let i = 0; i < o.length; i++) o[i] = P[i] + t * (Q[i] - P[i]); return o; }
$('morph').oninput = () => { if (fig?.h?.ownPos) { fig.av.ownPositions = shapeAt(+$('morph').value); renderer.device.queue.writeBuffer(fig.h.ownPos, 0, fig.av.ownPositions); pair.reshaped(fig); } };

const texBox = () => { const W = texPic.width; return [0.1 * W, 0, 0.8 * W, 0.62 * W]; };   // the face, ears and brow
function drawTexture() {
  if (!texPic) return;
  const cv = $('tex'), b = texBox(), k = 1100 / b[2]; cv.width = 1100; cv.height = Math.round(b[3] * k);
  const x = cv.getContext('2d'); x.imageSmoothingEnabled = k < 1; x.drawImage(texPic, ...b, 0, 0, cv.width, cv.height);
  if (fig.markPic && $('showmarks').checked) { x.globalAlpha = 0.5; x.drawImage(fig.markPic, ...b, 0, 0, cv.width, cv.height); x.globalAlpha = 1; }
  if (fig.bad && $('showmarks').checked) { x.fillStyle = `rgba(${RED},.5)`; x.beginPath(); for (const [u, v, r] of fig.bad) { const X = (u * texPic.width - b[0]) * k, Y = (v * texPic.height - b[1]) * k; x.moveTo(X + r * texPic.width * k, Y); x.arc(X, Y, r * texPic.width * k, 0, 7); } x.fill(); }
  if (brush.uv) { x.strokeStyle = '#fff'; x.lineWidth = 1.5; for (const u of brush.uv) { x.beginPath(); x.arc((u[0] * texPic.width - b[0]) * k, (u[1] * texPic.height - b[1]) * k, brush.tool === GOOD ? 7 : radius() * k, 0, 7); x.stroke(); } }
  if (sel) { const m = fig.av.mesh, W = texPic.width, H = texPic.height, p = [0, 1].map((c) => sel.l.reduce((s, l, i) => s + l * m.uv[2 * m.index[sel.t + i] + c], 0)); cross(x, (p[0] * W - b[0]) * k, (p[1] * H - b[1]) * k); }
}
function cross(x, a, b, r = 11) { const u = r / 11; for (const [w, c] of [[4 * u, '#000'], [2 * u, '#ffe600']]) { x.lineWidth = w; x.strokeStyle = c; x.beginPath(); x.arc(a, b, r, 0, 7); x.moveTo(a - r - 5, b); x.lineTo(a - 3, b); x.moveTo(a + 3, b); x.lineTo(a + r + 5, b); x.moveTo(a, b - r - 5); x.lineTo(a, b - 3); x.moveTo(a, b + 3); x.lineTo(a, b + r + 5); x.stroke(); } }

// ---- the photos
let phCv = [];
function showPhotos() {
  $('keep').disabled = !cap;
  const box = $('photos');
  if (!cap) { box.innerHTML = '<p>No photos to show. Capture your face in the game’s lobby at this same address, or open a saved capture.</p>'; phCv = []; return; }
  if (phCv.length !== 3) { box.innerHTML = ''; phCv = NAMES.map((n, k) => { const d = document.createElement('div'), t = document.createElement('div'), c = document.createElement('canvas'); t.className = 'cap'; t.innerHTML = `<i class="sw" style="background:rgb(${SRC[k]})"></i>${n} photo`; d.append(t, c); box.append(d); c.onclick = (e) => pickPhoto(k, e); return c; }); }
  const use = usable(cap.views.map((v) => ({ lm: v.lm, W: v.W, H: v.H })));
  cap.views.forEach((v, k) => {
    const c = phCv[k], s = 2, x = (c.width = v.pixels.width * s, c.height = v.pixels.height * s, c.getContext('2d'));
    const o = new OffscreenCanvas(v.pixels.width, v.pixels.height); o.getContext('2d').putImageData(v.pixels, 0, 0); x.drawImage(o, 0, 0, c.width, c.height);
    const ip = fig?.info?.inPhoto?.[k];
    const big = 8 * c.width / (c.getBoundingClientRect().width || c.width);   // (the mark: as large on the screen whatever the photo's size)
    if (ip && $('mesh2').checked) { x.strokeStyle = 'rgba(53,208,255,.95)'; x.lineWidth = 1.3; x.beginPath(); for (const [a, b] of fig.edges) { if (!(ip.face.get(a) > 0.05 && ip.face.get(b) > 0.05)) continue; const p = ip.uv.get(a), q = ip.uv.get(b); if (p && q) { x.moveTo(p[0] * s, p[1] * s); x.lineTo(q[0] * s, q[1] * s); } } x.stroke(); }
    else v.lm.forEach((p, i) => { x.fillStyle = use[k][i] ? 'rgba(53,208,255,.8)' : 'rgba(160,160,170,.35)'; x.fillRect((p[0] - v.crop[0]) * s - 1.5, (p[1] - v.crop[1]) * s - 1.5, 3, 3); });
    if (key !== null) { const p = v.lm[key]; x.globalAlpha = use[k][key] ? 1 : 0.4; cross(x, (p[0] - v.crop[0]) * s, (p[1] - v.crop[1]) * s, big); x.globalAlpha = 1; }
    else if (sel && ip) { const vs = [0, 1, 2].map((i) => fig.av.mesh.index[sel.t + i]); if (sel.l.reduce((t, l, i) => t + l * ip.face.get(vs[i]), 0) > 0) { const p = [0, 1].map((a) => sel.l.reduce((t, l, i) => t + l * ip.uv.get(vs[i])[a], 0)); cross(x, p[0] * s, p[1] * s, big); } }
  });
}
$('mesh2').onchange = showPhotos;
/** What the photos themselves allow: size, light. */
function report() {
  if (!cap) { $('report').innerHTML = '<p>None yet.</p>'; return; }
  const line = (ok, t) => `<p class="${ok ? 'good' : 'warn'}">${t}</p>`, v = cap.views[0], L = v.lm, w = Math.hypot(L[454][0] - L[234][0], L[454][1] - L[234][1]);
  const mean = (ids) => { const s = [0, 0, 0]; let n = 0; for (const i of ids) for (let dy = -5; dy <= 5; dy++) for (let dx = -5; dx <= 5; dx++) { const x = Math.round(L[i][0] - v.crop[0]) + dx, y = Math.round(L[i][1] - v.crop[1]) + dy; if (x < 0 || y < 0 || x >= v.pixels.width || y >= v.pixels.height) continue; const o = 4 * (y * v.pixels.width + x); for (let c = 0; c < 3; c++) s[c] += LIN[v.pixels.data[o + c]]; n++; } return s.map((q) => q / Math.max(1, n)); };
  const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2], A = mean([50, 205, 117]), B = mean([280, 425, 346]), all = mean([50, 280, 151, 205, 425, 9]), rb = all[0] / Math.max(1e-6, all[2]), side = Math.max(lum(A), lum(B)) / Math.max(1e-6, Math.min(lum(A), lum(B)));
  // (how many texels this figure's texture gives the same width, ear to ear by the nose: along the points between)
  const m = fig?.av.mesh, uvAt = (i) => { const a = fig.an.anchors[i]; return a && [0, 1].map((c) => (1 - a[1] - a[2]) * m.uv[2 * m.index[a[0]] + c] + a[1] * m.uv[2 * m.index[a[0] + 1] + c] + a[2] * m.uv[2 * m.index[a[0] + 2] + c]); };
  const row = fig ? [234, 50, 4, 280, 454].map(uvAt) : [], tw = row.length && row.every(Boolean) ? fig.layers.own.width * row.slice(1).reduce((q, p, i) => q + Math.hypot(p[0] - row[i][0], p[1] - row[i][1]), 0) : 0, big = !tw || w >= 0.9 * tw;
  const far = cap.off ? cap.off.map((d, k) => [Math.round(d), NAMES[k]]).filter((q) => q[0] >= 8) : [];
  $('report').innerHTML = (cap.lost ? line(false, 'The key points could not be found again in these photos: they may sit a little off.') : far.length ? line(true, `Your head was moving as this was taken: the key points were ${far.map((q) => `${q[0]} pixels off in the ${q[1]} photo`).join(', ')}. Put right.`) : '')
    + line(big, `Your face is <b>${Math.round(w)}</b> pixels wide in a ${v.W} × ${v.H} picture. ${!tw ? '' : big ? 'As much as this figure’s texture can show.' : `This figure’s texture has room for about ${Math.round(tw / 10) * 10}: come closer to the camera for more detail.`}`)
    + line(rb > 1.5, rb > 1.5 ? 'The light’s colour looks natural.' : `The light on you is ${rb < 1.1 ? 'very ' : ''}blue, as from a screen. Daylight or a warm lamp would show your own colour.`)
    + line(side < 1.5, side < 1.5 ? 'The light is even from side to side.' : `One cheek is ${side.toFixed(1)} times as bright as the other. Face the window or lamp.`);
}
function fitInfo() {
  const i = fig?.Q?.info; if (!i) { $('fitinfo').innerHTML = '<p>Nothing fitted yet.</p>'; return; }
  const mm = fig.points.map((v) => moveOf(v)).sort((a, b) => a - b), k = 1000 * Math.hypot(...fig.av.mesh.modelMat.slice(0, 3));
  $('fitinfo').innerHTML = `<p>${i.anchors} of the 468 points found on your face pull the head into shape.</p><p>The head’s points move ${mm[mm.length >> 1].toFixed(1)} mm for the most part, ${mm[mm.length - 1].toFixed(0)} mm at most.</p><p>It misses your measured points by ${(i.miss * k).toFixed(1)} mm on average.</p>${i.stray.length ? `<p class="warn">${i.stray.length} left out, as they asked for a move far from their neighbours’: ${i.stray.slice(0, 12).join(', ')}${i.stray.length > 12 ? '…' : ''}</p>` : '<p class="good">None had to be left out.</p>'}`;
}
const moveOf = (v) => 1000 * Math.hypot(...[0, 1, 2].map((c) => fig.posedQ[3 * v + c] - fig.posedP[3 * v + c]));

// ---- the head
let cam = null;
function setCam() {
  const c = $('gpu'), r = $('head').getBoundingClientRect(), W = Math.max(2, Math.round(r.width * devicePixelRatio)), H = Math.max(2, Math.round(r.height * devicePixelRatio));
  if (c.width !== W || c.height !== H || !cam) renderer.resize(W, H);
  if ($('over').width !== W) $('over').width = W; if ($('over').height !== H) $('over').height = H;
  const T = fig.centre, cp = Math.cos(view.pitch), yaw = pair.on ? 0 : view.yaw, d = [Math.sin(yaw) * cp, Math.sin(view.pitch), Math.cos(yaw) * cp], eye = T.map((t, i) => t + view.dist * d[i]);
  cam = { eye, view: lookAt(eye, T, [0, 1, 0]), proj: perspective(0.5, W / H, 0.05, 20), W, H }; cam.vp = multiply(cam.proj, cam.view);
  renderer.setLights({ sun: { direction: [-d[0] * 0.8 + 0.2, -0.5, -d[2] * 0.8], colour: [1, 1, 1], intensity: 1.1 }, sky: [0.62, 0.62, 0.64], ground: [0.42, 0.4, 0.38] }, 1);
}
const project = (X, v) => { const m = cam.vp, a = X[3 * v], b = X[3 * v + 1], c = X[3 * v + 2], w = m[3] * a + m[7] * b + m[11] * c + m[15]; return [((m[0] * a + m[4] * b + m[8] * c + m[12]) / w + 1) / 2 * cam.W, (1 - (m[1] * a + m[5] * b + m[9] * c + m[13]) / w) / 2 * cam.H, w]; };
function normalsOf(X) {
  const m = fig.av.mesh, g = graphOf(m), N = new Float32Array(3 * g.N), out = new Float32Array(X.length);
  for (const t of fig.tris) { const [a, b, c] = [0, 1, 2].map((k) => m.index[t + k]), e = [0, 1, 2].map((k) => X[3 * b + k] - X[3 * a + k]), f = [0, 1, 2].map((k) => X[3 * c + k] - X[3 * a + k]), n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]]; for (const v of [a, b, c]) for (let k = 0; k < 3; k++) N[3 * g.nodeOf[v] + k] += n[k]; }
  for (const v of fig.points) for (let k = 0; k < 3; k++) out[3 * v + k] = N[3 * g.nodeOf[v] + k];
  // (outward: most of them point away from the head's middle)
  const c = [0, 1, 2].map((k) => fig.points.reduce((s, v) => s + X[3 * v + k], 0) / fig.points.length); let s = 0; for (const v of fig.points) s += Math.sign([0, 1, 2].reduce((t, k) => t + (X[3 * v + k] - c[k]) * out[3 * v + k], 0));
  if (s < 0) for (let i = 0; i < out.length; i++) out[i] = -out[i];
  return out;
}
const faces = (X, N, v) => (cam.eye[0] - X[3 * v]) * N[3 * v] + (cam.eye[1] - X[3 * v + 1]) * N[3 * v + 1] + (cam.eye[2] - X[3 * v + 2]) * N[3 * v + 2] > 0;
function drawOver() {
  const x = $('over').getContext('2d'), k = devicePixelRatio; x.clearRect(0, 0, cam.W, cam.H);
  const f = fig, quiet = brush.tool > -1, sets = quiet ? [] : [[$('showOwn').checked, f.posedP, f.normals, OWN], [$('showFit').checked && f.posedQ, f.posedQ, f.normalsQ, FIT]].filter((s) => s[0]);
  if (f.posedQ && $('join').checked && sets.length === 2) { x.strokeStyle = 'rgba(255,255,255,.55)'; x.lineWidth = k; x.beginPath(); for (const v of f.points) if (faces(f.posedP, f.normals, v)) { const a = project(f.posedP, v), b = project(f.posedQ, v); x.moveTo(a[0], a[1]); x.lineTo(b[0], b[1]); } x.stroke(); }
  for (const [, X, N, col] of sets) {
    x.fillStyle = x.strokeStyle = col;
    if ($('wire').checked) { x.globalAlpha = 0.6; x.lineWidth = k; x.beginPath(); for (const [a, b] of f.edges) if (faces(X, N, a) && faces(X, N, b)) { const p = project(X, a), q = project(X, b); x.moveTo(p[0], p[1]); x.lineTo(q[0], q[1]); } x.stroke(); x.globalAlpha = 1; }
    else for (const v of f.points) if (faces(X, N, v)) { const p = project(X, v); x.fillRect(p[0] - 1.3 * k, p[1] - 1.3 * k, 2.6 * k, 2.6 * k); }
  }
  drawBrush(x, k);
  if (sel) { const m = f.av.mesh, X = shownPosed(), p = [0, 1, 2].map((i) => project(X, m.index[sel.t + i])); cross(x, ...[0, 1].map((c) => sel.l.reduce((s, l, i) => s + l * p[i][c], 0)), 10 * k); }
}
let shown = { t: -1 };
function shownPosed() { const t = +$('morph').value; if (shown.t !== t || shown.P !== fig.posedP || shown.Q !== fig.posedQ) { const { posedP: P, posedQ: Q } = fig, X = Q && t ? P.map((p, i) => p + t * (Q[i] - p)) : P; shown = { t, P, Q, X }; } return shown.X; }
function frame() { requestAnimationFrame(frame); draw(); }
function draw() {
  if (!fig?.h || !fig.centre) return;
  setCam(); pair.frame(fig, view); renderer.updateAvatar(fig.h, 0, [0, 0]); renderer.render(cam); if (!pair.on) drawOver(); else $('over').getContext('2d').clearRect(0, 0, cam.W, cam.H);
}
requestAnimationFrame(frame);
window.faceTool = { pair, draw, renderer, get fig() { return fig; }, get cap() { return cap; }, get cam() { return cam; }, view };   // (for tests)
{ // turning, coming closer, clicking; with a brush in hand, painting (turning then with the right button, Shift, or two fingers)
  const el = $('over'), at = new Map(); let moved = 0, gap = 0, painting = false;
  const turn = (dx, dy) => { view.yaw -= dx * 0.008; view.pitch = Math.max(-1.2, Math.min(1.2, view.pitch + dy * 0.008)); };
  el.oncontextmenu = (e) => e.preventDefault();
  el.onpointerdown = (e) => {
    el.setPointerCapture(e.pointerId); at.set(e.pointerId, [e.clientX, e.clientY]); gap = 0;
    if (at.size > 1) { if (painting) { painting = false; dropStroke(); } moved = 99; return; }
    moved = 0; painting = brush.tool > -1 && e.button === 0 && !e.shiftKey && !!fig?.h;
    if (painting && brush.tool === GOOD) { painting = false; const h = headAt(e); if (h) takeColour(...h.uv); moved = 99; }
    else if (painting) { beginStroke(); strokeHead(e, e); } else if (brush.tool > -1) moved = 99;
  };
  el.onpointermove = (e) => {
    const p = at.get(e.pointerId); if (!p) { if (brush.tool > -1 && fig?.h && !at.size) hover(e); return; }
    const dx = e.clientX - p[0], dy = e.clientY - p[1]; at.set(e.pointerId, [e.clientX, e.clientY]);
    if (at.size === 2) { const [a, b] = [...at.values()], g = Math.hypot(a[0] - b[0], a[1] - b[1]); if (gap) near(gap / g); gap = g; if (brush.tool > -1) turn(dx / 2, dy / 2); return; }
    if (painting) { strokeHead({ clientX: p[0], clientY: p[1] }, e); return; }
    moved += Math.abs(dx) + Math.abs(dy); if (moved > 4) turn(dx, dy);
  };
  const up = (e) => { const was = at.delete(e.pointerId); if (painting && was) { painting = false; if (e.type === 'pointerup') endStroke(); else dropStroke(); return; } if (was && !at.size && moved <= 4 && e.type === 'pointerup') pickHead(e); };
  el.onpointerup = up; el.onpointercancel = up; el.onpointerleave = () => { if (!at.size) { brush.uv = brush.at = null; if (brush.tool > -1) drawTexture(); } };
  el.addEventListener('wheel', (e) => { e.preventDefault(); near(Math.exp(e.deltaY * (e.ctrlKey ? 0.01 : 0.0015))); }, { passive: false });
}
const near = (k) => { view.dist = Math.max(0.12, Math.min(1.5, view.dist * k)); };
document.querySelectorAll('[data-turn]').forEach((b) => { b.onclick = () => { view.yaw = +b.dataset.turn; view.pitch = 0.02; }; });

// ---- the spot: where a click falls, by the triangle that holds it nearest the camera
/** pt: the click; at(v): a vertex on that picture as [x, y, depth] or null. */
function find(pt, at) {
  const m = fig.av.mesh; let best = null;
  for (const t of fig.tris) {
    const p = [0, 1, 2].map((k) => at(m.index[t + k])); if (p.some((q) => !q)) continue;
    const [a, b, c] = p, den = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]); if (Math.abs(den) < 1e-9) continue;
    const l1 = ((b[1] - c[1]) * (pt[0] - c[0]) + (c[0] - b[0]) * (pt[1] - c[1])) / den, l2 = ((c[1] - a[1]) * (pt[0] - c[0]) + (a[0] - c[0]) * (pt[1] - c[1])) / den, l = [l1, l2, 1 - l1 - l2];
    if (Math.min(...l) < 0) continue; const z = l[0] * a[2] + l[1] * b[2] + l[2] * c[2]; if (!best || z < best.z) best = { t, l, z };
  }
  return best;
}
function pick(pt, at, dot = null) { key = dot; sel = dot >= 468 ? null : find(pt, at); drawTexture(); showPhotos(); showSpot(); }
const inCanvas = (cv, e) => { const r = cv.getBoundingClientRect(), k = Math.min(r.width / cv.width, r.height / cv.height), ox = (r.width - cv.width * k) / 2, oy = (r.height - cv.height * k) / 2; return [(e.clientX - r.left - ox) / k, (e.clientY - r.top - oy) / k]; };
function pickHead(e) { if (!fig?.h || pair.on) return; const X = shownPosed(); pick(inCanvas($('over'), e), (v) => project(X, v)); }
// (on a key point, or as near as makes no odds: that point, found in each photo by itself; Dave, 21 Dec: his pupil and the tip of his
// nose were marked in the wrong place in the other photos. The pupils move with the gaze: no place on the head follows them)
function dotAt(k, p, reach) { const v = cap.views[k]; let best = null, d = reach; v.lm.forEach((q, i) => { const e = Math.hypot(q[0] - v.crop[0] - p[0], q[1] - v.crop[1] - p[1]) - (i === 468 || i === 473 ? 0.4 * reach : 0); if (e < d) { d = e; best = i; } }); return best; }
function pickPhoto(k, e) { const ip = fig?.info?.inPhoto?.[k]; if (!ip) return; const p = inCanvas(phCv[k], e), dot = dotAt(k, [p[0] / 2, p[1] / 2], 5 * phCv[k].width / phCv[k].getBoundingClientRect().width / 2), l = dot === null ? null : cap.views[k].lm[dot], c = cap.views[k].crop, at = l ? [l[0] - c[0], l[1] - c[1]] : [p[0] / 2, p[1] / 2]; pick(at, (v) => { const u = ip.uv.get(v); return u && [u[0], u[1], ip.z.get(v)]; }, dot); }
const texAt = (e) => { const b = texBox(), k = b[2] / $('tex').width, p = inCanvas($('tex'), e); return [p[0] * k + b[0], p[1] * k + b[1]]; };
{ const el = $('tex'); let from = null;
  el.onpointerdown = (e) => {
    if (!texPic || e.button) return; const p = texAt(e), m = fig.av.mesh;
    if (brush.tool < 0) { pick(p, (v) => [m.uv[2 * v] * texPic.width, m.uv[2 * v + 1] * texPic.height, 0]); return; }
    if (brush.tool === GOOD) { takeColour(p[0] / texPic.width, p[1] / texPic.height); return; }
    el.setPointerCapture(e.pointerId); from = p; beginStroke(); strokeTexture(p, p);
  };
  el.onpointermove = (e) => { if (brush.tool < 0 || !texPic) return; const p = texAt(e); brush.uv = [[p[0] / texPic.width, p[1] / texPic.height]]; brush.at = null; if (from) { strokeTexture(from, p); from = p; } else drawTexture(); };
  const up = (e) => { if (!from) return; from = null; if (e.type === 'pointerup') endStroke(); else dropStroke(); };
  el.onpointerup = up; el.onpointercancel = up; el.onpointerleave = () => { if (!from) { brush.uv = null; drawTexture(); } };
}

function showSpot() {
  const el = $('spot');
  let h = '';
  if (key !== null) {
    const use = usable(cap.views.map((v) => ({ lm: v.lm, W: v.W, H: v.H }))), guess = NAMES.filter((_, k) => !use[k][key]);
    h = `<p><b>${key === 468 ? 'Your right pupil' : key === 473 ? 'Your left pupil' : key > 468 ? `Key point ${key}, on the ${key < 473 ? 'right' : 'left'} iris` : `Key point ${key}`}</b>, as found in each photo.${guess.length ? ` Turned away in the ${guess.join(' and ')} photo: only a guess there (faint).` : ''}</p>`;
    if (!sel) { el.innerHTML = h + (key >= 468 ? '<p>It moves as you look about, so it has no fixed place on the head or the texture.</p>' : ''); return; }
  }
  if (!sel) { el.innerHTML = '<p>Click a spot in a photo, on the head or in the texture.</p>'; return; }
  const f = fig, m = f.av.mesh, vs = [0, 1, 2].map((i) => m.index[sel.t + i]), W = texPic.width, H = texPic.height, uv = [0, 1].map((c) => sel.l.reduce((s, l, i) => s + l * m.uv[2 * vs[i] + c], 0));
  const o = 4 * (Math.min(H - 1, uv[1] * H | 0) * W + Math.min(W - 1, uv[0] * W | 0)), i = f.info, rgb = (im) => { const d = im.data, a = d[o + 3] / 255; return [0, 1, 2].map((c) => Math.round(enc(LIN[d[o + c]] * (f.tint ? 1 + (f.tint[c] - 1) * a : 1)))); };
  const sw = (t, im) => (im ? `<span style="margin-right:10px"><i class="sw" style="background:rgb(${rgb(im)})"></i>${t}</span>` : '');
  if (i) {
    const j = f.texelAt.get(o), w = j === undefined ? 0 : i.wmap[o >> 2];
    if (w < 0.02) h += '<p>None of its colour comes from your photos: it is the figure’s own.</p>';
    else { h += `<p>${Math.round(100 * w)}% from your photos:</p><p>` + NAMES.map((n, k) => { const s = Math.round(100 * i.share[j * i.nV + k]); return s ? `<span style="margin-right:10px"><i class="sw" style="background:rgb(${SRC[k]})"></i>${n} ${s}%</span>` : ''; }).join('') + '</p>'; if (i.shine[j]) h += '<p class="warn">A bright spot in the photo; toned down toward the skin’s colour.</p>'; }
    h += `<p>Counts as: ${KINDS[kindOf(i, o)][0]}.</p>`;
  }
  h += `<p>${sw('figure’s own', f.layers.own)}${sw('erased', f.layers.erased)}${sw('now', f.layers.painted)}</p>`;
  if (f.posedQ) {
    const mv = Math.hypot(...[0, 1, 2].map((c) => sel.l.reduce((s, l, k) => s + l * (f.posedQ[3 * vs[k] + c] - f.posedP[3 * vs[k] + c]), 0))) * 1000;
    h += `<p>Moved ${mv.toFixed(1)} mm to fit you.</p>`;
  }
  el.innerHTML = h;
}

$('figure').onchange = () => { $('hair').value = 'own'; loadFigure(); }; $('hair').onchange = loadFigure; $('capture').onchange = (e) => { if (e.target.value !== 'file') chooseCapture(e.target.value); };
// (as you are in the game, to start with)
const body = store('body'); if ([...$('figure').options].some((o) => o.value === body)) $('figure').value = body;
if (json('hair')?.style && json('hair').style !== 'own') $('hair').value = 'bald';
if (!store('facePhoto3') && $('capture').options.length > 1) $('capture').selectedIndex = 1;
window.__face = { get fig() { return fig; }, get cap() { return cap; }, get cap() { return cap; }, get sel() { return sel; }, get key() { return key; }, view, pick, chooseCapture };
try { await chooseCapture($('capture').value); } finally { await loadFigure(); }
