"""Files served with their versions, and not sent again when the browser has them: python3 -B py/test_files.py"""
import http.client, os, socket, subprocess, sys, tempfile, time
HERE = os.path.dirname(os.path.abspath(__file__)); ok = bad = 0
def check(what, cond):
    global ok, bad
    if cond: ok += 1
    else: bad += 1; print('FAIL', what)

with tempfile.TemporaryDirectory() as d:
    s = socket.socket(); s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]; s.close(); os.mkdir(os.path.join(d, 'scenery')); F = os.path.join(d, 'scenery', 'a.js')
    def write(t, at): open(F, 'w').write(t); os.utime(F, (at, at))
    write('one', 1e9)
    p = subprocess.Popen([sys.executable, '-B', os.path.join(HERE, 'serve.py'), str(port), d, '--public', '--no-voices'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    def ask(path, how='GET', **h):
        c = http.client.HTTPConnection('127.0.0.1', port, timeout=5); c.request(how, path, headers={k.replace('_', '-'): v for k, v in h.items()}); r = c.getresponse(); return r, r.read()
    try:
        for _ in range(100):
            try: ask('/whoami'); break
            except OSError: time.sleep(0.1)
        A = '/scenery/a.js'; r, b = ask(A); tag, date = r.headers['ETag'], r.headers['Last-Modified']
        check('sent, with its version', r.status == 200 and b == b'one' and len(tag) == 22); check('asked about each time', r.headers['Cache-Control'] == 'private, no-cache')
        check('the same to HEAD', ask(A, 'HEAD')[0].headers['ETag'] == tag)
        r, b = ask(A, If_None_Match=tag); check('not sent again', r.status == 304 and b == b'' and r.headers['ETag'] == tag)
        check('nor by the tag Caddy makes', ask(A, If_None_Match=f'W/"{tag[1:-1]}-gzip"')[0].status == 304); check('nor by its date', ask(A, If_Modified_Since=date)[0].status == 304)
        write('one', 1.1e9); check('another date, the same in it: not sent', ask(A, If_None_Match=tag, If_Modified_Since=date)[0].status == 304)
        write('two', 0.9e9); r, b = ask(A, If_None_Match=tag, If_Modified_Since=date); check('changed: sent', r.status == 200 and b == b'two' and r.headers['ETag'] != tag)
        check('an older date: sent', ask(A, If_Modified_Since=date)[0].status == 200)
        P = os.path.join(d, 'scenery', 'p.blocks'); open(P, 'wb').write(b'whole'); open(P + '.br', 'wb').write(b'pk'); Q = '/scenery/p.blocks'
        r, b = ask(Q, Accept_Encoding='gzip, br'); tag = r.headers['ETag']; check('packed beforehand: sent so', b == b'pk' and r.headers['Content-Encoding'] == 'br' and r.headers['Vary'] == 'Accept-Encoding' and r.headers['Content-Length'] == '2')
        for a in ('gzip', '', 'br;q=0', 'gzip, br; q=0'): r, b = ask(Q, Accept_Encoding=a); check(f'whole to one that takes "{a}"', b == b'whole' and 'Content-Encoding' not in r.headers and r.headers['ETag'] == tag)
        check('packed: not sent again', ask(Q, Accept_Encoding='br', If_None_Match=tag)[0].status == 304)
        open(os.path.join(d, 'scenery', 'only.bin.br'), 'wb').write(b'pk'); Q = '/scenery/only.bin'; r, b = ask(Q, Accept_Encoding='br'); check('kept only packed: sent', r.status == 200 and b == b'pk' and r.headers['Content-Encoding'] == 'br')
        check('and not again', ask(Q, Accept_Encoding='br', If_None_Match=r.headers['ETag'])[0].status == 304); check('none to one that takes none', ask(Q)[0].status == 404)
        r, _ = ask('/whoami'); check('answers not kept', 'no-store' in r.headers['Cache-Control'] and 'ETag' not in r.headers)
        r, _ = ask('/scenery/none.js', If_None_Match=tag); check('no such file', r.status == 404 and 'no-store' in r.headers['Cache-Control'])
        r, _ = ask('/scenery/py/serve.py', If_None_Match=tag); check('the server itself never', r.status == 404 and 'ETag' not in r.headers)
    finally: p.terminate(); p.wait()
print(f'{ok} of {ok + bad} checks pass'); sys.exit(1 if bad else 0)
