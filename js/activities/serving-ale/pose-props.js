// What the pose tool shows of this activity (pose-tool.html; js/activities/packages.json "poseProps"): the jug for the hand, and the cask it is filled at and a table with
// mugs it is poured into, to pose beside (Dave, 28 Dec: "make filling the jug available in the pose tool, as the angle of the hand relative to the wrist looks wrong").
// All from the activity's own objects.json and manifest.json, so that they are where a visitor meets them.
import { solid } from '../../ascript/plain-objects.js';

const get = (f) => fetch(new URL(f, import.meta.url)).then((r) => r.json());

export default async function poseProps({ Mesh, hex, PATTERN }) {
  const [O, M] = await Promise.all([get('objects.json'), get('manifest.json')]), thing = (id) => O.things.find((t) => t.id === id);
  const jug = thing('jug-1'), mug = thing('mug-1'), cask = thing('cask-1'), fill = O.clips.fill.variants[0], pour = O.clips.pour.variants[0];
  /** A mesh with each point moved by f and each normal turned by g. */
  const moved = (m, f, g = (v) => v) => { const o = new Mesh(); o.i = [...m.i]; o.uv = [...m.uv]; o.c = [...m.c]; for (let i = 0; i < m.p.length; i += 3) { o.p.push(...f(m.p.slice(i, i + 3))); o.n.push(...g(m.n.slice(i, i + 3))); } return o; };
  // the jug as the fist has it: its handle up through the fist, its spout (its own +z) the way the fingers point (x)
  const ahead = ([x, y, z]) => [z, y, -x], still = (parts) => parts.filter((p) => !p.level), H = jug.held.at, lip = jug.held.pours.from;
  // the cask, on its bench as it stands in the alehouse (js/buildings.js casks), its tap (points.spout) to the right of who stands before it, as the script has them stand
  const S = cask.points.spout, dx = -fill.stand[0], tap = [dx, S[1], S[2]], OAK = hex('#8a5a34'), DARK = hex('#5a3c24'), IRON = hex('#33302e'), bench = 0.7, r = 0.3;
  function benchOf() {
    const m = new Mesh();
    m.box([dx - 0.4, bench - 0.08, -0.35], [dx + 1.08, bench, 0.35], hex('#7a5232'));
    for (const x of [dx - 0.3, dx + 0.98]) for (const z of [-0.25, 0.23]) m.box([x - 0.055, 0, z - 0.055], [x + 0.055, bench - 0.08, z + 0.055], hex('#6b4a2e'));
    for (const z of [-0.25, 0.23]) m.box([dx - 0.3, 0.12, z - 0.025], [dx + 0.98, 0.2, z + 0.025], DARK);
    return m;
  }
  function casks() {
    const m = new Mesh();
    for (const x of [dx, dx + 0.68]) {
      m.cyl(x, 0, r * 0.9, bench, bench + 0.16, OAK, 16).cyl(x, 0, r, bench + 0.16, bench + 0.79, OAK, 16).cyl(x, 0, r * 0.9, bench + 0.79, bench + 0.95, OAK, 16);
      for (const y of [0.2, 0.42, 0.62, 0.8]) m.cyl(x, 0, r * 1.02, bench + y, bench + y + 0.03, IRON, 16);
    }
    return m;
  }
  const tapOf = () => { const m = new Mesh(); m.box([dx - 0.02, S[1], r - 0.01], [dx + 0.02, S[1] + 0.04, S[2] - 0.05], hex('#6b4a2e')).box([dx - 0.014, S[1] + 0.005, S[2] - 0.06], [dx + 0.014, S[1] + 0.033, S[2] + 0.015], hex('#6b4a2e')); return m; };
  const parts = { tap: tapOf(), casks: casks() };
  /** The tap always; the casks but when they stand between the camera and the figure, or what it is doing. */
  function show(on, { k, renderer, place, HIDE, at: W, eye, figure }) {
    const c = Math.cos(W.yaw), s = Math.sin(W.yaw), own = ([x, y, z]) => [c * (x - W.pos[0]) - s * (z - W.pos[2]), y, s * (x - W.pos[0]) + c * (z - W.pos[2])], E = own(eye);
    const hides = (b) => { let t0 = 0, t1 = 1; const lo = [dx - r, bench, -r], hi = [dx + 0.68 + r, bench + 0.95, r]; for (let i = 0; i < 3; i++) { const d = b[i] - E[i] || 1e-9, u = (lo[i] - E[i]) / d, v = (hi[i] - E[i]) / d; t0 = Math.max(t0, Math.min(u, v)); t1 = Math.min(t1, Math.max(u, v)); } return t0 < t1; };
    const clear = ![0.5, 1.1, 1.6].some((y) => hides(own([figure.x, y, figure.z]))) && !hides(tap);
    for (const n of Object.keys(parts)) renderer.setDrawMatrix(`piece:${k}:${n}`, on && (n === 'tap' || clear) ? place(W.pos, W.yaw) : HIDE);
  }
  // a small ale table, a mug near the edge before one, as the script has them stand for pouring
  const top = M.scenery['mug-1'].at[1], half = 0.35, at = [0, top, half - 0.1], mouth = mug.points.mouth[1];
  const table = () => new Mesh().box([-half, top - 0.04, -half], [half, top, half], hex('#8a5a34')).box([-0.05, 0.05, -0.05], [0.05, top - 0.04, 0.05], DARK).box([-half + 0.06, 0, -0.04], [half - 0.06, 0.06, 0.04], DARK).box([-0.04, 0, -half + 0.06], [0.04, 0.06, half - 0.06], DARK);
  // the long table and its benches (js/buildings.js trestle, bench), where the alewife sits: a jug on it to be turned, taken up and passed to whoever sits opposite (Dave, 29 Dec: "use the pose tool
  // collaboratively so you can show me how you intended to move the figure, and I can adjust key poses for you")
  const [cx, high, cz] = M.scenery['table-2'].at, on = (n) => { const q = M.scenery[n].at; return [q[0] - cx, high, q[2] - cz]; }, W2 = 1.5, D2 = 0.3, OFF = D2 + 0.42;
  function longTable() {
    const m = new Mesh().box([-W2, high - 0.05, -D2], [W2, high, D2], hex('#8a5a34'));
    for (const x of [-W2 + 0.35, W2 - 0.35]) m.box([x - 0.04, 0.06, -0.05], [x + 0.04, high - 0.05, 0.05], DARK).box([x - 0.05, 0, -D2 + 0.04], [x + 0.05, 0.06, D2 - 0.04], DARK).box([x - 0.04, high - 0.11, -D2 + 0.04], [x + 0.04, high - 0.05, D2 - 0.04], DARK);
    for (const z of [-OFF, OFF]) { m.box([-W2 + 0.2, 0.4, z - 0.17], [W2 - 0.2, 0.46, z + 0.17], hex('#7a5232')); for (const x of [-W2 + 0.5, W2 - 0.5]) m.box([x - 0.04, 0, z - 0.15], [x + 0.04, 0.4, z + 0.15], DARK); }
    return m;
  }
  const spun = (m, a, q) => { const c = Math.cos(a), s = Math.sin(a), t = ([x, y, z]) => [c * x + s * z, y, -s * x + c * z]; return moved(m, (p) => t(p).map((v, k) => v + q[k]), t); };
  // (the jug as the rider hands it on to her, its handle away from her: js/ascript/passing.js, asked for by whoever sits at the far end opposite)
  const J0 = { at: [0.214, high, 0.034], yaw: 0.719 }, c0 = Math.cos(J0.yaw), s0 = Math.sin(J0.yaw), passed = [0.604, high, -0.146], handle = [J0.at[0] + c0 * H[0] + s0 * H[2], high + H[1], J0.at[2] - s0 * H[0] + c0 * H[2]];
  /** A mug as a thing of its own, to be turned, moved or taken by its handle (Dave, 29 Dec: "It is part of the scene along with a mug and a jug"). */
  const g = mug.held.at, wide = mug.parts[0].radius;
  const mugAt = (q, a, label) => { const c = Math.cos(a), s = Math.sin(a); return { mesh: spun(solid(still(mug.parts)), a, q), pattern: PATTERN.plain, twoSided: true, loose: { at: q, grip: [q[0] + c * g[0] + s * g[2], q[1] + g[1], q[2] - s * g[0] + c * g[2]], round: wide, tall: mug.points.mouth[1], label } }; };
  const tableMugs = () => Object.fromEntries(Object.entries({ 'own-alewife': "the alewife's mug", 'own-groom': "the groom's mug", 'own-rider': "the rider's mug", 'mug-3': 'mug 1', 'mug-4': 'mug 2', 'mug-5': 'mug 3', 'mug-6': 'mug 4' }).map(([n, label]) => [n, mugAt(on(n), (M.scenery[n].yaw * Math.PI) / 180, label)]));
  return {
    seats: { bench: { label: "the scene's bench", front: 0.17, hw: 0.5 } },
    things: {
      jug: { label: 'the jug (serving ale)', mesh: moved(solid(still(jug.parts)), ahead, ahead), twoSided: true, hold: 'fist', axis: 'y', at: ahead(H), tip: ahead(lip), tipName: 'its lip',
        hint: 'By its handle, up through the fist, the lip the way the fingers point: the hand level and the thumb up keep it upright. The wrist bends 40° at the most: for more, swing the elbow, or bend the knees and the waist.',
        setup: { grip: 1, thumb: { mode: '' } } }
    },
    pieces: {
      cask: { label: 'a cask of ale on its bench (alehouse)', mesh: benchOf(), pattern: PATTERN.wood, forward: S[2] + fill.stand[1], edge: S[2] + 0.02, seat: '', parts, show,
        targets: { under: { label: "under the tap: the jug's lip, to fill it", at: [tap[0], tap[1] - 0.035, tap[2] - lip[2]] }, tap: { label: 'the tap', at: tap } } },
      longtable: { label: 'the long table, a jug to pass (alehouse)', mesh: longTable(), pattern: PATTERN.wood, forward: OFF, left: 0.325, edge: D2, seat: 'bench',
        sets: { jug: { mesh: spun(solid(still(jug.parts)), J0.yaw, J0.at), pattern: PATTERN.plain, twoSided: true, loose: { at: J0.at, grip: handle, round: jug.held.round ?? 0.084, tall: lip[1], label: 'the jug' } }, ...tableMugs() },
        table: { top: high, w: 2 * W2, d: 2 * D2 }, partner: { figure: 'rider', at: [0.975, -OFF], yaw: 0 },
        targets: { jug: { label: 'the jug, where it stands first', at: [J0.at[0], high + 0.12, J0.at[2]] }, passed: { label: 'where the jug is passed to', at: [passed[0], high + 0.12, passed[2]] } } },
      mugs: { label: 'a table with mugs (alehouse)', mesh: table(), pattern: PATTERN.wood, forward: at[2] - pour.stand[0], edge: half, seat: '',
        sets: { near: mugAt(at, 0, 'the near mug'), right: mugAt([-0.2, top, -0.18], 0, 'mug 2'), left: mugAt([0.22, top, -0.12], 0, 'mug 3') }, table: { top, w: 2 * half, d: 2 * half },
        targets: { over: { label: "over the mug: the jug's lip, to pour", at: [at[0], top + mouth + 0.07, at[2]] }, mug: { label: "the mug's handle", at: [at[0] + mug.points.grip[0], top + mug.points.grip[1], at[2]] } } }
    }
  };
}
