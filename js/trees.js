// Procedural trees (PLAN.md S0p step 6; Dave, 1 Dec: trees procedural). No framework, deterministic
// by seed. A species is a parameter set in the spirit of Weber & Penn's "Creation and Rendering of
// Realistic Trees" (SIGGRAPH 1995), much simplified:
//   - a trunk and up to three levels of branches, each a tapered tube along a gently bending path
//     (random "gnarl" plus up/down tropism: willow twigs hang, pine branches droop);
//   - children spaced along their parent with a 137.5° spiral, at a branching angle, with lengths
//     set by a crown-shape function on the trunk (conical, spherical, flame…);
//   - leaves as alpha-tested cards along the last level, each card a drawn cluster of leaves (or
//     blossom, or needles) from leafTexture(species);
//   - foliage normals point out from the crown's centre (so a crown shades like a volume, not like
//     a heap of cards) and the vertex colour darkens cards deep inside or low in the crown.
// buildTree(species, height, seed) returns bark and leaves meshes in the tree's frame (base at the
// origin, y up); js/site.js places them.

export const SPECIES = {
  oak: {
    title: 'English oak', trunk: 0.36, radius: 0.034, monopodial: false, levels: 3,
    children: [8, 6, 7], childStart: [0.55, 0.12, 0.2], angle: [58, 48, 45], angleVar: 14,
    length: [0.52, 0.32, 0.11], shape: 'spread', gnarl: [0.04, 0.32, 0.35], tropism: [0.0, 0.015, -0.01],
    radiusRatio: [0.55, 0.5, 0.5], taper: 0.75,
    leaf: { style: 'lobed', size: 1.0, perTwig: 9, colour: '#3f5f22', bark: '#5a5248', barkPattern: 1 }
  },
  birch: {
    title: 'Silver birch', trunk: 0.97, radius: 0.012, monopodial: true, levels: 3,
    children: [20, 4, 5], childStart: [0.32, 0.15, 0.2], angle: [42, 38, 35], angleVar: 10,
    length: [0.3, 0.16, 0.08], shape: 'flame', gnarl: [0.015, 0.12, 0.2], tropism: [0.02, -0.03, -0.06],
    radiusRatio: [0.45, 0.5, 0.5], taper: 0.85,
    leaf: { style: 'oval', size: 0.62, perTwig: 8, colour: '#6f8f2e', bark: '#e6e2d8', barkPattern: 0.5 }
  },
  willow: {
    title: 'Weeping willow', trunk: 0.3, radius: 0.034, monopodial: false, levels: 3,
    children: [6, 6, 9], childStart: [0.7, 0.2, 0.1], angle: [42, 38, 30], angleVar: 12,
    length: [0.45, 0.36, 0.42], shape: 'spread', gnarl: [0.05, 0.12, 0.05], tropism: [0.01, -0.035, -0.22],
    radiusRatio: [0.55, 0.45, 0.35], taper: 0.8,
    leaf: { style: 'narrow', size: 0.8, perTwig: 14, colour: '#8a9a3a', bark: '#5b4f41', barkPattern: 1, aspect: 1.6 }
  },
  cherry: {
    title: 'Flowering cherry', trunk: 0.32, radius: 0.028, monopodial: false, levels: 3,
    children: [6, 5, 6], childStart: [0.78, 0.2, 0.2], angle: [48, 42, 40], angleVar: 12,
    length: [0.5, 0.3, 0.13], shape: 'spread', gnarl: [0.05, 0.2, 0.25], tropism: [0.02, 0.01, 0.0],
    radiusRatio: [0.55, 0.5, 0.5], taper: 0.75,
    leaf: { style: 'blossom', size: 0.75, perTwig: 10, colour: '#f2b8cc', bark: '#4a2f2a', barkPattern: 2 }
  },
  lime: {
    title: 'Common lime', trunk: 0.34, radius: 0.028, monopodial: false, levels: 3,
    children: [11, 6, 6], childStart: [0.45, 0.18, 0.2], angle: [38, 45, 42], angleVar: 10,
    length: [0.48, 0.27, 0.1], shape: 'ellipsoid', gnarl: [0.02, 0.14, 0.2], tropism: [0.025, 0.0, -0.01],
    radiusRatio: [0.5, 0.5, 0.5], taper: 0.8,
    leaf: { style: 'heart', size: 0.95, perTwig: 9, colour: '#4f7a26', bark: '#5f5a52', barkPattern: 1 }
  },
  pine: {
    title: 'Scots pine', trunk: 0.96, radius: 0.022, monopodial: true, levels: 2,
    children: [16, 6], childStart: [0.55, 0.15], angle: [72, 40], angleVar: 12,
    length: [0.24, 0.12], shape: 'umbrella', gnarl: [0.02, 0.2], tropism: [-0.025, 0.04],
    radiusRatio: [0.4, 0.5], taper: 0.85,
    leaf: { style: 'needles', size: 1.0, perTwig: 8, colour: '#2f4a2c', bark: '#8a5236', barkPattern: 1 }
  }
};

// ---------------------------------------------------------------- small vector helpers
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
/** Rotate v about unit axis k by angle a (Rodrigues). */
function rotate(v, k, a) {
  const c = Math.cos(a), s = Math.sin(a);
  return add(add(mul(v, c), mul(cross(k, v), s)), mul(k, dot(k, v) * (1 - c)));
}
const perpendicular = (d) => norm(Math.abs(d[1]) < 0.9 ? cross(d, [0, 1, 0]) : cross(d, [1, 0, 0]));

export function rng(seed) {
  let a = (seed * 2654435761) >>> 0 || 1;
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const SHAPES = {
  conical: (u) => 1 - 0.85 * u,
  spherical: (u) => 0.3 + 0.7 * Math.sin(Math.PI * u),
  spread: (u) => 1 - 0.35 * u,
  flame: (u) => Math.pow(Math.sin(Math.PI * Math.min(1, u * 0.9 + 0.1)), 0.7) * (1 - 0.45 * u),
  ellipsoid: (u) => 0.45 + 0.55 * Math.sin(Math.PI * u),
  umbrella: (u) => 0.55 + 0.45 * Math.sin(Math.PI * Math.min(1, u * 0.8 + 0.15))
};

class Geo {
  constructor() { this.p = []; this.n = []; this.uv = []; this.c = []; this.i = []; }
  vert(p, n, uv, c) { this.p.push(p[0], p[1], p[2]); this.n.push(n[0], n[1], n[2]); this.uv.push(uv[0], uv[1]); this.c.push(c[0], c[1], c[2], c[3]); return this.p.length / 3 - 1; }
}

// ---------------------------------------------------------------- the generator
// opts.leaves: how leafy, 1 as the species is (the castle's courtyard pine fuller, Dave 9 Dec: "add more
// leaves to the tree in the courtyard"): more cards per twig, a little larger and spread a little wider
export function buildTree(speciesName, height, seed, opts = {}) {
  const leafy = opts.leaves ?? 1;
  const S = SPECIES[speciesName];
  if (!S) throw new Error(`unknown tree species ${speciesName}`);
  const R = rng(seed);
  const bark = new Geo(), leafCards = [];
  const barkCol = hexLinear(S.leaf.bark);
  const RADIAL = [10, 6, 4, 3];
  const SECTIONS = [14, 8, 5, 4];

  function tube(nodes, level) {
    const radial = RADIAL[level];
    let N = perpendicular(nodes[0].d);
    let s = 0;
    const rings = [];
    nodes.forEach((nd, idx) => {
      if (idx > 0) {
        s += Math.hypot(...sub(nd.p, nodes[idx - 1].p));
        // parallel transport of the frame along the curve
        const axis = cross(nodes[idx - 1].d, nd.d), l = Math.hypot(...axis);
        if (l > 1e-6) N = rotate(N, mul(axis, 1 / l), Math.asin(Math.min(1, l)));
      }
      const B = cross(nd.d, N);
      const ring = [];
      for (let k = 0; k <= radial; k++) {
        const a = (2 * Math.PI * k) / radial, dir = add(mul(N, Math.cos(a)), mul(B, Math.sin(a)));
        ring.push(bark.vert(add(nd.p, mul(dir, nd.r)), dir, [k / radial, s], [...barkCol, S.leaf.barkPattern]));
      }
      rings.push(ring);
    });
    for (let j = 0; j < rings.length - 1; j++) {
      for (let k = 0; k < radial; k++) {
        const a = rings[j][k], b = rings[j][k + 1], c = rings[j + 1][k + 1], d = rings[j + 1][k];
        bark.i.push(a, b, c, a, c, d);
      }
    }
  }

  function grow(level, start, dir, length, radius) {
    const sections = SECTIONS[level];
    const step = length / sections;
    const nodes = [];
    let p = start, d = dir;
    for (let i = 0; i <= sections; i++) {
      const t = i / sections;
      const r = Math.max(0.004, radius * (1 - S.taper * t) * (level === 0 && t < 0.08 ? 1.0 + (0.08 - t) * 6 : 1));   // root flare
      nodes.push({ p, d, r, t });
      if (i === sections) break;
      const g = S.gnarl[level];
      d = norm(add(d, [(R() - 0.5) * 2 * g, (R() - 0.5) * 2 * g + S.tropism[level] * step * 4, (R() - 0.5) * 2 * g]));
      p = add(p, mul(d, step));
    }
    tube(nodes, level);
    const at = (t) => {      // position, direction, radius at fraction t along the branch
      const f = t * sections, i = Math.min(sections - 1, Math.floor(f)), u = f - i;
      const a = nodes[i], b = nodes[i + 1];
      return { p: add(a.p, mul(sub(b.p, a.p), u)), d: norm(add(mul(a.d, 1 - u), mul(b.d, u))), r: a.r + (b.r - a.r) * u };
    };

    if (level < S.levels - 1) {
      const count = Math.max(1, Math.round(S.children[level] * (0.8 + 0.4 * R()) * (level === 0 ? 1 : Math.min(1.4, Math.sqrt(length / (S.length[level - 1] * height + 1e-6)) + 0.2))));
      let phi = R() * 2 * Math.PI;
      const c0 = S.childStart[level];
      for (let c = 0; c < count; c++) {
        const t = c0 + (1 - c0) * Math.min(0.98, (c + 0.3 + 0.4 * R()) / count);
        const here = at(t);
        phi += (137.5 + (R() - 0.5) * 30) * Math.PI / 180;
        const side = rotate(perpendicular(here.d), here.d, phi);
        const ang = (S.angle[level] + (R() - 0.5) * 2 * S.angleVar) * Math.PI / 180;
        let cd = rotate(here.d, norm(cross(here.d, side)), ang);
        const u = (t - c0) / (1 - c0 || 1);
        let len = S.length[level] * height * (0.8 + 0.4 * R());
        if (level === 0) len *= SHAPES[S.shape](u);
        else len *= 1 - 0.5 * t;
        // sympodial crowns: the last children at the trunk's top carry on upward
        if (level === 0 && !S.monopodial && c >= count - 2) cd = norm(add(cd, [0, 0.9, 0]));
        grow(level + 1, here.p, cd, len, here.r * S.radiusRatio[level] * (0.85 + 0.3 * R()));
      }
    }
    if (level === S.levels - 1 || (level === S.levels - 2 && length < 0.12 * height)) {
      const n = Math.max(2, Math.round(S.leaf.perTwig * leafy * Math.min(1.6, length / (S.length[S.levels - 1] * height + 1e-6))));
      const t0 = leafy > 1 ? 0.12 : 0.25, jit = 0.15 * Math.sqrt(leafy), grow = 1 + 0.15 * (leafy - 1);
      for (let k = 0; k < n; k++) {
        const t = t0 + (1 - t0) * (k + R()) / n;
        const here = at(Math.min(1, t));
        leafCards.push({ p: add(here.p, [(R() - 0.5) * jit, (R() - 0.5) * jit, (R() - 0.5) * jit]), d: here.d, size: S.leaf.size * grow * (0.75 + 0.5 * R()), spin: R() * Math.PI * 2, tilt: R() });
      }
    }
  }

  const trunkLen = S.trunk * height;
  grow(0, [0, -0.05, 0], norm([(R() - 0.5) * 0.06, 1, (R() - 0.5) * 0.06]), trunkLen + 0.05, S.radius * height);

  // ---- leaf cards with crown normals and inner darkening
  const leaves = new Geo();
  if (leafCards.length) {
    let cx = 0, cy = 0, cz = 0;
    for (const L of leafCards) { cx += L.p[0]; cy += L.p[1]; cz += L.p[2]; }
    const ctr = [cx / leafCards.length, cy / leafCards.length, cz / leafCards.length];
    let rmax = 0, ymin = Infinity, ymax = -Infinity;
    for (const L of leafCards) { rmax = Math.max(rmax, Math.hypot(...sub(L.p, ctr))); ymin = Math.min(ymin, L.p[1]); ymax = Math.max(ymax, L.p[1]); }
    const aspect = S.leaf.aspect || 1;
    for (const L of leafCards) {
      // card plane: roughly along the twig, spun about it, tilted toward the outside
      const out = norm(sub(L.p, ctr));
      let u = norm(add(mul(L.d, 0.6), mul(perpendicular(L.d), 0.4)));
      u = rotate(u, L.d, L.spin);
      let v = norm(cross(out, u)); if (!isFinite(v[0])) v = perpendicular(u);
      // hanging twigs (willow): cards hang down
      if (S.tropism[S.levels - 1] < -0.1) { u = norm(add(mul(L.d, 0.3), [0, -1, 0])); v = norm(cross(out, u)); }
      const hu = mul(u, L.size * aspect * 0.5), hv = mul(v, L.size * 0.5);
      const depth = Math.hypot(...sub(L.p, ctr)) / (rmax || 1);
      const ao = (0.45 + 0.55 * Math.pow(depth, 0.8)) * (0.7 + 0.3 * (L.p[1] - ymin) / ((ymax - ymin) || 1));
      const n = norm(add(mul(out, 0.8), mul(norm(cross(hu, hv)), 0.2 * (L.tilt - 0.5))));
      const col = [ao, ao, ao, 1];
      const a = leaves.vert(sub(sub(L.p, hu), hv), n, [0, 1], col), b = leaves.vert(add(sub(L.p, hv), hu), n, [1, 1], col);
      const c = leaves.vert(add(add(L.p, hu), hv), n, [1, 0], col), d = leaves.vert(add(sub(L.p, hu), hv), n, [0, 0], col);
      leaves.i.push(a, b, c, a, c, d);
    }
  }
  return { bark, leaves, cards: leafCards.length };
}

function hexLinear(h) {
  return [1, 3, 5].map((i) => { const c = parseInt(h.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
}

// ---------------------------------------------------------------- leaf textures (Canvas 2D)
/** A 256 × 256 (or 256 × 384 for tall cards) RGBA canvas: a twig with leaves on a clear ground. */
export function leafTexture(speciesName, seed = 1) {
  const S = SPECIES[speciesName], L = S.leaf, R = rng(seed * 31 + 7);
  const W = 256, H = Math.round(256 * (L.aspect || 1));
  const cv = new OffscreenCanvas(W, H), g = cv.getContext('2d');
  g.clearRect(0, 0, W, H);
  const base = parseHex(L.colour);
  const tint = (k, v = 0.18) => { const f = 1 + (R() - 0.5) * 2 * v; return `rgb(${base.map((x) => Math.round(Math.min(255, x * f * k))).join(',')})`; };
  // twig: from the bottom centre toward the top (the card's u axis runs along the twig)
  g.strokeStyle = '#4a3a2a'; g.lineWidth = 3; g.lineCap = 'round';
  g.beginPath(); g.moveTo(W * 0.5, H * 0.98); g.quadraticCurveTo(W * 0.45, H * 0.5, W * 0.52, H * 0.08); g.stroke();
  const along = (t) => [W * (0.5 - 0.05 * Math.sin(Math.PI * t) + 0.02 * t), H * (0.98 - 0.9 * t)];
  const leafPath = (style, len, wid) => {
    const p = new Path2D();
    if (style === 'lobed') {
      p.moveTo(0, 0);
      for (let i = 0; i <= 20; i++) { const t = i / 20, w = wid * Math.sin(Math.PI * t) * (0.75 + 0.25 * Math.cos(t * Math.PI * 9)); p.lineTo(t * len, -w); }
      for (let i = 20; i >= 0; i--) { const t = i / 20, w = wid * Math.sin(Math.PI * t) * (0.75 + 0.25 * Math.cos(t * Math.PI * 9 + 0.6)); p.lineTo(t * len, w); }
    } else if (style === 'heart') {
      p.moveTo(0, 0);
      p.bezierCurveTo(len * 0.05, -wid * 1.3, len * 0.7, -wid * 1.0, len, 0);
      p.bezierCurveTo(len * 0.7, wid * 1.0, len * 0.05, wid * 1.3, 0, 0);
    } else {   // oval, narrow
      p.moveTo(0, 0);
      p.quadraticCurveTo(len * 0.45, -wid * 1.25, len, 0);
      p.quadraticCurveTo(len * 0.45, wid * 1.25, 0, 0);
    }
    p.closePath();
    return p;
  };
  const drawLeaf = (x, y, ang, len, wid, style, fill = null) => {
    g.save(); g.translate(x, y); g.rotate(ang);
    g.fillStyle = fill || tint(1); g.fill(leafPath(style, len, wid));
    g.strokeStyle = 'rgba(0,0,0,0.25)'; g.lineWidth = 1; g.beginPath(); g.moveTo(0, 0); g.lineTo(len * 0.9, 0); g.stroke();
    g.restore();
  };
  if (L.style === 'needles') {
    for (let k = 0; k < 22; k++) {
      const [x0, y0] = along(0.1 + 0.9 * R()), x = x0 + (R() - 0.5) * 80, y = y0;
      for (let j = 0; j < 9; j++) {
        const a = -Math.PI / 2 + (R() - 0.5) * 2.6, len = 30 + 30 * R();
        g.strokeStyle = tint(1, 0.25); g.lineWidth = 2.2;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len); g.stroke();
      }
    }
  } else if (L.style === 'blossom') {
    // a few young leaves, then clusters of five-petalled flowers
    // young cherry leaves are bronze-green
    for (let k = 0; k < 5; k++) { const [x, y] = along(R()); drawLeaf(x, y, -Math.PI / 2 + (R() - 0.5) * 2.4, 40, 14, 'oval', `rgb(${90 + 20 * R() | 0},${100 + 20 * R() | 0},50)`); }
    for (let k = 0; k < 40; k++) {
      const [x0, y0] = along(0.1 + 0.9 * R()), x = x0 + (R() - 0.5) * 90, y = y0 + (R() - 0.5) * 50, r = 9 + 6 * R();
      g.fillStyle = tint(R() < 0.3 ? 1.06 : 0.97, 0.06);
      for (let p = 0; p < 5; p++) { const a = p * 2 * Math.PI / 5 + R(); g.beginPath(); g.ellipse(x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6, r * 0.55, r * 0.4, a, 0, 2 * Math.PI); g.fill(); }
      g.fillStyle = '#c98a3a'; g.beginPath(); g.arc(x, y, 2, 0, 2 * Math.PI); g.fill();
    }
  } else {
    const n = L.style === 'narrow' ? 26 : L.style === 'oval' ? 20 : 15;
    for (let k = 0; k < n; k++) {
      const t = 0.05 + 0.92 * (k + R() * 0.5) / n, [x0, y0] = along(t), x = x0 + (R() - 0.5) * 70, y = y0 + (R() - 0.5) * 30;
      const sideA = (k % 2 ? 1 : -1) * (0.6 + 0.5 * R());
      const a = -Math.PI / 2 + sideA;
      if (L.style === 'narrow') drawLeaf(x, y, -Math.PI / 2 + sideA * 0.35, 70 + 30 * R(), 7, 'oval');
      else if (L.style === 'oval') drawLeaf(x, y, a, 38 + 14 * R(), 15, 'oval');
      else drawLeaf(x, y, a, 62 + 18 * R(), L.style === 'heart' ? 22 : 24, L.style);
    }
  }
  return cv;
}

function parseHex(h) { return [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); }
