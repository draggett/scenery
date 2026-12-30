// The face followed on a thread of its own (js/face-follower.js), with stand-ins for the browser's worker and pictures: node js/face-follower.test.mjs
import assert from 'node:assert/strict';
const made = []; let closed = 0;
globalThis.OffscreenCanvas = class {}; globalThis.createImageBitmap = async () => ({ width: 640, height: 360, close() { closed++; } });
globalThis.Worker = class { constructor() { made.push(this); this.sent = []; } postMessage(m) { this.sent.push(m); if (m.bundle) setTimeout(() => this.onmessage({ data: Worker.refuse ? { error: 'refused' } : { ready: true } })); } terminate() { this.ended = true; } };
console.warn = () => {};
const { FaceTracker } = await import('./face-tracker.js'), { FaceFollower, threadEvery } = await import('./face-follower.js');
let pageLooks = 0; FaceTracker.create = async () => ({ detectVideo: () => { pageLooks++; return null; } });
const soon = () => new Promise((r) => setTimeout(r, 5));

assert.deepEqual([threadEvery(5), threadEvery(25), threadEvery(400)], [30, 50, 100]);
const got = [], video = { currentTime: 1 }, f = await FaceFollower.create((r, at) => got.push([r, at])), w = made[0];
const looks = () => w.sent.filter((m) => m.frame).length;
f.look(video, 100); await soon(); assert.equal(looks(), 1);
video.currentTime = 2; f.look(video, 200); await soon(); assert.equal(looks(), 1, 'one look at a time');
w.onmessage({ data: { id: 99, landmarks: [] } }); assert.equal(got.length, 0, 'an answer nobody waits for');
w.onmessage({ data: { id: 1, landmarks: [{ x: 0.5, y: 0.5, z: 0 }], blendshapes: [], aspect: 16 / 9, took: 20 } }); assert.equal(got[0][1], 100, 'the time its picture was taken'); assert.equal(got[0][0].landmarks.length, 1);
f.look(video, 120); await soon(); assert.equal(looks(), 1, 'not yet time');
f.look(video, 210, true); await soon(); assert.equal(looks(), 2); assert.equal(w.sent.at(-1).keep, true);
w.onmessage({ data: { id: 2, landmarks: [{ x: 0, y: 0, z: 0 }], took: 20, frame: await createImageBitmap() } }); assert.equal(got[1][0].frame.videoWidth, 640); assert.equal(closed, 1, 'the kept picture let go');
f.look(video, 400); await soon(); assert.equal(looks(), 2, 'no new picture from the camera');
video.currentTime = 3; f.look(video, 500); f.look(video, 9000); assert.ok(w.ended, 'stuck: given up'); await soon(); assert.equal(closed, 2, 'its picture let go');
f.look(video, 9100); assert.equal(pageLooks, 1, 'the page looks instead'); assert.equal(got.at(-1)[0], null);
Worker.refuse = true; const g = await FaceFollower.create(() => {}); assert.ok(!g.thread && g.page, 'no thread to be had: the page');
console.log('face-follower: ok');
