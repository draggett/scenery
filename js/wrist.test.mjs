// node js/wrist.test.mjs: a thing carried by its handle, the wrist kept as straight as a person's (js/pose-tools.js armFor), and the jug and its places in the pose tool (serving-ale/pose-props.js).
import { readFileSync } from 'node:fs';
import { Rig } from './pose-tools.js';
import { Mesh, hex } from './activities/props.js';
import poseProps from './activities/serving-ale/pose-props.js';
let n = 0, bad = 0; const ok = (c, t) => { n++; if (!c) { bad++; console.log('FAILED:', t); } }, deg = (r) => (r * 180) / Math.PI, len = (v) => Math.hypot(...v), near = (a, b, e = 1e-6) => a.every((v, i) => Math.abs(v - b[i]) < e);

// an arm alone: shoulder, elbow, wrist (right: x -, ahead z +)
const rig = { b: { RUpperArm: 0, RForearm: 1, RHand: 2 }, at: (W, i) => W[i] }, S = [-0.18, 1.4, 0], W = [S, [-0.2, 1.12, 0], [-0.2, 0.87, 0.02]], ahead = [0, 0, 1], inward = [1, 0, 0];
const arm = (T) => Rig.prototype.armFor.call(rig, 'R', T, ahead, inward, W);
{ const o = arm([-0.22, 1.13, 0.22]); ok(deg(o.off) < 40, `forearm level by the side: the wrist ${deg(o.off).toFixed(0)}`); ok(Math.abs(deg(o.roll)) < 60, `its forearm turned ${deg(o.roll).toFixed(0)}`); }
{ const o = arm([-0.22, 0.95, 0.1]); ok(deg(o.off) > 40, `held low, the arm nearly straight down: it says the wrist can't (${deg(o.off).toFixed(0)}), so that the body goes down instead`); }
ok(arm([-0.2, 1.2, 1.2]).off > 2, 'out of reach says so');
for (const T of [[-0.22, 1.13, 0.22], [0, 1.3, 0.35], [-0.4, 1.2, 0.3], [-0.2, 1.0, 0.35]]) { const o = arm(T); ok(Math.abs(len(o.pole) - 1) < 1e-6 && Number.isFinite(o.roll) && Number.isFinite(o.off), `a way there: ${T}`); }
// and the left arm is the right one in a looking glass (a jug is taken by either: Dave's clip, 29 Dec)
{ const X = (v) => [-v[0], v[1], v[2]], left = { b: { LUpperArm: 0, LForearm: 1, LHand: 2 }, at: rig.at };
  for (const T of [[-0.22, 1.13, 0.22], [0, 1.3, 0.35], [-0.4, 1.2, 0.3], [-0.2, 1.0, 0.35]]) { const o = arm(T), l = Rig.prototype.armFor.call(left, 'L', X(T), ahead, X(inward), W.map(X)); ok(near(X(l.pole), o.pole, 1e-6) && Math.abs(l.off - o.off) < 1e-6, `the left as the right: ${T}: ${deg(l.off).toFixed(0)} and ${deg(o.off).toFixed(0)}`); } }

// the pose tool's jug, cask and mugs: where the activity has them
globalThis.fetch = async (u) => ({ json: async () => JSON.parse(readFileSync(u, 'utf8')) });
const P = await poseProps({ Mesh, hex, PATTERN: { wood: 1 } }), O = JSON.parse(readFileSync(new URL('./activities/serving-ale/objects.json', import.meta.url), 'utf8')), t = (id) => O.things.find((q) => q.id === id);
const J = P.things.jug, C = P.pieces.cask, M = P.pieces.mugs, H = t('jug-1').held, up = J.tip.map((v, i) => v - J.at[i]), was = H.pours.from.map((v, i) => v - H.at[i]);
ok(J.hold === 'fist' && Math.abs(up[1] - was[1]) < 1e-9 && Math.abs(up[0] - was[2]) < 1e-9, 'the lip as far from the hand as in the game, the way the fingers point');
ok(near([len(J.mesh.p.slice(0, 3))], [len(J.mesh.p.slice(0, 3))]) && J.mesh.i.every((i) => i < J.mesh.p.length / 3) && J.mesh.n.length === J.mesh.p.length, 'a whole mesh');
ok(near(C.targets.tap.at, [-O.clips.fill.variants[0].stand[0], ...t('cask-1').points.spout.slice(1)]), 'the tap where the script has one stand to it');
ok(C.targets.under.at[1] < C.targets.tap.at[1] && M.targets.over.at[1] > M.targets.mug.at[1], 'under the tap, over the mug');
const loose = [...Object.values(M.sets), ...Object.values(P.pieces.longtable.sets)];
ok(Object.keys(M.sets).length === 3 && Object.keys(P.pieces.longtable.sets).length === 8, 'three mugs on the small table, a jug and seven mugs on the long one');
for (const q of [C.mesh, C.parts.casks, C.parts.tap, M.mesh, ...loose.map((S) => S.mesh)]) ok(q.p.length > 0 && q.p.every(Number.isFinite), 'its shape');
for (const { mesh: { p }, loose: L } of loose) {        // (each a thing of its own: it stands on its place, and its handle is where a hand takes it)
  let low = Infinity, near = Infinity; for (let i = 0; i < p.length; i += 3) { low = Math.min(low, p[i + 1]); near = Math.min(near, Math.hypot(p[i] - L.grip[0], p[i + 2] - L.grip[2])); }
  ok(Math.abs(low - L.at[1]) < 0.002, `${L.label} stands on the table`); ok(near < 0.015, `${L.label} has its handle at its grip`);
}

// room for four fingers round every handle: a bar of its own, 7 cm of it free, and more than a finger between it and the body
for (const q of O.things.filter((q) => q.held?.bar)) { const [x, , z] = q.held.at, b = q.parts.find((p) => p.shape === 'cylinder' && Math.abs(p.at[0] - x) < 1e-9 && Math.abs(p.at[2] - z) < 1e-9), arms = q.parts.filter((p) => p.shape === 'box' && (p.from[0] === x || p.from[2] === z)).sort((a, c) => a.from[1] - c.from[1]), wide = q.parts[0].radius ?? Math.max(...q.parts[0].profile.map((p) => p[0])); ok(b && b.radius === q.held.bar, `${q.id}: its bar as drawn`); ok(arms.length === 2 && arms[1].from[1] - arms[0].to[1] >= 0.07, `${q.id}: room for four fingers`); ok(Math.hypot(x, z) - q.held.bar - wide > 0.026, `${q.id}: room behind the handle`); }

// the clip to start from: known to the library, its wrist within what a wrist does
const clip = JSON.parse(readFileSync(new URL('../data/pose-clips/fill-a-jug-at-a-cask.json', import.meta.url), 'utf8'));
for (const p of clip.clip.poses) { const a = p.st.arms.R, w = Math.hypot(a.wbend, a.wside); ok(w <= 40, `the clip at ${p.t} s: the wrist ${w.toFixed(0)}`); ok(p.st.holds.R.thing === 'jug' && p.st.scene.piece === 'cask', 'the jug in hand, at the cask'); }
console.log(bad ? `${bad} of ${n} FAILED` : `${n} checks passed`); process.exit(bad ? 1 : 0);
