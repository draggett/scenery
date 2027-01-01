// A pack of cards to handle: each a thin sheet with its face and its back, from the one picture cards.png (py/cards_atlas.py), of the
// smaller size sold for patience (54 x 81 mm), so that seven columns are within reach of someone sitting.
import { Mesh } from '../props.js';

export const W = 0.054, H = 0.081, THICK = 0.0006, BACK = 52;
const COLS = 9, SIZE = 2048, CW = Math.floor(SIZE / COLS), CH = Math.floor(SIZE / 6), R = 0.004;
export const PICTURE = typeof Image === 'undefined' || typeof document === 'undefined' || !document.createElement ? null : await new Promise((ok) => {
  const im = new Image(); im.onload = () => ok(im); im.onerror = () => ok(null); im.src = new URL('./cards.png', import.meta.url).href;
});
/** A card's outline, its corners rounded: [x, z], round from above against the clock. */
function outline(w = W, h = H, r = R) {
  const out = [];
  for (const [cx, cz, a0] of [[w / 2 - r, -h / 2 + r, 0], [-w / 2 + r, -h / 2 + r, 1], [-w / 2 + r, h / 2 - r, 2], [w / 2 - r, h / 2 - r, 3]]) {
    for (let k = 0; k <= 3; k++) { const a = (a0 + k / 3) * Math.PI / 2; out.push([cx + r * Math.cos(a), cz - r * Math.sin(a)]); }
  }
  return out;
}
/** Card n, lying face up, its top edge toward −z: the face above, the back below. */
export function cardMesh(n) {
  const m = new Mesh(), P = outline(), at = (k, x, z) => [((k % COLS) * CW + 0.5 + (x / W + 0.5) * (CW - 1)) / SIZE, (Math.floor(k / COLS) * CH + 0.5 + (z / H + 0.5) * (CH - 1)) / SIZE];
  for (const [k, y, ny] of [[n, THICK * 0.2, 1], [BACK, -THICK * 0.2, -1]]) {
    const base = m.p.length / 3;
    for (const [x, z] of P) { m.p.push(x, y, z); m.n.push(0, ny, 0); m.uv.push(...at(k, x, z)); m.c.push(1, 1, 1, 1); }
    for (let i = 1; i < P.length - 1; i++) m.i.push(base, base + (ny > 0 ? i : i + 1), base + (ny > 0 ? i + 1 : i));
  }
  return m;
}
/** A band round a card's edge, lying flat: a mark on a card, or a card's place on the mat. */
export function ringMesh(colour, out = 0.002, inn = 0.001) {
  const m = new Mesh(), A = outline(W + 2 * out, H + 2 * out, R + out), B = outline(W - 2 * inn, H - 2 * inn, R - inn);
  A.forEach((a, i) => { const j = (i + 1) % A.length, v = (q) => [q[0], 0, q[1]]; m.quad(v(a), v(A[j]), v(B[j]), v(B[i]), colour); });
  return m;
}
