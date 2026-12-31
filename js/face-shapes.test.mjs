// node js/face-shapes.test.mjs: Rocketbox's face shapes on our heads (js/face-shapes.js)
import { existsSync, readFileSync } from 'node:fs';
import { decodeMeshFile } from './avatar.js';
import { FaceShapes, SAID, SHAPED, addedOver, decodeShapes, shapeWeights, spoken } from './face-shapes.js';
import { besideShapes, faceNudges } from './pose-tools.js';
import { MouthBackend, SpokenShapes } from './mouth-backend.js';
let n = 0, bad = 0; const t = (what, ok, got) => { n++; if (!ok) { bad++; console.log('FAIL', what, got ?? ''); } };
const buf = (u) => { const b = readFileSync(u); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const DIRS = ['../data/bodies/', '../../../../data/bodies/', '../data/bodies/'].map((p) => new URL(p, import.meta.url));
const V = (o) => (k) => o[k] || 0;
for (const id of SHAPED) {
  const f = new URL(`../data/face-shapes/${id}.shapes.bin`, import.meta.url), dir = DIRS.find((q) => existsSync(new URL(`${id}.mesh.bin`, q)));
  t(`${id}: has its shapes`, existsSync(f)); if (!dir) continue;
  const mesh = decodeMeshFile(buf(new URL(`${id}.mesh.bin`, dir))), d = decodeShapes(buf(f)), s = new FaceShapes(mesh, d);
  t(`${id}: every point found (a few on the neck's rim are there twice)`, s.found > 0.99, s.found); t(`${id}: 32 shapes, and 14 for speech`, s.shapes.size === 46);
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
{   // speech: its own shapes in place of what the voice makes of the camera's, the brows left alone; an f shuts the jaw, an oo rounds the lips
  const said = (k) => Float32Array.from(SAID, (n) => (n === k ? 1 : 0)), v = V({ mouthRollLower: 0.8, mouthPucker: 1, jawOpen: 0.12, browInnerUp: 0.5 }), f = shapeWeights(v, said('FF')), u = shapeWeights(v, said('U'));
  t('an f by its own shape', f.sayFF === 1 && !f.mouthRollLower && !f.mouthPucker && f.browInnerUp === 0.5, f); t('oo with some of the pucker', u.sayU === 1 && u.mouthPucker > 0.5, u); t('the jaw shut for an f, open for ah', spoken(v, said('FF'))('jawOpen') < 1e-6 && spoken(v, said('aa'))('jawOpen') === 0.12);
}
{   // which sound: an s is not made as a t; both are the voice's 'alveolar'
  const ph = ['SIL', 'S', 'T', 'UW', 'OW', 'P'], st = ['rest', 'open', 'mid', 'spread', 'rounded', 'w', 'r', 'bilabial', 'labiodental', 'dental', 'alveolar', 'velar', 'jaw'], b = new MouthBackend(ph, st), s = new SpokenShapes(ph, st, SAID), of = (k) => s.w[SAID.indexOf(k)];
  const say = (k, ticks) => { for (let i = 0; i < ticks; i++) { b.update({ reg: new Float32Array(16).fill(0.8), pitch: new Float32Array(110), ev: null, phone2: Float32Array.from(ph, (p) => (p === k ? 12 : 0)) }); s.update(b); } };
  say('S', 25); t('s', of('SS') > 0.9 && of('DD') < 0.06, [...s.w]); say('T', 25); t('then t', of('DD') > 0.9 && of('SS') < 0.06, [...s.w]); say('UW', 25); t('oo, not oh', of('U') > 0.85 && of('O') < 0.1, [...s.w]); say('P', 12); t('the lips meet within 120 ms', of('PP') > 0.95, [...s.w]);
  let most = 0; for (const k of ph) { say(k, 7); most = Math.max(most, s.w.reduce((x, y) => x + y)); } t('never more than one whole shape', most < 1.15, most); say('SIL', 40); t('silent: at rest', s.w.every((x) => x < 0.02), [...s.w]);
}
console.log(`${n - bad} of ${n} ok`); process.exit(bad ? 1 : 0);
