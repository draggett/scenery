"""The dealer: packs of cards whose faces the server keeps, so that a hand is seen only by whoever holds it (notes/cafe-games-plan.md;
Dave, 31 Dec 2026: "card games for one or more people"). It knows no game: it shuffles, gives out hands, moves a card from one pile to
another, and tells each page only the faces its person may see. The rules are the activity's (js/activities/gin-rummy). js/card-dealer.js is
the same in JavaScript, for a page without the server and for the tests; py/test_cards.py puts both through the same games.

  {"type": "cards", "scene", "act", "do": {"op", …}, "ref"}        from a page
  {"type": "cards", "scene", "act", "table": {…} or null, "ref"}   to everyone in that world after each change, each their own view of it
  {"type": "cards-refused", "scene", "act", "why", "ref"}

A table: {"seq", "seats": {"a": {"id", "name", "bot"?, "away"?}}, "stock": how many, "pile": [cards, the top last], "hands": {"a": [cards], or how
many}, "log": [{"s": seat, "o": "deal" | "move" | "say" | "show", "f", "t", "c", "n"}]}. Cards are 0..51; the log is since the last deal. What may be done:
  sit   {seat, key, bot?}            a free seat, and the hand that lies there; bot: a name, for one the page plays itself
  up    {seat}                       it is given up (and with one's own, those played for)
  back  {key}                        after a lost connection: the seats held with that key, kept for GRACE seconds
  deal  {seat, seq, hands, n, note}  a new shuffle: n cards to each of the seats, and one turned up
  move  {seat, seq, from, to, card?, note?, show?}    from "stock" (its top), "pile" (its top) or one's own hand, to "pile" or one's own hand;
                                     show: with it one's hand is laid open to all
  say   {seat, seq, note}            nothing moves (a pass)
  show  {seat}                       one's hand laid open
seq: the table's, as the page last saw it: refused if something has happened since.
"""
import random, time

GRACE, LOG, NOTE, TABLES, RATE = 120, 400, 300, 40, 40      # s a lost player's seat is kept; entries; characters; tables; things done in 10 s
SEATS = 'abcd'
shuffler = random.SystemRandom()
word = lambda x, n: isinstance(x, str) and 0 < len(x) <= n
whole = lambda x: isinstance(x, int) and not isinstance(x, bool)


class Table:
    def __init__(self): self.seq, self.seats, self.stock, self.pile, self.hands, self.open, self.log = 0, {}, [], [], {}, set(), []

    def view(self, who):
        """The table as one person may see it."""
        mine = lambda s: s in self.open or (who is not None and self.seats.get(s, {}).get('id') == who)
        return {'seq': self.seq, 'seats': {s: {k: v for k, v in q.items() if k in ('id', 'name', 'bot', 'away')} for s, q in self.seats.items()}, 'stock': len(self.stock),
                'pile': self.pile, 'hands': {s: h if mine(s) else len(h) for s, h in self.hands.items()}, 'log': self.log}

    def do(self, who, name, m):
        """What someone asks for, done; or why not."""
        op, seat = m.get('op'), m.get('seat')
        if op == 'back':
            found = [s for s, q in self.seats.items() if q.get('away') and word(m.get('key'), 60) and q['key'] == m['key']]
            for s in found: self.seats[s]['id'] = who; self.seats[s].pop('away')
            return self.done() if found else 'That place is no longer kept'
        if not (isinstance(seat, str) and len(seat) == 1 and seat in SEATS): return 'There is no such place'
        own = [s for s, q in self.seats.items() if q['id'] == who]
        if op == 'sit':
            bot = m.get('bot')
            if seat in self.seats: return f'{self.seats[seat]["name"]} sits there'
            if not word(m.get('key'), 60) or (bot is not None and not word(bot, 40)): return 'not understood'
            if bot is None and any(not self.seats[s].get('bot') for s in own): return 'You have a place already'
            if bot is not None and not own: return 'Take a place first'
            self.seats[seat] = {'id': who, 'name': bot or name, 'key': m['key'], **({'bot': True} if bot else {})}
            return self.done()
        if seat not in own: return 'That is not your place'
        if op == 'up':
            for s in ([seat] if self.seats[seat].get('bot') else own): del self.seats[s]
            return self.done()
        if op == 'show':
            if seat not in self.hands or seat in self.open: return 'There is nothing to show'
            self.open.add(seat); return self.done({'s': seat, 'o': 'show'})
        note = m.get('note')
        if note is not None and not word(note, NOTE): return 'too large'
        said = {'n': note} if note is not None else {}
        if m.get('seq') != self.seq: return 'someone got there first'
        if op == 'deal':
            hands, n = m.get('hands'), m.get('n')
            if not isinstance(hands, list) or not hands or len(set(map(str, hands))) != len(hands) or any(h not in self.seats for h in hands if isinstance(h, str)) or not all(isinstance(h, str) for h in hands) \
                    or not whole(n) or not 1 <= n <= 13 or n * len(hands) > 51: return 'not understood'
            pack = list(range(52)); shuffler.shuffle(pack)
            self.hands = {h: [pack.pop() for _ in range(n)] for h in hands}; self.pile = [pack.pop()]; self.stock, self.open, self.log = pack, set(), []
            return self.done({'s': seat, 'o': 'deal', **said})
        if len(self.log) >= LOG: return 'This game has gone on too long: deal again'
        if op == 'say': return self.done({'s': seat, 'o': 'say', **said}) if said else 'not understood'
        if op == 'move':
            f, t, card = m.get('from'), m.get('to'), m.get('card')
            if f not in ('stock', 'pile', seat) or t not in ('pile', seat) or f == t or seat not in self.hands: return 'Those cards are not yours to move'
            if seat in self.open: return 'That hand has been laid down'
            src = self.stock if f == 'stock' else self.pile if f == 'pile' else self.hands[seat]
            if not src: return 'There is no card there'
            if f == seat:
                if not whole(card) or card not in src: return 'That card is not there'
                src.remove(card)
            else: card = src.pop()
            (self.pile if t == 'pile' else self.hands[seat]).append(card)
            if m.get('show') is True: self.open.add(seat)
            # (its face is told in the log only when everyone has seen it)
            return self.done({'s': seat, 'o': 'move', 'f': f, 't': t, **({'c': card} if 'pile' in (f, t) else {}), **said, **({'show': True} if m.get('show') is True else {})})
        return 'not understood'

    def done(self, entry=None):
        self.seq += 1
        if entry: self.log.append(entry)
        return None

    def gone(self, who, now):
        """Someone's connection is lost: their seats are kept for a while."""
        mine = [s for s, q in self.seats.items() if q['id'] == who]
        for s in mine: self.seats[s]['id'] = None; self.seats[s]['away'] = now
        if mine: self.done()
        return bool(mine)

    def expire(self, now, grace):
        late = [s for s, q in self.seats.items() if q.get('away') and now - q['away'] >= grace]
        for s in late: del self.seats[s]
        if late: self.done()
        return bool(late)


class Dealer:
    """The tables of every world, for the relay (py/relay.py); its loop's thread alone touches them."""
    def __init__(self, relay): self.relay, self.tables = relay, {}

    def message(self, c, m):
        act, do, now = m.get('act'), m.get('do'), time.monotonic()
        if not self.relay.may(c, m.get('scene')) or not word(act, 40) or not all(ch.isalnum() or ch in '-_' for ch in act) or not isinstance(do, dict): return
        at, ref = (m['scene'], act), {'ref': m['ref']} if whole(m.get('ref')) else {}
        c.cards = [t for t in c.cards if now - t < 10]
        T = self.tables.get(at)
        if len(c.cards) >= RATE: why = 'too many changes: wait a few seconds'
        elif T is None and (do.get('op') != 'sit' or len(self.tables) >= TABLES): why = 'Take a place first'
        else:
            c.cards.append(now); T = T or Table(); why = T.do(c.id, c.hello['name'], do)
        if why: return c.send({'type': 'cards-refused', 'scene': at[0], 'act': act, 'why': why, **ref})
        self.tables[at] = T; self.tell(at, c, ref)

    def tell(self, at, by=None, ref=None):
        T = self.tables[at]
        if not T.seats: del self.tables[at]; T = None
        for o in self.relay.inside(at[0]): o.send({'type': 'cards', 'scene': at[0], 'act': at[1], 'table': T.view(o.id) if T else None, **((ref or {}) if o is by else {})})

    def welcome(self, c):
        for (scene, act), T in self.tables.items():
            if c.world in (scene, None): c.send({'type': 'cards', 'scene': scene, 'act': act, 'table': T.view(c.id)})

    def left(self, c):
        for at, T in list(self.tables.items()):
            if T.gone(c.id, time.time() * 1000 // 1): self.tell(at); self.relay.loop.call_later(GRACE + 1, self.expire)

    def expire(self, grace=GRACE):
        for at, T in list(self.tables.items()):
            if T.expire(time.time() * 1000, grace * 1000): self.tell(at)
