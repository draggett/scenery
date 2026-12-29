// The things of the horse feeding as an activity script (horses.act), as the workshop will describe them later: the oat bin
// in the tack room, its scoop, and the horses in their stalls, with their properties, points and clips (Dave's "scoop
// oats" and "pour oats" from the pose tool, a recorded pick-up, and the horses' own eating and resting). Drawn as
// js/activities/horses/horses.js draws them, from its parts.
//
// Frames: the bin's turned so that its +z is the side one stands at (the first free one, as horses.js chooses); each
// horse's is at its feet, +z ahead, +x the side of the stall one goes in by (so the pour, made on its left, is mirrored on
// its right, as horses.js does).

import { primitive, place, held, inHold, multiply, PATTERN, HIDDEN } from '../props.js';
import { composeTRS } from '../../mat4.js';
import { parts } from '../horses/horses.js';

const { FILL, POUR, POUR_AT, GROW, ROLL, EAT, MAX_HORSES, smooth } = parts;

export const kinds = {
  bin: { count: 'one', points: ['front', 'oats', 'stalls'] },
  scoop: { count: 'one', props: { full: { type: 'yes/no', start: false, seen: 'holder' } }, points: ['grip'] },
  horse: {
    count: 'many', animal: true,
    props: { fed: { type: 'yes/no', start: false, seen: 'everyone' }, eating: { type: 'yes/no', start: false, seen: 'everyone' } },
    points: ['way-in', 'pile', 'walkway', 'watch-from']
  }
};

// Where Dave stood for the pour, from the pile, in the horse's frame: horses.js's POUR_AT about the place beside its
// shoulder, worked out once (beside: 0.45 to the side, 0.4 short of the pile; turned toward the pile, then 50° more).
const POUR_STAND = (() => {
  const beside = [0.45, -0.4], fy = Math.atan2(-beside[0], -beside[1]), c = Math.cos(fy), n = Math.sin(fy), x = POUR_AT.x, z = POUR_AT.z;
  const yaw = fy + (POUR_AT.turn * Math.PI) / 180;
  return { stand: [beside[0] + c * x + n * z, beside[1] - n * x + c * z], face: [Math.sin(yaw) * 2, Math.cos(yaw) * 2] };
})();

// clips: markers at the moment the hand arrives ('reach') or at a time into the clip (seconds): for a clip from the pose
// tool's library (library: its id), its events placed there take the place of the times typed here, and a contact among
// them (a hand or the tip arriving, where it was) says where to stand in place of the stand typed; a variant either reaches
// with a recorded movement (action) or plays one of the pose tool's clips as it was made (play), from where it was made
export const clips = {
  'pick up': { markers: { grip: 'reach' }, variants: [{ action: 'pickUp', stand: [0.32, 0.25], face: [-0.32, -0.25], dur: 3.0, peak: 1.6, view: binView }] },
  'scoop oats': { library: 'scoop-oats', markers: { full: FILL[1] / 1000 }, variants: [{ play: 'scoopOats', stand: [0, 0.45], face: [0, -1], view: binView }] },
  'pour oats': { library: 'pour-oats', markers: { pour: POUR[0] / 1000 }, variants: [{ play: 'pourOats', stand: POUR_STAND.stand, face: POUR_STAND.face, view: pourView }] },
  // the horses' own: eating with its neck brought to the pile (horses.js eatTurn), and resting with its head low
  eating: { animal: (h) => `eating${parts.eatTurn(h.h)}` },
  'head low': { animal: 'idle_headlow' }
};

/** A frame: toW (local → world), toL (back), yaw, floor; mirrored across x if m is -1. */
function frameAt(at, yaw, floor, m = 1) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return {
    yaw, floor,
    toW: ([x, y, z]) => [at[0] + c * x * m + s * z, at[1] + y, at[2] - s * x * m + c * z],
    toL: ([X, Y, Z]) => { const dx = X - at[0], dz = Z - at[2]; return [(c * dx - s * dz) * m, Y - at[1], s * dx + c * dz]; }
  };
}

function binThings(ctx) {
  const S = ctx.manifest.scenery.bin, b = ctx.building(S.in);
  if (!b) return null;
  const at = b.at(S.at), yaw0 = b.yaw + ((S.yaw ?? 0) * Math.PI) / 180, nav = ctx.model?.nav;
  const F0 = frameAt(at, yaw0, at[1]);
  let u = [0, 1];
  for (const [x, z] of [[0, 0.75], [0, -0.75], [0.85, 0], [-0.85, 0]]) { const p = F0.toW([x, 0, z]); if (!nav || nav.isFree(p[0], at[1], p[2])) { u = [Math.sign(x), Math.sign(z)]; break; } }
  const R = Math.abs(u[0]) > 0.5 ? 0.42 : 0.3, frame = frameAt(at, yaw0 + Math.atan2(u[0], u[1]), at[1]);
  const rest = [-0.32, 0, R + 0.2];
  const bin = { id: 'bin', kind: 'bin', name: 'the oat bin', pos: frame.toW([0, 0.7, 0]), frame, points: { front: [0, 0, R + 0.45], oats: [0, 0.64, R - 0.18], stalls: [0, 1, R + 3] } };
  const scoop = { id: 'scoop', kind: 'scoop', name: 'the scoop', pos: frame.toW(rest), frame, points: { grip: [rest[0], 0.08, rest[2]] },
    rest: frame.toW([rest[0], 0.05, rest[2]]), restYaw: frame.yaw - Math.PI / 2, binAt: at, binYaw: yaw0,
    target: { pos: frame.toW([rest[0], 0.1, rest[2]]), r: 0.3, near: 1.8, label: 'A scoop by the oat bin', verb: 'Fill the scoop with oats' } };
  return { bin, scoop };
}

/** The horses in the stables, measured as horses.js measures them: where its oats lie, the way in beside it, the walkway. */
function horseThings(ctx, A) {
  const b = ctx.building(ctx.manifest.scenery.horses.find.in), nav = ctx.model?.nav, out = [];
  const inside = (p) => { if (!b) return true; const [W, D] = b.spec.size, dx = p[0] - b.spec.at[0], dz = p[2] - b.spec.at[1]; return Math.abs(dx) < W / 2 + 0.5 && Math.abs(dz) < D / 2 + 0.5; };
  A.items.forEach((it, i) => {
    const h = { i, pos: it.h.pos, yaw: it.h.yaw, scale: it.h.scale };
    if (!inside(h.pos) || i >= MAX_HORSES) return;
    const fx = Math.sin(h.yaw), fz = Math.cos(h.yaw), fy = nav ? nav.support(h.pos[0], h.pos[2], 1) : h.pos[1];
    let spotD = null;
    for (let k = 3.2; k < 5.0 && nav; k += 0.2) if (nav.isFree(h.pos[0] - fx * k, fy, h.pos[2] - fz * k)) { spotD = k; break; }
    let reach = 1.3 * h.scale;
    for (let k = 0.8; k < 1.6 && nav; k += 0.05) if (!nav.isFree(h.pos[0] + fx * k, fy, h.pos[2] + fz * k, 0.05)) { reach = k; break; }
    const at = (a, sd) => [h.pos[0] + fx * a + fz * sd, fy, h.pos[2] + fz * a - fx * sd];
    const sd = [0.45, -0.45].find((d) => !nav || [-2.2, -1.6, -0.8, 0, 0.6].every((a) => { const p = at(a, d); return nav.isFree(p[0], fy, p[2]); }));
    const frame = frameAt([h.pos[0], fy, h.pos[2]], h.yaw, fy, sd < 0 ? -1 : 1);
    h.pile = frame.toW([0, 0.015, reach - 0.22]);
    // to watch it eat after: behind it in the walkway, to its left (Dave, 18 Dec), whichever side one went in by
    let watch = null;
    if (spotD) for (const d of [0.9, 0.7, 0.5, 0.3]) { const p = at(-spotD, d); if (!nav || nav.isFree(p[0], fy, p[2])) { watch = p; break; } }
    const points = { pile: [0, 0.015, reach - 0.22] };
    if (sd !== undefined) points['way-in'] = [0.45, 0, -2.2];
    if (spotD) { points.walkway = [0, 0, -spotD]; points['watch-from'] = frame.toL(watch || at(-spotD, 0)); }
    const centre = [h.pos[0], h.pos[1] + 1.25 * h.scale, h.pos[2]];
    out.push({ id: `h${i}`, kind: 'horse', name: 'the horse', pos: centre, frame, points, h, animal: i, claim: `horse:${i}`, entry: at(-2.2, sd ?? 0.45), sd: sd ?? 0.45,
      // (tappable only where there's a way in beside it and a walkway behind)
      target: sd !== undefined && spotD ? { r: 0.75 * h.scale, near: spotD + 0.6, label: 'A horse', verb: 'Give it the oats' } : null });
  });
  return out;
}

export function layout(ctx) {
  const A = ctx.animals();
  if (ctx.cacheL && ctx.cacheA === A) return ctx.cacheL;
  const B = binThings(ctx); if (!B) return null;
  const horses = A?.items?.length ? horseThings(ctx, A) : [];
  // (stalls: the way to the nearest horse's walkway, to turn to with the scoop full, not left facing the wall)
  const f = B.bin.frame.toW(B.bin.points.front), w = horses.filter((t) => t.points.walkway).map((t) => t.frame.toW(t.points.walkway)).sort((a, b) => Math.hypot(a[0] - f[0], a[2] - f[2]) - Math.hypot(b[0] - f[0], b[2] - f[2]))[0];
  if (w) B.bin.points.stalls = B.bin.frame.toL([w[0], f[1] + 1, w[2]]);
  ctx.cacheA = A;
  return (ctx.cacheL = { things: [B.bin, B.scoop, ...horses], bin: B.bin, scoop: B.scoop });
}

export function props(ctx, L) {
  const S = L.scoop, lights = ctx.lights(S.binAt), look = parts.oatsLook(ctx);
  const out = [primitive(ctx.propId('bin'), parts.binMesh(), { matrix: place(S.binAt, S.binYaw), pattern: PATTERN.wood, lights })];
  out.push(primitive(ctx.propId('binOats'), parts.tint(parts.binOats(), ctx), { matrix: place(S.binAt, S.binYaw), lights, ...look }));
  out.push(primitive(ctx.propId('scoop'), parts.scoopMesh(), { matrix: place(S.rest, S.restYaw), lights, twoSided: true }));
  out.push(primitive(ctx.propId('scoopOats'), parts.tint(parts.scoopOats(), ctx), { matrix: HIDDEN, lights, ...look }));
  out.push(primitive(ctx.propId('stream'), parts.tint(parts.streamMesh(), ctx), { matrix: HIDDEN, lights, ...look }));
  // a pile for each horse there may be (hidden till it's fed: the horses are placed after this)
  const pile = parts.tint(parts.pileMesh(), ctx), b = ctx.building(ctx.manifest.scenery.horses.find.in), mid = b ? b.at([b.spec.size[0] / 2, 0, b.spec.size[1] / 2]) : S.binAt;
  for (let i = 0; i < MAX_HORSES; i++) out.push(primitive(ctx.propId(`pile${i}`), pile, { matrix: HIDDEN, lights: ctx.lights(mid), ...look }));
  ctx.piles = {};
  return out;
}

/** Each frame: the scoop in my hand or by the bin, its oats rising as it's filled and falling as it's tipped, the stream, and
 * each horse's pile, growing as the oats fall and eaten down while it eats. */
export function draw(ctx, L, view) {
  if (!ctx.piles) return;
  const S = L.scoop, H = view.heldByMe(S) ? ctx.hand('R') : null, P = view.playing(), T = performance.now();
  const into = P ? T - P.t0 : -1;
  if (H) {
    const full = view.prop(S, 'full') === true;
    const lvl = P?.clip === 'scoop oats' ? smooth((into - FILL[0]) / (FILL[1] - FILL[0])) : P?.clip === 'pour oats' ? 1 - smooth((into - POUR[0] - 50) / (POUR[1] - POUR[0] - 150)) : full ? 1 : 0;
    const G = H.along ? inHold(H, ROLL) : held(H, 0, 0), cup = G.at ? (H.along ? G.at([0, 0, 0.17]) : H.pos) : H.pos;
    ctx.draw('scoop', G.m);
    ctx.draw('scoopOats', lvl > 0.02 ? multiply(G.m, composeTRS([0, -0.04 * (1 - lvl), 0], [0, 0, 0, 1], [1, lvl, 1])) : HIDDEN);
    if (P?.clip === 'pour oats' && into > POUR[0] && into < POUR[1]) {
      const top = cup[1] - 0.03, bot = P.target.pos[1] + 0.03, len = Math.max(0.05, top - bot), slide = ((T / 1000) * 1.6) % 0.02;
      ctx.draw('stream', composeTRS([cup[0], top - (slide * len) / 0.6, cup[2]], [0, 0, 0, 1], [1, len / 0.6, 1]));
    } else ctx.draw('stream', HIDDEN);
    ctx.scoopShown = true;
  } else if (ctx.scoopShown !== false) {
    ctx.draw('scoop', place(S.rest, S.restYaw)); ctx.draw('scoopOats', HIDDEN); ctx.draw('stream', HIDDEN); ctx.scoopShown = false;
  }
  const now = view.now();
  for (const t of L.things) {
    if (t.kind !== 'horse') continue;
    const e = view.entry(t, 'eating'), el = e && e.v === true ? now - e.t : Infinity;
    const left = el < EAT ? (1 - (0.85 * el) / EAT) * Math.max(0.05, smooth(el / GROW)) : 0, key = left ? Math.round(left * 40) : 0;
    if (ctx.piles[t.animal] === key) continue;
    ctx.piles[t.animal] = key;
    ctx.draw(`pile${t.animal}`, left ? place(t.h.pile, t.h.yaw, [Math.sqrt(left), left, Math.sqrt(left)]) : HIDDEN);
  }
}

/** The feeder at the bin from beside (horses.js binShot): the hand, the scoop and the oats in view, not the feeder's back. */
function binView(ctx, { spot, owner }) {
  const at = owner.kind === 'bin' ? ctx.cacheL.scoop.binAt : owner.binAt, n = spot, nav = ctx.model?.nav;
  const d = [n[0] - at[0], n[2] - at[2]], l = Math.hypot(...d) || 1, u = [d[0] / l, d[1] / l];
  const p = (sd, k) => [n[0] + u[1] * sd * k + u[0] * 0.3 * k, n[1], n[2] - u[0] * sd * k + u[1] * 0.3 * k];
  const open = (sd) => !nav || [0.5, 0.8, 1].every((k) => { const q = p(sd, k * 1.3); return nav.isFree(q[0], n[1], q[2]); });
  const sd = [1, -1].find(open) ?? 1, f = p(sd, 1.3);
  return { from: [f[0], n[1] + 1.3, f[2]], look: [(n[0] + at[0]) / 2, n[1] + 0.75, (n[2] + at[2]) / 2], hold: 4.5, move: 0.5 };
}
/** The pour from beside the partition, just ahead of the feeder, looking down at the scoop under the horse's mouth. */
function pourView(ctx, { owner }) {
  const h = owner.h, f = [Math.sin(h.yaw), Math.cos(h.yaw)], E = owner.entry, s = Math.abs(owner.sd);
  const out = [(E[0] - h.pos[0] + f[0] * 2.2) / s, (E[2] - h.pos[2] + f[1] * 2.2) / s];
  return { from: [h.pile[0] + f[0] * 0.36 + out[0] * 0.72, h.pile[1] + 1.5, h.pile[2] + f[1] * 0.36 + out[1] * 0.72],
    look: [h.pile[0] - f[0] * 0.15 + out[0] * 0.2, h.pile[1] + 0.35, h.pile[2] - f[1] * 0.15 + out[1] * 0.2], hold: 4.6, move: 0.9 };
}

const fedLately = (view) => view.things('horse').filter((t) => view.prop(t, 'fed') === true).length;
// (a card: its words, and no button where tapping would only be refused)
export function card(view, thing) {
  if (thing.kind === 'horse') {
    const S = view.things('scoop')[0], ready = view.heldByMe(S) && view.prop(S, 'full') === true;
    if (view.prop(thing, 'fed') === true) return { text: 'This horse has just been fed', verb: null };
    return ready ? 'This horse would like the oats' : { text: 'A horse: take a scoop of oats from the bin in the tack room to feed it', verb: null };
  }
  if (thing.kind === 'scoop') return view.heldByMe(thing) ? { text: 'You have the scoop: tap a horse', verb: null } : 'A scoop by the oat bin';
  return null;
}
export const status = (view) => `${view.heldByMe(view.things('scoop')[0]) ? 'carrying the scoop; ' : ''}${fedLately(view)} fed lately`;
