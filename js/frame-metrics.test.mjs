// node js/frame-metrics.test.mjs: what the frame metrics conclude
import { FrameMetrics, diagnose, longest } from './frame-metrics.js';
let ok = 0, bad = 0; const t = (n, c, x) => { if (c) ok++; else { bad++; console.error('FAIL', n, x ?? ''); } };
const m = new FrameMetrics(); for (let i = 0; i <= 60; i++) m.frame(i * 20, i * 20 + 1, i * 20 + 5); let s = m.sum();
t('50 a second', Math.abs(s.fps - 50) < 1e-6 && s.frames === 60); t('page and lateness', Math.abs(s.page - 4) < 1e-6 && Math.abs(s.late - 1) < 1e-6); t('no GPU time', Number.isNaN(s.gpu));
t('only the last second', Math.abs(m.sum(1000).frames - 51) <= 1); m.frame(99999, 99999, 99999); t('a long absence is not a frame', m.sum().ms === 20);
const r = (fps, page = 3, gpu = NaN) => ({ fps, ms: 1000 / fps, slow: 1100 / fps, page, late: 0.2, gpu }), I = { width: 5120, height: 2880 }, is = (n, runs, want, info = I) => { const d = diagnose(runs, info, { people: 'Without people' }); t(n, d.cause === want && d.text.length > 10, d); return d; };
is('60 of 60', { shown: r(60), empty: r(60), half: r(60) }, 'fine'); is('100 of 120', { shown: r(100), empty: r(120), half: r(120) }, 'fine'); is('60 on a 120 Hz screen', { shown: r(60), empty: r(120), half: r(120) }, 'fine');
is('30 Hz display', { shown: r(30), empty: r(30), half: r(30) }, 'display'); is('pixels', { shown: r(31, 3, 30), empty: r(60), half: r(60, 3, 9) }, 'pixels');
is('page, whatever is drawn', { shown: r(28, 30), empty: r(33, 28), half: r(28, 30) }, 'page'); is('page, in drawing', { shown: r(25, 32), empty: r(60, 5), half: r(25, 32) }, 'page');
is('people', { shown: r(30, 4, 30), empty: r(60), half: r(33, 4, 28), people: r(55, 2, 14) }, 'part'); is('another program', { shown: r(30, 4, 8), empty: r(58), half: r(32, 4, 4) }, 'outside');
is('many things', { shown: r(30, 4, 31), empty: r(58), half: r(32, 4, 29) }, 'gpu'); is('software', { shown: r(8), empty: r(60), half: r(20) }, 'software', { ...I, software: true });
is('GPU time unknown', { shown: r(30), empty: r(60), half: r(31) }, 'gpu');
is('a slow page in a browser that stalls', { shown: r(4, 60), empty: r(3, 60), half: r(3, 60) }, 'page'); is('the page kept waiting by the chip', { shown: r(25, 32), empty: r(60), half: r(55, 12) }, 'pixels');
t('a covered window', is('covered', { shown: r(3, 2), empty: r(3, 1), half: r(3, 2) }, 'display').advice.includes('covered'));
is('the Air, full screen, face following waiting', { shown: r(15, 81.6, 68.5), empty: r(30, 25), half: r(29, 10, 12.2), camera: r(22, 8, 60) }, 'pixels', { width: 5934, height: 2340 });
t('the next limit', is('30 Hz, and many pixels', { shown: r(30, 2, 24), empty: r(30), half: r(30, 2, 10) }, 'display').advice.includes('about 42'));
t('longest steps', longest({ render: { sum: 10 }, me: { sum: 30 }, odd: { sum: 0.1 } }, 10).map((x) => x[0]).join() === 'your avatar,drawing the main view');
console.log(`${ok} of ${ok + bad} checks pass`); process.exit(bad ? 1 : 0);
