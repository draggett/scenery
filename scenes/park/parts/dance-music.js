/**
 * Music on the park's dance floor (Dave, 5 Dec: "add music to the dance floor that fades with distance").
 * A track to suit each dance (few in this copy yet: DANCE_TRACKS below), the track of the dance they are in, cross-faded.
 * - Plays while someone on a floor is dancing (fading in as they start, out as they stop and walk off).
 * - Full on the floor, falling off as 1/distance past its edge and gone by REACH m; panned left or right
 *   by where the floor is from the way I face (a StereoPanner: cheap, and fine on iPhones).
 * - Shares the café music's on/off button; turned down while I or a group near me speaks.
 * - Each track is loaded only when first wanted (2-5 MB), paused while out of hearing, looped.
 * - Web Audio gain nodes (an <audio>'s volume cannot be set on iPhones), started on a tap or key press.
 */
const DIR = 'data/music/';
export const DANCE_TRACKS = {
  // a record of 1925, in the public domain, for the Charleston and when each dances their own. Wanted, CC0 or CC BY with credit, in data/music/:
  //   salsa, and funk (the other dances): { file, title, by }
  swing: { file: 'whiteman-charleston-1925.mp3', title: 'Charleston', by: 'Paul Whiteman and his Orchestra, 1925' },
  own: { file: 'whiteman-charleston-1925.mp3', title: 'Charleston', by: 'Paul Whiteman and his Orchestra, 1925' }
};
/** The track for a dance (an id from DANCES, or 'mixed'). */
export const trackFor = (dance) => (dance === 'dance_cmu_charleston' ? 'swing' : /^dance_cmu_(salsa|couple)/.test(dance) ? 'salsa' : dance === 'mixed' ? 'own' : 'funk');

const LEVEL = 0.32, DUCKED = 0.45, REACH = 40;

/** How loud a floor is at distance d (m) from its middle: 1 on it, 1/distance past its edge, 0 by REACH. */
export function falloff(d, radius) {
  const edge = radius + 1;
  if (d <= edge) return 1;
  const fade = Math.max(0, Math.min(1, (REACH - d) / (REACH * 0.35)));      // the last third or so eases to nothing
  return (edge / d) * fade;
}

export function danceMusic() {
  let ctx = null, unlocked = false, on = true, err = '';
  const tracks = new Map();                 // key → { el, gain, pan, playing, want, quietSince }
  const unlock = () => { unlocked = true; ctx?.resume(); };
  addEventListener('pointerdown', unlock, { capture: true }); addEventListener('keydown', unlock, { capture: true });
  function track(key) {
    if (tracks.has(key)) return tracks.get(key);
    ctx ??= new AudioContext();
    const el = new Audio(DIR + DANCE_TRACKS[key].file); el.loop = true; el.crossOrigin = 'anonymous'; el.preload = 'auto';
    const gain = ctx.createGain(); gain.gain.value = 0;
    const pan = ctx.createStereoPanner();
    ctx.createMediaElementSource(el).connect(gain).connect(pan).connect(ctx.destination);
    if (unlocked) ctx.resume();
    const t = { el, gain, pan, playing: false, want: 0, quietSince: 0 };
    tracks.set(key, t);
    return t;
  }
  let heard = [];
  return {
    get on() { return on; },
    set on(v) { on = !!v; },
    /**
     * Each frame. sources: [{ key (a DANCE_TRACKS key), at: [x, y, z], radius, level 0..1 (dancing: 1) }];
     * ear: [x, y, z]; fwd: [x, z] the way I face; speaking: someone near me is talking.
     */
    update(now, sources, ear, fwd, speaking) {
      const want = new Map();               // key → { g, pan } (the loudest source of each track)
      if (on && ear) {
        for (const s of sources) {
          if (!DANCE_TRACKS[s.key]) continue;   // (no music for this dance)
          const dx = s.at[0] - ear[0], dz = s.at[2] - ear[2], d = Math.hypot(dx, dz);
          const g = LEVEL * falloff(d, s.radius) * s.level * (speaking ? DUCKED : 1);
          if (g < 0.001) continue;
          // right of the way I face: fwd x up = (-fz, fx); on the floor itself, centred
          const fl = Math.hypot(fwd[0], fwd[1]) || 1, side = d > 0.5 ? (dx * -fwd[1] + dz * fwd[0]) / (fl * d) : 0;
          const p = Math.max(-0.8, Math.min(0.8, side * Math.min(1, d / (s.radius + 2))));
          if (!want.has(s.key) || want.get(s.key).g < g) want.set(s.key, { g, pan: p });
        }
      }
      heard = [...want.entries()].map(([k, v]) => ({ track: k, gain: +v.g.toFixed(3), pan: +v.pan.toFixed(2) }));
      for (const key of new Set([...want.keys(), ...tracks.keys()])) {
        const w = want.get(key), target = w ? w.g : 0;
        if (!w && !tracks.has(key)) continue;
        const t = track(key);
        if (target > 0.001) {
          t.quietSince = 0;
          if (!t.playing && unlocked) { t.playing = true; ctx.resume(); t.el.play().catch((e) => { t.playing = false; err = e.message; }); }
          t.pan.pan.setTargetAtTime(w.pan, ctx.currentTime, 0.15);
        } else if (t.playing) {
          t.quietSince ||= now;
          if (now - t.quietSince > 4000) { t.el.pause(); t.playing = false; }
        }
        if (Math.abs(target - t.want) > 0.002) { t.want = target; t.gain.gain.setTargetAtTime(target, ctx.currentTime, speaking ? 0.15 : 0.5); }
      }
    },
    /** For good: another world is loaded. */
    stop() { removeEventListener('pointerdown', unlock, { capture: true }); removeEventListener('keydown', unlock, { capture: true }); for (const t of tracks.values()) t.el.pause(); tracks.clear(); ctx?.close(); ctx = null; },
    state: () => ({ on, heard, tracks: [...tracks.entries()].map(([k, t]) => ({ k, playing: t.playing, gain: +t.want.toFixed(3), time: +t.el.currentTime.toFixed(1) })), error: err, audio: ctx?.state })
  };
}
