// The rules box of patience: what patience.act may ask of the table, and the changes it may make, worked out by klondike.js from the
// table's shared properties. Only a deal draws at random, once, in the page of whoever deals; what it drew is shared.
//   table: one; props seed (number: the deal; 0, none yet), moves (text: klondike.js's words), three (yes/no), player (text)
//   card: 52; fixed code (0..51)      spot: where a tap lands; fixed place ("stock", "waste", "S" "H" "D" "C", "1".."7"), n (which card of a column, −1: none)
import * as K from './klondike.js';

const LONGEST = 3900;                     // (characters: the server keeps 4096 a value)
const games = new Map();
/** The game as the table's properties make it: { state, turn, stuck() }; each page works each one out once, a move at a time. */
export function gameOf(seed, moves, three) {
  const n = three ? 3 : 1, key = `${seed}|${n}|${moves}`; let g = games.get(key); if (g) return g;
  const cut = moves.lastIndexOf(' '), was = moves && games.get(`${seed}|${n}|${cut < 0 ? '' : moves.slice(0, cut)}`), last = moves.slice(cut + 1);
  const state = !seed ? null : was?.state ? K.play(was.state, last, n) ?? was.state : K.replay(seed, moves, n);
  g = { key, seed, moves, n, state, get stuck() { return (this.s ??= !!state && K.stuck(state, n)); } };
  games.set(key, g); if (games.size > 40) games.delete(games.keys().next().value);
  return g;
}
const game = (T) => gameOf(T.get('seed') || 0, T.get('moves') || '', !!T.get('three'));
/** Where a card lies face up and can be taken from: { from, k }, or null. */
export function whereIs(s, c) {
  if (s.waste.at(-1) === c) return { from: 'w', k: 1 };
  const h = K.suitOf(c); if (s.homes[h] === K.rankOf(c)) return { from: K.SUITS[h], k: 1 };
  for (let i = 0; i < 7; i++) { const j = s.cols[i].up.indexOf(c); if (j >= 0) return { from: `${i + 1}`, k: s.cols[i].up.length - j }; }
  return null;
}
/** The card a spot shows, that could be taken: its code, or −1. */
export function cardAt(s, place, n) {
  if (place === 'waste') return s.waste.at(-1) ?? -1;
  const h = K.SUITS.indexOf(place); if (h >= 0) return s.homes[h] ? h * 13 + s.homes[h] - 1 : -1;
  const col = s.cols[+place - 1]; return col ? col.up[n - col.down.length] ?? -1 : -1;
}
const spotOf = (T, spot) => [T.prop(spot, 'place'), T.prop(spot, 'n')];
/** The move of a card to a spot: its word, or why not. (Any of the four homes will do: a card has only one it can go to.) */
function moveOf(T, { card, spot }) {
  const g = game(T), s = g.state, c = T.prop(card, 'code'), at = s && whereIs(s, c), [place] = spotOf(T, spot); if (!at) return { g, why: 'That card can\'t be moved' };
  if (place === 'stock' || place === 'waste') return { g, why: 'Cards don\'t go back there' };
  const to = K.SUITS.includes(place) ? K.SUITS[K.suitOf(c)] : place, why = K.why(s, at.from, to, at.k);
  return why ? { g, why } : { g, m: K.word(at.from, to, at.k) };
}
const homeOf = (T, card) => { const g = game(T), c = T.prop(card, 'code'), at = g.state && whereIs(g.state, c), h = at && K.SUITS[K.suitOf(c)]; return at && at.from !== h && !K.why(g.state, at.from, h, at.k) ? { g, m: K.word(at.from, h) } : { g, why: 'That can\'t go home yet' }; };
const add = (g, ...ms) => { const moves = [...K.list(g.moves), ...ms].join(' '); return moves.length > LONGEST ? 'This game has gone on too long to keep: take some moves back, or deal again' : { moves }; };
const thing = (T, c) => (c < 0 ? null : T.things('card').find((t) => T.prop(t, 'code') === c) ?? null);
const refused = 'The cards have just been moved: try again';

export const box = {
  asks: {
    dealt: { type: 'yes/no', of: (T) => !!T.get('seed') },
    outcome: { type: 'text', of: (T) => { const s = game(T).state; return s && K.won(s) ? 'out' : ''; } },
    'card on {spot: spot}': { type: 'card', of: (T, a) => { const s = game(T).state; return s ? thing(T, cardAt(s, ...spotOf(T, a.spot))) : null; } },
    'allows {card: card} to {spot: spot}': { type: 'yes/no', of: (T, a) => !!moveOf(T, a).m, why: (T, a) => moveOf(T, a).why || null },
    'sends {card: card} home': { type: 'yes/no', of: (T, a) => !!homeOf(T, a.card).m, why: (T, a) => homeOf(T, a.card).why || null }
  },
  verbs: {
    'deal the cards': { run: () => ({ seed: 1 + Math.floor(Math.random() * 4294967294), moves: '' }), refused },
    'change to {many: text}': { run: (T, a) => ({ three: a.many === 'three', seed: 1 + Math.floor(Math.random() * 4294967294), moves: '' }), refused },
    'turn the pack': { run(T) { const g = game(T); return !g.state ? 'Deal the cards first' : K.play(g.state, 'd', g.n) ? add(g, 'd') : 'The pack is used up'; }, refused },
    'move {card: card} to {spot: spot}': { run(T, a) { const { g, m, why } = moveOf(T, a); return m ? add(g, m) : why; }, refused },
    'send {card: card} home': { run(T, a) { const { g, m, why } = homeOf(T, a.card); return m ? add(g, m) : why; }, refused },
    'take back a move': { run(T) { const g = game(T), ms = K.list(g.moves); return ms.length ? { moves: ms.slice(0, -1).join(' ') } : 'There is no move to take back'; }, refused },
    'send the rest home': { run(T) { const g = game(T), ms = g.state ? K.finish(g.state, g.n) : []; return ms.length ? add(g, ...ms) : 'Not yet: every card must be face up'; }, refused }
  }
};
