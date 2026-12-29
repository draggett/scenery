// Package "minstrels-gallery" (scenery-package/1): one item of furniture for packages/buildings, "minstrelGallery".
// The great hall's minstrels' gallery (Dave, 26 Dec: "I am think about adding a minstrels gallery in the hall, perhaps
// above the door at the opposite end of the hall from the fireplace and built as a wooden balcony"; "yes to a staircase
// to the gallery, yes to a carved screen"; after scenes/castle/source/avatars/guides/minstrels-gallery.jpeg): one item of
// furniture (js/buildings.js), its back on the end wall (z 0), facing +z:
//   the balcony: oak boards on joists, a moulded front beam with carved bosses, a rail of linenfold panels, blind tracery
//     and roundels with shields between posts; a bench and two candles on the wall behind;
//   the screen under it, `set` back from its front edge: an open arch in the middle (the door is behind it) and one to each
//     side, between them panelling below open tracery, and a frieze; a curved bracket from each post to the balcony;
//   a stair up along the side wall (`stair.side` -1: the wall at -x), rising to the balcony's front edge.
// All carving is plain geometry on the world's oak, dark boards behind it. Returns what the walker needs: boxes that
// block, floors and the stair's ramp (item frame; buildings.js turns them), the bench's seats, one lamp and the loft.

import { addFurniture, KIT } from '../../js/buildings.js';

// ('oak*': the world's oak with the colours given kept as a tint, packages/buildings: the hollows of the carving are darker)
const DARK = [0.2, 0.17, 0.15], W1 = [1, 1, 1], EDGE = 0.03;

export function minstrelGallery(B, f, fr, { frameFn, candle, IRON, LIGHT, benchSeats, candlelight }) {
  const since = candlelight.from(B), candles = [];
  const T = frameFn(fr), O = 'oak*', D = 'dark';
  const hw = (f.w ?? 17.4) / 2, dep = f.d ?? 3.1, Y = f.y ?? 3.4, zs = dep - (f.set ?? 0.6), RH = f.rail ?? 1.05;
  const st = { side: -1, w: 1.15, steps: Math.round(Y / 0.2), going: 0.25, ...(f.stair || {}) }, sg = st.side;
  /** A timber: the grain along `grain` (x, y or z), a narrow one cut from within one plank of the picture. */
  const box = (m, lo, hi, faces = 'xXyYzZ', grain = null) => {
    const size = hi.map((v, k) => v - lo[k]), g = B.arr(O), dir = grain ? 'xyz'.indexOf(grain) : size.indexOf(Math.max(...size)), axes = { x: [2, 1], y: [0, 2], z: [0, 1] };
    // (a long timber along the front in lengths, for the candlelight on it)
    const cut = size[0] > 1 && hi[2] > zs - 0.2 ? Math.round(size[0] / 0.6) : 1;
    if (cut > 1) { for (let i = 0; i < cut; i++) box(m, [lo[0] + size[0] * i / cut, lo[1], lo[2]], [lo[0] + size[0] * (i + 1) / cut, hi[1], hi[2]], faces.replace(i ? 'x' : '', '').replace(i < cut - 1 ? 'X' : '', ''), grain || 'xyz'[size.indexOf(Math.max(...size))]); return; }
    for (const f of faces) {
      const n = g.uv.length, [a, b] = axes[f.toLowerCase()];
      B.box(O, lo, hi, m === D ? DARK : W1, fr, f);
      const swap = dir === a, across = swap ? b : a, off = size[across] < 0.23 ? lo[across] - EDGE : 0;
      for (let k = n; k < g.uv.length; k += 2) { const u = g.uv[k], v = g.uv[k + 1]; g.uv[k] = (swap ? v : u) - off; g.uv[k + 1] = swap ? u : v; }
    }
  };
  const at = (x, y, z) => T([x, y, z]);
  const flat = (u, v, w) => [u, v, w];                      // carving in the screen's plane; (u, v, w) right-handed
  // ---- carving
  /** A moulding along the points (u, v), w wide, from depth d0 to d1; M: where its plane lies. */
  const strip = (pts, w, d0, d1, { closed = false, M = flat, back = true } = {}) => {
    const n = pts.length, dir = (a, b) => { const x = b[0] - a[0], y = b[1] - a[1], l = Math.hypot(x, y) || 1; return [x / l, y / l]; };
    const L = [], R = [];
    for (let i = 0; i < n; i++) {
      const p = pts[i], a = i ? pts[i - 1] : closed ? pts[n - 1] : null, b = i < n - 1 ? pts[i + 1] : closed ? pts[0] : null;
      const d1_ = a ? dir(a, p) : dir(p, b), d2 = b ? dir(p, b) : d1_, m = [-(d1_[1] + d2[1]), d1_[0] + d2[0]], l = Math.hypot(...m) || 1;
      const nx = m[0] / l, ny = m[1] / l, k = (w / 2) / Math.max(0.35, nx * -d1_[1] + ny * d1_[0]);
      L.push([p[0] + nx * k, p[1] + ny * k]); R.push([p[0] - nx * k, p[1] - ny * k]);
    }
    let s = 0; const P = (q, d) => T(M(q[0], q[1], d)), col = W1, o = EDGE + (Math.abs(pts[0][0] * 7.3) % 1) * 0.05;
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const j = (i + 1) % n, l = Math.hypot(pts[j][0] - pts[i][0], pts[j][1] - pts[i][1]), uv = [[o, s], [o, s + l], [o + w, s + l], [o + w, s]], ud = [[o, s], [o, s + l], [o + d1 - d0, s + l], [o + d1 - d0, s]];
      B.quad(O, P(R[i], d1), P(R[j], d1), P(L[j], d1), P(L[i], d1), col, uv);
      if (back) B.quad(O, P(R[j], d0), P(R[i], d0), P(L[i], d0), P(L[j], d0), col, uv);
      B.quad(O, P(L[i], d1), P(L[j], d1), P(L[j], d0), P(L[i], d0), col, ud);
      B.quad(O, P(R[j], d1), P(R[i], d1), P(R[i], d0), P(R[j], d0), col, ud);
      s += l;
    }
    if (!closed) {
      const e = n - 1;
      B.quad(O, P(L[0], d1), P(L[0], d0), P(R[0], d0), P(R[0], d1), col); B.quad(O, P(R[e], d1), P(R[e], d0), P(L[e], d0), P(L[e], d1), col);
    }
  };
  const ring = (u, v, r, n) => Array.from({ length: n }, (_, k) => { const a = (2 * Math.PI * k) / n; return [u + r * Math.cos(a), v + r * Math.sin(a)]; });
  /** The outline of a pointed arch, springing at v0, its point at v1, from u0 to u1. */
  const pointed = (u0, u1, v0, v1, n = 5) => {
    const c = (u0 + u1) / 2, out = [];
    for (let k = -n; k <= n; k++) { const a = Math.abs(k) / n; out.push([c + (k / n) * (u1 - u0) / 2, v0 + (v1 - v0) * (0.8 * Math.sqrt(Math.max(0, 1 - a ** 2.2)) + 0.2 * (1 - a))]); }
    return out;
  };
  /** Boards filling from an arch up to a flat head, with their soffit. */
  const spandrel = (arch, top, d0, d1) => {
    for (let i = 0; i + 1 < arch.length; i++) {
      const [a, b] = [arch[i], arch[i + 1]], uv = [[a[1], a[0]], [b[1], b[0]], [top, b[0]], [top, a[0]]];
      B.quad(O, at(a[0], a[1], d1), at(b[0], b[1], d1), at(b[0], top, d1), at(a[0], top, d1), W1, uv);
      B.quad(O, at(b[0], b[1], d0), at(a[0], a[1], d0), at(a[0], top, d0), at(b[0], top, d0), W1, [uv[1], uv[0], uv[3], uv[2]]);
      B.quad(O, at(b[0], b[1], d1), at(a[0], a[1], d1), at(a[0], a[1], d0), at(b[0], b[1], d0), W1, [[0, b[0]], [0, a[0]], [d1 - d0, a[0]], [d1 - d0, b[0]]]);
    }
  };
  /** A linenfold panel: upright folds between u0 and u1, on a board at depth d (out: which way it faces). */
  const linen = (u0, u1, v0, v1, d, out = 1) => {
    const n = Math.max(3, Math.round((u1 - u0) / 0.1)), w = (u1 - u0) / n, h = 0.034 * out, g = B.arr(O), dim = 0.34;
    // (a, b: along the foot; dark where a fold meets the next)
    const q = (a, b, c, e, uv, shade) => {
      const k = g.c.length;
      if (out > 0) B.quad(O, a, b, c, e, W1, uv); else { B.quad(O, b, a, e, c, W1, [uv[1], uv[0], uv[3], uv[2]]); shade = [shade[1], shade[0], shade[3], shade[2]]; }
      shade.forEach((t, i) => { for (let j = 0; j < 3; j++) g.c[k + i * 4 + j] *= t; });
    };
    for (let k = 0; k < n; k++) {
      const a = u0 + k * w, m = a + w * 0.5, b = a + w, e = k % 2 ? 0.05 : 0.02, lo = v0 + e, hi = v1 - e, o = EDGE + (k % 3) * 0.05;    // (the folds' ends stepped)
      const m0 = m - w * 0.12, m1 = m + w * 0.12;
      q(at(a, lo, d), at(m0, lo, d + h), at(m0, hi, d + h), at(a, hi, d), [[o, lo], [o + 0.04, lo], [o + 0.04, hi], [o, hi]], [dim, 1, 1, dim]);
      q(at(m0, lo, d + h), at(m1, lo, d + h), at(m1, hi, d + h), at(m0, hi, d + h), [[o + 0.04, lo], [o + 0.06, lo], [o + 0.06, hi], [o + 0.04, hi]], [1, 1, 1, 1]);
      q(at(m1, lo, d + h), at(b, lo, d), at(b, hi, d), at(m1, hi, d + h), [[o + 0.06, lo], [o + 0.1, lo], [o + 0.1, hi], [o + 0.06, hi]], [1, dim, dim, 1]);
      const t = (p, r, s) => (out > 0 ? B.tri(O, p, r, s, W1, [[o, 0], [o + w, 0], [o + w / 2, w / 2]]) : B.tri(O, r, p, s, W1, [[o + w, 0], [o, 0], [o + w / 2, w / 2]]));
      t(at(a, hi, d), at(m, hi, d + h), at(b, hi, d)); t(at(b, lo, d), at(m, lo, d + h), at(a, lo, d));
    }
  };
  /** A flat carved piece of the outline (u, v) (counter-clockwise), d0 to d1. */
  const plaque = (pts, d0, d1) => {
    const n = pts.length;
    for (let i = 0; i < n; i++) { const a = pts[i], b = pts[(i + 1) % n]; B.quad(O, at(a[0], a[1], d0), at(b[0], b[1], d0), at(b[0], b[1], d1), at(a[0], a[1], d1), W1, [[0, 0], [0.1, 0], [0.1, 0.05], [0, 0.05]]); }
    for (let i = 1; i < n - 1; i++) B.tri(O, at(...pts[0], d1), at(...pts[i], d1), at(...pts[i + 1], d1), W1, [pts[0], pts[i], pts[i + 1]].map((p) => [EDGE + p[0] - pts[0][0] + 0.1, p[1]]));
  };
  /** A roundel with four foils and a shield, radius r. */
  const roundel = (u, v, r, d0, d1, shield = true) => {
    strip(ring(u, v, r, 20), 0.035, d0, d1, { closed: true, back: !shield });
    for (let k = 0; k < 4; k++) { const a = (k + 0.5) * Math.PI / 2, q = r * 0.52; strip(ring(u + q * Math.cos(a), v + q * Math.sin(a), r * 0.4, 9), 0.022, d0, d1 - 0.008, { closed: true, back: !shield }); }
    if (!shield) return;
    const s = r * 0.5;
    plaque([[u, v - 1.15 * s], [u + 0.62 * s, v - 0.5 * s], [u + 0.8 * s, v + 0.25 * s], [u + 0.8 * s, v + s], [u - 0.8 * s, v + s], [u - 0.8 * s, v + 0.25 * s], [u - 0.62 * s, v - 0.5 * s]], d0, d1 + 0.012);
    plaque([[u - 0.12 * s, v - 0.8 * s], [u + 0.12 * s, v - 0.8 * s], [u + 0.12 * s, v + 0.92 * s], [u - 0.12 * s, v + 0.92 * s]], d1, d1 + 0.024);    // (a cross on it)
    plaque([[u - 0.74 * s, v + 0.2 * s], [u + 0.74 * s, v + 0.2 * s], [u + 0.74 * s, v + 0.44 * s], [u - 0.74 * s, v + 0.44 * s]], d1, d1 + 0.024);
  };
  /** A post with a moulded foot and cap, its middle at (x, z), from y0 to y1; knob: a finial on it. */
  const post = (x, z, y0, y1, r, knob = false) => {
    box(O, [x - r, y0, z - r], [x + r, y1, z + r]);
    box(O, [x - r - 0.025, y0, z - r - 0.025], [x + r + 0.025, y0 + 0.14, z + r + 0.025]);
    box(O, [x - r - 0.02, y1 - 0.09, z - r - 0.02], [x + r + 0.02, y1, z + r + 0.02]);
    if (knob) { B.cyl(O, x, z, r * 0.55, y1, y1 + 0.05, W1, fr, 8); B.cyl(O, x, z, r * 0.85, y1 + 0.05, y1 + 0.13, W1, fr, 8); B.cyl(O, x, z, r * 0.45, y1 + 0.13, y1 + 0.18, W1, fr, 8); }
  };

  // ---- the balcony: boards, joists, the front beam with its bosses, the wall plate
  box(O, [-hw, Y - 0.05, 0], [hw, Y, dep], undefined, 'x');
  const nj = Math.round(2 * hw / 0.62);
  for (let k = 0; k <= nj; k++) { const x = -hw + 0.06 + (2 * hw - 0.12) * k / nj; box(O, [x - 0.05, Y - 0.2, 0.12], [x + 0.05, Y - 0.05, dep - 0.2], 'xXy'); }
  box(O, [-hw, Y - 0.3, 0], [hw, Y - 0.05, 0.12]);
  box(O, [-hw, Y - 0.32, dep - 0.2], [hw, Y - 0.05, dep]);
  box(O, [-hw, Y - 0.12, dep], [hw, Y + 0.02, dep + 0.05]); box(O, [-hw, Y - 0.32, dep], [hw, Y - 0.27, dep + 0.025]);
  // ---- the rail, from the stair's head to the other wall
  const xa = sg < 0 ? -hw + st.w : -hw, xb = sg < 0 ? hw : hw - st.w, nb = f.bays ?? 8, bw = (xb - xa) / nb, zr = dep - 0.07, yb = Y + 0.1, yt = Y + RH - 0.09;
  box(O, [xa, Y, zr - 0.05], [xb, yb, zr + 0.06]);                                   // the foot rail
  box(O, [xa, yt, zr - 0.06], [xb, yt + 0.05, zr + 0.07]); box(O, [xa, yt + 0.05, zr - 0.08], [xb, yt + 0.09, zr + 0.1]);     // the hand rail
  box(D, [xa, yb, zr - 0.02], [xb, yt, zr], 'Z'); box(O, [xa, yb, zr - 0.03], [xb, yt, zr - 0.02], 'z', 'y');
  for (let k = 0; k <= nb; k++) {
    const x = xa + k * bw, xp = k === 0 ? x + 0.06 : k === nb ? x - 0.06 : x;
    post(xp, zr, Y, Y + RH + 0.02, 0.06, true);
    const bx = xp, by = Y - 0.2;                                                     // a carved boss on the beam under each post
    plaque([[bx - 0.1, by - 0.1], [bx + 0.1, by - 0.1], [bx + 0.1, by + 0.1], [bx - 0.1, by + 0.1]], dep, dep + 0.05); plaque(ring(bx, by, 0.065, 8), dep + 0.05, dep + 0.08);
    if (k === nb) break;
    const u0 = x + 0.06, u1 = x + bw - 0.06, mid = (u0 + u1) / 2, r = (yt - yb) / 2 - 0.03, m0 = mid - r - 0.06, m1 = mid + r + 0.06, vm = (yb + yt) / 2, d = zr;
    for (const x1 of [m0, m1]) box(O, [x1 - 0.025, yb, d - 0.02], [x1 + 0.025, yt, d + 0.035]);
    // linenfold each side
    for (const [a, b] of [[u0, m0 - 0.025], [m1 + 0.025, u1]]) { const n = 1; for (let i = 0; i < n; i++) { const p = a + (b - a) * i / n + 0.025, q = a + (b - a) * (i + 1) / n - 0.025; linen(p, q, yb + 0.02, yt - 0.02, d + 0.004); } }
    if (k % 2) roundel(mid, vm, r, d, d + 0.03);
    else {
      // two blind lights under a small quatrefoil
      const a = m0 + 0.04, b = m1 - 0.04;
      for (const [p, q] of [[a, mid], [mid, b]]) strip([[p + 0.02, yb], ...pointed(p + 0.02, q - 0.02, yb + 0.4, yb + 0.62), [q - 0.02, yb]], 0.028, d, d + 0.028, { back: false });
      strip([[a, yb + 0.3], ...pointed(a, b, yb + 0.42, yt - 0.02, 7), [b, yb + 0.3]], 0.03, d, d + 0.034, { back: false });
      strip(ring(mid, yb + 0.66, 0.06, 10), 0.02, d, d + 0.028, { closed: true, back: false });
    }
  }
  // ---- the screen: posts, arches, panelling with open tracery over it, a frieze
  const H = Y - 0.32, head = H - 0.32, zf = zs, th = 0.05, E = [1.2, 3.0, 4.8, 6.65, hw - 0.08];
  const edges = [...E.map((x) => -x).reverse(), ...E], open = (x0, x1) => Math.abs(x0 + x1) < 0.1 || Math.abs(Math.abs(x0 + x1) / 2 - 3.9) < 0.1;
  const blocks = [];                                       // [lo, hi] in the item's frame
  box(D, [-hw, head + 0.05, zf - 0.02], [hw, H, zf + 0.01]); box(O, [-hw, head - 0.05, zf - 0.07], [hw, head + 0.05, zf + 0.07]); box(O, [-hw, H - 0.05, zf - 0.07], [hw, H, zf + 0.07]);
  box(O, [-hw, H, zf - 0.1], [hw, H + 0.12, zf + 0.1]);     // the beam it carries the joists on
  const nf = Math.round(2 * hw / 0.3);
  for (let k = 0; k < nf; k++) { const a = -hw + 2 * hw * k / nf, b = a + 2 * hw / nf; for (const s of [1, -1]) strip([[a + 0.012, head + 0.05], ...pointed(a + 0.012, b - 0.012, head + 0.13, H - 0.07, 3), [b - 0.012, head + 0.05]], 0.022, s > 0 ? zf + 0.01 : zf - 0.045, s > 0 ? zf + 0.035 : zf - 0.02); }
  for (const x of edges) {
    post(x, zf, 0, H, 0.085);
    // the bracket under the balcony: a quarter curve from the post out to the front beam
    const n = 7, z0 = zf + 0.08, z1 = dep - 0.2, y0 = H - 0.55, y1 = Y - 0.24, pts = [];
    for (let k = 0; k <= n; k++) { const a = (k / n) * Math.PI / 2; pts.push([z0 + (z1 - z0) * (1 - Math.cos(a)), y0 + (y1 - y0) * Math.sin(a)]); }
    strip(pts, 0.08, -0.04, 0.04, { M: (u, v, w) => [x - w, v, u] });
    blocks.push([[x - 0.09, 0, zf - 0.09], [x + 0.09, H, zf + 0.09]]);
  }
  for (let i = 0; i + 1 < edges.length; i++) {
    const x0 = edges[i] + 0.085, x1 = edges[i + 1] - 0.085, w = x1 - x0, mid = (x0 + x1) / 2;
    if (open(edges[i], edges[i + 1])) {
      const ys = head - Math.min(0.75, w * 0.34), arch = pointed(x0, x1, ys, head - 0.16, 8);
      spandrel(arch, head - 0.05, zf - 0.03, zf + 0.03);
      strip([[x0 + 0.02, 0.14], [x0 + 0.02, ys], ...arch.slice(1, -1).map(([x, y]) => [x, y + 0.01]), [x1 - 0.02, ys], [x1 - 0.02, 0.14]], 0.05, zf - 0.05, zf + 0.05);
      for (const s of [-1, 1]) strip(ring(mid + s * (w / 2 - 0.14), head - 0.19, 0.085, 10), 0.022, zf - 0.045, zf + 0.045, { closed: true });
      continue;
    }
    // panelling, both faces
    const pw = 1.08, np = Math.max(2, Math.round(w / 0.42));
    box(D, [x0, 0, zf - 0.02], [x1, pw, zf + 0.02], 'zZ');
    for (const [a, b, d] of [[0, 0.14, th], [pw - 0.07, pw, th], [pw, pw + 0.05, th + 0.03]]) box(O, [x0, a, zf - d], [x1, b, zf + d]);
    for (let k = 0; k <= np; k++) { const x = x0 + w * k / np; box(O, [x - 0.03, 0.14, zf - 0.045], [x + 0.03, pw - 0.07, zf + 0.045]); }
    for (let k = 0; k < np; k++) { const a = x0 + w * k / np + 0.045, b = x0 + w * (k + 1) / np - 0.045; linen(a, b, 0.17, pw - 0.1, zf + 0.022); linen(a, b, 0.17, pw - 0.1, zf - 0.022, -1); }
    blocks.push([[x0 - 0.02, 0, zf - 0.08], [x1 + 0.02, pw + 0.05, zf + 0.08]]);
    // open tracery: lights with pointed heads, a quatrefoil over each mullion, half ones are left out
    const v0 = pw + 0.05, v1 = head - 0.05, nl = Math.max(3, Math.round(w / 0.5)), lw = w / nl, vh = v1 - 0.62;
    for (let k = 1; k < nl; k++) strip([[x0 + k * lw, v0], [x0 + k * lw, vh + 0.05]], 0.05, zf - 0.035, zf + 0.035);
    for (let k = 0; k < nl; k++) {
      const a = x0 + k * lw, b = a + lw;
      strip(pointed(a, b, vh, vh + lw * 0.78, 5), 0.04, zf - 0.03, zf + 0.03);
      strip(pointed(a + 0.05, b - 0.05, vh - 0.12, vh + lw * 0.42, 4), 0.022, zf - 0.02, zf + 0.02);     // (cusping within)
      strip([[a + lw / 2, vh + lw * 0.76], [a + lw / 2, v1]], 0.035, zf - 0.03, zf + 0.03);
    }
    for (let k = 1; k < nl; k++) { const r = Math.min(lw * 0.36, (v1 - vh - 0.12) / 2); roundel(x0 + k * lw, v1 - r - 0.02, r, zf - 0.025, zf + 0.025, false); }
  }
  // ---- the stair: boxed in, its string and rail along the open side
  const run = st.steps * st.going, rise = Y / st.steps, xw = sg * hw, xo = sg * (hw - st.w), s0 = Math.min(xw, xo), s1 = Math.max(xw, xo), foot = dep + run, sw = -sg;   // (sw: the open side faces this way along x)
  const zAt = (k) => foot - k * st.going, xr = xo + sg * 0.06;
  const side = (u, v, w) => (sw > 0 ? [xo + w, v, -u] : [xo - w, v, u]), su = (z) => (sw > 0 ? -z : z);      // carving on its open side: u along it, w outwards
  for (let k = 0; k < st.steps; k++) {
    const z1 = zAt(k), z0 = zAt(k + 1), y = (k + 1) * rise;
    box(O, [s0, 0, z0], [s1, y - 0.04, z1], sw > 0 ? 'XZ' : 'xZ', 'y'); box(O, [s0, y - 0.04, z0], [s1, y, z1 + 0.025]);
    blocks.push([[s0, 0, z0], [s1, Math.max(0.01, y - 0.4), z1], true]);
    blocks.push([[Math.min(xr, xo) - 0.02, 0, z0], [Math.max(xr, xo) + 0.02, y + 0.95, z1]]);
    if (k < st.steps - 1 && k > 0) for (const t of [0.25, 0.75]) { const z = z1 - st.going * t; box(O, [xr - 0.018, y, z - 0.018], [xr + 0.018, (foot - z) / run * Y + 0.93, z + 0.018], 'xXzZ'); }
  }
  const line = (z, up) => [su(z), Math.max(0, (foot - z) / run * Y + up)];
  strip([line(foot - 0.05, 0.0), line(dep + 0.02, 0.0)].sort((a, b) => a[0] - b[0]), 0.16, 0, 0.035, { M: side, back: false });          // the string
  const inner = (u, v, w) => side(u, v, w - 0.06);
  strip([line(foot - 0.12, 0.96), line(dep + 0.04, 0.96)].sort((a, b) => a[0] - b[0]), 0.08, -0.045, 0.045, { M: inner });               // the hand rail
  post(xr, foot - 0.12, 0, 1.2, 0.07, true); post(xr, dep - 0.02, Y - 0.3, Y + RH + 0.02, 0.07, true);
  // its boxed side: a rail along the floor and uprights up to the string
  for (let z = foot - 1.0; z > dep + 0.1; z -= 0.62) { const y = (foot - z) / run * Y - 0.06; box(O, [Math.min(xo, xo + sw * 0.025), 0, z - 0.04], [Math.max(xo, xo + sw * 0.025), y, z + 0.04]); }
  box(O, [Math.min(xo, xo + sw * 0.03), 0, dep], [Math.max(xo, xo + sw * 0.03), 0.14, foot - 0.2]);
  // (the balcony's edge at its head is open; under it, the end of the boxing)
  box(O, [s0, 0, dep - 0.03], [s1, Y - 0.32, dep], 'z', 'y');

  // ---- on the balcony: a bench along the wall for players to rest, two candles on brackets, one lamp for them all;
//     the light of the candles on the screen is laid into the carving (candlelight, js/buildings.js)
  const seats = [];
  for (const x of f.benches ?? [-3.4, 3.4]) {
    const bw2 = 2.6, z = 0.3;
    box(O, [x - bw2 / 2, Y + 0.4, z - 0.17], [x + bw2 / 2, Y + 0.46, z + 0.17]);
    for (const s of [-1, 1]) box(O, [x + s * (bw2 / 2 - 0.3) - 0.04, Y, z - 0.15], [x + s * (bw2 / 2 - 0.3) + 0.04, Y + 0.4, z + 0.15]);
    blocks.push([[x - bw2 / 2, Y, z - 0.17], [x + bw2 / 2, Y + 0.46, z + 0.17]]);
    for (const q of benchSeats(bw2, z, 0)) seats.push({ ...q, at: [q.at[0] + x, q.at[1]], y: Y });
  }
  // the players' platform, so that they are seen over the rail from the hall (Dave, 26 Dec: "Add a low platform for the minstrels"):
  // boards on a panelled frame with a step at one end; walked round, not over
  if (f.platform) {
    const { x: xc = 0, w: pw = 5.4, back: zb = 1.5, h: ph = 0.4 } = f.platform, x0 = xc - pw / 2, x1 = xc + pw / 2, zf1 = zr - 0.1, top = Y + ph, n = Math.round(pw / 1.35);
    const nb2 = Math.round((zf1 - zb) / 0.2); for (let i = 0; i < nb2; i++) { const a = zb + (zf1 - zb) * i / nb2, b = zb + (zf1 - zb) * (i + 1) / nb2; box(O, [x0 - 0.02, top - 0.04, a - (i ? -0.003 : 0.02)], [x1 + 0.02, top, b], 'xXYz', 'x'); }
    box(D, [x0 + 0.03, Y, zb + 0.03], [x1 - 0.03, top - 0.04, zf1], 'xXz');
    for (const [a, b] of [[0, 0.06], [ph - 0.09, ph - 0.04]]) { box(O, [x0, Y + a, zb], [x1, Y + b, zb + 0.03]); box(O, [x0, Y + a, zb], [x0 + 0.03, Y + b, zf1]); box(O, [x1 - 0.03, Y + a, zb], [x1, Y + b, zf1]); }
    for (let k = 0; k <= n; k++) { const x = x0 + 0.035 + (pw - 0.07) * k / n; box(O, [x - 0.035, Y, zb - 0.005], [x + 0.035, top - 0.04, zb + 0.03], undefined, 'y'); if (k < n) linen(x + 0.045, x + (pw - 0.07) / n - 0.045, Y + 0.07, top - 0.1, zb + 0.03, -1); }
    for (const s of [x0, x1 - 0.03]) for (const z of [(zb + zf1) / 2, zf1 - 0.06]) box(O, [s - 0.004, Y, z - 0.03], [s + 0.034, top - 0.04, z + 0.03], undefined, 'y');
    const zs0 = zb + 0.3, zs1 = zs0 + 0.7; box(O, [x1, Y, zs0], [x1 + 0.28, Y + ph / 2 - 0.04, zs1], 'XzZ', 'z'); box(O, [x1, Y + ph / 2 - 0.04, zs0 - 0.015], [x1 + 0.3, Y + ph / 2, zs1 + 0.015], undefined, 'z');
    blocks.push([[x0, Y, zb], [x1, Y + ph + 0.8, zr]], [[x1, Y, zs0], [x1 + 0.28, Y + 0.6, zs1]]);
  }
  for (const x of [-5.6, 0, 5.6]) {
    const y = Y + 1.95;
    B.box('furniture', [x - 0.06, y - 0.2, 0], [x + 0.06, y + 0.12, 0.02], IRON, fr);
    B.beam('furniture', at(x, y - 0.15, 0.02), at(x, y, 0.22), 0.03, 0.03, IRON);
    B.cyl('furniture', x, 0.22, 0.07, y, y + 0.03, IRON, fr, 8); candle(B, fr, x, y + 0.03, 0.22, 0.25);
  }
  blocks.push([[xa, Y - 0.32, zr - 0.08], [xb, Y + RH, zr + 0.1]]);
  // and on the screen's posts each side of the middle arch and the outer ones, towards the hall
  for (const x of [-4.8, -1.2, 1.2, 4.8]) {
    const y = 1.95, z = zf + 0.085;
    B.box('furniture', [x - 0.05, y - 0.2, z], [x + 0.05, y + 0.1, z + 0.02], IRON, fr);
    B.beam('furniture', at(x, y - 0.15, z + 0.02), at(x, y, z + 0.2), 0.03, 0.03, IRON);
    B.cyl('furniture', x, z + 0.2, 0.07, y, y + 0.03, IRON, fr, 8); candle(B, fr, x, y + 0.03, z + 0.2, 0.22); candles.push([...at(x, y + 0.36, z + 0.24), 1.6]);
  }
  // (a little warmth along the rail, as from the chandelier's ring of candles before it)
  for (let x = -7; x < hw; x += 2.03) candles.push([...at(x, Y + 0.5, dep + 0.9), 1.3]);
  candlelight(B, since, candles, 3);
  const mouth = [s0, dep, s1, foot];
  return {
    boxes: blocks, seats,
    floors: [{ rect: [-hw, 0, hw, dep], y: Y }, { rect: mouth, y: 0, ramp: { from: [(s0 + s1) / 2, foot], to: [(s0 + s1) / 2, dep], y0: 0, y1: Y } }],
    // (its light stays above its floor)
    lamps: [{ pos: [0, Y + 2.5, dep + 0.5], intensity: f.intensity ?? 3.2, range: f.range ?? 11, colour: LIGHT, flicker: 0.3, over: Y - 0.1 }],
    loft: { name: f.label || 'gallery', rect: [-hw, 0, hw, dep], y: Y, stand: [xb - 3.2, dep - 1.1], tap: [[xa, Y - 0.35, dep - 0.2], [xb, Y + RH, dep + 0.1]] }
  };
}

addFurniture({ minstrelGallery: (B, f, fr) => minstrelGallery(B, f, fr, KIT) });
export const builders = {};
