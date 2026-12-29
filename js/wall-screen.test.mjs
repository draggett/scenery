// The wall display's sums and words (js/wall-screen.js); who may see what: py/test_screens.py.
import { fitted, closeUp, words } from './wall-screen.js';
let ok = 0, bad = 0; const check = (what, c) => { if (c) ok++; else { bad++; console.log('FAIL', what); } }, near = (a, b) => Math.abs(a - b) < 1e-6;
const half = [0.97, 0.5325];
for (const [W, H] of [[1920, 1080], [1000, 1000], [3440, 1440], [900, 1600]]) { const [a, b] = fitted(half, W, H); check(`${W} by ${H}: whole, its own shape`, a <= half[0] + 1e-9 && b <= half[1] + 1e-9 && near(a / b, W / H) && (near(a, half[0]) || near(b, half[1]))); }
for (const aspect of [0.46, 1, 1.6, 2.2]) {
  const s = { c: [5, 4, 3], n: [1, 0, 0], half }, v = closeUp(s, 1, aspect), t = Math.tan(0.5), d = v.eye[0] - s.c[0], up = (y) => (y - v.eye[1]) / (d * t);
  check(`all in sight at ${aspect}, room for the card under it`, half[0] / (d * t * aspect) <= 0.951 && up(s.c[1] + half[1]) < 1 && up(s.c[1] - half[1]) > -0.7);
}
check('mine: stop', words({ mine: true, watching: 2 }, true).buttons[0] === 'Stop sharing'); check('a tab: scrolled from here once allowed', words({ mine: true, scroll: 'ask' }, true).buttons[0] === 'Scroll it from here' && /wheel/.test(words({ mine: true, scroll: 'on' }, true).hint)); check("another's: mine instead", words({ by: { name: 'Ann' } }, true).buttons[0] === 'Share mine instead');
check('a phone can look, not share', words({}, false).buttons.length === 0 && /can.t share/.test(words({}, false).text)); check('the chooser is open: no buttons', !words({ busy: true }, true).buttons.length);
console.log(`wall-screen: ${ok} of ${ok + bad} checks pass`); process.exit(bad ? 1 : 0);
