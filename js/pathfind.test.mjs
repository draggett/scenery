// node js/pathfind.test.mjs: routes on a small world (js/pathfind.js, js/nav.js), its working arrays used again from one search to the next, and js/pixels.js spent()
import { Planner } from './pathfind.js';
import { Nav } from './nav.js';
import { share, spent } from './pixels.js';
let n = 0, bad = 0; const t = (what, ok, got) => { n++; if (!ok) { bad++; console.log('FAIL', what, got ?? ''); } };
const nav = new Nav(), long = (r) => { let d = 0; for (let i = 1; i < r.length; i++) d += Math.hypot(r[i].x - r[i - 1].x, r[i].z - r[i - 1].z); return d; };
nav.capsules.push({ a: [0, -9], b: [0, 3], r: 0.2 });                       // a wall, open past z = 3
nav.circles.push({ x: 4, z: 4, r: 0.5 });
const p = new Planner(nav, [[-8, 0, -6.5], [8, 3, 8]]);
const a = p.route([-3, 0, -4], [3, 0, -4]), first = JSON.stringify(a);
t('round the wall', a && long(a) > 14 && long(a) < 18, a && long(a)); t('past its end', a?.some((q) => q.z > 3));
t('ends where asked', a && a.at(-1).x === 3 && a.at(-1).z === -4);
t('too far for a sound', p.route([-3, 0, -4], [3, 0, -4], { maxCost: 8 }) === null);
for (let i = 0; i < 20; i++) p.route([-7 + i * 0.3, 0, -5], [6, 0, 7 - i * 0.4]);
t('the same again after other searches', JSON.stringify(p.route([-3, 0, -4], [3, 0, -4])) === first);
const s = p.route([-6, 0, 5], [-2, 0, 5]); t('straight where nothing stands', s?.length === 2, s?.length);
t('not into a tree', p.route([-6, 0, 5], [4, 0, 4])?.at(-1).x !== 4);
const x = new Uint8ClampedArray(64), kept = share(new Uint8ClampedArray(64)); spent(x, kept, null, undefined);
t('spent pixels given back', !x.buffer.transfer || (x.byteLength === 0 || x.buffer.byteLength === 0)); t('shared ones kept', kept.length === 64);
console.log(`${n - bad} of ${n} checks pass`); process.exit(bad ? 1 : 0);
