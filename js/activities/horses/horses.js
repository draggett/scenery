// Feed the horses (notes/castle-activities.md; Dave, 14 Dec: "Yes, start step 1"): pick up the scoop by the oat bin in
// the stables' tack room and fill it (this visitor's own: carried, not shared), then tap a horse: the oats are tipped
// over its stall door and lie in a pile at its head, which it eats (Dave, 14 Dec: "the avatar should reach down and
// grab the scoop in the tack room when filling it. I also want to see the scoop being used to feed the horse ... would
// be better if there was a pile of food on the ground"). Fed, a horse eats for EAT,
// rests its head low for REST, then goes back to its own clip; it won't take oats again until HUNGRY has passed.
// Shared: a feeding is one key ("h<i>": {}), its time the server's, so every page shows the same horse eating.
// While it eats, the activity claims the horse ("horse:<i>"): its everyday clip comes back when it lets go.

import { Mesh, primitive, place, held, inHold, multiply, hex, PATTERN, HIDDEN } from '../props.js';
import { composeTRS } from '../../mat4.js';

const MAX_HORSES = 16, EAT = 90 * 1000, REST = 20 * 1000, HUNGRY = 5 * 60 * 1000;
// Dave's clips (18 Dec, the pose tool's library): "scoop oats" (5 s: the cup in the oats 2–3 s) and "pour oats" (2.75 s: the
// scoop tipped from 0.75 s, most at 1.75 s). Each is played as it was made, from where the figure stood for it: for the oats, in
// front of the bin's side, facing its middle; for the pour, its first pose stood 0.185 m to the left and 0.149 m ahead of the
// place beside the horse's shoulder (facing the oats), turned 50° to the left. In the scoop, the oats rise as it goes in
// (FILL, ms into the clip) and fall out as it tips (POUR), onto a pile that grows where they land (Dave's notes as he accepted
// them: "need to control the level of oats in the scoop"; "needs to show oats pouring onto the growing pile").
const FILL = [2100, 3100], POUR = [950, 1850], POUR_AT = { x: 0.185, z: 0.149, turn: 50 }, GROW = 900, ROLL = 180;
const OAK = hex('#7a5232'), DARK = hex('#4a3220'), OATS = hex('#d8c28a'), BEECH = hex('#c49a62');   // (the scoop: turned beech)

// ---- the rules: { fed: { i: time } }; a horse takes oats once it is hungry again
const hungry = (s, i, now) => s.fed[i] === undefined || now - s.fed[i] >= HUNGRY;
export const rules = {
  initial: () => ({ fed: {}, at: {} }),
  apply(s, e) {
    const m = /^h(\d+)$/.exec(e.key); if (!m) return s;
    const a = e.val?.at, ok = Array.isArray(a) && a.length === 2 && a.every(Number.isFinite);   // (where the oats landed)
    return { fed: { ...s.fed, [m[1]]: e.t }, at: { ...s.at, [m[1]]: ok ? a : undefined } };
  },
  legal(s, { key, val }, who) {
    const m = /^h(\d+)$/.exec(key);
    if (!m || +m[1] > 63 || val === null || typeof val !== 'object') return 'no such horse';
    return hungry(s, +m[1], who.now) ? true : 'it has just been fed';
  }
};

// ---- the staging
function binPlace(ctx) {
  if (ctx.bin) return ctx.bin;
  const S = ctx.manifest.scenery.bin, b = ctx.building(S.in);
  if (!b) return null;
  const at = b.at(S.at), yaw = b.yaw + ((S.yaw ?? 0) * Math.PI) / 180, c = Math.cos(yaw), s = Math.sin(yaw);
  const toW = ([x, y, z]) => [at[0] + c * x + s * z, at[1] + y, at[2] - s * x + c * z];
  // where one stands at it: off one of its sides, the first that's free (its long sides first)
  const nav = ctx.model?.nav;
  let spot = toW([0, 0, 0.75]), dir = [0, 0.75];
  for (const [x, z] of [[0, 0.75], [0, -0.75], [0.85, 0], [-0.85, 0]]) { const p = toW([x, 0, z]); if (!nav || nav.isFree(p[0], at[1], p[2])) { spot = p; dir = [x, z]; break; } }
  const l = Math.hypot(...dir), u = [dir[0] / l, dir[1] / l];                         // (from the bin out)
  // the scoop on the floor to one's right (the left, if there's no room), 0.42 m along the bin's side from where one
  // stands: one turns along the bin and bends away from it (Dave, 22 Dec: "when picking up the scoop in the tack room,
  // the avatar brushes through the box with the oats": it had lain against the bin, on the left, and one bent 20 cm into it)
  const out = l + 0.1, side = (k, d) => toW([u[0] * out + k * u[1] * d, 0, u[1] * out - k * u[0] * d]);
  const free = (p) => !nav || nav.isFree(p[0], at[1], p[2]);
  const k = [1, -1].find((q) => free(side(q, 0.05)) && free(side(q, 0.47))) ?? 1, rgt = [k * u[1], -k * u[0]];
  const scoop = side(k, 0.47); spot = side(k, 0.05);
  // where one fills it: stepped in to the bin's side, facing the oats (Dave, 14 Dec: "turn to face the oats and step
  // closer"), the side's edge 0.26–0.38 m off; else where one stands
  const R = Math.abs(u[0]) > 0.5 ? 0.42 : 0.3;
  let near = toW([u[0] * (R + 0.27), 0, u[1] * (R + 0.27)]);
  if (nav && !nav.isFree(near[0], at[1], near[2])) near = spot;
  return (ctx.bin = { at, yaw, toW, top: [at[0], at[1] + 0.75, at[2]], oats: toW([u[0] * 0.12, 0.64, u[1] * 0.12]), spot, near, scoop, scoopYaw: yaw + Math.atan2(rgt[0], rgt[1]) });
}
// the scoop: a wooden cup on a handle, its grip at the origin, the cup ahead (+z); the oats in it, apart (shown when full)
function scoopMesh() {
  const m = new Mesh();
  m.box([-0.014, -0.014, -0.04], [0.014, 0.014, 0.1], BEECH);               // the handle
  // the cup, open-topped: its outside, its inside (a little in, lit from within), the rim, and a bottom both ways
  // (Dave, 14 Dec: "the empty scoop is missing its bottom": its one face had faced down, so it was lit as an underside)
  for (let k = 0; k < 12; k++) {
    const a0 = (2 * Math.PI * k) / 12, a1 = (2 * Math.PI * (k + 1)) / 12, p = (r, a, y) => [r * Math.cos(a), y, 0.17 + r * Math.sin(a)];
    m.quad(p(0.08, a1, -0.05), p(0.08, a0, -0.05), p(0.08, a0, 0.06), p(0.08, a1, 0.06), BEECH);         // outside
    m.quad(p(0.072, a0, -0.042), p(0.072, a1, -0.042), p(0.072, a1, 0.06), p(0.072, a0, 0.06), BEECH);   // inside
    m.quad(p(0.072, a1, 0.06), p(0.08, a1, 0.06), p(0.08, a0, 0.06), p(0.072, a0, 0.06), BEECH);         // rim
    m.tri([0, -0.042, 0.17], p(0.072, a1, -0.042), p(0.072, a0, -0.042), BEECH);                          // bottom, inside
    m.tri([0, -0.05, 0.17], p(0.08, a0, -0.05), p(0.08, a1, -0.05), BEECH);                                // and under
  }
  return m;
}
const scoopOats = () => new Mesh().cyl(0, 0.17, 0.07, -0.04, 0.052, OATS, 12).flatUV(0.35);
const binOats = () => new Mesh().box([-0.38, 0.6, -0.26], [0.38, 0.62, 0.26], OATS).flatUV(0.35);
// the oats: Dave's picture where the world has it (the oats surface: white, so the picture shows as it is), else a colour
const oatsLook = (ctx) => { const S = ctx.surface('oats'); return S ? { image: S.image, pattern: PATTERN.plain } : { pattern: PATTERN.fabric }; };
const tint = (m, ctx) => { if (ctx.surface('oats')) for (let k = 0; k < m.c.length; k += 4) m.c[k] = m.c[k + 1] = m.c[k + 2] = 1; return m; };
// a pile of oats on the floor: a low mound, uneven (radius 0.24 m, 0.1 m high at its scale 1)
function pileMesh() {
  const m = new Mesh(), n = 14, ring = (r, y, j) => Array.from({ length: n }, (_, k) => { const a = (2 * Math.PI * k) / n, w = 1 + 0.12 * Math.sin(k * 2.7 + j); return [r * w * Math.cos(a), y, r * w * Math.sin(a)]; });
  const R0 = ring(0.24, 0, 0), R1 = ring(0.14, 0.07, 1);
  for (let k = 0; k < n; k++) { const k1 = (k + 1) % n; m.quad(R0[k1], R0[k], R1[k], R1[k1], OATS).tri([0, 0.1, 0], R1[k1], R1[k], OATS); }
  return m.flatUV(0.35);
}
/** For other pages (pose-tool.html): the scoop (its grip at the origin, the cup's middle at [0, 0, 0.17]), the bin and its oats. */
export const parts = { scoopMesh: () => scoopMesh(), scoopOats: () => scoopOats(), binMesh: () => binMesh(), binOats: () => binOats(), pileMesh: () => pileMesh(), cup: [0, 0, 0.17], oats: [0, 0.62, 0.12],
  // (and for the horses as an activity script, js/activities/horses-script)
  streamMesh: () => streamMesh(), eatTurn: (h, s = {}) => eatTurn(h, s), oatsLook: (ctx) => oatsLook(ctx), tint: (m, ctx) => tint(m, ctx), smooth: (u) => smooth(u),
  FILL, POUR, POUR_AT, GROW, ROLL, EAT, REST, HUNGRY, MAX_HORSES, OAK, OATS };
/** The eating clip's head brought to the oats where they fell (scenes/castle/parts/horses.js bendClip: '@<turn>,<nod>' in degrees, turn
 * + to its left, nod + down and back): measured on the bay's mesh, at the bottom of the clip its nose is 0.958 ahead of
 * its middle and 0.011 to its right, in its own units; each degree of nod brings it 0.0143 back, and each of turn 0.0044
 * aside, less as it nods (Dave, 18 Dec: "The horse needs to move its head a little closer to the pile of oats when
 * eating"). In steps, so that few versions are made. */
function eatTurn(h, s) {
  const at = s.at?.[h.i], P = at && Math.hypot(at[0] - h.pile[0], at[1] - h.pile[2]) < 0.6 ? at : [h.pile[0], h.pile[2]];
  const dx = P[0] - h.pos[0], dz = P[1] - h.pos[2];
  const lat = (dx * Math.cos(h.yaw) - dz * Math.sin(h.yaw)) / h.scale, fwd = (dx * Math.sin(h.yaw) + dz * Math.cos(h.yaw)) / h.scale;
  const nod = Math.max(0, Math.min(12, Math.round((0.958 - fwd) / 0.0143 / 2) * 2));
  const turn = Math.max(-30, Math.min(30, Math.round((lat + 0.011) / (0.0044 - 0.000233 * nod) / 3) * 3));
  return turn || nod ? `@${turn},${nod}` : '';
}
/** A view of the feeder at the bin from beside, so that the hand, the scoop and the bin's oats are seen, not the feeder's
 * back (Dave, 18 Dec: "when I am in the tack room, I can't see the avatar's hand as he takes a scoop"): from the side
 * of the two that is open floor, a little behind the feeder and above, looking at the bin's rim. */
function binShot(ctx, B, hold) {
  if (!ctx.skills.shot) return;
  const n = B.near, d = [n[0] - B.at[0], n[2] - B.at[2]], l = Math.hypot(...d) || 1, u = [d[0] / l, d[1] / l], nav = ctx.model?.nav;
  const at = (sd, k) => [n[0] + u[1] * sd * k + u[0] * 0.3 * k, n[1], n[2] - u[0] * sd * k + u[1] * 0.3 * k];
  const open = (sd) => !nav || [0.5, 0.8, 1].every((k) => { const p = at(sd, k * 1.3); return nav.isFree(p[0], n[1], p[2]); });
  const sd = [1, -1].find(open) ?? 1, p = at(sd, 1.3);
  ctx.skills.shot({ from: [p[0], n[1] + 1.3, p[2]], look: [(n[0] + B.at[0]) / 2, n[1] + 0.75, (n[2] + B.at[2]) / 2], hold, move: 0.5 });
}
/** Walk to a point (the page's own walk, round things), resolving on arrival, or after 8 s whatever happened. */
const walk = (ctx, p, label) => new Promise((res) => {
  const me = ctx.me(); if (!me || Math.hypot(me[0] - p[0], me[2] - p[2]) < 0.12) { res(); return; }
  const t = setTimeout(res, 8000);
  ctx.walkTo(p, { act: () => { clearTimeout(t); res(); }, label });
});
// the oats falling from the tipped scoop: clumps down a line 0.6 m long (stretched to the fall, and slid down it as they fall)
const streamMesh = () => { const m = new Mesh(); for (let k = 0; k < 30; k++) { const j = Math.sin(k * 12.9898) * 0.007, i = Math.cos(k * 78.233) * 0.007, y = -k * 0.02; m.box([j - 0.006, y - 0.006, i - 0.006], [j + 0.006, y + 0.006, i + 0.006], OATS); } return m.flatUV(0.35); };
const smooth = (u) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); };
function binMesh() {
  const m = new Mesh();
  m.box([-0.42, 0, -0.3], [0.42, 0.7, -0.26], OAK).box([-0.42, 0, 0.26], [0.42, 0.7, 0.3], OAK);   // the sides
  m.box([-0.42, 0, -0.26], [-0.38, 0.7, 0.26], OAK).box([0.38, 0, -0.26], [0.42, 0.7, 0.26], OAK);
  m.box([-0.44, 0.7, -0.32], [0.44, 0.73, -0.25], DARK).box([-0.44, 0.7, 0.25], [0.44, 0.73, 0.32], DARK);   // the rim
  m.box([-0.44, 0.7, -0.25], [-0.37, 0.73, 0.25], DARK).box([0.37, 0.7, -0.25], [0.44, 0.73, 0.25], DARK);
  m.box([-0.38, 0.02, -0.26], [0.38, 0.6, 0.26], OAK);                                               // (filled: no inside to see)
  return m;
}
/** The horses in the stables: { i, pos, yaw, target }. */
function horses(ctx) {
  const A = ctx.animals(); if (!A?.items?.length) return [];
  if (ctx.horsesOf === A) return ctx.horseList;
  const b = ctx.building(ctx.manifest.scenery.horses.find.in), nav = ctx.model?.nav;
  const inside = (p) => { if (!b) return true; const [W, D] = b.spec.size, dx = p[0] - b.spec.at[0], dz = p[2] - b.spec.at[1]; return Math.abs(dx) < W / 2 + 0.5 && Math.abs(dz) < D / 2 + 0.5; };
  const list = A.items.map((it, i) => ({ i, pos: it.h.pos, yaw: it.h.yaw, scale: it.h.scale })).filter((h) => inside(h.pos));
  for (const h of list) {
    // where a feeder stands: behind it in the walkway (the stalls face the wall), the first free place
    const fx = Math.sin(h.yaw), fz = Math.cos(h.yaw), fy = nav ? nav.support(h.pos[0], h.pos[2], 1) : h.pos[1];
    h.spot = null;
    for (let k = 3.2; k < 5.0 && nav; k += 0.2) { const x = h.pos[0] - fx * k, z = h.pos[2] - fz * k; if (nav.isFree(x, fy, z)) { h.spot = [x, fy, z]; h.spotD = k; break; } }
    h.centre = [h.pos[0], h.pos[1] + 1.25 * h.scale, h.pos[2]];
    // where its oats lie: on the floor at its head, just short of the manger (on the bedding)
    let reach = 1.3 * h.scale;
    for (let k = 0.8; k < 1.6 && nav; k += 0.05) if (!nav.isFree(h.pos[0] + fx * k, fy, h.pos[2] + fz * k, 0.05)) { reach = k; break; }
    h.pile = [h.pos[0] + fx * (reach - 0.22), fy + 0.015, h.pos[2] + fz * (reach - 0.22)];   // (on the bedding)
    // the way in to its head: down one side of it, in the stall's free strip beside it (its left first, so my right
    // hand, with the scoop, is toward it), from behind it in the walkway to its shoulder
    const at = (a, sd) => [h.pos[0] + fx * a + fz * sd, fy, h.pos[2] + fz * a - fx * sd];
    h.side = null;
    for (const sd of [0.45, -0.45]) {
      const pts = [-2.2, -1.6, -0.8, 0, 0.6].map((a) => at(a, sd));
      if (!nav || pts.every((p) => nav.isFree(p[0], fy, p[2]))) { h.side = { entry: at(-2.2, sd), beside: at(reach - 0.62, sd), sd }; break; }
    }
    // where a feeder stands after, to watch it eat: behind it in the walkway, to its left, looking up its side to its head
    // (Dave, 18 Dec: "Having fed the horse, the avatar turns and walks out of the bay, then turns behind the horse, to its
    // left, so we see the horse eating")
    h.watch = null;
    if (h.spot) for (const sd of [0.9, 0.7, 0.5, 0.3]) { const p = at(-h.spotD, sd); if (!nav || nav.isFree(p[0], fy, p[2])) { h.watch = p; break; } }
  }
  ctx.horsesOf = A; ctx.horseList = list; ctx.playing = {};
  return list;
}

/** A view of a horse's head in its manger, from above the partition beside it, looking down. */
function horseView(ctx, h) {
  const f = [Math.sin(h.yaw), Math.cos(h.yaw)], side = [f[1], -f[0]], sc = h.scale || 1;
  const look = [h.pos[0] + f[0] * 1.15 * sc, h.pos[1] + 0.55 * sc, h.pos[2] + f[1] * 1.15 * sc];
  const b = ctx.building(ctx.manifest.scenery.horses.find.in);
  for (const sd of [1, -1]) {
    // (over the partition, 0.8 m to its side, just under the loft's floor: looking down past the partition's top)
    const from = [h.pos[0] + side[0] * 0.8 * sd - f[0] * 0.1, h.pos[1] + 2.95, h.pos[2] + side[1] * 0.8 * sd - f[1] * 0.1];
    if (!b) return { from, look };
    const [W, D] = b.spec.size, dx = from[0] - b.spec.at[0], dz = from[2] - b.spec.at[1];
    if (Math.abs(dx) < W / 2 - 1.0 && Math.abs(dz) < D / 2 - 1.0) return { from, look };   // (inside the stables' walls)
  }
  return null;
}

export const stage = {
  props(ctx) {
    const B = binPlace(ctx); if (!B) return [];
    const lights = ctx.lights(B.at), out = [primitive(ctx.propId('bin'), binMesh(), { matrix: place(B.at, B.yaw), pattern: PATTERN.wood, lights })];
    out.push(primitive(ctx.propId('binOats'), tint(binOats(), ctx), { matrix: place(B.at, B.yaw), lights, ...oatsLook(ctx) }));
    out.push(primitive(ctx.propId('scoop'), scoopMesh(), { matrix: place([B.scoop[0], B.scoop[1] + 0.05, B.scoop[2]], B.scoopYaw), lights, twoSided: true }));
    out.push(primitive(ctx.propId('scoopOats'), tint(scoopOats(), ctx), { matrix: HIDDEN, lights, ...oatsLook(ctx) }));
    out.push(primitive(ctx.propId('stream'), tint(streamMesh(), ctx), { matrix: HIDDEN, lights, ...oatsLook(ctx) }));
    // a pile for each horse (hidden till it's fed; made for every one there may be: the horses are placed after this)
    const pile = tint(pileMesh(), ctx), b = ctx.building(ctx.manifest.scenery.horses.find.in), mid = b ? b.at([b.spec.size[0] / 2, 0, b.spec.size[1] / 2]) : B.at;
    for (let i = 0; i < MAX_HORSES; i++) out.push(primitive(ctx.propId(`pile${i}`), pile, { matrix: HIDDEN, lights: ctx.lights(mid), ...oatsLook(ctx) }));
    ctx.piles = {};
    return out;
  },
  targets(ctx) {
    const out = [], B = binPlace(ctx);
    if (B && !ctx.local.scoop && !ctx.local.holding) out.push({ id: 'scoop', pos: [B.scoop[0], B.scoop[1] + 0.1, B.scoop[2]], r: 0.3, floor: B.at[1], spot: B.spot, reach: 0 /* always from the spot, bending clear of the bin */, near: 1.8, label: 'A scoop by the oat bin', verb: 'Fill the scoop with oats' });
    if (ctx.local.scoop) for (const h of horses(ctx)) out.push({ id: `h${h.i}`, horse: h.i, pos: h.centre, r: 0.75 * h.scale, floor: h.spot?.[1], spot: h.spot, reach: (h.spotD ?? 3.2) + 0.4, near: (h.spotD ?? 3.2) + 0.6, label: 'A horse', verb: 'Give it the oats' });
    return out;
  },
  use(ctx, t, s) {
    if (t.id === 'scoop') {
      // the skills: bend down to the scoop on the floor and take it up (CMU 26/09), then reach into the bin with it and
      // fill it (CMU 80/08), then carry it, full
      const B = binPlace(ctx), done = () => { ctx.local.holding = false; ctx.local.full = true; ctx.local.scoop = true; ctx.say('You fill the scoop with oats: now tap a horse'); };
      if (ctx.local.holding) return;
      ctx.engage();
      if (!ctx.me() || !ctx.skills.reach || !B) { done(); return; }
      ctx.local.holding = true; ctx.local.full = false;
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      binShot(ctx, B, 11);              // (one view held from the hand taking up the scoop to the scoop coming out full)
      ctx.skills.reach([B.scoop[0], B.scoop[1] + 0.08, B.scoop[2]], { dur: 3.0, peak: 1.6, action: 'pickUp' })
        .then(() => { ctx.local.inHand = true; return wait(1600); })
        .then(() => walk(ctx, B.near, 'the oat bin'))                         // a step in to the bin, turned to its middle
        .then(async () => {
          if (ctx.skills.step) await ctx.skills.step(B.near, { face: B.at });
          const secs = ctx.skills.play ? await ctx.skills.play('scoopOats') : 0;      // (Dave's clip: the oats rise in the scoop)
          if (secs) { ctx.local.fillT0 = performance.now(); await wait(secs * 1000); ctx.local.fillT0 = 0; return; }
          ctx.skills.face(B.oats); await wait(450);                                    // (without it: the recorded reach)
          await ctx.skills.reach(B.oats, { dur: 2.8, peak: 1.4, action: 'takeAhead' });
          ctx.local.full = true; await wait(1400);
        })
        .then(() => {                                       // (turned toward the horses, the scoop full: not left facing the wall)
          const me = ctx.me() || B.near, to = horses(ctx).filter((h) => h.spot).sort((x, y) => Math.hypot(x.spot[0] - me[0], x.spot[2] - me[2]) - Math.hypot(y.spot[0] - me[0], y.spot[2] - me[2]))[0]?.spot;
          if (to) ctx.skills.face?.([to[0], me[1] + 1, to[2]]);
        })
        .then(done);
      return;
    }
    if (!ctx.local.scoop) { ctx.say('Take a scoop of oats from the bin in the tack room first'); return; }
    const pre = ctx.check(`h${t.horse}`, {});
    if (pre) { ctx.say(`Not now: ${pre}`); return; }
    if (ctx.feeding) return;
    const h = horses(ctx).find((x) => x.i === t.horse), me = ctx.me();
    const give = (at) => {
      ctx.feeding = false;
      const why = ctx.send(`h${t.horse}`, at ? { at: at.map((v) => +v.toFixed(3)) } : {});
      if (why) { ctx.say(`Not now: ${why}`); return false; }
      ctx.local.scoop = false; ctx.local.full = false; ctx.local.inHand = false;
      ctx.say('You tip the oats in by its head; the scoop goes back by the bin');
      ctx.store.set((ctx.store.get() || 0) + 1);
      return true;
    };
    if (!h || !me || !ctx.skills.reach) { give(); return; }
    ctx.feeding = true; ctx.local.pourHorse = t.horse;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    if (!h.side) {
      // (no way in beside it: the scoop reached out over its back and tipped, the oats landing at its head)
      const d = [h.pos[0] - me[0], h.pos[2] - me[2]], dl = Math.hypot(...d) || 1, u = [d[0] / dl, d[1] / dl];
      ctx.skills.reach([me[0] + u[0] * 0.5, me[1] + 1.2, me[2] + u[1] * 0.5], { dur: 3.0, peak: 1.0, action: 'reachAhead' })
        .then(() => { ctx.local.tipT0 = performance.now(); return wait(900); })
        .then(() => { ctx.local.tipT0 = 0; if (give()) { const shot = horseView(ctx, h); if (shot) ctx.skills.shot({ ...shot, hold: 5, move: 1.4 }); } });
      return;
    }
    // the skills: in down its side to its shoulder; turned to its head, a view from in front of it (over the manger)
    // of my hand with the scoop; a low reach (CMU 144/24) over the floor under its mouth and the scoop tipped, the
    // oats in a pile there (Dave, 14 Dec: "show the avatar's hand holding the scoop when pouring the oats onto the
    // stable floor under the horses mouth"); it eats while I step back out the way I came
    const S = h.side, f = [Math.sin(h.yaw), Math.cos(h.yaw)];
    walk(ctx, S.entry, 'the horse')
      .then(() => walk(ctx, S.beside, 'its head'))
      .then(() => {
        const m = ctx.me() || S.beside, d = [h.pile[0] - m[0], h.pile[2] - m[2]], dl = Math.hypot(...d) || 1, u = [d[0] / dl, d[1] / dl];
        const hand = [h.pile[0] - u[0] * 0.2, h.pile[1] + 0.42, h.pile[2] - u[1] * 0.2];
        // (the view: from beside the partition on my side, just ahead of me, looking across and down at the scoop under the
        // horse's mouth, the oats falling and the pile (Dave, 18 Dec: the horses now stand on the floor, so the head hid the
        // view from the manger's end))
        const out = [(S.entry[0] - h.pos[0] + f[0] * 2.2) / Math.abs(S.sd), (S.entry[2] - h.pos[2] + f[1] * 2.2) / Math.abs(S.sd)];
        const from = [h.pile[0] + f[0] * 0.36 + out[0] * 0.72, h.pile[1] + 1.5, h.pile[2] + f[1] * 0.36 + out[1] * 0.72];
        ctx.skills.shot({ from, look: [h.pile[0] - f[0] * 0.15 + out[0] * 0.2, h.pile[1] + 0.35, h.pile[2] - f[1] * 0.15 + out[1] * 0.2], hold: 4.6, move: 0.9 });
        // Dave's clip, from where he stood for it (mirrored on a horse's right side, though the clip itself is not)
        const mr = S.sd < 0 ? -1 : 1, fy = Math.atan2(h.pile[0] - S.beside[0], h.pile[2] - S.beside[2]), c = Math.cos(fy), n = Math.sin(fy);
        const x = POUR_AT.x * mr, z = POUR_AT.z, spot = [S.beside[0] + c * x + n * z, S.beside[1], S.beside[2] - n * x + c * z], yaw = fy + (POUR_AT.turn * mr * Math.PI) / 180;
        return (ctx.skills.play && ctx.skills.step ? ctx.skills.step(spot, { face: [spot[0] + Math.sin(yaw) * 2, spot[1] + 1, spot[2] + Math.cos(yaw) * 2] }) : Promise.resolve(false))
          .then(() => (ctx.skills.play ? ctx.skills.play('pourOats') : 0))
          .then(async (secs) => {
            if (secs) {                                     // (the oats fall from the scoop as it tips, a pile growing where they land)
              ctx.local.pourT0 = performance.now(); await wait(POUR[0]);
              const C = ctx.scoopAt; give(C ? [C[0], C[2]] : null); await wait(Math.max(0, secs * 1000 - POUR[0]));
              ctx.local.pourT0 = 0; return wait(1200);
            }
            await ctx.skills.reach(hand, { dur: 3.4, peak: 1.5, action: 'reachLow' });
            ctx.local.tipT0 = performance.now(); await wait(700);
            ctx.local.tipT0 = 0; give(); return wait(3200);
          });
      })
      .then(() => walk(ctx, S.entry, 'the walkway'))
      .then(() => walk(ctx, h.watch || h.spot || S.entry, 'the walkway'))
      .then(() => {                                         // (turned to the horse, its head down in the oats in view)
        const p = h.watch || h.spot, look = [h.pile[0], h.pile[1] + 0.4, h.pile[2]];
        if (!p) return;
        if (ctx.skills.step) return ctx.skills.step(p, { face: look });
        ctx.skills.face(look);
      })
      .finally(() => { ctx.feeding = false; });
  },
  update(ctx, s) {
    // the scoop: in my hand (picked up, carried, tipped) or on the floor by the bin; full or not
    const B = binPlace(ctx);
    if (B && ctx.piles) {
      const H = ctx.local.inHand || ctx.local.scoop ? ctx.hand('R') : null;
      const T = performance.now(), L = ctx.local;
      if (H && !L.tipT0 && H.along) {
        // held as the pose tool held it for Dave's clips, so the wrist tips it; its oats rise as it fills and fall as it pours
        const S = inHold(H, ROLL), cup = S.at([0, 0, 0.17]);
        const lvl = L.fillT0 ? smooth((T - L.fillT0 - FILL[0]) / (FILL[1] - FILL[0])) : L.pourT0 ? 1 - smooth((T - L.pourT0 - POUR[0] - 50) / (POUR[1] - POUR[0] - 150)) : L.full ? 1 : 0;
        ctx.scoopAt = cup;
        ctx.draw('scoop', S.m); ctx.draw('scoopOats', lvl > 0.02 ? multiply(S.m, composeTRS([0, -0.04 * (1 - lvl), 0], [0, 0, 0, 1], [1, lvl, 1])) : HIDDEN); ctx.scoopShown = true;
        const pt = L.pourT0 ? T - L.pourT0 : -1, h = pt > POUR[0] && pt < POUR[1] ? horses(ctx).find((x) => x.i === L.pourHorse) : null;
        if (h) {                                            // (the stream: from the cup down to the floor under it)
          const top = cup[1] - 0.03, bot = h.pile[1] + 0.03, len = Math.max(0.05, top - bot), slide = ((T / 1000) * 1.6) % 0.02;
          ctx.draw('stream', composeTRS([cup[0], top - (slide * len) / 0.6, cup[2]], [0, 0, 0, 1], [1, len / 0.6, 1]));
        } else ctx.draw('stream', HIDDEN);
      } else if (H) {
        const tip = L.tipT0 ? 2.1 * smooth((T - L.tipT0) / 600) : 0, S = held(H, tip, 0);
        ctx.draw('scoop', S.m); ctx.draw('scoopOats', L.full && tip < 1.2 ? S.m : HIDDEN); ctx.draw('stream', HIDDEN); ctx.scoopShown = true;
      } else if (ctx.scoopShown !== false) {
        ctx.draw('scoop', place([B.scoop[0], B.scoop[1] + 0.05, B.scoop[2]], B.scoopYaw)); ctx.draw('scoopOats', HIDDEN); ctx.draw('stream', HIDDEN); ctx.scoopShown = false;
      }
    }
    const list = horses(ctx); if (!list.length) return;
    const now = ctx.now(), A = ctx.animals();
    // the oats each horse was given, on the floor at its head, eaten down over EAT
    if (ctx.piles) for (const h of list) {
      if (h.i >= MAX_HORSES) continue;
      // (it grows as the oats are poured, for everyone: from when the feeding was sent, as the stream begins)
      const t = s.fed[h.i], el = t === undefined ? Infinity : now - t, left = el < EAT ? (1 - (0.85 * el) / EAT) * Math.max(0.05, smooth(el / GROW)) : 0;
      const key = left ? Math.round(left * 40) : 0;
      if (ctx.piles[h.i] === key) continue;
      ctx.piles[h.i] = key;
      const at = s.at?.[h.i], P = at && Math.hypot(at[0] - h.pile[0], at[1] - h.pile[2]) < 0.6 ? [at[0], h.pile[1], at[1]] : h.pile;   // (where they fell, if near its head)
      ctx.draw(`pile${h.i}`, left ? place(P, h.yaw, [Math.sqrt(left), left, Math.sqrt(left)]) : HIDDEN);
    }
    for (const h of list) {
      const t = s.fed[h.i], el = t === undefined ? Infinity : now - t;
      const clip = el < EAT ? `eating${eatTurn(h, s)}` : el < EAT + REST ? 'idle_headlow' : null;
      if (ctx.playing[h.i] === clip) continue;
      if (clip && !ctx.claim(`horse:${h.i}`)) continue;            // (another activity holds it)
      ctx.playing[h.i] = clip;
      if (!clip) ctx.release(`horse:${h.i}`);
      A.play(h.i, clip).catch((e) => console.warn('horses: clip', e));
    }
  },
  card(ctx, s, near) {
    if (!ctx.local.scoop) return null;
    const put = { label: 'Put it back', run: () => { ctx.local.scoop = false; ctx.local.full = false; ctx.local.inHand = false; ctx.say('You tip the oats back and leave the scoop by the bin'); } };
    if (near?.horse !== undefined) {
      const ok = hungry(s, near.horse, ctx.now());
      return { text: ok ? 'This horse would like the oats' : 'This horse has just been fed', buttons: ok ? [{ label: 'Give it the oats', run: () => stage.use(ctx, near, s) }, put] : [put] };
    }
    return { text: 'You carry a scoop of oats: tap a horse to feed it', buttons: [put] };
  },
  status(ctx, s) {
    const now = ctx.now(), n = Object.values(s.fed).filter((t) => now - t < HUNGRY).length;
    return `${ctx.local.scoop ? 'carrying oats; ' : ''}${n} fed lately`;
  },
  leave(ctx, why) {
    if (ctx.local.scoop) ctx.say('You leave the scoop by the oat bin');
    Object.assign(ctx.local, { scoop: false, full: false, inHand: false, holding: false, fillT0: 0, pourT0: 0 });
  },
  preempted(ctx, what) { /* a horse taken by another activity: it plays theirs */ }
};

export default { rules, stage };
