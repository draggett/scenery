// node js/hand-check.test.mjs: the hand checker's geometry
import { segSeg, surface } from './hand-check.js';
let n = 0, bad = 0; const near = (what, a, b, e = 1e-6) => { n++; if (!(a === b || Math.abs(a - b) < e)) { bad++; console.log('FAIL', what, a, b); } };
near('crossing', segSeg([-1, 0, 0], [1, 0, 0], [0, -1, 0.3], [0, 1, 0.3]), 0.3);
near('side by side', segSeg([0, 0, 0], [1, 0, 0], [0, 0.2, 0], [1, 0.2, 0]), 0.2);
near('end to end', segSeg([0, 0, 0], [1, 0, 0], [1.5, 0, 0], [2, 0, 0]), 0.5);
near('a point', segSeg([0, 0, 0], [0, 0, 0], [-1, 0.4, 0], [1, 0.4, 0]), 0.4);
near('past an end', segSeg([0, 0, 0], [1, 0, 0], [2, 1, 0], [2, 3, 0]), Math.SQRT2);
// a sleeve along x, 5 cm round, its cuff cut on the slant: from 20 cm on only the lower half
const pts = []; for (let i = 0; i <= 60; i++) for (let k = 0; k < 48; k++) { const x = i * 0.005, a = k / 48 * 2 * Math.PI, y = 0.05 * Math.cos(a), z = 0.05 * Math.sin(a); if (x < 0.2 || y < 0) pts.push([x, y, z]); }
const S = surface([0, 0, 0], [0.25, 0, 0], pts);
near('on the axis', S.depth([0.1, 0, 0]), 0.05, 1e-3); near('2 cm out', S.depth([0.1, 0.02, 0]), 0.03, 1e-3); near('outside', S.depth([0.1, 0.08, 0]), -0.03, 1e-3);
near('open above', S.depth([0.26, 0.03, 0]), -Infinity); near('cloth below', S.depth([0.26, -0.03, 0]), 0.02, 1e-3); near('past the cuff', S.depth([0.4, 0, 0]), -Infinity); near('behind the elbow', S.depth([-0.1, 0, 0]), -Infinity);
console.log(`${n - bad} of ${n} pass`); process.exit(bad ? 1 : 0);
