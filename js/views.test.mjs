// node js/views.test.mjs: the views beside and above my avatar
import { reach, sideView, aboveView, cutAbove, Outside } from './views.js';
import { lookAt, perspective } from './mat4.js';
let ok = 0, bad = 0; const t = (n, c) => { if (c) ok++; else { bad++; console.error('FAIL', n); } };
const me = { pos: [0, 0, 0], yaw: 0, head: 1.6 }, base = { me, aspect: 1.6, fovY: 0.96 };
t('nobody', reach(me, []) === 2.4);
t('one ahead', Math.abs(reach(me, [[0.2, 0, 1.5]]) - 1.5) < 1e-9);
t('behind ignored', reach(me, [[0, 0, -1.5]]) === 2.4);
t('upstairs ignored', reach(me, [[0, 3, 1.5]]) === 2.4);
t('a far group left out', reach(me, [[0, 0, 1.5], [0, 0, 6]]) === 1.5);
t('behind a wall ignored', reach(me, [[0, 0, 1.5]], () => false) === 2.4);
// where a point falls in the picture, -1 to 1 across
const across = (v, p, aspect) => { const f = v.target.map((q, i) => q - v.eye[i]), L = Math.hypot(...f); f.forEach((_, i) => { f[i] /= L; });
  const r = [-f[2], 0, f[0]], rl = Math.hypot(...r), d = p.map((q, i) => q - v.eye[i]); return (d[0] * r[0] + d[2] * r[2]) / rl / (d[0] * f[0] + d[1] * f[1] + d[2] * f[2]) / Math.tan(v.fovY / 2) / aspect; };
for (const aspect of [0.5, 1, 1.6, 2.2]) for (const D of [1, 2.4, 6]) {
  const v = sideView({ ...base, aspect, D }), a = across(v, [0, 1.2, 0], aspect), b = across(v, [0, 1.2, D], aspect);
  t(`both in the picture ${aspect} ${D}`, Math.abs(a) < 0.97 && Math.abs(b) < 0.97 && Math.abs(a - b) > 0.2);
  t(`I am toward the edge ${aspect} ${D}`, Math.abs(a) > 0.35);
  t(`above the heads ${aspect} ${D}`, v.eye[1] > 2.2);
}
const sq = sideView({ ...base, D: 2 }); t('square side on', Math.abs(sq.eye[2] - sq.target[2]) < 1e-9);
const wallX = (q) => q[0] < 1.2, v1 = sideView({ ...base, D: 2, free: wallX });
t('a wall on one side: the other', v1.eye[0] < 0 && v1.share === 1);
const slot = sideView({ ...base, D: 2, free: (q) => Math.abs(q[0]) < 0.9 });
t('a narrow passage: still inside it', Math.abs(slot.eye[0]) < 0.9);
const box = sideView({ ...base, D: 2, free: (q) => Math.abs(q[0]) < 0.9 && q[2] > 0 && q[2] < 2 });
t('a small room: inside it, a wider lens', Math.abs(box.eye[0]) < 0.9 && box.fovY > 0.96);
t('a low ceiling', sideView({ ...base, D: 2, ceiling: 2.3 }).eye[1] <= 2.0001);
t('nowhere free: over my shoulder', sideView({ ...base, D: 2, free: () => false }).eye[2] < 0);
t('the side is kept', sideView({ ...base, D: 2, prev: { side: -1, off: 0 } }).side === -1);
const u = aboveView({ me, indoors: true }); t('above', u.eye[1] > 6 && Math.hypot(u.eye[0], u.eye[2]) < u.eye[1] / 2);
const cv = { view: lookAt(u.eye, u.target), proj: perspective(0.96, 1.6, 0.05, 200), eye: u.eye }, CP = cutAbove(cv, 3);
const depth = (p) => { const m = cv.view, c = [0, 1, 2].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]).concat(1), g = (r) => CP[r] * c[0] + CP[4 + r] * c[1] + CP[8 + r] * c[2] + CP[12 + r] * c[3]; return g(2) / g(3); };
for (const [x, z] of [[0, 0], [2, 1], [-2, -1]]) { t('above the cut: gone', depth([x, 3.05, z]) < -1); t('below it: kept', depth([x, 2.95, z]) > -1 && depth([x, 0, z]) < 1); }
const o = new Outside({ eye: [0, 0, 0], target: [0, 0, 1], fovY: 1 }); o.to = { eye: [1, 0, 0], target: [0, 0, 1], fovY: 1 }; for (let i = 0; i < 200; i++) o.ease(0.016);
t('eases there', Math.abs(o.eye[0] - 1) < 1e-3);
o.zoom(NaN); o.zoom(100); t('zoom held', o.size === 2.5);
console.log(`views: ${ok} ok, ${bad} failed`); process.exit(bad ? 1 : 0);
