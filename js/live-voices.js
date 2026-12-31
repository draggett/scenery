// Voices by a media server (22 Dec; notes/performance.md, py/voices.py): LiveKit forwards voices, this page takes the few it can hear
// and plays each as loud, and as far to the left or right, as the gains it works out for the mixer already (scene-player.html
// updateVoiceGains). The library is fetched only when this is used.

const MOST = 8;                   // voices at once
const QUIET = 0.01;               // below this a voice is not to be heard

let lib = null;
export function library() {
  return lib ??= new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = new URL('./vendor/livekit/livekit-client.umd.js', import.meta.url).href;
    s.onload = () => res(window.LivekitClient); s.onerror = () => { lib = null; rej(new Error('the voices library did not load')); };
    document.head.append(s);
  });
}

/** Which voices to take: the loudest here, someone speaking before someone silent, and those taken already before others as loud. */
export function choose(gains, speaking, taken, most = MOST) {
  const score = (id) => Math.max(gains[id][0], gains[id][1]) * (speaking.has(id) ? 3 : 1) * (taken.has(id) ? 1.3 : 1);
  return new Set(Object.keys(gains).filter((id) => Math.max(gains[id][0], gains[id][1]) > QUIET).sort((a, b) => score(b) - score(a)).slice(0, most));
}

/**
 * How far a connection got, from its getStats(), in words and with no address of the visitor's (Dave, 31 Dec: an S24 "couldn't connect to livelit"
 * where an iPad and a Chromebook could, and nothing said why): what this side offered, and each of the server's addresses with what was sent and answered.
 */
export function pathsTried(stats) {
  const all = [...stats.values()], by = (id) => all.find((s) => s.id === id), mine = new Set(), to = new Map();
  for (const s of all) if (s.type === 'local-candidate') mine.add(`${s.candidateType}/${s.protocol}`);
  for (const s of all) if (s.type === 'candidate-pair') {
    const r = by(s.remoteCandidateId), a = r?.address || r?.ip || '', where = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|f[cd])/i.test(a) ? 'home address' : a ? 'public address' : 'address not told';
    const t = to.get(where) || { sent: 0, back: 0, state: new Set() }; t.sent += s.requestsSent || 0; t.back += s.responsesReceived || 0; t.state.add(s.state); to.set(where, t);
  }
  return `offered ${[...mine].join(', ') || 'nothing'}; ${[...to].map(([w, t]) => `${w}: ${t.sent} asked, ${t.back} answered (${[...t.state].join(', ')})`).join('; ') || 'no address tried'}`;
}

/**
 * What to tell someone whose voices got no answer, or '' (Dave, 31 Dec: the S24's Chrome lacked Android's permission to reach devices on its own network; the
 * page never made it ask). told: the paths tried, in the words of pathsTried; ua: the browser's own description.
 */
export function blockedHint(told, ua) {
  if (!/Android/.test(ua) || !/offered [^;]*\/udp/.test(told) || /[1-9]\d* answered/.test(told)) return '';
  const app = /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /EdgA/.test(ua) ? 'Edge' : /Firefox/.test(ua) ? 'Firefox' : 'Chrome';
  return `No voices? If you are on the same Wi-Fi as this world's server, ${app} may need permission to reach it: Android Settings, Apps, ${app}, Permissions, Nearby devices, Allow. Then reload this page.`;
}

export class Voices {
  /** onState(text): how it goes; onLost(): the connection ended and did not come back. */
  constructor({ onState, onLost } = {}) { this.cb = { onState, onLost }; this.playing = new Map(); this.taken = new Set(); this.gains = {}; }

  async open(token, stream) {
    const LK = await library();
    if (this.closed) return;
    this.LK = LK;
    // (singlePeerConnection, its default, failed for 7 of 16 people coming in together: publishing while others arrive, 2.26.3)
    const room = this.room = new LK.Room({ singlePeerConnection: false, adaptiveStream: false, dynacast: false, stopLocalTrackOnUnpublish: false, disconnectOnPageLeave: true });
    room.on(LK.RoomEvent.TrackSubscribed, (track, pub, who) => this.#play(who.identity, track));
    room.on(LK.RoomEvent.TrackUnsubscribed, (track, pub, who) => this.#stop(who.identity));
    room.on(LK.RoomEvent.ParticipantDisconnected, (who) => this.#stop(who.identity));
    room.on(LK.RoomEvent.Reconnecting, () => this.cb.onState?.('connecting again'));
    room.on(LK.RoomEvent.Reconnected, () => this.#say());
    room.on(LK.RoomEvent.Disconnected, () => { if (!this.closed) { this.close(); if (this.opened) this.cb.onLost?.(); } });
    this.ctx = new AudioContext();
    this.wake = () => { if (this.ctx.state === 'suspended') this.ctx.resume(); };
    this.ctx.onstatechange = () => this.#say();
    for (const e of ['pointerdown', 'keydown']) window.addEventListener(e, this.wake);
    let late; const watch = this.#watch(room);
    try {
      await Promise.race([
        room.connect(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/voices`, token, { autoSubscribe: false, maxRetries: 1 }),
        new Promise((_, rej) => { late = setTimeout(() => rej(new Error('no answer in 12 s')), 12000); })]);
    } catch (e) { this.close(); throw e; } finally { clearTimeout(late); clearInterval(watch); }
    if (this.closed) return;
    this.opened = true;
    await this.setMic(stream);
    this.#say();
  }
  /** Each half second while it connects: how far it has got, in this.trace (the library closes its connections before it says it failed). */
  #watch(room) {
    this.trace = { at: 'no answer from the media server' };
    room.on(this.LK.RoomEvent.SignalConnected, () => { this.trace.at = 'the media server answered'; });
    return setInterval(async () => {
      const m = room.engine?.pcManager; if (!m) return;
      for (const k of ['publisher', 'subscriber']) try { const s = await m[k]?.getStats(); if (s?.size) this.trace[k] = pathsTried(s); } catch { /* closed meanwhile */ }
    }, 500);
  }
  /** The trace in words, for the report. */
  get traced() { const t = this.trace; return t ? [t.at, ...['subscriber', 'publisher'].filter((k) => t[k]).map((k) => `${k} ${t[k]}`)].join('; ') : 'not begun'; }
  #say() {
    if (this.opened && !this.closed) this.cb.onState?.(this.ctx.state === 'suspended' ? 'click the page to hear the others' : `connected${this.mic ? '' : ' (listening only)'}`);
  }

  /** My microphone (the page's own stream, which stays the page's), or null: listening only. */
  async setMic(stream) {
    const track = stream?.getAudioTracks()[0] || null, me = this.room?.localParticipant;
    if (!me || !this.opened || track === this.mic) return;
    const old = this.mic; this.mic = track;
    if (old) await me.unpublishTrack(old, false);
    if (track && this.mic === track) await me.publishTrack(track, { source: this.LK.Track.Source.Microphone, name: 'voice', audioPreset: this.LK.AudioPresets.speech, dtx: true, red: true, forceStereo: false });
    this.#say();
  }

  /** How loud each other person is to me, { id: [left, right] }, and who is speaking (a Set of ids, as strings). */
  setGains(gains, speaking = new Set()) {
    if (!this.opened || this.closed) return;
    this.gains = gains;
    this.taken = choose(gains, speaking, this.taken);
    for (const [id, who] of this.room.remoteParticipants)
      for (const pub of who.trackPublications.values()) {
        const want = this.taken.has(id) && pub.source === this.LK.Track.Source.Microphone;
        if (pub.isDesired !== want) pub.setSubscribed(want);
      }
    for (const [id, p] of this.playing) this.#level(p, gains[id] || [0, 0]);
  }
  #level(p, [l, r]) { const t = this.ctx.currentTime; p.l.gain.setTargetAtTime(l, t, 0.06); p.r.gain.setTargetAtTime(r, t, 0.06); }

  #play(id, track) {
    this.#stop(id);
    if (track.kind !== 'audio') return;
    const c = this.ctx, stream = new MediaStream([track.mediaStreamTrack]);
    // (Chrome gives Web Audio a far voice only while an element has it too, silent)
    const el = Object.assign(new Audio(), { muted: true, srcObject: stream }); el.play().catch(() => {});
    const src = c.createMediaStreamSource(stream), both = c.createChannelMerger(2);
    const side = (n) => { const g = new GainNode(c, { gain: 0, channelCount: 1, channelCountMode: 'explicit' }); src.connect(g).connect(both, 0, n); return g; };
    const p = { el, src, both, l: side(0), r: side(1) };
    both.connect(c.destination); this.playing.set(id, p);
    this.#level(p, this.gains[id] || [0, 0]);
  }
  #stop(id) {
    const p = this.playing.get(id); if (!p) return;
    this.playing.delete(id); p.both.disconnect(); p.src.disconnect(); p.el.srcObject = null;
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    for (const id of [...this.playing.keys()]) this.#stop(id);
    if (this.wake) for (const e of ['pointerdown', 'keydown']) window.removeEventListener(e, this.wake);
    this.room?.disconnect(false).catch(() => {});
    if (this.ctx && this.ctx.state !== 'closed') { this.ctx.onstatechange = null; this.ctx.close(); }
  }
}
