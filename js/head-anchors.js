// Exact surface anchors for MediaPipe's face landmarks on a Rocketbox head (PLAN.md stage P, the
// review of 3 Dec, step A; Dave: image the Rocketbox head in three views as for the user, so the warp
// can place eyes, nose and lips, the lips especially).
//
// Development tool, run in the page (see docs/head-anchors.md). The head is rendered face-on and
// turned to each side; MediaPipe finds its 478 landmarks in each render; each landmark's pixel is
// cast as a ray onto the posed head (CPU skinning of the head's triangles), and the nearest triangle
// hit gives the anchor: the triangle and the barycentric position inside it, so a point on the
// surface, not the nearest vertex (the vertex was up to a few millimetres off; on the lips that is the
// lips' whole height). Barycentrics hold in any pose and under any warp of the vertices.
// Per landmark, the view where the surface faces the camera most squarely is kept; how far the
// anchors from the different views lie apart (on the rest mesh, in millimetres) says how consistent
// MediaPipe was on this head.

import { invert, multiply, transformPoint } from './mat4.js';

/** Posed world positions of all vertices (as avatar.js skins them, then placed). */
export function posedPositions(av) {
  const m = av.mesh, sk = av.skin, Mw = av.matrix, out = new Float32Array(m.V * 3);
  for (let v = 0; v < m.V; v++) {
    const p = [m.position[v * 3], m.position[v * 3 + 1], m.position[v * 3 + 2]], q = [0, 0, 0];
    for (let k = 0; k < 4; k++) {
      const w = ((m.weights[v] >> (8 * k)) & 255) / 255; if (!w) continue;
      const b = (m.boneIdx[v] >> (8 * k)) & 255, M = sk.subarray(b * 16, b * 16 + 16);
      for (let r = 0; r < 3; r++) q[r] += w * (M[r] * p[0] + M[4 + r] * p[1] + M[8 + r] * p[2] + M[12 + r]);
    }
    const wp = transformPoint(Mw, q); out[v * 3] = wp[0]; out[v * 3 + 1] = wp[1]; out[v * 3 + 2] = wp[2];
  }
  return out;
}

/** The head's triangles (index offsets of their first corner): head-weighted, not hair cards, nor clothes added to the
 *  body's mesh (js/avatar.js applyGarments: a veil or a hood, whose vertices follow the body's own, from baseV on). */
export function headTriangles(m) {
  const bones = m.skeleton.bones, headish = bones.map((b) => /Head|Jaw|Eye|Brow|Lip|Mouth|Cheek|Nose|Blink|Tongue/.test(b.name));
  const dom = (v) => { let bw = -1, bb = 0; for (let k = 0; k < 4; k++) { const w = (m.weights[v] >> (8 * k)) & 255; if (w > bw) { bw = w; bb = (m.boneIdx[v] >> (8 * k)) & 255; } } return bb; };
  const tris = [], own = m.baseV ?? Infinity, end = m.garmentEnd ?? Infinity, worn = (v) => v >= own && v < end;   // (garmentEnd: another's head, put on after them; js/dress.js)
  for (const mt of m.materials) {
    if (mt.flags & 2) continue;                              // hair cards
    for (let t = mt.first; t < mt.first + mt.count; t += 3) {
      const a = m.index[t], b = m.index[t + 1], c = m.index[t + 2];
      if (worn(a) || worn(b) || worn(c)) continue;
      if (headish[dom(a)] || headish[dom(b)] || headish[dom(c)]) tris.push(t);
    }
  }
  return tris;
}

/**
 * Cast each landmark (x, y in 0..1 of the canvas) onto the posed head. view: the camera
 * ({ proj, view, eye }); W: posed positions. Returns per landmark { t, u, v, d, facing } (t: the
 * triangle's first index offset; u, v: barycentrics of its 2nd and 3rd corners; facing: cos of the
 * angle between the surface and the ray), or null where the ray misses.
 */
export function castLandmarks(m, tris, W, view, lms) {
  const inv = invert(multiply(view.proj, view.view)), o = view.eye;
  const un = (x, y, z) => { const c = [0, 1, 2, 3].map((r) => inv[r] * x + inv[4 + r] * y + inv[8 + r] * z + inv[12 + r]); return [c[0] / c[3], c[1] / c[3], c[2] / c[3]]; };
  // triangle data once: corner, edges, normal
  const T = tris.map((t) => {
    const a = m.index[t] * 3, b = m.index[t + 1] * 3, c = m.index[t + 2] * 3;
    const p = [W[a], W[a + 1], W[a + 2]], e1 = [W[b] - W[a], W[b + 1] - W[a + 1], W[b + 2] - W[a + 2]], e2 = [W[c] - W[a], W[c + 1] - W[a + 1], W[c + 2] - W[a + 2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], l = Math.hypot(...n) || 1;
    return { t, p, e1, e2, n: n.map((x) => x / l) };
  });
  return lms.map(([x, y]) => {
    const q = un(x * 2 - 1, 1 - y * 2, 0.5), dir = [q[0] - o[0], q[1] - o[1], q[2] - o[2]], dl = Math.hypot(...dir);
    for (let k = 0; k < 3; k++) dir[k] /= dl;
    let best = null;
    for (const tr of T) {                                    // Moller-Trumbore
      const { p, e1, e2 } = tr;
      const h = [dir[1] * e2[2] - dir[2] * e2[1], dir[2] * e2[0] - dir[0] * e2[2], dir[0] * e2[1] - dir[1] * e2[0]];
      const a = e1[0] * h[0] + e1[1] * h[1] + e1[2] * h[2]; if (Math.abs(a) < 1e-12) continue;
      const f = 1 / a, s = [o[0] - p[0], o[1] - p[1], o[2] - p[2]], u = f * (s[0] * h[0] + s[1] * h[1] + s[2] * h[2]);
      if (u < 0 || u > 1) continue;
      const qq = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]], v = f * (dir[0] * qq[0] + dir[1] * qq[1] + dir[2] * qq[2]);
      if (v < 0 || u + v > 1) continue;
      const d = f * (e2[0] * qq[0] + e2[1] * qq[1] + e2[2] * qq[2]);
      if (d > 0 && (!best || d < best.d)) best = { t: tr.t, u, v, d, facing: Math.abs(tr.n[0] * dir[0] + tr.n[1] * dir[1] + tr.n[2] * dir[2]) };
    }
    return best;
  });
}

/** An anchor's position on a set of vertex positions (rest, posed or warped). */
export function anchorPoint(m, P, a) {
  const i = m.index[a.t] * 3, j = m.index[a.t + 1] * 3, k = m.index[a.t + 2] * 3, w = 1 - a.u - a.v;
  return [0, 1, 2].map((c) => P[i + c] * w + P[j + c] * a.u + P[k + c] * a.v);
}

/**
 * Combine the views' anchors (views[0] face-on, the others turned). In a turned view MediaPipe still
 * reports the hidden half of the face, and those rays land on the near half (anchors up to 16 cm off
 * on the first try): a turned view counts only for landmarks on the half turned toward the camera,
 * not on the midline (the far side of the nose hides behind it; lateral position from the face-on anchors: across the outer eye corners, 33 to
 * 263; the near half is the one whose hits face that view more squarely). Kept per landmark: the
 * face-on anchor where it faces the camera well (facing > 0.8: MediaPipe is surest face-on), else the
 * most squarely facing accepted one. spread: the largest distance (metres: rest-mesh units times
 * scale) between the accepted anchors facing > 0.5 (how consistent MediaPipe was on this head).
 */
export function combineViews(m, views, scale = Math.hypot(m.modelMat[0], m.modelMat[1], m.modelMat[2])) {
  const n = views[0].length, P = m.position, at = (h) => anchorPoint(m, P, h);
  const e1 = views[0][33] && at(views[0][33]), e2 = views[0][263] && at(views[0][263]);
  const ax = [e2[0] - e1[0], e2[1] - e1[1], e2[2] - e1[2]], iod = Math.hypot(...ax), mid = [0, 1, 2].map((k) => (e1[k] + e2[k]) / 2);
  const lat = (i) => { const h = views[0][i] || views.find((v) => v[i])?.[i]; if (!h) return 0; const p = at(h); return ((p[0] - mid[0]) * ax[0] + (p[1] - mid[1]) * ax[1] + (p[2] - mid[2]) * ax[2]) / (iod * iod); };
  const L = Array.from({ length: n }, (_, i) => lat(i));
  const side = views.map((v, k) => {
    if (!k) return 0;
    let pos = 0, neg = 0, np = 0, nn = 0;
    v.forEach((h, i) => { if (!h) return; if (L[i] > 0.2) { pos += h.facing; np++; } else if (L[i] < -0.2) { neg += h.facing; nn++; } });
    return pos / (np || 1) > neg / (nn || 1) ? 1 : -1;
  });
  const out = [];
  for (let i = 0; i < n; i++) {
    const hits = views.map((v, k) => v[i] && { ...v[i], view: k }).filter((h) => h && (!h.view || L[i] * side[h.view] > 0.03));
    if (!hits.length) { out.push(null); continue; }
    const front = hits.find((h) => h.view === 0 && h.facing > 0.8);
    hits.sort((a, b) => b.facing - a.facing);
    const good = hits.filter((h) => h.facing > 0.5).map(at);
    let spread = 0;
    for (let a = 0; a < good.length; a++) for (let b = a + 1; b < good.length; b++) spread = Math.max(spread, scale * Math.hypot(good[a][0] - good[b][0], good[a][1] - good[b][1], good[a][2] - good[b][2]));
    const h = front || hits[0];
    out.push({ t: h.t, u: +h.u.toFixed(5), v: +h.v.toFixed(5), view: h.view, facing: +h.facing.toFixed(3), spread: +spread.toFixed(5), lat: +L[i].toFixed(3) });
  }
  return out;
}

/**
 * Measure one body in the scene player (development; scene-player.html exposes window.__scene):
 * its head face-on and turned by +-T (radians), n MediaPipe frames averaged per view; the pose is
 * frozen and the shape and picture taken off first. trk: a FaceTracker; vid: a video of the GPU
 * canvas (canvas.captureStream()). Returns { anchors, views } or { error }.
 */
export async function measureBody(S, body, trk, vid, { T = 0.55, n = 10 } = {}) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const sel = document.getElementById('lobby-body');
  if (S.me?.body !== body) { sel.value = body; sel.dispatchEvent(new Event('change')); for (let i = 0; i < 50 && S.me?.body !== body; i++) await wait(100); }
  await wait(300);
  const me = S.me;
  if (!me.__frozen) { const up = me.update.bind(me); me.update = (t, dt) => up(1.0, dt); me.__frozen = true; }
  me.faceState = null; S.face.on = false; await S.reshapeMe(null);
  const h = me.headWorld(); S.cam.setOrbit({ target: [h[0], h[1] - 0.04, h[2]], distance: 0.55, yaw: 0, pitch: 0 });
  const m = me.mesh, tris = headTriangles(m), views = [];
  for (const y of [0, T, -T]) {
    me.yaw = y; await wait(600);
    const acc = [];
    for (let i = 0; i < n; i++) { await wait(60); const r = trk.detectVideo(vid, performance.now()); if (r) acc.push(r.landmarks); }
    if (!acc.length) { me.yaw = 0; return { error: 'no face at yaw ' + y }; }
    const L = acc[0].map((_, i) => [acc.reduce((s, f) => s + f[i].x, 0) / acc.length, acc.reduce((s, f) => s + f[i].y, 0) / acc.length]);
    views.push(castLandmarks(m, tris, posedPositions(me), S.cam.view(), L));
  }
  me.yaw = 0;
  return { anchors: combineViews(m, views), views };
}
