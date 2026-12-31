// node js/eyes.test.mjs: eyes of their own (js/eyes.js): how often they jump and blink, how fast and how far, and that they stay on what is looked at
import assert from 'node:assert/strict';
import { LiveEyes, MOST } from './eyes.js';
let seed = 7; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
/** mins minutes at 60 a second; o(t) as step is given. */
function run(mins, o, dt = 1 / 60) {
  const E = new LiveEyes(rnd), S = { blinks: 0, shut: 0, near: 0, n: 0, fastest: 0, far: 0, atPause: 0, longest: 0 }; let was = 0, y = 0, p = 0, last = 0;
  for (let t = 0; t < mins * 60; t += dt) {
    const a = o(t), e = E.step(dt, a), b = a.base ?? [0, 0]; S.n++; if (e.blink > 0.3 && was <= 0.3) { S.blinks++; S.longest = Math.max(S.longest, t - last); last = t; if (a.paused) S.atPause++; } was = e.blink;
    S.shut += e.blink > 0.5; S.near += Math.hypot(e.yaw - b[0], e.pitch - b[1]) < 0.07; S.fastest = Math.max(S.fastest, Math.hypot(e.yaw - y, e.pitch - p) / dt); S.far = Math.max(S.far, Math.abs(e.yaw)); y = e.yaw; p = e.pitch;
    assert(e.yaw >= -MOST.yaw - 1e-9 && e.yaw <= MOST.yaw + 1e-9 && e.pitch <= MOST.up + 1e-9 && e.pitch >= -MOST.down - 1e-9 && e.blink >= 0 && e.blink <= 1);
  }
  return { perMin: S.blinks / mins, shut: S.shut / S.n, on: S.near / S.n, fastest: S.fastest, jumps: E.jumps / mins, pauses: S.atPause / Math.max(1, S.blinks), longest: S.longest };
}
const talk = (t) => { const u = t % 3.2; return { open: u < 2.4 ? 0.1 + 0.3 * Math.abs(Math.sin(t * 14)) : 0, paused: u > 2.4 || u < 0.3 }; };   // (phrases of 2.4 s, 0.8 between)
const idle = run(20, () => ({})), listen = run(20, () => ({ at: 'face', base: [0.05, 0] })), speak = run(20, (t) => ({ at: 'face', ...talk(t) })), wave = run(5, () => ({ at: 'face', calm: true }));
console.log(JSON.stringify({ idle, listen, speak, wave }, (k, v) => (typeof v === 'number' ? +v.toFixed(2) : v)));
assert(idle.perMin > 9 && idle.perMin < 22, 'blinks at rest'); assert(listen.perMin > 9 && listen.perMin < 22); assert(speak.perMin > 18 && speak.perMin < 34 && speak.perMin > listen.perMin + 4, 'oftener talking');
assert(speak.pauses > 0.55, 'mostly between phrases'); assert(listen.longest < 25 && speak.longest < 15, 'never staring');
assert(listen.on > 0.82, 'a listener looks at who talks'); assert(speak.on > 0.4 && speak.on < 0.8, 'who talks looks away more'); assert(wave.on === 1 || wave.on > 0.97);
assert(idle.jumps > 25 && idle.jumps < 90); assert(idle.fastest <= 7.01); assert(idle.shut < 0.08);
// twenty times a second (people further off): much the same, and nothing breaks
const slow = run(20, () => ({ at: 'face' }), 1 / 20); assert(slow.perMin > 8 && slow.perMin < 24);
// the eyes are on something new within a tenth of a second, and turn back as the head comes round
const E = new LiveEyes(rnd); for (let k = 0; k < 60; k++) E.step(1 / 60); for (let k = 0; k < 6; k++) E.step(1 / 60, { at: 'face', base: [0.3, 0] }); assert(E.yaw > 0.24); E.until = 99; for (let k = 0; k < 60; k++) E.step(1 / 60, { at: 'face', base: [0.3 - k * 0.005, 0] }); assert(Math.abs(E.yaw) < 0.06);
assert(E.value('eyeLookOutLeft') === E.value('eyeLookInRight') && E.value('jawOpen') === 0);
console.log('eyes: ok');
