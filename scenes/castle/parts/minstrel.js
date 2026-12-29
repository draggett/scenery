/**
 * A minstrel in the castle's alehouse (Dave, 22 Dec: "Is there any suitable medieval music we could consider for the
 * alehouse to blend in at quiet level with the crowd noise and the fire crackling", then "Play the tunes ourselves").
 * - Medieval tunes (scenes/castle/parts/minstrel-tunes.js) played note by note on recorded instruments: alto and soprano recorders, a
 *   plucked psaltery, a folk harp for a drone under the tune and a frame drum, from the Versilian Community Sample Library
 *   (CC0; scenes/castle/manifest.json), each note the nearest recorded one, tuned to the pitch.
 * - A tune two or three times through, the instruments taking turns, then a pause while the minstrel rests, then
 *   another, shuffled. A little unevenness in time and strength, as a player's.
 * - Part of the alehouse's sound (scenes/castle/parts/alehouse-sound.js): its room, its echo and its music button.
 */
import { TUNES, notesOf, midi, shuffled } from './minstrel-tunes.js';

const KEYS = {                     // the recorded notes (MIDI, as they sound), file `${name}-${key}.mp3`
  alto: [65, 68, 70, 72, 74, 76, 78, 80, 82, 84, 86, 88],
  soprano: [72, 74, 76, 78, 80, 82, 84, 86, 88, 90, 91, 94, 96],
  psaltery: [70, 72, 74, 76, 78, 80, 82, 84, 86, 88, 90],
  harp: [48, 52, 54, 56, 58, 60, 62, 64, 66, 68, 70, 72, 74, 76, 78, 80, 82],
  drum: ['low', 'low-muted', 'high', 'high-muted', 'hand', 'shake']
};
// how loud each is against the others, and whether its note is held (a wind) or rings on (a string)
const VOICE = { alto: { gain: 0.55, held: true }, soprano: { gain: 0.38, held: true }, psaltery: { gain: 0.6 }, harp: { gain: 0.32 }, drum: { gain: 0.3 } };
const UP = 12;                     // (the tunes sound an octave above the score, as on recorders)
const rnd = (a, b) => a + Math.random() * (b - a);

export function minstrel(ctx, dest, { base, level = 0.35, pan = 0.35 }) {
  const buf = {}, out = ctx.createGain(), p = ctx.createStereoPanner();
  out.gain.value = level; p.pan.value = pan; out.connect(p).connect(dest);
  let ready = false, err = '', queue = [], next = 0, playing = null, played = 0, round = Math.floor(Math.random() * 1e6), order = [];

  // the samples, fetched once, at the start
  (async () => {
    try {
      await Promise.all(Object.entries(KEYS).flatMap(([name, keys]) => keys.map(async (k) => {
        const r = await fetch(`${base}${name}-${k}.mp3`); if (!r.ok) throw new Error(`${name}-${k}: HTTP ${r.status}`);
        (buf[name] ??= {})[k] = await ctx.decodeAudioData(await r.arrayBuffer());
      })));
      ready = true; next = ctx.currentTime + rnd(2, 6);
    } catch (e) { err = e.message; }
  })();

  /** One note: the nearest recorded one, tuned; a held one stops at its end, a plucked one rings on and dies away. */
  function note(name, m, t, secs, strength = 1) {
    const keys = KEYS[name]; let k = keys[0];
    for (const x of keys) if (Math.abs(x - m) < Math.abs(k - m)) k = x;
    const s = ctx.createBufferSource(); s.buffer = buf[name][k]; s.playbackRate.value = Math.pow(2, (m - k) / 12);
    const g = ctx.createGain(), v = VOICE[name].gain * strength;
    if (VOICE[name].held) {
      const end = t + Math.max(0.08, secs * 0.92);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.025); g.gain.setValueAtTime(v, end); g.gain.setTargetAtTime(0, end, 0.035);
      s.start(t); s.stop(end + 0.3);
    } else {
      const ring = Math.min(s.buffer.duration / s.playbackRate.value, secs + 2.5);
      g.gain.setValueAtTime(v, t); g.gain.setTargetAtTime(0, t + ring - 0.4, 0.12);
      s.start(t); s.stop(t + ring);
    }
    s.connect(g).connect(out);
  }
  function hit(name, t, strength = 1) {
    const s = ctx.createBufferSource(); s.buffer = buf.drum[name];
    const g = ctx.createGain(); g.gain.value = VOICE.drum.gain * strength; s.connect(g).connect(out); s.start(t);
  }

  /** A tune's events from time t0, each pass through with its own instruments: [{ t, play() }], and when it ends. */
  function arrange(tune, t0) {
    const { notes, beats } = notesOf(tune), B = tune.beat * rnd(0.95, 1.05), ev = [];
    const passes = tune.passes;
    passes.forEach((who, i) => {
      const start = t0 + i * beats * B;
      for (const n of notes) {
        if (n.midi === null) continue;
        const t = start + n.at * B + rnd(-0.008, 0.008), first = Math.abs(((n.at - tune.pickup) % tune.bar + tune.bar) % tune.bar) < 1e-6;
        who.forEach((name, j) => ev.push({ t: t + j * 0.012, play: (at) => note(name, n.midi + UP, at, n.len * B, (j ? 0.6 : 1) * (first ? 1 : 0.85) * rnd(0.9, 1.05)) }));
      }
      // the drone: the harp's root and fifth at each bar (or every 2 beats), softly
      if (tune.drone) {
        const [r, f] = tune.drone.map(midi), step = tune.bar >= 4 ? tune.bar / 2 : tune.bar;
        for (let b = tune.pickup; b < beats - 0.5; b += step) {
          const t = start + b * B;
          ev.push({ t, play: (at) => note('harp', r, at, step * B, 0.9) }, { t: t + 0.03, play: (at) => note('harp', f, at, step * B, 0.6) });
        }
      }
      if (tune.drum) for (let b = tune.pickup, k = 0; b < beats - 0.5; b++, k++) {
        const h = tune.drum[k % tune.drum.length]; if (h === '-') continue;
        ev.push({ t: start + b * B + rnd(-0.006, 0.006), play: (at) => hit(h, at, rnd(0.8, 1.05)) });
      }
    });
    ev.sort((a, b) => a.t - b.t);
    return { ev, end: t0 + passes.length * beats * B };
  }

  return {
    /** Called often (a few times a second at least): plays what falls due in the next half second. */
    schedule() {
      if (!ready) return;
      const now = ctx.currentTime;
      if (!playing && now >= next - 0.3) {
        if (!order.length) order = shuffled(round++);          // (every tune once before any comes again: 29 Dec)
        const i = order.shift(); played++;
        const a = arrange(TUNES[i], Math.max(now + 0.05, next)); playing = TUNES[i].name; queue = a.ev; next = a.end + rnd(12, 30);   // (then a rest)
      }
      // (fallen behind, as after the page was hidden: what is past is dropped, not played in a heap)
      while (queue.length && queue[0].t < now - 0.05) queue.shift();
      while (queue.length && queue[0].t < now + 0.5) { const e = queue.shift(); e.play(Math.max(e.t, now)); }
      if (!queue.length) playing = null;
    },
    /** For tests: when the samples are in. */
    loaded: async () => { while (!ready && !err) await new Promise((r) => setTimeout(r, 50)); if (err) throw new Error(err); },
    /** For tests: the whole of tune i, from time t0 at once (as into an OfflineAudioContext); returns when it ends. */
    tune(i, t0 = 0.1) { const a = arrange(TUNES[i], t0); for (const e of a.ev) e.play(e.t); return a.end; },
    state: () => ({ ready, playing, played, nextIn: +(next - ctx.currentTime).toFixed(1), error: err })
  };
}
