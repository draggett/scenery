// The dealer of py/cards.py in JavaScript: a page's own, when it is not in a meeting, and the tests'. One table; who may do what, and
// what each person is told of it, are as described there; keep the two alike (py/test_cards.py puts both through the same games).
export const SEATS = 'abcd';
const word = (x, n) => typeof x === 'string' && x.length > 0 && x.length <= n, own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

export class CardTable {
  constructor(random = Math.random) { Object.assign(this, { random, seq: 0, seats: {}, stock: [], pile: [], hands: {}, open: new Set(), log: [] }); }
  view(who) {
    const mine = (s) => this.open.has(s) || (who != null && this.seats[s]?.id === who);
    return JSON.parse(JSON.stringify({
      seq: this.seq, seats: Object.fromEntries(Object.entries(this.seats).map(([s, { key, ...q }]) => [s, q])), stock: this.stock.length, pile: this.pile,
      hands: Object.fromEntries(Object.entries(this.hands).map(([s, h]) => [s, mine(s) ? h : h.length])), log: this.log
    }));
  }
  /** What someone asks for, done (null); or why not. */
  do(who, name, m) {
    const { op, seat } = m, S = this.seats;
    if (op === 'back') {
      const found = Object.values(S).filter((q) => q.away && word(m.key, 60) && q.key === m.key);
      for (const q of found) { q.id = who; delete q.away; } return found.length ? this.done() : 'That place is no longer kept';
    }
    if (typeof seat !== 'string' || seat.length !== 1 || !SEATS.includes(seat)) return 'There is no such place';
    const mine = Object.keys(S).filter((s) => S[s].id === who);
    if (op === 'sit') {
      const bot = m.bot ?? null;
      if (own(S, seat)) return `${S[seat].name} sits there`;
      if (!word(m.key, 60) || (bot !== null && !word(bot, 40))) return 'not understood';
      if (bot === null && mine.some((s) => !S[s].bot)) return 'You have a place already';
      if (bot !== null && !mine.length) return 'Take a place first';
      S[seat] = { id: who, name: bot || name, key: m.key, ...(bot ? { bot: true } : {}) }; return this.done();
    }
    if (!mine.includes(seat)) return 'That is not your place';
    if (op === 'up') { for (const s of S[seat].bot ? [seat] : mine) delete S[s]; return this.done(); }
    if (op === 'show') { if (!own(this.hands, seat) || this.open.has(seat)) return 'There is nothing to show'; this.open.add(seat); return this.done({ s: seat, o: 'show' }); }
    const note = m.note ?? null; if (note !== null && !word(note, 300)) return 'too large';
    const said = note !== null ? { n: note } : {};
    if (m.seq !== this.seq) return 'someone got there first';
    if (op === 'deal') {
      const { hands, n } = m;
      if (!Array.isArray(hands) || !hands.length || new Set(hands).size !== hands.length || !hands.every((h) => typeof h === 'string' && own(S, h)) || !Number.isInteger(n) || n < 1 || n > 13 || n * hands.length > 51) return 'not understood';
      const p = Array.from({ length: 52 }, (_, i) => i); for (let i = 51; i > 0; i--) { const j = Math.floor(this.random() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
      this.hands = Object.fromEntries(hands.map((h) => [h, Array.from({ length: n }, () => p.pop())])); this.pile = [p.pop()]; this.stock = p; this.open = new Set(); this.log = [];
      return this.done({ s: seat, o: 'deal', ...said });
    }
    if (this.log.length >= 400) return 'This game has gone on too long: deal again';
    if (op === 'say') return note !== null ? this.done({ s: seat, o: 'say', ...said }) : 'not understood';
    if (op === 'move') {
      const { from: f, to: t } = m; let { card } = m;
      if (!['stock', 'pile', seat].includes(f) || !['pile', seat].includes(t) || f === t || !own(this.hands, seat)) return 'Those cards are not yours to move';
      if (this.open.has(seat)) return 'That hand has been laid down';
      const src = f === 'stock' ? this.stock : f === 'pile' ? this.pile : this.hands[seat]; if (!src.length) return 'There is no card there';
      if (f === seat) { const i = src.indexOf(card); if (i < 0) return 'That card is not there'; src.splice(i, 1); } else card = src.pop();
      (t === 'pile' ? this.pile : this.hands[seat]).push(card); if (m.show === true) this.open.add(seat);
      return this.done({ s: seat, o: 'move', f, t, ...(f === 'pile' || t === 'pile' ? { c: card } : {}), ...said, ...(m.show === true ? { show: true } : {}) });
    }
    return 'not understood';
  }
  done(entry = null) { this.seq++; if (entry) this.log.push(entry); return null; }
  gone(who, now) { const mine = Object.values(this.seats).filter((q) => q.id === who); for (const q of mine) { q.id = null; q.away = now; } if (mine.length) this.done(); return mine.length > 0; }
}
