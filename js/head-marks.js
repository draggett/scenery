// Marks on a figure's head texture, painted by hand in the face tool (face-tool.html, stage 2; Dave, 21 Dec: "I could help you
// with identifying skin from hair, etc."): what each part of it is, where the code alone guesses wrong (sideburns, stubble).
// Used when a captured face is painted on (js/face-bake3.js). Kept per figure, its bald version apart: this browser's own
// first, else those in data/head-marks/ for everybody. notes/face-tool.md.

import { isFixes } from './face-fixes.js';

/** Each mark: its number in the map, name, colour and what it does. */
export const MARKS = [
  { id: 1, name: 'skin', colour: [70, 200, 120], does: 'skin as it is: kept, and given your skin tone' },
  { id: 2, name: 'hair to remove', colour: [180, 110, 255], does: 'painted brows, beard, stubble or sideburns: turned to skin' },
  { id: 3, name: 'hair to keep', colour: [225, 150, 60], does: 'the figure’s hair: your photos do not cover it' },
  { id: 4, name: 'lips', colour: [240, 90, 120], does: 'lips: never taken for a beard' }
];

/** A map (Uint8Array, 0: unmarked) as runs [mark, length, …], small enough to keep; and back. */
export function pack(map) { const r = []; for (let i = 0, n; i < map.length; i += n) { n = 1; while (i + n < map.length && map[i + n] === map[i]) n++; r.push(map[i], n); } return r; }
export function unpack(m) {
  const map = new Uint8Array(m.w * m.h); let i = 0;
  for (let k = 0; k < m.runs.length; k += 2) { map.fill(m.runs[k], i, i + m.runs[k + 1]); i += m.runs[k + 1]; }
  if (i !== map.length) throw new Error('the marks do not fill the texture');
  return map;
}
/** Whether this is a file of marks (one opened from disk, or kept). */
export const isMarks = (m) => !!(m && m.w > 0 && m.h > 0 && m.w * m.h <= 4096 * 4096 && Array.isArray(m.runs) && m.runs.length % 2 === 0 && m.runs.every((v, i) => Number.isInteger(v) && (i % 2 ? v > 0 : v >= 0 && v <= MARKS.length)) && (m.fix === undefined || isFixes(m.fix, 2)));

/** The name a figure's marks go by. */
export const marksKey = (av) => (av.headFrom ?? av.body) + (av.bald ? '-bald' : '');
const OWN = 'scenery.marks.';
export function ownMarks(key) { try { const m = JSON.parse(localStorage.getItem(OWN + key) || 'null'); return isMarks(m) ? m : null; } catch { return null; } }
/** Keep them in this browser (null: none); false if it has no room. */
export function keepOwn(key, m) { try { if (m) localStorage.setItem(OWN + key, JSON.stringify(m)); else localStorage.removeItem(OWN + key); return true; } catch { return false; } }
let index = null; const shared = new Map();
/** Everybody's marks for a figure, or null (data/head-marks/index.json lists which have any). */
export async function sharedMarks(key) {
  index ??= fetch('data/head-marks/index.json', { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : [])).catch(() => []);
  if (!(await index).includes(key)) return null;
  if (!shared.has(key)) shared.set(key, fetch(`data/head-marks/${key}.json`, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).then((m) => (isMarks(m) ? m : null)).catch(() => null));
  return shared.get(key);
}
export const forgetShared = () => { index = null; shared.clear(); };
/** The marks to use on this avatar, or null. */
export const marksFor = async (av) => ownMarks(marksKey(av)) || sharedMarks(marksKey(av));
/** A short text that changes with them (for keys of kept work). */
export function marksHash(m) { if (!m) return ''; let h = 0x811c9dc5; for (const v of m.runs) { h ^= v; h = Math.imul(h, 0x01000193); } for (const c of m.fix?.length ? JSON.stringify(m.fix) : '') { h ^= c.charCodeAt(0); h = Math.imul(h, 0x01000193); } return `m${m.w}x${m.h}.${(h >>> 0).toString(16)}`; }

/**
 * The marks put to use. base: the head texture (ImageData, alpha: how much each texel is skin) with its brows and beard
 * already erased as the code sees them, changed in place; before: the same not erased. -> a mask of the hair to keep (1), or null.
 */
export function applyMarks(base, before, marks) {
  const { width: W, height: H, data: d } = base, b = before.data, src = unpack(marks), N = W * H;
  let map = src;
  if (marks.w !== W || marks.h !== H) { map = new Uint8Array(N); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) map[y * W + x] = src[(y * marks.h / H | 0) * marks.w + (x * marks.w / W | 0)]; }
  let x0 = W, y0 = H, x1 = -1, y1 = -1, keep = null, some = false;
  for (let i = 0; i < N; i++) {
    const m = map[i], o = 4 * i; if (!m) continue;
    if (m === 1 || m === 4) { for (let c = 0; c < 3; c++) d[o + c] = b[o + c]; d[o + 3] = m === 1 ? 255 : b[o + 3]; }
    else if (m === 3) { for (let c = 0; c < 3; c++) d[o + c] = b[o + c]; d[o + 3] = b[o + 3]; (keep ??= new Uint8Array(N))[i] = 1; }
    else { some = true; const x = i % W, y = i / W | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  if (!some) return keep;
  // hair to remove: the colour of the skin round it, spread in from its edge a little at a time (each pass wider, so that a
  // broad patch is filled too); the edge itself eased over a few texels
  const pad = Math.round(W / 12); x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(W - 1, x1 + pad); y1 = Math.min(H - 1, y1 + pad);
  const w = x1 - x0 + 1, h = y1 - y0 + 1, n = w * h, at = (i) => 4 * ((y0 + (i / w | 0)) * W + x0 + i % w);
  const box = (f, R) => {
    const t = new Float32Array(n);
    for (let pass = 0; pass < 2; pass++) {
      for (let y = 0; y < h; y++) { let a = 0; for (let x = -R; x < w; x++) { if (x + R < w) a += f[y * w + x + R]; if (x - R - 1 >= 0) a -= f[y * w + x - R - 1]; if (x >= 0) t[y * w + x] = a; } }
      for (let x = 0; x < w; x++) { let a = 0; for (let y = -R; y < h; y++) { if (y + R < h) a += t[(y + R) * w + x]; if (y - R - 1 >= 0) a -= t[(y - R - 1) * w + x]; if (y >= 0) f[y * w + x] = a; } }
    }
    return f;
  };
  // (what to spread: plain skin only, and no darker than the skin's usual, so that hair just past the mark does not run in)
  const lum = (o) => 0.3 * d[o] + 0.59 * d[o + 1] + 0.11 * d[o + 2], ls = [];
  for (let i = 0; i < n; i += 3) { const o = at(i); if (d[o + 3] >= 220 && !map[o >> 2]) ls.push(lum(o)); }
  const med = ls.length ? ls.sort((p, q) => p - q)[ls.length >> 1] : 0, fill = new Float32Array(3 * n), got = new Uint8Array(n);
  for (const R of [W / 170, W / 85, W / 42, W / 20].map((r) => Math.max(1, Math.round(r)))) {
    const F = [0, 1, 2, 3].map(() => new Float32Array(n));
    for (let i = 0; i < n; i++) { const o = at(i), m = map[o >> 2]; if (m > 1 || d[o + 3] < 220 || lum(o) < 0.86 * med) continue; for (let c = 0; c < 3; c++) F[c][i] = d[o + c]; F[3][i] = 1; }
    F.forEach((f) => box(f, R));
    const least = 0.04 * (2 * R + 1) ** 4;
    for (let i = 0; i < n; i++) if (!got[i] && F[3][i] > least) { got[i] = 1; for (let c = 0; c < 3; c++) fill[3 * i + c] = F[c][i] / F[3][i]; }
  }
  // (deeper in than any reached: the skin's mean there)
  const mean = [0, 0, 0]; let k = 0; for (let i = 0; i < n; i += 3) { const o = at(i); if (d[o + 3] >= 220 && !map[o >> 2] && lum(o) >= 0.86 * med) { for (let c = 0; c < 3; c++) mean[c] += d[o + c]; k++; } }
  const F = [0, 1, 2].map(() => new Float32Array(n)); for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) F[c][i] = got[i] ? fill[3 * i + c] : k ? mean[c] / k : d[at(i) + c];
  const R = Math.max(1, Math.round(W / 250)), q = (2 * R + 1) ** 4; F.forEach((f) => box(f, 2 * R)); const qf = (4 * R + 1) ** 4;
  const soft = new Float32Array(n); for (let i = 0; i < n; i++) if (map[at(i) >> 2] === 2) soft[i] = 1; box(soft, R);
  for (let i = 0; i < n; i++) {
    const o = at(i), m = map[o >> 2]; if (m && m !== 2) continue;
    const t = m === 2 ? 1 : Math.min(1, soft[i] / q) * (d[o + 3] > 0 ? 1 : 0); if (t <= 0.01) continue;
    const x = i % w, y = i / w | 0; if (x < 4 * R || y < 4 * R || x >= w - 4 * R || y >= h - 4 * R) { if (m !== 2) continue; }
    for (let c = 0; c < 3; c++) { const v = x < 4 * R || y < 4 * R || x >= w - 4 * R || y >= h - 4 * R ? (got[i] ? fill[3 * i + c] : k ? mean[c] / k : d[o + c]) : F[c][i] / qf; d[o + c] = d[o + c] * (1 - t) + v * t; }
    d[o + 3] = d[o + 3] * (1 - t) + 255 * t;
  }
  return keep;
}
