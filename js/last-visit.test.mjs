// node js/last-visit.test.mjs: what is said of a visit that stopped (js/last-visit.js)
import { wordsOf } from './last-visit.js';
let n = 0, bad = 0; const t = (what, ok, got) => { n++; if (!ok) { bad++; console.log('FAIL', what, got ?? ''); } };
const v = { at: 840, frames: 140, quiet: 0, people: 1, camera: true, mic: true, scene: 'castle', pixels: 2e6, hidden: false };
t('one that ended as it should: nothing', wordsOf({ ...v, ended: true }) === ''); t('none before, or nonsense: nothing', !wordsOf(null) && !wordsOf('x') && !wordsOf({}));
t('stopped suddenly', /14\.0 minutes, suddenly: 28 frames a second just before \(castle, 1 others, camera on/.test(wordsOf(v)), wordsOf(v));
t('the chip silent, though the page was left by a reload', /not answered for 12 s/.test(wordsOf({ ...v, quiet: 12, ended: true }))); t('nothing drawn', /nothing was being drawn/.test(wordsOf({ ...v, frames: 0, ended: true })));
t('out of sight nothing is drawn: no fault', wordsOf({ ...v, hidden: true, frames: 0, ended: true }) === ''); t('stopped out of sight', /while out of sight/.test(wordsOf({ ...v, hidden: true, frames: 0 })));
t('told by the browser', /its graphics had ended \(gone\)/.test(wordsOf({ ...v, lost: 'gone', ended: true }))); t('the camera stopped too', /on but its picture still/.test(wordsOf({ ...v, filming: false })));
{ const w = wordsOf({ ...v, lost: 'unknown, no reason given', owed: 3.04, slowest: 0.42, stall: 1.2, events: [['I began to speak', 4.2], ['drawn at 88 %', 9]] });
  t('how long the chip owed a frame', /unfinished for 3\.0 s, the slowest in the half minute before 0\.4 s, the page itself still for at most 1\.2 s/.test(w), w); t('what had happened', /just before: I began to speak \(4 s\), drawn at 88 % \(9 s\)$/.test(w), w);
  t('a fault told of, and what was left out', /; the graphics had complained: GPUValidationError: x; without time sight$/.test(wordsOf({ ...v, lost: 'x', owed: 0, slowest: 0, stall: 0, wrong: 'GPUValidationError: x', less: 'time sight' })));
  t('an older note without them', !/unfinished|just before:/.test(wordsOf({ ...v, lost: 'x' }))); }
console.log(`${n - bad} of ${n} ok`); process.exit(bad ? 1 : 0);
