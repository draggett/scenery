// node js/face-creases.test.mjs: how strongly one's own expressions show for a live face (js/face-creases.js): each half of the face by itself, and disgust and pressed lips told from the rest
import { BS, disgust, withDisgust } from './face-drive.js';
import { exprLift, exprWeights, EXPR, followFace } from './face-creases.js';
let n = 0, bad = 0; const t = (what, ok, got) => { n++; if (!ok) { bad++; console.log('FAIL', what, JSON.stringify(got ?? '')); } };
const face = (o) => { const b = new Float32Array(BS.length); for (const [k, v] of Object.entries(o)) for (const m of BS.includes(k) ? [k] : [k + 'Left', k + 'Right']) b[BS.indexOf(m)] = v; return b; }, mix = (...l) => l[0][1].map((_, i) => Math.min(1, l.reduce((s, [k, f]) => s + k * f[i], 0)));
// (what the photos of 22 Dec read, less the relaxed one; the last two as figures making those faces read)
const P = [face({ mouthSmile: 0.1, mouthPress: 0.56, mouthDimple: 0.17 }), face({ browInnerUp: 0.5, browOuterUp: 0.37 }), face({ browDown: 0.5, eyeSquint: 0.12, mouthPress: 0.45, mouthSmile: 0.03 }), face({ eyeSquint: 0.55, browDown: 0.35, mouthPress: 0.6, mouthSmile: 0.1 }), withDisgust(face({ mouthShrugUpper: 0.4, browDown: 0.2, eyeSquint: 0.15 })), face({ mouthPress: 0.7 })];
const side = (b, S) => b.map((v, i) => (BS[i].endsWith(S === 'Left' ? 'Right' : 'Left') ? 0 : v)), str = (b, S) => { const g = (k) => (S ? b[BS.indexOf(k + S)] : (b[BS.indexOf(k + 'Left')] + b[BS.indexOf(k + 'Right')]) / 2); return [g('mouthSmile'), (b[BS.indexOf('browInnerUp')] + g('browOuterUp')) / 2, g('browDown'), Math.max(g('eyeSquint'), g('cheekSquint')), g('noseSneer'), g('mouthPress')]; };
const own = (l) => ({ made: P.map((b, e) => (l.includes(e) ? str(b) : null)), sideMade: ['Left', 'Right'].map((S) => P.map((b, e) => (l.includes(e) ? str(b, S) : null))) }), four = own([0, 1, 2, 3]), six = own([0, 1, 2, 3, 4, 5]);
for (const [o, l] of [[four, [0, 1, 2, 3]], [six, [0, 1, 2, 3, 4, 5]]]) for (const e of l) { const w = followFace(o, P[e]); t(`${EXPR[e]} of ${l.length}: whole, the others not`, w[e] > 0.95 && w.every((v, k) => k === e || v < 0.1), w); }
{ const w = followFace(six, mix([0.5, P[4]])); t('half a disgust', w[4] > 0.4 && w[4] < 0.8 && w[0] < 0.1, w); }
for (const o of [four, six]) {
  followFace(o, side(P[0], 'Left')); t('a smile of the left side only', o.sides[0][0] > 0.95 && o.sides[1][0] === 0 && Math.abs(o.w[0] - o.sides[0][0] / 2) < 1e-6, o.sides); followFace(o, side(P[0], 'Right')); t('and of the right', o.sides[1][0] > 0.95 && o.sides[0][0] === 0, o.sides);
  t('at rest: nothing', followFace(o, face({})).every((v) => v === 0));
}
t('disgust: not from a pout', disgust((k) => ({ mouthShrugUpper: 0.5, mouthShrugLower: 0.9 })[k] || 0) < 0.06); t('nor the unrest of a face at rest', disgust((k) => ({ mouthShrugUpper: 0.04, mouthShrugLower: 0.05 })[k] || 0) === 0);
followFace(six, mix([0.8, P[4]])); t('its shape whole, though the camera sees less', exprLift(six, 'noseSneerLeft', 0.2) > 0.9 && exprLift(six, 'mouthSmileLeft', 0.2) === 0.2 && exprLift(four, 'noseSneerLeft', 0.2) === 0.2);
console.log(`${n - bad} of ${n} ok`);
process.exit(bad ? 1 : 0);
