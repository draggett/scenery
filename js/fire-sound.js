/**
 * A crackling fire at each hearth (Dave, 9 Dec: "Add a crackling fire sound and some smoke").
 * - Made in Web Audio, nothing to download: a low roar (brown noise, low-passed, breathing slowly), a
 *   hiss (high-passed noise, faint) and crackles: short bursts of band-passed noise at random times,
 *   now and then a run of them or a louder snap.
 * - Heard in the hearth's room, louder nearer it (full within 2 m, falling to a fifth across the room);
 *   faintly through an open door by the way round (heardOver, as for voices), not through a closed one.
 * - Panned by the way I face; the nearest fire only (the castle's are rooms apart).
 * - Follows the music button (on unless turned off), quieter while someone speaks; started on a tap or
 *   key press (browsers allow no sound before one), suspended while out of hearing.
 */
const LEVEL = 0.32, DUCKED = 0.5, REACH = 10;     // gain at the fire; the share left while someone speaks; m past the room

function noiseBuffer(ctx, secs, brown) {
  const n = Math.round(ctx.sampleRate * secs), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
  let b = 0;
  for (let i = 0; i < n; i++) {
    const w = Math.random() * 2 - 1;
    if (brown) { b = (b + 0.02 * w) / 1.02; d[i] = b * 3.5; } else d[i] = w;
  }
  return buf;
}

export function fireSound({ heard }) {
  let ctx = null, master = null, pan = null, white = null, on = true, unlocked = false, want = 0, nextCrack = 0, err = '', heardAt = 0;
  const unlock = () => { unlocked = true; ctx?.resume(); };
  addEventListener('pointerdown', unlock, { capture: true }); addEventListener('keydown', unlock, { capture: true });

  function start() {
    if (ctx) return;
    try {
      ctx = new AudioContext();
      master = ctx.createGain(); master.gain.value = 0;
      pan = ctx.createStereoPanner();
      master.connect(pan).connect(ctx.destination);
      white = noiseBuffer(ctx, 2, false);
      // the roar: brown noise through a low-pass, its level breathing (an LFO)
      const roar = ctx.createBufferSource(); roar.buffer = noiseBuffer(ctx, 4, true); roar.loop = true;
      const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 380;
      const rg = ctx.createGain(); rg.gain.value = 0.55;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.23; const lg = ctx.createGain(); lg.gain.value = 0.18;
      lfo.connect(lg).connect(rg.gain); lfo.start();
      roar.connect(lp).connect(rg).connect(master); roar.start();
      // the hiss
      const hiss = ctx.createBufferSource(); hiss.buffer = white; hiss.loop = true;
      const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 3000;
      const hg = ctx.createGain(); hg.gain.value = 0.025;
      hiss.connect(hp).connect(hg).connect(master); hiss.start();
      if (unlocked) ctx.resume();
    } catch (e) { err = e.message; }
  }
  /** One crackle at time t: a few ms of band-passed noise, its pitch and loudness at random. */
  function crack(t, loud) {
    const s = ctx.createBufferSource(); s.buffer = white;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900 + Math.random() * 4000; bp.Q.value = 0.8 + Math.random() * 2;
    const g = ctx.createGain(), dur = 0.004 + Math.random() * (loud ? 0.05 : 0.02), a = (loud ? 0.9 : 0.25 + 0.4 * Math.random());
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a, t + 0.001); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(bp).connect(g).connect(master);
    s.start(t, Math.random() * 1.5, dur + 0.01);
  }
  function crackles() {
    const now = ctx.currentTime;
    if (nextCrack < now) nextCrack = now;
    while (nextCrack < now + 0.25) {                       // scheduled a little ahead
      const r = Math.random();
      if (r < 0.12) { for (let k = 0, t = nextCrack; k < 3 + Math.random() * 6; k++, t += 0.01 + Math.random() * 0.05) crack(t, false); }   // a run
      else crack(nextCrack, r > 0.94);                     // now and then a snap
      nextCrack += 0.03 + Math.random() * Math.random() * 0.5;
    }
  }

  return {
    get on() { return on; },
    set on(v) { on = !!v; },
    /** How loud the nearest fire is where I listen (0-1). fires: [{pos, building, storey}]. */
    reach(ear, fires, t) {
      let best = 0, at = null;
      const here = heard.roomAt(ear) || heard.roomAt([ear[0], ear[1] - 1, ear[2]]);   // (rooms are found from near the floor)
      for (const f of fires || []) {
        const d = Math.hypot(f.pos[0] - ear[0], f.pos[2] - ear[2]);
        if (d > 30) continue;
        const room = heard.roomAt(f.pos);
        let r = 0;
        if (room && here && here.building === room.building && here.name === room.name && here.storey === room.storey) r = Math.max(0.2, Math.min(1, 2 / Math.max(d, 0.1)) ** 0.7);
        else { const w = heard.over(f.pos, ear, f, t); r = w < REACH ? 0.15 * (1 - w / REACH) : 0; }
        if (r > best) { best = r; at = f; }
      }
      return { level: best, at };
    },
    /** Each frame: the reach (from reach()), where I am and the way I face ([x, z]), whether someone speaks. */
    update(now, { level, at }, ear, fwd, speaking) {
      heardAt = level;
      const target = on ? LEVEL * level * (speaking ? DUCKED : 1) : 0;
      if (target > 0.001) start();
      if (!ctx) return;
      if (target > 0.001 && unlocked && ctx.state !== 'running') ctx.resume();
      if (target <= 0.001 && want <= 0.001 && ctx.state === 'running') { ctx.suspend(); return; }
      if (Math.abs(target - want) > 0.002) { want = target; master.gain.setTargetAtTime(target, ctx.currentTime, 0.4); }
      if (ctx.state === 'running') crackles();
      if (at && ear && fwd) {                              // left/right by the way I face
        const dx = at.pos[0] - ear[0], dz = at.pos[2] - ear[2], l = Math.hypot(dx, dz) || 1;
        const right = [-fwd[1], fwd[0]];
        pan.pan.setTargetAtTime(Math.max(-0.8, Math.min(0.8, (dx * right[0] + dz * right[1]) / l)), ctx.currentTime, 0.1);
      }
    },
    state: () => ({ on, level: +want.toFixed(3), reach: +heardAt.toFixed(2), audio: ctx?.state, error: err })
  };
}
