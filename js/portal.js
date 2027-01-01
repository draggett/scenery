// The way between worlds (Dave, 31 Dec: "a generic portal in the area where the lobby lands you, and ... buttons to select your destination before you step
// through"): an old arch (js/portal-arch.js) in every world that names a place for one, scene.json world.portal: { at: [x, z], yaw (degrees), out: 1 | -1 (the
// side of its front, towards where people come in: from there it leads away, and there one comes out (Dave, 1 Jan: "you should come out from its front side not its rear");
// from behind it is only an arch), look: [x, z] (what one sees first, before its front: the entrance) }. Near it, or on a tap, it asks where to, with a picture of each world; the one chosen shows in its opening, under ripples, as if a few
// metres behind it; walking through goes there. Only the chosen world's still picture is had, never the world itself (notes/portals-plan.md).

import { places } from './arrive.js';
import { archProps, archWalls, outline, OPENING, REACH } from './portal-arch.js';

const WAKE = 2, NEAR = 4.2, FAR = 25, GROW = 1.1;                      // m off at which it wakes again; m the card shows within; m a tap reaches; s the picture takes to clear

const N = 25;                                              // the opening's outline in points, and a fan about its middle
const WGSL = `
struct U { vp: mat4x4f, model: mat4x4f, eye: vec4f, k: vec4f, pts: array<vec4f, ${N}> };
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var t: texture_2d<f32>;
@group(0) @binding(2) var s: sampler;
struct O { @builtin(position) p: vec4f, @location(0) q: vec2f };
@vertex fn vs(@builtin(vertex_index) i: u32) -> O {
  let c = vec2f(0.0, 1.35); let f = i / 3u; let n = (f + 1u) % ${N}u;
  let q = select(select(u.pts[n].xy, u.pts[f].xy, i % 3u == 1u), c, i % 3u == 0u);
  return O(u.vp * u.model * vec4f(q, 0.0, 1.0), q);
}
@fragment fn fs(i: O) -> @location(0) vec4f {
  let r = length(i.q - vec2f(0.0, 1.35)); let time = u.k.x; let open = u.k.y; let pic = u.k.z;
  let wave = sin(r * 13.0 - time * 3.1) * 0.6 + sin(r * 7.0 - time * 1.9 + i.q.x * 2.0) * 0.4;
  let edge = open * 1.9; let ring = exp(-pow((r - edge) * 7.0, 2.0)) * step(open, 0.999);
  // the place as if on a great picture some metres behind the arch, so that it shifts as one moves
  let d = vec3f(i.q, 0.0) - u.eye.xyz; let b = i.q + d.xy / max(abs(d.z), 0.05) * 2.6;
  let push = (i.q - vec2f(0.0, 1.35)) / max(r, 0.05) * wave * (0.05 + 0.25 * (1.0 - open));
  let side = select(-1.0, 1.0, u.eye.z > 0.0);
  let at = vec2f(0.5 + side * (b.x + push.x) / 8.8, 0.55 - (b.y + push.y - 1.6) / 6.6);
  let uv = clamp(1.0 - abs(1.0 - abs(at)), vec2f(0.004), vec2f(0.996));   // (beyond its edges, seen from close by: turned back on itself)
  let img = textureSampleLevel(t, s, uv, 0.0).rgb; let sheen = vec3f(0.62, 0.82, 1.0);
  let show = pic * smoothstep(edge + 0.06, edge - 0.06, r);
  let glow = clamp(ring * 0.9 * pic + 0.05 * max(wave, 0.0) * show, 0.0, 1.0);
  let faint = (1.0 - show) * u.k.w * (0.05 + 0.07 * max(wave, 0.0));      // (nothing chosen yet, somebody near: a breath of light)
  let a = max(max(show, glow), faint);
  return vec4f(mix(mix(img, sheen, glow), sheen, select(0.0, 1.0, show < 0.01)), a);
}`;

/** What shows in the opening: drawn after the sky, over what is behind the arch (js/mesh-gpu.js extras, drawLast). */
class Film {
  constructor(r) {
    this.r = r; const d = r.device; this.module = d.createShaderModule({ code: WGSL });
    this.layout = d.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: {} }, { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: {} }, { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: {} }] });
    this.sampler = d.createSampler({ minFilter: 'linear', magFilter: 'linear' }); this.data = new Float32Array(40 + 4 * N); this.buf = d.createBuffer({ size: this.data.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const o = outline(11, 0.04); for (let i = 0; i < N; i++) this.data.set(o[i], 40 + 4 * i);
    this.pipes = new Map(); this.open = this.pic = this.near = 0; this.empty = d.createTexture({ size: [1, 1], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING }); this.put(this.empty); (r.extras ||= []).push(this);
  }
  put(tex) { if (this.tex && this.tex !== this.empty) this.tex.destroy(); this.tex = tex; this.group = this.r.device.createBindGroup({ layout: this.layout, entries: [{ binding: 0, resource: { buffer: this.buf } }, { binding: 1, resource: tex.createView() }, { binding: 2, resource: this.sampler }] }); }
  picture(b) { const t = this.r.device.createTexture({ size: [b.width, b.height], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT }); this.r.device.queue.copyExternalImageToTexture({ source: b }, { texture: t }, [b.width, b.height]); this.put(t); }
  get on() { return !!this.model && (this.pic > 0 || this.near > 0.01); }
  prepare(vp, eye) {
    if (!this.on) return; const D = this.data; this.behind = Math.sin(this.yaw) * (eye[0] - this.at[0]) + Math.cos(this.yaw) * (eye[2] - this.at[2]) < 0 === this.out > 0; const [x, y, z] = [eye[0] - this.at[0], eye[1] - this.at[1], eye[2] - this.at[2]], c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    D.set(vp); for (let i = 0; i < 4; i++) D[i * 4 + 2] = 0.5 * (D[i * 4 + 2] + D[i * 4 + 3]);   // (depth 0 to 1)
    D.set(this.model, 16); D.set([c * x - s * z, y, s * x + c * z, 0, (performance.now() / 1000) % 1000, this.open, this.pic, this.near], 32); this.r.device.queue.writeBuffer(this.buf, 0, D);
  }
  compute() {}
  draw() {}
  drawLast(pass) {
    if (!this.on || this.behind || this.asleep) return; const n = this.r.samples, d = this.r.device; let p = this.pipes.get(n);
    const over = { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' };
    if (!p) this.pipes.set(n, p = d.createRenderPipeline({ layout: d.createPipelineLayout({ bindGroupLayouts: [this.layout] }), vertex: { module: this.module, entryPoint: 'vs' },
      fragment: { module: this.module, entryPoint: 'fs', targets: [{ format: this.r.format, blend: { color: over, alpha: over } }] }, primitive: { topology: 'triangle-list' }, depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'less' }, multisample: { count: n } }));
    pass.setPipeline(p); pass.setBindGroup(0, this.group); pass.draw(3 * N);
  }
}

export class Portal {
  /** page: { renderer, worlds() -> [{ name, title, sample }] (where one can go), pos(), walkTo(p, then), face(p), go(name) }. */
  constructor(page) { this.page = page; this.to = null; this.meant = 0; }

  /** The world shown now has one (spec: its world.portal) or not. Its things to draw. */
  async set(spec, scene) {
    this.close(); this.spec = null; this.scene = scene; this.to = null; if (this.film) { this.film.model = null; this.film.pic = this.film.near = 0; } if (!spec) return [];
    this.at = [spec.at[0], spec.y || 0, spec.at[1]]; this.yaw = ((spec.yaw || 0) * Math.PI) / 180; this.out = spec.out === -1 ? -1 : 1; this.was = null;
    const props = await archProps(this.at, this.yaw); this.walls = archWalls(this.at, this.yaw); this.film ??= new Film(this.page.renderer);
    Object.assign(this.film, { at: this.at, yaw: this.yaw, out: this.out, model: props[0].matrix }); this.spec = spec; return props;
  }
  /** A place in the world as the arch has it, and back. */
  local(p) { const x = p[0] - this.at[0], z = p[2] - this.at[2], c = Math.cos(this.yaw), s = Math.sin(this.yaw); return [c * x - s * z, p[1] - this.at[1], s * x + c * z]; }
  world(x, z) { const c = Math.cos(this.yaw), s = Math.sin(this.yaw); return [this.at[0] + c * x + s * z, this.at[1], this.at[2] - s * x + c * z]; }
  /** Where one comes out, before its front, and which way one faces. */
  arrival() { return this.spec && { pos: this.world(0, 1.5 * this.out), yaw: this.spec.look ? Math.atan2(this.spec.look[0] - this.at[0], this.spec.look[1] - this.at[2]) : this.yaw + (this.out > 0 ? 0 : Math.PI) }; }

  /** The places for those who come out of it (ok(x, z): one can stand there): a little way off, the doorway left clear for the next (js/arrive.js). */
  outside(ok) { return places(this.world(0, 2.7 * this.out), (x, z) => { const q = this.local([x, 0, z]), d = q[2] * this.out; return d > 1.8 && d < 5 && Math.abs(q[0]) < 2.6 && ok(x, z); }); }
  /** Far enough from it for people coming in by the lobby: neither in its stones and doorway nor asked at once where to go (Dave, 31 Dec: "they must avoid the location of the portal"). */
  clearOf(x, z) { if (!this.spec) return true; const q = this.local([x, 0, z]); return Math.hypot(q[0], q[2]) > NEAR + 0.3; }
  /** How squarely I face its front: 1 straight at it, 0 side on, below 0 with my back to it (or coming through from behind). */
  facing() { return -this.out * Math.cos(this.page.yaw() - this.yaw); }
  /** Each frame; able: I am walking about (not in the lobby, nor on my way through). */
  update(now, dt, able) {
    const F = this.film; if (!this.spec) return;
    const q = this.local(this.page.pos()), far = Math.hypot(q[0], q[2]), front = q[2] * this.out, near = able && far < NEAR && front > -0.2 && Math.abs(q[1]) < 2;
    F.near += ((near ? 1 : 0) - F.near) * Math.min(1, dt * 2); if (this.to && F.pic) F.open = Math.min(1, F.open + dt / GROW);
    // in by the front, through the opening (Dave, 31 Dec: "It should work from one side but not the other"): away, or, with nowhere chosen, no further than the question
    const w = able && this.was && this.local(this.was);
    const across = w && Math.abs(q[0]) < OPENING.half && Math.abs(q[2] - w[2]) < 1;
    if (across && w[2] * this.out <= 0 && front > 0 && performance.now() > this.meant) this.asleep = true;          // (back through it; meant: on the way round to go in, after Step through or Go back)
    if (across && w[2] * this.out > 0 && front <= 0 && !this.asleep && (this.to || this.facing() > 0)) {   // (backing through with nowhere chosen: only an arch)
      if (this.to) { this.was = null; this.#card(false); this.page.go(this.to.name); return; }
      this.page.stay(this.was); this.hushed = this.arriving = false; this.#card(true); return;
    }
    this.was = able ? this.page.pos().slice() : null;
    if (!near && far > NEAR + 1) this.hushed = false;
    // asleep once one has come out of it or back through it, until one is a little way before it and turns to it (Dave, 31 Dec: "only trigger when you turn around to face the front of the arch again and have walked a minimum distance from it, say 2m")
    if (this.asleep && able && front > 0 && far >= WAKE) {
      const p = this.page.pos(), a = this.page.yaw() - Math.atan2(this.at[0] - p[0], this.at[2] - p[2]);
      if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.6) { this.asleep = this.hushed = false; F.open = 0; }
    }
    if (this.arriving && !this.asleep && near && this.facing() > 0.3) this.arriving = false;      // (its own card takes over from the word on where one is, once near enough to show)
    F.asleep = this.asleep;
    // the card only before its front and facing it (Dave, 1 Jan: "They shouldn't show unless the avatar is facing the front side"); once there, until one is side on
    this.#card(near && front > 0 && this.facing() > (this.key ? 0 : 0.3) && !this.hushed && !this.arriving && !this.asleep);
  }
  /** A tap: { t, act } if on the arch before `behind` (m), else null. */
  pick(eye, dir, behind) {
    if (!this.spec) return null; const e = this.local(eye), c = Math.cos(this.yaw), s = Math.sin(this.yaw), d = [c * dir[0] - s * dir[2], dir[1], s * dir[0] + c * dir[2]]; if (Math.abs(d[2]) < 1e-3) return null;
    const t = -e[2] / d[2], x = e[0] + d[0] * t, y = e[1] + d[1] * t; if (t < 0.1 || t > FAR || t > behind + 0.6 && Math.abs(x) > OPENING.half) return null;
    const inside = Math.abs(x) < OPENING.half && y > 0 && y < OPENING.top; if (inside ? t > behind : !(x > REACH.left && x < REACH.right && y > 0 && y < (x > 1.75 ? 1 : x < -2.1 ? 1.6 : 3.5))) return null;
    if (inside && (this.asleep || e[2] * this.out < 0)) return null;                                        // (from behind one sees through it, and may walk through)
    if (inside && !this.to && t < 2.2) return null;                                      // (up close and nothing chosen: the ground beyond is what is meant)
    return { t, act: () => (inside && this.to ? this.through() : this.ask()) };
  }
  /** Up to it, and its card. */
  ask() {
    this.asleep = false; this.hushed = false; this.arriving = false; const q = this.local(this.page.pos());
    if (Math.hypot(q[0], q[2]) > NEAR - 1 || q[2] * this.out < 0.3) { const b = this.before(); this.page.walkTo(b.pos, () => this.page.face(this.at)); } else if (this.to) { this.to = null; this.film.pic = 0; this.key = null; }
  }
  /** On through it, by its front, to the world chosen. */
  through() { this.asleep = false; this.meant = performance.now() + 20000; const q = this.local(this.page.pos()), d = q[2] * this.out, on = () => this.page.walkTo(this.world(0, -1.4 * this.out)); if (Math.abs(q[0]) > 0.5 || d > 3 || d < 0.3) this.page.walkTo(this.world(0, 1.3 * this.out), on); else on(); }
  /** Where to stand before it. */
  before() { const pos = this.world(0, 3 * this.out); return { pos, yaw: Math.atan2(this.at[0] - pos[0], this.at[2] - pos[2]) }; }
  picture(name) { return `scenes/${name}/portal.jpg`; }
  async choose(w) {
    const F = this.film; this.to = w; F.pic = 0; F.open = 0; this.key = null;
    try { const r = await fetch(this.picture(w.name)); if (!r.ok) throw new Error(`HTTP ${r.status}`); const b = await createImageBitmap(await r.blob()); if (this.to === w) F.picture(b); b.close(); } catch (e) { console.warn(`the picture of ${w.name}`, e); }
    if (this.to === w) { F.pic = 1; F.open = 0; }
  }

  /** Come out of it into this world: a word on where one is, for a while. back: { name, title } or null. */
  arrived(title, back, clothes) {
    if (back) this.choose(back);                                                           // (it leads back where one came from: turn round, 2 m off or more, and walk in)
    this.arriving = this.asleep = true; this.key = null; const el = this.#el(); this.#fill(el, `You have come to ${title}`, [['Change my clothes', clothes], ...(back ? [[`Go back to ${back.title}`, () => { this.arriving = false; (this.to?.name === back.name ? Promise.resolve() : this.choose(back)).then(() => this.through()); }]] : [])], () => { this.arriving = false; this.hushed = true; });
    el.classList.add('on'); clearTimeout(this.timer); this.timer = setTimeout(() => { if (this.arriving) { this.arriving = false; this.hushed = this.asleep; } }, 14000);
  }
  close() { this.arriving = this.hushed = this.asleep = false; this.meant = 0; this.key = null; clearTimeout(this.timer); this.card?.classList.remove('on'); }

  // ---- the card
  #card(on) {
    if (this.arriving) return; if (!on) { if (this.key !== '') { this.card?.classList.remove('on'); this.key = ''; } return; }
    const list = this.page.worlds().filter((w) => w.name !== this.scene), key = `${this.to?.name}|${list.map((w) => w.name)}`; if (key === this.key) return; this.key = key;
    const el = this.#el(), shut = () => { this.hushed = true; };
    if (this.to) this.#fill(el, `Through the arch: ${this.to.title}`, [['Step through', () => this.through(), true], ['Somewhere else', () => this.ask()]], shut);
    else this.#fill(el, 'Where does the arch lead?', list.map((w) => [w.title, () => this.choose(w), false, w]), shut);
    el.classList.add('on');
  }
  #fill(el, text, buttons, shut) {
    el.querySelector('.t').textContent = text; const b = el.querySelector('.b'); b.innerHTML = ''; el.querySelector('.x').onclick = shut;
    for (const [label, run, main, w] of buttons) {
      const x = document.createElement('button'); x.type = 'button'; if (main) x.className = 'main';
      if (w) { x.className = 'w'; const i = new Image(); i.src = this.picture(w.name); i.alt = ''; x.append(i, Object.assign(document.createElement('span'), { textContent: label })); if (w.sample) x.append(Object.assign(document.createElement('small'), { textContent: 'a sample to copy' })); } else x.textContent = label;
      x.onclick = run; b.append(x);
    }
  }
  #el() {
    if (this.card) return this.card;
    const st = document.createElement('style'), el = document.createElement('div'); el.id = 'portal-card'; el.setAttribute('role', 'group'); el.setAttribute('aria-label', 'The arch to other worlds');
    st.textContent = `#portal-card { position: fixed; left: 50%; bottom: calc(24px + env(safe-area-inset-bottom, 0px)); transform: translateX(-50%); z-index: 31; display: none; width: max-content; max-width: min(620px, 92vw); padding: 12px 14px 14px; border-radius: 14px;
        background: rgba(15,20,30,.9); border: 1px solid rgba(255,255,255,.16); color: #f1f5f9; font: 15px system-ui, sans-serif; box-shadow: 0 8px 24px rgba(0,0,0,.45); box-sizing: border-box; }
      #portal-card.on { display: block; } #portal-card .t { margin: 0 34px 10px 2px; } #portal-card .b { display: flex; flex-wrap: wrap; gap: 10px; }
      #portal-card button { width: auto; margin: 0; padding: 10px 14px; border: 1px solid rgba(255,255,255,.18); border-radius: 10px; background: #263244; color: #f1f5f9; font: inherit; cursor: pointer; }
      #portal-card button.main { background: #2563eb; border-color: transparent; } #portal-card button:focus-visible { outline: 3px solid #7dd3fc; outline-offset: 2px; }
      #portal-card button.x { position: absolute; right: 6px; top: 4px; padding: 6px 10px; border: 0; background: none; color: #94a3b8; }
      #portal-card button.w { display: flex; flex-direction: column; gap: 4px; padding: 6px 6px 8px; width: clamp(120px, 38vw, 170px); text-align: left; } #portal-card button.w:hover { border-color: #7dd3fc; }
      #portal-card .w img { width: 100%; aspect-ratio: 4 / 3; object-fit: cover; border-radius: 6px; background: #111827; } #portal-card .w span { padding: 0 4px; } #portal-card .w small { padding: 0 4px; color: #94a3b8; font-size: 12px; }
      @media (max-width: 760px) { #portal-card { bottom: calc(84px + env(safe-area-inset-bottom, 0px)); } }
      @media (max-height: 500px) { #portal-card .w img { aspect-ratio: 5 / 2; } }`;
    el.innerHTML = '<div class="t" role="status"></div><div class="b"></div><button class="x" type="button" aria-label="Close">✕</button>'; for (const ev of ['pointerdown', 'pointerup', 'click']) el.addEventListener(ev, (e) => e.stopPropagation());
    document.head.append(st); document.body.append(el); return (this.card = el);
  }
}
