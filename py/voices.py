"""Voices by a media server (22 Dec; notes/performance.md): LiveKit, started here, forwards each person's voice to those who can
hear them, and each page mixes the few it hears (js/live-voices.js). It is there when the livekit-server program is; the mixer
(py/audio_hub.py) stays as the other way.

Pages reach its signalling through this server's own address (/voices/rtc..., passed on by `carry`), so it needs no port or name
of its own there; the sound goes straight to it on one UDP port, PORT_SOUND: the last of the ports already forwarded for the
mixer, which leaves that one alone. Its keys are made afresh each start, and a token is given only to someone in the meeting.
"""
import asyncio, atexit, base64, hashlib, hmac, json, os, secrets, shutil, socket, subprocess, threading, time

PORT_SIGNAL, PORT_SOUND = 7890, 40049       # (7880-7882 are the vocoder's meeting app's)
PATHS = ('/voices/rtc', '/voices/rtc/v1', '/voices/rtc/validate', '/voices/rtc/v1/validate')
b64 = lambda b: base64.urlsafe_b64encode(b).rstrip(b'=').decode()


def local_ipv4():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try: s.connect(('192.0.2.1', 9)); return s.getsockname()[0]      # (no packet is sent)
    finally: s.close()


def program():
    own = os.path.expanduser('~/.local/bin/livekit-server')
    return own if os.access(own, os.X_OK) else shutil.which('livekit-server')


class Voices:
    def __init__(self, exe, most=100, public=None, signal=PORT_SIGNAL, sound=PORT_SOUND):
        self.exe, self.signal, self.sound = exe, signal, sound
        self.key, self.secret, self.proc, self.ended, self.carried = 'worlds', 's' + secrets.token_hex(32), None, False, set()
        self.public, self.most = public, most      # public: this machine's name for callers from outside
        atexit.register(self.stop)
        threading.Thread(target=self._keep, daemon=True, name='voices').start()

    def config(self, outside):
        """Only this machine's own address is used, and its address outside (if it has a name there) offered beside it."""
        return json.dumps({      # (JSON is YAML)
            'port': self.signal, 'bind_addresses': ['127.0.0.1'],
            'rtc': {'udp_port': self.sound, 'tcp_port': 0, 'use_external_ip': False, 'ips': {'includes': [f'{local_ipv4()}/32']},
                    **({'node_ip': outside, 'advertise_internal_ip': True} if outside else {})},
            'room': {'max_participants': self.most + 20, 'empty_timeout': 60, 'enabled_codecs': [{'mime': 'audio/opus'}, {'mime': 'audio/red'}, {'mime': 'video/VP8'}, {'mime': 'video/H264'}]},
            'logging': {'level': 'error'}})

    def outside(self):
        try: return socket.gethostbyname(self.public) if self.public else None
        except OSError: return None

    def _keep(self):
        """Started again if it ends, or if the address outside changes; once a minute after five quick ends in a row."""
        quick = 0
        while not self.ended:
            t, at = time.monotonic(), self.outside()
            try:
                self.proc = subprocess.Popen([self.exe], env={**os.environ, 'LIVEKIT_CONFIG': self.config(at), 'LIVEKIT_KEYS': f'{self.key}: {self.secret}'},
                                             stdin=subprocess.DEVNULL)
                while True:
                    try: code = self.proc.wait(300); break
                    except subprocess.TimeoutExpired:
                        now = self.outside()
                        if now and now != at: self.proc.kill()
            except OSError as e: code = e
            if self.ended: return
            quick = quick + 1 if time.monotonic() - t < 10 else 0
            print(f'voices: livekit-server ended ({code})', flush=True); time.sleep(2 if quick < 5 else 60)

    def stop(self):
        self.ended = True
        if self.proc and self.proc.poll() is None: self.proc.kill()      # (asked politely it waits for everyone to leave, holding its port)

    @property
    def here(self):
        return bool(self.proc and self.proc.poll() is None)

    def token(self, who, name='', world=None):
        """A pass for one person, to the voices of the world they are in: their voice in, others' out, nothing else; ten minutes to come in with it."""
        return self._sign(600, sub=str(who), name=name, video={'room': f'world-{world}' if world else 'world', 'roomJoin': True, 'canPublish': True, 'canPublishSources': ['microphone'],
                                                               'canSubscribe': True, 'canPublishData': False, 'canUpdateOwnMetadata': False})

    def screen_token(self, room, who, name, sharing):
        """A pass to one shared screen (py/screens.py): to see it, or to share it; a minute to come in with it."""
        return self._sign(60, sub=str(who), name=name, video={'room': room, 'roomJoin': True, 'canPublish': sharing, 'canSubscribe': not sharing,
                                                              **({'canPublishSources': ['screen_share', 'screen_share_audio']} if sharing else {}),
                                                              'canPublishData': False, 'canUpdateOwnMetadata': False})

    def admin_token(self, room): return self._sign(30, video={'room': room, 'roomAdmin': True, 'roomCreate': True})

    def _sign(self, secs, **claims):
        now = int(time.time()); claims = {'iss': self.key, 'nbf': now - 10, 'exp': now + secs, **claims}
        body = b64(b'{"alg":"HS256","typ":"JWT"}') + '.' + b64(json.dumps(claims).encode())
        return body + '.' + b64(hmac.new(self.secret.encode(), body.encode(), hashlib.sha256).digest())

    def adopt(self, sock, head, loop):
        """From the page server's thread: this connection is ours now. (The tasks are kept: asyncio itself holds them only weakly.)"""
        def start():
            t = loop.create_task(self.carry(sock, head)); self.carried.add(t); t.add_done_callback(self.carried.discard)
        loop.call_soon_threadsafe(start)

    async def carry(self, sock, head):
        """A page's signalling connection (its request read already: head), passed on to LiveKit both ways until either ends."""
        async def pump(r, w):
            try:
                while data := await r.read(65536): w.write(data); await w.drain()
            except (OSError, asyncio.CancelledError): pass
        ends = []
        try:
            r, w = await asyncio.open_connection(sock=sock); ends.append(w)
            r2, w2 = await asyncio.open_connection('127.0.0.1', self.signal); ends.append(w2)
            w2.write(head)
            both = [asyncio.ensure_future(pump(r, w2)), asyncio.ensure_future(pump(r2, w))]
            await asyncio.wait(both, return_when=asyncio.FIRST_COMPLETED)
            for t in both: t.cancel()
            await asyncio.gather(*both, return_exceptions=True)
        except OSError:
            if not ends: sock.close()
        finally:
            for w in ends: w.close()
