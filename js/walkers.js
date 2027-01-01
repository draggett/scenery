// Walking avatars (Dave, 1 Dec: walking after the seated group). Each walker follows a closed route
// along the park's paths at its clip's own speed (data/clips/walks.json, from py/retarget_walks.py),
// so the feet do not slide; it keeps to the right of the path for its direction of travel, and turns
// smoothly with the path.

import { smooth } from './site.js';

/**
 * A closed route resampled every 0.25 m and rounded all the way round, the closing corner too (Dave:
 * walkers jumped round corners; the west loop's start, where it meets the ring, was a sharp turn
 * taken on the spot): four passes of a ±2 m moving average along the loop.
 */
function roundLoop(pts, step = 0.25, half = 8, passes = 4) {
  const ring = pts.slice(0, -1), n0 = ring.length, out = [];
  let total = 0; const seg = ring.map((p, i) => { const q = ring[(i + 1) % n0], l = Math.hypot(q[0] - p[0], q[1] - p[1]); total += l; return l; });
  const n = Math.max(8, Math.round(total / step));
  for (let k = 0, i = 0, acc = 0; k < n; k++) {
    const d = (k * total) / n;
    while (acc + seg[i] < d && i < n0 - 1) { acc += seg[i]; i++; }
    const p = ring[i], q = ring[(i + 1) % n0], t = seg[i] ? (d - acc) / seg[i] : 0;
    out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
  }
  let a = out;
  for (let pass = 0; pass < passes; pass++) {
    a = a.map((_, k) => { let x = 0, z = 0; for (let j = -half; j <= half; j++) { const q = a[(k + j + n) % n]; x += q[0]; z += q[1]; } return [x / (2 * half + 1), z / (2 * half + 1)]; });
  }
  a.push(a[0]);
  return a;
}

/**
 * Which of two walkers goes first where their ways meet (Dave, 1 Jan: one "stopped in mid stride when it collided with a modern walker on
 * the circular path": where the west loop joins the ring each had waited for the other, for good). Whoever stands in the other's way already
 * goes on and clears it; else the one on the wider path, as at a side road; else the one of the lower number. a, b: a walker's agent(). Both
 * work it out from the same places, so they never both wait, nor both go.
 */
export function goesFirst(a, b) {
  const inWay = (p, soon) => soon.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 0.75), A = inWay(a.p, b.soon), B = inWay(b.p, a.soon);
  if (A !== B) return A;
  return a.route.width !== b.route.width ? a.route.width > b.route.width : a.walker < b.walker;
}

/** Closed routes from the site plan: circular paths and lines that end where they begin. */
export function routesFromSite(site) {
  const routes = [];
  for (const r of site.regions || []) {
    if (r.type !== 'path') continue;
    let pts = null;
    if (r.circle) {
      const [cx, cz, rad] = r.circle;
      pts = Array.from({ length: 97 }, (_, i) => { const a = (2 * Math.PI * i) / 96; return [cx + rad * Math.cos(a), cz + rad * Math.sin(a)]; });
    } else if (r.line && r.line.length > 3 && r.line[0][0] === r.line.at(-1)[0] && r.line[0][1] === r.line.at(-1)[1]) {
      pts = smooth(r.line, 12);
    }
    if (!pts) continue;
    pts = roundLoop(pts);
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    routes.push({ id: r.id, pts, cum, length: cum.at(-1), width: r.width ?? 2 });
  }
  return routes;
}

function along(route, s) {
  const L = route.length; s = ((s % L) + L) % L;
  let lo = 0, hi = route.cum.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (route.cum[m] <= s) lo = m; else hi = m; }
  const a = route.pts[lo], b = route.pts[hi], seg = route.cum[hi] - route.cum[lo] || 1, t = (s - route.cum[lo]) / seg;
  // the direction blends from segment to segment (each segment's direction holds at its middle), so
  // a point off to the side moves smoothly round a bend instead of jumping at each vertex
  const n = route.pts.length - 1, dirOf = (i) => { i = ((i % n) + n) % n; const p = route.pts[i], q = route.pts[i + 1], l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(q[0] - p[0]) / l, (q[1] - p[1]) / l]; };
  const here = dirOf(lo), other = t < 0.5 ? dirOf(lo - 1) : dirOf(lo + 1), w = t < 0.5 ? 0.5 - t : t - 0.5;
  let tx = here[0] * (1 - w) + other[0] * w, tz = here[1] * (1 - w) + other[1] * w;
  const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
  return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], t: [tx, tz] };
}

const BODY = 0.65;   // m between the middles of two people passing side by side, at the least

export class Walker {
  /** av: an Avatar with a walking clip; speed in m/s; dir +1 or −1 along the route. */
  constructor(av, route, s, speed, dir, clock = Math.random() * 10) {
    this.av = av; this.route = route; this.s = s; this.speed = speed; this.dir = dir;
    this.offset = Math.min(0.5, route.width * 0.22);   // keep right
    this.yaw = null;
    this.side = 0;          // extra step to the right, to pass someone
    this.avoider = new Avoider();
    this.number = Walker.made = (Walker.made ?? 0) + 1;
    this.factor = 1;        // speed factor, to wait behind someone
    this.clock = clock;
    this.place(0);
  }

  /** What the others need to know to pass me. */
  agent() { const { av } = this, v = this.speed * (this.pace ?? this.factor); return { key: this, p: [av.pos[0], av.pos[2]], v: [Math.sin(av.yaw) * v, Math.cos(av.yaw) * v], yaw: av.yaw, way: this.way, walker: this.number, route: this.route, soon: this.#soon() }; }

  /** Where I shall be in each of the next six half seconds, at my own pace. */
  #soon() { return [1, 2, 3, 4, 5, 6].map((n) => { const q = along(this.route, this.s + this.dir * this.speed * n / 2), l = this.offset + this.side; return [q.p[0] - q.t[1] * this.dir * l, q.p[1] + q.t[0] * this.dir * l]; }); }

  /** Give way: see Avoider. others: [{ key, p: [x, z], v: [vx, vz] }]. */
  avoid(others, dt) {
    const pa = along(this.route, this.s), pyaw = Math.atan2(pa.t[0] * this.dir, pa.t[1] * this.dir);
    const me = { key: this, p: [this.av.pos[0], this.av.pos[2]], v: [Math.sin(this.av.yaw) * this.speed * (this.pace ?? 1), Math.cos(this.av.yaw) * this.speed * (this.pace ?? 1)], yaw: pyaw, walker: this.number, heading: this.av.yaw, route: this.route, soon: this.#soon() };
    const lim = this.route.width / 2 + 0.5;
    // heading into a bend, drift to its inside (Dave: turning right, move to the right of the path)
    // (only where the way bends more than here, so on the steady curve of the ring everyone keeps right)
    const t = (k) => { const q = along(this.route, this.s + this.dir * k).t; return [q[0] * this.dir, q[1] * this.dir]; };
    const bend = (u, v) => -u[1] * v[0] + u[0] * v[1];        // + : turning right
    const turn = Math.max(-1, Math.min(1, 2.5 * (bend(t(0.5), t(4.5)) - bend(t(-3.5), t(0.5)))));
    const base = this.offset + turn * 0.5;
    // inside a tight bend, keep well clear of its centre (a limit the spring eases toward, not a clamp)
    let lo = -lim, hi = lim;
    for (const ds of [0, 1.5, 3]) {
      const k = this.#bend(this.s + this.dir * ds);
      if (k > 1e-3) hi = Math.min(hi, 0.55 / k); else if (k < -1e-3) lo = Math.max(lo, 0.55 / k);
    }
    const r = this.avoider.update(me, others, dt, Math.max(lo, Math.min(hi, base)), lo, hi, (o) => this.#routeFrame(o));
    this.springV = r.vel; this.near = others.filter((o) => Math.hypot(o.p[0] - me.p[0], o.p[1] - me.p[1]) < 2);
    this.factor += (r.factor - this.factor) * Math.min(1, dt * 3);
  }

  /** Someone's place and motion in this walker's route frame: { u ahead along the path, l across (+ right, relative to me), vu, vl }; null if far off the path. */
  #routeFrame(o) {
    const R = this.route, n = R.pts.length - 1, step = R.length / n, L = R.length;
    const sm = ((this.s % L) + L) % L, i = Math.round(sm / step) % n;
    let best = Infinity, bj = i;
    for (let k = -40; k <= 40; k++) {
      const j = (i + k + n) % n, q = R.pts[j], d = (q[0] - o.p[0]) ** 2 + (q[1] - o.p[1]) ** 2;
      if (d < best) { best = d; bj = j; }
    }
    if (best > 16) return null;
    const a = R.pts[bj], b = R.pts[bj + 1], sl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const tx = ((b[0] - a[0]) / sl) * this.dir, tz = ((b[1] - a[1]) / sl) * this.dir, rx = -tz, rz = tx;
    let dk = bj - i; if (dk > n / 2) dk -= n; if (dk < -n / 2) dk += n;
    const vx = o.v?.[0] ?? 0, vz = o.v?.[1] ?? 0;
    return { u: dk * step * this.dir, l: (o.p[0] - a[0]) * rx + (o.p[1] - a[1]) * rz - (this.offset + this.side), vu: vx * tx + vz * tz, vl: vx * rx + vz * rz };
  }

  /** The route's bend at s for my direction (1/m, + turning right), over two metres. */
  #bend(s) {
    const ta = along(this.route, s - this.dir * 1.0).t, tb = along(this.route, s + this.dir * 1.0).t;
    return (-ta[1] * tb[0] + ta[0] * tb[1]) / 2;
  }

  /**
   * On by dt. A walker moves only the way it faces (Dave, 1 Jan: "when two figures have to step out of each other's way, they should walk, not
   * slide sideways, and this may involve turning their bodies and feet accordingly"): where it wants to go, on along the path and over to one
   * side of it, is a heading, to which the body turns; the steps take it where it is facing by then, at the pace of its feet. So to step
   * aside with no way on it turns, walks there, and turns back.
   */
  place(dt) {
    const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    // slow for a sharp bend, as people do: never turning faster than ~40°/s (the west loop meets the ring in a 120° corner)
    const kappa = this.#bend(this.s), lat = this.offset + this.side, r0 = Math.abs(kappa) > 1e-3 ? Math.max(0.4, 1 / Math.abs(kappa) - Math.sign(kappa) * lat) : Infinity;
    this.bendF = (this.bendF ?? 1) + (Math.min(1, (0.7 * r0) / this.speed) - (this.bendF ?? 1)) * Math.min(1, dt * 3);
    const { t } = along(this.route, this.s), fx = t[0] * this.dir, fz = t[1] * this.dir, way = this.way = Math.atan2(fx, fz);      // along the way; right of it: (-fz, fx)
    let fwd = this.speed * this.factor * this.bendF, over = this.avoider.offset === null ? 0 : (this.avoider.tgt ?? lat) - lat;   // (over: how far to the side it still has to go)
    // somebody right before it: not a step further on till it is clear of them, but round them, on the side the two agreed (Dave, 1 Jan: "When two
    // walkers stopped as they were face to face, they gradually drifted through each other … They should instead turn and step around one another,
    // agreeing on either each moving to the right of the other or to the left")
    const here = this.av.pos, near = dt > 0 ? this.near ?? [] : [];
    let round = false;
    for (const o of near) {
      const x = o.p[0] - here[0], z = o.p[1] - here[2], u = x * fx + z * fz, l = -x * fz + z * fx; let e = this.avoider.enc.get(o.key);
      if (u < 0 || u > 0.95 || Math.abs(l) > BODY) continue;
      fwd = 0; round = true;
      // (the easier side is the one they are nearer to already, judged along a line between both their ways, for on a bend each has its own idea of
      // straight ahead, and the two turned to the same side; dead ahead, to the right. Settled once, and the other goes by it)
      const meets = o.way === undefined ? e?.side : Math.cos(o.way - way) < 0, theirs = o.key?.avoider?.enc.get(this);
      if (!e && meets) this.avoider.enc.set(o.key, e = { side: 1, lat0: l });   // (met on a bend, where along the path they are beside each other)
      if (e && meets && !e.settled) {
        const ax = fx - (o.way === undefined ? -fx : Math.sin(o.way)), az = fz - (o.way === undefined ? -fz : Math.cos(o.way)), c = (-x * az + z * ax) / (Math.hypot(ax, az) || 1);
        e.settled = theirs?.settled || (c > 0.1 ? -1 : 1);
      }
      const turn = e?.settled || e?.side || 0;
      if (turn) { over = l + turn * (BODY + 0.1); if (e) e.side = turn; }
    }
    let side = Math.max(-0.8, Math.min(0.8, this.springV ?? 0));
    // with hardly any way on: a few proper steps over there, or none (no creeping)
    if (fwd < 0.3 * this.speed) { this.aside = Math.abs(over) > (this.aside || round ? 0.06 : 0.25); side = this.aside ? Math.sign(over) * Math.min(0.6 * this.speed, 0.15 + 1.5 * Math.abs(over)) : 0; } else this.aside = false;
    const wish = Math.hypot(fwd, side), want = wish > 0.05 ? way + Math.atan2(-side, fwd) : way;
    if (this.yaw === null) this.yaw = want;
    const d = wrap(want - this.yaw), rate = this.aside || fwd < 0.3 * this.speed ? 2.2 : 1.6;
    this.yaw += Math.max(-rate * dt, Math.min(rate * dt, d * Math.min(1, dt * 9)));
    let go = wish * Math.max(0, Math.cos(wrap(want - this.yaw)));
    const off = wrap(this.yaw - way);
    // (and bodies are solid, whatever the reckoning: no step that brings two nearer than they can stand)
    const nx = here[0] + Math.sin(this.yaw) * go * dt, nz = here[2] + Math.cos(this.yaw) * go * dt;
    if (near.some((o) => { const d = Math.hypot(o.p[0] - nx, o.p[1] - nz); return d < 0.55 && d < Math.hypot(o.p[0] - here[0], o.p[1] - here[2]); })) go = 0;
    this.s += this.dir * (go * Math.cos(off) * dt) / Math.max(0.15, 1 - kappa * lat);
    if (dt > 0) { this.side -= go * Math.sin(off) * dt; if (this.avoider.offset !== null) this.avoider.offset = this.offset + this.side; }
    this.pace = this.speed > 0 ? go / this.speed : this.factor;   // (of its usual walk; near 0: it waits)
    this.clock += dt * this.pace;
    const q = along(this.route, this.s), l = this.offset + this.side;
    this.av.pos = [q.p[0] - q.t[1] * this.dir * l, 0, q.p[1] + q.t[0] * this.dir * l];
    this.av.yaw = this.yaw;
  }
}

/**
 * These walkers as they are some seconds after they set out (Dave, 1 Jan: "the walkers and sitters are different on each device"): a device
 * that comes later, or loads slower, begins where the others' are by then. The last quarter of an hour is walked through, giving way to each
 * other; before that each has simply gone on at its own pace.
 */
export function catchUp(walkers, secs, last = 900, dt = 1 / 15) {
  const skip = Math.max(0, secs - last); for (const w of walkers) { w.s += w.dir * w.speed * skip; w.clock += skip; w.yaw = null; w.place(0); }
  for (let t = 0; t < Math.min(secs, last); t += dt) { const about = walkers.map((w) => w.agent()); for (const w of walkers) { w.avoid(about.filter((a) => a.key !== w), dt); w.place(dt); } }
}

/**
 * Passing people (Dave, 1 Dec: humans see a possible collision well ahead and cooperate, one moving
 * one way and the other the other way; no stutter). Each step: for everyone about, predict the
 * closest approach from positions and velocities; if it would come within 1 m in the next 5 s,
 * commit to a side for that encounter (your right, the usual convention, unless the left is easier, so two
 * walkers facing each other step the same way and pass cleanly; for someone standing, away from them) and keep it until
 * you are past. The sideways offset follows its target through a critically damped spring, so it
 * eases in and out without jerks; slow down only behind someone going your way.
 */
export class Avoider {
  constructor() { this.enc = new Map(); this.offset = null; this.vel = 0; }

  /**
   * me: { key, p: [x, z], v: [vx, vz], yaw }; others: [{ key, p, v }] (a walker's: yaw, walker, its number, and soon, where it will be, too); base: the lateral offset
   * wanted with nobody about (+ = right); lo, hi: limits. Returns { offset, factor }.
   */
  update(me, others, dt, base, lo = -1.5, hi = 1.5, frame = null) {
    if (this.offset === null) this.offset = base;
    const fx = Math.sin(me.yaw), fz = Math.cos(me.yaw), rx = -fz, rz = fx;
    const myFwd = Math.hypot(me.v[0], me.v[1]);
    // where someone is and how they move, in my frame: u along my way, l across it (+ right). A walker
    // passes its route's frame (along and across the path), so a bend is straightened out: on the
    // ring, people coming the other way on their own side no longer look as if they are heading for
    // me (Dave: turning aside jumped). Otherwise a straight frame along my heading.
    const straight = (o) => {
      const rpx = o.p[0] - me.p[0], rpz = o.p[1] - me.p[1], vx = o.v?.[0] ?? 0, vz = o.v?.[1] ?? 0;
      return { u: rpx * fx + rpz * fz, l: rpx * rx + rpz * rz, vu: vx * fx + vz * fz, vl: vx * rx + vz * rz };
    };
    let target = base, factor = 1, urgency = 0, wait = false;
    const seen = new Set();
    for (const o of others) {
      if (Math.hypot(o.p[0] - me.p[0], o.p[1] - me.p[1]) > 12 && !this.enc.has(o.key)) continue;
      const f = (frame && frame(o)) || straight(o);
      const rpx = f.u, rpz = f.l;
      const ux = f.vu - myFwd, uz = f.vl;
      const uu = ux * ux + uz * uz;
      const tc = uu > 1e-4 ? Math.max(0, Math.min(6, -(rpx * ux + rpz * uz) / uu)) : 0;
      const mx = rpx + ux * tc, mz = rpz + uz * tc, miss = Math.hypot(mx, mz);
      const ahead = rpx, dist = Math.hypot(rpx, rpz);
      // (two walkers, each in the other's way: one of them goes on, round the other)
      const first = !!me.soon && !!o.soon && goesFirst(me, o);
      let e = this.enc.get(o.key);
      // a new encounter: a near miss coming within 5 s, in front of me
      if (!e && miss < 1.1 && tc < 5 && ahead > 0.2) {
        const speedO = Math.hypot(f.vu, f.vl);
        const sameWay = speedO > 0.2 && f.vu / speedO > 0.6;
        const lat = rpz;                             // where they are, across my way
        let side;
        if (sameWay) side = 0;                       // follow (slow), do not dodge
        // oncoming: both keep right, unless they will be to my right already, so that the left is the easier way by (Dave, 1 Jan: "The keep
        // right rule should be overridden if it is easier to pass on the left"). It looks the same to both; a walker who has chosen is followed
        else if (speedO > 0.2) side = o.key?.avoider?.enc.get(me.key)?.side || (mz > 0.2 ? -1 : 1);
        else side = lat > 0.05 ? -1 : 1;             // standing: step away from them (right if dead ahead)
        e = { side, lat0: lat };
        this.enc.set(o.key, e);
      }
      // last resort, encounter or not: someone right in front of me, slow down (paths that meet, people
      // stepping in late)
      // (judged straight ahead of me in the world, not along the path: where paths meet the two differ)
      { const w = straight(o), d = Math.hypot(w.u, w.l); if (w.u > 0 && Math.abs(w.l) < 0.75 && d < 1.4) factor = Math.min(factor, Math.max(!first ? 0 : Math.abs(w.l) < 0.5 ? 0.06 : 0.4, (d - 0.6) / 0.8));
      }
      // (two walkers whose ways join: where each will be is known, so the one who gives way slows while there is still room)
      if (o.soon && me.soon && !first) {
        const i = me.soon.findIndex((p, n) => Math.hypot(p[0] - o.soon[n][0], p[1] - o.soon[n][1]) < 0.9);
        if (i >= 0 && (o.route !== me.route || Math.cos(me.heading - o.yaw) > -0.3)) {
          factor = Math.min(factor, dist < 1.3 ? 0 : 0.1 + 0.12 * i);
          if (o.route !== me.route) { wait = true; if (e) e.side = 0; }      // (held to its line: both stepping right, one of them leaving the ring, met)
        }
      }
      if (!e) continue;
      seen.add(o.key);
      // how pressing it is: 0 with 3 s or more to go, 1 when about to meet
      if (e.side !== 0 && ahead > -0.3) urgency = Math.max(urgency, Math.min(1, Math.max(0, (3 - tc) / 2.5)), Math.min(1, Math.max(0, (2.2 - dist) / 1.2)));
      // over when they are behind me and clear
      if (ahead < -1.2 || dist > 7) { this.enc.delete(o.key); continue; }
      // (the one who goes on steps away from where the other waits, not to the right as for someone met on one path)
      if (first && dist < 4 && (o.route !== me.route ? Math.abs(rpz) > 0.1 : e.side === 0)) e.side = rpz > 0 ? -1 : 1;
      if (e.side === 0) { factor = Math.min(factor, Math.max(0, Math.min(1, (ahead - 1.0) / 1.5))); continue; }
      const lat = rpz;
      // where I must be across my way for them to pass 0.95 m to my left (or right); someone coming the
      // other way steps aside too, so the gap closes from both sides; never more than 1.1 m off my line
      const need = e.side > 0 ? this.offset + lat + 1.05 : this.offset + lat - 1.05;
      const want = e.side > 0 ? Math.max(base, Math.min(base + 1.1, need)) : Math.min(base, Math.max(base - 1.1, need));
      target = e.side > 0 ? Math.max(target, want) : Math.min(target, want);
    }
    for (const k of [...this.enc.keys()]) if (!seen.has(k) && !others.some((o) => o.key === k)) this.enc.delete(k);
    target = Math.max(lo, Math.min(hi, wait ? this.offset : target));
    // the target eased (0.5 s), then a critically damped spring toward it: the side-step starts and
    // ends gently, with no sudden change of heading (Dave: turning aside jumped)
    // (quicker the more pressing: someone noticed late still gets room)
    if (this.tgt === undefined) this.tgt = target;
    this.tgt += (target - this.tgt) * Math.min(1, dt / (0.5 - 0.35 * urgency));
    const k = 4 + 12 * urgency, steps = Math.max(1, Math.ceil(dt / 0.02)), h = dt / steps;
    // sideways acceleration bounded, as a person's is (0.5 m/s², up to 1.5 when pressing): the heading
    // follows the sideways speed, so this is what keeps the turn into and out of a side-step smooth
    const aMax = 0.5 + 1.0 * urgency;
    for (let i = 0; i < steps; i++) {
      const acc = Math.max(-aMax, Math.min(aMax, k * (this.tgt - this.offset) - 2 * Math.sqrt(k) * this.vel));
      this.vel += acc * h; this.offset += this.vel * h;
    }
    return { offset: this.offset, factor, vel: this.vel };
  }
}

