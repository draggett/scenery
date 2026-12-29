// The monk's chess (Dave, 20 Dec: "start on the computer opponent"): a small engine of our own over chess-rules.js, for
// both rule sets, so no outside engine (Stockfish is GPL) is needed. Alpha-beta search, deepened a ply at a time within a
// time allowance, with captures searched on to a quiet position; pieces valued as each game values them (the medieval
// fers and aufin are weak short-steppers, so they are worth little more than a pawn); a little for the middle, for pawns
// going forward, and in Alfonso's game for baring the other king. Two strengths:
//   gentle: two plies, and a choice among the moves near the best, so his games vary and he can be beaten
//   strong: as deep as the allowance lets (usually four or five plies medieval, three or four modern)
//   bestMove(moves, rules, { level, ms, random }) → { move: 'e2e4', score, depth, nodes } or null (no move)
//   think(moves, rules, opts) → a Promise of the same, from a worker thread where there is one (the page stays smooth)
import * as C from './chess-rules.js';

const VALUE = {
  modern: { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 0 },
  medieval: { P: 100, N: 330, B: 130, R: 520, Q: 180, K: 0 }      // (B: the aufin; Q: the fers)
};
const MATE = 100000;
const centre = new Int8Array(64).map((_, s) => { const f = s & 7, r = s >> 3; return Math.round(6 - 2 * (Math.abs(f - 3.5) + Math.abs(r - 3.5))); });   // (6 in the middle, −8 in a corner)

/** The position after a move, for searching: what chess-rules.js's moves() reads (board, turn, the pieces not yet moved,
 *  en passant, whether a man has been taken, who has been checked), without the game's record (its moves, the
 *  positions seen, the move counts), which apply() keeps and a search doesn't need. */
function play(st, m) {
  const b = st.board.slice(), p = b[m.from], c = p[0], took = !!b[m.to] || m.kind === 'ep';
  b[m.to] = m.promo ? c + m.promo.toUpperCase() : p; b[m.from] = '';
  if (m.kind === 'ep') b[m.to - (c === 'w' ? 8 : -8)] = '';
  let rook = -1;
  if (m.kind === 'castle') { const home = c === 'w' ? 0 : 56, k = m.to === home + 6; rook = home + (k ? 7 : 0); b[home + (k ? 5 : 3)] = b[rook]; b[rook] = ''; }
  const fresh = st.fresh.filter((s) => s !== m.from && s !== m.to && s !== rook);
  if (m.promo && st.opts.set === 'medieval') fresh.push(m.to);
  const n = { opts: st.opts, board: b, turn: c === 'w' ? 'b' : 'w', fresh, ep: m.kind === 'double' && st.opts.set === 'modern' ? (m.from + m.to) / 2 : -1, taken: st.taken || took, checked: st.checked };
  if (st.opts.kingLeap && C.inCheck(n)) n.checked = { ...(st.checked || { w: false, b: false }), [n.turn]: true };   // (only the king's leap asks)
  return n;
}

/** How good the position is for the side to move (centipawns). */
function evaluate(st) {
  const V = VALUE[st.opts.set] || VALUE.modern, med = st.opts.set === 'medieval';
  let score = 0, mine = 0, theirs = 0;
  for (let s = 0; s < 64; s++) {
    const p = st.board[s]; if (!p) continue;
    const side = p[0] === st.turn ? 1 : -1, t = p[1], r = s >> 3, ahead = p[0] === 'w' ? r : 7 - r;
    let v = V[t];
    if (t === 'N' || t === 'B' || t === 'Q') v += centre[s] * (t === 'N' ? 3 : 2);
    else if (t === 'P') v += ahead * (med ? 8 : 5) + (Math.abs((s & 7) - 3.5) < 2 ? 6 : 0);
    else if (t === 'K') v += -centre[s] * (pieceCount(st) > 10 ? 2 : -1);   // (tucked away early; to the middle once the board thins)
    score += side * v;
    if (t !== 'K') { if (side > 0) mine++; else theirs++; }
  }
  if (med && st.opts.bareKing) { if (!theirs && mine) score += 3000; if (!mine && theirs) score -= 3000; }
  return score;
}
const pieceCount = (st) => st.board.reduce((n, p) => n + (p && p[1] !== 'K' ? 1 : 0), 0);

/** Moves in a good order to search: the best line's move, then captures (the most for the least), then the rest. */
function ordered(st, list, first) {
  const V = VALUE[st.opts.set] || VALUE.modern;
  const key = (m) => (first && m.from === first.from && m.to === first.to && m.promo === first.promo ? 1e6 : 0)
    + (st.board[m.to] ? 10 * V[st.board[m.to][1]] - V[st.board[m.from][1]] / 10 + 1000 : 0) + (m.promo ? 900 : 0);
  return list.map((m) => [key(m), m]).sort((a, b) => b[0] - a[0]).map((x) => x[1]);
}

/** The end of the game, scored for the side to move when it has no moves (mate, or stalemate by these rules). */
function noMoves(st, ply) {
  if (C.inCheck(st)) return -MATE + ply;
  const o = st.opts;
  if (o.set === 'modern' || o.stalemate === 'draw') return 0;
  return o.stalemate === 'win' ? -MATE / 2 + ply : MATE / 2 - ply;      // ('win': the side that stalemated wins)
}

class Search {
  constructor(deadline) { this.deadline = deadline; this.nodes = 0; this.out = false; }
  time() { if ((++this.nodes & 255) === 0 && Date.now() > this.deadline) this.out = true; return this.out; }
  quiet(st, alpha, beta, ply, qd = 0) {
    if (this.time()) return 0;
    const stand = evaluate(st);
    if (stand >= beta) return stand;
    if (stand > alpha) alpha = stand;
    if (qd >= 4) return stand;
    const caps = ordered(st, C.moves(st).filter((m) => st.board[m.to] || m.promo || m.kind === 'ep'));
    for (const m of caps) {
      const v = -this.quiet(play(st, m), -beta, -alpha, ply + 1, qd + 1);
      if (this.out) return 0;
      if (v >= beta) return v;
      if (v > alpha) alpha = v;
    }
    return alpha;
  }
  node(st, depth, alpha, beta, ply, best) {
    if (this.time()) return 0;
    const list = C.moves(st);
    if (!list.length) return noMoves(st, ply);
    if (st.opts.set === 'medieval' && st.opts.bareKing) {
      const s = evaluate(st); if (Math.abs(s) >= 2500 && ply) return s > 0 ? MATE / 2 - ply : -MATE / 2 + ply;
    }
    if (depth <= 0) return this.quiet(st, alpha, beta, ply);
    let top = -Infinity;
    for (const m of ordered(st, list, ply === 0 ? best : null)) {
      const v = -this.node(play(st, m), depth - 1, -beta, -alpha, ply + 1, null);
      if (this.out) return 0;
      if (ply === 0) this.scores.push([m, v]);
      if (v > top) top = v;
      if (v > alpha && !(ply === 0 && this.wide)) alpha = v;   // (gentle: every first move scored in full, to choose among)
      if (alpha >= beta) break;
    }
    return top;
  }
}

/** The monk's move for the game so far, by these rules. */
export function bestMove(moves, rules, { level = 'gentle', ms = level === 'gentle' ? 400 : 1500, random = Math.random } = {}) {
  const st = C.replay(rules, moves), list = C.moves(st);
  if (!list.length || C.outcome(st)) return null;
  if (list.length === 1) return { move: C.text(list[0]), score: 0, depth: 0, nodes: 0 };
  const maxDepth = level === 'gentle' ? 2 : 8, deadline = Date.now() + ms;
  let done = null, best = null, nodes = 0;
  for (let depth = 1; depth <= maxDepth; depth++) {
    const S = new Search(deadline); S.scores = []; S.wide = level === 'gentle';
    const top = S.node(st, depth, -Infinity, Infinity, 0, best);
    nodes += S.nodes;
    if (S.out) break;                                             // (this depth unfinished: keep the last one done)
    const scores = S.scores.sort((a, b) => b[1] - a[1]);
    done = { scores, depth, top }; best = scores[0][0];
    if (Math.abs(top) > MATE / 2 - 100) break;                    // (a mate found: no need to look further)
  }
  if (!done) { const m = ordered(st, list)[0]; return { move: C.text(m), score: 0, depth: 0, nodes }; }
  let pick = done.scores[0];
  if (level === 'gentle') {
    // a choice among the moves within half a pawn of the best (never a mate missed, nor a piece thrown away for nothing)
    const near = done.scores.filter(([, v]) => v >= done.scores[0][1] - 50 && done.scores[0][1] < MATE / 2 - 100);
    if (near.length > 1) pick = near[Math.floor(random() * near.length)];
  }
  return { move: C.text(pick[0]), score: pick[1], depth: done.depth, nodes };
}

/** The monk's move worked out off the page's own thread where it can be (a module worker), else here. */
export function think(moves, rules, opts = {}) {
  if (typeof Worker === 'undefined') return Promise.resolve(bestMove(moves, rules, opts));
  return new Promise((ok) => {
    let w;
    try { w = new Worker(new URL('./engine-worker.js', import.meta.url), { type: 'module' }); } catch { ok(bestMove(moves, rules, opts)); return; }
    const done = (r) => { w.terminate(); ok(r); };
    w.onmessage = (e) => done(e.data);
    w.onerror = () => done(bestMove(moves, rules, opts));
    w.postMessage({ moves, rules, level: opts.level, ms: opts.ms });
  });
}
