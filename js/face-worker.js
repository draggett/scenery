// The face looked for on a thread of its own, for js/face-follower.js: a plain worker, not a module one, since MediaPipe loads its
// runtime with importScripts. In: { bundle, wasm, options } once, then { id, frame, ts, keep }. Out: { ready } or { error }, then
// { id, landmarks, blendshapes, aspect, took, frame (kept, when asked) }, landmarks null where there is no face.
let lm = null;
self.onmessage = async ({ data: m }) => {
  if (m.bundle) {
    try {
      const mp = await import(m.bundle), fs = await mp.FilesetResolver.forVisionTasks(m.wasm);
      lm = await mp.FaceLandmarker.createFromOptions(fs, m.options); self.postMessage({ ready: true });
    } catch (e) { self.postMessage({ error: String(e?.message ?? e) }); }
    return;
  }
  const { id, frame, ts, keep } = m, t0 = performance.now(), W = frame.displayWidth ?? frame.width, H = frame.displayHeight ?? frame.height;
  let r = null, wrong; try { r = lm.detectForVideo(frame, ts); } catch (e) { wrong = String(e?.message ?? e); }
  if (!keep) frame.close();
  const L = r?.faceLandmarks?.[0];
  self.postMessage({ id, wrong, landmarks: L ? L.map(({ x, y, z }) => ({ x, y, z })) : null, blendshapes: r?.faceBlendshapes?.[0]?.categories.map(({ categoryName, score }) => ({ categoryName, score })) ?? null,
    aspect: W / H, took: performance.now() - t0, ...(keep && { frame }) }, keep ? [frame] : []);
};
