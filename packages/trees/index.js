// Package "trees" (scenery-package/1): procedural trees, species as parameter sets (js/trees.js, after
// Weber & Penn), deterministic by seed. One bark and one foliage primitive per species. A trunk that
// falls on a path or gravel is dropped and reported. The same steps as js/site.js buildSite (stage 1 of
// notes/castle-plan.md). Taxonomy: nature.tree, with the species as a sub-type (nature.tree.pine...).
import { buildTree, leafTexture, SPECIES, rng } from '../../js/trees.js';
import { matYaw, Merged, plain } from '../../js/site-kit.js';

export const builders = {
  tree: {
    async build(items, ctx) {
      const trees = [];
      for (const o of items) {
        const [, g, b] = ctx.map.sample(o.at[0], o.at[1]);
        if (g > 0.5 || b > 0.5) { ctx.dropped.push(`${o.id} (trunk on a path or gravel)`); continue; }
        trees.push(o);
      }
      const bySpecies = {};
      let cards = 0;
      for (const o of trees) {
        if (!SPECIES[o.species]) { ctx.dropped.push(`${o.id} (unknown species ${o.species})`); continue; }
        const t = buildTree(o.species, o.height ?? 10, o.seed ?? 1, { leaves: o.leaves });
        cards += t.cards;
        const m = matYaw(o.at[0], o.at[1], rng((o.seed ?? 1) + 99)() * 360);
        const gr = bySpecies[o.species] ||= { bark: new Merged(), leaves: new Merged() };
        gr.bark.add(t.bark, m); gr.leaves.add(t.leaves, m);
      }
      for (const [sp, gr] of Object.entries(bySpecies)) {
        ctx.primitives.push(gr.bark.primitive({ materialData: plain(), procId: 4, group: 'scene' }));
        const image = await createImageBitmap(leafTexture(sp), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
        ctx.primitives.push(gr.leaves.primitive({
          materialData: plain({ image, alphaCutoff: 0.5, doubleSided: true, sampler: { wrapS: 'clamp-to-edge', wrapT: 'clamp-to-edge' } }),
          procId: 3, group: 'scene'
        }));
      }
      (ctx.model.trees ||= []).push(...trees);
      ctx.model.leafCards = (ctx.model.leafCards || 0) + cards;
    },
    // their trunks as obstacles for the walker (after the buildings, as in js/site.js)
    finish(items, ctx) {
      for (const o of ctx.model.trees || []) {
        const sp = SPECIES[o.species]; if (!sp) continue;
        ctx.nav.circles.push({ x: o.at[0], z: o.at[1], r: sp.radius * (o.height ?? 10) * 1.3 + 0.05 });
      }
    }
  }
};
