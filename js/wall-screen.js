// A screen shared on a room's wall display (Dave, 27 Dec: "the meeting room has a wall mounted display at one end of the room. The aim is to
// allow participants to share their screens"; "we only need to share the screen with other participants in the meeting room"). A tap on the
// display brings the camera up to it, with a card below: share, or stop sharing. The browser's own chooser shows the screens, windows and tabs:
// a page may not list them itself. The server (py/screens.py) says who shares, and gives a pass to the picture to those in the room alone; the
// picture goes by LiveKit (js/live-voices.js has its library), whichever way voices do.
//
// A display: furniture { type: "screen", share: true } in site.json; js/site.js lists them as model.screens.

import { library } from './live-voices.js';

const BACK = 'View the room';
const RATE = 66;                 // the picture is copied to the wall at most so often (ms)
export const canShare = () => !!navigator.mediaDevices?.getDisplayMedia;

/** The part of a display w by h that a picture of this shape fills, whole: [half width, half height]. */
export function fitted(half, W, H) {
  const [a, b] = half; if (!W || !H) return [a, b];
  return W * b > H * a ? [a, a * H / W] : [b * W / H, b];
}

/** Where the camera goes to look at the display: all of it in sight, square on, with room under it for the card. */
export function closeUp(s, fovY, aspect, zoom = 1) {
  const t = Math.tan(fovY / 2), d = Math.max(s.half[0] / (0.95 * t * aspect), s.half[1] / (0.74 * t)) * Math.max(0.6, Math.min(1.6, zoom)), low = 0.16 * t * d;
  const at = [s.c[0], s.c[1] - low, s.c[2]];
  return { eye: at.map((v, i) => v + s.n[i] * d), target: at, fovY };
}

/** What the card says, and its buttons. st: { by, mine, busy, why, watching, scroll: 'ask' | 'on' | null (js: the shared tab scrolled from here) }. */
export function words(st, able) {
  const n = st.watching, others = n === 1 ? '1 other person here sees it' : n > 1 ? `${n} other people here see it` : 'nobody else is in the room yet';
  if (st.busy) return { text: 'Choose what to share…', buttons: [] };
  if (st.mine) return { text: st.why ? `Only you see this: ${st.why}` : `You are sharing your screen: ${others}`, hint: st.scroll === 'on' ? 'The mouse wheel over the picture scrolls your tab' : '', buttons: [...(st.scroll === 'ask' ? ['Scroll it from here'] : []), 'Stop sharing'] };
  const text = st.why || (st.by ? `${st.by.name} is sharing` : 'Nothing is being shared');
  return able ? { text, buttons: [st.by ? 'Share mine instead' : 'Share'] } : { text: `${text}. This browser can’t share a screen`, buttons: [] };
}

const WGSL = `
struct V { vp: mat4x4f, a: vec4f, b: vec4f, c: vec4f, d: vec4f };
@group(0) @binding(0) var<uniform> u: V;
@group(0) @binding(1) var t: texture_2d<f32>;
@group(0) @binding(2) var s: sampler;
struct O { @builtin(position) p: vec4f, @location(0) uv: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> O {
  var k = array<vec2f, 6>(vec2f(0, 1), vec2f(1, 1), vec2f(1, 0), vec2f(0, 1), vec2f(1, 0), vec2f(0, 0))[i];
  let w = mix(mix(u.a, u.b, k.x), mix(u.d, u.c, k.x), 1 - k.y);
  return O(u.vp * vec4f(w.xyz, 1), k);
}
@fragment fn fs(i: O) -> @location(0) vec4f { return vec4f(textureSample(t, s, i.uv).rgb, 1); }`;

/** The picture on the wall: drawn with the renderer's other extras (js/mesh-gpu.js), as it is, no light of the room's on it. */
class Picture {
  constructor(r) {
    this.r = r; const d = r.device; this.module = d.createShaderModule({ code: WGSL });
    this.layout = d.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX, buffer: {} }, { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: {} }, { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: {} }] });
    this.sampler = d.createSampler({ minFilter: 'linear', magFilter: 'linear', mipmapFilter: 'linear', maxAnisotropy: 8 });
    this.buf = d.createBuffer({ size: 128, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.pipes = new Map(); this.corners = new Float32Array(16); (r.extras ||= []).push(this);
  }
  put(source, W, H) {
    const was = this.pic; this.pic = this.r.livePicture(source, W, H, was);
    if (this.pic !== was) this.group = this.r.device.createBindGroup({ layout: this.layout, entries: [{ binding: 0, resource: { buffer: this.buf } }, { binding: 1, resource: this.pic.tex.createView() }, { binding: 2, resource: this.sampler }] });
  }
  place(s, [a, b]) { [[-a, -b], [a, -b], [a, b], [-a, b]].forEach(([x, y], k) => this.corners.set([0, 1, 2].map((i) => s.c[i] + s.u[i] * x + s.v[i] * y + s.n[i] * 0.006), 4 * k)); }
  prepare(vp) {
    if (!this.on) return;
    const u = new Float32Array(32); u.set(vp); for (let c = 0; c < 4; c++) u[c * 4 + 2] = 0.5 * (u[c * 4 + 2] + u[c * 4 + 3]);   // (depth 0 to 1)
    u.set(this.corners, 16); this.r.device.queue.writeBuffer(this.buf, 0, u);
  }
  compute() {}
  draw(pass) {
    if (!this.on || !this.group) return;
    const n = this.r.samples; let p = this.pipes.get(n);
    if (!p) this.pipes.set(n, p = this.r.device.createRenderPipeline({ layout: this.r.device.createPipelineLayout({ bindGroupLayouts: [this.layout] }), vertex: { module: this.module, entryPoint: 'vs' },
      fragment: { module: this.module, entryPoint: 'fs', targets: [{ format: this.r.format }] }, primitive: { topology: 'triangle-list' }, depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less' }, multisample: { count: n } }));
    pass.setPipeline(p); pass.setBindGroup(0, this.group); pass.draw(6);
  }
}

export class WallScreens {
  /** page: { send(message), say(text), myId(), back() (the camera to my own eyes again), seen(s, half) (where on the page a part of the display is: { x, y, w, h }) }. */
  constructor(renderer, page) { this.r = renderer; this.page = page; this.st = {}; this.near = null; }

  /** Each frame. s: the display of the room I am in, or null; on: I am in the meeting; close: the camera is up at it. */
  update(now, s, on, close) {
    const id = s && on ? s.id : null;
    if (id !== this.told) {                                          // (into the room, out of it, or joined again)
      if (this.told && on) this.page.send({ do: 'gone', id: this.told });
      this.#end(); this.told = id; if (id) this.page.send({ do: 'here', id });
    }
    this.near = s;
    this.#card(!!(s && close)); this.#wheel(s, close);
    if (!s) { if (this.pic) this.pic.on = false; return; }
    const v = this.video, live = v && v.readyState >= 2 && v.videoWidth;
    if (live) {
      const pic = this.pic ??= new Picture(this.r);
      if (now - (this.copied || 0) >= RATE && v.currentTime !== this.shown) {
        try { pic.put(v, v.videoWidth, v.videoHeight); this.copied = now; this.shown = v.currentTime; pic.place(s, fitted(s.half, v.videoWidth, v.videoHeight)); pic.on = true; this.idle = false; } catch (e) { if (!this.warned) { this.warned = true; console.warn('shared screen', e); } }
      }
    } else if (!this.idle && canShare() && !this.st.by) {
      const pic = this.pic ??= new Picture(this.r), c = document.createElement('canvas'), g = c.getContext('2d'); c.width = 960; c.height = 540;
      g.fillStyle = '#0d0f12'; g.fillRect(0, 0, 960, 540); g.fillStyle = '#64748b'; g.font = '500 34px -apple-system, system-ui, sans-serif'; g.textAlign = 'center'; g.fillText('Tap to share your screen', 480, 282);
      pic.put(c, 960, 540); pic.place(s, fitted(s.half, 960, 540)); pic.on = true; this.idle = true;
    } else if (this.st.by && this.pic && this.idle) { this.pic.on = false; this.idle = false; }
  }
  /** The connection to the server was lost or made anew: what I told it is forgotten there. */
  again() { this.told = null; }

  // ---- from the server
  async heard(m) {
    if (m.id !== this.told) return;
    const by = m.by, mine = !!by && by.id === this.page.myId();
    this.st.watching = m.watching; if (m.why) { this.st.why = m.why; return; }
    if (!mine && this.mine) { this.#stopMine(); if (by) this.page.say(`${by.name} is sharing now: yours has stopped`); }
    if (by && !this.st.by && !mine) this.page.say(`${by.name} is sharing a screen`);
    this.st.by = by; if (mine) this.st.why = null;
    if (!by) return this.#leave();
    if (!m.token) return;
    this.#leave(mine);
    try { await this.#join(m.token, mine); } catch (e) {
      console.warn('shared screen', e); if (this.told !== m.id) return;
      if (mine) { this.page.send({ do: 'stop', id: m.id }); this.#stopMine(); }
      this.st.why = 'the shared screen could not be reached'; this.page.say('The shared screen could not be reached');
    }
  }
  async #join(token, mine) {
    const LK = await library(), room = this.room = new LK.Room({ singlePeerConnection: false, adaptiveStream: false, dynacast: false, stopLocalTrackOnUnpublish: false, disconnectOnPageLeave: true });
    const S = LK.Track.Source;
    room.on(LK.RoomEvent.TrackSubscribed, (track) => {
      if (this.room !== room) return;
      if (track.source === S.ScreenShare) this.#show(new MediaStream([track.mediaStreamTrack]));
      else { this.sound = track.attach(); this.sound.volume = 0.8; document.body.append(this.sound); }
    });
    await room.connect(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/voices`, token, { maxRetries: 1 });
    if (this.room !== room) return room.disconnect(false);
    if (!mine || !this.mine) return;
    const [v] = this.mine.getVideoTracks(), [a] = this.mine.getAudioTracks();
    await room.localParticipant.publishTrack(v, { source: S.ScreenShare, name: 'screen', videoCodec: 'vp8', simulcast: false, screenShareEncoding: LK.ScreenSharePresets.h1080fps15.encoding });
    if (a && this.room === room) await room.localParticipant.publishTrack(a, { source: S.ScreenShareAudio, name: 'sound' });
  }
  #show(stream) {
    const v = this.video ??= Object.assign(document.createElement('video'), { muted: true, playsInline: true, autoplay: true });
    v.style.cssText = 'position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:0.01;pointer-events:none;z-index:-1'; document.body.append(v);   // (on the page: Safari stops one that is not)
    v.srcObject = stream; v.play().catch(() => {}); this.shown = -1;
  }
  #leave(keepPicture = false) {
    const r = this.room; this.room = null; r?.disconnect(false).catch(() => {});
    this.sound?.remove(); this.sound = null;
    if (!keepPicture && this.video) { this.video.srcObject = null; this.video.remove(); this.video = null; this.idle = false; if (this.pic) this.pic.on = false; }
  }
  #stopMine() { const s = this.mine; this.mine = null; this.ctl = null; this.st.scroll = null; s?.getTracks().forEach((t) => t.stop()); }
  #end() { this.#stopMine(); this.#leave(); this.st = {}; this.idle = false; if (this.pic) this.pic.on = false; }

  // ---- mine
  async share() {
    const id = this.told; if (!id || this.st.busy) return;
    this.st.busy = true; this.st.why = null;
    let stream = null; const ctl = window.CaptureController ? new CaptureController() : null;
    // (stay here, not off to the tab or window chosen: Chrome's way otherwise)
    for (const how of ['focus-capturing-application', 'no-focus-change']) try { ctl?.setFocusBehavior(how); break; } catch { /* the other name, or neither */ }
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ ...(ctl ? { controller: ctl } : {}),
        video: { width: { max: 1920 }, height: { max: 1080 }, frameRate: { max: 15 } }, audio: true,   // (a tab's sound, if its box is ticked)
        systemAudio: 'exclude', selfBrowserSurface: 'exclude', surfaceSwitching: 'include' });         // (not everyone's voices back to them; not this page inside itself)
    } catch (e) { if (e.name !== 'NotAllowedError' && e.name !== 'AbortError') this.st.why = `it could not be shared (${e.message})`; }
    this.st.busy = false;
    if (!stream) return;
    if (this.told !== id) { stream.getTracks().forEach((t) => t.stop()); return; }           // (I left the room meanwhile)
    this.#leave(); this.mine = stream;
    const v = stream.getVideoTracks()[0]; v.contentHint = 'detail';                             // (text kept sharp)
    v.onended = () => { if (this.mine === stream) this.stop(); };                              // (the browser's own "stop sharing")
    this.#show(stream); this.page.send({ do: 'share', id });
    if (ctl?.forwardWheel && v.getSettings().displaySurface === 'browser') { this.ctl = ctl; this.st.scroll = 'ask'; this.#scroll().catch(() => {}); }   // (at once if they let it before; else by the button)
  }
  /**
   * The shared tab scrolled from here (Dave, 27 Dec: "scroll the shared screen without having to switch to the corresponding window or tab"): the browser sends it the
   * wheel's turns over a glass laid on the picture, place for place. Tabs only, in Chrome and Edge from 136; it asks the person once, at a click.
   */
  async #scroll() {
    const c = this.ctl; if (!c) return;
    this.glass ??= Object.assign(document.createElement('div'), { id: 'screen-glass' });
    this.glass.style.cssText = 'position:fixed;z-index:5;display:none;touch-action:none'; if (!this.glass.isConnected) document.body.append(this.glass);
    await c.forwardWheel(this.glass); if (this.ctl === c) this.st.scroll = 'on';
  }
  #wheel(s, close) {
    const g = this.glass; if (!g) return;
    const on = !!(s && close && this.mine && this.st.scroll === 'on' && this.video?.videoWidth), q = on ? this.page.seen(s, fitted(s.half, this.video.videoWidth, this.video.videoHeight)) : null;
    g.style.display = q ? '' : 'none'; if (q) Object.assign(g.style, { left: `${q.x}px`, top: `${q.y}px`, width: `${q.w}px`, height: `${q.h}px` });
  }
  stop() { if (this.told) this.page.send({ do: 'stop', id: this.told }); this.#stopMine(); this.#leave(); this.st.by = null; this.st.why = null; }

  // ---- the card
  #card(on) {
    if (!on && !this.card) return;
    const el = this.card ??= this.#cardEl(); el.classList.toggle('on', on); if (!on) return;
    const w = words({ ...this.st, mine: !!this.mine }, canShare()), key = JSON.stringify(w); if (key === this.cardKey) return;
    this.cardKey = key; el.querySelector('.t').textContent = w.hint ? `${w.text}. ${w.hint}` : w.text; const b = el.querySelector('.b'); b.innerHTML = '';
    for (const label of [...w.buttons, BACK]) { const x = document.createElement('button'); x.textContent = label; if (label !== w.buttons.at(-1)) x.className = 'quiet'; x.onclick = () => (label === BACK ? this.page.back() : label === 'Scroll it from here' ? this.#scroll().catch((e) => { this.st.scroll = null; this.page.say(`The browser did not allow it: ${e.message}`); }) : label === 'Stop sharing' ? this.stop() : this.share()); b.append(x); }
  }
  #cardEl() {
    const st = document.createElement('style'), el = document.createElement('div'); el.id = 'screen-card'; el.setAttribute('role', 'status');
    st.textContent = `#screen-card { position: fixed; left: 50%; bottom: 84px; transform: translateX(-50%); box-sizing: border-box; width: max-content; max-width: min(620px, calc(100vw - 16px)); z-index: 31; display: none; align-items: center; gap: 8px 14px; flex-wrap: wrap; justify-content: center;
        padding: 10px 14px; border-radius: 10px; background: rgba(15, 23, 42, 0.88); color: #e2e8f0; font: 14px/1.4 -apple-system, system-ui, sans-serif; }
      #screen-card.on { display: flex; } body:has(#screen-card.on) #act-card { display: none !important; }
      body:has(#screen-card.on) :is(.panel, #panel-hide, #panel-show, #selfview, #selfview-show, #room-name) { visibility: hidden !important; }   /* (nothing over the picture) */
      #screen-card .b { display: flex; gap: 8px; } #screen-card button { background: #2563eb; color: #fff; border: 0; border-radius: 6px; padding: 8px 14px; font-size: 14px; white-space: nowrap; cursor: pointer; }
      #screen-card button:hover { background: #3b82f6; } #screen-card button.quiet { background: #334155; }`;
    el.innerHTML = '<span class="t"></span><span class="b"></span>';
    for (const ev of ['pointerdown', 'pointerup', 'click']) el.addEventListener(ev, (e) => e.stopPropagation());
    document.head.append(st); document.body.append(el); return el;
  }
}
