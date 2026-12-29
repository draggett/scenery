// The things of the candles activity script (candles.act), as the workshop will describe them later: the stand, its
// taper and twelve candles, with their properties, points and the clip "light candle" (Dave's two movements made in the
// pose tool, and the one over lit candles). Drawn as js/activities/candles/candles.js draws them, from its parts.

import { Mesh, primitive, place, inFist, PATTERN, HIDDEN } from '../props.js';
import { parts } from '../candles/candles.js';

const { N, H0, R, TAPER, GRIP, STEP, WAX, candleAt, standMesh, cup } = parts;

export const kinds = {
  stand: { count: 'one', props: { taper: { type: 'taper', fixed: true } }, points: ['front'] },
  taper: { count: 'one', points: [] },
  candle: {
    count: 'many',
    props: { lit: { type: 'yes/no', start: false, seen: 'everyone' }, row: { type: 'text', fixed: true }, 'passed-over': { type: 'list of candle', fixed: true } },
    points: ['wick', 'stand-here']
  }
};

// the movements, made in the pose tool, and where each was made: the front row's for candle 1, the back row's for candle 7.
// stand: where one stands, from the wick, in the stand's frame; face: which way, from there; slide: each fits anywhere
// along its row; view: seen from the side
const along = [1, 0, 0], face = [0, -1.5];
export const clips = {
  'light candle': {
    markers: { touch: 'reach' },
    variants: [
      { tag: 'front', action: 'lightFront', madeAt: [-0.27, 1.08, 0.08], slide: along, stand: [0.45, STEP - 0.08], face, view: 'side' },
      { tag: 'over', action: 'lightFrontOver', madeAt: [-0.27, 1.08, 0.08], slide: along, stand: [0.45, STEP - 0.08], face, view: 'side', byName: true },
      { tag: 'back', action: 'lightBack', madeAt: [-0.27, 1.2, -0.08], slide: along, stand: [0.25, STEP + 0.08], face, view: 'side' }
    ]
  }
};

export function layout(ctx) {
  if (ctx.cacheL) return ctx.cacheL;
  const S = ctx.manifest.scenery.stand, b = ctx.building(S.in);
  if (!b) return null;
  const yaw = b.yaw + ((S.yaw ?? 0) * Math.PI) / 180, c = Math.cos(yaw), s = Math.sin(yaw), base = b.at(S.at);
  const toW = ([x, y, z]) => [base[0] + c * x + s * z, base[1] + y, base[2] - s * x + c * z];
  const frame = { toW, yaw, floor: base[1] };
  const things = [
    { id: 'stand', kind: 'stand', name: 'the stand', pos: toW([0, 0.95, 0]), frame, points: { front: [0, 0, 0.62] }, fixed: { taper: '@taper' },
      target: { r: 0.55, near: 2.2, label: 'A stand of votive candles', verb: 'Light a candle' } },
    { id: 'taper', kind: 'taper', name: 'the taper', pos: toW(cup), frame, points: {} }
  ];
  for (let k = 0; k < N; k++) {
    const [x, y, z] = candleAt(k), front = k < 6, foot = toW([x, y, z]);
    things.push({ id: `c${k}`, kind: 'candle', name: 'a candle', pos: foot, frame,
      points: { wick: [x, y + H0 + 0.02, z], 'stand-here': [x + (front ? 0.45 : 0.25), 0, STEP] },
      fixed: { row: front ? 'front' : 'back', 'passed-over': front ? [k + 1, k + 2, k + 3].filter((i) => i < 6).map((i) => `@c${i}`) : [] },
      target: { pos: [foot[0], foot[1] + 0.1, foot[2]], r: 0.11, fine: true, near: 0, label: 'the candles' } });
  }
  return (ctx.cacheL = { things, base, yaw, cup: toW(cup) });
}

export function props(ctx, L) {
  const lights = ctx.lights(L.base);
  const out = [primitive(ctx.propId('stand'), standMesh(), { matrix: place(L.base, L.yaw), pattern: PATTERN.plain, lights })];
  const wax = new Mesh().cyl(0, 0, R, 0, 1, WAX, 8), fl = new Mesh().flame(0, -0.005, 0, 0.022, 0.07);
  for (const t of L.things.filter((x) => x.kind === 'candle')) {
    out.push(primitive(ctx.propId(`wax-${t.id}`), wax, { matrix: place(t.pos, L.yaw, [1, H0, 1]), lights }));
    out.push(primitive(ctx.propId(`flame-${t.id}`), fl, { matrix: HIDDEN, pattern: PATTERN.fire, lights, twoSided: true }));
  }
  out.push(primitive(ctx.propId('taper'), new Mesh().cyl(0, 0, 0.006, 0, TAPER, WAX, 6), { matrix: place(L.cup, L.yaw), lights }));
  out.push(primitive(ctx.propId('taperFlame'), new Mesh().flame(0, -0.004, 0, 0.012, 0.04), { matrix: HIDDEN, pattern: PATTERN.fire, lights, twoSided: true }));
  ctx.shown = {};
  return out;
}

/** Each frame: the taper in my hand while I hold it, lit; the candles burning down over their lifetime. */
export function draw(ctx, L, view) {
  if (!ctx.shown) return;
  const taper = L.things[1], H = view.heldByMe(taper) ? ctx.hand('R') : null;
  if (H) { const T = inFist(H, GRIP); ctx.draw('taper', T.m); ctx.draw('taperFlame', place(T.at(TAPER), H.yaw)); ctx.taperShown = true; }
  else if (ctx.taperShown !== false) { ctx.draw('taper', place(L.cup, L.yaw)); ctx.draw('taperFlame', HIDDEN); ctx.taperShown = false; }
  const now = view.now();
  for (const t of L.things) {
    if (t.kind !== 'candle') continue;
    const e = view.entry(t, 'lit'), on = !!e && e.v === true;
    const h = on ? H0 * (1 - 0.85 * Math.max(0, now - e.t) / Math.max(1, (e.until ?? now) - e.t)) : H0;
    const key = on ? Math.round(h * 2000) : -1;
    if (ctx.shown[t.id] === key) continue;
    ctx.shown[t.id] = key;
    ctx.draw(`wax-${t.id}`, place(t.pos, L.yaw, [1, h, 1]));
    ctx.draw(`flame-${t.id}`, on ? place([t.pos[0], t.pos[1] + h, t.pos[2]], L.yaw) : HIDDEN);
  }
}

const burning = (view) => view.things('candle').filter((t) => view.prop(t, 'lit') === true).length;
export function card(view, thing) {
  if (thing.kind !== 'stand') return null;
  const n = burning(view);
  return n === N ? `All ${N} candles are burning` : n ? `Votive candles: ${n} of ${N} burning` : 'Votive candles, none lit';
}
export const status = (view) => `${burning(view)} of ${N} burning`;
