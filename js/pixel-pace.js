/**
 * How many pixels to draw (Dave, 24 Dec: "The problem comes when I go full screen as the macbook then struggles with the number of pixels to render").
 * Watches the frames and says how much of the picture's full width and height to draw, 1 to LEAST: less when the graphics chip can't keep up with the display,
 * more again once there is room. The display's own rate is told by the shortest gaps between frames, so a screen held to 30 a second is not chased to 60.
 */
export const LEAST = 0.6, FEWEST = 0.8e6;       // never below this share across, nor fewer pixels than this (2 million until 26 Dec: Dave's Chromebook Plus, 1.9 million, was never helped, at 16 frames a second)
const SPAN = 2000, REST = 8000, SHY = 60000;    // ms: frames looked at; between a lowering and the first try upward; before trying again what was too much
const at = (a, q) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * q))]; }, mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;

export class PixelPace {
  constructor() { this.scale = 1; this.tooMuch = 1.01; this.tooMuchAt = -1e9; this.changedAt = -1e9; this.period = null; this.shy = SHY; this.raisedAt = -1e9; this.full = 0; this.lastGpu = null; this.can = null; this.start(); }
  start() { this.gaps = []; this.gpus = []; this.pages = []; this.last = null; this.from = null; }
  gpu(ms) { if (ms > 0 && ms < 500) this.gpus.push(ms); }
  /** One frame, at `now`, the page's own work in it `page` ms (without any waiting for the chip, as following a face does), the picture `full` pixels at its full size → the scale to draw at. */
  frame(now, page, full) {
    if (this.last !== null && now - this.last > 1000) this.start();           // (away for a while)
    if (this.last !== null) { this.gaps.push(now - this.last); this.pages.push(page); }
    this.last = now; this.from ??= now;
    if (Math.abs(full - this.full) > 0.05 * full) { this.full = full; this.shy = SHY; this.tooMuchAt = -1e9; this.start(); this.last = this.from = now;
      // (another size of window: as many pixels as it managed last, so leaving full screen is sharp at once and going back doesn't stutter first)
      const k = this.can ? Math.sqrt(this.can / full) : 1; this.scale = k > 0.97 ? 1 : Math.max(k, Math.min(1, LEAST)); this.changedAt = now; return this.scale; }
    if (now - this.from < SPAN || this.gaps.length < 10) return this.scale;
    const { gaps, gpus, pages } = this, gap = mean(gaps), p = at(pages, 0.5); if (gpus.length) this.lastGpu = { ms: mean(gpus), at: now, scale: this.scale }; this.start();
    // (a chip far behind tells its times seldom: the last one stands for a while, at the same size)
    const G = this.lastGpu, g = G && now - G.at < 12000 && G.scale === this.scale ? G.ms : null;
    // (the shortest gaps: the display's; 60 a second is enough on a faster one. No screen is slower than 30: a steady 15 is a chip far behind. Kept, as a chip far behind never shows it; let go when the window moves to a slower screen)
    const seen = Math.max(1000 / 60, at(gaps, 0.05)); if (this.period === null || seen < this.period * 0.9 || (seen > this.period * 1.5 && g !== null && g < 0.4 * seen)) this.period = seen;
    const P = Math.min(this.period, 1000 / 30), least = Math.min(1, Math.max(LEAST, Math.sqrt(FEWEST / full))), was = this.scale; let to = was;
    if (p < 0.7 * P && g !== null && ((gap > 1.08 * P && g > 0.45 * P) || g > 1.15 * P)) {         // behind, and it is the chip's work, not the page's
      to = Math.max(least, was * Math.min(0.88, Math.max(0.7, Math.sqrt((0.75 * P) / g)))); if (to < was) { this.tooMuch = was; this.tooMuchAt = now; if (now - this.raisedAt < 15000) this.shy = Math.min(600000, this.shy * 2); }
    } else if (was < 1 && gap < 1.04 * P && now - this.changedAt > REST) {
      const next = Math.min(1, was * 1.12); if (now - this.tooMuchAt > this.shy || next < this.tooMuch * 0.97) { if (g !== null && g * (next / was) ** 2 < 0.7 * P) { to = next; this.raisedAt = now; } }
    }
    to = Math.max(least, to); if (to > 0.97) to = 1;
    if (Math.abs(to - was) > 0.005) { this.scale = to; this.changedAt = now; this.can = to * to * full; }
    return this.scale;
  }
}
