// node js/face-even.test.mjs: evening up a captured face (js/face-even.js)
import { existsSync, readFileSync } from 'node:fs';
import { OTHER, evenUp, unevenness } from './face-even.js';
import { anchorPoint } from './head-anchors.js';
import { decodeMeshFile } from './avatar.js';
let n = 0, bad = 0; const t = (what, ok, got) => { n++; if (!ok) { bad++; console.log('FAIL', what, got ?? ''); } };
t('every point has its other side, and back', OTHER.every((j, i) => OTHER[j] === i)); t('28 on the middle line', OTHER.slice(0, 468).filter((j, i) => i === j).length === 28);
t('eyes, mouth, brows and irises', OTHER[33] === 263 && OTHER[133] === 362 && OTHER[61] === 291 && OTHER[105] === 334 && OTHER[468] === 473 && OTHER[1] === 1 && OTHER[152] === 152);
const DIRS = ['../data/bodies/', '../../../../data/bodies/', '../data/bodies/'].map((p) => new URL(p, import.meta.url)), { bodies } = JSON.parse(readFileSync(new URL('../data/head-anchors.json', import.meta.url)));
for (const id of ['male_adult_03', 'sports_female_01']) {
  const dir = DIRS.find((q) => existsSync(new URL(`${id}.mesh.bin`, q))); if (!dir) continue;
  const b = readFileSync(new URL(`${id}.mesh.bin`, dir)), m = decodeMeshFile(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); let last = [0, 0, 0];
  const X = Array.from({ length: 478 }, (_, i) => { const a = bodies[id].anchors[i]; return (last = a ? anchorPoint(m, m.position, { t: a[0], u: a[1], v: a[2] }) : last); });
  t(`${id}: the figure's own face is nearly even`, unevenness(X) < 0.06, unevenness(X));
  // the lower face pushed aside, as in a photo with the head a little tilted, and the whole turned
  const c = Math.cos(0.3), s = Math.sin(0.3), eye = (X[33][2] + X[263][2]) / 2, Y = X.map(([x, y, z]) => { x += 0.06 * (eye - z); return [c * x - s * y + 1, s * x + c * y, z]; });
  const lean = (Q) => { const mid = (l) => [0, 1, 2].map((k) => l.reduce((a, i) => a + Q[i][k], 0) / l.length), e = mid([33, 133, 263, 362]), u = Q[263].map((x, k) => x - Q[33][k]), L = Math.hypot(...u), p = mid([61, 291, 13, 14]); return (1000 * u.reduce((a, x, k) => a + x * (p[k] - e[k]), 0)) / L; };
  const l = [0, 0.5, 1].map((k) => lean(evenUp(Y, k))); t(`${id}: the mouth comes to the middle as it is evened up`, Math.abs(l[0]) > 3 && Math.abs(l[2]) < 0.3 && Math.abs(l[1] - l[0] / 2) < 0.4, l);
  t(`${id}: wholly even at 1`, unevenness(evenUp(Y, 1)) < 1e-6); t(`${id}: 0 changes nothing`, evenUp(Y, 0) === Y);
}
console.log(`${n - bad} of ${n} ok`); process.exit(bad ? 1 : 0);
