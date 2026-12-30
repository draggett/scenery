// MediaPipe Face Landmarker (Apache 2.0): 478 landmarks + 52 blendshapes per video frame.
// Copied from ../head/js/face-tracker.js (2 Dec 2026; the FaceTracker class only, the segmenter left
// out). Loaded on first use from jsDelivr (the wasm runtime) and Google's model bucket (3.7 MB,
// float16); the camera image stays in the browser, only the numbers derived from it are used.

import { SMALL_CHIP } from './pixels.js';
const VER = '0.10.34';
const BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VER}`;
const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

/** ms from one look at the face to the next, the last having held the page up `waited` ms: 30 a second where it is quick; where the page waits long for a busy
 *  graphics chip, the look takes no more than about a third of the time, 10 a second at the least (Dave's Chromebook, 26 Dec: 46 ms in every frame). */
export const lookEvery = (waited) => (waited > 14 ? Math.min(100, 3 * waited) : 30);

// Following a face on the graphics chip is WebGL beside the world's WebGPU, in the one process of the browser that draws. On Dave's iPad that process ended after three to
// five minutes with the camera on (30 Dec, four times, however little memory the page held), so there the processor does it: the same points, 14 ms a look
// on a Mac against 16, no drawing on the chip instead of 121 pieces a look (one copy of the picture through it is left). ?facechip=1 or 0 for either anywhere.
const asked = new URLSearchParams(globalThis.location?.search || '').get('facechip');
export const ONCHIP = asked ? asked !== '0' : !SMALL_CHIP;

/** What a tracker of a live face is made from, here or on a thread of its own (js/face-follower.js). */
export const LIVE = { bundle: `${BASE}/vision_bundle.mjs`, wasm: `${BASE}/wasm`, options: { baseOptions: { modelAssetPath: MODEL, delegate: ONCHIP ? 'GPU' : 'CPU' }, runningMode: 'VIDEO', numFaces: 1,
  outputFaceBlendshapes: true, outputFacialTransformationMatrixes: false } };

export class FaceTracker {
  static async create() {
    const mp = await import(`${BASE}/vision_bundle.mjs`);
    const fs = await mp.FilesetResolver.forVisionTasks(`${BASE}/wasm`);
    const t = new FaceTracker();
    t.lm = await mp.FaceLandmarker.createFromOptions(fs, LIVE.options);
    t.lastTs = -1;
    return t;
  }

  /** A video frame; timestamps must increase. -> { landmarks, blendshapes, aspect } or null (no face). */
  detectVideo(video, ts = performance.now()) {
    if (ts <= this.lastTs) ts = this.lastTs + 1; this.lastTs = ts;
    const r = this.lm.detectForVideo(video, ts);   // (its points are smoothed over time and trail a moving head: for a kept picture, pointsInPictures below)
    if (!r.faceLandmarks?.length) return null;
    return { landmarks: r.faceLandmarks[0], blendshapes: r.faceBlendshapes?.[0]?.categories || null, aspect: video.videoWidth / video.videoHeight };
  }
}

/**
 * The face's 478 points found in kept pictures themselves (Dave, 21 Dec: his pupil, nose and lips were marked off the face: the
 * points came from the live tracker, smoothed over time, and the picture was copied from the video a moment later; with his head
 * moving they were 42 pixels apart). pictures: [canvas or ImageData]. -> per picture [[x, y, z]] in its pixels (z on the same scale), or null (no face found).
 */
export async function pointsInPictures(pictures) {
  const mp = await import(`${BASE}/vision_bundle.mjs`), fs = await mp.FilesetResolver.forVisionTasks(`${BASE}/wasm`);
  const make = (delegate) => mp.FaceLandmarker.createFromOptions(fs, { baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'IMAGE', numFaces: 1 });
  const lm = await make('GPU').catch(() => make('CPU'));
  try {
    return pictures.map((p) => {
      const c = document.createElement('canvas'); c.width = p.width; c.height = p.height; const g = c.getContext('2d'); if (p instanceof ImageData) g.putImageData(p, 0, 0); else g.drawImage(p, 0, 0);
      const f = lm.detect(c).faceLandmarks?.[0]; return f ? f.map((q) => [q.x * c.width, q.y * c.height, q.z * c.width]) : null;
    });
  } finally { lm.close(); }
}
