// Copied from ../head/js/modelb-runtime.js (3 Dec 2026) for the speech-driven mouths (PLAN.md stage P, step 2).
// (tickMany is this project's own, 30 Dec; the rest is as copied)
// Copied unchanged from Model B (~/Research/neural/cogai/scribe/modelB/src/runtime/runtime.js, commit 435b49e) on 24 Nov 2026.
// Model B runtime: the only code that needs to ship (restart brief §14.1).
// Loads a bundle compiled ahead of time by src/gpu/bundle.js and runs ticks on a GPUDevice.
// No imports: no parser, checker, shape inference, gradient rules or kernel generators.
//
//   const bundle = decodeBundle(arrayBuffer);
//   const rt = new ModelRuntime(device, bundle, { schedule: 'fused' });
//   rt.step({ za, labels, learn_en, mem_en });          // one tick (one submit)
//   const { dec, telem } = await rt.readOutputs();      // copies of the output tensors
//   const saved = await rt.saveState();                 // plastic + state arenas, parity, tick
//   rt.loadState(saved);
//   const pick = await rt.tune(inputsList);             // time the precompiled schedules, keep the fastest
//
// Uniform layout matches the generated WGSL: struct Tick { parity, tick, p0 (always 0), p1 }.

export const BUNDLE_MAGIC = 'MBB1';
export const BUNDLE_FORMAT = 'modelb-bundle/1';
const ARENAS = ['frozen', 'plastic', 'state', 'scratch', 'io'];

/** Parse a bundle file (ArrayBuffer). Images are views into it (no copy). */
export function decodeBundle(buf) {
  const u8 = new Uint8Array(buf);
  if (buf.byteLength < 8 || new TextDecoder().decode(u8.subarray(0, 4)) !== BUNDLE_MAGIC) throw new Error('not a Model B bundle (bad magic)');
  const n = new DataView(buf).getUint32(4, true);
  const manifest = JSON.parse(new TextDecoder().decode(u8.subarray(8, 8 + n)));
  if (manifest.format !== BUNDLE_FORMAT) throw new Error(`unsupported bundle format '${manifest.format}'`);
  let off = Math.ceil((8 + n) / 16) * 16;
  const images = {};
  for (const a of manifest.images) { images[a] = new Float32Array(buf, off, manifest.arenas[a]); off += manifest.arenas[a] * 4; }
  return { manifest, images };
}

export class ModelRuntime {
  constructor(device, { manifest, images }, { schedule = manifest.defaultSchedule } = {}) {
    this.device = device; this.manifest = manifest;
    const S = GPUShaderStage.COMPUTE;
    this.bgl = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: S, buffer: { type: 'read-only-storage' } },
        ...[1, 2, 3, 4].map((binding) => ({ binding, visibility: S, buffer: { type: 'storage' } })),
        { binding: 5, visibility: S, buffer: { type: 'uniform' } },
      ],
    });
    this.buffers = {};
    for (const a of ARENAS) {
      this.buffers[a] = device.createBuffer({ label: `arena:${a}`, size: manifest.arenas[a] * 4, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC });
    }
    for (const a of manifest.images) device.queue.writeBuffer(this.buffers[a], 0, images[a]);
    this.uniform = device.createBuffer({ size: 16, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.bindGroup = device.createBindGroup({ layout: this.bgl, entries: [...ARENAS.map((a) => this.buffers[a]), this.uniform].map((buffer, binding) => ({ binding, resource: { buffer } })) });
    this.pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [this.bgl] });
    this.modules = new Map();     // shader index -> GPUShaderModule (built lazily, shared across schedules)
    this.pipelines = new Map();   // schedule -> [{ pipeline, wg, label }]
    this.parity = 0; this.tick = 0;
    this.useSchedule(schedule);
  }

  get schedules() { return Object.keys(this.manifest.schedules); }

  /** Build (once) and select one of the precompiled schedules. */
  useSchedule(name) {
    const sch = this.manifest.schedules[name];
    if (!sch) throw new Error(`bundle has no schedule '${name}' (have: ${this.schedules.join(', ')})`);
    if (!this.pipelines.has(name)) {
      this.pipelines.set(name, sch.stages.map((st) => {
        if (!this.modules.has(st.shader)) this.modules.set(st.shader, this.device.createShaderModule({ label: st.label, code: this.manifest.shaders[st.shader] }));
        const module = this.modules.get(st.shader);
        return { label: st.label, wg: st.wg, module, pipeline: this.device.createComputePipeline({ label: st.label, layout: this.pipelineLayout, compute: { module, entryPoint: 'main' } }) };
      }));
    }
    this.schedule = name;
    return this;
  }

  /** Shader compilation errors of the selected schedule (empty when all is well). */
  async compilationErrors() {
    const out = [];
    for (const s of this.pipelines.get(this.schedule)) for (const m of (await s.module.getCompilationInfo()).messages) if (m.type === 'error') out.push(`${s.label}: ${m.message} @${m.lineNum}`);
    return out;
  }

  writeInputs(obj) {
    for (const [k, v] of Object.entries(obj)) {
      const t = this.manifest.io.inputs[k];
      if (!t) throw new Error(`unknown input '${k}'`);
      const C = t.dtype === 'uint32' ? Uint32Array : Float32Array;
      const data = C.from(typeof v === 'number' ? [v] : v);
      if (data.length !== t.size) throw new Error(`input '${k}' needs ${t.size} values`);
      this.device.queue.writeBuffer(this.buffers.io, t.offset * 4, data);
    }
  }

  /** Record one tick into `enc` (caller submits). Parity flips: committed values become "previous". */
  encodeStep(enc, inputs) {
    if (inputs) this.writeInputs(inputs);
    this.device.queue.writeBuffer(this.uniform, 0, new Uint32Array([this.parity, this.tick, 0, 0]));
    const pass = enc.beginComputePass();
    for (const s of this.pipelines.get(this.schedule)) { pass.setPipeline(s.pipeline); pass.setBindGroup(0, this.bindGroup); pass.dispatchWorkgroups(...s.wg); }
    pass.end();
    this.parity ^= 1; this.tick++;
  }

  step(inputs) { const enc = this.device.createCommandEncoder(); this.encodeStep(enc, inputs); this.device.queue.submit([enc.finish()]); }

  /**
   * Several ticks in one submit, and their outputs in one answer, with buffers kept for it: as step() and readOutputs() for each, the same numbers. Tick by
   * tick, speech made 100 buffers, 200 submits and 100 waits a second (Dave, 30 Dec: the iPad's graphics stopped after some minutes with the microphone on).
   * list: per tick its input `name` (Float32Array), at most `most`; one call at a time. -> [{ output: Float32Array }]
   */
  async tickMany(name, list, outs, most = 8) {
    const io = this.manifest.arenas.io * 4, t = this.manifest.io.inputs[name], D = this.device, n = list.length;
    if (n > most) throw new Error('too many ticks at once');
    const B = (this.many ??= { most, put: D.createBuffer({ size: most * (t.size * 4 + 16), usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST }), back: D.createBuffer({ size: most * io, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ }) });
    const row = t.size * 4 + 16, data = new ArrayBuffer(n * row), enc = D.createCommandEncoder();
    list.forEach((x, i) => {
      if (x.length !== t.size) throw new Error(`input '${name}' needs ${t.size} values`);
      new Float32Array(data, i * row, t.size).set(x); new Uint32Array(data, i * row + t.size * 4, 4).set([this.parity, this.tick, 0, 0]);
      enc.copyBufferToBuffer(B.put, i * row, this.buffers.io, t.offset * 4, t.size * 4); enc.copyBufferToBuffer(B.put, i * row + t.size * 4, this.uniform, 0, 16);
      const pass = enc.beginComputePass(); for (const s of this.pipelines.get(this.schedule)) { pass.setPipeline(s.pipeline); pass.setBindGroup(0, this.bindGroup); pass.dispatchWorkgroups(...s.wg); } pass.end();
      enc.copyBufferToBuffer(this.buffers.io, 0, B.back, i * io, io); this.parity ^= 1; this.tick++;
    });
    D.queue.writeBuffer(B.put, 0, data); D.queue.submit([enc.finish()]);
    await B.back.mapAsync(GPUMapMode.READ, 0, n * io);
    const got = B.back.getMappedRange(0, n * io).slice(0); B.back.unmap();
    return list.map((_, i) => Object.fromEntries(outs.map((k) => { const o = this.manifest.io.outputs[k]; return [k, new Float32Array(got, i * io + o.offset * 4, o.size).slice()]; })));
  }

  async _read(arena, offset, count) {
    const stage = this.device.createBuffer({ size: count * 4, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const enc = this.device.createCommandEncoder();
    enc.copyBufferToBuffer(this.buffers[arena], offset * 4, stage, 0, count * 4);
    this.device.queue.submit([enc.finish()]);
    await stage.mapAsync(GPUMapMode.READ);
    const bytes = stage.getMappedRange().slice(0);
    stage.destroy();
    return bytes;
  }

  /** Output tensors (all, or the named ones), read back with one copy of the io arena. */
  async readOutputs(names = Object.keys(this.manifest.io.outputs)) {
    const bytes = await this._read('io', 0, this.manifest.arenas.io), out = {};
    for (const n of names) {
      const t = this.manifest.io.outputs[n];
      if (!t) throw new Error(`unknown output '${n}'`);
      out[n] = (t.dtype === 'uint32' ? new Uint32Array(bytes, t.offset * 4, t.size) : new Float32Array(bytes, t.offset * 4, t.size)).slice();
    }
    return out;
  }

  /** Everything learned or remembered: plastic and state arenas, with the parity and tick they belong to. */
  async saveState() {
    return { graphHash: this.manifest.graphHash, parity: this.parity, tick: this.tick,
      plastic: await this._read('plastic', 0, this.manifest.arenas.plastic), state: await this._read('state', 0, this.manifest.arenas.state) };
  }

  loadState(s) {
    if (s.graphHash !== this.manifest.graphHash) throw new Error('saved state belongs to a different graph');
    this.device.queue.writeBuffer(this.buffers.plastic, 0, s.plastic);
    this.device.queue.writeBuffer(this.buffers.state, 0, s.state);
    this.parity = s.parity; this.tick = s.tick;
  }

  /**
   * Time every precompiled schedule on this device and select the fastest. Live state is saved
   * first and restored afterwards, so tuning does not change what the model has learned.
   * @param inputsList per-tick input objects to cycle through
   */
  async tune(inputsList, { warmup = 5, ticks = 30 } = {}) {
    const saved = await this.saveState(), results = [];
    for (const name of this.schedules) {
      this.useSchedule(name);
      for (let t = 0; t < warmup; t++) this.step(inputsList[t % inputsList.length]);
      await this.device.queue.onSubmittedWorkDone();
      const t0 = performance.now();
      for (let t = 0; t < ticks; t++) this.step(inputsList[t % inputsList.length]);
      await this.device.queue.onSubmittedWorkDone();
      results.push({ schedule: name, msPerTick: (performance.now() - t0) / ticks, dispatches: this.pipelines.get(name).length });
      this.loadState(saved);
    }
    results.sort((a, b) => a.msPerTick - b.msPerTick);
    this.useSchedule(results[0].schedule);
    return { schedule: results[0].schedule, results };
  }

  destroy() { for (const b of Object.values(this.buffers)) b.destroy(); this.uniform.destroy(); this.many?.put.destroy(); this.many?.back.destroy(); }
}
