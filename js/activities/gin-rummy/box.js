// The rules box of gin rummy: what gin-rummy.act may ask of the table, and what it may ask the dealer for ({ dealer: [{ op, … }] }: py/cards.py),
// worked out by gin.js from the dealer's table as this page may see it (table.cards; its `me` is my number in the meeting).
//   seat: fixed side ("a", "b")      card: 52; fixed code (0..51)      spot: fixed place ("stock", "pile")
import * as G from './gin.js';
import { nameOf } from '../patience/klondike.js';

const seen = new WeakMap(), NONE = G.follow(null);
/** The round, worked out once for each state of the table. */
export function roundOf(C) { if (!C) return NONE; let S = seen.get(C); if (!S) seen.set(C, (S = G.follow(C))); return S; }
/** Which place is mine, and which is played by my page for the partner. */
export function placesOf(C) {
  const out = { me: null, bot: null }; if (!C) return out;
  for (const [s, q] of Object.entries(C.seats)) if (q.id != null && q.id === C.me) out[q.bot ? 'bot' : 'me'] = s; return out;
}
/** My own cards, or null (never the partner's, though my page is told them, having to play them). */
export function myHand(C) { const s = placesOf(C).me, h = s && C.hands[s]; return Array.isArray(h) ? h : null; }
const cards = (T) => T.get('cards'), info = (T) => { const C = cards(T); return { C, S: roundOf(C), ...placesOf(C) }; };
const nameAt = (C, s) => C?.seats[s]?.name ?? 'the other player';

/** Why I can't do this now, or null. what: 'stock', 'pile', 'pass', 'throw', 'knock'. */
export function whyNot(C, what, card = null) {
  const S = roundOf(C), { me } = placesOf(C);
  if (!me) return 'Sit down to play first';
  if (S.phase === 'none' || S.phase === 'over') return 'Deal the cards first';
  if (S.phase === 'knocked') return 'The hands are being laid down';
  if (S.turn !== me) return `It is ${nameAt(C, S.turn)}'s turn`;
  if (what === 'throw' || what === 'knock') {
    if (S.phase !== 'throw') return S.phase === 'offer' ? 'Take the card turned up, or pass' : 'Take a card first, from the pack or the pile';
    if (card === null) return 'Choose a card of yours to throw';
    if (!myHand(C).includes(card)) return 'That is not one of your cards';
    if (card === S.taken) return 'You have just taken that card from the pile: throw another';
    const p = what === 'knock' ? G.best(myHand(C).filter((c) => c !== card)).points : 0;
    return p > G.KNOCK ? `You can knock with 10 points or fewer left over: this would leave ${p}` : null;
  }
  if (S.phase === 'throw') return 'You have taken a card: now throw one';
  if (what === 'pass') return S.phase === 'offer' ? null : 'You can only pass the first card turned up';
  if (what === 'stock') return S.phase === 'offer' ? 'Take the card turned up, or pass' : null;
  return S.mustDraw ? 'You both passed that card: draw from the pack' : null;
}
const act = (T, what, card, m) => { const { C, me } = info(T), why = whyNot(C, what, card); return why ?? { dealer: [{ seat: me, seq: C.seq, ...m(me) }] }; };
const codeOf = (T, a) => T.prop(a.card, 'code');

export const box = {
  asks: {
    'my-place': { type: 'text', of: (T) => info(T).me ?? '' },
    'waits-for-another': { type: 'yes/no', of: (T) => { const { C, me } = info(T); return !!me && !C.seats[G.other(me)]; } },
    'free side': { type: 'text', of: (T) => (cards(T)?.seats.a ? 'b' : 'a') },
    phase: { type: 'text', of: (T) => info(T).S.phase },
    'lets me throw {card: card}': { type: 'yes/no', of: (T, a) => !whyNot(cards(T), 'throw', codeOf(T, a)), why: (T, a) => whyNot(cards(T), 'throw', codeOf(T, a)) },
    'lets me choose {card: card}': { type: 'yes/no', of: (T, a) => !!myHand(cards(T))?.includes(codeOf(T, a)) }
  },
  verbs: {
    'give me {seat: seat}': { run(T, a) { const { C, me, bot } = info(T), s = T.prop(a.seat, 'side'); if (me) return me === s ? {} : 'You have a place already'; const q = C?.seats[s]; return q && s !== bot ? q.away ? `${q.name} has been cut off, and the place is kept for a while` : `${q.name} sits there` : { dealer: [{ op: 'sit', seat: s }] }; } },
    'give {name: text} the other place': { run(T, a) { const { C, me } = info(T); return !me ? 'Sit down to play first' : C.seats[G.other(me)] ? `${nameAt(C, G.other(me))} sits there` : { dealer: [{ op: 'sit', seat: G.other(me), bot: a.name }] }; } },
    'send the partner away': { run(T) { const { bot } = info(T); return bot ? { dealer: [{ op: 'up', seat: bot }] } : {}; } },
    'let me go': { run(T) { const { me } = info(T); return me ? { dealer: [{ op: 'up', seat: me }] } : {}; } },
    'deal the cards': { run(T) { const { C, S, me } = info(T); if (!me) return 'Sit down to play first'; if (!C.seats[G.other(me)]) return 'There is nobody to play against yet'; if (S.phase !== 'none' && S.phase !== 'over') return 'This hand is not over yet'; return { dealer: [{ op: 'deal', seat: me, seq: C.seq, hands: ['a', 'b'], n: 10, note: G.nextDeal(S) }] }; } },
    'draw from the pack': { run: (T) => act(T, 'stock', null, (s) => ({ op: 'move', from: 'stock', to: s })) },
    'take the card turned up': { run: (T) => act(T, 'pile', null, (s) => ({ op: 'move', from: 'pile', to: s })) },
    pass: { run: (T) => act(T, 'pass', null, () => ({ op: 'say', note: 'pass' })) },
    'throw {card: card}': { run: (T, a) => act(T, 'throw', codeOf(T, a), (s) => ({ op: 'move', from: s, to: 'pile', card: codeOf(T, a) })) },
    'knock with {card: card}': { run: (T, a) => act(T, 'knock', codeOf(T, a), (s) => ({ op: 'move', from: s, to: 'pile', card: codeOf(T, a), show: true, note: 'knock' })) }
  }
};
export { nameOf };
