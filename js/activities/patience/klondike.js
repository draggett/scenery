// Klondike, the patience everyone knows (notes/cafe-games-plan.md): the rules alone, with no page and no clock, so that every page
// that has the deal's number and the moves made since has the same cards in the same places.
//
//   deal(seed)              → a state: { stock, waste, homes, cols }, the ends of the lists being the tops of the piles
//   replay(seed, moves, n)  → the state after the moves; n: how many cards are turned at a time (1 or 3)
//   play(state, move, n)    → the state after one more, or null if it isn't allowed
//   why(state, from, to, k) → why not, in words, or ''
//
// A card is 0..51: suit * 13 + rank - 1, suits in the order spades, hearts, diamonds, clubs (as in cards.png). A move is a short word:
//   "d"     the pack: the next card or three turned up, or, when it is used up, the turned cards made the pack again
//   "w3"    the top turned card to column 3        "wH"  to its home        "5D"  column 5's last card to its home
//   "523"   from column 5 to column 2, 3 cards (one: "52")                  "H4"  the hearts' last card back to column 4

export const SUITS = 'SHDC', SUIT_NAMES = ['spades', 'hearts', 'diamonds', 'clubs'];
const RANKS = ['ace', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'jack', 'queen', 'king'];
export const suitOf = (c) => Math.floor(c / 13), rankOf = (c) => (c % 13) + 1, isRed = (c) => { const s = suitOf(c); return s === 1 || s === 2; };
export const nameOf = (c) => `${RANKS[c % 13]} of ${SUIT_NAMES[suitOf(c)]}`;

/** The pack shuffled by a number (mulberry32, and the shuffle of Fisher and Yates). */
export function shuffled(seed) {
  let a = seed >>> 0; const p = Array.from({ length: 52 }, (_, i) => i);
  const next = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  for (let i = 51; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
  return p;
}
export function deal(seed) {
  const pack = shuffled(seed), cols = Array.from({ length: 7 }, () => ({ down: [], up: [] }));
  for (let r = 0; r < 7; r++) for (let c = r; c < 7; c++) (c === r ? cols[c].up : cols[c].down).push(pack.pop());
  return { stock: pack, waste: [], homes: [0, 0, 0, 0], cols };
}
const copy = (s) => ({ stock: [...s.stock], waste: [...s.waste], homes: [...s.homes], cols: s.cols.map((c) => ({ down: [...c.down], up: [...c.up] })) });

/** The cards a move would take from a place: k of them off a column, one off the others. */
function taken(s, from, k = 1) {
  if (from === 'w') return k === 1 ? s.waste.slice(-1) : [];
  const h = SUITS.indexOf(from); if (h >= 0) return k === 1 && s.homes[h] ? [h * 13 + s.homes[h] - 1] : [];
  const up = s.cols[+from - 1]?.up ?? []; return k >= 1 && k <= up.length ? up.slice(-k) : [];
}
export function why(s, from, to, k = 1) {
  const run = taken(s, from, k); if (!run.length) return 'There is no card to take there';
  const c = run[0], name = nameOf(c), h = SUITS.indexOf(to);
  if (h >= 0) {
    if (run.length > 1) return 'Only one card at a time goes home';
    if (suitOf(c) !== h) return `That place is for the ${SUIT_NAMES[h]}`;
    return s.homes[h] === rankOf(c) - 1 ? '' : s.homes[h] ? `The ${nameOf(h * 13 + s.homes[h])} goes there next` : `The ace of ${SUIT_NAMES[h]} goes there first`;
  }
  const col = s.cols[+to - 1]; if (!col) return 'No card can go there';
  if (from === to) return 'It is there already';
  const on = col.up.at(-1);
  if (on === undefined) return rankOf(c) === 13 ? '' : `Only a king goes on an empty place, not the ${name}`;
  if (rankOf(on) !== rankOf(c) + 1 || isRed(on) === isRed(c)) {
    return rankOf(on) === 1 ? 'Nothing goes on an ace here' : `The ${nameOf(on)} takes a ${isRed(on) ? 'black' : 'red'} ${RANKS[rankOf(on) - 2]}`;
  }
  return '';
}
/** A move's word taken apart: { from, to, k }, or { draw: true }; null if it isn't one. */
export function parse(m) {
  if (m === 'd') return { draw: true };
  const q = /^([wSHDC1-7])([SHDC1-7])(\d\d?)?$/.exec(m); return q && { from: q[1], to: q[2], k: q[3] ? +q[3] : 1 };
}
export const word = (from, to, k = 1) => `${from}${to}${k > 1 ? k : ''}`;
export function play(s0, m, n = 1) {
  const q = parse(m); if (!q) return null;
  const s = copy(s0);
  if (q.draw) {
    if (s.stock.length) for (let i = 0; i < n && s.stock.length; i++) s.waste.push(s.stock.pop());
    else if (s.waste.length) { s.stock = s.waste.reverse(); s.waste = []; } else return null;
    return s;
  }
  if (why(s, q.from, q.to, q.k)) return null;
  const run = taken(s, q.from, q.k), h = SUITS.indexOf(q.from);
  if (q.from === 'w') s.waste.pop(); else if (h >= 0) s.homes[h]--;
  else { const c = s.cols[+q.from - 1]; c.up.splice(-q.k); if (!c.up.length && c.down.length) c.up.push(c.down.pop()); }
  const to = SUITS.indexOf(q.to); if (to >= 0) s.homes[to]++; else s.cols[+q.to - 1].up.push(...run);
  return s;
}
export const list = (moves) => (moves ? moves.split(' ') : []);
export function replay(seed, moves, n = 1) {
  let s = deal(seed);
  for (const m of list(moves)) { const t = play(s, m, n); if (!t) break; s = t; }   // (one that isn't allowed ends it there)
  return s;
}

export const won = (s) => s.homes.every((h) => h === 13);
/** Every card is face up, and any of the pack's can be come at: the rest goes home by itself. */
export const clear = (s, n = 1) => !won(s) && s.cols.every((c) => !c.down.length) && (n === 1 || s.stock.length + s.waste.length === 0);
/** The moves that send everything home from a clear state, one after another. */
export function finish(s, n = 1) {
  const out = []; let idle = 0;
  if (!clear(s, n)) return out;
  while (!won(s) && idle < 60) {
    const m = ['w', '1', '2', '3', '4', '5', '6', '7'].map((f) => { const [c] = taken(s, f); return c === undefined ? null : word(f, SUITS[suitOf(c)]); }).find((x) => x && play(s, x, n)) ?? 'd';
    const t = play(s, m, n); if (!t) break; idle = m === 'd' ? idle + 1 : 0; out.push(m); s = t;
  }
  return won(s) ? out : [];
}
/** Can anything still be done that changes the game: a card home, a card off the pack onto a column, or a run moved that uncovers one? */
export function stuck(s, n = 1) {
  if (won(s)) return false;
  const goes = (c) => rankOf(c) === s.homes[suitOf(c)] + 1 || s.cols.some((k) => { const on = k.up.at(-1); return on === undefined ? rankOf(c) === 13 : rankOf(on) === rankOf(c) + 1 && isRed(on) !== isRed(c); });
  // the cards that come to the top as the pack is gone through, from here and once round again
  let t = s; const seen = new Set(s.waste.slice(-1)), all = s.stock.length + s.waste.length;
  for (let i = 0; i < 2 * all + 2; i++) { t = play(t, 'd', n); if (!t) break; if (t.waste.length) seen.add(t.waste.at(-1)); }
  if ([...seen].some(goes)) return false;
  for (let f = 1; f <= 7; f++) {
    const col = s.cols[f - 1]; if (!col.up.length) continue;
    const last = col.up.at(-1); if (rankOf(last) === s.homes[suitOf(last)] + 1) return false;
    for (let k = 1; k <= col.up.length; k++) for (let to = 1; to <= 7; to++) {
      if (to === f || why(s, `${f}`, `${to}`, k)) continue;
      if (k === col.up.length ? col.down.length || (s.cols[to - 1].up.length) : true) return false;   // (a king from one empty place to another changes nothing)
    }
  }
  return true;
}
