// The players between moves, and the king tipped over (Dave, 22 Dec; players.js).
//   node js/activities/chess/players.test.mjs
import { poseAt, eyesUp, boardSpot, tipWay } from './players.js';
let pass = 0, fail = 0; const ok = (c, what) => { if (c) pass++; else { fail++; console.log('FAILED:', what); } };
const T = 1.798e12;
// how they sit: all three, each for a while, none twice running, both sides not in step
const n = { lap: 0, head: 0, clasp: 0 }; let was = '', from = T, changes = 0, short = Infinity, long = 0, same = 0, N = 0;
for (let t = T; t < T + 590000; t += 250) {
  const p = poseAt('white', T, t); n[p]++; N++; if (p === poseAt('black', T, t)) same++;
  if (p !== was) { if (was && changes > 1) { short = Math.min(short, t - from); long = Math.max(long, t - from); } was = p; from = t; changes++; }
}
ok(Object.values(n).every((v) => v > 0.12 * N), `each way of sitting has its share: ${JSON.stringify(n)}`);
ok(short >= 13500 && long <= 32500, `held ${short} to ${long} ms`);
ok(same < 0.7 * N, `the two not in step (${same} of ${N})`);
ok(poseAt('white', T, T + 2000) === 'lap', 'the hands in the lap just after a move');
ok(typeof poseAt('black', null, T) === 'string' && poseAt('black', T - 1e9, T) === poseAt('black', null, T), 'no move yet, or one long ago: the same');
// their eyes: up now and then, mostly down; looked at, up soon
let up = 0, both = 0; for (let t = T; t < T + 3e6; t += 100) { const w = eyesUp('white', t), b = eyesUp('black', t); if (w) up++; if (w && b) both++; }
ok(up / 3e4 > 0.05 && up / 3e4 < 0.3, `looking up ${(up / 300).toFixed(1)}% of the time`); ok(both / up > 0.25, `met ${(100 * both / up).toFixed(0)}% of it`);
let quiet = T; while ([0, 500, 1500, 3000].some((d) => eyesUp('black', quiet + d) || eyesUp('white', quiet + d))) quiet += 1000;
ok(eyesUp('white', quiet + 1000, { white: quiet }) && !eyesUp('black', quiet + 200, { white: quiet }) && eyesUp('black', quiet + 1000, { white: quiet }), 'a visitor\'s look is met, a moment later');
ok(boardSpot('white', T).every((v) => Math.abs(v) <= 0.12), 'their eyes on the board');
// the king: room ahead, it lies away from its player; shut in all round, it leans on a neighbour; the push never comes from behind the board
const r = 0.0175, tall = 0.058, S = 0.05, at = (i, j) => ({ x: i * S, z: 0.175 + j * S, h: 0.05 }), k = [0.025, 0.175], put = (l) => l.map(([i, j]) => ({ ...at(i, j), x: k[0] + i * S }));
const free = tipWay(k, [], 1, r, tall); ok(free.d[1] === -1 && free.angle > 1.5, 'free: away from white');
const black = tipWay([0.025, -0.175], [], -1, r, tall); ok(black.d[1] === 1 && black.angle > 1.5, 'and away from black');
const shut = tipWay(k, put([[-1, 0], [1, 0], [-1, -1], [0, -1], [1, -1]]), 1, r, tall); ok(shut.angle > 0.25 && shut.angle < 1, `shut in: it leans ${(shut.angle * 57.3).toFixed(0)}°`);
const right = tipWay(k, put([[-1, 0], [-1, -1], [0, -1], [1, -1]]), 1, r, tall); ok(right.d[0] === 1 && right.hand === 'L', 'room to the right: pushed by the left hand');
console.log(`${pass} of ${pass + fail} checks pass`); process.exit(fail ? 1 : 0);
