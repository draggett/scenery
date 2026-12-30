// Orbit and walk camera for scenes (PLAN.md S0). No framework.
//   Orbit: drag to rotate, wheel / pinch to zoom, shift-drag, right-drag or two fingers to pan.
//   Walk:  a pinch (touch screen or laptop touchpad) zooms the lens in, down to a quarter of its angle.
//   Walk:  WASD / arrows to move (shift: faster), drag to look; eye at eyeHeight above the floor
//          (y = 0), kept inside the scene bounds.
// view() returns { view, proj (GL clip conventions), eye, fovY } for the renderers.

import { lookAt, perspective } from './mat4.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

export class CameraController {
  constructor(canvas, opts = {}) {
    this.canvas = canvas;
    this.fovY = opts.fovY ?? (55 * Math.PI) / 180;
    this.baseFov = this.fovY;          // walking, a pinch narrows the view from this (a zoom lens)
    this.near = opts.near ?? 0.05;
    this.far = opts.far ?? 200;
    this.mode = 'orbit';
    this.target = [0, 1, 0]; this.distance = 6; this.yaw = 0.6; this.pitch = 0.5;   // orbit
    this.pos = [0, 0, 3]; this.lookYaw = Math.PI; this.lookPitch = 0;                // walk (yaw 0 looks along +z)
    this.eyeHeight = 1.6;
    this.bounds = null;                // [[x0,y0,z0],[x1,y1,z1]], walk is kept inside (with a margin)
    this.nav = null;                   // js/nav.js: walls, stairs and floors for the walker
    this.eyeY = null;                  // smoothed eye height (stairs, falls)
    this.keys = new Set();
    this.onChange = () => {};
    this.outside = null;               // js/views.js Outside: walking, but seen from beside or above
    this.#bind();
  }

  setOrbit({ target, distance, yaw, pitch }) {
    if (target) this.target = [...target];
    if (distance !== undefined) this.distance = distance;
    if (yaw !== undefined) this.yaw = yaw;
    if (pitch !== undefined) this.pitch = pitch;
  }

  /** Walk from a point on the floor, facing yaw (0 = +z, as the avatars face). */
  setWalk(position, yaw, eyeHeight = this.eyeHeight) {
    this.pos = [position[0], position[1] ?? 0, position[2]];
    if (this.nav) this.pos[1] = this.nav.support(this.pos[0], this.pos[2], this.pos[1] + 0.3);
    this.lookYaw = yaw; this.lookPitch = -0.05; this.eyeHeight = eyeHeight;
    this.eyeY = this.pos[1] + eyeHeight;
  }

  setMode(mode) {
    if (mode === this.mode) return;
    if (mode === 'orbit') {
      // look at the point the walker was looking at, from where it stood (pulled back)
      const f = this.#walkForward();
      const eye = this.#walkEye();
      this.target = [eye[0] + f[0] * 2, Math.max(0.5, eye[1] + f[1] * 2), eye[2] + f[2] * 2];
      this.yaw = this.lookYaw + Math.PI; this.pitch = 0.35; this.distance = 4;
    }
    this.mode = mode; this.outside = null;
    this.fovY = this.baseFov;
    this.onChange(mode);
  }

  /** Zoom by factor f (> 1 out, < 1 in): orbiting, the distance; walking, the lens's angle. */
  zoom(f) {
    if (!Number.isFinite(f) || f <= 0) return;
    if (this.mode === 'orbit') this.distance = clamp(this.distance * f, 0.3, 80);
    else if (this.outside) this.outside.zoom(f);
    else this.fovY = clamp(this.fovY * f, this.baseFov * 0.25, this.baseFov);
  }

  /** The lens opened, on a tall narrow screen, until these points are in sight side to side (null: back to its own), over about half a second; each frame. */
  fitAcross(points, dt) {
    let t = 0;
    if (points) { const { eye, look } = this.ownEye(), f = look.map((q, i) => (q - eye[i]) / 2), c = Math.cos(this.lookYaw), s = Math.sin(this.lookYaw);
      for (const p of points) { const d = p.map((q, i) => q - eye[i]), deep = d[0] * f[0] + d[1] * f[1] + d[2] * f[2]; if (deep > 0.1) t = Math.max(t, (1.04 * Math.abs(d[0] * c - d[2] * s)) / deep); } }
    const was = this.across ?? 0; this.across = Math.abs(t - was) < 1e-3 ? t : was + (t - was) * Math.min(1, dt * 6);
  }
  /** How much wider than its own the lens is for that, at this shape of screen: a factor. */
  #opened(aspect) { return this.across ? Math.max(1, Math.min(1.75, (2 * Math.atan(this.across / aspect)) / this.baseFov)) : 1; }

  #walkForward() {
    const cp = Math.cos(this.lookPitch);
    return [Math.sin(this.lookYaw) * cp, Math.sin(this.lookPitch), Math.cos(this.lookYaw) * cp];
  }
  #walkEye() { return [this.pos[0], this.eyeY ?? this.pos[1] + this.eyeHeight, this.pos[2]]; }

  /** My avatar's own eyes, walking, and a point 2 m ahead of them, wherever the picture is taken from. */
  ownEye() { const eye = this.#walkEye(), f = this.#walkForward(); return { eye, look: [eye[0] + f[0] * 2, eye[1] + f[1] * 2, eye[2] + f[2] * 2] }; }
  /** Where the picture is taken from, walking, between flights: my eyes, or the view outside me. */
  nowEye() { const o = this.outside; return o ? { eye: [...o.eye], look: [...o.target] } : this.ownEye(); }

  orbitEye() {
    const cp = Math.cos(this.pitch);
    return [this.target[0] + this.distance * Math.sin(this.yaw) * cp,
      this.target[1] + this.distance * Math.sin(this.pitch),
      this.target[2] + this.distance * Math.cos(this.yaw) * cp];
  }

  /**
   * A flight (Dave: a film-style opening): eye and look-at each follow a cubic Bézier through four
   * points, eased in and out over `duration` seconds; any key, click, drag or wheel skips to the end.
   * onDone() is called once, at the end or on a skip.
   */
  fly({ eye, look, duration = 9, onDone }) {
    this.flight = { eye, look, duration, t: 0, onDone };
  }
  /**
   * A held view (an activity's view from above a chess board): the camera flies to eye looking at target and stays there,
   * walking paused, until release(); clicks still reach the page (they don't skip it, as they do a flight).
   */
  hold(eye, target, duration = 0.9) {
    if (this.mode !== 'walk') return false;
    const { eye: e0, look: l0 } = this.nowEye();
    const mid = (a, b, t) => a.map((v, k) => v + (b[k] - v) * t);
    this.held = { eye: [...eye], target: [...target] };
    this.fly({ eye: [e0, mid(e0, eye, 0.4), mid(e0, eye, 0.8), eye], look: [l0, mid(l0, target, 0.5), mid(l0, target, 0.9), target], duration });
    this.flight.showMe = true; this.flight.held = true;
    return true;
  }
  release(duration = 0.7) {
    const h = this.held; if (!h) return;
    this.held = null;
    if (this.flight?.held) this.flight = null;
    const { eye: e0, look: l0 } = this.nowEye();
    const mid = (a, b, t) => a.map((v, k) => v + (b[k] - v) * t);
    this.fly({ eye: [h.eye, mid(h.eye, e0, 0.2), mid(h.eye, e0, 0.6), e0], look: [h.target, mid(h.target, l0, 0.1), mid(h.target, l0, 0.5), l0], duration });
    this.flight.showMe = true;
  }
  /** Taken somewhere else: my own eyes at once, no flight back from the held view. */
  letGo() { if (!this.held) return; this.held = null; if (this.flight?.held) this.flight = null; }
  endFlight() {
    const f = this.flight; if (!f) return;
    this.flight = null; f.onDone?.();
  }
  #flightView() {
    const f = this.flight, u = Math.min(1, f.t / f.duration), e = u * u * (3 - 2 * u);   // smoothstep
    const bez = (P) => [0, 1, 2].map((k) => { const a = 1 - e; return a * a * a * P[0][k] + 3 * a * a * e * P[1][k] + 3 * a * e * e * P[2][k] + e * e * e * P[3][k]; });
    return { eye: bez(f.eye), target: bez(f.look) };
  }

  update(dt) {
    if (this.flight) {
      this.flight.t += dt;
      if (this.flight.t >= this.flight.duration) this.endFlight();
      return;
    }
    if (this.held) return;
    if (this.mode === 'orbit') { this.#fly(dt); return; }
    const targetEye = this.pos[1] + this.eyeHeight;
    this.eyeY = this.eyeY === null ? targetEye : this.eyeY + (targetEye - this.eyeY) * Math.min(1, dt * 12);
    const k = this.keys;
    let fwd = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    let side = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    const turn = (k.has('ArrowLeft') ? 1 : 0) - (k.has('ArrowRight') ? 1 : 0);
    this.lookYaw += turn * 1.8 * dt;
    if (!fwd && !side) return;
    const speed = (k.has('ShiftLeft') || k.has('ShiftRight') ? 3.0 : 1.4) * dt / Math.hypot(fwd, side);
    const s = Math.sin(this.lookYaw), c = Math.cos(this.lookYaw);
    let dx = (s * fwd - c * side) * speed, dz = (c * fwd + s * side) * speed;
    // on a path and heading roughly along it: follow it, and turn with it (outdoors only)
    if (this.nav && !side && this.pos[1] < 0.1) {
      const l = Math.hypot(dx, dz), t = this.nav.pathAssist(this.pos[0], this.pos[2], dx / l, dz / l);
      if (t) {
        dx = t[0] * l; dz = t[1] * l;
        if (fwd > 0 && !turn) {
          let d = Math.atan2(t[0], t[1]) - this.lookYaw; d = Math.atan2(Math.sin(d), Math.cos(d));
          this.lookYaw += d * Math.min(1, dt * 2.5);
        }
      }
    }
    // on a spiral stair: round it, up or down, the view turning with it
    if (this.nav && !side && this.pos[1] > 0.1) {
      const l = Math.hypot(dx, dz), t = this.nav.stairAssist(this.pos[0], this.pos[2], this.pos[1], dx / l, dz / l);
      if (t) {
        dx = t[0] * l; dz = t[1] * l;
        if (fwd > 0 && !turn) {
          let d = Math.atan2(t[0], t[1]) - this.lookYaw; d = Math.atan2(Math.sin(d), Math.cos(d));
          this.lookYaw += d * Math.min(1, dt * 4);
        }
      }
    }
    if (this.nav) this.pos = this.nav.move(this.pos, dx, dz);
    else { this.pos[0] += dx; this.pos[2] += dz; }
    if (this.bounds) {
      const m = 0.25, [lo, hi] = this.bounds;
      this.pos[0] = clamp(this.pos[0], lo[0] + m, hi[0] - m);
      this.pos[2] = clamp(this.pos[2], lo[2] + m, hi[2] - m);
    }
  }

  /** Walk forward direction (yaw only), for things like opening the door ahead. */
  get walkYaw() { return this.lookYaw; }

  view() {
    const w = this.canvas.width, h = this.canvas.height;
    let eye, target, fovY = this.fovY;
    if (this.flight) {
      ({ eye, target } = this.#flightView());
    } else if (this.held) {
      ({ eye, target } = this.held);
    } else if (this.mode === 'walk' && this.outside) {
      ({ eye, target } = this.outside); fovY = this.outside.fovY;
    } else if (this.mode === 'walk') {
      eye = this.#walkEye(); const f = this.#walkForward(); fovY *= this.#opened(w / Math.max(1, h));
      target = [eye[0] + f[0], eye[1] + f[1], eye[2] + f[2]];
    } else {
      eye = this.orbitEye(); target = this.target;
    }
    return { view: lookAt(eye, target), proj: perspective(fovY, w / Math.max(1, h), this.near, this.far), eye, fovY };
  }

  #bind() {
    const cv = this.canvas;
    const pointers = new Map();
    let last = null, pinch = null;
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    const skip = () => { if (this.flight && !this.flight.held) { this.skippedAt = performance.now(); this.endFlight(); return true; } return false; };
    window.addEventListener('keydown', () => skip(), true);
    cv.addEventListener('wheel', () => skip(), { capture: true, passive: true });
    cv.addEventListener('pointerdown', (e) => {
      if (skip()) { last = null; return; }
      cv.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      last = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey };
      pinch = null;
    });
    cv.addEventListener('pointerup', (e) => { pointers.delete(e.pointerId); last = null; pinch = null; });
    cv.addEventListener('pointercancel', (e) => { pointers.delete(e.pointerId); last = null; pinch = null; });
    cv.addEventListener('pointermove', (e) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {                         // pinch zoom + two-finger pan
        const [a, b] = [...pointers.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y), mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        if (pinch) {
          this.zoom(pinch.d / d);
          if (this.mode === 'orbit') this.#pan(mx - pinch.mx, my - pinch.my);
        }
        pinch = { d, mx, my };
        return;
      }
      if (!last) return;
      const dx = e.clientX - last.x, dy = e.clientY - last.y;
      last.x = e.clientX; last.y = e.clientY;
      if (this.mode === 'walk' && this.outside) {
        this.outside.drag(dx, this.outside.above);      // (the camera goes round me; the arrow keys turn me)
      } else if (this.mode === 'walk') {
        // drag the view as in a panorama viewer: drag left, turn right
        const z = this.fovY / this.baseFov;            // (zoomed in, slower)
        this.lookYaw += dx * 0.004 * z; this.lookPitch = clamp(this.lookPitch + dy * 0.004 * z, -1.3, 1.3);
      } else if (last.pan) {
        this.#pan(dx, dy);
      } else {
        this.yaw -= dx * 0.006; this.pitch = clamp(this.pitch + dy * 0.006, -1.45, 1.55);
      }
    });
    cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      // a pinch on a laptop's touchpad comes as a wheel with ctrl held (Chrome, Firefox, Edge)
      if (e.ctrlKey) { this.zoom(Math.exp(e.deltaY * 0.01)); return; }
      if (this.mode === 'orbit') this.distance = clamp(this.distance * Math.exp(e.deltaY * 0.0015), 0.3, 80);
      else if (this.outside) this.outside.zoom(Math.exp(e.deltaY * 0.0015));
      else this.lookPitch = clamp(this.lookPitch - e.deltaY * 0.002, -1.3, 1.3);
    }, { passive: false });
    // ... and in Safari as gesture events, with the pinch's scale so far
    let gScale = 1;
    cv.addEventListener('gesturestart', (e) => { e.preventDefault(); gScale = e.scale || 1; });
    cv.addEventListener('gesturechange', (e) => { e.preventDefault(); const sc = e.scale || 1; this.zoom(gScale / sc); gScale = sc; });
    cv.addEventListener('gestureend', (e) => e.preventDefault());
    const isField = (t) => t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName));
    window.addEventListener('keydown', (e) => {
      if (isField(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (/^(Key[WASD]|Arrow|Shift)/.test(e.code)) { this.keys.add(e.code); e.preventDefault(); if (!e.repeat && !/^Shift/.test(e.code)) this.moveKeyAt = performance.now(); }   // (moveKeyAt: when a walking key was last pressed)
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());
  }

  /** Orbit view: W A S D / arrows move the view over the ground like a drone (shift: faster). */
  #fly(dt) {
    const k = this.keys;
    const fwd = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const side = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    if (!fwd && !side) return;
    const speed = Math.max(2, this.distance * 0.35) * (k.has('ShiftLeft') || k.has('ShiftRight') ? 2.5 : 1) * dt;
    // "forward" is away from the camera across the ground; right is the screen's right
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw), rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    this.target[0] += (fx * fwd + rx * side) * speed;
    this.target[2] += (fz * fwd + rz * side) * speed;
  }

  #pan(dx, dy) {
    const s = this.distance * 2 * Math.tan(this.fovY / 2) / Math.max(1, this.canvas.clientHeight);
    const cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    // screen right = (cos yaw, 0, -sin yaw); screen up ≈ world up for panning
    this.target[0] -= cy * dx * s; this.target[2] += sy * dx * s;
    this.target[1] += dy * s;
  }
}
