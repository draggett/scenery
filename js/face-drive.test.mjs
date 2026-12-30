// node js/face-drive.test.mjs: a live face as it is sent (js/face-drive.js), and one's own expressions as they are kept (js/face-creases.js)
import { BS, BS_FIRST, BS_MORE, packFace, packMore, unpackFace } from './face-drive.js';
import { isPack } from './face-creases.js';
let n = 0, bad = 0; const t = (what, ok, got) => { n++; if (!ok) { bad++; console.log('FAIL', what, got ?? ''); } };
const face = { q: [0, 0, 0, 1], bs: Float32Array.from(BS, (_, i) => (i % 10) / 10) }, a = packFace(face), m = packMore(face), at = (f, k) => f.bs[BS.indexOf(k)];
t('the first 43 stay as they were', BS_FIRST === 43 && BS[0] === 'eyeBlinkLeft' && BS[42] === 'tongueBack' && a.length === 47); t('ten more, apart', BS_MORE === 10 && m.length === 10);
const all = unpackFace(a, m); t('both come back', all.bs.every((v, i) => Math.abs(v - face.bs[i]) < 0.006));
const old = unpackFace(a); t('a face from an older page: the later ones 0', old.bs.length === BS.length && at(old, 'noseSneerRight') === 0 && at(old, 'jawOpen') === at(all, 'jawOpen'));
t('nonsense for the later ones is left out', unpackFace(a, 'x').bs.length === BS.length && at(unpackFace(a, [1]), 'noseSneerLeft') === 0); t('a wrong length is no face', unpackFace(a.slice(1)) === null && unpackFace(null) === null);
t('no later ones: not sent', packMore({ q: face.q, bs: face.bs.map((v, i) => (i < 43 ? v : 0)) }) === undefined && packMore(null) === undefined);
const pack = { jpg: 'data:image/jpeg;base64,AA', lm: new Array(936).fill(1), bs: [new Array(43).fill(5), [], [], new Array(43).fill(5)], mv: new Array(7).fill(1) };
t('expressions kept before', isPack(pack)); t('and with the later values', isPack({ ...pack, more: [new Array(10).fill(5), [], [], new Array(10).fill(5)] })); t('but not wrong ones', !isPack({ ...pack, more: [[1], [], [], []] }) && !isPack({ ...pack, bs: [new Array(53).fill(5), [], [], []] }));
console.log(`${n - bad} of ${n} ok`); process.exit(bad ? 1 : 0);
