// A bald head's shape (PLAN.md stage H; Dave, 3 Dec: a chosen hair style starts from a bald head).
//
// Some Rocketbox heads model their hair as volume in the head mesh itself (a bun, an updo, an afro):
// painted with skin, that is a skin-coloured lump. Their scalp is pulled in onto a skull: a short-haired
// head whose mesh follows its skull (the template, male_adult_08), brought onto this head by the
// similarity that fits their face landmarks best, and read as a radius in each direction from the
// head's centre (a grid over azimuth and elevation, the outermost skin per cell, smoothed). Each vertex
// in the hair region (as js/hair-colour.js finds it: not the face, not the ears, down to the nape at the
// back) that stands more than a few millimetres outside that skull is moved in onto it along its
// direction from the centre; one already near the skull stays. Scaled per head by how this head's own
// skin (forehead, temples) compares with the template's there.

import { anchorPoint } from './head-anchors.js';
import { similarity } from './face-3d.js';
import { headFrame } from './hair-colour.js';
import { graphOf } from './head-warp.js';

const FIT = [33, 133, 263, 362, 1, 4, 6, 168, 197, 2, 0, 17, 61, 291, 152, 10, 151, 9, 105, 334, 107, 336, 70, 300, 234, 454, 127, 356, 93, 323];
const NA = 72, NE = 36;                                         // azimuth, elevation cells

/** The template's skull as radii: { R: Float32Array(NA * NE), dirOf } in the target's frame. */
function skullMap(tmpl, toTarget, centre, axes) {
  const m = tmpl.mesh, g = graphOf(m), P = m.position, R = new Float32Array(NA * NE);
  const [X, U, W] = axes;
  const cell = (d) => { const az = Math.atan2(d[0] * X[0] + d[1] * X[1] + d[2] * X[2], d[0] * W[0] + d[1] * W[1] + d[2] * W[2]), el = Math.asin(Math.max(-1, Math.min(1, d[0] * U[0] + d[1] * U[1] + d[2] * U[2]))); return [Math.min(NA - 1, Math.floor(((az + Math.PI) / (2 * Math.PI)) * NA)), Math.min(NE - 1, Math.floor(((el + Math.PI / 2) / Math.PI) * NE))]; };
  for (let n = 0; n < g.N; n++) {
    if (g.piece[n] !== g.skin || g.inner[n]) continue;
    const p = toTarget(g.nodes[n]), d = [p[0] - centre[0], p[1] - centre[1], p[2] - centre[2]], r = Math.hypot(...d); if (!r) continue;
    const [a, e] = cell(d.map((x) => x / r)); R[e * NA + a] = Math.max(R[e * NA + a], r);
  }
  // fill empty cells from neighbours, then smooth (wrapping in azimuth)
  for (let pass = 0; pass < 6; pass++) {
    const T = R.slice();
    for (let e = 0; e < NE; e++) for (let a = 0; a < NA; a++) {
      let s = 0, k = 0;
      for (let de = -1; de <= 1; de++) for (let da = -1; da <= 1; da++) { const ee = e + de; if (ee < 0 || ee >= NE) continue; const v = R[ee * NA + ((a + da + NA) % NA)]; if (v > 0) { s += v; k++; } }
      if (k) T[e * NA + a] = R[e * NA + a] > 0 && pass < 4 ? (R[e * NA + a] * 2 + s) / (2 + k) : s / k;
    }
    R.set(T);
  }
  const at = (d) => {                                          // bilinear in the grid
    const az = Math.atan2(d[0] * X[0] + d[1] * X[1] + d[2] * X[2], d[0] * W[0] + d[1] * W[1] + d[2] * W[2]), el = Math.asin(Math.max(-1, Math.min(1, d[0] * U[0] + d[1] * U[1] + d[2] * U[2])));
    const fa = ((az + Math.PI) / (2 * Math.PI)) * NA - 0.5, fe = Math.max(0, Math.min(NE - 1.001, ((el + Math.PI / 2) / Math.PI) * NE - 0.5));
    const a0 = Math.floor(fa), e0 = Math.floor(fe), ta = fa - a0, te = fe - e0, A0 = (a0 + NA) % NA, A1 = (a0 + 1) % NA;
    return (R[e0 * NA + A0] * (1 - ta) + R[e0 * NA + A1] * ta) * (1 - te) + (R[(e0 + 1) * NA + A0] * (1 - ta) + R[(e0 + 1) * NA + A1] * ta) * te;
  };
  return at;
}

/**
 * The head's vertex positions with its scalp on a skull. av: the Avatar; anchors: its step A anchors;
 * P: positions to start from (warped or rest); tmpl: { mesh, anchors } of the template head; hairline:
 * yours (brows-to-10 units) or null. Returns a new Float32Array, or null (nothing to do).
 */
export function baldShape(av, anchors, P, tmpl, hairline = null) {
  const m = av.mesh, F = headFrame(m, anchors, P); if (!F || !tmpl) return null;
  // the template onto this head, by its face
  const At = (an, mesh, Q, i) => { const a = an[i]; return a ? anchorPoint(mesh, Q, { t: a[0], u: a[1], v: a[2] }) : null; };
  const idx = FIT.filter((i) => anchors[i] && tmpl.anchors[i]);
  const sim = similarity(idx.map((i) => At(tmpl.anchors, tmpl.mesh, tmpl.mesh.position, i)), idx.map((i) => At(anchors, m, P, i)));
  // axes and centre (between the face's edge points by the ears, a little back and up)
  const o = F.brow, unit = (k) => { const e = [0, 0, 0]; e[k] = 1; return [o[0] + e[0], o[1] + e[1], o[2] + e[2]]; };
  const up = F.up, fw = [0, 1, 2].map((k) => F.z(unit(k)) * F.iod), X = [up[1] * fw[2] - up[2] * fw[1], up[2] * fw[0] - up[0] * fw[2], up[0] * fw[1] - up[1] * fw[0]];
  const e1 = At(anchors, m, P, 234), e2 = At(anchors, m, P, 454);
  const centre = [0, 1, 2].map((k) => (e1[k] + e2[k]) / 2 - fw[k] * 0.02 + up[k] * 0.015);
  const skull = skullMap(tmpl, sim, centre, [X, up, fw]);
  // this head's region: vertices of the head material (welded), weighted as js/hair-colour.js zones
  const g = graphOf(m), hl = hairline > 0 ? hairline : 1.3;
  const vOf = new Int32Array(g.N).fill(-1); for (let v = 0; v < m.V; v++) { const n = g.nodeOf[v]; if (n >= 0 && vOf[n] < 0) vOf[n] = v; }
  const at = (n) => { const v = vOf[n]; return [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]]; };   // at positions P
  // what may move: everything but the face's core (eyes, nose, mouth, cheeks); the template's surface
  // includes its own face and ears, so a head's ears and jaw stand near it, and only volume (hair over
  // the ears and down the sides, buns, updos) stands well outside (the region rules of the texture had
  // called the hair over female_adult_05's ears "ear" and left it; 3 Dec)
  const zoneOf = (p) => {
    const u = F.u(p), x = Math.abs(F.x(p)), z = F.z(p);
    const core = Math.min(1, Math.max(0, (z + 0.55) / 0.1)) * Math.min(1, Math.max(0, (0.75 - x) / 0.1)) * Math.min(1, Math.max(0, (1 - u) / 0.3));
    return 1 - core;
  };
  // scale: this head's own skin against the skull where both are skin (forehead and temples, below the hairline)
  const rs = [];
  for (let n = 0; n < g.N; n++) {
    if (g.piece[n] !== g.skin || g.inner[n]) continue;
    const p = at(n), u = F.u(p), z = F.z(p);
    if (u < 0.2 || u > Math.min(1, hl - 0.2) || z < -0.9) continue;
    const d = [p[0] - centre[0], p[1] - centre[1], p[2] - centre[2]], r = Math.hypot(...d), s = skull(d.map((x) => x / r));
    if (s > 0) rs.push(r / s);
  }
  rs.sort((a, b) => a - b);
  const k = rs.length > 10 ? Math.max(0.85, Math.min(1.15, rs[rs.length >> 1])) : 1;
  // move the vertices standing outside the skull in onto it
  const out = Float32Array.from(P), moved = new Map();
  let nMoved = 0; const overs = [];
  for (let n = 0; n < g.N; n++) {
    if (g.piece[n] !== g.skin) continue;
    const p = at(n), w = zoneOf(p); if (w <= 0.01) continue;
    const d = [p[0] - centre[0], p[1] - centre[1], p[2] - centre[2]], r = Math.hypot(...d); if (!r) continue;
    const dir = d.map((x) => x / r), s = skull(dir) * k, over = r - s;
    if (w > 0.5) overs.push(over);
    if (over < 0.006) continue;                                // near or inside the skull: as it is
    const t = Math.min(1, (over - 0.006) / 0.006) * w;          // eased in over the first few mm
    moved.set(n, dir.map((x) => -x * over * t)); nMoved++;
  }
  for (let v = 0; v < m.V; v++) { const n = g.nodeOf[v], dv = n >= 0 ? moved.get(n) : null; if (dv) { out[v * 3] += dv[0]; out[v * 3 + 1] += dv[1]; out[v * 3 + 2] += dv[2]; } }
  overs.sort((a, b) => a - b); const pc = (q) => +(1000 * (overs[Math.floor(q * (overs.length - 1))] || 0)).toFixed(1);
  out.info = { moved: nMoved, scale: +k.toFixed(3), zoneNodes: overs.length, overMm: [pc(0.1), pc(0.5), pc(0.9), pc(1)] };
  if (!nMoved) return { info: out.info };
  return out;
}
