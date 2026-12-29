"""People's own accounts (Dave, 16 Dec: "We will need a means for users to register. One idea is for them to provide
their email address as an ID, and for the server to send a verification email to that address with a link to activate
the account"). Used by py/serve.py, for the pose tool's clips first; the page's side is js/account.js.

Someone gives an email address and a name; the server emails a link; the link opens the page, where they choose their
password, and only then is there an account. So an address is never registered by somebody else with a password they
know, and a forgotten password is the same step again. The link's code is after the #, so it is in no server's log,
and opening it does nothing by itself (mail scanners open links). It works once, for a day.

The name is what others see (on proposed and library clips) and names the person's space; the email address is shown to
nobody else. One signs in with either. Kept in people.json beside world.json (never served):
  { key, people: { name: { email?, salt, hash, reviewer } }, pending: { sha256(code): { name, email?, reviewer, until } } }

  GET  /account            { user, reviewer, canRegister }
  POST /account/register   { name, email }   → an email with the link   /account/forgot { email }
  POST /account/join       { code, password }     /account/signin { user, password }     /account/signout

On the server, by its owner (a running server sees these at once; the last part of the clips' review process):
  python3 py/serve.py 8770 .. --set-mail               the mail server to send through (asks; kept in mail.json, 0600)
  python3 py/serve.py 8770 .. --reviewer=ann           ann may review clips proposed for the library  (--no-reviewer=ann)
  python3 py/serve.py 8770 .. --public-host=HOST --invite=ann    a link for ann without an email, for a week
  python3 py/serve.py 8770 .. --remove-person=ann      no longer signs in; her clips are kept
"""
import getpass, hashlib, hmac, json, os, re, secrets, smtplib, ssl, threading, time
from email.message import EmailMessage
from email.utils import formatdate, make_msgid

NAME = re.compile(r'[a-z][a-z0-9-]{1,31}')
EMAIL = re.compile(r"[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z][A-Za-z0-9-]{0,61}[A-Za-z0-9]")
RESERVED = {'admin', 'guest', 'local', 'library', 'server'}


class Refused(Exception):
    def __init__(self, status, why, **more): super().__init__(why); self.status, self.out = status, {'why': why, **more}


def write_json(path, d, mode=0o644):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    fd = os.open(path + '.new', os.O_WRONLY | os.O_CREAT | os.O_TRUNC, mode)
    with os.fdopen(fd, 'w', encoding='utf-8') as f: json.dump(d, f, ensure_ascii=False)
    os.replace(path + '.new', path)


def read_json(path):
    try:
        with open(path, encoding='utf-8') as f: d = json.load(f)
        return d if isinstance(d, dict) else None
    except (OSError, ValueError):
        return None


def parse(data):
    """A request's JSON object; NaN and the like, which a page could not read back, refused."""
    def bad(x): raise ValueError(x)
    try: m = json.loads(data, parse_constant=bad)
    except (ValueError, RecursionError): raise Refused(400, 'Not JSON')
    if not isinstance(m, dict): raise Refused(400, 'Not JSON')
    return m


word = lambda m, k, n=254: m[k].strip()[:n] if isinstance(m.get(k), str) else ''
digest = lambda code: hashlib.sha256(code.encode()).hexdigest()


class Accounts:
    COOKIE, DAYS = 'scenery_person', 30
    TRIES, MAILS, MAILS_ALL = 10, 3, 30          # wrong passwords a minute for one name; emails an hour to one address, and to all

    def __init__(self, root, url):
        """url: this server's own address, for the links (never taken from a request, which could say anything)."""
        self.path, self.mail_path, self.url = os.path.join(root, 'people.json'), os.path.join(root, 'mail.json'), url
        self.lock, self.seen, self.d, self.counts = threading.RLock(), None, {}, {}

    # ---- what is kept
    def load(self):
        """Read again when it has changed (by a command run while the server runs)."""
        try: s = os.stat(self.path); k = (s.st_mtime_ns, s.st_ino)
        except OSError: k = None
        if k != self.seen or not self.d:
            d = read_json(self.path) or {}
            self.d, self.seen = {'key': d.get('key') or secrets.token_hex(32), 'people': d.get('people', {}), 'pending': d.get('pending', {})}, k
        return self.d['people']

    def save(self):
        now = time.time(); self.d['pending'] = {k: p for k, p in self.d['pending'].items() if p['until'] > now}
        write_json(self.path, self.d, 0o600); s = os.stat(self.path); self.seen = (s.st_mtime_ns, s.st_ino)

    @staticmethod
    def hash(password, salt):
        return hashlib.scrypt(password.encode('utf-8', 'surrogatepass'), salt=bytes.fromhex(salt), n=2 ** 14, r=8, p=1, maxmem=64 * 2 ** 20).hex()

    def find(self, who):
        """The name of the account with this name or email address."""
        who = who.lower(); P = self.load()
        return who if who in P else next((n for n, p in P.items() if who and p.get('email', '').lower() == who), None)

    def count(self, what, secs, most, why, add=True):
        """At most `most` of something in `secs`."""
        now = time.time(); L = self.counts[what] = [t for t in self.counts.get(what, []) if now - t < secs]
        if len(self.counts) > 5000: self.counts = {k: v for k, v in self.counts.items() if v and now - v[-1] < 3600}
        if len(L) >= most: raise Refused(429, why)
        if add: L.append(now)

    def pend(self, days, **p):
        """A code that makes (or renews) an account, kept only as its hash."""
        code = secrets.token_urlsafe(24); self.d['pending'][digest(code)] = {**p, 'until': int(time.time() + days * 86400)}; self.save()
        return code

    def link(self, code): return f'{self.url}/scenery/pose-tool.html#join={code}'

    # ---- registering
    def can_mail(self): return bool(read_json(self.mail_path))

    def register(self, m):
        name, email = word(m, 'name').lower(), word(m, 'email')
        if not NAME.fullmatch(name): raise Refused(400, 'A name is 2 to 32 letters a to z, digits and hyphens, starting with a letter')
        if len(email) > 254 or not EMAIL.fullmatch(email): raise Refused(400, 'That does not look like an email address')
        if not self.can_mail(): raise Refused(503, 'This server cannot send email yet: ask its owner')
        with self.lock:
            had = self.find(email)
            # (that the address has an account is said only in the email, to its owner)
            if not had and (name in self.load() or name in RESERVED or any(p['name'] == name and p.get('email', '').lower() != email.lower() and p['until'] > time.time() for p in self.d['pending'].values())):
                raise Refused(409, f'The name “{name}” is taken: choose another')
            self.mail_count(email); code = self.pend(1, name=had or name, email=email, reviewer=False)
        self.send(email, 'Your account', f'Hello {had or name},\n\n' + (
            f'This address already has an account here, with the name {had}. To choose a new password for it, open this link:' if had else
            'To activate your account and choose its password, open this link:') + f'\n\n{self.link(code)}\n\nIt works once, within a day. If you did not ask for this, do nothing: no account is made or changed.\n')
        return {'ok': True}

    def forgot(self, m):
        email = word(m, 'email')
        if not EMAIL.fullmatch(email): raise Refused(400, 'That does not look like an email address')
        if not self.can_mail(): raise Refused(503, 'This server cannot send email yet: ask its owner')
        with self.lock:
            self.mail_count(email); name = self.find(email); code = self.pend(1, name=name, email=email, reviewer=False) if name else None
        if code:
            # (sent aside, so the answer takes as long with an account as without)
            threading.Thread(target=self.send_aside, args=(email, 'Choose a new password', f'Hello {name},\n\nTo choose a new password, open this link:\n\n{self.link(code)}\n\nIt works once, within a day. If you did not ask for this, do nothing: your password stays as it is.\n'), daemon=True).start()
        return {'ok': True}

    def mail_count(self, email):
        self.count('mail:' + email.lower(), 3600, self.MAILS, 'Several emails have gone to that address: look in its spam folder, or wait an hour')
        self.count('mail', 3600, self.MAILS_ALL, 'Many people are registering: try again in an hour')

    def send(self, to, subject, body):
        c = read_json(self.mail_path) or {}; msg = EmailMessage()
        msg['From'], msg['To'], msg['Subject'], msg['Date'], msg['Message-ID'] = c.get('from', ''), to, f'{subject} at {self.url.split("//")[-1]}', formatdate(), make_msgid(domain=c.get('from', '@localhost').rsplit('@', 1)[-1].strip('>'))
        msg.set_content(body)
        try:
            port, tls = int(c.get('port', 587)), ssl.create_default_context()
            with (smtplib.SMTP_SSL(c['host'], port, timeout=20, context=tls) if port == 465 else smtplib.SMTP(c['host'], port, timeout=20)) as s:
                # (never a password or a link over an open line, but for a mail server on this machine)
                if port != 465 and c['host'] not in ('localhost', '127.0.0.1'): s.starttls(context=tls)
                if c.get('user'): s.login(c['user'], c['password'])
                s.send_message(msg)
        except (OSError, smtplib.SMTPException, ValueError, KeyError) as e:
            print(f'email not sent: {type(e).__name__}: {str(e)[:200]}', flush=True)
            raise Refused(502, 'The email could not be sent: check the address, or try later')

    def send_aside(self, *a):
        try: self.send(*a)
        except Refused: pass

    def join(self, m):
        """The link followed, and a password chosen: the account is there, or has its new password."""
        code, pw = word(m, 'code', 100), m.get('password')
        if not isinstance(pw, str) or not 8 <= len(pw) <= 200: raise Refused(400, 'Choose a password of at least 8 characters')
        with self.lock:
            self.load(); self.count('join', 60, 30, 'Too many tries: wait a minute'); p = self.d['pending'].get(digest(code))
        if not p or p['until'] <= time.time(): raise Refused(410, 'This link is used or out of date: ask for another')
        salt = secrets.token_hex(16); h = self.hash(pw, salt)
        with self.lock:
            P = self.load(); p = self.d['pending'].pop(digest(code), None)
            if not p: raise Refused(410, 'This link is used or out of date: ask for another')
            name, old = p['name'], P.get(p['name']) or {}
            if old.get('email', '').lower() != p.get('email', '').lower() and old and p.get('email'): raise Refused(409, f'The name “{name}” is taken: register with another')
            email = p.get('email') or old.get('email')
            self.d['people'][name] = {**({'email': email} if email else {}), 'salt': salt, 'hash': h, 'reviewer': bool(old.get('reviewer') or p.get('reviewer'))}
            self.d['pending'] = {k: q for k, q in self.d['pending'].items() if q['name'] != name}; self.save()
            return self.cookie(name)

    # ---- signing in
    def sign_in(self, m):
        who, pw = word(m, 'user').lower(), m.get('password')
        with self.lock:
            name = self.find(who); key = 'wrong:' + (name or who)
            for k, n in ((key, self.TRIES), ('wrong', 5 * self.TRIES)): self.count(k, 60, n, 'Too many tries: wait a minute', add=False)
            p = dict(self.load().get(name) or {})
        good = isinstance(pw, str) and len(pw) <= 200 and hmac.compare_digest(self.hash(pw, p.get('salt') or '00' * 16), p.get('hash') or '')
        if not good:
            with self.lock:
                for k in (key, 'wrong'): self.counts.setdefault(k, []).append(time.time())
            raise Refused(401, 'Wrong name or password')
        with self.lock: return self.cookie(name)

    def sign(self, name, p, exp):                             # (the password's hash is in it: a new password signs out the old)
        return hmac.new(bytes.fromhex(self.d['key']), f'person.{name}.{exp}.{p["hash"]}'.encode(), hashlib.sha256).hexdigest()

    def cookie(self, name):
        p = self.load().get(name)
        if not p: raise Refused(401, 'Wrong name or password')
        exp = int(time.time()) + self.DAYS * 86400
        return f'{self.COOKIE}={name}.{exp}.{self.sign(name, p, exp)}; Max-Age={self.DAYS * 86400}'

    def who(self, header):
        """(name, reviewer) from a request's cookies, or (None, False)."""
        for part in (header or '').split(';'):
            k, _, v = part.strip().partition('=')
            if k != self.COOKIE or v.count('.') != 2: continue
            name, exp, sig = v.split('.')
            with self.lock:
                p = self.load().get(name)
                if p and exp.isascii() and exp.isdigit() and len(exp) < 12 and int(exp) > time.time() \
                        and hmac.compare_digest(sig.encode(), self.sign(name, p, int(exp)).encode()): return name, bool(p.get('reviewer'))
        return None, False

    def post(self, what, m):
        """→ (what to answer, the cookie to set or None)."""
        if what == 'register': return self.register(m), None
        if what == 'forgot': return self.forgot(m), None
        if what == 'join': return {'ok': True}, self.join(m)
        if what == 'signin': return {'ok': True}, self.sign_in(m)
        if what == 'signout': return {'ok': True}, f'{self.COOKIE}=; Max-Age=0'
        raise Refused(404, 'No such request')

    # ---- the server's owner, on its command line
    def command(self, argv):
        """Do a command given, and say so; None if there is none."""
        for a in argv:
            k, _, v = a.partition('='); v = v.strip().lower()
            if k == '--set-mail':
                print('The mail server to send through (your email provider\'s "SMTP" settings; many want an app password):')
                c = {'host': input('  host (smtp.example.org): ').strip(), 'port': int(input('  port [587]: ').strip() or 587), 'user': input('  user name: ').strip(),
                     'password': getpass.getpass('  password (not shown): '), 'from': input('  send from this address: ').strip()}
                if not c['host'] or not EMAIL.fullmatch(c['from']): return 'Not set: a host and an address to send from are needed'
                write_json(self.mail_path, c, 0o600); to = input('  send a test to (an address, or nothing): ').strip()
                if to:
                    try: self.send(to, 'A test', 'The server can send email.\n'); print('Sent: look for it there.')
                    except Refused as e: return f'Kept, but: {e}'
                return f'Set ({self.mail_path})'
            with self.lock:
                P = self.load()
                if k in ('--reviewer', '--no-reviewer', '--remove-person'):
                    if v not in P: return f'No one called {v}'
                    if k == '--remove-person': del P[v]; self.d['pending'] = {c: p for c, p in self.d['pending'].items() if p['name'] != v}
                    else: P[v]['reviewer'] = k == '--reviewer'
                    self.save(); return {'--reviewer': f'{v} may review clips', '--no-reviewer': f'{v} no longer reviews clips', '--remove-person': f'{v} can no longer sign in; their clips are kept'}[k]
                if k == '--invite':
                    if not NAME.fullmatch(v) or v in RESERVED: return 'Not invited: a name is 2 to 32 of a-z, 0-9 and -, starting with a letter'
                    return f'For {v}, once, within a week{" (a new password: there is an account)" if v in P else ""}:\n\n  {self.link(self.pend(7, name=v, reviewer=False))}\n'
        return None
