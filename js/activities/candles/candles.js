// Light a candle (notes/castle-activities.md; Dave, 14 Dec: "Yes, start step 1"): a stand of twelve votive candles in
// the chapel. Tap a candle to light it, or the stand (or its card) for the next unlit one; it burns down over BURN and, burnt out,
// a fresh one stands in its place. Shared: a candle lit is one key ("c<k>": {}), its time the server's, so every
// page shows the same candles burning to the same height.

import { Mesh, primitive, place, inFist, hex, PATTERN, HIDDEN } from '../props.js';

const N = 12, BURN = 20 * 60 * 1000, H0 = 0.16, R = 0.017;
// the taper one lights them with (Dave, 14 Dec: "the avatar should be holding a lighter in his or her hand"): a long
// thin wax taper, lit, kept in a cup at the stand's end; held GRIP up from its foot (TILT: for pose-tool.html)
const TAPER = 0.26, TILT = 0.6, GRIP = 0.0;   // (GRIP: its foot in the middle of the fist, hidden; Dave 14 Dec)
// how far in front of a candle one stands to light it: a short, easy reach (the stand's front edge is 0.09 m before the front row)
const STEP = 0.5;   // (from the stand's middle: its front edge 0.33 m ahead; a walk counts as there within 0.15 m)
// the movements, made in the pose tool: Dave's "light candle" for the front row (recorded for candle 1), and for the back
// row one made from it, the elbow lifted and the taper pointed down so that the sleeve clears the lit candles in front
// (Dave, 17 Dec: "To give greater clearance for the sleeve to the front row candles, you can lift the elbow and angle the
// taper down at a greater angle"); aside: how far to the right of its candle one stands, as each was made
const WAYS = [{ action: 'lightFront', over: 'lightFrontOver', aside: 0.45 }, { action: 'lightBack', aside: 0.25 }];
const IRON = hex('#2a2826'), SAND = hex('#b9a684'), WAX = hex('#efe6cf');

// ---- the rules: { lit: { k: time } }; a candle may be lit when it isn't burning
const burning = (s, k, now) => s.lit[k] !== undefined && now - s.lit[k] < BURN;
export const rules = {
  initial: () => ({ lit: {} }),
  apply(s, e) {
    const m = /^c(\d+)$/.exec(e.key);
    if (!m || +m[1] >= N) return s;
    return { lit: { ...s.lit, [m[1]]: e.t } };
  },
  legal(s, { key, val }, who) {
    const m = /^c(\d+)$/.exec(key);
    if (!m || +m[1] >= N || val === null || typeof val !== 'object') return 'no such candle';
    return burning(s, +m[1], who.now) ? 'that candle is already burning' : true;
  }
};

// ---- the staging: where the stand and its candles are, in the chapel's frame
function layout(ctx) {
  if (ctx.cache) return ctx.cache;
  const S = ctx.manifest.scenery.stand, b = ctx.building(S.in === 'chapel' ? 'chapel' : S.in);
  if (!b) return null;
  const yaw = b.yaw + ((S.yaw ?? 0) * Math.PI) / 180, c = Math.cos(yaw), s = Math.sin(yaw);
  const base = b.at(S.at);
  const toW = ([x, y, z]) => [base[0] + c * x + s * z, base[1] + y, base[2] - s * x + c * z];
  // two rows of six prickets: the front row on the tray, the back row on a step behind it
  const cand = Array.from({ length: N }, (_, k) => toW(candleAt(k)));
  // where one stands to light them: in front of the stand, on the floor
  return (ctx.cache = { base, yaw, toW, cand, centre: toW([0, 0.95, 0]), front: toW([0, 0, 0.62]), cup: toW([0.6, 0.82, 0.1]) });
}

/** Candle k's foot in the stand's own frame: two rows of six prickets, the front row (0–5) on the tray, the back row on the step. */
const candleAt = (k) => { const row = k < 6 ? 0 : 1, i = k % 6; return [-0.45 + i * 0.18, row ? 1.02 : 0.9, row ? -0.08 : 0.08]; };
const wayOf = (k) => WAYS[k < 6 ? 0 : 1];
/** Where one stands to light candle k. */
const standAt = (L, k) => { const p = L.toW([candleAt(k)[0] + wayOf(k).aside, 0, STEP]); p[1] = L.base[1]; return p; };
/** For other pages (pose-tool.html): the stand, its candles and the taper, in their own frames. */
export const parts = { N, H0, R, TAPER, TILT, GRIP, STEP, WAX, candleAt, standMesh: () => standMesh(), cup: [0.6, 0.82, 0.1] };

function standMesh() {
  const m = new Mesh();
  for (const x of [-0.5, 0.5]) for (const z of [-0.14, 0.14]) m.box([x - 0.015, 0, z - 0.015], [x + 0.015, 0.86, z + 0.015], IRON);   // legs
  m.box([-0.56, 0.86, -0.18], [0.56, 0.88, 0.18], IRON);                    // the tray
  m.box([-0.54, 0.88, 0.0], [0.54, 0.9, 0.17], SAND);                        // sand in the front half
  m.box([-0.56, 0.88, -0.18], [0.56, 1.0, -0.0], IRON);                      // the step behind
  m.box([-0.54, 1.0, -0.17], [0.54, 1.02, -0.01], SAND);
  m.box([-0.56, 0.1, -0.16], [0.56, 0.12, 0.16], IRON);                      // a shelf low down
  m.cyl(0.6, 0.1, 0.03, 0.8, 0.9, IRON, 8).box([0.555, 0.84, 0.09], [0.6, 0.86, 0.11], IRON);   // the taper's cup, on a bracket
  return m;
}

export const stage = {
  props(ctx) {
    const L = layout(ctx); if (!L) return [];
    const lights = ctx.lights(L.base);
    const out = [primitive(ctx.propId('stand'), standMesh(), { matrix: place(L.base, L.yaw), pattern: PATTERN.plain, lights })];
    const wax = new Mesh().cyl(0, 0, R, 0, 1, WAX, 8), fl = new Mesh().flame(0, -0.005, 0, 0.022, 0.07);
    for (let k = 0; k < N; k++) {
      out.push(primitive(ctx.propId(`wax${k}`), wax, { matrix: place(L.cand[k], L.yaw, [1, H0, 1]), lights }));
      out.push(primitive(ctx.propId(`flame${k}`), fl, { matrix: HIDDEN, pattern: PATTERN.fire, lights, twoSided: true }));
    }
    out.push(primitive(ctx.propId('taper'), new Mesh().cyl(0, 0, 0.006, 0, TAPER, WAX, 6), { matrix: place(L.cup, L.yaw), lights }));
    out.push(primitive(ctx.propId('taperFlame'), new Mesh().flame(0, -0.004, 0, 0.012, 0.04), { matrix: HIDDEN, pattern: PATTERN.fire, lights, twoSided: true }));
    ctx.shown = [];
    return out;
  },
  targets(ctx, s) {
    const now = ctx.now(), L = layout(ctx); if (!L) return [];
    return [...L.cand.map((c, k) => ({ id: `c${k}`, candle: k, fine: true, pos: [c[0], c[1] + 0.1, c[2]], r: 0.11, floor: L.base[1], spot: standAt(L, k), reach: s && burning(s, k, now) ? Infinity : 0.9, near: 0, label: 'the candles' })),
      { id: 'stand', pos: L.centre, r: 0.55, floor: L.base[1], spot: L.front, reach: 0.9, near: 2.2, label: 'A stand of votive candles', verb: 'Light a candle' }];
  },
  use(ctx, t, s) {
    // (the candle tapped: Dave, 17 Dec: "Shouldn't I be able to click the candle I want to light?"; else the next unlit)
    const now = ctx.now(), k = t.candle ?? [...Array(N).keys()].find((i) => !burning(s, i, now));
    if (k === undefined) { ctx.say('All the candles are burning'); return; }
    const pre = ctx.check(`c${k}`, {});
    if (pre) { ctx.say(`Not lit: ${pre}`); return; }
    if (ctx.lighting) return;                               // (one at a time)
    ctx.engage();
    const L = layout(ctx), c = L.cand[k], wick = [c[0], c[1] + H0 + 0.02, c[2]];
    // first up to the stand, to where the movement for this candle was made: the same place for every candle of a row, as
    // seen from the candle, so the arm passes the others as it did there; a step along from the last one
    const way = wayOf(k), spot = standAt(L, k), ahead = L.toW([candleAt(k)[0] + way.aside, 1, -1]);
    const me = ctx.me(), off = me ? Math.hypot(me[0] - spot[0], me[2] - spot[2]) : 0;
    if (me && !ctx.stepped && off > 0.7) {
      ctx.stepped = true;
      ctx.walkTo(spot, { act: () => stage.use(ctx, t, s), label: 'the candles' });
      return;
    }
    ctx.stepped = false;
    const light = () => {
      const why = ctx.send(`c${k}`, {});
      ctx.say(why ? `Not lit: ${why}` : 'You light a candle');
      if (!why) ctx.store.set((ctx.store.get() || 0) + 1);
    };
    if (!me || !ctx.skills.reach || !ctx.skills.step) { light(); return; }
    // the skills: the taper taken up from its cup, lit; its tip brought to the wick and back by the movement, seen from the
    // side; the flame catches with the tip there, then the taper goes back in its cup
    ctx.lighting = true;
    (async () => {
      await ctx.skills.step(spot, { face: ahead });
      ctx.taperUntil = Infinity;
      const u = [ahead[0] - spot[0], ahead[2] - spot[2]].map((v) => v / (1 + STEP)), shot = sideView(ctx, spot, wick, u);
      // (the front row's movement passes low over the candles to its right: raised over them if they burn)
      const lit = way.over && [k + 1, k + 2, k + 3].some((i) => i < 6 && burning(s, i, now));
      const reach = ctx.skills.reach(wick, { action: lit ? way.over : way.action, face: null });
      if (shot) ctx.skills.shot({ ...shot, hold: 4.2, move: 1.0 });
      const left = await reach;
      light(); if (left) await new Promise((r) => setTimeout(r, left * 1000));
    })().catch((e) => console.warn('candles', e)).finally(() => { ctx.taperUntil = 0; ctx.lighting = false; });
  },
  update(ctx, s) {
    const L = layout(ctx); if (!L || !ctx.shown) return;
    const now = ctx.now();
    // the taper: in my hand while lighting, lit; else in its cup
    const H = ctx.taperUntil > performance.now() ? ctx.hand('R') : null;
    if (H) { const T = inFist(H, GRIP); ctx.draw('taper', T.m); ctx.draw('taperFlame', place(T.at(TAPER), H.yaw)); ctx.taperShown = true; }
    else if (ctx.taperShown !== false) { ctx.draw('taper', place(L.cup, L.yaw)); ctx.draw('taperFlame', HIDDEN); ctx.taperShown = false; }
    for (let k = 0; k < N; k++) {
      const t = s.lit[k], on = t !== undefined && now - t < BURN;
      const h = on ? H0 * (1 - 0.85 * Math.max(0, now - t) / BURN) : H0;
      const key = on ? Math.round(h * 2000) : -1;          // (moved only when the height shows a change)
      if (ctx.shown[k] === key) continue;
      ctx.shown[k] = key;
      ctx.draw(`wax${k}`, place(L.cand[k], L.yaw, [1, h, 1]));
      ctx.draw(`flame${k}`, on ? place([L.cand[k][0], L.cand[k][1] + h, L.cand[k][2]], L.yaw) : HIDDEN);
    }
  },
  card(ctx, s, near) {
    if (!near) return null;
    const now = ctx.now(), n = [...Array(N).keys()].filter((i) => burning(s, i, now)).length;
    if (n === N) return { text: `All ${N} candles are burning` };
    return { text: n ? `Votive candles: ${n} of ${N} burning` : 'Votive candles, none lit', buttons: [{ label: 'Light a candle', run: () => stage.use(ctx, near, s) }] };
  },
  status(ctx, s) {
    const now = ctx.now(), n = [...Array(N).keys()].filter((i) => burning(s, i, now)).length;
    return `${n} of ${N} burning`;
  }
};

/** A camera to the visitor's left, where the taper points (or right, if a wall is there), a little behind, looking at the candle. */
function sideView(ctx, me, wick, u) {
  const nav = ctx.model?.nav; if (!nav) return null;
  const look = [(me[0] + wick[0]) / 2, wick[1] + 0.1, (me[2] + wick[2]) / 2];
  for (const side of [-1, 1]) {
    const r = [-u[1] * side, u[0] * side];                  // (the left first: the arm reaches across to it)
    const from = [look[0] + r[0] * 1.5 - u[0] * 0.45, me[1] + 1.6, look[2] + r[1] * 1.5 - u[1] * 0.45];
    if (nav.isFree(from[0], me[1], from[2], 0.25)) return { from, look };
  }
  return null;
}

// (lighting is silent: Dave, 14 Dec: "No sounds as it is a silent effect"; the scrape it had made is gone)

export default { rules, stage };
