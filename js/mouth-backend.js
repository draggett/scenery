// Copied from ../head/js/mouth-backend.js (3 Dec 2026) for the speech-driven mouths (PLAN.md stage P, step 2).
// Backend v1 (stage A1): the vocoder front end's outputs for one 10 ms tick -> weights over the key
// mouth states of data/visemes.json, plus an extra 'jaw' weight. The GNM expression is then
// sum_s w_s * state_s (rest is zero; 'jaw' is -1 on lower_face_region_000).
//
//   const mb = new MouthBackend(phoneNames, stateNames);
//   const w = mb.update({ reg, pitch, ev, phone2 });   // Float32Array over stateNames, smoothed
//
// Steps per tick (frontend-for-head.md §1):
//  1. softmax phone2; each phone votes for one or two states (PHONE_STATES); the probabilities are
//     the weights, so an uncertain phone gives a blend rather than a wrong shape.
//  2. lip contacts are sharpened: once P(P)+P(B)+P(M) (or P(F)+P(V)) passes 0.35 the target moves
//     towards the full bilabial (labiodental) state, so the lips really meet instead of hovering.
//  3. bursts (ev): a peak of sigmoid(ev[0]) above 0.5 after a bilabial stretch releases the lips:
//     for 40 ms the bilabial weight goes to 'mid' and the sharpening is off, so the lips part at
//     the burst rather than when phone2 has moved on.
//  4. openness from the speaker-normalised F1 (ln F1 - ln s) while voiced: moves weight between
//     'open' and 'mid'. F2/rounding is left to phone2 (it is ambiguous).
//  5. loudness: the voicing level against its running maximum drives the extra 'jaw' weight
//     (louder, more open), so stressed syllables open wider.
//  6. gating: P(SIL), and the levels (av, ah, af) relative to the running maximum once they have
//     been low for 150 ms (stop closures and /f/ are quiet but are speech) -> rest.
//  7. a critically damped follower per weight (faster while a lip contact closes or releases),
//     so the mouth cannot move faster than articulators.

export const PHONE_STATES = {
  IY: { spread: 1 }, IH: { spread: 0.6, mid: 0.4 }, EY: { mid: 0.6, spread: 0.4 }, EH: { mid: 1 },
  AE: { open: 0.6, mid: 0.4 }, AA: { open: 1 }, AO: { open: 0.5, rounded: 0.5 }, OW: { rounded: 0.7, mid: 0.3 },
  UH: { rounded: 0.6, mid: 0.4 }, UW: { rounded: 1 }, AH: { mid: 0.6, open: 0.4 }, AX: { mid: 0.6, rest: 0.4 },
  ER: { r: 1 }, AY: { open: 0.6, spread: 0.4 }, AW: { open: 0.6, rounded: 0.4 }, OY: { rounded: 0.6, spread: 0.4 },
  P: { bilabial: 1 }, B: { bilabial: 1 }, M: { bilabial: 1 },
  F: { labiodental: 1 }, V: { labiodental: 1 }, TH: { dental: 1 }, DH: { dental: 1 },
  T: { alveolar: 1 }, D: { alveolar: 1 }, N: { alveolar: 1 }, S: { alveolar: 1 }, Z: { alveolar: 1 },
  L: { alveolar: 1 }, DX: { alveolar: 1 }, NX: { alveolar: 1 },
  SH: { r: 0.6, alveolar: 0.4 }, ZH: { r: 0.6, alveolar: 0.4 }, CH: { r: 0.6, alveolar: 0.4 }, JH: { r: 0.6, alveolar: 0.4 },
  R: { r: 1 }, RR: { r: 1 }, W: { w: 1 }, Y: { spread: 1 },
  K: { velar: 1 }, G: { velar: 1 }, NG: { velar: 1 },
  HH: { mid: 0.5, rest: 0.5 }, Q: { rest: 1 }, SIL: { rest: 1 },
};

// reg decoding (frontend-for-head.md §1.1)
const dB = (v) => 80 * v - 20;
const LNF1 = [6.213, 0.252];
const lnScale = (v) => v * 0.118 + 0.123;

/**
 * Which of Rocketbox's 14 mouth shapes for speech (js/face-shapes.js SAID) each state is; a phone listed under it has one of its own: an s is
 * not made as a t, nor an oo as an oh. (Not in ../head's.)
 */
const SHAPE_OF = { open: 'aa', mid: 'E', spread: 'I', rounded: 'O', w: 'U', r: 'RR', bilabial: 'PP', labiodental: 'FF', dental: 'TH', alveolar: 'DD', velar: 'KK' };
const PHONE_SHAPE = { S: 'SS', Z: 'SS', N: 'nn', L: 'nn', NX: 'nn', SH: 'CH', ZH: 'CH', CH: 'CH', JH: 'CH', UW: 'U', UH: 'U' };
/** The states' smoothed weights, each shared among its shapes by which of its phones were heard in the last 50 ms or so: so the lips meet, part and rest just when the states do. */
export class SpokenShapes {
  constructor(phones, states, shapes) {
    this.n = shapes.length; this.states = states; this.main = states.map((s) => shapes.indexOf(SHAPE_OF[s])); this.heard = states.map(() => new Float32Array(this.n)); this.w = new Float32Array(this.n);
    this.votes = phones.flatMap((ph, p) => Object.entries(PHONE_STATES[ph] || {}).flatMap(([st, w]) => { const s = states.indexOf(st), v = shapes.indexOf(PHONE_SHAPE[ph] ?? SHAPE_OF[st]); return SHAPE_OF[st] && s >= 0 ? [[p, s, v, w]] : []; }));
  }
  reset() { for (const h of this.heard) h.fill(0); this.w.fill(0); }
  update({ prob, w }, dt = 0.01) {
    const old = Math.exp(-dt / 0.05), out = this.w.fill(0); for (const h of this.heard) for (let i = 0; i < this.n; i++) h[i] *= old;
    for (const [p, s, v, k] of this.votes) this.heard[s][v] += (1 - old) * prob[p] * k;
    this.main.forEach((m, s) => { if (m < 0 || !(w[s] > 0)) return; const h = this.heard[s]; let sum = 0.02; for (const x of h) sum += x; for (let i = 0; i < this.n; i++) out[i] += (w[s] * (h[i] + (i === m ? 0.02 : 0))) / sum; });
    return out;
  }
}

export class MouthBackend {
  constructor(phoneNames, stateNames, opts = {}) {
    this.phones = phoneNames; this.states = stateNames;
    this.opts = { omega: 45, omegaFast: 90, f1Gain: 0.8, silGate: 0.6, floorDb: 40, quietHold: 0.15, sharpen: 0.35, release: 0.04, jawGain: 0.6, ...opts };
    const S = stateNames.length, P = phoneNames.length;
    this.map = new Float32Array(P * S);                 // phone -> state weights
    phoneNames.forEach((ph, p) => {
      for (const [st, w] of Object.entries(PHONE_STATES[ph] || { rest: 1 })) {
        const s = stateNames.indexOf(st); if (s >= 0) this.map[p * S + s] = w;
      }
    });
    this.ix = Object.fromEntries(stateNames.map((n, i) => [n, i]));
    this.sil = phoneNames.indexOf('SIL');
    const pix = (names) => names.map((n) => phoneNames.indexOf(n)).filter((i) => i >= 0);
    this.lab = pix(['P', 'B', 'M']); this.ldl = pix(['F', 'V']);
    this.prob = new Float32Array(P); this.target = new Float32Array(S);
    this.w = new Float32Array(S); this.v = new Float32Array(S);
    this.reset();
  }

  reset() {
    this.w.fill(0); this.v.fill(0); if (this.ix.rest !== undefined) this.w[this.ix.rest] = 1;
    this.levelMax = -20; this.quietT = 0; this.info = {};
    this.pb = [0, 0]; this.labHist = 0; this.releaseT = 0; this.bursts = 0;
  }

  /** One tick of front-end outputs -> smoothed state weights (this.w). dt in seconds. */
  update({ reg, pitch, ev, phone2 }, dt = 0.01) {
    const { prob, target, map, opts } = this, S = this.states.length;
    // 1. phone probabilities -> state weights
    let mx = -Infinity; for (const x of phone2) mx = Math.max(mx, x);
    let z = 0; for (let i = 0; i < phone2.length; i++) { prob[i] = Math.exp(phone2[i] - mx); z += prob[i]; }
    target.fill(0); let top = 0;
    for (let p = 0; p < prob.length; p++) {
      prob[p] /= z; if (prob[p] > prob[top]) top = p;
      if (prob[p] > 1e-3) for (let s = 0; s < S; s++) target[s] += prob[p] * map[p * S + s];
    }
    const sum = (ids) => ids.reduce((a, i) => a + prob[i], 0);
    const iB = this.ix.bilabial, iL = this.ix.labiodental, iM = this.ix.mid;
    // 3. bursts: a peak above 0.5 one tick ago (online, one tick late) after lips were closing
    const lab = sum(this.lab);
    this.labHist = Math.max(lab, this.labHist * Math.exp(-dt / 0.05));        // recent bilabial evidence
    const pb = ev ? 1 / (1 + Math.exp(-ev[0])) : 0, [p1, p2] = this.pb;
    if (p1 > 0.5 && p1 >= p2 && p1 >= pb) { this.bursts++; if (this.labHist > 0.3) this.releaseT = opts.release; }
    this.pb = [pb, p1];
    let fast = false;
    if (this.releaseT > 0 && iB !== undefined) {
      this.releaseT -= dt; fast = true;
      if (iM !== undefined) target[iM] += target[iB]; target[iB] = 0;
    } else {
      // 2. sharpen lip contacts towards the full state
      for (const [ids, si] of [[this.lab, iB], [this.ldl, iL]]) {
        if (si === undefined) continue;
        const k = Math.min(1, Math.max(0, (sum(ids) - opts.sharpen) / 0.3));
        if (k > 0) { for (let s = 0; s < S; s++) target[s] *= 1 - k; target[si] += k; fast = true; }
      }
    }
    // 4. openness from speaker-normalised F1, while voiced
    const voiced = 1 / (1 + Math.exp(-pitch[108]));
    const f1n = Math.exp(reg[3] * LNF1[1] + LNF1[0] - lnScale(reg[10]));
    const iO = this.ix.open;
    let open = 0, vowelish = 0;
    if (iO !== undefined && opts.f1Gain > 0) {
      // 0 at 450 Hz (mid), 1 at 750 Hz (/a/), negative below: shift weight between open and mid/closer states
      open = Math.max(-0.6, Math.min(1, (Math.log(f1n) - Math.log(450)) / Math.log(750 / 450))) * opts.f1Gain * voiced;
      vowelish = 1 - (target[this.ix.bilabial] || 0) - (target[this.ix.labiodental] || 0) - (target[this.ix.dental] || 0)
        - (target[this.ix.alveolar] || 0) - (target[this.ix.velar] || 0) - (target[this.ix.rest] || 0);
      const amt = Math.max(0, vowelish) * open * 0.5;
      if (amt > 0) { const take = Math.min(amt, target[iM] || 0); target[iM] -= take; target[iO] += take; }
      else if (amt < 0) { const take = Math.min(-amt, target[iO] || 0); target[iO] -= take; target[iM] += take; }
    }
    // 6. gating: silence prob and level relative to the running maximum
    const level = Math.max(dB(reg[0]), dB(reg[1]), dB(reg[2]));
    this.levelMax = Math.max(level, this.levelMax - 2 * dt);   // the maximum decays 2 dB/s
    // 5. loudness -> jaw: voicing level 0..20 dB under the maximum maps to +1..-1
    const iJ = this.ix.jaw;
    if (iJ !== undefined) {
      const rel = Math.max(-1, Math.min(1, (dB(reg[0]) - (this.levelMax - 10)) / 10));
      target[iJ] = opts.jawGain * rel * Math.max(0, vowelish) * voiced;
    }
    // stop closures and weak fricatives are quiet too, so the level gates only after quietHold s
    const quiet = Math.min(1, Math.max(0, (this.levelMax - opts.floorDb - level) / 10 + 0.5));
    this.quietT = quiet > 0.5 ? this.quietT + dt : 0;
    const quietGate = this.quietT > opts.quietHold ? quiet : 0;
    const pSil = this.sil >= 0 ? prob[this.sil] : 0;
    const gate = Math.max(quietGate, pSil > opts.silGate ? 1 : pSil);   // 1 -> rest
    for (let s = 0; s < S; s++) target[s] *= 1 - gate;     // includes the jaw weight
    if (this.ix.rest !== undefined) target[this.ix.rest] += gate;
    // 7. critically damped follower
    const om = fast ? opts.omegaFast : opts.omega, w = this.w, v = this.v;
    const ex = Math.exp(-om * dt);       // exact step for a constant target: stable at any om*dt
    for (let s = 0; s < S; s++) {
      const e = w[s] - target[s], c = v[s] + om * e;
      w[s] = target[s] + (e + c * dt) * ex; v[s] = (v[s] - om * c * dt) * ex;
    }
    this.info = { top: this.phones[top], pTop: prob[top], pSil, level, levelMax: this.levelMax, gate, voiced, f1n, open, burst: pb, release: this.releaseT > 0, bursts: this.bursts };
    return w;
  }
}
