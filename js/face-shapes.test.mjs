// node js/face-shapes.test.mjs: Rocketbox's face shapes on our heads (js/face-shapes.js)
import { existsSync, readFileSync } from 'node:fs';
import { decodeMeshFile } from './avatar.js';
import { FaceShapes, SHAPED, addedOver, decodeShapes, shapeWeights } from './face-shapes.js';
import { besideShapes, faceNudges } from './pose-tools.js';
let n = 0, bad = 0; const t = (what, ok, got) => { n++; if (!ok) { bad++; console.log('FAIL', what, got ?? ''); } };
const buf = (u) => { const b = readFileSync(u); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const DIRS = ['../data/bodies/', '../../../../data/bodies/', '../data/bodies/'].map((p) => new URL(p, import.meta.url));
const V = (o) => (k) => o[k] || 0;
for (const id of SHAPED) {
  const f = new URL(`../data/face-shapes/${id}.shapes.bin`, import.meta.url), dir = DIRS.find((q) => existsSync(new URL(`${id}.mesh.bin`, q)));
  t(`${id}: has its shapes`, existsSync(f)); if (!dir) continue;
  const mesh = decodeMeshFile(buf(new URL(`${id}.mesh.bin`, dir))), d = decodeShapes(buf(f)), s = new FaceShapes(mesh, d);
  t(`${id}: every point found (a few on the neck's rim are there twice)`, s.found > 0.99, s.found); t(`${id}: 32 shapes`, s.shapes.size === 32);
  s.rest(mesh.position, mesh.normal); s.make({}, 1);
  t(`${id}: at rest as it was`, s.pos.every((x, i) => x === mesh.position[i]) && s.nrm.every((x, i) => x === mesh.normal[i]));
  let turned = 0; s.own.forEach((l, i) => { if (i < s.lit) for (const q of l) if ((q[0] * s.n0[3 * i] + q[1] * s.n0[3 * i + 1] + q[2] * s.n0[3 * i + 2]) * s.way < 0.3) turned++; });
  t(`${id}: the light worked out here is the figure's own`, turned < 0.06 * s.lit, `${turned} of ${s.lit}`);
  const far = (o) => { s.make(shapeWeights(V(o)), 1); let m = 0, i = 0; for (let v = 0; v < s.pos.length / 3; v++) { const e = 1000 * Math.hypot(...[0, 1, 2].map((c) => s.pos[3 * v + c] - mesh.position[3 * v + c])); if (e > m) { m = e; i = v; } } return [m, mesh.position[3 * i]]; };
  const l = far({ mouthSmileLeft: 1 }), r = far({ mouthSmileRight: 1 }); t(`${id}: a left smile is on the left, a right one on the right`, l[1] > 0 && r[1] < 0 && l[0] > 3 && l[0] < 15 && r[0] > 3, [l, r]);
  const all = far(Object.fromEntries([...s.shapes.keys()].map((k) => [k, 1])))[0]; t(`${id}: everything at once stays within 30 mm`, all < 30, all);
  t(`${id}: back to rest exactly`, s.make({}, 1) && s.pos.every((x, i) => x === mesh.position[i]) && s.nrm.every((x, i) => x === mesh.normal[i]));
}
{   // one's own measured movement over the shapes: less is added than over the bones, never the other way, and the lids' stays
  const id = 'male_adult_12', dir = DIRS.find((q) => existsSync(new URL(`${id}.mesh.bin`, q))); if (dir) {
    const mesh = decodeMeshFile(buf(new URL(`${id}.mesh.bin`, dir))), s = new FaceShapes(mesh, decodeShapes(buf(new URL(`../data/face-shapes/${id}.shapes.bin`, import.meta.url)))), find = (n) => mesh.skeleton.bones.findIndex((b) => b.name.endsWith(n));
    const F = { Lcorner: find('LMouthCorner'), Lcheek: find('LCheek'), LbrowIn: find('LInnerEyebrow'), LbrowOut: find('LOuterEyebrow') }, on = [{ mouthSmileLeft: 0.4, mouthSmileRight: 0.4 }, { browInnerUp: 0.5 }];
    const own = { values: (e) => V(on[e]), add: [{ corner: [6, 6, 0], cheek: [0, 2, 0], lidBottom: [0, 0.8, 0] }, { browIn: [0, 8, 0] }] }, l = addedOver(s, own, faceNudges, besideShapes, F);
    t('the bones are found', Object.values(F).every((i) => i >= 0), F); t('own smile: some still added at the corners', l[0].corner[0] > 1 && l[0].corner[0] < 6 && l[0].corner[1] >= 0 && l[0].corner[1] < 6, l[0]); t('own lids as they were', l[0].lidBottom[1] === 0.8); t('own brows: less added', l[1].browIn[1] > 3 && l[1].browIn[1] < 8, l[1]);
  }
}
const w = shapeWeights(V({ mouthRollLower: 1, mouthRollUpper: 1, mouthPressLeft: 1, mouthPressRight: 1, mouthPucker: 1 }));
t('the lips share one shape between them', w.mouthRollLower + w.mouthPressLeft + w.mouthPucker < 1.11, w); t('nothing at rest', !Object.keys(shapeWeights(V({}))).length);
console.log(`${n - bad} of ${n} ok`); process.exit(bad ? 1 : 0);
