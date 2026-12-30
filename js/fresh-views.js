/**
 * Safari's graphics process grew until the iPad ended it (Dave, 30 Dec: iPadOS's own note, "com.apple.WebKit.GPU … highwater" at 305 MB, after 3 to 5 minutes of
 * the castle). Its WebGPU keeps, for every texture VIEW, a list of all the command encoders that ever used it (a frame is one or two), never shortened while the view
 * lives: half a megabyte a view after 24,000, and the castle had some 800 views. Buffers don't do so (measured in WKWebView, macOS 27.2.1; notes/performance.md).
 *
 * So, in browsers made on WebKit, one view serves for each texture (and part of it), and all are left for new ones every RENEW frames, with the bind groups that hold
 * them: createBindGroup gives a stand-in for those, and setBindGroup sets the real one of the moment. Nothing else need know. Elsewhere nothing is changed.
 * ?fresh=0|1 turns it off or on for a trial.
 */
const asked = new URLSearchParams(globalThis.location?.search ?? '').get('fresh');
export const FRESH = asked ? asked !== '0' : /Apple/.test(globalThis.navigator?.vendor ?? '');
const RENEW = 3000;   // frames: about a minute; by then a list is 64 KB

let age = 0, frames = 0, on = false;
const views = new WeakMap(), from = new WeakMap(), makeView = { call: null };   // texture -> { age, by part }; view -> [its texture, part]
/** A texture's view, one for all who ask. */
export function viewOf(tex, part) {
  let v = views.get(tex); if (!v || v.age !== age) views.set(tex, v = { age, by: new Map() });
  const k = part ? JSON.stringify(part) : ''; let w = v.by.get(k);
  if (!w) { v.by.set(k, w = makeView.call ? makeView.call.call(tex, part) : tex.createView(part)); from.set(w, [tex, part]); }
  return w;
}
/** Told of each frame drawn. */
export function drawn() { if (on && ++frames % RENEW === 0) age++; }

/** Stands for a bind group that holds views: the real one is made again when its views are out of date. */
class Group {
  constructor(device, d) {
    this.device = device; this.label = d.label; this.d = { ...d, entries: d.entries.map((e) => (from.has(e.resource) ? { binding: e.binding, of: from.get(e.resource) } : e)) };
    this.real();   // (made at once, so that what is wrong with it is told where it was asked for)
  }
  real() {
    if (this.age !== age) { this.age = age; this.now = createGroup.call(this.device, { ...this.d, entries: this.d.entries.map((e) => (e.of ? { binding: e.binding, resource: viewOf(...e.of) } : e)) }); }
    return this.now;
  }
}
let createGroup = null;
/** Once, before the first device is asked for. G: where WebGPU's classes are (the tests give their own). */
export function keepFresh(G = globalThis, yes = FRESH) {
  if (on || !yes || !G.GPUDevice) return; on = true;
  const T = G.GPUTexture.prototype, D = G.GPUDevice.prototype; makeView.call = T.createView; createGroup = D.createBindGroup;
  T.createView = function (part) { const v = makeView.call.call(this, part); from.set(v, [this, part]); return v; };
  D.createBindGroup = function (d) { return d.entries.some((e) => from.has(e.resource)) ? new Group(this, d) : createGroup.call(this, d); };
  for (const C of [G.GPURenderPassEncoder, G.GPUComputePassEncoder, G.GPURenderBundleEncoder]) {
    if (!C) continue; const set = C.prototype.setBindGroup;
    C.prototype.setBindGroup = function (i, g, ...more) { return set.call(this, i, g instanceof Group ? g.real() : g, ...more); };
  }
}
