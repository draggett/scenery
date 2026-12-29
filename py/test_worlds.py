"""Each world is a meeting of its own (py/relay.py; Dave, 28 Dec): who is in the park and who is in the castle, at the same place there, hear
nothing of each other, by any kind of message; and the mixer (where aiortc is) plays nobody another world's voices.

    python3 -B py/test_worlds.py
"""
import asyncio, base64, json, os, sys, threading, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import relay, voices

ok = bad = 0
def check(what, cond):
    global ok, bad
    if cond: ok += 1
    else: bad += 1; print('FAIL', what)


class Line:
    """In place of a connection: what is written to it, read back."""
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


class World:
    """What py/serve.py keeps, as far as the relay asks."""
    def __init__(self): self.scenes = {}
    def scene(self, n): return self.scenes.setdefault(n, {'v': 0, 'doors': {}})
    def door(self, n, i, o): self.scene(n)['doors'][i] = o
    def figures(self, n, p): return p
    def act(self, n, a, k, v, *_): self.scene(n)[f'{a}/{k}'] = v; return 1, None
    def release(self, who): return [('castle', 'chess', 'side:w')]


class Log:
    def __init__(self): self.msgs = []
    def history(self, name): return []
    def add(self, m): self.msgs.append(m)


class Still(relay.Relay):
    def _run(self): pass                        # (no loop: the ticks are made here)


log = Log(); R = Still(log, World())
def come(name, scene=None, **more):
    c = relay.Person(R, 'admin', False); c.connection_made(Line())
    R.message(c, {'type': 'hello', 'name': name, **({'scene': scene} if scene is not None else {}), **more}); return c
def said(c, kind=None): out = [m for m in c.tr.got if kind in (None, m['type'])]; c.tr.got.clear(); return out
def hush(): [c.tr.got.clear() for c in R.people.values()]
names = lambda c: [p['hello']['name'] for p in said(c, 'welcome')[0]['peers']]

ann, bob = come('Ann', 'castle'), come('Bob', 'castle')
check('those in the castle meet', names(bob) == ['Ann'] and [m['hello']['name'] for m in said(ann, 'join')] == ['Bob'])
pat = come('Pat', 'park'); check('who comes to the park finds nobody', names(pat) == [] and not said(ann) and not said(bob))
quin = come('Quin', 'park'); check('but the next', names(quin) == ['Pat'] and len(said(pat, 'join')) == 1)
check('a name is one\'s own in all of them', said(come('ann', 'room'), 'welcome')[0]['name'] == 'ann 2')
hush()
# all at the very same place
for c in (ann, bob, pat, quin): R.message(c, {'type': 'state', 'p': [1, 0, 1], 'yaw': 0, 'v': 1, 'f': [1] * 9})
for _ in range(relay.FAR_TICKS + 1): R._tick()
heard = {c.hello['name']: {m['id'] for m in said(c, 'state')} for c in (ann, bob, pat, quin)}
check(f'each sees only those in their own world {heard}', heard == {'Ann': {bob.id}, 'Bob': {ann.id}, 'Pat': {quin.id}, 'Quin': {pat.id}})
check('and is near only them', ann.near == {bob.id} and pat.near == {quin.id})
R.message(ann, {'type': 'chat', 'to': 'all', 'text': 'hallo'}); check('chat to everyone is to that world', len(said(bob, 'chat')) == 1 and not said(pat) and not said(quin) and log.msgs[-1]['to'] == ['Bob']); hush()
R.message(ann, {'type': 'chat', 'to': [pat.id], 'text': 'psst'}); check('nor to one elsewhere, by number', not said(pat) and len(log.msgs) == 1)
R.message(ann, {'type': 'chat', 'to': [], 'group': {'name': 'us', 'members': ['Pat', 'Bob']}, 'text': 'both'}); check('a group: those here now, the others kept for them', len(said(bob, 'chat')) == 1 and not said(pat) and log.msgs[-1]['to'] == ['Pat', 'Bob']); hush()
ann.looks_at = -9; R.message(ann, {'type': 'looks', 'name': 'Ann', 'body': 'nun'}); check('looks', len(said(bob, 'looks')) == 1 and not said(pat)); hush()
R.message(ann, {'type': 'door', 'scene': 'castle', 'id': 'd', 'open': True}); check('a door', len(said(bob, 'door')) == 1 and not said(pat) and not said(ann))
R.message(pat, {'type': 'door', 'scene': 'castle', 'id': 'd', 'open': False}); check('is not to be shut from the park', R.world.scene('castle')['doors'] == {'d': True} and not said(bob))
R.message(ann, {'type': 'act', 'scene': 'castle', 'act': 'chess', 'key': 'k', 'val': 1}); check('an activity', len(said(bob, 'act')) == 1 and len(said(ann, 'act')) == 1 and not said(pat))
R.message(pat, {'type': 'act', 'scene': 'castle', 'act': 'chess', 'key': 'k', 'val': 2}); check('nor is that', not said(bob) and R.world.scene('castle')['chess/k'] == 1)
R.message(ann, {'type': 'figures', 'scene': 'castle', 'figures': {'walkers': {'n': 3}}}); check('the figures', len(said(bob, 'figures')) == 1 and not said(pat)); hush()
R.message(pat, {'type': 'hello', 'name': 'Pat', 'scene': 'castle'}); check('nobody slips over by a second hello', pat.world == 'park' and not said(bob)); hush()
odd = come('Odd', '../castle'); check('a world has a plain name', odd.world is None and names(odd) == []); old = come('Old'); check('older pages meet each other', names(old) == ['Odd'] and not said(ann)); hush()
R.left(ann); check('a leaving, and the seat it frees', [m['type'] for m in said(bob)] == ['leave', 'act'] and not said(pat) and not said(quin))

v = voices.Voices.__new__(voices.Voices); v.key, v.secret = 'worlds', 's'
room = lambda w: json.loads(base64.urlsafe_b64decode(v.token(1, 'Ann', w).split('.')[1] + '=='))['video']['room']
check('LiveKit: a room for each world', len({room('park'), room('castle'), room(None)}) == 3 and room('park') == room('park'))

try: import numpy as np, audio_hub
except ImportError: print('(the mixer not tried: no aiortc here)')
else:
    class Out:
        q = None
    async def mix():
        H = audio_hub.AudioHub.__new__(audio_hub.AudioHub); H.people = {}
        for i, w in ((1, 'castle'), (2, 'castle'), (3, 'park')):
            p = H.people[i] = audio_hub.Person(None, w); p.out = Out(); p.out.q = asyncio.Queue(200); p.inq.append(np.full(audio_hub.CHUNK, 100 * 10 ** (i - 1), np.int16))
        H.people[3].gains = {'1': (1.0, 1.0)}         # (asks to hear the castle)
        t = asyncio.ensure_future(H._mixer()); await asyncio.sleep(0.1); t.cancel()
        return {i: int(H.people[i].out.q.get_nowait()[0]) for i in H.people}
    got = asyncio.run(mix()); check(f'the mixer keeps the worlds apart {got}', got == {1: 1000, 2: 100, 3: 0})
print(f'{ok} of {ok + bad} checks pass'); sys.exit(1 if bad else 0)
