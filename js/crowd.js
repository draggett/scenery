// Who is worth the work (22 Dec; notes/scaling-study.md, section 3): posing a person costs the page about 0.15 ms and a simulated
// robe or gown up to 1.3 ms, each frame, so sixty visitors took 40 to 70 ms, seen or not. Here each person is given what their
// distance and the view call for:
//
//   the nearest dozen in view, to 20 m     as ever: posed every frame, the nearest four skirts simulated
//   the others in view                     posed 30, 20 or 12 times a second by distance (they still move along every frame);
//                                          their skirts hung by rule (js/skirt.js hang), and left alone once they stand still
//   just out of view                       10 times a second, for their shadows
//   out of view, or in a room not seen     not at all, until they are
//
//   someone at a place of their own       (opts.still: the minstrels) posed every frame near by, 30 and 20 times a second from 7 and
//     whose hands are busy                15 m; their clothes hung by rule and left, for they only stand there (26 Dec: two tunics
//                                         as moving cloth had taken 3.6 ms of each frame)
//
// Usage, each frame: crowd.begin(view, now, opts, wide), then for each person
//   const k = crowd.due(h, dt, opts); if (k) av.update(clock, k); crowd.show(h, k, lightsAt)
// h: the renderer's avatar. opts.busy: something their hands do shows (sitting down, a wave); opts.dance: the skirt is the show.

import { sidePlanes, inPlanes } from './mesh-gpu.js';
import { multiply } from './mat4.js';

const FULL = 12, FULL_FAR = 20, SKIRTS = 4, SHEET = 2, KEEP = 1.5;   // (SHEET: a gown as a sheet of cloth takes twice as long as its strands, so the two nearest are worked out, not four; the rest play a stride back, js/skirt.js stride)
// (KEEP: m by which one already in full must be passed)
const LENS = 1.73;                                        // proj[5] at which distances are as they are (60 degrees up and down)
const SETTLE = 1.5;                                       // s for cloth to come to rest before it is left alone

export class Crowd {
  constructor(renderer) { this.r = renderer; this.on = true; this.people = new Set(); this.rankAt = 0; this.stats = { posed: 0, sims: 0, hung: 0, people: 0 }; }

  /** view: cam.view(); opts: what this frame will be drawn with (the rooms not seen: hidden, hiddenAt); wide: another view (a
   *  mirror, the self view) may show those out of this one. */
  begin(view, now, opts = {}, wide = false) {
    this.hid = opts.hidden?.size ? opts.hiddenAt : null;
    this.now = now; this.wide = wide; this.eye = view.eye; this.zoom = LENS / view.proj[5];
    this.planes = sidePlanes(multiply(view.proj, view.view));
    this.last = this.stats; this.stats = { posed: 0, sims: 0, hung: 0, people: 0 };
    if (now - this.rankAt < 250) return;
    this.rankAt = now;
    const L = [...this.people].filter((h) => h.pace.seen); this.people.clear();
    for (const h of L) { h.pace.a = h.pace.d - (h.pace.full ? KEEP : 0); h.pace.b = h.pace.d - (h.pace.sim ? KEEP : 0); }
    L.sort((a, b) => a.pace.a - b.pace.a).forEach((h, i) => { h.pace.full = i < FULL; });
    let room = SKIRTS; L.filter((h) => h.skirt && !h.pace.still).sort((a, b) => a.pace.b - b.pace.b).forEach((h) => { h.pace.sim = room > 0.01; room -= h.skirt.sim?.clear ? SHEET : 1; });
  }

  /** Whether someone cheap to move (a walker played back by the GPU) is where they or their shadow could be seen. */
  near(h) { const [x, y, z] = h.av.pos; return !this.on || !h.pace || ((h.pace.d = Math.hypot(x - this.eye[0], z - this.eye[2])), !this.hid?.(h.av.pos) && inPlanes(this.planes, x, y + 1, z, h.pace.d < 30 ? 7 : 4)) || (this.wide && h.pace.d < 15); }

  /** How long to move this person's pose on by (s), or 0: not this frame. */
  due(h, dt, { busy = false, dance = false, still = false } = {}) {
    const p = (h.pace ??= { acc: 1, full: true, sim: true, fresh: true }), [x, y, z] = h.av.pos, e = this.eye;
    this.people.add(h); this.stats.people++;
    p.acc += dt; p.dance = dance; p.still = still;
    p.d = Math.hypot(x - e[0], y + 1 - e[1], z - e[2]) * this.zoom;
    const by = (m) => inPlanes(this.planes, x, y + 1, z, m), hid = !!this.hid?.(h.av.pos);
    h.av.eyesFar = p.d > 12;                              // (js/eyes.js: too far to tell)
    p.seen = !hid && (by(4) || (this.wide && p.d < 15));
    let every;
    if (!this.on || p.fresh) every = 0;
    else if (hid) return 0;
    else if (!p.seen) { if (!by(7) || p.d > 30) return 0; every = 0.1; }
    else if (still) every = p.d < 7 ? 0 : p.d < 15 ? 1 / 30 : 1 / 20;
    else every = (p.full && p.d < FULL_FAR) || p.d < 3 || (busy && p.d < FULL_FAR) || (dance && p.d < 30) ? 0 : p.d < 15 ? 1 / 30 : p.d < 30 ? 1 / 20 : 1 / 12;
    if (p.acc < every - 0.004) return 0;                  // (the frame nearest to when it is due)
    const k = Math.min(0.25, p.acc); p.acc = every ? Math.random() * 0.004 : 0; p.fresh = false;
    this.stats.posed++;
    return k;
  }

  /** Put them where they are; k: as due gave it. lightsAt(pos): the room's light, if any. */
  show(h, k, lightsAt) {
    const p = h.pace, av = h.av;
    if (!k) {
      if (!p.seen && !p.wasSeen) return;                  // (neither in view now nor when last put anywhere)
      p.wasSeen = p.seen;
      if (p.at && p.at[0] === av.pos[0] && p.at[1] === av.pos[1] && p.at[2] === av.pos[2] && p.at[3] === av.yaw) return;
    } else p.wasSeen = p.seen;
    p.at = [av.pos[0], av.pos[1], av.pos[2], av.yaw];
    if (k || !p.light) p.light = lightsAt?.(av.pos) || { indoor: 0, lights: [0, 0] };
    this.r.updateAvatar(h, p.light.indoor, p.light.lights, k ? this.#cloth(h, k) : 'as it is');
  }

  /** What to do with their skirt this time: 'sim', 'hang' or 'as it is'. */
  #cloth(h, k) {
    const p = h.pace, av = h.av; if (!h.skirt || h.baked) return 'sim';
    if (!this.on || (p.sim && !p.still && p.seen && p.d < FULL_FAR) || (p.dance && p.seen)) { p.doing = null; this.stats.sims++; return 'sim'; }
    if (!p.seen && p.doing !== undefined) return 'as it is';
    if (av.action && h.skirt.sim?.clear) { p.doing = null; this.stats.sims++; return 'sim'; }     // (a gown as a sheet: bending down, a rule cannot hang it; few do it at once)
    // seated, standing or walking: a change, and it is brought to rest anew
    const doing = av.seat ? `seat ${(av.seat.w ?? 1).toFixed(2)}` : av.k > 0.05 || av.action ? 'moving' : 'standing';
    if (doing !== p.doing) { p.doing = doing; p.since = 0; }
    p.since += k;
    if (doing === 'moving' && h.skirt.sim?.clear) { this.stats.hung++; return 'stride'; }
    if (doing === 'moving') { p.hung = (p.hung ?? 1) + k; if (p.hung < 0.075) return 'as it is'; p.hung = 0; this.stats.hung++; return 'hang'; }
    if (p.since > SETTLE) return 'as it is';
    if (av.seat) { this.stats.sims++; return 'sim'; }     // (over the lap and the seat's edge: only the simulation does that)
    this.stats.hung++; return 'hang';
  }
}
