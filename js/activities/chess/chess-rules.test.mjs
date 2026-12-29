// Checks of the chess rules (chess-rules.js): node js/activities/chess/chess-rules.test.mjs
// Modern chess by perft (the number of move sequences of a given length from well-known positions, as published on the
// Chess Programming Wiki); the medieval game by positions made for each of its rules and options.
import * as C from './chess-rules.js';

let n = 0, bad = 0; const ok = (c, t) => { n++; if (!c) { bad++; console.log('FAILED:', t); } };
const eq = (a, b, t) => ok(JSON.stringify(a) === JSON.stringify(b), `${t}: ${JSON.stringify(a)}, not ${JSON.stringify(b)}`);

function perft(st, d) { if (!d) return 1; let k = 0; for (const m of C.moves(st)) k += d === 1 ? 1 : perft(C.apply(st, m), d - 1); return k; }

// ---- modern chess: perft
const t0 = Date.now();
eq([1, 2, 3, 4].map((d) => perft(C.initial('modern'), d)), [20, 400, 8902, 197281], 'perft from the start');
const kiwi = C.fromFen('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', 'modern');
eq([1, 2, 3].map((d) => perft(kiwi, d)), [48, 2039, 97862], 'perft "Kiwipete" (castling, en passant, promotion)');
eq([1, 2, 3, 4].map((d) => perft(C.fromFen('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', 'modern'), d)), [14, 191, 2812, 43238], 'perft position 3 (en passant and pins)');
eq([1, 2, 3].map((d) => perft(C.fromFen('r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', 'modern'), d)), [6, 264, 9467], 'perft position 4');
eq([1, 2, 3].map((d) => perft(C.fromFen('rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', 'modern'), d)), [44, 1486, 62379], 'perft position 5');
console.log(`(perft in ${((Date.now() - t0) / 1000).toFixed(1)} s)`);

// ---- modern: the end of the game, notation, explanations
{
  const fool = C.replay('modern', ['f2f3', 'e7e5', 'g2g4', 'd8h4']);
  eq(C.outcome(fool), { result: '0-1', winner: 'b', why: 'checkmate: black wins' }, "fool's mate");
  eq(C.san(C.replay('modern', ['f2f3', 'e7e5', 'g2g4']), 'd8h4'), 'Qh4#', 'mate in notation');
  eq(C.outcome(C.fromFen('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1', 'modern'))?.why, 'stalemate: a draw', 'modern stalemate');
  eq(C.outcome(C.fromFen('8/8/4k3/8/8/3NK3/8/8 w - - 0 1', 'modern'))?.why, 'neither side can mate: a draw', 'king and knight against king');
  const rep = C.replay('modern', ['g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1', 'f6g8']);
  eq(C.outcome(rep)?.why, 'the same position three times: a draw', 'threefold repetition');
  eq(C.san(C.initial('modern'), 'g1f3'), 'Nf3', 'knight in notation');
  eq(C.explain(C.initial('modern'), 'e7', 'e5'), "It's white's move: the pawn on e7 is black's.", 'out of turn');
  eq(C.explain(C.initial('modern'), 'd1', 'd2'), 'Your own pawn is on d2.', 'own piece');
  eq(C.explain(C.initial('modern'), 'e2', 'e4'), null, 'a legal move explains nothing');
  ok(/^The king can't castle now/.test(C.explain(C.fromFen('4k3/8/8/8/8/8/8/4KB1R w K - 0 1', 'modern'), 'e1', 'g1')), 'castling blocked');
  const pin = C.fromFen('4k3/8/8/8/8/8/4R3/r3K3 w - - 0 1', 'modern');
  eq(C.explain(pin, 'e2', 'e3'), "Your king is in check, and that doesn't end it.", 'in check');
  const st = C.replay('modern', ['e2e4', 'e7e5']);
  eq(C.fen(st), 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq e6 0 2', 'FEN written');
  eq(C.replay('modern', JSON.parse(JSON.stringify(st.moves))).board, st.board, 'replayed from its moves (as shared)');
  let threw = ''; try { C.apply(st, 'e4e6'); } catch (e) { threw = e.message; }
  ok(/can't go there/.test(threw), `an illegal move throws why: ${threw}`);
}

// ---- the medieval game (Alfonso X, 1283, with the options)
const MED = 'medieval', plain = { set: 'medieval', fersLeap: false, kingLeap: false };
{
  const s0 = C.initial(MED), by = (st, from) => C.moves(st, from).map((m) => C.sqName(m.to)).sort();
  eq(C.moves(s0).length, 19, "Alfonso's: white has 19 first moves (8 pawns, 4 knights, 4 aufins, 3 fers leaps; no king's leap)");
  eq(C.moves(C.initial(plain)).length, 16, 'without the fers leap, 16');
  eq(C.moves(C.initial({ set: MED, kingLeap: true })).length, 24, "with the later Spanish king's leap, 24");
  eq(by(s0, 'c1'), ['a3', 'e3'], 'the aufin leaps two slantwise, over its own pawns');
  eq(by(s0, 'd1'), ['b3', 'd3', 'f3'], "the fers's first-move leap: to the third square, not onto its own pieces");
  eq(by(s0, 'e1'), [], "Alfonso's king doesn't leap (Murray p. 458)");
  const LUC = { set: MED, kingLeap: true };
  eq(by(C.initial(LUC), 'e1'), ['c3', 'd3', 'e3', 'f3', 'g3'], "Lucena's leap, to an empty square two away");
  const across = C.fromFen('4k3/8/8/8/8/8/3r4/4K3 w - - 0 1', LUC, [4]);   // (the rook on d2 watches d2, d3… and the second rank)
  eq(by(across, 'e1').filter((q) => q[1] === '3'), ['c3'], "the leap doesn't cross an attacked square: e3, f3, g3 cross the rook's second rank, d3 is on its file; c3 crosses only the rook's own square");
  const chk0 = C.fromFen('4k3/8/8/8/8/1N6/8/r3K3 w - - 0 1', LUC, [4, 60]);   // (the rook on a1 checks; the knight blocks on c1)
  ok(chk0.checked.w === true, 'a king that is checked is remembered');
  const chk1 = C.apply(C.apply(chk0, 'b3c1'), 'e8e7');
  ok(!C.inCheck(chk1) && !C.moves(chk1, 'e1').some((m) => m.kind === 'leap'), "a king once checked may not leap, though it hasn't moved (Lucena)");
  eq(C.explain(chk1, 'e1', 'e3'), 'The king may leap only if it has never been checked.', 'and why');
  eq(by(s0, 'e2'), ['e3'], 'a pawn steps one square, even at first');
  eq(by(C.initial({ set: MED, doubleStep: true }), 'e2'), ['e3', 'e4'], 'with the double step ("some are accustomed")');
  const tk = C.replay({ set: MED, doubleStep: true }, ['e2e4', 'd7d5', 'e4d5']);
  eq(by(tk, 'h7'), ['h6'], 'only until a piece has been taken (Murray p. 458)');
  eq(C.explain(tk, 'h7', 'h5'), 'A pawn may step two squares only until a piece has been taken.', 'and why');
  eq(C.replay({ set: MED, doubleStep: true }, ['e2e4']).ep, -1, 'no en passant');
  const f1 = C.replay(MED, ['d1d3', 'a7a6']);
  eq(by(f1, 'd3'), ['c4', 'e4'], 'a fers that has leapt only steps slantwise');
  eq(C.explain(f1, 'd3', 'd5'), 'The fers may leap only on its first move, and it has moved.', 'why the fers cannot leap twice');
  const take = C.fromFen('4k3/8/8/8/8/3p4/8/3QK3 w - - 0 1', MED);
  eq(by(take, 'd1'), ['b1', 'b3', 'c2', 'e2', 'f1', 'f3'], "the fers's leap can't take (d3 is black's)");
  const auf = C.fromFen('4k3/8/8/3p4/8/1B6/8/4K3 w - - 0 1', MED, []);
  eq(by(auf, 'b3'), ['d1', 'd5'], 'the aufin takes by its leap, and reaches only its own few squares');
  ok(C.moves(C.fromFen('4k3/8/8/8/8/8/8/R3K2R w KQ - 0 1', MED, [4, 0, 7])).every((m) => m.kind !== 'castle'), 'no castling');
  const kept = C.fromFen('4k3/P7/8/8/8/8/8/3QK3 w - - 0 1', MED, []);
  eq(C.moves(kept, 'a7').map(C.text), ['a7a8'], 'a side that still has its fers makes no new one: the pawn stays a pawn');
  eq(C.explain(C.apply(C.fromFen('4k3/P7/8/8/8/8/7p/3QK3 w - - 0 1', MED, []), 'a7a8'), 'a8', 'a8') , "It's black's move: the pawn on a8 is white's.", '(it is black to move)');
  const stuck = C.fromFen('P3k3/8/8/8/8/8/8/3QK3 w - - 0 1', MED, []);
  eq(C.moves(stuck, 'a8'), [], 'a pawn on the last rank goes no further');
  ok(/stays a pawn/.test(C.explain(stuck, 'a8', 'a7') || ''), `and why: ${C.explain(stuck, 'a8', 'b8')}`);
  eq(C.moves(C.fromFen('4k3/P7/8/8/8/8/8/3QK3 w - - 0 1', { set: MED, onlyWithoutFers: false }, []), 'a7').map(C.text), ['a7a8q'], 'unless the option is off');
  const promo = C.fromFen('4k3/P7/8/8/8/8/8/4K3 w - - 0 1', MED, []);
  eq(C.moves(promo, 'a7').map(C.text), ['a7a8q'], 'a pawn becomes a fers, and only a fers');
  eq(C.san(promo, 'a7a8q'), 'a8=F', 'the fers lettered F');
  const fresh = C.apply(promo, 'a7a8q');
  ok(fresh.fresh.includes(56), 'a new fers may leap on its first move (Murray p. 459, from the problems)');
  eq(C.explain(C.fromFen('4k3/8/8/8/8/8/8/2B1K3 w - - 0 1', MED, []), 'c1', 'd2'), "The aufin can't go there. The aufin (later the bishop) leaps exactly two squares slantwise, over anything between.", 'the aufin explained');
  eq(C.explain(s0, 'e2', 'e4'), 'In these rules a pawn steps one square at a time, even on its first move.', 'why no double step');
  const chk = C.fromFen('4k3/8/8/8/8/8/8/r3K3 w - - 0 1', MED);
  ok(!C.moves(chk, 'e1').some((m) => m.kind === 'leap'), 'the king may not leap out of check');
  eq(C.explain(C.fromFen('4k3/8/8/8/8/8/8/4K3 w - - 0 1', LUC, []), 'e1', 'e3'), 'The king may leap only on its first move, and it has moved.', 'why the king cannot leap later');
  eq(C.explain(s0, 'e1', 'e3'), "The king doesn't leap in these rules. The king steps one square any way. There is no castling.", "why Alfonso's king cannot leap");
  eq(C.san(s0, 'f1d3'), 'Ad3', 'the aufin lettered A');

  // the end of the game
  const mate = C.fromFen('k6R/7p/1K6/8/8/8/8/8 b - - 0 1', MED, []);
  eq(C.outcome(mate)?.why, 'checkmate: white wins', 'checkmate comes before anything else');
  const stale = '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1';           // (the fers on f7 and king on g6 leave black's king no move)
  const sm = (o) => C.outcome(C.fromFen(stale, { set: MED, ...o }, []));
  ok(C.moves(C.fromFen(stale, MED, [])).length === 0 && !C.inCheck(C.fromFen(stale, MED, [])), 'a medieval stalemate position');
  eq(sm({ stalemate: 'draw' }), { result: '½-½', winner: null, why: 'stalemate: a draw' }, 'stalemate a draw (the default)');
  eq(sm({ stalemate: 'win' })?.winner, 'w', 'stalemate a win for the side that stalemates');
  eq(sm({ stalemate: 'loss' })?.winner, 'b', 'stalemate a loss for the side that stalemates');
  const bare = C.fromFen('4k3/8/8/8/8/8/3R4/4K3 b - - 0 1', MED, []);
  eq(C.outcome(bare), { result: '1-0', winner: 'w', why: "black's king is bare: white wins" }, 'a bare king loses');
  eq(C.outcome(C.fromFen('4k3/8/8/8/8/8/3R4/4K3 b - - 0 1', { set: MED, bareKing: false }, [])), null, 'unless the option is off');
  const back = C.fromFen('8/8/8/8/8/4k3/3R4/K7 b - - 0 1', MED, []);   // (black's king can take the last rook at once)
  eq(C.outcome(back), null, 'a king bared that can bare the other at once plays on');
  eq(C.outcome(C.apply(back, 'e3d2')), { result: '½-½', winner: null, why: 'both kings bare: a draw' }, 'and if it does, a draw');
  eq(C.outcome(C.apply(back, 'e3f3')), { result: '1-0', winner: 'w', why: "black's king is bare: white wins" }, 'and if it does not, a loss');
  ok(C.outcome(C.initial(MED)) === null, 'the start is no end');
}

// options made whole
eq(C.optionsOf('medieval'), C.PRESETS.medieval, 'the medieval preset');
eq(C.optionsOf({ set: 'medieval', stalemate: 'odd', fersLeap: 'yes' }), C.PRESETS.medieval, 'odd options put right');
eq(C.optionsOf({ set: 'nonsense' }), { set: 'modern' }, 'anything else is modern');
eq(C.nameOf('B', 'medieval'), 'aufin', 'period names');

// where a piece could go, whoever's move it is
{
  const at = (st, s) => C.reach(st, s).map(C.sqName).sort().join(' '), st = C.initial('modern');
  eq(at(st, 'g8'), 'f6 h6', 'black\'s knight, on white\'s move');
  eq(at(st, 'e2'), 'e3 e4', 'white\'s pawn, on its own');
  eq(at(st, 'e4'), '', 'a blank square');
  eq(st.turn, 'w', 'the game left as it was');
  eq(at(C.replay('modern', ['e2e4', 'd7d5']), 'd5'), 'd4 e4', 'a pawn\'s capture shown');
  eq(at(C.replay('modern', ['e2e4', 'e7e5', 'f1b5', 'a7a6', 'b5d7']), 'd7'), 'b5 c6 c8 e6 e8 f5 g4 h3 a4'.split(' ').sort().join(' '), 'a piece giving check');
}

console.log(`${n - bad} of ${n} checks pass`);
process.exit(bad ? 1 : 0);
