// node js/fresh-views.test.mjs: views shared and renewed for Safari (js/fresh-views.js)
import { keepFresh, viewOf, drawn, FRESH } from './fresh-views.js';
let n = 0, bad = 0; const t = (what, ok, got) => { n++; if (!ok) { bad++; console.log('FAIL', what, got ?? ''); } };
let made = 0, groups = 0; const set = [];
class GPUTexture { createView(part) { made++; return { tex: this, part }; } }
class GPUDevice { createBindGroup(d) { groups++; return { d }; } }
class GPURenderPassEncoder { setBindGroup(i, g, ...m) { set.push([i, g, ...m]); } }
class GPUComputePassEncoder { setBindGroup(i, g) { set.push([i, g]); } }
const a = new GPUTexture(), b = new GPUTexture();
t('not asked for where there is no WebKit', FRESH === false);
t('one view for a texture', viewOf(a) === viewOf(a) && made === 1); t('another for a part of it', viewOf(a, { baseMipLevel: 1 }) !== viewOf(a) && viewOf(a, { baseMipLevel: 1 }) === viewOf(a, { baseMipLevel: 1 }));
keepFresh({ GPUTexture, GPUDevice, GPURenderPassEncoder, GPUComputePassEncoder }, true);
const dev = new GPUDevice(), pass = new GPURenderPassEncoder(), buf = { buffer: {} }, last = () => set.at(-1);
const plain = dev.createBindGroup({ entries: [{ binding: 0, resource: buf }] }); pass.setBindGroup(0, plain); t('a group with no view: as it is', last()[1] === plain && !!plain.d);
const g1 = dev.createBindGroup({ layout: 'L', entries: [{ binding: 0, resource: buf }, { binding: 1, resource: a.createView() }] }), g2 = dev.createBindGroup({ layout: 'L', entries: [{ binding: 1, resource: a.createView() }, { binding: 2, resource: b.createView({ dimension: '2d-array' }) }] });
pass.setBindGroup(1, g1, [256]); const r1 = last(); pass.setBindGroup(1, g2); const r2 = last();
t('the real one is set, with its offsets', r1[0] === 1 && r1[1].d.layout === 'L' && r1[1].d.entries[0].resource === buf && r1[2][0] === 256); t('two groups, one view', r1[1].d.entries[1].resource === r2[1].d.entries[0].resource);
t('a part is kept', r2[1].d.entries[1].resource.part.dimension === '2d-array');
const was = groups; for (let i = 0; i < 2999; i++) drawn(); pass.setBindGroup(1, g1); t('the same one until it is time', last()[1] === r1[1] && groups === was);
drawn(); pass.setBindGroup(1, g1); const r3 = last(); pass.setBindGroup(1, g1);
t('then a new one, with a new view of the same texture', r3[1] !== r1[1] && r3[1].d.entries[1].resource !== r1[1].d.entries[1].resource && r3[1].d.entries[1].resource.tex === a); t('made once', groups === was + 1 && last()[1] === r3[1]);
t('viewOf renewed too', viewOf(a) === r3[1].d.entries[1].resource);
console.log(`${n - bad} of ${n} ok`); process.exit(bad ? 1 : 0);
