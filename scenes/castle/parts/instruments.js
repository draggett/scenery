/**
 * The minstrels' instruments (Dave, 26 Dec: "I've added the lute, fiddle and bow"): the lute and the fiddle built on the outlines of Dave's pictures and
 * painted by them (py/instruments.py: data/instruments/NAME.jpg, the front view beside the back view); the bow shaped after its picture; the recorder,
 * the drum and its stick turned, without a picture.
 *
 * Each in its own frame, in metres: y along it (the lute, fiddle and bow from the foot up to the pegs or the point, the recorder from its foot to its
 * mouthpiece), its front toward +z, x to the right of whoever looks at its front. The drum stands on y = 0, its stick's bead at the top.
 *   instrumentMesh(name) -> Mesh (js/activities/props.js);  instrumentImage(name) -> its picture, once loaded, or null;  LUTE, FIDDLE: where things are on them
 */
import { Mesh, hex } from '../../../js/activities/props.js';

const sub = (a, b) => a.map((v, i) => v - b[i]), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], norm = (a) => { const l = Math.hypot(...a) || 1; return a.map((x) => x / l); };
const lerpAt = (T, y) => { let i = 0; while (i < T.length - 2 && y > T[i + 1][0]) i++; const [a, b] = [T[i], T[i + 1]], u = Math.max(0, Math.min(1, (y - a[0]) / (b[0] - a[0]))); return a[1] + (b[1] - a[1]) * u; };
const WHITE = [1, 1, 1];

/** len: its length (m); bridge, nut: heights up it (m); courses: x of each course of strings at the bridge and at the nut, the highest first; z: the strings over the front. */
export const LUTE = { len: 0.72, joint: 0.588 * 0.72, bridge: 0.1 * 0.72, nut: 0.897 * 0.72, courses: [[0.036, 0.021], [0.012, 0.007], [-0.012, -0.007], [-0.036, -0.021]], z: 0.007 };
export const FIDDLE = { len: 0.62, joint: 0.588 * 0.62, bridge: 0.272 * 0.62, nut: 0.81 * 0.62, courses: [[0.018, 0.011], [0.006, 0.004], [-0.006, -0.004], [-0.018, -0.011]], z: 0.03 };
// half widths up the body, in the instrument's own length (py/instruments.py prints them)
const LUTE_BODY = [[0, 0.03], [0.0125, 0.0844], [0.033, 0.1388], [0.0536, 0.166], [0.0742, 0.182], [0.0947, 0.195], [0.1153, 0.2027], [0.1564, 0.213], [0.1975, 0.2158], [0.2386, 0.2158], [0.2797, 0.2115], [0.3209, 0.2056], [0.362, 0.1953], [0.4031, 0.1828], [0.4442, 0.166], [0.4853, 0.1439], [0.5264, 0.1168], [0.5469, 0.0992], [0.5675, 0.08], [0.588, 0.053]];
const FIDDLE_BODY = [[0, 0.02], [0.0125, 0.06], [0.033, 0.0977], [0.0536, 0.1256], [0.0742, 0.1432], [0.0947, 0.1557], [0.1153, 0.163], [0.1564, 0.1696], [0.1975, 0.1645], [0.2386, 0.1498], [0.2797, 0.1337], [0.3209, 0.1256], [0.362, 0.127], [0.4031, 0.1366], [0.4442, 0.1476], [0.4853, 0.1483], [0.5264, 0.1351], [0.547, 0.1234], [0.5675, 0.1043], [0.588, 0.07], [0.594, 0.03]];

/** A grid of points (rows x columns) as a smooth surface, its front the side its normals n point to (out: a point's rough way out). */
function sheet(m, G, out, uv, col = WHITE) {
  const R = G.length, C = G[0].length, base = m.p.length / 3;
  for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
    const n = cross(sub(G[Math.min(R - 1, r + 1)][c], G[Math.max(0, r - 1)][c]), sub(G[r][Math.min(C - 1, c + 1)], G[r][Math.max(0, c - 1)])), o = out(G[r][c], r, c), k = norm(Math.hypot(...n) < 1e-12 ? o : n), s = k[0] * o[0] + k[1] * o[1] + k[2] * o[2] < 0 ? -1 : 1;
    m.p.push(...G[r][c]); m.n.push(k[0] * s, k[1] * s, k[2] * s); m.uv.push(...uv(G[r][c], r, c)); m.c.push(...(Array.isArray(col) ? col : col(r, c)), 1);
  }
  for (let r = 0; r < R - 1; r++) for (let c = 0; c < C - 1; c++) {
    const a = base + r * C + c, q = [a, a + 1, a + C + 1, a + C], P = (i) => m.p.slice(i * 3, i * 3 + 3), n = cross(sub(P(q[2]), P(q[0])), sub(P(q[3]), P(q[1]))), o = m.n.slice(a * 3, a * 3 + 3);
    if (n[0] * o[0] + n[1] * o[1] + n[2] * o[2] < 0) q.reverse();
    m.i.push(q[0], q[1], q[2], q[0], q[2], q[3]);
  }
}
/** A turned piece from a to b: radii at shares of the way, [[u, r], ...]. */
function turned(m, a, b, prof, col, uv = () => [0, 0], sides = 10) {
  const d = sub(b, a), y = norm(d), x = norm(cross(y, Math.abs(y[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0])), z = cross(x, y);
  const G = prof.map(([u, r]) => Array.from({ length: sides + 1 }, (_, k) => { const t = 2 * Math.PI * k / sides; return a.map((v, i) => v + d[i] * u + r * (Math.cos(t) * x[i] + Math.sin(t) * z[i])); }));
  sheet(m, G, (p, r, c) => { const t = 2 * Math.PI * c / sides, e = r === 0 ? -0.3 : r === prof.length - 1 ? 0.3 : 0; return x.map((v, i) => Math.cos(t) * v + Math.sin(t) * z[i] + e * y[i]); }, uv, col);
}
const N = 9;
const across = (h) => Array.from({ length: N }, (_, k) => h * (2 * k / (N - 1) - 1));

/** What both have: places in the picture, and a slab with its front, back and sides. */
function kit(L) {
  const m = new Mesh(), front = ([x, y]) => [(x / (L / 2) + 0.5) / 2, 1 - y / L], back = ([x, y]) => [0.5 + (0.5 - x / (L / 2)) / 2, 1 - y / L];
  const face = (T, y0, y1, z, dir, rows = 22, uv = dir > 0 ? front : back, arch = 0) => sheet(m, Array.from({ length: rows }, (_, r) => { const y = y0 + (y1 - y0) * r / (rows - 1), h = lerpAt(T, y / L) * L; return across(h).map((x) => [x, y, z + dir * arch * (1 - (x / (h || 1)) ** 2) * Math.sin(Math.PI * r / (rows - 1)) ** 0.5]); }), () => [0, 0, dir], uv);
  const edge = (T, y0, y1, z0, z1, rows = 22, uv = back) => { for (const s of [-1, 1]) sheet(m, Array.from({ length: rows }, (_, r) => { const y = y0 + (y1 - y0) * r / (rows - 1), h = lerpAt(T, y / L) * L; return [[s * h, y, z0], [s * h, y, z1]]; }), () => [s, 0, 0], (p) => uv([p[0] * 0.95, p[1]])); };
  const slab = (T, y0, y1, z0, z1, uv, rows = 2) => { face(T, y0, y1, z1, 1, rows, uv); edge(T, y0, y1, z0, z1, rows, uv); };
  return { m, front, back, face, edge, slab };
}

function lute() {
  const L = LUTE.len, { m, front, back, face, slab } = kit(L), J = LUTE.joint, NUT = 0.9 * L;
  face(LUTE_BODY, 0, J, 0, 1);
  // the bowl: half an oval at each height, a little flattened behind
  const D = 13, R = 24;
  sheet(m, Array.from({ length: R }, (_, r) => { const y = J * (r / (R - 1)), h = lerpAt(LUTE_BODY, y / L) * L, d = Math.min(h * 0.96, 0.146); return Array.from({ length: D }, (_, k) => { const t = Math.PI * k / (D - 1); return [h * Math.cos(t), y, -d * Math.sin(t)]; }); }),
    (p, r, c) => { const t = Math.PI * c / (D - 1); return [Math.cos(t), r < 3 ? -0.8 : 0, -Math.sin(t) - 0.01]; }, back);
  // the neck: flat in front, round behind
  const hw = [[0.5, 0.06], [0.588, 0.053], [0.9, 0.0435]]; face(hw, J - 0.004, NUT, 0.003, 1, 8);
  sheet(m, Array.from({ length: 8 }, (_, r) => { const y = J - 0.03 + (NUT - J + 0.03) * r / 7, h = lerpAt(hw, y / L) * L; return Array.from({ length: 9 }, (_, k) => { const t = Math.PI * k / 8; return [h * Math.cos(t), y, 0.003 - 0.026 * Math.sin(t)]; }); }), (p, r, c) => [Math.cos(Math.PI * c / 8), 0, -Math.sin(Math.PI * c / 8) - 0.01], back);
  // the peg box, bent back, with four pegs to a side
  const b = [0, 0.2, -0.98], wood = (x, y, z) => back([x * 0.5, 0.74 * L + ((y * 7 + z) % 0.05), 0]), at = (x, along, off) => [x, NUT + b[1] * along + b[2] * -off, 0.003 + b[2] * along + b[1] * off], PB = 0.155;
  const w0 = 0.031, w1 = 0.021, q = (a, bb, c, d) => m.quad(a, bb, c, d, [0.8, 0.72, 0.62], [a, bb, c, d].map((p) => wood(...p)));
  q(at(-w0, 0, 0), at(w0, 0, 0), at(w1, PB, 0), at(-w1, PB, 0)); q(at(w0, 0, -0.022), at(-w0, 0, -0.022), at(-w1, PB, -0.018), at(w1, PB, -0.018));
  q(at(w0, 0, 0), at(w0, 0, -0.022), at(w1, PB, -0.018), at(w1, PB, 0)); q(at(-w0, 0, -0.022), at(-w0, 0, 0), at(-w1, PB, 0), at(-w1, PB, -0.018)); q(at(-w1, PB, 0), at(w1, PB, 0), at(w1, PB, -0.018), at(-w1, PB, -0.018));
  for (let k = 0; k < 4; k++) for (const s of [-1, 1]) { const y = 0.022 + k * 0.034 + (s > 0 ? 0.014 : 0), w = w0 + (w1 - w0) * y / PB; turned(m, at(s * (w - 0.004), y, -0.01), at(s * (w + 0.042), y, -0.01), [[0, 0.0045], [0.45, 0.004], [0.6, 0.004], [0.72, 0.011], [0.92, 0.011], [1, 0.005]], [0.62, 0.42, 0.3], () => wood(0, 0.2, 0), 7); }
  // the bridge, and the nut
  slab([[0.09, 0.108], [0.11, 0.104]], 0.093 * L, 0.107 * L, 0, 0.009, front); m.quad([-0.032, NUT - 0.004, 0.0075], [0.032, NUT - 0.004, 0.0075], [0.032, NUT, 0.0075], [-0.032, NUT, 0.0075], hex('#e4d9bd'), [0, 1, 2, 3].map(() => front([0, 0.35 * L])));
  return m;
}

function fiddle() {
  const L = FIDDLE.len, { m, front, back, face, edge, slab } = kit(L), J = FIDDLE.joint, D = 0.044;
  face(FIDDLE_BODY, 0, 0.594 * L, 0, 1, 26, front, 0.006); face(FIDDLE_BODY, 0, 0.594 * L, -D, -1, 26, back, 0.006); edge(FIDDLE_BODY, 0, 0.594 * L, -D, 0, 26);
  const hw = [[0.42, 0.0365], [0.588, 0.034], [0.815, 0.028]]; slab(hw, 0.424 * L, 0.812 * L, 0, 0.014, front, 6);   // (the fingerboard)
  sheet(m, Array.from({ length: 6 }, (_, r) => { const y = J - 0.01 + (0.82 * L - J + 0.01) * r / 5, h = lerpAt(hw, y / L) * L * 0.95; return Array.from({ length: 9 }, (_, k) => { const t = Math.PI * k / 8; return [h * Math.cos(t), y, 0.004 - 0.026 * Math.sin(t)]; }); }), (p, r, c) => [Math.cos(Math.PI * c / 8), 0, -Math.sin(Math.PI * c / 8) - 0.01], back);
  const leaf = [[0.795, 0.029], [0.83, 0.043], [0.875, 0.05], [0.93, 0.045], [0.965, 0.031], [1, 0.003]]; slab(leaf, 0.795 * L, L, -0.014, 0.008, front, 9); face(leaf, 0.795 * L, L, -0.014, -1, 9);
  for (const y of [0.838, 0.885, 0.928]) for (const s of [-1, 1]) turned(m, [s * 0.024, y * L, -0.003], [s * 0.062, y * L, -0.003], [[0, 0.004], [0.45, 0.0035], [0.62, 0.0035], [0.74, 0.0095], [0.92, 0.0095], [1, 0.004]], [0.75, 0.62, 0.5], () => back([0, 0.7 * L]), 7);
  slab([[0.26, 0.047], [0.285, 0.044]], 0.268 * L, 0.277 * L, 0.004, 0.03, () => front([0.03, 0.2725 * L]));            // (the bridge)
  slab([[0.03, 0.014], [0.17, 0.034]], 0.035 * L, 0.168 * L, 0.012, 0.018, front);                                        // (the tailpiece)
  return m;
}

/** The bow, 55 cm: the hair flat at z = 0, facing +z, the stick curved away behind it. */
function bow() {
  const m = new Mesh(), L = 0.55, wood = hex('#c39a68'), n = 16, C = (u) => [0, u * L, -0.012 - 0.05 * Math.sin(Math.PI * Math.min(1, Math.max(0, u))) ** 0.85];
  sheet(m, Array.from({ length: n + 1 }, (_, r) => { const p = C(r / n), rad = 0.0042 + 0.0022 * Math.sin(Math.PI * r / n); return Array.from({ length: 8 }, (_, k) => { const t = 2 * Math.PI * k / 7; return [p[0] + rad * Math.cos(t), p[1], p[2] + rad * Math.sin(t)]; }); }), (p, r, c) => [Math.cos(2 * Math.PI * c / 7), 0, Math.sin(2 * Math.PI * c / 7)], () => [0, 0], wood);
  m.box([-0.006, -0.012, -0.019], [0.006, 0.05, -0.0005], wood); m.box([-0.005, L - 0.032, -0.018], [0.005, L + 0.012, -0.0005], wood);
  m.box([-0.0045, 0.01, -0.0006], [0.0045, L - 0.004, 0.0006], hex('#e6dcc4')); return m;
}
/** The recorder, 36 cm, boxwood: its window and finger holes toward +z. */
function recorder() {
  const m = new Mesh(), L = 0.36, box = hex('#a5743c'), dark = hex('#1c120a');
  turned(m, [0, 0, 0], [0, L, 0], [[0, 0.008], [0.001, 0.0145], [0.03, 0.0145], [0.05, 0.012], [0.4, 0.0118], [0.8, 0.0125], [0.82, 0.0145], [0.85, 0.0145], [0.87, 0.0125], [0.97, 0.0125], [1, 0.009]], box, undefined, 14);
  const spot = (y, w, h) => m.quad([-w, y - h, 0.0127], [w, y - h, 0.0127], [w, y + h, 0.0127], [-w, y + h, 0.0127], dark);
  for (const y of RECORDER.holes) spot(y, 0.0028, 0.0028); spot(0.302, 0.005, 0.0035); return m;
}
export const RECORDER = { len: 0.36, holes: [0.052, 0.078, 0.104, 0.136, 0.162, 0.188, 0.214] };
/** The harp, 90 cm, on a stool that brings its shoulder to a standing player's (Dave, 27 Dec: "Then add her "sister" playing the harp"). x toward the player, z to the
 *  player's left; its strings, the longest first: from the sound box to the neck, [[x, y, 0], [x, y, z]]. at: a place on his picture of its side, in the harp's frame. */
export const HARP = (() => {
  const S = 0.9 / 1810, stand = 0.6, at = (x, y, z = 0) => [(x - 480) * S, stand + (1905 - y) * S, z];
  const tx = [207, 240, 275, 305, 335, 365, 395, 425, 455, 483, 510, 537, 565, 592, 618, 643, 668, 690, 713, 740, 760, 782, 803], ty = [260, 265, 280, 292, 305, 320, 345, 370, 395, 415, 430, 445, 455, 460, 462, 462, 460, 455, 443, 430, 408, 390, 380], n = tx.length;
  return { S, stand, at, strings: tx.map((x, k) => [at(403 + (815 - 403) * k / (n - 1), 1665 + (605 - 1665) * k / (n - 1)), at(x, ty[k], 0.021)]) };
})();
/** The string that sounds a note (MIDI), counted from the longest, and a place on it at a height. */
export const harpString = (m) => Math.max(0, Math.min(HARP.strings.length - 1, Math.round((m - 48) * 7 / 12)));
export const onString = (k, y) => { const i = Math.max(0, Math.min(HARP.strings.length - 1, k)), a = Math.floor(i), f = i - a, s = (q) => { const [p, r] = HARP.strings[Math.min(q, HARP.strings.length - 1)], u = (y - p[1]) / (r[1] - p[1]); return p.map((v, j) => v + (r[j] - v) * u); }, P = s(a), Q = s(a + 1); return P.map((v, j) => v + (Q[j] - v) * f); };
function harp() {
  const m = new Mesh(), at = HARP.at, side = (x, y) => [x / 1080 / 2, y / 1980], rear = (u, v) => [0.5 + (0.5 + u) / 2, v];
  // a flat piece between two edges, given as pairs of places on the picture
  const slab = (pairs, h) => {
    const uv = (p, r, c) => side(...pairs[r][c]); for (const s of [-1, 1]) sheet(m, pairs.map((q) => q.map((p) => at(p[0], p[1], s * h))), () => [0, 0, s], uv);
    [0, 1].forEach((e) => sheet(m, pairs.map((q) => [at(...q[e], -h), at(...q[e], h)]), (p, r) => sub(at(...pairs[r][e]), at(...pairs[r][1 - e])), (p, r) => { const a = pairs[r][e], b = pairs[r][1 - e]; return side(a[0] + (b[0] - a[0]) * 0.12, a[1] + (b[1] - a[1]) * 0.12); }));
    for (const r of [0, pairs.length - 1]) { const q = pairs[r], o = pairs[r ? r - 1 : 1]; sheet(m, [-h, h].map((z) => q.map((p) => at(p[0], p[1], z))), () => sub(at(...q[0]), at(...o[0])), (p, i, c) => side(q[c][0] + (o[c][0] - q[c][0]) * 0.15, q[c][1] + (o[c][1] - q[c][1]) * 0.15)); }
  };
  slab([[[110, 90], [80, 290]], [[200, 100], [165, 320]], [[290, 140], [245, 345]], [[380, 210], [330, 385]], [[460, 285], [420, 440]], [[540, 340], [510, 488]], [[610, 362], [600, 503]], [[665, 350], [690, 488]], [[730, 290], [760, 452]], [[820, 293], [803, 427]], [[900, 320], [832, 440]], [[950, 375], [842, 475]], [[972, 440], [838, 500]], [[975, 525], [820, 515]]], 0.019);
  slab([[[98, 296], [246, 345]], [[85, 440], [208, 440]], [[78, 560], [184, 560]], [[76, 700], [178, 700]], [[82, 870], [181, 870]], [[110, 1080], [199, 1090]], [[150, 1280], [238, 1290]], [[210, 1490], [297, 1490]], [[265, 1680], [355, 1670]], [[295, 1800], [386, 1780]], [[315, 1885], [380, 1880]]], 0.017);
  // the sound box: the board the strings rise from, its two sides, and its back
  const L = (a, b) => (u) => [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u], F = L([385, 1890], [835, 515]), G = L([448, 1896], [893, 515]), B = L([588, 1908], [975, 522]), W = (u) => 0.098 - 0.06 * u;
  const ring = (u) => { const f = F(u), g = G(u), b = B(u), w = W(u); return [[g, -w], [f, 0], [g, w]].map(([p, z]) => at(...p, z)).concat([[b, w * 0.82], [b, -w * 0.82]].map(([p, z]) => at(...p, z))); }, U = Array.from({ length: 9 }, (_, i) => i / 8);
  for (const [a, b, o, uv] of [[0, 1, [-1, 0.3, -0.7], (u, c) => side(...(c ? F(u) : G(u)))], [1, 2, [-1, 0.3, 0.7], (u, c) => side(...(c ? G(u) : F(u)))], [2, 3, [0, 0, 1], (u, c) => side(...(c ? B(u) : G(u)))], [4, 0, [0, 0, -1], (u, c) => side(...(c ? G(u) : B(u)))], [3, 4, [1, -0.3, 0], (u, c) => rear((c ? -1 : 1) * (0.42 - 0.22 * u), 0.96 - 0.72 * u)]])
    sheet(m, U.map((u) => { const r = ring(u); return [r[a], r[b]]; }), () => o, (p, r, c) => uv(U[r], c));
  { const r = ring(0), t = ring(1); for (const [q, y] of [[r, -1], [t, 1]]) sheet(m, [[q[0], q[4]], [q[1], q[1].map((v, i) => (q[3][i] + q[4][i]) / 2)], [q[2], q[3]]], () => [0, y, 0], () => side(560, y < 0 ? 1800 : 700)); }
  // the strings; a tuning pin to each
  HARP.strings.forEach(([a, b], k) => { turned(m, a, b, [[0, 0.0011], [1, 0.0009]], hex(k % 7 === 0 ? '#7a3226' : '#d8c8a0'), () => [0.99, 0.99], 3); turned(m, [b[0], b[1], 0.018], [b[0], b[1], 0.03], [[0, 0.003], [1, 0.0025]], hex('#a08448'), () => [0.99, 0.99], 4); });
  // the stool it stands on
  const w = (r, c) => side(560 + c * 4, 900 + r * 60), y = HARP.stand - 0.003; turned(m, [0, y - 0.034, 0], [0, y, 0], [[0, 0.001], [0.01, 0.135], [0.12, 0.145], [0.9, 0.145], [1, 0.14], [1, 0.001]], [0.85, 0.85, 0.85], (p, r, c) => w(r, c), 18);
  for (const a of [0.3, 2.4, 4.5]) turned(m, [0.17 * Math.cos(a), 0, 0.17 * Math.sin(a)], [0.085 * Math.cos(a), y - 0.02, 0.085 * Math.sin(a)], [[0, 0.012], [0.5, 0.017], [1, 0.014]], [0.8, 0.8, 0.8], (p, r, c) => w(r * 5, c), 8);
  return m;
}
/** The drum (a tabor): 28 cm across, 17 deep, standing on its lower skin. */
export const DRUM = { r: 0.14, h: 0.17 };
function drum() {
  const m = new Mesh(), { r, h } = DRUM, shell = hex('#6d3a22'), hoop = hex('#a77a45'), skin = hex('#d9c7a2'), rope = hex('#cdbb94'), n = 24;
  turned(m, [0, 0.004, 0], [0, h - 0.004, 0], [[0, r], [1, r]], shell, undefined, n);
  for (const y of [0.006, h - 0.022]) turned(m, [0, y, 0], [0, y + 0.016, 0], [[0, r], [0.01, r + 0.006], [0.99, r + 0.006], [1, r]], hoop, undefined, n);
  for (const [y0, y1, up] of [[h - 0.006, h, 1], [0.006, 0, -1]]) {
    turned(m, [0, y0, 0], [0, y1, 0], [[0, r + 0.002], [1, r + 0.001]], skin, undefined, n);
    sheet(m, [r + 0.001, r * 0.55, 0.001].map((q, i) => Array.from({ length: n + 1 }, (_, k) => [q * Math.cos(2 * Math.PI * k / n), y1, q * Math.sin(2 * Math.PI * k / n)])), () => [0, up, 0], () => [0, 0], (i) => skin.map((v) => v * [0.86, 1, 1.04][i]));
  }
  for (let k = 0; k < 12; k++) { const a = 2 * Math.PI * k / 12, b = 2 * Math.PI * (k + 0.5) / 12, c = 2 * Math.PI * (k + 1) / 12, P = (t, y) => [(r + 0.004) * Math.cos(t), y, (r + 0.004) * Math.sin(t)]; turned(m, P(a, 0.02), P(b, h - 0.02), [[0, 0.0022], [1, 0.0022]], rope, undefined, 5); turned(m, P(b, h - 0.02), P(c, 0.02), [[0, 0.0022], [1, 0.0022]], rope, undefined, 5); }
  return m;
}
/** The drum as the drummer wears it, on a strap round his neck: where its foot is before him (the figure at the origin, x to its left, y up, z forward) and which way up; the strap is in the drum's frame. */
export const SLUNG = (() => { const y = norm([-0.16, 0.97, -0.17]), z = norm([0.1, 0.2, 1]), x = norm(cross(y, z)); return { o: [0.07, 0.845, 0.325], x, y, z: cross(x, y) }; })();
function slungDrum() {
  const m = drum(), S = SLUNG, inn = (p) => { const d = sub(p, S.o); return [S.x, S.y, S.z].map((a) => a[0] * d[0] + a[1] * d[1] + a[2] * d[2]); }, r = DRUM.r + 0.006, h = DRUM.h - 0.014, out = (a) => [S.o[0] + S.y[0] * h + r * (Math.cos(a) * S.x[0] + Math.sin(a) * S.z[0]), S.o[1] + S.y[1] * h + r * (Math.cos(a) * S.x[1] + Math.sin(a) * S.z[1]), S.o[2] + S.y[2] * h + r * (Math.cos(a) * S.x[2] + Math.sin(a) * S.z[2])];
  for (const path of STRAP) {
    const q = [out(path.a), ...path.p].map(inn); for (let i = 0; i < q.length - 1; i++) turned(m, q[i], q[i + 1], [[0, 0.0055], [1, 0.0055]], hex('#4a2f1e'), undefined, 6);
  }
  return m;
}
const STRAP = [{ a: -0.5, p: [[0.125, 1.2, 0.17], [0.105, 1.36, 0.15], [0.085, 1.47, 0.085], [0.076, 1.505, 0.03], [0.074, 1.525, -0.03], [0.05, 1.532, -0.085], [0, 1.53, -0.108]] }, { a: -2.7, p: [[-0.09, 1.2, 0.17], [-0.1, 1.36, 0.15], [-0.085, 1.47, 0.085], [-0.076, 1.505, 0.03], [-0.074, 1.525, -0.03], [-0.05, 1.532, -0.085], [0, 1.53, -0.108]] }];
function drumstick() { const m = new Mesh(); turned(m, [0, 0, 0], [0, 0.26, 0], [[0, 0.004], [0.01, 0.007], [0.3, 0.006], [0.9, 0.0042], [0.93, 0.009], [0.97, 0.0105], [1, 0.004]], hex('#9a6b3c'), undefined, 9); return m; }

const MAKE = { lute, fiddle, harp, 'fiddle-bow': bow, recorder, drum, drumstick, 'slung-drum': slungDrum }, made = new Map(), pictures = new Map();
export const INSTRUMENTS = Object.keys(MAKE);
export const PICTURED = ['lute', 'fiddle', 'harp'];
export function instrumentMesh(name) { if (!made.has(name)) made.set(name, MAKE[name]()); return made.get(name); }
export const instrumentImage = (name) => pictures.get(name) ?? null;
/** Load the pictures of these instruments (those with one). */
export const loadInstruments = (names) => Promise.all(names.filter((n) => PICTURED.includes(n) && !pictures.has(n)).map((n) => new Promise((ok) => {
  const im = new Image(); im.onload = () => { pictures.set(n, im); ok(im); }; im.onerror = () => { console.warn(`instrument ${n}: no picture`); ok(null); }; im.src = new URL(`../../../data/instruments/${n}.jpg`, import.meta.url).href;
})));
