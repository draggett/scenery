// Speech-driven mouths (PLAN.md stage P, step 2; Dave, 3 Dec: the head project's speech front end
// should animate the mouth, tongue included). The microphone, at 16 kHz, through the vocoder front end
// (data/speech/frontend.mbb, run on WebGPU by js/modelb-runtime.js; copied from ../head) and its
// backend (js/mouth-backend.js: weights over 12 mouth states plus "jaw"), every 10 ms; the weights
// become face values for the Rocketbox rig (pose-tools.js Rig.expression), tongue included. It runs
// only while you are speaking (the front end costs ~1.5 ms of GPU per tick); a 200 ms pre-roll is fed
// at the start, so the first syllable is not lost. Adapted from ../head/js/speech-driver.js.

import { decodeBundle, ModelRuntime } from './modelb-runtime.js';
import { MouthBackend, SpokenShapes } from './mouth-backend.js';
import { SAID } from './face-shapes.js';

const HOP = 160, RATE = 16000, PREROLL = 20;
const AT_ONCE = 8, WAITING = 30;       // hops sent to the chip together; hops waiting at most (0.3 s: a chip that can't keep up lets the oldest sound go, where it had piled up without end)
const STATES = ['rest', 'open', 'mid', 'spread', 'rounded', 'w', 'r', 'bilabial', 'labiodental', 'dental', 'alveolar', 'velar', 'jaw'];
const OUTS = ['reg', 'pitch', 'ev', 'phone2'];
const WORKLET = `registerProcessor('tap', class extends AudioWorkletProcessor {
  process(inputs) { const c = inputs[0] && inputs[0][0]; if (c) this.port.postMessage(c.slice(0)); return true; }
});`;

/** Each state as face values (MediaPipe names, plus tongueUp / tongueOut / tongueBack). */
const POSES = {
  rest: {},
  open: { jawOpen: 0.75 },
  mid: { jawOpen: 0.4 },
  spread: { jawOpen: 0.15, mouthStretchLeft: 0.7, mouthStretchRight: 0.7, mouthSmileLeft: 0.25, mouthSmileRight: 0.25 },
  rounded: { jawOpen: 0.25, mouthPucker: 0.7, mouthFunnel: 0.5 },
  w: { jawOpen: 0.1, mouthPucker: 1 },
  r: { jawOpen: 0.2, mouthPucker: 0.4, tongueBack: 0.6, tongueUp: 0.4 },
  bilabial: { mouthClose: 1, mouthRollUpper: 0.3, mouthRollLower: 0.3, mouthPressLeft: 0.3, mouthPressRight: 0.3 },
  labiodental: { jawOpen: 0.12, mouthRollLower: 0.8, mouthUpperUpLeft: 0.3, mouthUpperUpRight: 0.3 },
  dental: { jawOpen: 0.2, tongueOut: 1 },
  alveolar: { jawOpen: 0.15, tongueUp: 1 },
  velar: { jawOpen: 0.25, tongueBack: 1, tongueUp: 0.5 },
  jaw: { jawOpen: 0.5 }
};
/** One sound held, for the face tool: { values, said } as pump() leaves them. */
export function soundOf(name) {
  const st = { PP: 'bilabial', FF: 'labiodental', TH: 'dental', DD: 'alveolar', KK: 'velar', CH: 'r', SS: 'alveolar', nn: 'alveolar', RR: 'r', aa: 'open', E: 'mid', I: 'spread', O: 'rounded', U: 'w' }[name];
  return { values: { ...POSES[st] }, said: Float32Array.from(SAID, (s) => (s === name ? 1 : 0)) };
}
export const MOUTH_NAMES = [...new Set(Object.values(POSES).flatMap((p) => Object.keys(p)))];

export class SpeechMouth {
  static async create(device, url = 'data/speech/frontend.mbb') {
    const bundle = decodeBundle(await (await fetch(url)).arrayBuffer());
    const rt = new ModelRuntime(device, bundle, { schedule: bundle.manifest.schedules.unfused ? 'unfused' : bundle.manifest.defaultSchedule });
    const errs = await rt.compilationErrors();
    if (errs.length) throw new Error('speech front end: ' + errs.slice(0, 2).join(' | '));
    const s = new SpeechMouth();
    s.rt = rt; s.zero = await rt.saveState();
    s.backend = new MouthBackend(bundle.manifest.meta.ckpt.outputs.phone2, STATES);
    s.shapes = new SpokenShapes(bundle.manifest.meta.ckpt.outputs.phone2, STATES, SAID); s.said = new Float32Array(SAID.length);   // (how far each of Rocketbox's own mouth shapes is made)
    s.queue = []; s.preroll = []; s.carry = new Float32Array(0); s.busy = false; s.active = false;
    s.values = {};
    return s;
  }

  /** Listen to this microphone stream (the lobby's, with echo cancellation on). */
  async start(stream) {
    this.stop();
    const ctx = this.ctx = new AudioContext({ sampleRate: RATE });
    await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' })));
    const node = this.node = new AudioWorkletNode(ctx, 'tap');
    node.port.onmessage = (e) => this.#push(e.data);
    ctx.createMediaStreamSource(stream).connect(node);
  }
  stop() { this.node?.disconnect(); this.ctx?.close(); this.node = this.ctx = null; this.queue = []; this.preroll = []; }
  resume() { if (this.ctx && this.ctx.state !== 'running') this.ctx.resume().catch(() => {}); }

  #push(x) {
    const all = new Float32Array(this.carry.length + x.length); all.set(this.carry); all.set(x, this.carry.length);
    let i = 0;
    for (; i + HOP <= all.length; i += HOP) {
      const hop = all.slice(i, i + HOP);
      if (this.active) this.queue.push(hop);
      else { this.preroll.push(hop); if (this.preroll.length > PREROLL) this.preroll.shift(); }
    }
    this.carry = all.slice(i);
  }

  /** Each frame: speaking says whether to run (the microphone's speech detector). */
  async pump(speaking) {
    if (speaking && !this.active) {           // a new utterance: fresh state, with the pre-roll
      this.active = true; this.rt.loadState(this.zero); this.backend.reset(); this.shapes.reset();
      this.queue = this.preroll.concat(this.queue); this.preroll = [];
    } else if (!speaking && this.active && !this.queue.length) {
      this.active = false;
    }
    if (!this.active) {                        // ease back to rest
      for (const k of Object.keys(this.values)) this.values[k] *= 0.8;
      this.said = this.said.map((x) => (x < 0.004 ? 0 : x * 0.8));
      return;
    }
    if (this.busy || !this.queue.length) return; this.busy = true;
    try {
      if (this.queue.length > WAITING) this.queue.splice(0, this.queue.length - WAITING);
      for (const out of await this.rt.tickMany('x', this.queue.splice(0, AT_ONCE), OUTS, AT_ONCE)) { this.backend.update(out); this.shapes.update(this.backend); }
      const v = {};
      STATES.forEach((s, i) => { const w = this.backend.w[i]; if (w) for (const [k, a] of Object.entries(POSES[s])) v[k] = (v[k] || 0) + w * a; });
      for (const k of MOUTH_NAMES) v[k] = Math.max(0, Math.min(1, v[k] || 0));
      this.values = v; this.said = this.shapes.w.map((x) => Math.min(1, x));
    } finally { this.busy = false; }
  }
}
