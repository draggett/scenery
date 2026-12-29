// The rules of chess for the chess activity (notes/chess-activity-plan.md, stage 1; Dave, 19 Dec: "Start stage 1"): modern
// chess, and the medieval game as Alfonso X's Libro de los juegos (1283) describes it, with options where practice varied.
// Pure functions of a state that is plain data (JSON), so every page that replays the same moves agrees: no clock, no
// random, no world. The activity's script asks these through the rules box (the plan's section 4.2).
//
//   initial(options) → state          moves(state, from?) → legal moves     apply(state, move) → the next state
//   outcome(state) → null | { result, winner, why }      explain(state, from, to) → why not, in words (null: it's legal)
//   san(state, move) → "Nf3"          replay(options, ["e2e4", …]) → state      fromFen(fen, options), fen(state)
//
// Squares are 0..63, a1 = 0, b1 = 1, … h8 = 63; a piece is "wK", "bP" and so on. In the medieval game "Q" is the fers and
// "B" the aufin: the same squares at the start, other moves. A move is { from, to, promo?, kind? } (kind: castle, ep,
// double, leap); written as "e2e4", "e7e8q".
//
// The medieval rules as Murray reads Alfonso (A History of Chess, 1913, pp. 457–460; Dave, 19 Dec: "a check against
// Murray"): the fers steps one square aslant, and on its first move may leap to the third square, straight or aslant, over
// a piece between, but not to take (a fers made from a pawn may leap too, as Alfonso's problems show); the aufin leaps to
// the third square aslant; the king steps one square, with no leap; a pawn may step to the third square at first only
// where "some are accustomed", and only until a piece has been taken; a pawn becomes a fers only once its side's fers
// is lost (else it stays a pawn on the last rank). Alfonso says nothing of stalemate or the bare king: those are options,
// as is the king's leap of the later Spanish rules (Lucena, c. 1497: on its first move, to an empty third square, if it
// has never been checked and does not cross an attacked square).

export const PRESETS = {
  modern: { set: 'modern' },
  medieval: { set: 'medieval', fersLeap: true, kingLeap: false, doubleStep: false, onlyWithoutFers: true, stalemate: 'draw', bareKing: true }
};

/** Options made whole: a preset's name, or options over the medieval preset; unknown values put right. */
export function optionsOf(o = 'modern') {
  if (typeof o === 'string') o = PRESETS[o] || PRESETS.modern;
  if (o.set !== 'medieval') return { set: 'modern' };
  const m = PRESETS.medieval;
  return {
    set: 'medieval',
    fersLeap: typeof o.fersLeap === 'boolean' ? o.fersLeap : m.fersLeap,
    kingLeap: typeof o.kingLeap === 'boolean' ? o.kingLeap : m.kingLeap,
    doubleStep: typeof o.doubleStep === 'boolean' ? o.doubleStep : m.doubleStep,
    onlyWithoutFers: typeof o.onlyWithoutFers === 'boolean' ? o.onlyWithoutFers : m.onlyWithoutFers,
    stalemate: ['draw', 'win', 'loss'].includes(o.stalemate) ? o.stalemate : m.stalemate,
    bareKing: typeof o.bareKing === 'boolean' ? o.bareKing : m.bareKing
  };
}

const FILES = 'abcdefgh';
export const sqName = (s) => FILES[s & 7] + ((s >> 3) + 1);
export const sqOf = (n) => (/^[a-h][1-8]$/.test(n) ? FILES.indexOf(n[0]) + 8 * (+n[1] - 1) : -1);
const at = (f, r) => (f >= 0 && f < 8 && r >= 0 && r < 8 ? r * 8 + f : -1);
const other = (c) => (c === 'w' ? 'b' : 'w');
const SIDE = { w: 'white', b: 'black' };

const NAMES = {
  modern: { K: 'king', Q: 'queen', R: 'rook', B: 'bishop', N: 'knight', P: 'pawn' },
  medieval: { K: 'king', Q: 'fers', R: 'rook', B: 'aufin', N: 'knight', P: 'pawn' }
};
const LETTERS = { modern: { K: 'K', Q: 'Q', R: 'R', B: 'B', N: 'N' }, medieval: { K: 'K', Q: 'F', R: 'R', B: 'A', N: 'N' } };
/** A piece's name under these rules: "the aufin". */
export const nameOf = (type, opts) => NAMES[optionsOf(opts).set][type];
/** How a piece moves under these rules, in a sentence (for cards, and for why a move can't be made). */
export function describe(type, opts) {
  const o = optionsOf(opts), med = o.set === 'medieval';
  switch (type) {
    case 'K': return med ? `The king steps one square any way${o.kingLeap ? '; on its first move, if it has never been checked, it may instead leap to an empty square two away, not across an attacked square (the later Spanish rule)' : ''}. There is no castling.` : 'The king steps one square any way, or castles.';
    case 'Q': return med ? `The fers (later the queen) steps one square slantwise${o.fersLeap ? '; on its first move it may instead leap to the third square, straight or slantwise, over anything between, but not to take' : ''}.` : 'The queen goes any distance straight or slantwise.';
    case 'R': return 'The rook goes any distance straight, along a rank or a file.';
    case 'B': return med ? 'The aufin (later the bishop) leaps exactly two squares slantwise, over anything between.' : 'The bishop goes any distance slantwise.';
    case 'N': return 'The knight leaps two squares one way and one square to the side, over anything between.';
    case 'P': return med ? `The pawn steps one square forward${o.doubleStep ? ' (two on its first move, until a piece has been taken)' : ''} and takes one square forward slantwise; at the far side it becomes a fers${o.onlyWithoutFers ? ', if its side has lost its fers' : ''}.` : 'The pawn steps one square forward, two on its first move, takes one square forward slantwise (or in passing), and at the far side becomes any piece.';
  }
  return '';
}

const START = ['wR', 'wN', 'wB', 'wQ', 'wK', 'wB', 'wN', 'wR', ...Array(8).fill('wP'), ...Array(32).fill(''), ...Array(8).fill('bP'), 'bR', 'bN', 'bB', 'bQ', 'bK', 'bB', 'bN', 'bR'];

/** The game at its start. fresh: the squares of pieces that haven't moved (castling, first moves and leaps). */
export function initial(options) {
  const opts = optionsOf(options), board = START.slice();
  const fresh = board.map((p, s) => (p ? s : -1)).filter((s) => s >= 0);
  const st = { opts, board, turn: 'w', fresh, ep: -1, half: 0, full: 1, checked: { w: false, b: false }, taken: false, moves: [], keys: [] };
  st.keys = [keyOf(st)];
  return st;
}

const KNIGHT = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const KING = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
const ORTH = [[1, 0], [0, 1], [-1, 0], [0, -1]], DIAG = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
const AUFIN = [[2, 2], [-2, 2], [-2, -2], [2, -2]];
const FERS_LEAP = [[2, 2], [-2, 2], [-2, -2], [2, -2], [2, 0], [-2, 0], [0, 2], [0, -2]];
const KING_LEAP = [];
for (let df = -2; df <= 2; df++) for (let dr = -2; dr <= 2; dr++) if (Math.max(Math.abs(df), Math.abs(dr)) === 2) KING_LEAP.push([df, dr]);

/** Is square s attacked by side `by`? (Leaps that can't take don't attack.) */
export function attacked(board, s, by, opts) {
  const f = s & 7, r = s >> 3, med = optionsOf(opts).set === 'medieval';
  const is = (q, types) => { const p = q >= 0 && board[q]; return p && p[0] === by && types.includes(p[1]); };
  const pr = by === 'w' ? r - 1 : r + 1;                 // (a pawn of `by` stands a rank behind, as it sees it)
  if (is(at(f - 1, pr), 'P') || is(at(f + 1, pr), 'P')) return true;
  for (const [a, b] of KNIGHT) if (is(at(f + a, r + b), 'N')) return true;
  for (const [a, b] of KING) if (is(at(f + a, r + b), 'K')) return true;
  const slide = (dirs, types) => {
    for (const [a, b] of dirs) for (let k = 1; ; k++) { const q = at(f + a * k, r + b * k); if (q < 0) break; if (board[q]) { if (is(q, types)) return true; break; } }
    return false;
  };
  if (med) {
    if (slide(ORTH, 'R')) return true;
    for (const [a, b] of AUFIN) if (is(at(f + a, r + b), 'B')) return true;
    for (const [a, b] of DIAG) if (is(at(f + a, r + b), 'Q')) return true;
    return false;
  }
  return slide(ORTH, 'RQ') || slide(DIAG, 'BQ');
}

const kingOf = (board, c) => board.indexOf(c + 'K');
/** Is the side to move in check? */
export const inCheck = (st) => { const k = kingOf(st.board, st.turn); return k >= 0 && attacked(st.board, k, other(st.turn), st.opts); };

/** The moves of side c that its pieces can make, before asking whether its king is left in check. */
function pseudo(st, only = -1) {
  const { board, opts } = st, c = st.turn, med = opts.set === 'medieval', out = [];
  const fresh = new Set(st.fresh);
  const add = (from, to, kind) => out.push(kind ? { from, to, kind } : { from, to });
  for (let s = 0; s < 64; s++) {
    if (only >= 0 && s !== only) continue;
    const p = board[s]; if (!p || p[0] !== c) continue;
    const f = s & 7, r = s >> 3, t = p[1];
    const can = (q) => q >= 0 && (!board[q] || board[q][0] !== c);
    const steps = (dirs, kind) => { for (const [a, b] of dirs) { const q = at(f + a, r + b); if (can(q)) add(s, q, kind); } };
    const leaps = (dirs, kind) => { for (const [a, b] of dirs) { const q = at(f + a, r + b); if (q >= 0 && !board[q]) add(s, q, kind); } };   // (to an empty square only)
    const slide = (dirs) => { for (const [a, b] of dirs) for (let k = 1; ; k++) { const q = at(f + a * k, r + b * k); if (q < 0) break; if (!board[q]) add(s, q); else { if (board[q][0] !== c) add(s, q); break; } } };
    if (t === 'N') steps(KNIGHT);
    else if (t === 'R') slide(ORTH);
    else if (t === 'B') { if (med) steps(AUFIN); else slide(DIAG); }
    else if (t === 'Q') { if (med) { steps(DIAG); if (opts.fersLeap && fresh.has(s)) leaps(FERS_LEAP, 'leap'); } else slide([...ORTH, ...DIAG]); }
    else if (t === 'K') {
      steps(KING);
      if (fresh.has(s) && !attacked(board, s, other(c), opts)) {
        if (med) {
          if (opts.kingLeap && !st.checked?.[c]) for (const [a, b] of KING_LEAP) {
            const q = at(f + a, r + b); if (q < 0 || board[q]) continue;
            // (not across an attacked square: the one between, or for a knight's leap one of the two beside the way)
            const ways = Math.abs(a) === Math.abs(b) || !a || !b ? [[Math.sign(a), Math.sign(b)]] : Math.abs(a) === 2 ? [[Math.sign(a), 0], [Math.sign(a), Math.sign(b)]] : [[0, Math.sign(b)], [Math.sign(a), Math.sign(b)]];
            if (ways.some(([x, y]) => !attacked(board, at(f + x, r + y), other(c), opts))) add(s, q, 'leap');
          }
        }
        else {
          const home = c === 'w' ? 0 : 56;
          if (s === home + 4) {
            if (fresh.has(home + 7) && board[home + 7] === c + 'R' && !board[home + 5] && !board[home + 6] && !attacked(board, home + 5, other(c), opts)) add(s, home + 6, 'castle');
            if (fresh.has(home) && board[home] === c + 'R' && !board[home + 1] && !board[home + 2] && !board[home + 3] && !attacked(board, home + 3, other(c), opts)) add(s, home + 2, 'castle');
          }
        }
      }
    } else if (t === 'P') {
      const dir = c === 'w' ? 1 : -1, last = c === 'w' ? 7 : 0, startRank = c === 'w' ? 1 : 6;
      const may = !med || !opts.onlyWithoutFers || !board.includes(c + 'Q');   // (Alfonso: only once its side's fers is lost)
      const promos = (from, to) => { if ((to >> 3) === last && may) { for (const pr of med ? ['q'] : ['q', 'r', 'b', 'n']) out.push({ from, to, promo: pr }); } else add(from, to); };
      const one = at(f, r + dir);
      if (one >= 0 && !board[one]) {
        promos(s, one);
        const two = at(f, r + 2 * dir);
        if (r === startRank && (!med || (opts.doubleStep && !st.taken)) && two >= 0 && !board[two]) add(s, two, 'double');
      }
      for (const a of [-1, 1]) {
        const q = at(f + a, r + dir); if (q < 0) continue;
        if (board[q] && board[q][0] !== c) promos(s, q);
        else if (!med && q === st.ep) add(s, q, 'ep');
      }
    }
  }
  return out;
}

/** The board after a move (nothing else). */
function moved(st, m) {
  const b = st.board.slice(), p = b[m.from], c = p[0];
  b[m.to] = m.promo ? c + m.promo.toUpperCase() : p; b[m.from] = '';
  if (m.kind === 'ep') b[m.to - (c === 'w' ? 8 : -8)] = '';
  if (m.kind === 'castle') { const home = c === 'w' ? 0 : 56, kside = m.to === home + 6; b[home + (kside ? 5 : 3)] = b[home + (kside ? 7 : 0)]; b[home + (kside ? 7 : 0)] = ''; }
  return b;
}

/** The legal moves of the side to move (from one square, if given). */
export function moves(st, from = -1) {
  if (typeof from === 'string') from = sqOf(from);
  const c = st.turn;
  return pseudo(st, from).filter((m) => { const b = moved(st, m), k = kingOf(b, c); return k < 0 || !attacked(b, k, other(c), st.opts); });
}

/** Where the piece on a square could go: its legal moves, or, for a piece of the side not to move, those it would have if it
 * were that side's turn (the squares, each once). Of the side giving check, the king's square is among them. */
export function reach(st, from) {
  if (typeof from === 'string') from = sqOf(from);
  const p = st.board[from]; if (!p) return [];
  return [...new Set(moves(p[0] === st.turn ? st : { ...st, turn: p[0], ep: -1 }, from).map((m) => m.to))];
}

/** A move written "e2e4" or "e7e8q", or { from, to, promo }, as the legal move it names (or null). */
export function find(st, mv) {
  const m = typeof mv === 'string' ? { from: sqOf(mv.slice(0, 2)), to: sqOf(mv.slice(2, 4)), promo: mv[4] } : mv;
  const L = moves(st, m.from).filter((x) => x.to === m.to);
  return L.find((x) => (x.promo || '') === (m.promo || (x.promo ? 'q' : ''))) || null;
}
export const text = (m) => sqName(m.from) + sqName(m.to) + (m.promo || '');

function keyOf(st) {
  const fresh = new Set(st.fresh), castle = st.opts.set === 'modern' ? [0, 7, 56, 63].filter((s) => fresh.has(s) && fresh.has(s < 8 ? 4 : 60)).join(',') : st.fresh.filter((s) => /[KQ]/.test(st.board[s])).join(',');
  return `${st.board.map((p) => p || '.').join('')}|${st.turn}|${castle}|${st.ep}`;
}

/** The state after a legal move (written or found); throws if it isn't one. */
export function apply(st, mv) {
  const m = find(st, mv); if (!m) throw new Error(explain(st, typeof mv === 'string' ? sqOf(mv.slice(0, 2)) : mv.from, typeof mv === 'string' ? sqOf(mv.slice(2, 4)) : mv.to) || 'not a legal move');
  const board = moved(st, m), took = !!st.board[m.to] || m.kind === 'ep', pawn = st.board[m.from][1] === 'P';
  const gone = new Set([m.from, m.to]); if (m.kind === 'castle') { const home = st.turn === 'w' ? 0 : 56; gone.add(m.to === home + 6 ? home + 7 : home); }
  const fresh = st.fresh.filter((s) => !gone.has(s));
  if (m.promo && st.opts.set === 'medieval') fresh.push(m.to);   // (a new fers may leap on its first move: Murray p. 459)
  const n = { opts: st.opts, board, turn: other(st.turn), fresh: fresh.sort((a, b) => a - b), ep: m.kind === 'double' && st.opts.set === 'modern' ? (m.from + m.to) / 2 : -1,
    half: took || pawn ? 0 : st.half + 1, full: st.full + (st.turn === 'b' ? 1 : 0), checked: { ...(st.checked || { w: false, b: false }) }, taken: !!st.taken || took, moves: [...st.moves, text(m)], keys: st.keys };
  if (inCheck(n)) n.checked[n.turn] = true;
  n.keys = took || pawn ? [keyOf(n)] : [...st.keys, keyOf(n)];
  return n;
}

/** A game replayed from its moves. */
export function replay(options, list = []) { let st = initial(options); for (const m of list) st = apply(st, m); return st; }

const pieces = (board, c) => board.filter((p) => p && p[0] === c && p[1] !== 'K');
/** How the game stands: null while it goes on, else { result: '1-0' | '0-1' | '½-½', winner: 'w' | 'b' | null, why }. */
export function outcome(st) {
  const T = st.turn, P = other(T), o = st.opts, legal = moves(st);
  const win = (c, why) => ({ result: c === 'w' ? '1-0' : '0-1', winner: c, why }), draw = (why) => ({ result: '½-½', winner: null, why });
  if (!legal.length) {
    if (inCheck(st)) return win(P, `checkmate: ${SIDE[P]} wins`);
    if (o.set === 'modern' || o.stalemate === 'draw') return draw('stalemate: a draw');
    return o.stalemate === 'win' ? win(P, `stalemate: ${SIDE[P]}, who stalemated, wins`) : win(T, `stalemate: ${SIDE[T]}, stalemated, wins`);
  }
  if (o.set === 'medieval') {
    if (o.bareKing) {
      const nT = pieces(st.board, T), nP = pieces(st.board, P);
      if (!nT.length && !nP.length) return draw('both kings bare: a draw');
      if (!nT.length) {
        const last = nP.length === 1 && legal.some((m) => st.board[m.to] && st.board[m.to][0] === P);
        if (!last) return win(P, `${SIDE[T]}'s king is bare: ${SIDE[P]} wins`);
      }
      if (!nP.length) return win(T, `${SIDE[P]}'s king is bare: ${SIDE[T]} wins`);
    }
    return null;
  }
  if (st.half >= 100) return draw('fifty moves without a capture or a pawn move: a draw');
  const k = st.keys.at(-1); if (st.keys.filter((x) => x === k).length >= 3) return draw('the same position three times: a draw');
  const all = st.board.filter((p) => p && p[1] !== 'K');
  if (!all.length || (all.length === 1 && /[BN]/.test(all[0][1]))) return draw('neither side can mate: a draw');
  return null;
}

/** Why the side to move can't move from one square to another, in words; null if it can. */
export function explain(st, from, to) {
  if (typeof from === 'string') from = sqOf(from); if (typeof to === 'string') to = sqOf(to);
  const p = st.board[from], o = st.opts;
  if (!p) return `There's no piece on ${sqName(from)}.`;
  const name = nameOf(p[1], o);
  if (p[0] !== st.turn) return `It's ${SIDE[st.turn]}'s move: the ${name} on ${sqName(from)} is ${SIDE[p[0]]}'s.`;
  if (from === to) return null;
  if (moves(st, from).some((m) => m.to === to)) return null;
  const q = st.board[to];
  if (q && q[0] === p[0]) return `Your own ${nameOf(q[1], o)} is on ${sqName(to)}.`;
  if (pseudo(st, from).some((m) => m.to === to)) return inCheck(st) ? `Your king is in check, and that doesn't end it.` : `That would leave your king in check.`;
  const df = (to & 7) - (from & 7), dr = (to >> 3) - (from >> 3), fresh = st.fresh.includes(from);
  if (o.set === 'medieval') {
    if (p[1] === 'Q' && Math.max(Math.abs(df), Math.abs(dr)) === 2 && (Math.abs(df) === Math.abs(dr) || !df || !dr)) {
      if (!o.fersLeap) return `The fers doesn't leap in these rules. ${describe('Q', o)}`;
      if (!fresh) return 'The fers may leap only on its first move, and it has moved.';
      if (q) return 'The fers can\'t take with its leap: the square must be empty.';
    }
    if (p[1] === 'K' && Math.max(Math.abs(df), Math.abs(dr)) === 2) {
      if (!o.kingLeap) return `The king doesn't leap in these rules. ${describe('K', o)}`;
      if (!fresh) return 'The king may leap only on its first move, and it has moved.';
      if (q) return 'The king can\'t take with its leap: the square must be empty.';
      if (st.checked?.[p[0]] || inCheck(st)) return 'The king may leap only if it has never been checked.';
      return 'The king can\'t leap across a square the other side attacks.';
    }
    if (p[1] === 'P' && Math.abs(dr) === 2 && !df && !o.doubleStep) return 'In these rules a pawn steps one square at a time, even on its first move.';
    if (p[1] === 'P' && Math.abs(dr) === 2 && !df && st.taken) return 'A pawn may step two squares only until a piece has been taken.';
    if (p[1] === 'P' && ((p[0] === 'w' && (from >> 3) === 7) || (p[0] === 'b' && (from >> 3) === 0))) return 'This pawn has reached the far side, but its side still has its fers, so it stays a pawn and can go no further.';
  } else if (p[1] === 'K' && Math.abs(df) === 2 && !dr) {
    return fresh ? 'The king can\'t castle now: the squares between must be empty, the rook unmoved, and the king not in check, nor passing through it.' : 'The king can\'t castle: it has moved.';
  }
  return `The ${name} can't go there. ${describe(p[1], o)}`;
}

/** A move in standard notation (the medieval pieces lettered F for the fers and A for the aufin). */
export function san(st, mv) {
  const m = find(st, mv); if (!m) return '?';
  const p = st.board[m.from], t = p[1], L = LETTERS[st.opts.set];
  let s;
  if (m.kind === 'castle') s = (m.to & 7) === 6 ? 'O-O' : 'O-O-O';
  else {
    const takes = !!st.board[m.to] || m.kind === 'ep';
    if (t === 'P') s = (takes ? FILES[m.from & 7] + 'x' : '') + sqName(m.to) + (m.promo ? '=' + L[m.promo.toUpperCase()] : '');
    else {
      const rivals = moves(st).filter((x) => x.to === m.to && x.from !== m.from && st.board[x.from] === p);
      let dis = '';
      if (rivals.length) { const sameFile = rivals.some((x) => (x.from & 7) === (m.from & 7)), sameRank = rivals.some((x) => (x.from >> 3) === (m.from >> 3)); dis = !sameFile ? FILES[m.from & 7] : !sameRank ? String((m.from >> 3) + 1) : sqName(m.from); }
      s = L[t] + dis + (takes ? 'x' : '') + sqName(m.to);
    }
  }
  const n = apply(st, m);
  return s + (inCheck(n) ? (moves(n).length ? '+' : '#') : '');
}

/** A position from Forsyth–Edwards notation (for tests and set positions). In the medieval game "Q" and "B" are the
 *  fers and the aufin, and pieces standing on their starting squares count as unmoved unless fresh is given. */
export function fromFen(fenText, options, fresh) {
  const opts = optionsOf(options), [rows, turn = 'w', castle = '-', ep = '-', half = '0', full = '1'] = fenText.trim().split(/\s+/);
  const board = Array(64).fill('');
  rows.split('/').forEach((row, i) => { let f = 0; for (const ch of row) { if (/\d/.test(ch)) f += +ch; else { board[(7 - i) * 8 + f] = (ch === ch.toUpperCase() ? 'w' : 'b') + ch.toUpperCase(); f++; } } });
  if (!fresh) {
    if (opts.set === 'modern') {
      fresh = [];
      if (/[KQ]/.test(castle)) fresh.push(4); if (castle.includes('K')) fresh.push(7); if (castle.includes('Q')) fresh.push(0);
      if (/[kq]/.test(castle)) fresh.push(60); if (castle.includes('k')) fresh.push(63); if (castle.includes('q')) fresh.push(56);
    } else fresh = [4, 3, 60, 59].filter((s) => board[s] === START[s]);
  }
  const st = { opts, board, turn, fresh: fresh.slice().sort((a, b) => a - b), ep: ep === '-' ? -1 : sqOf(ep), half: +half, full: +full, checked: { w: false, b: false }, taken: board.filter(Boolean).length < 32, moves: [], keys: [] };
  st.keys = [keyOf(st)]; if (inCheck(st)) st.checked[turn] = true;
  return st;
}
/** The position in Forsyth–Edwards notation. */
export function fen(st) {
  const rows = [];
  for (let r = 7; r >= 0; r--) { let row = '', e = 0; for (let f = 0; f < 8; f++) { const p = st.board[r * 8 + f]; if (!p) e++; else { if (e) row += e; e = 0; row += p[0] === 'w' ? p[1] : p[1].toLowerCase(); } } rows.push(row + (e || '')); }
  const fr = new Set(st.fresh), c = st.opts.set === 'modern' ? (fr.has(4) && fr.has(7) ? 'K' : '') + (fr.has(4) && fr.has(0) ? 'Q' : '') + (fr.has(60) && fr.has(63) ? 'k' : '') + (fr.has(60) && fr.has(56) ? 'q' : '') : '';
  return `${rows.join('/')} ${st.turn} ${c || '-'} ${st.ep >= 0 ? sqName(st.ep) : '-'} ${st.half} ${st.full}`;
}
