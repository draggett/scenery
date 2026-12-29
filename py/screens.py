"""A screen shared on a room's wall display (Dave, 27 Dec: "we only need to share the screen with other participants in the meeting room").

A display is a piece of furniture { "type": "screen", "share": true } in a world's site.json. A page says when its person has come into such
a room; this checks that by where they are, and only those in the room are told of a share and given a pass to it. Each share is a LiveKit
room of its own (py/voices.py) with a name made for it: who walks out is put out of it, and who shares and walks out stops sharing.

From a page   { type: "screen", do: "here", scene, id } | { ..., do: "gone" } | { ..., do: "share" } | { ..., do: "stop" }
To it         { type: "screen", id, by: null | { id, name }, watching, token?, why? }     (token: a pass, to share with if by is me)
"""
import asyncio, json, math, os, secrets, time, urllib.request

APP = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GROUND, STOREY = 0.15, 3.0      # the ground floor, and floor to floor (js/buildings.js GROUND0, STOREY0)
EDGE, GRACE = 0.35, 2.0         # so far outside the room still counts as in it (m); so long outside it before one is out (s)
PASS = 60                       # a pass lets one in for so long


def places(scene, app=APP):
    """The rooms of a world that have a display to share on: { id: a test of a place [x, y, z], in it or not }."""
    out = {}
    if not scene.replace('-', '').replace('_', '').isalnum(): return out
    try:
        with open(os.path.join(app, 'scenes', scene, 'site.json')) as f: site = json.load(f)
    except (OSError, ValueError): return out
    for b in site.get('objects', []):
        if b.get('type') != 'building': continue
        for s, st in enumerate(b.get('storeys', [])):
            for f in st.get('furniture', []):
                if f.get('type') != 'screen' or f.get('share') is not True: continue
                x, z = f['at'][:2]
                rect = next((r['rect'] for r in st['rooms'] if r['rect'][0] <= x <= r['rect'][2] and r['rect'][1] <= z <= r['rect'][3]), None)
                if rect: out[f"{b['id']}/{s}/screen"] = inside(b, rect, b.get('ground', GROUND) + s * b.get('storeyHeight', STOREY))
    return out


def inside(b, rect, y):
    (bx, bz), (w, d), a = b['at'], b['size'], math.radians(b.get('yaw', 0))
    c, s = math.cos(a), math.sin(a)
    def test(p, edge=0.0):
        dx, dz = p[0] - bx, p[2] - bz
        x, z = c * dx - s * dz + w / 2, s * dx + c * dz + d / 2
        return abs(p[1] - y) < 1.2 and rect[0] - edge <= x <= rect[2] + edge and rect[1] - edge <= z <= rect[3] + edge
    return test


class Screens:
    """Kept by the relay's loop alone."""
    def __init__(self, relay, app=APP):
        self.relay, self.app, self.worlds = relay, app, {}
        self.at = {}            # person -> { place, in, out: when last seen in it }
        self.shares = {}        # place (scene, id) -> { by: person, room }
        self.tasks = set()

    def place(self, scene, id):
        if scene not in self.worlds:
            if len(self.worlds) > 20: return None
            self.worlds[scene] = places(scene, self.app)
        return self.worlds[scene].get(id)

    # ---- from the pages
    def message(self, c, m):
        scene, id, do = m.get('scene'), m.get('id'), m.get('do')
        if not all(isinstance(v, str) and 0 < len(v) <= 80 for v in (scene, id, do)): return
        place, now = (scene, id), time.monotonic()
        if do == 'here':
            if c.world not in (scene, None) or not self.place(scene, id): return
            if (a := self.at.get(c)) and a['place'] != place: self.out(c)
            self.at.setdefault(c, {'place': place, 'in': False, 'out': now}); return self.look(c, now)
        a = self.at.get(c)
        if not a or a['place'] != place: return
        if do == 'gone': self.out(c)
        elif do == 'share' and a['in']:
            v = self.relay.voices
            if not (v and v.here): return c.send({**self.state(place), 'why': 'this server has no media server to pass a screen on with'})
            if (old := self.shares.get(place)) and old['by'] is c: return
            if old: self.close(old['room'])          # (a new share takes over)
            self.shares[place] = {'by': c, 'room': 'screen-' + secrets.token_hex(12)}
            self.tell(place)
        elif do == 'stop' and (s := self.shares.get(place)) and s['by'] is c: self.stop(place)

    # ---- who is in the room
    def look(self, c, now):
        a = self.at[c]
        if c.state and self.place(*a['place'])(c.state['p'], EDGE if a['in'] else 0.0):
            a['out'] = now
            if not a['in']: a['in'] = True; self.tell(a['place'], c)
        elif a['in'] and now - a['out'] > GRACE: self.out(c, keep=True)

    def tick(self):
        now = time.monotonic()
        for c in list(self.at): self.look(c, now)

    def out(self, c, keep=False):
        """They left the room, or the world. (keep: their page has not said so, and they may step back in.)"""
        a = self.at.get(c)
        if not a: return
        was, a['in'] = a['in'], False
        if not keep: del self.at[c]
        if not was: return
        s = self.shares.get(a['place'])
        if s and s['by'] is c: self.stop(a['place'])
        elif s: self.call('RemoveParticipant', s['room'], identity=str(c.id)); self.tell(a['place'], fresh=False)
        if c.hello: c.send({'type': 'screen', 'id': a['place'][1], 'by': None, 'watching': 0})

    # ---- the share
    def there(self, place): return [c for c, a in self.at.items() if a['in'] and a['place'] == place]

    def state(self, place):
        s = self.shares.get(place); by = s and s['by']
        return {'type': 'screen', 'id': place[1], 'by': {'id': by.id, 'name': by.hello['name']} if by else None, 'watching': max(0, len(self.there(place)) - 1) if by else 0}

    def tell(self, place, new=None, fresh=True):
        """How things are, to everyone in the room; with a pass for those who have none yet: all at a new share, else the one who came in (new)."""
        m, s = self.state(place), self.shares.get(place)
        for c in self.there(place):
            c.send({**m, 'token': self.relay.voices.screen_token(s['room'], c.id, c.hello['name'], c is s['by'])} if s and fresh and new in (None, c) else m)

    def stop(self, place):
        s = self.shares.pop(place, None)
        if s: self.close(s['room']); self.tell(place)

    def close(self, room): self.call('DeleteRoom', room)

    def call(self, what, room, **more):
        """Asked of LiveKit, off the loop."""
        v = self.relay.voices
        if not (v and v.here): return
        def ask():
            try:
                req = urllib.request.Request(f'http://127.0.0.1:{v.signal}/twirp/livekit.RoomService/{what}', json.dumps({'room': room, **more}).encode(),
                                             {'Content-Type': 'application/json', 'Authorization': 'Bearer ' + v.admin_token(room)})
                urllib.request.urlopen(req, timeout=5).read()
            except OSError as e:
                if getattr(e, 'code', 0) != 404: print(f'screens: {what}: {e}', flush=True)      # (404: gone already)
        t = asyncio.ensure_future(self.relay.loop.run_in_executor(None, ask)); self.tasks.add(t); t.add_done_callback(self.tasks.discard)
