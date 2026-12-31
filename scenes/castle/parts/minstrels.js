/**
 * The minstrels in the great hall's gallery (Dave, 26 Dec: "We could then work on adding minstrels with their instruments"; docs/castle-plan.md).
 * scene.json world.parts "minstrels": { building, level, players: [{ body, instrument, at: [x, y, z], yaw }], still: [{ instrument, at, yaw, tilt }] }, in the
 * building's own frame (y above its floor), yaw in degrees.
 * - Each player is a figure drawn in every page (scene-player.html actFigure), first loaded when someone comes into the room; its arms, hands and fingers
 *   are put to the instrument it holds (pose below).
 * - The tunes are the alehouse's (scenes/castle/parts/minstrel-tunes.js), for the lute alone: a fifth lower, the bass struck with the thumb at each bar. What is played when
 *   follows from the server's clock, so everyone hears the same note, and sees the hands play it.
 * - (Dave, 27 Dec: the flute player, and "her "sister" playing the harp") The recorder has the tune too, a fourth above the score, the second time through or both
 *   times; the harp a root, fifth and octave under each bar, and the tune's strong notes while the recorder rests. Their notes are the alehouse's recordings.
 * - (Dave, 31 Dec: "it is hard to distinguish the sounds of the lute and the harp") Each has its turn at the tune: in every other one the harp has it the first time through, the lute only its bass, and the
 *   recorder waits; else the lute has it, the harp a rolled chord a bar. The harp is an octave higher than it was, clear and ringing on, to one side; the lute low, dry and short, its strings in pairs, to the other.
 * - The lute's strings are made here: a plucked string (Karplus and Strong's: a burst of noise going round a delay, a little dulled each time), no recording.
 */
import { TUNES, notesOf, midi, shuffled } from './minstrel-tunes.js';
import { instrumentMesh, instrumentImage, loadInstruments, LUTE, DRUM, SLUNG, RECORDER, HARP, harpString, onString } from './instruments.js';
import { primitive } from '../../../js/activities/props.js';
import { multiply } from '../../../js/mat4.js';

const add = (a, b) => a.map((v, i) => v + b[i]), sub = (a, b) => a.map((v, i) => v - b[i]), mul = (a, s) => a.map((v) => v * s), dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], norm = (a) => mul(a, 1 / (Math.hypot(...a) || 1));
const smooth = (u) => { const t = Math.max(0, Math.min(1, u)); return t * t * (3 - 2 * t); };

// --- what is played: the tunes, each twice, a rest after each, shuffled afresh for each round of them, by the clock (Dave, 29 Dec: "randomise the play order")
const DOWN = -7, REST = 22, OPEN = [67, 62, 57, 50];               // (semitones; s; the lute's courses, the highest first)
export const SONGS = TUNES.map((t, ti) => {
  const { notes, beats } = notesOf(t), ev = [];
  const harps = ti % 2 === 1;                                       // (the harp has the tune the first time through)
  for (const n of notes) if (n.midi !== null) ev.push({ at: n.at, len: n.len, midi: n.midi + DOWN, pass: harps ? 1 : undefined });
  const bass = (t.drone ? [midi(t.drone[0]), midi(t.drone[1])] : [57, 52]).map((m) => { let k = m + DOWN; while (k < 45) k += 12; return k; });
  const step = t.bar >= 4 ? t.bar / 2 : t.bar;
  for (let b = t.pickup, k = 0; b < beats - 0.5; b += step, k++) ev.push({ at: b, len: step, midi: bass[k % 2], bass: true });
  ev.sort((a, b) => a.at - b.at || (b.bass ? 1 : 0) - (a.bass ? 1 : 0));
  for (const e of ev) { let c = OPEN.findIndex((o) => o <= e.midi && e.midi - o <= 9); if (c < 0) c = OPEN.length - 1; if (e.bass && c < 2) c = 2; e.course = c; e.fret = Math.max(0, e.midi - OPEN[c]); }
  // (the drum's strokes: the stick on the low and high ones, his left hand's fingers on the rest; a tune with none he listens to)
  const hits = []; if (t.drum) for (let b = t.pickup, k = 0; b < beats - 0.5; b++, k++) { const n = t.drum[k % t.drum.length]; if (n !== '-') hits.push({ at: b, sound: n === 'shake' ? 'hand' : n, hand: n === 'low' || n === 'high' ? 'R' : 'L' }); }
  // (the recorder: pass: which times through, all when not said; the harp: L its left hand on the long strings, R its right)
  const pipe = [], harp = [], high = (m) => { while (m > 84) m -= 12; return m; };
  for (const n of notes) if (n.midi !== null) { pipe.push({ at: n.at, len: n.len, midi: n.midi + 5, pass: 1 }); if (harps) harp.push({ at: n.at, len: n.len, midi: high(n.midi + 5), hand: 'R', pass: 0 }); }
  for (let b = t.pickup, k = 0; b < beats - 0.5; b += step, k++) {
    let root = bass[k % 2]; while (root < 60) root += 12; const n = step >= 3 ? 3 : 2;
    [0, 7, 12].slice(0, n).forEach((up, i) => { if (b + i * step / n < beats - 0.4) harp.push({ at: b + i * step / n, len: step - i * step / n, midi: root + up, hand: 'L', pass: harps ? undefined : 1 }); });
    if (!harps) [0, 7, 12, 16].forEach((up, i) => { const m = root + (up === 16 ? 19 : up); if (m <= 84) harp.push({ at: b + i * 0.09, len: step, midi: m, hand: i < 2 ? 'L' : 'R', pass: 0 }); });   // (a rolled chord: root, fifth, octave, and the fifth over it)
  }
  harp.sort((a, b) => a.at - b.at);
  return { name: t.name, beat: t.beat * 1.08, beats, ev, hits, pipe, harp };
});
const PASSES = 2, ROUND = SONGS.reduce((s, t) => s + t.beats * t.beat * PASSES + REST, 0);
let round = {};                                                    // (the one worked out last)
/** At a time (s, the server's clock): the song, how far into it (s, both passes counted; past its end: resting), and when it began. */
export function playing(now) {
  let t = ((now % ROUND) + ROUND) % ROUND; const t0 = now - t, n = Math.round(t0 / ROUND); let from = 0; if (round.n !== n) round = { n, songs: shuffled(n).map((i) => SONGS[i]) };
  for (const s of round.songs) { const long = s.beats * s.beat * PASSES + REST; if (t < long) return { song: s, at: t, began: t0 + from, long: long - REST }; t -= long; from += long; }
  return { song: round.songs[0], at: 0, began: now, long: 0 };
}
/** The notes of the song begun at `began` whose time is in [a, b): [{ t, e }]. */
export function notesIn(p, a, b, what = 'ev') {
  const out = [], T = p.song.beats * p.song.beat;
  for (let k = 0; k < PASSES; k++) for (const e of p.song[what]) { if (e.pass !== undefined && e.pass !== k) continue; const t = p.began + k * T + e.at * p.song.beat; if (t >= a && t < b) out.push({ t, e }); }
  return out;
}

// --- the sound
export function string(ctx, m) {
  const sr = ctx.sampleRate, f = 440 * 2 ** ((m - 69) / 12), P = sr / f - 0.5, n = Math.floor(P), fr = P - n, secs = 2.6, out = ctx.createBuffer(1, Math.round(sr * secs), sr), d = out.getChannelData(0), line = new Float32Array(n + 1);
  // (the pluck: noise dulled as by a fingertip, and struck a fifth of the way along)
  let seed = m * 7919 + 13; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x3fffffff) - 1; let lp = 0; const raw = Float32Array.from({ length: n + 1 }, () => (lp += 0.38 * (rnd() - lp)));
  const k = Math.round(n * 0.2); for (let i = 0; i <= n; i++) line[i] = raw[i] - 0.8 * raw[(i + k) % (n + 1)];
  const keep = Math.pow(0.001, 1 / (f * (m < 55 ? 1.9 : 1.2))); let i = 0, prev = 0, top = 0;
  for (let q = 0; q < d.length; q++) { const j = (i + 1) % (n + 1), x = line[i] * fr + line[j] * (1 - fr), y = keep * (0.5 * x + 0.5 * prev); prev = x; d[q] = x; line[i] = y; i = j; top = Math.max(top, Math.abs(x)); }
  for (let q = 0; q < d.length; q++) d[q] *= Math.min(1, q / 40, (d.length - q) / 2000) / (top || 1); return out;
}
const KEYS = { alto: [65, 70, 74, 78, 82], harp: [48, 54, 60, 66, 72, 78, 82] };   // (the recorded notes fetched: MIDI, as they sound)
class Music {
  constructor(level, samples = null, has = []) { this.level = level; this.samples = samples; this.drums = samples && has.includes('drum') ? samples : null; this.blown = samples && has.includes('recorder'); this.plucked = samples && has.includes('harp'); this.notes = { alto: {}, harp: {} }; this.hit = {}; this.on = true; this.want = 0; this.unlocked = false; this.sounds = new Map(); this.done = 0;
    const u = () => { this.unlocked = true; this.ctx?.resume(); }; this.unlock = u; addEventListener('pointerdown', u, { capture: true }); addEventListener('keydown', u, { capture: true }); }
  start() {
    const c = this.ctx = new AudioContext(), box = c.createBiquadFilter(), top = c.createBiquadFilter(), n = Math.round(c.sampleRate * 1.6), echo = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = echo.getChannelData(ch); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 3.5; }
    // (the lute's body: a low, broad resonance; its gut strings: little above 3 kHz)
    this.in = c.createGain(); box.type = 'peaking'; box.frequency.value = 210; box.Q.value = 0.9; box.gain.value = 5; top.type = 'lowpass'; top.frequency.value = 3200;
    this.out = c.createGain(); this.out.gain.value = 0; this.pan = c.createStereoPanner(); this.panLute = c.createStereoPanner(); this.panHarp = c.createStereoPanner(); for (const q of [this.panLute, this.panHarp]) q.connect(this.out); const room = this.room = c.createConvolver(), wet = c.createGain(), dry = c.createGain(); room.buffer = echo; wet.gain.value = 0.5; dry.gain.value = 0.45;
    this.in.connect(box).connect(top).connect(this.panLute); top.connect(dry).connect(room).connect(wet).connect(this.out); this.out.connect(c.destination);
    // (the drum: the alehouse's, scenes/castle/audio/minstrel; its knock lifted over its boom, which small loudspeakers hardly give: Dave, 26 Dec: "The drum still sounds quieter than the lute."; the left hand's
    //  taps are four from a recording Dave made, in turn, and not lifted so: the recording of a hand is a tambourine's, all jingles, which his drum has none of; Dave, 29 Dec: "I don't recognise the sound he is making with the left hand")
    if (this.drums) { this.skins = c.createGain(); this.skins.gain.value = 1.3; const knock = c.createBiquadFilter(); knock.type = 'highshelf'; knock.frequency.value = 300; knock.gain.value = 8; this.skins.connect(knock); knock.connect(this.pan); knock.connect(room); for (const [n, file] of [['low', 'low'], ['high', 'high'], ...[1, 2, 3, 4].map((k) => [`tap${k}`, `tap-${k}`])]) fetch(`${this.drums}drum-${file}.mp3`).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); }).then((a) => c.decodeAudioData(a)).then((b) => { this.hit[n] = b; }).catch((e) => console.warn('minstrels: drum', n, e)); }
    // (the recorder and the harp: a few of the alehouse's recordings each, the nearest one tuned)
    const side = (gain, to = this.pan, echoed = 0.6) => { const g = c.createGain(), w = c.createGain(); g.gain.value = gain; w.gain.value = echoed; g.connect(to); g.connect(w).connect(room); return g; }; this.pipe = side(0.36);   // (the recorder: half as strong again, Dave, 29 Dec: "make the flute a little louder")
    // (the harp: its recordings hold next to nothing over 300 Hz below middle C, so its clear part is lifted, and it rings in the hall)
    const clear = c.createBiquadFilter(); clear.type = 'highshelf'; clear.frequency.value = 900; clear.gain.value = 7; clear.connect(side(0.55, this.panHarp, 1)); this.harp = clear;
    for (const [on, n] of [[this.blown, 'alto'], [this.plucked, 'harp']]) if (on) for (const k of KEYS[n]) fetch(`${this.samples}${n}-${k}.mp3`).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.arrayBuffer(); }).then((a) => c.decodeAudioData(a)).then((b) => { this.notes[n][k] = b; }).catch((e) => console.warn('minstrels:', n, k, e));
    if (this.unlocked) c.resume();
  }
  /** One recorded note at `at` (the sound's clock): a blown one stops at its end, a plucked one rings on. */
  note(n, m, at, secs, strength) {
    const c = this.ctx, have = Object.keys(this.notes[n]); if (!have.length) return; let k = +have[0]; for (const x of have) if (Math.abs(x - m) < Math.abs(k - m)) k = +x;
    const s = c.createBufferSource(), g = c.createGain(); s.buffer = this.notes[n][k]; s.playbackRate.value = 2 ** ((m - k) / 12); s.connect(g).connect(n === 'alto' ? this.pipe : this.harp); s.start(at);
    if (n === 'alto') { const end = at + Math.max(0.08, secs * 0.9); g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(strength, at + 0.03); g.gain.setValueAtTime(strength, end); g.gain.setTargetAtTime(0, end, 0.035); s.stop(end + 0.3); }
    else { const ring = Math.min(s.buffer.duration / s.playbackRate.value, secs + 2); g.gain.setValueAtTime(strength, at); g.gain.setTargetAtTime(0, at + Math.max(0.1, ring - 0.4), 0.12); s.stop(at + ring); }
  }
  /** near: how much reaches the ear (0 to 1); pan: -1 the left .. 1 the right; apart: how far the harp is to the right of the lute, as heard (-1 .. 1). */
  update(now, near, pan, speaking, apart = 0) {
    const target = this.on ? this.level * near * (speaking ? 0.45 : 1) : 0; if (target > 0.001 && !this.ctx) this.start(); const c = this.ctx; if (!c) return;
    if (target > 0.001 && this.unlocked && c.state !== 'running') c.resume();
    if (target <= 0.001 && this.want <= 0.001 && c.state === 'running') { c.suspend(); return; }
    if (Math.abs(target - this.want) > 0.002) { this.want = target; this.out.gain.setTargetAtTime(target, c.currentTime, speaking ? 0.15 : 0.5); }
    this.pan.pan.setTargetAtTime(pan * 0.6, c.currentTime, 0.1); for (const [q, by] of [[this.panLute, -0.45], [this.panHarp, 0.45]]) q.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan * 0.6 + by * apart)), c.currentTime, 0.1); if (c.state !== 'running') return;
    const from = Math.max(this.done, now), to = now + 0.35; if (to <= from) return; this.done = to;
    if (this.drums) for (const { t, e } of notesIn(playing(now), from, to, 'hits')) {
      const tap = e.sound === 'hand', b = this.hit[tap ? `tap${1 + (Math.floor(t * 7) % 4)}` : e.sound]; if (!b) continue;
      const s = c.createBufferSource(), g = c.createGain(); s.buffer = b; g.gain.value = (tap ? 0.75 : e.sound === 'low' ? 0.9 : 0.6) * (0.85 + 0.2 * Math.abs(Math.sin(t * 57.3))) * (tap ? 1.3 : 1); s.connect(g);
      if (tap) { g.connect(this.pan); g.connect(this.room); } else g.connect(this.skins); s.start(c.currentTime + Math.max(0, t - now));
    }
    if (this.blown) for (const { t, e } of notesIn(playing(now), from, to, 'pipe')) this.note('alto', e.midi, c.currentTime + Math.max(0, t - now), e.len * playing(now).song.beat, 0.9 + 0.1 * Math.sin(t * 41.3));
    if (this.plucked) for (const { t, e } of notesIn(playing(now), from, to, 'harp')) this.note('harp', e.midi, c.currentTime + Math.max(0, t - now) + 0.01 * Math.abs(Math.sin(t * 73.1)), e.len * playing(now).song.beat, (e.hand === 'R' ? 0.8 : 0.65) * (0.9 + 0.15 * Math.sin(t * 57.9)));
    for (const { t, e } of notesIn(playing(now), from, to)) {
      const s = c.createBufferSource(), g = c.createGain(); if (!this.sounds.has(e.midi)) this.sounds.set(e.midi, string(c, e.midi)); s.buffer = this.sounds.get(e.midi);
      const w = Math.abs(Math.sin(t * 91.7)); g.gain.value = (e.bass ? 0.42 : 0.5) * (0.85 + 0.2 * w); s.connect(g).connect(this.in); s.start(c.currentTime + Math.max(0, t - now) + 0.012 * w);
      const s2 = c.createBufferSource(), g2 = c.createGain(); s2.buffer = s.buffer; s2.detune.value = 7; g2.gain.value = g.gain.value * 0.6; s2.connect(g2).connect(this.in); s2.start(c.currentTime + Math.max(0, t - now) + 0.012 * w + 0.014);   // (the pair's other string, a hair sharp and after it)
    }
  }
  stop() { removeEventListener('pointerdown', this.unlock, { capture: true }); removeEventListener('keydown', this.unlock, { capture: true }); this.ctx?.close(); this.ctx = null; }
}

// --- how the lute is held: its place before the player (display frame: the figure at the origin, x to its left, y up, z forward), its neck up to the left
const HOLD = { o: [-0.17, 1.075, 0.235], y: norm([0.885, 0.44, 0.1]), z: norm([-0.02, 0.1, 1]) };
const FRETS = LUTE.nut - LUTE.bridge, fretAt = (f) => LUTE.nut - FRETS * (1 - 2 ** (-f / 12));
/** One arm, its wrist to H, its elbow on the side of `pole` from the line of shoulder and wrist. */
function armTo(rig, s, H, pole) {
  const b = rig.b; let W = rig.fk(); const S = rig.at(W, b[`${s}UpperArm`]), E = rig.at(W, b[`${s}Forearm`]), h = rig.at(W, b[`${s}Hand`]), L1 = Math.hypot(...sub(E, S)), L2 = Math.hypot(...sub(h, E));
  const v = sub(H, S), D = Math.min(Math.hypot(...v), (L1 + L2) * 0.995), u = norm(v), p = norm(sub(pole, mul(u, dot(pole, u)))), a = (L1 * L1 - L2 * L2 + D * D) / (2 * D), q = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  rig.aim(W, b[`${s}UpperArm`], b[`${s}Forearm`], add(add(S, mul(u, a)), mul(p, q))); W = rig.fk(); rig.aim(W, b[`${s}Forearm`], b[`${s}Hand`], add(S, mul(u, D)));
}
/** The lute player's pose at the server's time now (s): puts the arms and fingers, and leaves the lute's frame in st.frame. */
function luteist(rig, now, dt, st) {
  const p = playing(now), rest = p.at > p.long + 0.6, T = p.song.beats * p.song.beat, beat = p.at / p.song.beat, k = 1 - Math.exp(-dt * 9);
  // the note now, and the one before it on each hand's part
  let cur = null, bass = null, next = null; const base = rest ? 0 : Math.floor(p.at / T) * T, tt = p.at - base;
  if (!rest) for (const e of p.song.ev) { if (e.pass !== undefined && e.pass !== Math.floor(p.at / T)) continue; const t = e.at * p.song.beat; if (t <= tt) { if (e.bass) bass = e; else cur = e; } else if (!e.bass) { next = e; break; } }
  // the body: a little sway with the tune, the weight from foot to foot
  const w = (st.w = (st.w ?? 0) + ((rest ? 0 : 1) - (st.w ?? 0)) * (1 - Math.exp(-dt * 1.5))); rig.twist(0.05 * Math.sin(beat * Math.PI / 6) * w - 0.05, 0.03);
  const W = rig.fk(), chest = rig.at(W, rig.b.spine2); st.chest ??= chest; const drift = mul(sub(chest, st.chest), 0.8);
  const size = chest[1] / 1.3, Y = HOLD.y, Z = norm(sub(HOLD.z, mul(Y, dot(HOLD.z, Y)))), X = cross(Y, Z), O = add([HOLD.o[0], HOLD.o[1] + (size - 1) * 1.1, HOLD.o[2]], drift);
  st.frame = { o: O, x: X, y: Y, z: Z }; const at = (x, y, z) => add(O, add(add(mul(X, x), mul(Y, y)), mul(Z, z)));
  const string = (c, y) => { const [a, b] = LUTE.courses[c], u = (y - LUTE.bridge) / FRETS; return a + (b - a) * u; };
  // the head: down at the left hand for a while, then out over the hall
  const eye = (st.eye = (st.eye ?? 0) + (((now * 0.11) % 1 < 0.45 && !rest ? 1 : 0) - (st.eye ?? 0)) * (1 - Math.exp(-dt * 2))), far = [1.2 * Math.sin(now * 0.13), 0.9, 6];
  rig.look(add(mul(at(0, 0.5, 0), eye), mul(far, 1 - eye)), dt, 3);
  // the left hand: under the neck, its thumb behind, moved along to the fret (its first finger there or just below)
  const want = cur ? Math.max(1, Math.min(6, (cur.fret || st.fret || 2) - (cur.fret > 2 ? 1 : 0))) : 2; st.fret = (st.fret ?? 2) + (want - (st.fret ?? 2)) * k; const f0 = st.fret, hy = fretAt(f0 + 1.3);
  const lead = { along: add(add(mul(X, -0.66), mul(Z, 0.72)), mul(Y, 0.16)), palm: add(mul(Z, -0.66), mul(X, -0.72)) };
  armTo(rig, 'L', at(0.098, hy - 0.018, -0.03), [0.45, -1, -0.25]); rig.orientHand('L', lead.along, lead.palm); rig.openHand('L');
  for (let f = 1; f <= 4; f++) {
    const fr = f0 + f - 1, y = fretAt(fr) - 0.35 * (fretAt(fr) - fretAt(fr + 1)) + 0.004, on = cur && cur.fret > 0 && Math.round(cur.fret - f0) === f - 1 ? 1 : 0, u = ((st.press ??= [0, 0, 0, 0, 0])[f] += (on - st.press[f]) * (1 - Math.exp(-dt * 22)));
    const c = on ? cur.course : (st.course?.[f] ?? 1); (st.course ??= {})[f] = c; rig.fingerTo('L', f, at(string(c, y) - 0.004 * (1 - u), y, 0.012 + 0.016 * (1 - u)), 1, 5);
  }
  rig.fingerTo('L', 0, at(-0.006, hy + 0.012, -0.034), 1, 5);
  // the right hand: over the lower edge, across the strings between the rose and the bridge; the first finger and the thumb pluck
  const py = 0.205 * LUTE.len, ry = py + (st.bob = (st.bob ?? 0) * 0.9), idle = 0.02 * (1 - w); armTo(rig, 'R', at(-0.082, ry - 0.075, 0.068 + idle), [-0.9, -0.35, -0.5]);
  rig.orientHand('R', add(add(mul(Y, 0.7), mul(X, 0.62)), mul(Z, -0.22)), add(mul(Z, -1), mul(X, -0.15))); rig.openHand('R');
  const pluck = (e, on) => { if (!e || rest) return 0; const d = tt - e.at * p.song.beat; return d < 0.16 ? smooth(d / 0.05) * (1 - smooth((d - 0.06) / 0.1)) : 0; };
  const soon = next ? smooth(1 - (next.at * p.song.beat - tt) / 0.12) : 0, a = pluck(cur), b = pluck(bass), ci = (st.ci = (st.ci ?? 1) + (((soon > 0.3 ? next : cur)?.course ?? 1) - (st.ci ?? 1)) * (1 - Math.exp(-dt * 25)));
  const xi = LUTE.courses[0][0] - ci * 0.024 * 0.9, xt = LUTE.courses[Math.min(3, bass?.course ?? 3)][0];
  rig.fingerTo('R', 1, at(xi - 0.004 - 0.013 * a, py + 0.012, 0.013 + 0.012 * a + 0.006 * (1 - w)), 1, 5); rig.fingerTo('R', 2, at(xi + 0.02 - 0.004 * a, py - 0.004, 0.019), 1, 4); rig.fingerTo('R', 3, at(0.052, py - 0.018, 0.016), 1, 4); rig.fingerTo('R', 4, at(0.082, py - 0.03, 0.007), 1, 4);
  rig.fingerTo('R', 0, at(xt - 0.004 + 0.014 * b, py + 0.045, 0.014 + 0.008 * b), 1, 5);
}
/** The drummer's: the drum on its strap at his belt, the stick in his right hand, his left hand's fingers on the near edge of the skin. */
function drummer(rig, now, dt, st) {
  const p = playing(now), hits = p.song.hits, T = p.song.beats * p.song.beat, on = hits.length && p.at < p.long + 0.4, beat = p.at / p.song.beat, w = (st.w = (st.w ?? 0) + ((on ? 1 : 0) - (st.w ?? 0)) * (1 - Math.exp(-dt * 2.5)));
  rig.twist(0.04 * Math.sin(beat * Math.PI / 6) * w, 0.03); const W = rig.fk(), chest = rig.at(W, rig.b.spine2); st.chest ??= chest;
  const drift = mul(sub(chest, st.chest), 0.85), { x: X, y: Y, z: Z } = SLUNG, bob = -0.004 * w * Math.max(0, Math.cos(beat * Math.PI * 2 / 3)), O = add(add(SLUNG.o, drift), [0, bob, 0]); st.frame = { o: O, x: X, y: Y, z: Z };
  const skin = add(O, mul(Y, DRUM.h)), at = (x, y, z) => add(skin, add(add(mul(X, x), mul(Y, y)), mul(Z, z)));
  // how far each hand is raised off the skin (0: on it): down at its stroke, up again behind it, higher before a strong one
  const lift = (hand) => {
    if (!on) return 0; const base = Math.floor(p.at / T) * T, tt = p.at - base; let last = -9, next = 9, strong = false;
    for (const h of hits) { if (h.hand !== hand) continue; const t = h.at * p.song.beat; if (t <= tt) last = t; else { next = t; strong = h.sound === 'low'; break; } }
    const top = strong ? 1 : 0.62, since = tt - last, to = next - tt; return Math.min(top * smooth(since / 0.2), top * smooth(to / 0.13));
  };
  const eye = (st.eye = (st.eye ?? 0) + (((now * 0.09) % 1 < 0.35 ? 1 : 0) - (st.eye ?? 0)) * (1 - Math.exp(-dt * 2))), mate = st.mate ?? [0.6, 1.4, 6], far = [1.4 * Math.sin(now * 0.11 + 2), 1.0, 6]; rig.look(add(mul(mate, eye), mul(far, 1 - eye)), dt, 3);
  // the right: a fist round the stick, palm down, its thumb's side toward the drum; the stick turns up with the wrist
  const rest = 1 - w, up = lift('R') * w, hit = at(-0.015, 0.0045, 0.02), a = up * 0.85, along = norm([0.42, -0.1, 0.9]), d0 = norm([0.93, -0.3 + 0.06 * rest, -0.2]), side = norm(cross(along, d0)), dir = norm(add(mul(d0, Math.cos(a)), mul(norm(sub([0, 1, 0], mul(d0, d0[1]))), Math.sin(a))));
  const grip = add(sub(hit, mul(d0, 0.2)), [0, 0.045 * up, 0]), palm = norm(cross(along, dir)), down = palm[1] < 0 ? palm : mul(palm, -1); void side;
  armTo(rig, 'R', sub(sub(grip, mul(along, 0.078)), mul(down, 0.026)), [-0.8, -0.7, -0.4]); rig.orientHand('R', along, down); rig.openHand('R'); rig.grip('R', 0.93);
  const V = rig.fk(), H = rig.holdAxis('R', V), g = H ? H.grip : grip, yy = dir, zz = norm(cross(yy, [0, 0, 1])), xx = cross(yy, zz); st.frame2 = { o: sub(g, mul(yy, 0.055)), x: xx, y: yy, z: zz };
  // the left: over the rim, its fingers on the skin
  const ul = lift('L') * w, la = 0.45 * ul, lal = norm(add(mul([-0.8, -0.12, 0.45], Math.cos(la)), mul([0, 1, 0], Math.sin(la)))), lp = norm(sub([0, -1, 0], mul(lal, -lal[1])));
  armTo(rig, 'L', add(sub(at(0.045, 0.012, 0.0), mul(lal, 0.165)), [0, 0.02 + 0.03 * ul, 0]), [0.8, -0.8, -0.4]); rig.orientHand('L', lal, lp); rig.openHand('L');
  for (let f = 1; f <= 4; f++) rig.fingerTo('L', f, at(0.045 + 0.007 * Math.abs(f - 2) + 0.02 * ul, 0.008 + 0.085 * ul, 0.035 - 0.021 * (f - 1)), 1, 4);
}
/** This pass's notes of a part about now: the last begun and the next, with their times in this pass (s), and the time in it. */
function about(p, what, test = () => true) {
  const T = p.song.beats * p.song.beat, k = Math.min(PASSES - 1, Math.floor(p.at / T)), tt = p.at - k * T; let last = null, next = null;
  if (p.at < p.long) for (const e of p.song[what]) { if ((e.pass !== undefined && e.pass !== k) || !test(e)) continue; if (e.at * p.song.beat <= tt) last = e; else { next = e; break; } }
  // (the first of the next time through)
  if (!next && p.at < p.long && k < PASSES - 1) { const e = p.song[what].find((q) => (q.pass === undefined || q.pass === k + 1) && test(q)); if (e) return { last, next: e, tt, to: T - tt + e.at * p.song.beat }; }
  return { last, next, tt, to: next ? next.at * p.song.beat - tt : 99 };
}
/** The recorder player's: the mouthpiece at the lips, the recorder down and forward from them, a hand on each side of it, the fingers on the holes the note stops. */
const STEPS = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6];                 // (a semitone above the lowest note: how many holes up)
function piper(rig, now, dt, st) {
  const p = playing(now), { last, next, tt, to } = about(p, 'pipe'), sounding = last && tt < last.at * p.song.beat + last.len * p.song.beat + 0.05, busy = sounding || to < 1.6, beat = p.at / p.song.beat;
  // (up to the lips a moment before her notes; lowered while she has none)
  const w = (st.w = (st.w ?? 0) + ((busy ? 1 : 0) - (st.w ?? 0)) * (1 - Math.exp(-dt * 4))), up = smooth(w); rig.twist(0.045 * Math.sin(beat * Math.PI / 6) * w, 0.03);
  const far = [1.0 * Math.sin(now * 0.1 + 1), 0.95, 6], down = [0.12, 0.7, 2.2]; rig.look(add(mul(down, up * 0.75), mul(far, 1 - up * 0.75)), dt, 3);
  const W = rig.fk(), F = rig.faceDir(W), h = norm([F[0], 0, F[2]]), lips = add(rig.facePoint(W), [F[0] * 0.018, -0.072 + F[1] * 0.018, F[2] * 0.018]), sink = 0.7 + 0.05 * Math.sin(beat * Math.PI / 3) * w + 0.25 * (1 - up);
  const Y = norm([-h[0] * Math.cos(sink), Math.sin(sink), -h[2] * Math.cos(sink)]), X = norm([h[2], 0, -h[0]]), Z = cross(X, Y), mouth = add(lips, mul([h[0] * 0.09, -0.2, h[2] * 0.09], 1 - up)), O = sub(mouth, mul(Y, RECORDER.len - 0.012)); st.frame = { o: O, x: X, y: Y, z: Z };
  const at = (x, y, z) => add(O, add(add(mul(X, x), mul(Y, y)), mul(Z, z))), H = RECORDER.holes;
  const note = sounding || to > 0.12 ? last : next, s = note ? Math.max(0, note.midi - 65) : 0, shut = !busy || !note ? 7 : 7 - (STEPS[s % 12] % 7), press = (st.press ??= new Array(7).fill(1));
  for (let i = 0; i < 7; i++) press[i] += ((6 - i < shut ? 1 : 0) - press[i]) * (1 - Math.exp(-dt * 24));                  // (from the top hole down)
  for (const [side, sg, first, n, mid] of [['L', 1, 6, 3, H[5]], ['R', -1, 3, 4, (H[1] + H[2]) / 2]]) {
    const along = norm(add(add(mul(X, -0.86 * sg), mul(Z, 0.4)), mul(Y, 0.12))), palm = norm(add(mul(X, -0.42 * sg), mul(Z, -0.9)));
    armTo(rig, side, at(0.128 * sg, mid - 0.012, 0.0), [0.42 * sg, -1, -0.1]); rig.orientHand(side, along, palm); rig.openHand(side);
    for (let f = 1; f <= n; f++) { const k = first - (f - 1); rig.fingerTo(side, f, at(0.002 * sg, H[k], 0.0195 + 0.016 * (1 - press[k])), 1, 6); }
    if (n === 3) rig.fingerTo(side, 4, at(0.012 * sg, H[3] + 0.004, 0.034), 1, 4);
    rig.fingerTo(side, 0, at(0.004 * sg, mid + 0.012, -0.021), 1, 6);
  }
}
/** The harper's: the harp on its stool at her right shoulder, a hand on each side of the strings, the left on the long ones. */
const HARPED = { o: [-0.13, 0, 0.385], lean: 0.05 };
function harper(rig, now, dt, st) {
  const p = playing(now), beat = p.at / p.song.beat, on = p.at < p.long, w = (st.w = (st.w ?? 0) + ((on ? 1 : 0) - (st.w ?? 0)) * (1 - Math.exp(-dt * 2)));
  rig.twist(-0.06 + 0.02 * Math.sin(beat * Math.PI / 6) * w, 0.05);
  const c = Math.cos(HARPED.lean), s = Math.sin(HARPED.lean), X = [0, -s, -c], Y = [0, c, -s], Z = [1, 0, 0]; st.frame = { o: HARPED.o, x: X, y: Y, z: Z }; const at = ([x, y, z]) => add(HARPED.o, add(add(mul(X, x), mul(Y, y)), mul(Z, z)));
  const eye = (st.eye = (st.eye ?? 0) + (((now * 0.1) % 1 < 0.6 && on ? 1 : 0) - (st.eye ?? 0)) * (1 - Math.exp(-dt * 2))), far = [2.6 + 1.2 * Math.sin(now * 0.12), 1.0, 6]; rig.look(add(mul(at([0.02, 0.95, 0.05]), eye), mul(far, 1 - eye)), dt, 3);
  for (const [side, sg, idle, high] of [['L', 1, 6, 1.07], ['R', -1, 15, 1.22]]) {
    const { last, next, tt, to } = about(p, 'harp', (e) => e.hand === side), since = last ? tt - last.at * p.song.beat : 9, want = to < 0.3 && since > 0.12 ? next : since < 1.2 ? last : next ?? last;
    const K = ((st.at ??= {})[side] = (st.at[side] ?? idle) + ((want ? harpString(want.midi) : idle) - (st.at[side] ?? idle)) * (1 - Math.exp(-dt * 14))), y = high + 0.006 * (K - idle);
    // (the string plucked: the finger on it, drawn in towards the palm and off it, and back)
    const go = since < 0.22 ? smooth(since / 0.05) * (1 - smooth((since - 0.08) / 0.14)) : 0, base = onString(K, y), hold = 0.012 * (1 - w);
    const along = norm([-0.42 * sg, -0.12, 0.9]), palm = norm([-0.9 * sg, -0.1, -0.42]);
    armTo(rig, side, add(at(base), [sg * (0.075 + hold), -0.02 + 0.006 * go, -0.135]), [0.95 * sg, -0.55, -0.3]); rig.orientHand(side, along, palm); rig.openHand(side);
    const tip = (i, dy, off) => { const q = at(onString(K + i, y + dy)); return add(q, [sg * off, 0, 0]); };
    rig.fingerTo(side, 1, add(tip(0, 0, 0.009 + 0.012 * go), [0, 0, -0.022 * go]), 1, 6); rig.fingerTo(side, 2, tip(-1, -0.022, 0.012), 1, 5); rig.fingerTo(side, 3, tip(-2, -0.045, 0.015), 1, 5); rig.fingerTo(side, 4, add(tip(-2, -0.07, 0.035), [0, 0, -0.02]), 1, 4);
    rig.fingerTo(side, 0, tip(2, 0.035, 0.012), 1, 5);
  }
}
const POSES = { lute: luteist, drum: drummer, recorder: piper, harp: harper }, WORN = { drum: ['slung-drum', 'drumstick'] };

const RAD = Math.PI / 180;
/** The minstrels of a world. page: { renderer, model(), now() (ms, the server's), figure(id, spec), site() }. */
export class Minstrels {
  static async load(desc, page) { const m = new Minstrels(desc, page); await loadInstruments([...new Set([...(desc.players || []), ...(desc.still || [])].map((p) => p.instrument))]); return m; }
  constructor(desc, page) {
    this.desc = desc; this.page = page; this.up = false; this.music = new Music(desc.level ?? 0.3, desc.samples ? new URL(`../../../${desc.samples}`, import.meta.url).href : null, (desc.players || []).map((p) => p.instrument));
    const o = page.site()?.objects?.find((q) => q.id === desc.building), yaw = (o?.yaw ?? 0) * RAD, c = Math.cos(yaw), s = Math.sin(yaw), [W, D] = o?.size ?? [0, 0], floor = page.model()?.nav?.support((o?.at[0] ?? 0), (o?.at[1] ?? 0), 1.5) ?? 0.15;
    const world = ([x, y, z]) => { const a = x - W / 2, b = z - D / 2; return [(o?.at[0] ?? 0) + c * a + s * b, floor + y, (o?.at[1] ?? 0) - s * a + c * b]; };
    this.players = (desc.players || []).map((p, i) => ({ ...p, id: `minstrel:${i}`, pos: world(p.at), dir: (p.yaw || 0) * RAD + yaw, st: {} }));
    this.still = (desc.still || []).map((p, i) => ({ ...p, id: `minstrel:still:${i}`, pos: world(p.at), dir: (p.yaw || 0) * RAD + yaw }));
    this.pos = this.players[0]?.pos ?? null; [this.lute, this.harp] = ['lute', 'harp'].map((n) => this.players.find((p) => p.instrument === n)?.pos);
    // (nobody walks through a player)
    for (const p of this.players) page.model()?.nav?.walls?.push({ a: [p.pos[0], p.pos[2]], b: [p.pos[0], p.pos[2]], r: 0.24, y0: p.pos[1] + 0.05, y1: p.pos[1] + 1.8 });
  }
  props() {
    const out = [], lights = (p) => this.page.model()?.lightsAt?.(p)?.lights ?? null;
    const away = new Float32Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, -50, 0, 1]);
    for (const p of [...this.players, ...this.still]) {
      const cy = Math.cos(p.dir), sy = Math.sin(p.dir), ct = Math.cos((p.tilt || 0) * RAD), st = Math.sin((p.tilt || 0) * RAD), x = [cy, 0, -sy], f = [sy, 0, cy];
      // (tilt: leaning back from its front; at 90 it lies on its back)
      if (p.st && WORN[p.instrument]) { WORN[p.instrument].forEach((n, i) => out.push(primitive(i ? `${p.id}:${i}` : p.id, instrumentMesh(n), { matrix: away, lights: lights(add(p.pos, [0, 1, 0])), twoSided: true }))); continue; }
      const M = p.st ? away : new Float32Array([...x, 0, -f[0] * st, ct, -f[2] * st, 0, f[0] * ct, st, f[2] * ct, 0, ...p.pos, 1]);
      out.push(primitive(p.id, instrumentMesh(p.instrument), { matrix: M, image: instrumentImage(p.instrument), lights: lights(add(p.pos, [0, 1, 0])), twoSided: true }));
    }
    return out;
  }
  set on(v) { this.music.on = v; }
  /** What reaches my ear: in their room, the louder the nearer; elsewhere faintly, by the way round; and their figures, from when I first come in. */
  sound(now) {
    const page = this.page, at = this.pos; if (!at) return;
    const ear = page.ear(), R0 = ear && (this.room ??= page.heard.roomAt(at)), R1 = ear && (page.heard.roomAt(ear) || page.heard.roomAt([ear[0], ear[1] - 1, ear[2]])), inRoom = !!(R0 && R1 && R0.building === R1.building && R0.name === R1.name && R0.storey === R1.storey);
    const d = !ear ? 1e9 : inRoom ? Math.hypot(at[0] - ear[0], at[1] - ear[1], at[2] - ear[2]) : page.heard.over(at, ear, R0, now / 1000), f = page.facing(), l = Math.hypot(...f) || 1;
    this.play({ inRoom, near: inRoom ? 0.35 + 0.65 / (1 + (d / 8) ** 2) : d < 22 ? 0.3 * (1 - d / 22) : 0, pan: ear ? ((ear[0] - at[0]) * f[1] - (ear[2] - at[2]) * f[0]) / l / Math.max(2, d) : 0, speaking: page.speaking(), apart: ear && this.lute && this.harp ? Math.max(-1, Math.min(1, 3 * ((ear[0] - this.harp[0]) * f[1] - (ear[2] - this.harp[2]) * f[0] - (ear[0] - this.lute[0]) * f[1] + (ear[2] - this.lute[2]) * f[0]) / l / 1.5)) : 0 });
  }
  /** Each frame. inRoom: I am in their room; near, pan: what reaches my ear, and from which side. */
  play({ inRoom, near, pan, speaking, apart }) {
    const now = this.page.now() / 1000;
    if (inRoom && !this.up) { this.up = true; for (const p of this.players) this.page.figure(p.id, { body: p.body, pos: p.pos, yaw: p.dir, pose: (av, d) => this.#pose(p, av, d), drawn: (av) => this.#draw(p, av) }); }
    this.music.update(now, near, pan, speaking, apart);
  }
  #pose(p, av, dt) { POSES[p.instrument]?.(av.rig, this.page.now() / 1000, dt, p.st); }
  #draw(p, av) { [p.st.frame, p.st.frame2].forEach((F, i) => { if (F) this.page.renderer.setDrawMatrix(i ? `${p.id}:${i}` : p.id, multiply(av.matrix, new Float32Array([...F.x, 0, ...F.y, 0, ...F.z, 0, ...F.o, 1]))); }); }
  remove() { if (this.up) for (const p of this.players) this.page.figure(p.id, null); this.music.stop(); }
}

/** The part (js/world-parts.js): settings { building, level, samples, players, still }. */
export default async function minstrels(settings, page) { const m = await Minstrels.load(settings, page); globalThis.__minstrels = m; return m; }
