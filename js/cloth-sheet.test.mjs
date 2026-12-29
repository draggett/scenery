// node js/cloth-sheet.test.mjs: a sheet of cloth round a plain figure with two legs: it hangs, goes over a raised knee and comes down again
import { SheetSim } from './cloth-sheet.js';
let n = 0, bad = 0; const ok = (c, m) => { n++; if (!c) { bad++; console.log('FAIL', m); } };
const G = 48, P = 15, H = 2, zw = 1.0, zh = 0.9, zb = 0.08, J = { lthigh: [0.09, 0, 0.88], rthigh: [-0.09, 0, 0.88], lcalf: [0.09, 0, 0.47], rcalf: [-0.09, 0, 0.47], lfoot: [0.09, 0.01, 0.08], rfoot: [-0.09, 0.01, 0.08] };
const rest = new Float32Array(4 * G * P), wide = [];
for (let i = 0; i < P; i++) { const z = i <= H ? zw + (zh - zw) * i / H : zh + (zb - zh) * (i - H) / (P - 1 - H), r = i <= H ? 0.13 + 0.05 * i / H : 0.18 + 0.12 * (i - H) / (P - 1 - H); wide.push(2 * Math.PI * r); for (let g = 0; g < G; g++) { const a = 2 * Math.PI * g / G; rest.set([r * Math.cos(a), r * Math.sin(a), z, i / (P - 1)], 4 * (g * P + i)); } }
const mid = (p, q, t) => p.map((v, k) => v + (q[k] - v) * t), bodies = ['l', 'r'].flatMap((s) => [{ shape: 'frustum', thigh: true, frame: `${s}thigh`, a: J[`${s}thigh`], b: J[`${s}calf`], ra: 0.09, rb: 0.07 }, { shape: 'frustum', frame: `${s}calf`, a: J[`${s}calf`], b: mid(J[`${s}calf`], J[`${s}foot`], 0.9), ra: 0.07, rb: 0.05 }]);
bodies.push({ shape: 'frustum', frame: 'world', gap: 0 }, { shape: 'frustum', frame: 'world', gap: 1 }, { shape: 'ellipsoid', frame: 'head', centre: [0, 0, 0.87], radii: [0.16, 0.12, 0.09] });
// rest space (x her left, y back, z up) to the world (y up), with the thighs raised by u rad and the shins straight down, the hips let down as they must
const W = (z = 0) => Float64Array.of(1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, z, 0, 1), at = (M, p) => [0, 1, 2].map((a) => M[a] * p[0] + M[4 + a] * p[1] + M[8 + a] * p[2] + M[12 + a]);
const pose = (u) => { const c = Math.cos(u), s = Math.sin(u), down = -0.41 * (1 - c), F = { head: W(down), waist: W(down) }; for (const q of ['l', 'r']) { const h = J[`${q}thigh`], k = J[`${q}calf`]; const M = Float64Array.of(1, 0, 0, 0, 0, -s, -c, 0, 0, c, -s, 0, 0, 0, 0, 1);
  const p = at(W(down), h), m = at(M, h); for (let a = 0; a < 3; a++) M[12 + a] = p[a] - m[a]; F[`${q}thigh`] = M; const C = W(0), kn = at(M, k), k0 = at(C, k); for (let a = 0; a < 3; a++) C[12 + a] = kn[a] - k0[a]; F[`${q}calf`] = C; } return F; };
const S = new SheetSim(rest, G, P, H, wide, { joints: J }, bodies); S.floorY = 0;
const y = (g, i) => S.x[4 * (g * P + i) + 1], run = (steps, f) => { for (let k = 1; k <= steps; k++) S.step(pose(f(k / steps))); };
S.reset(pose(0)); run(360, () => 0);
let low = 0; for (let g = 0; g < G; g++) low += y(g, P - 1) / G; ok(Math.abs(low - zb) < 0.03, `it hangs to its hem (${low.toFixed(3)})`);
let still = 0; for (let k = 0; k < S.x.length; k++) if (k % 4 < 3) still = Math.max(still, Math.abs(S.x[k] - S.x0[k])); ok(still < 0.0005, `it comes to rest (${still})`);
const deep = () => { let w = 0; for (const c of S.caps) if (!c.ell && !c.soft) for (let g = 0; g < G; g++) for (let i = H + 1; i < P; i++) { const k = 4 * (g * P + i), e = c.b.map((v, a) => v - c.a[a]), d = [0, 1, 2].map((a) => S.x[k + a] - c.a[a]), s = Math.max(0, Math.min(1, (d[0] * e[0] + d[1] * e[1] + d[2] * e[2]) / (e[0] ** 2 + e[1] ** 2 + e[2] ** 2))); w = Math.max(w, c.ra + s * (c.rb - c.ra) - Math.hypot(...d.map((v, a) => v - s * e[a]))); } return w; };
const long = () => { let w = 0; for (let g = 0; g < G; g++) for (let i = H + 2; i < P; i++) { const k = 4 * (g * P + i); w = Math.max(w, Math.hypot(S.x[k] - S.x[k - 4], S.x[k + 1] - S.x[k - 3], S.x[k + 2] - S.x[k - 2]) / S.dn[i]); } return w; };
// down on her haunches in 0.8 s: the front's cloth over the thighs, not under them
run(96, (t) => 1.6 * t); run(120, () => 1.6);
const F = pose(1.6), knee = at(F.lcalf, J.lcalf); let under = 0, beyond = 0; for (let g = 32; g <= 40; g++) { for (let i = H + 1; i < P; i++) { const k = 4 * (g * P + i); if (S.x[k + 2] < knee[2] - 0.05 && S.x[k + 1] < knee[1] - 0.05) under++; } if (S.x[4 * (g * P + P - 1) + 1] < knee[1] - 0.05) beyond++; }
ok(under === 0, `no cloth of the front under the thighs (${under})`); ok(beyond >= 8, `the hem hangs past the knees (${beyond} of 9)`);
ok(deep() < 0.012, `out of the legs (${deep().toFixed(3)} m in)`); ok(long() < 1.2, `not stretched (${long().toFixed(2)})`);
// and up again
run(96, (t) => 1.6 * (1 - t)); run(300, () => 0);
low = 0; let top = 0; for (let g = 0; g < G; g++) { low += y(g, P - 1) / G; top = Math.max(top, y(g, P - 1)); } ok(Math.abs(low - zb) < 0.04 && top < zb + 0.12, `it falls back to its hem (${low.toFixed(3)}, highest ${top.toFixed(3)})`);
// a leg outside it: hung afresh, but only then
let hung = 0; for (let k = 0; k < 60; k++) if (S.mend(pose(0), 1 / 60)) hung++; ok(hung === 0, 'left alone when it hangs well');
for (let g = 0; g < G; g++) for (let i = H + 1; i < P; i++) { const k = 4 * (g * P + i); S.x[k] = S.x[k] * 0.3 + 0.28; } for (let k = 0; k < 60; k++) if (S.mend(pose(0), 1 / 60)) hung++; ok(hung === 1, `hung afresh with a leg outside it (${hung})`);
// the top of it, waist to hips, goes with a raised thigh in front (hips at 0.81, below the hip joint), and not behind; and not for a step's few degrees
{
  const low = rest.map((v, k) => (k % 4 === 2 ? v - 0.09 * Math.min(1, Math.floor(k / 4) % P / H) : v)), T = new SheetSim(low, G, P, H, wide, { joints: J }, bodies); T.floorY = 0;
  const off = (u) => { const F = pose(u); T.reset(pose(0)); T.step(F); const of = (g) => { const k = 4 * (g * P + H), q = at(F.head, [low[k], low[k + 1], low[k + 2]]); return Math.hypot(...q.map((v, a) => T.target[k + a] - v)); }; return [of(G * 3 / 4), of(G / 4)]; };
  const [front, back] = off(1.6), [step] = off(0.35); ok(front > 0.08, `the front folds with the thigh (${front.toFixed(3)} m)`); ok(back < 0.01, `not the back (${back.toFixed(3)})`); ok(step < 1e-6, `nor for a step (${step})`);
}
// her hips by their own outline: 16 cm out on her left, 10 before and behind; and seated, not what she sits on
{
  const A = 48, rows = 9, r = new Float32Array(A * rows); for (let i = 0; i < rows; i++) for (let g = 0; g < A; g++) { const a = g / A * 2 * Math.PI; r[i * A + g] = 1 / Math.hypot(Math.cos(a) / 0.16, Math.sin(a) / 0.10); }
  const hips = { cy: 0, z0: 0.78, dz: 0.015, rows, A, r }, T = new SheetSim(rest, G, P, H, wide, { joints: J }, [...bodies.slice(0, 6).map((c) => (c.thigh ? { ...c, ra: 0.03, rb: 0.03 } : c)), { shape: 'figure', frame: 'head', centre: [0, 0, 0.84], hips }]); T.floorY = 0; T.reset(pose(0));
  const put = (x, z, h) => { T.reset(pose(0)); const k = 4 * (5 * P + 5); T.x[k] = x; T.x[k + 1] = h; T.x[k + 2] = z; T.xp.set(T.x); T.clear(pose(0)); return [T.x[k], T.x[k + 1], T.x[k + 2]]; }, close = (p, q) => Math.hypot(...p.map((v, a) => v - q[a])) < 2e-3;
  let p = put(0.13, 0, 0.87); ok(close(p, [0.16, 0.87, 0]), `out to her side (${p.map((v) => v.toFixed(3))})`); p = put(0, -0.06, 0.87); ok(close(p, [0, 0.87, -0.10]), `and to her seat (${p.map((v) => v.toFixed(3))})`);
  p = put(0.17, 0, 0.87); ok(close(p, [0.17, 0.87, 0]), 'clear of her: left alone');
}
console.log(`${n - bad} of ${n} cloth sheet checks pass`); process.exit(bad ? 1 : 0);
