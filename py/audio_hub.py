"""Meeting audio (PLAN.md stage A, step A1): a WebRTC endpoint that mixes everyone's voice on the server.

Each browser in the meeting sends its microphone (one Opus stream) and receives one stream back: the
sum of everyone else's voice ("mix-minus": never its own, so nobody hears themselves come back). The
browser's echo cancellation works on audio played from WebRTC, which keeps loudspeakers from feeding
back into microphones. Signalling (the offer and the answer) goes over the meeting WebSocket in
py/serve.py; this module runs its own asyncio loop in a thread.

Networking: one UDP port per person, taken from PORTS (forward that range on the router to this
machine for callers from outside), on this machine's own IPv4 address only; when a public host name is
given, its address is added to the answer as a second candidate on the same port, so callers outside
reach it through the forwarded port.

Step A2 (3 Dec): each listener's browser works out how loud each other person should be to them, and
from which side (by distance, by the way round through open doors, nobody through a closed one: as
the seated groups' voices are heard), and sends those gains a few times a second; each listener's mix
is stereo, every voice weighted by its gains, eased from the last ones across each 20 ms chunk (no
clicks). A listener who has sent no gains yet hears everyone at full volume (as in A1): everyone in the
same world, that is; nobody hears another world, whatever gains they ask for (28 Dec).
"""
import asyncio, fractions, socket, threading
from collections import deque

import logging, os
import numpy as np
import av
import aioice.ice
from aiortc import RTCPeerConnection, RTCSessionDescription, RTCConfiguration, MediaStreamTrack

if os.environ.get('SCENERY_AUDIO_DEBUG'):
    logging.basicConfig(level=logging.DEBUG)
    for name in ('aioice', 'aiortc.rtcrtpsender', 'aiortc.rtcrtpreceiver'):
        logging.getLogger(name).setLevel(logging.INFO)

RATE, CHUNK = 48000, 960            # 20 ms frames at 48 kHz, mono 16-bit
PORTS = range(40000, 40049)         # (40049 is the media server's: py/voices.py)
RAMP = np.linspace(0, 1, 960, dtype=np.float32)
MAX_QUEUE = 6                        # input frames kept per person (120 ms); older ones are dropped


def local_ipv4():
    """This machine's address on the local network (no packet is sent)."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(('192.0.2.1', 9))
        return s.getsockname()[0]
    finally:
        s.close()


class RangeLoop(asyncio.SelectorEventLoop):
    """An event loop whose UDP sockets for WebRTC take a port from PORTS instead of a random one."""
    async def create_datagram_endpoint(self, protocol_factory, local_addr=None, **kw):
        if local_addr and local_addr[1] == 0:
            for port in PORTS:
                try:
                    return await super().create_datagram_endpoint(protocol_factory, local_addr=(local_addr[0], port), **kw)
                except OSError:
                    continue
            raise OSError('no free UDP port in the audio range')
        return await super().create_datagram_endpoint(protocol_factory, local_addr=local_addr, **kw)


class MixTrack(MediaStreamTrack):
    """What one person hears: frames put in by the mixer, 20 ms each."""
    kind = 'audio'

    def __init__(self):
        super().__init__()
        self.q = asyncio.Queue(maxsize=8)
        self.pts = 0

    async def recv(self):
        pcm = await self.q.get()                        # stereo, interleaved: L R L R …
        frame = av.AudioFrame.from_ndarray(pcm.reshape(1, -1), format='s16', layout='stereo')
        frame.sample_rate = RATE
        frame.pts = self.pts
        frame.time_base = fractions.Fraction(1, RATE)
        self.pts += CHUNK
        return frame


class Person:
    def __init__(self, pc, world=None):
        self.pc, self.world = pc, world
        self.inq = deque()
        self.pending = np.zeros(0, np.int16)
        self.out = MixTrack()
        self.task = None
        self.gains = None                # what this listener asked for: {speaker id: (left, right)}
        self.cur = {}                    # the gains used in the last chunk


class AudioHub:
    def __init__(self, public_host=None):
        self.public_host = public_host
        self.people = {}
        self.ip = local_ipv4()
        aioice.ice.get_host_addresses = lambda use_ipv4=True, use_ipv6=False: [self.ip]
        self.loop = RangeLoop()
        threading.Thread(target=self.loop.run_forever, daemon=True, name='audio').start()
        asyncio.run_coroutine_threadsafe(self._mixer(), self.loop)

    # ---- called from the WebSocket threads
    def offer(self, cid, sdp, world=None, timeout=15):
        """The browser's offer in, our answer (SDP) out."""
        return asyncio.run_coroutine_threadsafe(self._offer(cid, sdp, world), self.loop).result(timeout)

    def leave(self, cid):
        asyncio.run_coroutine_threadsafe(self._leave(cid), self.loop)

    def set_gains(self, cid, gains):
        """A listener's gains for the others: {speaker id: (left, right)}; speakers left out are not heard."""
        p = self.people.get(cid)
        if p:
            p.gains = {str(k): v for k, v in gains.items()}

    # ---- on the audio loop
    async def _offer(self, cid, sdp, world=None):
        await self._leave(cid)
        pc = RTCPeerConnection(RTCConfiguration(iceServers=[]))      # no STUN: the public address is added below
        p = Person(pc, world)
        self.people[cid] = p

        @pc.on('track')
        def on_track(track):
            if track.kind == 'audio':
                p.task = asyncio.ensure_future(self._receive(p, track))

        @pc.on('connectionstatechange')
        async def on_state():
            if pc.connectionState in ('failed', 'closed') and self.people.get(cid) is p:
                await self._leave(cid)

        # the browser opens the DTLS handshake and we answer it: offered "actpass" (either), we take the
        # offer as "active", so aiortc is the DTLS server (as the client, its ClientHello went unanswered
        # by Chrome 156)
        sdp = sdp.replace('a=setup:actpass', 'a=setup:active')
        await pc.setRemoteDescription(RTCSessionDescription(sdp=sdp, type='offer'))
        pc.addTrack(p.out)                              # what they hear (on the offer's audio line)
        await pc.setLocalDescription(await pc.createAnswer())
        return self._with_public(pc.localDescription.sdp)

    def _with_public(self, sdp):
        """Add the public address as a candidate on the same port (reached through the forwarded port)."""
        if not self.public_host:
            return sdp
        try:
            pub = socket.gethostbyname(self.public_host)
        except OSError:
            return sdp
        out = []
        for line in sdp.split('\r\n'):
            out.append(line)
            if line.startswith('a=candidate:') and f' {self.ip} ' in line and ' typ host' in line:
                parts = line.split(' ')
                parts[0] = parts[0] + 'p'                   # a foundation of its own
                parts[4] = pub
                out.append(' '.join(parts))
        return '\r\n'.join(out)

    async def _leave(self, cid):
        p = self.people.pop(cid, None)
        if p:
            if p.task:
                p.task.cancel()
            await p.pc.close()

    async def _receive(self, p, track):
        """Decode a person's voice into 20 ms mono chunks at 48 kHz."""
        resampler = av.AudioResampler(format='s16', layout='mono', rate=RATE)
        while True:
            try:
                frame = await track.recv()
            except Exception:
                return
            for f in resampler.resample(frame):
                p.pending = np.concatenate([p.pending, f.to_ndarray().reshape(-1).astype(np.int16)])
            while len(p.pending) >= CHUNK:
                p.inq.append(p.pending[:CHUNK]); p.pending = p.pending[CHUNK:]
            while len(p.inq) > MAX_QUEUE:
                p.inq.popleft()

    async def _mixer(self):
        """Every 20 ms: one chunk from each person who has one, and for each person everyone else's,
        each by that listener's gains, in stereo."""
        loop = asyncio.get_running_loop()
        t = loop.time()
        while True:
            t += CHUNK / RATE
            await asyncio.sleep(max(0, t - loop.time()))
            if loop.time() - t > 0.2:
                t = loop.time()                              # fell behind (a stall): start again from now
            people = list(self.people.items())
            if not people:
                continue
            chunks = {str(cid): (p.world, p.inq.popleft().astype(np.float32)) for cid, p in people if p.inq}
            for cid, p in people:
                me = str(cid)
                out = np.zeros((CHUNK, 2), np.float32)
                cur = {}
                for q, (world, c) in chunks.items():
                    if q == me or world != p.world:
                        continue                         # never your own voice, nor one from another world
                    want = (1.0, 1.0) if p.gains is None else p.gains.get(q, (0.0, 0.0))
                    was = p.cur.get(q, want)
                    cur[q] = want
                    if was == want:
                        if want[0] or want[1]:
                            out += c[:, None] * np.array(want, np.float32)
                    else:                                # eased across the chunk
                        g = np.array(was, np.float32) + RAMP[:, None] * (np.array(want, np.float32) - np.array(was, np.float32))
                        out += c[:, None] * g
                p.cur = cur
                mix = np.clip(out, -32768, 32767).astype(np.int16).reshape(-1)
                if not p.out.q.full():
                    p.out.q.put_nowait(mix)
