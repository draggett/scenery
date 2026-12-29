// node js/pose-drag.test.mjs
import { reachArm, elbowWay, swingElbow, settle, call, outline, outside, tipAim, aimTurns, isPad, dot } from './pose-drag.js';
let n = 0, bad = 0; const ok = (c, t) => { n++; if (!c) { bad++; console.log('FAILED:', t); } };
const R = Math.PI / 180, L1 = 0.27, L2 = 0.25, nrm = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };
const hang = { d: nrm([0.05, -1, 0.08]), b: null, bend: 5 * R }; { const d = hang.d, f = [0.3, 0, 1], k = dot(f, d); hang.b = nrm(f.map((v, i) => v - d[i] * k)); }
const hand = (a) => [0, 1, 2].map((i) => a.d[i] * (L1 + L2 * Math.cos(a.bend)) + a.b[i] * L2 * Math.sin(a.bend));
const miss = (T, a) => Math.hypot(...hand(a).map((v, i) => v - T[i]));
for (const T of [[0, 0, 0.45], [-0.1, 0.1, 0.4], [0.3, 0.2, 0.2], [0.1, 0.45, 0.1], [0, -0.3, 0.3], [0.45, 0, 0.05], [-0.15, -0.1, 0.3]]) {
  const a = reachArm(T, L1, L2, hang); ok(miss(T, a) < 1e-3, `reaches ${T}: ${miss(T, a)} ${a.stop}`); ok(!a.stop, `free at ${T}: ${a.stop}`);
  ok(Math.abs(dot(a.d, a.b)) < 1e-6, 'b square to d'); ok(a.d[1] * L1 < Math.max(0, T[1]) + 0.06, `elbow not high at ${T}: ${a.d[1] * L1}`);
}
{ const h = hand(hang), a = reachArm(h, L1, L2, hang); ok(dot(a.d, hang.d) > 1 - 1e-6 && dot(a.b, hang.b) > 1 - 1e-5, 'back where it began: the pose it began with'); }
{ const e = nrm(elbowWay([0, 0, 0.8])); ok(e[0] > 0.4 && e[1] < -0.5, `reaching ahead, the elbow down and out: ${e}`); }
{ const wing = reachArm([0.05, -0.05, 0.35], L1, L2, hang), K = swingElbow([0.3, 0.05, 0.1], hand(wing), L1, L2), a = reachArm(hand(K), L1, L2, K); ok(dot(a.d, K.d) > 1 - 1e-6, 'an elbow put somewhere stays'); const c = reachArm([0.1, 0, 0.4], L1, L2, K); ok(c.d[0] > 0.55, `and goes with the hand: ${c.d}`); }
ok(reachArm([0, 0, 0.9], L1, L2, hang).stop === 'straight', 'out of reach'); ok(reachArm([0, 0, 0.05], L1, L2, hang).stop === 'folded', 'too near');
ok(reachArm([0, 0.1, -0.5], L1, L2, hang).stop !== '', 'not far behind the back at shoulder height');
// smooth: a millimetre of the hand never throws the elbow
{ let was = null, worst = 0, where; const P = [[0.05, -0.5, 0.05], [0.05, -0.2, 0.4], [-0.1, 0.1, 0.42], [0.1, 0.42, 0.2], [0.4, 0.2, 0.1], [0.3, -0.35, 0]];
  for (let j = 0; j < P.length - 1; j++) for (let i = 0; i <= 400; i++) { const T = P[j].map((v, q) => v + (P[j + 1][q] - v) * i / 400), a = reachArm(T, L1, L2, hang); if (was) { const m = Math.hypot(...a.d.map((v, q) => v - was[q])) * L1; if (m > worst) { worst = m; where = [j, i]; } } was = a.d; }
  ok(worst < 0.02, `the elbow jumps ${(worst * 1000).toFixed(1)} mm at ${where}`); console.log('worst elbow step', (worst * 1000).toFixed(1), 'mm at', where); }
{ const H = [0, 0, 0.4], a = swingElbow([0.3, 0.1, 0.2], H, L1, L2); ok(miss(H, a) < 1e-6 && a.d[0] > 0.3, 'elbow swung out, the hand where it was'); ok(swingElbow([0, 1, 0], [0, 0, 0.52], L1, L2) === null, 'straight: no swing'); }
ok(isPad({ deltaMode: 0, deltaX: 3, deltaY: 5, wheelDeltaY: -15 }) === true, 'two fingers'); ok(isPad({ deltaMode: 0, deltaX: 0, deltaY: 100, wheelDeltaY: -120 }) === false, 'wheel'); ok(isPad({ deltaMode: 1, deltaX: 0, deltaY: 3 }) === false, 'wheel by lines');
ok(isPad({ deltaMode: 0, deltaX: 0, deltaY: 0.7, ctrlKey: true }) === true, 'pinch'); ok(isPad({ deltaMode: 0, deltaX: 0, deltaY: 7, wheelDeltaY: -21 }) === true, 'two fingers straight down');
{ const D = [{ lo: -15, hi: 20, c: 6 }, { lo: -60, hi: 5, c: 12, h: -0.5 }], far = (x) => 0.9 - 0.005 * x[0] - 0.01 * Math.max(0, -x[1]), w = Math.sqrt(5e6); let x = [0, 0]; for (let i = 0; i < 30; i++) x = settle(x, [0, 0], D, (v) => [w * call(far(v), 0.52)]);
  ok(x[0] === 20 && x[1] < -25, `one at its end, the other does the rest: ${x}`); ok(far(x) < 0.53, `near enough ${far(x)}`);
  for (let i = 0; i < 10; i++) x = settle(x, [0, 0], D, () => [0]); ok(Math.abs(x[0]) + Math.abs(x[1]) < 1e-6, 'and back'); }
{ const H = outline([[0, 0], [1, 0], [1, 1], [0, 1], [0.5, 0.5]]); ok(H.length === 4, 'outline'); ok(outside([0.5, 0.2], H) === 0 && Math.abs(outside([1.5, 0.5], H) - 0.5) < 1e-9 && Math.abs(outside([2, 2], H) - Math.SQRT2) < 1e-9, 'outside it'); }
{ const eye = [0, 0, 3], o = [0.1, 0, 0], L = 0.15; for (const far of [false, true]) { const t = nrm([0.4, 0.5, far ? -0.7 : 0.7]), P = t.map((v, i) => o[i] + L * v), a = tipAim(eye, nrm(P.map((v, i) => v - eye[i])), o, L, far); ok(dot(a, t) > 1 - 1e-9, `tip under the pointer, far ${far}`); }
  { const at = (x, y, d0) => tipAim(eye, nrm([o[0] + L * x, L * y, -3]), o, L, false, d0); ok(Math.abs(at(0, 0.8, 0.1)[2] + 0.1) < 0.05, 'across the view: stays so'); ok(at(0, 0.1, 0.1)[2] > 0.9, 'well in: at the eye'); }
  ok(Math.abs(tipAim(eye, nrm([0.5, 0, -3]), o, L, false)[0] - 1) < 0.02, 'beside it: the rim'); }
{ const turn = ([a, b]) => [Math.sin(a * R) * Math.cos(b * R), -Math.sin(b * R), Math.cos(a * R) * Math.cos(b * R)], lim = [[-80, 80], [-40, 50]];
  const x = aimTurns(turn, turn([60, -30]), [0, 0], lim, [1, 1]); ok(Math.abs(x[0] - 60) < 0.2 && Math.abs(x[1] + 30) < 0.2, `turned there: ${x}`);
  const y = aimTurns(turn, turn([130, 0]), [0, 0], lim, [1, 1]); ok(Math.abs(y[0] - 80) < 0.1, `as far as it goes: ${y}`); const z = aimTurns(turn, turn([0, 0]), [0, 0], lim, [1, 1], [70, 20]); ok(Math.hypot(...z) < 0.1, `and back: ${z}`); }
console.log(bad ? `${bad} of ${n} FAILED` : `${n} checks passed`); process.exit(bad ? 1 : 0);
