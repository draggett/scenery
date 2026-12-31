// node js/arrive.test.mjs: people coming in together stand apart (js/arrive.js)
import { placeFor, places } from './arrive.js';
let n = 0, bad = 0; const t = (what, ok, got) => { n++; if (!ok) { bad++; console.log('FAIL', what, got ?? ''); } };
const gap = (l) => { let m = Infinity; l.forEach((p, i) => l.slice(0, i).forEach((q) => { m = Math.min(m, Math.hypot(p[0] - q[0], p[2] - q[2])); })); return m; }, at = [3, 1.5, -20];
const all = places(at, () => true); t('40 places, none within 0.9 m of another', all.length === 40 && gap(all) > 0.9, gap(all)); t('within 4.5 m, on the same floor', all.every((p) => Math.hypot(p[0] - 3, p[2] + 20) < 4.5 && p[1] === 1.5));
const few = places(at, (x) => x > 3 && x < 6); t('only where one can stand', few.length > 5 && few.every((p) => p[0] > 3 && p[0] < 6), few.length);
for (const first of [1, 37, 1000]) { const come = Array.from({ length: 20 }, (_, i) => placeFor(first + i, all)); t(`20 together from number ${first}`, gap(come) > 0.9, gap(come)); }
const there = [placeFor(8, all)], taken = (x, z) => there.some((p) => Math.hypot(p[0] - x, p[2] - z) < 0.75), next = [47, 48, 49, 50].map((i) => placeFor(i, all, taken)); t('someone there already: not on them, nor on the next to come', gap([...there, ...next]) > 0.75, gap([...there, ...next]));
t('no room at all', placeFor(3, []) === null && placeFor(3, all, () => true) === null);
console.log(`${n - bad} of ${n} ok`); process.exit(bad ? 1 : 0);
