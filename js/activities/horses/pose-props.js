// What the pose tool shows of this activity (pose-tool.html; js/activities/packages.json "poseProps"): things for the hand and pieces of the scene to pose beside.
import { parts as HP } from './horses.js';

export default function poseProps({ Mesh, hex, PATTERN }) {
  // A horse's bay (Dave, 17 Dec: "emptying it in the bay for a horse"; "Add the bay"), measured in the castle's stables (js/buildings.js
  // stalls, scenes/castle/site.json): its middle is where the oats are tipped, at the horse's head, and the figure starts where the
  // horses activity has one stand, at its left shoulder, facing them. Made in the horse's way (z toward the manger, x to its left),
  // then turned so that the place to stand is ahead of it, as for the other pieces.
  const BAY = { stand: [0.45, -0.4], horse: [0, 0, -0.98], scale: 1.12, half: 0.8, wall: 0.77, manger: 0.27, end: -3.03 }, BAYOAK = hex('#6e4a2c');
  BAY.a = Math.atan2(...BAY.stand); BAY.far = +Math.hypot(...BAY.stand).toFixed(2);
  const bayTurn = ([x, y, z], a = -BAY.a) => { const c = Math.cos(a), s = Math.sin(a); return [c * x + s * z, y, -s * x + c * z]; };
  const bayMesh = (f) => { const m = f(new Mesh()); for (const A of [m.p, m.n]) for (let i = 0; i < A.length; i += 3) A.splice(i, 3, ...bayTurn(A.slice(i, i + 3))); return m; };
  const bayFloor = () => bayMesh((m) => {
    m.box([-0.76, -0.035, -2.83], [0.76, 0.015, 0.27], hex('#8f7a4c')); const P = HP.pileMesh(), n = m.p.length / 3;
    for (let i = 0; i < P.p.length; i += 3) m.p.push(P.p[i], P.p[i + 1] + 0.015, P.p[i + 2]);
    m.n.push(...P.n); m.uv.push(...P.uv); m.c.push(...P.c.map((v, i) => (i % 4 === 3 ? 1 : v * 0.62))); m.i.push(...P.i.map((i) => i + n)); return m;
  });
  const bayFront = () => bayMesh((m) => {                   // (the manger, and the hay rack's rails and staves over it)
    const W = BAY.half, w = BAY.wall, f = BAY.manger, RAIL = hex('#6b4a2e');
    m.box([-W, 0.85, f], [W, 0.9, w], BAYOAK).box([-W, 0.9, f], [W, 1.15, f + 0.05], BAYOAK).box([-0.05, 0, f], [0.05, 0.85, f + 0.1], BAYOAK).box([-W + 0.12, 0.9, f + 0.06], [W - 0.12, 0.98, w - 0.05], hex('#c8b890'));
    m.box([-W, 1.32, w - 0.07], [W, 1.38, w - 0.01], RAIL).box([-W, 2.015, w - 0.585], [W, 2.085, w - 0.515], RAIL);
    for (let x = -W + 0.08; x < W; x += 0.14) for (let k = 0; k < 7; k++) m.box([x - 0.012, 1.35 + 0.1 * k, w - 0.065 - 0.073 * (k + 1)], [x + 0.012, 1.45 + 0.1 * k, w - 0.04 - 0.073 * k], RAIL);
    return m;
  });
  const baySide = (sd) => bayMesh((m) => {
    const x = sd * BAY.half, L = BAY.wall - BAY.end;
    for (let k = 0; k < 6; k++) { const h = 1.6 - 0.3 * (k + 0.5) / 6; m.box([x - 0.03, 0.05, BAY.wall - L * (k + 1) / 6], [x + 0.03, h, BAY.wall - L * k / 6], BAYOAK).box([x - 0.04, h, BAY.wall - L * (k + 1) / 6], [x + 0.04, h + 0.05, BAY.wall - L * k / 6], hex('#6b4a2e')); }
    return m.box([x - 0.07, 0, BAY.end], [x + 0.07, 2.4, BAY.end + 0.14], BAYOAK);
  });
  /** Does the line from a to b (the bay's own, untied from its turn) pass through a box? */
  const passes = (a, b, lo, hi) => { let t0 = 0, t1 = 1; for (let k = 0; k < 3; k++) { const d = b[k] - a[k]; if (Math.abs(d) < 1e-9) { if (a[k] < lo[k] || a[k] > hi[k]) return false; continue; } const u = (lo[k] - a[k]) / d, v = (hi[k] - a[k]) / d; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v)); } return t0 < t1; };
  const bayBox = { front: [[-0.8, 0.8, 0.2], [0.8, 2.1, 0.8]], left: [[0.73, 0, -3.1], [0.87, 1.7, 0.8]], right: [[-0.87, 0, -3.1], [-0.73, 1.7, 0.8]], horse: [[-0.34, 0, -2.2], [0.34, 1.9, -0.25]], head: [[-0.22, 1.25, -0.5], [0.22, 2.35, 0.35]] };
  const parts = { front: bayFront(), left: baySide(1), right: baySide(-1) };
  /** The bay's sides, manger and horse: where they are, those hidden that stand between the camera and the figure or the oats. */
  let horse = null;
  function show(on, { k, renderer, place, HIDE, at: PW, eye, figure }) {
    const A = [eye, [figure.x, 1.1, figure.z], [PW.pos[0], 0.3, PW.pos[2]]].map((p) => bayTurn([p[0] - PW.pos[0], p[1], p[2] - PW.pos[2]], BAY.a - PW.yaw));
    const clear = (n) => on && !passes(A[0], A[1], ...bayBox[n]) && !passes(A[0], A[2], ...bayBox[n]);
    for (const n of Object.keys(parts)) renderer.setDrawMatrix(`piece:${k}:${n}`, clear(n) ? place(PW.pos, PW.yaw) : HIDE);
    if (on && !horse) { horse = { items: [] }; import('../../../scenes/castle/parts/horses.js').then(({ placeAnimals }) => placeAnimals(renderer, [{ kind: 'horse', coat: 'bay', at: [0, 0], y: -1000, clip: 'idle', scale: BAY.scale }])).then((a) => { horse = a; }).catch((e) => console.warn('horse', e)); }
    const H = horse?.items[0]; if (!H) return;
    const p = bayTurn(BAY.horse, PW.yaw - BAY.a); H.h.pos = clear('horse') && clear('head') ? [PW.pos[0] + p[0], p[1], PW.pos[2] + p[2]] : [0, -1000, 0]; H.h.yaw = PW.yaw - BAY.a;
    horse.update(performance.now() / 1000);
  }
  return {
    things: {
      scoop: { label: 'the oat scoop (horses)', mesh: HP.scoopMesh(), twoSided: true, hold: 'fist', axis: 'z', at: [0, 0, 0], tip: HP.cup, tipName: 'its cup',
        hint: 'Its handle through the fist and the cup out of the thumb\'s side, as the horses activity carries it: the fingers down, the thumb forward, the cup ahead, open side up.',
        setup: { grip: 1, thumb: { mode: '' }, roll: 180, aim: { on: true, az: 0, el: -75, roll: -90 } } }
    },
    pieces: {
      bin: { label: 'the oat bin (stables)', mesh: HP.binMesh(), more: HP.binOats(), pattern: PATTERN.wood, forward: 0.57, edge: 0.32, seat: '',
        targets: { oats: { label: 'the oats, at the near side', at: HP.oats }, middle: { label: 'the oats, in the middle', at: [0, 0.62, 0] } } },
      bay: { label: "a horse's bay (stables)", mesh: bayFloor(), pattern: PATTERN.fabric, forward: BAY.far, edge: 0, seat: '', horse: true,
        parts, show,
        targets: { over: { label: 'over the oats: the scoop, to tip it', at: [0, 0.45, 0] }, oats: { label: 'the oats, on the floor at its head', at: [0, 0.1, 0] } } }
    }
  };
}
