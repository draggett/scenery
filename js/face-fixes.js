// Bad colouring put right by hand (the face tool; Dave, 21 Dec: "I could perhaps mark the bad colouration, and allow you to
// replace that using a mark for good colouration, so you don't make a mistake"). A patch: the brush's dabs, and the place whose
// colour it takes. What came with the photos (a shadow beside the nose) is kept with the capture, as places on the face
// itself in the capture's 3D frame (metres), so that it is right on every figure; what is the figure's own paint (sideburns) is kept
// with the figure's marks (js/head-marks.js, fix), as places in its texture (0-1). notes/face-tool.md.
//   { at: [x, y, z, r, ...], good: [x, y, z] }   with a capture;   { at: [u, v, r, ...], good: [u, v] }   with a figure

/** Whether this is a list of patches in n coordinates (2: a texture's, 3: a face's). */
export const isFixes = (l, n) => Array.isArray(l) && l.length <= 60 && l.every((f) => f && Array.isArray(f.at) && f.at.length > 0 && f.at.length <= 4000 && f.at.length % (n + 1) === 0 && Array.isArray(f.good) && f.good.length === n && [...f.at, ...f.good].every((v) => Number.isFinite(v) && Math.abs(v) < 10));

const OWN = 'scenery.fixes.';
/** A capture's name: a number from its front picture. */
export function captureId(views) { const d = views[0].pixels.data; let h = 0x811c9dc5 ^ d.length; for (let i = 0; i < d.length; i += 997) { h ^= d[i]; h = Math.imul(h, 0x01000193); } return (h >>> 0).toString(16); }
/** The patches of a capture: those it came with, else this browser's. */
export function fixesFor(views) {
  if (views.fixes) return views.fixes;
  try { const l = JSON.parse(localStorage.getItem(OWN + captureId(views)) || 'null'); return isFixes(l, 3) ? l : []; } catch { return []; }
}
/** Keep a capture's patches in this browser; false if it has no room. (Those of captures no longer kept here go when there are many.) */
export function keepFixes(views, list) {
  const id = OWN + captureId(views);
  try {
    localStorage.removeItem(id); const old = Object.keys(localStorage).filter((k) => k.startsWith(OWN)); if (list.length) { while (old.length > 7) localStorage.removeItem(old.shift()); localStorage.setItem(id, JSON.stringify(list)); }
    return true;
  } catch { return false; }
}

const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }, LIN = new Float32Array(256).map((_, i) => lin(i));
const enc = (c) => 255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * Math.max(0, c) ** (1 / 2.4) - 0.055);

/**
 * The patches put to use, on a painted head texture (image, changed in place; its parts, js/face-bake3.js retintFace, too, so that
 * another skin tone keeps them). tn: the skin tint; figure, capture: the two lists; pos: the capture's place of each texel (3
 * numbers each, NaN: none); leave(i): texels not to touch (cloth). The patch takes the good place's colour as seen, with a little of its own grain, and
 * fades out just past the brush's edge.
 */
export function applyFixes(image, parts, tn, figure, capture, pos, leave = null) {
  const { width: W, height: H, data: d } = image, N = W * H, T = (o, c) => 1 + (tn[c] - 1) * d[o + 3] / 255, at = new Map(); let mapped = false;
  const FADE = 1.35, ease = (q) => { const t = Math.max(0, Math.min(1, (FADE - q) / 0.6)); return t * t * (3 - 2 * t); };
  const one = (weights, goods) => {                          // weights: Map texel -> 0-1; goods: texels
    if (!weights.size || goods.length < 4) return;
    const G = [0, 0, 0]; for (const i of goods) for (let c = 0; c < 3; c++) G[c] += LIN[d[4 * i + c]] * T(4 * i, c) / goods.length;
    // (the grain: brightness against the few texels round it, a twenty-fifth either way at most: hairs left no streaks)
    const L = (i) => { const o = 4 * i; return 0.2126 * LIN[d[o]] * T(o, 0) + 0.7152 * LIN[d[o + 1]] * T(o, 1) + 0.0722 * LIN[d[o + 2]] * T(o, 2); }, R = Math.max(2, Math.round(W / 250)), set = [];
    for (const [i, w] of weights) {
      let s = 0, n = 0; const x = i % W, y = (i / W) | 0;
      for (let q = Math.max(0, y - R); q <= Math.min(H - 1, y + R); q++) for (let p = Math.max(0, x - R); p <= Math.min(W - 1, x + R); p++) { s += L(q * W + p); n++; }
      set.push([i, w, Math.max(0.96, Math.min(1.04, (L(i) / Math.max(1e-6, s / n)) ** 0.4))]);
    }
    if (parts && !mapped) { parts.idx.forEach((o, j) => at.set(o >> 2, j)); mapped = true; }
    for (const [i, w, g] of set) {
      const o = 4 * i, see = [0, 1, 2].map((c) => LIN[d[o + c]] * T(o, c) * (1 - w) + G[c] * g * w), a = d[o + 3] = Math.round(d[o + 3] * (1 - w) + 255 * w), j = at.get(i);
      for (let c = 0; c < 3; c++) d[o + c] = Math.min(255, Math.round(enc(see[c] / (1 + (tn[c] - 1) * a / 255))));
      if (j !== undefined) { parts.A[j] = a; for (let c = 0; c < 3; c++) { parts.B[3 * j + c] = 0; parts.Q[3 * j + c] = see[c]; } }
    }
  };
  for (const f of figure || []) {
    const ws = new Map(), near = (u, v, r, put, far = 1) => { const X = u * W, Y = v * H, q = r * W, m = far * q; for (let y = Math.max(0, Math.floor(Y - m)); y <= Math.min(H - 1, Math.ceil(Y + m)); y++) for (let x = Math.max(0, Math.floor(X - m)); x <= Math.min(W - 1, Math.ceil(X + m)); x++) { const e = Math.hypot(x + 0.5 - X, y + 0.5 - Y) / q; if (e < far && !leave?.(y * W + x)) put(y * W + x, e); } };
    for (let k = 0; k < f.at.length; k += 3) near(f.at[k], f.at[k + 1], f.at[k + 2], (i, e) => { const w = ease(e); if (w > (ws.get(i) || 0)) ws.set(i, w); }, FADE);
    const good = []; near(f.good[0], f.good[1], 0.008, (i) => good.push(i)); one(ws, good);
  }
  if (!capture?.length || !pos) return;
  for (const f of capture) {
    const lo = [9, 9, 9], hi = [-9, -9, -9], ws = new Map(), good = [], RG = 0.003;
    for (let k = 0; k < f.at.length; k += 4) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], f.at[k + c] - FADE * f.at[k + 3]); hi[c] = Math.max(hi[c], f.at[k + c] + FADE * f.at[k + 3]); }
    for (let i = 0; i < N; i++) {
      const x = pos[3 * i]; if (!(x === x) || leave?.(i)) continue; const y = pos[3 * i + 1], z = pos[3 * i + 2];
      if ((x - f.good[0]) ** 2 + (y - f.good[1]) ** 2 + (z - f.good[2]) ** 2 < RG * RG) good.push(i);
      if (x < lo[0] || x > hi[0] || y < lo[1] || y > hi[1] || z < lo[2] || z > hi[2]) continue;
      let best = FADE; for (let k = 0; k < f.at.length; k += 4) { const e = Math.hypot(x - f.at[k], y - f.at[k + 1], z - f.at[k + 2]) / f.at[k + 3]; if (e < best) best = e; }
      if (best < FADE) ws.set(i, ease(best));
    }
    one(ws, good);
  }
}
