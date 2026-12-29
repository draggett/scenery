// Step B on a development capture (PLAN.md stage P): node tools/face3d.mjs captures/<time>/capture.json
// writes face3d.json beside it: the 478 landmarks in 3D (metres at a nominal 9 cm between the outer
// eye corners, the face-on camera's frame), the head's pose in each view and the fit in pixels.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const file = resolve(process.argv[2] || '');
const { reconstruct } = await import(pathToFileURL(resolve(dirname(new URL(import.meta.url).pathname), '../js/face-3d.js')).href);
const cap = JSON.parse(readFileSync(file, 'utf8'));
const r = reconstruct(cap.views.map((v) => ({ lm: v.landmarks, W: v.frame[0], H: v.frame[1] })));
const round = (x) => +x.toFixed(5);
const out = { from: 'js/face-3d.js reconstruct', frame: cap.views[0].frame, f: round(r.f), rms: r.rms.map(round), used: r.used, iters: r.iters,
  turns_deg: r.poses.map((p) => +((Math.atan2(p.R[2], p.R[0]) * 180) / Math.PI).toFixed(2)),
  poses: r.poses.map((p) => ({ R: p.R.map(round), t: p.t.map(round) })), X: r.X.map((p) => p.map(round)) };
writeFileSync(join(dirname(file), 'face3d.json'), JSON.stringify(out));
console.log(`face3d.json: fit ${out.rms.map((x) => x.toFixed(2)).join(' / ')} px, turns ${out.turns_deg.join(' / ')} deg, ${r.used.join(' / ')} landmarks used`);
