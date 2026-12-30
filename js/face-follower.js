// Following my face without holding the page up (Dave, 30 Dec: on their iPad 35 frames a second with the camera on, 58 without): each look, 14 ms on a Mac
// and more on an iPad, is taken on a thread of its own (js/face-worker.js), and the page only hands over the camera's picture. Where that can't
// be had, the page does it, as before. ?facethread=0: always the page.
import { FaceTracker, LIVE, lookEvery } from './face-tracker.js';

const asked = new URLSearchParams(globalThis.location?.search || '').get('facethread');
const START = 25000, STUCK = 8000;   // ms before a thread that says nothing is given up

/** ms from one look to the next on the thread, the last having taken `took`: 30 a second, and resting at least as long as it works (an iPad warms, and then slows everything). */
export const threadEvery = (took) => Math.min(100, Math.max(30, 2 * took));

export class FaceFollower {
  /** onLook(result or null, the picture's time): each look, once it is done. */
  static async create(onLook) {
    const f = new FaceFollower(); f.onLook = onLook; f.last = -1e9; f.took = 0; f.id = 0; f.busy = null; f.page = null;
    if (asked !== '0' && globalThis.Worker && globalThis.createImageBitmap && globalThis.OffscreenCanvas) {
      try { f.thread = await f.start(); return f; } catch (e) { console.warn('face: no thread of its own', e.message); }
    }
    f.page = await FaceTracker.create(); return f;
  }
  start() {
    return new Promise((ok, no) => {
      const w = new Worker(new URL('./face-worker.js', import.meta.url)), late = setTimeout(() => { w.terminate(); no(new Error('nothing heard')); }, START);
      w.onerror = (e) => { clearTimeout(late); if (this.thread) this.toPage(e.message); else { w.terminate(); no(new Error(e.message || 'not started')); } };
      w.onmessage = ({ data }) => {
        if (data.ready) { clearTimeout(late); ok(w); return; }
        if (data.error) { clearTimeout(late); w.terminate(); no(new Error(data.error)); return; }
        const b = this.busy; if (b?.id !== data.id) { data.frame?.close(); return; }
        this.busy = null; this.took = data.took; if (data.wrong) console.warn('face tracker', data.wrong);
        if (data.frame) Object.assign(data.frame, { videoWidth: data.frame.width, videoHeight: data.frame.height });   // (read as the video is)
        this.onLook(data.landmarks ? { landmarks: data.landmarks, blendshapes: data.blendshapes, aspect: data.aspect, frame: data.frame } : null, b.ts); data.frame?.close();
      };
      w.postMessage(LIVE);
    });
  }
  /** The thread given up: the page from now on. */
  toPage(why) { if (!this.thread) return; console.warn('face: the page looks from now on', why); this.thread.terminate(); this.thread = this.busy = null; FaceTracker.create().then((t) => { this.page = t; this.took = 0; }); }

  /** The next look, if it is time for one. keep: the very picture looked at comes with the result (result.frame, closed after onLook). -> ms the page was held up. */
  look(video, now, keep = false) {
    if (this.busy) { if (now - this.busy.ts > STUCK) this.toPage('stuck'); return 0; }
    if (now - this.last < (this.thread ? threadEvery : lookEvery)(this.took)) return 0;
    if (this.thread) {
      if (video.currentTime === this.seen) return 0; this.seen = video.currentTime;      // (no new picture yet)
      this.last = now; const id = ++this.id; this.busy = { id, ts: now }; const t0 = performance.now(), w = this.thread;
      const give = (frame) => { if (this.thread === w) w.postMessage({ id, frame, ts: now, keep }, [frame]); else frame.close(); };
      createImageBitmap(video).then(give, () => { if (this.busy?.id === id) this.busy = null; });      // (the camera between two sizes: the next one)
      return performance.now() - t0;
    }
    if (!this.page) return 0;
    this.last = now; let r = null; const t0 = performance.now(); try { r = this.page.detectVideo(video, now); } catch (e) { console.warn('face tracker', e); }
    this.took = performance.now() - t0; this.onLook(r, now); return this.took;
  }
}
