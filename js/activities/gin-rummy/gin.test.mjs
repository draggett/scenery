// Gin rummy's rules, and whole games played by the computer against itself through the dealer.   node js/activities/gin-rummy/gin.test.mjs
import * as G from './gin.js';
import { CardTable } from '../../card-dealer.js';
let pass = 0, fail = 0; const ok = (c, what) => { if (c) pass++; else { fail++; console.log('FAILED:', what); } };
const card = (t) => 'SHDC'.indexOf(t.at(-1)) * 13 + ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'].indexOf(t.slice(0, -1)), H = (s) => s.split(' ').map(card);
ok(G.best(H('3S 4S 5S 5H 5D KC')).points === 17 && G.best(H('3S 4S 5S 5H 5D 5C KC')).points === 10, 'the 5 of spades goes where it saves most');
ok(G.best(H('AS 2S 3S 4S 5S 6S 7S 8S 9S 10S')).points === 0 && G.best(H('QS KS AS')).points === 21, 'a run of ten; the ace is low only');
{ const r = G.settle(H('3S 4S 5S 9H 9D 9C KS KH KD 2C'), H('6S 7S 9S 2H 2D 7C 8D JH QC AD')); ok(r.k.points === 2 && r.o.off.length === 3 && r.o.points === 2 + 2 + 7 + 8 + 10 + 10 + 1 && r.points === 38 && r.winner === 'knocker', `laid off 6, 7 and the 9 of spades: ${r.o.off} ${r.points}`); }
{ const r = G.settle(H('3S 4S 5S 9H 9D 9C KS KH QD AC').concat(), H('6S 7S 8S 2H 2D 2C AH AD AS 4H')); ok(r.k.points === 31, 'as laid'); }
{ const r = G.settle(H('3S 4S 5S 9H 9D 9C KS KH KD 8C'), H('6H 7H 8H 2H 2D 2C AH AD AS 4H')); ok(r.undercut && r.winner === 'other' && r.points === 25 + 4, `undercut: ${r.points}`); }
{ const r = G.settle(H('3S 4S 5S 9H 9D 9C KS KH KD KC'), H('6S 7S 8S 2H 2D 2C AH AD AS 4H')); ok(r.gin && r.points === 29 && !r.o.off.length, 'gin: nothing laid off'); }
ok(G.follow(null).phase === 'none', 'nothing dealt');
{ // by hand: the first card passed by both, then turns; wrong ones noticed
  const T = new CardTable(() => 0.37); T.do(1, 'Ann', { op: 'sit', seat: 'a', key: 'x' }); T.do(2, 'Bob', { op: 'sit', seat: 'b', key: 'y' });
  const go = (w, m) => T.do(w, '', { seat: w === 1 ? 'a' : 'b', seq: T.seq, ...m }), S = () => G.follow(T.view(null)), V = () => T.view(1);
  go(1, { op: 'deal', hands: ['a', 'b'], n: 10, note: JSON.stringify({ first: 'b', round: 3, score: { a: 12, b: 90 } }) });
  ok(S().phase === 'offer' && S().turn === 'b' && S().score.b === 90 && S().round === 3, 'dealt: Bob first');
  go(2, { op: 'say', note: 'pass' }); ok(S().turn === 'a' && S().phase === 'offer', 'then Ann may take it'); go(1, { op: 'say', note: 'pass' }); ok(S().phase === 'draw' && S().turn === 'b' && S().mustDraw, 'passed twice: Bob draws');
  go(2, { op: 'move', from: 'stock', to: 'b' }); ok(S().phase === 'throw' && S().left === 30 && T.stock.length === 30 && S().taken === null, 'a card drawn');
  go(2, { op: 'move', from: 'b', to: 'pile', card: T.hands.b[0] }); const top = T.pile.at(-1); go(1, { op: 'move', from: 'pile', to: 'a' }); ok(S().taken === top && S().turn === 'a' && !S().foul, 'the thrown card taken');
  go(1, { op: 'move', from: 'a', to: 'pile', card: top }); ok(/threw back/.test(S().foul?.what), 'and thrown back: not allowed'); go(1, { op: 'move', from: 'stock', to: 'a' }); ok(S().foul && V().hands.b === 10, 'nor out of turn');
}
{ // games between two of them: they end, and the cards and the score hold
  let rounds = 0, gins = 0, under = 0, none = 0, good = true, first = 0, games = 0, longest = 0; let seed = 11; const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  for (let g = 0; g < 25; g++) {
    const T = new CardTable(rnd); T.do(1, 'A', { op: 'sit', seat: 'a', key: 'x' }); T.do(2, 'B', { op: 'sit', seat: 'b', key: 'y' }); let S = G.follow(T.view(null)), n = 0;
    while (!S.won && n++ < 80) {
      if (T.do(1, 'A', { op: 'deal', seat: 'a', seq: T.seq, hands: ['a', 'b'], n: 10, note: G.nextDeal(S, rnd) })) good = false; S = G.follow(T.view(null)); let k = 0; const was = S.score;
      while (S.phase !== 'over' && k++ < 120) {
        const s = S.phase === 'knocked' ? G.other(S.knocker) : S.turn, w = s === 'a' ? 1 : 2, v = T.view(w), hand = v.hands[s];
        const D = S.phase === 'knocked' ? null : G.think(hand, S, v.pile.at(-1));
        const m = !D ? { op: 'show' } : D.take === 'pass' ? { op: 'say', note: 'pass' } : D.take ? { op: 'move', from: D.take, to: s } : { op: 'move', from: s, to: 'pile', card: D.throw, show: D.knock };
        const why = T.do(w, '', { seat: s, seq: T.seq, ...m }); if (why) { good = false; console.log(why, m); break; } S = G.follow(T.view(null)); if (S.foul) { good = false; console.log(S.foul); break; }
      }
      if (S.phase !== 'over') { good = false; break; }
      rounds++; longest = Math.max(longest, T.log.length); if (S.result.none) none++; else { gins += S.result.gin; under += !!S.result.undercut; first += S.result.winner === S.first; if (S.score.a + S.score.b - was.a - was.b !== S.result.points) good = false; }
      if (T.hands.a.length !== 10 || T.hands.b.length !== 10 || new Set([...T.hands.a, ...T.hands.b, ...T.stock, ...T.pile]).size !== 52) good = false;
    }
    if (S.won) games++;
  }
  ok(good && games === 25, `25 games: ${games} came to an end`); ok(none < rounds * 0.1 && gins > 0 && under > 0, 'and as they should');
  console.log(`${rounds} rounds in 25 games: ${gins} gins, ${under} undercut, ${none} without a winner; the longest had ${longest} moves; who went first won ${Math.round(100 * first / (rounds - none))}%`);
}
{ const t0 = performance.now(); for (let i = 0; i < 200; i++) G.think([...Array(11)].map((_, k) => (k * 7 + i) % 52), { ...G.follow(null), phase: 'throw', left: 20 }, 3); ok(performance.now() - t0 < 4000, 'quick enough'); console.log(`${((performance.now() - t0) / 200).toFixed(1)} ms to think`); }
console.log(`${pass} of ${pass + fail} checks pass`); if (fail) process.exit(1);
