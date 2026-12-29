/**
 * The murmur of talk and cups in the castle's alehouse (Dave, 20 Dec: "Add the murmur of talk and cups to the alehouse").
 * - Made in Web Audio, nothing to download, as the hearths' crackle (js/fire-sound.js):
 *   - talk: a few voices, men's and women's, each a buzz at its own pitch through three vowel filters that move from
 *     syllable to syllable, in phrases with pauses between, the pitch rising and falling; now and then a laugh. Kept
 *     below 2 kHz and given the room's echo, so that it is a murmur, no words in it;
 *   - cups: earthen cups and wooden bowls set down on the boards (a knock and a short ring), now and then two touched
 *     together, and a pewter jug's brighter clink.
 * - Heard in its room (scene.json world.parts "alehouse-sound" { building, room, level }), faintly through an open door by the way round
 *   (heardOver, as for voices), not through a closed one.
 * - Now and then a minstrel plays (scenes/castle/parts/minstrel.js; scene.json world.murmur.minstrel { samples, level }).
 * - Follows the music button (on unless turned off), quieter while someone speaks; started on a tap or key press
 *   (browsers allow no sound before one), suspended while out of hearing.
 */
import { minstrel } from './minstrel.js';

const LEVEL = 0.3, DUCKED = 0.45, REACH = 10;      // gain in the room; the share left while someone speaks; m past the room

// vowels' first three formants (Hz), for a man's voice; a woman's are some 15% higher
const VOWELS = [[730, 1090, 2440], [530, 1840, 2480], [270, 2290, 3010], [570, 840, 2410], [300, 870, 2240], [500, 1500, 2500], [660, 1700, 2400]];
const rnd = (a, b) => a + Math.random() * (b - a);

function noiseBuffer(ctx, secs) {
  const n = Math.round(ctx.sampleRate * secs), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}
/** A room's echo: a second of noise dying away, a little different in each ear. */
function echo(ctx, secs = 1.1) {
  const n = Math.round(ctx.sampleRate * secs), buf = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) { const d = buf.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3); }
  return buf;
}

export function alehouseSound({ heard, level = LEVEL, music = null }) {
  let ctx = null, master = null, talk = null, cups = null, white = null, on = true, unlocked = false, want = 0, err = '', heardAt = 0;
  let voices = [], nextCup = 0, player = null;
  const unlock = () => { unlocked = true; ctx?.resume(); };
  addEventListener('pointerdown', unlock, { capture: true }); addEventListener('keydown', unlock, { capture: true });

  function start() {
    if (ctx) return;
    try {
      ctx = new AudioContext();
      master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination);
      const room = ctx.createConvolver(); room.buffer = echo(ctx); const wet = ctx.createGain(); wet.gain.value = 0.45;
      room.connect(wet).connect(master);
      // the talk: below 2 kHz, so no words are heard, into the room and straight to the ear
      talk = ctx.createBiquadFilter(); talk.type = 'lowpass'; talk.frequency.value = 1900; talk.Q.value = 0.5;
      const tg = ctx.createGain(); tg.gain.value = 0.55; talk.connect(tg); tg.connect(master); tg.connect(room);
      cups = ctx.createGain(); cups.gain.value = 0.5; cups.connect(master); cups.connect(room);
      white = noiseBuffer(ctx, 1);
      const kinds = ['m', 'm', 'm', 'f', 'm', 'f', 'm'];
      voices = kinds.map((k, i) => voice(k, (i / (kinds.length - 1)) * 1.4 - 0.7));
      // the minstrel: straight to the ear and into the room, as the cups
      if (music?.samples) { const mg = ctx.createGain(); mg.connect(master); mg.connect(room); player = minstrel(ctx, mg, { base: music.samples, level: music.level ?? 0.35 }); }
      if (unlocked) ctx.resume();
    } catch (e) { err = e.message; }
  }

  /** One voice: a buzz (its pitch its own) through three vowel filters, its loudness shaped syllable by syllable. */
  function voice(kind, pan) {
    const f0 = kind === 'f' ? rnd(190, 240) : rnd(95, 140), scale = kind === 'f' ? 1.15 : 1;
    const osc = ctx.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = f0;
    const env = ctx.createGain(); env.gain.value = 0;
    const out = ctx.createGain(); out.gain.value = rnd(0.5, 1) * (kind === 'f' ? 0.8 : 1);
    const p = ctx.createStereoPanner(); p.pan.value = pan;
    const F = [0, 1, 2].map((k) => { const b = ctx.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = VOWELS[5][k] * scale; b.Q.value = [6, 9, 12][k]; const g = ctx.createGain(); g.gain.value = [1, 0.6, 0.25][k]; osc.connect(b).connect(g).connect(env); return b; });
    env.connect(out).connect(p).connect(talk); osc.start();
    return { kind, f0, scale, osc, env, F, next: ctx.currentTime + rnd(0, 3), left: 0, rise: 0 };
  }
  /** The voice's next syllable at time v.next: a vowel, its pitch, a start and an end; or, after a phrase, a pause. */
  function syllable(v) {
    const t = v.next;
    if (v.left <= 0) {                                    // a new phrase after a pause (or a laugh, now and then)
      v.laugh = Math.random() < 0.06; v.left = v.laugh ? Math.round(rnd(4, 8)) : Math.round(rnd(3, 14)); v.rise = rnd(-0.15, 0.2);
      v.next = t + (Math.random() < 0.35 ? rnd(1.5, 5) : rnd(0.25, 1.2)); v.n = v.left; return;
    }
    const k = v.n - v.left, u = k / Math.max(1, v.n - 1); v.left--;
    const dur = v.laugh ? rnd(0.09, 0.14) : rnd(0.11, 0.26), V = v.laugh ? VOWELS[0] : VOWELS[Math.floor(Math.random() * VOWELS.length)];
    const pitch = v.f0 * (v.laugh ? 1.45 - 0.25 * u : 1 + v.rise * Math.sin(Math.PI * u) - 0.12 * u) * rnd(0.97, 1.03);
    v.osc.frequency.setTargetAtTime(pitch, t, 0.03);
    v.F.forEach((b, i) => b.frequency.setTargetAtTime(V[i] * v.scale * rnd(0.93, 1.07), t, 0.025));
    const a = (v.laugh ? 0.9 : rnd(0.45, 1)) * (k === 0 ? 1.1 : 1), g = v.env.gain;
    g.setTargetAtTime(a, t, 0.018); g.setTargetAtTime(v.laugh ? 0.05 : rnd(0.08, 0.3), t + dur * 0.75, 0.025);
    v.next = t + dur + (v.laugh ? rnd(0.02, 0.06) : Math.random() < 0.15 ? rnd(0.06, 0.18) : rnd(0, 0.03));
    if (v.left <= 0) g.setTargetAtTime(0, v.next, 0.05);
  }

  /** A cup or bowl at time t: a knock on the board, then the cup's own ring (a few partials dying away). */
  function cup(t, kind) {
    const s = ctx.createBufferSource(); s.buffer = white;
    const lp = ctx.createBiquadFilter(); lp.type = 'bandpass'; lp.frequency.value = kind === 'wood' ? rnd(250, 450) : rnd(400, 800); lp.Q.value = 1.2;
    const kg = ctx.createGain(), kd = rnd(0.02, 0.05), ka = rnd(0.35, 0.8);
    kg.gain.setValueAtTime(0, t); kg.gain.linearRampToValueAtTime(ka, t + 0.002); kg.gain.exponentialRampToValueAtTime(0.001, t + kd);
    s.connect(lp).connect(kg).connect(cups); s.start(t, Math.random() * 0.8, kd + 0.02);
    if (kind === 'wood') return;
    const ring = kind === 'pewter' ? { f: rnd(1800, 2600), parts: [1, 2.76, 5.4], decay: rnd(0.25, 0.5), a: 0.18 } : { f: rnd(900, 1500), parts: [1, 2.3, 3.9], decay: rnd(0.06, 0.14), a: 0.22 };
    ring.parts.forEach((m, i) => {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = ring.f * m * rnd(0.99, 1.01);
      const g = ctx.createGain(), a = ring.a * ka / (1 + i * 1.5), d = ring.decay / (1 + i * 0.6);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0005, t + d);
      o.connect(g).connect(cups); o.start(t); o.stop(t + d + 0.02);
    });
  }
  function schedule() {
    const now = ctx.currentTime, ahead = now + 0.3;
    player?.schedule();
    for (const v of voices) { if (v.next < now) v.next = now; while (v.next < ahead) syllable(v); }
    if (nextCup < now) nextCup = now + rnd(0.5, 3);
    while (nextCup < ahead) {
      const r = Math.random(), kind = r < 0.5 ? 'clay' : r < 0.82 ? 'wood' : 'pewter';
      cup(nextCup, kind);
      if (Math.random() < 0.15) cup(nextCup + rnd(0.08, 0.2), 'clay');            // two cups touched together, or set down twice
      nextCup += rnd(0.8, 4.5);
    }
  }

  return {
    get on() { return on; },
    set on(v) { on = !!v; },
    /** How much of it reaches the ear: 1 in the room, fading over REACH m by the way round. room: { building, name, storey, pos } */
    reach(ear, room, t) {
      if (!room) return 0;
      const here = heard.roomAt(ear) || heard.roomAt([ear[0], ear[1] - 1, ear[2]]);   // (rooms are found from near the floor)
      if (here && here.building === room.building && here.name === room.name && here.storey === room.storey) return 1;
      const d = heard.over(room.pos, ear, room, t);
      return d < REACH ? 0.4 * (1 - d / REACH) : 0;
    },
    /** Each frame: where it is heard from (0 = not at all, 1 = in the room), and whether someone speaks. */
    update(now, reach, speaking) {
      heardAt = reach;
      const target = on ? level * reach * (speaking ? DUCKED : 1) : 0;
      if (target > 0.001) start();
      if (!ctx) return;
      if (target > 0.001 && unlocked && ctx.state !== 'running') ctx.resume();
      if (target <= 0.001 && want <= 0.001 && ctx.state === 'running') { ctx.suspend(); return; }
      if (Math.abs(target - want) > 0.002) { want = target; master.gain.setTargetAtTime(target, ctx.currentTime, speaking ? 0.15 : 0.6); }
      if (ctx.state === 'running') schedule();
    },
    /** For good: another world is loaded. */
    stop() { removeEventListener('pointerdown', unlock, { capture: true }); removeEventListener('keydown', unlock, { capture: true }); ctx?.close(); ctx = null; },
    state: () => ({ on, level: +want.toFixed(3), reach: +heardAt.toFixed(2), voices: voices.length, audio: ctx?.state, error: err, minstrel: player?.state() ?? null })
  };
}

/** The part (js/world-parts.js): settings { building, room, level, minstrel: { samples, level } }: heard in that room, and faintly through its open door. */
export default async function murmur(settings, page) {
  const sound = alehouseSound({ heard: page.heard, level: settings.level, music: settings.minstrel }), room = page.room(settings.building, settings.room); globalThis.__murmur = sound;
  return {
    murmur: sound, set on(v) { sound.on = v; },
    sound(now) { const ear = page.ear(); sound.update(now, ear ? sound.reach(ear, room, now / 1000) : 0, page.speaking()); },
    remove() { sound.stop(); }
  };
}
