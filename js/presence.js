// Networked presence (PLAN.md S3, first pass): a WebSocket to the dev server's relay (py/serve.py,
// /ws). Each browser says who it is (name, avatar body) and then sends its walker's state about 15
// times a second: feet position, facing, speed. Everyone else's state arrives the same way; js code
// in the page turns each peer into an avatar that stands or walks. No audio yet (WebRTC later).
//
// The shared world (Dave, 5 Dec; docs/shared-scene.md, py/serve.py): the welcome brings my role ("admin" or
// "guest"), the server's time and the world (per scene: doors, and the figures' settings), and changes to
// them arrive as they happen (onWorld). serverNow(): the server's clock here (ms), from pings: the offset
// from the ping with the shortest round trip, so within a few tens of ms.

import { blockedHint, pathsTried, Voices } from './live-voices.js';

export class Presence {
  constructor({ onJoin, onLeave, onLooks, onState, onStatus, onAudio, onChat, onWorld, onScreen, onVoicesHint }) {
    this.cb = { onJoin, onLeave, onLooks, onState, onStatus, onAudio, onChat, onWorld, onScreen, onVoicesHint };
    this.ws = null; this.id = null; this.lastSent = 0;
    this.role = null; this.offset = null; this.bestRtt = Infinity; this.pinger = null;
  }

  /** The server's clock (ms since 1970, as Date.now() there), or this machine's until the first ping is back. */
  serverNow() { return performance.now() + (this.offset ?? Date.now() - performance.now()); }
  get isAdmin() { return this.role === 'admin'; }

  get connected() { return this.ws?.readyState === WebSocket.OPEN; }
  get joinedAs() { return `joined as ${this.name} (#${this.id})${this.role ? `, ${this.role === 'admin' ? (this.signedIn ? 'admin (signed in)' : 'admin') : 'guest'}` : ''}`; }

  /** extra: more of me for the others, e.g. { skin: [r, g, b] } (my skin colour, linear); extra.scene: the world I am in, whose people I meet. */
  join(name, body, extra = {}) {
    this.leave();
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
    const ws = this.ws = new WebSocket(url); this.askedAt = performance.now();
    this.cb.onStatus?.('connecting…');
    ws.onopen = () => { ws.send(JSON.stringify({ type: 'hello', name, body, ...extra })); };
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      this.lastHeard = performance.now();   // (a socket gone quiet, e.g. on a phone after sleep: rejoin)
      if (m.type === 'rtc-answer') { this.pc?.setRemoteDescription({ type: 'answer', sdp: m.sdp }).catch((e) => this.cb.onAudio?.(`audio: ${e.message}`)); return; }
      if (m.type === 'voices') { this.#openVoices(m.token); return; }
      if (m.type === 'rtc-unavailable') { this.cb.onAudio?.(m.why ? `audio unavailable: ${m.why}` : 'audio: not on this server'); this.#closeAudio(); return; }
      if (m.type === 'full') { this.full = m.most || true; return; }          // (no room: the connection ends, and is tried again)
      if (m.type === 'pong') {
        const now = performance.now(), rtt = now - m.c;
        // (the shortest round trip gives the best estimate; an old one ages so a drifting clock is followed)
        if (rtt >= 0 && rtt <= this.bestRtt) { this.bestRtt = rtt; this.offset = m.t - (m.c + rtt / 2); }
        this.bestRtt *= 1.02;
        return;
      }
      if (m.type === 'door' || m.type === 'figures' || m.type === 'figures-refused' || m.type === 'act' || m.type === 'act-refused' || m.type === 'cards' || m.type === 'cards-refused') { this.cb.onWorld?.(m); return; }
      if (m.type === 'screen') { this.cb.onScreen?.(m); return; }                        // (a screen shared on a room's display: js/wall-screen.js)
      if (m.type === 'looks') { this.cb.onLooks?.(m.id, m.hello); return; }                 // (someone changed how they look)
      if (m.type === 'looks-ok') { this.name = m.name; this.cb.onStatus?.(this.joinedAs); return; }
      if (m.type === 'welcome') {
        this.full = null; this.id = m.id; this.name = m.name || name;   // (a name already in use here gets a number: "Ann 2")
        this.role = m.role || 'admin'; this.signedIn = !!m.signedIn;   // (signedIn: as admin on the page, py/serve.py /login)
        if (this.offset === null && m.time) this.offset = m.time - performance.now();   // (rough, until the pings)
        this.#startPings();
        this.cb.onWorld?.({ type: 'welcome', role: this.role, world: m.world || {} });
        this.cb.onStatus?.(this.joinedAs);
        if (this.wantAudio) this.#openAudio();
        for (const p of m.peers) { this.cb.onJoin?.(p.id, p.hello); if (p.state) this.cb.onState?.(p.id, p.state); }
      } else if (m.type === 'join') this.cb.onJoin?.(m.id, m.hello);
      else if (m.type === 'leave') this.cb.onLeave?.(m.id);
      else if (m.type === 'state') this.cb.onState?.(m.id, m);
      else if (m.type === 'chat' || m.type === 'chat-refused' || m.type === 'chat-history') this.cb.onChat?.(m);   // (mine come back too, as the receipt)
    };
    ws.onclose = () => { if (this.ws === ws) { this.ws = null; this.id = null; this.name = null; this.#stopPings(); this.cb.onStatus?.(this.full ? `the meeting is full${this.full > 1 ? ` (${this.full} people)` : ''}: trying again until there is room` : 'not connected'); } };
    ws.onerror = () => this.cb.onStatus?.('could not connect (is py/serve.py running?)');
  }

  /** A try to join that has come to nothing: no answer for 12 s, or no welcome for 60 (a hello with photos may take a while to send), or a link that
   *  never finishes closing. The browser may say nothing of it for minutes (Dave, 30 Dec: after the server was started again, no one there and no chat). */
  stuck(now = performance.now()) { return !!this.ws && this.id === null && now - this.askedAt > (this.connected ? 60000 : 12000) || (!!this.ws && this.id !== null && this.ws.readyState > 1); }

  leave() { this.#closeAudio(); this.#stopPings(); if (this.ws) { const ws = this.ws; this.ws = null; ws.close(); this.id = null; } }

  /** Pings for the clock: five quickly, then every 20 s. */
  #startPings() {
    this.#stopPings();
    let k = 0;
    const ping = () => {
      if (this.connected) this.ws.send(JSON.stringify({ type: 'ping', c: performance.now() }));
      this.pinger = setTimeout(ping, ++k < 5 ? 400 : 20000);
    };
    ping();
  }
  #stopPings() { clearTimeout(this.pinger); this.pinger = null; }

  /** A change of how I look (back from the avatar settings): the same as the hello's, staying in the meeting. */
  sendLooks(name, body, extra = {}) {
    if (!this.connected || this.id === null) return false;
    this.ws.send(JSON.stringify({ type: 'looks', name, body, ...extra }));
    return true;
  }

  /** About the wall display of the room I am in (js/wall-screen.js). */
  sendScreen(m) { if (this.connected && this.id !== null) this.ws.send(JSON.stringify({ type: 'screen', ...m })); }

  /** A door opened or shut, for everyone in this scene. */
  sendDoor(scene, id, open) {
    if (!this.connected || this.id === null) return false;
    this.ws.send(JSON.stringify({ type: 'door', scene, id, open }));
    return true;
  }
  /** An activity's shared state (js/activities.js): key set to val (null removes it); lease: mine while I am here;
   * check: { if, ref } (if: the stamp of the value it was judged on, refused by the server if it has changed since; ref:
   * a number given back with the answer). */
  sendAct(scene, act, key, val, lease = false, check = null) {
    if (!this.connected || this.id === null) return false;
    this.ws.send(JSON.stringify({ type: 'act', scene, act, key, val, ...(lease ? { lease: true } : {}), ...(check || {}) }));
    return true;
  }
  /** Something asked of the dealer (py/cards.py; js/activities.js ctx.cards): what: { op, … }; ref: a number given back with the answer. */
  sendCards(scene, act, what, ref) {
    if (!this.connected || this.id === null) return false;
    this.ws.send(JSON.stringify({ type: 'cards', scene, act, do: what, ref }));
    return true;
  }
  /** A change to the figures (admins only): { walkers?, groups?: { id: {n} | null }, dance? }, null removing a part. */
  sendFigures(scene, figures) {
    if (!this.connected || this.id === null) return false;
    this.ws.send(JSON.stringify({ type: 'figures', scene, figures }));
    return true;
  }

  /**
   * Meeting audio (PLAN.md stage A): a WebRTC link to the server, which mixes everyone else's voice
   * for us (py/audio_hub.py). stream: the microphone (sent), or null to listen only. The mix plays
   * through an <audio> element (so the browser's echo cancellation knows what is playing).
   */
  setAudio(stream) {
    this.wantAudio = true; this.micStream = stream;
    if (this.voices && !this.voices.closed) { this.voices.setMic(stream).catch((e) => this.cb.onAudio?.(`audio: ${e.message}`)); return; }
    if (this.connected && this.id !== null) this.#openAudio();
  }
  /** Voices by the media server (byLiveKit) when the server has one; else, or if it fails, the mixer. */
  #openAudio() {
    this.#closeAudio();
    if (this.byLiveKit) { this.ws.send(JSON.stringify({ type: 'voices' })); this.cb.onAudio?.('voices (LiveKit): connecting'); }
    else this.#openMix();
  }
  async #openVoices(token) {
    if (!this.byLiveKit) return;
    this.#closeAudio();
    this.onlyMix = false; const say = (t) => this.cb.onAudio?.(`voices (LiveKit): ${t}`);
    const mixer = (why) => { this.#openMix(`LiveKit: ${why}; by the mixer instead, where those on LiveKit are not heard: `); };
    // (tried again before the mixer, for a minute once it has worked: the others are still there, and would not be heard on it)
    const again = (v, why) => {
      if ((this.voicesTries = (this.voicesTries || 0) + 1) > (this.voicesWorked ? 12 : 3)) { this.voices = null; return mixer(why); }
      say('lost, trying again');
      setTimeout(() => { if (this.voices === v && this.connected && this.id !== null) this.#openAudio(); }, this.voicesWorked ? 5000 : 1500);
    };
    const v = this.voices = new Voices({ onState: say, onLost: () => { if (this.voices === v) again(v, 'lost'); } });
    // (a server without LiveKit, as on one's own machine: everyone is on the mixer there, so nothing is amiss)
    if (!token && !this.voicesWorked) { v.close(); this.voices = null; this.onlyMix = true; return this.#openMix(); }
    if (!token) { v.close(); return again(v, 'not on this server'); }
    try { await v.open(token, this.micStream); if (this.voices === v) { this.voicesWorked = true; this.voicesTries = 0; await v.setMic(this.micStream); } }
    catch (e) { console.warn('voices', e); this.voicesTold = [...(this.voicesTold || []).slice(-2), `LiveKit: ${e.message} [${v.traced}]`]; if (v.trace?.at === 'the media server answered') this.#blocked(v.traced); if (this.voices === v) again(v, e.message); }
  }
  /** Nothing answered: what the visitor could do about it, if there is a likely cause (js/live-voices.js blockedHint). */
  #blocked(told) { const h = blockedHint(told, navigator.userAgent); if (h) this.cb.onVoicesHint?.(h); }
  /** How the voices went, in words, for a report (js/live-voices.js pathsTried): no addresses. */
  get voicesReport() { return [...(this.voicesTold || []), this.voices?.opened ? `LiveKit: connected [${this.voices.traced}]` : '', this.mixTold || ''].filter(Boolean).join('\n'); }
  /** Is there anything to hear the others by (so that loudness is worth working out)? */
  get hears() { return !!(this.pc || this.voices); }

  async #openMix(note = '') {
    this.#closeAudio();
    const pc = this.pc = new RTCPeerConnection();
    const track = this.micStream?.getAudioTracks()[0];
    if (track) pc.addTrack(track, this.micStream); else pc.addTransceiver('audio', { direction: 'recvonly' });
    pc.ontrack = (e) => {
      this.audioEl ??= Object.assign(document.createElement('audio'), { autoplay: true });
      this.audioEl.srcObject = e.streams[0] || new MediaStream([e.track]);
      this.audioEl.play().catch(() => this.cb.onAudio?.('audio: click the page to hear the others'));
    };
    const told = async () => { try { const s = pc.connectionState; this.mixTold = `mixer: ${s} [${pathsTried(await pc.getStats())}]`; if (s === 'failed') this.#blocked(this.mixTold); } catch { /* closed */ } };
    pc.onconnectionstatechange = () => { told(); this.cb.onAudio?.(`${note}audio ${pc.connectionState}${track ? '' : ' (listening only)'}`); };
    // the mix comes back in stereo (each voice from where they are: step A2): ask for it
    const offer = await pc.createOffer(), pt = offer.sdp.match(/a=rtpmap:(\d+) opus\/48000/i)?.[1];
    if (pt) offer.sdp = offer.sdp.replace(new RegExp(`(a=fmtp:${pt} [^\r\n]*)`), (l) => (/stereo=1/.test(l) ? l : `${l};stereo=1`));
    await pc.setLocalDescription(offer);
    // all candidates in the offer (no trickling): wait for gathering, at most 2 s
    await new Promise((res) => { if (pc.iceGatheringState === 'complete') return res(); const t = setTimeout(res, 2000); pc.onicegatheringstatechange = () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); res(); } }; });
    if (this.pc !== pc || !this.connected) return;
    this.ws.send(JSON.stringify({ type: 'rtc-offer', sdp: pc.localDescription.sdp }));
  }
  #closeAudio() { if (this.voices) { this.voices.close(); this.voices = null; } if (this.pc) { this.pc.close(); this.pc = null; } }

  /** Meeting audio: how loud each other person is to me, { id: [left, right] } (py/audio_hub.py, step A2). */
  sendGains(g) {
    if (!this.connected || this.id === null || !this.pc) return;
    this.ws.send(JSON.stringify({ type: 'gains', g }));
  }

  /** A chat message: to, peer ids or 'all'; group, { name, members: [names] } when it is to a named group. */
  chat(to, text, group = null) {
    if (!this.connected || this.id === null) return false;
    this.ws.send(JSON.stringify({ type: 'chat', to, text, ...(group ? { group } : {}) }));
    return true;
  }

  /** state: { p: [x, y, z] feet, yaw, v: speed m/s }; sent at most 15 times a second. */
  send(state, now) {
    if (!this.connected || this.id === null || now - this.lastSent < 66) return;
    // f: the live face (js/face-drive.js packFace; fx: packMore, vs: packSaid), when the camera is on; k: speaking; w: waving
    // [to whom (peer id), which wave, 1 if waving back]
    // (standing or sitting still, twice a second is enough: the others see no difference, and the server has much less to pass on)
    const text = JSON.stringify({ type: 'state', p: state.p.map((x) => +x.toFixed(3)), yaw: +state.yaw.toFixed(3), v: +state.v.toFixed(2), ...(state.f ? { f: state.f } : {}), ...(state.f && state.fx ? { fx: state.fx } : {}), ...(state.f && state.vs ? { vs: state.vs } : {}), ...(state.s ? { s: state.s } : {}), ...(state.k ? { k: 1 } : {}), ...(state.w ? { w: state.w } : {}), ...(state.g ? { g: state.g } : {}) });
    if (text === this.lastText && now - this.lastSent < 500) return;
    this.lastSent = now; this.lastText = text; this.ws.send(text);
  }
  /** What the server keeps apart of how someone looks (their hello's `more`): face shape, shared photos; null if gone. */
  static async looks(more) { const r = await fetch(`/looks/${more}`); return r.ok ? r.json() : null; }
}
