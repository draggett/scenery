// Procedural flower-bed planting (PLAN.md S0p step 5; Dave, 1 Dec: flowers procedural, to revisit).
// Each plant is a clump of three crossed, alpha-tested cards showing a drawn plant (stems, leaves,
// blooms) from one texture atlas; clumps are scattered over a bed by dart throwing with a minimum
// spacing, only where the material map still says bed soil (so paths and later buildings win).
// Deterministic by the bed's seed.

import { rng } from './trees.js';

const CELL_W = 128, CELL_H = 256;
// variant: atlas cell, height (m), card width as a fraction of height, spacing (m)
export const VARIANTS = {
  tulipRed:    { cell: 0, h: 0.45, w: 0.55, spacing: 0.22 },
  tulipYellow: { cell: 1, h: 0.45, w: 0.55, spacing: 0.22 },
  lavender:    { cell: 2, h: 0.55, w: 0.9, spacing: 0.45 },
  roseRed:     { cell: 3, h: 0.8, w: 0.85, spacing: 0.6 },
  rosePink:    { cell: 4, h: 0.75, w: 0.85, spacing: 0.6 },
  marigold:    { cell: 5, h: 0.3, w: 1.0, spacing: 0.25 },
  delphinium:  { cell: 6, h: 1.15, w: 0.45, spacing: 0.4 },
  daisy:       { cell: 7, h: 0.6, w: 0.75, spacing: 0.3 }
};
// what a bed's "flowers" names plant
export const KINDS = {
  tulip: ['tulipRed', 'tulipYellow'],
  lavender: ['lavender'],
  rose: ['roseRed', 'rosePink'],
  marigold: ['marigold'],
  border: ['delphinium', 'lavender', 'daisy', 'rosePink'],
  mixed: ['tulipRed', 'tulipYellow', 'roseRed', 'marigold', 'daisy']
};

/** The atlas: 8 cells of 128 × 256, plants standing on the bottom edge. */
export function flowerAtlas(seed = 5) {
  const R = rng(seed);
  const cv = new OffscreenCanvas(CELL_W * 8, CELL_H), g = cv.getContext('2d');
  g.clearRect(0, 0, cv.width, cv.height);
  const jitter = (rgb, v = 0.12) => `rgb(${rgb.map((x) => Math.max(0, Math.min(255, Math.round(x * (1 + (R() - 0.5) * 2 * v))))).join(',')})`;
  const GREEN = [70, 110, 40], DARK = [40, 75, 30], GREY = [110, 130, 100];
  const stem = (x0, y0, x1, y1, w, col) => { g.strokeStyle = jitter(col); g.lineWidth = w; g.lineCap = 'round'; g.beginPath(); g.moveTo(x0, y0); g.quadraticCurveTo((x0 + x1) / 2 + (R() - 0.5) * 8, (y0 + y1) / 2, x1, y1); g.stroke(); };
  const blade = (x, y, len, ang, wid, col) => { g.save(); g.translate(x, y); g.rotate(ang); g.fillStyle = jitter(col); g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(wid, -len * 0.5, 0, -len); g.quadraticCurveTo(-wid, -len * 0.5, 0, 0); g.fill(); g.restore(); };
  const leafBlob = (x, y, r, col) => { g.fillStyle = jitter(col, 0.18); g.beginPath(); g.ellipse(x, y, r, r * 0.65, R() * Math.PI, 0, 2 * Math.PI); g.fill(); };

  for (let cell = 0; cell < 8; cell++) {
    g.save(); g.translate(cell * CELL_W, 0);
    g.beginPath(); g.rect(0, 0, CELL_W, CELL_H); g.clip();
    const B = CELL_H - 2, cx = CELL_W / 2;
    if (cell <= 1) {                       // tulips: strap leaves, straight stems, cup heads
      const bloom = cell === 0 ? [200, 30, 35] : [235, 195, 30];
      for (let k = 0; k < 5; k++) blade(cx + (R() - 0.5) * 50, B, 60 + 30 * R(), (R() - 0.5) * 0.7, 9, GREEN);
      for (let k = 0; k < 4; k++) {
        const x = cx + (R() - 0.5) * 70, top = B - 150 - 50 * R();
        stem(x, B, x + (R() - 0.5) * 10, top, 3, GREEN);
        g.fillStyle = jitter(bloom); g.beginPath(); g.ellipse(x, top - 10, 10, 15, 0, 0, 2 * Math.PI); g.fill();
        g.fillStyle = 'rgba(255,255,255,0.18)'; g.beginPath(); g.ellipse(x - 3, top - 14, 3, 8, 0, 0, 2 * Math.PI); g.fill();
      }
    } else if (cell === 2) {               // lavender: a mound of grey-green stems with purple spikes
      for (let k = 0; k < 40; k++) {
        const a = -Math.PI / 2 + (R() - 0.5) * 1.6, len = 120 + 70 * R(), x = cx + (R() - 0.5) * 30;
        const x1 = x + Math.cos(a) * len, y1 = B + Math.sin(a) * len;
        stem(x, B, x1, y1, 1.6, GREY);
        g.fillStyle = jitter([125, 95, 175], 0.15);
        for (let j = 0; j < 7; j++) { g.beginPath(); g.arc(x1 - Math.cos(a) * j * 4, y1 - Math.sin(a) * j * 4, 3, 0, 2 * Math.PI); g.fill(); }
      }
    } else if (cell <= 4) {                // roses: a leafy bush with round blooms
      const bloom = cell === 3 ? [175, 20, 40] : [235, 140, 170];
      for (let k = 0; k < 8; k++) stem(cx + (R() - 0.5) * 30, B, cx + (R() - 0.5) * 100, B - 120 - 90 * R(), 3, [70, 80, 40]);
      for (let k = 0; k < 70; k++) { const y = B - 20 - 200 * Math.pow(R(), 0.8); leafBlob(cx + (R() - 0.5) * (110 - (B - y) * 0.15), y, 6 + 4 * R(), DARK); }
      for (let k = 0; k < 9; k++) {
        const x = cx + (R() - 0.5) * 90, y = B - 90 - 120 * R();
        g.fillStyle = jitter(bloom); g.beginPath(); g.arc(x, y, 9 + 3 * R(), 0, 2 * Math.PI); g.fill();
        g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 1; g.beginPath(); g.arc(x, y, 4, 0, 5); g.stroke();
      }
    } else if (cell === 5) {               // marigolds: low, bushy, orange and yellow pompoms
      for (let k = 0; k < 60; k++) leafBlob(cx + (R() - 0.5) * 115, B - 10 - 80 * R(), 6, DARK);
      for (let k = 0; k < 10; k++) {
        const x = cx + (R() - 0.5) * 100, y = B - 60 - 50 * R();
        g.fillStyle = jitter(R() < 0.5 ? [240, 130, 20] : [250, 190, 30]); g.beginPath(); g.arc(x, y, 11, 0, 2 * Math.PI); g.fill();
        g.fillStyle = 'rgba(120,50,0,0.35)'; g.beginPath(); g.arc(x, y, 4, 0, 2 * Math.PI); g.fill();
      }
    } else if (cell === 6) {               // delphinium: tall blue spikes
      for (let k = 0; k < 20; k++) leafBlob(cx + (R() - 0.5) * 70, B - 10 - 40 * R(), 9, GREEN);
      for (let k = 0; k < 3; k++) {
        const x = cx + (R() - 0.5) * 50, top = 10 + 30 * R();
        stem(x, B, x, top, 3, GREEN);
        for (let y = top; y < top + 130; y += 7) {
          g.fillStyle = jitter([70, 100, 210], 0.15);
          g.beginPath(); g.arc(x + (R() - 0.5) * (8 + (y - top) * 0.12), y, 5 + (y - top) * 0.02, 0, 2 * Math.PI); g.fill();
        }
      }
    } else {                               // daisies: white rays round a yellow eye
      for (let k = 0; k < 30; k++) leafBlob(cx + (R() - 0.5) * 100, B - 10 - 60 * R(), 6, GREEN);
      for (let k = 0; k < 9; k++) {
        const x = cx + (R() - 0.5) * 100, y = B - 90 - 100 * R();
        stem(x, B, x, y, 2, GREEN);
        g.fillStyle = jitter([248, 248, 240], 0.03);
        for (let p = 0; p < 12; p++) { const a = p * Math.PI / 6; g.beginPath(); g.ellipse(x + Math.cos(a) * 7, y + Math.sin(a) * 7, 6, 2.2, a, 0, 2 * Math.PI); g.fill(); }
        g.fillStyle = '#e0b020'; g.beginPath(); g.arc(x, y, 4, 0, 2 * Math.PI); g.fill();
      }
    }
    g.restore();
  }
  return cv;
}

function inPolygon(x, z, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * Plant a bed. poly: its outline; kind: a KINDS name; sample(x, z) → material-map weights
 * [soil, paving, gravel]; out: { p, n, uv, c, i } arrays to append crossed cards to.
 * Returns the number of plants.
 */
export function plantBed(poly, kind, seed, sample, out) {
  const R = rng(seed * 7919 + 13);
  const names = KINDS[kind] || KINDS.mixed;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const [x, z] of poly) { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); }
  // dart throwing on a hash grid; each dart picks a variant, its spacing decides the clearance
  const minSp = Math.min(...names.map((n) => VARIANTS[n].spacing));
  const cs = minSp, grid = new Map(), key = (i, j) => `${i},${j}`;
  const plants = [];
  const tries = Math.ceil(((x1 - x0) * (z1 - z0)) / (minSp * minSp) * 4);
  for (let t = 0; t < tries; t++) {
    const x = x0 + (x1 - x0) * R(), z = z0 + (z1 - z0) * R();
    if (!inPolygon(x, z, poly) || sample(x, z)[0] < 0.9) continue;
    // drifts: the variant changes slowly across the bed, so kinds grow in groups, not salt and pepper
    const drift = Math.floor((Math.sin(x * 0.7 + seed) + Math.cos(z * 0.9 - seed) + 2) / 4 * names.length * 0.999 + R() * 0.6) % names.length;
    const v = VARIANTS[names[drift]];
    const ci = Math.floor(x / cs), cj = Math.floor(z / cs), reach = Math.ceil(0.6 / cs) + 1;
    let ok = true;
    for (let di = -reach; di <= reach && ok; di++) for (let dj = -reach; dj <= reach && ok; dj++) {
      for (const q of grid.get(key(ci + di, cj + dj)) || []) {
        if (Math.hypot(q.x - x, q.z - z) < 0.5 * (q.v.spacing + v.spacing)) { ok = false; break; }
      }
    }
    if (!ok) continue;
    const pl = { x, z, v };
    plants.push(pl);
    const k = key(ci, cj); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(pl);
  }
  for (const pl of plants) {
    const h = pl.v.h * (0.8 + 0.4 * R()), w = h * pl.v.w, yaw = R() * Math.PI;
    const u0 = pl.v.cell / 8, u1 = (pl.v.cell + 1) / 8;
    const shade = 0.85 + 0.3 * R();
    for (let c = 0; c < 3; c++) {
      const a = yaw + (c * Math.PI) / 3, dx = Math.cos(a) * w / 2, dz = Math.sin(a) * w / 2;
      // normals lean upward and outward-ish: soft, like a small bush
      const n = [-Math.sin(a) * 0.35, 0.94, Math.cos(a) * 0.35];
      const base = out.p.length / 3;
      for (const [px, py, pz, uu, vv] of [[pl.x - dx, 0, pl.z - dz, u0, 1], [pl.x + dx, 0, pl.z + dz, u1, 1], [pl.x + dx, h, pl.z + dz, u1, 0], [pl.x - dx, h, pl.z - dz, u0, 0]]) {
        out.p.push(px, py, pz); out.n.push(...n); out.uv.push(uu, vv); out.c.push(shade, shade, shade, 1);
      }
      out.i.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  return plants.length;
}
