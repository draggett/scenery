/**
 * Eyes that seem alive (Dave, 30 Dec: "Yes, start", the eyes of notes/richer-faces.md): for whoever has no camera, or whose eyes it doesn't see clearly.
 * Eyes are never still: they rest a third of a second to a second or two, then jump, in a twentieth of a second. Looking at someone they go between the
 * two eyes and the mouth; whoever talks looks away more than whoever listens; the eyes reach something new before the head does, and stay on it
 * while the head comes round. Blinks come at the ends of phrases, with large jumps, and oftener while talking (about 22 a minute against 14).
 */
const DEG = Math.PI / 180;
export const MOST = { yaw: 0.35, up: 0.22, down: 0.3 };   // rad: as far as the face's bones turn the eyes (js/pose-tools.js expression); further up only the whites show
const SPEED = 7;                                           // rad/s, a jump
const TALK = 0.06, PHRASE = 0.7, PAUSE = 0.18;             // the mouth this far open is talking; s of it that make a phrase; s of quiet that end one
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), smooth = (u) => u * u * (3 - 2 * u);

export class LiveEyes {
  constructor(random = Math.random) {
    this.r = random; this.t = 0; this.yaw = this.pitch = 0; this.aim = [0, 0]; this.away = false; this.until = 0;
    this.blinks = []; this.last = -1; this.next = 0.5 + 4 * random(); this.heard = -9; this.since = null; this.talking = false; this.jumps = 0;
  }
  #in(a, b) { return a + (b - a) * this.r(); }
  #blinkSoon(wait) { if (this.t - this.last < 0.7 || this.blinks.some((b) => b.at > this.t)) return; this.#blink(this.t + wait); }
  #blink(at) {
    const B = { at, down: this.#in(0.07, 0.09), shut: this.#in(0.015, 0.04), up: this.#in(0.14, 0.2), deep: this.r() < 0.12 ? this.#in(0.6, 0.8) : 1 }; this.blinks.push(B); this.last = at;
    if (this.r() < 0.08) { const b = { ...B, at: at + 0.36 }; this.blinks.push(b); this.last = b.at; }
    this.next = this.last + 0.6 - (Math.log(1 - 0.999 * this.r()) + Math.log(1 - 0.999 * this.r())) * (this.talking ? 1.1 : 1.85);
  }
  /** Where the eyes rest next. at: 'face', 'thing' or null (nothing in particular). */
  #jump(at, calm) {
    const was = this.aim, side = () => (this.r() < 0.5 ? -1 : 1); let y, p, s;
    if (at && !calm && !this.away && this.r() < (at === 'thing' ? 0.05 : this.talking ? 0.3 : 0.09)) {      // away from them for a moment
      const u = this.r(); this.away = true; y = side() * this.#in(6, 14); p = u < 0.25 ? this.#in(3, 8) : u < 0.65 ? -this.#in(4, 11) : this.#in(-2, 2); s = this.talking ? this.#in(0.5, 1.7) : this.#in(0.3, 0.9);
    } else {
      this.away = false;
      if (at === 'face') { const k = this.r(); [y, p] = k < 0.37 ? [1.2, 0] : k < 0.74 ? [-1.2, 0] : [0, -2.6]; y += this.#in(-0.4, 0.4); p += this.#in(-0.4, 0.4); s = this.#in(0.25, this.talking ? 1 : 1.5); }
      else if (at) { y = this.#in(-4, 4); p = this.#in(-2.5, 2.5); s = this.#in(0.3, 1.3); }
      else { const a = Math.min(13, -4.5 * Math.log(1 - 0.999 * this.r())); y = side() * a; p = side() * a * 0.4 - 1; s = 0.4 + 2.2 * this.r() ** 2; }
    }
    this.aim = [y * DEG, p * DEG]; this.until = this.t + s; this.jumps++;
    if (Math.hypot(this.aim[0] - was[0], this.aim[1] - was[1]) > 9 * DEG && this.r() < 0.35) this.#blinkSoon(0);
  }
  /**
   * On by dt seconds. open: how far the mouth is open (0-1); at: what is looked at ('face', 'thing', null); base: [yaw, pitch] from straight ahead
   * in the head to it, rad (+ the avatar's own left, + up); calm: not looking away. -> this, with yaw, pitch and blink (0 open, 1 shut).
   */
  step(dt, { open = 0, at = null, base = [0, 0], calm = false } = {}) {
    dt = clamp(dt, 0, 0.25); this.t += dt; const t = this.t;
    if (open > TALK) { if (!this.talking) { this.talking = true; this.since = t; } this.heard = t; }
    else if (this.talking && t - this.heard > PAUSE) { this.talking = false; if (this.heard - this.since > PHRASE && this.r() < 0.6) this.#blinkSoon(this.#in(0, 0.12)); }
    if (at !== this.at) { this.at = at; this.until = Math.min(this.until, t + (at ? 0 : 0.3)); this.away = !!at; }     // (something new: to it at once)
    if (t >= this.until) this.#jump(at, calm);
    if (t >= this.next && (!this.talking || t - this.next > 0.9)) this.#blinkSoon(0);     // (due in the middle of a phrase: at its end, if that is not long)
    if (t >= this.next + 1.5) this.next = t;
    const y = clamp(base[0] + this.aim[0], -MOST.yaw, MOST.yaw) - this.yaw, p = clamp(base[1] + this.aim[1], -MOST.down, MOST.up) - this.pitch, d = Math.hypot(y, p), k = d > SPEED * dt ? (SPEED * dt) / d : 1;
    this.yaw += y * k; this.pitch += p * k;
    this.blink = 0; this.blinks = this.blinks.filter((b) => t < b.at + b.down + b.shut + b.up);
    for (const b of this.blinks) { const u = t - b.at; if (u > 0) this.blink = Math.max(this.blink, b.deep * (u < b.down ? smooth(u / b.down) : u < b.down + b.shut ? 1 : 1 - smooth((u - b.down - b.shut) / b.up))); }
    return this;
  }
  /** The face's own values for it (MediaPipe's names), as a camera would give them; the lids follow the eyes down. */
  value(n) {
    switch (n) {
      case 'eyeBlinkLeft': case 'eyeBlinkRight': return 1 - (1 - this.blink) * (1 - 0.35 * Math.max(0, -this.pitch) / 0.3);
      case 'eyeLookOutLeft': case 'eyeLookInRight': return Math.max(0, this.yaw) / 0.35;
      case 'eyeLookInLeft': case 'eyeLookOutRight': return Math.max(0, -this.yaw) / 0.35;
      case 'eyeLookUpLeft': case 'eyeLookUpRight': return Math.max(0, this.pitch) / 0.3;
      case 'eyeLookDownLeft': case 'eyeLookDownRight': return Math.max(0, -this.pitch) / 0.3;
      default: return 0;
    }
  }
}
