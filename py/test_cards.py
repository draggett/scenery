"""The dealer (py/cards.py): what each person is told, who may do what, and that js/card-dealer.js does the same.   python3 -B py/test_cards.py"""
import json, os, random, shutil, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import cards, relay
ok = bad = 0
def check(what, cond):
    global ok, bad
    if cond: ok += 1
    else: bad += 1; print('FAIL', what)

class Line:
    def __init__(self): self.got = []
    def is_closing(self): return False
    def get_write_buffer_size(self): return 0
    def write(self, data):
        while data:
            n, at = data[1] & 127, 2
            if n == 126: n, at = int.from_bytes(data[2:4], 'big'), 4
            elif n == 127: n, at = int.from_bytes(data[2:10], 'big'), 10
            self.got.append(json.loads(data[at:at + n])); data = data[at + n:]
    def close(self): pass
    abort = close
class Still(relay.Relay):
    def _run(self): pass
R = Still()
def come(name, scene='park'):
    c = relay.Person(R, 'admin', False); c.connection_made(Line()); R.message(c, {'type': 'hello', 'name': name, 'scene': scene}); return c
def said(c, kind=None): out = [m for m in c.tr.got if kind in (None, m['type'])]; c.tr.got[:] = [m for m in c.tr.got if m not in out]; return out
def do(c, op, scene='park', **k): R.message(c, {'type': 'cards', 'scene': scene, 'act': 'gin', 'do': {'op': op, **k}, 'ref': 7})
def last(c): got = said(c, 'cards'); return got[-1]['table'] if got else None
def refused(c): got = said(c, 'cards-refused'); return got[-1]['why'] if got else None
ann, bob, cat, dan = come('Ann'), come('Bob'), come('Cat'), come('Dan', 'castle')
do(ann, 'deal', seat='a', seq=0, hands=['a'], n=10); check('no table before someone sits', refused(ann) == 'Take a place first')
do(ann, 'sit', seat='a', key='ka'); do(bob, 'sit', seat='b', key='kb'); do(cat, 'sit', seat='b', key='kc')
check('a taken seat', refused(cat) == 'Bob sits there'); do(ann, 'sit', seat='c', key='ka'); check('one seat each', refused(ann))
v = last(ann); check('the seats, without their keys', v['seats']['b'] == {'id': bob.id, 'name': 'Bob'} and 'key' not in json.dumps(v))
do(bob, 'deal', seat='b', seq=v['seq'], hands=['a', 'b'], n=10, note='x')
A, B, C = last(ann), last(bob), last(cat)
check('a hand to each', len(A['hands']['a']) == 10 and A['hands']['b'] == 10 and len(B['hands']['b']) == 10 and B['hands']['a'] == 10)
check('nobody else sees one', C['hands'] == {'a': 10, 'b': 10} and C['stock'] == 31 and len(C['pile']) == 1); check('nor does the other world hear of it', not said(dan, 'cards'))
check('all different', len(set(A['hands']['a'] + B['hands']['b'] + A['pile'])) == 21)
do(ann, 'move', seat='a', seq=A['seq'], **{'from': 'stock', 'to': 'a'}); A, C = last(ann), last(cat)
check('a card from the pack: seen by who took it', len(A['hands']['a']) == 11 and C['hands']['a'] == 11 and 'c' not in C['log'][-1] and 'c' not in A['log'][-1])
raw = A['hands']['a'][-1]; do(ann, 'move', seat='a', seq=A['seq'] - 1, **{'from': 'a', 'to': 'pile', 'card': raw}); check('judged on what was seen', refused(ann) == 'someone got there first')
do(bob, 'move', seat='a', seq=A['seq'], **{'from': 'a', 'to': 'pile', 'card': raw}); check('not from another\'s hand', refused(bob) == 'That is not your place')
do(bob, 'move', seat='b', seq=A['seq'], **{'from': 'a', 'to': 'b', 'card': raw}); check('nor into one\'s own', refused(bob) == 'Those cards are not yours to move')
do(bob, 'move', seat='b', seq=A['seq'], **{'from': 'b', 'to': 'pile', 'card': raw}); check('nor one that isn\'t there, by its face', refused(bob) == 'That card is not there')
do(ann, 'move', seat='a', seq=A['seq'], note='knock', show=True, **{'from': 'a', 'to': 'pile', 'card': raw}); B = last(bob)
check('thrown down, and the hand laid open', B['pile'][-1] == raw and len(B['hands']['a']) == 10 and isinstance(B['hands']['a'], list) and B['log'][-1] == {'s': 'a', 'o': 'move', 'f': 'a', 't': 'pile', 'c': raw, 'n': 'knock', 'show': True})
do(bob, 'show', seat='b'); check('and the other\'s', isinstance(last(cat)['hands']['b'], list))
eve = come('Eve'); check('who comes later is told of the table', isinstance(said(eve, 'cards')[0]['table'], dict))
# lost, and back with the key
R.left(bob); v = last(cat); check('a lost player\'s seat is kept', v['seats']['b']['name'] == 'Bob' and v['seats']['b']['id'] is None and v['seats']['b']['away'])
bob2 = come('Bob'); do(cat, 'back', key='guess'); check('not for others', refused(cat)); do(bob2, 'back', key='kb'); check('but for Bob', last(cat)['seats']['b'] == {'id': bob2.id, 'name': 'Bob'})
R.left(bob2); R.dealer.expire(); check('for a while', 'b' in R.dealer.tables[('park', 'gin')].seats); R.dealer.expire(0); check('then it is free', 'b' not in last(cat)['seats'])
# one the page plays itself
do(ann, 'sit', seat='b', key='ka', bot='Rose'); A = last(ann); check('Rose sits, played by Ann\'s page', A['seats']['b'] == {'id': ann.id, 'name': 'Rose', 'bot': True}); do(cat, 'sit', seat='c', key='q', bot='Me'); check('only for a player', refused(cat))
do(ann, 'up', seat='a'); check('Ann goes, and Rose; the table is cleared', last(cat) is None and not R.dealer.tables)
for junk in ({}, {'op': 'sit'}, {'op': 'sit', 'seat': ['a'], 'key': 'k'}, {'op': 'sit', 'seat': 'ab', 'key': 'k'}, {'op': None, 'seat': 'a'}): R.message(ann, {'type': 'cards', 'scene': 'park', 'act': 'gin', 'do': junk})
do(ann, 'sit', seat='a', key='k')
for junk in ({'hands': [['a']], 'n': 3}, {'hands': 'a', 'n': 3}, {'hands': ['a'], 'n': 99}, {'hands': ['a', 'a'], 'n': 3}, {'hands': ['z'], 'n': 3}, {'hands': ['a'], 'n': True}): said(ann); do(ann, 'deal', seat='a', seq=1, **junk); check(f'nonsense {junk}', refused(ann) == 'not understood')
do(ann, 'sit', seat='a', key='k', scene='castle'); check('only in one\'s own world', ('castle', 'gin') not in R.dealer.tables)
for _ in range(60): do(ann, 'show', seat='a')
check('not without end', 'too many' in refused(ann))

# the JavaScript one: the same games, step by step (the shuffles made alike: the same numbers drawn)
node = shutil.which('node')
if node:
    rnd, steps = random.Random(5), []
    class Drawn:
        """random.shuffle's part, done as card-dealer.js does it, with numbers that are written down."""
        def shuffle(self, p):
            ns = [rnd.random() for _ in range(51)]; steps.append({'numbers': ns})
            for i, x in zip(range(51, 0, -1), ns): j = int(x * (i + 1)); p[i], p[j] = p[j], p[i]
    cards.shuffler, T, out = Drawn(), cards.Table(), []
    for k in range(4000):
        who = rnd.choice([1, 2, 3]); seat = rnd.choice('aabbc'); hand = T.hands.get(seat) or [0]
        m = rnd.choice([{'op': 'sit', 'key': f'k{who}'}, {'op': 'sit', 'key': f'k{who}', 'bot': 'Rose'}, {'op': 'up'} if rnd.random() < 0.15 else {'op': 'say', 'note': 'pass', 'seq': T.seq}, {'op': 'back', 'key': f'k{who}'}, {'op': 'deal', 'seq': T.seq, 'hands': ['a', 'b'], 'n': 10, 'note': 'n'} if rnd.random() < 0.3 else {'op': 'say', 'seq': T.seq},
            {'op': 'show'} if rnd.random() < 0.2 else {'op': 'nothing'}, *[{'op': 'move', 'seq': T.seq - (rnd.random() < 0.1), 'from': f, 'to': t, 'card': rnd.choice(hand), **({'show': True} if rnd.random() < 0.05 else {})} for f, t in [('stock', seat), ('pile', seat), (seat, 'pile'), (seat, 'pile'), ('a', 'b'), ('pile', 'pile')]]])
        m = {'seat': seat, **m}
        if rnd.random() < 0.02: T.gone(who, 5); steps.append({'gone': who})
        else: steps.append({'who': who, 'm': m}); out.append(T.do(who, f'P{who}', m))
        out.append(json.loads(json.dumps([T.view(1), T.view(3)])))
    js = '''import { CardTable } from %s; const steps = JSON.parse(await new Promise((ok) => { let s = ''; process.stdin.on('data', (d) => s += d).on('end', () => ok(s)); }));
      const numbers = steps.flatMap((s) => s.numbers || []); const T = new CardTable(() => numbers.shift()), out = [];
      for (const s of steps) { if (s.numbers) continue; if (s.gone) T.gone(s.gone, 5); else out.push(T.do(s.who, 'P' + s.who, s.m)); out.push([T.view(1), T.view(3)]); } console.log(JSON.stringify(out));''' % json.dumps('file://' + os.path.join(HERE, '..', 'js', 'card-dealer.js'))
    r = subprocess.run([node, '--input-type=module', '-e', js], input=json.dumps(steps), capture_output=True, text=True); theirs = json.loads(r.stdout) if r.stdout else r.stderr
    n = sum(1 for x in out if x is None); check(f'card-dealer.js does the same through {len(steps)} steps ({n} of them done)', theirs == out and n > 200)
    if theirs != out: print(next(((i, a, b) for i, (a, b) in enumerate(zip(out, theirs)) if a != b), theirs[:600]))
print(f'{ok} of {ok + bad} checks pass'); sys.exit(1 if bad else 0)
