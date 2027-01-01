#!/usr/bin/env python3
"""Development server: static files without caching, plus a presence relay (PLAN.md S3).

    python3 py/serve.py [port] [directory] [--lan] [--public]   # defaults: 8770, the parent folder (animation/)

The page is http://localhost:8770/scenery/scene-player.html. Binds to 127.0.0.1 only, unless --lan
(then other machines on the local network can join: http://<this machine>:8770/...).

--public: for serving to the internet behind a reverse proxy that adds HTTPS and a password (see
deploy/Caddyfile; still binds 127.0.0.1 unless --lan). Serves only the scene player (scenery/) and the
avatar bodies (head/data/bodies/), nothing else in the folder; no directory listings, no dotfiles or
scripts; '/' goes to the park; the meeting WebSocket only from pages of this site (Origin). At most
MAX_CLIENTS people at once (py/relay.py), or --max=N.

Presence: a WebSocket at /ws (RFC 6455, with the standard library only). This file answers the handshake and hands the
connection to py/relay.py, one event loop for everyone (22 Dec, notes/performance.md), which does all that follows. A client
sends {"type": "hello", "name", "body", "scene"} and then {"type": "state", ...} about 15 times a second; the
server gives it an id, tells it who is already there ({"type": "welcome", "id", "peers": [...]}), and
relays every hello and state to the others ({"type": "join" | "state", "id", ...}), and
{"type": "leave", "id"} when it goes. Nothing is stored. States go often to those near and seldom to those far off, and the
live face only to those close by. A hello's heavy part (face shape, shared photos) is not sent round: the hello carries
"more": a key, and pages fetch it at /looks/<key> for those they come near.

Worlds: "scene" is the world the page shows, and each is a meeting of its own (28 Dec): people are told only of those in
the same one, hear, chat with and see only them, and change only its doors, figures and activities. To go to another
world a page connects again. (A page that doesn't say meets others that don't.) Names are one list for all worlds.

Names: each person here has their own; a name already in use gets a number ("Ann 2"), and the welcome
says which ("name").

Chat: {"type": "chat", "to": [ids] or "all", "text", "group"?: {"name", "members": [names]}} goes to
those people (and back to its sender, as the receipt) as {"type": "chat", "from", "name", "to": [the ids
it reached] or "all", "toNames", "text", "t", "group"?}; a group's message to all its members here, by
name. Groups are kept by the people in them, in their browsers: the server only passes a group's name
and member names along. At most CHAT_RATE messages in 10 s from anyone. Chat is kept, by name (there are
no accounts yet), in chat.jsonl in the served folder (not served with --public), the last CHAT_KEEP
messages: on joining, a person gets those from or to their name ({"type": "chat-history", "messages":
[{"t", "from", "to": [names], "all"?, "group"?, "text"}]}), a group's included while they were away.

The shared world (Dave, 5 Dec: "all users should see the same changes to the world state";
docs/shared-scene.md). Per scene (its name in the page's ?scene=), the server keeps:
  doors: {door id: open (true/false)}: set by anyone, {"type": "door", "scene", "id", "open"};
  figures: {walkers: {n, t} | null, groups: {group id: {n, t}}, dance, danceGone}: set only by admins,
    {"type": "figures", "scene", "figures": {the parts changed}}; null removes a part (or a group). t:
    the server time the part was last set (ms), stamped here. An admin sends dance as {floor, n, dance,
    layout, timing} | null; it is kept as a record the pages play in step (World.dance).
  acts: {activity id: {key: {val, t, by, name, lease?}}}: the shared state of the activities (notes/castle-activities.md,
    js/activities.js): {"type": "act", "scene", "act", "key", "val", "lease"?}, from anyone (a key starting "admin:" from
    admins only); the latest value for a key wins, null removes it; at most ACT_KEYS keys per activity (the oldest
    dropped), a value at most ACT_VAL bytes of JSON, ACT_RATE changes in 10 s from one person. The server knows
    nothing of an activity's rules. lease: the key is the sender's while they are here, removed when they leave
    (a role they hold), and dropped on a restart. if (optional): the stamp t of the key's value the sender judged
    the change on (0: none): if the key has changed since, the change is refused, {"type": "act-refused", "stale":
    true, "entry": what is there now, "ref"}, so two quick players can't both move (docs/chess-activity-plan.md
    4.1; it needs no knowledge of the rules, only the stamps, which rise for each key). ref (optional, a number):
    given back in the refusal and in the change sent to everyone, so the sender knows which of theirs it was.
  v: a count of the changes.
Cards are apart from this: {"type": "cards"}, each hand told only to its holder, and not kept over a restart (py/cards.py).
Each change goes to everyone in that world (a door to the others, figures to all, the sender too) and is kept in
world.json beside chat.jsonl (never served), so it outlasts restarts. The welcome brings the whole world,
the server's time ("time", ms) and my role ("role"). {"type": "ping", "c"} → {"type": "pong", "c", "t"}:
the server's time, for the page's clock.

Roles: "admin" or "guest". With --public, the role is the login Caddy checked (deploy/Caddyfile passes it
as the X-Role header; Caddy replaces any such header a browser sends): "admin" is admin, anyone else a
guest. No X-Role at all (a Caddyfile from before roles) is admin, as everyone was before. Without --public
everyone is admin, unless their hello asks to be a guest ("role": "guest", for testing: the page's
?role=guest).

Signing in as admin (Dave, 5 Dec: the browser kept Caddy's guest login, with no way to change it): the page's
"Sign in as admin" form (a real form, so the browser's password manager saves and fills it) posts
{"user": "admin", "password"} to /login. With the right password the answer sets a cookie (scenery_admin:
an expiry and an HMAC of it, 30 days, HttpOnly, SameSite=Strict), and a WebSocket opened with that cookie
is admin; /logout clears it. GET /whoami → {role, signedIn, canSignIn}, for the lobby. The password is kept only as a salted scrypt hash in admin.json beside
world.json (never served), set on the server by its owner:  python3 py/serve.py --set-admin-password [root]
Setting it again signs every admin out. Wrong passwords: at most 10 tries a minute (then 429).

People's own accounts, registered by email: /account and /account/… (py/accounts.py). The clip library and each
developer's own space, for the pose tool: /clips and /clips/… (py/clip_store.py).
"""
import base64, hashlib, hmac, http.server, json, os, random, secrets, sys, threading, time
from functools import partial
import accounts, clip_store
import frame_reports
from relay import ACT_KEYS, MAX_CLIENTS, Relay, fold, now_ms
import voices as voices_at

GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
PUBLIC = '--public' in sys.argv
ALLOW = ('/scenery/', '/head/data/bodies/')                  # --public: only these
DENY = ('/scenery/py/', '/scenery/deploy/', '/scenery/captures/')                  # (and any path part starting with '.')
CHAT_KEEP = 5000


class ChatLog:
    """The chat kept between sessions: a JSON line per message, the last CHAT_KEEP of them."""
    def __init__(self, path):
        self.path, self.msgs, self.lock = path, [], threading.Lock()
        try:
            with open(path, encoding='utf-8') as f:
                for line in f.readlines()[-CHAT_KEEP:]:
                    try: self.msgs.append(json.loads(line))
                    except ValueError: pass
        except OSError:
            pass

    def add(self, rec):
        with self.lock:
            self.msgs.append(rec)
            try:
                if len(self.msgs) > CHAT_KEEP * 1.2:           # now and then, the file cut back to the last CHAT_KEEP
                    self.msgs = self.msgs[-CHAT_KEEP:]
                    with open(self.path + '.new', 'w', encoding='utf-8') as f:
                        f.writelines(json.dumps(m) + '\n' for m in self.msgs)
                    os.replace(self.path + '.new', self.path)
                else:
                    with open(self.path, 'a', encoding='utf-8') as f:
                        f.write(json.dumps(rec) + '\n')
            except OSError as e:
                print(f'chat not kept: {e}', flush=True)

    def history(self, name, n=200):
        k = fold(name)
        with self.lock:
            return [m for m in self.msgs if fold(m['from']) == k or any(fold(x) == k for x in m['to'])][-n:]


class World:
    """The shared world, per scene: doors and the figures' settings (see the top), kept in world.json."""
    def __init__(self, path):
        self.path, self.scenes = path, {}
        try:
            with open(path, encoding='utf-8') as f: self.scenes = json.load(f).get('scenes', {})
        except (OSError, ValueError):
            pass
        for w in self.scenes.values():          # (leases were held by people here before a restart: gone)
            for a in (w.get('acts') or {}).values():
                for k in [k for k, e in a.items() if e.get('lease') is not None]: del a[k]

    def scene(self, name):
        return self.scenes.setdefault(name, {'v': 0, 'doors': {}, 'figures': {'walkers': None, 'groups': {}, 'dance': None}})

    def save(self):
        try:
            with open(self.path + '.new', 'w', encoding='utf-8') as f: json.dump({'scenes': self.scenes}, f)
            os.replace(self.path + '.new', self.path)
        except OSError as e:
            print(f'world not kept: {e}', flush=True)

    def act(self, scene, act, key, val, by, name, lease, seen=None):
        """An activity's key set (or removed, val None); the entry kept, stamped with the server's time (rising for each
        key, so no two of its values share a stamp). seen: the stamp the sender saw (0: none), or None to take it
        whatever; (None, the entry now) if it has changed since."""
        w = self.scene(scene); a = w.setdefault('acts', {}).setdefault(act, {})
        old = a.get(key)
        if seen is not None and (old['t'] if old else 0) != seen: return None, old
        last = self.__dict__.setdefault('act_last', {})       # (a removed key's last stamp, so a new value never reuses it)
        t = max(now_ms(), (old['t'] + 1) if old else 0, last.get((scene, act, key), 0) + 1)
        last[(scene, act, key)] = t
        if val is None: a.pop(key, None)
        else:
            a[key] = {'val': val, 't': t, 'by': by, 'name': name, **({'lease': by} if lease else {})}
            while len(a) > ACT_KEYS: del a[min(a, key=lambda k: a[k]['t'])]
        w['v'] += 1; self.save()
        return t, None

    def release(self, cid):
        """Someone left: the keys they held by lease, removed; [(scene, act, key)]."""
        out = []
        for sn, w in self.scenes.items():
            for an, a in (w.get('acts') or {}).items():
                for k in [k for k, e in a.items() if e.get('lease') == cid]: del a[k]; out.append((sn, an, k))
        if out: self.save()
        return out

    def door(self, scene, did, is_open):
        w = self.scene(scene); w['doors'][did] = is_open; w['v'] += 1; self.save()

    def figures(self, scene, patch):
        """Merge an admin's change (checked by figures_patch) and stamp each part changed; the new figures."""
        w, t = self.scene(scene), now_ms()
        f = w['figures']
        if 'walkers' in patch: f['walkers'] = None if patch['walkers'] is None else {**patch['walkers'], 't': t}
        if 'dance' in patch: self.dance(f, patch['dance'], t)
        for gid, g in (patch.get('groups') or {}).items():
            if g is None: f['groups'].pop(gid, None)
            else: f['groups'][gid] = {**g, 't': t}
        w['v'] += 1; self.save()
        return f

    @staticmethod
    def dance(f, d, t):
        """The dance record (step 2 of docs/shared-scene.md; scenes/park/parts/dance.js mergeDance does the same in a page on
        its own): { floor, seed, events: [{t, n, dance, layout, timing}], stop? }. Every page plays the dancers
        from it and the shared clock, so they are in step everywhere. A change on the floor they dance on is
        one more event (a restyle); None stops them (stop: the time), and None again clears them; a dance
        elsewhere starts a new record, the old one kept, stopped, as danceGone while they walk off."""
        cur = f.get('dance') if isinstance(f.get('dance'), dict) and 'events' in f['dance'] else None
        gone = f.get('danceGone')
        if d is None:
            if cur and not cur.get('stop'): f['dance'] = {**cur, 'stop': t}
            else: f['dance'] = f['danceGone'] = None
            return
        ev = {**d, 't': t}
        if cur and not cur.get('stop') and cur['floor'] == d['floor'] and len(cur['events']) < 40:
            f['dance'] = {**cur, 'events': cur['events'] + [ev]}
        else:
            f['dance'] = {'floor': d['floor'], 'seed': random.getrandbits(31), 'events': [ev]}
            f['danceGone'] = {**cur, 'stop': cur.get('stop') or t} if cur else gone


class Admin:
    """The admin password (a salted scrypt hash) and the key that signs the sign-in cookie: admin.json."""
    COOKIE, DAYS, TRIES = 'scenery_admin', 30, 10

    def __init__(self, path):
        self.path, self.d, self.fails = path, None, []
        try:
            with open(path, encoding='utf-8') as f: self.d = json.load(f)
        except (OSError, ValueError):
            pass

    @staticmethod
    def hash(password, salt):
        return hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=2 ** 14, r=8, p=1, maxmem=64 * 2 ** 20).hex()

    def set_password(self, password):
        salt = secrets.token_hex(16)
        self.d = {'salt': salt, 'hash': self.hash(password, salt), 'key': secrets.token_hex(32)}
        fd = os.open(self.path + '.new', os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
        with os.fdopen(fd, 'w', encoding='utf-8') as f: json.dump(self.d, f)
        os.replace(self.path + '.new', self.path)

    def check(self, user, password):
        """→ 'ok', 'wrong', 'busy' (too many tries) or 'unset'."""
        if not self.d: return 'unset'
        now = time.time()
        with lock:
            self.fails = [t for t in self.fails if now - t < 60]
            if len(self.fails) >= self.TRIES: return 'busy'
        ok = isinstance(user, str) and isinstance(password, str) and len(password) <= 200 and user == 'admin' \
            and hmac.compare_digest(self.hash(password, self.d['salt']), self.d['hash'])
        if not ok:
            with lock: self.fails.append(now)
        return 'ok' if ok else 'wrong'

    def sign(self, exp):
        return hmac.new(bytes.fromhex(self.d['key']), f'admin.{exp}'.encode(), hashlib.sha256).hexdigest()

    def cookie(self):
        exp = int(time.time()) + self.DAYS * 86400
        return f'{exp}.{self.sign(exp)}'

    def valid(self, cookie_header):
        """Is the request's sign-in cookie good (and not run out)?"""
        if not self.d or not cookie_header: return False
        for part in cookie_header.split(';'):
            k, _, v = part.strip().partition('=')
            if k != self.COOKIE: continue
            exp, _, sig = v.partition('.')
            if exp.isdigit() and int(exp) > time.time() and hmac.compare_digest(sig, self.sign(int(exp))): return True
        return False


chat_log = None
world = None
admin = None
people = None                       # their accounts (py/accounts.py)
clips = None                        # the clip library and the developers' own spaces (py/clip_store.py)
meeting = None                      # who is here and what they send each other (py/relay.py)
hub = None                          # the meeting audio (py/audio_hub.py), when aiortc is installed
def hub_ports():
    from audio_hub import PORTS
    return f'{PORTS.start}-{PORTS.stop - 1}'


versions = {}
def version_of(path):
    """What is in a file, as 20 hex digits: the same after a deploy that did not change it, whatever its date."""
    s = os.stat(path); known = versions.get(path)
    if not known or known[0] != (s.st_mtime_ns, s.st_size):
        h = hashlib.sha256()
        with open(path, 'rb') as f:
            while b := f.read(1 << 20): h.update(b)
        known = versions[path] = ((s.st_mtime_ns, s.st_size), h.hexdigest()[:20])
    return known[1]


class Handler(http.server.SimpleHTTPRequestHandler):
    tag = None
    def end_headers(self):
        if not getattr(self, 'ws', False):
            if self.tag:      # a file: kept by the browser, which asks each time whether it is still the same (304, nothing sent; Dave, 26 Dec: the page was slow to load)
                self.send_header('Cache-Control', 'private, no-cache'); self.send_header('ETag', f'"{self.tag}"'); self.tag = None
            else:
                self.send_header('Cache-Control', 'no-store, must-revalidate'); self.send_header('Expires', '0')
            self.send_header('X-Content-Type-Options', 'nosniff')
        super().end_headers()

    def log_message(self, *a):
        pass

    def send_head(self):
        path = self.translate_path(self.path)
        br = 'br' in [e.split(';')[0].strip() for e in self.headers.get('Accept-Encoding', '').split(',') if not e.replace(' ', '').endswith(';q=0')]
        kept = path if os.path.isfile(path) or not br else path + '.br'   # (some are kept only packed: js/figure-blocks.js)
        try: tag = version_of(kept) if os.path.isfile(kept) else None
        except OSError: tag = None
        # (Caddy adds -gzip to the tag of what it packs. Asked straight, not through Caddy, browsers send the date alone: this server speaks HTTP/1.0)
        asked = self.headers.get('If-None-Match')
        if tag and (tag in asked if asked else self.headers.get('If-Modified-Since') == self.date_time_string(int(os.stat(kept).st_mtime))):
            self.tag = tag; self.send_response(304); self.end_headers(); return None
        if 'If-Modified-Since' in self.headers: del self.headers['If-Modified-Since']   # (the same date or not, no earlier or later)
        self.tag = tag
        # (one packed beforehand, the .br beside it: tools/pack-brotli.mjs; the browser unpacks it as it comes. Dave, 31 Dec: "Yes, add it")
        if tag and br:
            try: f = open(path + '.br', 'rb')
            except OSError: f = None
            if f:
                self.send_response(200); self.send_header('Content-Type', self.guess_type(path)); self.send_header('Content-Encoding', 'br'); self.send_header('Vary', 'Accept-Encoding')
                self.send_header('Content-Length', str(os.fstat(f.fileno()).st_size)); self.send_header('Last-Modified', self.date_time_string(int(os.stat(kept).st_mtime))); self.end_headers()
                return f
        return super().send_head()

    def do_GET(self):
        path = self.path.split('?')[0]
        if path == '/ws' and self.headers.get('Upgrade', '').lower() == 'websocket':
            if PUBLIC and not self.same_origin():
                return self.send_error(403, 'WebSocket only from this site')
            return self.websocket()
        if path in voices_at.PATHS: return self.voices()
        if path == '/whoami':                     # (the lobby says who I will be: guest or admin, and offers to sign in)
            role, signed = self.role()
            body = json.dumps({'role': role, 'signedIn': signed, 'canSignIn': bool(admin.d)}).encode()
            self.send_response(200); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(body))); self.end_headers()
            return self.wfile.write(body)
        if path in ('/clips', '/account') or path.startswith('/clips/'): return self.own_space(path)
        if path.startswith('/looks/'): return self.looks(path)
        if self.kept(path):
            return self.send_error(404)
        if PUBLIC:
            if path in ('/', '/index.html'):
                self.send_response(302); self.send_header('Location', '/scenery/scene-player.html'); self.end_headers(); return
            if not self.allowed(path):
                return self.send_error(404)
        return super().do_GET()

    @staticmethod
    def kept(path):
        """What the server keeps for itself (the chat, the world, who may sign in, the clips): never served, even on --lan."""
        p = __import__('urllib.parse').parse.unquote(path).lower()
        return any(f in p for f in ('chat.jsonl', 'world.json', 'admin.json', 'people.json', 'mail.json', 'clip-store', 'frame-reports'))

    def person(self):
        """Who this is, for the clips: (name or None, a reviewer?). On one's own machine, with no --public, "local" needs no
        sign-in. Reviewers: those invited as one, and the admin."""
        name, rev = people.who(self.headers.get('Cookie'))
        host = self.headers.get('Host', '').rsplit(':', 1)[0]
        own = not PUBLIC and self.client_address[0] in ('127.0.0.1', '::1') and host in ('localhost', '127.0.0.1', '[::1]')
        return name or ('local' if own else None), rev or (own and not name) or admin.valid(self.headers.get('Cookie'))

    def own_space(self, path):
        """/account…: see py/accounts.py; /clips…: py/clip_store.py."""
        from urllib.parse import parse_qs
        cookie, (about, _, what) = None, path[1:].partition('/')
        try:
            user, reviewer = self.person()
            if self.command == 'GET':
                q = {k: v[0] for k, v in parse_qs(self.path.partition('?')[2]).items()}
                if about == 'account': out = {'user': user, 'reviewer': reviewer, 'canRegister': people.can_mail()}
                elif not what: out = clips.index(user, reviewer)
                elif what == 'anim': out = clips.anim(q.get('id', ''), q.get('body', ''))
                elif what == 'get': out = clips.get(user, reviewer, q.get('from', ''), q.get('id', ''), q.get('version'))
                else: raise accounts.Refused(404, 'No such request')
            else:
                if not self.same_origin(): raise accounts.Refused(403, 'Only from this site')
                n = self.headers.get('Content-Length', '')
                n = int(n) if n.isascii() and n.isdigit() and len(n) < 12 else 0
                if not 0 < n <= (4000 if about != 'clips' else 12_000_000 if what == 'review' and reviewer else 2_000_000): raise accounts.Refused(413, 'Too big' if n else 'Nothing sent')
                m = accounts.parse(self.rfile.read(n))
                if about == 'account': out, cookie = people.post(what, m)
                else: out = clips.post(what, user, reviewer, m)
            status = 200
        except accounts.Refused as e: status, out = e.status, e.out
        except OSError as e:
            print(f'clips: {e}', flush=True); status, out = 500, {'why': 'The server could not keep it'}
        raw = isinstance(out, bytes); body = out if raw else json.dumps(out).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/octet-stream' if raw else 'application/json'); self.send_header('Content-Length', str(len(body)))
        if cookie: self.send_header('Set-Cookie', f'{cookie}; Path=/; HttpOnly; SameSite=Strict' + ('; Secure' if PUBLIC else ''))
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        path = self.path.split('?')[0]
        if path.startswith(('/clips/', '/account/')): return self.own_space(path)
        if path in ('/login', '/logout'): return self.login(path)
        if path == '/frame-report': return self.frame_report()
        if path == '/dev/avatar-fit': return self.avatar_fit()
        if path == '/dev/head-marks': return self.head_marks()
        # development only (Dave, 3 Dec: "capture my face centre/left/right for your direct access"): the
        # lobby's "Save capture for development" writes the three views (PNG crops, landmarks) to
        # captures/<time>/ beside this folder; never with --public, and only from this machine
        if self.path.split('?')[0] != '/dev/capture' or PUBLIC or self.client_address[0] not in ('127.0.0.1', '::1'):
            return self.send_error(404)
        n = int(self.headers.get('Content-Length', 0))
        if n <= 0 or n > 150_000_000:
            return self.send_error(413)
        try:
            m = json.loads(self.rfile.read(n))
            import time
            out = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'captures', time.strftime('%Y%m%d-%H%M%S'))
            os.makedirs(out, exist_ok=True)
            meta = {k: v for k, v in m.items() if k != 'views'}
            meta['views'] = []
            for v in m['views']:
                name = ''.join(ch for ch in str(v['name']) if ch.isalnum())[:16] or 'view'
                with open(os.path.join(out, name + '.png'), 'wb') as f:
                    f.write(base64.b64decode(v['png'].split(',', 1)[1]))
                meta['views'].append({k: x for k, x in v.items() if k != 'png'} | {'image': name + '.png'})
            with open(os.path.join(out, 'capture.json'), 'w') as f:
                json.dump(meta, f)
        except (ValueError, KeyError, TypeError, OSError) as e:
            return self.send_error(400, str(e)[:200])
        body = json.dumps({'saved': out}).encode()
        self.send_response(200); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(body))); self.end_headers()
        self.wfile.write(body)

    def frame_report(self):
        """A frame rate report from the panel (py/frame_reports.py): kept for the developers, never served."""
        n = self.headers.get('Content-Length', ''); n = int(n) if n.isascii() and n.isdigit() and len(n) < 9 else 0
        if not self.same_origin(): return self.send_error(403)
        if not 0 < n <= 20_000: return self.send_error(413)
        try: status, out = reports.add(json.loads(self.rfile.read(n)))
        except ValueError: status, out = 400, {'why': 'Not a report'}
        except OSError as e: print(f'frame reports: {e}', flush=True); status, out = 500, {'why': 'The server could not keep it'}
        body = json.dumps(out).encode()
        self.send_response(status); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(body))); self.end_headers()
        self.wfile.write(body)

    def avatar_fit(self):
        """Development only (Dave, 11 Dec: tools for fidelity to the guide pictures): avatar-fit.html's marks and fitted
        cameras, to scenes/castle/source/avatars/fit/<figure>-<marks|views>.json; never with --public, only from this
        machine."""
        if PUBLIC or self.client_address[0] not in ('127.0.0.1', '::1'):
            return self.send_error(404)
        n = int(self.headers.get('Content-Length', 0) or 0)
        if n <= 0 or n > 2_000_000: return self.send_error(413)
        try:
            m = json.loads(self.rfile.read(n))
            fig, kind = str(m['figure']), str(m['kind'])
            if not fig.isalnum() or len(fig) > 32 or kind not in ('marks', 'views'): raise ValueError('figure or kind')
            out = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'scenes', 'castle', 'source', 'avatars', 'fit')
            os.makedirs(out, exist_ok=True)
            with open(os.path.join(out, f'{fig}-{kind}.json'), 'w') as f:
                json.dump(m['data'], f, indent=1)
        except (ValueError, KeyError, TypeError, OSError) as e:
            return self.send_error(400, str(e)[:200])
        body = b'{"saved": true}'
        self.send_response(200); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(body))); self.end_headers()
        self.wfile.write(body)

    def head_marks(self):
        """Development only (Dave, 21 Dec: a brush for skin and hair): face-tool.html's marks on a figure's head, for everybody, to
        data/head-marks/<figure>.json and its list index.json; never with --public, only from this machine's own page."""
        if PUBLIC or self.client_address[0] not in ('127.0.0.1', '::1') or not self.same_origin():
            return self.send_error(404)
        n = int(self.headers.get('Content-Length', 0) or 0)
        if n <= 0 or n > 8_000_000: return self.send_error(413)
        try:
            m = json.loads(self.rfile.read(n))
            fig = str(m['figure'])
            if not fig.replace('_', '').replace('-', '').isalnum() or not fig.isascii() or len(fig) > 48 or fig == 'index': raise ValueError('figure')
            w, h, runs = m['w'], m['h'], m['runs']
            if not (isinstance(runs, list) and len(runs) % 2 == 0 and all(type(v) is int for v in [w, h, *runs])): raise ValueError('marks')
            if 'fix' in m and not is_fixes(m['fix'], 2): raise ValueError('fix')
            if not (0 < w <= 4096 and 0 < h <= 4096) or any(not 0 <= v <= 4 for v in runs[::2]) or min(runs[1::2], default=0) < 1 or sum(runs[1::2]) != w * h: raise ValueError('marks')
            out = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'data', 'head-marks')
            os.makedirs(out, exist_ok=True)
            with open(os.path.join(out, fig + '.json'), 'w') as f:
                json.dump({'figure': fig, 'w': w, 'h': h, 'runs': runs, **({'fix': m['fix']} if m.get('fix') else {})}, f, separators=(',', ':'))
            names = sorted(x[:-5] for x in os.listdir(out) if x.endswith('.json') and x != 'index.json')
            with open(os.path.join(out, 'index.json'), 'w') as f:
                json.dump(names, f)
        except (ValueError, KeyError, TypeError, OSError) as e:
            return self.send_error(400, str(e)[:200])
        body = json.dumps({'saved': f'data/head-marks/{fig}.json'}).encode()
        self.send_response(200); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(body))); self.end_headers()
        self.wfile.write(body)

    def role(self):
        """This request's role and whether it is signed in as admin on the page: (role, signed)."""
        xr, signed = self.headers.get('X-Role'), admin.valid(self.headers.get('Cookie'))
        return ('admin' if xr is None or xr == 'admin' or signed else 'guest') if PUBLIC else 'admin', signed

    def login(self, path):
        """Signing in as admin, or out (see the top)."""
        if PUBLIC and not self.same_origin():
            return self.send_error(403)
        cookie = None
        if path == '/logout':
            status, out, cookie = 200, {'ok': True}, f'{Admin.COOKIE}=; Max-Age=0'
        else:
            n = int(self.headers.get('Content-Length', 0) or 0)
            if n <= 0 or n > 2000: return self.send_error(413)
            try: m = json.loads(self.rfile.read(n))
            except ValueError: return self.send_error(400)
            r = admin.check(m.get('user'), m.get('password')) if isinstance(m, dict) else 'wrong'
            status, out = {'ok': (200, {'ok': True}), 'wrong': (401, {'why': 'Wrong user name or password'}),
                           'busy': (429, {'why': 'Too many tries: wait a minute'}),
                           'unset': (503, {'why': 'No admin password on this server yet (py/serve.py --set-admin-password)'})}[r]
            if r == 'ok': cookie = f'{Admin.COOKIE}={admin.cookie()}; Max-Age={Admin.DAYS * 86400}'
        body = json.dumps(out).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(body)))
        if cookie: self.send_header('Set-Cookie', f'{cookie}; Path=/; HttpOnly; SameSite=Strict' + ('; Secure' if PUBLIC else ''))
        self.end_headers()
        self.wfile.write(body)

    def do_HEAD(self):
        if self.kept(self.path.split('?')[0]) or PUBLIC and not self.allowed(self.path.split('?')[0]):
            return self.send_error(404)
        return super().do_HEAD()

    def allowed(self, path):
        from urllib.parse import unquote
        p = os.path.normpath(unquote(path)).replace(os.sep, '/')
        if path.endswith('/') or any(part.startswith('.') for part in p.split('/') if part): return False
        if not any(p.startswith(a) for a in ALLOW) or any(p.startswith(d) for d in DENY): return False
        return True

    def same_origin(self):
        from urllib.parse import urlparse
        origin, host = self.headers.get('Origin', ''), self.headers.get('Host', '')
        return bool(origin) and urlparse(origin).hostname == host.split(':')[0]

    def list_directory(self, path):
        if PUBLIC:
            self.send_error(404); return None
        return super().list_directory(path)

    # ---- presence relay: the handshake here, then the connection is the relay's (py/relay.py)
    def websocket(self):
        self.ws = True
        key = self.headers.get('Sec-WebSocket-Key', '')
        accept = base64.b64encode(hashlib.sha1((key + GUID).encode()).digest()).decode()
        role, signed = self.role()                    # (Caddy's login with --public, or signed in on the page: see the top)
        self.send_response(101, 'Switching Protocols')
        self.send_header('Upgrade', 'websocket')
        self.send_header('Connection', 'Upgrade')
        self.send_header('Sec-WebSocket-Accept', accept)
        self.end_headers()
        self.wfile.flush()
        self.close_connection = True
        sock = self.connection.dup()
        self.server.handed.add(self.connection)       # (this thread lets go of it without ending it)
        meeting.adopt(sock, role, signed)

    def voices(self):
        """The media server's signalling (py/voices.py), passed on as it is: it checks the token itself."""
        v = meeting.voices
        if not (v and v.here): return self.send_error(404)
        if PUBLIC and self.headers.get('Upgrade') and not self.same_origin(): return self.send_error(403)
        keep = [f'{k}: {x}' for k, x in self.headers.items() if k.lower() not in ('cookie', 'authorization', 'x-role') and (self.headers.get('Upgrade') or k.lower() != 'connection')]
        if not self.headers.get('Upgrade'): keep.append('Connection: close')
        head = '\r\n'.join([f'GET {self.path[len("/voices"):]} HTTP/1.1', *keep, '', '']).encode('latin-1', 'replace')
        self.ws = self.close_connection = True
        sock = self.connection.dup(); sock.setblocking(False)
        self.server.handed.add(self.connection)
        v.adopt(sock, head, meeting.loop)

    def looks(self, path):
        """The heavy part of how someone here looks (face shape, shared photos), by the key their hello carries (py/relay.py)."""
        body = meeting.looks.get(path[len('/looks/'):])
        if body is None: return self.send_error(404)
        self.send_response(200); self.send_header('Content-Type', 'application/json'); self.send_header('Content-Length', str(len(body))); self.end_headers()
        self.wfile.write(body)


class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 128   # (the default 5 turned some of a page's many files away at its start: a blank page)
    daemon_threads = True
    handed = set()             # connections the relay has taken over

    def shutdown_request(self, request):
        if request in self.handed:
            self.handed.discard(request); return self.close_request(request)
        super().shutdown_request(request)


if __name__ == '__main__':
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    port = int(args[0]) if args else 8770
    root = args[1] if len(args) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
    admin = Admin(os.path.join(os.path.abspath(root), 'admin.json'))
    if '--set-admin-password' in sys.argv:
        import getpass
        pw = getpass.getpass('New admin password: ')
        if len(pw) < 8 or pw != getpass.getpass('Again: '): sys.exit('Not set: the two differ, or it is shorter than 8 characters')
        admin.set_password(pw)
        print(f'Admin password set ({admin.path}); restart the server, and sign in again on the page')
        sys.exit(0)                                   # (so that "&& systemctl --user restart …" runs)
    here = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    clips = clip_store.ClipStore(os.path.abspath(root), os.path.join(here, 'data', 'pose-clips'))
    reports = frame_reports.FrameReports(os.path.abspath(root))
    public = next((a.split('=', 1)[1] for a in sys.argv if a.startswith('--public-host=')), None)
    people = accounts.Accounts(os.path.abspath(root), f'https://{public}' if public else f'http://localhost:{port}')
    done = people.command(sys.argv[1:])
    if done: print(done); sys.exit(0)
    host = '0.0.0.0' if '--lan' in sys.argv else '127.0.0.1'
    # meeting audio, if aiortc is installed (pip install aiortc numpy); --public-host=NAME
    # adds that name's address to the answers (callers outside reach it through the forwarded UDP ports)
    try:
        from audio_hub import AudioHub
        pub = next((a.split('=', 1)[1] for a in sys.argv if a.startswith('--public-host=')), None)
        hub = AudioHub(public_host=pub)
        print(f'meeting audio on {hub.ip}, UDP {hub_ports()}' + (f', public {pub}' if pub else ''), flush=True)
    except ImportError as e:
        print(f'meeting audio off ({e.name} not installed)', flush=True)
    chat_log = ChatLog(os.path.join(os.path.abspath(root), 'chat.jsonl'))
    world = World(os.path.join(os.path.abspath(root), 'world.json'))
    print(f'chat kept in {chat_log.path} ({len(chat_log.msgs)} messages)', flush=True)
    most = next((int(a.split('=', 1)[1]) for a in sys.argv if a.startswith('--max=')), None)
    # voices by a media server, if the livekit-server program is here (py/voices.py); --no-voices: not
    exe = None if '--no-voices' in sys.argv else voices_at.program()
    signal_port = next((int(a.split('=', 1)[1]) for a in sys.argv if a.startswith('--voices-port=')), voices_at.PORT_SIGNAL)
    sound_port = next((int(a.split('=', 1)[1]) for a in sys.argv if a.startswith('--voices-sound=')), voices_at.PORT_SOUND)
    voices = voices_at.Voices(exe, most or MAX_CLIENTS, public, signal_port, sound_port) if exe else None
    print(f'voices by LiveKit, UDP {voices.sound}' if voices else 'voices by LiveKit: not here', flush=True)
    import signal
    signal.signal(signal.SIGTERM, lambda *a: sys.exit(0))      # (so that LiveKit is stopped too)
    meeting = Relay(chat_log, world, hub, most, voices)
    try:                                              # (a connection each: macOS allows a Terminal's programs only 256 files)
        import resource
        soft, hard = resource.getrlimit(resource.RLIMIT_NOFILE)
        if soft < 4096: resource.setrlimit(resource.RLIMIT_NOFILE, (4096 if hard == resource.RLIM_INFINITY else min(4096, hard), hard))
    except (ImportError, ValueError, OSError): pass
    server = Server((host, port), partial(Handler, directory=os.path.abspath(root)))
    server.serve_forever()
