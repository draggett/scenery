// The monk's engine (engine.js): node js/activities/chess/engine.test.mjs
import * as C from './chess-rules.js';
import { bestMove } from './engine.js';

let pass = 0, fail = 0;
const ok = (c, what) => { if (c) pass++; else { fail++; console.log('FAILED:', what); } };
const seeded = (n = 1) => () => ((n = (n * 16807) % 2147483647) / 2147483647);

// mate in one, modern: scholar's mate
let r = bestMove('e2e4 e7e5 f1c4 b8c6 d1h5 g8f6'.split(' '), 'modern', { level: 'strong', ms: 1500 });
ok(r.move === 'h5f7', `strong finds the mate: ${r.move}`);
r = bestMove('e2e4 e7e5 f1c4 b8c6 d1h5 g8f6'.split(' '), 'modern', { level: 'gentle', random: seeded(3) });
ok(r.move === 'h5f7', `gentle finds a mate in one too: ${r.move}`);
// a piece left for nothing is taken: white's knight on d5 is free
r = bestMove('b1c3 d7d5 c3d5'.split(' '), 'modern', { level: 'strong', ms: 1500 });
ok(r.move === 'd8d5', `strong takes the free knight: ${r.move}`);
// doesn't throw the queen away: after 1 e4 e5, Qh5 Nc6, the queen isn't left where a pawn takes it
r = bestMove('e2e4 e7e5 d1h5 b8c6 g1f3 g7g6'.split(' '), 'modern', { level: 'strong', ms: 1500 });
ok(r.move.startsWith('h5') && !['h5g6', 'h5h6'].includes(r.move), `strong saves the queen: ${r.move}`);

// medieval: whole games, gentle against strong, every move legal, and quick enough
for (const [w, b, seed] of [['strong', 'gentle', 5], ['gentle', 'strong', 9]]) {
  const rnd = seeded(seed), moves = []; let st = C.replay('medieval', []), slow = 0, legal = true;
  for (let ply = 0; ply < 60; ply++) {
    if (C.outcome(st)) break;
    const lv = ply % 2 ? b : w, t0 = Date.now(), m = bestMove(moves, 'medieval', { level: lv, ms: lv === 'strong' ? 700 : 400, random: rnd });
    slow = Math.max(slow, Date.now() - t0);
    if (!m || !C.find(st, m.move)) { legal = false; break; }
    moves.push(m.move); st = C.apply(st, m.move);
  }
  ok(legal, `medieval ${w} v ${b}: every move legal (${moves.length} plies)`);
  ok(slow < 1300, `each move within time: ${slow} ms at most`);
  const V = { P: 1, N: 3, B: 1, R: 5, Q: 2 }, mat = (c) => st.board.reduce((n, p) => n + (p && p[0] === c && p[1] !== 'K' ? V[p[1]] : 0), 0);
  const strongSide = w === 'strong' ? 'w' : 'b', o = C.outcome(st);
  console.log(`  ${w} v ${b}: ${moves.length} plies, material w ${mat('w')} b ${mat('b')}${o ? ', ' + o.why : ''}`);
  ok(o?.winner === strongSide || mat(strongSide) > mat(strongSide === 'w' ? 'b' : 'w'), `the strong side ahead or winning`);
}
r = bestMove([], 'medieval', { level: 'strong', ms: 600 });
ok(!!C.find(C.replay('medieval', []), r.move), `a medieval opening move: ${r.move} (depth ${r.depth}, ${r.nodes} nodes)`);
// no move when the game is over
ok(bestMove('f2f3 e7e5 g2g4 d8h4'.split(' '), 'modern') === null, 'no move after mate');
console.log(`${pass} of ${pass + fail} checks pass`);
