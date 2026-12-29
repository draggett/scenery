// Sounds an activity's things make (objects.json "sounds"; notes/activity-guide.md): one struck or played at a place, fainter with distance and
// from the side it is on. A small bell is made in Web Audio, nothing to download; others are the package's own .mp3 files. As the other
// sounds here: they follow the music button, and are silent till the first tap or key (browsers allow none before).

// a bell's partials: [times its pitch, loudness, seconds to die away]: the hum below, the minor third that makes it sound like a bell
const BELL = [[0.5, 0.35, 5], [1, 0.6, 3.6], [1.2, 0.5, 2.6], [1.5, 0.22, 2], [2, 0.7, 1.7], [2.52, 0.2, 1.1], [3.01, 0.22, 0.8], [4.1, 0.14, 0.5]];
export const MADE = ['bell'];
/** How loud, 0 to 1, at d metres from something heard as far as `reach`. */
export const fade = (d, reach) => (d >= reach ? 0 : (1 - d / reach) ** 1.5 / (1 + (d * 5) / reach));     // (what is heard far off fades slowly too, as a bell does)

export function activitySound() {
  let ctx = null, unlocked = false; const files = new Map();
  const unlock = () => { unlocked = true; ctx?.resume(); };
  addEventListener('pointerdown', unlock, { capture: true }); addEventListener('keydown', unlock, { capture: true });
  const S = {
    on: true, played: 0,
    /** spec: { make: 'bell', pitch } or { url }, with pos, level, reach; ear: { pos, yaw, muffled (it is in another room, or I am in and it is out) }, or null (no one listening yet). */
    async play({ make, pitch = 520, url, pos, level = 0.5, reach = 40 }, ear) {
      if (!S.on || !unlocked || !ear) return;
      const dx = pos[0] - ear.pos[0], dz = pos[2] - ear.pos[2], loud = level * fade(Math.hypot(dx, pos[1] - ear.pos[1], dz), reach);
      if (loud < 0.002) return;
      try {
        ctx ??= new AudioContext(); if (ctx.state !== 'running') await ctx.resume();
        let buffer = null;
        if (url) { if (!files.has(url)) files.set(url, fetch(url).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b))); buffer = await files.get(url); }
        const out = ctx.createGain(), pan = ctx.createStereoPanner(), t = ctx.currentTime + 0.01, d = Math.hypot(dx, dz) || 1;
        out.gain.value = loud; pan.pan.value = Math.max(-0.8, Math.min(0.8, (-(dx * Math.cos(ear.yaw) - dz * Math.sin(ear.yaw)) / d) * 0.8)); 
        // (a wall between: quieter, and dull)
        if (ear.muffled) { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900; out.gain.value = loud * 0.45; out.connect(f).connect(pan); } else out.connect(pan);
        pan.connect(ctx.destination);
        S.played++;
        if (buffer) { const s = ctx.createBufferSource(); s.buffer = buffer; s.connect(out); s.start(t); s.onended = () => pan.disconnect(); return; }
        BELL.forEach(([k, a, secs], i) => {
          const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = pitch * k;
          g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a * 0.4, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0002, t + secs);
          o.connect(g).connect(out); o.start(t); o.stop(t + secs); if (i === 0) o.onended = () => pan.disconnect();
        });
      } catch (e) { console.warn('activity sound:', e.message); }
    }
  };
  return S;
}
