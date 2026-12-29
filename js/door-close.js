// Doors that close behind whoever goes through them (Dave, 23 Dec: "By default, doors should close behind you after you pass though, but only if no
// one else is following behind you"; "If a door is already open on approaching it, then leave it open by default. In other words, only close the door
// behind you if you had just opened it"). Each page closes the doors its own person opened and went through; the others see it as any door shut by
// hand. A door found open stays open, as does one opened and not gone through.

import { invert } from './mat4.js';

const CLEAR = 1.15;       // (m past the door's line before it closes: out of its leaf's way)
const NEAR = 4.5;         // (m: someone this near, coming toward the door from where I came, follows me)
const COMING = 0.25, STILL = 2500;   // (m/s toward the door that count as coming; ms after which someone who has stopped no longer is)
const JUST = 60000;       // (ms from opening it to going through: a walk to a place opens the doors on its way as it sets out)
const STOREY = 1.2, WAIT = 60000;    // (m between two floors at least; ms before a door that has not come free is left as it is)

/** Where a point is about a door: { s: across its line (m, either sign), u: along it from the middle, dy }. */
export function about(d, p) {
  const b = d.closedBox, m = (d.Minv ??= invert(d.M)), x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], z = m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14];
  const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2, thinX = b.max[0] - b.min[0] < b.max[2] - b.min[2];
  return { s: thinX ? x - cx : z - cz, u: thinX ? z - cz : x - cx, dy: y - b.min[1] };
}

export class DoorCloser {
  constructor() { this.was = null; this.through = new Map(); this.seen = new Map(); this.mine = new Map(); }
  /** I have just opened this door (however: by hand, or on the way somewhere). */
  opened(d, now) { this.mine.set(d, now); }
  reset() { this.was = null; this.mine.clear(); this.through.clear(); this.seen.clear(); }
  /**
   * Each frame. doors: the list; me: where I stand (world), or null when not walking about; eye: where I look from; others: [{ key, p }] everyone else;
   * now: ms. Returns the doors that are to close now (they are set shut).
   */
  update(doors, me, eye, others, now) {
    if (!me) { this.reset(); return []; }
    for (const [d, t] of this.mine) if (!d.open || (now - t > JUST && !this.through.has(d))) this.mine.delete(d);
    const last = this.was; this.was = [...me];
    // (a jump, to a named place say, goes through no door)
    if (last && Math.hypot(me[0] - last[0], me[2] - last[2]) < 1) for (const d of doors) {
      if (!d.open || !this.mine.has(d)) continue; const a = about(d, last), b = about(d, me);
      if (Math.abs(b.dy) > STOREY || Math.abs(b.s) > 1 || a.s === 0 || Math.sign(a.s) === Math.sign(b.s)) continue;
      if (Math.abs(b.u) < d.width / 2 + 0.25) this.through.set(d, { side: Math.sign(b.s) || -Math.sign(a.s), t: now });
    }
    const shut = [];
    for (const [d, T] of this.through) {
      if (!d.open || now - T.t > WAIT) { this.through.delete(d); this.mine.delete(d); continue; }
      const m = about(d, me), e = eye ? about(d, eye) : m;
      if (Math.abs(m.dy) < STOREY && Math.abs(m.u) < 2 && (m.s * T.side < CLEAR || e.s * T.side < 0.1)) continue;   // (still in its way, or seen from behind me)
      if (this.#held(d, T, others, now)) continue;
      d.open = false; this.through.delete(d); this.mine.delete(d); shut.push(d);
    }
    if (!this.through.size) this.seen.clear();
    return shut;
  }
  /** Is someone in the door's way, or following through it? */
  #held(d, T, others, now) {
    let held = false; const known = this.seen.get(d) ?? this.seen.set(d, new Map()).get(d);
    for (const { key, p } of others) {
      const q = about(d, p), far = Math.hypot(q.s, q.u); if (Math.abs(q.dy) > STOREY || far > NEAR) { known.delete(key); continue; }
      const k = known.get(key);
      if (!k) known.set(key, { far, t: now, came: q.s * T.side < 0 && far < 2.5 ? now : -Infinity });   // (just seen, close behind: given a moment to show)
      else if (now - k.t >= 200) { if ((k.far - far) / ((now - k.t) / 1000) > COMING) k.came = now; k.far = far; k.t = now; }
      if (Math.abs(q.s) < CLEAR - 0.15 && Math.abs(q.u) < d.width / 2 + 0.3) { held = true; continue; }
      if (q.s * T.side < 0 && now - known.get(key).came < STILL) held = true;
    }
    return held;
  }
}
