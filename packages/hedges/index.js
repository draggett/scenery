// Package "hedges" (scenery-package/1): hedges swept along polylines, clipped or informal (PLAN.md S0p
// step 4). Moved from js/site.js unchanged (stage 1 of notes/castle-plan.md). Builds the site's
// "hedges" list: one primitive (procedural material 2, leafy shading) and capsules for the walker.
import { smooth, noise3, srgb, Mesh, plain } from '../../js/site-kit.js';

const HEDGE_COLOUR = { yew: '#1f3a1a', box: '#33521f', laurel: '#2d5a22', privet: '#3a5f25', beech: '#4a6a2a' };

function hedgeProfile(w, h, style) {
  // (s across, y up) from the right foot over the top to the left foot
  const pts = [];
  if (style === 'clipped') {
    const r = Math.min(0.15, w / 4);
    pts.push([w / 2, 0], [w / 2, h * 0.5], [w / 2, h - r]);
    for (let k = 1; k <= 3; k++) { const a = (k / 4) * (Math.PI / 2); pts.push([w / 2 - r + r * Math.cos(a), h - r + r * Math.sin(a)]); }
    pts.push([w / 2 - r, h], [0, h], [-(w / 2 - r), h]);
    for (let k = 3; k >= 1; k--) { const a = (k / 4) * (Math.PI / 2); pts.push([-(w / 2 - r + r * Math.cos(a)), h - r + r * Math.sin(a)]); }
    pts.push([-w / 2, h - r], [-w / 2, h * 0.5], [-w / 2, 0]);
  } else {
    const h0 = h * 0.4;
    pts.push([w / 2 * 0.9, 0], [w / 2, h0 * 0.5]);
    for (let k = 0; k <= 12; k++) { const t = (k / 12) * Math.PI; pts.push([(w / 2) * Math.cos(t), h0 + (h - h0) * Math.pow(Math.sin(t), 0.7)]); }
    pts.push([-w / 2, h0 * 0.5], [-w / 2 * 0.9, 0]);
  }
  return pts;
}

function buildHedge(mesh, hg, seed) {
  const w = hg.width ?? 1, h = hg.height ?? 1.5, style = hg.style || 'clipped';
  const line = style === 'clipped' ? hg.line : smooth(hg.line, 6);
  // resample every ~0.25 m so the displacement has vertices to move
  const pts = [];
  for (let i = 0; i < line.length - 1; i++) {
    const [ax, az] = line[i], [bx, bz] = line[i + 1], n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 0.25));
    for (let k = 0; k < n; k++) pts.push([ax + (bx - ax) * (k / n), az + (bz - az) * (k / n), k === 0 ? i : -1]);
  }
  pts.push([...line.at(-1), line.length - 1]);
  const prof = hedgeProfile(w, h, style);
  // profile normals (2-D, from neighbours)
  const pn = prof.map((p, j) => {
    const a = prof[Math.max(0, j - 1)], b = prof[Math.min(prof.length - 1, j + 1)];
    const ds = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(ds, dy) || 1;
    return [dy / l, -ds / l];      // outward (s, y)
  });
  const col = srgb(HEDGE_COLOUR[hg.species] || HEDGE_COLOUR.privet);
  const amp = style === 'clipped' ? 0.035 : 0.1;
  const rings = [];
  pts.forEach(([x, z], i) => {
    const prev = pts[Math.max(0, i - 1)], next = pts[Math.min(pts.length - 1, i + 1)];
    let tx = next[0] - prev[0], tz = next[1] - prev[1]; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    // miter: side vector perpendicular to the averaged tangent, scaled at corners
    let sx = -tz, sz = tx, miter = 1;
    if (i > 0 && i < pts.length - 1) {
      const ax = x - prev[0], az = z - prev[1], al = Math.hypot(ax, az) || 1;
      const cosHalf = (-az / al) * sx + (ax / al) * sz;
      miter = 1 / Math.max(0.5, Math.abs(cosHalf));
    }
    rings.push(prof.map(([s, y], j) => {
      const nx = sx * pn[j][0], nz = sz * pn[j][0], ny = pn[j][1];
      const px = x + sx * s * miter, pz = z + sz * s * miter;
      const endFade = Math.min(1, i / 3, (pts.length - 1 - i) / 3);
      const d = y < 0.02 ? 0 : endFade * amp * (noise3(px * 2.2 + seed, y * 2.2, pz * 2.2) * 0.7 + noise3(px * 6 + seed, y * 6, pz * 6) * 0.3 - 0.5) * 2;
      const shade = 0.85 + 0.3 * noise3(px * 0.7, y * 0.7, pz * 0.7 + seed);
      return mesh.vert([px + nx * d, y + ny * d, pz + nz * d], [nx, ny, nz], col.map((v) => v * shade));
    }));
  });
  for (let i = 0; i < rings.length - 1; i++) {
    for (let j = 0; j < prof.length - 1; j++) {
      const a = rings[i][j], b = rings[i][j + 1], c = rings[i + 1][j + 1], d = rings[i + 1][j];
      mesh.i.push(a, d, c, a, c, b);
    }
  }
  // end caps: a fan from the profile's centre, wound to face outward
  for (const ri of [0, rings.length - 1]) {
    const A = pts[ri === 0 ? 0 : ri - 1], B = pts[ri === 0 ? 1 : ri];
    let tx = B[0] - A[0], tz = B[1] - A[1]; const tl = Math.hypot(tx, tz) || 1; tx /= tl; tz /= tl;
    const sx = -tz, sz = tx, out = ri === 0 ? [-tx, 0, -tz] : [tx, 0, tz];
    const [x, z] = pts[ri];
    const ctr = mesh.vert([x, h * 0.5, z], out, col);
    const cap = prof.map(([s2, y]) => mesh.vert([x + sx * s2, y, z + sz * s2], out, col));
    const P = (k) => mesh.p.slice(3 * k, 3 * k + 3);
    for (let j = 0; j < cap.length; j++) {          // all the way round, the base edge included
      const j1 = (j + 1) % cap.length;
      const p0 = P(ctr), p1 = P(cap[j]), p2 = P(cap[j1]);
      const u = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], v = [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]];
      const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      if (n[0] * out[0] + n[2] * out[2] >= 0) mesh.i.push(ctr, cap[j], cap[j1]); else mesh.i.push(ctr, cap[j1], cap[j]);
    }
  }
  return pts.length;
}

export const builders = {
  hedge: {
    build(items, ctx) {
      const mesh = new Mesh();
      items.forEach((hg, i) => buildHedge(mesh, hg, 17 * (i + 1)));
      if (mesh.i.length) ctx.primitives.push(mesh.primitive({ materialData: plain(), procId: 2 }));
      for (const hg of items) {
        const line = (hg.style || 'clipped') === 'clipped' ? hg.line : smooth(hg.line, 6);
        for (let i = 0; i < line.length - 1; i++) ctx.nav.capsules.push({ a: line[i], b: line[i + 1], r: (hg.width ?? 1) / 2 });
      }
    }
  }
};
