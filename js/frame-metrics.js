/**
 * What a frame is made of, and what holds the frame rate back (Dave, 23 Dec: "integrate some metrics monitoring in the scene player to identify the
 * likely source of the problem"). FrameMetrics gathers the times of recent frames; `diagnose` compares short runs with one thing changed at a time
 * (nothing drawn, half the resolution, no people…) and says what it points to; MetricsPanel shows both, opened by the FPS label.
 */
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN);
const part = (a, q) => { if (!a.length) return NaN; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * q))]; };

export class FrameMetrics {
  constructor() { this.clear(); }
  clear() { this.rows = []; this.gpu = []; this.last = null; }
  /** One frame: due (what requestAnimationFrame says), started and ended (performance.now()). */
  frame(due, started, ended) {
    if (this.last !== null && due > this.last && due - this.last < 2000) this.rows.push({ at: due, gap: due - this.last, late: Math.max(0, started - due), js: ended - started });
    this.last = due;
  }
  gpuMs(ms) { if (ms > 0 && ms < 2000) { this.gpu.push(ms); if (this.gpu.length > 60) this.gpu.shift(); } }
  /** Over the last `span` ms: frames a second, a frame's ms (typical, and one in twenty is slower than `slow`), the page's own work, the GPU's. */
  sum(span = Infinity) {
    const R = this.rows, end = R.length ? R[R.length - 1].at : 0; if (span < Infinity) while (R.length && end - R[0].at > span) R.shift();
    const gaps = R.map((r) => r.gap); return { frames: R.length, fps: 1000 / mean(gaps), ms: mean(gaps), slow: part(gaps, 0.95), page: mean(R.map((r) => r.js)), late: mean(R.map((r) => r.late)), gpu: mean(this.gpu) };
  }
}

const n0 = (v) => String(Math.round(v)), n1 = (v) => (Number.isFinite(v) ? v.toFixed(1) : '–');
export const megapixels = (w, h) => (w * h) / 1e6;

/**
 * runs: { shown, empty, half, …others } each as FrameMetrics.sum gives; info: { width, height, software, slowest (the page's longest step) }.
 * → { cause: 'fine' | 'software' | 'display' | 'page' | 'pixels' | 'part' | 'outside' | 'gpu', text, advice }
 */
export function diagnose(runs, info = {}, labels = {}) {
  const { shown, empty, half } = runs, mp = info.width ? megapixels(info.width, info.height) : 0, work = (r) => r.page + r.late;
  if (info.software) return { cause: 'software', text: 'The browser is drawing with the processor, not the graphics chip.', advice: 'Turn on graphics (hardware) acceleration in the browser’s settings, and restart it.' };
  if (shown.fps >= 55 && shown.fps >= 0.85 * Math.min(empty.fps, 60)) return { cause: 'fine', text: `It keeps up: ${n0(shown.fps)} frames a second.`, advice: '' };
  // (the pixels first: where half the size mends it, whatever the page waited for was the chip. Following a face waits for it: 64 ms at 14 million pixels, 5 at 4)
  const pixels = { cause: 'pixels', text: `The number of pixels: the picture is ${info.width} × ${info.height}${mp ? ` (${n1(mp)} million)` : ''}. At half the width and height it runs at ${n0(half?.fps)} frames a second, not ${n0(shown.fps)}.`,
    advice: 'A smaller window would make it faster, or “Lower the resolution when slow” in the control panel. A phone or tablet has far fewer pixels to draw.' };
  if (half && half.fps >= 1.4 * shown.fps) return pixels;
  const page = { cause: 'page', text: `The page’s own work takes ${n1(work(shown))} of each frame’s ${n1(shown.ms)} ms${info.slowest ? `, most of it: ${info.slowest}` : ''}.`, advice: 'Fewer walkers, dancers and animals about, or the camera off, would help most.' };
  if (work(empty) > 0.6 * empty.ms || work(empty) > 18) return page;
  if (empty.fps < 20) return { cause: 'display', text: `With nothing drawn at all the browser gives this page only ${n0(empty.fps)} frames a second.`, advice: 'Browsers do that to a window that is covered or in the background: bring it to the front and try again.' };
  if (shown.fps >= 0.9 * empty.fps) return { cause: 'display', text: `With nothing drawn at all it still runs at only ${n0(empty.fps)} frames a second: the display or the browser holds it there, not the scene.`,
    advice: 'Look at the display’s refresh rate (System Settings, Displays: a 4K screen on some HDMI cables and adapters runs at 30 Hz), Low Power Mode, and the browser’s energy saver.'
      + (shown.gpu > 17 ? ` Without that limit the graphics chip, at ${n1(shown.gpu)} ms a frame, would allow about ${n0(1000 / shown.gpu)}.` : '') };
  if (half && half.fps >= 1.2 * shown.fps) return pixels;
  if (work(shown) > 0.7 * shown.ms) return page;      // (after the pixels: some browsers make the page wait for the graphics chip)
  const other = Object.entries(runs).filter(([k, r]) => !['shown', 'empty', 'half'].includes(k) && r.fps >= 1.2 * shown.fps).sort((a, b) => b[1].fps - a[1].fps)[0];
  if (other) return { cause: 'part', part: other[0], text: `${labels[other[0]] || other[0]}: it runs at ${n0(other[1].fps)} frames a second, not ${n0(shown.fps)}.`, advice: '' };
  if (Number.isFinite(shown.gpu) && shown.gpu < 0.6 * shown.ms) return { cause: 'outside', text: `The graphics chip needs only ${n1(shown.gpu)} ms for the scene, and the page ${n1(work(shown))}, of each frame’s ${n1(shown.ms)}.`,
    advice: 'Something outside this page is likely: another program or browser tab using the graphics chip, or the browser itself. Close others and try again.' };
  return { cause: 'gpu', text: `The graphics chip is busy (${n1(shown.gpu)} ms a frame), and fewer pixels help little.`, advice: 'Likely the number of things drawn, not the size of the picture.' };
}

const STEPS = { render: 'drawing the main view', walkers: 'walkers', dancers: 'dancers', animals: 'animals', face: 'following your face', me: 'your avatar', presence: 'other visitors', selfview: 'the self view', mirror: 'mirrors', hair: 'strand hair', groups: 'seated groups', activities: 'activities', crowd: 'who is in view', skirts: 'skirts', stairmap: 'the stairs map', doors: 'doors', mic: 'the microphone', voices: 'voices', music: 'music' };
/** The page's longest steps, from window.__stepTimes: [[what, ms a frame], …]. */
export function longest(T, frames, n = 3) { return Object.entries(T || {}).map(([k, e]) => [STEPS[k] || k, e.sum / Math.max(1, frames)]).filter(([, v]) => v >= 0.05).sort((a, b) => b[1] - a[1]).slice(0, n); }

/**
 * The panel. look() → { width, height, dpr, screen, draws, tris, people, gpuName, browser, software, exact (the GPU's time is its own, not a wait), on: [what is switched on] };
 * tests() → [[key, label, begin() → end()]], those that apply now, 'empty' and 'half' among them; note(text) copies.
 */
export class MetricsPanel {
  constructor(el, { look, tests, copy, send, before = () => '' }) {
    this.el = el; this.before = before; this.look = look; this.tests = tests; this.m = new FrameMetrics(); this.open = false; this.busy = false; this.runs = null; this.verdict = null;
    el.innerHTML = '<div class="fm-head"><strong>Frame rate</strong><button class="fm-close" title="Close" aria-label="Close">×</button></div><div class="fm-live"></div><div class="fm-found" role="status"></div><div class="fm-row"><button class="fm-run">Find the cause</button><button class="fm-send" hidden title="Keeps this text on the server, for whoever looks after this world">Send report</button><button class="fm-copy" hidden>Copy</button></div>';
    this.$ = (c) => el.querySelector(c); this.$('.fm-close').onclick = () => this.toggle(false); this.$('.fm-run').onclick = () => this.run(); this.$('.fm-copy').onclick = () => copy(this.report());
    this.$('.fm-send').onclick = async () => { const b = this.$('.fm-send'); b.disabled = true; b.textContent = 'Sending…'; try { b.textContent = `Sent at ${await send(this.report())}`; } catch (e) { b.disabled = false; b.textContent = 'Not sent: try again'; b.title = e.message; } };
  }
  toggle(on = !this.open) { this.open = on; this.el.hidden = !on; this.m.clear(); if (!this.busy) window.__stepTimes = on ? {} : undefined; if (on) { this.shownAt = 0; this.steps = []; this.$('.fm-live').textContent = 'Measuring…'; } }
  get on() { return this.open || this.busy; }
  frame(due, started, ended) {
    if (!this.on) return; this.m.frame(due, started, ended); if (this.busy || due - (this.shownAt || 0) < 1000) return;
    const first = !this.shownAt; this.shownAt = due; if (first) return;
    const s = this.m.sum(3000); this.steps = longest(window.__stepTimes, this.m.rows.filter((r) => due - r.at < 1000).length); window.__stepTimes = {}; if (s.frames > 5) { this.live = this.lines(s); this.$('.fm-live').textContent = this.live; }
  }
  lines(s) {
    const L = this.look(), top = this.steps.map(([k, v]) => `${k} ${n1(v)}`).join(', ');
    return [`${n0(s.fps)} frames a second: ${n1(s.ms)} ms each, the slowest ${n1(s.slow)}`,
      `Graphics chip: ${Number.isFinite(s.gpu) ? `${L.exact ? '' : 'about '}${n1(s.gpu)} ms` : 'not told by this browser'}`,
      `Page: ${n1(s.page)} ms${top ? ` (${top})` : ''}${s.late >= 2 ? `, begun ${n1(s.late)} ms into the frame` : ''}`,
      `Picture: ${L.width} × ${L.height}, ${n1(megapixels(L.width, L.height))} million pixels${L.lowered < 1 ? `, drawn at ${n0(100 * L.lowered)}% across to keep up` : ''} (screen ${L.screen}, scale ${+L.dpr.toFixed(2)})`,
      `Drawn: ${L.draws} things, ${Math.round(L.tris / 1000)} thousand triangles, ${L.people} people`,
      ...(L.on.length ? [`On: ${L.on.join(', ')}`] : []), `${L.gpuName || 'Graphics chip not named'}; ${L.browser}`, `In: ${L.place}`].join('\n');
  }
  async run(secs = 1.5) {
    if (this.busy) return; this.busy = true; const btn = this.$('.fm-run'), out = this.$('.fm-found'), wait = (s) => new Promise((r) => setTimeout(r, s * 1000)), runs = {}, tests = this.tests(), labels = Object.fromEntries(tests.map(([k, l]) => [k, l])), all = [['shown', 'As shown', () => () => {}], ...tests];
    btn.disabled = true; let steps = []; this.runs = this.verdict = null; this.$('.fm-copy').hidden = this.$('.fm-send').hidden = true;
    try {
      // (twice round, so that a chip that warms up or slows down in the middle doesn't favour one test)
      const got = Object.fromEntries(all.map(([k]) => [k, []])); let i = 0;
      for (let round = 0; round < 2; round++) for (const [k, label, begin] of all) {
        out.textContent = `Trying ${++i} of ${2 * all.length}: ${label.toLowerCase()}…`; const end = begin();
        try { await wait(0.5); this.m.clear(); window.__stepTimes = {}; await wait(secs / 2); for (let w = 0; w < 12 && this.m.rows.length < 8 && !document.hidden; w++) await wait(0.25); if (document.hidden) throw new Error('Keep this page in front while it measures, then try again.'); const s = this.m.sum(); if (s.frames < 3) throw new Error('Too few frames to measure.'); got[k].push(s); if (k === 'shown') steps = longest(window.__stepTimes, s.frames); } finally { end(); }
      }
      for (const [k, a] of Object.entries(got)) runs[k] = Object.fromEntries(['fps', 'ms', 'slow', 'page', 'late', 'gpu'].map((f) => [f, f === 'fps' ? 1000 / mean(a.map((s) => s.ms)) : mean(a.map((s) => s[f]).filter(Number.isFinite))]));
      const L = this.look(); this.verdict = diagnose(runs, { ...L, slowest: steps[0]?.[0] }, labels); this.runs = runs; this.labels = { shown: 'As shown', ...labels };
      out.textContent = this.found(); this.$('.fm-copy').hidden = false; const b = this.$('.fm-send'); b.hidden = b.disabled = false; b.textContent = 'Send report';
    } catch (e) { out.textContent = e.message; } finally { this.busy = false; btn.disabled = false; btn.textContent = 'Try again'; this.m.clear(); this.shownAt = 0; window.__stepTimes = this.open ? {} : undefined; }
    return this.verdict;
  }
  found() { const V = this.verdict; return `${V.text}${V.advice ? `\n${V.advice}` : ''}\n\n${Object.entries(this.runs).map(([k, r]) => `${this.labels[k]}: ${n0(r.fps)} a second${Number.isFinite(r.gpu) && k !== 'empty' ? `, graphics chip ${n1(r.gpu)} ms` : ''}`).join('\n')}`; }
  report() { return `${this.live || ''}\n\n${this.verdict ? this.found() : ''}\n(cause: ${this.verdict?.cause})${this.before() ? `\n${this.before()}` : ''}`; }
}
