"""The meeting's relay (py/relay.py; Dave, 22 Dec: "start on allowing server to take more than 32 people"): starts py/serve.py in a
scratch folder and talks to it as pages would: who hears of whom, how often, the heavy part of looks, a full house, bad messages.

    python3 -B py/test_relay.py
"""
import base64, json, os, socket, struct, subprocess, sys, tempfile, time, urllib.error, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ok = bad = 0


def check(what, cond):
    global ok, bad
    if cond: ok += 1
    else: bad += 1; print('FAIL', what)


class Page:
    def __init__(self, name=None, **looks):
        self.s = socket.create_connection(('127.0.0.1', port), timeout=5)
        self.s.sendall(f'GET /ws HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {base64.b64encode(os.urandom(16)).decode()}\r\nSec-WebSocket-Version: 13\r\n\r\n'.encode())
        head = b''
        while b'\r\n\r\n' not in head: head += self.s.recv(1)
        self.buf, self.got, self.over = b'', [], False
        if name: self.send({'type': 'hello', 'name': name, 'body': 'monk', **looks}); self.welcome = self.wait('welcome')

    def raw(self, data, op=1, fin=True):
        mask, n = os.urandom(4), len(data)
        head = bytes([(0x80 if fin else 0) | op]) + (bytes([0x80 | n]) if n < 126 else bytes([0xFE]) + struct.pack('>H', n) if n < 65536 else bytes([0xFF]) + struct.pack('>Q', n))
        m = (mask * (n // 4 + 1))[:n]
        self.s.sendall(head + mask + (int.from_bytes(data, 'big') ^ int.from_bytes(m, 'big')).to_bytes(n, 'big'))

    def send(self, m): self.raw(json.dumps(m).encode())

    def read(self, secs):
        end = time.time() + secs
        while not self.over and (left := end - time.time()) > 0:
            self.s.settimeout(left)
            try: chunk = self.s.recv(1 << 16)
            except (socket.timeout, ConnectionError): chunk = None
            if chunk == b'': self.over = True
            self.buf += chunk or b''
            while len(self.buf) >= 2:
                n, at = self.buf[1] & 0x7f, 2
                if n == 126: n, at = struct.unpack('>H', self.buf[2:4].ljust(2, b'\0'))[0], 4
                elif n == 127: n, at = struct.unpack('>Q', self.buf[2:10].ljust(8, b'\0'))[0], 10
                if len(self.buf) < at + n: break
                if self.buf[0] & 15 == 1: self.got.append(json.loads(self.buf[at:at + n]))
                self.buf = self.buf[at + n:]
            if chunk and self.want and any(m['type'] == self.want for m in self.got): return

    want = None
    def wait(self, kind, secs=3):
        self.want = kind; self.read(0.001 if any(m['type'] == kind for m in self.got) else secs); self.want = None
        for i, m in enumerate(self.got):
            if m['type'] == kind: return self.got.pop(i)


with socket.socket() as s: s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]
root = tempfile.mkdtemp()
srv = subprocess.Popen([sys.executable, '-B', os.path.join(HERE, 'serve.py'), str(port), root, '--max=5', '--no-voices'], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
try:
    for _ in range(100):
        try: socket.create_connection(('127.0.0.1', port), timeout=1).close(); break
        except OSError: time.sleep(0.05)
    look = lambda key: json.load(urllib.request.urlopen(f'http://127.0.0.1:{port}/looks/{key}'))
    photo = {'jpg': 'data:image/jpeg;base64,' + 'A' * 300000, 'lm': [1, 2, 3]}
    ann = Page('Ann'); bob = Page('Bob', photo=photo, hat='straw-hat', wear={'outfit': 'rider', 'cloths': {'cloth': {'fabric': 'wool', 'colour': '#aa3311', 'x': 'y'}, 'linen': {'fabric': 'wool', 'colour': 'red'}}}); cat = Page('Cat', hat='../secret', wear={'outfit': '../x'}); far = Page('ann')
    check('a name in use gets a number', far.welcome['name'] == 'ann 2')
    j = next((m for m in [ann.wait('join')] if m), {})
    key = j.get('hello', {}).get('more')
    check('a shared photo is not sent round', j.get('hello', {}).get('name') == 'Bob' and 'photo' not in j['hello'] and key)
    check('but is there for the asking', look(key)['photo'] == photo)
    check('a hat is passed on, and only a plain name', j['hello'].get('hat') == 'straw-hat' and 'hat' not in next(p for p in far.welcome['peers'] if p['hello']['name'] == 'Cat')['hello'])
    check('clothes are passed on, checked', j['hello'].get('wear') == {'outfit': 'rider', 'cloths': {'cloth': {'fabric': 'wool', 'colour': '#aa3311'}}} and 'wear' not in next(p for p in far.welcome['peers'] if p['hello']['name'] == 'Cat')['hello'])
    sys.path.insert(0, HERE); from relay import parse_hello
    view = {'jpg': 'data:image/jpeg;base64,AA', 'crop': [0, 0], 'W': 10, 'H': 10, 'lm': [1] * (478 * 3)}; pic = 'data:image/jpeg;base64,AA'
    expr = {'jpg': pic, 'lm': [1] * 936, 'bs': [[5] * 43] * 4, 'mv': [1] * 7}; later = {'jpg': pic, 'bs': [[5] * 43, []], 'more': [[5] * 10, []]}
    passed = lambda e: parse_hello({'name': 'A', 'photo3': [view] * 3, 'photoExpr': {**expr, **e}}).get('photoExpr')
    check('one\'s own expressions pass, disgust and pressed lips with them', passed({}) == expr and passed({'extra': later}) == {**expr, 'extra': later})
    check('nonsense for those two is left out, the rest kept', passed({'extra': {**later, 'bs': [[5] * 9, []]}}) == expr and passed({'extra': {**later, 'jpg': 'x'}}) == expr and passed({'extra': 3}) == expr)
    check('a modern outfit is named by its figure, and nothing like a path', parse_hello({'name': 'A', 'wear': {'outfit': 'male_adult_12'}}).get('wear') == {'outfit': 'male_adult_12'} and 'wear' not in parse_hello({'name': 'A', 'wear': {'outfit': 'a/../b'}}))
    check('a welcome has the hellos the same', next(p for p in cat.welcome['peers'] if p['hello']['name'] == 'Bob')['hello'].get('more') == key)
    # Bob 5 m from Ann, Cat 40 m, the other 200 m; Ann moves for 3 s, her face live
    for p, x in ((bob, 5), (cat, 40), (far, 200)): p.send({'type': 'state', 'p': [x, 0, 0], 'yaw': 0, 'v': 0})
    ann.send({'type': 'state', 'p': [0, 0, 0], 'yaw': 0, 'v': 1, 'f': [1] * 56}); time.sleep(0.7)
    for p in (bob, cat, far): p.read(0.1); p.got.clear()
    for i in range(45): ann.send({'type': 'state', 'p': [i / 100, 0, 0], 'yaw': 0, 'v': 1, 'f': [1] * 47, 'fx': [2] * 10, 'vs': [3] * 14}); time.sleep(1 / 15)
    said = {}
    for n, p in (('near', bob), ('mid', cat), ('far', far)): p.read(0.2); said[n] = [m for m in p.got if m['type'] == 'state' and m['id'] == ann.welcome['id']]
    n = {k: len(v) for k, v in said.items()}
    check(f'near each time, further off less often {n}', 40 <= n['near'] <= 46 and 9 <= n['mid'] <= 19 and 2 <= n['far'] <= 5)
    check('the live face only to those close by', all('f' in m for m in said['near']) and not any('f' in m for m in said['mid'] + said['far']))
    check('and its later values with it', all(m.get('fx') == [2] * 10 for m in said['near']) and not any('fx' in m for m in said['mid'] + said['far']))
    check('and the mouth\'s shapes for speech', all(m.get('vs') == [3] * 14 for m in said['near']) and not any('vs' in m for m in said['mid'] + said['far']))
    bob.got.clear(); ann.send({'type': 'state', 'p': [2, 0, 0], 'yaw': 0, 'v': 1, 'f': [1] * 47, 'fx': ['x'] * 10, 'vs': [1] * 13}); bob.read(0.3); check('those only as numbers', any('f' in m for m in bob.got if m['type'] == 'state') and not any('fx' in m or 'vs' in m for m in bob.got if m['type'] == 'state'))
    ann.got.clear(); ann.send({'type': 'state', 'p': [1, 0, 0], 'yaw': 0, 'v': 0}); ann.read(0.3)
    check('nobody is told of themselves', not any(m['type'] == 'state' and m['id'] == ann.welcome['id'] for m in ann.got))
    # what is not understood does no harm
    for junk in (b'{', b'[]', b'{"type": 5}', b'{"type": "__init__"}', b'{"type": "state", "p": "x"}', b'{"type": "chat", "text": "a", "to": [[1]]}', b'{"type": "state", "p": [1, 2]}', b'\xff\xfe'): ann.raw(junk)
    text = json.dumps({'type': 'chat', 'to': [bob.welcome['id']], 'text': 'hallo ' * 100}).encode()
    ann.raw(text[:50], 1, False); ann.raw(b'x', 9); ann.raw(text[50:], 0, True)      # in two pieces, a ping between
    m = bob.wait('chat'); check('a message in pieces', m and m['text'] == 'hallo ' * 100 and m['name'] == 'Ann')
    check('chat to one is not told to others', cat.wait('chat', 0.3) is None)
    ann.send({'type': 'ping', 'c': 7}); check('pong', (ann.wait('pong') or {}).get('c') == 7)
    ann.send({'type': 'voices'}); check('no media server here: said so', ann.wait('voices') == {'type': 'voices'})
    try: urllib.request.urlopen(f'http://127.0.0.1:{port}/voices/rtc'); shut = False
    except urllib.error.HTTPError as e: shut = e.code == 404
    check('and nothing passed on', shut)
    # a full house, and room again
    five = Page('Eve'); six = Page(); six.want = 'full'; six.read(2)
    check('the sixth of five is told it is full', any(m['type'] == 'full' and m['most'] == 5 for m in six.got))
    six.want = None; six.read(1); check('and let go', six.over)
    five.raw(b'', 8); five.read(1); check('leaving is answered', five.over)
    check('and told', (ann.wait('leave') or {}).get('id') == five.welcome['id'])
    fay = Page('Fay'); check('then there is room', bool(fay.welcome))
    bob.s.close(); check('a line cut is a leaving too', (ann.wait('leave') or {}).get('id') == bob.welcome['id'])
    try: look(key); gone = False
    except urllib.error.HTTPError as e: gone = e.code == 404
    check('their photo goes with them', gone)
    # a media server that dies at once, and its passes
    import hashlib, hmac, voices
    v = voices.Voices('/usr/bin/false', signal=1, sound=1); time.sleep(0.5)
    check('one that will not run is not here', not v.here); v.stop()
    h, b, sig = v.token(7, 'Ann').split('.'); part = lambda x: base64.urlsafe_b64decode(x + '=' * (-len(x) % 4)); c = json.loads(part(b))
    check('a pass is signed', hmac.compare_digest(part(sig), hmac.new(v.secret.encode(), f'{h}.{b}'.encode(), hashlib.sha256).digest()))
    check('for one person, their voice only, for a while', c['sub'] == '7' and c['exp'] < time.time() + 601 and c['video']['canPublishSources'] == ['microphone']
          and not c['video']['canPublishData'] and 'roomAdmin' not in c['video'] and 'roomCreate' not in c['video'])
    conf = json.loads(v.config('203.0.113.5')); check('its signalling is for this machine alone', conf['bind_addresses'] == ['127.0.0.1'] and conf['rtc']['node_ip'] == '203.0.113.5')
finally:
    srv.terminate(); out = srv.communicate(timeout=5)[0]
check(f'nothing went wrong in the server {out[-400:]}', 'Traceback' not in out and 'meeting: ' not in out)
print(f'{ok} of {ok + bad} checks pass'); sys.exit(1 if bad else 0)
