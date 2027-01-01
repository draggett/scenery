"""The meeting's relay: who is here, and what they send each other (22 Dec; notes/performance.md, notes/scaling-study.md section 4).

One event loop on one thread carries everyone; before, each person had a thread, every message was written to each of the
others in turn, and at 40 to 60 people the threads fought over the interpreter and the delays ran to seconds. py/serve.py
answers the handshake and hands the connection over (Relay.adopt). The messages are as described at the top of py/serve.py.

States (where people are) are kept as they come, and every TICK each person is sent in one piece those that concern them:
  the nearest CLOSE people within NEAR m    each state (15 a second from someone moving), the live face only within FACE m
  others within FAR m                       5 a second
  beyond                                    1 a second
Someone whose line is slow misses states rather than falling behind (SLOW), and someone unheard of for SILENT s is let go.
Only this loop's thread touches the people; the page server's threads read `looks` alone.
"""
import asyncio, json, re, secrets, socket, struct, threading, time

from cards import Dealer
from screens import Screens

MAX_CLIENTS = 100
MAX_SOUND = 32                  # of whom this many with sound (py/audio_hub.py mixes for each; its ports are 50)
CHAT_RATE = 10
DOOR_RATE = 20                  # door changes in 10 s from anyone
ACT_RATE, ACT_KEYS, ACT_VAL = 20, 300, 4096  # activity changes in 10 s from anyone; keys per activity; value bytes (a game of chess is one list of its moves, 8 bytes each: 512 stopped it at White's 33rd)
TICK = 1 / 30
NEAR, FAR, FACE, CLOSE = 25.0, 60.0, 12.0, 30
MID_TICKS, FAR_TICKS = 6, 30
SLOW, STUCK = 128 << 10, 16 << 20   # bytes waiting for someone: no more states; let go
SILENT = 180
BIGGEST = 4 << 20               # (4 MB: a hello with three close-up face photos)
HEAVY = ('shape', 'photo', 'photo3', 'photoFix', 'photoExpr')
fold = lambda n: ' '.join(n.split()).casefold()                # names compared without case or extra spaces
number = lambda x: isinstance(x, (int, float)) and not isinstance(x, bool)
pack = lambda m: json.dumps(m, separators=(',', ':'))


def is_fixes(l, n):
    """Patches of bad colouring put right by hand (js/face-fixes.js isFixes): [{at: [n coordinates and a radius, ...], good: [n]}]."""
    num = lambda v: type(v) in (int, float) and abs(v) < 10
    return isinstance(l, list) and len(l) <= 60 and all(isinstance(f, dict) and set(f) == {'at', 'good'} and isinstance(f['at'], list) and 0 < len(f['at']) <= 4000
        and len(f['at']) % (n + 1) == 0 and isinstance(f['good'], list) and len(f['good']) == n and all(num(v) for v in f['at'] + f['good']) for f in l)


def parse_hello(m):
    """Who someone is and how they look (a hello, or a change of looks), checked: the hello kept and sent on."""
    hello = {'name': str(m.get('name', ''))[:40], 'body': str(m.get('body', ''))[:40]}
    sh = m.get('shape')                 # face shape: {'m': key points x 1000, 's': strength}
    pts = lambda a: isinstance(a, list) and len(a) <= 400 and all(isinstance(x, int) and abs(x) < 5000 for x in a)
    if isinstance(sh, dict) and pts(sh.get('m')) and isinstance(sh.get('s', 1), (int, float)):
        hello['shape'] = {'m': sh['m'], 's': max(0, min(3, sh.get('s', 1)))}
        if pts(sh.get('l')) and pts(sh.get('r')) and all(isinstance(sh.get(k), (int, float)) and abs(sh[k]) < 2 for k in ('yl', 'yr')):
            hello['shape'].update(l=sh['l'], r=sh['r'], yl=sh['yl'], yr=sh['yr'])   # the side profiles and their turns
        if isinstance(sh.get('hl'), (int, float)) and 0 < sh['hl'] < 6:
            hello['shape']['hl'] = sh['hl']   # the hairline's height (stage H)
        x = sh.get('x')                 # the face in 3D: 478 landmarks x, y, z in 0.1 mm (js/face-3d.js)
        if isinstance(x, list) and len(x) == 478 * 3 and all(isinstance(v, int) and abs(v) < 20000 for v in x):
            hello['shape']['x'] = x
    ph = m.get('photo')                 # a face picture, only if its owner chose to share it
    if isinstance(ph, dict) and isinstance(ph.get('jpg'), str) and ph['jpg'].startswith('data:image/jpeg;base64,') and len(ph['jpg']) < 400000 \
            and isinstance(ph.get('lm'), list) and len(ph['lm']) <= 1000 and all(isinstance(x, int) and abs(x) < 10000 for x in ph['lm']):
        hello['photo'] = {'jpg': ph['jpg'], 'lm': ph['lm']}
    p3 = m.get('photo3')                # three face photos (crops, where they were, landmarks), only if shared
    ok3 = lambda v: isinstance(v, dict) and isinstance(v.get('jpg'), str) and v['jpg'].startswith('data:image/jpeg;base64,') and len(v['jpg']) < 800000 \
        and isinstance(v.get('crop'), list) and len(v['crop']) == 2 and all(isinstance(x, int) and 0 <= x < 10000 for x in v['crop']) \
        and all(isinstance(v.get(k), int) and 0 < v[k] < 10000 for k in ('W', 'H')) \
        and isinstance(v.get('lm'), list) and len(v['lm']) == 478 * 3 and all(isinstance(x, int) and abs(x) < 20000 for x in v['lm'])
    if isinstance(p3, list) and len(p3) == 3 and all(ok3(v) for v in p3):
        # f: the camera's focal length in pixels, from the distance given (optional)
        hello['photo3'] = [{**{k: v[k] for k in ('jpg', 'crop', 'W', 'H', 'lm')}, **({'f': v['f']} if isinstance(v.get('f'), int) and 100 < v['f'] < 20000 else {})} for v in p3]
        if is_fixes(m.get('photoFix'), 3): hello['photoFix'] = m['photoFix']      # its patches of bad colouring put right (js/face-fixes.js)
        pe = m.get('photoExpr')         # their own expressions' creases and movement (js/face-creases.js), with the photos only
        ints = lambda a, n, top: isinstance(a, list) and len(a) == n and all(isinstance(v, int) and not isinstance(v, bool) and abs(v) <= top for v in a)
        if isinstance(pe, dict) and isinstance(pe.get('jpg'), str) and pe['jpg'].startswith('data:image/jpeg;base64,') and len(pe['jpg']) < 300000 \
                and ints(pe.get('lm'), 936, 20000) and isinstance(pe.get('bs'), list) and len(pe['bs']) == 4 and all(ints(b, 0, 0) or ints(b, 43, 100) for b in pe['bs']) and ints(pe.get('mv'), 7, 120):
            hello['photoExpr'] = {k: pe[k] for k in ('jpg', 'lm', 'bs', 'mv')}
            more = pe.get('more')       # the ten values added on 31 Dec (js/face-drive.js BS_MORE), if they have them
            if isinstance(more, list) and len(more) == 4 and all(ints(b, 0, 0) or ints(b, 10, 100) for b in more): hello['photoExpr']['more'] = more
            ex, some = pe.get('extra'), lambda a, n: isinstance(a, list) and len(a) == 2 and all(ints(b, 0, 0) or ints(b, n, 100) for b in a)      # disgust and pressed lips (31 Dec), if they have either
            if isinstance(ex, dict) and isinstance(ex.get('jpg'), str) and ex['jpg'].startswith('data:image/jpeg;base64,') and len(ex['jpg']) < 150000 and some(ex.get('bs'), 43) and some(ex.get('more'), 10):
                hello['photoExpr']['extra'] = {k: ex[k] for k in ('jpg', 'bs', 'more')}
    hs = m.get('hairStyle')             # strand hair style (a name from js/strand-hair.js STYLES)
    if isinstance(hs, str) and hs.isalpha() and len(hs) <= 20:
        hello['hairStyle'] = hs
    gl = m.get('glasses')               # glasses: style, frame colour, lenses (names from js/glasses.js; PLAN.md stage G)
    nm = lambda x: isinstance(x, str) and 0 < len(x) <= 20 and all(ch.islower() or ch == ' ' for ch in x)
    if isinstance(gl, dict) and all(nm(gl.get(k)) for k in ('style', 'frame', 'lens')):
        hello['glasses'] = {k: gl[k] for k in ('style', 'frame', 'lens')}
    if isinstance(m.get('hat'), str) and re.fullmatch(r'[a-z-]{1,20}', m['hat']):   # a hat (a name from js/hats.js)
        hello['hat'] = m['hat']
    wr = m.get('wear')                  # clothes from the wardrobe: an outfit, and a fabric and colours for its parts (names from js/wardrobe.js, js/fabric.js)
    word, colour = (lambda x: isinstance(x, str) and re.fullmatch(r'[a-z0-9_-]{1,24}', x)), (lambda x: isinstance(x, str) and re.fullmatch(r'#[0-9a-f]{6}', x))
    if isinstance(wr, dict) and word(wr.get('outfit')):
        cl = wr.get('cloths') if isinstance(wr.get('cloths'), dict) and len(wr['cloths']) <= 8 else {}
        cl = {k: {q: c[q] for q in ('fabric', 'colour', 'colour2') if q in c} for k, c in cl.items() if word(k) and isinstance(c, dict) and word(c.get('fabric')) and colour(c.get('colour')) and ('colour2' not in c or colour(c['colour2']))}
        hello['wear'] = {'outfit': wr['outfit'], **({'cloths': cl} if cl else {})}
    hc = m.get('hair')                  # hair colour, linear RGB (PLAN.md stage H)
    if isinstance(hc, list) and len(hc) == 3 and all(isinstance(x, (int, float)) and 0 <= x <= 1 for x in hc):
        hello['hair'] = hc
    sk = m.get('skin')                  # skin colour, linear RGB (PLAN.md stage P)
    if isinstance(sk, list) and len(sk) == 3 and all(isinstance(x, (int, float)) and 0 <= x <= 4 for x in sk):
        hello['skin'] = sk
    ey = m.get('eyes')                  # eye colour, linear RGB (Dave, 4 Dec)
    if isinstance(ey, list) and len(ey) == 3 and all(isinstance(x, (int, float)) and 0 <= x <= 4 for x in ey):   # (past 1: a glow, the red eyes)
        hello['eyes'] = ey
    return hello


def now_ms():
    return int(time.time() * 1000)


def figures_patch(m):
    """An admin's change to the figures, checked: only the known parts, in range; None if anything is wrong."""
    if not isinstance(m, dict) or not m or any(k not in ('walkers', 'groups', 'dance') for k in m): return None
    word = lambda x, n=80: isinstance(x, str) and 0 < len(x) <= n and x.isprintable()   # (ids like 'cafe/1/meetingTable@4.75,4.5')
    count = lambda x, lo, hi: isinstance(x, int) and not isinstance(x, bool) and lo <= x <= hi
    out = {}
    if 'walkers' in m:
        w = m['walkers']
        if w is not None and not (isinstance(w, dict) and count(w.get('n'), 1, 60)): return None
        out['walkers'] = None if w is None else {'n': w['n']}
    if 'groups' in m:
        g = m['groups']
        if not isinstance(g, dict) or len(g) > 40: return None
        out['groups'] = {}
        for gid, v in g.items():
            if not word(gid) or not (v is None or (isinstance(v, dict) and count(v.get('n'), 1, 30))): return None
            out['groups'][gid] = None if v is None else {'n': v['n']}
    if 'dance' in m:
        d = m['dance']
        if d is not None and not (isinstance(d, dict) and word(d.get('floor')) and count(d.get('n'), 1, 6) and word(d.get('dance'))
                                  and d.get('layout') in ('circle', 'rows', 'line', 'pairs', 'scatter') and d.get('timing') in ('sync', 'offset')):
            return None
        out['dance'] = None if d is None else {k: d[k] for k in ('floor', 'n', 'dance', 'layout', 'timing')}
    return out


def frame(text, op=1):
    data = text.encode() if isinstance(text, str) else text
    n = len(data)
    return bytes([0x80 | op]) + (bytes([n]) if n < 126 else bytes([126]) + struct.pack('>H', n) if n < 65536 else bytes([127]) + struct.pack('>Q', n)) + data


def unmask(data, mask):
    """All of it at once, as one great number (a byte at a time took 115 ms a MB, everyone waiting)."""
    n = len(data)
    return (int.from_bytes(data, 'little') ^ int.from_bytes((mask * (n // 4 + 1))[:n], 'little')).to_bytes(n, 'little')


def parse_state(m):
    """Where someone is and what they are doing, checked: only the known parts."""
    p = m.get('p')
    if not (isinstance(p, list) and len(p) == 3 and all(number(x) and abs(x) < 1e5 for x in p)): return None
    state = {'p': p, **{k: m[k] for k in ('yaw', 'v', 't') if number(m.get(k))}}
    if m.get('k') == 1: state['k'] = 1         # speaking (the others turn to listen)
    wv = m.get('w')                     # waving: [to whom (id), which wave, 1 if waving back]
    if isinstance(wv, list) and len(wv) == 3 and all(isinstance(x, int) and not isinstance(x, bool) for x in wv):
        state['w'] = wv
    g = m.get('g')                      # reaching (an activity's skill): [hand 0|1, x, y, z, seq, ms, action]
    if isinstance(g, list) and len(g) in (6, 7) and all(number(x) for x in g):
        state['g'] = g
    f = m.get('f')                      # the live face: up to 64 numbers
    if isinstance(f, list) and len(f) <= 64 and all(number(x) for x in f):
        state['f'] = f
        fx = m.get('fx')                # its ten values added on 31 Dec (js/face-drive.js BS_MORE)
        if isinstance(fx, list) and len(fx) == 10 and all(number(x) for x in fx): state['fx'] = fx
        vs = m.get('vs')                # the mouth's 14 shapes for speech, while the voice moves it (js/face-shapes.js SAID)
        if isinstance(vs, list) and len(vs) == 14 and all(number(x) for x in vs): state['vs'] = vs
    st = m.get('s')                     # seated: [seat name, height, front edge], and while
    # getting up or sitting down [kind, seconds in, side, chair back] (js/seating.js)
    if isinstance(st, list) and len(st) in (3, 7) and isinstance(st[0], str) and len(st[0]) <= 80 and all(isinstance(x, (int, float)) for x in st[1:]):
        state['s'] = st
    return state


class Person(asyncio.Protocol):
    """One page's connection: its WebSocket frames in, ours out."""
    def __init__(self, relay, role, signed):
        self.relay, self.role, self.signed = relay, role, signed
        self.id = self.hello = self.state = self.tr = None
        self.world = None                       # which world they are in (their hello's "scene"): they meet those in the same one
        self.buf, self.parts, self.size = bytearray(), [], 0
        self.chat, self.doors, self.acts, self.cards, self.looks_at, self.key = [], [], [], [], 0, None
        self.fresh = False                      # a state not sent on yet
        self.whole = self.plain = None          # its frame with the face, and without
        self.near, self.mid, self.face = set(), set(), set()     # whose states come to me often, and with the face
        self.sent = {}                          # id -> the tick theirs last came to me
        self.heard = time.monotonic()

    # ---- the connection
    def connection_made(self, tr):
        self.tr = tr; self.relay.joined(self)

    def connection_lost(self, exc):
        self.relay.left(self)

    def send(self, m):
        self.write(frame(pack(m)))

    def write(self, data):
        if self.tr is None or self.tr.is_closing(): return
        if self.tr.get_write_buffer_size() > STUCK: return self.tr.abort()
        self.tr.write(data)

    def data_received(self, data):
        self.heard = time.monotonic()
        b = self.buf; b += data; at = 0
        while len(b) - at >= 2:
            fin, op, masked, n, h = b[at] & 0x80, b[at] & 0x0F, b[at + 1] & 0x80, b[at + 1] & 0x7F, at + 2
            if n == 126:
                if len(b) < h + 2: break
                n = struct.unpack_from('>H', b, h)[0]; h += 2
            elif n == 127:
                if len(b) < h + 8: break
                n = struct.unpack_from('>Q', b, h)[0]; h += 8
            if n > BIGGEST or self.size + n > BIGGEST: return self.tr.abort()
            end = h + (4 if masked else 0) + n
            if len(b) < end: break
            part = unmask(bytes(b[end - n:end]), bytes(b[h:h + 4])) if masked else bytes(b[end - n:end])
            at = end
            if op == 0x8:                       # close
                self.write(frame(part[:2], 0x8)); self.tr.close(); break
            if op == 0x9: self.write(frame(part, 0xA)); continue    # ping, pong
            if op not in (0x0, 0x1): continue
            self.parts.append(part); self.size += n
            if not fin: continue
            whole, self.parts, self.size = b''.join(self.parts), [], 0
            try: m = json.loads(whole.decode('utf-8', 'replace'))
            except (ValueError, RecursionError): continue
            if not isinstance(m, dict): continue
            try: self.relay.message(self, m)
            except Exception as e: print(f'meeting: a {str(m.get("type"))[:20]} message from #{self.id}: {e!r}', flush=True)   # (theirs alone: the rest go on)
        del b[:at]


class Relay:
    def __init__(self, chat_log=None, world=None, hub=None, most=None, voices=None):
        self.voices = voices                    # (py/voices.py, when LiveKit is here)
        self.chat_log, self.world, self.hub, self.most = chat_log, world, hub, most or MAX_CLIENTS
        self.people = {}                        # id -> Person
        self.looks = {}                         # key -> the heavy part of someone's looks (JSON bytes), while they are here
        self.next_id, self.tick, self.stats = 1, 0, {'late': 0}
        self.screens = Screens(self)            # (a screen shared on a room's display: py/screens.py)
        self.dealer = Dealer(self)              # (packs of cards, each hand told only to its holder: py/cards.py)
        self.loop = asyncio.new_event_loop()
        threading.Thread(target=self._run, daemon=True, name='meeting').start()

    def _run(self):
        asyncio.set_event_loop(self.loop)
        self.ticker = self.loop.create_task(self._ticks())
        self.loop.run_forever()

    def adopt(self, sock, role, signed):
        """A connection whose handshake is done (from the page server's thread): it is ours now."""
        async def take():
            try: await self.loop.connect_accepted_socket(lambda: Person(self, role, signed), sock)
            except OSError: sock.close()
        sock.setblocking(False)
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_KEEPALIVE, 1)
        asyncio.run_coroutine_threadsafe(take(), self.loop)

    # ---- coming and going
    def joined(self, c):
        if len(self.people) >= self.most:
            c.send({'type': 'full', 'most': self.most}); return c.tr.close()
        c.id = self.next_id; self.next_id += 1
        self.people[c.id] = c

    def left(self, c):
        if self.people.get(c.id) is not c: return
        del self.people[c.id]; self.looks.pop(c.key, None)
        self.screens.out(c); self.dealer.left(c)
        if self.hub: self.hub.leave(c.id)
        gone = self.world.release(c.id) if self.world else []      # (the activity roles they held)
        if c.hello: self.tell({'type': 'leave', 'id': c.id}, self.beside(c))
        for sn, an, k in gone: self.tell({'type': 'act', 'scene': sn, 'act': an, 'key': k, 'val': None, 't': now_ms(), 'by': c.id}, self.inside(sn))
        for o in self.people.values(): o.sent.pop(c.id, None)

    # Each world is a meeting of its own (Dave, 28 Dec: "Yes, fix that": people in the park and in the castle were told of each other)
    def beside(self, c):
        """The others in the same world."""
        return [o for o in self.people.values() if o is not c and o.hello and o.world == c.world]

    def inside(self, world):
        """All in a world (and pages from before 28 Dec, which don't say where they are)."""
        return [o for o in self.people.values() if o.hello and o.world in (world, None)]

    def may(self, c, world):
        """What is changed in a world is changed by those in it."""
        return self.word(world, 40) and c.world in (world, None)

    @staticmethod
    def tell(m, people):
        data = frame(pack(m))
        for c in people: c.write(data)

    def own_name(self, want, c):
        """A name of one's own: one in use by someone else gets a number."""
        base = ' '.join(want.split())[:36] or 'Guest'
        taken = {fold(o.hello['name']) for o in self.people.values() if o is not c and o.hello}
        name, n = base, 2
        while fold(name) in taken: name, n = f'{base} {n}', n + 1
        return name

    def dress(self, c, m):
        """How someone looks, checked and kept: what is heavy in it (face shape, photos) apart, under a key only those here learn."""
        hello = parse_hello(m); hello['name'] = self.own_name(hello['name'], c)
        heavy = {k: hello[k] for k in HEAVY if k in hello}
        self.looks.pop(c.key, None); c.key = None
        body = pack(heavy).encode() if heavy else b''
        if len(body) > 1500:
            for k in heavy: del hello[k]
            c.key = hello['more'] = secrets.token_urlsafe(16); self.looks[c.key] = body
        c.hello = hello
        return hello

    # ---- where everyone is
    async def _ticks(self):
        t = self.loop.time()
        while True:
            t += TICK
            wait = t - self.loop.time()
            if wait < -0.5: self.stats['late'] += 1; t = self.loop.time()      # fell behind (a stall): on from now
            await asyncio.sleep(max(0, wait))
            try: self._tick()
            except Exception as e: print(f'meeting: {e!r}', flush=True)

    def _tick(self):
        self.tick += 1; n = self.tick
        if n % 15 == 0: self._who_is_near(); self.screens.tick()
        if n % 300 == 0:
            now = time.monotonic()
            for c in list(self.people.values()):
                if now - c.heard > (SILENT if c.hello else 30): c.tr.abort()
        moved = [c for c in self.people.values() if c.fresh]
        if not moved: return
        for c in moved: c.fresh = False
        for r in self.people.values():
            if not r.hello or r.tr.get_write_buffer_size() > SLOW: continue
            near, mid, face, sent, world, out = r.near, r.mid, r.face, r.sent, r.world, []
            for c in moved:
                if c.world != world: continue
                i = c.id
                if i not in near and n - sent.get(i, -FAR_TICKS) < (MID_TICKS if i in mid else FAR_TICKS): continue
                if c is r: continue
                sent[i] = n; out.append(c.whole if i in face else c.plain)
            if out: r.write(b''.join(out))

    def _who_is_near(self):
        worlds = {}
        for c in self.people.values():
            if c.state: worlds.setdefault(c.world, []).append((c, c.state['p'][0], c.state['p'][2]))
        for r, x, z, at in [(*one, at) for at in worlds.values() for one in at]:
            d = sorted(((a - x) ** 2 + (b - z) ** 2, c.id) for c, a, b in at if c is not r and (a - x) ** 2 + (b - z) ** 2 < FAR * FAR)
            close = [(q, i) for q, i in d[:CLOSE] if q < NEAR * NEAR]
            r.near, r.face = {i for _, i in close}, {i for q, i in close if q < FACE * FACE}
            r.mid = {i for _, i in d}

    # ---- what they say
    def message(self, c, m):
        kind = m.get('type')
        do = getattr(self, 'on_' + kind.replace('-', '_'), None) if isinstance(kind, str) else None
        if do and (c.hello or kind in ('hello', 'ping', 'rtc-offer')) and self.people.get(c.id) is c: do(c, m)

    def on_state(self, c, m):
        state = parse_state(m)
        if state is None: return
        first = c.state is None
        c.state = state; c.fresh = True
        c.whole = frame(pack({'type': 'state', 'id': c.id, **state}))
        c.plain = frame(pack({'type': 'state', 'id': c.id, **{k: v for k, v in state.items() if k not in ('f', 'fx', 'vs')}})) if 'f' in state else c.whole
        if first: self._who_is_near()

    def on_hello(self, c, m):
        if m.get('role') == 'guest': c.role = 'guest'      # (only ever down: for testing)
        if not c.hello and isinstance(m.get('scene'), str) and re.fullmatch(r'[A-Za-z0-9_-]{1,40}', m['scene']): c.world = m['scene']      # (once: another world is another connection)
        hello = self.dress(c, m)
        peers = [{'id': o.id, 'hello': o.hello, 'state': o.state} for o in self.beside(c)]
        c.send({'type': 'welcome', 'id': c.id, 'name': hello['name'], 'peers': peers, 'role': c.role, 'signedIn': c.signed, 'time': now_ms(), 'world': self.world.scenes if self.world else {}})
        self.dealer.welcome(c)
        self.tell({'type': 'join', 'id': c.id, 'hello': hello}, self.beside(c))
        if self.chat_log: c.send({'type': 'chat-history', 'messages': self.chat_log.history(hello['name'])})

    def on_looks(self, c, m):
        # a change of looks (Dave, 5 Dec: back to the avatar settings and into the park again changes how
        # one looks, nothing else): the same checks as a hello; to the others as {"type": "looks", "id",
        # "hello"}, and {"type": "looks-ok", "name"} back; at most one every 2 s
        now = time.monotonic()
        if now - c.looks_at < 2: return
        c.looks_at = now; hello = self.dress(c, m)
        c.send({'type': 'looks-ok', 'name': hello['name']})
        self.tell({'type': 'looks', 'id': c.id, 'hello': hello}, self.beside(c))

    def on_ping(self, c, m):
        c.send({'type': 'pong', 'c': m['c'] if number(m.get('c')) else 0, 't': now_ms()})

    def on_rtc_offer(self, c, m):
        # meeting audio: the browser's WebRTC offer, our answer back (PLAN.md stage A)
        if not (isinstance(m.get('sdp'), str) and len(m['sdp']) < 20000): return
        if not self.hub or not c.hello: return c.send({'type': 'rtc-unavailable'})
        if len([i for i in list(self.hub.people) if i != c.id]) >= MAX_SOUND:
            return c.send({'type': 'rtc-unavailable', 'why': f'the sound has room for {MAX_SOUND} people, and they are all here'})
        async def answer():
            try: c.send({'type': 'rtc-answer', 'sdp': await self.loop.run_in_executor(None, self.hub.offer, c.id, m['sdp'], c.world)})
            except Exception as e: c.send({'type': 'rtc-unavailable', 'why': str(e)[:200]})
            if self.people.get(c.id) is not c: self.hub.leave(c.id)      # (gone meanwhile)
        t = self.loop.create_task(answer()); c.answering = t              # (kept, or it might be collected half way)

    def on_voices(self, c, m):
        # voices by the media server (py/voices.py): a pass to come in with; without one the page uses the mixer above
        if not c.hello: return
        if not (self.voices and self.voices.here): return c.send({'type': 'voices'})
        c.send({'type': 'voices', 'token': self.voices.token(c.id, c.hello['name'], c.world)})

    def on_gains(self, c, m):
        # meeting audio: how loud each other person is to me, left and right (step A2)
        if not self.hub or not isinstance(m.get('g'), dict) or len(m['g']) > MAX_CLIENTS * 2: return
        ok = lambda v: isinstance(v, list) and len(v) == 2 and all(number(x) and 0 <= x <= 2 for x in v)
        self.hub.set_gains(c.id, {str(k)[:12]: (float(v[0]), float(v[1])) for k, v in m['g'].items() if ok(v)})

    def on_chat(self, c, m):
        # chat with named people or a named group (or everyone here, in the same world)
        text = m.get('text')
        if not (isinstance(text, str) and text.strip() and len(text) <= 1000): return
        to, gr, now, most = m.get('to'), m.get('group'), time.monotonic(), self.most * 2
        nm = lambda x: isinstance(x, str) and 0 < len(x) <= 40
        group = {'name': gr['name'], 'members': gr['members']} if isinstance(gr, dict) and nm(gr.get('name')) \
            and isinstance(gr.get('members'), list) and len(gr['members']) <= most and all(nm(x) for x in gr['members']) else None
        c.chat = [t for t in c.chat if now - t < 10]
        if len(c.chat) >= CHAT_RATE: return c.send({'type': 'chat-refused', 'why': 'too many messages: wait a few seconds'})
        c.chat.append(now)
        name, here = c.hello['name'], {o.id: o.hello['name'] for o in self.beside(c)}
        if group:                   # a group: its members here, by name; the rest when they come
            want = {fold(x) for x in group['members']} - {fold(name)}
            ids = [i for i, n in here.items() if fold(n) in want]
            names = [x for x in dict.fromkeys(group['members']) if fold(x) != fold(name)]
        elif to == 'all': ids = list(here); names = [here[i] for i in ids]
        else:
            ids = [i for i in dict.fromkeys(x for x in to if isinstance(x, int)) if i in here] if isinstance(to, list) and len(to) <= most else []
            names = [here[i] for i in ids]
        if not names: return
        t, everyone = now_ms(), to == 'all' and not group
        if self.chat_log: self.chat_log.add({'t': t, 'from': name, 'to': names, **({'all': True} if everyone else {}), **({'group': group} if group else {}), 'text': text})
        data = frame(pack({'type': 'chat', 'from': c.id, 'name': name, 'to': 'all' if everyone else ids, 'toNames': names, 'text': text, 't': t, **({'group': group} if group else {})}))
        for o in [self.people[i] for i in ids] + [c]: o.write(data)

    @staticmethod
    def word(x, n): return isinstance(x, str) and 0 < len(x) <= n

    def on_screen(self, c, m): self.screens.message(c, m)

    def on_cards(self, c, m): self.dealer.message(c, m)

    def on_door(self, c, m):
        # a door opened or shut: anyone here may (it is part of moving about)
        if not self.world or not self.may(c, m.get('scene')) or not self.word(m.get('id'), 80) or not isinstance(m.get('open'), bool): return
        now = time.monotonic(); c.doors = [t for t in c.doors if now - t < 10]
        if len(c.doors) >= DOOR_RATE: return
        c.doors.append(now); self.world.door(m['scene'], m['id'], m['open'])
        self.tell({'type': 'door', 'scene': m['scene'], 'id': m['id'], 'open': m['open'], 'by': c.id}, [o for o in self.inside(m['scene']) if o is not c])

    def on_figures(self, c, m):
        # the walkers, seated groups and dancers: admins only
        if not self.world or not self.may(c, m.get('scene')): return
        patch = figures_patch(m.get('figures'))
        if c.role != 'admin' or patch is None:
            return c.send({'type': 'figures-refused', 'why': 'only an admin can change the figures' if patch is not None else 'not understood'})
        figs = self.world.figures(m['scene'], patch)
        self.tell({'type': 'figures', 'scene': m['scene'], 'v': self.world.scene(m['scene'])['v'], 'figures': figs, 'by': c.id}, self.inside(m['scene']))

    def on_act(self, c, m):
        # an activity's shared state (py/serve.py, at the top): anyone may, an "admin:" key admins only
        act, key, val, seen = m.get('act'), m.get('key'), m.get('val'), m.get('if')
        if not self.world or not self.may(c, m.get('scene')) or not self.word(act, 40) or not all(ch.isalnum() or ch in '-_' for ch in act) or not self.word(key, 80): return
        now = time.monotonic(); c.acts = [t for t in c.acts if now - t < 10]
        why = 'too many changes: wait a few seconds' if len(c.acts) >= ACT_RATE else 'too large' if val is not None and len(json.dumps(val)) > ACT_VAL \
            else 'only an admin can' if key.startswith('admin:') and c.role != 'admin' else 'not understood' if seen is not None and not number(seen) else None
        lease, stale = m.get('lease') is True, None
        if not why:
            c.acts.append(now)
            t, stale = self.world.act(m['scene'], act, key, val, c.id, c.hello['name'], lease, seen)
            if t is None: why = 'someone got there first'
        ref = {'ref': m['ref']} if isinstance(m.get('ref'), int) and not isinstance(m.get('ref'), bool) else {}
        what = {'scene': m['scene'], 'act': act, 'key': key}
        if why: c.send({'type': 'act-refused', **what, 'why': why, **ref, **({'stale': True, 'entry': stale} if why == 'someone got there first' else {})})
        else: self.tell({'type': 'act', **what, 'val': val, 't': t, 'by': c.id, 'name': c.hello['name'], **ref, **({'lease': c.id} if lease and val is not None else {})}, self.inside(m['scene']))
