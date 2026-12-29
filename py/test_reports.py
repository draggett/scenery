"""Frame rate reports kept by the server: python3 -B py/test_reports.py"""
import http.client, json, os, socket, subprocess, sys, tempfile, time
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from frame_reports import FrameReports, KEEP, read
ok = bad = 0
def check(what, cond):
    global ok, bad
    if cond: ok += 1
    else: bad += 1; print('FAIL', what)

with tempfile.TemporaryDirectory() as d:
    R = FrameReports(d)
    for i in range(2 * KEEP + 5): R.add({'text': f'report {i}'}, 1e9 + 10 * i)
    got = read(R.path); check('old ones let go, the newest kept', KEEP <= len(got) < 2 * KEEP and got[-1]['text'] == f'report {2 * KEEP + 4}')
    check('not a flood', [R.add({'text': 'x'}, 2e9)[0] for _ in range(22)].count(429) == 2)
with tempfile.TemporaryDirectory() as d:
    s = socket.socket(); s.bind(('127.0.0.1', 0)); port = s.getsockname()[1]; s.close(); os.symlink(os.path.dirname(HERE), os.path.join(d, 'scenery'))
    p = subprocess.Popen([sys.executable, '-B', os.path.join(HERE, 'serve.py'), str(port), d, '--public', '--no-voices'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    def ask(how, path, body=None, origin=f'http://127.0.0.1:{port}'):
        c = http.client.HTTPConnection('127.0.0.1', port, timeout=5); c.request(how, path, body, {**({'Origin': origin} if origin else {}), 'Content-Type': 'application/json'}); r = c.getresponse(); return r.status, r.read()
    try:
        for _ in range(100):
            try: ask('GET', '/whoami'); break
            except OSError: time.sleep(0.1)
        F = os.path.join(d, 'frame-reports.jsonl'); st, b = ask('POST', '/frame-report', json.dumps({'text': 'Slow: 12 × 4\nhere\x1b[31m'}))
        check('kept', st == 200 and json.loads(b)['saved'] and read(F)[-1]['text'] == 'Slow: 12 × 4\nhere[31m')
        for n, b in (('no text', '{}'), ('not JSON', 'x'), ('too long', json.dumps({'text': 'x' * 5000})), ('huge', 'x' * 99999), ('a list', '[1]'), ('blank', '{"text": " "}')): check(f'{n} refused', ask('POST', '/frame-report', b)[0] in (400, 413))
        check('from another site refused', ask('POST', '/frame-report', '{"text": "x"}', 'https://elsewhere.example')[0] == 403); check('with no origin refused', ask('POST', '/frame-report', '{"text": "x"}', None)[0] == 403)
        check('never served', all(ask('GET', q)[0] == 404 for q in ('/frame-reports.jsonl', '/frame-report', '/scenery/../frame-reports.jsonl', '/scenery/%2e%2e/frame%2Dreports.jsonl'))); check('one only', len(read(F)) == 1)
    finally: p.terminate(); p.wait()
print(f'{ok} of {ok + bad} checks pass'); sys.exit(1 if bad else 0)
