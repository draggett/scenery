// The chess rules box (docs/chess-activity-plan.md 4.2; Dave, 19 Dec: "Start stage 2"): what an activity script may
// ask of the board, and the one change it may make, worked out by chess-rules.js from the board's shared properties.
// Nothing here keeps state of its own, reads a clock or draws at random, so every page answers alike.
//
// The things it expects (in the package's objects.js):
//   board:  one; props moves (list of text, "e2e4"), rules (text: "modern" or "medieval"), white and black (the players'
//           names, "" for none), draw (who offered one), result (a resignation or an agreed draw), all shared
//   square: the 64 squares; fixed name ("e4")
//   piece:  the 32 pieces; fixed home (the square it starts on, "e2"): which piece is where is followed through the moves
//
// In a script:   need board allows visitor.chosen to square          (no else: the rules' reason is said)
//                board: move visitor.chosen to square
//                say "{board.turn} to move"      when board.outcome becomes …      if board is in check
import * as C from './chess-rules.js';

const SIDES = { w: 'white', b: 'black' };

/** The game as the board's properties make it: the state, which piece (by home square) stands on each square, and the
 * pieces taken, in order (their homes). The last few asked are kept, as every frame asks again. */
const games = new Map();
function game(B) { return position(B.get('moves') || [], B.get('rules') || 'modern'); }
export function position(moves, rules) {
  const key = `${rules}|${moves.join(' ')}`;
  if (games.has(key)) return games.get(key);
  const g = replayed(moves, rules);
  games.set(key, g); if (games.size > 8) games.delete(games.keys().next().value);
  return g;
}
function replayed(moves, rules) {
  let st = C.initial(rules);
  const taken = [];
  const at = st.board.map((p, s) => (p ? C.sqName(s) : null));     // (square → the home of the piece on it)
  for (const t of moves) {
    const m = C.find(st, t);
    if (!m) break;                                                   // (a move that isn't legal ends the replay there)
    if (m.kind === 'ep') { const s = st.turn === 'w' ? m.to - 8 : m.to + 8; taken.push(at[s]); at[s] = null; }
    else if (at[m.to]) taken.push(at[m.to]);
    if (m.kind === 'castle') { const home = st.turn === 'w' ? 0 : 56, kside = m.to === home + 6; at[home + (kside ? 5 : 3)] = at[home + (kside ? 7 : 0)]; at[home + (kside ? 7 : 0)] = null; }
    at[m.to] = at[m.from]; at[m.from] = null;
    if (m.promo) {
      // a pawn made a fers (or a queen): the side's own taken fers comes back from beside the board to stand on the
      // square, and the pawn is set aside in its place, as players do with a set that has one fers a side (Dave, 20
      // Dec: "take the captured fers back from the row"); with none taken, the pawn's own fers figure stands there
      // (a rook, bishop or knight made of it, by the modern rules: likewise one taken of that kind)
      const rank = st.turn === 'w' ? '1' : '8', i = taken.findIndex((h) => h[1] === rank && { q: 'd', r: 'ah', b: 'cf', n: 'bg' }[m.promo].includes(h[0]));
      if (i >= 0) { const [back] = taken.splice(i, 1); taken.push(at[m.to]); at[m.to] = back; }
    }
    st = C.apply(st, m);
  }
  return { st, at, moves, taken };
}
const squareOf = (B, g, piece) => { const s = g.at.indexOf(B.prop(piece, 'home')); return s; };
const sq = (B, square) => C.sqOf(B.prop(square, 'name'));
/** The move a piece to a square would be, or null; and why not. */
function moveOf(B, { piece, square }) {
  const g = game(B), from = squareOf(B, g, piece), to = sq(B, square);
  if (from < 0) return { g, why: 'That piece has been taken.' };
  const m = C.find(g.st, { from, to });
  return m ? { g, m } : { g, why: C.explain(g.st, from, to) || 'That move isn\'t allowed.' };
}

/** How it ended, in words: a resignation or an agreed draw, or the rules' end (mate, stalemate…), or "" while it goes on. */
function ended(B) { const r = B.get('result'); if (r) return r; const o = C.outcome(game(B).st); return o ? o.why : ''; }
/** The side a player has: "white", "black", "both" (playing themself) or "". */
function sideOf(B, name) { const w = B.get('white') === name, b = B.get('black') === name; return name && w && b ? 'both' : name && w ? 'white' : name && b ? 'black' : ''; }

export const box = {
  asks: {
    turn: { type: 'text', of: (B) => SIDES[game(B).st.turn] },
    outcome: { type: 'text', of: ended },
    /** Who is to move: the name of whoever plays the side to move, or "". */
    mover: { type: 'text', of: (B) => B.get(SIDES[game(B).st.turn]) || '' },
    'side on {square: square}': { type: 'text', of: (B, a) => { const p = game(B).st.board[sq(B, a.square)]; return p ? SIDES[p[0]] : ''; } },
    'piece on {square: square}': { type: 'piece', of: (B, a) => { const home = game(B).at[sq(B, a.square)]; return home ? B.things('piece').find((t) => B.prop(t, 'home') === home) ?? null : null; } },
    'side of player {name: text}': { type: 'text', of: (B, a) => sideOf(B, a.name) },
    'last move': { type: 'text', of: (B) => { const g = game(B), t = g.moves.at(-1); return t ? t : ''; } },
    'in-check': { type: 'yes/no', of: (B) => C.inCheck(game(B).st) },
    'allows {piece: piece} to {square: square}': { type: 'yes/no', of: (B, a) => !!moveOf(B, a).m, why: (B, a) => moveOf(B, a).why || null },
    /** Whether a player may move a piece now: it is on the board, of the side to move, and that side is theirs. */
    'lets {name: text} move {piece: piece}': { type: 'yes/no', of: (B, a) => { const g = game(B), s = squareOf(B, g, a.piece); return s >= 0 && !ended(B) && g.st.board[s][0] === g.st.turn && !!a.name && B.get(SIDES[g.st.turn]) === a.name; } },
    /** Would this move bring a pawn to the far end, with a choice of what it becomes? (Alfonso's makes a fers, always.) */
    'crowns {piece: piece} on {square: square}': { type: 'yes/no', of: (B, a) => { const { g, m } = moveOf(B, a); return !!m?.promo && g.st.opts.set === 'modern'; } },
    'has {piece: piece} on {square: square}': { type: 'yes/no', of: (B, a) => { const g = game(B); return squareOf(B, g, a.piece) === sq(B, a.square); } },
    'colour of {piece: piece}': { type: 'text', of: (B, a) => (B.prop(a.piece, 'home')[1] <= '2' ? 'white' : 'black') }
  },
  verbs: {
    'move {piece: piece} to {square: square}': {
      run(B, a) {
        const { g, m, why } = moveOf(B, a);
        if (!m) return why;
        if (ended(B)) return `The game is over: ${ended(B)}`;
        return { moves: [...g.moves, C.text(m)], draw: '' };      // (a move declines a draw offered)
      },
      refused: 'Someone else moved first'
    },
    'promote {piece: piece} to {square: square} as {kind: text}': {
      run(B, a) {
        const { g, m, why } = moveOf(B, a), to = { queen: 'q', rook: 'r', bishop: 'b', knight: 'n' }[a.kind];
        if (!m) return why;
        if (!m.promo || !to) return 'A pawn at the far end becomes a queen, a rook, a bishop or a knight';
        if (ended(B)) return `The game is over: ${ended(B)}`;
        return { moves: [...g.moves, C.text({ ...m, promo: to })], draw: '' };
      },
      refused: 'Someone else moved first'
    },
    'set up with {rules: text}': {
      run(B, a) { if (!(a.rules in C.PRESETS)) return `There are no "${a.rules}" rules: modern or medieval`; return { rules: a.rules, moves: [], draw: '', result: '' }; }
    },
    'resign {name: text}': {
      run(B, a) {
        const side = sideOf(B, a.name);
        if (!side) return 'Only a player can resign';
        if (ended(B)) return `The game is over: ${ended(B)}`;
        const loser = side === 'both' ? SIDES[game(B).st.turn] : side, winner = loser === 'white' ? 'black' : 'white';
        return { result: `${loser} resigns: ${winner} wins`, draw: '' };
      }
    },
    'agree a draw with {name: text}': {
      run(B, a) {
        if (!sideOf(B, a.name)) return 'Only a player can agree a draw';
        if (!B.get('draw') || B.get('draw') === a.name) return 'No draw has been offered to you';
        return { result: 'drawn by agreement', draw: '' };
      }
    }
  }
};
// (the questions' words: "turn", "outcome" and "last move" are read as board.turn, board.outcome; "last move" has a space,
//  so it is asked in words: say "{board last move}")
