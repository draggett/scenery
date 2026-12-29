"""A screen shared on a room's wall display (py/screens.py): who is told, who gets a pass, and who is put out.

    python3 -B py/test_screens.py
"""
import asyncio, base64, json, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import screens, voices
ok = bad = 0


def check(what, cond):
    global ok, bad
    if cond: ok += 1
    else: bad += 1; print('FAIL', what)


class Media(voices.Voices):
    def __init__(self): self.key, self.secret, self.signal, self.up = 'worlds', 's', 1, True
    here = property(lambda self: self.up)


class Relay:
    voices = Media()


class Person:
    def __init__(self, id, name, p): self.id, self.hello, self.state, self.got, self.world = id, {'name': name}, {'p': p}, [], 'park'
    def send(self, m): self.got.append(m)
    def last(self): return self.got[-1] if self.got else {}


claims = lambda t: json.loads(base64.urlsafe_b64decode(t.split('.')[1] + '=='))
ID = 'cafe/1/screen'; room = screens.places('park')
check(f'the park\'s one display {list(room)}', list(room) == [ID])
IN, OUT, BELOW = [18, 3.15, 26], [24.9, 3.15, 26], [18, 0.15, 26]      # (the meeting room; over the office's wall; the café under it)
check('in the room, not beside or under it', room[ID](IN) and not room[ID](OUT) and not room[ID](BELOW))
check('no such world', screens.places('../park') == {} and screens.places('nowhere') == {})

s = screens.Screens(Relay()); asked = []; s.call = lambda what, room, **m: asked.append((what, room, m.get('identity')))
say = lambda c, do: s.message(c, {'type': 'screen', 'scene': 'park', 'id': ID, 'do': do})
ann, bob, cat = Person(1, 'Ann', IN), Person(2, 'Bob', IN), Person(3, 'Cat', BELOW)
for c in (ann, bob, cat): say(c, 'here')
check('told how it is, coming in', ann.last()['by'] is None and bob.last()['by'] is None); check('not from the room below', not cat.got)
say(cat, 'share'); check('nor can they share', not s.shares)
eve = Person(4, 'Eve', IN); eve.world = 'castle'; say(eve, 'here'); check('nor from the same spot in another world', eve not in s.at and not eve.got)
say(ann, 'share'); a, b = ann.last(), bob.last()
check('all in the room hear who shares', a['by'] == b['by'] == {'id': 1, 'name': 'Ann'} and b['watching'] == 1 and not cat.got)
va, vb = claims(a['token'])['video'], claims(b['token'])['video']
check('one pass to share, one to see', va['canPublish'] and not vb['canPublish'] and vb['canSubscribe'] and va['room'] == vb['room'] and 'roomAdmin' not in vb)
check('a short one', claims(b['token'])['exp'] < time.time() + 61)
cat.state['p'] = IN; s.tick(); check('who comes in later sees it too', claims(cat.last()['token'])['video']['room'] == va['room'] and 'token' not in bob.last() and bob.last()['watching'] == 2)
bob.state['p'] = OUT; s.tick(); check('a step outside is let pass', s.at[bob]['in'])
s.at[bob]['out'] -= 5; s.tick(); check('gone: told so, and put out of it', bob.last()['by'] is None and ('RemoveParticipant', va['room'], '2') in asked)
say(cat, 'share'); r2 = claims(cat.last()['token'])['video']['room']
check('a new share takes over, in a room of its own', ann.last()['by']['id'] == 3 and r2 != va['room'] and ('DeleteRoom', va['room'], None) in asked and not claims(ann.last()['token'])['video']['canPublish'])
say(ann, 'stop'); check('only one\'s own is stopped', s.shares); s.out(cat); check('the sharer leaves: it ends', not s.shares and ann.last()['by'] is None and cat not in s.at)
Relay.voices.up = False; say(ann, 'share'); check('no media server: said so', ann.last().get('why') and not s.shares)
for junk in ({}, {'do': 'share'}, {'do': 1, 'scene': 'park', 'id': ID}, {'do': 'here', 'scene': '../..', 'id': ID}, {'do': 'here', 'scene': 'park', 'id': 'x'}): s.message(bob, junk)
print(f'{ok} of {ok + bad} checks pass'); sys.exit(1 if bad else 0)
