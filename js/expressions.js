// Photos of a face relaxed and making four expressions, to judge (the light, the camera) and to measure (what moves, which lines
// appear): expressions.html (Dave, 22 Dec: "Will you show me the photos you make, so I can judge the lighting and the effect of
// switching cameras?"). A page of its own, linked from nowhere yet. The photos are kept in this browser (IndexedDB) and leave it only by "Save".
import { FaceTracker, pointsInPictures } from './face-tracker.js';
import { disgust } from './face-drive.js';
import { inside, OVAL } from './face-texture.js';
import { headFit, keepPack, keptPack, laidOut, packExpressions, skinAt } from './face-creases.js';

const $ = (id) => document.getElementById(id), LOCAL = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const LIN = new Float32Array(256).map((_, i) => { const c = i / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
const wait = (ms) => new Promise((r) => setTimeout(r, ms)), esc = (s) => String(s).replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
const status = (t) => { $('status').textContent = t; };

/** Each expression: what to say, how far it is made (from the live tracker's values b, less those of the relaxed face), what to tell of its movement (m: mm). */
const two = (b, k) => ((b[k + 'Left'] || 0) + (b[k + 'Right'] || 0)) / 2;
// ("at least": on plain skin the face finder has nothing to hold on to and mostly guesses: with a photo's features moved by known
// amounts it gave brows 5.4 of 6 mm and mouth corners 6.9 of 8.6, but cheeks 1.4 of 4 and the brows' coming together 0.7 of 6)
const up = (v) => Math.max(0, v);
const FACES = [
  { id: 'relaxed', name: 'Relaxed', say: 'Relax your face, eyes on the camera', of: () => 1 },
  { id: 'smile', name: 'Smile', say: 'A broad smile, lips closed', of: (b) => two(b, 'mouthSmile'), tell: (m) => `The corners of your mouth move about ${m.corner} mm, your cheeks rise at least ${up(m.cheek)} mm.`, clear: (m) => m.corner >= 3 },
  { id: 'browsup', name: 'Brows up', say: 'Raise your eyebrows as high as you can', of: (b) => ((b.browInnerUp || 0) + two(b, 'browOuterUp')) / 2, tell: (m) => `Your brows rise about ${up(m.brow)} mm.`, clear: (m) => m.brow >= 2 },
  { id: 'frown', name: 'Frown', say: 'Frown: pull your eyebrows down and together', of: (b) => 1.5 * two(b, 'browDown'), tell: (m) => `Your brows drop about ${up(-m.brow)} mm and come at least ${up(m.together)} mm closer together.`, clear: (m) => m.brow <= -1.2 || m.together >= 1.2 },
  { id: 'screwed', name: 'Eyes screwed up', say: 'Screw up your eyes, as in bright sun', of: (b) => two(b, 'eyeSquint') + two(b, 'cheekSquint'), tell: (m) => `Your eyes close by about ${up(m.lids)} mm, your cheeks rise at least ${up(m.cheek)} mm.`, clear: (m) => m.lids >= 1.2 },
  // (added 31 Dec, to be taken if one likes: the first five do by themselves; js/face-creases.js)
  { id: 'sneer', name: 'Disgust', say: 'Wrinkle your nose and lift your upper lip, as at a bad smell', of: (b) => disgust((n) => b[n] || 0), also: (lm, rest) => 2.5 * Math.max(0, 1 - philtrum(lm) / philtrum(rest)), tell: (m) => `Your upper lip rises about ${up(m.lip)} mm.`, clear: (m, p) => p.seen >= 0.06 },
  { id: 'press', name: 'Lips pressed', say: 'Press your lips tightly together, without a smile', of: (b) => two(b, 'mouthPress') - 2 * two(b, 'mouthSmile'), tell: () => '', clear: (m, p) => p.seen >= 0.06 },
];
/** From the nose down to the lip, against the nose's own length (so that nodding tells less): shorter as the lip lifts. The finder's points see that where its values miss it. */
const philtrum = (l) => Math.hypot(l[2][0] - l[0][0], l[2][1] - l[0][1]) / Math.max(1e-6, Math.hypot(l[168][0] - l[2][0], l[168][1] - l[2][1]));
const FIVE = FACES.slice(0, 5), LATER = FACES.slice(5);

// ---- the photos kept
const db = new Promise((res, rej) => { const q = indexedDB.open('scenery-expressions', 1); q.onupgradeneeded = () => q.result.createObjectStore('photos', { keyPath: 'id' }); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
const tx = async (mode, f) => { const d = await db; return new Promise((res, rej) => { const t = d.transaction('photos', mode), r = f(t.objectStore('photos')); t.oncomplete = () => res(r?.result); t.onerror = t.onabort = () => rej(t.error); }); };
const keep = (p) => tx('readwrite', (s) => s.put({ ...p, canvas: undefined, data: undefined, effect: undefined })).catch((e) => status(`This browser could not keep the photo (${e?.message || 'no room'}): save it before you leave.`));
const photos = new Map();                                     // id -> { id, kind, camera, when, W, H, crop, lm, blob, checks, scores, blur }
async function opened(p) {
  if (p.canvas) return p;
  const bmp = await createImageBitmap(p.blob); p.canvas = new OffscreenCanvas(bmp.width, bmp.height); const g = p.canvas.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0); p.data = g.getImageData(0, 0, bmp.width, bmp.height); return p;
}

// ---- how a picture does
/** data: ImageData of a crop at (x0, y0); lm: the points in the whole frame's pixels. */
function judge(data, crop, lm) {
  const W = data.width, H = data.height, d = data.data, w = Math.hypot(lm[454][0] - lm[234][0], lm[454][1] - lm[234][1]), r = Math.max(2, Math.round(w / 45));
  const patch = (ids) => { const s = [0, 0, 0]; let n = 0; for (const i of ids) for (let y = -r; y <= r; y++) for (let x = -r; x <= r; x++) { const X = Math.round(lm[i][0] - crop[0]) + x, Y = Math.round(lm[i][1] - crop[1]) + y; if (X < 0 || Y < 0 || X >= W || Y >= H) continue; const o = 4 * (Y * W + X); for (let c = 0; c < 3; c++) s[c] += LIN[d[o + c]]; n++; } return s.map((v) => v / Math.max(1, n)); };
  const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2], R = lum(patch([50, 205, 117])), L = lum(patch([280, 425, 346])), all = patch([50, 280, 151, 205, 425, 9]), rb = all[0] / Math.max(1e-6, all[2]);
  let burnt = 0, n = 0; const oval = OVAL.map((i) => [lm[i][0] - crop[0], lm[i][1] - crop[1]]), xs = oval.map((p) => p[0]), ys = oval.map((p) => p[1]), st = Math.max(2, Math.round(w / 80));
  for (let y = Math.max(0, Math.min(...ys)) | 0; y < Math.min(H, Math.max(...ys)); y += st) for (let x = Math.max(0, Math.min(...xs)) | 0; x < Math.min(W, Math.max(...xs)); x += st) if (inside(oval, x, y) > w * 0.04) { const o = 4 * (y * W + x); n++; if (Math.max(d[o], d[o + 1], d[o + 2]) >= 253) burnt++; }
  return { w, side: Math.max(L, R) / Math.max(1e-6, Math.min(L, R)), lighter: L > R ? 'left' : 'right', light: lum(all), rb, burnt: n ? burnt / n : 0, detail: detail(data, crop, lm, w), ...facing(lm) };
}
/** The skin's finest detail: brightness against the few pixels round it, % (cheeks and forehead), with the face taken at 400 pixels wide. */
function detail(data, crop, lm, w) {
  const k = 400 / w, at = (x, y) => { x = Math.max(0, Math.min(data.width - 2, x)); y = Math.max(0, Math.min(data.height - 2, y)); const X = x | 0, Y = y | 0, a = x - X, b = y - Y, g = (i, j) => LIN[data.data[4 * ((Y + j) * data.width + X + i) + 1]]; return (g(0, 0) * (1 - a) + g(1, 0) * a) * (1 - b) + (g(0, 1) * (1 - a) + g(1, 1) * a) * b; };
  const N = 30, of = [50, 280, 151].map((i) => {
    let s = 0, n = 0; const v = new Float32Array(N * N); for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) v[y * N + x] = at(lm[i][0] - crop[0] + (x - N / 2) / k, lm[i][1] - crop[1] + (y - N / 2) / k);
    for (let y = 2; y < N - 2; y++) for (let x = 2; x < N - 2; x++) { let m = 0; for (let q = -2; q <= 2; q++) for (let p = -2; p <= 2; p++) m += v[(y + q) * N + x + p] / 25; s += ((v[y * N + x] - m) / Math.max(1e-4, m)) ** 2; n++; }
    return s / n;
  }).sort((a, b) => a - b);
  return 100 * Math.sqrt(of[1]);                               // (the middle one of the three: a shadow's edge or a hair in one is not skin)
}
/** How far the head is turned and tipped (radians; + to its own left, + up). */
function facing(lm) { return { yaw: Math.atan2(lm[454][2] - lm[234][2], Math.hypot(lm[454][0] - lm[234][0], lm[454][1] - lm[234][1])), tip: Math.atan2(lm[10][2] - lm[152][2], lm[152][1] - lm[10][1]) }; }
function told(c, blur) {
  const line = (ok, t) => `<p class="${ok ? 'good' : 'warn'}">${ok ? '✓' : '!'} ${t}</p>`;
  return (blur ? line(false, 'The Mac’s <b>Portrait</b> effect is on, which softens the picture. Turn it off: the green camera icon in the menu bar.') : '')
    + line(c.w >= 400, `Your face is ${Math.round(c.w)} pixels wide${c.w >= 400 ? '.' : ': come closer to the camera.'}`)
    + line(c.side < 1.3, c.side < 1.3 ? 'The light is even from side to side.' : `Your ${c.lighter} cheek is ${c.side.toFixed(1)} times as bright as the other: turn towards the light.`)
    + line(c.light > 0.1 && c.burnt < 0.01, c.light <= 0.1 ? 'Rather dark: more light on your face.' : c.burnt >= 0.01 ? 'Parts are burnt out to white: softer light.' : 'Bright enough, and nothing burnt out.')
    + line(c.rb > 1.4 && c.rb < 4, c.rb <= 1.4 ? 'The light is bluish, as from a screen.' : c.rb >= 4 ? 'The light is very orange.' : 'The light’s colour looks natural.');
}

// ---- the camera
const cam = { stream: null, tracker: null, last: null, frame: new OffscreenCanvas(2, 2) };
const NEAR = 0.16;                                             // turned no further than this (radians) for a photo
async function start(id) {
  cam.stream?.getTracks().forEach((t) => t.stop()); cam.last = null; status('Starting the camera…');
  const want = { width: { ideal: 1920 }, height: { ideal: 1080 }, ...(id ? { deviceId: { exact: id } } : {}) };
  cam.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: want }).catch((e) => { if (!id || e.name === 'NotAllowedError') throw e; return navigator.mediaDevices.getUserMedia({ audio: false, video: { ...want, deviceId: undefined } }); });
  $('video').srcObject = cam.stream; await $('video').play();
  const s = cam.stream.getVideoTracks()[0].getSettings(), devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
  $('dev').replaceChildren(...devs.map((d, i) => new Option(d.label || `Camera ${i + 1}`, d.deviceId))); $('dev').value = s.deviceId || ''; $('which').hidden = false;
  if (!cam.tracker) { status('Loading the face finder…'); cam.tracker = await FaceTracker.create(); }
  $('cam').textContent = 'Stop the camera'; status(''); for (const b of ['test', 'all', 'two']) $(b).disabled = false; draw(); look();
}
function stop() { run = 0; cam.stream?.getTracks().forEach((t) => t.stop()); cam.stream = null; $('video').srcObject = null; cam.last = null; $('cam').textContent = 'Start the camera'; for (const b of ['test', 'all', 'two']) $(b).disabled = true; $('checks').innerHTML = '<p class="dim">The camera is off.</p>'; $('meter').style.width = 0; draw(); }
/** The video's present frame, copied, and the face in that same copy (the points of a later frame would sit off it). */
function see() {
  const v = $('video'), W = v.videoWidth, H = v.videoHeight; if (!cam.stream || !W) return null;
  const c = cam.frame; if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } c.getContext('2d', { willReadFrequently: true }).drawImage(v, 0, 0);
  c.videoWidth = W; c.videoHeight = H; const r = cam.tracker.detectVideo(c); if (!r) return null;
  return { W, H, lm: r.landmarks.map((p) => [p.x * W, p.y * H, p.z * W]), b: Object.fromEntries((r.blendshapes || []).map((q) => [q.categoryName, q.score])) };
}
const cropOf = (s) => { const xs = s.lm.map((p) => p[0]), ys = s.lm.map((p) => p[1]), a = Math.min(...xs), b = Math.max(...xs), t = Math.min(...ys), u = Math.max(...ys), x0 = Math.max(0, Math.floor(a - 0.25 * (b - a))), y0 = Math.max(0, Math.floor(t - 0.45 * (u - t))), x1 = Math.min(s.W, Math.ceil(b + 0.25 * (b - a))), y1 = Math.min(s.H, Math.ceil(u + 0.2 * (u - t))); return [x0, y0, x1 - x0, y1 - y0]; };
const blurred = () => cam.stream?.getVideoTracks()[0].getSettings().backgroundBlur === true;
let looking = false;
async function look() {                                         // the checks beside the live picture, twice a second
  if (looking) return; looking = true;
  while (cam.stream) {
    if (!run && !busy) {
      const s = see(); cam.last = s;
      if (cam.stream) $('checks').innerHTML = s ? (() => { const k = cropOf(s), c = judge(cam.frame.getContext('2d').getImageData(...k), k, s.lm); return told(c, blurred()) + `<p class="dim">Skin detail ${c.detail.toFixed(1)}. ${s.W} × ${s.H} pixels.</p>`; })() : '<p class="warn">! No face in the picture.</p>';
    }
    await wait(500);
  }
  looking = false;
}
let beeper = null;
function beep(hz) { try { beeper ??= new AudioContext(); beeper.resume(); const o = beeper.createOscillator(), g = beeper.createGain(); o.frequency.value = hz; g.gain.value = 0.15; o.connect(g); g.connect(beeper.destination); o.start(); o.stop(beeper.currentTime + 0.09); } catch { /* no sound */ } }

// ---- taking a photo
let run = 0, busy = false;
/** The frame as a photo: a crop, its points found again in the picture itself. */
async function photoOf(best, kind) {
  const c = best.canvas, blob = await c.convertToBlob({ type: 'image/png' }); let lm = best.lm;
  try { const f = (await pointsInPictures([c]))[0]; if (f) lm = f.map((p) => [p[0] + best.crop[0], p[1] + best.crop[1], p[2]]); } catch { /* the live ones stay */ }
  const data = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height), t = cam.stream?.getVideoTracks()[0];
  return { id: kind === 'test' ? 'test-' + Date.now() : kind, kind, camera: t?.label || $('dev').selectedOptions[0]?.text || 'camera', when: Date.now(), W: best.W, H: best.H, crop: best.crop, lm, scores: best.b, blur: blurred(), blob, checks: judge(data, best.crop, lm), canvas: c, data };
}
function grab(s) { const crop = cropOf(s), canvas = new OffscreenCanvas(crop[2], crop[3]); canvas.getContext('2d', { willReadFrequently: true }).drawImage(cam.frame, ...crop, 0, 0, crop[2], crop[3]); return { ...s, crop, canvas }; }
/** One expression: time to make it, then the best of two seconds: made furthest, held still, looking at the camera. -> a photo, or null (stopped). */
async function take(face, me, relaxed) {
  $('say').textContent = face.say; beep(440); const t0 = performance.now(), READY = 2200, HOLD = 2200; let first = null, best = null, was = null, held = 0, last = t0;
  while (run === me && cam.stream) {
    const s = see(), now = performance.now(), dt = Math.min(150, now - last); last = now;
    if (s) first ??= s.lm;                                       // (as the beep goes: the face not made yet, the head as it is now)
    if (s && now - t0 > READY) {
      const f = facing(s.lm), eyes = Math.hypot(s.lm[263][0] - s.lm[33][0], s.lm[263][1] - s.lm[33][1]), move = was ? [1, 33, 263, 152].reduce((q, i) => q + Math.hypot(s.lm[i][0] - was[i][0], s.lm[i][1] - was[i][1]), 0) / 4 / eyes : 0.05;
      if (Math.abs(f.yaw) > NEAR) $('say').textContent = 'Look straight at the camera'; else {
        $('say').textContent = face.say + ' — hold it'; held += dt;
        const blink = face.id === 'screwed' || face.id === 'sneer' ? 0 : two(s.b, 'eyeBlink'), made = face.id === 'relaxed' ? 1 - Math.max(two(s.b, 'mouthSmile'), s.b.jawOpen || 0, s.b.browInnerUp || 0) : face.of(s.b) - (relaxed ? face.of(relaxed.scores) : 0) + (first ? face.also?.(s.lm, first) ?? 0 : 0), score = made - 0.7 * blink - 6 * move - Math.abs(f.yaw) - (s.b.jawOpen || 0) * 0.5;
        if (!best || score > best.score) best = { ...grab(s), score, made };
      }
    }
    if (s) was = s.lm; $('meter').style.width = `${Math.min(100, (100 * held) / HOLD)}%`;
    if (held >= HOLD && best) break;
    await wait(20);
  }
  $('meter').style.width = 0; if (run !== me || !best) return null;
  beep(1100); $('say').textContent = 'Done'; const p = await photoOf(best, face.id); p.made = best.made; return p;
}
async function series(list) {
  if (run || !cam.stream) return; let took = 0; const me = (run = Date.now()); for (const b of ['test', 'all', 'two', 'dev', 'save', 'wipe']) $(b).disabled = true; $('stop').hidden = false; draw();
  try {
    for (const f of list) {
      const p = await take(f, me, photos.get('relaxed')); if (!p) break;
      photos.set(p.id, p); took++; await keep(p); if (f.id === 'relaxed') for (const q of photos.values()) q.effect = null; draw(); await wait(500);
    }
  } catch (e) { status(`That photo failed: ${e.message}`); }
  run = 0; $('say').textContent = ''; $('stop').hidden = true; for (const b of ['test', 'all', 'two', 'dev']) $(b).disabled = !cam.stream; draw();
  if (took && five()) wearNow();                         // (Dave, 22 Dec: taken, but did not know whether they were applied)
}

// ---- what an expression changes
/** An expression against the relaxed face: { mm: figures, to: the points with the head's own movement taken out, lines: a picture of the lines that appear }. */
function effectOf(p, base) {
  const { to } = headFit(p.lm, base.lm), B = base.lm, k = 90 / Math.hypot(B[263][0] - B[33][0], B[263][1] - B[33][1]);   // (mm a pixel: the eyes' outer corners taken as 9 cm apart)
  const roll = Math.atan2(B[263][1] - B[33][1], B[263][0] - B[33][0]), up = [Math.sin(roll), -Math.cos(roll)], across = [Math.cos(roll), Math.sin(roll)];
  const mean = (ids, f) => ids.reduce((s, i) => s + f(i), 0) / ids.length, rise = (i) => ((to[i][0] - B[i][0]) * up[0] + (to[i][1] - B[i][1]) * up[1]) * k, gap = (X, a, b) => Math.abs((X[a][0] - X[b][0]) * across[0] + (X[a][1] - X[b][1]) * across[1]) * k, open = (X, a, b) => Math.hypot(X[a][0] - X[b][0], X[a][1] - X[b][1]) * k, one = (v) => { const r = Math.round(v * 10) / 10; return r || 0; };
  const mm = { lip: one(mean([37, 0, 267], rise)), corner: one(mean([61, 291], (i) => Math.hypot(to[i][0] - B[i][0], to[i][1] - B[i][1]) * k)), cheek: one(mean([50, 280, 205, 425], rise)), brow: one(mean([105, 334, 107, 336], rise)), together: one(gap(B, 107, 336) - gap(to, 107, 336)), lids: one(((open(B, 159, 145) - open(to, 159, 145)) + (open(B, 386, 374) - open(to, 386, 374))) / 2) };
  // where it is darker than the relaxed photo, both without their broad light, a line has appeared
  const { W, H, colour, diff, place } = laidOut(p, base), skin = skinAt(place), out = new ImageData(new Uint8ClampedArray(colour.data), W, H); let area = 0, n = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const k = skin(x, y); if (!k) continue; const o = y * W + x, t = Math.max(0, Math.min(1, (-diff[o] - 0.05) / 0.12)) * k; n++; if (diff[o] < -0.08) area++;
    out.data[4 * o] += (255 - out.data[4 * o]) * t; for (const c of [1, 2]) out.data[4 * o + c] *= 1 - 0.8 * t;
  }
  const canvas = new OffscreenCanvas(W, H); canvas.getContext('2d').putImageData(out, 0, 0);
  return { mm, to, lines: canvas, share: n ? area / n : 0 };
}

// ---- the page
const dpr = Math.min(2, window.devicePixelRatio || 1);
/** The face at the same size and place in every card. */
function portrait(p) {
  const c = document.createElement('canvas'), W = Math.round(300 * dpr), H = Math.round(375 * dpr), L = p.lm, w = Math.hypot(L[454][0] - L[234][0], L[454][1] - L[234][1]), s = (0.72 * W) / w; c.width = W; c.height = H;
  const x0 = L[6][0] - W / 2 / s, y0 = L[6][1] - (0.42 * H) / s, g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.setTransform(s, 0, 0, s, (p.crop[0] - x0) * s, (p.crop[1] - y0) * s); g.drawImage(p.canvas, 0, 0); g.setTransform(1, 0, 0, 1, 0, 0); c.place = (q) => [(q[0] - x0) * s, (q[1] - y0) * s]; return c;
}
/** From the brows to under one eye, close up: the same part of the face at the same size whatever the camera. */
function closeUp(p) {
  const c = document.createElement('canvas'), W = Math.round(300 * dpr), H = Math.round(190 * dpr), L = p.lm, w = Math.hypot(L[454][0] - L[234][0], L[454][1] - L[234][1]) * 0.42, s = W / w, m = [(L[9][0] + L[263][0]) / 2, (L[9][1] + L[347][1]) / 2]; c.width = W; c.height = H;
  const g = c.getContext('2d'); g.imageSmoothingEnabled = s < 3; g.setTransform(s, 0, 0, s, (p.crop[0] - m[0]) * s + W / 2, (p.crop[1] - m[1]) * s + H / 2); g.drawImage(p.canvas, 0, 0); return c;
}
const button = (t, f, off) => { const b = document.createElement('button'); b.textContent = t; b.onclick = f; b.disabled = !!off; return b; };
const html = (tag, h) => { const e = document.createElement(tag); e.innerHTML = h; return e; };
let drawn = 0;
async function draw() {
  const me = ++drawn, tests = [...photos.values()].filter((p) => p.kind === 'test').sort((a, b) => b.when - a.when); for (const p of photos.values()) await opened(p); if (me !== drawn) return;
  const best = tests.length > 1 ? Math.max(...tests.map((p) => p.checks.detail)) : 0;
  $('tests').replaceChildren(...tests.map((p) => {
    const e = html('div', `<h3>${esc(p.camera)}</h3>`); e.className = 'card'; const c = portrait(p), z = closeUp(p); c.setAttribute('role', 'img'); c.setAttribute('aria-label', 'Your face'); z.setAttribute('role', 'img'); z.setAttribute('aria-label', 'Close-up of brow and eye');
    e.append(c, z, html('div', `<p class="dim">${new Date(p.when).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}, ${p.W} × ${p.H}. Skin detail ${p.checks.detail.toFixed(1)}${best && p.checks.detail === best ? ', the most here' : ''}.</p>` + told(p.checks, p.blur)), button('Delete', async () => { photos.delete(p.id); await tx('readwrite', (s) => s.delete(p.id)); draw(); }, run)); return e;
  }));
  const base = photos.get('relaxed'), layer = $('layer').value;
  $('faces').replaceChildren(...FACES.map((f) => {
    const p = photos.get(f.id), e = html('div', `<h3>${f.name}</h3>`); e.className = 'card';
    if (!p) e.append(html('div', '<div class="none">not taken yet</div>'));
    else {
      const other = f !== FACES[0] && base && base.camera !== p.camera; if (f !== FACES[0] && base && !other) p.effect ??= effectOf(p, base); if (p.effect && LATER.includes(f)) p.seen = f.of(p.scores) - f.of(base.scores);
      let c = portrait(p); if (p.effect && layer !== 'photo') {
        const g = c.getContext('2d'); if (layer === 'lines') { g.drawImage(p.effect.lines, 0, 0, c.width, c.height); }
        else { c = portrait(base); const q = c.getContext('2d'); q.strokeStyle = '#ffe34d'; q.lineWidth = 1.5 * dpr; q.beginPath(); for (let i = 0; i < 468; i += 2) { const a = c.place(base.lm[i]), b = c.place(p.effect.to[i]); if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1.5 * dpr) continue; q.moveTo(...a); q.lineTo(...b); } q.stroke(); }
      }
      c.setAttribute('role', 'img'); c.setAttribute('aria-label', `Your face: ${f.name}`); e.append(c);
      const weak = p.effect && !f.clear(p.effect.mm, p), side = p.checks.side >= 1.3 ? `<p class="warn">! Your ${p.checks.lighter} cheek is ${p.checks.side.toFixed(1)} times as bright.</p>` : '';
      e.append(html('div', (p.effect ? `<p>${f.tell(p.effect.mm)}</p>` : '') + (weak ? `<p class="warn">! ${LATER.includes(f) ? 'The camera hardly tells it from your relaxed face, so it is left out. Take it again if you like: the others work without it.' : 'It hardly differs from the relaxed face. Exaggerate, and take it again.'}</p>` : '') + (other ? '<p class="warn">! Another camera than the relaxed face: take them all with one.</p>' : '') + (f !== FACES[0] && !base ? '<p class="warn">! Take the relaxed face too.</p>' : '') + side + `<p class="dim">${esc(p.camera)}</p>`));
    }
    e.append(button(p ? 'Take again' : 'Take', () => series([f]), !cam.stream || run)); return e;
  }));
  $('save').disabled = $('wipe').disabled = !photos.size || !!run; $('wear').disabled = !base || !FACES.some((f) => f !== FACES[0] && photos.has(f.id)) || !!run; shown();
}
$('layer').onchange = draw; $('cam').onclick = () => (cam.stream ? stop() : begin()); $('dev').onchange = (e) => begin(e.target.value);
const begin = (id) => start(id || localStorage.getItem('scenery.camId') || '').catch((e) => { if (cam.stream) stop(); status(e.name === 'NotAllowedError' ? 'The browser may not use the camera: allow it in the address bar, and start again.' : `The camera did not start: ${e.message}`); });
$('test').onclick = async () => { if (busy || run) return; busy = true; $('test').disabled = true; try { const s = see(); if (!s) status('No face in the picture.'); else { status(''); const p = await photoOf(grab(s), 'test'); beep(1100); photos.set(p.id, p); await keep(p); await draw(); } } catch (e) { status(`That photo failed: ${e.message}`); } busy = false; $('test').disabled = !cam.stream; };
$('all').onclick = () => series(FIVE); $('two').onclick = () => series(LATER); $('stop').onclick = () => { run = 0; };
$('savehelp').textContent = LOCAL ? 'Saves them on this machine, in the project’s captures folder. They are kept out of git and off the server.' : 'Downloads them as one file. Nothing goes to the server.';
$('save').onclick = async () => {
  $('save').disabled = true; $('saved').textContent = 'Saving…';
  try {
    const views = await Promise.all([...photos.values()].map(async (p, i) => ({ name: p.kind === 'test' ? `test${i + 1}` : p.id, png: await new Promise((r) => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(p.blob); }), crop: p.crop, frame: [p.W, p.H], landmarks: p.lm.map((q) => q.map((v) => +v.toFixed(2))), blendshapes: p.scores, camera: p.camera, when: p.when, checks: p.checks, mm: p.effect?.mm })));
    const text = JSON.stringify({ note: 'expressions.html', views });
    if (LOCAL) { const r = await fetch('/dev/capture', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: text }); if (!r.ok) throw new Error(`${r.status} ${r.statusText}`); $('saved').textContent = `Saved in captures/${(await r.json()).saved.split('/').pop()}.`; }
    else { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' })); a.download = 'expressions-' + new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '') + '.json'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000); $('saved').textContent = `Downloaded: ${a.download}. It holds your photos: keep it to yourself.`; }
  } catch (e) { $('saved').textContent = `Not saved: ${e.message}`; }
  $('save').disabled = false;
};
// ---- on my avatar: kept in this browser for the game and the face tool (js/face-creases.js)
// Put on as soon as all five are taken, or saved ones are opened; "Stop using them" is kept until then.
const OFF = 'scenery.expressionsOff', five = () => FIVE.every((f) => photos.has(f.id));
let working = false, without = '';
function shown() {
  const on = !!keptPack(); $('off').hidden = !on; $('wear').hidden = on && five();
  if (!working) $('worn').textContent = on ? `In use on your avatar, at this address.${without} To see them, press “Show my expressions” in the wardrobe, under Face.` : photos.size && !five() ? 'Not in use yet: take the first five.' : 'Not in use.';
}
async function wearNow() {
  if (working) return; working = true; $('wear').disabled = $('off').disabled = true; $('worn').textContent = 'Putting them on your avatar…'; let bad = '';
  try {
    for (const p of photos.values()) await opened(p);
    const pack = await packExpressions(Object.fromEntries(FACES.map((f) => [f.id, photos.get(f.id)])), [...photos.values()].filter((p) => p.kind === 'test')); if (!pack) throw new Error('no expression differs enough from the relaxed face');
    keepPack(pack); localStorage.removeItem(OFF); const none = [...pack.bs, ...(pack.extra?.bs ?? [[], []])].flatMap((b, e) => (b.length || !photos.has(FACES[e + 1].id) ? [] : [FACES[e + 1].name.toLowerCase()])); without = none.length ? ` Without: ${none.join(', ')}.` : '';
  } catch (e) { bad = `That did not work: ${e.message}.${keptPack() ? ' The ones before are still in use.' : ''}`; }
  working = false; $('off').disabled = false; await draw(); shown(); if (bad) $('worn').textContent = bad;
}
$('wear').onclick = wearNow; 
// (come from the wardrobe: in a tab of its own, or in the same one where a browser keeps to one)
$('done').hidden = new URLSearchParams(location.search).get('from') !== 'wardrobe'; $('done').onclick = () => { stop(); if (window.opener || history.length < 2) window.close(); else history.back(); };
$('off').onclick = () => { keepPack(null); localStorage.setItem(OFF, '1'); without = ''; shown(); };
$('open').onclick = () => $('files').click();
/** Photos saved before: the capture.json with its pictures, or the one file downloaded elsewhere. */
$('files').onchange = async (e) => {
  const fs = [...e.target.files]; e.target.value = ''; if (!fs.length) return;
  try {
    const j = fs.find((f) => /\.json$/i.test(f.name)); if (!j) throw new Error('choose the .json file too'); const rec = JSON.parse(await j.text()), found = [];
    for (const v of rec.views || []) {
      const face = FACES.find((f) => f.id === v.name); if (!face && !/^test/.test(v.name)) continue; const pic = v.png ? await (await fetch(v.png)).blob() : fs.find((x) => x.name === v.image); if (!pic) throw new Error(`choose ${v.image} too`);
      found.push({ id: face ? v.name : 'test-' + v.when, kind: face ? v.name : 'test', camera: v.camera || 'camera', when: v.when, W: v.frame[0], H: v.frame[1], crop: v.crop, lm: v.landmarks, scores: v.blendshapes || {}, blur: false, blob: pic, checks: v.checks });
    }
    if (!found.some((p) => p.id === 'relaxed')) throw new Error('no photos of expressions in it');
    photos.clear(); await tx('readwrite', (st) => st.clear()); for (const p of found) { photos.set(p.id, p); await keep(p); } $('saved').textContent = `Opened ${found.length} photos.`; draw(); if (found.some((p) => p.kind !== 'test' && p.id !== 'relaxed')) wearNow();
  } catch (err) { $('saved').textContent = `Not opened: ${err.message}`; }
};
let sure = 0;
$('wipe').onclick = async () => { if (Date.now() - sure > 4000) { sure = Date.now(); $('wipe').textContent = 'Press again to delete them'; setTimeout(() => { $('wipe').textContent = 'Delete all of them'; }, 4000); return; } sure = 0; $('wipe').textContent = 'Delete all of them'; photos.clear(); await tx('readwrite', (s) => s.clear()); $('saved').textContent = 'Deleted from this browser.'; draw(); };
addEventListener('pagehide', () => cam.stream?.getTracks().forEach((t) => t.stop()));
try { for (const p of (await tx('readonly', (s) => s.getAll())) || []) photos.set(p.id, p); } catch (e) { status(`This browser keeps no photos here (${e?.message || e}).`); }
draw(); if (five() && !keptPack() && !localStorage.getItem(OFF)) wearNow();   // (taken before they were put on by themselves)
window.__expr = { photos, effectOf, judge, FACES, cam };
