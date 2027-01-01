"""Shared activity changes checked against what the sender saw (docs/chess-activity-plan.md 4.1; Dave, 19 Dec: "Start
stage 2"): starts py/serve.py in a scratch folder and talks to it as two pages would.

    python3 -B py/test_acts.py
"""
import base64, json, os, socket, struct, subprocess, sys, tempfile, time

HERE = os.path.dirname(os.path.abspath(__file__))
ok = bad = 0


def check(what, cond):
    global ok, bad
    if cond: ok += 1
    else: bad += 1; print('FAIL', what)


class Page:
    """A WebSocket client, enough for the server's text frames."""
    def __init__(self, port, name):
        self.s = socket.create_connection(('127.0.0.1', port), timeout=5)
        key = base64.b64encode(os.urandom(16)).decode()
        self.s.sendall(f'GET /ws HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n'.encode())
        head = b''
        while b'\r\n\r\n' not in head: head += self.s.recv(1)
        assert b' 101 ' in head.split(b'\r\n')[0], head
        self.buf = b''; self.got = []
        self.send({'type': 'hello', 'name': name, 'avatar': 'f_med_nrw_body_01', 'scene': 'castle'})
        self.welcome = self.wait(lambda m: m['type'] == 'welcome')

    def send(self, m):
        data, mask = json.dumps(m).encode(), os.urandom(4)
        n = len(data)
        head = bytes([0x81]) + (bytes([0x80 | n]) if n < 126 else bytes([0x80 | 126]) + struct.pack('>H', n))
        self.s.sendall(head + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(data)))

    def frames(self):
        while True:
            if len(self.buf) >= 2:
                n, at = self.buf[1] & 0x7f, 2
                if n == 126: n, at = struct.unpack('>H', self.buf[2:4])[0], 4
                elif n == 127: n, at = struct.unpack('>Q', self.buf[2:10])[0], 10
                if len(self.buf) >= at + n:
                    op, data, self.buf = self.buf[0] & 0x0f, self.buf[at:at + n], self.buf[at + n:]
                    if op == 1: self.got.append(json.loads(data))
                    continue
            try: chunk = self.s.recv(65536)
            except socket.timeout: return
            if not chunk: return
            self.buf += chunk
            self.s.settimeout(0.3)

    def wait(self, test, secs=3):
        end = time.time() + secs
        while time.time() < end:
            for i, m in enumerate(self.got):
                if test(m): return self.got.pop(i)
            self.frames()
        return None


def free_port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); return p


root = tempfile.mkdtemp(prefix='acts-')
port = free_port()
srv = subprocess.Popen([sys.executable, '-B', os.path.join(HERE, 'serve.py'), str(port), root], stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
try:
    for _ in range(50):
        try: socket.create_connection(('127.0.0.1', port), timeout=0.2).close(); break
        except OSError: time.sleep(0.1)
    a, b = Page(port, 'Ann'), Page(port, 'Bea')
    A = lambda key, val, **k: {'type': 'act', 'scene': 'castle', 'act': 'chess', 'key': key, 'val': val, **k}

    # an old page's change, with no "if": taken, as before
    a.send(A('board.moves', {'v': []}, ref=1))
    m = a.wait(lambda m: m['type'] == 'act' and m.get('ref') == 1)
    check('a change without "if" is taken', m is not None and m['val'] == {'v': []})
    t0 = m['t']
    check('the other page sees it', b.wait(lambda m: m['type'] == 'act' and m['key'] == 'board.moves') is not None)

    # both move, each judged on t0: one is kept, the other told why, with what is there now
    a.send(A('board.moves', {'v': ['e2e4']}, **{'if': t0, 'ref': 2}))
    b.send(A('board.moves', {'v': ['d2d4']}, **{'if': t0, 'ref': 7}))
    ka = a.wait(lambda m: m.get('ref') == 2 and m['type'] in ('act', 'act-refused'))
    kb = b.wait(lambda m: m.get('ref') == 7 and m['type'] in ('act', 'act-refused'))
    kinds = sorted([ka['type'], kb['type']])
    check(f'one kept, one refused ({kinds})', kinds == ['act', 'act-refused'])
    won, lost = (ka, kb) if ka['type'] == 'act' else (kb, ka)
    check('the refusal says why', lost.get('stale') is True and lost['why'] == 'someone got there first')
    check('the refusal brings the value kept', lost.get('entry', {}).get('val') == won['val'] and lost['entry']['t'] == won['t'])
    check('the stamp rose', won['t'] > t0)

    # judged on the value now: taken
    t1 = won['t']
    b.send(A('board.moves', {'v': won['val']['v'] + ['e7e5']}, **{'if': t1, 'ref': 8}))
    m = b.wait(lambda m: m.get('ref') == 8)
    check('a change judged on the latest value is taken', m and m['type'] == 'act' and m['t'] > t1)

    # "if": 0 means "only if there is none yet"
    a.send(A('seat.white', {'v': 'Ann'}, **{'if': 0, 'ref': 3}))
    b.send(A('seat.white', {'v': 'Bea'}, **{'if': 0, 'ref': 9}))
    ka, kb = a.wait(lambda m: m.get('ref') == 3), b.wait(lambda m: m.get('ref') == 9)
    check('only one takes a free seat', sorted([ka['type'], kb['type']]) == ['act', 'act-refused'])

    # removed, then set again: a new stamp, never the old one
    k = ka if ka['type'] == 'act' else kb
    a.send(A('seat.white', None, ref=4)); r = a.wait(lambda m: m.get('ref') == 4)
    a.send(A('seat.white', {'v': 'Ann'}, **{'if': 0, 'ref': 5})); s2 = a.wait(lambda m: m.get('ref') == 5)
    check('a key removed and set again has a later stamp', r['type'] == 'act' and s2['type'] == 'act' and s2['t'] > r['t'] > k['t'])
    a.send(A('seat.white', {'v': 'Cat'}, **{'if': k['t'], 'ref': 6}))
    check('a change judged on a value since removed and set again is refused', (a.wait(lambda m: m.get('ref') == 6) or {}).get('type') == 'act-refused')

    # a bad "if"
    a.send(A('x.y', {'v': 1}, **{'if': 'soon', 'ref': 10}))
    check('an "if" that isn\'t a number is refused', (a.wait(lambda m: m.get('ref') == 10) or {}).get('why') == 'not understood')

    # a long game: 120 moves a side are one value, and it goes on being taken; something far too long is not
    a.send(A('long.moves', {'v': ['e2e4'] * 240}, ref=11)); m = a.wait(lambda m: m.get('ref') == 11)
    check('a game of 240 half-moves is kept', m and m['type'] == 'act' and len(m['val']['v']) == 240)
    a.send(A('long.moves', {'v': ['e2e4'] * 900}, ref=12)); m = a.wait(lambda m: m.get('ref') == 12)
    check('a value far too long is refused', m and m['type'] == 'act-refused' and m['why'] == 'too large')

    # a late joiner sees the latest value
    c = Page(port, 'Cat')
    e = c.welcome['world']['castle']['acts']['chess']['board.moves']
    check('a late joiner has the latest moves', e['val']['v'] == won['val']['v'] + ['e7e5'])
finally:
    srv.terminate()
    try: srv.wait(3)
    except subprocess.TimeoutExpired: srv.kill()
print(f'{ok} of {ok + bad} checks pass')
sys.exit(1 if bad else 0)
