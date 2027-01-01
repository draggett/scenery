// Dancers on the park's dance floor (Dave, 4 Dec: a group of avatars dancing together somewhere in the park).
// The Dance action seats nobody: up to six people walk in from the park, take their places in a loose
// circle or a line on the floor (site.json: a 'dancefloor' object; js/site.js builds it), turn and dance,
// in step or each a little behind the one before. Asked to stop, they walk off again.
// The dances are openly licensed motion capture (Rocketbox, MIT; the CMU Graphics Lab Motion Capture Database); their credits are in data/clips/dances.json and credits.html.
//
// The same in every view (Dave, 5 Dec: step 2 of docs/shared-scene.md). What the dancers do is a pure
// function of a dance record and the shared clock (the server's time):
//   record: { floor, seed, events: [{ t, n, dance, layout, timing }], stop? }   (t, stop: server ms)
// The first event starts the dance; each later one restyles it (the number, the dance, the arrangement or
// the timing changed while they dance); stop sends them off. The server keeps the record (py/serve.py
// World.dance) and every page builds the same timeline from it (buildTimeline): every random choice comes
// from the record's seed, every time from its events, and each walk is stepped once, at a fixed step, along
// a route every page finds alike. Each frame shows the timeline at the shared time, so a page that comes
// late sees them where everyone else does. Only what nobody else could check is each page's own: the
// fades between clips, the skirts' swing.
import { BODIES, COUPLE_DANCES, DANCES } from '../../../js/avatar.js';
import { drawnBody } from '../../../js/figure-blocks.js';

const clipOf = (av) => ({ clip: av.clip, map: av.map, foot: av.foot, clip2: av.clip2, map2: av.map2, foot2: av.foot2, armMean: undefined, armDamp: undefined });
/** A dance on its own (no second clip to blend), the arms as recorded. */
const solo = (c) => ({ ...c, clip2: null, map2: undefined, foot2: 0, armMean: undefined, armDamp: undefined });
/** a fading out (clip2, at k = 1, eased to 0) into b (clip) */
const fade = (av, from, to) => { Object.assign(av, { clip: to.clip, map: to.map, foot: to.foot, clip2: from.clip, map2: from.map, foot2: from.foot, armMean: undefined, armDamp: undefined }); av.k = 1; av.kTarget = 0; };
const isMan = (id) => /(^|_)male/i.test(id) && !/female/i.test(id);   // (as Avatar's armature)
const PAUSE = 1.5;   // s: how long they stand still when the dance is changed, before the new one
const STEP = 0.05;   // s: the walks' fixed step (the same in every page)
const MAX_N = 6;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const smooth = (u) => u * u * (3 - 2 * u);

/** Random numbers (mulberry32) from a seed and a purpose: the same in every page. */
export function rngOf(seed, purpose = '') {
  let h = ((seed >>> 0) ^ 0x9e3779b9) >>> 0;
  for (const ch of String(purpose)) h = Math.imul(h ^ ch.charCodeAt(0), 2654435761) >>> 0;
  let a = h || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const shuffled = (a, rand) => { const b = [...a]; for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };

/**
 * n bodies, women and men in turn (Dave, 5 Dec: a mix of men and women), the first chosen at random. The
 * women in dance outfits (swirling skirts: js/skirt.js) come first, then the others; nobody twice.
 */
export function danceBodies(n, rand = Math.random) {
  const women = [...shuffled(BODIES.filter(([id]) => /^dancer_/.test(id)), rand), ...shuffled(BODIES.filter(([id]) => !isMan(id) && !/^dancer_/.test(id)), rand)].map(([id]) => id);
  const men = shuffled(BODIES.filter(([id]) => isMan(id)), rand).map(([id]) => id);
  const out = [], womanFirst = rand() < 0.5;
  for (let i = 0; i < n; i++) {
    const list = (i % 2 === 0) === womanFirst ? women : men, other = list === women ? men : women;
    out.push((list.length ? list : other).shift());
  }
  return out;
}

/**
 * The records after a change (the server's rule, py/serve.py World.dance; here for a page on its own):
 * change { floor, n, dance, layout, timing } starts a dance, or restyles the one going on that floor; null
 * stops it (they walk off), and null again clears them at once. → { dance, danceGone }.
 */
export function mergeDance(cur, gone, change, t, newSeed) {
  if (!cur?.events) cur = null;
  if (change === null) return cur && !cur.stop ? { dance: { ...cur, stop: t }, danceGone: gone } : { dance: null, danceGone: null };
  const ev = { n: change.n, dance: change.dance, layout: change.layout, timing: change.timing, t };
  if (cur && !cur.stop && cur.floor === change.floor && cur.events.length < 40) return { dance: { ...cur, events: [...cur.events, ev] }, danceGone: gone };
  return { dance: { floor: change.floor, seed: newSeed, events: [ev] }, danceGone: cur ? { ...cur, stop: cur.stop || t } : gone };
}

let meta = null;
/** data/clips/dances.json: each dance's loop length and how far its hips stray from the start (m). */
async function danceMeta() {
  if (!meta) { try { meta = await (await fetch('data/clips/dances.json')).json(); } catch { meta = { clips: [] }; } }
  return meta;
}

/**
 * Places on the floor for n dancers: { pos, yaw } each (yaw 0 faces +z).
 * circle: round the middle, facing it; line: across the floor, facing the way in (its first gap).
 * stray: how far a dance moves the hips about (m), so neighbours keep clear of each other.
 */
export function danceSpots(floor, n, layout, stray = 0.3, rand = Math.random) {
  const [cx, , cz] = floor.at, gap = 1.0 + 2 * stray, room = floor.radius - 0.6 - stray;
  const out = [];
  if (layout === 'line') {
    const g = ((floor.gaps?.[0] ?? 270) * Math.PI) / 180, fx = Math.sin(g), fz = Math.cos(g);   // toward the way in
    const step = Math.min(gap, n > 1 ? (2 * room) / (n - 1) : gap);
    for (let i = 0; i < n; i++) {
      const s = (i - (n - 1) / 2) * step, j = (rand() - 0.5) * 0.3;
      out.push({ pos: [cx - fz * s + fx * j, 0, cz + fx * s + fz * j], yaw: Math.atan2(fx, fz) + (rand() - 0.5) * 0.25 });
    }
    return out;
  }
  // (Dave's floor is 9 m across: six in a ring of ~2.2 m, room to dance without crowding the middle)
  const r = n === 1 ? 0 : Math.min(room, Math.max(1.0 + 0.2 * n, (n * gap) / (2 * Math.PI)));
  const a0 = rand() * 2 * Math.PI;
  for (let i = 0; i < n; i++) {
    const a = a0 + (2 * Math.PI * i) / n + (rand() - 0.5) * 0.25, rr = r + (rand() - 0.5) * 0.3 * (n > 1);
    const pos = [cx + rr * Math.sin(a), 0, cz + rr * Math.cos(a)];
    out.push({ pos, yaw: n === 1 ? 0 : Math.atan2(cx - pos[0], cz - pos[2]) + (rand() - 0.5) * 0.2 });
  }
  return out;
}

/** A dance for couples (js/avatar.js COUPLE_DANCES)? */
export const inCouples = (dance) => COUPLE_DANCES.some((d) => d.id === dance);
/** How many dance: nobody is left without a partner in a couples' dance, so an odd number has one more. */
export const dancersIn = (e) => { const n = Math.max(1, Math.min(MAX_N, e.n)); return inCouples(e.dance) ? n + (n % 2) : n; };

/**
 * Places for couples: the floor's places for as many couples, each with room to turn (reach: how far either goes from their middle), and in each the two
 * where their clips begin, one before the other. men[i]: the i-th dancer is a man; of each two in turn, one is, and he leads.
 * → by dancer: { pos, yaw, part: 'a' or 'b' }.
 */
export function coupleSpots(floor, n, layout, info, dance, men, rand = Math.random) {
  const at = (part) => info.get(`${dance}_${part}`)?.place || { x: part === 'a' ? -0.5 : 0.5, z: 0, yaw: part === 'a' ? Math.PI / 2 : -Math.PI / 2 };
  const reach = info.get(`${dance}_a`)?.reach ?? 1.1, out = [];
  danceSpots(floor, n / 2, layout, reach, rand).forEach((c, k) => {
    const co = Math.cos(c.yaw), si = Math.sin(c.yaw);
    for (const i of [2 * k, 2 * k + 1]) {
      const part = men[i] ? 'a' : 'b', p = at(part);
      out[i] = { pos: [c.pos[0] + p.x * co + p.z * si, 0, c.pos[2] - p.x * si + p.z * co], yaw: wrap(c.yaw + p.yaw), part };
    }
  });
  return out;
}

// ---------------------------------------------------------------- the timeline (pure)
// Each dancer (a slot, always the same body) has segments back to back, in seconds of the shared clock:
// walk (along a stepped path), turn (onto a place), stand, dance. Before the first, and after a walk off,
// they are not there.

/** Where a segment has them at t: { pos, yaw }. */
function segPose(s, t) {
  if (s.k === 'walk') {
    const P = s.path;
    if (P.n < 2) return { pos: [P.xz[0], 0, P.xz[1]], yaw: P.yaw[0] };
    const f = Math.max(0, Math.min(P.n - 1, (t - s.t0) / STEP)), i = Math.min(P.n - 2, Math.floor(f)), u = f - i;
    const x = P.xz[2 * i] + (P.xz[2 * i + 2] - P.xz[2 * i]) * u, z = P.xz[2 * i + 1] + (P.xz[2 * i + 3] - P.xz[2 * i + 1]) * u;
    return { pos: [x, 0, z], yaw: P.yaw[i] + wrap(P.yaw[i + 1] - P.yaw[i]) * u };
  }
  if (s.k === 'turn') {
    const u = smooth(Math.max(0, Math.min(1, (t - s.t0) / (s.t1 - s.t0 || 1))));
    return { pos: s.from.pos.map((v, a) => v + (s.to.pos[a] - v) * u), yaw: s.from.yaw + wrap(s.to.yaw - s.from.yaw) * u };
  }
  return { pos: s.pos, yaw: s.yaw };
}
/** The segment at t and the pose, or null (not there). */
function stateAt(segs, t) {
  if (!segs.length || t < segs[0].t0) return null;
  for (const s of segs) if (t < s.t1) return { s, ...segPose(s, t) };
  const last = segs[segs.length - 1];
  return last.off ? null : { s: last, ...segPose(last, last.t1) };
}
/** Cut a timeline at T: what was to come after is dropped. */
function cut(segs, T) {
  while (segs.length && segs[segs.length - 1].t0 >= T) segs.pop();
  if (segs.length && segs[segs.length - 1].t1 > T) segs[segs.length - 1].t1 = T;
}

/**
 * The dance record → each dancer's body and segments (the same in every page). floor: the site's dance
 * floor; info: the dances' loop lengths and travel (dances.json); ctx: routeFor (no moving obstacles: the
 * same everywhere), followRoute, exitFrom, walkSpeed.
 */
export function buildTimeline(rec, floor, info, ctx) {
  const bodies = danceBodies(MAX_N, rngOf(rec.seed, 'bodies'));
  const slots = bodies.map((body, i) => ({ i, body, segs: [], place: i, speed: ctx.walkSpeed[isMan(body) ? 'm' : 'f'] || 0.8 }));
  const exit = ctx.exitFrom([floor.at[0], 0, floor.at[2]]);
  const paths = new Map();
  /** A walk from a to b stepped at STEP (followRoute, as the walkers walk): { xz, yaw, n } or null. */
  const pathOf = (a, b, speed, yaw0 = null) => {
    const key = `${a.map((v) => v.toFixed(3))}>${b.map((v) => v.toFixed(3))}@${speed}@${yaw0}`;
    if (paths.has(key)) return paths.get(key);
    const route = ctx.routeFor(a, b);
    let out = null;
    if (route && route.length > 1) {
      const w = { pos: [...a], yaw: yaw0 ?? Math.atan2(route[1].x - a[0], route[1].z - a[2]), pts: route, i: 1 }, xz = [a[0], a[2]], yaw = [w.yaw];
      for (let k = 0, still = 0; k < 6000; k++) {
        const p0 = w.pos, done = ctx.followRoute(w, STEP, speed);
        xz.push(w.pos[0], w.pos[2]); yaw.push(w.yaw);
        still = Math.hypot(w.pos[0] - p0[0], w.pos[2] - p0[2]) < STEP * 0.05 ? still + 1 : 0;
        if (done || still > 40) break;
      }
      out = { xz, yaw, n: yaw.length };
    }
    paths.set(key, out);
    return out;
  };
  const endOf = (sl) => sl.segs[sl.segs.length - 1].t1;
  /** From pose p at t: a walk (if wanted and there is a way), then a turn onto the place. → when ready. */
  const goTo = (sl, p, t, spot, walk) => {
    let at = { pos: [...p.pos], yaw: p.yaw };
    const path = walk && pathOf(p.pos, spot.pos, sl.speed, p.yaw);
    if (path) {
      sl.segs.push({ k: 'walk', t0: t, t1: t + (path.n - 1) * STEP, path });
      t = endOf(sl);
      at = { pos: [path.xz[2 * path.n - 2], 0, path.xz[2 * path.n - 1]], yaw: path.yaw[path.n - 1] };
    }
    const d = Math.hypot(spot.pos[0] - at.pos[0], spot.pos[2] - at.pos[2]);
    const turn = 0.4 + 0.5 * Math.abs(wrap(spot.yaw - at.yaw)) + Math.min(1, d);
    sl.segs.push({ k: 'turn', t0: t, t1: t + turn, from: at, to: { pos: [...spot.pos], yaw: spot.yaw } });
    return t + turn;
  };
  /** In from the way into the park at go (or there at once, with no way in). → when ready. */
  const walkIn = (sl, go, spot) => {
    sl.segs = [];
    if (exit && pathOf(exit.pos, spot.pos, sl.speed)) return goTo(sl, { pos: exit.pos, yaw: null }, go, spot, true);
    sl.segs.push({ k: 'turn', t0: go, t1: go + 0.3, from: { pos: [...spot.pos], yaw: spot.yaw }, to: { pos: [...spot.pos], yaw: spot.yaw } });
    return go + 0.3;
  };
  /** Standing at p from t0, then off the way they came at t1 (gone at once with no way out). */
  const walkOff = (sl, t0, t1, p) => {
    if (t1 > t0) sl.segs.push({ k: 'stand', t0, t1, pos: p.pos, yaw: p.yaw });
    const path = exit && pathOf(p.pos, exit.pos, sl.speed, p.yaw);
    sl.segs.push({ k: 'walk', t0: t1, t1: t1 + (path ? (path.n - 1) * STEP : 0), path: path || { xz: [p.pos[0], p.pos[2]], yaw: [p.yaw], n: 1 }, off: true });
  };
  const shuffles = [];
  rec.events.forEach((e, j) => {
    const T = e.t / 1000, n = dancersIn(e), couples = inCouples(e.dance), rand = rngOf(rec.seed, `event${j}`);
    const ids = Array.from({ length: n }, (_, p) => (e.dance === 'mixed' ? DANCES[p % DANCES.length].id : e.dance));
    const all = e.dance === 'shuffle' || e.dance === 'mixed' ? DANCES.map((d) => d.id) : ids;
    const stray = Math.min(0.5, Math.max(...all.map((id) => info.get(id)?.travel ?? 0.3)));
    const spots = couples ? coupleSpots(floor, n, e.layout, info, e.dance, slots.map((sl) => isMan(sl.body)), rand) : danceSpots(floor, n, e.layout, stray, rand);
    // who is there at T (on the floor, coming in or going): they carry on from where they are
    const pose = new Map(slots.map((sl) => [sl, stateAt(sl.segs, T)]));
    const stay = slots.filter((sl) => sl.i < n && pose.get(sl));
    const leave = slots.filter((sl) => sl.i >= n && pose.get(sl) && !sl.segs[sl.segs.length - 1].off);
    const join = slots.filter((sl) => sl.i < n && !pose.get(sl));
    const ready = [];
    // the last to come in go if there are too many (back the way they came, as when stopped)
    leave.forEach((sl, k) => { const p = pose.get(sl); cut(sl.segs, T); walkOff(sl, T, T + 0.3 + k * 0.5, p); });
    // the rest stop where they are, then go to the nearest free places (the one furthest from any first)
    const free = spots.map((s, p) => ({ s, p }));
    const dist = (sl, s) => { const q = pose.get(sl).pos; return Math.hypot(q[0] - s.pos[0], q[2] - s.pos[2]); };
    const nearest = (sl) => Math.min(...free.map((f) => dist(sl, f.s)));
    for (const sl of [...stay].sort((a, b) => nearest(b) - nearest(a) || a.i - b.i)) {
      let best = 0; free.forEach((f, k) => { if (couples ? f.p === sl.i : dist(sl, f.s) < dist(sl, free[best].s)) best = k; });   // (in couples: with one's own partner)
      const [f] = free.splice(best, 1), p = pose.get(sl);
      sl.place = f.p;
      cut(sl.segs, T);
      sl.segs.push({ k: 'stand', t0: T, t1: T + PAUSE, pos: p.pos, yaw: p.yaw });
      ready.push(goTo(sl, p, T + PAUSE, f.s, dist(sl, f.s) > 0.6));
    }
    // more come in from the way in: at the start, those going furthest first
    const t0 = stay.length ? T + PAUSE : T;
    const order = join.map((sl, k) => [sl, couples ? free.find((f) => f.p === sl.i) : free[k]]);
    if (!stay.length && exit) order.sort((a, b) => (pathOf(exit.pos, b[1].s.pos, b[0].speed)?.n ?? 0) - (pathOf(exit.pos, a[1].s.pos, a[0].speed)?.n ?? 0));
    order.forEach(([sl, f], k) => { sl.place = f.p; ready.push(walkIn(sl, t0 + (exit ? k * 1.2 : k * 0.3) + rand() * 0.3, f.s)); });
    // nobody dances until the last is in place (Dave, 5 Dec); then all start together
    const begin = Math.max(T, ...ready) + 0.2;
    const sh = e.dance === 'shuffle' ? (shuffles[j] = { rand: rngOf(rec.seed, `shuffle${j}`), segs: [], bag: [] }) : null;
    for (const sl of slots.slice(0, n)) {
      const at = sl.segs[sl.segs.length - 1].to;
      const id = couples ? `${e.dance}_${spots[sl.place].part}` : ids[sl.place], dur = info.get(id)?.duration || 8;
      sl.segs.push({ k: 'stand', t0: endOf(sl), t1: begin, pos: at.pos, yaw: at.yaw });
      const beat = begin - (e.timing === 'offset' && !sh ? ((couples ? sl.place >> 1 : sl.place) * dur) / Math.max(2, n) : 0);   // (partners always together)
      sl.segs.push({ k: 'dance', t0: begin, t1: Infinity, pos: at.pos, yaw: at.yaw, id, beat, shuffle: sh, delay: sh && e.timing === 'offset' ? 2 * sl.place : 0 });
    }
  });
  if (rec.stop) {
    // everyone stops and walks off, one after another
    const S = rec.stop / 1000, rand = rngOf(rec.seed, 'stop');
    slots.forEach((sl, k) => {
      const t = S + k * 0.6 + rand() * 0.4;
      if (!sl.segs.length || sl.segs[sl.segs.length - 1].off) return;     // (never came, or going already)
      if (sl.segs[0].t0 >= t) { sl.segs = []; return; }                  // (not in yet: they stay away)
      const p = stateAt(sl.segs, t);
      cut(sl.segs, t); walkOff(sl, t, t, p);
    });
  }
  const goneAt = rec.stop ? Math.max(0, ...slots.map((sl) => (sl.segs.length ? sl.segs[sl.segs.length - 1].t1 : 0))) : Infinity;
  return { rec, floor, slots, goneAt };
}

/** The shuffle's dance at tl s into it: a fresh shuffle of every dance each round, never the same one twice running. */
function shuffleSeg(sh, tl, info) {
  while (!sh.segs.length || sh.segs[sh.segs.length - 1].end <= tl) {
    if (!sh.bag.length) {
      const last = sh.segs[sh.segs.length - 1]?.id;
      sh.bag = shuffled(DANCES.map((d) => d.id), sh.rand);
      if (sh.bag[0] === last) sh.bag.push(sh.bag.shift());
    }
    const id = sh.bag.shift(), start = sh.segs.length ? sh.segs[sh.segs.length - 1].end : 0;
    sh.segs.push({ id, start, end: start + (info.get(id)?.duration || 8) });
  }
  let k = sh.segs.length - 1; while (k > 0 && sh.segs[k].start > tl) k--;
  return sh.segs[k];
}

// ---------------------------------------------------------------- the dancers on screen

/**
 * The dancers, shown from the shared dance records. ctx: { renderer, model() → the built site, floors() →
 * the dance floors, routeFor(from, to), followRoute(w, dt, speed), exitFrom(pos) → { pos } or null,
 * walkSpeed: { f, m }, clock() → the shared time (s), onChange() }.
 */
export class DanceFloor {
  constructor(ctx) { this.ctx = ctx; this.lines = []; this.people = new Map(); this.key = ''; this.info = null; }

  /** The records as the world has them: the dance (going on, or leaving) and the one before it (leaving). */
  async sync(cur, gone) {
    const key = JSON.stringify([cur, gone]);
    if (key === this.key) return;
    this.key = key;
    this.info ??= new Map((await danceMeta()).clips.map((c) => [c.id, c]));
    if (key !== this.key) return;
    const now = this.ctx.clock(), lines = [];
    for (const rec of [gone, cur]) {
      if (!rec?.events?.length || (rec.stop && now > rec.stop / 1000 + 300)) continue;   // (long gone)
      const floor = this.ctx.floors().find((f) => f.id === rec.floor);
      if (floor) lines.push(buildTimeline(rec, floor, this.info, this.ctx));
    }
    this.lines = lines;
    // the people: each record's slot keeps its body (and avatar); the others are let go
    const want = new Set(lines.flatMap((L) => L.slots.filter((sl) => sl.segs.length).map((sl) => `${L.rec.seed}/${sl.i}`)));
    for (const [k, mb] of this.people) if (!want.has(k)) this.#drop(k, mb);
    this.ctx.onChange?.();
  }

  #drop(k, mb) { if (mb.gpu) this.ctx.renderer.removeAvatar(mb.gpu); mb.gpu = null; mb.dropped = true; this.people.delete(k); }

  /** Everyone off at once (a scene change). */
  clear() { for (const [k, mb] of this.people) this.#drop(k, mb); this.lines = []; this.key = ''; this.ctx.onChange?.(); }

  /** Each record's latest settings: [{ floor, n, dance, layout, timing, leaving }] (those not yet gone). */
  get groups() {
    const t = this.ctx.clock();
    return this.lines.filter((L) => t < L.goneAt).map((L) => ({ ...L.rec.events[L.rec.events.length - 1], floor: L.floor, leaving: !!L.rec.stop }));
  }

  /** A dancer's avatar, loaded once (shown when ready). */
  #person(L, sl) {
    const k = `${L.rec.seed}/${sl.i}`;
    let mb = this.people.get(k);
    if (mb) return mb;
    mb = { body: sl.body, av: null, gpu: null, sets: {}, loading: new Set(), mode: '', now: null };
    this.people.set(k, mb);
    drawnBody(sl.body, this.ctx.renderer.device).then(async (av) => {
      await av.setClipPair('style_neutral', 'walk_neutral');
      mb.walkSet = clipOf(av); av.k = av.kTarget = 0;
      mb.av = av;
    }).catch((err) => console.error('dancer', err));
    return mb;
  }
  /** A dance's clips for this dancer (null until loaded). */
  #danceSet(mb, id) {
    if (mb.sets[id]) return mb.sets[id];
    if (!mb.loading.has(id)) { mb.loading.add(id); mb.av.clipSet(id).then((c) => { mb.sets[id] = solo(c); }).catch((err) => console.error('dance clip', err)); }
    return null;
  }

  update(now, dt) {
    if (!this.lines.length) return;
    const t = this.ctx.clock(), model = this.ctx.model();
    for (const L of this.lines) for (const sl of L.slots) {
      const k = `${L.rec.seed}/${sl.i}`, st = sl.segs.length ? stateAt(sl.segs, t) : null;
      if (!st) { const mb = this.people.get(k); if (mb?.gpu) { this.ctx.renderer.removeAvatar(mb.gpu); mb.gpu = null; mb.mode = ''; mb.now = null; } continue; }
      const mb = this.#person(L, sl);
      if (!mb.av || mb.dropped) continue;
      const av = mb.av, s = st.s;
      // what they are doing now, and its clip (faded into from the last: cosmetic, each page its own)
      let mode = 'stand', set = mb.walkSet, t0 = null, id = null;
      if (s.k === 'walk') { mode = 'walk'; t0 = s.t0; }
      else if (s.k === 'dance') {
        let beat = s.beat; id = s.id;
        if (s.shuffle) {
          const tl = t - s.t0 - s.delay;
          if (tl < 0) id = null; else { const g = shuffleSeg(s.shuffle, tl, this.info); id = g.id; beat = s.t0 + s.delay + g.start; }
        }
        const ds = id && this.#danceSet(mb, id);
        if (ds) { mode = `dance:${id}:${beat}`; set = ds; t0 = beat; } else id = null;
      }
      if (!mb.gpu) { mb.gpu = this.ctx.renderer.addAvatar(av); mb.mode = ''; }
      if (mode !== mb.mode) {
        const was = mb.mode, dancing = mode.startsWith('dance');
        if (!was) { Object.assign(av, mb.walkSet); av.k = av.kTarget = mode === 'walk' ? 1 : 0; mb.plain = true; av.t0 = t0 ?? t; }
        if (dancing) { fade(av, was.startsWith('dance') ? mb.cur : mb.walkSet, set); av.t0 = t0; mb.plain = false; }
        else if (was.startsWith('dance')) { fade(av, mb.cur, mb.walkSet); mb.plain = false; }
        if (mode === 'walk') {
          if (!mb.plain) { Object.assign(av, mb.walkSet); av.k = 0; mb.plain = true; }
          av.kTarget = 1; av.t0 = t0;
        } else if (!dancing && mb.plain) av.kTarget = 0;
        mb.mode = mode; mb.cur = set; mb.now = id;
      }
      av.pos = st.pos; av.yaw = st.yaw; av.lookAt = null;
      const due = this.ctx.crowd.due(mb.gpu, dt, { dance: true });     // (js/crowd.js: not while out of sight)
      if (due) av.update(t - av.t0, due);
      this.ctx.crowd.show(mb.gpu, due, (p) => model?.lightsAt?.(p));
    }
    // a record whose dancers have all gone: let it go
    const live = this.lines.filter((L) => t < L.goneAt + 1);
    if (live.length !== this.lines.length) {
      for (const L of this.lines) if (!live.includes(L)) for (const sl of L.slots) { const k = `${L.rec.seed}/${sl.i}`, mb = this.people.get(k); if (mb) this.#drop(k, mb); }
      this.lines = live; this.ctx.onChange?.();
    }
  }

  /** The floors where someone is dancing now (for the music: scenes/park/parts/dance-music.js): [{ dance, at, radius }]. */
  dancingNow() {
    // (the shuffle: the dance the first of them is in now, so the music changes with it; Dave, 5 Dec)
    const out = [];
    for (const L of this.lines) {
      const mb = L.slots.map((sl) => this.people.get(`${L.rec.seed}/${sl.i}`)).find((p) => p?.gpu && p.now);
      // (each their own: a track of its own, not the first dancer's; it was never heard after the shuffle came; 30 Dec)
      if (mb) out.push({ dance: L.rec.events[L.rec.events.length - 1].dance === 'mixed' ? 'mixed' : mb.now, at: L.floor.at, radius: L.floor.radius });
    }
    return out;
  }

  /** Where the dancers are (for walkers to give way to): [{ key, p: [x, z], v: [0, 0] }]. */
  agents() {
    const out = [];
    for (const [k, mb] of this.people) if (mb.gpu && mb.av) out.push({ key: `dancer:${k}`, p: [mb.av.pos[0], mb.av.pos[2]], v: [0, 0] });
    return out;
  }
}
