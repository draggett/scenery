#!/usr/bin/env python3
"""Checks of the accounts and the clip library (py/accounts.py, py/clip_store.py) on a server of its own, as it runs on the
internet (--public, behind Caddy's X-Role), with a mail server that only listens here.   python3 py/test_clips.py"""
import http.client, json, os, re, socket, subprocess, sys, tempfile, threading, time
HERE = os.path.dirname(os.path.abspath(__file__)); root = tempfile.mkdtemp(); mails = []; n = [0]


def free():
    with socket.socket() as s: s.bind(('127.0.0.1', 0)); return s.getsockname()[1]


def smtp(port):
    L = socket.create_server(('127.0.0.1', port))
    def one(c):
        f = c.makefile('rwb'); say = lambda t: (f.write(t + b'\r\n'), f.flush()); say(b'220 test'); to = b''
        for line in f:
            u = line.upper()
            if u.startswith(b'RCPT'): to = line.strip(); say(b'250 ok')
            elif u.startswith(b'DATA'):
                say(b'354 go'); body = b''
                for x in f:
                    if x == b'.\r\n': break
                    body += x
                import email, email.policy
                mails.append((to.decode(), email.message_from_bytes(body, policy=email.policy.default))); say(b'250 ok')
            elif u.startswith(b'QUIT'): say(b'221 bye'); break
            else: say(b'250 ok')
        c.close()
    while True: threading.Thread(target=one, args=(L.accept()[0],), daemon=True).start()


port, mport = free(), free(); threading.Thread(target=smtp, args=(mport,), daemon=True).start()
os.symlink(os.path.dirname(HERE), os.path.join(root, 'scenery'))
serve = [sys.executable, os.path.join(HERE, 'serve.py'), str(port), root, '--public', '--public-host=clips.test']
cli = lambda *a: subprocess.run(serve + list(a), capture_output=True, text=True).stdout


def req(method, path, body=None, cookie=None, origin='https://clips.test', role='guest', raw=None, size=None):
    c = http.client.HTTPConnection('127.0.0.1', port, timeout=30); h = {'Host': 'clips.test', 'X-Role': role}
    if origin: h['Origin'] = origin
    if cookie: h['Cookie'] = cookie
    if size: h['Content-Length'] = str(size)
    c.request(method, path, raw if raw is not None else None if body is None else json.dumps(body), h); r = c.getresponse(); d = r.read()
    try: d = json.loads(d)
    except ValueError: pass
    return r.status, d, (r.getheader('Set-Cookie') or '').split(';')[0]


def ok(what, got, want=True):
    n[0] += 1
    if got != want: print(f'FAILED {what}: {got!r}, not {want!r}'); server.kill(); sys.exit(1)


POST = lambda p, b, c=None, **k: req('POST', p, b, c, **k)
code = lambda: re.search(r'https://clips\.test/scenery/pose-tool\.html#join=([\w-]+)', mails[-1][1].get_content()).group(1)
clip = lambda *t: {'kind': 'pose-clip', 'version': 1, 'name': 'x', 'figure': 'lord', 'loop': False, 'poses': [{'t': x, 'base': 'standing', 'hand': 'R', 'st': {'twist': 1}} for x in t or (0, 1)]}
server = subprocess.Popen(serve, stdout=subprocess.DEVNULL); __import__('atexit').register(server.kill)
for _ in range(100):
    try: req('GET', '/account'); break
    except OSError: time.sleep(0.1)

# registering
ok('no mail yet', req('GET', '/account')[1], {'user': None, 'reviewer': False, 'canRegister': False})
ok('register without mail', POST('/account/register', {'name': 'ann', 'email': 'ann@example.org'})[0], 503)
json.dump({'host': '127.0.0.1', 'port': mport, 'from': 'server@clips.test'}, open(os.path.join(root, 'mail.json'), 'w'))
for bad in ('x', 'a@b', 'a b@example.org', 'a@example.org\r\nBcc: c@example.org', 'a@example.org,c@example.org', ''): ok(f'address {bad!r}', POST('/account/register', {'name': 'ann', 'email': bad})[0], 400)
for bad in ('A!', '../x', 'a', '1a', '', None): ok(f'name {bad!r}', POST('/account/register', {'name': bad, 'email': 'a@example.org'})[0], 400)
ok('reserved', POST('/account/register', {'name': 'admin', 'email': 'a@example.org'})[0], 409)
ok('register', POST('/account/register', {'name': 'Ann', 'email': 'Ann@example.org'})[0], 200)
ok('one mail', (len(mails), 'Ann@example.org' in mails[0][0]), (1, True)); c1 = code()
ok('no account yet', POST('/account/signin', {'user': 'ann', 'password': 'x' * 9})[0], 401)
ok('name held', POST('/account/register', {'name': 'ann', 'email': 'eve@example.org'})[0], 409)
ok('wrong code', POST('/account/join', {'code': 'nope', 'password': 'password-1'})[0], 410)
ok('short password', POST('/account/join', {'code': c1, 'password': 'short'})[0], 400)
s, _, ann = POST('/account/join', {'code': c1, 'password': 'password-1'}); ok('join', (s, bool(ann)), (200, True))
ok('code once', POST('/account/join', {'code': c1, 'password': 'password-2'})[0], 410)
ok('who', req('GET', '/account', cookie=ann)[1]['user'], 'ann')
for u in ('ann', 'ANN@example.org'): ok(f'sign in {u}', POST('/account/signin', {'user': u, 'password': 'password-1'})[0], 200)
ok('wrong password', POST('/account/signin', {'user': 'ann', 'password': 'password-2'})[0], 401)
ok('forged cookie', req('GET', '/account', cookie=ann[:-1] + ('0' if ann[-1] != '0' else '1'))[1]['user'], None)
ok('another name in the cookie', req('GET', '/account', cookie=ann.replace('=ann.', '=bob.'))[1]['user'], None)
a = POST('/account/register', {'name': 'annie', 'email': 'ann@example.org'}); ok('address known: same answer', a[:2], (200, {'ok': True})); ok('told by email', 'already has an account' in mails[-1][1].get_content(), True)
before = len(mails); ok('forgot, unknown', POST('/account/forgot', {'email': 'nobody@example.org'})[:2], (200, {'ok': True})); ok('forgot', POST('/account/forgot', {'email': 'ann@example.org'})[:2], (200, {'ok': True}))
for _ in range(50):
    if len(mails) > before: break
    time.sleep(0.1)
ok('one mail for the two', len(mails), before + 1)
ann2 = POST('/account/join', {'code': code(), 'password': 'password-3'})[2]; ok('new password', req('GET', '/account', cookie=ann2)[1]['user'], 'ann'); ok('old one signed out', req('GET', '/account', cookie=ann)[1]['user'], None); ann = ann2
ok('mails an hour', POST('/account/forgot', {'email': 'ann@example.org'})[0], 429)
bob = POST('/account/join', {'code': re.search('#join=([\\w-]+)', cli('--invite=bob')).group(1), 'password': 'password-b'})[2]; ok('invited', req('GET', '/account', cookie=bob)[1]['user'], 'bob')
for _ in range(10): POST('/account/signin', {'user': 'bob', 'password': 'wrong-one'})
ok('too many tries', POST('/account/signin', {'user': 'bob', 'password': 'password-b'})[0], 429)

# clips
lib0 = req('GET', '/clips')[1]['library']
ok('save needs a person', POST('/clips/save', {'title': 'Bow', 'clip': clip()})[0], 401)
s, r, _ = POST('/clips/save', {'title': 'Test Bow!', 'clip': clip()}, ann); ok('save', (s, r['id'], r['new']), (200, 'test-bow', True)); t1 = r['t']
ok('same name, unasked', POST('/clips/save', {'title': 'test bow', 'clip': clip()}, ann)[0], 409)
# a clip's events (named moments for activity scripts): kept, in time order; any not as the pose tool makes them refused
ev = lambda *e: {**clip(0, 2), 'events': [{'name': n, 't': t} for n, t in e]}
s, r, _ = POST('/clips/save', {'title': 'Test Events', 'clip': ev(('pour', 1.5), ('grip', 0.25))}, ann); ok('events saved', s, 200)
ok('events kept', req('GET', '/clips/get?from=mine&id=test-events', cookie=ann)[1]['clip']['events'], [{'name': 'grip', 't': 0.25}, {'name': 'pour', 't': 1.5}])
for bad in (ev(('late', 3)), ev(('', 1)), ev(('say "hi"', 1)), ev(('neg', -1)), {**clip(), 'events': 'pour'}): ok(f'events refused {bad["events"]}', POST('/clips/save', {'title': 'Test Bad', 'clip': bad}, ann)[0], 400)
s, r, _ = POST('/clips/save', {'title': 'Test Touch', 'clip': {**clip(0, 2), 'events': [{'name': 'touch', 't': 1, 'by': 'tip', 'at': [0.2, 1.1, 0.4], 'what': 'its wick', 'point': {'name': 'a candle', 'miss': 0.4}, 'x': 1}]}}, ann)
ok('contact kept', req('GET', '/clips/get?from=mine&id=test-touch', cookie=ann)[1]['clip']['events'], [{'name': 'touch', 't': 1, 'by': 'tip', 'at': [0.2, 1.1, 0.4], 'what': 'its wick', 'point': {'name': 'a candle', 'miss': 0.4}}])
s, r, _ = POST('/clips/save', {'title': 'Test Grasp', 'clip': {**clip(0, 2), 'events': [{'name': 'grasp', 't': 1, 'by': 'L', 'hold': 'take', 'at': [0.2, 0.8, 0.4], 'what': 'the left hand'}, {'name': 'let go', 't': 2, 'by': 'L', 'hold': 'let go'}]}}, ann)
ok('hold kept', [e.get('hold') for e in req('GET', '/clips/get?from=mine&id=test-grasp', cookie=ann)[1]['clip']['events']], ['take', 'let go']); POST('/clips/delete', {'id': 'test-grasp'}, ann)
for bad in ({'by': 'tip', 'hold': 'take'}, {'by': 'R', 'hold': 'drop'}): ok(f'hold refused {bad}', POST('/clips/save', {'title': 'Test Bad', 'clip': {**clip(0, 2), 'events': [{'name': 'x', 't': 1, **bad}]}}, ann)[0], 400)
for bad in ({'by': 'foot'}, {'by': 'R', 'at': [0, 1]}, {'by': 'R', 'at': [0, 9, 0]}, {'by': 'R', 'at': [0, 1, 0], 'point': {'name': '', 'miss': 1}}): ok(f'contact refused {bad}', POST('/clips/save', {'title': 'Test Bad', 'clip': {**clip(0, 2), 'events': [{'name': 'x', 't': 1, **bad}]}}, ann)[0], 400)
ok('no events, none kept', 'events' in req('GET', '/clips/get?from=mine&id=test-bow', cookie=ann)[1]['clip'], False)
POST('/clips/delete', {'id': 'test-events'}, ann)
s, r, _ = POST('/clips/save', {'title': 'Test Bow', 'clip': clip(0, 2), 't': t1}, ann); ok('update', (s, r['duration'], r['new']), (200, 2, False)); t2 = r['t']
ok('stale copy', (lambda a: (a[0], a[1]['t']))(POST('/clips/save', {'title': 'Test Bow', 'clip': clip(), 't': t1}, ann)), (409, t2))
ok('other site', POST('/clips/save', {'title': 'x', 'clip': clip()}, ann, origin='https://evil.test')[0], 403); ok('no origin', POST('/clips/save', {'title': 'x', 'clip': clip()}, ann, origin=None)[0], 403)
for k, b in {'no poses': {**clip(), 'poses': []}, 'order': clip(1, 0), 'kind': {'kind': 'x'}, 'list': [], 'state': {**clip(), 'poses': [{'t': 0, 'base': 'standing', 'hand': 'R', 'st': 'x'}]}}.items(): ok(f'bad clip: {k}', POST('/clips/save', {'title': 'bad', 'clip': b}, ann)[0], 400)
ok('NaN', req('POST', '/clips/save', cookie=ann, raw='{"title": NaN}')[0], 400); ok('deep', req('POST', '/clips/save', cookie=ann, raw='[' * 100000)[0], 400); ok('big', req('POST', '/clips/save', cookie=ann, raw='x', size=2000001)[0], 413)
ok("bob can't see it", (req('GET', '/clips', cookie=bob)[1]['mine'], req('GET', '/clips/get?from=mine&id=test-bow', cookie=bob)[0]), ([], 404))
for i in ('../../people', '..%2F..%2Fpeople', '%2e%2e/x', 'ann/test-bow'): ok(f'id {i}', req('GET', f'/clips/get?from=mine&id={i}', cookie=ann)[0], 404)
u = POST('/clips/save', {'title': 'Grüße', 'clip': clip()}, ann)[1]['id']; v = POST('/clips/save', {'title': '挨拶', 'clip': clip()}, ann)[1]['id']; ok('other letters', (u[:7], v[:5]), ('grusse-', 'clip-'))

# proposing and reviewing
HOW = {'group': 'Greetings and manners', 'licence': 'CC-BY-4.0', 'ownerUrl': 'https://ann.example.net/'}
for k, b in {'group': '', 'licence': 'mine', 'ownerUrl': 'javascript:alert(1)'}.items(): ok(f'propose: {k}', POST('/clips/propose', {'id': 'test-bow', **HOW, k: b}, ann)[0], 400)
ok('propose', POST('/clips/propose', {'id': 'test-bow', 'note': 'for the hall', **HOW}, ann)[1]['review']['state'], 'proposed')
ok('bob no reviewer', (req('GET', '/clips', cookie=bob)[1]['proposals'], POST('/clips/review', {'id': 'ann/test-bow', 't': t2, 'accept': True}, bob)[0], req('GET', '/clips/get?from=proposals&id=ann/test-bow', cookie=bob)[0]), ([], 403, 404))
cli('--reviewer=bob'); P = req('GET', '/clips', cookie=bob)[1]['proposals']; ok('bob reviews', [(p['id'], p['note'], p['now']) for p in P], [('ann/test-bow', 'for the hall', None)])
t3 = POST('/clips/save', {'title': 'Test Bow', 'clip': clip(0, 3), 't': t2}, ann)[1]['t']; ok('proposal as proposed', req('GET', '/clips/get?from=proposals&id=ann/test-bow', cookie=bob)[1]['clip']['duration'], 2)
POST('/clips/propose', {'id': 'test-bow', **HOW}, ann); ok('changed since looked at', POST('/clips/review', {'id': 'ann/test-bow', 't': t2, 'accept': True}, bob)[0], 409)
ok('send back', POST('/clips/review', {'id': 'ann/test-bow', 't': t3, 'accept': False, 'note': 'slower'}, bob)[1]['state'], 'returned'); ok('ann sees why', req('GET', '/clips', cookie=ann)[1]['mine'][0]['review']['note'], 'slower')
for w in (1, 2):
    POST('/clips/propose', {'id': 'test-bow', **HOW}, ann); ok(f'accept {w}', POST('/clips/review', {'id': 'ann/test-bow', 't': t3, 'accept': True}, bob)[1]['version'], w)
anim = lambda i, k: req('GET', f'/clips/anim?id={i}&body={k}')[0]; worlds = lambda i: next(m['worlds'] for m in req('GET', '/clips')[1]['library'] if m['id'] == i)
ok('none for the worlds', (anim('test-bow', 'm'), worlds('test-bow')), (404, '')); B64 = lambda b: __import__('base64').b64encode(b).decode()
for bad in ({'m': 'x'}, {'m': B64(b'<html>')}, {'m': 5}, [1]): POST('/clips/propose', {'id': 'test-bow', **HOW}, ann); ok(f'not for a world {bad}', POST('/clips/review', {'id': 'ann/test-bow', 't': t3, 'accept': True, 'anims': bad}, bob)[0], 400)
ok('for the worlds', (POST('/clips/review', {'id': 'ann/test-bow', 't': t3, 'accept': True, 'anims': {'m': B64(b'ANIM1'), 'f': B64(b'ANIM2')}}, bob)[1]['version'], worlds('test-bow'), anim('test-bow', 'm'), anim('test-bow', 'f')), (3, 'mf', 200, 200))
ok('no such', [anim(*a) for a in (('test-bow', 'x'), ('nothing', 'm'), ('..%2Fpeople%2Fann%2Ftest-bow', 'm'))], [404] * 3); ok('its own', (worlds('bow'), anim('bow', 'f')), ('mf', 200))
g = req('GET', '/clips/get?from=library&id=test-bow')[1]; ok('in the library', (g['version'], g['by'], g['clip']['duration'], 'review' in g, {k: g[k] for k in HOW}), (3, 'ann', 3, False, HOW))
ok('what it is built on', next(m['bases'] for m in req('GET', '/clips')[1]['library'] if m['id'] == 'test-bow'), ['standing']); ok('version before', req('GET', '/clips/get?from=library&id=test-bow&version=1')[1]['version'], 1)
ok('library grown', len(req('GET', '/clips')[1]['library']), len(lib0) + 1)
# a reviewer takes a clip out of the library: kept in library-old, its maker told; accepted again, it goes on from there
lib = lambda: {m['id']: m for m in req('GET', '/clips')[1]['library']}
ok('here', (lib()['test-bow']['here'], lib()['bow']['here']), (True, False))
ok('ann cannot take out', POST('/clips/retire', {'id': 'test-bow'}, ann)[0], 403)
ok('not the app\'s own', POST('/clips/retire', {'id': 'bow'}, bob)[0], 409); ok('no such to take out', POST('/clips/retire', {'id': 'nothing'}, bob)[0], 404)
ok('taken out', POST('/clips/retire', {'id': 'test-bow', 'note': 'a copy of bow'}, bob)[1], {'ok': True, 'version': 3, 'now': None})
ok('out of the library', ('test-bow' in lib(), anim('test-bow', 'm'), req('GET', '/clips/get?from=library&id=test-bow')[0]), (False, 404, 404))
ok('kept', [os.path.exists(os.path.join(root, 'clip-store', 'library-old', 'test-bow', f)) for f in ('3.json', '3.m.anim.bin', '3.f.anim.bin')], [True] * 3)
ok('ann told', {k: req('GET', '/clips', cookie=ann)[1]['mine'][0]['review'][k] for k in ('state', 'note', 'by')}, {'state': 'retired', 'note': 'a copy of bow', 'by': 'bob'})
t4 = POST('/clips/propose', {'id': 'test-bow', **HOW}, ann)[1]['t']; ok('back in, version after', POST('/clips/review', {'id': 'ann/test-bow', 't': t4, 'accept': True}, bob)[1]['version'], 4)
# new groups (Dave, 20 Dec): a reviewer makes one; a proposal can name one, made when it is accepted
G0 = req('GET', '/clips', cookie=ann)[1]['groups']; ok('groups listed', (G0[0], G0[-1]), ('Greetings and manners', 'Other'))
ok('ann cannot make a group', POST('/clips/group', {'name': 'Playing draughts'}, ann)[0], 403)
ok('group made', POST('/clips/group', {'name': 'Playing draughts'}, bob)[1]['groups'][-2:], ['Playing draughts', 'Other'])
ok('group there already', [POST('/clips/group', {'name': n}, bob)[0] for n in ('playing CHESS', 'Standing', '', 'say "x"')], [409, 409, 400, 400])
POST('/clips/save', {'title': 'Test Pour', 'clip': clip(0, 1)}, ann); r = POST('/clips/propose', {'id': 'test-pour', **HOW, 'group': 'In the alehouse'}, ann); ok('a new group proposed', (r[0], r[1]['group']), (200, 'In the alehouse'))
ok('not made yet', 'In the alehouse' in req('GET', '/clips', cookie=ann)[1]['groups'], False)
ok('the group\'s own spelling', POST('/clips/propose', {'id': 'test-pour', **HOW, 'group': 'playing draughts'}, ann)[1]['group'], 'Playing draughts')
t5 = POST('/clips/propose', {'id': 'test-pour', **HOW, 'group': 'In the alehouse'}, ann)[1]['t']; POST('/clips/review', {'id': 'ann/test-pour', 't': t5, 'accept': True}, bob)
ok('made on accepting', req('GET', '/clips', cookie=ann)[1]['groups'][-3:], ['Playing draughts', 'In the alehouse', 'Other'])
ok('delete', POST('/clips/delete', {'id': 'test-bow'}, ann)[0], 200); ok('library keeps it', req('GET', '/clips/get?from=library&id=test-bow')[0], 200)
ok('emails not shown', 'example.org' in json.dumps([req('GET', '/clips', cookie=bob)[1], g]), False)
# a clip put in another group (Dave, 23 Dec: "the reviewer should be able to change the group for poses in the library")
lib = lambda i: next(c for c in req('GET', '/clips', cookie=ann)[1]['library'] if c['id'] == i)
move = lambda i, g, who=bob: POST('/clips/regroup', {'id': i, 'group': g}, who)
ok('ann cannot move one', move('test-pour', 'Standing', ann)[0], 403)
ok('moved', (move('test-pour', 'standing')[1]['group'], lib('test-pour')['group'], lib('test-pour')['version']), ('Standing', 'Standing', 1))
ok('its maker\'s copy too', next(c for c in req('GET', '/clips', cookie=ann)[1]['mine'] if c['id'] == 'test-pour')['group'], 'Standing')
was = lib('bow')['group']; ok('the app\'s own', (move('bow', 'Bowing and scraping')[0], lib('bow')['group'], req('GET', '/clips', cookie=ann)[1]['groups'][-2:]), (200, 'Bowing and scraping', ['Bowing and scraping', 'Other']))
ok('and back', (move('bow', was)[0], lib('bow')['group']), (200, was))
ok('a recording', (move('lib_claphands_01', 'Standing')[0], req('GET', '/clips', cookie=ann)[1]['placed']), (200, {'lib_claphands_01': 'Standing'}))
ok('a recording back', (move('lib_claphands_01', 'Greetings and manners')[0], req('GET', '/clips', cookie=ann)[1]['placed']), (200, {}))
ok('the groups made are kept', 'Playing draughts' in req('GET', '/clips', cookie=ann)[1]['groups'])
ok('no such, no name', [move('nothing', 'Standing')[0], move('../bow', 'Standing')[0], move('bow', '')[0], move(['bow'], 'x')[0]], [404, 400, 400, 400])
for p in ('/people.json', '/mail.json', '/clip-store/library/test-bow.json', '/scenery/../people.json', '/Clip-Store/', '/%70eople.json'): ok(f'never served {p}', (req('GET', p)[0], req('HEAD', p)[0]), (404, 404))
ok('modes', [oct(os.stat(os.path.join(root, 'people.json')).st_mode)[-3:]], ['600'])
cli('--remove-person=ann'); ok('removed', req('GET', '/account', cookie=ann)[1]['user'], None)
ok('admin role reads whoami still', req('GET', '/whoami')[1]['role'], 'guest')
server.kill(); print(f'{n[0]} checks passed')
