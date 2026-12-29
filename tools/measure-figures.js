// Per-figure measurements for new Rocketbox bodies (docs/figures-review.md, steps 2-4), run in the scene
// player on this machine (development only):
//
//   const M = await import('/scenery/tools/measure-figures.js?' + Date.now());
//   await M.setup();                       // MediaPipe on the canvas, "Untouched figure" on, lobby hidden
//   const r = await M.measure(['male_adult_12', ...]);   // front, side, anchors and paint per body
//   await M.save(r);                       // POST /dev/capture: captures/<time>/capture.json
//   M.restore();                           // the lobby as it was
//
// then `python3 tools/merge-figures.py captures/<time>/capture.json` adds them to data/head-landmarks.json,
// data/head-anchors.json and data/hair-paint.json. The steps are those used for the first ten figures
// (3 Dec): a face-on render with the pose frozen, MediaPipe's landmarks pinned to head vertices; views
// turned +-0.52 rad for depth; anchors from three views (js/head-anchors.js); each head vertex's paint.

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let S, hs, m4, ha, trk, vid, saved;

export async function setup() {
  S = window.__scene;
  for (let i = 0; i < 100 && !(S?.me && S.headData && S.headAnchors); i++) { await wait(200); S = window.__scene; }
  hs = await import('/scenery/js/head-shape.js'); m4 = await import('/scenery/js/mat4.js'); ha = await import('/scenery/js/head-anchors.js');
  const ft = await import('/scenery/js/face-tracker.js');
  trk = await ft.FaceTracker.create();
  const cv = document.querySelector('#gpucanvas');
  vid = document.createElement('video'); vid.srcObject = cv.captureStream(30); vid.muted = true; await vid.play();
  saved = { body: localStorage.getItem('scenery.body'), cmp: localStorage.getItem('scenery.cmp'), cmpBald: localStorage.getItem('scenery.cmpBald') };
  const on = document.getElementById('cmp-on'), bald = document.getElementById('cmp-bald');
  // (the comparison's checkboxes went on 5 Dec: without them, my own face put aside for this page, so the figure is as it comes)
  if (!on) { Object.assign(S.myShape, { x: null, mine: null, side: null }); await S.setMyPhoto(null); }
  if (bald?.checked) { bald.checked = false; bald.dispatchEvent(new Event('change')); }
  if (on && !on.checked) { on.checked = true; on.dispatchEvent(new Event('change')); }
  await wait(2500);
  document.getElementById('lobby').style.display = 'none';
  return saved;
}

export function restore() {
  for (const [k, v] of Object.entries(saved || {})) if (v === null) localStorage.removeItem('scenery.' + k); else localStorage.setItem('scenery.' + k, v);
}

/** The body chosen, untouched, still (its clip at 1 s), face-on, the camera on its head. */
export async function pick(body, yaw = 0) {
  const sel = document.getElementById('lobby-body');
  if (![...sel.options].some((o) => o.value === body)) sel.add(new Option(body, body));   // (a body only outfits are made on: sports_male_01)
  if (S.me?.body !== body) { sel.value = body; sel.dispatchEvent(new Event('change')); for (let i = 0; i < 150 && S.me?.body !== body; i++) await wait(100); }
  await wait(400);
  const me = S.me, upd = Object.getPrototypeOf(me).update;
  me.update = (t, dt) => upd.call(me, 1.0, dt);
  me.faceState = null; S.face.on = false; me.yaw = 0; await wait(200);
  const h = me.headWorld(); S.cam.setOrbit({ target: [h[0], h[1] - 0.04, h[2]], distance: 0.55, yaw: 0, pitch: 0 });
  me.yaw = yaw; await wait(700);
  return me;
}

async function detect(n = 10) {
  const acc = [];
  for (let i = 0; i < n; i++) { await wait(70); const r = trk.detectVideo(vid, performance.now()); if (r) acc.push(r); }
  return acc;
}
const meanLm = (acc) => acc[0].landmarks.map((_, i) => ({ x: acc.reduce((s, f) => s + f.landmarks[i].x, 0) / acc.length, y: acc.reduce((s, f) => s + f.landmarks[i].y, 0) / acc.length, z: acc.reduce((s, f) => s + f.landmarks[i].z, 0) / acc.length }));

/** MediaPipe's own reading of how far the head is turned, face-on (radians). */
export async function facingYaw(body) {
  await pick(body);
  const acc = await detect(8);
  return acc.length ? acc.reduce((s, r) => s + hs.facing(r.landmarks, r.aspect).yaw, 0) / acc.length : null;
}

/** head-landmarks.json's entry, less side (step P3, as measured on 3 Dec). */
export async function front(body) {
  const me = await pick(body), cv = document.querySelector('#gpucanvas'), acc = await detect(10);
  if (!acc.length) return { error: 'no face found' };
  const lm = meanLm(acc), aspect = acc[0].aspect;
  const m = me.mesh, bones = m.skeleton.bones;
  const headish = bones.map((b) => /Head|Jaw|Eye|Brow|Lip|Mouth|Cheek|Nose|Blink/.test(b.name));
  const cards = new Uint8Array(m.V); m.materials.forEach((mt) => { if (mt.flags & 2) for (let t = mt.first; t < mt.first + mt.count; t++) cards[m.index[t]] = 1; });
  const dom = (v) => { let bw = -1, bb = 0; for (let k = 0; k < 4; k++) { const w = (m.weights[v] >> (8 * k)) & 255; if (w > bw) { bw = w; bb = (m.boneIdx[v] >> (8 * k)) & 255; } } return bb; };
  const sk = me.skin, Mw = me.matrix, view = S.cam.view(), vp = m4.multiply(view.proj, view.view), eye = view.eye;
  const asp = cv.clientWidth / cv.clientHeight, cand = [];
  for (let v = 0; v < m.V; v++) {
    if (cards[v] || !headish[dom(v)]) continue;
    const p = [m.position[v * 3], m.position[v * 3 + 1], m.position[v * 3 + 2]], q = [0, 0, 0];
    for (let k = 0; k < 4; k++) { const w = ((m.weights[v] >> (8 * k)) & 255) / 255; if (!w) continue; const b = (m.boneIdx[v] >> (8 * k)) & 255, M = sk.subarray(b * 16, b * 16 + 16); for (let r = 0; r < 3; r++) q[r] += w * (M[r] * p[0] + M[4 + r] * p[1] + M[8 + r] * p[2] + M[12 + r]); }
    const wp = m4.transformPoint(Mw, q), c = [0, 1, 2, 3].map((r) => vp[r] * wp[0] + vp[4 + r] * wp[1] + vp[8 + r] * wp[2] + vp[12 + r]);
    cand.push({ v, x: (c[0] / c[3] * 0.5 + 0.5) * asp, y: 0.5 - c[1] / c[3] * 0.5, d: Math.hypot(wp[0] - eye[0], wp[1] - eye[1], wp[2] - eye[2]) });
  }
  // nearest in the image; among those within 4 thousandths more, the nearest to the camera (the visible one)
  const vertex = hs.KEY.map((i) => {
    const lx = lm[i].x * asp, ly = lm[i].y; let best = null, bd = 1e9;
    for (const c of cand) { const dd = Math.hypot(c.x - lx, c.y - ly); if (dd < bd) { bd = dd; best = c; } }
    if (!best || bd > 0.012) return -1;
    const near = cand.filter((c) => Math.hypot(c.x - lx, c.y - ly) < bd + 0.004); near.sort((a, b) => a.d - b.d); return near[0].v;
  });
  const B = (v) => [m.position[v * 3], m.position[v * 3 + 1], m.position[v * 3 + 2]];
  const a = B(vertex[hs.KEY.indexOf(33)]), b = B(vertex[hs.KEY.indexOf(263)]), scale = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const MM = m.modelMat, modelScale = Math.hypot(MM[0], MM[1], MM[2]);
  const eyeCentres = {}; bones.forEach((bn) => { if (/ [LR]Eye$/.test(bn.name)) { const wi = m4.invert(bn.boneInverse); eyeCentres[bn.name] = [wi[12], wi[13], wi[14]]; } });
  const render = hs.normalise(lm, aspect);
  return { vertex, render: render.map((p) => p.map((x) => +x.toFixed(4))), axes: [[1, 0, 0], [0, 0, -1]], scale: +scale.toFixed(5), chin: B(vertex[hs.KEY.indexOf(152)]).map((x) => +x.toFixed(4)), fade: +(0.05 / modelScale).toFixed(4), eyeCentres };
}

/** head-landmarks.json's side entry (the views turned either way: depth per point). */
export async function side(body, F, T = 0.52, n = 20) {
  const me = await pick(body), out = {};
  for (const [k, y] of [['L', T], ['R', -T]]) {
    me.yaw = y; await wait(600);
    const acc = [], ys = [];
    for (let i = 0; i < n; i++) { await wait(60); const r = trk.detectVideo(vid, performance.now()); if (r) { acc.push(hs.normaliseSide(r.landmarks, r.aspect)); ys.push(hs.facing(r.landmarks, r.aspect).yaw); } }
    if (!acc.length) { me.yaw = 0; return { error: 'no face at ' + k }; }
    out[k] = hs.KEY.map((_, j) => [0, 1].map((a) => +(acc.reduce((s, f) => s + f[j][a], 0) / acc.length).toFixed(4)));
    out['y' + k] = +(ys.reduce((a, b) => a + b, 0) / ys.length).toFixed(4);
  }
  me.yaw = 0;
  const m = me.mesh, B = (v) => [m.position[v * 3], m.position[v * 3 + 1], m.position[v * 3 + 2]], ix = (i) => F.vertex[hs.KEY.indexOf(i)];
  const nose = B(ix(1)), l = B(ix(234)), r = B(ix(454)); let az = [nose[0] - (l[0] + r[0]) / 2, nose[1] - (l[1] + r[1]) / 2, nose[2] - (l[2] + r[2]) / 2];
  for (const ax of F.axes) { const dd = az[0] * ax[0] + az[1] * ax[1] + az[2] * ax[2]; az = az.map((x, k) => x - dd * ax[k]); }
  const al = Math.hypot(...az); az = az.map((x) => +(x / al).toFixed(5));
  const br = B(ix(168)), ch = B(ix(152));
  return { L: out.L, R: out.R, yL: out.yL, yR: out.yR, z: hs.sideDepth(out.L, out.R, out.yL, out.yR).map((x) => (x == null ? null : +x.toFixed(4))), az, vscale: +Math.hypot(br[0] - ch[0], br[1] - ch[1], br[2] - ch[2]).toFixed(5), sign: 1, gain: 1.5 };
}

/** head-anchors.json's entry: all 478 landmarks as surface points, from three views. */
export async function anchors(body, T = 0.55, n = 10) {
  const me = await pick(body), m = me.mesh, tris = ha.headTriangles(m), views = [];
  for (const y of [0, T, -T]) {
    me.yaw = y; await wait(600);
    const acc = await detect(n);
    if (!acc.length) { me.yaw = 0; return { error: 'no face at yaw ' + y }; }
    const L = meanLm(acc).map((p) => [p.x, p.y]);
    views.push(ha.castLandmarks(m, tris, ha.posedPositions(me), S.cam.view(), L));
  }
  me.yaw = 0;
  const A = ha.combineViews(m, views), sp = A.filter((a) => a && a.spread > 0).map((a) => a.spread * 1000).sort((a, b) => a - b);
  return {
    anchors: A.map((a) => (a ? [a.t, +a.u.toFixed(4), +a.v.toFixed(4), a.view, +(a.spread * 1000).toFixed(1)] : null)),
    spread_mm: { n: sp.length, median: +sp[sp.length >> 1].toFixed(2), p90: +sp[Math.floor(sp.length * 0.9)].toFixed(2), max: +sp[sp.length - 1].toFixed(2) },
    missing: A.filter((a) => !a).length
  };
}

/** hair-paint.json's entry: each head-material vertex's mean sRGB over 5x5 texels (null elsewhere). */
export async function paint(body) {
  const { Avatar } = await import('/scenery/js/avatar.js');
  const av = await Avatar.load(body), m = av.mesh, hi = m.materials.findIndex((x, i) => /head/i.test(x.name) && !(x.flags & 2) && av.skinPixels?.[i]);
  const src = av.skinPixels[hi], W = src.width, H = src.height, D = src.data, M = m.materials[hi], rgb = new Array(m.V).fill(null);
  for (let t = M.first; t < M.first + M.count; t++) {
    const v = m.index[t]; if (rgb[v]) continue;
    const cx = Math.floor(m.uv[2 * v] * W), cy = Math.floor(m.uv[2 * v + 1] * H), c = [0, 0, 0]; let k = 0;
    for (let y = cy - 2; y <= cy + 2; y++) for (let x = cx - 2; x <= cx + 2; x++) { if (x < 0 || y < 0 || x >= W || y >= H) continue; const o = (y * W + x) * 4; c[0] += D[o]; c[1] += D[o + 1]; c[2] += D[o + 2]; k++; }
    rgb[v] = c.map((x) => Math.round(x / Math.max(1, k)));
  }
  return rgb;
}

/** All four steps for each body; a summary per body to check by eye. */
export async function measure(bodies) {
  const out = { landmarks: {}, anchors: {}, paint: {}, summary: {} };
  for (const b of bodies) {
    const F = await front(b); if (F.error) { out.summary[b] = F.error; continue; }
    const sd = await side(b, F); if (sd.error) { out.summary[b] = sd.error; continue; }
    const A = await anchors(b); if (A.error) { out.summary[b] = A.error; continue; }
    out.landmarks[b] = { ...F, side: sd };
    out.anchors[b] = { anchors: A.anchors, spread_mm: A.spread_mm };
    out.paint[b] = await paint(b);
    out.summary[b] = { found: F.vertex.filter((v) => v >= 0).length + '/' + F.vertex.length, scale: F.scale, turns: [sd.yL, sd.yR], anchorsMissing: A.missing, spread_mm: A.spread_mm, yaw: await facingYaw(b) };
  }
  return out;
}

export async function save(r) {
  const res = await fetch('/dev/capture', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ views: [], kind: 'figures', landmarks: r.landmarks, anchors: r.anchors, paint: r.paint, summary: r.summary }) });
  return res.json();
}

/**
 * A review sheet: per body a row of views (front, three-quarter, side, back, other side) of its bald
 * clone ("Bald clone of it"), or of the figure as it is (bald = false), the head filling each frame.
 * Saved by /dev/capture as captures/<time>/<name>.png.
 */
export async function sheet(bodies, name = 'sheet', bald = true, size = 300) {
  const cb = document.getElementById('cmp-bald');
  if (cb.checked !== bald) { cb.checked = bald; cb.dispatchEvent(new Event('change')); await wait(1500); }
  const yaws = [0, 0.6, Math.PI / 2, Math.PI, -Math.PI / 2], c = new OffscreenCanvas(size * yaws.length, size * bodies.length), g = c.getContext('2d');
  for (const [r, b] of bodies.entries()) {
    const sel = document.getElementById('lobby-body'); sel.value = b; sel.dispatchEvent(new Event('change'));
    for (let i = 0; i < 150 && !(S.me?.body === b && (!bald || S.me.bald)); i++) await wait(100);
    await wait(1200);
    const me = S.me, upd = Object.getPrototypeOf(me).update; me.update = (t, dt) => upd.call(me, 1.0, dt);
    for (const [k, y] of yaws.entries()) {
      me.yaw = 0; await wait(100);
      const h = me.headWorld(); S.cam.setOrbit({ target: [h[0], h[1] + 0.01, h[2]], distance: 0.5, yaw: 0, pitch: 0.12 });
      me.yaw = y; await wait(700);
      const W = vid.videoWidth, H = vid.videoHeight, s = Math.min(W, H) * 0.62;
      g.drawImage(vid, (W - s) / 2, (H - s) / 2 - s * 0.04, s, s, k * size, r * size, size, size);
    }
    g.fillStyle = '#fff'; g.font = '14px system-ui'; g.fillText(b, 6, r * size + 18);
    me.yaw = 0;
  }
  const blob = await c.convertToBlob({ type: 'image/png' });
  const png = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob); });
  const res = await fetch('/dev/capture', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'sheet', views: [{ name, png }] }) });
  return res.json();
}

/**
 * A hair review sheet (Dave, 4 Dec: a bare temple under the ponytail, strands on the forehead, long
 * sideburns): per body a row of views of the figure as you see it (your changes on: "Untouched" off)
 * with the strand hair style given, the head filling each frame. Saved as captures/<time>/<name>.png.
 * The lobby's own hair style and body are put back afterwards.
 */
export async function hairSheet(bodies, style, name = 'hair', size = 300, yaws = [0, 0.6, Math.PI / 2, Math.PI, -Math.PI / 2, -0.6]) {
  S = window.__scene;
  for (let i = 0; i < 100 && !S?.me; i++) { await wait(200); S = window.__scene; }
  if (!vid) { const cv = document.querySelector('#gpucanvas'); vid = document.createElement('video'); vid.srcObject = cv.captureStream(30); vid.muted = true; await vid.play(); }
  const keep = { body: localStorage.getItem('scenery.body'), hair: localStorage.getItem('scenery.hair') };
  const busy = () => document.querySelector('.busy.on, #busy.on');
  const settle = async () => { await wait(600); for (let i = 0; i < 300 && busy(); i++) await wait(100); await wait(1500); };
  const hs = document.getElementById('hair-style');
  if (hs.value !== style) { hs.value = style; hs.dispatchEvent(new Event('change')); await settle(); }
  document.getElementById('lobby').style.display = 'none';
  const c = new OffscreenCanvas(size * yaws.length, size * bodies.length), g = c.getContext('2d');
  for (const [r, b] of bodies.entries()) {
    const sel = document.getElementById('lobby-body');
    if (S.me?.body !== b) { sel.value = b; sel.dispatchEvent(new Event('change')); for (let i = 0; i < 150 && S.me?.body !== b; i++) await wait(100); }
    await settle();
    const me = S.me, upd = Object.getPrototypeOf(me).update; me.update = (t, dt) => upd.call(me, 1.0, dt);
    for (const [k, y] of yaws.entries()) {
      me.yaw = 0; await wait(100);
      const h = me.headWorld(); S.cam.setOrbit({ target: [h[0], h[1] + 0.01, h[2]], distance: 0.5, yaw: 0, pitch: 0.12 });
      me.yaw = y; await wait(900);
      const W = vid.videoWidth, H = vid.videoHeight, s = Math.min(W, H) * 0.62;
      g.drawImage(vid, (W - s) / 2, (H - s) / 2 - s * 0.04, s, s, k * size, r * size, size, size);
    }
    g.fillStyle = '#fff'; g.font = '14px system-ui'; g.fillText(b, 6, r * size + 18);
    me.yaw = 0; delete me.update;
  }
  document.getElementById('lobby').style.display = '';
  for (const [k, v] of Object.entries(keep)) if (v !== null) localStorage.setItem('scenery.' + k, v);
  const blob = await c.convertToBlob({ type: 'image/png' });
  const png = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob); });
  const res = await fetch('/dev/capture', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'sheet', views: [{ name, png }] }) });
  return res.json();
}

/** Close views of the current figure's temples (each side, a little forward of side-on), with its
 *  strand hair and without; saved as captures/<time>/<name>.png. */
export async function templeSheet(name = 'temples', size = 400, yaws = [1.1, -1.1]) {
  S = window.__scene;
  if (!vid) { const cv = document.querySelector('#gpucanvas'); vid = document.createElement('video'); vid.srcObject = cv.captureStream(30); vid.muted = true; await vid.play(); }
  document.getElementById('lobby').style.display = 'none';
  const me = S.me, it = S.strandHair?.items.find((x) => x.av === me), upd = Object.getPrototypeOf(me).update; me.update = (t, dt) => upd.call(me, 1.0, dt);
  const c = new OffscreenCanvas(size * 2 * yaws.length, size), g = c.getContext('2d');
  let k = 0;
  for (const on of [true, false]) {
    if (it) it.hair.on = on;
    for (const y of yaws) {
      me.yaw = 0; await wait(100);
      const h = me.headWorld(); S.cam.setOrbit({ target: [h[0], h[1] + 0.04, h[2]], distance: 0.32, yaw: 0, pitch: 0.1 });
      me.yaw = y; await wait(900);
      const W = vid.videoWidth, H = vid.videoHeight, s = Math.min(W, H) * 0.62;
      g.drawImage(vid, (W - s) / 2, (H - s) / 2 - s * 0.04, s, s, k++ * size, 0, size, size);
    }
  }
  if (it) it.hair.on = true; me.yaw = 0; delete me.update;
  document.getElementById('lobby').style.display = '';
  const blob = await c.convertToBlob({ type: 'image/png' });
  const png = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob); });
  return (await fetch('/dev/capture', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'sheet', views: [{ name, png }] }) })).json();
}

/** Where hair may grow on the current figure, seen from each side (the strand hair's finer mesh, in its
 *  frame: z across, y up): green hair, red the ear and its margin, blue face, grey other skin, white
 *  the ear's outline. Saved as captures/<time>/<name>.png. */
export async function regionPlot(name = 'region', hairline = undefined) {
  S = window.__scene;
  const HH = await import('/scenery/js/hair-head.js'), SH = await import('/scenery/js/strand-hair.js');
  const me = S.me, an = S.headAnchors[me.body].anchors, hh = HH.hairHead(me, an, me.ownPositions || me.mesh.position, hairline === undefined ? S.myShape.hl : hairline);
  const head = hh.head, R = SH.hairRegion(head), w = SH.scalpWeights(head), T = head.sec.template.data, V = head.meta.numVertices, vg = head.sec.vertex_groups.data;
  const sz = 500, c = new OffscreenCanvas(sz * 2, sz), g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, sz * 2, sz);
  const px = (side, z, y) => [side * sz + sz / 2 + (side ? -z : z) * 2500, sz - (y - 0.2) * 2500];   // 2.5 px per mm; face toward the middle
  for (let v = 0; v < V; v++) {
    const x = T[3 * v]; if (Math.abs(x) < 0.058 || vg[v] <= 127) continue;   // (the side of the head only: the face's front would hide it)
    const side = x >= 0 ? 1 : 0, [X, Y] = px(side, T[3 * v + 2], T[3 * v + 1]);
    g.fillStyle = R.earZone[v] ? '#f33' : w[v] > 0.5 ? '#3c3' : vg[V + v] > 127 ? '#36f' : '#777'; g.fillRect(X - 1, Y - 1, 2, 2);
  }
  g.strokeStyle = '#fff';
  for (const [side, E] of R.ears.entries()) { if (!E) continue; g.beginPath(); E.hull.forEach(([z, y], k) => { const [X, Y] = px(side, z, y); k ? g.lineTo(X, Y) : g.moveTo(X, Y); }); g.closePath(); g.stroke(); }
  g.fillStyle = '#fff'; g.font = '14px system-ui'; g.fillText(me.body + ' right side', 6, 18); g.fillText('left side', sz + 6, 18);
  const blob = await c.convertToBlob({ type: 'image/png' });
  const png = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob); });
  return (await fetch('/dev/capture', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ kind: 'sheet', views: [{ name, png }] }) })).json();
}
