// node js/pixel-pace.test.mjs: a pretend screen and graphics chip
import { PixelPace, LEAST } from './pixel-pace.js';
let ok = 0, bad = 0; const t = (n, c, x) => { if (c) ok++; else { bad++; console.error('FAIL', n, x ?? ''); } };
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
/** hz: the display's; mp: million pixels at full size; per: the chip's ms a million; other: ms of chip the scene's timing doesn't see; page: ms */
function run(K, secs, { hz, mp, per, other = 2, page = 3, pace = new PixelPace(), t0 = 0 }) {
  let now = t0, owed = 0, changes = 0, s = pace.scale, log = [], P = 1000 / hz; const end = t0 + secs * 1000; let n = 0, late = 0;
  while (now < end) { const g = (1.5 + per * mp * s * s) * (0.95 + 0.1 * rnd()), need = Math.max(g + other, page); owed += need; let k = Math.max(1, Math.ceil(owed / P - 0.02)); if (owed <= P) owed = 0; else owed -= k * P; if (owed < 0) owed = Math.max(owed, -P * 0.9);
    now += k * P; pace.gpu(g); const w = pace.frame(now, page, mp * 1e6); if (w !== s) { changes++; s = w; log.push([Math.round(now / 1000), +w.toFixed(2)]); } if (now > end - 10000) { n++; } }
  return { pace, s, changes, fps: n / 10, log, now };
}
let r = run('air, own screen', 60, { hz: 60, mp: 4.4, per: 1.3 }); t('keeps up: untouched', r.s === 1 && r.changes === 0, r);
r = run('30 Hz, keeps up', 60, { hz: 30, mp: 9, per: 1.5 }); t('30 Hz and keeping up: untouched', r.s === 1, r);
r = run('30 Hz full screen', 120, { hz: 30, mp: 15, per: 1.7, other: 14 }); t('30 Hz, full screen, struggling', r.s < 0.95 && r.s > 0.7 && r.fps > 28.5 && r.changes < 7, r);
r = run('60 Hz full screen', 180, { hz: 60, mp: 15, per: 1.4, other: 2 }); t('60 Hz, full screen', r.s >= LEAST && r.s < 0.9 && r.fps > 55 && r.changes < 10, r);
const back = run('window made small', 120, { hz: 60, mp: 3, per: 1.4, pace: r.pace, t0: r.now }); t('small again: full sharpness back', back.s === 1, back);
{ const n = run('again', 20, { hz: 60, mp: 15, per: 1.4, pace: back.pace, t0: back.now }); t('full screen again: lowered at once', n.log[0]?.[0] - back.now / 1000 < 1 && n.fps > 55, n); }
r = run('page', 60, { hz: 60, mp: 4, per: 1, page: 40 }); t('a slow page: untouched', r.s === 1, r);
r = run('phone', 60, { hz: 60, mp: 1.2, per: 20 }); t('a slow phone: a little lower', r.s < 1 && r.s > 0.8, r);
r = run('a quick phone', 60, { hz: 60, mp: 1.2, per: 8 }); t('a phone that keeps up: untouched', r.s === 1, r);
// (his report of 26 Dec, in the great hall: 36 ms at 1.9 million pixels, 10 at a quarter of them)
r = run('Chromebook Plus', 120, { hz: 60, mp: 1.9, per: 18.5 }); t('the Chromebook: lowered to about 0.8 million', r.s > 0.6 && r.s < 0.7 && r.fps > 28 && r.changes < 8, r);
r = run('hopeless', 60, { hz: 60, mp: 15, per: 9 }); t('never below the least', Math.abs(r.s - LEAST) < 1e-9 && r.changes < 6, r);
// a chip that slows more than its pixels say (the MacBook Air, full screen on 13.9 million: 68 ms, and 12 at a quarter of them), its times seldom told
{ const P = new PixelPace(); let now = 0, ch = 0, bad = 0, s = 1; const N = 300000; while (now < N) { const mp = 13.9 * s * s, g = mp > 9 ? 68 : mp > 6.5 ? 30 : 3.3 * mp, k = Math.max(1, Math.round((g + 6) / 33.3)); now += 33.3 * k; if (rnd() < 0.03) P.gpu(g); const w = P.frame(now, 5, 13.9e6); if (w !== s) { ch++; s = w; } if (now > 20000 && k > 1) bad += 33.3 * k; }
  t('the Air full screen: lowered, and seldom tried again', s < 0.75 && bad / N < 0.08, { s, ch, bad: bad / N }); }
const p = new PixelPace(); for (let i = 0; i < 400; i++) p.frame(i * 40, 3, 15e6); t('chip time not known: untouched', p.scale === 1);
console.log(`${ok} of ${ok + bad} checks pass`); process.exit(bad ? 1 : 0);
