// node js/skirt.test.mjs: the front of a skirt goes before the legs, never behind them (js/skirt.js before)
import { before, offCloth, seatPush, seatDepth } from './skirt.js';
let n = 0, bad = 0; const t = (what, ok, got) => { n++; if (!ok) { bad++; console.log('FAIL', what, got ?? ''); } };
// (y up, forward is +z) a leg from the hip by way of the knee to the ankle, each part's front square to it
const part = (a, b, u, w = 0) => { const e = b.map((v, i) => v - a[i]); return { a, e, l2: e[0] ** 2 + e[1] ** 2 + e[2] ** 2, u, ra: 0.1, rb: 0.1, flat: Infinity, w }; };
const standing = () => [[part([0, 0.9, 0], [0, 0.5, 0], [0, 0, 1]), part([0, 0.5, 0], [0, 0.1, 0], [0, 0, 1])]];
const squat = () => [[part([0, 0.5, 0], [0, 0.5, 0.4], [0, 1, 0]), part([0, 0.5, 0.4], [0, 0.1, 0.4], [0, 0, 1])]];   // the thigh level, the shin upright
const put = (p, L, down = 0, most = 1) => { const x = Float64Array.from(p); const did = before(x, 0, L, most, down); return { x: [...x], did, judged: L.judged }; };
const near = (a, b, e = 1e-6) => a.every((v, i) => Math.abs(v - b[i]) < e);

let r = put([0, 0.7, 0.05], standing()); t('in a thigh: out before it', r.did && near(r.x, [0, 0.7, 0.1]), r.x);
r = put([0, 0.3, -0.2], standing()); t('behind a shin: fetched back before it', near(r.x, [0, 0.3, 0.1]), r.x);
r = put([0, 0.3, 0.2], standing()); t('before it already: left alone', !r.did && r.judged === 1, r.x);
r = put([0, 0.3, -0.7], standing()); t('far behind: not this leg’s', !r.did, r.x);
r = put([0.3, 0.3, 0], standing()); t('well to the side: left alone', !r.did, r.x);
r = put([0, 0.3, -0.2], standing(), 0, 0.03); t('no faster than asked', near(r.x, [0, 0.3, -0.17]), r.x);
r = put([0, 0.45, 0.2], squat(), 0.2); t('in a raised thigh: over it', near(r.x, [0, 0.6, 0.2]), r.x);
r = put([0, 0.38, 0.2], squat(), 0.2); t('under it, and cloth of the lap: over it', near(r.x, [0, 0.6, 0.2]), r.x);
r = put([0, 0.38, 0.2], squat(), 0.7); t('under it, and cloth from past the knee: before the shin, not up into the lap', near(r.x, [0, 0.38, 0.5]), r.x);
r = put([0, 0.55, 0.45], squat(), 0.4); t('over the end of the knee: out from the joint', r.did && Math.abs(Math.hypot(r.x[1] - 0.5, r.x[2] - 0.4) - 0.1) < 1e-6 && r.x[1] > 0.55 && r.x[2] > 0.45, r.x);
r = put([0, 0.3, 0.1], [[part([0, 0.5, 0], [0, 0.1, 0], null)]]); t('a leg with no front has no say', !r.did && r.judged === 0, r.x);
{ const L = [part([0, 0.9, 0], [0, 0.5, 0], [0, 0, 1], 1)]; r = put([0.15, 0.7, 0], [L]); t('beside a leg that is forward: slanting back from it', r.x[2] > 0 && r.x[2] < 0.1, r.x); }
// a hand on the cloth (offCloth): a plain tube of cloth 0.2 m out, lying along x, its top at y = 0.2
for (const way of [1, -1]) {
  const U = 48, R = 9, g = new Float64Array(3 * U * R); for (let q = 0; q < R; q++) for (let u = 0; u < U; u++) { const a = way * 2 * Math.PI * u / U; g.set([0.2 * Math.cos(a), -0.1 * q, 0.2 * Math.sin(a)], 3 * (q * U + u)); }
  const f = (p) => offCloth(g, U, R, p); let w = f([[0.17, -0.4, 0, 0.01]]); t(`a hand under it: out by the nearest way (round ${way})`, w && near(w, [0.04, 0, 0], 4e-3), w);
  w = f([[0.19, -0.4, 0, 0.01], [0.16, -0.45, 0, 0.01]]); t('as far as its deepest finger needs', w && near(w, [0.05, 0, 0], 4e-3), w);
  t('clear of it: left alone', f([[0.23, -0.4, 0, 0.01]]) === null); t('far inside: not resting there', f([[0.02, -0.4, 0, 0.01]]) === null);
}
// a seat's edges round to the cloth: 60 cm wide, its top at 0.45, its front at 0.2 (js/skirt.js EDGE)
{
  const seats = [{ S: { pos: [0, 0, 0], hw: 0.3, front: 0.2, back: -0.2, h: 0.45, top: 0 }, c: 1, s: 0, face: -0.2, back: -0.2, before: false }], M = 0.018, E = 0.03;
  const push = (p, was = null, round = E) => { const q = [...p]; return [seatPush(q, 0, seats, M, was, round), q]; };
  let [hit, q] = push([0, 0.44, 0]); t('on its flat top: up, no further', hit && near(q, [0, 0.468, 0]), q);
  [hit, q] = push([0, 0.466, 0.216]); const l = Math.hypot(q[1] - 0.438, q[2] - 0.188); t('past its edge: left alone where the round is not', !hit || Math.abs(l - E) < 1e-6, q);
  [hit, q] = push([0, 0.455, 0.205]); t('in the round: out onto it', hit && Math.abs(Math.hypot(q[1] - 0.438, q[2] - 0.188) - E) < 1e-6, q);
  let out = true; for (let a = 0; a <= 20; a++) { const w = a / 20 * Math.PI / 2, [, p] = push([0, 0.438 + 0.02 * Math.sin(w), 0.188 + 0.02 * Math.cos(w)]); if (p[1] < 0.45 && p[2] < 0.2) out = false; } t("never inside the seat's own square edge", out);
  [hit, q] = push([0, 0.455, 0.205], null, 0); t('no round asked for: square, as the strands have it', hit && near(q, [0, 0.468, 0.205]), q);
  [, q] = push([0, 0.3, -0.05], [0, 0.3, 0.3]); t('out on the side it came from', near(q, [0, 0.3, 0.218], 2e-3), q);
  t('how far in', Math.abs(seatDepth([0, 0.4, 0], 0, seats) - 0.05) < 1e-9 && seatDepth([0, 0.5, 0], 0, seats) === 0);
}
console.log(`${n - bad} of ${n} skirt checks pass`); process.exit(bad ? 1 : 0);
