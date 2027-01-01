// Gin rummy for two (notes/cafe-games-plan.md section 8): the rules alone. What has happened is the dealer's log (py/cards.py), so every page
// that reads it finds the same turn, the same score. Cards are 0..51: suit * 13 + rank - 1 (js/activities/patience/klondike.js).
//
//   follow(table) → { phase, turn, first, score, round, … }   from the dealer's table as this page may see it
//   best(cards)   → { melds, dead, points }                   the arrangement with the least deadwood
//   settle(knocker's hand, other's hand) → who wins the round, and by how much
//
// Ten cards each; one turned up, which the player who goes first may take, then the other; if neither does, the first draws from the pack.
// A turn: a card from the pack or the pile, then one thrown on the pile (not the one just taken from it). With 10 points or fewer outside
// one's sets and runs one may knock as one throws; with none it is gin. The other lays off cards on the knocker's sets and runs, not
// against gin. The knocker scores the difference; the other, if they have no more than the knocker, the difference and 25; gin scores 25 and
// all the other has. Two cards left in the pack: nobody wins the round. The first to 100 wins the game.

export const KNOCK = 10, BONUS = 25, GAME = 100;
export const suit = (c) => Math.floor(c / 13), rank = (c) => (c % 13) + 1, value = (c) => Math.min(10, rank(c));
const sum = (cs) => cs.reduce((a, c) => a + value(c), 0);

/** Every set of three or four, and run of three or more, in some cards. */
export function meldsIn(cards) {
  const out = [], has = new Set(cards);
  for (let r = 0; r < 13; r++) {
    const same = [0, 1, 2, 3].map((s) => s * 13 + r).filter((c) => has.has(c)); if (same.length < 3) continue;
    out.push(same); if (same.length === 4) for (const c of same) out.push(same.filter((x) => x !== c));
  }
  for (let s = 0; s < 4; s++) for (let a = 0; a < 11; a++) { const run = []; for (let r = a; r < 13 && has.has(s * 13 + r); r++) { run.push(s * 13 + r); if (run.length >= 3) out.push([...run]); } }
  return out;
}
/** Every way to lay them out in melds: each a list of melds with no card twice. */
function layouts(cards) {
  const M = meldsIn(cards), out = [];
  (function go(i, used, got) { out.push(got); for (let k = i; k < M.length; k++) if (!M[k].some((c) => used.has(c))) go(k + 1, new Set([...used, ...M[k]]), [...got, M[k]]); })(0, new Set(), []);
  return out;
}
const order = (cs) => [...cs].sort((a, b) => rank(a) - rank(b) || suit(a) - suit(b));
export function best(cards) {
  let b = null;
  for (const melds of layouts(cards)) { const in_ = new Set(melds.flat()), dead = cards.filter((c) => !in_.has(c)), points = sum(dead); if (!b || points < b.points) b = { melds, dead, points }; }
  return { ...b, dead: order(b.dead) };
}
/** Could this card be added to a meld? */
export function fits(c, meld) {
  if (rank(meld[0]) === rank(meld[1])) return meld.length === 3 && rank(c) === rank(meld[0]);
  const rs = meld.map(rank); return suit(c) === suit(meld[0]) && (rank(c) === Math.min(...rs) - 1 || rank(c) === Math.max(...rs) + 1);
}
/** The other's best against a knocker's melds: their own melds, what they lay off (each on which), and what is left. */
export function layOff(cards, melds) {
  let b = null;
  for (const mine of layouts(cards)) {
    const in_ = new Set(mine.flat()); let dead = cards.filter((c) => !in_.has(c)); const on = melds.map((m) => [...m]), off = [];
    for (let again = true; again;) { again = false; for (const c of dead) { const i = on.findIndex((m) => fits(c, m)); if (i >= 0) { on[i].push(c); off.push(c); dead = dead.filter((x) => x !== c); again = true; break; } } }
    const points = sum(dead); if (!b || points < b.points || (points === b.points && off.length < b.off.length)) b = { melds: mine, off, dead: order(dead), points };
  }
  return b;
}
export function settle(knocker, other) {
  const k = best(knocker), gin = k.points === 0, o = gin ? { ...best(other), off: [] } : layOff(other, k.melds);
  if (gin) return { k, o, gin, winner: 'knocker', points: BONUS + o.points };
  if (o.points <= k.points) return { k, o, gin, undercut: true, winner: 'other', points: BONUS + k.points - o.points };
  return { k, o, gin, winner: 'knocker', points: o.points - k.points };
}

export const other = (s) => (s === 'a' ? 'b' : 'a');
/** The round as the log tells it. phase: 'none' (not dealt), 'offer' (the turned-up card), 'draw', 'throw', 'knocked' (a hand still to be shown), 'over'. */
export function follow(T) {
  const S = { phase: 'none', turn: null, first: null, score: { a: 0, b: 0 }, round: 0, passed: 0, mustDraw: false, taken: null, knocker: null, result: null, foul: null, left: T?.stock ?? 0, thrown: [] };
  if (!T) return S;
  let left = 31;
  for (const e of T.log) {
    if (e.o === 'deal') { let n = {}; try { n = JSON.parse(e.n || '{}'); } catch { /* as if there were none */ } Object.assign(S, { phase: 'offer', turn: n.first === 'b' ? 'b' : 'a', first: n.first === 'b' ? 'b' : 'a', round: Number.isInteger(n.round) ? n.round : 1, score: { a: +n.score?.a || 0, b: +n.score?.b || 0 } }); continue; }
    if (S.phase === 'none' || S.phase === 'over') continue;
    if (e.o === 'show') continue;
    const wrong = (what) => { S.foul ??= { seat: e.s, what }; };
    if (S.phase === 'knocked') { wrong('moved after the knock'); continue; }
    if (e.s !== S.turn) { wrong('played out of turn'); if (e.o === 'move' && e.f === 'stock') left--; continue; }
    if (e.o === 'say') { if (S.phase !== 'offer') continue; S.passed++; S.turn = other(S.turn); if (S.passed === 2) { S.phase = 'draw'; S.mustDraw = true; } continue; }
    if (e.o !== 'move') continue;
    if (e.t !== 'pile') {
      if (S.phase === 'throw') { wrong('took a second card'); if (e.f === 'stock') left--; continue; }
      if (S.phase === 'offer' && e.f === 'stock') wrong('drew before the turned-up card was passed');
      if (S.mustDraw && e.f === 'pile') wrong('took a card that was passed');
      if (e.f === 'stock') left--; S.taken = e.f === 'pile' ? e.c : null; S.phase = 'throw'; S.mustDraw = false; continue;
    }
    if (S.phase !== 'throw') { wrong('threw a card before taking one'); continue; }
    if (e.c === S.taken) wrong('threw back the card just taken');
    S.thrown.push({ s: e.s, c: e.c }); S.taken = null;
    if (e.show) { S.phase = 'knocked'; S.knocker = e.s; } else if (left <= 2) { S.phase = 'over'; S.result = { none: true }; } else { S.phase = 'draw'; S.turn = other(S.turn); }
  }
  S.left = left;
  if (S.phase === 'knocked') {
    const k = T.hands[S.knocker], o = T.hands[other(S.knocker)];
    // (both laid open: what everyone sees is the score. Until then only the knocker's is)
    const shown = T.log.some((e) => e.o === 'show' && e.s === other(S.knocker));
    if (Array.isArray(k) && best(k).points > KNOCK) S.foul ??= { seat: S.knocker, what: 'knocked with too much' };
    if (shown && Array.isArray(k) && Array.isArray(o)) {
      const r = settle(k, o), winner = r.winner === 'knocker' ? S.knocker : other(S.knocker);
      S.phase = 'over'; S.result = { ...r, winner }; S.score = { ...S.score, [winner]: S.score[winner] + r.points };
    }
  }
  S.won = S.phase === 'over' && S.score.a >= GAME ? 'a' : S.phase === 'over' && S.score.b >= GAME ? 'b' : null;
  return S;
}
/** The note of the next deal: who goes first (the winner of the last round: the loser deals), and the score so far. */
export function nextDeal(S, chance = Math.random) {
  if (S.phase !== 'over' || S.won) return JSON.stringify({ first: chance() < 0.5 ? 'a' : 'b', round: 1, score: { a: 0, b: 0 } });
  return JSON.stringify({ first: S.result.none ? S.first : S.result.winner, round: S.round + 1, score: S.score });
}

// ---- playing by itself
/** What a player who knows only their own hand and what was thrown would do: { take: 'pile' | 'stock' | 'pass' } or { throw: card, knock }. */
export function think(hand, S, top) {
  const drop = (cards, not) => {   // (the card best thrown: least left behind; then the one with least hope; then the dearest)
    const seen = new Set(S.thrown.map((q) => q.c));
    const hope = (c) => cards.filter((x) => x !== c && ((rank(x) === rank(c)) || (suit(x) === suit(c) && Math.abs(rank(x) - rank(c)) <= 2))).length - [0, 1, 2, 3].filter((s) => seen.has(s * 13 + rank(c) - 1)).length * 0.5;
    let b = null; for (const c of cards) { if (c === not) continue; const p = best(cards.filter((x) => x !== c)).points, score = p + hope(c) * 2.2 - value(c) * 0.15; if (!b || score < b.score) b = { c, p, score }; }
    return b;
  };
  if (S.phase === 'throw') {
    const low = hand.filter((c) => c !== S.taken).map((c) => ({ c, p: best(hand.filter((x) => x !== c)).points })).sort((x, y) => x.p - y.p || value(y.c) - value(x.c))[0];
    // (gin at once; early on any knock; later only a low one, for the other's hand is good by then)
    if (low.p === 0 || low.p <= (S.left > 20 ? KNOCK : S.left > 12 ? 7 : 4)) return { throw: low.c, knock: true };
    return { throw: drop(hand, S.taken).c, knock: false };
  }
  if (top !== undefined && !S.mustDraw) {
    const now = best(hand), w = drop([...hand, top], top), after = best([...hand, top].filter((x) => x !== w.c));
    if (after.melds.some((m) => m.includes(top)) && after.points < now.points || after.points === 0) return { take: 'pile' };
  }
  return { take: S.phase === 'offer' ? 'pass' : 'stock' };
}
